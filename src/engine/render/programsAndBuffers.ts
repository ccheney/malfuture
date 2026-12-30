/**
 * Shader program compilation, MRT G-Buffer / Bloom / RT-GI render targets,
 * model library normalization, and map data texture uploads.
 */

import type {
  BuildingState,
  DestructionKind,
  StructuralBreakup,
  FactionDef,
  SimulationLike,
  TeamState,
  UnitState,
} from '../../game/types.js';
import type { GroundDirtyRect, GroundLayersState } from './groundLayers.js';
import type { EntityPartBatch, EntityFrame } from './entityInstances.js';
import type { PropColumn, PropVisibility } from './propCulling.js';
import type { FxQuadBatch, FxQuads } from './fxInstances.js';
import { PROP_INSTANCE_STRIDE_BYTES, bindInstanceColumns } from './partBatchPool.js';
import type { FxQuadFn, FxQuadRawFn, FxQuadColorRawFn } from './subRendererCommon.js';
import { TILE_SIZE, MAP_SIZE, clamp } from '../math.js';
import { DISTRICT_STYLE_NEONS, PALETTE } from '../../assets/palette.js';
import { WAVE5_LIGHT_EMITTERS } from '../../assets/cityPropsWave5.js';
import { WAVE6_LIGHT_EMITTERS, WAVE6_NON_SHADOW_PROPS } from '../../assets/cityPropsWave6.js';
import { NON_BUILDING_PROP_TYPES, isCityBuildingProp } from '../../assets/propClassification.js';
import { WAVE7_LIGHT_EMITTERS, WAVE7_NON_SHADOW_PROPS } from '../../assets/cityPropsWave7.js';
import { SOLARPUNK_LIGHT_EMITTERS, SOLARPUNK_NON_SHADOW_PROP_TYPES } from '../../assets/solarpunk/index.js';
import {
  VERTEX_STRIDE_FLOATS,
  acquireProgram,
  bindMeshVertices,
  uploadMesh,
  createTexture2D,
  createFramebuffer,
  type CpuMeshInput,
} from '../gl.js';
import { wantMesh, type StoredMesh } from '../meshStore.js';
import { disposeEdgeSmoothing } from './edgeSmoothing.js';
import { disposeSmokeVolume } from './smokeVolume.js';
import { disposeScreenLight } from './screenLight.js';
import type { ScreenOutput } from './screenOutput.js';
import { createBloomChain, deleteBloomChain, type BloomChain } from './bloomChain.js';

