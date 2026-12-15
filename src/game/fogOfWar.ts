/**
 * Tile-based Fog of War system:
 *   0 = unexplored (shroud)
 *   1 = explored (dimmed terrain memory)
 *   2 = visible (full real-time vision)
 * Builds RGBA8 texData for the terrain shader.
 */

import { TILE_SIZE, MAP_SIZE, clamp } from '../engine/math.js';
import { BUILDINGS, UNITS } from './config.js';
import { TextureChanges } from './sim/textureChanges.js';
import type { BuildingState, SimulationLike, UnitState } from './types.js';

export const FOG_UNEXPLORED = 0;
export const FOG_EXPLORED = 1;
export const FOG_VISIBLE = 2;

export interface FogOfWarOptions {
  trackTexture?: boolean;
}

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x04030201]).buffer)[0] === 0x01;
const PACKED_FOG_UNEXPLORED = 0xff000000 >>> 0;
const PACKED_FOG_EXPLORED = 0xff737373 >>> 0;
const PACKED_FOG_VISIBLE = 0xffffffff >>> 0;
const VISIBLE_BYTES = 0x02020202;

// Reuse an aligned word view until a restore or an observer replaces the byte grid.
const packedGrids = new WeakMap<Uint8Array, Uint32Array>();

function packedGrid(grid: Uint8Array): Uint32Array | undefined {
  let words = packedGrids.get(grid);
  if (!words && !(grid.byteOffset & 3)) {
    words = new Uint32Array(grid.buffer, grid.byteOffset, grid.length >>> 2);
    packedGrids.set(grid, words);
  }
  return words;
}

// A zero byte means shroud. Borrow between bytes can affect the individual
// bits of the result, but never whether the result is zero.
function shroudBits(word: number): number {
  return (word - 0x01010101) & ~word & 0x80808080;
}

// Preserve neighboring tiles and exclude them from the exploration test,
// even when the adjacent byte belongs to a different row.
function revealEdge(words: Uint32Array, index: number, mask: number): number {
  const prior = words[index];
  words[index] = (prior & ~mask) | (VISIBLE_BYTES & mask);
  return shroudBits(prior | ~mask);
}

// Values are 0 (unexplored), 1 (memory) or 2 (visible). Shift the
// visibility bit into the memory bit in four independent bytes at once.
export function decayVisibility(grid: Uint8Array): void {
  let i = 0;
  const words = packedGrid(grid);
  if (words) {
    // A team sees only a fraction of the board. Skip 32 tiles at once
    // where only memory and shroud remain. Handle the tail as bytes.
    let j = 0;
    for (; j + 8 <= words.length; j += 8) {
      const combined =
        words[j] |
        words[j + 1] |
        words[j + 2] |
        words[j + 3] |
        words[j + 4] |
        words[j + 5] |
        words[j + 6] |
        words[j + 7];
      if (!(combined & VISIBLE_BYTES)) continue;
      for (let k = j; k < j + 8; k++) {
        const w = words[k];
        if (w & VISIBLE_BYTES) words[k] = (w | (w >>> 1)) & 0x01010101;
      }
    }
    i = j * 4;
  }
  for (; i < grid.length; i++) if (grid[i] === FOG_VISIBLE) grid[i] = FOG_EXPLORED;
}

// Derived texture data, scoped to the destination buffer so replay rewinds,
// replaced fog grids and observer views all compare against the right pixels.
const packedFog = new WeakMap<Uint32Array, { previous: Uint32Array; changes: TextureChanges }>();
const fogColors = Uint32Array.of(PACKED_FOG_UNEXPLORED, PACKED_FOG_EXPLORED, PACKED_FOG_VISIBLE);

export class FogOfWar {
  size: number;
  grid: Uint8Array;
  _trackTexture: boolean;
  texData: Uint8Array | null;
  texData32: Uint32Array | null;
  version: number;
  exploredVersion: number;

  constructor(size = MAP_SIZE, opts: FogOfWarOptions = {}) {
    this.size = size;
    const N = size * size;
    this.grid = new Uint8Array(N);
    this._trackTexture = opts?.trackTexture !== false;
    this.texData = this._trackTexture ? new Uint8Array(N * 4) : null;
    this.texData32 = this.texData ? new Uint32Array(this.texData.buffer) : null;
    this.version = 1;
    this.exploredVersion = 1;
    this.syncTexData();
  }

