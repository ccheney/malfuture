/** Weapon hits and other blasts that destroy nothing. Each one is a single core in the particle pool. */
import { blastStyle, shotBlastStyle, victimBlastStyle } from './fxBlastStyle.js';
import { BLAST_MODE, billow, blastWave, destructionColor } from './destruction.js';
import { clamp } from '../math.js';
import type {
  BlastEffectLike,
  CameraLike,
  PooledParticle,
  RendererContext,
  RenderSimulationLike,
  RgbTuple,
} from './programsAndBuffers.js';

export const IMPACT_CORE = 'impact';

interface ImpactRecipe {
  life: number;
  /** Fireball radius over the blast radius of the event. */
  ball: number;
  stretch: number;
  /** Extra fireballs around the first one. */
  pockets: number;
  star: number;
  shape?: number;
  ring?: boolean;
}

// Indexed by the core's `endSize`, which a core does not otherwise need.
const RECIPES: ImpactRecipe[] = [
  // A direct hit: one hard puff of fire that is gone before the next shot lands.
  { life: 0.5, ball: 0.92, stretch: 1.05, pockets: 0, star: 2.1 },
  { life: 0.95, ball: 0.74, stretch: 1.02, pockets: 3, star: 2.5, ring: true },
  { life: 1.45, ball: 0.68, stretch: 1.12, pockets: 5, star: 2.3, ring: true },
  { life: 0.9, ball: 0.55, stretch: 1.05, pockets: 4, star: 2.6, shape: 1, ring: true },
  { life: 0.62, ball: 0.5, stretch: 0.95, pockets: 0, star: 3, shape: 5, ring: true },
  { life: 2.5, ball: 0.95, stretch: 1.5, pockets: 6, star: 2.1, ring: true },
];
const PROFILES: Record<string, number> = {
  heavy_armor: 0,
  air_crash: 1,
  kinetic: 1,
  fuel_thermobaric: 2,
  thermal: 2,
  crystal_vitrix: 3,
  emp_plasma: 4,
  orbital_impact: 5,
};
const BURST_TYPES = new Set(['explosion', 'burst', 'voltaic_burst', 'voltaic', 'crystalDetonate', 'orbital_shockwave']);

/** True when the pool draws this event, so the event pass must leave it alone. */
export function isPooledImpact(fx: BlastEffectLike): boolean {
  return (
    fx.id != null &&
    !fx.destruction &&
    fx.blastProfile !== undefined &&
    Object.hasOwn(PROFILES, fx.blastProfile) &&
    BURST_TYPES.has(fx.kind || fx.type || '')
  );
}

/** Returns the fire colour, so the spray around the core can match it. */
export function spawnImpact(
  ctx: RendererContext,
  fx: BlastEffectLike,
  profile: string,
  x: number,
  y: number,
  z: number
): RgbTuple {
  const radius = clamp(fx.radius ?? 2.8, 0.8, 9.5);
  let id = PROFILES[profile];
  if (id === 0 && radius > 2.2) id = 1;
  const recipe = RECIPES[id];
  // A falling aircraft burns in its own colours. Any other hit belongs to whoever fired it.
  const crash = profile === 'air_crash';
  const style = id < 2 ? (crash ? victimBlastStyle(x, z) : shotBlastStyle(ctx, x, z)) : (recipe.shape ?? 0);
  const col = id < 2 && style ? blastStyle(style).flame : destructionColor(fx);
  ctx._emitPooledParticle(
    IMPACT_CORE,
    x,
    y,
    z,
    0,
    0,
    0,
    radius,
    id,
    // A superweapon needs a longer look than a crate of crystals.
    recipe.life * (id === 3 && radius > 6 ? 1.6 : 1),
    0,
    0,
    0,
    ctx._randP() * 6.28,
    0,
    col[0],
    col[1],
    col[2],
    0,
    1,
    style
  );
  return col;
}

const tint: [number, number, number] = [0, 0, 0];

export function drawImpact(
  ctx: RendererContext,
  camera: CameraLike,
  sim: RenderSimulationLike | null | undefined,
  p: PooledParticle,
  reduced: boolean
): void {
  const { x, y, z, rot: seed, fxMode: shape } = p;
  const recipe = RECIPES[p.endSize] ?? RECIPES[0];
  const seconds = p.maxLife - p.life;
  const t = seconds / p.maxLife;
  const r = p.size * recipe.ball;
  tint[0] = p.r;
  tint[1] = p.g;
  tint[2] = p.b;
  if (recipe.ring) blastWave(ctx, x, y, z, p.size * 0.72, tint, t, seconds / 0.5, seed, reduced);
  const flash = seconds / (recipe.ring ? 0.17 : 0.1);
  if (flash < 1 && !reduced) {
    const reach = r * recipe.star * (0.75 + 0.3 * flash);
    ctx._pushBillboardQuad(x, y + r * 0.15, z, reach, reach, camera, tint, 0, 1, BLAST_MODE.star, 0, flash, seed);
  }
  for (let i = 0; i < recipe.pockets; i++) {
    const age = (t - 0.05 * (i + 1)) / 0.72;
    if (age <= 0 || age >= 1) continue;
    const a = seed + i * 2.4;
    const offset = r * (0.78 + age * 0.5);
    const px = x + Math.cos(a) * offset;
    const pz = z + Math.sin(a) * offset;
    if (ctx._isWorldVisible(sim, px, pz)) {
      billow(ctx, camera, px, y, pz, r * (0.48 + 0.09 * (i % 3)), 1.05, age, seed + i * 1.39, tint, shape);
    }
  }
  billow(ctx, camera, x, y - r * 0.12, z, r, recipe.stretch, 0.03 + 0.97 * t, seed, tint, shape);
}
