import { modelBuffer, MODEL_STRIDE } from '../modelVertex.js';
/**
 * Shared WebGL2 instanced mesh-part batcher for `meshCelInstanced` (32 floats/instance)
 * and `shadowMatrixInstanced` (12 floats/instance).
 *
 * Expansion and wave renderers use separate slots. The main entity renderer
 * shares their packing and VAO layouts, with a single buffer across passes.
 */

import { VERTEX_STRIDE_BYTES, bindMeshVertices } from '../gl.js';
import { fillMesh } from '../meshStore.js';

export const PROP_INSTANCE_STRIDE_BYTES = 8 * Float32Array.BYTES_PER_ELEMENT;
export const ENTITY_GBUF_STRIDE_FLOATS = 32;
export const ENTITY_GBUF_STRIDE_BYTES = ENTITY_GBUF_STRIDE_FLOATS * 4;
export const ENTITY_SHADOW_STRIDE_FLOATS = 12;
export const ENTITY_SHADOW_STRIDE_BYTES = ENTITY_SHADOW_STRIDE_FLOATS * 4;
const INITIAL_PART_BATCH_CAP = 16;

export interface BatchablePart {
  vao?: WebGLVertexArrayObject | null;
  vbo?: WebGLBuffer | null;
  ebo?: WebGLBuffer | null;
  indexCount: number;
  indexType?: number;
  lodCount?: number;
  positionStrideBytes?: number;
}

export interface SharedPartBatch<P extends BatchablePart = BatchablePart> {
  part: P;
  gbufVao: WebGLVertexArrayObject | null;
  gbufVbo: WebGLBuffer | null;
  gbufData: Float32Array | null;
  gbufCap: number;
  gbufCount: number;
  shadowVao: WebGLVertexArrayObject | null;
  shadowVbo: WebGLBuffer | null;
  shadowData: Float32Array | null;
  shadowCap: number;
  shadowCount: number;
}

export type RgbColorLike = readonly [number, number, number] | number[] | Float32Array;

export function uploadBufferSlice(gl: WebGL2RenderingContext, data: Float32Array, floatCount: number, start = 0): void {
  if (floatCount === 0) return;
  const offset = start * Float32Array.BYTES_PER_ELEMENT;
  // WebGL2 reports the required argument count (3), even for the ranged
  // overload. Avoid a new subarray view for every part on every draw.
  if (typeof gl.getBufferSubData === 'function' || gl.bufferSubData.length >= 5) {
    gl.bufferSubData(gl.ARRAY_BUFFER, offset, data, start, floatCount);
  } else {
    gl.bufferSubData(gl.ARRAY_BUFFER, offset, data.subarray(start, start + floatCount));
  }
}

/** Compare packed rows against the last GPU upload, including signed zero. */
export class InstanceBuffer {
  buffer: WebGLBuffer | null = null;
  private resident?: Uint32Array;
  private sourceRange?: Uint32Array;
  private written = 0;

  upload(
    gl: WebGL2RenderingContext,
    data: Float32Array,
    bits: Uint32Array,
    floats: number,
    stride: number,
    capacity: number
  ): void {
    let previous = this.resident;
    let start = 0;
    let end = floats;
    if (!previous || previous.length < capacity) {
      if (!this.buffer) this.buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      previous = this.resident = new Uint32Array(capacity);
      this.written = 0;
      gl.bufferData(gl.ARRAY_BUFFER, previous.byteLength, gl.STREAM_DRAW);
    } else {
      // Compare packed bits, including signed zero. A shortened list needs
      // only a different draw count if its entire prefix is still resident.
      const limit = Math.min(this.written, floats);
      while (start < limit && previous[start] === bits[start]) start++;
      if (start === floats) return;
      if (floats <= this.written) {
        while (end > start && previous[end - 1] === bits[end - 1]) end--;
      }
      start -= start % stride;
      end = Math.ceil(end / stride) * stride;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      // Orphan the live store before rewriting it. A discarded store has no resident prefix.
      if (typeof gl.STREAM_DRAW === 'number') {
        gl.bufferData(gl.ARRAY_BUFFER, previous.byteLength, gl.STREAM_DRAW);
        start = 0;
        end = floats;
        this.written = 0;
      }
    }
    // Native copies pay off above a few rows. Reuse the view while the span
    // and backing storage match, including when packing from shared scratch.
    if (start === 0 && end === bits.length) {
      previous.set(bits);
    } else if (end - start >= 64) {
      let range = this.sourceRange;
      if (
        !range ||
        range.buffer !== bits.buffer ||
        range.byteOffset !== bits.byteOffset + start * Uint32Array.BYTES_PER_ELEMENT ||
        range.length !== end - start
      ) {
        this.sourceRange = range = bits.subarray(start, end);
      }
      previous.set(range, start);
    } else {
      for (let i = start; i < end; i++) previous[i] = bits[i];
    }
    this.written = Math.max(this.written, floats);
    uploadBufferSlice(gl, data, end - start, start);
  }
}

