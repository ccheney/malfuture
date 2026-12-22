import { SeededRNG, clamp } from '../math.js';
import { terrainDetailPixels, TERRAIN_DETAIL_SIZE } from './terrainDetail.js';

/**
 * Hand-inked ground art, baked once and tiled across every map.
 *
 * Ink is stored as a signed distance to the edge of each stroke, so a line keeps a crisp nib at any
 * zoom and the shader can press harder or lift off without fading it to grey. Painted stones, chips and
 * tone plates are flat values around neutral gray, which filter back to the ground colour far away.
 *
 *   layer      R                  G                  B                 A
 *   GRAIN      washes             fissures           gravel            blades  (see terrainDetail.ts)
 *   REGIONS    hollow distance    deposit distance   contour strokes   nib pressure
 *   SOIL       dry cracks         hatching           stones            tone plates
 *   TURF       dark blades        bright blades      leaf clumps       tone plates
 *   PAVEMENT   fractures          slab seams         chips             repairs and stains
 *   ROCK       bedding lines      hatching           cut facets        strata tone
 */
export const TERRAIN_INK_SIZE = 1024;
export const TERRAIN_INK_LAYERS = 6;
/** World units covered by one tile of the REGIONS, SOIL, TURF, PAVEMENT and ROCK layers. */
export const TERRAIN_INK_SPAN = { regions: 112, soil: 30, turf: 24, pavement: 40, rock: 22 } as const;
/** Ink distance that reaches full black or full white, in texels. Region distances reach much farther. */
export const INK_REACH = 12;
export const REGION_REACH = 40;

const N = TERRAIN_INK_SIZE;
const MASK = N - 1;
const TAU = Math.PI * 2;

type Field = (x: number, y: number) => number;

class Plate {
  readonly data = new Uint8Array(N * N * 4);
  readonly rng: SeededRNG;
  constructor(seed: number, fill: readonly [number, number, number, number]) {
    this.rng = new SeededRNG(seed);
    const pixel = new Uint32Array(this.data.buffer);
    pixel.fill(new Uint32Array(Uint8Array.from(fill).buffer)[0]);
  }

  /** One tapered segment of ink. Overlapping strokes keep the nearest edge. */
  segment(ch: number, ax: number, ay: number, bx: number, by: number, wa: number, wb: number): void {
    const { data } = this;
    const pad = Math.max(wa, wb) + INK_REACH;
    const x0 = Math.floor(Math.min(ax, bx) - pad),
      x1 = Math.ceil(Math.max(ax, bx) + pad);
    const y0 = Math.floor(Math.min(ay, by) - pad),
      y1 = Math.ceil(Math.max(ay, by) + pad);
    const dx = bx - ax,
      dy = by - ay;
    const inv = 1 / Math.max(dx * dx + dy * dy, 1e-6);
    const scale = 127 / INK_REACH;
    for (let y = y0; y <= y1; y++) {
      const row = (y & MASK) * N;
      const ey = y - ay;
      for (let x = x0; x <= x1; x++) {
        const ex = x - ax;
        let t = (ex * dx + ey * dy) * inv;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = ex - dx * t,
          qy = ey - dy * t;
        const v = 128 + (wa + (wb - wa) * t - Math.sqrt(qx * qx + qy * qy)) * scale;
        const i = (row + (x & MASK)) * 4 + ch;
        if (v > data[i]) data[i] = v > 255 ? 255 : v;
      }
    }
  }

