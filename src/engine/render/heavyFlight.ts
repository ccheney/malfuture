/** One immutable simulation sample drives the cel mesh, the shadow and the end of the repair beam.
 * Only the renderer retains the last visible flight when a rig is destroyed. */
import { DRONE_HULL } from '../../assets/logisticsDrones.js';
import { PALETTE } from '../../assets/palette.js';
import { LOGISTICS } from '../../game/sim/logisticsConfig.js';
import { SIM_DT } from '../../game/config.js';
import { isEnemyUnitConcealedToViewer, type VisibilitySimLike } from '../../game/visibilityHelpers.js';
import { angleDiff, clamp, lerp, lerpAngle } from '../math.js';
import { visibleBridgeSurface } from './bridgeSurface.js';
import { BLAST_MODE } from './destruction.js';
import { forgetPose, interpolateAngle, sampleVector } from './poseSamples.js';
import { pushAlignedGroundQuad } from './fxPrimitives.js';
import { drawRepairLink, REPAIR_LIGHT } from './heavyLinks.js';
import { renderTime } from './motion.js';
import { isRenderReducedMotion } from './postProcess.js';
import type {
  RendererContext,
  RenderSimulationLike,
  RenderEntityData,
  CameraLike,
  CullBounds,
} from './programsAndBuffers.js';

type Scene = RenderSimulationLike | null | undefined;
type Heavy = NonNullable<RenderSimulationLike['repairDrones']>[number];
type Faction = keyof typeof DRONE_HULL;
export interface HeavyFlyer extends RenderEntityData {
  type: string;
  faction: Faction;
  id: number;
  team: number;
  owner: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  ground: number;
  yaw: number;
  pitch: number;
  roll: number;
  scale: number;
  seen: number;
  beamX: number;
  beamY: number;
  beamZ: number;
  active: boolean;
  fall?: { at: number; x: number; y: number; z: number; yaw: number; roll: number; pitch: number; hit?: number };
}
interface FlightFrame {
  scene: Scene;
  viewer: number;
  ignoreFog: boolean;
  clock: number;
  frame: number;
  pool: HeavyFlyer[];
  count: number;
  byId: Map<number, HeavyFlyer>;
}
const frames = new WeakMap<RendererContext, FlightFrame>();

function seeLink(ctx: RendererContext, sim: RenderSimulationLike, d: Heavy, f: HeavyFlyer, alpha: number) {
  if (!d.beamActive || d.beamX == null || d.beamZ == null || d.beamY == null || d.targetId == null) return false;
  if (!ctx._isWorldVisible(sim, d.beamX, d.beamZ)) return false;
  const unit = d.targetKind === 'unit';
  const byId = unit
    ? sim.unitById
    : d.targetKind === 'unit_repair_drone'
      ? sim.unitRepairDroneById
      : sim.repairDroneById;
  const target: RenderEntityData | undefined =
    byId instanceof Map
      ? byId.get(d.targetId)
      : (unit ? sim.units : d.targetKind === 'unit_repair_drone' ? sim.unitRepairDrones : sim.repairDrones)?.find(
          (u) => u.id === d.targetId
        );
  if (
    !target ||
    (target.hp ?? 0) <= 0 ||
    target.x == null ||
    target.z == null ||
    !ctx._isWorldVisible(sim, target.x, target.z) ||
    (unit &&
      isEnemyUnitConcealedToViewer(
        target,
        sim as VisibilitySimLike,
        sim.localTeam ?? sim.playerTeam ?? 0,
        ctx.ignoreFog
      ))
  )
    return false;
  // Keep the attachment on the patient's shoulder, including altitude changes.
  // When a new lock is acquired the old repair beam must not sweep across it.
  const link = sampleVector(ctx, sim, f, alpha, d.beamX, d.beamY, d.beamZ, d.targetId);
  const x = target.prevX == null ? link.x : d.beamX + (target.prevX - target.x) * (1 - alpha);
  const z = target.prevZ == null ? link.z : d.beamZ + (target.prevZ - target.z) * (1 - alpha);
  const steps = Math.max(1, Math.ceil(Math.hypot(f.x - x, f.z - z) * 2));
  for (let n = 1; n <= steps; n++)
    if (!ctx._isWorldVisible(sim, lerp(f.x, x, n / steps), lerp(f.z, z, n / steps))) return false;
  f.beamX = x;
  f.beamY = link.y;
  f.beamZ = z;
  return true;
}

