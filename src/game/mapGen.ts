/**
 * Deterministic 192x192 Skirmish Map Generator & 14-float Terrain Mesh Builder.
 * Right-handed Y-up: X = East, Y = Up, Z = South.
 * WORLD_SIZE = 384.0 (TILE_SIZE = 2.0).
 *
 * Biomes:
 *   0 = dirt (terracotta)
 *   1 = concrete (industrial base pads)
 *   2 = asphalt (highways / causeways / relay pads)
 *   3 = marsh (toxic swamp)
 *   4 = seep (glowing acid seep channels)
 *   5 = cliff (steep rocky ridges)
 *   6 = water (deep navigable coastal/canal water)
 *   7 = ford (shallow navigable crossing)
 *   8 = ramp (smooth driveable switchback ramp)
 */

import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, SeededRNG } from '../engine/math.js';
import {
  BIOME,
  TERRAIN_VERTEX_STRIDE,
  LEGACY_GEN_SIZE,
  MAPGEN_VERSION,
  DEFAULT_PRESET_MAP_SEED,
  EXPANSION_MAP_BY_ID,
  WAVE2_MAP_BY_ID,
  WAVE2_MAPS,
  WAVE2_MAP_CATALOG,
  MAP_SEEDS,
  LEGACY_2P_MAPS,
  deriveStablePropId,
  resolveMapSeed,
  getSpawnZoneBounds,
  computeStarterClusters,
  type CrystalTile,
  type ExplicitCoordEntry,
  type ExpansionHints,
  type GameMapLike,
  type MapFields,
  type MapLandUseZones,
  type MapProp,
  type ProceduralMapOptions,
  type SceneSite,
  type SeepNode,
  type SpawnPoint,
  type SalvageNode,
  type ZoneId,
} from './map/constants.js';
import { computeMapFields } from './map/fields.js';
import { assignLandUseZones } from './map/landUse.js';
import { resolveMapTheme, selectThemeSceneKits } from './map/mapThemes.js';
import { composeSceneKits } from './map/sceneComposer.js';
import { DEFAULT_SCENE_KITS } from './map/sceneKits/index.js';
import { buildCornerHeights, buildTerrainMesh, deformTerrainVertices } from './map/terrainMesh.js';
import { cleanAsphaltArtifacts, generateUrbanDistricts } from './map/roadsAndUrban.js';
import {
  routeInterCityHighways,
  paintDistrictStreetGrids,
  connectBasePadsToRoads,
  reconcileRoadEndsAndFragments,
} from './map/highwayRouter.js';
import {
  areBasesConnectedByPavedLinks,
  countPavedConnectedBases,
  createWorldGraph,
  findRoadLinksAtTile,
  queryWhereRoadGoes,
  type Crossing,
  type CrossingKind,
  type Link,
  type LinkClass,
  type Place,
  type PlaceKind,
  type RoadRouteInfo,
  type WorldGraph,
} from './map/worldGraph.js';
import {
  createMapObject,
  ensureCrystalPocketWalkable,
  stampSalvagePad,
  stampBaseZones,
  upsampleTerrainToMapSize,
  ensureMapConnectivity,
} from './map/terrainSculpting.js';
import {
  spreadSalvageNodes,
  rebalanceContestedSalvageNodes,
  seedCluster,
  populateScrapFields,
} from './map/resourcesAndObjectives.js';
import { attachExpansionFeatures } from './map/expansionFeatures.js';
import { populateRichProps } from './map/urbanProps.js';
import { assignSeededPlaceNames } from './map/placeNames.js';
import { runLegacyMapRecipe } from './map/legacyMaps.js';
import { generateProceduralMap } from './map/procedural.js';

export type {
  GameMapLike,
  ProceduralMapOptions,
  ExpansionHints,
  SpawnPoint,
  SeepNode,
  SalvageNode,
  CrystalTile,
  MapProp,
  WorldGraph,
  Place,
  Link,
  Crossing,
  PlaceKind,
  LinkClass,
  CrossingKind,
  RoadRouteInfo,
  MapFields,
  MapLandUseZones,
  SceneSite,
  ZoneId,
};

export {
  MAPGEN_VERSION,
  DEFAULT_PRESET_MAP_SEED,
  WAVE2_MAPS,
  WAVE2_MAP_CATALOG,
  BIOME,
  TERRAIN_VERTEX_STRIDE,
  deriveStablePropId,
  resolveMapSeed,
  getSpawnZoneBounds,
  generateProceduralMap,
  buildTerrainMesh,
  deformTerrainVertices,
  createWorldGraph,
  findRoadLinksAtTile,
  queryWhereRoadGoes,
  countPavedConnectedBases,
  areBasesConnectedByPavedLinks,
  assignSeededPlaceNames,
};

