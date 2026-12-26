import { Mat4, Vec3 } from '../engine/math.js';
import { acquireProgram, createTexture2D, VERTEX_STRIDE_FLOATS } from '../engine/gl.js';
import { fillMesh, meshData } from '../engine/meshStore.js';
import type { ComicRenderer } from '../engine/renderer.js';
import { poseUnitIconPart } from '../engine/render/iconBaker.js';
import { frameViews } from '../engine/render/propCulling.js';
import {
  getFactionColors,
  SHADOW_RES,
  type ModelEntryLike,
  type RenderableItem,
} from '../engine/render/programsAndBuffers.js';
import quad from '../engine/shaders/fullscreen.vert?raw';

// The background fills the empty pixels of the normal game G-buffer. Its
// analytic floor receives the same shadow map as the model.
const backdrop = `#version 300 es
precision highp float;
in vec2 vUv;
uniform mat4 invVP, lightVP;
uniform vec3 eye;
uniform highp sampler2DShadow depthMap;
uniform float floorY;
uniform vec3 paper;
uniform bool matte;
layout(location=0) out vec4 normal;
layout(location=1) out vec4 color;
layout(location=2) out vec4 glow;
void main(){
  vec2 p = vUv - 0.5;
  vec3 bg = matte ? paper : paper*(1.27 - 1.4*dot(p,p)) + vec3(.03,.055,.07)*vUv.y;
  vec4 farP=invVP*vec4(2.*p,0.,1.);
  vec3 ray=farP.xyz/farP.w-eye;
  float t=(floorY-eye.y)/min(ray.y,-.000001);
  vec3 hit=eye+t*ray;
  float r=length(hit.xz);
  float grid=abs(fract(hit.x*.5)-.5)+abs(fract(hit.z*.5)-.5);
  float stripe=1.-smoothstep(.012,.024,abs(r-5.));
  vec4 proj=lightVP*vec4(hit,1.);
  vec3 uv=proj.xyz/proj.w*.5+.5;
  float shade=0.;
  for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)
    shade+=(1.-texture(depthMap,vec3(uv.xy+vec2(i,j)/1152.,uv.z-.0003)))/9.;
  if(t>0. && ray.y<0. && r<13.){
    vec3 ground=bg*.91+vec3(.02,.06,.07)*stripe+vec3(.06)*smoothstep(.93,.99,grid);
    ground*=1.-.4*exp(-r*r*.17)-.46*shade;
    bg=matte ? paper*(1.-.48*shade) : mix(bg,ground,1.-smoothstep(5.,12.,r));
  }
  color=vec4(bg,1.);
  normal=vec4(.5,.5,.4,0.);
  glow=vec4(0.);
}`;

export interface StudioFrame {
  list: RenderableItem[];
  crystal: number;
  distance: number;
  floorY: number;
  fineDetail?: boolean;
}
export interface StudioView {
  target?: [number, number, number];
  matte?: boolean;
  yaw: number;
  pitch: number;
  zoom: number;
  panX: number;
  panY: number;
  paper: Float32Array;
  light: number;
  ink: boolean;
}

