/**
 * Pooled 900-particle battlefield physics system and 3D volumetric weather streaks
 * (rain, downpour, snow, blizzard, windstorm).
 */

import { clamp, lerp } from '../math.js';
import {
  MAX_PARTICLES,
  type CameraLike,
  type PooledParticle,
  type RenderSimulationLike,
  type RendererContext,
  type RgbTuple,
} from './programsAndBuffers.js';

interface SmokeEmitterItem {
  x?: number;
  y?: number;
  z?: number;
  smokeUntil?: number;
}

export const particlePoolMethods = {
  _randP(this: RendererContext): number {
    let x = this._particleRng | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this._particleRng = x;
    return ((x >>> 0) & 0x7fffffff) / 0x80000000;
  },

  _randRange(this: RendererContext, min: number, max: number): number {
    return min + (max - min) * this._randP();
  },

  _pushParticle(this: RendererContext, p: PooledParticle): void {
    const rawCap = this.perfRelief?.maxParticles;
    const cap =
      rawCap !== null && rawCap !== undefined && Number.isFinite(rawCap)
        ? clamp(Math.floor(rawCap), 1, MAX_PARTICLES)
        : MAX_PARTICLES;
    if (this._particles.length < cap) {
      this._particles.push(p);
    } else {
      const idx = this._particleCursor % cap;
      this._particles[idx] = p;
      this._particleCursor = (idx + 1) % cap;
    }
  },

  _ingestAndStepParticles(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike | null | undefined,
    dt: number
  ): void {
    const effects = sim?.effects || sim?.fx || [];

    if (this._seenFxIds.size > 4096) {
      const liveIds = new Set<string | number>();
      for (let i = 0; i < effects.length; i++) {
        const fxId = effects[i]?.id;
        if (fxId !== undefined && fxId !== null) liveIds.add(fxId);
      }
      this._seenFxIds = liveIds;
    }

    for (let i = 0; i < effects.length; i++) {
      const fx = effects[i];
      if (!fx || fx.id === undefined || fx.id === null) continue;
      if (this._seenFxIds.has(fx.id)) continue;
      this._seenFxIds.add(fx.id);

      const vis = this._isWorldVisible(sim, fx.x ?? 0, fx.z ?? 0);
      if (!vis) continue;

      if ((fx.shake ?? 0) > 0 && camera && typeof camera.addShake === 'function') {
        const dist = Math.hypot((fx.x ?? 0) - (camera.targetX ?? 0), (fx.z ?? 0) - (camera.targetZ ?? 0));
        const atten = clamp(1.25 - dist / 75.0, 0.25, 1.0);
        camera.addShake((fx.shake ?? 0) * atten);
      }

      const fxKind = fx.kind || fx.type;
      const profile =
        fx.blastProfile ||
        (fxKind === 'building_collapse' ? 'building_collapse' : fxKind === 'catalyst_beam' ? 'crystal_vitrix' : null);
      if (profile) {
        this._spawnBlastParticles(fx, profile);
      }
    }

    if (dt <= 0) return;

    // Gentle rising dark smoke wisps on fresh building ruins & unit wreckage (sim.time < smokeUntil)
    this._ruinSmokeAccum += dt;
    if (this._ruinSmokeAccum >= 0.3) {
      this._ruinSmokeAccum = 0;
      const simTime = sim?.time ?? 0;
      const bounds = this._ambientCullBounds;
      let emitted = 0;
      const emitWispFrom = (
        list: SmokeEmitterItem[] | undefined,
        yOff: number,
        szBase: number,
        maxPerPass: number
      ): void => {
        if (!Array.isArray(list) || list.length === 0) return;
        for (let i = 0; i < list.length && emitted < maxPerPass; i++) {
          const item = list[i];
          if (!item || simTime >= (item.smokeUntil ?? 0)) continue;
          const wx = item.x ?? 0;
          const wz = item.z ?? 0;
          if (bounds && (wx < bounds.minX || wx > bounds.maxX || wz < bounds.minZ || wz > bounds.maxZ)) continue;
          if (!this._isWorldVisible(sim, wx, wz)) continue;
          if (this._randP() > 0.38) continue;
          const wy = (item.y !== undefined ? item.y : this.sampleTerrainHeight(wx, wz)) + yOff;
          const maxLife = this._randRange(1.5, 2.3);
          this._pushParticle({
            kind: 'smoke',
            x: wx + this._randRange(-0.35, 0.35),
            y: wy,
            z: wz + this._randRange(-0.35, 0.35),
            vx: this._randRange(-0.35, 0.35),
            vy: this._randRange(0.95, 1.75),
            vz: this._randRange(-0.35, 0.35),
            size: szBase * this._randRange(0.8, 1.2),
            endSize: szBase * this._randRange(2.4, 3.6),
            life: maxLife,
            maxLife,
            gravity: -0.25,
            drag: 0.75,
            bounce: 0.0,
            rot: 0,
            vrot: 0,
            r: 0.2,
            g: 0.22,
            b: 0.26,
            emissive: 0.0,
            alpha: 0.56,
            fxMode: 2.0,
          });
          emitted++;
        }
      };
      emitWispFrom(sim?.rubblePiles, 0.42, 0.34, 4);
      emitWispFrom(sim?.wreckage, 0.26, 0.24, 6);
    }

    if (this._particles.length === 0) return;

    const list = this._particles;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.life -= dt;
      if (p.life <= 0) {
        list[i] = list[list.length - 1];
        list.pop();
        continue;
      }

      p.vy -= p.gravity * dt;
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vy *= damp;
      p.vz *= damp;

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rot += p.vrot * dt;

      if (p.bounce > 0) {
        const gy = this.sampleTerrainHeight(p.x, p.z) + 0.06;
        if (p.y < gy) {
          p.y = gy;
          if (p.vy < -0.5) {
            p.vy = -p.vy * p.bounce;
            p.vx *= 0.72;
            p.vz *= 0.72;
            p.vrot *= 0.65;
          } else {
            p.vy = 0;
            p.vx *= 0.55;
            p.vz *= 0.55;
            p.vrot *= 0.3;
          }
        }
      }
    }
    if (this._particleCursor >= list.length) {
      this._particleCursor = 0;
    }
  },

  _renderPooledParticles(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike
  ): void {
    const list = this._particles;
    if (list.length === 0) return;

    const v = camera.view;
    const rx = v[0],
      ry = v[4],
      rz = v[8];
    const ux = v[1],
      uy = v[5],
      uz = v[9];
    const fxCam = -v[2],
      fyCam = -v[6],
      fzCam = -v[10];
    const bounds = this._ambientCullBounds;
    const cMinX = bounds ? bounds.minX : -1e9;
    const cMaxX = bounds ? bounds.maxX : 1e9;
    const cMinZ = bounds ? bounds.minZ : -1e9;
    const cMaxZ = bounds ? bounds.maxZ : 1e9;

    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p.x < cMinX || p.x > cMaxX || p.z < cMinZ || p.z > cMaxZ) continue;
      if (!this._isWorldVisible(sim, p.x, p.z)) continue;

      const prog = clamp(1.0 - p.life / Math.max(0.001, p.maxLife), 0, 1);
      const fade =
        p.kind === 'smoke' || p.kind === 'fire'
          ? clamp((1.0 - prog) * Math.min(1.0, prog * 5.0 + 0.35), 0, 1)
          : clamp(1.0 - prog * prog, 0, 1);
      const alpha = clamp(p.alpha * fade, 0, 1);
      if (alpha < 0.02) continue;

      const sz = lerp(p.size, p.endSize, prog);
      const col: RgbTuple = [p.r, p.g, p.b];

      if (p.kind === 'spark' || p.kind === 'arc') {
        const spd = Math.hypot(p.vx, p.vy, p.vz);
        const dirX = spd > 0.05 ? p.vx / spd : 0;
        const dirY = spd > 0.05 ? p.vy / spd : 1;
        const dirZ = spd > 0.05 ? p.vz / spd : 0;
        const streakLen = clamp(spd * (p.kind === 'arc' ? 0.14 : 0.095), sz * 2.2, 2.2);

        // Side vector perpendicular to velocity and camera view direction
        let sx = dirY * fzCam - dirZ * fyCam;
        let sy = dirZ * fxCam - dirX * fzCam;
        let szVec = dirX * fyCam - dirY * fxCam;
        const sLen = Math.hypot(sx, sy, szVec);
        if (sLen > 0.001) {
          sx = (sx / sLen) * sz;
          sy = (sy / sLen) * sz;
          szVec = (szVec / sLen) * sz;
        } else {
          sx = rx * sz;
          sy = ry * sz;
          szVec = rz * sz;
        }

        const tx = p.x - dirX * streakLen;
        const ty = p.y - dirY * streakLen;
        const tz = p.z - dirZ * streakLen;

        this._pushFxQuad(
          [tx - sx, ty - sy, tz - szVec],
          [tx + sx, ty + sy, tz + szVec],
          [p.x + sx, p.y + sy, p.z + szVec],
          [p.x - sx, p.y - sy, p.z - szVec],
          col,
          p.emissive,
          alpha,
          0.0,
          0
        );
      } else if (p.kind === 'debris' || p.kind === 'shard') {
        const c = Math.cos(p.rot);
        const s = Math.sin(p.rot);
        const hw = sz;
        const hh = sz * (p.kind === 'shard' ? 1.75 : 0.78);
        const ax = (rx * c + ux * s) * hw;
        const ay = (ry * c + uy * s) * hw;
        const az = (rz * c + uz * s) * hw;
        const bx = (-rx * s + ux * c) * hh;
        const by = (-ry * s + uy * c) * hh;
        const bz = (-rz * s + uz * c) * hh;

        this._pushFxQuad(
          [p.x - ax - bx, p.y - ay - by, p.z - az - bz],
          [p.x + ax - bx, p.y + ay - by, p.z + az - bz],
          [p.x + ax + bx, p.y + ay + by, p.z + az + bz],
          [p.x - ax + bx, p.y - ay + by, p.z - az + bz],
          col,
          p.emissive,
          alpha,
          0.0,
          0
        );
      } else {
        this._pushBillboardQuad(p.x, p.y, p.z, sz, sz, camera, col, p.emissive, alpha, p.fxMode);
      }
    }
  },

  _drawWeatherParticles(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number
  ): void {
    const w = sim?.weather;
    if (!w || w.enabled === false) return;
    const type = w.type || 'clear';
    if (type === 'clear') return;

    const precip = clamp(w.precipIntensity ?? (type === 'windstorm' ? 0.35 : 0.7), 0, 1);
    const windSpeed = w.windSpeed ?? 2.0;
    if (precip < 0.02 && type !== 'windstorm') return;

    const cx = camera.targetX ?? 80;
    const cz = camera.targetZ ?? 80;
    const span = 64.0;
    const halfSpan = span * 0.5;
    const baseY = this.sampleTerrainHeight(cx, cz);

    const isRain = type === 'rain' || type === 'downpour';
    const isSnow = type === 'snow' || type === 'blizzard';
    const isWind = type === 'windstorm';

    const hash01 = (n: number): number => {
      const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
      return s - Math.floor(s);
    };

    const wx = w.windX || 0.25;
    const wz = w.windZ || 0.15;

    if (isRain) {
      const count = type === 'downpour' ? 240 : 115;
      const fallSpd = type === 'downpour' ? 28.0 : 21.0;
      const skyH = 22.0;
      const streakH = type === 'downpour' ? 1.55 : 1.05;
      const col: RgbTuple = type === 'downpour' ? [0.72, 0.88, 1.0] : [0.68, 0.84, 0.98];
      const streakAlpha = type === 'downpour' ? 0.62 : 0.44;
      const slantX = wx * 0.085 || 0.14;
      const slantZ = wz * 0.085 || 0.08;

      for (let i = 0; i < count; i++) {
        const h1 = hash01(i * 3.1 + 1.0);
        const h2 = hash01(i * 5.7 + 2.0);
        const h3 = hash01(i * 9.3 + 4.0);
        const driftX = h1 * span + wx * 0.55 * time;
        const driftZ = h2 * span + wz * 0.55 * time;
        const px = cx + ((((driftX - cx + halfSpan) % span) + span) % span) - halfSpan;
        const pz = cz + ((((driftZ - cz + halfSpan) % span) + span) % span) - halfSpan;
        const phase = (time * (fallSpd / skyH) + h3) % 1.0;
        const py = baseY + (1.0 - phase) * skyH;

        this._pushGroundLine(
          px,
          py + streakH,
          pz,
          px + slantX,
          py,
          pz + slantZ,
          0.026,
          col,
          0.35,
          streakAlpha * precip,
          0
        );

        // Downpour surface splash rings on a deterministic subset hitting terrain
        if (type === 'downpour' && i < 48 && phase > 0.92) {
          const gy = this.sampleTerrainHeight(px, pz) + 0.06;
          const r = 0.22 + ((phase - 0.92) / 0.08) * 0.35;
          this._pushFxQuad(
            [px - r, gy, pz - r],
            [px + r, gy, pz - r],
            [px + r, gy, pz + r],
            [px - r, gy, pz + r],
            col,
            0.4,
            0.38 * precip,
            3.0,
            0
          );
        }
      }
    } else if (isSnow) {
      const count = type === 'blizzard' ? 260 : 135;
      const fallSpd = type === 'blizzard' ? 6.8 : 2.9;
      const skyH = 19.0;
      const col: RgbTuple = [0.92, 0.96, 1.0];
      const windPush = type === 'blizzard' ? 0.95 : 0.42;

      for (let i = 0; i < count; i++) {
        const h1 = hash01(i * 2.9 + 7.0);
        const h2 = hash01(i * 4.3 + 11.0);
        const h3 = hash01(i * 7.1 + 19.0);
        const swirl = Math.sin(time * 2.2 + i * 1.7) * (type === 'blizzard' ? 1.4 : 0.7);
        const driftX = h1 * span + wx * windPush * time + swirl;
        const driftZ = h2 * span + wz * windPush * time + Math.cos(time * 1.9 + i) * 0.6;
        const px = cx + ((((driftX - cx + halfSpan) % span) + span) % span) - halfSpan;
        const pz = cz + ((((driftZ - cz + halfSpan) % span) + span) % span) - halfSpan;
        const phase = (time * (fallSpd / skyH) + h3) % 1.0;
        const py = baseY + (1.0 - phase) * skyH;
        const sz = (0.09 + (i % 4) * 0.032) * (type === 'blizzard' ? 1.2 : 1.0);

        this._pushBillboardQuad(
          px,
          py,
          pz,
          sz,
          sz,
          camera,
          col,
          0.35,
          (type === 'blizzard' ? 0.85 : 0.72) * precip,
          1.0
        );
      }
    }

    // Wind shear ribbons for windstorms & blizzards
    if (isWind || type === 'blizzard') {
      const count = isWind ? 90 : 48;
      const col: RgbTuple = isWind ? [0.78, 0.72, 0.62] : [0.88, 0.93, 0.98];
      const lenScale = clamp(windSpeed * 0.22, 1.4, 4.2);
      const wLen = Math.hypot(wx, wz) || 1;
      const dirX = (wx / wLen) * lenScale;
      const dirZ = (wz / wLen) * lenScale;

      for (let i = 0; i < count; i++) {
        const h1 = hash01(i * 6.1 + 31.0);
        const h2 = hash01(i * 8.3 + 37.0);
        const h3 = hash01(i * 3.7 + 41.0);
        const driftX = h1 * span + wx * 1.35 * time;
        const driftZ = h2 * span + wz * 1.35 * time;
        const px = cx + ((((driftX - cx + halfSpan) % span) + span) % span) - halfSpan;
        const pz = cz + ((((driftZ - cz + halfSpan) % span) + span) % span) - halfSpan;
        const py = this.sampleTerrainHeight(px, pz) + 0.6 + h3 * 7.5;
        this._pushGroundLine(
          px,
          py,
          pz,
          px + dirX,
          py - 0.15,
          pz + dirZ,
          isWind ? 0.045 : 0.038,
          col,
          0.25,
          isWind ? 0.34 : 0.42,
          0
        );
      }
    }
  },
};
