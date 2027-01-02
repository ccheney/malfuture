import type { WarVisual, WarVisualKind } from '../../game/campaign/deadWeight/visuals.js';
import { clamp, TILE_SIZE, WORLD_SIZE } from '../math.js';
import { visibleBridgeSurface } from './bridgeSurface.js';
import { isRenderReducedMotion } from './postProcess.js';
import type { CameraLike, CullBounds, RenderSimulationLike, RendererContext, RgbTuple } from './programsAndBuffers.js';

const hues: Record<WarVisualKind, RgbTuple> = {
  shell: [1, 0.52, 0.08],
  laser: [1, 0.19, 0.08],
  rail: [0.23, 0.89, 1],
  load: [1, 0.72, 0.22],
  burrow: [0.714, 1, 0.13],
  strike: [1, 0.34, 0.06],
  shield: [0.17, 0.82, 1],
  tow: [1, 0.78, 0.34],
  blast: [1, 0.26, 0.034],
  warning: [1, 0.54, 0.07],
  core: [0.48, 0.82, 1],
  jam: [0.87, 0.34, 1],
  heat: [1, 0.42, 0.15],
  flood: [0.14, 0.88, 0.87],
};
const white: RgbTuple = [0.98, 0.949, 0.804],
  iron: RgbTuple = [0.23, 0.32, 0.41],
  amber: RgbTuple = [1, 0.72, 0.179];
const tau = 2 * Math.PI;

const cached = new WeakMap<object, { text: string; items: readonly WarVisual[] }>();
const coordinate = (n: unknown): n is number => typeof n === 'number' && n >= 0 && n < WORLD_SIZE;

function valid(item: unknown): item is WarVisual {
  if (typeof item !== 'object' || !item) return false;
  const v = item as Partial<WarVisual>;
  return (
    typeof v.kind === 'string' &&
    Object.hasOwn(hues, v.kind) &&
    coordinate(v.x) &&
    coordinate(v.z) &&
    ((v.tx === undefined && v.tz === undefined) || (coordinate(v.tx) && coordinate(v.tz))) &&
    (v.radius === undefined || (Number.isFinite(v.radius) && v.radius > 0)) &&
    (v.progress === undefined || Number.isFinite(v.progress)) &&
    (v.active === undefined || typeof v.active === 'boolean')
  );
}

function read(ctx: RendererContext, text: string): readonly WarVisual[] {
  const entry = cached.get(ctx);
  if (entry?.text === text) return entry.items;
  let items: WarVisual[] = [];
  try {
    const data: unknown = JSON.parse(text);
    if (Array.isArray(data)) items = data.slice(0, 64).filter(valid);
  } catch {
    // A malformed marker in a save must not stop the field from rendering.
  }
  cached.set(ctx, { text, items });
  return items;
}

interface Paint {
  time: number;
  visible: (x: number, z: number) => boolean;
  surface: (x: number, z: number) => number;
  stroke: (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    width: number,
    color: RgbTuple,
    opacity: number,
    ay?: number,
    by?: number
  ) => void;
  beam: (
    x: number,
    y: number,
    z: number,
    tx: number,
    ty: number,
    tz: number,
    width: number,
    color: RgbTuple,
    opacity: number
  ) => void;
}

/** Make the danger radius literal. The outside never moves. A second
 * circumference fills clockwise as the salvo or breach draws near. */
