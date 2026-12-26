import { SeededRNG, clamp } from '../math.js';
import { lattice, Plate, TERRAIN_INK_LAYERS, TERRAIN_INK_SIZE } from './terrainInk.js';

/**
 * Carved relief for the ink plates, plus two finishes for models. Baked once behind the ground art and
 * stored in the same texture array, because the ground shader has no texture unit left for another map.
 *
 * Slopes are stored around neutral gray and average back to flat in the smaller mip levels, so a surface
 * calms down by itself as the camera pulls away. The relief of the ground is carved out of the ink that is
 * already drawn there: a crack in the drawing is a groove in the normals, and both move together.
 *
 *   layer      R, G                    B, A
 *   GROUND     slope of the soil       slope of the turf
 *   STONE      slope of the pavement   slope of the rock
 *   METAL      slope                   roughness, grime
 *   PLASTER    slope                   roughness, grime
 */
export const SURFACE_ART_LAYERS = TERRAIN_INK_LAYERS + 4;

const N = TERRAIN_INK_SIZE;
const MASK = N - 1;
const SOIL = 2,
  TURF = 3,
  PAVEMENT = 4,
  ROCK = 5;

/** Rises from 0 to 1 between two edges, like the shader function. */
function ramp(low: number, high: number, value: number): number {
  const t = clamp((value - low) / (high - low), 0, 1);
  return t * t * (3 - 2 * t);
}

/** The groove a pen stroke leaves. Strokes are distances to the edge of the line, with the edge at 128. */
const GROOVE = Float32Array.from({ length: 256 }, (_, stroke) => ramp(92, 156, stroke));

/**
 * Several octaves of tiling noise around zero, for every texel. The first period is the coarsest.
 * Whole rows at a time: one lookup for each texel and octave would make the painter take twice as long.
 */
function grit(rng: SeededRNG, periods: readonly number[], weights: readonly number[]): Float32Array {
  const field = new Float32Array(N * N);
  periods.forEach((period, octave) => {
    const weight = weights[octave];
    const grid = Float32Array.from({ length: period * period }, () => (rng.next() - 0.5) * weight);
    const span = N / period;
    const ease = Float32Array.from({ length: span }, (_, i) => ramp(0, 1, i / span));
    const line = new Float32Array(period + 1);
    for (let y = 0, i = 0; y < N; y++) {
      const top = Math.floor(y / span) * period,
        bottom = (top + period) % grid.length,
        down = ease[y % span];
      for (let x = 0; x < period; x++) line[x] = grid[top + x] + (grid[bottom + x] - grid[top + x]) * down;
      line[period] = line[0];
      for (let x = 0; x < period; x++) {
        const from = line[x],
          rise = line[x + 1] - from;
        for (let j = 0; j < span; j++) field[i++] += from + rise * ease[j];
      }
    }
  });
  return field;
}

/** Heights in texels of the tile, so a slope of one is a 45 degree face. */
function heights(at: (i: number) => number): Float32Array {
  const field = new Float32Array(N * N);
  for (let i = 0; i < field.length; i++) field[i] = at(i);
  return field;
}

/** Store the slopes of a height field in two channels. */
function carve(out: Uint8Array, ch: number, height: Float32Array): void {
  for (let y = 0; y < N; y++) {
    const up = ((y - 1) & MASK) * N,
      row = y * N,
      down = ((y + 1) & MASK) * N;
    for (let x = 0; x < N; x++) {
      const l = (x - 1) & MASK,
        r = (x + 1) & MASK;
      const sx =
        (height[up + l] +
          2 * height[row + l] +
          height[down + l] -
          height[up + r] -
          2 * height[row + r] -
          height[down + r]) /
        8;
      const sy =
        (height[up + l] +
          2 * height[up + x] +
          height[up + r] -
          height[down + l] -
          2 * height[down + x] -
          height[down + r]) /
        8;
      const lean = 127 / Math.sqrt(1 + sx * sx + sy * sy);
      const i = (row + x) * 4 + ch;
      out[i] = 128.5 + sx * lean;
      out[i + 1] = 128.5 + sy * lean;
    }
  }
}

/** Sheet metal: shallow dents, brushed grain, long scratches down to bright steel, and rubbed grime. */
function metal(): Uint8Array {
  const plate = new Plate(0x3e7a, [0, 0, 0, 0]);
  const { rng } = plate;
  // Scratches run every way but keep to a few headings, the way a hull is scraped by traffic.
  for (let j = 0; j < 150; j++) {
    const x = rng.next() * N,
      y = rng.next() * N;
    const a = [0.2, 1.75, 2.6][(rng.next() * 3) | 0] + rng.range(-0.24, 0.24);
    const length = rng.range(16, 120);
    const bow = rng.range(-6, 6);
    plate.stroke(
      0,
      [
        [x, y],
        [x + Math.cos(a) * length * 0.5 - Math.sin(a) * bow, y + Math.sin(a) * length * 0.5 + Math.cos(a) * bow],
        [x + Math.cos(a) * length, y + Math.sin(a) * length],
      ],
      rng.range(0.5, 1.5),
      1.1
    );
  }
  const scratch = plate.data;
  const dents = grit(rng, [8, 16, 32], [16, 7, 3.2]);
  const orange = grit(rng, [128, 256], [0.9, 0.7]);
  const brushed = lattice(rng, 512);
  const smudge = grit(rng, [4, 16, 64], [0.5, 0.34, 0.2]);
  const dirt = grit(rng, [8, 32, 128], [0.8, 0.5, 0.35]);
  const out = new Uint8Array(N * N * 4);
  carve(
    out,
    0,
    heights((i) => dents[i] + orange[i] - 1.5 * GROOVE[scratch[i * 4]])
  );
  for (let y = 0, i = 0; y < N; y++)
    for (let x = 0; x < N; x++, i++) {
      const cut = GROOVE[scratch[i * 4]];
      // Fine grain runs along U: the same value is stretched over many texels of a row.
      const grain = brushed(x >> 3, y) - 0.5;
      out[i * 4 + 2] = clamp(0.42 + smudge[i] + grain * 0.16 - cut * 0.24, 0.06, 0.98) * 255;
      out[i * 4 + 3] = clamp(0.5 + dirt[i] - cut * 0.3, 0, 1) * 255;
    }
  return out;
}

