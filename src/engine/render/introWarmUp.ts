/**
 * Match intro warm-up (#104): compile shader programs and upload the signage and wayfinding atlases and the
 * ground layers behind the intro's black curtain, then draw one frame, so frame 0 has no compile or upload hitch.
 */

import type { ComicRenderer, RenderCameraLike } from '../renderer.js';
import { VERTEX_STRIDE_FLOATS, bindVertexLayout, setStaticSampler } from '../gl.js';
import {
  ENTITY_SHADOW_STRIDE_BYTES,
  PROP_INSTANCE_STRIDE_BYTES,
  bindInstanceColumns,
  createPartInstanceVao,
  setStandardAlphaBlend,
} from './partBatchPool.js';
import { ENTITY_INSTANCE_FLOATS } from './entityInstances.js';
import { warmStorm } from './ionStorm.js';
import { POSITION_STRIDE_BYTES } from './positionMesh.js';
import {
  SHADOW_RES,
  createRendererPrograms,
  type ProgramLike,
  type RendererContext,
  type RenderSimulationLike,
  type RenderUiStateLike,
} from './programsAndBuffers.js';

const WARMUP_VERT_ZERO = new Float32Array(VERTEX_STRIDE_FLOATS);
const WARMUP_IDX_ZERO = new Uint32Array([0, 0, 0]);
const WARMUP_INST_ZERO = new Float32Array(ENTITY_INSTANCE_FLOATS);

