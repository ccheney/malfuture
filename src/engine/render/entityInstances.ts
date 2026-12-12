/** Pack each visible part once. All passes use the same transform, but
 * their subsets and the first occurrence of each geometry can differ. */
import { createPartInstanceVao, ENTITY_GBUF_STRIDE_FLOATS, uploadBufferSlice } from './partBatchPool.js';
import type { ModelPartLike, RenderableItem, RendererContext } from './programsAndBuffers.js';

export const SHADOW = 1;
export const SURFACE = 2;
export const OUTLINE = 4;
export type EntityPass = typeof SHADOW | typeof SURFACE | typeof OUTLINE;

// Three affine rows, six surface attributes, then the lifted team colour and ID.
export const ENTITY_INSTANCE_FLOATS = ENTITY_GBUF_STRIDE_FLOATS + 4;
const STRIDE_BYTES = ENTITY_INSTANCE_FLOATS * Float32Array.BYTES_PER_ELEMENT;
const INITIAL_CAPACITY = 4;

export class EntityPartBatch {
  readonly part: ModelPartLike;
  data = new Float32Array(ENTITY_INSTANCE_FLOATS * INITIAL_CAPACITY);
  flags = new Uint8Array(INITIAL_CAPACITY);
  count = 0;
  passes = 0;
  common = 0;
  residentPasses = 0;
  private residentCount = 0;
  private buffer: WebGLBuffer | null = null;
  private surface: WebGLVertexArrayObject | null = null;
  private outline: WebGLVertexArrayObject | null = null;
  private byteCapacity = 0;

  constructor(part: ModelPartLike) {
    this.part = part;
  }

  grow(): void {
    const flags = new Uint8Array(this.count * 2);
    flags.set(this.flags);
    this.flags = flags;
    const data = new Float32Array(ENTITY_INSTANCE_FLOATS * flags.length);
    data.set(this.data);
    this.data = data;
  }

  private upload(gl: WebGL2RenderingContext, pass: EntityPass, frame: EntityFrame): void {
    let data = this.data;
    let count = this.count;
    this.residentPasses = this.common;
    if (!(this.common & pass)) {
      // Compact in original list order. Keep only passes that select exactly
      // these rows, so matching camera and outline subsets share an upload too.
      if (frame.scratch.length < data.length) frame.scratch = new Float32Array(data.length);
      data = frame.scratch;
      count = 0;
      let matching = this.passes;
      for (let i = 0; i < this.count; i++) {
        const flags = this.flags[i];
        if (!(flags & pass)) {
          matching &= ~flags;
          continue;
        }
        matching &= flags;
        const from = i * ENTITY_INSTANCE_FLOATS;
        const to = count++ * ENTITY_INSTANCE_FLOATS;
        for (let j = 0; j < ENTITY_INSTANCE_FLOATS; j++) data[to + j] = this.data[from + j];
      }
      this.residentPasses = matching;
    }
    if (!this.buffer) this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    if (this.byteCapacity < this.data.byteLength) {
      this.byteCapacity = this.data.byteLength;
      gl.bufferData(gl.ARRAY_BUFFER, this.byteCapacity, gl.DYNAMIC_DRAW);
    }
    uploadBufferSlice(gl, data, count * ENTITY_INSTANCE_FLOATS);
    this.residentCount = count;
  }

  draw(gl: WebGL2RenderingContext, pass: EntityPass, frame: EntityFrame): number {
    if (!(this.residentPasses & pass)) this.upload(gl, pass, frame);
    let count = this.residentCount;
    if (pass === OUTLINE) {
      if (!this.outline) this.outline = createPartInstanceVao(gl, this.part, this.buffer, STRIDE_BYTES, 'outline');
      else gl.bindVertexArray(this.outline);
      count *= 8;
    } else {
      // The shadow shader only consumes position and the three affine rows.
      if (!this.surface) this.surface = createPartInstanceVao(gl, this.part, this.buffer, STRIDE_BYTES, 'surface');
      else gl.bindVertexArray(this.surface);
    }
    gl.drawElementsInstanced(gl.TRIANGLES, this.part.indexCount, this.part.indexType || gl.UNSIGNED_INT, 0, count);
    return (this.part.indexCount / 3) * count;
  }

  dispose(gl: WebGL2RenderingContext): void {
    if (this.surface) gl.deleteVertexArray(this.surface);
    if (this.outline) gl.deleteVertexArray(this.outline);
    if (this.buffer) gl.deleteBuffer(this.buffer);
  }
}

interface Fallback {
  item: RenderableItem;
  part: ModelPartLike;
  worldMat: Float32Array;
}

export class EntityFrame {
  private seq = 0;
  private consumed = 0;
  private list?: RenderableItem[];
  readonly shadow: EntityPartBatch[] = [];
  readonly surface: EntityPartBatch[] = [];
  readonly outline: EntityPartBatch[] = [];
  readonly shadowFallback: Fallback[] = [];
  readonly surfaceFallback: Fallback[] = [];
  readonly outlineFallback: Fallback[] = [];
  scratch = new Float32Array(0);

  begin(seq: number | undefined, list: RenderableItem[], pass: EntityPass): boolean {
    // The renderer reuses the same list and items across frames. Only a
    // later pass on this exact frame can safely reuse the packed transforms.
    if (seq && seq === this.seq && list === this.list && !(this.consumed & pass) && pass !== SHADOW) {
      this.consumed |= pass;
      return false;
    }
    this.seq = seq ?? 0;
    this.list = list;
    this.consumed = pass;
    for (const batch of this.shadow) batch.count = 0;
    for (const batch of this.surface) batch.count = 0;
    this.shadow.length = this.surface.length = this.outline.length = 0;
    this.shadowFallback.length = this.surfaceFallback.length = this.outlineFallback.length = 0;
    return true;
  }

  append(batch: EntityPartBatch, flags: number): number {
    const row = batch.count;
    if (!row) {
      batch.common = flags;
      batch.passes = 0;
      batch.residentPasses = 0;
    }
    const first = flags & ~batch.passes;
    if (first) {
      if (first & SHADOW) this.shadow.push(batch);
      if (first & SURFACE) this.surface.push(batch);
      if (first & OUTLINE) this.outline.push(batch);
      batch.passes |= first;
    }
    if (row === batch.flags.length) batch.grow();
    batch.common &= flags;
    batch.flags[row] = flags;
    batch.count++;
    return row;
  }

  draw(ctx: RendererContext, pass: EntityPass): void {
    const batches = pass === SHADOW ? this.shadow : pass === SURFACE ? this.surface : this.outline;
    const gl = ctx.gl;
    const stats = ctx._stats;
    for (let i = 0; i < batches.length; i++) {
      const triangles = batches[i].draw(gl, pass, this);
      if (stats) {
        stats.drawCalls++;
        stats.triangles += triangles;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    // The outline pass unbinds after its optional single-part draws.
    if (pass !== OUTLINE) gl.bindVertexArray(null);
  }
}

export function releaseEntityInstances(ctx: RendererContext, freeGpu: boolean): void {
  ctx._entityFrame = undefined;
  const map = ctx._entityPartBatches;
  if (!map) return;
  const gl = ctx.gl;
  if (freeGpu && gl && !gl.isContextLost?.()) {
    for (const batch of map.values()) batch.dispose(gl);
  }
  map.clear();
}
