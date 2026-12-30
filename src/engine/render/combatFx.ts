/** Read-only combat ribbons and flashes for the shared depth-tested overlay. */
import { getPalette } from '../../assets/palette.js';
import { SIM_DT } from '../../game/config.js';
import { clamp, lerp, TILE_SIZE } from '../math.js';
import { BLAST_MODE } from './destruction.js';
import {
  BLAST_STYLES,
  beginShots,
  blastStyle,
  hitBlastStyle,
  recordShot,
  teamBlastStyle,
  type BlastStyle,
} from './fxBlastStyle.js';
import { pushAlignedGroundQuad } from './fxPrimitives.js';
import { forgetPose, sampleVector } from './poseSamples.js';
import { isRenderReducedMotion } from './postProcess.js';
import type {
  BlastEffectLike,
  CameraLike,
  CullBounds,
  RendererContext,
  RenderSimulationLike,
  RgbTuple,
} from './programsAndBuffers.js';

type Scene = RenderSimulationLike | null | undefined;
type Shot = NonNullable<RenderSimulationLike['projectiles']>[number];

export const COMBAT_FX = {
  tracer: 60,
  exhaust: 61,
  flash: 62,
  fire: 63,
  acid: 64,
  current: 65,
  prism: 66,
  rail: 67,
  arc: 68,
  pulse: 69,
  impact: 70,
  drone: 71,
  warning: 72,
  column: 75,
  muzzle: 90,
  rocket: 91,
  bead: 92,
  splat: 93,
} as const;

const COPPER: RgbTuple = [1, 0.49, 0.055];
const ACID: RgbTuple = [0.29, 1, 0.055];
const EMP: RgbTuple = [0.16, 0.36, 1];
const CYAN: RgbTuple = [0.04, 0.88, 1];
const PRISM: RgbTuple = [0.86, 0.26, 1];
const SMOKE: RgbTuple = [0.34, 0.34, 0.41];

interface Trail {
  /** Left out when the shot carries the colour of its faction. */
  color?: RgbTuple;
  mode: number;
  length: number;
  width: number;
  tip: number;
  /** Radius of the bead at the head. */
  bead: number;
  /** Reach of the muzzle flash. */
  flash: number;
}

const tracer: Trail = { mode: COMBAT_FX.tracer, length: 2.9, width: 0.23, tip: 0.23, bead: 0, flash: 1.45 };
const trails: Record<string, Trail> = {
  tracer,
  shell: { mode: COMBAT_FX.arc, length: 4.6, width: 0.08, tip: 0.24, bead: 0.32, flash: 2.5 },
  mortar: { mode: COMBAT_FX.arc, length: 6.9, width: 0.09, tip: 0.28, bead: 0.37, flash: 2.5 },
  artillery: { mode: COMBAT_FX.arc, length: 8.8, width: 0.1, tip: 0.36, bead: 0.47, flash: 3.5 },
  missile: { mode: COMBAT_FX.exhaust, length: 5.4, width: 0.6, tip: 0.44, bead: 0, flash: 1.9 },
  chem: { color: ACID, mode: COMBAT_FX.acid, length: 3.3, width: 0.42, tip: 0.37, bead: 0.36, flash: 1.6 },
  flame: { mode: COMBAT_FX.fire, length: 5.7, width: 0.31, tip: 1.1, bead: 0, flash: 1.5 },
  emp: { color: EMP, mode: COMBAT_FX.current, length: 4.3, width: 0.52, tip: 0.39, bead: 0.46, flash: 1.9 },
  swarm: { mode: COMBAT_FX.tracer, length: 1.56, width: 0.2, tip: 0.31, bead: 0, flash: 0.9 },
};

// Build the faction signatures once. A gunship has a short, bright burst, a fighter
// leaves a finer contrail and a battery draws the longest rising arc.
function flightStyle(style: BlastStyle, mode: number) {
  const { bolt: color, accent } = style;
  return {
    style,
    color,
    accent,
    mode,
    gunship: { color, mode, length: 3.25, width: 0.3, tip: 0.38, bead: 0.34, flash: 1.9 },
    sam: { color, mode: COMBAT_FX.arc, length: 11.2, width: 0.1, tip: 0.3, bead: 0, flash: 2.4 },
    interceptor: { color, mode: COMBAT_FX.arc, length: 7.2, width: 0.09, tip: 0.27, bead: 0, flash: 1.7 },
    core: { color: accent, mode, length: 2.65, width: 0.46, tip: 0.24, bead: 0, flash: 0 },
  };
}