export function canUseHardwareInstancing(gl: WebGL2RenderingContext | null | undefined): boolean {
  return Boolean(
    gl &&
    typeof gl.createVertexArray === 'function' &&
    typeof gl.vertexAttribDivisor === 'function' &&
    typeof gl.drawElementsInstanced === 'function'
  );
}

export function getOrCreateSharedPartBatch<P extends BatchablePart>(
  map: Map<P, SharedPartBatch<P>>,
  part: P | null | undefined
): SharedPartBatch<P> | null {
  if (!part || !part.vbo || !part.ebo || !part.indexCount) return null;
  let batch = map.get(part);
  if (!batch) {
    batch = {
      part,
      gbufVao: null,
      gbufVbo: null,
      gbufData: null,
      gbufCap: 0,
      gbufCount: 0,
      shadowVao: null,
      shadowVbo: null,
      shadowData: null,
      shadowCap: 0,
      shadowCount: 0,
    };
    map.set(part, batch);
  }
  return batch;
}

interface PartSlotSpec {
  vaoKey: 'gbufVao' | 'shadowVao';
  vboKey: 'gbufVbo' | 'shadowVbo';
  dataKey: 'gbufData' | 'shadowData';
  capKey: 'gbufCap' | 'shadowCap';
  countKey: 'gbufCount' | 'shadowCount';
  strideFloats: number;
  strideBytes: number;
  layout: 'surface' | 'shadow';
}

const GBUF_SLOT_SPEC: PartSlotSpec = {
  vaoKey: 'gbufVao',
  vboKey: 'gbufVbo',
  dataKey: 'gbufData',
  capKey: 'gbufCap',
  countKey: 'gbufCount',
  strideFloats: ENTITY_GBUF_STRIDE_FLOATS,
  strideBytes: ENTITY_GBUF_STRIDE_BYTES,
  layout: 'surface',
};

const SHADOW_SLOT_SPEC: PartSlotSpec = {
  vaoKey: 'shadowVao',
  vboKey: 'shadowVbo',
  dataKey: 'shadowData',
  capKey: 'shadowCap',
  countKey: 'shadowCount',
  strideFloats: ENTITY_SHADOW_STRIDE_FLOATS,
  strideBytes: ENTITY_SHADOW_STRIDE_BYTES,
  layout: 'shadow',
};

const INSTANCE_COLUMNS = { prop: 2, shadow: 3, outline: 4, surface: 8 };

/** Set the columns of the bound instance buffer for both live and warmup draws.
 * Outline rows end with the lifted team colour and ID after the surface data. */
export function bindInstanceColumns(
  gl: WebGL2RenderingContext,
  layout: keyof typeof INSTANCE_COLUMNS,
  strideBytes: number
): void {
  const outline = layout === 'outline';
  const columns = INSTANCE_COLUMNS[layout];
  for (let i = 0; i < columns; i++) {
    const offset = outline && i === 3 ? ENTITY_GBUF_STRIDE_BYTES : i * 16;
    gl.enableVertexAttribArray(5 + i);
    gl.vertexAttribPointer(5 + i, 4, gl.FLOAT, false, strideBytes, offset);
    gl.vertexAttribDivisor(5 + i, outline ? 8 : 1);
  }
}

/** Bind a new VAO to a mesh and an instance buffer. */
export function createPartInstanceVao(
  gl: WebGL2RenderingContext,
  part: BatchablePart,
  buffer: WebGLBuffer | null,
  strideBytes: number,
  layout: 'surface' | 'shadow' | 'outline'
): WebGLVertexArrayObject | null {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  if (layout === 'surface') bindMeshVertices(gl, part.vbo ?? null);
  else {
    gl.bindBuffer(gl.ARRAY_BUFFER, part.vbo ?? null);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(
      0,
      3,
      gl.FLOAT,
      false,
      part.positionStrideBytes ?? (modelBuffer(part.vbo) ? MODEL_STRIDE : VERTEX_STRIDE_BYTES),
      0
    );
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, part.ebo ?? null);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  bindInstanceColumns(gl, layout, strideBytes);
  return vao;
}

