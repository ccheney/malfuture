/**
 * Shared sub-renderer infrastructure, instanced shadow/G-Buffer pass helpers,
 * dynamic FX overlay primitives, normal matrix computation, and pooled particle
 * management used by `ExpansionRenderer`, `Wave2Renderer`, and `src/engine/render/`.
 */
import { MAP_SIZE, Mat4, TILE_SIZE, clamp, lerp } from '../math.js';
import { PALETTE, getTeamColor } from '../../assets/palette.js';
import {
  VERTEX_STRIDE_FLOATS,
  acquireProgram,
  destroyMesh,
  releaseProgram,
  setStaticSampler,
  uploadMesh,
  type DynamicBufferState,
  type GpuMesh,
} from '../gl.js';
import {
  SHADOW_DEPTH_VS,
  SHADOW_DEPTH_FS,
  SHADOW_MATRIX_INSTANCED_VS,
  MESH_CEL_VS,
  MESH_CEL_FS,
  MESH_CEL_INSTANCED_VS,
  MESH_CEL_INSTANCED_FS,
} from '../shaders.js';
import {
  type BatchablePart,
  type SharedPartBatch,
  canUseHardwareInstancing,
  disposeSharedPartBatches,
  ensurePartGbufStorage,
  ensurePartShadowStorage,
  flushGbufPartBatches,
  flushShadowPartBatches,
  getOrCreateSharedPartBatch,
  packPartGbufInstance,
  packPartShadowInstance,
} from './partBatchPool.js';

export function numVal(v: unknown, fallback = 0): number {
  return typeof v === 'number' ? v : fallback;
}

export function optNum(v: unknown): number | undefined {
  return typeof v === 'number' ? v : undefined;
}

