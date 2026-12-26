import { TILE_SIZE, clamp } from '../math.js';
import { CRYSTAL_INSTANCE_STRIDE as STRIDE, createCrystalStream } from '../../game/sim/crystalInstances.js';
import { CHUNK_GRID, ChunkMask } from './chunkMask.js';
import { uploadBufferSlice } from './partBatchPool.js';
import {
  MAX_CRYSTAL_INSTANCES,
  encodeObjectId,
  type RenderCrystalSystem,
  type RenderSimulationLike,
  type RendererContext,
} from './programsAndBuffers.js';

const CELLS = CHUNK_GRID * CHUNK_GRID;

/** The lighting array doubles as an exact copy of this VBO's uploaded prefix. */
class CrystalStream {
  requiredRows = 0;
  private data?: Float32Array;
  private bits!: Uint32Array;
  private buffer?: WebGLBuffer | null;
  private written = 0;

  bound(data: Float32Array, buffer: WebGLBuffer | null): boolean {
    return data === this.data && buffer === this.buffer;
  }

  grow(gl: WebGL2RenderingContext, buffer: WebGLBuffer | null, data: Float32Array): Float32Array {
    if (this.requiredRows * STRIDE <= data.length) return data;
    // Retain the handle referenced by the mesh VAO. The new CPU array makes
    // pack() invalidate the old prefix and upload all currently visible rows.
    const next = createCrystalStream(this.requiredRows);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, next.byteLength, gl.DYNAMIC_DRAW);
    return next;
  }

  pack(
    grid: CrystalGrid,
    mesh: number,
    data: Float32Array,
    buffer: WebGLBuffer | null,
    gl: WebGL2RenderingContext
  ): number {
    if (!this.bound(data, buffer)) {
      this.data = data;
      this.buffer = buffer;
      this.bits = new Uint32Array(data.buffer, data.byteOffset, data.length);
      this.written = 0;
    }
    const dst = this.bits,
      src = grid.bits,
      meta = grid.words;
    let count = 0,
      start = this.written,
      end = 0;
    for (let cell = 0; cell < CELLS; cell++) {
      const mask = cell < 32 ? grid.mask.lo : grid.mask.hi;
      if (!(mask & (1 << (cell & 31)))) continue;
      const bucket = grid.buckets[mesh + cell];
      for (let j = 0; j < bucket.length; j++) {
        const i = bucket[j];
        if (
          dst[count] !== src[i] ||
          dst[count + 1] !== src[i + 1] ||
          dst[count + 2] !== src[i + 2] ||
          dst[count + 3] !== src[i + 3] ||
          dst[count + 4] !== src[i + 4] ||
          dst[count + 5] !== src[i + 5] ||
          dst[count + 6] !== meta[i + 6] ||
          dst[count + 7] !== meta[i + 7]
        ) {
          start = Math.min(start, count);
          end = count + STRIDE;
          dst[count] = src[i];
          dst[count + 1] = src[i + 1];
          dst[count + 2] = src[i + 2];
          dst[count + 3] = src[i + 3];
          dst[count + 4] = src[i + 4];
          dst[count + 5] = src[i + 5];
          dst[count + 6] = meta[i + 6];
          dst[count + 7] = meta[i + 7];
        }
        count += STRIDE;
      }
    }
    if (count > this.written) end = this.written = count;
    if (end > start) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      if (typeof gl.STREAM_DRAW === 'number') {
        gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.STREAM_DRAW);
        uploadBufferSlice(gl, data, count);
        this.written = count;
      } else uploadBufferSlice(gl, data, end - start, start);
    }
    return count / STRIDE;
  }
}

/**
 * Lighting reads these same arrays. The order is mesh, then cell, then original
 * source order, even when the crystal system publishes a fresh list each tick.
 * A bucket holds only offsets. Read transforms directly from the live list.
 */
class CrystalGrid {
  readonly buckets = Array.from({ length: CELLS * 2 }, () => [] as number[]);
  readonly viridian = new CrystalStream();
  readonly voltaic = new CrystalStream();
  readonly mask = new ChunkMask();
  span = 0;
  split = false;
  private rows = new Float32Array(256 * STRIDE);
  words = new Uint32Array(this.rows.buffer);
  private used = 0;
  private source?: Float32Array;
  bits: Uint32Array = this.words;

