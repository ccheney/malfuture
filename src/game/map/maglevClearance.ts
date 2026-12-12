import { MAP_SIZE, TILE_SIZE } from '../../engine/math.js';
import { buildFilletedMaglevPath } from './maglevPath.js';

type Route = ReadonlyArray<{ x: number; z: number }>;

interface Sweep {
  x: number;
  z: number;
  dx: number;
  dz: number;
  halfLength: number;
}

// World units, including ExpansionRenderer scales. The train's nose reaches
// 2.825 * 1.16 forward, its coupler 2.16 * 1.16 aft, and its widest section
// extends 1.025 * 1.16 either side. Both coaches and the .98 guide rails fit.
// Carry the old heading a little farther at bends as the locomotive turns.
const HALF_WIDTH = 1.4;
const FRONT = 3.4 + 1.2;
const BACK = 2.6;
const cache = new WeakMap<Route, { segments: Sweep[]; blocked?: Uint8Array }>();

// Each straight segment of the *filleted* closed path sweeps one oriented
// rectangle. Overlapping ends reserve the overhang on both sides of a bend.
// The map publishes its route once after bridge avoidance. Cache only derived
// data, never on the map or in serialized game state.
function corridor(route: Route) {
  let saved = cache.get(route);
  if (saved) return saved;
  const { points } = buildFilletedMaglevPath(route);
  const segments: Sweep[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (!len) continue;
    const dx = (b.x - a.x) / len,
      dz = (b.z - a.z) / len;
    const center = (len + FRONT - BACK) * 0.5;
    segments.push({ x: a.x + dx * center, z: a.z + dz * center, dx, dz, halfLength: (len + FRONT + BACK) * 0.5 });
  }
  saved = { segments };
  cache.set(route, saved);
  return saved;
}

/** Radius in world units available for a prop at (x,z). Zero inside the sweep. */
export function maglevClearance(route: Route | undefined, x: number, z: number): number {
  if (!route?.length) return Infinity;
  let best = Infinity;
  for (const s of corridor(route).segments) {
    const vx = x - s.x,
      vz = z - s.z;
    const along = Math.max(0, Math.abs(vx * s.dx + vz * s.dz) - s.halfLength);
    const across = Math.max(0, Math.abs(vx * s.dz - vz * s.dx) - HALF_WIDTH);
    const d = along * along + across * across;
    if (d === 0) return 0;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

// A tile can intersect the guideway at a corner while its centre is well
// outside. Test all four separating axes of each sweep and each tile once.
export function maglevBlocksTile(route: Route | undefined, index: number): boolean {
  if (!route?.length) return false;
  const data = corridor(route);
  if (!data.blocked) {
    const mask = new Uint8Array(MAP_SIZE * MAP_SIZE);
    for (const s of data.segments) {
      const w = Math.abs(s.dx),
        d = Math.abs(s.dz);
      const rx = w * s.halfLength + d * HALF_WIDTH,
        rz = d * s.halfLength + w * HALF_WIDTH;
      const tileRadius = (w + d) * TILE_SIZE * 0.5;
      const x0 = Math.max(0, Math.floor((s.x - rx) / TILE_SIZE)),
        x1 = Math.min(MAP_SIZE - 1, Math.floor((s.x + rx) / TILE_SIZE));
      const z0 = Math.max(0, Math.floor((s.z - rz) / TILE_SIZE)),
        z1 = Math.min(MAP_SIZE - 1, Math.floor((s.z + rz) / TILE_SIZE));
      for (let tz = z0; tz <= z1; tz++)
        for (let tx = x0; tx <= x1; tx++) {
          const x = (tx + 0.5) * TILE_SIZE - s.x,
            z = (tz + 0.5) * TILE_SIZE - s.z;
          if (
            Math.abs(x * s.dx + z * s.dz) <= s.halfLength + tileRadius &&
            Math.abs(x * s.dz - z * s.dx) <= HALF_WIDTH + tileRadius
          )
            mask[tz * MAP_SIZE + tx] = 1;
        }
    }
    data.blocked = mask;
  }
  return data.blocked[index] === 1;
}
