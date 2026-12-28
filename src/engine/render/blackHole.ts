/** One picture of the gravity vortex per frame. Light, particles, wreckage, units, the lens and the
 * drawn hole all follow it, so what is torn loose ends up in the hole the player sees. */
import type { ActiveDisasterState } from '../../game/disasterSystem.js';
import { SIM_DT } from '../../game/config.js';
import { HOLE_CLOSE, HOLE_NOVA, HOLE_OPEN } from '../../game/sim/blackHole.js';
import { fieldProgress, vortex, VORTEX_RADIUS } from '../../game/sim/fieldDisasters.js';
import { clamp, lerp, smoothstep } from '../math.js';
import type { RendererContext, RenderSimulationLike } from './programsAndBuffers.js';
import type { ModelMesh, Point, Surface } from './cataclysmMeshes.js';
import {
  emitFxBeamRibbon,
  emitFxBillboard,
  type FxQuadColorRawFn,
  type SubRendererCameraLike,
} from './subRendererCommon.js';

export interface HoleView extends Point {
  event: ActiveDisasterState;
  /** Eased share of the event, free of the steps a guest receives. */
  progress: number;
  /** Seconds of the event, for everything that moves around the hole. */
  clock: number;
  ground: number;
  reach: number;
  /** Radii of the dark disc and of the bright matter around it. */
  horizon: number;
  disk: number;
  /** 0 while closed, 1 at full pull. */
  open: number;
  /** Seconds since the collapse detonated. Negative before that. */
  nova: number;
  still: boolean;
}

/** Disk over horizon. The shader works in the same proportions. */
export const DISK_RATIO = 3.1;
/** The card is a little wider than the disk, for its halo. */
const CARD_RATIO = 4.6;
export const HOLE_MODE = 120;
export const INFLOW_MODE = 121;
const NOVA_MODE = 122;
/** The disk leans away from the default camera. Nearly edge-on, its far side arches over the horizon. */
const TILT = normal(0.51, 0.83, -0.28);
const EAST = normal(TILT.y, -TILT.x, 0);
const NORTH = {
  x: TILT.y * EAST.z - TILT.z * EAST.y,
  y: TILT.z * EAST.x - TILT.x * EAST.z,
  z: TILT.x * EAST.y - TILT.y * EAST.x,
};
const TAU = Math.PI * 2;

const views = new WeakMap<object, HoleView>();

function normal(x: number, y: number, z: number): Point {
  const l = Math.hypot(x, y, z);
  return { x: x / l, y: y / l, z: z / l };
}
const part = (v: number) => v - Math.floor(v);
const hash = (i: number) => part(Math.sin(i * 127.1 + 11.7) * 43758.5453);

export function holeOf(ctx: object | null | undefined): HoleView | null {
  return (ctx && views.get(ctx)) || null;
}

