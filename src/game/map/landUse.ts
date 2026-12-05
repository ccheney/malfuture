/**
 * Pure deterministic land-use zone assignment across walkable outskirts tiles (#47).
 * Strictly independent of src/engine, src/ui, and src/ai.
 * Uses zero transcendental maths and sorts all seeds/candidates by tile index.
 */

import type { MapFields, MapLandUseZones, ZoneId } from '../types.js';
import { BIOME, getSpawnZoneBounds, type MapDataFields } from './constants.js';

export type { MapLandUseZones, ZoneId };

export const ZONE_IDS: readonly ZoneId[] = [
  'energy_belt',
  'industrial_fringe',
  'scrap_wastes',
  'crystal_blight',
  'waterfront',
  'border',
  'market_fringe',
  'open_flats',
] as const;

export const ZONE_NONE = 255;

export const ZONE_INDEX_BY_ID: Readonly<Record<ZoneId, number>> = {
  energy_belt: 0,
  industrial_fringe: 1,
  scrap_wastes: 2,
  crystal_blight: 3,
  waterfront: 4,
  border: 5,
  market_fringe: 6,
  open_flats: 7,
};

const OPEN_FLATS_INDEX = ZONE_INDEX_BY_ID.open_flats;

const CARDINAL_4: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

interface ZoneSeed {
  idx: number;
  zoneIdx: number;
  maxSteps: number;
}

function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Build a mask of walkable outskirts tiles (walkable terrain outside spawn build zones and urban districts).
 */
export function buildWalkableOutskirtsMask(mapData: MapDataFields): Uint8Array {
  const size = mapData.size;
  const N = size * size;
  const { biomes, walkGrid, spawns = [], urbanDistricts = [] } = mapData;
  const mask = new Uint8Array(N);

  for (let idx = 0; idx < N; idx++) {
    if (walkGrid[idx] !== 1) continue;
    const b = biomes[idx];
    if (b === BIOME.WATER || b === BIOME.SEEP || b === BIOME.CLIFF) continue;
    mask[idx] = 1;
  }
  // Spawn build zones (the `isInsideSpawnBuildZone` squares), cleared once per spawn.
  for (let si = 0; si < spawns.length; si++) {
    const zb = getSpawnZoneBounds(spawns[si]);
    for (let tz = Math.max(0, zb.minZ); tz <= Math.min(size - 1, zb.maxZ); tz++) {
      const row = tz * size;
      for (let tx = Math.max(0, zb.minX); tx <= Math.min(size - 1, zb.maxX); tx++) mask[row + tx] = 0;
    }
  }

  for (let di = 0; di < urbanDistricts.length; di++) {
    const d = urbanDistricts[di];
    const r = Math.max(0, Math.round(d.radius));
    const r2 = r * r;
    const x0 = clampInt(Math.floor(d.cx - r), 0, size - 1);
    const x1 = clampInt(Math.ceil(d.cx + r), 0, size - 1);
    const z0 = clampInt(Math.floor(d.cz - r), 0, size - 1);
    const z1 = clampInt(Math.ceil(d.cz + r), 0, size - 1);
    for (let tz = z0; tz <= z1; tz++) {
      const dz = tz - d.cz;
      const row = tz * size;
      for (let tx = x0; tx <= x1; tx++) {
        const dx = tx - d.cx;
        if (dx * dx + dz * dz <= r2) {
          mask[row + tx] = 0;
        }
      }
    }
  }

  return mask;
}

/**
 * Lookup the assigned ZoneId at tile `(tx, tz)`, or `null` if out of bounds or non-outskirts.
 */
export function getZoneAt(zones: MapLandUseZones | undefined, tx: number, tz: number): ZoneId | null {
  if (!zones) return null;
  if (tx < 0 || tx >= zones.size || tz < 0 || tz >= zones.size) return null;
  const val = zones.grid[tz * zones.size + tx];
  if (val === ZONE_NONE || val >= zones.zoneByIndex.length) return null;
  return zones.zoneByIndex[val];
}

