/**
 * Shared terrain, spawn, road, and node helpers used across pre-built map recipe modules.
 */

import { clamp, lerp, smoothstep } from '../../engine/math.js';
import { BIOME, fbm2D, paintDisk, computeRegularSpawns, type LegacyMapContext, type SpawnPoint } from './constants.js';
import { paintAsphaltPolyline } from './roadsAndUrban.js';
import {
  paintCliffMesa,
  paintRollingHills,
  paintSwitchbackRamp,
  type RollingHillsOptions,
} from './terrainSculpting.js';

export interface StandardCornerSpawnOptions {
  twoP?: readonly SpawnPoint[];
  fourP?: readonly SpawnPoint[];
  threeP?: readonly SpawnPoint[];
  fallbackRadius?: number;
  fallbackAngle?: number;
  fallbackCount?: number;
}

const DEFAULT_2P_DIAGONAL: readonly SpawnPoint[] = [
  { tx: 18, tz: 125 },
  { tx: 125, tz: 18 },
];

const DEFAULT_4P_CORNERS: readonly SpawnPoint[] = [
  { tx: 18, tz: 125 },
  { tx: 125, tz: 18 },
  { tx: 18, tz: 18 },
  { tx: 125, tz: 125 },
];

/**
 * Returns fresh copies of the standard 4-corner spawn positions (inset `18` / `125`).
 */
export function createCorner4PSpawns(): SpawnPoint[] {
  return DEFAULT_4P_CORNERS.map((s) => ({ ...s }));
}

/**
 * Returns fresh copies of the 6-player West-vs-East split spawns (used by causeway/canal maps).
 */
export function createSixPlayerSplitSpawns(GC: number): SpawnPoint[] {
  return [
    { tx: 20, tz: 118 },
    { tx: 123, tz: 25 },
    { tx: 18, tz: GC },
    { tx: 125, tz: GC },
    { tx: 20, tz: 25 },
    { tx: 123, tz: 118 },
  ];
}

/**
 * Resolves standard 2P / 4P / N-player spawns with optional custom overrides per player count.
 */
export function resolveStandardSpawns(
  pCount: number,
  GS: number,
  options: StandardCornerSpawnOptions = {}
): SpawnPoint[] {
  if (pCount === 2) {
    return (options.twoP ?? DEFAULT_2P_DIAGONAL).map((s) => ({ ...s }));
  }
  if (pCount === 4) {
    return (options.fourP ?? DEFAULT_4P_CORNERS).map((s) => ({ ...s }));
  }
  if (pCount === 3 && options.threeP) {
    return options.threeP.map((s) => ({ ...s }));
  }
  const count = options.fallbackCount ?? pCount;
  return computeRegularSpawns(count, options.fallbackRadius ?? 55, options.fallbackAngle ?? 150, GS);
}

/**
 * Iterates every tile in the legacy generation grid, computing base FBM noise once per tile.
 */
export function forEachNoiseTile(
  ctx: LegacyMapContext,
  freq: number,
  visit: (tx: number, tz: number, idx: number, n: number) => void
): void {
  const { GS, seed } = ctx;
  for (let tz = 0; tz < GS; tz++) {
    for (let tx = 0; tx < GS; tx++) {
      const idx = tz * GS + tx;
      visit(tx, tz, idx, fbm2D(tx * freq, tz * freq, seed));
    }
  }
}

/**
 * Paints a flat dirt base with gentle FBM height variation and uniform moisture.
 */
export function paintFlatNoiseTerrain(
  ctx: LegacyMapContext,
  heightAmp: number,
  moistureVal: number,
  freq = 0.055
): void {
  const { heights, biomes, moisture } = ctx;
  forEachNoiseTile(ctx, freq, (_tx, _tz, idx, n) => {
    heights[idx] = (n - 0.5) * heightAmp;
    biomes[idx] = BIOME.DIRT;
    moisture[idx] = moistureVal;
  });
}

/**
 * Fills the entire grid with dirt + constant moisture and applies rolling hill relief.
 */
export function fillDirtAndRollingHills(ctx: LegacyMapContext, moistureVal: number, hills: RollingHillsOptions): void {
  const { GN, GS, heights, biomes, moisture, seed } = ctx;
  for (let i = 0; i < GN; i++) {
    biomes[i] = BIOME.DIRT;
    moisture[i] = moistureVal;
  }
  paintRollingHills(heights, biomes, seed, hills, GS);
}

