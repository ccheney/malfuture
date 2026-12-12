/**
 * Explosion and impact blast particle profile emitters for the pooled particle system.
 */

import { FINISH } from '../../game/destructionStyle.js';
import { spawnDestruction } from './destruction.js';
import { clamp } from '../math.js';
import { PALETTE } from '../../assets/palette.js';
import type { BlastEffectLike, RendererContext, RgbTuple } from './programsAndBuffers.js';

interface BlastEmitterConfig {
  spdMin: number;
  spdMax: number;
  vyMin: number;
  vyMax: number;
  spread?: number;
  yOffMin?: number;
  yOffMax?: number;
  sizeMin: number;
  sizeMax: number;
  endMin: number;
  endMax: number;
  lifeMin: number;
  lifeMax: number;
  gravity?: number;
  drag?: number;
  bounce?: number;
  colors: RgbTuple | RgbTuple[];
  emissive?: number;
  alpha?: number;
  fxMode?: number;
  scaleSpd?: boolean;
}

export const blastParticleMethods = {
  _spawnBlastParticles(this: RendererContext, fx: BlastEffectLike, profile: string): void {
    const cx = fx.x ?? 0;
    const cz = fx.z ?? 0;
    const groundY = this.sampleTerrainHeight(cx, cz);
    const cy = fx.y !== undefined ? Math.max(fx.y, groundY + 0.15) : groundY + 0.45;
    const radScale = clamp((fx.radius || 2.8) / 3.0, 0.65, 2.2);

    const scale = clamp(this.perfRelief?.particleScale ?? 1, 0.1, 1);
    if (fx.destruction) {
      spawnDestruction(this, fx, fx.destruction, cx, cy, cz, scale);
      return;
    }
    // Scattered cargo is already part of the parent destruction. Keep its area pulse.
    if (fx.type === 'voltaic_burst' && fx.variant !== undefined) return;
    // The small sparks emitted during swarm attrition must not hide the flyers.
    const micro = fx.type === 'impact' && profile === 'cyber_droid';
    const compact = fx.type === 'emp_zap' || fx.type === 'emp_dome' || fx.type === 'flame_burst';
    const density = micro ? 0.12 : compact ? 0.17 : fx.type === 'explosion' && profile !== 'orbital_impact' ? 0.28 : 1;
    const pScale = density * scale * (fx.finish === FINISH.prism || fx.finish === FINISH.corrosive ? 0.17 : 1);
    const emitRadial = (count: number, kind: string, cfg: BlastEmitterConfig): void => {
      if (micro && kind !== 'spark') return;
      const scaledCount = count <= 0 ? 0 : Math.max(1, Math.round(count * pScale));
      for (let i = 0; i < scaledCount; i++) {
        const ang = this._randP() * Math.PI * 2;
        const speed = this._randRange(cfg.spdMin, cfg.spdMax) * (cfg.scaleSpd ? radScale : 1.0);
        const vy = this._randRange(cfg.vyMin, cfg.vyMax) * (cfg.scaleSpd ? Math.sqrt(radScale) : 1.0);
        const rOff = this._randP() * (cfg.spread || 0.45) * radScale;
        const col: RgbTuple = Array.isArray(cfg.colors[0])
          ? (cfg.colors as RgbTuple[])[Math.floor(this._randP() * cfg.colors.length)]
          : (cfg.colors as RgbTuple);
        const maxLife = this._randRange(cfg.lifeMin, cfg.lifeMax);
        this._emitPooledParticle(
          kind,
          cx + Math.cos(ang) * rOff,
          cy + this._randRange(cfg.yOffMin ?? 0.0, cfg.yOffMax ?? 0.6),
          cz + Math.sin(ang) * rOff,
          Math.cos(ang) * speed,
          vy,
          Math.sin(ang) * speed,
          this._randRange(cfg.sizeMin, cfg.sizeMax),
          this._randRange(cfg.endMin, cfg.endMax),
          maxLife,
          cfg.gravity ?? 16.0,
          cfg.drag ?? 1.2,
          cfg.bounce ?? 0.0,
          this._randP() * Math.PI * 2,
          this._randRange(-11.0, 11.0),
          col[0],
          col[1],
          col[2],
          cfg.emissive ?? 0.0,
          cfg.alpha ?? 0.92,
          cfg.fxMode ?? 0.0
        );
      }
    };

    if (profile === 'building_collapse') {
      const hSpan = clamp(fx.height || 4.2, 2.0, 9.0);
      // 24 expanding pale-gray/ochre concrete dust puffs
      emitRadial(24, 'smoke', {
        spdMin: 1.8,
        spdMax: 5.2,
        vyMin: 0.4,
        vyMax: 2.6,
        spread: 1.4,
        yOffMin: 0.0,
        yOffMax: hSpan * 0.45,
        sizeMin: 0.55,
        sizeMax: 0.95,
        endMin: 2.2,
        endMax: 3.6,
        lifeMin: 1.2,
        lifeMax: 2.1,
        gravity: -0.35,
        drag: 1.65,
        colors: [
          [0.72, 0.7, 0.65],
          [0.64, 0.62, 0.58],
          [0.74, 0.62, 0.48],
        ],
        emissive: 0.05,
        alpha: 0.82,
        fxMode: 2.0,
        scaleSpd: true,
      });
      // 22 tumbling concrete/steel debris chunks
      emitRadial(22, 'debris', {
        spdMin: 2.4,
        spdMax: 8.5,
        vyMin: 3.5,
        vyMax: 10.5,
        spread: 1.1,
        yOffMin: 0.2,
        yOffMax: hSpan * 0.75,
        sizeMin: 0.18,
        sizeMax: 0.36,
        endMin: 0.14,
        endMax: 0.28,
        lifeMin: 0.9,
        lifeMax: 1.7,
        gravity: 18.5,
        drag: 0.35,
        bounce: 0.38,
        colors: [
          [0.48, 0.5, 0.54],
          [0.34, 0.37, 0.42],
          [0.24, 0.27, 0.32],
          [0.58, 0.48, 0.38],
        ],
        emissive: 0.0,
        alpha: 0.98,
        fxMode: 0.0,
      });
      // 12 dark smoke plumes
      emitRadial(12, 'smoke', {
        spdMin: 0.8,
        spdMax: 2.6,
        vyMin: 2.2,
        vyMax: 4.8,
        spread: 0.9,
        yOffMin: 0.3,
        yOffMax: hSpan * 0.5,
        sizeMin: 0.6,
        sizeMax: 1.0,
        endMin: 2.0,
        endMax: 3.1,
        lifeMin: 1.4,
        lifeMax: 2.3,
        gravity: -0.7,
        drag: 1.1,
        colors: [
          [0.22, 0.24, 0.28],
          [0.16, 0.18, 0.22],
        ],
        emissive: 0.0,
        alpha: 0.78,
        fxMode: 2.0,
      });
      // 10 sparks
      emitRadial(10, 'spark', {
        spdMin: 5.5,
        spdMax: 13.0,
        vyMin: 3.0,
        vyMax: 8.5,
        spread: 0.8,
        yOffMin: 0.3,
        yOffMax: hSpan * 0.6,
        sizeMin: 0.09,
        sizeMax: 0.15,
        endMin: 0.03,
        endMax: 0.06,
        lifeMin: 0.35,
        lifeMax: 0.65,
        gravity: 14.0,
        drag: 0.8,
        bounce: 0.3,
        colors: [
          [1.0, 0.86, 0.42],
          [1.0, 0.62, 0.22],
        ],
        emissive: 2.0,
        alpha: 0.96,
        fxMode: 0.0,
      });
    } else if (profile === 'fuel_thermobaric') {
      // 16 orange-red fireballs
      emitRadial(16, 'fire', {
        spdMin: 1.4,
        spdMax: 4.8,
        vyMin: 1.8,
        vyMax: 5.4,
        spread: 0.85,
        sizeMin: 0.65,
        sizeMax: 1.15,
        endMin: 1.8,
        endMax: 2.9,
        lifeMin: 0.45,
        lifeMax: 0.95,
        gravity: -1.4,
        drag: 1.5,
        colors: [
          [1.0, 0.42, 0.12],
          [1.0, 0.68, 0.18],
          [0.96, 0.24, 0.1],
        ],
        emissive: 2.0,
        alpha: 0.92,
        fxMode: 1.0,
        scaleSpd: true,
      });
      // 18 rolling black oil smoke clouds
      emitRadial(18, 'smoke', {
        spdMin: 1.2,
        spdMax: 3.6,
        vyMin: 2.6,
        vyMax: 5.8,
        spread: 0.95,
        sizeMin: 0.65,
        sizeMax: 1.1,
        endMin: 2.2,
        endMax: 3.3,
        lifeMin: 1.5,
        lifeMax: 2.5,
        gravity: -0.9,
        drag: 1.2,
        colors: [
          [0.13, 0.14, 0.17],
          [0.2, 0.21, 0.25],
        ],
        emissive: 0.0,
        alpha: 0.86,
        fxMode: 2.0,
        scaleSpd: true,
      });
      // 20 rising embers
      emitRadial(20, 'ember', {
        spdMin: 1.5,
        spdMax: 6.2,
        vyMin: 3.5,
        vyMax: 8.2,
        spread: 0.75,
        sizeMin: 0.12,
        sizeMax: 0.22,
        endMin: 0.04,
        endMax: 0.09,
        lifeMin: 0.8,
        lifeMax: 1.6,
        gravity: 2.5,
        drag: 0.85,
        colors: [
          [1.0, 0.78, 0.28],
          [1.0, 0.48, 0.12],
        ],
        emissive: 2.2,
        alpha: 0.98,
        fxMode: 1.0,
      });
      // 14 burning debris chunks
      emitRadial(14, 'debris', {
        spdMin: 3.5,
        spdMax: 10.5,
        vyMin: 4.5,
        vyMax: 11.5,
        spread: 0.7,
        sizeMin: 0.16,
        sizeMax: 0.3,
        endMin: 0.12,
        endMax: 0.22,
        lifeMin: 0.9,
        lifeMax: 1.6,
        gravity: 18.0,
        drag: 0.3,
        bounce: 0.42,
        colors: [
          [0.96, 0.38, 0.12],
          [0.24, 0.22, 0.22],
          [0.78, 0.28, 0.12],
        ],
        emissive: 0.95,
        alpha: 0.96,
        fxMode: 0.0,
      });
    } else if (profile === 'crystal_vitrix') {
      // 22 glowing Viridian/Voltaic crystal shards
      emitRadial(22, 'shard', {
        spdMin: 3.5,
        spdMax: 11.5,
        vyMin: 4.0,
        vyMax: 11.0,
        spread: 0.85,
        sizeMin: 0.16,
        sizeMax: 0.3,
        endMin: 0.1,
        endMax: 0.2,
        lifeMin: 0.7,
        lifeMax: 1.4,
        gravity: 16.0,
        drag: 0.3,
        bounce: 0.45,
        colors: [PALETTE.vitrix.viridianCore, PALETTE.vitrix.voltaicCore, PALETTE.vitrix.voltaicMid],
        emissive: 2.0,
        alpha: 0.98,
        fxMode: 0.0,
        scaleSpd: true,
      });
      // 16 toxic green/cyan mist clouds
      emitRadial(16, 'smoke', {
        spdMin: 1.4,
        spdMax: 4.5,
        vyMin: 1.0,
        vyMax: 3.6,
        spread: 1.0,
        sizeMin: 0.55,
        sizeMax: 1.0,
        endMin: 1.9,
        endMax: 3.0,
        lifeMin: 1.1,
        lifeMax: 1.9,
        gravity: -0.5,
        drag: 1.4,
        colors: [PALETTE.vitrix.viridianMid, PALETTE.vitrix.voltaicMid],
        emissive: 0.85,
        alpha: 0.76,
        fxMode: 2.0,
        scaleSpd: true,
      });
      // 16 plasma sparks
      emitRadial(16, 'spark', {
        spdMin: 6.5,
        spdMax: 15.0,
        vyMin: 2.5,
        vyMax: 9.0,
        spread: 0.7,
        sizeMin: 0.1,
        sizeMax: 0.16,
        endMin: 0.04,
        endMax: 0.07,
        lifeMin: 0.35,
        lifeMax: 0.7,
        gravity: 8.0,
        drag: 0.9,
        bounce: 0.25,
        colors: [PALETTE.vitrix.voltaicCore, PALETTE.vitrix.viridianCore],
        emissive: 2.3,
        alpha: 0.98,
        fxMode: 0.0,
      });
    } else if (profile === 'emp_plasma') {
      // 26 electric cyan-violet sparks
      emitRadial(26, 'spark', {
        spdMin: 7.0,
        spdMax: 16.5,
        vyMin: 2.0,
        vyMax: 9.5,
        spread: 0.8,
        sizeMin: 0.09,
        sizeMax: 0.16,
        endMin: 0.03,
        endMax: 0.06,
        lifeMin: 0.3,
        lifeMax: 0.65,
        gravity: 5.0,
        drag: 1.2,
        colors: [
          [0.25, 0.95, 1.0],
          [0.65, 0.45, 1.0],
          [0.8, 0.98, 1.0],
        ],
        emissive: 2.4,
        alpha: 0.98,
        fxMode: 0.0,
        scaleSpd: true,
      });
      // 10 plasma arcs
      emitRadial(10, 'arc', {
        spdMin: 5.0,
        spdMax: 12.0,
        vyMin: 1.0,
        vyMax: 5.5,
        spread: 0.65,
        sizeMin: 0.13,
        sizeMax: 0.22,
        endMin: 0.04,
        endMax: 0.08,
        lifeMin: 0.22,
        lifeMax: 0.48,
        gravity: 1.0,
        drag: 1.8,
        colors: [
          [0.78, 0.98, 1.0],
          [0.46, 0.72, 1.0],
        ],
        emissive: 2.5,
        alpha: 0.98,
        fxMode: 0.0,
      });
      // 8 shock wisps
      emitRadial(8, 'smoke', {
        spdMin: 2.0,
        spdMax: 5.5,
        vyMin: 0.6,
        vyMax: 2.4,
        spread: 0.7,
        sizeMin: 0.5,
        sizeMax: 0.9,
        endMin: 1.6,
        endMax: 2.5,
        lifeMin: 0.5,
        lifeMax: 1.0,
        gravity: -0.3,
        drag: 1.9,
        colors: [
          [0.22, 0.84, 1.0],
          [0.55, 0.42, 0.98],
        ],
        emissive: 1.4,
        alpha: 0.72,
        fxMode: 1.0,
      });
    } else if (profile === 'heavy_armor') {
      // 14 dark diesel smoke clouds
      emitRadial(14, 'smoke', {
        spdMin: 1.0,
        spdMax: 3.2,
        vyMin: 2.2,
        vyMax: 5.0,
        spread: 0.8,
        sizeMin: 0.55,
        sizeMax: 0.95,
        endMin: 1.9,
        endMax: 2.9,
        lifeMin: 1.3,
        lifeMax: 2.2,
        gravity: -0.75,
        drag: 1.2,
        colors: [
          [0.18, 0.2, 0.24],
          [0.26, 0.28, 0.32],
        ],
        emissive: 0.0,
        alpha: 0.84,
        fxMode: 2.0,
      });
      // 18 tumbling metallic hull/turret chunks
      emitRadial(18, 'debris', {
        spdMin: 3.2,
        spdMax: 10.0,
        vyMin: 4.5,
        vyMax: 11.0,
        spread: 0.65,
        sizeMin: 0.16,
        sizeMax: 0.3,
        endMin: 0.12,
        endMax: 0.24,
        lifeMin: 0.8,
        lifeMax: 1.6,
        gravity: 19.0,
        drag: 0.3,
        bounce: 0.4,
        colors: [
          [0.35, 0.4, 0.46],
          [0.24, 0.28, 0.34],
          [0.68, 0.34, 0.22],
        ],
        emissive: 0.1,
        alpha: 0.98,
        fxMode: 0.0,
      });
      // 22 white-orange sparks
      emitRadial(22, 'spark', {
        spdMin: 6.0,
        spdMax: 14.5,
        vyMin: 3.5,
        vyMax: 9.5,
        spread: 0.55,
        sizeMin: 0.09,
        sizeMax: 0.15,
        endMin: 0.03,
        endMax: 0.06,
        lifeMin: 0.35,
        lifeMax: 0.75,
        gravity: 14.5,
        drag: 0.7,
        bounce: 0.35,
        colors: [
          [1.0, 0.92, 0.68],
          [1.0, 0.58, 0.2],
        ],
        emissive: 2.2,
        alpha: 0.98,
        fxMode: 0.0,
      });
      // 10 embers
      emitRadial(10, 'ember', {
        spdMin: 1.2,
        spdMax: 4.5,
        vyMin: 3.0,
        vyMax: 7.0,
        spread: 0.55,
        sizeMin: 0.11,
        sizeMax: 0.19,
        endMin: 0.04,
        endMax: 0.08,
        lifeMin: 0.7,
        lifeMax: 1.4,
        gravity: 2.8,
        drag: 0.9,
        colors: [
          [1.0, 0.7, 0.24],
          [1.0, 0.46, 0.14],
        ],
        emissive: 2.0,
        alpha: 0.95,
        fxMode: 1.0,
      });
    } else if (profile === 'cyber_droid') {
      // 14 electric blue-gold sparks
      emitRadial(14, 'spark', {
        spdMin: 4.5,
        spdMax: 11.0,
        vyMin: 2.5,
        vyMax: 7.5,
        spread: 0.35,
        sizeMin: 0.08,
        sizeMax: 0.14,
        endMin: 0.03,
        endMax: 0.05,
        lifeMin: 0.3,
        lifeMax: 0.6,
        gravity: 13.0,
        drag: 0.85,
        bounce: 0.3,
        colors: [
          [0.32, 0.88, 1.0],
          [1.0, 0.82, 0.28],
        ],
        emissive: 2.2,
        alpha: 0.98,
        fxMode: 0.0,
      });
      // 8 metal shards
      emitRadial(8, 'debris', {
        spdMin: 2.2,
        spdMax: 6.5,
        vyMin: 3.0,
        vyMax: 7.5,
        spread: 0.3,
        sizeMin: 0.11,
        sizeMax: 0.2,
        endMin: 0.08,
        endMax: 0.15,
        lifeMin: 0.6,
        lifeMax: 1.1,
        gravity: 18.0,
        drag: 0.35,
        bounce: 0.38,
        colors: [
          [0.38, 0.44, 0.52],
          [0.24, 0.29, 0.36],
        ],
        emissive: 0.0,
        alpha: 0.96,
        fxMode: 0.0,
      });
      // 6 oil smoke wisps
      emitRadial(6, 'smoke', {
        spdMin: 0.6,
        spdMax: 2.0,
        vyMin: 1.4,
        vyMax: 3.4,
        spread: 0.35,
        sizeMin: 0.32,
        sizeMax: 0.55,
        endMin: 1.0,
        endMax: 1.5,
        lifeMin: 0.8,
        lifeMax: 1.3,
        gravity: -0.6,
        drag: 1.3,
        colors: [[0.22, 0.25, 0.3]],
        emissive: 0.0,
        alpha: 0.72,
        fxMode: 2.0,
      });
      // + 8 green toxic puffs if fx.toxic
      if (fx.toxic) {
        emitRadial(8, 'smoke', {
          spdMin: 1.0,
          spdMax: 3.4,
          vyMin: 1.0,
          vyMax: 3.2,
          spread: 0.45,
          sizeMin: 0.42,
          sizeMax: 0.72,
          endMin: 1.4,
          endMax: 2.1,
          lifeMin: 1.0,
          lifeMax: 1.7,
          gravity: -0.45,
          drag: 1.35,
          colors: [PALETTE.vitrix.viridianMid, PALETTE.vitrix.viridianCore],
          emissive: 0.75,
          alpha: 0.78,
          fxMode: 2.0,
        });
      }
    } else if (profile === 'air_crash') {
      // 16 tumbling fuselage shards
      emitRadial(16, 'debris', {
        spdMin: 4.0,
        spdMax: 12.0,
        vyMin: 2.0,
        vyMax: 9.0,
        spread: 0.9,
        yOffMin: 0.8,
        yOffMax: 2.2,
        sizeMin: 0.16,
        sizeMax: 0.32,
        endMin: 0.12,
        endMax: 0.24,
        lifeMin: 0.9,
        lifeMax: 1.7,
        gravity: 17.0,
        drag: 0.28,
        bounce: 0.42,
        colors: [
          [0.42, 0.46, 0.54],
          [0.88, 0.42, 0.2],
          [0.22, 0.26, 0.32],
        ],
        emissive: 0.25,
        alpha: 0.98,
        fxMode: 0.0,
      });
      // 16 dark smoke plumes
      emitRadial(16, 'smoke', {
        spdMin: 1.4,
        spdMax: 4.5,
        vyMin: 1.6,
        vyMax: 4.8,
        spread: 1.0,
        yOffMin: 0.4,
        yOffMax: 1.8,
        sizeMin: 0.6,
        sizeMax: 1.05,
        endMin: 2.0,
        endMax: 3.0,
        lifeMin: 1.3,
        lifeMax: 2.3,
        gravity: -0.65,
        drag: 1.2,
        colors: [
          [0.18, 0.2, 0.24],
          [0.28, 0.24, 0.22],
        ],
        emissive: 0.0,
        alpha: 0.82,
        fxMode: 2.0,
      });
      // 16 sparks
      emitRadial(16, 'spark', {
        spdMin: 6.0,
        spdMax: 14.0,
        vyMin: 2.0,
        vyMax: 8.5,
        spread: 0.8,
        yOffMin: 0.6,
        yOffMax: 2.0,
        sizeMin: 0.09,
        sizeMax: 0.16,
        endMin: 0.03,
        endMax: 0.06,
        lifeMin: 0.35,
        lifeMax: 0.7,
        gravity: 12.0,
        drag: 0.7,
        bounce: 0.3,
        colors: [
          [1.0, 0.8, 0.36],
          [1.0, 0.48, 0.16],
        ],
        emissive: 2.1,
        alpha: 0.98,
        fxMode: 0.0,
      });
    } else if (profile === 'debris_puff') {
      // 6 small dust & spark chips (3 dust puffs + 3 chips/sparks)
      emitRadial(3, 'smoke', {
        spdMin: 0.8,
        spdMax: 2.6,
        vyMin: 0.8,
        vyMax: 2.4,
        spread: 0.25,
        sizeMin: 0.26,
        sizeMax: 0.45,
        endMin: 0.8,
        endMax: 1.25,
        lifeMin: 0.35,
        lifeMax: 0.7,
        gravity: -0.3,
        drag: 1.6,
        colors: [
          [0.66, 0.63, 0.58],
          [0.54, 0.52, 0.5],
        ],
        emissive: 0.0,
        alpha: 0.68,
        fxMode: 2.0,
      });
      emitRadial(3, 'spark', {
        spdMin: 3.5,
        spdMax: 8.0,
        vyMin: 2.0,
        vyMax: 5.5,
        spread: 0.2,
        sizeMin: 0.07,
        sizeMax: 0.12,
        endMin: 0.03,
        endMax: 0.05,
        lifeMin: 0.25,
        lifeMax: 0.5,
        gravity: 16.0,
        drag: 0.8,
        bounce: 0.35,
        colors: [
          [1.0, 0.82, 0.4],
          [0.55, 0.56, 0.6],
        ],
        emissive: 1.4,
        alpha: 0.92,
        fxMode: 0.0,
      });
    } else if (profile === 'orbital_impact') {
      // Cataclysmic orbital battleship crash: blinding core flash, mushroom plume, pyroclastic ash ring, heavy hull debris, incandescent sparks
      emitRadial(24, 'fire', {
        spdMin: 1.5,
        spdMax: 7.5,
        vyMin: 3.0,
        vyMax: 11.0,
        spread: 1.8,
        yOffMin: 0.4,
        yOffMax: 2.8,
        sizeMin: 3.2,
        sizeMax: 5.5,
        endMin: 9.0,
        endMax: 13.5,
        lifeMin: 0.45,
        lifeMax: 0.95,
        gravity: -1.2,
        drag: 1.6,
        colors: [
          [1.0, 0.98, 0.86],
          [1.0, 0.86, 0.48],
        ],
        emissive: 3.0,
        alpha: 0.98,
        fxMode: 1.0,
        scaleSpd: true,
      });
      emitRadial(48, 'fire', {
        spdMin: 2.0,
        spdMax: 12.0,
        vyMin: 8.0,
        vyMax: 22.0,
        spread: 2.4,
        yOffMin: 0.6,
        yOffMax: 3.5,
        sizeMin: 2.0,
        sizeMax: 3.6,
        endMin: 6.5,
        endMax: 10.5,
        lifeMin: 1.1,
        lifeMax: 2.3,
        gravity: -1.6,
        drag: 0.85,
        colors: [
          [1.0, 0.56, 0.14],
          [0.98, 0.28, 0.08],
          [1.0, 0.78, 0.28],
        ],
        emissive: 2.4,
        alpha: 0.94,
        fxMode: 1.0,
        scaleSpd: true,
      });
      emitRadial(44, 'smoke', {
        spdMin: 10.0,
        spdMax: 26.0,
        vyMin: 0.5,
        vyMax: 3.5,
        spread: 2.8,
        yOffMin: 0.2,
        yOffMax: 1.6,
        sizeMin: 2.0,
        sizeMax: 3.4,
        endMin: 6.0,
        endMax: 9.5,
        lifeMin: 1.8,
        lifeMax: 3.4,
        gravity: -0.45,
        drag: 1.15,
        colors: [
          [0.16, 0.16, 0.2],
          [0.32, 0.26, 0.22],
          [0.52, 0.42, 0.32],
        ],
        emissive: 0.05,
        alpha: 0.86,
        fxMode: 2.0,
        scaleSpd: true,
      });
      emitRadial(56, 'debris', {
        spdMin: 8.0,
        spdMax: 28.0,
        vyMin: 10.0,
        vyMax: 26.0,
        spread: 2.2,
        yOffMin: 0.6,
        yOffMax: 3.2,
        sizeMin: 0.32,
        sizeMax: 0.72,
        endMin: 0.24,
        endMax: 0.56,
        lifeMin: 1.3,
        lifeMax: 2.6,
        gravity: 19.0,
        drag: 0.24,
        bounce: 0.45,
        colors: [
          [0.38, 0.44, 0.52],
          [0.95, 0.44, 0.14],
          [0.2, 0.22, 0.28],
        ],
        emissive: 0.45,
        alpha: 0.98,
        fxMode: 0.0,
        scaleSpd: true,
      });
      emitRadial(64, 'spark', {
        spdMin: 14.0,
        spdMax: 34.0,
        vyMin: 8.0,
        vyMax: 24.0,
        spread: 1.8,
        yOffMin: 0.8,
        yOffMax: 3.0,
        sizeMin: 0.14,
        sizeMax: 0.28,
        endMin: 0.05,
        endMax: 0.1,
        lifeMin: 0.55,
        lifeMax: 1.3,
        gravity: 12.0,
        drag: 0.55,
        bounce: 0.35,
        colors: [
          [1.0, 0.96, 0.78],
          [1.0, 0.64, 0.18],
        ],
        emissive: 2.8,
        alpha: 0.98,
        fxMode: 0.0,
        scaleSpd: true,
      });
    }
  },
};
