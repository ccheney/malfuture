/**
 * Terrain biome painters, elevation/ramp/water/seep sculptors, upsampling, and A* connectivity guarantees.
 */

import { TILE_SIZE, MAP_SIZE, clamp, lerp } from '../../engine/math.js';
import {
  BIOME,
  LEGACY_GEN_SIZE,
  MAPGEN_VERSION,
  fbm2D,
  distToSegment,
  getSpawnZoneBounds,
  isInsideSpawnBuildZone,
  type TilePoint,
  type SpawnPoint,
  type MapDataFields,
  type MapTunnel,
  type GameMapLike,
  type CraterBounds,
  type FlattenCraterBounds,
} from './constants.js';
import { inspectPolylineAndStampCrossings, precomputeCrossingCandidates, type CrossingCandidate } from './crossings.js';
import { sculptCraterOnMap, flattenCraterAreaOnMap } from './terrainMesh.js';

export interface RollingHillsOptions {
  baseHeight?: number;
  amplitude?: number;
  frequency?: number;
  duneWeight?: number;
  duneAngle?: number;
}

export interface TerracedPlateauOptions {
  cliffThickness?: number;
  minSpawnDist?: number;
  chamfer?: number;
}

export interface UpsampleGridSet {
  heights: Float32Array;
  biomes: Uint8Array;
  moisture: Float32Array;
  walkGrid: Uint8Array;
  buildGrid: Uint8Array;
}

export interface ConnectivityMapInput {
  spawns: readonly SpawnPoint[];
  biomes: Uint8Array;
  walkGrid: Uint8Array;
  buildGrid: Uint8Array;
  heights: Float32Array;
  moisture?: Float32Array;
  size?: number;
  autoBridges?: Array<[number, number, number, number, number]>;
  tunnels?: MapTunnel[];
}

export function paintCliffMesa(
  cx: number,
  cz: number,
  radius: number,
  height: number,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  seed: number,
  spawns: readonly TilePoint[],
  gridSize = MAP_SIZE,
  preserveWater = false
): void {
  const spawnKeepout = 13.0 * (gridSize / LEGACY_GEN_SIZE);
  const minX = Math.max(2, Math.floor(cx - radius - 2));
  const maxX = Math.min(gridSize - 3, Math.ceil(cx + radius + 2));
  const minZ = Math.max(2, Math.floor(cz - radius - 2));
  const maxZ = Math.min(gridSize - 3, Math.ceil(cz + radius + 2));
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      let nearSpawn = false;
      for (let i = 0; i < spawns.length; i++) {
        if (Math.hypot(tx - spawns[i].tx, tz - spawns[i].tz) <= spawnKeepout) {
          nearSpawn = true;
          break;
        }
      }
      if (nearSpawn) continue;
      const jitter = (fbm2D(tx * 0.14, tz * 0.14, seed + 53) - 0.5) * 1.6;
      if (Math.hypot(tx - cx, tz - cz) + jitter <= radius) {
        const idx = tz * gridSize + tx;
        const b = biomes[idx];
        if (b === BIOME.ASPHALT || b === BIOME.CONCRETE) continue;
        if (preserveWater && (b === BIOME.WATER || b === BIOME.SEEP || b === BIOME.FORD)) continue;
        biomes[idx] = BIOME.CLIFF;
        heights[idx] = height;
        walkGrid[idx] = 0;
        buildGrid[idx] = 0;
      }
    }
  }
}

export function ensureCrystalPocketWalkable(
  cx: number,
  cz: number,
  radius: number,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  spawns: readonly TilePoint[],
  targetHeight = 0.15
): void {
  const r2 = radius * radius;
  const minX = Math.max(3, Math.floor(cx - radius));
  const maxX = Math.min(MAP_SIZE - 4, Math.ceil(cx + radius));
  const minZ = Math.max(3, Math.floor(cz - radius));
  const maxZ = Math.min(MAP_SIZE - 4, Math.ceil(cz + radius));
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if (isInsideSpawnBuildZone(tx, tz, spawns)) continue;
      const dx = tx - cx;
      const dz = tz - cz;
      if (dx * dx + dz * dz > r2) continue;
      const idx = tz * MAP_SIZE + tx;
      if (biomes[idx] === BIOME.CLIFF || biomes[idx] === BIOME.SEEP || biomes[idx] === BIOME.WATER) {
        biomes[idx] = BIOME.DIRT;
        heights[idx] = targetHeight;
        walkGrid[idx] = 1;
        buildGrid[idx] = 1;
      }
    }
  }
}

/**
 * Adds smooth undulating rolling hills or broad armor dunes across natural DIRT tiles.
 */
