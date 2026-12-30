import { releaseBakedPixels } from './bakedPixels.js';
/**
 * ComicRenderer — Zero-dependency WebGL2 MRT + Shadow Map + Bloom + Sobel Ink Pipeline.
 *
 * G-Buffer Layout:
 *   RT0 (RGBA8)                    : 3-step cel-shaded albedo + cross-hatching + 2048 shadow PCF + 24 point lights + Fog of War
 *   RT1 (RGBA16F or RGBA8 fallback): View normal (N.xy * 0.5 + 0.5), linear depth (dist/160), objectId
 *   RT2 (RGBA8)                    : Selective emissive glow (crystals, neon, beacons, obelisks, acid seeps)
 */

import type { BloomChain } from './render/bloomChain.js';
import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, Mat4, Vec3 } from './math.js';
import { dropWanted, fillWanted } from './meshStore.js';
import { PALETTE } from '../assets/palette.js';
import { BUILDINGS, UNITS } from '../game/config.js';
import { createCrystalStream } from '../game/sim/crystalInstances.js';
import { buildTerrainMesh } from '../game/mapGen.js';
import {
  createGL,
  refreshGLCaps,
  uploadMesh,
  destroyMesh,
  createFullscreenQuad,
  createTexture2D,
  COMMON_LIGHTING_UBO_FLOATS,
  getShaderRegistry,
  invalidateShaderRegistry,
  releaseProgram,
  compileProgramsAsync,
  detectDisplayColorCaps,
  watchDisplayColorCaps,
  configureHdrDrawingBuffer,
  type DisplayColorCaps,
  type HdrBufferConfig,
  type CompileProgramsAsyncOptions,
} from './gl.js';
import { createProceduralTextures, createMapDataTexture, refreshMapTextureMipmaps } from './proceduralTextures.js';
import { createSmokeNoise3DTexture } from './render/fogSmoke3D.js';
import { ExpansionRenderer } from './expansionRenderer.js';
import { Wave2Renderer } from './wave2Renderer.js';
import { HtmlSignageAtlas, type SignageState } from './htmlSignageAtlas.js';
import {
  MAX_PARTICLES,
  getRendererProgramSpecs,
  createRendererPrograms,
  programsAndBuffersMethods,
  encodeObjectId,
  getFactionColors,
  type RendererProgramMap,
  type RendererSharedCrystalFields,
  type RendererSharedIconFields,
  type RendererSharedMatrixFields,
  type CursorLightState,
  type ModelLibraryLike,
  type RenderMapLike,
  type RenderSimulationLike,
  type RenderUiStateLike,
  type RenderableItem,
  type RenderStats,
  type GraphicsOptions,
  type PerfReliefOptions,
  type CameraLike,
  type GBufferTargets,
  type CullBounds,
  type EnvUniforms,
  type PropInstanceLike,
  type PropBatch,
  type AmbientBatches,
  type DebrisBatches,
  type PooledParticle,
  type UploadedMeshLike,
  type ModelPartLike,
  type ProgramLike,
  type FullscreenQuadLike,
  type ProceduralTexturesLike,
  normalizeModel,
} from './render/programsAndBuffers.js';
import { lightingMethods } from './render/lighting.js';
import { campaignHiddenSigns } from './render/campaignCutaways.js';
import { updateGroundCover } from './render/groundCover.js';
import { paintLandscape, paintStreetAprons } from './render/landscapePlan.js';
import { reuploadModelMeshes, walkModelLibraryGpuMeshes, wantMatchModels } from './render/modelMeshes.js';
import { composeNeighborhoods } from './render/neighborhoods.js';
import { initTerrainRelief, releaseTerrainRelief } from './render/terrainRelief.js';
import {
  applyLivingSurfaceAtmosphere,
  drawLivingSurfacePass,
  isCampaignSurfaceMap,
  releaseLivingSurface,
  resolveHorizonPassPlan,
  syncLivingSurfaceForMap,
  type HorizonPassPlan,
} from './render/livingSurface.js';
import type { HorizonStateId } from '../assets/campaign/types.js';
import { bakeBiomeWeights, terrainPassMethods } from './render/terrainPass.js';
import { instancedBatchesMethods } from './render/instancedBatches.js';
import { entityPassMethods } from './render/entityPass.js';
import { placementOverlayMethods } from './render/placementOverlay.js';
import { blastParticleMethods } from './render/blastParticles.js';
import { FxQuadBatch, FxQuads } from './render/fxInstances.js';
import { particlePoolMethods } from './render/particlePool.js';
import { fxPrimitivesMethods } from './render/fxPrimitives.js';
import { fxDronesAndTrafficMethods, getEffectiveTrafficScale } from './render/fxDronesAndTraffic.js';
import { fxPassMethods } from './render/fxPass.js';
import {
  getFactionUnitAlpha,
  renderFactionMechanicsFx,
  type FactionFxSimLike,
  type FactionFxUnitLike,
  type FactionFxViewContext,
  type ScrapCrateLike,
} from './render/factionFxPass.js';
import { isRenderReducedMotion, postProcessMethods } from './render/postProcess.js';
import { updateHole } from './render/blackHole.js';
import { drawStorm, updateStorm } from './render/ionStorm.js';
import { iconBakerMethods } from './render/iconBaker.js';
import { SignagePass } from './render/signagePass.js';
import {
  closeScreenOutput,
  createScreenOutput,
  presentFrame,
  hasFullRange,
  syncScreenOutput,
  type ScreenOutput,
} from './render/screenOutput.js';
import { warmUpMatchRenderer } from './render/introWarmUp.js';
import { buildForTargetsWhile } from './render/targetBuilds.js';
import { INTRO_WAVE_PATH_MAX_POINTS } from './introTimeline.js';
import {
  DECAL_ATLAS_MAX_MIP_LEVEL,
  DECAL_ATLAS_SIZE,
  GROUND_LAYER_SIZE,
  applyThemeHazeColor,
  bakeGroundDecalMap,
  bakeGroundHeightField,
  bakeGroundLightMap,
  createGroundLayersState,
  type GroundLayersState,
} from './render/groundLayers.js';

export interface ComicRendererOptions extends CompileProgramsAsyncOptions {
  hdrEnabled?: boolean;
  hdrPeak?: number;
  /** Lay a second canvas over this one where the browser needs it to show HDR. For the game itself, not previews. */
  hdrOverlay?: boolean;
  /** The HDR status may read differently now, and a held picture needs a few new frames. */
  onHdrChange?: () => void;
  liveSignageEnabled?: boolean;
  cursorLightEnabled?: boolean;
  deferShaders?: boolean;
  deferPrograms?: boolean;
  /** Builds the scenery that only campaign maps and films place, when it was left out of the library. */
  campaignScenery?: () => NonNullable<ModelLibraryLike['props']>;
}

export interface GraphicsOptionsInput extends GraphicsOptions {
  liveSignage?: boolean;
  hdrEnabled?: boolean;
  cursorLight?: boolean;
}

export interface RenderCameraLike extends CameraLike {
  setAspect: (w: number, h: number) => void;
}

export interface ShaderCompileStats {
  uniquePrograms: number;
  parallelShaderCompile: boolean;
  ready: boolean;
}

export interface HdrStatus {
  hdrEnabled: boolean;
  hdrActive: boolean;
  /** Light above paper white really reaches the screen. */
  fullRange: boolean;
  colorSpace: string;
  hdrPeak: number;
  displayColorCaps: DisplayColorCaps;
  drawingBufferStorageSupported: boolean;
  colorBufferFloat: boolean;
}

export interface RendererPerfReliefOptions extends PerfReliefOptions {
  dprScale?: number | null;
}

export interface PreviewRenderOptions {
  distance?: number;
  pitch?: number;
  yaw?: number;
  poweredOff?: boolean;
  state?: string;
  moving?: boolean;
}

export interface PreviewRenderer {
  gl: WebGL2RenderingContext;
  renderer: ComicRenderer;
  resize: (w: number, h: number) => void;
  renderModel: (key: string, faction?: string, time?: number, options?: PreviewRenderOptions) => void;
  dispose: () => void;
}

type ComicRendererMixins = typeof programsAndBuffersMethods &
  typeof lightingMethods &
  typeof terrainPassMethods &
  typeof instancedBatchesMethods &
  typeof entityPassMethods &
  typeof placementOverlayMethods &
  typeof blastParticleMethods &
  typeof particlePoolMethods &
  typeof fxPrimitivesMethods &
  typeof fxDronesAndTrafficMethods &
  typeof fxPassMethods &
  typeof postProcessMethods &
  typeof iconBakerMethods;

const MAX_POINT_LIGHTS = 24;
/** Two stops above paper white. Most HDR screens can show that much, and the film curve uses all of it. */
const HDR_PEAK = 4;

export interface ComicRenderer
  extends ComicRendererMixins, RendererSharedCrystalFields, RendererSharedMatrixFields, RendererSharedIconFields {}

export { walkModelLibraryGpuMeshes };

/**
 * Hand every shader to the driver, which compiles them on its own threads. Call this before any long
 * work on the main thread and pass the promise to `createAsync`, so the two overlap.
 */
export async function startRendererPrograms(
  gl: WebGL2RenderingContext,
  options?: CompileProgramsAsyncOptions
): Promise<RendererProgramMap> {
  const specs = [
    ...getRendererProgramSpecs(),
    ...ExpansionRenderer.prototype.getProgramSpecs(),
    ...Wave2Renderer.prototype.getProgramSpecs(),
  ];
  const unique = new Map(specs.map((spec) => [spec.key, spec]));
  return (await compileProgramsAsync(gl, [...unique.values()], options)) as RendererProgramMap;
}

