/**
 * Wave2Renderer — Wave 2 Visual Graphics & Shader Overhaul for MALFUTURE.
 *
 * Implements Moebius / Ligne-Claire WebGL2 rendering alongside ComicRenderer & ExpansionRenderer:
 *  1. Animated Moebius water shader & wave-foam rendering (BIOME.WATER & BIOME.FORD)
 *     with live ripple wakes underneath shallow-ford ground units and hovering skimmers.
 *  2. Persistent terrain tire/tread tracks & dust puffs behind moving heavy ground vehicles.
 *  3. Secondary motion helper getUnitSecondaryMotion(unit, timeSec) (barrel recoil kick,
 *     chassis acceleration/brake pitch, antenna whip/bob) + low-HP damage smoke & sparks.
 *  4. Veterancy gold/chrome chevron trim color & scale overrides on promoted units (vetRank >= 1).
 *  5. Visual FX overlays & 3D instances for Wave 2 features:
 *     - Stealth Bio-Park translucent mist canopy & concealed unit silhouette fade
 *     - Geothermal vent steam/plasma geysers & Geo-Tap turbine spin
 *     - Cryo-Coolant slick cyan shimmer & flash-boil steam clouds
 *     - Street Transformer sparks & Aegis Dome translucent hexagonal energy domes
 *     - Sleeper Ambush reveal ring pulse, Wonder 3-stage monument glow & beacon,
 *       Tow-Rig magnetic tether beam, Leviathan command halo, Logistics Drones,
 *       directional sunbeam shafts & neon catenary cables.
 */

import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, lerp, Mat4 } from './math.js';
import { PALETTE, getPalette, getTeamColor, hexToRgb } from '../assets/palette.js';
import { getRememberedCryoLeak, getRememberedGeoVent, getRememberedTransformer } from '../game/fogMemory.js';
import { isEnemySleeperHiddenToViewer, isEnemyUnitConcealedToViewer } from '../game/visibilityHelpers.js';
import { MeshBuilder } from './meshBuilder.js';
import { BIOME as MAP_BIOME } from '../game/mapGen.js';
import { isDeadPropColorStyle } from './render/programsAndBuffers.js';
import { SearchlightController, type SearchlightBeam } from './render/searchlights.js';
import {
  VERTEX_STRIDE_FLOATS,
  acquireProgram,
  releaseProgram,
  setStaticSampler,
  uploadMesh,
  destroyMesh,
  createDynamicBuffer,
  type GpuMesh,
  type DynamicBufferState,
  type CpuMeshInput,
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
import {
  SHADOW_DEPTH_VS,
  SHADOW_DEPTH_FS,
  SHADOW_MATRIX_INSTANCED_VS,
  MESH_CEL_VS,
  MESH_CEL_FS,
  MESH_CEL_INSTANCED_VS,
  MESH_CEL_INSTANCED_FS,
  WAVE2_WATER_VS,
  WAVE2_WATER_FS,
  WAVE2_HEX_DOME_VS,
  WAVE2_HEX_DOME_FS,
  WAVE2_FX_VS,
  WAVE2_FX_FS,
} from './shaders.js';

export type Wave2RgbColor = readonly [number, number, number] | number[] | Float32Array;

export interface UnitMotionState {
  lastX: number;
  lastZ: number;
  lastTick: number | null;
  accumDt: number;
  trackX: number;
  trackZ: number;
  vx: number;
  vz: number;
  prevVx?: number;
  prevVz?: number;
  speed: number;
  yaw: number;
  angularVel: number;
  smoothedAccel: number;
  accel?: number;
  pitch: number;
}

export interface UnitSecondaryMotion {
  barrelRecoil: number;
  barrelOffsetZ: number;
  barrelPitch: number;
  chassisPitch: number;
  chassisRoll: number;
  chassisBob: number;
  antennaWhipX: number;
  antennaWhipZ: number;
  antennaBob: number;
}

export interface UnitVeterancyStyle {
  vetRank: number;
  tier: 'standard' | 'veteran' | 'elite';
  scaleMult: number;
  trimColor: Wave2RgbColor | null;
  chevronColor: Wave2RgbColor | null;
  emissiveBoost: number;
  tint: [number, number, number];
}

export interface Wave2CameraLike {
  viewProj?: Float32Array;
  view?: Float32Array;
  eye?: Float32Array;
  targetX?: number;
  targetZ?: number;
  height?: number;
}

export interface Wave2TeamColors {
  primary: Wave2RgbColor;
  secondary: Wave2RgbColor;
  accent: Wave2RgbColor;
}

export interface Wave2RendererHost {
  programs?: Record<string, WebGLProgram | undefined>;
  modelLibrary?: unknown;
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number } | null;
  camera?: Wave2CameraLike | null;
  width?: number;
  height?: number;
  fogTex?: WebGLTexture | null;
  mapWorldSize?: number;
  hdrActive?: boolean;
  hdrColorSpace?: string;
  hdrPeak?: number;
  ignoreFog?: boolean;
  inkColor?: Wave2RgbColor | null;
  _lightViewProj?: Float32Array;
  _ambientCullBounds?: { minX: number; maxX: number; minZ: number; maxZ: number } | null;
  _shadowCullBounds?: { minX: number; maxX: number; minZ: number; maxZ: number } | null;
  _frameRenderSeq?: number;
  _envUniforms?: { snow?: number; night?: number; ionStorm?: number; disasterReentry?: number } | null;
  sunDir?: ArrayLike<number> | Float32Array | number[] | null;
  _stats?: { drawCalls: number; triangles: number; fxVertices: number };
  staticProps?: Array<Record<string, any>>;
  gbuffer?: { rt1?: WebGLTexture | null } | null;
  sampleTerrainHeight?: (wx: number, wz: number) => number;
  _isFriendlyTeam?: (sim: any, teamId: number) => boolean;
  _getEntityTeamColors?: (sim: any, entity: { team?: number }) => Wave2TeamColors;
  _computeNormalMat3?: (m: Float32Array) => Float32Array;
  _computeAmbientCullBounds?: (camera: any) => { minX: number; maxX: number; minZ: number; maxZ: number };
  _bindCommonLightingUniforms?: (program: any, camera: any, time: number) => void;
  _syncCommonLightingUbo?: (camera: any, time: number) => boolean;
  perfRelief?: { level?: number; particleScale?: number; allowExtraShadows?: boolean } | null;
  /** Searchlight state stepped by the host renderer before it gathers point lights. */
  _searchlights?: unknown;
}

export interface Wave2Helpers extends Wave2RendererHost {
  renderer?: Wave2RendererHost | null;
  deferPrograms?: boolean;
  deferShaders?: boolean;
  models?: unknown;
  sampleHeight?: (wx: number, wz: number) => number;
  isVisible?: (sim: any, wx: number, wz: number) => boolean;
  isExplored?: (sim: any, wx: number, wz: number) => boolean;
  getTeamColors?: (sim: any, teamId: number) => Wave2TeamColors;
  getCamera?: () => Wave2CameraLike | null;
}

export interface Wave2PassContext {
  pass?: string;
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number } | null;
  camera?: Wave2CameraLike | null;
  viewProj?: Float32Array | null;
  lightViewProj?: Float32Array | null;
  view?: Float32Array | null;
  time?: number;
  width?: number;
  height?: number;
}

export interface Wave2ProgramSpec {
  key: string;
  vs: string;
  fs: string;
}

export interface NormalizedWave2Part extends Omit<Partial<GpuMesh>, 'vertices'> {
  vertices: Float32Array | ArrayLike<number> | null;
  role: string;
  pivot: readonly [number, number, number] | number[];
  parent: string | null;
  vao?: WebGLVertexArrayObject | null;
  indexCount?: number;
}

export interface NormalizedWave2Model {
  id?: string;
  parts: NormalizedWave2Part[];
  [key: string]: any;
}

export interface Wave2DrawItem {
  model: NormalizedWave2Model;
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
  factionColors: Wave2TeamColors;
  emissiveBoost: number;
  hitFlash: number;
  buildProgress: number;
  vetRank: number;
  stealthFade: number;
  castShadow: boolean;
  inCamera: boolean;
  inShadow: boolean;
  entity: any;
  objectId: number;
}

export interface Wave2Particle {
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
  gravity?: number;
  drag?: number;
  col: Wave2RgbColor;
  emissive: number;
  alpha: number;
  mode: number;
}

export interface Wave2TrackMark {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  hw: number;
  col: Wave2RgbColor;
  life: number;
  maxLife: number;
}

export interface Wave2Catenary {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  sag: number;
  color: Wave2RgbColor;
  seed: number;
}

export {
  SEARCHLIGHT_SWEEP_SPECS,
  selectSearchlightSweepProps,
  type SearchlightSweepSpec,
  type SearchlightPropCandidate,
} from './render/searchlights.js';

function fract(v: number): number {
  return v - Math.floor(v);
}

const BIOME_ID = {
  DIRT: MAP_BIOME?.DIRT ?? 0,
  CONCRETE: MAP_BIOME?.CONCRETE ?? 1,
  ASPHALT: MAP_BIOME?.ASPHALT ?? 2,
  MARSH: MAP_BIOME?.MARSH ?? 3,
  SEEP: MAP_BIOME?.SEEP ?? 4,
  CLIFF: MAP_BIOME?.CLIFF ?? 5,
  WATER: MAP_BIOME?.WATER ?? 6,
  FORD: MAP_BIOME?.FORD ?? 7,
  RAMP: MAP_BIOME?.RAMP ?? 8,
};

const MAX_WAVE2_PARTICLES = 520;
const MAX_TRACK_MARKS = 900;
const MAX_WATER_WAKES = 24;

const HEAVY_TRACKED_TYPES = new Set([
  'tank',
  'siege',
  'railgun',
  'harvester',
  'mcv',
  'towrig',
  'leviathan',
  'artillery',
]);

const LIGHT_WHEELED_TYPES = new Set(['scout', 'jeep', 'buggy']);

const VET_GOLD_TRIM: Wave2RgbColor = [0.98, 0.8, 0.28];
const VET_GOLD_CHEVRON: Wave2RgbColor = [1.0, 0.86, 0.3];
const VET_CHROME_TRIM: Wave2RgbColor = [0.9, 0.96, 1.0];
const VET_CHROME_CHEVRON: Wave2RgbColor = [0.88, 0.97, 1.0];

