/**
 * Shared constants, map presets metadata, urban prop catalogs, and pure noise/grid helpers.
 */

import { MAP_SIZE, SeededRNG, clamp, lerp } from '../../engine/math.js';
import {
  MAPGEN_VERSION,
  type CitadelBlueprintHint,
  type CitadelBlueprintStructureHint,
  type CoverField,
  type Crossing,
  type CrossingKind,
  type GauntletScript,
  type Link,
  type LinkClass,
  type MapFields,
  type MapId,
  type MapLandUseZones,
  type MapTheme,
  type MonolithSiegeSplit,
  type Place,
  type PlaceKind,
  type RoleSpawns,
  type SceneSite,
  type SiegePortalDef,
  type WorldGraph,
  type ZoneId,
} from '../types.js';
import { EXPANSION_MAPS } from '../expansionConfig.js';
import { pointToSegmentDist } from './worldGraph.js';
import {
  WAVE2_MAPS,
  WAVE2_MAP_CATALOG,
  WAVE2_MAP_BY_ID,
  WAVE2_MAP_SEEDS,
  WAVE2_HAZARD_CONFIG,
} from '../wave2MapConfig.js';
import { DEFAULT_SCENE_KITS } from './sceneKits/index.js';
import { SOLARPUNK_KERB_PASSABLE_ACCENTS, SOLARPUNK_SKYLINE_SIGN_PROP_TYPES } from './solarpunkPools.js';

export const SURVIVAL_MAP_SEEDS: Record<string, number> = {
  bastion_caldera: 18401,
  spire_causeway: 18402,
  deadlock_precinct: 18403,
};

export const NOMAD_MAP_SEEDS: Record<string, number> = {
  caravan_wastes: 20101,
};

export const SIEGE_MAP_SEEDS: Record<string, number> = {
  monolith_citadel: 19601,
  iron_bastion: 19602,
};

export const GAUNTLET_MAP_SEEDS: Record<string, number> = {
  gauntlet_blackout: 21101,
  gauntlet_cryo_pass: 21102,
  gauntlet_causeway: 21103,
};

export {
  MAPGEN_VERSION,
  WAVE2_MAPS,
  WAVE2_MAP_CATALOG,
  WAVE2_MAP_BY_ID,
  WAVE2_HAZARD_CONFIG,
  EXPANSION_MAPS,
  type CitadelBlueprintHint,
  type CitadelBlueprintStructureHint,
  type CoverField,
  type Crossing,
  type CrossingKind,
  type GauntletScript,
  type Link,
  type LinkClass,
  type MapFields,
  type MapLandUseZones,
  type MonolithSiegeSplit,
  type Place,
  type PlaceKind,
  type RoleSpawns,
  type SceneSite,
  type SiegePortalDef,
  type WorldGraph,
  type ZoneId,
};

/** Alloy in the base scrap deposit beside each spawn (1.35x boosted for grand battles). */
export const STARTER_SCRAP_ALLOY = 18900;
/** Alloy in each contested scrap yard out on the map (1.35x boosted for grand battles). */
export const CONTESTED_SCRAP_ALLOY = 4320;

export const LEGACY_GEN_SIZE = 144;
export const DEAD_COLOR_STYLE = 10;

export const HAZARD_FAMILY_HUES = {
  acid: '#66ff33',
  cryo: '#aaf4ff',
  heat: '#ff9914',
  emp: '#b34dff',
} as const;

export const HAZARD_RESERVED_HUE_SET: ReadonlySet<string> = new Set<string>(Object.values(HAZARD_FAMILY_HUES));

export type HazardHueFamily = keyof typeof HAZARD_FAMILY_HUES;

/**
 * A hazard family's hue band (#80): hues within this many degrees of the family hue, at HSL saturation
 * above `HAZARD_HUE_BAND_MIN_SATURATION`, read as that hazard. Non-hazard scenery keeps out of the band
 * of every family a map has. 6 degrees: at 10, eight of the ten district neon styles fall in a band
 * and a map with heat, cryo and EMP hazards would have two styles left for four regions.
 */
export const HAZARD_HUE_BAND_HALF_WIDTH = 6;
export const HAZARD_HUE_BAND_MIN_SATURATION = 0.5;

/** Hue in degrees [0, 360) and HSL saturation of a linear RGB colour in 0..1. */
export function rgbHueSaturation(r: number, g: number, b: number): [number, number] {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  if (d <= 0) return [0, 0];
  const l = (mx + mn) * 0.5;
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return [h, s];
}

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const HAZARD_FAMILY_HUE_DEG: ReadonlyArray<[HazardHueFamily, number]> = (
  Object.keys(HAZARD_FAMILY_HUES) as HazardHueFamily[]
).map((f) => [f, rgbHueSaturation(...hexRgb(HAZARD_FAMILY_HUES[f]))[0]]);

/** The hazard family whose hue band holds this colour, or null (`#rrggbb` or linear RGB 0..1). */
export function hazardHueBandOf(color: string | readonly [number, number, number]): HazardHueFamily | null {
  const [r, g, b] = typeof color === 'string' ? hexRgb(color) : color;
  const [h, s] = rgbHueSaturation(r, g, b);
  if (s <= HAZARD_HUE_BAND_MIN_SATURATION) return null;
  for (const [family, fh] of HAZARD_FAMILY_HUE_DEG) {
    const d = Math.abs(h - fh);
    if (Math.min(d, 360 - d) <= HAZARD_HUE_BAND_HALF_WIDTH) return family;
  }
  return null;
}

/**
 * Props that are a hazard's own cause or rule building (#80): their lights may carry the family's hue.
 * Every other prop light, scene emitter and district style keeps out of the bands.
 */
export const HAZARD_SOURCE_PROP_TYPES: ReadonlySet<string> = new Set([
  'geothermalWellhead',
  'pipelineJunctionValve',
  'plasmaSubstation',
  'overgrownConservatoryArch',
  'outfallWeir',
  'pumpHouse',
]);

/**
 * Passable street accents that stand on a district kerb tile where a blocking pick would close a link
 * core (#47, #19). The audit reports their share of district props (`districtKerbAccentShare`).
 */
export const KERB_PASSABLE_ACCENTS: readonly string[] = [
  'steamVentGrate',
  'hologramProjectorPad',
  'neonLanternArch',
  'crosswalkSignalArch',
];

/**
 * Live (non-dead) signage prop types carrying skyline, wide, tall, marquee,
 * highway, or beacon mounts in PROP_SIGNAGE_MOUNTS (#81).
 */