type FlightStyle = ReturnType<typeof flightStyle>;
const AIR_MODES = [COMBAT_FX.tracer, COMBAT_FX.prism, COMBAT_FX.acid, COMBAT_FX.current, COMBAT_FX.fire];
const flightStyles = BLAST_STYLES.map((style, i) => flightStyle(style, AIR_MODES[i]));

export function airStyle(scene: Scene, team: number | undefined): FlightStyle {
  return flightStyles[teamBlastStyle(scene, team)];
}

let tickLead = 0;

/** Name the moment between two ticks that is being drawn, so that short events do not play in 20 Hz steps. */
export function setTickAlpha(alpha: number): void {
  tickLead = (1 - clamp(alpha, 0, 1)) * SIM_DT;
}

/** Age of an event or a beam from 0 to 1. */
export function eventAge(life: number, maxLife: number): number {
  return clamp(1 - (life + tickLead) / Math.max(0.01, maxLife), 0, 1);
}

function star(
  ctx: RendererContext,
  cam: CameraLike,
  x: number,
  y: number,
  z: number,
  r: number,
  color: RgbTuple,
  opacity: number,
  age: number
): void {
  ctx._pushBillboardQuad(x, y, z, r, r, cam, color, 0, opacity, BLAST_MODE.star, 0, age, x * 0.7 + z);
}

interface Heading {
  x: number;
  y: number;
  z: number;
}

/** The missile and its entire wake must turn together. Interpolate directions,
 * not speed, so a short initial segment doesn't snap to the next heading. */
function aim(ctx: RendererContext, scene: RenderSimulationLike, p: Shot, alpha: number): Heading {
  let dx = p.x - (p.prevX ?? p.x);
  let dy = (p.y ?? 0.8) - (p.prevY ?? p.y ?? 0.8);
  let dz = p.z - (p.prevZ ?? p.z);
  if (!dx && !dy && !dz) {
    dx = p.vx ?? (p.tx ?? p.x) - p.x;
    dy = p.vy ?? (p.ty ?? p.y ?? 0.8) - (p.y ?? 0.8);
    dz = p.vz ?? (p.tz ?? p.z) - p.z;
  }
  const len = Math.hypot(dx, dy, dz) || 1;
  return sampleVector(ctx, scene, p, alpha, dx / len, dy / len, dz / len);
}

/** A stubby body with a painted band, so a rocket reads as a rocket in flight. */
function drawRocket(
  ctx: RendererContext,
  cam: CameraLike,
  heading: Heading,
  x: number,
  y: number,
  z: number,
  size: number,
  color: RgbTuple
): void {
  const { x: dx, y: dy, z: dz } = heading;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.001) return;
  const back = (size * 0.72) / len,
    front = (size * 0.28) / len,
    wide = size * 0.2;
  ctx._pushTaperedBeam(
    x - dx * back,
    y - dy * back,
    z - dz * back,
    x + dx * front,
    y + dy * front,
    z + dz * front,
    wide,
    wide,
    cam,
    color,
    0,
    1,
    COMBAT_FX.rocket
  );
}

function warning(ctx: RendererContext, p: Shot, kind: string, progress: number, x: number, z: number): void {
  const ease = 1 - Math.pow(1 - progress, 2.2);
  const r = Math.max(kind === 'shell' ? 1.35 : 2.4, p.splash ?? (kind === 'shell' ? 1.5 : 3));
  const y = ctx.sampleTerrainHeight(x, z) + 0.09;
  const outer = r * lerp(1.12, 0.96, ease);
  const inner = r * lerp(0.15, 0.98, ease);
  const opacity = (kind === 'shell' ? 0.61 : 0.85) * (0.35 + 0.65 * ease);
  pushAlignedGroundQuad(ctx, x, y, z, outer, outer, COPPER, 0, opacity, COMBAT_FX.warning, 1, ease, 0);
  pushAlignedGroundQuad(
    ctx,
    x,
    y + 0.02,
    z,
    inner,
    inner,
    getPalette().fx.attackRed,
    0,
    opacity,
    COMBAT_FX.warning,
    1,
    ease,
    1
  );
}

