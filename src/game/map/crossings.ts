/**
 * Pure crossing classification, candidate span precomputation, and terrain/deck stamping.
 * Every ford, bridge, causeway, viaduct, and tunnel goes through this module.
 * Strictly independent of src/engine, src/ui, and src/ai.
 */

import { BIOME, isInsideSpawnBuildZone, type MapTunnel, type SpawnPoint, type TilePoint } from './constants.js';
import type { Crossing, CrossingKind, LinkClass } from './worldGraph.js';

export type CrossingRouteMode = 'highway' | 'arterial' | 'portal' | 'track';
export type CrossingObstacleKind = 'water' | 'cliff' | 'cliff_step' | 'low_ground';

/**
 * Distinguish an elevated cliff ridge (`'tunnel'`) from a one-sided mesa/terrace step (`'ramp'`).
 * Rejects slopes adjacent to an upper walkable plateau (`isLowerPlateauSkirt`), road endpoints
 * that already sit near or above the cliff crest (`maxCliffH < maxEndH + 0.35`), and isolated
 * spikes without elevated ridge mass flanking the midpoint.
 */
function isElevatedCliffRidge(params: {
  biomes: Uint8Array;
  heights: Float32Array;
  walkGrid: Uint8Array;
  gridSize: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  midTx: number;
  midTz: number;
  maxEndH: number;
  maxCliffH: number;
  requireBothFlanks: boolean;
}): boolean {
  const { biomes, heights, walkGrid, gridSize, ax, az, bx, bz, midTx, midTz, maxEndH, maxCliffH, requireBothFlanks } =
    params;
  if (maxCliffH < maxEndH + 0.35) return false;
  for (let oz = -3; oz <= 3; oz++) {
    for (let ox = -3; ox <= 3; ox++) {
      const nx = clampVal(midTx + ox, 0, gridSize - 1);
      const nz = clampVal(midTz + oz, 0, gridSize - 1);
      const nIdx = nz * gridSize + nx;
      if (walkGrid[nIdx] === 1 && biomes[nIdx] !== BIOME.CLIFF && heights[nIdx] > maxCliffH + 0.2) {
        return false;
      }
    }
  }
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz) || 1;
  const pnx = -dz / len;
  const pnz = dx / len;
  const sideH = (sign: number): number => {
    let best = -Infinity;
    for (let k = 1; k <= 2; k++) {
      const sx = clampVal(Math.round(midTx + pnx * k * sign), 0, gridSize - 1);
      const sz = clampVal(Math.round(midTz + pnz * k * sign), 0, gridSize - 1);
      const sh = heights[sz * gridSize + sx];
      if (sh > best) best = sh;
    }
    return best;
  };
  const sPos = sideH(1) >= maxEndH + 0.3;
  const sNeg = sideH(-1) >= maxEndH + 0.3;
  return requireBothFlanks ? sPos && sNeg : sPos || sNeg;
}

export interface CrossingCandidate {
  fromCell: number;
  toCell: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  spanTiles: number;
  obstacleTiles: number;
  obstacleKind: CrossingObstacleKind;
  kind: CrossingKind;
  arcCost: number;
  dirIdx: number;
}

export interface ChooseCrossingParams {
  obstacleKind: CrossingObstacleKind;
  spanTiles: number;
  obstacleTiles: number;
  seepTiles: number;
  linkClass: LinkClass | CrossingRouteMode;
}

export interface PrecomputeCrossingParams {
  biomes: Uint8Array;
  heights: Float32Array;
  walkGrid: Uint8Array;
  fineKeepout: Uint8Array;
  spawns: readonly SpawnPoint[];
  gridSize: number;
  cellStep: number;
  cw: number;
  mode: CrossingRouteMode;
  maxBridgeSpan?: number;
  maxTunnelSpan?: number;
}

export interface StampCrossingParams {
  kind: CrossingKind;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfWidth?: number;
  biomes: Uint8Array;
  heights: Float32Array;
  walkGrid: Uint8Array;
  buildGrid: Uint8Array;
  moisture?: Float32Array;
  spawns: readonly SpawnPoint[];
  fineKeepout?: Uint8Array;
  roadHeight?: number | null;
  gridSize: number;
  tileSize?: number;
  seenBridgeMidpoints?: Array<{ ax: number; az: number; bx: number; bz: number; mx: number; mz: number }>;
  seenTunnelMidpoints?: Array<{ x: number; z: number }>;
  tunnelCountOffset?: number;
}

export interface StampCrossingResult {
  crossing: Crossing;
  autoBridge?: [number, number, number, number, number];
  tunnel?: MapTunnel;
}

export interface InspectAndStampPolylineParams {
  pts: ReadonlyArray<readonly [number, number]>;
  linkClass: LinkClass | CrossingRouteMode;
  allowBridges: boolean;
  allowTunnels: boolean;
  allowFords?: boolean;
  paintAsphalt: boolean;
  /** When `paintAsphalt` is false (e.g. preset link adoption), allow stamping viaducts where both plateau ends are already ASPHALT. */
  allowViaductOnAsphalt?: boolean;
  halfWidth?: number;
  biomes: Uint8Array;
  heights: Float32Array;
  walkGrid: Uint8Array;
  buildGrid: Uint8Array;
  moisture?: Float32Array;
  spawns: readonly SpawnPoint[];
  fineKeepout?: Uint8Array;
  roadHeight?: number | null;
  gridSize: number;
  tileSize?: number;
  seenBridgeMidpoints: Array<{ ax: number; az: number; bx: number; bz: number; mx: number; mz: number }>;
  seenTunnelMidpoints: Array<{ x: number; z: number }>;
  autoBridges: Array<[number, number, number, number, number]>;
  tunnels: MapTunnel[];
}

export interface InspectAndStampResult {
  crossings: Crossing[];
  rejected: boolean;
}

const OCTO_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