export function paintRollingHills(
  heights: Float32Array,
  biomes: Uint8Array,
  seed: number,
  opts: RollingHillsOptions = {},
  gridSize = MAP_SIZE
): void {
  const baseH = opts.baseHeight ?? 0.25;
  const amp = opts.amplitude ?? 0.62;
  const freq = opts.frequency ?? 0.036;
  const duneWeight = opts.duneWeight ?? 0.0;
  const duneAngle = opts.duneAngle ?? 0.65;
  const cosA = Math.cos(duneAngle);
  const sinA = Math.sin(duneAngle);

  for (let tz = 0; tz < gridSize; tz++) {
    for (let tx = 0; tx < gridSize; tx++) {
      const idx = tz * gridSize + tx;
      if (biomes[idx] !== BIOME.DIRT) continue;
      const roll = (fbm2D(tx * freq, tz * freq, seed + 307, 3) - 0.5) * 2.0;
      const detail = (fbm2D(tx * freq * 2.2, tz * freq * 2.2, seed + 613, 2) - 0.5) * 0.45;
      let h = baseH + (roll + detail * 0.4) * amp;
      if (duneWeight > 0) {
        const proj = tx * cosA + tz * sinA;
        const perp = -tx * sinA + tz * cosA;
        const warp = (fbm2D(tx * 0.03, tz * 0.03, seed + 881) - 0.5) * 9.0;
        const wave = Math.sin((proj + warp) * 0.22) * 0.5 + Math.cos(perp * 0.09) * 0.25;
        h += wave * duneWeight;
      }
      heights[idx] = h;
    }
  }
}

/**
 * Stamps a flat buildable elevated plateau (>= 1.8m high) framed by a CLIFF escarpment ring.
 */
export function paintTerracedPlateau(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  plateauHeight: number,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  seed: number,
  spawns: readonly TilePoint[],
  opts: TerracedPlateauOptions = {},
  gridSize = MAP_SIZE
): void {
  const h = Math.max(1.85, plateauHeight);
  const cliffThick = opts.cliffThickness ?? 2.2;
  const minDistFromSpawn = (opts.minSpawnDist ?? 13.5) * (gridSize / LEGACY_GEN_SIZE);
  const chamfer = opts.chamfer ?? 0.18;
  const minX = Math.max(2, Math.floor(cx - rx - cliffThick - 2));
  const maxX = Math.min(gridSize - 3, Math.ceil(cx + rx + cliffThick + 2));
  const minZ = Math.max(2, Math.floor(cz - rz - cliffThick - 2));
  const maxZ = Math.min(gridSize - 3, Math.ceil(cz + rz + cliffThick + 2));

  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      let tooClose = false;
      for (let i = 0; i < spawns.length; i++) {
        if (Math.hypot(tx - spawns[i].tx, tz - spawns[i].tz) <= minDistFromSpawn) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      const idx = tz * gridSize + tx;
      if (biomes[idx] === BIOME.ASPHALT || biomes[idx] === BIOME.CONCRETE || biomes[idx] === BIOME.RAMP) continue;

      const jitter = (fbm2D(tx * 0.12, tz * 0.12, seed + 79) - 0.5) * 0.08;
      const nx = Math.abs(tx - cx) / Math.max(1, rx);
      const nz = Math.abs(tz - cz) / Math.max(1, rz);
      // Rounded super-ellipse / chamfered plateau silhouette
      const normDist = Math.pow(Math.pow(nx, 2.6) + Math.pow(nz, 2.6), 1 / 2.6) + jitter * chamfer;
      const outerMargin = cliffThick / Math.max(2, Math.min(rx, rz));

      if (normDist <= 1.0) {
        biomes[idx] = BIOME.DIRT;
        heights[idx] = h;
        walkGrid[idx] = 1;
        buildGrid[idx] = 1;
      } else if (normDist <= 1.0 + outerMargin) {
        biomes[idx] = BIOME.CLIFF;
        heights[idx] = Math.max(heights[idx], h * 0.72);
        walkGrid[idx] = 0;
        buildGrid[idx] = 0;
      }
    }
  }
}

/**
 * Carves a smooth driveable switchback ramp (BIOME.RAMP) connecting two elevations cleanly.
 */