export const SKYLINE_SIGN_PROP_TYPES: ReadonlySet<string> = new Set<string>([
  'holoBillboard',
  'neonSign',
  'neonBillboardStack',
  'vertSignTower',
  'holoMall',
  'holoArcadePlaza',
  'neonCapsuleHotel',
  'holoMonument',
  'dataMonolith',
  'rail_waystation',
  'monorailStation',
  'megaTower',
  'cyberSpire',
  'habBlock',
  'arcologyBlock',
  'megaplexBlock',
  'skylineCitadel',
  'urbanCanopyBlock',
  'neonShantyStack',
  'ramenArcade',
  'transitArcade',
  'nightMarketBazaar',
  'neonFuelDepot',
  'civicArenaDome',
  'highwayGantrySpan',
  'cantileverSignMast',
  'highwayTollBooth',
  'neonLanternArch',
  'hologramProjectorPad',
  'fuelCanopyBay',
  'vendingKioskRow',
  'harborBeaconLighthouse',
  'tunnelPortalArch',
  'bridgeSuspensionPylon',
  'sectorEdgeBlastPortal',
  'viaductPier',
  'viaductDeck',
  'roofedTunnelPortal',
  'causewayCulvert',
  'marketStall',
  'shrineGate',
  ...SOLARPUNK_SKYLINE_SIGN_PROP_TYPES,
]);

export { SOLARPUNK_KERB_PASSABLE_ACCENTS };

// Precomputed CAMERA_DEFAULTS ground projection constants (height=48, pitch=48deg, yaw=45deg, fov=34deg)
const START_CAM_EYE_X = -30.560726665478168;
const START_CAM_EYE_Y = 48;
const START_CAM_EYE_Z = 30.560726665478175;
const START_CAM_FX = 0.47314678925581505;
const START_CAM_FY = -0.7431448254773942;
const START_CAM_FZ = -0.47314678925581516;
const START_CAM_RX = 0.7071067811865476;
const START_CAM_RZ = 0.7071067811865475;
const START_CAM_UX = 0.5254827454987588;
const START_CAM_UY = 0.6691306063588583;
const START_CAM_UZ = -0.5254827454987588;
const START_CAM_TAN_HALF_FOV = 0.3057306814586604;

/**
 * Pure projection test returning true when tile (tx, tz) projects within the default
 * RTS start viewport centered on (spawnTx, spawnTz) at y=0 ground height.
 */
export function isTileInStartViewport(
  spawnTx: number,
  spawnTz: number,
  tx: number,
  tz: number,
  aspect = 16 / 9,
  ndcMargin = 0.95,
  tileSize = 2
): boolean {
  const vx = (tx - spawnTx) * tileSize - START_CAM_EYE_X;
  const vy = -START_CAM_EYE_Y;
  const vz = (tz - spawnTz) * tileSize - START_CAM_EYE_Z;
  const zc = vx * START_CAM_FX + vy * START_CAM_FY + vz * START_CAM_FZ;
  if (zc <= 1.0) return false;
  const xc = vx * START_CAM_RX + vz * START_CAM_RZ;
  const yc = vx * START_CAM_UX + vy * START_CAM_UY + vz * START_CAM_UZ;
  const halfY = zc * START_CAM_TAN_HALF_FOV * ndcMargin;
  const halfX = halfY * aspect;
  return xc >= -halfX && xc <= halfX && yc >= -halfY && yc <= halfY;
}

export const BIOME = {
  DIRT: 0,
  CONCRETE: 1,
  ASPHALT: 2,
  MARSH: 3,
  SEEP: 4,
  CLIFF: 5,
  WATER: 6,
  FORD: 7,
  RAMP: 8,
};

export const TERRAIN_VERTEX_STRIDE = 14; // pos(3), normal(3), color(3), emissive(3), uv(2)

export const EXPANSION_MAP_BY_ID: Record<string, (typeof EXPANSION_MAPS)[number]> = Object.fromEntries(
  EXPANSION_MAPS.map((m) => [m.id, m])
);

/**
 * Registry of preset map ids. `generateMap` only checks `MAP_SEEDS[mapId]` to recognise a preset;
 * the seed values below are NOT used for generation since #32 (every preset is generated from
 * `resolveMapSeed`, which returns `DEFAULT_PRESET_MAP_SEED`). They stay unused until the curated
 * per-map seeds land in Phase 3 (#79).
 */
export const MAP_SEEDS: Record<string, number> = {
  // 2P (curated deterministic seeds)
  rustbasin: 104729,
  bridgehead: 224737,
  caldera: 1337,
  // 3P
  triad_foundry: 412903,
  hex_crossing: 523841,
  slag_delta: 4242,
  // 4P
  quadrant_megaplex: 741287,
  fourway_overpass: 852913,
  vitrix_basin: 963421,
  // 5P
  pentad_concourse: 105197,
  pentagon_caldera: 115249,
  fivefold_estuary: 125303,
  // 6P
  six_sector_ring: 9733,
  spire_citadel_hex: 13901,
  grand_causeway: 1296443,
  // Expansion maps
  orbital_graveyard: 1384511,
  maglev_ringline: 5309,
  pentad_ringline: 15731,
  shattered_causeway: 2746,
  resonator_spire: 2027,
  blackout_megaplex: 7541,
  // Wave 2 signature maps
  ...WAVE2_MAP_SEEDS,
  // Siege Protocol survival maps
  ...SURVIVAL_MAP_SEEDS,
  // Nomadic Protocol signature maps
  ...NOMAD_MAP_SEEDS,
  // Monolith Siege asymmetric fortress maps
  ...SIEGE_MAP_SEEDS,
  // Tactical Gauntlet RTT puzzle operations
  ...GAUNTLET_MAP_SEEDS,
  // Solarpunk 2-6P skirmish map
  helios_commons: 24101,
};

export const LEGACY_2P_MAPS = new Set(['rustbasin', 'bridgehead', 'caldera']);

export interface TilePoint {
  tx: number;
  tz: number;
}

export interface WorldTilePoint extends TilePoint {
  x: number;
  z: number;
}

export interface SpawnPoint extends TilePoint {
  team?: number;
  height?: number;
}

export interface SeepNode extends TilePoint {
  radius?: number;
  variant?: number;
  reserve?: number;
  maxReserve?: number;
}

export interface SalvageNode extends TilePoint {
  [key: string]: unknown;
}

export interface CrystalTile extends TilePoint {
  amount: number;
  variant?: number;
  maxAmount?: number;
  starfire?: boolean;
}

export interface ScrapFieldSpec extends WorldTilePoint {
  id: number;
  y: number;
  amount: number;
  maxAmount: number;
  isStarter: boolean;
  isWreckagePile?: boolean;
}

export interface MapProp {
  id?: number;
  stage?: string;
  type: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  colorStyle?: number;
  tx?: number;
  tz?: number;
  radius?: number;
  hp?: number;
  maxHp?: number;
  destructible?: boolean;
}

export interface UrbanDistrict {
  id: string;
  kind: string;
  cx: number;
  cz: number;
  radius: number;
  label: string;
}

export interface MapBridge {
  id: string;
  kind?: 'bridge' | 'causeway' | 'viaduct';
  tx: number;
  tz: number;
  x: number;
  z: number;
  ax?: number;
  az?: number;
  bx?: number;
  bz?: number;
  yaw?: number;
  length: number;
  axis: string;
  kioskTx: number;
  kioskTz: number;
  kioskX: number;
  kioskZ: number;
  tiles: TilePoint[];
}

