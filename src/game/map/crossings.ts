/**
 * Pure crossing classification, candidate span precomputation, and terrain/deck stamping.
 * Every ford, bridge, causeway, viaduct, and tunnel goes through this module.
 * Strictly independent of src/engine, src/ui, and src/ai.
 */

import { BIOME, isInsideSpawnBuildZone, type MapTunnel, type SpawnPoint, type TilePoint } from './constants.js';
import type { Crossing, CrossingKind, LinkClass } from './worldGraph.js';

export type CrossingRouteMode = 'highway' | 'arterial' | 'portal' | 'track';
export type CrossingObstacleKind = 'water' | 'cliff' | 'low_ground';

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
  const dist = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(2, Math.ceil(dist * 1.5));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const tx = clampVal(Math.round(ax + (bx - ax) * t), 0, gridSize - 1);
    const tz = clampVal(Math.round(az + (bz - az) * t), 0, gridSize - 1);
    if (isObstacleBiome(biomes[tz * gridSize + tx])) return true;
  }
  return false;
}

/**
 * Decide which crossing structure fits an obstacle span.
 */
export function chooseCrossingKind(params: ChooseCrossingParams): CrossingKind {
  const { obstacleKind, spanTiles, obstacleTiles, seepTiles, linkClass } = params;
  if (obstacleKind === 'cliff') return 'tunnel';
  if (obstacleKind === 'low_ground') return 'viaduct';

  if (linkClass === 'track') {
    return 'ford';
  }
  if (linkClass === 'arterial' && seepTiles === 0 && spanTiles <= 10) {
    return 'ford';
  }
  if (obstacleTiles >= 18 || spanTiles >= 22) {
    return 'causeway';
  }
  return 'bridge';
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
        if (n1Dry && !segmentTouchesObstacle(cTx, cTz, n1Tx, n1Tz, biomes, gridSize)) {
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

          if (keepoutHit || firstObsIdx <= 0 || lastObsIdx >= rayTiles.length - 1) break;
          // Ensure no mixed cliff+water crossing and contiguous obstacle span
          if (waterCount >= 2 && cliffCount >= 2) break;
          if (waterCount < 2 && cliffCount < 2) break;

          const obstacleKind: CrossingObstacleKind = cliffCount >= 2 ? 'cliff' : 'water';
          const obstacleTiles = obstacleKind === 'cliff' ? cliffCount : waterCount;
          let extraObsOutsideRun = false;
          for (let ri = firstObsIdx; ri <= lastObsIdx; ri++) {
            const b = rayTiles[ri].b;
            if (obstacleKind === 'cliff' && isWaterOrSeepBiome(b)) {
              extraObsOutsideRun = true;
              break;
            }
            if (obstacleKind === 'water' && b === BIOME.CLIFF) {
              extraObsOutsideRun = true;
              break;
            }
          }
          if (extraObsOutsideRun) break;

          // Anchor on dry bank tiles framing the obstacle
          const aIdx = Math.max(0, firstObsIdx - (obstacleTiles <= 4 ? 2 : 1));
          const bIdx = Math.min(rayTiles.length - 1, lastObsIdx + (obstacleTiles <= 4 ? 2 : 1));
          const ax = rayTiles[aIdx].tx;
          const az = rayTiles[aIdx].tz;
          const bx = rayTiles[bIdx].tx;
          const bz = rayTiles[bIdx].tz;

          if (!isFineDryWalkable(ax, az) || !isFineDryWalkable(bx, bz)) break;
          const mx = Math.round((ax + bx) * 0.5);
          const mz = Math.round((az + bz) * 0.5);
          if (isInsideSpawnBuildZone(mx, mz, spawns)) break;

          const spanTiles = Math.hypot(bx - ax, bz - az);
          const limit = obstacleKind === 'cliff' ? maxTunnelSpan : maxBridgeSpan;
          if (spanTiles < 4.0 || spanTiles > limit) break;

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
          else if (kind === 'tunnel') baseCost = 1350 + spanInt * 125;
          else baseCost = 1200 + spanInt * 100;

          const modePenalty = mode === 'portal' ? 900 : mode === 'track' ? 350 : 0;
          const eH = heights[eTz * gridSize + eTx];
          const slopePen = kind === 'tunnel' ? 0 : Math.round(Math.max(0, Math.abs(eH - cH) - 0.5) * 450);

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

  if (kind === 'tunnel') {
    if (span < 4.0 || span > 18.5) return null;
    if (seenTunnelMidpoints && seenTunnelMidpoints.some((m) => Math.hypot(m.x - mx, m.z - mz) < 8.0)) {
      return null;
    }
    const ha = heights[rAz * gridSize + rAx];
    const hb = heights[rBz * gridSize + rBx];
    const passH = clampVal((ha + hb) * 0.5, 0.12, 0.45);
    const hw = Math.min(halfWidth, 1.35);

    const minX = Math.max(2, Math.floor(Math.min(rAx, rBx) - hw - 1));
    const maxX = Math.min(gridSize - 3, Math.ceil(Math.max(rAx, rBx) + hw + 1));
    const minZ = Math.max(2, Math.floor(Math.min(rAz, rBz) - hw - 1));
    const maxZ = Math.min(gridSize - 3, Math.ceil(Math.max(rAz, rBz) + hw + 1));
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        if (distToSeg2D(tx, tz, rAx, rAz, rBx, rBz) > hw) continue;
        if (isInsideSpawnBuildZone(tx, tz, spawns)) continue;
        const idx = tz * gridSize + tx;
        if (fineKeepout && fineKeepout[idx]) continue;
        if (biomes[idx] === BIOME.CONCRETE) continue;
        biomes[idx] = BIOME.ASPHALT;
        heights[idx] = passH;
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
  if (span < 4.0 || span > 44.0) return null;

  const dupBridge = seenBridgeMidpoints?.some(
    (m) => distToSeg2D(rAx, rAz, m.ax, m.az, m.bx, m.bz) <= 2.5 && distToSeg2D(rBx, rBz, m.ax, m.az, m.bx, m.bz) <= 2.5
  );

  const rawHa = heights[rAz * gridSize + rAx];
  const rawHb = heights[rBz * gridSize + rBx];
  const dryHa = rawHa > 0 ? rawHa : 0.22;
  const dryHb = rawHb > 0 ? rawHb : 0.22;
  const deckH =
    kind === 'viaduct'
      ? Math.max(dryHa, dryHb, 0.35)
      : roadHeight !== null
        ? Math.max(roadHeight, 0.2)
        : Math.max(0.22, (dryHa + dryHb) * 0.5);

  const minX = Math.max(2, Math.floor(Math.min(rAx, rBx) - halfWidth - 1));
  const maxX = Math.min(gridSize - 3, Math.ceil(Math.max(rAx, rBx) + halfWidth + 1));
  const minZ = Math.max(2, Math.floor(Math.min(rAz, rBz) - halfWidth - 1));
  const maxZ = Math.min(gridSize - 3, Math.ceil(Math.max(rAz, rBz) + halfWidth + 1));

  // Collect valid deck tile indices first so we never paint a partial <4-tile deck over water
  const deckIndices: number[] = [];
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if (distToSeg2D(tx, tz, rAx, rAz, rBx, rBz) > halfWidth) continue;
      if (isInsideSpawnBuildZone(tx, tz, spawns)) continue;
      const idx = tz * gridSize + tx;
      if (fineKeepout && fineKeepout[idx]) continue;
      if (biomes[idx] === BIOME.CONCRETE) continue;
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
  if (dupBridge) {
    return { crossing };
  }
  seenBridgeMidpoints?.push({ ax: rAx, az: rAz, bx: rBx, bz: rBz, mx, mz });
  return {
    crossing,
    autoBridge: [rAx, rAz, rBx, rBz, halfWidth],
  };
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

  const crossingProtected = new Uint8Array(gridSize * gridSize);
  let rejected = false;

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
        spanTiles <= 44.0
      ) {
        const res = stampCrossing({
          kind: spanTiles >= 22.0 ? 'causeway' : 'bridge',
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
      if (allowTunnels && obsCount >= 2 && spanTiles >= 4.0 && spanTiles <= 18.0) {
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
      if (allowBridges && spanTiles >= 4.0 && spanTiles <= 44.0) {
        chosenKind = spanTiles >= 22.0 ? 'causeway' : 'bridge';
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
    for (let s = 0; s < pts.length - 1; s++) {
      const [ax, az] = pts[s];
      const [bx, bz] = pts[s + 1];
      const ha =
        heights[clampVal(Math.round(az), 0, gridSize - 1) * gridSize + clampVal(Math.round(ax), 0, gridSize - 1)];
      const hb =
        heights[clampVal(Math.round(bz), 0, gridSize - 1) * gridSize + clampVal(Math.round(bx), 0, gridSize - 1)];
      const segMinX = Math.max(2, Math.floor(Math.min(ax, bx) - 2));
      const segMaxX = Math.min(gridSize - 3, Math.ceil(Math.max(ax, bx) + 2));
      const segMinZ = Math.max(2, Math.floor(Math.min(az, bz) - 2));
      const segMaxZ = Math.min(gridSize - 3, Math.ceil(Math.max(az, bz) + 2));
      const dx = bx - ax;
      const dz = bz - az;
      const lenSq = dx * dx + dz * dz || 1;

      for (let tz = segMinZ; tz <= segMaxZ; tz++) {
        for (let tx = segMinX; tx <= segMaxX; tx++) {
          if (isInsideSpawnBuildZone(tx, tz, spawns)) continue;
          const idx = tz * gridSize + tx;
          if (fineKeepout && fineKeepout[idx]) continue;
          if (crossingProtected[idx]) continue;
          const tProj = clampVal(((tx - ax) * dx + (tz - az) * dz) / lenSq, 0, 1);
          const px = ax + dx * tProj;
          const pz = az + dz * tProj;
          if (Math.hypot(tx - px, tz - pz) > halfWidth) continue;
          const curB = biomes[idx];
          // NEVER pave bare asphalt over water, seep, cliff, concrete, ford, or ramp!
          if (
            curB === BIOME.CONCRETE ||
            curB === BIOME.WATER ||
            curB === BIOME.SEEP ||
            curB === BIOME.CLIFF ||
            curB === BIOME.FORD ||
            curB === BIOME.RAMP
          ) {
            continue;
          }
          biomes[idx] = BIOME.ASPHALT;
          const targetH = roadHeight !== null ? roadHeight : Math.max(0.08, ha + (hb - ha) * tProj);
          heights[idx] = targetH;
          walkGrid[idx] = 1;
          buildGrid[idx] = 1;
        }
      }
    }
  }

  return { crossings: linkCrossings, rejected: false };
}