export class ComicRenderer {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  _initOptions: ComicRendererOptions;
  _contextLost: boolean;
  /** Models are still being uploaded, a few per drawing. A held picture must keep drawing until they are done. */
  catchingUp = false;
  hasFloatRT1: boolean;
  width: number;
  height: number;
  ignoreFog: boolean;
  graphics: Required<GraphicsOptions>;
  hdrEnabled: boolean;
  hdrPeak: number;
  displayColorCaps: DisplayColorCaps;
  hdrActive: boolean;
  hdrOverlay: boolean;
  screenOutput: ScreenOutput;
  hdrColorSpace: string;
  _unwatchColorCaps: (() => void) | null;
  perfRelief: RendererPerfReliefOptions;
  _shadowFrameIdx: number;
  _shadowDirty: boolean;
  _lastShadowTargetX: number;
  _lastShadowTargetZ: number;
  _lastShadowHalfSpan: number;
  _lastShadowSunX: number;
  _lastShadowSunY: number;
  _lastShadowSunZ: number;
  liveSignageEnabled: boolean;
  cursorLightEnabled: boolean;
  _cursorLight: CursorLightState;
  _compileAbort: AbortController | null;
  signageAtlas: HtmlSignageAtlas | null;
  signagePass: SignagePass | null;
  sunDir: Float32Array;
  sunColor: Float32Array;
  skyAmbient: Float32Array;
  shadowTint: Float32Array;
  inkColor: Float32Array;
  fogExploredTint: Float32Array;
  hazeColor: Float32Array;
  _partMat: Float32Array;
  _invPivotMat: Float32Array;
  _pointLightPosRad: Float32Array;
  _pointLightColor: Float32Array;
  _pointLightCount: number;
  _commonLightingUbo: WebGLBuffer | null;
  _commonLightingData: Float32Array;
  _frameRenderSeq: number;
  _distantModels = false;
  _selectedIds: Set<number> | null;
  _timeOfficeClock?: import('./render/timeOfficeClock.js').TimeOfficeClock;
  _commonTexturesBoundSeq: number;
  _uboSyncedSeq: number;
  _uboSyncedTime: number;
  _uboSyncedCam: CameraLike | null;
  _uboSyncedIgnoreFog: boolean;
  _uboSyncedRange: number;
  _uboSyncedGlowCeiling: number;
  _uboSyncedDisableSsr: boolean;
  _introPowerWave: Float32Array;
  _introWavePath: Float32Array;
  _introDayGrade: number;
  _entityPartBatches: Map<ModelPartLike, import('./render/programsAndBuffers.js').EntityPartBatch>;
  programs: RendererProgramMap;
  _shadersReady: boolean;
  procTex: ProceduralTexturesLike;
  mapSize: number;
  mapWorldSize: number;
  rootTex!: WebGLTexture | null;
  fogTex!: WebGLTexture | null;
  biomeTex!: WebGLTexture | null;
  roadTex!: WebGLTexture | null;
  influenceTex!: WebGLTexture | null;
  cityGlowSize: number;
  cityGlowTex: WebGLTexture | null;
  _cityGlowPixels: Uint8Array;
  smokeNoise3D: WebGLTexture | null;
  snowTrackSize: number;
  snowTrackTex: WebGLTexture | null;
  _lastSnowTrackVersion: number;
  bakedLightTex!: WebGLTexture | null;
  decalMapTex!: WebGLTexture | null;
  decalAtlasTex!: WebGLTexture | null;
  heightFieldTex!: WebGLTexture | null;
  groundLayers: GroundLayersState | null;
  _envUniforms: EnvUniforms;
  expansionRenderer: ExpansionRenderer | null;
  wave2Renderer: Wave2Renderer | null;
  _baseSunDir: Float32Array;
  _rootPixels: Uint8Array;
  _fogPixels: Uint8Array;
  _fogDisplayFloat: Float32Array | null;
  _fogSmokeFloat: Float32Array | null;
  _fogDisplayPixels: Uint8Array | null;
  _fogFadeActive!: boolean;
  _fogFadeInitialized!: boolean;
  _fogFadeMinX!: number;
  _fogFadeMinZ!: number;
  _fogFadeMaxX!: number;
  _fogFadeMaxZ!: number;
  _biomePixels: Uint8Array;
  _roadPixels: Uint8Array;
  _influencePixels: Uint8Array;
  quad: FullscreenQuadLike;
  fxBatch: FxQuadBatch;
  readonly _fxBuf = new FxQuads();
  readonly _pushFxQuadRaw = this._fxBuf.emit;
  shadowDepthTex: WebGLTexture | null = null;
  shadowFbo: WebGLFramebuffer | null = null;
  gbuffer: GBufferTargets | null;
  bloom: BloomChain | null;
  map: RenderMapLike | null;
  horizonStateOverride: HorizonStateId | null;
  terrainMesh: UploadedMeshLike | null;
  _terrainVerts: Float32Array | null;
  _ownsTerrainMesh: boolean;
  staticProps: PropInstanceLike[];
  _propBatches: PropBatch[];
  _ambientBatches: AmbientBatches;
  _debrisBatches: DebrisBatches;
  modelLibrary: ModelLibraryLike | null;
  _lastFogVersion!: number;
  _lastRootVersion!: number;
  _lastCrystalVersion!: number;
  _lastPropsVersion!: number;
  _lastTerrainVersion!: number;
  _lastCraterTexVersion!: number;
  _lastInfluenceSim: unknown;
  _lastCraterHeatRefresh!: number;
  _lastFogRef: unknown;
  _lastRootRef: unknown;
  _lastCrystalRef: unknown;
  _ambientCullBounds: CullBounds;
  _shadowCullBounds: CullBounds;
  _boundIsBuildingExplored: (
    sim: RenderSimulationLike | null | undefined,
    tx: number,
    tz: number,
    w: number,
    h: number
  ) => boolean;
  _boundSampleTerrainHeight: (wx: number, wz: number) => number;
  _boundBindCommonLightingUniforms: (program: ProgramLike, camera: CameraLike, time: number) => void;
  _signageDrawOpts: import('./render/signagePass.js').SignageDrawOptions;
  _particles: PooledParticle[];
  _particleCursor: number;
  _particleRng: number;
  _seenFxIds: Set<string | number>;
  _lastRenderTime: number | null;
  _constructSparkAccum: number;
  _factionFxViewCtx: FactionFxViewContext;
  _campaignScenery: (() => NonNullable<ModelLibraryLike['props']>) | null;
  _onContextLost: (e: Event) => void;
  _onContextRestored: () => void;