  reset(): void {
    this.grid.fill(FOG_UNEXPLORED);
    this.syncTexData();
    this.version++;
    this.exploredVersion++;
  }

  revealCircle(centerTx: number, centerTz: number, radiusTiles: number): void {
    const r = Math.max(1, radiusTiles);
    const r2 = r * r;
    const size = this.size;
    const maxCoord = size - 1;
    const minZ = Math.max(0, Math.floor(centerTz - r));
    const maxZ = Math.min(maxCoord, Math.ceil(centerTz + r));
    const grid = this.grid;
    const words = IS_LITTLE_ENDIAN && !(grid.length & 3) ? packedGrid(grid) : undefined;
    let newlyExplored = 0;

    for (let tz = minZ; tz <= maxZ; tz++) {
      const dz = tz + 0.5 - centerTz;
      const rem = r2 - dz * dz;
      if (rem < 0) continue;
      const span = Math.sqrt(rem);
      let sx = Math.max(0, Math.ceil(centerTx - 0.5 - span));
      let ex = Math.min(maxCoord, Math.floor(centerTx - 0.5 + span));
      const dz2 = dz * dz;
      while (sx > 0) {
        const dx = sx - 0.5 - centerTx;
        if (dx * dx + dz2 <= r2) sx--;
        else break;
      }
      while (ex < maxCoord) {
        const dx = ex + 1.5 - centerTx;
        if (dx * dx + dz2 <= r2) ex++;
        else break;
      }
      while (sx <= ex) {
        const dx = sx + 0.5 - centerTx;
        if (dx * dx + dz2 > r2) sx++;
        else break;
      }
      while (ex >= sx) {
        const dx = ex + 0.5 - centerTx;
        if (dx * dx + dz2 > r2) ex--;
        else break;
      }
      if (sx <= ex) {
        const row = tz * size;
        const start = row + sx;
        const end = row + ex + 1;
        if (words) {
          let i = start >>> 2;
          const last = (end - 1) >>> 2;
          // One full byte per tile, from the first tile through end - 1.
          const left = -1 << ((start & 3) * 8);
          const right = -1 >>> ((-end & 3) * 8);
          if (i === last) {
            newlyExplored |= revealEdge(words, i, left & right);
          } else {
            newlyExplored |= revealEdge(words, i++, left);
            for (; i < last; i++) {
              newlyExplored |= shroudBits(words[i]);
              words[i] = VISIBLE_BYTES;
            }
            newlyExplored |= revealEdge(words, last, right);
          }
        } else {
          for (let i = start; i < end; i++) {
            newlyExplored |= Number(grid[i] === FOG_UNEXPLORED);
            grid[i] = FOG_VISIBLE;
          }
        }
      }
    }
    if (newlyExplored) {
      this.exploredVersion++;
    }
  }

