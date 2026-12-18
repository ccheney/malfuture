/** The cut's clock is the only input to motion. A pause, skip or replay
 * never consumes a battlefield random number or advances a live particle. */
import { PALETTE } from '../../../assets/palette.js';
import { clamp } from '../../math.js';
import { COMBAT_FX } from '../combatFx.js';
import { BLAST_MODE, destructionColor } from '../destruction.js';
import { pushAlignedGroundQuad } from '../fxPrimitives.js';
import { isRenderReducedMotion } from '../postProcess.js';
import { REPAIR_BEAM_COLORS as weld, repairWeldSpark, SPARK_GRAVITY, SPARK_PERIOD } from '../repairDroneFx.js';
import type {
  CameraLike,
  PooledParticle,
  RendererContext,
  RenderSimulationLike,
  RgbTuple,
} from '../programsAndBuffers.js';

export type StoryEffectKind =
  | 'smoke'
  | 'steam'
  | 'mist'
  | 'spray'
  | 'sparks'
  | 'fire'
  | 'glow'
  | 'dust'
  | 'arc'
  | 'beam'
  | 'ripple'
  | 'flash'
  | 'rain'
  | 'snow'
  | 'bubbles'
  | 'explosion'
  | 'lightning'
  | 'spores'
  | 'trail'
  | 'shield'
  | 'hologram';

export type StoryEffect = {
  kind: StoryEffectKind;
  x: number;
  y: number;
  z: number;
  size: number;
  strength: number;
  dx: number;
  dy: number;
  dz: number;
  seed: number;
};

interface EffectFrame {
  effects: readonly StoryEffect[];
  origin: readonly number[];
  time: number;
  slots: PooledParticle[];
  active: PooledParticle[];
}

const frames = new WeakMap<RenderSimulationLike, EffectFrame>();

// Only register Production's public city. Even an empty frame must keep
// particles from the underlying match out of the shot.
export function setStoryEffects(
  sim: RenderSimulationLike,
  effects: readonly StoryEffect[],
  origin: readonly number[],
  time: number
): void {
  if (sim.tick !== undefined) return;
  const frame = frames.get(sim);
  if (frame) {
    frame.effects = effects;
    frame.origin = origin;
    frame.time = time;
  } else {
    frames.set(sim, { effects, origin, time, slots: [], active: [] });
  }
}

export function getStoryEffects(sim: RenderSimulationLike | null | undefined) {
  return sim ? frames.get(sim) : undefined;
}

const water: RgbTuple = [0.62, 0.88, 1];
const foam: RgbTuple = [0.89, 0.97, 0.99];
const seaSpray: RgbTuple = [0.58, 0.86, 0.94];
const ice: RgbTuple = [0.92, 0.96, 1];
const dust: RgbTuple = [0.76, 0.66, 0.52];
const vapor: RgbTuple = [0.84, 0.9, 0.96];
const fog: RgbTuple = [0.62, 0.94, 0.88];
const heat = { blastProfile: 'heavy_armor' } as const;
const cyan = PALETTE.vitrix.voltaicMid;
const spark = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0 };
// Mode 74 has a hollow circular edge. Mode 77 is a smooth optical glow halo
// with zero disc cutoff. Mode 78 renders frothy organic water splash plumes.
const echo = 74;
const OPTICAL_GLOW = 77;
const WATER_SPLASH = 78;

function fract(x: number) {
  return x - Math.floor(x);
}

// Reuse the battlefield's visibility, depth, fading, velocity streaks, noise
// and ink passes. These slots are poses, never inputs to the time integrator.
function particle(
  frame: EffectFrame,
  kind: string,
  x: number,
  y: number,
  z: number,
  r: number,
  end: number,
  color: RgbTuple,
  alpha: number,
  age: number,
  seed: number,
  life = 1
) {
  const p = (frame.slots[frame.active.length] ??= {} as PooledParticle);
  p.kind = kind;
  p.x = x;
  p.y = y;
  p.z = z;
  p.vx = p.vy = p.vz = p.vrot = p.gravity = p.drag = p.bounce = 0;
  p.rot = seed;
  p.life = (1 - age) * life;
  p.maxLife = life;
  p.size = r;
  p.endSize = end;
  p.r = color[0];
  p.g = color[1];
  p.b = color[2];
  p.alpha = alpha;
  p.emissive = 0;
  p.fxMode = 1;
  p.destruction = undefined;
  frame.active.push(p);
  return p;
}

