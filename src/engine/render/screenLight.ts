/**
 * Lighting that needs the finished scene picture: shade in corners, reflections on wet ground and water, and light
 * in the haze. Each is drawn small, blurred along surfaces and blended in by the composite.
 *
 * All of it reads only what the scene pass drew under the player's own fog of war, so none of it can give away
 * something hidden. A pass that cannot run returns null, and the composite leaves its effect out.
 */
import { clamp } from '../math.js';
import { createFramebuffer, createTexture2D, deleteRenderTarget, setStaticSampler } from '../gl.js';
import { createSmokeNoise3DTexture } from './fogSmoke3D.js';
import type { CameraLike, ProgramLike, RendererContext } from './programsAndBuffers.js';

interface Layer {
  fbo: WebGLFramebuffer | null;
  tex: WebGLTexture | null;
  spareFbo: WebGLFramebuffer | null;
  spareTex: WebGLTexture | null;
  width: number;
  height: number;
  /** Programs are rebuilt with the context, so a different one means the old target is gone. */
  program: ProgramLike;
}

type LayerName = 'occlusion' | 'reflections' | 'atmosphere';

export interface ScreenLight {
  occlusion: WebGLTexture | null;
  reflections: WebGLTexture | null;
  atmosphere: WebGLTexture | null;
  /** Haze per world unit at ground height. */
  haze: number;
}

const layers = new WeakMap<object, Map<LayerName, Layer>>();

/** How far a corner reaches, in world units. A tank is about two units wide. */
const OCCLUSION_REACH = 1.7;
/** Haze is soft, so it is lit for at most this many rows, whatever the size of the canvas. */
const ATMOSPHERE_ROWS = 240;
const MAX_RELIEF = { occlusion: 1, reflections: 1, atmosphere: 2 } as const;

const NO_LIGHT: ScreenLight = { occlusion: null, reflections: null, atmosphere: null, haze: 0 };

export function disposeScreenLight(ctx: RendererContext, freeGpu = true): void {
  if (freeGpu) {
    for (const layer of layers.get(ctx)?.values() ?? []) {
      deleteRenderTarget(ctx.gl, layer.fbo, [layer.tex]);
      deleteRenderTarget(ctx.gl, layer.spareFbo, [layer.spareTex]);
    }
  }
  layers.delete(ctx);
}