  constructor(
    canvas: HTMLCanvasElement,
    modelLibrary: ModelLibraryLike | null = null,
    options: ComicRendererOptions = {}
  ) {
    this.canvas = canvas;
    this.gl = createGL(canvas);
    const gl = this.gl;
    this._initOptions = options || {};
    this._campaignScenery = options.campaignScenery ?? null;
    this._contextLost = false;

    this.hasFloatRT1 = Boolean(gl._caps?.colorBufferFloat);
    this.width = Math.max(1, canvas.width || canvas.clientWidth || 1280);
    this.height = Math.max(1, canvas.height || canvas.clientHeight || 720);
    this.ignoreFog = false;
    const initialCursorLight = options.cursorLightEnabled !== undefined ? Boolean(options.cursorLightEnabled) : true;
    this.graphics = {
      quality: 'high',
      shadows: true,
      outlines: true,
      bloom: true,
      rayTracing: true,
      cursorLight: initialCursorLight,
    };

    // Issue #9: True HDR & Wide-Gamut display capability tracking
    this.hdrEnabled = options.hdrEnabled !== undefined ? Boolean(options.hdrEnabled) : true;
    this.hdrPeak = options.hdrPeak !== undefined && Number.isFinite(options.hdrPeak) ? options.hdrPeak : HDR_PEAK;
    this.displayColorCaps = detectDisplayColorCaps();
    this.hdrActive = false;
    this.hdrOverlay = Boolean(options.hdrOverlay);
    this.screenOutput = createScreenOutput(options.onHdrChange);
    this.hdrColorSpace = 'srgb';
    this._configureHdrBuffer(this.width, this.height, false);
    this._unwatchColorCaps = watchDisplayColorCaps((caps) => {
      this.displayColorCaps = caps;
      this._configureHdrBuffer(this.width, this.height, true);
    });

    // Issue #11: Non-destructive temporary PerfGovernor relief parameters
    this.perfRelief = {
      level: 0,
      dprCap: null,
      dprScale: 1.0,
      maxParticles: MAX_PARTICLES,
      particleScale: 1.0,
      maxPointLights: null,
      disableRtGi: false,
      allowExtraShadows: true,
      shadowSkip: 1,
      trimAmbientFx: false,
      ambientTrafficScale: 1.0,
    };
    this._shadowFrameIdx = 0;
    this._shadowDirty = true;
    this._lastShadowTargetX = Number.NaN;
    this._lastShadowTargetZ = Number.NaN;
    this._lastShadowHalfSpan = Number.NaN;
    this._lastShadowSunX = Number.NaN;
    this._lastShadowSunY = Number.NaN;
    this._lastShadowSunZ = Number.NaN;

    // Issue #8: HTML-in-Canvas Cyberpunk Signage (disabled on low quality)
    const initialLiveSignage = options.liveSignageEnabled !== undefined ? Boolean(options.liveSignageEnabled) : true;
    this.liveSignageEnabled = this.graphics.quality === 'low' ? false : initialLiveSignage;

    // Ray-Traced Cursor Flashlight & Volumetric Glow
    this.cursorLightEnabled = options.cursorLightEnabled !== undefined ? Boolean(options.cursorLightEnabled) : true;
    this._cursorLight = {
      active: false,
      intensity: 0,
      worldX: 0,
      worldY: 0,
      worldZ: 0,
      targetX: 0,
      targetY: 0,
      targetZ: 0,
    };
    this._compileAbort = null;
    this.signageAtlas = new HtmlSignageAtlas(gl, canvas);
    this.signageAtlas.setEnabled(this.liveSignageEnabled);
    this.signagePass = new SignagePass(gl);

    // Sun lighting constants
    this.sunDir = Vec3.normalize(new Float32Array(3), [0.65, 0.68, 0.34]);
    this.sunColor = new Float32Array(PALETTE.sunLight);
    this.skyAmbient = new Float32Array(PALETTE.skyAmbient);
    this.shadowTint = new Float32Array(PALETTE.shadowTint);
    this.inkColor = new Float32Array(PALETTE.ink);
    this.fogExploredTint = new Float32Array(PALETTE.fogExploredTint);
    this.hazeColor = new Float32Array(PALETTE.haze);

    // Scratch matrices
    this._modelMat = Mat4.create();
    this._partMat = Mat4.create();
    this._invPivotMat = Mat4.create();
    this._localPartMat = Mat4.create();
    this._worldPartMat = Mat4.create();
    this._tmpMatA = Mat4.create();
    this._tmpMatB = Mat4.create();
    this._tmpMatC = Mat4.create();
    this._normalMat = new Float32Array(9);
    this._lightView = Mat4.create();
    this._lightProj = Mat4.create();
    this._lightViewProj = Mat4.create();
    this._lightEye = new Float32Array(3);
    this._lightTarget = new Float32Array(3);
    this._lightUp = new Float32Array([0, 1, 0]);

    // Dynamic point lights & CommonLighting UBO
    this._pointLightPosRad = new Float32Array(MAX_POINT_LIGHTS * 4);
    this._pointLightColor = new Float32Array(MAX_POINT_LIGHTS * 4);
    this._pointLightCount = 0;
    this._commonLightingUbo = null;
    this._commonLightingData = new Float32Array(COMMON_LIGHTING_UBO_FLOATS);
    this._frameRenderSeq = 0;
    this._selectedIds = null;
    this._commonTexturesBoundSeq = 0;
    this._uboSyncedSeq = -1;
    this._uboSyncedTime = Number.NaN;
    this._uboSyncedCam = null;
    this._uboSyncedIgnoreFog = false;
    this._uboSyncedRange = 0;
    this._uboSyncedGlowCeiling = 0;
    this._uboSyncedDisableSsr = false;
    this._introPowerWave = new Float32Array(4);
    this._introWavePath = new Float32Array(INTRO_WAVE_PATH_MAX_POINTS * 4);
    this._introDayGrade = 0;
    this._entityPartBatches = new Map();
    this._initCommonLightingUbo?.();

    // Compile all shader programs (or defer for async KHR_parallel_shader_compile)
    const deferShaders = Boolean(options.deferShaders || options.deferPrograms);
    if (deferShaders) {
      this.programs = {};
      this._shadersReady = false;
    } else {
      this.programs = createRendererPrograms(gl);
      this._shadersReady = true;
    }

    // Procedural textures & map textures
    this.procTex = createProceduralTextures(gl);
    this.mapSize = MAP_SIZE;
    this.mapWorldSize = WORLD_SIZE;
    this.rtgi = null;
    createMapDataTexturesFor(this, MAP_SIZE);
    this.cityGlowSize = 128;
    this.cityGlowTex = createMapDataTexture(gl, this.cityGlowSize, this.cityGlowSize, gl.LINEAR);
    this._cityGlowPixels = new Uint8Array(this.cityGlowSize * this.cityGlowSize * 4);
    for (let i = 0; i < this.cityGlowSize * this.cityGlowSize; i++) {
      this._cityGlowPixels[i * 4 + 3] = 255;
    }
    this._uploadMapTex(this.cityGlowTex, this._cityGlowPixels, this.cityGlowSize, this.cityGlowSize);
    this.smokeNoise3D = createSmokeNoise3DTexture(gl);
    this.snowTrackSize = 256;
    this.snowTrackTex = createSnowTrackTextureFor(this);
    this._lastSnowTrackVersion = -1;
    this.groundLayers = createGroundLayersState(GROUND_LAYER_SIZE, DECAL_ATLAS_SIZE);
    initGroundLayerTexturesFor(this);
    this._envUniforms = {
      snow: 0,
      wetness: 0,
      night: 0,
      lightning: 0,
      disasterReentry: 0,
      ionStorm: 0,
      acidLevelOffset: 0,
    };
    this.expansionRenderer = deferShaders
      ? new ExpansionRenderer(gl, this, null)
      : new ExpansionRenderer(gl, this, null).init();
    this.wave2Renderer = new Wave2Renderer(gl, { renderer: this, deferPrograms: deferShaders });
    this._baseSunDir = Vec3.normalize(new Float32Array(3), [0.65, 0.68, 0.34]);
    this._rootPixels = new Uint8Array(MAP_SIZE * MAP_SIZE * 4);
    this._fogPixels = new Uint8Array(MAP_SIZE * MAP_SIZE * 4);
    this._fogDisplayFloat = null;
    this._fogSmokeFloat = null;
    this._fogDisplayPixels = null;
    this._biomePixels = new Uint8Array(MAP_SIZE * MAP_SIZE * 4);
    this._roadPixels = new Uint8Array(MAP_SIZE * 2 * MAP_SIZE * 2 * 4);
    this._influencePixels = new Uint8Array(MAP_SIZE * MAP_SIZE * 4);
    // Default fog to fully visible until sim provides fog array
    for (let i = 0; i < MAP_SIZE * MAP_SIZE; i++) {
      this._fogPixels[i * 4] = 255;
      this._fogPixels[i * 4 + 3] = 255;
    }
    this._uploadMapTex(this.fogTex, this._fogPixels, MAP_SIZE, MAP_SIZE);

    // Fullscreen quad & dynamic FX batch (65k verts supports huge buzzing drone swarm clouds)
    this.quad = createFullscreenQuad(gl);
    this.fxBatch = new FxQuadBatch(gl);

    // Shadow FBO (2048x2048)
    this._initShadowMap();

    // G-Buffer & Bloom FBOs
    this.gbuffer = null;
    this.bloom = null;
    this._initRenderTargets(this.width, this.height);

    // Crystal instancing data
    this.crystalInstData = createCrystalStream();
    this.crystalInstCount = 0;
    this._viridianMesh = null;
    this._voltaicMesh = null;
    this.viridianInstCount = 0;
    this.voltaicInstCount = 0;
    this._voltaicInstData = createCrystalStream();
    initCrystalInstVbosFor(this);
    this._crystalVaos = new Map();

    // Map & model library
    this.map = null;
    this.horizonStateOverride = null;
    this.terrainMesh = null;
    this._terrainVerts = null;
    this._ownsTerrainMesh = false;
    this.staticProps = [];
    this._propBatches = [];
    this._ambientBatches = { hoverCar: null, groundCar: null, civilian: null };
    this._debrisBatches = { rubbleMound: null, unitWreck: null };
    this.modelLibrary = null;
    resetSyncStateFor(this, true);
    this._ambientCullBounds = { minX: 0, maxX: this.mapWorldSize, minZ: 0, maxZ: this.mapWorldSize };
    this._shadowCullBounds = { minX: 0, maxX: this.mapWorldSize, minZ: 0, maxZ: this.mapWorldSize };
    this._boundIsBuildingExplored = this._isBuildingExplored.bind(this);
    this._boundSampleTerrainHeight = this.sampleTerrainHeight.bind(this);
    this._boundBindCommonLightingUniforms = this._bindCommonLightingUniforms.bind(this);
    this._signageDrawOpts = {
      program: null,
      atlas: null,
      sim: null,
      camera: null,
      time: 0,
      staticProps: this.staticProps,
      buildings: [],
      camBounds: this._ambientCullBounds,
      ignoreFog: false,
      isBuildingExplored: this._boundIsBuildingExplored,
      sampleTerrainHeight: this._boundSampleTerrainHeight,
      bindCommonLightingUniforms: this._boundBindCommonLightingUniforms,
      stats: null,
    };

    // Pooled battlefield particle physics system
    this._particles = [];
    this._particleCursor = 0;
    this._particleRng = 0x51f23a1d;
    this._seenFxIds = new Set();
    this._lastRenderTime = null;
    this._ruinSmokeAccum = 0;
    this._constructSparkAccum = 0;
    this._factionFxViewCtx = {
      camera: null as unknown as CameraLike,
      time: 0,
      alpha: 1,
      viewerTeam: 0,
      ignoreFog: false,
      fxBounds: null,
    };

    // 3D studio icon baker cache & resources
    this._iconCache = {};
    this._iconFbo = null;
    this._iconColorTex = null;
    this._iconDepthRb = null;
    this._iconProgram = null;
    this._iconCanvas = null;
    this._iconPixels = null;
    this._iconJob = null;

    if (modelLibrary) {
      this.setModelLibrary(modelLibrary);
    }

    // Frame stats
    this._stats = {
      drawCalls: 0,
      triangles: 0,
      crystalInstances: 0,
      pointLights: 0,
      fxVertices: 0,
      signageQuads: 0,
      hasFloatRT1: this.hasFloatRT1,
      hdrActive: this.hdrActive,
      colorSpace: this.hdrColorSpace,
      resolution: [this.width, this.height],
    };

    // Context loss / restoration handlers
    this._onContextLost = (e: Event): void => {
      e?.preventDefault?.();
      this._contextLost = true;
      this._compileAbort?.abort();
      this._compileAbort = null;
      invalidateShaderRegistry(this.gl, false);
    };
    this._onContextRestored = (): void => {
      this._contextLost = false;
      this._handleContextRestored();
    };
    canvas.addEventListener?.('webglcontextlost', this._onContextLost);
    canvas.addEventListener?.('webglcontextrestored', this._onContextRestored);
  }

  /**
   * Create and asynchronously compile all shaders via KHR_parallel_shader_compile.
   */
  static async createAsync(
    canvas: HTMLCanvasElement,
    modelLibrary: ModelLibraryLike | null = null,
    options: ComicRendererOptions = {},
    started?: Promise<RendererProgramMap | null>
  ): Promise<ComicRenderer> {
    const renderer = new ComicRenderer(canvas, modelLibrary, { ...options, deferShaders: true });
    await renderer.initAsync(options, started);
    return renderer;
  }

  /**
   * Compile all core + Expansion + Wave2 shader programs asynchronously without stalling the main thread.
   */
  async compileShadersAsync(
    options: ComicRendererOptions = {},
    started?: Promise<RendererProgramMap | null>
  ): Promise<RendererProgramMap> {
    const gl = this.gl;
    if (this._shadersReady && Object.keys(this.programs).length > 0) {
      options.onProgress?.({ completed: 1, total: 1, ratio: 1, key: null });
      return this.programs;
    }

    const compileOpts = this._compileAbort
      ? { ...options, signal: options.signal ?? this._compileAbort.signal }
      : options;
    const compiled = await buildForTargetsWhile(
      gl,
      Promise.resolve(started).then((programs) => programs ?? startRendererPrograms(gl, compileOpts))
    );
    if (compileOpts.signal?.aborted || this._contextLost) {
      return this.programs;
    }
    this.programs = compiled;
    this.expansionRenderer?.init?.(compiled);
    this.wave2Renderer?.init?.(compiled);
    this._shadersReady = true;
    return this.programs;
  }

  async initAsync(options: ComicRendererOptions = {}, started?: Promise<RendererProgramMap | null>): Promise<this> {
    await this.compileShadersAsync(options, started);
    return this;
  }

  getShaderCompileStats(): ShaderCompileStats {
    return {
      uniquePrograms: getShaderRegistry(this.gl).size,
      parallelShaderCompile: Boolean(this.gl._caps?.parallelShaderCompile),
      ready: Boolean(this._shadersReady),
    };
  }

