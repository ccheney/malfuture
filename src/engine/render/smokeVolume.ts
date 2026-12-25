/**
 * Small-size march of the fog-of-war smoke. Smoke is soft, so it is marched for a fraction of the pixels
 * and the composite scales it up along depth edges. Without a usable target the composite marches every pixel itself.
 */
import { createFramebuffer, createTexture2D, setStaticSampler } from '../gl.js';
import type { CameraLike, RendererContext } from './programsAndBuffers.js';

export interface SmokeTarget {
  /** Null when the driver refused this target. Kept, so it is not asked again every frame. */
  fbo: WebGLFramebuffer | null;
  lit: WebGLTexture | null;
  glow: WebGLTexture | null;
  guide: WebGLTexture | null;
  width: number;
  height: number;
  /** Screen pixels covered by one smoke texel, in each direction. */
  texel: number;
  /** Programs are rebuilt with the context, so a different one means the old target is gone. */
  program: WebGLProgram;
}

const targets = new WeakMap<object, SmokeTarget>();

/** The smoke picture has at most this many rows, whatever the size of the canvas. */
export const SMOKE_ROWS = 216;

/** The strongest performance relief removes the smoke altogether. */
const MAX_RELIEF_LEVEL = 3;

/** Whether the fog-of-war smoke is drawn at all in this frame. */
export function isSmokeActive(ctx: RendererContext, camera: CameraLike | null | undefined): boolean {
  return Boolean(
    ctx.fogTex &&
    !ctx.ignoreFog &&
    camera?.invViewProj &&
    ctx.smokeNoise3D &&
    (ctx.perfRelief?.level ?? 0) <= MAX_RELIEF_LEVEL
  );
}

export function smokeCameraHeight(camera: CameraLike | null | undefined): number {
  const height = camera?.eye?.[1] ?? camera?.height ?? 48;
  return Number.isFinite(height) ? height : 48;
}

export function disposeSmokeVolume(ctx: RendererContext, freeGpu = true): void {
  const target = targets.get(ctx);
  if (!target) return;
  if (freeGpu && !ctx.gl.isContextLost?.()) {
    ctx.gl.deleteFramebuffer(target.fbo);
    ctx.gl.deleteTexture(target.lit);
    ctx.gl.deleteTexture(target.glow);
    ctx.gl.deleteTexture(target.guide);
  }
  targets.delete(ctx);
}

function ensureTarget(
  ctx: RendererContext,
  program: WebGLProgram,
  sceneWidth: number,
  sceneHeight: number
): SmokeTarget {
  const { gl } = ctx;
  const texel = Math.ceil(sceneHeight / SMOKE_ROWS);
  const width = Math.ceil(sceneWidth / texel);
  const height = Math.ceil(sceneHeight / texel);
  const current = targets.get(ctx);
  if (current?.program === program && current.texel === texel && current.width === width && current.height === height) {
    return current;
  }
  disposeSmokeVolume(ctx, current?.program === program);
  const lit = createTexture2D(gl, width, height, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
  const glow = createTexture2D(gl, width, height, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
  const guide = createTexture2D(gl, width, height, gl.RG16F, gl.RG, gl.HALF_FLOAT);
  let fbo: WebGLFramebuffer | null = null;
  try {
    fbo = createFramebuffer(gl, { colorAttachments: [lit, glow, guide] });
  } catch {
    // The composite marches at full size instead.
  }
  const target = { fbo, lit, glow, guide, width, height, texel, program };
  targets.set(ctx, target);
  return target;
}

/** March the smoke for this frame's scene. Null means the composite has to march it. */
export function drawSmokeVolume(
  ctx: RendererContext,
  camera: CameraLike | null | undefined,
  time: number
): SmokeTarget | null {
  const { gl, gbuffer } = ctx;
  const program = ctx.programs.smokeVolume;
  // Smoke colours and coverage need more than 8 bits, or the scaled-up picture would show bands.
  if (!program || !gbuffer || !gl._caps?.colorBufferFloat || !isSmokeActive(ctx, camera)) return null;
  if (gbuffer.height <= SMOKE_ROWS) return null;
  const target = ensureTarget(ctx, program, gbuffer.width, gbuffer.height);
  if (!target.fbo) return null;
  gl.useProgram(program);
  if (!program._hasCommonLightingUbo || !ctx._syncCommonLightingUbo?.(camera, time)) return null;

  gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
  gl.viewport(0, 0, target.width, target.height);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);
  gl.bindVertexArray(ctx.quad.vao);

  const u = program._uniforms;
  const bind = (unit: number, name: string, tex: WebGLTexture | null | undefined, kind: number = gl.TEXTURE_2D) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(kind, tex ?? null);
    setStaticSampler(gl, program, name, u[name], unit);
  };
  bind(1, 'uNormalDepthIdTex', gbuffer.rt1);
  bind(5, 'uFogTex', ctx.fogTex);
  bind(6, 'uCityGlowTex', ctx.cityGlowTex ?? gbuffer.rt2);
  bind(7, 'uSmokeNoise3D', ctx.smokeNoise3D, gl.TEXTURE_3D);
  bind(8, 'uHeightFieldTex', ctx.heightFieldTex ?? gbuffer.rt2);
  gl.uniform1f(u.uHasHeightField, ctx.heightFieldTex ? 1 : 0);
  gl.uniformMatrix4fv(u.uInvViewProj, false, camera!.invViewProj!);
  gl.uniform1f(u.uCameraHeight, smokeCameraHeight(camera));
  gl.uniform1i(u.uSmokeTexel, target.texel);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
  ctx._stats.drawCalls++;
  ctx._stats.triangles += 2;
  return target;
}
