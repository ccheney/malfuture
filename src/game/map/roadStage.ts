/**
 * The last road-network stage of map generation, shared by presets and procedural maps (#41, #44).
 *
 * Runs once terrain, roads and the worldGraph exist and before crystals, scrap fields, expansion
 * anchors or props are placed: build the bridge and viaduct spans from the graph's crossings, run
 * the single road cleanup pass with those spans known, cut the severed overpass, and route the
 * tracks to resource places. Nothing after
 * this stage paints or removes asphalt, so later stages see the final road terrain.
 */

import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../../engine/math.js';
import type {
  CrystalTile,
  ExpansionHints,
  GameMapLike,
  MapProp,
  SalvageNode,
  SeepNode,
  SpawnPoint,
  TilePoint,
  UrbanDistrict,
} from './constants.js';
import { connectBasePadsToRoads, reconcileRoadEndsAndFragments, type HighwayRouterResult } from './highwayRouter.js';
import { cutSeveredOverpass } from './networkPlanning.js';
import { buildMapBridges, buildMapViaducts, cleanAsphaltArtifacts } from './roadsAndUrban.js';
import { buildCornerHeights } from './terrainMesh.js';
import { addTrackLink } from './trackRouter.js';
import { attachBridgeIdsToCrossings, attachTunnelIdsToCrossings, districtRadiusByPlaceId } from './worldGraph.js';

export function allocateMapTileArrays(size = MAP_SIZE) {
  const n = size * size;
  return {
    heights: new Float32Array(n),
    biomes: new Uint8Array(n),
    moisture: new Float32Array(n),
    walkGrid: new Uint8Array(n),
    buildGrid: new Uint8Array(n),
  };
}

export function runConnectedRoadPass(
  runRoadBlock: () => HighwayRouterResult,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  spawns: readonly SpawnPoint[],
  preserveElevation: boolean,
  starterClusters: readonly TilePoint[],
  seepNodes: readonly SeepNode[],
  salvageNodes: readonly SalvageNode[]
): HighwayRouterResult {
  const plan = runRoadBlock();
  cleanAsphaltArtifacts(biomes, walkGrid, MAP_SIZE);
  connectBasePadsToRoads(
    biomes,
    heights,
    walkGrid,
    buildGrid,
    spawns,
    preserveElevation,
    MAP_SIZE,
    starterClusters,
    seepNodes,
    salvageNodes
  );
  return plan;
}

export function buildCoreMapSpatialFields(params: {
  heights: Float32Array;
  cornerHeights: Float32Array;
  baseCornerHeights: Float32Array;
  craterDepth: Float32Array;
  biomes: Uint8Array;
  moisture: Float32Array;
  walkGrid: Uint8Array;
  buildGrid: Uint8Array;
  seepNodes: SeepNode[];
  salvageNodes: SalvageNode[];
  initialCrystals: CrystalTile[];
  props: MapProp[];
  urbanDistricts: UrbanDistrict[];
  highwayPlan: HighwayRouterResult;
  spawns: SpawnPoint[];
}) {
  return {
    size: MAP_SIZE,
    tileSize: TILE_SIZE,
    worldSize: WORLD_SIZE,
    heights: params.heights,
    cornerHeights: params.cornerHeights,
    baseCornerHeights: params.baseCornerHeights,
    craterDepth: params.craterDepth,
    biomes: params.biomes,
    moisture: params.moisture,
    walkGrid: params.walkGrid,
    buildGrid: params.buildGrid,
    tiles: params.biomes,
    seepNodes: params.seepNodes,
    seeps: params.seepNodes,
    salvageNodes: params.salvageNodes,
    initialCrystals: params.initialCrystals,
    props: params.props,
    urbanDistricts: params.urbanDistricts,
    tunnels: params.highwayPlan.tunnels,
    edgePortals: params.highwayPlan.edgePortals,
    worldGraph: params.highwayPlan.worldGraph,
    spawns: params.spawns,
  };
}