function warmUpDeferredPsos(renderer: ComicRenderer, camera: RenderCameraLike): void {
  const gl = renderer.gl;
  if (!gl || typeof gl.createVertexArray !== 'function') return;
  const progs = renderer.programs;
  if (!progs) return;

  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  const ebo = gl.createBuffer();
  const instVbo = gl.createBuffer();
  if (!vao || !vbo || !ebo || !instVbo) {
    if (vao) gl.deleteVertexArray(vao);
    if (vbo) gl.deleteBuffer(vbo);
    if (ebo) gl.deleteBuffer(ebo);
    if (instVbo) gl.deleteBuffer(instVbo);
    return;
  }

  let outlineVao: WebGLVertexArrayObject | null = null;
  try {
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, WARMUP_VERT_ZERO, gl.STATIC_DRAW);
    bindVertexLayout(gl);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, WARMUP_IDX_ZERO, gl.STATIC_DRAW);

    gl.bindBuffer(gl.ARRAY_BUFFER, instVbo);
    gl.bufferData(gl.ARRAY_BUFFER, WARMUP_INST_ZERO, gl.STATIC_DRAW);
    // Drivers may key the compiled pipeline on the write mask and vertex
    // layout. Use the live state and degenerate triangles for every draw.
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);

    // 1. Depth-only shadow PSOs (matching _drawShadowPass state)
    gl.bindFramebuffer(gl.FRAMEBUFFER, renderer.shadowFbo ?? null);
    gl.viewport(0, 0, SHADOW_RES, SHADOW_RES);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    const drawShadowProg = (prog: ProgramLike | undefined, instanced: boolean): void => {
      if (!prog) return;
      const u = prog._uniforms;
      gl.useProgram(prog);
      if (u.uLightViewProj && renderer._lightViewProj) {
        gl.uniformMatrix4fv(u.uLightViewProj, false, renderer._lightViewProj);
      }
      if (!instanced && u.uModel) {
        gl.uniformMatrix4fv(u.uModel, false, renderer._lightViewProj);
      }
      if (instanced && typeof gl.drawElementsInstanced === 'function') {
        gl.drawElementsInstanced(gl.TRIANGLES, 3, gl.UNSIGNED_INT, 0, 1);
      } else {
        gl.drawElements(gl.TRIANGLES, 3, gl.UNSIGNED_INT, 0);
      }
    };
    drawShadowProg(progs.shadowDepth, false);
    bindInstanceColumns(gl, 'prop', PROP_INSTANCE_STRIDE_BYTES);
    drawShadowProg(progs.shadowInstanced, true);
    // A shadow-only instance carries just its transform. Visible casters
    // can share the wider surface and outline record instead.
    if (progs.shadowMatrixInstanced) {
      bindInstanceColumns(gl, 'shadow', ENTITY_SHADOW_STRIDE_BYTES);
      drawShadowProg(progs.shadowMatrixInstanced, true);
      bindInstanceColumns(gl, 'shadow', WARMUP_INST_ZERO.byteLength);
      drawShadowProg(progs.shadowMatrixInstanced, true);
    }

    // 2. MRT G-Buffer crystal and world rim PSOs (matching _drawGBufferPass state)
    const crystalProg = progs.crystalInstanced;
    if (crystalProg && renderer.gbuffer?.fbo) {
      bindInstanceColumns(gl, 'prop', PROP_INSTANCE_STRIDE_BYTES);
      gl.bindFramebuffer(gl.FRAMEBUFFER, renderer.gbuffer.fbo);
      gl.viewport(0, 0, renderer.gbuffer.width, renderer.gbuffer.height);
      gl.useProgram(crystalProg);
      // The hidden frame's overlays leave G-buffer attachments on the
      // sampler units. The sequence still belongs to that same frame.
      renderer._commonTexturesBoundSeq = 0;
      renderer._bindCommonLightingUniforms?.(crystalProg, camera, 0);
      if (typeof gl.drawElementsInstanced === 'function') {
        gl.drawElementsInstanced(gl.TRIANGLES, 3, gl.UNSIGNED_INT, 0, 1);
      }
      // A campaign map hides the rim, but its story can cut to the planet.
      if (progs.worldRim) {
        gl.useProgram(progs.worldRim);
        gl.drawElements(gl.TRIANGLES, 3, gl.UNSIGNED_INT, 0);
      }
    }

    // 3. Default framebuffer blend PSOs (outlines, FX overlays, hex shields)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, renderer.width, renderer.height);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    setStandardAlphaBlend(gl);

    const bindOverlayCommon = (prog: ProgramLike): void => {
      const u = prog._uniforms;
      const uboOk = Boolean(prog._hasCommonLightingUbo && renderer._syncCommonLightingUbo?.(camera, 0));
      if (u.uResolution) gl.uniform2f(u.uResolution, renderer.width, renderer.height);
      if (!uboOk) {
        if (u.uViewProj) gl.uniformMatrix4fv(u.uViewProj, false, camera.viewProj);
        if (u.uView) gl.uniformMatrix4fv(u.uView, false, camera.view);
        if (u.uCameraPos && camera.eye) gl.uniform3fv(u.uCameraPos, camera.eye);
        if (u.uTime) gl.uniform1f(u.uTime, 0);
      }
    };

    const outlineProg = progs.unitOutlineInstanced;
    if (outlineProg && renderer.gbuffer?.rt1 && typeof gl.drawElementsInstanced === 'function') {
      const ou = outlineProg._uniforms;
      gl.useProgram(outlineProg);
      bindOverlayCommon(outlineProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, renderer.gbuffer.rt1);
      setStaticSampler(gl, outlineProg, 'uNormalDepthIdTex', ou.uNormalDepthIdTex, 0);
      if (ou.uOutlineAlpha) gl.uniform1f(ou.uOutlineAlpha, 0.0);
      if (ou.uOutlineRadiusNdc) gl.uniform2f(ou.uOutlineRadiusNdc, 0.0, 0.0);
      // Reuse the zero-filled buffers with the live outline stride and divisors.
      outlineVao = createPartInstanceVao(
        gl,
        { vbo, ebo, indexCount: 3, positionStrideBytes: POSITION_STRIDE_BYTES },
        instVbo,
        WARMUP_INST_ZERO.byteLength,
        'outline'
      );
      if (outlineVao) gl.drawElementsInstanced(gl.TRIANGLES, 3, gl.UNSIGNED_SHORT, 0, 8);
    }

    const fxProg = progs.fxOverlay;
    if (fxProg) {
      const fu = fxProg._uniforms;
      gl.useProgram(fxProg);
      bindOverlayCommon(fxProg);
      if (renderer.gbuffer?.rt1 && fu.uDepthTex) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, renderer.gbuffer.rt1);
        setStaticSampler(gl, fxProg, 'uDepthTex', fu.uDepthTex, 0);
      }
      renderer.fxBatch.drawWarmupTriangle(ebo);
    }

    warmStorm(renderer as unknown as RendererContext, camera);
    // The pass leaves the live state behind. Go back to the one shared by the draws below.
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    setStandardAlphaBlend(gl);

    const w2FxProg = progs.wave2Fx;
    if (w2FxProg) {
      const wu = w2FxProg._uniforms;
      gl.useProgram(w2FxProg);
      bindOverlayCommon(w2FxProg);
      if (wu.uSkipDepthTest) gl.uniform1f(wu.uSkipDepthTest, 1.0);
      if (renderer.gbuffer?.rt1 && wu.uDepthTex) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, renderer.gbuffer.rt1);
        setStaticSampler(gl, w2FxProg, 'uDepthTex', wu.uDepthTex, 0);
      }
      if (renderer.fogTex && wu.uFogTex) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, renderer.fogTex);
        setStaticSampler(gl, w2FxProg, 'uFogTex', wu.uFogTex, 1);
      }
      renderer.fxBatch.drawWarmupTriangle(ebo);
    }

    gl.bindVertexArray(vao);
    const domeProg = progs.wave2HexDome;
    if (domeProg) {
      const du = domeProg._uniforms;
      gl.useProgram(domeProg);
      bindOverlayCommon(domeProg);
      if (du.uSkipDepthTest) gl.uniform1f(du.uSkipDepthTest, 1.0);
      if (renderer.gbuffer?.rt1 && du.uDepthTex) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, renderer.gbuffer.rt1);
        setStaticSampler(gl, domeProg, 'uDepthTex', du.uDepthTex, 0);
      }
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.drawElements(gl.TRIANGLES, 3, gl.UNSIGNED_INT, 0);
    }
  } finally {
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (outlineVao) gl.deleteVertexArray(outlineVao);
    gl.deleteVertexArray(vao);
    gl.deleteBuffer(vbo);
    gl.deleteBuffer(ebo);
    gl.deleteBuffer(instVbo);
  }
}