/**
 * Paints a circular zone across biomes, heights, walkGrid, and optionally buildGrid.
 */
export function paintDiskZone(
  ctx: LegacyMapContext,
  cx: number,
  cz: number,
  radius: number,
  biomeVal: number,
  heightVal: number,
  buildable?: number
): void {
  const { biomes, heights, walkGrid, buildGrid, GS } = ctx;
  paintDisk(biomes, cx, cz, radius, biomeVal, GS);
  paintDisk(heights, cx, cz, radius, heightVal, GS);
  paintDisk(walkGrid, cx, cz, radius, 1, GS);
  if (buildable !== undefined) {
    paintDisk(buildGrid, cx, cz, radius, buildable, GS);
  }
}

// The 21-tile playfield pad reaches about eight tiles from the centre on
// the recipe grid. Blend its edges into the surrounding land, leaving the
// roads and the short wall anchors to their dedicated passes.
export function gradeSpawnPlateaus(ctx: LegacyMapContext): void {
  const { GS, heights, biomes, spawns, baseHeight } = ctx;
  for (const { tx, tz } of spawns) {
    for (let z = Math.max(0, tz - 12); z <= Math.min(GS - 1, tz + 12); z++) {
      for (let x = Math.max(0, tx - 12); x <= Math.min(GS - 1, tx + 12); x++) {
        const idx = z * GS + x;
        if (biomes[idx] !== BIOME.DIRT) continue;
        const distance = Math.max(Math.abs(x - tx), Math.abs(z - tz));
        heights[idx] = lerp(baseHeight, heights[idx], smoothstep(7.5, 12, distance));
      }
    }
  }
}

/**
 * Paints a list of solid cliff bank rectangles.
 */
export function paintCliffRects(
  ctx: LegacyMapContext,
  rects: ReadonlyArray<readonly [number, number, number, number]>,
  heightVal: number
): void {
  const { biomes, heights, walkGrid, buildGrid, GS } = ctx;
  for (const [x0, z0, x1, z1] of rects) {
    for (let tz = z0; tz <= z1; tz++) {
      for (let tx = x0; tx <= x1; tx++) {
        const idx = tz * GS + tx;
        biomes[idx] = BIOME.CLIFF;
        heights[idx] = heightVal;
        walkGrid[idx] = 0;
        buildGrid[idx] = 0;
      }
    }
  }
}

/**
 * Paints a list of cliff mesas with a configurable per-mesa seed offset.
 */
export function paintCliffMesaList(
  ctx: LegacyMapContext,
  mesas: ReadonlyArray<readonly [number, number, number]>,
  heightVal: number,
  seedOffset: (cx: number, cz: number) => number,
  skipSpawnMargin = false
): void {
  const { biomes, heights, walkGrid, buildGrid, seed, spawns, GS } = ctx;
  for (const [cx, cz, cr] of mesas) {
    paintCliffMesa(
      cx,
      cz,
      cr,
      heightVal,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      seed + seedOffset(cx, cz),
      spawns,
      GS,
      skipSpawnMargin
    );
  }
}

/**
 * Unit direction vector pointing from `(tx, tz)` toward map center `(GC, GC)`.
 */
export function unitDirToCenter(tx: number, tz: number, GC: number): { ux: number; uz: number } {
  const dx = GC - tx;
  const dz = GC - tz;
  const len = Math.hypot(dx, dz) || 1;
  return { ux: dx / len, uz: dz / len };
}

/**
 * Paints a smooth driveable ramp apron (`BIOME.RAMP` shoulders + continuous `BIOME.ASPHALT`
 * centerline) climbing from `hStart` to `hEnd`.
 */
