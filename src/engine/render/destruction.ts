/** Death effects share the bounded particle pool, depth test and single FX draw. */
import { FINISH } from '../../game/destructionStyle.js';
import type { DestructionKind } from '../../game/types.js';
import { clamp } from '../math.js';
import { blastStyle, victimBlastStyle } from './fxBlastStyle.js';
import { pushAlignedGroundQuad } from './fxPrimitives.js';
import type {
  BlastEffectLike,
  CameraLike,
  PooledParticle,
  RendererContext,
  RenderSimulationLike,
  RgbTuple,
} from './programsAndBuffers.js';

// FX overlay modes consumed by shaders/blast.glsl.
export const BLAST_MODE = {
  billow: 40,
  pressure: 41,
  spark: 42,
  metal: 43,
  crystal: 44,
  arc: 45,
  flash: 46,
  streamer: 47,
  dust: 48,
  star: 86,
  wake: 87,
  glow: 88,
  puff: 89,
} as const;

/** A core stores its faction silhouette in `fxMode`, past every shader mode. Other cores stay round. */
const SHAPE_SLOT = 100;

const FIRE: RgbTuple = [1, 0.235, 0.018];
const GAS: RgbTuple = [1, 0.47, 0.03];
const FUEL: RgbTuple = [1, 0.39, 0.024];
const PLASMA: RgbTuple = [0.19, 0.46, 1];
const ION: RgbTuple = [0.025, 0.71, 1];
const VIRIDIAN: RgbTuple = [0.018, 0.83, 0.32];
const STARFIRE: RgbTuple = [1, 0.14, 0.59];
const VOLTAIC: RgbTuple = [0.035, 0.89, 1];

// The renderer resolves a victim's colours once. The ground light of the same event reuses them.
const resolvedColors = new WeakMap<BlastEffectLike, RgbTuple>();

export function destructionColor(fx: BlastEffectLike): RgbTuple {
  const resolved = resolvedColors.get(fx);
  if (resolved) return resolved;
  if (fx.finish === FINISH.emp) return PLASMA;
  if (fx.finish === FINISH.rail) return ION;
  if (fx.finish === FINISH.corrosive) return VIRIDIAN;
  if (fx.finish === FINISH.thermal) return FUEL;
  if (fx.finish === FINISH.crystal) return VOLTAIC;
  if (fx.finish === FINISH.prism) return FIRE;
  if (fx.destruction === 'harvester' && fx.loadFraction === 0) return FUEL;
  if (fx.destruction === 'droid') return fx.toxic ? VIRIDIAN : ION;
  if (fx.blastProfile === 'emp_plasma') return PLASMA;
  if (fx.blastProfile === 'crystal_vitrix') {
    if (fx.variant === 3) return STARFIRE;
    return fx.variant === 2 || fx.destruction === 'building' ? VOLTAIC : VIRIDIAN;
  }
  return fx.blastProfile === 'fuel_thermobaric' ? FUEL : FIRE;
}

/** A specific cause of death keeps its own colour. Everything else burns in the victim's colours. */
function flameColor(fx: BlastEffectLike, kind: DestructionKind, style: number): RgbTuple {
  const cause = fx.finish;
  const plain = !cause || cause === FINISH.explosive || cause === FINISH.tracer || cause === FINISH.swarm;
  if (!plain || kind === 'harvester' || fx.toxic) return destructionColor(fx);
  return style ? blastStyle(style).flame : kind === 'droid' ? FIRE : destructionColor(fx);
}

// Time in seconds, dimensions in world units. Delayed lobes all run on the same clock.
const bursts = {
  droid: { life: 0.72, radius: 1.35, rays: 5, sparks: 7, pieces: 2 },
  vehicle: { life: 1.15, radius: 2.05, rays: 4, sparks: 9, pieces: 3 },
  armor: { life: 1.62, radius: 3.05, rays: 6, sparks: 16, pieces: 5 },
  harvester: { life: 1.48, radius: 2.85, rays: 6, sparks: 10, pieces: 10 },
  // The opening rupture should leave the falling hull readable.
  aircraft: { life: 0.75, radius: 1.7, rays: 5, sparks: 11, pieces: 5 },
  building: { life: 2.36, radius: 4.6, rays: 9, sparks: 18, pieces: 8 },
};

// Each shape uses the existing particle integrator. Keep the short trails separate
// from tumbling fragments and the slow, wind-borne embers.
const ejecta = {
  arc: { width: 0.26, lifeMin: 0.32, lifeMax: 0.32, gravity: 0, drag: 2.85, spin: 0 },
  streamer: { width: 0.099, lifeMin: 0.37, lifeMax: 0.5, gravity: 18, drag: 2.85, spin: 0 },
  shard: { width: 0.079, lifeMin: 0.62, lifeMax: 1.24, gravity: 18, drag: 0.91, spin: 3 },
  debris: { width: 0.057, lifeMin: 0.62, lifeMax: 1.24, gravity: 18, drag: 0.91, spin: 10 },
  ember: { width: 0.045, lifeMin: 0.59, lifeMax: 1.1, gravity: 2, drag: 0.91, spin: 10 },
  spark: { width: 0.045, lifeMin: 0.22, lifeMax: 0.64, gravity: 18, drag: 2.2, spin: 10 },
};

