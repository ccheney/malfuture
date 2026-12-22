/**
 * SignagePass — Batched 3D World Signage Overlay Pass for Tier 1 & Tier 2 cyberpunk city props.
 *
 * Maps UV-aligned signage quads onto billboard/marquee faces of visible city props
 * in 1 batched WebGL2 draw call into the MRT G-Buffer (RT0 albedo + RT2 emissive),
 * feeding Bloom, Screen-Space Neon GI, wet puddle reflections, and HDR headroom.
 */

import { TILE_SIZE, clamp } from '../math.js';
import { PALETTE, getActiveColorblindMode, getTeamColor, isSolarpunkMap } from '../../assets/palette.js';
import { WAVE7_SIGNAGE_MOUNTS } from '../../assets/cityPropsWave7.js';
import { SOLARPUNK_SIGNAGE_MOUNTS } from '../../assets/solarpunk/index.js';
import { BUILDINGS, BUILD_RADIUS_TILES } from '../../game/config.js';
import { infrastructureScreens } from '../../assets/environment/infrastructure.js';
import { campaignScreens } from '../../assets/campaign/liveSigns.js';
import { cityScreens } from '../../assets/environment/skyline.js';
import { variantSource } from '../../assets/environment/catalog.js';
import { setStaticSampler } from '../gl.js';
import {
  HERO_ANIM_SLOT_INDICES,
  getAtlasSlotUv,
  getHqSlotIndex,
  SIGNAGE_SLOTS_BY_KIND,
  type SignageState,
} from '../htmlSignageAtlas.js';
import {
  CorpBillboardAtlas,
  getCorpSlotUv,
  resolveCyclingCorpBillboard,
  type CyclingCorpBillboardPick,
} from '../corpBillboardAtlas.js';
import { sampleTileFogState } from './groundLayers.js';
import { SignageBatch } from './signageInstances.js';
import {
  HAZARD_BOARD_RADIUS,
  collectMapHazards,
  wayfindingPropKey,
  type WayfindingSignMapInput,
} from '../../game/map/wayfindingSigns.js';
import {
  WayfindingAtlas,
  getWayfindingSlotUv,
  isWayfindingMountCompatible,
  resolveWayfindingSlotForProp,
  wayfindingMountKeys,
  type WayfindingMapInput,
  type WayfindingPlan,
} from '../wayfindingAtlas.js';
import {
  getFactionColors,
  isCityBuildingProp,
  isDeadPropColorStyle,
  type CameraLike,
  type CullBounds,
  type GLContextLike,
  type ProgramLike,
  type PropInstanceLike,
  type RenderMapLike,
  type RenderSimulationLike,
  type RenderStats,
  type RgbTuple,
} from './programsAndBuffers.js';

export const MAX_STREET_QUADS = 1024;
const MAX_SIGNAGE_DIST = 70.0;

