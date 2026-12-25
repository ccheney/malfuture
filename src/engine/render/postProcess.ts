/**
 * Post-processing pipeline: half-res emissive bloom blur, screen-space ray-traced
 * neon GI & bilateral denoiser, and final cel-ink Sobel composite pass.
 */

import { clamp, smoothstep } from '../math.js';
import { setStaticSampler } from '../gl.js';
import { beginEdgeSmoothing, finishEdgeSmoothing } from './edgeSmoothing.js';
import { createSmokeNoise3DTexture } from './fogSmoke3D.js';
import { pentadLiftPose } from './pentadLift.js';
import { drawSmokeVolume, isSmokeActive, smokeCameraHeight } from './smokeVolume.js';
import type { CameraLike, RendererContext } from './programsAndBuffers.js';

interface ImpactFrameState {
  framesLeft: number;
  totalFrames: number;
  strength: number;
  reducedMotion: boolean;
}

const _impactFrameByCtx = new WeakMap<object, ImpactFrameState>();

function getImpactFrameState(ctx: object): ImpactFrameState {
  let state = _impactFrameByCtx.get(ctx);
  if (!state) {
    state = { framesLeft: 0, totalFrames: 0, strength: 0, reducedMotion: false };
    _impactFrameByCtx.set(ctx, state);
  }
  return state;
}

/**
 * True when the player's reduced-motion setting (or the OS preference in Auto mode) is on for this renderer.
 * Read by render-only motion: impact frames, hitstop, hit tilt and the brownout flicker.
 */
export function isRenderReducedMotion(ctx: object | null | undefined): boolean {
  if (!ctx) return false;
  return Boolean(_impactFrameByCtx.get(ctx)?.reducedMotion);
}

/**
 * Sync the reduced-motion setting into the renderer (main.ts applies it with the other accessibility settings).
 * When enabled, any pending impact punch is cleared immediately.
 */
export function setImpactFrameReducedMotion(ctx: object | null | undefined, enabled: boolean): void {
  if (!ctx) return;
  const state = getImpactFrameState(ctx);
  state.reducedMotion = Boolean(enabled);
  if (state.reducedMotion) {
    state.framesLeft = 0;
    state.totalFrames = 0;
    state.strength = 0;
  }
}

/**
 * Trigger a render-only 1-2 frame emissive/contrast punch on heavy impacts
 * (building collapses, catalyst_strike, orbital_impact). Never pauses simulation.
 */
export function triggerRenderImpactFrame(
  ctx: object | null | undefined,
  strength = 0.85,
  frames = 2,
  reducedMotion?: boolean
): void {
  if (!ctx) return;
  const state = getImpactFrameState(ctx);
  if (reducedMotion !== undefined) {
    state.reducedMotion = Boolean(reducedMotion);
  }
  if (state.reducedMotion) {
    state.framesLeft = 0;
    state.totalFrames = 0;
    state.strength = 0;
    return;
  }
  const safeFrames = Math.max(1, Math.min(3, Math.round(frames)));
  const safeStrength = clamp(Number(strength) || 0, 0, 1.5);
  if (safeStrength <= 0) return;
  state.framesLeft = Math.max(state.framesLeft, safeFrames);
  state.totalFrames = Math.max(state.totalFrames, safeFrames);
  state.strength = Math.max(state.strength, safeStrength);
}

