/**
 * Shared WebGL2 instanced mesh-part batcher for `meshCelInstanced` (36 floats/instance)
 * and `shadowMatrixInstanced` (12 floats/instance).
 *
 * Reused by `entityPass.ts`, `expansionRenderer.ts`, and `wave2Renderer.ts` so every
 * multi-part mesh renderer shares one zero-allocation GPU buffer & VAO layout.
 */

import { VERTEX_STRIDE_BYTES, bindVertexLayout } from '../gl.js';

export const ENTITY_GBUF_STRIDE_FLOATS = 36;
export const ENTITY_GBUF_STRIDE_BYTES = ENTITY_GBUF_STRIDE_FLOATS * 4;
export const ENTITY_SHADOW_STRIDE_FLOATS = 12;
export const ENTITY_SHADOW_STRIDE_BYTES = ENTITY_SHADOW_STRIDE_FLOATS * 4;
export const ENTITY_OUTLINE_STRIDE_FLOATS = 16;
export const ENTITY_OUTLINE_STRIDE_BYTES = ENTITY_OUTLINE_STRIDE_FLOATS * 4;
const INITIAL_PART_BATCH_CAP = 16;

export interface BatchablePart {
  vao?: WebGLVertexArrayObject | null;
  vbo?: WebGLBuffer | null;
  ebo?: WebGLBuffer | null;
  indexCount: number;
  indexType?: number;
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
  outlineVao: WebGLVertexArrayObject | null;
  outlineVbo: WebGLBuffer | null;
  outlineData: Float32Array | null;
  outlineCap: number;
  outlineCount: number;
}

export type RgbColorLike = readonly [number, number, number] | number[] | Float32Array;

export function uploadBufferSlice(
  gl: { ARRAY_BUFFER: number; bufferSubData: (target: number, offset: number, data: ArrayBufferView) => void },
  data: Float32Array,
  floatCount: number
): void {
  if (gl.bufferSubData.length >= 5) {
    (
      gl.bufferSubData as unknown as (
        target: number,
        dstByteOffset: number,
        srcData: Float32Array,
        srcOffset: number,
        length: number
      ) => void
    )(gl.ARRAY_BUFFER, 0, data, 0, floatCount);
  } else {
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, floatCount));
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
      outlineVao: null,
      outlineVbo: null,
      outlineData: null,
      outlineCap: 0,
      outlineCount: 0,
    };
    map.set(part, batch);
  }
  return batch;
}

export function ensurePartGbufStorage<P extends BatchablePart>(
  gl: WebGL2RenderingContext,
  batch: SharedPartBatch<P>,
  needed: number
): Float32Array {
  if (!batch.gbufVao) {
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    const cap = Math.max(INITIAL_PART_BATCH_CAP, needed);
    const data = new Float32Array(cap * ENTITY_GBUF_STRIDE_FLOATS);

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.part.vbo ?? null);
    bindVertexLayout(gl);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, batch.part.ebo ?? null);

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 9; k++) {
      const loc = 5 + k;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, ENTITY_GBUF_STRIDE_BYTES, k * 16);
      gl.vertexAttribDivisor(loc, 1);
    }

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

    batch.gbufVao = vao;
    batch.gbufVbo = vbo;
    batch.gbufData = data;
    batch.gbufCap = cap;
    return data;
  }

  if (needed > batch.gbufCap || !batch.gbufData) {
    let nextCap = Math.max(INITIAL_PART_BATCH_CAP, batch.gbufCap);
    while (nextCap < needed) nextCap *= 2;
    const nextData = new Float32Array(nextCap * ENTITY_GBUF_STRIDE_FLOATS);
    if (batch.gbufData && batch.gbufCount > 0) {
      nextData.set(batch.gbufData.subarray(0, batch.gbufCount * ENTITY_GBUF_STRIDE_FLOATS));
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.gbufVbo);
    gl.bufferData(gl.ARRAY_BUFFER, nextData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    batch.gbufData = nextData;
    batch.gbufCap = nextCap;
  }
  return batch.gbufData;
}