export function spawnDestruction(
  ctx: RendererContext,
  fx: BlastEffectLike,
  kind: DestructionKind,
  x: number,
  y: number,
  z: number,
  scale: number
): void {
  if (!Object.hasOwn(bursts, kind)) return;
  const load = clamp(fx.loadFraction ?? 1, 0, 1);
  if (kind === 'harvester' && !load) kind = 'vehicle';
  const spec = bursts[kind];
  const structure = kind === 'building';
  const mineral = kind === 'harvester';
  const electric = kind === 'droid' || fx.blastProfile === 'emp_plasma' || fx.finish === FINISH.emp;
  const quiet = fx.finish === FINISH.prism || fx.finish === FINISH.corrosive;
  if (quiet) scale *= 0.37;
  const radius = structure ? clamp((fx.radius ?? 8) * 0.63, 2.6, 6.25) : spec.radius;
  const style = victimBlastStyle(x, z);
  const col = flameColor(fx, kind, style);
  resolvedColors.set(fx, col);
  const accent = electric ? (kind === 'droid' && !fx.toxic ? ION : col) : style ? blastStyle(style).accent : col;
  const seed = ctx._randP() * Math.PI * 2;
  const rays = Math.max(2, Math.round(spec.rays * scale));
  const motes = rays + Math.round(spec.sparks * scale);
  const count = motes + Math.max(mineral ? 1 : 0, Math.round(spec.pieces * scale * (mineral ? load : 1)));
  const fragment = mineral ? 'shard' : 'debris';
  const streak = electric ? 'arc' : 'streamer';
  const raySpeed = electric ? 1.72 : mineral ? 0.65 : 1;
  for (let i = 0; i < count; i++) {
    const ray = i < rays;
    const piece = i >= motes;
    const a = seed + (ray ? ((i + ctx._randP() * 0.45) * Math.PI * 2) / rays : ctx._randP() * Math.PI * 2);
    const ember = !ray && !piece && !electric && i % 3 === 0;
    const shape = ray ? streak : piece ? fragment : ember ? 'ember' : 'spark';
    const props = ejecta[shape];
    const extent = piece || ember ? ctx._randRange(1.35, 3.55) : ctx._randRange(4.4, 8.3);
    const speed = extent * radius * (ray ? raySpeed : 1);
    const lift = mineral ? ctx._randRange(2.4, 4.3) : ctx._randRange(0.4, 2.95);
    const vy = (kind === 'aircraft' ? lift - 2.7 : lift) * radius * (ray ? 1.55 : 1);
    const size = radius * props.width * ctx._randRange(0.64, 1.23);
    const life = ctx._randRange(props.lifeMin, props.lifeMax) * (ember ? spec.life : 1);
    const hue = ray || piece ? (electric && ray ? accent : col) : accent;
    ctx._emitPooledParticle(
      shape,
      x,
      y,
      z,
      Math.cos(a) * speed,
      vy,
      Math.sin(a) * speed,
      size,
      piece ? size * 0.63 : size * 0.12,
      life,
      props.gravity,
      props.drag,
      piece ? 0.38 : 0,
      shape === 'shard' ? -Math.cos(a) * 0.6 : a,
      ctx._randRange(-props.spin, props.spin),
      hue[0],
      hue[1],
      hue[2],
      ember ? 2.2 : 0,
      1,
      piece ? BLAST_MODE.wake : 0
    );
  }
  // Emit last so the core survives even the smallest particle budget.
  ctx._emitPooledParticle(
    'detonation',
    x,
    y,
    z,
    0,
    0,
    0,
    radius,
    radius,
    spec.life,
    0,
    0,
    0,
    seed,
    0,
    col[0],
    col[1],
    col[2],
    0,
    1,
    SHAPE_SLOT + style,
    kind,
    fx.finish
  );
}

const tint: number[] = [0, 0, 0];

export function billow(
  ctx: RendererContext,
  camera: CameraLike,
  x: number,
  y: number,
  z: number,
  radius: number,
  stretch: number,
  age: number,
  seed: number,
  col: RgbTuple,
  shape: number
): void {
  if (age <= 0 || age >= 1) return;
  // The lobes open inside the card. The card itself only swells and climbs.
  const size = radius * (0.72 + 0.34 * Math.min(1, age * 7) + 0.3 * age);
  const climb = radius * (0.12 + 0.3 * Math.sqrt(age) + age * 0.86);
  ctx._pushBillboardQuad(
    x,
    y + climb,
    z,
    size,
    size * stretch,
    camera,
    col,
    shape * 64 + size * 0.8,
    1,
    BLAST_MODE.billow,
    0,
    age,
    seed
  );
}