function ensurePartSlotStorage<P extends BatchablePart>(
  gl: WebGL2RenderingContext,
  batch: SharedPartBatch<P>,
  needed: number,
  spec: PartSlotSpec
): Float32Array {
  if (!batch[spec.vaoKey]) {
    const vbo = gl.createBuffer();
    const cap = Math.max(INITIAL_PART_BATCH_CAP, needed);
    const data = new Float32Array(cap * spec.strideFloats);

    const vao = createPartInstanceVao(gl, batch.part, vbo, spec.strideBytes, spec.layout);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.STREAM_DRAW);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

    batch[spec.vaoKey] = vao;
    batch[spec.vboKey] = vbo;
    batch[spec.dataKey] = data;
    batch[spec.capKey] = cap;
    return data;
  }

  const curData = batch[spec.dataKey];
  if (needed > batch[spec.capKey] || !curData) {
    let nextCap = Math.max(INITIAL_PART_BATCH_CAP, batch[spec.capKey]);
    while (nextCap < needed) nextCap *= 2;
    const nextData = new Float32Array(nextCap * spec.strideFloats);
    const curCount = batch[spec.countKey];
    if (curData && curCount > 0) {
      nextData.set(curData.subarray(0, curCount * spec.strideFloats));
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, batch[spec.vboKey]);
    gl.bufferData(gl.ARRAY_BUFFER, nextData.byteLength, gl.STREAM_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    batch[spec.dataKey] = nextData;
    batch[spec.capKey] = nextCap;
    return nextData;
  }
  return curData;
}

export function ensurePartGbufStorage<P extends BatchablePart>(
  gl: WebGL2RenderingContext,
  batch: SharedPartBatch<P>,
  needed: number
): Float32Array {
  return ensurePartSlotStorage(gl, batch, needed, GBUF_SLOT_SPEC);
}

export function ensurePartShadowStorage<P extends BatchablePart>(
  gl: WebGL2RenderingContext,
  batch: SharedPartBatch<P>,
  needed: number
): Float32Array {
  return ensurePartSlotStorage(gl, batch, needed, SHADOW_SLOT_SPEC);
}

export function packMat4Rows3x4(data: Float32Array, offset: number, m: Float32Array): void {
  data[offset] = m[0];
  data[offset + 1] = m[4];
  data[offset + 2] = m[8];
  data[offset + 3] = m[12];
  data[offset + 4] = m[1];
  data[offset + 5] = m[5];
  data[offset + 6] = m[9];
  data[offset + 7] = m[13];
  data[offset + 8] = m[2];
  data[offset + 9] = m[6];
  data[offset + 10] = m[10];
  data[offset + 11] = m[14];
}

export function packPartShadowInstance(data: Float32Array, idx: number, m: Float32Array): void {
  packMat4Rows3x4(data, idx * ENTITY_SHADOW_STRIDE_FLOATS, m);
}

export function packPartMaterial(
  data: Float32Array,
  o: number,
  pCol: RgbColorLike,
  objectId: number,
  sCol: RgbColorLike,
  hitFlash: number,
  aCol: RgbColorLike,
  emissiveBoost: number,
  tintR: number,
  tintG: number,
  tintB: number,
  buildProgress: number,
  trimR: number,
  trimG: number,
  trimB: number,
  vetRank: number,
  snowAmt: number,
  stealthFade: number,
  finish = 0,
  fractureAge = 0
): void {
  data[o] = pCol[0] ?? 1.0;
  data[o + 1] = pCol[1] ?? 1.0;
  data[o + 2] = pCol[2] ?? 1.0;
  data[o + 3] = objectId;
  data[o + 4] = packSrgb(sCol);
  data[o + 5] = packSrgb(aCol);
  data[o + 6] = hitFlash;
  data[o + 7] = emissiveBoost;
  data[o + 8] = trimR;
  data[o + 9] = trimG;
  data[o + 10] = trimB;
  data[o + 11] = vetRank;
  data[o + 12] = tintR;
  data[o + 13] = tintG;
  data[o + 14] = tintB;
  data[o + 15] = buildProgress;
  data[o + 16] = snowAmt;
  data[o + 17] = stealthFade;
  data[o + 18] = finish;
  data[o + 19] = fractureAge;
}

// Faction swatches come from RGB8 palettes. All 24 bits fit exactly in a float.
function packSrgb(rgb: RgbColorLike): number {
  return (
    Math.round((rgb[0] ?? 1) * 255) + Math.round((rgb[1] ?? 1) * 255) * 256 + Math.round((rgb[2] ?? 1) * 255) * 65536
  );
}