/** Call once per frame, ahead of everything that asks for the view. */
export function updateHole(
  ctx: RendererContext,
  sim: RenderSimulationLike | null | undefined,
  dt: number,
  alpha: number,
  still: boolean
): void {
  const event = (sim as { disasters?: { activeDisaster?: ActiveDisasterState | null } } | null | undefined)?.disasters
    ?.activeDisaster;
  if (event?.type !== 'gravity_vortex') {
    views.delete(ctx);
    return;
  }
  const target = clamp(fieldProgress(event) + (alpha * SIM_DT) / event.duration, 0, 1);
  const last = views.get(ctx);
  const same = last?.event.id === event.id;
  let progress = target;
  if (same) {
    // A guest hears of the event a few times each second. Run on, and lean toward each report.
    const ahead = last!.progress + dt / event.duration;
    const off = target - ahead;
    if (Math.abs(off) * event.duration < 0.7) progress = clamp(ahead + off * (1 - Math.exp(-7 * dt)), 0, 1);
  }
  const at = vortex(event, progress);
  const floor = ctx.sampleTerrainHeight(at.x, at.z);
  const ground = same ? lerp(last!.ground, floor, 1 - Math.exp(-3 * dt)) : floor;
  const reach = same ? lerp(last!.reach, event.radius, 1 - Math.exp(-1.6 * dt)) : event.radius;
  const nova = (progress - HOLE_NOVA) * event.duration;
  const wake = smoothstep(HOLE_OPEN - 0.05, HOLE_OPEN + 0.05, progress);
  const collapse = smoothstep(HOLE_CLOSE, HOLE_NOVA, progress);
  const open = nova >= 0 ? 0 : wake * (1 - 0.82 * collapse);
  const size = 2.75 + (reach - VORTEX_RADIUS) * 0.42;
  const horizon = size * open;
  const clock = progress * event.duration;
  views.set(ctx, {
    event,
    progress,
    clock,
    ground,
    reach,
    horizon,
    // What still circles it at the end is thrown out from the last, tight orbit.
    disk: size * DISK_RATIO * (nova >= 0 ? 0.18 : open),
    open,
    nova,
    still,
    x: at.x,
    y: ground + 1.5 + 10 * wake + (still ? 0 : Math.sin(clock * 1.1) * 0.35),
    z: at.z,
  });
}

/** Where something that left `from` at 0 is at `t`: it rises into the disk, circles and falls in at 1. */
export function infall(hole: HoleView, from: Point, t: number, seed: number, out: Point): Point {
  const dx = from.x - hole.x,
    dy = from.y - hole.y,
    dz = from.z - hole.z;
  const above = dx * TILT.x + dy * TILT.y + dz * TILT.z;
  const e = dx * EAST.x + dy * EAST.y + dz * EAST.z;
  const n = dx * NORTH.x + dy * NORTH.y + dz * NORTH.z;
  const orbit = hole.disk * (0.58 + 0.38 * seed);
  const plunge = smoothstep(0.52, 1, t);
  const radius = lerp(Math.hypot(e, n), orbit, smoothstep(0, 0.5, t)) * (1 - 0.95 * plunge * Math.sqrt(plunge));
  const turns = hole.still ? 0.3 * t : t * (0.18 + t * (0.75 + 1.25 * t * t));
  const angle = Math.atan2(n, e) + TAU * turns;
  const lift = above * (1 - smoothstep(0, 0.52, t));
  const a = Math.cos(angle) * radius,
    b = Math.sin(angle) * radius;
  out.x = hole.x + EAST.x * a + NORTH.x * b + TILT.x * lift;
  out.y = hole.y + EAST.y * a + NORTH.y * b + TILT.y * lift;
  out.z = hole.z + EAST.z * a + NORTH.z * b + TILT.z * lift;
  if (t < 0.6) out.y = Math.max(out.y, Math.min(from.y, hole.ground + 0.4));
  return out;
}

/** Size of a piece on its way in. */
export function infallScale(t: number): number {
  return lerp(1, 0.36, smoothstep(0.1, 0.6, t)) * (1 - smoothstep(0.9, 1, t));
}

interface Mote extends Point {
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  life: number;
}