/** Light on the ground, then the shock front that outruns it. */
export function blastWave(
  ctx: RendererContext,
  x: number,
  y: number,
  z: number,
  r: number,
  col: RgbTuple,
  age: number,
  pulse: number,
  seed: number,
  reduced: boolean
): void {
  // The crater is cut before rendering. Keep the pressure front at the original
  // surface, or the new crater rim will clip it into a polygon.
  const ground = Math.max(ctx.sampleTerrainHeight(x, z), y - 0.5);
  const glow = 1 - age * 2.3;
  if (glow > 0) {
    const pool = r * (1.25 + 0.75 * glow);
    const lit = glow * (reduced ? 0.22 : 0.5);
    pushAlignedGroundQuad(ctx, x, ground + 0.12, z, pool, pool, col, 0, lit, BLAST_MODE.glow, 0, age, seed);
  }
  if (pulse < 1) {
    const front = r * (0.5 + 1.85 * (1 - (1 - pulse) ** 2.6));
    const force = Math.min(1, (1 - pulse) * 2.6) * (reduced ? 0.35 : 1);
    pushAlignedGroundQuad(ctx, x, ground + 0.16, z, front, front, col, 0, force, BLAST_MODE.pressure, 0, pulse, seed);
  }
}

export function drawDestruction(
  ctx: RendererContext,
  camera: CameraLike,
  sim: RenderSimulationLike | null | undefined,
  p: PooledParticle,
  kind: DestructionKind,
  reduced: boolean
): void {
  const { x, y, z, rot: seed } = p;
  const seconds = p.maxLife - p.life;
  const t = seconds / p.maxLife;
  const structure = kind === 'building';
  const shape = Math.max(0, p.fxMode - SHAPE_SLOT);
  // Open up between the walls before the main plume rolls over the roofline.
  const melt = p.finish === FINISH.prism;
  const delayed = melt || p.finish === FINISH.corrosive;
  const expansion = structure
    ? 0.36 + 0.55 * clamp(seconds / 0.56, 0, 1)
    : p.finish
      ? 0.6 + 0.4 * clamp(seconds / 0.24, 0, 1)
      : 1;
  const r = p.size * expansion * (delayed ? 0.3 + 0.35 * t : p.finish === FINISH.tracer ? 0.79 : 1);
  const mineral = kind === 'harvester';
  const spark = kind === 'droid';
  tint[0] = p.r;
  tint[1] = p.g;
  tint[2] = p.b;
  const pulse = seconds / (structure ? 0.72 : spark ? 0.29 : 0.46);
  if (kind !== 'aircraft') blastWave(ctx, x, y - (structure ? 1 : 0), z, r, tint, t, pulse, seed, reduced);
  if (p.finish === FINISH.emp && pulse < 1) {
    const extent = p.size * 1.65;
    pushAlignedGroundQuad(
      ctx,
      x,
      y,
      z,
      extent,
      extent,
      PLASMA,
      0,
      1 - pulse,
      69,
      0,
      pulse,
      0.1 + 0.86 * Math.sqrt(pulse)
    );
  }
  // Points of light stab out from behind the fireball for a few frames.
  const flash = seconds / (spark ? 0.11 : structure ? 0.24 : 0.21);
  if (flash < 1 && !reduced) {
    const reach = r * (1.5 + 0.75 * Math.sqrt(flash));
    ctx._pushBillboardQuad(x, y + r * 0.2, z, reach, reach, camera, tint, 0, 1, BLAST_MODE.star, 0, flash, seed);
  }
  if (delayed && t < 0.28) return;
  if ((structure || kind === 'armor') && !delayed) {
    // Successive pockets of fire fan out across the footprint. Each has its own
    // depth and fog test, with one late charge to illuminate the base of the smoke.
    const lobes = structure ? 5 : 2;
    for (let i = 0; i < lobes; i++) {
      const delay = (i + 1) * (structure ? 0.049 : 0.074);
      const age = (t - delay) / 0.72;
      if (age <= 0 || age >= 1) continue;
      const a = seed + i * 2.4;
      const offset = r * (structure ? 0.72 : 0.62) * (0.81 + age * 0.52);
      const lx = x + Math.cos(a) * offset;
      const lz = z + Math.sin(a) * offset;
      if (!ctx._isWorldVisible(sim, lx, lz)) continue;
      const heat = structure && i % 2 === 0 && !shape ? GAS : tint;
      billow(ctx, camera, lx, y, lz, r * (0.5 + 0.08 * (i % 3)), 1.1, age, seed + i * 1.39, heat, shape);
    }
  }
  billow(
    ctx,
    camera,
    x,
    y,
    z,
    spark ? r * 0.78 : r,
    mineral ? 1.3 : structure ? 1.24 : 1.04,
    delayed ? (t - 0.28) / 0.72 : 0.025 + 0.975 * t,
    seed,
    tint,
    shape
  );
  if ((structure || kind === 'armor') && !delayed && t > 0.16) {
    const heat = structure && !shape ? GAS : tint;
    billow(ctx, camera, x, y - r * 0.09, z, r * 0.6, 0.93, (t - 0.16) / 0.61, seed + 2.71, heat, shape);
  }
}
