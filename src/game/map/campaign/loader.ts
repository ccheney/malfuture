/**
 * Deterministic 192x192 campaign map loader.
 * Materializes an authored 5x5 (A1..E5) campaign survey spec into a full playable GameMapLike
 * with continuous authored outer-world horizon terrain (water, slopes, receding city, offstage roads),
 * named landmarks, closed boundaries, crossings/ramps/bridges, roads, no-build masks,
 * starter income deposits, and faction spawns.
 */

import { MAP_SIZE, SeededRNG, TILE_SIZE, WORLD_SIZE, clamp, lerp } from '../../../engine/math.js';
import { SURVEY_GRID_COLS, SURVEY_GRID_COORDS, SURVEY_GRID_ROWS, type SurveyGridCoord } from '../../campaign/types.js';
import {
  BIOME,
  MAPGEN_VERSION,
  deriveStablePropId,
  fbm2D,
  hash2D,
  normalizeSeed,
  type CrystalTile,
  type GameMapLike,
  type MapBridge,
  type MapEdgePortal,
  type MapProp,
  type ScrapFieldSpec,
  type SeepNode,
  type SpawnPoint,
  type TilePoint,
} from '../constants.js';
import { computeMapFields } from '../fields.js';
import { resolveMapTheme } from '../mapThemes.js';
import { buildCornerHeights } from '../terrainMesh.js';
import { createMapObject } from '../terrainSculpting.js';
import { addLink, addPlace, createWorldGraph, type Crossing, type CrossingKind } from '../worldGraph.js';
import {
  CAMPAIGN_MOVEMENT_CLASSES,
  type CampaignBoundaryBarrierKind,
  type CampaignCardinalEdge,
  type CampaignCellBlockerSpec,
  type CampaignCellSpec,
  type CampaignCellSurface,
  type CampaignCrossingSpec,
  type CampaignGameMap,
  type CampaignMapLoadOptions,
  type CampaignMapSpec,
  type CampaignOuterEdgeStyle,
  type CampaignPlayBounds,
  type CampaignTileRect,
  type ResolvedCampaignAccessTarget,
  type ResolvedCampaignCell,
  type ResolvedCampaignCrossing,
  type ResolvedCampaignDeposit,
  type ResolvedCampaignFactionSpawn,
  type ResolvedCampaignRoad,
  type ResolvedCampaignStarterBase,
} from './types.js';
import { assertValidCampaignMapLayout } from './validator.js';

interface LoaderTileArrays {
  heights: Float32Array;
  biomes: Uint8Array;
  moisture: Float32Array;
  walkGrid: Uint8Array;
  buildGrid: Uint8Array;
  playableMask: Uint8Array;
  noBuildMask: Uint8Array;
  infantryOnlyMask: Uint8Array;
}

const HORIZON_PROP_TYPES = ['habBlock', 'arcologyBlock', 'megaplexBlock', 'neonCapsuleHotel'] as const;

export function isCampaignMap(map: GameMapLike | null | undefined): map is CampaignGameMap {
  return Boolean(
    map && (map as Partial<CampaignGameMap>).isCampaignMap === true && (map as Partial<CampaignGameMap>).campaign
  );
}

export function computePlayBounds(
  footprint: { readonly widthTiles: number; readonly heightTiles: number },
  origin?: TilePoint
): CampaignPlayBounds {
  const widthTiles = clamp(Math.round(footprint.widthTiles), 5, MAP_SIZE);
  const heightTiles = clamp(Math.round(footprint.heightTiles), 5, MAP_SIZE);
  const defaultMinTx = Math.floor((MAP_SIZE - widthTiles) / 2);
  const defaultMinTz = Math.floor((MAP_SIZE - heightTiles) / 2);
  const minTx = origin ? clamp(Math.floor(origin.tx), 0, MAP_SIZE - widthTiles) : defaultMinTx;
  const minTz = origin ? clamp(Math.floor(origin.tz), 0, MAP_SIZE - heightTiles) : defaultMinTz;
  const maxTx = minTx + widthTiles - 1;
  const maxTz = minTz + heightTiles - 1;
  return {
    minTx,
    maxTx,
    minTz,
    maxTz,
    widthTiles,
    heightTiles,
    minX: minTx * TILE_SIZE,
    maxX: (maxTx + 1) * TILE_SIZE,
    minZ: minTz * TILE_SIZE,
    maxZ: (maxTz + 1) * TILE_SIZE,
  };
}

function partitionAxis(
  start: number,
  total: number,
  weights: readonly [number, number, number, number, number] = [1, 1, 1, 1, 1]
): Array<[number, number]> {
  const sum = weights.reduce((acc, w) => acc + Math.max(0.01, w), 0);
  const spans: Array<[number, number]> = [];
  let cur = start;
  let accum = 0;
  for (let i = 0; i < 5; i++) {
    accum += Math.max(0.01, weights[i]);
    const next = i === 4 ? start + total : start + Math.round((accum / sum) * total);
    const clampedNext = Math.max(cur + 1, Math.min(start + total - (4 - i), next));
    spans.push([cur, clampedNext - 1]);
    cur = clampedNext;
  }
  return spans;
}

export function partitionSurveyGrid(
  playBounds: CampaignPlayBounds,
  spec: Pick<CampaignMapSpec, 'colWeights' | 'rowWeights'>
): Readonly<Record<SurveyGridCoord, CampaignTileRect>> {
  const colSpans = partitionAxis(playBounds.minTx, playBounds.widthTiles, spec.colWeights);
  const rowSpans = partitionAxis(playBounds.minTz, playBounds.heightTiles, spec.rowWeights);
  const rects: Record<string, CampaignTileRect> = {};
  for (let r = 0; r < SURVEY_GRID_ROWS.length; r++) {
    const [minTz, maxTz] = rowSpans[r];
    for (let c = 0; c < SURVEY_GRID_COLS.length; c++) {
      const [minTx, maxTx] = colSpans[c];
      rects[`${SURVEY_GRID_COLS[c]}${SURVEY_GRID_ROWS[r]}`] = { minTx, maxTx, minTz, maxTz };
    }
  }
  return rects as Readonly<Record<SurveyGridCoord, CampaignTileRect>>;
}

