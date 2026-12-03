/**
 * Network client snapshot application and entity reconciliation.
 */

import { TILE_SIZE } from '../../engine/math.js';
import { BASE_ALLOY_STORAGE, BUILDINGS } from '../config.js';
import { MAX_RUBBLE_PILES, MAX_WRECKAGE } from './propsAndCraters.js';

export const netSnapshotApplyMethods = {
  /**
   * @param {import('../types.js').NetSnapshot} snap
   * @returns {boolean}
   */
  applyNetSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return false;

    if (Number.isFinite(snap.time)) this.time = snap.time;
    if (Number.isFinite(snap.tick)) this.tick = snap.tick;
    if (snap.winner !== undefined) this.winner = snap.winner;
    if (snap.gameOver !== undefined) this.gameOver = Boolean(snap.gameOver);

    // 1. Sync team state & stats
    const lt = this.localTeam ?? 0;
    if (Array.isArray(snap.teams)) {
      for (let i = 0; i < snap.teams.length; i++) {
        const st = snap.teams[i];
        const ts = this.teams[i];
        if (!ts || !st) continue;
        const prevLow = Boolean(ts.lowPower);
        ts.credits = st.credits ?? ts.credits;
        ts.alloy = st.alloy ?? ts.alloy;
        ts.alloyIncome = st.alloyIncome ?? ts.alloyIncome;
        ts.alloyDrain = st.alloyDrain ?? 0;
        ts.vtxRelayIncome = st.vtxRelayIncome ?? 0;
        ts.storageCap = st.storageCap ?? ts.storageCap;
        ts.alloyStorageCap = st.alloyStorageCap ?? ts.alloyStorageCap ?? BASE_ALLOY_STORAGE;
        ts.powerProduced = st.powerProduced ?? ts.powerProduced;
        ts.powerConsumed = st.powerConsumed ?? ts.powerConsumed;
        ts.lowPower = Boolean(st.lowPower);
        ts.powerFactor = ts.lowPower ? 0.5 : 1.0;
        if (i === lt && this._simInitialized) {
          if (ts.lowPower && (!prevLow || this.time - (this._announceCooldowns.low_power ?? -999) >= 32.0)) {
            this._announceCooldowns.low_power = this.time;
            this._emitAudioEvent({
              kind: 'announce',
              cue: 'low_power',
              faction: this._getTeamFactionId(lt),
              wx: 0,
              wz: 0,
              label: 'LOW POWER',
            });
          }
          if (ts.credits >= ts.storageCap && this.time - (this._announceCooldowns.silos_full ?? -999) >= 30.0) {
            this._announceCooldowns.silos_full = this.time;
            this._emitAudioEvent({
              kind: 'announce',
              cue: 'silos_full',
              faction: this._getTeamFactionId(lt),
              wx: 0,
              wz: 0,
              label: 'SILOS NEEDED',
            });
          }
        }
        ts.readyBuilding = st.readyBuilding || null;
        ts.defeated = Boolean(st.defeated);
        ts.surrendered = Boolean(st.surrendered);
        ts.isHuman = st.isHuman !== undefined ? Boolean(st.isHuman) : ts.isHuman;
        ts.isAI = !ts.isHuman;
        if (Array.isArray(st.research)) {
          ts.research = new Set(st.research);
        }
        if (st.queues) {
          ts.queues = {
            building: (st.queues.building || []).map((q) => ({ ...q })),
            droid: (st.queues.droid || []).map((q) => ({ ...q })),
            vehicle: (st.queues.vehicle || []).map((q) => ({ ...q })),
            research: (st.queues.research || []).map((q) => ({ ...q })),
          };
        }
        if (st.powerCooldowns) {
          ts.powerCooldowns.recon_sweep = st.powerCooldowns.recon_sweep || 0;
          ts.powerCooldowns.emp_shockwave = st.powerCooldowns.emp_shockwave || 0;
          ts.powerCooldowns.catalyst_strike = st.powerCooldowns.catalyst_strike || 0;
        }
        if (st.stats && this.stats[i]) {
          Object.assign(this.stats[i], st.stats);
        }
      }
    }

    // 2. Reconcile units by ID (updating interpolation targets)
    if (Array.isArray(snap.units)) {
      const existingById = new Map();
      for (let i = 0; i < this.units.length; i++) {
        existingById.set(this.units[i].id, this.units[i]);
      }
      const seenUnitIds = new Set();

      for (let i = 0; i < snap.units.length; i++) {
        const row = snap.units[i];
        const id = row[0];
        const type = row[1];
        const team = row[2];
        const x = row[3];
        const y = row[4];
        const z = row[5];
        const yaw = row[6];
        const hp = row[7];
        const maxHp = row[8];
        const state = row[9];
        const cargo = row[10] || 0;
        const kills = row[11] || 0;
        const turretYaw = row[12] ?? yaw;
        const vetRank = row[13] || 0;
        const empTimer = row[14] || 0;
        const droneReserve = row[15];
        const droneMax = row[16];
        const selfRepairActive = Boolean(row[17]);

        seenUnitIds.add(id);
        let u = existingById.get(id);
        if (u) {
          if (hp < u.hp) {
            u.hitFlash = 1.0;
            if (u.team === lt && this._simInitialized) {
              this.pushAlertPing('unit_attack', u.x, u.z, 'UNIT UNDER ATTACK', 'unit_under_attack');
            }
          }
          u.hp = hp;
          u.maxHp = maxHp;
          u.state = state;
          u.cargo = cargo;
          u.kills = kills;
          u.vetRank = vetRank;
          u.empTimer = empTimer;
          u.selfRepairActive = selfRepairActive;
          if (droneReserve !== undefined) u.droneReserve = droneReserve;
          if (droneMax !== undefined) u.droneMax = droneMax;
          u._netX = x;
          u._netY = y;
          u._netZ = z;
          u._netYaw = yaw;
          u._netTurretYaw = turretYaw;
        } else {
          u = this.spawnUnit(team, type, x, z, yaw);
          if (u) {
            u.id = id;
            u.x = x;
            u.y = y;
            u.z = z;
            u.prevX = x;
            u.prevZ = z;
            u.yaw = yaw;
            u.prevYaw = yaw;
            u.turretYaw = turretYaw;
            u.hp = hp;
            u.maxHp = maxHp;
            u.state = state;
            u.cargo = cargo;
            u.kills = kills;
            u.vetRank = vetRank;
            u.empTimer = empTimer;
            u.selfRepairActive = selfRepairActive;
            if (droneReserve !== undefined) u.droneReserve = droneReserve;
            if (droneMax !== undefined) u.droneMax = droneMax;
            u._netX = x;
            u._netY = y;
            u._netZ = z;
            u._netYaw = yaw;
            u._netTurretYaw = turretYaw;
          }
        }
      }

      for (let i = this.units.length - 1; i >= 0; i--) {
        if (!seenUnitIds.has(this.units[i].id)) {
          this.units.splice(i, 1);
        }
      }
    }

    // 3. Reconcile buildings by ID
    let buildingsChanged = false;
    let localInfluenceChanged = false;
    if (Array.isArray(snap.buildings)) {
      const existingBld = new Map();
      for (let i = 0; i < this.buildings.length; i++) {
        existingBld.set(this.buildings[i].id, this.buildings[i]);
      }
      const seenBldIds = new Set();

      for (let i = 0; i < snap.buildings.length; i++) {
        const row = snap.buildings[i];
        const id = row[0];
        const type = row[1];
        const team = row[2];
        const tx = row[3];
        const tz = row[4];
        const hp = row[5];
        const maxHp = row[6];
        const buildProgress = row[7] ?? 1.0;
        const turretYaw = row[8] ?? 0;
        const poweredOff = Boolean(row[11]);
        const repairing = Boolean(row[12]);
        const droneReserve = row[13];
        const droneMax = row[14];
        const wallTier = row[15] || 1;
        const wallMask = row[16] || 0;
        const gateOpen = row[17] || 0;
        const selfRepairActive = Boolean(row[18]);
        const packing = Boolean(row[19]);
        const packProgress = row[20] || 0;
        const rallyX = row[21];
        const rallyZ = row[22];
        const yardTier = row[23] || 1;
        const upgradingTier = row[24] || 0;
        const upgradeProgress = row[25] || 0;

        seenBldIds.add(id);
        const existing = existingBld.get(id);
        if (existing) {
          if (hp < existing.hp) {
            existing.hitFlash = 1.0;
            if (existing.team === lt && this._simInitialized) {
              this.pushAlertPing('attack', existing.x, existing.z, 'BASE UNDER ATTACK', 'under_attack');
            }
          }
          if (existing.team !== team) {
            if (existing.team === this.localTeam || team === this.localTeam) {
              localInfluenceChanged = true;
            }
            existing.team = team;
          }
          const wasConstructing = (existing.buildProgress ?? 1.0) < 1.0;
          existing.hp = hp;
          existing.maxHp = maxHp;
          existing.constructing = buildProgress < 1.0;
          existing.buildAnim = buildProgress;
          existing.buildProgress = buildProgress;
          existing.turretYaw = turretYaw;
          existing.poweredOff = poweredOff;
          existing.repairing = repairing;
          existing.selfRepairActive = selfRepairActive;
          existing.packing = packing;
          existing.packProgress = packProgress;
          existing.packDuration = 3.0;
          if (row.length > 21) {
            existing.rallyPoint = Number.isFinite(rallyX) && Number.isFinite(rallyZ) ? { x: rallyX, z: rallyZ } : null;
          }
          existing.wallTier = wallTier;
          existing.wallMask = wallMask;
          existing.gateOpen = gateOpen;
          existing.yardTier = yardTier;
          existing.upgradingTier = upgradingTier;
          existing.upgradeProgress = upgradeProgress;
          if (droneReserve !== undefined) existing.droneReserve = droneReserve;
          if (droneMax !== undefined) existing.droneMax = droneMax;
          if (wasConstructing && buildProgress >= 1.0 && team === this.localTeam) {
            localInfluenceChanged = true;
            if (this._simInitialized) {
              this._emitAudioEvent({
                kind: 'build_complete',
                faction: this._getTeamFactionId(team),
                wx: existing.x,
                wz: existing.z,
              });
              this._emitAudioEvent({
                kind: 'announce',
                cue: 'construction_complete',
                faction: this._getTeamFactionId(team),
                wx: existing.x,
                wz: existing.z,
                label: 'CONSTRUCTION COMPLETE',
              });
            }
          }
        } else {
          const def = BUILDINGS[type];
          if (!def) continue;
          const wx = (tx + def.w * 0.5) * TILE_SIZE;
          const wz = (tz + def.h * 0.5) * TILE_SIZE;
          const wy = this.map.getHeightAtWorld(wx, wz);
          const ts = this.teams[team];
          const sightBonus = (ts?.research?.has('upg_sensors') ? 3 : 0) + (ts?.research?.has('upg_sat_optics') ? 4 : 0);
          this.buildings.push({
            id,
            kind: 'building',
            type,
            team,
            tx,
            tz,
            w: def.w,
            h: def.h,
            x: wx,
            y: wy,
            z: wz,
            hp,
            maxHp,
            sight: def.sight + sightBonus,
            weapon: def.weapon ? { ...def.weapon } : null,
            requiresPower: !!def.requiresPower,
            poweredOff,
            turretYaw,
            cooldown: 0,
            recoil: 0,
            charge: 0,
            hitFlash: 0,
            empTimer: 0,
            kills: 0,
            constructing: buildProgress < 1.0,
            buildAnim: buildProgress,
            buildProgress,
            wallTier,
            wallMask,
            gateOpen,
            yardTier,
            upgradingTier,
            upgradeProgress,
            allianceTeam: this._getAlliance(team),
            droneMax: droneMax ?? (def.droneMax || 0),
            droneReserve: droneReserve ?? (def.droneMax || 0),
            droneDeployed: 0,
            repairing,
            selfRepairActive,
            packing,
            packProgress,
            packDuration: 3.0,
            unloading: false,
            sparkTimer: 0,
            animPhase: (id * 0.73) % (Math.PI * 2),
            rallyPoint: Number.isFinite(rallyX) && Number.isFinite(rallyZ) ? { x: rallyX, z: rallyZ } : null,
          });
          buildingsChanged = true;
          if (team === this.localTeam && buildProgress >= 1.0) localInfluenceChanged = true;
        }
      }

      for (let i = this.buildings.length - 1; i >= 0; i--) {
        if (!seenBldIds.has(this.buildings[i].id)) {
          if (this.buildings[i].team === this.localTeam) localInfluenceChanged = true;
          this.buildings.splice(i, 1);
          buildingsChanged = true;
        }
      }
    }

    if (buildingsChanged) {
      this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
      this._updateWallConnections();
    }

    // 3b. Reconcile live returning drone swarms by ID
    if (Array.isArray(snap.activeSwarms)) {
      const existingSwarms = new Map();
      for (let i = 0; i < this.activeSwarms.length; i++) {
        existingSwarms.set(this.activeSwarms[i].id, this.activeSwarms[i]);
      }
      const nextSwarms = [];
      for (let i = 0; i < snap.activeSwarms.length; i++) {
        const row = snap.activeSwarms[i];
        const id = row[0];
        const team = row[1];
        const faction = row[2] || 'ironbloom';
        const x = row[3];
        const y = row[4];
        const z = row[5];
        const targetX = row[6];
        const targetZ = row[7];
        const count = row[8];
        const maxCount = row[9];
        const phase = row[10] || 'outbound';
        const launcherId = row[11] ?? null;

        const existing = existingSwarms.get(id);
        if (existing) {
          existing.team = team;
          existing.faction = faction;
          existing.targetX = targetX;
          existing.targetZ = targetZ;
          existing.count = count;
          existing.maxCount = maxCount;
          existing.phase = phase;
          existing.launcherId = launcherId;
          existing._netX = x;
          existing._netY = y;
          existing._netZ = z;
          nextSwarms.push(existing);
        } else {
          nextSwarms.push({
            id,
            team,
            faction,
            x,
            y,
            z,
            prevX: x,
            prevY: y,
            prevZ: z,
            targetX,
            targetZ,
            count,
            maxCount,
            phase,
            launcherId,
            timer: 0,
            weaveSeed: (id * 1.73) % (Math.PI * 2),
            _netX: x,
            _netY: y,
            _netZ: z,
          });
        }
      }
      this.activeSwarms = nextSwarms;
    }

    // 3c. Reconcile active repair drones by ID
    if (Array.isArray(snap.repairDrones)) {
      const existingDrones = new Map();
      for (let i = 0; i < this.repairDrones.length; i++) {
        existingDrones.set(this.repairDrones[i].id, this.repairDrones[i]);
      }
      const nextDrones = [];
      for (let i = 0; i < snap.repairDrones.length; i++) {
        const row = snap.repairDrones[i];
        const id = row[0];
        const team = row[1];
        const depotId = row[2];
        const x = row[3];
        const y = row[4];
        const z = row[5];
        const yaw = row[6] ?? 0;
        const hp = row[7];
        const maxHp = row[8];
        const phase = row[9] || 'outbound';
        const beamActive = Boolean(row[10]);
        const beamX = row[11] ?? x;
        const beamY = row[12] ?? y;
        const beamZ = row[13] ?? z;
        const existing = existingDrones.get(id);
        if (existing) {
          existing.team = team;
          existing.depotId = depotId;
          existing.hp = hp;
          existing.maxHp = maxHp;
          existing.phase = phase;
          existing.beamActive = beamActive;
          existing.beamX = beamX;
          existing.beamY = beamY;
          existing.beamZ = beamZ;
          existing._netX = x;
          existing._netY = y;
          existing._netZ = z;
          existing._netYaw = yaw;
          nextDrones.push(existing);
        } else {
          nextDrones.push({
            id,
            kind: 'repair_drone',
            team,
            depotId,
            x,
            y,
            z,
            prevX: x,
            prevY: y,
            prevZ: z,
            yaw,
            hp,
            maxHp,
            radius: 0.45,
            flying: true,
            phase,
            beamActive,
            beamX,
            beamY,
            beamZ,
            hitFlash: 0,
            _netX: x,
            _netY: y,
            _netZ: z,
            _netYaw: yaw,
          });
        }
      }
      this.repairDrones = nextDrones;
    }

    // 4. Sync Salvage Relays, Orbital Satellite & Recon Zones
    if (Array.isArray(snap.salvageNodes)) {
      for (let i = 0; i < snap.salvageNodes.length; i++) {
        const row = snap.salvageNodes[i];
        const sn = this.salvageNodes.find((n) => n.id === row[0]) || this.salvageNodes[i];
        if (!sn) continue;
        if (sn.owner !== row[1]) {
          if (sn.owner === this.localTeam || row[1] === this.localTeam) {
            localInfluenceChanged = true;
          }
          sn.owner = row[1];
        }
        sn.captureTeam = row[2];
        sn.captureProgress = row[3];
      }
    }
    if (Array.isArray(snap.scrapFields)) {
      const nextScrap = [];
      let maxScrapId = this._nextScrapFieldId || 1;
      for (let i = 0; i < snap.scrapFields.length; i++) {
        const row = snap.scrapFields[i];
        const sf = {
          id: row[0],
          tx: row[1],
          tz: row[2],
          x: row[3],
          y: row[4],
          z: row[5],
          amount: row[6],
          maxAmount: row[7],
          isStarter: Boolean(row[8]),
          isWreckagePile: Boolean(row[9]),
        };
        nextScrap.push(sf);
        if ((sf.id || 0) >= maxScrapId) maxScrapId = sf.id + 1;
      }
      this.scrapFields = nextScrap;
      this._nextScrapFieldId = maxScrapId;
    }

    if (localInfluenceChanged) {
      this._rebuildInfluenceField();
    }

    if (Array.isArray(snap.orbitalSats) && this.orbitalSats) {
      for (let t = 0; t < snap.orbitalSats.length; t++) {
        const srcSat = snap.orbitalSats[t];
        const dstSat = this.orbitalSats[t];
        if (!srcSat || !dstSat) continue;
        dstSat.active = Boolean(srcSat.active);
        dstSat.x = srcSat.x;
        dstSat.z = srcSat.z;
        if (Number.isFinite(srcSat.startX)) dstSat.startX = srcSat.startX;
        if (Number.isFinite(srcSat.startZ)) dstSat.startZ = srcSat.startZ;
        if (Number.isFinite(srcSat.endX)) dstSat.endX = srcSat.endX;
        if (Number.isFinite(srcSat.endZ)) dstSat.endZ = srcSat.endZ;
        if (Number.isFinite(srcSat.progress)) dstSat.progress = srcSat.progress;
        if (Number.isFinite(srcSat.passIndex)) dstSat.passIndex = srcSat.passIndex;
        if (Number.isFinite(srcSat.gapTimer)) dstSat.gapTimer = srcSat.gapTimer;
        if (Number.isFinite(srcSat.radiusTiles)) dstSat.radiusTiles = srcSat.radiusTiles;
      }
      this.orbitalSat = this.orbitalSats[lt] || this.orbitalSats[0] || this.orbitalSat;
    } else if (snap.orbitalSat && this.orbitalSat && lt === 0) {
      this.orbitalSat.active = Boolean(snap.orbitalSat.active);
      this.orbitalSat.x = snap.orbitalSat.x;
      this.orbitalSat.z = snap.orbitalSat.z;
      this.orbitalSat.progress = snap.orbitalSat.progress;
    }

    if (snap.dayNight && this.dayNight) {
      if (snap.dayNight.enabled !== undefined) this.dayNight.enabled = Boolean(snap.dayNight.enabled);
      if (Number.isFinite(snap.dayNight.timeOfDay)) this.dayNight.timeOfDay = snap.dayNight.timeOfDay;
    }
    if (snap.weather && this.weather) {
      Object.assign(this.weather, snap.weather);
    }
    if (snap.sleepers) this.sleepers?.applyNet?.(snap.sleepers);
    if (snap.hazards) this.hazards?.applyNet?.(snap.hazards);
    if (snap.strategy) this.strategy?.applyNet?.(snap.strategy);

    if (Array.isArray(snap.reconZones)) {
      this.reconZones = snap.reconZones.map((rz) => ({ ...rz }));
    }
    if (snap.victoryReason !== undefined) this.victoryReason = snap.victoryReason;
    if (snap.relics) this.relics?.applyNet?.(snap.relics);
    if (snap.caches) this.caches?.applyNet?.(snap.caches);
    if (snap.worldMechanics) this.worldMechanics?.applyNet?.(snap.worldMechanics);
    if (snap.disasters) this.disasters?.applyNet?.(snap.disasters);

    // 5. Replay incremental combat / destruction / terrain events (deduplicated by seq)
    if (Array.isArray(snap.events)) {
      for (let i = 0; i < snap.events.length; i++) {
        const ev = snap.events[i];
        if (!ev || (ev.seq != null && ev.seq <= this._lastAppliedEventSeq)) continue;
        if (ev.seq != null) this._lastAppliedEventSeq = ev.seq;

        if (ev.k === 'fx' && ev.fx) {
          this.pushEffect({ ...ev.fx });
        } else if (ev.k === 'beam') {
          this.beams.push({
            kind: ev.kind,
            x0: ev.x0,
            y0: ev.y0,
            z0: ev.z0,
            x1: ev.x1,
            y1: ev.y1,
            z1: ev.z1,
            team: ev.team,
            life: ev.life || 0.3,
            maxLife: ev.maxLife || ev.life || 0.3,
          });
        } else if (ev.k === 'prop') {
          const prop = this._propById.get(ev.propId);
          if (prop && prop.state === 'intact') {
            prop.state = 'collapsing';
            prop.hp = 0;
            prop.collapseProgress = 0;
            this._collapsingProps.push(prop);
            this.propsVersion++;
            this._alertCivilians(prop.x, prop.z, 20);
          }
        } else if (ev.k === 'crater') {
          this.createCrater(ev.wx, ev.wz, ev.radius, ev.depth);
        } else if (ev.k === 'clearCrystal') {
          this.clearCrystalsInArea(ev.tx, ev.tz, ev.w, ev.h);
        } else if (ev.k === 'flat') {
          if (typeof this.map.flattenCraterArea === 'function') {
            const fb = this.map.flattenCraterArea(ev.tx, ev.tz, ev.w, ev.h);
            if (fb) {
              this._mergeTerrainDirtyBounds(
                (fb.minTx ?? ev.tx) - 1,
                (fb.maxTx ?? ev.tx + ev.w) + 1,
                (fb.minTz ?? ev.tz) - 1,
                (fb.maxTz ?? ev.tz + ev.h) + 1
              );
            }
          }
          const cMinX = (ev.tx - 0.4) * TILE_SIZE;
          const cMaxX = (ev.tx + ev.w + 0.4) * TILE_SIZE;
          const cMinZ = (ev.tz - 0.4) * TILE_SIZE;
          const cMaxZ = (ev.tz + ev.h + 0.4) * TILE_SIZE;
          for (let ri = this.rubblePiles.length - 1; ri >= 0; ri--) {
            const r = this.rubblePiles[ri];
            if (r.x >= cMinX && r.x <= cMaxX && r.z >= cMinZ && r.z <= cMaxZ) {
              this.rubblePiles.splice(ri, 1);
              this.rubbleVersion++;
            }
          }
          for (let wi = this.wreckage.length - 1; wi >= 0; wi--) {
            const w = this.wreckage[wi];
            if (w.x >= cMinX && w.x <= cMaxX && w.z >= cMinZ && w.z <= cMaxZ) {
              this.wreckage.splice(wi, 1);
              this.wreckageVersion++;
            }
          }
        } else if (ev.k === 'rubble') {
          if (!this.rubblePiles.some((r) => r.id === ev.id)) {
            this.rubblePiles.push({
              id: ev.id,
              x: ev.x,
              y: this.map.getHeightAtWorld(ev.x, ev.z),
              z: ev.z,
              yaw: ev.yaw,
              scale: ev.scale,
              kind: 'building',
              bornAt: this.time,
              smokeUntil: this.time + 26,
              tx: ev.tx,
              tz: ev.tz,
            });
            if (this.rubblePiles.length > MAX_RUBBLE_PILES) this.rubblePiles.shift();
            this.rubbleVersion++;
          }
        } else if (ev.k === 'wreck') {
          if (!this.wreckage.some((w) => w.id === ev.id)) {
            this.wreckage.push({
              id: ev.id,
              x: ev.x,
              y: this.map.getHeightAtWorld(ev.x, ev.z),
              z: ev.z,
              yaw: ev.yaw,
              scale: ev.scale,
              colorStyle: ev.colorStyle ?? 0,
              bornAt: this.time,
              smokeUntil: this.time + 18,
            });
            if (this.wreckage.length > MAX_WRECKAGE) this.wreckage.shift();
            this.wreckageVersion++;
          }
        } else if (ev.k === 'selSwap') {
          this._selectionSwaps.push({ team: ev.team, oldId: ev.oldId, newId: ev.newId });
        }
      }
    }

    this._rebuildUnitSpatialGrid();
    return true;
  },
};
