/**
 * ExpansionRenderer — WebGL2 MRT + FX Overlay Renderer for MALFUTURE Expansion.
 *
 * Renders alongside ComicRenderer (renderer.js):
 *  - Singularity Cores (spinning gyro rings, tall holo-beacon, FoW carrier halo)
 *  - Supply Caches, Orbital Drop-Pods, Corporate Vaults & Neutral Rogue Guards
 *  - Tech Landmarks (team-tinted rotating dishes/gantries), Sacred Resonator beams,
 *    Garrison banners & glowing muzzle slits, Collapsible Gantries
 *  - Maglev Rail spline + gliding Armored Train + Waystations
 *  - Bridges (solid vs glowing cyan/team Holo deck + Kiosk indicator)
 *  - Cataclysm VFX (ballistic warning reticle/corridor, descending Orbital Freighter,
 *    plasma/smoke particles, expanding shockwave dome, 3-piece Crashed Hulk + embers,
 *    and forked 3D cel-lightning bolts during Ion Storms).
 */

import { TILE_SIZE, MAP_SIZE, clamp, lerp, Mat4 } from './math.js';
import { PALETTE, getPalette, getTeamColor } from '../assets/palette.js';
import { buildExpansionModels } from '../assets/expansionModels.js';
import { MeshBuilder } from './meshBuilder.js';
import { buildFilletedMaglevPath, computeMaglevBridgeClearanceY, sampleClosedPath } from '../game/worldMechanics.js';
import { isNewSceneRuleItem } from '../game/expansionConfig.js';
import {
  getRememberedBridge,
  getRememberedCache,
  getRememberedChoke,
  getRememberedCryoLeak,
  getRememberedGarrison,
  getRememberedSacredSite,
  getRememberedTechLandmark,
  getRememberedVault,
  getRememberedWaystation,
} from '../game/fogMemory.js';
import {
  VERTEX_STRIDE_FLOATS,
  acquireProgram,
  releaseProgram,
  setStaticSampler,
  uploadMesh,
  destroyMesh,
  createDynamicBuffer,
  type DynamicBufferState,
  type GpuMesh,
} from './gl.js';
import {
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
} from './render/partBatchPool.js';
import { CATENARY_LINK_CAP } from '../game/map/propPlacement.js';
import {
  emitSiteMarking,
  siteMarkingFocus,
  siteMarkingKindForTechLandmark,
  type MapObjectFocusLike,
  type SiteMarkingKind,
  type SiteMarkingState,
} from './render/siteMarkings.js';
import {
  SHADOW_DEPTH_VS,
  SHADOW_DEPTH_FS,
  SHADOW_MATRIX_INSTANCED_VS,
  MESH_CEL_VS,
  MESH_CEL_FS,
  MESH_CEL_INSTANCED_VS,
  MESH_CEL_INSTANCED_FS,
  FX_OVERLAY_VS,
  FX_OVERLAY_FS,
} from './shaders.js';

export type RgbColor = readonly [number, number, number] | number[] | Float32Array;

const EXP_INF_BOUNDS = Object.freeze({ minX: -1e9, maxX: 1e9, minZ: -1e9, maxZ: 1e9 });

export interface ExpansionCameraLike {
  targetX?: number;
  targetZ?: number;
  height?: number;
  viewProj?: Float32Array;
  view?: Float32Array;
  eye?: Float32Array;
}

export interface ExpansionTeamColors {
  primary: RgbColor;
  secondary: RgbColor;
  accent: RgbColor;
}

export interface ExpansionRendererHost {
  programs?: Record<string, WebGLProgram | undefined>;
  ignoreFog?: boolean;
  width?: number;
  height?: number;
  hdrActive?: boolean;
  hdrColorSpace?: string;
  hdrPeak?: number;
  inkColor?: RgbColor | null;
  gbuffer?: { rt1?: WebGLTexture | null } | null;
  _lightViewProj?: Float32Array;
  _envUniforms?: { snow?: number } | null;
  _stats?: { drawCalls: number; triangles: number; fxVertices: number };
  sampleTerrainHeight?: (wx: number, wz: number) => number;
  _getEntityTeamColors?: (sim: any, entity: { team: number }) => ExpansionTeamColors;
  _computeNormalMat3?: (m: Float32Array) => Float32Array;
  _ambientCullBounds?: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  } | null;
  _shadowCullBounds?: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  } | null;
  _frameRenderSeq?: number;
  perfRelief?: {
    level?: number;
    particleScale?: number;
    allowExtraShadows?: boolean;
  } | null;
  _syncCommonLightingUbo?: (camera: any, time: number) => boolean;
  _computeAmbientCullBounds?: (camera: any) => {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
  _bindCommonLightingUniforms?: (program: any, camera: any, time: number) => void;
  _pushFxQuad?: (
    p0: any,
    p1: any,
    p2: any,
    p3: any,
    col: any,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth?: number,
    paramY?: number,
    paramZ?: number
  ) => void;
  _pushFxQuadRaw?: (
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
    r: number,
    g: number,
    b: number,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth?: number,
    paramY?: number,
    paramZ?: number
  ) => void;
}

export interface ExpansionProgramSpec {
  key: string;
  vs: string;
  fs: string;
}

export interface ExpansionEnvironmentOverrides {
  disasterReentry: number;
  ionStorm: number;
  acidLevelOffset: number;
}

export interface ExpansionRenderContext {
  sim?: unknown;
  time?: number;
  alpha?: number;
  camera?: ExpansionCameraLike | null;
  uiState?: unknown;
  stats?: unknown;
  paused?: boolean;
  lightViewProj?: Float32Array;
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number } | null;
  useRendererFx?: boolean;
  width?: number;
  height?: number;
  pass?: string;
  skipMeshes?: boolean;
}

interface NormalizedExpansionPart {
  vao: WebGLVertexArrayObject | null;
  vbo?: WebGLBuffer | null;
  ebo?: WebGLBuffer | null;
  indexCount: number;
  vertexCount?: number;
  indexType?: number;
  vertices: Float32Array | ArrayLike<number> | null;
  role: string;
  pivot: readonly [number, number, number];
  parent: string | null;
}

interface NormalizedExpansionModel {
  parts: NormalizedExpansionPart[];
  [key: string]: unknown;
}

interface ExpansionDrawItem {
  model: NormalizedExpansionModel;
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
  factionColors: ExpansionTeamColors;
  emissiveBoost: number;
  hitFlash: number;
  buildProgress: number;
  tint: RgbColor;
  castShadow: boolean;
  inCamera: boolean;
  inShadow: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  entity: any;
  objectId: number;
}

interface PushMeshOpts {
  scale?: number | readonly [number, number, number];
  sx?: number;
  sy?: number;
  sz?: number;
  rx?: number;
  yaw?: number;
  rz?: number;
  team?: number;
  factionColors?: ExpansionTeamColors;
  emissiveBoost?: number;
  hitFlash?: number;
  buildProgress?: number;
  tint?: RgbColor;
  castShadow?: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  entity?: any;
}

interface ExpansionParticle {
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
  col: RgbColor;
  emissive: number;
  alpha: number;
  mode: number;
}

const MAX_EXP_PARTICLES = 2400;
const EXP_DEFAULT_TINT: RgbColor = [1, 1, 1];
const EXP_COL_SMOKE_WARM: RgbColor = [0.16, 0.15, 0.19];
const EXP_COL_FLAME: RgbColor = [1.0, 0.62, 0.18];
const EXP_COL_SPARK_WHITE: RgbColor = [0.98, 0.96, 1.0];
const EXP_COL_ACID_GREEN: RgbColor = [0.46, 0.98, 0.24];
const EXP_COL_ACID_LIME: RgbColor = [0.76, 1.0, 0.42];
const EXP_COL_HULK_SMOKE: RgbColor = [0.18, 0.2, 0.24];
const EXP_COL_EMBER_ORANGE: RgbColor = [1.0, 0.56, 0.14];
const EXP_COL_EMBER_PINK: RgbColor = [1.0, 0.28, 0.68];
/**
 * Catenary vertex budget: 4 ribbon vertices per segment, 4 segments per span once a map holds more
 * than 220 spans (6 below that, which still fits), for every span the map may hold.
 */
const CATENARY_VERT_BUDGET = CATENARY_LINK_CAP * 4 * 4;
/** Track marker posts: two ribbons (8 vertices) each, for up to 256 posts. */
const TRACK_MARKER_VERT_BUDGET = 256 * 8;

function encodeExpansionObjectId(index: number): number {
  const slot = 1 + ((index + 170) % 254);
  return slot / 255.0;
}

