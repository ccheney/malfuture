/**
 * Pure map invariant & structure audit module.
 * Must remain strictly independent of src/engine, src/ui, and src/ai.
 */

import { WAVE6_PASSABLE_PROP_TYPES, WAVE7_PASSABLE_PROP_TYPES } from '../../assets/passablePropTypes.js';
import { coverFieldWalkSpread, nearestCoverFieldWalkPerSpawn } from './coverFields.js';
import {
  KERB_PASSABLE_ACCENTS,
  SKYLINE_SIGN_PROP_TYPES,
  isTileInStartViewport,
  type MapDataFields,
  type MapGenerationMetrics,
} from './constants.js';
import { buildTerrainStepMask, octileCostField, RAW_COST_INF } from './fields.js';
import { buildWalkableOutskirtsMask } from './landUse.js';
import { NON_BLOCKING_AMBIENT_PROPS, blockingFootprintTiles, buildLinkLaneClearanceMask } from './propPlacement.js';
import { HAZARD_SITE_REACH, SCENE_BASE_KEEPOUT_RADIUS } from './sceneComposer.js';
import { getSceneKitById } from './sceneKits/index.js';
import { smallestPairGap } from './contestedAnchors.js';
import { tunnelCrossSectionTiles } from './crossings.js';
import {
  BASE_ROAD_REACH,
  CROSSING_END_REACH,
  DISTRICT_ROAD_MARGIN,
  PIPE_APPROACH_OFFSET,
  PIPE_APPROACH_REACH,
  PIPE_BRIDGE_SITE_REACH,
  PYLON_PATH_REACH,
  countPavedConnectedBases,
  distanceToPath,
  districtRadiusLookup,
  linkEndWithinPlaceReach,
  linkPathKey,
  polylineCumulative,
  projectOntoPolyline,
  findHighwayJunctions,
  findPipelineCrossings,
  getPlaceById,
  hasAlternateRoadRoute,
  isBridgePropOnValidGraphSite,
  crossingBelongsToBridge,
  type Link,
  type Place,
} from './worldGraph.js';
import {
  buildWayfindingSignList,
  CLOSED_ROAD_END_RADIUS,
  collectMapHazards,
  createRoadGraphQueryCtx,
  getAnchoredSignToPlaceDistance,
  resolveSignRoadAnchor,
  type WayfindingSignSpec,
} from './wayfindingSigns.js';

const AUDIT_BIOME = {
  DIRT: 0,
  CONCRETE: 1,
  ASPHALT: 2,
  MARSH: 3,
  SEEP: 4,
  CLIFF: 5,
  WATER: 6,
  FORD: 7,
  RAMP: 8,
} as const;

const BRIDGE_SHAPED_PROPS = new Set(['highwayCloverleaf', 'ruinedOverpass', 'pipeBridge'] as const);

const FRONTIER_OUTPOST_PROPS = new Set(['solarConcentrator', 'radarDishArray', 'waterTankGantry', 'cyberCrateCluster']);

const OUTPOST_PAD_PROPS = new Set(['supplyHelipad', 'hologramProjectorPad', 'steamVentGrate']);

const NATURE_AND_AMBIENT_PROPS = new Set([
  'treeCluster',
  'bushMoss',
  'sporeFern',
  'rockCrag',
  'acidIslet',
  'skyDrone',
  'cyberPineGrove',
  'deadTree',
  'stumpCluster',
  'boulderField',
  'rockSpire',
  'reedBed',
  'dryGrassTuft',
  'thornScrub',
  'marshFungus',
  'scavengerDroneFlock',
  'dustDevilVortex',
  'ashMothSwarm',
]);

/** Unreached walk cost (`RAW_COST_INF` of `octileCostField`). */
const WALK_INF = RAW_COST_INF;
// The reach constants live in worldGraph.ts so the router, the utility planner and this audit share one definition.
export {
  BASE_ROAD_REACH,
  DISTRICT_ROAD_MARGIN,
  CROSSING_END_REACH,
  PIPE_BRIDGE_SITE_REACH,
  PIPE_APPROACH_OFFSET,
  PIPE_APPROACH_REACH,
  PYLON_PATH_REACH,
} from './worldGraph.js';

const CARDINAL_4: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const OCTO_8: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

export type RuleAnchorKind =
  | 'techLandmark'
  | 'garrison'
  | 'salvageRelay'
  | 'cache'
  | 'vault'
  | 'relic'
  | 'stealthPark'
  | 'waystation'
  | 'choke'
  | 'cryoLeak';

export interface AnchorFairnessEntry {
  kind: RuleAnchorKind;
  id: string;
  subType?: string;
  tx: number;
  tz: number;
  spawnDistances: number[];
  nearestSpawnIndex: number;
  nearestSpawnDistance: number;
  secondNearestSpawnDistance: number;
  contestedDiffRatio: number;
  allSpawnsSpreadRatio: number;
}

export interface AnchorKindFairnessSummary {
  count: number;
  nearestSpawnDistancesByPlayer: number[];
  mirroredSpreadRatio: number;
  maxContestedDiffRatio: number;
  avgContestedDiffRatio: number;
}

export interface AnchorFairnessReport {
  totalRuleAnchors: number;
  unreachableAnchorsCount: number;
  newRuleAnchorsCount: number;
  newRuleAnchorsCap: number;
  substationCount: number;
  watchPostCount: number;
  fortifiedRuinCount: number;
  cryoPumpCount: number;
  substationMirroredSpreadRatio: number;
  watchPostMirroredSpreadRatio: number;
  maxNewMirroredSpreadRatio: number;
  maxUniqueLandmarkContestedDiffRatio: number;
  maxFortifiedRuinContestedDiffRatio: number;
  maxRelayContestedDiffRatio: number;
  maxContestedSetDiffRatio: number;
  /**
   * Smallest distance in tiles between two members of the contested set (relays, fortified ruins,
   * unique landmarks), Infinity with fewer than two (#64). Must be at least `contestedAnchorFloor`.
   */
  contestedSetMinPairGap: number;
  /** Spacing floor the generator recorded for the contested set (12 down to 8; 0 when not recorded). */
  contestedAnchorFloor: number;
  minAnchorSpawnDistance: number;
  anchorsWithin18TilesCount: number;
  maxTechLandmarkContestedDiffRatio: number;
  avgTechLandmarkContestedDiffRatio: number;
  maxMirroredSpreadRatio: number;
  maxContestedDiffRatio: number;
  byKind: Record<RuleAnchorKind, AnchorKindFairnessSummary>;
  techLandmarks: AnchorFairnessEntry[];
  anchors: AnchorFairnessEntry[];
}

/**
 * Invariant report for one generated map. Distances are in tiles unless a field says otherwise.
 * "Asphalt" means `BIOME.ASPHALT`; an asphalt component is a set of asphalt tiles joined by
 * 8-neighbour adjacency (diagonals count). "Place" means a base (spawn) or an urban district.
 */
export interface MapAuditReport {
  /** `mapData.id`. */
  mapId: string;
  /** `mapData.seed`, the seed the map was generated from. */
  seed: number;
  /** True for `generateProceduralMap` output. */
  isProcedural: boolean;
  /** Grid edge length in tiles. */
  size: number;
  /** Number of bases (`mapData.spawns`). */
  spawnCount: number;
  /** Number of urban districts (`mapData.urbanDistricts`). */
  districtCount: number;
  /**
   * Bases reachable on foot from base 0: 4-neighbour flood fill over tiles with `walkGrid === 1`
   * that are not cliff, water or seep, stepping only where the height change is <= 1.45 or either
   * tile is a ramp. Base 0 itself counts.
   */
  walkableConnectedSpawns: number;
  /** Districts with at least one tile reached by that flood fill within 6 tiles (square) of the centre. */
  walkableConnectedDistricts: number;
  /**
   * Bases reachable from base 0 through `worldGraph` links of a paved class (highway or arterial),
   * walking the link graph from place to place. Base 0 itself counts.
   */
  worldGraphPavedConnectedSpawns: number;
  /** `worldGraphPavedConnectedSpawns === spawnCount`. */
  allSpawnsConnectedByPavedLinks: boolean;
  /** Bases in the main road network. See `computeRoadJoins` for the exact rule. */
  roadJoinedBases: number;
  /** Districts in the main road network. See `computeRoadJoins` for the exact rule. */
  roadJoinedDistricts: number;
  /**
   * True when every base and every district is in the main road network: an asphalt component
   * reaches each place (bases: within `BASE_ROAD_REACH` tiles, square; districts: within
   * `radius + DISTRICT_ROAD_MARGIN`), and the places link up through components, through places
   * where roads meet, and through bridges and tunnels.
   */
  allBasesAndDistrictsJoinedByRoad: boolean;
  /** Number of real bridges (`mapData.bridges`). */
  realBridgesCount: number;
  /**
   * Bridge ends whose side reaches no place: with bridge deck tiles removed, no asphalt component
   * within `CROSSING_END_REACH` tiles of that end reaches a base or district (same reach as above).
   * Counted per end, so a bridge contributes 0, 1 or 2. This is the Phase 0 rule, kept unchanged
   * and reported; Phase 1 enforces `bridgeSidesReachingNoPlaceViaCrossings`.
   */
  bridgeSidesReachingNoPlace: number;
  /**
   * Bridge ends whose side reaches no place when the side may continue across other bridges: the
   * end's components (within `CROSSING_END_REACH`) reach a base, a district, an edge portal or a
   * `worldGraph` portal or scene place (within 8 tiles), directly or through the far end of any
   * other bridge. The bridge being tested is never used. This accepts multi-span causeways whose
   * middle islands hold no place (`shattered_causeway`). Counted per end; enforced at 0 (#40, #46).
   */
  bridgeSidesReachingNoPlaceViaCrossings: number;
  /** Bridges whose `length` or end-to-end span is under 8 tiles. */
  bridgesShorterThan8Tiles: number;
  /** Number of tunnels (`mapData.tunnels`). */
  tunnelsCount: number;
  /**
   * Bridge-shaped props (`highwayCloverleaf`, `ruinedOverpass`, `pipeBridge`) that stand on no valid
   * `worldGraph` site (see `isBridgePropOnValidGraphSite`). Phase 0 placed none at all; Phase 1
   * places them only on graph sites (#44), so a prop counts as standalone when it is off its site.
   * Enforced at 0 (#28, #44).
   */
  standaloneBridgePropsCount: number;
  /** Same count as `standaloneBridgePropsCount`, under the name the #44 acceptance table uses. */
  bridgePropsNotOnLink: number;
  /** All bridge-shaped props on the map, split by prop type. */
  bridgePropsByType: {
    highwayCloverleaf: number;
    ruinedOverpass: number;
    pipeBridge: number;
  };
  /** Bridge-shaped props with a water or seep tile within 4 tiles (square). */
  bridgePropsNearWaterCount: number;
  /** `worldGraph` links in the `severed` state. At most one per map (#44). */
  severedLinksCount: number;
  /** Severed links whose two places are not joined by another route of paved links. Enforced at 0. */
  severedLinksWithoutAlternateRoute: number;
  /**
   * Bridges, causeways, viaducts, chokes and tunnels whose tiles, blocked on the walk grid, leave two
   * spawns unconnected (#64). Enforced at 0 on the presets; reported on the procedural sweep.
   */
  cutCrossingsDisconnectingSpawnsCount: number;
  /** The ids counted in `cutCrossingsDisconnectingSpawnsCount`. */
  cutCrossingsDisconnectingSpawns: string[];
  /** Bridges, causeways, viaducts and tunnels that no link crossing names (#59). Enforced at 0. */
  crossingsNamedByNoLink: number;
  /**
   * How many of each map object master already places (#64): Phase 2b moves relays, unique landmarks
   * and the objects spaced around them, but places as many of each. Held equal to the baseline.
   */
  objectCounts: Record<string, number>;
  /** `worldGraph` links of class `power`. */
  powerLinksCount: number;
  /** `worldGraph` links of class `pipeline`. */
  pipelineLinksCount: number;
  /** Power or pipeline links whose `from` or `to` names no place in the graph. Enforced at 0 (#45). */
  utilityLinksMissingPlaceCount: number;
  /** `utilityPowerPylon` props more than 5.5 tiles from every power link path. Enforced at 0 (#45). */
  powerPylonsNotOnLink: number;
  /**
   * Links whose first path point is not within reach of `from`, or whose last path point is not
   * within reach of `to`. Reach: a base `BASE_ROAD_REACH` (square), a district
   * `radius + DISTRICT_ROAD_MARGIN`, any other place `CROSSING_END_REACH` (see `isWithinPlaceReach`).
   * Enforced at 0 (#38, #41).
   */
  linkEndsOutsidePlaceReach: number;
  /** Links whose path (in either direction) equals another link's path; every member counts. Enforced at 0. */
  linksSharingPath: number;
  /** Links with `from === to`. Enforced at 0. */
  selfLinks: number;
  /**
   * Pipeline crossings (`findPipelineCrossings`: a pipeline over a road or water) with no `pipeBridge`
   * within `PIPE_BRIDGE_SITE_REACH` tiles. Enforced at 0 (#44, #45).
   */
  pipelineCrossingsWithoutBridge: number;
  /**
   * `pipeBridge` props without a pipe piece (`pipelineSegmentRun` or `pipelineJunctionValve`) on both
   * approaches: along the nearest pipeline link, a pipe piece within `PIPE_APPROACH_OFFSET` tiles of
   * the path and within `PIPE_APPROACH_REACH` tiles of path length before the bridge, and another
   * after it. Enforced at 0 (#45).
   */
  pipeBridgesWithoutPipeOnBothApproaches: number;
  /** Power links with fewer than two `utilityPowerPylon` props within 4 tiles of the path. Enforced at 0 (#45). */
  powerLinksWithFewerThanTwoPylons: number;
  /** `initialCrystals` tiles whose biome is asphalt. Enforced at 0. */
  crystalTilesOnAsphalt: number;
  /** Bridges and viaducts (`mapData.bridges`, `mapData.viaducts`) that no `worldGraph` crossing names. Enforced at 0 (#41). */
  bridgesNamedByNoCrossing: number;
  /**
   * `worldGraph` crossings whose `bridgeId` names no bridge or viaduct, or a span the crossing does not
   * belong to (`crossingBelongsToBridge`: both ends within `BRIDGE_END_MATCH` tiles of the span's ends,
   * or both ends on its deck). Enforced at 0 (#41).
   */
  crossingsNamingForeignBridge: number;
  /** Bridge, causeway and viaduct crossings with no `bridgeId`. Enforced at 0 (#41). */
  bridgeCrossingsNamingNoBridge: number;
  /** All props on the map. */
  totalPropsCount: number;
  /**
   * Built props in the outskirts: not nature or ambient (trees, moss, ferns, rocks, islets, sky
   * drones, pine groves) and not within `radius + 2` of any district centre.
   */
  outskirtsStructuresTotal: number;
  /** Outskirts structures that belong to a scene: their id is in some scene site's `propIds`. */
  outskirtsStructuresInScene: number;
  /** Outskirts structures placed by a link stage (`LINK_DRESSED_STAGES`) and in no scene. */
  outskirtsStructuresOnLink: number;
  /** `outskirtsStructuresTotal - outskirtsStructuresInScene`. */
  outskirtsStructuresOutsideScene: number;
  outskirtsTilesTotal: number;
  outskirtsTilesEmpty: number;
  emptyOutskirtsRatio: number;
  /**
   * Frontier outpost props (solar concentrator, radar dish array, water tank gantry, crate cluster)
   * outside districts that stand alone. A prop is clustered when another outpost prop is within 6
   * tiles and a pad prop (helipad, hologram pad, steam grate) is within 6 tiles or a concrete tile is
   * within 4 (square); or when it is within 6.5 tiles of a vignette with another built prop within 6.
   * Enforced at 0 (#29).
   */
  standaloneFrontierOutpostPropsCount: number;
  /** All frontier outpost props, inside or outside districts. */
  frontierOutpostPropsTotal: number;
  /** Frontier outpost props not within `radius + 2` of a district centre. */
  frontierOutpostPropsOutsideDistricts: number;
  /** Number of vignette scenes (`mapData.vignettes`). */
  scenesCount: number;
  /** Scene sites of scenic kits (no `rule`). The #55 table wants 40 to 60. */
  scenicScenesCount: number;
  /** Scene sites of objective kits (with a `rule`). */
  ruleScenesCount: number;
  /** Distinct scenic kits used on this map, the small start-view kit left out. The #55 table wants 10 to 14. */
  scenicKitsCount: number;
  /** Scenic kits with `maxCount` 1 that placed more than one site (#55 review). Must be 0. */
  capOneKitsOverCap: number;
  /** Distinct objective kits used on this map. */
  objectiveKitsCount: number;
  /** Objective sites (with a `rule`) that framed no props at all. Held at the preset baseline. */
  objectiveSitesWithoutProps: number;
  /**
   * Power links with no scene place at either end: the network's own links. A network link a tap
   * split counts once per half. Held at or above the preset baseline, so scenes cannot take one.
   */
  nonTapPowerLinks: number;
  /** Pipeline links with no scene place at either end. Held at or above the preset baseline. */
  nonTapPipelineLinks: number;
  /**
   * Network pipe bridges: `utilityPlan` pipe bridge sites without the `tap` flag. Held at or above the
   * preset baseline; tap bridges (at the crossings scene spurs make) are not counted, so none can hide
   * a lost network bridge.
   */
  networkPipeBridges: number;
  /**
   * Network utility sites (`utilityPlan`, no `tap` flag) of a blocking type on a link lane core. They
   * keep the tiles the network chose before scenes; held at or below the preset baseline.
   */
  networkUtilitySitesOnLane: number;
  /** Scene sites by state (#48), scenic and objective kits together. */
  scenesByState: Record<string, number>;
  /** Scene site `propIds` that match no prop on the map. Enforced at 0. */
  sceneSitePropIdsMissing: number;
  /** Scene site `placeId`, `spurLinkId`, `hostLinkId` or `utilityLinkIds` that name nothing in the graph. Enforced at 0. */
  sceneSiteRefsDangling: number;
  /** Power links that feed a scene site (`utilityLinkIds`) with fewer than two pylons. Enforced at 0. */
  scenePowerLinksWithFewerThanTwoPylons: number;
  /** Links whose path has fewer than two points or no length. Enforced at 0. */
  zeroLengthLinks: number;
  /**
   * Arterial spur links (track spurs are dirt) where under 90% of the path tiles outside the site pad
   * (2.5 tiles of the site) are
   * asphalt or pad concrete, sampling one tile step at a time along each path segment.
   */
  spurLinksWithUnpavedPath: number;
  /**
   * Props of scenic sites (objective kits are exempt) whose tile is within `SCENE_BASE_KEEPOUT_RADIUS`
   * tiles of a spawn tile, the distance the composer checks for the site and every part.
   */
  scenicPartsInsideKeepout: number;
  /**
   * Spawns whose default 16:9 start frame shows a lit scenic site's skyline sign at or beyond the
   * base stand-off (`SCENE_BASE_KEEPOUT_RADIUS`) (#81): the kit has lights, the site is not
   * abandoned, overgrown or ruined, and one of its sign props projects inside the frame.
   */
  startViewSpawnsFilled: number;
  /**
   * Share of district props (stage `district_*`) that are passable kerb accents
   * (`KERB_PASSABLE_ACCENTS`) rather than buildings and street furniture (#19). A rise means kept-clear
   * lanes are turning district buildings into accents.
   */
  districtKerbAccentShare: number;
  /**
   * Geothermal vents, cryo leaks, street transformers, stealth parks, chokes and acid seeps with no
   * scene site within `HAZARD_SITE_REACH` tiles (#80): no cause scene grounds them.
   */
  hazardsWithoutSite: number;
  /** Power and pipeline links between a hazard grounding site's place and a base place (#80). */
  hazardFeedersFromBase: number;
  /**
   * Objective sites whose kit names a blocking landmark (`substationYard`, `pumpHouse`) but which
   * stand without it, because no tile outside the capture ring fits (#67, #68).
   */
  ruleLandmarksMissing: number;
  /** Number of distinct vignette kinds. */
  sceneKindsCount: number;
  /** Sorted distinct vignette kinds. */
  sceneKinds: string[];
  /** Scene sites with road or track access. */
  roadServedScenesCount: number;
  /**
   * Road-served sites with neither a valid spur nor a valid host link. A spur is valid when it is an
   * `arterial` link (`track` for track access) with at least two points and some length, one end at the site's
   * `'scene'` place, and both path ends within reach of the places it names. A host link is valid
   * when it exists and passes within 6 tiles of the site. Enforced at 0.
   */
  roadServedScenesMissingSpurCount: number;
  spawnToSpawnPathDeltaRatio: number;
  /**
   * #75 path row: the largest walk-cost rise over every spawn pair with every walk-blocking prop on
   * its footprint tiles (the simulation's blockers), against the bare walk grid. Infinity when a pair
   * that walks on bare ground no longer connects.
   */
  spawnToSpawnPropPathDeltaRatio: number;
  linkLaneBlockingViolationsCount: number;
  anchorFairness: AnchorFairnessReport;
  /**
   * Road ends that are not at a place. The map is reduced to 6x6-tile cells, a cell is road if it
   * holds any asphalt, and a road cell with at most one road neighbour (8-neighbour) is an end. An
   * end counts unless its cell centre is within 16 tiles of a base, `radius + 5` of a district, 7 of
   * a salvage node, or 8 of an edge portal, tunnel end or centre, or bridge end or centre.
   */
  roadEndsNotAtPlace: number;
  /** Asphalt components beyond the first (any size, including small pads): component count minus one. */
  orphanAsphaltFragments: number;
  /**
   * Clusters (8-neighbour) of asphalt tiles that have water or seep within 2 tiles on two opposite
   * sides (N and S, or E and W) and lie more than 2.5 tiles from any bridge tile or bridge axis.
   */
  asphaltOnWaterNoStructure: number;
  /** Number of edge portals (`mapData.edgePortals`). */
  edgePortalsCount: number;
  /** `edgePortalsCount >= 2`. */
  hasAtLeastTwoEdgePortals: boolean;
  /** `spawnCount + districtCount`. */
  settlementCount: number;
  /**
   * True when the asphalt network has a cycle: on 8x8-tile cells (a cell is road if it holds any
   * asphalt, 4-neighbour links), some link has an alternative path of 5 or more cells. Asphalt the
   * scene stage paved (`scenePavedTiles`: spurs and pads, all dead ends) is left out.
   */
  hasSettlementLoop: boolean;
  /** `settlementCount >= 3 && !hasSettlementLoop`. */
  threePlusSettlementsNoLoop: boolean;
  signTruth: SignTruthReport;
  coverFieldsCount: number;
  coverFieldsWithin18TilesCount: number;
  coverFieldsRuleOverlapCount: number;
  coverFieldsMinSpawnDistance: number;
  /** Per spawn, walk distance in tiles to its nearest cover field (#112); `Infinity` when none is reachable. */
  coverFieldsNearestWalkPerSpawn: number[];
  /** `(max - min) / mean` of `coverFieldsNearestWalkPerSpawn`; 0 with no field or fewer than two spawns. */
  coverFieldsWalkSpread: number;
  /** Deterministic work counters copied from `mapData.generationMetrics` (no wall-clock time). */
  generationMetrics: MapGenerationMetrics;
}

