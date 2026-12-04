/**
 * Wave 6 Frontier Diorama Vignettes, Highway/Bridge/Tunnel/Portal Dressing & Catenary/Emitter Anchors.
 *
 * Replaces open-field random building scatter with 12 cohesive multi-prop tactical diorama scenes
 * and structured infrastructure corridors using SeededRNG only (100% deterministic).
 */

import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, type SeededRNG } from '../../engine/math.js';
import {
  BIOME,
  minDistToSpawns,
  isInsideSpawnBuildZone,
  type AmbientEmitterAnchor,
  type CatenaryLink,
  type GameMapLike,
  type MapProp,
  type MapVignetteAnchor,
} from './constants.js';

import {
  WAVE6_CITY_PROP_STATS,
  WAVE6_COLORED_PROP_TYPES,
  WAVE6_PASSABLE_PROP_TYPES,
} from '../../assets/cityPropsWave6.js';

export const WAVE6_PROP_TYPES = new Set<string>(Object.keys(WAVE6_CITY_PROP_STATS));

export const PASSABLE_OVERHEAD_PROPS = WAVE6_PASSABLE_PROP_TYPES;

export const COLORED_WAVE6_PROP_TYPES = new Set<string>(WAVE6_COLORED_PROP_TYPES);

export interface VignettePlacementContext {
  map: GameMapLike;
  rng: SeededRNG;
  occupied: Set<number>;
  usedCrystals: Set<number>;
  propTileMap: Uint8Array;
  crystalBuildingClearance: Uint8Array;
  districtTileIndex: Int16Array;
  reservedClearSet?: Set<number>;
  maxPropCap: number;
  stats?: { placementAttempts: number };
  farEnough: (type: string | null, tx: number, tz: number, minDist: number) => boolean;
  registerProp: (
    type: string,
    tx: number,
    tz: number,
    scaleMin: number,
    scaleMax: number,
    yawOverride?: number | null,
    jitter?: number
  ) => MapProp | null;
}

export type PlacementSurface = 'land' | 'asphalt_overhead' | 'concrete_floor' | 'water' | 'water_or_seep' | 'bank';

export function ensureVignetteArrays(map: GameMapLike): {
  ambientEmitters: AmbientEmitterAnchor[];
  catenaryLinks: CatenaryLink[];
  vignettes: MapVignetteAnchor[];
} {
  if (!Array.isArray(map.ambientEmitters)) map.ambientEmitters = [];
  if (!Array.isArray(map.catenaryLinks)) map.catenaryLinks = [];
  if (!Array.isArray(map.vignettes)) map.vignettes = [];
  return {
    ambientEmitters: map.ambientEmitters,
    catenaryLinks: map.catenaryLinks,
    vignettes: map.vignettes,
  };
}

export function pushAmbientEmitter(
  map: GameMapLike,
  x: number,
  z: number,
  kind: AmbientEmitterAnchor['kind'],
  intensity = 0.9,
  color?: string
): void {
  const { ambientEmitters } = ensureVignetteArrays(map);
  if (ambientEmitters.length >= 160) return;
  for (let i = 0; i < ambientEmitters.length; i++) {
    const e = ambientEmitters[i];
    if (e.kind === kind && Math.hypot(e.x - x, e.z - z) < 3.0) return;
  }
  ambientEmitters.push(color ? { x, z, kind, intensity, color } : { x, z, kind, intensity });
}

export function pushCatenaryLink(
  map: GameMapLike,
  p0: { x: number; y: number; z: number },
  p1: { x: number; y: number; z: number },
  sag = 1.0,
  kind: 'power' | 'pipe' = 'power'
): void {
  const { catenaryLinks } = ensureVignetteArrays(map);
  if (catenaryLinks.length >= 96) return;
  catenaryLinks.push({
    x0: p0.x,
    y0: p0.y,
    z0: p0.z,
    x1: p1.x,
    y1: p1.y,
    z1: p1.z,
    sag,
    kind,
  });
}

function isNearProtectedTerrain(map: GameMapLike, tx: number, tz: number, checkR = 2): boolean {
  const { biomes } = map;
  for (let dz = -checkR; dz <= checkR; dz++) {
    const nz = tz + dz;
    if (nz < 0 || nz >= MAP_SIZE) continue;
    for (let dx = -checkR; dx <= checkR; dx++) {
      const nx = tx + dx;
      if (nx < 0 || nx >= MAP_SIZE) continue;
      const b = biomes[nz * MAP_SIZE + nx];
      if (b === BIOME.RAMP || b === BIOME.FORD) return true;
    }
  }
  return false;
}

function isNearBridgeOrSalvage(map: GameMapLike, tx: number, tz: number, pad = 2.6): boolean {
  const salvages = map.salvageNodes || [];
  for (let i = 0; i < salvages.length; i++) {
    if (Math.hypot(tx - salvages[i].tx, tz - salvages[i].tz) <= pad + 1.2) return true;
  }
  const bridges = map.bridges || [];
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    if (br.ax !== undefined && br.az !== undefined && Math.hypot(tx - br.ax, tz - br.az) <= pad) return true;
    if (br.bx !== undefined && br.bz !== undefined && Math.hypot(tx - br.bx, tz - br.bz) <= pad) return true;
    if (Math.hypot(tx - br.kioskTx, tz - br.kioskTz) <= 2.2) return true;
  }
  return false;
}

function hasWalkableBreathingRoom(
  map: GameMapLike,
  occupied: Set<number>,
  tx: number,
  tz: number,
  minOpen = 4
): boolean {
  let open = 0;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dz === 0) continue;
      const nx = tx + dx;
      const nz = tz + dz;
      if (nx < 1 || nx >= MAP_SIZE - 1 || nz < 1 || nz >= MAP_SIZE - 1) continue;
      const idx = nz * MAP_SIZE + nx;
      if (map.walkGrid[idx] === 1 && !occupied.has(idx)) open++;
    }
  }
  return open >= minOpen;
}

export function canPlaceOnSurface(
  ctx: VignettePlacementContext,
  type: string,
  tx: number,
  tz: number,
  surface: PlacementSurface,
  options: { minSpawnDist?: number; allowNearDistrict?: boolean; allowNearBridge?: boolean } = {}
): boolean {
  if (ctx.stats) ctx.stats.placementAttempts++;
  const { map, occupied, usedCrystals, crystalBuildingClearance, reservedClearSet } = ctx;
  if (map.props.length >= ctx.maxPropCap) return false;
  if (tx < 2 || tx >= MAP_SIZE - 2 || tz < 2 || tz >= MAP_SIZE - 2) return false;
  const idx = tz * MAP_SIZE + tx;
  if (occupied.has(idx) || usedCrystals.has(idx)) return false;
  if (reservedClearSet && reservedClearSet.has(idx)) return false;
  if (isInsideSpawnBuildZone(tx, tz, map.spawns)) return false;
  const minSpawn = options.minSpawnDist ?? 15.0;
  if (minDistToSpawns(tx, tz, map.spawns) < minSpawn) return false;

  const b = map.biomes[idx];
  const isPassable = PASSABLE_OVERHEAD_PROPS.has(type);

  if (surface === 'asphalt_overhead') {
    if (!isPassable && type !== 'sectorEdgeBlastPortal') return false;
    if (type === 'tunnelPortalArch' || type === 'tunnelRoofVentDeck') {
      return (b === BIOME.ASPHALT || b === BIOME.DIRT) && map.walkGrid[idx] === 1;
    }
    return b === BIOME.ASPHALT && map.walkGrid[idx] === 1;
  }

  if (surface === 'concrete_floor') {
    if (!isPassable) return false;
    return (b === BIOME.CONCRETE || b === BIOME.DIRT) && map.walkGrid[idx] === 1;
  }

  if (surface === 'water') {
    return b === BIOME.WATER;
  }

  if (surface === 'water_or_seep') {
    return b === BIOME.WATER || b === BIOME.SEEP;
  }

  if (surface === 'bank') {
    if (b !== BIOME.DIRT && b !== BIOME.MARSH) return false;
    if (map.walkGrid[idx] !== 1) return false;
    if (!options.allowNearBridge && isNearBridgeOrSalvage(map, tx, tz, 2.2)) return false;
    return true;
  }

  // 'land'
  if (b !== BIOME.DIRT && b !== BIOME.MARSH) return false;
  if (map.walkGrid[idx] !== 1) return false;
  if (!isPassable && crystalBuildingClearance[idx]) return false;
  if (!isPassable && isNearProtectedTerrain(map, tx, tz, 2)) return false;
  if (!options.allowNearBridge && isNearBridgeOrSalvage(map, tx, tz, 2.5)) return false;
  if (!isPassable && !hasWalkableBreathingRoom(map, occupied, tx, tz, 4)) return false;
  return true;
}

