import { TILE_SIZE, WORLD_SIZE } from '../../engine/math.js';

/** World-space widths of the standard and Solarpunk road modules. */
export const BRIDGE_ROAD_HALF_WIDTH = 2.2;
export const BRIDGE_HALF_WIDTH = 2.8;
// A hovering hull needs space to climb over the rail from the water.
export const BRIDGE_HOVER_REACH = BRIDGE_HALF_WIDTH + 2.6;
// Solid asphalt reaches 0.49, with the brass/yellow strip at 0.515.
// The tall points on hard light are the illuminated transverse ribs.
export const BRIDGE_SOLID_SURFACE = 0.515;
export const BRIDGE_HOLO_SURFACE = 0.474;

export interface BridgeSpan {
  id?: string | number;
  x?: number;
  y?: number;
  z?: number;
  wx?: number;
  wz?: number;
  tx?: number;
  tz?: number;
  length?: number;
  axis?: string;
  yaw?: number;
  state?: string;
}

export interface BridgeWorld {
  mutators?: Record<string, unknown> | null;
  map?: {
    size?: number;
    cornerHeights?: Float32Array;
    getHeightAtWorld?: (x: number, z: number) => number;
  } | null;
  worldMechanics?: { bridges?: readonly BridgeSpan[] } | null;
}

/** The local +Z axis runs down the span. Local +X points across it. */
export function resolveBridgeGeometry(br: BridgeSpan) {
  const lenTiles = br.length || 6;
  const axis = br.axis || 'z';
  const wx = br.x ?? br.wx ?? ((br.tx ?? 0) + (axis === 'x' ? lenTiles * 0.5 : 0.5)) * TILE_SIZE;
  const wz = br.z ?? br.wz ?? ((br.tz ?? 0) + (axis === 'z' ? lenTiles * 0.5 : 0.5)) * TILE_SIZE;
  const yaw = typeof br.yaw === 'number' && Number.isFinite(br.yaw) ? br.yaw : axis === 'x' ? Math.PI * 0.5 : 0;
  const dx = Math.sin(yaw);
  const dz = Math.cos(yaw);
  return {
    lenTiles,
    axis,
    wx,
    wz,
    lenWorld: lenTiles * TILE_SIZE,
    yaw,
    dx,
    dz,
    px: dz,
    pz: -dx,
    deckY: typeof br.y === 'number' && Number.isFinite(br.y) ? br.y : 0.22,
  };
}

export type BridgeGeometry = ReturnType<typeof resolveBridgeGeometry>;

/** Test the actual deck rectangles, including both rails. Comparing just
 * the endpoints misses a short branch crossing another span at an angle. */
export function bridgeDecksOverlap(first: BridgeSpan, second: BridgeSpan): boolean {
  const a = resolveBridgeGeometry(first);
  const b = resolveBridgeGeometry(second);
  const along = Math.abs(a.dx * b.dx + a.dz * b.dz);
  const across = Math.abs(a.dx * b.px + a.dz * b.pz);
  const x = a.wx - b.wx;
  const z = a.wz - b.wz;
  const overlap = (s: BridgeGeometry, t: BridgeGeometry) =>
    Math.abs(x * s.dx + z * s.dz) < (s.lenWorld + t.lenWorld * along) * 0.5 + BRIDGE_HALF_WIDTH * across &&
    Math.abs(x * s.px + z * s.pz) < BRIDGE_HALF_WIDTH * (1 + along) + t.lenWorld * 0.5 * across;
  return overlap(a, b) && overlap(b, a);
}

// Index immutable poses once per live bridge roster. Damage and repairs
// change the referenced span's state. Restoring a match replaces the roster.
const CELL = 8 * TILE_SIZE;
const STRIDE = Math.ceil(WORLD_SIZE / CELL);
const APPROACH = TILE_SIZE;
interface Crossing extends BridgeGeometry {
  bridge: BridgeSpan;
}
type Bins = (Crossing[] | undefined)[];
const crossings = new WeakMap<readonly BridgeSpan[], { count: number; bins: Bins }>();