  /** A pen stroke that swells near its first third and lifts off at both ends. */
  stroke(ch: number, points: readonly (readonly [number, number])[], width: number, lift = 0.8): void {
    const last = points.length - 1;
    const nib = (i: number) => {
      const t = i / last;
      return width * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.75) - lift * Math.abs(2 * t - 1) ** 3;
    };
    for (let i = 0; i < last; i++) {
      const [ax, ay] = points[i],
        [bx, by] = points[i + 1];
      this.segment(ch, ax, ay, bx, by, nib(i), nib(i + 1));
    }
  }

  /** A crack: long straight runs, hard turns, thick at the root, splitting into thinner branches. */
  crack(ch: number, x: number, y: number, heading: number, runs: number, step: number, width: number): void {
    const { rng } = this;
    let a = heading,
      w = width * 0.45;
    for (let i = 0; i < runs; i++) {
      a = heading + rng.range(-0.95, 0.95);
      const length = step * rng.range(0.4, 1.35);
      const nx = x + Math.cos(a) * length,
        ny = y + Math.sin(a) * length;
      const t = (i + 1) / runs;
      const next = i === runs - 1 ? -0.9 : width * (1 - t * 0.85) * rng.range(0.62, 1.25);
      this.segment(ch, x, y, nx, ny, w, next);
      if (width > 1.3 && i > 0 && rng.next() < 0.42) {
        const side = rng.next() < 0.5 ? -1 : 1;
        this.crack(ch, nx, ny, a + side * rng.range(0.7, 1.3), 2 + ((rng.next() * 3) | 0), step * 0.6, width * 0.55);
      }
      x = nx;
      y = ny;
      w = next;
    }
  }

  /** A comb of parallel strokes that shorten toward the ends of the patch. */
  hatch(ch: number, x: number, y: number, angle: number, count: number, gap: number, length: number, width: number) {
    const { rng } = this;
    const dx = Math.cos(angle),
      dy = Math.sin(angle);
    for (let i = 0; i < count; i++) {
      const f = (i + 0.5) / count;
      const reach = length * (0.45 + 0.55 * Math.sin(Math.PI * f)) * rng.range(0.72, 1.12);
      const along = (i - count / 2) * gap + rng.range(-0.18, 0.18) * gap;
      const slip = rng.range(-0.16, 0.16) * length;
      const sx = x - dy * along + dx * slip,
        sy = y + dx * along + dy * slip;
      const bow = rng.range(-0.05, 0.05) * reach;
      this.stroke(
        ch,
        [
          [sx - (dx * reach) / 2, sy - (dy * reach) / 2],
          [sx - dy * bow, sy + dx * bow],
          [sx + (dx * reach) / 2, sy + (dy * reach) / 2],
        ],
        width * rng.range(0.7, 1.15)
      );
    }
  }

  /** Fill a convex shape with flat paint. `side` clips it to one half, for a lit or shaded cut. */
  facet(ch: number, x: number, y: number, shape: Shape, grow: number, value: number, side?: Cut): void {
    const { data } = this;
    const reach = shape.radius * 1.5 + grow + 1.5;
    const x0 = Math.floor(x - reach),
      x1 = Math.ceil(x + reach);
    const y0 = Math.floor(y - reach),
      y1 = Math.ceil(y + reach);
    const { nx, ny, d } = shape;
    for (let py = y0; py <= y1; py++) {
      const row = (py & MASK) * N;
      for (let px = x0; px <= x1; px++) {
        const u = px - x,
          v = py - y;
        let far = side ? u * side[0] + v * side[1] + side[2] + grow : -1e9;
        for (let k = 0; k < d.length && far < 0.5 + grow; k++) far = Math.max(far, u * nx[k] + v * ny[k] - d[k]);
        const cover = 0.5 + grow - far;
        if (cover <= 0) continue;
        const i = (row + (px & MASK)) * 4 + ch;
        data[i] += (value - data[i]) * (cover > 1 ? 1 : cover);
      }
    }
  }

  shape(radius: number, squash = 0.72): Shape {
    const { rng } = this;
    const sides = 5 + ((rng.next() * 3) | 0);
    const turn = rng.next() * TAU,
      lean = rng.next() * Math.PI;
    const nx: number[] = [],
      ny: number[] = [],
      d: number[] = [];
    for (let i = 0; i < sides; i++) {
      const a = turn + ((i + rng.range(-0.28, 0.28)) / sides) * TAU;
      nx.push(Math.cos(a));
      ny.push(Math.sin(a));
      const along = Math.abs(Math.cos(a - lean));
      d.push(radius * (squash + (1 - squash) * along) * rng.range(0.82, 1.12));
    }
    return { radius, nx, ny, d };
  }

  /** A stone with a cast shadow, an ink outline, a dark cut and a sunlit top. */
  stone(ch: number, x: number, y: number, radius: number, ink: number): void {
    const shape = this.shape(radius);
    const turn = this.rng.range(-0.35, 0.35);
    this.facet(ch, x - radius * 0.42 - 1, y - radius * 0.3 - 0.6, shape, ink * 0.4, 72);
    this.facet(ch, x, y, shape, ink, 14);
    this.facet(ch, x, y, shape, 0, 112);
    this.facet(ch, x, y, shape, 0, 172, [-0.9 + turn, -0.44 - turn, -radius * 0.34]);
    this.facet(ch, x, y, shape, -0.4, 236, [-0.9 + turn, -0.44 - turn, radius * 0.16]);
  }
}

