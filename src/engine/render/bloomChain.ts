/**
 * The soft glow around bright light. The emissive picture is halved again and again, and every size is then blended
 * back into the next larger one. The small sizes carry the wide halo and the large ones the tight glow.
 */
import { createFramebuffer, createTexture2D, deleteRenderTarget, setStaticSampler } from '../gl.js';
import type { RendererContext } from './programsAndBuffers.js';

interface BloomLevel {
  fbo: WebGLFramebuffer | null;
  tex: WebGLTexture | null;
  width: number;
  height: number;
}

export interface BloomChain {
  /** From half the canvas down. The first one holds the finished bloom. */
  levels: BloomLevel[];
  width: number;
  height: number;
}

/** The smallest picture has at least this many rows, so the halo spans the same share of any screen. */
const LEAST_ROWS = 10;
const MOST_LEVELS = 8;
/** How much of each smaller picture is carried into the next larger one. */
const SPREAD = 0.82;

/** The size of every picture in the chain for one canvas. */
export function bloomSizes(width: number, height: number): [number, number][] {
  const sizes: [number, number][] = [];
  let w = Math.max(1, width >> 1);
  let h = Math.max(1, height >> 1);
  do {
    sizes.push([w, h]);
    w >>= 1;
    h >>= 1;
  } while (sizes.length < MOST_LEVELS && Math.min(w, h) >= LEAST_ROWS);
  return sizes;
}

/**
 * How much of level `i` comes from the smaller pictures below it. Every level then counts SPREAD times as much as the
 * one before, and the total stays an average, so it cannot overflow a chain that only has 8 bits.
 */
export function bloomShare(i: number, levels: number): number {
  return (SPREAD - SPREAD ** (levels - i)) / (1 - SPREAD ** (levels - i));
}

export function createBloomChain(ctx: RendererContext): BloomChain {
  const { gl } = ctx;
  // Bloom is light, not paint: in 8 bits its faint outer part would show as rings.
  const float = Boolean(gl._caps?.colorBufferFloat ?? ctx.gbuffer?.floatHdr);
  const sizes = bloomSizes(ctx.gbuffer?.width ?? ctx.width ?? 1, ctx.gbuffer?.height ?? ctx.height ?? 1);
  const levels = sizes.map(([width, height]) => {
    const tex = float
      ? createTexture2D(gl, width, height, gl.R11F_G11F_B10F, gl.RGB, gl.UNSIGNED_INT_10F_11F_11F_REV)
      : createTexture2D(gl, width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
    return { fbo: createFramebuffer(gl, { colorAttachments: [tex] }), tex, width, height };
  });
  return { levels, width: levels[0].width, height: levels[0].height };
}

export function deleteBloomChain(ctx: RendererContext, chain: BloomChain): void {
  for (const level of chain.levels) deleteRenderTarget(ctx.gl, level.fbo, [level.tex]);
}

export function drawBloomChain(ctx: RendererContext, chain: BloomChain): void {
  const { gl, gbuffer } = ctx;
  const { bloomDown: down, bloomUp: up } = ctx.programs;
  if (!gbuffer || !down || !up) return;
  const { levels } = chain;

  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  gl.disable(gl.BLEND);
  gl.bindVertexArray(ctx.quad.vao);
  gl.activeTexture(gl.TEXTURE0);

  const draw = (
    target: BloomLevel,
    tex: WebGLTexture | null,
    texel: WebGLUniformLocation | null,
    w: number,
    h: number
  ): void => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.width, target.height);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform2f(texel, 1 / w, 1 / h);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  };

  gl.useProgram(down);
  setStaticSampler(gl, down, 'uTex', down._uniforms.uTex, 0);
  gl.uniform1f(down._uniforms.uFromPaint, 1);
  draw(levels[0], gbuffer.rt2, down._uniforms.uTexelSize, gbuffer.width, gbuffer.height);
  gl.uniform1f(down._uniforms.uFromPaint, 0);
  for (let i = 1; i < levels.length; i++) {
    const from = levels[i - 1];
    draw(levels[i], from.tex, down._uniforms.uTexelSize, from.width, from.height);
  }

  gl.useProgram(up);
  setStaticSampler(gl, up, 'uTex', up._uniforms.uTex, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  for (let i = levels.length - 1; i > 0; i--) {
    const from = levels[i];
    gl.uniform1f(up._uniforms.uShare, bloomShare(i - 1, levels.length));
    draw(levels[i - 1], from.tex, up._uniforms.uTexelSize, from.width, from.height);
  }
  gl.disable(gl.BLEND);

  const draws = 2 * levels.length - 1;
  ctx._stats.drawCalls += draws;
  ctx._stats.triangles += 2 * draws;
  gl.bindVertexArray(null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}
