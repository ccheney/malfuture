/** Pack each visible part once. All passes use the same transform, but
 * their subsets and the first occurrence of each geometry can differ. */
import {
  createPartInstanceVao,
  ENTITY_GBUF_STRIDE_FLOATS,
  ENTITY_SHADOW_STRIDE_BYTES,
  ENTITY_SHADOW_STRIDE_FLOATS,
  uploadBufferSlice,
} from './partBatchPool.js';
import type { MeshBounds, ModelPartLike, RenderableItem, RendererContext } from './programsAndBuffers.js';
import type { FrameViews } from './propCulling.js';
import { uploadPartPositions } from './positionMesh.js';

export const SHADOW = 1;
export const SURFACE = 2;
export const OUTLINE = 4;
export type EntityPass = typeof SHADOW | typeof SURFACE | typeof OUTLINE;

// Three affine rows, six surface attributes, then the lifted team colour and ID.
export const ENTITY_INSTANCE_FLOATS = ENTITY_GBUF_STRIDE_FLOATS + 4;
const STRIDE_BYTES = ENTITY_INSTANCE_FLOATS * Float32Array.BYTES_PER_ELEMENT;
const INITIAL_CAPACITY = 4;

// Test the articulated mesh after applying its final affine transform. The
// absolute linear rows bound the extents even with shear or a negative scale.
export function visiblePartPasses(views: FrameViews, bounds: MeshBounds, m: Float32Array, flags: number): number {
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const cz = (bounds.minZ + bounds.maxZ) * 0.5;
  const x = m[0] * cx + m[4] * cy + m[8] * cz + m[12];
  const y = m[1] * cx + m[5] * cy + m[9] * cz + m[13];
  const z = m[2] * cx + m[6] * cy + m[10] * cz + m[14];
  const hx = bounds.maxX - cx;
  const hy = bounds.maxY - cy;
  const hz = bounds.maxZ - cz;
  const dx = Math.abs(m[0]) * hx + Math.abs(m[4]) * hy + Math.abs(m[8]) * hz;
  const dy = Math.abs(m[1]) * hx + Math.abs(m[5]) * hy + Math.abs(m[9]) * hz;
  const dz = Math.abs(m[2]) * hx + Math.abs(m[6]) * hy + Math.abs(m[10]) * hz;
  const r = Math.sqrt(dx * dx + dy * dy + dz * dz) + 0.05;
  const camera = flags & OUTLINE ? views.outlined : views.camera;
  if (flags & SURFACE && !camera.intersects(x, y, z, r)) flags &= SHADOW;
  if (flags & SHADOW && !views.light.intersects(x, y, z, r)) flags &= ~SHADOW;
  return flags;
}

class InstanceBuffer {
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
      gl.bufferData(gl.ARRAY_BUFFER, previous.byteLength, gl.DYNAMIC_DRAW);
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

export class EntityPartBatch {
  readonly part: ModelPartLike;
  data = new Float32Array(ENTITY_INSTANCE_FLOATS * INITIAL_CAPACITY);
  private bits = new Uint32Array(this.data.buffer);
  flags = new Uint8Array(INITIAL_CAPACITY);
  count = 0;
  queued = 0;
  passes = 0;
  common = 0;
  residentPasses = 0;
  private residentCount = 0;
  private readonly shared = new InstanceBuffer();
  private transforms?: InstanceBuffer;
  private shadow: WebGLVertexArrayObject | null = null;
  private surface: WebGLVertexArrayObject | null = null;
  private outline: WebGLVertexArrayObject | null = null;
  private outlineMesh?: ReturnType<typeof uploadPartPositions>;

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
    this.bits = new Uint32Array(data.buffer);
  }