export type { WayfindingSignDestination, WayfindingSignKind, WayfindingSignSpec } from './wayfindingSigns.js';

export interface SignTruthReport {
  totalSigns: number;
  destinationSignsCount: number;
  unreachableOrMissingDestinationCount: number;
  distanceMismatchCount: number;
  maxDistanceErrorTiles: number;
  hazardsTotal: number;
  hazardsWithWarningSignCount: number;
  hazardsMissingWarningSignCount: number;
  hazardWarningCoverageRatio: number;
  closedRoadSignsCount: number;
  closedRoadViolationCount: number;
  violations: string[];
  passed: boolean;
}

function clampInt(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

function hasBiomeInRadius(
  biomes: Uint8Array,
  size: number,
  tx: number,
  tz: number,
  radius: number,
  targetA: number,
  targetB?: number
): boolean {
  const x0 = Math.max(0, tx - radius);
  const x1 = Math.min(size - 1, tx + radius);
  const z0 = Math.max(0, tz - radius);
  const z1 = Math.min(size - 1, tz + radius);
  for (let z = z0; z <= z1; z++) {
    const row = z * size;
    for (let x = x0; x <= x1; x++) {
      const b = biomes[row + x];
      if (b === targetA || (targetB !== undefined && b === targetB)) return true;
    }
  }
  return false;
}

/** Whether every spawn reaches spawn 0 on `walk` (4-neighbour, the steps `computeWalkableConnectivity` takes). */
function spawnsWalkConnected(
  walk: Uint8Array,
  biomes: Uint8Array,
  heights: Float32Array,
  size: number,
  spawns: ReadonlyArray<{ tx: number; tz: number }>
): boolean {
  const N = size * size;
  const visited = new Uint8Array(N);
  const queue = new Int32Array(N);
  const isPassable = (idx: number): boolean => {
    if (walk[idx] !== 1) return false;
    const b = biomes[idx];
    return b !== AUDIT_BIOME.CLIFF && b !== AUDIT_BIOME.WATER && b !== AUDIT_BIOME.SEEP;
  };
  const canStep = (aIdx: number, bIdx: number): boolean =>
    biomes[aIdx] === AUDIT_BIOME.RAMP ||
    biomes[bIdx] === AUDIT_BIOME.RAMP ||
    Math.abs(heights[aIdx] - heights[bIdx]) <= 1.45;
  const s0 = spawns[0];
  const startIdx = clampInt(s0.tz, 0, size - 1) * size + clampInt(s0.tx, 0, size - 1);
  let head = 0;
  let tail = 0;
  visited[startIdx] = 1;
  queue[tail++] = startIdx;
  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % size;
    const cz = (cur - cx) / size;
    for (let d = 0; d < 4; d++) {
      const nx = cx + CARDINAL_4[d][0];
      const nz = cz + CARDINAL_4[d][1];
      if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
      const nIdx = nz * size + nx;
      if (visited[nIdx] || !isPassable(nIdx) || !canStep(cur, nIdx)) continue;
      visited[nIdx] = 1;
      queue[tail++] = nIdx;
    }
  }
  return spawns.every((s) => visited[clampInt(s.tz, 0, size - 1) * size + clampInt(s.tx, 0, size - 1)] === 1);
}

function computeWalkableConnectivity(mapData: MapDataFields): {
  connectedSpawns: number;
  connectedDistricts: number;
} {
  const size = mapData.size;
  const N = size * size;
  const { spawns, biomes, walkGrid, heights } = mapData;
  const districts = mapData.urbanDistricts || [];

  if (!Array.isArray(spawns) || spawns.length === 0) {
    return { connectedSpawns: 0, connectedDistricts: 0 };
  }

  const visited = new Uint8Array(N);
  const queue = new Int32Array(N);
  const isPassable = (idx: number): boolean => {
    if (walkGrid[idx] !== 1) return false;
    const b = biomes[idx];
    return b !== AUDIT_BIOME.CLIFF && b !== AUDIT_BIOME.WATER && b !== AUDIT_BIOME.SEEP;
  };
  const canStep = (aIdx: number, bIdx: number): boolean => {
    if (biomes[aIdx] === AUDIT_BIOME.RAMP || biomes[bIdx] === AUDIT_BIOME.RAMP) return true;
    return Math.abs(heights[aIdx] - heights[bIdx]) <= 1.45;
  };

  let head = 0;
  let tail = 0;
  const s0 = spawns[0];
  const startIdx = clampInt(s0.tz, 0, size - 1) * size + clampInt(s0.tx, 0, size - 1);
  visited[startIdx] = 1;
  queue[tail++] = startIdx;

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % size;
    const cz = (cur - cx) / size;
    for (let d = 0; d < 4; d++) {
      const nx = cx + CARDINAL_4[d][0];
      const nz = cz + CARDINAL_4[d][1];
      if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
      const nIdx = nz * size + nx;
      if (visited[nIdx] || !isPassable(nIdx) || !canStep(cur, nIdx)) continue;
      visited[nIdx] = 1;
      queue[tail++] = nIdx;
    }
  }

  let connectedSpawns = 0;
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    const idx = clampInt(s.tz, 0, size - 1) * size + clampInt(s.tx, 0, size - 1);
    if (visited[idx]) connectedSpawns++;
  }

  let connectedDistricts = 0;
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    let reached = false;
    const x0 = Math.max(0, d.cx - 6);
    const x1 = Math.min(size - 1, d.cx + 6);
    const z0 = Math.max(0, d.cz - 6);
    const z1 = Math.min(size - 1, d.cz + 6);
    for (let z = z0; z <= z1 && !reached; z++) {
      for (let x = x0; x <= x1; x++) {
        if (visited[z * size + x]) {
          reached = true;
          break;
        }
      }
    }
    if (reached) connectedDistricts++;
  }

  return { connectedSpawns, connectedDistricts };
}

function labelAsphaltComponents(
  biomes: Uint8Array,
  size: number,
  excludedMask: Uint8Array | null
): {
  compId: Int32Array;
  compSizes: number[];
} {
  const N = size * size;
  const compId = new Int32Array(N);
  compId.fill(-1);
  const compSizes: number[] = [];
  const queue = new Int32Array(N);

  for (let i = 0; i < N; i++) {
    if (biomes[i] !== AUDIT_BIOME.ASPHALT || compId[i] >= 0) continue;
    if (excludedMask && excludedMask[i]) continue;

    const cid = compSizes.length;
    let head = 0;
    let tail = 0;
    compId[i] = cid;
    queue[tail++] = i;

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % size;
      const cz = (cur - cx) / size;
      for (let d = 0; d < OCTO_8.length; d++) {
        const nx = cx + OCTO_8[d][0];
        const nz = cz + OCTO_8[d][1];
        if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
        const nIdx = nz * size + nx;
        if (compId[nIdx] >= 0 || biomes[nIdx] !== AUDIT_BIOME.ASPHALT) continue;
        if (excludedMask && excludedMask[nIdx]) continue;
        compId[nIdx] = cid;
        queue[tail++] = nIdx;
      }
    }
    compSizes.push(tail);
  }

  return { compId, compSizes };
}

function componentNearPoint(compId: Int32Array, size: number, cx: number, cz: number, radius: number): number[] {
  const seen = new Set<number>();
  const r2 = radius * radius;
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(size - 1, Math.ceil(cx + radius));
  const z0 = Math.max(0, Math.floor(cz - radius));
  const z1 = Math.min(size - 1, Math.ceil(cz + radius));
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      if ((x - cx) * (x - cx) + (z - cz) * (z - cz) > r2) continue;
      const cid = compId[z * size + x];
      if (cid >= 0) seen.add(cid);
    }
  }
  return [...seen];
}

function componentNearSquare(compId: Int32Array, size: number, cx: number, cz: number, half: number): number[] {
  const seen = new Set<number>();
  const x0 = Math.max(0, Math.floor(cx - half));
  const x1 = Math.min(size - 1, Math.ceil(cx + half));
  const z0 = Math.max(0, Math.floor(cz - half));
  const z1 = Math.min(size - 1, Math.ceil(cz + half));
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      const cid = compId[z * size + x];
      if (cid >= 0) seen.add(cid);
    }
  }
  return [...seen];
}

/** Asphalt components that reach a base (see `BASE_ROAD_REACH`). */
function componentsReachingBase(compId: Int32Array, size: number, tx: number, tz: number): number[] {
  return componentNearSquare(compId, size, tx, tz, BASE_ROAD_REACH);
}

/** Asphalt components that reach a district (see `DISTRICT_ROAD_MARGIN`). */
function componentsReachingDistrict(
  compId: Int32Array,
  size: number,
  d: { cx: number; cz: number; radius: number }
): number[] {
  return componentNearPoint(compId, size, d.cx, d.cz, d.radius + DISTRICT_ROAD_MARGIN);
}

/**
 * Road network graph used by the "joined by road" rows.
 *
 * Nodes are the 8-connected asphalt components, every base and every district. Edges join:
 * - a component and a base it reaches (`BASE_ROAD_REACH`);
 * - a component and a district it reaches (`DISTRICT_ROAD_MARGIN`);
 * - the components at the two ends of each bridge or tunnel (`CROSSING_END_REACH`), since a deck or
 *   bore need not be painted asphalt.
 *
 * Bases and districts are places where roads meet, so a road that ends at a base and another that
 * leaves it are joined through that base. The main network is the group holding the most places
 * (ties go to the group holding the lowest-index base). Returns, per base and per district, whether
 * it is in the main network.
 *
 * On the current generator, removing the district junctions or the crossing links changes no row on
 * the 21 presets or the procedural sweep, because roads are still painted across water. Both stay so
 * the rows remain correct once crossings are the only link over water or between road pieces.
 */
export function computeRoadJoins(mapData: MapDataFields): { basesJoined: boolean[]; districtsJoined: boolean[] } {
  const size = mapData.size;
  const spawns = mapData.spawns || [];
  const districts = mapData.urbanDistricts || [];
  const bridges = mapData.bridges || [];
  const tunnels = mapData.tunnels || [];
  const { compId, compSizes } = labelAsphaltComponents(mapData.biomes, size, null);
  const C = compSizes.length;
  const baseNode = (i: number): number => C + i;
  const districtNode = (i: number): number => C + spawns.length + i;
  const parent = new Int32Array(C + spawns.length + districts.length);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };

  for (let i = 0; i < spawns.length; i++) {
    for (const cid of componentsReachingBase(compId, size, spawns[i].tx, spawns[i].tz)) union(cid, baseNode(i));
  }
  for (let i = 0; i < districts.length; i++) {
    for (const cid of componentsReachingDistrict(compId, size, districts[i])) union(cid, districtNode(i));
  }
  const linkEnds = (ax: number, az: number, bx: number, bz: number): void => {
    const aComps = componentNearPoint(compId, size, ax, az, CROSSING_END_REACH);
    const bComps = componentNearPoint(compId, size, bx, bz, CROSSING_END_REACH);
    for (const a of aComps) for (const b of bComps) union(a, b);
  };
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    linkEnds(br.ax ?? br.tx, br.az ?? br.tz, br.bx ?? br.tx, br.bz ?? br.tz);
  }
  for (let i = 0; i < tunnels.length; i++) {
    linkEnds(tunnels[i].ax, tunnels[i].az, tunnels[i].bx, tunnels[i].bz);
  }

  const placeNodes: number[] = [];
  for (let i = 0; i < spawns.length; i++) placeNodes.push(baseNode(i));
  for (let i = 0; i < districts.length; i++) placeNodes.push(districtNode(i));
  const placesPerGroup = new Map<number, number>();
  for (const n of placeNodes) {
    const r = find(n);
    placesPerGroup.set(r, (placesPerGroup.get(r) || 0) + 1);
  }
  let mainGroup = -1;
  let mainCount = 0;
  for (const n of placeNodes) {
    const r = find(n);
    const count = placesPerGroup.get(r) || 0;
    if (count > mainCount) {
      mainCount = count;
      mainGroup = r;
    }
  }
  return {
    basesJoined: spawns.map((_, i) => find(baseNode(i)) === mainGroup),
    districtsJoined: districts.map((_, i) => find(districtNode(i)) === mainGroup),
  };
}

function detectSettlementLoop(biomes: Uint8Array, size: number): boolean {
  const cellSize = 8;
  const gw = Math.ceil(size / cellSize);
  const gN = gw * gw;
  const coarse = new Uint8Array(gN);

  for (let tz = 0; tz < size; tz++) {
    const gz = Math.floor(tz / cellSize);
    const row = tz * size;
    for (let tx = 0; tx < size; tx++) {
      if (biomes[row + tx] === AUDIT_BIOME.ASPHALT) {
        coarse[gz * gw + Math.floor(tx / cellSize)] = 1;
      }
    }
  }

  const edges: Array<[number, number]> = [];
  for (let gz = 0; gz < gw; gz++) {
    for (let gx = 0; gx < gw; gx++) {
      const u = gz * gw + gx;
      if (!coarse[u]) continue;
      if (gx + 1 < gw && coarse[u + 1]) edges.push([u, u + 1]);
      if (gz + 1 < gw && coarse[u + gw]) edges.push([u, u + gw]);
    }
  }

  const dist = new Int16Array(gN);
  const queue = new Int32Array(gN);
  for (let e = 0; e < edges.length; e++) {
    const [u, v] = edges[e];
    dist.fill(-1);
    dist[u] = 0;
    let head = 0;
    let tail = 0;
    queue[tail++] = u;

    while (head < tail) {
      const cur = queue[head++];
      if (cur === v) break;
      const dCur = dist[cur];
      const cx = cur % gw;
      const cz = (cur - cx) / gw;
      for (let d = 0; d < 4; d++) {
        const nx = cx + CARDINAL_4[d][0];
        const nz = cz + CARDINAL_4[d][1];
        if (nx < 0 || nx >= gw || nz < 0 || nz >= gw) continue;
        const nIdx = nz * gw + nx;
        if (!coarse[nIdx]) continue;
        if ((cur === u && nIdx === v) || (cur === v && nIdx === u)) continue;
        if (dist[nIdx] >= 0) continue;
        dist[nIdx] = dCur + 1;
        queue[tail++] = nIdx;
      }
    }
    if (dist[v] >= 5) return true;
  }

  return false;
}

