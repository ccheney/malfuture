/**
 * Drone swarm clouds, repair depot & self-repair micro-drones,
 * 3D battlefield radar alert pings, and hover/ground traffic light trails.
 */

import { TILE_SIZE, clamp, lerp } from '../math.js';
import { PALETTE } from '../../assets/palette.js';
import { BUILDINGS } from '../../game/config.js';
import type {
  CameraLike,
  CullBounds,
  RenderEntityData,
  RenderSimulationLike,
  RendererContext,
  RgbTuple,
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

export const fxDronesAndTrafficMethods = {
  _pushDroneSwarmFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    alpha: number,
    fxBounds: CullBounds
  ): void {
    // 2c. Live Returning Drone Swarms (sim.activeSwarms — outbound stream, attacking swirl, returning stream)
    const activeSwarms = sim?.activeSwarms || [];
    if (activeSwarms.length === 0) return;

    const { minX: fxMinX, maxX: fxMaxX, minZ: fxMinZ, maxZ: fxMaxZ } = fxBounds;
    const buildings = sim?.buildings || [];
    const units = sim?.units || [];

    for (let i = 0; i < activeSwarms.length; i++) {
      const sw = activeSwarms[i];
      if (!sw || (sw.count ?? 0) <= 0) continue;
      const swx = lerp(sw.prevX ?? sw.x ?? 0, sw.x ?? 0, alpha);
      const swz = lerp(sw.prevZ ?? sw.z ?? 0, sw.z ?? 0, alpha);
      const fallbackY = this.sampleTerrainHeight(swx, swz) + 1.4;
      const swy = lerp(sw.prevY ?? sw.y ?? fallbackY, sw.y ?? fallbackY, alpha);
      if (swx + 6 < fxMinX || swx - 6 > fxMaxX || swz + 6 < fxMinZ || swz - 6 > fxMaxZ) continue;
      if (!this._isFriendlyTeam(sim, sw.team) && !this._isWorldVisible(sim, swx, swz)) continue;

      const swFaction = sw.faction || strVal(sim?.teams?.[sw.team]?.faction) || 'ironbloom';
      const fPal = this._getFactionFxPalette(swFaction);
      const phase = sw.phase || 'outbound';

      // Resolve heading vector for outbound / returning streams
      let dirX = 0,
        dirY = 0,
        dirZ = 1;
      let launcherPos: [number, number, number] | null = null;
      if (phase === 'returning') {
        const list = sw.launcherIsBuilding ? buildings : units;
        for (let j = 0; j < list.length; j++) {
          const e = list[j] as RenderEntityData | undefined;
          if (e && e.id === sw.launcherId && !e.dead && (e.hp === undefined || e.hp > 0)) {
            const ex = e.x ?? 0;
            const ez = e.z ?? 0;
            launcherPos = [ex, (e.y ?? this.sampleTerrainHeight(ex, ez)) + 1.3, ez];
            break;
          }
        }
        if (launcherPos) {
          const dx = launcherPos[0] - swx;
          const dy = launcherPos[1] - swy;
          const dz = launcherPos[2] - swz;
          const dLen = Math.hypot(dx, dy, dz) || 1;
          dirX = dx / dLen;
          dirY = dy / dLen;
          dirZ = dz / dLen;
          // Subtle docking pulse on parent carrier/hive as surviving drones return home
          if (dLen < 4.5) {
            const dockFade = clamp(1.0 - dLen / 4.5, 0.15, 0.9);
            const rr = 0.7 + 0.4 * Math.sin(time * 12.0 + i);
            this._pushFxQuad(
              [launcherPos[0] - rr, launcherPos[1] - 0.5, launcherPos[2] - rr],
              [launcherPos[0] + rr, launcherPos[1] - 0.5, launcherPos[2] - rr],
              [launcherPos[0] + rr, launcherPos[1] - 0.5, launcherPos[2] + rr],
              [launcherPos[0] - rr, launcherPos[1] - 0.5, launcherPos[2] + rr],
              fPal.core,
              1.7,
              dockFade * 0.65,
              3.0,
              1
            );
          }
        }
      } else {
        const dx = (sw.targetX ?? swx) - swx;
        const dz = (sw.targetZ ?? swz) - swz;
        const dLen = Math.hypot(dx, dz) || 1;
        dirX = dx / dLen;
        dirY = 0;
        dirZ = dz / dLen;
      }

      // Right-hand perpendicular vector for formation spread
      const perpX = -dirZ;
      const perpZ = dirX;
      const swCount = sw.count ?? 0;
      const droneVisCount = Math.min(36, Math.max(1, Math.round(swCount)));
      const densityFrac = clamp(swCount / Math.max(1, sw.maxCount || 24), 0.25, 1.0);

      // Subtle dark swarm cloud halo
      const haloR = (phase === 'attacking' ? 1.35 : 0.95) * (0.65 + 0.45 * densityFrac);
      this._pushBillboardQuad(swx, swy, swz, haloR, haloR, camera, PALETTE.ink, 0.0, 0.24 * densityFrac, 2.0);

      for (let k = 0; k < droneVisCount; k++) {
        const seed = (sw.id || i) * 13.7 + k * 2.39996;
        let ox: number, oy: number, oz: number;
        let trailDx: number, trailDy: number, trailDz: number;

        if (phase === 'attacking') {
          const ang = time * (16.5 + (k % 4) * 2.6) + seed;
          const orbitR = 0.42 + ((k * 0.37) % 1.15);
          ox = swx + Math.cos(ang) * orbitR;
          oy = swy + Math.sin(ang * 1.45 + k) * 0.55;
          oz = swz + Math.sin(ang * 1.12 + k * 0.6) * orbitR;
          // Tangent velocity streak while darting around target
          trailDx = -Math.sin(ang) * 0.42;
          trailDy = Math.cos(ang * 1.45 + k) * 0.16;
          trailDz = Math.cos(ang * 1.12 + k * 0.6) * 0.42;
        } else {
          const along = (k / Math.max(1, droneVisCount - 1) - 0.5) * 1.9;
          const ang = time * (11.0 + (k % 3) * 2.0) + seed;
          const lateral = Math.cos(ang) * (0.28 + (k % 5) * 0.16);
          const vert = Math.sin(ang * 1.3 + k) * (0.24 + (k % 3) * 0.12);
          ox = swx + dirX * along + perpX * lateral;
          oy = swy + dirY * along + vert;
          oz = swz + dirZ * along + perpZ * lateral;
          const trailLen = phase === 'returning' ? 0.52 : 0.46;
          trailDx = dirX * trailLen;
          trailDy = dirY * trailLen;
          trailDz = dirZ * trailLen;
        }

        const trailCol = phase === 'returning' ? fPal.core : fPal.trail;
        const glintCol = k % 3 === 0 ? fPal.core : fPal.primary;
        this._pushGroundLine(
          ox - trailDx,
          oy - trailDy,
          oz - trailDz,
          ox,
          oy,
          oz,
          0.034,
          trailCol,
          1.65,
          phase === 'returning' ? 0.78 : 0.88,
          0
        );
        this._pushBillboardQuad(ox, oy, oz, 0.135, 0.135, camera, PALETTE.ink, 0.0, 0.94, 5.0);
        this._pushBillboardQuad(ox, oy + 0.02, oz, 0.095, 0.095, camera, glintCol, 2.0, 0.94, 1.0);

        // Micro-spark flash pops during attacking attrition
        if (phase === 'attacking' && k % 5 === 0 && Math.sin(time * 28.0 + seed) > 0.78) {
          this._pushBillboardQuad(ox, oy, oz, 0.34, 0.34, camera, PALETTE.fx.explosionCore, 2.4, 0.95, 1.0);
        }
      }
    }
  },

  _pushRepairDroneFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    alpha: number,
    fxBounds: CullBounds
  ): void {
    // 2d. Autonomous Base Repair Depot Drones & Self-Repair Micro-Drones
    const { minX: fxMinX, maxX: fxMaxX, minZ: fxMinZ, maxZ: fxMaxZ } = fxBounds;
    const repairDrones = sim?.repairDrones || [];
    for (let i = 0; i < repairDrones.length; i++) {
      const dr = repairDrones[i];
      if (!dr || dr.hp <= 0) continue;
      const dx = lerp(dr.prevX ?? dr.x ?? 0, dr.x ?? 0, alpha);
      const dz = lerp(dr.prevZ ?? dr.z ?? 0, dr.z ?? 0, alpha);
      const fallbackY = this.sampleTerrainHeight(dx, dz) + (dr.hoverHeight || 2.4);
      const dy = lerp(dr.prevY ?? dr.y ?? fallbackY, dr.y ?? fallbackY, alpha);
      if (dx + 6 < fxMinX || dx - 6 > fxMaxX || dz + 6 < fxMinZ || dz - 6 > fxMaxZ) continue;
      if (!this._isFriendlyTeam(sim, dr.team) && !this._isWorldVisible(sim, dx, dz)) continue;

      const fName = strVal(sim?.teams?.[dr.team]?.faction) || 'ironbloom';
      const fPal = this._getFactionFxPalette(fName);
      const yaw = dr.yaw || 0;
      const fwdX = Math.sin(yaw);
      const fwdZ = Math.cos(yaw);
      const rightX = fwdZ;
      const rightZ = -fwdX;

      if (dr.phase !== 'repairing') {
        this._pushGroundLine(
          dx - fwdX * 0.65,
          dy,
          dz - fwdZ * 0.65,
          dx,
          dy,
          dz,
          0.05,
          PALETTE.fx.selectGreen,
          1.5,
          0.72,
          0
        );
      }

      // Ink chassis + glowing repair core + twin rotor pods
      this._pushBillboardQuad(dx, dy, dz, 0.38, 0.38, camera, PALETTE.ink, 0.0, 0.96, 5.0);
      this._pushBillboardQuad(
        dx,
        dy + 0.04,
        dz,
        0.24,
        0.24,
        camera,
        fPal.core || PALETTE.fx.selectGreen,
        1.9,
        0.95,
        1.0
      );
      const podOff = 0.24;
      const rotSpin = Math.sin(time * 26.0 + i * 1.7) * 0.06;
      this._pushBillboardQuad(
        dx + rightX * podOff,
        dy + 0.06 + rotSpin,
        dz + rightZ * podOff,
        0.16,
        0.16,
        camera,
        PALETTE.ink,
        0.0,
        0.92,
        5.0
      );
      this._pushBillboardQuad(
        dx - rightX * podOff,
        dy + 0.06 - rotSpin,
        dz - rightZ * podOff,
        0.16,
        0.16,
        camera,
        PALETTE.ink,
        0.0,
        0.92,
        5.0
      );
      this._pushBillboardQuad(
        dx + rightX * podOff,
        dy + 0.08 + rotSpin,
        dz + rightZ * podOff,
        0.1,
        0.1,
        camera,
        PALETTE.fx.selectGreen,
        1.7,
        0.92,
        1.0
      );
      this._pushBillboardQuad(
        dx - rightX * podOff,
        dy + 0.08 - rotSpin,
        dz - rightZ * podOff,
        0.1,
        0.1,
        camera,
        PALETTE.fx.gold,
        1.7,
        0.92,
        1.0
      );

      // Active emerald/gold plasma welding arc when repairing
      if (dr.beamActive && dr.beamX !== undefined && dr.beamZ !== undefined) {
        const bx = dr.beamX;
        const by = dr.beamY ?? this.sampleTerrainHeight(bx, dr.beamZ) + 0.8;
        const bz = dr.beamZ;
        this._pushGroundLine(dx, dy - 0.04, dz, bx, by, bz, 0.085, PALETTE.fx.selectGreen, 1.9, 0.9, 0);
        this._pushGroundLine(dx, dy - 0.04, dz, bx, by, bz, 0.036, PALETTE.fx.gold, 2.3, 0.98, 0);
        const pulse = 0.3 + 0.12 * Math.sin(time * 22.0 + i * 2.1);
        this._pushBillboardQuad(bx, by, bz, pulse, pulse, camera, PALETTE.fx.selectGreen, 2.1, 0.92, 1.0);
      }
    }

    // Orbiting built-in self-repair micro-drones on actively trickle-repairing units & buildings
    const units = sim?.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i] as RenderEntityData | undefined;
      if (!u || !u.selfRepairActive || (u.hp ?? 0) <= 0) continue;
      const uXVal = numVal(u.x, 0);
      const uZVal = numVal(u.z, 0);
      const ux = lerp(numVal(u.prevX, uXVal), uXVal, alpha);
      const uz = lerp(numVal(u.prevZ, uZVal), uZVal, alpha);
      if (ux + 3 < fxMinX || ux - 3 > fxMaxX || uz + 3 < fxMinZ || uz - 3 > fxMaxZ) continue;
      if (!this._isFriendlyTeam(sim, numVal(u.team, 0)) && !this._isWorldVisible(sim, ux, uz)) continue;
      const uy = (optNum(u.y) ?? this.sampleTerrainHeight(ux, uz)) + (u.flying ? 0.5 : 0.95);
      const ang = time * 4.4 + numVal(u.id, i) * 1.9;
      const rad = (u.radius || 0.7) + 0.55;
      const mx = ux + Math.cos(ang) * rad;
      const mz = uz + Math.sin(ang) * rad;
      const my = uy + 0.45 + Math.sin(ang * 2.1) * 0.14;
      this._pushBillboardQuad(mx, my, mz, 0.17, 0.17, camera, PALETTE.ink, 0.0, 0.92, 5.0);
      this._pushBillboardQuad(mx, my + 0.02, mz, 0.1, 0.1, camera, PALETTE.fx.selectGreen, 1.9, 0.92, 1.0);
      this._pushGroundLine(mx, my, mz, ux, uy - 0.15, uz, 0.032, PALETTE.fx.gold, 1.6, 0.72, 0);
    }

    const buildings = sim?.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i] as RenderEntityData | undefined;
      if (!b || !b.selfRepairActive || (b.hp ?? 0) <= 0) continue;
      const bType = strVal(b.type);
      const bDef = BUILDINGS[bType] || { w: 2, h: 2 };
      const rx = (b.w ?? bDef.w) * TILE_SIZE * 0.48 + 0.55;
      const rz = (b.h ?? bDef.h) * TILE_SIZE * 0.48 + 0.55;
      const cullPad = Math.max(rx, rz) + 2.0;
      const bx = b.x ?? 0;
      const bz = b.z ?? 0;
      if (bx + cullPad < fxMinX || bx - cullPad > fxMaxX || bz + cullPad < fxMinZ || bz - cullPad > fxMaxZ) continue;
      if (!this._isFriendlyTeam(sim, numVal(b.team, 0)) && !this._isWorldVisible(sim, bx, bz)) continue;
      const by = (optNum(b.y) ?? this.sampleTerrainHeight(bx, bz)) + 1.4;
      const ang = time * 3.2 + numVal(b.id, i) * 2.3;
      const mx = bx + Math.cos(ang) * rx;
      const mz = bz + Math.sin(ang) * rz;
      const my = by + 0.8 + Math.sin(ang * 1.9) * 0.2;
      this._pushBillboardQuad(mx, my, mz, 0.19, 0.19, camera, PALETTE.ink, 0.0, 0.92, 5.0);
      this._pushBillboardQuad(mx, my + 0.02, mz, 0.11, 0.11, camera, PALETTE.fx.selectGreen, 1.9, 0.92, 1.0);
      this._pushGroundLine(mx, my, mz, bx, by, bz, 0.035, PALETTE.fx.gold, 1.6, 0.72, 0);
    }
  },

  _pushAlertPingsFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    fxBounds: CullBounds
  ): void {
    // 2e. 3D Battlefield Tactical Radar Alert Ping Markers (sim.alertPings)
    const { minX: fxMinX, maxX: fxMaxX, minZ: fxMinZ, maxZ: fxMaxZ } = fxBounds;
    const alertPings = sim?.alertPings || [];
    for (let i = 0; i < alertPings.length; i++) {
      const p = alertPings[i];
      if (!p) continue;
      const life = p.life ?? 1.0;
      if (life <= 0) continue;
      const px = p.x ?? p.wx ?? 0;
      const pz = p.z ?? p.wz ?? 0;
      if (px + 10 < fxMinX || px - 10 > fxMaxX || pz + 10 < fxMinZ || pz - 10 > fxMaxZ) continue;
      const py = this.sampleTerrainHeight(px, pz) + 0.14;
      const fade = clamp(life < 1.0 ? life : 1.0, 0, 1);
      const kind = p.kind || 'enemy';
      const col: RgbTuple =
        kind === 'attack' || kind === 'enemy'
          ? [1.0, 0.23, 0.36]
          : kind === 'unit_attack'
            ? [1.0, 0.68, 0.17]
            : kind === 'superweapon'
              ? [0.78, 0.26, 1.0]
              : [0.17, 0.96, 1.0];
      const colCore: RgbTuple = kind === 'superweapon' ? [0.17, 0.96, 1.0] : [1.0, 0.92, 0.85];

      // 2 staggered expanding tactical ground rings
      for (let rIdx = 0; rIdx < 2; rIdx++) {
        const phase = (time * 1.45 + i * 0.31 + rIdx * 0.5) % 1;
        const rr = 1.2 + phase * 4.4;
        const ra = (1.0 - phase) * 0.92 * fade;
        this._pushFxQuad(
          [px - rr, py, pz - rr],
          [px + rr, py, pz - rr],
          [px + rr, py, pz + rr],
          [px - rr, py, pz + rr],
          col,
          1.9,
          ra,
          3.0,
          1
        );
      }
      // Pulsing vertical tactical locator beam + diamond reticle overhead
      const pulse = 0.65 + 0.35 * Math.sin(time * 11.0 + i * 1.9);
      this._pushVerticalColumn(px, py, pz, 9.5, 0.22 * pulse, camera, col, 1.9, 0.42 * fade);
      this._pushBillboardQuad(
        px,
        py + 3.2 + Math.sin(time * 5.0 + i) * 0.35,
        pz,
        0.95 * pulse,
        0.95 * pulse,
        camera,
        colCore,
        2.2,
        0.92 * fade,
        1.0
      );
    }
  },

  _pushTrafficLightTrailsFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike
  ): void {
    // 4b. Slim Blade-Runner Hover-Car & Ground-Car Light Trails (camera-culled to zero off-screen FX cost)
    const ambBounds = this._ambientCullBounds || this._computeAmbientCullBounds(camera);
    const { minX: cMinX, maxX: cMaxX, minZ: cMinZ, maxZ: cMaxZ } = ambBounds;
    const hoverTraffic = sim?.hoverTraffic || [];
    const TAIL_PALETTE: RgbTuple[] = [
      [1.0, 0.24, 0.22], // neon crimson
      [1.0, 0.22, 0.64], // blade-runner magenta
      [1.0, 0.64, 0.18], // warm amber
    ];
    const HEAD_PALETTE: RgbTuple[] = [
      [0.92, 0.98, 1.0], // crisp white
      [0.24, 0.94, 1.0], // electric cyan
    ];
    for (let i = 0; i < hoverTraffic.length; i++) {
      const car = hoverTraffic[i];
      if (!car) continue;
      if (car.x < cMinX || car.x > cMaxX || car.z < cMinZ || car.z > cMaxZ) continue;
      if (!this._isWorldVisible(sim, car.x, car.z)) continue;
      const sc = car.scale ?? 1.0;
      const tier = car.tier ?? 1;
      const vx = car.vx || 0;
      const vz = car.vz || 0;
      const spd = Math.hypot(vx, vz);
      const fx = spd > 0.01 ? vx / spd : Math.sin(car.yaw || 0);
      const fz = spd > 0.01 ? vz / spd : Math.cos(car.yaw || 0);
      const rx = -fz;
      const rz = fx;
      const ty = (car.y ?? 4.0) + 0.015 * sc;
      const side = 0.066 * sc;
      const backStart = 0.23 * sc;
      const tailLen = (0.72 + tier * 0.28 + Math.min(spd * 0.055, 0.95)) * sc;
      const frontStart = 0.24 * sc;
      const headLen = (0.42 + tier * 0.1) * sc;
      const tailHalfW = 0.022 * sc;
      const headHalfW = 0.017 * sc;
      const tailCol = TAIL_PALETTE[(((car.colorStyle ?? i) % 3) + 3) % 3];
      const headCol = HEAD_PALETTE[(((car.colorStyle ?? i) % 2) + 2) % 2];

      for (let s = -1; s <= 1; s += 2) {
        const sx = rx * side * s;
        const sz = rz * side * s;
        // Razor-slim twin taillight ribbons behind miniature thrusters
        this._pushGroundLine(
          car.x + sx - fx * backStart,
          ty,
          car.z + sz - fz * backStart,
          car.x + sx - fx * (backStart + tailLen),
          ty,
          car.z + sz - fz * (backStart + tailLen),
          tailHalfW,
          tailCol,
          2.0,
          0.78,
          0
        );
        // Slim twin forward headlight beams
        this._pushGroundLine(
          car.x + sx * 0.78 + fx * frontStart,
          ty,
          car.z + sz * 0.78 + fz * frontStart,
          car.x + sx * 0.78 + fx * (frontStart + headLen),
          ty,
          car.z + sz * 0.78 + fz * (frontStart + headLen),
          headHalfW,
          headCol,
          1.6,
          0.42,
          0
        );
      }
    }

    // Crisp miniature headlight glint & slim red taillight streaks for visible ground traffic
    const groundTraffic = sim?.groundTraffic || [];
    const G_HEAD_WARM: RgbTuple = [1.0, 0.95, 0.8];
    const G_HEAD_CYAN: RgbTuple = [0.4, 0.94, 1.0];
    const G_TAIL_RED: RgbTuple = [1.0, 0.2, 0.18];
    for (let i = 0; i < groundTraffic.length; i++) {
      const car = groundTraffic[i];
      if (!car || car.alive === false) continue;
      if (car.x < cMinX || car.x > cMaxX || car.z < cMinZ || car.z > cMaxZ) continue;
      if (!this._isWorldVisible(sim, car.x, car.z)) continue;
      const sc = car.scale ?? 1.0;
      const yaw = car.yaw || 0;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const rx = -fz;
      const rz = fx;
      const gy = (car.y !== undefined ? car.y : this.sampleTerrainHeight(car.x, car.z)) + 0.068 * sc;
      const side = 0.056 * sc;
      const nose = 0.205 * sc;
      const rear = 0.205 * sc;
      const headLen = 0.28 * sc;
      const tailLen = 0.34 * sc;
      const headCol = ((car.colorStyle ?? i) & 1) === 0 ? G_HEAD_WARM : G_HEAD_CYAN;

      for (let s = -1; s <= 1; s += 2) {
        const sx = rx * side * s;
        const sz = rz * side * s;
        this._pushGroundLine(
          car.x + sx + fx * nose,
          gy,
          car.z + sz + fz * nose,
          car.x + sx + fx * (nose + headLen),
          gy,
          car.z + sz + fz * (nose + headLen),
          0.015 * sc,
          headCol,
          1.75,
          0.54,
          0
        );
        this._pushGroundLine(
          car.x + sx - fx * rear,
          gy,
          car.z + sz - fz * rear,
          car.x + sx - fx * (rear + tailLen),
          gy,
          car.z + sz - fz * (rear + tailLen),
          0.016 * sc,
          G_TAIL_RED,
          2.0,
          0.66,
          0
        );
      }
    }
  },
};
