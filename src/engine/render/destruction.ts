/** Death effects share the bounded particle pool, depth test and single FX draw. */
import { FINISH } from '../../game/destructionStyle.js';
import type { DestructionKind } from '../../game/types.js';
import { clamp } from '../math.js';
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
} as const;

const FIRE: RgbTuple = [1, 0.235, 0.018];
const FUEL: RgbTuple = [1, 0.39, 0.024];
const PLASMA: RgbTuple = [0.19, 0.46, 1];
const ION: RgbTuple = [0.025, 0.71, 1];
const VIRIDIAN: RgbTuple = [0.018, 0.83, 0.32];
const STARFIRE: RgbTuple = [1, 0.14, 0.59];
const VOLTAIC: RgbTuple = [0.035, 0.89, 1];

export function destructionColor(fx: BlastEffectLike): RgbTuple {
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
  const col = destructionColor(fx);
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
      col[0],
      ember ? Math.max(0.56, col[1]) : col[1],
      col[2],
      ember ? 2.2 : 0,
      1,
      0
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
    BLAST_MODE.billow,
    kind,
    fx.finish
  );
}

const tint: number[] = [0, 0, 0];

function billow(
  ctx: RendererContext,
  camera: CameraLike,
  x: number,
  y: number,
  z: number,
  radius: number,
  stretch: number,
  age: number,
  seed: number,
  col: RgbTuple
): void {
  if (age <= 0 || age >= 1) return;
  const rise = Math.sqrt(age);
  const size = radius * (0.26 + 0.66 * Math.min(1, rise * 2.4) + 0.42 * age);
  const opacity = Math.min(1, age * 33, (1 - age) * 1.78);
  ctx._pushBillboardQuad(
    x,
    y + radius * (age * 0.83 + rise * 0.32),
    z,
    size,
    size * stretch,
    camera,
    col,
    0,
    opacity,
    BLAST_MODE.billow,
    0,
    age,
    seed
  );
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
  // Open up between the walls before the main plume rolls over the roofline.
  const melt = p.finish === FINISH.prism;
  const delayed = melt || p.finish === FINISH.corrosive;
  const expansion = structure
    ? 0.36 + 0.55 * clamp(seconds / 0.56, 0, 1)
    : p.finish
      ? 0.44 + 0.53 * clamp(seconds / 0.36, 0, 1)
      : 1;
  const r = p.size * expansion * (delayed ? 0.3 + 0.35 * t : p.finish === FINISH.tracer ? 0.79 : 1);
  const mineral = kind === 'harvester';
  const spark = kind === 'droid';
  tint[0] = p.r;
  tint[1] = p.g;
  tint[2] = p.b;
  const pulse = seconds / (structure ? 0.72 : spark ? 0.29 : 0.49);
  if (pulse < 1 && kind !== 'aircraft') {
    // The crater is cut before rendering. Keep the pressure front at the original
    // surface, or the new crater rim will clip it into a polygon.
    const ground = Math.max(ctx.sampleTerrainHeight(x, z), y - (structure ? 1.4 : 0.6));
    const front = r * (0.24 + 1.84 * Math.sqrt(pulse));
    pushAlignedGroundQuad(
      ctx,
      x,
      ground + 0.16,
      z,
      front,
      front,
      tint,
      0,
      (1 - pulse) * (reduced ? 0.35 : 0.92),
      BLAST_MODE.pressure,
      0,
      pulse,
      seed
    );
  }
  if (t < 0.45) {
    const halo = r * (1.35 + t);
    ctx._pushBillboardQuad(x, y, z, halo, halo, camera, tint, 0.4, (0.45 - t) * (reduced ? 0.71 : 1.29), 1);
  }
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
      const offset = r * (structure ? 0.72 : 0.52) * (0.81 + age * 0.52);
      const lx = x + Math.cos(a) * offset;
      const lz = z + Math.sin(a) * offset;
      if (!ctx._isWorldVisible(sim, lx, lz)) continue;
      billow(
        ctx,
        camera,
        lx,
        y,
        lz,
        r * (0.55 + 0.08 * (i % 3)),
        1.2,
        age,
        seed + i * 0.39,
        structure && i % 2 === 0 ? FIRE : tint
      );
    }
  }
  billow(
    ctx,
    camera,
    x,
    y,
    z,
    spark ? r * 0.78 : r,
    mineral ? 1.45 : structure ? 1.32 : 1.04,
    delayed ? (t - 0.28) / 0.72 : 0.025 + 0.975 * t,
    seed,
    tint
  );
  if ((structure || kind === 'armor') && !delayed && t > 0.16) {
    billow(ctx, camera, x, y - r * 0.09, z, r * 0.65, 0.93, (t - 0.16) / 0.61, seed + 0.71, structure ? FUEL : tint);
  }
  if (mineral && t < 0.56) {
    const jet = r * (0.62 + 1.34 * Math.min(1, t * 4));
    ctx._pushBillboardQuad(x, y + jet * 0.45, z, r * 0.29, jet, camera, tint, 1.1, Math.max(0, 1 - 1.78 * t), 1);
  }
  const flash = 1 - seconds / (spark ? 0.17 : 0.26);
  if (flash > 0 && !reduced) {
    ctx._pushBillboardQuad(x, y, z, r * 1.92, r * 0.29, camera, tint, 0.58, flash, BLAST_MODE.flash);
  }
}
