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

import { TILE_SIZE, MAP_SIZE, clamp, SeededRNG } from '../engine/math.js';
import {
  BIOME,
  TERRAIN_VERTEX_STRIDE,
  LEGACY_GEN_SIZE,
  STARTER_SCRAP_ALLOY,
  CONTESTED_SCRAP_ALLOY,
  MAPGEN_VERSION,
  DEFAULT_PRESET_MAP_SEED,
  EXPANSION_MAP_BY_ID,
  WAVE2_MAP_BY_ID,
  WAVE2_MAPS,
  WAVE2_MAP_CATALOG,
  MAP_SEEDS,
  LEGACY_2P_MAPS,
  deriveStablePropId,
  propStageKey24,
  PROP_ID_STAGES,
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
  type TilePoint,
} from './map/constants.js';
import { resolveMapTheme } from './map/mapThemes.js';
import { SURVIVAL_MAP_BY_ID } from './map/presetsSurvival.js';
import { NOMAD_MAP_BY_ID } from './map/presetsNomad.js';
import { SIEGE_MAP_BY_ID } from './map/presetsSiege.js';
import { GAUNTLET_MAP_BY_ID, attachGauntletScript } from './map/presetsGauntlet.js';
import { COVER_FIELD_FAIRNESS_TOLERANCE } from './map/coverFields.js';
import { measureSpawnWalkToPoints } from './map/mapAudit.js';
import { emitCoverFields, runSceneStage } from './map/sceneComposer.js';
import {
  buildCornerHeights,
  buildTerrainMesh,
  deformTerrainVertices,
  resolveThemeGroundColors,
} from './map/terrainMesh.js';
import { cleanAsphaltArtifacts, generateUrbanDistricts } from './map/roadsAndUrban.js';
import { routeInterCityHighways, paintDistrictStreetGrids, type HighwayRouterResult } from './map/highwayRouter.js';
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
  placeContestedSalvageNodes,
  relaysOutsideContestedBandWithCosts,
  RELAY_REPICK_ROUNDS,
  snapshotRoadTerrain,
  seedCluster,
  populateScrapFields,
} from './map/resourcesAndObjectives.js';
import { attachExpansionFeatures } from './map/expansionFeatures.js';
import {
  allocateMapTileArrays,
  buildCoreMapSpatialFields,
  buildMapGenerationMetrics,
  finalizeRoadStage,
  markSalvageClearZones,
  runConnectedRoadPass,
  syncMapCornerHeights,
} from './map/roadStage.js';
import { populateRichProps } from './map/urbanProps.js';
import { placeHazardWarningBoards } from './map/hazardBoards.js';
import { assignSeededPlaceNames } from './map/placeNames.js';
import { runLegacyMapRecipe } from './map/legacyMaps.js';
import { generateProceduralMap } from './map/procedural.js';
import { applyTerrainElevation } from './map/elevation.js';
import { openPlateauRims, relayWalkTerrain, stampSpawnRidges } from './map/spawnRidges.js';
import {
  assertValidCampaignMapLayout,
  getCampaignMapSpec,
  isCampaignMap,
  isCampaignMapId,
  loadCampaignMap,
  validateCampaignMapLayout,
  type CampaignGameMap,
  type CampaignMapLoadOptions,
  type CampaignMapSpec,
  type CampaignMapValidationResult,
} from './map/campaign/index.js';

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
  CampaignGameMap,
  CampaignMapLoadOptions,
  CampaignMapSpec,
  CampaignMapValidationResult,
};

