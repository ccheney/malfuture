import { BIOME } from '../../game/map/constants.js';
import { SeededRNG, TILE_SIZE } from '../math.js';
import type { RenderMapLike } from './programsAndBuffers.js';
import type { Site, SiteContext } from './siteContext.js';

type Point = [number, number, number];
type XZ = [number, number];
type Face = (a: Point, b: Point, c: Point, color: Point) => void;
const iron: Point = [0.147, 0.179, 0.204],
  oxide: Point = [0.438, 0.254, 0.177],
  rubber: Point = [0.092, 0.102, 0.118];
const cement: Point = [0.377, 0.412, 0.432],
  chalk: Point = [0.657, 0.627, 0.521],
  pale: Point = [0.904, 0.851, 0.651];
const gold: Point = [0.82, 0.559, 0.19],
  silica: Point = [0.119, 0.601, 0.614],
  frost: Point = [0.433, 0.784, 0.795];
const moss: Point = [0.169, 0.331, 0.151],
  reed: Point = [0.485, 0.637, 0.256],
  algae: Point = [0.056, 0.332, 0.221];

// All contact geometry follows the same diagonal and corner heights as
// the terrain. Its colours receive the map's normal cel lighting and fog.
// A long strip breaks into short spans over uneven ground.
export function makeSiteGround(map: RenderMapLike, plan: SiteContext, face: Face) {
  const n = plan.size,
    heights = map.cornerHeights!,
    biomes = map.biomes!;
  const solar = map.mapTheme?.naturalSet === 'solarpunk_garden';
  const alloy = solar ? chalk : iron,
    concrete = solar ? pale : cement;
  const ground = (x: number, z: number, y: number): Point => {
    const u = x / TILE_SIZE,
      v = z / TILE_SIZE;
    const a = Math.max(0, Math.min(n - 1, Math.floor(u))),
      b = Math.max(0, Math.min(n - 1, Math.floor(v)));
    const rx = u - a,
      rz = v - b,
      i = a + b * (n + 1);
    const h =
      rx + rz <= 1
        ? heights[i] * (1 - rx - rz) + heights[i + 1] * rx + heights[i + n + 1] * rz
        : heights[i + n + 2] * (rx + rz - 1) + heights[i + 1] * (1 - rz) + heights[i + n + 1] * (1 - rx);
    return [x, h + y, z];
  };
  const valid = (x: number, z: number, allowRoad = false) => {
    if (x < 0.7 || z < 0.7 || x > n * TILE_SIZE - 0.7 || z > n * TILE_SIZE - 0.7) return false;
    const i = Math.floor(x / TILE_SIZE) + Math.floor(z / TILE_SIZE) * n;
    const b = biomes[i];
    return (
      b !== BIOME.SEEP &&
      b !== BIOME.WATER &&
      b !== BIOME.CLIFF &&
      b !== BIOME.FORD &&
      (allowRoad || b !== BIOME.ASPHALT)
    );
  };
  function strip(from: XZ, to: XZ, width: number, color: Point, h = 0.046, road = false) {
    const [x, z] = from,
      dx = to[0] - x,
      dz = to[1] - z;
    const length = Math.hypot(dx, dz);
    if (length < 0.006) return;
    const u = (dz * 0.5 * width) / length,
      v = (-dx * 0.5 * width) / length;
    const steps = Math.ceil(length / 1.06);
    let left = ground(x - u, z - v, h),
      right = ground(x + u, z + v, h);
    for (let i = 1; i <= steps; i++) {
      const ax = x + (dx * i) / steps,
        az = z + (dz * i) / steps;
      const l = ground(ax - u, az - v, h),
        r = ground(ax + u, az + v, h);
      if (valid(ax - (0.5 * dx) / steps, az - (0.5 * dz) / steps, road) && Math.abs(left[1] - l[1]) < 0.51) {
        face(left, l, r, color);
        face(left, r, right, color);
      }
      left = l;
      right = r;
    }
  }
  function shard(at: XZ, r: number, h: number, shade: Point, cap: Point, lean: number) {
    const [x, z] = at;
    if (!valid(x, z)) return;
    const top = ground(x + lean, z - r * 0.17, h);
    const a = ground(x - r, z, -0.023),
      b = ground(x, z - r * 0.68, -0.023);
    const c = ground(x + r * 0.83, z, -0.023),
      d = ground(x, z + r * 0.81, -0.023);
    face(b, a, top, shade);
    face(c, b, top, shade);
    face(d, c, top, cap);
    face(a, d, top, shade);
  }
  function draw(site: Site) {
    const { x, z, kind, yaw, approach } = site;
    const rng = new SeededRNG(((map.seed ?? 0) ^ ((x * n + z) * 65537)) >>> 0);
    const cs = Math.cos(yaw),
      sn = Math.sin(yaw);
    const at = (a: number, b: number): XZ => [x + a * cs + b * sn, z - a * sn + b * cs];
    const track = kind === 'yard' || kind === 'relay',
      power = kind === 'grid' || kind === 'station';
    const park = kind === 'garden',
      sacred = kind === 'shrine' || kind === 'core';
    const leak = kind === 'leak';
    const mineral = kind === 'vent' || kind === 'seep' || leak;
    // Fissures and fluid streaks follow a broken seam, with debris accumulating
    // along the downhill side. Avoid the radial spray of a generic warning icon.
    if (mineral) {
      const material = leak ? frost : kind === 'seep' ? algae : oxide;
      for (const side of [-1, 1]) {
        let u = 0,
          v = 0;
        for (let i = 0; i < 5; i++) {
          const nextU = u + rng.range(-0.67, 0.67),
            nextV = v + side * rng.range(0.47, 1.23);
          const p = at(u, v),
            q = at(nextU, nextV);
          strip(p, q, 0.39 - i * 0.05, rubber);
          strip(p, q, 0.153 - i * 0.026, material, 0.068);
          if (i === 1 || i === 3) strip(q, at(nextU + rng.range(0.76, 1.83), nextV + 0.26), 0.134, material);
          if (i > 0)
            shard(at(u + 0.31, v), rng.range(0.16, 0.45), rng.range(0.09, 0.36), material, leak ? pale : alloy, 0.13);
          u = nextU;
          v = nextV;
        }
      }
      return;
    }
    // A partial retaining wall, split sleepers, cable troughs or irrigation
    // channels connect each facility to its surroundings.
    const side = rng.next() > 0.5 ? 1 : -1;
    if (track || power || kind === 'fort' || kind === 'vault') {
      const r = side * (track ? 2.07 : 1.82);
      strip(at(r, -1.68), at(r, 1.32), 0.32, alloy, 0.066);
      for (let i = 0; i < 4; i++) {
        const a = -1.61 + i * 0.74;
        strip(at(r, a), at(r, a + 0.61), 0.19, i === 3 ? gold : concrete, 0.101);
      }
      if (track) {
        for (let i = 0; i < 5; i++) {
          const m = side * rng.range(2.36, 2.86),
            b = rng.range(-1.65, 0.92);
          strip(at(m, b), at(m, b + rng.range(0.28, 0.88)), 0.16, i % 2 ? oxide : iron, 0.062 + i * 0.018);
        }
      }
    }
    if (park) {
      // A pair of irregular planting beds spill out past the central arboretum.
      for (const s of [-1, 1]) {
        let u = s * rng.range(1.75, 2.5),
          v = rng.range(-3, -1);
        for (let j = 0; j < 7; j++) {
          const a = u + rng.range(-0.45, 0.55),
            b = v + rng.range(0.45, 1.17);
          strip(at(u, v), at(a, b), 0.73, algae);
          strip(at(u - 0.28 * s, v), at(a - 0.28 * s, b), 0.096, concrete, 0.069);
          for (let i = 0; i < 5; i++) {
            const wx = a + rng.range(-0.21, 0.56) * s,
              wz = b + rng.range(-0.25, 0.25);
            shard(
              at(wx, wz),
              rng.range(0.12, 0.36),
              rng.range(0.19, 0.65),
              j % 2 ? moss : algae,
              i % 3 ? reed : silica,
              s * 0.21
            );
          }
          u = a;
          v = b;
        }
      }
    }
    if (sacred) {
      for (let i = 0; i < 6; i++) {
        const a = rng.range(0.31, 3.51) * side,
          b = rng.range(-3.2, -1.57);
        const p = at(a, b),
          q = at(a + rng.range(0.13, 0.69), b + rng.range(0.14, 0.47));
        strip(p, q, rng.range(0.38, 0.78), i % 2 ? concrete : alloy);
        if (i % 2) shard(p, 0.24, rng.range(0.27, 0.61), iron, kind === 'shrine' ? gold : silica, 0.13);
      }
    }
    if (kind === 'gateway') {
      for (const r of [-1.51, 1.51]) {
        strip(at(r, -0.45), at(r, 4.67), 0.23, concrete, 0.04, true);
        strip(at(r, -0.33), at(r, 3.82), 0.08, alloy, 0.073, true);
      }
      return;
    }
    let from: XZ = [x, z];
    for (let i = 0; i < approach.length; i++) {
      const k = approach[i],
        to: XZ = [((k % n) + 0.5) * TILE_SIZE, (Math.floor(k / n) + 0.5) * TILE_SIZE];
      const dx = to[0] - from[0],
        dz = to[1] - from[1],
        d = Math.hypot(dx, dz);
      if (d < 0.01) continue;
      const cross = (r: number, t: number): XZ => [from[0] + dx * t + (dz * r) / d, from[1] + dz * t - (dx * r) / d];
      if (track) {
        for (const r of [-0.49, 0.49]) {
          strip(cross(r, 0), cross(r, 1), 0.237, solar ? cement : rubber);
          if (rng.next() > 0.26) strip(cross(r, 0.08), cross(r, 0.81), 0.072, solar ? chalk : oxide, 0.06);
        }
      } else if (power) {
        const a = cross(0, 0),
          b = cross(0, 1);
        strip(a, b, 0.46, alloy);
        strip(a, b, 0.104, solar ? algae : gold, 0.065);
        strip(cross(-0.27, 0.62), cross(0.27, 0.62), 0.19, concrete, 0.077);
      } else if (i < 6) {
        for (let j = 0; j < 3; j++) {
          if (i > 1 && rng.next() < 0.28) continue;
          const r = rng.range(0.33, 0.59),
            t = (j + 0.45) / 3;
          strip(cross(-r, t), cross(r, t), park ? 0.33 : sacred ? 0.44 : 0.174, park || sacred ? chalk : concrete);
        }
      }
      from = to;
    }
  }
  return draw;
}