function clampVal(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function distToSeg2D(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = clampVal(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

export function isWaterOrSeepBiome(biome: number): boolean {
  return biome === BIOME.WATER || biome === BIOME.SEEP;
}

export function isObstacleBiome(biome: number): boolean {
  return biome === BIOME.WATER || biome === BIOME.SEEP || biome === BIOME.CLIFF;
}

/** `isObstacleBiome` as a lookup table, for the router's inner loop. */
const OBSTACLE_BIOME = new Uint8Array(256);
OBSTACLE_BIOME[BIOME.WATER] = 1;
OBSTACLE_BIOME[BIOME.SEEP] = 1;
OBSTACLE_BIOME[BIOME.CLIFF] = 1;

/**
 * Check whether the fine-tile line between two tile coordinates touches any WATER, SEEP, or CLIFF tile.
 */
export function segmentTouchesObstacle(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  biomes: Uint8Array,
  gridSize: number
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const steps = Math.max(2, Math.ceil(Math.hypot(dx, dz) * 1.5));
  const hi = gridSize - 1;
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    let tx = Math.round(ax + dx * t);
    let tz = Math.round(az + dz * t);
    tx = tx < 0 ? 0 : tx > hi ? hi : tx;
    tz = tz < 0 ? 0 : tz > hi ? hi : tz;
    if (OBSTACLE_BIOME[biomes[tz * gridSize + tx]]) return true;
  }
  return false;
}

/**
 * Decide which crossing structure fits an obstacle span.
 */
export function chooseCrossingKind(params: ChooseCrossingParams): CrossingKind {
  const { obstacleKind, spanTiles, seepTiles, linkClass } = params;
  if (obstacleKind === 'cliff') return 'tunnel';
  if (obstacleKind === 'cliff_step') return 'ramp';
  if (obstacleKind === 'low_ground') return 'viaduct';

  if (linkClass === 'track') {
    return 'ford';
  }
  if (linkClass === 'arterial' && seepTiles === 0 && spanTiles <= 10) {
    return 'ford';
  }
  return spanStructureKind(spanTiles);
}

/** Longest water or acid span built as a bridge; longer spans become causeways (#40 crossing table). */
export const MAX_BRIDGE_SPAN = 28;

/** Bridge for spans up to `MAX_BRIDGE_SPAN` tiles, causeway beyond: the one span rule for both. */
export function spanStructureKind(spanTiles: number): 'bridge' | 'causeway' {
  return spanTiles > MAX_BRIDGE_SPAN ? 'causeway' : 'bridge';
}

/**
 * Precompute candidate crossing spans from dry bank/approach cells in 8 directions on the coarse grid.
 * Returned map is indexed by `fromCell` and deterministically sorted.
 */
export function precomputeCrossingCandidates(params: PrecomputeCrossingParams): Map<number, CrossingCandidate[]> {
  const {
    biomes,
    heights,
    walkGrid,
    fineKeepout,
    spawns,
    gridSize,
    cellStep,
    cw,
    mode,
    maxBridgeSpan = 36,
    maxTunnelSpan = 18,
  } = params;

  const byFrom = new Map<number, CrossingCandidate[]>();
  const maxSpan = Math.max(maxBridgeSpan, maxTunnelSpan);
  const maxCoarseSteps = Math.min(12, Math.ceil(maxSpan / cellStep) + 2);

  const coarseToFine = (gx: number, gz: number): [number, number] => [
    clampVal(gx * cellStep + 2, 2, gridSize - 3),
    clampVal(gz * cellStep + 2, 2, gridSize - 3),
  ];

  const isFineDryWalkable = (tx: number, tz: number): boolean => {
    if (tx < 2 || tx >= gridSize - 2 || tz < 2 || tz >= gridSize - 2) return false;
    const idx = tz * gridSize + tx;
    if (walkGrid[idx] !== 1) return false;
    if (fineKeepout[idx]) return false;
    return !isObstacleBiome(biomes[idx]);
  };

  for (let gz = 1; gz < cw - 1; gz++) {
    for (let gx = 1; gx < cw - 1; gx++) {
      const [cTx, cTz] = coarseToFine(gx, gz);
      if (!isFineDryWalkable(cTx, cTz)) continue;
      const fromCell = gz * cw + gx;
      const cH = heights[cTz * gridSize + cTx];

      for (let dirIdx = 0; dirIdx < OCTO_DIRS.length; dirIdx++) {
        const [ox, oz] = OCTO_DIRS[dirIdx];
        const n1x = gx + ox;
        const n1z = gz + oz;
        if (n1x < 1 || n1x >= cw - 1 || n1z < 1 || n1z >= cw - 1) continue;

        const [n1Tx, n1Tz] = coarseToFine(n1x, n1z);
        const n1Dry = isFineDryWalkable(n1Tx, n1Tz);
        const n1H = heights[n1Tz * gridSize + n1Tx];
        if (
          n1Dry &&
          !segmentTouchesObstacle(cTx, cTz, n1Tx, n1Tz, biomes, gridSize) &&
          !(cH >= 0.55 && n1H <= cH - 0.25)
        ) {
          continue;
        }

        for (let step = 1; step <= maxCoarseSteps; step++) {
          const ex = gx + ox * step;
          const ez = gz + oz * step;
          if (ex < 1 || ex >= cw - 1 || ez < 1 || ez >= cw - 1) break;
          const [eTx, eTz] = coarseToFine(ex, ez);
          if (!isFineDryWalkable(eTx, eTz)) continue;
          if (step === 1 && n1Dry) {
            // 1-step coarse neighbor across a thin obstacle strip
          }

          const dist = Math.hypot(eTx - cTx, eTz - cTz);
          const samples = Math.max(4, Math.ceil(dist * 1.5));
          const rayTiles: Array<{ tx: number; tz: number; b: number }> = [];
          let lastKey = -1;
          let keepoutHit = false;
          let waterCount = 0;
          let seepCount = 0;
          let cliffCount = 0;
          let firstObsIdx = -1;
          let lastObsIdx = -1;

          for (let s = 0; s <= samples; s++) {
            const t = s / samples;
            const tx = clampVal(Math.round(cTx + (eTx - cTx) * t), 2, gridSize - 3);
            const tz = clampVal(Math.round(cTz + (eTz - cTz) * t), 2, gridSize - 3);
            const idx = tz * gridSize + tx;
            if (idx === lastKey) continue;
            lastKey = idx;
            if (fineKeepout[idx]) {
              keepoutHit = true;
              break;
            }
            const b = biomes[idx];
            rayTiles.push({ tx, tz, b });
            if (isWaterOrSeepBiome(b)) {
              waterCount++;
              if (b === BIOME.SEEP) seepCount++;
              if (firstObsIdx < 0) firstObsIdx = rayTiles.length - 1;
              lastObsIdx = rayTiles.length - 1;
            } else if (b === BIOME.CLIFF) {
              cliffCount++;
              if (firstObsIdx < 0) firstObsIdx = rayTiles.length - 1;
              lastObsIdx = rayTiles.length - 1;
            }
          }

          if (keepoutHit) break;
          // Ensure no mixed cliff+water crossing and check water, cliff, or dry low-ground viaducts
          if (waterCount >= 2 && cliffCount >= 2) break;

          const eH = heights[eTz * gridSize + eTx];
          const minEndH = Math.min(cH, eH);
          const maxEndH = Math.max(cH, eH);
          let obstacleKind: CrossingObstacleKind = 'low_ground';
          let firstSpanIdx = firstObsIdx;
          let lastSpanIdx = lastObsIdx;
          let obstacleTiles = 0;

          if (waterCount >= 2) {
            if (firstObsIdx <= 0 || lastObsIdx >= rayTiles.length - 1) continue;
            obstacleKind = 'water';
            obstacleTiles = waterCount;
          } else {
            if (waterCount > 0) break;

            // Check dry low-ground gorge between two elevated plateaus FIRST (even when rims have BIOME.CLIFF skirts) -> viaduct
            let isViaductGorge = false;
            if (cH >= 0.55 && eH >= 0.55 && Math.abs(cH - eH) <= 0.7) {
              let lowCount = 0;
              let firstLow = -1;
              let lastLow = -1;
              let maxMidH = -Infinity;
              for (let ri = 1; ri < rayTiles.length - 1; ri++) {
                const rh = heights[rayTiles[ri].tz * gridSize + rayTiles[ri].tx];
                if (rh > maxMidH) maxMidH = rh;
                if (rh <= minEndH - 0.35) {
                  lowCount++;
                  if (firstLow < 0) firstLow = ri;
                  lastLow = ri;
                }
              }
              if (lowCount >= 4 && firstLow > 0 && lastLow < rayTiles.length - 1 && maxMidH <= maxEndH + 0.35) {
                isViaductGorge = true;
                obstacleKind = 'low_ground';
                obstacleTiles = lowCount;
                firstSpanIdx = firstObsIdx >= 0 ? Math.min(firstObsIdx, firstLow) : firstLow;
                lastSpanIdx = lastObsIdx >= 0 ? Math.max(lastObsIdx, lastLow) : lastLow;
              }
            }

            if (!isViaductGorge) {
              if (cliffCount < 2 || firstObsIdx <= 0 || lastObsIdx >= rayTiles.length - 1) continue;
              // Distinguish an elevated interior ridge ('tunnel') from a one-sided mesa step ('ramp'),
              // requiring elevated terrain on both perpendicular flanks at the midpoint so open corners
              // or plateau side-skirts don't spawn open-air tunnel portals.
              let maxCliffH = -Infinity;
              for (let ri = firstObsIdx; ri <= lastObsIdx; ri++) {
                if (rayTiles[ri].b === BIOME.CLIFF) {
                  const ch = heights[rayTiles[ri].tz * gridSize + rayTiles[ri].tx];
                  if (ch > maxCliffH) maxCliffH = ch;
                }
              }
              const midTile = rayTiles[Math.floor((firstObsIdx + lastObsIdx) * 0.5)];
              const hasRidgeRoof = isElevatedCliffRidge({
                biomes,
                heights,
                walkGrid,
                gridSize,
                ax: cTx,
                az: cTz,
                bx: eTx,
                bz: eTz,
                midTx: midTile.tx,
                midTz: midTile.tz,
                maxEndH,
                maxCliffH,
                requireBothFlanks: true,
              });
              obstacleKind = hasRidgeRoof ? 'cliff' : 'cliff_step';
              obstacleTiles = cliffCount;
            }
          }

          let extraObsOutsideRun = false;
          for (let ri = firstSpanIdx; ri <= lastSpanIdx; ri++) {
            const b = rayTiles[ri].b;
            if ((obstacleKind === 'cliff' || obstacleKind === 'cliff_step') && isWaterOrSeepBiome(b)) {
              extraObsOutsideRun = true;
              break;
            }
            if (obstacleKind === 'water' && b === BIOME.CLIFF) {
              extraObsOutsideRun = true;
              break;
            }
            if (obstacleKind === 'low_ground' && isWaterOrSeepBiome(b)) {
              extraObsOutsideRun = true;
              break;
            }
          }
          if (extraObsOutsideRun) break;

          // Anchor on dry bank tiles framing the obstacle
          let aIdx = Math.max(0, firstSpanIdx - (obstacleTiles <= 4 ? 2 : 1));
          let bIdx = Math.min(rayTiles.length - 1, lastSpanIdx + (obstacleTiles <= 4 ? 2 : 1));
          while (aIdx > 0 && !isFineDryWalkable(rayTiles[aIdx].tx, rayTiles[aIdx].tz)) aIdx--;
          while (bIdx < rayTiles.length - 1 && !isFineDryWalkable(rayTiles[bIdx].tx, rayTiles[bIdx].tz)) bIdx++;
          const ax = rayTiles[aIdx].tx;
          const az = rayTiles[aIdx].tz;
          const bx = rayTiles[bIdx].tx;
          const bz = rayTiles[bIdx].tz;

          if (!isFineDryWalkable(ax, az) || !isFineDryWalkable(bx, bz)) continue;
          const mx = Math.round((ax + bx) * 0.5);
          const mz = Math.round((az + bz) * 0.5);
          if (isInsideSpawnBuildZone(mx, mz, spawns)) continue;

          const spanTiles = Math.hypot(bx - ax, bz - az);
          const limit =
            obstacleKind === 'cliff' || obstacleKind === 'cliff_step'
              ? maxTunnelSpan
              : obstacleKind === 'low_ground'
                ? 32
                : maxBridgeSpan;
          const minSpan = obstacleKind === 'low_ground' ? 6.0 : 4.0;
          if (spanTiles < minSpan) continue;
          if (spanTiles > limit) break;

          const kind = chooseCrossingKind({
            obstacleKind,
            spanTiles,
            obstacleTiles,
            seepTiles: seepCount,
            linkClass: mode,
          });

          const totalTileDist = Math.round(dist * 25);
          const spanInt = Math.round(spanTiles);
          let baseCost = 0;
          if (kind === 'ford') baseCost = 550 + spanInt * 40;
          else if (kind === 'bridge') baseCost = 1100 + spanInt * 95;
          else if (kind === 'causeway') baseCost = 1400 + spanInt * 110;
          else if (kind === 'viaduct') baseCost = 1050 + spanInt * 85;
          else if (kind === 'tunnel' || kind === 'ramp') baseCost = 1350 + spanInt * 125;
          else baseCost = 1200 + spanInt * 100;

          const modePenalty = mode === 'portal' ? 900 : mode === 'track' ? 350 : 0;
          const slopePen =
            kind === 'tunnel' || kind === 'ramp' ? 0 : Math.round(Math.max(0, Math.abs(eH - cH) - 0.5) * 450);

          const toCell = ez * cw + ex;
          let list = byFrom.get(fromCell);
          if (!list) {
            list = [];
            byFrom.set(fromCell, list);
          }
          list.push({
            fromCell,
            toCell,
            ax,
            az,
            bx,
            bz,
            spanTiles: spanInt,
            obstacleTiles,
            obstacleKind,
            kind,
            arcCost: totalTileDist + baseCost + modePenalty + slopePen,
            dirIdx,
          });
          break;
        }
      }
    }
  }

  for (const list of byFrom.values()) {
    list.sort((a, b) => a.toCell - b.toCell || a.arcCost - b.arcCost || a.dirIdx - b.dirIdx);
  }
  return byFrom;
}

/**
 * Stamp a single crossing structure onto the map grids and return its graph Crossing and optional bridge/tunnel entry.
 */
export function stampCrossing(params: StampCrossingParams): StampCrossingResult | null {
  const {
    kind,
    ax,
    az,
    bx,
    bz,
    halfWidth = 1.45,
    biomes,
    heights,
    walkGrid,
    buildGrid,
    moisture,
    spawns,
    fineKeepout,
    roadHeight = null,
    gridSize,
    tileSize = 2,
    seenBridgeMidpoints,
    seenTunnelMidpoints,
    tunnelCountOffset = 0,
  } = params;

  const rAx = clampVal(Math.round(ax), 2, gridSize - 3);
  const rAz = clampVal(Math.round(az), 2, gridSize - 3);
  const rBx = clampVal(Math.round(bx), 2, gridSize - 3);
  const rBz = clampVal(Math.round(bz), 2, gridSize - 3);
  const span = Math.hypot(rBx - rAx, rBz - rAz);
  if (span < 3.0) return null;

  const mx = (rAx + rBx) * 0.5;
  const mz = (rAz + rBz) * 0.5;
  if (isInsideSpawnBuildZone(Math.round(mx), Math.round(mz), spawns)) return null;

  if (kind === 'ford') {
    const hw = Math.max(halfWidth, 1.8);
    const minX = Math.max(2, Math.floor(Math.min(rAx, rBx) - hw - 1));
    const maxX = Math.min(gridSize - 3, Math.ceil(Math.max(rAx, rBx) + hw + 1));
    const minZ = Math.max(2, Math.floor(Math.min(rAz, rBz) - hw - 1));
    const maxZ = Math.min(gridSize - 3, Math.ceil(Math.max(rAz, rBz) + hw + 1));
    let stamped = 0;
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        if (distToSeg2D(tx, tz, rAx, rAz, rBx, rBz) > hw) continue;
        if (isInsideSpawnBuildZone(tx, tz, spawns)) continue;
        const idx = tz * gridSize + tx;
        if (fineKeepout && fineKeepout[idx]) continue;
        const b = biomes[idx];
        if (b !== BIOME.WATER && b !== BIOME.SEEP && b !== BIOME.MARSH) continue;
        biomes[idx] = BIOME.FORD;
        heights[idx] = -0.22;
        if (moisture) moisture[idx] = Math.max(moisture[idx], 0.9);
        walkGrid[idx] = 1;
        buildGrid[idx] = 0;
        stamped++;
      }
    }
    if (stamped === 0) return null;
    return { crossing: { kind: 'ford', a: [rAx, rAz], b: [rBx, rBz] } };
  }

  if (kind === 'ramp') {
    if (span < 3.5 || span > 22.0) return null;
    const ha = heights[rAz * gridSize + rAx];
    const hb = heights[rBz * gridSize + rBx];
    const endHa = ha > 0 ? ha : 0.22;
    const endHb = hb > 0 ? hb : 0.22;
    const hw = Math.min(halfWidth, 1.45);

    const minX = Math.max(2, Math.floor(Math.min(rAx, rBx) - hw - 1));
    const maxX = Math.min(gridSize - 3, Math.ceil(Math.max(rAx, rBx) + hw + 1));
    const minZ = Math.max(2, Math.floor(Math.min(rAz, rBz) - hw - 1));
    const maxZ = Math.min(gridSize - 3, Math.ceil(Math.max(rAz, rBz) + hw + 1));
    const dx = rBx - rAx;
    const dz = rBz - rAz;
    const lenSq = dx * dx + dz * dz || 1;
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        if (distToSeg2D(tx, tz, rAx, rAz, rBx, rBz) > hw) continue;
        if (isInsideSpawnBuildZone(tx, tz, spawns)) continue;
        const idx = tz * gridSize + tx;
        if (fineKeepout && fineKeepout[idx]) continue;
        if (biomes[idx] === BIOME.CONCRETE || isWaterOrSeepBiome(biomes[idx])) continue;
        const tProj = clampVal(((tx - rAx) * dx + (tz - rAz) * dz) / lenSq, 0, 1);
        biomes[idx] = BIOME.ASPHALT;
        heights[idx] = clampVal(endHa + (endHb - endHa) * tProj, 0.08, 3.5);
        walkGrid[idx] = 1;
        buildGrid[idx] = 1;
      }
    }
    return { crossing: { kind: 'ramp', a: [rAx, rAz], b: [rBx, rBz] } };
  }

  if (kind === 'tunnel') {
    if (span < 4.0 || span > 18.5) return null;
    if (seenTunnelMidpoints && seenTunnelMidpoints.some((m) => Math.hypot(m.x - mx, m.z - mz) < 11.0)) {
      return null;
    }
    const ha = heights[rAz * gridSize + rAx];
    const hb = heights[rBz * gridSize + rBx];
    const endHa = ha > 0 ? ha : 0.22;
    const endHb = hb > 0 ? hb : 0.22;
    const hw = Math.min(halfWidth, 1.35);

    const minX = Math.max(2, Math.floor(Math.min(rAx, rBx) - hw - 1));
    const maxX = Math.min(gridSize - 3, Math.ceil(Math.max(rAx, rBx) + hw + 1));
    const minZ = Math.max(2, Math.floor(Math.min(rAz, rBz) - hw - 1));
    const maxZ = Math.min(gridSize - 3, Math.ceil(Math.max(rAz, rBz) + hw + 1));
    const dx = rBx - rAx;
    const dz = rBz - rAz;
    const lenSq = dx * dx + dz * dz || 1;
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        if (distToSeg2D(tx, tz, rAx, rAz, rBx, rBz) > hw) continue;
        if (isInsideSpawnBuildZone(tx, tz, spawns)) continue;
        const idx = tz * gridSize + tx;
        if (fineKeepout && fineKeepout[idx]) continue;
        if (biomes[idx] === BIOME.CONCRETE) continue;
        const tProj = clampVal(((tx - rAx) * dx + (tz - rAz) * dz) / lenSq, 0, 1);
        biomes[idx] = BIOME.ASPHALT;
        heights[idx] = clampVal(endHa + (endHb - endHa) * tProj, 0.12, 1.85);
        walkGrid[idx] = 1;
        buildGrid[idx] = 1;
      }
    }

    const yaw = Math.atan2(rBx - rAx, rBz - rAz);
    const tTiles: TilePoint[] = [];
    const tTileSet = new Set<number>();
    const tSteps = Math.max(4, Math.ceil(span));
    for (let ti = 0; ti <= tSteps; ti++) {
      const tt = ti / tSteps;
      const ttx = clampVal(Math.round(rAx + (rBx - rAx) * tt), 2, gridSize - 3);
      const ttz = clampVal(Math.round(rAz + (rBz - rAz) * tt), 2, gridSize - 3);
      const tKey = ttz * gridSize + ttx;
      if (!tTileSet.has(tKey)) {
        tTileSet.add(tKey);
        tTiles.push({ tx: ttx, tz: ttz });
      }
    }
    const cx = clampVal(Math.round(mx), 4, gridSize - 5);
    const cz = clampVal(Math.round(mz), 4, gridSize - 5);
    seenTunnelMidpoints?.push({ x: mx, z: mz });
    const tunnel: MapTunnel = {
      id: `tunnel_${tunnelCountOffset}`,
      ax: rAx,
      az: rAz,
      bx: rBx,
      bz: rBz,
      cx,
      cz,
      x: (cx + 0.5) * tileSize,
      z: (cz + 0.5) * tileSize,
      yaw,
      length: Math.max(4, Math.round(span)),
      tiles: tTiles,
    };
    return {
      crossing: { kind: 'tunnel', a: [rAx, rAz], b: [rBx, rBz] },
      tunnel,
    };
  }

  // 'bridge' | 'causeway' | 'viaduct'
  if (span < 4.0 || span > 56.0) return null;

  const dupBridge = seenBridgeMidpoints?.some(
    (m) => distToSeg2D(rAx, rAz, m.ax, m.az, m.bx, m.bz) <= 2.5 && distToSeg2D(rBx, rBz, m.ax, m.az, m.bx, m.bz) <= 2.5
  );

  const rawHa = heights[rAz * gridSize + rAx];
  const rawHb = heights[rBz * gridSize + rBx];
  const dryHa = rawHa > 0 ? rawHa : 0.22;
  const dryHb = rawHb > 0 ? rawHb : 0.22;
  const deckH =
    kind === 'viaduct'
      ? Math.max(dryHa, dryHb, 0.65)
      : roadHeight !== null
        ? Math.max(roadHeight, (dryHa + dryHb) * 0.5, 0.2)
        : Math.max(0.22, (dryHa + dryHb) * 0.5);

  const minX = Math.max(2, Math.floor(Math.min(rAx, rBx) - halfWidth - 1));
  const maxX = Math.min(gridSize - 3, Math.ceil(Math.max(rAx, rBx) + halfWidth + 1));
  const minZ = Math.max(2, Math.floor(Math.min(rAz, rBz) - halfWidth - 1));
  const maxZ = Math.min(gridSize - 3, Math.ceil(Math.max(rAz, rBz) + halfWidth + 1));

  // Collect valid deck tile indices first so we never paint a partial <4-tile deck over water
  const isWetTile = (wx: number, wz: number): boolean => {
    if (wx < 0 || wx >= gridSize || wz < 0 || wz >= gridSize) return false;
    const wb = biomes[wz * gridSize + wx];
    return wb === BIOME.WATER || wb === BIOME.SEEP;
  };
  const deckIndices: number[] = [];
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if (distToSeg2D(tx, tz, rAx, rAz, rBx, rBz) > halfWidth) continue;
      if (isInsideSpawnBuildZone(tx, tz, spawns)) continue;
      const idx = tz * gridSize + tx;
      if (fineKeepout && fineKeepout[idx]) continue;
      const b = biomes[idx];
      if (b === BIOME.CONCRETE) continue;
      if (kind === 'viaduct') {
        if (isWaterOrSeepBiome(b) || b === BIOME.FORD || b === BIOME.RAMP) continue;
        const wetN = isWetTile(tx, tz - 1) || isWetTile(tx, tz - 2);
        const wetS = isWetTile(tx, tz + 1) || isWetTile(tx, tz + 2);
        const wetE = isWetTile(tx + 1, tz) || isWetTile(tx + 2, tz);
        const wetW = isWetTile(tx - 1, tz) || isWetTile(tx - 2, tz);
        if ((wetN && wetS) || (wetE && wetW)) continue;
      }
      deckIndices.push(idx);
    }
  }
  if (deckIndices.length < 4) return null;

  for (let di = 0; di < deckIndices.length; di++) {
    const idx = deckIndices[di];
    biomes[idx] = BIOME.ASPHALT;
    heights[idx] = deckH;
    walkGrid[idx] = 1;
    buildGrid[idx] = 1;
  }

  const crossing: Crossing = { kind, a: [rAx, rAz], b: [rBx, rBz] };
  if (kind === 'viaduct') {
    return { crossing };
  }
  if (dupBridge) {
    return { crossing };
  }
  seenBridgeMidpoints?.push({ ax: rAx, az: rAz, bx: rBx, bz: rBz, mx, mz });
  return {
    crossing,
    autoBridge: [rAx, rAz, rBx, rBz, halfWidth],
  };
}

