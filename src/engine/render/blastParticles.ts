/**
 * Explosion and impact blast particle profile emitters for the pooled particle system.
 */

import { FINISH } from '../../game/destructionStyle.js';
import { BLAST_MODE, spawnDestruction } from './destruction.js';
import { isPooledImpact, spawnImpact } from './fxImpacts.js';
import { clamp } from '../math.js';
import { PALETTE } from '../../assets/palette.js';
import type { BlastEffectLike, RendererContext, RgbTuple } from './programsAndBuffers.js';

type Range = readonly [min: number, max: number];

interface Spray {
  kind: 'puff' | 'debris' | 'shard' | 'spark' | 'arc' | 'ember';
  count: number;
  speed: Range;
  lift: Range;
  size: Range;
  /** Final size over first size. */
  grow: number;
  life: Range;
  gravity: number;
  drag: number;
  bounce?: number;
  /** Height above the blast where the spray can start. */
  tall?: number;
  /** Omit to use the colour of the fireball. */
  colors?: readonly RgbTuple[];
}

const SOOT: RgbTuple[] = [
  [0.2, 0.2, 0.26],
  [0.29, 0.29, 0.35],
];
const CONCRETE: RgbTuple[] = [
  [0.62, 0.6, 0.55],
  [0.53, 0.51, 0.48],
  [0.64, 0.54, 0.41],
];
const HOT: RgbTuple[] = [
  [1, 0.9, 0.55],
  [1, 0.58, 0.18],
];

const smoke: Spray = {
  kind: 'puff',
  count: 5,
  speed: [1.2, 3.4],
  lift: [1.4, 3.6],
  size: [0.5, 0.8],
  grow: 1.75,
  life: [0.5, 0.95],
  gravity: -0.5,
  drag: 1.7,
  colors: SOOT,
};
const chunks: Spray = {
  kind: 'debris',
  count: 5,
  speed: [4, 10],
  lift: [5, 11],
  size: [0.15, 0.27],
  grow: 0.7,
  life: [0.5, 1],
  gravity: 19,
  drag: 0.4,
  bounce: 0.38,
};
const sparks: Spray = {
  kind: 'spark',
  count: 9,
  speed: [8, 17],
  lift: [3, 9],
  size: [0.07, 0.12],
  grow: 0.3,
  life: [0.2, 0.42],
  gravity: 14,
  drag: 1.1,
  colors: HOT,
};
const embers: Spray = { ...sparks, kind: 'ember', speed: [1.5, 5], life: [0.7, 1.4], gravity: 2.4, drag: 0.9 };
const crystals: RgbTuple[] = [PALETTE.vitrix.viridianCore, PALETTE.vitrix.voltaicCore, PALETTE.vitrix.voltaicMid];
const plasma: RgbTuple[] = [
  [0.25, 0.95, 1],
  [0.6, 0.45, 1],
];

const fuel = [{ ...smoke, count: 7, lift: [2.4, 5.6], life: [0.9, 1.6] }, { ...chunks, count: 6 }, embers] as const;

const SPRAYS: Record<string, readonly Spray[]> = {
  heavy_armor: [smoke, chunks, sparks],
  kinetic: [smoke, chunks, sparks],
  air_crash: [{ ...smoke, count: 6, tall: 1.4 }, { ...chunks, count: 7 }, sparks],
  fuel_thermobaric: fuel,
  thermal: fuel,
  crystal_vitrix: [
    { ...chunks, kind: 'shard', count: 12, size: [0.17, 0.32], bounce: 0.45, colors: crystals },
    { ...sparks, count: 7, colors: crystals },
  ],
  emp_plasma: [
    { ...sparks, kind: 'arc', count: 6, size: [0.13, 0.22], lift: [1, 5], life: [0.2, 0.4], colors: plasma },
    { ...sparks, colors: plasma },
  ],
  cyber_droid: [{ ...sparks, count: 6, size: [0.05, 0.09], colors: [...plasma, HOT[0]] }],
  debris_puff: [
    { ...smoke, count: 4, size: [0.42, 0.7], colors: CONCRETE },
    { ...chunks, count: 3, colors: CONCRETE },
    { ...sparks, count: 3 },
  ],
  building_collapse: [
    {
      ...smoke,
      count: 11,
      speed: [2, 6],
      lift: [0.5, 2.6],
      size: [0.75, 1.25],
      life: [0.8, 1.5],
      tall: 0.4,
      colors: CONCRETE,
    },
    { ...chunks, count: 10, tall: 0.7, colors: CONCRETE },
    { ...sparks, count: 4, tall: 0.6 },
  ],
  orbital_impact: [
    {
      ...smoke,
      count: 26,
      speed: [9, 22],
      lift: [0.6, 3],
      size: [1.5, 2.6],
      life: [1.1, 2.4],
      colors: [...SOOT, CONCRETE[2]],
    },
    { ...chunks, count: 22, speed: [8, 24], lift: [10, 24], size: [0.3, 0.62], life: [1.1, 2.1] },
    { ...sparks, count: 26, speed: [14, 34], lift: [8, 24], size: [0.13, 0.25], life: [0.5, 1.1] },
  ],
};