/** Bends the flight of a loose particle into the disk. True when it has crossed the horizon. */
export function pullMote(hole: HoleView, p: Mote, dt: number): boolean {
  const dx = hole.x - p.x,
    dy = hole.y - p.y,
    dz = hole.z - p.z;
  const span = hole.reach * 1.5;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 > span * span) return false;
  const d = Math.sqrt(d2) + 1e-4;
  const g = 1 - d / span;
  if (hole.nova >= 0) {
    if (hole.nova > 0.5) return false;
    const kick = -90 * g * dt;
    p.vx += (dx / d) * kick;
    p.vy += (dy / d) * kick * 0.6;
    p.vz += (dz / d) * kick;
    return false;
  }
  if (hole.open < 0.05) return false;
  if (d < hole.horizon * 0.95) return true;
  const inward = (2.5 + 15 * g * g) * hole.open,
    around = (4 + 15 * g) * hole.open;
  // The spin of the disk: normal crossed with the way out.
  const sx = (TILT.z * dy - TILT.y * dz) / d,
    sy = (TILT.x * dz - TILT.z * dx) / d,
    sz = (TILT.y * dx - TILT.x * dy) / d;
  const above = dx * TILT.x + dy * TILT.y + dz * TILT.z;
  const settle = above * 1.6 * g;
  const k = 1 - Math.exp(-dt * (0.8 + 7 * g));
  p.vx += ((dx / d) * inward + sx * around + TILT.x * settle - p.vx) * k;
  p.vy += ((dy / d) * inward + sy * around + TILT.y * settle - p.vy) * k + p.gravity * dt * g;
  p.vz += ((dz / d) * inward + sz * around + TILT.z * settle - p.vz) * k;
  p.life += dt * 0.55 * g;
  return false;
}

/** Moves a burst that keeps no speed of its own. */
export function driftCore(hole: HoleView, p: Mote, dt: number): void {
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.z += p.vz * dt;
  if (hole.nova >= 0) p.vx = p.vy = p.vz = 0;
}

/** How far a live unit is lifted off its tracks, and how it leans. */
export function unsettle(hole: HoleView | null, x: number, z: number, id: number, flying: boolean) {
  if (!hole || hole.open < 0.05) return null;
  const dx = hole.x - x,
    dz = hole.z - z;
  const g = 1 - Math.hypot(dx, dz) / hole.reach;
  if (g <= 0) return null;
  const grip = g * g * hole.open;
  const wobble = hole.still ? 0 : Math.sin(hole.clock * 7.3 + id * 2.4);
  return {
    lift: (flying ? hole.y - hole.ground - 4 : hole.y - hole.ground) * grip * (0.6 + 0.04 * wobble),
    pitch: grip * (0.85 + 0.2 * wobble),
    roll: grip * (0.55 + 0.25 * (hole.still ? 0 : Math.cos(hole.clock * 5.9 + id))),
  };
}

const spot: Point = { x: 0, y: 0, z: 0 };
const origin: Point = { x: 0, y: 0, z: 0 };
const CHUNKS = ['falling_slag', 'hull_load', 'falling_slag', 'falling_slag', 'alloy_pallet'];

/** Paving and scrap peel off the ground it passes over. */
export function drawInflow(hole: HoleView, mesh: ModelMesh, ground: Surface): void {
  if (hole.nova >= 0) {
    if (hole.still || hole.nova > 1.1) return;
    for (let i = 0; i < 30; i++) {
      const angle = i * 2.39996,
        speed = 15 + 21 * hash(i),
        u = hole.nova;
      const x = hole.x + Math.cos(angle) * speed * u,
        z = hole.z + Math.sin(angle) * speed * u;
      const y = Math.max(ground(x, z) + 0.2, hole.y + (14 * hash(i + 40) + 3) * u - 21 * u * u);
      mesh(CHUNKS[i % 5], x, y, z, {
        scale: (0.3 + 0.55 * hash(i + 9)) * (1 - smoothstep(0.75, 1.1, u)),
        rx: i + u * 9,
        yaw: angle,
        rz: u * 7,
        castShadow: false,
        emissiveBoost: 1.4,
      });
    }
    return;
  }
  const count = hole.still ? 8 : 44;
  for (let i = 0; i < count; i++) {
    const period = 3.6 + 2.2 * hash(i + 3);
    const run = hole.clock / period + hash(i);
    const cycle = Math.floor(run),
      t = run - cycle;
    // Its place on the ground belongs to where the hole was when it broke loose.
    const born = clamp(hole.progress - (t * period) / hole.event.duration, 0, 1);
    if (born < HOLE_OPEN - 0.02 || born > HOLE_CLOSE) continue;
    const from = vortex(hole.event, born);
    const seed = hash(i * 7.7 + cycle * 3.1),
      angle = TAU * hash(i * 1.9 + cycle * 5.3),
      far = hole.reach * (0.25 + 0.85 * Math.sqrt(seed));
    origin.x = from.x + Math.cos(angle) * far;
    origin.z = from.z + Math.sin(angle) * far;
    origin.y = ground(origin.x, origin.z) + 0.1;
    infall(hole, origin, t, seed, spot);
    const size = (0.22 + 0.62 * hash(i + cycle)) * smoothstep(0, 0.06, t);
    mesh(CHUNKS[i % 5], spot.x, spot.y, spot.z, {
      scale: size * infallScale(t),
      rx: i + t * 9,
      yaw: angle + t * 11,
      rz: seed * 6 - t * 7,
      castShadow: t < 0.4,
      emissiveBoost: 0.3 + 2.2 * smoothstep(0.55, 0.95, t),
    });
  }
}