export function paintSwitchbackRamp(
  waypoints: ReadonlyArray<readonly number[]>,
  halfWidth: number,
  hStart: number,
  hEnd: number,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  gridSize = MAP_SIZE
): void {
  if (!Array.isArray(waypoints) || waypoints.length < 2) return;
  const segLens: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const d = Math.hypot(waypoints[i + 1][0] - waypoints[i][0], waypoints[i + 1][1] - waypoints[i][1]);
    segLens.push(d);
    totalLen += d;
  }
  totalLen = Math.max(1e-4, totalLen);

  let minX = gridSize - 1;
  let maxX = 0;
  let minZ = gridSize - 1;
  let maxZ = 0;
  for (const [wx, wz] of waypoints) {
    minX = Math.min(minX, Math.floor(wx - halfWidth - 2));
    maxX = Math.max(maxX, Math.ceil(wx + halfWidth + 2));
    minZ = Math.min(minZ, Math.floor(wz - halfWidth - 2));
    maxZ = Math.max(maxZ, Math.ceil(wz + halfWidth + 2));
  }
  minX = clamp(minX, 2, gridSize - 3);
  maxX = clamp(maxX, 2, gridSize - 3);
  minZ = clamp(minZ, 2, gridSize - 3);
  maxZ = clamp(maxZ, 2, gridSize - 3);

  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      let bestDist = Infinity;
      let bestProgress = 0;
      let accum = 0;
      for (let i = 0; i < waypoints.length - 1; i++) {
        const [ax, az] = waypoints[i];
        const [bx, bz] = waypoints[i + 1];
        const lenSq = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
        const t = clamp(((tx - ax) * (bx - ax) + (tz - az) * (bz - az)) / lenSq, 0, 1);
        const px = ax + (bx - ax) * t;
        const pz = az + (bz - az) * t;
        const d = Math.hypot(tx - px, tz - pz);
        if (d < bestDist) {
          bestDist = d;
          bestProgress = (accum + segLens[i] * t) / totalLen;
        }
        accum += segLens[i];
      }
      if (bestDist <= halfWidth) {
        const idx = tz * gridSize + tx;
        biomes[idx] = BIOME.RAMP;
        heights[idx] = lerp(hStart, hEnd, bestProgress);
        walkGrid[idx] = 1;
        buildGrid[idx] = 0;
      }
    }
  }
}

/**
 * Paints a navigable deep teal-blue BIOME.WATER canal/river polyline.
 */
export function paintWaterStream(
  points: ReadonlyArray<readonly number[]>,
  waterRadius: number,
  bankRadius: number,
  biomes: Uint8Array,
  heights: Float32Array,
  moisture: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  seed: number,
  gridSize = MAP_SIZE
): void {
  for (let p = 0; p < points.length - 1; p++) {
    const [ax, az] = points[p];
    const [bx, bz] = points[p + 1];
    const minX = Math.max(1, Math.floor(Math.min(ax, bx) - bankRadius - 2));
    const maxX = Math.min(gridSize - 2, Math.ceil(Math.max(ax, bx) + bankRadius + 2));
    const minZ = Math.max(1, Math.floor(Math.min(az, bz) - bankRadius - 2));
    const maxZ = Math.min(gridSize - 2, Math.ceil(Math.max(az, bz) + bankRadius + 2));
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const idx = tz * gridSize + tx;
        if (biomes[idx] === BIOME.ASPHALT || biomes[idx] === BIOME.CONCRETE || biomes[idx] === BIOME.RAMP) continue;
        const rawD = distToSegment(tx, tz, ax, az, bx, bz);
        if (rawD > bankRadius + 0.8) continue;
        const jitter = (fbm2D(tx * 0.13, tz * 0.13, seed + 37) - 0.5) * 1.4;
        const d = rawD + jitter;
        if (d <= waterRadius) {
          biomes[idx] = BIOME.WATER;
          heights[idx] = -0.86;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (d <= bankRadius && biomes[idx] !== BIOME.WATER) {
          heights[idx] = Math.min(
            heights[idx],
            lerp(-0.2, 0.14, (d - waterRadius) / Math.max(0.5, bankRadius - waterRadius))
          );
          moisture[idx] = Math.max(moisture[idx], 0.65);
          buildGrid[idx] = 0;
        }
      }
    }
  }
}

/**
 * Paints an organic coastal bay / harbor basin of BIOME.WATER.
 */