export interface CutAndFillPolylineParams {
  pts: ReadonlyArray<readonly number[]>;
  halfWidth: number;
  skirtWidth?: number;
  biomes: Uint8Array;
  heights: Float32Array;
  walkGrid: Uint8Array;
  buildGrid: Uint8Array;
  spawns?: readonly SpawnPoint[];
  fineKeepout?: Uint8Array;
  minFloor?: number;
  floorOnly?: boolean;
  skipObstacles?: boolean;
  skipMarsh?: boolean;
  skipSpawnZones?: boolean;
  crossingProtected?: Uint8Array;
  gridSize?: number;
}

/**
 * Stamp a road polyline using a cut-and-fill profile:
 * - Smoothed longitudinal centerline elevation following terrain above `minFloor`
 * - Flat cross-section roadbed across `halfWidth`
 * - Smoothstep-blended side skirts (`halfWidth` .. `halfWidth + skirtWidth`) into original terrain.
 */
export function stampCutAndFillRoadPolyline(params: CutAndFillPolylineParams): void {
  const {
    pts,
    halfWidth,
    skirtWidth = 1.8,
    biomes,
    heights,
    walkGrid,
    buildGrid,
    spawns = [],
    fineKeepout,
    minFloor = 0.08,
    floorOnly = false,
    skipObstacles = true,
    skipMarsh = false,
    skipSpawnZones = true,
    crossingProtected,
    gridSize = 192,
  } = params;

  if (pts.length < 2) return;
  const outerRad = halfWidth + Math.max(0, skirtWidth);

  let bbMinX = gridSize;
  let bbMaxX = -1;
  let bbMinZ = gridSize;
  let bbMaxZ = -1;
  for (let i = 0; i < pts.length; i++) {
    const px = pts[i][0];
    const pz = pts[i][1];
    if (px < bbMinX) bbMinX = px;
    if (px > bbMaxX) bbMaxX = px;
    if (pz < bbMinZ) bbMinZ = pz;
    if (pz > bbMaxZ) bbMaxZ = pz;
  }
  const minX = Math.max(2, Math.floor(bbMinX - outerRad - 1));
  const maxX = Math.min(gridSize - 3, Math.ceil(bbMaxX + outerRad + 1));
  const minZ = Math.max(2, Math.floor(bbMinZ - outerRad - 1));
  const maxZ = Math.min(gridSize - 3, Math.ceil(bbMaxZ + outerRad + 1));
  if (maxX < minX || maxZ < minZ) return;

  // Snapshot local terrain heights before blending skirts so overlapping segments stay consistent.
  const boxW = maxX - minX + 1;
  const boxH = maxZ - minZ + 1;
  const origBox = new Float32Array(boxW * boxH);
  for (let tz = minZ; tz <= maxZ; tz++) {
    const rowOff = (tz - minZ) * boxW;
    for (let tx = minX; tx <= maxX; tx++) {
      origBox[rowOff + (tx - minX)] = heights[tz * gridSize + tx];
    }
  }
  const readOrig = (tx: number, tz: number): number => {
    const cx = clampVal(Math.round(tx), minX, maxX);
    const cz = clampVal(Math.round(tz), minZ, maxZ);
    return origBox[(cz - minZ) * boxW + (cx - minX)];
  };

  // Sample longitudinal centerline elevations along all segments
  const samples: Array<{ x: number; z: number; h: number; locked: boolean }> = [];
  for (let s = 0; s < pts.length - 1; s++) {
    const [ax, az] = pts[s];
    const [bx, bz] = pts[s + 1];
    const segLen = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(2, Math.ceil(segLen / 1.5));
    const startK = s === 0 ? 0 : 1;
    for (let k = startK; k <= steps; k++) {
      const t = k / steps;
      const sx = ax + (bx - ax) * t;
      const sz = az + (bz - az) * t;
      const rx = clampVal(Math.round(sx), 2, gridSize - 3);
      const rz = clampVal(Math.round(sz), 2, gridSize - 3);
      const idx = rz * gridSize + rx;
      const b = biomes[idx];
      const origH = readOrig(rx, rz);
      const locked =
        (skipSpawnZones && isInsideSpawnBuildZone(rx, rz, spawns)) ||
        b === BIOME.CONCRETE ||
        b === BIOME.RAMP ||
        !!(crossingProtected && crossingProtected[idx]);
      // Sample nearby terrain average when current tile is an un-floored dip
      let baseH = origH;
      if (!locked && isObstacleBiome(b)) {
        baseH = minFloor;
      }
      const h = locked ? origH : floorOnly ? Math.max(minFloor, baseH) : Math.max(minFloor, baseH);
      samples.push({ x: sx, z: sz, h, locked });
    }
  }
  if (samples.length < 2) return;

  // Longitudinal smoothing passes (keeps endpoints & locked crossing/spawn anchors fixed)
  const nS = samples.length;
  const hBuf = new Float32Array(nS);
  for (let i = 0; i < nS; i++) hBuf[i] = samples[i].h;
  for (let pass = 0; pass < 3; pass++) {
    const nextH = new Float32Array(hBuf);
    for (let i = 1; i < nS - 1; i++) {
      if (samples[i].locked) continue;
      const hm2 = hBuf[Math.max(0, i - 2)];
      const hm1 = hBuf[i - 1];
      const h0 = hBuf[i];
      const hp1 = hBuf[i + 1];
      const hp2 = hBuf[Math.min(nS - 1, i + 2)];
      nextH[i] = hm2 * 0.12 + hm1 * 0.22 + h0 * 0.32 + hp1 * 0.22 + hp2 * 0.12;
    }
    hBuf.set(nextH);
  }
  // Forward + backward slope clamping (<= 0.32 rise per tile so all terrain units traverse smoothly)
  for (let i = 1; i < nS; i++) {
    if (samples[i].locked) continue;
    const dStep = Math.max(0.5, Math.hypot(samples[i].x - samples[i - 1].x, samples[i].z - samples[i - 1].z));
    const maxDelta = 0.32 * dStep;
    hBuf[i] = clampVal(hBuf[i], hBuf[i - 1] - maxDelta, hBuf[i - 1] + maxDelta);
    hBuf[i] = Math.max(minFloor, hBuf[i]);
  }
  for (let i = nS - 2; i >= 0; i--) {
    if (samples[i].locked) continue;
    const dStep = Math.max(0.5, Math.hypot(samples[i + 1].x - samples[i].x, samples[i + 1].z - samples[i].z));
    const maxDelta = 0.32 * dStep;
    hBuf[i] = clampVal(hBuf[i], hBuf[i + 1] - maxDelta, hBuf[i + 1] + maxDelta);
    hBuf[i] = Math.max(minFloor, hBuf[i]);
  }
  for (let i = 0; i < nS; i++) samples[i].h = hBuf[i];

  // Track closest centerline distance and target road height for each tile in the bounding box
  const bestDist = new Float32Array(boxW * boxH).fill(1e9);
  const bestRoadH = new Float32Array(boxW * boxH);

  for (let k = 0; k < nS - 1; k++) {
    const s0 = samples[k];
    const s1 = samples[k + 1];
    const sdx = s1.x - s0.x;
    const sdz = s1.z - s0.z;
    const lenSq = sdx * sdx + sdz * sdz || 1;
    const segMinX = Math.max(minX, Math.floor(Math.min(s0.x, s1.x) - outerRad - 1));
    const segMaxX = Math.min(maxX, Math.ceil(Math.max(s0.x, s1.x) + outerRad + 1));
    const segMinZ = Math.max(minZ, Math.floor(Math.min(s0.z, s1.z) - outerRad - 1));
    const segMaxZ = Math.min(maxZ, Math.ceil(Math.max(s0.z, s1.z) + outerRad + 1));
    for (let tz = segMinZ; tz <= segMaxZ; tz++) {
      const boxRow = (tz - minZ) * boxW;
      for (let tx = segMinX; tx <= segMaxX; tx++) {
        const tProj = clampVal(((tx - s0.x) * sdx + (tz - s0.z) * sdz) / lenSq, 0, 1);
        const px = s0.x + sdx * tProj;
        const pz = s0.z + sdz * tProj;
        const d = Math.hypot(tx - px, tz - pz);
        if (d > outerRad) continue;
        const bIdx = boxRow + (tx - minX);
        if (d < bestDist[bIdx]) {
          bestDist[bIdx] = d;
          bestRoadH[bIdx] = s0.h + (s1.h - s0.h) * tProj;
        }
      }
    }
  }

  for (let tz = minZ; tz <= maxZ; tz++) {
    const boxRow = (tz - minZ) * boxW;
    for (let tx = minX; tx <= maxX; tx++) {
      const bIdx = boxRow + (tx - minX);
      const d = bestDist[bIdx];
      if (d > outerRad) continue;
      if (skipSpawnZones && isInsideSpawnBuildZone(tx, tz, spawns)) continue;
      const idx = tz * gridSize + tx;
      if (fineKeepout && fineKeepout[idx]) continue;
      if (crossingProtected && crossingProtected[idx]) continue;
      const curB = biomes[idx];
      if (
        skipObstacles &&
        (curB === BIOME.CONCRETE ||
          curB === BIOME.WATER ||
          curB === BIOME.SEEP ||
          curB === BIOME.CLIFF ||
          curB === BIOME.FORD)
      ) {
        continue;
      }

      const roadH = bestRoadH[bIdx];
      if (d <= halfWidth) {
        if (skipObstacles) {
          if (skipMarsh && curB === BIOME.MARSH) continue;
          const isWet = (wx: number, wz: number): boolean => {
            if (wx < 0 || wx >= gridSize || wz < 0 || wz >= gridSize) return false;
            const wb = biomes[wz * gridSize + wx];
            return wb === BIOME.WATER || wb === BIOME.SEEP;
          };
          const wetN = isWet(tx, tz - 1) || isWet(tx, tz - 2);
          const wetS = isWet(tx, tz + 1) || isWet(tx, tz + 2);
          const wetE = isWet(tx + 1, tz) || isWet(tx + 2, tz);
          const wetW = isWet(tx - 1, tz) || isWet(tx - 2, tz);
          if ((wetN && wetS) || (wetE && wetW)) continue;
        }
        const wasRamp = curB === BIOME.RAMP;
        biomes[idx] = BIOME.ASPHALT;
        if (!wasRamp) heights[idx] = roadH;
        walkGrid[idx] = 1;
        buildGrid[idx] = 1;
      } else if (skirtWidth > 0 && (curB === BIOME.DIRT || curB === BIOME.MARSH)) {
        const u = clampVal((d - halfWidth) / skirtWidth, 0, 1);
        const blend = u * u * (3 - 2 * u);
        heights[idx] = roadH * (1 - blend) + origBox[bIdx] * blend;
      }
    }
  }
}