const clouds = {
  smoke: { ink: true, color: PALETTE.fx.smoke, rise: 1.28, spread: 0.19, width: 0.43, density: 0.68, life: 2.15 },
  dust: { ink: true, color: dust, rise: 0.39, spread: 0.76, width: 0.44, density: 0.41, life: 1.75 },
  mist: { ink: false, color: fog, rise: 0.32, spread: 0.78, width: 0.59, density: 0.29, life: 2.65 },
  steam: { ink: false, color: vapor, rise: 1.06, spread: 0.12, width: 0.34, density: 0.37, life: 1.55 },
};

// Choose each parcel's angle once per emission. The staggered lifetimes
// keep a plume flowing on the first frame and desynchronise adjacent vents.
function plume(
  frame: EffectFrame,
  fx: StoryEffect,
  spec: (typeof clouds)[keyof typeof clouds],
  x: number,
  y: number,
  z: number,
  count: number
) {
  const { size, strength, dx, dy, dz, seed } = fx;
  for (let i = 0; i < count; i++) {
    const phase = frame.time / (spec.life * (0.91 + 0.035 * (i % 5))) + fract(i * 0.618 + seed * 0.75488);
    const age = fract(phase);
    const angle = i * 2.4 + Math.floor(phase) * 1.71 + seed + age * 1.86;
    const drift = age * (1.45 - 0.45 * age);
    const spread = size * spec.spread * (0.22 + drift * 0.83);
    const r = size * spec.width * (1 + 0.15 * Math.sin(i * 4.7));
    const p = particle(
      frame,
      spec.ink ? 'smoke' : 'steam_wisp',
      x + dx * drift + spread * Math.cos(angle),
      y + dy * drift + size * spec.rise * age * (1.1 - 0.1 * age),
      z + dz * drift + spread * Math.sin(angle),
      r * 0.24,
      r,
      spec.color,
      strength * spec.density,
      age,
      angle - age * 1.86
    );
    if (!spec.ink) p.emissive = 0.14;
  }
}

// The depot's weld solver gives a ballistic position and launch velocity.
// Evaluate its tangent at the sampled instant so falling sparks point down.
function scatter(frame: EffectFrame, fx: StoryEffect, x: number, y: number, z: number, count: number) {
  const { size, seed, dx, dy, dz, strength } = fx;
  for (let i = 0; i < count; i++) {
    const s = repairWeldSpark(i, frame.time, seed, spark);
    const age = s.age;
    const width = size * 0.028;
    const p = particle(
      frame,
      'spark',
      x + size * s.x + age * dx,
      y + size * s.y + age * dy,
      z + size * s.z + age * dz,
      width,
      width * 0.27,
      i % 3 ? weld.spark : weld.sparkHot,
      strength,
      age,
      seed + i,
      SPARK_PERIOD
    );
    p.vx = size * s.vx + dx / SPARK_PERIOD;
    p.vy = size * (s.vy - SPARK_GRAVITY * age * SPARK_PERIOD) + dy / SPARK_PERIOD;
    p.vz = size * s.vz + dz / SPARK_PERIOD;
    p.emissive = 1.35;
  }
}