function estimateMedianOutskirtsHeight(heights: Float32Array, outskirtsMask: Uint8Array): number {
  // Quantized height histogram in [-2.0, 6.0] with 256 bins (step = 1/32)
  const bins = new Int32Array(256);
  let total = 0;
  for (let i = 0; i < outskirtsMask.length; i++) {
    if (!outskirtsMask[i]) continue;
    const bin = clampInt(Math.floor((heights[i] + 2.0) * 32), 0, 255);
    bins[bin]++;
    total++;
  }
  if (total === 0) return 0;
  const target = total >> 1;
  let accum = 0;
  for (let b = 0; b < 256; b++) {
    accum += bins[b];
    if (accum >= target) {
      return b / 32 - 2.0;
    }
  }
  return 0;
}

function pushAnchorSeeds(
  seeds: ZoneSeed[],
  tx: number,
  tz: number,
  zoneIdx: number,
  maxSteps: number,
  size: number,
  outskirtsMask: Uint8Array,
  searchRadius = 5
): void {
  const cx = clampInt(Math.round(tx), 0, size - 1);
  const cz = clampInt(Math.round(tz), 0, size - 1);
  const centerIdx = cz * size + cx;
  if (outskirtsMask[centerIdx]) {
    seeds.push({ idx: centerIdx, zoneIdx, maxSteps });
    return;
  }

  let bestR2 = Infinity;
  const bestIndices: number[] = [];
  const r2Max = searchRadius * searchRadius;
  for (let dz = -searchRadius; dz <= searchRadius; dz++) {
    const nz = cz + dz;
    if (nz < 0 || nz >= size) continue;
    for (let dx = -searchRadius; dx <= searchRadius; dx++) {
      const nx = cx + dx;
      if (nx < 0 || nx >= size) continue;
      const r2 = dx * dx + dz * dz;
      if (r2 > r2Max) continue;
      const idx = nz * size + nx;
      if (!outskirtsMask[idx]) continue;
      if (r2 < bestR2) {
        bestR2 = r2;
        bestIndices.length = 0;
        bestIndices.push(idx);
      } else if (r2 === bestR2) {
        bestIndices.push(idx);
      }
    }
  }
  bestIndices.sort((a, b) => a - b);
  for (let i = 0; i < bestIndices.length && i < 4; i++) {
    seeds.push({ idx: bestIndices[i], zoneIdx, maxSteps: Math.max(1, maxSteps - 1) });
  }
}

/**
 * Deterministically assign every walkable outskirts tile to one of the 8 land-use ZoneIds
 * via multi-source BFS flood outward from sorted zone seeds.
 */