export function strVal(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

export type SubRgbColor = readonly [number, number, number] | number[] | Float32Array;

export type FxQuadEmitter<TColorArgs extends unknown[]> = (
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  x3: number,
  y3: number,
  z3: number,
  ...rest: [
    ...TColorArgs,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth?: number,
    paramY?: number,
    paramZ?: number,
  ]
) => void;

export type FxQuadRawFn = FxQuadEmitter<[r: number, g: number, b: number]>;

export type FxVertexArgs = [
  x: number,
  y: number,
  z: number,
  u: number,
  v: number,
  r: number,
  g: number,
  b: number,
  emissive: number,
  alpha: number,
  mode: number,
  skipDepth?: number,
  paramY?: number,
  paramZ?: number,
];

export type FxQuadFn = (
  p0: readonly [number, number, number] | number[],
  p1: readonly [number, number, number] | number[],
  p2: readonly [number, number, number] | number[],
  p3: readonly [number, number, number] | number[],
  col: SubRgbColor,
  emissive: number,
  alpha: number,
  mode: number,
  skipDepth?: number,
  paramY?: number,
  paramZ?: number
) => void;

export function isLiveEntity(e: { dead?: boolean; hp?: number } | null | undefined): boolean {
  return Boolean(e && !e.dead && (e.hp === undefined || e.hp > 0));
}

export type FxQuadColorRawFn = FxQuadEmitter<[col: SubRgbColor]>;

export interface SubRendererProgramSpec {
  key: string;
  vs: string;
  fs: string;
}

export interface SubRendererBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface SubRendererCameraLike {
  targetX?: number;
  targetZ?: number;
  height?: number;
  viewProj?: Float32Array;
  view?: Float32Array;
  eye?: Float32Array;
}

export interface SubRendererTeamColors {
  primary: SubRgbColor;
  secondary: SubRgbColor;
  accent: SubRgbColor;
}

export interface SubRendererStatsLike {
  drawCalls: number;
  triangles: number;
  fxVertices?: number;
}

export interface SubRendererModelPart extends Omit<BatchablePart, 'indexCount'> {
  indexCount?: number;
  vertices: Float32Array | ArrayLike<number> | null;
  role: string;
  pivot: readonly [number, number, number] | number[];
  parent: string | null;
  vertexCount?: number;
}

export interface SubRendererModel<P extends SubRendererModelPart = SubRendererModelPart> {
  parts: P[];
  [key: string]: unknown;
}

export interface SubRendererDrawItemBase<P extends SubRendererModelPart = SubRendererModelPart> {
  model: SubRendererModel<P>;
  modelKey: string;
  wx: number;
  wy: number;
  wz: number;
  rx: number;
  yaw: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
  team: number;
  factionColors: SubRendererTeamColors;
  emissiveBoost: number;
  hitFlash: number;
  buildProgress: number;
  castShadow: boolean;
  inCamera: boolean;
  inShadow: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  entity: any;
  objectId: number;
  tint?: SubRgbColor;
  vetRank?: number;
  stealthFade?: number;
}

export interface SubRendererParticleBase {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  endSize: number;
  life: number;
  maxLife: number;
  col: SubRgbColor;
  emissive: number;
  alpha: number;
  mode: number;
  gravity?: number;
  drag?: number;
}

export interface DynamicFxBufferState {
  verts: Float32Array;
  indices: Uint32Array;
  vertCount: number;
  indexCount: number;
}

export interface Mat4ScratchSet {
  modelMat: Float32Array;
  localPartMat: Float32Array;
  worldPartMat: Float32Array;
  tmpMatA: Float32Array;
  tmpMatB: Float32Array;
  tmpMatC: Float32Array;
  normalMat: Float32Array;
}

export const CORE_SUBRENDERER_PROGRAM_SPECS: readonly SubRendererProgramSpec[] = [
  { key: 'shadowDepth', vs: SHADOW_DEPTH_VS, fs: SHADOW_DEPTH_FS },
  { key: 'shadowMatrixInstanced', vs: SHADOW_MATRIX_INSTANCED_VS, fs: SHADOW_DEPTH_FS },
  { key: 'meshCel', vs: MESH_CEL_VS, fs: MESH_CEL_FS },
  { key: 'meshCelInstanced', vs: MESH_CEL_INSTANCED_VS, fs: MESH_CEL_INSTANCED_FS },
];

export function createMat4ScratchSet(): Mat4ScratchSet {
  return {
    modelMat: Mat4.create(),
    localPartMat: Mat4.create(),
    worldPartMat: Mat4.create(),
    tmpMatA: Mat4.create(),
    tmpMatB: Mat4.create(),
    tmpMatC: Mat4.create(),
    normalMat: new Float32Array(9),
  };
}

export function acquireSubRendererPrograms(
  gl: WebGL2RenderingContext | null,
  specs: readonly SubRendererProgramSpec[],
  precompiledPrograms: Record<string, WebGLProgram | undefined> | null | undefined,
  rendererPrograms: Record<string, WebGLProgram | undefined> | null | undefined,
  targetPrograms: Record<string, WebGLProgram>,
  ownedPrograms: WebGLProgram[]
): void {
  const rProgs = rendererPrograms || {};
  for (let i = 0; i < specs.length; i++) {
    const { key, vs, fs } = specs[i];
    if (precompiledPrograms?.[key]) {
      targetPrograms[key] = precompiledPrograms[key]!;
    } else if (rProgs[key]) {
      targetPrograms[key] = rProgs[key]!;
    } else if (gl) {
      const prog = acquireProgram(gl, vs, fs);
      targetPrograms[key] = prog;
      ownedPrograms.push(prog);
    }
  }
}

export function normalizeSubRendererModel<P extends SubRendererModelPart = SubRendererModelPart>(
  gl: WebGL2RenderingContext | null,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  item: any,
  ownedMeshes: GpuMesh[],
  roleOrder: Record<string, number>
): SubRendererModel<P> | null {
  if (!item) return null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const uploadPart = (role: string, part: any): P | null => {
    if (!part) return null;
    const rawMesh = part.mesh || part;
    let gpu = rawMesh;
    if (gl && !rawMesh.vao && rawMesh.vertices && rawMesh.indices) {
      gpu = uploadMesh(gl, rawMesh);
      ownedMeshes.push(gpu);
    }
    return {
      ...gpu,
      vertices: rawMesh.vertices || gpu.vertices || null,
      role: part.role || role,
      pivot: part.pivot || [0, 0, 0],
      parent: part.parent || null,
    } as P;
  };

  if (Array.isArray(item.parts)) {
    const parts = item.parts
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((p: any, idx: number) => uploadPart(p.role || `part${idx}`, p))
      .filter((p: P | null): p is P => Boolean(p));
    return { ...item, parts };
  }
  if (item.parts && typeof item.parts === 'object') {
    const entries = Object.entries(item.parts).sort((a, b) => (roleOrder[a[0]] ?? 99) - (roleOrder[b[0]] ?? 99));
    const parts = entries.map(([role, part]) => uploadPart(role, part)).filter((p): p is P => Boolean(p));
    return { ...item, parts };
  }
  if (item.vertices && item.indices) {
    const uploaded = uploadPart('body', item);
    return { ...item, parts: uploaded ? [uploaded] : [] };
  }
  return null;
}

export function stepXorshift32(rngHolder: { _rngState: number }): number {
  let x = rngHolder._rngState | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  rngHolder._rngState = x;
  return ((x >>> 0) & 0x7fffffff) / 0x80000000;
}

export function sampleTileGridValue(
  grid: ArrayLike<number> | null | undefined,
  mapSize: number | undefined,
  wx: number,
  wz: number,
  fallback = 0
): number {
  if (!grid) return fallback;
  const size = mapSize || MAP_SIZE;
  const tx = clamp(Math.floor(wx / TILE_SIZE), 0, size - 1);
  const tz = clamp(Math.floor(wz / TILE_SIZE), 0, size - 1);
  return grid[tz * size + tx] ?? fallback;
}

export function sampleSubRendererHeight(
  renderer: { sampleTerrainHeight?: (wx: number, wz: number) => number } | null | undefined,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sim: any,
  wx: number,
  wz: number,
  helperSampleHeight?: ((wx: number, wz: number) => number) | null
): number {
  if (typeof helperSampleHeight === 'function') {
    return helperSampleHeight(wx, wz);
  }
  if (renderer && typeof renderer.sampleTerrainHeight === 'function') {
    return renderer.sampleTerrainHeight(wx, wz);
  }
  if (sim?.map?.getHeightAtWorld) return sim.map.getHeightAtWorld(wx, wz);
  if (sim?.map?.getHeightAt) return sim.map.getHeightAt(wx, wz);
  return sampleTileGridValue(sim?.map?.heights, sim?.map?.size, wx, wz, 0) || 0;
}

export function isSubRendererExplored(
  renderer: { ignoreFog?: boolean } | null | undefined,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sim: any,
  wx: number,
  wz: number,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  helperIsExplored?: ((sim: any, wx: number, wz: number) => boolean) | null
): boolean {
  if (typeof helperIsExplored === 'function') return helperIsExplored(sim, wx, wz);
  if (renderer?.ignoreFog) return true;
  if (!sim?.fog) return true;
  const size = sim.map?.size || MAP_SIZE;
  const tx = clamp(Math.floor(wx / TILE_SIZE), 0, size - 1);
  const tz = clamp(Math.floor(wz / TILE_SIZE), 0, size - 1);
  if (typeof sim.fog.isExplored === 'function') return sim.fog.isExplored(tx, tz);
  if (typeof sim.fog.isWorldVisible === 'function') return sim.fog.isWorldVisible(wx, wz);
  return true;
}

export function resolveSubRendererTeamColors(
  renderer:
    | {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        _getEntityTeamColors?: (sim: any, entity: { team: number }) => SubRendererTeamColors;
      }
    | null
    | undefined,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sim: any,
  teamId: number | null | undefined,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  helperGetTeamColors?: ((sim: any, teamId: number) => SubRendererTeamColors) | null,
  rogueHostileRed = false
): SubRendererTeamColors {
  if (typeof helperGetTeamColors === 'function' && teamId !== undefined && teamId !== null) {
    return helperGetTeamColors(sim, teamId);
  }
  if (teamId === undefined || teamId === null || teamId < 0) {
    if (rogueHostileRed && teamId === -2) {
      return {
        primary: [0.88, 0.22, 0.24],
        secondary: PALETTE.fx.gold,
        accent: PALETTE.metal.deepSteel,
      };
    }
    return {
      primary: PALETTE.metal.gunmetal,
      secondary: PALETTE.fx.gold,
      accent: PALETTE.vitrix.voltaicMid,
    };
  }
  if (renderer && typeof renderer._getEntityTeamColors === 'function') {
    return renderer._getEntityTeamColors(sim, { team: teamId });
  }
  const tc = getTeamColor(teamId);
  return {
    primary: tc.primary,
    secondary: tc.secondary,
    accent: tc.accent,
  };
}

export function computeNormalMat3Into(m: Float32Array, out: Float32Array): Float32Array {
  const a00 = m[0],
    a01 = m[1],
    a02 = m[2];
  const a10 = m[4],
    a11 = m[5],
    a12 = m[6];
  const a20 = m[8],
    a21 = m[9],
    a22 = m[10];
  const b01 = a22 * a11 - a12 * a21;
  const b11 = -a22 * a10 + a12 * a20;
  const b21 = a21 * a10 - a11 * a20;
  let det = a00 * b01 + a01 * b11 + a02 * b21;
  if (!det) {
    out.set([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    return out;
  }
  det = 1.0 / det;
  out[0] = b01 * det;
  out[1] = (-a22 * a01 + a02 * a21) * det;
  out[2] = (a12 * a01 - a02 * a11) * det;
  out[3] = b11 * det;
  out[4] = (a22 * a00 - a02 * a20) * det;
  out[5] = (-a12 * a00 + a02 * a10) * det;
  out[6] = b21 * det;
  out[7] = (-a21 * a00 + a01 * a20) * det;
  out[8] = (a11 * a00 - a01 * a10) * det;
  return out;
}

export function bindFallbackLightingUniforms(
  gl: WebGL2RenderingContext,
  u: Record<string, WebGLUniformLocation | null | undefined>,
  viewProj: Float32Array | null | undefined,
  view: Float32Array | null | undefined,
  eye: Float32Array | null | undefined,
  inkColor: SubRgbColor,
  mapWorldSize: number,
  ignoreFog: number,
  time: number
): void {
  if (u.uViewProj && viewProj) gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
  if (u.uView && view) gl.uniformMatrix4fv(u.uView, false, view);
  if (u.uCameraPos && eye) gl.uniform3fv(u.uCameraPos, eye);
  if (u.uSunDir) gl.uniform3f(u.uSunDir, 0.58, 0.72, 0.38);
  if (u.uSunColor) gl.uniform3fv(u.uSunColor, PALETTE.sunLight);
  if (u.uSkyAmbient) gl.uniform3fv(u.uSkyAmbient, PALETTE.skyAmbient);
  if (u.uShadowTint) gl.uniform3fv(u.uShadowTint, PALETTE.shadowTint);
  if (u.uInkColor) gl.uniform3fv(u.uInkColor, inkColor);
  if (u.uFogExploredTint) gl.uniform3fv(u.uFogExploredTint, PALETTE.fogExploredTint);
  if (u.uHazeColor) gl.uniform3fv(u.uHazeColor, PALETTE.haze);
  if (u.uMapWorldSize) gl.uniform1f(u.uMapWorldSize, mapWorldSize);
  if (u.uIgnoreFog) gl.uniform1f(u.uIgnoreFog, ignoreFog);
  if (u.uTime) gl.uniform1f(u.uTime, time);
  if (u.uShadowEnabled) gl.uniform1f(u.uShadowEnabled, 0.0);
}

export function computeUnionBounds(camBounds: SubRendererBounds, shadowBounds: SubRendererBounds): SubRendererBounds {
  return {
    minX: Math.min(camBounds.minX, shadowBounds.minX),
    maxX: Math.max(camBounds.maxX, shadowBounds.maxX),
    minZ: Math.min(camBounds.minZ, shadowBounds.minZ),
    maxZ: Math.max(camBounds.maxZ, shadowBounds.maxZ),
  };
}

export function isPointInBounds(bounds: SubRendererBounds, wx: number, wz: number, pad: number): boolean {
  return wx + pad >= bounds.minX && wx - pad <= bounds.maxX && wz + pad >= bounds.minZ && wz - pad <= bounds.maxZ;
}

export function acquireCulledDrawItem<P extends SubRendererModelPart, I extends SubRendererDrawItemBase<P>>(params: {
  model: SubRendererModel<P> | undefined;
  modelKey: string;
  wx: number;
  wy: number;
  wz: number;
  pad: number;
  castShadow: boolean;
  camBounds: SubRendererBounds;
  shadowBounds: SubRendererBounds;
  pool: I[];
  poolIndex: number;
  rx: number;
  yaw: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
  team: number;
  factionColors: SubRendererTeamColors;
  emissiveBoost: number;
  hitFlash: number;
  buildProgress: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  entity: any;
  objectId: number;
  createSlot: () => I;
}): I | null {
  const {
    model,
    modelKey,
    wx,
    wy,
    wz,
    pad,
    castShadow,
    camBounds,
    shadowBounds,
    pool,
    poolIndex,
    rx,
    yaw,
    rz,
    sx,
    sy,
    sz,
    team,
    factionColors,
    emissiveBoost,
    hitFlash,
    buildProgress,
    entity,
    objectId,
    createSlot,
  } = params;
  if (!model || !model.parts || model.parts.length === 0) return null;
  const inCamera = isPointInBounds(camBounds, wx, wz, pad);
  const inShadow = castShadow && isPointInBounds(shadowBounds, wx, wz, pad);
  if (!inCamera && !inShadow) return null;

  let item = pool[poolIndex];
  if (!item) {
    item = createSlot();
    pool[poolIndex] = item;
  }
  item.model = model;
  item.modelKey = modelKey;
  item.wx = wx;
  item.wy = wy;
  item.wz = wz;
  item.rx = rx;
  item.yaw = yaw;
  item.rz = rz;
  item.sx = sx;
  item.sy = sy;
  item.sz = sz;
  item.team = team;
  item.factionColors = factionColors;
  item.emissiveBoost = emissiveBoost;
  item.hitFlash = hitFlash;
  item.buildProgress = buildProgress;
  item.castShadow = castShadow;
  item.inCamera = inCamera;
  item.inShadow = inShadow;
  item.entity = entity;
  item.objectId = objectId;
  return item;
}

export function resolveHazardWorldXZ(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  obj: any
): [number, number] {
  return [obj.x ?? obj.wx ?? ((obj.tx ?? 0) + 0.5) * TILE_SIZE, obj.z ?? obj.wz ?? ((obj.tz ?? 0) + 0.5) * TILE_SIZE];
}

export function applyDefaultPartTransform(
  out: Float32Array,
  parentMat: Float32Array,
  localPartMat: Float32Array,
  px: number,
  py: number,
  pz: number,
  rx: number,
  ry: number,
  rz: number,
  tx: number,
  ty: number,
  tz: number,
  sx = 1,
  sy = 1,
  sz = 1
): void {
  if (
    px === 0 &&
    py === 0 &&
    pz === 0 &&
    rx === 0 &&
    ry === 0 &&
    rz === 0 &&
    tx === 0 &&
    ty === 0 &&
    tz === 0 &&
    sx === 1 &&
    sy === 1 &&
    sz === 1
  ) {
    out.set(parentMat);
    return;
  }
  Mat4.fromTRS(localPartMat, px + tx, py + ty, pz + tz, rx, ry, rz, sx, sy, sz);
  Mat4.multiply(out, parentMat, localPartMat);
}

export function recordDrawElementStats(stats: SubRendererStatsLike | null | undefined, indexCount: number): void {
  if (stats && indexCount) {
    stats.drawCalls++;
    stats.triangles += indexCount / 3;
  }
}

export function drawFallbackPartMesh(
  gl: WebGL2RenderingContext,
  part: Omit<BatchablePart, 'indexCount'> & { indexCount?: number },
  stats: SubRendererStatsLike | null | undefined
): void {
  gl.bindVertexArray(part.vao ?? null);
  const count = part.indexCount || 0;
  gl.drawElements(gl.TRIANGLES, count, part.indexType || gl.UNSIGNED_INT, 0);
  recordDrawElementStats(stats, count);
}

function allocFallbackWorldMat(scratch: Float32Array[], idx: number, worldMat: Float32Array): Float32Array {
  let wm = scratch[idx];
  if (!wm) {
    wm = new Float32Array(16);
    scratch[idx] = wm;
  }
  wm.set(worldMat);
  return wm;
}

export function forEachMappedHazard<T>(
  list: readonly T[],
  inBounds: (wx: number, wz: number, pad?: number) => boolean,
  pad: number,
  isVisibleFn: (wx: number, wz: number) => boolean,
  visitor: (entry: T, wx: number, wz: number, idx: number) => void
): void {
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    if (!entry) continue;
    const [wx, wz] = resolveHazardWorldXZ(entry);
    if (!inBounds(wx, wz, pad) || !isVisibleFn(wx, wz)) continue;
    visitor(entry, wx, wz, i);
  }
}

function collectPartPassInstances<
  P extends SubRendererModelPart,
  I extends SubRendererDrawItemBase<P>,
  BP extends P & BatchablePart,
>(
  items: readonly I[],
  shouldInclude: (item: I) => boolean,
  canInstance: boolean,
  modelMat: Float32Array,
  worldPartMat: Float32Array,
  partBatches: Map<BP, SharedPartBatch<BP>>,
  worldPartMatsScratch: Float32Array[],
  computePartMatrix: (out: Float32Array, parentMat: Float32Array, part: P, item: I, time: number) => void,
  time: number,
  onBatch: (batch: SharedPartBatch<BP>, item: I) => void,
  onFallback: (item: I, part: P, wm: Float32Array) => void
): void {
  let fbIdx = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!shouldInclude(item)) continue;
    Mat4.fromTRS(modelMat, item.wx, item.wy, item.wz, item.rx, item.yaw, item.rz, item.sx, item.sy, item.sz);
    const parts = item.model.parts;
    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      if (!part?.indexCount) continue;
      computePartMatrix(worldPartMat, modelMat, part, item, time);
      const batch = canInstance ? getOrCreateSharedPartBatch(partBatches, part as unknown as BP) : null;
      if (!batch) {
        if (part.vao) {
          const wm = allocFallbackWorldMat(worldPartMatsScratch, fbIdx++, worldPartMat);
          onFallback(item, part, wm);
        }
        continue;
      }
      onBatch(batch, item);
    }
  }
}