// Fit the wake through the actual launch, interpolated head and destination.
// Only the decorative ribbon curves. The simulation owns the projectile position.
function drawArc(
  ctx: RendererContext,
  scene: Scene,
  cam: CameraLike,
  p: Shot,
  x: number,
  y: number,
  z: number,
  progress: number,
  style: Trail,
  color: RgbTuple,
  plume?: FlightStyle
): void {
  const sx = p.startX ?? p.prevX ?? x,
    sy = p.startY ?? p.prevY ?? y,
    sz = p.startZ ?? p.prevZ ?? z;
  const dx = sx - x,
    dz = sz - z;
  const flown = Math.hypot(dx, dz);
  if (flown < 0.001) return;
  // Recover the trajectory's arc from a single simulation sample. Measuring
  // the interpolated head against a moving target makes the ribbon jump at
  // every tick and can divide by almost zero when the target turns back.
  const fraction = p.progress ?? 0;
  const lift =
    fraction > 0.001 && fraction < 0.999 && p.ty !== undefined
      ? ((p.y ?? y) - lerp(sy, p.ty, fraction)) / Math.sin(fraction * Math.PI)
      : 0;
  const phase = progress * Math.PI;
  const rise = Math.sin(phase);
  const span = Math.min(1, style.length / Math.hypot(flown, y - sy));
  // Share the two edge vertices at each joint. Independent straight ribbons
  // leave visible wedges where the wake bends, especially over the apex.
  // Grow the last segment instead of spreading all the existing smoke beads
  // onto a new set of positions each time the wake gets longer.
  const spacing = Math.min(0.5, 0.79 / (span * flown));
  const sections = Math.ceil(1 / spacing);
  const view = cam.view;
  let hx = x,
    hy = y,
    hz = z,
    oldX = 0,
    oldY = 0,
    oldZ = 0;
  for (let i = 0; i <= sections; i++) {
    const u = Math.min(1, i * spacing);
    const px = x + dx * span * u,
      pz = z + dz * span * u;
    if (i > 0 && !ctx._isWorldVisible(scene, px, pz)) break;
    const travel = phase * (1 - span * u);
    const py = i === 0 ? y : lerp(y, sy, span * u) + (Math.sin(travel) - (1 - span * u) * rise) * lift;
    if (plume && i % 2 === 1 && i < sections) {
      // Beads of cold smoke that part and shrink behind the rocket.
      const size = (0.62 + u * 0.66) * (p.attackerType === 'sam' ? 1 : 0.73);
      const seed = sx * 0.23 + sz * 0.19 + i;
      const age = 0.22 + u * 0.72;
      ctx._pushBillboardQuad(
        px,
        py + u * 0.34,
        pz,
        size,
        size,
        cam,
        SMOKE,
        plume.style.shape * 64,
        clamp((span * flown - i * 0.79) / 0.79, 0, 1),
        BLAST_MODE.puff,
        0,
        age,
        seed
      );
    }
    const dy = sy - y + (rise - Math.cos(travel) * phase) * lift;
    let ex = dy * view[10] - dz * view[6];
    let ey = dz * view[2] - dx * view[10];
    let ez = dx * view[6] - dy * view[2];
    const norm = Math.hypot(ex, ey, ez);
    if (norm < 0.001) {
      ex = view[0];
      ey = view[4];
      ez = view[8];
    }
    const sign = oldX * ex + oldY * ey + oldZ * ez < 0 ? -1 : 1;
    const magnitude = (sign * lerp(style.tip, style.width, u)) / (norm < 0.001 ? 1 : norm);
    ex *= magnitude;
    ey *= magnitude;
    ez *= magnitude;
    if (i > 0)
      ctx._pushFxQuadRaw(
        px - ex,
        py - ey,
        pz - ez,
        px + ex,
        py + ey,
        pz + ez,
        hx + oldX,
        hy + oldY,
        hz + oldZ,
        hx - oldX,
        hy - oldY,
        hz - oldZ,
        color[0],
        color[1],
        color[2],
        0,
        1,
        style.mode,
        0,
        1 - u,
        1 - (i - 1) * spacing
      );
    hx = px;
    hy = py;
    hz = pz;
    oldX = ex;
    oldY = ey;
    oldZ = ez;
  }
}

