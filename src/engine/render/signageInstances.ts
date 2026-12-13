import { clamp } from '../math.js';
import { ClipPlanes } from './propCulling.js';
import type { SignageQuad } from './signagePass.js';
import { InstanceBuffer } from './partBatchPool.js';
import { InstancedQuadBatch } from './fxInstances.js';

// Top left, normal, colour, flags, bottom right, and both corners of the UV rectangle.
const ROW_FLOATS = 19;

export class SignageBatch extends InstancedQuadBatch {
  private readonly clip = new ClipPlanes();
  private readonly data: Float32Array;
  private readonly stream = new InstanceBuffer();
  private readonly bits: Uint32Array;

  constructor(gl: WebGL2RenderingContext, capacity: number) {
    // Corner zero is the top left. Walk down before going right to retain the original winding.
    super(gl, 2, true);
    this.data = new Float32Array(capacity * ROW_FLOATS);
    this.bits = new Uint32Array(this.data.buffer);
    this.stream.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.stream.buffer);
    const bind = (location: number, width: number, offset: number) => {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, width, gl.FLOAT, false, ROW_FLOATS * 4, offset * 4);
      gl.vertexAttribDivisor(location, 1);
    };
    bind(0, 3, 0);
    bind(1, 3, 3);
    bind(3, 3, 6);
    bind(4, 3, 9);
    bind(5, 3, 12);
    bind(6, 4, 15);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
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
        (q.atlas === 'wayfinding' ? 10 : 0) +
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

  draw(count: number): void {
    if (!count) return;
    const gl = this.gl;
    this.stream.upload(gl, this.data, this.bits, count * ROW_FLOATS, ROW_FLOATS, this.data.length);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.drawInstances(count);
  }

  override dispose(): void {
    super.dispose();
    this.gl.deleteBuffer(this.stream.buffer);
  }
}