function hash01(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export class ExpansionRenderer {
  gl: WebGL2RenderingContext;
  renderer: ExpansionRendererHost | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  modelLib: any;
  models: Record<string, NormalizedExpansionModel>;
  private _ownedMeshes: GpuMesh[];
  private _ownedPrograms: WebGLProgram[];
  programs: Record<string, WebGLProgram>;
  initialized: boolean;
  private _modelMat: Float32Array;
  private _localPartMat: Float32Array;
  private _worldPartMat: Float32Array;
  private _tmpMatA: Float32Array;
  private _tmpMatB: Float32Array;
  private _tmpMatC: Float32Array;
  private _normalMat: Float32Array;
  fxBatch: DynamicBufferState | null;
  private _fxVerts: Float32Array;
  private _fxIndices: Uint32Array;
  private _fxVertCount: number;
  private _fxIndexCount: number;
  private _useRendererFx: boolean;
  private _particles: ExpansionParticle[];
  private _particleFree: ExpansionParticle[];
  private _particleCursor: number;
  private _lastTime: number | null;
  private _emitAccum: number;
  private _rngState: number;
  private _drawItemsPool: ExpansionDrawItem[];
  private _drawItemsActive: ExpansionDrawItem[];
  private _collectedSeq: number;
  private _collectedSim: unknown;
  private _partBatches: Map<NormalizedExpansionPart, SharedPartBatch<NormalizedExpansionPart>>;
  private _activeShadowBatches: SharedPartBatch<NormalizedExpansionPart>[];
  private _activeGbufBatches: SharedPartBatch<NormalizedExpansionPart>[];
  private _fallbackShadowParts: { part: NormalizedExpansionPart; worldMat: Float32Array }[];
  private _fallbackGbufParts: { item: ExpansionDrawItem; part: NormalizedExpansionPart; worldMat: Float32Array }[];
  private _worldPartMatsScratch: Float32Array[];
  private _markedObjects: Set<object>;
  private _coveredBridgeIds: Set<string | number>;
  private _coveredChokeIds: Set<string | number>;
  private _coveredLeakIds: Set<string | number>;
  private _coveredLeakCoords: Array<{ x: number; z: number }>;
  private _focusScratch: { hovered: boolean; selected: boolean };
  private _maglevTrackCache: {
    key: string;
    model: NormalizedExpansionModel;
    gpuMesh: GpuMesh;
  } | null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(gl: WebGL2RenderingContext, renderer: ExpansionRendererHost | null = null, modelLib: any = null) {
    this.gl = gl;
    this.renderer = renderer;
    this.modelLib = modelLib;

    this.models = {};
    this._ownedMeshes = [];
    this._ownedPrograms = [];
    this.programs = {};
    this.initialized = false;

    this._modelMat = Mat4.create();
    this._localPartMat = Mat4.create();
    this._worldPartMat = Mat4.create();
    this._tmpMatA = Mat4.create();
    this._tmpMatB = Mat4.create();
    this._tmpMatC = Mat4.create();
    this._normalMat = new Float32Array(9);

    this.fxBatch = null;
    this._fxVerts = new Float32Array(16384 * VERTEX_STRIDE_FLOATS);
    this._fxIndices = new Uint32Array(49152);
    this._fxVertCount = 0;
    this._fxIndexCount = 0;
    this._useRendererFx = false;

    this._particles = [];
    this._particleFree = [];
    this._particleCursor = 0;
    this._lastTime = null;
    this._emitAccum = 0;
    this._rngState = 0x7a2b51d9;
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
    this._markedObjects = new Set();
    this._coveredBridgeIds = new Set();
    this._coveredChokeIds = new Set();
    this._coveredLeakIds = new Set();
    this._coveredLeakCoords = [];
    this._focusScratch = { hovered: false, selected: false };
    this._maglevTrackCache = null;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _ensureMaglevTrackModel(sim: any): NormalizedExpansionModel | null {
    const gl = this.gl;
    if (!gl) return null;
    const rawRoute = sim?.worldMechanics?.maglevRoute || sim?.maglevRoute || sim?.map?.maglevRoute || [];
    if (!Array.isArray(rawRoute) || rawRoute.length < 2) {
      if (this._maglevTrackCache) {
        destroyMesh(gl, this._maglevTrackCache.gpuMesh);
        this._maglevTrackCache = null;
      }
      return null;
    }

    const waypoints: Array<{ x: number; z: number }> = [];
    for (let i = 0; i < rawRoute.length; i++) {
      const pt = rawRoute[i];
      if (!pt) continue;
      if (Array.isArray(pt)) {
        const a = Number(pt[0]);
        const b = Number(pt[1]);
        if (Number.isFinite(a) && Number.isFinite(b)) {
          waypoints.push(
            a < MAP_SIZE && b < MAP_SIZE ? { x: (a + 0.5) * TILE_SIZE, z: (b + 0.5) * TILE_SIZE } : { x: a, z: b }
          );
        }
      } else {
        const wx = pt.x ?? pt.wx ?? (pt.tx !== undefined ? (pt.tx + 0.5) * TILE_SIZE : NaN);
        const wz = pt.z ?? pt.wz ?? (pt.tz !== undefined ? (pt.tz + 0.5) * TILE_SIZE : NaN);
        if (Number.isFinite(wx) && Number.isFinite(wz)) waypoints.push({ x: wx, z: wz });
      }
    }
    if (waypoints.length < 2) return null;

    const key = `${sim?.map?.id || sim?.mapId || 'map'}:${waypoints.map((p) => `${Math.round(p.x)},${Math.round(p.z)}`).join(';')}`;
    if (this._maglevTrackCache?.key === key) {
      return this._maglevTrackCache.model;
    }

    if (this._maglevTrackCache) {
      destroyMesh(gl, this._maglevTrackCache.gpuMesh);
      this._maglevTrackCache = null;
    }

    const spline = buildFilletedMaglevPath(waypoints, 8.0, 8);
    if (spline.points.length < 3 || spline.totalLen <= 1) return null;

    const stepCount = Math.max(48, Math.min(340, Math.round(spline.totalLen / 2.6)));
    const rings: Array<{ x: number; z: number; y: number; groundY: number; rx: number; rz: number; yaw: number }> = [];
    for (let i = 0; i < stepCount; i++) {
      const d = (i / stepCount) * spline.totalLen;
      const s = sampleClosedPath(spline, d);
      const sPrev = sampleClosedPath(spline, d - 1.5);
      const sNext = sampleClosedPath(spline, d + 1.5);
      const avgGround =
        (this._sampleHeight(sim, sPrev.x, sPrev.z) +
          this._sampleHeight(sim, s.x, s.z) +
          this._sampleHeight(sim, sNext.x, sNext.z)) /
        3.0;
      const groundY = this._sampleHeight(sim, s.x, s.z);
      const baseDeckY = Math.max(groundY + 0.68, avgGround + 0.82);
      const deckY = computeMaglevBridgeClearanceY(sim, s.x, s.z, baseDeckY);
      const fx = Math.sin(s.yaw);
      const fz = Math.cos(s.yaw);
      rings.push({ x: s.x, z: s.z, y: deckY, groundY, rx: fz, rz: -fx, yaw: s.yaw });
    }

    const mb = new MeshBuilder();
    const steelMat = { color: PALETTE.metal.deepSteel, specHatch: 0.72, emissive: 0.0, factionMask: 0.0 };
    const gunmetalMat = { color: PALETTE.metal.gunmetal, specHatch: 0.62, emissive: 0.0, factionMask: 0.0 };
    const padMat = { color: PALETTE.terrain.concrete, specHatch: 0.15, emissive: 0.0, factionMask: 0.0 };
    const spineMat = { color: PALETTE.terrain.asphalt, specHatch: 0.18, emissive: 0.0, factionMask: 0.0 };
    const cyanRailMat = { color: PALETTE.vitrix.voltaicMid, specHatch: 0.85, emissive: 1.38, factionMask: 0.0 };
    const coilMat = { color: [0.16, 0.72, 0.92] as const, specHatch: 0.75, emissive: 0.95, factionMask: 0.0 };

    const ptAt = (
      r: { x: number; z: number; y: number; rx: number; rz: number },
      hw: number,
      dy: number
    ): [number, number, number] => [r.x + r.rx * hw, r.y + dy, r.z + r.rz * hw];

    for (let i = 0; i < stepCount; i++) {
      const a = rings[i];
      const b = rings[(i + 1) % stepCount];
      const midRx = (a.rx + b.rx) * 0.5;
      const midRz = (a.rz + b.rz) * 0.5;

      // 1. Continuous elevated beveled viaduct deck & girder spine
      mb.addQuad(ptAt(a, -0.94, 0), ptAt(a, 0.94, 0), ptAt(b, 0.94, 0), ptAt(b, -0.94, 0), steelMat, [0, 1, 0]);
      mb.addQuad(
        ptAt(a, -0.66, -0.36),
        ptAt(a, 0.66, -0.36),
        ptAt(b, 0.66, -0.36),
        ptAt(b, -0.66, -0.36),
        spineMat,
        [0, -1, 0]
      );
      mb.addQuad(ptAt(a, 0.94, 0), ptAt(a, 0.66, -0.36), ptAt(b, 0.66, -0.36), ptAt(b, 0.94, 0), gunmetalMat, [
        midRx,
        -0.45,
        midRz,
      ]);
      mb.addQuad(ptAt(a, -0.94, 0), ptAt(a, -0.66, -0.36), ptAt(b, -0.66, -0.36), ptAt(b, -0.94, 0), gunmetalMat, [
        -midRx,
        -0.45,
        -midRz,
      ]);

      // 2. Twin raised metallic guide-rails + bright glowing cyan magnetic levitation strips
      for (const side of [-1, 1]) {
        const inner = side * 0.74;
        const outer = side * 0.98;
        const nSide: [number, number, number] = [midRx * side, 0, midRz * side];
        const nIn: [number, number, number] = [-midRx * side, 0, -midRz * side];
        // Metal rail wall
        mb.addQuad(
          ptAt(a, outer, 0),
          ptAt(a, outer, 0.24),
          ptAt(b, outer, 0.24),
          ptAt(b, outer, 0),
          gunmetalMat,
          nSide
        );
        mb.addQuad(ptAt(a, inner, 0), ptAt(a, inner, 0.24), ptAt(b, inner, 0.24), ptAt(b, inner, 0), gunmetalMat, nIn);
        mb.addQuad(
          ptAt(a, inner, 0.24),
          ptAt(a, outer, 0.24),
          ptAt(b, outer, 0.24),
          ptAt(b, inner, 0.24),
          steelMat,
          [0, 1, 0]
        );
        // Glowing cyan levitation conductor ribbon along top/inner edge of each rail
        const gIn = side * 0.76;
        const gOut = side * 0.92;
        mb.addQuad(
          ptAt(a, gIn, 0.29),
          ptAt(a, gOut, 0.29),
          ptAt(b, gOut, 0.29),
          ptAt(b, gIn, 0.29),
          cyanRailMat,
          [0, 1, 0]
        );
        mb.addQuad(
          ptAt(a, gOut, 0.24),
          ptAt(a, gOut, 0.29),
          ptAt(b, gOut, 0.29),
          ptAt(b, gOut, 0.24),
          cyanRailMat,
          nSide
        );
        mb.addQuad(ptAt(a, gIn, 0.24), ptAt(a, gIn, 0.29), ptAt(b, gIn, 0.29), ptAt(b, gIn, 0.24), cyanRailMat, nIn);
      }

      // 3. Central recessed linear-induction coil track & periodic architectural support piers
      mb.addQuad(
        ptAt(a, -0.24, 0.04),
        ptAt(a, 0.24, 0.04),
        ptAt(b, 0.24, 0.04),
        ptAt(b, -0.24, 0.04),
        spineMat,
        [0, 1, 0]
      );
      mb.addBox(a.x, a.y + 0.07, a.z, 1.38, 0.07, 0.28, { ...gunmetalMat, rot: [0, a.yaw, 0] });
      mb.addBox(a.x, a.y + 0.09, a.z, 0.42, 0.08, 0.16, { ...coilMat, rot: [0, a.yaw, 0] });

      if (i % 4 === 0) {
        const pierTop = a.y - 0.32;
        const pierBot = a.groundY - 0.55;
        const pierH = Math.max(0.6, pierTop - pierBot);
        const pierMidY = pierBot + pierH * 0.5;
        mb.addBeveledBox(a.x, pierMidY, a.z, 0.72, pierH, 0.72, 0.06, { ...padMat, rot: [0, a.yaw, 0] });
        mb.addBeveledBox(a.x, pierTop - 0.1, a.z, 1.48, 0.22, 0.82, 0.04, { ...steelMat, rot: [0, a.yaw, 0] });
        mb.addBox(a.x, pierTop - 0.1, a.z, 1.52, 0.06, 0.18, { ...cyanRailMat, rot: [0, a.yaw, 0] });
      }
    }

    const built = mb.build();
    if (!built || built.vertexCount === 0 || built.indices.length === 0) return null;
    const gpuMesh = uploadMesh(gl, built);
    const model: NormalizedExpansionModel = {
      parts: [
        {
          vao: gpuMesh.vao,
          vbo: gpuMesh.vbo,
          ebo: gpuMesh.ebo,
          indexCount: gpuMesh.indexCount,
          vertexCount: gpuMesh.vertexCount,
          indexType: gpuMesh.indexType,
          vertices: built.vertices,
          role: 'body',
          pivot: [0, 0, 0],
          parent: null,
        },
      ],
    };
    this._maglevTrackCache = { key, model, gpuMesh };
    return model;
  }

  getProgramSpecs(): ExpansionProgramSpec[] {
    return [
      { key: 'shadowDepth', vs: SHADOW_DEPTH_VS, fs: SHADOW_DEPTH_FS },
      { key: 'shadowMatrixInstanced', vs: SHADOW_MATRIX_INSTANCED_VS, fs: SHADOW_DEPTH_FS },
      { key: 'meshCel', vs: MESH_CEL_VS, fs: MESH_CEL_FS },
      { key: 'meshCelInstanced', vs: MESH_CEL_INSTANCED_VS, fs: MESH_CEL_INSTANCED_FS },
      { key: 'fxOverlay', vs: FX_OVERLAY_VS, fs: FX_OVERLAY_FS },
    ];
  }

  init(precompiledPrograms: Record<string, WebGLProgram | undefined> | null = null): this {
    if (this.initialized) return this;
    const gl = this.gl;

    // Normalize/upload expansion models
    this.setModelLibrary(this.modelLib);

    // Borrow programs from ComicRenderer/precompiledPrograms when available, else acquire via ShaderRegistry
    const rProgs = this.renderer?.programs || {};
    const ensureProgram = (key: string, vs: string, fs: string): void => {
      if (precompiledPrograms?.[key]) {
        this.programs[key] = precompiledPrograms[key];
      } else if (rProgs[key]) {
        this.programs[key] = rProgs[key];
      } else if (gl) {
        const prog = acquireProgram(gl, vs, fs);
        this.programs[key] = prog;
        this._ownedPrograms.push(prog);
      }
    };

    ensureProgram('shadowDepth', SHADOW_DEPTH_VS, SHADOW_DEPTH_FS);
    ensureProgram('shadowMatrixInstanced', SHADOW_MATRIX_INSTANCED_VS, SHADOW_DEPTH_FS);
    ensureProgram('meshCel', MESH_CEL_VS, MESH_CEL_FS);
    ensureProgram('meshCelInstanced', MESH_CEL_INSTANCED_VS, MESH_CEL_INSTANCED_FS);
    ensureProgram('fxOverlay', FX_OVERLAY_VS, FX_OVERLAY_FS);

    if (gl) {
      this.fxBatch = createDynamicBuffer(gl, 16384, 49152);
    }

    this.initialized = true;
    return this;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  setModelLibrary(modelLib: any): void {
    this.modelLib = modelLib;
    const source = modelLib?.expansion || modelLib || null;
    const cpuFallback = !source || !source.singularity_core ? buildExpansionModels() : null;
    const merged = cpuFallback ? { ...cpuFallback, ...(source || {}) } : source;

    this.models = {};
    if (!merged) return;

    for (const [key, item] of Object.entries(merged)) {
      if (!item) continue;
      if (
        key === 'buildings' ||
        key === 'units' ||
        key === 'buildingsByFaction' ||
        key === 'unitsByFaction' ||
        key === 'crystals' ||
        key === 'props' ||
        key === 'ambient' ||
        key === 'debris'
      ) {
        continue;
      }
      const norm = this._normalizeModel(item);
      if (norm) this.models[key] = norm;
    }

    if (!this.models.bridge_suspension_pylon) {
      const pylonModel = this._buildSuspensionPylonModel();
      if (pylonModel) this.models.bridge_suspension_pylon = pylonModel;
    }
  }

  private _buildSuspensionPylonModel(): NormalizedExpansionModel | null {
    const body = new MeshBuilder();
    const concrete = { color: PALETTE.terrain.concrete, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 };
    const gunmetal = { color: PALETTE.metal.gunmetal, specHatch: 0.65, emissive: 0.0, factionMask: 0.0 };
    const steel = { color: PALETTE.metal.deepSteel, specHatch: 0.75, emissive: 0.0, factionMask: 0.0 };
    const cyan = { color: PALETTE.vitrix.voltaicMid, specHatch: 0.6, emissive: 1.3, factionMask: 1.0 };
    const beacon = { color: PALETTE.fx.attackRed, specHatch: 0.4, emissive: 1.5, factionMask: 0.0 };

    for (const sx of [-2.68, 2.68]) {
      body.addBeveledBox(sx, -0.55, 0, 0.96, 1.35, 1.18, 0.06, concrete);
      body.addBeveledBox(sx, 2.65, 0, 0.54, 5.4, 0.72, 0.06, gunmetal);
      body.addBox(sx, 5.48, 0, 0.66, 0.28, 0.86, steel);
      body.addBox(sx, 5.82, 0, 0.36, 0.38, 0.44, gunmetal);
      body.addBox(sx, 6.12, 0, 0.18, 0.24, 0.18, beacon);
      body.addBox(sx + Math.sign(sx) * 0.29, 2.85, 0, 0.06, 4.4, 0.18, cyan);
    }
    body.addBox(0, 4.28, 0, 5.2, 0.36, 0.42, steel);
    body.addBox(0, 5.44, 0, 5.2, 0.42, 0.46, gunmetal);
    body.addBox(0, 5.44, 0.25, 4.4, 0.14, 0.05, cyan);
    body.addBox(0, 5.44, -0.25, 4.4, 0.14, 0.05, cyan);

    return this._normalizeModel({
      id: 'bridge_suspension_pylon',
      parts: { body: { mesh: body.build(), pivot: [0, 0, 0], parent: null } },
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _normalizeModel(item: any): NormalizedExpansionModel | null {
    if (!item) return null;
    const gl = this.gl;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const uploadPart = (role: string, part: any): NormalizedExpansionPart | null => {
      if (!part) return null;
      const rawMesh = part.mesh || part;
      let gpu = rawMesh;
      if (gl && !rawMesh.vao && rawMesh.vertices && rawMesh.indices) {
        gpu = uploadMesh(gl, rawMesh);
        this._ownedMeshes.push(gpu);
      }
      return {
        ...gpu,
        vertices: rawMesh.vertices || gpu.vertices || null,
        role: part.role || role,
        pivot: part.pivot || [0, 0, 0],
        parent: part.parent || null,
      };
    };

    if (Array.isArray(item.parts)) {
      const parts = item.parts
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((p: any, idx: number) => uploadPart(p.role || `part${idx}`, p))
        .filter((p: NormalizedExpansionPart | null): p is NormalizedExpansionPart => Boolean(p));
      return { ...item, parts };
    }
    if (item.parts && typeof item.parts === 'object') {
      const order: Record<string, number> = {
        body: 0,
        turret: 1,
        barrel: 2,
        legL: 3,
        legR: 4,
        ring: 5,
        ringInner: 6,
        dish: 7,
        crane: 8,
        radar: 9,
        turbine: 10,
        crystal: 11,
        holo: 12,
      };
      const entries = Object.entries(item.parts).sort((a, b) => (order[a[0]] ?? 99) - (order[b[0]] ?? 99));
      const parts = entries
        .map(([role, part]) => uploadPart(role, part))
        .filter((p): p is NormalizedExpansionPart => Boolean(p));
      return { ...item, parts };
    }
    if (item.vertices && item.indices) {
      const uploaded = uploadPart('body', item);
      return { ...item, parts: uploaded ? [uploaded] : [] };
    }
    return null;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getEnvironmentOverrides(sim: any): ExpansionEnvironmentOverrides {
    const dVis = sim?.disasters?.getVisualState?.() || sim?.disasters || null;
    if (!dVis) {
      return { disasterReentry: 0.0, ionStorm: 0.0, acidLevelOffset: 0.0 };
    }
    let reentry = 0.0;
    if (dVis.skyTint === 'reentry' || dVis.warning?.active || dVis.reentryActive || dVis.freighterPos) {
      reentry = clamp(dVis.reentryIntensity ?? (dVis.freighterPos ? 1.0 : 0.72), 0, 1.5);
    }
    let ionStorm = 0.0;
    if (dVis.ionStormActive || dVis.skyTint === 'ion') {
      ionStorm = clamp(dVis.ionIntensity ?? 0.9, 0, 1.5);
    }
    const acidLevelOffset = clamp(dVis.acidLevelOffset || 0.0, 0, 2.0);
    return { disasterReentry: reentry, ionStorm, acidLevelOffset };
  }

  private _rand(): number {
    let x = this._rngState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this._rngState = x;
    return ((x >>> 0) & 0x7fffffff) / 0x80000000;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _sampleHeight(sim: any, wx: number, wz: number): number {
    if (this.renderer && typeof this.renderer.sampleTerrainHeight === 'function') {
      return this.renderer.sampleTerrainHeight(wx, wz);
    }
    if (sim?.map?.getHeightAtWorld) return sim.map.getHeightAtWorld(wx, wz);
    if (sim?.map?.getHeightAt) return sim.map.getHeightAt(wx, wz);
    const heights = sim?.map?.heights;
    if (!heights) return 0;
    const size = sim.map.size || MAP_SIZE;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, size - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, size - 1);
    return heights[tz * size + tx] || 0;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _isVisible(sim: any, wx: number, wz: number): boolean {
    if (this.renderer?.ignoreFog) return true;
    if (!sim?.fog) return true;
    if (typeof sim.fog.isWorldVisible === 'function') return sim.fog.isWorldVisible(wx, wz);
    return true;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _isExplored(sim: any, wx: number, wz: number): boolean {
    if (this.renderer?.ignoreFog) return true;
    if (!sim?.fog) return true;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
    if (typeof sim.fog.isExplored === 'function') return sim.fog.isExplored(tx, tz);
    if (typeof sim.fog.isWorldVisible === 'function') return sim.fog.isWorldVisible(wx, wz);
    return true;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _getTeamColors(sim: any, teamId: number | null | undefined): ExpansionTeamColors {
    if (teamId === undefined || teamId === null || teamId < 0) {
      if (teamId === -2) {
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
    if (this.renderer && typeof this.renderer._getEntityTeamColors === 'function') {
      return this.renderer._getEntityTeamColors(sim, { team: teamId });
    }
    const tc = getTeamColor(teamId);
    return {
      primary: tc.primary,
      secondary: tc.secondary,
      accent: tc.accent,
    };
  }

  private _computeNormalMat3(m: Float32Array): Float32Array {
    if (this.renderer && typeof this.renderer._computeNormalMat3 === 'function') {
      return this.renderer._computeNormalMat3(m);
    }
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
      this._normalMat.set([1, 0, 0, 0, 1, 0, 0, 0, 1]);
      return this._normalMat;
    }
    det = 1.0 / det;
    const out = this._normalMat;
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

  private _computeCullBounds(camera: ExpansionCameraLike | null): {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  } {
    if (this.renderer?._ambientCullBounds && !camera) {
      return this.renderer._ambientCullBounds;
    }
    if (this.renderer && typeof this.renderer._computeAmbientCullBounds === 'function') {
      return this.renderer._computeAmbientCullBounds(camera);
    }
    const cx = camera?.targetX ?? MAP_SIZE * TILE_SIZE * 0.5;
    const cz = camera?.targetZ ?? MAP_SIZE * TILE_SIZE * 0.5;
    const span = Math.max(58.0, (camera?.height || 44.0) * 1.65);
    return { minX: cx - span, maxX: cx + span, minZ: cz - span, maxZ: cz + span };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _bindLightingUniforms(
    program: WebGLProgram,
    camera: ExpansionCameraLike | null,
    time: number,
    sim: any
  ): void {
    const gl = this.gl;
    const u = program._uniforms ?? {};
    if (this.renderer && typeof this.renderer._bindCommonLightingUniforms === 'function') {
      this.renderer._bindCommonLightingUniforms(program, camera, time);
    } else {
      if (u.uViewProj && camera?.viewProj) gl.uniformMatrix4fv(u.uViewProj, false, camera.viewProj);
      if (u.uView && camera?.view) gl.uniformMatrix4fv(u.uView, false, camera.view);
      if (u.uCameraPos && camera?.eye) gl.uniform3fv(u.uCameraPos, camera.eye);
      if (u.uSunDir) gl.uniform3f(u.uSunDir, 0.58, 0.72, 0.38);
      if (u.uSunColor) gl.uniform3fv(u.uSunColor, PALETTE.sunLight);
      if (u.uSkyAmbient) gl.uniform3fv(u.uSkyAmbient, PALETTE.skyAmbient);
      if (u.uShadowTint) gl.uniform3fv(u.uShadowTint, PALETTE.shadowTint);
      if (u.uInkColor) gl.uniform3fv(u.uInkColor, this.renderer?.inkColor || PALETTE.ink);
      if (u.uFogExploredTint) gl.uniform3fv(u.uFogExploredTint, PALETTE.fogExploredTint);
      if (u.uHazeColor) gl.uniform3fv(u.uHazeColor, PALETTE.haze);
      if (u.uMapWorldSize) gl.uniform1f(u.uMapWorldSize, MAP_SIZE * TILE_SIZE);
      if (u.uIgnoreFog) gl.uniform1f(u.uIgnoreFog, 1.0);
      if (u.uTime) gl.uniform1f(u.uTime, time);
      if (u.uShadowEnabled) gl.uniform1f(u.uShadowEnabled, 0.0);
    }
    const env = this.getEnvironmentOverrides(sim);
    if (u.uDisasterReentry) gl.uniform1f(u.uDisasterReentry, env.disasterReentry);
    if (u.uIonStorm) gl.uniform1f(u.uIonStorm, env.ionStorm);
    if (u.uAcidLevelOffset) gl.uniform1f(u.uAcidLevelOffset, env.acidLevelOffset);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _collectDrawItems(sim: any, ctx: ExpansionRenderContext): ExpansionDrawItem[] {
    const frameSeq = this.renderer?._frameRenderSeq;
    if (typeof frameSeq === 'number' && frameSeq > 0 && this._collectedSeq === frameSeq && this._collectedSim === sim) {
      return this._drawItemsActive;
    }

    const time = ctx?.time ?? sim?.time ?? 0;
    const alpha = ctx?.alpha ?? 1;
    const camera = ctx?.camera || null;
    const camBounds =
      this.renderer?._ambientCullBounds || (camera ? this._computeCullBounds(camera) : ctx?.bounds) || EXP_INF_BOUNDS;
    const shadowBounds = ctx?.bounds || this.renderer?._shadowCullBounds || camBounds;
    const minX = Math.min(camBounds.minX, shadowBounds.minX);
    const maxX = Math.max(camBounds.maxX, shadowBounds.maxX);
    const minZ = Math.min(camBounds.minZ, shadowBounds.minZ);
    const maxZ = Math.max(camBounds.maxZ, shadowBounds.maxZ);
    const inBounds = (wx: number, wz: number, pad = 6.0): boolean =>
      wx + pad >= minX && wx - pad <= maxX && wz + pad >= minZ && wz - pad <= maxZ;

    const items = (this._drawItemsActive ??= []);
    const pool = (this._drawItemsPool ??= []);
    items.length = 0;
    let poolIdx = 0;
    let objIdx = 1;

    const pushMesh = (modelKey: string, wx: number, wy: number, wz: number, opts: PushMeshOpts = {}): void => {
      const model = this.models[modelKey];
      if (!model || !model.parts || model.parts.length === 0) return;
      const pad = 12.0;
      const inCamera =
        wx + pad >= camBounds.minX &&
        wx - pad <= camBounds.maxX &&
        wz + pad >= camBounds.minZ &&
        wz - pad <= camBounds.maxZ;
      const castShadow = opts.castShadow !== false;
      const inShadow =
        castShadow &&
        wx + pad >= shadowBounds.minX &&
        wx - pad <= shadowBounds.maxX &&
        wz + pad >= shadowBounds.minZ &&
        wz - pad <= shadowBounds.maxZ;
      if (!inCamera && !inShadow) return;

      const sc = opts.scale ?? 1.0;
      const sx = Array.isArray(sc) ? sc[0] : (opts.sx ?? (sc as number));
      const sy = Array.isArray(sc) ? sc[1] : (opts.sy ?? (sc as number));
      const sz = Array.isArray(sc) ? sc[2] : (opts.sz ?? (sc as number));
      let item = pool[poolIdx];
      if (!item) {
        item = {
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
          factionColors: this._getTeamColors(sim, -1),
          emissiveBoost: 1.0,
          hitFlash: 0.0,
          buildProgress: 1.0,
          tint: EXP_DEFAULT_TINT,
          castShadow: true,
          inCamera: true,
          inShadow: true,
          entity: null,
          objectId: 0,
        };
        pool[poolIdx] = item;
      }
      poolIdx++;
      item.model = model;
      item.modelKey = modelKey;
      item.wx = wx;
      item.wy = wy;
      item.wz = wz;
      item.rx = opts.rx ?? 0;
      item.yaw = opts.yaw ?? 0;
      item.rz = opts.rz ?? 0;
      item.sx = sx;
      item.sy = sy;
      item.sz = sz;
      item.team = opts.team ?? -1;
      item.factionColors = opts.factionColors || this._getTeamColors(sim, item.team);
      item.emissiveBoost = opts.emissiveBoost ?? 1.0;
      item.hitFlash = opts.hitFlash ?? 0.0;
      item.buildProgress = opts.buildProgress ?? 1.0;
      item.tint = opts.tint || EXP_DEFAULT_TINT;
      item.castShadow = castShadow;
      item.inCamera = inCamera;
      item.inShadow = inShadow;
      item.entity = opts.entity || null;
      item.objectId = encodeExpansionObjectId(objIdx++);
      items.push(item);
    };

    // 1. Singularity Cores & Sockets
    const relics =
      sim?.relics?.relics || sim?.relics?.cores || sim?.relics?.items || (Array.isArray(sim?.relics) ? sim.relics : []);
    for (let i = 0; i < relics.length; i++) {
      const r = relics[i];
      if (!r) continue;
      let wx = r.x ?? r.wx ?? 0;
      let wz = r.z ?? r.wz ?? 0;
      let wy = this._sampleHeight(sim, wx, wz);

      if (r.carrierId != null) {
        const carrier = (sim?.units || []).find((u: any) => u && u.id === r.carrierId && u.hp > 0);
        if (carrier) {
          wx = lerp(carrier.prevX ?? carrier.x, carrier.x, alpha);
          wz = lerp(carrier.prevZ ?? carrier.z, carrier.z, alpha);
          wy = (carrier.y ?? this._sampleHeight(sim, wx, wz)) + 1.85;
        } else {
          wy += 1.85;
        }
        if (inBounds(wx, wz, 8.0)) {
          pushMesh('singularity_core', wx, wy + Math.sin(time * 3.4 + i) * 0.14, wz, {
            scale: 0.56,
            yaw: time * 0.9,
            team: r.carrierTeam ?? carrier?.team ?? -1,
            emissiveBoost: 1.45,
            entity: r,
          });
        }
      } else if (r.socketBuildingId != null) {
        const b =
          sim?.buildingById?.get?.(r.socketBuildingId) ??
          (sim?.buildings || []).find((bd: any) => bd && bd.id === r.socketBuildingId && bd.hp > 0);
        const aliveB = b && b.hp > 0 ? b : null;
        if (aliveB) {
          wx = aliveB.x ?? wx;
          wz = aliveB.z ?? wz;
          wy = (aliveB.y ?? this._sampleHeight(sim, wx, wz)) + 3.4;
        } else {
          wy += 3.0;
        }
        if (inBounds(wx, wz, 8.0) && (r.exposed || this._isExplored(sim, wx, wz))) {
          pushMesh('singularity_core', wx, wy + Math.sin(time * 2.5 + i) * 0.12, wz, {
            scale: 0.68,
            yaw: time * 0.65,
            team: r.socketTeam ?? aliveB?.team ?? -1,
            emissiveBoost: 1.5,
            entity: r,
          });
        }
      } else {
        if (inBounds(wx, wz, 8.0) && (r.exposed || this._isExplored(sim, wx, wz))) {
          pushMesh('core_socket_ring', wx, wy, wz, { scale: 1.0, team: -1, emissiveBoost: 1.1 });
          pushMesh('singularity_core', wx, wy + 0.25 + Math.sin(time * 2.6 + i) * 0.14, wz, {
            scale: 1.0,
            yaw: time * 0.5,
            team: -1,
            emissiveBoost: 1.35,
            entity: r,
          });
        }
      }
    }

    // 2. Supply Caches & Orbital Drop Pods
    const localTeam = sim?.localTeam ?? 0;
    const ignoreFog = Boolean(this.renderer?.ignoreFog);
    const caches = sim?.caches?.caches || sim?.caches?.items || sim?.supplyCaches || [];
    for (let i = 0; i < caches.length; i++) {
      const c = caches[i];
      if (!c) continue;
      const wx = c.x ?? c.wx ?? 0;
      const wz = c.z ?? c.wz ?? 0;
      if (!inBounds(wx, wz, 6.0)) continue;
      if (!this._isExplored(sim, wx, wz) && !c.falling) continue;
      const memCache = getRememberedCache(sim, { ...c, x: wx, z: wz }, localTeam, ignoreFog);
      if (memCache.collected || c.consumed) continue;

      const groundY = this._sampleHeight(sim, wx, wz);
      const isFalling = Boolean(c.falling || (c.fallProgress !== undefined && c.fallProgress < 1.0));
      if (isFalling) {
        const prog = clamp(c.fallProgress ?? 0.5, 0, 1);
        const dropY = groundY + (1.0 - prog) * 34.0;
        pushMesh('supply_drop_pod', wx, dropY, wz, {
          scale: 1.0,
          yaw: c.yaw ?? i * 1.1,
          emissiveBoost: 1.65,
        });
      } else {
        const modelMap: Record<string, string> = {
          alloy_pallet: 'alloy_pallet',
          vitrix_canister: 'vitrix_canister',
          nano_kit: 'nano_kit',
          combat_chip: 'combat_chip',
        };
        const mKey = modelMap[c.type] || 'supply_drop_pod';
        pushMesh(mKey, wx, groundY, wz, {
          scale: 1.0,
          yaw: c.yaw ?? i * 0.9,
          emissiveBoost: c.decoyArmed ? 1.2 + 0.8 * Math.sin(time * 18) : 1.15,
        });
      }
    }

    // 3. Guarded Corporate Vaults & Neutral Rogue Guards
    const vaults = sim?.caches?.vaults || sim?.vaults || [];
    for (let i = 0; i < vaults.length; i++) {
      const v = vaults[i];
      if (!v) continue;
      const wx = v.x ?? v.wx ?? 0;
      const wz = v.z ?? v.wz ?? 0;
      if (!inBounds(wx, wz, 8.0) || !this._isExplored(sim, wx, wz)) continue;
      const wy = this._sampleHeight(sim, wx, wz);
      const memVault = getRememberedVault(sim, { ...v, x: wx, z: wz }, localTeam, ignoreFog);
      pushMesh('corporate_vault', wx, wy, wz, {
        yaw: v.yaw ?? 0,
        emissiveBoost: memVault.cracked || memVault.opened ? 0.15 : memVault.unlocked ? 1.5 : 1.15,
      });
    }

    const guards = sim?.caches?.guards || sim?.caches?.neutrals || sim?.neutralEntities || [];
    for (let i = 0; i < guards.length; i++) {
      const g = guards[i];
      if (!g || g.dead || (g.hp !== undefined && g.hp <= 0)) continue;
      const wx = lerp(g.prevX ?? g.x ?? g.wx ?? 0, g.x ?? g.wx ?? 0, alpha);
      const wz = lerp(g.prevZ ?? g.z ?? g.wz ?? 0, g.z ?? g.wz ?? 0, alpha);
      if (!inBounds(wx, wz, 6.0) || !this._isVisible(sim, wx, wz)) continue;
      const wy = g.y ?? this._sampleHeight(sim, wx, wz);
      const mKey = g.type === 'sentry_mech' ? 'sentry_mech' : 'rogue_turret';
      pushMesh(mKey, wx, wy, wz, {
        yaw: g.yaw ?? 0,
        team: -2,
        hitFlash: g.hitFlash || 0,
        emissiveBoost: 1.25,
        entity: g,
      });
    }

    const hideNewSceneRules = sim?.mutators?.sceneRules === false;

    // 4. Neutral/Capturable Tech Landmarks
    const landmarks =
      sim?.worldMechanics?.techLandmarks ||
      sim?.worldMechanics?.landmarks ||
      sim?.techLandmarks ||
      sim?.map?.techLandmarks ||
      [];
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      if (!lm || (hideNewSceneRules && isNewSceneRuleItem('techLandmark', lm))) continue;
      const wx = lm.x ?? lm.wx ?? ((lm.tx ?? 0) + 0.5) * TILE_SIZE;
      const wz = lm.z ?? lm.wz ?? ((lm.tz ?? 0) + 0.5) * TILE_SIZE;
      if (!inBounds(wx, wz, 9.0) || !this._isExplored(sim, wx, wz)) continue;
      const wy = lm.y ?? this._sampleHeight(sim, wx, wz);
      const owner = getRememberedTechLandmark(sim, { ...lm, x: wx, z: wz }, localTeam, ignoreFog).owner;
      const mKey = this.models[lm.type]
        ? lm.type
        : lm.type === 'substation' && this.models.geo_reactor
          ? 'geo_reactor'
          : 'overwatch_spire';
      pushMesh(mKey, wx, wy, wz, {
        yaw: lm.yaw ?? 0,
        team: owner,
        emissiveBoost: owner >= 0 ? 1.35 : 0.75,
        entity: lm,
      });
    }

    // 5. Sacred Resonators
    const sacredSites = sim?.worldMechanics?.sacredSites || sim?.sacredSites || sim?.map?.sacredSites || [];
    for (let i = 0; i < sacredSites.length; i++) {
      const sr = sacredSites[i];
      if (!sr) continue;
      const wx = sr.x ?? sr.wx ?? ((sr.tx ?? 0) + 0.5) * TILE_SIZE;
      const wz = sr.z ?? sr.wz ?? ((sr.tz ?? 0) + 0.5) * TILE_SIZE;
      if (!inBounds(wx, wz, 9.0) || !this._isExplored(sim, wx, wz)) continue;
      const wy = sr.y ?? this._sampleHeight(sim, wx, wz);
      const owner = getRememberedSacredSite(sim, { ...sr, x: wx, z: wz }, localTeam, ignoreFog).owner;
      pushMesh('sacred_resonator', wx, wy, wz, {
        yaw: sr.yaw ?? i * 0.7,
        team: owner,
        emissiveBoost: owner >= 0 ? 1.55 : 0.95,
        entity: sr,
      });
    }

    // 6. Garrison Strongpoints
    const garrisons = sim?.worldMechanics?.garrisons || sim?.garrisons || sim?.map?.garrisons || [];
    for (let i = 0; i < garrisons.length; i++) {
      const gs = garrisons[i];
      if (!gs || (hideNewSceneRules && isNewSceneRuleItem('garrison', gs))) continue;
      const wx = gs.x ?? gs.wx ?? ((gs.tx ?? 0) + 0.5) * TILE_SIZE;
      const wz = gs.z ?? gs.wz ?? ((gs.tz ?? 0) + 0.5) * TILE_SIZE;
      if (!inBounds(wx, wz, 8.0) || !this._isExplored(sim, wx, wz)) continue;
      const memG = getRememberedGarrison(sim, { ...gs, x: wx, z: wz }, localTeam, ignoreFog);
      if (memG.destroyed) continue;
      const wy = gs.y ?? this._sampleHeight(sim, wx, wz);
      const occ = memG.occupantsCount;
      const owner = occ > 0 ? memG.owner : -1;
      pushMesh('garrison_strongpoint', wx, wy, wz, {
        yaw: gs.yaw ?? 0,
        team: owner,
        emissiveBoost: occ > 0 ? 1.45 : 0.25,
        hitFlash: gs.hitFlash || 0,
        entity: gs,
      });
    }

    // 7. Collapsible Urban Chokes / Gantries
    const chokes =
      sim?.worldMechanics?.collapsibleChokes ||
      sim?.worldMechanics?.chokes ||
      sim?.collapsibleChokes ||
      sim?.map?.collapsibleChokes ||
      [];
    for (let i = 0; i < chokes.length; i++) {
      const ch = chokes[i];
      if (!ch || (hideNewSceneRules && isNewSceneRuleItem('choke', ch))) continue;
      const wx = ch.x ?? ch.wx ?? ((ch.tx ?? 0) + 0.5) * TILE_SIZE;
      const wz = ch.z ?? ch.wz ?? ((ch.tz ?? 0) + 0.5) * TILE_SIZE;
      const memChoke = getRememberedChoke(sim, { ...ch, x: wx, z: wz }, localTeam, ignoreFog);
      const collapsed = Boolean(ch.collapsed || memChoke.state === 'collapsed' || memChoke.hp <= 0);
      if (memChoke.state === 'cleared') continue;
      if (ch.kind === 'tunnel' && !collapsed) continue;
      if (!inBounds(wx, wz, 10.0) || !this._isExplored(sim, wx, wz)) continue;
      const wy = ch.y ?? this._sampleHeight(sim, wx, wz);
      const baseYaw = ch.yaw ?? (ch.axis === 'z' ? Math.PI * 0.5 : 0);
      if (collapsed) {
        pushMesh('collapsible_gantry', wx, wy - 1.15, wz, {
          rx: 0.92,
          yaw: baseYaw + 0.14,
          rz: 0.28,
          scale: [0.95, 0.72, 0.95],
          emissiveBoost: 0.18,
        });
      } else {
        pushMesh('collapsible_gantry', wx, wy, wz, {
          yaw: baseYaw,
          emissiveBoost: 1.25,
          hitFlash: ch.hitFlash || 0,
        });
      }
    }

    // 8. Futuristic Maglev Viaduct, Waystations & 3-Car Articulated Bullet Train
    const trackModel = this._ensureMaglevTrackModel(sim);
    if (trackModel) {
      let item = this._drawItemsPool[poolIdx];
      if (!item) {
        item = {
          model: trackModel,
          modelKey: 'maglev_viaduct',
          wx: 0,
          wy: 0,
          wz: 0,
          rx: 0,
          yaw: 0,
          rz: 0,
          sx: 1,
          sy: 1,
          sz: 1,
          team: -1,
          factionColors: this._getTeamColors(sim, -1),
          emissiveBoost: 1.25,
          hitFlash: 0,
          buildProgress: 1,
          tint: EXP_DEFAULT_TINT,
          castShadow: true,
          inCamera: true,
          inShadow: true,
          entity: null,
          objectId: 0,
        };
        this._drawItemsPool[poolIdx] = item;
      }
      poolIdx++;
      item.model = trackModel;
      item.modelKey = 'maglev_viaduct';
      item.wx = 0;
      item.wy = 0;
      item.wz = 0;
      item.rx = 0;
      item.yaw = 0;
      item.rz = 0;
      item.sx = 1;
      item.sy = 1;
      item.sz = 1;
      item.team = -1;
      item.factionColors = this._getTeamColors(sim, -1);
      item.emissiveBoost = 1.25;
      item.hitFlash = 0;
      item.buildProgress = 1;
      item.tint = EXP_DEFAULT_TINT;
      item.castShadow = true;
      item.inCamera = true;
      item.inShadow = true;
      item.entity = null;
      item.objectId = encodeExpansionObjectId(objIdx++);
      items.push(item);
    }

    const waystations =
      sim?.worldMechanics?.maglev?.waystations ||
      sim?.worldMechanics?.waystations ||
      sim?.waystations ||
      sim?.map?.waystations ||
      [];
    for (let i = 0; i < waystations.length; i++) {
      const ws = waystations[i];
      if (!ws) continue;
      const wx = ws.x ?? ws.wx ?? ((ws.tx ?? 0) + 0.5) * TILE_SIZE;
      const wz = ws.z ?? ws.wz ?? ((ws.tz ?? 0) + 0.5) * TILE_SIZE;
      if (!inBounds(wx, wz, 9.0) || !this._isExplored(sim, wx, wz)) continue;
      const wy = typeof ws.y === 'number' && Number.isFinite(ws.y) ? ws.y : this._sampleHeight(sim, wx, wz);
      const owner = getRememberedWaystation(sim, { ...ws, x: wx, z: wz }, localTeam, ignoreFog).owner;
      pushMesh('rail_waystation', wx, wy, wz, {
        yaw: ws.yaw ?? 0,
        team: owner,
        emissiveBoost: owner >= 0 ? 1.35 : 0.9,
      });
    }

    const train = sim?.worldMechanics?.maglev?.train || sim?.worldMechanics?.train || sim?.maglevTrain || null;
    if (train && sim?.worldMechanics?.maglev?.active !== false) {
      const tx = lerp(train.prevX ?? train.x ?? 0, train.x ?? 0, alpha);
      const tz = lerp(train.prevZ ?? train.z ?? 0, train.z ?? 0, alpha);
      const derailed = Boolean(train.derailed || train.state === 'derailed');
      if (inBounds(tx, tz, 16.0) && this._isVisible(sim, tx, tz)) {
        const baseTrainY = this._sampleHeight(sim, tx, tz) + (derailed ? 0.15 : 1.08);
        const ty = Math.max(train.y ?? 0, computeMaglevBridgeClearanceY(sim, tx, tz, baseTrainY));
        const yaw = train.yaw ?? 0;
        const derailedRoll = derailed ? 0.28 : 0;
        pushMesh('maglev_train', tx, ty, tz, {
          yaw,
          rz: derailedRoll,
          scale: 1.16,
          emissiveBoost: derailed ? 0.35 : 1.45,
          hitFlash: train.hitFlash || 0,
        });

        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        const cars = Array.isArray(train.cars) && train.cars.length > 0 ? train.cars : null;
        const carModel = this.models.maglev_car ? 'maglev_car' : 'maglev_train';
        for (let cIdx = 0; cIdx < 2; cIdx++) {
          const car = cars?.[cIdx];
          const cx = car ? car.x : tx - fx * ((cIdx + 1) * 4.7);
          const cz = car ? car.z : tz - fz * ((cIdx + 1) * 4.7);
          if (!this._isVisible(sim, cx, cz)) continue;
          const baseCarY = this._sampleHeight(sim, cx, cz) + (derailed ? 0.15 : 1.04);
          const cy = computeMaglevBridgeClearanceY(sim, cx, cz, baseCarY);
          const cYaw = car ? car.yaw : yaw;
          pushMesh(carModel, cx, cy, cz, {
            yaw: cYaw,
            rz: derailedRoll * (cIdx % 2 === 0 ? -0.7 : 0.8),
            scale: [1.08, 1.02, 1.02],
            emissiveBoost: derailed ? 0.25 : 1.28,
          });
        }
      }
    }

    // 9. Destructible & Holo Bridges + Kiosks
    const bridges =
      sim?.mutators?.bridges === false
        ? []
        : sim?.worldMechanics?.bridges || sim?.bridges || [...(sim?.map?.bridges || []), ...(sim?.map?.viaducts || [])];
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      if (!br) continue;
      const lenTiles = br.length || 6;
      const axis = br.axis || 'z';
      const wx = br.x ?? br.wx ?? ((br.tx ?? 0) + (axis === 'x' ? lenTiles * 0.5 : 0.5)) * TILE_SIZE;
      const wz = br.z ?? br.wz ?? ((br.tz ?? 0) + (axis === 'z' ? lenTiles * 0.5 : 0.5)) * TILE_SIZE;
      const lenWorld = lenTiles * TILE_SIZE;
      const memBr = getRememberedBridge(sim, { ...br, x: wx, z: wz }, localTeam, ignoreFog);
      const holoTeam = memBr.holoTeam >= 0 ? memBr.holoTeam : (br.owner ?? -1);

      if (inBounds(wx, wz, lenWorld * 0.65 + 6.0) && this._isExplored(sim, wx, wz)) {
        const yaw = Number.isFinite(br.yaw) ? br.yaw : axis === 'x' ? Math.PI * 0.5 : 0;
        const dx = Math.sin(yaw);
        const dz = Math.cos(yaw);
        const deckY = br.y ?? 0.22;

        if (memBr.state === 'destroyed') {
          // Abutment stubs at both banks
          for (const side of [-1, 1]) {
            const sx = wx + dx * side * (lenWorld * 0.5 - 0.9);
            const sz = wz + dz * side * (lenWorld * 0.5 - 0.9);
            pushMesh('bridge_span_solid', sx, deckY - 0.12, sz, {
              rx: side * 0.16,
              yaw,
              scale: [1.0, 1.0, 0.72],
              emissiveBoost: 0.25,
            });
          }
        } else {
          const spanModel = memBr.state === 'holo' ? 'bridge_span_holo' : 'bridge_span_solid';
          const count = Math.max(1, Math.round(lenWorld / 2.2));
          const segLen = lenWorld / count;
          const szScale = segLen / 2.2;
          for (let s = 0; s < count; s++) {
            const offset = -lenWorld * 0.5 + (s + 0.5) * segLen;
            pushMesh(spanModel, wx + dx * offset, deckY, wz + dz * offset, {
              yaw,
              scale: [1.0, 1.0, szScale],
              team: memBr.state === 'holo' ? holoTeam : -1,
              emissiveBoost: memBr.state === 'holo' ? 1.35 + 0.25 * Math.sin(time * 4.5 + s) : 0.85,
              castShadow: memBr.state !== 'holo',
            });
          }

          if (lenTiles >= 10) {
            const pylonOffsets =
              lenTiles >= 18 ? [-lenWorld * 0.28, 0, lenWorld * 0.28] : [-lenWorld * 0.24, lenWorld * 0.24];
            for (let pIdx = 0; pIdx < pylonOffsets.length; pIdx++) {
              const pOff = pylonOffsets[pIdx];
              pushMesh('bridge_suspension_pylon', wx + dx * pOff, deckY, wz + dz * pOff, {
                yaw,
                team: memBr.state === 'holo' ? holoTeam : -1,
                emissiveBoost: memBr.state === 'holo' ? 1.45 : 1.05,
                castShadow: memBr.state !== 'holo',
              });
            }
          }
        }
      }

      // Bridge Hack Kiosk
      const kx = br.kioskX ?? (br.kioskTx !== undefined ? (br.kioskTx + 0.5) * TILE_SIZE : null);
      const kz = br.kioskZ ?? (br.kioskTz !== undefined ? (br.kioskTz + 0.5) * TILE_SIZE : null);
      if (kx !== null && kz !== null && inBounds(kx, kz, 6.0) && this._isExplored(sim, kx, kz)) {
        const ky = this._sampleHeight(sim, kx, kz);
        pushMesh('bridge_kiosk', kx, ky, kz, {
          team: memBr.state === 'holo' ? holoTeam : -1,
          emissiveBoost: memBr.state === 'destroyed' ? 1.55 : 1.0,
        });
      }
    }

    // 10. Cataclysm: Descending Orbital Freighter & Persistent 3-Piece Crashed Hulks
    const dVis = sim?.disasters?.getVisualState?.() || sim?.disasters || null;
    if (dVis) {
      const fp = dVis.freighterPos || dVis.orbitalFreighter || null;
      if (fp && fp.x !== undefined && fp.z !== undefined) {
        const fy = fp.y ?? this._sampleHeight(sim, fp.x, fp.z) + 12.0;
        pushMesh('orbital_freighter', fp.x, fy, fp.z, {
          rx: fp.pitch ?? 0.65,
          yaw: fp.yaw ?? 0.65,
          rz: fp.roll ?? 0.14,
          scale: fp.scale ?? 5.5,
          emissiveBoost: 2.4,
        });
      }

      const rawHulks =
        dVis.crashedHulks ||
        dVis.hulks ||
        (dVis.crashedHulk ? (Array.isArray(dVis.crashedHulk) ? dVis.crashedHulk : [dVis.crashedHulk]) : []);
      for (let i = 0; i < rawHulks.length; i++) {
        const h = rawHulks[i];
        if (!h || h.scrapped || h.salvaged) continue;
        if (Array.isArray(h.pieces) && h.pieces.length > 0) {
          for (let pIdx = 0; pIdx < h.pieces.length; pIdx++) {
            const pc = h.pieces[pIdx];
            if (!pc) continue;
            const px = pc.x ?? pc.wx ?? h.x ?? 0;
            const pz = pc.z ?? pc.wz ?? h.z ?? 0;
            if (!inBounds(px, pz, 16.0)) continue;
            const mKey = this.models[pc.model || pc.type]
              ? pc.model || pc.type
              : pIdx === 0
                ? 'crashed_hulk_bow'
                : pIdx === 1
                  ? 'crashed_hulk_mid'
                  : 'crashed_hulk_stern';
            pushMesh(mKey, px, (pc.y ?? this._sampleHeight(sim, px, pz)) - 0.16, pz, {
              yaw: pc.yaw ?? h.yaw ?? 0,
              emissiveBoost: 1.4,
            });
          }
          continue;
        }
        const hx = h.x ?? h.wx ?? 0;
        const hz = h.z ?? h.wz ?? 0;
        if (!inBounds(hx, hz, 16.0)) continue;
        const yaw = h.yaw ?? 0.55 + i * 0.8;
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        const hyMid = h.y ?? this._sampleHeight(sim, hx, hz);
        const bowX = hx + fx * 4.4,
          bowZ = hz + fz * 4.4;
        const sternX = hx - fx * 4.5,
          sternZ = hz - fz * 4.5;

        pushMesh('crashed_hulk_stern', sternX, this._sampleHeight(sim, sternX, sternZ) - 0.15, sternZ, {
          yaw: yaw - 0.12,
          emissiveBoost: 1.35,
        });
        pushMesh('crashed_hulk_mid', hx, hyMid - 0.22, hz, {
          yaw: yaw + 0.08,
          emissiveBoost: 1.45,
        });
        pushMesh('crashed_hulk_bow', bowX, this._sampleHeight(sim, bowX, bowZ) - 0.12, bowZ, {
          yaw: yaw - 0.06,
          emissiveBoost: 1.35,
        });
      }
    }

    if (typeof frameSeq === 'number' && frameSeq > 0) {
      this._collectedSeq = frameSeq;
      this._collectedSim = sim;
    }
    return items;
  }

  private _computePartMatrix(
    out: Float32Array,
    parentMat: Float32Array,
    part: NormalizedExpansionPart,
    item: ExpansionDrawItem,
    time: number
  ): void {
    const role = part.role || 'body';
    const pivot = part.pivot || [0, 0, 0];
    let rx = 0,
      ry = 0,
      rz = 0;
    let tx = 0,
      ty = 0,
      tz = 0;
    const entity = item.entity;

    if (item.modelKey === 'singularity_core') {
      if (role === 'ring') {
        rx = time * 1.7;
        ry = time * 2.3;
      } else if (role === 'ringInner') {
        ry = -time * 2.9;
        rz = time * 1.4;
      }
    } else if (role === 'dish' || role === 'radar') {
      ry = time * (item.team >= 0 ? 1.35 : 0.45);
    } else if (role === 'turbine') {
      ry = time * (item.team >= 0 ? 4.2 : 1.1);
    } else if (role === 'crane') {
      tx = Math.sin(time * 1.3) * 0.75;
    } else if (role === 'crystal') {
      ry = time * 1.8;
      ty = Math.sin(time * 2.6) * 0.16;
    } else if (role === 'turret') {
      ry = (entity?.turretYaw ?? entity?.yaw ?? 0) - (entity?.yaw ?? 0);
    } else if (role === 'barrel') {
      tz = entity?.recoil ? -Math.abs(entity.recoil) * 0.5 : 0;
    } else if (role === 'legL') {
      rx = entity?.moving ? Math.sin(entity.walkPhase || time * 6) * 0.4 : 0;
    } else if (role === 'legR') {
      rx = entity?.moving ? -Math.sin(entity.walkPhase || time * 6) * 0.4 : 0;
    }

    const [px, py, pz] = pivot;
    if (part.parent && item.model?.parts) {
      const parentPart = item.model.parts.find((p) => p.role === part.parent);
      if (parentPart) {
        const pPivot = parentPart.pivot || [0, 0, 0];
        const pYaw = (entity?.turretYaw ?? entity?.yaw ?? 0) - (entity?.yaw ?? 0);
        Mat4.fromTRS(this._tmpMatA, pPivot[0], pPivot[1], pPivot[2], 0, pYaw, 0, 1, 1, 1);
        Mat4.fromTRS(this._tmpMatB, px + tx, py + ty, pz + tz, rx, ry, rz, 1, 1, 1);
        Mat4.multiply(this._tmpMatC, this._tmpMatA, this._tmpMatB);
        Mat4.multiply(out, parentMat, this._tmpMatC);
        return;
      }
    }

    if (px === 0 && py === 0 && pz === 0 && rx === 0 && ry === 0 && rz === 0 && tx === 0 && ty === 0 && tz === 0) {
      out.set(parentMat);
      return;
    }
    Mat4.fromTRS(this._localPartMat, px + tx, py + ty, pz + tz, rx, ry, rz, 1, 1, 1);
    Mat4.multiply(out, parentMat, this._localPartMat);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  renderShadow(sim: any, ctx: ExpansionRenderContext = {}): void {
    if (!this.initialized) this.init();
    const gl = this.gl;
    const smProg = this.programs.shadowMatrixInstanced;
    const fallbackProg = this.programs.shadowDepth;
    const canInstance = Boolean(smProg && canUseHardwareInstancing(gl));
    if (!gl || (!canInstance && !fallbackProg)) return;

    const items = this._collectDrawItems(sim, ctx);
    if (items.length === 0) return;
    const time = ctx.time ?? sim?.time ?? 0;

    this._activeShadowBatches.length = 0;
    this._fallbackShadowParts.length = 0;
    let fbIdx = 0;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item.castShadow || !item.inShadow) continue;
      Mat4.fromTRS(this._modelMat, item.wx, item.wy, item.wz, item.rx, item.yaw, item.rz, item.sx, item.sy, item.sz);
      const parts = item.model.parts;
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        if (!part?.indexCount) continue;
        this._computePartMatrix(this._worldPartMat, this._modelMat, part, item, time);
        const batch = canInstance ? getOrCreateSharedPartBatch(this._partBatches, part) : null;
        if (!batch) {
          if (part.vao) {
            let wm = this._worldPartMatsScratch[fbIdx];
            if (!wm) {
              wm = new Float32Array(16);
              this._worldPartMatsScratch[fbIdx] = wm;
            }
            wm.set(this._worldPartMat);
            fbIdx++;
            this._fallbackShadowParts.push({ part, worldMat: wm });
          }
          continue;
        }
        const idx = batch.shadowCount;
        const data = ensurePartShadowStorage(gl, batch, idx + 1);
        packPartShadowInstance(data, idx, this._worldPartMat);
        if (idx === 0) this._activeShadowBatches.push(batch);
        batch.shadowCount = idx + 1;
      }
    }

    const lightViewProj = this.renderer?._lightViewProj ?? ctx.lightViewProj;
    if (this._activeShadowBatches.length > 0 && smProg) {
      gl.useProgram(smProg);
      const su = smProg._uniforms ?? {};
      if (su.uLightViewProj && lightViewProj) {
        gl.uniformMatrix4fv(su.uLightViewProj, false, lightViewProj);
      }
      flushShadowPartBatches(gl, this._activeShadowBatches, this.renderer?._stats);
    }

    if (this._fallbackShadowParts.length > 0 && fallbackProg) {
      const u = fallbackProg._uniforms ?? {};
      gl.useProgram(fallbackProg);
      if (u.uLightViewProj && lightViewProj) {
        gl.uniformMatrix4fv(u.uLightViewProj, false, lightViewProj);
      }
      for (let f = 0; f < this._fallbackShadowParts.length; f++) {
        const entry = this._fallbackShadowParts[f];
        if (u.uModel) gl.uniformMatrix4fv(u.uModel, false, entry.worldMat);
        gl.bindVertexArray(entry.part.vao);
        gl.drawElements(gl.TRIANGLES, entry.part.indexCount, entry.part.indexType || gl.UNSIGNED_INT, 0);
        if (this.renderer?._stats) {
          this.renderer._stats.drawCalls++;
          this.renderer._stats.triangles += entry.part.indexCount / 3;
        }
      }
      this._fallbackShadowParts.length = 0;
      gl.bindVertexArray(null);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  renderGBuffer(sim: any, ctx: ExpansionRenderContext = {}): void {
    if (!this.initialized) this.init();
    const gl = this.gl;
    const iProg = this.programs.meshCelInstanced;
    const fallbackProg = this.programs.meshCel;
    const canInstance = Boolean(iProg && canUseHardwareInstancing(gl));
    if (!gl || (!canInstance && !fallbackProg)) return;

    const items = this._collectDrawItems(sim, ctx);
    if (items.length === 0) return;
    const time = ctx.time ?? sim?.time ?? 0;
    const camera = ctx.camera || null;
    const entitySnow = this.renderer?._envUniforms?.snow ? this.renderer._envUniforms.snow * 0.7 : 0.0;

    this._activeGbufBatches.length = 0;
    this._fallbackGbufParts.length = 0;
    let fbIdx = 0;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item.inCamera) continue;
      Mat4.fromTRS(this._modelMat, item.wx, item.wy, item.wz, item.rx, item.yaw, item.rz, item.sx, item.sy, item.sz);
      const fc = item.factionColors;
      const tint = item.tint;
      const parts = item.model.parts;
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        if (!part?.indexCount) continue;
        this._computePartMatrix(this._worldPartMat, this._modelMat, part, item, time);
        const batch = canInstance ? getOrCreateSharedPartBatch(this._partBatches, part) : null;
        if (!batch) {
          if (part.vao) {
            let wm = this._worldPartMatsScratch[fbIdx];
            if (!wm) {
              wm = new Float32Array(16);
              this._worldPartMatsScratch[fbIdx] = wm;
            }
            wm.set(this._worldPartMat);
            fbIdx++;
            this._fallbackGbufParts.push({ item, part, worldMat: wm });
          }
          continue;
        }
        const idx = batch.gbufCount;
        const data = ensurePartGbufStorage(gl, batch, idx + 1);
        packPartGbufInstance(
          data,
          idx,
          this._worldPartMat,
          fc.primary,
          item.objectId,
          fc.secondary,
          item.hitFlash,
          fc.accent,
          item.emissiveBoost,
          tint[0] ?? 1.0,
          tint[1] ?? 1.0,
          tint[2] ?? 1.0,
          item.buildProgress,
          0.0,
          0.0,
          0.0,
          0.0,
          entitySnow,
          0.0
        );
        if (idx === 0) this._activeGbufBatches.push(batch);
        batch.gbufCount = idx + 1;
      }
    }

    if (this._activeGbufBatches.length > 0 && iProg) {
      gl.useProgram(iProg);
      this._bindLightingUniforms(iProg, camera, time, sim);
      flushGbufPartBatches(gl, this._activeGbufBatches, this.renderer?._stats);
    }

    if (this._fallbackGbufParts.length > 0 && fallbackProg) {
      const u = fallbackProg._uniforms ?? {};
      gl.useProgram(fallbackProg);
      this._bindLightingUniforms(fallbackProg, camera, time, sim);
      if (u.uEntitySnow) gl.uniform1f(u.uEntitySnow, entitySnow);
      if (u.uVetRank) gl.uniform1f(u.uVetRank, 0.0);
      if (u.uVetTrimColor) gl.uniform3f(u.uVetTrimColor, 0.0, 0.0, 0.0);
      if (u.uStealthFade) gl.uniform1f(u.uStealthFade, 0.0);

      for (let f = 0; f < this._fallbackGbufParts.length; f++) {
        const entry = this._fallbackGbufParts[f];
        const item = entry.item;
        if (u.uObjectId) gl.uniform1f(u.uObjectId, item.objectId);
        if (u.uFactionPrimary) gl.uniform3fv(u.uFactionPrimary, item.factionColors.primary);
        if (u.uFactionSecondary) gl.uniform3fv(u.uFactionSecondary, item.factionColors.secondary);
        if (u.uFactionAccent) gl.uniform3fv(u.uFactionAccent, item.factionColors.accent);
        if (u.uHitFlash) gl.uniform1f(u.uHitFlash, item.hitFlash);
        if (u.uEmissiveBoost) gl.uniform1f(u.uEmissiveBoost, item.emissiveBoost);
        if (u.uBuildProgress) gl.uniform1f(u.uBuildProgress, item.buildProgress);
        if (u.uTint) gl.uniform3fv(u.uTint, item.tint);
        if (u.uModel) gl.uniformMatrix4fv(u.uModel, false, entry.worldMat);
        if (u.uNormalMat) gl.uniformMatrix3fv(u.uNormalMat, false, this._computeNormalMat3(entry.worldMat));
        gl.bindVertexArray(entry.part.vao);
        gl.drawElements(gl.TRIANGLES, entry.part.indexCount, entry.part.indexType || gl.UNSIGNED_INT, 0);
        if (this.renderer?._stats) {
          this.renderer._stats.drawCalls++;
          this.renderer._stats.triangles += entry.part.indexCount / 3;
        }
      }
      this._fallbackGbufParts.length = 0;
      gl.bindVertexArray(null);
    }
  }

  // ---- Dynamic FX Batch & Particle Pool ----

  private _ensureFxCapacity(extraVerts: number, extraIndices: number): void {
    if (this._fxVertCount + extraVerts > this._fxVerts.length / VERTEX_STRIDE_FLOATS) {
      const next = new Float32Array(this._fxVerts.length * 2);
      next.set(this._fxVerts);
      this._fxVerts = next;
    }
    if (this._fxIndexCount + extraIndices > this._fxIndices.length) {
      const next = new Uint32Array(this._fxIndices.length * 2);
      next.set(this._fxIndices);
      this._fxIndices = next;
    }
  }

  private _pushFxVert(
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
  ): number {
    const o = this._fxVertCount * VERTEX_STRIDE_FLOATS;
    const arr = this._fxVerts;
    arr[o] = x;
    arr[o + 1] = y;
    arr[o + 2] = z;
    arr[o + 3] = skipDepth;
    arr[o + 4] = paramY;
    arr[o + 5] = paramZ;
    arr[o + 6] = u;
    arr[o + 7] = v;
    arr[o + 8] = r;
    arr[o + 9] = g;
    arr[o + 10] = b;
    arr[o + 11] = emissive;
    arr[o + 12] = alpha;
    arr[o + 13] = mode;
    return this._fxVertCount++;
  }

  private _pushFxQuadRaw(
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
    col: RgbColor,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth = 0,
    paramY = 1,
    paramZ = 0
  ): void {
    if (this._useRendererFx && this.renderer?._pushFxQuadRaw) {
      this.renderer._pushFxQuadRaw(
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
      return;
    }
    if (this._useRendererFx && this.renderer?._pushFxQuad) {
      this.renderer._pushFxQuad(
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
    this._ensureFxCapacity(4, 6);
    const cr = col[0];
    const cg = col[1];
    const cb = col[2];
    const v0 = this._pushFxVert(x0, y0, z0, 0, 0, cr, cg, cb, emissive, alpha, mode, skipDepth, paramY, paramZ);
    const v1 = this._pushFxVert(x1, y1, z1, 1, 0, cr, cg, cb, emissive, alpha, mode, skipDepth, paramY, paramZ);
    const v2 = this._pushFxVert(x2, y2, z2, 1, 1, cr, cg, cb, emissive, alpha, mode, skipDepth, paramY, paramZ);
    const v3 = this._pushFxVert(x3, y3, z3, 0, 1, cr, cg, cb, emissive, alpha, mode, skipDepth, paramY, paramZ);
    const idx = this._fxIndices;
    idx[this._fxIndexCount++] = v0;
    idx[this._fxIndexCount++] = v1;
    idx[this._fxIndexCount++] = v2;
    idx[this._fxIndexCount++] = v0;
    idx[this._fxIndexCount++] = v2;
    idx[this._fxIndexCount++] = v3;
  }

  private _pushFxQuad(
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
    col: RgbColor,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth = 0,
    paramY = 1,
    paramZ = 0
  ): void {
    this._pushFxQuadRaw(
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
      col,
      emissive,
      alpha,
      mode,
      skipDepth,
      paramY,
      paramZ
    );
  }

  private _pushGroundLine(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    halfW: number,
    col: RgbColor,
    emissive: number,
    alpha: number,
    skipDepth = 0,
    mode = 0.0
  ): void {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz) || 1;
    const px = (-dz / len) * halfW;
    const pz = (dx / len) * halfW;
    this._pushFxQuadRaw(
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

  private _pushBeamRibbon(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    halfW: number,
    camera: ExpansionCameraLike | null,
    col: RgbColor,
    emissive: number,
    alpha: number,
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
    this._pushFxQuadRaw(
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
      0.0,
      skipDepth
    );
  }

  private _pushBillboard(
    cx: number,
    cy: number,
    cz: number,
    hw: number,
    hh: number,
    camera: ExpansionCameraLike | null,
    col: RgbColor,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth = 0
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
    this._pushFxQuadRaw(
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
      skipDepth
    );
  }

  private _pushVerticalColumn(
    cx: number,
    baseY: number,
    cz: number,
    height: number,
    halfW: number,
    camera: ExpansionCameraLike | null,
    col: RgbColor,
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
    this._pushFxQuadRaw(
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

  private _pushRing(
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    col: RgbColor,
    emissive: number,
    alpha: number,
    skipDepth = 0
  ): void {
    this._pushFxQuadRaw(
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
      3.0,
      skipDepth
    );
  }

  private _pushGroundGlyph(
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    col: RgbColor,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth = 0,
    paramY = 1,
    paramZ = 0
  ): void {
    this._pushFxQuadRaw(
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

  /** Per-type painted ground marking for a claimable or interactable object (see `render/siteMarkings.ts`). */
  private _pushSiteMarking(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    sim: any,
    cx: number,
    cy: number,
    cz: number,
    yaw: number,
    kind: SiteMarkingKind,
    state: SiteMarkingState
  ): void {
    emitSiteMarking(
      (x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, r, g, b, emissive, alpha, mode, skipDepth, paramY, paramZ) =>
        this._pushFxQuadRaw(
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
          [r, g, b],
          emissive,
          alpha,
          mode,
          skipDepth,
          paramY,
          paramZ
        ),
      cx,
      cy,
      cz,
      yaw,
      kind,
      state,
      (team) => this._getTeamColors(sim, team).primary
    );
  }

  private _emitPooledParticle(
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
    col: RgbColor,
    emissive: number,
    alpha: number,
    mode: number,
    cap: number
  ): void {
    let slot: ExpansionParticle;
    if (this._particles.length < cap) {
      slot = this._particleFree.pop() ?? {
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
      };
      this._particles.push(slot);
    } else {
      const idx = this._particleCursor % cap;
      this._particleCursor = (idx + 1) % cap;
      slot = this._particles[idx];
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
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _stepParticles(sim: any, dt: number): void {
    const pScale = clamp(this.renderer?.perfRelief?.particleScale ?? 1.0, 0.1, 1.0);
    const maxParticles = Math.max(24, Math.round(MAX_EXP_PARTICLES * pScale));
    while (this._particles.length > maxParticles) {
      const dropped = this._particles.pop();
      if (dropped) this._particleFree.push(dropped);
    }
    const emitInterval = 0.06 / Math.max(0.25, pScale);

    const dVis = sim?.disasters?.getVisualState?.() || sim?.disasters || null;
    if (dt > 0 && dVis) {
      this._emitAccum += dt;
      if (this._emitAccum >= emitInterval) {
        this._emitAccum = 0;

        // Descending freighter colossal plasma wake & smoke trail (scaled for 5.5x Dreadnought)
        const fp = dVis.freighterPos || dVis.orbitalFreighter || null;
        if (fp && fp.x !== undefined && fp.z !== undefined) {
          const fy = fp.y ?? this._sampleHeight(sim, fp.x, fp.z) + 12.0;
          const sc = fp.scale ?? 5.5;
          const yaw = fp.yaw ?? 0.65;
          const pitch = fp.pitch ?? 0.65;
          const bx = -Math.sin(yaw) * Math.cos(pitch);
          const by = Math.sin(pitch);
          const bz = -Math.cos(yaw) * Math.cos(pitch);
          const wingX = Math.cos(yaw);
          const wingZ = -Math.sin(yaw);
          const wakeCount = Math.max(2, Math.round(10 * pScale));
          for (let ex = 0; ex < wakeCount; ex++) {
            const smoke = ex < Math.max(1, Math.round(wakeCount * 0.4));
            const distBack = (0.8 + this._rand() * 11.0) * sc * 0.72;
            const lat = (this._rand() - 0.5) * 20.0;
            this._emitPooledParticle(
              fp.x + bx * distBack + wingX * lat + (this._rand() - 0.5) * 3.5,
              fy + by * distBack + (this._rand() - 0.5) * 5.0,
              fp.z + bz * distBack + wingZ * lat + (this._rand() - 0.5) * 3.5,
              bx * (11.0 + this._rand() * 9.0) + (this._rand() - 0.5) * 5.5,
              by * (11.0 + this._rand() * 9.0) + 1.5 + this._rand() * 3.5,
              bz * (11.0 + this._rand() * 9.0) + (this._rand() - 0.5) * 5.5,
              smoke ? 2.4 : 1.1,
              smoke ? 10.5 : 0.22,
              smoke ? 2.2 : 1.05,
              smoke ? 2.2 : 1.05,
              smoke ? EXP_COL_SMOKE_WARM : this._rand() > 0.35 ? EXP_COL_FLAME : EXP_COL_SPARK_WHITE,
              smoke ? 0.08 : 2.6,
              smoke ? 0.68 : 0.96,
              smoke ? 2.0 : 1.0,
              maxParticles
            );
          }
        }

        // Acid Surge bubbling geyser mist & corrosive droplets
        if (dVis.acidSurgeActive) {
          const cin = dVis.cinematic;
          const fallbackX = dVis.activeDisaster?.x ?? (sim?.map?.width ? sim.map.width * TILE_SIZE * 0.5 : 64);
          const fallbackZ = dVis.activeDisaster?.z ?? (sim?.map?.height ? sim.map.height * TILE_SIZE * 0.5 : 64);
          const isAcidCin = Boolean(cin?.active && (cin.type ?? cin.kind) === 'acid_surge');
          const fx = isAcidCin ? cin.focusX : fallbackX;
          const fz = isAcidCin ? cin.focusZ : fallbackZ;
          const acidCount = pScale < 0.5 ? 1 : 2;
          for (let ap = 0; ap < acidCount; ap++) {
            const ang = this._rand() * Math.PI * 2;
            const rad = this._rand() * 14.0;
            const px = fx + Math.cos(ang) * rad;
            const pz = fz + Math.sin(ang) * rad;
            const py = this._sampleHeight(sim, px, pz) + 0.2;
            this._emitPooledParticle(
              px,
              py,
              pz,
              (this._rand() - 0.5) * 1.4,
              1.8 + this._rand() * 2.6,
              (this._rand() - 0.5) * 1.4,
              0.45 + this._rand() * 0.55,
              2.1,
              1.4,
              1.4,
              this._rand() > 0.4 ? EXP_COL_ACID_GREEN : EXP_COL_ACID_LIME,
              1.9,
              0.78,
              1.0,
              maxParticles
            );
          }
        }

        // Persistent 3-piece crashed hulk billowing smoke & reactor embers
        const hulks =
          dVis.crashedHulks ||
          dVis.hulks ||
          (dVis.crashedHulk ? (Array.isArray(dVis.crashedHulk) ? dVis.crashedHulk : [dVis.crashedHulk]) : []);
        for (let i = 0; i < hulks.length; i++) {
          const h = hulks[i];
          if (!h || h.scrapped || h.salvaged) continue;
          const hx = h.x ?? h.wx ?? 0;
          const hz = h.z ?? h.wz ?? 0;
          const hy = h.y ?? this._sampleHeight(sim, hx, hz);
          if (pScale > 0.35 && this._rand() < 0.75 * pScale) {
            this._emitPooledParticle(
              hx + (this._rand() - 0.5) * 5.2,
              hy + 0.8 + this._rand() * 0.9,
              hz + (this._rand() - 0.5) * 5.2,
              (this._rand() - 0.5) * 0.9,
              1.8 + this._rand() * 1.6,
              (this._rand() - 0.5) * 0.9,
              0.75,
              3.1,
              2.2,
              2.2,
              EXP_COL_HULK_SMOKE,
              0.0,
              0.58,
              2.0,
              maxParticles
            );
          }
          if (this._rand() < 0.6 * pScale) {
            this._emitPooledParticle(
              hx + (this._rand() - 0.5) * 4.5,
              hy + 0.5,
              hz + (this._rand() - 0.5) * 4.5,
              (this._rand() - 0.5) * 2.2,
              2.8 + this._rand() * 3.4,
              (this._rand() - 0.5) * 2.2,
              0.18,
              0.06,
              1.1,
              1.1,
              this._rand() > 0.4 ? EXP_COL_EMBER_ORANGE : EXP_COL_EMBER_PINK,
              2.2,
              0.96,
              1.0,
              maxParticles
            );
          }
        }
      }
    }

    if (dt <= 0) return;
    for (let i = this._particles.length - 1; i >= 0; i--) {
      const p = this._particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        const last = this._particles.pop();
        if (i < this._particles.length && last) {
          this._particles[i] = last;
        }
        this._particleFree.push(p);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }
    if (this._particleCursor >= this._particles.length) {
      this._particleCursor = 0;
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _buildFxGeometry(sim: any, ctx: ExpansionRenderContext): void {
    const time = ctx?.time ?? sim?.time ?? 0;
    const alpha = ctx?.alpha ?? 1;
    const camera = ctx?.camera || null;
    const dt = this._lastTime !== null ? clamp(time - this._lastTime, 0, 0.05) : 0.016;
    this._lastTime = time;
    this._stepParticles(sim, ctx?.paused ? 0 : dt);

    const bounds = camera ? this._computeCullBounds(camera) : { minX: -1e9, maxX: 1e9, minZ: -1e9, maxZ: 1e9 };
    const { minX, maxX, minZ, maxZ } = bounds;
    const inBounds = (wx: number, wz: number, pad = 12.0): boolean =>
      wx + pad >= minX && wx - pad <= maxX && wz + pad >= minZ && wz - pad <= maxZ;

    // 1. Singularity Cores: Rotating diamond energy sigil + orbiting motes + tall holo-beacon
    const relics =
      sim?.relics?.relics || sim?.relics?.cores || sim?.relics?.items || (Array.isArray(sim?.relics) ? sim.relics : []);
    for (let i = 0; i < relics.length; i++) {
      const r = relics[i];
      if (!r) continue;
      let wx = r.x ?? r.wx ?? 0;
      let wz = r.z ?? r.wz ?? 0;
      if (r.carrierId != null) {
        const carrier = (sim?.units || []).find((u: any) => u && u.id === r.carrierId && u.hp > 0);
        if (carrier) {
          wx = lerp(carrier.prevX ?? carrier.x, carrier.x, alpha);
          wz = lerp(carrier.prevZ ?? carrier.z, carrier.z, alpha);
        }
        const wy = this._sampleHeight(sim, wx, wz) + 0.16;
        const pulse = 0.72 + 0.28 * Math.sin(time * 6.5 + i);
        const haloCol = [1.0, 0.84, 0.28];
        // Visible even in FoW (skipDepth = 1)
        this._pushGroundGlyph(wx, wy, wz, 2.55 * pulse, haloCol, 2.0, 0.95, 9.0, 1, 1.0, i * 1.3);
        this._pushVerticalColumn(wx, wy, wz, 24.0, 0.65 * pulse, camera, haloCol, 2.0, 0.48, 1);
        this._pushVerticalColumn(wx, wy, wz, 24.0, 0.28, camera, [1.0, 0.96, 0.78], 2.4, 0.76, 1);
        this._pushBillboard(
          wx,
          wy + 4.8 + Math.sin(time * 3.5) * 0.3,
          wz,
          0.95,
          0.95,
          camera,
          haloCol,
          2.3,
          0.95,
          1.0,
          1
        );
        for (let m = 0; m < 3; m++) {
          const ang = time * 2.6 + (m * Math.PI * 2) / 3 + i;
          const my = wy + 0.8 + ((time * 1.4 + m * 1.1) % 3.2);
          this._pushBillboard(
            wx + Math.cos(ang) * 1.35,
            my,
            wz + Math.sin(ang) * 1.35,
            0.26,
            0.26,
            camera,
            [0.45, 0.98, 1.0],
            2.2,
            0.88,
            1.0,
            1
          );
        }
      } else if (!r.socketBuildingId && (r.exposed || this._isExplored(sim, wx, wz))) {
        const wy = this._sampleHeight(sim, wx, wz) + 0.14;
        const pulse = 0.75 + 0.25 * Math.sin(time * 4.2 + i);
        const beaconCol = [1.0, 0.82, 0.3];
        const sd = r.exposed ? 1 : 0;
        // The ground stencil is the relic survey marking (section 5c); the beacon column stays.
        this._pushVerticalColumn(wx, wy, wz, 18.0, 0.45 * pulse, camera, beaconCol, 1.7, 0.36, sd);
        this._pushVerticalColumn(wx, wy, wz, 18.0, 0.18, camera, PALETTE.vitrix.voltaicCore, 2.1, 0.62, sd);
        for (let m = 0; m < 3; m++) {
          const ang = time * 1.85 + (m * Math.PI * 2) / 3 + i;
          const my = wy + 0.6 + ((time * 0.95 + m * 1.1) % 3.2);
          this._pushBillboard(
            wx + Math.cos(ang) * 1.25,
            my,
            wz + Math.sin(ang) * 1.25,
            0.22,
            0.22,
            camera,
            PALETTE.vitrix.voltaicCore,
            2.1,
            0.85,
            1.0,
            sd
          );
        }
      } else if (r.socketBuildingId != null && (r.exposed || this._isExplored(sim, wx, wz))) {
        const b = (sim?.buildings || []).find((bd: any) => bd && bd.id === r.socketBuildingId && bd.hp > 0);
        if (b) {
          wx = b.x ?? wx;
          wz = b.z ?? wz;
        }
        const wy = this._sampleHeight(sim, wx, wz) + 2.8;
        const tCol = this._getTeamColors(sim, r.socketTeam ?? b?.team ?? 0).secondary;
        this._pushVerticalColumn(wx, wy, wz, 14.0, 0.32, camera, tCol, 1.8, 0.42, 0);
      }
    }

    // 2. Supply Caches & Corporate Vaults
    const localTeam = sim?.localTeam ?? 0;
    const ignoreFog = Boolean(this.renderer?.ignoreFog);
    const caches = sim?.caches?.caches || sim?.caches?.items || sim?.supplyCaches || [];
    for (let i = 0; i < caches.length; i++) {
      const c = caches[i];
      if (!c) continue;
      const wx = c.x ?? c.wx ?? 0;
      const wz = c.z ?? c.wz ?? 0;
      if (!inBounds(wx, wz)) continue;
      const memCache = getRememberedCache(sim, { ...c, x: wx, z: wz }, localTeam, ignoreFog);
      if (memCache.collected || c.consumed) continue;
      const groundY = this._sampleHeight(sim, wx, wz) + 0.14;
      const isFalling = Boolean(c.falling || (c.fallProgress !== undefined && c.fallProgress < 1.0));
      if (isFalling) {
        const prog = clamp(c.fallProgress ?? 0.5, 0, 1);
        const dropY = groundY + (1.0 - prog) * 34.0;
        this._pushGroundGlyph(
          wx,
          groundY,
          wz,
          2.1 * (1.2 - prog * 0.4),
          [1.0, 0.58, 0.16],
          1.8,
          0.92,
          10.0,
          1,
          1.0,
          i * 0.9
        );
        this._pushBeamRibbon(wx, dropY + 1.2, wz, wx, dropY + 14.0, wz, 0.45, camera, [1.0, 0.52, 0.14], 2.0, 0.78, 0);
      } else if (this._isExplored(sim, wx, wz)) {
        const fxPal = getPalette().fx;
        const col = c.decoyArmed
          ? Math.sin(time * 18) > 0
            ? fxPal.attackRed
            : PALETTE.vitrix.voltaicCore
          : c.type === 'alloy_pallet'
            ? fxPal.gold
            : c.type === 'vitrix_canister' || c.type === 'nano_kit'
              ? PALETTE.vitrix.viridianCore
              : PALETTE.vitrix.voltaicCore;
        // Ground stencil: the cache drop-zone marking (section 5c); a small dim pip marks the crate.
        this._pushBillboard(
          wx,
          groundY + 1.35 + Math.sin(time * 3.5 + i) * 0.25,
          wz,
          0.24,
          0.24,
          camera,
          col,
          0.9,
          0.55,
          1.0,
          0
        );
      }
    }

    const vaults = sim?.caches?.vaults || sim?.vaults || [];
    for (let i = 0; i < vaults.length; i++) {
      const v = vaults[i];
      if (!v) continue;
      const wx = v.x ?? v.wx ?? 0;
      const wz = v.z ?? v.wz ?? 0;
      if (!inBounds(wx, wz) || !this._isExplored(sim, wx, wz)) continue;
      const memVault = getRememberedVault(sim, { ...v, x: wx, z: wz }, localTeam, ignoreFog);
      if (memVault.cracked || memVault.opened) continue;
      const wy = this._sampleHeight(sim, wx, wz) + 0.14;
      const locked = !memVault.unlocked;
      const fxPal = getPalette().fx;
      const col = locked ? fxPal.attackRed : fxPal.selectGreen;
      // Ground stencil: the vault security marking (section 5c); locked vaults keep four dim laser posts.
      if (locked) {
        for (let k = 0; k < 4; k++) {
          const ang = Math.PI * 0.25 + (k * Math.PI) / 2;
          this._pushVerticalColumn(
            wx + Math.cos(ang) * 3.8,
            wy,
            wz + Math.sin(ang) * 3.8,
            1.1,
            0.06,
            camera,
            col,
            1.1,
            0.32 + 0.06 * Math.sin(time * 2.0 + i),
            0
          );
        }
      }
    }

    const hideNewSceneRules = sim?.mutators?.sceneRules === false;

    // 3. Sacred Resonators & Garrison Banners / Muzzle Slits
    const landmarks =
      sim?.worldMechanics?.techLandmarks ||
      sim?.worldMechanics?.landmarks ||
      sim?.techLandmarks ||
      sim?.map?.techLandmarks ||
      [];
    // Tech landmarks draw their per-type ground marking in section 5c (no extra glyph or posts here).

    const sacredSites = sim?.worldMechanics?.sacredSites || sim?.sacredSites || sim?.map?.sacredSites || [];
    for (let i = 0; i < sacredSites.length; i++) {
      const sr = sacredSites[i];
      if (!sr) continue;
      const wx = sr.x ?? sr.wx ?? ((sr.tx ?? 0) + 0.5) * TILE_SIZE;
      const wz = sr.z ?? sr.wz ?? ((sr.tz ?? 0) + 0.5) * TILE_SIZE;
      if (!inBounds(wx, wz) || !this._isExplored(sim, wx, wz)) continue;
      const wy = (sr.y ?? this._sampleHeight(sim, wx, wz)) + 0.25;
      const owner = getRememberedSacredSite(sim, { ...sr, x: wx, z: wz }, localTeam, ignoreFog).owner;
      const owned = owner >= 0;
      const col = owned ? this._getTeamColors(sim, owner).primary : PALETTE.vitrix.voltaicCore;
      const pulse = 0.78 + 0.22 * Math.sin(time * 3.8 + i);
      // Monumental Sacred Resonator sky beam + ascending harmonic motes (ground marking in section 5c)
      this._pushVerticalColumn(
        wx,
        wy + 2.4,
        wz,
        34.0,
        (owned ? 1.15 : 0.65) * pulse,
        camera,
        col,
        1.85,
        owned ? 0.58 : 0.34,
        0
      );
      this._pushVerticalColumn(wx, wy + 2.4, wz, 34.0, 0.3, camera, [1.0, 0.98, 0.88], 2.2, owned ? 0.78 : 0.45, 0);
      for (let m = 0; m < 4; m++) {
        const ang = time * 1.35 + (m * Math.PI) / 2 + i;
        const spiralH = 1.5 + ((time * 2.4 + m * 3.1) % 12.5);
        this._pushBillboard(
          wx + Math.cos(ang) * 1.5,
          wy + spiralH,
          wz + Math.sin(ang) * 1.5,
          0.28,
          0.28,
          camera,
          [1.0, 0.96, 0.8],
          2.1,
          0.85,
          1.0,
          0
        );
      }
    }

    const garrisons = sim?.worldMechanics?.garrisons || sim?.garrisons || sim?.map?.garrisons || [];
    for (let i = 0; i < garrisons.length; i++) {
      const gs = garrisons[i];
      if (!gs || (hideNewSceneRules && isNewSceneRuleItem('garrison', gs))) continue;
      const wx = gs.x ?? gs.wx ?? ((gs.tx ?? 0) + 0.5) * TILE_SIZE;
      const wz = gs.z ?? gs.wz ?? ((gs.tz ?? 0) + 0.5) * TILE_SIZE;
      if (!inBounds(wx, wz) || !this._isExplored(sim, wx, wz)) continue;
      const memG = getRememberedGarrison(sim, { ...gs, x: wx, z: wz }, localTeam, ignoreFog);
      if (memG.destroyed) continue;
      const occ = memG.occupantsCount;
      if (occ <= 0) continue;
      const wy = gs.y ?? this._sampleHeight(sim, wx, wz);
      const owner = memG.owner >= 0 ? memG.owner : 0;
      const tCol = this._getTeamColors(sim, owner).primary;
      // Waving Garrison pennant banner atop mast + glowing muzzle slits + fire flashes
      const wave = Math.sin(time * 6.5 + i) * 0.14;
      this._pushFxQuadRaw(
        wx - 1.15,
        wy + 2.82,
        wz - 1.15,
        wx - 0.15,
        wy + 2.8 + wave,
        wz - 1.15 + wave * 0.5,
        wx - 0.15,
        wy + 3.24 + wave,
        wz - 1.15 + wave * 0.5,
        wx - 1.15,
        wy + 3.26,
        wz - 1.15,
        tCol,
        1.35,
        0.95,
        0.0,
        0
      );
      const slitGlow = gs.firing || gs.fireFlash > 0 ? 2.2 : 1.35;
      const slitCol = gs.firing || gs.fireFlash > 0 ? PALETTE.fx.explosionCore : tCol;
      for (let s = 0; s < 4; s++) {
        const a = (s / 4) * Math.PI * 2;
        const sx = wx + Math.sin(a) * 1.76;
        const sz = wz + Math.cos(a) * 1.76;
        this._pushBillboard(sx, wy + 1.12, sz, 0.48, 0.16, camera, slitCol, slitGlow, 0.88, 1.0, 0);
      }
    }

    // 4. Maglev Magnetic Pulse Streaks, Train Underglow & Station Docking Rings
    // (The solid 3D viaduct & guide rails render inside GBuffer/Shadow pass with full FoW parity!)
    const magSpline = sim?.worldMechanics?.maglev?.spline;
    if (magSpline && magSpline.totalLen > 1 && magSpline.points?.length >= 2) {
      const pulseCount = 8;
      for (let p = 0; p < pulseCount; p++) {
        const d0 =
          (((time * 18.0 + (p / pulseCount) * magSpline.totalLen) % magSpline.totalLen) + magSpline.totalLen) %
          magSpline.totalLen;
        const p0 = sampleClosedPath(magSpline, d0);
        const p1 = sampleClosedPath(magSpline, d0 + 3.2);
        const mx = (p0.x + p1.x) * 0.5;
        const mz = (p0.z + p1.z) * 0.5;
        if (!inBounds(mx, mz, 8.0) || !this._isExplored(sim, mx, mz)) continue;
        const y0 = computeMaglevBridgeClearanceY(sim, p0.x, p0.z, this._sampleHeight(sim, p0.x, p0.z) + 1.16);
        const y1 = computeMaglevBridgeClearanceY(sim, p1.x, p1.z, this._sampleHeight(sim, p1.x, p1.z) + 1.16);
        const rx = Math.cos(p0.yaw) * 0.85;
        const rz = -Math.sin(p0.yaw) * 0.85;
        this._pushGroundLine(
          p0.x + rx,
          y0,
          p0.z + rz,
          p1.x + rx,
          y1,
          p1.z + rz,
          0.08,
          PALETTE.vitrix.voltaicMid,
          0.95,
          0.36,
          0,
          6.0
        );
        this._pushGroundLine(
          p0.x - rx,
          y0,
          p0.z - rz,
          p1.x - rx,
          y1,
          p1.z - rz,
          0.08,
          PALETTE.vitrix.voltaicMid,
          0.95,
          0.36,
          0,
          6.0
        );
      }
    }

    const train = sim?.worldMechanics?.maglev?.train || sim?.worldMechanics?.train || sim?.maglevTrain || null;
    if (
      train &&
      sim?.worldMechanics?.maglev?.active !== false &&
      inBounds(train.x ?? 0, train.z ?? 0) &&
      this._isVisible(sim, train.x ?? 0, train.z ?? 0)
    ) {
      const tx = lerp(train.prevX ?? train.x ?? 0, train.x ?? 0, alpha);
      const tz = lerp(train.prevZ ?? train.z ?? 0, train.z ?? 0, alpha);
      const ty = Math.max(
        train.y ?? 0,
        computeMaglevBridgeClearanceY(sim, tx, tz, this._sampleHeight(sim, tx, tz) + 1.08)
      );
      const yaw = train.yaw ?? 0;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const px = -fz;
      const pz = fx;
      const derailed = Boolean(train.derailed || train.state === 'derailed');
      const docked = train.state === 'docked';
      if (!derailed) {
        const fxPal = getPalette().fx;
        // Magnetic hover plasma underglow along lead locomotive + 2 articulated coaches (soft feathered ribbons)
        const pulseCol = docked ? fxPal.selectGreen : PALETTE.vitrix.voltaicMid;
        this._pushGroundLine(
          tx - fx * 1.4,
          ty + 0.04,
          tz - fz * 1.4,
          tx + fx * 2.1,
          ty + 0.04,
          tz + fz * 2.1,
          0.95,
          pulseCol,
          1.1,
          0.3,
          0,
          6.0
        );
        const cars = Array.isArray(train.cars) ? train.cars : [];
        for (let cIdx = 0; cIdx < cars.length; cIdx++) {
          const car = cars[cIdx];
          if (!this._isVisible(sim, car.x, car.z)) continue;
          const cy = computeMaglevBridgeClearanceY(sim, car.x, car.z, this._sampleHeight(sim, car.x, car.z) + 1.06);
          const cfx = Math.sin(car.yaw);
          const cfz = Math.cos(car.yaw);
          this._pushGroundLine(
            car.x - cfx * 1.5,
            cy + 0.04,
            car.z - cfz * 1.5,
            car.x + cfx * 1.5,
            cy + 0.04,
            car.z + cfz * 1.5,
            0.85,
            PALETTE.vitrix.voltaicMid,
            0.95,
            0.25,
            0,
            6.0
          );
        }
        // Soft tapered volumetric locomotive headlight cone (no solid white plank)
        const beamLen = docked ? 3.2 : 5.4;
        const beamAlpha = docked ? 0.13 + 0.05 * Math.sin(time * 5.0) : 0.22;
        const nX = tx + fx * 2.55;
        const nZ = tz + fz * 2.55;
        const fX = tx + fx * (2.55 + beamLen);
        const fZ = tz + fz * (2.55 + beamLen);
        const nearW = 0.28;
        const farW = docked ? 0.72 : 1.05;
        this._pushFxQuadRaw(
          nX - px * nearW,
          ty + 0.42,
          nZ - pz * nearW,
          nX + px * nearW,
          ty + 0.42,
          nZ + pz * nearW,
          fX + px * farW,
          ty + 0.1,
          fZ + pz * farW,
          fX - px * farW,
          ty + 0.1,
          fZ - pz * farW,
          [0.74, 0.94, 1.0],
          0.75,
          beamAlpha,
          6.0,
          0
        );
        if (docked) {
          this._pushRing(
            tx,
            ty + 0.12,
            tz,
            2.2 + 0.5 * Math.sin(time * 6.0),
            getPalette().fx.selectGreen,
            1.5,
            0.55,
            1
          );
        }
      }
    }

    // 5. Bridges (Holo Deck Glow, Suspension Stay Cables & Destroyed Kiosk Indicators)
    const bridges =
      sim?.mutators?.bridges === false
        ? []
        : sim?.worldMechanics?.bridges || sim?.bridges || [...(sim?.map?.bridges || []), ...(sim?.map?.viaducts || [])];
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      if (!br) continue;
      const lenTiles = br.length || 6;
      const axis = br.axis || 'z';
      const bwx = br.x ?? br.wx ?? ((br.tx ?? 0) + (axis === 'x' ? lenTiles * 0.5 : 0.5)) * TILE_SIZE;
      const bwz = br.z ?? br.wz ?? ((br.tz ?? 0) + (axis === 'z' ? lenTiles * 0.5 : 0.5)) * TILE_SIZE;
      const lenWorld = lenTiles * TILE_SIZE;
      const memBr = getRememberedBridge(sim, { ...br, x: bwx, z: bwz }, localTeam, ignoreFog);

      if (
        lenTiles >= 10 &&
        memBr.state !== 'destroyed' &&
        inBounds(bwx, bwz, lenWorld * 0.65 + 8.0) &&
        this._isExplored(sim, bwx, bwz)
      ) {
        const yaw = Number.isFinite(br.yaw) ? br.yaw : axis === 'x' ? Math.PI * 0.5 : 0;
        const dx = Math.sin(yaw);
        const dz = Math.cos(yaw);
        const px = Math.cos(yaw);
        const pz = -Math.sin(yaw);
        const deckY = br.y ?? 0.22;
        const saddleY = deckY + 5.55;
        const anchorY = deckY + 1.15;
        const isHolo = memBr.state === 'holo';
        const cableCol: RgbColor = isHolo ? PALETTE.vitrix.voltaicCore : [0.58, 0.84, 0.94];
        const cableEmissive = isHolo ? 1.9 : 0.85;
        const cableAlpha = isHolo ? 0.84 : 0.72;
        const pylonOffsets =
          lenTiles >= 18 ? [-lenWorld * 0.28, 0, lenWorld * 0.28] : [-lenWorld * 0.24, lenWorld * 0.24];
        const stepSpan = lenWorld * 0.085;

        for (let pIdx = 0; pIdx < pylonOffsets.length; pIdx++) {
          const pOff = pylonOffsets[pIdx];
          for (const side of [-1, 1]) {
            const topX = bwx + dx * pOff + px * side * 2.68;
            const topZ = bwz + dz * pOff + pz * side * 2.68;
            for (const dir of [-1, 1]) {
              for (let k = 1; k <= 2; k++) {
                const aOff = clamp(pOff + dir * k * stepSpan, -lenWorld * 0.48, lenWorld * 0.48);
                const ax = bwx + dx * aOff + px * side * 2.48;
                const az = bwz + dz * aOff + pz * side * 2.48;
                this._pushBeamRibbon(
                  topX,
                  saddleY,
                  topZ,
                  ax,
                  anchorY,
                  az,
                  0.055,
                  camera,
                  cableCol,
                  cableEmissive,
                  cableAlpha,
                  0
                );
              }
            }
          }
        }
      } else if (
        memBr.state === 'destroyed' &&
        inBounds(bwx, bwz, lenWorld * 0.65 + 8.0) &&
        this._isExplored(sim, bwx, bwz)
      ) {
        const yaw = Number.isFinite(br.yaw) ? br.yaw : axis === 'x' ? Math.PI * 0.5 : 0;
        const dx = Math.sin(yaw);
        const dz = Math.cos(yaw);
        const px = Math.cos(yaw);
        const pz = -Math.sin(yaw);
        const deckY = br.y ?? 0.22;
        for (const endSide of [-1, 1]) {
          const baseOff = endSide * (lenWorld * 0.5 - 1.2);
          for (const side of [-1, 1]) {
            const sx = bwx + dx * baseOff + px * side * 2.1;
            const sz = bwz + dz * baseOff + pz * side * 2.1;
            const sway = Math.sin(time * 4.5 + i + side * 1.4 + endSide) * 0.28;
            const ex = sx - dx * endSide * 2.4 + px * sway;
            const ez = sz - dz * endSide * 2.4 + pz * sway;
            const arcFlicker = Math.sin(time * 16.0 + i * 3.1 + endSide * 2.2) > 0.35;
            this._pushBeamRibbon(
              sx,
              deckY + 1.05,
              sz,
              ex,
              Math.max(0.05, deckY - 0.12),
              ez,
              0.045,
              camera,
              arcFlicker ? PALETTE.vitrix.voltaicCore : PALETTE.metal.gunmetal,
              arcFlicker ? 2.1 : 0.2,
              arcFlicker ? 0.92 : 0.72,
              0
            );
          }
        }
      }

      const kx = br.kioskX ?? (br.kioskTx !== undefined ? (br.kioskTx + 0.5) * TILE_SIZE : null);
      const kz = br.kioskZ ?? (br.kioskTz !== undefined ? (br.kioskTz + 0.5) * TILE_SIZE : null);
      if (kx !== null && kz !== null && inBounds(kx, kz) && this._isExplored(sim, kx, kz)) {
        const ky = this._sampleHeight(sim, kx, kz) + 2.15;
        const fxPal = getPalette().fx;
        const kCol =
          memBr.state === 'destroyed'
            ? fxPal.gold
            : memBr.state === 'holo'
              ? PALETTE.vitrix.voltaicCore
              : fxPal.selectGreen;
        const pulse = memBr.state === 'destroyed' ? 0.65 + 0.35 * Math.sin(time * 8.0 + i) : 0.7;
        this._pushBillboard(kx, ky, kz, 0.45 * pulse, 0.45 * pulse, camera, kCol, 2.0, 0.9, 1.0, 0);
      }
    }

    // 5b. Overhead Catenary Power & Pipe Ribbons
    const catenaryLinks = (
      sim?.map as
        | {
            catenaryLinks?: Array<{
              x0: number;
              y0: number;
              z0: number;
              x1: number;
              y1: number;
              z1: number;
              sag?: number;
              kind?: string;
            }>;
          }
        | undefined
    )?.catenaryLinks;
    if (Array.isArray(catenaryLinks)) {
      // Catenary has its own vertex budget, sized from the map-side cap, so every span the map
      // holds is drawn; the shared fx buffers grow on demand (`_ensureFxCapacity`, `fxBatch.update`).
      const segs = catenaryLinks.length > 220 ? 4 : 6;
      const catenaryVertEnd = this._fxVertCount + CATENARY_VERT_BUDGET;
      for (let i = 0; i < catenaryLinks.length; i++) {
        if (this._fxVertCount + segs * 4 > catenaryVertEnd) break;
        const lk = catenaryLinks[i];
        if (
          !lk ||
          !Number.isFinite(lk.x0) ||
          !Number.isFinite(lk.y0) ||
          !Number.isFinite(lk.z0) ||
          !Number.isFinite(lk.x1) ||
          !Number.isFinite(lk.y1) ||
          !Number.isFinite(lk.z1)
        ) {
          continue;
        }
        const mx = (lk.x0 + lk.x1) * 0.5;
        const mz = (lk.z0 + lk.z1) * 0.5;
        const span = Math.hypot(lk.x1 - lk.x0, lk.z1 - lk.z0);
        if (!inBounds(mx, mz, span * 0.5 + 4.0)) continue;
        if (!this._isExplored(sim, lk.x0, lk.z0) && !this._isExplored(sim, lk.x1, lk.z1)) continue;

        const sag = Number.isFinite(lk.sag) ? (lk.sag as number) : Math.min(2.2, span * 0.11);
        const kind = String(lk.kind || 'power').toLowerCase();
        const isPipe = kind === 'pipe' || kind === 'pipeline' || kind === 'steam';
        const halfW = isPipe ? 0.095 : 0.045;
        const col: RgbColor = isPipe
          ? PALETTE.metal.rust
          : kind === 'neon'
            ? PALETTE.vitrix.voltaicMid
            : [0.22, 0.28, 0.34];
        const emissive = isPipe ? 0.12 : kind === 'neon' ? 1.45 : 0.35;
        const alpha = isPipe ? 0.88 : 0.78;

        let prevX = lk.x0;
        let prevY = lk.y0;
        let prevZ = lk.z0;
        for (let s = 1; s <= segs; s++) {
          const f = s / segs;
          const nx = lerp(lk.x0, lk.x1, f);
          const nz = lerp(lk.z0, lk.z1, f);
          const ny = lerp(lk.y0, lk.y1, f) - 4.0 * sag * f * (1.0 - f);
          this._pushBeamRibbon(prevX, prevY, prevZ, nx, ny, nz, halfW, camera, col, emissive, alpha, 0);
          prevX = nx;
          prevY = ny;
          prevZ = nz;
        }
      }
    }

    // 5b-2. Passable Track Marker Posts along non-paving dirt spurs (FoW-gated, render-only)
    const trackMarkers = (
      sim?.map as
        | {
            trackMarkers?: Array<{ x: number; y: number; z: number; yaw: number }>;
          }
        | undefined
    )?.trackMarkers;
    if (Array.isArray(trackMarkers)) {
      const markerVertEnd = this._fxVertCount + TRACK_MARKER_VERT_BUDGET;
      for (let i = 0; i < trackMarkers.length; i++) {
        if (this._fxVertCount + 8 > markerVertEnd) break;
        const mk = trackMarkers[i];
        if (!mk || !inBounds(mk.x, mk.z, 2.0)) continue;
        if (!this._isExplored(sim, mk.x, mk.z)) continue;
        const baseY = Number.isFinite(mk.y) ? mk.y : this._sampleHeight(sim, mk.x, mk.z);
        this._pushBeamRibbon(
          mk.x,
          baseY,
          mk.z,
          mk.x,
          baseY + 0.72,
          mk.z,
          0.04,
          camera,
          [0.36, 0.4, 0.46],
          0.12,
          0.9,
          0
        );
        this._pushBeamRibbon(
          mk.x,
          baseY + 0.72,
          mk.z,
          mk.x,
          baseY + 0.92,
          mk.z,
          0.055,
          camera,
          getPalette().fx.gold,
          1.35,
          0.95,
          0
        );
      }
    }

    // 5c. Per-type ground markings on claimable / interactable objectives (FoW-gated, remembered state).
    // Each object type paints its own stencil; ownership is a small owner-coloured inlay and a capture
    // in progress adds a thin bar. Salvage relays are marked by the main renderer's relay pass.
    const focusUi = (ctx?.uiState ?? null) as MapObjectFocusLike | null;
    const markedObjects = (this._markedObjects ??= new Set());
    markedObjects.clear();
    const focusScratch = (this._focusScratch ??= { hovered: false, selected: false });
    const emitMarking = (
      kind: SiteMarkingKind,
      rx: number,
      rz: number,
      yaw: number,
      state: SiteMarkingState,
      inspectKind: string,
      obj: { id?: unknown } | null
    ): void => {
      // One marking per object, even when two scene sites host the same anchor.
      if (obj) {
        if (markedObjects.has(obj)) return;
        markedObjects.add(obj);
      }
      const focus = siteMarkingFocus(focusUi, inspectKind, obj?.id, focusScratch);
      const gy = this._sampleHeight(sim, rx, rz) + 0.07;
      state.hovered = focus.hovered;
      state.selected = focus.selected;
      this._pushSiteMarking(sim, rx, gy, rz, yaw, kind, state);
    };
    const findNear = (list: any[], site: { x: number; z: number; anchorId?: unknown }, maxDist: number): any =>
      list.find((x: any) => x && (x.id === site.anchorId || Math.hypot(x.x - site.x, x.z - site.z) <= maxDist)) || null;

    const coveredBridgeIds = (this._coveredBridgeIds ??= new Set());
    coveredBridgeIds.clear();
    const coveredChokeIds = (this._coveredChokeIds ??= new Set());
    coveredChokeIds.clear();
    const coveredLeakIds = (this._coveredLeakIds ??= new Set());
    coveredLeakIds.clear();
    const coveredLeakCoords = (this._coveredLeakCoords ??= []);
    coveredLeakCoords.length = 0;
    const markLandmarks = sim?.worldMechanics?.techLandmarks || sim?.map?.techLandmarks || landmarks || [];
    const markGarrisons = sim?.worldMechanics?.garrisons || sim?.map?.garrisons || [];
    const markWaystations = sim?.worldMechanics?.maglev?.waystations || sim?.map?.waystations || [];
    const markRelics = sim?.relics?.relics || [];

    const sceneSites = (
      sim?.map as
        | {
            sceneSites?: Array<{
              id: string;
              x: number;
              z: number;
              yaw?: number;
              rule?: { host: string; type?: string; kind?: string; hazard?: string };
              anchorId?: string | number;
            }>;
          }
        | undefined
    )?.sceneSites;
    if (Array.isArray(sceneSites)) {
      for (let i = 0; i < sceneSites.length; i++) {
        const site = sceneSites[i];
        if (!site?.rule || !inBounds(site.x, site.z, 8.0)) continue;
        if (!this._isExplored(sim, site.x, site.z)) continue;

        const host = site.rule.host;
        if (
          hideNewSceneRules &&
          (host === 'hazardSource' ||
            ((host === 'techLandmark' || host === 'garrison' || host === 'choke') &&
              isNewSceneRuleItem(host, { type: site.rule.type, kind: site.rule.kind })))
        ) {
          continue;
        }
        if (host === 'bridge' && sim?.mutators?.bridges === false) continue;
        const yaw = site.yaw ?? 0;

        if (host === 'techLandmark') {
          const lm = findNear(markLandmarks, site, 4.0);
          if (lm && hideNewSceneRules && isNewSceneRuleItem('techLandmark', lm)) continue;
          const mem = lm ? getRememberedTechLandmark(sim, lm, localTeam, ignoreFog) : null;
          emitMarking(
            siteMarkingKindForTechLandmark(lm?.type ?? site.rule.type),
            site.x,
            site.z,
            yaw,
            { owner: mem?.owner ?? -1, captureTeam: mem?.captureTeam, captureProgress: mem?.captureProgress },
            'tech_landmark',
            lm
          );
        } else if (host === 'garrison') {
          const g = findNear(markGarrisons, site, 4.0);
          if (g && hideNewSceneRules && isNewSceneRuleItem('garrison', g)) continue;
          const mem = g ? getRememberedGarrison(sim, g, localTeam, ignoreFog) : null;
          if (mem?.destroyed) {
            if (g) markedObjects.add(g);
            continue;
          }
          emitMarking(
            'garrison',
            site.x,
            site.z,
            yaw,
            {
              owner: mem && mem.occupantsCount > 0 ? mem.owner : -1,
              captureTeam: mem?.captureTeam,
              captureProgress: mem?.captureProgress,
            },
            'garrison',
            g
          );
        } else if (host === 'waystation') {
          const ws = findNear(markWaystations, site, 4.0);
          const mem = ws ? getRememberedWaystation(sim, ws, localTeam, ignoreFog) : null;
          emitMarking(
            'waystation',
            site.x,
            site.z,
            yaw,
            { owner: mem?.owner ?? -1, captureTeam: mem?.captureTeam, captureProgress: mem?.captureProgress },
            'waystation',
            ws
          );
        } else if (host === 'bridge') {
          const br = findNear(sim?.worldMechanics?.bridges || bridges || [], site, 8.0);
          if (br?.id !== undefined) coveredBridgeIds.add(br.id);
          const mem = br ? getRememberedBridge(sim, br, localTeam, ignoreFog) : null;
          emitMarking(
            'bridge',
            site.x,
            site.z,
            yaw,
            { owner: mem?.state === 'holo' ? mem.holoTeam : -1, variant: mem?.state === 'destroyed' ? 1 : 0 },
            'bridge',
            br
          );
        } else if (host === 'stealthPark') {
          const parks = sim?.hazards?.stealthParks || sim?.map?.stealthParks || [];
          const pk = findNear(parks, site, 6.0);
          emitMarking('stealth_park', site.x, site.z, yaw, { owner: -1 }, 'stealth_park', pk);
        } else if (host === 'choke') {
          const ch = findNear(sim?.worldMechanics?.collapsibleChokes || sim?.map?.collapsibleChokes || [], site, 4.5);
          if (ch && hideNewSceneRules && isNewSceneRuleItem('choke', ch)) continue;
          if (ch?.id !== undefined) coveredChokeIds.add(ch.id);
          const mem = ch ? getRememberedChoke(sim, ch, localTeam, ignoreFog) : null;
          if (mem?.state === 'cleared') continue;
          emitMarking(
            'choke',
            site.x,
            site.z,
            yaw,
            { owner: -1, variant: mem?.state === 'collapsed' ? 1 : 0 },
            'choke',
            ch
          );
        } else if (host === 'hazardSource') {
          const list = sim?.hazards?.cryoLeaks || sim?.map?.cryoLeaks || [];
          const cl =
            list.find(
              (x: any) =>
                x &&
                (x.id === site.anchorId ||
                  Math.hypot((x.pumpX ?? x.x) - site.x, (x.pumpZ ?? x.z) - site.z) <= 6.0 ||
                  Math.hypot(x.x - site.x, x.z - site.z) <= 6.0)
            ) || null;
          if (cl) {
            if (cl.id !== undefined) coveredLeakIds.add(cl.id);
            coveredLeakCoords.push({ x: cl.pumpX ?? cl.x, z: cl.pumpZ ?? cl.z });
          }
          const mem = cl ? getRememberedCryoLeak(sim, cl, localTeam, ignoreFog) : null;
          emitMarking(
            'cryo_pump',
            site.x,
            site.z,
            yaw,
            { owner: -1, variant: mem?.sealed ? 1 : 0 },
            'cryo_pump_station',
            cl
          );
        } else if (host === 'relic') {
          const r = findNear(markRelics, site, 4.0);
          if (r && (r.carrierId != null || r.socketBuildingId != null)) continue;
          emitMarking('relic', site.x, site.z, yaw, { owner: -1 }, 'relic', r);
        } else if (host === 'vault') {
          const v = findNear(vaults, site, 4.0);
          const mem = v ? getRememberedVault(sim, v, localTeam, ignoreFog) : null;
          if (mem && (mem.cracked || mem.opened)) {
            if (v) markedObjects.add(v);
            continue;
          }
          emitMarking(
            'vault',
            site.x,
            site.z,
            yaw,
            { owner: mem?.owner ?? -1, variant: mem?.unlocked ? 1 : 0 },
            'vault',
            v
          );
        } else if (host === 'cache') {
          const c = findNear(caches, site, 4.0);
          const mem = c ? getRememberedCache(sim, c, localTeam, ignoreFog) : null;
          if (mem?.collected) {
            if (c) markedObjects.add(c);
            continue;
          }
          emitMarking('cache', site.x, site.z, yaw, { owner: mem?.owner ?? -1 }, 'cache', c);
        }
      }
    }

    // Un-hosted objects (maps without a scene site for them): the same markings at the object itself.
    const objX = (o: any): number => o.x ?? o.wx ?? ((o.tx ?? 0) + 0.5) * TILE_SIZE;
    const objZ = (o: any): number => o.z ?? o.wz ?? ((o.tz ?? 0) + 0.5) * TILE_SIZE;

    for (let i = 0; i < markLandmarks.length; i++) {
      const lm = markLandmarks[i];
      if (!lm || markedObjects.has(lm) || (hideNewSceneRules && isNewSceneRuleItem('techLandmark', lm))) continue;
      const rx = objX(lm);
      const rz = objZ(lm);
      if (!inBounds(rx, rz, 8.0) || !this._isExplored(sim, rx, rz)) continue;
      const mem = getRememberedTechLandmark(sim, { ...lm, x: rx, z: rz }, localTeam, ignoreFog);
      emitMarking(
        siteMarkingKindForTechLandmark(lm.type),
        rx,
        rz,
        lm.yaw ?? 0,
        { owner: mem.owner, captureTeam: mem.captureTeam, captureProgress: mem.captureProgress },
        'tech_landmark',
        lm
      );
    }

    for (let i = 0; i < markGarrisons.length; i++) {
      const g = markGarrisons[i];
      if (!g || markedObjects.has(g) || (hideNewSceneRules && isNewSceneRuleItem('garrison', g))) continue;
      const rx = objX(g);
      const rz = objZ(g);
      if (!inBounds(rx, rz, 8.0) || !this._isExplored(sim, rx, rz)) continue;
      const mem = getRememberedGarrison(sim, { ...g, x: rx, z: rz }, localTeam, ignoreFog);
      if (mem.destroyed) continue;
      emitMarking(
        'garrison',
        rx,
        rz,
        g.yaw ?? 0,
        {
          owner: mem.occupantsCount > 0 ? mem.owner : -1,
          captureTeam: mem.captureTeam,
          captureProgress: mem.captureProgress,
        },
        'garrison',
        g
      );
    }

    for (let i = 0; i < markWaystations.length; i++) {
      const ws = markWaystations[i];
      if (!ws || markedObjects.has(ws)) continue;
      const rx = objX(ws);
      const rz = objZ(ws);
      if (!inBounds(rx, rz, 8.0) || !this._isExplored(sim, rx, rz)) continue;
      const mem = getRememberedWaystation(sim, { ...ws, x: rx, z: rz }, localTeam, ignoreFog);
      emitMarking(
        'waystation',
        rx,
        rz,
        ws.yaw ?? 0,
        { owner: mem.owner, captureTeam: mem.captureTeam, captureProgress: mem.captureProgress },
        'waystation',
        ws
      );
    }

    for (let i = 0; i < sacredSites.length; i++) {
      const sr = sacredSites[i];
      if (!sr) continue;
      const rx = objX(sr);
      const rz = objZ(sr);
      if (!inBounds(rx, rz, 8.0) || !this._isExplored(sim, rx, rz)) continue;
      const mem = getRememberedSacredSite(sim, { ...sr, x: rx, z: rz }, localTeam, ignoreFog);
      emitMarking(
        'sacred_site',
        rx,
        rz,
        0,
        { owner: mem.owner, captureTeam: mem.captureTeam, captureProgress: mem.captureProgress },
        'sacred_site',
        sr
      );
    }

    for (let i = 0; i < markRelics.length; i++) {
      const r = markRelics[i];
      if (!r || markedObjects.has(r) || r.carrierId != null || r.socketBuildingId != null) continue;
      const rx = objX(r);
      const rz = objZ(r);
      if (!inBounds(rx, rz, 8.0) || !(r.exposed || this._isExplored(sim, rx, rz))) continue;
      emitMarking('relic', rx, rz, 0, { owner: -1 }, 'relic', r);
    }

    for (let i = 0; i < vaults.length; i++) {
      const v = vaults[i];
      if (!v || markedObjects.has(v)) continue;
      const rx = objX(v);
      const rz = objZ(v);
      if (!inBounds(rx, rz, 8.0) || !this._isExplored(sim, rx, rz)) continue;
      const mem = getRememberedVault(sim, { ...v, x: rx, z: rz }, localTeam, ignoreFog);
      if (mem.cracked || mem.opened) continue;
      emitMarking('vault', rx, rz, v.yaw ?? 0, { owner: mem.owner, variant: mem.unlocked ? 1 : 0 }, 'vault', v);
    }

    for (let i = 0; i < caches.length; i++) {
      const c = caches[i];
      if (!c || markedObjects.has(c) || c.consumed) continue;
      if (c.falling || (c.fallProgress !== undefined && c.fallProgress < 1.0)) continue;
      const rx = objX(c);
      const rz = objZ(c);
      if (!inBounds(rx, rz, 8.0) || !this._isExplored(sim, rx, rz)) continue;
      const mem = getRememberedCache(sim, { ...c, x: rx, z: rz }, localTeam, ignoreFog);
      if (mem.collected) continue;
      emitMarking('cache', rx, rz, 0, { owner: mem.owner }, 'cache', c);
    }

    // Un-hosted Bridges / Viaducts (when not covered by a sceneSite)
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      if (!br || (br.id !== undefined && coveredBridgeIds.has(br.id))) continue;
      const lenTiles = br.length || 6;
      const axis = br.axis || 'z';
      const rx = br.x ?? br.wx ?? ((br.tx ?? 0) + (axis === 'x' ? lenTiles * 0.5 : 0.5)) * TILE_SIZE;
      const rz = br.z ?? br.wz ?? ((br.tz ?? 0) + (axis === 'z' ? lenTiles * 0.5 : 0.5)) * TILE_SIZE;
      if (!inBounds(rx, rz, 8.0) || !this._isExplored(sim, rx, rz)) continue;
      const mem = getRememberedBridge(sim, { ...br, x: rx, z: rz }, localTeam, ignoreFog);
      const yaw = Number.isFinite(br.yaw) ? br.yaw : axis === 'x' ? Math.PI * 0.5 : 0;
      emitMarking(
        'bridge',
        rx,
        rz,
        yaw,
        { owner: mem.state === 'holo' ? mem.holoTeam : -1, variant: mem.state === 'destroyed' ? 1 : 0 },
        'bridge',
        br
      );
    }

    // Un-hosted Collapsible Tunnel Portals / Chokes
    const allChokes =
      sim?.worldMechanics?.collapsibleChokes ||
      sim?.worldMechanics?.chokes ||
      sim?.collapsibleChokes ||
      sim?.map?.collapsibleChokes ||
      [];
    for (let i = 0; i < allChokes.length; i++) {
      const ch = allChokes[i];
      if (!ch || (ch.id !== undefined && coveredChokeIds.has(ch.id))) continue;
      if (hideNewSceneRules && isNewSceneRuleItem('choke', ch)) continue;
      const rx = ch.x ?? ch.wx ?? ((ch.tx ?? 0) + 0.5) * TILE_SIZE;
      const rz = ch.z ?? ch.wz ?? ((ch.tz ?? 0) + 0.5) * TILE_SIZE;
      if (!inBounds(rx, rz, 8.0) || !this._isExplored(sim, rx, rz)) continue;
      const mem = getRememberedChoke(sim, { ...ch, x: rx, z: rz }, localTeam, ignoreFog);
      if (mem.state === 'cleared') continue;
      const yaw = ch.yaw ?? (ch.axis === 'z' ? Math.PI * 0.5 : 0);
      emitMarking('choke', rx, rz, yaw, { owner: -1, variant: mem.state === 'collapsed' ? 1 : 0 }, 'choke', ch);
    }

    // Un-hosted Cryo Relief Pump Stations / Cryo Leaks
    if (!hideNewSceneRules) {
      const cryoLeaks = sim?.hazards?.cryoLeaks || sim?.map?.cryoLeaks || [];
      for (let i = 0; i < cryoLeaks.length; i++) {
        const cl = cryoLeaks[i];
        if (!cl || (cl.id !== undefined && coveredLeakIds.has(cl.id))) continue;
        const px = cl.pumpX ?? cl.x;
        const pz = cl.pumpZ ?? cl.z;
        if (coveredLeakCoords.some((c) => Math.hypot(c.x - px, c.z - pz) <= 6.0)) continue;
        if (!inBounds(px, pz, 8.0) || !this._isExplored(sim, px, pz)) continue;
        const mem = getRememberedCryoLeak(sim, cl, localTeam, ignoreFog);
        emitMarking('cryo_pump', px, pz, 0, { owner: -1, variant: mem.sealed ? 1 : 0 }, 'cryo_pump_station', cl);
      }
    }

    // 6. Cataclysm VFX: Warning Reticle/Corridor, Reentry Envelope, Shockwave Dome, Forked 3D Cel-Lightning, Acid Seeps
    const dVis = sim?.disasters?.getVisualState?.() || sim?.disasters || null;
    if (dVis) {
      // Ballistic warning reticle & atmospheric corridor
      const warn =
        dVis.warningReticle ||
        dVis.warning ||
        (dVis.activeKind === 'dreadnought' && dVis.phase === 'warning' ? dVis : null);
      const wx = warn ? (warn.wx ?? warn.x) : undefined;
      const wz = warn ? (warn.wz ?? warn.z) : undefined;
      if (warn && wx !== undefined && wz !== undefined) {
        const wy = this._sampleHeight(sim, wx, wz) + 0.18;
        const rad = warn.radius || 12.0;
        const urgency = 0.65 + 0.35 * Math.sin(time * 12.0);
        const warnCol: RgbColor = [1.0, 0.28, 0.14];
        const amberCol: RgbColor = [1.0, 0.72, 0.18];

        this._pushRing(wx, wy, wz, rad, warnCol, 2.0, 0.94 * urgency, 1);
        this._pushRing(wx, wy + 0.02, wz, rad * 0.62, amberCol, 2.0, 0.78 * urgency, 1);
        const innerPhase = (time * 0.9) % 1.0;
        this._pushRing(wx, wy + 0.04, wz, rad * (0.2 + 0.8 * innerPhase), amberCol, 2.3, (1.0 - innerPhase) * 0.95, 1);

        // Rotating crosshair spokes
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI * 2 + time * 0.65;
          this._pushGroundLine(
            wx + Math.cos(a) * (rad * 0.25),
            wy + 0.05,
            wz + Math.sin(a) * (rad * 0.25),
            wx + Math.cos(a) * rad,
            wy + 0.05,
            wz + Math.sin(a) * rad,
            0.26,
            warnCol,
            1.9,
            0.88 * urgency,
            1
          );
        }

        // Angled ballistic atmospheric corridor streak (prefer authored start/end corridor)
        const cs = warn.corridorStart;
        const ce = warn.corridorEnd;
        const cx0 = cs?.x ?? wx - 28.0;
        const cy0 = cs?.y ?? wy + 52.0;
        const cz0 = cs?.z ?? wz - 22.0;
        const cx1 = ce?.x ?? wx;
        const cy1 = ce?.y ?? wy;
        const cz1 = ce?.z ?? wz;
        this._pushBeamRibbon(cx0, cy0, cz0, cx1, cy1, cz1, 0.95 * urgency, camera, warnCol, 1.9, 0.42, 1);
        this._pushBeamRibbon(cx0, cy0, cz0, cx1, cy1, cz1, 0.34, camera, amberCol, 2.4, 0.78, 1);
      }

      // Descending Dreadnought reentry bow-shock plasma envelope, 92u wake ribbons & tumbling debris shards
      const fp = dVis.freighterPos || dVis.orbitalFreighter || null;
      if (fp && fp.x !== undefined && fp.z !== undefined) {
        const fx = fp.x;
        const fz = fp.z;
        const fy = fp.y ?? this._sampleHeight(sim, fx, fz) + 12.0;
        const sc = fp.scale ?? 5.5;
        const yaw = fp.yaw ?? 0.65;
        const pitch = fp.pitch ?? 0.65;
        const fwdX = Math.sin(yaw) * Math.cos(pitch);
        const fwdY = -Math.sin(pitch);
        const fwdZ = Math.cos(yaw) * Math.cos(pitch);
        const backX = -fwdX;
        const backY = -fwdY;
        const backZ = -fwdZ;

        // Scaled bow-shock plasma fireball halo around colossal prow & hull
        const noseDist = 6.6 * sc * 0.55;
        const noseX = fx + fwdX * noseDist;
        const noseY = fy + fwdY * noseDist;
        const noseZ = fz + fwdZ * noseDist;
        const plasmaPulse = 0.88 + 0.12 * Math.sin(time * 28.0);
        this._pushBillboard(
          noseX,
          noseY,
          noseZ,
          2.8 * sc * plasmaPulse,
          2.8 * sc * plasmaPulse,
          camera,
          [1.0, 0.38, 0.1],
          2.1,
          0.48,
          1.0,
          0
        );
        this._pushBillboard(
          noseX,
          noseY,
          noseZ,
          1.8 * sc * plasmaPulse,
          1.8 * sc * plasmaPulse,
          camera,
          [1.0, 0.72, 0.26],
          2.4,
          0.68,
          1.0,
          0
        );
        this._pushBillboard(
          noseX,
          noseY,
          noseZ,
          1.0 * sc * plasmaPulse,
          1.0 * sc * plasmaPulse,
          camera,
          [1.0, 0.96, 0.82],
          2.8,
          0.9,
          1.0,
          0
        );

        // 92u layered plasma reentry wake ribbons
        const wakeLen = 92.0;
        const tx = fx + backX * wakeLen;
        const ty = fy + backY * wakeLen;
        const tz = fz + backZ * wakeLen;
        this._pushBeamRibbon(noseX, noseY, noseZ, tx, ty, tz, 1.6 * sc, camera, [1.0, 0.34, 0.12], 1.9, 0.4, 0);
        this._pushBeamRibbon(fx, fy, fz, tx, ty, tz, 0.8 * sc, camera, [1.0, 0.72, 0.24], 2.35, 0.74, 0);
        this._pushBeamRibbon(
          fx,
          fy,
          fz,
          fx + backX * 56.0,
          fy + backY * 56.0,
          fz + backZ * 56.0,
          0.36 * sc,
          camera,
          [1.0, 0.97, 0.86],
          2.8,
          0.94,
          0
        );

        // 12 tumbling glowing hull-plate & heat-shield debris shards across wingspan
        const perpX = Math.cos(yaw);
        const perpZ = -Math.sin(yaw);
        for (let sh = 0; sh < 12; sh++) {
          const phase = (time * 2.1 + sh * 0.13) % 1.0;
          const dist = 6.0 + phase * 68.0;
          const lat = Math.sin(time * 5.2 + sh * 1.9) * (4.5 + phase * 12.0);
          const sx = fx + backX * dist + perpX * lat;
          const sy = fy + backY * dist + Math.cos(time * 4.5 + sh * 1.6) * (3.2 + phase * 3.0);
          const sz = fz + backZ * dist + perpZ * lat;
          this._pushBeamRibbon(
            sx,
            sy,
            sz,
            sx + backX * 3.6,
            sy + backY * 3.6,
            sz + backZ * 3.6,
            0.42,
            camera,
            sh % 3 === 0 ? [1.0, 0.86, 0.45] : [1.0, 0.56, 0.18],
            2.4,
            (1.0 - phase) * 0.9,
            0
          );
        }
      }

      // Expanding orbital impact shockwave dome(s)
      const shockList = Array.isArray(dVis.shockwaves) ? dVis.shockwaves : dVis.shockwave ? [dVis.shockwave] : [];
      for (let shIdx = 0; shIdx < shockList.length; shIdx++) {
        const shock = shockList[shIdx];
        if (!shock || shock.x === undefined || shock.z === undefined) continue;
        const sx = shock.x;
        const sz = shock.z;
        const sy = this._sampleHeight(sim, sx, sz) + 0.2;
        const t = clamp(shock.progress ?? 1.0 - (shock.life || 0) / Math.max(0.01, shock.maxLife || 1.5), 0, 1);
        const fade = 1.0 - t;
        const maxR = shock.maxRadius || shock.radius || 38.0;
        const r = maxR * (0.15 + 0.85 * Math.sqrt(t));
        this._pushRing(sx, sy, sz, r, [1.0, 0.56, 0.14], 2.3, fade * 0.96, 1);
        this._pushRing(sx, sy + 0.18, sz, r * 1.18, [1.0, 0.34, 0.12], 2.0, fade * 0.65, 1);
        this._pushRing(sx, sy + 0.35, sz, r * 0.72, [1.0, 0.94, 0.74], 2.7, fade * 0.92, 1);
        // 5 Volumetric shockwave dome ribs
        for (let h = 1; h <= 5; h++) {
          const elev = (h / 6) * (r * 0.62);
          const ringR = Math.sqrt(Math.max(0.1, r * r - elev * elev * 2.1));
          this._pushRing(sx, sy + elev, sz, ringR, [1.0, 0.44, 0.14], 2.0, fade * (0.62 - h * 0.08), 1);
        }
        if (t < 0.5) {
          const flashFade = (1.0 - t * 2.0) * fade;
          this._pushBillboard(
            sx,
            sy + 4.5,
            sz,
            34.0 * flashFade,
            34.0 * flashFade,
            camera,
            [1.0, 0.96, 0.84],
            3.0,
            flashFade * 0.9,
            1.0,
            1
          );
        }
        this._pushVerticalColumn(sx, sy, sz, 85.0, 6.4 * fade, camera, [1.0, 0.76, 0.32], 2.6, fade * 0.78, 1);
      }

      // Forked 3D cel-lightning bolts during Ion Storms + pre-strike / strike ground warning rings
      const bolts = dVis.lightningBolts || [];
      for (let i = 0; i < bolts.length; i++) {
        const b = bolts[i];
        if (!b) continue;
        const maxLife = Math.max(0.01, b.maxLife || 0.35);
        const fade = b.life !== undefined ? clamp(b.life / maxLife, 0, 1) : 1.0;
        if (fade <= 0.02) continue;
        const tBolt = 1.0 - fade;
        const easeBolt = 1.0 - Math.pow(1.0 - tBolt, 2.2);
        const boltRadius = b.radius || 3.5;

        if (Array.isArray(b.trunk) && b.trunk.length >= 2) {
          for (let s = 1; s < b.trunk.length; s++) {
            const p0 = b.trunk[s - 1];
            const p1 = b.trunk[s];
            if (!p0 || !p1) continue;
            this._pushBeamRibbon(
              p0[0],
              p0[1],
              p0[2],
              p1[0],
              p1[1],
              p1[2],
              0.42 * fade,
              camera,
              PALETTE.ink,
              0.0,
              0.88 * fade,
              0
            );
            this._pushBeamRibbon(
              p0[0],
              p0[1],
              p0[2],
              p1[0],
              p1[1],
              p1[2],
              0.28 * fade,
              camera,
              [0.58, 0.32, 1.0],
              2.1,
              0.85 * fade,
              0
            );
            this._pushBeamRibbon(
              p0[0],
              p0[1],
              p0[2],
              p1[0],
              p1[1],
              p1[2],
              0.13 * fade,
              camera,
              [0.86, 0.99, 1.0],
              2.6,
              0.99 * fade,
              0
            );
          }
          if (Array.isArray(b.branches)) {
            for (let bi = 0; bi < b.branches.length; bi++) {
              const br = b.branches[bi];
              if (Array.isArray(br) && br.length >= 2 && typeof br[0] === 'object') {
                for (let bs = 1; bs < br.length; bs++) {
                  const bp0 = br[bs - 1];
                  const bp1 = br[bs];
                  if (!bp0 || !bp1) continue;
                  this._pushBeamRibbon(
                    bp0[0],
                    bp0[1],
                    bp0[2],
                    bp1[0],
                    bp1[1],
                    bp1[2],
                    0.16 * fade,
                    camera,
                    [0.68, 0.48, 1.0],
                    2.2,
                    0.85 * fade,
                    0
                  );
                  this._pushBeamRibbon(
                    bp0[0],
                    bp0[1],
                    bp0[2],
                    bp1[0],
                    bp1[1],
                    bp1[2],
                    0.08 * fade,
                    camera,
                    [0.88, 0.99, 1.0],
                    2.5,
                    0.8 * fade,
                    0
                  );
                }
              }
            }
          }
          const lastPt = b.trunk[b.trunk.length - 1];
          const gx = lastPt?.[0] ?? b.x ?? 0;
          const gz = lastPt?.[2] ?? b.z ?? 0;
          const gy = lastPt?.[1] ?? this._sampleHeight(sim, gx, gz);
          this._pushRing(gx, gy + 0.16, gz, boltRadius, [0.76, 0.48, 1.0], 2.1, fade * 0.85, 1);
          this._pushRing(
            gx,
            gy + 0.18,
            gz,
            boltRadius * lerp(1.3, 0.25, easeBolt),
            [0.58, 0.92, 1.0],
            2.4,
            fade * 0.94,
            1
          );
          continue;
        }

        const tx = b.x1 ?? b.targetX ?? b.x ?? 0;
        const tz = b.z1 ?? b.targetZ ?? b.z ?? 0;
        const ty = b.y1 ?? this._sampleHeight(sim, tx, tz);
        const sx = b.x0 ?? tx + (hash01(i * 7.1 + 3.0) - 0.5) * 9.0;
        const sz = b.z0 ?? tz + (hash01(i * 11.3 + 5.0) - 0.5) * 9.0;
        const sy = b.y0 ?? ty + 34.0;
        const seed = b.seed ?? i * 13.7 + Math.floor(time * 24);

        const segs = 8;
        let px = sx,
          py = sy,
          pz = sz;
        for (let s = 1; s <= segs; s++) {
          const f = s / segs;
          const jAmp = s === segs ? 0 : 2.1 * (1.0 - f * 0.4);
          const nx = lerp(sx, tx, f) + (hash01(seed + s * 3.1) - 0.5) * jAmp;
          const ny = lerp(sy, ty, f);
          const nz = lerp(sz, tz, f) + (hash01(seed + s * 5.7) - 0.5) * jAmp;

          // Dark cel-ink sheath + electric violet aura + blinding white-cyan core
          this._pushBeamRibbon(px, py, pz, nx, ny, nz, 0.34 * fade, camera, PALETTE.ink, 0.0, 0.85 * fade, 0);
          this._pushBeamRibbon(px, py, pz, nx, ny, nz, 0.24 * fade, camera, [0.58, 0.32, 1.0], 2.0, 0.82 * fade, 0);
          this._pushBeamRibbon(px, py, pz, nx, ny, nz, 0.11 * fade, camera, [0.82, 0.98, 1.0], 2.5, 0.98 * fade, 0);

          // Forked secondary branch every 2nd segment
          if (s >= 2 && s <= 6 && s % 2 === 0) {
            const bx = nx + (hash01(seed + s * 9.3) - 0.5) * 6.5;
            const by = ny - 3.5 - hash01(seed + s * 11.1) * 4.5;
            const bz = nz + (hash01(seed + s * 13.7) - 0.5) * 6.5;
            const mx = (nx + bx) * 0.5 + (hash01(seed + s * 17.1) - 0.5) * 1.4;
            const my = (ny + by) * 0.5;
            const mz = (nz + bz) * 0.5 + (hash01(seed + s * 19.3) - 0.5) * 1.4;
            this._pushBeamRibbon(nx, ny, nz, mx, my, mz, 0.12 * fade, camera, [0.68, 0.48, 1.0], 2.2, 0.85 * fade, 0);
            this._pushBeamRibbon(mx, my, mz, bx, by, bz, 0.07 * fade, camera, [0.85, 0.98, 1.0], 2.3, 0.72 * fade, 0);
          }
          px = nx;
          py = ny;
          pz = nz;
        }
        this._pushRing(tx, ty + 0.14, tz, boltRadius, [0.76, 0.48, 1.0], 2.0, fade * 0.82, 1);
        this._pushRing(
          tx,
          ty + 0.16,
          tz,
          boltRadius * lerp(1.3, 0.25, easeBolt),
          [0.58, 0.92, 1.0],
          2.2,
          fade * 0.9,
          1
        );
      }

      // Sleeper ambush warning / strike ground rings (friendly or sensor-exposed/sprung only)
      const sleepers = sim?.sleepers?.sleepers || sim?.sleepers?.pods || sim?.sleepers?.items || [];
      for (let i = 0; i < sleepers.length; i++) {
        const sp = sleepers[i];
        if (!sp || (sp.hp !== undefined && sp.hp <= 0)) continue;
        const sx = sp.x ?? sp.wx ?? ((sp.tx ?? 0) + 0.5) * TILE_SIZE;
        const sz = sp.z ?? sp.wz ?? ((sp.tz ?? 0) + 0.5) * TILE_SIZE;
        if (!inBounds(sx, sz)) continue;
        const isFriendly = ignoreFog || sp.team === localTeam;
        const exposed = (sp.exposedTimer || 0) > 0 || sp.state === 'sprung' || Boolean(sp.sprung);
        // exposedTimer belongs to the sleeper, not to a team: a hostile ring also needs the spot in the viewer's vision.
        if (!isFriendly && (!exposed || !this._isVisible(sim, sx, sz))) continue;

        const sy = (sp.y ?? this._sampleHeight(sim, sx, sz)) + 0.15;
        const blastR = sp.blastRadius || sp.triggerRadius || 7.5;
        if (sp.state === 'sprung' && (sp.sprungTimer ?? 0) < 0.85) {
          const tSprung = clamp((sp.sprungTimer ?? 0) / 0.85, 0, 1);
          const easeSprung = 1.0 - Math.pow(1.0 - tSprung, 2.4);
          const fadeSprung = 1.0 - tSprung;
          this._pushRing(sx, sy, sz, blastR, [1.0, 0.34, 0.24], 2.1, fadeSprung * 0.88, 1);
          this._pushRing(
            sx,
            sy + 0.03,
            sz,
            blastR * (0.18 + 0.86 * easeSprung),
            [0.36, 0.94, 1.0],
            2.3,
            fadeSprung * 0.94,
            1
          );
        } else if ((sp.exposedTimer || 0) > 0 && sp.state !== 'depleted') {
          const warnPulse = (time * 1.8 + i * 0.23) % 1.0;
          const easeWarn = 1.0 - Math.pow(1.0 - warnPulse, 2.0);
          this._pushRing(sx, sy, sz, blastR, [1.0, 0.42, 0.22], 1.9, 0.72, 1);
          this._pushRing(
            sx,
            sy + 0.02,
            sz,
            blastR * lerp(1.05, 0.25, easeWarn),
            [1.0, 0.76, 0.24],
            2.0,
            (1.0 - warnPulse) * 0.85,
            1
          );
        }
      }

      // Acid Surge luminous geyser rings & rising corrosive mist around seep nodes / focal spot
      if (dVis.acidSurgeActive) {
        const cin = dVis.cinematic;
        const isAcidCin = Boolean(cin?.active && (cin.type ?? cin.kind) === 'acid_surge');
        const fx = isAcidCin ? cin.focusX : (camera?.targetX ?? 64);
        const fz = isAcidCin ? cin.focusZ : (camera?.targetZ ?? 64);
        for (let g = 0; g < 6; g++) {
          const ang = (g / 6) * Math.PI * 2 + 0.35;
          const dist = g === 0 ? 0.5 : 4.5 + (g % 3) * 3.8;
          const gx = fx + Math.cos(ang) * dist;
          const gz = fz + Math.sin(ang) * dist;
          const gy = this._sampleHeight(sim, gx, gz) + 0.22;
          const pulse = (time * 0.75 + g * 0.19) % 1.0;
          const gCol: RgbColor = [0.48, 0.98, 0.24];
          this._pushRing(gx, gy, gz, 1.4 + pulse * 3.6, gCol, 2.1, (1.0 - pulse) * 0.88, 1);
          this._pushGroundGlyph(gx, gy + 0.02, gz, 1.9, [0.72, 1.0, 0.38], 1.85, 0.72, 10.0, 1, 0.5, g);
          this._pushVerticalColumn(
            gx,
            gy,
            gz,
            4.5 + pulse * 3.2,
            0.45 * (1.0 - pulse * 0.5),
            camera,
            gCol,
            1.9,
            (1.0 - pulse) * 0.52,
            1
          );
        }
      }
    }

    // 7. Expansion Pooled Particles (freighter wake, hulk smoke & embers)
    for (let i = 0; i < this._particles.length; i++) {
      const p = this._particles[i];
      if (!inBounds(p.x, p.z)) continue;
      const prog = clamp(1.0 - p.life / Math.max(0.01, p.maxLife), 0, 1);
      const fade = clamp((1.0 - prog) * Math.min(1.0, prog * 4.0 + 0.4), 0, 1);
      const sz = lerp(p.size, p.endSize, prog);
      this._pushBillboard(p.x, p.y, p.z, sz, sz, camera, p.col, p.emissive, p.alpha * fade, p.mode, 0);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  renderFx(sim: any, ctx: ExpansionRenderContext = {}): void {
    if (!this.initialized) this.init();
    const gl = this.gl;
    const camera = ctx.camera || null;
    const time = ctx.time ?? sim?.time ?? 0;

    // Option A: batch directly into host ComicRenderer's FX pass when requested
    if (ctx.useRendererFx && (this.renderer?._pushFxQuadRaw || this.renderer?._pushFxQuad)) {
      this._useRendererFx = true;
      this._buildFxGeometry(sim, ctx);
      this._useRendererFx = false;
      return;
    }

    // Option B: draw standalone via own dynamic FX buffer & fxOverlay program
    this._useRendererFx = false;
    this._fxVertCount = 0;
    this._fxIndexCount = 0;
    this._buildFxGeometry(sim, ctx);

    if (this._fxIndexCount === 0 || !gl || !this.fxBatch || !this.programs.fxOverlay) return;

    this.fxBatch.update(this._fxVerts, this._fxVertCount, this._fxIndices, this._fxIndexCount);

    const prog = this.programs.fxOverlay;
    const u = prog._uniforms ?? {};
    const width = this.renderer?.width || ctx.width || 1280;
    const height = this.renderer?.height || ctx.height || 720;

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);

    gl.useProgram(prog);
    const uboOk = Boolean(
      prog._hasCommonLightingUbo && camera && this.renderer?._syncCommonLightingUbo?.(camera, time)
    );
    if (!uboOk) {
      if (u.uViewProj && camera?.viewProj) gl.uniformMatrix4fv(u.uViewProj, false, camera.viewProj);
      if (u.uView && camera?.view) gl.uniformMatrix4fv(u.uView, false, camera.view);
      if (u.uInkColor) gl.uniform3fv(u.uInkColor, this.renderer?.inkColor || PALETTE.ink);
      if (u.uTime) gl.uniform1f(u.uTime, time);
      const hdrActive = Boolean(this.renderer?.hdrActive);
      const hdrP3 = Boolean(hdrActive && this.renderer?.hdrColorSpace === 'display-p3-linear');
      if (u.uHdrEnabled) gl.uniform1f(u.uHdrEnabled, hdrActive ? 1.0 : 0.0);
      if (u.uHdrP3) gl.uniform1f(u.uHdrP3, hdrP3 ? 1.0 : 0.0);
    }
    if (u.uResolution) gl.uniform2f(u.uResolution, width, height);

    if (this.renderer?.gbuffer?.rt1 && u.uDepthTex) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.renderer.gbuffer.rt1);
      setStaticSampler(gl, prog, 'uDepthTex', u.uDepthTex, 0);
    }

    gl.bindVertexArray(this.fxBatch.vao);
    gl.drawElements(gl.TRIANGLES, this._fxIndexCount, gl.UNSIGNED_INT, 0);

    if (this.renderer?._stats) {
      this.renderer._stats.drawCalls++;
      this.renderer._stats.triangles += this._fxIndexCount / 3;
      this.renderer._stats.fxVertices += this._fxVertCount;
    }

    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  render(sim: any, ctx: ExpansionRenderContext = {}): void {
    if (!this.initialized) this.init();
    const pass = ctx?.pass;
    if (pass === 'shadow') {
      this.renderShadow(sim, ctx);
      return;
    }
    if (pass === 'gbuffer') {
      this.renderGBuffer(sim, ctx);
      return;
    }
    if (pass === 'fx') {
      this.renderFx(sim, ctx);
      return;
    }
    if (!ctx?.skipMeshes) {
      this.renderGBuffer(sim, ctx);
    }
    this.renderFx(sim, ctx);
  }

  dispose(freeGpu = true): void {
    const gl = this.gl;
    const canFree = Boolean(freeGpu && gl && !gl.isContextLost?.());
    disposeSharedPartBatches(gl, this._partBatches, canFree);
    this._activeShadowBatches.length = 0;
    this._activeGbufBatches.length = 0;
    this._fallbackShadowParts.length = 0;
    this._fallbackGbufParts.length = 0;
    this._drawItemsActive.length = 0;
    this._collectedSeq = -1;
    this._collectedSim = null;

    if (this._maglevTrackCache) {
      if (canFree) destroyMesh(gl!, this._maglevTrackCache.gpuMesh);
      this._maglevTrackCache = null;
    }
    if (canFree) {
      for (let i = 0; i < this._ownedMeshes.length; i++) {
        destroyMesh(gl!, this._ownedMeshes[i]);
      }
      for (let i = 0; i < this._ownedPrograms.length; i++) {
        releaseProgram(gl!, this._ownedPrograms[i]);
      }
      if (this.fxBatch) {
        this.fxBatch.dispose();
      }
    }
    this._ownedMeshes = [];
    this._ownedPrograms = [];
    this.programs = {};
    this.models = {};
    this.fxBatch = null;
    this.initialized = false;
  }
}