function flushPartSlotBatches<P extends BatchablePart>(
  gl: WebGL2RenderingContext,
  batches: SharedPartBatch<P>[],
  spec: PartSlotSpec,
  stats?: { drawCalls: number; triangles: number } | null
): void {
  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b];
    const count = batch[spec.countKey];
    batch[spec.countKey] = 0;
    const data = batch[spec.dataKey];
    if (count <= 0 || !data) continue;
    gl.bindBuffer(gl.ARRAY_BUFFER, batch[spec.vboKey]);
    fillMesh(gl, batch.part.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.STREAM_DRAW);
    uploadBufferSlice(gl, data, count * spec.strideFloats);
    gl.bindVertexArray(batch[spec.vaoKey]);
    gl.drawElementsInstanced(gl.TRIANGLES, batch.part.indexCount, batch.part.indexType || gl.UNSIGNED_INT, 0, count);
    if (stats) {
      stats.drawCalls++;
      stats.triangles += (batch.part.indexCount / 3) * count;
    }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  gl.bindVertexArray(null);
  batches.length = 0;
}

export function flushShadowPartBatches<P extends BatchablePart>(
  gl: WebGL2RenderingContext,
  batches: SharedPartBatch<P>[],
  stats?: { drawCalls: number; triangles: number } | null
): void {
  flushPartSlotBatches(gl, batches, SHADOW_SLOT_SPEC, stats);
}

export function flushGbufPartBatches<P extends BatchablePart>(
  gl: WebGL2RenderingContext,
  batches: SharedPartBatch<P>[],
  stats?: { drawCalls: number; triangles: number } | null
): void {
  flushPartSlotBatches(gl, batches, GBUF_SLOT_SPEC, stats);
}

export function drawInstancedPartList(
  gl: WebGL2RenderingContext,
  parts: ReadonlyArray<{ vao: WebGLVertexArrayObject | null; mesh: BatchablePart }>,
  drawCount: number,
  stats?: { drawCalls: number; triangles: number } | null,
  distant = false
): void {
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    fillMesh(gl, part.mesh.vbo);
    gl.bindVertexArray(part.vao);
    const indexCount = distant ? (part.mesh.lodCount ?? part.mesh.indexCount) : part.mesh.indexCount;
    gl.drawElementsInstanced(gl.TRIANGLES, indexCount, part.mesh.indexType || gl.UNSIGNED_INT, 0, drawCount);
    if (stats) {
      stats.drawCalls++;
      stats.triangles += (indexCount / 3) * drawCount;
    }
  }
}

export function drawSinglePartMesh(
  gl: WebGL2RenderingContext,
  part: BatchablePart,
  stats?: { drawCalls: number; triangles: number } | null
): void {
  fillMesh(gl, part.vbo);
  gl.bindVertexArray(part.vao ?? null);
  gl.drawElements(gl.TRIANGLES, part.indexCount, part.indexType || gl.UNSIGNED_INT, 0);
  if (stats) {
    stats.drawCalls++;
    stats.triangles += part.indexCount / 3;
  }
}

export function setStandardAlphaBlend(gl: WebGL2RenderingContext): void {
  gl.enable(gl.BLEND);
  if (gl.blendFuncSeparate) {
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  } else {
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
}

function deletePartBatch(gl: WebGL2RenderingContext, batch: SharedPartBatch): void {
  if (batch.gbufVao) gl.deleteVertexArray(batch.gbufVao);
  if (batch.gbufVbo) gl.deleteBuffer(batch.gbufVbo);
  if (batch.shadowVao) gl.deleteVertexArray(batch.shadowVao);
  if (batch.shadowVbo) gl.deleteBuffer(batch.shadowVbo);
}

/** Drop one part before its mesh is deleted. The batch's vertex arrays would keep the mesh's buffers alive. */
export function releaseSharedPartBatch<P extends BatchablePart>(
  gl: WebGL2RenderingContext,
  map: Map<P, SharedPartBatch<P>>,
  part: P
): void {
  const batch = map.get(part);
  if (!batch) return;
  if (!gl.isContextLost?.()) deletePartBatch(gl, batch);
  map.delete(part);
}

export function disposeSharedPartBatches<P extends BatchablePart>(
  gl: WebGL2RenderingContext | null | undefined,
  map: Map<P, SharedPartBatch<P>> | null | undefined,
  freeGpu = true
): void {
  if (!map) return;
  const canFree = Boolean(freeGpu && gl && !gl.isContextLost?.());
  if (canFree && gl) {
    for (const batch of map.values()) deletePartBatch(gl, batch);
  }
  map.clear();
}