function mark(p: Paint, v: WarVisual, x: number, z: number, r: number, progress: number) {
  const col = hues[v.kind];
  const pieces = clamp(8 * Math.ceil(r * 1.08), 32, 192);
  const step = tau / pieces;
  const active = v.active === true;
  const radius = r * (active ? 0.81 : 1.34 - 0.49 * progress);
  const flash = 0.85 + 0.15 * Math.cos(p.time * (2.8 + progress * 1.3));
  for (let i = 0; i < pieces; i++) {
    const a = i * step - Math.PI / 2,
      b = a + step;
    const c = Math.cos(a),
      d = Math.sin(a),
      nextC = Math.cos(b),
      nextD = Math.sin(b);
    const filled = active || i < pieces * progress;
    if (filled || i % 4 < 2)
      p.stroke(x + c * r, z + d * r, x + nextC * r, z + nextD * r, filled ? 0.144 : 0.075, col, filled ? 0.92 : 0.53);
    if (filled && v.kind !== 'tow' && i % 4 < 3) {
      p.stroke(x + c * radius, z + d * radius, x + nextC * radius, z + nextD * radius, 0.068, white, 0.62 * flash);
    }
    if (i % (pieces / 8) !== 0) continue;
    const inset = Math.min(r * 0.46, 0.82 + progress * 0.46);
    const tip = r - inset;
    if (v.kind === 'burrow' || v.kind === 'heat') {
      const an = a + 0.19;
      const k = active ? 2.67 : 0.61 + progress;
      p.stroke(x + c * r, z + d * r, x + Math.cos(an) * tip, z + Math.sin(an) * tip, 0.132, col, 0.89);
      p.stroke(
        x + Math.cos(an) * tip,
        z + Math.sin(an) * tip,
        x + c * (tip - 0.42),
        z + d * (tip - 0.42),
        0.091,
        white,
        0.84
      );
      if (filled && p.visible(x + c * r, z + d * r)) {
        const y = p.surface(x + c * r, z + d * r);
        p.beam(x + c * r, y, z + d * r, x + c * r, y + k * flash, z + d * r, 0.139, col, 0.87);
      }
    } else if (v.kind === 'shield' || v.kind === 'jam' || v.kind === 'flood') {
      const phase = 0.54 + 0.45 * Math.sin(p.time * 1.98 + a);
      const halfR = r * (0.41 + 0.247 * phase);
      p.stroke(
        x + c * halfR,
        z + d * halfR,
        x + Math.cos(a + 0.49) * halfR,
        z + Math.sin(a + 0.49) * halfR,
        0.114,
        col,
        0.46 + 0.43 * phase
      );
    } else {
      p.stroke(
        x + c * (r + 0.294),
        z + d * (r + 0.294),
        x + c * tip,
        z + d * tip,
        0.121,
        i % (pieces / 4) === 0 ? white : col,
        flash
      );
    }
  }
  if (v.kind === 'load' || v.kind === 'strike' || v.kind === 'core' || v.kind === 'blast') {
    const y = p.surface(x, z);
    const height = active ? 17 : 3 + 5.73 * progress;
    const w = (active ? 0.473 : 0.068) + 0.152 * progress;
    p.beam(x, y, z, x, y + height, z, w * 2.4, col, 0.19 * flash);
    p.beam(x, y, z, x, y + height, z, w, col, 0.84);
    if (active) p.beam(x, y, z, x, y + height, z, w * 0.34, white, 0.93);
  }
}

// A ballistic arc with a hot core and a fading plume. Compute the points
// in world space so the shell keeps its altitude as the camera turns. Each
// short segment passes the same sight and terrain checks as other gunfire.
function shell(p: Paint, v: WarVisual, x: number, z: number, t: number) {
  const dx = x - v.x,
    dz = z - v.z;
  const length = Math.hypot(dx, dz);
  const start = p.surface(v.x, v.z) + 2.6,
    end = p.surface(x, z) + 0.5;
  const rise = clamp(length * 0.16, 4, 23);
  const altitude = (u: number) => start + (end - start) * u + 4 * rise * u * (1 - u);
  const step = Math.min(0.036, 1.1 / Math.max(1, length));
  for (let i = 0; i < 19; i++) {
    const a = t - i * step,
      b = Math.max(0, a - step);
    if (a <= 0) break;
    const ax = v.x + a * dx,
      az = v.z + a * dz,
      bx = v.x + b * dx,
      bz = v.z + b * dz;
    const fade = 1 - i / 19;
    p.beam(ax, altitude(a), az, bx, altitude(b), bz, 0.28 + 0.48 * fade, hues.shell, 0.52 * fade);
    p.beam(ax, altitude(a), az, bx, altitude(b), bz, 0.25 * fade, i < 3 ? white : amber, fade);
  }
}

function route(p: Paint, v: WarVisual, tx: number, tz: number, progress: number) {
  const { kind, x, z } = v;
  const col = hues[kind];
  const dx = tx - x,
    dz = tz - z,
    len = Math.hypot(dx, dz);
  if (len < 0.1) return;
  const segments = Math.max(1, Math.ceil(len / (TILE_SIZE * 0.56)));
  const nx = -dz / len,
    nz = dx / len;
  const track = kind === 'rail';
  const burden = track && v.active && p.visible(x + dx * progress, z + dz * progress);
  const top = track ? 0 : p.surface(x, z) + (kind === 'laser' ? 2.17 : 0.81);
  const bottom = track ? 0 : p.surface(tx, tz) + (kind === 'laser' ? 0.23 : 0.81);
  const bow = kind === 'tow' ? (1 - progress) * 0.486 : 0;
  const sag = (u: number) => (burden ? 0.493 - 0.418 * Math.exp(-Math.pow(((u - progress) * len) / 2.53, 2)) : 0.493);
  for (let i = 0; i < segments; i++) {
    const a = i / segments,
      b = (i + 1) / segments;
    const ax = x + a * dx,
      az = z + a * dz,
      bx = x + b * dx,
      bz = z + b * dz;
    if (track) {
      // The chassis over the loaded axle almost touches the cross ties.
      const ay = sag(a),
        by = sag(b);
      for (const d of [-0.718, 0.718]) {
        p.stroke(ax + d * nx, az + d * nz, bx + d * nx, bz + d * nz, 0.139, iron, 0.93, ay, by);
        p.stroke(
          ax + d * nx,
          az + d * nz,
          bx + d * nx,
          bz + d * nz,
          0.057,
          ay < 0.29 ? amber : col,
          0.78,
          ay + 0.069,
          by + 0.069
        );
      }
      if (i % 2 === 0) p.stroke(ax - nx, az - nz, ax + nx, az + nz, 0.159, iron, 0.91);
      continue;
    }
    if (!v.active && kind !== 'tow' && i % 4 === 3) continue;
    const ay = top + (bottom - top) * a - bow * Math.sin(Math.PI * a);
    const by = top + (bottom - top) * b - bow * Math.sin(Math.PI * b);
    const on = v.active || Math.abs(progress - a) < Math.min(0.13, 2.27 / len);
    const width = on ? 0.134 : 0.062;
    p.beam(ax, ay, az, bx, by, bz, width * 2.43, col, on ? 0.35 : 0.21);
    p.beam(ax, ay, az, bx, by, bz, width, on ? white : col, 0.945);
  }
}