  _configureHdrBuffer(width: number, height: number, reinitTargets = true): HdrBufferConfig {
    const prevActive = this.hdrActive;
    const prevSpace = this.hdrColorSpace;
    const res = configureHdrDrawingBuffer(this.gl, width, height, {
      hdrEnabled: this.hdrEnabled,
      wideGamutSdr: false,
      caps: this.displayColorCaps,
    });
    this.hdrActive = res.hdrActive;
    this.hdrColorSpace = res.colorSpace;
    if (this._stats) {
      this._stats.hdrActive = this.hdrActive;
      this._stats.colorSpace = this.hdrColorSpace;
    }
    if (reinitTargets && (prevActive !== this.hdrActive || prevSpace !== this.hdrColorSpace)) {
      this._initRenderTargets(this.width, this.height);
    }
    syncScreenOutput(this, this.hdrOverlay);
    return res;
  }

  setHdrEnabled(enabled: boolean): HdrStatus {
    this.hdrEnabled = Boolean(enabled);
    this._configureHdrBuffer(this.width, this.height, true);
    return this.getHdrStatus();
  }

  getHdrStatus(): HdrStatus {
    return {
      hdrEnabled: this.hdrEnabled,
      hdrActive: this.hdrActive,
      fullRange: this.hdrActive && hasFullRange(this.screenOutput),
      colorSpace: this.hdrColorSpace,
      hdrPeak: this.hdrPeak,
      displayColorCaps: { ...this.displayColorCaps },
      drawingBufferStorageSupported: typeof this.gl.drawingBufferStorage === 'function',
      colorBufferFloat: Boolean(this.gl._caps?.colorBufferFloat),
    };
  }

  setLiveSignageEnabled(enabled: boolean): void {
    this.liveSignageEnabled = Boolean(enabled);
    this.signageAtlas?.setEnabled(this.liveSignageEnabled);
  }

  setCursorLightEnabled(enabled: boolean): void {
    this.cursorLightEnabled = Boolean(enabled);
    this.graphics.cursorLight = this.cursorLightEnabled;
    if (!this.cursorLightEnabled) {
      this._cursorLight.active = false;
    }
  }

  getCursorLightEnabled(): boolean {
    return this.cursorLightEnabled;
  }

  _updateCursorLight(uiState: RenderUiStateLike | null | undefined, dt: number): void {
    const cl = this._cursorLight;
    const hw = uiState?.hoverWorld;
    const wx = hw?.wx ?? hw?.x;
    const wz = hw?.wz ?? hw?.z;
    const isHoverValid =
      this.cursorLightEnabled &&
      !uiState?.modalOpen &&
      Boolean(hw) &&
      hw?.active !== false &&
      typeof wx === 'number' &&
      Number.isFinite(wx) &&
      typeof wz === 'number' &&
      Number.isFinite(wz);

    if (isHoverValid && wx !== undefined && wz !== undefined) {
      const groundY =
        typeof hw?.wy === 'number' && Number.isFinite(hw.wy)
          ? hw.wy
          : typeof hw?.y === 'number' && Number.isFinite(hw.y)
            ? hw.y
            : this.sampleTerrainHeight(wx, wz);
      cl.active = true;
      cl.targetX = wx;
      cl.targetY = groundY;
      cl.targetZ = wz;
      // Snap world position directly to hovered cursor world coordinates (zero smoothing lag)
      cl.worldX = wx;
      cl.worldY = groundY;
      cl.worldZ = wz;
      cl.intensity = Math.min(1, cl.intensity + (dt > 0 ? dt * 8.0 : 1));
    } else {
      cl.active = false;
      cl.intensity = Math.max(0, cl.intensity - (dt > 0 ? dt * 5.0 : 1));
    }
  }

  _trimParticlePool(cap: number): void {
    const n = this._particles.length;
    if (n <= cap) return;
    if (cap <= 0) {
      this._particles.length = 0;
      this._particleCursor = 0;
      return;
    }
    if (this._particleCursor === 0 || n < MAX_PARTICLES) {
      this._particles = this._particles.slice(n - cap);
    } else {
      const kept: PooledParticle[] = new Array(cap);
      const start = (this._particleCursor - cap + n) % n;
      for (let i = 0; i < cap; i++) {
        kept[i] = this._particles[(start + i) % n]!;
      }
      this._particles = kept;
    }
    this._particleCursor = 0;
  }

  updateSignageState(state: Partial<SignageState> = {}): void {
    this.signageAtlas?.updateState(state);
  }

  setIntroPowerWave(originX: number, originZ: number, waveRadius: number, weight = 1.0): void {
    this._introPowerWave[0] = Number.isFinite(originX) ? originX : 0;
    this._introPowerWave[1] = Number.isFinite(originZ) ? originZ : 0;
    this._introPowerWave[2] = Number.isFinite(waveRadius) ? waveRadius : 0;
    this._introPowerWave[3] = clamp(Number.isFinite(weight) ? weight : 0, 0, 1);
  }

  clearIntroPowerWave(): void {
    this._introPowerWave[0] = 0;
    this._introPowerWave[1] = 0;
    this._introPowerWave[2] = 0;
    this._introPowerWave[3] = 0;
    this._introWavePath.fill(0);
  }

  /** Road the intro wave travels along (packed by `packIntroWavePath`); zeros fall back to a radius. */
  setIntroWavePath(data: Float32Array | null | undefined): void {
    this._introWavePath.fill(0);
    if (data) this._introWavePath.set(data.subarray(0, this._introWavePath.length));
  }

  /** Render-only day-start grade for the intro (0 = the map's own time of day, 1 = fully graded dark). */
  setIntroDayGrade(grade: number): void {
    this._introDayGrade = clamp(Number.isFinite(grade) ? grade : 0, 0, 1);
  }

  /**
   * Warm up shader programs, signage + wayfinding atlases, and ground layers
   * behind the intro black curtain so frame 0 has no compile or upload hitch.
   */
  warmUpMatch(
    sim: RenderSimulationLike | null | undefined,
    camera: RenderCameraLike,
    uiState: RenderUiStateLike | null = null
  ): void {
    warmUpMatchRenderer(this, sim, camera, uiState);
  }

  setPerfRelief(relief: RendererPerfReliefOptions = {}): void {
    const level = relief.level ?? 0;
    const nextMaxP =
      relief.maxParticles != null && Number.isFinite(relief.maxParticles)
        ? Math.max(1, Math.min(MAX_PARTICLES, Math.floor(relief.maxParticles)))
        : level >= 2
          ? 250
          : level === 1
            ? 500
            : MAX_PARTICLES;
    const nextParticleScale =
      relief.particleScale != null && Number.isFinite(relief.particleScale)
        ? clamp(relief.particleScale, 0.05, 1.0)
        : level >= 4
          ? 0.12
          : level === 3
            ? 0.22
            : level === 2
              ? 0.35
              : level === 1
                ? 0.6
                : 1.0;
    const nextAllowExtraShadows =
      relief.allowExtraShadows !== undefined ? Boolean(relief.allowExtraShadows) : level < 1;
    const nextTrafficScale =
      relief.ambientTrafficScale != null && Number.isFinite(relief.ambientTrafficScale)
        ? clamp(relief.ambientTrafficScale, 0, 1)
        : relief.trimAmbientFx
          ? level >= 2
            ? 0.2
            : 0.5
          : 1.0;
    const signageIntervalMs =
      relief.signageIntervalMs != null && Number.isFinite(relief.signageIntervalMs)
        ? Math.max(40, Math.round(relief.signageIntervalMs))
        : null;
    if (signageIntervalMs != null && this.signageAtlas) {
      this.signageAtlas.updateIntervalMs = signageIntervalMs;
    }
    this.perfRelief = {
      level,
      dprCap: relief.dprCap != null && Number.isFinite(relief.dprCap) ? relief.dprCap : null,
      dprScale: relief.dprScale != null && Number.isFinite(relief.dprScale) ? clamp(relief.dprScale, 0.25, 1.0) : 1.0,
      maxParticles: nextMaxP,
      particleScale: nextParticleScale,
      maxPointLights:
        relief.maxPointLights != null && Number.isFinite(relief.maxPointLights)
          ? Math.max(0, Math.floor(relief.maxPointLights))
          : null,
      disableRtGi: Boolean(relief.disableRtGi),
      allowExtraShadows: nextAllowExtraShadows,
      shadowSkip: Math.max(1, Math.floor(relief.shadowSkip ?? 1)),
      trimAmbientFx: Boolean(relief.trimAmbientFx),
      ambientTrafficScale: nextTrafficScale,
      signageIntervalMs,
      maxEnvLights:
        relief.maxEnvLights != null && Number.isFinite(relief.maxEnvLights)
          ? Math.max(0, Math.floor(relief.maxEnvLights))
          : null,
      enableWetCurbSsr: relief.enableWetCurbSsr ?? true,
    };
    this._trimParticlePool(nextMaxP);
  }

  getPerfRelief(): RendererPerfReliefOptions {
    return { ...this.perfRelief };
  }

  getEffectiveDprCap(baseDpr?: number | null): number | null {
    const cap = this.perfRelief?.dprCap ?? null;
    const rawScale = this.perfRelief?.dprScale;
    const scale = rawScale != null && Number.isFinite(rawScale) ? clamp(rawScale, 0.25, 1.0) : 1.0;
    if (baseDpr != null && Number.isFinite(baseDpr)) {
      const scaled = baseDpr * scale;
      return cap !== null ? Math.min(scaled, cap) : scaled;
    }
    return cap;
  }