function countAsphaltOnWaterNoStructure(mapData: MapDataFields): number {
  const size = mapData.size;
  const N = size * size;
  const { biomes } = mapData;
  const bridges = mapData.bridges || [];
  const bridgeCovered = new Uint8Array(N);

  const markDisk = (cx: number, cz: number, r: number): void => {
    const r2 = r * r;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(size - 1, Math.ceil(cx + r));
    const z0 = Math.max(0, Math.floor(cz - r));
    const z1 = Math.min(size - 1, Math.ceil(cz + r));
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if ((x - cx) * (x - cx) + (z - cz) * (z - cz) <= r2) {
          bridgeCovered[z * size + x] = 1;
        }
      }
    }
  };

  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    if (Array.isArray(br.tiles)) {
      for (let j = 0; j < br.tiles.length; j++) {
        markDisk(br.tiles[j].tx, br.tiles[j].tz, 2.5);
      }
    }
    if (br.ax !== undefined && br.az !== undefined && br.bx !== undefined && br.bz !== undefined) {
      const steps = Math.max(4, Math.ceil(Math.hypot(br.bx - br.ax, br.bz - br.az)));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        markDisk(br.ax + (br.bx - br.ax) * t, br.az + (br.bz - br.az) * t, 2.5);
      }
    }
  }

  const isWet = (tx: number, tz: number): boolean => {
    if (tx < 0 || tx >= size || tz < 0 || tz >= size) return false;
    const b = biomes[tz * size + tx];
    return b === AUDIT_BIOME.WATER || b === AUDIT_BIOME.SEEP;
  };

  const flagged = new Uint8Array(N);
  for (let tz = 2; tz < size - 2; tz++) {
    for (let tx = 2; tx < size - 2; tx++) {
      const idx = tz * size + tx;
      if (biomes[idx] !== AUDIT_BIOME.ASPHALT || bridgeCovered[idx]) continue;
      const wetN = isWet(tx, tz - 1) || isWet(tx, tz - 2);
      const wetS = isWet(tx, tz + 1) || isWet(tx, tz + 2);
      const wetE = isWet(tx + 1, tz) || isWet(tx + 2, tz);
      const wetW = isWet(tx - 1, tz) || isWet(tx - 2, tz);
      if ((wetN && wetS) || (wetE && wetW)) {
        flagged[idx] = 1;
      }
    }
  }

  // Count contiguous clusters of uncovered water-crossing asphalt
  let clusters = 0;
  const visited = new Uint8Array(N);
  const queue = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    if (!flagged[i] || visited[i]) continue;
    clusters++;
    let head = 0;
    let tail = 0;
    visited[i] = 1;
    queue[tail++] = i;
    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % size;
      const cz = (cur - cx) / size;
      for (let d = 0; d < OCTO_8.length; d++) {
        const nx = cx + OCTO_8[d][0];
        const nz = cz + OCTO_8[d][1];
        if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
        const nIdx = nz * size + nx;
        if (visited[nIdx] || !flagged[nIdx]) continue;
        visited[nIdx] = 1;
        if (tail < queue.length) queue[tail++] = nIdx;
      }
    }
  }
  return clusters;
}

function countRoadEndsNotAtPlace(mapData: MapDataFields): number {
  const size = mapData.size;
  const { biomes, spawns, salvageNodes } = mapData;
  const districts = mapData.urbanDistricts || [];
  const bridges = mapData.bridges || [];
  const tunnels = mapData.tunnels || [];
  const edgePortals = mapData.edgePortals || [];

  const cellSize = 6;
  const cw = Math.ceil(size / cellSize);
  const coarse = new Uint8Array(cw * cw);

  for (let tz = 0; tz < size; tz++) {
    const gz = Math.floor(tz / cellSize);
    const row = tz * size;
    for (let tx = 0; tx < size; tx++) {
      if (biomes[row + tx] === AUDIT_BIOME.ASPHALT) {
        coarse[gz * cw + Math.floor(tx / cellSize)] = 1;
      }
    }
  }

  const isNearPlace = (tx: number, tz: number): boolean => {
    for (let i = 0; i < spawns.length; i++) {
      const dx = tx - spawns[i].tx;
      const dz = tz - spawns[i].tz;
      if (dx * dx + dz * dz <= 256) return true;
    }
    for (let i = 0; i < districts.length; i++) {
      const dx = tx - districts[i].cx;
      const dz = tz - districts[i].cz;
      const r = districts[i].radius + 5;
      if (dx * dx + dz * dz <= r * r) return true;
    }
    for (let i = 0; i < salvageNodes.length; i++) {
      const dx = tx - salvageNodes[i].tx;
      const dz = tz - salvageNodes[i].tz;
      if (dx * dx + dz * dz <= 49) return true;
    }
    for (let i = 0; i < edgePortals.length; i++) {
      const dx = tx - edgePortals[i].tx;
      const dz = tz - edgePortals[i].tz;
      if (dx * dx + dz * dz <= 64) return true;
    }
    for (let i = 0; i < tunnels.length; i++) {
      const tun = tunnels[i];
      if (
        (tx - tun.ax) * (tx - tun.ax) + (tz - tun.az) * (tz - tun.az) <= 64 ||
        (tx - tun.bx) * (tx - tun.bx) + (tz - tun.bz) * (tz - tun.bz) <= 64 ||
        (tx - tun.cx) * (tx - tun.cx) + (tz - tun.cz) * (tz - tun.cz) <= 64
      ) {
        return true;
      }
    }
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      if ((tx - br.tx) * (tx - br.tx) + (tz - br.tz) * (tz - br.tz) <= 64) return true;
      if (br.ax !== undefined && br.az !== undefined && (tx - br.ax) ** 2 + (tz - br.az) ** 2 <= 64) return true;
      if (br.bx !== undefined && br.bz !== undefined && (tx - br.bx) ** 2 + (tz - br.bz) ** 2 <= 64) return true;
    }
    const wgPlaces = mapData.worldGraph?.places || [];
    for (let i = 0; i < wgPlaces.length; i++) {
      const pl = wgPlaces[i];
      if (pl.kind === 'scene' && (tx - pl.tx) ** 2 + (tz - pl.tz) ** 2 <= 100) return true;
    }
    return false;
  };

  let deadEnds = 0;
  for (let gz = 0; gz < cw; gz++) {
    for (let gx = 0; gx < cw; gx++) {
      if (!coarse[gz * cw + gx]) continue;
      let nb = 0;
      for (let d = 0; d < OCTO_8.length; d++) {
        const nx = gx + OCTO_8[d][0];
        const nz = gz + OCTO_8[d][1];
        if (nx >= 0 && nx < cw && nz >= 0 && nz < cw && coarse[nz * cw + nx]) {
          nb++;
        }
      }
      if (nb <= 1) {
        const centerTx = gx * cellSize + cellSize * 0.5;
        const centerTz = gz * cellSize + cellSize * 0.5;
        if (!isNearPlace(centerTx, centerTz)) {
          deadEnds++;
        }
      }
    }
  }
  return deadEnds;
}

export function isBlockingAuditPropType(type: string): boolean {
  return (
    !WAVE6_PASSABLE_PROP_TYPES.has(type) &&
    !WAVE7_PASSABLE_PROP_TYPES.has(type) &&
    !NON_BLOCKING_AMBIENT_PROPS.has(type)
  );
}

function isWalkableAuditTile(biomes: Uint8Array, walkGrid: Uint8Array, idx: number): boolean {
  if (walkGrid[idx] !== 1) return false;
  const b = biomes[idx];
  return b !== AUDIT_BIOME.CLIFF && b !== AUDIT_BIOME.WATER && b !== AUDIT_BIOME.SEEP;
}

function findNearestWalkableAuditTile(
  tx: number,
  tz: number,
  size: number,
  biomes: Uint8Array,
  walkGrid: Uint8Array,
  blockedProps: Uint8Array | null
): number {
  const cx = clampInt(Math.round(tx), 0, size - 1);
  const cz = clampInt(Math.round(tz), 0, size - 1);
  const cIdx = cz * size + cx;
  if (isWalkableAuditTile(biomes, walkGrid, cIdx) && (!blockedProps || !blockedProps[cIdx])) return cIdx;
  let best = -1;
  let bestR2 = Infinity;
  for (let dz = -6; dz <= 6; dz++) {
    const nz = cz + dz;
    if (nz < 0 || nz >= size) continue;
    for (let dx = -6; dx <= 6; dx++) {
      const nx = cx + dx;
      if (nx < 0 || nx >= size) continue;
      const idx = nz * size + nx;
      if (!isWalkableAuditTile(biomes, walkGrid, idx) || (blockedProps && blockedProps[idx])) continue;
      const r2 = dx * dx + dz * dz;
      if (r2 < bestR2 || (r2 === bestR2 && idx < best)) {
        bestR2 = r2;
        best = idx;
      }
    }
  }
  return best;
}

/**
 * The terrain step mask with every move into a blocked tile removed, and every diagonal that cuts past
 * one: the same moves `Pathfinder` allows around blocking props.
 */
function withBlockedTiles(stepMask: Uint8Array, size: number, blocked: Uint8Array): Uint8Array {
  const out = new Uint8Array(stepMask);
  const N = size * size;
  for (let b = 0; b < N; b++) {
    if (!blocked[b]) continue;
    const bx = b % size;
    const bz = (b - bx) / size;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const nx = bx + dx;
        const nz = bz + dz;
        if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
        // From n = b - (dx, dz)... the move from n toward b is (-dx, -dz).
        const n = nz * size + nx;
        const mx = -dx;
        const mz = -dz;
        let bits = out[n];
        // Axis move straight into b.
        if (mz === 0) bits &= ~(mx > 0 ? 1 : 2);
        else if (mx === 0) bits &= ~(mz > 0 ? 4 : 8);
        else bits &= ~(mx > 0 ? (mz > 0 ? 16 : 64) : mz > 0 ? 32 : 128);
        // Diagonals that cut past b: b is an axis neighbour of n.
        if (mz === 0) bits &= mx > 0 ? ~(16 | 64) : ~(32 | 128);
        else if (mx === 0) bits &= mz > 0 ? ~(16 | 32) : ~(64 | 128);
        out[n] = bits;
      }
    }
  }
  return out;
}

/** Octile walk costs (5 / 7 per step) from the walkable tile nearest a spawn, over `stepMask`. */
function computeSpawnWalkCosts(
  mapData: MapDataFields,
  startTx: number,
  startTz: number,
  stepMask: Uint8Array,
  blockedProps: Uint8Array | null
): { startIdx: number; costs: Int32Array } {
  const size = mapData.size;
  const costs = new Int32Array(size * size);
  const startIdx = findNearestWalkableAuditTile(startTx, startTz, size, mapData.biomes, mapData.walkGrid, blockedProps);
  octileCostField(size, stepMask, startIdx, costs, null);
  return { startIdx, costs };
}

function measureAnchorWalkDist(costs: Int32Array, size: number, tx: number, tz: number): number {
  const cx = clampInt(Math.round(tx), 0, size - 1);
  const cz = clampInt(Math.round(tz), 0, size - 1);
  const cVal = costs[cz * size + cx];
  if (cVal < WALK_INF) return Math.round((cVal / 5) * 100) / 100;

  for (const radius of [2, 4]) {
    let best = WALK_INF;
    const r2 = radius * radius;
    for (let dz = -radius; dz <= radius; dz++) {
      const nz = cz + dz;
      if (nz < 0 || nz >= size) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dz * dz > r2) continue;
        const nx = cx + dx;
        if (nx < 0 || nx >= size) continue;
        const val = costs[nz * size + nx];
        if (val < best) best = val;
      }
    }
    if (best < WALK_INF) return Math.round((best / 5) * 100) / 100;
  }
  return Infinity;
}

/**
 * Walk distance in tiles from each spawn to each point, `out[point][spawn]`, on the prop-aware walk
 * costs the audit's anchor and cover field fairness rows use (#64, #112). The map generator keeps its
 * cover fields fair on this same measure.
 */
export function measureSpawnWalkToPoints(
  mapData: MapDataFields,
  points: ReadonlyArray<{ tx: number; tz: number }>
): number[][] {
  const size = mapData.size;
  const spawns = mapData.spawns || [];
  if (points.length === 0 || spawns.length === 0) return points.map(() => []);
  const tileSize = mapData.tileSize || 2;
  const blocked = new Uint8Array(size * size);
  for (const p of mapData.props || []) {
    if (!isBlockingAuditPropType(p.type)) continue;
    const tx = clampInt(Math.floor(p.x / tileSize), 0, size - 1);
    const tz = clampInt(Math.floor(p.z / tileSize), 0, size - 1);
    for (const fIdx of blockingFootprintTiles(p.type, tx, tz, size)) blocked[fIdx] = 1;
  }
  const steps = withBlockedTiles(
    buildTerrainStepMask(size, mapData.biomes, mapData.heights, mapData.walkGrid),
    size,
    blocked
  );
  const fields = spawns.map((s) => computeSpawnWalkCosts(mapData, s.tx, s.tz, steps, blocked));
  return points.map((pt) => fields.map((f) => measureAnchorWalkDist(f.costs, size, pt.tx, pt.tz)));
}