/**
 * Inspect an entire road polyline continuously across vertices (preventing water runs straddling
 * a vertex from losing their bridge), stamp crossings through crossings.ts, and paint only dry
 * asphalt segments (never painting bare asphalt on water or cliff without a crossing structure).
 */
export function inspectPolylineAndStampCrossings(params: InspectAndStampPolylineParams): InspectAndStampResult {
  const {
    pts,
    linkClass,
    allowBridges,
    allowTunnels,
    allowFords = true,
    paintAsphalt,
    allowViaductOnAsphalt = false,
    halfWidth = 1.45,
    biomes,
    heights,
    walkGrid,
    buildGrid,
    moisture,
    spawns,
    fineKeepout,
    roadHeight = null,
    gridSize,
    tileSize = 2,
    seenBridgeMidpoints,
    seenTunnelMidpoints,
    autoBridges,
    tunnels,
  } = params;

  const linkCrossings: Crossing[] = [];
  if (pts.length < 2) return { crossings: linkCrossings, rejected: false };

  // Build one continuous sampled point list across ALL segments so obstacle runs never break at vertices
  const sampled: Array<{ tx: number; tz: number }> = [];
  let lastKey = -1;
  for (let s = 0; s < pts.length - 1; s++) {
    const [ax, az] = pts[s];
    const [bx, bz] = pts[s + 1];
    const segLen = Math.hypot(bx - ax, bz - az);
    if (segLen < 0.5) continue;
    const steps = Math.max(4, Math.ceil(segLen * 1.5));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const tx = clampVal(Math.round(ax + (bx - ax) * t), 2, gridSize - 3);
      const tz = clampVal(Math.round(az + (bz - az) * t), 2, gridSize - 3);
      const key = tz * gridSize + tx;
      if (key !== lastKey) {
        sampled.push({ tx, tz });
        lastKey = key;
      }
    }
  }
  if (sampled.length < 2) return { crossings: linkCrossings, rejected: false };

  // Identify continuous obstacle runs across the whole polyline
  interface PendingRun {
    obstacleKind: 'water' | 'cliff' | 'ford';
    startIdx: number;
    endIdx: number;
    seepCount: number;
  }
  const runs: PendingRun[] = [];
  let curKind: 'water' | 'cliff' | 'ford' | null = null;
  let runStart = 0;
  let runSeep = 0;

  const flushRun = (endIdx: number): void => {
    if (curKind !== null) {
      runs.push({ obstacleKind: curKind, startIdx: runStart, endIdx, seepCount: runSeep });
      curKind = null;
      runSeep = 0;
    }
  };

  for (let i = 0; i < sampled.length; i++) {
    const { tx, tz } = sampled[i];
    const b = biomes[tz * gridSize + tx];
    const kind: 'water' | 'cliff' | 'ford' | null = isWaterOrSeepBiome(b)
      ? 'water'
      : b === BIOME.CLIFF
        ? 'cliff'
        : b === BIOME.FORD
          ? 'ford'
          : null;
    if (kind !== curKind) {
      flushRun(i - 1);
      if (kind !== null) {
        curKind = kind;
        runStart = i;
        runSeep = b === BIOME.SEEP ? 1 : 0;
      }
    } else if (kind === 'water' && b === BIOME.SEEP) {
      runSeep++;
    }
  }
  flushRun(sampled.length - 1);

  if (paintAsphalt && allowBridges && (linkClass === 'highway' || linkClass === 'arterial' || linkClass === 'portal')) {
    for (let r = 0; r < runs.length - 1;) {
      const cur = runs[r];
      const nxt = runs[r + 1];
      const curWaterLike = cur.obstacleKind === 'water' || cur.obstacleKind === 'ford';
      const nxtWaterLike = nxt.obstacleKind === 'water' || nxt.obstacleKind === 'ford';
      const gap = nxt.startIdx - cur.endIdx - 1;
      if (curWaterLike && nxtWaterLike && (cur.obstacleKind === 'water' || nxt.obstacleKind === 'water') && gap <= 3) {
        const aPt = sampled[Math.max(0, cur.startIdx - 1)];
        const bPt = sampled[Math.min(sampled.length - 1, nxt.endIdx + 1)];
        if (Math.hypot(bPt.tx - aPt.tx, bPt.tz - aPt.tz) <= 52.0) {
          cur.obstacleKind = 'water';
          cur.endIdx = nxt.endIdx;
          cur.seepCount += nxt.seepCount;
          runs.splice(r + 1, 1);
          continue;
        }
      }
      r++;
    }
  }

  const crossingProtected = new Uint8Array(gridSize * gridSize);
  let rejected = false;

  // Detect dry low-ground plateau-to-plateau viaduct spans BEFORE cliff runs so cliff-rimmed gorges
  // stamp a single elevated viaduct rather than turning both plateau rims into tunnels/ramps.
  const sampledInViaduct = new Uint8Array(sampled.length);
  if (
    (paintAsphalt || allowViaductOnAsphalt) &&
    allowBridges &&
    (linkClass === 'highway' || linkClass === 'arterial' || linkClass === 'portal')
  ) {
    const hasWetNearby = (tx: number, tz: number, rad = 2): boolean => {
      const x0 = Math.max(0, tx - rad);
      const x1 = Math.min(gridSize - 1, tx + rad);
      const z0 = Math.max(0, tz - rad);
      const z1 = Math.min(gridSize - 1, tz + rad);
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          if (isWaterOrSeepBiome(biomes[z * gridSize + x])) return true;
        }
      }
      return false;
    };
    let i = 0;
    while (i < sampled.length - 5) {
      const p0 = sampled[i];
      const idx0 = p0.tz * gridSize + p0.tx;
      const h0 = heights[idx0];
      if (
        h0 < 0.55 ||
        isObstacleBiome(biomes[idx0]) ||
        (!paintAsphalt && biomes[idx0] !== BIOME.ASPHALT) ||
        crossingProtected[idx0] ||
        isInsideSpawnBuildZone(p0.tx, p0.tz, spawns) ||
        hasWetNearby(p0.tx, p0.tz, 2)
      ) {
        i++;
        continue;
      }
      // Look ahead for a dry low-ground gorge (>= 4 tiles <= minEndH - 0.35) returning to a matching plateau (>= 0.55)
      let j = i + 1;
      let lowTiles = 0;
      let maxLowH = -Infinity;
      let maxMidH = -Infinity;
      let hitObs = false;
      while (j < sampled.length) {
        const pj = sampled[j];
        const jIdx = pj.tz * gridSize + pj.tx;
        const jb = biomes[jIdx];
        if (
          isWaterOrSeepBiome(jb) ||
          jb === BIOME.CONCRETE ||
          crossingProtected[jIdx] ||
          hasWetNearby(pj.tx, pj.tz, 2)
        ) {
          hitObs = true;
          break;
        }
        const hj = heights[jIdx];
        const spanNow = Math.hypot(pj.tx - p0.tx, pj.tz - p0.tz);
        if (spanNow > 34.0) break;
        if (hj > maxMidH) maxMidH = hj;
        if (hj <= h0 - 0.35) {
          lowTiles++;
          if (hj > maxLowH) maxLowH = hj;
          j++;
          continue;
        }
        const maxEnd = Math.max(h0, hj);
        if (
          jb !== BIOME.CLIFF &&
          (paintAsphalt || jb === BIOME.ASPHALT) &&
          lowTiles >= 4 &&
          hj >= 0.55 &&
          Math.abs(hj - h0) <= 0.7 &&
          spanNow >= 6.0 &&
          maxMidH <= maxEnd + 0.35 &&
          maxLowH <= Math.min(h0, hj) - 0.35
        ) {
          const vRes = stampCrossing({
            kind: 'viaduct',
            ax: p0.tx,
            az: p0.tz,
            bx: pj.tx,
            bz: pj.tz,
            halfWidth,
            biomes,
            heights,
            walkGrid,
            buildGrid,
            spawns,
            fineKeepout,
            roadHeight,
            gridSize,
            tileSize,
            seenBridgeMidpoints,
          });
          if (vRes) {
            linkCrossings.push(vRes.crossing);
            for (let k = i; k <= j; k++) sampledInViaduct[k] = 1;
            const minX = Math.max(2, Math.floor(Math.min(p0.tx, pj.tx) - halfWidth - 1));
            const maxX = Math.min(gridSize - 3, Math.ceil(Math.max(p0.tx, pj.tx) + halfWidth + 1));
            const minZ = Math.max(2, Math.floor(Math.min(p0.tz, pj.tz) - halfWidth - 1));
            const maxZ = Math.min(gridSize - 3, Math.ceil(Math.max(p0.tz, pj.tz) + halfWidth + 1));
            for (let tz = minZ; tz <= maxZ; tz++) {
              for (let tx = minX; tx <= maxX; tx++) {
                if (distToSeg2D(tx, tz, p0.tx, p0.tz, pj.tx, pj.tz) <= halfWidth) {
                  crossingProtected[tz * gridSize + tx] = 1;
                }
              }
            }
          }
          i = j;
          break;
        }
        if (jb === BIOME.CLIFF) {
          j++;
          continue;
        }
        if (lowTiles === 0) break;
        j++;
      }
      if (hitObs || j === i + 1 || i < j) i++;
    }
  }

  for (let r = 0; r < runs.length; r++) {
    const run = runs[r];
    const obsCount = run.endIdx - run.startIdx + 1;
    let anchorBefore = Math.max(0, run.startIdx - (obsCount <= 3 ? 2 : 1));
    let anchorAfter = Math.min(sampled.length - 1, run.endIdx + (obsCount <= 3 ? 2 : 1));
    while (
      Math.hypot(
        sampled[anchorAfter].tx - sampled[anchorBefore].tx,
        sampled[anchorAfter].tz - sampled[anchorBefore].tz
      ) < 5.0
    ) {
      const canPrev =
        anchorBefore > 0 &&
        !isObstacleBiome(biomes[sampled[anchorBefore - 1].tz * gridSize + sampled[anchorBefore - 1].tx]);
      const canNext =
        anchorAfter < sampled.length - 1 &&
        !isObstacleBiome(biomes[sampled[anchorAfter + 1].tz * gridSize + sampled[anchorAfter + 1].tx]);
      if (!canPrev && !canNext) break;
      if (canPrev) anchorBefore--;
      if (canNext) anchorAfter++;
    }
    const aPt = sampled[anchorBefore];
    const bPt = sampled[anchorAfter];
    const spanTiles = Math.hypot(bPt.tx - aPt.tx, bPt.tz - aPt.tz);

    // Water / Seep / Ford run
    if (run.obstacleKind === 'ford') {
      if (
        paintAsphalt &&
        (linkClass === 'highway' || linkClass === 'arterial') &&
        allowBridges &&
        obsCount >= 2 &&
        spanTiles >= 4.0 &&
        spanTiles <= 56.0
      ) {
        const res = stampCrossing({
          kind: spanStructureKind(spanTiles),
          ax: aPt.tx,
          az: aPt.tz,
          bx: bPt.tx,
          bz: bPt.tz,
          halfWidth,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          moisture,
          spawns,
          fineKeepout,
          roadHeight,
          gridSize,
          tileSize,
          seenBridgeMidpoints,
        });
        if (res) {
          linkCrossings.push(res.crossing);
          if (res.autoBridge) autoBridges.push(res.autoBridge);
          continue;
        }
      }
      linkCrossings.push({ kind: 'ford', a: [aPt.tx, aPt.tz], b: [bPt.tx, bPt.tz] });
      continue;
    }

    if (run.obstacleKind === 'cliff') {
      let coveredByViaduct = false;
      for (let si = run.startIdx; si <= run.endIdx; si++) {
        if (sampledInViaduct[si]) {
          coveredByViaduct = true;
          break;
        }
      }
      if (coveredByViaduct) continue;

      const ha = heights[aPt.tz * gridSize + aPt.tx];
      const hb = heights[bPt.tz * gridSize + bPt.tx];
      const maxEndH = Math.max(ha, hb);
      let maxCliffH = -Infinity;
      for (let si = run.startIdx; si <= run.endIdx; si++) {
        const st = sampled[si];
        const sh = heights[st.tz * gridSize + st.tx];
        if (sh > maxCliffH) maxCliffH = sh;
      }
      const midTile = sampled[Math.floor((run.startIdx + run.endIdx) * 0.5)];
      const isElevatedRidge = isElevatedCliffRidge({
        biomes,
        heights,
        walkGrid,
        gridSize,
        ax: aPt.tx,
        az: aPt.tz,
        bx: bPt.tx,
        bz: bPt.tz,
        midTx: midTile.tx,
        midTz: midTile.tz,
        maxEndH,
        maxCliffH,
        requireBothFlanks: true,
      });
      const bothEndsPaved =
        paintAsphalt ||
        (biomes[aPt.tz * gridSize + aPt.tx] === BIOME.ASPHALT && biomes[bPt.tz * gridSize + bPt.tx] === BIOME.ASPHALT);

      if (isElevatedRidge && bothEndsPaved && allowTunnels && obsCount >= 2 && spanTiles >= 4.0 && spanTiles <= 18.0) {
        const res = stampCrossing({
          kind: 'tunnel',
          ax: aPt.tx,
          az: aPt.tz,
          bx: bPt.tx,
          bz: bPt.tz,
          halfWidth: 1.35,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          spawns,
          fineKeepout,
          roadHeight,
          gridSize,
          tileSize,
          seenTunnelMidpoints,
          tunnelCountOffset: tunnels.length,
        });
        if (res) {
          linkCrossings.push(res.crossing);
          if (res.tunnel) tunnels.push(res.tunnel);
          const minX = Math.max(2, Math.floor(Math.min(aPt.tx, bPt.tx) - 2));
          const maxX = Math.min(gridSize - 3, Math.ceil(Math.max(aPt.tx, bPt.tx) + 2));
          const minZ = Math.max(2, Math.floor(Math.min(aPt.tz, bPt.tz) - 2));
          const maxZ = Math.min(gridSize - 3, Math.ceil(Math.max(aPt.tz, bPt.tz) + 2));
          for (let tz = minZ; tz <= maxZ; tz++) {
            for (let tx = minX; tx <= maxX; tx++) {
              if (distToSeg2D(tx, tz, aPt.tx, aPt.tz, bPt.tx, bPt.tz) <= 1.5) {
                crossingProtected[tz * gridSize + tx] = 1;
              }
            }
          }
        }
      } else if (paintAsphalt && spanTiles >= 3.5 && spanTiles <= 22.0) {
        // One-sided mesa/terrace step: pave a graded ramp across the cliff skirt without stamping an open-air tunnel
        const res = stampCrossing({
          kind: 'ramp',
          ax: aPt.tx,
          az: aPt.tz,
          bx: bPt.tx,
          bz: bPt.tz,
          halfWidth: Math.min(halfWidth, 1.45),
          biomes,
          heights,
          walkGrid,
          buildGrid,
          spawns,
          fineKeepout,
          roadHeight,
          gridSize,
          tileSize,
        });
        if (res) {
          linkCrossings.push(res.crossing);
          const minX = Math.max(2, Math.floor(Math.min(aPt.tx, bPt.tx) - 2));
          const maxX = Math.min(gridSize - 3, Math.ceil(Math.max(aPt.tx, bPt.tx) + 2));
          const minZ = Math.max(2, Math.floor(Math.min(aPt.tz, bPt.tz) - 2));
          const maxZ = Math.min(gridSize - 3, Math.ceil(Math.max(aPt.tz, bPt.tz) + 2));
          for (let tz = minZ; tz <= maxZ; tz++) {
            for (let tx = minX; tx <= maxX; tx++) {
              if (distToSeg2D(tx, tz, aPt.tx, aPt.tz, bPt.tx, bPt.tz) <= 1.5) {
                crossingProtected[tz * gridSize + tx] = 1;
              }
            }
          }
        }
      }
      continue;
    }

    // Water / Seep run
    if (obsCount < 2) {
      // Single-tile water nibble: convert via ford if allowed so road stays walkable without paving water
      if (allowFords) {
        const wTile = sampled[run.startIdx];
        const fordRes = stampCrossing({
          kind: 'ford',
          ax: aPt.tx,
          az: aPt.tz,
          bx: bPt.tx,
          bz: bPt.tz,
          halfWidth: 1.5,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          moisture,
          spawns,
          fineKeepout,
          gridSize,
        });
        if (fordRes) {
          linkCrossings.push(fordRes.crossing);
        } else if (paintAsphalt) {
          const wIdx = wTile.tz * gridSize + wTile.tx;
          if (isWaterOrSeepBiome(biomes[wIdx])) {
            biomes[wIdx] = BIOME.FORD;
            heights[wIdx] = -0.22;
            walkGrid[wIdx] = 1;
            buildGrid[wIdx] = 0;
          }
        }
      }
      continue;
    }

    let chosenKind = chooseCrossingKind({
      obstacleKind: 'water',
      spanTiles,
      obstacleTiles: obsCount,
      seepTiles: run.seepCount,
      linkClass,
    });

    if ((chosenKind === 'bridge' || chosenKind === 'causeway') && !allowBridges) {
      if (allowFords && spanTiles <= 16.0) {
        chosenKind = 'ford';
      } else {
        if (paintAsphalt) rejected = true;
        continue;
      }
    }

    if (chosenKind === 'ford' && !allowFords) {
      if (allowBridges && spanTiles >= 4.0 && spanTiles <= 56.0) {
        chosenKind = spanStructureKind(spanTiles);
      } else {
        if (paintAsphalt) rejected = true;
        continue;
      }
    }

    // For non-paving tracks, only record ford crossing without paving asphalt
    if (!paintAsphalt) {
      if (chosenKind === 'ford') {
        const res = stampCrossing({
          kind: 'ford',
          ax: aPt.tx,
          az: aPt.tz,
          bx: bPt.tx,
          bz: bPt.tz,
          halfWidth: 1.85,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          moisture,
          spawns,
          fineKeepout,
          gridSize,
        });
        if (res) linkCrossings.push(res.crossing);
      }
      continue;
    }

    const res = stampCrossing({
      kind: chosenKind,
      ax: aPt.tx,
      az: aPt.tz,
      bx: bPt.tx,
      bz: bPt.tz,
      halfWidth,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      moisture,
      spawns,
      fineKeepout,
      roadHeight,
      gridSize,
      tileSize,
      seenBridgeMidpoints,
    });

    if (res) {
      linkCrossings.push(res.crossing);
      if (res.autoBridge) {
        autoBridges.push(res.autoBridge);
      }
      if (chosenKind !== 'ford') {
        // Mark deck footprint as protected so dry painter doesn't alter bridge deck height
        const minX = Math.max(2, Math.floor(Math.min(aPt.tx, bPt.tx) - halfWidth - 1));
        const maxX = Math.min(gridSize - 3, Math.ceil(Math.max(aPt.tx, bPt.tx) + halfWidth + 1));
        const minZ = Math.max(2, Math.floor(Math.min(aPt.tz, bPt.tz) - halfWidth - 1));
        const maxZ = Math.min(gridSize - 3, Math.ceil(Math.max(aPt.tz, bPt.tz) + halfWidth + 1));
        for (let tz = minZ; tz <= maxZ; tz++) {
          for (let tx = minX; tx <= maxX; tx++) {
            if (distToSeg2D(tx, tz, aPt.tx, aPt.tz, bPt.tx, bPt.tz) <= halfWidth) {
              crossingProtected[tz * gridSize + tx] = 1;
            }
          }
        }
      }
    } else if (allowFords && spanTiles <= 16.0) {
      const fordRes = stampCrossing({
        kind: 'ford',
        ax: aPt.tx,
        az: aPt.tz,
        bx: bPt.tx,
        bz: bPt.tz,
        halfWidth: 1.85,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        moisture,
        spawns,
        fineKeepout,
        gridSize,
      });
      if (fordRes) {
        linkCrossings.push(fordRes.crossing);
      } else {
        rejected = true;
      }
    } else {
      rejected = true;
    }
  }

  if (rejected) {
    return { crossings: linkCrossings, rejected: true };
  }

  if (paintAsphalt) {
    stampCutAndFillRoadPolyline({
      pts,
      halfWidth,
      skirtWidth: 1.8,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      spawns,
      fineKeepout,
      minFloor: Math.max(0.08, roadHeight ?? 0.08),
      skipObstacles: true,
      skipSpawnZones: true,
      crossingProtected,
      gridSize,
    });
  }

  return { crossings: linkCrossings, rejected: false };
}

