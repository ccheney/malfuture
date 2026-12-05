/**
 * Live 3D Cel-Shaded Isometric Icon Baker (cached per faction).
 */

import { TILE_SIZE, Mat4 } from '../math.js';
import { PALETTE } from '../../assets/palette.js';
import { BUILDINGS, UNITS } from '../../game/config.js';
import { acquireProgram } from '../gl.js';
import {
  getFactionColors,
  type MeshBounds,
  type ProgramLike,
  type RenderEntityData,
  type RendererContext,
} from './programsAndBuffers.js';

export const ICON_STUDIO_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform mat3 uNormalMat;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vColor;
out vec3 vFlags;

vec3 safeNormalize(vec3 v) {
  float len2 = dot(v, v);
  return len2 > 1e-8 ? v * inversesqrt(len2) : vec3(0.0, 1.0, 0.0);
}

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = safeNormalize(uNormalMat * aNormal);
  vColor = aColor;
  vFlags = aFlags;
  gl_Position = uViewProj * wp;
}
`;

export const ICON_STUDIO_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vColor;
in vec3 vFlags;

uniform vec3 uCamPos;
uniform vec3 uFactionPrimary;
uniform vec3 uFactionSecondary;
uniform vec3 uFactionAccent;

out vec4 outColor;

vec3 safeNormalize(vec3 v) {
  float len2 = dot(v, v);
  return len2 > 1e-8 ? v * inversesqrt(len2) : vec3(0.0, 1.0, 0.0);
}

void main() {
  float fMask = vFlags.z;
  vec3 baseColor = vColor;
  if (fMask > 0.01) {
    if (fMask <= 1.05) {
      baseColor = mix(vColor, uFactionPrimary, clamp(fMask, 0.0, 1.0));
    } else if (fMask <= 2.2) {
      baseColor = mix(uFactionPrimary, uFactionSecondary, clamp(fMask - 1.0, 0.0, 1.0));
    } else {
      baseColor = uFactionAccent;
    }
  }

  vec3 N = safeNormalize(vWorldNormal);
  vec3 V = safeNormalize(uCamPos - vWorldPos);
  vec3 L = safeNormalize(vec3(0.58, 0.76, 0.42));
  vec3 L2 = safeNormalize(vec3(-0.62, 0.25, -0.55));
  float ndl = dot(N, L);
  float band = ndl > 0.42 ? 1.12 : (ndl > 0.02 ? 0.86 : 0.56);
  float fill = max(dot(N, L2), 0.0) * 0.22;
  float fresnel = pow(max(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 1e-5), 2.4);
  vec3 rimCol = mix(uFactionSecondary, vec3(0.72, 0.92, 1.0), 0.35);

  vec3 col = baseColor * (band + fill) + rimCol * fresnel * 0.28;

  // Crisp comic silhouette ink edge on grazing non-emissive silhouettes
  if (vFlags.x < 0.15) {
    float inkEdge = smoothstep(0.32, 0.10, abs(dot(N, V)));
    col = mix(col, vec3(0.05, 0.06, 0.09), inkEdge * 0.72);
  } else {
    float em = clamp(vFlags.x, 0.5, 1.8);
    col = mix(col, baseColor * (1.28 + em * 0.32), 0.86);
  }

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export const iconBakerMethods = {
  /**
   * Live 3D Cel-Shaded Isometric Icon Baker (cached per faction).
   * Renders all 17 buildings + 13 units from the faction's unique 3D models into
   * crisp 96x96 studio thumbnails with auto-framed AABB camera, cel lighting,
   * emissive neon pop, comic edge ink, and dark cyberpunk radial vignette backdrop.
   */
  bakeFactionIcons(this: RendererContext, faction = 'ironbloom'): Record<string, string> {
    const fac = faction || 'ironbloom';
    if (this._iconCache[fac]) {
      return this._iconCache[fac];
    }
    const gl = this.gl;
    if (!gl || !this.modelLibrary || typeof document === 'undefined') {
      return {};
    }

    const ICON_SIZE = 96;
    if (!this._iconProgram) {
      this._iconProgram =
        this.programs?.iconStudio || (acquireProgram(gl, ICON_STUDIO_VS, ICON_STUDIO_FS) as ProgramLike);
    }
    if (!this._iconFbo) {
      this._iconColorTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this._iconColorTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ICON_SIZE, ICON_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      this._iconDepthRb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, this._iconDepthRb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, ICON_SIZE, ICON_SIZE);

      this._iconFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this._iconFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this._iconColorTex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this._iconDepthRb);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    if (!this._iconCanvas) {
      this._iconCanvas = document.createElement('canvas');
      this._iconCanvas.width = ICON_SIZE;
      this._iconCanvas.height = ICON_SIZE;
      this._iconPixels = new Uint8Array(ICON_SIZE * ICON_SIZE * 4);
    }

    const ctx2d = this._iconCanvas.getContext('2d');
    if (!ctx2d || !this._iconPixels) return {};

    const tmpImg = ctx2d.createImageData(ICON_SIZE, ICON_SIZE);
    const tmpCanvas = document.createElement('canvas');
    tmpCanvas.width = ICON_SIZE;
    tmpCanvas.height = ICON_SIZE;
    const tmpCtx = tmpCanvas.getContext('2d');
    if (!tmpCtx) return {};

    // Save full GL state before mutating any bindings or flags
    const prevProgram = gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram | null;
    const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const prevViewport = gl.getParameter(gl.VIEWPORT) as Int32Array | number[] | null;
    const prevClear = gl.getParameter(gl.COLOR_CLEAR_VALUE) as Float32Array | number[] | null;
    const prevBlend = gl.isEnabled(gl.BLEND);
    const prevDepth = gl.isEnabled(gl.DEPTH_TEST);
    const prevDepthMask = gl.getParameter(gl.DEPTH_WRITEMASK) as boolean | null;
    const prevCull = gl.isEnabled(gl.CULL_FACE);
    const prevCullMode = gl.getParameter(gl.CULL_FACE_MODE) as number | null;

    const facColors = getFactionColors(fac);
    const facPalHex = (PALETTE.factions as Record<string, { primaryHex?: string }>)[fac] || PALETTE.factions.ironbloom;
    const prog = this._iconProgram;
    const u = prog._uniforms;

    const view = Mat4.create();
    const proj = Mat4.create();
    const viewProj = Mat4.create();
    const eye = new Float32Array(3);
    const target = new Float32Array(3);
    const up = new Float32Array([0, 1, 0]);
    const baseIdentity = Mat4.create();
    const partWorld = Mat4.create();
    const fovRad = (30 * Math.PI) / 180;
    const tanHalfFov = Math.tan(fovRad * 0.5);
    Mat4.perspective(proj, fovRad, 1.0, 0.2, 120.0);

    const iconCanvas = this._iconCanvas;
    const iconPixels = this._iconPixels;

    const renderSingleIcon = (id: string, isBuilding: boolean): string | null => {
      const model = isBuilding ? this._getBuildingModel(id, fac) : this._getUnitModel(id, fac);
      if (!model || !Array.isArray(model.parts) || model.parts.length === 0) return null;

      let b: MeshBounds | null | undefined = model.bounds;
      if (!b) {
        if (isBuilding) {
          const def = BUILDINGS[id] || { w: 2, h: 2 };
          const hw = def.w * TILE_SIZE * 0.5;
          const hd = def.h * TILE_SIZE * 0.5;
          const r = Math.max(hw, hd);
          b = { minX: -hw, maxX: hw, minY: 0, maxY: Math.max(2.4, r * 1.15), minZ: -hd, maxZ: hd };
        } else {
          const r = (UNITS[id]?.radius || 0.7) * 1.5;
          b = { minX: -r, maxX: r, minY: 0, maxY: Math.max(1.2, r * 1.6), minZ: -r, maxZ: r };
        }
      }

      const cx = (b.minX + b.maxX) * 0.5;
      const cy = (b.minY + b.maxY) * 0.5;
      const cz = (b.minZ + b.maxZ) * 0.5;
      const dx = Math.max(0.4, b.maxX - b.minX);
      const dy = Math.max(0.4, b.maxY - b.minY);
      const dz = Math.max(0.4, b.maxZ - b.minZ);
      const radius = Math.max(0.55, Math.hypot(dx, dy, dz) * 0.5);
      const dist = (radius / tanHalfFov) * (isBuilding ? 1.16 : 1.1);

      const azim = isBuilding ? 0.68 : 0.76;
      const elev = isBuilding ? 0.5 : 0.42;
      target[0] = cx;
      target[1] = cy;
      target[2] = cz;
      eye[0] = cx + Math.sin(azim) * Math.cos(elev) * dist;
      eye[1] = cy + Math.sin(elev) * dist;
      eye[2] = cz + Math.cos(azim) * Math.cos(elev) * dist;

      Mat4.lookAt(view, eye, target, up);
      Mat4.multiply(viewProj, proj, view);
      gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
      gl.uniform3fv(u.uCamPos, eye);

      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      Mat4.identity(baseIdentity);

      const dummyEntity: RenderEntityData = {
        id: 1,
        type: id,
        faction: fac,
        yaw: 0,
        turretYaw: isBuilding ? 0.25 : 0.18,
        cargo: 20,
        cargoCapacity: 35,
        built: true,
        buildProgress: 1.0,
        wallMask: id === 'wall' || id === 'wallturret' || id === 'wallgate' ? 2 | 8 : 0,
        wallTier: 1,
      };
      const parts = model.parts;
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        if (this._shouldSkipPart(part, dummyEntity, isBuilding)) continue;
        this._computePartMatrix(partWorld, baseIdentity, part, dummyEntity, isBuilding, 0.35, null, parts);
        gl.uniformMatrix4fv(u.uModel, false, partWorld);
        gl.uniformMatrix3fv(u.uNormalMat, false, this._computeNormalMat3(partWorld));
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_INT, 0);
      }

      gl.readPixels(0, 0, ICON_SIZE, ICON_SIZE, gl.RGBA, gl.UNSIGNED_BYTE, iconPixels);

      // Flip Y into tmpImg
      const dst = tmpImg.data;
      const src = iconPixels;
      const rowBytes = ICON_SIZE * 4;
      for (let y = 0; y < ICON_SIZE; y++) {
        const srcOff = (ICON_SIZE - 1 - y) * rowBytes;
        dst.set(src.subarray(srcOff, srcOff + rowBytes), y * rowBytes);
      }
      tmpCtx.putImageData(tmpImg, 0, 0);

      // Paint subtle dark cyberpunk radial vignette backdrop + faction rim glow, then composite 3D render
      const grad = ctx2d.createRadialGradient(
        ICON_SIZE * 0.5,
        ICON_SIZE * 0.56,
        6,
        ICON_SIZE * 0.5,
        ICON_SIZE * 0.5,
        ICON_SIZE * 0.64
      );
      grad.addColorStop(0, `${facPalHex.primaryHex || '#e25236'}36`);
      grad.addColorStop(0.52, '#141b26');
      grad.addColorStop(1, '#090d14');
      ctx2d.clearRect(0, 0, ICON_SIZE, ICON_SIZE);
      ctx2d.fillStyle = grad;
      ctx2d.fillRect(0, 0, ICON_SIZE, ICON_SIZE);

      // Subtle tactical grid crosshairs behind silhouette
      ctx2d.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx2d.lineWidth = 1;
      ctx2d.beginPath();
      ctx2d.moveTo(0, ICON_SIZE * 0.5);
      ctx2d.lineTo(ICON_SIZE, ICON_SIZE * 0.5);
      ctx2d.moveTo(ICON_SIZE * 0.5, 0);
      ctx2d.lineTo(ICON_SIZE * 0.5, ICON_SIZE);
      ctx2d.stroke();

      ctx2d.drawImage(tmpCanvas, 0, 0);
      return iconCanvas.toDataURL('image/png');
    };

    const result: Record<string, string> = {};
    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this._iconFbo);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      gl.viewport(0, 0, ICON_SIZE, ICON_SIZE);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.clearColor(0, 0, 0, 0);
      gl.useProgram(prog);
      gl.uniform3fv(u.uFactionPrimary, facColors.primary);
      gl.uniform3fv(u.uFactionSecondary, facColors.secondary);
      gl.uniform3fv(u.uFactionAccent, facColors.accent);

      for (const id of Object.keys(BUILDINGS)) {
        const url = renderSingleIcon(id, true);
        if (url) result[id] = url;
      }
      for (const id of Object.keys(UNITS)) {
        const url = renderSingleIcon(id, false);
        if (url) result[id] = url;
      }
    } finally {
      // Restore full GL state even if rendering fails partway through
      gl.bindVertexArray(null);
      gl.useProgram(prevProgram ?? null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
      if (prevViewport) gl.viewport(prevViewport[0], prevViewport[1], prevViewport[2], prevViewport[3]);
      if (prevClear) gl.clearColor(prevClear[0], prevClear[1], prevClear[2], prevClear[3]);
      if (typeof prevDepthMask === 'boolean') gl.depthMask(prevDepthMask);
      if (typeof prevCullMode === 'number') gl.cullFace(prevCullMode);
      if (prevBlend) gl.enable(gl.BLEND);
      else gl.disable(gl.BLEND);
      if (prevDepth) gl.enable(gl.DEPTH_TEST);
      else gl.disable(gl.DEPTH_TEST);
      if (prevCull) gl.enable(gl.CULL_FACE);
      else gl.disable(gl.CULL_FACE);
    }

    this._iconCache[fac] = result;
    return result;
  },
};
