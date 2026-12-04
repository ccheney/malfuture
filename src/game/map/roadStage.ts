/**
 * The last road-network stage of map generation, shared by presets and procedural maps (#41, #44).
 *
 * Runs once terrain, roads and the worldGraph exist and before crystals, scrap fields, expansion
 * anchors or props are placed: build the bridge and viaduct spans from the graph's crossings, run
 * the single road cleanup pass with those spans known, and cut the severed overpass. Nothing after
 * this stage paints or removes asphalt, so later stages see the final road terrain.
 */

import { MAP_SIZE } from '../../engine/math.js';
import type { ExpansionHints, GameMapLike, SalvageNode, SeepNode, TilePoint, UrbanDistrict } from './constants.js';
import { reconcileRoadEndsAndFragments } from './highwayRouter.js';
import { cutSeveredOverpass } from './networkPlanning.js';
import { buildMapBridges, buildMapViaducts } from './roadsAndUrban.js';
import { attachBridgeIdsToCrossings } from './worldGraph.js';

export interface RoadStageOptions {
  /** Tiles later stages must keep free (crystals, props). Bridge kiosks and the severed site are added. */
  usedTiles: Set<number>;
  hints: ExpansionHints;
  districts: readonly UrbanDistrict[];
  salvageNodes: readonly SalvageNode[];
  starterClusters: readonly TilePoint[];
  seepNodes: readonly SeepNode[];
  preserveElevation: boolean;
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
  if (map.worldGraph) attachBridgeIdsToCrossings(map.worldGraph, [...bridges, ...viaducts]);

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
}