interface Shape {
  radius: number;
  nx: number[];
  ny: number[];
  d: number[];
}
type Cut = readonly [number, number, number];

/** Periodic value noise. `period` is a power of two and counts lattice cells across the tile. */
function lattice(rng: SeededRNG, period: number, size = N): Field {
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i++) grid[i] = rng.next();
  const k = period - 1,
    scale = period / size;
  return (x, y) => {
    const u = x * scale,
      v = y * scale;
    const ix = Math.floor(u),
      iy = Math.floor(v);
    const f = u - ix,
      g = v - iy;
    const a = f * f * (3 - 2 * f),
      b = g * g * (3 - 2 * g);
    const y1 = (iy & k) * period,
      y2 = ((iy + 1) & k) * period;
    const x1 = ix & k,
      x2 = (ix + 1) & k;
    const top = grid[x1 + y1] + (grid[x2 + y1] - grid[x1 + y1]) * a;
    const bottom = grid[x1 + y2] + (grid[x2 + y2] - grid[x1 + y2]) * a;
    return top + (bottom - top) * b;
  };
}

/** Jittered cells. Calls `visit` with the texel, its cell and a random value that belongs to the cell. */
function cells(
  rng: SeededRNG,
  across: number,
  size: number,
  visit: (i: number, cx: number, cy: number, r: number) => void
) {
  const px = new Float32Array(across * across),
    py = new Float32Array(across * across),
    pr = new Float32Array(across * across);
  for (let i = 0; i < px.length; i++) {
    px[i] = rng.range(0.08, 0.92);
    py[i] = rng.range(0.08, 0.92);
    pr[i] = rng.next();
  }
  // Walk one lattice square at a time, so that its nine candidate points are looked up only once.
  const scale = across / size;
  const start = (cell: number) => Math.ceil(cell / scale);
  const nx = new Float64Array(9),
    ny = new Float64Array(9),
    nr = new Float64Array(9);
  for (let iy = 0; iy < across; iy++)
    for (let ix = 0; ix < across; ix++) {
      for (let k = 0; k < 9; k++) {
        const ox = ix - 1 + (k % 3),
          oy = iy - 1 + ((k / 3) | 0);
        const c = ((oy + across) % across) * across + ((ox + across) % across);
        nx[k] = ox + px[c];
        ny[k] = oy + py[c];
        nr[k] = pr[c];
      }
      for (let y = start(iy); y < start(iy + 1); y++)
        for (let x = start(ix); x < start(ix + 1); x++) {
          const u = x * scale,
            v = y * scale;
          let best = 1e9,
            near = 0;
          for (let k = 0; k < 9; k++) {
            const dx = nx[k] - u,
              dy = ny[k] - v;
            const dist = dx * dx + dy * dy;
            if (dist < best) {
              best = dist;
              near = k;
            }
          }
          visit(y * size + x, nx[near] / scale, ny[near] / scale, nr[near]);
        }
    }
}