function tryPlaceVignetteProp(
  ctx: VignettePlacementContext,
  type: string,
  tx: number,
  tz: number,
  surface: PlacementSurface,
  scaleMin: number,
  scaleMax: number,
  yaw: number | null,
  options: { minSpawnDist?: number; allowNearBridge?: boolean; jitter?: number; minPeerDist?: number } = {}
): MapProp | null {
  const rx = Math.round(tx);
  const rz = Math.round(tz);
  if (!canPlaceOnSurface(ctx, type, rx, rz, surface, options)) return null;
  if (options.minPeerDist && !ctx.farEnough(type, rx, rz, options.minPeerDist)) return null;
  return ctx.registerProp(type, rx, rz, scaleMin, scaleMax, yaw, options.jitter ?? 0.08);
}

function computeRoadYaw(biomes: Uint8Array, tx: number, tz: number): number {
  const isRoad = (x: number, z: number): boolean =>
    x >= 0 && x < MAP_SIZE && z >= 0 && z < MAP_SIZE && biomes[z * MAP_SIZE + x] === BIOME.ASPHALT;
  let sx = 0;
  let sz = 0;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dz === 0) continue;
      if (!isRoad(tx + dx, tz + dz)) continue;
      // Fold opposite directions onto positive forward vector
      const dot = dx + dz * 0.001 >= 0 ? 1 : -1;
      sx += dx * dot;
      sz += dz * dot;
    }
  }
  if (Math.hypot(sx, sz) < 0.1) return 0;
  return Math.atan2(sx, sz);
}

function stampServiceConcretePad(map: GameMapLike, cx: number, cz: number, halfSpan = 1): boolean {
  const { biomes, heights, walkGrid, buildGrid, spawns } = map;
  let minH = Infinity;
  let maxH = -Infinity;
  let hSum = 0;
  let count = 0;
  for (let dz = -halfSpan; dz <= halfSpan; dz++) {
    for (let dx = -halfSpan; dx <= halfSpan; dx++) {
      const tx = cx + dx;
      const tz = cz + dz;
      if (tx < 3 || tx >= MAP_SIZE - 3 || tz < 3 || tz >= MAP_SIZE - 3) return false;
      if (isInsideSpawnBuildZone(tx, tz, spawns)) return false;
      const idx = tz * MAP_SIZE + tx;
      if (biomes[idx] !== BIOME.DIRT || walkGrid[idx] !== 1) return false;
      const h = heights[idx];
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
      hSum += h;
      count++;
    }
  }
  if (count === 0 || maxH - minH > 0.55) return false;
  const flatH = hSum / count;
  for (let dz = -halfSpan; dz <= halfSpan; dz++) {
    for (let dx = -halfSpan; dx <= halfSpan; dx++) {
      const idx = (cz + dz) * MAP_SIZE + (cx + dx);
      biomes[idx] = BIOME.CONCRETE;
      heights[idx] = flatH;
      walkGrid[idx] = 1;
      buildGrid[idx] = 0;
    }
  }
  return true;
}

function isFlatDirtBox(ctx: VignettePlacementContext, cx: number, cz: number, halfSpan: number): boolean {
  const { map, occupied, usedCrystals, crystalBuildingClearance } = ctx;
  for (let dz = -halfSpan; dz <= halfSpan; dz++) {
    for (let dx = -halfSpan; dx <= halfSpan; dx++) {
      const tx = cx + dx;
      const tz = cz + dz;
      if (tx < 4 || tx >= MAP_SIZE - 4 || tz < 4 || tz >= MAP_SIZE - 4) return false;
      if (isInsideSpawnBuildZone(tx, tz, map.spawns)) return false;
      const idx = tz * MAP_SIZE + tx;
      if (occupied.has(idx) || usedCrystals.has(idx) || crystalBuildingClearance[idx]) return false;
      if (map.biomes[idx] !== BIOME.DIRT || map.walkGrid[idx] !== 1) return false;
      if (isNearProtectedTerrain(map, tx, tz, 1)) return false;
    }
  }
  return true;
}

function recordVignette(map: GameMapLike, kind: string, name: string, tx: number, tz: number, yaw: number): void {
  const { vignettes } = ensureVignetteArrays(map);
  const w = map.tileToWorld(tx, tz);
  vignettes.push({ kind, name, cx: w.x, cz: w.z, yaw });
}

/**
 * Populate 12 cohesive multi-prop frontier diorama scenes across the map.
 */