function buildAnchorFairnessReport(
  mapData: MapDataFields,
  spawnFields: ReadonlyArray<{ startIdx: number; costs: Int32Array }>
): AnchorFairnessReport {
  const size = mapData.size;
  const spawnCount = spawnFields.length;
  const kinds: RuleAnchorKind[] = [
    'techLandmark',
    'garrison',
    'salvageRelay',
    'cache',
    'vault',
    'relic',
    'stealthPark',
    'waystation',
    'choke',
    'cryoLeak',
  ];

  const rawAnchors: Array<{ kind: RuleAnchorKind; id: string; subType?: string; tx: number; tz: number }> = [];
  for (let i = 0; i < (mapData.techLandmarks || []).length; i++) {
    const a = mapData.techLandmarks![i];
    rawAnchors.push({
      kind: 'techLandmark',
      id: a.id || `techLandmark_${i}`,
      subType: a.type || a.kind,
      tx: a.tx,
      tz: a.tz,
    });
  }
  for (let i = 0; i < (mapData.garrisons || []).length; i++) {
    const a = mapData.garrisons![i];
    rawAnchors.push({ kind: 'garrison', id: a.id || `garrison_${i}`, subType: a.type, tx: a.tx, tz: a.tz });
  }
  for (let i = 0; i < (mapData.salvageNodes || []).length; i++) {
    const a = mapData.salvageNodes[i];
    rawAnchors.push({ kind: 'salvageRelay', id: `relay_${i}`, tx: a.tx, tz: a.tz });
  }
  for (let i = 0; i < (mapData.cacheSpawns || []).length; i++) {
    const a = mapData.cacheSpawns![i];
    rawAnchors.push({ kind: 'cache', id: a.id || `cache_${i}`, tx: a.tx, tz: a.tz });
  }
  for (let i = 0; i < (mapData.vaultSpawns || []).length; i++) {
    const a = mapData.vaultSpawns![i];
    rawAnchors.push({ kind: 'vault', id: a.id || `vault_${i}`, tx: a.tx, tz: a.tz });
  }
  for (let i = 0; i < (mapData.relicSpawns || []).length; i++) {
    const a = mapData.relicSpawns![i];
    rawAnchors.push({ kind: 'relic', id: a.id || `relic_${i}`, tx: a.tx, tz: a.tz });
  }
  for (let i = 0; i < (mapData.stealthParks || []).length; i++) {
    const a = mapData.stealthParks![i];
    rawAnchors.push({ kind: 'stealthPark', id: a.id || `stealth_park_${i}`, tx: a.tx, tz: a.tz });
  }
  for (let i = 0; i < (mapData.waystations || []).length; i++) {
    const a = mapData.waystations![i];
    rawAnchors.push({ kind: 'waystation', id: a.id || `waystation_${i}`, tx: a.tx, tz: a.tz });
  }
  for (let i = 0; i < (mapData.collapsibleChokes || []).length; i++) {
    const a = mapData.collapsibleChokes![i];
    rawAnchors.push({ kind: 'choke', id: a.id || `choke_${i}`, subType: a.type, tx: a.tx, tz: a.tz });
  }
  for (let i = 0; i < (mapData.cryoLeaks || []).length; i++) {
    const a = mapData.cryoLeaks![i];
    rawAnchors.push({
      kind: 'cryoLeak',
      id: a.id || `cryo_leak_${i}`,
      subType: 'cryo_pump_station',
      tx: a.pumpTx ?? a.tx,
      tz: a.pumpTz ?? a.tz,
    });
  }

  let unreachableAnchorsCount = 0;
  const anchors: AnchorFairnessEntry[] = rawAnchors.map((raw) => {
    const spawnDistances = spawnFields.map((sf) => measureAnchorWalkDist(sf.costs, size, raw.tx, raw.tz));
    let nearestIdx = 0;
    let d0 = Infinity;
    let d1 = Infinity;
    let dMax = 0;
    let sum = 0;
    let finiteCount = 0;

    for (let si = 0; si < spawnDistances.length; si++) {
      const d = spawnDistances[si];
      if (!Number.isFinite(d)) {
        unreachableAnchorsCount++;
        continue;
      }
      finiteCount++;
      sum += d;
      if (d > dMax) dMax = d;
      if (d < d0) {
        d1 = d0;
        d0 = d;
        nearestIdx = si;
      } else if (d < d1) {
        d1 = d;
      }
    }

    const contestedDiffRatio =
      spawnDistances.length < 2
        ? 0
        : Number.isFinite(d0) && Number.isFinite(d1)
          ? Math.round(((d1 - d0) / Math.max(1, (d0 + d1) * 0.5)) * 10000) / 10000
          : 1;
    const mean = finiteCount > 0 ? sum / finiteCount : 0;
    const allSpawnsSpreadRatio =
      spawnDistances.length < 2
        ? 0
        : finiteCount === spawnDistances.length && mean > 0
          ? Math.round(((dMax - d0) / Math.max(1, mean)) * 10000) / 10000
          : 1;

    return {
      kind: raw.kind,
      id: raw.id,
      ...(raw.subType ? { subType: raw.subType } : {}),
      tx: raw.tx,
      tz: raw.tz,
      spawnDistances,
      nearestSpawnIndex: nearestIdx,
      nearestSpawnDistance: d0,
      secondNearestSpawnDistance: d1,
      contestedDiffRatio,
      allSpawnsSpreadRatio,
    };
  });

  const byKind = {} as Record<RuleAnchorKind, AnchorKindFairnessSummary>;
  let maxMirroredSpreadRatio = 0;
  let maxContestedDiffRatio = 0;

  for (const kind of kinds) {
    const entries = anchors.filter((a) => a.kind === kind);
    const nearestByPlayer: number[] = new Array(spawnCount).fill(Infinity);
    let maxContested = 0;
    let sumContested = 0;

    for (let ei = 0; ei < entries.length; ei++) {
      const e = entries[ei];
      if (e.contestedDiffRatio > maxContested) maxContested = e.contestedDiffRatio;
      sumContested += e.contestedDiffRatio;
      for (let si = 0; si < spawnCount; si++) {
        const d = e.spawnDistances[si];
        if (d < nearestByPlayer[si]) nearestByPlayer[si] = d;
      }
    }

    let mirroredSpreadRatio = 0;
    if (entries.length > 0 && spawnCount >= 2) {
      const allFinite = nearestByPlayer.every((d) => Number.isFinite(d));
      if (!allFinite) {
        mirroredSpreadRatio = 1;
      } else {
        let minP = Infinity;
        let maxP = 0;
        let sumP = 0;
        for (let si = 0; si < spawnCount; si++) {
          const d = nearestByPlayer[si];
          if (d < minP) minP = d;
          if (d > maxP) maxP = d;
          sumP += d;
        }
        const meanP = sumP / spawnCount;
        mirroredSpreadRatio = Math.round(((maxP - minP) / Math.max(1, meanP)) * 10000) / 10000;
      }
    }

    const avgContestedDiffRatio = entries.length > 0 ? Math.round((sumContested / entries.length) * 10000) / 10000 : 0;
    if (mirroredSpreadRatio > maxMirroredSpreadRatio) maxMirroredSpreadRatio = mirroredSpreadRatio;
    if (maxContested > maxContestedDiffRatio) maxContestedDiffRatio = maxContested;

    byKind[kind] = {
      count: entries.length,
      nearestSpawnDistancesByPlayer: nearestByPlayer,
      mirroredSpreadRatio,
      maxContestedDiffRatio: maxContested,
      avgContestedDiffRatio,
    };
  }

  const techLandmarks = anchors.filter((a) => a.kind === 'techLandmark');
  const maxTechLandmarkContestedDiffRatio = byKind.techLandmark.maxContestedDiffRatio;
  const avgTechLandmarkContestedDiffRatio = byKind.techLandmark.avgContestedDiffRatio;

  const computeMirroredSpread = (entries: ReadonlyArray<AnchorFairnessEntry>): number => {
    if (entries.length === 0 || spawnCount < 2) return 0;
    const nearestByPlayer: number[] = new Array(spawnCount).fill(Infinity);
    for (let ei = 0; ei < entries.length; ei++) {
      for (let si = 0; si < spawnCount; si++) {
        const d = entries[ei].spawnDistances[si];
        if (d < nearestByPlayer[si]) nearestByPlayer[si] = d;
      }
    }
    if (!nearestByPlayer.every((d) => Number.isFinite(d))) return 1;
    let minP = Infinity;
    let maxP = 0;
    let sumP = 0;
    for (let si = 0; si < spawnCount; si++) {
      const d = nearestByPlayer[si];
      if (d < minP) minP = d;
      if (d > maxP) maxP = d;
      sumP += d;
    }
    const meanP = sumP / spawnCount;
    return Math.round(((maxP - minP) / Math.max(1, meanP)) * 10000) / 10000;
  };

  const substations = techLandmarks.filter((a) => a.subType === 'substation');
  const watchPosts = techLandmarks.filter((a) => a.subType === 'watch_post');
  const uniqueLandmarks = techLandmarks.filter((a) => a.subType !== 'substation' && a.subType !== 'watch_post');
  const fortifiedRuins = anchors.filter((a) => a.kind === 'garrison' && a.subType === 'fortified_ruin');
  const relays = anchors.filter((a) => a.kind === 'salvageRelay');
  const cryoPumps = anchors.filter((a) => a.kind === 'cryoLeak');

  const substationCount = substations.length;
  const watchPostCount = watchPosts.length;
  const fortifiedRuinCount = fortifiedRuins.length;
  const cryoPumpCount = cryoPumps.length;
  // The anchors Phase 2b adds: substations, watch posts and fortified ruins. Cryo pumps are not
  // counted: each one belongs to a cryo leak hazard that maps had before (#56-#58), and the pump is
  // where that leak is sealed, not a new place to fight over.
  const newRuleAnchorsCount = substationCount + watchPostCount + fortifiedRuinCount;
  const newRuleAnchorsCap = 2 * spawnCount + 4;

  const substationMirroredSpreadRatio = computeMirroredSpread(substations);
  const watchPostMirroredSpreadRatio = computeMirroredSpread(watchPosts);
  const maxNewMirroredSpreadRatio = Math.max(substationMirroredSpreadRatio, watchPostMirroredSpreadRatio);

  const maxOf = (entries: ReadonlyArray<AnchorFairnessEntry>): number => {
    let m = 0;
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].contestedDiffRatio > m) m = entries[i].contestedDiffRatio;
    }
    return m;
  };
  const maxUniqueLandmarkContestedDiffRatio = maxOf(uniqueLandmarks);
  const maxFortifiedRuinContestedDiffRatio = maxOf(fortifiedRuins);
  const maxRelayContestedDiffRatio = maxOf(relays);
  const maxContestedSetDiffRatio = Math.max(
    maxUniqueLandmarkContestedDiffRatio,
    maxFortifiedRuinContestedDiffRatio,
    maxRelayContestedDiffRatio
  );
  const contestedSetMinPairGap =
    Math.round(smallestPairGap([...uniqueLandmarks, ...fortifiedRuins, ...relays]) * 100) / 100;
  const contestedAnchorFloor = mapData.contestedAnchorFloor ?? 0;

  const spawns = mapData.spawns || [];
  let minAnchorSpawnDistance = anchors.length > 0 ? Infinity : 0;
  let anchorsWithin18TilesCount = 0;
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    let minEuclid = Infinity;
    for (let si = 0; si < spawns.length; si++) {
      const d = Math.hypot(a.tx - spawns[si].tx, a.tz - spawns[si].tz);
      if (d < minEuclid) minEuclid = d;
    }
    const effDist = Math.min(a.nearestSpawnDistance, minEuclid);
    if (effDist < minAnchorSpawnDistance) minAnchorSpawnDistance = Math.round(effDist * 100) / 100;
    if (effDist < 18) anchorsWithin18TilesCount++;
  }

  return {
    totalRuleAnchors: anchors.length,
    unreachableAnchorsCount,
    newRuleAnchorsCount,
    newRuleAnchorsCap,
    substationCount,
    watchPostCount,
    fortifiedRuinCount,
    cryoPumpCount,
    substationMirroredSpreadRatio,
    watchPostMirroredSpreadRatio,
    maxNewMirroredSpreadRatio,
    maxUniqueLandmarkContestedDiffRatio,
    maxFortifiedRuinContestedDiffRatio,
    maxRelayContestedDiffRatio,
    maxContestedSetDiffRatio,
    contestedSetMinPairGap,
    contestedAnchorFloor,
    minAnchorSpawnDistance,
    anchorsWithin18TilesCount,
    maxTechLandmarkContestedDiffRatio,
    avgTechLandmarkContestedDiffRatio,
    maxMirroredSpreadRatio,
    maxContestedDiffRatio,
    byKind,
    techLandmarks,
    anchors,
  };
}

/**
 * Audit wayfinding sign truth on the list the atlas paints (`buildWayfindingSignList`, one entry per
 * prop face), unless a list is passed in:
 * - 0 destination signs naming an unreachable or missing place
 * - All destination sign distances match worldGraph path length within 1 tile
 * - 100% of hazards have a perimeter warning sign
 */
export function auditSignTruth(
  mapData: MapDataFields,
  customSigns?: ReadonlyArray<WayfindingSignSpec>
): SignTruthReport {
  const graph = mapData.worldGraph;
  const signs: ReadonlyArray<WayfindingSignSpec> = customSigns ?? buildWayfindingSignList(mapData);

  const placeById = new Map<number, Place>();
  const placeByName = new Map<string, Place>();
  if (graph && Array.isArray(graph.places)) {
    for (let i = 0; i < graph.places.length; i++) {
      const p = graph.places[i];
      if (!p) continue;
      placeById.set(p.id, p);
      if (typeof p.name === 'string' && p.name.trim()) {
        placeByName.set(p.name.trim().toLowerCase(), p);
      }
    }
  }

  const queryCtx = graph ? createRoadGraphQueryCtx(graph) : null;
  const violations: string[] = [];
  let destinationSignsCount = 0;
  let unreachableOrMissingDestinationCount = 0;
  let distanceMismatchCount = 0;
  let maxDistanceErrorTiles = 0;
  let closedRoadSignsCount = 0;
  let closedRoadViolationCount = 0;
  const linkById = new Map<number, Link>();
  for (const l of graph?.links || []) {
    if (l) linkById.set(l.id, l);
  }

  for (let i = 0; i < signs.length; i++) {
    const sign = signs[i];
    if (!sign) continue;
    if (sign.kind === 'closed_road') {
      // "ROAD CLOSED" is true only beside a link that is severed now.
      closedRoadSignsCount++;
      const link = sign.closedLinkId !== undefined ? linkById.get(sign.closedLinkId) : undefined;
      if (!link) {
        closedRoadViolationCount++;
        violations.push(`sign ${sign.id}: closed-road board names missing link ${String(sign.closedLinkId)}`);
      } else if (link.state !== 'severed') {
        closedRoadViolationCount++;
        violations.push(`sign ${sign.id}: closed-road board on link ${link.id}, which is ${link.state}`);
      } else if (distanceToPath(sign.tx, sign.tz, link.path) > CLOSED_ROAD_END_RADIUS) {
        closedRoadViolationCount++;
        violations.push(`sign ${sign.id}: closed-road board stands away from severed link ${link.id}`);
      }
      continue;
    }
    if (sign.kind !== 'destination' && (!sign.destinations || sign.destinations.length === 0)) continue;

    destinationSignsCount++;
    const dests = sign.destinations || [];
    const signAnchor = queryCtx ? resolveSignRoadAnchor(queryCtx, sign.tx, sign.tz) : null;
    for (let di = 0; di < dests.length; di++) {
      const d = dests[di];
      const nameKey = typeof d.placeName === 'string' ? d.placeName.trim().toLowerCase() : '';
      const placeByNameMatch = nameKey ? placeByName.get(nameKey) : undefined;
      const placeByIdMatch = d.placeId !== undefined ? placeById.get(d.placeId) : undefined;
      const target =
        placeByNameMatch && (d.placeId === undefined || placeByNameMatch.id === d.placeId)
          ? placeByNameMatch
          : !nameKey
            ? placeByIdMatch
            : undefined;

      if (!target || !signAnchor) {
        unreachableOrMissingDestinationCount++;
        violations.push(`sign ${sign.id}: missing place "${d.placeName}"`);
        continue;
      }

      const expectedDist = getAnchoredSignToPlaceDistance(signAnchor, target.id);
      if (!Number.isFinite(expectedDist)) {
        unreachableOrMissingDestinationCount++;
        violations.push(`sign ${sign.id}: unreachable place "${d.placeName}" (id=${target.id})`);
        continue;
      }

      const err = Math.abs(d.distanceTiles - expectedDist);
      if (err > maxDistanceErrorTiles) maxDistanceErrorTiles = Math.round(err * 1000) / 1000;
      if (err > 1.0) {
        distanceMismatchCount++;
        violations.push(
          `sign ${sign.id}: distance mismatch to "${d.placeName}" (signed=${d.distanceTiles}, graph=${expectedDist.toFixed(2)})`
        );
      }
    }
  }

  const hazards = collectMapHazards(mapData);
  const hazardSigns = signs.filter((s) => s.kind === 'hazard');
  let hazardsWithWarningSignCount = 0;
  for (let hi = 0; hi < hazards.length; hi++) {
    const hz = hazards[hi];
    // A hazard is signed by a board that names it, or (for a board with no hazard id) one of the
    // same kind beside it. A board for another hazard does not count.
    const matched = hazardSigns.some((hs) =>
      hs.hazardId !== undefined
        ? String(hs.hazardId) === hz.id && hs.hazardKind === hz.kind
        : hs.hazardKind === hz.kind && Math.hypot(hs.tx - hz.tx, hs.tz - hz.tz) <= 8.5
    );
    if (matched) {
      hazardsWithWarningSignCount++;
    } else {
      violations.push(`hazard ${hz.kind}:${hz.id} at (${hz.tx},${hz.tz}) missing perimeter warning sign`);
    }
  }

  const hazardsTotal = hazards.length;
  const hazardsMissingWarningSignCount = hazardsTotal - hazardsWithWarningSignCount;
  const hazardWarningCoverageRatio =
    hazardsTotal > 0 ? Math.round((hazardsWithWarningSignCount / hazardsTotal) * 10000) / 10000 : 1;

  const passed =
    unreachableOrMissingDestinationCount === 0 &&
    distanceMismatchCount === 0 &&
    closedRoadViolationCount === 0 &&
    hazardsMissingWarningSignCount === 0;

  return {
    totalSigns: signs.length,
    destinationSignsCount,
    unreachableOrMissingDestinationCount,
    distanceMismatchCount,
    maxDistanceErrorTiles,
    hazardsTotal,
    hazardsWithWarningSignCount,
    hazardsMissingWarningSignCount,
    hazardWarningCoverageRatio,
    closedRoadSignsCount,
    closedRoadViolationCount,
    violations,
    passed,
  };
}

/**
 * Compute a pure, deterministic audit report for any generated skirmish map.
 */