export const postProcessMethods = {
  _drawBloomPass(this: RendererContext): void {
    const gl = this.gl;
    const b = this.bloom;
    const gb = this.gbuffer;
    const prog = this.programs.bloomBlur;
    if (!b || !gb || !prog) return;
    const u = prog._uniforms;

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.useProgram(prog);
    gl.bindVertexArray(this.quad.vao);

    const runBlurPass = (fbo: WebGLFramebuffer | null, tex: WebGLTexture | null, dx: number, dy: number): void => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform2f(u.uDirection, dx, dy);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };

    // Pass 1: Horizontal RT2 -> bloomA (sample full-res gb.rt2 using gb's texel size)
    gl.uniform2f(u.uTexelSize, 1 / gb.width, 1 / gb.height);
    gl.viewport(0, 0, b.width, b.height);
    gl.activeTexture(gl.TEXTURE0);
    setStaticSampler(gl, prog, 'uTex', u.uTex, 0);
    runBlurPass(b.fboA, gb.rt2, 1, 0);

    // Pass 2-4: Half-res vertical/horizontal softening (keep unit direction so Rakos bilinear tap weights stay aligned)
    gl.uniform2f(u.uTexelSize, 1 / b.width, 1 / b.height);
    runBlurPass(b.fboB, b.texA, 0, 1);
    runBlurPass(b.fboA, b.texB, 1, 0);
    runBlurPass(b.fboB, b.texA, 0, 1);

    this._stats.drawCalls += 4;
    this._stats.triangles += 8;
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  },

  _drawRayTracePass(this: RendererContext, time: number, camera?: CameraLike | null): void {
    const gl = this.gl;
    const rt = this.rtgi;
    const gb = this.gbuffer;
    const giProg = this.programs.rtGi;
    const bProg = this.programs.rtBlur;
    if (!rt || !gb || !giProg || !bProg) return;

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.quad.vao);

    // Pass 1: Reduced-size Screen-Space Ray-Traced Neon GI & Reflections -> rt.fboA
    const giU = giProg._uniforms;
    gl.useProgram(giProg);
    const giUboOk = Boolean(giProg._hasCommonLightingUbo && camera && this._syncCommonLightingUbo?.(camera, time));
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fboA);
    gl.viewport(0, 0, rt.width, rt.height);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gb.rt0);
    setStaticSampler(gl, giProg, 'uColorTex', giU.uColorTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gb.rt1);
    setStaticSampler(gl, giProg, 'uNormalDepthIdTex', giU.uNormalDepthIdTex, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, gb.rt2);
    setStaticSampler(gl, giProg, 'uEmissiveTex', giU.uEmissiveTex, 2);

    const hasHeightField = Boolean(this.bakedLightTex && this.heightFieldTex && camera?.invViewProj);
    if (this.bakedLightTex && giU.uBakedLightTex) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.bakedLightTex);
      setStaticSampler(gl, giProg, 'uBakedLightTex', giU.uBakedLightTex, 3);
    }
    if (this.heightFieldTex && giU.uHeightFieldTex) {
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.heightFieldTex);
      setStaticSampler(gl, giProg, 'uHeightFieldTex', giU.uHeightFieldTex, 4);
    }
    if (giU.uInvViewProj && camera?.invViewProj) {
      gl.uniformMatrix4fv(giU.uInvViewProj, false, camera.invViewProj);
    }
    if (giU.uHasHeightField) gl.uniform1f(giU.uHasHeightField, hasHeightField ? 1.0 : 0.0);
    // Rays are measured in half-canvas pixels, whatever size the target has, so the glow keeps its width.
    if (giU.uResolution) gl.uniform2f(giU.uResolution, gb.width / 2, gb.height / 2);
    if (!giUboOk) {
      if (giU.uCameraPos && camera?.eye) {
        gl.uniform3fv(giU.uCameraPos, camera.eye);
      }
      if (giU.uMapWorldSize) gl.uniform1f(giU.uMapWorldSize, this.mapWorldSize);
      if (giU.uTime) gl.uniform1f(giU.uTime, time);
      if (giU.uWeatherNight) gl.uniform1f(giU.uWeatherNight, this._envUniforms.night);
      if (giU.uWeatherWetness) gl.uniform1f(giU.uWeatherWetness, this._envUniforms.wetness);
      if (giU.uWeatherSnow) gl.uniform1f(giU.uWeatherSnow, this._envUniforms.snow);
      if (giU.uHdrEnabled) gl.uniform1f(giU.uHdrEnabled, this.hdrActive ? 1.0 : 0.0);
    }

    let cUvX = 0.5;
    let cUvY = 0.5;
    let cViewDepth = 0.0;
    let cIntensity = 0.0;
    const cl = this._cursorLight;
    if (cl && cl.intensity > 0.005 && camera?.view && camera?.viewProj) {
      const lx = cl.worldX;
      const ly = (Number.isFinite(cl.worldY) ? cl.worldY : this.sampleTerrainHeight(cl.worldX, cl.worldZ)) + 0.15;
      const lz = cl.worldZ;
      const v = camera.view;
      const vx = v[0] * lx + v[4] * ly + v[8] * lz + v[12];
      const vy = v[1] * lx + v[5] * ly + v[9] * lz + v[13];
      const vz = v[2] * lx + v[6] * ly + v[10] * lz + v[14];
      cViewDepth = clamp(Math.hypot(vx, vy, vz) / 160.0, 0.0, 1.0);

      const vp = camera.viewProj;
      const cx = vp[0] * lx + vp[4] * ly + vp[8] * lz + vp[12];
      const cy = vp[1] * lx + vp[5] * ly + vp[9] * lz + vp[13];
      const cw = vp[3] * lx + vp[7] * ly + vp[11] * lz + vp[15];
      if (cw > 0.001) {
        const uvX = (cx / cw) * 0.5 + 0.5;
        const uvY = (cy / cw) * 0.5 + 0.5;
        if (uvX >= -0.5 && uvX <= 1.5 && uvY >= -0.5 && uvY <= 1.5) {
          cUvX = uvX;
          cUvY = uvY;
          cIntensity = cl.intensity;
        }
      }
    }
    if (giU.uCursorLightScreen) {
      gl.uniform4f(giU.uCursorLightScreen, cUvX, cUvY, cViewDepth, cIntensity);
    }
    if (giU.uCursorLightColor) {
      const cBoost = 1.0 + (this._envUniforms?.night || 0) * 0.22 + (this._envUniforms?.wetness || 0) * 0.12;
      gl.uniform3f(giU.uCursorLightColor, 0.36 * cBoost, 0.8 * cBoost, 0.94 * cBoost);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Pass 2 & 3: Separable depth-aware bilateral denoiser (rt.texA -> rt.fboB -> rt.fboA)
    const bU = bProg._uniforms;
    gl.useProgram(bProg);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gb.rt1);
    setStaticSampler(gl, bProg, 'uNormalDepthIdTex', bU.uNormalDepthIdTex, 1);
    gl.uniform2f(bU.uTexelSize, 1 / rt.width, 1 / rt.height);

    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fboB);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, rt.texA);
    setStaticSampler(gl, bProg, 'uTex', bU.uTex, 0);
    gl.uniform2f(bU.uDirection, 1, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fboA);
    gl.bindTexture(gl.TEXTURE_2D, rt.texB);
    gl.uniform2f(bU.uDirection, 0, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    this._stats.drawCalls += 3;
    this._stats.triangles += 6;
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  },

  _drawCompositePass(this: RendererContext, camera?: CameraLike | null, time = 0, outlineStrength = 1): void {
    const gl = this.gl;
    const prog = this.programs.composite;
    const gb = this.gbuffer;
    const b = this.bloom;
    if (!prog || !gb) return;
    const u = prog._uniforms;

    const smoke = drawSmokeVolume(this, camera, time);
    const smoothing = beginEdgeSmoothing(this);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);

    gl.useProgram(prog);
    const compUboOk = Boolean(prog._hasCommonLightingUbo && camera && this._syncCommonLightingUbo?.(camera, time));
    gl.bindVertexArray(this.quad.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gb.rt0);
    setStaticSampler(gl, prog, 'uColorTex', u.uColorTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gb.rt1);
    setStaticSampler(gl, prog, 'uNormalDepthIdTex', u.uNormalDepthIdTex, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, b?.texB ?? gb.rt2);
    setStaticSampler(gl, prog, 'uBloomTex', u.uBloomTex, 2);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, gb.rt2);
    setStaticSampler(gl, prog, 'uEmissiveTex', u.uEmissiveTex, 3);

    if (u.uRayTraceTex) {
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.rtgi?.texA ?? gb.rt2);
      setStaticSampler(gl, prog, 'uRayTraceTex', u.uRayTraceTex, 4);
    }
    if (u.uFogTex) {
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, this.fogTex ?? gb.rt2);
      setStaticSampler(gl, prog, 'uFogTex', u.uFogTex, 5);
    }
    if (u.uCityGlowTex) {
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, this.cityGlowTex ?? gb.rt2);
      setStaticSampler(gl, prog, 'uCityGlowTex', u.uCityGlowTex, 6);
    }
    if (u.uSmokeNoise3D) {
      if (!this.smokeNoise3D && typeof gl.texImage3D === 'function') {
        this.smokeNoise3D = createSmokeNoise3DTexture(gl);
      }
      gl.activeTexture(gl.TEXTURE7);
      if (gl.TEXTURE_3D) {
        gl.bindTexture(gl.TEXTURE_3D, this.smokeNoise3D ?? null);
      }
      setStaticSampler(gl, prog, 'uSmokeNoise3D', u.uSmokeNoise3D, 7);
    }
    if (u.uHeightFieldTex) {
      gl.activeTexture(gl.TEXTURE8);
      gl.bindTexture(gl.TEXTURE_2D, this.heightFieldTex ?? gb.rt2);
      setStaticSampler(gl, prog, 'uHeightFieldTex', u.uHeightFieldTex, 8);
    }
    if (u.uHasHeightField) {
      gl.uniform1f(u.uHasHeightField, this.heightFieldTex ? 1.0 : 0.0);
    }
    if (u.uInvViewProj && camera?.invViewProj) {
      gl.uniformMatrix4fv(u.uInvViewProj, false, camera.invViewProj);
    }
    if (u.uVolFogActive) {
      gl.uniform1f(u.uVolFogActive, isSmokeActive(this, camera) ? 1.0 : 0.0);
    }
    if (u.uSmokeTexel) {
      gl.uniform1i(u.uSmokeTexel, smoke?.texel ?? 0);
      gl.activeTexture(gl.TEXTURE9);
      gl.bindTexture(gl.TEXTURE_2D, smoke?.lit ?? gb.rt2);
      setStaticSampler(gl, prog, 'uSmokeLitTex', u.uSmokeLitTex, 9);
      // Unit 10 keeps the city glow for passes that share the common lighting.
      gl.activeTexture(gl.TEXTURE11);
      gl.bindTexture(gl.TEXTURE_2D, smoke?.glow ?? gb.rt2);
      setStaticSampler(gl, prog, 'uSmokeGlowTex', u.uSmokeGlowTex, 11);
      gl.activeTexture(gl.TEXTURE12);
      gl.bindTexture(gl.TEXTURE_2D, smoke?.guide ?? gb.rt2);
      setStaticSampler(gl, prog, 'uSmokeGuideTex', u.uSmokeGuideTex, 12);
    }

    gl.uniform2f(u.uResolution, this.width, this.height);
    if (u.uCameraHeight) {
      gl.uniform1f(u.uCameraHeight, smokeCameraHeight(camera));
    }
    if (u.uPentadAtmosphere) {
      const lift = pentadLiftPose(this, camera?.eye?.[1] ?? 0);
      gl.uniform1f(u.uPentadAtmosphere, lift ? 1 - smoothstep(0.02, 0.32, lift.progress) : 0);
    }
    const camReduced = Boolean((camera as { reducedMotion?: boolean } | null | undefined)?.reducedMotion);
    const impactState = _impactFrameByCtx.get(this);
    let impactPunch = 0;
    if (impactState) {
      if (camReduced || impactState.reducedMotion) {
        impactState.framesLeft = 0;
        impactState.totalFrames = 0;
        impactState.strength = 0;
      } else if (impactState.framesLeft > 0) {
        const frameFrac = impactState.framesLeft / Math.max(1, impactState.totalFrames);
        impactPunch = impactState.strength * frameFrac;
        impactState.framesLeft--;
        if (impactState.framesLeft <= 0) {
          impactState.totalFrames = 0;
          impactState.strength = 0;
        }
      }
    }

    const baseBloom = this.graphics.bloom && b ? 0.92 : 0.0;
    gl.uniform1f(u.uBloomStrength, b ? baseBloom + impactPunch * 0.85 : 0.0);
    if (u.uOutlineStrength) {
      const baseOutline = this.graphics.outlines ? outlineStrength : 0.0;
      gl.uniform1f(u.uOutlineStrength, baseOutline > 0 ? baseOutline + impactPunch * 0.2 : 0.0);
    }
    if (u.uStoryMode) {
      gl.uniform1f(u.uStoryMode, (this as { _storyCompositeMode?: number })._storyCompositeMode ? 1.0 : 0.0);
    }
    if (u.uImpactLightning) {
      gl.uniform1f(
        u.uImpactLightning,
        compUboOk ? impactPunch * 1.45 : this._envUniforms.lightning + impactPunch * 1.45
      );
    }
    const rtActive = Boolean(this.graphics.rayTracing && !this.perfRelief?.disableRtGi && this.rtgi);
    if (u.uRayTraceStrength) gl.uniform1f(u.uRayTraceStrength, rtActive ? 1.0 : 0.0);
    if (u.uHdrPeak) gl.uniform1f(u.uHdrPeak, this.hdrPeak ?? 2.6);
    if (!compUboOk) {
      gl.uniform3fv(u.uInkColor, this.inkColor);
      if (u.uHazeColor) gl.uniform3fv(u.uHazeColor, this.hazeColor);
      if (u.uWeatherNight) gl.uniform1f(u.uWeatherNight, this._envUniforms.night);
      if (u.uDisasterReentry) gl.uniform1f(u.uDisasterReentry, this._envUniforms.disasterReentry || 0);
      if (u.uIonStorm) gl.uniform1f(u.uIonStorm, this._envUniforms.ionStorm || 0);
      if (u.uHdrEnabled) gl.uniform1f(u.uHdrEnabled, this.hdrActive ? 1.0 : 0.0);
      if (u.uHdrP3) gl.uniform1f(u.uHdrP3, this.hdrActive && this.hdrColorSpace === 'display-p3-linear' ? 1.0 : 0.0);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    this._stats.drawCalls++;
    this._stats.triangles += 2;
    if (smoothing) finishEdgeSmoothing(this);
    gl.bindVertexArray(null);
  },
};