export function paintWaterBay(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  biomes: Uint8Array,
  heights: Float32Array,
  moisture: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  seed: number,
  gridSize = MAP_SIZE
): void {
  const minX = Math.max(1, Math.floor(cx - rx - 3));
  const maxX = Math.min(gridSize - 2, Math.ceil(cx + rx + 3));
  const minZ = Math.max(1, Math.floor(cz - rz - 3));
  const maxZ = Math.min(gridSize - 2, Math.ceil(cz + rz + 3));
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const idx = tz * gridSize + tx;
      if (biomes[idx] === BIOME.ASPHALT || biomes[idx] === BIOME.CONCRETE || biomes[idx] === BIOME.RAMP) continue;
      const nx = (tx - cx) / Math.max(1, rx);
      const nz = (tz - cz) / Math.max(1, rz);
      const jitter = (fbm2D(tx * 0.09, tz * 0.09, seed + 193) - 0.5) * 0.24;
      const d = Math.hypot(nx, nz) + jitter;
      if (d <= 1.0) {
        biomes[idx] = BIOME.WATER;
        heights[idx] = -0.88;
        moisture[idx] = 1.0;
        walkGrid[idx] = 0;
        buildGrid[idx] = 0;
      } else if (d <= 1.22 && biomes[idx] !== BIOME.WATER) {
        heights[idx] = Math.min(heights[idx], 0.08);
        moisture[idx] = Math.max(moisture[idx], 0.68);
      }
    }
  }
}

/**
 * Paints a shallow navigable BIOME.FORD crossing across WATER or SEEP channels.
 */
export function paintFordCrossing(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  halfWidth: number,
  biomes: Uint8Array,
  heights: Float32Array,
  moisture: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  depth = -0.22,
  gridSize = MAP_SIZE
): void {
  const minX = Math.max(2, Math.floor(Math.min(ax, bx) - halfWidth - 1));
  const maxX = Math.min(gridSize - 3, Math.ceil(Math.max(ax, bx) + halfWidth + 1));
  const minZ = Math.max(2, Math.floor(Math.min(az, bz) - halfWidth - 1));
  const maxZ = Math.min(gridSize - 3, Math.ceil(Math.max(az, bz) + halfWidth + 1));
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if (distToSegment(tx, tz, ax, az, bx, bz) <= halfWidth) {
        const idx = tz * gridSize + tx;
        const curB = biomes[idx];
        if (curB !== BIOME.WATER && curB !== BIOME.SEEP && curB !== BIOME.MARSH) continue;
        biomes[idx] = BIOME.FORD;
        heights[idx] = depth;
        moisture[idx] = Math.max(moisture[idx], 0.9);
        walkGrid[idx] = 1;
        buildGrid[idx] = 0;
      }
    }
  }
}

export function paintSeepStream(
  points: ReadonlyArray<readonly number[]>,
  seepRadius: number,
  marshRadius: number,
  biomes: Uint8Array,
  heights: Float32Array,
  moisture: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  seed: number,
  gridSize = MAP_SIZE
): void {
  for (let p = 0; p < points.length - 1; p++) {
    const [ax, az] = points[p];
    const [bx, bz] = points[p + 1];
    const minX = Math.max(1, Math.floor(Math.min(ax, bx) - marshRadius - 2));
    const maxX = Math.min(gridSize - 2, Math.ceil(Math.max(ax, bx) + marshRadius + 2));
    const minZ = Math.max(1, Math.floor(Math.min(az, bz) - marshRadius - 2));
    const maxZ = Math.min(gridSize - 2, Math.ceil(Math.max(az, bz) + marshRadius + 2));
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const idx = tz * gridSize + tx;
        if (biomes[idx] === BIOME.ASPHALT || biomes[idx] === BIOME.CONCRETE) continue;
        const rawD = distToSegment(tx, tz, ax, az, bx, bz);
        if (rawD > marshRadius + 0.7) continue;
        const jitter = (fbm2D(tx * 0.14, tz * 0.14, seed + 19) - 0.5) * 1.3;
        const d = rawD + jitter;
        if (d <= seepRadius) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.6;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (d <= marshRadius) {
          if (biomes[idx] !== BIOME.SEEP) {
            biomes[idx] = BIOME.MARSH;
            heights[idx] = Math.min(heights[idx], -0.18);
            moisture[idx] = Math.max(
              moisture[idx],
              clamp(1.0 - (d - seepRadius) / (marshRadius - seepRadius + 0.1), 0.58, 0.96)
            );
            buildGrid[idx] = 0;
          }
        }
      }
    }
  }
}

export function stampSalvagePad(
  node: TilePoint,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array
): void {
  const { tx: cx, tz: cz } = node;
  const h = heights[cz * MAP_SIZE + cx] > -0.2 ? heights[cz * MAP_SIZE + cx] : 0.2;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      const tx = cx + dx;
      const tz = cz + dz;
      if (tx < 1 || tx >= MAP_SIZE - 1 || tz < 1 || tz >= MAP_SIZE - 1) continue;
      const idx = tz * MAP_SIZE + tx;
      if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) {
        if (biomes[idx] !== BIOME.ASPHALT) {
          biomes[idx] = BIOME.CONCRETE;
          heights[idx] = h;
        }
      } else if (biomes[idx] === BIOME.CLIFF || biomes[idx] === BIOME.SEEP || biomes[idx] === BIOME.WATER) {
        biomes[idx] = BIOME.DIRT;
        heights[idx] = h;
      }
      walkGrid[idx] = 1;
      buildGrid[idx] = 0;
    }
  }
}