export function runSubRendererShadowPass<
  P extends SubRendererModelPart,
  I extends SubRendererDrawItemBase<P>,
  BP extends P & BatchablePart = P & BatchablePart,
>(params: {
  gl: WebGL2RenderingContext;
  smProg: WebGLProgram | undefined;
  fallbackProg: WebGLProgram | undefined;
  items: readonly I[];
  time: number;
  lightViewProj: Float32Array | null | undefined;
  modelMat: Float32Array;
  worldPartMat: Float32Array;
  partBatches: Map<BP, SharedPartBatch<BP>>;
  activeShadowBatches: SharedPartBatch<BP>[];
  fallbackShadowParts: { part: P; worldMat: Float32Array }[];
  worldPartMatsScratch: Float32Array[];
  computePartMatrix: (out: Float32Array, parentMat: Float32Array, part: P, item: I, time: number) => void;
  stats: SubRendererStatsLike | null | undefined;
}): void {
  const {
    gl,
    smProg,
    fallbackProg,
    items,
    time,
    lightViewProj,
    modelMat,
    worldPartMat,
    partBatches,
    activeShadowBatches,
    fallbackShadowParts,
    worldPartMatsScratch,
    computePartMatrix,
    stats,
  } = params;
  const canInstance = Boolean(smProg && canUseHardwareInstancing(gl));
  if (!canInstance && !fallbackProg) return;
  if (items.length === 0) return;

  activeShadowBatches.length = 0;
  fallbackShadowParts.length = 0;

  collectPartPassInstances(
    items,
    (item) => item.castShadow && item.inShadow,
    canInstance,
    modelMat,
    worldPartMat,
    partBatches,
    worldPartMatsScratch,
    computePartMatrix,
    time,
    (batch) => {
      const idx = batch.shadowCount;
      const data = ensurePartShadowStorage(gl, batch, idx + 1);
      packPartShadowInstance(data, idx, worldPartMat);
      if (idx === 0) activeShadowBatches.push(batch);
      batch.shadowCount = idx + 1;
    },
    (_item, part, worldMat) => {
      fallbackShadowParts.push({ part, worldMat });
    }
  );

  if (activeShadowBatches.length > 0 && smProg) {
    gl.useProgram(smProg);
    const su = smProg._uniforms ?? {};
    if (su.uLightViewProj && lightViewProj) {
      gl.uniformMatrix4fv(su.uLightViewProj, false, lightViewProj);
    }
    flushShadowPartBatches(gl, activeShadowBatches, stats);
  }

  if (fallbackShadowParts.length > 0 && fallbackProg) {
    const u = fallbackProg._uniforms ?? {};
    gl.useProgram(fallbackProg);
    if (u.uLightViewProj && lightViewProj) {
      gl.uniformMatrix4fv(u.uLightViewProj, false, lightViewProj);
    }
    for (let f = 0; f < fallbackShadowParts.length; f++) {
      const entry = fallbackShadowParts[f];
      if (u.uModel) gl.uniformMatrix4fv(u.uModel, false, entry.worldMat);
      drawFallbackPartMesh(gl, entry.part, stats);
    }
    fallbackShadowParts.length = 0;
    gl.bindVertexArray(null);
  }
}