export interface MapTunnel {
  id: string;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  cx: number;
  cz: number;
  x: number;
  z: number;
  yaw: number;
  length: number;
  tiles: TilePoint[];
}

export interface MapEdgePortal {
  id: string;
  tx: number;
  tz: number;
  x: number;
  z: number;
  yaw: number;
  label: string;
}

export interface AmbientEmitterAnchor {
  x: number;
  z: number;
  kind: 'flare' | 'steam' | 'mist' | 'vent' | 'hologram';
  intensity?: number;
  color?: string;
  /** Ambience bed this emitter plays (#90); read by the ambience module only. */
  sound?: string;
}

export interface CatenaryLink {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  sag?: number;
  kind?: 'power' | 'pipe' | 'neon';
}

export interface TrackMarkerPost {
  x: number;
  y: number;
  z: number;
  yaw: number;
  tx: number;
  tz: number;
}

export interface MapVignetteAnchor {
  kind: string;
  name: string;
  cx: number;
  cz: number;
  yaw: number;
}

export interface MapFeatureAnchor extends WorldTilePoint {
  id: string;
}

export interface MapTechLandmarkAnchor extends MapFeatureAnchor {
  type: string;
  kind: string;
}

export interface MapWaystationAnchor extends MapFeatureAnchor {
  routeIndex: number;
}

export interface MapGarrisonAnchor extends MapFeatureAnchor {
  type: string;
  maxOccupants: number;
}

export interface MapChokeAnchor extends MapFeatureAnchor {
  type: string;
  axis: string;
  tiles: TilePoint[];
}

export interface MapHazardAnchor extends MapFeatureAnchor {
  radius: number;
  hp?: number;
  pumpTx?: number;
  pumpTz?: number;
  pumpX?: number;
  pumpZ?: number;
}

export type ExplicitCoordEntry = [number, number, ...Array<number | string>];

export interface ExpansionHints {
  explicitBridges?: Array<[number, number, number, number, number?]>;
  autoBridges?: Array<[number, number, number, number, number?]>;
  presetRoads?: Array<Array<[number, number]>>;
  explicitRelics?: ExplicitCoordEntry[];
  explicitVaults?: ExplicitCoordEntry[];
  explicitMaglev?: ExplicitCoordEntry[];
  explicitWaystations?: ExplicitCoordEntry[];
  explicitGarrisons?: ExplicitCoordEntry[];
  explicitSacred?: ExplicitCoordEntry[];
  explicitLandmarks?: ExplicitCoordEntry[];
  explicitStealthParks?: ExplicitCoordEntry[];
  explicitGeoVents?: ExplicitCoordEntry[];
  explicitCryoLeaks?: ExplicitCoordEntry[];
  explicitTransformers?: ExplicitCoordEntry[];
  sacredMinHeight?: number;
  midAngles?: number[];
}

export interface OasisBasinDef {
  id: string;
  tx: number;
  tz: number;
  x?: number;
  z?: number;
  radius: number;
}

interface LegacyMapSharedFields {
  spawns: SpawnPoint[];
  seepNodes: SeepNode[];
  salvageNodes: SalvageNode[];
  baseHeight: number;
  theme: string;
  preserveRoadElevation: boolean;
  expansionHints: ExpansionHints;
  starterClusters?: TilePoint[];
  breachPortals?: SiegePortalDef[];
  survival?: boolean;
  siege?: boolean;
  gauntlet?: boolean;
  oasisBasins?: OasisBasinDef[];
  roleSpawns?: RoleSpawns;
  citadelBlueprint?: CitadelBlueprintHint;
}

export interface LegacyMapRecipe extends LegacyMapSharedFields {
  genHeights: Float32Array;
  genBiomes: Uint8Array;
  genMoisture: Float32Array;
  genWalkGrid: Uint8Array;
  genBuildGrid: Uint8Array;
  presetRoads?: Array<Array<[number, number]>>;
}

export interface LegacyMapContext extends LegacyMapSharedFields {
  id: string;
  seed: number;
  reqPlayers: number | null;
  siegeSplit?: MonolithSiegeSplit;
  GS: number;
  GC: number;
  GN: number;
  heights: Float32Array;
  biomes: Uint8Array;
  moisture: Float32Array;
  walkGrid: Uint8Array;
  buildGrid: Uint8Array;
  presetRoads: Array<Array<[number, number]>>;
}

export interface ProceduralMapOptions {
  players?: number;
  siegeSplit?: MonolithSiegeSplit;
  theme?: string;
  resources?: string;
  urbanDensity?: string;
  waterLevel?: string;
  seed?: number | string;
  previewOnly?: boolean;
  graphOnly?: boolean;
}

export interface ProceduralConfigSummary {
  players: number;
  theme: string;
  resources: string;
  urbanDensity: string;
  waterLevel: string;
  seed?: number;
  archetype: string;
  archetypeLabel: string;
  spawnLayout: string;
  roadTopology?: string;
}

export interface MapGenerationMetrics {
  /** Coarse cells expanded routing inter-settlement roads (unchanged meaning since Phase 0). */
  routerNodeExpansions: number;
  placementAttempts: number;
  propsPlaced: number;
  /** Coarse cells expanded routing portal roads and bridgehead connectors (Phase 1). */
  networkNodeExpansions?: number;
  /** Cells expanded routing power and pipeline links: coarse router cells plus fine cells of pipeline reroutes (Phase 1). */
  utilityNodeExpansions?: number;
  /** Fine cells expanded routing tracks to resource places (Phase 1). */
  trackNodeExpansions?: number;
  /** Fine cells expanded routing scene spurs to the road network (Phase 2a). */
  sceneNodeExpansions?: number;
}

/** One planned utility prop: the prop stage places it at exactly this tile. */
export interface UtilityPlanSite {
  type: 'utilityPowerPylon' | 'pipelineSegmentRun' | 'pipelineJunctionValve' | 'pipeBridge';
  tx: number;
  tz: number;
  yaw: number;
  /**
   * Planned for a scene tap (#22): held off the link lane cores. Network sites (no flag) keep the
   * tiles the network chose before scenes, which may stand on a road kerb as they do on master.
   */
  tap?: boolean;
}

/** Utility dressing planned in the graph stage (#45). */
export interface UtilityPlan {
  sites: UtilityPlanSite[];
  /** Per power link, the indices into `sites` of its pylons in path order; catenary spans join neighbours. */
  powerRuns: number[][];
}