export interface SignageMount {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  yaw?: number;
  slotType: string;
  /** A civic display keeps its dedicated live atlas tile when ad rotation is active. */
  liveOnly?: boolean;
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
  atlas?: 'live' | 'wayfinding' | 'corp';
  tier?: 'street';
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

interface SignageWorldContextOptions {
  hiddenProps?: ReadonlySet<PropInstanceLike>;
  sim?: RenderSimulationLike | null;
  buildings?: ReadonlyArray<BuildingSignageLike>;
  camBounds?: CullBounds | null;
  time?: number;
  ignoreFog?: boolean;
  isBuildingExplored?:
    | ((sim: RenderSimulationLike | null | undefined, tx: number, tz: number, w: number, h: number) => boolean)
    | null;
  sampleTerrainHeight?: ((wx: number, wz: number) => number) | null;
}

export interface SignageCollectOptions extends SignageWorldContextOptions {
  staticProps?: PropInstanceLike[];
  waystations?: PropInstanceLike[];
  wayfindingPlan?: WayfindingPlan | null;
  reactiveState?: ReactiveSignState | null;
  corpAtlasEnabled?: boolean;
  camTargetX?: number;
  camTargetZ?: number;
  maxDist?: number;
  outQuads?: SignageQuad[] | null;
  quadPool?: SignageQuad[] | null;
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
  lastSimRef?: unknown;
  lastTick?: number;
  lastIgnoreFog?: boolean;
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

export interface SignageDrawOptions extends SignageWorldContextOptions {
  program?: ProgramLike | null;
  atlas?: SignageAtlasLike | null;
  wayfindingAtlas?: WayfindingAtlas | null;
  corpAtlas?: CorpBillboardAtlas | null;
  perfLevel?: number;
  camera?: CameraLike | null;
  staticProps?: PropInstanceLike[];
  bindCommonLightingUniforms?: ((program: ProgramLike, camera: CameraLike, time: number) => void) | null;
  hdrEnabled?: boolean;
  stats?: RenderStats | null;
}

/**
 * Exact local-space billboard/marquee mount descriptors matching mesh coordinates in
 * `src/assets/models.js`, `cityPropsWave4.js`, `cityPropsWave5.js`, and `expansionModels.js`.
 */
export const PROP_SIGNAGE_MOUNTS: Record<string, SignageMount[]> = {
  ...campaignScreens,
  // Tier 1 — Dedicated Signage & Commercial Landmarks
  holoMall: [
    { x: 0, y: 1.92, z: 1.965, w: 3.84, h: 0.42, yaw: 0, slotType: 'market' },
    { x: -0.58, y: 4.59, z: 0.565, w: 1.68, h: 0.78, yaw: 0, slotType: 'billboard' },
    { x: -0.58, y: 4.59, z: -0.565, w: 1.68, h: 0.78, yaw: Math.PI, slotType: 'billboard' },
    { x: 2.4, y: 2.15, z: 0.28, w: 0.24, h: 1.64, yaw: 0, slotType: 'tall' },
  ],
  holoArcadePlaza: [
    { x: 0, y: 1.1, z: 0.77, w: 1.88, h: 0.34, yaw: 0, slotType: 'marquee' },
    { x: -0.62, y: 0.5, z: 0.825, w: 0.64, h: 0.4, yaw: 0, slotType: 'billboard' },
    { x: 0.62, y: 0.5, z: 0.825, w: 0.64, h: 0.4, yaw: 0, slotType: 'bounty' },
  ],
  neonCapsuleHotel: [
    { x: -1.045, y: 2.0, z: 0.24, w: 0.38, h: 1.84, yaw: -Math.PI * 0.5, slotType: 'hotel' },
    { x: 0.32, y: 2.88, z: 0.94, w: 0.7, h: 0.15, yaw: 0, slotType: 'marquee' },
    { x: 0.2, y: 1.92, z: 0.96, w: 1.24, h: 0.62, yaw: 0, slotType: 'billboard' },
  ],
  holoMonument: [{ x: 0, y: 2.22, z: 0.31, w: 0.48, h: 0.48, yaw: 0, slotType: 'monument' }],
  rail_waystation: [{ x: 0, y: 2.25, z: 1.075, w: 2.34, h: 0.3, yaw: 0, slotType: 'maglev' }],
  monorailStation: [{ x: 0, y: 1.5, z: 0.825, w: 2.8, h: 0.18, yaw: 0, slotType: 'maglev' }],

  // Tier 2 — Megacity Skyline & District Props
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
  viaductDeck: [{ x: 2.87, y: 0.3, z: 0, w: 1.24, h: 0.24, yaw: Math.PI * 0.5, slotType: 'highway' }],
  roofedTunnelPortal: [{ x: 0, y: 2.22, z: 1.17, w: 2.04, h: 0.28, yaw: 0, slotType: 'tunnel' }],
  causewayCulvert: [{ x: 2.87, y: 0.92, z: 0, w: 0.86, h: 0.24, yaw: Math.PI * 0.5, slotType: 'highway' }],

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
  ...SOLARPUNK_SIGNAGE_MOUNTS,

  ...infrastructureScreens,
  ...cityScreens,
  // Wave 7 Ruins & Megastructure dead/unlit sign mounts (#70)
  deadBillboardFrame: [{ x: 0, y: 2.07, z: 0.1, w: 2.18, h: 0.96, yaw: 0, slotType: 'wide', dead: true }],
  signBoneyardHeap: [{ x: -0.18, y: 0.82, z: -0.2, w: 1.42, h: 0.74, yaw: 0.28, slotType: 'wide', dead: true }],

  // Wave 7 Settlement sign mounts (#72)
  marketStall: [{ x: 0, y: 1.78, z: 0.82, w: 0.86, h: 0.28, yaw: 0, slotType: 'market' }],
  shrineGate: [{ x: 0, y: 2.34, z: 0.16, w: 0.64, h: 0.22, yaw: 0, slotType: 'monument' }],

  // District, roadside & campaign architectural screens with pre-built physical housings
  skylineDriveIn: [{ x: 0, y: 1.135, z: -0.565, w: 1.6, h: 0.84, yaw: 0, slotType: 'billboard' }],
  alleyStarlightCinema: [{ x: 0, y: 1.23, z: 0.985, w: 1.72, h: 0.48, yaw: 0, slotType: 'billboard' }],
  alleyJoystickHall: [{ x: 0, y: 1.48, z: 0.798, w: 1.12, h: 0.72, yaw: 0, slotType: 'billboard' }],
  alleyHighball: [{ x: 0, y: 1.75, z: 0.03, w: 1.32, h: 0.68, yaw: 0, slotType: 'billboard' }],
};

for (const [skin, source] of Object.entries(variantSource)) {
  if (!PROP_SIGNAGE_MOUNTS[skin] && PROP_SIGNAGE_MOUNTS[source])
    PROP_SIGNAGE_MOUNTS[skin] = PROP_SIGNAGE_MOUNTS[source];
}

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

function selectCorpBillboardSlot(
  propType: string,
  slotType: string,
  mountIdx: number,
  seedBase: number,
  wx: number,
  wz: number,
  aspect: number,
  timeSec: number,
  hasMultipleHumans: boolean
): CyclingCorpBillboardPick | null {
  // Never override roster marquees (multiplayer player callsigns) or severely tall/ultra-thin strips.
  if (propType === 'guestMarquee') return null;
  if (slotType !== 'billboard' && (aspect < 1.25 || aspect > 3.7)) return null;

  const signHash =
    (Math.imul(seedBase + 131, 2654435761) ^
      Math.imul(mountIdx + 17, 1013904223) ^
      Math.imul(Math.round(wx * 4) + 37, 2246822519) ^
      Math.imul(Math.round(wz * 4) + 73, 3266489917)) >>>
    0;

  // Explicit 2:1 billboard mounts, drive-ins, cinema panels, hologram pads & notice boards always show cycling billboards.
  if (
    slotType === 'billboard' ||
    propType === 'cinemaPanel' ||
    propType === 'hologramProjectorPad' ||
    propType === 'spNoticeBoard' ||
    propType === 'skylineDriveIn'
  ) {
    return resolveCyclingCorpBillboard(signHash, timeSec);
  }
  if (propType === 'holoBillboard') {
    const keepLiveMod = hasMultipleHumans ? 4 : 7;
    if (signHash % keepLiveMod === 0) return null;
    return resolveCyclingCorpBillboard(signHash, timeSec);
  }
  if (propType === 'neonBillboardStack' && (mountIdx === 1 || mountIdx === 2)) {
    return resolveCyclingCorpBillboard(signHash, timeSec);
  }
  if (slotType === 'wide' || slotType === 'news' || slotType === 'marquee') {
    // ~80% bespoke cycling SVG billboards, ~20% live reactive market/bounty/faction ticker signage
    if (signHash % 5 === 0) return null;
    return resolveCyclingCorpBillboard(signHash, timeSec);
  }
  return null;
}

function resolveTeamInfluenceTint(sim: RenderSimulationLike | null | undefined, teamId: number): RgbTuple {
  const teams = Array.isArray(sim?.teams) ? sim.teams : [];
  const teamObj = teams[teamId] as { faction?: string; colorIndex?: number } | undefined;
  const defaultFaction = teamId === 1 ? 'glassbone' : teamId === 2 ? 'chitin' : 'ironbloom';
  const faction = (typeof teamObj?.faction === 'string' && teamObj.faction) || defaultFaction;
  const cbMode = getActiveColorblindMode();

  const isTwoPlayerDistinct =
    teams.length <= 2 &&
    (teams.length < 2 || (teams[0]?.faction || 'ironbloom') !== (teams[1]?.faction || 'glassbone'));

  if (cbMode === 'normal' && isTwoPlayerDistinct && teamId <= 1) {
    const fc = getFactionColors(faction);
    return fc.glow || fc.primary || fc.secondary;
  }

  const tc = getTeamColor((typeof teamObj?.colorIndex === 'number' ? teamObj.colorIndex : undefined) ?? teamId, cbMode);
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
  wx: number;
  wz: number;
  type: string;
  mounts: SignageMount[];
  signKeys: string[];
  wayfindingKeys: ReturnType<typeof wayfindingMountKeys>[];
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
  tintCbMode?: string;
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
      const propKey = wayfindingPropKey({ type: p.type, x: wx, z: wz });
      const signKeys = mounts.map((_mt, m) => `${propKey}#${m}`);
      const wayfindingKeys = mounts.map((mt) => wayfindingMountKeys(propKey, p.type, mt.yaw || 0));
      const entry = { prop: p, idx: i, wx, wz, type: p.type, mounts, signKeys, wayfindingKeys };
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

const EMPTY_ABANDONED_AREAS: AbandonedSiteArea[] = [];
const _abandonedAreasCache = new WeakMap<object, AbandonedSiteArea[]>();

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
  if (!Array.isArray(sites) || sites.length === 0) return EMPTY_ABANDONED_AREAS;
  const cached = _abandonedAreasCache.get(sites);
  if (cached) return cached;
  const out: AbandonedSiteArea[] = [];
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    if (!s || s.state !== 'abandoned') continue;
    const wx = s.x ?? ((s.tx ?? 0) + 0.5) * TILE_SIZE;
    const wz = s.z ?? ((s.tz ?? 0) + 0.5) * TILE_SIZE;
    const fpMax = Math.max(s.footprint?.[0] ?? 4, s.footprint?.[1] ?? 4, (s.padRadius ?? 2) * 2);
    out.push({ wx, wz, radius: (fpMax * 0.5 + 3.5) * TILE_SIZE });
  }
  _abandonedAreasCache.set(sites, out);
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

function withinSignRadius(dx: number, dz: number, radius: number): boolean {
  // Reject distant zones cheaply. Keep the original inclusive distance test near the edge.
  return Math.abs(dx) <= radius && Math.abs(dz) <= radius && Math.hypot(dx, dz) <= radius;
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
  const simTick = (sim as { tick?: number }).tick;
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
    state.lastSimRef = null;
    state.lastTick = undefined;
    state.districts.clear();
    state.substations.clear();
    state.signs.clear();
    state.lastSeenDisasterSec = null;
    state.anyVisiblePowerLost = false;
  }