/** Signed distance to the border of a tiling mask, in texels, positive inside. */
function borderDistance(mask: Uint8Array, size: number, reach: number): Float32Array {
  const far = reach * reach * 4;
  const line = new Float32Array(size + 2 * reach),
    hull = new Int32Array(size + 2 * reach),
    cut = new Float32Array(size + 2 * reach + 1);
  const pass = (grid: Float32Array, start: number, step: number) => {
    const count = line.length;
    for (let i = 0; i < count; i++) line[i] = grid[start + ((i - reach + size) % size) * step];
    let k = 0;
    hull[0] = 0;
    cut[0] = -1e9;
    cut[1] = 1e9;
    for (let q = 1; q < count; q++) {
      let s = 0;
      for (;;) {
        const p = hull[k];
        s = (line[q] + q * q - line[p] - p * p) / (2 * (q - p));
        if (s > cut[k] || k === 0) break;
        k--;
      }
      if (s <= cut[k]) s = cut[k];
      k++;
      hull[k] = q;
      cut[k] = s;
      cut[k + 1] = 1e9;
    }
    k = 0;
    for (let q = reach; q < size + reach; q++) {
      while (cut[k + 1] < q) k++;
      const p = hull[k];
      grid[start + (q - reach) * step] = (q - p) ** 2 + line[p];
    }
  };
  const measure = (want: number) => {
    const grid = new Float32Array(size * size);
    for (let i = 0; i < grid.length; i++) grid[i] = mask[i] === want ? 0 : far;
    for (let x = 0; x < size; x++) pass(grid, x, size);
    for (let y = 0; y < size; y++) pass(grid, y * size, 1);
    return grid;
  };
  const outside = measure(1),
    inside = measure(0);
  const out = new Float32Array(size * size);
  for (let i = 0; i < out.length; i++) {
    out[i] = mask[i] ? Math.sqrt(inside[i]) - 0.5 : 0.5 - Math.sqrt(outside[i]);
  }
  return out;
}

/** Round off the stair steps of a distance field without moving its border. */
function soften(src: Float32Array, size: number): Float32Array {
  const mid = new Float32Array(src.length),
    out = new Float32Array(src.length);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const row = y * size;
      const l = row + ((x + size - 1) % size),
        r = row + ((x + 1) % size);
      mid[row + x] = (src[l] + 2 * src[row + x] + src[r]) * 0.25;
    }
  for (let y = 0; y < size; y++) {
    const up = ((y + size - 1) % size) * size,
      down = ((y + 1) % size) * size;
    for (let x = 0; x < size; x++) out[y * size + x] = (mid[up + x] + 2 * mid[y * size + x] + mid[down + x]) * 0.25;
  }
  return out;
}

/** Write a half-size field into one channel at full size. */
function upsample(src: Float32Array, size: number, plate: Plate, ch: number, scale: number): void {
  const step = size / N;
  for (let y = 0; y < N; y++) {
    const v = y * step,
      y0 = Math.floor(v),
      g = v - y0;
    const a = y0 * size,
      b = ((y0 + 1) % size) * size;
    for (let x = 0; x < N; x++) {
      const u = x * step,
        x0 = Math.floor(u),
        f = u - x0,
        x1 = (x0 + 1) % size;
      const top = src[a + x0] + (src[a + x1] - src[a + x0]) * f;
      const bottom = src[b + x0] + (src[b + x1] - src[b + x0]) * f;
      plate.data[(y * N + x) * 4 + ch] = clamp(128 + (top + (bottom - top) * g) * scale, 0, 255);
    }
  }
}