export function stampBaseZones(
  spawns: readonly SpawnPoint[],
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  moisture: Float32Array,
  baseHeight: number
): void {
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    const { minX, maxX, minZ, maxZ } = getSpawnZoneBounds(s);

    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        if (tx < 0 || tx >= MAP_SIZE || tz < 0 || tz >= MAP_SIZE) continue;
        const idx = tz * MAP_SIZE + tx;
        const inConcretePad = Math.abs(tx - s.tx) <= 7 && Math.abs(tz - s.tz) <= 7;
        biomes[idx] = inConcretePad ? BIOME.CONCRETE : BIOME.DIRT;
        heights[idx] = baseHeight;
        walkGrid[idx] = 1;
        buildGrid[idx] = 1;
        moisture[idx] = inConcretePad ? 0.08 : 0.16;
      }
    }
  }
}

export function upsampleTerrainToMapSize(
  srcSize: number,
  dstSize: number,
  src: UpsampleGridSet,
  dst: UpsampleGridSet
): void {
  if (srcSize === dstSize) {
    dst.heights.set(src.heights);
    dst.biomes.set(src.biomes);
    dst.moisture.set(src.moisture);
    dst.walkGrid.set(src.walkGrid);
    dst.buildGrid.set(src.buildGrid);
    return;
  }

  const ratio = srcSize / dstSize;
  const isNavPath = (b: number): boolean => b === BIOME.ASPHALT || b === BIOME.RAMP || b === BIOME.FORD;
  const isWaterOrSeep = (b: number): boolean => b === BIOME.WATER || b === BIOME.SEEP;

  for (let tz = 0; tz < dstSize; tz++) {
    const v = clamp((tz + 0.5) * ratio - 0.5, 0, srcSize - 1);
    const z0 = Math.floor(v);
    const z1 = Math.min(srcSize - 1, z0 + 1);
    const fz = v - z0;
    const nz = clamp(Math.round(v), 0, srcSize - 1);

    for (let tx = 0; tx < dstSize; tx++) {
      const u = clamp((tx + 0.5) * ratio - 0.5, 0, srcSize - 1);
      const x0 = Math.floor(u);
      const x1 = Math.min(srcSize - 1, x0 + 1);
      const fx = u - x0;
      const nx = clamp(Math.round(u), 0, srcSize - 1);

      const dstIdx = tz * dstSize + tx;
      const nIdx = nz * srcSize + nx;
      const dstBiome = src.biomes[nIdx];

      dst.biomes[dstIdx] = dstBiome;
      dst.walkGrid[dstIdx] = src.walkGrid[nIdx];
      dst.buildGrid[dstIdx] = src.buildGrid[nIdx];

      const i00 = z0 * srcSize + x0;
      const i10 = z0 * srcSize + x1;
      const i01 = z1 * srcSize + x0;
      const i11 = z1 * srcSize + x1;

      dst.moisture[dstIdx] = lerp(
        lerp(src.moisture[i00], src.moisture[i10], fx),
        lerp(src.moisture[i01], src.moisture[i11], fx),
        fz
      );

      // Biome-aware bilinear height interpolation: smooth hills/ramps without dipping bridges into water/seep
      const w00 = (1 - fx) * (1 - fz);
      const w10 = fx * (1 - fz);
      const w01 = (1 - fx) * fz;
      const w11 = fx * fz;
      const indices = [i00, i10, i01, i11];
      const weights = [w00, w10, w01, w11];

      let hSum = 0;
      let wSum = 0;
      for (let k = 0; k < 4; k++) {
        const cIdx = indices[k];
        const sb = src.biomes[cIdx];
        let match = false;
        if (isWaterOrSeep(dstBiome)) {
          match = isWaterOrSeep(sb);
        } else if (dstBiome === BIOME.CLIFF) {
          match = sb === BIOME.CLIFF;
        } else {
          match = sb !== BIOME.CLIFF && !isWaterOrSeep(sb);
        }
        if (match) {
          hSum += src.heights[cIdx] * weights[k];
          wSum += weights[k];
        }
      }
      dst.heights[dstIdx] = wSum > 1e-5 ? hSum / wSum : src.heights[nIdx];
    }
  }

  // Road/bridge/ramp 4-connectivity continuity fix after nearest-neighbor upsampling
  for (let pass = 0; pass < 2; pass++) {
    for (let tz = 1; tz < dstSize - 1; tz++) {
      for (let tx = 1; tx < dstSize - 1; tx++) {
        const idx = tz * dstSize + tx;
        const b = dst.biomes[idx];
        const w = dst.walkGrid[idx] === 1 && b !== BIOME.CLIFF && !isWaterOrSeep(b);
        if (!w) {
          const bL = dst.biomes[idx - 1];
          const bR = dst.biomes[idx + 1];
          const bU = dst.biomes[idx - dstSize];
          const bD = dst.biomes[idx + dstSize];
          if (isNavPath(bL) && isNavPath(bR)) {
            dst.biomes[idx] = bL;
            dst.walkGrid[idx] = 1;
            dst.heights[idx] = 0.5 * (dst.heights[idx - 1] + dst.heights[idx + 1]);
          } else if (isNavPath(bU) && isNavPath(bD)) {
            dst.biomes[idx] = bU;
            dst.walkGrid[idx] = 1;
            dst.heights[idx] = 0.5 * (dst.heights[idx - dstSize] + dst.heights[idx + dstSize]);
          }
        }
      }
    }

    // Eliminate diagonal-only pinches on roads/bridges/ramps/fords so A* corner-cutting never blocks
    for (let tz = 1; tz < dstSize - 2; tz++) {
      for (let tx = 1; tx < dstSize - 2; tx++) {
        const i00 = tz * dstSize + tx;
        const i10 = i00 + 1;
        const i01 = i00 + dstSize;
        const i11 = i01 + 1;
        const ok = (k: number): boolean =>
          dst.walkGrid[k] === 1 && dst.biomes[k] !== BIOME.CLIFF && !isWaterOrSeep(dst.biomes[k]);
        if (isNavPath(dst.biomes[i00]) && isNavPath(dst.biomes[i11]) && !ok(i10) && !ok(i01)) {
          dst.biomes[i10] = dst.biomes[i00];
          dst.walkGrid[i10] = 1;
          dst.heights[i10] = 0.5 * (dst.heights[i00] + dst.heights[i11]);
        } else if (isNavPath(dst.biomes[i10]) && isNavPath(dst.biomes[i01]) && !ok(i00) && !ok(i11)) {
          dst.biomes[i00] = dst.biomes[i10];
          dst.walkGrid[i00] = 1;
          dst.heights[i00] = 0.5 * (dst.heights[i10] + dst.heights[i01]);
        }
      }
    }
  }
}

