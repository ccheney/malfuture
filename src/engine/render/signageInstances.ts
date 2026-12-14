import { clamp } from '../math.js';
import { ClipPlanes } from './propCulling.js';
import type { SignageQuad } from './signagePass.js';
import { InstanceBuffer } from './partBatchPool.js';
import { InstancedQuadBatch } from './fxInstances.js';

// Top left, normal, colour, flags, bottom right, and both corners of the UV rectangle.
const ROW_FLOATS = 19;
const BILLBOARD_FLOATS = 18;

/** The signage shader draws both atlas rectangles and free-standing effects. */
abstract class SignageStream extends InstancedQuadBatch {
  protected readonly data: Float32Array;
  private readonly stream = new InstanceBuffer();
  private readonly bits: Uint32Array;
  private readonly stride: number;

  protected constructor(gl: WebGL2RenderingContext, capacity: number, layout: 'sign' | 'billboard') {
    // The sign atlas starts at the top left and uses the opposite winding.
    super(gl, 2, layout === 'sign');
    const sign = layout === 'sign';
    this.stride = sign ? ROW_FLOATS : BILLBOARD_FLOATS;
    this.data = new Float32Array(capacity * this.stride);
    this.bits = new Uint32Array(this.data.buffer);
    this.stream.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.stream.buffer);
    const bind = (location: number, width: number, offset: number) => {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, width, gl.FLOAT, false, this.stride * 4, offset * 4);
      gl.vertexAttribDivisor(location, 1);
    };
    bind(0, 3, 0);
    bind(sign ? 1 : 7, 3, 3);
    bind(3, 3, 6);
    bind(4, 3, 9);
    bind(5, 3, 12);
    if (sign) bind(6, 4, 15);
    else bind(8, 3, 15);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  protected drawRows(count: number): void {
    if (!count) return;
    const gl = this.gl;
    this.stream.upload(gl, this.data, this.bits, count * this.stride, this.stride, this.data.length);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.drawInstances(count);
  }

  override dispose(): void {
    super.dispose();
    this.gl.deleteBuffer(this.stream.buffer);
  }
}

export class SignageBatch extends SignageStream {
  private readonly clip = new ClipPlanes();

  constructor(gl: WebGL2RenderingContext, capacity: number) {
    super(gl, capacity, 'sign');
  }

  draw(count: number): void {
    this.drawRows(count);
  }

  pack(quads: readonly SignageQuad[], viewProj?: Float32Array): number {
    if (!quads.length) return 0;
    const clip = this.clip;
    if (viewProj) clip.update(viewProj);
    const verts = this.data;
    let vFloat = 0;
    for (let i = 0; i < quads.length; i++) {
      const q = quads[i];
      const dx = q.rx * q.hw;
      const dz = q.rz * q.hw;
      const xL = q.cx - dx;
      const xR = q.cx + dx;
      const zL = q.cz - dz;
      const zR = q.cz + dz;
      const yT = q.cy + q.hh;
      const yB = q.cy - q.hh;
      if (viewProj && !clip.intersectsQuad(xL, yT, zL, xR, yT, zR, xR, yB, zR, xL, yB, zL)) continue;
      const packedFlagsX =
        clamp(q.glitchAmt, 0, 1) +
        (q.atlas === 'corp' ? 40 : q.atlas === 'wayfinding' ? 10 : 0) +
        (q.dead ? 20 : 0) +
        Math.max(0, Math.floor(q.animMode ?? 0)) * 100;

      verts[vFloat++] = xL;
      verts[vFloat++] = yT;
      verts[vFloat++] = zL;
      verts[vFloat++] = q.nx;
      verts[vFloat++] = 0;
      verts[vFloat++] = q.nz;
      verts[vFloat++] = q.tint[0];
      verts[vFloat++] = q.tint[1];
      verts[vFloat++] = q.tint[2];
      verts[vFloat++] = packedFlagsX;
      verts[vFloat++] = q.emissive;
      verts[vFloat++] = q.seed;
      verts[vFloat++] = xR;
      verts[vFloat++] = yB;
      verts[vFloat++] = zR;
      verts[vFloat++] = q.uv[0];
      verts[vFloat++] = q.uv[1];
      verts[vFloat++] = q.uv[2];
      verts[vFloat++] = q.uv[3];
    }
    return vFloat / ROW_FLOATS;
  }
}

/** Camera-facing sprites and upright smoke ribbons each have their own blend mode. */
export class BillboardBatch extends SignageStream {
  count = 0;
  private readonly clip = new ClipPlanes();
  private culling = false;

  constructor(gl: WebGL2RenderingContext, capacity: number) {
    super(gl, capacity, 'billboard');
  }

  draw(): void {
    this.drawRows(this.count);
  }

  begin(viewProj?: Float32Array): void {
    this.count = 0;
    this.culling = !!viewProj;
    if (viewProj) this.clip.update(viewProj);
  }

  push(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    x3: number,
    y3: number,
    z3: number,
    color: readonly [number, number, number],
    kind: number,
    intensity: number,
    seed: number
  ): void {
    if (this.culling && !this.clip.intersectsQuad(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3)) return;
    const data = this.data;
    let i = this.count++ * BILLBOARD_FLOATS;
    data[i++] = x0;
    data[i++] = y0;
    data[i++] = z0;
    data[i++] = x1;
    data[i++] = y1;
    data[i++] = z1;
    data[i++] = color[0] ?? 1;
    data[i++] = color[1] ?? 1;
    data[i++] = color[2] ?? 1;
    data[i++] = kind;
    data[i++] = intensity;
    data[i++] = seed;
    data[i++] = x2;
    data[i++] = y2;
    data[i++] = z2;
    data[i++] = x3;
    data[i++] = y3;
    data[i] = z3;
  }
}