/** Patches with chiselled borders: smooth noise, read partly through angular cells. */
function chiselled(rng: SeededRNG, across: number, level: number, cut: number): Float32Array {
  const size = N / 2;
  const broad = lattice(rng, 4, size),
    middle = lattice(rng, 8, size),
    small = lattice(rng, 32, size);
  const height = (x: number, y: number) => broad(x, y) * 0.46 + middle(x + 13, y + 57) * 0.41 + small(x, y) * 0.13;
  const mask = new Uint8Array(size * size);
  cells(rng, across, size, (i, cx, cy, r) => {
    const x = i % size,
      y = (i / size) | 0;
    const h = height(x, y) * (1 - cut) + height(cx, cy) * cut + (r - 0.5) * 0.05 * cut;
    mask[i] = h > level ? 1 : 0;
  });
  return soften(soften(borderDistance(mask, size, REGION_REACH / 2 + 4), size), size);
}

function regions(): Uint8Array {
  const plate = new Plate(0x5a17, [128, 128, 0, 128]);
  const { rng } = plate;
  const size = N / 2;
  const hollow = chiselled(rng, 72, 0.575, 0.62),
    deposit = chiselled(rng, 56, 0.55, 0.5);
  // The half-size field is measured in its own texels, so double it back to full-size texels.
  upsample(hollow, size, plate, 0, (127 / REGION_REACH) * 2);
  upsample(deposit, size, plate, 1, (127 / REGION_REACH) * 2);
  // Long rills run with the land, in loose families that share a heading.
  const flow = lattice(rng, 4),
    bend = lattice(rng, 8);
  for (let j = 0; j < 46; j++) {
    const cx = rng.next() * N,
      cy = rng.next() * N;
    const lines = 2 + ((rng.next() * 3) | 0);
    for (let l = 0; l < lines; l++) {
      let x = cx + rng.range(-46, 46),
        y = cy + l * rng.range(11, 19);
      const points: [number, number][] = [];
      const steps = 6 + ((rng.next() * 7) | 0);
      for (let i = 0; i <= steps; i++) {
        points.push([x, y]);
        const a = (flow(x, y) - 0.5) * 3.4 + (bend(x, y) - 0.5) * 2.2;
        x += Math.cos(a) * 13;
        y += Math.sin(a) * 13;
      }
      plate.stroke(2, points, rng.range(0.9, 2.1), 1.4);
    }
  }
  const press = lattice(rng, 16),
    fine = lattice(rng, 64);
  for (let i = 0; i < N * N; i++) {
    const x = i & MASK,
      y = i >> 10;
    plate.data[i * 4 + 3] = clamp(128 + (press(x, y) * 0.7 + fine(x, y) * 0.3 - 0.5) * 420, 0, 255);
  }
  return plate.data;
}

/** Flat tones that change at angular borders, in a few distinct steps around neutral. */
function tonePlates(plate: Plate, across: number, tones: readonly number[], merge: number): void {
  const { rng, data } = plate;
  const drift = lattice(rng, 8);
  cells(rng, across, N, (i, cx, cy, r) => {
    const v = drift(cx, cy) * merge + r * (1 - merge);
    data[i * 4 + 3] = tones[Math.min(tones.length - 1, Math.floor(clamp((v - 0.18) / 0.64, 0, 0.999) * tones.length))];
  });
}