export interface MapDataFields {
  mapgenVersion?: number;
  id: string;
  seed: number;
  theme: string;
  mapTheme?: MapTheme;
  isProcedural: boolean;
  expansion: boolean;
  wave2?: boolean;
  terrainFeatures: Record<string, unknown>;
  forceNight: boolean;
  neonRain: boolean;
  ionStormBias: unknown;
  size: number;
  tileSize: number;
  worldSize: number;
  heights: Float32Array;
  cornerHeights: Float32Array;
  baseCornerHeights: Float32Array;
  craterDepth: Float32Array;
  biomes: Uint8Array;
  moisture: Float32Array;
  walkGrid: Uint8Array;
  buildGrid: Uint8Array;
  tiles: Uint8Array;
  seepNodes: SeepNode[];
  seeps: SeepNode[];
  salvageNodes: SalvageNode[];
  initialCrystals: CrystalTile[];
  props: MapProp[];
  urbanDistricts: UrbanDistrict[];
  spawns: SpawnPoint[];
  proceduralConfig?: ProceduralConfigSummary;
  relicSpawns?: MapFeatureAnchor[];
  cacheSpawns?: MapFeatureAnchor[];
  vaultSpawns?: MapFeatureAnchor[];
  techLandmarks?: MapTechLandmarkAnchor[];
  /**
   * Spacing floor (tiles) the contested set (relays, fortified ruins, unique landmarks) was picked at
   * (#64): 12, stepped down one tile at a time on maps that cannot hold 12, never below 8.
   */
  contestedAnchorFloor?: number;
  maglevRoute?: WorldTilePoint[];
  waystations?: MapWaystationAnchor[];
  bridges?: MapBridge[];
  viaducts?: MapBridge[];
  tunnels?: MapTunnel[];
  edgePortals?: MapEdgePortal[];
  garrisons?: MapGarrisonAnchor[];
  sacredSites?: MapHazardAnchor[];
  collapsibleChokes?: MapChokeAnchor[];
  stealthParks?: MapHazardAnchor[];
  geoVents?: MapHazardAnchor[];
  cryoLeaks?: MapHazardAnchor[];
  streetTransformers?: MapHazardAnchor[];
  scrapFields?: ScrapFieldSpec[];
  ambientEmitters?: AmbientEmitterAnchor[];
  catenaryLinks?: CatenaryLink[];
  trackMarkers?: TrackMarkerPost[];
  vignettes?: MapVignetteAnchor[];
  fields?: MapFields;
  zones?: MapLandUseZones;
  sceneSites?: SceneSite[];
  coverFields?: CoverField[];
  /**
   * Tiles the scene stage paved as asphalt (spurs and asphalt pads). Spurs are dead ends, so the
   * audit leaves these out when it looks for a settlement road loop. Rebuilt with the map, never saved.
   */
  scenePavedTiles?: number[];
  /** Utility dressing sites chosen in the graph stage (`planUtilityDressing`), placed by the prop stage. */
  utilityPlan?: UtilityPlan;
  /** The severed-overpass site chosen in the road stage (`cutSeveredOverpass`), if any. */
  severedOverpass?: { tx: number; tz: number; yaw: number; linkId: number };
  worldGraph: WorldGraph;
  generationMetrics?: MapGenerationMetrics;
  breachPortals?: SiegePortalDef[];
  survival?: boolean;
  siege?: boolean;
  gauntlet?: boolean;
  oasisBasins?: OasisBasinDef[];
  roleSpawns?: RoleSpawns;
  citadelBlueprint?: CitadelBlueprintHint;
  gauntletScript?: GauntletScript | null;
  _baseCornerR?: Float32Array;
  _baseCornerG?: Float32Array;
  _baseCornerB?: Float32Array;
}

export interface CraterBounds {
  minTx: number;
  maxTx: number;
  minTz: number;
  maxTz: number;
}

export interface FlattenCraterBounds extends CraterBounds {
  minVx: number;
  maxVx: number;
  minVz: number;
  maxVz: number;
}

export interface GameMapLike extends MapDataFields {
  inBounds(tx: number, tz: number): boolean;
  worldToTile(wx: number, wz: number): TilePoint;
  tileToWorld(tx: number, tz: number): { x: number; z: number };
  getHeightAtWorld(wx: number, wz: number): number;
  getHeightAt(wx: number, wz: number): number;
  getBiomeAtWorld(wx: number, wz: number): number;
  sculptCrater(wx: number, wz: number, radius?: number, depth?: number): CraterBounds | null;
  flattenCraterArea(tx: number, tz: number, w?: number, h?: number): FlattenCraterBounds | null;
}

export const PROC_RESOURCE_PRESETS: Record<string, { crystalMult: number; salvageCount: number }> = {
  scarce: { crystalMult: 0.65, salvageCount: 2 },
  standard: { crystalMult: 1.0, salvageCount: 4 },
  rich: { crystalMult: 1.4, salvageCount: 5 },
  abundant: { crystalMult: 1.85, salvageCount: 6 },
};

export const PROC_DENSITY_PRESETS: Record<string, number> = {
  sparse: 0.48,
  standard: 0.8,
  dense: 1.08,
};

export const ARCHETYPES_BY_WATER: Record<string, Array<[string, string]>> = {
  rivers: [
    ['winding_river', 'Winding River'],
    ['twin_braided', 'Twin Canals'],
    ['delta_forks', 'Delta Forks'],
    ['serpentine_canyon', 'Serpentine Canyon'],
    ['central_lake', 'Central Basin Lake'],
    ['cross_streams', 'Cross Streams'],
  ],
  islands: [
    ['archipelago', 'Archipelago'],
    ['atoll_ring', 'Atoll Ring'],
    ['split_continents', 'Split Continents'],
  ],
  dry: [
    ['highland_mesas', 'Highland Mesas'],
    ['central_crater', 'Impact Crater'],
    ['twin_ridges', 'Twin Ridges'],
    ['rolling_dunes', 'Rolling Dunes'],
    ['urban_tiered', 'Tiered Sector'],
  ],
};

export const COLORED_URBAN_TYPES = new Set([
  'megaTower',
  'cyberSpire',
  'habBlock',
  'arcologyBlock',
  'megaplexBlock',
  'skylineCitadel',
  'urbanCanopyBlock',
  'industrialComplex',
  'holoBillboard',
  'neonSign',
  'pyramidZiggurat',
  'hexArcology',
  'neonShantyStack',
  'dataMonolith',
  'domeConservatory',
  'vertSignTower',
  'refinerySiloBlock',
  'cantileverPlaza',
  'commsRelayTower',
  'transitArcade',
  'neoPagoda',
  'holoMall',
  'skybridgeTwin',
  'ramenArcade',
  'corpPyramid',
  'neonBillboardStack',
  'monorailGantry',
  'serverVault',
  'cyberFence',
  'streetLamp',
  'parkedCar',
  // Wave 4 urban/infrastructure/bio-civic props
  'coolingTowerTwin',
  'solarConcentrator',
  'plasmaSubstation',
  'desalinationPlant',
  'wasteIncinerator',
  'cryoStorageSpheres',
  'scrapRecyclerYard',
  'cargoContainerYard',
  'orbitalRailTerminal',
  'droneHangarBay',
  'automatedDockCrane',
  'neonFuelDepot',
  'highwayCloverleaf',
  'freightSiloRow',
  'hydroponicFarm',
  'botanicalBiodome',
  'verticalGreenhouse',
  'sewageTreatmentBasin',
  'waterTankGantry',
  'civicArenaDome',
  'nightMarketBazaar',
  'holoMonument',
  'modularClinicBlock',
  'civicCourthousePlaza',
  'radarDishArray',
  'cyberParkFountain',
  'transitHubPavilion',
  'solarMarketCanopy',
  // Wave 5 Neon Monolith illuminated city buildings
  'neonCapsuleHotel',
  'monorailStation',
  'skyGardenTerrace',
  'synthBroadcastSpire',
  'holoArcadePlaza',
  'orbitalLiftAnchor',
  'substationRelayTower',
  'cyberBazaarPavilion',
]);