  _handleContextRestored(): void {
    const gl = this.gl;
    if (!gl || gl.isContextLost?.()) return;
    this._contextLost = false;
    dropWanted(gl);

    // Issue #9 & #15: Refresh WebGL2 capabilities (EXT_color_buffer_float, OES_texture_float_linear, KHR_parallel_shader_compile)
    refreshGLCaps(gl);
    this.hasFloatRT1 = Boolean(gl._caps?.colorBufferFloat);
    if (this._stats) {
      this._stats.hasFloatRT1 = this.hasFloatRT1;
    }
    this._configureHdrBuffer(this.width, this.height, false);

    // Clear stale GPU resources before recreating objects for the new context (freeGpu = false avoids deleting dead handles)
    this._disposeEntityPartBatches?.(false);
    this._commonLightingUbo = null;
    this._uboSyncedSeq = -1;
    this._initCommonLightingUbo?.();
    this._disposePropBatches(false);
    this._disposeAmbientBatches(false);
    releaseTerrainRelief(this, false);
    releaseLivingSurface(this, false);
    this._disposeDebrisBatches(false);
    this._disposePreBloomBatch(false);
    this._disposeRenderTargets(false);
    this._iconFbo = null;
    this._iconColorTex = null;
    this._iconDepthRb = null;
    this._iconProgram = null;
    this._iconCache = {};
    this._crystalVaos.clear();
    this._viridianMesh = null;
    this._voltaicMesh = null;
    this._ownsTerrainMesh = false;
    this.terrainMesh = null;
    (this.expansionRenderer as { dispose?: (freeGpu?: boolean) => void } | null)?.dispose?.(false);
    (this.wave2Renderer as { dispose?: (freeGpu?: boolean) => void } | null)?.dispose?.(false);
    this.programs = {};
    this._shadersReady = false;

    // Recreate procedural, map, and FX GPU objects
    this.procTex = createProceduralTextures(gl);
    const size = this.mapSize || MAP_SIZE;
    createMapDataTexturesFor(this, size);
    this.cityGlowTex = createMapDataTexture(gl, this.cityGlowSize, this.cityGlowSize, gl.LINEAR);
    this._uploadMapTex(this.cityGlowTex, this._cityGlowPixels, this.cityGlowSize, this.cityGlowSize);
    this.smokeNoise3D = createSmokeNoise3DTexture(gl);
    if (!this.groundLayers) {
      this.groundLayers = createGroundLayersState(GROUND_LAYER_SIZE, DECAL_ATLAS_SIZE);
    }
    initGroundLayerTexturesFor(this);
    this._uploadMapTex(this.fogTex, this._fogPixels, size, size);
    this.snowTrackTex = createSnowTrackTextureFor(this);
    resetSyncStateFor(this, false);

    this.quad = createFullscreenQuad(gl);
    this.fxBatch = new FxQuadBatch(gl);
    initCrystalInstVbosFor(this);

    this._initShadowMap();
    this._initRenderTargets(this.width, this.height);

    if (this.signageAtlas) {
      (this.signageAtlas as { dispose: (freeGpu?: boolean) => void }).dispose(false);
      this.signageAtlas = new HtmlSignageAtlas(gl, this.canvas);
      this.signageAtlas.setEnabled(this.liveSignageEnabled);
    }
    if (this.signagePass) {
      (this.signagePass as { dispose: (freeGpu?: boolean) => void }).dispose(false);
      this.signagePass = new SignagePass(gl);
    }
    if (this.modelLibrary) {
      reuploadModelMeshes(gl, this.modelLibrary);
      this.setModelLibrary(this.modelLibrary);
    }
    if (this.map) {
      const tm = this.map.terrainMesh as
        | { vao?: WebGLVertexArrayObject | null; vbo?: WebGLBuffer | null; ebo?: WebGLBuffer | null }
        | null
        | undefined;
      if (tm && typeof tm === 'object') {
        tm.vao = null;
        tm.vbo = null;
        tm.ebo = null;
      }
      this.initMap(this.map);
    }

    // Issue #15: Recompile all shaders asynchronously with freshly probed KHR_parallel_shader_compile
    this._compileAbort?.abort();
    const ac = new AbortController();
    this._compileAbort = ac;
    void this.compileShadersAsync({ ...this._initOptions, signal: ac.signal }).catch(() => {});
  }

  resize(w: number, h: number): void {
    const nextW = Math.max(1, Math.floor(w));
    const nextH = Math.max(1, Math.floor(h));
    if (nextW === this.width && nextH === this.height && this.gbuffer) {
      return;
    }
    this.width = nextW;
    this.height = nextH;
    if (this.canvas.width !== nextW) this.canvas.width = nextW;
    if (this.canvas.height !== nextH) this.canvas.height = nextH;
    this._configureHdrBuffer(nextW, nextH, false);
    this._initRenderTargets(nextW, nextH);
    this._stats.resolution[0] = nextW;
    this._stats.resolution[1] = nextH;
  }

  /** Add the campaign's own scenery to the library the first time a campaign map or film needs it. */
  loadCampaignScenery(): void {
    const build = this._campaignScenery;
    const props = this.modelLibrary?.props;
    if (!build || !props || this._contextLost) return;
    this._campaignScenery = null;
    for (const [id, model] of Object.entries(build())) props[id] = normalizeModel(this.gl, model);
  }

  /**
   * Initialize terrain geometry and static map props from map data.
   */
  initMap(map: RenderMapLike | null): void {
    const gl = this.gl;
    this.map = map;
    if (isCampaignSurfaceMap(map)) this.loadCampaignScenery();

    if (this._ownsTerrainMesh && this.terrainMesh) {
      destroyMesh(gl, this.terrainMesh);
      this.terrainMesh = null;
      this._ownsTerrainMesh = false;
    }

    const size = map?.width || map?.size || MAP_SIZE;
    this.mapSize = size;
    this.mapWorldSize = size * TILE_SIZE;

    if (size !== MAP_SIZE) {
      gl.deleteTexture(this.rootTex);
      gl.deleteTexture(this.fogTex);
      gl.deleteTexture(this.biomeTex);
      if (this.roadTex) gl.deleteTexture(this.roadTex);
      gl.deleteTexture(this.influenceTex);
      createMapDataTexturesFor(this, size);
      this._rootPixels = new Uint8Array(size * size * 4);
      this._fogPixels = new Uint8Array(size * size * 4);
      this._biomePixels = new Uint8Array(size * size * 4);
      this._roadPixels = new Uint8Array(size * 2 * size * 2 * 4);
      this._influencePixels = new Uint8Array(size * size * 4);
      for (let i = 0; i < size * size; i++) {
        this._fogPixels[i * 4] = 255;
        this._fogPixels[i * 4 + 3] = 255;
      }
      this._uploadMapTex(this.fogTex, this._fogPixels, size, size);
    }

    // Build smooth 3x3-blurred 4-channel biome splat texture (R=SEEP, G=MARSH, B=CONCRETE, A=river bank / ramp)
    const bPix = this._biomePixels;
    if (map?.biomes && bPix && map.biomes.length >= size * size) {
      const biomes = map.biomes;
      bakeBiomeWeights(bPix, biomes, size);
      paintStreetAprons(map, bPix);
      this._uploadMapTex(this.biomeTex, bPix, size, size);
      this._buildAndUploadRoadTex(biomes, size);
    } else if (bPix) {
      bPix.fill(0);
      this._uploadMapTex(this.biomeTex, bPix, size, size);
      if (this._roadPixels && this.roadTex) {
        this._roadPixels.fill(0);
        this._uploadMapTex(this.roadTex, this._roadPixels, size * 2, size * 2);
        refreshMapTextureMipmaps(gl, this.roadTex, 8);
      }
    }

    resetSyncStateFor(this, true);
    this._terrainVerts = null;
    this._particles.length = 0;
    this._particleCursor = 0;
    this._seenFxIds.clear();
    this._ruinSmokeAccum = 0;
    if (this._influencePixels) {
      this._influencePixels.fill(0);
      this._uploadMapTex(this.influenceTex, this._influencePixels, size, size);
    }

    if (map?.terrainMesh) {
      const tm = map.terrainMesh;
      const verts =
        tm.vertices instanceof Float32Array ? tm.vertices : tm.vertices ? new Float32Array(tm.vertices) : null;
      if (tm.vao) {
        this.terrainMesh = {
          ...tm,
          vao: tm.vao,
          indexCount: tm.indexCount ?? 0,
        };
        this._terrainVerts = verts;
        this._ownsTerrainMesh = false;
      } else {
        const safeVerts = verts?.slice() ?? new Float32Array(0);
        paintLandscape(map, safeVerts);
        const safeIndices =
          tm.indices instanceof Uint32Array
            ? tm.indices
            : tm.indices
              ? new Uint32Array(tm.indices)
              : new Uint32Array(0);
        this._terrainVerts = safeVerts;
        this.terrainMesh = uploadMesh(gl, { vertices: safeVerts, indices: safeIndices }, { dynamic: true });
        this._ownsTerrainMesh = true;
      }
    } else if (map?.cornerHeights && map?.biomes && size === MAP_SIZE) {
      const built = buildTerrainMesh(map as Parameters<typeof buildTerrainMesh>[0]);
      paintLandscape(map, built.vertices);
      this._terrainVerts = built.vertices;
      this.terrainMesh = uploadMesh(gl, built, { dynamic: true });
      this._ownsTerrainMesh = true;
    } else {
      const built = this._buildTerrainMesh(map, size);
      paintLandscape(map, built.vertices);
      this._terrainVerts = built.vertices;
      this.terrainMesh = uploadMesh(gl, built, { dynamic: true });
      this._ownsTerrainMesh = true;
    }

    initTerrainRelief(this, map);
    syncLivingSurfaceForMap(this, map, this.horizonStateOverride);

    // Cache static map props & build per-prop-type hardware instance VBOs
    this.staticProps = composeNeighborhoods(map, this.modelLibrary?.props);
    this._rebuildPropBatches();
    this._buildAndUploadCityGlowTex(map);
    if (this.groundLayers && this.bakedLightTex) {
      bakeGroundLightMap(this.groundLayers, map);
      this._uploadMapTex(
        this.bakedLightTex,
        this.groundLayers.lightPixels,
        this.groundLayers.size,
        this.groundLayers.size
      );
    }
    if (this.groundLayers && this.decalMapTex) {
      bakeGroundDecalMap(this.groundLayers, map);
      this._uploadMapTex(
        this.decalMapTex,
        this.groundLayers.decalPixels,
        this.groundLayers.size,
        this.groundLayers.size
      );
    }
    if (this.groundLayers && this.heightFieldTex) {
      bakeGroundHeightField(this.groundLayers, map, this.modelLibrary);
      gl.bindTexture(gl.TEXTURE_2D, this.heightFieldTex);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        this.groundLayers.size,
        this.groundLayers.size,
        gl.RG,
        gl.UNSIGNED_BYTE,
        this.groundLayers.heightFieldPixels
      );
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  }

  uploadMap(map: RenderMapLike | null): void {
    return this.initMap(map);
  }

  setMap(map: RenderMapLike | null): void {
    return this.initMap(map);
  }