function soil(): Uint8Array {
  const plate = new Plate(0x50f1, [0, 0, 128, 128]);
  const { rng } = plate;
  tonePlates(plate, 26, [104, 128, 128, 128, 150], 0.72);
  const crowd = lattice(rng, 8);
  // Dry cracks gather in beds and leave open ground between them.
  for (let j = 0; j < 86; j++) {
    const x = rng.next() * N,
      y = rng.next() * N;
    if (crowd(x, y) < 0.46) continue;
    plate.crack(0, x, y, rng.next() * TAU, 3 + ((rng.next() * 5) | 0), 26, rng.range(1.3, 3.1));
  }
  for (let j = 0; j < 74; j++) {
    const x = rng.next() * N,
      y = rng.next() * N;
    plate.hatch(1, x, y, 0.62 + rng.range(-0.3, 0.3), 5 + ((rng.next() * 7) | 0), 9.5, rng.range(22, 44), 1.9);
  }
  // Clusters of stones, one or two large ones with chips thrown around them.
  for (let j = 0; j < 58; j++) {
    const cx = rng.next() * N,
      cy = rng.next() * N;
    const big = rng.range(5, 13);
    plate.stone(2, cx, cy, big, 1.9);
    const chips = 2 + ((rng.next() * 6) | 0);
    for (let i = 0; i < chips; i++) {
      const a = rng.next() * TAU,
        r = big * rng.range(1.5, 4.4);
      plate.stone(2, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.7, rng.range(1.6, big * 0.5), 1.3);
    }
  }
  return plate.data;
}

function turf(): Uint8Array {
  const plate = new Plate(0x7a2f, [0, 0, 128, 128]);
  const { rng } = plate;
  tonePlates(plate, 34, [106, 128, 128, 150], 0.66);
  const crowd = lattice(rng, 8);
  // Blades point away from the default camera, along -X -Z, so they stand up on screen.
  const blade = (ch: number, x: number, y: number, lean: number, length: number, width: number) => {
    const a = -2.356 + lean;
    const bend = lean * 0.5 + rng.range(-0.12, 0.12);
    const mx = x + Math.cos(a) * length * 0.55,
      my = y + Math.sin(a) * length * 0.55;
    plate.segment(ch, x, y, mx, my, width * 0.55, width);
    plate.segment(
      ch,
      mx,
      my,
      mx + Math.cos(a + bend) * length * 0.5,
      my + Math.sin(a + bend) * length * 0.5,
      width,
      -0.9
    );
  };
  // Swathes combed by the wind: short strokes in a loose band, dark behind and bright in front.
  for (let j = 0; j < 118; j++) {
    const cx = rng.next() * N,
      cy = rng.next() * N;
    const thick = crowd(cx, cy);
    if (thick < 0.38) continue;
    const heading = 0.785 + rng.range(-0.5, 0.5),
      wind = rng.range(-0.5, 0.5);
    const count = 7 + ((rng.next() * 15 * thick) | 0);
    for (let i = 0; i < count; i++) {
      const along = (i - count / 2) * rng.range(4.5, 8.5),
        across = rng.range(-13, 13);
      const x = cx + Math.cos(heading) * across - Math.sin(heading) * along,
        y = cy + Math.sin(heading) * across + Math.cos(heading) * along;
      const length = rng.range(8, 19);
      const lean = wind + rng.range(-0.22, 0.22);
      if (rng.next() < 0.62) blade(0, x, y, lean, length, 1.35);
      else blade(1, x, y, lean, length, 1.35);
    }
  }
  // A few full tussocks, each a wide fan with bright tips.
  for (let j = 0; j < 46; j++) {
    const x = rng.next() * N,
      y = rng.next() * N;
    const size = rng.range(17, 31),
      blades = 7 + ((rng.next() * 5) | 0);
    for (let i = 0; i < blades; i++) {
      const lean = -1.05 + (2.1 * i) / (blades - 1) + rng.range(-0.1, 0.1);
      const length = size * (1 - Math.abs(lean) * 0.3) * rng.range(0.75, 1.1);
      const dx = -lean * 2.6;
      blade(i % 3 === 1 ? 1 : 0, x - dx, y + dx, lean, length, 1.7);
    }
  }
  // Low clumps of leaves with a lit crown.
  for (let j = 0; j < 120; j++) {
    const cx = rng.next() * N,
      cy = rng.next() * N;
    if (crowd(cx, cy) > 0.56) continue;
    const leaves = 3 + ((rng.next() * 4) | 0);
    for (let i = 0; i < leaves; i++) {
      const a = rng.next() * TAU,
        r = rng.range(2, 12);
      plate.stone(2, cx + Math.cos(a) * r, cy + Math.sin(a) * r, rng.range(2.5, 6), 1.1);
    }
  }
  return plate.data;
}