export const STREET_FURNITURE_TYPES = new Set(['cyberFence', 'streetLamp', 'parkedCar']);

export const MEGA_TOWERS = [
  'megaTower',
  'cyberSpire',
  'skylineCitadel',
  'corpPyramid',
  'skybridgeTwin',
  'pyramidZiggurat',
  'hexArcology',
  'vertSignTower',
  'dataMonolith',
  'neoPagoda',
  'holoMall',
  'cantileverPlaza',
  'neonCapsuleHotel',
  'synthBroadcastSpire',
  'orbitalLiftAnchor',
];

export const MEGA_MID_BLOCKS = [
  'arcologyBlock',
  'megaplexBlock',
  'urbanCanopyBlock',
  'habBlock',
  'neonShantyStack',
  'serverVault',
  'commsRelayTower',
  'transitArcade',
  'ramenArcade',
  'skyGardenTerrace',
];

export const MEGA_PLAZA_LANDMARKS = [
  'orbitalRailTerminal',
  'civicArenaDome',
  'nightMarketBazaar',
  'holoMonument',
  'transitHubPavilion',
  'holoArcadePlaza',
  'cyberBazaarPavilion',
];

export const MEGA_STREET_ACCENTS = [
  'streetLamp',
  'streetLamp',
  'parkedCar',
  'cyberFence',
  'neonBillboardStack',
  'holoBillboard',
  'neonSign',
];

export const INDUSTRIAL_PROPS = [
  'coolingTowerTwin',
  'cargoContainerYard',
  'plasmaSubstation',
  'desalinationPlant',
  'wasteIncinerator',
  'cryoStorageSpheres',
  'scrapRecyclerYard',
  'automatedDockCrane',
  'neonFuelDepot',
  'freightSiloRow',
  'droneHangarBay',
  'refinerySiloBlock',
  'industrialComplex',
  'substationRelayTower',
  'orbitalLiftAnchor',
];

export const INDUSTRIAL_ACCENTS = ['cyberCrateCluster', 'streetLamp', 'cyberFence', 'parkedCar'];

export const BIO_CIVIC_PROPS = [
  'hydroponicFarm',
  'botanicalBiodome',
  'verticalGreenhouse',
  'solarConcentrator',
  'waterTankGantry',
  'sewageTreatmentBasin',
  'modularClinicBlock',
  'civicCourthousePlaza',
  'cyberParkFountain',
  'solarMarketCanopy',
  'domeConservatory',
  'skyGardenTerrace',
  'treeCluster',
  'bushMoss',
];

export const BIO_CIVIC_ACCENTS = [
  'sporeFern',
  'nightMarketBazaar',
  'holoArcadePlaza',
  'cyberBazaarPavilion',
  'holoMonument',
  'transitHubPavilion',
  'streetLamp',
  'cyberFence',
];

/**
 * Every generation stage that stamps prop ids (`MapProp.stage`), plus `sim_prop`, the simulation's
 * fallback for props placed without a generator id. Each name must map to a distinct
 * `propStageKey24`, or two stages would share one id space (checked in tests/mapGen.test.js).
 */
export const PROP_ID_STAGES: readonly string[] = Object.freeze([
  'scatter',
  'district_core',
  'district_curb',
  'district_lot',
  'district_infill',
  'maglev_rail',
  'frontier_hardware',
  'vignettes',
  'network_bridges',
  'network_utility',
  'network_dressing',
  'district_skirt',
  'highway_dressing',
  'expansion_frame',
  'frontier_outpost',
  'hazard_board',
  'acid_islet',
  'sky_drone',
  'rock_crag',
  'tree_cluster',
  'spore_fern',
  'bush_moss',
  // One stage per scene kit (`scene_<kit id>`), so a kit's props keep their ids when another kit changes.
  ...DEFAULT_SCENE_KITS.map((kit) => `scene_${kit.id}`),
  'sim_prop',
]);

/** 24-bit, non-zero key of a stage name (FNV-1a folded), the high part of every prop id. */
export function propStageKey24(stage: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < stage.length; i++) {
    h ^= stage.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  // `>>> 0` keeps the fold unsigned; a signed fold gave negative ids for about half the stages.
  return (((h ^ (h >>> 16)) >>> 0) % 0xffffff) + 1;
}

/**
 * A prop stage's own random stream, derived from the map seed and the stage name (#21), so a stage
 * that places more or fewer props never shifts the draws of another stage.
 */
export function createStageRng(mapSeed: number, stage: string): SeededRNG {
  return new SeededRNG(
    (Math.imul(mapSeed >>> 0, 0x9e3779b1) ^ Math.imul(propStageKey24(stage), 0x85ebca6b)) >>> 0 || 1
  );
}

/**
 * Derive a deterministic positive safe-integer prop ID from `(stage, anchorTile, slot)`
 * so adding or removing props in other generation stages leaves existing IDs unchanged.
 */
export function deriveStablePropId(stage: string, anchorTile: number, slot = 0): number {
  const stage24 = propStageKey24(stage);
  const tile16 = Math.max(0, Math.floor(anchorTile)) & 0xffff;
  const slot12 = Math.max(0, Math.floor(slot)) & 0xfff;
  return stage24 * 0x10000000 + tile16 * 0x1000 + slot12 + 1;
}

export const DEFAULT_PRESET_MAP_SEED = 1337;

/**
 * Resolve the deterministic seed for a preset or procedural map. This is the one place that
 * decides which seed a map is generated from.
 *
 * - `explicitSeed` is a top-level seed: a replay header, a save, the dev review mode, a host's
 *   resolved lobby seed or a test that passes `seed` to `Simulation`. It is the only override a
 *   preset accepts.
 * - `proceduralSeed` is the procedural generator's seed (`procedural.seed` in a match or lobby
 *   config). It is read only when `mapId === 'procedural'`, and then before `explicitSeed`: each
 *   caller passes its own procedural precedence chain here, so this function never reorders the
 *   seed a procedural map gets. A preset never reads it, so a seed the player typed or rerolled
 *   for a procedural map cannot leak into a preset.
 * - With neither, a preset plays its curated seed in `MAP_SEEDS` (Phase 3, #79) and a procedural
 *   map falls back to `DEFAULT_PRESET_MAP_SEED`, so tests and gameplay generate the same maps.
 */