function drawTrail(
  ctx: RendererContext,
  scene: Scene,
  cam: CameraLike,
  p: Shot,
  heading: Heading,
  x: number,
  y: number,
  z: number,
  style: Trail,
  color: RgbTuple,
  phase: number
): void {
  const { x: dx, y: dy, z: dz } = heading;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.001) return;
  const flown =
    p.startX === undefined ? style.length : Math.hypot(x - p.startX, y - (p.startY ?? y), z - (p.startZ ?? z));
  const distance = Math.min(flown, style.length);
  if (!Number.isFinite(distance) || distance < 0.01) return;
  let reach = 0;
  const steps = Math.ceil(distance);
  for (let i = 1; i <= steps; i++) {
    const d = Math.min(distance, i);
    if (!ctx._isWorldVisible(scene, x - (dx * d) / len, z - (dz * d) / len)) {
      break;
    }
    reach = d;
  }
  if (!reach) return;
  const tail = reach / len;
  ctx._pushTaperedBeam(
    x - dx * tail,
    y - dy * tail,
    z - dz * tail,
    x,
    y,
    z,
    style.width,
    style.tip,
    cam,
    color,
    0,
    1,
    style.mode,
    0,
    phase
  );
}

export function drawProjectiles(
  this: RendererContext,
  sim: Scene,
  camera: CameraLike,
  time: number,
  alpha: number,
  bounds: CullBounds
): void {
  beginShots(this);
  const list = sim?.projectiles;
  if (!sim || !list?.length) return;
  const reduced = isRenderReducedMotion(this);
  const clock = reduced ? 0 : time;
  for (const p of list) {
    if (!p) continue;
    const kind = p.kind || p.type || 'tracer';
    const base = Object.hasOwn(trails, kind) ? trails[kind] : tracer;
    const arc = base.mode === COMBAT_FX.arc;
    const progress = clamp((p.progress ?? 0) - (p.duration ? ((1 - alpha) * SIM_DT) / p.duration : 0), 0, 1);
    const x = lerp(p.prevX ?? p.x, p.x, alpha),
      y = lerp(p.prevY ?? p.y ?? 0.8, p.y ?? 0.8, alpha),
      z = lerp(p.prevZ ?? p.z, p.z, alpha);
    // A visible landing zone keeps its warning even when the shot is outside vision.
    if (
      arc &&
      p.tx !== undefined &&
      p.tz !== undefined &&
      (kind !== 'shell' || (p.duration ?? 0.4) >= 0.28) &&
      p.tx >= bounds.minX &&
      p.tx <= bounds.maxX &&
      p.tz >= bounds.minZ &&
      p.tz <= bounds.maxZ &&
      this._isWorldVisible(sim, p.tx, p.tz)
    ) {
      const landing = sampleVector(this, sim, p, alpha, p.tx, 0, p.tz);
      if (this._isWorldVisible(sim, landing.x, landing.z)) warning(this, p, kind, progress, landing.x, landing.z);
    } else if (arc) {
      forgetPose(this, p);
    }
    if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ || !this._isWorldVisible(sim, x, z)) {
      if (!arc) forgetPose(this, p);
      continue;
    }
    const faction = teamBlastStyle(sim, p.team);
    const look = blastStyle(faction);
    recordShot(this, p.tx ?? x, p.tz ?? z, faction);
    const phase = clock + (((p.startX ?? x) * 0.41 + (p.startZ ?? z) * 0.67) % 6.28);
    const source = p.attackerType;
    let style = base;
    if (source === 'sam' || source === 'interceptor') {
      const air = airStyle(sim, p.team);
      style = air[source];
      const mist = !reduced && (this.perfRelief?.particleScale ?? 1) > 0.5 ? air : undefined;
      const heading = aim(this, sim, p, alpha);
      drawArc(this, sim, camera, p, x, y, z, progress, style, air.color, mist);
      if (!reduced) drawTrail(this, sim, camera, p, heading, x, y, z, air.core, air.accent, phase);
      drawRocket(this, camera, heading, x, y, z, source === 'sam' ? 2.3 : 1.7, air.color);
      this._pushBillboardQuad(x, y, z, 0.8, 0.8, camera, air.color, 0, 0.35, 1);
      continue;
    }
    if (source === 'gunship') style = airStyle(sim, p.team).gunship;
    const color = style.color ?? (kind === 'flame' ? look.flame : look.bolt);
    // The bead lies under its own tail, so that the two share one outline.
    if (style.bead) {
      const r = style.bead;
      const cut = kind === 'chem' ? 2 : kind === 'emp' ? 1 : look.shape;
      this._pushBillboardQuad(x, y, z, r, r, camera, color, 0, 1, COMBAT_FX.bead, 0, phase, cut);
    } else if (kind !== 'flame' && kind !== 'swarm') {
      const glow = kind === 'missile' ? 0.8 : 0.5;
      this._pushBillboardQuad(x, y, z, glow, glow, camera, color, 0, 0.35, 1);
    }
    if (arc && source !== 'gunship') drawArc(this, sim, camera, p, x, y, z, progress, style, color);
    else {
      const heading = aim(this, sim, p, alpha);
      drawTrail(this, sim, camera, p, heading, x, y, z, style, color, phase);
      if (kind === 'missile' && source !== 'gunship') drawRocket(this, camera, heading, x, y, z, 1.45, color);
    }
    if (kind === 'flame') {
      const ball = look.shape * 64;
      this._pushBillboardQuad(x, y, z, 0.96, 0.96, camera, color, ball, 1, BLAST_MODE.billow, 0, 0.18, phase * 0.32);
    } else if (kind === 'swarm') {
      this._pushBillboardQuad(x, y, z, 0.22, 0.2, camera, color, 1.1, 1, COMBAT_FX.drone);
    }
  }
}

