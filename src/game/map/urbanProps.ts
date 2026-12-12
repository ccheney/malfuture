import { growDistrictStreets, STREET_STAGE } from './cityGrowth.js';
/**
 * Rich urban core skyscrapers, industrial complexes, bio-civic parks, street furniture, and frontier props.
 */

import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, type SeededRNG } from '../../engine/math.js';
import {
  BIOME,
  LEGACY_2P_MAPS,
  COLORED_URBAN_TYPES,
  STREET_FURNITURE_TYPES,
  MEGA_TOWERS,
  MEGA_MID_BLOCKS,
  MEGA_PLAZA_LANDMARKS,
  MEGA_STREET_ACCENTS,
  INDUSTRIAL_PROPS,
  INDUSTRIAL_ACCENTS,
  BIO_CIVIC_PROPS,
  BIO_CIVIC_ACCENTS,
  createBiomeAdjacency,
  minDistToSpawns,
  isInsideSpawnBuildZone,
  createStageRng,
  deriveStablePropId,
  KERB_PASSABLE_ACCENTS,
  type TilePoint,
  type MapProp,
  type UrbanDistrict,
  type GameMapLike,
} from './constants.js';
import { generateUrbanDistricts } from './roadsAndUrban.js';
import { getZoneAt } from './landUse.js';
import { getThemeNaturalSet, resolveRegionDistrictStyle } from './mapThemes.js';
import { buildDistrictTileIndexFromList } from './networkPlanning.js';
import {
  blockingFootprintTiles,
  buildLinkCoreMask,
  COLORED_WAVE6_PROP_TYPES,
  COLORED_WAVE7_PROP_TYPES,
  PASSABLE_OVERHEAD_PROPS,
  isWalkBlockingProp,
  type VignettePlacementContext,
} from './propPlacement.js';
import { computeKeptWalkPaths } from './fields.js';
import {
  placeDistrictSkirtsAndGateways,
  placeDistrictGateways,
  placeGraphBridgeProps,
  placePlannedUtilityProps,
  populateHighwayAndBridgeDressing,
} from './networkDressing.js';
import { frameExpansionFeatures } from './expansionFeatures.js';
import { maglevClearance } from './maglevClearance.js';
import { isCityBuildingProp } from '../../assets/propClassification.js';
import {
  SOLARPUNK_2X2_BLOCKING_PROPS,
  SOLARPUNK_BIO_CIVIC_ACCENTS,
  SOLARPUNK_BIO_CIVIC_PROPS,
  SOLARPUNK_COLORED_PROP_TYPES,
  SOLARPUNK_INDUSTRIAL_ACCENTS,
  SOLARPUNK_INDUSTRIAL_PROPS,
  SOLARPUNK_KERB_PASSABLE_ACCENTS,
  SOLARPUNK_MEGA_MID_BLOCKS,
  SOLARPUNK_MEGA_PLAZA_LANDMARKS,
  SOLARPUNK_MEGA_STREET_ACCENTS,
  SOLARPUNK_MEGA_TOWERS,
  SOLARPUNK_SAFE_1X1_FALLBACKS,
  SOLARPUNK_STREET_FURNITURE_TYPES,
  SOLARPUNK_URBAN_TREES,
  SOLARPUNK_UTILITY_PROP_MAP,
  isSolarpunkMap,
} from './solarpunkPools.js';

/** Tiles around an objective kit's site kept free of district props: its capture radius (#51). */
const OBJECTIVE_SITE_CLEAR_RADIUS = 3;

export interface PopulatePropsOptions {
  densityMult?: number;
  allowSparseDry?: boolean;
  /** Optional extra generation stage callback (used to test stage-independent prop ID stability). */
  extraStageBeforeVignettes?: (ctx: {
    addStageProp: (stage: string, type: string, tx: number, tz: number, yaw?: number, scale?: number) => MapProp | null;
  }) => void;
}

export interface PopulatePropsResult {
  placementAttempts: number;
  propsPlaced: number;
}

interface DistrictTileBucket {
  coreTiles: Array<[number, number]>;
  allTiles: Array<[number, number]>;
  curbTiles: Array<[number, number]>;
}

