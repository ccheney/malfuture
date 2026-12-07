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

interface PartSlotSpec {
  vaoKey: 'gbufVao' | 'shadowVao' | 'outlineVao';
  vboKey: 'gbufVbo' | 'shadowVbo' | 'outlineVbo';
  dataKey: 'gbufData' | 'shadowData' | 'outlineData';
  capKey: 'gbufCap' | 'shadowCap' | 'outlineCap';
  countKey: 'gbufCount' | 'shadowCount' | 'outlineCount';
  strideFloats: number;
  strideBytes: number;
  attribCount: number;
  divisor: number;
  fullVertexLayout: boolean;
}

const GBUF_SLOT_SPEC: PartSlotSpec = {
  vaoKey: 'gbufVao',
  vboKey: 'gbufVbo',
  dataKey: 'gbufData',
  capKey: 'gbufCap',
  countKey: 'gbufCount',
  strideFloats: ENTITY_GBUF_STRIDE_FLOATS,
  strideBytes: ENTITY_GBUF_STRIDE_BYTES,
  attribCount: 9,
  divisor: 1,
  fullVertexLayout: true,
};

const SHADOW_SLOT_SPEC: PartSlotSpec = {
  vaoKey: 'shadowVao',
  vboKey: 'shadowVbo',
  dataKey: 'shadowData',
  capKey: 'shadowCap',
  countKey: 'shadowCount',
  strideFloats: ENTITY_SHADOW_STRIDE_FLOATS,
  strideBytes: ENTITY_SHADOW_STRIDE_BYTES,
  attribCount: 3,
  divisor: 1,
  fullVertexLayout: false,
};

const OUTLINE_SLOT_SPEC: PartSlotSpec = {
  vaoKey: 'outlineVao',
  vboKey: 'outlineVbo',
  dataKey: 'outlineData',
  capKey: 'outlineCap',
  countKey: 'outlineCount',
  strideFloats: ENTITY_OUTLINE_STRIDE_FLOATS,
  strideBytes: ENTITY_OUTLINE_STRIDE_BYTES,
  attribCount: 4,
  divisor: 8,
  fullVertexLayout: false,
};

function ensurePartSlotStorage<P extends BatchablePart>(
  gl: WebGL2RenderingContext,
  batch: SharedPartBatch<P>,
  needed: number,
  spec: PartSlotSpec
): Float32Array {
  if (!batch[spec.vaoKey]) {
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    const cap = Math.max(INITIAL_PART_BATCH_CAP, needed);
    const data = new Float32Array(cap * spec.strideFloats);

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.part.vbo ?? null);
    if (spec.fullVertexLayout) {
      bindVertexLayout(gl);
    } else {
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, VERTEX_STRIDE_BYTES, 0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, batch.part.ebo ?? null);

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    for (let k = 0; k < spec.attribCount; k++) {
      const loc = 5 + k;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, spec.strideBytes, k * 16);
      gl.vertexAttribDivisor(loc, spec.divisor);
    }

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
    gl.bufferData(gl.ARRAY_BUFFER, nextData.byteLength, gl.DYNAMIC_DRAW);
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

export function ensurePartOutlineStorage<P extends BatchablePart>(
  gl: WebGL2RenderingContext,
  batch: SharedPartBatch<P>,
  needed: number
): Float32Array {
  return ensurePartSlotStorage(gl, batch, needed, OUTLINE_SLOT_SPEC);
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

export function packPartOutlineInstance(
  data: Float32Array,
  idx: number,
  m: Float32Array,
  r: number,
  g: number,
  b: number,
  objectId: number
): void {
  const o = idx * ENTITY_OUTLINE_STRIDE_FLOATS;
  packMat4Rows3x4(data, o, m);
  data[o + 12] = r;
  data[o + 13] = g;
  data[o + 14] = b;
  data[o + 15] = objectId;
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
  packMat4Rows3x4(data, o, m);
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

function flushPartSlotBatches<P extends BatchablePart>(
  gl: WebGL2RenderingContext,
  batches: SharedPartBatch<P>[],
  spec: PartSlotSpec,
  stats?: { drawCalls: number; triangles: number } | null,
  instanceMultiplier = 1,
  unbindVao = true
): void {
  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b];
    const count = batch[spec.countKey];
    batch[spec.countKey] = 0;
    const data = batch[spec.dataKey];
    if (count <= 0 || !data) continue;
    const instCount = count * instanceMultiplier;
    gl.bindBuffer(gl.ARRAY_BUFFER, batch[spec.vboKey]);
    uploadBufferSlice(gl, data, count * spec.strideFloats);
    gl.bindVertexArray(batch[spec.vaoKey]);
    gl.drawElementsInstanced(
      gl.TRIANGLES,
      batch.part.indexCount,
      batch.part.indexType || gl.UNSIGNED_INT,
      0,
      instCount
    );
    if (stats) {
      stats.drawCalls++;
      stats.triangles += (batch.part.indexCount / 3) * instCount;
    }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  if (unbindVao) gl.bindVertexArray(null);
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

export function flushOutlinePartBatches<P extends BatchablePart>(
  gl: WebGL2RenderingContext,
  batches: SharedPartBatch<P>[],
  stats?: { drawCalls: number; triangles: number } | null
): void {
  flushPartSlotBatches(gl, batches, OUTLINE_SLOT_SPEC, stats, 8, false);
}

export function drawInstancedPartList(
  gl: WebGL2RenderingContext,
  parts: ReadonlyArray<{ vao: WebGLVertexArrayObject | null; mesh: { indexCount: number } }>,
  drawCount: number,
  stats?: { drawCalls: number; triangles: number } | null
): void {
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    gl.bindVertexArray(part.vao);
    gl.drawElementsInstanced(gl.TRIANGLES, part.mesh.indexCount, gl.UNSIGNED_INT, 0, drawCount);
    if (stats) {
      stats.drawCalls++;
      stats.triangles += (part.mesh.indexCount / 3) * drawCount;
    }
  }
}

export function drawSinglePartMesh(
  gl: WebGL2RenderingContext,
  part: { vao?: WebGLVertexArrayObject | null; indexCount: number },
  stats?: { drawCalls: number; triangles: number } | null
): void {
  gl.bindVertexArray(part.vao ?? null);
  gl.drawElements(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_INT, 0);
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