function pavement(): Uint8Array {
  const plate = new Plate(0x9c33, [0, 0, 128, 128]);
  const { rng, data } = plate;
  const drift = lattice(rng, 4),
    edge = lattice(rng, 32);
  // Worn cement in three flat tones. Each border wanders like a watermark.
  for (let i = 0; i < N * N; i++) {
    const x = i & MASK,
      y = i >> 10;
    const v = drift(x, y) * 0.86 + edge(x, y) * 0.14;
    data[i * 4 + 3] = v > 0.6 ? 146 : v < 0.38 ? 110 : 128;
  }
  // Cast slabs on a 128-texel grid. Some joints are missing, so neighbours read as one long slab.
  const grid = 128;
  for (let gy = 0; gy < N / grid; gy++)
    for (let gx = 0; gx < N / grid; gx++) {
      for (let axis = 0; axis < 2; axis++) {
        if (rng.next() < 0.3) continue;
        const x = gx * grid,
          y = gy * grid;
        const points: [number, number][] = [];
        const from = rng.range(-5, 14),
          to = grid - rng.range(-5, 14);
        for (let i = 0; i <= 5; i++) {
          const along = from + ((to - from) * i) / 5,
            off = rng.range(-1.1, 1.1);
          points.push(axis ? [x + off, y + along] : [x + along, y + off]);
        }
        plate.stroke(1, points, rng.range(1.9, 3.3), 1.2);
      }
      const tone = rng.next();
      // A few slabs were recast later, in a slightly different mix.
      if (tone < 0.16) {
        const w = grid * (rng.next() < 0.5 ? 1 : 0.5);
        const lift = tone < 0.08 ? 14 : -14;
        for (let y = 2; y < grid - 2; y++)
          for (let x = 2; x < w - 2; x++) {
            const i = (((gy * grid + y) & MASK) * N + ((gx * grid + x) & MASK)) * 4 + 3;
            data[i] = clamp(data[i] + lift, 0, 255);
          }
      }
    }
  for (let j = 0; j < 30; j++) {
    const x = Math.round(rng.next() * 8) * grid + rng.range(-10, 10),
      y = rng.next() * N;
    const swap = rng.next() < 0.5;
    plate.crack(0, swap ? y : x, swap ? x : y, rng.next() * TAU, 4 + ((rng.next() * 5) | 0), 34, rng.range(1.4, 3.3));
  }
  // Short hatching where a corner has settled, plus chips broken off the joints.
  for (let j = 0; j < 22; j++) {
    const x = ((rng.next() * 8) | 0) * grid,
      y = ((rng.next() * 8) | 0) * grid;
    plate.hatch(1, x + 22, y + 22, -0.785, 6, 8, 34, 1.5);
  }
  for (let j = 0; j < 54; j++) {
    const joint = ((rng.next() * 8) | 0) * grid + rng.range(-4, 4),
      along = rng.next() * N;
    const swap = rng.next() < 0.5;
    const x = swap ? along : joint,
      y = swap ? joint : along;
    const r = rng.range(3, 10);
    const pit = plate.shape(r, 0.55);
    plate.facet(2, x, y, pit, 1.4, 34);
    plate.facet(2, x, y, pit, 0, 92);
    plate.facet(2, x, y, pit, 0, 214, [-0.9, -0.44, r * 0.42]);
    for (let i = 0; i < 3; i++) {
      const a = rng.next() * TAU;
      plate.stone(2, x + Math.cos(a) * r * 2.2, y + Math.sin(a) * r * 2.2, rng.range(1.2, 2.8), 0.9);
    }
  }
  return plate.data;
}

