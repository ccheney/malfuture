/**
 * SignagePass — Batched 3D World Signage Overlay Pass for Tier 1 & Tier 2 cyberpunk city props.
 *
 * Maps UV-aligned signage quads onto billboard/marquee faces of visible city props
 * in 1 batched WebGL2 draw call into the MRT G-Buffer (RT0 albedo + RT2 emissive),
 * feeding Bloom, Screen-Space Neon GI, wet puddle reflections, and HDR headroom.
 */

import { TILE_SIZE, clamp } from '../math.js';
import { PALETTE, getTeamColor } from '../../assets/palette.js';
import { WAVE7_SIGNAGE_MOUNTS } from '../../assets/cityPropsWave7.js';
import { BUILDINGS, BUILD_RADIUS_TILES } from '../../game/config.js';
import { VERTEX_STRIDE_FLOATS, createDynamicBuffer } from '../gl.js';
import {
  HERO_ANIM_SLOT_INDICES,
  getAtlasSlotUv,
  getHqSlotIndex,
  SIGNAGE_SLOTS_BY_KIND,
  type SignageState,
} from '../htmlSignageAtlas.js';
import { sampleTileFogState } from './groundLayers.js';
import { HAZARD_BOARD_RADIUS, collectMapHazards, type WayfindingSignMapInput } from '../../game/map/wayfindingSigns.js';
import {
  WayfindingAtlas,
  getWayfindingSlotUv,
  isWayfindingMountCompatible,
  resolveWayfindingSlotForProp,
  type WayfindingMapInput,
  type WayfindingPlan,
} from '../wayfindingAtlas.js';
import {
  getFactionColors,
  isCityBuildingProp,
  isDeadPropColorStyle,
  type CameraLike,
  type CullBounds,
  type DynamicBufferLike,
  type GLContextLike,
  type ProgramLike,
  type PropInstanceLike,
  type RenderMapLike,
  type RenderSimulationLike,
  type RenderStats,
  type RgbTuple,
} from './programsAndBuffers.js';

export const MAX_STREET_QUADS = 1024;
export const MAX_SKYLINE_QUADS = 32;
const MAX_SIGNAGE_QUADS = MAX_STREET_QUADS + MAX_SKYLINE_QUADS;
const MAX_SIGNAGE_VERTS = MAX_SIGNAGE_QUADS * 4;
const MAX_SIGNAGE_INDICES = MAX_SIGNAGE_QUADS * 6;
const MAX_SIGNAGE_DIST = 70.0;

const SKYLINE_PROP_PRIORITY: Record<string, number> = {
  vertSignTower: 1,
  cyberSpire: 2,
  megaTower: 3,
  megaplexBlock: 4,
  skylineCitadel: 5,
  arcologyBlock: 6,
  urbanCanopyBlock: 7,
  habBlock: 8,
  dataMonolith: 9,
  holoMall: 10,
  neonCapsuleHotel: 11,
  transitArcade: 12,
  harborBeaconLighthouse: 13,
  rail_waystation: 14,
  monorailStation: 15,
  civicArenaDome: 16,
  neonBillboardStack: 17,
  sectorEdgeBlastPortal: 18,
  highwayGantrySpan: 19,
  neonSign: 20,
  holoBillboard: 21,
  cantileverSignMast: 22,
};

export interface SignageMount {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  yaw?: number;
  slotType: string;
  dead?: boolean;
}

export interface SignageQuad {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  rz: number;
  nx: number;
  nz: number;
  hw: number;
  hh: number;
  uv: [number, number, number, number];
  tint: RgbTuple;
  glitchAmt: number;
  emissive: number;
  seed: number;
  atlas?: 'live' | 'wayfinding';
  tier?: 'skyline' | 'street';
  slotIndex?: number;
  dead?: boolean;
  animMode?: number;
}

export interface BuildingSignageLike {
  id?: number | string;
  type?: string;
  team?: number;
  x?: number;
  y?: number;
  z?: number;
  tx?: number;
  tz?: number;
  w?: number;
  h?: number;
  yaw?: number;
  hp?: number;
  maxHp?: number;
  hpMax?: number;
  dead?: boolean;
  buildProgress?: number;
  seed?: number;
}

export interface SignageCollectOptions {
  staticProps?: PropInstanceLike[];
  waystations?: PropInstanceLike[];
  buildings?: ReadonlyArray<BuildingSignageLike>;
  sim?: RenderSimulationLike | null;
  wayfindingPlan?: WayfindingPlan | null;
  reactiveState?: ReactiveSignState | null;
  camBounds?: CullBounds | null;
  camTargetX?: number;
  camTargetZ?: number;
  /** Ground direction from the camera target toward the eye; skyline strips face it (#95). */
  camFacingX?: number;
  camFacingZ?: number;
  maxDist?: number;
  ignoreFog?: boolean;
  isBuildingExplored?:
    | ((sim: RenderSimulationLike | null | undefined, tx: number, tz: number, w: number, h: number) => boolean)
    | null;
  sampleTerrainHeight?: ((wx: number, wz: number) => number) | null;
}

export const SIGNAGE_ANIM_MODE = {
  STATIC: 0,
  UV_SCROLL: 1,
  SCANLINE_WIPE: 2,
  FLIPBOOK: 3,
} as const;

const HERO_ANIM_SET = new Set<number>(HERO_ANIM_SLOT_INDICES);

export function resolveSignageAnimMode(
  slotType: string,
  slotIndex: number,
  isWayfinding: boolean,
  isDeadSign: boolean
): number {
  if (isWayfinding || isDeadSign || HERO_ANIM_SET.has(slotIndex)) {
    return SIGNAGE_ANIM_MODE.STATIC;
  }
  if (
    slotType === 'marquee' ||
    slotType === 'maglev' ||
    slotType === 'news' ||
    slotType === 'highway' ||
    slotIndex === 13 ||
    slotIndex === 14 ||
    slotIndex === 15
  ) {
    return SIGNAGE_ANIM_MODE.UV_SCROLL;
  }
  if (slotType === 'ramen' || slotType === 'bazaar' || slotIndex === 3 || slotIndex === 6 || slotIndex === 11) {
    return SIGNAGE_ANIM_MODE.FLIPBOOK;
  }
  return SIGNAGE_ANIM_MODE.SCANLINE_WIPE;
}

export interface SignageAtlasLike {
  enabled?: boolean;
  texture?: WebGLTexture | null;
  canvas?: HTMLCanvasElement | null;
  updateIntervalMs?: number;
  updateState?: (partialState: Partial<SignageState>) => void;
  setReactiveSignals?: (signals: Pick<SignageState, 'zonePowerLost' | 'disasterWarningSec'>) => void;
  setVisibleSlots?: (slots: ReadonlySet<number> | null) => void;
  setPerfLevel?: (level: number) => void;
}

export interface DistrictReactiveMemory {
  id: string;
  cx: number;
  cz: number;
  radius: number;
  /** Owner among the buildings the local team sees now (or owns); signs in view copy it. */
  lastSeenOwner: number;
  lastSeenTint: RgbTuple | null;
}

export interface SubstationReactiveMemory {
  id: string;
  tx: number;
  tz: number;
  radius: number;
  /** First team seen holding it (live); -1 while it has stayed neutral. */
  initialOwner: number;
  /** Live owner, tint and power state; only signs and tiles in view copy them. */
  owner: number;
  powerLost: boolean;
  tint: RgbTuple | null;
  /** As last seen on the landmark's own tile; empty until it is first seen. */
  lastSeenOwner: number;
  lastSeenPowerLost: boolean;
  lastSeenTint: RgbTuple | null;
}

/** What one sign face showed the last time its own tile was in view. */
export interface SignReactiveMemory {
  tint: RgbTuple | null;
  powerLost: boolean;
}

export interface ReactiveSignState {
  mapRef: unknown;
  districts: Map<string, DistrictReactiveMemory>;
  substations: Map<string, SubstationReactiveMemory>;
  signs: Map<string, SignReactiveMemory>;
  lastSeenDisasterSec: number | null;
  anyVisiblePowerLost: boolean;
}

export function createReactiveSignState(): ReactiveSignState {
  return {
    mapRef: null,
    districts: new Map(),
    substations: new Map(),
    signs: new Map(),
    lastSeenDisasterSec: null,
    anyVisiblePowerLost: false,
  };
}

export interface SignageDrawOptions {
  program?: ProgramLike | null;
  atlas?: SignageAtlasLike | null;
  wayfindingAtlas?: WayfindingAtlas | null;
  perfLevel?: number;
  sim?: RenderSimulationLike | null;
  camera?: CameraLike | null;
  time?: number;
  staticProps?: PropInstanceLike[];
  buildings?: ReadonlyArray<BuildingSignageLike>;
  camBounds?: CullBounds | null;
  ignoreFog?: boolean;
  isBuildingExplored?:
    | ((sim: RenderSimulationLike | null | undefined, tx: number, tz: number, w: number, h: number) => boolean)
    | null;
  sampleTerrainHeight?: ((wx: number, wz: number) => number) | null;
  bindCommonLightingUniforms?: ((program: ProgramLike, camera: CameraLike, time: number) => void) | null;
  hdrEnabled?: boolean;
  stats?: RenderStats | null;
}

/**
 * Exact local-space billboard/marquee mount descriptors matching mesh coordinates in
 * `src/assets/models.js`, `cityPropsWave4.js`, `cityPropsWave5.js`, and `expansionModels.js`.
 */