  if (
    typeof simTick === 'number' &&
    state.lastSimRef === sim &&
    state.lastTick === simTick &&
    state.lastIgnoreFog === ignoreFog
  ) {
    return state;
  }
  if (typeof simTick === 'number') {
    state.lastSimRef = sim;
    state.lastTick = simTick;
    state.lastIgnoreFog = ignoreFog;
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
        const d2 = (bx - dWx) * (bx - dWx) + (bz - dWz) * (bz - dWz);
        if (!(d2 <= radSq && d2 < bestDistSq)) continue;
        if (b.team !== localTeam) {
          const btx = clamp(Math.floor(bx / TILE_SIZE), 0, mapSize - 1);
          const btz = clamp(Math.floor(bz / TILE_SIZE), 0, mapSize - 1);
          if (sampleTileFogState(sim, ignoreFog, btx, btz, mapSize) < 2) continue;
        }
        bestDistSq = d2;
        owner = b.team;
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
  hiddenProps,
  waystations = [],
  buildings = [],
  sim = null,
  wayfindingPlan = null,
  reactiveState = null,
  corpAtlasEnabled = false,
  camBounds = null,
  camTargetX = 0,
  camTargetZ = 0,
  maxDist = MAX_SIGNAGE_DIST,
  time = 0,
  ignoreFog = false,
  isBuildingExplored = null,
  sampleTerrainHeight = null,
  outQuads = null,
  quadPool = null,
}: SignageCollectOptions): SignageQuad[] {
  const streetQuads: SignageQuad[] = outQuads ?? [];
  streetQuads.length = 0;
  let poolCursor = 0;
  const allocQuad = (
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    rz: number,
    nx: number,
    nz: number,
    hw: number,
    hh: number,
    uv: [number, number, number, number],
    tint: RgbTuple,
    glitchAmt: number,
    emissive: number,
    seed: number,
    atlas: 'live' | 'wayfinding' | 'corp',
    slotIndex: number,
    dead: boolean | undefined,
    animMode: number | undefined
  ): SignageQuad => {
    if (quadPool) {
      let q = quadPool[poolCursor];
      if (!q) {
        q = {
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
          tint,
          glitchAmt,
          emissive,
          seed,
          atlas,
          tier: 'street',
          slotIndex,
          dead,
          animMode,
        };
        quadPool[poolCursor] = q;
      } else {
        q.cx = cx;
        q.cy = cy;
        q.cz = cz;
        q.rx = rx;
        q.rz = rz;
        q.nx = nx;
        q.nz = nz;
        q.hw = hw;
        q.hh = hh;
        q.uv = uv;
        q.tint = tint;
        q.glitchAmt = glitchAmt;
        q.emissive = emissive;
        q.seed = seed;
        q.atlas = atlas;
        q.tier = 'street';
        q.slotIndex = slotIndex;
        q.dead = dead;
        q.animMode = animMode;
      }
      poolCursor++;
      return q;
    }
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
      tint,
      glitchAmt,
      emissive,
      seed,
      atlas,
      tier: 'street',
      slotIndex,
      dead,
      animMode,
    };
  };
  const maxD2 = maxDist * maxDist;
  const isSolarpunk = isSolarpunkMap(sim?.map);
  const simTeams = Array.isArray(sim?.teams) ? (sim.teams as Array<{ isHuman?: boolean }>) : [];
  let humanTeamCount = 0;
  for (let ti = 0; ti < simTeams.length; ti++) {
    if (simTeams[ti]?.isHuman) humanTeamCount++;
  }
  const hasMultipleHumans = humanTeamCount >= 2;
  const solarpunkNeutralTint: RgbTuple = [0.957, 0.91, 0.808];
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