export function drawWarVisuals(
  ctx: RendererContext,
  sim: RenderSimulationLike | null | undefined,
  camera: CameraLike,
  bounds: CullBounds
): void {
  const text = sim?.campaignRuntime?.getFlag?.('dw:visuals');
  if (!sim || typeof text !== 'string' || !text || text.length > 32768) return;
  const items = read(ctx, text);
  if (!items.length) return;
  const bridge = visibleBridgeSurface(sim, ctx.ignoreFog);
  const surface = (x: number, z: number) => {
    const h = ctx.sampleTerrainHeight(x, z);
    return (bridge?.(x, z, h, true) ?? h) + 0.129;
  };
  const visible = (x: number, z: number) => coordinate(x) && coordinate(z) && ctx._isWorldVisible(sim, x, z);
  const clear = (x: number, z: number, tx: number, tz: number) => {
    if (
      Math.max(x, tx) < bounds.minX - 1 ||
      Math.min(x, tx) > bounds.maxX + 1 ||
      Math.max(z, tz) < bounds.minZ - 1 ||
      Math.min(z, tz) > bounds.maxZ + 1
    )
      return false;
    if (!visible(x, z) || !visible(tx, tz)) return false;
    const n = Math.max(2, Math.ceil(Math.hypot(tx - x, tz - z) / (TILE_SIZE * 0.4)));
    for (let i = 1; i < n; i++) if (!visible(x + ((tx - x) * i) / n, z + ((tz - z) * i) / n)) return false;
    return true;
  };
  const paint: Paint = {
    time: isRenderReducedMotion(ctx) ? 0 : (sim.time ?? 0),
    visible,
    surface,
    stroke(ax, az, bx, bz, width, color, opacity, ay = 0, by = 0) {
      if (clear(ax, az, bx, bz))
        ctx._pushGroundLine(ax, surface(ax, az) + ay, az, bx, surface(bx, bz) + by, bz, width, color, 1.14, opacity);
    },
    beam(x, y, z, tx, ty, tz, width, color, opacity) {
      if (clear(x, z, tx, tz)) ctx._pushTaperedBeam(x, y, z, tx, ty, tz, width, width, camera, color, 1.51, opacity, 0);
    },
  };
  for (const item of items) {
    const x = item.tx ?? item.x,
      z = item.tz ?? item.z;
    const r = clamp(item.radius ?? 3, 0.94, 36);
    if (
      Math.max(x, item.x) + r < bounds.minX ||
      Math.min(x, item.x) - r > bounds.maxX ||
      Math.max(z, item.z) + r < bounds.minZ ||
      Math.min(z, item.z) - r > bounds.maxZ
    )
      continue;
    const progress = clamp(item.progress ?? 0, 0, 1);
    if (item.kind === 'rail' && item.tx !== undefined) {
      // The static track can be seen through the current strip of vision
      // even when neither station is in sight. Never bend it for a hidden car.
      route(paint, item, x, z, progress);
      continue;
    }
    const destination = visible(x, z);
    // Being in danger must not disclose the position of an unseen gun.
    // Issue a local warning when the victim is visible but the shooter isn't.
    if (item.tx !== undefined && destination && visible(item.x, item.z)) {
      if (item.kind === 'shell') shell(paint, item, x, z, progress);
      else {
        route(paint, item, x, z, progress);
        // Timed enemy bombardments keep their warning line until the round arrives.
        if (item.kind === 'strike' && progress > 0.74) shell(paint, item, x, z, (progress - 0.74) / 0.26);
      }
    }
    if (destination && (item.radius !== undefined || !(item.kind === 'tow' || item.kind === 'rail')))
      mark(paint, item, x, z, r, progress);
  }
}