export const PROP_SIGNAGE_MOUNTS: Record<string, SignageMount[]> = {
  // Tier 1 — Dedicated Signage & Commercial Landmarks
  holoBillboard: [{ x: 0, y: 2.15, z: 0.26, w: 1.44, h: 0.82, yaw: 0, slotType: 'wide' }],
  neonSign: [{ x: 0, y: 1.65, z: 0.215, w: 0.56, h: 1.08, yaw: 0, slotType: 'tall' }],
  neonBillboardStack: [
    { x: -0.08, y: 1.92, z: 0.505, w: 1.7, h: 0.6, yaw: 0, slotType: 'market' },
    { x: 0.14, y: 2.98, z: 0.405, w: 1.56, h: 0.56, yaw: 0, slotType: 'bounty' },
    { x: -0.04, y: 3.98, z: -0.055, w: 1.4, h: 0.52, yaw: 0, slotType: 'wide' },
  ],
  vertSignTower: [
    { x: 1.02, y: 3.2, z: 0.275, w: 0.42, h: 2.55, yaw: 0, slotType: 'tall' },
    { x: 1.02, y: 3.2, z: -0.055, w: 0.42, h: 2.55, yaw: Math.PI, slotType: 'tall' },
    { x: -0.98, y: 2.45, z: 0.325, w: 0.34, h: 1.82, yaw: 0, slotType: 'tall' },
    { x: 0.275, y: 3.85, z: 1.0, w: 0.36, h: 1.92, yaw: Math.PI * 0.5, slotType: 'tall' },
    { x: 0.025, y: 6.46, z: 0.225, w: 0.84, h: 0.36, yaw: 0.22, slotType: 'wide' },
  ],
  holoMall: [
    { x: 0, y: 1.92, z: 1.965, w: 3.84, h: 0.42, yaw: 0, slotType: 'market' },
    { x: -0.58, y: 4.59, z: 0.565, w: 1.68, h: 0.62, yaw: 0, slotType: 'wide' },
    { x: 2.4, y: 2.15, z: 0.28, w: 0.24, h: 1.64, yaw: 0, slotType: 'tall' },
  ],
  holoArcadePlaza: [
    { x: 0, y: 1.1, z: 0.77, w: 1.88, h: 0.34, yaw: 0, slotType: 'marquee' },
    { x: -0.62, y: 0.5, z: 0.825, w: 0.64, h: 0.4, yaw: 0, slotType: 'wide' },
    { x: 0.62, y: 0.5, z: 0.825, w: 0.64, h: 0.4, yaw: 0, slotType: 'bounty' },
  ],
  neonCapsuleHotel: [
    { x: -1.045, y: 2.0, z: 0.24, w: 0.38, h: 1.84, yaw: -Math.PI * 0.5, slotType: 'hotel' },
    { x: 0.32, y: 2.88, z: 0.94, w: 0.7, h: 0.15, yaw: 0, slotType: 'marquee' },
  ],
  holoMonument: [{ x: 0, y: 2.22, z: 0.31, w: 0.48, h: 0.48, yaw: 0, slotType: 'monument' }],
  dataMonolith: [
    { x: 1.06, y: 3.45, z: 0.275, w: 0.2, h: 1.9, yaw: 0, slotType: 'tall' },
    { x: 0, y: 4.65, z: 0.58, w: 0.32, h: 0.48, yaw: 0, slotType: 'monument' },
  ],
  rail_waystation: [{ x: 0, y: 2.25, z: 1.075, w: 2.34, h: 0.3, yaw: 0, slotType: 'maglev' }],
  monorailStation: [{ x: 0, y: 1.5, z: 0.825, w: 2.8, h: 0.18, yaw: 0, slotType: 'maglev' }],

  // Tier 2 — Megacity Skyline & District Props
  megaTower: [
    { x: 0.18, y: 3.3, z: 0.845, w: 0.8, h: 0.52, yaw: 0, slotType: 'wide' },
    { x: 0.14, y: 4.14, z: 0.385, w: 0.78, h: 0.36, yaw: 0.18, slotType: 'wide' },
    { x: -1.04, y: 1.38, z: 0.515, w: 0.2, h: 1.08, yaw: 0, slotType: 'tall' },
  ],
  cyberSpire: [
    { x: 1.04, y: 3.85, z: 0.445, w: 0.22, h: 1.82, yaw: 0, slotType: 'tall' },
    { x: -1.04, y: 4.45, z: -0.255, w: 0.22, h: 1.66, yaw: 0, slotType: 'tall' },
  ],
  habBlock: [
    { x: 0.24, y: 5.15, z: 0.215, w: 0.92, h: 0.4, yaw: 0, slotType: 'wide' },
    { x: 1.24, y: 2.18, z: 0.545, w: 0.22, h: 1.25, yaw: 0, slotType: 'tall' },
  ],
  arcologyBlock: [
    { x: 0.46, y: 4.51, z: 0.29, w: 0.98, h: 0.42, yaw: -0.24, slotType: 'wide' },
    { x: 1.4, y: 2.35, z: 0.475, w: 0.22, h: 1.4, yaw: 0, slotType: 'tall' },
  ],
  megaplexBlock: [
    { x: 0.15, y: 5.2, z: 1.225, w: 1.2, h: 0.72, yaw: 0, slotType: 'wide' },
    { x: -1.53, y: 5.83, z: 0.06, w: 1.02, h: 0.44, yaw: 0.12, slotType: 'wide' },
  ],
  skylineCitadel: [
    { x: 1.35, y: 3.56, z: 1.235, w: 0.86, h: 0.4, yaw: 0, slotType: 'wide' },
    { x: -2.06, y: 5.1, z: 0.355, w: 0.25, h: 2.4, yaw: 0, slotType: 'tall' },
  ],
  urbanCanopyBlock: [
    { x: 1.38, y: 5.53, z: -0.04, w: 0.9, h: 0.42, yaw: 0.25, slotType: 'wide' },
    { x: -2.35, y: 1.85, z: 0.655, w: 0.25, h: 1.32, yaw: 0, slotType: 'tall' },
  ],
  neonShantyStack: [
    { x: 0.3, y: 3.84, z: 0.23, w: 0.72, h: 0.32, yaw: -0.18, slotType: 'wide' },
    { x: 1.225, y: 2.15, z: 0.62, w: 0.4, h: 1.24, yaw: Math.PI * 0.5, slotType: 'tall' },
  ],
  ramenArcade: [
    { x: 0, y: 0.78, z: 0.905, w: 1.76, h: 0.52, yaw: 0, slotType: 'wide' },
    { x: 0, y: 1.24, z: 1.325, w: 1.86, h: 0.11, yaw: 0, slotType: 'marquee' },
    { x: 1.24, y: 2.05, z: 0.345, w: 0.22, h: 1.32, yaw: 0, slotType: 'ramen' },
  ],
  transitArcade: [
    { x: 0, y: 2.9, z: 0.235, w: 1.22, h: 0.46, yaw: 0, slotType: 'wide' },
    { x: 2.08, y: 1.32, z: 0.815, w: 0.22, h: 0.98, yaw: 0, slotType: 'tall' },
  ],
  nightMarketBazaar: [
    { x: -0.72, y: 0.48, z: 0.915, w: 0.68, h: 0.2, yaw: 0, slotType: 'marquee' },
    { x: 0.72, y: 0.48, z: 0.915, w: 0.68, h: 0.2, yaw: 0, slotType: 'marquee' },
  ],
  neonFuelDepot: [{ x: 0, y: 1.58, z: 1.225, w: 2.18, h: 0.13, yaw: 0, slotType: 'marquee' }],
  civicArenaDome: [
    { x: -0.619, y: 0.94, z: 1.28, w: 1.04, h: 0.22, yaw: -0.34, slotType: 'marquee' },
    { x: 0.619, y: 0.94, z: 1.28, w: 1.04, h: 0.22, yaw: 0.34, slotType: 'marquee' },
  ],

  // Tier 3 — Wave 6 Infrastructure, Highway, Harbor & Corridor Signage
  highwayGantrySpan: [
    { x: 0, y: 3.15, z: 0.36, w: 3.4, h: 0.68, yaw: 0, slotType: 'highway' },
    { x: 0, y: 3.15, z: -0.36, w: 3.4, h: 0.68, yaw: Math.PI, slotType: 'highway' },
  ],
  cantileverSignMast: [{ x: 1.05, y: 2.95, z: 0.24, w: 2.1, h: 0.52, yaw: 0, slotType: 'highway' }],
  highwayTollBooth: [{ x: 0, y: 2.25, z: 0.95, w: 2.4, h: 0.42, yaw: 0, slotType: 'toll' }],
  neonLanternArch: [{ x: 0, y: 2.55, z: 0.26, w: 1.65, h: 0.36, yaw: 0, slotType: 'marquee' }],
  hologramProjectorPad: [
    { x: 0, y: 1.45, z: 0.18, w: 1.35, h: 0.72, yaw: 0, slotType: 'news' },
    { x: 0, y: 1.45, z: -0.18, w: 1.35, h: 0.72, yaw: Math.PI, slotType: 'news' },
  ],
  fuelCanopyBay: [{ x: 0, y: 2.1, z: 1.45, w: 2.8, h: 0.48, yaw: 0, slotType: 'fuel' }],
  vendingKioskRow: [{ x: 0, y: 1.15, z: 0.58, w: 1.85, h: 0.32, yaw: 0, slotType: 'marquee' }],
  harborBeaconLighthouse: [{ x: 0, y: 3.7, z: 0.62, w: 1.1, h: 0.44, yaw: 0, slotType: 'harbor' }],
  tunnelPortalArch: [{ x: 0, y: 2.8, z: 0.92, w: 2.6, h: 0.52, yaw: 0, slotType: 'tunnel' }],
  bridgeSuspensionPylon: [{ x: 0, y: 4.16, z: 0.28, w: 1.24, h: 0.22, yaw: 0, slotType: 'highway' }],
  sectorEdgeBlastPortal: [{ x: 0, y: 3.25, z: 0.88, w: 2.85, h: 0.58, yaw: 0, slotType: 'portal' }],

  // Wave 7 Crossing Hardware crossing-plate mounts (#71)
  viaductPier: [{ x: 0, y: 1.5, z: 0.44, w: 0.58, h: 0.26, yaw: 0, slotType: 'highway' }],
  viaductDeck: [{ x: 1.79, y: 0.3, z: 0, w: 1.24, h: 0.24, yaw: Math.PI * 0.5, slotType: 'highway' }],
  roofedTunnelPortal: [{ x: 0, y: 2.22, z: 1.17, w: 2.04, h: 0.28, yaw: 0, slotType: 'tunnel' }],
  causewayCulvert: [{ x: 1.9, y: 0.92, z: 0, w: 0.86, h: 0.24, yaw: Math.PI * 0.5, slotType: 'highway' }],

  // Hazard perimeter & substation/transformer mounts (sq_hazard slot 10, bldg_power slot 22).
  // `hazard` mounts only show near a geo vent or cryo leak (see resolvePropSignageMounts).
  // No utilityPowerPylon row: at the 2.65 crossarm the front lattice legs stand in front of the plate.
  substationRelayTower: [{ x: -0.36, y: 1.02, z: 0.805, w: 0.96, h: 0.24, yaw: 0, slotType: 'power' }],
  plasmaSubstation: [{ x: -0.62, y: 0.72, z: 0.505, w: 0.82, h: 0.21, yaw: 0, slotType: 'power' }],
  jerseyBarrierRun: [{ x: -0.72, y: 0.44, z: 0.215, w: 0.38, h: 0.38, yaw: 0, slotType: 'hazard' }],
  checkpointBarricade: [{ x: -0.78, y: 0.42, z: 0.315, w: 0.4, h: 0.4, yaw: 0, slotType: 'hazard' }],
  concreteRetainingWall: [{ x: 0, y: 1.08, z: 0.055, w: 0.52, h: 0.52, yaw: 0, slotType: 'hazard' }],
  pipelineJunctionValve: [{ x: -0.36, y: 0.82, z: 0.545, w: 0.48, h: 0.48, yaw: 0, slotType: 'hazard' }],
  pipelineSegmentRun: [{ x: 0, y: 0.68, z: 0.635, w: 0.44, h: 0.44, yaw: 0, slotType: 'hazard' }],
  // Hazard board on the middle chevron post of the passable warning row (#100).
  chevronPostRow: [{ x: 0, y: 0.46, z: 0.14, w: 0.34, h: 0.34, yaw: 0, slotType: 'hazard' }],
  ...WAVE7_SIGNAGE_MOUNTS,

  // Wave 7 Ruins & Megastructure dead/unlit sign mounts (#70)
  deadBillboardFrame: [{ x: 0, y: 2.07, z: 0.1, w: 2.18, h: 0.96, yaw: 0, slotType: 'wide', dead: true }],
  signBoneyardHeap: [{ x: -0.18, y: 0.82, z: -0.2, w: 1.42, h: 0.74, yaw: 0.28, slotType: 'wide', dead: true }],

  // Wave 7 Settlement sign mounts (#72)
  marketStall: [{ x: 0, y: 1.78, z: 0.82, w: 0.86, h: 0.28, yaw: 0, slotType: 'market' }],
  shrineGate: [{ x: 0, y: 2.34, z: 0.16, w: 0.64, h: 0.22, yaw: 0, slotType: 'monument' }],
};