export function runSubRendererGBufferPass<
  P extends SubRendererModelPart,
  I extends SubRendererDrawItemBase<P>,
  BP extends P & BatchablePart = P & BatchablePart,
>(params: {
  gl: WebGL2RenderingContext;
  iProg: WebGLProgram | undefined;
  fallbackProg: WebGLProgram | undefined;
  items: readonly I[];
  time: number;
  entitySnow: number;
  useItemTint: boolean;
  useItemVetStealth: boolean;
  modelMat: Float32Array;
  worldPartMat: Float32Array;
  partBatches: Map<BP, SharedPartBatch<BP>>;
  activeGbufBatches: SharedPartBatch<BP>[];
  fallbackGbufParts: { item: I; part: P; worldMat: Float32Array }[];
  worldPartMatsScratch: Float32Array[];
  computePartMatrix: (out: Float32Array, parentMat: Float32Array, part: P, item: I, time: number) => void;
  bindLighting: (prog: WebGLProgram) => void;
  computeNormalMat3: (m: Float32Array) => Float32Array;
  stats: SubRendererStatsLike | null | undefined;
}): void {
  const {
    gl,
    iProg,
    fallbackProg,
    items,
    time,
    entitySnow,
    useItemTint,
    useItemVetStealth,
    modelMat,
    worldPartMat,
    partBatches,
    activeGbufBatches,
    fallbackGbufParts,
    worldPartMatsScratch,
    computePartMatrix,
    bindLighting,
    computeNormalMat3,
    stats,
  } = params;
  const canInstance = Boolean(iProg && canUseHardwareInstancing(gl));
  if (!canInstance && !fallbackProg) return;
  if (items.length === 0) return;

  activeGbufBatches.length = 0;
  fallbackGbufParts.length = 0;

  collectPartPassInstances(
    items,
    (item) => item.inCamera,
    canInstance,
    modelMat,
    worldPartMat,
    partBatches,
    worldPartMatsScratch,
    computePartMatrix,
    time,
    (batch, item) => {
      const fc = item.factionColors;
      const tint = item.tint;
      const tr = useItemTint && tint ? (tint[0] ?? 1.0) : 1.0;
      const tg = useItemTint && tint ? (tint[1] ?? 1.0) : 1.0;
      const tb = useItemTint && tint ? (tint[2] ?? 1.0) : 1.0;
      const vetRank = useItemVetStealth ? (item.vetRank ?? 0.0) : 0.0;
      const stealthFade = useItemVetStealth ? (item.stealthFade ?? 0.0) : 0.0;
      const idx = batch.gbufCount;
      const data = ensurePartGbufStorage(gl, batch, idx + 1);
      packPartGbufInstance(
        data,
        idx,
        worldPartMat,
        fc.primary,
        item.objectId,
        fc.secondary,
        item.hitFlash,
        fc.accent,
        item.emissiveBoost,
        tr,
        tg,
        tb,
        item.buildProgress,
        0.0,
        0.0,
        0.0,
        vetRank,
        entitySnow,
        stealthFade
      );
      if (idx === 0) activeGbufBatches.push(batch);
      batch.gbufCount = idx + 1;
    },
    (item, part, worldMat) => {
      fallbackGbufParts.push({ item, part, worldMat });
    }
  );

  if (activeGbufBatches.length > 0 && iProg) {
    gl.useProgram(iProg);
    bindLighting(iProg);
    flushGbufPartBatches(gl, activeGbufBatches, stats);
  }

  if (fallbackGbufParts.length > 0 && fallbackProg) {
    const u = fallbackProg._uniforms ?? {};
    gl.useProgram(fallbackProg);
    bindLighting(fallbackProg);
    if (u.uEntitySnow) gl.uniform1f(u.uEntitySnow, entitySnow);
    if (u.uVetTrimColor) gl.uniform3f(u.uVetTrimColor, 0.0, 0.0, 0.0);
    if (!useItemTint && u.uTint) gl.uniform3f(u.uTint, 1, 1, 1);
    if (!useItemVetStealth) {
      if (u.uVetRank) gl.uniform1f(u.uVetRank, 0.0);
      if (u.uStealthFade) gl.uniform1f(u.uStealthFade, 0.0);
    }

    for (let f = 0; f < fallbackGbufParts.length; f++) {
      const entry = fallbackGbufParts[f];
      const item = entry.item;
      if (u.uObjectId) gl.uniform1f(u.uObjectId, item.objectId);
      if (u.uFactionPrimary) gl.uniform3fv(u.uFactionPrimary, item.factionColors.primary);
      if (u.uFactionSecondary) gl.uniform3fv(u.uFactionSecondary, item.factionColors.secondary);
      if (u.uFactionAccent) gl.uniform3fv(u.uFactionAccent, item.factionColors.accent);
      if (u.uHitFlash) gl.uniform1f(u.uHitFlash, item.hitFlash);
      if (u.uEmissiveBoost) gl.uniform1f(u.uEmissiveBoost, item.emissiveBoost);
      if (u.uBuildProgress) gl.uniform1f(u.uBuildProgress, item.buildProgress);
      if (useItemTint && item.tint && u.uTint) gl.uniform3fv(u.uTint, item.tint);
      if (useItemVetStealth) {
        if (u.uVetRank) gl.uniform1f(u.uVetRank, item.vetRank ?? 0.0);
        if (u.uStealthFade) gl.uniform1f(u.uStealthFade, item.stealthFade ?? 0.0);
      }
      if (u.uModel) gl.uniformMatrix4fv(u.uModel, false, entry.worldMat);
      if (u.uNormalMat) gl.uniformMatrix3fv(u.uNormalMat, false, computeNormalMat3(entry.worldMat));
      drawFallbackPartMesh(gl, entry.part, stats);
    }
    fallbackGbufParts.length = 0;
    gl.bindVertexArray(null);
  }
}