export function auditMap(mapData: MapDataFields): MapAuditReport {
  const size = mapData.size;
  const tileSize = mapData.tileSize || 2;
  const spawns = mapData.spawns || [];
  const districts = mapData.urbanDistricts || [];
  const bridges = mapData.bridges || [];
  const tunnels = mapData.tunnels || [];
  const edgePortals = mapData.edgePortals || [];
  const vignettes = mapData.vignettes || [];
  const props = mapData.props || [];
  const biomes = mapData.biomes;

  // 1. Walkable connectivity
  const { connectedSpawns, connectedDistricts } = computeWalkableConnectivity(mapData);

  // 2. Road network & orphan asphalt fragments
  const fullRoad = labelAsphaltComponents(biomes, size, null);
  const { basesJoined, districtsJoined } = computeRoadJoins(mapData);
  const roadJoinedBases = basesJoined.filter(Boolean).length;
  const roadJoinedDistricts = districtsJoined.filter(Boolean).length;

  const orphanAsphaltFragments = Math.max(0, fullRoad.compSizes.length - 1);

  // 3. Bridge metrics
  let bridgesShorterThan8Tiles = 0;
  const bridgeMask = new Uint8Array(size * size);
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    const span =
      br.ax !== undefined && br.az !== undefined && br.bx !== undefined && br.bz !== undefined
        ? Math.hypot(br.bx - br.ax, br.bz - br.az)
        : br.length;
    if (br.length < 8 || span < 8) {
      bridgesShorterThan8Tiles++;
    }
    if (Array.isArray(br.tiles)) {
      for (let j = 0; j < br.tiles.length; j++) {
        const t = br.tiles[j];
        if (t.tx >= 0 && t.tx < size && t.tz >= 0 && t.tz < size) {
          bridgeMask[t.tz * size + t.tx] = 1;
        }
      }
    }
  }

  let bridgeSidesReachingNoPlace = 0;
  let bridgeSidesReachingNoPlaceViaCrossings = 0;
  if (bridges.length > 0) {
    const nonBridgeRoad = labelAsphaltComponents(biomes, size, bridgeMask);
    const numComps = nonBridgeRoad.compSizes.length;
    // Phase 0 rule: components that reach a base or district directly.
    const compReachesPlace = new Uint8Array(numComps);
    for (let i = 0; i < spawns.length; i++) {
      for (const cid of componentsReachingBase(nonBridgeRoad.compId, size, spawns[i].tx, spawns[i].tz)) {
        compReachesPlace[cid] = 1;
      }
    }
    for (let i = 0; i < districts.length; i++) {
      for (const cid of componentsReachingDistrict(nonBridgeRoad.compId, size, districts[i])) {
        compReachesPlace[cid] = 1;
      }
    }
    // Phase 1 rule: the same places, plus edge portals and worldGraph portal and scene places.
    const compReachesAnyPlace = compReachesPlace.slice();
    for (let i = 0; i < edgePortals.length; i++) {
      const ep = edgePortals[i];
      for (const cid of componentNearPoint(nonBridgeRoad.compId, size, ep.tx, ep.tz, 8)) {
        compReachesAnyPlace[cid] = 1;
      }
    }
    const wgPlaces = mapData.worldGraph?.places || [];
    for (let i = 0; i < wgPlaces.length; i++) {
      const pl = wgPlaces[i];
      if (pl.kind !== 'portal' && pl.kind !== 'scene') continue;
      for (const cid of componentNearPoint(nonBridgeRoad.compId, size, pl.tx, pl.tz, 8)) {
        compReachesAnyPlace[cid] = 1;
      }
    }

    // Road-component adjacency across bridges, so a multi-span causeway passes reachability on.
    const brEnds: Array<{ aComps: number[]; bComps: number[] }> = new Array(bridges.length);
    const compAdj: Array<Array<{ toComp: number; bridgeIdx: number }>> = Array.from({ length: numComps }, () => []);
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      const ax = br.ax ?? br.tx;
      const az = br.az ?? br.tz;
      const bx = br.bx ?? br.tx;
      const bz = br.bz ?? br.tz;
      const aComps = componentNearPoint(nonBridgeRoad.compId, size, ax, az, CROSSING_END_REACH);
      const bComps = componentNearPoint(nonBridgeRoad.compId, size, bx, bz, CROSSING_END_REACH);
      brEnds[i] = { aComps, bComps };
      if (!aComps.some((cid) => compReachesPlace[cid] === 1)) {
        bridgeSidesReachingNoPlace++;
      }
      if (!bComps.some((cid) => compReachesPlace[cid] === 1)) {
        bridgeSidesReachingNoPlace++;
      }
      for (let ai = 0; ai < aComps.length; ai++) {
        for (let bi = 0; bi < bComps.length; bi++) {
          const ca = aComps[ai];
          const cb = bComps[bi];
          if (ca !== cb) {
            compAdj[ca].push({ toComp: cb, bridgeIdx: i });
            compAdj[cb].push({ toComp: ca, bridgeIdx: i });
          }
        }
      }
    }

    const canReachPlaceWithoutBridge = (startComps: number[], blockedBridgeIdx: number): boolean => {
      if (startComps.length === 0) return false;
      const seen = new Uint8Array(numComps);
      const q: number[] = [];
      for (let i = 0; i < startComps.length; i++) {
        const c = startComps[i];
        if (compReachesAnyPlace[c] === 1) return true;
        if (!seen[c]) {
          seen[c] = 1;
          q.push(c);
        }
      }
      let qh = 0;
      while (qh < q.length) {
        const u = q[qh++];
        const edges = compAdj[u];
        for (let k = 0; k < edges.length; k++) {
          const e = edges[k];
          if (e.bridgeIdx === blockedBridgeIdx || seen[e.toComp]) continue;
          if (compReachesAnyPlace[e.toComp] === 1) return true;
          seen[e.toComp] = 1;
          q.push(e.toComp);
        }
      }
      return false;
    };

    for (let i = 0; i < bridges.length; i++) {
      const { aComps, bComps } = brEnds[i];
      if (!canReachPlaceWithoutBridge(aComps, i)) {
        bridgeSidesReachingNoPlaceViaCrossings++;
      }
      if (!canReachPlaceWithoutBridge(bComps, i)) {
        bridgeSidesReachingNoPlaceViaCrossings++;
      }
    }
  }

  // 4. Props, bridge-shaped props, scenes, outskirts & frontier outpost clustering
  const bridgePropsByType = {
    highwayCloverleaf: 0,
    ruinedOverpass: 0,
    pipeBridge: 0,
  };
  let standaloneBridgePropsCount = 0;
  let bridgePropsNotOnLink = 0;
  let bridgePropsNearWaterCount = 0;
  let powerPylonsNotOnLink = 0;

  const LINK_DRESSED_STAGES = new Set([
    'network_utility',
    'network_bridges',
    'network_dressing',
    'district_skirt',
    'highway_dressing',
  ]);
  let outskirtsStructuresTotal = 0;
  let outskirtsStructuresInScene = 0;
  let outskirtsStructuresOnLink = 0;
  let outskirtsStructuresOutsideScene = 0;
  let frontierOutpostPropsTotal = 0;
  let frontierOutpostPropsOutsideDistricts = 0;
  let standaloneFrontierOutpostPropsCount = 0;

  const sceneSites = mapData.sceneSites || [];
  const scenePropIds = new Set<number>();
  for (let i = 0; i < sceneSites.length; i++) {
    const pIds = sceneSites[i].propIds;
    if (Array.isArray(pIds)) {
      for (let j = 0; j < pIds.length; j++) scenePropIds.add(pIds[j]);
    }
  }

  interface IndexedProp {
    id: number | undefined;
    stage: string | undefined;
    type: string;
    tx: number;
    tz: number;
    x: number;
    z: number;
    inDistrict: boolean;
  }

  const indexedProps: IndexedProp[] = new Array(props.length);
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    const tx = clampInt(Math.floor(p.x / tileSize), 0, size - 1);
    const tz = clampInt(Math.floor(p.z / tileSize), 0, size - 1);
    let inDistrict = false;
    for (let di = 0; di < districts.length; di++) {
      const d = districts[di];
      const r = d.radius + 2;
      if ((tx - d.cx) * (tx - d.cx) + (tz - d.cz) * (tz - d.cz) <= r * r) {
        inDistrict = true;
        break;
      }
    }
    indexedProps[i] = { id: p.id, stage: p.stage, type: p.type, tx, tz, x: p.x, z: p.z, inDistrict };
  }

  // Membership only: a prop belongs to a scene when a site lists it.
  const isInsideAnyScene = (ip: IndexedProp): boolean => ip.id !== undefined && scenePropIds.has(ip.id);

  // Every junction (no placement spacing), so a cloverleaf placed at any junction is on a valid site.
  const cachedJunctions = mapData.worldGraph ? findHighwayJunctions(mapData.worldGraph, { minSpacing: 0 }) : [];
  const cachedPipeCrossings = mapData.worldGraph ? findPipelineCrossings(mapData.worldGraph, biomes, size) : [];
  const cachedSiteData = { junctions: cachedJunctions, pipeCrossings: cachedPipeCrossings };
  const powerLinks = (mapData.worldGraph?.links || []).filter((l) => l.cls === 'power');
  const maxDistWorld = 6.0 * tileSize;
  const maxDistWorldSq = maxDistWorld * maxDistWorld;
  const nearVigDistSq = 6.5 * tileSize * (6.5 * tileSize);

  const N = size * size;
  const sceneBlockedProps = new Uint8Array(N);
  const allBlockedProps = new Uint8Array(N);
  const linkLaneMask = buildLinkLaneClearanceMask(mapData as Parameters<typeof buildLinkLaneClearanceMask>[0]);
  let linkLaneBlockingViolationsCount = 0;

  for (let i = 0; i < indexedProps.length; i++) {
    const ip = indexedProps[i];
    if (isBlockingAuditPropType(ip.type)) {
      const idx = ip.tz * size + ip.tx;
      // A wide blocker blocks its whole footprint, as in the simulation (#66, #75).
      for (const fIdx of blockingFootprintTiles(ip.type, ip.tx, ip.tz, size)) {
        allBlockedProps[fIdx] = 1;
        if (ip.stage?.startsWith('scene_')) sceneBlockedProps[fIdx] = 1;
      }
      if (linkLaneMask[idx]) {
        linkLaneBlockingViolationsCount++;
      }
    }

    if (BRIDGE_SHAPED_PROPS.has(ip.type as 'highwayCloverleaf' | 'ruinedOverpass' | 'pipeBridge')) {
      const bType = ip.type as 'highwayCloverleaf' | 'ruinedOverpass' | 'pipeBridge';
      bridgePropsByType[bType]++;
      if (!isBridgePropOnValidGraphSite(mapData.worldGraph, biomes, size, bType, ip.tx, ip.tz, cachedSiteData)) {
        standaloneBridgePropsCount++;
        bridgePropsNotOnLink++;
      }
      if (hasBiomeInRadius(biomes, size, ip.tx, ip.tz, 4, AUDIT_BIOME.WATER, AUDIT_BIOME.SEEP)) {
        bridgePropsNearWaterCount++;
      }
    }

    if (ip.type === 'utilityPowerPylon') {
      let onPowerLink = false;
      for (let li = 0; li < powerLinks.length; li++) {
        if (distanceToPath(ip.tx, ip.tz, powerLinks[li].path) <= 5.5) {
          onPowerLink = true;
          break;
        }
      }
      if (!onPowerLink) powerPylonsNotOnLink++;
    }

    if (FRONTIER_OUTPOST_PROPS.has(ip.type)) {
      frontierOutpostPropsTotal++;
      if (!ip.inDistrict) {
        frontierOutpostPropsOutsideDistricts++;
        // Check if clustered around a pad (>=1 sibling outpost prop + pad prop or concrete tile) OR inside a multi-prop vignette scene
        let siblingOutpostCount = 0;
        let hasPadProp = false;
        let otherBuiltCount = 0;
        for (let j = 0; j < indexedProps.length; j++) {
          if (i === j) continue;
          const other = indexedProps[j];
          const dx = other.x - ip.x;
          if (dx > maxDistWorld || dx < -maxDistWorld) continue;
          const dz = other.z - ip.z;
          if (dz > maxDistWorld || dz < -maxDistWorld) continue;
          if (dx * dx + dz * dz > maxDistWorldSq) continue;
          if (FRONTIER_OUTPOST_PROPS.has(other.type)) siblingOutpostCount++;
          if (OUTPOST_PAD_PROPS.has(other.type)) hasPadProp = true;
          if (!NATURE_AND_AMBIENT_PROPS.has(other.type)) otherBuiltCount++;
        }
        const hasConcretePad = hasBiomeInRadius(biomes, size, ip.tx, ip.tz, 4, AUDIT_BIOME.CONCRETE);
        const nearScene =
          (ip.id !== undefined && scenePropIds.has(ip.id)) ||
          sceneSites.some((s) => (ip.x - s.x) * (ip.x - s.x) + (ip.z - s.z) * (ip.z - s.z) <= nearVigDistSq);
        const nearVignette =
          nearScene ||
          vignettes.some((v) => (ip.x - v.cx) * (ip.x - v.cx) + (ip.z - v.cz) * (ip.z - v.cz) <= nearVigDistSq);
        const isClusteredAroundPad = siblingOutpostCount >= 1 && (hasPadProp || hasConcretePad);
        const isInMultiPropScene = nearVignette && otherBuiltCount >= 1;
        if (!isClusteredAroundPad && !isInMultiPropScene) {
          standaloneFrontierOutpostPropsCount++;
        }
      }
    }

    if (!ip.inDistrict && !NATURE_AND_AMBIENT_PROPS.has(ip.type)) {
      outskirtsStructuresTotal++;
      if (isInsideAnyScene(ip)) {
        outskirtsStructuresInScene++;
      } else if (ip.stage && LINK_DRESSED_STAGES.has(ip.stage)) {
        outskirtsStructuresOnLink++;
      } else {
        outskirtsStructuresOutsideScene++;
      }
    }
  }

  const sceneKindsSet = new Set<string>();
  for (let i = 0; i < sceneSites.length; i++) {
    sceneKindsSet.add(sceneSites[i].kitId);
  }

  // Empty outskirts ratio: walkable outskirts tiles free of props & paved scene pads (#54)
  const outskirtsMask = buildWalkableOutskirtsMask(mapData);
  const outskirtsOccupied = new Uint8Array(size * size);
  for (let i = 0; i < indexedProps.length; i++) {
    const ip = indexedProps[i];
    if (ip.tx < 0 || ip.tx >= size || ip.tz < 0 || ip.tz >= size) continue;
    const idx = ip.tz * size + ip.tx;
    if (outskirtsMask[idx] === 1) outskirtsOccupied[idx] = 1;
  }
  for (let idx = 0; idx < outskirtsMask.length; idx++) {
    if (outskirtsMask[idx] === 1 && biomes[idx] === AUDIT_BIOME.CONCRETE) {
      outskirtsOccupied[idx] = 1;
    }
  }
  let outskirtsTilesTotal = 0;
  let outskirtsTilesEmpty = 0;
  for (let idx = 0; idx < outskirtsMask.length; idx++) {
    if (outskirtsMask[idx] === 1) {
      outskirtsTilesTotal++;
      if (outskirtsOccupied[idx] === 0) outskirtsTilesEmpty++;
    }
  }
  const emptyOutskirtsRatio =
    outskirtsTilesTotal > 0 ? Math.round((outskirtsTilesEmpty / outskirtsTilesTotal) * 10000) / 10000 : 1;
  for (let i = 0; i < vignettes.length; i++) {
    sceneKindsSet.add(vignettes[i].kind);
  }
  const sceneKinds = [...sceneKindsSet].sort();

  // Hazard grounding sites (#80) are neither scenic kits nor objective rules.
  const scenicSites = sceneSites.filter((s) => !s.rule && !s.hazardKind);
  const scenicScenesCount = scenicSites.length;
  const ruleScenesCount = sceneSites.length - scenicScenesCount;
  const scenicKitsCount = new Set(scenicSites.map((s) => s.kitId)).size;
  const objectiveKitsCount = new Set(sceneSites.filter((s) => s.rule).map((s) => s.kitId)).size;
  const sitesByKitId = new Map<string, number>();
  for (const s of scenicSites) sitesByKitId.set(s.kitId, (sitesByKitId.get(s.kitId) ?? 0) + 1);
  // A cover field host (#112) may stand once per spawn, so every player can have a field.
  let capOneKitsOverCap = 0;
  for (const [kitId, n] of sitesByKitId) {
    const kit = getSceneKitById(kitId);
    if (kit?.maxCount === 1 && n > (kit.coverField ? Math.max(1, spawns.length) : 1)) capOneKitsOverCap++;
  }
  const scenesByState: Record<string, number> = {};
  for (const site of sceneSites) scenesByState[site.state] = (scenesByState[site.state] || 0) + 1;
  const objectiveSitesWithoutProps = sceneSites.filter((s) => s.rule && s.propIds.length === 0).length;
  const scenePlaceIds = new Set((mapData.worldGraph?.places || []).filter((p) => p.kind === 'scene').map((p) => p.id));
  let nonTapPowerLinks = 0;
  let nonTapPipelineLinks = 0;
  for (const l of mapData.worldGraph?.links || []) {
    if (scenePlaceIds.has(l.from) || scenePlaceIds.has(l.to)) continue;
    if (l.cls === 'power') nonTapPowerLinks++;
    else if (l.cls === 'pipeline') nonTapPipelineLinks++;
  }
  let networkPipeBridges = 0;
  for (const st of mapData.utilityPlan?.sites || []) if (st.type === 'pipeBridge' && !st.tap) networkPipeBridges++;
  let networkUtilitySitesOnLane = 0;
  for (const st of mapData.utilityPlan?.sites || []) {
    if (st.tap || !isBlockingAuditPropType(st.type)) continue;
    if (st.tx >= 0 && st.tx < size && st.tz >= 0 && st.tz < size && linkLaneMask[st.tz * size + st.tx]) {
      networkUtilitySitesOnLane++;
    }
  }

  const linksById = new Map((mapData.worldGraph?.links || []).map((l) => [l.id, l]));
  const placesById = new Map((mapData.worldGraph?.places || []).map((p) => [p.id, p]));
  const propIdSet = new Set<number>();
  for (const p of props) if (p.id !== undefined) propIdSet.add(p.id);
  let sceneSitePropIdsMissing = 0;
  let sceneSiteRefsDangling = 0;
  for (const site of sceneSites) {
    for (const id of site.propIds) if (!propIdSet.has(id)) sceneSitePropIdsMissing++;
    if (site.placeId !== null && !placesById.has(site.placeId)) sceneSiteRefsDangling++;
    if (site.spurLinkId !== null && !linksById.has(site.spurLinkId)) sceneSiteRefsDangling++;
    if (site.hostLinkId !== null && !linksById.has(site.hostLinkId)) sceneSiteRefsDangling++;
    for (const id of site.utilityLinkIds) if (!linksById.has(id)) sceneSiteRefsDangling++;
  }

  const sceneRadii = districtRadiusLookup(districts);
  const pathHasLength = (path: ReadonlyArray<readonly [number, number]>): boolean => {
    for (let k = 1; k < path.length; k++) {
      if (path[k][0] !== path[0][0] || path[k][1] !== path[0][1]) return true;
    }
    return false;
  };
  let roadServedScenesCount = 0;
  let roadServedScenesMissingSpurCount = 0;
  let spurLinksWithUnpavedPath = 0;
  for (let i = 0; i < sceneSites.length; i++) {
    const site = sceneSites[i];
    if (site.access === 'none') continue;
    roadServedScenesCount++;
    const pl = site.placeId !== null ? placesById.get(site.placeId) : undefined;
    const lnk = site.spurLinkId !== null ? linksById.get(site.spurLinkId) : undefined;
    let validSpur = false;
    // Spurs are arterial, or track for track access: a side road to a highway kit is not a highway.
    const spurCls = site.access === 'track' ? 'track' : 'arterial';
    if (lnk && pl && pl.kind === 'scene' && lnk.cls === spurCls && lnk.path.length >= 2 && pathHasLength(lnk.path)) {
      const pFrom = placesById.get(lnk.from);
      const pTo = placesById.get(lnk.to);
      validSpur = Boolean(
        pFrom &&
        pTo &&
        (lnk.from === site.placeId || lnk.to === site.placeId) &&
        linkEndWithinPlaceReach(pFrom, lnk.path[0], sceneRadii) &&
        linkEndWithinPlaceReach(pTo, lnk.path[lnk.path.length - 1], sceneRadii)
      );
      // Paved share of the path outside the site pad, one sample per tile step along each segment.
      let outside = 0;
      let paved = 0;
      const seen = new Set<number>();
      for (let k = 0; k + 1 < lnk.path.length; k++) {
        const [ax, az] = lnk.path[k];
        const [bx, bz] = lnk.path[k + 1];
        const steps = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(bz - az))));
        for (let t = 0; t <= steps; t++) {
          const tx = Math.round(ax + ((bx - ax) * t) / steps);
          const tz = Math.round(az + ((bz - az) * t) / steps);
          if (tx < 0 || tz < 0 || tx >= size || tz >= size) continue;
          const idx = tz * size + tx;
          if (seen.has(idx)) continue;
          seen.add(idx);
          if ((tx - site.tx) ** 2 + (tz - site.tz) ** 2 <= 2.5 * 2.5) continue;
          outside++;
          if (biomes[idx] === AUDIT_BIOME.ASPHALT || biomes[idx] === AUDIT_BIOME.CONCRETE) paved++;
        }
      }
      // Track spurs are dirt by design; only paved spurs are held to the paving rule.
      if (spurCls !== 'track' && outside > 0 && paved < outside * 0.9) spurLinksWithUnpavedPath++;
    }
    const host = site.hostLinkId !== null ? linksById.get(site.hostLinkId) : undefined;
    const validHost = Boolean(host && host.path.length >= 2 && distanceToPath(site.tx, site.tz, host.path) <= 6);
    if (!validSpur && !validHost) roadServedScenesMissingSpurCount++;
  }

  let scenicPartsInsideKeepout = 0;
  {
    const scenicPropIds = new Set<number>();
    for (const site of scenicSites) for (const id of site.propIds) scenicPropIds.add(id);
    const keep2 = SCENE_BASE_KEEPOUT_RADIUS * SCENE_BASE_KEEPOUT_RADIUS;
    for (const ip of indexedProps) {
      if (ip.id === undefined || !scenicPropIds.has(ip.id)) continue;
      for (const sp of spawns) {
        if ((ip.tx - sp.tx) ** 2 + (ip.tz - sp.tz) ** 2 < keep2) {
          scenicPartsInsideKeepout++;
          break;
        }
      }
    }
  }

  let startViewSpawnsFilled = 0;
  {
    const keep2 = SCENE_BASE_KEEPOUT_RADIUS * SCENE_BASE_KEEPOUT_RADIUS;
    const signTiles: Array<{ tx: number; tz: number }> = [];
    const signPropIds = new Set<number>();
    for (const site of scenicSites) {
      if (site.state === 'abandoned' || site.state === 'overgrown' || site.state === 'ruined') continue;
      if ((getSceneKitById(site.kitId)?.lights.length ?? 0) === 0) continue;
      for (const id of site.propIds) signPropIds.add(id);
    }
    for (const ip of indexedProps) {
      if (ip.id !== undefined && signPropIds.has(ip.id) && SKYLINE_SIGN_PROP_TYPES.has(ip.type)) {
        signTiles.push({ tx: ip.tx, tz: ip.tz });
      }
    }
    for (const sp of spawns) {
      const filled = signTiles.some(
        (t) => (t.tx - sp.tx) ** 2 + (t.tz - sp.tz) ** 2 >= keep2 && isTileInStartViewport(sp.tx, sp.tz, t.tx, t.tz)
      );
      if (filled) startViewSpawnsFilled++;
    }
  }

  let districtProps = 0;
  let districtKerbAccents = 0;
  {
    const accents = new Set(KERB_PASSABLE_ACCENTS);
    for (const p of props) {
      if (!p.stage?.startsWith('district_')) continue;
      districtProps++;
      if (accents.has(p.type)) districtKerbAccents++;
    }
  }
  const districtKerbAccentShare =
    districtProps > 0 ? Math.round((districtKerbAccents / districtProps) * 10000) / 10000 : 0;

  let ruleLandmarksMissing = 0;
  {
    const typeById = new Map<number, string>();
    for (const ip of indexedProps) if (ip.id !== undefined) typeById.set(ip.id, ip.type);
    for (const site of sceneSites) {
      const landmark = site.rule ? getSceneKitById(site.kitId)?.landmark : undefined;
      if (!landmark) continue;
      if (!site.propIds.some((id) => typeById.get(id) === landmark.propType)) ruleLandmarksMissing++;
    }
  }

  let hazardsWithoutSite = 0;
  let hazardFeedersFromBase = 0;
  {
    const reach2 = HAZARD_SITE_REACH * HAZARD_SITE_REACH;
    const hazardLists = [
      mapData.geoVents,
      mapData.cryoLeaks,
      mapData.streetTransformers,
      mapData.stealthParks,
      mapData.collapsibleChokes,
      mapData.seepNodes,
    ];
    for (const list of hazardLists) {
      for (const h of (list || []) as ReadonlyArray<{ tx: number; tz: number; pumpTx?: number; pumpTz?: number }>) {
        const tx = Number(h.pumpTx ?? h.tx);
        const tz = Number(h.pumpTz ?? h.tz);
        if (!Number.isFinite(tx) || !Number.isFinite(tz)) continue;
        if (!sceneSites.some((s) => (s.tx - tx) ** 2 + (s.tz - tz) ** 2 <= reach2)) hazardsWithoutSite++;
      }
    }
    const hazardPlaces = new Set<number>();
    for (const s of sceneSites)
      if (s.hazardKind && s.placeId !== null && s.placeId !== undefined) hazardPlaces.add(s.placeId);
    const basePlaces = new Set((mapData.worldGraph?.places || []).filter((p) => p.kind === 'base').map((p) => p.id));
    for (const l of mapData.worldGraph?.links || []) {
      if (l.cls !== 'power' && l.cls !== 'pipeline') continue;
      if ((hazardPlaces.has(l.from) && basePlaces.has(l.to)) || (hazardPlaces.has(l.to) && basePlaces.has(l.from))) {
        hazardFeedersFromBase++;
      }
    }
  }

  // Spawn-to-spawn path delta after scenes & anchor fairness walkable path distances
  let spawnToSpawnPathDeltaRatio = 0;
  const terrainSteps = buildTerrainStepMask(size, biomes, mapData.heights, mapData.walkGrid);
  const sceneSteps = withBlockedTiles(terrainSteps, size, sceneBlockedProps);
  const allPropSteps = withBlockedTiles(terrainSteps, size, allBlockedProps);
  const baseSpawnFields = spawns.map((s) => computeSpawnWalkCosts(mapData, s.tx, s.tz, terrainSteps, null));
  const sceneSpawnFields = spawns.map((s) => computeSpawnWalkCosts(mapData, s.tx, s.tz, sceneSteps, sceneBlockedProps));
  const allPropSpawnFields = spawns.map((s) =>
    computeSpawnWalkCosts(mapData, s.tx, s.tz, allPropSteps, allBlockedProps)
  );
  if (spawns.length >= 2) {
    for (let i = 0; i < spawns.length - 1; i++) {
      for (let j = i + 1; j < spawns.length; j++) {
        const dstIdx = sceneSpawnFields[j].startIdx >= 0 ? sceneSpawnFields[j].startIdx : baseSpawnFields[j].startIdx;
        if (dstIdx < 0) continue;
        const baseCost = baseSpawnFields[i].costs[dstIdx];
        const sceneCost = sceneSpawnFields[i].costs[dstIdx];
        if (baseCost >= WALK_INF) continue;
        if (sceneCost >= WALK_INF) {
          spawnToSpawnPathDeltaRatio = Infinity;
          break;
        }
        if (baseCost > 0) {
          const delta = Math.max(0, sceneCost / baseCost - 1);
          if (delta > spawnToSpawnPathDeltaRatio) spawnToSpawnPathDeltaRatio = delta;
        }
      }
      if (!Number.isFinite(spawnToSpawnPathDeltaRatio)) break;
    }
    if (Number.isFinite(spawnToSpawnPathDeltaRatio)) {
      spawnToSpawnPathDeltaRatio = Math.round(spawnToSpawnPathDeltaRatio * 100000) / 100000;
    }
  }
  let spawnToSpawnPropPathDeltaRatio = 0;
  for (let i = 0; i < spawns.length - 1 && Number.isFinite(spawnToSpawnPropPathDeltaRatio); i++) {
    for (let j = i + 1; j < spawns.length; j++) {
      const dstIdx = baseSpawnFields[j].startIdx;
      if (dstIdx < 0) continue;
      const baseCost = baseSpawnFields[i].costs[dstIdx];
      if (baseCost >= WALK_INF || baseCost <= 0) continue;
      const propIdx = allPropSpawnFields[j].startIdx >= 0 ? allPropSpawnFields[j].startIdx : dstIdx;
      const propCost = allPropSpawnFields[i].costs[propIdx];
      if (propCost >= WALK_INF) {
        spawnToSpawnPropPathDeltaRatio = Infinity;
        break;
      }
      const delta = Math.max(0, propCost / baseCost - 1);
      if (delta > spawnToSpawnPropPathDeltaRatio) spawnToSpawnPropPathDeltaRatio = delta;
    }
  }
  if (Number.isFinite(spawnToSpawnPropPathDeltaRatio)) {
    spawnToSpawnPropPathDeltaRatio = Math.round(spawnToSpawnPropPathDeltaRatio * 100000) / 100000;
  }
  const anchorFairness = buildAnchorFairnessReport(mapData, allPropSpawnFields);

  const roadEndsNotAtPlace = countRoadEndsNotAtPlace(mapData);
  const asphaltOnWaterNoStructure = countAsphaltOnWaterNoStructure(mapData);
  const settlementCount = spawns.length + districts.length;
  // Scene spurs and pads are dead ends: leave their paving out so a spur filling a gap in the
  // coarse grid cannot hide the settlement loop it hangs off.
  let loopBiomes = biomes;
  if (mapData.scenePavedTiles && mapData.scenePavedTiles.length > 0) {
    loopBiomes = biomes.slice();
    for (const idx of mapData.scenePavedTiles) loopBiomes[idx] = AUDIT_BIOME.DIRT;
  }
  const hasSettlementLoop = detectSettlementLoop(loopBiomes, size);

  const gm = mapData.generationMetrics;
  const generationMetrics: MapGenerationMetrics = gm
    ? { ...gm }
    : {
        routerNodeExpansions: 0,
        placementAttempts: 0,
        propsPlaced: props.length,
      };

  let severedLinksCount = 0;
  let severedLinksWithoutAlternateRoute = 0;
  let powerLinksCount = 0;
  let pipelineLinksCount = 0;
  let utilityLinksMissingPlaceCount = 0;
  if (mapData.worldGraph && Array.isArray(mapData.worldGraph.links)) {
    for (let i = 0; i < mapData.worldGraph.links.length; i++) {
      const link = mapData.worldGraph.links[i];
      if (link.cls === 'power' || link.cls === 'pipeline') {
        if (link.cls === 'power') powerLinksCount++;
        else pipelineLinksCount++;
        if (!getPlaceById(mapData.worldGraph, link.from) || !getPlaceById(mapData.worldGraph, link.to)) {
          utilityLinksMissingPlaceCount++;
        }
      }
      if (link.state !== 'severed') continue;
      severedLinksCount++;
      if (!hasAlternateRoadRoute(mapData.worldGraph, link.id, link.from, link.to)) {
        severedLinksWithoutAlternateRoute++;
      }
    }
  }

  let linkEndsOutsidePlaceReach = 0;
  let linksSharingPath = 0;
  let selfLinks = 0;
  let pipelineCrossingsWithoutBridge = 0;
  let pipeBridgesWithoutPipeOnBothApproaches = 0;
  let powerLinksWithFewerThanTwoPylons = 0;
  let scenePowerLinksWithFewerThanTwoPylons = 0;
  let zeroLengthLinks = 0;
  const sceneUtilityLinkIds = new Set<number>();
  for (const site of sceneSites) for (const id of site.utilityLinkIds) sceneUtilityLinkIds.add(id);
  if (mapData.worldGraph) {
    const wg = mapData.worldGraph;
    const radii = districtRadiusLookup(districts);
    const pathCounts = new Map<string, number>();
    for (let i = 0; i < wg.links.length; i++) {
      const link = wg.links[i];
      if (link.from === link.to) selfLinks++;
      if (link.path.length < 2 || !pathHasLength(link.path)) zeroLengthLinks++;
      const pFrom = getPlaceById(wg, link.from);
      const pTo = getPlaceById(wg, link.to);
      if (
        !pFrom ||
        !pTo ||
        link.path.length === 0 ||
        !linkEndWithinPlaceReach(pFrom, link.path[0], radii) ||
        !linkEndWithinPlaceReach(pTo, link.path[link.path.length - 1], radii)
      ) {
        linkEndsOutsidePlaceReach++;
      }
      const key = linkPathKey(link.path);
      pathCounts.set(key, (pathCounts.get(key) || 0) + 1);
    }
    for (const n of pathCounts.values()) if (n > 1) linksSharingPath += n;

    const pipeBridgeTiles = indexedProps.filter((ip) => ip.type === 'pipeBridge');
    const pipePieces = indexedProps.filter(
      (ip) => ip.type === 'pipelineSegmentRun' || ip.type === 'pipelineJunctionValve'
    );
    const bridgeReach2 = PIPE_BRIDGE_SITE_REACH * PIPE_BRIDGE_SITE_REACH;
    for (let i = 0; i < cachedPipeCrossings.length; i++) {
      const c = cachedPipeCrossings[i];
      if (!pipeBridgeTiles.some((b) => (b.tx - c.tx) ** 2 + (b.tz - c.tz) ** 2 <= bridgeReach2)) {
        pipelineCrossingsWithoutBridge++;
      }
    }
    const pipeLinks = wg.links.filter((l) => l.cls === 'pipeline' && l.path.length >= 2);
    for (let i = 0; i < pipeBridgeTiles.length; i++) {
      const b = pipeBridgeTiles[i];
      let best: (typeof pipeLinks)[number] | null = null;
      let bestD = PIPE_BRIDGE_SITE_REACH;
      for (let li = 0; li < pipeLinks.length; li++) {
        const d = distanceToPath(b.tx, b.tz, pipeLinks[li].path);
        if (d <= bestD) {
          bestD = d;
          best = pipeLinks[li];
        }
      }
      if (!best) {
        pipeBridgesWithoutPipeOnBothApproaches++;
        continue;
      }
      const cum = polylineCumulative(best.path);
      const sb = projectOntoPolyline(best.path, cum, b.tx, b.tz).s;
      let before = false;
      let after = false;
      for (let k = 0; k < pipePieces.length && !(before && after); k++) {
        const pp = pipePieces[k];
        const proj = projectOntoPolyline(best.path, cum, pp.tx, pp.tz);
        if (proj.d > PIPE_APPROACH_OFFSET) continue;
        const ds = proj.s - sb;
        if (ds < 0 && ds >= -PIPE_APPROACH_REACH) before = true;
        if (ds > 0 && ds <= PIPE_APPROACH_REACH) after = true;
      }
      if (!before || !after) pipeBridgesWithoutPipeOnBothApproaches++;
    }
    const pylonTiles = indexedProps.filter((ip) => ip.type === 'utilityPowerPylon');
    for (let li = 0; li < powerLinks.length; li++) {
      let n = 0;
      for (let k = 0; k < pylonTiles.length && n < 2; k++) {
        if (distanceToPath(pylonTiles[k].tx, pylonTiles[k].tz, powerLinks[li].path) <= PYLON_PATH_REACH) n++;
      }
      if (n < 2) {
        powerLinksWithFewerThanTwoPylons++;
        if (sceneUtilityLinkIds.has(powerLinks[li].id)) scenePowerLinksWithFewerThanTwoPylons++;
      }
    }
  }
  let crystalTilesOnAsphalt = 0;
  const crystals = mapData.initialCrystals || [];
  for (let i = 0; i < crystals.length; i++) {
    const c = crystals[i];
    if (biomes[c.tz * size + c.tx] === AUDIT_BIOME.ASPHALT) crystalTilesOnAsphalt++;
  }

  let bridgesNamedByNoCrossing = 0;
  let crossingsNamingForeignBridge = 0;
  let bridgeCrossingsNamingNoBridge = 0;
  {
    const spans = [...(mapData.bridges || []), ...(mapData.viaducts || [])];
    const spanById = new Map(spans.map((sp) => [sp.id, sp]));
    const namedIds = new Set<string>();
    const links = mapData.worldGraph?.links || [];
    for (let li = 0; li < links.length; li++) {
      const crossings = links[li].crossings;
      for (let ci = 0; ci < crossings.length; ci++) {
        const cr = crossings[ci];
        if (cr.kind === 'tunnel') continue;
        if (cr.bridgeId === undefined) {
          if (cr.kind === 'bridge' || cr.kind === 'causeway' || cr.kind === 'viaduct') bridgeCrossingsNamingNoBridge++;
          continue;
        }
        namedIds.add(cr.bridgeId);
        const sp = spanById.get(cr.bridgeId);
        if (!sp || !crossingBelongsToBridge(cr, sp)) crossingsNamingForeignBridge++;
      }
    }
    for (let i = 0; i < spans.length; i++) if (!namedIds.has(spans[i].id)) bridgesNamedByNoCrossing++;
  }

  // Destroyable crossings (bridges, causeways, viaducts) and tunnels that no link crossing names: a
  // destroyed or collapsed one would sever nothing (#59).
  let crossingsNamedByNoLink = 0;
  {
    const named = new Set<string>();
    for (const link of mapData.worldGraph?.links || []) {
      for (const cr of link.crossings) if (cr.bridgeId !== undefined) named.add(cr.bridgeId);
    }
    for (const sp of [...(mapData.bridges || []), ...(mapData.viaducts || []), ...(mapData.tunnels || [])]) {
      if (!named.has(sp.id)) crossingsNamedByNoLink++;
    }
  }

  const { connectedBases: worldGraphPavedConnectedSpawns, totalBases } = countPavedConnectedBases(mapData.worldGraph);
  const allSpawnsConnectedByPavedLinks =
    totalBases === spawns.length && worldGraphPavedConnectedSpawns === spawns.length;

  // Cut crossings (#64), on the walk grid units path on: block one crossing's or choke's own tiles (a
  // tunnel's whole cross-section) and check that every spawn still reaches every other.
  const cutCrossingsDisconnectingSpawns: string[] = [];
  if (spawns.length >= 2 && spawnsWalkConnected(mapData.walkGrid, biomes, mapData.heights, size, spawns)) {
    const blockable: Array<{ id: string; tiles: ReadonlyArray<{ tx: number; tz: number }> }> = [
      ...(mapData.bridges || []).map((b) => ({ id: b.id, tiles: b.tiles || [] })),
      ...(mapData.viaducts || []).map((v) => ({ id: v.id, tiles: v.tiles || [] })),
      ...(mapData.collapsibleChokes || []).map((c) => ({ id: c.id, tiles: c.tiles || [] })),
      ...(mapData.tunnels || []).map((t) => ({
        id: t.id,
        tiles: tunnelCrossSectionTiles(t, mapData.walkGrid, size),
      })),
    ];
    const walk = new Uint8Array(mapData.walkGrid);
    for (const item of blockable) {
      const saved: number[] = [];
      for (const t of item.tiles) {
        const idx = t.tz * size + t.tx;
        saved.push(walk[idx]);
        walk[idx] = 0;
      }
      if (!spawnsWalkConnected(walk, biomes, mapData.heights, size, spawns))
        cutCrossingsDisconnectingSpawns.push(item.id);
      item.tiles.forEach((t, i) => {
        walk[t.tz * size + t.tx] = saved[i];
      });
    }
  }
  const cutCrossingsDisconnectingSpawnsCount = cutCrossingsDisconnectingSpawns.length;

  const signTruth = auditSignTruth(mapData);

  const coverFields = mapData.coverFields || [];
  const siteById = new Map(sceneSites.map((s) => [s.id, s]));
  let coverFieldsWithin18TilesCount = 0;
  let coverFieldsRuleOverlapCount = 0;
  let coverFieldsMinSpawnDistance = coverFields.length > 0 ? Infinity : 0;
  for (let i = 0; i < coverFields.length; i++) {
    const cf = coverFields[i];
    if (!cf) continue;
    let minSp = Infinity;
    for (let si = 0; si < spawns.length; si++) {
      const d = Math.hypot(cf.tx - spawns[si].tx, cf.tz - spawns[si].tz);
      if (d < minSp) minSp = d;
    }
    if (minSp < coverFieldsMinSpawnDistance) coverFieldsMinSpawnDistance = Math.round(minSp * 100) / 100;
    if (minSp < 18) coverFieldsWithin18TilesCount++;

    const hostSite = siteById.get(cf.siteId);
    const hasRuleOrHazardSite = Boolean(
      hostSite &&
      (hostSite.rule ||
        hostSite.hazardKind ||
        hostSite.kitId.startsWith('rule_') ||
        hostSite.kitId.startsWith('hazard_'))
    );
    const overlapsRuleAnchor = anchorFairness.anchors.some((a) => Math.hypot(a.tx - cf.tx, a.tz - cf.tz) < 5.0);
    if (hasRuleOrHazardSite || overlapsRuleAnchor) {
      coverFieldsRuleOverlapCount++;
    }
  }
  // Fairness row (#112, #64): each spawn's walk to its nearest field, on the same prop-aware walk
  // costs as the rule anchor fairness report
  const coverWalk = coverFields.map((cf) =>
    allPropSpawnFields.map((sf) => measureAnchorWalkDist(sf.costs, mapData.size, cf.tx, cf.tz))
  );
  const coverFieldsNearestWalkPerSpawn = nearestCoverFieldWalkPerSpawn(
    coverWalk,
    coverFields.map((_, i) => i),
    spawns.length
  );
  const coverFieldsWalkSpread =
    coverFields.length > 0 ? Math.round(coverFieldWalkSpread(coverFieldsNearestWalkPerSpawn) * 10000) / 10000 : 0;

  return {
    mapId: mapData.id,
    seed: mapData.seed,
    isProcedural: !!mapData.isProcedural,
    size,
    spawnCount: spawns.length,
    districtCount: districts.length,
    walkableConnectedSpawns: connectedSpawns,
    walkableConnectedDistricts: connectedDistricts,
    worldGraphPavedConnectedSpawns,
    allSpawnsConnectedByPavedLinks,
    roadJoinedBases,
    roadJoinedDistricts,
    allBasesAndDistrictsJoinedByRoad: roadJoinedBases === spawns.length && roadJoinedDistricts === districts.length,
    realBridgesCount: bridges.length,
    bridgeSidesReachingNoPlace,
    bridgeSidesReachingNoPlaceViaCrossings,
    bridgesShorterThan8Tiles,
    tunnelsCount: tunnels.length,
    standaloneBridgePropsCount,
    bridgePropsNotOnLink,
    bridgePropsByType,
    bridgePropsNearWaterCount,
    severedLinksCount,
    severedLinksWithoutAlternateRoute,
    cutCrossingsDisconnectingSpawnsCount,
    cutCrossingsDisconnectingSpawns,
    crossingsNamedByNoLink,
    objectCounts: {
      relays: (mapData.salvageNodes || []).length,
      uniqueLandmarks: (mapData.techLandmarks || []).filter((l) => l.type !== 'substation' && l.type !== 'watch_post')
        .length,
      strongpoints: (mapData.garrisons || []).filter(
        (g) => (g.type || 'garrison_strongpoint') === 'garrison_strongpoint'
      ).length,
      bunkers: (mapData.garrisons || []).filter((g) => g.type === 'precinct_bunker').length,
      cryoLeaks: (mapData.cryoLeaks || []).length,
      chokes: (mapData.collapsibleChokes || []).length,
      bridges: (mapData.bridges || []).length,
      tunnels: (mapData.tunnels || []).length,
      stealthParks: (mapData.stealthParks || []).length,
      geoVents: (mapData.geoVents || []).length,
      streetTransformers: (mapData.streetTransformers || []).length,
      relics: (mapData.relicSpawns || []).length,
      caches: (mapData.cacheSpawns || []).length,
      vaults: (mapData.vaultSpawns || []).length,
    },
    powerLinksCount,
    pipelineLinksCount,
    utilityLinksMissingPlaceCount,
    powerPylonsNotOnLink,
    linkEndsOutsidePlaceReach,
    linksSharingPath,
    selfLinks,
    pipelineCrossingsWithoutBridge,
    pipeBridgesWithoutPipeOnBothApproaches,
    powerLinksWithFewerThanTwoPylons,
    crystalTilesOnAsphalt,
    bridgesNamedByNoCrossing,
    crossingsNamingForeignBridge,
    bridgeCrossingsNamingNoBridge,
    totalPropsCount: props.length,
    outskirtsStructuresTotal,
    outskirtsStructuresInScene,
    outskirtsStructuresOnLink,
    outskirtsStructuresOutsideScene,
    outskirtsTilesTotal,
    outskirtsTilesEmpty,
    emptyOutskirtsRatio,
    standaloneFrontierOutpostPropsCount,
    frontierOutpostPropsTotal,
    frontierOutpostPropsOutsideDistricts,
    scenesCount: Math.max(sceneSites.length, vignettes.length),
    scenicScenesCount,
    ruleScenesCount,
    scenicKitsCount,
    capOneKitsOverCap,
    objectiveKitsCount,
    objectiveSitesWithoutProps,
    nonTapPowerLinks,
    nonTapPipelineLinks,
    networkPipeBridges,
    networkUtilitySitesOnLane,
    scenesByState,
    sceneSitePropIdsMissing,
    sceneSiteRefsDangling,
    scenePowerLinksWithFewerThanTwoPylons,
    zeroLengthLinks,
    spurLinksWithUnpavedPath,
    scenicPartsInsideKeepout,
    startViewSpawnsFilled,
    districtKerbAccentShare,
    hazardsWithoutSite,
    hazardFeedersFromBase,
    ruleLandmarksMissing,
    sceneKindsCount: sceneKinds.length,
    sceneKinds,
    roadServedScenesCount,
    roadServedScenesMissingSpurCount,
    spawnToSpawnPathDeltaRatio,
    spawnToSpawnPropPathDeltaRatio,
    linkLaneBlockingViolationsCount,
    anchorFairness,
    roadEndsNotAtPlace,
    orphanAsphaltFragments,
    asphaltOnWaterNoStructure,
    edgePortalsCount: edgePortals.length,
    hasAtLeastTwoEdgePortals: edgePortals.length >= 2,
    settlementCount,
    hasSettlementLoop,
    threePlusSettlementsNoLoop: settlementCount >= 3 && !hasSettlementLoop,
    signTruth,
    coverFieldsCount: coverFields.length,
    coverFieldsWithin18TilesCount,
    coverFieldsRuleOverlapCount,
    coverFieldsMinSpawnDistance,
    coverFieldsNearestWalkPerSpawn,
    coverFieldsWalkSpread,
    generationMetrics,
  };
}