function resolveCellPoint(rect: CampaignTileRect, offset?: { readonly du?: number; readonly dv?: number }): TilePoint {
  const w = rect.maxTx - rect.minTx;
  const h = rect.maxTz - rect.minTz;
  const u = clamp(0.5 + (offset?.du ?? 0), 0.05, 0.95);
  const v = clamp(0.5 + (offset?.dv ?? 0), 0.05, 0.95);
  return {
    tx: clamp(Math.round(rect.minTx + u * w), rect.minTx, rect.maxTx),
    tz: clamp(Math.round(rect.minTz + v * h), rect.minTz, rect.maxTz),
  };
}

function surfaceToTileProps(
  surface: CampaignCellSurface,
  buildable: boolean
): { biome: number; walk: number; build: number; moisture: number } {
  switch (surface) {
    case 'street':
      return { biome: BIOME.ASPHALT, walk: 1, build: buildable ? 1 : 0, moisture: 0.14 };
    case 'courtyard':
      return { biome: BIOME.CONCRETE, walk: 1, build: buildable ? 1 : 0, moisture: 0.12 };
    case 'dirt':
      return { biome: BIOME.DIRT, walk: 1, build: buildable ? 1 : 0, moisture: 0.22 };
    case 'marsh':
      return { biome: BIOME.MARSH, walk: 1, build: 0, moisture: 0.78 };
    case 'shallow_water':
      return { biome: BIOME.FORD, walk: 1, build: 0, moisture: 0.92 };
    case 'deep_water':
      return { biome: BIOME.WATER, walk: 0, build: 0, moisture: 1.0 };
    case 'seep':
      return { biome: BIOME.SEEP, walk: 0, build: 0, moisture: 1.0 };
    case 'cliff':
      return { biome: BIOME.CLIFF, walk: 0, build: 0, moisture: 0.15 };
  }
}

function barrierKindToTileProps(
  kind: CampaignBoundaryBarrierKind,
  fallbackElevation: number
): { biome: number; height: number; moisture: number } {
  switch (kind) {
    case 'deep_water':
      return { biome: BIOME.WATER, height: -0.88, moisture: 1.0 };
    case 'seep':
      return { biome: BIOME.SEEP, height: -0.68, moisture: 1.0 };
    case 'fence':
      return { biome: BIOME.CLIFF, height: Math.max(fallbackElevation + 0.85, 1.1), moisture: 0.15 };
    case 'building':
      return { biome: BIOME.CLIFF, height: Math.max(fallbackElevation + 1.8, 2.2), moisture: 0.12 };
    case 'cliff':
      return { biome: BIOME.CLIFF, height: Math.max(fallbackElevation + 1.6, 2.1), moisture: 0.15 };
  }
}

function stampBarrierRect(
  minTx: number,
  maxTx: number,
  minTz: number,
  maxTz: number,
  kind: CampaignBoundaryBarrierKind,
  elevation: number | undefined,
  fallbackElevation: number,
  arrays: LoaderTileArrays
): void {
  const props = barrierKindToTileProps(kind, fallbackElevation);
  const h = elevation ?? props.height;
  for (let tz = minTz; tz <= maxTz; tz++) {
    const row = tz * MAP_SIZE;
    for (let tx = minTx; tx <= maxTx; tx++) {
      const idx = row + tx;
      arrays.biomes[idx] = props.biome;
      arrays.heights[idx] = h;
      arrays.moisture[idx] = props.moisture;
      arrays.walkGrid[idx] = 0;
      arrays.buildGrid[idx] = 0;
      arrays.noBuildMask[idx] = 1;
    }
  }
}

function stampCellBlockers(
  rect: CampaignTileRect,
  cell: CampaignCellSpec,
  postCarve: boolean,
  arrays: LoaderTileArrays
): void {
  const blockers: readonly CampaignCellBlockerSpec[] = cell.blockers ?? [];
  const w = rect.maxTx - rect.minTx + 1;
  const h = rect.maxTz - rect.minTz + 1;
  for (let i = 0; i < blockers.length; i++) {
    const b = blockers[i];
    if (Boolean(b.postCarve) !== postCarve) continue;
    const x0 = clamp(rect.minTx + Math.floor(b.minU * w), rect.minTx, rect.maxTx);
    const x1 = clamp(rect.minTx + Math.ceil(b.maxU * w) - 1, x0, rect.maxTx);
    const z0 = clamp(rect.minTz + Math.floor(b.minV * h), rect.minTz, rect.maxTz);
    const z1 = clamp(rect.minTz + Math.ceil(b.maxV * h) - 1, z0, rect.maxTz);
    stampBarrierRect(x0, x1, z0, z1, b.kind, b.elevation, cell.elevation, arrays);
  }
}

function stampClosedBoundary(
  fromCell: ResolvedCampaignCell,
  toCell: ResolvedCampaignCell,
  kind: CampaignBoundaryBarrierKind,
  thicknessTiles: number,
  elevation: number | undefined,
  playBounds: CampaignPlayBounds,
  arrays: LoaderTileArrays
): void {
  const thick = Math.max(1, Math.round(thicknessTiles));
  const half = Math.floor(thick / 2);
  const refElev = Math.max(fromCell.elevation, toCell.elevation);

  if (fromCell.rowIndex === toCell.rowIndex && Math.abs(fromCell.colIndex - toCell.colIndex) === 1) {
    const borderTx = fromCell.colIndex < toCell.colIndex ? fromCell.rect.maxTx + 1 : toCell.rect.maxTx + 1;
    const minTx = clamp(borderTx - half, playBounds.minTx, playBounds.maxTx);
    const maxTx = clamp(minTx + thick - 1, minTx, playBounds.maxTx);
    const minTz = Math.max(fromCell.rect.minTz, toCell.rect.minTz);
    const maxTz = Math.min(fromCell.rect.maxTz, toCell.rect.maxTz);
    stampBarrierRect(minTx, maxTx, minTz, maxTz, kind, elevation, refElev, arrays);
  } else if (fromCell.colIndex === toCell.colIndex && Math.abs(fromCell.rowIndex - toCell.rowIndex) === 1) {
    const borderTz = fromCell.rowIndex < toCell.rowIndex ? fromCell.rect.maxTz + 1 : toCell.rect.maxTz + 1;
    const minTz = clamp(borderTz - half, playBounds.minTz, playBounds.maxTz);
    const maxTz = clamp(minTz + thick - 1, minTz, playBounds.maxTz);
    const minTx = Math.max(fromCell.rect.minTx, toCell.rect.minTx);
    const maxTx = Math.min(fromCell.rect.maxTx, toCell.rect.maxTx);
    stampBarrierRect(minTx, maxTx, minTz, maxTz, kind, elevation, refElev, arrays);
  }
}