// Ballistic water plumes and airborne droplets (Mode 78) replacing weld sparks
// for breaking pool waves, flooded doorways, rain roofs and hull spray.
function waterSplash(
  frame: EffectFrame,
  fx: StoryEffect,
  x: number,
  y: number,
  z: number,
  count: number,
  reduced: boolean
) {
  const { size, seed, dx, dy, dz, strength } = fx;
  const speedBias = Math.hypot(dx, dy, dz);
  for (let i = 0; i < count; i++) {
    const droplet = i % 3 === 2;
    const life = (droplet ? 0.68 : 0.92) + (i % 5) * 0.09;
    const phase = reduced
      ? fract(i * 0.6180339 + seed * 0.37) * 0.58 + 0.14
      : frame.time / life + fract(i * 0.6180339 + seed * 0.75488);
    const age = fract(phase);
    const cycle = reduced ? 0 : Math.floor(phase);
    const h1 = fract(Math.sin((i + 1) * 12.9898 + (seed + cycle) * 78.233) * 43758.5453);
    const h2 = fract(Math.sin((i + 1) * 39.346 + (seed + cycle) * 11.135) * 24634.6345);
    const h3 = fract(Math.sin((i + 1) * 73.156 + (seed + cycle) * 52.235) * 19191.3719);
    const angle = h1 * 6.2831853 + i * 2.39996;
    const spread = (droplet ? 0.42 + h2 * 0.85 : 0.26 + h2 * 0.62) * Math.max(0.25, size);
    const t = age * life;
    const vy = (droplet ? 2.4 + h3 * 2.1 : 1.35 + h3 * 1.45) * Math.sqrt(Math.max(0.2, size)) + Math.max(0, dy) * 0.9;
    const gravity = droplet ? 6.4 : 4.2;
    const drag = 1 - 0.34 * age;
    const px = x + Math.cos(angle) * spread * (0.28 + age * 0.95) + dx * t * drag;
    const py = y + Math.max(-size * 0.22, vy * t - 0.5 * gravity * t * t + Math.min(0, dy) * t);
    const pz = z + Math.sin(angle) * spread * (0.28 + age * 0.95) + dz * t * drag;
    const baseR = droplet ? Math.max(0.04, size * (0.05 + h3 * 0.045)) : Math.max(0.09, size * (0.12 + h3 * 0.095));
    const endR = droplet ? baseR * 1.38 : baseR * (1.82 + 0.25 * Math.min(1.5, speedBias));
    const p = particle(
      frame,
      'water_splash',
      px,
      py,
      pz,
      baseR,
      endR,
      i % 2 === 0 ? foam : seaSpray,
      clamp(strength * (droplet ? 0.82 : 0.62), 0, 0.88),
      age,
      seed + i * 1.7 + cycle * 3.1,
      life
    );
    p.fxMode = WATER_SPLASH;
    p.emissive = 0.08;
  }
}

function motes(frame: EffectFrame, fx: StoryEffect, x: number, y: number, z: number, count: number) {
  const { kind, size, seed, dx, dy, dz, strength } = fx;
  const bubble = kind === 'bubbles',
    fire = kind === 'fire';
  const col = fire ? weld.spark : kind === 'spores' ? PALETTE.vitrix.viridianCore : bubble ? water : cyan;
  for (let i = 0; i < count; i++) {
    const age = fract(
      frame.time * ((fire ? 1.12 : bubble ? 0.33 : 0.54) + (i % 4) * 0.038) + i * 0.618 + seed * 0.75488
    );
    const angle = seed + i * 2.4 + age * (bubble ? 7.1 : 2.3);
    const spread = size * (bubble ? 0.044 : fire ? 0.14 : 0.42) * (0.49 + (i % 3) * 0.33 + age * 0.35);
    const r = size * (bubble ? 0.009 : 0.027) * (0.8 + (i % 4) * 0.24);
    const p = particle(
      frame,
      bubble ? 'bubble' : fire ? 'flare_ember' : 'holo_mote',
      x + dx * age + spread * Math.sin(angle),
      y + dy * age + size * (fire ? 0.46 + age : age),
      z + dz * age + spread * Math.cos(angle),
      r,
      r * (bubble ? 1.63 : 0.26),
      col,
      strength * Math.min(1, age * 10),
      age,
      seed + i
    );
    p.emissive = fire ? 2.2 : bubble ? 0.35 : 1.8;
    if (bubble) p.fxMode = echo;
  }
}