  private upload(gl: WebGL2RenderingContext, pass: EntityPass, frame: EntityFrame, compactShadow: boolean): void {
    let data = this.data;
    let bits = this.bits;
    let count = this.count;
    const stride = compactShadow ? ENTITY_SHADOW_STRIDE_FLOATS : ENTITY_INSTANCE_FLOATS;
    this.residentPasses = this.common;
    if (compactShadow || !(this.common & pass)) {
      // Compact in original list order. Keep only passes that select exactly
      // these rows, so matching camera and outline subsets share an upload too.
      if (frame.scratch.length < data.length) {
        frame.scratch = new Float32Array(data.length);
        frame.scratchBits = new Uint32Array(frame.scratch.buffer);
      }
      data = frame.scratch;
      bits = frame.scratchBits;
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
        const to = count++ * stride;
        // Both layouts consist of complete vec4 attributes.
        for (let j = 0; j < stride; j += 4) {
          data[to + j] = this.data[from + j];
          data[to + j + 1] = this.data[from + j + 1];
          data[to + j + 2] = this.data[from + j + 2];
          data[to + j + 3] = this.data[from + j + 3];
        }
      }
      this.residentPasses = compactShadow ? SHADOW : matching;
    }
    const stream = compactShadow ? (this.transforms ??= new InstanceBuffer()) : this.shared;
    stream.upload(gl, data, bits, count * stride, stride, this.flags.length * stride);
    this.residentCount = count;
  }

  draw(gl: WebGL2RenderingContext, pass: EntityPass, frame: EntityFrame): number {
    // Equal lists share one upload. Different caster and camera lists would
    // overwrite the same live buffer twice. Only send transforms to depth.
    const compactShadow = pass === SHADOW && (this.common & (SHADOW | SURFACE)) !== (SHADOW | SURFACE);
    if (!(this.residentPasses & pass)) this.upload(gl, pass, frame, compactShadow);
    let count = this.residentCount;
    let type = this.part.indexType || gl.UNSIGNED_INT;
    if (pass === OUTLINE) {
      if (this.outlineMesh === undefined) this.outlineMesh = uploadPartPositions(gl, this.part);
      const mesh = this.outlineMesh ?? this.part;
      if (!this.outline) this.outline = createPartInstanceVao(gl, mesh, this.shared.buffer, STRIDE_BYTES, 'outline');
      else gl.bindVertexArray(this.outline);
      type = mesh.indexType || gl.UNSIGNED_INT;
      count *= 8;
    } else if (compactShadow) {
      if (!this.shadow)
        this.shadow = createPartInstanceVao(
          gl,
          this.part,
          this.transforms!.buffer,
          ENTITY_SHADOW_STRIDE_BYTES,
          'shadow'
        );
      else gl.bindVertexArray(this.shadow);
    } else {
      if (!this.surface)
        this.surface = createPartInstanceVao(gl, this.part, this.shared.buffer, STRIDE_BYTES, 'surface');
      else gl.bindVertexArray(this.surface);
    }
    gl.drawElementsInstanced(gl.TRIANGLES, this.part.indexCount, type, 0, count);
    return (this.part.indexCount / 3) * count;
  }

  dispose(gl: WebGL2RenderingContext): void {
    if (this.surface) gl.deleteVertexArray(this.surface);
    if (this.outline) gl.deleteVertexArray(this.outline);
    if (this.outlineMesh) {
      gl.deleteBuffer(this.outlineMesh.vbo);
      gl.deleteBuffer(this.outlineMesh.ebo);
    }
    if (this.shadow) gl.deleteVertexArray(this.shadow);
    if (this.shared.buffer) gl.deleteBuffer(this.shared.buffer);
    if (this.transforms?.buffer) gl.deleteBuffer(this.transforms.buffer);
  }
}

interface Fallback {
  item: RenderableItem;
  part: ModelPartLike;
  worldMat: Float32Array;
}

export class EntityFrame {
  readonly material = new Float32Array(ENTITY_INSTANCE_FLOATS - ENTITY_SHADOW_STRIDE_FLOATS);
  // The same rig can appear hundreds of times. Keep these indices local to
  // the renderer so two contexts can use the same models with different VAOs.
  readonly byRig = new WeakMap<ModelPartLike[], EntityPartBatch[]>();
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
  scratchBits = new Uint32Array(this.scratch.buffer);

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
    for (const batch of this.shadow) batch.queued = 0;
    for (const batch of this.surface) batch.queued = 0;
    this.shadow.length = this.surface.length = this.outline.length = 0;
    this.shadowFallback.length = this.surfaceFallback.length = this.outlineFallback.length = 0;
    return true;
  }

  append(batch: EntityPartBatch, eligible: number, flags: number): number {
    // First occurrence determines the draw order, including depth ties and
    // alpha blended outlines. Queue the geometry before clipping its rows.
    if (!batch.queued) {
      batch.count = 0;
      batch.passes = 0;
      batch.residentPasses = 0;
    }
    const first = eligible & ~batch.queued;
    if (first) {
      if (first & SHADOW) this.shadow.push(batch);
      if (first & SURFACE) this.surface.push(batch);
      if (first & OUTLINE) this.outline.push(batch);
      batch.queued |= first;
    }
    if (!flags) return -1;
    const row = batch.count;
    batch.passes |= flags;
    if (row === batch.flags.length) batch.grow();
    batch.common = row ? batch.common & flags : flags;
    batch.flags[row] = flags;
    batch.count++;
    return row;
  }

  draw(ctx: RendererContext, pass: EntityPass): void {
    const batches = pass === SHADOW ? this.shadow : pass === SURFACE ? this.surface : this.outline;
    const gl = ctx.gl;
    const stats = ctx._stats;
    for (let i = 0; i < batches.length; i++) {
      if (!(batches[i].passes & pass)) continue;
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