export function ensureFxBufferCapacity(buf: DynamicFxBufferState, extraVerts: number, extraIndices: number): void {
  if (buf.vertCount + extraVerts > buf.verts.length / VERTEX_STRIDE_FLOATS) {
    const next = new Float32Array(buf.verts.length * 2);
    next.set(buf.verts);
    buf.verts = next;
  }
  if (buf.indexCount + extraIndices > buf.indices.length) {
    const next = new Uint32Array(buf.indices.length * 2);
    next.set(buf.indices);
    buf.indices = next;
  }
}

export function writeFxVertex(
  arr: Float32Array,
  offset: number,
  x: number,
  y: number,
  z: number,
  u: number,
  v: number,
  r: number,
  g: number,
  b: number,
  emissive: number,
  alpha: number,
  mode: number,
  skipDepth = 0,
  paramY = 1,
  paramZ = 0
): void {
  arr[offset] = x;
  arr[offset + 1] = y;
  arr[offset + 2] = z;
  arr[offset + 3] = skipDepth;
  arr[offset + 4] = paramY;
  arr[offset + 5] = paramZ;
  arr[offset + 6] = u;
  arr[offset + 7] = v;
  arr[offset + 8] = r;
  arr[offset + 9] = g;
  arr[offset + 10] = b;
  arr[offset + 11] = emissive;
  arr[offset + 12] = alpha;
  arr[offset + 13] = mode;
}

export function writeFxQuadToArrays(
  verts: Float32Array,
  indices: Uint32Array,
  vBase: number,
  iIdx: number,
  ...args: Parameters<FxQuadRawFn>
): void {
  const [
    x0,
    y0,
    z0,
    x1,
    y1,
    z1,
    x2,
    y2,
    z2,
    x3,
    y3,
    z3,
    r,
    g,
    b,
    emissive,
    alpha,
    mode,
    skipDepth = 0,
    paramY = 1,
    paramZ = 0,
  ] = args;
  const o = vBase * VERTEX_STRIDE_FLOATS;
  writeFxVertex(verts, o, x0, y0, z0, 0, 0, r, g, b, emissive, alpha, mode, skipDepth, paramY, paramZ);
  writeFxVertex(
    verts,
    o + VERTEX_STRIDE_FLOATS,
    x1,
    y1,
    z1,
    1,
    0,
    r,
    g,
    b,
    emissive,
    alpha,
    mode,
    skipDepth,
    paramY,
    paramZ
  );
  writeFxVertex(
    verts,
    o + VERTEX_STRIDE_FLOATS * 2,
    x2,
    y2,
    z2,
    1,
    1,
    r,
    g,
    b,
    emissive,
    alpha,
    mode,
    skipDepth,
    paramY,
    paramZ
  );
  writeFxVertex(
    verts,
    o + VERTEX_STRIDE_FLOATS * 3,
    x3,
    y3,
    z3,
    0,
    1,
    r,
    g,
    b,
    emissive,
    alpha,
    mode,
    skipDepth,
    paramY,
    paramZ
  );
  indices[iIdx] = vBase;
  indices[iIdx + 1] = vBase + 1;
  indices[iIdx + 2] = vBase + 2;
  indices[iIdx + 3] = vBase;
  indices[iIdx + 4] = vBase + 2;
  indices[iIdx + 5] = vBase + 3;
}

export function emitFxQuadPoints(pushRaw: FxQuadRawFn, ...args: Parameters<FxQuadFn>): void {
  const [p0, p1, p2, p3, col, emissive, alpha, mode, skipDepth = 0, paramY = 1, paramZ = 0] = args;
  pushRaw(
    p0[0],
    p0[1],
    p0[2],
    p1[0],
    p1[1],
    p1[2],
    p2[0],
    p2[1],
    p2[2],
    p3[0],
    p3[1],
    p3[2],
    col[0] ?? 1,
    col[1] ?? 1,
    col[2] ?? 1,
    emissive,
    alpha,
    mode,
    skipDepth,
    paramY,
    paramZ
  );
}

export function pushFxVertexToBuffer(buf: DynamicFxBufferState, ...args: FxVertexArgs): number {
  writeFxVertex(buf.verts, buf.vertCount * VERTEX_STRIDE_FLOATS, ...args);
  return buf.vertCount++;
}

export function appendFxQuadToBuffer(buf: DynamicFxBufferState, ...args: Parameters<FxQuadRawFn>): void {
  ensureFxBufferCapacity(buf, 4, 6);
  writeFxQuadToArrays(buf.verts, buf.indices, buf.vertCount, buf.indexCount, ...args);
  buf.vertCount += 4;
  buf.indexCount += 6;
}

export function emitFxGroundSquare(
  pushRaw: FxQuadColorRawFn,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  col: SubRgbColor,
  emissive: number,
  alpha: number,
  mode: number,
  skipDepth = 0,
  paramY = 1,
  paramZ = 0
): void {
  pushRaw(
    cx - radius,
    cy,
    cz - radius,
    cx + radius,
    cy,
    cz - radius,
    cx + radius,
    cy,
    cz + radius,
    cx - radius,
    cy,
    cz + radius,
    col,
    emissive,
    alpha,
    mode,
    skipDepth,
    paramY,
    paramZ
  );
}

export function emitFxGroundLine(
  pushRaw: FxQuadColorRawFn,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  halfW: number,
  col: SubRgbColor,
  emissive: number,
  alpha: number,
  mode = 0.0,
  skipDepth = 0
): void {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz) || 1;
  const px = (-dz / len) * halfW;
  const pz = (dx / len) * halfW;
  pushRaw(
    ax - px,
    ay,
    az - pz,
    ax + px,
    ay,
    az + pz,
    bx + px,
    by,
    bz + pz,
    bx - px,
    by,
    bz - pz,
    col,
    emissive,
    alpha,
    mode,
    skipDepth
  );
}