function updateBody(
  ctx: RendererContext,
  sim: RenderSimulationLike,
  frame: FlightFrame,
  d: Heavy,
  alpha: number,
  reduced: boolean,
  dt: number
) {
  const id = d.id!;
  const x = lerp(d.prevX ?? d.x!, d.x!, alpha),
    z = lerp(d.prevZ ?? d.z!, d.z!, alpha);
  if (!ctx._isWorldVisible(sim, x, z) || !ctx._isWorldVisible(sim, d.x!, d.z!)) {
    frame.byId.delete(id);
    forgetPose(ctx, d);
    return;
  }
  let f = frame.byId.get(id);
  const yaw = interpolateAngle(ctx, sim, d, alpha, d.yaw ?? 0);
  if (!f) {
    const name = sim.teams?.[d.team]?.faction;
    const faction: Faction = Object.hasOwn(DRONE_HULL, name) ? name : 'ironbloom';
    f = {
      id,
      owner: d.ownerUnitId!,
      team: d.team,
      type: DRONE_HULL[faction],
      faction,
      yaw,
      roll: 0,
      pitch: 0,
      scale: 0.82,
      flying: true,
    } as HeavyFlyer;
    frame.byId.set(id, f);
  }
  f.seen = frame.frame;
  f.fall = undefined;
  f.x = x;
  f.z = z;
  f.hitFlash = d.hitFlash ?? 0;
  f.empTimer = d.empTimer ?? 0;
  f.active = f.empTimer <= 0 && seeLink(ctx, sim, d, f, alpha);
  if (!f.active) forgetPose(ctx, f);
  const bob = f.faction === 'chitin' ? 6 : f.faction === 'rustborn' ? 9 : f.faction === 'ironbloom' ? 3 : 1.8;
  const lift = lerp(d.prevY ?? d.y!, d.y!, alpha);
  f.y = lift + (reduced ? 0 : 0.065 * Math.sin(frame.clock * bob + id));
  const velocity = sampleVector(
    ctx,
    sim,
    d,
    alpha,
    (d.x! - (d.prevX ?? x)) / SIM_DT,
    0,
    (d.z! - (d.prevZ ?? z)) / SIM_DT
  );
  f.vx = velocity.x;
  f.vz = velocity.z;
  const speed = clamp(Math.hypot(f.vx, f.vz) / LOGISTICS.droneSpeed, 0, 1);
  const aim = f.active ? Math.atan2(f.beamX - x, f.beamZ - z) : yaw;
  const turn = clamp(angleDiff(f.yaw, aim), -0.65, 0.65);
  const ease = reduced || dt < 0 ? 1 : 1 - Math.exp(-dt * (f.faction === 'glassbone' ? 24 : 13));
  f.roll = lerp(f.roll, reduced ? 0 : -turn * speed * 0.76, ease);
  f.yaw = lerpAngle(f.yaw, aim, ease);
  f.pitch = reduced ? 0 : lerp(f.pitch, f.active ? 0.12 : 0.23 * speed, ease);
}

function falling(f: HeavyFlyer, clock: number, reduced: boolean) {
  const fall = (f.fall ??= { at: clock, x: f.x, y: f.y, z: f.z, yaw: f.yaw, roll: f.roll, pitch: f.pitch });
  f.active = false;
  f.empTimer = 1;
  if (fall.hit != null) return;
  const age = clock - fall.at;
  const inertia = reduced ? 0 : (1 - Math.exp(-age * 8)) * 0.125;
  f.x = fall.x + f.vx * inertia;
  f.z = fall.z + f.vz * inertia;
  f.y = fall.y - age * age * (reduced ? 30 : 10.5);
  if (!reduced) {
    const spin = f.id % 2 ? -1 : 1;
    f.yaw = fall.yaw + age * spin * 2;
    f.pitch = fall.pitch + age * (3 + (f.id % 4));
    f.roll = fall.roll + age * spin * 7;
  }
}

