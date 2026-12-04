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
  type TilePoint,
  type MapProp,
  type UrbanDistrict,
  type GameMapLike,
} from './constants.js';
import { generateUrbanDistricts } from './roadsAndUrban.js';
import {
  COLORED_WAVE6_PROP_TYPES,
  populateFrontierVignettes,
  populateHighwayAndBridgeDressing,
  stampConcretePad,
  type VignettePlacementContext,
} from './vignettes.js';
import { placeGraphBridgeProps, placePlannedUtilityProps } from './networkDressing.js';
import { frameExpansionFeatures } from './expansionFeatures.js';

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
  const densityMult = propOpts.densityMult ?? 0.8;
  const allowSparseDry = !!propOpts.allowSparseDry;
  const isLegacy2P = LEGACY_2P_MAPS.has(map.id) && densityMult >= 0.72 && !map.isProcedural;
  const scaleCount = (n: number): number => Math.max(2, Math.round(n * densityMult));
  const maxPropCap = densityMult < 0.65 ? 2500 : densityMult > 0.95 ? 4600 : 4300;
  const occupied = new Set<number>();
  // The prop stage repaints only DIRT tiles to CONCRETE (outpost and service pads), after the last
  // CONCRETE query, so the cached adjacency stays exact for every query below.
  const hasBiomeNear = createBiomeAdjacency(biomes);
  const propTileMap = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const crystalBuildingClearance = new Uint8Array(MAP_SIZE * MAP_SIZE);
  let placementAttempts = 0;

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
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const ntx = s.tx + dx;
        const ntz = s.tz + dz;
        if (ntx >= 0 && ntx < MAP_SIZE && ntz >= 0 && ntz < MAP_SIZE) {
          occupied.add(ntz * MAP_SIZE + ntx);
        }
      }
    }
  }
  const scrapFields = map.scrapFields || [];
  for (let i = 0; i < scrapFields.length; i++) {
    const sf = scrapFields[i];
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const ntx = sf.tx + dx;
        const ntz = sf.tz + dz;
        if (ntx >= 0 && ntx < MAP_SIZE && ntz >= 0 && ntz < MAP_SIZE) {
          const idx = ntz * MAP_SIZE + ntx;
          occupied.add(idx);
          crystalBuildingClearance[idx] = 1;
        }
      }
    }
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
    if (occupied.has(idx)) return false;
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

  // Spatial hash for fast O(1) distance queries across props
  const cellSize = 10;
  const propBuckets = new Map<number, MapProp[]>();
  const bucketKey = (cx: number, cz: number): number => ((cx + 128) << 10) | (cz + 128);

  // Reuse pre-computed urban districts (zoned before highways), or generate if omitted
  const districts =
    Array.isArray(map.urbanDistricts) && map.urbanDistricts.length > 0
      ? map.urbanDistricts
      : generateUrbanDistricts(map, rng, densityMult);
  const districtTileIndex = new Int16Array(MAP_SIZE * MAP_SIZE);
  districtTileIndex.fill(-1);
  for (let di = 0; di < districts.length; di++) {
    const d = districts[di];
    const r2 = d.radius * d.radius;
    const x0 = Math.max(2, d.cx - d.radius);
    const x1 = Math.min(MAP_SIZE - 3, d.cx + d.radius);
    const z0 = Math.max(2, d.cz - d.radius);
    const z1 = Math.min(MAP_SIZE - 3, d.cz + d.radius);
    for (let tz = z0; tz <= z1; tz++) {
      for (let tx = x0; tx <= x1; tx++) {
        if ((tx - d.cx) ** 2 + (tz - d.cz) ** 2 <= r2) {
          districtTileIndex[tz * MAP_SIZE + tx] = di;
        }
      }
    }
  }

  // Exact cardinal alignment matching models.js local axes
  const getCardinalRoadYaw = (kind: string, tx: number, tz: number): number => {
    const eRoad = tx + 1 < MAP_SIZE && biomes[tz * MAP_SIZE + tx + 1] === BIOME.ASPHALT;
    const wRoad = tx - 1 >= 0 && biomes[tz * MAP_SIZE + tx - 1] === BIOME.ASPHALT;
    const sRoad = tz + 1 < MAP_SIZE && biomes[(tz + 1) * MAP_SIZE + tx] === BIOME.ASPHALT;
    const nRoad = tz - 1 >= 0 && biomes[(tz - 1) * MAP_SIZE + tx] === BIOME.ASPHALT;
    if (kind === 'parkedCar') {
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
    const districtBias =
      dIdx >= 0 ? (dIdx * 3 + Math.floor(tx / 32)) % 10 : (Math.floor(tx / 24) * 3 + Math.floor(tz / 24)) % 10;
    const isColored = COLORED_URBAN_TYPES.has(type) || COLORED_WAVE6_PROP_TYPES.has(type);
    const colorStyle = isColored ? (r.next() < (dIdx >= 0 ? 0.62 : 0.42) ? districtBias : r.int(0, 9)) : -1;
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
    for (let dz = -3; dz <= 3; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        const ntx = s.tx + dx;
        const ntz = s.tz + dz;
        if (ntx >= 0 && ntx < MAP_SIZE && ntz >= 0 && ntz < MAP_SIZE) {
          occupied.add(ntz * MAP_SIZE + ntx);
        }
      }
    }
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
        site.type,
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

  const farEnough = (type: string | null, tx: number, tz: number, minDist: number): boolean => {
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
          if (type !== null && p.type !== type) continue;
          if (Math.hypot(p.x - wx, p.z - wz) < minDist) return false;
        }
      }
    }
    return true;
  };

  // Clean 2-tile walkable cross-alleys inside dense districts so units path smoothly
  const isTacticalAvenue = (tx: number, tz: number): boolean => (tx + 10) % 20 < 2 || (tz + 10) % 20 < 2;
  const getDistrictBlockYaw = (kind: string, tx: number, tz: number): number => {
    const eRoad = tx + 1 < MAP_SIZE && biomes[tz * MAP_SIZE + tx + 1] === BIOME.ASPHALT;
    const wRoad = tx - 1 >= 0 && biomes[tz * MAP_SIZE + tx - 1] === BIOME.ASPHALT;
    const sRoad = tz + 1 < MAP_SIZE && biomes[(tz + 1) * MAP_SIZE + tx] === BIOME.ASPHALT;
    const nRoad = tz - 1 >= 0 && biomes[(tz - 1) * MAP_SIZE + tx] === BIOME.ASPHALT;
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
      const isFurn = STREET_FURNITURE_TYPES.has(kind);
      let placed = false;
      for (let tries = 0; tries < tiles.length && !placed; tries++) {
        const [tx, tz] = tiles[(cursor + tries) % tiles.length];
        if (!isFurn && isTacticalAvenue(tx, tz)) continue;
        if (!canPlaceProp(tx, tz, allowImpassable, false, isFurn)) continue;
        if (!farEnough(null, tx, tz, minDist)) continue;
        const yaw = getDistrictBlockYaw(kind, tx, tz);
        addProp(kind, tx, tz, minScale, maxScale, yaw);
        cursor = (cursor + tries + 1) % Math.max(1, tiles.length);
        placed = true;
      }
    }
  };

  for (let di = 0; di < districts.length; di++) {
    const d = districts[di];
    const bucket = districtTileBuckets[di];
    if (bucket.allTiles.length === 0) continue;

    activeStage = 'district_core';
    if (d.kind === 'megacity_core') {
      seedFromDistrictList(bucket, MEGA_PLAZA_LANDMARKS, 3.6, 1.02, 1.32, false);
      seedFromDistrictList(bucket, MEGA_TOWERS, 3.2, 1.08, 1.54, false);
      seedFromDistrictList(bucket, MEGA_MID_BLOCKS, 3.0, 1.0, 1.42, false);
    } else if (d.kind === 'industrial_hub') {
      seedFromDistrictList(bucket, INDUSTRIAL_PROPS, 3.2, 1.0, 1.36, false);
      seedFromDistrictList(bucket, INDUSTRIAL_ACCENTS, 3.0, 0.94, 1.24, false);
    } else {
      seedFromDistrictList(bucket, BIO_CIVIC_PROPS, 3.2, 0.98, 1.34, false);
      seedFromDistrictList(bucket, BIO_CIVIC_ACCENTS, 3.0, 0.94, 1.22, false);
    }

    // Curb street furniture lining roads inside each district
    activeStage = 'district_curb';
    const curbTarget = Math.round((d.kind === 'megacity_core' ? 36 : 22) * densityMult);
    let curbCount = 0;
    for (let i = 0; i < bucket.curbTiles.length && curbCount < curbTarget && props.length < maxPropCap; i++) {
      const [tx, tz] = bucket.curbTiles[i];
      if (!canPlaceProp(tx, tz, false, false, true)) continue;
      if (!farEnough(null, tx, tz, 3.1)) continue;
      const kind =
        d.kind === 'megacity_core'
          ? MEGA_STREET_ACCENTS[i % MEGA_STREET_ACCENTS.length]
          : i % 3 === 0
            ? 'streetLamp'
            : i % 3 === 1
              ? 'cyberFence'
              : 'parkedCar';
      const isFurn = STREET_FURNITURE_TYPES.has(kind);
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
  ]);
  const SAFE_1X1_DISTRICT_FALLBACKS = ['habBlock', 'ramenArcade', 'transitArcade', 'cyberSpire', 'arcologyBlock'];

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
        const fk = MEGA_STREET_ACCENTS[rng.int(0, MEGA_STREET_ACCENTS.length - 1)];
        return { kind: fk, minS: 0.92, maxS: 1.18, yaw: getDistrictBlockYaw(fk, tx, tz) };
      }
      if (distRatio < 0.56) {
        if (roll < 0.16) {
          const pk = MEGA_PLAZA_LANDMARKS[rng.int(0, MEGA_PLAZA_LANDMARKS.length - 1)];
          return clampFootprint({ kind: pk, minS: 1.02, maxS: 1.34, yaw: getDistrictBlockYaw(pk, tx, tz) });
        }
        const tk = MEGA_TOWERS[rng.int(0, MEGA_TOWERS.length - 1)];
        return clampFootprint({ kind: tk, minS: 1.06, maxS: 1.56, yaw: getDistrictBlockYaw(tk, tx, tz) });
      }
      if (roll < 0.52) {
        const tk = MEGA_TOWERS[rng.int(0, MEGA_TOWERS.length - 1)];
        return clampFootprint({ kind: tk, minS: 0.98, maxS: 1.44, yaw: getDistrictBlockYaw(tk, tx, tz) });
      }
      const mk = MEGA_MID_BLOCKS[rng.int(0, MEGA_MID_BLOCKS.length - 1)];
      return clampFootprint({ kind: mk, minS: 0.96, maxS: 1.38, yaw: getDistrictBlockYaw(mk, tx, tz) });
    }

    if (district.kind === 'industrial_hub') {
      if (adjAsphalt && roll < 0.2) {
        const fk = ['streetLamp', 'cyberFence', 'parkedCar'][rng.int(0, 2)];
        return { kind: fk, minS: 0.92, maxS: 1.14, yaw: getCardinalRoadYaw(fk, tx, tz) };
      }
      if (roll < 0.85) {
        const ik = INDUSTRIAL_PROPS[rng.int(0, INDUSTRIAL_PROPS.length - 1)];
        return clampFootprint({ kind: ik, minS: 0.96, maxS: 1.36, yaw: getDistrictBlockYaw(ik, tx, tz) });
      }
      const ak = INDUSTRIAL_ACCENTS[rng.int(0, INDUSTRIAL_ACCENTS.length - 1)];
      return clampFootprint({ kind: ak, minS: 0.92, maxS: 1.24, yaw: getDistrictBlockYaw(ak, tx, tz) });
    }

    // bio_civic
    if (adjAsphalt && roll < 0.18) {
      const fk = ['streetLamp', 'cyberFence', 'solarMarketCanopy', 'transitHubPavilion'][rng.int(0, 3)];
      return { kind: fk, minS: 0.92, maxS: 1.18, yaw: getDistrictBlockYaw(fk, tx, tz) };
    }
    if (roll < 0.84) {
      const bk = BIO_CIVIC_PROPS[rng.int(0, BIO_CIVIC_PROPS.length - 1)];
      return clampFootprint({ kind: bk, minS: 0.94, maxS: 1.36, yaw: getDistrictBlockYaw(bk, tx, tz) });
    }
    const ak = BIO_CIVIC_ACCENTS[rng.int(0, BIO_CIVIC_ACCENTS.length - 1)];
    return clampFootprint({ kind: ak, minS: 0.92, maxS: 1.22, yaw: getDistrictBlockYaw(ak, tx, tz) });
  };

  const districtBudget = Math.min(
    Math.round(maxPropCap * 0.67),
    densityMult < 0.65 ? 1450 : densityMult > 0.95 ? 3050 : 2750
  );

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

    const startIdx = rng.int(0, cands.length - 1);
    for (let k = 0; k < cands.length; k++) {
      const [tx, tz] = cands[(startIdx + k) % cands.length];
      if (!farEnough(null, tx, tz, lotMinDist)) continue;
      const spec = pickDistrictProp(districts[di], tx, tz);
      addProp(spec.kind, tx, tz, spec.minS, spec.maxS, spec.yaw);
      break;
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
        addProp(spec.kind, tx, tz, spec.minS, spec.maxS, spec.yaw);
      }
    }
  }

  // 3. Sparse Open Tactical Battlefields / Frontier Sectors (OUTSIDE districts — ZERO skyscrapers!)
  const addFrontierPool = (
    kind: string,
    pools: ReadonlyArray<ReadonlyArray<[number, number]>>,
    targetCount: number,
    minDist: number,
    minScale: number,
    maxScale: number,
    allowImpassable = false,
    allowNearCrystal = false
  ): void => {
    const cap = scaleCount(targetCount);
    let count = 0;
    const isFurn = STREET_FURNITURE_TYPES.has(kind);
    for (const pool of pools) {
      for (let i = 0; i < pool.length && count < cap && props.length < maxPropCap; i++) {
        const [tx, tz] = pool[i];
        if (districtTileIndex[tz * MAP_SIZE + tx] >= 0) continue;
        if (!canPlaceProp(tx, tz, allowImpassable, false, allowNearCrystal)) continue;
        if (!farEnough(kind, tx, tz, minDist)) continue;
        if (!farEnough(null, tx, tz, Math.min(4.2, minDist * 0.45))) continue;
        const yaw = isFurn ? getCardinalRoadYaw(kind, tx, tz) : null;
        addProp(kind, tx, tz, minScale, maxScale, yaw);
        count++;
      }
    }
  };

  // Place monorailStation & monorailGantry strictly aligned along map.maglevRoute (or industrial hub fallback if no route)
  activeStage = 'maglev_rail';
  const maglevPts = Array.isArray(map.maglevRoute) ? map.maglevRoute : [];
  if (maglevPts.length >= 2) {
    let placedRailStations = 0;
    for (let i = 0; i < maglevPts.length && props.length < maxPropCap; i++) {
      const cur = maglevPts[i];
      const next = maglevPts[(i + 1) % maglevPts.length];
      const railYaw = Math.atan2(next.x - cur.x, next.z - cur.z);
      const rx = -Math.cos(railYaw);
      const rz = Math.sin(railYaw);
      const kind = i % 2 === 0 && placedRailStations < 4 ? 'monorailStation' : 'monorailGantry';
      for (const side of [2, -2, 3, -3]) {
        const candTx = clamp(Math.round(cur.tx + rx * side), 3, MAP_SIZE - 4);
        const candTz = clamp(Math.round(cur.tz + rz * side), 3, MAP_SIZE - 4);
        if (!canPlaceProp(candTx, candTz, false, false, false)) continue;
        if (!farEnough(null, candTx, candTz, 4.5)) continue;
        addProp(kind, candTx, candTz, 0.96, 1.14, railYaw);
        if (kind === 'monorailStation') placedRailStations++;
        break;
      }
    }
  } else {
    for (let di = 0; di < districts.length; di++) {
      const bucket = districtTileBuckets[di];
      if (bucket.allTiles.length > 0) {
        seedFromDistrictList(bucket, ['monorailStation', 'monorailGantry'], 4.0, 0.96, 1.14, false);
        break;
      }
    }
  }

  // Enriched roadside hardware & aligned highway structures (bridge-shaped props deferred to Phase 1 link rules #44)
  activeStage = 'frontier_hardware';
  addFrontierPool('streetLamp', [curbTiles, baseRimTiles, roadsideTiles], 120, 9.0, 0.94, 1.12, false, true);
  addFrontierPool('cyberFence', [curbTiles, baseRimTiles, roadsideTiles], 90, 9.5, 0.94, 1.15, false, true);
  addFrontierPool('parkedCar', [curbTiles, baseRimTiles, roadsideTiles], 78, 10.0, 0.92, 1.12, false, true);
  addFrontierPool('holoBillboard', [curbTiles, roadsideTiles, baseRimTiles], 38, 13.5, 0.95, 1.28, false, false);
  addFrontierPool('neonSign', [curbTiles, roadsideTiles, baseRimTiles], 40, 12.5, 0.95, 1.32, false, false);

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
  // Cohesive Wave 6 Frontier Diorama Vignettes, Highway/Bridge/Tunnel/Portal Dressing & Expansion Framing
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
    maxPropCap,
    stats: vignetteStats,
    farEnough,
    registerProp: (type, tx, tz, scaleMin, scaleMax, yawOverride = null, jitter = 0.08) => {
      if (props.length >= maxPropCap) return null;
      return addProp(type, tx, tz, scaleMin, scaleMax, yawOverride, jitter);
    },
  };
  activeStage = 'vignettes';
  populateFrontierVignettes(vignetteCtx);
  activeStage = 'network_bridges';
  placeGraphBridgeProps({
    ...vignetteCtx,
    registerProp: (type, tx, tz, scaleMin, scaleMax, yawOverride = null, jitter = 0.08) => {
      if (props.length >= maxPropCap) return null;
      return addProp(type, tx, tz, scaleMin, scaleMax, yawOverride, jitter, undefined, networkBridgesRng);
    },
  });
  activeStage = 'highway_dressing';
  populateHighwayAndBridgeDressing(vignetteCtx);
  activeStage = 'expansion_frame';
  frameExpansionFeatures(vignetteCtx);
  placementAttempts += vignetteStats.placementAttempts;

  // Frontier utility & tactical outposts clustered around flat concrete pads (never placed singly, #29)
  activeStage = 'frontier_outpost';
  const OUTPOST_CLUSTER_TEMPLATES: ReadonlyArray<{
    padType: 'supplyHelipad' | 'hologramProjectorPad';
    props: ReadonlyArray<string>;
  }> = [
    {
      padType: 'supplyHelipad',
      props: ['solarConcentrator', 'waterTankGantry', 'cyberCrateCluster', 'solarConcentrator'],
    },
    {
      padType: 'hologramProjectorPad',
      props: ['radarDishArray', 'solarConcentrator', 'cyberCrateCluster', 'radarDishArray'],
    },
    {
      padType: 'supplyHelipad',
      props: ['waterTankGantry', 'cyberCrateCluster', 'solarConcentrator', 'waterTankGantry'],
    },
    {
      padType: 'hologramProjectorPad',
      props: ['cyberCrateCluster', 'radarDishArray', 'waterTankGantry', 'solarConcentrator'],
    },
  ];
  const RING_OFFSETS: ReadonlyArray<readonly [number, number]> = [
    [2, 0],
    [-2, 0],
    [0, 2],
    [0, -2],
    [2, 2],
    [-2, -2],
    [2, -2],
    [-2, 2],
  ];

  const isPadSiteClear = (cx: number, cz: number): { flatH: number } | null => {
    placementAttempts++;
    if (cx < 5 || cx >= MAP_SIZE - 5 || cz < 5 || cz >= MAP_SIZE - 5) return null;
    if (minDistToSpawns(cx, cz, spawns) < 22) return null;
    for (let i = 0; i < salvageNodes.length; i++) {
      if (Math.hypot(cx - salvageNodes[i].tx, cz - salvageNodes[i].tz) < 7.5) return null;
    }
    for (let i = 0; i < seepNodes.length; i++) {
      if (Math.hypot(cx - seepNodes[i].tx, cz - seepNodes[i].tz) < 8.0) return null;
    }
    for (let i = 0; i < initialCrystals.length; i++) {
      if (Math.hypot(cx - initialCrystals[i].tx, cz - initialCrystals[i].tz) < 5.5) return null;
    }
    if (Array.isArray(map.bridges)) {
      for (let i = 0; i < map.bridges.length; i++) {
        const br = map.bridges[i];
        if (Math.hypot(cx - br.tx, cz - br.tz) < 5.0) return null;
        if (br.ax !== undefined && br.az !== undefined && Math.hypot(cx - br.ax, cz - br.az) < 4.5) return null;
        if (br.bx !== undefined && br.bz !== undefined && Math.hypot(cx - br.bx, cz - br.bz) < 4.5) return null;
      }
    }
    let minH = Infinity;
    let maxH = -Infinity;
    let hSum = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = cx + dx;
        const tz = cz + dz;
        if (isInsideSpawnBuildZone(tx, tz, spawns)) return null;
        const idx = tz * MAP_SIZE + tx;
        if (districtTileIndex[idx] >= 0) return null;
        if (occupied.has(idx) || usedCrystals.has(idx) || crystalBuildingClearance[idx] || anchorClearSet.has(idx)) {
          return null;
        }
        if (biomes[idx] !== BIOME.DIRT || walkGrid[idx] !== 1) return null;
        if (
          hasBiomeNear(tx, tz, BIOME.RAMP, 3) ||
          hasBiomeNear(tx, tz, BIOME.CLIFF, 2) ||
          hasBiomeNear(tx, tz, BIOME.FORD, 1) ||
          hasBiomeNear(tx, tz, BIOME.ASPHALT, 1)
        ) {
          return null;
        }
        const h = map.heights[idx];
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
        hSum += h;
      }
    }
    if (maxH - minH > 0.7) return null;
    return { flatH: hSum / 9 };
  };

  const clusterTarget = scaleCount(26);
  const clusterCenters: Array<{ tx: number; tz: number }> = [];
  let clustersPlaced = 0;
  const clusterPools = [dirtScatterTiles, cliffRimTiles, roadsideTiles, riverbankTiles, baseRimTiles];

  for (const pool of clusterPools) {
    for (let i = 0; i < pool.length && clustersPlaced < clusterTarget && props.length + 3 <= maxPropCap; i++) {
      const [cx, cz] = pool[i];
      if (clusterCenters.some((c) => Math.hypot(cx - c.tx, cz - c.tz) < 12)) continue;
      const padCheck = isPadSiteClear(cx, cz);
      if (!padCheck) continue;

      const rot = rng.int(0, RING_OFFSETS.length - 1);
      const chosenSlots: Array<[number, number]> = [];
      for (let k = 0; k < RING_OFFSETS.length && chosenSlots.length < 4; k++) {
        const [ox, oz] = RING_OFFSETS[(rot + k) % RING_OFFSETS.length];
        const tx = cx + ox;
        const tz = cz + oz;
        const idx = tz * MAP_SIZE + tx;
        if (districtTileIndex[idx] >= 0 || anchorClearSet.has(idx)) continue;
        if (!canPlaceProp(tx, tz, false, false, false)) continue;
        if (!farEnough(null, tx, tz, 3.4)) continue;
        const twx = (tx + 0.5) * TILE_SIZE;
        const twz = (tz + 0.5) * TILE_SIZE;
        if (
          chosenSlots.some(([sx, sz]) => Math.hypot((sx + 0.5) * TILE_SIZE - twx, (sz + 0.5) * TILE_SIZE - twz) < 3.4)
        ) {
          continue;
        }
        chosenSlots.push([tx, tz]);
      }
      if (chosenSlots.length < 2) continue;

      const maxSlots = Math.min(chosenSlots.length, maxPropCap - props.length - 1);
      if (maxSlots < 2) continue;

      // Stamp 3x3 concrete pad and reserve it
      stampConcretePad(map, cx, cz, 1, padCheck.flatH, occupied);

      const tpl = OUTPOST_CLUSTER_TEMPLATES[clustersPlaced % OUTPOST_CLUSTER_TEMPLATES.length];
      const padYaw = rng.int(0, 3) * (Math.PI * 0.5);
      addProp(tpl.padType, cx, cz, 0.96, 1.08, padYaw, 0.02);

      for (let s = 0; s < maxSlots; s++) {
        const [tx, tz] = chosenSlots[s];
        const kind = tpl.props[s % tpl.props.length];
        const yaw = Math.atan2(cx - tx, cz - tz);
        addProp(kind, tx, tz, 0.94, 1.24, yaw, 0.08);
      }

      clusterCenters.push({ tx: cx, tz: cz });
      clustersPlaced++;
    }
  }

  // River/chasm islets (acidIslet) & overhead drones (skyDrone)
  activeStage = 'acid_islet';
  const isletCap = scaleCount(44);
  let isletCount = 0;
  for (const pool of [seepTiles, marshTiles]) {
    for (let i = 0; i < pool.length && isletCount < isletCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, true, true, true) || !farEnough('acidIslet', tx, tz, 6.2)) continue;
      addProp('acidIslet', tx, tz, 0.9, 1.42);
      isletCount++;
    }
  }
  if (isletCount === 0 && !allowSparseDry) {
    for (let i = 0; i < dirtScatterTiles.length && isletCount < 3 && props.length < maxPropCap; i++) {
      const [tx, tz] = dirtScatterTiles[i];
      if (!canPlaceProp(tx, tz, false, false, true)) continue;
      addProp('acidIslet', tx, tz, 0.9, 1.25);
      isletCount++;
    }
  }

  activeStage = 'sky_drone';
  const skyCap = scaleCount(38);
  let skyCount = 0;
  for (const pool of [seepTiles, riverbankTiles, cliffRimTiles, roadsideTiles, dirtScatterTiles]) {
    for (let i = 0; i < pool.length && skyCount < skyCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, true, true, true) || !farEnough('skyDrone', tx, tz, 11.5)) continue;
      addProp('skyDrone', tx, tz, 1.0, 1.36);
      skyCount++;
    }
  }

  // Geological crags along cliff slopes & outer ridges
  activeStage = 'rock_crag';
  const cragCap = scaleCount(112);
  let cragCount = 0;
  for (const pool of [cliffSlopeTiles, cliffRimTiles, ...(isLegacy2P ? [] : [outerRidgeTiles])]) {
    for (let i = 0; i < pool.length && cragCount < cragCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, true, false) || !farEnough('rockCrag', tx, tz, 5.2)) continue;
      addProp('rockCrag', tx, tz, 0.9, 1.45);
      cragCount++;
    }
  }

  // Natural frontier trees, moss bushes & spore ferns (keeping open battlefield lanes clear!)
  activeStage = 'tree_cluster';
  const treeCap = scaleCount(300);
  let treeCount = 0;
  for (const pool of [riverbankTiles, cliffRimTiles, marshTiles, baseRimTiles, dirtScatterTiles]) {
    const cap = scaleCount(pool === riverbankTiles ? 90 : 66);
    let here = 0;
    for (let i = 0; i < pool.length && here < cap && treeCount < treeCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, true, false)) continue;
      if (!farEnough('treeCluster', tx, tz, pool === dirtScatterTiles ? 7.6 : 4.8)) continue;
      addProp('treeCluster', tx, tz, 0.92, 1.52);
      treeCount++;
      here++;
    }
  }

  activeStage = 'spore_fern';
  const fernCap = scaleCount(130);
  let fernCount = 0;
  for (const pool of [marshTiles, riverbankTiles, baseRimTiles, ...(isLegacy2P ? [] : [dirtScatterTiles])]) {
    for (let i = 0; i < pool.length && fernCount < fernCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, false, false, true) || !farEnough('sporeFern', tx, tz, 5.5)) continue;
      addProp('sporeFern', tx, tz, 0.85, 1.38);
      fernCount++;
    }
  }

  activeStage = 'bush_moss';
  const bushCap = scaleCount(178);
  let bushCount = 0;
  for (const pool of [marshTiles, riverbankTiles, cliffRimTiles, roadsideTiles, dirtScatterTiles]) {
    for (let i = 0; i < pool.length && bushCount < bushCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, false, false, true) || !farEnough('bushMoss', tx, tz, 5.5)) continue;
      addProp('bushMoss', tx, tz, 0.82, 1.36);
      bushCount++;
    }
  }

  if (anchorClearSet.size > 0) {
    let writeIdx = 0;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      const tile = map.worldToTile(p.x, p.z);
      if (!anchorClearSet.has(tile.tz * MAP_SIZE + tile.tx)) {
        props[writeIdx++] = p;
      }
    }
    props.length = writeIdx;
  }

  return {
    placementAttempts,
    propsPlaced: props.length,
  };
}
