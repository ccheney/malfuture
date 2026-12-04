/**
 * Entity model lookup, articulated part animation (turrets, barrels, harvester scoops,
 * crane/radar/gate animation), renderable list building, and G-Buffer entity & MRT pass.
 */

import { TILE_SIZE, clamp, lerp, lerpAngle, Mat4 } from '../math.js';
import { PALETTE } from '../../assets/palette.js';
import { BUILDINGS, UNITS } from '../../game/config.js';
import { getUnitSecondaryMotion, getUnitVeterancyStyle, getUnitStealthFade } from '../wave2Renderer.js';
import {
  getUnitVisualScale,
  getFactionColors,
  encodeObjectId,
  type CameraLike,
  type CullBounds,
  type ModelEntryLike,
  type ModelPartLike,
  type RenderEntityData,
  type RenderSimulationLike,
  type RenderUiStateLike,
  type RenderableItem,
  type RendererContext,
} from './programsAndBuffers.js';

function numVal(v: unknown, fallback = 0): number {
  return typeof v === 'number' ? v : fallback;
}

function optNum(v: unknown): number | undefined {
  return typeof v === 'number' ? v : undefined;
}

function strVal(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

export const entityPassMethods = {
  _getBuildingModel(this: RendererContext, type: string, faction = 'ironbloom'): ModelEntryLike | null {
    const lib = this.modelLibrary;
    if (!lib) return null;
    const fac = faction || 'ironbloom';
    return (
      lib.buildingsByFaction?.[fac]?.[type] ||
      lib.buildingsByFaction?.ironbloom?.[type] ||
      lib.buildings?.[type] ||
      lib.models?.[type] ||
      null
    );
  },

  _getUnitModel(this: RendererContext, type: string, faction = 'ironbloom'): ModelEntryLike | null {
    const lib = this.modelLibrary;
    if (!lib) return null;
    const fac = faction || 'ironbloom';
    return (
      lib.unitsByFaction?.[fac]?.[type] ||
      lib.unitsByFaction?.ironbloom?.[type] ||
      lib.units?.[type] ||
      lib.models?.[type] ||
      null
    );
  },

  _extractPrimaryMesh(
    this: RendererContext,
    entry: ModelEntryLike | ModelEntryLike[] | null | undefined
  ): ModelPartLike | null {
    if (!entry) return null;
    if (Array.isArray(entry)) {
      return this._extractPrimaryMesh(entry[entry.length - 1]);
    }
    if (Array.isArray(entry.parts) && entry.parts.length > 0) {
      return entry.parts[0];
    }
    if (entry.mesh?.vao) return entry.mesh as ModelPartLike;
    return entry.vao ? (entry as ModelPartLike) : null;
  },

  _shouldSkipPart(
    this: RendererContext,
    part: ModelPartLike | null | undefined,
    entity: RenderEntityData | null | undefined,
    isBuilding: boolean
  ): boolean {
    if (!part || !part.vao || !part.indexCount) return true;
    const role = part.role || 'body';
    if (!isBuilding) {
      if (role === 'cargo' && numVal(entity?.cargo, 0) <= 0) return true;
      return false;
    }
    const mask = numVal(entity?.wallMask, 0);
    const tier = numVal(entity?.wallTier, 1);
    if (role === 'connN' && !(mask & 1)) return true;
    if (role === 'connE' && !(mask & 2)) return true;
    if (role === 'connS' && !(mask & 4)) return true;
    if (role === 'connW' && !(mask & 8)) return true;
    if (role === 'tier2' && tier < 2) return true;
    if (role === 'tier3' && tier < 3) return true;
    return false;
  },

  _computeNormalMat3(this: RendererContext, m: Float32Array): Float32Array {
    // Upper-left 3x3 inverse transpose for uniform/non-uniform scaling
    const a00 = m[0],
      a01 = m[1],
      a02 = m[2];
    const a10 = m[4],
      a11 = m[5],
      a12 = m[6];
    const a20 = m[8],
      a21 = m[9],
      a22 = m[10];

    const b01 = a22 * a11 - a12 * a21;
    const b11 = -a22 * a10 + a12 * a20;
    const b21 = a21 * a10 - a11 * a20;
    let det = a00 * b01 + a01 * b11 + a02 * b21;
    if (!det) {
      this._normalMat.set([1, 0, 0, 0, 1, 0, 0, 0, 1]);
      return this._normalMat;
    }
    det = 1.0 / det;
    const out = this._normalMat;
    out[0] = b01 * det;
    out[1] = (-a22 * a01 + a02 * a21) * det;
    out[2] = (a12 * a01 - a02 * a11) * det;
    out[3] = b11 * det;
    out[4] = (a22 * a00 - a02 * a20) * det;
    out[5] = (-a12 * a00 + a02 * a10) * det;
    out[6] = b21 * det;
    out[7] = (-a21 * a00 + a01 * a20) * det;
    out[8] = (a11 * a00 - a01 * a10) * det;
    return out;
  },

  _computePartMatrix(
    this: RendererContext,
    out: Float32Array,
    parentMat: Float32Array,
    part: ModelPartLike,
    entity: RenderEntityData,
    isBuilding: boolean,
    time: number,
    sim: RenderSimulationLike | null | undefined,
    allParts: ModelPartLike[] | null = null
  ): void {
    const role = part.role || 'body';
    const pivot = part.pivot || [0, 0, 0];
    let rx = 0,
      ry = 0,
      rz = 0;
    let tx = 0,
      ty = 0,
      tz = 0;
    let sx = 1,
      sy = 1,
      sz = 1;

    if (isBuilding) {
      const teamIdx = numVal(entity.team, 0);
      const teamState = sim?.teams?.[teamIdx];
      const buildProg = optNum(entity.buildProgress);
      const constructing = buildProg !== undefined && buildProg < 1.0;
      const poweredOff = Boolean(entity.poweredOff) || constructing;
      const eFaction = strVal(entity.faction);
      const lowPower = Boolean(entity.lowPower || teamState?.lowPower || (eFaction && sim?.lowPower?.[eFaction]));
      const powerMult = poweredOff ? 0.0 : lowPower ? 0.35 : 1.0;

      if (role === 'radar' || role === 'dish') {
        ry = poweredOff ? 0 : time * 0.8 * powerMult;
      } else if (role === 'crane') {
        const queues = teamState?.queues as { building?: unknown[]; vehicle?: unknown[] } | undefined;
        const active =
          !poweredOff &&
          (Boolean(entity.active) || (queues?.building?.length ?? 0) > 0 || (queues?.vehicle?.length ?? 0) > 0);
        ry = active ? Math.sin(time * 1.4) * 0.35 : 0;
      } else if (role === 'turbine') {
        ry = time * 3.8 * powerMult;
      } else if (role === 'ring' || role === 'holo') {
        ry = poweredOff ? 0 : -time * 1.6 * powerMult;
        ty = poweredOff ? 0 : Math.sin(time * 2.0) * 0.15;
      } else if (role === 'beacon') {
        const pulse =
          entity.type === 'scrapPile'
            ? 1.0 + 0.14 * Math.sin(time * 3.4 + numVal(entity.id, 0))
            : !poweredOff && Boolean(entity.unloading)
              ? 1.0 + 0.15 * Math.sin(time * 8.0)
              : 1.0;
        sx = pulse;
        sy = pulse;
        sz = pulse;
      } else if (role === 'crusher') {
        ry = poweredOff ? 0 : entity.unloading ? time * 5.2 : time * 0.8;
      } else if (role === 'cargo' && entity.type === 'silo') {
        const cap = Math.max(1, numVal(teamState?.storageCap, 1500));
        const fill = clamp(numVal(teamState?.credits, 500) / cap, 0.15, 1.0);
        sy = fill;
      } else if (role === 'turret' || role === 'head') {
        ry = constructing ? 0 : numVal(entity.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);
      } else if (role === 'barrel') {
        if (!part.parent) ry = constructing ? 0 : numVal(entity.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);
        const recoil = numVal(entity.recoil, 0);
        tz = recoil ? -Math.abs(recoil) * 0.7 : 0;
      } else if (role === 'spire' || role === 'crystal') {
        const charge = poweredOff ? 0 : numVal(entity.charge, 0);
        ry = poweredOff ? 0 : time * (0.9 + charge * 4.5);
        ty = poweredOff ? 0 : charge * 0.25;
      } else if (role === 'gateDoor') {
        const open = clamp(numVal(entity.gateOpen, 0), 0, 1);
        sy = Math.max(0.06, 1.0 - open * 0.94);
        ty = -open * 0.56;
      }
    } else {
      const walkPhase = numVal(entity.walkPhase, 0);
      const spd = Math.hypot(numVal(entity.vx, 0), numVal(entity.vz, 0));
      const moving = Boolean(entity.moving) || spd > 0.2 || numVal(entity.speedNow, 0) > 0.2;
      const stateStr = String(entity.state || '').toLowerCase();
      const sm = getUnitSecondaryMotion(entity, time);

      if (role === 'chassis' || role === 'body') {
        if (entity.type === 'harvester' && moving) {
          rx = Math.sin(time * 9.0) * 0.03;
        } else if (entity.type === 'scout') {
          rz = optNum(entity.roll) ?? clamp(numVal(entity.angularVel, 0) * 0.15, -0.18, 0.18);
        } else if (moving && (entity.type === 'droid' || entity.type === 'purge')) {
          ty = Math.abs(Math.sin(walkPhase)) * 0.06;
        }
        rx += sm.chassisPitch;
        rz += sm.chassisRoll;
        ty += sm.chassisBob;
        const windRoll = numVal(entity.windRoll, 0);
        if (windRoll) rz += windRoll;
      } else if (role === 'jaw' || role === 'scoop') {
        if (stateStr === 'harvesting') {
          rx = -0.05 + Math.sin(time * Math.PI * 2 * 4.5) * 0.2;
        }
      } else if (role === 'cargo') {
        const cargoAmt = numVal(entity.cargo, 0);
        if (cargoAmt <= 0) {
          sy = 0;
        } else {
          const defaultCap =
            entity.type === 'salvager' ? UNITS.salvager?.cargoCap || 32 : UNITS.harvester?.cargoCapacity || 35;
          const cap = numVal(entity.cargoCapacity, 0) || numVal(entity.cargoCap, 0) || defaultCap;
          const frac = clamp(cargoAmt / cap, 0, 1);
          sy = Math.max(0.05, frac);
        }
      } else if (role === 'crane') {
        const gathering = stateStr.includes('gather') || stateStr.includes('salvage');
        ry = gathering ? Math.sin(time * 2.2) * 0.4 : Math.sin(time * 0.7 + numVal(entity.id, 0)) * 0.06;
        rx = gathering ? Math.sin(time * 4.4) * 0.12 : 0;
      } else if (role === 'turret') {
        ry = numVal(entity.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);
      } else if (role === 'barrel') {
        if (!part.parent) ry = numVal(entity.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);
        const recoil = numVal(entity.recoil, 0);
        tz = recoil ? -Math.abs(recoil) : sm.barrelOffsetZ;
        rx += sm.barrelPitch;
      } else if (role === 'antenna' || role === 'mast') {
        rx += sm.antennaWhipX;
        rz += sm.antennaWhipZ;
        ty += sm.antennaBob;
      } else if (role === 'torso') {
        ty = moving ? Math.abs(Math.sin(walkPhase)) * 0.12 : 0;
        ry = numVal(entity.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);
      } else if (role === 'legL') {
        rx = moving ? Math.sin(walkPhase) * 0.45 : 0;
      } else if (role === 'legR') {
        rx = moving ? -Math.sin(walkPhase) * 0.45 : 0;
      } else if (role === 'rotor') {
        ry = time * 18.0;
      } else if (role === 'ring') {
        ry = -time * 2.6;
        rx = Math.sin(time * 2.0 + numVal(entity.id, 0)) * 0.22;
      } else if (role === 'beacon') {
        ry = time * 4.5;
        const p = 1.0 + 0.12 * Math.sin(time * 6.0);
        sx = p;
        sy = p;
        sz = p;
      } else if (role === 'radar') {
        ry = time * 2.0;
      } else if (role === 'crystal') {
        ry = time * 1.6;
        ty = Math.sin(time * 3.2 + numVal(entity.id, 0)) * 0.05;
      }
    }

    const [px, py, pz] = pivot;
    if (part.parent && allParts) {
      const parentPart = allParts.find((p) => p.role === part.parent);
      if (parentPart) {
        const pPivot = parentPart.pivot || [0, 0, 0];
        const buildProg = optNum(entity.buildProgress);
        const constructing = isBuilding && buildProg !== undefined && buildProg < 1.0;
        const pYaw = constructing ? 0 : numVal(entity.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);
        const tmpA = this._tmpMatA;
        const tmpB = this._tmpMatB;
        const tmpC = this._tmpMatC;
        Mat4.fromTRS(tmpA, pPivot[0], pPivot[1], pPivot[2], 0, pYaw, 0, 1, 1, 1);
        Mat4.fromTRS(tmpB, px + tx, py + ty, pz + tz, rx, ry, rz, sx, sy, sz);
        Mat4.multiply(tmpC, tmpA, tmpB);
        Mat4.multiply(out, parentMat, tmpC);
        return;
      }
    }

    if (
      px === 0 &&
      py === 0 &&
      pz === 0 &&
      rx === 0 &&
      ry === 0 &&
      rz === 0 &&
      tx === 0 &&
      ty === 0 &&
      tz === 0 &&
      sx === 1 &&
      sy === 1 &&
      sz === 1
    ) {
      out.set(parentMat);
      return;
    }

    // Pivot-local transform: T(pivot + offset) * R * S
    Mat4.fromTRS(this._localPartMat, px + tx, py + ty, pz + tz, rx, ry, rz, sx, sy, sz);
    Mat4.multiply(out, parentMat, this._localPartMat);
  },

  _buildRenderables(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    time: number,
    alpha: number,
    camBounds: CullBounds | null = null,
    shadowBounds: CullBounds | null = null
  ): RenderableItem[] {
    const drawList: RenderableItem[] = [];
    let objCounter = 1;
    const models = this.modelLibrary?.models || {};
    const cMinX = camBounds ? camBounds.minX : -1e9;
    const cMaxX = camBounds ? camBounds.maxX : 1e9;
    const cMinZ = camBounds ? camBounds.minZ : -1e9;
    const cMaxZ = camBounds ? camBounds.maxZ : 1e9;
    const sMinX = shadowBounds ? shadowBounds.minX : -1e9;
    const sMaxX = shadowBounds ? shadowBounds.maxX : 1e9;
    const sMinZ = shadowBounds ? shadowBounds.minZ : -1e9;
    const sMaxZ = shadowBounds ? shadowBounds.maxZ : 1e9;

    // Buildings
    const buildings = sim?.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i] as RenderEntityData | undefined;
      if (!b || (b.hp !== undefined && b.hp <= 0)) continue;
      const bType = strVal(b.type);
      const bTeam = numVal(b.team, 0);
      const teamFaction = strVal(b.faction) || strVal(sim?.teams?.[bTeam]?.faction) || 'ironbloom';
      const model = this._getBuildingModel(bType, teamFaction);
      if (!model || !Array.isArray(model.parts)) continue;

      const def = BUILDINGS[bType] || { w: 2, h: 2 };
      const bw = b.w ?? def.w;
      const bh = b.h ?? def.h;
      const btx = b.tx ?? Math.floor((b.x ?? 0) / TILE_SIZE - bw * 0.5);
      const btz = b.tz ?? Math.floor((b.z ?? 0) / TILE_SIZE - bh * 0.5);
      const wx = b.x ?? (btx + bw * 0.5) * TILE_SIZE;
      const wz = b.z ?? (btz + bh * 0.5) * TILE_SIZE;
      const pad = Math.max(bw, bh) * TILE_SIZE * 0.65 + 4.0;
      const inCamera = wx + pad >= cMinX && wx - pad <= cMaxX && wz + pad >= cMinZ && wz - pad <= cMaxZ;
      const inShadow = wx + pad >= sMinX && wx - pad <= sMaxX && wz + pad >= sMinZ && wz - pad <= sMaxZ;
      if (!inCamera && !inShadow) continue;
      if (!this._isFriendlyTeam(sim, bTeam) && !this._isBuildingExplored(sim, btx, btz, bw, bh)) continue;

      const wy = b.y ?? this.sampleTerrainHeight(wx, wz);
      const buildProg = optNum(b.buildProgress) ?? (b.built === false ? 0.5 : 1.0);
      const baseScaleY = buildProg < 1.0 ? 0.14 + 0.86 * buildProg : 1.0;
      const isWallB = Boolean('isWall' in def && def.isWall);
      const yardTier = bType === 'yard' && buildProg >= 0.99 ? clamp(numVal(b.yardTier, 1), 1, 4) : 1;
      const tierXZ = yardTier > 1 ? 1.0 + (yardTier - 1) * 0.04 : 1.0;
      const tierY = yardTier > 1 ? 1.0 + (yardTier - 1) * 0.085 : 1.0;
      const bSx = (isWallB ? 1.0 : 1.2) * tierXZ;
      const bSy = baseScaleY * (isWallB ? 1.25 : 1.32) * tierY;
      const bSz = (isWallB ? 1.0 : 1.2) * tierXZ;

      drawList.push({
        entity: b,
        model: { parts: model.parts },
        isBuilding: true,
        inCamera,
        inShadow,
        wx,
        wy,
        wz,
        yaw: numVal(b.yaw, 0),
        sx: bSx,
        sy: bSy,
        sz: bSz,
        objectId: encodeObjectId(objCounter++),
        factionColors: this._getEntityTeamColors(sim, b),
        emissiveBoost:
          buildProg < 1.0
            ? 0.7 + 0.45 * Math.sin(time * 7.0 + i)
            : b.poweredOff
              ? 0.08
              : bType === 'obelisk'
                ? 1.0 + numVal(b.charge, 0) * 1.5
                : bType === 'yard'
                  ? 1.0 + (yardTier - 1) * 0.22
                  : 1.0,
        buildProgress: buildProg,
        hitFlash: numVal(b.hitFlash, 0),
      });

      // Parked / under-assembly Starlink carrier rocket atop completed Launchpad
      const rocketModel = this.modelLibrary?.ambient?.orbital_rocket;
      const rocketStage = strVal(b.rocketStage, 'empty');
      if (
        bType === 'launchpad' &&
        buildProg >= 0.99 &&
        rocketModel &&
        Array.isArray(rocketModel.parts) &&
        (rocketStage === 'building_rocket' ||
          rocketStage === 'rocket_ready' ||
          rocketStage === 'building_sat' ||
          rocketStage === 'ready_to_launch')
      ) {
        const rocketScaleY =
          rocketStage === 'building_rocket' ? clamp(0.25 + numVal(b.rocketProgress, 0) * 0.75, 0.25, 1.0) : 1.0;
        drawList.push({
          entity: b,
          model: { parts: rocketModel.parts },
          isBuilding: false,
          inCamera,
          inShadow,
          wx,
          wy: wy + 0.56 * bSy,
          wz,
          yaw: 0,
          sx: 1.0,
          sy: rocketScaleY,
          sz: 1.0,
          objectId: encodeObjectId(objCounter++),
          factionColors: this._getEntityTeamColors(sim, b),
          emissiveBoost:
            rocketStage === 'ready_to_launch'
              ? 1.55 + 0.25 * Math.sin(time * 5.0)
              : rocketStage === 'building_sat'
                ? 1.25
                : 0.95,
          buildProgress: rocketStage === 'building_rocket' ? numVal(b.rocketProgress, 0) : 1.0,
          hitFlash: 0,
        });
      }
    }

    // Ascending Orbital Rockets launched from Launchpads
    const rocketModel = this.modelLibrary?.ambient?.orbital_rocket;
    if (rocketModel && Array.isArray(rocketModel.parts)) {
      const orbitalSats = sim?.orbitalSats || (sim?.orbitalSat ? [sim.orbitalSat] : []);
      for (let sIdx = 0; sIdx < orbitalSats.length; sIdx++) {
        const sat = orbitalSats[sIdx];
        const rockets = sat?.launchingRockets || [];
        for (let rIdx = 0; rIdx < rockets.length; rIdx++) {
          const r = rockets[rIdx];
          if (!r) continue;
          const rTeam = numVal(r.team ?? sat?.team, 0);
          const rtx = Math.floor(r.x / TILE_SIZE);
          const rtz = Math.floor(r.z / TILE_SIZE);
          if (!this._isFriendlyTeam(sim, rTeam) && !this._isBuildingExplored(sim, rtx - 1, rtz - 1, 2, 2)) continue;
          drawList.push({
            entity: { id: r.id ?? 900000 + rIdx, team: rTeam, yaw: 0 },
            model: { parts: rocketModel.parts },
            isBuilding: false,
            inCamera: true,
            inShadow: r.y < 24,
            wx: r.x,
            wy: r.y,
            wz: r.z,
            yaw: numVal(r.age, 0) * 0.45,
            sx: 1.08,
            sy: 1.08,
            sz: 1.08,
            objectId: encodeObjectId(objCounter++),
            factionColors: this._getEntityTeamColors(sim, { team: rTeam }),
            emissiveBoost: 1.9,
            buildProgress: 1.0,
            hitFlash: 0,
          });
        }
      }
    }

    // Map Salvage Relays (neutral / captured Alloy capture points)
    const salvageNodes = sim?.salvageNodes || [];
    const salvageModel = models.salvageNode;
    if (salvageModel && Array.isArray(salvageModel.parts)) {
      for (let i = 0; i < salvageNodes.length; i++) {
        const sn = salvageNodes[i];
        if (!sn) continue;
        const inCamera = sn.x + 5 >= cMinX && sn.x - 5 <= cMaxX && sn.z + 5 >= cMinZ && sn.z - 5 <= cMaxZ;
        const inShadow = sn.x + 5 >= sMinX && sn.x - 5 <= sMaxX && sn.z + 5 >= sMinZ && sn.z - 5 <= sMaxZ;
        if (!inCamera && !inShadow) continue;
        const snTx = sn.tx ?? Math.floor(sn.x / TILE_SIZE);
        const snTz = sn.tz ?? Math.floor(sn.z / TILE_SIZE);
        if (!this._isBuildingExplored(sim, snTx, snTz, 1, 1)) continue;
        const factionColors =
          sn.owner >= 0
            ? this._getEntityTeamColors(sim, { team: sn.owner })
            : {
                primary: PALETTE.metal.gunmetal,
                secondary: PALETTE.fx.gold,
                accent: PALETTE.vitrix.voltaicMid,
              };
        drawList.push({
          entity: { id: 90000 + sn.id, yaw: sn.animPhase || 0, animPhase: sn.animPhase || 0, type: 'salvageNode' },
          model: { parts: salvageModel.parts },
          isBuilding: true,
          inCamera,
          inShadow,
          wx: sn.x,
          wy: sn.y ?? this.sampleTerrainHeight(sn.x, sn.z),
          wz: sn.z,
          yaw: 0,
          sx: 1,
          sy: 1,
          sz: 1,
          objectId: encodeObjectId(objCounter++),
          factionColors,
          emissiveBoost: sn.owner >= 0 ? 1.25 : 0.7,
          buildProgress: 1.0,
          hitFlash: 0,
        });
      }
    }

    // World Scrap Yards / Salvage Fields (finite Alloy deposits scaling with remaining amount)
    const scrapFields = sim?.scrapFields || [];
    const scrapModel = this.modelLibrary?.features?.scrapPile || this.modelLibrary?.models?.scrapPile;
    if (scrapModel && Array.isArray(scrapModel.parts)) {
      for (let i = 0; i < scrapFields.length; i++) {
        const sf = scrapFields[i];
        if (!sf || (sf.amount ?? 0) <= 0) continue;
        const wx = sf.x ?? ((sf.tx ?? 0) + 0.5) * TILE_SIZE;
        const wz = sf.z ?? ((sf.tz ?? 0) + 0.5) * TILE_SIZE;
        const tx = sf.tx ?? Math.floor(wx / TILE_SIZE);
        const tz = sf.tz ?? Math.floor(wz / TILE_SIZE);
        const inCamera = wx + 5 >= cMinX && wx - 5 <= cMaxX && wz + 5 >= cMinZ && wz - 5 <= cMaxZ;
        const inShadow = wx + 5 >= sMinX && wx - 5 <= sMaxX && wz + 5 >= sMinZ && wz - 5 <= sMaxZ;
        if (!inCamera && !inShadow) continue;
        if (!this._isBuildingExplored(sim, tx, tz, 1, 1)) continue;
        const wy = sf.y ?? this.sampleTerrainHeight(wx, wz);
        const maxAmt = Math.max(1, sf.maxAmount || 3200);
        const frac = clamp((sf.amount || 0) / maxAmt, 0, 1);
        const sc = 0.45 + 0.55 * frac;
        const yaw = sf.yaw ?? (i * 1.73) % (Math.PI * 2);
        drawList.push({
          entity: { id: 85000 + (sf.id ?? i), yaw, type: 'scrapPile' },
          model: { parts: scrapModel.parts },
          isBuilding: true,
          inCamera,
          inShadow,
          wx,
          wy,
          wz,
          yaw,
          sx: sc,
          sy: sc,
          sz: sc,
          objectId: encodeObjectId(objCounter++),
          factionColors: {
            primary: PALETTE.metal.gunmetal,
            secondary: PALETTE.fx.explosionCore,
            accent: PALETTE.fx.gold,
          },
          emissiveBoost: 0.78 + 0.44 * frac,
          buildProgress: 1.0,
          hitFlash: 0,
        });
      }
    }

    // Units
    const units = sim?.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i] as RenderEntityData | undefined;
      if (!u || (u.hp !== undefined && u.hp <= 0)) continue;
      const uType = strVal(u.type);
      const uTeam = numVal(u.team, 0);
      const teamFaction = strVal(u.faction) || strVal(sim?.teams?.[uTeam]?.faction) || 'ironbloom';
      const model = this._getUnitModel(uType, teamFaction);
      if (!model || !Array.isArray(model.parts)) continue;

      const ux = numVal(u.x, 0);
      const uz = numVal(u.z, 0);
      const wx = lerp(numVal(u.prevX, ux), ux, alpha);
      const wz = lerp(numVal(u.prevZ, uz), uz, alpha);
      const uPad = 4.5;
      const inCamera = wx + uPad >= cMinX && wx - uPad <= cMaxX && wz + uPad >= cMinZ && wz - uPad <= cMaxZ;
      const inShadow = wx + uPad >= sMinX && wx - uPad <= sMaxX && wz + uPad >= sMinZ && wz - uPad <= sMaxZ;
      if (!inCamera && !inShadow) continue;
      if (!this._isFriendlyTeam(sim, uTeam) && !this._isWorldVisible(sim, wx, wz)) continue;
      let wy = this.sampleTerrainHeight(wx, wz);
      const isFlying = Boolean(u.flying || UNITS[uType]?.flying);
      if (isFlying) {
        const hoverH = optNum(u.hoverHeight) ?? UNITS[uType]?.hoverHeight ?? 3.8;
        wy += hoverH + Math.sin(time * 4 + numVal(u.id, i)) * 0.14;
      } else if (u.maglev || UNITS[uType]?.maglev) {
        const hoverOff = optNum(u.hoverOffset) ?? UNITS[uType]?.hoverOffset ?? 0.35;
        wy =
          (optNum(u.y) !== undefined ? numVal(u.y, wy) : wy) + hoverOff + Math.sin(time * 6 + numVal(u.id, i)) * 0.05;
      } else if (optNum(u.y) !== undefined) {
        wy = numVal(u.y, wy);
      }
      const uYaw = numVal(u.yaw, 0);
      const yaw = lerpAngle(numVal(u.prevYaw, uYaw), uYaw, alpha);
      const uScale = getUnitVisualScale(uType);

      drawList.push({
        entity: u,
        model: { parts: model.parts },
        isBuilding: false,
        inCamera,
        inShadow,
        wx,
        wy,
        wz,
        yaw,
        sx: uScale,
        sy: uScale,
        sz: uScale,
        objectId: encodeObjectId(objCounter++),
        factionColors: this._getEntityTeamColors(sim, u),
        emissiveBoost: 1.0,
        buildProgress: 1.0,
        hitFlash: numVal(u.hitFlash, 0),
      });
    }

    // Seep Mother Nodes
    const seeps = sim?.seeps || sim?.map?.seepNodes || sim?.map?.seeps || this.map?.seepNodes || this.map?.seeps || [];
    const seepModel = this.modelLibrary?.crystals?.seep;
    if (seepModel) {
      const parts: ModelPartLike[] = Array.isArray(seepModel.parts) ? seepModel.parts : [seepModel as ModelPartLike];
      for (let i = 0; i < seeps.length; i++) {
        const s = seeps[i];
        if (!s) continue;
        const wx = optNum(s.x) ?? (numVal(s.tx, 0) + 0.5) * TILE_SIZE;
        const wz = optNum(s.z) ?? (numVal(s.tz, 0) + 0.5) * TILE_SIZE;
        const tx = optNum(s.tx) ?? Math.floor(wx / TILE_SIZE);
        const tz = optNum(s.tz) ?? Math.floor(wz / TILE_SIZE);
        const inCamera = wx + 5 >= cMinX && wx - 5 <= cMaxX && wz + 5 >= cMinZ && wz - 5 <= cMaxZ;
        const inShadow = wx + 5 >= sMinX && wx - 5 <= sMaxX && wz + 5 >= sMinZ && wz - 5 <= sMaxZ;
        if (!inCamera && !inShadow) continue;
        if (!this._isBuildingExplored(sim, tx, tz, 1, 1)) continue;
        const wy = optNum(s.y) ?? this.sampleTerrainHeight(wx, wz);
        drawList.push({
          entity: s as RenderEntityData,
          model: { parts },
          isBuilding: true,
          inCamera,
          inShadow,
          wx,
          wy,
          wz,
          yaw: numVal(s.yaw, 0),
          sx: 1,
          sy: 1,
          sz: 1,
          objectId: encodeObjectId(objCounter++),
          factionColors: {
            primary: PALETTE.vitrix.voltaicMid,
            secondary: PALETTE.vitrix.viridianCore,
            accent: PALETTE.terrain.cliff,
          },
          emissiveBoost: 1.15 + 0.25 * Math.sin(time * 2.5 + i),
          buildProgress: 1.0,
          hitFlash: 0,
        });
      }
    }

    // Dynamic / Preview Props (static map.props are hardware-instanced via _propBatches)
    const previewProps = sim?.previewProp ? [sim.previewProp] : sim?.dynamicProps || [];
    if (previewProps.length > 0) {
      const propModels = this.modelLibrary?.props || {};
      for (let i = 0; i < previewProps.length; i++) {
        const p = previewProps[i];
        if (!p) continue;
        const pm = propModels[p.type] || propModels.rockCrag || propModels.ruin;
        if (!pm) continue;
        const parts: ModelPartLike[] = Array.isArray(pm.parts) ? pm.parts : [pm as ModelPartLike];
        const wx = p.x ?? 0;
        const wz = p.z ?? 0;
        const wy = p.y ?? this.sampleTerrainHeight(wx, wz);
        const sc = p.scale ?? 1.0;
        drawList.push({
          entity: p as unknown as RenderEntityData,
          model: { parts },
          isBuilding: false,
          inCamera: true,
          inShadow: true,
          wx,
          wy,
          wz,
          yaw: p.yaw || 0,
          sx: sc,
          sy: sc,
          sz: sc,
          objectId: encodeObjectId(objCounter++),
          factionColors: getFactionColors('ironbloom'),
          emissiveBoost: 1.0,
          buildProgress: 1.0,
          hitFlash: 0,
        });
      }
    }

    return drawList;
  },

  _drawEntitiesGBuffer(
    this: RendererContext,
    drawList: RenderableItem[],
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number
  ): void {
    if (drawList.length === 0) return;
    const gl = this.gl;
    const mProg = this.programs.meshCel;
    if (!mProg) return;
    const u = mProg._uniforms;
    gl.useProgram(mProg);
    this._bindCommonLightingUniforms(mProg, camera, time);

    for (let i = 0; i < drawList.length; i++) {
      const item = drawList[i];
      if (!item.inCamera) continue;
      Mat4.fromTRS(this._modelMat, item.wx, item.wy, item.wz, 0, item.yaw, 0, item.sx, item.sy, item.sz);

      gl.uniform1f(u.uObjectId, item.objectId);
      gl.uniform3fv(u.uFactionPrimary, item.factionColors.primary);
      gl.uniform3fv(u.uFactionSecondary, item.factionColors.secondary);
      gl.uniform3fv(u.uFactionAccent, item.factionColors.accent);
      gl.uniform1f(u.uHitFlash, item.hitFlash);
      gl.uniform1f(u.uEmissiveBoost, item.emissiveBoost);
      gl.uniform1f(u.uBuildProgress, item.buildProgress);
      if (!item.isBuilding) {
        const vetStyle = getUnitVeterancyStyle(item.entity);
        if (u.uVetRank) gl.uniform1f(u.uVetRank, vetStyle.vetRank);
        if (u.uVetTrimColor) gl.uniform3fv(u.uVetTrimColor, vetStyle.trimColor || [1, 0.84, 0.25]);
        if (u.uStealthFade)
          gl.uniform1f(
            u.uStealthFade,
            getUnitStealthFade(item.entity, sim as Parameters<typeof getUnitStealthFade>[1])
          );
      } else {
        if (u.uVetRank) gl.uniform1f(u.uVetRank, 0.0);
        if (u.uVetTrimColor) gl.uniform3f(u.uVetTrimColor, 1.0, 0.84, 0.25);
        if (u.uStealthFade) {
          const sleeperStealth = item.entity?.type === 'sleeper' && item.entity?.stealthed ? 0.72 : 0.0;
          gl.uniform1f(u.uStealthFade, sleeperStealth);
        }
      }
      if (u.uEntitySnow) {
        const entitySnow = optNum(item.entity?.snowCover);
        let snowAmt = item.isBuilding
          ? item.buildProgress >= 0.99
            ? (entitySnow ?? this._envUniforms.snow * 0.92)
            : 0.0
          : (entitySnow ?? (item.entity?.flying ? 0.0 : this._envUniforms.snow * 0.5));
        if (!item.isBuilding && (item.entity?.inCryoLeak || numVal(item.entity?.cryoChillTimer, 0) > 0)) {
          snowAmt = Math.max(snowAmt, 0.78);
        }
        gl.uniform1f(u.uEntitySnow, clamp(snowAmt, 0, 1));
      }

      const parts = item.model.parts;
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        if (this._shouldSkipPart(part, item.entity, item.isBuilding)) continue;

        this._computePartMatrix(
          this._worldPartMat,
          this._modelMat,
          part,
          item.entity,
          item.isBuilding,
          time,
          sim,
          parts
        );
        gl.uniformMatrix4fv(u.uModel, false, this._worldPartMat);
        gl.uniformMatrix3fv(u.uNormalMat, false, this._computeNormalMat3(this._worldPartMat));

        // Cargo color override on Bulk Harvester rear cargo mesh (Salvager keeps metallic scrap vertex colors)
        if (!item.isBuilding && part.role === 'cargo' && item.entity?.type !== 'salvager') {
          const isVoltaic = item.entity.cargoType === 'voltaic' || item.entity.cargoVariant === 2;
          const cCol = isVoltaic ? PALETTE.vitrix.voltaicMid : PALETTE.vitrix.viridianCore;
          gl.uniform3fv(u.uTint, cCol);
        } else {
          gl.uniform3f(u.uTint, 1, 1, 1);
        }

        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_INT, 0);
        this._stats.drawCalls++;
        this._stats.triangles += part.indexCount / 3;
      }
    }
  },

  _drawGBufferPass(
    this: RendererContext,
    drawList: RenderableItem[],
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    uiState: RenderUiStateLike | null = null
  ): void {
    const gl = this.gl;
    if (!this.gbuffer) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.gbuffer.fbo);
    gl.viewport(0, 0, this.gbuffer.width, this.gbuffer.height);

    // Ensure depth/color write masks are enabled BEFORE clearing, or prior passes can mask depth clears
    gl.depthMask(true);
    gl.colorMask?.(true, true, true, true);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    // Clear each MRT attachment cleanly
    gl.clearBufferfv(gl.COLOR, 0, [PALETTE.ink[0], PALETTE.ink[1], PALETTE.ink[2], 1.0]);
    gl.clearBufferfv(gl.COLOR, 1, [0.5, 0.5, 1.0, 0.0]);
    gl.clearBufferfv(gl.COLOR, 2, [0.0, 0.0, 0.0, 0.0]);
    gl.clearBufferfv(gl.DEPTH, 0, [1.0]);

    // 1. Terrain
    this._drawTerrainGBuffer(sim, camera, time, uiState);

    // 2. Buildings, Units, Seeps, Props
    this._drawEntitiesGBuffer(drawList, sim, camera, time);

    // 3 & 4. Hardware-Instanced Props, Ambients, Debris & Vitrix Crystals
    this._drawInstancedGBuffer(camera, time);

    this.expansionRenderer?.renderGBuffer?.(sim, { sim, camera, time, uiState, stats: this._stats });
    this.wave2Renderer?.drawGBuffer?.({ viewProj: camera.viewProj, view: camera.view, camera, time }, sim, time);

    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  },

  _drawUnitZoomOutlines(
    this: RendererContext,
    drawList: RenderableItem[],
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number
  ): void {
    if (drawList.length === 0 || !this.gbuffer?.rt1) return;
    const camH = camera.height ?? camera.eye?.[1] ?? 48;
    const rawT = clamp((camH - 46.0) / 30.0, 0.0, 1.0);
    const zoomT = rawT * rawT * (3.0 - 2.0 * rawT);
    if (zoomT <= 0.01) return;

    const prog = this.programs.unitOutline;
    if (!prog) return;
    const gl = this.gl;
    const u = prog._uniforms;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    if (gl.blendFuncSeparate) {
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    } else {
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }

    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.gbuffer.rt1);
    if (u.uNormalDepthIdTex) gl.uniform1i(u.uNormalDepthIdTex, 0);
    if (u.uResolution) gl.uniform2f(u.uResolution, this.width, this.height);
    if (u.uViewProj) gl.uniformMatrix4fv(u.uViewProj, false, camera.viewProj);
    if (u.uView) gl.uniformMatrix4fv(u.uView, false, camera.view);
    if (u.uOutlineAlpha) gl.uniform1f(u.uOutlineAlpha, 1.0);
    if (u.uHdrEnabled) gl.uniform1f(u.uHdrEnabled, this.hdrActive ? 1.0 : 0.0);
    if (u.uHdrP3) gl.uniform1f(u.uHdrP3, this.hdrColorSpace === 'display-p3-linear' ? 1.0 : 0.0);

    const cssW = Math.max(1, this.canvas?.clientWidth || this.width);
    const dpr = clamp(this.width / cssW, 1.0, 3.0);
    const radiusPx = lerp(0.55, 2.85, zoomT) * dpr;
    if (u.uOutlineRadiusNdc) {
      gl.uniform2f(
        u.uOutlineRadiusNdc,
        (radiusPx * 2.0) / Math.max(1, this.width),
        (radiusPx * 2.0) / Math.max(1, this.height)
      );
    }

    for (let i = 0; i < drawList.length; i++) {
      const item = drawList[i];
      if (!item.inCamera || item.isBuilding || typeof item.entity?.team !== 'number') continue;
      const col = item.factionColors.primary;
      // Lift very dark faction primaries slightly so comic outlines pop against dark asphalt
      const maxC = Math.max(col[0] ?? 0, col[1] ?? 0, col[2] ?? 0, 0.001);
      const lift = maxC < 0.72 ? 0.78 / maxC : 1.05;
      if (u.uOutlineColor) {
        gl.uniform3f(
          u.uOutlineColor,
          clamp((col[0] ?? 1) * lift, 0, 1.2),
          clamp((col[1] ?? 1) * lift, 0, 1.2),
          clamp((col[2] ?? 1) * lift, 0, 1.2)
        );
      }
      if (u.uObjectId) gl.uniform1f(u.uObjectId, item.objectId);

      Mat4.fromTRS(this._modelMat, item.wx, item.wy, item.wz, 0, item.yaw, 0, item.sx, item.sy, item.sz);
      const parts = item.model.parts;
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        if (this._shouldSkipPart(part, item.entity, false)) continue;
        this._computePartMatrix(this._worldPartMat, this._modelMat, part, item.entity, false, time, sim, parts);
        if (u.uModel) gl.uniformMatrix4fv(u.uModel, false, this._worldPartMat);
        gl.bindVertexArray(part.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_INT, 0, 8);
        this._stats.drawCalls++;
        this._stats.triangles += (part.indexCount / 3) * 8;
      }
    }

    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
  },
};