export function emitFxBeamRibbon(
  pushRaw: FxQuadColorRawFn,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  halfW: number,
  camera: SubRendererCameraLike | null,
  col: SubRgbColor,
  emissive: number,
  alpha: number,
  mode = 0.0,
  skipDepth = 0
): void {
  const v = camera?.view;
  let sx = 0,
    sy = 0,
    sz = 0;
  if (v) {
    const fx = -v[2],
      fy = -v[6],
      fz = -v[10];
    const dx = bx - ax,
      dy = by - ay,
      dz = bz - az;
    sx = dy * fz - dz * fy;
    sy = dz * fx - dx * fz;
    sz = dx * fy - dy * fx;
    const len = Math.hypot(sx, sy, sz) || 1;
    sx = (sx / len) * halfW;
    sy = (sy / len) * halfW;
    sz = (sz / len) * halfW;
  } else {
    sx = halfW;
  }
  pushRaw(
    ax - sx,
    ay - sy,
    az - sz,
    ax + sx,
    ay + sy,
    az + sz,
    bx + sx,
    by + sy,
    bz + sz,
    bx - sx,
    by - sy,
    bz - sz,
    col,
    emissive,
    alpha,
    mode,
    skipDepth
  );
}

export function emitFxBillboard(
  pushRaw: FxQuadColorRawFn,
  cx: number,
  cy: number,
  cz: number,
  hw: number,
  hh: number,
  camera: SubRendererCameraLike | null,
  col: SubRgbColor,
  emissive: number,
  alpha: number,
  mode: number,
  skipDepth = 0,
  paramY = 1,
  paramZ = 0
): void {
  const v = camera?.view;
  const rx = v ? v[0] : 1,
    ry = v ? v[4] : 0,
    rz = v ? v[8] : 0;
  const ux = v ? v[1] : 0,
    uy = v ? v[5] : 1,
    uz = v ? v[9] : 0;
  const rhwX = rx * hw,
    rhwY = ry * hw,
    rhwZ = rz * hw;
  const uhhX = ux * hh,
    uhhY = uy * hh,
    uhhZ = uz * hh;
  pushRaw(
    cx - rhwX - uhhX,
    cy - rhwY - uhhY,
    cz - rhwZ - uhhZ,
    cx + rhwX - uhhX,
    cy + rhwY - uhhY,
    cz + rhwZ - uhhZ,
    cx + rhwX + uhhX,
    cy + rhwY + uhhY,
    cz + rhwZ + uhhZ,
    cx - rhwX + uhhX,
    cy - rhwY + uhhY,
    cz - rhwZ + uhhZ,
    col,
    emissive,
    alpha,
    mode,
    skipDepth,
    paramY,
    paramZ
  );
}

export function emitFxVerticalColumn(
  pushRaw: FxQuadColorRawFn,
  cx: number,
  baseY: number,
  cz: number,
  height: number,
  halfW: number,
  camera: SubRendererCameraLike | null,
  col: SubRgbColor,
  emissive: number,
  alpha: number,
  skipDepth = 0
): void {
  const v = camera?.view;
  const rx = v ? v[0] : 1;
  const rz = v ? v[8] : 0;
  const hLen = Math.hypot(rx, rz) || 1;
  const hx = (rx / hLen) * halfW;
  const hz = (rz / hLen) * halfW;
  pushRaw(
    cx - hx,
    baseY,
    cz - hz,
    cx + hx,
    baseY,
    cz + hz,
    cx + hx,
    baseY + height,
    cz + hz,
    cx - hx,
    baseY + height,
    cz - hz,
    col,
    emissive,
    alpha,
    6.0,
    skipDepth
  );
}

export function emitPooledSubParticle<P extends SubRendererParticleBase>(
  particles: P[],
  freeList: P[],
  cursorHolder: { _particleCursor: number },
  cap: number,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  size: number,
  endSize: number,
  life: number,
  maxLife: number,
  col: SubRgbColor,
  emissive: number,
  alpha: number,
  mode: number,
  gravity = 0,
  drag = 0
): void {
  let slot: P;
  if (particles.length < cap) {
    slot =
      freeList.pop() ??
      ({
        x,
        y,
        z,
        vx,
        vy,
        vz,
        size,
        endSize,
        life,
        maxLife,
        col,
        emissive,
        alpha,
        mode,
        gravity,
        drag,
      } as P);
    particles.push(slot);
  } else {
    const idx = cursorHolder._particleCursor % cap;
    cursorHolder._particleCursor = (idx + 1) % cap;
    slot = particles[idx];
  }
  slot.x = x;
  slot.y = y;
  slot.z = z;
  slot.vx = vx;
  slot.vy = vy;
  slot.vz = vz;
  slot.size = size;
  slot.endSize = endSize;
  slot.life = life;
  slot.maxLife = maxLife;
  slot.col = col;
  slot.emissive = emissive;
  slot.alpha = alpha;
  slot.mode = mode;
  if (gravity !== 0 || slot.gravity !== undefined) slot.gravity = gravity;
  if (drag !== 0 || slot.drag !== undefined) slot.drag = drag;
}

export function stepPooledSubParticles<P extends SubRendererParticleBase>(
  particles: P[],
  freeList: P[],
  cursorHolder: { _particleCursor: number },
  dt: number
): void {
  if (dt <= 0) return;
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      const last = particles.pop();
      if (i < particles.length && last) {
        particles[i] = last;
      }
      freeList.push(p);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    if (p.gravity) p.vy -= p.gravity * dt;
  }
  if (cursorHolder._particleCursor >= particles.length) {
    cursorHolder._particleCursor = 0;
  }
}

export function emitPooledSubParticleBillboards<P extends SubRendererParticleBase>(
  particles: readonly P[],
  inBounds: (wx: number, wz: number) => boolean,
  pushBillboard: (
    cx: number,
    cy: number,
    cz: number,
    hw: number,
    hh: number,
    col: SubRgbColor,
    emissive: number,
    alpha: number,
    mode: number
  ) => void
): void {
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    if (!inBounds(p.x, p.z)) continue;
    const prog = clamp(1.0 - p.life / Math.max(0.01, p.maxLife), 0, 1);
    const fade = clamp((1.0 - prog) * Math.min(1.0, prog * 4.0 + 0.4), 0, 1);
    const sz = lerp(p.size, p.endSize, prog);
    pushBillboard(p.x, p.y, p.z, sz, sz, p.col, p.emissive, p.alpha * fade, p.mode);
  }
}

export function beginFxOverlayBlend(gl: WebGL2RenderingContext): void {
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
}

export function bindHdrModeUniforms(
  gl: WebGL2RenderingContext,
  u: Record<string, WebGLUniformLocation | null | undefined>,
  renderer: { hdrActive?: boolean; hdrColorSpace?: string } | null | undefined
): void {
  const hdrActive = Boolean(renderer?.hdrActive);
  const hdrP3 = Boolean(hdrActive && renderer?.hdrColorSpace === 'display-p3-linear');
  if (u.uHdrEnabled) gl.uniform1f(u.uHdrEnabled, hdrActive ? 1.0 : 0.0);
  if (u.uHdrP3) gl.uniform1f(u.uHdrP3, hdrP3 ? 1.0 : 0.0);
}

export function bindDepthSamplerUnit0(
  gl: WebGL2RenderingContext,
  prog: WebGLProgram,
  u: Record<string, WebGLUniformLocation | null | undefined>,
  depthTex: WebGLTexture | null | undefined
): void {
  if (depthTex && u.uDepthTex) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, depthTex);
    setStaticSampler(gl, prog, 'uDepthTex', u.uDepthTex, 0);
  }
}

