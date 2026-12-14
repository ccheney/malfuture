/**
 * Live 3D Cel-Shaded Isometric Icon Baker (cached per faction).
 */

import { TILE_SIZE, Mat4 } from '../math.js';
import unitFinish from '../shaders/unitFinish.glsl?raw';
import { PALETTE } from '../../assets/palette.js';
import { BUILDINGS, UNITS } from '../../game/config.js';
import { acquireProgram, VERTEX_STRIDE_FLOATS } from '../gl.js';
import {
  getFactionColors,
  type MeshBounds,
  type ModelPartLike,
  type ProgramLike,
  type RenderEntityData,
  type RendererContext,
} from './programsAndBuffers.js';

const SHARED_FACTION_ICON_CACHE = new WeakMap<object, Record<string, Record<string, string>>>();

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
  // MeshBuilder packs the blink mode into the tens digit. Static previews
  // use the authored brightness before interpolation.
  if (aFlags.x >= 10.0) vFlags.x = mod(aFlags.x, 10.0);
  gl_Position = uViewProj * wp;
}
`;

export const ICON_STUDIO_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vColor;
in vec3 vFlags;

uniform vec3 uCameraPos;
uniform vec3 uFactionPrimary;
uniform vec3 uFactionSecondary;
uniform vec3 uFactionAccent;

out vec4 outColor;

vec3 safeNormalize(vec3 v) {
  float len2 = dot(v, v);
  return len2 > 1e-8 ? v * inversesqrt(len2) : vec3(0.0, 1.0, 0.0);
}

// The studio always renders in daylight.
const float uWeatherNight = 0.0;
${unitFinish}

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
  vec3 V = safeNormalize(uCameraPos - vWorldPos);
  // Separate the top, front and side faces even on pale armor at HUD scale.
  float ndl = dot(N, normalize(vec3(-0.38, 0.85, 0.38)));
  float light = ndl > 0.62 ? 1.0 : (ndl > 0.02 ? 0.82 : 0.58);
  float fresnel = pow(max(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 1e-5), 2.4);
  vec3 rimCol = mix(uFactionSecondary, vec3(0.72, 0.92, 1.0), 0.35);

  vec3 col = baseColor * light + rimCol * fresnel * 0.28;

  // Crisp comic silhouette ink edge on grazing non-emissive silhouettes
  if (vFlags.x < 0.15) {
    // Glass and folded steel reflect the studio sky in unit space.
    if (fMask < -0.5) col = mobileFinish(col, baseColor, N, vWorldPos, vWorldPos, fMask, 1.0);
    float inkEdge = 1.0 - smoothstep(0.10, 0.32, abs(dot(N, V)));
    col = mix(col, vec3(0.05, 0.06, 0.09), inkEdge * 0.72);
  } else {
    float em = clamp(vFlags.x, 0.5, 1.8);
    // Keep the forms of large glowing tanks and crystal faces legible.
    col = mix(col, baseColor * (1.1 + em * 0.2), 0.62);
  }

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

/**
 * Fit the visible resting pose once per atlas. Model bounds also include hidden
 * cargo, upgrade tiers and scaffolds, and overestimate round footprints.
 * Keep the original camera as a fallback for GPU-only meshes.
 */
function fitIcon(
  viewProj: Float32Array,
  visible: readonly ModelPartLike[],
  poses: readonly Float32Array[],
  clip: Float32Array
): void {
  let left = Infinity,
    right = -Infinity,
    bottom = Infinity,
    top = -Infinity;
  for (let p = 0; p < visible.length; p++) {
    const vertices = visible[p].vertices ?? visible[p].mesh?.vertices;
    if (!vertices?.length) return;
    Mat4.multiply(clip, viewProj, poses[p]);
    for (let i = 0; i < vertices.length; i += VERTEX_STRIDE_FLOATS) {
      const x = vertices[i];
      const y = vertices[i + 1];
      const z = vertices[i + 2];
      const w = clip[3] * x + clip[7] * y + clip[11] * z + clip[15];
      if (w <= 0) return;
      const u = (clip[0] * x + clip[4] * y + clip[8] * z + clip[12]) / w;
      const v = (clip[1] * x + clip[5] * y + clip[9] * z + clip[13]) / w;
      left = Math.min(left, u);
      right = Math.max(right, u);
      bottom = Math.min(bottom, v);
      top = Math.max(top, v);
    }
  }

  // Recenter and zoom in clip space. Preserve aspect and depth, leaving
  // roughly four pixels of margin on each side of the 96px tile.
  const size = Math.max(right - left, top - bottom);
  if (!(size > 0)) return;
  const scale = (2 * 0.91) / size;
  const cx = (left + right) * 0.5;
  const cy = (bottom + top) * 0.5;
  for (let i = 0; i < 16; i += 4) {
    viewProj[i] = (viewProj[i] - cx * viewProj[i + 3]) * scale;
    viewProj[i + 1] = (viewProj[i + 1] - cy * viewProj[i + 3]) * scale;
  }
}

export { fitIcon as fitBuildingIcon };

// A unit's rest pose is its chain of parent-local pivots. Sampling idle motion
// would displace parts and could pick up a live unit's cached movement.
export function poseUnitIconPart(out: Float32Array, part: ModelPartLike, parts: readonly ModelPartLike[]): void {
  Mat4.identity(out);
  let joint: ModelPartLike | null | undefined = part;
  for (let i = 0; joint && i < parts.length; i++) {
    if (joint.pivot) {
      out[12] += joint.pivot[0];
      out[13] += joint.pivot[1];
      out[14] += joint.pivot[2];
    }
    const parent: ModelPartLike['parent'] = joint.parent;
    if (!parent) break;
    joint = joint._parentPart === undefined ? parts.find((p) => p.role === parent) : joint._parentPart;
  }
}

export interface IconEntry {
  id: string;
  isBuilding: boolean;
  model: { parts: ModelPartLike[]; bounds?: MeshBounds | null };
}

export const iconBakerMethods = {
  /**
   * Live 3D Cel-Shaded Isometric Icon Baker (cached per modelLibrary & faction).
   * Renders the faction's buildings and units into a single atlas of 96x96 tiles
   * with one synchronous readPixels stall, then adds each icon's backdrop.
   */
  bakeFactionIcons(this: RendererContext, faction = 'ironbloom'): Record<string, string> {
    const fac = faction || 'ironbloom';
    if (this._iconCache[fac]) {
      return this._iconCache[fac];
    }
    const modelLib = this.modelLibrary;
    if (modelLib && typeof modelLib === 'object') {
      const shared = SHARED_FACTION_ICON_CACHE.get(modelLib);
      if (shared?.[fac]) {
        this._iconCache[fac] = shared[fac];
        return shared[fac];
      }
    }
    const gl = this.gl;
    if (!gl || !modelLib || typeof document === 'undefined') {
      return {};
    }

    const entries: IconEntry[] = [];
    for (const id of Object.keys(BUILDINGS)) {
      const model = this._getBuildingModel(id, fac);
      if (model && Array.isArray(model.parts) && model.parts.length > 0) {
        entries.push({ id, isBuilding: true, model: { parts: model.parts, bounds: model.bounds } });
      }
    }
    for (const id of Object.keys(UNITS)) {
      const model = this._getUnitModel(id, fac);
      if (model && Array.isArray(model.parts) && model.parts.length > 0) {
        entries.push({ id, isBuilding: false, model: { parts: model.parts, bounds: model.bounds } });
      }
    }
    if (entries.length === 0) {
      this._iconCache[fac] = {};
      return {};
    }

    const result = iconBakerMethods.bakeModelIcons.call(this, fac, entries);
    this._iconCache[fac] = result;
    if (modelLib && typeof modelLib === 'object') {
      let shared = SHARED_FACTION_ICON_CACHE.get(modelLib);
      if (!shared) {
        shared = Object.create(null) as Record<string, Record<string, string>>;
        SHARED_FACTION_ICON_CACHE.set(modelLib, shared);
      }
      shared[fac] = result;
    }
    return result;
  },

  bakeModelIcons(this: RendererContext, fac: string, entries: IconEntry[]): Record<string, string> {
    const gl = this.gl;
    const ICON_SIZE = 96;
    const ATLAS_COLS = 6;
    const ATLAS_ROWS = Math.max(5, Math.ceil(entries.length / ATLAS_COLS));
    const ATLAS_W = ATLAS_COLS * ICON_SIZE;
    const ATLAS_H = ATLAS_ROWS * ICON_SIZE;
    const neededBytes = ATLAS_W * ATLAS_H * 4;

    if (!this._iconProgram) {
      this._iconProgram =
        this.programs?.iconStudio || (acquireProgram(gl, ICON_STUDIO_VS, ICON_STUDIO_FS) as ProgramLike);
    }
    const needAtlasAlloc = !this._iconFbo || !this._iconPixels || this._iconPixels.length !== neededBytes;
    if (needAtlasAlloc) {
      if (!this._iconColorTex) this._iconColorTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this._iconColorTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ATLAS_W, ATLAS_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      if (!this._iconDepthRb) this._iconDepthRb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, this._iconDepthRb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, ATLAS_W, ATLAS_H);

      if (!this._iconFbo) {
        this._iconFbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, this._iconFbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this._iconColorTex, 0);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this._iconDepthRb);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      this._iconPixels = new Uint8Array(neededBytes);
    }
    if (!this._iconCanvas) {
      this._iconCanvas = document.createElement('canvas');
      this._iconCanvas.width = ICON_SIZE;
      this._iconCanvas.height = ICON_SIZE;
    }

    const ctx2d = this._iconCanvas.getContext('2d');
    if (!ctx2d || !this._iconPixels) return {};

    const tmpImg = ctx2d.createImageData(ICON_SIZE, ICON_SIZE);
    const tmpCanvas = document.createElement('canvas');
    tmpCanvas.width = ICON_SIZE;
    tmpCanvas.height = ICON_SIZE;
    const tmpCtx = tmpCanvas.getContext('2d');
    const backdropCanvas = document.createElement('canvas');
    backdropCanvas.width = ICON_SIZE;
    backdropCanvas.height = ICON_SIZE;
    const backdropCtx = backdropCanvas.getContext('2d');
    if (!tmpCtx || !backdropCtx) return {};

    // Save full GL state before mutating any bindings or flags
    const prevProgram = gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram | null;
    const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const prevViewport = gl.getParameter(gl.VIEWPORT) as Int32Array | number[] | null;
    const prevScissor = gl.isEnabled?.(gl.SCISSOR_TEST) ?? false;
    const prevScissorBox = gl.getParameter?.(gl.SCISSOR_BOX) as Int32Array | number[] | null;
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
    const visible: ModelPartLike[] = [];
    const poses: Float32Array[] = [];
    const clip = Mat4.create();
    const fovRad = (30 * Math.PI) / 180;
    const tanHalfFov = Math.tan(fovRad * 0.5);
    Mat4.perspective(proj, fovRad, 1.0, 0.2, 120.0);

    const iconCanvas = this._iconCanvas;
    const iconPixels = this._iconPixels;
    const result: Record<string, string> = {};

    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this._iconFbo);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.clearColor(0, 0, 0, 0);
      if (gl.SCISSOR_TEST !== undefined) gl.disable(gl.SCISSOR_TEST);
      gl.viewport(0, 0, ATLAS_W, ATLAS_H);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (gl.SCISSOR_TEST !== undefined) gl.enable(gl.SCISSOR_TEST);
      gl.useProgram(prog);
      gl.uniform3fv(u.uFactionPrimary, facColors.primary);
      gl.uniform3fv(u.uFactionSecondary, facColors.secondary);
      gl.uniform3fv(u.uFactionAccent, facColors.accent);

      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const { id, isBuilding, model } = entry;
        if (!model) continue;
        const colIdx = i % ATLAS_COLS;
        const rowIdx = Math.floor(i / ATLAS_COLS);
        const vx = colIdx * ICON_SIZE;
        const vy = rowIdx * ICON_SIZE;
        gl.viewport(vx, vy, ICON_SIZE, ICON_SIZE);
        gl.scissor?.(vx, vy, ICON_SIZE, ICON_SIZE);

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

        // Show upright crews and walkers closer to eye level. The higher
        // angle on wide machines exposes their decks and open hoppers.
        const upright = !isBuilding && dy > Math.max(dx, dz);
        const azim = isBuilding ? 0.68 : upright ? 0.58 : 0.76;
        const elev = upright ? 0.32 : 0.5;
        target[0] = cx;
        target[1] = cy;
        target[2] = cz;
        eye[0] = cx + Math.sin(azim) * Math.cos(elev) * dist;
        eye[1] = cy + Math.sin(elev) * dist;
        eye[2] = cz + Math.cos(azim) * Math.cos(elev) * dist;

        Mat4.lookAt(view, eye, target, up);
        Mat4.multiply(viewProj, proj, view);
        const dummyEntity: RenderEntityData = isBuilding
          ? {
              id: 1,
              type: id,
              faction: fac,
              yaw: 0,
              turretYaw: 0.25,
              cargo: 20,
              cargoCapacity: 35,
              built: true,
              buildProgress: 1.0,
              wallMask: id === 'wall' || id === 'wallturret' || id === 'wallgate' ? 2 | 8 : 0,
              wallTier: 1,
              yardTier: 1,
              wonderStage: 1,
            }
          : { type: id, faction: fac, cargo: 0 };
        // Fit and draw from the same filtered parts and transforms. Reuse the
        // matrices across atlas tiles, with no live match data in the preview.
        visible.length = 0;
        const parts = model.parts;
        for (let p = 0; p < parts.length; p++) {
          const part = parts[p];
          if (this._shouldSkipPart(part, dummyEntity, isBuilding, null, false)) continue;
          const partWorld = (poses[visible.length] ??= Mat4.create());
          visible.push(part);
          if (!isBuilding) {
            poseUnitIconPart(partWorld, part, parts);
            continue;
          }
          this._computePartMatrix(
            partWorld,
            baseIdentity,
            part,
            dummyEntity,
            isBuilding,
            0.35,
            null,
            parts,
            null,
            null,
            false
          );
        }
        fitIcon(viewProj, visible, poses, clip);
        gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
        gl.uniform3fv(u.uCameraPos, eye);

        for (let p = 0; p < visible.length; p++) {
          const part = visible[p];
          const partWorld = poses[p];
          gl.uniformMatrix4fv(u.uModel, false, partWorld);
          gl.uniformMatrix3fv(u.uNormalMat, false, this._computeNormalMat3(partWorld));
          gl.bindVertexArray(part.vao);
          gl.drawElements(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_INT, 0);
        }
      }

      // One synchronous GPU->CPU readback for the entire faction atlas
      gl.readPixels(0, 0, ATLAS_W, ATLAS_H, gl.RGBA, gl.UNSIGNED_BYTE, iconPixels);
    } finally {
      // Restore full GL state even if rendering fails partway through
      gl.bindVertexArray(null);
      gl.useProgram(prevProgram ?? null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
      if (prevViewport) gl.viewport(prevViewport[0], prevViewport[1], prevViewport[2], prevViewport[3]);
      if (prevScissorBox && gl.scissor) {
        gl.scissor(prevScissorBox[0], prevScissorBox[1], prevScissorBox[2], prevScissorBox[3]);
      }
      if (gl.SCISSOR_TEST !== undefined) {
        if (prevScissor) gl.enable(gl.SCISSOR_TEST);
        else gl.disable(gl.SCISSOR_TEST);
      }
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

    // Pre-paint faction vignette + crosshair backdrop once, then slice each tile from the atlas
    const grad = backdropCtx.createRadialGradient(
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
    backdropCtx.clearRect(0, 0, ICON_SIZE, ICON_SIZE);
    backdropCtx.fillStyle = grad;
    backdropCtx.fillRect(0, 0, ICON_SIZE, ICON_SIZE);
    backdropCtx.strokeStyle = 'rgba(255,255,255,0.05)';
    backdropCtx.lineWidth = 1;
    backdropCtx.beginPath();
    backdropCtx.moveTo(0, ICON_SIZE * 0.5);
    backdropCtx.lineTo(ICON_SIZE, ICON_SIZE * 0.5);
    backdropCtx.moveTo(ICON_SIZE * 0.5, 0);
    backdropCtx.lineTo(ICON_SIZE * 0.5, ICON_SIZE);
    backdropCtx.stroke();

    const dst = tmpImg.data;
    const rowBytes = ICON_SIZE * 4;
    for (let i = 0; i < entries.length; i++) {
      const colIdx = i % ATLAS_COLS;
      const rowIdx = Math.floor(i / ATLAS_COLS);
      const vx = colIdx * ICON_SIZE;
      const vy = rowIdx * ICON_SIZE;
      for (let y = 0; y < ICON_SIZE; y++) {
        const srcOff = ((vy + ICON_SIZE - 1 - y) * ATLAS_W + vx) * 4;
        dst.set(iconPixels.subarray(srcOff, srcOff + rowBytes), y * rowBytes);
      }
      tmpCtx.putImageData(tmpImg, 0, 0);
      ctx2d.clearRect(0, 0, ICON_SIZE, ICON_SIZE);
      ctx2d.drawImage(backdropCanvas, 0, 0);
      ctx2d.drawImage(tmpCanvas, 0, 0);
      result[entries[i].id] = iconCanvas.toDataURL('image/png');
    }

    return result;
  },
};
