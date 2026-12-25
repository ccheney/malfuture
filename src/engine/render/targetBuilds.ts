/**
 * On Windows, WebGL runs on Direct3D. A shader linked there is built for one render target. Its first draw into
 * several targets builds it again, and the graphics process stops until that is done. Drawing every such shader
 * once while the others are still linking moves those stops behind the loading screen.
 */

import { COMMON_LIGHTING_UBO_BINDING, createFramebuffer, createTexture2D, getShaderRegistry } from '../gl.js';
import { readRendererName } from '../graphicsChip.js';

const SEVERAL_TARGETS = /layout\s*\(\s*location\s*=\s*[1-9]/;
/** The smoke columns and lamp glints draw signage without the normals. */
const WITHOUT_NORMALS = /\buSignageTex\b/;
/** SAMPLER_2D, SAMPLER_3D, SAMPLER_CUBE, SAMPLER_2D_SHADOW and SAMPLER_2D_ARRAY. */
const SAMPLER_TYPES = new Set([0x8b5e, 0x8b5f, 0x8b60, 0x8b62, 0x8dc1]);
/** The start of the game waits no longer than this for one build. */
const MAX_WAIT_MS = 20_000;
/** The smallest of these shaders takes longer than this to build. */
const STORED_MS = 100;

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** True when the browser translates WebGL to Direct3D. */
export function buildsForTargetsAtFirstDraw(gl: WebGL2RenderingContext): boolean {
  try {
    return /\bdirect3d/i.test(readRendererName(gl));
  } catch {
    return false;
  }
}

/** Every sampler type needs a texture unit of its own, or the draw is refused. Returns the samplers to put back. */
function separateSamplers(gl: WebGL2RenderingContext, program: WebGLProgram): WebGLUniformLocation[] {
  const units = new Map<number, number>();
  const moved: WebGLUniformLocation[] = [];
  const count = Number(gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS)) || 0;
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i);
    if (!info || !SAMPLER_TYPES.has(info.type)) continue;
    if (!units.has(info.type)) units.set(info.type, units.size);
    const unit = units.get(info.type) as number;
    const location = unit > 0 ? gl.getUniformLocation(program, info.name) : null;
    if (!location) continue;
    gl.uniform1i(location, unit);
    moved.push(location);
  }
  return moved;
}

/** One triangle without area into tiny targets of the same number. It leaves no pixel anywhere. */
class TargetBuilder {
  private _gl: WebGL2RenderingContext;
  private _targets: (WebGLTexture | null)[];
  private _framebuffer: WebGLFramebuffer;
  private _vao: WebGLVertexArrayObject | null;
  private _block: WebGLBuffer | null;

  constructor(gl: WebGL2RenderingContext) {
    this._gl = gl;
    this._targets = [0, 1, 2].map(() => createTexture2D(gl, 1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null));
    this._framebuffer = createFramebuffer(gl, { colorAttachments: this._targets });
    this._vao = gl.createVertexArray();
    this._block = gl.createBuffer();
  }

  draw(program: WebGLProgram, withoutNormals: boolean): void {
    const gl = this._gl;
    const block = gl.getIndexedParameter(gl.UNIFORM_BUFFER_BINDING, COMMON_LIGHTING_UBO_BINDING) as WebGLBuffer | null;
    gl.useProgram(program);
    const moved = separateSamplers(gl, program);
    if (program._hasCommonLightingUbo) {
      const index = gl.getUniformBlockIndex(program, 'CommonLighting');
      const size = Number(gl.getActiveUniformBlockParameter(program, index, gl.UNIFORM_BLOCK_DATA_SIZE));
      gl.bindBufferBase(gl.UNIFORM_BUFFER, COMMON_LIGHTING_UBO_BINDING, this._block);
      gl.bufferData(gl.UNIFORM_BUFFER, size, gl.STATIC_DRAW);
    }
    gl.bindVertexArray(this._vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._framebuffer);
    gl.drawBuffers([withoutNormals ? gl.NONE : gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    for (const location of moved) gl.uniform1i(location, 0);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, COMMON_LIGHTING_UBO_BINDING, block);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.useProgram(null);
  }

  /** Lets the graphics process show a picture between two builds. Returns how long it was busy, or Infinity. */
  async finished(): Promise<number> {
    const gl = this._gl;
    const start = performance.now();
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    let ms = 0;
    let ready = false;
    while (sync && !ready && !gl.isContextLost() && ms <= MAX_WAIT_MS) {
      await nextFrame();
      ready = gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED;
      ms = performance.now() - start;
    }
    gl.deleteSync(sync);
    return ready ? ms : Infinity;
  }

  dispose(): void {
    const gl = this._gl;
    gl.deleteFramebuffer(this._framebuffer);
    for (const texture of this._targets) gl.deleteTexture(texture);
    gl.deleteVertexArray(this._vao);
    gl.deleteBuffer(this._block);
  }
}

/**
 * Waits for `linking` and meanwhile draws the shaders that are ready, one at a time. Elsewhere than on Direct3D,
 * and when anything goes wrong, it only waits: the first picture then builds what is missing, as before.
 */
export async function buildForTargetsWhile<T>(gl: WebGL2RenderingContext, linking: Promise<T>): Promise<T> {
  if (!buildsForTargetsAtFirstDraw(gl)) return linking;
  let done = false;
  const linked = linking.finally(() => (done = true));
  linked.catch(() => {});
  let builder: TargetBuilder | null = null;
  try {
    builder = new TargetBuilder(gl);
    const drawn = new Set<WebGLProgram>();
    // A stored build takes no time, so the next draws need not wait for each other.
    let stored = false;
    for (;;) {
      const last = done;
      const waiting = getShaderRegistry(gl)
        .linked()
        .filter(({ program, fsSrc }) => !drawn.has(program) && SEVERAL_TARGETS.test(fsSrc));
      for (const { program, fsSrc } of stored ? waiting : waiting.slice(0, 1)) {
        drawn.add(program);
        builder.draw(program, false);
        if (WITHOUT_NORMALS.test(fsSrc)) builder.draw(program, true);
      }
      if (waiting.length) {
        const ms = await builder.finished();
        if (ms > MAX_WAIT_MS) break;
        stored = ms < STORED_MS;
      } else if (last) break;
      else await nextFrame();
    }
  } catch (error) {
    console.warn('Shaders are not built for their targets yet', error);
  }
  builder?.dispose();
  return linked;
}