  private reset(span: number, split: boolean): void {
    this.span = span;
    this.split = split;
    this.used = 0;
    this.viridian.requiredRows = this.voltaic.requiredRows = 0;
    for (const bucket of this.buckets) bucket.length = 0;
  }

  private index(x: number, z: number, type: number, slot: number): number {
    const off = this.used;
    if (off === this.rows.length) {
      const old = this.rows;
      this.rows = new Float32Array(off * 2);
      this.rows.set(old);
      this.words = new Uint32Array(this.rows.buffer);
    }
    const cx = clamp(Math.floor(x / this.span), 0, CHUNK_GRID - 1);
    const cz = clamp(Math.floor(z / this.span), 0, CHUNK_GRID - 1);
    const mesh = this.split && type > 0.5 ? CELLS : 0;
    if (mesh) this.voltaic.requiredRows++;
    else this.viridian.requiredRows++;
    this.buckets[mesh + cz * CHUNK_GRID + cx].push(off);
    this.rows[off] = x;
    this.rows[off + 2] = z;
    this.rows[off + 6] = type;
    this.rows[off + 7] = encodeObjectId(slot);
    this.used += STRIDE;
    return off;
  }

  // The simulation can overwrite a buffer in place. Only X, Z and variant
  // affect the index and the two encoded fields. Compare them by value.
  private matches(src: Float32Array, count: number): boolean {
    if (!this.source || this.used !== count * STRIDE) return false;
    const keys = this.rows;
    for (let i = 0; i < this.used; i += STRIDE) {
      if (src[i] !== keys[i] || src[i + 2] !== keys[i + 2] || src[i + 6] !== keys[i + 1]) return false;
    }
    return true;
  }

  load(src: Float32Array, count: number, span: number, split: boolean): void {
    const n = Math.min(count, MAX_CRYSTAL_INSTANCES);
    if (span !== this.span || split !== this.split || !this.matches(src, n)) {
      this.reset(span, split);
      for (let i = 0; i < n; i++) {
        const off = i * STRIDE;
        const variant = src[off + 6];
        const type = variant >= 2.5 ? 2 : variant >= 1.5 ? 1 : 0;
        this.index(src[off], src[off + 2], type, 180 + i);
        // The Y transform comes from src. Its unused slot stores the variant key.
        this.rows[off + 1] = variant;
      }
    }
    if (this.source !== src) {
      this.source = src;
      this.bits = new Uint32Array(src.buffer, src.byteOffset, src.length);
    }
  }

  // Map previews can provide a list or amount grid instead of packed rows.
  beginFallback(span: number, split: boolean): void {
    this.reset(span, split);
    this.source = undefined;
  }

  add(x: number, y: number, z: number, scale: number, yaw: number, phase: number, type: number, slot: number): void {
    if (this.used >= MAX_CRYSTAL_INSTANCES * STRIDE) return;
    const off = this.index(x, z, type, slot);
    this.rows[off + 1] = y;
    this.rows[off + 3] = scale;
    this.rows[off + 4] = yaw;
    this.rows[off + 5] = phase;
  }

  finishFallback(): void {
    this.bits = this.words;
  }
}

const crystalGrids = new WeakMap<RendererContext, CrystalGrid>();