export function ensurePartShadowStorage<P extends BatchablePart>(
  gl: WebGL2RenderingContext,
  batch: SharedPartBatch<P>,
  needed: number
): Float32Array {
  if (!batch.shadowVao) {
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    const cap = Math.max(INITIAL_PART_BATCH_CAP, needed);
    const data = new Float32Array(cap * ENTITY_SHADOW_STRIDE_FLOATS);

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.part.vbo ?? null);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, VERTEX_STRIDE_BYTES, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, batch.part.ebo ?? null);

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 3; k++) {
      const loc = 5 + k;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, ENTITY_SHADOW_STRIDE_BYTES, k * 16);
      gl.vertexAttribDivisor(loc, 1);
    }

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

    batch.shadowVao = vao;
    batch.shadowVbo = vbo;
    batch.shadowData = data;
    batch.shadowCap = cap;
    return data;
  }

  if (needed > batch.shadowCap || !batch.shadowData) {
    let nextCap = Math.max(INITIAL_PART_BATCH_CAP, batch.shadowCap);
    while (nextCap < needed) nextCap *= 2;
    const nextData = new Float32Array(nextCap * ENTITY_SHADOW_STRIDE_FLOATS);
    if (batch.shadowData && batch.shadowCount > 0) {
      nextData.set(batch.shadowData.subarray(0, batch.shadowCount * ENTITY_SHADOW_STRIDE_FLOATS));
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.shadowVbo);
    gl.bufferData(gl.ARRAY_BUFFER, nextData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    batch.shadowData = nextData;
    batch.shadowCap = nextCap;
  }
  return batch.shadowData;
}

export function ensurePartOutlineStorage<P extends BatchablePart>(
  gl: WebGL2RenderingContext,
  batch: SharedPartBatch<P>,
  needed: number
): Float32Array {
  if (!batch.outlineVao) {
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    const cap = Math.max(INITIAL_PART_BATCH_CAP, needed);
    const data = new Float32Array(cap * ENTITY_OUTLINE_STRIDE_FLOATS);

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.part.vbo ?? null);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, VERTEX_STRIDE_BYTES, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, batch.part.ebo ?? null);

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 4; k++) {
      const loc = 5 + k;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, ENTITY_OUTLINE_STRIDE_BYTES, k * 16);
      gl.vertexAttribDivisor(loc, 8);
    }

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

    batch.outlineVao = vao;
    batch.outlineVbo = vbo;
    batch.outlineData = data;
    batch.outlineCap = cap;
    return data;
  }

  if (needed > batch.outlineCap || !batch.outlineData) {
    let nextCap = Math.max(INITIAL_PART_BATCH_CAP, batch.outlineCap);
    while (nextCap < needed) nextCap *= 2;
    const nextData = new Float32Array(nextCap * ENTITY_OUTLINE_STRIDE_FLOATS);
    if (batch.outlineData && batch.outlineCount > 0) {
      nextData.set(batch.outlineData.subarray(0, batch.outlineCount * ENTITY_OUTLINE_STRIDE_FLOATS));
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.outlineVbo);
    gl.bufferData(gl.ARRAY_BUFFER, nextData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    batch.outlineData = nextData;
    batch.outlineCap = nextCap;
  }
  return batch.outlineData;
}

export function packPartShadowInstance(data: Float32Array, idx: number, m: Float32Array): void {
  const o = idx * ENTITY_SHADOW_STRIDE_FLOATS;
  data[o] = m[0];
  data[o + 1] = m[4];
  data[o + 2] = m[8];
  data[o + 3] = m[12];
  data[o + 4] = m[1];
  data[o + 5] = m[5];
  data[o + 6] = m[9];
  data[o + 7] = m[13];
  data[o + 8] = m[2];
  data[o + 9] = m[6];
  data[o + 10] = m[10];
  data[o + 11] = m[14];
}