/**
 * World-space signage mounts anchored onto player-built structures.
 * Yard slots dynamically resolve to `getHqSlotIndex(building.team)` so each multiplayer
 * commander displays their own scrubbed callsign marquee on their HQ.
 */
export const BUILDING_SIGNAGE_MOUNTS: Record<string, SignageMount[]> = {
  yard: [
    { x: 0, y: 2.25, z: 2.38, w: 2.75, h: 0.92, yaw: 0, slotType: 'hq' },
    { x: -2.38, y: 2.45, z: 0, w: 2.35, h: 0.82, yaw: -Math.PI * 0.5, slotType: 'hq' },
  ],
  refinery: [{ x: 0, y: 1.95, z: 1.78, w: 2.15, h: 0.78, yaw: 0, slotType: 'refinery' }],
  superweapon: [
    { x: 0, y: 2.85, z: 2.18, w: 2.25, h: 0.84, yaw: 0, slotType: 'superweapon' },
    { x: -2.18, y: 2.85, z: 0, w: 2.05, h: 0.76, yaw: -Math.PI * 0.5, slotType: 'superweapon' },
  ],
};

function selectSlotIndex(slotType: string, seedInt: number): number {
  const slotsMap = SIGNAGE_SLOTS_BY_KIND as Record<string, number[]>;
  const choices = slotsMap[slotType] || SIGNAGE_SLOTS_BY_KIND.wide;
  return choices[Math.abs(seedInt) % choices.length];
}

function resolveTeamInfluenceTint(sim: RenderSimulationLike | null | undefined, teamId: number): RgbTuple {
  const teams = Array.isArray(sim?.teams) ? sim.teams : [];
  const teamObj = teams[teamId] as { faction?: string; colorIndex?: number } | undefined;
  const defaultFaction = teamId === 1 ? 'glassbone' : teamId === 2 ? 'chitin' : 'ironbloom';
  const faction = (typeof teamObj?.faction === 'string' && teamObj.faction) || defaultFaction;

  const isTwoPlayerDistinct =
    teams.length <= 2 &&
    (teams.length < 2 || (teams[0]?.faction || 'ironbloom') !== (teams[1]?.faction || 'glassbone'));

  if (isTwoPlayerDistinct && teamId <= 1) {
    const fc = getFactionColors(faction);
    return fc.glow || fc.primary || fc.secondary;
  }

  const tc = getTeamColor((typeof teamObj?.colorIndex === 'number' ? teamObj.colorIndex : undefined) ?? teamId);
  return tc.glow || tc.primary || tc.secondary;
}

function getInfluenceTint(sim: RenderSimulationLike | null | undefined, wx: number, wz: number): RgbTuple | null {
  const buildings = sim?.buildings;
  if (Array.isArray(buildings) && buildings.length > 0) {
    let bestScore = Infinity;
    let bestTeam = -1;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i] as
        | {
            team?: number;
            type?: string;
            x?: number;
            z?: number;
            tx?: number;
            tz?: number;
            w?: number;
            h?: number;
            hp?: number;
            dead?: boolean;
            buildProgress?: number;
            influenceRadius?: number;
          }
        | undefined;
      if (!b || b.dead || (b.hp !== undefined && b.hp <= 0) || (b.buildProgress ?? 1) < 1) continue;
      if (b.team === undefined || b.team === null || b.team < 0) continue;
      const bx = b.x ?? ((b.tx ?? 0) + (b.w ?? 2) * 0.5) * TILE_SIZE;
      const bz = b.z ?? ((b.tz ?? 0) + (b.h ?? 2) * 0.5) * TILE_SIZE;
      const rTiles =
        b.influenceRadius ??
        (typeof b.type === 'string' ? BUILDINGS[b.type]?.influenceRadius : undefined) ??
        BUILD_RADIUS_TILES;
      const rWorld = Math.max(TILE_SIZE, rTiles * TILE_SIZE);
      const dx = wx - bx;
      const dz = wz - bz;
      const d2 = dx * dx + dz * dz;
      if (d2 <= rWorld * rWorld) {
        const normDist = Math.sqrt(d2) / rWorld;
        if (normDist < bestScore) {
          bestScore = normDist;
          bestTeam = b.team;
        }
      }
    }
    if (bestTeam >= 0) {
      return resolveTeamInfluenceTint(sim, bestTeam);
    }
  }

  const salvageNodes = sim?.salvageNodes;
  if (Array.isArray(salvageNodes) && salvageNodes.length > 0) {
    let bestDistSq = Infinity;
    let bestOwner = -1;
    const salvageRad = 10 * TILE_SIZE;
    const salvageRadSq = salvageRad * salvageRad;
    for (let i = 0; i < salvageNodes.length; i++) {
      const sn = salvageNodes[i];
      if (!sn || sn.owner === undefined || sn.owner < 0) continue;
      const sx = sn.x ?? ((sn.tx ?? 0) + 0.5) * TILE_SIZE;
      const sz = sn.z ?? ((sn.tz ?? 0) + 0.5) * TILE_SIZE;
      const dx = wx - sx;
      const dz = wz - sz;
      const d2 = dx * dx + dz * dz;
      if (d2 <= salvageRadSq && d2 < bestDistSq) {
        bestDistSq = d2;
        bestOwner = sn.owner;
      }
    }
    if (bestOwner >= 0) {
      return resolveTeamInfluenceTint(sim, bestOwner);
    }
  }

  return null;
}

const SIGNAGE_CHUNK_GRID = 8;

/**
 * A `hazard` mount (sq_hazard, slot 10) is shown only on a prop within this many tiles of a map hazard
 * (any of the six kinds the sign list knows), so the sign means a hazard is actually there. It is the
 * sign list's own board radius, so a board the list names is the board the pass draws, and barriers,
 * retaining walls and pipelines elsewhere (highway dressing, checkpoints, outskirts) carry no sign.
 */
export const HAZARD_SIGN_RADIUS_TILES = HAZARD_BOARD_RADIUS;

interface SignageIndexEntry {
  prop: PropInstanceLike;
  idx: number;
  mounts: SignageMount[];
}

interface SignageSpatialIndex {
  len: number;
  worldSize: number;
  chunkSize: number;
  chunks: Array<Array<SignageIndexEntry>>;
  flat: Array<SignageIndexEntry>;
  hazardSrcA: unknown;
  hazardSrcB: unknown;
  tintVer: number;
  tintSim: RenderSimulationLike | null | undefined;
  tintCache: Map<PropInstanceLike, RgbTuple | null>;
}

/**
 * Hazard anchor sources for the hazard sign gate: the map itself, whose hazards (`collectMapHazards`)
 * are the ones the wayfinding sign list puts boards beside.
 */
function getHazardAnchorSources(sim: RenderSimulationLike | null | undefined): [unknown, unknown] {
  return [sim?.map ?? null, null];
}

function collectHazardAnchorsWorld(sources: [unknown, unknown]): Array<[number, number]> {
  const map = sources[0] as WayfindingSignMapInput | null;
  if (!map) return [];
  return collectMapHazards(map).map((h) => [(h.tx + 0.5) * TILE_SIZE, (h.tz + 0.5) * TILE_SIZE]);
}

/**
 * Mounts a prop actually shows: all of its type's mounts, minus `hazard` mounts unless the prop is
 * within `HAZARD_SIGN_RADIUS_TILES` of a hazard anchor. Computed once per map in the spatial index.
 * Distances are measured from the prop's tile, as the sign list measures them.
 */