  /**
   * Updates visibility from team 0 (or specified team) units & buildings.
   * Accepts either (sim, team = 0) or (units, buildings, team = 0).
   */
  update(
    simOrUnits: SimulationLike | UnitState[] | null | undefined,
    buildingsOrTeam: BuildingState[] | number = 0,
    maybeTeam = 0,
    skipSync = false
  ): void {
    let units: UnitState[];
    let buildings: BuildingState[];
    let team: number;
    if (Array.isArray(simOrUnits)) {
      units = simOrUnits;
      buildings = Array.isArray(buildingsOrTeam) ? buildingsOrTeam : [];
      team = maybeTeam;
    } else {
      units = simOrUnits?.units || [];
      buildings = simOrUnits?.buildings || [];
      team = typeof buildingsOrTeam === 'number' ? buildingsOrTeam : 0;
    }

    decayVisibility(this.grid);

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0 || b.team !== team) continue;
      const sight = b.sight || BUILDINGS[b.type]?.sight || 8;
      this.revealCircle(b.tx + b.w * 0.5, b.tz + b.h * 0.5, sight);
    }

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0 || u.team !== team) continue;
      if (u.isDecoy && !u.sight) continue;
      const sight = u.sight || UNITS[u.type]?.sight || 8;
      this.revealCircle(u.x / TILE_SIZE, u.z / TILE_SIZE, sight);
    }

    if (!skipSync) {
      this.syncTexData();
      this.version++;
    }
  }

  /** Logical vision updates still advance version even if no pixels changed. */
  get textureVersion(): number {
    return this.textureChanges?.revision ?? this.version;
  }

  get textureChanges(): Readonly<TextureChanges> | undefined {
    const changes = this.texData32 ? packedFog.get(this.texData32)?.changes : undefined;
    return changes?.pixels === this.texData ? changes : undefined;
  }

  syncTexData(): void {
    if (!this._trackTexture || !this.texData) return;
    const N = this.grid.length;
    const grid = this.grid;
    const tex32 = this.texData32;
    const words = IS_LITTLE_ENDIAN && !(N & 3) ? packedGrid(grid) : undefined;
    if (tex32 && words) {
      let cache = packedFog.get(tex32);
      if (!cache) {
        cache = { previous: new Uint32Array(words.length), changes: new TextureChanges(this.texData) };
        packedFog.set(tex32, cache);
        tex32.fill(PACKED_FOG_UNEXPLORED);
      }
      const previous = cache.previous;
      const size = this.size;
      let x0 = size,
        z0 = size,
        x1 = -1,
        z1 = -1;
      for (let block = 0; block < words.length; block += 8) {
        // Compare all 32 tiles, including direct edits and replaced grids.
        // OR the differences so identical changes cannot cancel each other.
        if (block + 8 <= words.length && block + 8 <= previous.length) {
          const changed =
            (previous[block] ^ words[block]) |
            (previous[block + 1] ^ words[block + 1]) |
            (previous[block + 2] ^ words[block + 2]) |
            (previous[block + 3] ^ words[block + 3]) |
            (previous[block + 4] ^ words[block + 4]) |
            (previous[block + 5] ^ words[block + 5]) |
            (previous[block + 6] ^ words[block + 6]) |
            (previous[block + 7] ^ words[block + 7]);
          if (!changed) continue;
        }
        const end = Math.min(block + 8, words.length);
        for (let j = block; j < end; j++) {
          if (previous[j] === words[j]) continue;
          previous[j] = words[j];
          const i = j * 4;
          const z = Math.floor(i / size);
          const x = i - z * size;
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x + 3);
          z0 = Math.min(z0, z);
          z1 = z;
          for (let k = i; k < i + 4; k++) tex32[k] = fogColors[grid[k]] ?? PACKED_FOG_UNEXPLORED;
        }
      }
      // Small custom grids can have a four-tile word spanning two rows.
      if (x1 >= size) cache.changes.publish(0, 0, size - 1, size - 1);
      else cache.changes.publish(x0, z0, x1, z1);
      return;
    }
    if (tex32) packedFog.delete(tex32);
    const texData = this.texData;
    for (let i = 0; i < N; i++) {
      const state = grid[i];
      const v = state === FOG_VISIBLE ? 255 : state === FOG_EXPLORED ? 115 : 0;
      const off = i * 4;
      texData[off] = v;
      texData[off + 1] = v;
      texData[off + 2] = v;
      texData[off + 3] = 255;
    }
  }

  getVisibility(tx: number, tz: number): number {
    if (tx < 0 || tx >= this.size || tz < 0 || tz >= this.size) return FOG_UNEXPLORED;
    return this.grid[tz * this.size + tx];
  }

  isVisible(tx: number, tz: number): boolean {
    return this.getVisibility(tx, tz) === FOG_VISIBLE;
  }

  isExplored(tx: number, tz: number): boolean {
    return this.getVisibility(tx, tz) >= FOG_EXPLORED;
  }

  isWorldVisible(wx: number, wz: number): boolean {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return false;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, this.size - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, this.size - 1);
    return this.grid[tz * this.size + tx] === FOG_VISIBLE;
  }

  isWorldExplored(wx: number, wz: number): boolean {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return false;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, this.size - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, this.size - 1);
    return this.grid[tz * this.size + tx] >= FOG_EXPLORED;
  }

  isFootprintExplored(tx: number, tz: number, w = 1, h = 1): boolean {
    const minX = Math.max(0, Math.floor(tx));
    const maxX = Math.min(this.size - 1, Math.floor(tx + w - 1));
    const minZ = Math.max(0, Math.floor(tz));
    const maxZ = Math.min(this.size - 1, Math.floor(tz + h - 1));
    for (let z = minZ; z <= maxZ; z++) {
      const row = z * this.size;
      for (let x = minX; x <= maxX; x++) {
        if (this.grid[row + x] >= FOG_EXPLORED) return true;
      }
    }
    return false;
  }
}