export function ensureMapConnectivity(map: ConnectivityMapInput): void {
  const { spawns, biomes, walkGrid, heights } = map;
  if (!Array.isArray(spawns) || spawns.length < 2) return;
  const size = map.size || MAP_SIZE;
  const N = size * size;
  const visited = new Uint8Array(N);
  const isPassable = (idx: number): boolean => {
    if (walkGrid[idx] !== 1) return false;
    const b = biomes[idx];
    return b !== BIOME.CLIFF && b !== BIOME.SEEP && b !== BIOME.WATER;
  };
  const canStep = (aIdx: number, bIdx: number): boolean => {
    if (biomes[aIdx] === BIOME.RAMP || biomes[bIdx] === BIOME.RAMP) return true;
    return Math.abs(heights[aIdx] - heights[bIdx]) <= 1.45;
  };

  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;
  const startIdx = spawns[0].tz * size + spawns[0].tx;
  visited[startIdx] = 1;
  queue[tail++] = startIdx;

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % size;
    const cz = (cur - cx) / size;
    const neighbors = [
      cx + 1 < size ? cur + 1 : -1,
      cx - 1 >= 0 ? cur - 1 : -1,
      cz + 1 < size ? cur + size : -1,
      cz - 1 >= 0 ? cur - size : -1,
    ];
    for (let k = 0; k < 4; k++) {
      const nIdx = neighbors[k];
      if (nIdx < 0 || visited[nIdx] || !isPassable(nIdx) || !canStep(cur, nIdx)) continue;
      visited[nIdx] = 1;
      queue[tail++] = nIdx;
    }
  }

  // If any spawn is disconnected, route to nearest reachable tile and buy crossings via crossings.ts (never pave bare water)
  const autoBridges = map.autoBridges || [];
  const tunnels = map.tunnels || [];
  const seenBridgeMidpoints: Array<{ ax: number; az: number; bx: number; bz: number; mx: number; mz: number }> = [];
  for (let i = 0; i < autoBridges.length; i++) {
    const ab = autoBridges[i];
    seenBridgeMidpoints.push({
      ax: ab[0],
      az: ab[1],
      bx: ab[2],
      bz: ab[3],
      mx: (ab[0] + ab[2]) * 0.5,
      mz: (ab[1] + ab[3]) * 0.5,
    });
  }
  const seenTunnelMidpoints = tunnels.map((t) => ({ x: (t.ax + t.bx) * 0.5, z: (t.az + t.bz) * 0.5 }));

  const findNearestReachable = (sx: number, sz: number): [number, number] => {
    let bestTx = Math.round(size * 0.5);
    let bestTz = Math.round(size * 0.5);
    let bestD2 = Infinity;
    for (let tz = 2; tz < size - 2; tz += 2) {
      for (let tx = 2; tx < size - 2; tx += 2) {
        if (!visited[tz * size + tx]) continue;
        const d2 = (tx - sx) * (tx - sx) + (tz - sz) * (tz - sz);
        if (d2 < bestD2) {
          bestD2 = d2;
          bestTx = tx;
          bestTz = tz;
        }
      }
    }
    return [bestTx, bestTz];
  };

  for (let i = 1; i < spawns.length; i++) {
    const s = spawns[i];
    if (visited[s.tz * size + s.tx]) continue;
    const [targetTx, targetTz] = findNearestReachable(s.tx, s.tz);

    // Coarse 4x4 A* using precomputeCrossingCandidates so water/cliff spans use valid crossings
    const cellStep = 4;
    const cw = Math.ceil(size / cellStep);
    const cN = cw * cw;
    const emptyKeepout = new Uint8Array(N);
    const crossingMap = precomputeCrossingCandidates({
      biomes,
      heights,
      walkGrid,
      fineKeepout: emptyKeepout,
      spawns,
      gridSize: size,
      cellStep,
      cw,
      mode: 'highway',
      maxBridgeSpan: 44,
    });

    const sx = clamp(Math.floor(s.tx / cellStep), 1, cw - 2);
    const sz = clamp(Math.floor(s.tz / cellStep), 1, cw - 2);
    const ex = clamp(Math.floor(targetTx / cellStep), 1, cw - 2);
    const ez = clamp(Math.floor(targetTz / cellStep), 1, cw - 2);
    const startCell = sz * cw + sx;
    const goalCell = ez * cw + ex;

    const gScore = new Int32Array(cN).fill(0x3fffffff);
    const cameFrom = new Int32Array(cN).fill(-1);
    const cameCrossing: Array<CrossingCandidate | null> = new Array(cN).fill(null);
    const closed = new Uint8Array(cN);
    const open: number[] = [startCell];
    gScore[startCell] = 0;
    let found = false;

    const dirs: ReadonlyArray<readonly [number, number, number]> = [
      [1, 0, 100],
      [-1, 0, 100],
      [0, 1, 100],
      [0, -1, 100],
      [1, 1, 141],
      [1, -1, 141],
      [-1, 1, 141],
      [-1, -1, 141],
    ];

    while (open.length > 0) {
      let bestPos = 0;
      let bestF = Infinity;
      for (let oi = 0; oi < open.length; oi++) {
        const c = open[oi];
        const cx = c % cw;
        const cz = (c - cx) / cw;
        const f = gScore[c] + (Math.abs(ex - cx) + Math.abs(ez - cz)) * 100;
        if (f < bestF || (f === bestF && c < open[bestPos])) {
          bestF = f;
          bestPos = oi;
        }
      }
      const cur = open[bestPos];
      open[bestPos] = open[open.length - 1];
      open.pop();
      if (closed[cur]) continue;
      if (cur === goalCell) {
        found = true;
        break;
      }
      closed[cur] = 1;
      const cx = cur % cw;
      const cz = (cur - cx) / cw;

      for (let d = 0; d < dirs.length; d++) {
        const nx = cx + dirs[d][0];
        const nz = cz + dirs[d][1];
        if (nx < 1 || nx >= cw - 1 || nz < 1 || nz >= cw - 1) continue;
        const nIdx = nz * cw + nx;
        if (closed[nIdx]) continue;
        const nTx = clamp(nx * cellStep + 2, 2, size - 3);
        const nTz = clamp(nz * cellStep + 2, 2, size - 3);
        const nb = biomes[nTz * size + nTx];
        if (nb === BIOME.WATER || nb === BIOME.SEEP || nb === BIOME.CLIFF) continue;
        const tentG = gScore[cur] + dirs[d][2];
        if (tentG < gScore[nIdx]) {
          gScore[nIdx] = tentG;
          cameFrom[nIdx] = cur;
          cameCrossing[nIdx] = null;
          open.push(nIdx);
        }
      }
      const cands = crossingMap.get(cur);
      if (cands) {
        for (let ci = 0; ci < cands.length; ci++) {
          const cand = cands[ci];
          if (closed[cand.toCell]) continue;
          const tentG = gScore[cur] + cand.arcCost;
          if (tentG < gScore[cand.toCell]) {
            gScore[cand.toCell] = tentG;
            cameFrom[cand.toCell] = cur;
            cameCrossing[cand.toCell] = cand;
            open.push(cand.toCell);
          }
        }
      }
    }

    let pts: Array<[number, number]>;
    if (found) {
      const rev: Array<[number, number]> = [[targetTx, targetTz]];
      let trace = goalCell;
      while (trace >= 0 && trace !== startCell) {
        const cross = cameCrossing[trace];
        if (cross) {
          rev.push([cross.bx, cross.bz]);
          rev.push([cross.ax, cross.az]);
          trace = cameFrom[trace];
        } else {
          trace = cameFrom[trace];
          if (trace >= 0 && trace !== startCell) {
            rev.push([
              clamp((trace % cw) * cellStep + 2, 4, size - 5),
              clamp(Math.floor(trace / cw) * cellStep + 2, 4, size - 5),
            ]);
          }
        }
      }
      rev.push([s.tx, s.tz]);
      rev.reverse();
      pts = rev;
    } else {
      pts = [
        [s.tx, s.tz],
        [targetTx, targetTz],
      ];
    }

    inspectPolylineAndStampCrossings({
      pts,
      linkClass: 'highway',
      allowBridges: true,
      allowTunnels: true,
      allowFords: true,
      paintAsphalt: true,
      halfWidth: 1.45,
      biomes,
      heights,
      walkGrid,
      buildGrid: map.buildGrid,
      moisture: map.moisture,
      spawns,
      roadHeight: null,
      gridSize: size,
      seenBridgeMidpoints,
      seenTunnelMidpoints,
      autoBridges,
      tunnels,
    });
  }
}