// Clip the beam to contiguous visible runs. Only add a terminal spark at a
// visible endpoint, and never place one where the beam enters fog.
export function drawBeam(
  ctx: RendererContext,
  scene: Scene,
  cam: CameraLike,
  kind: string,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  fade: number,
  clock: number,
  tint?: RgbTuple
): void {
  const first = ctx._isWorldVisible(scene, ax, az),
    last = ctx._isWorldVisible(scene, bx, bz);
  if (!first && !last) return;
  const rail = kind === 'rail';
  const color = tint ?? (rail ? CYAN : PRISM);
  const length = Math.hypot(bx - ax, by - ay, bz - az);
  const width = rail ? 0.72 : 0.8;
  const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (TILE_SIZE * 0.5)));
  let start = first ? 0 : -1;
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    const visible = i === steps ? last : ctx._isWorldVisible(scene, lerp(ax, bx, f), lerp(az, bz, f));
    if (visible && start < 0) start = f;
    if (start < 0 || (visible && i < steps)) continue;
    const end = visible ? f : (i - 1) / steps;
    if (end > start) {
      ctx._pushTaperedBeam(
        lerp(ax, bx, start),
        lerp(ay, by, start),
        lerp(az, bz, start),
        lerp(ax, bx, end),
        lerp(ay, by, end),
        lerp(az, bz, end),
        width,
        width,
        cam,
        color,
        1 - fade,
        1,
        rail ? COMBAT_FX.rail : COMBAT_FX.prism,
        0,
        clock,
        length * (end - start)
      );
    }
    start = -1;
  }
  if (first) star(ctx, cam, ax, ay, az, 0.9, color, 1, 1 - fade);
  if (last) star(ctx, cam, bx, by, bz, 1.5, color, 1, 1 - fade);
}

export function drawBeams(this: RendererContext, scene: Scene, cam: CameraLike, time: number): void {
  const list = scene?.beams;
  if (!list?.length) return;
  const clock = isRenderReducedMotion(this) ? 0 : time;
  for (const b of list) {
    if (!b) continue;
    const fade = 1 - eventAge(b.life ?? 0.25, b.maxLife ?? 0.25);
    const kind = b.kind ?? 'prism';
    const team = (b as { team?: number }).team;
    const tint = kind === 'rail' && team !== undefined ? blastStyle(teamBlastStyle(scene, team)).bolt : undefined;
    drawBeam(this, scene, cam, kind, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1, fade, clock, tint);
  }
}