export function populateRichProps(
  map: GameMapLike,
  usedCrystals: Set<number>,
  rng: SeededRNG,
  propOpts: PopulatePropsOptions = {}
): PopulatePropsResult {
  const { biomes, walkGrid, spawns, salvageNodes, props } = map;
  const solarpunk = isSolarpunkMap(map);
  const densityMult = propOpts.densityMult ?? 0.8;
  const allowSparseDry = !!propOpts.allowSparseDry;
  const isLegacy2P = LEGACY_2P_MAPS.has(map.id) && densityMult >= 0.72 && !map.isProcedural;
  const scaleCount = (n: number): number => Math.max(2, Math.round(n * densityMult));
  const baseMaxPropCap = densityMult < 0.65 ? 2500 : densityMult > 0.95 ? 4600 : 4300;
  const maxPropCap = solarpunk ? Math.max(baseMaxPropCap, 9200) : baseMaxPropCap;
  const occupied = new Set<number>();
  // The prop stage repaints only DIRT tiles to CONCRETE (outpost and service pads), after the last
  // CONCRETE query, so the cached adjacency stays exact for every query below.
  const hasBiomeNear = createBiomeAdjacency(biomes);
  const propTileMap = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const crystalBuildingClearance = new Uint8Array(MAP_SIZE * MAP_SIZE);
  let placementAttempts = 0;

  // Respect any props and sceneSites already placed by earlier stages (e.g. composeSceneKits)
  const initialPropCount = props.length;
  for (let i = 0; i < initialPropCount; i++) {
    const t = map.worldToTile(props[i].x, props[i].z);
    const pIdx = t.tz * MAP_SIZE + t.tx;
    occupied.add(pIdx);
    propTileMap[pIdx] = 1;
  }
  const forEachRectTile = (
    cx: number,
    cz: number,
    hw: number,
    hh: number,
    visit: (tx: number, tz: number, dx: number, dz: number, idx: number) => void
  ): void => {
    for (let dz = -hh; dz <= hh; dz++) {
      const tz = cz + dz;
      if (tz < 0 || tz >= MAP_SIZE) continue;
      for (let dx = -hw; dx <= hw; dx++) {
        const tx = cx + dx;
        if (tx < 0 || tx >= MAP_SIZE) continue;
        visit(tx, tz, dx, dz, tz * MAP_SIZE + tx);
      }
    }
  };

  // A scenic site reserves its footprint (an odd-sized square centred on its tile). An objective kit frames
  // an objective that already reserves its anchor (below) and its own parts hold their tiles (above), so
  // it reserves only its clear capture disk (OBJECTIVE_SITE_CLEAR_RADIUS), not its whole framing square.
  if (Array.isArray(map.sceneSites)) {
    for (let i = 0; i < map.sceneSites.length; i++) {
      const site = map.sceneSites[i];
      const r2 = site.rule ? OBJECTIVE_SITE_CLEAR_RADIUS * OBJECTIVE_SITE_CLEAR_RADIUS : Infinity;
      const hw = site.rule ? OBJECTIVE_SITE_CLEAR_RADIUS : Math.max(1, Math.floor((site.footprint?.[0] ?? 3) * 0.5));
      const hh = site.rule ? OBJECTIVE_SITE_CLEAR_RADIUS : Math.max(1, Math.floor((site.footprint?.[1] ?? 3) * 0.5));
      forEachRectTile(site.tx, site.tz, hw, hh, (_tx, _tz, dx, dz, idx) => {
        if (dx * dx + dz * dz <= r2) occupied.add(idx);
      });
    }
  }

  // Reserve crystal rings (1-tile hard keepout + 2-tile tall-building clearance) and Seep Mother Node rings
  const initialCrystals = map.initialCrystals || [];
  for (let i = 0; i < initialCrystals.length; i++) {
    const c = initialCrystals[i];
    for (let dz = -2; dz <= 2; dz++) {
      const tz = c.tz + dz;
      if (tz < 0 || tz >= MAP_SIZE) continue;
      for (let dx = -2; dx <= 2; dx++) {
        const tx = c.tx + dx;
        if (tx < 0 || tx >= MAP_SIZE) continue;
        const d2 = dx * dx + dz * dz;
        const idx = tz * MAP_SIZE + tx;
        if (d2 <= 2) occupied.add(idx);
        if (d2 <= 5) crystalBuildingClearance[idx] = 1;
      }
    }
  }
  const seepNodes = map.seepNodes || [];
  for (let i = 0; i < seepNodes.length; i++) {
    const s = seepNodes[i];
    for (let dz = -4; dz <= 4; dz++) {
      const tz = s.tz + dz;
      if (tz < 0 || tz >= MAP_SIZE) continue;
      for (let dx = -4; dx <= 4; dx++) {
        const tx = s.tx + dx;
        if (tx < 0 || tx >= MAP_SIZE) continue;
        const d2 = dx * dx + dz * dz;
        const idx = tz * MAP_SIZE + tx;
        if (d2 <= 9) occupied.add(idx);
        if (d2 <= 16) crystalBuildingClearance[idx] = 1;
      }
    }
  }

  for (const s of salvageNodes) {
    forEachRectTile(s.tx, s.tz, 2, 2, (_tx, _tz, _dx, _dz, idx) => {
      occupied.add(idx);
    });
  }
  const scrapFields = map.scrapFields || [];
  for (let i = 0; i < scrapFields.length; i++) {
    const sf = scrapFields[i];
    forEachRectTile(sf.tx, sf.tz, 2, 2, (_tx, _tz, _dx, _dz, idx) => {
      occupied.add(idx);
      crystalBuildingClearance[idx] = 1;
    });
  }

  // Reserve clean clearance around expansion tactical anchors so urban props never overlap them.
  const anchorClearSet = new Set<number>();
  const markAnchorRadius = (targetSet: Set<number>, list: ReadonlyArray<TilePoint> | undefined, r: number): void => {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a || !Number.isFinite(a.tx) || !Number.isFinite(a.tz)) continue;
      for (let dz = -r; dz <= r; dz++) {
        const tz = a.tz + dz;
        if (tz < 0 || tz >= MAP_SIZE) continue;
        for (let dx = -r; dx <= r; dx++) {
          const tx = a.tx + dx;
          if (tx < 0 || tx >= MAP_SIZE) continue;
          targetSet.add(tz * MAP_SIZE + tx);
        }
      }
    }
  };
  const reserveTarget = map.expansion ? occupied : anchorClearSet;
  markAnchorRadius(reserveTarget, map.relicSpawns, 1);
  markAnchorRadius(reserveTarget, map.cacheSpawns, 1);
  markAnchorRadius(reserveTarget, map.vaultSpawns, 2);
  markAnchorRadius(reserveTarget, map.techLandmarks, 2);
  markAnchorRadius(reserveTarget, map.waystations, 2);
  markAnchorRadius(reserveTarget, map.garrisons, 2);
  markAnchorRadius(reserveTarget, map.sacredSites, 2);
  markAnchorRadius(reserveTarget, map.collapsibleChokes, 1);
  markAnchorRadius(reserveTarget, map.stealthParks, 2);
  markAnchorRadius(reserveTarget, map.geoVents, 1);
  markAnchorRadius(reserveTarget, map.cryoLeaks, 1);
  markAnchorRadius(reserveTarget, map.streetTransformers, 1);
  if (Array.isArray(map.bridges)) {
    for (let i = 0; i < map.bridges.length; i++) {
      const br = map.bridges[i];
      if (!br) continue;
      if (Number.isFinite(br.kioskTx) && Number.isFinite(br.kioskTz)) {
        markAnchorRadius(reserveTarget, [{ tx: br.kioskTx, tz: br.kioskTz }], 1);
      }
      if (Array.isArray(br.tiles)) {
        for (let j = 0; j < br.tiles.length; j++) {
          const t = br.tiles[j];
          if (t && Number.isFinite(t.tx) && Number.isFinite(t.tz)) {
            reserveTarget.add(t.tz * MAP_SIZE + t.tx);
          }
        }
      }
    }
  }

  const linkCoreMask = buildLinkCoreMask(map);
  let anchorLanesMask = map.fields?.anchorLanes;
  const canPlaceProp = (
    tx: number,
    tz: number,
    allowImpassable = false,
    allowSeep = false,
    allowNearCrystal = false
  ): boolean => {
    placementAttempts++;
    if (tx < 2 || tx >= MAP_SIZE - 2 || tz < 2 || tz >= MAP_SIZE - 2) return false;
    const idx = tz * MAP_SIZE + tx;
    if (occupied.has(idx) || anchorClearSet.has(idx)) return false;
    if (usedCrystals.has(idx)) return false;
    if (!allowNearCrystal && crystalBuildingClearance[idx]) return false;
    if (isInsideSpawnBuildZone(tx, tz, spawns)) return false;
    const b = biomes[idx];
    if (b === BIOME.ASPHALT || b === BIOME.CONCRETE || b === BIOME.WATER || b === BIOME.FORD || b === BIOME.RAMP)
      return false;
    if (!allowImpassable && hasBiomeNear(tx, tz, BIOME.RAMP, 2)) return false;
    if (!allowSeep && b === BIOME.SEEP) return false;
    if (!allowImpassable && walkGrid[idx] !== 1) return false;
    return true;
  };

  // Link lane clearance (#47): a blocking prop never stands on a link core (`buildLinkCoreMask`, which
  // takes in the kerb ring beside a road); a prop units pass through or under may, as on master, where
  // only asphalt is refused (`canPlaceProp`). On a kerb tile inside a district a refused blocking pick
  // gives way to a passable street accent, so the kerb keeps its dressing and the lane stays open.
  // The kept-clear walk paths (#64, #19, `fields.anchorLanes`) are kept clear of blocking props the same
  // way. The radius-2 `lanes` mask does not turn district buildings away: it covered so much of each
  // district that the buildings gave way to kerb accents.
  const blocksLane = (kind: string, tx: number, tz: number): boolean =>
    !PASSABLE_OVERHEAD_PROPS.has(kind) &&
    (linkCoreMask[tz * MAP_SIZE + tx] === 1 || anchorLanesMask?.[tz * MAP_SIZE + tx] === 1);
  const onKeptPath = (tx: number, tz: number): boolean => anchorLanesMask?.[tz * MAP_SIZE + tx] === 1;
  const kerbPool = solarpunk ? SOLARPUNK_KERB_PASSABLE_ACCENTS : KERB_PASSABLE_ACCENTS;
  const kerbAccent = (tx: number, tz: number): string => kerbPool[(tx * 7 + tz * 3) % kerbPool.length];
  const isStreetFurniture = (kind: string): boolean =>
    STREET_FURNITURE_TYPES.has(kind) || SOLARPUNK_STREET_FURNITURE_TYPES.has(kind);

  // Spatial hash for fast O(1) distance queries across props
  const cellSize = 10;
  const propBuckets = new Map<number, MapProp[]>();
  const bucketKey = (cx: number, cz: number): number => ((cx + 128) << 10) | (cz + 128);
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    const key = bucketKey(Math.floor(p.x / cellSize), Math.floor(p.z / cellSize));
    let bucket = propBuckets.get(key);
    if (!bucket) {
      bucket = [];
      propBuckets.set(key, bucket);
    }
    bucket.push(p);
  }

  // Reuse pre-computed urban districts (zoned before highways), or generate if omitted
  const districts =
    Array.isArray(map.urbanDistricts) && map.urbanDistricts.length > 0
      ? map.urbanDistricts
      : generateUrbanDistricts(map, rng, densityMult);
  const districtTileIndex = buildDistrictTileIndexFromList(districts, MAP_SIZE);

  const getCardinalRoadAdj = (tx: number, tz: number) => ({
    eRoad: tx + 1 < MAP_SIZE && biomes[tz * MAP_SIZE + tx + 1] === BIOME.ASPHALT,
    wRoad: tx - 1 >= 0 && biomes[tz * MAP_SIZE + tx - 1] === BIOME.ASPHALT,
    sRoad: tz + 1 < MAP_SIZE && biomes[(tz + 1) * MAP_SIZE + tx] === BIOME.ASPHALT,
    nRoad: tz - 1 >= 0 && biomes[(tz - 1) * MAP_SIZE + tx] === BIOME.ASPHALT,
  });

  // Exact cardinal alignment matching models.js local axes
  const getCardinalRoadYaw = (kind: string, tx: number, tz: number): number => {
    const { eRoad, wRoad, sRoad, nRoad } = getCardinalRoadAdj(tx, tz);
    if (kind === 'parkedCar' || kind === 'spSolarCargoTrike') {
      if (eRoad || wRoad) return eRoad ? 0 : Math.PI;
      if (nRoad || sRoad) return sRoad ? Math.PI * 0.5 : Math.PI * 1.5;
    } else {
      if (eRoad) return Math.PI * 0.5;
      if (wRoad) return Math.PI * 1.5;
      if (sRoad) return 0;
      if (nRoad) return Math.PI;
    }
    return rng.int(0, 3) * (Math.PI * 0.5);
  };

  let activeStage = 'scatter';
  const slotCounts = new Map<string, number>();

  const allocatePropId = (stage: string, tx: number, tz: number): number => {
    const tileIndex = tz * MAP_SIZE + tx;
    const slotKey = `${stage}:${tileIndex}`;
    const slot = slotCounts.get(slotKey) ?? 0;
    slotCounts.set(slotKey, slot + 1);
    return deriveStablePropId(stage, tileIndex, slot);
  };

  const addProp = (
    type: string,
    tx: number,
    tz: number,
    scaleMin: number,
    scaleMax: number,
    yawOverride: number | null = null,
    jitter = 0.32,
    stageOverride?: string,
    stageRng?: SeededRNG
  ): MapProp => {
    const stage = stageOverride || activeStage;
    const r = stageRng ?? rng;
    const idx = tz * MAP_SIZE + tx;
    occupied.add(idx);
    propTileMap[idx] = 1;
    const { x, z } = map.tileToWorld(tx, tz);
    const wx = clamp(x + (jitter > 0 ? r.range(-jitter, jitter) : 0), 2.5, WORLD_SIZE - 2.5);
    const wz = clamp(z + (jitter > 0 ? r.range(-jitter, jitter) : 0), 2.5, WORLD_SIZE - 2.5);
    const wy = map.getHeightAtWorld(wx, wz);
    const dIdx = districtTileIndex[idx];
    const districtBias = resolveRegionDistrictStyle(map, dIdx, tx, tz, MAP_SIZE);
    const isColored =
      COLORED_URBAN_TYPES.has(type) ||
      COLORED_WAVE6_PROP_TYPES.has(type) ||
      COLORED_WAVE7_PROP_TYPES.has(type) ||
      SOLARPUNK_COLORED_PROP_TYPES.has(type);
    let colorStyle = -1;
    if (isColored) {
      // Draw as before so the stage stream stays aligned; a theme with district styles keeps its region style.
      const keepBias = r.next() < (dIdx >= 0 ? 0.62 : 0.42);
      const randomStyle = keepBias ? districtBias : r.int(0, 9);
      colorStyle = map.mapTheme?.districtStyles?.length ? districtBias : randomStyle;
    }
    const prop: MapProp = {
      id: allocatePropId(stage, tx, tz),
      stage,
      type,
      x: wx,
      y: wy,
      z: wz,
      yaw: yawOverride !== null ? yawOverride : r.range(0, Math.PI * 2),
      scale: r.range(scaleMin, scaleMax),
      colorStyle,
    };
    props.push(prop);
    const cx = Math.floor(wx / cellSize);
    const cz = Math.floor(wz / cellSize);
    const key = bucketKey(cx, cz);
    let bucket = propBuckets.get(key);
    if (!bucket) {
      bucket = [];
      propBuckets.set(key, bucket);
    }
    bucket.push(prop);
    return prop;
  };

  // Reserve a tight 3-tile ring around Salvage Relays for clean capture
  for (const s of salvageNodes) {
    forEachRectTile(s.tx, s.tz, 3, 3, (_tx, _tz, _dx, _dz, idx) => {
      occupied.add(idx);
    });
  }

  const outerRidgeTiles: Array<[number, number]> = [];
  const cliffSlopeTiles: Array<[number, number]> = [];
  const cliffRimTiles: Array<[number, number]> = [];
  const riverbankTiles: Array<[number, number]> = [];
  const marshTiles: Array<[number, number]> = [];
  const seepTiles: Array<[number, number]> = [];
  const curbTiles: Array<[number, number]> = [];
  const roadsideTiles: Array<[number, number]> = [];
  const baseRimTiles: Array<[number, number]> = [];
  const dirtScatterTiles: Array<[number, number]> = [];

  const districtTileBuckets: DistrictTileBucket[] = districts.map(() => ({
    coreTiles: [],
    allTiles: [],
    curbTiles: [],
  }));

  for (let tz = 2; tz < MAP_SIZE - 2; tz++) {
    for (let tx = 2; tx < MAP_SIZE - 2; tx++) {
      const idx = tz * MAP_SIZE + tx;
      if (usedCrystals.has(idx) || occupied.has(idx) || isInsideSpawnBuildZone(tx, tz, spawns)) continue;
      const b = biomes[idx];
      if (b === BIOME.ASPHALT || b === BIOME.CONCRETE || b === BIOME.WATER || b === BIOME.FORD || b === BIOME.RAMP)
        continue;
      if (b === BIOME.SEEP) {
        seepTiles.push([tx, tz]);
        continue;
      }

      const dIdx = districtTileIndex[idx];
      const adjAsphalt = hasBiomeNear(tx, tz, BIOME.ASPHALT, 1);

      if (dIdx >= 0) {
        const d = districts[dIdx];
        const bucket = districtTileBuckets[dIdx];
        if (walkGrid[idx] === 1 && (b === BIOME.DIRT || b === BIOME.MARSH)) {
          bucket.allTiles.push([tx, tz]);
          if (Math.hypot(tx - d.cx, tz - d.cz) <= d.radius * 0.62) {
            bucket.coreTiles.push([tx, tz]);
          }
          if (adjAsphalt) {
            bucket.curbTiles.push([tx, tz]);
          }
        }
        if (b === BIOME.MARSH && walkGrid[idx] === 1) {
          marshTiles.push([tx, tz]);
        }
        continue;
      }

      // Frontier / open tactical battlefield tiles (strictly outside all condensed districts)
      const dSpawn = minDistToSpawns(tx, tz, spawns);
      const isOuterEdge = tx <= 10 || tx >= MAP_SIZE - 11 || tz <= 10 || tz >= MAP_SIZE - 11;
      const isCorner = (tx <= 22 && tz <= 22) || (tx >= MAP_SIZE - 23 && tz >= MAP_SIZE - 23);
      const nearCliff = hasBiomeNear(tx, tz, BIOME.CLIFF, 2);
      const nearSeep = hasBiomeNear(tx, tz, BIOME.SEEP, 2) || hasBiomeNear(tx, tz, BIOME.WATER, 2);
      const nearMarsh = hasBiomeNear(tx, tz, BIOME.MARSH, 2);
      const nearAsphalt = adjAsphalt || hasBiomeNear(tx, tz, BIOME.ASPHALT, 2);
      const nearConcrete = hasBiomeNear(tx, tz, BIOME.CONCRETE, 4);

      if (b === BIOME.CLIFF) {
        cliffSlopeTiles.push([tx, tz]);
        if (isOuterEdge || isCorner) outerRidgeTiles.push([tx, tz]);
      } else {
        if ((isOuterEdge || isCorner) && dSpawn > 16) outerRidgeTiles.push([tx, tz]);
        if (nearCliff) cliffRimTiles.push([tx, tz]);
        if (nearSeep || (nearMarsh && b !== BIOME.MARSH)) riverbankTiles.push([tx, tz]);
        if (b === BIOME.MARSH) marshTiles.push([tx, tz]);
        if (adjAsphalt && walkGrid[idx] === 1) {
          curbTiles.push([tx, tz]);
        }
        if (nearAsphalt) {
          roadsideTiles.push([tx, tz]);
        }
        if ((nearConcrete || (dSpawn >= 12 && dSpawn <= 24)) && walkGrid[idx] === 1) {
          baseRimTiles.push([tx, tz]);
        }
        if (b === BIOME.DIRT && walkGrid[idx] === 1) {
          dirtScatterTiles.push([tx, tz]);
        }
      }
    }
  }

  const shuffle = <T>(arr: T[]): void => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
  };

  shuffle(outerRidgeTiles);
  shuffle(cliffSlopeTiles);
  shuffle(cliffRimTiles);
  shuffle(riverbankTiles);
  shuffle(marshTiles);
  shuffle(seepTiles);
  shuffle(curbTiles);
  shuffle(roadsideTiles);
  shuffle(baseRimTiles);
  shuffle(dirtScatterTiles);
  for (const b of districtTileBuckets) {
    shuffle(b.coreTiles);
    shuffle(b.allTiles);
    shuffle(b.curbTiles);
  }

  // Planned utility dressing goes down before any other stage places a prop, at the sites the graph
  // stage chose (#45), after the tile pools are built and shuffled. The network stages draw jitter,
  // scale and colour from their own streams (#21), so a pylon more or fewer changes no other stage's
  // random draws; it only takes its own tile.
  const networkBridgesRng = createStageRng(map.seed, 'network_bridges');
  const networkUtilityRng = createStageRng(map.seed, 'network_utility');
  if (map.utilityPlan) {
    placePlannedUtilityProps(map, map.utilityPlan, (site, stage, scaleMin, scaleMax) =>
      addProp(
        solarpunk ? SOLARPUNK_UTILITY_PROP_MAP[site.type] : site.type,
        site.tx,
        site.tz,
        scaleMin,
        scaleMax,
        site.yaw,
        0.04,
        stage,
        stage === 'network_bridges' ? networkBridgesRng : networkUtilityRng
      )
    );
  }
  // Prop budgets below count props from the first district stage on, as before planned props existed.
  const plannedPropCount = props.length;

  // Kept-clear walk paths (#19, #64) drawn again on the walk grid as the district stages find it: with
  // the scene and network props that already stand taken out, so the path kept clear is the route units
  // take around them (a pipe bridge on the bare-terrain path sends the walk round it).
  if (anchorLanesMask && map.fields) {
    const blocked = new Uint8Array(MAP_SIZE * MAP_SIZE);
    for (const p of props) {
      if (!isWalkBlockingProp(p.type)) continue;
      const t = map.worldToTile(p.x, p.z);
      for (const idx of blockingFootprintTiles(p.type, t.tx, t.tz, MAP_SIZE)) blocked[idx] = 1;
    }
    anchorLanesMask = computeKeptWalkPaths(map as Parameters<typeof computeKeptWalkPaths>[0], blocked);
    map.fields.anchorLanes = anchorLanesMask;
  }

  /** No prop (of `type`, or of any type in the set) within `minDist` world units of the tile centre. */
  const farEnough = (type: string | ReadonlySet<string> | null, tx: number, tz: number, minDist: number): boolean => {
    const wx = (tx + 0.5) * TILE_SIZE;
    const wz = (tz + 0.5) * TILE_SIZE;
    const cx = Math.floor(wx / cellSize);
    const cz = Math.floor(wz / cellSize);
    const range = Math.ceil(minDist / cellSize);
    for (let dz = -range; dz <= range; dz++) {
      for (let dx = -range; dx <= range; dx++) {
        const bucket = propBuckets.get(bucketKey(cx + dx, cz + dz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const p = bucket[i];
          if (type !== null && (typeof type === 'string' ? p.type !== type : !type.has(p.type))) continue;
          if (Math.abs(p.x - wx) < minDist && Math.hypot(p.x - wx, p.z - wz) < minDist) return false;
        }
      }
    }
    return true;
  };

  // Clean 2-tile walkable cross-alleys inside dense districts so units path smoothly
  const isTacticalAvenue = (tx: number, tz: number): boolean => (tx + 10) % 20 < 2 || (tz + 10) % 20 < 2;
  const getDistrictBlockYaw = (kind: string, tx: number, tz: number): number => {
    const { eRoad, wRoad, sRoad, nRoad } = getCardinalRoadAdj(tx, tz);
    if (eRoad || wRoad || nRoad || sRoad) return getCardinalRoadYaw(kind, tx, tz);
    return ((tx + tz) & 3) * (Math.PI * 0.5);
  };

  // 1. Seed condensed district signature cores & ensure functional diversity inside every district
  const seedFromDistrictList = (
    bucket: DistrictTileBucket,
    typeList: readonly string[],
    minDist: number,
    minScale: number,
    maxScale: number,
    allowImpassable = false
  ): void => {
    const tiles = bucket.coreTiles.length > 0 ? bucket.coreTiles : bucket.allTiles;
    let cursor = 0;
    for (let tIdx = 0; tIdx < typeList.length && props.length < maxPropCap; tIdx++) {
      const kind = typeList[tIdx];
      const isFurn = isStreetFurniture(kind);
      let placed = false;
      for (let tries = 0; tries < tiles.length && !placed; tries++) {
        const [tx, tz] = tiles[(cursor + tries) % tiles.length];
        if (!isFurn && isTacticalAvenue(tx, tz)) continue;
        if (!canPlaceProp(tx, tz, allowImpassable, false, isFurn)) continue;
        if (blocksLane(kind, tx, tz)) continue;
        if (!farEnough(null, tx, tz, minDist)) continue;
        const yaw = getDistrictBlockYaw(kind, tx, tz);
        addProp(kind, tx, tz, minScale, maxScale, yaw);
        cursor = (cursor + tries + 1) % Math.max(1, tiles.length);
        placed = true;
      }
    }
  };

  const megaPlazaPool = solarpunk ? SOLARPUNK_MEGA_PLAZA_LANDMARKS : MEGA_PLAZA_LANDMARKS;
  const megaTowerPool = solarpunk ? SOLARPUNK_MEGA_TOWERS : MEGA_TOWERS;
  const megaMidPool = solarpunk ? SOLARPUNK_MEGA_MID_BLOCKS : MEGA_MID_BLOCKS;
  const megaStreetPool = solarpunk ? SOLARPUNK_MEGA_STREET_ACCENTS : MEGA_STREET_ACCENTS;
  const indPropPool = solarpunk ? SOLARPUNK_INDUSTRIAL_PROPS : INDUSTRIAL_PROPS;
  const indAccentPool = solarpunk ? SOLARPUNK_INDUSTRIAL_ACCENTS : INDUSTRIAL_ACCENTS;
  const bioPropPool = solarpunk ? SOLARPUNK_BIO_CIVIC_PROPS : BIO_CIVIC_PROPS;
  const bioAccentPool = solarpunk ? SOLARPUNK_BIO_CIVIC_ACCENTS : BIO_CIVIC_ACCENTS;

  for (let di = 0; di < districts.length; di++) {
    const d = districts[di];
    const bucket = districtTileBuckets[di];
    if (bucket.allTiles.length === 0) continue;

    activeStage = 'district_core';
    if (d.kind === 'megacity_core') {
      seedFromDistrictList(bucket, megaPlazaPool, 3.6, 1.02, 1.32, false);
      seedFromDistrictList(bucket, megaTowerPool, 3.2, 1.08, 1.54, false);
      seedFromDistrictList(bucket, megaMidPool, 3.0, 1.0, 1.42, false);
    } else if (d.kind === 'industrial_hub') {
      seedFromDistrictList(bucket, indPropPool, 3.2, 1.0, 1.36, false);
      seedFromDistrictList(bucket, indAccentPool, 3.0, 0.94, 1.24, false);
    } else {
      seedFromDistrictList(bucket, bioPropPool, 3.2, 0.98, 1.34, false);
      seedFromDistrictList(bucket, bioAccentPool, 3.0, 0.94, 1.22, false);
    }

    // Curb street furniture lining roads inside each district
    activeStage = 'district_curb';
    const curbTarget = Math.round((d.kind === 'megacity_core' ? 36 : 22) * densityMult);
    let curbCount = 0;
    for (let i = 0; i < bucket.curbTiles.length && curbCount < curbTarget && props.length < maxPropCap; i++) {
      const [tx, tz] = bucket.curbTiles[i];
      if (!canPlaceProp(tx, tz, false, false, true)) continue;
      if (!farEnough(null, tx, tz, 3.1)) continue;
      const streetKind =
        d.kind === 'megacity_core'
          ? megaStreetPool[i % megaStreetPool.length]
          : solarpunk
            ? i % 3 === 0
              ? 'spArtNouveauLamp'
              : i % 3 === 1
                ? 'spPergolaBench'
                : 'spSolarCargoTrike'
            : i % 3 === 0
              ? 'streetLamp'
              : i % 3 === 1
                ? 'cyberFence'
                : 'parkedCar';
      // A kerb tile on a kept-clear walk path takes no dressing; the kerb walk moves on (#19). A blocking
      // pick on a link core gives way to a passable accent, as before.
      if (!PASSABLE_OVERHEAD_PROPS.has(streetKind) && onKeptPath(tx, tz)) continue;
      const kind = blocksLane(streetKind, tx, tz) ? kerbAccent(tx, tz) : streetKind;
      const isFurn = isStreetFurniture(kind);
      addProp(kind, tx, tz, 0.92, 1.15, isFurn ? getCardinalRoadYaw(kind, tx, tz) : null);
      curbCount++;
    }
  }

  // 2. Super-Dense Condensed District Lot-Grid Infill (ONLY inside map.urbanDistricts!)
  const hasPropInBox = (x0: number, z0: number, x1: number, z1: number): boolean => {
    const cx0 = Math.max(0, x0);
    const cz0 = Math.max(0, z0);
    const cx1 = Math.min(MAP_SIZE - 1, x1);
    const cz1 = Math.min(MAP_SIZE - 1, z1);
    for (let z = cz0; z <= cz1; z++) {
      const row = z * MAP_SIZE;
      for (let x = cx0; x <= cx1; x++) {
        if (propTileMap[row + x]) return true;
      }
    }
    return false;
  };

  const FOOTPRINT_2X2_TYPES = new Set([
    'megaplexBlock',
    'skylineCitadel',
    'urbanCanopyBlock',
    'pyramidZiggurat',
    'holoMall',
    'skybridgeTwin',
    'corpPyramid',
    ...SOLARPUNK_2X2_BLOCKING_PROPS,
  ]);
  const SAFE_1X1_DISTRICT_FALLBACKS = solarpunk
    ? SOLARPUNK_SAFE_1X1_FALLBACKS
    : ['habBlock', 'ramenArcade', 'transitArcade', 'cyberSpire', 'arcologyBlock'];
  const indRoadsideFurn = solarpunk
    ? ['spArtNouveauLamp', 'spPergolaBench', 'spSolarCargoTrike']
    : ['streetLamp', 'cyberFence', 'parkedCar'];
  const bioRoadsideFurn = solarpunk
    ? ['spArtNouveauLamp', 'spPergolaBench', 'spSolarCanopyArray', 'spTerracedPlanter']
    : ['streetLamp', 'cyberFence', 'solarMarketCanopy', 'transitHubPavilion'];

  const pickDistrictProp = (
    district: UrbanDistrict,
    tx: number,
    tz: number
  ): { kind: string; minS: number; maxS: number; yaw: number | null } => {
    const distRatio = Math.hypot(tx - district.cx, tz - district.cz) / Math.max(1, district.radius);
    const adjAsphalt = hasBiomeNear(tx, tz, BIOME.ASPHALT, 1);
    const roll = rng.next();

    const clampFootprint = (spec: {
      kind: string;
      minS: number;
      maxS: number;
      yaw: number | null;
    }): { kind: string; minS: number; maxS: number; yaw: number | null } => {
      if (adjAsphalt && FOOTPRINT_2X2_TYPES.has(spec.kind)) {
        const fk = SAFE_1X1_DISTRICT_FALLBACKS[rng.int(0, SAFE_1X1_DISTRICT_FALLBACKS.length - 1)];
        return { kind: fk, minS: 0.94, maxS: 1.28, yaw: getDistrictBlockYaw(fk, tx, tz) };
      }
      return spec;
    };

    if (district.kind === 'megacity_core') {
      if (adjAsphalt && roll < 0.24) {
        const fk = megaStreetPool[rng.int(0, megaStreetPool.length - 1)];
        return { kind: fk, minS: 0.92, maxS: 1.18, yaw: getDistrictBlockYaw(fk, tx, tz) };
      }
      if (solarpunk && roll > 0.74) {
        const tk = SOLARPUNK_URBAN_TREES[rng.int(0, SOLARPUNK_URBAN_TREES.length - 1)];
        return { kind: tk, minS: 1.12, maxS: 1.62, yaw: null };
      }
      if (distRatio < 0.56) {
        if (roll < 0.16) {
          const pk = megaPlazaPool[rng.int(0, megaPlazaPool.length - 1)];
          return clampFootprint({ kind: pk, minS: 1.02, maxS: 1.34, yaw: getDistrictBlockYaw(pk, tx, tz) });
        }
        const tk = megaTowerPool[rng.int(0, megaTowerPool.length - 1)];
        return clampFootprint({ kind: tk, minS: 1.06, maxS: 1.56, yaw: getDistrictBlockYaw(tk, tx, tz) });
      }
      if (roll < 0.52) {
        const tk = megaTowerPool[rng.int(0, megaTowerPool.length - 1)];
        return clampFootprint({ kind: tk, minS: 0.98, maxS: 1.44, yaw: getDistrictBlockYaw(tk, tx, tz) });
      }
      const mk = megaMidPool[rng.int(0, megaMidPool.length - 1)];
      return clampFootprint({ kind: mk, minS: 0.96, maxS: 1.38, yaw: getDistrictBlockYaw(mk, tx, tz) });
    }

    if (district.kind === 'industrial_hub') {
      if (adjAsphalt && roll < 0.2) {
        const fk = indRoadsideFurn[rng.int(0, indRoadsideFurn.length - 1)];
        return { kind: fk, minS: 0.92, maxS: 1.14, yaw: getCardinalRoadYaw(fk, tx, tz) };
      }
      if (solarpunk && roll > 0.78) {
        const tk = SOLARPUNK_URBAN_TREES[rng.int(0, SOLARPUNK_URBAN_TREES.length - 1)];
        return { kind: tk, minS: 1.1, maxS: 1.58, yaw: null };
      }
      if (roll < 0.85) {
        const ik = indPropPool[rng.int(0, indPropPool.length - 1)];
        return clampFootprint({ kind: ik, minS: 0.96, maxS: 1.36, yaw: getDistrictBlockYaw(ik, tx, tz) });
      }
      const ak = indAccentPool[rng.int(0, indAccentPool.length - 1)];
      return clampFootprint({ kind: ak, minS: 0.92, maxS: 1.24, yaw: getDistrictBlockYaw(ak, tx, tz) });
    }

    // bio_civic
    if (adjAsphalt && roll < 0.18) {
      const fk = bioRoadsideFurn[rng.int(0, bioRoadsideFurn.length - 1)];
      return { kind: fk, minS: 0.92, maxS: 1.18, yaw: getDistrictBlockYaw(fk, tx, tz) };
    }
    if (solarpunk && roll > 0.62) {
      const tk = SOLARPUNK_URBAN_TREES[rng.int(0, SOLARPUNK_URBAN_TREES.length - 1)];
      return { kind: tk, minS: 1.16, maxS: 1.68, yaw: null };
    }
    if (roll < 0.84) {
      const bk = bioPropPool[rng.int(0, bioPropPool.length - 1)];
      return clampFootprint({ kind: bk, minS: 0.94, maxS: 1.36, yaw: getDistrictBlockYaw(bk, tx, tz) });
    }
    const ak = bioAccentPool[rng.int(0, bioAccentPool.length - 1)];
    return clampFootprint({ kind: ak, minS: 0.92, maxS: 1.22, yaw: getDistrictBlockYaw(ak, tx, tz) });
  };

  const baseDistrictBudget = Math.min(
    Math.round(baseMaxPropCap * 0.67),
    densityMult < 0.65 ? 1450 : densityMult > 0.95 ? 3050 : 2750
  );
  const districtBudget = solarpunk ? Math.round(baseDistrictBudget * 0.88) : baseDistrictBudget;

  const lotStride = densityMult < 0.65 ? 3 : 2;
  const lotMinDist = densityMult < 0.65 ? 3.2 : densityMult > 0.95 ? 1.98 : 2.15;
  const lotCoords: Array<[number, number, number]> = [];
  for (let di = 0; di < districts.length; di++) {
    const d = districts[di];
    const x0 = Math.max(3, d.cx - d.radius);
    const x1 = Math.min(MAP_SIZE - 4, d.cx + d.radius);
    const z0 = Math.max(3, d.cz - d.radius);
    const z1 = Math.min(MAP_SIZE - 4, d.cz + d.radius);
    for (let gz = z0; gz <= z1; gz += lotStride) {
      for (let gx = x0; gx <= x1; gx += lotStride) {
        if ((gx - d.cx) ** 2 + (gz - d.cz) ** 2 <= d.radius * d.radius) {
          lotCoords.push([gx, gz, di]);
        }
      }
    }
  }
  shuffle(lotCoords);

  // Kept-clear walk paths (#19, #64): a district building turned away from a path tile moves to the
  // nearest free tile of its own district off the paths, searched ring by ring out to RELOCATE_RADIUS,
  // at RELOCATE_SPACING of its pass's own spacing. It is placed at once, so it crowds later picks as it
  // would have on the path.
  const RELOCATE_RADIUS = 8;
  const RELOCATE_SPACING = 0.75;
  type DistrictSpec = { kind: string; minS: number; maxS: number; yaw: number | null };
  const placeOffPath = (ox: number, oz: number, di: number, minDist: number, spec: DistrictSpec): boolean => {
    for (let r = 1; r <= RELOCATE_RADIUS; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const tx = ox + dx;
          const tz = oz + dz;
          if (tx < 0 || tz < 0 || tx >= MAP_SIZE || tz >= MAP_SIZE) continue;
          if (districtTileIndex[tz * MAP_SIZE + tx] !== di || onKeptPath(tx, tz)) continue;
          if (!farEnough(null, tx, tz, minDist) || isTacticalAvenue(tx, tz)) continue;
          if (!canPlaceProp(tx, tz, false, false)) continue;
          // The same building moves: a 2x2 block that would land beside asphalt is the one case that
          // is not moved there, as `pickDistrictProp` never puts one beside asphalt.
          if (FOOTPRINT_2X2_TYPES.has(spec.kind) && hasBiomeNear(tx, tz, BIOME.ASPHALT, 1)) continue;
          if (blocksLane(spec.kind, tx, tz)) continue;
          const yaw =
            spec.yaw === null
              ? null
              : isStreetFurniture(spec.kind)
                ? getCardinalRoadYaw(spec.kind, tx, tz)
                : getDistrictBlockYaw(spec.kind, tx, tz);
          addProp(spec.kind, tx, tz, spec.minS, spec.maxS, yaw);
          return true;
        }
      }
    }
    return false;
  };

  activeStage = 'district_lot';
  const span = lotStride - 1;
  for (let i = 0; i < lotCoords.length && props.length - plannedPropCount < districtBudget; i++) {
    const [gx, gz, di] = lotCoords[i];
    if (hasPropInBox(gx, gz, gx + span, gz + span)) continue;

    const cands: Array<[number, number]> = [];
    for (let dz = 0; dz <= span; dz++) {
      for (let dx = 0; dx <= span; dx++) {
        const tx = gx + dx;
        const tz = gz + dz;
        if (districtTileIndex[tz * MAP_SIZE + tx] !== di) continue;
        if (!canPlaceProp(tx, tz, false, false)) continue;
        const b = biomes[tz * MAP_SIZE + tx];
        if (b !== BIOME.DIRT && b !== BIOME.MARSH) continue;
        if (isTacticalAvenue(tx, tz)) continue;
        cands.push([tx, tz]);
      }
    }
    if (cands.length === 0) continue;

    // A lot's building stands on the first free tile of the lot off the link cores and kept-clear walk
    // paths (#19). A lot with no such tile moves its building off the path (`placeOffPath`), or failing
    // that takes a passable kerb accent.
    const startIdx = rng.int(0, cands.length - 1);
    let accentAt: [number, number] | null = null;
    let accentSpec: DistrictSpec | null = null;
    let built = false;
    for (let k = 0; k < cands.length; k++) {
      const [tx, tz] = cands[(startIdx + k) % cands.length];
      if (!farEnough(null, tx, tz, lotMinDist)) continue;
      const spec = pickDistrictProp(districts[di], tx, tz);
      if (blocksLane(spec.kind, tx, tz)) {
        if (!accentAt) {
          accentAt = [tx, tz];
          accentSpec = spec;
        }
        continue;
      }
      addProp(spec.kind, tx, tz, spec.minS, spec.maxS, spec.yaw);
      built = true;
      break;
    }
    if (!built && accentAt && accentSpec) {
      const [ax, az] = accentAt;
      const moved = onKeptPath(ax, az) && placeOffPath(ax, az, di, lotMinDist * RELOCATE_SPACING, accentSpec);
      if (!moved) addProp(kerbAccent(ax, az), ax, az, 0.92, 1.12, null);
    }
  }

  // Second tight district infill pass inside megacity_core / industrial_hub / bio_civic so cores feel super dense
  activeStage = 'district_infill';
  if (props.length - plannedPropCount < districtBudget) {
    const tightMinDist = densityMult < 0.65 ? 2.65 : 1.95;
    for (let di = 0; di < districts.length && props.length - plannedPropCount < districtBudget; di++) {
      const tiles = districtTileBuckets[di].allTiles;
      for (let i = 0; i < tiles.length && props.length - plannedPropCount < districtBudget; i++) {
        const [tx, tz] = tiles[i];
        if (!canPlaceProp(tx, tz, false, false)) continue;
        if (isTacticalAvenue(tx, tz)) continue;
        if (!farEnough(null, tx, tz, tightMinDist)) continue;
        const spec = pickDistrictProp(districts[di], tx, tz);
        // A building turned away from a kept-clear walk path moves off it (#19); on a link core a
        // passable kerb accent stands instead, as before.
        if (!blocksLane(spec.kind, tx, tz)) addProp(spec.kind, tx, tz, spec.minS, spec.maxS, spec.yaw);
        else if (onKeptPath(tx, tz)) placeOffPath(tx, tz, di, tightMinDist * RELOCATE_SPACING, spec);
        else addProp(kerbAccent(tx, tz), tx, tz, 0.92, 1.12, null);
      }
    }
  }

  // Place monorailStation & monorailGantry (or Solarpunk transit pavilion & pergola) inside a district fallback if no maglevRoute exists
  activeStage = 'maglev_rail';
  const maglevPts = Array.isArray(map.maglevRoute) ? map.maglevRoute : [];
  if (maglevPts.length < 2) {
    const transitFallback = solarpunk
      ? ['spTransitPavilion', 'spVinePergolaArch']
      : ['monorailStation', 'monorailGantry'];
    for (let di = 0; di < districts.length; di++) {
      const bucket = districtTileBuckets[di];
      if (bucket.allTiles.length > 0) {
        seedFromDistrictList(bucket, transitFallback, 4.0, 0.96, 1.14, false);
        break;
      }
    }
  }

  if (typeof propOpts.extraStageBeforeVignettes === 'function') {
    propOpts.extraStageBeforeVignettes({
      addStageProp: (stage, type, tx, tz, yaw = 0, scale = 1.0) => {
        if (props.length >= maxPropCap) return null;
        if (tx < 2 || tx >= MAP_SIZE - 2 || tz < 2 || tz >= MAP_SIZE - 2) return null;
        const { x, z } = map.tileToWorld(tx, tz);
        const y = map.getHeightAtWorld(x, z);
        const prop: MapProp = {
          id: allocatePropId(stage, tx, tz),
          stage,
          type,
          x,
          y,
          z,
          yaw,
          scale,
          colorStyle: -1,
        };
        props.push(prop);
        return prop;
      },
    });
  }
  // Cohesive Wave 6 Highway/Bridge Dressing & Expansion Framing (vignettes now composed via SceneKits #49)
  const vignetteStats = { placementAttempts: 0 };
  const vignetteCtx: VignettePlacementContext = {
    map,
    rng,
    occupied,
    usedCrystals,
    propTileMap,
    crystalBuildingClearance,
    districtTileIndex,
    reservedClearSet: anchorClearSet,
    linkCoreMask,
    maxPropCap,
    stats: vignetteStats,
    farEnough,
    registerProp: (type, tx, tz, scaleMin, scaleMax, yawOverride = null, jitter = 0.08, stageOverride) => {
      if (props.length >= maxPropCap) return null;
      return addProp(type, tx, tz, scaleMin, scaleMax, yawOverride, jitter, stageOverride);
    },
  };
  activeStage = 'network_bridges';
  placeGraphBridgeProps({
    ...vignetteCtx,
    registerProp: (type, tx, tz, scaleMin, scaleMax, yawOverride = null, jitter = 0.08) => {
      if (props.length >= maxPropCap) return null;
      return addProp(type, tx, tz, scaleMin, scaleMax, yawOverride, jitter, undefined, networkBridgesRng);
    },
  });
  // District skirts and highway dressing draw from their own streams too (#22), so a prop more or
  // fewer in one of them changes no other stage's draws.
  const withStageRng = (stage: string): VignettePlacementContext => {
    const stageRng = createStageRng(map.seed, stage);
    return {
      ...vignetteCtx,
      keptPaths: anchorLanesMask,
      rng: stageRng,
      registerProp: (type, tx, tz, scaleMin, scaleMax, yawOverride = null, jitter = 0.08, stageOverride) => {
        if (props.length >= maxPropCap) return null;
        return addProp(type, tx, tz, scaleMin, scaleMax, yawOverride, jitter, stageOverride, stageRng);
      },
    };
  };
  activeStage = 'district_skirt';
  placeDistrictSkirtsAndGateways(withStageRng('district_skirt'));
  activeStage = 'highway_dressing';
  populateHighwayAndBridgeDressing(withStageRng('highway_dressing'));
  if (!map.sceneSites?.some((s) => Boolean(s.rule))) {
    activeStage = 'expansion_frame';
    frameExpansionFeatures(vignetteCtx);
  }
  placementAttempts += vignetteStats.placementAttempts;

  // Natural-only outskirts scatter filtered by terrain mask & landUse zones, strictly off scenes, districts, links & lanes (#54)
  const districtFootprintMask = new Uint8Array(MAP_SIZE * MAP_SIZE);
  for (let di = 0; di < districts.length; di++) {
    const d = districts[di];
    const r = d.radius + 2;
    const r2 = r * r;
    const x0 = Math.max(0, Math.floor(d.cx - r));
    const x1 = Math.min(MAP_SIZE - 1, Math.ceil(d.cx + r));
    const z0 = Math.max(0, Math.floor(d.cz - r));
    const z1 = Math.min(MAP_SIZE - 1, Math.ceil(d.cz + r));
    for (let tz = z0; tz <= z1; tz++) {
      for (let tx = x0; tx <= x1; tx++) {
        if ((tx - d.cx) ** 2 + (tz - d.cz) ** 2 <= r2) {
          districtFootprintMask[tz * MAP_SIZE + tx] = 1;
        }
      }
    }
  }

  const sceneFootprintMask = new Uint8Array(MAP_SIZE * MAP_SIZE);
  if (Array.isArray(map.sceneSites)) {
    for (let i = 0; i < map.sceneSites.length; i++) {
      const site = map.sceneSites[i];
      const hw = Math.max(1, Math.ceil((site.footprint?.[0] ?? 3) * 0.5));
      const hh = Math.max(1, Math.ceil((site.footprint?.[1] ?? 3) * 0.5));
      forEachRectTile(site.tx, site.tz, hw, hh, (_tx, _tz, _dx, _dz, idx) => {
        sceneFootprintMask[idx] = 1;
      });
    }
  }

  // Keep skyDrones strictly over urban districts so outskirts contain zero ambient/built drone scatter (#54)
  // Skipped on Solarpunk maps (gliding birds & golden pollen replace cyberpunk skyDrones in fxDronesAndTraffic).
  activeStage = 'district_infill';
  const skyCap = solarpunk ? 0 : scaleCount(38);
  let skyCount = 0;
  for (let di = 0; di < districts.length && skyCount < skyCap && props.length < maxPropCap; di++) {
    const dTiles = districtTileBuckets[di].allTiles;
    const perDistCap = Math.max(2, Math.ceil(skyCap / Math.max(1, districts.length)));
    let here = 0;
    for (let i = 0; i < dTiles.length && here < perDistCap && skyCount < skyCap && props.length < maxPropCap; i++) {
      const [tx, tz] = dTiles[i];
      if (!canPlaceProp(tx, tz, true, false, true) || !farEnough('skyDrone', tx, tz, 9.5)) continue;
      addProp('skyDrone', tx, tz, 1.0, 1.36);
      skyCount++;
      here++;
    }
  }

  const lanesMask = map.fields?.lanes;
  const getEffectiveZone = (tx: number, tz: number): string | null => {
    if (!map.zones) return null;
    const direct = getZoneAt(map.zones, tx, tz);
    if (direct !== null) return direct;
    for (let r = 1; r <= 3; r++) {
      for (const [dx, dz] of [
        [r, 0],
        [-r, 0],
        [0, r],
        [0, -r],
      ]) {
        const nz = getZoneAt(map.zones, tx + dx, tz + dz);
        if (nz !== null) return nz;
      }
    }
    return null;
  };

  const canPlaceNaturalOutskirts = (
    tx: number,
    tz: number,
    allowedZones: ReadonlySet<string>,
    allowImpassable = false,
    allowSeep = false,
    allowNearCrystal = false
  ): boolean => {
    if (!canPlaceProp(tx, tz, allowImpassable, allowSeep, allowNearCrystal)) return false;
    const idx = tz * MAP_SIZE + tx;
    if (sceneFootprintMask[idx] || districtFootprintMask[idx] || linkCoreMask[idx]) return false;
    if (lanesMask && lanesMask[idx]) return false;
    if (anchorLanesMask && anchorLanesMask[idx]) return false;
    const zone = getEffectiveZone(tx, tz);
    if (zone !== null && !allowedZones.has(zone)) return false;
    return true;
  };

  const ISLET_ZONES = new Set(['waterfront', 'crystal_blight', 'scrap_wastes', 'open_flats', 'border']);
  const CRAG_ZONES = new Set([
    'energy_belt',
    'border',
    'scrap_wastes',
    'open_flats',
    'crystal_blight',
    'industrial_fringe',
  ]);
  const TREE_ZONES = new Set(
    solarpunk
      ? [
          'waterfront',
          'market_fringe',
          'crystal_blight',
          'open_flats',
          'border',
          'energy_belt',
          'industrial_fringe',
          'scrap_wastes',
        ]
      : ['waterfront', 'market_fringe', 'crystal_blight', 'open_flats', 'border']
  );
  const FERN_ZONES = new Set(
    solarpunk
      ? [
          'crystal_blight',
          'waterfront',
          'scrap_wastes',
          'open_flats',
          'market_fringe',
          'border',
          'energy_belt',
          'industrial_fringe',
        ]
      : ['crystal_blight', 'waterfront', 'scrap_wastes', 'open_flats']
  );
  const BUSH_ZONES = new Set(
    solarpunk
      ? [
          'waterfront',
          'crystal_blight',
          'market_fringe',
          'open_flats',
          'border',
          'scrap_wastes',
          'energy_belt',
          'industrial_fringe',
        ]
      : ['waterfront', 'crystal_blight', 'market_fringe', 'open_flats', 'border', 'scrap_wastes']
  );

  const naturalSet = getThemeNaturalSet(map.mapTheme);

  // River/chasm natural islets (acidIslet)
  activeStage = 'acid_islet';
  const isletCap = naturalSet.isletProps.length > 0 ? scaleCount(44) : 0;
  const isletKinds = new Set<string>(naturalSet.isletProps);
  let isletCount = 0;
  for (const pool of [seepTiles, marshTiles]) {
    for (let i = 0; i < pool.length && isletCount < isletCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceNaturalOutskirts(tx, tz, ISLET_ZONES, true, true, true) || !farEnough(isletKinds, tx, tz, 6.2))
        continue;
      const isletKind = naturalSet.isletProps[rng.int(0, naturalSet.isletProps.length - 1)];
      addProp(isletKind, tx, tz, 0.9, 1.42);
      isletCount++;
    }
  }
  if (isletCount === 0 && !allowSparseDry && isletCap > 0) {
    for (let i = 0; i < dirtScatterTiles.length && isletCount < 3 && props.length < maxPropCap; i++) {
      const [tx, tz] = dirtScatterTiles[i];
      if (!canPlaceNaturalOutskirts(tx, tz, ISLET_ZONES, false, false, true)) continue;
      const isletKind = naturalSet.isletProps[rng.int(0, naturalSet.isletProps.length - 1)];
      addProp(isletKind, tx, tz, 0.9, 1.25);
      isletCount++;
    }
  }

  // Geological crags & Wave 7 boulder/spire formations along cliff slopes & outer ridges
  activeStage = 'rock_crag';
  const rockPool = naturalSet.rockProps.length > 0 ? naturalSet.rockProps : ['rockCrag'];
  // Spacing compares against every kind the pool can draw (#74), not one type.
  const rockKinds = new Set<string>(rockPool);
  const cragCap = scaleCount(112);
  let cragCount = 0;
  for (const pool of [cliffSlopeTiles, cliffRimTiles, ...(isLegacy2P ? [] : [outerRidgeTiles])]) {
    for (let i = 0; i < pool.length && cragCount < cragCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceNaturalOutskirts(tx, tz, CRAG_ZONES, true, false) || !farEnough(rockKinds, tx, tz, 5.2)) continue;
      const rockKind = rockPool[rng.int(0, rockPool.length - 1)];
      addProp(rockKind, tx, tz, 0.9, 1.45);
      cragCount++;
    }
  }

  // Natural frontier trees, dead trees, stumps, moss bushes & ferns filtered by theme.naturalSet
  activeStage = 'tree_cluster';
  const treePool = naturalSet.treeProps.length > 0 ? naturalSet.treeProps : ['treeCluster'];
  const treeKinds = new Set<string>(treePool);
  const treeCap = scaleCount(solarpunk ? 1650 : 300);
  let treeCount = 0;
  const treePools = solarpunk
    ? [riverbankTiles, cliffRimTiles, marshTiles, baseRimTiles, roadsideTiles, dirtScatterTiles]
    : [riverbankTiles, cliffRimTiles, marshTiles, baseRimTiles, dirtScatterTiles];
  for (const pool of treePools) {
    const cap = scaleCount(
      solarpunk
        ? pool === riverbankTiles
          ? 440
          : pool === dirtScatterTiles
            ? 680
            : 280
        : pool === riverbankTiles
          ? 90
          : 66
    );
    let here = 0;
    for (let i = 0; i < pool.length && here < cap && treeCount < treeCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceNaturalOutskirts(tx, tz, TREE_ZONES, true, false)) continue;
      const dist = solarpunk ? (pool === dirtScatterTiles ? 3.0 : 2.2) : pool === dirtScatterTiles ? 7.6 : 4.8;
      if (!farEnough(treeKinds, tx, tz, dist)) continue;
      const zone = getEffectiveZone(tx, tz);
      const treeKind =
        (zone === 'waterfront' || zone === 'market_fringe') && treePool.includes('cyberPineGrove') && rng.next() < 0.28
          ? 'cyberPineGrove'
          : treePool[rng.int(0, treePool.length - 1)];
      addProp(treeKind, tx, tz, solarpunk ? 1.15 : 0.92, solarpunk ? 1.88 : 1.52);
      treeCount++;
      here++;
    }
  }

  activeStage = 'spore_fern';
  const fernPool = naturalSet.fernProps.length > 0 ? naturalSet.fernProps : ['sporeFern'];
  const fernKinds = new Set<string>(fernPool);
  const fernCap = scaleCount(solarpunk ? 260 : 130);
  let fernCount = 0;
  // On Solarpunk, keep `spLotusReedBed` strictly along wetlands & canal banks (never dry meadows)
  const fernPools = solarpunk
    ? [marshTiles, riverbankTiles]
    : [marshTiles, riverbankTiles, baseRimTiles, ...(isLegacy2P ? [] : [dirtScatterTiles])];
  for (const pool of fernPools) {
    for (let i = 0; i < pool.length && fernCount < fernCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (
        !canPlaceNaturalOutskirts(tx, tz, FERN_ZONES, false, false, true) ||
        !farEnough(fernKinds, tx, tz, solarpunk ? 2.6 : 5.5)
      )
        continue;
      const fernKind = fernPool[rng.int(0, fernPool.length - 1)];
      addProp(fernKind, tx, tz, solarpunk ? 1.0 : 0.85, solarpunk ? 1.55 : 1.38);
      fernCount++;
    }
  }

  activeStage = 'bush_moss';
  const bushPool = naturalSet.bushProps.length > 0 ? naturalSet.bushProps : ['bushMoss'];
  const bushKinds = new Set<string>(bushPool);
  const bushCap = scaleCount(solarpunk ? 1450 : 178);
  let bushCount = 0;
  for (const pool of [marshTiles, riverbankTiles, cliffRimTiles, roadsideTiles, baseRimTiles, dirtScatterTiles]) {
    for (let i = 0; i < pool.length && bushCount < bushCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (
        !canPlaceNaturalOutskirts(tx, tz, BUSH_ZONES, false, false, true) ||
        !farEnough(bushKinds, tx, tz, solarpunk ? 2.1 : 5.5)
      )
        continue;
      const bushKind = bushPool[rng.int(0, bushPool.length - 1)];
      addProp(bushKind, tx, tz, solarpunk ? 1.05 : 0.82, solarpunk ? 1.65 : 1.36);
      bushCount++;
    }
  }

  // Solarpunk lush garden-city park canopy & passable flowering meadow undergrowth across
  // district lawns, central-island greens, and canal-bank verges (strictly off roads/lanes/keepouts).
  if (solarpunk) {
    activeStage = 'solarpunk_park';
    const spCanopyPool = ['spBanyanGrove', 'spBlossomTree', 'spCypressPair', 'spBambooClump'];
    const spCanopySet = new Set<string>(spCanopyPool);
    const spShrubSet = new Set<string>(['spWildflowerTuft']);
    const canPlaceSolarpunkLawn = (tx: number, tz: number, skipDistrict: boolean, blocking: boolean): boolean => {
      const idx = tz * MAP_SIZE + tx;
      const b = biomes[idx];
      if (b !== BIOME.DIRT && b !== BIOME.MARSH) return false;
      if (sceneFootprintMask[idx] || linkCoreMask[idx] || (skipDistrict && districtFootprintMask[idx])) return false;
      if (blocking) {
        if ((lanesMask && lanesMask[idx]) || (anchorLanesMask && anchorLanesMask[idx])) return false;
        if (isTacticalAvenue(tx, tz)) return false;
      }
      return canPlaceProp(tx, tz, blocking, false);
    };

    // 1. Lush urban park trees inside district lawns & central island greens
    const parkTreeCap = scaleCount(750);
    let parkTreeCount = 0;
    for (let di = 0; di < districts.length && parkTreeCount < parkTreeCap && props.length < maxPropCap; di++) {
      for (const [tx, tz] of districtTileBuckets[di].allTiles) {
        if (parkTreeCount >= parkTreeCap || props.length >= maxPropCap) break;
        if (!canPlaceSolarpunkLawn(tx, tz, false, true) || !farEnough(spCanopySet, tx, tz, 2.2)) continue;
        addProp(spCanopyPool[rng.int(0, spCanopyPool.length - 1)], tx, tz, 1.15, 1.72);
        parkTreeCount++;
      }
    }

    // 2. Passable flowering shrubs carpeting open district lawns & lane-adjacent verges
    // (100% passable — units walk freely over spWildflowerTuft without blocking attack lanes!)
    const meadowShrubCap = scaleCount(1200);
    let meadowShrubCount = 0;
    const placeMeadowShrubs = (
      tiles: Array<[number, number]>,
      skipDistrict: boolean,
      minDist: number,
      minS: number,
      maxS: number
    ): void => {
      for (const [tx, tz] of tiles) {
        if (meadowShrubCount >= meadowShrubCap || props.length >= maxPropCap) break;
        if (!canPlaceSolarpunkLawn(tx, tz, skipDistrict, false) || !farEnough(spShrubSet, tx, tz, minDist)) continue;
        addProp('spWildflowerTuft', tx, tz, minS, maxS);
        meadowShrubCount++;
      }
    };
    for (let di = 0; di < districts.length; di++) {
      placeMeadowShrubs(districtTileBuckets[di].allTiles, false, 2.1, 1.0, 1.52);
    }
    for (const pool of [riverbankTiles, roadsideTiles, baseRimTiles, dirtScatterTiles]) {
      placeMeadowShrubs(pool, true, 2.2, 1.05, 1.62);
    }
  }

  // Filter after consuming the seeded stage streams. Refused lots otherwise
  // turn into full-height kerb arches right across the guideway. Keep actual
  // network crossings, authored scene parts and utility anchors intact.
  if (anchorClearSet.size > 0 || map.maglevRoute?.length) {
    let writeIdx = 0;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (i >= initialPropCount && p.stage !== 'network_bridges' && p.stage !== 'network_utility') {
        const space = maglevClearance(map.maglevRoute, p.x, p.z);
        if (space < (isCityBuildingProp(p.type) ? 1.75 : 0.85) * p.scale) continue;
      }
      const tile = map.worldToTile(p.x, p.z);
      if (i < initialPropCount || p.stage === 'highway_dressing' || !anchorClearSet.has(tile.tz * MAP_SIZE + tile.tx)) {
        props[writeIdx++] = p;
      }
    }
    props.length = writeIdx;
  }

  if (map.maglevRoute?.length) {
    const attemptsBefore = vignetteStats.placementAttempts;
    placeDistrictGateways(withStageRng('rail_gateways'), true);
    placementAttempts += vignetteStats.placementAttempts - attemptsBefore;
  }
  // Add the street-facing suburbs after every original placement stream.
  // Reuse the single-tile dwelling collision and existing destruction path.
  const extensionRng = createStageRng(map.seed, STREET_STAGE);
  const house = solarpunk ? 'spRammedEarthHab' : 'neonShantyStack';
  const budget = Math.min((solarpunk ? 6770 : 4760) - props.length, scaleCount(920));
  growDistrictStreets(
    map,
    budget,
    (tx, tz) => canPlaceProp(tx, tz) && !blocksLane(house, tx, tz),
    (tx, tz, yaw) => addProp(house, tx, tz, 0.84, 1.05, yaw, 0.072, STREET_STAGE, extensionRng)
  );

  return {
    placementAttempts,
    propsPlaced: props.length,
  };
}
