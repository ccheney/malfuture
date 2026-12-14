import { TILE_SIZE } from '../../engine/math.js';
import {
  BRIDGE_HOVER_REACH,
  bridgeSurfaceY,
  resolveBridgeGeometry,
  type BridgeSpan,
  type BridgeWorld,
} from '../map/bridgeGeometry.js';
import type { UnitState } from '../types.js';

export interface MovingBody {
  type?: string;
  flying?: boolean;
  hoverHeight?: number;
  maglev?: boolean;
  movementClass?: string;
  canCrossWater?: boolean;
  hoverOffset?: number;
}

export function groundMoveCode(body: MovingBody): 0 | 1 {
  return body.maglev || body.movementClass === 'hover' || body.canCrossWater ? 1 : 0;
}

export function groundLift(body: MovingBody): number {
  return groundMoveCode(body) ? body.hoverOffset || 0.35 : 0;
}

/** Unit Y includes its lift once. Aircraft retain their terrain-relative altitude. */
export function movementHeight(sim: BridgeWorld, body: MovingBody, x: number, z: number): number {
  const terrain = sim.map?.getHeightAtWorld?.(x, z) ?? 0;
  if (body.flying) return terrain + (body.hoverHeight || 0);
  const lift = groundLift(body);
  const support = bridgeSurfaceY(sim, x, z, terrain, lift > 0);
  return (support ?? terrain) + lift;
}

/** A hovering unit can stay still when a span breaks or is reconstructed. */
export function refreshBridgeRiders(
  sim: (BridgeWorld & { units?: UnitState[] }) | null | undefined,
  bridge: BridgeSpan
): void {
  if (!sim?.units?.length || !sim.worldMechanics?.bridges?.includes(bridge)) return;
  const span = resolveBridgeGeometry(bridge);
  for (const u of sim.units) {
    if (u.flying || u.hp <= 0) continue;
    const x = u.x - span.wx;
    const z = u.z - span.wz;
    if (Math.abs(x * span.px + z * span.pz) >= BRIDGE_HOVER_REACH) continue;
    if (Math.abs(x * span.dx + z * span.dz) >= span.lenWorld * 0.5 + TILE_SIZE) continue;
    u.y = movementHeight(sim, u, u.x, u.z);
  }
}