// The voice cue supplies the remaining intensity (1 to 0) of a single
// detonation. Its lobes, pressure front and flare share the game's blast age.
function burst(frame: EffectFrame, fx: StoryEffect, x: number, y: number, z: number, count: number) {
  const { size, seed } = fx;
  const age = 1 - Math.min(fx.strength, 1);
  const core = particle(frame, 'detonation', x, y, z, size, size, destructionColor(heat), 1, age, seed, 1.62);
  core.destruction = 'armor';
  const t = core.maxLife - core.life;
  if (t >= 0.48) return;
  const drag = 2.85;
  const velocity = Math.exp(-drag * t);
  const dist = (1 - velocity) / drag;
  for (let i = 1; i < count; i++) {
    const a = seed + i * 2.4;
    const speed = size * (4.4 + (i % 5) * 0.86);
    const vx = Math.cos(a) * speed,
      vy = size * (1.7 + (i % 4) * 0.79),
      vz = Math.sin(a) * speed;
    const p = particle(
      frame,
      i % 3 ? 'spark' : 'streamer',
      x + vx * dist,
      y + vy * dist - 9 * t * t,
      z + vz * dist,
      size * (i % 3 ? 0.045 : 0.099),
      size * 0.01,
      weld.spark,
      1,
      t / 0.48,
      a,
      0.48
    );
    p.vx = vx * velocity;
    p.vy = vy * velocity - 18 * t;
    p.vz = vz * velocity;
  }
}

function ribbon(
  ctx: RendererContext,
  camera: CameraLike,
  sim: RenderSimulationLike,
  fx: StoryEffect,
  x: number,
  y: number,
  z: number,
  time: number,
  strength: number
) {
  const { kind, size, dx, dy, dz, seed } = fx;
  const length = Math.hypot(dx, dy, dz);
  if (length < 0.0001) return;
  const ax = x + dx,
    ay = y + dy,
    az = z + dz;
  if (!ctx._isWorldVisible(sim, ax, az)) return;
  if (kind === 'trail') {
    ctx._pushTaperedBeam(
      x,
      y,
      z,
      ax,
      ay,
      az,
      size * 0.18,
      size,
      camera,
      weld.spark,
      0.24,
      strength,
      COMBAT_FX.arc,
      0,
      0,
      1
    );
    return;
  }
  if (kind === 'beam') {
    ctx._pushTaperedBeam(x, y, z, ax, ay, az, size, size, camera, cyan, 0, strength, COMBAT_FX.rail, 0, time, length);
  } else {
    ctx._pushTaperedBeam(x, y, z, ax, ay, az, size, size, camera, cyan, 0, strength, COMBAT_FX.current, 0, time + seed);
    if (kind === 'lightning') {
      ctx._pushTaperedBeam(
        x,
        y,
        z,
        ax,
        ay,
        az,
        size * 2.5,
        size * 1.8,
        camera,
        water,
        0.8,
        strength,
        BLAST_MODE.arc,
        0,
        time * 3.5,
        seed
      );
    }
  }
  ctx._pushBillboardQuad(ax, ay, az, size * 1.53, size * 1.53, camera, ice, 1.1, strength * 0.72, 1);
}