export function paintRampWithCenterRoad(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  rampHalfW: number,
  roadHalfW: number,
  hStart: number,
  hEnd: number,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  gridSize: number,
  recordTo?: Array<Array<[number, number]>>
): void {
  paintSwitchbackRamp(
    [
      [ax, az],
      [bx, bz],
    ],
    rampHalfW,
    hStart,
    hEnd,
    biomes,
    heights,
    walkGrid,
    buildGrid,
    gridSize
  );
  paintAsphaltPolyline(
    [
      [ax, az],
      [bx, bz],
    ],
    roadHalfW,
    biomes,
    heights,
    walkGrid,
    buildGrid,
    (t) => lerp(hStart, hEnd, t),
    gridSize,
    false,
    recordTo
  );
  const minX = clamp(Math.floor(Math.min(ax, bx) - rampHalfW - 1), 2, gridSize - 3);
  const maxX = clamp(Math.ceil(Math.max(ax, bx) + rampHalfW + 1), 2, gridSize - 3);
  const minZ = clamp(Math.floor(Math.min(az, bz) - rampHalfW - 1), 2, gridSize - 3);
  const maxZ = clamp(Math.ceil(Math.max(az, bz) + rampHalfW + 1), 2, gridSize - 3);
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const idx = tz * gridSize + tx;
      if (biomes[idx] === BIOME.RAMP) {
        walkGrid[idx] = 1;
        buildGrid[idx] = 0;
      }
    }
  }
}

/**
 * Paints a single straight portal road spur at constant elevation `h`.
 */
export function paintPortalSpur(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  h: number,
  ctx: LegacyMapContext,
  halfWidth = 1.1
): void {
  paintAsphaltPolyline(
    [
      [ax, az],
      [bx, bz],
    ],
    halfWidth,
    ctx.biomes,
    ctx.heights,
    ctx.walkGrid,
    ctx.buildGrid,
    h,
    ctx.GS,
    false,
    ctx.presetRoads
  );
}

/**
 * Pushes 4 symmetric quadrant points `(low, low), (high, high), (low, high), (high, low)`
 * plus 4 cardinal points `(GC, cardLow), (GC, cardHigh), (cardLow, GC), (cardHigh, GC)`.
 */
export function pushQuadAndCardinalSeepNodes(
  seepNodes: LegacyMapContext['seepNodes'],
  quadLow: number,
  quadHigh: number,
  quadVariant: number,
  cardLow: number,
  cardHigh: number,
  cardVariant: number,
  GC: number
): void {
  seepNodes.push(
    { tx: quadLow, tz: quadLow, variant: quadVariant },
    { tx: quadHigh, tz: quadHigh, variant: quadVariant },
    { tx: quadLow, tz: quadHigh, variant: quadVariant },
    { tx: quadHigh, tz: quadLow, variant: quadVariant },
    { tx: GC, tz: cardLow, variant: cardVariant },
    { tx: GC, tz: cardHigh, variant: cardVariant },
    { tx: cardLow, tz: GC, variant: cardVariant },
    { tx: cardHigh, tz: GC, variant: cardVariant }
  );
}

/**
 * Pushes 4 symmetric quadrant points `(low, low), (high, high), (low, high), (high, low)`
 * for seep nodes.
 */
export function pushQuadSeepNodes(
  seepNodes: LegacyMapContext['seepNodes'],
  lowX: number,
  highX: number,
  lowZ: number,
  highZ: number,
  variant: number,
  diagonalOrder = false
): void {
  const coords: ReadonlyArray<readonly [number, number]> = diagonalOrder
    ? [
        [lowX, lowZ],
        [highX, highZ],
        [lowX, highZ],
        [highX, lowZ],
      ]
    : [
        [lowX, lowZ],
        [highX, lowZ],
        [lowX, highZ],
        [highX, highZ],
      ];
  for (const [tx, tz] of coords) {
    seepNodes.push({ tx, tz, variant });
  }
}

/**
 * Pushes 4 cardinal salvage points around `(GC, GC)` plus 2 diagonal corner salvage points.
 */
export function pushCardinalAndDiagSalvageNodes(
  salvageNodes: LegacyMapContext['salvageNodes'],
  cardLow: number,
  cardHigh: number,
  diagLow: number,
  diagHigh: number,
  GC: number
): void {
  salvageNodes.push(
    { tx: cardLow, tz: GC },
    { tx: cardHigh, tz: GC },
    { tx: GC, tz: cardLow },
    { tx: GC, tz: cardHigh },
    { tx: diagLow, tz: diagLow },
    { tx: diagHigh, tz: diagHigh }
  );
}