export function drawCombatFlash(
  ctx: RendererContext,
  cam: CameraLike,
  fx: BlastEffectLike,
  x: number,
  y: number,
  z: number,
  t: number,
  tip?: Float32Array,
  scene?: Scene
): void {
  const kind = fx.kind || fx.type;
  const launch = kind === 'muzzle';
  const shot = fx.projectile ?? 'tracer';
  // Beam endpoints, the carrier deck and the expanding pulse have their own light.
  if (launch && (shot === 'prism' || shot === 'rail' || shot === 'emp_pulse' || shot === 'swarm')) return;
  const reduced = isRenderReducedMotion(ctx);
  const opacity = reduced ? 0.6 : 1;
  const age = reduced ? 0.35 : t;
  if (kind === 'chem_splash') {
    ctx._pushBillboardQuad(x, y, z, 1.5, 1.5, cam, ACID, 0, opacity, COMBAT_FX.splat, 0, t, x + z);
    return;
  }
  if (!launch) {
    const hit = blastStyle(hitBlastStyle(fx));
    if (kind === 'flame_burst') {
      const ball = hit.shape * 64 + 0.9;
      const burn = t * 0.75 + 0.1;
      ctx._pushBillboardQuad(x, y, z, 1.1, 1.1, cam, hit.flame, ball, opacity, BLAST_MODE.billow, 0, burn, x + z);
    } else star(ctx, cam, x, y, z, (fx.size ?? (shot === 'gunship' ? 0.97 : 0.62)) * 1.25, hit.bolt, opacity, age);
    return;
  }
  const look = blastStyle(teamBlastStyle(scene, fx.team));
  const style =
    shot === 'sam' || shot === 'interceptor' || shot === 'gunship'
      ? airStyle(scene, fx.team)[shot]
      : Object.hasOwn(trails, shot)
        ? trails[shot]
        : tracer;
  const color = style.color ?? look.bolt;
  if (tip) {
    x = tip[0];
    y = tip[1];
    z = tip[2];
  }
  if (fx.yaw === undefined) {
    star(ctx, cam, x, y, z, style.flash * 0.5, color, opacity, age);
    return;
  }
  const len = style.flash;
  const wide = len * 0.48;
  ctx._pushTaperedBeam(
    x,
    y,
    z,
    x + Math.sin(fx.yaw) * len,
    y +
      len *
        (shot === 'sam' ? 0.66 : shot === 'interceptor' ? 0.21 : shot === 'artillery' || shot === 'mortar' ? 0.35 : 0),
    z + Math.cos(fx.yaw) * len,
    wide,
    wide,
    cam,
    color,
    0,
    opacity,
    COMBAT_FX.muzzle,
    0,
    age,
    shot === 'chem' ? 2 : shot === 'emp' ? 1 : look.shape
  );
}

/** A pressure wave at flight altitude, followed by a ring of falling, hot splinters.
 * Sample the fragments analytically so a paused game never advances the burst. */