export {
  MAPGEN_VERSION,
  STARTER_SCRAP_ALLOY,
  CONTESTED_SCRAP_ALLOY,
  DEFAULT_PRESET_MAP_SEED,
  WAVE2_MAPS,
  WAVE2_MAP_CATALOG,
  BIOME,
  TERRAIN_VERTEX_STRIDE,
  deriveStablePropId,
  propStageKey24,
  PROP_ID_STAGES,
  resolveMapSeed,
  getSpawnZoneBounds,
  generateProceduralMap,
  buildTerrainMesh,
  deformTerrainVertices,
  resolveThemeGroundColors,
  createWorldGraph,
  findRoadLinksAtTile,
  queryWhereRoadGoes,
  countPavedConnectedBases,
  areBasesConnectedByPavedLinks,
  assignSeededPlaceNames,
  isCampaignMap,
  isCampaignMapId,
  getCampaignMapSpec,
  loadCampaignMap,
  validateCampaignMapLayout,
  assertValidCampaignMapLayout,
};

export function generateCampaignMap(
  specOrId: CampaignMapSpec | string,
  options?: CampaignMapLoadOptions
): CampaignGameMap {
  const spec = typeof specOrId === 'string' ? getCampaignMapSpec(specOrId) : specOrId;
  if (!spec) {
    throw new Error(`Unknown campaign map id "${String(specOrId)}".`);
  }
  return loadCampaignMap(spec, options);
}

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
  const graphOnly = !!extraOpts?.graphOnly;
  const previewOnly = graphOnly || !!extraOpts?.previewOnly;

  if (mapId === 'procedural') {
    const opts: ProceduralMapOptions = extraOpts ? { ...extraOpts } : {};
    if (customSeed !== undefined && typeof customSeed !== 'object') {
      opts.seed = customSeed;
    }
    return generateProceduralMap(opts);
  }

  const campaignSpec = globalThis.__MALFUTURE_NO_CAMPAIGN__ ? null : getCampaignMapSpec(mapId);
  if (campaignSpec) {
    const explicitSeed = customSeed && typeof customSeed === 'object' ? undefined : customSeed;
    return loadCampaignMap(campaignSpec, { seed: explicitSeed ?? extraOpts?.seed });
  }

  const id = MAP_SEEDS[mapId] ? mapId : 'rustbasin';
  const expansionMeta =
    EXPANSION_MAP_BY_ID[id] ||
    WAVE2_MAP_BY_ID[id] ||
    SURVIVAL_MAP_BY_ID[id] ||
    NOMAD_MAP_BY_ID[id] ||
    SIEGE_MAP_BY_ID[id] ||
    GAUNTLET_MAP_BY_ID[id] ||
    null;
  const isWave2 = !!WAVE2_MAP_BY_ID[id];
  const reqPlayers = [1, 2, 3, 4, 5, 6].includes(Number(extraOpts?.players))
    ? Number(extraOpts?.players)
    : expansionMeta?.players || null;
  // An options object carries a procedural seed, which a preset never reads (see resolveMapSeed).
  const explicitSeed = customSeed && typeof customSeed === 'object' ? undefined : customSeed;
  const seed = resolveMapSeed(id, explicitSeed, extraOpts?.seed);
  const rng = new SeededRNG(seed);
  const isLegacy2P = LEGACY_2P_MAPS.has(id);

  const GEN_SIZE = LEGACY_GEN_SIZE;
  const recipe = runLegacyMapRecipe(id, seed, reqPlayers, GEN_SIZE, { siegeSplit: extraOpts?.siegeSplit });

  const N = MAP_SIZE * MAP_SIZE;
  const { heights, biomes, moisture, walkGrid, buildGrid } = allocateMapTileArrays(MAP_SIZE);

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
  const roleSpawns = recipe.roleSpawns
    ? {
        defender: recipe.roleSpawns.defender.map((s) => ({
          ...s,
          tx: scaleCoord(s.tx, 12),
          tz: scaleCoord(s.tz, 12),
        })),
        attacker: recipe.roleSpawns.attacker.map((s) => ({
          ...s,
          tx: scaleCoord(s.tx, 12),
          tz: scaleCoord(s.tz, 12),
        })),
      }
    : undefined;
  const citadelBlueprint = recipe.citadelBlueprint
    ? {
        ...(recipe.citadelBlueprint.centerTx !== undefined
          ? { centerTx: scaleCoord(recipe.citadelBlueprint.centerTx, 4) }
          : {}),
        ...(recipe.citadelBlueprint.centerTz !== undefined
          ? { centerTz: scaleCoord(recipe.citadelBlueprint.centerTz, 4) }
          : {}),
        ...(recipe.citadelBlueprint.radius !== undefined
          ? { radius: Math.round(recipe.citadelBlueprint.radius * SCALE) }
          : {}),
        ...(Array.isArray(recipe.citadelBlueprint.structures)
          ? {
              structures: recipe.citadelBlueprint.structures.map((st) => ({
                ...st,
                ...(st.tx !== undefined ? { tx: scaleCoord(st.tx, 2) } : {}),
                ...(st.tz !== undefined ? { tz: scaleCoord(st.tz, 2) } : {}),
                ...(st.dx !== undefined ? { dx: Math.round(st.dx * SCALE) } : {}),
                ...(st.dz !== undefined ? { dz: Math.round(st.dz * SCALE) } : {}),
              })),
            }
          : {}),
      }
    : undefined;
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
  const oasisBasins = Array.isArray(recipe.oasisBasins)
    ? recipe.oasisBasins.map((b) => {
        const btx = scaleCoord(b.tx, 8);
        const btz = scaleCoord(b.tz, 8);
        return {
          id: b.id,
          tx: btx,
          tz: btz,
          x: (btx + 0.5) * TILE_SIZE,
          z: (btz + 0.5) * TILE_SIZE,
          radius: b.radius * SCALE,
        };
      })
    : undefined;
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
    'explicitLandmarks',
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
  const starterClusters = recipe.starterClusters?.length
    ? recipe.starterClusters.map((pt) => ({
        tx: Math.round(pt.tx * SCALE),
        tz: Math.round(pt.tz * SCALE),
      }))
    : isLegacy2P
      ? [
          { tx: spawns[0].tx + legacyClusterOff, tz: spawns[0].tz - legacyClusterOff },
          { tx: spawns[1].tx - legacyClusterOff, tz: spawns[1].tz + legacyClusterOff },
        ]
      : computeStarterClusters(spawns);

  if (
    !isLegacy2P &&
    !recipe.survival &&
    !recipe.siege &&
    !recipe.gauntlet &&
    id !== 'shattered_causeway' &&
    id !== 'orbital_graveyard'
  ) {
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

  // The road block: highways, street grids, base pads, relay pads, crystal pockets and connectivity.
  const runRoadBlock = (): HighwayRouterResult => {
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
    if (spawns.some((s) => s.height !== undefined)) {
      for (const s of spawns) {
        stampBaseZones([s], biomes, heights, walkGrid, buildGrid, moisture, s.height ?? baseHeight);
      }
    } else {
      stampBaseZones(spawns, biomes, heights, walkGrid, buildGrid, moisture, baseHeight);
    }

    for (let i = 0; i < salvageNodes.length; i++) {
      stampSalvagePad(salvageNodes[i], biomes, heights, walkGrid, buildGrid);
    }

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
        ensureCrystalPocketWalkable(
          node.tx,
          node.tz,
          4.2 * SCALE,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          spawns,
          pocketH
        );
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
    return highwayPlan;
  };

  // Phase 2b (#64): the relays move onto contested ground before the road network registers them, so
  // the network (relay places, tracks, pipeline feeders) is planned around their final tiles. A dry run
  // of the road stage gives the walk distances they are picked on; the terrain is then put back and the
  // road stage runs with the relays on their tiles. A relay that its own pad and roads pushed out of the
  // band is picked again on that terrain and the road stage runs again, up to RELAY_REPICK_ROUNDS times.
  const roadTerrain = { biomes, heights, walkGrid, buildGrid, moisture };
  const survivalStarterCount = recipe.survival ? Math.min(2, salvageNodes.length) : 0;
  const survivalMidRelayIndices =
    survivalStarterCount > 0 ? salvageNodes.map((_, i) => i).filter((i) => i >= survivalStarterCount) : undefined;
  const contestedRelays =
    !recipe.siege && !recipe.gauntlet && spawns.length >= 2 && salvageNodes.length > survivalStarterCount;
  const autoBridgesBefore = expansionHints.autoBridges;
  const restoreRoadTerrain = contestedRelays ? snapshotRoadTerrain(roadTerrain) : null;
  const runRoadStage = (): HighwayRouterResult =>
    runConnectedRoadPass(
      runRoadBlock,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      spawns,
      preserveRoadElevation,
      starterClusters,
      seepNodes,
      salvageNodes
    );
  const resetRoadStage = (): void => {
    restoreRoadTerrain?.();
    if (autoBridgesBefore) expansionHints.autoBridges = autoBridgesBefore;
    else delete expansionHints.autoBridges;
  };
  const relayTerrain = () => relayWalkTerrain(id, spawns, roadTerrain);
  const pickRelays = (
    repick: number[] | undefined = survivalMidRelayIndices,
    avoid?: TilePoint[],
    spawnCosts?: readonly Int32Array[]
  ): void =>
    placeContestedSalvageNodes({
      salvageNodes,
      spawns,
      ...relayTerrain(),
      seepNodes,
      starterClusters,
      urbanDistricts,
      autoBridges: [...(expansionHints.explicitBridges || []), ...(expansionHints.autoBridges || [])],
      repick,
      avoid,
      spawnCosts,
    });
  if (contestedRelays) {
    runRoadStage();
    pickRelays();
    resetRoadStage();
  }
  let highwayPlan = runRoadStage();
  if (contestedRelays) {
    const tried: TilePoint[] = [];
    for (let round = 0; round < RELAY_REPICK_ROUNDS; round++) {
      const { outside: rawOutside, costs } = relaysOutsideContestedBandWithCosts(salvageNodes, spawns, relayTerrain());
      const outside = survivalStarterCount > 0 ? rawOutside.filter((i) => i >= survivalStarterCount) : rawOutside;
      if (outside.length === 0) break;
      for (const i of outside) tried.push({ tx: salvageNodes[i].tx, tz: salvageNodes[i].tz });
      pickRelays(outside, tried, costs ?? undefined);
      resetRoadStage();
      highwayPlan = runRoadStage();
    }
  }
  const edgePortals = highwayPlan.edgePortals;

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
    survival: !!recipe.survival,
    ...(recipe.siege ? { siege: true } : {}),
    ...(recipe.gauntlet ? { gauntlet: true } : {}),
    ...(roleSpawns ? { roleSpawns } : {}),
    ...(citadelBlueprint ? { citadelBlueprint } : {}),
    terrainFeatures: expansionMeta?.terrainFeatures ? { ...expansionMeta.terrainFeatures } : {},
    forceNight: Boolean(expansionMeta?.terrainFeatures?.forceNight || mapTheme.sky.lockNight),
    neonRain: Boolean(expansionMeta?.terrainFeatures?.neonRain || mapTheme.sky.weatherBias === 'neon_rain'),
    ionStormBias: expansionMeta?.terrainFeatures?.ionStormBias ?? mapTheme.sky.ionStormBias ?? null,
    ...buildCoreMapSpatialFields({
      heights,
      cornerHeights,
      baseCornerHeights,
      craterDepth,
      biomes,
      moisture,
      walkGrid,
      buildGrid,
      seepNodes,
      salvageNodes,
      initialCrystals,
      props,
      urbanDistricts,
      highwayPlan,
      spawns,
    }),
    ...(oasisBasins ? { oasisBasins } : {}),
  });

  // Seed initial starter bio-mineral fields right near base vistas + rich expansion blooms
  const used = new Set<number>();
  markSalvageClearZones(salvageNodes, used);

  // Road stage: bridges, viaducts, the one road cleanup pass, the severed overpass and resource tracks, before any
  // crystal, anchor or prop is placed. Corner heights follow the final road terrain.
  const trackCounter = { expansions: 0 };
  finalizeRoadStage(map, {
    trackCounter,
    usedTiles: used,
    hints: expansionHints,
    districts: urbanDistricts,
    salvageNodes,
    starterClusters,
    seepNodes,
    preserveElevation: preserveRoadElevation,
  });
  syncMapCornerHeights(map, heights);

  let sceneStats = { sceneExpansions: 0, utilityExpansions: 0 };
  let propStats = { placementAttempts: 0, propsPlaced: 0 };
  if (!graphOnly) {
    for (const c of starterClusters) {
      seedCluster(initialCrystals, used, map, c.tx, c.tz, 2.8, 1, 580, rng, { targetTiles: 12 });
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
    populateScrapFields(
      map,
      spawns,
      starterClusters,
      seepNodes,
      salvageNodes,
      used,
      rng,
      contestedScrapCount,
      trackCounter
    );

    openPlateauRims(map, used);
    attachExpansionFeatures(map, rng, used, expansionHints);
    stampSpawnRidges(map, starterClusters, used);
    // Scene sites (terrain and graph, previews too), then the utility plan with the scene reservations
    // and taps (#45, #48), then scene props on match maps. The preview's terrain and graph match the match map's.
    sceneStats = runSceneStage(map, used, previewOnly);

    propStats = previewOnly ? { placementAttempts: 0, propsPlaced: 0 } : populateRichProps(map, used, rng);
    // Stage 11: Deterministic seeded place names across all worldGraph places & sceneSites
    assignSeededPlaceNames(map, seed);
    // Stage 12: a warning row beside each hazard still without a board (#100); no random numbers.
    if (!previewOnly) placeHazardWarningBoards(map, used);
    // Stage 13: cover fields (#112), once every prop stands: fair on the audit's own walk measure.
    if (!previewOnly)
      emitCoverFields(map, (hosts) => measureSpawnWalkToPoints(map, hosts), COVER_FIELD_FAIRNESS_TOLERANCE);
    if (recipe.gauntlet) {
      attachGauntletScript(map);
    }
  } else {
    applyTerrainElevation(map);
    assignSeededPlaceNames(map, seed);
    if (recipe.gauntlet) {
      attachGauntletScript(map);
    }
  }

  if (recipe.survival) {
    const recipePortals = (recipe.breachPortals ?? []).map((p) => ({
      ...p,
      tx: Math.round(p.tx * SCALE),
      tz: Math.round(p.tz * SCALE),
    }));
    const unmatched = [...recipePortals];
    map.breachPortals = edgePortals.map((ep, idx) => {
      let bestIdx = -1;
      let bestDist = Infinity;
      for (let i = 0; i < unmatched.length; i++) {
        const cand = unmatched[i];
        const d = Math.hypot(cand.tx - ep.tx, cand.tz - ep.tz);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      const matched = bestIdx >= 0 ? unmatched.splice(bestIdx, 1)[0] : undefined;
      return {
        id: matched?.id ?? `portal_${idx + 1}`,
        name: matched?.name ?? ep.label,
        tx: ep.tx,
        tz: ep.tz,
        x: ep.x,
        z: ep.z,
        sector: matched?.sector ?? ep.label,
        laneTag: matched?.laneTag ?? ep.id,
      };
    });
    for (const leftover of unmatched) {
      map.breachPortals.push({
        id: leftover.id,
        name: leftover.name,
        tx: leftover.tx,
        tz: leftover.tz,
        x: (leftover.tx + 0.5) * TILE_SIZE,
        z: (leftover.tz + 0.5) * TILE_SIZE,
        sector: leftover.sector,
        laneTag: leftover.laneTag,
      });
    }
  }
  map.generationMetrics = buildMapGenerationMetrics(highwayPlan, propStats, map.props.length, sceneStats, trackCounter);

  return map;
}