  const cbMode = getActiveColorblindMode();
  const infVer = (sim as { _influenceVersion?: number } | null | undefined)?._influenceVersion;
  const canCacheInf = typeof infVer === 'number';
  const staticIndex = staticProps.length > 0 ? getSignageSpatialIndex(staticProps, sim) : null;
  if (
    staticIndex &&
    ((canCacheInf && (staticIndex.tintVer !== infVer || staticIndex.tintSim !== sim)) ||
      staticIndex.tintCbMode !== cbMode)
  ) {
    staticIndex.tintVer = canCacheInf ? infVer : staticIndex.tintVer;
    staticIndex.tintSim = sim;
    staticIndex.tintCbMode = cbMode;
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
      (isSolarpunk ? solarpunkNeutralTint : PALETTE.vitrix.voltaicMid)
    );
  };

  const buildPropMountQuad = (
    p: PropInstanceLike,
    i: number,
    mt: SignageMount,
    m: number,
    isExpansionEntity: boolean,
    isDeadSign: boolean,
    infCache: Map<PropInstanceLike, RgbTuple | null> | null,
    entry?: SignageIndexEntry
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
    const propScaleMult = !isExpansionEntity && isCityBuildingProp(variantSource[type] ?? type) ? 1.2 : 1.0;
    const heightScale = !isExpansionEntity && isCityBuildingProp(variantSource[type] ?? type) ? 1.18 : 1.0;
    const sc = baseScale * propScaleMult;
    const yaw = p.yaw ?? 0;
    const cosP = Math.cos(yaw);
    const sinP = Math.sin(yaw);

    const maxHp = p.maxHp ?? p.hpMax ?? 0;
    const hpRatio = maxHp > 0 && p.hp !== undefined ? clamp(p.hp / maxHp, 0, 1) : 1.0;
    let glitchAmt = hpRatio < 0.6 ? clamp((0.6 - hpRatio) / 0.6, 0.18, 1.0) : 0.0;
    let tint = resolveTint(p, wx, wz, infCache);
    const seedBase = Math.round((p.seed ?? i * 7 + wx * 0.3 + wz * 0.5) * 10);

    const keys =
      entry && entry.type === type && entry.wx === wx && entry.wz === wz ? entry.wayfindingKeys[m] : undefined;
    const wfResolved =
      !mt.liveOnly && !isExpansionEntity && mt.slotType !== 'billboard'
        ? resolveWayfindingSlotForProp(p, wayfindingPlan, mt.slotType, mt.yaw || 0, keys)
        : -1;
    // A plate shows only on a mount whose shape is close to the plate's, so it is never stretched.
    const wfSlot = wfResolved >= 0 && isWayfindingMountCompatible(wfResolved, mt.w, mt.h) ? wfResolved : -1;
    let isWayfinding = wfSlot >= 0;
    const aspect = mt.w / Math.max(0.01, mt.h);
    const corpPick =
      !mt.liveOnly && corpAtlasEnabled && !isExpansionEntity && !isWayfinding
        ? selectCorpBillboardSlot(type, mt.slotType, m, seedBase, wx, wz, aspect, time, hasMultipleHumans)
        : null;
    let isCorp = corpPick !== null;
    if (corpPick && corpPick.transitionPulse > 0 && !isSolarpunk && !isDeadSign) {
      glitchAmt = Math.max(glitchAmt, corpPick.transitionPulse * 0.24);
    }
    let slotIndex = isWayfinding
      ? wfSlot
      : corpPick !== null
        ? corpPick.slotIndex
        : selectSlotIndex(mt.slotType, seedBase + m);

    // Reactive district tint & substation "POWER LOST" (#96). A sign copies them only while its own
    // tile is in view; otherwise it keeps what it showed then (nothing, until first seen).
    if (!isDeadSign && reactiveState) {
      const tx = wx / TILE_SIZE;
      const tz = wz / TILE_SIZE;
      const signKey = entry?.signKeys[m] ?? `${type}@${Math.round(wx * 100)},${Math.round(wz * 100)}#${m}`;
      const mapTiles = sim?.map?.size ?? sim?.map?.width ?? 192;
      const signTx = clamp(Math.floor(tx), 0, mapTiles - 1);
      const signTz = clamp(Math.floor(tz), 0, mapTiles - 1);
      let mem = reactiveState.signs.get(signKey);
      if (sampleTileFogState(sim, ignoreFog, signTx, signTz, mapTiles) >= 2) {
        let seenTint: RgbTuple | null = null;
        let seenPowerLost = false;
        for (const distMem of reactiveState.districts.values()) {
          if (distMem.lastSeenTint && withinSignRadius(tx - distMem.cx, tz - distMem.cz, distMem.radius + 6)) {
            seenTint = distMem.lastSeenTint;
            break;
          }
        }
        for (const subMem of reactiveState.substations.values()) {
          if (withinSignRadius(tx - subMem.tx, tz - subMem.tz, subMem.radius)) {
            if (subMem.tint) seenTint = subMem.tint;
            seenPowerLost = subMem.powerLost;
            break;
          }
        }
        if (!mem || mem.tint !== seenTint || mem.powerLost !== seenPowerLost) {
          mem = { tint: seenTint, powerLost: seenPowerLost };
          reactiveState.signs.set(signKey, mem);
        }
      }
      if (mem) {
        if (mem.tint) tint = mem.tint;
        if (
          mem.powerLost &&
          (mt.slotType === 'power' ||
            mt.slotType === 'wide' ||
            mt.slotType === 'billboard' ||
            mt.slotType === 'highway')
        ) {
          isWayfinding = false;
          isCorp = false;
          slotIndex = 9; // sq_telemetry ("POWER LOST") in live atlas
          glitchAmt = Math.max(glitchAmt, 0.35);
        }
      }
    }

    const uv = (
      isCorp ? getCorpSlotUv(slotIndex) : isWayfinding ? getWayfindingSlotUv(slotIndex) : getAtlasSlotUv(slotIndex)
    ) as [number, number, number, number];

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

    const hw = mt.w * 0.5 * sc;
    const hh = mt.h * 0.5 * heightScale * sc;

    const civic = mt.liveOnly && mt.slotType === 'roster';
    const animMode =
      civic || isSolarpunk || isCorp
        ? SIGNAGE_ANIM_MODE.STATIC
        : resolveSignageAnimMode(mt.slotType, slotIndex, isWayfinding, isDeadSign);

    return allocQuad(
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
      isDeadSign ? PALETTE.metal.gunmetal : tint,
      // A dead mount neither glitches nor glows (#77); Solarpunk Art Nouveau enamel boards never glitch.
      isSolarpunk ? 0.0 : mt.dead ? 0.0 : isDeadSign ? 0.0 : glitchAmt,
      mt.dead ? 0 : isDeadSign ? 0.18 : isSolarpunk || civic ? 0.78 : isCorp ? 1.0 : isExpansionEntity ? 1.35 : 1.25,
      (seedBase + m) * 0.13,
      isCorp ? 'corp' : isWayfinding ? 'wayfinding' : 'live',
      slotIndex,
      isDeadSign,
      animMode
    );
  };

  // Street tier (<= 1,024 quads within maxDist = 70 u)
  const emitProp = (
    p: PropInstanceLike,
    i: number,
    isExpansionEntity: boolean,
    infCache: Map<PropInstanceLike, RgbTuple | null> | null,
    entry?: SignageIndexEntry
  ): void => {
    if (!p || p.state === 'destroyed' || hiddenProps?.has(p)) return;
    if (p.hp !== undefined && p.hp <= 0) return;

    const type = isExpansionEntity ? 'rail_waystation' : p.type;
    const mounts = entry?.mounts ?? PROP_SIGNAGE_MOUNTS[type];
    if (!mounts || mounts.length === 0) return;

    const wx = p.x ?? p.wx ?? ((p.tx ?? 0) + 0.5) * TILE_SIZE;
    const wz = p.z ?? p.wz ?? ((p.tz ?? 0) + 0.5) * TILE_SIZE;

    if (camBounds) {
      if (wx + 6 < camBounds.minX || wx - 6 > camBounds.maxX || wz + 6 < camBounds.minZ || wz - 6 > camBounds.maxZ) {
        return;
      }
    }
    const dx = wx - camTargetX;
    const dz = wz - camTargetZ;
    if (dx * dx + dz * dz > maxD2) return;
    if (!isExplored(wx, wz)) return;

    const abandonedProp = !isExpansionEntity && isPropInAbandonedZone(p, wx, wz, abandonedAreas);
    if (isDeadPropColorStyle(p.colorStyle) && !abandonedProp) return;

    for (let m = 0; m < mounts.length && streetQuads.length < MAX_STREET_QUADS; m++) {
      const isDeadSign = abandonedProp || Boolean(mounts[m].dead);
      streetQuads.push(buildPropMountQuad(p, i, mounts[m], m, isExpansionEntity, isDeadSign, infCache, entry));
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
            emitProp(entry.prop, entry.idx, false, staticIndex.tintCache, entry);
          }
        }
      }
    } else {
      const flat = staticIndex.flat;
      for (let i = 0; i < flat.length && streetQuads.length < MAX_STREET_QUADS; i++) {
        const entry = flat[i];
        emitProp(entry.prop, entry.idx, false, staticIndex.tintCache, entry);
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
      const teamState = (sim?.teams as Array<{ lowPower?: boolean }> | undefined)?.[teamId];
      const poweredOff = Boolean((b as { poweredOff?: boolean }).poweredOff);
      const lowPower = Boolean((b as { lowPower?: boolean }).lowPower || teamState?.lowPower);
      const baseEmissive = bType === 'yard' ? 1.45 : 1.32;
      const bEmissive = poweredOff
        ? 0.08
        : lowPower
          ? baseEmissive * (0.45 + 0.1 * Math.sin(time * 13.7 + i * 2.3) * Math.sin(time * 5.3 + i))
          : baseEmissive;
      const bGlitch = isSolarpunk
        ? 0.0
        : poweredOff
          ? Math.max(glitchAmt, 0.35)
          : lowPower
            ? Math.max(glitchAmt, 0.18)
            : glitchAmt;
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

        streetQuads.push(
          allocQuad(
            cx,
            cy,
            cz,
            rx,
            rz,
            nx,
            nz,
            mt.w * 0.5,
            mt.h * 0.5,
            uv,
            tint,
            bGlitch,
            bEmissive,
            (seedBase + m) * 0.17,
            'live',
            slotIndex,
            undefined,
            undefined
          )
        );
      }
    }
  }

  return streetQuads;
}

