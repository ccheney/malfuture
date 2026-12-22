/** Read-only combat ribbons and flashes for the shared depth-tested overlay. */
import { getPalette } from '../../assets/palette.js';
import { clamp, lerp, TILE_SIZE } from '../math.js';
import { beginShots, recordShot, teamBlastStyle } from './fxBlastStyle.js';
import { pushAlignedGroundQuad } from './fxPrimitives.js';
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
} as const;

const COPPER: RgbTuple = [1, 0.49, 0.055];
const AMBER: RgbTuple = [1, 0.3, 0.018];
const FLAME: RgbTuple = [1, 0.16, 0.018];
const ACID: RgbTuple = [0.29, 1, 0.055];
const EMP: RgbTuple = [0.16, 0.36, 1];
const CYAN: RgbTuple = [0.04, 0.88, 1];
const PRISM: RgbTuple = [0.86, 0.26, 1];

interface Trail {
  color: RgbTuple;
  mode: number;
  length: number;
  width: number;
  tip: number;
  flare: number;
}

const tracer: Trail = { color: COPPER, mode: COMBAT_FX.tracer, length: 2.35, width: 0.105, tip: 0.25, flare: 0.29 };
const trails: Record<string, Trail> = {
  tracer,
  shell: { color: COPPER, mode: COMBAT_FX.arc, length: 3.7, width: 0.11, tip: 0.3, flare: 0.55 },
  mortar: { color: AMBER, mode: COMBAT_FX.arc, length: 6.9, width: 0.11, tip: 0.42, flare: 0.79 },
  artillery: { color: FLAME, mode: COMBAT_FX.arc, length: 8.8, width: 0.13, tip: 0.49, flare: 0.95 },
  missile: { color: FLAME, mode: COMBAT_FX.exhaust, length: 5.1, width: 0.75, tip: 0.19, flare: 0.51 },
  chem: { color: ACID, mode: COMBAT_FX.acid, length: 3.3, width: 0.42, tip: 0.37, flare: 0.49 },
  flame: { color: FLAME, mode: COMBAT_FX.fire, length: 5.7, width: 0.31, tip: 1.1, flare: 0.54 },
  emp: { color: EMP, mode: COMBAT_FX.current, length: 4.3, width: 0.52, tip: 0.39, flare: 0.63 },
  swarm: { color: AMBER, mode: COMBAT_FX.tracer, length: 1.56, width: 0.2, tip: 0.31, flare: 0.5 },
};

// Build the faction signatures once. A gunship has a short, bright burst, a fighter
// leaves a finer contrail and a battery draws the longest rising arc.
function flightStyle(color: RgbTuple, accent: RgbTuple, mode: number) {
  return {
    color,
    accent,
    mode,
    gunship: { color, mode, length: 3.25, width: 0.27, tip: 0.38, flare: 0.42 },
    sam: { color, mode: COMBAT_FX.arc, length: 11.2, width: 0.18, tip: 0.41, flare: 0.74 },
    interceptor: { color, mode: COMBAT_FX.arc, length: 7.2, width: 0.12, tip: 0.27, flare: 0.53 },
    core: { color: accent, mode, length: 2.65, width: 0.46, tip: 0.24, flare: 0.55 },
  };
}

type FlightStyle = ReturnType<typeof flightStyle>;
const flightStyles: Record<string, FlightStyle> = {
  ironbloom: flightStyle(COPPER, FLAME, COMBAT_FX.exhaust),
  glassbone: flightStyle(CYAN, PRISM, COMBAT_FX.prism),
  chitin: flightStyle(ACID, [0.76, 0.26, 1], COMBAT_FX.acid),
  aurelia: flightStyle([1, 0.81, 0.22], CYAN, COMBAT_FX.current),
  rustborn: flightStyle([1, 0.12, 0.08], AMBER, COMBAT_FX.fire),
};

export function airStyle(scene: Scene, team: number | undefined): FlightStyle {
  const faction = team === undefined ? null : scene?.teams?.[team]?.faction;
  return faction && Object.hasOwn(flightStyles, faction) ? flightStyles[faction] : flightStyles.ironbloom;
}

function flash(
  ctx: RendererContext,
  cam: CameraLike,
  x: number,
  y: number,
  z: number,
  r: number,
  color: RgbTuple,
  opacity: number
): void {
  ctx._pushBillboardQuad(x, y, z, r, r, cam, color, 0, opacity, COMBAT_FX.flash);
}