/**
 * The tiles a collapsed tunnel portal closes (#59): every walkable tile across the tunnel's
 * cross-section, for its whole length. From each tile of the centreline, the scan steps sideways
 * (perpendicular to the tunnel) both ways while the ground stays walkable, up to `maxHalfWidth` tiles.
 */
export function tunnelCrossSectionTiles(
  tunnel: Pick<MapTunnel, 'ax' | 'az' | 'bx' | 'bz' | 'tiles'>,
  walkGrid: Uint8Array,
  gridSize: number,
  maxHalfWidth = 3
): TilePoint[] {
  const out: TilePoint[] = [];
  const seen = new Set<number>();
  const dx = tunnel.bx - tunnel.ax;
  const dz = tunnel.bz - tunnel.az;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  const fx = dx / len;
  const fz = dz / len;
  const push = (tx: number, tz: number): boolean => {
    if (tx < 0 || tz < 0 || tx >= gridSize || tz >= gridSize) return false;
    const idx = tz * gridSize + tx;
    if (walkGrid[idx] !== 1) return false;
    if (!seen.has(idx)) {
      seen.add(idx);
      out.push({ tx, tz });
    }
    return true;
  };
  for (const t of tunnel.tiles || []) {
    for (const along of [0, -0.5, 0.5]) {
      const cx = t.tx + fx * along;
      const cz = t.tz + fz * along;
      push(Math.round(cx), Math.round(cz));
      for (const side of [1, -1]) {
        for (let k = 0.5; k <= maxHalfWidth; k += 0.5) {
          if (!push(Math.round(cx + nx * k * side), Math.round(cz + nz * k * side))) break;
        }
      }
    }
  }
  return out;
}