export function resolvePropSignageMounts(
  type: string,
  wx: number,
  wz: number,
  hazardAnchors: ReadonlyArray<readonly [number, number]>
): SignageMount[] {
  const mounts = PROP_SIGNAGE_MOUNTS[type];
  if (!mounts || mounts.length === 0) return [];
  if (!mounts.some((m) => m.slotType === 'hazard')) return mounts;
  const r = HAZARD_SIGN_RADIUS_TILES * TILE_SIZE;
  const r2 = r * r;
  let nearHazard = false;
  for (let i = 0; i < hazardAnchors.length && !nearHazard; i++) {
    const dx = wx - hazardAnchors[i][0];
    const dz = wz - hazardAnchors[i][1];
    if (dx * dx + dz * dz <= r2) nearHazard = true;
  }
  return nearHazard ? mounts : mounts.filter((m) => m.slotType !== 'hazard');
}

const _signageSpatialCache = new WeakMap<PropInstanceLike[], SignageSpatialIndex>();

// Skyline strips (#95): a 16 x 4 u name stands at least 12 u up, 1.5 u above its anchor prop's signs.
// From the 102 u camera height a 16 u strip spans about 200 px of a 1080-line view.
const SKYLINE_SIGN_HALF_W = 8;
const SKYLINE_SIGN_HALF_H = 2;
const SKYLINE_SIGN_MIN_HEIGHT = 12;
const SKYLINE_SIGN_GAP = 1.5;
/** A skyline strip stands on a sign prop within this many world units of its place. */
const SKYLINE_SEARCH_RADIUS = 24;
/** Closest two skyline strips may stand (world units): the strip's full width. */
const SKYLINE_SIGN_MIN_SPACING = SKYLINE_SIGN_HALF_W * 2;
/** Neutral tint: signage.frag scales the plate by 0.55 + 0.72 * tint, which is 1.0 here. */
const SKYLINE_SIGN_TINT: RgbTuple = [0.625, 0.625, 0.625];

/** The best skyline anchor near a place: the highest-ranked sign prop, nearest first on a tie. */
function findSkylineAnchor(
  index: SignageSpatialIndex,
  px: number,
  pz: number,
  claimed: ReadonlySet<PropInstanceLike>
): SignageIndexEntry | null {
  const cs = index.chunkSize;
  const cx0 = clamp(Math.floor((px - SKYLINE_SEARCH_RADIUS) / cs), 0, SIGNAGE_CHUNK_GRID - 1);
  const cx1 = clamp(Math.floor((px + SKYLINE_SEARCH_RADIUS) / cs), 0, SIGNAGE_CHUNK_GRID - 1);
  const cz0 = clamp(Math.floor((pz - SKYLINE_SEARCH_RADIUS) / cs), 0, SIGNAGE_CHUNK_GRID - 1);
  const cz1 = clamp(Math.floor((pz + SKYLINE_SEARCH_RADIUS) / cs), 0, SIGNAGE_CHUNK_GRID - 1);
  let best: SignageIndexEntry | null = null;
  let bestScore = Infinity;
  for (let cz = cz0; cz <= cz1; cz++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const bucket = index.chunks[cz * SIGNAGE_CHUNK_GRID + cx];
      for (let bi = 0; bi < bucket.length; bi++) {
        const entry = bucket[bi];
        const p = entry.prop;
        if (p.state === 'destroyed' || isDeadPropColorStyle(p.colorStyle) || claimed.has(p)) continue;
        if (p.hp !== undefined && p.hp <= 0) continue;
        const prio = SKYLINE_PROP_PRIORITY[p.type];
        if (prio === undefined || entry.mounts.length === 0) continue;
        const wx = p.x ?? p.wx ?? ((p.tx ?? 0) + 0.5) * TILE_SIZE;
        const wz = p.z ?? p.wz ?? ((p.tz ?? 0) + 0.5) * TILE_SIZE;
        const dist = Math.hypot(wx - px, wz - pz);
        if (dist > SKYLINE_SEARCH_RADIUS) continue;
        const score = prio * 3.5 + dist;
        if (score < bestScore) {
          bestScore = score;
          best = entry;
        }
      }
    }
  }
  return best;
}

function getSignageSpatialIndex(
  staticProps: PropInstanceLike[],
  sim: RenderSimulationLike | null | undefined
): SignageSpatialIndex {
  const mapTiles = (sim?.map as { size?: number } | undefined)?.size ?? 128;
  const worldSize = mapTiles * TILE_SIZE;
  const hazardSources = getHazardAnchorSources(sim);
  let index = _signageSpatialCache.get(staticProps);
  if (
    !index ||
    index.len !== staticProps.length ||
    index.worldSize !== worldSize ||
    index.hazardSrcA !== hazardSources[0] ||
    index.hazardSrcB !== hazardSources[1]
  ) {
    const chunkSize = Math.max(1, worldSize / SIGNAGE_CHUNK_GRID);
    const chunks: Array<Array<SignageIndexEntry>> = Array.from(
      { length: SIGNAGE_CHUNK_GRID * SIGNAGE_CHUNK_GRID },
      () => []
    );
    const flat: Array<SignageIndexEntry> = [];
    const hazardAnchors = collectHazardAnchorsWorld(hazardSources);
    for (let i = 0; i < staticProps.length; i++) {
      const p = staticProps[i];
      if (!p) continue;
      if (!PROP_SIGNAGE_MOUNTS[p.type]) continue;
      const wx = p.x ?? p.wx ?? ((p.tx ?? 0) + 0.5) * TILE_SIZE;
      const wz = p.z ?? p.wz ?? ((p.tz ?? 0) + 0.5) * TILE_SIZE;
      const mounts = resolvePropSignageMounts(p.type, wx, wz, hazardAnchors);
      if (mounts.length === 0) continue;
      const entry = { prop: p, idx: i, mounts };
      flat.push(entry);
      const cx = clamp(Math.floor(wx / chunkSize), 0, SIGNAGE_CHUNK_GRID - 1);
      const cz = clamp(Math.floor(wz / chunkSize), 0, SIGNAGE_CHUNK_GRID - 1);
      chunks[cz * SIGNAGE_CHUNK_GRID + cx].push(entry);
    }
    index = {
      len: staticProps.length,
      worldSize,
      chunkSize,
      chunks,
      flat,
      hazardSrcA: hazardSources[0],
      hazardSrcB: hazardSources[1],
      tintVer: -1,
      tintSim: null,
      tintCache: new Map(),
    };
    _signageSpatialCache.set(staticProps, index);
  }
  return index;
}

interface AbandonedSiteArea {
  wx: number;
  wz: number;
  radius: number;
}

function collectAbandonedAreas(sim: RenderSimulationLike | null | undefined): AbandonedSiteArea[] {
  const sites = (
    sim?.map as
      | {
          sceneSites?: ReadonlyArray<{
            state?: string;
            tx?: number;
            tz?: number;
            x?: number;
            z?: number;
            footprint?: readonly [number, number];
            padRadius?: number;
          }>;
        }
      | undefined
  )?.sceneSites;
  if (!Array.isArray(sites) || sites.length === 0) return [];
  const out: AbandonedSiteArea[] = [];
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    if (!s || s.state !== 'abandoned') continue;
    const wx = s.x ?? ((s.tx ?? 0) + 0.5) * TILE_SIZE;
    const wz = s.z ?? ((s.tz ?? 0) + 0.5) * TILE_SIZE;
    const fpMax = Math.max(s.footprint?.[0] ?? 4, s.footprint?.[1] ?? 4, (s.padRadius ?? 2) * 2);
    out.push({ wx, wz, radius: (fpMax * 0.5 + 3.5) * TILE_SIZE });
  }
  return out;
}

function isPropInAbandonedZone(
  p: PropInstanceLike,
  wx: number,
  wz: number,
  abandonedAreas: readonly AbandonedSiteArea[]
): boolean {
  if ((p.state as string | undefined) === 'abandoned') return true;
  if (!isDeadPropColorStyle(p.colorStyle)) return false;
  for (let i = 0; i < abandonedAreas.length; i++) {
    const a = abandonedAreas[i];
    const dx = wx - a.wx;
    const dz = wz - a.wz;
    if (dx * dx + dz * dz <= a.radius * a.radius) return true;
  }
  return false;
}

/**
 * Reactive sign state updater (#96). Strictly read-only on `sim` and `sim.map`.
 * District owners count only buildings the local team sees now (or owns). Each sign copies
 * district and substation values only while its own tile is in view (`collectVisibleSignageQuads`).
 * The zone POWER LOST flag and the disaster countdown change only while the landmark or impact
 * tile is in view; a landmark entry starts empty, so the first value shown is a seen one.
 */
