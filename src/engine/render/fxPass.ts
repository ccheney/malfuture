/**
 * FX batch orchestrator and combat FX emitters: projectiles, instant prism/railgun beams,
 * catalyst beams, EMP domes, explosions, shock ripples, and bio-sparks.
 */

import { clamp, lerp } from '../math.js';
import { PALETTE, hexToRgb } from '../../assets/palette.js';
import type {
  CameraLike,
  CullBounds,
  RenderSimulationLike,
  RenderUiStateLike,
  RendererContext,
  RgbTuple,
} from './programsAndBuffers.js';

export const fxPassMethods = {
  _pushProjectilesFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    alpha: number,
    fxBounds: CullBounds
  ): void {
    // 3. Projectiles (camera frustum culled)
    const { minX: fxMinX, maxX: fxMaxX, minZ: fxMinZ, maxZ: fxMaxZ } = fxBounds;
    const projectiles = sim?.projectiles || [];
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      if (!p) continue;
      const pKind = p.kind || p.type;
      const px = lerp(p.prevX ?? p.x, p.x, alpha);
      const py = lerp(p.prevY ?? p.y ?? 0.8, p.y ?? 0.8, alpha);
      const pz = lerp(p.prevZ ?? p.z, p.z, alpha);
      if (px < fxMinX || px > fxMaxX || pz < fxMinZ || pz > fxMaxZ) continue;
      if (!this._isWorldVisible(sim, px, pz)) continue;

      if (pKind === 'chem') {
        this._pushBillboardQuad(px, py, pz, 0.34, 0.34, camera, PALETTE.vitrix.viridianCore, 1.2, 0.95, 1.0);
      } else if (pKind === 'swarm') {
        const dx = p.x - (p.prevX ?? p.x);
        const dy = (p.y ?? py) - (p.prevY ?? py);
        const dz = p.z - (p.prevZ ?? p.z);
        const dLen = Math.hypot(dx, dy, dz) || 1;
        const dirX = dx / dLen;
        const dirY = dy / dLen;
        const dirZ = dz / dLen;

        // Dense dark swarming haze halo representing a cloud of hundreds of micro-drones
        this._pushBillboardQuad(px, py, pz, 0.98, 0.98, camera, PALETTE.ink, 0.0, 0.34, 2.0);
        this._pushBillboardQuad(
          px - dirX * 0.3,
          py - dirY * 0.2,
          pz - dirZ * 0.3,
          0.7,
          0.7,
          camera,
          PALETTE.ink,
          0.0,
          0.28,
          2.0
        );

        // 16 furiously orbiting/darting micro-drones per swarm cluster
        for (let k = 0; k < 16; k++) {
          const ang = time * (15.0 + (k % 3) * 2.5) + k * 2.13 + i * 0.91;
          const orbitR = 0.24 + (k % 4) * 0.23;
          const ox = px + Math.cos(ang) * orbitR;
          const oy = py + Math.sin(ang * 1.37 + k) * 0.38;
          const oz = pz + Math.sin(ang * 1.13 + k * 0.7) * orbitR;
          this._pushGroundLine(
            ox - dirX * 0.4,
            oy - dirY * 0.4,
            oz - dirZ * 0.4,
            ox,
            oy,
            oz,
            0.036,
            PALETTE.fx.explosionOrange,
            1.35,
            0.85,
            0
          );
          this._pushBillboardQuad(ox, oy, oz, 0.145, 0.145, camera, PALETTE.ink, 0.0, 0.96, 5.0);
          const sparkCol = k % 3 === 0 ? PALETTE.fx.explosionCore : PALETTE.fx.attackRed;
          this._pushBillboardQuad(ox, oy + 0.02, oz, 0.088, 0.088, camera, sparkCol, 1.8, 0.92, 1.0);
        }
      } else if (pKind === 'emp') {
        this._pushBillboardQuad(px, py, pz, 0.44, 0.44, camera, PALETTE.vitrix.voltaicMid, 1.8, 0.9, 1.0);
        this._pushBillboardQuad(px, py, pz, 0.24, 0.24, camera, PALETTE.vitrix.voltaicCore, 2.2, 0.98, 1.0);
      } else if (pKind === 'missile') {
        const vx = p.vx ?? (p.tx !== undefined ? p.tx - p.x : p.x - (p.prevX ?? p.x));
        const vy = p.vy ?? (p.ty !== undefined ? p.ty - py : (p.y ?? py) - (p.prevY ?? py));
        const vz = p.vz ?? (p.tz !== undefined ? p.tz - p.z : p.z - (p.prevZ ?? p.z));
        const vLen = Math.hypot(vx, vy, vz) || 1;
        const dx = vx / vLen;
        const dy = vy / vLen;
        const dz = vz / vLen;
        this._pushGroundLine(
          px - dx * 0.95,
          py - dy * 0.95,
          pz - dz * 0.95,
          px,
          py,
          pz,
          0.11,
          PALETTE.fx.explosionOrange,
          1.6,
          0.98,
          0
        );
        this._pushBillboardQuad(px, py, pz, 0.24, 0.24, camera, PALETTE.fx.explosionCore, 1.8, 1.0, 1.0);
        this._pushBillboardQuad(
          px - dx * 0.85,
          py - dy * 0.85,
          pz - dz * 0.85,
          0.3,
          0.3,
          camera,
          PALETTE.fx.smoke,
          0.0,
          0.72,
          2.0
        );
        this._pushBillboardQuad(
          px - dx * 1.55,
          py - dy * 1.55,
          pz - dz * 1.55,
          0.38,
          0.38,
          camera,
          PALETTE.fx.smoke,
          0.0,
          0.45,
          2.0
        );
      } else if (pKind === 'flame') {
        const vx = p.vx ?? (p.tx !== undefined ? p.tx - p.x : 0);
        const vz = p.vz ?? (p.tz !== undefined ? p.tz - p.z : 0);
        const vLen = Math.hypot(vx, vz) || 1;
        const dx = vx / vLen;
        const dz = vz / vLen;
        const wobble = Math.sin(time * 28 + i * 2.1) * 0.14;
        this._pushBillboardQuad(
          px - dx * 0.5,
          py,
          pz - dz * 0.5,
          0.48,
          0.48,
          camera,
          PALETTE.vitrix.viridianCore,
          1.4,
          0.65,
          1.0
        );
        this._pushBillboardQuad(
          px + wobble,
          py + 0.06,
          pz - wobble,
          0.42,
          0.42,
          camera,
          PALETTE.fx.explosionOrange,
          1.7,
          0.92,
          1.0
        );
        this._pushBillboardQuad(
          px + dx * 0.2,
          py + 0.1,
          pz + dz * 0.2,
          0.24,
          0.24,
          camera,
          PALETTE.fx.explosionCore,
          2.0,
          0.95,
          1.0
        );
      } else if (pKind === 'mortar' || pKind === 'shell') {
        const col = pKind === 'mortar' ? PALETTE.fx.explosionOrange : PALETTE.fx.explosionCore;
        this._pushBillboardQuad(px, py, pz, 0.32, 0.32, camera, col, 1.4, 1.0, 1.0);
      } else {
        // Tracer streak
        const vx = p.vx ?? (p.tx !== undefined ? p.tx - p.x : 0);
        const vz = p.vz ?? (p.tz !== undefined ? p.tz - p.z : 0);
        const vLen = Math.hypot(vx, vz) || 1;
        const tail = 1.1;
        const tx = px - (vx / vLen) * tail;
        const tz = pz - (vz / vLen) * tail;
        this._pushGroundLine(tx, py, tz, px, py, pz, 0.08, PALETTE.fx.explosionCore, 1.5, 0.98, 0);
      }
    }
  },

  _pushBeamsFx(this: RendererContext, sim: RenderSimulationLike | null | undefined, time: number): void {
    // 3b. Instant Prism Obelisk, Maglev Railgun & Harvester Scoop Beams
    const beams = sim?.beams || [];
    for (let i = 0; i < beams.length; i++) {
      const bm = beams[i];
      if (!bm) continue;
      if (!this._isWorldVisible(sim, bm.x0, bm.z0) && !this._isWorldVisible(sim, bm.x1, bm.z1)) continue;
      const fade = clamp((bm.life ?? 0.25) / Math.max(0.01, bm.maxLife ?? 0.25), 0, 1);
      const ax = bm.x0,
        ay = bm.y0,
        az = bm.z0;
      const bx = bm.x1,
        by = bm.y1,
        bz = bm.z1;
      if (bm.kind === 'rail') {
        this._pushGroundLine(ax, ay, az, bx, by, bz, 0.28 * fade, PALETTE.vitrix.voltaicMid, 1.9, 0.75 * fade, 0);
        this._pushGroundLine(ax, ay, az, bx, by, bz, 0.11 * fade, PALETTE.vitrix.voltaicCore, 2.4, 0.98 * fade, 0);
        for (let r = 1; r <= 4; r++) {
          const rt = r / 5;
          const rx = lerp(ax, bx, rt);
          const ry = lerp(ay, by, rt);
          const rz = lerp(az, bz, rt);
          const rr = 0.55 * (1.2 - fade * 0.4);
          this._pushFxQuad(
            [rx - rr, ry, rz - rr],
            [rx + rr, ry, rz - rr],
            [rx + rr, ry, rz + rr],
            [rx - rr, ry, rz + rr],
            PALETTE.vitrix.voltaicCore,
            1.8,
            fade * 0.85,
            3.0,
            0
          );
        }
        continue;
      }
      const segs = 7;
      let prevX = ax,
        prevY = ay,
        prevZ = az;
      for (let s = 1; s <= segs; s++) {
        const frac = s / segs;
        const jitter = s === segs ? 0 : 0.42 * Math.sin(time * 55 + s * 4.7 + i);
        const nx = lerp(ax, bx, frac) + jitter;
        const ny = lerp(ay, by, frac) + Math.cos(time * 48 + s * 3.1) * (s === segs ? 0 : 0.26);
        const nz = lerp(az, bz, frac) - jitter * 0.7;
        this._pushGroundLine(
          prevX,
          prevY,
          prevZ,
          nx,
          ny,
          nz,
          0.22 * fade,
          PALETTE.vitrix.voltaicMid,
          1.8,
          0.78 * fade,
          0
        );
        this._pushGroundLine(
          prevX,
          prevY,
          prevZ,
          nx,
          ny,
          nz,
          0.08 * fade,
          PALETTE.vitrix.voltaicCore,
          2.2,
          0.98 * fade,
          0
        );
        prevX = nx;
        prevY = ny;
        prevZ = nz;
      }
    }
  },

  _pushEffectsFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    fxBounds: CullBounds
  ): void {
    // 4. FX / Beams / Particles / Ground Ripples
    const { minX: fxMinX, maxX: fxMaxX, minZ: fxMinZ, maxZ: fxMaxZ } = fxBounds;
    const effects = sim?.effects || sim?.fx || [];
    for (let i = 0; i < effects.length; i++) {
      const fx = effects[i];
      if (!fx) continue;
      const fxKind = fx.kind || fx.type;
      const life = fx.life ?? 0.5;
      const maxLife = fx.maxLife ?? 0.5;
      const t = clamp(1.0 - life / Math.max(0.01, maxLife), 0, 1);
      const fade = clamp(1.0 - t, 0, 1);
      const fxX = fx.x ?? 0;
      const fxZ = fx.z ?? 0;

      if (fxKind === 'prism' || fxKind === 'beam') {
        const ax = fx.x1 ?? fx.x0 ?? fxX;
        const az = fx.z1 ?? fx.z0 ?? fxZ;
        const bx = fx.x2 ?? fx.tx ?? ax;
        const bz = fx.z2 ?? fx.tz ?? az;
        if (!this._isWorldVisible(sim, ax, az) && !this._isWorldVisible(sim, bx, bz)) continue;
        const ay = fx.y1 ?? fx.y0 ?? this.sampleTerrainHeight(ax, az) + 2.2;
        const by = fx.y2 ?? this.sampleTerrainHeight(bx, bz) + 0.8;

        const segs = 7;
        let prevX = ax,
          prevY = ay,
          prevZ = az;
        for (let s = 1; s <= segs; s++) {
          const frac = s / segs;
          const jitter = s === segs ? 0 : 0.45 * Math.sin(time * 55 + s * 4.7 + i);
          const nx = lerp(ax, bx, frac) + jitter;
          const ny = lerp(ay, by, frac) + Math.cos(time * 48 + s * 3.1) * (s === segs ? 0 : 0.28);
          const nz = lerp(az, bz, frac) - jitter * 0.7;
          this._pushGroundLine(
            prevX,
            prevY,
            prevZ,
            nx,
            ny,
            nz,
            0.24 * fade,
            PALETTE.vitrix.voltaicMid,
            1.8,
            0.78 * fade,
            0
          );
          this._pushGroundLine(
            prevX,
            prevY,
            prevZ,
            nx,
            ny,
            nz,
            0.08 * fade,
            PALETTE.vitrix.voltaicCore,
            2.2,
            0.98 * fade,
            0
          );
          prevX = nx;
          prevY = ny;
          prevZ = nz;
        }
      } else if (fxKind === 'harvest' || fxKind === 'harvest_spark') {
        if (
          !this._isWorldVisible(sim, fxX, fxZ) &&
          (fx.tx === undefined || fx.tz === undefined || !this._isWorldVisible(sim, fx.tx, fx.tz))
        )
          continue;
        const col = fx.variant === 2 ? PALETTE.vitrix.voltaicCore : PALETTE.vitrix.viridianCore;
        const r = (fx.size || 0.35) * (0.6 + 0.6 * fade);
        if (fxKind === 'harvest_spark' && fx.tx !== undefined && fx.tz !== undefined) {
          const sx = lerp(fxX, fx.tx, t);
          const sz = lerp(fxZ, fx.tz, t);
          const ty = this.sampleTerrainHeight(fx.tx, fx.tz) + 0.75;
          const sy = lerp(fx.y ?? 0.6, ty, t);
          this._pushBillboardQuad(sx, sy, sz, r * 0.9, r * 0.9, camera, col, 1.8, fade, 1.0);
          this._pushGroundLine(fxX, fx.y ?? 0.6, fxZ, sx, sy, sz, 0.06 * fade, col, 1.5, 0.75 * fade, 0);
        } else {
          this._pushBillboardQuad(fxX, fx.y ?? 0.8, fxZ, r, r, camera, col, 1.6, fade, 1.0);
        }
      } else {
        const fxPad = (fx.radius || 4.0) + 4.0;
        if (fxX + fxPad < fxMinX || fxX - fxPad > fxMaxX || fxZ + fxPad < fxMinZ || fxZ - fxPad > fxMaxZ) continue;
        if (!this._isWorldVisible(sim, fxX, fxZ)) continue;
        if (fxKind === 'catalyst_beam') {
          const baseY = fx.y ?? this.sampleTerrainHeight(fxX, fxZ);
          const radius = fx.radius || 7.5;
          const beamFade = clamp(fade * 1.15, 0, 1);
          // Massive orbital cyan/green Vitrix column
          this._pushVerticalColumn(
            fxX,
            baseY,
            fxZ,
            42.0,
            2.8 * beamFade,
            camera,
            PALETTE.vitrix.viridianMid,
            1.6,
            0.62 * beamFade
          );
          this._pushVerticalColumn(
            fxX,
            baseY,
            fxZ,
            42.0,
            1.55 * beamFade,
            camera,
            PALETTE.vitrix.voltaicMid,
            2.0,
            0.85 * beamFade
          );
          this._pushVerticalColumn(
            fxX,
            baseY,
            fxZ,
            42.0,
            0.72 * beamFade,
            camera,
            PALETTE.vitrix.voltaicCore,
            2.4,
            0.98 * beamFade
          );
          // Ground impact flash + expanding comic starburst ring
          const ringR = radius * (0.25 + 1.05 * t);
          const innerR = ringR * 0.62;
          const gy = baseY + 0.14;
          this._pushBillboardQuad(
            fxX,
            baseY + 0.9,
            fxZ,
            3.2 * beamFade,
            3.2 * beamFade,
            camera,
            PALETTE.vitrix.voltaicCore,
            2.2,
            beamFade,
            1.0
          );
          this._pushFxQuad(
            [fxX - ringR, gy, fxZ - ringR],
            [fxX + ringR, gy, fxZ - ringR],
            [fxX + ringR, gy, fxZ + ringR],
            [fxX - ringR, gy, fxZ + ringR],
            PALETTE.vitrix.voltaicCore,
            1.8,
            fade,
            3.0,
            1
          );
          this._pushFxQuad(
            [fxX - innerR, gy + 0.02, fxZ - innerR],
            [fxX + innerR, gy + 0.02, fxZ - innerR],
            [fxX + innerR, gy + 0.02, fxZ + innerR],
            [fxX - innerR, gy + 0.02, fxZ + innerR],
            PALETTE.vitrix.viridianCore,
            1.5,
            fade * 0.85,
            3.0,
            1
          );
          for (let ray = 0; ray < 8; ray++) {
            const ang = (ray / 8) * Math.PI * 2 + t * 0.4;
            const r0 = ringR * 0.25;
            const r1 = ringR * 1.15;
            this._pushGroundLine(
              fxX + Math.cos(ang) * r0,
              gy + 0.03,
              fxZ + Math.sin(ang) * r0,
              fxX + Math.cos(ang) * r1,
              gy + 0.03,
              fxZ + Math.sin(ang) * r1,
              0.18 * fade,
              PALETTE.vitrix.voltaicCore,
              1.8,
              fade * 0.9,
              1
            );
          }
        } else if (fxKind === 'emp_dome') {
          const r = (fx.radius || 10.0) * (0.18 + 0.92 * t);
          const rInner = r * 0.62;
          const y = (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + 0.18;
          this._pushFxQuad(
            [fxX - r, y, fxZ - r],
            [fxX + r, y, fxZ - r],
            [fxX + r, y, fxZ + r],
            [fxX - r, y, fxZ + r],
            PALETTE.vitrix.voltaicCore,
            2.0,
            fade * 0.95,
            3.0,
            1
          );
          this._pushFxQuad(
            [fxX - rInner, y + 0.16, fxZ - rInner],
            [fxX + rInner, y + 0.16, fxZ - rInner],
            [fxX + rInner, y + 0.16, fxZ + rInner],
            [fxX - rInner, y + 0.16, fxZ + rInner],
            PALETTE.vitrix.voltaicMid,
            1.7,
            fade * 0.72,
            3.0,
            1
          );
          this._pushBillboardQuad(
            fxX,
            y + 0.65,
            fxZ,
            1.4 * fade,
            1.4 * fade,
            camera,
            PALETTE.vitrix.voltaicCore,
            2.0,
            fade,
            1.0
          );
        } else if (fxKind === 'emp_zap') {
          const r = (fx.radius || 1.0) * (0.6 + 0.6 * t);
          this._pushBillboardQuad(fxX, fx.y ?? 1.5, fxZ, r, r, camera, PALETTE.vitrix.voltaicCore, 2.2, fade, 1.0);
        } else if (fxKind === 'recon_ring') {
          const r = (fx.radius || 24.0) * (0.28 + 0.75 * t);
          const y = (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + 0.16;
          this._pushRadarDisc(fxX, y, fxZ, r, PALETTE.vitrix.voltaicMid, 1.5, fade * 0.85, 2.2, i * 1.1);
        } else if (fxKind === 'repair_spark') {
          const baseY = fx.y ?? this.sampleTerrainHeight(fxX, fxZ) + 0.9;
          if (fx.tx !== undefined && fx.tz !== undefined) {
            const ty = fx.ty ?? this.sampleTerrainHeight(fx.tx, fx.tz) + 0.8;
            this._pushGroundLine(fxX, baseY, fxZ, fx.tx, ty, fx.tz, 0.07 * fade, PALETTE.fx.gold, 1.6, fade * 0.9, 0);
            this._pushBillboardQuad(
              fx.tx,
              ty,
              fx.tz,
              0.45 * fade,
              0.45 * fade,
              camera,
              PALETTE.fx.selectGreen,
              1.8,
              fade,
              1.0
            );
            this._pushBillboardQuad(
              fx.tx + Math.sin(time * 25 + i) * 0.25,
              ty + 0.2,
              fx.tz + Math.cos(time * 22 + i) * 0.25,
              0.28 * fade,
              0.28 * fade,
              camera,
              PALETTE.fx.gold,
              2.0,
              fade,
              1.0
            );
          } else {
            for (let sp = 0; sp < 3; sp++) {
              const ang = time * 8.0 + sp * 2.1 + i;
              const rad = 0.35 + t * 0.75;
              const col = sp % 2 === 0 ? PALETTE.fx.gold : PALETTE.fx.selectGreen;
              this._pushBillboardQuad(
                fxX + Math.cos(ang) * rad,
                baseY + t * 0.6,
                fxZ + Math.sin(ang) * rad,
                0.26 * fade,
                0.26 * fade,
                camera,
                col,
                1.8,
                fade,
                1.0
              );
            }
          }
        } else if (fxKind === 'capture') {
          const r = (fx.radius || 2.8) * (0.45 + 0.8 * t);
          const y = (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + 0.14;
          const liftY = y + t * 2.4;
          this._pushFxQuad(
            [fxX - r, y, fxZ - r],
            [fxX + r, y, fxZ - r],
            [fxX + r, y, fxZ + r],
            [fxX - r, y, fxZ + r],
            PALETTE.vitrix.voltaicMid,
            1.7,
            fade,
            3.0,
            1
          );
          this._pushFxQuad(
            [fxX - r * 0.8, liftY, fxZ - r * 0.8],
            [fxX + r * 0.8, liftY, fxZ - r * 0.8],
            [fxX + r * 0.8, liftY, fxZ + r * 0.8],
            [fxX - r * 0.8, liftY, fxZ + r * 0.8],
            PALETTE.vitrix.voltaicCore,
            2.0,
            fade * 0.9,
            3.0,
            1
          );
        } else if (fxKind === 'ripple' || fxKind === 'ring' || fxKind === 'build_slam') {
          const r = (fx.radius || 1.6) * (0.4 + 0.8 * t);
          const y = (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + 0.1;
          const col: RgbTuple =
            typeof fx.color === 'string'
              ? hexToRgb(fx.color)
              : fx.color ||
                (fx.attack
                  ? PALETTE.fx.attackRed
                  : fxKind === 'build_slam'
                    ? PALETTE.factions.ironbloom.secondary
                    : PALETTE.fx.selectGreen);
          this._pushFxQuad(
            [fxX - r, y, fxZ - r],
            [fxX + r, y, fxZ - r],
            [fxX + r, y, fxZ + r],
            [fxX - r, y, fxZ + r],
            col,
            1.1,
            fade,
            3.0,
            1
          );
        } else if (fxKind === 'building_collapse') {
          const baseY = (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + 0.12;
          const maxR = (fx.radius || 4.8) * (0.35 + 1.05 * Math.sqrt(t));
          const innerR = maxR * 0.65;
          const dustCol: RgbTuple = [0.74, 0.7, 0.62];
          const darkDust: RgbTuple = [0.46, 0.44, 0.42];
          this._pushFxQuad(
            [fxX - maxR, baseY, fxZ - maxR],
            [fxX + maxR, baseY, fxZ - maxR],
            [fxX + maxR, baseY, fxZ + maxR],
            [fxX - maxR, baseY, fxZ + maxR],
            dustCol,
            0.35,
            fade * 0.88,
            3.0,
            0
          );
          this._pushFxQuad(
            [fxX - innerR, baseY + 0.04, fxZ - innerR],
            [fxX + innerR, baseY + 0.04, fxZ - innerR],
            [fxX + innerR, baseY + 0.04, fxZ + innerR],
            [fxX - innerR, baseY + 0.04, fxZ + innerR],
            darkDust,
            0.15,
            fade * 0.65,
            3.0,
            0
          );
          this._pushBillboardQuad(
            fxX,
            baseY + 0.9 + t * 1.4,
            fxZ,
            maxR * 0.55,
            maxR * 0.48,
            camera,
            dustCol,
            0.1,
            fade * 0.55,
            2.0
          );
        } else if (fxKind === 'smoke' || fxKind === 'spore') {
          const col = fxKind === 'spore' ? PALETTE.vitrix.viridianMid : PALETTE.fx.smoke;
          const r = (fx.size || 0.7) * (0.7 + t * 0.9);
          this._pushBillboardQuad(
            fxX,
            fx.y ?? 1.0,
            fxZ,
            r,
            r,
            camera,
            col,
            fxKind === 'spore' ? 0.5 : 0.0,
            fade * 0.85,
            2.0
          );
        } else if (
          fxKind === 'explosion' ||
          fxKind === 'crystalDetonate' ||
          fxKind === 'voltaic_burst' ||
          fxKind === 'voltaic' ||
          fxKind === 'burst'
        ) {
          const isVol = fxKind === 'crystalDetonate' || fxKind === 'voltaic_burst' || fxKind === 'voltaic';
          const coreCol = isVol ? PALETTE.vitrix.voltaicCore : PALETTE.fx.explosionCore;
          const outerCol = isVol ? PALETTE.vitrix.voltaicMid : PALETTE.fx.explosionOrange;
          const r = (fx.radius || (fx.big ? 3.2 : 1.6)) * (0.35 + 0.85 * Math.sin(t * Math.PI * 0.5));
          const y = (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + 0.6;
          this._pushBillboardQuad(fxX, y, fxZ, r, r, camera, outerCol, 1.5, fade * 0.9, 1.0);
          this._pushBillboardQuad(fxX, y + 0.15, fxZ, r * 0.55, r * 0.55, camera, coreCol, 2.0, fade, 1.0);
          this._pushFxQuad(
            [fxX - r * 1.15, y - 0.45, fxZ - r * 1.15],
            [fxX + r * 1.15, y - 0.45, fxZ - r * 1.15],
            [fxX + r * 1.15, y - 0.45, fxZ + r * 1.15],
            [fxX - r * 1.15, y - 0.45, fxZ + r * 1.15],
            outerCol,
            1.2,
            fade * 0.85,
            3.0,
            0
          );
        } else if (fxKind === 'bio_spark') {
          const baseY = (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + 0.45 + t * 1.1;
          const col: RgbTuple =
            typeof fx.color === 'string'
              ? hexToRgb(fx.color)
              : Array.isArray(fx.color)
                ? fx.color
                : PALETTE.vitrix.viridianCore;
          const r = (fx.size || 0.28) * (0.7 + 0.5 * fade);
          this._pushBillboardQuad(fxX, baseY, fxZ, r, r, camera, col, 1.8, fade * 0.95, 1.0);
          this._pushBillboardQuad(
            fxX + Math.sin(time * 12 + i) * 0.25,
            baseY + 0.25,
            fxZ + Math.cos(time * 12 + i) * 0.25,
            r * 0.65,
            r * 0.65,
            camera,
            PALETTE.vitrix.viridianCore,
            2.0,
            fade * 0.85,
            1.0
          );
        } else {
          const col: RgbTuple =
            typeof fx.color === 'string'
              ? hexToRgb(fx.color)
              : Array.isArray(fx.color)
                ? fx.color
                : PALETTE.fx.explosionCore;
          const r = fx.size || 0.25;
          this._pushBillboardQuad(fxX, fx.y ?? 0.6, fxZ, r, r, camera, col, 1.4, fade, 1.0);
        }
      }
    }
  },

  _buildFxBatch(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    uiState: RenderUiStateLike | null | undefined,
    time: number,
    alpha: number
  ): void {
    this._fxVertCount = 0;
    this._fxIndexCount = 0;

    const fxBounds = this._ambientCullBounds || this._computeAmbientCullBounds(camera);

    this._pushSelectionAndUnitAuras(sim, uiState, time, alpha, fxBounds);
    this._pushPlacementOverlay(sim, uiState, time);
    this._pushConstructionFx(sim, camera, time, fxBounds);
    this._pushDroneSwarmFx(sim, camera, time, alpha, fxBounds);
    this._pushRepairDroneFx(sim, camera, time, alpha, fxBounds);
    this._pushAlertPingsFx(sim, camera, time, fxBounds);
    this._pushProjectilesFx(sim, camera, time, alpha, fxBounds);
    this._pushBeamsFx(sim, time);
    this._pushEffectsFx(sim, camera, time, fxBounds);
    this._pushTrafficLightTrailsFx(sim, camera);
    this._renderPooledParticles(sim, camera);
    this._drawWeatherParticles(sim, camera, time);
    this._pushTacticalMarkersFx(sim, camera, uiState, time);
  },
};
