import { SIM_DT, UNITS } from '../../game/config.js';
import { towPosition } from '../../game/sim/hulkSalvage.js';
import { groundLift, type MovingBody } from '../../game/sim/movementHeight.js';
import { clamp, lerp, lerpAngle } from '../math.js';
import type { visibleBridgeSurface } from './bridgeSurface.js';

export interface RenderClock {
  isNetClient?: boolean;
  time?: number;
  tick?: number;
}

/** Seconds from the latest pose back to the frame being drawn. A guest has
 * the latest snapshot tick and a separate, continuously advancing playout time. */
export function snapshotDelay(clock?: RenderClock | null, alpha?: number) {
  if (alpha === undefined || !Number.isFinite(alpha)) return 0;
  if (clock?.isNetClient && clock.tick != null && clock.time != null) {
    return clamp(clock.tick * SIM_DT - clock.time, 0, 0.5);
  }
  return (1 - clamp(alpha, 0, 1)) * SIM_DT;
}

type Position = {
  x?: number;
  z?: number;
  wx?: number;
  wz?: number;
  prevX?: number;
  prevZ?: number;
};
type Heading = { yaw?: number; prevYaw?: number };

/** Simulation time belonging to the visible interval, including slow replays. */
export function renderTime(sim: { time?: number; tick?: number } | null | undefined, alpha = 1) {
  return Math.max(0, (sim?.time ?? (sim?.tick ?? 0) * SIM_DT) - (1 - alpha) * SIM_DT);
}

/** The same sub-tick position for the model, attachments, effects and overlays. */
export function renderX(u: Position, alpha = 1) {
  const x = u.wx ?? u.x ?? 0;
  return lerp(u.prevX ?? x, x, alpha);
}

export function renderZ(u: Position, alpha = 1) {
  const z = u.wz ?? u.z ?? 0;
  return lerp(u.prevZ ?? z, z, alpha);
}

export function renderYaw(u: Heading, alpha = 1) {
  const yaw = u.yaw ?? 0;
  return lerpAngle(u.prevYaw ?? yaw, yaw, alpha);
}

/** Sample the surface under the drawn wheels. Tick Y belongs to the far end
 * of the interval and makes moving units bounce on even very gentle slopes. */
export function renderGroundY(
  u: MovingBody & Position & { y?: number },
  x: number,
  z: number,
  terrainY: number,
  bridgeY?: ReturnType<typeof visibleBridgeSurface>
) {
  const def = u.type && UNITS[u.type];
  const lift = def && (u.maglev || def.maglev) ? u.hoverOffset || def.hoverOffset || 0.35 : groundLift(u);
  const deck = bridgeY?.(x, z, terrainY, lift > 0);
  if (deck !== undefined) return deck + lift;
  // Preserve explicit placement heights in stationary previews and scripted scenes.
  if ((u.prevX ?? x) === x && (u.prevZ ?? z) === z && u.x === x && u.z === z) return u.y ?? terrainY + lift;
  return terrainY + lift;
}

/** A turning tow rig swings its load around the hitch, including between ticks. */
export function renderHitch(rig: Position & Heading, alpha: number) {
  return towPosition({ x: renderX(rig, alpha), z: renderZ(rig, alpha), yaw: renderYaw(rig, alpha) });
}