export function warmUpMatchRenderer(
  renderer: ComicRenderer,
  sim: RenderSimulationLike | null | undefined,
  camera: RenderCameraLike,
  uiState: RenderUiStateLike | null = null
): void {
  const gl = renderer.gl;
  if (renderer._contextLost) return;
  if (!renderer._shadersReady || !renderer.programs?.composite) {
    renderer._compileAbort?.abort();
    renderer._compileAbort = null;
    renderer.programs = createRendererPrograms(gl);
    renderer.expansionRenderer?.init?.(renderer.programs);
    renderer.wave2Renderer?.init?.(renderer.programs);
    renderer._shadersReady = true;
  }
  renderer._updateMapDataTextures(sim);
  renderer._updateGroundLayers?.(sim);
  if (renderer.signageAtlas) {
    renderer.signageAtlas.update(sim, renderer._envUniforms, 0);
  }
  if (renderer.signagePass) {
    renderer.signagePass.warmUpWayfindingAtlas(
      sim?.map || renderer.map,
      renderer.signageAtlas?.canvas ?? null,
      renderer.perfRelief?.level ?? 0
    );
  }
  renderer._shadowDirty = true;
  // Submit the actual scene first. The driver can start on its shadow
  // and surface passes while we set up the remaining layouts.
  renderer.render(sim, camera, uiState, 0, 1);
  warmUpDeferredPsos(renderer, camera);
  gl.flush?.();
}
