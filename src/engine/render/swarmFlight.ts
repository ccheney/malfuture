import { clamp, lerp } from '../math.js';
import { SIM_DT } from '../../game/config.js';
import { forgetPose, sampleVector } from './poseSamples.js';
import { renderTime } from './motion.js';
import { isRenderReducedMotion } from './postProcess.js';
import type {
  RgbTuple,
  CameraLike,
  CullBounds,
  RenderSimulationLike,
  RendererContext,
  RenderEntityData,
} from './programsAndBuffers.js';
import { COMBAT_FX } from './combatFx.js';

type Scene = RenderSimulationLike | null | undefined;
type SortieScene = Pick<RenderSimulationLike, 'units' | 'buildings'>;
type Sortie = NonNullable<RenderSimulationLike['activeSwarms']>[number];
const HULLS = ['swarmDart', 'swarmKite', 'swarmManta'] as const;
// Hull and exhaust scale together. Flight paths and roster sizes are independent.
const DRONE_SCALE = 0.5;
const TAU = 2 * Math.PI;
const smooth = (v: number) => v * v * (3 - 2 * v);

interface Flyer extends RenderEntityData {
  type: (typeof HULLS)[number];
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  scale: number;
  tailX: number;
  tailY: number;
  tailZ: number;
  orbiting: boolean;
  tx: number;
  ty: number;
  tz: number;
  vx: number;
  vy: number;
  vz: number;
  returning: boolean;
  active: boolean;
}
interface FlightFrame {
  pool: Flyer[];
  count: number;
}
const flights = new WeakMap<RendererContext, FlightFrame>();

interface FlightPath {
  baseX: number;
  baseY: number;
  baseZ: number;
  x: number;
  y: number;
  z: number;
  sideX: number;
  sideZ: number;
  clock: number;
  progressRate: number;
  progress: number;
  phase: string;
  reduced: boolean;
}
interface Point {
  x: number;
  y: number;
  z: number;
}
const past: Point = { x: 0, y: 0, z: 0 };

// Keep each slot on the same tilted plane and angular track for its entire
// sortie. Alternating seats on opposite sides keeps the formation balanced
// when the simulation removes casualties from the end of the roster.
function samplePath(out: Point, path: FlightPath, index: number, count: number, seed: number, offset: number): number {
  const group = index % 3;
  const n = Math.ceil((count - group) / 3);
  const row = Math.floor(index / 3);
  const seat = (row >> 1) + (row % 2) * Math.ceil(n / 2);
  const lane = ((seat + 0.5) / n - 0.5) * 2;
  const returning = path.phase === 'returning';
  const attack = path.phase === 'attacking';
  // The orbit never waits for a phase timer to advance. The sortie's
  // longitudinal progress can saturate while these angular tracks keep turning.
  const orbitTime = path.clock + offset;
  const speed = path.reduced ? 1.1 : group === 1 ? -5.6 : 4.8 + group * 0.55;
  const theta = (TAU * seat) / n + seed + group * 0.69 + speed * orbitTime;
  const plane = group * 2.094 + seed * 0.33;
  const c = Math.cos(plane),
    s = Math.sin(plane);
  const tilt = path.reduced ? 0.14 : group === 0 ? 0.39 : group === 1 ? -0.65 : 0.71;
  const a = 2.13 + group * 0.53 + 0.11 * Math.cos(index * 3.77);
  const b = a * (0.71 + 0.04 * Math.sin(index * 1.42));
  const wide = a * Math.cos(theta);
  const narrow = b * Math.sin(theta);
  const across = narrow * Math.cos(tilt);
  const ox = path.x + c * wide - s * across;
  const oz = path.z + s * wide + c * across;
  const oy = path.y + 1.13 + group * 0.22 + narrow * Math.sin(tilt);
  if (attack) {
    out.x = ox;
    out.y = oy;
    out.z = oz;
    return 1;
  }
  // Groups launch in a staggered fan. Reverse the path on the way home,
  // folding in one row at a time until each craft reaches the moving deck.
  const lag = (0.22 * row) / Math.max(1, n - 1) + 0.054 * group;
  const arrival = returning ? 0.84 + (0.16 * index) / Math.max(1, count - 1) : 1;
  const p = clamp((path.progress + offset * path.progressRate - lag) / (arrival - lag), 0, 1);
  const u = returning ? 1 - p : p;
  const lift = Math.sin(u * Math.PI);
  const fan = lift * (1.82 * lane + 1.46 * (group - 1)) * (path.reduced ? 0.58 : 1);
  const wave = Math.sin(u * TAU + seed + index * 1.73);
  const h = lift * (path.reduced ? 1.05 : 1.44 + 0.57 * group + 0.68 * wave);
  const blend = smooth(clamp((u - 0.57) / 0.43, 0, 1));
  out.x = lerp(lerp(path.baseX, path.x, u) + path.sideX * fan, ox, blend);
  out.z = lerp(lerp(path.baseZ, path.z, u) + path.sideZ * fan, oz, blend);
  out.y = lerp(lerp(path.baseY, path.y, u) + h, oy, blend);
  return smooth(clamp(u * 7, 0, 1));
}