  setGraphicsOptions(opts: GraphicsOptionsInput = {}): void {
    const prevQuality = this.graphics.quality;
    const prevShadows = this.graphics.shadows;
    this.graphics = {
      ...this.graphics,
      ...opts,
    };
    if (this.graphics.shadows && !prevShadows) {
      this._shadowDirty = true;
    }
    if (this.graphics.quality === 'low') {
      this.setLiveSignageEnabled(false);
    } else if (opts.liveSignage !== undefined) {
      this.setLiveSignageEnabled(opts.liveSignage);
    }
    if (opts.hdrEnabled !== undefined) {
      this.setHdrEnabled(opts.hdrEnabled);
    }
    if (opts.cursorLight !== undefined) {
      this.setCursorLightEnabled(opts.cursorLight);
    }
    if (opts.quality !== undefined && opts.quality !== prevQuality) {
      this._initRenderTargets(this.width, this.height);
    } else {
      if (this.graphics.bloom === false && this.bloom) {
        this._disposeBloomTargets?.(true);
      } else if (this.graphics.bloom !== false && !this.bloom && this.gbuffer) {
        this._ensureBloomTargets?.();
      }
      if (this.graphics.rayTracing === false && this.rtgi) {
        this._disposeRtgiTargets?.(true);
      } else if (this.graphics.rayTracing !== false && !this.rtgi && this.gbuffer) {
        this._ensureRtgiTargets?.();
      }
    }
  }

  _drawSignagePass(
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    camBounds: CullBounds
  ): void {
    // Also with live signs off, so that a lower quality setting still shrinks the texture.
    this.signagePass?.corpAtlas?.update(this.perfRelief?.level ?? 0);
    if (
      !this.liveSignageEnabled ||
      !this.signageAtlas ||
      !this.signagePass ||
      !this.programs.signage ||
      !this.gbuffer
    ) {
      this._stats.signageQuads = 0;
      return;
    }
    this.signageAtlas.update(sim, this._envUniforms, time);
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.gbuffer.fbo);
    gl.viewport(0, 0, this.gbuffer.width, this.gbuffer.height);
    const opts =
      this._signageDrawOpts ||
      (this._signageDrawOpts = {
        program: null,
        atlas: null,
        sim: null,
        camera: null,
        time: 0,
        staticProps: this.staticProps,
        buildings: [],
        camBounds,
        ignoreFog: false,
        isBuildingExplored: this._boundIsBuildingExplored || this._isBuildingExplored?.bind(this),
        sampleTerrainHeight: this._boundSampleTerrainHeight || this.sampleTerrainHeight?.bind(this),
        bindCommonLightingUniforms:
          this._boundBindCommonLightingUniforms || this._bindCommonLightingUniforms?.bind(this),
        stats: null,
      });
    opts.program = this.programs.signage;
    opts.atlas = this.signageAtlas;
    opts.sim = sim;
    opts.camera = camera;
    opts.time = time;
    opts.staticProps = this.staticProps;
    opts.hiddenProps = campaignHiddenSigns(this);
    opts.buildings = sim?.buildings ?? [];
    opts.camBounds = camBounds;
    opts.ignoreFog = this.ignoreFog;
    opts.stats = this._stats;
    // The governor's own level decides the wayfinding atlas resolution (#94: half size from level 2).
    opts.perfLevel = this.perfRelief?.level ?? 0;
    this.signagePass.draw(opts);
    this._stats.signageQuads = this.signagePass.lastQuadCount;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  _applyFactionRenderables(
    drawList: RenderableItem[],
    sim: RenderSimulationLike | null | undefined,
    time: number,
    camBounds: CullBounds,
    shadowBounds: CullBounds
  ): void {
    if (!sim) return;
    const fxSim = sim as unknown as FactionFxSimLike;
    const viewerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const ignoreFog = Boolean(this.ignoreFog) || viewerTeam < 0;
    const cocoonModel = this.modelLibrary?.features?.chitin_morph_cocoon;
    const cocoonParts = cocoonModel && Array.isArray(cocoonModel.parts) ? cocoonModel.parts : null;
    const crateModel = this.modelLibrary?.features?.rustborn_scrap_crate;
    const crateParts = crateModel && Array.isArray(crateModel.parts) ? crateModel.parts : null;

    let writeIdx = 0;
    const origLen = drawList.length;
    const morphOverlays: RenderableItem[] = [];
    let extraObjId = origLen + 200;

    for (let i = 0; i < origLen; i++) {
      const item = drawList[i];
      if (!item.isBuilding && item.entity) {
        const uAlpha = getFactionUnitAlpha(item.entity as FactionFxUnitLike, viewerTeam, fxSim, ignoreFog);
        if (uAlpha <= 0.001) continue;
        if (uAlpha < 0.999 && item.emissiveBoost < 1.18) {
          item.emissiveBoost = 1.18;
        }
        const morphProg = Number((item.entity as FactionFxUnitLike).morphProgress ?? 0);
        if (cocoonParts && morphProg > 0) {
          const pulse = 1.0 + 0.06 * Math.sin(time * 5.2 + Number(item.entity.id ?? i));
          const cScale = Math.max(0.82, item.sx * 0.95) * pulse;
          morphOverlays.push({
            entity: { id: 91000 + Number(item.entity.id ?? i), type: 'chitin_morph_cocoon', yaw: item.yaw },
            model: { parts: cocoonParts },
            isBuilding: true,
            inCamera: item.inCamera,
            inShadow: item.inShadow,
            wx: item.wx,
            wy: item.wy,
            wz: item.wz,
            yaw: item.yaw,
            sx: cScale,
            sy: cScale * (0.94 + 0.14 * clamp(morphProg, 0, 1)),
            sz: cScale,
            objectId: encodeObjectId(extraObjId++),
            factionColors: item.factionColors,
            emissiveBoost: 1.15 + 0.3 * clamp(morphProg, 0, 1),
            buildProgress: 1.0,
            hitFlash: item.hitFlash,
          });
        }
      }
      drawList[writeIdx++] = item;
    }
    drawList.length = writeIdx;
    for (let i = 0; i < morphOverlays.length; i++) {
      drawList.push(morphOverlays[i]);
    }

    const scrapCrates = fxSim.scrapCrates;
    if (crateParts && Array.isArray(scrapCrates) && scrapCrates.length > 0) {
      const rustColors = getFactionColors('rustborn');
      const pad = 2.6;
      for (let i = 0; i < scrapCrates.length; i++) {
        const crate = scrapCrates[i] as ScrapCrateLike | null | undefined;
        if (!crate || crate.collected || crate.consumed) continue;
        if (crate.life !== undefined && crate.life <= 0) continue;
        const wx = crate.x ?? crate.wx;
        const wz = crate.z ?? crate.wz;
        if (wx === undefined || wz === undefined || !Number.isFinite(wx) || !Number.isFinite(wz)) continue;
        const inCamera =
          wx + pad >= camBounds.minX &&
          wx - pad <= camBounds.maxX &&
          wz + pad >= camBounds.minZ &&
          wz - pad <= camBounds.maxZ;
        const inShadow =
          wx + pad >= shadowBounds.minX &&
          wx - pad <= shadowBounds.maxX &&
          wz + pad >= shadowBounds.minZ &&
          wz - pad <= shadowBounds.maxZ;
        if (!inCamera && !inShadow) continue;
        if (!ignoreFog && !this._isWorldVisible(sim, wx, wz)) continue;
        const wy = crate.y ?? this.sampleTerrainHeight(wx, wz);
        const idNum = typeof crate.id === 'number' ? crate.id : i;
        const yaw = ((idNum * 1.6180339) % 1) * Math.PI * 2;
        drawList.push({
          entity: { id: 92000 + idNum, type: 'rustborn_scrap_crate', yaw },
          model: { parts: crateParts },
          isBuilding: true,
          inCamera,
          inShadow,
          wx,
          wy,
          wz,
          yaw,
          sx: 0.92,
          sy: 0.92,
          sz: 0.92,
          objectId: encodeObjectId(extraObjId++),
          factionColors: rustColors,
          emissiveBoost: 1.05 + 0.2 * Math.sin(time * 4.5 + idNum),
          buildProgress: 1.0,
          hitFlash: 0,
        });
      }
    }
  }

  /**
   * Render a full battlefield frame from sim state, camera, and UI overlay state.
   */
  render(
    sim: RenderSimulationLike | null | undefined,
    camera: RenderCameraLike,
    uiState: RenderUiStateLike | null = null,
    time = 0,
    alpha = 1
  ): void {
    if (this._contextLost || !this._shadersReady || !this.programs?.composite) {
      return;
    }
    releaseBakedPixels();
    wantMatchModels(this, sim);
    this.catchingUp = fillWanted(this.gl) > 0;
    this._stats.drawCalls = 0;
    this._stats.triangles = 0;
    this._stats.fxVertices = 0;
    this._stats.signageQuads = 0;

    const isFirstRenderFrame = this._lastRenderTime === null;
    const dt = this._lastRenderTime !== null ? clamp(time - this._lastRenderTime, 0, 0.05) : 0.016;
    this._lastRenderTime = time;

    camera.setAspect(this.width, this.height);
    this._updateEnvironmentLighting(sim);
    applyThemeHazeColor(sim?.map || this.map, sim, this._envUniforms, this.hazeColor);
    applyLivingSurfaceAtmosphere(this, sim, this.horizonStateOverride);
    this._updateCursorLight(uiState, dt);

    const camBounds = this._computeAmbientCullBounds(camera);
    const sSpan = this._getShadowHalfSpan(camera) + 10.0;
    const shadowBounds = this._shadowCullBounds || (this._shadowCullBounds = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 });
    const tx = camera.targetX ?? 0;
    const tz = camera.targetZ ?? 0;
    shadowBounds.minX = tx - sSpan;
    shadowBounds.maxX = tx + sSpan;
    shadowBounds.minZ = tz - sSpan;
    shadowBounds.maxZ = tz + sSpan;
    this._ambientCullBounds = camBounds;

    this._syncDynamicProps(sim);
    this._syncDynamicTerrain(sim);
    this._updateInfluenceAndCraterTex(sim);
    this._updateAmbientBatches(sim, camera);
    this._updateDebrisBatches(sim, camBounds, alpha);
    const calm = isRenderReducedMotion(this) || Boolean(uiState?.reducedMotion);
    updateHole(this, sim, uiState?.paused ? 0 : dt, alpha, calm);
    updateStorm(this, sim, uiState?.paused ? 0 : dt, alpha, calm, uiState?.hoverWorld);
    this._ingestAndStepParticles(sim, camera, uiState?.paused ? 0 : dt);
    const maxParticles = this.perfRelief?.maxParticles ?? null;
    if (maxParticles !== null && this._particles.length > maxParticles) {
      this._trimParticlePool(maxParticles);
    }