const ember: Rgb = [1, 0.55, 0.2],
  dust: Rgb = [0.5, 0.36, 0.82],
  pale: Rgb = [0.92, 0.88, 1];
type Rgb = [number, number, number];

/** `scouted`: the player sees the ground there. Dust on walls would give away buildings under the fog. */
export function drawHole(
  raw: FxQuadColorRawFn,
  cam: SubRendererCameraLike | null,
  hole: HoleView,
  scouted: boolean
): void {
  const { x, y, z, reach, event } = hole;
  const seed = part(event.id * 0.618);
  const flow = hole.still ? 0 : hole.clock;
  const warn = clamp(hole.progress / HOLE_OPEN, 0, 1);
  // Dust spirals along whatever stands under the hole. The shader finds those surfaces by their depth.
  const drawn = Math.max(hole.open, 0.4 * warn * (1 - smoothstep(0, 0.5, hole.nova)));
  const wash = reach * 1.45;
  if (scouted && hole.nova < 0) {
    emitFxBillboard(raw, x, hole.ground, z, wash, wash, cam, dust, warn, drawn, INFLOW_MODE, 1, flow, seed);
  }
  if (hole.open > 0.004) {
    // Matter falls in along two bright arms before the disk has filled.
    const card = hole.horizon * CARD_RATIO;
    const tilt: Rgb = [TILT.x, TILT.y, TILT.z];
    emitFxBillboard(raw, x, y, z, card, card, cam, tilt, hole.open, 1, HOLE_MODE, 1, flow, seed);
  }
  if (warn < 1) {
    // Space splits before the hole opens.
    const crack = warn * warn;
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + seed * 6;
      const jag = crack * (1.6 + 3.4 * hash(i + event.id)) * (hole.still ? 1 : 0.8 + 0.2 * Math.sin(flow * 23 + i * 5));
      const ex = Math.cos(a) * jag,
        ey = Math.sin(a) * jag;
      emitFxBeamRibbon(
        raw,
        x,
        y,
        z,
        x + ex * 0.7,
        y + ey,
        z + ex * 0.7,
        0.09 + 0.2 * crack,
        cam,
        i % 2 ? pale : dust,
        0.6,
        0.9 * crack,
        84,
        1
      );
    }
  }
  if (hole.nova >= 0 && hole.nova < 1.15) {
    const age = hole.nova / 1.15;
    const size = 9 + 34 * Math.sqrt(age);
    if (scouted) emitFxBillboard(raw, x, hole.ground, z, 62, 62, cam, pale, age, 1, INFLOW_MODE, 1, -1, seed);
    emitFxBillboard(raw, x, y, z, size, size, cam, ember, 0, hole.still ? 0.5 : 1, NOVA_MODE, 1, age, seed);
  }
}