/**
 * 4-connected cardinal tile line (never jumps diagonally) so stamping a WxW brush guarantees
 * exact corridor width W with zero corner pinches.
 */
function buildCardinalLine(ax: number, az: number, bx: number, bz: number): TilePoint[] {
  const pts: TilePoint[] = [];
  let cx = Math.round(ax);
  let cz = Math.round(az);
  const gx = Math.round(bx);
  const gz = Math.round(bz);
  pts.push({ tx: cx, tz: cz });

  const totalDx = Math.abs(gx - cx);
  const totalDz = Math.abs(gz - cz);
  const sx = cx < gx ? 1 : -1;
  const sz = cz < gz ? 1 : -1;
  let err = totalDx - totalDz;

  while (cx !== gx || cz !== gz) {
    if (cx !== gx && (cz === gz || err >= 0)) {
      cx += sx;
      err -= totalDz;
    } else {
      cz += sz;
      err += totalDx;
    }
    pts.push({ tx: cx, tz: cz });
  }
  return pts;
}

interface CorridorStampOptions {
  readonly widthTiles: number;
  readonly biome: number;
  readonly hStart: number;
  readonly hEnd: number;
  readonly moisture: number;
  readonly infantryOnly: boolean;
  readonly keepBuildable?: boolean;
}

function stampBrushCorridor(
  centerline: readonly TilePoint[],
  opts: CorridorStampOptions,
  playBounds: CampaignPlayBounds,
  arrays: LoaderTileArrays
): void {
  const w = Math.max(1, Math.round(opts.widthTiles));
  const lo = -Math.floor((w - 1) / 2);
  const hi = lo + w - 1;
  const maxStep = Math.max(1, centerline.length - 1);

  for (let i = 0; i < centerline.length; i++) {
    const t = i / maxStep;
    const h = lerp(opts.hStart, opts.hEnd, t);
    const { tx: cx, tz: cz } = centerline[i];
    const inCrossingCore = t >= 0.2 && t <= 0.8;
    for (let dz = lo; dz <= hi; dz++) {
      const tz = clamp(cz + dz, playBounds.minTz, playBounds.maxTz);
      const row = tz * MAP_SIZE;
      for (let dx = lo; dx <= hi; dx++) {
        const tx = clamp(cx + dx, playBounds.minTx, playBounds.maxTx);
        const idx = row + tx;
        const wasOpenVehicleTile = arrays.walkGrid[idx] === 1 && arrays.infantryOnlyMask[idx] === 0;
        arrays.biomes[idx] = opts.biome;
        arrays.heights[idx] = h;
        arrays.moisture[idx] = opts.moisture;
        arrays.walkGrid[idx] = 1;
        if (!opts.keepBuildable) {
          arrays.buildGrid[idx] = 0;
          arrays.noBuildMask[idx] = 1;
        }
        if (opts.infantryOnly) {
          if (!wasOpenVehicleTile || inCrossingCore) {
            arrays.infantryOnlyMask[idx] = 1;
          }
        } else {
          arrays.infantryOnlyMask[idx] = 0;
        }
      }
    }
  }
}

function crossingSurfaceToBiome(crossing: CampaignCrossingSpec): { biome: number; moisture: number } {
  if (crossing.kind === 'ramp' || crossing.surface === 'ramp') {
    return { biome: BIOME.RAMP, moisture: 0.16 };
  }
  if (crossing.kind === 'ford' || crossing.surface === 'ford') {
    return { biome: BIOME.FORD, moisture: 0.92 };
  }
  if (crossing.surface === 'concrete' || crossing.kind === 'alley') {
    return { biome: BIOME.CONCRETE, moisture: 0.14 };
  }
  if (crossing.surface === 'dirt') {
    return { biome: BIOME.DIRT, moisture: 0.22 };
  }
  return { biome: BIOME.ASPHALT, moisture: 0.14 };
}

function crossingToWorldGraphKind(kind: CampaignCrossingSpec['kind']): CrossingKind | null {
  switch (kind) {
    case 'ramp':
      return 'ramp';
    case 'bridge':
    case 'span':
      return 'bridge';
    case 'ford':
      return 'ford';
    case 'portal':
      return 'tunnel';
    default:
      return null;
  }
}

function dominantOuterEdge(tx: number, tz: number, playBounds: CampaignPlayBounds): CampaignCardinalEdge {
  const dxW = playBounds.minTx - tx;
  const dxE = tx - playBounds.maxTx;
  const dzN = playBounds.minTz - tz;
  const dzS = tz - playBounds.maxTz;
  const maxX = Math.max(dxW, dxE);
  const maxZ = Math.max(dzN, dzS);
  if (maxX >= maxZ) return dxW >= dxE ? 'west' : 'east';
  return dzN >= dzS ? 'north' : 'south';
}