function hash01(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function encodeWave2ObjectId(index: number): number {
  const slot = 1 + ((index + 210) % 254);
  return slot / 255.0;
}

function isMatrix16(v: unknown): v is Float32Array | number[] {
  return Boolean(v && typeof (v as ArrayLike<number>).length === 'number' && (v as ArrayLike<number>).length >= 16);
}

function createHemisphereMeshData(latSegs = 10, lonSegs = 22): CpuMeshInput {
  const verts: number[] = [];
  const indices: number[] = [];

  for (let lat = 0; lat <= latSegs; lat++) {
    const theta = (lat / latSegs) * (Math.PI * 0.5);
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    for (let lon = 0; lon <= lonSegs; lon++) {
      const phi = (lon / lonSegs) * Math.PI * 2;
      const nx = Math.cos(phi) * sinT;
      const ny = cosT;
      const nz = Math.sin(phi) * sinT;
      verts.push(nx, ny, nz, nx, ny, nz, lon / lonSegs, lat / latSegs, 0.24, 0.9, 1.0, 1.0, 0.2, 0.0);
    }
  }

  const stride = lonSegs + 1;
  for (let lat = 0; lat < latSegs; lat++) {
    for (let lon = 0; lon < lonSegs; lon++) {
      const a = lat * stride + lon;
      const b = a + stride;
      const c = a + 1;
      const d = b + 1;
      // Outward CCW winding so BACK face culling keeps exterior shell faces intact
      indices.push(a, c, b, c, d, b);
    }
  }

  return {
    vertices: new Float32Array(verts),
    indices: new Uint32Array(indices),
  };
}

function buildFallbackFeatureMeshes() {
  const gunmetal = { color: PALETTE.metal.gunmetal, specHatch: 0.65, emissive: 0.0, factionMask: 0.0 };
  const steel = { color: PALETTE.metal.deepSteel, specHatch: 0.78, emissive: 0.0, factionMask: 0.0 };
  const chalk = { color: PALETTE.metal.chalk, specHatch: 0.25, emissive: 0.0, factionMask: 0.0 };
  const cyanGlow = { color: PALETTE.vitrix.voltaicMid, specHatch: 0.8, emissive: 1.4, factionMask: 0.0 };
  const goldGlow = { color: hexToRgb('#ffdf66'), specHatch: 0.8, emissive: 1.45, factionMask: 0.0 };
  const faction1 = { color: PALETTE.factions.ironbloom.primary, specHatch: 0.62, emissive: 0.0, factionMask: 1.0 };

  const droneBody = new MeshBuilder();
  droneBody.addBeveledBox(0, 0.14, 0, 0.42, 0.18, 0.64, 0.04, chalk);
  droneBody.addBox(0, 0.18, -0.08, 0.56, 0.08, 0.22, faction1);
  droneBody.addBox(0, 0.14, 0.34, 0.2, 0.08, 0.08, cyanGlow);

  const rotor = new MeshBuilder();
  rotor.addBox(0, 0.02, 0, 0.84, 0.03, 0.1, gunmetal);
  rotor.addBox(0, 0.02, 0, 0.1, 0.03, 0.84, steel);

  const crown = new MeshBuilder();
  crown.addPrism(0, 0, 0, 8, 1.35, 1.35, 0.18, goldGlow);
  crown.addPrism(0, 0.22, 0, 6, 0.82, 0.82, 0.16, cyanGlow);

  const ventCollar = new MeshBuilder();
  ventCollar.addPrism(0, 0.16, 0, 7, 1.15, 0.72, 0.32, steel);

  const xformer = new MeshBuilder();
  xformer.addBeveledBox(0, 0.55, 0, 0.85, 1.1, 0.75, 0.05, gunmetal);
  xformer.addPrism(-0.22, 1.25, 0, 6, 0.14, 0.12, 0.36, cyanGlow);
  xformer.addPrism(0.22, 1.25, 0, 6, 0.14, 0.12, 0.36, cyanGlow);

  const cryoTank = new MeshBuilder();
  cryoTank.addBeveledBox(0, 0.1, 0, 1.52, 0.2, 1.66, 0.04, steel);
  cryoTank.addBeveledBox(0, 0.28, -0.58, 1.24, 0.24, 0.22, 0.03, gunmetal);
  cryoTank.addBeveledBox(0, 0.28, 0.58, 1.24, 0.24, 0.22, 0.03, gunmetal);
  cryoTank.addCylinder(0, 0.7, 0, 0.56, 0.56, 1.84, 10, { ...chalk, axis: 'z' });
  cryoTank.addCylinder(0, 0.7, 0.84, 0.28, 0.56, 0.22, 10, { ...goldGlow, axis: 'z' });
  cryoTank.addBox(0, 1.22, 0, 0.26, 0.18, 0.76, cyanGlow);
  cryoTank.addCylinder(0.66, 0.36, 0.42, 0.14, 0.2, 0.58, 8, { ...steel, rot: [0.65, 0.35, -0.85] });

  return {
    logistics_drone: {
      id: 'logistics_drone',
      parts: [
        { role: 'body', mesh: droneBody.build(), pivot: [0, 0, 0], parent: null },
        { role: 'rotor', mesh: rotor.build(), pivot: [0, 0.26, 0], parent: null },
      ],
    },
    wonder_crown: {
      id: 'wonder_crown',
      parts: [{ role: 'ring', mesh: crown.build(), pivot: [0, 0, 0], parent: null }],
    },
    geovent_plume: {
      id: 'geovent_plume',
      parts: [{ role: 'body', mesh: ventCollar.build(), pivot: [0, 0, 0], parent: null }],
    },
    street_transformer: {
      id: 'street_transformer',
      parts: [{ role: 'body', mesh: xformer.build(), pivot: [0, 0, 0], parent: null }],
    },
    cryo_leak_tank: {
      id: 'cryo_leak_tank',
      parts: [{ role: 'body', mesh: cryoTank.build(), pivot: [0, 0, 0], parent: null }],
    },
  };
}

/**
 * Compute secondary motion transforms for any combat/support unit:
 * barrel recoil kick, chassis acceleration/brake pitch & roll, and antenna whip/bob.
 *
 * @param {object} unit
 * @param {number} timeSec
 * @param {object|null} motionState Optional tracked motion state from Wave2Renderer.
 * @returns {{
 *   barrelRecoil: number,
 *   barrelOffsetZ: number,
 *   barrelPitch: number,
 *   chassisPitch: number,
 *   chassisRoll: number,
 *   chassisBob: number,
 *   antennaWhipX: number,
 *   antennaWhipZ: number,
 *   antennaBob: number,
 * }}
 */
const ZERO_SECONDARY_MOTION: UnitSecondaryMotion = Object.freeze({
  barrelRecoil: 0,
  barrelOffsetZ: 0,
  barrelPitch: 0,
  chassisPitch: 0,
  chassisRoll: 0,
  chassisBob: 0,
  antennaWhipX: 0,
  antennaWhipZ: 0,
  antennaBob: 0,
});

const _motionUpdateScratch: UnitSecondaryMotion = {
  barrelRecoil: 0,
  barrelOffsetZ: 0,
  barrelPitch: 0,
  chassisPitch: 0,
  chassisRoll: 0,
  chassisBob: 0,
  antennaWhipX: 0,
  antennaWhipZ: 0,
  antennaBob: 0,
};

export function getUnitSecondaryMotion(
  unit: any,
  timeSec = 0,
  motionState: UnitMotionState | null = null,
  out: UnitSecondaryMotion | null = null
): UnitSecondaryMotion {
  if (!unit) {
    if (out) {
      out.barrelRecoil = 0;
      out.barrelOffsetZ = 0;
      out.barrelPitch = 0;
      out.chassisPitch = 0;
      out.chassisRoll = 0;
      out.chassisBob = 0;
      out.antennaWhipX = 0;
      out.antennaWhipZ = 0;
      out.antennaBob = 0;
      return out;
    }
    return ZERO_SECONDARY_MOTION;
  }

  const t = Number.isFinite(timeSec) ? timeSec : 0;
  const phase = ((Number(unit.id) || 0) * 1.37) % (Math.PI * 2);

  // Barrel recoil kick
  let rawRecoil = Number(unit.recoil) || 0;
  if (rawRecoil <= 0 && Number.isFinite(unit.fireFlash) && unit.fireFlash > 0) {
    rawRecoil = unit.fireFlash;
  }
  if (rawRecoil <= 0 && Number.isFinite(unit.lastFireTime) && t >= unit.lastFireTime) {
    const dtFire = t - unit.lastFireTime;
    if (dtFire < 0.28) {
      rawRecoil = Math.exp(-dtFire * 13.0);
    }
  }
  const barrelRecoil = clamp(Math.abs(rawRecoil), 0, 1.5);
  const barrelOffsetZ = -0.44 * barrelRecoil;
  const barrelPitch = 0.085 * barrelRecoil;

  // Chassis acceleration/brake pitch + turn roll
  const yaw = Number(unit.yaw) || 0;
  const vx = motionState ? motionState.vx : Number(unit.vx) || 0;
  const vz = motionState ? motionState.vz : Number(unit.vz) || 0;
  const speed = motionState ? motionState.speed : Math.hypot(vx, vz);
  const moving = motionState ? speed > 0.15 : Boolean(unit.moving || speed > 0.15);
  const speedNorm = clamp(speed / 6.0, 0, 1.5);

  let accel = motionState ? motionState.smoothedAccel : 0;
  if (!motionState && Number.isFinite(unit.accel)) {
    accel = Number(unit.accel);
  } else if (!motionState && Number.isFinite(unit.prevVx) && Number.isFinite(unit.prevVz)) {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const dvx = vx - unit.prevVx;
    const dvz = vz - unit.prevVz;
    accel = (dvx * fx + dvz * fz) * 12.0;
  }

  // Positive accel pitches nose slightly up (-rx), braking pitches nose forward (+rx)
  const recoilRock = barrelRecoil * 0.045;
  const rawPitch = clamp(-accel * 0.018 + recoilRock, -0.14, 0.14);
  const chassisPitch = motionState ? lerp(motionState.pitch || 0, rawPitch, 0.35) : rawPitch;

  const angVel = motionState ? motionState.angularVel : Number(unit.angularVel) || 0;
  const rawRoll = Number.isFinite(unit.roll) ? Number(unit.roll) : clamp(angVel * 0.09, -0.16, 0.16);
  const chassisRoll = rawRoll + (Number(unit.windRoll) || 0);

  const walkFreq = unit.type === 'droid' || unit.type === 'purge' ? 11.0 : 8.5;
  const chassisBob = moving ? Math.abs(Math.sin(t * walkFreq + phase)) * 0.045 * clamp(speedNorm, 0.25, 1.0) : 0;

  // Antenna whip & bob
  const whipImpulse = clamp(-accel * 0.025, -0.22, 0.22);
  const antennaWhipX = -speedNorm * 0.16 + whipImpulse + Math.sin(t * 8.2 + phase) * (0.035 + speedNorm * 0.11);
  const antennaWhipZ = Math.cos(t * 6.4 + phase) * (0.03 + speedNorm * 0.06) - clamp(angVel * 0.1, -0.22, 0.22);
  const antennaBob = Math.sin(t * 10.4 + phase) * (0.012 + speedNorm * 0.026);

  if (out) {
    out.barrelRecoil = barrelRecoil;
    out.barrelOffsetZ = barrelOffsetZ;
    out.barrelPitch = barrelPitch;
    out.chassisPitch = chassisPitch;
    out.chassisRoll = chassisRoll;
    out.chassisBob = chassisBob;
    out.antennaWhipX = antennaWhipX;
    out.antennaWhipZ = antennaWhipZ;
    out.antennaBob = antennaBob;
    return out;
  }

  return {
    barrelRecoil,
    barrelOffsetZ,
    barrelPitch,
    chassisPitch,
    chassisRoll,
    chassisBob,
    antennaWhipX,
    antennaWhipZ,
    antennaBob,
  };
}

const VET_STYLE_STANDARD: UnitVeterancyStyle = Object.freeze({
  vetRank: 0,
  tier: 'standard',
  scaleMult: 1.0,
  trimColor: null,
  chevronColor: null,
  emissiveBoost: 1.0,
  tint: [1, 1, 1] as [number, number, number],
});

const VET_STYLE_VETERAN: UnitVeterancyStyle = Object.freeze({
  vetRank: 1,
  tier: 'veteran',
  scaleMult: 1.06,
  trimColor: VET_GOLD_TRIM,
  chevronColor: VET_GOLD_CHEVRON,
  emissiveBoost: 1.18,
  tint: [1.05, 1.02, 0.92] as [number, number, number],
});

const VET_ELITE_CACHE = new Map<number, UnitVeterancyStyle>();
const WAVE2_INF_BOUNDS = Object.freeze({ minX: -1e9, maxX: 1e9, minZ: -1e9, maxZ: 1e9 });
const CATENARY_USED_PAIRS = new Set<string>();
const VET_STYLE_ELITE_2: UnitVeterancyStyle = Object.freeze({
  vetRank: 2,
  tier: 'elite',
  scaleMult: 1.12,
  trimColor: VET_CHROME_TRIM,
  chevronColor: VET_CHROME_CHEVRON,
  emissiveBoost: 1.35,
  tint: [1.04, 1.08, 1.14] as [number, number, number],
});

/**
 * Veterancy visual style override for promoted units (vetRank >= 1).
 * Rank 1 -> Gold trim & 1.06x scale.
 * Rank 2+ -> Chrome trim & 1.12x scale.
 */
export function getUnitVeterancyStyle(unit: any): UnitVeterancyStyle {
  const rank = Math.max(0, Math.floor(Number(unit?.vetRank ?? unit?.veterancy ?? 0) || 0));
  if (rank >= 2) {
    if (rank === 2) return VET_STYLE_ELITE_2;
    let cached = VET_ELITE_CACHE.get(rank);
    if (!cached) {
      cached = Object.freeze({
        vetRank: rank,
        tier: 'elite' as const,
        scaleMult: 1.12,
        trimColor: VET_CHROME_TRIM,
        chevronColor: VET_CHROME_CHEVRON,
        emissiveBoost: 1.35,
        tint: [1.04, 1.08, 1.14] as [number, number, number],
      });
      VET_ELITE_CACHE.set(rank, cached);
    }
    return cached;
  }
  if (rank >= 1) {
    return VET_STYLE_VETERAN;
  }
  return VET_STYLE_STANDARD;
}

/**
 * Returns 0..1 silhouette fade for concealed units (Stealth Bio-Parks, Cryo steam clouds, or stealthed pods).
 */
export function getUnitStealthFade(unit: any, sim: any = null): number {
  if (!unit) return 0;
  if ((unit.firingRevealTimer || 0) > 0 || (unit.exposedTimer || 0) > 0) return 0;
  if (unit.inStealthPark || unit.inSteamCloud || unit.stealthed || unit.cloaked || unit.concealed) return 0.72;
  const parks = sim?.map?.stealthParks || sim?.hazards?.stealthParks || sim?.stealthParks;
  if (Array.isArray(parks) && parks.length > 0 && !unit.flying) {
    const ux = unit.x ?? 0;
    const uz = unit.z ?? 0;
    for (let i = 0; i < parks.length; i++) {
      const pk = parks[i];
      if (!pk) continue;
      const px = pk.x ?? ((pk.tx ?? 0) + 0.5) * TILE_SIZE;
      const pz = pk.z ?? ((pk.tz ?? 0) + 0.5) * TILE_SIZE;
      const r = pk.radius ?? 6.0;
      if ((ux - px) * (ux - px) + (uz - pz) * (uz - pz) <= r * r) {
        return 0.72;
      }
    }
  }
  const cryoLeaks = sim?.hazards?.cryoLeaks || sim?.map?.cryoLeaks || sim?.cryoLeaks;
  if (Array.isArray(cryoLeaks) && cryoLeaks.length > 0 && !unit.flying) {
    const ux = unit.x ?? 0;
    const uz = unit.z ?? 0;
    for (let i = 0; i < cryoLeaks.length; i++) {
      const cl = cryoLeaks[i];
      if (!cl || cl.sealed || !((cl.steamTimer || cl.flashBoilTimer || 0) > 0)) continue;
      const cx = cl.x ?? ((cl.tx ?? 0) + 0.5) * TILE_SIZE;
      const cz = cl.z ?? ((cl.tz ?? 0) + 0.5) * TILE_SIZE;
      const r = cl.steamRadius ?? cl.radius ?? 5.5;
      if ((ux - cx) * (ux - cx) + (uz - cz) * (uz - cz) <= r * r) {
        return 0.72;
      }
    }
  }
  return 0;
}

export class Wave2Renderer {
  gl: WebGL2RenderingContext | null;
  helpers: Wave2Helpers | null;
  renderer: Wave2RendererHost | null;
  models: Record<string, any>;
  _fallbackModels: Record<string, any>;
  _ownedMeshes: GpuMesh[];
  _modelOwnedMeshes: GpuMesh[];
  _ownedPrograms: WebGLProgram[];
  programs: Record<string, WebGLProgram>;
  initialized: boolean;
  _modelMat: Float32Array;
  _localPartMat: Float32Array;
  _worldPartMat: Float32Array;
  _tmpMatA: Float32Array;
  _tmpMatB: Float32Array;
  _tmpMatC: Float32Array;
  _identityMat: Float32Array;
  _normalMat: Float32Array;
  _fallbackCamera: { viewProj: Float32Array; view: Float32Array; eye: Float32Array };
  _boundCamScratch?: Partial<Wave2CameraLike>;
  fxBatch: DynamicBufferState | null;
  _fxVerts: Float32Array;
  _fxIndices: Uint32Array;
  _fxVertCount: number;
  _fxIndexCount: number;
  _waterMesh: GpuMesh | null;
  _waterTileCount: number;
  _waterMapSize: number;
  _waterRowIndexOffset: Uint32Array | null;
  _waterRowIndexCount: Uint32Array | null;
  _lastMapRef: unknown;
  _lastMapSeed: unknown;
  _wakePoints: Float32Array;
  _wakeCount: number;
  _domeMesh: GpuMesh | null;
  _catenaries: Wave2Catenary[];
  _lastCatenaryMapRef: unknown;
  _tracks: Wave2TrackMark[];
  _trackCursor: number;
  _particles: Wave2Particle[];
  _particleFree: Wave2Particle[];
  _particleCursor: number;
  _unitMotion: Map<string | number, UnitMotionState>;
  _seenUnitIds: Set<string | number>;
  _unitByIdScratch: Map<string | number, any>;
  _drawItemsPool: Wave2DrawItem[];
  _drawItemsActive: Wave2DrawItem[];
  _collectedSeq: number;
  _collectedSim: unknown;
  _partBatches: Map<
    NormalizedWave2Part & { indexCount: number },
    SharedPartBatch<NormalizedWave2Part & { indexCount: number }>
  >;
  _activeShadowBatches: SharedPartBatch<NormalizedWave2Part & { indexCount: number }>[];
  _activeGbufBatches: SharedPartBatch<NormalizedWave2Part & { indexCount: number }>[];
  _fallbackShadowParts: { part: NormalizedWave2Part; worldMat: Float32Array }[];
  _fallbackGbufParts: { item: Wave2DrawItem; part: NormalizedWave2Part; worldMat: Float32Array }[];
  _worldPartMatsScratch: Float32Array[];
  _domePool: Array<{
    wx: number;
    wy: number;
    wz: number;
    radius: number;
    ratio: number;
    hitPulse: number;
    color: Wave2RgbColor;
  }>;
  _domeActive: Array<{
    wx: number;
    wy: number;
    wz: number;
    radius: number;
    ratio: number;
    hitPulse: number;
    color: Wave2RgbColor;
  }>;
  _fxPropsRef: unknown;
  _fxPropsLen: number;
  _searchlights: SearchlightController | null;
  _searchlightLastTime: number | null;
  _mistProps: any[];
  _lastCamera: Wave2CameraLike | null;
  _lastUiState: unknown;
  _lastTime: number | null;
  _emitAccum: number;
  _sparkAccum: number;
  _rngState: number;

  /**
   * @param {WebGL2RenderingContext|null} gl
   * @param {object|null} helpers Host ComicRenderer or `{ renderer, sampleHeight, isVisible, isExplored, getTeamColors, camera, uiState }`.
   */
  constructor(gl: WebGL2RenderingContext | null, helpers: Wave2Helpers | null = null) {
    this.gl = gl || null;
    this.helpers = helpers || null;
    this.renderer = helpers?.renderer || (helpers?.programs || helpers?.sampleTerrainHeight ? helpers : null);

    this.models = {};
    this._fallbackModels = buildFallbackFeatureMeshes();
    this._ownedMeshes = [];
    this._modelOwnedMeshes = [];
    this._ownedPrograms = [];
    this.programs = {};
    this.initialized = false;

    this._modelMat = Mat4.create();
    this._localPartMat = Mat4.create();
    this._worldPartMat = Mat4.create();
    this._tmpMatA = Mat4.create();
    this._tmpMatB = Mat4.create();
    this._tmpMatC = Mat4.create();
    this._identityMat = Mat4.create();
    this._normalMat = new Float32Array(9);
    this._fallbackCamera = {
      viewProj: this._identityMat,
      view: this._identityMat,
      eye: new Float32Array([WORLD_SIZE * 0.5, 44, WORLD_SIZE * 0.5 + 30]),
    };

    this.fxBatch = null;
    this._fxVerts = new Float32Array(16384 * VERTEX_STRIDE_FLOATS);
    this._fxIndices = new Uint32Array(49152);
    this._fxVertCount = 0;
    this._fxIndexCount = 0;

    // Water & ford surface mesh cache
    this._waterMesh = null;
    this._waterTileCount = 0;
    this._waterMapSize = 0;
    this._waterRowIndexOffset = null;
    this._waterRowIndexCount = null;
    this._waterMapSize = 0;
    this._waterRowIndexOffset = null;
    this._waterRowIndexCount = null;
    this._lastMapRef = null;
    this._lastMapSeed = null;
    this._wakePoints = new Float32Array(MAX_WATER_WAKES * 4);
    this._wakeCount = 0;

    // Aegis dome hemisphere mesh
    this._domeMesh = null;
    this._domePool = [];
    this._domeActive = [];

    // Catenary urban cable cache
    this._catenaries = [];
    this._lastCatenaryMapRef = null;

    // Persistent tire/tread tracks ring buffer
    this._tracks = [];
    this._trackCursor = 0;

    // Pooled Wave 2 particles (damage smoke/sparks, dust, steam, cryo boil, transformer sparks)
    this._particles = [];
    this._particleFree = [];
    this._particleCursor = 0;

    // Per-unit motion state for secondary motion & track stamping
    this._unitMotion = new Map();
    this._seenUnitIds = new Set();
    this._unitByIdScratch = new Map();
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
    this._fxPropsRef = null;
    this._fxPropsLen = -1;
    this._searchlights = null;
    this._searchlightLastTime = null;
    this._mistProps = [];

    // Cached camera context across passes
    this._lastCamera = null;
    this._lastUiState = null;
    this._lastTime = null;
    this._emitAccum = 0;
    this._sparkAccum = 0;
    this._rngState = 0x51a9c3d7;

    if (this.gl && !helpers?.deferPrograms && !helpers?.deferShaders) {
      this.init();
    }
  }

  getProgramSpecs(): Wave2ProgramSpec[] {
    return [
      { key: 'shadowDepth', vs: SHADOW_DEPTH_VS, fs: SHADOW_DEPTH_FS },
      { key: 'shadowMatrixInstanced', vs: SHADOW_MATRIX_INSTANCED_VS, fs: SHADOW_DEPTH_FS },
      { key: 'meshCel', vs: MESH_CEL_VS, fs: MESH_CEL_FS },
      { key: 'meshCelInstanced', vs: MESH_CEL_INSTANCED_VS, fs: MESH_CEL_INSTANCED_FS },
      { key: 'wave2Water', vs: WAVE2_WATER_VS, fs: WAVE2_WATER_FS },
      { key: 'wave2HexDome', vs: WAVE2_HEX_DOME_VS, fs: WAVE2_HEX_DOME_FS },
      { key: 'wave2Fx', vs: WAVE2_FX_VS, fs: WAVE2_FX_FS },
    ];
  }

  init(precompiledPrograms: Record<string, WebGLProgram | undefined> | null = null): this {
    if (this.initialized) return this;
    const gl = this.gl;

    if (this.helpers?.models || this.renderer?.modelLibrary) {
      this.setModels(this.helpers?.models || this.renderer?.modelLibrary);
    } else {
      this._uploadFallbackModels();
    }

    if (gl) {
      const rProgs = this.renderer?.programs || {};
      const ensureProgram = (key: string, vs: string, fs: string): void => {
        const pre = precompiledPrograms?.[key];
        const shared = rProgs[key];
        if (pre) {
          this.programs[key] = pre;
        } else if (shared) {
          this.programs[key] = shared;
        } else {
          const prog = acquireProgram(gl, vs, fs);
          this.programs[key] = prog;
          this._ownedPrograms.push(prog);
        }
      };

      ensureProgram('shadowDepth', SHADOW_DEPTH_VS, SHADOW_DEPTH_FS);
      ensureProgram('shadowMatrixInstanced', SHADOW_MATRIX_INSTANCED_VS, SHADOW_DEPTH_FS);
      ensureProgram('meshCel', MESH_CEL_VS, MESH_CEL_FS);
      ensureProgram('meshCelInstanced', MESH_CEL_INSTANCED_VS, MESH_CEL_INSTANCED_FS);
      ensureProgram('wave2Water', WAVE2_WATER_VS, WAVE2_WATER_FS);
      ensureProgram('wave2HexDome', WAVE2_HEX_DOME_VS, WAVE2_HEX_DOME_FS);
      ensureProgram('wave2Fx', WAVE2_FX_VS, WAVE2_FX_FS);

      this.fxBatch = createDynamicBuffer(gl, 16384, 49152);
      this._domeMesh = uploadMesh(gl, createHemisphereMeshData(10, 22));
      this._ownedMeshes.push(this._domeMesh);
    }

    this.initialized = true;
    return this;
  }

  _uploadFallbackModels(): void {
    for (const [key, item] of Object.entries(this._fallbackModels)) {
      if (!this.models[key]) {
        const norm = this._normalizeModel(item);
        if (norm) this.models[key] = norm;
      }
    }
  }

  /**
   * Register/upload Wave 2 models (features, buildingsByFaction, unitsByFaction, or flat map).
   */
  setModels(models: any): this {
    const gl = this.gl;
    if (this._modelOwnedMeshes.length > 0 && gl && !gl.isContextLost?.()) {
      for (let i = 0; i < this._modelOwnedMeshes.length; i++) {
        destroyMesh(gl, this._modelOwnedMeshes[i]);
      }
    }
    this._modelOwnedMeshes = [];
    this.models = {};
    if (models && typeof models === 'object') {
      const ingestMap = (obj: any): void => {
        if (!obj || typeof obj !== 'object') return;
        for (const [key, item] of Object.entries(obj)) {
          if (!item) continue;
          if (
            key === 'buildings' ||
            key === 'units' ||
            key === 'buildingsByFaction' ||
            key === 'unitsByFaction' ||
            key === 'crystals' ||
            key === 'props' ||
            key === 'ambient' ||
            key === 'debris' ||
            key === 'features' ||
            key === 'wave2'
          ) {
            continue;
          }
          const norm = this._normalizeModel(item);
          if (norm) this.models[key] = norm;
        }
      };

      ingestMap(models);
      ingestMap(models.features);
      ingestMap(models.wave2);
      if (models.buildingsByFaction) this.models.buildingsByFaction = models.buildingsByFaction;
      if (models.unitsByFaction) this.models.unitsByFaction = models.unitsByFaction;
    }

    this._uploadFallbackModels();
    return this;
  }

  setModelLibrary(modelLib: any): this {
    return this.setModels(modelLib);
  }

  _normalizeModel(item: any): NormalizedWave2Model | null {
    if (!item) return null;
    const gl = this.gl;

    const uploadPart = (role: string, part: any): NormalizedWave2Part | null => {
      if (!part) return null;
      const rawMesh = part.mesh || part;
      let gpu = rawMesh;
      if (gl && !rawMesh.vao && rawMesh.vertices && rawMesh.indices) {
        gpu = uploadMesh(gl, rawMesh);
        this._modelOwnedMeshes.push(gpu);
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
        .map((p: any, idx: number) => uploadPart(p.role || `part${idx}`, p))
        .filter((p: NormalizedWave2Part | null): p is NormalizedWave2Part => Boolean(p));
      return { ...item, parts };
    }
    if (item.parts && typeof item.parts === 'object') {
      const order: Record<string, number> = {
        body: 0,
        turret: 1,
        barrel: 2,
        antenna: 3,
        turbine: 4,
        rotor: 5,
        ring: 6,
        ringInner: 7,
        crystal: 8,
        holo: 9,
      };
      const entries = Object.entries(item.parts).sort((a, b) => (order[a[0]] ?? 99) - (order[b[0]] ?? 99));
      const parts = entries
        .map(([role, part]) => uploadPart(role, part))
        .filter((p: NormalizedWave2Part | null): p is NormalizedWave2Part => Boolean(p));
      return { ...item, parts };
    }
    if (item.vertices && item.indices) {
      const uploaded = uploadPart('body', item);
      return { ...item, parts: uploaded ? [uploaded] : [] };
    }
    return null;
  }

  getUnitSecondaryMotion(unit: any, timeSec = 0): UnitSecondaryMotion {
    const motion = unit?.id != null ? this._unitMotion.get(unit.id) || null : null;
    return getUnitSecondaryMotion(unit, timeSec, motion);
  }

  getUnitVeterancyStyle(unit: any): UnitVeterancyStyle {
    return getUnitVeterancyStyle(unit);
  }

  getUnitStealthFade(unit: any, sim: any = null): number {
    return getUnitStealthFade(unit, sim);
  }

  _rand(): number {
    let x = this._rngState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this._rngState = x;
    return ((x >>> 0) & 0x7fffffff) / 0x80000000;
  }

  _sampleHeight(sim: any, wx: number, wz: number): number {
    if (typeof this.helpers?.sampleHeight === 'function') {
      return this.helpers.sampleHeight(wx, wz);
    }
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

  _getBiomeAt(sim: any, wx: number, wz: number): number {
    const biomes = sim?.map?.biomes;
    if (!biomes) return BIOME_ID.DIRT;
    const size = sim.map.size || MAP_SIZE;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, size - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, size - 1);
    return biomes[tz * size + tx] ?? BIOME_ID.DIRT;
  }

  _isVisible(sim: any, wx: number, wz: number): boolean {
    if (typeof this.helpers?.isVisible === 'function') return this.helpers.isVisible(sim, wx, wz);
    if (this.renderer?.ignoreFog) return true;
    if (!sim?.fog) return true;
    if (typeof sim.fog.isWorldVisible === 'function') return sim.fog.isWorldVisible(wx, wz);
    return true;
  }

  _isExplored(sim: any, wx: number, wz: number): boolean {
    if (typeof this.helpers?.isExplored === 'function') return this.helpers.isExplored(sim, wx, wz);
    if (this.renderer?.ignoreFog) return true;
    if (!sim?.fog) return true;
    const size = sim.map?.size || MAP_SIZE;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, size - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, size - 1);
    if (typeof sim.fog.isExplored === 'function') return sim.fog.isExplored(tx, tz);
    if (typeof sim.fog.isWorldVisible === 'function') return sim.fog.isWorldVisible(wx, wz);
    return true;
  }

  _viewerTeam(sim: any): number {
    return sim?.localTeam ?? sim?.playerTeam ?? 0;
  }

  _isFriendlyTeam(sim: any, teamId: number): boolean {
    if (teamId === undefined || teamId === null || teamId < 0) return false;
    if (this.renderer && typeof this.renderer._isFriendlyTeam === 'function') {
      return this.renderer._isFriendlyTeam(sim, teamId);
    }
    const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    if (teamId === localTeam) return true;
    return Boolean(sim?.strategy?.isAllied?.(localTeam, teamId));
  }

  _getTeamColors(sim: any, teamId: number): Wave2TeamColors {
    if (typeof this.helpers?.getTeamColors === 'function') {
      return this.helpers.getTeamColors(sim, teamId);
    }
    if (teamId === undefined || teamId === null || teamId < 0) {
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

  _computeNormalMat3(m: Float32Array): Float32Array {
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

  setCamera(camera: Wave2CameraLike | null): this {
    this._lastCamera = camera || null;
    return this;
  }

  _resolvePassContext(
    viewProjOrCtx: Float32Array | Wave2PassContext | Wave2CameraLike | null | undefined,
    sim: any,
    timeSec?: number
  ): {
    viewProj: Float32Array | null;
    view: Float32Array | null;
    camera: Wave2CameraLike | null;
    ctxObj: Wave2PassContext | null;
    time: number;
  } {
    const isMat = isMatrix16(viewProjOrCtx);
    const ctxObj =
      !isMat && viewProjOrCtx && typeof viewProjOrCtx === 'object' ? (viewProjOrCtx as Wave2PassContext) : null;
    const isDirectCam = Boolean(
      ctxObj && !ctxObj.camera && ctxObj.viewProj && ctxObj.view && (ctxObj as Wave2CameraLike).eye
    );
    const camera: Wave2CameraLike | null =
      ctxObj?.camera ||
      (isDirectCam ? (ctxObj as Wave2CameraLike) : null) ||
      (typeof this.helpers?.getCamera === 'function' ? this.helpers.getCamera() : null) ||
      this.helpers?.camera ||
      this.renderer?.camera ||
      this._lastCamera ||
      null;
    if (camera) this._lastCamera = camera;

    const viewProj: Float32Array | null = isMat
      ? (viewProjOrCtx as Float32Array)
      : ctxObj?.viewProj || ctxObj?.lightViewProj || camera?.viewProj || null;
    const view: Float32Array | null = ctxObj?.view || camera?.view || null;
    const time: number = timeSec ?? ctxObj?.time ?? sim?.time ?? 0;

    return { viewProj, view, camera, ctxObj, time };
  }

  _computeCullBounds(camera: Wave2CameraLike | null): { minX: number; maxX: number; minZ: number; maxZ: number } {
    if (!camera && this.renderer?._ambientCullBounds) {
      return this.renderer._ambientCullBounds;
    }
    if (this.renderer && typeof this.renderer._computeAmbientCullBounds === 'function' && camera) {
      return this.renderer._computeAmbientCullBounds(camera);
    }
    if (this.renderer?._ambientCullBounds) {
      return this.renderer._ambientCullBounds;
    }
    const cx = camera?.targetX ?? WORLD_SIZE * 0.5;
    const cz = camera?.targetZ ?? WORLD_SIZE * 0.5;
    const span = Math.max(60.0, (camera?.height || 44.0) * 1.7);
    return { minX: cx - span, maxX: cx + span, minZ: cz - span, maxZ: cz + span };
  }

  _bindLightingUniforms(
    program: WebGLProgram,
    viewProj: Float32Array | null,
    camera: Wave2CameraLike | null,
    time: number,
    sim: any
  ): void {
    const gl = this.gl;
    if (!gl) return;
    const u = program._uniforms ?? {};

    if (!camera || !camera.eye) {
      const b = this.renderer?._ambientCullBounds;
      const cx = camera?.targetX ?? (b ? (b.minX + b.maxX) * 0.5 : WORLD_SIZE * 0.5);
      const cz = camera?.targetZ ?? (b ? (b.minZ + b.maxZ) * 0.5 : WORLD_SIZE * 0.5);
      this._fallbackCamera.viewProj = viewProj || camera?.viewProj || this._identityMat;
      this._fallbackCamera.view = camera?.view || this._identityMat;
      this._fallbackCamera.eye[0] = cx;
      this._fallbackCamera.eye[1] = camera?.height ?? 44.0;
      this._fallbackCamera.eye[2] = cz + 30.0;
    }

    const activeCam = camera && camera.eye ? camera : this._fallbackCamera;
    if (this.renderer && typeof this.renderer._bindCommonLightingUniforms === 'function') {
      const boundCam =
        viewProj && viewProj !== activeCam.viewProj
          ? Object.assign((this._boundCamScratch ??= {}), activeCam, { viewProj })
          : activeCam;
      this.renderer._bindCommonLightingUniforms(program, boundCam, time);
      if (u.uViewProj && viewProj) gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
      return;
    }

    if (u.uViewProj && (viewProj || activeCam.viewProj)) {
      gl.uniformMatrix4fv(u.uViewProj, false, (viewProj || activeCam.viewProj)!);
    }
    if (u.uView) gl.uniformMatrix4fv(u.uView, false, activeCam.view || this._identityMat);
    if (u.uCameraPos) gl.uniform3fv(u.uCameraPos, activeCam.eye || this._fallbackCamera.eye);
    if (u.uSunDir) gl.uniform3f(u.uSunDir, 0.58, 0.72, 0.38);
    if (u.uSunColor) gl.uniform3fv(u.uSunColor, PALETTE.sunLight);
    if (u.uSkyAmbient) gl.uniform3fv(u.uSkyAmbient, PALETTE.skyAmbient);
    if (u.uShadowTint) gl.uniform3fv(u.uShadowTint, PALETTE.shadowTint);
    if (u.uInkColor) gl.uniform3fv(u.uInkColor, this.renderer?.inkColor || PALETTE.ink);
    if (u.uFogExploredTint) gl.uniform3fv(u.uFogExploredTint, PALETTE.fogExploredTint);
    if (u.uHazeColor) gl.uniform3fv(u.uHazeColor, PALETTE.haze);
    if (u.uMapWorldSize) gl.uniform1f(u.uMapWorldSize, (sim?.map?.size || MAP_SIZE) * TILE_SIZE);
    if (u.uIgnoreFog) gl.uniform1f(u.uIgnoreFog, this.renderer?.ignoreFog ? 1.0 : 0.0);
    if (u.uTime) gl.uniform1f(u.uTime, time);
    if (u.uShadowEnabled) gl.uniform1f(u.uShadowEnabled, 0.0);
  }

  // ---- Map Water Mesh & Catenary Cache ----

  _syncMapCaches(sim: any): void {
    const map = sim?.map;
    if (!map) return;
    if (map === this._lastMapRef && map.seed === this._lastMapSeed) return;
    this._lastMapRef = map;
    this._lastMapSeed = map.seed;
    this._buildWaterMesh(map);
    this._buildCatenaryCache(map, sim);
  }

  _buildWaterMesh(map: any): void {
    if (this._waterMesh && this.gl) {
      destroyMesh(this.gl, this._waterMesh);
    }
    this._waterMesh = null;
    this._waterTileCount = 0;
    this._waterMapSize = 0;
    this._waterRowIndexOffset = null;
    this._waterRowIndexCount = null;

    const biomes = map?.biomes;
    if (!biomes || !biomes.length) return;
    const size = map.size || Math.round(Math.sqrt(biomes.length)) || MAP_SIZE;
    const stride = size + 1;
    const ch = map.cornerHeights;

    const isAquatic = (tx: number, tz: number): boolean => {
      if (tx < 0 || tz < 0 || tx >= size || tz >= size) return false;
      const b = biomes[tz * size + tx];
      return b === BIOME_ID.WATER || b === BIOME_ID.FORD;
    };

    const waterTiles: Array<[number, number, number]> = [];
    for (let tz = 0; tz < size; tz++) {
      for (let tx = 0; tx < size; tx++) {
        const b = biomes[tz * size + tx];
        if (b === BIOME_ID.WATER || b === BIOME_ID.FORD) {
          waterTiles.push([tx, tz, b === BIOME_ID.FORD ? 1.0 : 0.0]);
        }
      }
    }
    if (waterTiles.length === 0) return;

    // Estimate corner water level from nearby shoreline bank heights
    const cornerN = stride * stride;
    const waterCornerY = new Float32Array(cornerN);
    const cornerLocked = new Uint8Array(cornerN);
    const defaultLevel = Number.isFinite(map.waterLevel) ? map.waterLevel : -0.04;
    waterCornerY.fill(defaultLevel);

    const getCornerBed = (cx: number, cz: number): number => {
      if (ch && ch.length >= cornerN) return ch[cz * stride + cx] || 0;
      const tx = clamp(cx, 0, size - 1);
      const tz = clamp(cz, 0, size - 1);
      return map.heights?.[tz * size + tx] || 0;
    };

    for (let cz = 0; cz <= size; cz++) {
      for (let cx = 0; cx <= size; cx++) {
        let touchesAquatic = false;
        let minLandH = Infinity;
        let maxBedH = -Infinity;
        let hasFord = false;

        for (let dz = -1; dz <= 0; dz++) {
          for (let dx = -1; dx <= 0; dx++) {
            const tx = cx + dx;
            const tz = cz + dz;
            if (tx < 0 || tz < 0 || tx >= size || tz >= size) continue;
            const b = biomes[tz * size + tx];
            if (b === BIOME_ID.WATER || b === BIOME_ID.FORD) {
              touchesAquatic = true;
              if (b === BIOME_ID.FORD) hasFord = true;
              maxBedH = Math.max(maxBedH, getCornerBed(cx, cz));
            } else if (b !== BIOME_ID.CLIFF) {
              minLandH = Math.min(minLandH, getCornerBed(cx, cz));
            }
          }
        }

        const cIdx = cz * stride + cx;
        if (touchesAquatic && minLandH < Infinity) {
          const bankSurface = minLandH - 0.08;
          waterCornerY[cIdx] = hasFord
            ? clamp(bankSurface, maxBedH + 0.06, maxBedH + 0.24)
            : Math.max(maxBedH + 0.08, bankSurface);
          cornerLocked[cIdx] = 1;
        } else if (touchesAquatic) {
          waterCornerY[cIdx] = Math.max(maxBedH + 0.12, defaultLevel);
        }
      }
    }

    // Smooth interior water corners cleanly toward shoreline elevation
    for (let pass = 0; pass < 6; pass++) {
      for (let cz = 1; cz < size; cz++) {
        for (let cx = 1; cx < size; cx++) {
          const cIdx = cz * stride + cx;
          if (cornerLocked[cIdx]) continue;
          const anyWater =
            isAquatic(cx - 1, cz - 1) || isAquatic(cx, cz - 1) || isAquatic(cx - 1, cz) || isAquatic(cx, cz);
          if (!anyWater) continue;
          const avg =
            (waterCornerY[cIdx - 1] +
              waterCornerY[cIdx + 1] +
              waterCornerY[cIdx - stride] +
              waterCornerY[cIdx + stride]) *
            0.25;
          waterCornerY[cIdx] = avg;
        }
      }
    }

    const numTiles = waterTiles.length;
    const vertices = new Float32Array(numTiles * 4 * VERTEX_STRIDE_FLOATS);
    const indices = new Uint32Array(numTiles * 6);
    const worldSize = size * TILE_SIZE;

    const getShoreProx = (cx: number, cz: number): number => {
      let touchesLand = false;
      let nearLand = false;
      for (let dz = -1; dz <= 0; dz++) {
        for (let dx = -1; dx <= 0; dx++) {
          if (!isAquatic(cx + dx, cz + dz)) touchesLand = true;
        }
      }
      if (touchesLand) return 1.0;
      for (let dz = -2; dz <= 1; dz++) {
        for (let dx = -2; dx <= 1; dx++) {
          if (!isAquatic(cx + dx, cz + dz)) nearLand = true;
        }
      }
      return nearLand ? 0.42 : 0.0;
    };

    const rowOffset = new Uint32Array(size);
    const rowCount = new Uint32Array(size);
    let curTz = -1;
    let vOff = 0;
    let iOff = 0;
    let vBase = 0;

    for (let i = 0; i < numTiles; i++) {
      const [tx, tz, isFord] = waterTiles[i];
      if (tz !== curTz) {
        rowOffset[tz] = iOff;
        curTz = tz;
      }
      rowCount[tz] += 6;
      const x0 = tx * TILE_SIZE;
      const x1 = (tx + 1) * TILE_SIZE;
      const z0 = tz * TILE_SIZE;
      const z1 = (tz + 1) * TILE_SIZE;

      const cIdx0 = tz * stride + tx;
      const cIdx1 = tz * stride + tx + 1;
      const cIdx2 = (tz + 1) * stride + tx + 1;
      const cIdx3 = (tz + 1) * stride + tx;

      const corners: Array<[number, number, number, number, number]> = [
        [x0, z0, cIdx0, tx, tz],
        [x1, z0, cIdx1, tx + 1, tz],
        [x1, z1, cIdx2, tx + 1, tz + 1],
        [x0, z1, cIdx3, tx, tz + 1],
      ];

      for (let c = 0; c < 4; c++) {
        const [wx, wz, cIdx, cx, cz] = corners[c];
        const bedH = getCornerBed(cx, cz);
        let wy = waterCornerY[cIdx];
        if (isFord > 0.5) {
          wy = clamp(wy, bedH + 0.06, bedH + 0.24);
        } else {
          wy = Math.max(wy, bedH + 0.08);
        }
        const shoreProx = getShoreProx(cx, cz);
        const depth = clamp(wy - bedH, 0.05, 1.5);

        vertices[vOff++] = wx;
        vertices[vOff++] = wy;
        vertices[vOff++] = wz;
        vertices[vOff++] = 0;
        vertices[vOff++] = 1;
        vertices[vOff++] = 0;
        vertices[vOff++] = wx / worldSize;
        vertices[vOff++] = wz / worldSize;
        vertices[vOff++] = isFord;
        vertices[vOff++] = shoreProx;
        vertices[vOff++] = depth;
        vertices[vOff++] = 0;
        vertices[vOff++] = 0.2;
        vertices[vOff++] = 0;
      }

      // CCW upward winding matching mapGen.js
      indices[iOff++] = vBase;
      indices[iOff++] = vBase + 3;
      indices[iOff++] = vBase + 1;
      indices[iOff++] = vBase + 1;
      indices[iOff++] = vBase + 3;
      indices[iOff++] = vBase + 2;
      vBase += 4;
    }

    this._waterTileCount = numTiles;
    this._waterMapSize = size;
    this._waterRowIndexOffset = rowOffset;
    this._waterRowIndexCount = rowCount;
    if (this.gl) {
      this._waterMesh = uploadMesh(this.gl, { vertices, indices });
    }
  }

  _buildCatenaryCache(map: any, sim: any): void {
    this._catenaries = [];
    this._lastCatenaryMapRef = map;
    const props = Array.isArray(map?.props) ? map.props : [];
    if (props.length < 2) return;

    const poles: Array<{ x: number; y: number; z: number }> = [];
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!p || isDeadPropColorStyle(p.colorStyle)) continue;
      const t = String(p.type || '');
      const isAnchor =
        t.includes('Tower') ||
        t.includes('Pole') ||
        t.includes('Lamp') ||
        t.includes('Sign') ||
        t.includes('Pylon') ||
        t.includes('Block') ||
        t.includes('Spire') ||
        t.includes('Building') ||
        t.includes('Pagoda');
      if (!isAnchor) continue;
      const px = p.x ?? p.wx;
      const pz = p.z ?? p.wz;
      if (!Number.isFinite(px) || !Number.isFinite(pz)) continue;
      const py = (p.y ?? this._sampleHeight(sim, px, pz)) + (p.scale || 1.0) * 3.6;
      poles.push({ x: px, y: py, z: pz });
      if (poles.length >= 220) break;
    }

    const usedPairs = CATENARY_USED_PAIRS;
    usedPairs.clear();
    const paletteCols: Wave2RgbColor[] = [PALETTE.vitrix.voltaicMid, [1.0, 0.28, 0.72], PALETTE.fx.gold];

    for (let i = 0; i < poles.length && this._catenaries.length < 96; i++) {
      const a = poles[i];
      let bestIdx = -1;
      let bestDistSq = 18 * 18;
      for (let j = i + 1; j < poles.length; j++) {
        const b = poles[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dSq = dx * dx + dz * dz;
        if (dSq >= 36 && dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = j;
        }
      }
      if (bestIdx >= 0) {
        const key = `${i}:${bestIdx}`;
        if (usedPairs.has(key)) continue;
        usedPairs.add(key);
        const b = poles[bestIdx];
        const dist = Math.sqrt(bestDistSq);
        this._catenaries.push({
          ax: a.x,
          ay: a.y,
          az: a.z,
          bx: b.x,
          by: b.y,
          bz: b.z,
          sag: clamp(dist * 0.11, 0.65, 2.2),
          color: paletteCols[this._catenaries.length % paletteCols.length],
          seed: this._catenaries.length * 2.17,
        });
      }
    }
  }

  // ---- Simulation Tracking, Particle Emitters & Tire Tracks ----

  _spawnParticle(p: Wave2Particle): void {
    this._emitPooledParticle(
      p.x,
      p.y,
      p.z,
      p.vx,
      p.vy,
      p.vz,
      p.size,
      p.endSize,
      p.life,
      p.maxLife,
      p.col,
      p.emissive,
      p.alpha,
      p.mode,
      p.gravity ?? 0,
      p.drag ?? 0,
      this._effectiveMaxParticles()
    );
  }

  _effectiveMaxParticles(): number {
    const pScale = clamp(this.renderer?.perfRelief?.particleScale ?? 1.0, 0.1, 1.0);
    return Math.max(24, Math.round(MAX_WAVE2_PARTICLES * pScale));
  }

  _emitPooledParticle(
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
    col: Wave2RgbColor,
    emissive: number,
    alpha: number,
    mode: number,
    gravity = 0,
    drag = 0,
    cap = this._effectiveMaxParticles()
  ): void {
    let slot: Wave2Particle;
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
        gravity,
        drag,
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
    slot.gravity = gravity;
    slot.drag = drag;
  }

  _stampTrack(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    halfGauge: number,
    treadWidth: number,
    col: Wave2RgbColor
  ): void {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;
    const nx = -dz / len;
    const nz = dx / len;

    for (const side of [-1, 1]) {
      const ox = nx * halfGauge * side;
      const oz = nz * halfGauge * side;
      const mark: Wave2TrackMark = {
        ax: ax + ox,
        ay: ay + 0.035,
        az: az + oz,
        bx: bx + ox,
        by: by + 0.035,
        bz: bz + oz,
        hw: treadWidth,
        col,
        life: 18.0,
        maxLife: 18.0,
      };
      if (this._tracks.length < MAX_TRACK_MARKS) {
        this._tracks.push(mark);
      } else {
        this._tracks[this._trackCursor] = mark;
        this._trackCursor = (this._trackCursor + 1) % MAX_TRACK_MARKS;
      }
    }
  }

  /**
   * Step particle emitters, persistent terrain tracks, unit secondary motion tracking,
   * and live water wakes.
   */
  update(sim: any, timeSec = 0, dt: number | undefined = undefined): void {
    const time = Number.isFinite(timeSec) ? timeSec : (sim?.time ?? 0);
    const stepDt =
      dt !== undefined ? clamp(dt, 0, 0.05) : this._lastTime !== null ? clamp(time - this._lastTime, 0, 0.05) : 0.016;
    this._lastTime = time;

    if (sim) {
      this._syncMapCaches(sim);
    }

    // Age persistent tire/tread tracks
    if (stepDt > 0) {
      for (let i = this._tracks.length - 1; i >= 0; i--) {
        const tr = this._tracks[i];
        tr.life -= stepDt;
        if (tr.life <= 0) {
          this._tracks[i] = this._tracks[this._tracks.length - 1];
          this._tracks.pop();
        }
      }
      if (this._trackCursor >= this._tracks.length) this._trackCursor = 0;

      // Step pooled particles
      const maxParticles = this._effectiveMaxParticles();
      while (this._particles.length > maxParticles) {
        const dropped = this._particles.pop();
        if (dropped) this._particleFree.push(dropped);
      }
      for (let i = this._particles.length - 1; i >= 0; i--) {
        const p = this._particles[i];
        p.life -= stepDt;
        if (p.life <= 0) {
          const last = this._particles.pop();
          if (i < this._particles.length && last) {
            this._particles[i] = last;
          }
          this._particleFree.push(p);
          continue;
        }
        p.x += p.vx * stepDt;
        p.y += p.vy * stepDt;
        p.z += p.vz * stepDt;
        if (p.gravity) p.vy -= p.gravity * stepDt;
      }
      if (this._particleCursor >= this._particles.length) this._particleCursor = 0;
    }

    if (!sim) return;

    const pScale = clamp(this.renderer?.perfRelief?.particleScale ?? 1.0, 0.1, 1.0);
    const maxParticles = this._effectiveMaxParticles();
    const emitThreshold = 0.055 / Math.max(0.25, pScale);
    const sparkThreshold = 0.11 / Math.max(0.25, pScale);
    this._emitAccum += stepDt;
    this._sparkAccum += stepDt;
    const doEmit = stepDt > 0 && this._emitAccum >= emitThreshold;
    const doSpark = stepDt > 0 && this._sparkAccum >= sparkThreshold;
    if (doEmit) this._emitAccum = 0;
    if (doSpark) this._sparkAccum = 0;

    // 1. Update unit motion states, tracks, wakes, dust & low-HP damage smoke/sparks
    const units = sim.units || [];
    const simTick = typeof sim.tick === 'number' && Number.isFinite(sim.tick) ? sim.tick : null;
    const seenIds = this._seenUnitIds;
    seenIds.clear();
    let wakeIdx = 0;

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || (u.hp !== undefined && u.hp <= 0)) continue;

      const ux = u.x ?? 0;
      const uz = u.z ?? 0;
      const uy = u.y ?? this._sampleHeight(sim, ux, uz);
      const yaw = u.yaw ?? 0;
      const isFlying = Boolean(u.flying);
      const isHover = Boolean(u.movementClass === 'hover' || u.type === 'skimmer' || u.maglev);
      const localTeam = this._viewerTeam(sim);
      const ignoreFog = Boolean(this.renderer?.ignoreFog);
      const isFriendly = this._isFriendlyTeam(sim, u.team);
      const unitVisible = isFriendly || this._isVisible(sim, ux, uz);
      const concealed =
        !isFriendly &&
        (isEnemyUnitConcealedToViewer(u, sim, localTeam, ignoreFog) ||
          (!ignoreFog && getUnitStealthFade(u, sim) > 0.1));

      if (u.id != null) {
        seenIds.add(u.id);
        let st = this._unitMotion.get(u.id);
        if (!st) {
          st = {
            lastX: ux,
            lastZ: uz,
            lastTick: simTick,
            accumDt: 0,
            trackX: ux,
            trackZ: uz,
            vx: u.vx ?? 0,
            vz: u.vz ?? 0,
            prevVx: u.vx ?? 0,
            prevVz: u.vz ?? 0,
            speed: 0,
            yaw,
            angularVel: 0,
            smoothedAccel: 0,
            accel: 0,
            pitch: 0,
          };
          this._unitMotion.set(u.id, st);
        }

        if (stepDt > 0.0001) {
          st.accumDt += stepDt;
          let nvx = st.vx;
          let nvz = st.vz;
          let sampled = false;
          if (simTick !== null) {
            if (st.lastTick === null || simTick < st.lastTick) {
              // Replay seek backward or initial tick anchor: reset position baseline cleanly.
              st.lastTick = simTick;
              st.lastX = ux;
              st.lastZ = uz;
              st.accumDt = 0;
              nvx = 0;
              nvz = 0;
              sampled = true;
            } else if (simTick > st.lastTick) {
              const tickDt = (simTick - st.lastTick) * 0.05;
              nvx = (ux - st.lastX) / tickDt;
              nvz = (uz - st.lastZ) / tickDt;
              st.lastTick = simTick;
              st.lastX = ux;
              st.lastZ = uz;
              st.accumDt = 0;
              sampled = true;
            }
          } else if (ux !== st.lastX || uz !== st.lastZ || st.accumDt >= 0.05) {
            const deltaDt = Math.max(st.accumDt, stepDt, 0.04);
            nvx = (ux - st.lastX) / deltaDt;
            nvz = (uz - st.lastZ) / deltaDt;
            st.lastX = ux;
            st.lastZ = uz;
            st.accumDt = 0;
            sampled = true;
          }
          const nSpeed = Math.hypot(nvx, nvz);
          const fx = Math.sin(yaw);
          const fz = Math.cos(yaw);
          const dvx = nvx - st.vx;
          const dvz = nvz - st.vz;
          const effDt = Math.max(stepDt, 0.04);
          if (sampled && (Math.abs(dvx) > 1e-4 || Math.abs(dvz) > 1e-4)) {
            const rawAccel = (dvx * fx + dvz * fz) / effDt;
            const accelBlend = 1 - Math.exp(-10.0 * stepDt);
            st.smoothedAccel = lerp(st.smoothedAccel, clamp(rawAccel, -28, 28), accelBlend);
          } else {
            st.smoothedAccel *= Math.exp(-5.5 * stepDt);
          }

          let dYaw = (yaw - st.yaw + Math.PI) % (Math.PI * 2);
          if (dYaw < 0) dYaw += Math.PI * 2;
          dYaw -= Math.PI;
          if (Math.abs(dYaw) > 1e-4) {
            const yawBlend = 1 - Math.exp(-11.0 * stepDt);
            st.angularVel = lerp(st.angularVel, clamp(dYaw / effDt, -6, 6), yawBlend);
          } else {
            st.angularVel *= Math.exp(-7.0 * stepDt);
          }

          st.prevVx = st.vx;
          st.prevVz = st.vz;
          st.accel = st.smoothedAccel;
          st.vx = nvx;
          st.vz = nvz;
          st.speed = nSpeed;
          st.yaw = yaw;
          const m = getUnitSecondaryMotion(u, time, st, _motionUpdateScratch);
          st.pitch = m.chassisPitch;
        }

        const biome = this._getBiomeAt(sim, ux, uz);
        const inAquatic = biome === BIOME_ID.WATER || biome === BIOME_ID.FORD;

        // Water ripple wakes beneath shallow-ford ground units and hovering skimmers (only when visible)
        if ((inAquatic || (isHover && biome === BIOME_ID.SEEP)) && !isFlying && !concealed && unitVisible) {
          if ((biome === BIOME_ID.FORD || isHover) && wakeIdx < MAX_WATER_WAKES) {
            const rad = (u.radius ?? 0.75) * (isHover ? 1.45 : 1.15);
            const intensity = clamp(0.45 + st.speed * 0.14, 0.45, 1.0);
            const o = wakeIdx * 4;
            this._wakePoints[o] = ux;
            this._wakePoints[o + 1] = uz;
            this._wakePoints[o + 2] = rad;
            this._wakePoints[o + 3] = intensity;
            wakeIdx++;
          }
        }

        // Persistent terrain tire/tread tracks & dust puffs behind moving heavy ground vehicles
        const isTracked = HEAVY_TRACKED_TYPES.has(u.type) || (!isFlying && !isHover && (u.radius ?? 0) >= 0.78);
        const isWheeled = LIGHT_WHEELED_TYPES.has(u.type);
        if ((isTracked || isWheeled) && !isFlying && !isHover && biome !== BIOME_ID.WATER) {
          if (!unitVisible || concealed) {
            // Keep anchor synced while hidden so re-entering vision never streaks a track across the map
            st.trackX = ux;
            st.trackZ = uz;
          } else {
            const td = Math.hypot(ux - st.trackX, uz - st.trackZ);
            if (td >= 0.56) {
              const prevY = this._sampleHeight(sim, st.trackX, st.trackZ);
              const gauge = (u.radius ?? 0.8) * (isTracked ? 0.64 : 0.54);
              const treadW = isTracked ? (u.type === 'leviathan' || u.type === 'mcv' ? 0.24 : 0.16) : 0.1;
              const trackCol =
                biome === BIOME_ID.ASPHALT || biome === BIOME_ID.CONCRETE
                  ? [0.09, 0.1, 0.12]
                  : biome === BIOME_ID.FORD || biome === BIOME_ID.MARSH
                    ? [0.1, 0.17, 0.15]
                    : [0.16, 0.12, 0.1];
              this._stampTrack(st.trackX, prevY, st.trackZ, ux, uy, uz, gauge, treadW, trackCol);
              st.trackX = ux;
              st.trackZ = uz;
            }
          }

          if (doEmit && pScale > 0.35 && isTracked && st.speed > 0.65 && unitVisible && !concealed) {
            const r = u.radius ?? 0.85;
            const bx = ux - Math.sin(yaw) * r * 0.9;
            const bz = uz - Math.cos(yaw) * r * 0.9;
            const isFord = biome === BIOME_ID.FORD;
            const dustCol: Wave2RgbColor = isFord
              ? [0.76, 0.94, 0.92]
              : biome === BIOME_ID.ASPHALT || biome === BIOME_ID.CONCRETE
                ? [0.46, 0.48, 0.52]
                : [0.64, 0.46, 0.34];
            this._emitPooledParticle(
              bx + (this._rand() - 0.5) * 0.45,
              uy + 0.18,
              bz + (this._rand() - 0.5) * 0.45,
              (this._rand() - 0.5) * 0.7 - Math.sin(yaw) * 0.4,
              isFord ? 0.85 + this._rand() * 0.6 : 0.55 + this._rand() * 0.5,
              (this._rand() - 0.5) * 0.7 - Math.cos(yaw) * 0.4,
              isFord ? 0.24 : 0.28,
              isFord ? 0.65 : 0.88,
              isFord ? 0.55 : 0.85,
              isFord ? 0.55 : 0.85,
              dustCol,
              isFord ? 0.25 : 0.0,
              isFord ? 0.52 : 0.42,
              2.0,
              isFord ? 1.2 : 0,
              0,
              maxParticles
            );
          }
        }
      }

      // Low-HP damage smoke & electrical spark emitters (hp < maxHp * 0.5)
      if (!concealed && u.maxHp > 0 && u.hp < u.maxHp * 0.5 && this._isVisible(sim, ux, uz)) {
        const sev = clamp(1.0 - u.hp / (u.maxHp * 0.5), 0.1, 1.0);
        if (doEmit && this._rand() < (0.35 + sev * 0.45) * pScale) {
          this._emitPooledParticle(
            ux + (this._rand() - 0.5) * 0.45,
            uy + (isFlying ? 1.4 : 0.65),
            uz + (this._rand() - 0.5) * 0.45,
            (this._rand() - 0.5) * 0.55,
            1.1 + this._rand() * 1.1,
            (this._rand() - 0.5) * 0.55,
            0.24,
            0.78 + sev * 0.4,
            1.15,
            1.15,
            u.hp < u.maxHp * 0.25 ? [0.12, 0.13, 0.16] : [0.22, 0.24, 0.28],
            0.0,
            0.62,
            2.0,
            0,
            0,
            maxParticles
          );
        }
        if (doSpark && this._rand() < (0.28 + sev * 0.55) * pScale) {
          const cyan = this._rand() > 0.35;
          this._emitPooledParticle(
            ux + (this._rand() - 0.5) * 0.4,
            uy + (isFlying ? 1.3 : 0.55),
            uz + (this._rand() - 0.5) * 0.4,
            (this._rand() - 0.5) * 4.2,
            1.6 + this._rand() * 2.4,
            (this._rand() - 0.5) * 4.2,
            0.14,
            0.05,
            0.36,
            0.36,
            cyan ? [0.46, 0.94, 1.0] : [1.0, 0.74, 0.22],
            2.2,
            0.96,
            12.0,
            7.5,
            0,
            maxParticles
          );
        }
      }
    }
    this._wakeCount = wakeIdx;

    // Prune dead units from motion map
    if (this._unitMotion.size > seenIds.size + 40) {
      for (const id of this._unitMotion.keys()) {
        if (!seenIds.has(id)) this._unitMotion.delete(id);
      }
    }

    // 2. Building low-HP smoke/sparks
    const buildings = sim.buildings || [];
    if (doEmit || doSpark) {
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (!b || b.hp <= 0 || !b.maxHp || b.hp >= b.maxHp * 0.5) continue;
        const bx = b.x ?? ((b.tx ?? 0) + (b.w ?? 2) * 0.5) * TILE_SIZE;
        const bz = b.z ?? ((b.tz ?? 0) + (b.h ?? 2) * 0.5) * TILE_SIZE;
        if (!this._isVisible(sim, bx, bz)) continue;
        const by = b.y ?? this._sampleHeight(sim, bx, bz);
        const sev = clamp(1.0 - b.hp / (b.maxHp * 0.5), 0.1, 1.0);
        if (doEmit && this._rand() < (0.42 + sev * 0.4) * pScale) {
          this._emitPooledParticle(
            bx + (this._rand() - 0.5) * 1.6,
            by + 1.2 + this._rand() * 0.8,
            bz + (this._rand() - 0.5) * 1.6,
            (this._rand() - 0.5) * 0.65,
            1.4 + this._rand() * 1.3,
            (this._rand() - 0.5) * 0.65,
            0.45,
            1.45 + sev * 0.5,
            1.6,
            1.6,
            [0.16, 0.18, 0.22],
            0.0,
            0.64,
            2.0,
            0,
            0,
            maxParticles
          );
        }
        if (doSpark && this._rand() < (0.35 + sev * 0.45) * pScale) {
          this._emitPooledParticle(
            bx + (this._rand() - 0.5) * 1.5,
            by + 0.9 + this._rand() * 0.9,
            bz + (this._rand() - 0.5) * 1.5,
            (this._rand() - 0.5) * 4.6,
            1.8 + this._rand() * 2.8,
            (this._rand() - 0.5) * 4.6,
            0.18,
            0.06,
            0.4,
            0.4,
            this._rand() > 0.4 ? [0.46, 0.94, 1.0] : [1.0, 0.68, 0.18],
            2.2,
            0.96,
            12.0,
            8.0,
            0,
            maxParticles
          );
        }
      }
    }

    // 3. Wave 2 Hazard emitters (Geo-Vents, Cryo Flash-Boil, Street Transformers)
    if (doEmit || doSpark) {
      const localTeam = this._viewerTeam(sim);
      const ignoreFog = Boolean(this.renderer?.ignoreFog);
      const geoVents = sim.map?.geoVents || sim.hazards?.geoVents || sim.geoVents || [];
      for (let i = 0; i < geoVents.length; i++) {
        const gv = geoVents[i];
        if (!gv) continue;
        const gx = gv.x ?? gv.wx ?? ((gv.tx ?? 0) + 0.5) * TILE_SIZE;
        const gz = gv.z ?? gv.wz ?? ((gv.tz ?? 0) + 0.5) * TILE_SIZE;
        if (!this._isExplored(sim, gx, gz)) continue;
        const gy = gv.y ?? this._sampleHeight(sim, gx, gz);
        const vis = this._isVisible(sim, gx, gz);
        const memGv = getRememberedGeoVent(sim, gv, localTeam, ignoreFog);
        const erupting = vis && Boolean(gv.erupting || (gv.eruptionDurationLeft ?? 0) > 0);
        const suppressed = memGv.suppressed;

        if (doEmit && this._rand() < (erupting ? 0.95 : suppressed ? 0.35 : 0.65) * pScale) {
          this._emitPooledParticle(
            gx + (this._rand() - 0.5) * (erupting ? 1.4 : 0.7),
            gy + (suppressed ? 1.7 : 0.4),
            gz + (this._rand() - 0.5) * (erupting ? 1.4 : 0.7),
            (this._rand() - 0.5) * (erupting ? 2.4 : 0.7),
            erupting ? 5.5 + this._rand() * 4.5 : 1.6 + this._rand() * 1.4,
            (this._rand() - 0.5) * (erupting ? 2.4 : 0.7),
            erupting ? 0.65 : 0.32,
            erupting ? 2.4 : 1.15,
            erupting ? 1.35 : 1.2,
            erupting ? 1.35 : 1.2,
            erupting ? [1.0, 0.74, 0.42] : [0.76, 0.92, 0.94],
            erupting ? 1.6 : 0.35,
            erupting ? 0.85 : 0.48,
            2.0,
            0,
            0,
            maxParticles
          );
        }
      }

      const cryoLeaks = sim.map?.cryoLeaks || sim.hazards?.cryoLeaks || sim.cryoLeaks || [];
      for (let i = 0; i < cryoLeaks.length; i++) {
        const cl = cryoLeaks[i];
        if (!cl) continue;
        const cx = cl.x ?? cl.wx ?? ((cl.tx ?? 0) + 0.5) * TILE_SIZE;
        const cz = cl.z ?? cl.wz ?? ((cl.tz ?? 0) + 0.5) * TILE_SIZE;
        if (!this._isExplored(sim, cx, cz)) continue;
        const memCl = getRememberedCryoLeak(sim, cl, localTeam, ignoreFog);
        if (memCl.sealed) continue;
        const cy = cl.y ?? this._sampleHeight(sim, cx, cz);
        const vis = this._isVisible(sim, cx, cz);
        const boiling = vis && (cl.steamTimer || cl.flashBoilTimer || 0) > 0;
        if (doEmit && this._rand() < (boiling ? 0.92 : 0.38) * pScale) {
          const rad = cl.radius ?? 4.2;
          this._emitPooledParticle(
            cx + (this._rand() - 0.5) * rad * 1.1,
            cy + 0.25,
            cz + (this._rand() - 0.5) * rad * 1.1,
            (this._rand() - 0.5) * (boiling ? 1.8 : 0.45),
            boiling ? 1.8 + this._rand() * 1.6 : 0.45 + this._rand() * 0.4,
            (this._rand() - 0.5) * (boiling ? 1.8 : 0.45),
            boiling ? 0.85 : 0.35,
            boiling ? 2.6 : 1.0,
            boiling ? 1.45 : 1.05,
            boiling ? 1.45 : 1.05,
            boiling ? [0.88, 0.97, 1.0] : [0.56, 0.92, 1.0],
            boiling ? 0.55 : 0.4,
            boiling ? 0.72 : 0.36,
            2.0,
            0,
            0,
            maxParticles
          );
        }
      }

      const transformers =
        sim.map?.streetTransformers || sim.hazards?.streetTransformers || sim.streetTransformers || [];
      for (let i = 0; i < transformers.length; i++) {
        const tr = transformers[i];
        if (!tr) continue;
        const tx = tr.x ?? tr.wx ?? ((tr.tx ?? 0) + 0.5) * TILE_SIZE;
        const tz = tr.z ?? tr.wz ?? ((tr.tz ?? 0) + 0.5) * TILE_SIZE;
        if (!this._isVisible(sim, tx, tz)) continue;
        const ty = tr.y ?? this._sampleHeight(sim, tx, tz);
        const blown = Boolean(tr.destroyed || (tr.hp !== undefined && tr.hp <= 0) || (tr.empTimer || 0) > 0);
        if (doSpark && this._rand() < (blown ? 0.88 : 0.36) * pScale) {
          this._emitPooledParticle(
            tx + (this._rand() - 0.5) * 0.7,
            ty + 1.1,
            tz + (this._rand() - 0.5) * 0.7,
            (this._rand() - 0.5) * (blown ? 7.5 : 3.2),
            (blown ? 2.6 : 1.2) + this._rand() * 2.5,
            (this._rand() - 0.5) * (blown ? 7.5 : 3.2),
            blown ? 0.24 : 0.14,
            0.06,
            blown ? 0.48 : 0.32,
            blown ? 0.48 : 0.32,
            this._rand() > 0.3 ? [0.36, 0.95, 1.0] : [0.76, 0.48, 1.0],
            2.4,
            0.96,
            12.0,
            7.0,
            0,
            maxParticles
          );
        }
      }
    }
  }

  // ---- Shadow & G-Buffer Mesh Collection ----

  _collectWave2MeshItems(
    sim: any,
    timeSec: number,
    camera: Wave2CameraLike | null,
    explicitBounds?: { minX: number; maxX: number; minZ: number; maxZ: number } | null
  ): Wave2DrawItem[] {
    const frameSeq = this.renderer?._frameRenderSeq;
    if (typeof frameSeq === 'number' && frameSeq > 0 && this._collectedSeq === frameSeq && this._collectedSim === sim) {
      return this._drawItemsActive;
    }

    const items = (this._drawItemsActive ??= []);
    const pool = (this._drawItemsPool ??= []);
    items.length = 0;
    const camBounds =
      this.renderer?._ambientCullBounds ||
      (camera ? this._computeCullBounds(camera) : explicitBounds) ||
      WAVE2_INF_BOUNDS;
    const shadowBounds = explicitBounds || this.renderer?._shadowCullBounds || camBounds;
    const minX = Math.min(camBounds.minX, shadowBounds.minX);
    const maxX = Math.max(camBounds.maxX, shadowBounds.maxX);
    const minZ = Math.min(camBounds.minZ, shadowBounds.minZ);
    const maxZ = Math.max(camBounds.maxZ, shadowBounds.maxZ);
    const inBounds = (wx: number, wz: number, pad = 10.0): boolean =>
      wx + pad >= minX && wx - pad <= maxX && wz + pad >= minZ && wz - pad <= maxZ;
    let poolIdx = 0;
    let objIdx = 1;

    const pushItem = (
      modelKey: string,
      wx: number,
      wy: number,
      wz: number,
      opts: {
        rx?: number;
        yaw?: number;
        rz?: number;
        scale?: number | [number, number, number];
        team?: number;
        emissiveBoost?: number;
        hitFlash?: number;
        buildProgress?: number;
        vetRank?: number;
        stealthFade?: number;
        castShadow?: boolean;
        entity?: any;
      } = {}
    ): void => {
      const model = this.models[modelKey] as NormalizedWave2Model | undefined;
      if (!model || !model.parts || model.parts.length === 0) return;
      const pad = 10.0;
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
          vetRank: 0,
          stealthFade: 0,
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
      item.sx = Array.isArray(sc) ? sc[0] : sc;
      item.sy = Array.isArray(sc) ? sc[1] : sc;
      item.sz = Array.isArray(sc) ? sc[2] : sc;
      item.team = opts.team ?? -1;
      item.factionColors = this._getTeamColors(sim, item.team);
      item.emissiveBoost = opts.emissiveBoost ?? 1.0;
      item.hitFlash = opts.hitFlash ?? 0.0;
      item.buildProgress = opts.buildProgress ?? 1.0;
      item.vetRank = opts.vetRank ?? 0;
      item.stealthFade = opts.stealthFade ?? 0;
      item.castShadow = castShadow;
      item.inCamera = inCamera;
      item.inShadow = inShadow;
      item.entity = opts.entity || null;
      item.objectId = encodeWave2ObjectId(objIdx++);
      items.push(item);
    };

    // 1. Base Logistics Drones
    const drones = sim?.strategy?.logisticsDrones || sim?.logisticsDrones || [];
    for (let i = 0; i < drones.length; i++) {
      const d = drones[i];
      if (!d) continue;
      const wx = d.x ?? d.wx ?? 0;
      const wz = d.z ?? d.wz ?? 0;
      if (!inBounds(wx, wz, 8.0) || !this._isVisible(sim, wx, wz)) continue;
      const gy = this._sampleHeight(sim, wx, wz);
      const wy = d.y ?? gy + 2.9 + Math.sin(timeSec * 3.8 + i) * 0.14;
      pushItem('logistics_drone', wx, wy, wz, {
        yaw: d.yaw ?? 0,
        rz: clamp((d.angularVel || 0) * 0.15, -0.22, 0.22),
        scale: 0.34,
        team: d.team ?? 0,
        emissiveBoost: 1.35,
        entity: d,
      });
    }

    // 2. Wonder 3-stage monument crown rings above active Wonder buildings
    const buildings = sim?.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0 || b.type !== 'wonder') continue;
      if ((b.buildProgress ?? 1) < 0.99) continue;
      const wx = b.x ?? ((b.tx ?? 0) + (b.w ?? 3) * 0.5) * TILE_SIZE;
      const wz = b.z ?? ((b.tz ?? 0) + (b.h ?? 3) * 0.5) * TILE_SIZE;
      if (!inBounds(wx, wz, 10.0) || !this._isExplored(sim, wx, wz)) continue;
      const wy = (b.y ?? this._sampleHeight(sim, wx, wz)) + 3.2;
      const stage = clamp(b.wonderStage ?? b.stage ?? 1, 1, 3);
      const stageModel = this.models[`wonder_stage${stage}`] ? `wonder_stage${stage}` : 'wonder_crown';
      pushItem(stageModel, wx, wy + Math.sin(timeSec * 2.2) * 0.18, wz, {
        yaw: timeSec * (0.45 + stage * 0.35),
        scale: 0.75 + stage * 0.22,
        team: b.team ?? 0,
        emissiveBoost: 1.15 + stage * 0.35,
        castShadow: false,
        entity: b,
      });
    }

    // 3. Geothermal Vent collars (when uncapped — remember state under fog)
    const localTeam = this._viewerTeam(sim);
    const ignoreFog = Boolean(this.renderer?.ignoreFog);
    const geoVents = sim?.hazards?.geoVents?.length ? sim.hazards.geoVents : sim?.map?.geoVents || sim?.geoVents || [];
    for (let i = 0; i < geoVents.length; i++) {
      const gv = geoVents[i];
      if (!gv) continue;
      const gx = gv.x ?? gv.wx ?? ((gv.tx ?? 0) + 0.5) * TILE_SIZE;
      const gz = gv.z ?? gv.wz ?? ((gv.tz ?? 0) + 0.5) * TILE_SIZE;
      if (!inBounds(gx, gz, 8.0) || !this._isExplored(sim, gx, gz)) continue;
      const memGv = getRememberedGeoVent(sim, gv, localTeam, ignoreFog);
      if (memGv.suppressed) continue;
      const gy = gv.y ?? this._sampleHeight(sim, gx, gz);
      const vis = this._isVisible(sim, gx, gz);
      pushItem('geovent_plume', gx, gy, gz, {
        yaw: (i * 1.1) % (Math.PI * 2),
        emissiveBoost: vis && gv.erupting ? 1.65 : 1.0,
        entity: gv,
      });
    }

    // 4. Cryo-Coolant leak tanks (prefer live snapped sim.hazards positions)
    const cryoLeaks = sim?.hazards?.cryoLeaks?.length
      ? sim.hazards.cryoLeaks
      : sim?.map?.cryoLeaks || sim?.cryoLeaks || [];
    for (let i = 0; i < cryoLeaks.length; i++) {
      const cl = cryoLeaks[i];
      if (!cl) continue;
      const cx = cl.x ?? cl.wx ?? ((cl.tx ?? 0) + 0.5) * TILE_SIZE;
      const cz = cl.z ?? cl.wz ?? ((cl.tz ?? 0) + 0.5) * TILE_SIZE;
      if (!inBounds(cx, cz, 8.0) || !this._isExplored(sim, cx, cz)) continue;
      const cy = cl.y ?? this._sampleHeight(sim, cx, cz);
      pushItem('cryo_leak_tank', cx, cy, cz, {
        yaw: cl.yaw ?? i * 0.85,
        rz: 0.08,
        emissiveBoost: 1.35,
        entity: cl,
      });
    }

    // 5. Street Transformers (remember destruction under fog)
    const transformers = sim?.hazards?.streetTransformers?.length
      ? sim.hazards.streetTransformers
      : sim?.map?.streetTransformers || sim?.streetTransformers || [];
    for (let i = 0; i < transformers.length; i++) {
      const tr = transformers[i];
      if (!tr) continue;
      const tx = tr.x ?? tr.wx ?? ((tr.tx ?? 0) + 0.5) * TILE_SIZE;
      const tz = tr.z ?? tr.wz ?? ((tr.tz ?? 0) + 0.5) * TILE_SIZE;
      if (!inBounds(tx, tz, 8.0) || !this._isExplored(sim, tx, tz)) continue;
      const ty = tr.y ?? this._sampleHeight(sim, tx, tz);
      const memTr = getRememberedTransformer(sim, tr, localTeam, ignoreFog);
      const destroyed = memTr.destroyed;
      const vis = this._isVisible(sim, tx, tz);
      pushItem('street_transformer', tx, ty, tz, {
        yaw: tr.yaw ?? i * 1.57,
        rx: destroyed ? 0.34 : 0,
        emissiveBoost: destroyed ? 0.25 : 1.35,
        hitFlash: vis ? tr.hitFlash || 0 : 0,
        entity: tr,
      });
    }

    // 6. Stealth Bio-Park centerpiece trees
    const stealthParks = sim?.hazards?.stealthParks?.length
      ? sim.hazards.stealthParks
      : sim?.map?.stealthParks || sim?.stealthParks || [];
    for (let i = 0; i < stealthParks.length; i++) {
      const sp = stealthParks[i];
      if (!sp) continue;
      const sx = sp.x ?? sp.wx ?? ((sp.tx ?? 0) + 0.5) * TILE_SIZE;
      const sz = sp.z ?? sp.wz ?? ((sp.tz ?? 0) + 0.5) * TILE_SIZE;
      if (!inBounds(sx, sz, 8.0) || !this._isExplored(sim, sx, sz)) continue;
      const sy = sp.y ?? this._sampleHeight(sim, sx, sz);
      pushItem('stealth_biopark_tree', sx, sy, sz, {
        yaw: sp.yaw ?? (i * 1.9) % (Math.PI * 2),
        emissiveBoost: 1.2,
        entity: sp,
      });
    }

    if (typeof frameSeq === 'number' && frameSeq > 0) {
      this._collectedSeq = frameSeq;
      this._collectedSim = sim;
    }
    return items;
  }

  _computePartMatrix(
    out: Float32Array,
    parentMat: Float32Array,
    part: NormalizedWave2Part,
    item: Wave2DrawItem,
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
    let sx = 1,
      sy = 1,
      sz = 1;
    const entity = item.entity;

    if (role.startsWith('rotor')) {
      const dir = role === 'rotorR' || role === 'rotor1' || role === 'rotor2' ? -1 : 1;
      ry = time * 16.0 * dir;
    } else if (role === 'turbine') {
      ry = time * (entity?.suppressed || entity?.active !== false ? 6.4 : 2.2);
    } else if (role === 'ring') {
      ry = time * 1.3;
    } else if (role === 'ringInner') {
      ry = -time * 2.1;
      rx = Math.sin(time * 1.6) * 0.18;
    } else if (role === 'crystal') {
      ry = time * 1.6;
      ty = Math.sin(time * 3.2 + (Number(entity?.id) || 0)) * 0.08;
    } else if (role === 'beacon') {
      ry = time * 3.2;
      const p = 1.0 + 0.12 * Math.sin(time * 6.0);
      sx = p;
      sy = p;
      sz = p;
    } else if (role === 'antenna') {
      const m = this.getUnitSecondaryMotion(entity, time);
      rx = m.antennaWhipX;
      rz = m.antennaWhipZ;
      ty = m.antennaBob;
    } else if (role === 'barrel') {
      const m = this.getUnitSecondaryMotion(entity, time);
      tz = m.barrelOffsetZ;
      rx = m.barrelPitch;
    }

    const [px, py, pz] = pivot;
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
    Mat4.fromTRS(this._localPartMat, px + tx, py + ty, pz + tz, rx, ry, rz, sx, sy, sz);
    Mat4.multiply(out, parentMat, this._localPartMat);
  }

  // ---- Pass Entry Points ----

  drawShadow(
    viewProj: Float32Array | Wave2PassContext | Wave2CameraLike | null | undefined,
    sim: any,
    timeSec = 0
  ): void {
    if (!this.initialized) this.init();
    const gl = this.gl;
    const smProg = this.programs.shadowMatrixInstanced;
    const fallbackProg = this.programs.shadowDepth;
    const canInstance = Boolean(smProg && canUseHardwareInstancing(gl));
    if (!gl || (!canInstance && !fallbackProg) || !sim) return;

    const { viewProj: vp, camera, ctxObj, time } = this._resolvePassContext(viewProj, sim, timeSec);
    const lightVP = ctxObj?.lightViewProj || this.renderer?._lightViewProj || vp;
    if (!lightVP) return;

    const items = this._collectWave2MeshItems(sim, time, camera, ctxObj?.bounds ?? null);
    if (items.length === 0) return;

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
        const batch = canInstance
          ? getOrCreateSharedPartBatch(this._partBatches, part as NormalizedWave2Part & { indexCount: number })
          : null;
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

    if (this._activeShadowBatches.length > 0 && smProg) {
      const su = smProg._uniforms ?? {};
      gl.useProgram(smProg);
      if (su.uLightViewProj) {
        gl.uniformMatrix4fv(su.uLightViewProj, false, lightVP);
      }
      flushShadowPartBatches(gl, this._activeShadowBatches, this.renderer?._stats);
    }

    if (this._fallbackShadowParts.length > 0 && fallbackProg) {
      const u = fallbackProg._uniforms ?? {};
      gl.useProgram(fallbackProg);
      if (u.uLightViewProj) {
        gl.uniformMatrix4fv(u.uLightViewProj, false, lightVP);
      }
      for (let f = 0; f < this._fallbackShadowParts.length; f++) {
        const entry = this._fallbackShadowParts[f];
        if (u.uModel) gl.uniformMatrix4fv(u.uModel, false, entry.worldMat);
        gl.bindVertexArray(entry.part.vao ?? null);
        gl.drawElements(gl.TRIANGLES, entry.part.indexCount || 0, entry.part.indexType || gl.UNSIGNED_INT, 0);
        if (this.renderer?._stats && entry.part.indexCount) {
          this.renderer._stats.drawCalls++;
          this.renderer._stats.triangles += entry.part.indexCount / 3;
        }
      }
      this._fallbackShadowParts.length = 0;
      gl.bindVertexArray(null);
    }
  }

  drawGBuffer(
    viewProj: Float32Array | Wave2PassContext | Wave2CameraLike | null | undefined,
    sim: any,
    timeSec = 0
  ): void {
    if (!this.initialized) this.init();
    const gl = this.gl;
    if (!gl || !sim) return;

    const { viewProj: vp, camera, ctxObj, time } = this._resolvePassContext(viewProj, sim, timeSec);
    this._syncMapCaches(sim);

    // 1. Animated Moebius Water & Shallow Ford Surface (BIOME.WATER & BIOME.FORD), Z-row culled
    const waterProg = this.programs.wave2Water;
    if (waterProg && this._waterMesh && this._waterMesh.vao && this._waterTileCount > 0) {
      let firstIndex = 0;
      let drawCount = this._waterMesh.indexCount;
      const bounds =
        ctxObj?.bounds || this.renderer?._ambientCullBounds || (camera ? this._computeCullBounds(camera) : null);
      if (bounds && this._waterRowIndexOffset && this._waterRowIndexCount && this._waterMapSize > 0) {
        const size = this._waterMapSize;
        const zMin = clamp(Math.floor(bounds.minZ / TILE_SIZE) - 1, 0, size - 1);
        const zMax = clamp(Math.ceil(bounds.maxZ / TILE_SIZE), 0, size - 1);
        drawCount = 0;
        let foundFirst = false;
        for (let tz = zMin; tz <= zMax; tz++) {
          const rc = this._waterRowIndexCount[tz];
          if (rc > 0) {
            if (!foundFirst) {
              firstIndex = this._waterRowIndexOffset[tz];
              foundFirst = true;
            }
            drawCount += rc;
          }
        }
      }

      if (drawCount > 0) {
        const wu = waterProg._uniforms ?? {};
        gl.useProgram(waterProg);
        this._bindLightingUniforms(waterProg, vp, camera, time, sim);

        if (wu.uWakeCount) gl.uniform1i(wu.uWakeCount, this._wakeCount);
        if (wu['uWakePoints[0]'] || wu.uWakePoints) {
          gl.uniform4fv(wu['uWakePoints[0]'] || wu.uWakePoints, this._wakePoints);
        }

        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(-1.0, -2.0);
        gl.bindVertexArray(this._waterMesh.vao);
        gl.drawElements(gl.TRIANGLES, drawCount, gl.UNSIGNED_INT, firstIndex * 4);
        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.bindVertexArray(null);

        if (this.renderer?._stats) {
          this.renderer._stats.drawCalls++;
          this.renderer._stats.triangles += drawCount / 3;
        }
      }
    }

    // 2. Wave 2 3D Feature Meshes (Logistics Drones, Wonder Crown, Geo-Vent Collars, Cryo Tanks, Transformers)
    const iProg = this.programs.meshCelInstanced;
    const mProg = this.programs.meshCel;
    const canInstance = Boolean(iProg && canUseHardwareInstancing(gl));
    if (!canInstance && !mProg) return;
    const items = this._collectWave2MeshItems(sim, time, camera);
    if (items.length === 0) return;

    const entitySnow = this.renderer?._envUniforms?.snow ? this.renderer._envUniforms.snow * 0.7 : 0.0;
    this._activeGbufBatches.length = 0;
    this._fallbackGbufParts.length = 0;
    let fbIdx = 0;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item.inCamera) continue;
      Mat4.fromTRS(this._modelMat, item.wx, item.wy, item.wz, item.rx, item.yaw, item.rz, item.sx, item.sy, item.sz);
      const fc = item.factionColors;
      const parts = item.model.parts;
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        if (!part?.indexCount) continue;
        this._computePartMatrix(this._worldPartMat, this._modelMat, part, item, time);
        const batch = canInstance
          ? getOrCreateSharedPartBatch(this._partBatches, part as NormalizedWave2Part & { indexCount: number })
          : null;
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
          1.0,
          1.0,
          1.0,
          item.buildProgress,
          0.0,
          0.0,
          0.0,
          item.vetRank,
          entitySnow,
          item.stealthFade
        );
        if (idx === 0) this._activeGbufBatches.push(batch);
        batch.gbufCount = idx + 1;
      }
    }

    if (this._activeGbufBatches.length > 0 && iProg) {
      gl.useProgram(iProg);
      this._bindLightingUniforms(iProg, vp, camera, time, sim);
      flushGbufPartBatches(gl, this._activeGbufBatches, this.renderer?._stats);
    }

    if (this._fallbackGbufParts.length > 0 && mProg) {
      const u = mProg._uniforms ?? {};
      gl.useProgram(mProg);
      this._bindLightingUniforms(mProg, vp, camera, time, sim);
      if (u.uEntitySnow) gl.uniform1f(u.uEntitySnow, entitySnow);
      if (u.uTint) gl.uniform3f(u.uTint, 1, 1, 1);
      if (u.uVetTrimColor) gl.uniform3f(u.uVetTrimColor, 0.0, 0.0, 0.0);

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
        if (u.uVetRank) gl.uniform1f(u.uVetRank, item.vetRank);
        if (u.uStealthFade) gl.uniform1f(u.uStealthFade, item.stealthFade);
        if (u.uModel) gl.uniformMatrix4fv(u.uModel, false, entry.worldMat);
        if (u.uNormalMat) gl.uniformMatrix3fv(u.uNormalMat, false, this._computeNormalMat3(entry.worldMat));
        gl.bindVertexArray(entry.part.vao ?? null);
        gl.drawElements(gl.TRIANGLES, entry.part.indexCount || 0, entry.part.indexType || gl.UNSIGNED_INT, 0);
        if (this.renderer?._stats && entry.part.indexCount) {
          this.renderer._stats.drawCalls++;
          this.renderer._stats.triangles += entry.part.indexCount / 3;
        }
      }
      this._fallbackGbufParts.length = 0;
      gl.bindVertexArray(null);
    }
  }

  // ---- Dynamic FX Batch Builders ----

  _ensureFxCapacity(extraVerts: number, extraIndices: number): void {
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

  _pushFxVert(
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
    col: Wave2RgbColor,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth = 0,
    paramY = 1,
    paramZ = 0
  ): void {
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

  _pushFxQuad(
    p0: readonly [number, number, number] | number[],
    p1: readonly [number, number, number] | number[],
    p2: readonly [number, number, number] | number[],
    p3: readonly [number, number, number] | number[],
    col: Wave2RgbColor,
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

  _pushGroundQuad(
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    col: Wave2RgbColor,
    emissive: number,
    alpha: number,
    mode: number,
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
      mode,
      skipDepth
    );
  }

  _pushGroundLine(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    halfW: number,
    col: Wave2RgbColor,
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

  _pushBeamRibbon(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    halfW: number,
    camera: Wave2CameraLike | null,
    col: Wave2RgbColor,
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
      mode,
      skipDepth
    );
  }

  /**
   * The frame's searchlight state: the host renderer's controller when it stepped one this frame,
   * else a private controller stepped here from the pass time.
   */
  _resolveSearchlights(
    sim: any,
    staticProps: readonly Record<string, any>[],
    camera: Wave2CameraLike | null,
    time: number
  ): SearchlightController {
    const hosted = this.renderer?._searchlights;
    if (hosted instanceof SearchlightController) return hosted;
    if (!this._searchlights) this._searchlights = new SearchlightController();
    const dt = this._searchlightLastTime !== null ? clamp(time - this._searchlightLastTime, 0, 0.05) : 0;
    this._searchlightLastTime = time;
    this._searchlights.step({
      props: staticProps,
      units: sim?.units,
      dt,
      level: this.renderer?.perfRelief?.level ?? 0,
      night: this.renderer?._envUniforms?.night ?? 0,
      camX: camera?.targetX ?? 0,
      camZ: camera?.targetZ ?? 0,
      isExplored: (wx, wz) => this._isExplored(sim, wx, wz),
      isVisible: (wx, wz) => this._isVisible(sim, wx, wz),
      canTrack: (u, wx, wz) => {
        const localTeam = this._viewerTeam(sim);
        const ignoreFog = Boolean(this.renderer?.ignoreFog);
        return (
          this._isFriendlyTeam(sim, Number(u.team ?? 0)) ||
          (this._isVisible(sim, wx, wz) &&
            !isEnemyUnitConcealedToViewer(u, sim, localTeam, ignoreFog) &&
            (ignoreFog || getUnitStealthFade(u, sim) <= 0))
        );
      },
      sampleHeight: (wx, wz) => this._sampleHeight(sim, wx, wz),
    });
    return this._searchlights;
  }

  /**
   * One searchlight: a widening volumetric cone (mode 14), a soft elliptical ground pool (mode 15)
   * stretched away from the lamp, the lamp flare, and stateless drifting dust motes in the beam.
   */
  _pushSearchlightBeam(beam: SearchlightBeam, camera: Wave2CameraLike | null, nightAmt: number, clock: number): void {
    const { lampX, lampY, lampZ, endX, endY, endZ, color, intensity, seed } = beam;
    const dx = endX - lampX;
    const dy = endY - lampY;
    const dz = endZ - lampZ;
    // Camera-facing side vector across the beam (same construction as _pushBeamRibbon)
    let sx = 1;
    let sy = 0;
    let sz = 0;
    const v = camera?.view;
    if (v) {
      const fx = -v[2];
      const fy = -v[6];
      const fz = -v[10];
      sx = dy * fz - dz * fy;
      sy = dz * fx - dx * fz;
      sz = dx * fy - dy * fx;
      const len = Math.hypot(sx, sy, sz) || 1;
      sx /= len;
      sy /= len;
      sz /= len;
    }
    const nearW = 0.16;
    const farW = beam.halfWidth * 1.15;
    const beamAlpha = Math.min(0.85, (0.26 + 0.36 * nightAmt) * intensity);
    this._pushFxQuadRaw(
      lampX - sx * nearW,
      lampY - sy * nearW,
      lampZ - sz * nearW,
      lampX + sx * nearW,
      lampY + sy * nearW,
      lampZ + sz * nearW,
      endX + sx * farW,
      endY + sy * farW,
      endZ + sz * farW,
      endX - sx * farW,
      endY - sy * farW,
      endZ - sz * farW,
      color,
      0.9 + 0.5 * nightAmt,
      beamAlpha,
      14.0,
      0,
      seed,
      intensity
    );

    // Ground pool: stretched along the beam by the grazing angle, hot core on the lamp side
    const groundLen = Math.hypot(dx, dz) || 1;
    const ux = dx / groundLen;
    const uz = dz / groundLen;
    const height = Math.max(1.0, lampY - endY);
    const across = beam.poolRadius;
    const along = across * Math.min(2.0, 1.0 + 0.35 * (groundLen / height));
    const py = endY + 0.06;
    const ax = ux * along;
    const az = uz * along;
    const bx = -uz * across;
    const bz = ux * across;
    this._pushFxQuadRaw(
      endX - ax - bx,
      py,
      endZ - az - bz,
      endX + ax - bx,
      py,
      endZ + az - bz,
      endX + ax + bx,
      py,
      endZ + az + bz,
      endX - ax + bx,
      py,
      endZ - az + bz,
      color,
      0.55 + 0.45 * nightAmt,
      Math.min(0.85, (0.24 + 0.34 * nightAmt) * intensity),
      15.0,
      0,
      seed,
      intensity
    );

    this._pushBillboard(lampX, lampY, lampZ, 0.5 * intensity, 0.5 * intensity, camera, color, 2.0, 0.8, 1.0, 0);

    // Dust motes drifting down the beam: positions are a pure function of seed and clock, so no
    // particle state is kept and a paused game freezes them.
    for (let m = 0; m < beam.motes; m++) {
      const h1 = fract(Math.sin(seed * 12.9898 + m * 78.233) * 43758.5453);
      const h2 = fract(Math.sin(seed * 39.3468 + m * 11.135) * 24634.6345);
      const h3 = fract(Math.sin(seed * 73.1564 + m * 52.235) * 12345.6789);
      const t = Math.pow(fract(h1 + clock * (0.035 + 0.05 * h2)), 1.25);
      const wobble = Math.sin(clock * (0.6 + h3) + h2 * 6.2831853) * farW * 0.55 * t;
      const mx = lampX + dx * t + sx * wobble;
      const my = lampY + dy * t + Math.sin(clock * 0.9 + h3 * 6.2831853) * 0.25 * t;
      const mz = lampZ + dz * t + sz * wobble;
      const fade = Math.sin(Math.PI * t) * (0.35 + 0.65 * nightAmt);
      const size = 0.05 + 0.05 * h3;
      this._pushBillboard(mx, my, mz, size, size, camera, color, 1.6, 0.7 * fade, 1.0, 0);
    }
  }

  _pushBillboard(
    cx: number,
    cy: number,
    cz: number,
    hw: number,
    hh: number,
    camera: Wave2CameraLike | null,
    col: Wave2RgbColor,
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

  _pushVerticalColumn(
    cx: number,
    baseY: number,
    cz: number,
    height: number,
    halfW: number,
    camera: Wave2CameraLike | null,
    col: Wave2RgbColor,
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

  _buildCompositeFxGeometry(sim: any, camera: Wave2CameraLike | null, time: number): void {
    const bounds = this._computeCullBounds(camera);
    const { minX, maxX, minZ, maxZ } = bounds;
    const inBounds = (wx: number, wz: number, pad = 14.0): boolean =>
      wx + pad >= minX && wx - pad <= maxX && wz + pad >= minZ && wz - pad <= maxZ;

    const localTeam = this._viewerTeam(sim);
    const ignoreFog = Boolean(this.renderer?.ignoreFog);

    // 1. Persistent terrain tire/tread tracks (Mode 8 — shroud-gated)
    for (let i = 0; i < this._tracks.length; i++) {
      const tr = this._tracks[i];
      if (!inBounds(tr.ax, tr.az, 4.0)) continue;
      if (!this._isExplored(sim, tr.ax, tr.az) && !this._isExplored(sim, tr.bx, tr.bz)) continue;
      const fade = clamp(tr.life / 4.0, 0, 1);
      this._pushGroundLine(tr.ax, tr.ay, tr.az, tr.bx, tr.by, tr.bz, tr.hw, tr.col, 0.0, 0.56 * fade, 8.0, 0);
    }

    // 2. Cryo-Coolant crystalline frost spill, core puddle & sub-zero cold vapor wisps
    const cryoLeaks = sim.hazards?.cryoLeaks?.length
      ? sim.hazards.cryoLeaks
      : sim.map?.cryoLeaks || sim.cryoLeaks || [];
    for (let i = 0; i < cryoLeaks.length; i++) {
      const cl = cryoLeaks[i];
      if (!cl) continue;
      const cx = cl.x ?? cl.wx ?? ((cl.tx ?? 0) + 0.5) * TILE_SIZE;
      const cz = cl.z ?? cl.wz ?? ((cl.tz ?? 0) + 0.5) * TILE_SIZE;
      if (!inBounds(cx, cz) || !this._isExplored(sim, cx, cz)) continue;
      const memCl = getRememberedCryoLeak(sim, cl, localTeam, ignoreFog);
      const vis = this._isVisible(sim, cx, cz);
      const cy = (cl.y ?? this._sampleHeight(sim, cx, cz)) + 0.05;
      const rad = cl.radius ?? 5.5;
      this._pushGroundQuad(
        cx,
        cy,
        cz,
        rad,
        [0.34, 0.9, 1.0],
        memCl.sealed ? 0.14 : 0.36,
        memCl.sealed ? 0.3 : 0.72,
        10.0,
        0
      );
      this._pushGroundQuad(
        cx,
        cy + 0.03,
        cz,
        rad * 0.48,
        [0.68, 0.96, 1.0],
        memCl.sealed ? 0.18 : 0.52,
        memCl.sealed ? 0.25 : 0.65,
        10.0,
        0
      );
      if (memCl.sealed) continue;
      // Drifting low-lying cryogenic cold vapor hugging the ruptured tank
      for (let v = 0; v < 2; v++) {
        const ang = time * 0.45 + v * Math.PI + i * 1.3;
        const vx = cx + Math.cos(ang) * (rad * 0.28);
        const vz = cz + Math.sin(ang) * (rad * 0.28);
        this._pushBillboard(
          vx,
          cy + 0.42 + 0.12 * Math.sin(time * 1.4 + v),
          vz,
          rad * 0.34,
          rad * 0.2,
          camera,
          [0.78, 0.96, 1.0],
          0.32,
          0.18,
          13.0,
          0
        );
      }

      const boilLeft = vis ? cl.steamTimer || cl.flashBoilTimer || 0 : 0;
      if (boilLeft > 0) {
        const boilFade = clamp(boilLeft / 2.0, 0.25, 1.0);
        this._pushGroundQuad(cx, cy + 0.45, cz, rad * 1.15, [0.82, 0.97, 1.0], 0.55, 0.48 * boilFade, 13.0, 0);
        this._pushBillboard(
          cx,
          cy + 1.5,
          cz,
          rad * 0.85,
          rad * 0.55,
          camera,
          [0.84, 0.98, 1.0],
          0.45,
          0.4 * boilFade,
          13.0,
          0
        );
      }
    }

    // 3. Stealth Bio-Park translucent botanical perimeter canopy + rising spores
    const parks = sim.hazards?.stealthParks?.length
      ? sim.hazards.stealthParks
      : sim.map?.stealthParks || sim.stealthParks || [];
    for (let i = 0; i < parks.length; i++) {
      const pk = parks[i];
      if (!pk) continue;
      const px = pk.x ?? pk.wx ?? ((pk.tx ?? 0) + 0.5) * TILE_SIZE;
      const pz = pk.z ?? pk.wz ?? ((pk.tz ?? 0) + 0.5) * TILE_SIZE;
      if (!inBounds(px, pz) || !this._isExplored(sim, px, pz)) continue;
      const py = (pk.y ?? this._sampleHeight(sim, px, pz)) + 0.1;
      const rad = pk.radius ?? 7.0;
      const breath = 0.97 + 0.03 * Math.sin(time * 1.4 + i);
      // Muted canopy perimeter: the park's extent matters for stealth, but it should read as foliage, not neon
      this._pushGroundQuad(px, py, pz, rad * breath, [0.3, 0.6, 0.47], 0.18, 0.34, 11.0, 0);
      for (let m = 0; m < 4; m++) {
        const ang = time * 0.55 + (m * Math.PI) / 2 + i * 1.1;
        const rOrbit = rad * (0.42 + 0.3 * ((m % 2) * 0.7));
        const mx = px + Math.cos(ang) * rOrbit;
        const mz = pz + Math.sin(ang) * rOrbit;
        const my = py + 0.45 + ((time * 0.65 + m * 0.9) % 1.8);
        this._pushBillboard(mx, my, mz, 0.2, 0.2, camera, [0.36, 0.98, 0.72], 1.35, 0.72, 1.0, 0);
      }
    }

    // 4. Geothermal Vents & Geo-Tap thermal aura / geyser plumes
    const geoVents = sim.hazards?.geoVents?.length ? sim.hazards.geoVents : sim.map?.geoVents || sim.geoVents || [];
    for (let i = 0; i < geoVents.length; i++) {
      const gv = geoVents[i];
      if (!gv) continue;
      const gx = gv.x ?? gv.wx ?? ((gv.tx ?? 0) + 0.5) * TILE_SIZE;
      const gz = gv.z ?? gv.wz ?? ((gv.tz ?? 0) + 0.5) * TILE_SIZE;
      if (!inBounds(gx, gz) || !this._isExplored(sim, gx, gz)) continue;
      const gy = (gv.y ?? this._sampleHeight(sim, gx, gz)) + 0.08;
      const vis = this._isVisible(sim, gx, gz);
      const memGv = getRememberedGeoVent(sim, gv, localTeam, ignoreFog);
      const erupting = vis && Boolean(gv.erupting || (gv.eruptionDurationLeft ?? 0) > 0);
      const imminent = vis && !memGv.suppressed && (gv.eruptionTimer ?? 99) <= 3.0;

      if (erupting) {
        this._pushGroundQuad(gx, gy + 0.05, gz, gv.radius ?? 5.0, [1.0, 0.48, 0.14], 1.9, 0.65, 3.0, 0);
        this._pushVerticalColumn(gx, gy, gz, 11.0, 1.35, camera, [1.0, 0.64, 0.24], 2.1, 0.62, 0);
        this._pushVerticalColumn(gx, gy, gz, 12.5, 0.55, camera, [0.72, 0.98, 1.0], 2.4, 0.78, 0);
      } else if (imminent) {
        const warnPulse = 0.55 + 0.45 * Math.sin(time * 12.0);
        this._pushGroundQuad(gx, gy + 0.05, gz, (gv.radius ?? 5.0) * warnPulse, [1.0, 0.58, 0.16], 1.8, 0.72, 3.0, 0);
      } else if (memGv.suppressed) {
        this._pushGroundQuad(gx, gy + 0.05, gz, 2.4, PALETTE.vitrix.voltaicMid, 1.15, 0.26, 1.0, 0);
      }
    }

    // 5. Street Transformer EMP arcs
    const transformers = sim.hazards?.streetTransformers?.length
      ? sim.hazards.streetTransformers
      : sim.map?.streetTransformers || sim.streetTransformers || [];
    for (let i = 0; i < transformers.length; i++) {
      const tr = transformers[i];
      if (!tr) continue;
      const tx = tr.x ?? tr.wx ?? ((tr.tx ?? 0) + 0.5) * TILE_SIZE;
      const tz = tr.z ?? tr.wz ?? ((tr.tz ?? 0) + 0.5) * TILE_SIZE;
      if (!inBounds(tx, tz) || !this._isVisible(sim, tx, tz)) continue;
      const ty = (tr.y ?? this._sampleHeight(sim, tx, tz)) + 1.1;
      const blown = Boolean(tr.destroyed || (tr.hp !== undefined && tr.hp <= 0) || (tr.empTimer || 0) > 0);
      if (blown) {
        const pulse = (time * 1.8 + i * 0.3) % 1.0;
        this._pushGroundQuad(
          tx,
          ty - 0.98,
          tz,
          1.2 + pulse * 5.2,
          [0.36, 0.94, 1.0],
          2.1,
          (1.0 - pulse) * 0.82,
          3.0,
          0
        );
        for (let k = 0; k < 3; k++) {
          const ang = time * 9.0 + k * 2.09 + i;
          const ex = tx + Math.cos(ang) * 3.4;
          const ez = tz + Math.sin(ang) * 3.4;
          this._pushBeamRibbon(tx, ty, tz, ex, ty - 0.6, ez, 0.14, camera, [0.58, 0.96, 1.0], 2.3, 0.92, 12.0, 0);
        }
      }
    }

    // 6. Sleeper Ambush reveal ring pulse & Buildings (Wonder Beacon, Geo-Tap glow)
    const sleepers = sim.sleepers?.sleepers || sim.sleepers?.pods || sim.sleepers?.items || [];
    for (let i = 0; i < sleepers.length; i++) {
      const sp = sleepers[i];
      if (!sp || sp.hp <= 0) continue;
      const sx = sp.x ?? sp.wx ?? ((sp.tx ?? 0) + 0.5) * TILE_SIZE;
      const sz = sp.z ?? sp.wz ?? ((sp.tz ?? 0) + 0.5) * TILE_SIZE;
      if (!inBounds(sx, sz)) continue;
      const isFriendly = this._isFriendlyTeam(sim, sp.team);
      if (
        !isFriendly &&
        (!this._isVisible(sim, sx, sz) || isEnemySleeperHiddenToViewer(sp, sim, localTeam, ignoreFog))
      ) {
        continue;
      }
      const exposed = (sp.exposedTimer || 0) > 0 || sp.state === 'sprung' || sp.sprung;
      if (!isFriendly && !exposed) continue;

      const sy = (sp.y ?? this._sampleHeight(sim, sx, sz)) + 0.12;
      if (exposed) {
        const ringPhase = (time * 1.4 + i * 0.25) % 1.0;
        const maxR = sp.triggerRadius || 7.5;
        this._pushGroundQuad(
          sx,
          sy,
          sz,
          maxR * (0.25 + 0.75 * ringPhase),
          [1.0, 0.34, 0.24],
          2.1,
          (1.0 - ringPhase) * 0.92,
          3.0,
          1
        );
        this._pushGroundQuad(sx, sy + 0.04, sz, 2.2, [0.36, 0.94, 1.0], 2.0, 0.85, 3.0, 1);
      } else {
        const pulse = 0.78 + 0.22 * Math.sin(time * 3.4 + i);
        this._pushGroundQuad(
          sx,
          sy,
          sz,
          (sp.triggerRadius || 7.5) * 0.36 * pulse,
          [0.22, 0.92, 0.74],
          1.4,
          0.45,
          3.0,
          0
        );
      }
    }

    const buildings = sim.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0) continue;
      const bx = b.x ?? ((b.tx ?? 0) + (b.w ?? 2) * 0.5) * TILE_SIZE;
      const bz = b.z ?? ((b.tz ?? 0) + (b.h ?? 2) * 0.5) * TILE_SIZE;
      if (!inBounds(bx, bz) || !this._isExplored(sim, bx, bz)) continue;
      const by = (b.y ?? this._sampleHeight(sim, bx, bz)) + 0.14;

      if (b.type === 'wonder' && (b.buildProgress ?? 1) >= 0.99) {
        const stage = clamp(b.wonderStage ?? b.stage ?? 1, 1, 3);
        const tCol = this._getTeamColors(sim, b.team).secondary;
        const pulse = 0.8 + 0.2 * Math.sin(time * (2.5 + stage));
        const beamH = 10.0 + stage * 11.5;
        this._pushGroundQuad(bx, by, bz, (3.2 + stage * 1.1) * pulse, tCol, 1.7 + stage * 0.25, 0.78, 3.0, 0);
        this._pushVerticalColumn(
          bx,
          by + 2.2,
          bz,
          beamH,
          (0.45 + stage * 0.24) * pulse,
          camera,
          tCol,
          2.0,
          0.44 + stage * 0.12,
          0
        );
        this._pushVerticalColumn(bx, by + 2.2, bz, beamH, 0.24, camera, [1.0, 0.97, 0.84], 2.3, 0.74, 0);
      } else if (b.type === 'geotap' && (b.buildProgress ?? 1) >= 0.99 && !b.poweredOff) {
        const spin = (time * 3.8) % (Math.PI * 2);
        const r = 1.25;
        this._pushGroundLine(
          bx - Math.cos(spin) * r,
          by + 1.8,
          bz - Math.sin(spin) * r,
          bx + Math.cos(spin) * r,
          by + 1.8,
          bz + Math.sin(spin) * r,
          0.14,
          PALETTE.vitrix.voltaicCore,
          1.8,
          0.65,
          0.0,
          0
        );
      } else if (b.type === 'sleeper') {
        const isFriendly = this._isFriendlyTeam(sim, b.team);
        if (
          !isFriendly &&
          (!this._isVisible(sim, bx, bz) || isEnemySleeperHiddenToViewer(b, sim, localTeam, ignoreFog))
        ) {
          continue;
        }
        const exposed = (b.exposedTimer || 0) > 0 || b.state === 'sprung' || b.sprung;
        if (isFriendly || exposed) {
          const ringPhase = (time * 1.4 + i) % 1.0;
          const col = exposed ? [1.0, 0.34, 0.24] : [0.22, 0.92, 0.74];
          this._pushGroundQuad(
            bx,
            by,
            bz,
            exposed ? 2.0 + ringPhase * 5.2 : 2.6,
            col,
            1.8,
            exposed ? (1.0 - ringPhase) * 0.85 : 0.45,
            3.0,
            0
          );
        }
      }
    }

    // 7. Units: Ripple Wakes, Veterancy Chevrons, Concealed Silhouette Fade, Tow-Rig Tether, Leviathan Halo
    const units = sim.units || [];
    let unitById: Map<string | number, any>;
    if (sim.unitById && typeof sim.unitById.get === 'function') {
      unitById = sim.unitById;
    } else {
      unitById = this._unitByIdScratch;
      unitById.clear();
      for (let i = 0; i < units.length; i++) {
        if (units[i]?.id != null) unitById.set(units[i].id, units[i]);
      }
    }

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || (u.hp !== undefined && u.hp <= 0)) continue;
      const ux = u.x ?? 0;
      const uz = u.z ?? 0;
      if (!inBounds(ux, uz)) continue;
      const isFriendly = this._isFriendlyTeam(sim, u.team);
      if (!isFriendly && !this._isVisible(sim, ux, uz)) continue;

      const stealthFade = getUnitStealthFade(u, sim);
      if (
        !isFriendly &&
        (isEnemyUnitConcealedToViewer(u, sim, localTeam, ignoreFog) || (!ignoreFog && stealthFade > 0.1))
      ) {
        continue;
      }

      const uy = u.y ?? this._sampleHeight(sim, ux, uz);
      const rad = u.radius ?? 0.75;
      const biome = this._getBiomeAt(sim, ux, uz);
      const isHover = Boolean(u.movementClass === 'hover' || u.type === 'skimmer' || u.maglev);

      // Ripple wake rings under shallow-ford ground units and hovering skimmers
      if (
        !u.flying &&
        (biome === BIOME_ID.FORD || (isHover && (biome === BIOME_ID.WATER || biome === BIOME_ID.SEEP)))
      ) {
        const wakePhase = (time * 1.6 + i * 0.37) % 1.0;
        const wakeR = rad * (0.9 + wakePhase * 1.45);
        this._pushGroundQuad(ux, uy + 0.08, uz, wakeR, [0.76, 0.98, 0.96], 1.25, (1.0 - wakePhase) * 0.68, 3.0, 0);
      }

      // Concealed Bio-Park holographic silhouette fade ring for friendly units
      if (stealthFade > 0.1) {
        const shimmer = 0.65 + 0.35 * Math.sin(time * 5.0 + i);
        this._pushGroundQuad(ux, uy + 0.12, uz, rad * 1.28, [0.24, 0.94, 0.7], 1.6, 0.56 * shimmer, 3.0, 0);
        this._pushBillboard(
          ux,
          uy + 0.85,
          uz,
          rad * 0.85,
          rad * 0.85,
          camera,
          [0.22, 0.9, 0.68],
          1.2,
          0.32 * shimmer,
          11.0,
          0
        );
      }

      // Veterancy gold/chrome chevron trim markers (vetRank >= 1)
      const vet = getUnitVeterancyStyle(u);
      if (vet.vetRank >= 1 && vet.chevronColor) {
        const chevCol = vet.chevronColor;
        const chevY = uy + (u.flying ? 2.2 : 1.35);
        const chevCount = vet.vetRank >= 2 ? 2 : 1;
        for (let c = 0; c < chevCount; c++) {
          const cy = chevY + c * 0.22;
          const w = 0.22;
          const h = 0.14;
          this._pushBeamRibbon(
            ux - w,
            cy - h * 0.5,
            uz,
            ux,
            cy + h * 0.5,
            uz,
            0.045,
            camera,
            chevCol,
            1.85,
            0.92,
            0.0,
            1
          );
          this._pushBeamRibbon(
            ux,
            cy + h * 0.5,
            uz,
            ux + w,
            cy - h * 0.5,
            uz,
            0.045,
            camera,
            chevCol,
            1.85,
            0.92,
            0.0,
            1
          );
        }
      }

      // Leviathan subtle bioluminescent illumination field & drifting light motes
      if (u.type === 'leviathan' || u.isLeviathan) {
        const auraR = u.auraRadius ?? 11.5;
        const fieldCol = isFriendly ? [0.1, 0.9, 0.95] : [0.48, 0.42, 1.0];
        const coreCol = isFriendly ? [0.45, 1.0, 0.92] : [0.68, 0.58, 1.0];
        const shimmer = 0.985 + 0.015 * Math.sin(time * 1.6 + i);
        const leviNight = clamp(sim.weather?.nightAmount ?? (sim.map?.forceNight ? 1.0 : 0.0), 0, 1);
        const fieldAlpha = 0.24 + leviNight * 0.08;
        const coreAlpha = 0.28 + leviNight * 0.08;

        this._pushGroundQuad(ux, uy + 0.12, uz, auraR * shimmer, fieldCol, 1.15, fieldAlpha, 4.0, 0);
        this._pushGroundQuad(ux, uy + 0.14, uz, rad * 1.9, coreCol, 1.3, coreAlpha, 1.0, 0);

        for (let m = 0; m < 6; m++) {
          const seed = (Number(u.id) || i + 1) * 0.73 + m * 1.0472;
          const lifePhase = (time * (0.28 + (m % 3) * 0.07) + hash01(seed)) % 1;
          const ang = seed + time * (0.34 + (m % 2) * 0.12) * (m % 2 === 0 ? 1 : -1);
          const orbitR = lerp(rad * 1.1, auraR * 0.58, hash01(seed * 3.1));
          const mx = ux + Math.cos(ang) * orbitR;
          const mz = uz + Math.sin(ang) * orbitR;
          const my = uy + lerp(0.35, 2.15, lifePhase);
          const fadeEnv = Math.sin(lifePhase * Math.PI);
          const mSize = 0.18 + hash01(seed * 5.7) * 0.12;
          const mAlpha = (0.36 + hash01(seed * 2.3) * 0.16) * fadeEnv;
          this._pushBillboard(mx, my, mz, mSize, mSize, camera, coreCol, 1.35, mAlpha, 1.0, 0);
        }
      }

      // Tow-Rig magnetic tether beam
      if (u.type === 'towrig' || u.isTowRig) {
        let target: { x?: number; wx?: number; y?: number; wy?: number; z?: number; wz?: number } | null | undefined =
          u.towTarget || (u.towTargetId != null ? unitById.get(u.towTargetId) : null) || u.tetherPos;
        if (!target && u.towingTargetId != null) {
          if (u.towingTargetKind === 'wreck') {
            target =
              ((sim.wreckage as Array<{ id: number; x?: number; y?: number; z?: number }> | undefined) || []).find(
                (w) => w && w.id === u.towingTargetId
              ) || null;
          } else if (u.towingTargetKind === 'hulk') {
            target =
              (
                (sim.disasters?.crashedHulks as
                  | Array<{
                      id: number;
                      x?: number;
                      wx?: number;
                      y?: number;
                      wy?: number;
                      z?: number;
                      wz?: number;
                      scrapped?: boolean;
                    }>
                  | undefined) || []
              ).find((h) => h && h.id === u.towingTargetId && !h.scrapped) || null;
          } else {
            target = unitById.get(u.towingTargetId) || null;
          }
        }
        const tx = target?.x ?? target?.wx;
        const tz = target?.z ?? target?.wz;
        if (target && tx !== undefined && tz !== undefined) {
          const ty = (target.y ?? target.wy ?? this._sampleHeight(sim, tx, tz)) + 0.55;
          const sx = ux - Math.sin(u.yaw ?? 0) * (rad * 0.85);
          const sz = uz - Math.cos(u.yaw ?? 0) * (rad * 0.85);
          const sy = uy + 0.75;
          const ink = this.renderer?.inkColor || PALETTE.ink;
          this._pushBeamRibbon(sx, sy, sz, tx, ty, tz, 0.14, camera, ink, 0.0, 0.8, 0.0, 0);
          this._pushBeamRibbon(sx, sy, sz, tx, ty, tz, 0.08, camera, PALETTE.vitrix.voltaicCore, 2.1, 0.94, 0.0, 0);
          // Helical pulsing node midway along magnetic tether
          const mx = lerp(sx, tx, 0.5 + 0.35 * Math.sin(time * 7.5));
          const my = lerp(sy, ty, 0.5 + 0.35 * Math.sin(time * 7.5));
          const mz = lerp(sz, tz, 0.5 + 0.35 * Math.sin(time * 7.5));
          this._pushBillboard(mx, my, mz, 0.32, 0.32, camera, getPalette().fx.gold, 2.0, 0.9, 1.0, 0);
          this._pushGroundQuad(tx, ty - 0.4, tz, 1.15, PALETTE.vitrix.voltaicMid, 1.7, 0.78, 3.0, 0);
        }
      }
    }

    // 8. Logistics Drones thruster contrails
    const drones = sim.strategy?.logisticsDrones || sim.logisticsDrones || [];
    for (let i = 0; i < drones.length; i++) {
      const d = drones[i];
      if (!d) continue;
      const dx = d.x ?? 0;
      const dz = d.z ?? 0;
      if (!inBounds(dx, dz) || !this._isVisible(sim, dx, dz)) continue;
      const dy = d.y ?? this._sampleHeight(sim, dx, dz) + 2.9;
      const yaw = d.yaw ?? 0;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      this._pushBeamRibbon(
        dx - fx * 0.16,
        dy,
        dz - fz * 0.16,
        dx - fx * 0.85,
        dy - 0.04,
        dz - fz * 0.85,
        0.032,
        camera,
        PALETTE.vitrix.voltaicCore,
        1.5,
        0.44,
        0.0,
        0
      );
    }

    // 9. Neon Catenary Cables between urban towers
    const nightAmt = clamp(
      this.renderer?._envUniforms?.night ?? sim.weather?.nightAmount ?? (sim.map?.forceNight ? 1.0 : 0.0),
      0,
      1
    );
    const precipAmt = clamp(sim.weather?.precipIntensity ?? 0, 0, 1);
    const snowAmt = clamp(this.renderer?._envUniforms?.snow ?? sim.weather?.snowDepth ?? 0, 0, 1);
    for (let i = 0; i < this._catenaries.length; i++) {
      const cat = this._catenaries[i];
      const mx = (cat.ax + cat.bx) * 0.5;
      const mz = (cat.az + cat.bz) * 0.5;
      if (!inBounds(mx, mz, 12.0) || !this._isExplored(sim, mx, mz)) continue;

      const segs = 6;
      const sway = Math.sin(time * 1.8 + cat.seed) * 0.08;
      let px = cat.ax,
        py = cat.ay,
        pz = cat.az;
      for (let s = 1; s <= segs; s++) {
        const f = s / segs;
        const drop = cat.sag * 4.0 * f * (1.0 - f);
        const nx = lerp(cat.ax, cat.bx, f) + sway * Math.sin(f * Math.PI);
        const ny = lerp(cat.ay, cat.by, f) - drop;
        const nz = lerp(cat.az, cat.bz, f);
        this._pushBeamRibbon(
          px,
          py,
          pz,
          nx,
          ny,
          nz,
          0.045,
          camera,
          this.renderer?.inkColor || PALETTE.ink,
          0.0,
          0.78,
          0.0,
          0
        );
        if (s === 2 || s === 4) {
          this._pushBillboard(
            nx,
            ny - 0.08,
            nz,
            0.16,
            0.16,
            camera,
            cat.color,
            1.4 + nightAmt * 1.1,
            0.65 + nightAmt * 0.32,
            1.0,
            0
          );
        }
        px = nx;
        py = ny;
        pz = nz;
      }
    }

    // 10. Clear-Daytime World-Grid Sunbeam Shafts aligned with actual sunDir (suppressed at night / rain / snow / storms)
    const disasterEnv = this.renderer?._envUniforms;
    const clearSky =
      clamp(1.0 - nightAmt / 0.32, 0, 1) *
      clamp(1.0 - precipAmt / 0.18, 0, 1) *
      clamp(1.0 - snowAmt / 0.3, 0, 1) *
      (disasterEnv && ((disasterEnv.ionStorm ?? 0) > 0.1 || (disasterEnv.disasterReentry ?? 0) > 0.1) ? 0 : 1);
    if (clearSky > 0.05) {
      const cx = camera?.targetX ?? WORLD_SIZE * 0.5;
      const cz = camera?.targetZ ?? WORLD_SIZE * 0.5;
      const sunCol: Wave2RgbColor = [1.0, 0.95, 0.78];
      const shaftAlpha = 0.036 * clearSky;
      const sDir = this.renderer?.sunDir;
      const sunOffX = (sDir ? sDir[0] : 0.65) * 28.0;
      const sunOffY = Math.max(14.0, (sDir ? sDir[1] : 0.68) * 32.0);
      const sunOffZ = (sDir ? sDir[2] : 0.34) * 28.0;
      const gridStep = 48.0;
      const gx0 = Math.floor((cx - 48.0) / gridStep);
      const gz0 = Math.floor((cz - 48.0) / gridStep);
      let emittedShafts = 0;
      for (let gz = gz0; gz <= gz0 + 2 && emittedShafts < 4; gz++) {
        for (let gx = gx0; gx <= gx0 + 2 && emittedShafts < 4; gx++) {
          const seed = gx * 73.1 + gz * 137.3;
          if (hash01(seed + 5.9) < 0.42) continue;
          const bx = gx * gridStep + (hash01(seed + 1.1) * 0.68 + 0.16) * gridStep;
          const bz = gz * gridStep + (hash01(seed + 2.7) * 0.68 + 0.16) * gridStep;
          if (!inBounds(bx, bz, 4.0) || !this._isExplored(sim, bx, bz)) continue;
          const by = this._sampleHeight(sim, bx, bz);
          const tx = bx + sunOffX;
          const ty = by + sunOffY;
          const tz = bz + sunOffZ;
          this._pushBeamRibbon(
            tx,
            ty,
            tz,
            bx,
            by,
            bz,
            3.8 + hash01(seed + 4.3) * 1.4,
            camera,
            sunCol,
            0.35,
            shaftAlpha,
            9.0,
            0
          );
          emittedShafts++;
        }
      }
    }

    // 10b. Tunnel & Edge-Portal Dark-Depth Recesses, Light-Curtains & Caution Beacons
    const mapObj = sim?.map as
      | {
          tunnels?: Array<Record<string, any>>;
          edgePortals?: Array<Record<string, any>>;
          waterfalls?: Array<Record<string, any>>;
          sluices?: Array<Record<string, any>>;
          sluiceGates?: Array<Record<string, any>>;
          vignettes?: Array<Record<string, any>>;
          props?: Array<Record<string, any>>;
        }
      | null
      | undefined;
    const tunnels = Array.isArray(mapObj?.tunnels) ? mapObj.tunnels : [];
    for (let i = 0; i < tunnels.length; i++) {
      const tun = tunnels[i];
      if (!tun) continue;
      const ax = typeof tun.ax === 'number' ? (tun.ax + 0.5) * TILE_SIZE : typeof tun.x === 'number' ? tun.x : null;
      const az = typeof tun.az === 'number' ? (tun.az + 0.5) * TILE_SIZE : typeof tun.z === 'number' ? tun.z : null;
      const bx = typeof tun.bx === 'number' ? (tun.bx + 0.5) * TILE_SIZE : null;
      const bz = typeof tun.bz === 'number' ? (tun.bz + 0.5) * TILE_SIZE : null;

      let dirX = typeof tun.yaw === 'number' ? Math.sin(tun.yaw) : 0;
      let dirZ = typeof tun.yaw === 'number' ? Math.cos(tun.yaw) : 1;
      if (ax !== null && az !== null && bx !== null && bz !== null) {
        const dx = bx - ax;
        const dz = bz - az;
        const dLen = Math.hypot(dx, dz);
        if (dLen > 0.01) {
          dirX = dx / dLen;
          dirZ = dz / dLen;
        }
      }
      const perpX = -dirZ;
      const perpZ = dirX;
      const portalEnds: Array<[number | null, number | null, number, number]> = [
        [ax, az, -dirX, -dirZ],
        [bx, bz, dirX, dirZ],
      ];

      for (let e = 0; e < portalEnds.length; e++) {
        const [px, pz, outX, outZ] = portalEnds[e];
        if (px === null || pz === null) continue;
        if (!inBounds(px, pz, 12.0) || !this._isExplored(sim, px, pz)) continue;
        const py = this._sampleHeight(sim, px, pz);
        // Recessed shadow threshold
        this._pushGroundQuad(px - outX * 0.45, py + 0.08, pz - outZ * 0.45, 2.0, [0.03, 0.04, 0.07], 0.0, 0.68, 1.0, 0);
        // Dark-depth vertical recess curtain across tunnel mouth
        this._pushFxQuad(
          [px - perpX * 1.45, py + 0.04, pz - perpZ * 1.45],
          [px + perpX * 1.45, py + 0.04, pz + perpZ * 1.45],
          [px + perpX * 1.45, py + 2.45, pz + perpZ * 1.45],
          [px - perpX * 1.45, py + 2.45, pz - perpZ * 1.45],
          [0.03, 0.04, 0.07],
          0.0,
          0.74,
          6.0,
          0
        );
        // Warm sodium light-curtain spilling out of tunnel portal
        this._pushFxQuad(
          [px - perpX * 1.25, py + 0.14, pz - perpZ * 1.25],
          [px + perpX * 1.25, py + 0.14, pz + perpZ * 1.25],
          [px + outX * 2.4 + perpX * 1.55, py + 0.1, pz + outZ * 2.4 + perpZ * 1.55],
          [px + outX * 2.4 - perpX * 1.55, py + 0.1, pz + outZ * 2.4 - perpZ * 1.55],
          [1.0, 0.66, 0.22],
          1.35,
          0.22 + nightAmt * 0.22,
          9.0,
          0
        );
        // Flanking amber caution beacons
        for (const side of [-1, 1] as const) {
          const pulse = 0.52 + 0.48 * Math.sin(time * 4.8 + i * 1.9 + side * Math.PI);
          this._pushBillboard(
            px + perpX * 1.55 * side,
            py + 2.25,
            pz + perpZ * 1.55 * side,
            0.34,
            0.34,
            camera,
            [1.0, 0.58, 0.14],
            2.1,
            0.86 * pulse,
            1.0,
            0
          );
        }
      }
    }

    const edgePortals = Array.isArray(mapObj?.edgePortals) ? mapObj.edgePortals : [];
    for (let i = 0; i < edgePortals.length; i++) {
      const ep = edgePortals[i];
      if (!ep) continue;
      const px = typeof ep.x === 'number' ? ep.x : typeof ep.tx === 'number' ? (ep.tx + 0.5) * TILE_SIZE : null;
      const pz = typeof ep.z === 'number' ? ep.z : typeof ep.tz === 'number' ? (ep.tz + 0.5) * TILE_SIZE : null;
      if (px === null || pz === null) continue;
      if (!inBounds(px, pz, 12.0) || !this._isExplored(sim, px, pz)) continue;
      const yaw = typeof ep.yaw === 'number' ? ep.yaw : 0;
      const fwdX = Math.sin(yaw);
      const fwdZ = Math.cos(yaw);
      const perpX = Math.cos(yaw);
      const perpZ = -Math.sin(yaw);
      const py = this._sampleHeight(sim, px, pz);

      this._pushGroundQuad(px, py + 0.08, pz, 2.2, [0.04, 0.05, 0.09], 0.0, 0.64, 1.0, 0);
      this._pushFxQuad(
        [px - perpX * 1.7, py + 0.08, pz - perpZ * 1.7],
        [px + perpX * 1.7, py + 0.08, pz + perpZ * 1.7],
        [px + perpX * 1.7, py + 2.9, pz + perpZ * 1.7],
        [px - perpX * 1.7, py + 2.9, pz - perpZ * 1.7],
        [0.04, 0.05, 0.1],
        0.0,
        0.68,
        6.0,
        0
      );
      // Translucent cyan-violet portal light-curtain
      this._pushFxQuad(
        [px - perpX * 1.55, py + 0.18, pz - perpZ * 1.55],
        [px + perpX * 1.55, py + 0.18, pz + perpZ * 1.55],
        [px + perpX * 1.55, py + 2.85, pz + perpZ * 1.55],
        [px - perpX * 1.55, py + 2.85, pz - perpZ * 1.55],
        [0.34, 0.88, 1.0],
        1.45,
        0.28 + nightAmt * 0.24,
        6.0,
        0
      );
      this._pushBeamRibbon(
        px,
        py + 0.14,
        pz,
        px + fwdX * 3.2,
        py + 0.1,
        pz + fwdZ * 3.2,
        1.65,
        camera,
        [0.64, 0.36, 1.0],
        1.3,
        0.2 + nightAmt * 0.2,
        9.0,
        0
      );
      for (const side of [-1, 1] as const) {
        const pulse = 0.55 + 0.45 * Math.sin(time * 5.2 + i * 2.1 + side * Math.PI);
        const beaconCol: Wave2RgbColor = side > 0 ? [0.36, 0.94, 1.0] : [1.0, 0.36, 0.72];
        this._pushBillboard(
          px + perpX * 1.8 * side,
          py + 2.55,
          pz + perpZ * 1.8 * side,
          0.36,
          0.36,
          camera,
          beaconCol,
          2.1,
          0.88 * pulse,
          1.0,
          0
        );
      }
    }

    // 10c. Searchlight beams, dust and ground pools (render/searchlights.ts) & Shimmering Mist Halos on Waterfall/Sluice Sites
    const staticProps = Array.isArray(this.renderer?.staticProps)
      ? this.renderer.staticProps
      : Array.isArray(mapObj?.props)
        ? mapObj.props
        : [];
    let mistIdx = 0;
    const emitMistHalo = (wx: number, wz: number, wyOpt?: number, radOpt?: number): void => {
      if (!inBounds(wx, wz, 14.0) || !this._isExplored(sim, wx, wz)) return;
      const wy = wyOpt ?? this._sampleHeight(sim, wx, wz);
      const rad = radOpt ?? 3.8;
      const pulse = 0.94 + 0.06 * Math.sin(time * 1.8 + mistIdx);
      this._pushGroundQuad(wx, wy + 0.16, wz, rad * pulse, [0.74, 0.95, 1.0], 0.5, 0.24, 13.0, 0);
      this._pushBillboard(
        wx + Math.sin(time * 0.9 + mistIdx) * 0.38,
        wy + 0.95,
        wz + Math.cos(time * 0.8 + mistIdx) * 0.38,
        rad * 0.72,
        rad * 0.46,
        camera,
        [0.84, 0.98, 1.0],
        0.4,
        0.18,
        13.0,
        0
      );
      mistIdx++;
    };

    if (this._fxPropsRef !== staticProps || this._fxPropsLen !== staticProps.length) {
      this._fxPropsRef = staticProps;
      this._fxPropsLen = staticProps.length;
      const mists: any[] = [];
      for (let i = 0; i < staticProps.length; i++) {
        const p = staticProps[i];
        if (!p) continue;
        const lower = String(p.type || '').toLowerCase();
        if (
          lower.includes('sluice') ||
          lower.includes('waterfall') ||
          lower.includes('spillway') ||
          lower.includes('weir')
        ) {
          mists.push(p);
        }
      }
      this._mistProps = mists;
    }

    // Searchlights: the host renderer steps the controller once per frame before gathering point
    // lights (so pools light the ground); standalone, this pass steps its own copy.
    const slCtl = this._resolveSearchlights(sim, staticProps, camera, time);
    const slClock = slCtl.clock;
    for (let i = 0; i < slCtl.beams.length; i++) {
      const beam = slCtl.beams[i];
      if (!inBounds(beam.lampX, beam.lampZ, 28.0)) continue;
      this._pushSearchlightBeam(beam, camera, nightAmt, slClock);
    }

    for (let i = 0; i < this._mistProps.length; i++) {
      const p = this._mistProps[i];
      if (!p || p.state === 'destroyed') continue;
      const px = p.x ?? ((p.tx ?? 0) + 0.5) * TILE_SIZE;
      const pz = p.z ?? ((p.tz ?? 0) + 0.5) * TILE_SIZE;
      emitMistHalo(px, pz, p.y, 3.6 * (p.scale ?? 1.0));
    }

    for (const siteList of [mapObj?.waterfalls, mapObj?.sluices, mapObj?.sluiceGates]) {
      if (!Array.isArray(siteList)) continue;
      for (let i = 0; i < siteList.length; i++) {
        const s = siteList[i];
        if (!s) continue;
        const sx = s.x ?? s.wx ?? (typeof s.tx === 'number' ? (s.tx + 0.5) * TILE_SIZE : null);
        const sz = s.z ?? s.wz ?? (typeof s.tz === 'number' ? (s.tz + 0.5) * TILE_SIZE : null);
        if (sx === null || sz === null) continue;
        emitMistHalo(sx, sz, s.y, s.radius);
      }
    }
    if (Array.isArray(mapObj?.vignettes)) {
      for (let i = 0; i < mapObj.vignettes.length; i++) {
        const v = mapObj.vignettes[i];
        if (!v) continue;
        const kind = String(v.kind || v.type || '').toLowerCase();
        if (!kind.includes('waterfall') && !kind.includes('sluice') && !kind.includes('spillway')) continue;
        const vx = v.x ?? v.cx ?? v.wx ?? (typeof v.tx === 'number' ? (v.tx + 0.5) * TILE_SIZE : null);
        const vz = v.z ?? v.cz ?? v.wz ?? (typeof v.tz === 'number' ? (v.tz + 0.5) * TILE_SIZE : null);
        if (vx === null || vz === null) continue;
        emitMistHalo(vx, vz, v.y, v.radius);
      }
    }

    // 11. Pooled Wave 2 Particles
    for (let i = 0; i < this._particles.length; i++) {
      const p = this._particles[i];
      if (!inBounds(p.x, p.z)) continue;
      const prog = clamp(1.0 - p.life / Math.max(0.01, p.maxLife), 0, 1);
      const fade = clamp((1.0 - prog) * Math.min(1.0, prog * 4.0 + 0.4), 0, 1);
      const sz = lerp(p.size, p.endSize, prog);
      this._pushBillboard(p.x, p.y, p.z, sz, sz, camera, p.col, p.emissive, p.alpha * fade, p.mode, 0);
    }
  }

  _drawAegisHexDomes(sim: any, vp: Float32Array | null, camera: Wave2CameraLike | null, time: number): void {
    const gl = this.gl;
    const prog = this.programs.wave2HexDome;
    if (!gl || !prog || !this._domeMesh?.vao) return;

    const bounds = this._computeCullBounds(camera);
    const buildings = sim?.buildings || [];
    const domes = (this._domeActive ??= []);
    const domePool = (this._domePool ??= []);
    domes.length = 0;
    let poolIdx = 0;

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0 || b.type !== 'aegis_dome') continue;
      if ((b.buildProgress ?? 1) < 0.99 || b.poweredOff) continue;
      const shieldHp = b.shieldHp ?? b.aegisShield ?? 1400;
      const maxShieldHp = Math.max(1, b.maxShieldHp ?? b.shieldMaxHp ?? 1400);
      if (shieldHp <= 0) continue;

      const bx = b.x ?? ((b.tx ?? 0) + (b.w ?? 2) * 0.5) * TILE_SIZE;
      const bz = b.z ?? ((b.tz ?? 0) + (b.h ?? 2) * 0.5) * TILE_SIZE;
      const rad = b.shieldRadius ?? b.radius ?? 14.0;
      if (bx + rad < bounds.minX || bx - rad > bounds.maxX || bz + rad < bounds.minZ || bz - rad > bounds.maxZ) {
        continue;
      }
      if (!this._isExplored(sim, bx, bz)) continue;
      let entry = domePool[poolIdx];
      const col = this._getTeamColors(sim, b.team).secondary;
      if (!entry) {
        entry = { wx: 0, wy: 0, wz: 0, radius: 0, ratio: 0, hitPulse: 0, color: col };
        domePool[poolIdx] = entry;
      }
      poolIdx++;
      entry.wx = bx;
      entry.wy = (b.y ?? this._sampleHeight(sim, bx, bz)) - 0.25;
      entry.wz = bz;
      entry.radius = rad;
      entry.ratio = clamp(shieldHp / maxShieldHp, 0, 1);
      entry.hitPulse = clamp(b.shieldHitFlash ?? b.hitFlash ?? 0, 0, 1);
      entry.color = col;
      domes.push(entry);
    }

    if (domes.length === 0) return;

    const u = prog._uniforms ?? {};
    const width = this.renderer?.width || 1280;
    const height = this.renderer?.height || 720;
    const gbufferRt1 = this.renderer?.gbuffer?.rt1 ?? null;
    const hasDepth = Boolean(gbufferRt1 && camera?.view);

    gl.useProgram(prog);
    const activeCam = camera || this._fallbackCamera;
    const uboOk = Boolean(prog._hasCommonLightingUbo && this.renderer?._syncCommonLightingUbo?.(activeCam, time));
    if (u.uResolution) gl.uniform2f(u.uResolution, width, height);
    if (u.uSkipDepthTest) gl.uniform1f(u.uSkipDepthTest, hasDepth ? 0.0 : 1.0);
    if (!uboOk) {
      if (u.uViewProj && vp) gl.uniformMatrix4fv(u.uViewProj, false, vp);
      if (u.uView) gl.uniformMatrix4fv(u.uView, false, camera?.view || this._identityMat);
      if (u.uCameraPos) gl.uniform3fv(u.uCameraPos, camera?.eye || this._fallbackCamera.eye);
      if (u.uTime) gl.uniform1f(u.uTime, time);
      const hdrActive = Boolean(this.renderer?.hdrActive);
      const hdrP3 = Boolean(hdrActive && this.renderer?.hdrColorSpace === 'display-p3-linear');
      if (u.uHdrEnabled) gl.uniform1f(u.uHdrEnabled, hdrActive ? 1.0 : 0.0);
      if (u.uHdrP3) gl.uniform1f(u.uHdrP3, hdrP3 ? 1.0 : 0.0);
    }

    if (hasDepth && gbufferRt1 && u.uDepthTex) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, gbufferRt1);
      setStaticSampler(gl, prog, 'uDepthTex', u.uDepthTex, 0);
    }

    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.bindVertexArray(this._domeMesh.vao);
    for (let i = 0; i < domes.length; i++) {
      const d = domes[i];
      Mat4.fromTRS(this._modelMat, d.wx, d.wy, d.wz, 0, 0, 0, d.radius, d.radius * 0.85, d.radius);
      if (u.uModel) gl.uniformMatrix4fv(u.uModel, false, this._modelMat);
      if (u.uNormalMat) gl.uniformMatrix3fv(u.uNormalMat, false, this._computeNormalMat3(this._modelMat));
      if (u.uColor) gl.uniform3fv(u.uColor, d.color);
      if (u.uShieldRatio) gl.uniform1f(u.uShieldRatio, d.ratio);
      if (u.uHitPulse) gl.uniform1f(u.uHitPulse, d.hitPulse);
      gl.drawElements(gl.TRIANGLES, this._domeMesh.indexCount, gl.UNSIGNED_INT, 0);
      if (this.renderer?._stats) {
        this.renderer._stats.drawCalls++;
        this.renderer._stats.triangles += this._domeMesh.indexCount / 3;
      }
    }
    gl.bindVertexArray(null);
    gl.disable(gl.CULL_FACE);
  }

  drawComposite(
    viewProj: Float32Array | Wave2PassContext | Wave2CameraLike | null | undefined,
    sim: any,
    timeSec = 0
  ): void {
    if (!this.initialized) this.init();
    const gl = this.gl;
    if (!gl || !sim) return;

    const { viewProj: vp, view, camera, ctxObj, time } = this._resolvePassContext(viewProj, sim, timeSec);
    this._syncMapCaches(sim);

    this._fxVertCount = 0;
    this._fxIndexCount = 0;
    this._buildCompositeFxGeometry(sim, camera, time);

    const width = this.renderer?.width || ctxObj?.width || 1280;
    const height = this.renderer?.height || ctxObj?.height || 720;

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);

    // 1. Extended Wave 2 FX Batch (tracks, cryo slicks, bio-park mist, wakes, beams, catenaries, sunbeams, particles)
    if (this._fxIndexCount > 0 && this.fxBatch && this.programs.wave2Fx) {
      this.fxBatch.update(this._fxVerts, this._fxVertCount, this._fxIndices, this._fxIndexCount);

      const prog = this.programs.wave2Fx;
      const u = prog._uniforms ?? {};
      const gbufferRt1 = this.renderer?.gbuffer?.rt1 ?? null;
      const hasDepth = Boolean(gbufferRt1 && view);
      gl.useProgram(prog);
      const activeCam = camera || this._fallbackCamera;
      const uboOk = Boolean(prog._hasCommonLightingUbo && this.renderer?._syncCommonLightingUbo?.(activeCam, time));
      if (u.uResolution) gl.uniform2f(u.uResolution, width, height);
      if (u.uSkipDepthTest) gl.uniform1f(u.uSkipDepthTest, hasDepth ? 0.0 : 1.0);
      if (!uboOk) {
        if (u.uViewProj && vp) gl.uniformMatrix4fv(u.uViewProj, false, vp);
        if (u.uView) gl.uniformMatrix4fv(u.uView, false, view || this._identityMat);
        if (u.uInkColor) gl.uniform3fv(u.uInkColor, this.renderer?.inkColor || PALETTE.ink);
        if (u.uTime) gl.uniform1f(u.uTime, time);
        const hdrActive = Boolean(this.renderer?.hdrActive);
        const hdrP3 = Boolean(hdrActive && this.renderer?.hdrColorSpace === 'display-p3-linear');
        if (u.uHdrEnabled) gl.uniform1f(u.uHdrEnabled, hdrActive ? 1.0 : 0.0);
        if (u.uHdrP3) gl.uniform1f(u.uHdrP3, hdrP3 ? 1.0 : 0.0);
        const mapWorldSize = this.renderer?.mapWorldSize || (sim?.map?.size || MAP_SIZE) * TILE_SIZE;
        if (u.uMapWorldSize) gl.uniform1f(u.uMapWorldSize, mapWorldSize);
        if (u.uIgnoreFog) gl.uniform1f(u.uIgnoreFog, this.renderer?.fogTex && !this.renderer?.ignoreFog ? 0.0 : 1.0);
      } else {
        // Standalone drawComposite without fogTex still needs uIgnoreFog = 1 if renderer fogTex absent
        if (!this.renderer?.fogTex && u.uIgnoreFog) gl.uniform1f(u.uIgnoreFog, 1.0);
      }

      if (hasDepth && gbufferRt1 && u.uDepthTex) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, gbufferRt1);
        setStaticSampler(gl, prog, 'uDepthTex', u.uDepthTex, 0);
      }
      const fogTex = this.renderer?.fogTex ?? null;
      if (fogTex && u.uFogTex) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, fogTex);
        setStaticSampler(gl, prog, 'uFogTex', u.uFogTex, 1);
      }

      gl.bindVertexArray(this.fxBatch.vao);
      gl.drawElements(gl.TRIANGLES, this._fxIndexCount, gl.UNSIGNED_INT, 0);

      if (this.renderer?._stats) {
        this.renderer._stats.drawCalls++;
        this.renderer._stats.triangles += this._fxIndexCount / 3;
        this.renderer._stats.fxVertices += this._fxVertCount;
      }
    }

    // 2. Aegis Dome Translucent Hexagonal Energy Domes
    this._drawAegisHexDomes(sim, vp, camera, time);

    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  // ---- ExpansionRenderer-Compatible Aliases ----

  renderShadow(sim: any, ctx: Wave2PassContext = {}): void {
    return this.drawShadow(ctx, sim, ctx?.time ?? sim?.time ?? 0);
  }

  renderGBuffer(sim: any, ctx: Wave2PassContext = {}): void {
    return this.drawGBuffer(ctx, sim, ctx?.time ?? sim?.time ?? 0);
  }

  renderFx(sim: any, ctx: Wave2PassContext = {}): void {
    return this.drawComposite(ctx, sim, ctx?.time ?? sim?.time ?? 0);
  }

  render(sim: any, ctx: Wave2PassContext = {}): void {
    const pass = ctx?.pass;
    if (pass === 'shadow') return this.renderShadow(sim, ctx);
    if (pass === 'gbuffer') return this.renderGBuffer(sim, ctx);
    if (pass === 'fx') return this.renderFx(sim, ctx);
    this.renderGBuffer(sim, ctx);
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
    if (canFree && gl) {
      if (this._waterMesh) {
        destroyMesh(gl, this._waterMesh);
      }
      for (let i = 0; i < this._ownedMeshes.length; i++) {
        destroyMesh(gl, this._ownedMeshes[i]);
      }
      for (let i = 0; i < this._modelOwnedMeshes.length; i++) {
        destroyMesh(gl, this._modelOwnedMeshes[i]);
      }
      for (let i = 0; i < this._ownedPrograms.length; i++) {
        releaseProgram(gl, this._ownedPrograms[i]);
      }
      if (this.fxBatch) {
        this.fxBatch.dispose();
      }
    }
    this.models = {};
    this._ownedMeshes = [];
    this._modelOwnedMeshes = [];
    this._ownedPrograms = [];
    this.programs = {};
    this.fxBatch = null;
    this._waterMesh = null;
    this._waterTileCount = 0;
    this._waterMapSize = 0;
    this._waterRowIndexOffset = null;
    this._waterRowIndexCount = null;
    this._lastMapRef = null;
    this._lastMapSeed = null;
    this._domeMesh = null;
    this._tracks.length = 0;
    this._particles.length = 0;
    this._unitMotion.clear();
    this._catenaries.length = 0;
    this._lastCatenaryMapRef = null;
    this.initialized = false;
  }
}