/** Read the lists once per pass: an observer's team view filters all units on every read of `units`. */
function sortieScene(sim: RenderSimulationLike): SortieScene {
  return { units: sim.units, buildings: sim.buildings };
}

function findLauncher(scene: SortieScene, sw: Sortie): RenderEntityData | undefined {
  const entities = sw.launcherIsBuilding ? scene.buildings : scene.units;
  if (!entities || sw.launcherId == null) return;
  for (let i = 0; i < entities.length; i++) {
    const u = entities[i];
    if (u?.id === sw.launcherId && (u.hp ?? 1) > 0) return u;
  }
}

function fillPath(
  ctx: RendererContext,
  sim: RenderSimulationLike,
  scene: SortieScene,
  sw: Sortie,
  alpha: number,
  reduced: boolean
): FlightPath {
  const sx = lerp(sw.prevX ?? sw.x ?? 0, sw.x ?? 0, alpha);
  const sz = lerp(sw.prevZ ?? sw.z ?? 0, sw.z ?? 0, alpha);
  // The formation orbits the aim point, not the simulation's representative
  // drone. Follow the moving centre between ticks as well as the orbit itself.
  const tx = sw.targetX ?? sx,
    tz = sw.targetZ ?? sz;
  const ty = sw.targetY ?? ctx.sampleTerrainHeight(tx, tz) + 0.9;
  const visible = sw.targetX != null && sw.targetZ != null && ctx._isWorldVisible(sim, tx, tz);
  if (!visible) forgetPose(ctx, sw);
  const center = visible ? sampleVector(ctx, sim, sw, alpha, tx, ty, tz) : null;
  const x = center?.x ?? tx,
    y = center?.y ?? ty,
    z = center?.z ?? tz;
  const phase = sw.phase ?? 'outbound';
  const returning = phase === 'returning';
  const parent = phase === 'attacking' ? undefined : findLauncher(scene, sw);
  const baseX = parent?.x != null ? lerp(parent.prevX ?? parent.x, parent.x, alpha) : (sw.launchX ?? sx);
  const baseZ = parent?.z != null ? lerp(parent.prevZ ?? parent.z, parent.z, alpha) : (sw.launchZ ?? sz);
  const baseY = parent
    ? (parent.y ?? ctx.sampleTerrainHeight(baseX, baseZ)) + (sw.launcherIsBuilding ? 2.4 : 1.08)
    : (sw.launchY ?? sw.y ?? y);
  const length = Math.max(0.001, Math.hypot(x - baseX, z - baseZ));
  const distance = returning ? Math.hypot(sx - baseX, sz - baseZ) : Math.hypot(x - sx, z - sz);
  // The simulation changes phase within 1.6 world units. Finish docking
  // by that threshold so the final tick cannot cut a return path short.
  const endRadius = Math.min(1.6, length * 0.35);
  const flightDistance = returning
    ? length
    : Math.max(0.001, Math.hypot(x - (sw.launchX ?? baseX), z - (sw.launchZ ?? baseZ)));
  const travel = flightDistance - Math.min(endRadius, flightDistance * 0.35);
  const progress = clamp((flightDistance - distance) / travel, 0, 1);
  // Blend direction and bank with the same clock as position. For a moving
  // launcher the current carrier, not the original launch site, is home.
  const progressRate = clamp(
    Math.hypot((sw.x ?? sx) - (sw.prevX ?? sx), (sw.z ?? sz) - (sw.prevZ ?? sz)) / (SIM_DT * travel),
    0,
    8
  );
  return {
    x,
    y,
    z,
    baseX,
    baseY,
    baseZ,
    phase,
    progress,
    sideX: (baseZ - z) / length,
    sideZ: (x - baseX) / length,
    clock: sim.time == null && sim.tick == null ? (sw.timer ?? 0) + alpha * SIM_DT : renderTime(sim, alpha),
    progressRate,
    reduced,
  };
}