/** Draw the immediate shapes and pass the rest to _renderPooledParticles. */
export function sampleStoryParticles(
  frame: EffectFrame,
  ctx: RendererContext,
  sim: RenderSimulationLike,
  camera: CameraLike,
  cap: number
) {
  const [ox, oy, oz] = frame.origin;
  const reduced = isRenderReducedMotion(ctx);
  const scale = clamp(ctx.perfRelief?.particleScale ?? 1, 0, 1);
  const { time, active } = frame;
  active.length = 0;
  for (const fx of frame.effects) {
    const { kind, size: r, seed, dx, dy, dz } = fx;
    const x = ox + fx.x,
      y = oy + fx.y,
      z = oz + fx.z;
    if (r <= 0 || fx.strength <= 0 || !ctx._isWorldVisible(sim, x, z)) continue;
    const alpha = Math.min(1, fx.strength);
    const n = Math.min(cap - active.length, Math.max(3, Math.round((kind === 'spray' ? 24 : 11) * scale)));
    const wave = reduced ? 1 : 0.91 + 0.09 * Math.sin(time * 5.3 + seed);
    switch (kind) {
      case 'smoke':
      case 'steam':
      case 'mist':
      case 'dust':
        plume(frame, fx, clouds[kind], x, y, z, n);
        break;
      case 'spray':
        if (n > 0) waterSplash(frame, fx, x, y, z, reduced ? Math.min(n, 6) : n, reduced);
        break;
      case 'sparks':
        if (!reduced) scatter(frame, fx, x, y, z, n);
        ctx._pushBillboardQuad(x, y, z, r * 0.16, r * 0.16, camera, weld.sparkHot, 1.4, alpha * wave, OPTICAL_GLOW);
        break;
      case 'explosion':
        if (n) burst(frame, fx, x, y, z, reduced ? 1 : n);
        break;
      case 'fire':
        ctx._pushTaperedBeam(
          x,
          y,
          z,
          x + dx,
          y + dy + r * wave,
          z + dz,
          r * 0.34,
          r * 0.18,
          camera,
          destructionColor(heat),
          0,
          alpha,
          COMBAT_FX.fire,
          0,
          time + seed
        );
        ctx._pushBillboardQuad(
          x,
          y + r * 0.18,
          z,
          r * 0.56,
          r * 0.46,
          camera,
          PALETTE.fx.explosionOrange,
          0.67,
          0.37 * alpha,
          1
        );
        if (!reduced) motes(frame, fx, x, y, z, n);
        break;
      case 'bubbles':
      case 'spores':
      case 'hologram':
        if (kind === 'spores')
          ctx._pushBillboardQuad(
            x,
            y + 0.41 * r,
            z,
            r,
            r * 0.83,
            camera,
            PALETTE.vitrix.viridianMid,
            0.6,
            alpha,
            36,
            0,
            2,
            seed
          );
        if (kind === 'hologram')
          ctx._pushTaperedBeam(
            x,
            y,
            z,
            x + dx,
            y + r + dy,
            z + dz,
            r * 0.085,
            r * 0.53,
            camera,
            cyan,
            0.7,
            0.42 * alpha,
            17,
            0,
            seed
          );
        motes(frame, fx, x, y, z, n);
        break;
      case 'glow':
        ctx._pushBillboardQuad(x, y, z, r, r, camera, weld.spark, 0.56, alpha * 0.42 * wave, OPTICAL_GLOW);
        ctx._pushBillboardQuad(x, y, z, r * 0.34, r * 0.34, camera, weld.sparkHot, 0.92, alpha * 0.68, OPTICAL_GLOW);
        break;
      case 'flash':
        ctx._pushBillboardQuad(x, y, z, r, r, camera, ice, 0.83, alpha * 0.46, 1);
        if (!reduced) ctx._pushBillboardQuad(x, y, z, r, r, camera, water, 0, alpha, COMBAT_FX.flash);
        break;
      case 'ripple':
        for (let i = 0; i < 2; i++) {
          const age = reduced ? 0.39 + i * 0.39 : fract(time * 0.72 + seed * 0.75488 + i * 0.5);
          const radius = r * Math.sqrt(0.02 + age * 0.98);
          const fade = Math.min(1, age * 10) * (1 - age) * alpha;
          pushAlignedGroundQuad(ctx, x, y, z, radius, radius, water, 0.32, fade, echo);
        }
        break;
      case 'shield':
        // The companion 3D hex dome is emitted by Wave2's Aegis pass.
        pushAlignedGroundQuad(ctx, x, y + r * 0.02, z, r, r, cyan, 0.88, alpha * 0.29 * wave, 1);
        break;
      case 'arc':
      case 'beam':
      case 'lightning':
      case 'trail':
        ribbon(ctx, camera, sim, fx, x, y, z, time, alpha * (reduced ? 0.58 : 1));
        break;
      // The local precipitation uses the weather pass's cached drop samples.
      case 'rain':
      case 'snow':
        break;
    }
  }
  return active;
}