/**
 * Batched WebGL2 renderer pass for live world signage quads.
 */
export class SignagePass {
  gl: GLContextLike;
  batch: SignageBatch | null;
  wayfindingAtlas: WayfindingAtlas | null;
  corpAtlas: CorpBillboardAtlas | null;
  reactiveState: ReactiveSignState;
  _quadsScratch: SignageQuad[];
  _quadsPool: SignageQuad[];
  _visibleLiveSlots: Set<number>;
  lastQuadCount: number;

  constructor(gl: GLContextLike) {
    this.gl = gl;
    this.batch = new SignageBatch(gl, MAX_STREET_QUADS);
    this.wayfindingAtlas = null;
    this.corpAtlas = null;
    this.reactiveState = createReactiveSignState();
    this._quadsScratch = [];
    this._quadsPool = [];
    this._visibleLiveSlots = new Set();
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

  private _resolveCorpAtlas(
    explicitAtlas: CorpBillboardAtlas | null | undefined,
    canvas: HTMLCanvasElement | null | undefined
  ): CorpBillboardAtlas | null {
    if (explicitAtlas) return explicitAtlas;
    if (!this.corpAtlas && typeof this.gl.createTexture === 'function') {
      this.corpAtlas = new CorpBillboardAtlas(this.gl as unknown as WebGL2RenderingContext, canvas ?? null);
    }
    return this.corpAtlas;
  }

  /** Bake the wayfinding atlas & start decoding corporate SVG billboards ahead of the first draw (#104). */
  warmUpWayfindingAtlas(
    map: WayfindingMapInput | RenderMapLike | null | undefined,
    canvas: HTMLCanvasElement | null | undefined = null,
    perfLevel = 0
  ): WayfindingAtlas | null {
    const wfAtlas = this._resolveWayfindingAtlas(null, canvas);
    if (wfAtlas && map) {
      wfAtlas.ensureBaked(map as unknown as WayfindingMapInput, perfLevel);
    }
    this._resolveCorpAtlas(null, canvas);
    return wfAtlas;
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
    corpAtlas = null,
    perfLevel,
    sim,
    camera,
    time = 0,
    staticProps,
    hiddenProps,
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
    const resolvedCorpAtlas = this._resolveCorpAtlas(corpAtlas, atlas.canvas);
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
      hiddenProps,
      waystations,
      buildings: buildings ?? (sim?.buildings as BuildingSignageLike[] | undefined) ?? [],
      sim,
      wayfindingPlan: wfAtlas?.plan ?? null,
      reactiveState: this.reactiveState,
      corpAtlasEnabled: Boolean(resolvedCorpAtlas?.enabled && resolvedCorpAtlas?.texture),
      camBounds,
      camTargetX: camera?.targetX ?? 0,
      camTargetZ: camera?.targetZ ?? 0,
      time,
      ignoreFog,
      isBuildingExplored,
      sampleTerrainHeight,
      outQuads: this._quadsScratch,
      quadPool: this._quadsPool,
    });