function paintOuterWorldHorizon(
  spec: CampaignMapSpec,
  playBounds: CampaignPlayBounds,
  cells: Readonly<Record<SurveyGridCoord, ResolvedCampaignCell>>,
  arrays: LoaderTileArrays,
  seed: number,
  props: MapProp[],
  edgePortals: MapEdgePortal[],
  graph: ReturnType<typeof createWorldGraph>
): void {
  const outer = spec.outerWorld;
  const waterH = outer.waterElevation ?? -0.86;
  const slopeBaseH = outer.slopeElevation ?? 1.65;
  const cityBaseH = outer.cityElevation ?? 0.26;

  // Snapshot boundary heights from playable perimeter so outer terrain blends continuously with zero abyss drop.
  const borderHeightAt = (nearTx: number, nearTz: number): number => arrays.heights[nearTz * MAP_SIZE + nearTx];

  for (let tz = 0; tz < MAP_SIZE; tz++) {
    const row = tz * MAP_SIZE;
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const idx = row + tx;
      if (arrays.playableMask[idx] === 1) continue;

      const nearTx = clamp(tx, playBounds.minTx, playBounds.maxTx);
      const nearTz = clamp(tz, playBounds.minTz, playBounds.maxTz);
      const distOut = Math.hypot(tx - nearTx, tz - nearTz);
      const edge = dominantOuterEdge(tx, tz, playBounds);
      const style: CampaignOuterEdgeStyle = outer[edge] ?? outer.defaultStyle;
      const edgeH = borderHeightAt(nearTx, nearTz);
      const blendT = clamp(distOut / 10, 0, 1);

      arrays.walkGrid[idx] = 0;
      arrays.buildGrid[idx] = 0;
      arrays.noBuildMask[idx] = 1;

      if (style === 'water') {
        const targetH = waterH;
        const h = lerp(edgeH, targetH, clamp(distOut / 4, 0, 1));
        arrays.heights[idx] = h;
        arrays.biomes[idx] = distOut <= 1.5 && edgeH > 0.05 ? BIOME.FORD : BIOME.WATER;
        arrays.moisture[idx] = 1.0;
      } else if (style === 'slopes') {
        const ridge = (fbm2D(tx * 0.045, tz * 0.045, seed + 311, 3) - 0.5) * 1.1;
        const targetH = clamp(slopeBaseH + ridge + Math.min(1.4, distOut * 0.03), -0.4, 3.6);
        arrays.heights[idx] = lerp(edgeH, targetH, blendT);
        arrays.biomes[idx] = distOut > 6 && ridge > 0.34 ? BIOME.CLIFF : BIOME.DIRT;
        arrays.moisture[idx] = 0.24;
      } else {
        // receding_city or offstage_road backdrop: continuous urban blocks & avenues to the horizon.
        const onStreet = tx % 9 === 0 || tx % 9 === 1 || tz % 9 === 0 || tz % 9 === 1;
        const blockTone = (hash2D(Math.floor(tx / 9), Math.floor(tz / 9), seed + 547) - 0.5) * 0.32;
        const targetH = onStreet ? cityBaseH : cityBaseH + 0.14 + blockTone;
        arrays.heights[idx] = lerp(edgeH, targetH, blendT);
        arrays.biomes[idx] = onStreet ? BIOME.ASPHALT : BIOME.CONCRETE;
        arrays.moisture[idx] = onStreet ? 0.14 : 0.12;

        // Deterministic receding skyline silhouette props well clear of the playable border.
        if (
          !onStreet &&
          distOut >= 6 &&
          tx >= 4 &&
          tx <= MAP_SIZE - 5 &&
          tz >= 4 &&
          tz <= MAP_SIZE - 5 &&
          tx % 9 === 5 &&
          tz % 9 === 5
        ) {
          const pick = hash2D(tx, tz, seed + 883);
          if (pick < 0.62) {
            const typeIdx = Math.floor(hash2D(tx + 17, tz + 31, seed + 919) * HORIZON_PROP_TYPES.length);
            const propType = HORIZON_PROP_TYPES[typeIdx % HORIZON_PROP_TYPES.length];
            props.push({
              id: deriveStablePropId('campaign_horizon', idx, 0),
              stage: 'campaign_horizon',
              type: propType,
              tx,
              tz,
              x: (tx + 0.5) * TILE_SIZE,
              y: arrays.heights[idx],
              z: (tz + 0.5) * TILE_SIZE,
              yaw: Math.floor(hash2D(tx + 7, tz + 11, seed + 947) * 4) * (Math.PI * 0.5),
              scale: 0.95 + hash2D(tx + 3, tz + 5, seed + 991) * 0.45,
              colorStyle: Math.floor(hash2D(tx, tz, seed + 1013) * 10),
            });
          }
        }
      }
    }
  }

  // Paint explicit offstage road/shipping corridors extending seamlessly from the playable edge to the 192x192 rim.
  const destinations = outer.offstageDestinations ?? [];
  for (let i = 0; i < destinations.length; i++) {
    const dest = destinations[i];
    const anchor = cells[dest.anchorCoord];
    if (!anchor) continue;
    const ribbonW = Math.max(2, Math.round(dest.widthTiles ?? 3));
    const lo = -Math.floor((ribbonW - 1) / 2);
    const hi = lo + ribbonW - 1;
    const biome = dest.surface === 'water' ? BIOME.WATER : dest.surface === 'dirt' ? BIOME.DIRT : BIOME.ASPHALT;
    const moisture = dest.surface === 'water' ? 1.0 : dest.surface === 'dirt' ? 0.22 : 0.14;

    let startTx = anchor.center.tx;
    let startTz = anchor.center.tz;
    let endTx = startTx;
    let endTz = startTz;
    let yaw = 0;

    if (dest.edge === 'north') {
      startTz = playBounds.minTz - 1;
      endTz = 0;
      yaw = Math.PI;
    } else if (dest.edge === 'south') {
      startTz = playBounds.maxTz + 1;
      endTz = MAP_SIZE - 1;
      yaw = 0;
    } else if (dest.edge === 'west') {
      startTx = playBounds.minTx - 1;
      endTx = 0;
      yaw = -Math.PI * 0.5;
    } else {
      startTx = playBounds.maxTx + 1;
      endTx = MAP_SIZE - 1;
      yaw = Math.PI * 0.5;
    }

    const line = buildCardinalLine(startTx, startTz, endTx, endTz);
    const startH =
      arrays.heights[clamp(anchor.center.tz, 0, MAP_SIZE - 1) * MAP_SIZE + clamp(anchor.center.tx, 0, MAP_SIZE - 1)];
    const targetH = dest.surface === 'water' ? waterH : Math.max(cityBaseH, startH);

    for (let li = 0; li < line.length; li++) {
      const t = li / Math.max(1, line.length - 1);
      const { tx: cx, tz: cz } = line[li];
      for (let dz = lo; dz <= hi; dz++) {
        const tz = clamp(cz + dz, 0, MAP_SIZE - 1);
        for (let dx = lo; dx <= hi; dx++) {
          const tx = clamp(cx + dx, 0, MAP_SIZE - 1);
          const idx = tz * MAP_SIZE + tx;
          if (arrays.playableMask[idx] === 1) continue;
          arrays.biomes[idx] = biome;
          arrays.heights[idx] = lerp(startH, targetH, clamp(t * 2.5, 0, 1));
          arrays.moisture[idx] = moisture;
          arrays.walkGrid[idx] = 0;
          arrays.buildGrid[idx] = 0;
          arrays.noBuildMask[idx] = 1;
        }
      }
    }

    const portalTx = clamp(endTx, 1, MAP_SIZE - 2);
    const portalTz = clamp(endTz, 1, MAP_SIZE - 2);
    edgePortals.push({
      id: dest.id,
      tx: portalTx,
      tz: portalTz,
      x: (portalTx + 0.5) * TILE_SIZE,
      z: (portalTz + 0.5) * TILE_SIZE,
      yaw,
      label: dest.name,
    });
    const portalPlace = addPlace(graph, 'portal', portalTx, portalTz, dest.name);
    addLink(
      graph,
      dest.surface === 'dirt' ? 'track' : 'arterial',
      anchor.placeId,
      portalPlace.id,
      [
        [anchor.center.tx, anchor.center.tz],
        [portalTx, portalTz],
      ],
      [],
      'intact'
    );
  }
}