// Reproject the gameplay rain and snow samples into a bounded patch of sky.
// A close-up through a window needs droplets behind the glass, not between
// the actors and the lens. The base of that patch can be on a raised set.
export function drawStoryWeather(
  frame: EffectFrame,
  ctx: RendererContext,
  sim: RenderSimulationLike,
  camera: CameraLike,
  samplesFor: (snow: boolean) => Float64Array,
  span: number
) {
  const [ox, oy, oz] = frame.origin;
  const { time } = frame;
  const scale = clamp(ctx.perfRelief?.particleScale ?? 1, 0.15, 1);
  const reduced = isRenderReducedMotion(ctx);
  for (const fx of frame.effects) {
    if (fx.kind !== 'rain' && fx.kind !== 'snow') continue;
    const snow = fx.kind === 'snow';
    const { size: r, seed, dx, dz } = fx;
    if (r <= 0 || fx.strength <= 0) continue;
    const x = ox + fx.x,
      y = oy + fx.y,
      z = oz + fx.z;
    const samples = samplesFor(snow);
    // A narrow spill with a specified drop starts at its source. Sample
    // the free fall directly, including the speed change along the streak.
    if (!snow && fx.dy < -r) {
      const seconds = Math.sqrt((-2 * fx.dy) / 9.81);
      const width = clamp(r * 0.043, 0.002, 0.014);
      for (let i = 0; i < Math.ceil(18 * scale); i++) {
        const t = fract(time / seconds + samples[i * 3 + 2] + seed * 0.29);
        const tail = Math.max(0, t - 0.03 / seconds);
        const ax = x + r * (samples[i * 3] / span - 0.5);
        const az = z + r * (samples[i * 3 + 1] / span - 0.5);
        if (!ctx._isWorldVisible(sim, ax + dx * t, az + dz * t)) continue;
        ctx._pushTaperedBeam(
          ax + dx * tail,
          y + fx.dy * tail * tail,
          az + dz * tail,
          ax + dx * t,
          y + fx.dy * t * t,
          az + dz * t,
          width,
          width,
          camera,
          water,
          0.2,
          Math.min(1, fx.strength),
          BLAST_MODE.spark
        );
      }
      continue;
    }
    const height = r * 1.3;
    const count = Math.round(Math.min(samples.length / 3, 14 + r * 28) * scale);
    const alpha = Math.min(1, fx.strength) * (reduced ? 0.44 : 1);
    const windX = dx || 0.15;
    const speed = snow ? 2.9 : 21;
    const streak = Math.min(0.58, r * 0.087);
    const width = Math.min(0.015, r * 0.0029);
    for (let i = 0; i < count; i++) {
      const phase = fract(samples[i * 3 + 2] + (time * speed) / height + seed * 0.29);
      const swirl = snow ? Math.sin(time * 2.2 + i * 1.7) * 0.42 : 0;
      const u = fract(samples[i * 3] / span + ((time * windX + swirl) / r) * 0.5 + seed * 0.17);
      const v = fract(samples[i * 3 + 1] / span + ((time * dz) / r) * 0.5 + seed * 0.37);
      const px = x + (2 * u - 1) * r,
        py = y + (1 - phase) * height,
        pz = z + (2 * v - 1) * r;
      if (!ctx._isWorldVisible(sim, px, pz)) continue;
      const envelope = Math.min(1, u * 11, (1 - u) * 11, v * 11, (1 - v) * 11, phase * 10);
      if (snow) {
        const size = width * (1.55 + (i % 4) * 0.37);
        ctx._pushBillboardQuad(px, py, pz, size, size, camera, ice, 0.35, alpha * 0.72 * envelope, 1);
      } else {
        ctx._pushTaperedBeam(
          px - (windX * streak) / speed,
          py + streak,
          pz - (dz * streak) / speed,
          px,
          py,
          pz,
          width,
          width,
          camera,
          water,
          0.18,
          alpha * 0.67 * envelope,
          BLAST_MODE.spark
        );
        if (i % 3 === 0 && phase > 0.85) {
          const age = (phase - 0.85) / 0.15;
          const size = width * (1.5 + 6.2 * age);
          pushAlignedGroundQuad(
            ctx,
            px,
            y + 0.008,
            pz,
            size,
            size,
            water,
            0.24,
            0.54 * alpha * (1 - age) * envelope,
            echo
          );
        }
      }
    }
  }
}
