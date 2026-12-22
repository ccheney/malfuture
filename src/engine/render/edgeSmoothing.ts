/**
 * Final screen smoothing. The inked scene draws into an offscreen target, then a single pass
 * softens stair-steps on its way to the canvas. Overlays draw afterwards and stay sharp.
 */
import { createFramebuffer, createTexture2D, setStaticSampler } from '../gl.js';
import type { RendererContext } from './programsAndBuffers.js';

interface SmoothingTarget {
  fbo: WebGLFramebuffer | null;
  tex: WebGLTexture | null;
  width: number;
  height: number;
  linear: boolean;
  /** Programs are rebuilt with the context, so a different one means the old target is gone. */
  program: WebGLProgram;
}

const targets = new WeakMap<object, SmoothingTarget>();

/** The strongest performance relief drops smoothing before it drops anything the player needs. */
const MAX_RELIEF_LEVEL = 3;

export function disposeEdgeSmoothing(ctx: RendererContext, freeGpu = true): void {
  const target = targets.get(ctx);
  if (!target) return;
  if (freeGpu && !ctx.gl.isContextLost?.()) {
    ctx.gl.deleteFramebuffer(target.fbo);
    ctx.gl.deleteTexture(target.tex);
  }
  targets.delete(ctx);
}

function ensureTarget(ctx: RendererContext, program: WebGLProgram): SmoothingTarget | null {
  const { gl, width, height } = ctx;
  const linear = Boolean(ctx.hdrActive && gl._caps?.colorBufferFloat && gl._caps?.floatLinear);
  const current = targets.get(ctx);
  if (
    current?.program === program &&
    current.width === width &&
    current.height === height &&
    current.linear === linear
  ) {
    return current;
  }
  disposeEdgeSmoothing(ctx, current?.program === program);
  const tex = createTexture2D(
    gl,
    width,
    height,
    linear ? gl.RGBA16F : gl.RGBA8,
    gl.RGBA,
    linear ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
    null,
    { minFilter: gl.LINEAR, magFilter: gl.LINEAR, wrapS: gl.CLAMP_TO_EDGE, wrapT: gl.CLAMP_TO_EDGE }
  );
  const target = { fbo: createFramebuffer(gl, { colorAttachments: [tex] }), tex, width, height, linear, program };
  targets.set(ctx, target);
  return target;
}

/** Bind the target the ink pass should draw into: offscreen when smoothing, otherwise the canvas. */
export function beginEdgeSmoothing(ctx: RendererContext): boolean {
  const { gl } = ctx;
  const program = ctx.programs.edgeSmoothing;
  const wanted =
    program && ctx.graphics?.quality !== 'low' && (ctx.perfRelief?.level ?? 0) <= MAX_RELIEF_LEVEL && ctx.width > 0;
  const target = wanted ? ensureTarget(ctx, program) : null;
  gl.bindFramebuffer(gl.FRAMEBUFFER, target?.fbo ?? null);
  return Boolean(target?.fbo);
}

/** Smooth the offscreen picture onto the canvas. Expects the fullscreen quad to be bound. */
export function finishEdgeSmoothing(ctx: RendererContext): void {
  const { gl } = ctx;
  const program = ctx.programs.edgeSmoothing;
  const target = targets.get(ctx);
  if (!program || !target) return;
  const u = program._uniforms;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.useProgram(program);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, target.tex);
  setStaticSampler(gl, program, 'uTex', u.uTex, 0);
  gl.uniform2f(u.uTexelSize, 1 / target.width, 1 / target.height);
  gl.uniform1f(u.uLinearInput, target.linear ? 1 : 0);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
  ctx._stats.drawCalls++;
  ctx._stats.triangles += 2;
}