// The terrain query is bilinear. On steep banks its saddle can be below
// the shared diagonal of the two triangles drawn by buildTerrainMesh.
function bankHeight(map: BridgeWorld['map'], x: number, z: number, terrainY: number): number {
  const h = map?.cornerHeights;
  const n = map?.size;
  if (!h || !n) return terrainY;
  const gx = x / TILE_SIZE,
    gz = z / TILE_SIZE;
  const tx = Math.floor(gx),
    tz = Math.floor(gz);
  if (tx < 0 || tz < 0 || tx >= n || tz >= n) return terrainY;
  const u = gx - tx,
    v = gz - tz;
  const i = tz * (n + 1) + tx;
  const rise = h[i + 1] + h[i + n + 1] - h[i] - h[i + n + 2];
  return terrainY + Math.max(0, rise) * (u + v < 1 ? u * v : (1 - u) * (1 - v));
}

function indexCrossings(bridges: readonly BridgeSpan[]) {
  const bins: Bins = new Array(STRIDE * STRIDE);
  for (const bridge of bridges) {
    if (!bridge) continue;
    const span = { ...resolveBridgeGeometry(bridge), bridge };
    const half = span.lenWorld * 0.5 + APPROACH;
    const rx = Math.abs(span.dx) * half + Math.abs(span.px) * BRIDGE_HOVER_REACH;
    const rz = Math.abs(span.dz) * half + Math.abs(span.pz) * BRIDGE_HOVER_REACH;
    const x0 = Math.max(0, Math.floor((span.wx - rx) / CELL));
    const x1 = Math.min(STRIDE - 1, Math.floor((span.wx + rx) / CELL));
    const z0 = Math.max(0, Math.floor((span.wz - rz) / CELL));
    const z1 = Math.min(STRIDE - 1, Math.floor((span.wz + rz) / CELL));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) (bins[z * STRIDE + x] ??= []).push(span);
  }
  const index = { count: bridges.length, bins };
  crossings.set(bridges, index);
  return index;
}

/** Return the road height under this point, or undefined away from crossings.
 * The deck is a flat mesh above the map, even where the terrain slopes
 * toward water or a crater cuts through the underlying tiles. */
export function bridgeSurfaceY(
  world: BridgeWorld,
  x: number,
  z: number,
  terrainY: number,
  hovering = false,
  readState?: (bridge: BridgeSpan) => string | undefined
): number | undefined {
  const bridges = world.worldMechanics?.bridges;
  if (!bridges?.length || world.mutators?.bridges === false) return;
  let index = crossings.get(bridges);
  if (!index || index.count !== bridges.length) index = indexCrossings(bridges);
  const spans = index.bins[Math.floor(z / CELL) * STRIDE + Math.floor(x / CELL)];
  if (!spans) return;
  let floor: number | undefined;
  for (const s of spans) {
    const vx = x - s.wx;
    const vz = z - s.wz;
    const lateral = Math.abs(vx * s.px + vz * s.pz);
    const beyond = Math.abs(vx * s.dx + vz * s.dz) - s.lenWorld * 0.5;
    const width = hovering ? BRIDGE_HOVER_REACH : BRIDGE_HALF_WIDTH;
    if (lateral >= width || beyond >= APPROACH) continue;
    const state = readState ? readState(s.bridge) : s.bridge.state;
    if (state === 'destroyed') {
      floor ??= terrainY;
      continue;
    }
    const holo = state === 'holo';
    let top = s.deckY + (holo ? BRIDGE_HOLO_SURFACE : BRIDGE_SOLID_SURFACE);
    // Hover vehicles may cross the side of a span. Start lifting before
    // the nose meets the parapet, then descend once the rear clears it.
    if (hovering && lateral > 0.95) {
      const lift = Math.min(1, (lateral - 0.95) / 0.9);
      const rail = s.deckY + (holo ? 0.76 : 1.31);
      top += (rail - top) * (lift * lift * (3 - 2 * lift));
    }
    const edge = hovering ? BRIDGE_HALF_WIDTH + 0.6 : BRIDGE_ROAD_HALF_WIDTH;
    const t = Math.max(0, beyond / APPROACH, (lateral - edge) / (width - edge));
    const support = Math.max(top, bankHeight(world.map, x, z, terrainY));
    const y = support + (terrainY - support) * (t * t * (3 - 2 * t));
    floor = Math.max(floor ?? terrainY, y);
  }
  return floor;
}