export function packPartGbufInstance(
  data: Float32Array,
  idx: number,
  m: Float32Array,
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
  stealthFade: number
): void {
  const o = idx * ENTITY_GBUF_STRIDE_FLOATS;
  data[o] = m[0];
  data[o + 1] = m[4];
  data[o + 2] = m[8];
  data[o + 3] = m[12];
  data[o + 4] = m[1];
  data[o + 5] = m[5];
  data[o + 6] = m[9];
  data[o + 7] = m[13];
  data[o + 8] = m[2];
  data[o + 9] = m[6];
  data[o + 10] = m[10];
  data[o + 11] = m[14];
  data[o + 12] = pCol[0] ?? 1.0;
  data[o + 13] = pCol[1] ?? 1.0;
  data[o + 14] = pCol[2] ?? 1.0;
  data[o + 15] = objectId;
  data[o + 16] = sCol[0] ?? 1.0;
  data[o + 17] = sCol[1] ?? 1.0;
  data[o + 18] = sCol[2] ?? 1.0;
  data[o + 19] = hitFlash;
  data[o + 20] = aCol[0] ?? 1.0;
  data[o + 21] = aCol[1] ?? 1.0;
  data[o + 22] = aCol[2] ?? 1.0;
  data[o + 23] = emissiveBoost;
  data[o + 24] = tintR;
  data[o + 25] = tintG;
  data[o + 26] = tintB;
  data[o + 27] = buildProgress;
  data[o + 28] = trimR;
  data[o + 29] = trimG;
  data[o + 30] = trimB;
  data[o + 31] = vetRank;
  data[o + 32] = snowAmt;
  data[o + 33] = stealthFade;
  data[o + 34] = 0.0;
  data[o + 35] = 0.0;
}

export function flushShadowPartBatches<P extends BatchablePart>(
  gl: WebGL2RenderingContext,
  batches: SharedPartBatch<P>[],
  stats?: { drawCalls: number; triangles: number } | null
): void {
  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b];
    const count = batch.shadowCount;
    batch.shadowCount = 0;
    if (count <= 0 || !batch.shadowData) continue;
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.shadowVbo);
    uploadBufferSlice(gl, batch.shadowData, count * ENTITY_SHADOW_STRIDE_FLOATS);
    gl.bindVertexArray(batch.shadowVao);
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

export function flushGbufPartBatches<P extends BatchablePart>(
  gl: WebGL2RenderingContext,
  batches: SharedPartBatch<P>[],
  stats?: { drawCalls: number; triangles: number } | null
): void {
  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b];
    const count = batch.gbufCount;
    batch.gbufCount = 0;
    if (count <= 0 || !batch.gbufData) continue;
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.gbufVbo);
    uploadBufferSlice(gl, batch.gbufData, count * ENTITY_GBUF_STRIDE_FLOATS);
    gl.bindVertexArray(batch.gbufVao);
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

export function disposeSharedPartBatches<P extends BatchablePart>(
  gl: WebGL2RenderingContext | null | undefined,
  map: Map<P, SharedPartBatch<P>> | null | undefined,
  freeGpu = true
): void {
  if (!map) return;
  const canFree = Boolean(freeGpu && gl && !gl.isContextLost?.());
  if (canFree && gl) {
    for (const batch of map.values()) {
      if (batch.gbufVao) gl.deleteVertexArray(batch.gbufVao);
      if (batch.gbufVbo) gl.deleteBuffer(batch.gbufVbo);
      if (batch.shadowVao) gl.deleteVertexArray(batch.shadowVao);
      if (batch.shadowVbo) gl.deleteBuffer(batch.shadowVbo);
      if (batch.outlineVao) gl.deleteVertexArray(batch.outlineVao);
      if (batch.outlineVbo) gl.deleteBuffer(batch.outlineVbo);
    }
  }
  map.clear();
}