function seedCampaignCrystalDeposit(
  tx: number,
  tz: number,
  amount: number,
  variant: number,
  targetTiles: number,
  playBounds: CampaignPlayBounds,
  arrays: LoaderTileArrays,
  crystals: CrystalTile[],
  usedTiles: Set<number>,
  rng: SeededRNG
): void {
  const candidates: Array<{ tx: number; tz: number; idx: number; d2: number; paved: number }> = [];
  const rad = 3;
  for (let dz = -rad; dz <= rad; dz++) {
    const nz = tz + dz;
    if (nz < playBounds.minTz || nz > playBounds.maxTz) continue;
    for (let dx = -rad; dx <= rad; dx++) {
      const nx = tx + dx;
      if (nx < playBounds.minTx || nx > playBounds.maxTx) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 > rad * rad) continue;
      const idx = nz * MAP_SIZE + nx;
      if (usedTiles.has(idx) || arrays.walkGrid[idx] !== 1) continue;
      const b = arrays.biomes[idx];
      if (b === BIOME.CLIFF || b === BIOME.WATER || b === BIOME.SEEP || b === BIOME.RAMP || b === BIOME.FORD) continue;
      const paved = b === BIOME.CONCRETE || b === BIOME.ASPHALT ? 1 : 0;
      candidates.push({ tx: nx, tz: nz, idx, d2, paved });
    }
  }
  candidates.sort((a, b) => a.paved - b.paved || a.d2 - b.d2 || a.idx - b.idx);
  const chosen = candidates.slice(0, Math.max(1, targetTiles));
  for (let i = 0; i < chosen.length; i++) {
    const c = chosen[i];
    usedTiles.add(c.idx);
    // Vitrix crystal veins break through pavement into cracked earth so Simulation
    // and CrystalSim never prune authored starter deposits on urban districts.
    if (arrays.biomes[c.idx] === BIOME.CONCRETE || arrays.biomes[c.idx] === BIOME.ASPHALT) {
      arrays.biomes[c.idx] = BIOME.DIRT;
    }
    arrays.buildGrid[c.idx] = 0;
    arrays.noBuildMask[c.idx] = 1;
    const jitter = 0.9 + rng.next() * 0.2;
    const perTile = Math.max(40, Math.round((amount / Math.max(1, chosen.length)) * jitter));
    crystals.push({
      tx: c.tx,
      tz: c.tz,
      amount: perTile,
      maxAmount: perTile,
      variant,
    });
  }
}

/**
 * Deterministically build a 192x192 campaign GameMap from an authored 5x5 campaign spec.
 */