/**
 * Survival-specific audit metrics for Siege Protocol maps (#184).
 */
export interface SurvivalMapAuditReport {
  base: MapAuditReport;
  breachPortalsCount: number;
  unreachableBreachPortalsCount: number;
  maxBreachPortalSpawnWalkDist: number;
  breachPortalsInWorldGraph: number;
  portalArchPropCount: number;
  coreBuildableTiles: number;
  coreSpawnMinHeight: number;
  blockedBaseApronCount: number;
  coreStarterCrystals: number;
  midOuterVoltaicCount: number;
  outerStarfireCount: number;
  coreStarterScrapCount: number;
  midOuterScrapCount: number;
  resourceGradientValid: boolean;
}

/**
 * Validates Siege Protocol 3-ring survival layout, Core buildable footprint,
 * Breach Portal -> Core spawn lane walkability, road/portal integration, and resource gradient.
 */
export function auditSurvivalMap(mapData: MapDataFields): SurvivalMapAuditReport {
  const base = auditMap(mapData);
  const size = mapData.size;
  const biomes = mapData.biomes;
  const heights = mapData.heights;
  const walkGrid = mapData.walkGrid;
  const buildGrid = mapData.buildGrid;
  const spawns = mapData.spawns || [];
  const props = mapData.props || [];
  const breachPortals = mapData.breachPortals || [];

  const tileSize = mapData.tileSize || 2;
  const allBlockedProps = new Uint8Array(size * size);
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!p || !isBlockingAuditPropType(p.type)) continue;
    const ptx = p.tx ?? Math.floor(p.x / tileSize);
    const ptz = p.tz ?? Math.floor(p.z / tileSize);
    for (const key of blockingFootprintTiles(p.type, ptx, ptz, size)) allBlockedProps[key] = 1;
  }
  const terrainSteps = buildTerrainStepMask(size, biomes, heights, walkGrid);
  const allPropSteps = withBlockedTiles(terrainSteps, size, allBlockedProps);
  const spawnFields = spawns.map((s) => computeSpawnWalkCosts(mapData, s.tx, s.tz, allPropSteps, allBlockedProps));

  let unreachableBreachPortalsCount = 0;
  let maxBreachPortalSpawnWalkDist = 0;
  for (const portal of breachPortals) {
    let portalReachableAll = spawns.length > 0;
    for (const sf of spawnFields) {
      const dist = measureAnchorWalkDist(sf.costs, size, portal.tx, portal.tz);
      if (!Number.isFinite(dist) || dist >= WALK_INF) {
        portalReachableAll = false;
      } else if (dist > maxBreachPortalSpawnWalkDist) {
        maxBreachPortalSpawnWalkDist = Math.round(dist * 100) / 100;
      }
    }
    if (!portalReachableAll) unreachableBreachPortalsCount++;
  }

  const edgePortalPlaces = (mapData.worldGraph?.places || []).filter((p) => p.kind === 'portal');
  const breachPortalsInWorldGraph = breachPortals.filter((bp) =>
    edgePortalPlaces.some((pl) => Math.hypot(pl.tx - bp.tx, pl.tz - bp.tz) <= 4)
  ).length;
  const portalArchPropCount = props.filter(
    (p) => p.type === 'sectorEdgeBlastPortal' || p.type === 'tunnelPortalArch'
  ).length;

  let coreCx = size * 0.5;
  let coreCz = size * 0.5;
  if (spawns.length > 0) {
    coreCx = spawns.reduce((acc, s) => acc + s.tx, 0) / spawns.length;
    coreCz = spawns.reduce((acc, s) => acc + s.tz, 0) / spawns.length;
  }

  let coreBuildableTiles = 0;
  const coreRadius2 = 36 * 36;
  for (let tz = 0; tz < size; tz++) {
    for (let tx = 0; tx < size; tx++) {
      if ((tx - coreCx) ** 2 + (tz - coreCz) ** 2 > coreRadius2) continue;
      const idx = tz * size + tx;
      if (buildGrid[idx] === 1 && walkGrid[idx] === 1 && !allBlockedProps[idx]) {
        coreBuildableTiles++;
      }
    }
  }

  let coreSpawnMinHeight = spawns.length > 0 ? Infinity : 0;
  let blockedBaseApronCount = 0;
  for (const sp of spawns) {
    const h = heights[sp.tz * size + sp.tx] ?? 0;
    if (h < coreSpawnMinHeight) coreSpawnMinHeight = Math.round(h * 1000) / 1000;
    let apronBlocked = false;
    for (let dz = -2; dz <= 3 && !apronBlocked; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const tx = sp.tx + dx;
        const tz = sp.tz + dz;
        if (tx < 0 || tz < 0 || tx >= size || tz >= size) continue;
        const idx = tz * size + tx;
        if (walkGrid[idx] !== 1 || allBlockedProps[idx]) {
          apronBlocked = true;
          break;
        }
      }
    }
    if (apronBlocked) blockedBaseApronCount++;
  }

  const crystals = mapData.initialCrystals || [];
  let coreStarterCrystals = 0;
  let midOuterVoltaicCount = 0;
  let outerStarfireCount = 0;
  for (const c of crystals) {
    const d = Math.hypot(c.tx - coreCx, c.tz - coreCz);
    if (c.starfire || c.variant === 3) {
      if (d >= 42) outerStarfireCount++;
    } else if (c.variant === 2) {
      if (d >= 30) midOuterVoltaicCount++;
    } else {
      if (d <= 36) coreStarterCrystals++;
    }
  }

  const salvageNodes = mapData.salvageNodes || [];
  let coreStarterScrapCount = 0;
  let midOuterScrapCount = 0;
  for (const s of salvageNodes) {
    const d = Math.hypot(s.tx - coreCx, s.tz - coreCz);
    if (d <= 36) coreStarterScrapCount++;
    else midOuterScrapCount++;
  }

  const resourceGradientValid =
    coreStarterCrystals >= 12 &&
    midOuterVoltaicCount >= 8 &&
    outerStarfireCount >= 4 &&
    coreStarterScrapCount >= 2 &&
    midOuterScrapCount >= 4;

  return {
    base,
    breachPortalsCount: breachPortals.length,
    unreachableBreachPortalsCount,
    maxBreachPortalSpawnWalkDist,
    breachPortalsInWorldGraph,
    portalArchPropCount,
    coreBuildableTiles,
    coreSpawnMinHeight,
    blockedBaseApronCount,
    coreStarterCrystals,
    midOuterVoltaicCount,
    outerStarfireCount,
    coreStarterScrapCount,
    midOuterScrapCount,
    resourceGradientValid,
  };
}