function ensureLayer(ctx: RendererContext, name: LayerName, program: ProgramLike, scale: number): Layer {
  const { gl } = ctx;
  const width = Math.max(1, Math.round(ctx.gbuffer!.width * scale));
  const height = Math.max(1, Math.round(ctx.gbuffer!.height * scale));
  let mine = layers.get(ctx);
  if (!mine) layers.set(ctx, (mine = new Map()));
  const current = mine.get(name);
  if (current?.program === program && current.width === width && current.height === height) return current;
  if (current?.program === program) {
    deleteRenderTarget(gl, current.fbo, [current.tex]);
    deleteRenderTarget(gl, current.spareFbo, [current.spareTex]);
  }
  const make = (): WebGLTexture | null =>
    name === 'occlusion'
      ? createTexture2D(gl, width, height, gl.R8, gl.RED, gl.UNSIGNED_BYTE)
      : createTexture2D(gl, width, height, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
  const tex = make();
  const spareTex = make();
  const layer = {
    fbo: createFramebuffer(gl, { colorAttachments: [tex] }),
    tex,
    spareFbo: createFramebuffer(gl, { colorAttachments: [spareTex] }),
    spareTex,
    width,
    height,
    program,
  };
  mine.set(name, layer);
  return layer;
}

/** Thin on a clear day, thicker at night and in snow, and thickest in rain. */
export function hazeDensity(env: { night?: number; wetness?: number; snow?: number }): number {
  return (
    0.007 +
    0.014 * clamp(env.night ?? 0, 0, 1) +
    0.024 * clamp(env.wetness ?? 0, 0, 1) +
    0.01 * clamp(env.snow ?? 0, 0, 1)
  );
}

export function drawScreenLight(
  ctx: RendererContext,
  camera: CameraLike | null | undefined,
  time: number
): ScreenLight {
  const { gl, gbuffer, programs } = ctx;
  const blur = programs.rtBlur;
  const proj = camera?.proj;
  // Distances in 8 bits are too coarse to find a place in the scene again.
  if (!gbuffer || !blur || !proj || !ctx.hasFloatRT1 || ctx.graphics?.quality === 'low') return NO_LIGHT;
  const relief = ctx.perfRelief?.level ?? 0;
  const rows = gbuffer.height;

  const bind = (
    program: ProgramLike,
    unit: number,
    name: string,
    tex: WebGLTexture | null | undefined,
    kind: number = gl.TEXTURE_2D
  ): void => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(kind, tex ?? null);
    setStaticSampler(gl, program, name, program._uniforms[name], unit);
  };
  const quad = (fbo: WebGLFramebuffer | null): void => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    ctx._stats.drawCalls++;
    ctx._stats.triangles += 2;
  };

  /** Draw one layer and blur it along the surfaces it lies on. */
  const paint = (
    name: LayerName,
    program: ProgramLike | undefined,
    scale: number,
    setUniforms: (program: ProgramLike) => void
  ): WebGLTexture | null => {
    if (!program || relief > MAX_RELIEF[name]) return null;
    gl.useProgram(program);
    if (program._hasCommonLightingUbo && !ctx._syncCommonLightingUbo?.(camera, time)) return null;
    const layer = ensureLayer(ctx, name, program, scale);
    gl.viewport(0, 0, layer.width, layer.height);
    bind(program, 1, 'uNormalDepthIdTex', gbuffer.rt1);
    gl.uniform2f(program._uniforms.uViewRay, 1 / proj[0], 1 / proj[5]);
    setUniforms(program);
    quad(layer.fbo);

    const u = blur._uniforms;
    gl.useProgram(blur);
    bind(blur, 1, 'uNormalDepthIdTex', gbuffer.rt1);
    gl.uniform2f(u.uTexelSize, 1 / layer.width, 1 / layer.height);
    bind(blur, 0, 'uTex', layer.tex);
    gl.uniform2f(u.uDirection, 1, 0);
    quad(layer.spareFbo);
    gl.bindTexture(gl.TEXTURE_2D, layer.spareTex);
    gl.uniform2f(u.uDirection, 0, 1);
    quad(layer.fbo);
    return layer.tex;
  };

  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  gl.disable(gl.BLEND);
  gl.bindVertexArray(ctx.quad.vao);

  const occlusion = ctx.graphics.shadows
    ? paint('occlusion', programs.ambientOcclusion, 0.5, ({ _uniforms: u }) => gl.uniform1f(u.uReach, OCCLUSION_REACH))
    : null;

  const reflections = ctx.graphics.rayTracing
    ? paint('reflections', programs.reflections, 0.5, (program) => {
        bind(program, 0, 'uColorTex', gbuffer.rt0);
        bind(program, 2, 'uEmissiveTex', gbuffer.rt2);
      })
    : null;

  let atmosphere: WebGLTexture | null = null;
  if (camera.invViewProj && ctx.fogTex && relief <= MAX_RELIEF.atmosphere) {
    ctx.smokeNoise3D ??= createSmokeNoise3DTexture(gl);
    if (ctx.smokeNoise3D) {
      atmosphere = paint('atmosphere', programs.atmosphere, Math.min(0.5, ATMOSPHERE_ROWS / rows), (program) => {
        bind(program, 0, 'uShadowMap', ctx.shadowDepthTex);
        bind(program, 5, 'uFogTex', ctx.fogTex);
        bind(program, 6, 'uCityGlowTex', ctx.cityGlowTex ?? gbuffer.rt2);
        bind(program, 7, 'uSmokeNoise3D', ctx.smokeNoise3D, gl.TEXTURE_3D);
        gl.uniformMatrix4fv(program._uniforms.uInvViewProj, false, camera.invViewProj!);
      });
    }
  }
  gl.bindVertexArray(null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { occlusion, reflections, atmosphere, haze: atmosphere ? hazeDensity(ctx._envUniforms) : 0 };
}
