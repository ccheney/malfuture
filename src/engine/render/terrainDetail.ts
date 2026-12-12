import { SeededRNG, clamp } from '../math.js';

/** Seamless world-space material masks, shared across maps and GL restores.
 * R: broken washes. G: chipped fissures with a sunward lip.
 * B: faceted gravel and grit. A: tapered blades and wind-combed fibers.
 * Signed details use neutral gray so mip filtering fades to the ground colour. */
export const TERRAIN_DETAIL_SIZE = 512;
let cached: Uint8Array | undefined;

export function terrainDetailPixels(): Uint8Array {
  if (cached) return cached;
  const n = TERRAIN_DETAIL_SIZE,
    mask = n - 1,
    rng = new SeededRNG(0x73559);
  const pixels = new Uint8Array(n * n * 4);
  function field(period: number) {
    const grid = new Float32Array(period * period);
    for (let i = 0; i < grid.length; i++) grid[i] = rng.next();
    const k = period - 1;
    return (x: number, z: number) => {
      const u = (x * period) / n,
        v = (z * period) / n;
      const ix = Math.floor(u),
        iy = Math.floor(v);
      const x1 = ix & k,
        x2 = (ix + 1) & k,
        y1 = (iy & k) * period,
        y2 = ((iy + 1) & k) * period;
      const f = u - ix,
        g = v - iy;
      const a = f * f * (3 - 2 * f),
        b = g * g * (3 - 2 * g);
      return (
        (grid[x1 + y1] * (1 - a) + grid[x2 + y1] * a) * (1 - b) + (grid[x1 + y2] * (1 - a) + grid[x2 + y2] * a) * b
      );
    };
  }
  const large = field(8),
    medium = field(16),
    small = field(32),
    micro = field(128);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const k = 4 * (y * n + x);
      const dx = (medium(x, y) - 0.5) * 22 + (small(y, x) - 0.5) * 8;
      const dz = (medium(y, x) - 0.5) * 20 + (small(x, y) - 0.5) * 10;
      const base =
        large(x + dx, y + dz) * 0.53 +
        medium(y + dz, x - dx) * 0.24 +
        small(x + dx, y + dz) * 0.15 +
        micro(x, y) * 0.08;
      pixels[k] = clamp(128 + (base - 0.5) * 323, 0, 255);
      pixels[k + 1] = 128;
      pixels[k + 2] = 128 + (rng.next() - 0.5) * 36;
      pixels[k + 3] = 128;
    }
  function dab(x: number, y: number, channel: number, value: number) {
    const at = ((y & mask) * n + (x & mask)) * 4 + channel;
    pixels[at] = value;
  }
  // Small branching faults. The two banks are offset by one texel, instead
  // of a repeated outline around every cell.
  function crack(x: number, y: number, a: number, steps: number, branch: boolean) {
    for (let i = 0; i < steps; i++) {
      a += rng.range(-0.85, 0.85);
      const dx = Math.cos(a),
        dz = Math.sin(a),
        length = rng.range(2, 11);
      const contrast = Math.min(1, (steps - i) * 0.28);
      for (let s = 0; s < length; s += 0.65) {
        const px = Math.floor(x + s * dx),
          py = Math.floor(y + s * dz);
        dab(px + 1, py - 1, 1, 128 + 48 * contrast);
        dab(px, py, 1, 128 - 111 * contrast);
      }
      x += dx * length;
      y += dz * length;
      if (branch && rng.next() < 0.22) crack(x, y, a + (rng.next() < 0.5 ? -1.13 : 1.13), 4, false);
    }
  }
  for (let j = 0; j < 55; j++)
    crack(rng.next() * n, rng.next() * n, rng.next() * 6.28, 6 + ((rng.next() * 13) | 0), true);
  // Lenses of shale. The flecks are grouped into alluvial fans. Larger shards
  // have a dark cut face, a pale bevel and a short cast shadow.
  for (let j = 0; j < 183; j++) {
    const cx = rng.next() * n,
      cy = rng.next() * n,
      heading = rng.range(-1.3, 1.3);
    const dx = Math.cos(heading),
      dz = Math.sin(heading);
    const size = rng.range(0.6, 1.55);
    for (let i = 0; i < 24; i++) {
      const f = i / 24,
        along = rng.range(-1, 1) * (6 + f * 38),
        cross = rng.range(-1, 1) * (4 + f * 14);
      const x = Math.floor(cx + dx * along + dz * cross),
        y = Math.floor(cy + dz * along - dx * cross);
      const radius = (1 - f) ** 3 * size * rng.range(1.5, 5.8) + 0.56;
      if (radius < 1.2) {
        dab(x, y, 2, rng.next() < 0.52 ? 67 : 187);
        continue;
      }
      const skew = rng.range(-0.4, 0.4);
      for (let v = -Math.ceil(radius); v <= radius; v++)
        for (let u = -Math.ceil(radius); u <= radius; u++) {
          const h = (u * dx + v * dz) / radius,
            l = (v * dx - u * dz) / (radius * 0.63);
          const d = Math.max(Math.abs(h), Math.abs(l), Math.abs(h + skew * l) * 0.69 + Math.abs(l) * 0.64);
          if (d > 1) continue;
          dab(x + u - 1, y + v + 1, 2, 52);
          dab(x + u, y + v, 2, d > 0.8 ? 54 : u - v > radius * 0.28 ? 235 : u - v < -0.35 * radius ? 95 : 174);
        }
    }
  }
  // Distinct strokes, from a common root, with the tips swept in the wind.
  for (let j = 0; j < 155; j++) {
    const cx = rng.next() * n,
      cy = rng.next() * n,
      drift = rng.range(-0.75, 0.55);
    for (let i = 0; i < 14; i++) {
      const x = cx + rng.range(-21, 21),
        y = cy + rng.range(-9, 9),
        span = rng.range(2, 9);
      for (let b = 0; b < 4; b++) {
        const length = span * rng.range(0.52, 1.2),
          lean = drift + rng.range(-0.8, 0.8);
        for (let d = 0; d < length; d += 0.72) {
          const u = Math.floor(x + d * lean + 0.028 * d * d),
            v = Math.floor(y - d);
          dab(u - 1, v + 1, 3, 55);
          dab(u, v, 3, 86 + (161 * d) / length);
        }
      }
    }
  }
  cached = pixels;
  return pixels;
}