/**
 * Asymmetric fortress audit metrics for Monolith Siege maps (#196).
 */
export interface SiegeMapAuditReport {
  base: MapAuditReport;
  hasRoleSpawns: boolean;
  defenderSpawnCount: number;
  attackerSpawnCount: number;
  hasCitadelBlueprint: boolean;
  citadelCenter: { tx: number; tz: number } | null;
  citadelSpawnMinHeight: number;
  citadelBuildableTiles: number;
  blockedDefenderApronCount: number;
  blockedAttackerApronCount: number;
  unreachableAttackerSpawnsCount: number;
  maxAttackerToCitadelWalkDist: number;
  multiLaneAttackerReachable: boolean;
  bridgesCount: number;
  tunnelsCount: number;
  fordTilesCount: number;
  garrisonsCount: number;
  transformersCount: number;
  cryoLeaksCount: number;
  salvageRelaysCount: number;
  techLandmarkTypes: string[];
}

/**
 * Validates Monolith Siege asymmetric fortress layout: roleSpawns & citadelBlueprint metadata,
 * elevated Citadel build footprint, defender/attacker spawn aprons, and multi-lane attacker reachability.
 */
export function auditSiegeMap(mapData: MapDataFields): SiegeMapAuditReport {
  const base = auditMap(mapData);
  const size = mapData.size;
  const biomes = mapData.biomes;
  const heights = mapData.heights;
  const walkGrid = mapData.walkGrid;
  const buildGrid = mapData.buildGrid;
  const spawns = mapData.spawns || [];
  const props = mapData.props || [];
  const roleSpawns = mapData.roleSpawns;
  const defenderSpawns =
    Array.isArray(roleSpawns?.defender) && roleSpawns.defender.length > 0
      ? roleSpawns.defender
      : spawns.length > 0
        ? [spawns[0]]
        : [];
  const attackerSpawns =
    Array.isArray(roleSpawns?.attacker) && roleSpawns.attacker.length > 0 ? roleSpawns.attacker : spawns.slice(1);
  const hasRoleSpawns =
    Boolean(roleSpawns && Array.isArray(roleSpawns.defender) && roleSpawns.defender.length > 0) &&
    Boolean(roleSpawns && Array.isArray(roleSpawns.attacker) && roleSpawns.attacker.length > 0);

  const blueprint = mapData.citadelBlueprint;
  const hasCitadelBlueprint = Boolean(
    blueprint && Array.isArray(blueprint.structures) && blueprint.structures.length > 0
  );

  const primaryDef = defenderSpawns[0] ?? null;
  const citadelCenter = primaryDef ? { tx: primaryDef.tx, tz: primaryDef.tz } : null;

  const tileSize = mapData.tileSize || 2;
  const allBlockedProps = new Uint8Array(size * size);
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!p || !isBlockingAuditPropType(p.type)) continue;
    const ptx = p.tx ?? Math.floor(p.x / tileSize);
    const ptz = p.tz ?? Math.floor(p.z / tileSize);
    for (const key of blockingFootprintTiles(p.type, ptx, ptz, size)) allBlockedProps[key] = 1;
  }
  const terrainSteps = buildTerrainStepMask(size, biomes, heights, walkGrid);
  const allPropSteps = withBlockedTiles(terrainSteps, size, allBlockedProps);

  const countBlockedAprons = (list: ReadonlyArray<{ tx: number; tz: number }>): number => {
    let blocked = 0;
    for (const sp of list) {
      let apronBlocked = false;
      for (let dz = -2; dz <= 3 && !apronBlocked; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          const tx = sp.tx + dx;
          const tz = sp.tz + dz;
          if (tx < 0 || tz < 0 || tx >= size || tz >= size) continue;
          const idx = tz * size + tx;
          if (walkGrid[idx] !== 1 || allBlockedProps[idx]) {
            apronBlocked = true;
            break;
          }
        }
      }
      if (apronBlocked) blocked++;
    }
    return blocked;
  };

  let citadelSpawnMinHeight = defenderSpawns.length > 0 ? Infinity : 0;
  for (const sp of defenderSpawns) {
    const h = heights[sp.tz * size + sp.tx] ?? 0;
    if (h < citadelSpawnMinHeight) citadelSpawnMinHeight = Math.round(h * 1000) / 1000;
  }

  let citadelBuildableTiles = 0;
  if (citadelCenter) {
    const radius = Math.max(24, Number(blueprint?.radius) || 28);
    const radius2 = radius * radius;
    for (let tz = 0; tz < size; tz++) {
      for (let tx = 0; tx < size; tx++) {
        if ((tx - citadelCenter.tx) ** 2 + (tz - citadelCenter.tz) ** 2 > radius2) continue;
        const idx = tz * size + tx;
        if (buildGrid[idx] === 1 && walkGrid[idx] === 1 && !allBlockedProps[idx]) {
          citadelBuildableTiles++;
        }
      }
    }
  }

  let unreachableAttackerSpawnsCount = 0;
  let maxAttackerToCitadelWalkDist = 0;
  const defField = primaryDef
    ? computeSpawnWalkCosts(mapData, primaryDef.tx, primaryDef.tz, allPropSteps, allBlockedProps)
    : null;
  if (defField) {
    for (const atk of attackerSpawns) {
      const dist = measureAnchorWalkDist(defField.costs, size, atk.tx, atk.tz);
      if (!Number.isFinite(dist) || dist >= WALK_INF) {
        unreachableAttackerSpawnsCount++;
      } else if (dist > maxAttackerToCitadelWalkDist) {
        maxAttackerToCitadelWalkDist = Math.round(dist * 100) / 100;
      }
    }
  } else if (attackerSpawns.length > 0) {
    unreachableAttackerSpawnsCount = attackerSpawns.length;
  }

  // Multi-lane attacker reachability: even if any single bridge, viaduct, choke, or tunnel is severed,
  // every attacker spawn can still reach the defender citadel via an alternate lane.
  let multiLaneAttackerReachable =
    unreachableAttackerSpawnsCount === 0 && attackerSpawns.length > 0 && Boolean(primaryDef);
  if (multiLaneAttackerReachable && primaryDef) {
    const blockable: Array<ReadonlyArray<{ tx: number; tz: number }>> = [
      ...(mapData.bridges || []).map((b) => b.tiles || []),
      ...(mapData.viaducts || []).map((v) => v.tiles || []),
      ...(mapData.collapsibleChokes || []).map((c) => c.tiles || []),
      ...(mapData.tunnels || []).map((t) => tunnelCrossSectionTiles(t, walkGrid, size)),
    ];
    const checkList = [...defenderSpawns, ...attackerSpawns];
    const walkCopy = new Uint8Array(walkGrid);
    for (const tiles of blockable) {
      if (tiles.length === 0) continue;
      const saved: number[] = [];
      for (const t of tiles) {
        const idx = t.tz * size + t.tx;
        saved.push(walkCopy[idx]);
        walkCopy[idx] = 0;
      }
      if (!spawnsWalkConnected(walkCopy, biomes, heights, size, checkList)) {
        multiLaneAttackerReachable = false;
      }
      for (let i = 0; i < tiles.length; i++) {
        walkCopy[tiles[i].tz * size + tiles[i].tx] = saved[i];
      }
      if (!multiLaneAttackerReachable) break;
    }
  }

  let fordTilesCount = 0;
  for (let i = 0; i < biomes.length; i++) {
    if (biomes[i] === AUDIT_BIOME.FORD) fordTilesCount++;
  }

  return {
    base,
    hasRoleSpawns,
    defenderSpawnCount: defenderSpawns.length,
    attackerSpawnCount: attackerSpawns.length,
    hasCitadelBlueprint,
    citadelCenter,
    citadelSpawnMinHeight,
    citadelBuildableTiles,
    blockedDefenderApronCount: countBlockedAprons(defenderSpawns),
    blockedAttackerApronCount: countBlockedAprons(attackerSpawns),
    unreachableAttackerSpawnsCount,
    maxAttackerToCitadelWalkDist,
    multiLaneAttackerReachable,
    bridgesCount: (mapData.bridges || []).length,
    tunnelsCount: (mapData.tunnels || []).length,
    fordTilesCount,
    garrisonsCount: (mapData.garrisons || []).length,
    transformersCount: (mapData.streetTransformers || []).length,
    cryoLeaksCount: (mapData.cryoLeaks || []).length,
    salvageRelaysCount: (mapData.salvageNodes || []).length,
    techLandmarkTypes: [...new Set((mapData.techLandmarks || []).map((l) => l.type || l.kind))],
  };
}