function warning(ctx: RendererContext, p: Shot, kind: string, weight: number, x: number, z: number): void {
  const progress = clamp(p.progress ?? 0, 0, 1);
  const ease = 1 - Math.pow(1 - progress, 2.2);
  const r = Math.max(kind === 'shell' ? 1.35 : 2.4, p.splash ?? (kind === 'shell' ? 1.5 : 3));
  const y = ctx.sampleTerrainHeight(x, z) + 0.09;
  const outer = r * lerp(1.12, 0.96, ease);
  const inner = r * lerp(0.15, 0.98, ease);
  const opacity = weight * (0.35 + 0.65 * ease);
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
  style: Trail,
  plume?: FlightStyle
): void {
  const sx = p.startX ?? p.prevX ?? x,
    sy = p.startY ?? p.prevY ?? y,
    sz = p.startZ ?? p.prevZ ?? z;
  const dx = sx - x,
    dz = sz - z;
  const flown = Math.hypot(dx, dz);
  if (flown < 0.001) return;
  const length = Math.hypot(sx - (p.tx ?? x), sz - (p.tz ?? z));
  const frac = clamp(flown / Math.max(0.01, length), 0, 1);
  const ty = p.ty ?? y;
  const lift = frac > 0.001 && frac < 0.999 ? (y - lerp(sy, ty, frac)) / Math.sin(frac * Math.PI) : 0;
  const span = Math.min(1, style.length / Math.hypot(flown, y - sy));
  // Share the two edge vertices at each joint. Independent straight ribbons
  // leave visible wedges where the wake bends, especially over the apex.
  const sections = Math.max(2, Math.ceil((span * flown) / 0.79));
  const view = cam.view;
  let hx = x,
    hy = y,
    hz = z,
    oldX = 0,
    oldY = 0,
    oldZ = 0;
  for (let i = 0; i <= sections; i++) {
    const u = i / sections;
    const px = x + dx * span * u,
      pz = z + dz * span * u;
    if (i > 0 && !ctx._isWorldVisible(scene, px, pz)) break;
    const travel = frac * (1 - span * u);
    const py = i === 0 ? y : lerp(sy, ty, travel) + Math.sin(travel * Math.PI) * lift;
    if (plume && i % 2 === 1) {
      const size = (0.28 + u * 0.73) * (p.attackerType === 'sam' ? 1 : 0.73);
      const seed = sx * 0.23 + sz * 0.19 + travel * length;
      ctx._pushBillboardQuad(px, py + u * 0.34, pz, size, size, cam, plume.accent, 0, 0.71 * (1 - u), 40, 0, u, seed);
    }
    const dy = -(ty - sy + Math.cos(travel * Math.PI) * Math.PI * lift) * frac;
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
        style.color[0],
        style.color[1],
        style.color[2],
        0,
        1,
        style.mode,
        0,
        1 - u,
        1 - (i - 1) / sections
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
  x: number,
  y: number,
  z: number,
  style: Trail,
  phase: number
): void {
  let dx = p.x - (p.prevX ?? p.x),
    dy = (p.y ?? y) - (p.prevY ?? y),
    dz = p.z - (p.prevZ ?? p.z);
  if (dx === 0 && dy === 0 && dz === 0) {
    dx = p.vx ?? (p.tx ?? x) - x;
    dy = p.vy ?? (p.ty ?? y) - y;
    dz = p.vz ?? (p.tz ?? z) - z;
  }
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
    style.color,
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
  if (!list?.length) return;
  const reduced = isRenderReducedMotion(this);
  const clock = reduced ? 0 : time;
  for (const p of list) {
    if (!p) continue;
    const kind = p.kind || p.type || 'tracer';
    const base = Object.hasOwn(trails, kind) ? trails[kind] : tracer;
    const arc = base.mode === COMBAT_FX.arc;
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
      warning(this, p, kind, kind === 'shell' ? 0.61 : 0.85, p.tx, p.tz);
    }
    if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ || !this._isWorldVisible(sim, x, z))
      continue;
    recordShot(this, p.tx ?? x, p.tz ?? z, teamBlastStyle(sim, p.team));
    const phase = clock + (((p.startX ?? x) * 0.41 + (p.startZ ?? z) * 0.67) % 6.28);
    const source = p.attackerType;
    let style = base;
    if (source === 'sam' || source === 'interceptor') {
      const air = airStyle(sim, p.team);
      style = air[source];
      const mist = !reduced && (this.perfRelief?.particleScale ?? 1) > 0.5 ? air : undefined;
      drawArc(this, sim, camera, p, x, y, z, style, mist);
      if (!reduced) drawTrail(this, sim, camera, p, x, y, z, air.core, phase);
    } else if (arc) drawArc(this, sim, camera, p, x, y, z, style);
    else {
      if (source === 'gunship') style = airStyle(sim, p.team).gunship;
      drawTrail(this, sim, camera, p, x, y, z, style, phase);
    }
    if (kind === 'chem' || kind === 'flame') {
      const size = kind === 'flame' ? 0.96 : 0.42;
      this._pushBillboardQuad(x, y, z, size, size, camera, style.color, 0, 0.98, 40, 0, 0.18, phase * 0.32);
    }
    if (kind === 'swarm') this._pushBillboardQuad(x, y, z, 0.22, 0.2, camera, style.color, 1.1, 1, COMBAT_FX.drone);
    else if (kind !== 'flame') flash(this, camera, x, y, z, style.flare, style.color, 1);
    if (kind === 'emp' || kind === 'missile' || arc) {
      this._pushBillboardQuad(x, y, z, style.flare * 1.5, style.flare * 1.5, camera, style.color, 0.28, 0.37, 1);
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
  clock: number
): void {
  const first = ctx._isWorldVisible(scene, ax, az),
    last = ctx._isWorldVisible(scene, bx, bz);
  if (!first && !last) return;
  const rail = kind === 'rail';
  const color = rail ? CYAN : PRISM;
  const length = Math.hypot(bx - ax, by - ay, bz - az);
  const width = (rail ? 0.62 : 0.74) * (0.43 + 0.57 * fade);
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
        0,
        Math.sqrt(fade),
        rail ? COMBAT_FX.rail : COMBAT_FX.prism,
        0,
        clock,
        length * (end - start)
      );
    }
    start = -1;
  }
  if (first) flash(ctx, cam, ax, ay, az, 0.95, color, fade);
  if (last) {
    flash(ctx, cam, bx, by, bz, 1.45, color, fade);
    const r = 1.62 - fade * 0.38;
    ctx._pushBillboardQuad(bx, by, bz, r, r, cam, color, 0, fade, COMBAT_FX.impact, 0, 1 - fade, bx + bz);
  }
}