export function drawFxBatchBuffer(
  gl: WebGL2RenderingContext,
  vao: WebGLVertexArrayObject | null,
  indexCount: number,
  vertCount: number,
  stats: SubRendererStatsLike | null | undefined
): void {
  gl.bindVertexArray(vao);
  gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_INT, 0);
  if (stats) {
    stats.drawCalls++;
    stats.triangles += indexCount / 3;
    if (typeof stats.fxVertices === 'number') {
      stats.fxVertices += vertCount;
    }
  }
}

export function disposeSubRendererCore<P extends BatchablePart>(
  gl: WebGL2RenderingContext | null,
  freeGpu: boolean,
  state: {
    partBatches: Map<P, SharedPartBatch<P>>;
    activeShadowBatches: unknown[];
    activeGbufBatches: unknown[];
    fallbackShadowParts: unknown[];
    fallbackGbufParts: unknown[];
    drawItemsActive: unknown[];
    ownedMeshes: GpuMesh[];
    extraOwnedMeshes?: GpuMesh[];
    ownedPrograms: WebGLProgram[];
    fxBatch: DynamicBufferState | null;
  }
): boolean {
  const canFree = Boolean(freeGpu && gl && !gl.isContextLost?.());
  disposeSharedPartBatches(gl, state.partBatches, canFree);
  state.activeShadowBatches.length = 0;
  state.activeGbufBatches.length = 0;
  state.fallbackShadowParts.length = 0;
  state.fallbackGbufParts.length = 0;
  state.drawItemsActive.length = 0;

  if (canFree && gl) {
    for (let i = 0; i < state.ownedMeshes.length; i++) {
      destroyMesh(gl, state.ownedMeshes[i]);
    }
    if (state.extraOwnedMeshes) {
      for (let i = 0; i < state.extraOwnedMeshes.length; i++) {
        destroyMesh(gl, state.extraOwnedMeshes[i]);
      }
    }
    for (let i = 0; i < state.ownedPrograms.length; i++) {
      releaseProgram(gl, state.ownedPrograms[i]);
    }
    if (state.fxBatch) {
      state.fxBatch.dispose();
    }
  }
  return canFree;
}

export interface PartAnimScratch {
  rx: number;
  ry: number;
  rz: number;
  tx: number;
  ty: number;
  tz: number;
  sx: number;
  sy: number;
  sz: number;
}

export interface FxQuadForwardTarget {
  _pushFxQuadRaw?: FxQuadRawFn;
  _pushFxQuad?: (
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    p0: any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    p1: any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    p2: any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    p3: any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    col: any,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth?: number,
    paramY?: number,
    paramZ?: number
  ) => void;
}

/**
 * Shared base class for `ExpansionRenderer` and `Wave2Renderer`: owns scratch matrices,
 * instanced part-batch pools, dynamic FX overlay buffer, particle pool, and common
 * FX primitive emitters + pass dispatch helpers.
 */
export abstract class SubRendererBase<
  P extends SubRendererModelPart,
  I extends SubRendererDrawItemBase<P>,
  Particle extends SubRendererParticleBase,
  BP extends P & BatchablePart = P & BatchablePart,