export function drawAirburst(
  ctx: RendererContext,
  scene: Scene,
  cam: CameraLike,
  fx: BlastEffectLike,
  t: number
): void {
  const { x = 0, y = 0, z = 0 } = fx;
  const style = airStyle(scene, fx.team);
  const seed = x * 0.91 + z * 0.37;
  const radius = 0.82 + (fx.radius ?? 1) * 0.55;
  const fade = 1 - t;
  if (isRenderReducedMotion(ctx)) {
    star(ctx, cam, x, y, z, radius, style.color, 0.63, 0.35 + 0.65 * t);
    return;
  }
  const reach = radius * (1 - fade * fade);
  const ring = 0.44 + 1.55 * reach;
  pushAlignedGroundQuad(ctx, x, y, z, ring, ring, style.color, 0, fade * fade, 41, 0, t, seed);
  const cloud = radius * (0.56 + 0.85 * (1 - fade ** 4));
  const ball = style.style.shape * 64 + cloud * 0.8;
  ctx._pushBillboardQuad(
    x,
    y + t * 0.42,
    z,
    cloud,
    cloud,
    cam,
    style.style.flame,
    ball,
    1,
    BLAST_MODE.billow,
    0,
    0.03 + t * 0.97,
    seed
  );
  if (t < 0.4) star(ctx, cam, x, y, z, radius * 2.1, style.color, 1, t / 0.4);
  const count = (ctx.perfRelief?.particleScale ?? 1) > 0.5 ? 9 : 4;
  for (let i = 0; i < count; i++) {
    const angle = seed + i * 2.4;
    const dx = Math.sin(angle) * reach;
    const dz = Math.cos(angle) * reach;
    const rise = Math.sin(i * 4.6 + seed) * 1.12 + 0.44;
    const dy = rise * reach - t * t * 1.48;
    const d = 1.04 + (i % 3) * 0.35;
    const ax = x + dx * d,
      az = z + dz * d;
    if (!ctx._isWorldVisible(scene, ax, az)) continue;
    const tail = d - (0.74 * fade + 0.15);
    const bx = x + dx * tail,
      bz = z + dz * tail;
    if (!ctx._isWorldVisible(scene, bx, bz)) continue;
    ctx._pushTaperedBeam(
      bx,
      y + dy * tail,
      bz,
      ax,
      y + dy * d,
      az,
      0.046,
      0.14 * fade,
      cam,
      i % 2 ? style.accent : style.color,
      0.14,
      fade,
      i % 3 ? 42 : style.mode,
      0,
      t,
      seed
    );
  }
}

export function drawEmpPulse(
  ctx: RendererContext,
  cam: CameraLike,
  x: number,
  y: number,
  z: number,
  r: number,
  t: number
): void {
  const fade = 1 - t;
  const still = isRenderReducedMotion(ctx);
  const phase = still ? 0 : t;
  pushAlignedGroundQuad(ctx, x, y, z, r, r, EMP, 0, fade, COMBAT_FX.pulse, 1, phase, 0.13 + 0.86 * (1 - fade ** 2.5));
  if (t < 0.35 && !still) star(ctx, cam, x, y + 0.42, z, 2.6, CYAN, 1, t / 0.35);
}

/** A short circuit: a hard star, then arcs that crawl outward and break up. */
export function drawEmpZap(
  ctx: RendererContext,
  cam: CameraLike,
  x: number,
  y: number,
  z: number,
  r: number,
  t: number
): void {
  const still = isRenderReducedMotion(ctx);
  const reach = r * 1.5;
  ctx._pushBillboardQuad(
    x,
    y,
    z,
    reach,
    reach,
    cam,
    EMP,
    0,
    1 - t * t,
    COMBAT_FX.pulse,
    0,
    still ? 0 : t,
    0.3 + 0.5 * Math.sqrt(t)
  );
  if (t < 0.5) star(ctx, cam, x, y, z, r * 1.35, CYAN, still ? 0.6 : 1, t * 2);
}

const STRIKE_BAND: RgbTuple = [0.05, 0.95, 0.62];
const STRIKE_GLOW: RgbTuple = [0.03, 0.62, 0.5];

/** The lance from orbit. The blast at its foot belongs to the particle pool, so this adds only the column and the reach. */
export function drawCatalystStrike(
  ctx: RendererContext,
  cam: CameraLike,
  x: number,
  y: number,
  z: number,
  radius: number,
  t: number
): void {
  const still = isRenderReducedMotion(ctx);
  const fade = 1 - t;
  const top = 42;
  ctx._pushVerticalColumn(x, y, z, top, 3.6 * fade, cam, STRIKE_GLOW, 0, (still ? 0.3 : 0.5) * fade);
  ctx._pushTaperedBeam(
    x,
    y + top,
    z,
    x,
    y - 0.4,
    z,
    3.4,
    3.4,
    cam,
    STRIKE_BAND,
    still ? 0.3 : t,
    still ? fade : 1,
    COMBAT_FX.rail,
    0,
    still ? 0 : t * 3,
    15
  );
  const reach = radius * (1 + 0.04 * fade);
  pushAlignedGroundQuad(ctx, x, y + 0.15, z, reach, reach, STRIKE_BAND, 1, Math.min(1, fade * 1.15) * 0.88, 3, 1);
}
