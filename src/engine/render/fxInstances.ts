/** A quad has four arbitrary world-space corners. Colour, shader mode and
 * depth parameters are constant across its triangles. Keep their order for
 * alpha blending and send them once per quad. */
import { uploadBufferSlice } from './partBatchPool.js';
import { ClipPlanes } from './propCulling.js';
import type { FxQuadRawFn, SubRendererStatsLike } from './subRendererCommon.js';

export const FX_QUAD_FLOATS = 21;
const STRIDE = FX_QUAD_FLOATS * Float32Array.BYTES_PER_ELEMENT;
const UVS = Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1);
const INDICES = Uint16Array.of(0, 1, 2, 0, 2, 3);
const REVERSED_INDICES = Uint16Array.of(0, 3, 2, 0, 2, 1);

/** The constructor leaves the quad VAO bound for the instance attributes. */
export abstract class InstancedQuadBatch {
  protected readonly gl: WebGL2RenderingContext;
  private readonly vao: WebGLVertexArrayObject | null;
  private readonly uv: WebGLBuffer | null;
  private readonly indices: WebGLBuffer | null;

  protected constructor(gl: WebGL2RenderingContext, cornerLocation: number, reversed = false) {
    this.gl = gl;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.uv = gl.createBuffer();
    this.indices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uv);
    gl.bufferData(gl.ARRAY_BUFFER, UVS, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(cornerLocation);
    gl.vertexAttribPointer(cornerLocation, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, reversed ? REVERSED_INDICES : INDICES, gl.STATIC_DRAW);
  }

  drawInstances(count: number): void {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.drawElementsInstanced(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0, count);
  }

  // On a second match the first row may still hold a visible effect. Sample
  // one corner three times so warmup cannot write a pixel or disturb the row.
  drawWarmupTriangle(zeroIndices: WebGLBuffer): void {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, zeroIndices);
    try {
      gl.drawElementsInstanced(gl.TRIANGLES, 3, gl.UNSIGNED_SHORT, 0, 1);
    } finally {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indices);
    }
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.uv);
    gl.deleteBuffer(this.indices);
  }
}

export class FxQuads {
  count = 0;
  data = new Float32Array(FX_QUAD_FLOATS * 256);
  frame = 0;
  sameView = false;
  retained = 0;
  private readonly clip = new ClipPlanes();
  private culling = false;
  private rejected = 0;

  begin(viewProj?: Float32Array | null): void {
    this.frame++;
    this.count = this.rejected = this.retained = 0;
    const changed = viewProj ? this.clip.update(viewProj) : false;
    this.sameView = !!viewProj === this.culling && !changed;
    this.culling = !!viewProj;
  }

  // The caller verified the same geometry, view and material in this slot
  // last frame. A shared colour array can still have changed in place.
  retain(row: number, rgb: ArrayLike<number>): boolean {
    if (row < 0) {
      this.rejected++;
      return true;
    }
    if (row !== this.count) return false;
    const o = row * FX_QUAD_FLOATS + 12;
    if (
      !Object.is(this.data[o], Math.fround(rgb[0])) ||
      !Object.is(this.data[o + 1], Math.fround(rgb[1])) ||
      !Object.is(this.data[o + 2], Math.fround(rgb[2]))
    )
      return false;
    if (this.retained === row) this.retained++;
    this.count++;
    return true;
  }

  // Offscreen lines still consume their share of marker and catenary budgets.
  get vertCount(): number {
    return (this.count + this.rejected) * 4;
  }

  // A sagging span stays between its straight chord and a copy shifted down
  // by the maximum drop. Charge the full group to the original quad budget.
  rejectSpan(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    drop: number,
    padding: number,
    count: number
  ): boolean {
    if (
      !this.culling ||
      this.clip.intersectsQuad(ax, ay, az, bx, by, bz, bx, by - drop, bz, ax, ay - drop, az, padding)
    ) {
      return false;
    }
    this.rejected += count;
    return true;
  }

  private grow(): void {
    const larger = new Float32Array(this.data.length * 2);
    larger.set(this.data);
    this.data = larger;
  }

  // Keep the writer small enough to inline at high-volume call sites.
  // Apply optional defaults at the stores and grow only on overflow.
  readonly emit: FxQuadRawFn = (
    x0,
    y0,
    z0,
    x1,
    y1,
    z1,
    x2,
    y2,
    z2,
    x3,
    y3,
    z3,
    r,
    g,
    b,
    emissive,
    alpha,
    mode,
    skipDepth,
    paramY,
    paramZ
  ) => {
    if (this.culling && !this.clip.intersectsQuad(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3)) {
      this.rejected++;
      return;
    }
    const o = this.count++ * FX_QUAD_FLOATS;
    if (o === this.data.length) this.grow();
    const d = this.data;
    d[o] = x0;
    d[o + 1] = y0;
    d[o + 2] = z0;
    d[o + 3] = x1;
    d[o + 4] = y1;
    d[o + 5] = z1;
    d[o + 6] = x2;
    d[o + 7] = y2;
    d[o + 8] = z2;
    d[o + 9] = x3;
    d[o + 10] = y3;
    d[o + 11] = z3;
    d[o + 12] = r;
    d[o + 13] = g;
    d[o + 14] = b;
    d[o + 15] = emissive;
    d[o + 16] = alpha;
    d[o + 17] = mode;
    d[o + 18] = skipDepth === undefined ? 0 : skipDepth;
    d[o + 19] = paramY === undefined ? 1 : paramY;
    d[o + 20] = paramZ === undefined ? 0 : paramZ;
  };
}

export class FxQuadBatch extends InstancedQuadBatch {
  private readonly instances: WebGLBuffer | null;
  private capacity = STRIDE;
  private lastData: Float32Array | null = null;
  private lastFrame = -1;
  private lastCount = 0;

  constructor(gl: WebGL2RenderingContext) {
    super(gl, 0);
    this.instances = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    // A zeroed row allows warmup with the live vertex layout before emission.
    gl.bufferData(gl.ARRAY_BUFFER, this.capacity, gl.DYNAMIC_DRAW);
    for (let i = 1; i <= 7; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, STRIDE, (i - 1) * 12);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  draw(quads: FxQuads, stats?: SubRendererStatsLike | null): void {
    if (!quads.count) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    if (quads.data.byteLength > this.capacity) {
      this.capacity = quads.data.byteLength;
      gl.bufferData(gl.ARRAY_BUFFER, this.capacity, gl.DYNAMIC_DRAW);
    }
    // A missed draw, different stream or buffer growth breaks residency.
    const first =
      this.lastData === quads.data && this.lastFrame === quads.frame - 1 ? Math.min(this.lastCount, quads.retained) : 0;
    if (first < quads.count && typeof gl.STREAM_DRAW === 'number') {
      gl.bufferData(gl.ARRAY_BUFFER, this.capacity, gl.STREAM_DRAW);
      uploadBufferSlice(gl, quads.data, quads.count * FX_QUAD_FLOATS);
    } else uploadBufferSlice(gl, quads.data, (quads.count - first) * FX_QUAD_FLOATS, first * FX_QUAD_FLOATS);
    this.lastData = quads.data;
    this.lastFrame = quads.frame;
    this.lastCount = quads.count;
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.drawInstances(quads.count);
    if (stats) {
      stats.drawCalls++;
      stats.triangles += quads.count * 2;
      if (typeof stats.fxVertices === 'number') stats.fxVertices += quads.count * 4;
    }
  }

  override dispose(): void {
    super.dispose();
    this.lastData = null;
    this.gl.deleteBuffer(this.instances);
  }
}