/** Cast and rendered walls: trowel marks, pinholes, a few settled cracks, and rain streaks below them. */
function plaster(): Uint8Array {
  const plate = new Plate(0x91b4, [0, 0, 0, 0]);
  const { rng } = plate;
  const crowd = lattice(rng, 4);
  for (let j = 0; j < 40; j++) {
    const x = rng.next() * N,
      y = rng.next() * N;
    if (crowd(x, y) < 0.44) continue;
    plate.crack(0, x, y, rng.next() * Math.PI * 2, 4 + ((rng.next() * 4) | 0), 30, rng.range(1.1, 2.3));
  }
  for (let j = 0; j < 520; j++) {
    const r = rng.range(0.4, 2.6);
    const x = rng.next() * N,
      y = rng.next() * N;
    plate.segment(1, x, y, x + r * 0.4, y, r, r * 0.8);
  }
  const marks = plate.data;
  const trowel = grit(rng, [8, 32], [9, 4]);
  const tooth = grit(rng, [64, 128, 256, 512], [1.7, 1.2, 0.9, 0.6]);
  const damp = grit(rng, [4, 16, 64], [0.44, 0.28, 0.2]);
  const streak = lattice(rng, 64),
    run = lattice(rng, 4);
  const out = new Uint8Array(N * N * 4);
  carve(
    out,
    0,
    heights((i) => trowel[i] + tooth[i] - 3.4 * GROOVE[marks[i * 4]] - 2.4 * GROOVE[marks[i * 4 + 1]])
  );
  for (let y = 0, i = 0; y < N; y++)
    for (let x = 0; x < N; x++, i++) {
      const wear = Math.max(GROOVE[marks[i * 4]], GROOVE[marks[i * 4 + 1]] * 0.7);
      // Rain draws long soft lines down a wall. V is height on every upright face.
      const drip = (streak(x, y >> 4) - 0.5) * ramp(0.35, 0.75, run(x, y));
      out[i * 4 + 2] = clamp(0.8 + damp[i] * 0.5 + wear * 0.12, 0.3, 1) * 255;
      out[i * 4 + 3] = clamp(0.5 + damp[i] + drip * 0.9 + wear * 0.35, 0, 1) * 255;
    }
  return out;
}

/** Carve one ink plate. `mounds` are painted shapes, `steps` the edges between flat tones. */
function ground(
  out: Uint8Array,
  ch: number,
  ink: Uint8Array,
  seed: number,
  depth: { cut: readonly [number, number]; mounds: number; steps: number },
  periods: readonly number[],
  weights: readonly number[]
): void {
  const rng = new SeededRNG(seed);
  const noise = grit(rng, periods, weights);
  // Traffic and weather rub the ground smooth in places, so the grain comes and goes in patches.
  const patches = grit(rng, [4, 16], [0.72, 0.28]);
  carve(
    out,
    ch,
    heights((i) => {
      const o = i * 4;
      return (
        noise[i] * (0.16 + 0.84 * ramp(-0.08, 0.16, patches[i])) -
        depth.cut[0] * GROOVE[ink[o]] -
        depth.cut[1] * GROOVE[ink[o + 1]] +
        ((ink[o + 2] - 128) / 128) * depth.mounds +
        ((ink[o + 3] - 128) / 128) * depth.steps
      );
    })
  );
}

/** The four layers that follow the ink plates in the texture array. */
export function surfaceReliefPixels(ink: Uint8Array): Uint8Array {
  const bytes = N * N * 4;
  const plate = (layer: number) => ink.subarray(layer * bytes, (layer + 1) * bytes);
  const earth = new Uint8Array(bytes),
    stone = new Uint8Array(bytes);
  ground(earth, 0, plate(SOIL), 0x11, { cut: [3.4, 0.7], mounds: 3.2, steps: 5 }, [16, 64, 128, 256], [9, 3.4, 2, 1.2]);
  ground(earth, 2, plate(TURF), 0x22, { cut: [1.8, -2.2], mounds: 3, steps: 3 }, [16, 64, 128, 256], [9, 4, 2.4, 1.4]);
  ground(
    stone,
    0,
    plate(PAVEMENT),
    0x33,
    { cut: [3.8, 3], mounds: 2.6, steps: 3 },
    [16, 128, 256, 512],
    [3, 1.3, 1, 0.8]
  );
  ground(stone, 2, plate(ROCK), 0x44, { cut: [5, 1.1], mounds: 4, steps: 16 }, [16, 64, 128, 256], [20, 7, 3.4, 1.8]);
  const out = new Uint8Array(bytes * 4);
  [earth, stone, metal(), plaster()].forEach((layer, i) => out.set(layer, i * bytes));
  return out;
}