const GAUNTLET_BUILDING_FOOTPRINTS: Record<string, readonly [number, number]> = {
  yard: [4, 4],
  power: [3, 2],
  refinery: [4, 3],
  silo: [2, 2],
  extractor: [3, 3],
  alloysilo: [2, 2],
  droidbay: [3, 2],
  wall: [1, 1],
  wallgate: [1, 1],
  wallturret: [1, 1],
  turret: [2, 2],
  factory: [5, 3],
  radar: [3, 2],
  launchpad: [4, 4],
  hive: [2, 2],
  emptower: [2, 2],
  repairbay: [4, 3],
  sam: [2, 2],
  tech: [4, 3],
  helipad: [4, 3],
  obelisk: [2, 2],
  superweapon: [5, 4],
  geotap: [3, 3],
  sleeper: [1, 1],
  relay_pylon: [2, 2],
  aegis_dome: [3, 3],
  wonder: [5, 5],
};

const GAUNTLET_POWER_DEFENSES = new Set(['obelisk', 'aegis_dome', 'emptower', 'sam', 'hive', 'radar', 'superweapon']);

export interface GauntletMapAuditReport {
  base: MapAuditReport;
  hasGauntletScript: boolean;
  sectorsCount: number;
  unreachableSectorsCount: number;
  checkpointsCount: number;
  unreachableCheckpointsCount: number;
  objectivesCount: number;
  primaryObjectivesCount: number;
  secondaryObjectivesCount: number;
  unreachableObjectivesCount: number;
  patrolRoutesCount: number;
  invalidPatrolRoutesCount: number;
  enemyPlacementsCount: number;
  invalidBuildingPlacementsCount: number;
  powerLinksCount: number;
  brokenPowerLinksCount: number;
  blackoutObjectivesCount: number;
  unlinkedBlackoutObjectivesCount: number;
  cachesCount: number;
  unreachableCachesCount: number;
  blownBridgeIdsCount: number;
  unreachableBlownBridgeKiosksCount: number;
  maxObjectiveWalkDist: number;
}

/**
 * Validates Tactical Gauntlet scripted operation maps (#211):
 * verifies every sector, checkpoint, objective, patrol route, cache, and blown bridge kiosk is reachable,
 * every scripted building footprint is valid and non-overlapping, and every power-blackout puzzle links
 * to live defenses without altering skirmish baselines.
 */
export function auditGauntletMap(mapData: MapDataFields): GauntletMapAuditReport {
  const base = auditMap(mapData);
  const size = mapData.size;
  const tileSize = mapData.tileSize || 2;
  const biomes = mapData.biomes;
  const heights = mapData.heights;
  const walkGrid = mapData.walkGrid;
  const spawns = mapData.spawns || [];
  const props = mapData.props || [];
  const script = mapData.gauntletScript || null;

  const allBlockedProps = new Uint8Array(size * size);
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!p || !isBlockingAuditPropType(p.type)) continue;
    const ptx = p.tx ?? Math.floor(p.x / tileSize);
    const ptz = p.tz ?? Math.floor(p.z / tileSize);
    for (const key of blockingFootprintTiles(p.type, ptx, ptz, size)) allBlockedProps[key] = 1;
  }
  const terrainSteps = buildTerrainStepMask(size, biomes, heights, walkGrid);
  const allPropSteps = withBlockedTiles(terrainSteps, size, allBlockedProps);
  const playerField =
    spawns.length > 0
      ? computeSpawnWalkCosts(mapData, spawns[0].tx, spawns[0].tz, allPropSteps, allBlockedProps)
      : null;

  const toTileCoord = (spec: {
    tx?: number;
    tz?: number;
    x?: number;
    z?: number;
  }): { tx: number; tz: number } | null => {
    if (
      typeof spec.tx === 'number' &&
      Number.isFinite(spec.tx) &&
      typeof spec.tz === 'number' &&
      Number.isFinite(spec.tz)
    ) {
      return { tx: Math.round(spec.tx), tz: Math.round(spec.tz) };
    }
    if (
      typeof spec.x === 'number' &&
      Number.isFinite(spec.x) &&
      typeof spec.z === 'number' &&
      Number.isFinite(spec.z)
    ) {
      return { tx: Math.floor(spec.x / tileSize), tz: Math.floor(spec.z / tileSize) };
    }
    return null;
  };

  const measureReach = (tx: number, tz: number, maxSearchRadius = 6): number => {
    if (!playerField) return Infinity;
    const direct = measureAnchorWalkDist(playerField.costs, size, tx, tz);
    if (Number.isFinite(direct) && direct < WALK_INF) return direct;
    let best = WALK_INF;
    const r2 = maxSearchRadius * maxSearchRadius;
    for (let dz = -maxSearchRadius; dz <= maxSearchRadius; dz++) {
      const nz = Math.round(tz) + dz;
      if (nz < 0 || nz >= size) continue;
      for (let dx = -maxSearchRadius; dx <= maxSearchRadius; dx++) {
        if (dx * dx + dz * dz > r2) continue;
        const nx = Math.round(tx) + dx;
        if (nx < 0 || nx >= size) continue;
        const val = playerField.costs[nz * size + nx];
        if (val < best) best = val;
      }
    }
    return best < WALK_INF ? Math.round((best / 5) * 100) / 100 : Infinity;
  };

  if (!script || typeof script !== 'object') {
    return {
      base,
      hasGauntletScript: false,
      sectorsCount: 0,
      unreachableSectorsCount: 0,
      checkpointsCount: 0,
      unreachableCheckpointsCount: 0,
      objectivesCount: 0,
      primaryObjectivesCount: 0,
      secondaryObjectivesCount: 0,
      unreachableObjectivesCount: 0,
      patrolRoutesCount: 0,
      invalidPatrolRoutesCount: 0,
      enemyPlacementsCount: 0,
      invalidBuildingPlacementsCount: 0,
      powerLinksCount: 0,
      brokenPowerLinksCount: 0,
      blackoutObjectivesCount: 0,
      unlinkedBlackoutObjectivesCount: 0,
      cachesCount: 0,
      unreachableCachesCount: 0,
      blownBridgeIdsCount: 0,
      unreachableBlownBridgeKiosksCount: 0,
      maxObjectiveWalkDist: 0,
    };
  }

  const sectors = Array.isArray(script.sectors) ? script.sectors : [];
  let unreachableSectorsCount = 0;
  for (const sec of sectors) {
    const pt = toTileCoord(sec);
    if (!pt || !Number.isFinite(measureReach(pt.tx, pt.tz, 6))) {
      unreachableSectorsCount++;
    }
  }

  const checkpoints = Array.isArray(script.checkpoints) ? script.checkpoints : [];
  let unreachableCheckpointsCount = 0;
  for (const cp of checkpoints) {
    const pt = toTileCoord(cp);
    if (!pt || !Number.isFinite(measureReach(pt.tx, pt.tz, 4))) {
      unreachableCheckpointsCount++;
    }
  }

  const patrolRoutes = Array.isArray(script.patrolRoutes) ? script.patrolRoutes : [];
  let invalidPatrolRoutesCount = 0;
  for (const route of patrolRoutes) {
    const pts = Array.isArray(route.points) ? route.points : [];
    if (pts.length < 2) {
      invalidPatrolRoutesCount++;
      continue;
    }
    let routeBad = false;
    for (const wp of pts) {
      const pt = toTileCoord(wp);
      if (!pt || pt.tx < 0 || pt.tz < 0 || pt.tx >= size || pt.tz >= size) {
        routeBad = true;
        break;
      }
      if (!Number.isFinite(measureReach(pt.tx, pt.tz, 3))) {
        routeBad = true;
        break;
      }
    }
    if (routeBad) invalidPatrolRoutesCount++;
  }

  const placements = Array.isArray(script.enemyPlacements) ? script.enemyPlacements : [];
  let invalidBuildingPlacementsCount = 0;
  const placedBuildings: Array<{
    tx: number;
    tz: number;
    w: number;
    h: number;
    cx: number;
    cz: number;
    type: string;
    sectorId: string;
    powerTag?: string;
    linkedPowerTag?: string;
  }> = [];
  const buildingOcc = new Uint8Array(size * size);
  const salvageNodes = mapData.salvageNodes || [];

  const tagPowers = new Map<string, number>();
  const tagDefenses = new Map<string, number>();

  for (const pl of placements) {
    if (pl.kind !== 'building' && pl.kind !== 'sleeper') continue;
    if (typeof pl.tx !== 'number' || typeof pl.tz !== 'number') {
      if (pl.kind === 'building') invalidBuildingPlacementsCount++;
      continue;
    }
    const baseTx: number = pl.tx;
    const baseTz: number = pl.tz;
    const fp = GAUNTLET_BUILDING_FOOTPRINTS[pl.type];
    if (!fp) {
      invalidBuildingPlacementsCount++;
      continue;
    }
    const [w, h] = fp;
    let bad = false;
    if (baseTx < 1 || baseTz < 1 || baseTx + w > size - 1 || baseTz + h > size - 1) {
      bad = true;
    } else {
      for (let dz = 0; dz < h && !bad; dz++) {
        for (let dx = 0; dx < w && !bad; dx++) {
          const bx = baseTx + dx;
          const bz = baseTz + dz;
          const idx = bz * size + bx;
          const b = biomes[idx];
          if (b === AUDIT_BIOME.SEEP || b === AUDIT_BIOME.WATER || (b === AUDIT_BIOME.CLIFF && walkGrid[idx] === 0)) {
            bad = true;
            break;
          }
          if (buildingOcc[idx]) {
            bad = true;
            break;
          }
          if (pl.type !== 'wall' && pl.type !== 'wallgate' && pl.type !== 'wallturret') {
            for (let s = 0; s < salvageNodes.length; s++) {
              if (Math.abs(bx - salvageNodes[s].tx) <= 1 && Math.abs(bz - salvageNodes[s].tz) <= 1) {
                bad = true;
                break;
              }
            }
          }
        }
      }
    }
    if (bad) {
      invalidBuildingPlacementsCount++;
    } else {
      for (let dz = 0; dz < h; dz++) {
        for (let dx = 0; dx < w; dx++) {
          buildingOcc[(baseTz + dz) * size + (baseTx + dx)] = 1;
        }
      }
      placedBuildings.push({
        tx: baseTx,
        tz: baseTz,
        w,
        h,
        cx: baseTx + w * 0.5,
        cz: baseTz + h * 0.5,
        type: pl.type,
        sectorId: pl.sectorId || '',
        powerTag: pl.powerTag,
        linkedPowerTag: pl.linkedPowerTag,
      });
      if ((pl.type === 'power' || pl.type === 'geotap') && pl.powerTag) {
        tagPowers.set(pl.powerTag, (tagPowers.get(pl.powerTag) || 0) + 1);
      }
      if (GAUNTLET_POWER_DEFENSES.has(pl.type) && pl.linkedPowerTag) {
        tagDefenses.set(pl.linkedPowerTag, (tagDefenses.get(pl.linkedPowerTag) || 0) + 1);
      }
    }
  }

  const allPowerTags = new Set([...tagPowers.keys(), ...tagDefenses.keys()]);
  const explicitPowerLinks = Array.isArray(script.powerLinks) ? script.powerLinks : [];
  let brokenPowerLinksCount = 0;
  for (const tag of allPowerTags) {
    if ((tagPowers.get(tag) || 0) === 0 || (tagDefenses.get(tag) || 0) === 0) {
      brokenPowerLinksCount++;
    }
  }
  for (const link of explicitPowerLinks) {
    const pCount = link.powerBuildingIds?.length || 0;
    const dCount = link.defenseBuildingIds?.length || 0;
    if ((pCount === 0 || dCount === 0) && !link.powerTag) {
      brokenPowerLinksCount++;
    }
  }
  const powerLinksCount = allPowerTags.size + explicitPowerLinks.length;

  const objectives = Array.isArray(script.objectives) ? script.objectives : [];
  let primaryObjectivesCount = 0;
  let secondaryObjectivesCount = 0;
  let unreachableObjectivesCount = 0;
  let blackoutObjectivesCount = 0;
  let unlinkedBlackoutObjectivesCount = 0;
  let maxObjectiveWalkDist = 0;

  const landmarks = mapData.techLandmarks || [];
  const transformers = mapData.streetTransformers || [];
  const radiusTiles = (radWorld?: number): number => Math.ceil((radWorld ?? 28) / tileSize);

  for (const obj of objectives) {
    if (obj.priority === 'secondary') secondaryObjectivesCount++;
    else primaryObjectivesCount++;

    const coord = toTileCoord(obj);
    let objReachable = false;
    let objDist = Infinity;

    if (coord) {
      const d = measureReach(coord.tx, coord.tz, 8);
      if (Number.isFinite(d)) {
        objReachable = true;
        objDist = d;
      }
    }

    if (!objReachable && Array.isArray(obj.targetLandmarkIds) && obj.targetLandmarkIds.length > 0) {
      for (const id of obj.targetLandmarkIds) {
        const lm = landmarks.find((l) => l.id === id);
        if (lm) {
          const d = measureReach(lm.tx, lm.tz, 6);
          if (Number.isFinite(d)) {
            objReachable = true;
            objDist = Math.min(objDist, d);
          }
        }
      }
    }

    if (!objReachable && Array.isArray(obj.targetSalvageIds) && obj.targetSalvageIds.length > 0) {
      for (const sid of obj.targetSalvageIds) {
        const sn = salvageNodes[sid - 1];
        if (sn) {
          const d = measureReach(sn.tx, sn.tz, 6);
          if (Number.isFinite(d)) {
            objReachable = true;
            objDist = Math.min(objDist, d);
          }
        }
      }
    }

    if (!objReachable) {
      unreachableObjectivesCount++;
    } else if (objDist > maxObjectiveWalkDist) {
      maxObjectiveWalkDist = objDist;
    }

    if (obj.kind === 'blackout') {
      blackoutObjectivesCount++;
      let hasLiveDefenseLink = false;

      if (Array.isArray(obj.targetTransformerIds) && obj.targetTransformerIds.length > 0) {
        const matchedTfs = transformers.filter((tf) => obj.targetTransformerIds!.includes(tf.id));
        for (const tf of matchedTfs) {
          const nearDefense = placedBuildings.some(
            (b) =>
              (b.type === 'turret' || GAUNTLET_POWER_DEFENSES.has(b.type)) &&
              Math.hypot(b.cx - tf.tx, b.cz - tf.tz) <= 5.5
          );
          if (nearDefense) {
            hasLiveDefenseLink = true;
            break;
          }
        }
      } else {
        const radT = radiusTiles(obj.radius);
        const matchingPowers = placedBuildings.filter((b) => {
          if (b.type !== 'power' && b.type !== 'geotap') return false;
          if (!coord) return true;
          return Math.hypot(b.cx - coord.tx, b.cz - coord.tz) <= radT;
        });
        for (const pwr of matchingPowers) {
          if (pwr.powerTag && (tagDefenses.get(pwr.powerTag) || 0) > 0) {
            hasLiveDefenseLink = true;
            break;
          }
          if (
            pwr.sectorId &&
            placedBuildings.some((b) => b.sectorId === pwr.sectorId && GAUNTLET_POWER_DEFENSES.has(b.type))
          ) {
            hasLiveDefenseLink = true;
            break;
          }
        }
      }

      if (!hasLiveDefenseLink) {
        unlinkedBlackoutObjectivesCount++;
      }
    }
  }

  const caches = Array.isArray(script.caches) ? script.caches : [];
  let unreachableCachesCount = 0;
  for (const c of caches) {
    const pt = toTileCoord(c);
    if (!pt || !Number.isFinite(measureReach(pt.tx, pt.tz, 4))) {
      unreachableCachesCount++;
    }
  }

  const blownBridgeIds = Array.isArray(script.blownBridgeIds) ? script.blownBridgeIds : [];
  let unreachableBlownBridgeKiosksCount = 0;
  const bridges = mapData.bridges || [];
  if (blownBridgeIds.length > 0 && playerField) {
    const blownTileBlock = new Uint8Array(allBlockedProps);
    const matchedBridges: typeof bridges = [];
    for (const bid of blownBridgeIds) {
      const br = bridges.find((item) => item.id === bid);
      if (!br) {
        unreachableBlownBridgeKiosksCount++;
        continue;
      }
      matchedBridges.push(br);
      for (const t of br.tiles || []) {
        blownTileBlock[t.tz * size + t.tx] = 1;
      }
    }
    const blownSteps = withBlockedTiles(terrainSteps, size, blownTileBlock);
    const blownField =
      spawns.length > 0 ? computeSpawnWalkCosts(mapData, spawns[0].tx, spawns[0].tz, blownSteps, blownTileBlock) : null;
    for (const br of matchedBridges) {
      if (!blownField) {
        unreachableBlownBridgeKiosksCount++;
        continue;
      }
      const dKiosk = measureAnchorWalkDist(blownField.costs, size, br.kioskTx, br.kioskTz);
      const dSpan = measureAnchorWalkDist(blownField.costs, size, br.tx, br.tz);
      if (!Number.isFinite(Math.min(dKiosk, dSpan))) {
        unreachableBlownBridgeKiosksCount++;
      }
    }
  }

  return {
    base,
    hasGauntletScript: true,
    sectorsCount: sectors.length,
    unreachableSectorsCount,
    checkpointsCount: checkpoints.length,
    unreachableCheckpointsCount,
    objectivesCount: objectives.length,
    primaryObjectivesCount,
    secondaryObjectivesCount,
    unreachableObjectivesCount,
    patrolRoutesCount: patrolRoutes.length,
    invalidPatrolRoutesCount,
    enemyPlacementsCount: placements.length,
    invalidBuildingPlacementsCount,
    powerLinksCount,
    brokenPowerLinksCount,
    blackoutObjectivesCount,
    unlinkedBlackoutObjectivesCount,
    cachesCount: caches.length,
    unreachableCachesCount,
    blownBridgeIdsCount: blownBridgeIds.length,
    unreachableBlownBridgeKiosksCount,
    maxObjectiveWalkDist,
  };
}
