import { clamp } from '../math.js';
import type { CullBounds } from './programsAndBuffers.js';

export const CHUNK_GRID = 8;

/** Four rows per word. Consumers copy the two numbers before the next query. */
export class ChunkMask {
  lo = 0;
  hi = 0;

  set(bounds: CullBounds | null | undefined, span: number, fallback = 0): this {
    if (!bounds || !(bounds.maxX > bounds.minX) || !(bounds.maxZ > bounds.minZ)) {
      this.lo = this.hi = fallback;
      return this;
    }
    const last = CHUNK_GRID - 1;
    const left = clamp(Math.floor(bounds.minX / span), 0, last);
    const right = clamp(Math.floor(bounds.maxX / span), 0, last);
    const top = clamp(Math.floor(bounds.minZ / span), 0, last);
    const bottom = clamp(Math.floor(bounds.maxZ / span), 0, last);
    const row = ((1 << (right - left + 1)) - 1) << left;
    let lo = 0,
      hi = 0;
    for (let z = top; z <= bottom; z++) {
      if (z < 4) lo |= row << (z * CHUNK_GRID);
      else hi |= row << ((z - 4) * CHUNK_GRID);
    }
    this.lo = lo >>> 0;
    this.hi = hi >>> 0;
    return this;
  }
}