export function resolveMapSeed(mapId: MapId, explicitSeed?: unknown, proceduralSeed?: unknown): number {
  const fallback = mapId === 'procedural' ? DEFAULT_PRESET_MAP_SEED : (MAP_SEEDS[mapId] ?? DEFAULT_PRESET_MAP_SEED);
  const hasValue = (v: unknown): boolean => v !== undefined && v !== null && v !== '';
  if (mapId === 'procedural' && hasValue(proceduralSeed)) {
    return normalizeSeed(proceduralSeed, fallback);
  }
  if (hasValue(explicitSeed)) {
    return normalizeSeed(explicitSeed, fallback);
  }
  return fallback >>> 0;
}

/**
 * The seed a skirmish start plays (`startSkirmish` in main.ts): an explicit top-level `seed`
 * (replay, save, review tool, a host's resolved multiplayer seed) wins; otherwise a procedural map
 * reads its procedural seed and a preset its curated seed. `procedural` is the config the start
 * built when `opts.procedural` is absent.
 */
export function resolveSkirmishSeed(
  mapId: MapId,
  opts: { seed?: unknown; procedural?: { seed?: unknown } | null },
  procedural?: { seed?: unknown } | null
): number {
  return resolveMapSeed(mapId, opts.seed, opts.procedural?.seed ?? opts.seed ?? procedural?.seed);
}

export function normalizeSeed(raw: unknown, fallback = DEFAULT_PRESET_MAP_SEED): number {
  if (raw === undefined || raw === null || raw === '') return fallback >>> 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.floor(raw) >>> 0;
  const str = String(raw).trim();
  if (!str) return fallback >>> 0;
  const num = Number(str);
  if (Number.isFinite(num)) return Math.floor(num) >>> 0;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function hash2D(ix: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

export function fbm2D(x: number, z: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, z * freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / (norm || 1);
}

export function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  return pointToSegmentDist(px, pz, ax, az, bx, bz);
}

export function paintDisk(
  arr: Float32Array | Uint8Array,
  cx: number,
  cz: number,
  radius: number,
  val: number,
  gridSize = MAP_SIZE
): void {
  const r2 = radius * radius;
  const minX = Math.max(0, Math.floor(cx - radius));
  const maxX = Math.min(gridSize - 1, Math.ceil(cx + radius));
  const minZ = Math.max(0, Math.floor(cz - radius));
  const maxZ = Math.min(gridSize - 1, Math.ceil(cz + radius));
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const dx = tx - cx;
      const dz = tz - cz;
      if (dx * dx + dz * dz <= r2) {
        arr[tz * gridSize + tx] = val;
      }
    }
  }
}

export function hasAdjacentBiome(biomes: Uint8Array, tx: number, tz: number, targetBiome: number, radius = 1): boolean {
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx === 0 && dz === 0) continue;
      const nx = tx + dx;
      const nz = tz + dz;
      if (nx < 0 || nx >= MAP_SIZE || nz < 0 || nz >= MAP_SIZE) continue;
      if (biomes[nz * MAP_SIZE + nx] === targetBiome) return true;
    }
  }
  return false;
}

/**
 * `hasAdjacentBiome` answered in O(1) from one summed-area table per queried biome, built on first
 * use. Same results as `hasAdjacentBiome` while the tiles of the queried biomes do not change, so a
 * caller that later repaints tiles must only query biomes the repaint neither writes nor overwrites.
 */
export function createBiomeAdjacency(
  biomes: Uint8Array
): (tx: number, tz: number, targetBiome: number, radius?: number) => boolean {
  const W = MAP_SIZE + 1;
  const tables = new Map<number, Int32Array>();
  const tableFor = (biome: number): Int32Array => {
    let t = tables.get(biome);
    if (!t) {
      t = new Int32Array(W * W);
      for (let z = 0; z < MAP_SIZE; z++) {
        let row = 0;
        for (let x = 0; x < MAP_SIZE; x++) {
          if (biomes[z * MAP_SIZE + x] === biome) row++;
          t[(z + 1) * W + x + 1] = t[z * W + x + 1] + row;
        }
      }
      tables.set(biome, t);
    }
    return t;
  };
  return (tx, tz, targetBiome, radius = 1) => {
    const t = tableFor(targetBiome);
    const x0 = Math.max(0, tx - radius);
    const x1 = Math.min(MAP_SIZE - 1, tx + radius);
    const z0 = Math.max(0, tz - radius);
    const z1 = Math.min(MAP_SIZE - 1, tz + radius);
    if (x0 > x1 || z0 > z1) return false;
    let n = t[(z1 + 1) * W + x1 + 1] - t[z0 * W + x1 + 1] - t[(z1 + 1) * W + x0] + t[z0 * W + x0];
    if (tx >= 0 && tx < MAP_SIZE && tz >= 0 && tz < MAP_SIZE && biomes[tz * MAP_SIZE + tx] === targetBiome) n--;
    return n > 0;
  };
}

export function minDistToSpawns(tx: number, tz: number, spawns: readonly TilePoint[]): number {
  let m = Infinity;
  for (let i = 0; i < spawns.length; i++) {
    const dx = tx - spawns[i].tx;
    const dz = tz - spawns[i].tz;
    if (Math.abs(dx) >= m || Math.abs(dz) >= m) continue;
    const d = Math.hypot(dx, dz);
    if (d < m) m = d;
  }
  return m;
}

export function getSpawnZoneBounds(spawn: TilePoint): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const minX = clamp(spawn.tx - 10, 2, MAP_SIZE - 3);
  const maxX = clamp(spawn.tx + 10, 2, MAP_SIZE - 3);
  const minZ = clamp(spawn.tz - 10, 2, MAP_SIZE - 3);
  const maxZ = clamp(spawn.tz + 10, 2, MAP_SIZE - 3);
  return { minX, maxX, minZ, maxZ };
}

export function isInsideSpawnBuildZone(tx: number, tz: number, spawns: readonly TilePoint[]): boolean {
  // Same bounds as getSpawnZoneBounds, without allocating a bounds object per call (hot path).
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    if (tx < clamp(s.tx - 10, 2, MAP_SIZE - 3) || tx > clamp(s.tx + 10, 2, MAP_SIZE - 3)) continue;
    if (tz >= clamp(s.tz - 10, 2, MAP_SIZE - 3) && tz <= clamp(s.tz + 10, 2, MAP_SIZE - 3)) return true;
  }
  return false;
}