function rock(): Uint8Array {
  const plate = new Plate(0xb0c5, [0, 0, 128, 128]);
  const { rng, data } = plate;
  const sway = lattice(rng, 4),
    rough = lattice(rng, 32);
  // Beds run along U. V is height, so every bed and its tone wraps once per tile.
  const beds: { y: number; tone: number }[] = [];
  let y = 0;
  while (y < N - 26) {
    beds.push({ y, tone: [100, 122, 128, 142, 160][(rng.next() * 5) | 0] });
    y += rng.range(24, 92);
  }
  const lift = (x: number, v: number) => (sway(x, v) - 0.5) * 58 + (rough(x, v) - 0.5) * 15;
  for (let i = 0; i < N * N; i++) {
    const v = ((i >> 10) + lift(i & MASK, i >> 10) + N) % N;
    let k = beds.length - 1;
    while (k > 0 && beds[k].y > v) k--;
    data[i * 4 + 3] = beds[k].tone;
  }
  for (const bed of beds) {
    let x = rng.range(0, 120);
    const end = x + N - 40;
    while (x < end) {
      const span = rng.range(70, 330);
      const points: [number, number][] = [];
      for (let i = 0; i <= 10; i++) {
        const u = x + (span * i) / 10;
        // Solve v + lift(u, v) = bed.y with two steps, which is ample for this gentle sway.
        let v = bed.y - lift(u, bed.y);
        v = bed.y - lift(u, v);
        points.push([u, v]);
      }
      plate.stroke(0, points, rng.range(1.5, 3.9), 1);
      x += span + rng.range(12, 90);
    }
  }
  for (let j = 0; j < 40; j++) {
    plate.crack(0, rng.next() * N, rng.next() * N, 1.57 + rng.range(-0.4, 0.4), 3 + ((rng.next() * 3) | 0), 24, 2.4);
  }
  for (let j = 0; j < 90; j++) {
    const x = rng.next() * N,
      v = rng.next() * N;
    plate.hatch(1, x, v, 1.32 + rng.range(-0.2, 0.2), 6 + ((rng.next() * 9) | 0), 9, rng.range(28, 62), 1.9);
  }
  for (let j = 0; j < 130; j++) {
    const x = rng.next() * N,
      v = rng.next() * N,
      r = rng.range(3, 14);
    const chip = plate.shape(r, 0.5);
    plate.facet(2, x, v, chip, 1.3, 40);
    plate.facet(2, x, v, chip, 0, rng.next() < 0.6 ? 205 : 90);
    plate.facet(2, x, v, chip, 0, 238, [0, -1, r * 0.28]);
  }
  return data;
}

/** Double the original masks so that they share the array. */
function grain(): Uint8Array {
  const src = terrainDetailPixels(),
    half = TERRAIN_DETAIL_SIZE;
  const out = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    const y0 = y >> 1,
      y1 = y & 1 ? (y0 + 1) % half : y0;
    for (let x = 0; x < N; x++) {
      const x0 = x >> 1,
        x1 = x & 1 ? (x0 + 1) % half : x0;
      const a = (y0 * half + x0) * 4,
        b = (y0 * half + x1) * 4,
        c = (y1 * half + x0) * 4,
        d = (y1 * half + x1) * 4;
      const o = (y * N + x) * 4;
      for (let k = 0; k < 4; k++) out[o + k] = (src[a + k] + src[b + k] + src[c + k] + src[d + k] + 2) >> 2;
    }
  }
  return out;
}

let cached: Uint8Array | undefined;

/** All layers in one block, ready for a single `texImage3D`. Kept for GL restores. */
export function terrainInkPixels(): Uint8Array {
  if (cached) return cached;
  const layers = [grain, regions, soil, turf, pavement, rock];
  const out = new Uint8Array(N * N * 4 * layers.length);
  layers.forEach((layer, i) => out.set(layer(), i * N * N * 4));
  cached = out;
  return out;
}