export function assignLandUseZones(mapData: MapDataFields, fields: MapFields): MapLandUseZones {
  const size = mapData.size;
  const N = size * size;
  const grid = new Uint8Array(N);
  grid.fill(ZONE_NONE);

  const outskirtsMask = buildWalkableOutskirtsMask(mapData);
  const seeds: ZoneSeed[] = [];
  const zoneMix = fields.zoneMix ?? mapData.mapTheme?.zoneMix;
  const scaledSteps = (zoneId: ZoneId, baseSteps: number): number => {
    const mult = zoneMix?.[zoneId];
    if (typeof mult !== 'number' || mult < 0) return baseSteps;
    if (mult === 0) return 0;
    return clampInt(Math.round(baseSteps * mult), 3, 28);
  };

  // 1. energy_belt: geothermal vents + high open ground
  const energyIdx = ZONE_INDEX_BY_ID.energy_belt;
  const energySteps = scaledSteps('energy_belt', 16);
  const geoVents = mapData.geoVents || [];
  if (energySteps > 0) {
    for (let i = 0; i < geoVents.length; i++) {
      pushAnchorSeeds(seeds, geoVents[i].tx, geoVents[i].tz, energyIdx, energySteps, size, outskirtsMask, 5);
    }
    const medianH = estimateMedianOutskirtsHeight(mapData.heights, outskirtsMask);
    const highGroundMinH = Math.max(0.65, medianH + 0.42);
    const highSteps = scaledSteps('energy_belt', 5);
    for (let i = 0; i < N; i++) {
      if (!outskirtsMask[i]) continue;
      if (mapData.heights[i] >= highGroundMinH && fields.slope[i] <= 0.35 && fields.distToDistrict[i] >= 3) {
        seeds.push({ idx: i, zoneIdx: energyIdx, maxSteps: highSteps });
      }
    }
  }

  // 2. industrial_fringe & 7. market_fringe: district edge rims
  const indIdx = ZONE_INDEX_BY_ID.industrial_fringe;
  const marketIdx = ZONE_INDEX_BY_ID.market_fringe;
  const indSteps = scaledSteps('industrial_fringe', 14);
  const marketSteps = scaledSteps('market_fringe', 14);
  const districts = mapData.urbanDistricts || [];
  for (let di = 0; di < districts.length; di++) {
    const d = districts[di];
    const isInd = d.kind === 'industrial_hub';
    const zoneIdx = isInd ? indIdx : marketIdx;
    const zoneSteps = isInd ? indSteps : marketSteps;
    if (zoneSteps <= 0) continue;
    const innerR = Math.max(1, Math.round(d.radius));
    const outerR = innerR + 3;
    const innerR2 = innerR * innerR;
    const outerR2 = outerR * outerR;
    const x0 = clampInt(Math.floor(d.cx - outerR), 0, size - 1);
    const x1 = clampInt(Math.ceil(d.cx + outerR), 0, size - 1);
    const z0 = clampInt(Math.floor(d.cz - outerR), 0, size - 1);
    const z1 = clampInt(Math.ceil(d.cz + outerR), 0, size - 1);
    for (let tz = z0; tz <= z1; tz++) {
      const dz = tz - d.cz;
      const row = tz * size;
      for (let tx = x0; tx <= x1; tx++) {
        const dx = tx - d.cx;
        const d2 = dx * dx + dz * dz;
        if (d2 > innerR2 && d2 <= outerR2) {
          const idx = row + tx;
          if (outskirtsMask[idx]) {
            seeds.push({ idx, zoneIdx, maxSteps: zoneSteps });
          }
        }
      }
    }
  }

  // 3. scrap_wastes: salvage nodes and scrap fields
  const scrapIdx = ZONE_INDEX_BY_ID.scrap_wastes;
  const salvageSteps = scaledSteps('scrap_wastes', 16);
  const scrapFieldSteps = scaledSteps('scrap_wastes', 12);
  if (salvageSteps > 0) {
    const salvageNodes = mapData.salvageNodes || [];
    for (let i = 0; i < salvageNodes.length; i++) {
      pushAnchorSeeds(seeds, salvageNodes[i].tx, salvageNodes[i].tz, scrapIdx, salvageSteps, size, outskirtsMask, 5);
    }
  }
  if (scrapFieldSteps > 0) {
    const scrapFields = mapData.scrapFields || [];
    for (let i = 0; i < scrapFields.length; i++) {
      pushAnchorSeeds(seeds, scrapFields[i].tx, scrapFields[i].tz, scrapIdx, scrapFieldSteps, size, outskirtsMask, 4);
    }
  }

  // 4. crystal_blight: crystal fields and seep nodes
  const crystalIdx = ZONE_INDEX_BY_ID.crystal_blight;
  const crystalSteps = scaledSteps('crystal_blight', 10);
  const seepSteps = scaledSteps('crystal_blight', 14);
  if (crystalSteps > 0) {
    const crystals = mapData.initialCrystals || [];
    for (let i = 0; i < crystals.length; i++) {
      pushAnchorSeeds(seeds, crystals[i].tx, crystals[i].tz, crystalIdx, crystalSteps, size, outskirtsMask, 4);
    }
  }
  if (seepSteps > 0) {
    const seepNodes = mapData.seepNodes || [];
    for (let i = 0; i < seepNodes.length; i++) {
      pushAnchorSeeds(seeds, seepNodes[i].tx, seepNodes[i].tz, crystalIdx, seepSteps, size, outskirtsMask, 5);
    }
  }

  // 5. waterfront: shores near water/seep/ford
  const waterfrontIdx = ZONE_INDEX_BY_ID.waterfront;
  const waterfrontSteps = scaledSteps('waterfront', 8);
  if (waterfrontSteps > 0) {
    for (let i = 0; i < N; i++) {
      if (!outskirtsMask[i]) continue;
      const dw = fields.distToWater[i];
      if (dw >= 1 && dw <= 3) {
        seeds.push({ idx: i, zoneIdx: waterfrontIdx, maxSteps: waterfrontSteps });
      }
    }
  }

  // 6. border: map-edge portals, tunnels, and border chokepoints
  const borderIdx = ZONE_INDEX_BY_ID.border;
  const portalBorderSteps = scaledSteps('border', 15);
  const edgeBorderSteps = scaledSteps('border', 10);
  if (portalBorderSteps > 0) {
    const edgePortals = mapData.edgePortals || [];
    for (let i = 0; i < edgePortals.length; i++) {
      pushAnchorSeeds(
        seeds,
        edgePortals[i].tx,
        edgePortals[i].tz,
        borderIdx,
        portalBorderSteps,
        size,
        outskirtsMask,
        5
      );
    }
  }
  if (edgeBorderSteps > 0) {
    const tunnels = mapData.tunnels || [];
    for (let i = 0; i < tunnels.length; i++) {
      pushAnchorSeeds(seeds, tunnels[i].ax, tunnels[i].az, borderIdx, edgeBorderSteps, size, outskirtsMask, 4);
      pushAnchorSeeds(seeds, tunnels[i].bx, tunnels[i].bz, borderIdx, edgeBorderSteps, size, outskirtsMask, 4);
    }
    const chokes = mapData.collapsibleChokes || [];
    for (let i = 0; i < chokes.length; i++) {
      pushAnchorSeeds(seeds, chokes[i].tx, chokes[i].tz, borderIdx, edgeBorderSteps, size, outskirtsMask, 4);
    }
    // Also seed perimeter approaches near roads if no portals covered that edge
    for (let tz = 0; tz < size; tz++) {
      const onBorderRim = tz <= 6 || tz >= size - 7;
      const row = tz * size;
      for (let tx = 0; tx < size; tx++) {
        if (!onBorderRim && tx > 6 && tx < size - 7) continue;
        const idx = row + tx;
        if (outskirtsMask[idx] && fields.distToRoad[idx] <= 4) {
          seeds.push({ idx, zoneIdx: borderIdx, maxSteps: edgeBorderSteps });
        }
      }
    }
  }

  // Sort seeds deterministically by tile index, then zone priority, then larger radius
  seeds.sort((a, b) => a.idx - b.idx || a.zoneIdx - b.zoneIdx || b.maxSteps - a.maxSteps);

  // Deduplicate exact same seed tile (keep highest-priority sorted entry) and seed multi-source BFS wave 0
  let frontier: ZoneSeed[] = [];
  for (let i = 0; i < seeds.length; i++) {
    const s = seeds[i];
    if (!outskirtsMask[s.idx]) continue;
    if (grid[s.idx] !== ZONE_NONE) continue;
    grid[s.idx] = s.zoneIdx;
    if (s.maxSteps > 0) {
      frontier.push(s);
    }
  }

  // Level-by-level multi-source flood across walkable outskirts tiles
  while (frontier.length > 0) {
    const nextFrontier: ZoneSeed[] = [];
    for (let i = 0; i < frontier.length; i++) {
      const cur = frontier[i];
      const nextSteps = cur.maxSteps - 1;
      const cx = cur.idx % size;
      const cz = (cur.idx - cx) / size;
      for (let d = 0; d < 4; d++) {
        const nx = cx + CARDINAL_4[d][0];
        const nz = cz + CARDINAL_4[d][1];
        if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
        const nIdx = nz * size + nx;
        if (!outskirtsMask[nIdx] || grid[nIdx] !== ZONE_NONE) continue;
        grid[nIdx] = cur.zoneIdx;
        if (nextSteps > 0) {
          nextFrontier.push({ idx: nIdx, zoneIdx: cur.zoneIdx, maxSteps: nextSteps });
        }
      }
    }
    frontier = nextFrontier;
  }

  // Assign remaining walkable outskirts tiles to open_flats
  for (let i = 0; i < N; i++) {
    if (outskirtsMask[i] && grid[i] === ZONE_NONE) {
      grid[i] = OPEN_FLATS_INDEX;
    }
  }

  return {
    size,
    grid,
    zoneByIndex: ZONE_IDS,
  };
}