export function prepareHeavyFlight(ctx: RendererContext, sim: Scene, alpha: number, bounds: CullBounds | null) {
  let frame = frames.get(ctx);
  if (!sim || (!frame && !sim.repairDrones?.length)) return;
  const viewer = sim.localTeam ?? sim.playerTeam ?? 0;
  const clock = renderTime(sim, alpha);
  if (
    !frame ||
    frame.scene !== sim ||
    frame.viewer !== viewer ||
    frame.ignoreFog !== ctx.ignoreFog ||
    clock < frame.clock ||
    clock - frame.clock > 0.36
  ) {
    frame = { scene: sim, viewer, ignoreFog: ctx.ignoreFog, clock, frame: 0, pool: [], count: 0, byId: new Map() };
    frames.set(ctx, frame);
  }
  const dt = clock - frame.clock;
  frame.clock = clock;
  frame.count = 0;
  frame.frame++;
  const reduced = isRenderReducedMotion(ctx);
  const deck = visibleBridgeSurface(sim, ctx.ignoreFog);
  const ground = (x: number, z: number) => {
    const y = ctx.sampleTerrainHeight(x, z);
    return deck?.(x, z, y, true) ?? y;
  };
  for (const d of sim.repairDrones ?? []) {
    if (d.ownerUnitId == null || d.id == null || d.hp <= 0 || d.x == null || d.z == null || d.y == null) continue;
    if (bounds && (d.x < bounds.minX - 6 || d.z < bounds.minZ - 6 || d.x > bounds.maxX + 6 || d.z > bounds.maxZ + 6)) {
      frame.byId.delete(d.id);
      continue;
    }
    updateBody(ctx, sim, frame, d, alpha, reduced, dt);
  }
  for (const [id, f] of frame.byId) {
    if (f.seen !== frame.frame) {
      if (!f.fall) {
        const owner =
          sim.unitById instanceof Map ? sim.unitById.get(f.owner) : sim.units?.find((u) => u.id === f.owner);
        if (owner && owner.hp > 0) {
          frame.byId.delete(id);
          continue;
        }
      }
      falling(f, clock, reduced);
      if ((f.fall?.hit != null && clock - f.fall.hit > 0.47) || !ctx._isWorldVisible(sim, f.x, f.z)) {
        frame.byId.delete(id);
        continue;
      }
    }
    f.ground = ground(f.x, f.z);
    if (!f.fall) f.y = Math.max(f.ground + 0.4, f.y);
    if (f.fall && f.y <= f.ground + 0.14) {
      f.fall.hit ??= clock;
      f.y = f.ground + 0.14;
      continue;
    }
    frame.pool[frame.count++] = f;
  }
  frame.pool.length = frame.count;
  return frame;
}

function impact(ctx: RendererContext, sim: Scene, camera: CameraLike, f: HeavyFlyer, age: number, reduced: boolean) {
  const t = age / 0.47,
    fade = 1 - t;
  const col = REPAIR_LIGHT[f.faction];
  const r = 0.77 + 0.78 * Math.sqrt(t);
  const y = f.y + 0.2;
  ctx._pushBillboardQuad(
    f.x,
    y,
    f.z,
    r,
    r,
    camera,
    col,
    1.8,
    fade * (reduced ? 0.32 : 1),
    BLAST_MODE.flash,
    0,
    t,
    f.id
  );
  if (reduced) return;
  pushAlignedGroundQuad(ctx, f.x, f.ground + 0.075, f.z, r, r, col, 1.2, fade * 0.8, BLAST_MODE.pressure, 0, t, f.id);
  ctx._pushBillboardQuad(
    f.x,
    y + t * 0.72,
    f.z,
    r * 0.75,
    r * 0.73,
    camera,
    PALETTE.metal.gunmetal,
    0.1,
    fade * 0.78,
    BLAST_MODE.billow,
    0,
    t,
    f.id
  );
  for (let i = 0; i < 10; i++) {
    const a = i * 2.4 + f.id,
      dx = Math.sin(a),
      dz = Math.cos(a),
      v = (0.62 + (i % 4) * 0.32) * t;
    const x = f.x + dx * v,
      z = f.z + dz * v;
    if (!ctx._isWorldVisible(sim, x, z)) continue;
    const h = y + t * ((i % 3) * 0.57 + 2 - 2.4 * t);
    ctx._pushTaperedBeam(
      x,
      h,
      z,
      x + dx * 0.2,
      h + (0.5 - t) * 0.3,
      z + dz * 0.2,
      0.08,
      0.025,
      camera,
      col,
      1.3,
      fade,
      i % 2 ? BLAST_MODE.spark : f.faction === 'glassbone' ? BLAST_MODE.crystal : BLAST_MODE.metal,
      0,
      t,
      i
    );
  }
}

export function drawHeavyLinks(ctx: RendererContext, sim: Scene, camera: CameraLike) {
  const frame = frames.get(ctx);
  if (!frame || frame.scene !== sim) return;
  const reduced = isRenderReducedMotion(ctx);
  for (const f of frame.byId.values()) {
    if (f.fall?.hit != null) {
      impact(ctx, sim, camera, f, frame.clock - f.fall.hit, reduced);
      continue;
    }
    const size = clamp(0.49 + (f.y - f.ground) * 0.05, 0.45, 0.82);
    pushAlignedGroundQuad(ctx, f.x, f.ground + 0.07, f.z, size, size, PALETTE.ink, 0, 0.5, 5);
    if ((f.empTimer ?? 0) > 0) continue;
    const col = REPAIR_LIGHT[f.faction];
    ctx._pushBillboardQuad(f.x, f.y - 0.19, f.z, 0.245, 0.15, camera, col, 1.64, 0.78, 1);
    if (f.active) {
      drawRepairLink(ctx, camera, f, frame.clock, reduced);
    }
  }
}