export function populateFrontierVignettes(ctx: VignettePlacementContext): void {
  const { map, rng, districtTileIndex } = ctx;
  const { biomes, walkGrid } = map;
  ensureVignetteArrays(map);

  const usedCenters: Array<{ tx: number; tz: number }> = [];
  for (const existingV of map.vignettes || []) {
    const t = map.worldToTile(existingV.cx, existingV.cz);
    usedCenters.push({ tx: t.tx, tz: t.tz });
  }
  const farFromVignettes = (tx: number, tz: number, minD = 18): boolean => {
    for (let i = 0; i < usedCenters.length; i++) {
      if (Math.hypot(tx - usedCenters[i].tx, tz - usedCenters[i].tz) < minD) return false;
    }
    return true;
  };
  const claimCenter = (kind: string, name: string, tx: number, tz: number, yaw: number): void => {
    usedCenters.push({ tx, tz });
    recordVignette(map, kind, name, tx, tz, yaw);
  };

  // Pre-collect clean road & dirt candidates deterministically
  const roadTiles: Array<[number, number]> = [];
  const frontierDirtTiles: Array<[number, number]> = [];
  const moistGladeTiles: Array<[number, number]> = [];
  const shorelineTiles: Array<[number, number, number, number]> = []; // tx, tz, waterDx, waterDz
  const sluiceShoreTiles: Array<[number, number, number, number]> = [];

  for (let tz = 8; tz < MAP_SIZE - 8; tz += 2) {
    for (let tx = 8; tx < MAP_SIZE - 8; tx += 2) {
      const idx = tz * MAP_SIZE + tx;
      if (isInsideSpawnBuildZone(tx, tz, map.spawns)) continue;
      const dSpawn = minDistToSpawns(tx, tz, map.spawns);
      if (dSpawn < 20) continue;
      const b = biomes[idx];
      const inDist = districtTileIndex[idx] >= 0;

      if (b === BIOME.ASPHALT && walkGrid[idx] === 1 && !isNearBridgeOrSalvage(map, tx, tz, 4.0)) {
        roadTiles.push([tx, tz]);
        continue;
      }

      if ((b === BIOME.DIRT || b === BIOME.MARSH) && walkGrid[idx] === 1 && !inDist && !ctx.occupied.has(idx)) {
        if (b === BIOME.DIRT) frontierDirtTiles.push([tx, tz]);
        // Check water / seep adjacency for waterfront harbor & acid sluice scenes
        let wDx = 0;
        let wDz = 0;
        let sDx = 0;
        let sDz = 0;
        for (const [dx, dz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nb = biomes[(tz + dz) * MAP_SIZE + (tx + dx)];
          if (nb === BIOME.WATER) {
            wDx = dx;
            wDz = dz;
          } else if (nb === BIOME.SEEP) {
            sDx = dx;
            sDz = dz;
          }
        }
        if (b === BIOME.DIRT && (wDx !== 0 || wDz !== 0) && !isNearBridgeOrSalvage(map, tx, tz, 5.0)) {
          shorelineTiles.push([tx, tz, wDx, wDz]);
        } else if ((sDx !== 0 || sDz !== 0) && !isNearBridgeOrSalvage(map, tx, tz, 4.5)) {
          sluiceShoreTiles.push([tx, tz, sDx, sDz]);
        }
      }

      if ((b === BIOME.MARSH || (b === BIOME.DIRT && map.moisture[idx] >= 0.45)) && walkGrid[idx] === 1 && !inDist) {
        moistGladeTiles.push([tx, tz]);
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
  shuffle(roadTiles);
  shuffle(frontierDirtTiles);
  shuffle(moistGladeTiles);
  shuffle(shorelineTiles);
  shuffle(sluiceShoreTiles);

  // --------------------------------------------------------------------------
  // 1. Highway Toll & Gantry Checkpoint (up to 2 checkpoints on major highways)
  // --------------------------------------------------------------------------
  let tollCount = 0;
  for (let i = 0; i < roadTiles.length && tollCount < 2; i++) {
    const [tx, tz] = roadTiles[i];
    if (districtTileIndex[tz * MAP_SIZE + tx] >= 0) continue;
    if (minDistToSpawns(tx, tz, map.spawns) < 28) continue;
    if (!farFromVignettes(tx, tz, 28)) continue;
    const yaw = computeRoadYaw(biomes, tx, tz);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const px = Math.cos(yaw);
    const pz = -Math.sin(yaw);

    const gantry = tryPlaceVignetteProp(ctx, 'highwayGantrySpan', tx, tz, 'asphalt_overhead', 1.0, 1.12, yaw, {
      minSpawnDist: 24,
      jitter: 0.04,
    });
    if (!gantry) continue;

    tryPlaceVignetteProp(
      ctx,
      'highwayTollBooth',
      tx + px * 2.2,
      tz + pz * 2.2,
      'land',
      0.95,
      1.08,
      yaw + Math.PI * 0.5
    );
    tryPlaceVignetteProp(
      ctx,
      'highwayTollBooth',
      tx - px * 2.2,
      tz - pz * 2.2,
      'land',
      0.95,
      1.08,
      yaw - Math.PI * 0.5
    );
    tryPlaceVignetteProp(
      ctx,
      'jerseyBarrierRun',
      tx + px * 2.0 + fx * 2.4,
      tz + pz * 2.0 + fz * 2.4,
      'land',
      0.95,
      1.05,
      yaw
    );
    tryPlaceVignetteProp(
      ctx,
      'jerseyBarrierRun',
      tx - px * 2.0 - fx * 2.4,
      tz - pz * 2.0 - fz * 2.4,
      'land',
      0.95,
      1.05,
      yaw
    );
    tryPlaceVignetteProp(
      ctx,
      'cantileverSignMast',
      tx + px * 2.3 - fx * 3.2,
      tz + pz * 2.3 - fz * 3.2,
      'land',
      0.98,
      1.1,
      yaw
    );
    tryPlaceVignetteProp(
      ctx,
      'checkpointBarricade',
      tx - px * 2.2 + fx * 2.8,
      tz - pz * 2.2 + fz * 2.8,
      'land',
      0.95,
      1.08,
      yaw
    );
    tryPlaceVignetteProp(
      ctx,
      'highwayLightPylon',
      tx + px * 2.4 + fx * 4.0,
      tz + pz * 2.4 + fz * 4.0,
      'land',
      0.98,
      1.1,
      yaw + Math.PI * 0.5
    );

    claimCenter('highway_toll_checkpoint', `Sector Toll Checkpoint ${tollCount + 1}`, tx, tz, yaw);
    tollCount++;
  }

  // --------------------------------------------------------------------------
  // 2. Convoy Wreckage & Scavenger Barricade (2 sites)
  // --------------------------------------------------------------------------
  let convoyCount = 0;
  for (let i = 0; i < frontierDirtTiles.length && convoyCount < 2; i++) {
    const [tx, tz] = frontierDirtTiles[i];
    if (!farFromVignettes(tx, tz, 24)) continue;
    if (!isFlatDirtBox(ctx, tx, tz, 2)) continue;
    const yaw = rng.range(0, Math.PI * 2);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const px = Math.cos(yaw);
    const pz = -Math.sin(yaw);

    const truck = tryPlaceVignetteProp(ctx, 'convoyWreckTruck', tx, tz, 'land', 1.0, 1.15, yaw + 0.25, {
      minSpawnDist: 20,
    });
    if (!truck) continue;
    tryPlaceVignetteProp(
      ctx,
      'convoyWreckTruck',
      tx - fx * 2.6 + px * 0.8,
      tz - fz * 2.6 + pz * 0.8,
      'land',
      0.95,
      1.08,
      yaw - 0.42
    );
    tryPlaceVignetteProp(
      ctx,
      'checkpointBarricade',
      tx + px * 2.1 + fx * 1.1,
      tz + pz * 2.1 + fz * 1.1,
      'land',
      0.95,
      1.1,
      yaw + Math.PI * 0.4
    );
    tryPlaceVignetteProp(
      ctx,
      'jerseyBarrierRun',
      tx - px * 2.1 - fx * 1.0,
      tz - pz * 2.1 - fz * 1.0,
      'land',
      0.94,
      1.06,
      yaw
    );
    tryPlaceVignetteProp(
      ctx,
      'steamVentGrate',
      tx + fx * 1.8 - px * 1.2,
      tz + fz * 1.8 - pz * 1.2,
      'land',
      0.95,
      1.05,
      yaw
    );
    tryPlaceVignetteProp(
      ctx,
      'cyberCrateCluster',
      tx + px * 1.8 - fx * 1.8,
      tz + pz * 1.8 - fz * 1.8,
      'land',
      0.94,
      1.12,
      yaw + 0.5
    );

    pushAmbientEmitter(map, truck.x, truck.z, 'flare', 0.95, '#ff6d2e');
    pushAmbientEmitter(map, truck.x + fx * 2.2, truck.z + fz * 2.2, 'steam', 0.75);
    claimCenter('convoy_wreckage', `Ambushed Convoy ${convoyCount + 1}`, tx, tz, yaw);
    convoyCount++;
  }

  // --------------------------------------------------------------------------
  // 3. Orbital Refuel & Vending Rest Stop (2 sites near roads)
  // --------------------------------------------------------------------------
  let restCount = 0;
  for (let i = 0; i < frontierDirtTiles.length && restCount < 2; i++) {
    const [tx, tz] = frontierDirtTiles[i];
    if (!farFromVignettes(tx, tz, 26)) continue;
    // Prefer near asphalt road
    let nearRoad = false;
    let roadYaw = 0;
    for (let dz = -5; dz <= 5 && !nearRoad; dz++) {
      for (let dx = -5; dx <= 5; dx++) {
        const nx = tx + dx;
        const nz = tz + dz;
        if (
          nx >= 2 &&
          nx < MAP_SIZE - 2 &&
          nz >= 2 &&
          nz < MAP_SIZE - 2 &&
          biomes[nz * MAP_SIZE + nx] === BIOME.ASPHALT
        ) {
          nearRoad = true;
          roadYaw = computeRoadYaw(biomes, nx, nz);
          break;
        }
      }
    }
    if (!nearRoad) continue;
    if (!isFlatDirtBox(ctx, tx, tz, 2)) continue;
    if (!stampServiceConcretePad(map, tx, tz, 1)) continue;

    tryPlaceVignetteProp(ctx, 'hologramProjectorPad', tx, tz, 'concrete_floor', 0.96, 1.08, roadYaw, {
      jitter: 0.02,
    });
    const fx = Math.sin(roadYaw);
    const fz = Math.cos(roadYaw);
    const px = Math.cos(roadYaw);
    const pz = -Math.sin(roadYaw);
    const fuel = tryPlaceVignetteProp(ctx, 'fuelCanopyBay', tx + px * 2.3, tz + pz * 2.3, 'land', 0.98, 1.1, roadYaw);
    tryPlaceVignetteProp(
      ctx,
      'vendingKioskRow',
      tx - px * 2.3,
      tz - pz * 2.3,
      'land',
      0.96,
      1.08,
      roadYaw + Math.PI * 0.5
    );
    tryPlaceVignetteProp(
      ctx,
      'highwayLightPylon',
      tx + fx * 2.2 + px * 2.1,
      tz + fz * 2.2 + pz * 2.1,
      'land',
      0.98,
      1.1,
      roadYaw
    );
    const wCenter = map.tileToWorld(tx, tz);
    pushAmbientEmitter(map, wCenter.x, wCenter.z, 'hologram', 0.95, '#38ecff');
    if (fuel) pushAmbientEmitter(map, fuel.x, fuel.z, 'flare', 0.55, '#ffb444');
    claimCenter('orbital_refuel_stop', `Orbital Refuel Stop ${restCount + 1}`, tx, tz, roadYaw);
    restCount++;
  }

  // --------------------------------------------------------------------------
  // 4. Geothermal Pipeline & Flare Station (2 sites)
  // --------------------------------------------------------------------------
  const geoTargets: Array<[number, number]> = [];
  if (Array.isArray(map.geoVents)) {
    for (const gv of map.geoVents) {
      geoTargets.push([gv.tx + 4, gv.tz]);
    }
  }
  for (let i = 0; i < frontierDirtTiles.length && geoTargets.length < 24; i++) {
    geoTargets.push(frontierDirtTiles[i]);
  }
  let flareCount = 0;
  for (let i = 0; i < geoTargets.length && flareCount < 2; i++) {
    const [tx, tz] = geoTargets[i];
    if (!farFromVignettes(tx, tz, 24)) continue;
    if (!isFlatDirtBox(ctx, tx, tz, 1)) continue;
    const yaw = (i % 2) * (Math.PI * 0.5);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const px = Math.cos(yaw);
    const pz = -Math.sin(yaw);

    const flare = tryPlaceVignetteProp(ctx, 'industrialFlareStack', tx, tz, 'land', 1.0, 1.16, yaw, {
      minSpawnDist: 20,
    });
    if (!flare) continue;
    const tank = tryPlaceVignetteProp(ctx, 'storageTankCluster', tx + px * 2.4, tz + pz * 2.4, 'land', 0.96, 1.12, yaw);
    const valve = tryPlaceVignetteProp(
      ctx,
      'pipelineJunctionValve',
      tx - fx * 2.2,
      tz - fz * 2.2,
      'land',
      0.96,
      1.08,
      yaw
    );
    tryPlaceVignetteProp(ctx, 'pipelineSegmentRun', tx - fx * 4.2, tz - fz * 4.2, 'land', 0.96, 1.08, yaw);
    tryPlaceVignetteProp(ctx, 'pipelineSegmentRun', tx + fx * 2.2, tz + fz * 2.2, 'land', 0.96, 1.08, yaw);

    pushAmbientEmitter(map, flare.x, flare.z, 'flare', 1.15, '#ff7722');
    if (tank && valve) {
      pushCatenaryLink(
        map,
        { x: tank.x, y: tank.y + 2.1, z: tank.z },
        { x: valve.x, y: valve.y + 1.6, z: valve.z },
        0.55,
        'pipe'
      );
    }
    claimCenter('geothermal_flare_station', `Geothermal Flare Station ${flareCount + 1}`, tx, tz, yaw);
    flareCount++;
  }

  // --------------------------------------------------------------------------
  // 5. Monorail Transfer Overpass (along maglevRoute or district plaza)
  // --------------------------------------------------------------------------
  const maglevPts = Array.isArray(map.maglevRoute) ? map.maglevRoute : [];
  if (maglevPts.length >= 2) {
    let monoCount = 0;
    for (let i = 0; i < maglevPts.length && monoCount < 2; i += Math.max(1, Math.floor(maglevPts.length / 3))) {
      const cur = maglevPts[i];
      const next = maglevPts[(i + 1) % maglevPts.length];
      const railYaw = Math.atan2(next.x - cur.x, next.z - cur.z);
      const px = Math.cos(railYaw);
      const pz = -Math.sin(railYaw);
      const fx = Math.sin(railYaw);
      const fz = Math.cos(railYaw);

      const st = tryPlaceVignetteProp(
        ctx,
        'monorailStation',
        cur.tx + px * 2.2,
        cur.tz + pz * 2.2,
        'land',
        0.96,
        1.12,
        railYaw
      );
      if (!st) continue;
      tryPlaceVignetteProp(ctx, 'monorailGantry', cur.tx - px * 2.2, cur.tz - pz * 2.2, 'land', 0.96, 1.1, railYaw);
      tryPlaceVignetteProp(
        ctx,
        'vendingKioskRow',
        cur.tx + px * 4.2,
        cur.tz + pz * 4.2,
        'land',
        0.94,
        1.06,
        railYaw + Math.PI * 0.5
      );
      tryPlaceVignetteProp(
        ctx,
        'highwayLightPylon',
        cur.tx + px * 2.5 + fx * 2.6,
        cur.tz + pz * 2.5 + fz * 2.6,
        'land',
        0.96,
        1.08,
        railYaw
      );
      // Look for nearby asphalt tile for crosswalkSignalArch
      for (let dz = -4; dz <= 4; dz++) {
        let placedArch = false;
        for (let dx = -4; dx <= 4; dx++) {
          const ax = cur.tx + dx;
          const az = cur.tz + dz;
          if (
            ax >= 2 &&
            ax < MAP_SIZE - 2 &&
            az >= 2 &&
            az < MAP_SIZE - 2 &&
            biomes[az * MAP_SIZE + ax] === BIOME.ASPHALT
          ) {
            const aYaw = computeRoadYaw(biomes, ax, az);
            if (tryPlaceVignetteProp(ctx, 'crosswalkSignalArch', ax, az, 'asphalt_overhead', 0.98, 1.08, aYaw)) {
              placedArch = true;
              break;
            }
          }
        }
        if (placedArch) break;
      }
      claimCenter('monorail_transfer_overpass', `Monorail Transfer ${monoCount + 1}`, cur.tx, cur.tz, railYaw);
      monoCount++;
    }
  }

  // --------------------------------------------------------------------------
  // 6. Waterfront Cargo Harbor (when BIOME.WATER exists)
  // --------------------------------------------------------------------------
  let harborCount = 0;
  for (let i = 0; i < shorelineTiles.length && harborCount < 2; i++) {
    const [tx, tz, wDx, wDz] = shorelineTiles[i];
    if (!farFromVignettes(tx, tz, 24)) continue;
    // Verify at least 3x3 water pocket in the water direction
    let waterTiles = 0;
    for (let step = 1; step <= 4; step++) {
      for (let side = -1; side <= 1; side++) {
        const wx = tx + wDx * step - wDz * side;
        const wz = tz + wDz * step + wDx * side;
        if (
          wx >= 1 &&
          wx < MAP_SIZE - 1 &&
          wz >= 1 &&
          wz < MAP_SIZE - 1 &&
          biomes[wz * MAP_SIZE + wx] === BIOME.WATER
        ) {
          waterTiles++;
        }
      }
    }
    if (waterTiles < 6) continue;

    const waterYaw = Math.atan2(wDx, wDz);
    const tangentX = -wDz;
    const tangentZ = wDx;

    const quay = tryPlaceVignetteProp(ctx, 'harborQuayWall', tx, tz, 'bank', 0.98, 1.12, waterYaw, {
      minSpawnDist: 18,
    });
    if (!quay) continue;

    tryPlaceVignetteProp(ctx, 'harborQuayWall', tx + tangentX * 2, tz + tangentZ * 2, 'bank', 0.98, 1.12, waterYaw);
    let crane: MapProp | null = null;
    for (let r = 0; r <= 2 && !crane; r++) {
      for (let dz = -r; dz <= r && !crane; dz++) {
        for (let dx = -r; dx <= r && !crane; dx++) {
          crane = tryPlaceVignetteProp(
            ctx,
            'craneGantryRail',
            tx - wDx * 2 + tangentX + dx,
            tz - wDz * 2 + tangentZ + dz,
            'land',
            0.98,
            1.14,
            waterYaw
          );
        }
      }
    }
    let lighthouse: MapProp | null = null;
    for (let r = 0; r <= 3 && !lighthouse; r++) {
      for (let dz = -r; dz <= r && !lighthouse; dz++) {
        for (let dx = -r; dx <= r && !lighthouse; dx++) {
          lighthouse = tryPlaceVignetteProp(
            ctx,
            'harborBeaconLighthouse',
            tx - tangentX * 2 - wDx + dx,
            tz - tangentZ * 2 - wDz + dz,
            'bank',
            1.0,
            1.16,
            waterYaw
          );
        }
      }
    }
    let bargePlaced = false;
    for (const [step, side] of [
      [2, 1],
      [2, -1],
      [2, 0],
      [3, 1],
      [3, -1],
      [3, 0],
    ]) {
      if (
        tryPlaceVignetteProp(
          ctx,
          'mooredCargoBarge',
          tx + wDx * step + tangentX * side,
          tz + wDz * step + tangentZ * side,
          'water',
          0.98,
          1.12,
          waterYaw + Math.PI * 0.5
        )
      ) {
        bargePlaced = true;
        break;
      }
    }
    void bargePlaced;
    tryPlaceVignetteProp(
      ctx,
      'floatingChannelBuoy',
      tx + wDx * 4 - tangentX * 2,
      tz + wDz * 4 - tangentZ * 2,
      'water',
      0.94,
      1.08,
      waterYaw
    );
    tryPlaceVignetteProp(
      ctx,
      'floatingChannelBuoy',
      tx + wDx * 5 + tangentX * 3,
      tz + wDz * 5 + tangentZ * 3,
      'water',
      0.94,
      1.08,
      waterYaw
    );

    if (lighthouse) {
      pushAmbientEmitter(map, lighthouse.x, lighthouse.z, 'flare', 0.9, '#55eeff');
    }
    claimCenter('waterfront_cargo_harbor', `Waterfront Cargo Harbor ${harborCount + 1}`, tx, tz, waterYaw);
    harborCount++;
  }

  // If map had no BIOME.WATER (e.g., dry desert map), place craneGantryRail in an industrial frontier yard
  if (harborCount === 0) {
    for (let i = 0; i < frontierDirtTiles.length; i++) {
      const [tx, tz] = frontierDirtTiles[i];
      if (!farFromVignettes(tx, tz, 18)) continue;
      if (tryPlaceVignetteProp(ctx, 'craneGantryRail', tx, tz, 'land', 0.98, 1.12, 0)) break;
    }
  }

  // --------------------------------------------------------------------------
  // 7. High-Voltage Corridor (chained utilityPowerPylon runs with CatenaryLink)
  // --------------------------------------------------------------------------
  const buildPowerCorridor = (startTx: number, startTz: number, dx: number, dz: number, steps: number): void => {
    const placedPylons: MapProp[] = [];
    const yaw = Math.atan2(dx, dz);
    for (let s = 0; s < steps; s++) {
      const targetTx = clamp(Math.round(startTx + dx * s * 8), 8, MAP_SIZE - 9);
      const targetTz = clamp(Math.round(startTz + dz * s * 8), 8, MAP_SIZE - 9);
      let pylon: MapProp | null = null;
      for (let r = 0; r <= 3 && !pylon; r++) {
        for (let oz = -r; oz <= r && !pylon; oz++) {
          for (let ox = -r; ox <= r && !pylon; ox++) {
            const ptx = targetTx + ox;
            const ptz = targetTz + oz;
            if (districtTileIndex[ptz * MAP_SIZE + ptx] >= 0) continue;
            pylon = tryPlaceVignetteProp(ctx, 'utilityPowerPylon', ptx, ptz, 'land', 0.98, 1.12, yaw, {
              minSpawnDist: 17,
              minPeerDist: 10,
            });
          }
        }
      }
      if (pylon) {
        if (placedPylons.length > 0) {
          const prev = placedPylons[placedPylons.length - 1];
          const span = Math.hypot(pylon.x - prev.x, pylon.z - prev.z);
          if (span >= 8 && span <= 28) {
            pushCatenaryLink(
              map,
              { x: prev.x, y: prev.y + 4.1 * prev.scale, z: prev.z },
              { x: pylon.x, y: pylon.y + 4.1 * pylon.scale, z: pylon.z },
              clamp(span * 0.08, 0.7, 1.6),
              'power'
            );
          }
        }
        placedPylons.push(pylon);
      }
    }
    if (placedPylons.length >= 2) {
      const mid = placedPylons[Math.floor(placedPylons.length / 2)];
      const t = map.worldToTile(mid.x, mid.z);
      claimCenter('high_voltage_corridor', 'High-Voltage Transmission Line', t.tx, t.tz, yaw);
    }
  };
  buildPowerCorridor(28, 30, 1, 0.28, 7);
  buildPowerCorridor(162, 160, -1, -0.28, 7);

  // --------------------------------------------------------------------------
  // 8. Subterranean Tunnel Portal & Roof Vent Deck (at map.tunnels endpoints + cliff passes)
  // --------------------------------------------------------------------------
  const tunnels = Array.isArray(map.tunnels) ? map.tunnels : [];
  let tunnelPortalsPlaced = 0;
  for (let i = 0; i < tunnels.length; i++) {
    const tun = tunnels[i];
    const px = Math.cos(tun.yaw);
    const pz = -Math.sin(tun.yaw);
    const fx = Math.sin(tun.yaw);
    const fz = Math.cos(tun.yaw);

    // Place roofed portal arches cleanly where each tunnel enters/exits a cliff
    let pA = false;
    for (const step of [0, 1, -1, 2, -2]) {
      if (
        tryPlaceVignetteProp(
          ctx,
          'tunnelPortalArch',
          tun.ax + fx * step,
          tun.az + fz * step,
          'asphalt_overhead',
          1.0,
          1.12,
          tun.yaw,
          {
            minSpawnDist: 10,
            allowNearBridge: true,
          }
        )
      ) {
        pA = true;
        break;
      }
    }
    let pB = false;
    for (const step of [0, -1, 1, -2, 2]) {
      if (
        tryPlaceVignetteProp(
          ctx,
          'tunnelPortalArch',
          tun.bx + fx * step,
          tun.bz + fz * step,
          'asphalt_overhead',
          1.0,
          1.12,
          tun.yaw + Math.PI,
          {
            minSpawnDist: 10,
            allowNearBridge: true,
          }
        )
      ) {
        pB = true;
        break;
      }
    }

    // Tile roofed vent deck slabs along the bore between both portals
    let pDeck = Boolean(
      tryPlaceVignetteProp(ctx, 'tunnelRoofVentDeck', tun.cx, tun.cz, 'asphalt_overhead', 0.98, 1.1, tun.yaw, {
        minSpawnDist: 10,
        allowNearBridge: true,
      })
    );
    const spanLen = Math.max(4, Math.hypot(tun.bx - tun.ax, tun.bz - tun.az));
    const roofSteps = Math.max(2, Math.round(spanLen / 2.6));
    for (let s = 1; s < roofSteps; s++) {
      const t = s / roofSteps;
      const rx = tun.ax + (tun.bx - tun.ax) * t;
      const rz = tun.az + (tun.bz - tun.az) * t;
      if (
        tryPlaceVignetteProp(ctx, 'tunnelRoofVentDeck', rx, rz, 'asphalt_overhead', 0.98, 1.1, tun.yaw, {
          minSpawnDist: 10,
          allowNearBridge: true,
          minPeerDist: 2.0,
        })
      ) {
        pDeck = true;
      }
    }
    if (pA || pB || pDeck) tunnelPortalsPlaced++;

    for (const [ex, ez] of [
      [tun.ax, tun.az],
      [tun.bx, tun.bz],
    ]) {
      tryPlaceVignetteProp(ctx, 'concreteRetainingWall', ex + px * 2.2, ez + pz * 2.2, 'bank', 0.96, 1.1, tun.yaw);
      tryPlaceVignetteProp(ctx, 'concreteRetainingWall', ex - px * 2.2, ez - pz * 2.2, 'bank', 0.96, 1.1, tun.yaw);
      const w = map.tileToWorld(ex, ez);
      pushAmbientEmitter(map, w.x, w.z, 'vent', 0.95, '#ff8e3c');
    }
    pushAmbientEmitter(map, tun.x, tun.z, 'vent', 1.0, '#ff8e3c');
    claimCenter('tunnel_portal_deck', `Subterranean Tunnel ${i + 1}`, tun.cx, tun.cz, tun.yaw);
  }

  // Fallback cliff-pass tunnel framing if no off-spawn cliff-bore tunnels were placed
  if (tunnelPortalsPlaced === 0) {
    for (let i = 0; i < roadTiles.length; i++) {
      const [tx, tz] = roadTiles[i];
      const yaw = computeRoadYaw(biomes, tx, tz);
      const px = Math.cos(yaw);
      const pz = -Math.sin(yaw);
      let nearCliff = false;
      for (let dist = 2; dist <= 5 && !nearCliff; dist++) {
        for (const side of [-1, 1]) {
          const cx2 = clamp(Math.round(tx + px * side * dist), 0, MAP_SIZE - 1);
          const cz2 = clamp(Math.round(tz + pz * side * dist), 0, MAP_SIZE - 1);
          if (biomes[cz2 * MAP_SIZE + cx2] === BIOME.CLIFF) {
            nearCliff = true;
            break;
          }
        }
      }
      if (!nearCliff) continue;
      if (tryPlaceVignetteProp(ctx, 'tunnelPortalArch', tx, tz, 'asphalt_overhead', 1.0, 1.1, yaw)) {
        let placedDeck = false;
        for (const step of [3, -3, 2, -2, 1, -1]) {
          if (
            tryPlaceVignetteProp(
              ctx,
              'tunnelRoofVentDeck',
              tx + Math.sin(yaw) * step,
              tz + Math.cos(yaw) * step,
              'asphalt_overhead',
              0.98,
              1.08,
              yaw
            )
          ) {
            placedDeck = true;
            break;
          }
        }
        if (!placedDeck) {
          for (let r = 1; r <= 3 && !placedDeck; r++) {
            for (let dz = -r; dz <= r && !placedDeck; dz++) {
              for (let dx = -r; dx <= r && !placedDeck; dx++) {
                if (
                  tryPlaceVignetteProp(ctx, 'tunnelRoofVentDeck', tx + dx, tz + dz, 'asphalt_overhead', 0.98, 1.08, yaw)
                ) {
                  placedDeck = true;
                }
              }
            }
          }
        }
        tryPlaceVignetteProp(ctx, 'concreteRetainingWall', tx + px * 2.2, tz + pz * 2.2, 'bank', 0.96, 1.1, yaw);
        const w = map.tileToWorld(tx, tz);
        pushAmbientEmitter(map, w.x, w.z, 'vent', 0.9, '#ff8e3c');
        claimCenter('tunnel_portal_deck', 'Canyon Pass Overdeck', tx, tz, yaw);
        break;
      }
    }
  }

  // --------------------------------------------------------------------------
  // 9. Sector Edge Blast Portal (at map.edgePortals)
  // --------------------------------------------------------------------------
  const edgePortals = Array.isArray(map.edgePortals) ? map.edgePortals : [];
  for (let i = 0; i < edgePortals.length; i++) {
    const ep = edgePortals[i];
    const px = Math.cos(ep.yaw);
    const pz = -Math.sin(ep.yaw);
    tryPlaceVignetteProp(ctx, 'sectorEdgeBlastPortal', ep.tx, ep.tz, 'asphalt_overhead', 1.0, 1.14, ep.yaw, {
      minSpawnDist: 14,
      allowNearBridge: true,
    });
    tryPlaceVignetteProp(ctx, 'jerseyBarrierRun', ep.tx + px * 2.2, ep.tz + pz * 2.2, 'land', 0.96, 1.08, ep.yaw);
    tryPlaceVignetteProp(ctx, 'jerseyBarrierRun', ep.tx - px * 2.2, ep.tz - pz * 2.2, 'land', 0.96, 1.08, ep.yaw);
    tryPlaceVignetteProp(
      ctx,
      'highwayLightPylon',
      ep.tx + px * 2.6 + Math.sin(ep.yaw) * 2.0,
      ep.tz + pz * 2.6 + Math.cos(ep.yaw) * 2.0,
      'land',
      0.98,
      1.1,
      ep.yaw
    );
    pushAmbientEmitter(map, ep.x, ep.z, 'hologram', 1.0, '#44f0ff');
    pushAmbientEmitter(map, ep.x + px * 1.4, ep.z + pz * 1.4, 'vent', 0.85, '#ffaa44');
    claimCenter('sector_edge_blast_portal', ep.label || `Edge Portal ${i + 1}`, ep.tx, ep.tz, ep.yaw);
  }

  // --------------------------------------------------------------------------
  // 10. Bio-Reclamation Conservatory Glade (2 sites on moist pockets)
  // --------------------------------------------------------------------------
  let gladeCount = 0;
  const gladePool = moistGladeTiles.length > 0 ? moistGladeTiles : frontierDirtTiles;
  for (let i = 0; i < gladePool.length && gladeCount < 2; i++) {
    const [tx, tz] = gladePool[i];
    if (!farFromVignettes(tx, tz, 22)) continue;
    const yaw = rng.range(0, Math.PI * 2);
    const arch = tryPlaceVignetteProp(ctx, 'overgrownConservatoryArch', tx, tz, 'land', 1.0, 1.14, yaw, {
      minSpawnDist: 18,
    });
    if (!arch) continue;

    for (let k = 0; k < 4; k++) {
      const a = yaw + (k * Math.PI) / 2 + 0.4;
      tryPlaceVignetteProp(
        ctx,
        'cyberPineGrove',
        tx + Math.cos(a) * 2.5,
        tz + Math.sin(a) * 2.5,
        'land',
        0.95,
        1.25,
        a
      );
    }
    tryPlaceVignetteProp(ctx, 'steamVentGrate', tx + 1.5, tz - 1.5, 'land', 0.94, 1.06, yaw);
    tryPlaceVignetteProp(ctx, 'sporeFern', tx - 1.5, tz + 1.5, 'land', 0.92, 1.24, yaw);
    pushAmbientEmitter(map, arch.x, arch.z, 'mist', 0.9, '#44f5a8');
    claimCenter('bio_conservatory_glade', `Reclamation Conservatory ${gladeCount + 1}`, tx, tz, yaw);
    gladeCount++;
  }

  // --------------------------------------------------------------------------
  // 11. Logistics Helipad & Supply Depot (2 sites)
  // --------------------------------------------------------------------------
  let heliCount = 0;
  for (let i = 0; i < frontierDirtTiles.length && heliCount < 2; i++) {
    const [tx, tz] = frontierDirtTiles[i];
    if (!farFromVignettes(tx, tz, 26)) continue;
    if (!isFlatDirtBox(ctx, tx, tz, 2)) continue;
    if (!stampServiceConcretePad(map, tx, tz, 1)) continue;

    const yaw = (heliCount % 2) * (Math.PI * 0.5);
    tryPlaceVignetteProp(ctx, 'supplyHelipad', tx, tz, 'concrete_floor', 1.0, 1.1, yaw, { jitter: 0.02 });
    tryPlaceVignetteProp(ctx, 'storageTankCluster', tx + 2.3, tz - 1.5, 'land', 0.95, 1.1, yaw);
    tryPlaceVignetteProp(ctx, 'checkpointBarricade', tx - 2.3, tz + 1.6, 'land', 0.95, 1.08, yaw + Math.PI * 0.5);
    tryPlaceVignetteProp(ctx, 'highwayLightPylon', tx + 2.2, tz + 2.2, 'land', 0.96, 1.08, yaw);
    tryPlaceVignetteProp(ctx, 'cyberCrateCluster', tx - 2.2, tz - 2.2, 'land', 0.94, 1.12, yaw);

    const wCenter = map.tileToWorld(tx, tz);
    pushAmbientEmitter(map, wCenter.x, wCenter.z, 'hologram', 0.9, '#38f0ff');
    claimCenter('logistics_helipad_depot', `Logistics Helipad ${heliCount + 1}`, tx, tz, yaw);
    heliCount++;
  }

  // --------------------------------------------------------------------------
  // 12. Harbor/Canal Acid Sluice Control (2 sites)
  // --------------------------------------------------------------------------
  const sluiceCandidates = sluiceShoreTiles.length > 0 ? sluiceShoreTiles : shorelineTiles;
  let sluiceCount = 0;
  for (let i = 0; i < sluiceCandidates.length && sluiceCount < 2; i++) {
    const [tx, tz, wDx, wDz] = sluiceCandidates[i];
    if (!farFromVignettes(tx, tz, 22)) continue;
    const yaw = Math.atan2(wDx, wDz);
    const tangentX = -wDz;
    const tangentZ = wDx;

    const gate = tryPlaceVignetteProp(ctx, 'acidSluiceGate', tx, tz, 'bank', 0.98, 1.12, yaw, {
      minSpawnDist: 18,
    });
    if (!gate) continue;
    tryPlaceVignetteProp(ctx, 'concreteRetainingWall', tx + tangentX * 2, tz + tangentZ * 2, 'bank', 0.96, 1.08, yaw);
    tryPlaceVignetteProp(
      ctx,
      'highwayLightPylon',
      tx - tangentX * 2 - wDx,
      tz - tangentZ * 2 - wDz,
      'bank',
      0.96,
      1.08,
      yaw
    );
    tryPlaceVignetteProp(
      ctx,
      'floatingChannelBuoy',
      tx + wDx * 2 + tangentX,
      tz + wDz * 2 + tangentZ,
      'water_or_seep',
      0.94,
      1.06,
      yaw
    );
    tryPlaceVignetteProp(
      ctx,
      'floatingChannelBuoy',
      tx + wDx * 3 - tangentX,
      tz + wDz * 3 - tangentZ,
      'water_or_seep',
      0.94,
      1.06,
      yaw
    );
    pushAmbientEmitter(map, gate.x, gate.z, 'steam', 0.9, '#88ff77');
    claimCenter('acid_sluice_control', `Canal Sluice Control ${sluiceCount + 1}`, tx, tz, yaw);
    sluiceCount++;
  }
}

/**
 * Dress major highways with roadside lights, guardrails, sound walls, cantilever signs,
 * overhead gantry/lantern arches, and bridgeheads with abutment/pier/suspension structures.
 */
export function populateHighwayAndBridgeDressing(ctx: VignettePlacementContext): void {
  const { map, rng, districtTileIndex } = ctx;
  const { biomes, walkGrid } = map;

  // 1. Bridgehead Abutments, Suspension Pylons & Channel Pier Columns (bridges + dry-ground viaducts)
  const bridges = [
    ...(Array.isArray(map.bridges) ? map.bridges : []),
    ...(Array.isArray(map.viaducts) ? map.viaducts : []),
  ];
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    const ax = br.ax ?? br.tx;
    const az = br.az ?? br.tz;
    const bx = br.bx ?? br.tx;
    const bz = br.bz ?? br.tz;
    const yaw = br.yaw ?? Math.atan2(bx - ax, bz - az);
    const px = Math.cos(yaw);
    const pz = -Math.sin(yaw);

    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    for (const [ex, ez, dir] of [
      [ax, az, -1],
      [bx, bz, 1],
    ]) {
      for (const side of [1, -1]) {
        let placedAbutment = false;
        for (const back of [0, 1, 2, -1]) {
          for (const lat of [2.4, 3.2]) {
            if (
              tryPlaceVignetteProp(
                ctx,
                'bridgeAbutmentWall',
                ex + px * side * lat + fx * dir * back,
                ez + pz * side * lat + fz * dir * back,
                'bank',
                0.96,
                1.1,
                yaw,
                {
                  allowNearBridge: true,
                  minPeerDist: 3.5,
                }
              )
            ) {
              placedAbutment = true;
              break;
            }
          }
          if (placedAbutment) break;
        }
      }
    }

    const mx = (ax + bx) * 0.5;
    const mz = (az + bz) * 0.5;
    const p1x = ax + (bx - ax) * 0.35;
    const p1z = az + (bz - az) * 0.35;
    const p2x = ax + (bx - ax) * 0.65;
    const p2z = az + (bz - az) * 0.65;
    for (const [sx, sz] of [
      [p1x + px * 2.5, p1z + pz * 2.5],
      [p2x - px * 2.5, p2z - pz * 2.5],
    ]) {
      if (
        !tryPlaceVignetteProp(ctx, 'bridgeSuspensionPylon', sx, sz, 'bank', 0.98, 1.12, yaw, {
          allowNearBridge: true,
          minPeerDist: 4.0,
        })
      ) {
        tryPlaceVignetteProp(ctx, 'bridgeSuspensionPylon', sx, sz, 'water_or_seep', 0.98, 1.12, yaw, {
          allowNearBridge: true,
          minPeerDist: 4.0,
        });
      }
    }
    if (
      !tryPlaceVignetteProp(ctx, 'bridgePierColumn', mx + px * 2.2, mz + pz * 2.2, 'water_or_seep', 0.96, 1.1, yaw, {
        allowNearBridge: true,
        minPeerDist: 3.5,
      })
    ) {
      tryPlaceVignetteProp(ctx, 'bridgePierColumn', mx + px * 2.2, mz + pz * 2.2, 'bank', 0.96, 1.1, yaw, {
        allowNearBridge: true,
        minPeerDist: 3.5,
      });
    }
    if (
      !tryPlaceVignetteProp(ctx, 'bridgePierColumn', mx - px * 2.2, mz - pz * 2.2, 'water_or_seep', 0.96, 1.1, yaw, {
        allowNearBridge: true,
        minPeerDist: 3.5,
      })
    ) {
      tryPlaceVignetteProp(ctx, 'bridgePierColumn', mx - px * 2.2, mz - pz * 2.2, 'bank', 0.96, 1.1, yaw, {
        allowNearBridge: true,
        minPeerDist: 3.5,
      });
    }
  }

  // 2. Periodic Highway Roadside Dressing (outside spawn zones, preserving open road clearance)
  const shoulderSamples: Array<[number, number, number]> = [];
  const roadSamples: Array<[number, number, number]> = [];
  for (let tz = 8; tz < MAP_SIZE - 8; tz += 3) {
    for (let tx = 8; tx < MAP_SIZE - 8; tx += 3) {
      const idx = tz * MAP_SIZE + tx;
      if (biomes[idx] !== BIOME.ASPHALT || walkGrid[idx] !== 1) continue;
      if (isInsideSpawnBuildZone(tx, tz, map.spawns)) continue;
      if (minDistToSpawns(tx, tz, map.spawns) < 16) continue;
      if (isNearBridgeOrSalvage(map, tx, tz, 4.0)) continue;
      const yaw = computeRoadYaw(biomes, tx, tz);
      roadSamples.push([tx, tz, yaw]);
      const px = Math.cos(yaw);
      const pz = -Math.sin(yaw);
      const side = (tx + tz) % 2 === 0 ? 1 : -1;
      const stx = Math.round(tx + px * side * 2.0);
      const stz = Math.round(tz + pz * side * 2.0);
      if (stx >= 3 && stx < MAP_SIZE - 3 && stz >= 3 && stz < MAP_SIZE - 3) {
        shoulderSamples.push([stx, stz, yaw]);
      }
    }
  }

  let lightCount = 0;
  let guardrailCount = 0;
  let soundWallCount = 0;
  let signMastCount = 0;
  let barrierCount = 0;
  for (let i = 0; i < shoulderSamples.length && map.props.length < ctx.maxPropCap; i++) {
    const [tx, tz, yaw] = shoulderSamples[i];
    const inDist = districtTileIndex[tz * MAP_SIZE + tx] >= 0;
    const roll = rng.next();
    if (!inDist && lightCount < 32 && roll < 0.34) {
      if (
        tryPlaceVignetteProp(ctx, 'highwayLightPylon', tx, tz, 'land', 0.96, 1.1, yaw + Math.PI * 0.5, {
          minPeerDist: 14.0,
        })
      ) {
        lightCount++;
      }
    } else if (!inDist && guardrailCount < 22 && roll < 0.54) {
      if (
        tryPlaceVignetteProp(ctx, 'roadsideGuardrail', tx, tz, 'land', 0.95, 1.08, yaw, {
          minPeerDist: 12.0,
        })
      ) {
        guardrailCount++;
      }
    } else if (soundWallCount < 16 && roll < 0.7) {
      if (
        tryPlaceVignetteProp(ctx, 'highwaySoundWall', tx, tz, 'land', 0.96, 1.1, yaw, {
          minPeerDist: 15.0,
        })
      ) {
        soundWallCount++;
      }
    } else if (signMastCount < 12 && roll < 0.85) {
      if (
        tryPlaceVignetteProp(ctx, 'cantileverSignMast', tx, tz, 'land', 0.98, 1.12, yaw, {
          minPeerDist: 22.0,
        })
      ) {
        signMastCount++;
      }
    } else if (barrierCount < 16) {
      if (
        tryPlaceVignetteProp(ctx, 'jerseyBarrierRun', tx, tz, 'land', 0.94, 1.06, yaw, {
          minPeerDist: 16.0,
        })
      ) {
        barrierCount++;
      }
    }
  }

  // 3. Passable Overhead Arches along avenues & district entrances
  let gantryCount = 0;
  let crosswalkCount = 0;
  let lanternCount = 0;
  for (let i = 0; i < roadSamples.length && map.props.length < ctx.maxPropCap; i++) {
    const [tx, tz, yaw] = roadSamples[i];
    const dIdx = districtTileIndex[tz * MAP_SIZE + tx];
    if (dIdx >= 0) {
      const d = map.urbanDistricts[dIdx];
      if (d?.kind === 'bio_civic' && lanternCount < 10) {
        if (
          tryPlaceVignetteProp(ctx, 'neonLanternArch', tx, tz, 'asphalt_overhead', 0.98, 1.1, yaw, {
            minPeerDist: 18.0,
          })
        ) {
          lanternCount++;
        }
      } else if (crosswalkCount < 12) {
        if (
          tryPlaceVignetteProp(ctx, 'crosswalkSignalArch', tx, tz, 'asphalt_overhead', 0.98, 1.08, yaw, {
            minPeerDist: 18.0,
          })
        ) {
          crosswalkCount++;
        }
      }
    } else if (gantryCount < 8) {
      if (
        tryPlaceVignetteProp(ctx, 'highwayGantrySpan', tx, tz, 'asphalt_overhead', 1.0, 1.12, yaw, {
          minPeerDist: 28.0,
        })
      ) {
        gantryCount++;
      }
    } else if (lanternCount < 8 && (lanternCount < 3 || rng.next() < 0.35)) {
      if (
        tryPlaceVignetteProp(ctx, 'neonLanternArch', tx, tz, 'asphalt_overhead', 0.98, 1.1, yaw, {
          minPeerDist: 22.0,
        })
      ) {
        lanternCount++;
      }
    }
  }
}

export function getWorldBoundsCheck(wx: number, wz: number): boolean {
  return wx >= 2.0 && wx <= WORLD_SIZE - 2.0 && wz >= 2.0 && wz <= WORLD_SIZE - 2.0 && TILE_SIZE > 0;
}