> {
  _ownedMeshes: GpuMesh[];
  _ownedPrograms: WebGLProgram[];
  programs: Record<string, WebGLProgram>;
  initialized: boolean;
  _modelMat: Float32Array;
  _localPartMat: Float32Array;
  _worldPartMat: Float32Array;
  _tmpMatA: Float32Array;
  _tmpMatB: Float32Array;
  _tmpMatC: Float32Array;
  _normalMat: Float32Array;
  _partAnimScratch: PartAnimScratch;
  fxBatch: DynamicBufferState | null;
  _fxBuf: DynamicFxBufferState;
  _particles: Particle[];
  _particleFree: Particle[];
  _particleCursor: number;
  _lastTime: number | null;
  _emitAccum: number;
  _rngState: number;
  _drawItemsPool: I[];
  _drawItemsActive: I[];
  _collectedSeq: number;
  _collectedSim: unknown;
  _partBatches: Map<BP, SharedPartBatch<BP>>;
  _activeShadowBatches: SharedPartBatch<BP>[];
  _activeGbufBatches: SharedPartBatch<BP>[];
  _fallbackShadowParts: { part: P; worldMat: Float32Array }[];
  _fallbackGbufParts: { item: I; part: P; worldMat: Float32Array }[];
  _worldPartMatsScratch: Float32Array[];

  constructor(rngSeed: number) {
    this._ownedMeshes = [];
    this._ownedPrograms = [];
    this.programs = {};
    this.initialized = false;

    const mats = createMat4ScratchSet();
    this._modelMat = mats.modelMat;
    this._localPartMat = mats.localPartMat;
    this._worldPartMat = mats.worldPartMat;
    this._tmpMatA = mats.tmpMatA;
    this._tmpMatB = mats.tmpMatB;
    this._tmpMatC = mats.tmpMatC;
    this._normalMat = mats.normalMat;
    this._partAnimScratch = { rx: 0, ry: 0, rz: 0, tx: 0, ty: 0, tz: 0, sx: 1, sy: 1, sz: 1 };

    this.fxBatch = null;
    this._fxBuf = {
      verts: new Float32Array(16384 * VERTEX_STRIDE_FLOATS),
      indices: new Uint32Array(49152),
      vertCount: 0,
      indexCount: 0,
    };

    this._particles = [];
    this._particleFree = [];
    this._particleCursor = 0;
    this._lastTime = null;
    this._emitAccum = 0;
    this._rngState = rngSeed;

    this._drawItemsPool = [];
    this._drawItemsActive = [];
    this._collectedSeq = -1;
    this._collectedSim = null;
    this._partBatches = new Map();
    this._activeShadowBatches = [];
    this._activeGbufBatches = [];
    this._fallbackShadowParts = [];
    this._fallbackGbufParts = [];
    this._worldPartMatsScratch = [];
  }

  protected abstract _fillPartAnim(role: string, part: P, item: I, time: number, anim: PartAnimScratch): void;

  _computePartMatrix(out: Float32Array, parentMat: Float32Array, part: P, item: I, time: number): void {
    const role = part.role || 'body';
    const [px, py, pz] = part.pivot || [0, 0, 0];
    const anim = this._partAnimScratch;
    anim.rx = 0;
    anim.ry = 0;
    anim.rz = 0;
    anim.tx = 0;
    anim.ty = 0;
    anim.tz = 0;
    anim.sx = 1;
    anim.sy = 1;
    anim.sz = 1;
    this._fillPartAnim(role, part, item, time, anim);

    if (part.parent && item.model?.parts) {
      const parentPart = item.model.parts.find((p) => p.role === part.parent);
      if (parentPart) {
        const pPivot = parentPart.pivot || [0, 0, 0];
        const entity = item.entity;
        const pYaw = (entity?.turretYaw ?? entity?.yaw ?? 0) - (entity?.yaw ?? 0);
        Mat4.fromTRS(this._tmpMatA, pPivot[0], pPivot[1], pPivot[2], 0, pYaw, 0, 1, 1, 1);
        Mat4.fromTRS(
          this._tmpMatB,
          px + anim.tx,
          py + anim.ty,
          pz + anim.tz,
          anim.rx,
          anim.ry,
          anim.rz,
          anim.sx,
          anim.sy,
          anim.sz
        );
        Mat4.multiply(this._tmpMatC, this._tmpMatA, this._tmpMatB);
        Mat4.multiply(out, parentMat, this._tmpMatC);
        return;
      }
    }

    applyDefaultPartTransform(
      out,
      parentMat,
      this._localPartMat,
      px,
      py,
      pz,
      anim.rx,
      anim.ry,
      anim.rz,
      anim.tx,
      anim.ty,
      anim.tz,
      anim.sx,
      anim.sy,
      anim.sz
    );
  }

  protected _getFxForwardTarget(): FxQuadForwardTarget | null {
    return null;
  }

  _pushFxQuadRaw(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    x3: number,
    y3: number,
    z3: number,
    col: SubRgbColor,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth = 0,
    paramY = 1,
    paramZ = 0
  ): void {
    const target = this._getFxForwardTarget();
    if (target?._pushFxQuad && !target._pushFxQuadRaw) {
      target._pushFxQuad(
        [x0, y0, z0],
        [x1, y1, z1],
        [x2, y2, z2],
        [x3, y3, z3],
        col,
        emissive,
        alpha,
        mode,
        skipDepth,
        paramY,
        paramZ
      );
      return;
    }
    const rawSink: FxQuadRawFn = target?._pushFxQuadRaw
      ? target._pushFxQuadRaw.bind(target)
      : appendFxQuadToBuffer.bind(null, this._fxBuf);
    rawSink(
      x0,
      y0,
      z0,
      x1,
      y1,
      z1,
      x2,
      y2,
      z2,
      x3,
      y3,
      z3,
      col[0],
      col[1],
      col[2],
      emissive,
      alpha,
      mode,
      skipDepth,
      paramY,
      paramZ
    );
  }

  _pushFxQuad: FxQuadFn = (p0, p1, p2, p3, col, emissive, alpha, mode, skipDepth = 0, paramY = 1, paramZ = 0): void => {
    emitFxQuadPoints(
      (x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, r, g, b, em, al, mo, sd, py, pz) =>
        appendFxQuadToBuffer(
          this._fxBuf,
          x0,
          y0,
          z0,
          x1,
          y1,
          z1,
          x2,
          y2,
          z2,
          x3,
          y3,
          z3,
          r,
          g,
          b,
          em,
          al,
          mo,
          sd,
          py,
          pz
        ),
      p0,
      p1,
      p2,
      p3,
      col,
      emissive,
      alpha,
      mode,
      skipDepth,
      paramY,
      paramZ
    );
  };

  protected _emitPooledParticleBillboards(
    inBounds: (wx: number, wz: number) => boolean,
    camera: SubRendererCameraLike | null
  ): void {
    emitPooledSubParticleBillboards(this._particles, inBounds, (cx, cy, cz, hw, hh, col, emissive, a, mode) =>
      this._pushBillboard(cx, cy, cz, hw, hh, camera, col, emissive, a, mode, 0)
    );
  }

  _pushGroundQuad(
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    col: SubRgbColor,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth = 0,
    paramY = 1,
    paramZ = 0
  ): void {
    emitFxGroundSquare(
      this._pushFxQuadRaw.bind(this),
      cx,
      cy,
      cz,
      radius,
      col,
      emissive,
      alpha,
      mode,
      skipDepth,
      paramY,
      paramZ
    );
  }

  _pushBillboard(
    cx: number,
    cy: number,
    cz: number,
    hw: number,
    hh: number,
    camera: SubRendererCameraLike | null,
    col: SubRgbColor,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth = 0
  ): void {
    emitFxBillboard(this._pushFxQuadRaw.bind(this), cx, cy, cz, hw, hh, camera, col, emissive, alpha, mode, skipDepth);
  }

  _pushVerticalColumn(
    cx: number,
    baseY: number,
    cz: number,
    height: number,
    halfW: number,
    camera: SubRendererCameraLike | null,
    col: SubRgbColor,
    emissive: number,
    alpha: number,
    skipDepth = 0
  ): void {
    emitFxVerticalColumn(
      this._pushFxQuadRaw.bind(this),
      cx,
      baseY,
      cz,
      height,
      halfW,
      camera,
      col,
      emissive,
      alpha,
      skipDepth
    );
  }

  protected _runBaseShadowPass(
    gl: WebGL2RenderingContext,
    items: readonly I[],
    time: number,
    lightViewProj: Float32Array | null | undefined,
    stats: SubRendererStatsLike | null | undefined
  ): void {
    runSubRendererShadowPass({
      gl,
      smProg: this.programs.shadowMatrixInstanced,
      fallbackProg: this.programs.shadowDepth,
      items,
      time,
      lightViewProj,
      modelMat: this._modelMat,
      worldPartMat: this._worldPartMat,
      partBatches: this._partBatches,
      activeShadowBatches: this._activeShadowBatches,
      fallbackShadowParts: this._fallbackShadowParts,
      worldPartMatsScratch: this._worldPartMatsScratch,
      computePartMatrix: (out, parentMat, part, item, t) => this._computePartMatrix(out, parentMat, part, item, t),
      stats,
    });
  }

  protected _runBaseGBufferPass(
    gl: WebGL2RenderingContext,
    items: readonly I[],
    time: number,
    entitySnow: number,
    useItemTint: boolean,
    useItemVetStealth: boolean,
    bindLighting: (prog: WebGLProgram) => void,
    computeNormalMat3: (m: Float32Array) => Float32Array,
    stats: SubRendererStatsLike | null | undefined
  ): void {
    runSubRendererGBufferPass({
      gl,
      iProg: this.programs.meshCelInstanced,
      fallbackProg: this.programs.meshCel,
      items,
      time,
      entitySnow,
      useItemTint,
      useItemVetStealth,
      modelMat: this._modelMat,
      worldPartMat: this._worldPartMat,
      partBatches: this._partBatches,
      activeGbufBatches: this._activeGbufBatches,
      fallbackGbufParts: this._fallbackGbufParts,
      worldPartMatsScratch: this._worldPartMatsScratch,
      computePartMatrix: (out, parentMat, part, item, t) => this._computePartMatrix(out, parentMat, part, item, t),
      bindLighting,
      computeNormalMat3,
      stats,
    });
  }

  protected _disposeBase(gl: WebGL2RenderingContext | null, freeGpu: boolean, extraOwnedMeshes?: GpuMesh[]): boolean {
    const canFree = disposeSubRendererCore(gl, freeGpu, {
      partBatches: this._partBatches,
      activeShadowBatches: this._activeShadowBatches,
      activeGbufBatches: this._activeGbufBatches,
      fallbackShadowParts: this._fallbackShadowParts,
      fallbackGbufParts: this._fallbackGbufParts,
      drawItemsActive: this._drawItemsActive,
      ownedMeshes: this._ownedMeshes,
      extraOwnedMeshes,
      ownedPrograms: this._ownedPrograms,
      fxBatch: this.fxBatch,
    });
    this._collectedSeq = -1;
    this._collectedSim = null;
    this._ownedMeshes = [];
    this._ownedPrograms = [];
    this.programs = {};
    this.fxBatch = null;
    this.initialized = false;
    return canFree;
  }

  protected _createBaseDrawItemFields(
    model: SubRendererModel<P>,
    modelKey: string,
    wx: number,
    wy: number,
    wz: number,
    factionColors: SubRendererTeamColors
  ): SubRendererDrawItemBase<P> {
    return {
      model,
      modelKey,
      wx,
      wy,
      wz,
      rx: 0,
      yaw: 0,
      rz: 0,
      sx: 1,
      sy: 1,
      sz: 1,
      team: -1,
      factionColors,
      emissiveBoost: 1.0,
      hitFlash: 0.0,
      buildProgress: 1.0,
      castShadow: true,
      inCamera: true,
      inShadow: true,
      entity: null,
      objectId: 0,
    };
  }
}