    const fogReducedMotion =
      Boolean(uiState?.reducedMotion) ||
      Boolean((camera as { reducedMotion?: boolean } | null | undefined)?.reducedMotion);
    const fogDt = uiState?.paused || isFirstRenderFrame ? 0 : Math.min(dt, 0.1);
    this._updateMapDataTextures(sim, fogDt, fogReducedMotion);
    this._updateGroundLayers?.(sim);
    this._gatherCrystalInstances(sim, time);
    this._stepSearchlights(sim, camera, uiState?.paused ? 0 : dt, alpha);
    this._gatherPointLights(sim, camera, alpha);
    const maxPointLights = this.perfRelief?.maxPointLights ?? null;
    if (maxPointLights !== null && this._pointLightCount > maxPointLights) {
      this._pointLightCount = maxPointLights;
    }

    this._stats.crystalInstances = this.crystalInstCount;
    this._stats.pointLights = this._pointLightCount;

    this._distantModels = (camera.height ?? camera.eye?.[1] ?? 48) > 46;
    const drawList = this._buildRenderables(sim, time, alpha, camBounds, shadowBounds);
    this._applyFactionRenderables(drawList, sim, time, camBounds, shadowBounds);
    this.wave2Renderer?.update?.(sim, time, uiState?.paused ? 0 : dt, alpha);
    this._frameRenderSeq = ((this._frameRenderSeq || 0) + 1) | 0;
    if (this._frameRenderSeq === 0) this._frameRenderSeq = 1;
    this._selectedIds = uiState?.selectedIds ?? null;

    let drawShadows = false;
    if (this.graphics.shadows) {
      this._shadowFrameIdx = (this._shadowFrameIdx + 1) | 0;
      const shadowSkip = this.perfRelief?.shadowSkip ?? 1;
      const camX = camera.targetX ?? this.mapWorldSize * 0.5;
      const camZ = camera.targetZ ?? this.mapWorldSize * 0.5;
      const halfSpan = this._getShadowHalfSpan(camera);
      const cameraOrSunMoved =
        this._shadowDirty ||
        !Number.isFinite(this._lastShadowTargetX) ||
        Math.abs(camX - this._lastShadowTargetX) > 0.35 ||
        Math.abs(camZ - this._lastShadowTargetZ) > 0.35 ||
        Math.abs(halfSpan - this._lastShadowHalfSpan) > 0.25 ||
        Math.abs(this.sunDir[0] - this._lastShadowSunX) > 0.002 ||
        Math.abs(this.sunDir[1] - this._lastShadowSunY) > 0.002 ||
        Math.abs(this.sunDir[2] - this._lastShadowSunZ) > 0.002;
      if (cameraOrSunMoved || shadowSkip <= 1 || this._shadowFrameIdx % shadowSkip === 1) {
        this._updateLightMatrix(camera);
        drawShadows = true;
        // Redrawn every frame, the map holds only the casters this view needs, so it cannot be reused.
        this._shadowDirty = shadowSkip <= 1;
        this._lastShadowTargetX = camX;
        this._lastShadowTargetZ = camZ;
        this._lastShadowHalfSpan = halfSpan;
        this._lastShadowSunX = this.sunDir[0];
        this._lastShadowSunY = this.sunDir[1];
        this._lastShadowSunZ = this.sunDir[2];
      }
    }
    this._timeOfficeClock?.update();
    updateGroundCover(this, drawList, uiState, sim?.terrainVersion, camera);
    this._prepareVisiblePropBatches(camBounds, shadowBounds, camera);
    if (drawShadows) this._drawShadowPass(drawList, sim, time, alpha);
    this._drawGBufferPass(drawList, sim, camera, time, uiState, alpha);
    drawLivingSurfacePass(this, sim, camera, time, this.horizonStateOverride);
    this._drawSignagePass(sim, camera, time, camBounds);
    this._drawEmissiveSpritesAndSmokePass?.(sim, camera, time);
    if (this.graphics.bloom) {
      if (!this.bloom) this._ensureBloomTargets?.();
      this._drawBloomPass();
    }
    if (this.graphics.rayTracing && !this.perfRelief?.disableRtGi) {
      if (!this.rtgi) this._ensureRtgiTargets?.();
      if (this.rtgi) this._drawRayTracePass(time, camera);
    }
    this._drawCompositePass(camera, time);
    this.wave2Renderer?.drawGroundMarks?.({ viewProj: camera.viewProj, view: camera.view, camera, time }, sim, time);
    drawStorm(this, camera, time);
    this._drawUnitZoomOutlines(drawList, sim, camera, time, uiState?.canvasCssWidth);

    this._buildFxBatch(sim, camera, uiState, time, alpha);
    this.expansionRenderer?.renderFx?.(sim, {
      sim,
      camera,
      uiState,
      time,
      alpha,
      useRendererFx: true,
      stats: this._stats,
    });
    const fxCtx =
      this._factionFxViewCtx ||
      (this._factionFxViewCtx = {
        camera,
        time,
        alpha,
        viewerTeam: 0,
        ignoreFog: false,
        fxBounds: null,
      });
    fxCtx.camera = camera;
    fxCtx.time = time;
    fxCtx.alpha = alpha;
    fxCtx.viewerTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    fxCtx.ignoreFog = Boolean(this.ignoreFog) || (fxCtx.viewerTeam ?? 0) < 0;
    fxCtx.fxBounds = camBounds;
    renderFactionMechanicsFx(this, sim as unknown as FactionFxSimLike, fxCtx);
    this._drawFxPass(camera, time);
    this.wave2Renderer?.drawComposite?.(
      {
        viewProj: camera.viewProj,
        view: camera.view,
        camera,
        width: this.width,
        height: this.height,
        time,
        alpha,
        uiState,
      },
      sim,
      time
    );
    presentFrame(this.screenOutput);
  }

  setHorizonState(state: HorizonStateId | null): void {
    this.horizonStateOverride = state;
    if (this.map) {
      syncLivingSurfaceForMap(this, this.map, this.horizonStateOverride);
    }
  }

  getHorizonPassPlan(sim?: RenderSimulationLike | null): HorizonPassPlan {
    return resolveHorizonPassPlan(sim?.map || this.map, this.horizonStateOverride, this._envUniforms);
  }

  getStats(): RenderStats {
    return { ...this._stats };
  }

  dispose(): void {
    const gl = this.gl;
    this._compileAbort?.abort();
    this._compileAbort = null;
    this._unwatchColorCaps?.();
    this._unwatchColorCaps = null;
    closeScreenOutput(this.screenOutput);
    if (this.canvas) {
      this.canvas.removeEventListener?.('webglcontextlost', this._onContextLost);
      this.canvas.removeEventListener?.('webglcontextrestored', this._onContextRestored);
    }
    this.signageAtlas?.dispose();
    this.signagePass?.dispose();
    this._disposeEntityPartBatches?.();
    if (this._commonLightingUbo) {
      gl.deleteBuffer(this._commonLightingUbo);
      this._commonLightingUbo = null;
    }
    this._disposePropBatches();
    this._disposePreBloomBatch(true);
    this._disposeAmbientBatches();
    releaseTerrainRelief(this);
    releaseLivingSurface(this, true);
    this._disposeDebrisBatches();
    this._disposeRenderTargets();
    if (this._iconFbo) gl.deleteFramebuffer(this._iconFbo);
    if (this._iconColorTex) gl.deleteTexture(this._iconColorTex);
    if (this._iconDepthRb) gl.deleteRenderbuffer(this._iconDepthRb);
    if (this._iconProgram && this._iconProgram !== this.programs.iconStudio) {
      releaseProgram(gl, this._iconProgram);
    }
    this._iconProgram = null;
    if (this.shadowFbo) gl.deleteFramebuffer(this.shadowFbo);
    if (this.shadowDepthTex) gl.deleteTexture(this.shadowDepthTex);
    if (this.rootTex) gl.deleteTexture(this.rootTex);
    if (this.fogTex) gl.deleteTexture(this.fogTex);
    if (this.biomeTex) gl.deleteTexture(this.biomeTex);
    if (this.roadTex) gl.deleteTexture(this.roadTex);
    if (this.influenceTex) gl.deleteTexture(this.influenceTex);
    if (this.cityGlowTex) gl.deleteTexture(this.cityGlowTex);
    if (this.smokeNoise3D) gl.deleteTexture(this.smokeNoise3D);
    if (this.snowTrackTex) gl.deleteTexture(this.snowTrackTex);
    if (this.bakedLightTex) gl.deleteTexture(this.bakedLightTex);
    if (this.decalMapTex) gl.deleteTexture(this.decalMapTex);
    if (this.decalAtlasTex) gl.deleteTexture(this.decalAtlasTex);
    if (this.heightFieldTex) gl.deleteTexture(this.heightFieldTex);
    if (this._crystalInstVbo) gl.deleteBuffer(this._crystalInstVbo);
    if (this._voltaicInstVbo) gl.deleteBuffer(this._voltaicInstVbo);
    for (const vao of this._crystalVaos.values()) {
      gl.deleteVertexArray(vao);
    }
    this._crystalVaos.clear();
    if (this._ownsTerrainMesh && this.terrainMesh) {
      destroyMesh(gl, this.terrainMesh);
    }
    this.expansionRenderer?.dispose?.();
    this.wave2Renderer?.dispose?.();
    if (this.modelLibrary) {
      const canFree = Boolean(gl && !gl.isContextLost?.());
      const freed = new Set<unknown>();
      walkModelLibraryGpuMeshes(this.modelLibrary, (meshObj) => {
        if (canFree) {
          if (meshObj.vao && !freed.has(meshObj.vao)) {
            freed.add(meshObj.vao);
            gl.deleteVertexArray(meshObj.vao);
          }
          if (meshObj.vbo && !freed.has(meshObj.vbo)) {
            freed.add(meshObj.vbo);
            gl.deleteBuffer(meshObj.vbo);
          }
          if (meshObj.ebo && !freed.has(meshObj.ebo)) {
            freed.add(meshObj.ebo);
            gl.deleteBuffer(meshObj.ebo);
          }
        }
        meshObj.vao = null;
        meshObj.vbo = null;
        meshObj.ebo = null;
      });
    }
    this.procTex.dispose();
    this.quad.dispose();
    this.fxBatch.dispose();
    for (const prog of Object.values(this.programs)) {
      releaseProgram(gl, prog);
    }
    this.programs = {};
  }
}