/** Compute one set of poses for the mesh, shadow and engine-trail passes. */
export function prepareSwarmFlight(
  ctx: RendererContext,
  sim: Scene,
  alpha: number,
  bounds: CullBounds | null
): FlightFrame | undefined {
  let frame = flights.get(ctx);
  if (frame) frame.count = 0;
  if (!sim?.activeSwarms?.length) return;
  if (!frame) {
    frame = { pool: [], count: 0 };
    flights.set(ctx, frame);
  }
  const reduced = isRenderReducedMotion(ctx);
  const scene = sortieScene(sim);
  for (const sw of sim.activeSwarms) {
    if (!sw || !sw.count) continue;
    const friendly = ctx._isFriendlyTeam(sim, sw.team);
    if (!friendly && !ctx._isWorldVisible(sim, sw.x ?? 0, sw.z ?? 0)) {
      forgetPose(ctx, sw);
      continue;
    }
    const path = fillPath(ctx, sim, scene, sw, alpha, reduced);
    const seed = ((sw.id ?? 1) * 2.399963) % TAU;
    const count = Math.min(36, Math.floor(sw.count));
    const total = Math.max(count, sw.maxCount ?? 0);
    const attack = path.phase === 'attacking';
    const returning = path.phase === 'returning';
    // Keep the roster stable while the three flights split from the deck.
    const orbitWeight = attack
      ? 1
      : smooth(clamp(((returning ? 1 - path.progress : path.progress) - 0.72) / 0.28, 0, 1));
    const faction = sw.faction ?? sim.teams?.[sw.team]?.faction ?? 'ironbloom';
    for (let k = 0; k < count; k++) {
      const slot = frame.count;
      const d = frame.pool[slot] ?? (frame.pool[slot] = {} as Flyer);
      const size = samplePath(d, path, k, total, seed, 0);
      if (size < 0.02) continue;
      if (
        bounds &&
        (d.x < bounds.minX - 0.6 || d.x > bounds.maxX + 0.6 || d.z < bounds.minZ - 0.6 || d.z > bounds.maxZ + 0.6)
      )
        continue;
      if (!friendly && !ctx._isWorldVisible(sim, d.x, d.z)) continue;
      samplePath(past, path, k, total, seed, -0.022);
      const dx = d.x - past.x,
        dy = d.y - past.y,
        dz = d.z - past.z;
      const speed = Math.hypot(dx, dy, dz);
      if (!attack && speed < 0.001) continue;

      d.y = Math.max(d.y, ctx.sampleTerrainHeight(d.x, d.z) + 0.49);
      d.team = sw.team;
      d.faction = faction;
      d.type = HULLS[k % 3];
      d.scale = DRONE_SCALE * size * (0.79 + 0.075 * Math.sin(seed + k * 2.4));
      d.vx = dx / Math.max(0.001, speed);
      d.vy = dy / Math.max(0.001, speed);
      d.vz = dz / Math.max(0.001, speed);
      d.yaw = Math.atan2(dx, dz);
      d.pitch = clamp(-d.vy, -0.47, 0.47);
      const bank = (k % 3 === 1 ? -0.67 : 0.62) + 0.18 * Math.sin(k + path.clock * 7);
      d.roll = reduced ? 0 : lerp(0.36 * Math.sin(k + path.progress * TAU), bank, orbitWeight);
      d.orbiting = orbitWeight > 0.5 && !reduced;
      if (d.orbiting) {
        samplePath(past, path, k, total, seed, -0.102 * DRONE_SCALE);
        d.tailX = past.x;
        d.tailY = past.y;
        d.tailZ = past.z;
      }
      d.tx = path.x;
      d.ty = path.y;
      d.tz = path.z;
      d.returning = returning;
      d.active = attack && !reduced && (path.clock * 3.4 + k * 0.618 + seed) % 1 < 0.095;
      frame.count++;
    }
  }
  return frame;
}