export function updateReactiveSigns(
  state: ReactiveSignState,
  sim: RenderSimulationLike | null | undefined,
  ignoreFog = false
): ReactiveSignState {
  if (!sim) return state;
  const map = sim.map as
    | (RenderMapLike & {
        urbanDistricts?: ReadonlyArray<{ id?: string; cx: number; cz: number; radius?: number }>;
        sceneSites?: ReadonlyArray<{
          id?: string;
          kitId?: string;
          tx: number;
          tz: number;
          rule?: { host?: string; type?: string };
        }>;
        techLandmarks?: ReadonlyArray<{
          id?: string | number;
          type?: string;
          tx?: number;
          tz?: number;
          x?: number;
          z?: number;
        }>;
        streetTransformers?: ReadonlyArray<{ id?: string | number; tx?: number; tz?: number; x?: number; z?: number }>;
      })
    | undefined;
  const mapSize = map?.size ?? map?.width ?? 192;

  if (map && state.mapRef !== map) {
    state.mapRef = map;
    state.districts.clear();
    state.substations.clear();
    state.signs.clear();
    state.lastSeenDisasterSec = null;
    state.anyVisiblePowerLost = false;
  }

  const localTeam =
    (sim as { localTeam?: number; playerTeam?: number }).localTeam ?? (sim as { playerTeam?: number }).playerTeam ?? 0;
  const teams = Array.isArray(sim.teams) ? sim.teams : [];
  const buildings = Array.isArray(sim.buildings) ? (sim.buildings as BuildingSignageLike[]) : [];

  // 1. Districts: owner is the nearest completed building inside the perimeter that the local
  // team sees now or owns. Signs copy it only while their own tile is in view.
  const districts = map?.urbanDistricts || [];
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    const did = d.id || `district_${i}`;
    let mem = state.districts.get(did);
    if (!mem) {
      mem = {
        id: did,
        cx: d.cx,
        cz: d.cz,
        radius: d.radius ?? 14,
        lastSeenOwner: -1,
        lastSeenTint: null,
      };
      state.districts.set(did, mem);
    }

    {
      const dWx = (d.cx + 0.5) * TILE_SIZE;
      const dWz = (d.cz + 0.5) * TILE_SIZE;
      const radW = (d.radius ?? 14) * TILE_SIZE + 8;
      const radSq = radW * radW;
      let owner = -1;
      let bestDistSq = Infinity;
      for (let bi = 0; bi < buildings.length; bi++) {
        const b = buildings[bi];
        if (!b || b.dead || (b.hp !== undefined && b.hp <= 0) || (b.buildProgress ?? 1) < 0.98) continue;
        if (typeof b.team !== 'number' || b.team < 0) continue;
        const bx = b.x ?? ((b.tx ?? 0) + (b.w ?? 2) * 0.5) * TILE_SIZE;
        const bz = b.z ?? ((b.tz ?? 0) + (b.h ?? 2) * 0.5) * TILE_SIZE;
        if (b.team !== localTeam) {
          const btx = clamp(Math.floor(bx / TILE_SIZE), 0, mapSize - 1);
          const btz = clamp(Math.floor(bz / TILE_SIZE), 0, mapSize - 1);
          if (sampleTileFogState(sim, ignoreFog, btx, btz, mapSize) < 2) continue;
        }
        const d2 = (bx - dWx) * (bx - dWx) + (bz - dWz) * (bz - dWz);
        if (d2 <= radSq && d2 < bestDistSq) {
          bestDistSq = d2;
          owner = b.team;
        }
      }
      mem.lastSeenOwner = owner;
      mem.lastSeenTint = owner >= 0 ? resolveTeamInfluenceTint(sim, owner) : null;
    }
  }

  // 2. Zone substations & power landmarks: track ownership changes & lost power (FoW-gated)
  const techLandmarks =
    (sim.worldMechanics as { techLandmarks?: ReadonlyArray<Record<string, unknown>> } | undefined)?.techLandmarks ||
    map?.techLandmarks ||
    [];
  for (let i = 0; i < techLandmarks.length; i++) {
    const lm = techLandmarks[i] as Record<string, unknown>;
    if (!lm) continue;
    const lmType = String(lm.type || '').toLowerCase();
    const lmId = String(lm.id ?? `lm_${i}`);
    if (
      !lmType.includes('reactor') &&
      !lmType.includes('power') &&
      !lmType.includes('substation') &&
      !lmId.includes('substation')
    ) {
      continue;
    }
    const tx = typeof lm.tx === 'number' ? Math.round(lm.tx) : Math.floor(Number(lm.x ?? 0) / TILE_SIZE);
    const tz = typeof lm.tz === 'number' ? Math.round(lm.tz) : Math.floor(Number(lm.z ?? 0) / TILE_SIZE);
    const owner = typeof lm.owner === 'number' ? lm.owner : -1;
    const mem = getSubstationMemory(state, lmId, tx, tz, 26, owner);
    // Changed hands away from its first holder to someone other than the local team. The local
    // team's own brownout is its LOW PWR state on the atlas, not POWER LOST.
    const capturedAway = hasChangedHandsAway(mem, owner, localTeam);
    const ownerLowPower =
      owner >= 0 && owner !== localTeam && Boolean((teams[owner] as { lowPower?: boolean } | undefined)?.lowPower);
    setSubstationLive(mem, sim, owner, Boolean(lm.powerLost) || ownerLowPower || capturedAway);
    if (sampleTileFogState(sim, ignoreFog, clamp(tx, 0, mapSize - 1), clamp(tz, 0, mapSize - 1), mapSize) >= 2) {
      copySubstationSeen(mem);
    }
  }

  // Also check streetTransformers / substation sites
  const transformers =
    (sim.hazards as { streetTransformers?: ReadonlyArray<Record<string, unknown>> } | undefined)?.streetTransformers ||
    map?.streetTransformers ||
    [];
  for (let i = 0; i < transformers.length; i++) {
    const tr = transformers[i] as Record<string, unknown>;
    if (!tr) continue;
    const trId = `tr_${String(tr.id ?? i)}`;
    const tx = typeof tr.tx === 'number' ? Math.round(tr.tx) : Math.floor(Number(tr.x ?? 0) / TILE_SIZE);
    const tz = typeof tr.tz === 'number' ? Math.round(tr.tz) : Math.floor(Number(tr.z ?? 0) / TILE_SIZE);
    const owner = typeof tr.owner === 'number' ? tr.owner : -1;
    const mem = getSubstationMemory(state, trId, tx, tz, 18, owner);
    const capturedAway = hasChangedHandsAway(mem, owner, localTeam);
    setSubstationLive(mem, sim, owner, Boolean(tr.destroyed || tr.powerLost) || capturedAway);
    if (sampleTileFogState(sim, ignoreFog, clamp(tx, 0, mapSize - 1), clamp(tz, 0, mapSize - 1), mapSize) >= 2) {
      copySubstationSeen(mem);
    }
  }

  let anyPowerLost = false;
  for (const sub of state.substations.values()) {
    if (sub.lastSeenPowerLost) {
      anyPowerLost = true;
      break;
    }
  }
  state.anyVisiblePowerLost = anyPowerLost;

  // 3. Disaster warning countdown (FoW-gated to impact reticle tile when fog exists)
  const dVis =
    (sim.disasters as { getVisualState?: () => Record<string, unknown> } | undefined)?.getVisualState?.() ||
    sim.disasters;
  const warnRet = (dVis as { warningReticle?: { tx?: number; tz?: number; timeLeft?: number } } | undefined)
    ?.warningReticle;
  const activeDis = (
    dVis as { activeDisaster?: { phase?: string; tx?: number; tz?: number; timeLeft?: number } } | undefined
  )?.activeDisaster;
  const warnObj = warnRet || (activeDis?.phase === 'warning' ? activeDis : null);
  if (warnObj && typeof warnObj.timeLeft === 'number' && Number.isFinite(warnObj.timeLeft) && warnObj.timeLeft > 0) {
    const wtx = typeof warnObj.tx === 'number' ? clamp(Math.round(warnObj.tx), 0, mapSize - 1) : -1;
    const wtz = typeof warnObj.tz === 'number' ? clamp(Math.round(warnObj.tz), 0, mapSize - 1) : -1;
    if (wtx < 0 || wtz < 0 || sampleTileFogState(sim, ignoreFog, wtx, wtz, mapSize) >= 2) {
      state.lastSeenDisasterSec = warnObj.timeLeft;
    }
  } else if (!warnObj) {
    state.lastSeenDisasterSec = null;
  }

  return state;
}

function getSubstationMemory(
  state: ReactiveSignState,
  id: string,
  tx: number,
  tz: number,
  radius: number,
  owner: number
): SubstationReactiveMemory {
  let mem = state.substations.get(id);
  if (!mem) {
    mem = {
      id,
      tx,
      tz,
      radius,
      initialOwner: owner,
      owner,
      powerLost: false,
      tint: null,
      lastSeenOwner: -1,
      lastSeenPowerLost: false,
      lastSeenTint: null,
    };
    state.substations.set(id, mem);
  }
  return mem;
}

/**
 * Landmarks start neutral (owner -1), so the first team to hold one becomes its holder; it has
 * changed hands once a different team, other than the local one, holds it.
 */
function hasChangedHandsAway(mem: SubstationReactiveMemory, owner: number, localTeam: number): boolean {
  if (mem.initialOwner === -1 && owner !== -1) mem.initialOwner = owner;
  return mem.initialOwner !== -1 && owner !== -1 && owner !== mem.initialOwner && owner !== localTeam;
}

function setSubstationLive(
  mem: SubstationReactiveMemory,
  sim: RenderSimulationLike,
  owner: number,
  powerLost: boolean
): void {
  mem.owner = owner;
  mem.powerLost = powerLost;
  mem.tint = owner >= 0 ? resolveTeamInfluenceTint(sim, owner) : null;
}

function copySubstationSeen(mem: SubstationReactiveMemory): void {
  mem.lastSeenOwner = mem.owner;
  mem.lastSeenPowerLost = mem.powerLost;
  mem.lastSeenTint = mem.tint;
}

/**
 * Collect world-space signage quad descriptors for visible, explored, non-destroyed props & waystations.
 * Pure helper usable by both `SignagePass` and unit tests.
 */