function createMapDataTexturesFor(r: ComicRenderer, size: number): void {
  const gl = r.gl;
  r.rootTex = createMapDataTexture(gl, size, size, gl.LINEAR);
  r.fogTex = createMapDataTexture(gl, size, size, gl.LINEAR);
  r.biomeTex = createMapDataTexture(gl, size, size, gl.LINEAR);
  r.roadTex = createMapDataTexture(gl, size * 2, size * 2, gl.LINEAR_MIPMAP_LINEAR, {
    magFilter: gl.LINEAR,
    anisotropy: 8,
  });
  r.influenceTex = createMapDataTexture(gl, size, size, gl.LINEAR);
}

function createSnowTrackTextureFor(r: ComicRenderer): WebGLTexture | null {
  const gl = r.gl;
  return createTexture2D(
    gl,
    r.snowTrackSize,
    r.snowTrackSize,
    gl.R8,
    gl.RED,
    gl.UNSIGNED_BYTE,
    new Uint8Array(r.snowTrackSize * r.snowTrackSize),
    { minFilter: gl.LINEAR, magFilter: gl.LINEAR, wrapS: gl.CLAMP_TO_EDGE, wrapT: gl.CLAMP_TO_EDGE }
  );
}

function initGroundLayerTexturesFor(r: ComicRenderer): void {
  const gl = r.gl;
  const layers = r.groundLayers;
  if (!layers) return;
  r.bakedLightTex = createMapDataTexture(gl, layers.size, layers.size, gl.LINEAR);
  r._uploadMapTex(r.bakedLightTex, layers.lightPixels, layers.size, layers.size);
  r.decalMapTex = createMapDataTexture(gl, layers.size, layers.size, gl.NEAREST);
  r._uploadMapTex(r.decalMapTex, layers.decalPixels, layers.size, layers.size);
  r.decalAtlasTex = createMapDataTexture(gl, layers.atlasSize, layers.atlasSize, gl.LINEAR_MIPMAP_LINEAR, {
    magFilter: gl.LINEAR,
    maxLevel: DECAL_ATLAS_MAX_MIP_LEVEL,
    anisotropy: 8,
  });
  r._uploadMapTex(r.decalAtlasTex, layers.decalAtlasPixels, layers.atlasSize, layers.atlasSize);
  refreshMapTextureMipmaps(gl, r.decalAtlasTex, 8);
  r.heightFieldTex =
    gl.RG8 !== undefined
      ? createTexture2D(gl, layers.size, layers.size, gl.RG8, gl.RG, gl.UNSIGNED_BYTE, layers.heightFieldPixels, {
          minFilter: gl.LINEAR,
          magFilter: gl.LINEAR,
          wrapS: gl.CLAMP_TO_EDGE,
          wrapT: gl.CLAMP_TO_EDGE,
        })
      : null;
}

function initCrystalInstVbosFor(r: ComicRenderer): void {
  const gl = r.gl;
  const allocVbo = (byteLength: number): WebGLBuffer | null => {
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    return vbo;
  };
  r._crystalInstVbo = allocVbo(r.crystalInstData.byteLength);
  r._voltaicInstVbo = allocVbo(r._voltaicInstData.byteLength);
}

function resetSyncStateFor(r: ComicRenderer, resetCraterHeat: boolean): void {
  r._lastFogVersion = -1;
  r._lastRootVersion = -1;
  r._lastCrystalVersion = -1;
  r._lastPropsVersion = -1;
  r._lastTerrainVersion = -1;
  r._lastCraterTexVersion = -1;
  r._lastSnowTrackVersion = -1;
  r._lastInfluenceSim = null;
  if (resetCraterHeat) r._lastCraterHeatRefresh = -10;
  r._shadowDirty = true;
  r._lastFogRef = null;
  r._lastRootRef = null;
  r._lastCrystalRef = null;
  r._fogFadeActive = false;
  r._fogFadeInitialized = false;
  r._fogFadeMinX = 0;
  r._fogFadeMinZ = 0;
  r._fogFadeMaxX = -1;
  r._fogFadeMaxZ = -1;
}

Object.assign(
  ComicRenderer.prototype,
  programsAndBuffersMethods,
  lightingMethods,
  terrainPassMethods,
  instancedBatchesMethods,
  entityPassMethods,
  placementOverlayMethods,
  blastParticleMethods,
  particlePoolMethods,
  fxPrimitivesMethods,
  fxDronesAndTrafficMethods,
  fxPassMethods,
  postProcessMethods,
  iconBakerMethods
);

type AmbientHoverList = NonNullable<RenderSimulationLike['hoverTraffic']>;
type AmbientGroundList = NonNullable<RenderSimulationLike['groundTraffic']>;
type AmbientCivilianList = NonNullable<RenderSimulationLike['civilians']>;

const _ambientHoverScratch: AmbientHoverList = [];
const _ambientGroundScratch: AmbientGroundList = [];
const _ambientCivScratch: AmbientCivilianList = [];
const _ambientScaledSim: RenderSimulationLike = {
  hoverTraffic: _ambientHoverScratch,
  groundTraffic: _ambientGroundScratch,
  civilians: _ambientCivScratch,
};

function subsampleAmbientListInto<T>(list: T[] | undefined, dst: T[], scale: number): void {
  dst.length = 0;
  if (!list || list.length === 0 || scale <= 0.01) return;
  for (let i = 0; i < list.length; i++) {
    if (Math.floor((i + 1) * scale) > Math.floor(i * scale)) {
      dst.push(list[i]!);
    }
  }
}

function getTrafficScaledSim(
  sim: RenderSimulationLike | null | undefined,
  scale: number
): RenderSimulationLike | null | undefined {
  if (!sim || scale >= 0.999) return sim;
  subsampleAmbientListInto(sim.hoverTraffic, _ambientHoverScratch, scale);
  subsampleAmbientListInto(sim.groundTraffic, _ambientGroundScratch, scale);
  subsampleAmbientListInto(sim.civilians, _ambientCivScratch, scale);
  return _ambientScaledSim;
}

const origUpdateAmbientBatches = ComicRenderer.prototype._updateAmbientBatches;
ComicRenderer.prototype._updateAmbientBatches = function (
  this: ComicRenderer,
  sim: RenderSimulationLike | null | undefined,
  camera: CameraLike
): void {
  const scale = getEffectiveTrafficScale(this.perfRelief);
  return origUpdateAmbientBatches.call(this, getTrafficScaledSim(sim, scale), camera, sim);
};

/**
 * Lightweight preview renderer for tools/mesh-preview.html.
 * Renders a single unit, building, crystal, or prop on an orbital turntable
 * using the full MRT + Sobel ink + cel-shading + bloom pipeline.
 */
export function createPreviewRenderer(
  canvas: HTMLCanvasElement,
  modelLibrary: ModelLibraryLike | null = null
): PreviewRenderer {
  const renderer = new ComicRenderer(canvas, modelLibrary);
  renderer.ignoreFog = true;

  // Build a small concrete/dirt preview plinth (16x16 tiles centered at (80, 80))
  const size = 16;
  const tiles = new Array<string>(size * size).fill('concrete');
  const heights = new Float32Array(size * size);
  renderer.initMap({ size, tiles, heights });

  const view = Mat4.create();
  const proj = Mat4.create();
  const viewProj = Mat4.create();
  const invViewProj = Mat4.create();
  const eye = new Float32Array(3);
  const target = new Float32Array([16, 1.2, 16]);
  const up = new Float32Array([0, 1, 0]);

  const previewCam: RenderCameraLike = {
    targetX: 16,
    targetZ: 16,
    eye,
    view,
    proj,
    viewProj,
    invViewProj,
    setAspect(w: number, h: number): void {
      Mat4.perspective(proj, (34 * Math.PI) / 180, Math.max(0.1, w / Math.max(1, h)), 0.5, 160);
    },
  };

  return {
    gl: renderer.gl,
    renderer,
    resize(w: number, h: number): void {
      renderer.resize(w, h);
    },
    renderModel(key: string, faction = 'ironbloom', time = 0, options: PreviewRenderOptions = {}): void {
      const dist = options.distance ?? (key === 'megaTower' ? 20.0 : 13.5);
      const pitch = options.pitch ?? 0.48;
      const yaw = options.yaw ?? time * 0.55;

      const isBuilding = Boolean(
        (BUILDINGS as Record<string, unknown>)[key] ||
        modelLibrary?.buildingsByFaction?.[faction]?.[key] ||
        modelLibrary?.buildings?.[key]
      );
      const isUnit = Boolean(
        (UNITS as Record<string, unknown>)[key] ||
        modelLibrary?.unitsByFaction?.[faction]?.[key] ||
        modelLibrary?.units?.[key]
      );
      const isProp = Boolean(modelLibrary?.props?.[key]);
      const isFlying = Boolean((UNITS as Record<string, { flying?: boolean } | undefined>)[key]?.flying);

      target[1] = key === 'megaTower' ? 3.2 : isFlying ? 2.0 : 1.2;

      eye[0] = target[0] + Math.sin(yaw) * Math.cos(pitch) * dist;
      eye[1] = target[1] + Math.sin(pitch) * dist;
      eye[2] = target[2] + Math.cos(yaw) * Math.cos(pitch) * dist;
      Mat4.lookAt(view, eye, target, up);
      previewCam.setAspect(renderer.width, renderer.height);
      Mat4.multiply(viewProj, proj, view);
      Mat4.invert(invViewProj, viewProj);

      const sim: RenderSimulationLike = {
        buildings: isBuilding
          ? [
              {
                id: 1,
                type: key,
                faction,
                x: 16,
                z: 16,
                y: 0,
                yaw: 0,
                built: true,
                buildProgress: 1,
                active: true,
                charge: 0.5,
                poweredOff: Boolean(options.poweredOff),
              },
            ]
          : [],
        units: isUnit
          ? [
              {
                id: 1,
                type: key,
                faction,
                x: 16,
                z: 16,
                y: 0,
                yaw: 0,
                state: options.state || 'idle',
                cargo: 20,
                cargoCapacity: 35,
                walkPhase: time * 5.0,
                moving: Boolean(options.moving),
                flying: isFlying,
                hoverHeight: isFlying ? 1.6 : 0,
              },
            ]
          : [],
        crystals:
          key === 'viridian' || key === 'voltaic' ? [{ x: 16, z: 16, y: 0, amount: 95, type: key, scale: 1.25 }] : [],
        seeps: key === 'seep' ? [{ x: 16, z: 16, y: 0 }] : [],
        previewProp: isProp ? { type: key, x: 16, z: 16, y: 0, yaw: 0, scale: 1.0 } : null,
      };

      renderer.render(sim, previewCam, null, time, 1);
    },
    dispose(): void {
      renderer.dispose();
    },
  };
}