export function computeVertexBounds(
  verts: ArrayLike<number>,
  stride = 14,
  ox = 0,
  oy = 0,
  oz = 0
): { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number } | null {
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (let i = 0; i < verts.length; i += stride) {
    const x = verts[i] + ox;
    const y = verts[i + 1] + oy;
    const z = verts[i + 2] + oz;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return Number.isFinite(minX) ? { minX, minY, minZ, maxX, maxY, maxZ } : null;
}
import {
  SHADOW_DEPTH_VS,
  SHADOW_DEPTH_FS,
  SHADOW_INSTANCED_VS,
  SHADOW_MATRIX_INSTANCED_VS,
  TERRAIN_CEL_VS,
  TERRAIN_CEL_FS,
  WORLD_RIM_FS,
  MESH_CEL_VS,
  MESH_CEL_FS,
  MESH_CEL_INSTANCED_VS,
  MESH_CEL_INSTANCED_FS,
  PROP_INSTANCED_VS,
  PROP_INSTANCED_FS,
  CRYSTAL_INSTANCED_VS,
  CRYSTAL_INSTANCED_FS,
  FULLSCREEN_VS,
  AMBIENT_OCCLUSION_FS,
  ATMOSPHERE_FS,
  BLOOM_DOWN_FS,
  BLOOM_UP_FS,
  REFLECTIONS_FS,
  EDGE_SMOOTHING_FS,
  RT_GI_FS,
  RT_BLUR_FS,
  SMOKE_VOLUME_FS,
  COMPOSITE_FS,
  FX_OVERLAY_VS,
  FX_OVERLAY_FS,
  ION_STORM_FS,
  UNIT_OUTLINE_SCREEN_FS,
  UNIT_OUTLINE_VS,
  UNIT_OUTLINE_FS,
  UNIT_OUTLINE_INSTANCED_VS,
  UNIT_OUTLINE_INSTANCED_FS,
  SIGNAGE_VS,
  SIGNAGE_FS,
} from '../shaders.js';
import { ICON_STUDIO_VS, ICON_STUDIO_FS } from './iconBaker.js';
import { DEAD_COLOR_STYLE } from '../../game/map/constants.js';
import type { TextureChanges } from '../../game/sim/textureChanges.js';
import { nextMapRect, uploadMapRect } from './mapTextureUpload.js';
import type { IconJob } from './iconBaker.js';
import { isRenderReducedMotion } from './postProcess.js';

export type GLContextLike = WebGL2RenderingContext;

export interface ProgramLike extends WebGLProgram {
  _uniforms: Record<string, WebGLUniformLocation | null>;
  _hasCommonLightingUbo?: boolean;
  _commonSamplersBound?: boolean;
  _boundSamplers?: Record<string, number>;
}

export interface RendererProgramSpec {
  key: string;
  vs: string;
  fs: string;
}

export interface RendererProgramMap {
  shadowDepth?: ProgramLike;
  shadowInstanced?: ProgramLike;
  shadowMatrixInstanced?: ProgramLike;
  terrainCel?: ProgramLike;
  worldRim?: ProgramLike;
  meshCel?: ProgramLike;
  meshCelInstanced?: ProgramLike;
  propInstanced?: ProgramLike;
  crystalInstanced?: ProgramLike;
  bloomDown?: ProgramLike;
  bloomUp?: ProgramLike;
  ambientOcclusion?: ProgramLike;
  reflections?: ProgramLike;
  atmosphere?: ProgramLike;
  edgeSmoothing?: ProgramLike;
  rtGi?: ProgramLike;
  rtBlur?: ProgramLike;
  smokeVolume?: ProgramLike;
  composite?: ProgramLike;
  fxOverlay?: ProgramLike;
  ionStorm?: ProgramLike;
  unitOutlineScreen?: ProgramLike;
  unitOutline?: ProgramLike;
  unitOutlineInstanced?: ProgramLike;
  signage?: ProgramLike;
  iconStudio?: ProgramLike;
  [key: string]: ProgramLike | undefined;
}

export type RgbTuple = [number, number, number] | readonly [number, number, number] | number[];

export interface FactionColorSet {
  primary: RgbTuple;
  secondary: RgbTuple;
  accent: RgbTuple;
  glow?: RgbTuple;
}

export interface MeshBounds {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface UploadedMeshLike {
  vao: WebGLVertexArrayObject | null;
  vbo?: WebGLBuffer | null;
  ebo?: WebGLBuffer | null;
  indexCount: number;
  vertexCount?: number;
  indexType?: number;
  lodCount?: number;
  stored?: StoredMesh;
  vertices?: Float32Array | number[] | null;
  indices?: Uint16Array | Uint32Array | number[] | null;
  bounds?: MeshBounds | null;
  parts?: ModelPartLike[];
  mesh?: UploadedMeshLike | null;
}

export interface ModelPartLike {
  vao: WebGLVertexArrayObject | null;
  vbo?: WebGLBuffer | null;
  ebo?: WebGLBuffer | null;
  indexCount: number;
  vertexCount?: number;
  indexType?: number;
  lodCount?: number;
  role?: string;
  minTier?: number;
  maxTier?: number;
  footContact?: Float32Array;
  wheelRadius?: number;
  retract?: number;
  feedPath?: import('../../assets/units/feed.js').FeedPath;
  pivot?: [number, number, number] | number[];
  parent?: string | null;
  _parentPart?: ModelPartLike | null;
  _parentIndex?: number;
  _batchGeometry?: UploadedMeshLike;
  bounds?: MeshBounds | null;
  stored?: StoredMesh;
  vertices?: Float32Array | number[] | null;
  indices?: Uint16Array | Uint32Array | number[] | null;
  mesh?: UploadedMeshLike | null;
}

export interface ModelEntryLike {
  lotRadius?: number;
  hasDrive?: boolean;
  independentSuspension?: boolean;
  parts?: ModelPartLike[] | Record<string, ModelPartLike>;
  bounds?: MeshBounds | null;
  vao?: WebGLVertexArrayObject | null;
  vbo?: WebGLBuffer | null;
  ebo?: WebGLBuffer | null;
  indexCount?: number;
  vertices?: Float32Array | number[] | null;
  indices?: Uint16Array | Uint32Array | number[] | null;
  mesh?: UploadedMeshLike | null;
  smokeAnchors?: Array<[number, number, number] | [number, number, number, number]>;
  nativeScale?: boolean;
}

export interface ModelLibraryLike {
  models?: Record<string, ModelEntryLike | null>;
  buildings?: Record<string, ModelEntryLike | null>;
  units?: Record<string, ModelEntryLike | null>;
  buildingsByFaction?: Record<string, Record<string, ModelEntryLike | null>>;
  unitsByFaction?: Record<string, Record<string, ModelEntryLike | null>>;
  crystals?: {
    viridian?: ModelEntryLike | ModelEntryLike[] | null;
    voltaic?: ModelEntryLike | ModelEntryLike[] | null;
    seep?: ModelEntryLike | null;
    [key: string]: ModelEntryLike | ModelEntryLike[] | null | undefined;
  };
  props?: Record<string, ModelEntryLike | null>;
  scenery?: Record<string, ModelEntryLike | null>;
  ambient?: Record<string, ModelEntryLike | null>;
  debris?: Record<string, ModelEntryLike | null>;
  wave2?: Record<string, ModelEntryLike | null>;
  features?: Record<string, ModelEntryLike | null>;
  [key: string]: unknown;
}

export interface DynamicBufferLike {
  vao: WebGLVertexArrayObject | null;
  vbo: WebGLBuffer | null;
  ebo: WebGLBuffer | null;
  indexCount: number;
  indexType: number;
  update: (vertices: Float32Array, vertexCount: number, indices: Uint32Array, indexCount: number) => void;
  dispose: () => void;
}

export interface FullscreenQuadLike {
  vao: WebGLVertexArrayObject | null;
  vbo: WebGLBuffer | null;
  vertexCount: number;
  dispose: () => void;
}

export interface ProceduralTexturesLike {
  hatchTex: WebGLTexture | null;
  noiseTex: WebGLTexture | null;
  terrainDetailTex?: WebGLTexture | null;
  panelInkTex: WebGLTexture | null;
  dispose: () => void;
}

export interface GBufferTargets {
  fbo: WebGLFramebuffer | null;
  rt0: WebGLTexture | null;
  rt1: WebGLTexture | null;
  rt2: WebGLTexture | null;
  depthRbo: WebGLRenderbuffer | null;
  width: number;
  height: number;
  floatHdr?: boolean;
}

export interface PingPongTargets {
  fboA: WebGLFramebuffer | null;
  fboB: WebGLFramebuffer | null;
  texA: WebGLTexture | null;
  texB: WebGLTexture | null;
  width: number;
  height: number;
}

export interface CullBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface EnvUniforms {
  snow: number;
  wetness: number;
  night: number;
  lightning: number;
  disasterReentry: number;
  ionStorm: number;
  acidLevelOffset: number;
}

export interface PerfReliefOptions {
  level?: number;
  dprCap?: number | null;
  maxParticles?: number | null;
  particleScale?: number;
  maxPointLights?: number | null;
  disableRtGi?: boolean;
  allowExtraShadows?: boolean;
  shadowSkip?: number;
  trimAmbientFx?: boolean;
  ambientTrafficScale?: number | null;
  signageIntervalMs?: number | null;
  maxEnvLights?: number | null;
  enableWetCurbSsr?: boolean;
}

export interface GraphicsOptions {
  quality?: string;
  shadows?: boolean;
  outlines?: boolean;
  bloom?: boolean;
  rayTracing?: boolean;
  cursorLight?: boolean;
}

export interface CursorLightState {
  active: boolean;
  intensity: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
}

export interface RenderStats {
  drawCalls: number;
  triangles: number;
  crystalInstances: number;
  pointLights: number;
  fxVertices: number;
  signageQuads: number;
  hasFloatRT1: boolean;
  hdrActive: boolean;
  colorSpace: string;
  resolution: [number, number];
}

export interface PropInstanceLike {
  id?: number | string;
  stage?: string;
  passable?: boolean;
  explosive?: boolean;
  type: string;
  x?: number;
  y?: number;
  z?: number;
  wx?: number;
  wz?: number;
  tx?: number;
  tz?: number;
  scale?: number;
  yaw?: number;
  seed?: number;
  colorStyle?: number;
  state?: string;
  hp?: number;
  maxHp?: number;
  hpMax?: number;
}

export interface PropChunk {
  cid: number;
  bitLo: number;
  bitHi: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  props: PropInstanceLike[];
  data: Float32Array;
}

export interface InstancedBatchPart {
  mesh: ModelPartLike;
  vao: WebGLVertexArrayObject;
}

export type { EntityPartBatch };

export interface OrbitalRocketStageLike {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  throttle: number;
  flameKind: string;
  caught: boolean;
  crashed: boolean;
  visible: boolean;
}

export interface OrbitalLaunchingRocketLike {
  /** Uniform presentation scale for a staged flight. Gameplay always uses 1. */
  readonly storyScale?: number;
  id?: number;
  team?: number;
  buildingId?: number;
  x: number;
  y: number;
  z: number;
  padX?: number;
  padY?: number;
  padZ?: number;
  dirX?: number;
  dirZ?: number;
  vy?: number;
  age?: number;
  duration?: number;
  phase?: string;
  satsDeployed?: boolean;
  padDestroyed?: boolean;
  booster?: OrbitalRocketStageLike;
  ship?: OrbitalRocketStageLike;
}

export interface OrbitalBurnupSatLike {
  id?: number;
  team?: number;
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  age?: number;
  duration?: number;
}

export interface OrbitalSatLike {
  team?: number;
  active?: boolean;
  x: number;
  z: number;
  radiusTiles?: number;
  startX?: number;
  startZ?: number;
  endX?: number;
  endZ?: number;
  progress?: number;
  passDuration?: number;
  passesRemaining?: number;
  maxPasses?: number;
  satCount?: number;
  launchingRockets?: OrbitalLaunchingRocketLike[];
  burnupSats?: OrbitalBurnupSatLike[];
}

export type EmitPooledParticleFn = (
  kind: string,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  size: number,
  endSize: number,
  maxLife: number,
  gravity: number,
  drag: number,
  bounce: number,
  rot: number,
  vrot: number,
  r: number,
  g: number,
  b: number,
  emissive: number,
  alpha: number,
  fxMode: number,
  destruction?: DestructionKind,
  finish?: import('../../game/destructionStyle.js').Finish
) => void;

export type TaperedBeamFn = (
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  widthA: number,
  widthB: number,
  camera: CameraLike,
  col: RgbTuple,
  emissive: number,
  alpha: number,
  mode: number,
  skipDepth?: number,
  phaseSeed?: number,
  detail?: number
) => void;

export interface RendererSharedCrystalFields {
  rtgi: PingPongTargets | null;
  crystalInstData: Float32Array;
  crystalInstCount: number;
  _viridianMesh: ModelPartLike | UploadedMeshLike | null;
  _voltaicMesh: ModelPartLike | UploadedMeshLike | null;
  viridianInstCount: number;
  voltaicInstCount: number;
  _crystalInstVbo: WebGLBuffer | null;
  _voltaicInstData: Float32Array;
  _voltaicInstVbo: WebGLBuffer | null;
  _crystalVaos: Map<ModelPartLike | UploadedMeshLike, WebGLVertexArrayObject>;
}

export interface RendererSharedMatrixFields {
  _modelMat: Float32Array;
  _localPartMat: Float32Array;
  _worldPartMat: Float32Array;
  _tmpMatA: Float32Array;
  _tmpMatB: Float32Array;
  _tmpMatC: Float32Array;
  _normalMat: Float32Array;
  _lightView: Float32Array;
  _lightProj: Float32Array;
  _lightViewProj: Float32Array;
  _lightEye: Float32Array;
  _lightTarget: Float32Array;
  _lightUp: Float32Array;
}

export interface RendererSharedIconFields {
  _ruinSmokeAccum: number;
  _iconCache: Record<string, Record<string, string>>;
  _iconFbo: WebGLFramebuffer | null;
  _iconColorTex: WebGLTexture | null;
  _iconDepthRb: WebGLRenderbuffer | null;
  _iconProgram: ProgramLike | null;
  _iconCanvas: HTMLCanvasElement | null;
  _iconPixels: Uint8Array | null;
  _iconJob: IconJob | null;
  _stats: RenderStats;
}

export interface PropBatch {
  /** Missing when the model has no vertex data to measure. Every instance is then drawn. */
  column?: PropColumn;
  visibility?: PropVisibility;
  type: string;
  scaleMult: number;
  heightScale: number;
  count: number;
  camVisibleCount?: number;
  visibleCount: number;
  vbo: WebGLBuffer | null;
  instData: Float32Array;
  props: PropInstanceLike[];
  chunks: PropChunk[];
  chunkGrid: number;
  chunkSize: number;
  _lastCamMaskLo?: number;
  _lastCamMaskHi?: number;
  _lastMaskLo: number;
  _lastMaskHi: number;
  _dirty: boolean;
  parts: InstancedBatchPart[];
  castShadow: boolean;
}

export interface DebrisBatch {
  key: string;
  maxCount: number;
  count: number;
  vbo: WebGLBuffer | null;
  instData: Float32Array;
  parts: InstancedBatchPart[];
}

export interface DebrisBatches {
  rubbleMound: DebrisBatch | null;
  unitWreck: DebrisBatch | null;
  [key: string]: DebrisBatch | null;
}

export interface AmbientBatch {
  key: string;
  maxCount: number;
  count: number;
  vbo: WebGLBuffer | null;
  instData: Float32Array;
  parts: InstancedBatchPart[];
  castShadow: boolean;
}

export interface AmbientBatches {
  hoverCar: AmbientBatch | null;
  groundCar: AmbientBatch | null;
  civilian: AmbientBatch | null;
  [key: string]: AmbientBatch | null;
}

export interface PooledParticle {
  kind: string;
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
  gravity: number;
  drag: number;
  bounce: number;
  rot: number;
  vrot: number;
  r: number;
  g: number;
  b: number;
  emissive: number;
  alpha: number;
  fxMode: number;
  finish?: import('../../game/destructionStyle.js').Finish;
  destruction?: DestructionKind;
}

export interface BlastEffectLike {
  sourceUnitId?: number;
  team?: number;
  yaw?: number;
  projectile?: string;
  id?: string | number | null;
  kind?: string;
  type?: string;
  x?: number;
  y?: number;
  z?: number;
  x0?: number;
  y0?: number;
  z0?: number;
  x1?: number;
  y1?: number;
  z1?: number;
  x2?: number;
  y2?: number;
  z2?: number;
  tx?: number;
  ty?: number;
  tz?: number;
  radius?: number;
  height?: number;
  size?: number;
  life?: number;
  maxLife?: number;
  big?: boolean;
  light?: boolean;
  shake?: number;
  blastProfile?: string;
  finish?: import('../../game/destructionStyle.js').Finish;
  destruction?: DestructionKind;
  loadFraction?: number;
  toxic?: boolean;
  variant?: number;
  attack?: boolean;
  color?: string | RgbTuple;
}

export interface RenderEntityData {
  packing?: boolean;
  kind?: string;
  weapon?: UnitState['weapon'];
  _isFogGhost?: boolean;
  prevVz?: number;
  towingTargetId?: number | null;
  towingTargetKind?: string | null;
  rallyPoint?: BuildingState['rallyPoint'];
  inCryoLeak?: boolean;
  hasRelicId?: number | null;
  garrisonedIn?: UnitState['garrisonedIn'];
  cryoChillTimer?: number;
  id?: number;
  type?: string;
  team?: number;
  faction?: string;
  tx?: number;
  tz?: number;
  w?: number;
  h?: number;
  x?: number;
  y?: number;
  z?: number;
  prevX?: number;
  prevZ?: number;
  yaw?: number;
  prevYaw?: number;
  turretYaw?: number;
  hp?: number;
  maxHp?: number;
  vx?: number;
  vz?: number;
  speedNow?: number;
  moving?: boolean;
  roll?: number;
  angularVel?: number;
  windRoll?: number;
  walkPhase?: number;
  recoil?: number;
  fireFlash?: number;
  firingRevealTimer?: number;
  _engagedTargetId?: number | string | null;
  hitFlash?: number;
  unloading?: boolean;
  processingActive?: boolean;
  active?: boolean;
  charge?: number;
  built?: boolean;
  buildProgress?: number;
  poweredOff?: boolean;
  lowPower?: boolean;
  wallMask?: number;
  wallTier?: number;
  gateOpen?: number;
  yardTier?: number;
  upgradingTier?: number;
  upgradeProgress?: number;
  wonderStage?: number;
  stage?: number;
  droneReserve?: number;
  droneDeployed?: number;
  droneMax?: number;
  trainProgress?: number;
  sleeperState?: string;
  furnaceStacks?: number;
  harmonicTier?: number;
  shieldHp?: number;
  maxShieldHp?: number;
  cooldownRemaining?: number;
  fullCooldown?: number;
  cargo?: number;
  cargoCapacity?: number;
  cargoType?: string;
  cargoVariant?: number;
  passengerCount?: number;
  state?: string;
  flying?: boolean;
  hoverHeight?: number;
  maglev?: boolean;
  hoverOffset?: number;
  radius?: number;
  selected?: boolean;
  dead?: boolean;
  rallyX?: number;
  rallyZ?: number;
  empTimer?: number;
  waypoints?: Array<unknown>;
  patrolPoints?: Array<unknown>;
  irradiated?: boolean;
  takingRad?: boolean;
  burnTimer?: number;
  snowCover?: number;
  stealthed?: boolean;
  selfRepairActive?: boolean;
  animPhase?: number;
  scale?: number;
  rocketStage?: string;
  rocketProgress?: number;
  flightCount?: number;
  catchCarriageY?: number;
  catchArmClose?: number;
  missionPhase?: string;
  vetRank?: number;
  isLeviathan?: boolean;
}

export interface RenderableItem {
  joints?: import('./poseSamples.js').JointPose;
  finish?: number;
  fractureAge?: number;
  entity: RenderEntityData;
  model: { parts: ModelPartLike[]; hasDrive?: boolean; independentSuspension?: boolean };
  isBuilding: boolean;
  inCamera: boolean;
  inShadow: boolean;
  wx: number;
  wy: number;
  wz: number;
  yaw: number;
  pitch?: number;
  roll?: number;
  sx: number;
  sy: number;
  sz: number;
  objectId: number;
  factionColors: FactionColorSet;
  emissiveBoost: number;
  buildProgress: number;
  hitFlash: number;
  liveTelemetryAllowed?: boolean;
  _partMats?: Array<Float32Array | null>;
  _barrelTip?: Float32Array;
  _matsReady?: boolean;
}

export interface CameraLike {
  hatchTexture?: WebGLTexture | null;
  targetX?: number;
  targetZ?: number;
  height?: number;
  eye: Float32Array;
  view: Float32Array;
  proj?: Float32Array;
  viewProj: Float32Array;
  invViewProj?: Float32Array;
  getFrustumGroundQuad?: (yPlane?: number) => Array<[number, number]> | null;
  addShake?: (amount: number) => void;
}

export interface RenderCrystalNode {
  x?: number;
  y?: number;
  z?: number;
  tx?: number;
  tz?: number;
  amount?: number;
  scale?: number;
  sproutScale?: number;
  yaw?: number;
  phase?: number;
  type?: string | number;
  variant?: number;
}

export interface RenderCrystalSystem {
  rootTextureChanges?: Readonly<TextureChanges>;
  renderVersion?: number;
  version?: number;
  rootTexData?: Uint8Array;
  rootsViridian?: ArrayLike<number>;
  viridianRoots?: ArrayLike<number>;
  rootsVoltaic?: ArrayLike<number>;
  voltaicRoots?: ArrayLike<number>;
  roots?: ArrayLike<number>;
  variant?: ArrayLike<number | string>;
  type?: ArrayLike<number | string>;
  types?: ArrayLike<number | string>;
  crystalType?: ArrayLike<number | string>;
  moisture?: ArrayLike<number>;
  instanceData?: Float32Array;
  instanceCount?: number;
  amount?: ArrayLike<number>;
  amounts?: ArrayLike<number>;
  sproutTime?: ArrayLike<number>;
}

export interface RenderMapLike {
  id?: string;
  urbanDistricts?: readonly { kind?: string; cx?: number; cz?: number; radius?: number }[];
  waterLevel?: number;
  maglevRoute?: readonly { x: number; z: number }[];
  seed?: number;
  width?: number;
  size?: number;
  heights?: Float32Array | number[];
  cornerHeights?: Float32Array;
  tiles?: ArrayLike<string | number>;
  biomes?: ArrayLike<number>;
  moisture?: ArrayLike<number>;
  craterDepth?: Float32Array;
  mapTheme?: { ground?: readonly (string | undefined)[]; naturalSet?: string };
  walkGrid?: ArrayLike<number>;
  props?: PropInstanceLike[];
  seepNodes?: Array<Record<string, any>>;
  seeps?: Array<Record<string, any>>;
  crystals?: RenderCrystalNode[] | RenderCrystalSystem;
  waystations?: PropInstanceLike[];
  terrainMesh?: {
    vao?: WebGLVertexArrayObject | null;
    vbo?: WebGLBuffer | null;
    ebo?: WebGLBuffer | null;
    indexCount?: number;
    vertices?: Float32Array | number[];
    indices?: Uint16Array | Uint32Array | number[];
  };
  getHeightAt?: (wx: number, wz: number) => number;
  getHeightAtWorld?: (wx: number, wz: number) => number;
  worldToTile?: (wx: number, wz: number) => { tx: number; tz: number };
  geoVents?: Array<Record<string, any>>;
  bridges?: Array<Record<string, any>>;
  viaducts?: Array<Record<string, any>>;
  tunnels?: Array<Record<string, any>>;
  edgePortals?: Array<Record<string, any>>;
  ambientEmitters?: Array<Record<string, any>>;
  waterfalls?: Array<Record<string, any>>;
  sluices?: Array<Record<string, any>>;
  sluiceGates?: Array<Record<string, any>>;
  vignettes?: Array<Record<string, any>>;
  coverFields?: Array<{
    id?: string;
    siteId?: string;
    kitId?: string;
    tx?: number;
    tz?: number;
    x?: number;
    z?: number;
    radius?: number;
    damageMult?: number;
  }>;
}

export interface RenderFogLike {
  textureVersion?: number;
  textureChanges?: Readonly<TextureChanges>;
  version?: number;
  texData?: Uint8Array | null;
  grid?: ArrayLike<number>;
  isWorldVisible?: (wx: number, wz: number) => boolean;
  isWorldExplored?: (wx: number, wz: number) => boolean;
  isFootprintExplored?: (tx: number, tz: number, w: number, h: number) => boolean;
  isExplored?: (tx: number, tz: number) => boolean;
}

export interface RenderSimulationLike {
  legends?: import('../../game/sim/legends.js').LegendSystem;
  readonly campaignRuntime?: { readonly scenarioId: string; getFlag?: (key: string) => unknown } | null;
  structuralBreakups?: StructuralBreakup[];
  tick?: number;
  time?: number;
  isNetClient?: boolean;
  localTeam?: number;
  playerTeam?: number;
  winner?: number | null;
  gameOver?: boolean;
  mutators?: {
    sceneRules?: boolean;
    [key: string]: unknown;
  };
  teams?: Array<TeamState | Record<string, any>>;
  units?: Array<UnitState | RenderEntityData>;
  buildings?: Array<BuildingState | RenderEntityData>;
  map?: RenderMapLike | null;
  fog?: RenderFogLike | ArrayLike<number> | null;
  fogOfWar?: ArrayLike<number>;
  playerFog?: ArrayLike<number>;
  crystalSim?: RenderCrystalSystem | null;
  crystals?: RenderCrystalSystem | RenderCrystalNode[] | null;
  crystalGrid?: RenderCrystalSystem | null;
  snowTrackGrid?: Uint8Array | null;
  snowTrackVersion?: number;
  snowTrackSize?: number;
  terrainFullDirty?: boolean;
  terrainVersion?: number;
  terrainDirtyBounds?: { minTx: number; maxTx: number; minTz: number; maxTz: number } | null;
  propsDirty?: boolean;
  propsVersion?: number;
  influenceDirty?: boolean;
  _influenceVersion?: number;
  influenceField?: ArrayLike<number>;
  craters?: Array<{ x?: number; z?: number; depth?: number; time?: number; bornAt?: number; radius?: number }>;
  salvageNodes?: Array<{
    id: number;
    x: number;
    y?: number;
    z: number;
    tx?: number;
    tz?: number;
    owner: number;
    captureTeam?: number;
    captureProgress?: number;
    animPhase?: number;
  }>;
  scrapFields?: Array<{
    id: number;
    tx?: number;
    tz?: number;
    x?: number;
    y?: number;
    z?: number;
    yaw?: number;
    amount?: number;
    maxAmount?: number;
    isStarter?: boolean;
    isWreckagePile?: boolean;
    hulkPieceId?: number;
  }>;
  seeps?: Array<Record<string, any>>;
  previewProp?: PropInstanceLike | null;
  dynamicProps?: PropInstanceLike[];
  rubblePiles?: Array<{
    id?: number;
    x?: number;
    y?: number;
    z?: number;
    scale?: number;
    yaw?: number;
    colorStyle?: number;
    smokeUntil?: number;
  }>;
  wreckage?: Array<{
    id?: number;
    x?: number;
    y?: number;
    z?: number;
    scale?: number;
    yaw?: number;
    colorStyle?: number;
    smokeUntil?: number;
  }>;
  hoverTraffic?: Array<{
    x: number;
    y?: number;
    z: number;
    vx?: number;
    vz?: number;
    yaw?: number;
    scale?: number;
    tier?: number;
    colorStyle?: number;
  }>;
  groundTraffic?: Array<{
    x: number;
    y?: number;
    z: number;
    yaw?: number;
    scale?: number;
    alive?: boolean;
    colorStyle?: number;
  }>;
  civilians?: Array<{
    x?: number;
    y?: number;
    z?: number;
    yaw?: number;
    scale?: number;
    bobPhase?: number;
    colorStyle?: number;
  }>;
  lights?: Array<{
    x: number;
    y?: number;
    z: number;
    radius?: number;
    r?: number;
    g?: number;
    b?: number;
    intensity?: number;
    life?: number;
    maxLife?: number;
  }>;
  effects?: BlastEffectLike[];
  fx?: BlastEffectLike[];
  beams?: Array<{
    kind?: string;
    x0: number;
    y0: number;
    z0: number;
    x1: number;
    y1: number;
    z1: number;
    life?: number;
    maxLife?: number;
  }>;
  projectiles?: Array<{
    attackerType?: string;
    team?: number;
    kind?: string;
    type?: string;
    duration?: number;
    progress?: number;
    splash?: number;
    startX?: number;
    startY?: number;
    startZ?: number;
    x: number;
    y?: number;
    z: number;
    prevX?: number;
    prevY?: number;
    prevZ?: number;
    vx?: number;
    vy?: number;
    vz?: number;
    tx?: number;
    ty?: number;
    tz?: number;
  }>;
  activeSwarms?: Array<{
    timer?: number;
    launchX?: number;
    launchY?: number;
    launchZ?: number;
    targetY?: number;
    attackDuration?: number;
    id?: number;
    team: number;
    faction?: string;
    phase?: string;
    count?: number;
    maxCount?: number;
    x?: number;
    y?: number;
    z?: number;
    prevX?: number;
    prevY?: number;
    prevZ?: number;
    targetX?: number;
    targetZ?: number;
    launcherId?: number;
    launcherIsBuilding?: boolean;
  }>;
  repairDrones?: Array<{
    ownerUnitId?: number;
    slotIndex?: number;
    targetId?: number | string | null;
    targetKind?: string;
    empTimer?: number;
    id?: number;
    team: number;
    hp: number;
    hitFlash?: number;
    phase?: string;
    x?: number;
    y?: number;
    z?: number;
    prevX?: number;
    prevY?: number;
    prevZ?: number;
    hoverHeight?: number;
    yaw?: number;
    beamActive?: boolean;
    beamX?: number;
    beamY?: number;
    beamZ?: number;
  }>;
  unitRepairDrones?: Array<{
    id?: number;
    team: number;
    ownerUnitId?: number;
    slotIndex?: number;
    slotCount?: number;
    hp: number;
    maxHp?: number;
    hitFlash?: number;
    phase?: string;
    orbitSeed?: number;
    x?: number;
    y?: number;
    z?: number;
    prevX?: number;
    prevY?: number;
    prevZ?: number;
    yaw?: number;
    beamActive?: boolean;
    beamX?: number;
    beamY?: number;
    beamZ?: number;
  }>;
  alertPings?: Array<{
    age?: number;
    duration?: number;
    maxLife?: number;
    x?: number;
    z?: number;
    wx?: number;
    wz?: number;
    life?: number;
    kind?: string;
  }>;
  reconZones?: Array<{
    tx?: number;
    tz?: number;
    maxLife?: number;
    x?: number;
    z?: number;
    wx?: number;
    wz?: number;
    radius?: number;
    radiusTiles?: number;
    life?: number;
    team?: number;
  }>;
  orbitalSat?: OrbitalSatLike | null;
  orbitalSats?: OrbitalSatLike[];
  dayNight?: { enabled?: boolean; timeOfDay?: number } | null;
  weather?: {
    enabled?: boolean;
    type?: string;
    precipIntensity?: number;
    windSpeed?: number;
    windX?: number;
    windZ?: number;
    snowDepth?: number;
    wetness?: number;
    lightningFlash?: number;
    /** Blackout Megaplex neon rain: tints rain streaks cyan. */
    neonRain?: boolean;
  } | null;
  lowPower?: Record<string, boolean>;
  doomsday?: {
    active?: boolean;
    globalTelemetry?: boolean;
    config?: { globalTelemetry?: boolean; catalystCooldownSec?: number };
    getCatalystBaseCooldownSec?: () => number;
    launchers?: Map<number, { cooldownRemaining?: number; fullCooldown?: number }>;
  } | null;
  relics?: SimulationLike['relics'];
  hazards?: SimulationLike['hazards'];
  worldMechanics?: {
    waystations?: PropInstanceLike[];
    sacredSites?: Array<Record<string, any>>;
    techLandmarks?: Array<Record<string, any>>;
    garrisons?: Array<Record<string, any>>;
    bridges?: Array<Record<string, any>>;
    [key: string]: unknown;
  } | null;
  waystations?: PropInstanceLike[];
  isEnemyTeam?: (teamA: number, teamB: number) => boolean;
  hasExitApron?: (type: string) => boolean;
  getFaction?: (team: number) => FactionDef;
  [key: string]: unknown;
}

export interface RenderPlacementState {
  type: string;
  tx?: number;
  tz?: number;
  w?: number;
  h?: number;
  valid?: boolean;
  willBulldoze?: boolean;
  tileMask?: ArrayLike<boolean | number>;
  lineTiles?: Array<{ tx: number; tz: number; valid?: boolean; willBulldoze?: boolean }>;
}

export interface RenderHoverWorld {
  wx?: number;
  wy?: number;
  wz?: number;
  x?: number;
  y?: number;
  z?: number;
  active?: boolean;
}

export interface RenderUiStateLike {
  canvasCssWidth?: number;
  reducedMotion?: boolean;
  paused?: boolean;
  modalOpen?: boolean;
  hoverWorld?: RenderHoverWorld | null;
  selectedIds?: Set<number> | null;
  placement?: RenderPlacementState | null;
  ripples?: Array<{ x: number; z: number; startTime?: number; duration?: number; radius?: number; color?: RgbTuple }>;
  orderMarkers?: Array<{ wx: number; wy?: number; wz: number; bornAt?: number; kind?: string }>;
  hoveredMapObject?: { kind?: string; id?: unknown } | null;
  selectedMapObject?: { kind?: string; id?: unknown } | null;
}

export interface ExpansionRendererLike {
  initialized?: boolean;
  setModelLibrary: (modelLibrary: ModelLibraryLike) => void;
  getEnvironmentOverrides?: (sim: RenderSimulationLike | null | undefined) => {
    disasterReentry?: number;
    ionStorm?: number;
    acidLevelOffset?: number;
  } | null;
  renderShadow?: (sim: RenderSimulationLike | null | undefined, ctx: Record<string, unknown>) => void;
  renderGBuffer?: (sim: RenderSimulationLike | null | undefined, ctx: Record<string, unknown>) => void;
  renderFx?: (sim: RenderSimulationLike | null | undefined, ctx: Record<string, unknown>) => void;
}

export interface Wave2RendererLike {
  initialized?: boolean;
  setModels?: (modelLibrary: ModelLibraryLike) => void;
  drawShadow?: (
    lightViewProj: Float32Array | { lightViewProj?: Float32Array; bounds?: CullBounds | null; alpha?: number },
    sim: RenderSimulationLike | null | undefined,
    time: number
  ) => void;
  drawGBuffer?: (
    viewProj:
      | Float32Array
      | { viewProj: Float32Array; view?: Float32Array; camera?: CameraLike; time?: number; alpha?: number },
    sim: RenderSimulationLike | null | undefined,
    time: number
  ) => void;
  drawComposite?: (
    viewProj:
      | Float32Array
      | {
          viewProj: Float32Array;
          view?: Float32Array;
          camera?: CameraLike;
          width?: number;
          height?: number;
          uiState?: RenderUiStateLike | null;
          time?: number;
        },
    sim: RenderSimulationLike | null | undefined,
    time: number
  ) => void;
}

export interface RendererContext
  extends RendererSharedCrystalFields, RendererSharedMatrixFields, RendererSharedIconFields {
  canvas?: HTMLCanvasElement;
  gl: GLContextLike;
  width: number;
  height: number;
  ignoreFog: boolean;
  hasFloatRT1: boolean;
  hdrEnabled: boolean;
  hdrActive: boolean;
  hdrPeak: number;
  screenOutput?: ScreenOutput;
  hdrColorSpace: string;
  cursorLightEnabled: boolean;
  _cursorLight: CursorLightState;
  graphics: GraphicsOptions;
  perfRelief: PerfReliefOptions;
  programs: RendererProgramMap;
  procTex: ProceduralTexturesLike;
  quad: FullscreenQuadLike;
  fxBatch: FxQuadBatch;
  _fxBuf: FxQuads;
  mapSize: number;
  mapWorldSize: number;
  map: RenderMapLike | null;
  terrainMesh: UploadedMeshLike | null;
  _terrainVerts: Float32Array | null;
  modelLibrary: ModelLibraryLike | null;
  staticProps: PropInstanceLike[];
  _propBatches: PropBatch[];
  _ambientBatches: AmbientBatches;
  _debrisBatches: DebrisBatches;
  _towLoads?: Map<number, { x: number; y: number; z: number }>;
  _ambientCullBounds: CullBounds | null;
  _drawListBuf?: RenderableItem[];
  _visibleBarrelTips?: Map<number, Float32Array>;
  _shadowCullBounds: CullBounds | null;
  rootTex: WebGLTexture | null;
  fogTex: WebGLTexture | null;
  biomeTex: WebGLTexture | null;
  roadTex: WebGLTexture | null;
  influenceTex: WebGLTexture | null;
  cityGlowTex: WebGLTexture | null;
  cityGlowSize: number;
  _cityGlowPixels: Uint8Array;
  smokeNoise3D?: WebGLTexture | null;
  snowTrackTex: WebGLTexture | null;
  snowTrackSize: number;
  bakedLightTex: WebGLTexture | null;
  decalMapTex: WebGLTexture | null;
  decalAtlasTex: WebGLTexture | null;
  heightFieldTex: WebGLTexture | null;
  groundLayers: GroundLayersState | null;
  _rootPixels: Uint8Array;
  _fogPixels: Uint8Array;
  _fogDisplayFloat?: Float32Array | null;
  _fogSmokeFloat?: Float32Array | null;
  _fogDisplayPixels?: Uint8Array | null;
  _fogFadeActive?: boolean;
  _fogFadeInitialized?: boolean;
  _fogFadeMinX?: number;
  _fogFadeMinZ?: number;
  _fogFadeMaxX?: number;
  _fogFadeMaxZ?: number;
  _biomePixels: Uint8Array;
  _roadPixels: Uint8Array;
  _influencePixels: Uint8Array;
  _lastFogVersion: number;
  _lastRootVersion: number;
  _lastCrystalVersion: number;
  _lastPropsVersion: number;
  _lastTerrainVersion: number;
  _lastCraterTexVersion: number;
  _lastSnowTrackVersion: number;
  _lastInfluenceSim: unknown;
  _lastInfluenceRevision?: number;
  _lastCraterHeatRefresh: number;
  _nextCraterHeatRefresh?: number;
  _lastUnversionedCrater?: object;
  _lastFogRef: unknown;
  _lastRootRef: unknown;
  _lastCrystalRef: unknown;
  shadowDepthTex: WebGLTexture | null;
  shadowFbo: WebGLFramebuffer | null;
  gbuffer: GBufferTargets | null;
  bloom: BloomChain | null;
  sunDir: Float32Array;
  sunColor: Float32Array;
  skyAmbient: Float32Array;
  shadowTint: Float32Array;
  inkColor: Float32Array;
  fogExploredTint: Float32Array;
  hazeColor: Float32Array;
  _envUniforms: EnvUniforms;
  _shadowDirty?: boolean;
  _lastShadowTargetX?: number;
  _lastShadowTargetZ?: number;
  _lastShadowHalfSpan?: number;
  _lastShadowSunX?: number;
  _lastShadowSunY?: number;
  _lastShadowSunZ?: number;
  _pointLightPosRad: Float32Array;
  _pointLightColor: Float32Array;
  _pointLightCount: number;
  _commonLightingUbo?: WebGLBuffer | null;
  _commonLightingData?: Float32Array;
  _frameRenderSeq?: number;
  _distantModels?: boolean;
  /** The units and buildings selected in this frame. */
  _selectedIds?: Set<number> | null;
  _timeOfficeClock?: import('./timeOfficeClock.js').TimeOfficeClock;
  _commonTexturesBoundSeq?: number;
  _uboSyncedSeq?: number;
  _uboSyncedTime?: number;
  _uboSyncedCam?: CameraLike | null;
  _uboSyncedIgnoreFog?: boolean;
  _uboSyncedRange?: number;
  _uboSyncedGlowCeiling?: number;
  _uboSyncedDisableSsr?: boolean;
  _introPowerWave?: Float32Array;
  _introWavePath?: Float32Array;
  _introDayGrade?: number;
  _entityPartBatches?: Map<ModelPartLike, EntityPartBatch>;
  _entityFrame?: EntityFrame;
  _particles: PooledParticle[];
  _particleCursor: number;
  _particleRng: number;
  _seenFxIds: Set<string | number>;
  expansionRenderer?: ExpansionRendererLike | null;
  wave2Renderer?: Wave2RendererLike | null;

  // Methods mixed into ComicRenderer.prototype
  _createInstancedVao: (
    mesh: ModelPartLike | UploadedMeshLike,
    instVbo: WebGLBuffer | null
  ) => WebGLVertexArrayObject | null;
  _disposeRenderTargets: (freeGpu?: boolean) => void;
  _uploadMapTex: (tex: WebGLTexture | null, pixels: Uint8Array, w: number, h: number) => void;
  _updateSnowTrackTexture: (sim: RenderSimulationLike | null | undefined) => void;
  _updateGroundLayers?: (sim: RenderSimulationLike | null | undefined) => void;
  _setupCrystalInstancing: () => void;
  _rebuildPropBatches: () => void;
  _disposePropBatches: (freeGpu?: boolean) => void;
  _setupAmbientBatches: () => void;
  _disposeAmbientBatches: (freeGpu?: boolean) => void;
  _setupDebrisBatches: () => void;
  _disposeDebrisBatches: (freeGpu?: boolean) => void;
  _computeAmbientCullBounds: (camera: CameraLike) => CullBounds;
  _isWorldVisible: (sim: RenderSimulationLike | null | undefined, wx: number, wz: number) => boolean;
  _isFriendlyTeam: (sim: RenderSimulationLike | null | undefined, teamId: number) => boolean;
  _getEntityTeamColors: (
    sim: RenderSimulationLike | null | undefined,
    entity: RenderEntityData | { team?: number } | null
  ) => FactionColorSet;
  _isBuildingExplored: (
    sim: RenderSimulationLike | null | undefined,
    tx: number,
    tz: number,
    w: number,
    h: number
  ) => boolean;
  _getShadowHalfSpan: (camera: CameraLike) => number;
  _initCommonLightingUbo?: () => void;
  _syncCommonLightingUbo?: (camera: CameraLike | null | undefined, time: number) => boolean;
  _bindCommonLightingUniforms: (program: ProgramLike, camera: CameraLike, time: number) => void;
  _ensureBloomTargets?: () => BloomChain | null;
  _ensureRtgiTargets?: () => PingPongTargets | null;
  _disposeBloomTargets?: (freeGpu?: boolean) => void;
  _disposeRtgiTargets?: (freeGpu?: boolean) => void;
  _disposeEntityPartBatches?: (freeGpu?: boolean) => void;
  _drawEntitiesShadowInstanced?: (
    drawList: RenderableItem[],
    sim: RenderSimulationLike | null | undefined,
    time: number
  ) => boolean;
  sampleTerrainHeight: (wx: number, wz: number) => number;
  _applyTerrainPlacementUniforms: (
    tProg: ProgramLike,
    sim: RenderSimulationLike | null | undefined,
    uiState: RenderUiStateLike | null | undefined
  ) => void;
  _drawTerrainGBuffer: (
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    uiState: RenderUiStateLike | null | undefined
  ) => void;
  _drawInstancedGBuffer: (camera: CameraLike, time: number) => void;
  _drawEmissiveSpritesAndSmokePass?: (
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number
  ) => void;
  _pushAmbientLifeFx?: (
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    fxBounds: CullBounds
  ) => void;
  _drawEntitiesGBuffer: (
    drawList: RenderableItem[],
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number
  ) => void;
  _ensurePartMats?: (item: RenderableItem, time: number, sim: RenderSimulationLike | null | undefined) => void;
  _drawUnitZoomOutlines: (
    drawList: RenderableItem[],
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    cssWidth?: number
  ) => void;
  _getBuildingModel: (type: string, faction?: string) => ModelEntryLike | null;
  _getUnitModel: (type: string, faction?: string) => ModelEntryLike | null;
  _extractPrimaryMesh: (entry: ModelEntryLike | ModelEntryLike[] | null | undefined) => ModelPartLike | null;
  _shouldSkipPart: (
    part: ModelPartLike,
    entity: RenderEntityData | null | undefined,
    isBuilding: boolean,
    sim?: RenderSimulationLike | null,
    liveTelemetryAllowed?: boolean
  ) => boolean;
  _computeNormalMat3: (m: Float32Array) => Float32Array;
  _computePartMatrix: (
    out: Float32Array,
    parentMat: Float32Array,
    part: ModelPartLike,
    entity: RenderEntityData,
    isBuilding: boolean,
    time: number,
    sim: RenderSimulationLike | null | undefined,
    allParts?: ModelPartLike[] | null,
    cachedSm?: import('../wave2Renderer.js').UnitSecondaryMotion | null,
    cachedStateLower?: string | null,
    liveTelemetryAllowed?: boolean,
    drive?: import('./buildingDrives.js').DriveClock,
    unitPose?: import('./unitAnim.js').UnitPose,
    joints?: import('./poseSamples.js').JointPose
  ) => void;
  _randP: () => number;
  _randRange: (min: number, max: number) => number;
  _pushParticle: (p: PooledParticle) => void;
  _emitPooledParticle: EmitPooledParticleFn;
  _spawnBlastParticles: (fx: BlastEffectLike, profile: string) => void;
  _renderPooledParticles: (sim: RenderSimulationLike | null | undefined, camera: CameraLike) => void;
  _drawWeatherParticles: (sim: RenderSimulationLike | null | undefined, camera: CameraLike, time: number) => void;
  _getFactionFxPalette: (faction?: string) => { primary: RgbTuple; core: RgbTuple; trail: RgbTuple };
  _pushFxQuad: FxQuadFn;
  _pushFxQuadRaw: FxQuadRawFn;
  _billboardSink?: FxQuadColorRawFn;
  _pushRadarDisc: (
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    col: RgbTuple,
    emissive: number,
    alpha: number,
    angle: number,
    age: number
  ) => void;
  _pushRadarContactPings: (
    sim: RenderSimulationLike | null | undefined,
    cx: number,
    cz: number,
    radius: number,
    sweepAngle: number,
    camera: CameraLike,
    fade?: number,
    reduced?: boolean,
    alpha?: number
  ) => void;
  _pushGroundLine: (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    halfWidth: number,
    col: RgbTuple,
    emissive: number,
    alpha: number,
    skipDepth?: number
  ) => void;
  _pushTaperedBeam: TaperedBeamFn;
  _pushOrbitalContactPings: (
    sim: RenderSimulationLike | null | undefined,
    cx: number,
    cz: number,
    dirX: number,
    dirZ: number,
    halfW: number,
    halfL: number,
    time: number,
    camera: CameraLike,
    alpha?: number
  ) => void;
  _pushOrbitalSatSwath: (
    sim: RenderSimulationLike | null | undefined,
    sat: NonNullable<RenderSimulationLike['orbitalSat']>,
    camera: CameraLike,
    time: number,
    alpha?: number
  ) => void;
  _pushOrbitalLaunchAndBurnupFx: (
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    alpha?: number
  ) => void;
  _pushBillboardQuad: (
    cx: number,
    cy: number,
    cz: number,
    halfW: number,
    halfH: number,
    camera: CameraLike,
    col: RgbTuple,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth?: number,
    paramY?: number,
    paramZ?: number
  ) => void;
  _pushVerticalColumn: (
    cx: number,
    baseY: number,
    cz: number,
    height: number,
    halfW: number,
    camera: CameraLike,
    col: RgbTuple,
    emissive: number,
    alpha: number,
    mode?: number,
    age?: number
  ) => void;
  _pushSelectionBrackets: (
    cx: number,
    cy: number,
    cz: number,
    halfW: number,
    halfD: number,
    col: RgbTuple,
    alpha?: number
  ) => void;
  _pushSelectionAndUnitAuras: (
    sim: RenderSimulationLike | null | undefined,
    uiState: RenderUiStateLike | null | undefined,
    time: number,
    alpha: number,
    fxBounds: CullBounds
  ) => void;
  _pushPlacementOverlay: (
    sim: RenderSimulationLike | null | undefined,
    uiState: RenderUiStateLike | null | undefined,
    time: number
  ) => void;
  _pushConstructionFx: (
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    fxBounds: CullBounds
  ) => void;
  _pushDroneSwarmFx: (
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    alpha: number,
    fxBounds: CullBounds
  ) => void;
  _pushRepairDroneFx: (
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    alpha: number,
    fxBounds: CullBounds
  ) => void;
  _pushAlertPingsFx: (
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    fxBounds: CullBounds
  ) => void;
  _pushProjectilesFx: (
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    alpha: number,
    fxBounds: CullBounds
  ) => void;
  _pushBeamsFx: (sim: RenderSimulationLike | null | undefined, camera: CameraLike, time: number) => void;
  _pushEffectsFx: (
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    fxBounds: CullBounds
  ) => void;
  _pushTrafficLightTrailsFx: (sim: RenderSimulationLike | null | undefined, camera: CameraLike) => void;
  _pushTacticalMarkersFx: (
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    uiState: RenderUiStateLike | null | undefined,
    time: number,
    alpha?: number
  ) => void;
  _drawFxPass?: (camera: CameraLike, time?: number) => void;
}

export const SHADOW_RES = 2048;
export { MAX_CRYSTAL_INSTANCES } from '../../game/sim/crystalInstances.js';
export const MAX_POINT_LIGHTS = 24;
export const MAX_PARTICLES = 900;

export { NON_BUILDING_PROP_TYPES, isCityBuildingProp };

export const NON_SHADOW_PROP_TYPES = new Set<string>([
  'bushMoss',
  'sporeFern',
  'acidIslet',
  'cyberCrateCluster',
  'parkedCar',
  ...WAVE6_NON_SHADOW_PROPS,
  ...WAVE7_NON_SHADOW_PROPS,
  ...SOLARPUNK_NON_SHADOW_PROP_TYPES,
]);

export function registerNonShadowPropTypes(types: Iterable<string>): void {
  for (const type of types) {
    if (typeof type === 'string' && type.length > 0) {
      NON_SHADOW_PROP_TYPES.add(type);
    }
  }
}

export const isShadowCastingProp = (type: string | null | undefined): boolean =>
  Boolean(
    type &&
    !type.startsWith('campaign_ground_') &&
    !type.startsWith('campaign_detail_') &&
    !NON_SHADOW_PROP_TYPES.has(type)
  );

// AoE4-style unit-to-building visual scaling on the battlefield (sidebar UI icons keep 1.0x).
// Infantry fill the ground they keep clear around them, which is what makes them readable at match zoom.
export const UNIT_VISUAL_SCALE: Record<string, number> = {
  droid: 0.78,
  rocket: 0.78,
  engineer: 0.78,
  purge: 0.78,
  scout: 0.76,
  harvester: 0.74,
  salvager: 0.74,
  flamer: 0.76,
  tank: 0.76,
  skimmer: 0.76,
  towrig: 0.74,
  siege: 0.8,
  railgun: 0.78,
  empwalker: 0.86,
  swarmer: 0.82,
  logistics: 0.8,
  mcv: 0.84,
  gunship: 0.74,
  interceptor: 0.7,
  dropship: 0.84,
  leviathan: 0.88,
};

export function getUnitVisualScale(type: string): number {
  return UNIT_VISUAL_SCALE[type] ?? 0.66;
}

export const TILE_COLOR_MAP: Record<string | number, RgbTuple> = {
  0: PALETTE.terrain.dirt,
  1: PALETTE.terrain.concrete,
  2: PALETTE.terrain.asphalt,
  3: PALETTE.terrain.marsh,
  4: PALETTE.terrain.seep,
  5: PALETTE.terrain.cliff,
  6: PALETTE.terrain.water,
  7: PALETTE.terrain.ford,
  8: PALETTE.terrain.ramp,
  dirt: PALETTE.terrain.dirt,
  dirtDark: PALETTE.terrain.dirtDark,
  concrete: PALETTE.terrain.concrete,
  concreteLight: PALETTE.terrain.concreteLight,
  asphalt: PALETTE.terrain.asphalt,
  marsh: PALETTE.terrain.marsh,
  seep: PALETTE.terrain.seep,
  cliff: PALETTE.terrain.cliff,
  water: PALETTE.terrain.water,
  ford: PALETTE.terrain.ford,
  ramp: PALETTE.terrain.ramp,
};

export function normalizeTileKind(tile: string | number): string {
  if (typeof tile === 'string') return tile;
  switch (tile) {
    case 1:
      return 'concrete';
    case 2:
      return 'asphalt';
    case 3:
      return 'marsh';
    case 4:
      return 'seep';
    case 5:
      return 'cliff';
    case 6:
      return 'water';
    case 7:
      return 'ford';
    case 8:
      return 'ramp';
    default:
      return 'dirt';
  }
}

export function getFactionColors(faction: string): FactionColorSet {
  const factions = PALETTE.factions as Record<string, FactionColorSet>;
  const f = factions[faction] || PALETTE.factions.ironbloom;
  return {
    primary: f.primary,
    secondary: f.secondary,
    accent: f.accent,
    glow: f.glow || f.secondary,
  };
}

/**
 * Normalize an encoded integer entity id into (0, 1] suitable for both RGBA16F and RGBA8 RT1.
 * Strictly > 0.0 (terrain reserves 0.0).
 */
export function encodeObjectId(index: number): number {
  const slot = 1 + (index % 254);
  return slot / 255.0;
}

/**
 * Return shader program descriptor list for ComicRenderer (used by both sync and async compilation).
 */
export function getRendererProgramSpecs(): RendererProgramSpec[] {
  return [
    { key: 'shadowDepth', vs: SHADOW_DEPTH_VS, fs: SHADOW_DEPTH_FS },
    { key: 'shadowInstanced', vs: SHADOW_INSTANCED_VS, fs: SHADOW_DEPTH_FS },
    { key: 'shadowMatrixInstanced', vs: SHADOW_MATRIX_INSTANCED_VS, fs: SHADOW_DEPTH_FS },
    { key: 'terrainCel', vs: TERRAIN_CEL_VS, fs: TERRAIN_CEL_FS },
    { key: 'worldRim', vs: TERRAIN_CEL_VS, fs: WORLD_RIM_FS },
    { key: 'meshCel', vs: MESH_CEL_VS, fs: MESH_CEL_FS },
    { key: 'meshCelInstanced', vs: MESH_CEL_INSTANCED_VS, fs: MESH_CEL_INSTANCED_FS },
    { key: 'propInstanced', vs: PROP_INSTANCED_VS, fs: PROP_INSTANCED_FS },
    { key: 'crystalInstanced', vs: CRYSTAL_INSTANCED_VS, fs: CRYSTAL_INSTANCED_FS },
    { key: 'bloomDown', vs: FULLSCREEN_VS, fs: BLOOM_DOWN_FS },
    { key: 'bloomUp', vs: FULLSCREEN_VS, fs: BLOOM_UP_FS },
    { key: 'ambientOcclusion', vs: FULLSCREEN_VS, fs: AMBIENT_OCCLUSION_FS },
    { key: 'reflections', vs: FULLSCREEN_VS, fs: REFLECTIONS_FS },
    { key: 'atmosphere', vs: FULLSCREEN_VS, fs: ATMOSPHERE_FS },
    { key: 'rtGi', vs: FULLSCREEN_VS, fs: RT_GI_FS },
    { key: 'rtBlur', vs: FULLSCREEN_VS, fs: RT_BLUR_FS },
    { key: 'smokeVolume', vs: FULLSCREEN_VS, fs: SMOKE_VOLUME_FS },
    { key: 'composite', vs: FULLSCREEN_VS, fs: COMPOSITE_FS },
    { key: 'edgeSmoothing', vs: FULLSCREEN_VS, fs: EDGE_SMOOTHING_FS },
    { key: 'fxOverlay', vs: FX_OVERLAY_VS, fs: FX_OVERLAY_FS },
    { key: 'ionStorm', vs: FULLSCREEN_VS, fs: ION_STORM_FS },
    { key: 'unitOutlineScreen', vs: FULLSCREEN_VS, fs: UNIT_OUTLINE_SCREEN_FS },
    { key: 'unitOutline', vs: UNIT_OUTLINE_VS, fs: UNIT_OUTLINE_FS },
    { key: 'unitOutlineInstanced', vs: UNIT_OUTLINE_INSTANCED_VS, fs: UNIT_OUTLINE_INSTANCED_FS },
    { key: 'signage', vs: SIGNAGE_VS, fs: SIGNAGE_FS },
    { key: 'iconStudio', vs: ICON_STUDIO_VS, fs: ICON_STUDIO_FS },
  ];
}

/**
 * Compile all WebGL2 shader programs used by ComicRenderer via per-context ShaderRegistry.
 */
export function createRendererPrograms(gl: GLContextLike): RendererProgramMap {
  const programs: RendererProgramMap = Object.create(null);
  for (const spec of getRendererProgramSpecs()) {
    programs[spec.key] = acquireProgram(gl, spec.vs, spec.fs) as ProgramLike;
  }
  return programs;
}

// District neon palettes matching resolveBuildingPalette() in propInstanced.vert. The dead style is
// defined once, with the map's colour styles (#77).
export { DEAD_COLOR_STYLE };

export function isDeadPropColorStyle(colorStyle: number | null | undefined): boolean {
  return (
    colorStyle !== undefined &&
    colorStyle !== null &&
    Number.isFinite(colorStyle) &&
    Math.round(colorStyle) === DEAD_COLOR_STYLE
  );
}

export interface PropCityGlow {
  r: number;
  g: number;
  b: number;
  weight: number;
}

const STYLE_NEONS = DISTRICT_STYLE_NEONS;

export interface CityGlowSpec {
  r: number;
  g: number;
  b: number;
  intensity?: number;
  rad?: number;
  y?: number;
}

export { WAVE6_LIGHT_EMITTERS, WAVE7_LIGHT_EMITTERS, SOLARPUNK_LIGHT_EMITTERS };

const STATIC_CITY_GLOW_SPECS: Record<string, CityGlowSpec> = {
  ...WAVE5_LIGHT_EMITTERS,
  ...WAVE6_LIGHT_EMITTERS,
  ...WAVE7_LIGHT_EMITTERS,
  ...SOLARPUNK_LIGHT_EMITTERS,
  megaTower: { r: 0.28, g: 0.9, b: 1.0, intensity: 1.25 },
  cyberSpire: { r: 0.96, g: 0.28, b: 0.78, intensity: 1.35 },
  holoMall: { r: 0.34, g: 0.88, b: 1.0, intensity: 1.15 },
  neonBillboardStack: { r: 1.0, g: 0.42, b: 0.78, intensity: 1.2 },
  vertSignTower: { r: 1.0, g: 0.56, b: 0.24, intensity: 1.15 },
  nightMarketBazaar: { r: 1.0, g: 0.72, b: 0.26, intensity: 1.05 },
  holoBillboard: { r: 0.3, g: 0.94, b: 1.0, intensity: 0.9 },
  neonSign: { r: 1.0, g: 0.32, b: 0.68, intensity: 0.85 },
  streetLamp: { r: 1.0, g: 0.78, b: 0.38, intensity: 0.45 },
  ramenArcade: { r: 1.0, g: 0.62, b: 0.25, intensity: 1.05 },
  transitArcade: { r: 0.35, g: 0.88, b: 1.0, intensity: 1.0 },
  skylineCitadel: { r: 0.36, g: 0.86, b: 1.0, intensity: 1.25 },
  corpPyramid: { r: 1.0, g: 0.44, b: 0.76, intensity: 1.25 },
  skybridgeTwin: { r: 0.32, g: 0.92, b: 1.0, intensity: 1.15 },
  dataMonolith: { r: 0.28, g: 0.94, b: 0.96, intensity: 1.1 },
  holoMonument: { r: 0.32, g: 0.94, b: 1.0, intensity: 1.05 },
  neoPagoda: { r: 1.0, g: 0.38, b: 0.46, intensity: 1.05 },
  cantileverPlaza: { r: 1.0, g: 0.7, b: 0.3, intensity: 0.95 },
  serverVault: { r: 0.28, g: 0.84, b: 1.0, intensity: 0.95 },
  commsRelayTower: { r: 1.0, g: 0.48, b: 0.32, intensity: 0.9 },
  monorailGantry: { r: 0.35, g: 0.88, b: 1.0, intensity: 0.85 },
  habBlock: { r: 1.0, g: 0.74, b: 0.4, intensity: 0.75 },
  arcologyBlock: { r: 0.4, g: 0.86, b: 1.0, intensity: 0.85 },
  megaplexBlock: { r: 0.98, g: 0.46, b: 0.74, intensity: 0.9 },
  neonShantyStack: { r: 1.0, g: 0.68, b: 0.28, intensity: 0.8 },
};

/**
 * Compute city-glow texture splat RGB + weight for a static map prop, or null when the prop
 * emits no glow (non-glowing prop types, destroyed props, or DEAD_COLOR_STYLE === 10).
 */
export function resolvePropCityGlow(prop: PropInstanceLike | null | undefined): PropCityGlow | null {
  if (
    !prop ||
    prop.state === 'destroyed' ||
    isDeadPropColorStyle(prop.colorStyle) ||
    prop.stage === 'woodland' ||
    prop.stage === 'brush' ||
    prop.stage === 'crop' ||
    prop.stage === 'trace'
  )
    return null;
  const spec = STATIC_CITY_GLOW_SPECS[prop.type];
  let r: number;
  let g: number;
  let b: number;
  let weight: number;
  if (spec) {
    r = spec.r;
    g = spec.g;
    b = spec.b;
    weight = (spec.intensity ?? 0.85) * (prop.scale ?? 1.0);
  } else if (isCityBuildingProp(prop.type)) {
    r = 0.45;
    g = 0.78;
    b = 0.95;
    weight = 0.55 * (prop.scale ?? 1.0);
  } else {
    return null;
  }

  if (prop.colorStyle !== undefined && Number.isFinite(prop.colorStyle) && prop.colorStyle >= 0) {
    const pal = STYLE_NEONS[Math.round(prop.colorStyle) % STYLE_NEONS.length];
    if (pal) {
      r = r * 0.4 + (pal[0] * 0.62 + pal[3] * 0.38) * 0.6;
      g = g * 0.4 + (pal[1] * 0.62 + pal[4] * 0.38) * 0.6;
      b = b * 0.4 + (pal[2] * 0.62 + pal[5] * 0.38) * 0.6;
    }
  }
  return { r, g, b, weight };
}

/**
 * Share of the canvas height that traced lighting is computed at. The light is soft and blurred, so a
 * quarter looks like a half. Small canvases keep at least 270 rows, up to half. Large ones stop at 540.
 */
export function tracedLightScale(canvasRows: number): number {
  return Math.min(0.5, clamp(canvasRows / 4, 270, 540) / canvasRows);
}

/**
 * Whether glow is kept in float targets, where a lamp may be brighter than white paper. Every screen gains from
 * that: HDR shows it as it is, and on any other the tone curve has something to roll off.
 */
function holdsBrightLight(ctx: RendererContext): boolean {
  return Boolean(ctx.graphics?.quality !== 'low' && ctx.gl._caps?.colorBufferFloat);
}

function createHdrPingPongTargets(ctx: RendererContext, scaleFor: (canvasRows: number) => number): PingPongTargets {
  const gl = ctx.gl;
  const w = Math.max(1, ctx.gbuffer?.width ?? ctx.width ?? 1);
  const h = Math.max(1, ctx.gbuffer?.height ?? ctx.height ?? 1);
  const scale = scaleFor(h);
  const useHdrFloat = Boolean(ctx.gbuffer?.floatHdr ?? holdsBrightLight(ctx));
  const bw = Math.max(1, Math.floor(w * scale));
  const bh = Math.max(1, Math.floor(h * scale));
  const useR11f = Boolean(useHdrFloat && typeof gl.R11F_G11F_B10F === 'number' && typeof gl.RGB === 'number');
  const intFmt = useR11f ? gl.R11F_G11F_B10F : useHdrFloat ? gl.RGBA16F : gl.RGBA8;
  const fmt = useR11f ? gl.RGB : gl.RGBA;
  const type = useR11f
    ? typeof gl.UNSIGNED_INT_10F_11F_11F_REV === 'number'
      ? gl.UNSIGNED_INT_10F_11F_11F_REV
      : gl.HALF_FLOAT
    : useHdrFloat
      ? gl.HALF_FLOAT
      : gl.UNSIGNED_BYTE;
  const texA = createTexture2D(gl, bw, bh, intFmt, fmt, type);
  const texB = createTexture2D(gl, bw, bh, intFmt, fmt, type);
  const fboA = createFramebuffer(gl, { colorAttachments: [texA] });
  const fboB = createFramebuffer(gl, { colorAttachments: [texB] });
  return { fboA, fboB, texA, texB, width: bw, height: bh };
}

const FOG_REVEAL_RATE = 15.0; // ~0.20s to 95% tactical visibility (R channel)
const FOG_SMOKE_CLEAR_RATE = 3.2; // ~0.95s billowing & whipping smoke dissipation trail (G channel)
const FOG_FADE_RATE = 8.0; // ~0.375s to 95% fade to explored
const FOG_SNAP_EPS = 0.6; // snap cleanly within < 0.6 byte units so uploads stop
const _fogSnapRect: GroundDirtyRect = { x0: 0, z0: 0, x1: 0, z1: 0 };
const _fogUploadRect: GroundDirtyRect = { x0: 0, z0: 0, x1: 0, z1: 0 };

function ensureFogDisplayBuffers(
  ctx: RendererContext,
  total: number
): { floatBuf: Float32Array; smokeBuf: Float32Array; pixelBuf: Uint8Array } {
  let floatBuf = ctx._fogDisplayFloat;
  if (!floatBuf || floatBuf.length !== total) {
    floatBuf = new Float32Array(total);
    ctx._fogDisplayFloat = floatBuf;
    ctx._fogFadeInitialized = false;
    ctx._fogFadeActive = false;
  }
  let smokeBuf = ctx._fogSmokeFloat;
  if (!smokeBuf || smokeBuf.length !== total) {
    smokeBuf = new Float32Array(total);
    ctx._fogSmokeFloat = smokeBuf;
    ctx._fogFadeInitialized = false;
    ctx._fogFadeActive = false;
  }
  let pixelBuf = ctx._fogDisplayPixels;
  if (!pixelBuf || pixelBuf.length !== total * 4) {
    pixelBuf = new Uint8Array(total * 4);
    for (let i = 0; i < total; i++) {
      pixelBuf[i * 4 + 3] = 255;
    }
    ctx._fogDisplayPixels = pixelBuf;
    ctx._fogFadeInitialized = false;
    ctx._fogFadeActive = false;
  }
  return { floatBuf, smokeBuf, pixelBuf };
}

function syncFogDisplayFromTexData(
  floatBuf: Float32Array,
  smokeBuf: Float32Array,
  pixelBuf: Uint8Array,
  texData: Uint8Array,
  size: number,
  rect: GroundDirtyRect | null
): void {
  const x0 = rect ? Math.max(0, rect.x0) : 0;
  const z0 = rect ? Math.max(0, rect.z0) : 0;
  const x1 = rect ? Math.min(size - 1, rect.x1) : size - 1;
  const z1 = rect ? Math.min(size - 1, rect.z1) : size - 1;
  for (let z = z0; z <= z1; z++) {
    const row = z * size;
    for (let x = x0; x <= x1; x++) {
      const idx = row + x;
      const p = idx * 4;
      const v = texData[p];
      floatBuf[idx] = v;
      smokeBuf[idx] = v;
      pixelBuf[p] = v;
      pixelBuf[p + 1] = v;
      pixelBuf[p + 2] = v;
      pixelBuf[p + 3] = 255;
    }
  }
}

const computeBoundsFromParts = (parts: ModelPartLike[]): MeshBounds | null => {
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  const pivotByRole = new Map<string, [number, number, number] | number[]>();
  for (const p of parts) {
    if (p && p.role) pivotByRole.set(p.role, p.pivot || [0, 0, 0]);
  }
  for (const p of parts) {
    if (!p) continue;
    const pv = p.pivot || [0, 0, 0];
    const ppv = p.parent ? pivotByRole.get(p.parent) || [0, 0, 0] : [0, 0, 0];
    const ox = pv[0] + ppv[0];
    const oy = pv[1] + ppv[1];
    const oz = pv[2] + ppv[2];
    const pb = p.bounds || p.mesh?.bounds;
    if (pb) {
      if (pb.minX + ox < minX) minX = pb.minX + ox;
      if (pb.maxX + ox > maxX) maxX = pb.maxX + ox;
      if (pb.minY + oy < minY) minY = pb.minY + oy;
      if (pb.maxY + oy > maxY) maxY = pb.maxY + oy;
      if (pb.minZ + oz < minZ) minZ = pb.minZ + oz;
      if (pb.maxZ + oz > maxZ) maxZ = pb.maxZ + oz;
      continue;
    }
    const verts = p.vertices || p.mesh?.vertices;
    if (!verts || verts.length < VERTEX_STRIDE_FLOATS) continue;
    const vb = computeVertexBounds(verts, VERTEX_STRIDE_FLOATS, ox, oy, oz);
    if (vb) {
      if (vb.minX < minX) minX = vb.minX;
      if (vb.maxX > maxX) maxX = vb.maxX;
      if (vb.minY < minY) minY = vb.minY;
      if (vb.maxY > maxY) maxY = vb.maxY;
      if (vb.minZ < minZ) minZ = vb.minZ;
      if (vb.maxZ > maxZ) maxZ = vb.maxZ;
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, minZ, maxX, maxY, maxZ };
};

const resolveParentRefs = (parts: ModelPartLike[]): void => {
  const byRole = new Map<string, number>();
  for (let i = 0; i < parts.length; i++) {
    const pr = parts[i];
    if (pr && pr.role) byRole.set(pr.role, i);
  }
  for (let i = 0; i < parts.length; i++) {
    const pr = parts[i];
    if (pr) {
      const parentIndex = pr.parent ? (byRole.get(pr.parent) ?? -1) : -1;
      pr._parentPart = parentIndex >= 0 ? parts[parentIndex] : null;
      // Only direct links to earlier roots can reuse a pose without walking
      // a chain or changing the depth limit on malformed rigs.
      pr._parentIndex = parentIndex < i && !pr._parentPart?.parent ? parentIndex : -1;
    }
  }
};

const isDrive = ({ role }: ModelPartLike): boolean =>
  Boolean(role?.startsWith('drive')) ||
  role === 'turbine' ||
  role === 'turbine2' ||
  role === 'kilnDrum' ||
  role === 'crusher' ||
  role === 'workUnit' ||
  role === 'workDroid' ||
  role === 'workAir';

const finishModel = (item: ModelEntryLike, parts: ModelPartLike[]): ModelEntryLike => {
  resolveParentRefs(parts);
  return { ...item, parts, hasDrive: parts.some(isDrive), bounds: item.bounds || computeBoundsFromParts(parts) };
};

/** Upload any part that is still raw, link parts to their parents and measure the whole. */
export function normalizeModel(
  gl: WebGL2RenderingContext,
  item: ModelEntryLike | null | undefined
): ModelEntryLike | null {
  if (!item) return null;
  if (Array.isArray(item.parts)) {
    const parts = item.parts.map((part): ModelPartLike => {
      const base = part.mesh ? { ...part, ...part.mesh } : part;
      const uploaded: ModelPartLike =
        base.vao || !base.vertices || !base.indices
          ? (base as ModelPartLike)
          : ({ ...base, ...uploadMesh(gl, base as CpuMeshInput) } as ModelPartLike);
      if (!uploaded.vertices && base.vertices) uploaded.vertices = base.vertices;
      if (!uploaded.indices && base.indices) uploaded.indices = base.indices;
      return uploaded;
    });
    return finishModel(item, parts);
  }
  if (item.parts && typeof item.parts === 'object') {
    const order: Record<string, number> = {
      body: 0,
      turret: 1,
      barrel: 2,
      scoop: 3,
      cargo: 4,
      radar: 5,
      crane: 6,
      ring: 7,
      beacon: 8,
      crystal: 9,
      legL: 10,
      legR: 11,
      rotor: 12,
    };
    const entries = Object.entries(item.parts).sort((a, b) => (order[a[0]] ?? 99) - (order[b[0]] ?? 99));
    const parts = entries.map(([role, part]): ModelPartLike => {
      const rawMesh = (part.mesh || part) as UploadedMeshLike;
      const uploaded: UploadedMeshLike =
        rawMesh.vao || !rawMesh.vertices || !rawMesh.indices
          ? rawMesh
          : (uploadMesh(gl, rawMesh as CpuMeshInput) as UploadedMeshLike);
      return {
        ...uploaded,
        vertices: rawMesh.vertices || uploaded.vertices || null,
        indices: rawMesh.indices || uploaded.indices || null,
        _batchGeometry: uploaded,
        role,
        pivot: part.pivot || [0, 0, 0],
        parent: part.parent || null,
        minTier: part.minTier,
        maxTier: part.maxTier,
        footContact: part.footContact,
        wheelRadius: part.wheelRadius,
        retract: part.retract,
        feedPath: part.feedPath,
      };
    });
    return finishModel(item, parts);
  }
  if (!item.vao && item.vertices && item.indices) {
    return { ...item, ...uploadMesh(gl, { vertices: item.vertices, indices: item.indices }) };
  }
  return item;
}

export const programsAndBuffersMethods = {
  /**
   * Register/upload modelLibrary meshes (accepts either pre-uploaded VAOs or raw vertex/index arrays).
   */
  setModelLibrary(this: RendererContext, modelLibrary: ModelLibraryLike | null): void {
    this._disposeEntityPartBatches?.();
    this.modelLibrary = modelLibrary;
    this._iconCache = {};
    if (!modelLibrary) return;

    const normalizeParts = (item: ModelEntryLike | null | undefined) => normalizeModel(this.gl, item);
    const mergedModels: Record<string, ModelEntryLike | null> = { ...(modelLibrary.models || {}) };
    for (const groupKey of ['buildings', 'units'] as const) {
      const group = modelLibrary[groupKey];
      if (group) {
        for (const [key, entry] of Object.entries(group)) {
          const norm = normalizeParts(entry);
          group[key] = norm;
          mergedModels[key] = norm;
        }
      }
    }
    for (const key of Object.keys(mergedModels)) {
      mergedModels[key] = normalizeParts(mergedModels[key]);
    }
    modelLibrary.models = mergedModels;

    for (const facGroupKey of ['buildingsByFaction', 'unitsByFaction'] as const) {
      const byFaction = modelLibrary[facGroupKey];
      if (!byFaction || typeof byFaction !== 'object') continue;
      for (const facKey of Object.keys(byFaction)) {
        const mapObj = byFaction[facKey];
        if (!mapObj || typeof mapObj !== 'object') continue;
        for (const [id, entry] of Object.entries(mapObj)) {
          mapObj[id] = normalizeParts(entry);
        }
      }
    }

    if (modelLibrary.crystals) {
      for (const key of Object.keys(modelLibrary.crystals)) {
        const entry = modelLibrary.crystals[key];
        if (Array.isArray(entry)) {
          modelLibrary.crystals[key] = entry
            .map((m) => normalizeParts(m))
            .filter((m): m is ModelEntryLike => Boolean(m));
        } else {
          modelLibrary.crystals[key] = normalizeParts(entry);
        }
      }
    }
    if (modelLibrary.scenery) modelLibrary.props = { ...modelLibrary.props, ...modelLibrary.scenery };
    for (const group of ['props', 'ambient', 'debris', 'wave2', 'features'] as const) {
      const groupMap = modelLibrary[group];
      if (groupMap) {
        for (const key of Object.keys(groupMap)) {
          groupMap[key] = normalizeParts(groupMap[key]);
        }
      }
    }

    this._setupCrystalInstancing();
    this._rebuildPropBatches();
    this._setupAmbientBatches();
    this._setupDebrisBatches();
    this.expansionRenderer?.setModelLibrary(modelLibrary);
    this.wave2Renderer?.setModels?.(modelLibrary);
  },

  _createInstancedVao(
    this: RendererContext,
    mesh: ModelPartLike | UploadedMeshLike | null | undefined,
    instVbo: WebGLBuffer | null
  ): WebGLVertexArrayObject | null {
    const gl = this.gl;
    if (!mesh || !mesh.vao) return null;
    const instVao = gl.createVertexArray();
    if (!instVao) return null;
    gl.bindVertexArray(instVao);

    if (mesh.vbo) {
      wantMesh(gl, mesh.vbo);
      bindMeshVertices(gl, mesh.vbo);
    }

    if (mesh.ebo) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ebo);
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, instVbo);
    bindInstanceColumns(gl, 'prop', PROP_INSTANCE_STRIDE_BYTES);

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    return instVao;
  },

  _initShadowMap(this: RendererContext): void {
    const gl = this.gl;
    this.shadowDepthTex = createTexture2D(
      gl,
      SHADOW_RES,
      SHADOW_RES,
      gl.DEPTH_COMPONENT24,
      gl.DEPTH_COMPONENT,
      gl.UNSIGNED_INT,
      null,
      {
        compareMode: gl.COMPARE_REF_TO_TEXTURE,
        minFilter: gl.LINEAR,
        magFilter: gl.LINEAR,
        wrapS: gl.CLAMP_TO_EDGE,
        wrapT: gl.CLAMP_TO_EDGE,
      }
    );
    this.shadowFbo = createFramebuffer(gl, {
      colorAttachments: [],
      depthAttachment: this.shadowDepthTex,
    });
  },

  _disposeBloomTargets(this: RendererContext, freeGpu = true): void {
    const gl = this.gl;
    const canFree = Boolean(freeGpu && gl && !gl.isContextLost?.());
    if (this.bloom && canFree) deleteBloomChain(this, this.bloom);
    this.bloom = null;
  },

  _disposeRtgiTargets(this: RendererContext, freeGpu = true): void {
    const gl = this.gl;
    const canFree = Boolean(freeGpu && gl && !gl.isContextLost?.());
    if (this.rtgi) {
      if (canFree) {
        gl.deleteFramebuffer(this.rtgi.fboA);
        gl.deleteFramebuffer(this.rtgi.fboB);
        gl.deleteTexture(this.rtgi.texA);
        gl.deleteTexture(this.rtgi.texB);
      }
      this.rtgi = null;
    }
  },

  _disposeRenderTargets(this: RendererContext, freeGpu = true): void {
    const gl = this.gl;
    const canFree = Boolean(freeGpu && gl && !gl.isContextLost?.());
    if (this.gbuffer) {
      if (canFree) {
        gl.deleteFramebuffer(this.gbuffer.fbo);
        gl.deleteTexture(this.gbuffer.rt0);
        gl.deleteTexture(this.gbuffer.rt1);
        gl.deleteTexture(this.gbuffer.rt2);
        gl.deleteRenderbuffer(this.gbuffer.depthRbo);
      }
      this.gbuffer = null;
    }
    this._disposeBloomTargets?.(freeGpu);
    this._disposeRtgiTargets?.(freeGpu);
    disposeSmokeVolume(this, freeGpu);
    disposeScreenLight(this, freeGpu);
    disposeEdgeSmoothing(this, freeGpu);
  },

  _ensureBloomTargets(this: RendererContext): BloomChain | null {
    this.bloom ??= createBloomChain(this);
    return this.bloom;
  },

  _ensureRtgiTargets(this: RendererContext): PingPongTargets | null {
    if (this.rtgi) return this.rtgi;
    this.rtgi = createHdrPingPongTargets(this, tracedLightScale);
    return this.rtgi;
  },

  _initRenderTargets(this: RendererContext, w: number, h: number): void {
    const gl = this.gl;
    this._disposeRenderTargets();

    // Paint never goes above white, but it is lit in smooth shades that show as bands in 8 bits, so it gets 10.
    // Glow gets a float target. Low quality keeps 8 bits everywhere.
    const isLowQuality = this.graphics?.quality === 'low';
    const useHdrFloat = holdsBrightLight(this);
    const useFloatRt1 = Boolean(!isLowQuality && this.hasFloatRT1);
    const deepPaint = !isLowQuality && typeof gl.RGB10_A2 === 'number';

    const rt0 = createTexture2D(
      gl,
      w,
      h,
      deepPaint ? gl.RGB10_A2 : gl.RGBA8,
      gl.RGBA,
      deepPaint ? gl.UNSIGNED_INT_2_10_10_10_REV : gl.UNSIGNED_BYTE,
      null,
      { minFilter: gl.LINEAR, magFilter: gl.LINEAR }
    );

    // RT1: RGBA16F when EXT_color_buffer_float is available (and not low quality), else clean RGBA8 fallback
    const rt1 = useFloatRt1
      ? createTexture2D(gl, w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null, {
          minFilter: gl.NEAREST,
          magFilter: gl.NEAREST,
        })
      : createTexture2D(gl, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, {
          minFilter: gl.NEAREST,
          magFilter: gl.NEAREST,
        });

    const rt2 = useHdrFloat
      ? createTexture2D(gl, w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null, {
          minFilter: gl.LINEAR,
          magFilter: gl.LINEAR,
        })
      : createTexture2D(gl, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, {
          minFilter: gl.LINEAR,
          magFilter: gl.LINEAR,
        });

    const depthRbo = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depthRbo);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);

    // Direct3D links a shader for its first output alone, and builds all of it at the first draw. The normals come
    // first because they take the least work to build.
    const gbufferFbo = createFramebuffer(gl, {
      colorAttachments: [rt1, rt0, rt2],
      depthRenderbuffer: depthRbo,
    });

    this.gbuffer = { fbo: gbufferFbo, rt0, rt1, rt2, depthRbo, width: w, height: h, floatHdr: useHdrFloat };

    if (this.graphics?.bloom !== false) {
      this._ensureBloomTargets?.();
    }
    if (this.graphics?.rayTracing !== false) {
      this._ensureRtgiTargets?.();
    }
  },

  _uploadMapTex(this: RendererContext, tex: WebGLTexture | null, pixels: Uint8Array, w: number, h: number): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindTexture(gl.TEXTURE_2D, null);
  },

  _buildAndUploadCityGlowTex(this: RendererContext, map: RenderMapLike | null | undefined): void {
    if (!this.cityGlowTex || !this._cityGlowPixels) return;
    const W = this.cityGlowSize || 128;
    const N = W * W;
    const bufA = new Float32Array(N * 3);
    const bufB = new Float32Array(N * 3);
    const worldSize = Math.max(1, (map?.width || map?.size || this.mapSize || MAP_SIZE) * TILE_SIZE);

    const splat = (wx: number, wz: number, r: number, g: number, b: number, weight = 1.0): void => {
      if (!Number.isFinite(wx) || !Number.isFinite(wz)) return;
      const fx = clamp((wx / worldSize) * (W - 1), 0, W - 1);
      const fz = clamp((wz / worldSize) * (W - 1), 0, W - 1);
      const x0 = Math.floor(fx);
      const z0 = Math.floor(fz);
      const x1 = Math.min(W - 1, x0 + 1);
      const z1 = Math.min(W - 1, z0 + 1);
      const tx = fx - x0;
      const tz = fz - z0;
      const w00 = (1 - tx) * (1 - tz) * weight;
      const w10 = tx * (1 - tz) * weight;
      const w01 = (1 - tx) * tz * weight;
      const w11 = tx * tz * weight;
      const add = (idx: number, w: number): void => {
        const o = idx * 3;
        bufA[o] += r * w;
        bufA[o + 1] += g * w;
        bufA[o + 2] += b * w;
      };
      add(z0 * W + x0, w00);
      add(z0 * W + x1, w10);
      add(z1 * W + x0, w01);
      add(z1 * W + x1, w11);
    };

    // 1. Splat ONLY static neutral map props (never player buildings, enemy units, or dead-style props!)
    const props = map && map === this.map && this.staticProps?.length ? this.staticProps : (map?.props ?? []);
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      const glow = resolvePropCityGlow(p);
      if (!glow) continue;
      splat(p.x ?? 0, p.z ?? 0, glow.r, glow.g, glow.b, glow.weight);
    }

    // 2. Subtle neutral crystal seep, acid, highway arteries, bridge/tunnel portals & flare glow
    const mapTiles = map?.width || map?.size || this.mapSize || MAP_SIZE;
    if (map?.biomes && map.biomes.length >= mapTiles * mapTiles) {
      const biomes = map.biomes;
      for (let tz = 0; tz < mapTiles; tz++) {
        for (let tx = 0; tx < mapTiles; tx++) {
          const b = biomes[tz * mapTiles + tx];
          if (b === 4) {
            splat((tx + 0.5) * TILE_SIZE, (tz + 0.5) * TILE_SIZE, 0.38, 0.88, 0.32, 0.14);
          } else if (b === 2 && ((tx + tz) & 1) === 0) {
            splat((tx + 0.5) * TILE_SIZE, (tz + 0.5) * TILE_SIZE, 1.0, 0.72, 0.28, 0.065);
          }
        }
      }
    }
    const bridges = Array.isArray(map?.bridges) ? map.bridges : [];
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i] as Record<string, unknown> | null | undefined;
      if (!br) continue;
      const bx = typeof br.x === 'number' ? br.x : typeof br.tx === 'number' ? (br.tx + 0.5) * TILE_SIZE : undefined;
      const bz = typeof br.z === 'number' ? br.z : typeof br.tz === 'number' ? (br.tz + 0.5) * TILE_SIZE : undefined;
      if (bx !== undefined && bz !== undefined) {
        splat(bx, bz, 0.28, 0.88, 1.0, 0.55);
      }
    }
    const tunnels = Array.isArray(map?.tunnels) ? map.tunnels : [];
    for (let i = 0; i < tunnels.length; i++) {
      const tun = tunnels[i] as Record<string, unknown> | null | undefined;
      if (!tun) continue;
      if (typeof tun.ax === 'number' && typeof tun.az === 'number') {
        splat((tun.ax + 0.5) * TILE_SIZE, (tun.az + 0.5) * TILE_SIZE, 1.0, 0.62, 0.22, 0.75);
      }
      if (typeof tun.bx === 'number' && typeof tun.bz === 'number') {
        splat((tun.bx + 0.5) * TILE_SIZE, (tun.bz + 0.5) * TILE_SIZE, 1.0, 0.62, 0.22, 0.75);
      }
    }
    const edgePortals = Array.isArray(map?.edgePortals) ? map.edgePortals : [];
    for (let i = 0; i < edgePortals.length; i++) {
      const ep = edgePortals[i] as Record<string, unknown> | null | undefined;
      if (!ep) continue;
      const ex = typeof ep.x === 'number' ? ep.x : typeof ep.tx === 'number' ? (ep.tx + 0.5) * TILE_SIZE : undefined;
      const ez = typeof ep.z === 'number' ? ep.z : typeof ep.tz === 'number' ? (ep.tz + 0.5) * TILE_SIZE : undefined;
      if (ex !== undefined && ez !== undefined) {
        splat(ex, ez, 0.42, 0.86, 1.0, 0.8);
      }
    }
    const ambientEmitters = Array.isArray(map?.ambientEmitters) ? map.ambientEmitters : [];
    for (let i = 0; i < ambientEmitters.length; i++) {
      const ae = ambientEmitters[i] as Record<string, unknown> | null | undefined;
      if (!ae || typeof ae.x !== 'number' || typeof ae.z !== 'number') continue;
      if (String(ae.kind || '').toLowerCase() === 'flare') {
        splat(ae.x, ae.z, 1.0, 0.44, 0.14, 0.72);
      }
    }
    const seeps = map?.seepNodes || map?.seeps || [];
    for (let i = 0; i < seeps.length; i++) {
      const s = seeps[i];
      if (!s) continue;
      const wx = (s.x as number | undefined) ?? (((s.tx as number | undefined) ?? 0) + 0.5) * TILE_SIZE;
      const wz = (s.z as number | undefined) ?? (((s.tz as number | undefined) ?? 0) + 0.5) * TILE_SIZE;
      splat(wx, wz, 0.34, 0.92, 0.44, 0.55);
    }
    if (Array.isArray(map?.crystals)) {
      for (let i = 0; i < map.crystals.length; i++) {
        const c = map.crystals[i];
        if (!c || (c.amount !== undefined && c.amount <= 0)) continue;
        const wx = c.x ?? ((c.tx ?? 0) + 0.5) * TILE_SIZE;
        const wz = c.z ?? ((c.tz ?? 0) + 0.5) * TILE_SIZE;
        const isStar = c.type === 'starfire' || c.variant === 3;
        const isVol = c.type === 'voltaic' || c.variant === 2;
        if (isStar) splat(wx, wz, 0.95, 0.45, 0.72, 0.18);
        else if (isVol) splat(wx, wz, 0.22, 0.84, 1.0, 0.14);
        else splat(wx, wz, 0.24, 0.88, 0.42, 0.1);
      }
    }

    // 3. Four wide separable box-blur passes (radii 5, 5, 4, 4) so zero structures are distinguishable
    const boxBlurPass = (radius: number): void => {
      const invSpan = 1.0 / (2 * radius + 1);
      // Horizontal: bufA -> bufB
      for (let z = 0; z < W; z++) {
        const rowOff = z * W;
        let sumR = 0,
          sumG = 0,
          sumB = 0;
        for (let dx = -radius; dx <= radius; dx++) {
          const cx = clamp(dx, 0, W - 1);
          const o = (rowOff + cx) * 3;
          sumR += bufA[o];
          sumG += bufA[o + 1];
          sumB += bufA[o + 2];
        }
        for (let x = 0; x < W; x++) {
          const dst = (rowOff + x) * 3;
          bufB[dst] = sumR * invSpan;
          bufB[dst + 1] = sumG * invSpan;
          bufB[dst + 2] = sumB * invSpan;
          const addX = clamp(x + radius + 1, 0, W - 1);
          const remX = clamp(x - radius, 0, W - 1);
          const addO = (rowOff + addX) * 3;
          const remO = (rowOff + remX) * 3;
          sumR += bufA[addO] - bufA[remO];
          sumG += bufA[addO + 1] - bufA[remO + 1];
          sumB += bufA[addO + 2] - bufA[remO + 2];
        }
      }
      // Vertical: bufB -> bufA
      for (let x = 0; x < W; x++) {
        let sumR = 0,
          sumG = 0,
          sumB = 0;
        for (let dz = -radius; dz <= radius; dz++) {
          const cz = clamp(dz, 0, W - 1);
          const o = (cz * W + x) * 3;
          sumR += bufB[o];
          sumG += bufB[o + 1];
          sumB += bufB[o + 2];
        }
        for (let z = 0; z < W; z++) {
          const dst = (z * W + x) * 3;
          bufA[dst] = sumR * invSpan;
          bufA[dst + 1] = sumG * invSpan;
          bufA[dst + 2] = sumB * invSpan;
          const addZ = clamp(z + radius + 1, 0, W - 1);
          const remZ = clamp(z - radius, 0, W - 1);
          const addO = (addZ * W + x) * 3;
          const remO = (remZ * W + x) * 3;
          sumR += bufB[addO] - bufB[remO];
          sumG += bufB[addO + 1] - bufB[remO + 1];
          sumB += bufB[addO + 2] - bufB[remO + 2];
        }
      }
    };

    boxBlurPass(5);
    boxBlurPass(5);
    boxBlurPass(4);
    boxBlurPass(4);

    // 4. Soft exponential tone curve & upload RGBA8
    const out = this._cityGlowPixels;
    const exposure = 4.6;
    for (let i = 0; i < N; i++) {
      const s = i * 3;
      const d = i * 4;
      out[d] = clamp(Math.round((1.0 - Math.exp(-bufA[s] * exposure)) * 255), 0, 255);
      out[d + 1] = clamp(Math.round((1.0 - Math.exp(-bufA[s + 1] * exposure)) * 255), 0, 255);
      out[d + 2] = clamp(Math.round((1.0 - Math.exp(-bufA[s + 2] * exposure)) * 255), 0, 255);
      out[d + 3] = 255;
    }
    this._uploadMapTex(this.cityGlowTex, out, W, W);
  },

  _updateMapDataTextures(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    dt = 0,
    reducedMotion = false
  ): void {
    const size = this.mapSize;
    const total = size * size;

    // Update Fog of War texture only when sim.fog.version changes (or while a render-only smooth fade is active)
    const fogObj = (sim?.fog || null) as RenderFogLike | ArrayLike<number> | null;
    const fogMeta = fogObj && !Array.isArray(fogObj) && !ArrayBuffer.isView(fogObj) ? (fogObj as RenderFogLike) : null;
    const fogChanges = fogMeta?.textureChanges;
    const fogRef = fogChanges ?? fogObj;
    const fogVersion = fogChanges?.revision ?? fogMeta?.textureVersion ?? fogMeta?.version;
    const fogRefChanged = fogRef !== this._lastFogRef;
    const fogDirty = fogRefChanged || fogVersion === undefined || fogVersion !== this._lastFogVersion;
    const isReducedMotion = Boolean(reducedMotion) || isRenderReducedMotion(this);
    const clampedDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;

    if (fogDirty || this._fogFadeActive) {
      const texData = fogMeta?.texData && fogMeta.texData.length >= total * 4 ? fogMeta.texData : null;
      const fogArr = texData
        ? null
        : fogMeta?.grid ||
          (fogObj && 'length' in fogObj ? (fogObj as ArrayLike<number>) : null) ||
          sim?.fogOfWar ||
          sim?.playerFog ||
          null;
      const validFogArr = fogArr && fogArr.length >= total ? fogArr : null;

      if (!texData && !validFogArr) {
        this._fogFadeActive = false;
        this._fogFadeInitialized = false;
        this._lastFogRef = fogRef;
        if (fogVersion !== undefined) {
          this._lastFogVersion = fogVersion;
        }
      } else if (!fogDirty && this._fogFadeActive && clampedDt <= 0 && !isReducedMotion) {
        // Paused mid-fade with unchanged sim fog: keep display buffer frozen with zero GPU uploads.
      } else {
        const { floatBuf, smokeBuf, pixelBuf } = ensureFogDisplayBuffers(this, total);
        const incomingRect = fogDirty ? nextMapRect(fogChanges, this._lastFogRef, this._lastFogVersion) : null;
        const syncImmediate = fogRefChanged || !this._fogFadeInitialized || isReducedMotion || clampedDt <= 0;

        if (syncImmediate) {
          if (texData) {
            let snapRect: GroundDirtyRect | null;
            if (fogRefChanged || !this._fogFadeInitialized || (fogDirty && !incomingRect)) {
              snapRect = null;
            } else if (fogDirty && incomingRect && this._fogFadeActive) {
              _fogSnapRect.x0 = Math.min(incomingRect.x0, this._fogFadeMinX ?? 0);
              _fogSnapRect.z0 = Math.min(incomingRect.z0, this._fogFadeMinZ ?? 0);
              _fogSnapRect.x1 = Math.max(incomingRect.x1, this._fogFadeMaxX ?? size - 1);
              _fogSnapRect.z1 = Math.max(incomingRect.z1, this._fogFadeMaxZ ?? size - 1);
              snapRect = _fogSnapRect;
            } else if (fogDirty && incomingRect) {
              snapRect = incomingRect;
            } else {
              _fogSnapRect.x0 = Math.max(0, this._fogFadeMinX ?? 0);
              _fogSnapRect.z0 = Math.max(0, this._fogFadeMinZ ?? 0);
              _fogSnapRect.x1 = Math.min(size - 1, this._fogFadeMaxX ?? size - 1);
              _fogSnapRect.z1 = Math.min(size - 1, this._fogFadeMaxZ ?? size - 1);
              snapRect = _fogSnapRect;
            }
            uploadMapRect(this, this.fogTex, texData, size, snapRect);
            syncFogDisplayFromTexData(floatBuf, smokeBuf, pixelBuf, texData, size, snapRect);
          } else if (validFogArr) {
            for (let i = 0; i < total; i++) {
              const f = validFogArr[i];
              const val = f >= 2 ? 255 : f === 1 ? 115 : 0;
              const p = i * 4;
              floatBuf[i] = val;
              smokeBuf[i] = val;
              pixelBuf[p] = val;
              pixelBuf[p + 1] = val;
              pixelBuf[p + 2] = val;
              pixelBuf[p + 3] = 255;
            }
            this._uploadMapTex(this.fogTex, pixelBuf, size, size);
          }
          this._fogFadeActive = false;
          this._fogFadeInitialized = true;
          this._fogFadeMinX = 0;
          this._fogFadeMinZ = 0;
          this._fogFadeMaxX = -1;
          this._fogFadeMaxZ = -1;
        } else {
          // Live render-only temporal fog fade over tight dirty bounds (never mutates sim state).
          let scanMinX: number;
          let scanMinZ: number;
          let scanMaxX: number;
          let scanMaxZ: number;
          if (fogDirty) {
            if (texData && incomingRect) {
              if (this._fogFadeActive) {
                scanMinX = Math.min(incomingRect.x0, this._fogFadeMinX ?? 0);
                scanMinZ = Math.min(incomingRect.z0, this._fogFadeMinZ ?? 0);
                scanMaxX = Math.max(incomingRect.x1, this._fogFadeMaxX ?? size - 1);
                scanMaxZ = Math.max(incomingRect.z1, this._fogFadeMaxZ ?? size - 1);
              } else {
                scanMinX = incomingRect.x0;
                scanMinZ = incomingRect.z0;
                scanMaxX = incomingRect.x1;
                scanMaxZ = incomingRect.z1;
              }
            } else {
              scanMinX = 0;
              scanMinZ = 0;
              scanMaxX = size - 1;
              scanMaxZ = size - 1;
            }
          } else {
            scanMinX = this._fogFadeMinX ?? 0;
            scanMinZ = this._fogFadeMinZ ?? 0;
            scanMaxX = this._fogFadeMaxX ?? size - 1;
            scanMaxZ = this._fogFadeMaxZ ?? size - 1;
          }

          scanMinX = Math.max(0, scanMinX);
          scanMinZ = Math.max(0, scanMinZ);
          scanMaxX = Math.min(size - 1, scanMaxX);
          scanMaxZ = Math.min(size - 1, scanMaxZ);

          const alphaUp = 1 - Math.exp(-clampedDt * FOG_REVEAL_RATE);
          const alphaSmokeUp = 1 - Math.exp(-clampedDt * FOG_SMOKE_CLEAR_RATE);
          const alphaDown = 1 - Math.exp(-clampedDt * FOG_FADE_RATE);
          let nextActMinX = size;
          let nextActMinZ = size;
          let nextActMaxX = -1;
          let nextActMaxZ = -1;
          let upMinX = size;
          let upMinZ = size;
          let upMaxX = -1;
          let upMaxZ = -1;

          for (let z = scanMinZ; z <= scanMaxZ; z++) {
            const row = z * size;
            for (let x = scanMinX; x <= scanMaxX; x++) {
              const idx = row + x;
              const p = idx * 4;
              const target = texData ? texData[p] : validFogArr![idx] >= 2 ? 255 : validFogArr![idx] === 1 ? 115 : 0;
              const cur = floatBuf[idx];
              const curSmoke = smokeBuf[idx];
              if (cur === target && curSmoke === target) continue;

              const diff = target - cur;
              let next: number;
              if (Math.abs(diff) < FOG_SNAP_EPS) {
                next = target;
              } else {
                const rate = diff > 0 ? alphaUp : alphaDown;
                next = cur + diff * rate;
                if (Math.abs(target - next) < FOG_SNAP_EPS) {
                  next = target;
                }
              }
              floatBuf[idx] = next;

              const smokeDiff = target - curSmoke;
              let nextSmoke: number;
              if (Math.abs(smokeDiff) < FOG_SNAP_EPS) {
                nextSmoke = target;
              } else {
                const sRate = smokeDiff > 0 ? alphaSmokeUp : alphaDown;
                nextSmoke = curSmoke + smokeDiff * sRate;
                if (Math.abs(target - nextSmoke) < FOG_SNAP_EPS) {
                  nextSmoke = target;
                }
              }
              smokeBuf[idx] = nextSmoke;

              if (next !== target || nextSmoke !== target) {
                if (x < nextActMinX) nextActMinX = x;
                if (x > nextActMaxX) nextActMaxX = x;
                if (z < nextActMinZ) nextActMinZ = z;
                if (z > nextActMaxZ) nextActMaxZ = z;
              }

              const nextByte = next === target ? target : Math.round(next);
              const nextSmokeByte = nextSmoke === target ? target : Math.round(nextSmoke);
              if (pixelBuf[p] !== nextByte || pixelBuf[p + 1] !== nextSmokeByte) {
                pixelBuf[p] = nextByte;
                pixelBuf[p + 1] = nextSmokeByte;
                pixelBuf[p + 2] = nextByte;
                pixelBuf[p + 3] = 255;
                if (x < upMinX) upMinX = x;
                if (x > upMaxX) upMaxX = x;
                if (z < upMinZ) upMinZ = z;
                if (z > upMaxZ) upMaxZ = z;
              }
            }
          }

          if (nextActMinX <= nextActMaxX) {
            this._fogFadeActive = true;
            this._fogFadeMinX = nextActMinX;
            this._fogFadeMinZ = nextActMinZ;
            this._fogFadeMaxX = nextActMaxX;
            this._fogFadeMaxZ = nextActMaxZ;
          } else {
            this._fogFadeActive = false;
            this._fogFadeMinX = 0;
            this._fogFadeMinZ = 0;
            this._fogFadeMaxX = -1;
            this._fogFadeMaxZ = -1;
          }

          if (upMinX <= upMaxX) {
            _fogUploadRect.x0 = upMinX;
            _fogUploadRect.z0 = upMinZ;
            _fogUploadRect.x1 = upMaxX;
            _fogUploadRect.z1 = upMaxZ;
            uploadMapRect(this, this.fogTex, pixelBuf, size, _fogUploadRect);
          }
        }

        if (fogDirty) {
          this._lastFogRef = fogRef;
          if (fogVersion !== undefined) {
            this._lastFogVersion = fogVersion;
          }
        }
      }
    }

    // Surface crystals and quantized underground veins can change independently.
    const cSysRaw = sim?.crystalSim || sim?.crystals || sim?.map || this.map || null;
    const cSys = (Array.isArray(cSysRaw) ? null : cSysRaw) as RenderCrystalSystem | null;
    const rootChanges = cSys?.rootTextureChanges;
    const rootRef = rootChanges ?? cSys;
    const rootVersion = rootChanges?.revision ?? cSys?.renderVersion ?? cSys?.version;
    const rootDirty =
      rootRef !== this._lastRootRef || rootVersion === undefined || rootVersion !== this._lastRootVersion;
    if (!rootDirty) {
      this._updateSnowTrackTexture(sim);
      return;
    }

    const rect = nextMapRect(rootChanges, this._lastRootRef, this._lastRootVersion);
    this._lastRootRef = rootRef;
    if (rootVersion !== undefined) {
      this._lastRootVersion = rootVersion;
    }

    if (cSys?.rootTexData && cSys.rootTexData.length >= total * 4) {
      uploadMapRect(this, this.rootTex, cSys.rootTexData, size, rect);
      this._updateSnowTrackTexture(sim);
      return;
    }

    const virRoots = cSys?.rootsViridian || cSys?.viridianRoots;
    const volRoots = cSys?.rootsVoltaic || cSys?.voltaicRoots;
    const sharedRoots = cSys?.roots;
    const cTypes = cSys?.variant || cSys?.types || cSys?.crystalType;
    const moisture = cSys?.moisture || this.map?.moisture;

    const rPix = this._rootPixels;
    for (let i = 0; i < total; i++) {
      let rv = 0;
      let rg = 0;
      if (virRoots && volRoots) {
        rv = virRoots[i] || 0;
        rg = volRoots[i] || 0;
      } else if (sharedRoots) {
        const rVal = sharedRoots[i] || 0;
        const t = cTypes ? cTypes[i] : 0;
        if (t === 2 || t === 'voltaic') rg = rVal;
        else rv = rVal;
      }
      const rByte = rv > 1.01 ? clamp(Math.round(rv), 0, 255) : clamp(Math.round(rv * 255), 0, 255);
      const gByte = rg > 1.01 ? clamp(Math.round(rg), 0, 255) : clamp(Math.round(rg * 255), 0, 255);
      const mVal = moisture ? moisture[i] || 0 : 0;
      const bByte = mVal > 1.01 ? clamp(Math.round(mVal), 0, 255) : clamp(Math.round(mVal * 255), 0, 255);

      const p = i * 4;
      rPix[p] = rByte;
      rPix[p + 1] = gByte;
      rPix[p + 2] = bByte;
      rPix[p + 3] = 255;
    }
    this._uploadMapTex(this.rootTex, rPix, size, size);
    this._updateSnowTrackTexture(sim);
  },

  _updateSnowTrackTexture(this: RendererContext, sim: RenderSimulationLike | null | undefined): void {
    const grid = sim?.snowTrackGrid;
    if (!grid || !this.snowTrackTex) return;
    const ver = sim.snowTrackVersion ?? 0;
    if (ver === this._lastSnowTrackVersion) return;
    const sz = sim.snowTrackSize || this.snowTrackSize || 256;
    const gl = this.gl;
    // A 256-byte R8 row is compatible with every legal unpack alignment.
    // Only custom widths can require a synchronous state query.
    const adjust = sz % 8 !== 0;
    const prevAlign =
      adjust && typeof gl.getParameter === 'function' ? Number(gl.getParameter(gl.UNPACK_ALIGNMENT) || 4) : 4;
    gl.bindTexture(gl.TEXTURE_2D, this.snowTrackTex);
    if (adjust) gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    try {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sz, sz, gl.RED, gl.UNSIGNED_BYTE, grid);
      this._lastSnowTrackVersion = ver;
    } finally {
      if (adjust) gl.pixelStorei(gl.UNPACK_ALIGNMENT, prevAlign);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  },
};