export function collectVisibleSignageQuads({
  staticProps = [],
  waystations = [],
  buildings = [],
  sim = null,
  wayfindingPlan = null,
  reactiveState = null,
  camBounds = null,
  camTargetX = 0,
  camTargetZ = 0,
  camFacingX = -Math.SQRT1_2,
  camFacingZ = Math.SQRT1_2,
  maxDist = MAX_SIGNAGE_DIST,
  ignoreFog = false,
  isBuildingExplored = null,
  sampleTerrainHeight = null,
}: SignageCollectOptions): SignageQuad[] {
  const skylineQuads: SignageQuad[] = [];
  const streetQuads: SignageQuad[] = [];
  const maxD2 = maxDist * maxDist;
  const abandonedAreas = collectAbandonedAreas(sim);

  const isExplored = (wx: number, wz: number): boolean => {
    const fog =
      sim?.fog && !Array.isArray(sim.fog) && !ArrayBuffer.isView(sim.fog)
        ? (sim.fog as { isWorldVisible?: (x: number, z: number) => boolean })
        : null;
    if (ignoreFog || !fog) return true;
    if (typeof isBuildingExplored === 'function') {
      const tx = Math.floor(wx / TILE_SIZE);
      const tz = Math.floor(wz / TILE_SIZE);
      return isBuildingExplored(sim, tx, tz, 1, 1);
    }
    if (typeof fog.isWorldVisible === 'function') {
      return fog.isWorldVisible(wx, wz);
    }
    return true;
  };

  const sampleHeight = (wx: number, wz: number): number =>
    typeof sampleTerrainHeight === 'function'
      ? sampleTerrainHeight(wx, wz)
      : (sim?.map?.getHeightAtWorld?.(wx, wz) ?? sim?.map?.getHeightAt?.(wx, wz) ?? 0);

  const infVer = (sim as { _influenceVersion?: number } | null | undefined)?._influenceVersion;
  const canCacheInf = typeof infVer === 'number';
  const staticIndex = staticProps.length > 0 ? getSignageSpatialIndex(staticProps, sim) : null;
  if (staticIndex && canCacheInf && (staticIndex.tintVer !== infVer || staticIndex.tintSim !== sim)) {
    staticIndex.tintVer = infVer;
    staticIndex.tintSim = sim;
    staticIndex.tintCache.clear();
  }

  const resolveTint = (
    p: PropInstanceLike,
    wx: number,
    wz: number,
    infCache: Map<PropInstanceLike, RgbTuple | null> | null
  ): RgbTuple => {
    const ownerTeam = (p as { owner?: number; team?: number }).owner ?? (p as { team?: number }).team;
    let infTint: RgbTuple | null;
    if (infCache && canCacheInf) {
      const cached = infCache.get(p);
      if (cached !== undefined) {
        infTint = cached;
      } else {
        infTint = getInfluenceTint(sim, wx, wz);
        infCache.set(p, infTint);
      }
    } else {
      infTint = getInfluenceTint(sim, wx, wz);
    }
    return (
      infTint ||
      (typeof ownerTeam === 'number' && ownerTeam >= 0 ? resolveTeamInfluenceTint(sim, ownerTeam) : null) ||
      PALETTE.vitrix.voltaicMid
    );
  };

  const buildPropMountQuad = (
    p: PropInstanceLike,
    i: number,
    mt: SignageMount,
    m: number,
    isExpansionEntity: boolean,
    tier: 'skyline' | 'street',
    isDeadSign: boolean,
    infCache: Map<PropInstanceLike, RgbTuple | null> | null
  ): SignageQuad => {
    const type = isExpansionEntity ? 'rail_waystation' : p.type;
    const wx = p.x ?? p.wx ?? ((p.tx ?? 0) + 0.5) * TILE_SIZE;
    const wz = p.z ?? p.wz ?? ((p.tz ?? 0) + 0.5) * TILE_SIZE;
    const wy =
      typeof p.y === 'number' && Number.isFinite(p.y)
        ? p.y
        : typeof sampleTerrainHeight === 'function'
          ? sampleTerrainHeight(wx, wz)
          : (sim?.map?.getHeightAtWorld?.(wx, wz) ?? sim?.map?.getHeightAt?.(wx, wz) ?? 0);
    const baseScale = p.scale ?? 1.0;
    const propScaleMult = !isExpansionEntity && isCityBuildingProp(type) ? 1.2 : 1.0;
    const heightScale = !isExpansionEntity && isCityBuildingProp(type) ? 1.18 : 1.0;
    const sc = baseScale * propScaleMult;
    const yaw = p.yaw ?? 0;
    const cosP = Math.cos(yaw);
    const sinP = Math.sin(yaw);

    const maxHp = p.maxHp ?? p.hpMax ?? 0;
    const hpRatio = maxHp > 0 && p.hp !== undefined ? clamp(p.hp / maxHp, 0, 1) : 1.0;
    let glitchAmt = hpRatio < 0.6 ? clamp((0.6 - hpRatio) / 0.6, 0.18, 1.0) : 0.0;
    let tint = resolveTint(p, wx, wz, infCache);
    const seedBase = Math.round((p.seed ?? i * 7 + wx * 0.3 + wz * 0.5) * 10);

    const wfResolved = !isExpansionEntity
      ? resolveWayfindingSlotForProp(p, wayfindingPlan, mt.slotType, mt.yaw || 0)
      : -1;
    // A plate shows only on a mount whose shape is close to the plate's, so it is never stretched.
    const wfSlot = wfResolved >= 0 && isWayfindingMountCompatible(wfResolved, mt.w, mt.h) ? wfResolved : -1;
    let isWayfinding = wfSlot >= 0;
    let slotIndex = isWayfinding ? wfSlot : selectSlotIndex(mt.slotType, seedBase + m);

    // Reactive district tint & substation "POWER LOST" (#96). A sign copies them only while its own
    // tile is in view; otherwise it keeps what it showed then (nothing, until first seen).
    if (!isDeadSign && reactiveState) {
      const tx = wx / TILE_SIZE;
      const tz = wz / TILE_SIZE;
      const signKey = `${type}@${Math.round(wx * 100)},${Math.round(wz * 100)}#${m}`;
      const mapTiles = sim?.map?.size ?? sim?.map?.width ?? 192;
      const signTx = clamp(Math.floor(tx), 0, mapTiles - 1);
      const signTz = clamp(Math.floor(tz), 0, mapTiles - 1);
      let mem = reactiveState.signs.get(signKey);
      if (sampleTileFogState(sim, ignoreFog, signTx, signTz, mapTiles) >= 2) {
        let seenTint: RgbTuple | null = null;
        let seenPowerLost = false;
        for (const distMem of reactiveState.districts.values()) {
          if (distMem.lastSeenTint && Math.hypot(tx - distMem.cx, tz - distMem.cz) <= distMem.radius + 6) {
            seenTint = distMem.lastSeenTint;
            break;
          }
        }
        for (const subMem of reactiveState.substations.values()) {
          if (Math.hypot(tx - subMem.tx, tz - subMem.tz) <= subMem.radius) {
            if (subMem.tint) seenTint = subMem.tint;
            seenPowerLost = subMem.powerLost;
            break;
          }
        }
        mem = { tint: seenTint, powerLost: seenPowerLost };
        reactiveState.signs.set(signKey, mem);
      }
      if (mem) {
        if (mem.tint) tint = mem.tint;
        if (mem.powerLost && (mt.slotType === 'power' || mt.slotType === 'wide' || mt.slotType === 'highway')) {
          isWayfinding = false;
          slotIndex = 9; // sq_telemetry ("POWER LOST") in live atlas
          glitchAmt = Math.max(glitchAmt, 0.35);
        }
      }
    }

    const uv = (isWayfinding ? getWayfindingSlotUv(slotIndex) : getAtlasSlotUv(slotIndex)) as [
      number,
      number,
      number,
      number,
    ];

    const lx = mt.x * sc;
    const ly = mt.y * heightScale * sc;
    const lz = mt.z * sc;
    const cx = wx + lx * cosP + lz * sinP;
    const cy = wy + ly;
    const cz = wz - lx * sinP + lz * cosP;

    const mYaw = mt.yaw || 0;
    const cosM = Math.cos(mYaw);
    const sinM = Math.sin(mYaw);
    const rLx = cosM;
    const rLz = -sinM;
    const nLx = sinM;
    const nLz = cosM;

    const rx = rLx * cosP + rLz * sinP;
    const rz = -rLx * sinP + rLz * cosP;
    const nx = nLx * cosP + nLz * sinP;
    const nz = -nLx * sinP + nLz * cosP;

    const skylineScale = tier === 'skyline' ? 1.24 : 1.0;
    const hw = mt.w * 0.5 * sc * skylineScale;
    const hh = mt.h * 0.5 * heightScale * sc * skylineScale;

    const animMode = resolveSignageAnimMode(mt.slotType, slotIndex, isWayfinding, isDeadSign);

    return {
      cx,
      cy,
      cz,
      rx,
      rz,
      nx,
      nz,
      hw,
      hh,
      uv,
      tint: isDeadSign ? PALETTE.metal.gunmetal : tint,
      // A dead mount neither glitches nor glows (#77): emissive 0 means no glow in signage.frag.
      glitchAmt: mt.dead ? 0.0 : isDeadSign ? 0.0 : glitchAmt,
      emissive: mt.dead ? 0 : isDeadSign ? 0.18 : tier === 'skyline' ? 1.42 : isExpansionEntity ? 1.35 : 1.25,
      seed: (seedBase + m) * 0.13,
      atlas: isWayfinding ? 'wayfinding' : 'live',
      tier,
      slotIndex,
      dead: isDeadSign,
      animMode,
    };
  };

  // Skyline tier (#95): one place-name strip per ranked place from the wayfinding atlas, standing above
  // the tallest sign prop near the place (or above the place itself), turned to face the camera and
  // sized to read from the 102 u camera height. Exempt from the 70 u street cut-off; fog-gated on the
  // place's own tile.
  const skylineSlots = wayfindingPlan?.skylineSlotByPlaceId;
  const places = (
    sim?.map as { worldGraph?: { places?: Array<{ id: number; kind: string; tx: number; tz: number }> } } | undefined
  )?.worldGraph?.places;
  if (skylineSlots && skylineSlots.size > 0 && Array.isArray(places)) {
    const fLen = Math.hypot(camFacingX, camFacingZ) || 1;
    const nx = camFacingX / fLen;
    const nz = camFacingZ / fLen;
    const placeById = new Map(places.map((pl) => [pl.id, pl]));
    // Strips are placed in rank order over every explored place, whatever the camera sees, so a strip
    // never moves as the view pans. A prop carries one strip, and a strip that would stand within
    // SKYLINE_SIGN_MIN_SPACING of a higher-ranked one is left out, so two names never overlap.
    const claimedAnchors = new Set<PropInstanceLike>();
    const placed: Array<readonly [number, number]> = [];
    for (const [placeId, slotIndex] of skylineSlots) {
      if (skylineQuads.length >= MAX_SKYLINE_QUADS) break;
      const pl = placeById.get(placeId);
      if (!pl) continue;
      let wx = (pl.tx + 0.5) * TILE_SIZE;
      let wz = (pl.tz + 0.5) * TILE_SIZE;
      if (!isExplored(wx, wz)) continue;
      let ground = sampleHeight(wx, wz);
      let top = ground + SKYLINE_SIGN_MIN_HEIGHT;
      // Stand on the tallest-ranked sign prop near the place, when there is one.
      const anchor = staticIndex ? findSkylineAnchor(staticIndex, wx, wz, claimedAnchors) : null;
      if (anchor) {
        const ap = anchor.prop;
        wx = ap.x ?? ap.wx ?? ((ap.tx ?? 0) + 0.5) * TILE_SIZE;
        wz = ap.z ?? ap.wz ?? ((ap.tz ?? 0) + 0.5) * TILE_SIZE;
        ground = typeof ap.y === 'number' && Number.isFinite(ap.y) ? ap.y : sampleHeight(wx, wz);
        const city = isCityBuildingProp(ap.type);
        const sc = (ap.scale ?? 1) * (city ? 1.2 : 1);
        let mountTop = 0;
        for (const mt of anchor.mounts) mountTop = Math.max(mountTop, (mt.y + mt.h * 0.5) * (city ? 1.18 : 1) * sc);
        top = Math.max(ground + SKYLINE_SIGN_MIN_HEIGHT, ground + mountTop + SKYLINE_SIGN_GAP);
      }
      let crowded = false;
      for (let k = 0; k < placed.length && !crowded; k++) {
        crowded = Math.hypot(placed[k][0] - wx, placed[k][1] - wz) < SKYLINE_SIGN_MIN_SPACING;
      }
      if (crowded) continue;
      placed.push([wx, wz]);
      if (anchor) claimedAnchors.add(anchor.prop);
      if (
        camBounds &&
        (wx + SKYLINE_SIGN_HALF_W < camBounds.minX ||
          wx - SKYLINE_SIGN_HALF_W > camBounds.maxX ||
          wz + SKYLINE_SIGN_HALF_W < camBounds.minZ ||
          wz - SKYLINE_SIGN_HALF_W > camBounds.maxZ)
      )
        continue;
      skylineQuads.push({
        cx: wx,
        cy: top + SKYLINE_SIGN_HALF_H,
        cz: wz,
        rx: nz,
        rz: -nx,
        nx,
        nz,
        hw: SKYLINE_SIGN_HALF_W,
        hh: SKYLINE_SIGN_HALF_H,
        uv: getWayfindingSlotUv(slotIndex),
        tint: SKYLINE_SIGN_TINT,
        glitchAmt: 0,
        emissive: 1.42,
        seed: placeId * 0.13,
        atlas: 'wayfinding',
        tier: 'skyline',
        slotIndex,
        dead: false,
        animMode: SIGNAGE_ANIM_MODE.STATIC,
      });
    }
  }

  // Street tier (<= 1,024 quads within maxDist = 70 u)
  const emitProp = (
    p: PropInstanceLike,
    i: number,
    isExpansionEntity: boolean,
    infCache: Map<PropInstanceLike, RgbTuple | null> | null,
    indexedMounts: SignageMount[] | null = null
  ): void => {
    if (!p || p.state === 'destroyed') return;
    if (p.hp !== undefined && p.hp <= 0) return;

    const type = isExpansionEntity ? 'rail_waystation' : p.type;
    const mounts = indexedMounts ?? PROP_SIGNAGE_MOUNTS[type];
    if (!mounts || mounts.length === 0) return;

    const wx = p.x ?? p.wx ?? ((p.tx ?? 0) + 0.5) * TILE_SIZE;
    const wz = p.z ?? p.wz ?? ((p.tz ?? 0) + 0.5) * TILE_SIZE;

    const abandonedProp = !isExpansionEntity && isPropInAbandonedZone(p, wx, wz, abandonedAreas);
    if (isDeadPropColorStyle(p.colorStyle) && !abandonedProp) return;

    if (camBounds) {
      if (wx + 6 < camBounds.minX || wx - 6 > camBounds.maxX || wz + 6 < camBounds.minZ || wz - 6 > camBounds.maxZ) {
        return;
      }
    }
    const dx = wx - camTargetX;
    const dz = wz - camTargetZ;
    if (dx * dx + dz * dz > maxD2) return;
    if (!isExplored(wx, wz)) return;

    for (let m = 0; m < mounts.length && streetQuads.length < MAX_STREET_QUADS; m++) {
      const isDeadSign = abandonedProp || Boolean(mounts[m].dead);
      streetQuads.push(buildPropMountQuad(p, i, mounts[m], m, isExpansionEntity, 'street', isDeadSign, infCache));
    }
  };

  if (staticIndex) {
    if (camBounds) {
      const cs = staticIndex.chunkSize;
      const cx0 = clamp(Math.floor((camBounds.minX - 6) / cs), 0, SIGNAGE_CHUNK_GRID - 1);
      const cx1 = clamp(Math.floor((camBounds.maxX + 6) / cs), 0, SIGNAGE_CHUNK_GRID - 1);
      const cz0 = clamp(Math.floor((camBounds.minZ - 6) / cs), 0, SIGNAGE_CHUNK_GRID - 1);
      const cz1 = clamp(Math.floor((camBounds.maxZ + 6) / cs), 0, SIGNAGE_CHUNK_GRID - 1);
      for (let cz = cz0; cz <= cz1 && streetQuads.length < MAX_STREET_QUADS; cz++) {
        for (let cx = cx0; cx <= cx1 && streetQuads.length < MAX_STREET_QUADS; cx++) {
          const bucket = staticIndex.chunks[cz * SIGNAGE_CHUNK_GRID + cx];
          for (let i = 0; i < bucket.length && streetQuads.length < MAX_STREET_QUADS; i++) {
            const entry = bucket[i];
            emitProp(entry.prop, entry.idx, false, staticIndex.tintCache, entry.mounts);
          }
        }
      }
    } else {
      const flat = staticIndex.flat;
      for (let i = 0; i < flat.length && streetQuads.length < MAX_STREET_QUADS; i++) {
        const entry = flat[i];
        emitProp(entry.prop, entry.idx, false, staticIndex.tintCache, entry.mounts);
      }
    }
  }

  for (let i = 0; i < waystations.length && streetQuads.length < MAX_STREET_QUADS; i++) {
    emitProp(waystations[i], i, true, null);
  }

  if (Array.isArray(buildings) && buildings.length > 0) {
    for (let i = 0; i < buildings.length && streetQuads.length < MAX_STREET_QUADS; i++) {
      const b = buildings[i];
      if (!b || b.dead || (b.hp !== undefined && b.hp <= 0)) continue;
      if ((b.buildProgress ?? 1) < 0.98) continue;
      const bType = typeof b.type === 'string' ? b.type : '';
      const mounts = BUILDING_SIGNAGE_MOUNTS[bType];
      if (!mounts || mounts.length === 0) continue;

      const wx = b.x ?? ((b.tx ?? 0) + (b.w ?? 2) * 0.5) * TILE_SIZE;
      const wz = b.z ?? ((b.tz ?? 0) + (b.h ?? 2) * 0.5) * TILE_SIZE;

      if (camBounds) {
        if (wx + 8 < camBounds.minX || wx - 8 > camBounds.maxX || wz + 8 < camBounds.minZ || wz - 8 > camBounds.maxZ) {
          continue;
        }
      }
      const dx = wx - camTargetX;
      const dz = wz - camTargetZ;
      if (dx * dx + dz * dz > maxD2) continue;

      if (!ignoreFog && sim?.fog) {
        const explored =
          typeof isBuildingExplored === 'function'
            ? isBuildingExplored(
                sim,
                b.tx ?? Math.floor(wx / TILE_SIZE),
                b.tz ?? Math.floor(wz / TILE_SIZE),
                b.w ?? 2,
                b.h ?? 2
              )
            : isExplored(wx, wz);
        if (!explored) continue;
      }

      const wy =
        typeof b.y === 'number' && Number.isFinite(b.y)
          ? b.y
          : typeof sampleTerrainHeight === 'function'
            ? sampleTerrainHeight(wx, wz)
            : (sim?.map?.getHeightAtWorld?.(wx, wz) ?? sim?.map?.getHeightAt?.(wx, wz) ?? 0);
      const yaw = b.yaw ?? 0;
      const cosP = Math.cos(yaw);
      const sinP = Math.sin(yaw);

      const maxHp = b.maxHp ?? b.hpMax ?? 0;
      const hpRatio = maxHp > 0 && b.hp !== undefined ? clamp(b.hp / maxHp, 0, 1) : 1.0;
      const glitchAmt = hpRatio < 0.6 ? clamp((0.6 - hpRatio) / 0.6, 0.18, 1.0) : 0.0;
      const teamId = typeof b.team === 'number' ? b.team : 0;
      const tint = resolveTeamInfluenceTint(sim, teamId);
      const seedBase = Math.round((b.seed ?? (typeof b.id === 'number' ? b.id : i) * 11 + wx * 0.25 + wz * 0.45) * 10);

      for (let m = 0; m < mounts.length && streetQuads.length < MAX_STREET_QUADS; m++) {
        const mt = mounts[m];
        const slotIndex = mt.slotType === 'hq' ? getHqSlotIndex(teamId) : selectSlotIndex(mt.slotType, seedBase + m);
        const uv = getAtlasSlotUv(slotIndex) as [number, number, number, number];

        const cx = wx + mt.x * cosP + mt.z * sinP;
        const cy = wy + mt.y;
        const cz = wz - mt.x * sinP + mt.z * cosP;

        const mYaw = mt.yaw || 0;
        const cosM = Math.cos(mYaw);
        const sinM = Math.sin(mYaw);
        const rx = cosM * cosP + -sinM * sinP;
        const rz = -cosM * sinP + -sinM * cosP;
        const nx = sinM * cosP + cosM * sinP;
        const nz = -sinM * sinP + cosM * cosP;

        streetQuads.push({
          cx,
          cy,
          cz,
          rx,
          rz,
          nx,
          nz,
          hw: mt.w * 0.5,
          hh: mt.h * 0.5,
          uv,
          tint,
          glitchAmt,
          emissive: bType === 'yard' ? 1.45 : 1.32,
          seed: (seedBase + m) * 0.17,
          atlas: 'live',
          tier: 'street',
          slotIndex,
        });
      }
    }
  }

  return [...skylineQuads, ...streetQuads];
}