export function gatherCrystalInstances(
  this: RendererContext,
  sim: RenderSimulationLike | null | undefined,
  time: number
): void {
  const cSysRaw = sim?.crystalSim || sim?.crystals || sim?.crystalGrid || this.map?.crystals || null;
  const cSysMeta = Array.isArray(cSysRaw) ? null : (cSysRaw as RenderCrystalSystem | null);
  const version = cSysMeta?.renderVersion ?? cSysMeta?.version;
  let grid = crystalGrids.get(this);
  if (!grid) crystalGrids.set(this, (grid = new CrystalGrid()));
  const split = Boolean(this._voltaicMesh && this._voltaicMesh !== this._viridianMesh);
  const size = this.mapSize;
  const span = Math.max(1, (this.mapWorldSize || size * TILE_SIZE) / CHUNK_GRID);
  const rebuild =
    grid.span !== span ||
    grid.split !== split ||
    !cSysRaw ||
    cSysRaw !== this._lastCrystalRef ||
    version === undefined ||
    version !== this._lastCrystalVersion;
  if (rebuild) {
    if (cSysMeta?.instanceData && typeof cSysMeta.instanceCount === 'number') {
      grid.load(cSysMeta.instanceData, cSysMeta.instanceCount, span, split);
    } else {
      grid.beginFallback(span, split);
      if (Array.isArray(cSysRaw)) {
        for (let i = 0; i < cSysRaw.length; i++) {
          const c = cSysRaw[i];
          if (!c || (c.amount !== undefined && c.amount <= 0)) continue;
          const wx = c.x ?? ((c.tx ?? 0) + 0.5) * TILE_SIZE;
          const wz = c.z ?? ((c.tz ?? 0) + 0.5) * TILE_SIZE;
          const wy = c.y ?? this.sampleTerrainHeight(wx, wz);
          const amtNorm = c.amount !== undefined ? clamp(c.amount / 100, 0.15, 1.0) : 0.8;
          const sprout = c.sproutScale ?? 1.0;
          const scale = (c.scale ?? 0.42 + amtNorm * 0.78) * sprout;
          const yaw = c.yaw ?? (i * 2.39996) % (Math.PI * 2);
          const phase = c.phase ?? i * 0.73;
          const typeFloat = c.type === 'voltaic' || c.type === 2 ? 1.0 : 0.0;
          grid.add(wx, wy, wz, scale, yaw, phase, typeFloat, 180 + i);
        }
      } else if (cSysMeta && (cSysMeta.amount || cSysMeta.amounts)) {
        const amounts = cSysMeta.amount || cSysMeta.amounts;
        if (amounts) {
          const types = cSysMeta.variant || cSysMeta.type || cSysMeta.types || cSysMeta.crystalType;
          const sproutTime = cSysMeta.sproutTime;
          for (let tz = 0; tz < size; tz++) {
            for (let tx = 0; tx < size; tx++) {
              const idx = tz * size + tx;
              const amt = amounts[idx];
              if (!amt || amt <= 0) continue;
              const tVal = types ? types[idx] : 1;
              const isVoltaic = tVal === 3 || tVal === 'starfire' ? 2.0 : tVal === 2 || tVal === 'voltaic' ? 1.0 : 0.0;

              const hash = Math.sin(tx * 12.9898 + tz * 78.233) * 43758.5453;
              const fractH = hash - Math.floor(hash);
              const wx = (tx + 0.35 + fractH * 0.3) * TILE_SIZE;
              const wz = (tz + 0.35 + ((fractH * 7.13) % 1) * 0.3) * TILE_SIZE;
              const wy = this.sampleTerrainHeight(wx, wz);

              const stage = amt >= 75 ? 1.0 : amt >= 50 ? 0.82 : amt >= 25 ? 0.64 : 0.44;
              let sprout = 1.0;
              if (sproutTime && sproutTime[idx] > 0) {
                const age = Math.max(0, time - sproutTime[idx]);
                if (age < 1.2) {
                  const p = age / 1.2;
                  sprout = 0.1 + 0.9 * (1 + Math.sin(p * Math.PI) * 0.18) * p;
                }
              }

              const yaw = fractH * Math.PI * 2;
              const phase = fractH * 6.283;
              grid.add(wx, wy, wz, stage * sprout, yaw, phase, isVoltaic, 180 + idx);
            }
          }
        }
      }

      grid.finishFallback();
    }
    this._lastCrystalRef = cSysRaw;
    if (version !== undefined) this._lastCrystalVersion = version;
  }
  const { lo, hi } = grid.mask;
  grid.mask.set(this._ambientCullBounds, span, 0xffffffff);
  if (
    !rebuild &&
    grid.mask.lo === lo &&
    grid.mask.hi === hi &&
    grid.viridian.bound(this.crystalInstData, this._crystalInstVbo) &&
    (!split || grid.voltaic.bound(this._voltaicInstData, this._voltaicInstVbo))
  )
    return;
  const gl = this.gl;
  this.crystalInstData = grid.viridian.grow(gl, this._crystalInstVbo, this.crystalInstData);
  if (split) this._voltaicInstData = grid.voltaic.grow(gl, this._voltaicInstVbo, this._voltaicInstData);
  this.viridianInstCount = grid.viridian.pack(grid, 0, this.crystalInstData, this._crystalInstVbo, gl);
  this.voltaicInstCount = split ? grid.voltaic.pack(grid, CELLS, this._voltaicInstData, this._voltaicInstVbo, gl) : 0;
  this.crystalInstCount = this.viridianInstCount + this.voltaicInstCount;
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
}