export function prepareModel(
  renderer: ComicRenderer,
  model: ModelEntryLike,
  type: string,
  faction: string,
  category: string
) {
  if (!Array.isArray(model.parts)) throw new Error('Missing model parts for ' + type);
  const isBuilding = category === 'buildings';
  const character = category === 'characters';
  const crystal = category === 'resources' ? ['viridian', 'voltaic', 'starfire'].indexOf(type) : -1;
  const entity = {
    type,
    faction,
    wallMask: 10,
    wallTier: 1,
    yardTier: 1,
    wonderStage: 1,
    built: true,
    buildProgress: 1,
  };
  const root = Mat4.create();
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  let triangles = 0;
  const parts = model.parts;
  const poses = parts.map((part) => {
    if (renderer._shouldSkipPart(part, entity, isBuilding, null, false)) return null;
    const m = Mat4.create();
    if (isBuilding) renderer._computePartMatrix(m, root, part, entity, true, 0.35, null, parts, null, null, false);
    else poseUnitIconPart(m, part, parts);
    const verts = meshData(part).vertices;
    if (!verts) return null;
    triangles += part.indexCount / 3;
    for (let i = 0; i < verts.length; i += VERTEX_STRIDE_FLOATS) {
      for (let a = 0; a < 3; a++) {
        const v = m[a] * verts[i] + m[a + 4] * verts[i + 1] + m[a + 8] * verts[i + 2] + m[a + 12];
        lo[a] = Math.min(lo[a], v);
        hi[a] = Math.max(hi[a], v);
      }
    }
    return m;
  });
  if (!triangles) throw new Error('Empty model ' + type);
  const scale = 8 / Math.max(...hi.map((x, i) => x - lo[i]));
  for (const pose of poses) {
    if (!pose) continue;
    for (let a = 0; a < 3; a++) {
      pose[a + 12] -= (lo[a] + hi[a]) / 2;
      for (let i = 0; i < 16; i += 4) pose[a + i] *= scale;
    }
  }
  const item: RenderableItem = {
    entity,
    model: { parts },
    isBuilding,
    inCamera: true,
    inShadow: true,
    wx: 0,
    wy: 0,
    wz: 0,
    yaw: 0,
    sx: 1,
    sy: 1,
    sz: 1,
    // The softer continuous-surface thresholds avoid inking every facial contour.
    objectId: character ? 0 : 0.35,
    factionColors: getFactionColors(faction),
    emissiveBoost: 0.74,
    buildProgress: 1,
    hitFlash: 0,
    liveTelemetryAllowed: false,
    _partMats: poses,
    _matsReady: true,
  };
  // A bounding sphere fits at every azimuth, including diagonal views of square buildings.
  let radius2 = 0;
  poses.forEach((m, p) => {
    const verts = meshData(parts[p]).vertices;
    if (!m || !verts) return;
    for (let i = 0; i < verts.length; i += VERTEX_STRIDE_FLOATS) {
      let r2 = 0;
      for (let a = 0; a < 3; a++)
        r2 += (m[a] * verts[i] + m[a + 4] * verts[i + 1] + m[a + 8] * verts[i + 2] + m[a + 12]) ** 2;
      radius2 = Math.max(radius2, r2);
    }
  });
  return {
    list: [item],
    fineDetail: character && triangles > 100_000,
    crystal,
    distance: Math.sqrt(radius2) * 5.1,
    triangles,
    floorY: (lo[1] - hi[1]) * scale * 0.5,
    parts: poses.filter(Boolean).length,
  };
}

