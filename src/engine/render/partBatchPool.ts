/**
 * Shared WebGL2 instanced mesh-part batcher for `meshCelInstanced` (36 floats/instance)
 * and `shadowMatrixInstanced` (12 floats/instance).
 *
 * Expansion and wave renderers use separate slots. The main entity renderer
 * shares their packing and VAO layouts, with a single buffer across passes.
 */

import { VERTEX_STRIDE_BYTES, bindVertexLayout } from '../gl.js';

export const ENTITY_GBUF_STRIDE_FLOATS = 36;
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

/** Bind a new VAO to a mesh and an instance buffer. Outline rows end with
 * the lifted team colour and ID, after the regular surface attributes. */
export function createPartInstanceVao(
  gl: WebGL2RenderingContext,
  part: BatchablePart,
  buffer: WebGLBuffer | null,
  strideBytes: number,
  layout: 'surface' | 'shadow' | 'outline'
): WebGLVertexArrayObject | null {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, part.vbo ?? null);
  if (layout === 'surface') {
    bindVertexLayout(gl);
  } else {
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, part.positionStrideBytes ?? VERTEX_STRIDE_BYTES, 0);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, part.ebo ?? null);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const outline = layout === 'outline';
  const columns = outline ? 4 : layout === 'surface' ? 9 : 3;
  for (let i = 0; i < columns; i++) {
    const offset = outline && i === 3 ? ENTITY_GBUF_STRIDE_BYTES : i * 16;
    gl.enableVertexAttribArray(5 + i);
    gl.vertexAttribPointer(5 + i, 4, gl.FLOAT, false, strideBytes, offset);
    gl.vertexAttribDivisor(5 + i, outline ? 8 : 1);
  }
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
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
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
  stealthFade: number,
  finish = 0,
  fractureAge = 0,
  stride = ENTITY_GBUF_STRIDE_FLOATS
): void {
  const o = idx * stride;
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
  data[o + 34] = finish;
  data[o + 35] = fractureAge;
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
    }
  }
  map.clear();
}