export function loadCampaignMap(spec: CampaignMapSpec, options: CampaignMapLoadOptions = {}): CampaignGameMap {
  const seed = normalizeSeed(options.seed ?? spec.seed, spec.seed);
  const rng = new SeededRNG(seed);
  const N = MAP_SIZE * MAP_SIZE;

  const playBounds = computePlayBounds(spec.footprint, spec.origin);
  const cellRects = partitionSurveyGrid(playBounds, spec);

  const arrays: LoaderTileArrays = {
    heights: new Float32Array(N),
    biomes: new Uint8Array(N),
    moisture: new Float32Array(N),
    walkGrid: new Uint8Array(N),
    buildGrid: new Uint8Array(N),
    playableMask: new Uint8Array(N),
    noBuildMask: new Uint8Array(N),
    infantryOnlyMask: new Uint8Array(N),
  };

  const graph = createWorldGraph();
  const resolvedCellsRec: Record<string, ResolvedCampaignCell> = {};
  const namedLocations: ResolvedCampaignCell[] = [];

  // 1. Stamp all 25 survey cells (A1..E5) and register each exact landmark in worldGraph.places.
  for (let r = 0; r < SURVEY_GRID_ROWS.length; r++) {
    const row = SURVEY_GRID_ROWS[r];
    for (let c = 0; c < SURVEY_GRID_COLS.length; c++) {
      const col = SURVEY_GRID_COLS[c];
      const coord = `${col}${row}` as SurveyGridCoord;
      const cellSpec = spec.cells[coord];
      if (!cellSpec) {
        throw new Error(`Campaign map "${spec.id}" is missing survey cell definition for ${coord}.`);
      }
      const rect = cellRects[coord];
      const center = resolveCellPoint(rect);
      const worldCenter = {
        x: (center.tx + 0.5) * TILE_SIZE,
        z: (center.tz + 0.5) * TILE_SIZE,
      };
      const tileProps = surfaceToTileProps(cellSpec.surface, cellSpec.buildable);
      const infOnly = Boolean(cellSpec.infantryOnly);

      for (let tz = rect.minTz; tz <= rect.maxTz; tz++) {
        const rowOff = tz * MAP_SIZE;
        for (let tx = rect.minTx; tx <= rect.maxTx; tx++) {
          const idx = rowOff + tx;
          arrays.playableMask[idx] = 1;
          arrays.biomes[idx] = tileProps.biome;
          arrays.heights[idx] = cellSpec.elevation;
          arrays.moisture[idx] = tileProps.moisture;
          arrays.walkGrid[idx] = tileProps.walk;
          arrays.buildGrid[idx] = tileProps.build;
          arrays.noBuildMask[idx] = tileProps.build === 1 ? 0 : 1;
          arrays.infantryOnlyMask[idx] = infOnly ? 1 : 0;
        }
      }

      // Stamp pre-carve cell interior blockers (shopfronts, walls, submerged reefs, trenches).
      stampCellBlockers(rect, cellSpec, false, arrays);

      const placeKind = cellSpec.landmarkKind ?? (cellSpec.buildable ? 'district' : 'scene');
      const place = addPlace(graph, placeKind, center.tx, center.tz, cellSpec.name);

      const resolved: ResolvedCampaignCell = {
        coord,
        col,
        row,
        colIndex: c,
        rowIndex: r,
        name: cellSpec.name,
        surface: cellSpec.surface,
        elevation: cellSpec.elevation,
        buildable: cellSpec.buildable,
        ...(cellSpec.noBuildReason !== undefined ? { noBuildReason: cellSpec.noBuildReason } : {}),
        infantryOnly: infOnly,
        rect,
        center,
        worldCenter,
        placeId: place.id,
        tags: [...(cellSpec.tags ?? [])],
      };
      resolvedCellsRec[coord] = resolved;
      namedLocations.push(resolved);
    }
  }

  const cells = resolvedCellsRec as Readonly<Record<SurveyGridCoord, ResolvedCampaignCell>>;

  // 2. Stamp closed boundaries between non-connected survey cells.
  for (let i = 0; i < spec.closedBoundaries.length; i++) {
    const b = spec.closedBoundaries[i];
    const fromCell = cells[b.from];
    const toCell = cells[b.to];
    if (!fromCell || !toCell) continue;
    stampClosedBoundary(fromCell, toCell, b.kind, b.thicknessTiles ?? 2, b.elevation, playBounds, arrays);
  }

  // 3. Carve authored roads and register worldGraph road links.
  const resolvedRoads: ResolvedCampaignRoad[] = [];
  for (let ri = 0; ri < spec.roads.length; ri++) {
    const road = spec.roads[ri];
    const waypoints: TilePoint[] = [];
    const linkIds: number[] = [];

    for (let ci = 0; ci < road.cells.length; ci++) {
      const cell = cells[road.cells[ci]];
      if (cell) waypoints.push(cell.center);
    }

    for (let si = 0; si < road.cells.length - 1; si++) {
      const fromCell = cells[road.cells[si]];
      const toCell = cells[road.cells[si + 1]];
      if (!fromCell || !toCell) continue;
      const line = buildCardinalLine(fromCell.center.tx, fromCell.center.tz, toCell.center.tx, toCell.center.tz);
      const isSteep = Math.abs(toCell.elevation - fromCell.elevation) > 0.6;
      const biome = isSteep ? BIOME.RAMP : road.cls === 'track' ? BIOME.DIRT : BIOME.ASPHALT;
      const moisture = road.cls === 'track' ? 0.22 : 0.14;
      stampBrushCorridor(
        line,
        {
          widthTiles: road.widthTiles,
          biome,
          hStart: fromCell.elevation,
          hEnd: toCell.elevation,
          moisture,
          infantryOnly: false,
        },
        playBounds,
        arrays
      );
      const linkCrossings: Crossing[] = isSteep
        ? [
            {
              kind: 'ramp',
              a: [fromCell.center.tx, fromCell.center.tz],
              b: [toCell.center.tx, toCell.center.tz],
            },
          ]
        : [];
      const link = addLink(
        graph,
        road.cls,
        fromCell.placeId,
        toCell.placeId,
        [
          [fromCell.center.tx, fromCell.center.tz],
          [toCell.center.tx, toCell.center.tz],
        ],
        linkCrossings,
        'intact'
      );
      linkIds.push(link.id);
    }

    const vehicleLane = Boolean(road.vehicleLane);
    const defaultApronCells: SurveyGridCoord[] =
      vehicleLane && road.cells.length >= 2
        ? [road.cells[0], road.cells[road.cells.length - 1]]
        : vehicleLane && road.cells.length === 1
          ? [road.cells[0]]
          : [];
    resolvedRoads.push({
      id: road.id,
      name: road.name,
      cls: road.cls,
      cells: [...road.cells],
      waypoints,
      widthTiles: road.widthTiles,
      vehicleLane,
      convoyApronCells: [...(road.convoyApronCells ?? defaultApronCells)],
      minConvoyApronTiles: road.minConvoyApronTiles ?? 4,
      linkIds,
    });
  }

  // 4. Carve authored crossings (ramps, spans, bridges, fords, paths, alleys, portals).
  const resolvedCrossings: ResolvedCampaignCrossing[] = [];
  const bridges: MapBridge[] = [];

  for (let i = 0; i < spec.crossings.length; i++) {
    const cr = spec.crossings[i];
    const fromCell = cells[cr.from];
    const toCell = cells[cr.to];
    if (!fromCell || !toCell) continue;

    const shift = clamp(cr.offsetRatio ?? 0, -0.35, 0.35);
    const horizontal = fromCell.rowIndex === toCell.rowIndex;
    const offset = horizontal ? { dv: shift } : { du: shift };
    const a = resolveCellPoint(fromCell.rect, offset);
    const b = resolveCellPoint(toCell.rect, offset);
    const centerline = buildCardinalLine(a.tx, a.tz, b.tx, b.tz);
    const state = cr.state ?? 'intact';
    const allowedClasses = cr.allowedClasses ? [...cr.allowedClasses] : [...CAMPAIGN_MOVEMENT_CLASSES];
    const infantryOnly = !allowedClasses.includes('wheeled') && !allowedClasses.includes('tracked');
    const publicWalkway = cr.publicWalkway ?? allowedClasses.includes('infantry');

    let bridgeId: string | undefined;
    if (state === 'intact') {
      const { biome, moisture } = crossingSurfaceToBiome(cr);
      const isDeck = cr.kind === 'bridge' || cr.kind === 'span';
      const hStart = isDeck
        ? Math.max(fromCell.elevation, toCell.elevation, 0.24)
        : cr.kind === 'ford'
          ? -0.22
          : fromCell.elevation;
      const hEnd = isDeck ? hStart : cr.kind === 'ford' ? -0.22 : toCell.elevation;

      stampBrushCorridor(
        centerline,
        {
          widthTiles: cr.widthTiles,
          biome,
          hStart,
          hEnd,
          moisture,
          infantryOnly,
        },
        playBounds,
        arrays
      );

      if (isDeck) {
        bridgeId = `campaign_bridge_${cr.id}`;
        const mid = centerline[Math.floor(centerline.length / 2)] ?? a;
        bridges.push({
          id: bridgeId,
          kind: 'bridge',
          tx: mid.tx,
          tz: mid.tz,
          x: (mid.tx + 0.5) * TILE_SIZE,
          z: (mid.tz + 0.5) * TILE_SIZE,
          ax: a.tx,
          az: a.tz,
          bx: b.tx,
          bz: b.tz,
          yaw: Math.atan2(b.tz - a.tz, b.tx - a.tx),
          length: Math.max(1, centerline.length),
          axis: Math.abs(b.tx - a.tx) >= Math.abs(b.tz - a.tz) ? 'x' : 'z',
          kioskTx: a.tx,
          kioskTz: a.tz,
          kioskX: (a.tx + 0.5) * TILE_SIZE,
          kioskZ: (a.tz + 0.5) * TILE_SIZE,
          tiles: centerline.map((pt) => ({ tx: pt.tx, tz: pt.tz })),
        });
      }
    }

    const wgKind = crossingToWorldGraphKind(cr.kind);
    const linkCrossings: Crossing[] = wgKind
      ? [
          {
            kind: wgKind,
            a: [a.tx, a.tz],
            b: [b.tx, b.tz],
            ...(bridgeId ? { bridgeId } : {}),
          },
        ]
      : [];
    const link = addLink(
      graph,
      cr.kind === 'alley' || cr.kind === 'path' ? 'track' : 'arterial',
      fromCell.placeId,
      toCell.placeId,
      [
        [a.tx, a.tz],
        [b.tx, b.tz],
      ],
      linkCrossings,
      state
    );

    resolvedCrossings.push({
      id: cr.id,
      name: cr.name,
      kind: cr.kind,
      from: cr.from,
      to: cr.to,
      widthTiles: cr.widthTiles,
      state,
      allowedClasses,
      publicWalkway,
      a,
      b,
      tiles: centerline,
      linkId: link.id,
      ...(bridgeId ? { bridgeId } : {}),
    });
  }

  // 5. Stamp post-carve blockers (e.g. intentional obstructions / negative test seals) & explicit no-build zones.
  for (const coord of SURVEY_GRID_COORDS) {
    stampCellBlockers(cells[coord].rect, spec.cells[coord], true, arrays);
  }
  for (const nb of spec.noBuildZones ?? []) {
    const cell = cells[nb.coord];
    if (!cell) continue;
    const rect = cell.rect;
    const w = rect.maxTx - rect.minTx + 1;
    const h = rect.maxTz - rect.minTz + 1;
    const x0 = nb.rect ? clamp(rect.minTx + Math.floor(nb.rect.minU * w), rect.minTx, rect.maxTx) : rect.minTx;
    const x1 = nb.rect ? clamp(rect.minTx + Math.ceil(nb.rect.maxU * w) - 1, x0, rect.maxTx) : rect.maxTx;
    const z0 = nb.rect ? clamp(rect.minTz + Math.floor(nb.rect.minV * h), rect.minTz, rect.maxTz) : rect.minTz;
    const z1 = nb.rect ? clamp(rect.minTz + Math.ceil(nb.rect.maxV * h) - 1, z0, rect.maxTz) : rect.maxTz;
    for (let tz = z0; tz <= z1; tz++) {
      const rowOff = tz * MAP_SIZE;
      for (let tx = x0; tx <= x1; tx++) {
        arrays.buildGrid[rowOff + tx] = 0;
        arrays.noBuildMask[rowOff + tx] = 1;
      }
    }
  }

  // 6. Paint continuous outer-world horizon terrain & offstage destination ribbons outside playBounds.
  const props: MapProp[] = [];
  const edgePortals: MapEdgePortal[] = [];
  paintOuterWorldHorizon(spec, playBounds, cells, arrays, seed, props, edgePortals, graph);

  // 7. Stamp starter income deposits (Vitrix veins, Scrap yards, Seeps).
  const initialCrystals: CrystalTile[] = [];
  const scrapFields: ScrapFieldSpec[] = [];
  const seepNodes: SeepNode[] = [];
  const resolvedDeposits: ResolvedCampaignDeposit[] = [];
  const usedResourceTiles = new Set<number>();

  for (let i = 0; i < spec.starterIncome.length; i++) {
    const dep = spec.starterIncome[i];
    const cell = cells[dep.coord];
    if (!cell) continue;
    const pt = resolveCellPoint(cell.rect, dep.offset);
    const isStarter = dep.isStarter ?? true;
    const place = addPlace(graph, 'resource', pt.tx, pt.tz, `${cell.name} ${dep.kind}`);

    if (dep.kind === 'vitrix') {
      seedCampaignCrystalDeposit(
        pt.tx,
        pt.tz,
        dep.amount,
        dep.variant ?? 1,
        dep.targetTiles ?? 10,
        playBounds,
        arrays,
        initialCrystals,
        usedResourceTiles,
        rng
      );
    } else if (dep.kind === 'scrap') {
      const idx = pt.tz * MAP_SIZE + pt.tx;
      scrapFields.push({
        id: scrapFields.length + 1,
        tx: pt.tx,
        tz: pt.tz,
        x: (pt.tx + 0.5) * TILE_SIZE,
        y: arrays.heights[idx],
        z: (pt.tz + 0.5) * TILE_SIZE,
        amount: dep.amount,
        maxAmount: dep.amount,
        isStarter,
      });
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = clamp(pt.tx + dx, playBounds.minTx, playBounds.maxTx);
          const nz = clamp(pt.tz + dz, playBounds.minTz, playBounds.maxTz);
          arrays.buildGrid[nz * MAP_SIZE + nx] = 0;
          arrays.noBuildMask[nz * MAP_SIZE + nx] = 1;
        }
      }
    } else {
      seepNodes.push({
        tx: pt.tx,
        tz: pt.tz,
        variant: dep.variant ?? 2,
        reserve: dep.amount,
        maxReserve: dep.amount,
      });
      seedCampaignCrystalDeposit(
        pt.tx,
        pt.tz,
        dep.amount,
        dep.variant ?? 2,
        dep.targetTiles ?? 8,
        playBounds,
        arrays,
        initialCrystals,
        usedResourceTiles,
        rng
      );
    }

    resolvedDeposits.push({
      id: dep.id,
      kind: dep.kind,
      coord: dep.coord,
      tx: pt.tx,
      tz: pt.tz,
      amount: dep.amount,
      isStarter,
      placeId: place.id,
    });
  }

  // 8. Resolve faction spawns, access targets, optional starter base, and cell props.
  const spawns: SpawnPoint[] = [];
  const resolvedSpawns: ResolvedCampaignFactionSpawn[] = [];
  for (let i = 0; i < spec.factionSpawns.length; i++) {
    const sp = spec.factionSpawns[i];
    const cell = cells[sp.coord];
    if (!cell) continue;
    const pt = resolveCellPoint(cell.rect, sp.offset);
    const h = arrays.heights[pt.tz * MAP_SIZE + pt.tx];
    spawns.push({ tx: pt.tx, tz: pt.tz, team: sp.team, height: h });
    resolvedSpawns.push({
      id: sp.id,
      team: sp.team,
      faction: sp.faction,
      role: sp.role,
      coord: sp.coord,
      tx: pt.tx,
      tz: pt.tz,
      facingYaw: sp.facingYaw ?? 0,
      movementClasses: [...sp.movementClasses],
    });
  }

  const resolvedTargets: ResolvedCampaignAccessTarget[] = [];
  for (let i = 0; i < spec.accessTargets.length; i++) {
    const t = spec.accessTargets[i];
    const cell = cells[t.coord];
    if (!cell) continue;
    const pt = resolveCellPoint(cell.rect, t.offset);
    resolvedTargets.push({
      id: t.id,
      name: t.name,
      kind: t.kind,
      coord: t.coord,
      tx: pt.tx,
      tz: pt.tz,
      mandatory: t.mandatory,
      requiredMovementClasses: [...t.requiredMovementClasses],
      ...(t.fromSpawnId !== undefined ? { fromSpawnId: t.fromSpawnId } : {}),
    });
  }

  let resolvedStarterBase: ResolvedCampaignStarterBase | undefined;
  if (spec.starterBase) {
    const anchorCell = cells[spec.starterBase.anchorCoord];
    if (anchorCell) {
      resolvedStarterBase = {
        spawnId: spec.starterBase.spawnId,
        anchorCoord: spec.starterBase.anchorCoord,
        anchorTx: anchorCell.center.tx,
        anchorTz: anchorCell.center.tz,
        basePreset: spec.starterBase.basePreset,
        promisedStructures: [...spec.starterBase.promisedStructures],
        requireSecondPower: spec.starterBase.requireSecondPower ?? true,
        requireReachableDeposit: spec.starterBase.requireReachableDeposit ?? true,
        harvesterMovementClass: spec.starterBase.harvesterMovementClass ?? 'wheeled',
        buildRadiusTiles: spec.starterBase.buildRadiusTiles ?? 22,
      };
    }
  }

  for (const coord of SURVEY_GRID_COORDS) {
    const cellProps = spec.cells[coord].props ?? [];
    const rect = cells[coord].rect;
    for (let pi = 0; pi < cellProps.length; pi++) {
      const p = cellProps[pi];
      const pt = resolveCellPoint(rect, { du: p.u - 0.5, dv: p.v - 0.5 });
      const idx = pt.tz * MAP_SIZE + pt.tx;
      if (usedResourceTiles.has(idx)) continue;
      props.push({
        id: deriveStablePropId('campaign_cell', idx, pi),
        stage: 'campaign_cell',
        type: p.type,
        tx: pt.tx,
        tz: pt.tz,
        x: (pt.tx + 0.5) * TILE_SIZE,
        y: arrays.heights[idx],
        z: (pt.tz + 0.5) * TILE_SIZE,
        yaw: p.yaw ?? 0,
        scale: p.scale ?? 1.0,
        ...(p.colorStyle !== undefined ? { colorStyle: p.colorStyle } : {}),
      });
    }
  }

  // 9. Build final GameMapLike + CampaignGameMap contract.
  const cornerHeights = buildCornerHeights(arrays.heights);
  const baseCornerHeights = new Float32Array(cornerHeights);
  const craterDepth = new Float32Array(N);
  const mapTheme = resolveMapTheme(spec.id, spec.theme);

  const baseMap = createMapObject({
    mapgenVersion: MAPGEN_VERSION,
    id: spec.id,
    seed,
    theme: spec.theme,
    mapTheme,
    isProcedural: false,
    expansion: true,
    terrainFeatures: {
      campaignAuthored: true,
      ...(spec.missionId ? { missionId: spec.missionId } : {}),
    },
    forceNight: Boolean(spec.forceNight ?? mapTheme.sky.lockNight),
    neonRain: Boolean(spec.neonRain ?? mapTheme.sky.weatherBias === 'neon_rain'),
    ionStormBias: mapTheme.sky.ionStormBias ?? null,
    size: MAP_SIZE,
    tileSize: TILE_SIZE,
    worldSize: WORLD_SIZE,
    heights: arrays.heights,
    cornerHeights,
    baseCornerHeights,
    craterDepth,
    biomes: arrays.biomes,
    moisture: arrays.moisture,
    walkGrid: arrays.walkGrid,
    buildGrid: arrays.buildGrid,
    tiles: arrays.biomes,
    seepNodes,
    seeps: seepNodes,
    salvageNodes: [],
    initialCrystals,
    scrapFields,
    props,
    urbanDistricts: [],
    relicSpawns: [],
    cacheSpawns: [],
    vaultSpawns: [],
    techLandmarks: [],
    maglevRoute: [],
    waystations: [],
    bridges,
    viaducts: [],
    tunnels: [],
    garrisons: [],
    sacredSites: [],
    collapsibleChokes: [],
    stealthParks: [],
    geoVents: [],
    cryoLeaks: [],
    streetTransformers: [],
    edgePortals,
    worldGraph: graph,
    spawns,
  });

  baseMap.fields = computeMapFields(baseMap);

  const campaignMap: CampaignGameMap = Object.assign(baseMap, {
    isCampaignMap: true as const,
    campaign: {
      specId: spec.id,
      ...(spec.missionId ? { missionId: spec.missionId } : {}),
      title: spec.title,
      districtTitle: spec.districtTitle,
      location: spec.location,
      playBounds,
      outerWorld: spec.outerWorld,
      playableMask: arrays.playableMask,
      noBuildMask: arrays.noBuildMask,
      infantryOnlyMask: arrays.infantryOnlyMask,
      cells,
      namedLocations,
      crossings: resolvedCrossings,
      roads: resolvedRoads,
      starterIncome: resolvedDeposits,
      factionSpawns: resolvedSpawns,
      accessTargets: resolvedTargets,
      ...(resolvedStarterBase ? { starterBase: resolvedStarterBase } : {}),
      minWalkwayWidthTiles: Math.max(2, spec.minWalkwayWidthTiles ?? 2),
      spec,
    },
  });

  if (options.strict) {
    assertValidCampaignMapLayout(campaignMap);
  }

  return campaignMap;
}