export function computeRegularSpawns(
  players: number,
  radius = 54,
  angleOffsetDeg = 135,
  gridSize = MAP_SIZE
): SpawnPoint[] {
  const cx = gridSize * 0.5;
  const cz = gridSize * 0.5;
  const toPoint = (deg: number): SpawnPoint => {
    const rad = (deg * Math.PI) / 180;
    return {
      tx: clamp(Math.round(cx + Math.cos(rad) * radius), 16, gridSize - 17),
      tz: clamp(Math.round(cz + Math.sin(rad) * radius), 16, gridSize - 17),
    };
  };
  if (players === 2) {
    return [toPoint(angleOffsetDeg), toPoint(angleOffsetDeg + 180)];
  }
  if (players === 3) {
    return [toPoint(angleOffsetDeg), toPoint(angleOffsetDeg + 120), toPoint(angleOffsetDeg + 240)];
  }
  if (players === 4) {
    return [
      toPoint(angleOffsetDeg),
      toPoint(angleOffsetDeg + 180),
      toPoint(angleOffsetDeg + 90),
      toPoint(angleOffsetDeg + 270),
    ];
  }
  if (players === 5) {
    // True 72-degree regular pentagon, ordered so Slot 0 vs Slot 1 sit across the basin
    return [
      toPoint(angleOffsetDeg),
      toPoint(angleOffsetDeg + 144),
      toPoint(angleOffsetDeg + 288),
      toPoint(angleOffsetDeg + 72),
      toPoint(angleOffsetDeg + 216),
    ];
  }
  // 6 players: opposite pairs so Slot 0 vs Slot 1 is always symmetric
  return [
    toPoint(angleOffsetDeg),
    toPoint(angleOffsetDeg + 180),
    toPoint(angleOffsetDeg + 60),
    toPoint(angleOffsetDeg + 240),
    toPoint(angleOffsetDeg + 120),
    toPoint(angleOffsetDeg + 300),
  ];
}

export const CARDINAL_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export const OCTO_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

export const ROW_MAJOR_OCTO_DIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

export const OCTO_WEIGHTED_DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 100],
  [-1, 0, 100],
  [0, 1, 100],
  [0, -1, 100],
  [1, 1, 141],
  [1, -1, 141],
  [-1, 1, 141],
  [-1, -1, 141],
];

export function pushMapList<K, V>(map: Map<K, V[]>, key: K, val: V): void {
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  list.push(val);
}

export function simplifyCollinearPath(raw: ReadonlyArray<[number, number]>): Array<[number, number]> {
  if (raw.length <= 2) return raw.slice();
  const out: Array<[number, number]> = [raw[0]];
  for (let i = 1; i < raw.length - 1; i++) {
    const dx0 = raw[i][0] - raw[i - 1][0];
    const dz0 = raw[i][1] - raw[i - 1][1];
    const dx1 = raw[i + 1][0] - raw[i][0];
    const dz1 = raw[i + 1][1] - raw[i][1];
    if (dx0 !== dx1 || dz0 !== dz1) out.push(raw[i]);
  }
  out.push(raw[raw.length - 1]);
  return out;
}

export function forEachDiskTile(
  cx: number,
  cz: number,
  radius: number,
  size: number,
  visit: (tx: number, tz: number, idx: number, d2: number) => void
): void {
  const r2 = radius * radius;
  const x0 = clamp(Math.floor(cx - radius), 0, size - 1);
  const x1 = clamp(Math.ceil(cx + radius), 0, size - 1);
  const z0 = clamp(Math.floor(cz - radius), 0, size - 1);
  const z1 = clamp(Math.ceil(cz + radius), 0, size - 1);
  for (let tz = z0; tz <= z1; tz++) {
    const dz = tz - cz;
    const dz2 = dz * dz;
    const row = tz * size;
    for (let tx = x0; tx <= x1; tx++) {
      const dx = tx - cx;
      const d2 = dx * dx + dz2;
      if (d2 <= r2) visit(tx, tz, row + tx, d2);
    }
  }
}

export function forEachCardinalNeighbor(idx: number, size: number, visit: (nIdx: number) => void): void {
  const cx = idx % size;
  const cz = (idx - cx) / size;
  for (let d = 0; d < 4; d++) {
    const nx = cx + CARDINAL_DIRS[d][0];
    const nz = cz + CARDINAL_DIRS[d][1];
    if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
    visit(nz * size + nx);
  }
}

export function floodWalkableReach(
  walk: Uint8Array,
  biomes: Uint8Array,
  heights: Float32Array,
  size: number,
  startTx: number,
  startTz: number
): Uint8Array {
  const N = size * size;
  const visited = new Uint8Array(N);
  const queue = new Int32Array(N);
  const isPassable = (idx: number): boolean => {
    if (walk[idx] !== 1) return false;
    const b = biomes[idx];
    return b !== BIOME.CLIFF && b !== BIOME.WATER && b !== BIOME.SEEP;
  };
  const canStep = (aIdx: number, bIdx: number): boolean =>
    biomes[aIdx] === BIOME.RAMP || biomes[bIdx] === BIOME.RAMP || Math.abs(heights[aIdx] - heights[bIdx]) <= 1.45;
  const startIdx = clamp(startTz, 0, size - 1) * size + clamp(startTx, 0, size - 1);
  let head = 0;
  let tail = 0;
  visited[startIdx] = 1;
  queue[tail++] = startIdx;
  while (head < tail) {
    const cur = queue[head++];
    forEachCardinalNeighbor(cur, size, (nIdx) => {
      if (visited[nIdx] || !isPassable(nIdx) || !canStep(cur, nIdx)) return;
      visited[nIdx] = 1;
      queue[tail++] = nIdx;
    });
  }
  return visited;
}

export function markMaskDisk(mask: Uint8Array, cx: number, cz: number, r: number, gridSize: number): void {
  forEachDiskTile(cx, cz, r, gridSize, (_tx, _tz, idx) => {
    mask[idx] = 1;
  });
}

export function markMaskSquare(mask: Uint8Array, cx: number, cz: number, halfSpan: number, gridSize: number): void {
  const x0 = Math.max(0, cx - halfSpan);
  const x1 = Math.min(gridSize - 1, cx + halfSpan);
  const z0 = Math.max(0, cz - halfSpan);
  const z1 = Math.min(gridSize - 1, cz + halfSpan);
  for (let z = z0; z <= z1; z++) {
    const row = z * gridSize;
    for (let x = x0; x <= x1; x++) {
      mask[row + x] = 1;
    }
  }
}

export function countCoarseOctoNeighbors(grid: Uint8Array, cw: number, gx: number, gz: number): number {
  let nb = 0;
  for (let d = 0; d < OCTO_DIRS.length; d++) {
    const nx = gx + OCTO_DIRS[d][0];
    const nz = gz + OCTO_DIRS[d][1];
    if (nx >= 0 && nx < cw && nz >= 0 && nz < cw && grid[nz * cw + nx]) nb++;
  }
  return nb;
}

export function forEachBridgeSpanSample(
  br: { ax?: number; az?: number; bx?: number; bz?: number },
  stepScale: number,
  visit: (px: number, pz: number) => void
): void {
  if (br.ax === undefined || br.az === undefined || br.bx === undefined || br.bz === undefined) return;
  const steps = Math.max(4, Math.ceil(Math.hypot(br.bx - br.ax, br.bz - br.az) * stepScale));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    visit(br.ax + (br.bx - br.ax) * t, br.az + (br.bz - br.az) * t);
  }
}

export function getBridgeEndpoints(br: {
  tx: number;
  tz: number;
  ax?: number;
  az?: number;
  bx?: number;
  bz?: number;
}): { ax: number; az: number; bx: number; bz: number } {
  return {
    ax: br.ax ?? br.tx,
    az: br.az ?? br.tz,
    bx: br.bx ?? br.tx,
    bz: br.bz ?? br.tz,
  };
}