    atlas.setPerfLevel?.(resolvedPerfLevel);
    if (typeof atlas.setVisibleSlots === 'function') {
      const visibleLiveSlots = this._visibleLiveSlots;
      visibleLiveSlots.clear();
      for (let i = 0; i < quads.length; i++) {
        const q = quads[i];
        if (q.atlas === 'live' && typeof q.slotIndex === 'number') {
          visibleLiveSlots.add(q.slotIndex);
        }
      }
      atlas.setVisibleSlots(visibleLiveSlots);
    }

    // Keep the selection budget, fog memories and atlas refreshes independent of clipping.
    this.lastQuadCount = this.batch.pack(quads, camera?.viewProj);
    if (!this.lastQuadCount) return;

    gl.useProgram(program);
    if (typeof bindCommonLightingUniforms === 'function' && camera) {
      bindCommonLightingUniforms(program, camera, time);
    }

    const u = program._uniforms;
    const gl2 = gl as unknown as WebGL2RenderingContext;
    gl.activeTexture(gl.TEXTURE11);
    gl.bindTexture(gl.TEXTURE_2D, atlas.texture);
    setStaticSampler(gl2, program, 'uSignageTex', u.uSignageTex, 11);
    const tex12 = (gl as unknown as { TEXTURE12?: number }).TEXTURE12 ?? 0x84cc;
    gl.activeTexture(tex12);
    gl.bindTexture(gl.TEXTURE_2D, wfAtlas?.texture ?? atlas.texture);
    setStaticSampler(gl2, program, 'uWayfindingTex', u.uWayfindingTex, 12);
    const tex13 = (gl as unknown as { TEXTURE13?: number }).TEXTURE13 ?? 0x84cd;
    gl.activeTexture(tex13);
    gl.bindTexture(gl.TEXTURE_2D, resolvedCorpAtlas?.texture ?? atlas.texture);
    setStaticSampler(gl2, program, 'uCorpSignageTex', u.uCorpSignageTex, 13);
    if (u.uDeadSignBrightness) gl.uniform1f(u.uDeadSignBrightness, 0.22);
    if (u.uHdrEnabled) gl.uniform1f(u.uHdrEnabled, hdrEnabled ? 1.0 : 0.0);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-1.0, -1.0);

    this.batch.draw(this.lastQuadCount);

    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.enable(gl.CULL_FACE);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    gl.bindVertexArray(null);

    if (stats) {
      stats.drawCalls++;
      stats.triangles += this.lastQuadCount * 2;
    }
  }

  dispose(freeGpu = true): void {
    if (this.wayfindingAtlas) {
      this.wayfindingAtlas.dispose(freeGpu);
      this.wayfindingAtlas = null;
    }
    if (this.corpAtlas) {
      this.corpAtlas.dispose(freeGpu);
      this.corpAtlas = null;
    }
    if (this.batch) {
      if (freeGpu && !this.gl?.isContextLost?.()) {
        this.batch.dispose();
      }
      this.batch = null;
    }
  }
}