/**
 * Constructs the shared skirmish map object with world/tile queries and crater hooks.
 */
export function createMapObject(fields: MapDataFields): GameMapLike {
  const { heights, cornerHeights, biomes } = fields;
  return {
    ...fields,
    mapgenVersion: fields.mapgenVersion ?? MAPGEN_VERSION,

    inBounds(tx: number, tz: number): boolean {
      return tx >= 0 && tx < MAP_SIZE && tz >= 0 && tz < MAP_SIZE;
    },

    worldToTile(wx: number, wz: number): TilePoint {
      return {
        tx: clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1),
        tz: clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1),
      };
    },

    tileToWorld(tx: number, tz: number): { x: number; z: number } {
      return {
        x: (tx + 0.5) * TILE_SIZE,
        z: (tz + 0.5) * TILE_SIZE,
      };
    },

    getHeightAtWorld(wx: number, wz: number): number {
      const cx = clamp(wx / TILE_SIZE, 0, MAP_SIZE - 0.0001);
      const cz = clamp(wz / TILE_SIZE, 0, MAP_SIZE - 0.0001);
      const tx = Math.floor(cx);
      const tz = Math.floor(cz);
      const fx = cx - tx;
      const fz = cz - tz;
      const stride = MAP_SIZE + 1;
      const y00 = cornerHeights[tz * stride + tx];
      const y10 = cornerHeights[tz * stride + tx + 1];
      const y01 = cornerHeights[(tz + 1) * stride + tx];
      const y11 = cornerHeights[(tz + 1) * stride + tx + 1];
      const h = lerp(lerp(y00, y10, fx), lerp(y01, y11, fx), fz);
      return Number.isFinite(h) ? h : 0;
    },
    getHeightAt(this: GameMapLike, wx: number, wz: number): number {
      return this.getHeightAtWorld(wx, wz);
    },
    getBiomeAtWorld(this: GameMapLike, wx: number, wz: number): number {
      const { tx, tz } = this.worldToTile(wx, wz);
      return biomes[tz * MAP_SIZE + tx];
    },
    sculptCrater(this: GameMapLike, wx: number, wz: number, radius = 3.0, depth = 1.15): CraterBounds | null {
      return sculptCraterOnMap(this, wx, wz, radius, depth);
    },
    flattenCraterArea(this: GameMapLike, tx: number, tz: number, w = 1, h = 1): FlattenCraterBounds | null {
      return flattenCraterAreaOnMap(this, tx, tz, w, h);
    },
    heights,
  };
}
