/**
 * The last road-network stage of map generation, shared by presets and procedural maps (#41, #44).
 *
 * Runs once terrain, roads and the worldGraph exist and before crystals, scrap fields, expansion
 * anchors or props are placed: build the bridge and viaduct spans from the graph's crossings, run
 * the single road cleanup pass with those spans known, cut the severed overpass, and route the
 * tracks to resource places. Nothing after
 * this stage paints or removes asphalt, so later stages see the final road terrain.
 */

import { MAP_SIZE } from '../../engine/math.js';
import type { ExpansionHints, GameMapLike, SalvageNode, SeepNode, TilePoint, UrbanDistrict } from './constants.js';
import { reconcileRoadEndsAndFragments } from './highwayRouter.js';
import { cutSeveredOverpass } from './networkPlanning.js';
import { buildMapBridges, buildMapViaducts } from './roadsAndUrban.js';
import { addTrackLink } from './trackRouter.js';
import { attachBridgeIdsToCrossings, attachTunnelIdsToCrossings, districtRadiusByPlaceId } from './worldGraph.js';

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