export function markSalvageClearZones(salvageNodes: readonly SalvageNode[], used: Set<number>): void {
  for (const s of salvageNodes) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        used.add((s.tz + dz) * MAP_SIZE + (s.tx + dx));
      }
    }
  }
}

export function syncMapCornerHeights(map: GameMapLike, heights: Float32Array): void {
  map.cornerHeights.set(buildCornerHeights(heights));
  map.baseCornerHeights.set(map.cornerHeights);
}

export function buildMapGenerationMetrics(
  highwayPlan: HighwayRouterResult,
  propStats: { placementAttempts: number },
  propsLength: number,
  sceneStats: { sceneExpansions: number; utilityExpansions: number },
  trackCounter: { expansions: number }
) {
  return {
    routerNodeExpansions: highwayPlan.routerNodeExpansions,
    placementAttempts: propStats.placementAttempts,
    propsPlaced: propsLength,
    networkNodeExpansions: highwayPlan.networkNodeExpansions,
    utilityNodeExpansions: highwayPlan.utilityNodeExpansions + sceneStats.utilityExpansions,
    sceneNodeExpansions: sceneStats.sceneExpansions,
    trackNodeExpansions: trackCounter.expansions,
  };
}

export interface RoadStageOptions {
  /** Tiles later stages must keep free (crystals, props). Bridge kiosks and the severed site are added. */
  usedTiles: Set<number>;
  hints: ExpansionHints;
  districts: readonly UrbanDistrict[];
  salvageNodes: readonly SalvageNode[];
  starterClusters: readonly TilePoint[];
  seepNodes: readonly SeepNode[];
  preserveElevation: boolean;
  /** Cells expanded by the track router (reported as `trackNodeExpansions`). */
  trackCounter: { expansions: number };
}

export function finalizeRoadStage(map: GameMapLike, opts: RoadStageOptions): void {
  const bridges = buildMapBridges(map, opts.usedTiles, opts.hints);
  map.bridges = bridges;
  const viaducts = buildMapViaducts(map, opts.usedTiles);
  map.viaducts = viaducts;
  for (const span of [...bridges, ...viaducts]) {
    if (Number.isFinite(span.kioskTx) && Number.isFinite(span.kioskTz)) {
      opts.usedTiles.add(span.kioskTz * MAP_SIZE + span.kioskTx);
    }
  }
  if (map.worldGraph) {
    attachBridgeIdsToCrossings(map.worldGraph, [...bridges, ...viaducts]);
    attachTunnelIdsToCrossings(map.worldGraph, map.tunnels || []);
  }

  reconcileRoadEndsAndFragments({
    biomes: map.biomes,
    heights: map.heights,
    walkGrid: map.walkGrid,
    buildGrid: map.buildGrid,
    spawns: map.spawns,
    districts: opts.districts,
    salvageNodes: opts.salvageNodes,
    starterClusters: opts.starterClusters,
    seepNodes: opts.seepNodes,
    edgePortals: map.edgePortals,
    tunnels: map.tunnels,
    bridges,
    worldGraph: map.worldGraph,
    preserveElevation: opts.preserveElevation,
    gridSize: MAP_SIZE,
  });

  cutSeveredOverpass(map, opts.usedTiles);

  // Tracks to the salvage relays and seep clusters, over the final road terrain.
  const graph = map.worldGraph;
  if (graph) {
    const radii = districtRadiusByPlaceId(graph, opts.districts);
    const terrain = { biomes: map.biomes, walkGrid: map.walkGrid, gridSize: MAP_SIZE };
    const resourceIds: number[] = [];
    for (let i = 0; i < graph.places.length; i++)
      if (graph.places[i].kind === 'resource') resourceIds.push(graph.places[i].id);
    for (let i = 0; i < resourceIds.length; i++) {
      addTrackLink(graph, terrain, resourceIds[i], radii, opts.trackCounter);
    }
  }
}