export function labelAsphaltComponents(
  biomes: Uint8Array,
  gridSize: number,
  excludeMask?: Uint8Array | null,
  collectTiles = false,
  dirs: ReadonlyArray<readonly [number, number]> = OCTO_DIRS
): { compId: Int32Array; compSizes: number[]; compTiles: number[][] } {
  const N = gridSize * gridSize;
  const compId = new Int32Array(N).fill(-1);
  const compSizes: number[] = [];
  const compTiles: number[][] = [];
  const q = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    if (biomes[i] !== BIOME.ASPHALT || compId[i] >= 0 || (excludeMask && excludeMask[i])) continue;
    const cid = compSizes.length;
    let head = 0;
    let tail = 0;
    compId[i] = cid;
    q[tail++] = i;
    const tiles: number[] | null = collectTiles ? [] : null;
    while (head < tail) {
      const cur = q[head++];
      if (tiles) tiles.push(cur);
      const cx = cur % gridSize;
      const cz = (cur - cx) / gridSize;
      for (let d = 0; d < dirs.length; d++) {
        const nx = cx + dirs[d][0];
        const nz = cz + dirs[d][1];
        if (nx < 0 || nx >= gridSize || nz < 0 || nz >= gridSize) continue;
        const nIdx = nz * gridSize + nx;
        if (compId[nIdx] >= 0 || biomes[nIdx] !== BIOME.ASPHALT || (excludeMask && excludeMask[nIdx])) continue;
        compId[nIdx] = cid;
        q[tail++] = nIdx;
      }
    }
    compSizes.push(tail);
    if (tiles) compTiles.push(tiles);
  }
  return { compId, compSizes, compTiles };
}

export const CARDINAL_RING_3_4_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [3, 0],
  [-3, 0],
  [0, 3],
  [0, -3],
  [3, 2],
  [-3, 2],
  [3, -2],
  [-3, -2],
  [4, 0],
  [-4, 0],
  [0, 4],
  [0, -4],
];

export function buildSortedRingOffsets(
  minR2: number,
  maxR: number,
  maxR2 = maxR * maxR
): ReadonlyArray<readonly [number, number]> {
  const out: Array<readonly [number, number, number]> = [];
  const r = Math.floor(maxR);
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      const d2 = dx * dx + dz * dz;
      if (d2 >= minR2 && d2 <= maxR2) out.push([dx, dz, d2]);
    }
  }
  out.sort((a, b) => a[2] - b[2] || a[1] - b[1] || a[0] - b[0]);
  return out.map(([dx, dz]) => [dx, dz] as const);
}

export function isFlat3x3Tile(
  tx: number,
  tz: number,
  heights: Float32Array,
  walkGrid: Uint8Array,
  gridSize: number,
  maxDiff = 0.55
): boolean {
  let minH = Infinity;
  let maxH = -Infinity;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = tx + dx;
      const nz = tz + dz;
      if (nx < 1 || nx >= gridSize - 1 || nz < 1 || nz >= gridSize - 1) return false;
      const nIdx = nz * gridSize + nx;
      if (walkGrid[nIdx] !== 1) return false;
      const h = heights[nIdx];
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
  }
  return maxH - minH <= maxDiff;
}

export function markStandardAnchorKeepouts(
  map: GameMapLike,
  markSquare: (tx: number, tz: number, r: number) => void
): void {
  const markList = (list: ReadonlyArray<TilePoint> | undefined, r: number): void => {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a && Number.isFinite(a.tx) && Number.isFinite(a.tz)) markSquare(a.tx, a.tz, r);
    }
  };
  markList(map.relicSpawns, 1);
  markList(map.cacheSpawns, 1);
  markList(map.vaultSpawns, 2);
  markList(map.techLandmarks, 2);
  markList(map.waystations, 2);
  markList(map.garrisons, 2);
  markList(map.sacredSites, 2);
  markList(map.collapsibleChokes, 1);
  markList(map.stealthParks, 2);
  markList(map.geoVents, 1);
  markList(map.cryoLeaks, 1);
  markList(map.streetTransformers, 1);
}

export function stampSegmentMask(
  mask: Uint8Array,
  size: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  r: number,
  skip?: (tx: number, tz: number) => boolean
): void {
  const r2 = r * r;
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  const x0 = clamp(Math.floor(Math.min(ax, bx) - r), 0, size - 1);
  const x1 = clamp(Math.ceil(Math.max(ax, bx) + r), 0, size - 1);
  const z0 = clamp(Math.floor(Math.min(az, bz) - r), 0, size - 1);
  const z1 = clamp(Math.ceil(Math.max(az, bz) + r), 0, size - 1);
  for (let tz = z0; tz <= z1; tz++) {
    const row = tz * size;
    for (let tx = x0; tx <= x1; tx++) {
      if (skip && skip(tx, tz)) continue;
      let d2: number;
      if (lenSq < 1e-6) {
        d2 = (tx - ax) * (tx - ax) + (tz - az) * (tz - az);
      } else {
        const rawT = ((tx - ax) * dx + (tz - az) * dz) / lenSq;
        const t = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
        const px = ax + dx * t;
        const pz = az + dz * t;
        d2 = (tx - px) * (tx - px) + (tz - pz) * (tz - pz);
      }
      if (d2 <= r2) mask[row + tx] = 1;
    }
  }
}

export function simplifyPolylineBy(
  pts: ReadonlyArray<readonly [number, number]>,
  keepPoint: (px: number, pz: number, cx: number, cz: number, nx: number, nz: number) => boolean
): Array<[number, number]> {
  if (pts.length <= 2) return pts.map(([x, z]) => [x, z]);
  const out: Array<[number, number]> = [[pts[0][0], pts[0][1]]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, pz] = out[out.length - 1];
    const [cx, cz] = pts[i];
    const [nx, nz] = pts[i + 1];
    if (keepPoint(px, pz, cx, cz, nx, nz)) out.push([cx, cz]);
  }
  const last = pts[pts.length - 1];
  out.push([last[0], last[1]]);
  return out;
}

export function simplifyCollinearTurns(pts: ReadonlyArray<readonly [number, number]>): Array<[number, number]> {
  return simplifyPolylineBy(pts, (px, pz, cx, cz, nx, nz) => (cx - px) * (nz - cz) - (cz - pz) * (nx - cx) !== 0);
}

export function computeStarterClusters(spawns: readonly TilePoint[], gridSize = MAP_SIZE): TilePoint[] {
  const cx = gridSize * 0.5;
  const cz = gridSize * 0.5;
  const scale = gridSize / LEGACY_GEN_SIZE;
  return spawns.map((s) => {
    const dx = cx - s.tx;
    const dz = cz - s.tz;
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    const px = -uz;
    const pz = ux;
    return {
      tx: clamp(Math.round(s.tx + ux * (14.5 * scale) + px * (6.5 * scale)), 8, gridSize - 9),
      tz: clamp(Math.round(s.tz + uz * (14.5 * scale) + pz * (6.5 * scale)), 8, gridSize - 9),
    };
  });
}