export const blastParticleMethods = {
  _spawnBlastParticles(this: RendererContext, fx: BlastEffectLike, profile: string): void {
    const cx = fx.x ?? 0;
    const cz = fx.z ?? 0;
    const groundY = this.sampleTerrainHeight(cx, cz);
    const cy = fx.y !== undefined ? Math.max(fx.y, groundY + 0.15) : groundY + 0.45;

    const budget = clamp(this.perfRelief?.particleScale ?? 1, 0.1, 1);
    if (fx.destruction) {
      spawnDestruction(this, fx, fx.destruction, cx, cy, cz, budget);
      return;
    }
    // Scattered cargo is already part of the parent destruction. Keep its area pulse.
    if (fx.type === 'voltaic_burst' && fx.variant !== undefined) return;
    const sprays = Object.hasOwn(SPRAYS, profile) ? SPRAYS[profile] : undefined;
    if (!sprays) return;
    // The small sparks emitted during swarm attrition must not hide the flyers.
    const compact =
      fx.type === 'impact' || fx.type === 'emp_zap' || fx.type === 'emp_dome' || fx.type === 'flame_burst';
    const quiet = fx.finish === FINISH.prism || fx.finish === FINISH.corrosive;
    const reach = clamp((fx.radius || 2.8) / 3, 0.3, 2.2);
    const spread = Math.sqrt(reach);
    const density =
      budget * (compact || quiet ? 0.35 : profile === 'orbital_impact' ? 1 : clamp(reach * 1.25, 0.4, 1.3));
    const flame = isPooledImpact(fx) ? spawnImpact(this, fx, profile, cx, cy, cz) : HOT[1];
    for (const spray of sprays) {
      if (compact && spray.kind !== 'spark' && spray.kind !== 'arc') continue;
      const count = Math.max(1, Math.round(spray.count * density));
      const heavy = spray.kind === 'puff' || spray.kind === 'debris' || spray.kind === 'shard';
      for (let i = 0; i < count; i++) {
        const angle = this._randP() * Math.PI * 2;
        const speed = this._randRange(spray.speed[0], spray.speed[1]) * spread;
        const off = this._randP() * 0.5 * reach;
        const size = this._randRange(spray.size[0], spray.size[1]) * (heavy ? 0.45 + 0.55 * spread : spread);
        const col = spray.colors ? spray.colors[Math.floor(this._randP() * spray.colors.length)] : flame;
        const dx = Math.cos(angle);
        const dz = Math.sin(angle);
        this._emitPooledParticle(
          spray.kind,
          cx + dx * off,
          cy + this._randP() * (spray.tall ? spray.tall * (fx.height ?? 1) : 0.4),
          cz + dz * off,
          dx * speed,
          this._randRange(spray.lift[0], spray.lift[1]) * spread,
          dz * speed,
          size,
          size * spray.grow,
          this._randRange(spray.life[0], spray.life[1]),
          spray.gravity,
          spray.drag,
          spray.bounce ?? 0,
          this._randP() * Math.PI * 2,
          heavy && spray.kind !== 'puff' ? this._randRange(-11, 11) : 0,
          col[0],
          col[1],
          col[2],
          spray.kind === 'ember' ? 2.2 : 0,
          1,
          spray.kind === 'debris' && !spray.colors ? BLAST_MODE.wake : 0
        );
      }
    }
  },
};
