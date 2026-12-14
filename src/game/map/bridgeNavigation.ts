import { MAP_SIZE, TILE_SIZE } from '../../engine/math.js';
import {
  BRIDGE_HALF_WIDTH,
  BRIDGE_ROAD_HALF_WIDTH,
  resolveBridgeGeometry,
  type BridgeGeometry,
  type BridgeSpan,
} from './bridgeGeometry.js';

export interface NavigableBridge extends BridgeSpan {
  tiles?: readonly { tx: number; tz: number }[];
}

export interface CrossingRoster {
  bridges: readonly NavigableBridge[];
  collapsibleChokes?: readonly { state: string; tiles: readonly { idx: number }[] }[];
}

interface Crossing extends BridgeGeometry {
  destroyed: boolean;
}

// Ground vehicles need room for their hull on either side of the parapet.
// The inner lane must still fit a diagonal line of tile centres and both
// of its cardinal neighbours (TILE_SIZE / sqrt(2) apart).
const CLEARANCE = 0.75;
const LANE = BRIDGE_ROAD_HALF_WIDTH - CLEARANCE;
const SHORE = BRIDGE_HALF_WIDTH + CLEARANCE;
export const NEAR_BRIDGE = 1;
export const BRIDGE_BLOCKED = 2;
export const BRIDGE_DECK = 4;
export const BRIDGE_GAP = 8;
export const BRIDGE_END = 16;
export const COLLAPSED_CHOKE = 32;

export function onBridgeDeck(span: BridgeGeometry, x: number, z: number): boolean {
  const dx = x - span.wx;
  const dz = z - span.wz;
  return (
    Math.abs(dx * span.dx + dz * span.dz) <= span.lenWorld * 0.5 &&
    Math.abs(dx * span.px + dz * span.pz) <= BRIDGE_ROAD_HALF_WIDTH
  );
}

// Clip the segment to the longitudinal extent of the bridge. The remainder
// must stay entirely in one lane (on the deck, left bank or right bank).
// In particular an oblique step around the tip of a rail can be illegal
// even when both endpoints are otherwise valid.
function intersectsBarrier(s: Crossing, x: number, z: number, dx: number, dz: number): boolean {
  const a = (x - s.wx) * s.dx + (z - s.wz) * s.dz;
  const da = dx * s.dx + dz * s.dz;
  const half = s.lenWorld * 0.5;
  if ((a > half && a + da > half) || (a < -half && a + da < -half)) return false;
  const b = (x - s.wx) * s.px + (z - s.wz) * s.pz;
  const db = dx * s.px + dz * s.pz;
  const start = Math.abs(a) <= half ? b : b + db * ((Math.sign(a) * half - a) / da);
  const end = Math.abs(a + da) <= half ? b + db : b + db * ((Math.sign(a + da) * half - a) / da);
  if (Math.min(start, end) >= SHORE || Math.max(start, end) <= -SHORE) return false;
  return s.destroyed || Math.max(Math.abs(start), Math.abs(end)) > LANE;
}

export function crossesBridgeBarrier(spans: Crossing[], x: number, z: number, endX: number, endZ: number): boolean {
  for (let i = 0; i < spans.length; i++) {
    if (intersectsBarrier(spans[i], x, z, endX - x, endZ - z)) return true;
  }
  return false;
}

/**
 * The map paints a wider ribbon of asphalt than the actual span, and the
 * tile list for demolition omits abutments. Derive clearance from the same
 * oriented road as the mesh. Keep this separate from the underlying biome
 * and walkGrid so a hovercraft can still travel across the water.
 */
export function compileBridgeNavigation(
  { bridges, collapsibleChokes }: CrossingRoster,
  stepX: Int8Array,
  stepZ: Int8Array
) {
  if (!bridges.length && !collapsibleChokes?.some((c) => c.state === 'collapsed')) return;
  const tiles = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const edges = new Uint8Array(tiles.length);
  const spans: Crossing[] = [];
  for (const bridge of bridges) {
    const s = { ...resolveBridgeGeometry(bridge), destroyed: bridge.state === 'destroyed' };
    spans.push(s);
    const half = s.lenWorld * 0.5;
    const reach = (Math.abs(s.dx) + Math.abs(s.dz)) * TILE_SIZE * 0.5;
    const rx = Math.abs(s.dx) * half + Math.abs(s.px) * SHORE;
    const rz = Math.abs(s.dz) * half + Math.abs(s.pz) * SHORE;
    const minX = Math.max(0, Math.floor((s.wx - rx) / TILE_SIZE) - 1);
    const minZ = Math.max(0, Math.floor((s.wz - rz) / TILE_SIZE) - 1);
    const maxX = Math.min(MAP_SIZE - 1, Math.floor((s.wx + rx) / TILE_SIZE) + 1);
    const maxZ = Math.min(MAP_SIZE - 1, Math.floor((s.wz + rz) / TILE_SIZE) + 1);
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const x = (tx + 0.5) * TILE_SIZE;
        const z = (tz + 0.5) * TILE_SIZE;
        const along = Math.abs((x - s.wx) * s.dx + (z - s.wz) * s.dz);
        const side = Math.abs((x - s.wx) * s.px + (z - s.wz) * s.pz);
        if (along > half + 2 * TILE_SIZE || side > SHORE + 2 * TILE_SIZE) continue;
        tiles[idx] |= NEAR_BRIDGE;
        if (Math.abs(along - half) < reach) tiles[idx] |= BRIDGE_END;
        if (along <= half && side < SHORE) {
          if (s.destroyed || side > LANE) tiles[idx] |= BRIDGE_BLOCKED;
          else tiles[idx] |= BRIDGE_DECK;
        }
        for (let i = 0; i < 8; i++) {
          if (intersectsBarrier(s, x, z, stepX[i] * TILE_SIZE, stepZ[i] * TILE_SIZE)) edges[idx] |= 1 << i;
        }
      }
    }
    // Some diagonal spans paint additional "deck" tiles several world
    // units beyond the railing. They must not form a parallel land bridge.
    for (const t of bridge.tiles ?? []) {
      const idx = t.tz * MAP_SIZE + t.tx;
      if (s.destroyed) tiles[idx] |= BRIDGE_GAP | BRIDGE_BLOCKED;
      else if (!(tiles[idx] & BRIDGE_DECK)) tiles[idx] |= BRIDGE_BLOCKED;
    }
  }
  // A collapsed gantry or tunnel can share the tiles of a crossing.
  // It blocks even a hover unit that could otherwise fly over the gap.
  for (const choke of collapsibleChokes ?? []) {
    if (choke.state !== 'collapsed') continue;
    for (const t of choke.tiles) tiles[t.idx] |= COLLAPSED_CHOKE;
  }
  return { spans, tiles, edges };
}
