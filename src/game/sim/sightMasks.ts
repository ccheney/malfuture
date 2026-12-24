/**
 * Which tiles a ground observer can see past the cliffs around one tile.
 *
 * Tracing a sight line to every tile in range is the slowest part of fog, and the answer only
 * depends on the observer's tile and on which tiles stand above its eyes. Units and buildings ask
 * from the same few thousand tiles all match, so keep each answer, with the range of eye heights
 * that see the same cliffs. Most craters are too shallow to matter to any of them.
 * Every terrain edit reaches `updateSightMasks` through `publishTerrainChange`.
 * The masks are derived data. They are never saved or sent to guests.
 */

export interface SightMask {
  /** Tiles up to this height never block sight, and tiles from `cliff` upward always do. */
  ground: number;
  cliff: number;
  /** Every tile a disc of this radius can touch from anywhere inside the observer's tile. */
  readonly radius: number;
  readonly tx: number;
  readonly tz: number;
  /** No cliff in range, so the whole disc is visible. */
  readonly open: boolean;
  /** First row and first four-tile word of the stored block. */
  readonly minZ: number;
  readonly maxZ: number;
  readonly firstWord: number;
  readonly stride: number;
  /** One byte per tile, 0xff where the sight line is clear, packed like the fog grid. */
  readonly clear: Uint32Array;
  next: SightMask | undefined;
}

const NONE = new Uint32Array(0);
/** Scratch: whether each column of the row nearer the observer has a cliff behind it. */
let cliffs = new Uint8Array(64);
/** A full board of masks would waste memory on tiles nobody visits again. */
const MAX_TILES = 8192;
const MAX_EDIT = 1024;

interface Terrain {
  readonly tiles: Map<number, SightMask>;
  /** The heights that the masks were traced against. */
  readonly known: Float32Array;
}
const byTerrain = new WeakMap<Float32Array, Terrain>();

export function isTileRayClear(
  heights: Float32Array,
  size: number,
  ox: number,
  oz: number,
  tx: number,
  tz: number,
  blockElev: number
): boolean {
  if (tx === ox && tz === oz) return true;
  if (heights[tz * size + tx] >= blockElev) return false;
  const dx = tx - ox;
  const dz = tz - oz;
  const steps = Math.max(Math.abs(dx), Math.abs(dz));
  if (steps <= 1) return true;
  const stepX = dx / steps;
  const stepZ = dz / steps;
  for (let s = 1; s < steps; s++) {
    const ix = Math.round(ox + stepX * s);
    const iz = Math.round(oz + stepZ * s);
    if (heights[iz * size + ix] >= blockElev) return false;
  }
  return true;
}

function traceSightMask(
  heights: Float32Array,
  size: number,
  tx: number,
  tz: number,
  radius: number,
  blockElev: number,
  next: SightMask | undefined
): SightMask {
  const reach = Math.ceil(radius);
  const minX = Math.max(0, tx - reach);
  const maxX = Math.min(size - 1, tx + reach);
  const minZ = Math.max(0, tz - reach);
  const maxZ = Math.min(size - 1, tz + reach);
  let ground = -Infinity;
  let cliff = Infinity;
  for (let z = minZ; z <= maxZ; z++) {
    for (let i = z * size + minX, end = z * size + maxX; i <= end; i++) {
      const h = heights[i];
      if (h >= blockElev) {
        if (h < cliff) cliff = h;
      } else if (h > ground) ground = h;
    }
  }
  const open = cliff === Infinity;
  const base = { ground, cliff, radius, tx, tz, open, minZ, maxZ, next };
  if (open) return { ...base, firstWord: 0, stride: 0, clear: NONE };

  const firstWord = minX >>> 2;
  const stride = (maxX >>> 2) - firstWord + 1;
  const clear = new Uint32Array(stride * (maxZ - minZ + 1));
  // An observer can stand anywhere in its tile, up to half a diagonal from the middle.
  const far = radius + Math.SQRT1_2 + 0.01;
  // A sight line stays inside the rectangle between its two ends. Work outward from the observer and
  // carry whether that rectangle holds a cliff, so only tiles past one need their line traced.
  const width = reach + 1;
  if (cliffs.length < width) cliffs = new Uint8Array(width * 2);
  for (const dirZ of [-1, 1]) {
    const rows = dirZ < 0 ? tz - minZ : maxZ - tz;
    for (const dirX of [-1, 1]) {
      const columns = dirX < 0 ? tx - minX : maxX - tx;
      cliffs.fill(0, 0, width);
      for (let j = 0; j <= rows; j++) {
        const z = tz + dirZ * j;
        const row = (z - minZ) * stride - firstWord;
        let beside = 0;
        for (let k = 0; k <= columns; k++) {
          const x = tx + dirX * k;
          const cliff = heights[z * size + x] >= blockElev;
          beside = cliffs[k] = Number(cliff) | beside | cliffs[k];
          if (k * k + j * j > far * far) continue;
          if (beside && !isTileRayClear(heights, size, tx, tz, x, z, blockElev)) continue;
          clear[row + (x >>> 2)] |= 0xff << ((x & 3) * 8);
        }
      }
    }
  }
  return { ...base, firstWord, stride, clear };
}