// Use the live renderer's mesh, lighting, shadow, bloom and ink passes in isolation.
// No temporary world, selection state or simulation entities are created.
export function createModelStudio(r: ComicRenderer) {
  const gl = r.gl;
  let bg = acquireProgram(gl, quad, backdrop);
  // The map's world-space hatch strokes span entire limbs in close-ups.
  // White is the neutral mask, preserving cel bands, shadows and contour ink.
  const neutralHatch = () =>
    createTexture2D(gl, 1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array.of(255, 255, 255, 255));
  const camera = {
    hatchTexture: neutralHatch(),
    view: Mat4.create(),
    proj: Mat4.create(),
    viewProj: Mat4.create(),
    invViewProj: Mat4.create(),
    eye: new Float32Array(3),
  };
  const up = [0, 1, 0] as const;
  const light = Mat4.create(),
    ortho = Mat4.ortho(Mat4.create(), -10, 10, -10, 10, 0.1, 40);
  const clear = new Float32Array([1]);
  return function draw(model: StudioFrame, v: StudioView) {
    const gb = r.gbuffer;
    if (!gb || !r._shadersReady || r._contextLost) return;
    if (!gl.isProgram(bg)) {
      bg = acquireProgram(gl, quad, backdrop);
      camera.hatchTexture = neutralHatch();
    }
    const { sin, cos } = Math;
    const aspect = r.width / r.height;
    const d = model.distance / Math.min(aspect, 1) / v.zoom;
    const center: [number, number, number] = v.target ?? [cos(v.yaw) * v.panX, v.panY, -sin(v.yaw) * v.panX];
    camera.eye.set([
      center[0] + d * sin(v.yaw) * cos(v.pitch),
      center[1] + d * sin(v.pitch),
      center[2] + d * cos(v.yaw) * cos(v.pitch),
    ]);
    Mat4.lookAt(camera.view, camera.eye, center, up);
    Mat4.perspective(camera.proj, 0.45, aspect, 0.06, 250);
    Mat4.multiply(camera.viewProj, camera.proj, camera.view);
    Mat4.invert(camera.invViewProj, camera.viewProj);

    const { rayTracing, outlines } = r.graphics;
    r.graphics.rayTracing = false;
    r.graphics.outlines = v.ink;
    r._frameRenderSeq++;
    frameViews.delete(r);
    r._updateEnvironmentLighting(null);
    Vec3.normalize(r.sunDir, [sin(v.light), 0.88, cos(v.light)]);
    r.sunColor.set(model.fineDetail ? [0.81, 0.76, 0.71] : [0.86, 0.81, 0.8]);
    r.skyAmbient.set([0.41, 0.41, 0.49]);
    r.shadowTint.set(model.fineDetail ? [0.37, 0.27, 0.25] : [0.29, 0.25, 0.36]);
    r._pointLightCount = model.fineDetail ? 0 : 2;
    r._pointLightPosRad.set([5, 3, -3, 11, -5, 0, -4, 11]);
    r._pointLightColor.set([0.04, 0.79, 1, 3.3, 1, 0.11, 0.21, 2.9]);
    Mat4.lookAt(
      light,
      r.sunDir.map((n) => n * 20),
      [0, 0, 0],
      up
    );
    Mat4.multiply(r._lightViewProj, ortho, light);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.bindFramebuffer(gl.FRAMEBUFFER, r.shadowFbo);
    gl.viewport(0, 0, SHADOW_RES, SHADOW_RES);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    r._drawEntitiesShadowInstanced(model.list, null, 0);

    gl.bindFramebuffer(gl.FRAMEBUFFER, gb.fbo);
    gl.viewport(0, 0, gb.width, gb.height);
    gl.clearBufferfv(gl.DEPTH, 0, clear);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(bg);
    const uniform = (key: string) => gl.getUniformLocation(bg, key);
    gl.uniformMatrix4fv(uniform('invVP'), false, camera.invViewProj);
    gl.uniformMatrix4fv(uniform('lightVP'), false, r._lightViewProj);
    gl.uniform3fv(uniform('eye'), camera.eye);
    gl.uniform3fv(uniform('paper'), v.paper);
    gl.uniform1i(uniform('matte'), v.matte ? 1 : 0);
    gl.uniform1f(uniform('floorY'), model.floorY);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, r.shadowDepthTex);
    gl.uniform1i(uniform('depthMap'), 0);
    gl.bindVertexArray(r.quad.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.enable(gl.DEPTH_TEST);
    r._commonTexturesBoundSeq = 0;
    const crystalProgram = r.programs.crystalInstanced;
    if (model.crystal >= 0 && crystalProgram) {
      // Instance attributes are constant for this single sample. Leave the
      // live map's packed crystal buffers and instance lists untouched.
      gl.useProgram(crystalProgram);
      r._bindCommonLightingUniforms(crystalProgram, camera, 0);
      const sample = model.list[0];
      const matrix = sample._partMats![0]!;
      const part = sample.model.parts[0];
      fillMesh(gl, part.vbo);
      gl.bindVertexArray(part.vao);
      gl.vertexAttrib4f(5, matrix[12], matrix[13], matrix[14], matrix[0]);
      gl.vertexAttrib4f(6, 0, 0.28, model.crystal, sample.objectId);
      gl.drawElements(gl.TRIANGLES, part.indexCount, part.indexType || gl.UNSIGNED_INT, 0);
    } else r._drawEntitiesGBuffer(model.list, null, camera, 0);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (r.graphics.bloom) {
      if (!r.bloom) r._ensureBloomTargets();
      r._drawBloomPass();
    }
    // At full length the ink kernels can span several eyelid or nostril
    // contours. Fade their weight until the camera resolves those features.
    const weight = model.fineDetail ? Math.min(0.83, 0.44 + 0.093 * v.zoom) : 1;
    r._drawCompositePass(camera, 0, weight);
    r.graphics.rayTracing = rayTracing;
    r.graphics.outlines = outlines;
    r._shadowDirty = true;
  };
}