export function drawBeams(this: RendererContext, scene: Scene, cam: CameraLike, time: number): void {
  const list = scene?.beams;
  if (!list?.length) return;
  const clock = isRenderReducedMotion(this) ? 0 : time;
  for (const b of list) {
    if (!b) continue;
    const fade = clamp((b.life ?? 0.25) / Math.max(0.01, b.maxLife ?? 0.25), 0, 1);
    drawBeam(this, scene, cam, b.kind ?? 'prism', b.x0, b.y0, b.z0, b.x1, b.y1, b.z1, fade, clock);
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
  const style =
    shot === 'sam' || shot === 'interceptor' || shot === 'gunship'
      ? airStyle(scene, fx.team)[shot]
      : Object.hasOwn(trails, shot)
        ? trails[shot]
        : tracer;
  const acid = kind === 'chem_splash',
    fire = kind === 'flame_burst';
  const color = acid ? ACID : fire ? FLAME : style.color;
  const reduced = isRenderReducedMotion(ctx);
  const fade = (1 - t) * (reduced ? 0.52 : 1);
  // A flash on the animated mount needs less spread than a free-standing
  // flash. Keep the emission point on the barrel and the burst just ahead.
  const r = launch
    ? style.flare * (tip ? 1 : 1.63)
    : acid || fire
      ? 1.24
      : (fx.size ?? (shot === 'gunship' ? 0.97 : 0.62));
  if (tip) {
    x = tip[0];
    y = tip[1];
    z = tip[2];
  }
  if (launch && fx.yaw !== undefined) {
    const len = r * (1.1 + 0.92 * t);
    const dx = Math.sin(fx.yaw);
    const dz = Math.cos(fx.yaw);
    ctx._pushTaperedBeam(
      x,
      y,
      z,
      x + dx * len,
      y + (shot === 'sam' ? len * 0.66 : shot === 'interceptor' ? len * 0.21 : 0),
      z + dz * len,
      r * 0.39,
      0.015,
      cam,
      color,
      0,
      fade,
      COMBAT_FX.tracer
    );
    if (tip) {
      x += dx * r * 0.45;
      z += dz * r * 0.45;
    }
  }
  if (acid || fire) ctx._pushBillboardQuad(x, y, z, r, r, cam, color, 0, fade * 0.91, 40, 0, t * 0.61 + 0.14, x + z);
  flash(ctx, cam, x, y, z, r, color, fade);
  if (!reduced) {
    const radius = r * (0.91 + t * 0.85);
    ctx._pushBillboardQuad(x, y, z, radius, radius, cam, color, 0, fade, COMBAT_FX.impact, 0, t, x + z);
  }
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
    flash(ctx, cam, x, y, z, radius, style.color, fade * 0.63);
    return;
  }
  const reach = radius * (1 - fade * fade);
  const ring = 0.44 + 1.55 * reach;
  pushAlignedGroundQuad(ctx, x, y, z, ring, ring, style.color, 0, fade * fade, 41, 0, t, seed);
  const cloud = radius * (0.56 + 0.85 * (1 - fade ** 4));
  ctx._pushBillboardQuad(x, y + t * 0.42, z, cloud, cloud, cam, style.accent, 0, fade, 40, 0, t, seed);
  flash(ctx, cam, x, y, z, radius * (0.61 + 1.31 * fade), style.color, fade ** 3);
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
  const phase = isRenderReducedMotion(ctx) ? 0 : t;
  pushAlignedGroundQuad(ctx, x, y, z, r, r, EMP, 0, fade, COMBAT_FX.pulse, 1, phase, 0.13 + 0.86 * (1 - fade ** 2.5));
  flash(ctx, cam, x, y + 0.42, z, 1.65, CYAN, fade);
}