/** Sight from one tile. The board width must be a multiple of four, like the packed fog grid. */
export function sightMaskAt(
  heights: Float32Array,
  size: number,
  tx: number,
  tz: number,
  radius: number,
  blockElev: number
): SightMask {
  let terrain = byTerrain.get(heights);
  if (!terrain) byTerrain.set(heights, (terrain = { tiles: new Map(), known: heights.slice() }));
  const { tiles } = terrain;
  const key = tz * size + tx;
  const first = tiles.get(key);
  let mask = first;
  while (mask && (blockElev <= mask.ground || blockElev > mask.cliff || mask.radius < radius)) mask = mask.next;
  if (mask) return mask;
  if (!first && tiles.size >= MAX_TILES) tiles.clear();
  // Units and buildings can see different cliffs from one tile. A larger radius replaces the smaller one.
  const other = first && (blockElev <= first.ground || blockElev > first.cliff);
  if (other) first.next = undefined;
  mask = traceSightMask(heights, size, tx, tz, radius, blockElev, other ? first : undefined);
  tiles.set(key, mask);
  return mask;
}

/** Narrow each mask to the eye heights it still answers after a rectangle of tiles changed. */
export function updateSightMasks(
  heights: Float32Array | undefined,
  size: number,
  minTx: number,
  maxTx: number,
  minTz: number,
  maxTz: number
): void {
  const terrain = heights && byTerrain.get(heights);
  if (!terrain) return;
  const { tiles, known } = terrain;
  const changed: number[] = [];
  let low = Infinity;
  let high = -Infinity;
  for (let z = Math.max(0, minTz); z <= Math.min(size - 1, maxTz); z++) {
    for (let i = z * size + Math.max(0, minTx), end = z * size + Math.min(size - 1, maxTx); i <= end; i++) {
      if (heights[i] === known[i]) continue;
      changed.push(i);
      low = Math.min(low, known[i], heights[i]);
      high = Math.max(high, known[i], heights[i]);
    }
  }
  if (!changed.length) return;
  // A restored save can move the whole map.
  if (changed.length > MAX_EDIT) tiles.clear();
  for (const first of tiles.values()) {
    for (let mask: SightMask | undefined = first; mask; mask = mask.next) {
      const reach = Math.ceil(mask.radius);
      if (mask.tx + reach < minTx || mask.tx - reach > maxTx || mask.tz + reach < minTz || mask.tz - reach > maxTz)
        continue;
      if (high <= mask.ground || low >= mask.cliff) continue;
      for (const i of changed) {
        const dx = Math.abs((i % size) - mask.tx);
        const dz = Math.abs(Math.floor(i / size) - mask.tz);
        if (dx > reach || dz > reach) continue;
        // A tile that crossed the eye heights in between leaves an empty range, and the mask is traced again.
        if (known[i] <= mask.ground) mask.ground = Math.max(mask.ground, heights[i]);
        else mask.cliff = Math.min(mask.cliff, heights[i]);
      }
    }
  }
  for (const i of changed) known[i] = heights[i];
}