/** Dust and sparks for the disk, fed into the ordinary particle pool. */
export function feedHole(ctx: RendererContext, hole: HoleView, dt: number): void {
  if (hole.still || dt <= 0 || hole.open < 0.1 || hole.nova >= 0) return;
  const relief = clamp(ctx.perfRelief?.particleScale ?? 1, 0.2, 1);
  const due = 105 * relief * hole.open * dt;
  const count = Math.floor(due) + (ctx._randP() < due % 1 ? 1 : 0);
  for (let i = 0; i < count; i++) {
    const angle = ctx._randRange(0, TAU);
    const far = hole.reach * (0.45 + 0.7 * Math.sqrt(ctx._randP()));
    const x = hole.x + Math.cos(angle) * far,
      z = hole.z + Math.sin(angle) * far;
    const y = ctx.sampleTerrainHeight(x, z) + ctx._randRange(0.1, 0.8);
    const spark = ctx._randP() > 0.56;
    const hot = ctx._randP() > 0.4;
    const [r, g, b] = spark ? (hot ? ember : pale) : dust;
    ctx._emitPooledParticle(
      spark ? 'ember' : 'smoke',
      x,
      y,
      z,
      -Math.sin(angle) * 3,
      ctx._randRange(1.5, 5),
      Math.cos(angle) * 3,
      spark ? ctx._randRange(0.09, 0.2) : ctx._randRange(0.5, 1.1),
      spark ? 0.05 : ctx._randRange(1.1, 1.9),
      ctx._randRange(1.4, 2.6),
      0.6,
      0.2,
      0,
      angle,
      ctx._randRange(-3, 3),
      r,
      g,
      b,
      spark ? 1.6 : 0,
      spark ? 1 : 0.3,
      1
    );
  }
}

/** Screen position and radius of the horizon for the lens, in units of the picture's height.
 * Returns the distance to the hole, or 0 when it is out of the picture. */
export function lensOf(
  hole: HoleView | null,
  camera: { viewProj?: ArrayLike<number>; eye?: ArrayLike<number>; view?: ArrayLike<number> } | null | undefined,
  aspect: number,
  out: Float32Array
): number {
  out.fill(0);
  const m = camera?.viewProj,
    v = camera?.view;
  if (!hole || hole.still || !m || !v || hole.open < 0.02) return 0;
  const w = m[3] * hole.x + m[7] * hole.y + m[11] * hole.z + m[15];
  if (w < 1) return 0;
  const sx = (m[0] * hole.x + m[4] * hole.y + m[8] * hole.z + m[12]) / w,
    sy = (m[1] * hole.x + m[5] * hole.y + m[9] * hole.z + m[13]) / w;
  // One step along the camera's own up axis gives the scale at the hole's distance.
  const up = Math.abs((m[1] * v[1] + m[5] * v[5] + m[9] * v[9]) / w) * 0.5;
  const radius = hole.horizon * up;
  if (Math.abs(sx) > 1 + 12 * radius || Math.abs(sy) > 1 + 12 * radius) return 0;
  out[0] = sx * 0.5 + 0.5;
  out[1] = sy * 0.5 + 0.5;
  out[2] = Math.max(radius, 1e-4);
  out[3] = aspect;
  const eye = camera.eye;
  return eye ? Math.hypot(hole.x - eye[0], hole.y - eye[1], hole.z - eye[2]) : w;
}

const lens = new Float32Array(4);

/** For every pass that reads the scene as the player sees it, bent (shaders/lens.glsl). */
export function bindLens(
  ctx: RendererContext,
  u: Record<string, WebGLUniformLocation | null | undefined>,
  camera: Parameters<typeof lensOf>[1]
): void {
  if (!u.uLens || !u.uLensDepth) return;
  const far = lensOf(holeOf(ctx), camera, ctx.width / Math.max(1, ctx.height), lens);
  ctx.gl.uniform4fv(u.uLens, lens);
  ctx.gl.uniform1f(u.uLensDepth, far / 160);
}