const RETURN_LIGHT: RgbTuple = [0.12, 0.92, 1];

export function drawSwarmTrails(
  this: RendererContext,
  sim: Scene,
  camera: CameraLike,
  _time: number,
  alpha: number
): void {
  const frame = flights.get(this);
  if (!frame || !sim?.activeSwarms?.length) return;
  const scene = sortieScene(sim);
  for (const sw of sim.activeSwarms) {
    if (sw.phase === 'attacking' || !sw.count) continue;
    if (!this._isFriendlyTeam(sim, sw.team) && !this._isWorldVisible(sim, sw.x ?? 0, sw.z ?? 0)) continue;
    const parent = findLauncher(scene, sw);
    if (parent?.x == null || parent.z == null) continue;
    const x = lerp(parent.prevX ?? parent.x, parent.x, alpha);
    const z = lerp(parent.prevZ ?? parent.z, parent.z, alpha);
    if (!this._isWorldVisible(sim, x, z)) continue;
    const returning = sw.phase === 'returning';
    const sx = lerp(sw.prevX ?? sw.x ?? x, sw.x ?? x, alpha);
    const sz = lerp(sw.prevZ ?? sw.z ?? z, sw.z ?? z, alpha);
    const fade = returning
      ? clamp(1 - Math.hypot(sx - x, sz - z) / 4.2, 0, 1)
      : clamp(1 - ((sw.timer ?? 0) - (1 - alpha) * SIM_DT) / 0.26, 0, 1);
    if (fade > 0) {
      const y = (parent.y ?? this.sampleTerrainHeight(x, z)) + (sw.launcherIsBuilding ? 2.4 : 1.08);
      const color = returning ? RETURN_LIGHT : this._getFactionFxPalette(sw.faction).primary;
      this._pushBillboardQuad(x, y, z, 0.83, 0.54, camera, color, 0.42, fade * 0.53, 1);
    }
  }
  for (let i = 0; i < frame.count; i++) {
    const d = frame.pool[i];
    const palette = this._getFactionFxPalette(d.faction);
    const color = d.returning ? RETURN_LIGHT : palette.trail;
    const tail = d.scale * (d.orbiting ? 0.57 : d.returning ? 0.94 : 0.78);
    const back = 0.18 * d.scale;
    const x = d.x - d.vx * back,
      y = d.y - d.vy * back,
      z = d.z - d.vz * back;
    this._pushTaperedBeam(
      x - d.vx * tail,
      y - d.vy * tail,
      z - d.vz * tail,
      x,
      y,
      z,
      (d.orbiting ? 0.045 : 0.012) * DRONE_SCALE,
      0.088 * DRONE_SCALE,
      camera,
      color,
      0.54,
      0.9,
      d.orbiting ? COMBAT_FX.arc : COMBAT_FX.tracer,
      0,
      0.58,
      1
    );
    if (d.orbiting && this._isWorldVisible(sim, d.tailX, d.tailZ)) {
      this._pushTaperedBeam(
        d.tailX,
        d.tailY,
        d.tailZ,
        x - d.vx * tail,
        y - d.vy * tail,
        z - d.vz * tail,
        0.009 * DRONE_SCALE,
        0.045 * DRONE_SCALE,
        camera,
        color,
        0.4,
        0.84,
        COMBAT_FX.arc,
        0,
        0,
        0.58
      );
    }
    if (d.active && this._isWorldVisible(sim, d.tx, d.tz)) {
      this._pushTaperedBeam(
        d.x,
        d.y,
        d.z,
        d.tx,
        d.ty,
        d.tz,
        0.045,
        0.075,
        camera,
        palette.primary,
        0.8,
        0.78,
        COMBAT_FX.tracer
      );
    }
  }
}