/**
 * Batched WebGL2 renderer pass for live world signage quads.
 */
export class SignagePass {
  gl: GLContextLike;
  batch: DynamicBufferLike | null;
  wayfindingAtlas: WayfindingAtlas | null;
  reactiveState: ReactiveSignState;
  _verts: Float32Array;
  _indices: Uint32Array;
  lastQuadCount: number;

  constructor(gl: GLContextLike) {
    this.gl = gl;
    this.batch = createDynamicBuffer(gl, MAX_SIGNAGE_VERTS, MAX_SIGNAGE_INDICES) as DynamicBufferLike;
    this.wayfindingAtlas = null;
    this.reactiveState = createReactiveSignState();
    this._verts = new Float32Array(MAX_SIGNAGE_VERTS * VERTEX_STRIDE_FLOATS);
    this._indices = new Uint32Array(MAX_SIGNAGE_INDICES);
    this.lastQuadCount = 0;
  }

  private _resolveWayfindingAtlas(
    explicitAtlas: WayfindingAtlas | null | undefined,
    canvas: HTMLCanvasElement | null | undefined
  ): WayfindingAtlas | null {
    if (explicitAtlas) return explicitAtlas;
    if (!this.wayfindingAtlas && typeof this.gl.createTexture === 'function') {
      this.wayfindingAtlas = new WayfindingAtlas(this.gl as unknown as WebGL2RenderingContext, canvas ?? null);
    }
    return this.wayfindingAtlas;
  }