export function generateMap(
  mapId = 'rustbasin',
  customSeed?: number | string | ProceduralMapOptions,
  procOpts: ProceduralMapOptions | null = null
): GameMapLike {
  const extraOpts: ProceduralMapOptions | null =
    customSeed && typeof customSeed === 'object'
      ? customSeed
      : procOpts && typeof procOpts === 'object'
        ? procOpts
        : null;
  const previewOnly = !!extraOpts?.previewOnly;

  if (mapId === 'procedural') {
    const opts: ProceduralMapOptions = extraOpts ? { ...extraOpts } : {};
    if (customSeed !== undefined && typeof customSeed !== 'object') {
      opts.seed = customSeed;
    }
    return generateProceduralMap(opts);
  }

  const genStartMs = typeof performance !== 'undefined' ? performance.now() : 0;

  const id = MAP_SEEDS[mapId] ? mapId : 'rustbasin';
  const expansionMeta = EXPANSION_MAP_BY_ID[id] || WAVE2_MAP_BY_ID[id] || null;
  const isWave2 = !!WAVE2_MAP_BY_ID[id];
  const reqPlayers = [2, 3, 4, 6].includes(Number(extraOpts?.players))
    ? Number(extraOpts?.players)
    : expansionMeta?.players || null;
  const rawSeed = customSeed && typeof customSeed === 'object' ? customSeed.seed : customSeed;
  const seed = resolveMapSeed(id, rawSeed);
  const rng = new SeededRNG(seed);
  const isLegacy2P = LEGACY_2P_MAPS.has(id);

  const GEN_SIZE = LEGACY_GEN_SIZE;
  const recipe = runLegacyMapRecipe(id, seed, reqPlayers, GEN_SIZE);

  const N = MAP_SIZE * MAP_SIZE;
  const heights = new Float32Array(N);
  const biomes = new Uint8Array(N);
  const moisture = new Float32Array(N);
  const walkGrid = new Uint8Array(N);
  const buildGrid = new Uint8Array(N);

  upsampleTerrainToMapSize(
    GEN_SIZE,
    MAP_SIZE,
    {
      heights: recipe.genHeights,
      biomes: recipe.genBiomes,
      moisture: recipe.genMoisture,
      walkGrid: recipe.genWalkGrid,
      buildGrid: recipe.genBuildGrid,
    },
    { heights, biomes, moisture, walkGrid, buildGrid }
  );

  const SCALE = MAP_SIZE / GEN_SIZE;
  const scaleCoord = (v: number, pad = 2): number => clamp(Math.round(v * SCALE), pad, MAP_SIZE - pad - 1);
  const scalePairList = (list?: ExplicitCoordEntry[]): ExplicitCoordEntry[] | undefined =>
    Array.isArray(list) ? list.map(([x, z, ...rest]) => [scaleCoord(x, 4), scaleCoord(z, 4), ...rest]) : undefined;
  const scalePolylineList = (list?: Array<Array<[number, number]>>): Array<Array<[number, number]>> | undefined =>
    Array.isArray(list)
      ? list.map((poly) => poly.map(([x, z]): [number, number] => [scaleCoord(x, 2), scaleCoord(z, 2)]))
      : undefined;

  const spawns: SpawnPoint[] = recipe.spawns.map((s) => ({ ...s, tx: scaleCoord(s.tx, 12), tz: scaleCoord(s.tz, 12) }));
  const seepNodes: SeepNode[] = recipe.seepNodes.map((n) => ({
    ...n,
    tx: scaleCoord(n.tx, 4),
    tz: scaleCoord(n.tz, 4),
    reserve: n.reserve ?? 850,
    maxReserve: n.maxReserve ?? 850,
  }));
  const salvageNodes: SalvageNode[] = recipe.salvageNodes.map((n) => ({
    ...n,
    tx: scaleCoord(n.tx, 4),
    tz: scaleCoord(n.tz, 4),
  }));
  const initialCrystals: CrystalTile[] = [];
  const props: MapProp[] = [];
  const baseHeight = recipe.baseHeight;
  const theme = recipe.theme;
  const mapTheme = resolveMapTheme(id, theme);
  const preserveRoadElevation = recipe.preserveRoadElevation;

  const rawHints = recipe.expansionHints || {};
  const expansionHints: ExpansionHints = { ...rawHints };
  if (Array.isArray(rawHints.explicitBridges)) {
    expansionHints.explicitBridges = rawHints.explicitBridges.map(([ax, az, bx, bz, hw]) => [
      ax * SCALE,
      az * SCALE,
      bx * SCALE,
      bz * SCALE,
      (hw ?? 1.6) * SCALE,
    ]);
  }
  const scaledPresetRoads = scalePolylineList(recipe.presetRoads);
  if (scaledPresetRoads) {
    expansionHints.presetRoads = scaledPresetRoads;
  }
  const coordHintKeys = [
    'explicitRelics',
    'explicitVaults',
    'explicitMaglev',
    'explicitWaystations',
    'explicitGarrisons',
    'explicitSacred',
    'explicitStealthParks',
    'explicitGeoVents',
    'explicitCryoLeaks',
    'explicitTransformers',
  ] as const;
  for (const key of coordHintKeys) {
    const rawList = rawHints[key];
    if (Array.isArray(rawList)) {
      expansionHints[key] = scalePairList(rawList);
    }
  }

  const legacyClusterOff = Math.round(13 * SCALE);
  const starterClusters = isLegacy2P
    ? [
        { tx: spawns[0].tx + legacyClusterOff, tz: spawns[0].tz - legacyClusterOff },
        { tx: spawns[1].tx - legacyClusterOff, tz: spawns[1].tz + legacyClusterOff },
      ]
    : computeStarterClusters(spawns);

  if (!isLegacy2P && id !== 'shattered_causeway' && id !== 'orbital_graveyard') {
    spreadSalvageNodes(salvageNodes, {
      rng: new SeededRNG((seed ^ 0x517cc1b7) >>> 0),
      spawns,
      walkGrid,
      biomes,
      heights,
      seepNodes,
      starterClusters,
      minPeerDist: 36,
      minSpawnDist: 32,
    });
  }

  const districtRng = new SeededRNG((seed ^ 0x4b1d2e3f) >>> 0);
  const urbanDistricts = generateUrbanDistricts(
    { biomes, walkGrid, moisture, spawns, salvageNodes, theme },
    districtRng,
    0.8
  );

  // Route terrain-aware inter-city highways connecting districts & spawns, plus district-scoped street grids
  const highwayPlan = routeInterCityHighways({
    biomes,
    heights,
    walkGrid,
    buildGrid,
    moisture,
    spawns,
    districts: urbanDistricts,
    seepNodes,
    salvageNodes,
    starterClusters,
    roadHeight: preserveRoadElevation ? null : 0.12,
    seed,
    explicitBridges: expansionHints.explicitBridges,
    presetRoads: expansionHints.presetRoads,
    explicitVaults: expansionHints.explicitVaults,
  });
  if (highwayPlan.autoBridges.length > 0) {
    expansionHints.autoBridges = highwayPlan.autoBridges;
  }

  paintDistrictStreetGrids(
    biomes,
    heights,
    walkGrid,
    buildGrid,
    spawns,
    urbanDistricts,
    seepNodes,
    salvageNodes,
    starterClusters,
    preserveRoadElevation
  );
  cleanAsphaltArtifacts(biomes, walkGrid, MAP_SIZE);
  stampBaseZones(spawns, biomes, heights, walkGrid, buildGrid, moisture, baseHeight);

  if (!isLegacy2P) {
    for (const c of starterClusters) {
      const ch = heights[c.tz * MAP_SIZE + c.tx];
      ensureCrystalPocketWalkable(
        c.tx,
        c.tz,
        4.8 * SCALE,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        spawns,
        ch > 0.25 ? ch : 0.16
      );
    }
    for (const node of seepNodes) {
      const pocketH = heights[node.tz * MAP_SIZE + node.tx] > -0.2 ? heights[node.tz * MAP_SIZE + node.tx] : 0.16;
      ensureCrystalPocketWalkable(node.tx, node.tz, 4.2 * SCALE, biomes, heights, walkGrid, buildGrid, spawns, pocketH);
    }
  }

  ensureMapConnectivity({
    spawns,
    biomes,
    walkGrid,
    buildGrid,
    heights,
    moisture,
    size: MAP_SIZE,
    autoBridges: highwayPlan.autoBridges,
    tunnels: highwayPlan.tunnels,
  });
  if (highwayPlan.autoBridges.length > 0) {
    expansionHints.autoBridges = highwayPlan.autoBridges;
  }
  rebalanceContestedSalvageNodes({
    salvageNodes,
    spawns,
    biomes,
    heights,
    walkGrid,
    seepNodes,
    starterClusters,
    urbanDistricts,
    worldGraph: highwayPlan.worldGraph,
    autoBridges: [...(expansionHints.explicitBridges || []), ...(highwayPlan.autoBridges || [])],
  });
  for (let i = 0; i < salvageNodes.length; i++) {
    stampSalvagePad(salvageNodes[i], biomes, heights, walkGrid, buildGrid);
  }
  cleanAsphaltArtifacts(biomes, walkGrid, MAP_SIZE);
  connectBasePadsToRoads(
    biomes,
    heights,
    walkGrid,
    buildGrid,
    spawns,
    preserveRoadElevation,
    MAP_SIZE,
    starterClusters,
    seepNodes,
    salvageNodes
  );
  const edgePortals = highwayPlan.edgePortals;
  reconcileRoadEndsAndFragments({
    biomes,
    heights,
    walkGrid,
    buildGrid,
    spawns,
    districts: urbanDistricts,
    salvageNodes,
    starterClusters,
    seepNodes,
    edgePortals,
    tunnels: highwayPlan.tunnels,
    worldGraph: highwayPlan.worldGraph,
    preserveElevation: preserveRoadElevation,
    gridSize: MAP_SIZE,
  });

  const cornerHeights = buildCornerHeights(heights);
  const baseCornerHeights = new Float32Array(cornerHeights);
  const craterDepth = new Float32Array(N);

  const map = createMapObject({
    mapgenVersion: MAPGEN_VERSION,
    id,
    seed,
    theme,
    mapTheme,
    isProcedural: false,
    expansion: !!expansionMeta,
    wave2: isWave2,
    terrainFeatures: expansionMeta?.terrainFeatures ? { ...expansionMeta.terrainFeatures } : {},
    forceNight: Boolean(expansionMeta?.terrainFeatures?.forceNight || mapTheme.sky.lockNight),
    neonRain: Boolean(expansionMeta?.terrainFeatures?.neonRain || mapTheme.sky.weatherBias === 'neon_rain'),
    ionStormBias: expansionMeta?.terrainFeatures?.ionStormBias ?? mapTheme.sky.ionStormBias ?? null,
    size: MAP_SIZE,
    tileSize: TILE_SIZE,
    worldSize: WORLD_SIZE,
    heights,
    cornerHeights,
    baseCornerHeights,
    craterDepth,
    biomes,
    moisture,
    walkGrid,
    buildGrid,
    tiles: biomes,
    seepNodes,
    seeps: seepNodes,
    salvageNodes,
    initialCrystals,
    props,
    urbanDistricts,
    tunnels: highwayPlan.tunnels,
    edgePortals,
    worldGraph: highwayPlan.worldGraph,
    spawns,
  });

  // Seed initial starter bio-mineral fields right near base vistas + rich expansion blooms
  const used = new Set<number>();
  for (const s of salvageNodes) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        used.add((s.tz + dz) * MAP_SIZE + (s.tx + dx));
      }
    }
  }

  for (const c of starterClusters) {
    seedCluster(initialCrystals, used, map, c.tx, c.tz, 2.8, 1, 82, rng, { targetTiles: 12 });
  }

  for (const node of seepNodes) {
    const nodeVariant = node.variant ?? 0;
    const rad = clamp(nodeVariant === 2 ? 3.2 : 3.0, 2.8, 3.4);
    const baseAmt = nodeVariant >= 2 ? 80 : 76;
    const nodeVar = nodeVariant >= 2 ? nodeVariant : 2;
    const starCore = nodeVariant >= 2 ? 2 : 1;
    seedCluster(initialCrystals, used, map, node.tx, node.tz, rad, nodeVar, baseAmt, rng, {
      targetTiles: 16,
      starfireCore: starCore,
    });
  }

  const contestedScrapCount = spawns.length >= 6 ? 6 : spawns.length >= 3 ? 5 : 4;
  populateScrapFields(map, spawns, starterClusters, seepNodes, salvageNodes, used, rng, contestedScrapCount);

  attachExpansionFeatures(map, rng, used, expansionHints);
  reconcileRoadEndsAndFragments({
    biomes,
    heights,
    walkGrid,
    buildGrid,
    spawns,
    districts: urbanDistricts,
    salvageNodes,
    starterClusters,
    seepNodes,
    edgePortals: map.edgePortals,
    tunnels: map.tunnels,
    bridges: map.bridges,
    worldGraph: map.worldGraph,
    preserveElevation: true,
    gridSize: MAP_SIZE,
  });

  map.fields = computeMapFields(map);
  map.zones = assignLandUseZones(map, map.fields);
  if (previewOnly) {
    map.sceneSites = [];
    map.coverFields = [];
  } else {
    map.coverFields = [];
    composeSceneKits(map, selectThemeSceneKits(DEFAULT_SCENE_KITS, mapTheme));
  }

  const propStats = previewOnly ? { placementAttempts: 0, propsPlaced: 0 } : populateRichProps(map, used, rng);
  // Stage 11: Deterministic seeded place names across all worldGraph places & sceneSites
  assignSeededPlaceNames(map, seed);

  const generationMs = Math.max(0, (typeof performance !== 'undefined' ? performance.now() : 0) - genStartMs);
  map.generationMetrics = {
    generationMs: Math.round(generationMs * 1000) / 1000,
    routerNodeExpansions: highwayPlan.routerNodeExpansions,
    placementAttempts: propStats.placementAttempts,
    propsPlaced: map.props.length,
  };

  return map;
}