  /**
   * Build and submit 1 batched draw call into the active MRT G-Buffer.
   */
  collect(opts: SignageCollectOptions): SignageQuad[] {
    return collectVisibleSignageQuads(opts);
  }

  draw({
    program,
    atlas,
    wayfindingAtlas = null,
    perfLevel,
    sim,
    camera,
    time = 0,
    staticProps,
    buildings,
    camBounds,
    ignoreFog = false,
    isBuildingExplored = null,
    sampleTerrainHeight = null,
    bindCommonLightingUniforms,
    hdrEnabled = false,
    stats = null,
  }: SignageDrawOptions): void {
    const gl = this.gl;
    if (!program || !atlas || !atlas.enabled || !atlas.texture || !this.batch) {
      this.lastQuadCount = 0;
      return;
    }

    const resolvedPerfLevel = perfLevel ?? 0;
    const wfAtlas = this._resolveWayfindingAtlas(wayfindingAtlas, atlas.canvas);
    if (wfAtlas && sim?.map) {
      wfAtlas.ensureBaked(sim.map as unknown as WayfindingMapInput, resolvedPerfLevel);
    }
    if (sim) {
      // One writer: the atlas applies these gated values inside its own update(), at its next tick.
      updateReactiveSigns(this.reactiveState, sim, ignoreFog);
      atlas.setReactiveSignals?.({
        disasterWarningSec: this.reactiveState.lastSeenDisasterSec,
        zonePowerLost: this.reactiveState.anyVisiblePowerLost,
      });
    }

    const waystations =
      (sim?.worldMechanics as { maglev?: { waystations?: PropInstanceLike[] } } | null | undefined)?.maglev
        ?.waystations ||
      sim?.worldMechanics?.waystations ||
      sim?.waystations ||
      sim?.map?.waystations ||
      [];
    const quads = this.collect({
      staticProps,
      waystations,
      buildings: buildings ?? (sim?.buildings as BuildingSignageLike[] | undefined) ?? [],
      sim,
      wayfindingPlan: wfAtlas?.plan ?? null,
      reactiveState: this.reactiveState,
      camBounds,
      camTargetX: camera?.targetX ?? 0,
      camTargetZ: camera?.targetZ ?? 0,
      camFacingX: camera?.eye ? camera.eye[0] - (camera.targetX ?? 0) : -Math.SQRT1_2,
      camFacingZ: camera?.eye ? camera.eye[2] - (camera.targetZ ?? 0) : Math.SQRT1_2,
      ignoreFog,
      isBuildingExplored,
      sampleTerrainHeight,
    });

    atlas.setPerfLevel?.(resolvedPerfLevel);
    if (typeof atlas.setVisibleSlots === 'function') {
      const visibleLiveSlots = new Set<number>();
      for (let i = 0; i < quads.length; i++) {
        const q = quads[i];
        if (q.atlas !== 'wayfinding' && typeof q.slotIndex === 'number') {
          visibleLiveSlots.add(q.slotIndex);
        }
      }
      atlas.setVisibleSlots(visibleLiveSlots);
    }

    this.lastQuadCount = quads.length;
    if (quads.length === 0) return;

    const verts = this._verts;
    const indices = this._indices;
    let vBase = 0;
    let vFloat = 0;
    let iIdx = 0;

    for (let i = 0; i < quads.length; i++) {
      const q = quads[i];
      const dx = q.rx * q.hw;
      const dz = q.rz * q.hw;
      const [u0, v0, u1, v1] = q.uv;
      const tr = q.tint[0];
      const tg = q.tint[1];
      const tb = q.tint[2];
      const nx = q.nx;
      const nz = q.nz;
      const packedFlagsX =
        clamp(q.glitchAmt, 0, 1) +
        (q.atlas === 'wayfinding' ? 10 : 0) +
        (q.dead ? 20 : 0) +
        Math.max(0, Math.floor(q.animMode ?? 0)) * 100;
      const emissive = q.emissive;
      const seed = q.seed;
      const xL = q.cx - dx;
      const xR = q.cx + dx;
      const zL = q.cz - dz;
      const zR = q.cz + dz;
      const yT = q.cy + q.hh;
      const yB = q.cy - q.hh;

      // TL (u0, v0)
      verts[vFloat++] = xL;
      verts[vFloat++] = yT;
      verts[vFloat++] = zL;
      verts[vFloat++] = nx;
      verts[vFloat++] = 0;
      verts[vFloat++] = nz;
      verts[vFloat++] = u0;
      verts[vFloat++] = v0;
      verts[vFloat++] = tr;
      verts[vFloat++] = tg;
      verts[vFloat++] = tb;
      verts[vFloat++] = packedFlagsX;
      verts[vFloat++] = emissive;
      verts[vFloat++] = seed;

      // TR (u1, v0)
      verts[vFloat++] = xR;
      verts[vFloat++] = yT;
      verts[vFloat++] = zR;
      verts[vFloat++] = nx;
      verts[vFloat++] = 0;
      verts[vFloat++] = nz;
      verts[vFloat++] = u1;
      verts[vFloat++] = v0;
      verts[vFloat++] = tr;
      verts[vFloat++] = tg;
      verts[vFloat++] = tb;
      verts[vFloat++] = packedFlagsX;
      verts[vFloat++] = emissive;
      verts[vFloat++] = seed;

      // BR (u1, v1)
      verts[vFloat++] = xR;
      verts[vFloat++] = yB;
      verts[vFloat++] = zR;
      verts[vFloat++] = nx;
      verts[vFloat++] = 0;
      verts[vFloat++] = nz;
      verts[vFloat++] = u1;
      verts[vFloat++] = v1;
      verts[vFloat++] = tr;
      verts[vFloat++] = tg;
      verts[vFloat++] = tb;
      verts[vFloat++] = packedFlagsX;
      verts[vFloat++] = emissive;
      verts[vFloat++] = seed;

      // BL (u0, v1)
      verts[vFloat++] = xL;
      verts[vFloat++] = yB;
      verts[vFloat++] = zL;
      verts[vFloat++] = nx;
      verts[vFloat++] = 0;
      verts[vFloat++] = nz;
      verts[vFloat++] = u0;
      verts[vFloat++] = v1;
      verts[vFloat++] = tr;
      verts[vFloat++] = tg;
      verts[vFloat++] = tb;
      verts[vFloat++] = packedFlagsX;
      verts[vFloat++] = emissive;
      verts[vFloat++] = seed;

      // Double-triangle CCW winding facing outward (+normal)
      indices[iIdx++] = vBase;
      indices[iIdx++] = vBase + 3;
      indices[iIdx++] = vBase + 2;
      indices[iIdx++] = vBase;
      indices[iIdx++] = vBase + 2;
      indices[iIdx++] = vBase + 1;
      vBase += 4;
    }

    this.batch.update(verts, vBase, indices, iIdx);

    gl.useProgram(program);
    if (typeof bindCommonLightingUniforms === 'function' && camera) {
      bindCommonLightingUniforms(program, camera, time);
    }

    const u = program._uniforms;
    gl.activeTexture(gl.TEXTURE11);
    gl.bindTexture(gl.TEXTURE_2D, atlas.texture);
    if (u.uSignageTex) gl.uniform1i(u.uSignageTex, 11);
    const tex12 = (gl as unknown as { TEXTURE12?: number }).TEXTURE12 ?? 0x84cc;
    gl.activeTexture(tex12);
    gl.bindTexture(gl.TEXTURE_2D, wfAtlas?.texture ?? atlas.texture);
    if (u.uWayfindingTex) gl.uniform1i(u.uWayfindingTex, 12);
    if (u.uDeadSignBrightness) gl.uniform1f(u.uDeadSignBrightness, 0.22);
    if (u.uHdrEnabled) gl.uniform1f(u.uHdrEnabled, hdrEnabled ? 1.0 : 0.0);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-1.0, -1.0);

    gl.bindVertexArray(this.batch.vao);
    gl.drawElements(gl.TRIANGLES, iIdx, gl.UNSIGNED_INT, 0);

    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.enable(gl.CULL_FACE);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    gl.bindVertexArray(null);

    if (stats) {
      stats.drawCalls++;
      stats.triangles += iIdx / 3;
    }
  }

  dispose(): void {
    if (this.wayfindingAtlas) {
      this.wayfindingAtlas.dispose();
      this.wayfindingAtlas = null;
    }
    if (this.batch) {
      this.batch.dispose();
      this.batch = null;
    }
  }
}
