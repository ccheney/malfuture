/**
 * SDF asphalt avenues, boulevards, bridges, urban district zoning, and road artifact cleanup.
 */

import { MAP_SIZE, clamp, type SeededRNG } from '../../engine/math.js';
import {
  BIOME,
  LEGACY_GEN_SIZE,
  DEFAULT_ROAD_GRID_LINES,
  distToSegment,
  isInsideSpawnBuildZone,
  type TilePoint,
  type SpawnPoint,
  type SeepNode,
  type SalvageNode,
  type UrbanDistrict,
  type MapBridge,
  type ExpansionHints,
  type GameMapLike,
} from './constants.js';
import { spanStructureKind, stampCutAndFillRoadPolyline } from './crossings.js';
import { ROAD_LINK_CLASSES } from './worldGraph.js';

export type HeightOrSampler = number | ((tProj: number, idx: number) => number) | null;

export function paintAsphaltPolyline(
  points: ReadonlyArray<readonly number[]>,
  halfWidth: number,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  targetHeight: HeightOrSampler = null,
  gridSize = MAP_SIZE,
  skipObstacles = false,
  recordTo?: Array<Array<[number, number]>>
): void {
  if (recordTo && points.length >= 2) {
    recordTo.push(points.map(([x, z]) => [x, z]));
  }
  if (typeof targetHeight === 'number') {
    stampCutAndFillRoadPolyline({
      pts: points,
      halfWidth,
      skirtWidth: 1.8,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      minFloor: targetHeight >= 0.25 ? targetHeight : Math.max(0.08, targetHeight * 0.65),
      skipObstacles,
      skipMarsh: skipObstacles,
      skipSpawnZones: false,
      gridSize,
    });
    return;
  }
  for (let p = 0; p < points.length - 1; p++) {
    const [ax, az] = points[p];
    const [bx, bz] = points[p + 1];
    const lenSq = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
    const minX = Math.max(0, Math.floor(Math.min(ax, bx) - halfWidth - 1));
    const maxX = Math.min(gridSize - 1, Math.ceil(Math.max(ax, bx) + halfWidth + 1));
    const minZ = Math.max(0, Math.floor(Math.min(az, bz) - halfWidth - 1));
    const maxZ = Math.min(gridSize - 1, Math.ceil(Math.max(az, bz) + halfWidth + 1));
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const d = distToSegment(tx, tz, ax, az, bx, bz);
        if (d <= halfWidth) {
          const idx = tz * gridSize + tx;
          if (skipObstacles) {
            const cur = biomes[idx];
            if (
              cur === BIOME.WATER ||
              cur === BIOME.SEEP ||
              cur === BIOME.CLIFF ||
              cur === BIOME.FORD ||
              cur === BIOME.RAMP ||
              cur === BIOME.CONCRETE ||
              cur === BIOME.MARSH
            ) {
              continue;
            }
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
          biomes[idx] = BIOME.ASPHALT;
          if (targetHeight !== null) {
            if (typeof targetHeight === 'function') {
              const tProj = clamp(((tx - ax) * (bx - ax) + (tz - az) * (bz - az)) / lenSq, 0, 1);
              heights[idx] = targetHeight(tProj, idx);
            } else {
              heights[idx] = targetHeight;
            }
          }
          walkGrid[idx] = 1;
          buildGrid[idx] = 1;
        }
      }
    }
  }
}

export function paintCityRoadGrid(
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  spawns: readonly SpawnPoint[],
  seepNodes: readonly SeepNode[],
  salvageNodes: readonly SalvageNode[],
  starterClusters: readonly TilePoint[] | null = null,
  gridLines: readonly number[] = DEFAULT_ROAD_GRID_LINES,
  preserveElevation = false
): void {
  const scale = MAP_SIZE / LEGACY_GEN_SIZE;
  const clusterOff = Math.round(12 * scale);
  const clusters: readonly TilePoint[] = starterClusters || [
    { tx: spawns[0].tx + clusterOff, tz: spawns[0].tz - clusterOff },
    { tx: spawns[1].tx - clusterOff, tz: spawns[1].tz + clusterOff },
  ];

  const paintRoadTile = (tx: number, tz: number): void => {
    if (tx < 3 || tx >= MAP_SIZE - 3 || tz < 3 || tz >= MAP_SIZE - 3) return;
    const idx = tz * MAP_SIZE + tx;
    if (biomes[idx] !== BIOME.DIRT || walkGrid[idx] !== 1) return;

    for (let i = 0; i < spawns.length; i++) {
      if (Math.hypot(tx - spawns[i].tx, tz - spawns[i].tz) <= 12.0) return;
    }
    for (let i = 0; i < clusters.length; i++) {
      if (Math.hypot(tx - clusters[i].tx, tz - clusters[i].tz) <= 10.0 * scale) return;
    }
    for (let i = 0; i < seepNodes.length; i++) {
      if (Math.hypot(tx - seepNodes[i].tx, tz - seepNodes[i].tz) <= 7.0 * scale) return;
    }
    for (let i = 0; i < salvageNodes.length; i++) {
      if (Math.hypot(tx - salvageNodes[i].tx, tz - salvageNodes[i].tz) <= 3.5) return;
    }

    biomes[idx] = BIOME.ASPHALT;
    if (!preserveElevation) {
      heights[idx] = Math.max(0.08, heights[idx]);
    }
    walkGrid[idx] = 1;
    buildGrid[idx] = 1;
  };

  for (let g = 0; g < gridLines.length; g++) {
    const line = gridLines[g];
    // North-South 2-tile-wide boulevard
    for (let tz = 3; tz < MAP_SIZE - 3; tz++) {
      paintRoadTile(line, tz);
      paintRoadTile(line + 1, tz);
    }
    // East-West 2-tile-wide boulevard
    for (let tx = 3; tx < MAP_SIZE - 3; tx++) {
      paintRoadTile(tx, line);
      paintRoadTile(tx, line + 1);
    }
  }
}

export function paintRingRoad(
  cx: number,
  cz: number,
  radius: number,
  halfWidth: number,
  segments: number,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  targetHeight: number | null = 0.14,
  gridSize = MAP_SIZE,
  skipObstacles = false,
  recordTo?: Array<Array<[number, number]>>
): void {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push([
      clamp(Math.round(cx + Math.cos(a) * radius), 5, gridSize - 6),
      clamp(Math.round(cz + Math.sin(a) * radius), 5, gridSize - 6),
    ]);
  }
  paintAsphaltPolyline(
    pts,
    halfWidth,
    biomes,
    heights,
    walkGrid,
    buildGrid,
    targetHeight,
    gridSize,
    skipObstacles,
    recordTo
  );
}

export function paintSpawnSpokesAndRing(
  spawns: readonly SpawnPoint[],
  halfWidth: number,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  targetHeight: number | null = 0.14,
  centerRadius = 2.4,
  gridSize = MAP_SIZE,
  skipObstacles = false,
  recordTo?: Array<Array<[number, number]>>
): void {
  const cx = gridSize * 0.5;
  const cz = gridSize * 0.5;
  if (centerRadius > 0) {
    const cMinX = Math.max(0, Math.floor(cx - centerRadius));
    const cMaxX = Math.min(gridSize - 1, Math.ceil(cx + centerRadius));
    const cMinZ = Math.max(0, Math.floor(cz - centerRadius));
    const cMaxZ = Math.min(gridSize - 1, Math.ceil(cz + centerRadius));
    for (let tz = cMinZ; tz <= cMaxZ; tz++) {
      for (let tx = cMinX; tx <= cMaxX; tx++) {
        if ((tx - cx) ** 2 + (tz - cz) ** 2 > centerRadius * centerRadius) continue;
        const idx = tz * gridSize + tx;
        if (
          skipObstacles &&
          (biomes[idx] === BIOME.WATER ||
            biomes[idx] === BIOME.SEEP ||
            biomes[idx] === BIOME.CLIFF ||
            biomes[idx] === BIOME.FORD)
        ) {
          continue;
        }
        biomes[idx] = BIOME.ASPHALT;
        if (targetHeight !== null) heights[idx] = targetHeight;
        walkGrid[idx] = 1;
        buildGrid[idx] = 1;
      }
    }
  }
  // Radial spokes from every spawn to center
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    paintAsphaltPolyline(
      [
        [s.tx, s.tz],
        [cx, cz],
      ],
      halfWidth,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      targetHeight,
      gridSize,
      skipObstacles,
      recordTo
    );
  }
  // Cyclic perimeter ring connecting spawns in angular order
  if (spawns.length >= 3) {
    const ordered = [...spawns].sort((a, b) => Math.atan2(a.tz - cz, a.tx - cx) - Math.atan2(b.tz - cz, b.tx - cx));
    for (let i = 0; i < ordered.length; i++) {
      const a = ordered[i];
      const b = ordered[(i + 1) % ordered.length];
      paintAsphaltPolyline(
        [
          [a.tx, a.tz],
          [b.tx, b.tz],
        ],
        Math.max(1.0, halfWidth - 0.1),
        biomes,
        heights,
        walkGrid,
        buildGrid,
        targetHeight,
        gridSize,
        skipObstacles,
        recordTo
      );
    }
  }
}

export function cleanAsphaltArtifacts(
  biomes: Uint8Array,
  walkGrid: Uint8Array | null,
  gridSize = MAP_SIZE,
  protectedMask: Uint8Array | null = null
): void {
  const N = gridSize * gridSize;
  const isWet = (tx: number, tz: number): boolean => {
    if (tx < 0 || tx >= gridSize || tz < 0 || tz >= gridSize) return false;
    const b = biomes[tz * gridSize + tx];
    return b === BIOME.WATER || b === BIOME.SEEP;
  };
  const fillIdx: number[] = [];
  for (let tz = 2; tz < gridSize - 2; tz++) {
    for (let tx = 2; tx < gridSize - 2; tx++) {
      const idx = tz * gridSize + tx;
      if (walkGrid && walkGrid[idx] !== 1) continue;
      const b = biomes[idx];
      if (b === BIOME.ASPHALT) continue;
      if (b !== BIOME.DIRT && b !== BIOME.CONCRETE && b !== BIOME.MARSH) continue;
      let card = 0;
      if (biomes[idx - 1] === BIOME.ASPHALT) card++;
      if (biomes[idx + 1] === BIOME.ASPHALT) card++;
      if (biomes[idx - gridSize] === BIOME.ASPHALT) card++;
      if (biomes[idx + gridSize] === BIOME.ASPHALT) card++;
      if (card < 3) continue;
      const wetN = isWet(tx, tz - 1) || isWet(tx, tz - 2);
      const wetS = isWet(tx, tz + 1) || isWet(tx, tz + 2);
      const wetE = isWet(tx + 1, tz) || isWet(tx + 2, tz);
      const wetW = isWet(tx - 1, tz) || isWet(tx - 2, tz);
      if ((wetN && wetS) || (wetE && wetW)) continue;
      fillIdx.push(idx);
    }
  }
  for (let i = 0; i < fillIdx.length; i++) biomes[fillIdx[i]] = BIOME.ASPHALT;

  const pruneIdx: number[] = [];
  for (let tz = 2; tz < gridSize - 2; tz++) {
    for (let tx = 2; tx < gridSize - 2; tx++) {
      const idx = tz * gridSize + tx;
      if (biomes[idx] !== BIOME.ASPHALT || (protectedMask && protectedMask[idx])) continue;
      let card = 0;
      if (biomes[idx - 1] === BIOME.ASPHALT) card++;
      if (biomes[idx + 1] === BIOME.ASPHALT) card++;
      if (biomes[idx - gridSize] === BIOME.ASPHALT) card++;
      if (biomes[idx + gridSize] === BIOME.ASPHALT) card++;
      if (card > 1) continue;
      let oct = 0;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue;
          if (biomes[(tz + dz) * gridSize + (tx + dx)] === BIOME.ASPHALT) oct++;
        }
      }
      if (oct <= 2 && idx < N) pruneIdx.push(idx);
    }
  }
  for (let i = 0; i < pruneIdx.length; i++) biomes[pruneIdx[i]] = BIOME.DIRT;
}

export interface UrbanDistrictInput {
  biomes: Uint8Array;
  walkGrid: Uint8Array;
  moisture: Float32Array;
  spawns: readonly SpawnPoint[];
  salvageNodes: readonly SalvageNode[];
  theme: string;
  urbanDistricts?: UrbanDistrict[];
}

export function generateUrbanDistricts(map: UrbanDistrictInput, rng: SeededRNG, densityMult = 0.8): UrbanDistrict[] {
  const { biomes, walkGrid, moisture, spawns, salvageNodes } = map;
  const isSparse = densityMult < 0.65;

  const megacityCount = isSparse ? 2 : map.theme === 'megacity' ? 4 : 3;
  const industrialCount = isSparse ? 2 : map.theme === 'wasteland' || map.theme === 'voltaic_caldera' ? 4 : 3;
  const bioCivicCount = isSparse ? 2 : map.theme === 'acid_marsh' || map.theme === 'megacity' ? 3 : 2;

  interface DistrictSpec {
    kind: string;
    radius: number;
    label: string;
  }
  const specs: DistrictSpec[] = [];
  const megaLabels = ['Apex Metro Core', 'Helios Arcology', 'Neo-Syndicate Spire', 'Orbital Plaza Core'];
  const indLabels = ['Foundry Sector 7', 'Cryo-Logistics Yard', 'Heavy Freight Basin', 'Reactor Annex'];
  const bioLabels = ['Hydroponic Commons', 'Verdant Biodome Park', 'Civic Solar Plaza'];

  const maxSlots = Math.max(megacityCount, industrialCount, bioCivicCount);
  for (let i = 0; i < maxSlots; i++) {
    if (i < megacityCount) {
      specs.push({ kind: 'megacity_core', radius: rng.int(17, 21), label: megaLabels[i % megaLabels.length] });
    }
    if (i < industrialCount) {
      specs.push({ kind: 'industrial_hub', radius: rng.int(15, 19), label: indLabels[i % indLabels.length] });
    }
    if (i < bioCivicCount) {
      specs.push({ kind: 'bio_civic', radius: rng.int(14, 18), label: bioLabels[i % bioLabels.length] });
    }
  }

  const districts: UrbanDistrict[] = [];
  const halfMap = MAP_SIZE * 0.5;
  const isBlockedTerrain = (b: number): boolean =>
    b === BIOME.WATER || b === BIOME.SEEP || b === BIOME.CLIFF || b === BIOME.CONCRETE;

  const placeDistrict = (
    spec: DistrictSpec,
    minWalkRatio: number,
    minGap: number,
    relaxSpawnKeepout = false
  ): boolean => {
    const { kind, radius, label } = spec;
    const margin = Math.max(18, radius + 4);
    const spawnKeepout = radius + (relaxSpawnKeepout ? 10 : 14);
    const step = 7;

    let bestScore = -Infinity;
    let bestCx = -1;
    let bestCz = -1;

    for (let cz = margin; cz <= MAP_SIZE - margin - 1; cz += step) {
      for (let cx = margin; cx <= MAP_SIZE - margin - 1; cx += step) {
        const cIdx = cz * MAP_SIZE + cx;
        if (walkGrid[cIdx] !== 1 || isBlockedTerrain(biomes[cIdx])) continue;

        let ok = true;
        for (let i = 0; i < spawns.length; i++) {
          if (Math.hypot(cx - spawns[i].tx, cz - spawns[i].tz) < spawnKeepout) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;

        for (let i = 0; i < districts.length; i++) {
          const d = districts[i];
          if (Math.hypot(cx - d.cx, cz - d.cz) < radius + d.radius + minGap) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;

        let samples = 0;
        let walkableSamples = 0;
        let dirtSamples = 0;
        let roadSamples = 0;
        let moistSum = 0;
        const rSample = Math.round(radius * 0.8);
        const sStep = Math.max(3, Math.floor(rSample / 2));

        for (let dz = -rSample; dz <= rSample; dz += sStep) {
          for (let dx = -rSample; dx <= rSample; dx += sStep) {
            if (dx * dx + dz * dz > rSample * rSample) continue;
            const tx = cx + dx;
            const tz = cz + dz;
            if (tx < 2 || tx >= MAP_SIZE - 2 || tz < 2 || tz >= MAP_SIZE - 2) continue;
            samples++;
            const idx = tz * MAP_SIZE + tx;
            const b = biomes[idx];
            if (walkGrid[idx] === 1 && !isBlockedTerrain(b)) {
              walkableSamples++;
              if (b === BIOME.DIRT) dirtSamples++;
              if (b === BIOME.ASPHALT) roadSamples++;
            }
            moistSum += moisture[idx];
          }
        }

        if (samples < 5) continue;
        const walkRatio = walkableSamples / samples;
        const dirtRatio = dirtSamples / samples;
        if (walkRatio < minWalkRatio || dirtRatio < 0.25) continue;

        const dCenterNorm = Math.hypot(cx - halfMap, cz - halfMap) / halfMap;
        let affinity = 0;
        if (kind === 'megacity_core') {
          affinity = (1.0 - dCenterNorm) * 0.35 + (roadSamples / samples) * 0.6;
        } else if (kind === 'industrial_hub') {
          let nearSalv = 0;
          for (let i = 0; i < salvageNodes.length; i++) {
            if (Math.hypot(cx - salvageNodes[i].tx, cz - salvageNodes[i].tz) < radius + 14) {
              nearSalv = 0.25;
              break;
            }
          }
          affinity = (roadSamples / samples) * 0.45 + nearSalv + dCenterNorm * 0.15;
        } else {
          const avgMoist = moistSum / samples;
          affinity = clamp(avgMoist, 0, 0.6) * 0.7 + (1.0 - Math.abs(dCenterNorm - 0.45)) * 0.25;
        }

        const score = walkRatio * 1.8 + dirtRatio * 1.4 + affinity + rng.range(-0.14, 0.14);
        if (score > bestScore) {
          bestScore = score;
          bestCx = cx;
          bestCz = cz;
        }
      }
    }

    if (bestCx >= 0) {
      districts.push({
        id: `district_${districts.length}`,
        kind,
        cx: bestCx,
        cz: bestCz,
        radius,
        label,
      });
      return true;
    }
    return false;
  };

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    if (!placeDistrict(spec, 0.58, 5, false)) {
      if (!placeDistrict(spec, 0.42, 2, false)) {
        placeDistrict({ ...spec, radius: Math.max(12, spec.radius - 2) }, 0.3, 0, true);
      }
    }
  }

  map.urbanDistricts = districts;
  return districts;
}

export function buildBridgeDescriptor(
  map: GameMapLike,
  id: string,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  halfWidth = 1.6,
  preferEnd = 0,
  usedCrystalSet: Set<number> | null = null,
  requireWaterCrossing = true
): MapBridge | null {
  const { biomes, walkGrid, spawns, salvageNodes } = map;
  const minX = clamp(Math.floor(Math.min(ax, bx) - halfWidth - 1), 2, MAP_SIZE - 3);
  const maxX = clamp(Math.ceil(Math.max(ax, bx) + halfWidth + 1), 2, MAP_SIZE - 3);
  const minZ = clamp(Math.floor(Math.min(az, bz) - halfWidth - 1), 2, MAP_SIZE - 3);
  const maxZ = clamp(Math.ceil(Math.max(az, bz) + halfWidth + 1), 2, MAP_SIZE - 3);

  // Verify the span actually crosses WATER or SEEP (checking just outside the paved deck halfWidth so pre-painted causeways still detect flanking water)
  const spanSamples = Math.max(6, Math.ceil(Math.hypot(bx - ax, bz - az) * 1.5));
  const checkR = Math.max(2, Math.ceil(halfWidth) + 1);
  let waterCrossCount = 0;
  for (let s = 0; s <= spanSamples; s++) {
    const t = s / spanSamples;
    const stx = clamp(Math.round(ax + (bx - ax) * t), checkR, MAP_SIZE - 1 - checkR);
    const stz = clamp(Math.round(az + (bz - az) * t), checkR, MAP_SIZE - 1 - checkR);
    let hitsWater = false;
    for (let dz = -checkR; dz <= checkR && !hitsWater; dz++) {
      for (let dx = -checkR; dx <= checkR; dx++) {
        const nb = biomes[(stz + dz) * MAP_SIZE + (stx + dx)];
        if (nb === BIOME.WATER || nb === BIOME.SEEP) {
          hitsWater = true;
          break;
        }
      }
    }
    if (hitsWater) waterCrossCount++;
  }
  if (requireWaterCrossing && waterCrossCount < 2) return null;

  const dx = bx - ax;
  const dz = bz - az;
  const spanLen = Math.hypot(dx, dz) || 1;
  const lenSq = dx * dx + dz * dz || 1;

  const allSpanTiles: TilePoint[] = [];
  const interiorTiles: TilePoint[] = [];
  const tileSet = new Set<number>();
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if (isInsideSpawnBuildZone(tx, tz, spawns)) continue;
      if (distToSegment(tx, tz, ax, az, bx, bz) > halfWidth) continue;
      const idx = tz * MAP_SIZE + tx;
      if (biomes[idx] !== BIOME.ASPHALT || walkGrid[idx] !== 1) continue;
      if (usedCrystalSet && usedCrystalSet.has(idx)) continue;
      let nearSalvage = false;
      for (let i = 0; i < salvageNodes.length; i++) {
        if (Math.hypot(tx - salvageNodes[i].tx, tz - salvageNodes[i].tz) <= 3.0) {
          nearSalvage = true;
          break;
        }
      }
      if (nearSalvage) continue;
      const tProj = clamp(((tx - ax) * dx + (tz - az) * dz) / lenSq, 0, 1);
      const distFromStart = tProj * spanLen;
      const distFromEnd = (1 - tProj) * spanLen;
      allSpanTiles.push({ tx, tz });
      if (distFromStart > 1.2 && distFromEnd > 1.2) {
        interiorTiles.push({ tx, tz });
        tileSet.add(idx);
      }
    }
  }
  const tiles = interiorTiles.length >= 4 ? interiorTiles : allSpanTiles;
  if (tiles === allSpanTiles) {
    for (const t of allSpanTiles) tileSet.add(t.tz * MAP_SIZE + t.tx);
  }
  if (tiles.length < 4) return null;

  // Ensure both bridge endpoints anchor cleanly onto walkable dry approaches
  const ux = dx / spanLen;
  const uz = dz / spanLen;
  const yaw = Math.atan2(dx, dz);

  const isDryWalkable = (tx: number, tz: number): boolean => {
    if (tx < 2 || tx >= MAP_SIZE - 2 || tz < 2 || tz >= MAP_SIZE - 2) return false;
    const idx = tz * MAP_SIZE + tx;
    const b = biomes[idx];
    return walkGrid[idx] === 1 && b !== BIOME.WATER && b !== BIOME.SEEP && b !== BIOME.CLIFF;
  };
  let endAOk = false;
  let endBOk = false;
  for (let step = 0; step <= 3; step++) {
    if (isDryWalkable(Math.round(ax - ux * step), Math.round(az - uz * step))) endAOk = true;
    if (isDryWalkable(Math.round(bx + ux * step), Math.round(bz + uz * step))) endBOk = true;
  }
  if (!endAOk || !endBOk) return null;

  const axis = Math.abs(dx) >= Math.abs(dz) * 1.4 ? 'x' : Math.abs(dz) >= Math.abs(dx) * 1.4 ? 'z' : 'diag';
  const cx = clamp(Math.round((ax + bx) * 0.5), 4, MAP_SIZE - 5);
  const cz = clamp(Math.round((az + bz) * 0.5), 4, MAP_SIZE - 5);

  const endOrder =
    preferEnd % 2 === 0
      ? [
          [ax, az, -ux, -uz],
          [bx, bz, ux, uz],
        ]
      : [
          [bx, bz, ux, uz],
          [ax, az, -ux, -uz],
        ];
  let kioskTx: number | null = null;
  let kioskTz: number | null = null;
  for (const [ex, ez, ox, oz] of endOrder) {
    for (let step = 1; step <= 6 && kioskTx === null; step++) {
      for (const side of [0, 1, -1, 2, -2]) {
        const kx = clamp(Math.round(ex + ox * step - oz * side), 4, MAP_SIZE - 5);
        const kz = clamp(Math.round(ez + oz * step + ox * side), 4, MAP_SIZE - 5);
        const kIdx = kz * MAP_SIZE + kx;
        if (
          walkGrid[kIdx] !== 1 ||
          biomes[kIdx] === BIOME.SEEP ||
          biomes[kIdx] === BIOME.WATER ||
          biomes[kIdx] === BIOME.CLIFF
        )
          continue;
        if (tileSet.has(kIdx)) continue;
        if (isInsideSpawnBuildZone(kx, kz, spawns)) continue;
        if (usedCrystalSet && usedCrystalSet.has(kIdx)) continue;
        let nearSalv = false;
        for (let i = 0; i < salvageNodes.length; i++) {
          if (Math.hypot(kx - salvageNodes[i].tx, kz - salvageNodes[i].tz) <= 3.5) {
            nearSalv = true;
            break;
          }
        }
        if (nearSalv) continue;
        kioskTx = kx;
        kioskTz = kz;
        break;
      }
    }
    if (kioskTx !== null) break;
  }

  if (kioskTx === null || kioskTz === null) {
    kioskTx = clamp(Math.round(ax), 4, MAP_SIZE - 5);
    kioskTz = clamp(Math.round(az), 4, MAP_SIZE - 5);
    const fallbackIdx = kioskTz * MAP_SIZE + kioskTx;
    if (walkGrid[fallbackIdx] !== 1) return null;
  }

  const centerWorld = map.tileToWorld(cx, cz);
  const kioskWorld = map.tileToWorld(kioskTx, kioskTz);
  return {
    id,
    tx: cx,
    tz: cz,
    x: centerWorld.x,
    z: centerWorld.z,
    ax,
    az,
    bx,
    bz,
    yaw,
    length: Math.max(4, Math.round(spanLen)),
    axis,
    kioskTx,
    kioskTz,
    kioskX: kioskWorld.x,
    kioskZ: kioskWorld.z,
    tiles,
  };
}

export function buildMapBridges(
  map: GameMapLike,
  usedCrystalSet: Set<number> | null,
  extraHints: ExpansionHints = {}
): MapBridge[] {
  const scale = MAP_SIZE / LEGACY_GEN_SIZE;
  // [ax, az, bx, bz, halfWidth, kind]: kind comes from the worldGraph crossing, else the span rule.
  const specs: Array<[number, number, number, number, number | undefined, 'bridge' | 'causeway']> = [];
  const hintPool: Array<[number, number, number, number, number?]> = [
    ...(Array.isArray(extraHints.explicitBridges) ? extraHints.explicitBridges : []),
    ...(Array.isArray(extraHints.autoBridges) ? extraHints.autoBridges : []),
  ];

  const matchHintWidth = (ax: number, az: number, bx: number, bz: number): number | undefined => {
    for (let i = 0; i < hintPool.length; i++) {
      const h = hintPool[i];
      const forward =
        distToSegment(ax, az, h[0], h[1], h[2], h[3]) <= 2.5 && distToSegment(bx, bz, h[0], h[1], h[2], h[3]) <= 2.5;
      if (forward) return h[4];
    }
    return undefined;
  };

  const addSpec = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    hw: number | undefined,
    kind: 'bridge' | 'causeway'
  ): void => {
    const dup = specs.some(
      ([ex0, ez0, ex1, ez1]) =>
        distToSegment(ax, az, ex0, ez0, ex1, ez1) <= 2.5 && distToSegment(bx, bz, ex0, ez0, ex1, ez1) <= 2.5
    );
    if (!dup) specs.push([ax, az, bx, bz, hw, kind]);
  };

  // Primary source: crossings recorded in worldGraph links
  if (map.worldGraph && Array.isArray(map.worldGraph.links)) {
    for (let li = 0; li < map.worldGraph.links.length; li++) {
      const link = map.worldGraph.links[li];
      if (!ROAD_LINK_CLASSES.has(link.cls)) continue;
      for (let ci = 0; ci < link.crossings.length; ci++) {
        const cr = link.crossings[ci];
        if (cr.kind !== 'bridge' && cr.kind !== 'causeway') continue;
        const [ax, az] = cr.a;
        const [bx, bz] = cr.b;
        const hw = matchHintWidth(ax, az, bx, bz);
        addSpec(ax, az, bx, bz, hw, cr.kind);
      }
    }
  }

  // Fallback for hints added after routing (e.g. connectivity repair or direct caller)
  for (let i = 0; i < hintPool.length; i++) {
    const [ax, az, bx, bz, hw] = hintPool[i];
    addSpec(ax, az, bx, bz, hw, spanStructureKind(Math.hypot(bx - ax, bz - az)));
  }

  const bridges: MapBridge[] = [];
  const rejectedSpecs: Array<[number, number, number, number]> = [];
  for (let i = 0; i < specs.length; i++) {
    const [ax, az, bx, bz, hw, kind] = specs[i];
    const br = buildBridgeDescriptor(
      map,
      `bridge_${bridges.length}`,
      ax,
      az,
      bx,
      bz,
      hw ?? 1.6 * scale,
      i,
      usedCrystalSet,
      true
    );
    if (br) {
      br.kind = kind;
      bridges.push(br);
    } else rejectedSpecs.push([ax, az, bx, bz]);
  }
  for (let i = 0; i < rejectedSpecs.length; i++) {
    const [ax, az, bx, bz] = rejectedSpecs[i];
    revertBridgeWaterDeck(map, ax, az, bx, bz, bridges);
  }

  return reconcileBridgeSidesWithPlaces(map, bridges);
}

/**
 * Build viaduct span descriptors over dry low ground from worldGraph `viaduct` crossings.
 */
export function buildMapViaducts(map: GameMapLike, usedCrystalSet: Set<number> | null): MapBridge[] {
  const scale = MAP_SIZE / LEGACY_GEN_SIZE;
  const specs: Array<[number, number, number, number]> = [];
  if (map.worldGraph && Array.isArray(map.worldGraph.links)) {
    for (let li = 0; li < map.worldGraph.links.length; li++) {
      const link = map.worldGraph.links[li];
      if (!ROAD_LINK_CLASSES.has(link.cls)) continue;
      for (let ci = 0; ci < link.crossings.length; ci++) {
        const cr = link.crossings[ci];
        if (cr.kind !== 'viaduct') continue;
        const [ax, az] = cr.a;
        const [bx, bz] = cr.b;
        const dup = specs.some(
          ([ex0, ez0, ex1, ez1]) =>
            distToSegment(ax, az, ex0, ez0, ex1, ez1) <= 2.5 && distToSegment(bx, bz, ex0, ez0, ex1, ez1) <= 2.5
        );
        if (!dup) specs.push([ax, az, bx, bz]);
      }
    }
  }
  const viaducts: MapBridge[] = [];
  for (let i = 0; i < specs.length; i++) {
    const [ax, az, bx, bz] = specs[i];
    const br = buildBridgeDescriptor(
      map,
      `viaduct_${viaducts.length}`,
      ax,
      az,
      bx,
      bz,
      1.6 * scale,
      i,
      usedCrystalSet,
      false
    );
    if (br) {
      br.kind = 'viaduct';
      viaducts.push(br);
    }
  }
  return viaducts;
}

function revertBridgeWaterDeck(
  map: GameMapLike,
  brAx: number,
  brAz: number,
  brBx: number,
  brBz: number,
  survivingBridges: readonly MapBridge[] = []
): void {
  const { biomes, heights, walkGrid, buildGrid } = map;
  const minX = Math.max(1, Math.floor(Math.min(brAx, brBx) - 3));
  const maxX = Math.min(MAP_SIZE - 2, Math.ceil(Math.max(brAx, brBx) + 3));
  const minZ = Math.max(1, Math.floor(Math.min(brAz, brBz) - 3));
  const maxZ = Math.min(MAP_SIZE - 2, Math.ceil(Math.max(brAz, brBz) + 3));
  const isCoveredBySurvivor = (tx: number, tz: number): boolean => {
    for (let k = 0; k < survivingBridges.length; k++) {
      const sb = survivingBridges[k];
      const sax = sb.ax ?? sb.tx;
      const saz = sb.az ?? sb.tz;
      const sbx = sb.bx ?? sb.tx;
      const sbz = sb.bz ?? sb.tz;
      if (distToSegment(tx, tz, sax, saz, sbx, sbz) <= 2.6) return true;
    }
    return false;
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        if (distToSegment(tx, tz, brAx, brAz, brBx, brBz) > 2.8) continue;
        if (isCoveredBySurvivor(tx, tz)) continue;
        const idx = tz * MAP_SIZE + tx;
        if (biomes[idx] !== BIOME.ASPHALT) continue;
        let wetBiome: number | null = null;
        let wetN = 0;
        let wetS = 0;
        let wetE = 0;
        let wetW = 0;
        for (let d = 1; d <= 3; d++) {
          if (tz - d >= 0) {
            const b = biomes[(tz - d) * MAP_SIZE + tx];
            if (b === BIOME.WATER || b === BIOME.SEEP) {
              wetN++;
              wetBiome = b;
            }
          }
          if (tz + d < MAP_SIZE) {
            const b = biomes[(tz + d) * MAP_SIZE + tx];
            if (b === BIOME.WATER || b === BIOME.SEEP) {
              wetS++;
              wetBiome = b;
            }
          }
          if (tx + d < MAP_SIZE) {
            const b = biomes[tz * MAP_SIZE + (tx + d)];
            if (b === BIOME.WATER || b === BIOME.SEEP) {
              wetE++;
              wetBiome = b;
            }
          }
          if (tx - d >= 0) {
            const b = biomes[tz * MAP_SIZE + (tx - d)];
            if (b === BIOME.WATER || b === BIOME.SEEP) {
              wetW++;
              wetBiome = b;
            }
          }
        }
        if (wetBiome !== null && ((wetN > 0 && wetS > 0) || (wetE > 0 && wetW > 0))) {
          biomes[idx] = wetBiome;
          heights[idx] = wetBiome === BIOME.SEEP ? -0.78 : -0.86;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        }
      }
    }
  }
  if (map.worldGraph) {
    for (const link of map.worldGraph.links) {
      link.crossings = link.crossings.filter(
        (cr) =>
          (cr.kind !== 'bridge' && cr.kind !== 'causeway') ||
          distToSegment(cr.a[0], cr.a[1], brAx, brAz, brBx, brBz) > 2.5 ||
          distToSegment(cr.b[0], cr.b[1], brAx, brAz, brBx, brBz) > 2.5
      );
    }
  }
}

function reconcileBridgeSidesWithPlaces(map: GameMapLike, bridges: MapBridge[]): MapBridge[] {
  if (bridges.length === 0) return bridges;
  const { biomes, heights, walkGrid, buildGrid, spawns } = map;
  const districts = map.urbanDistricts || [];
  const edgePortals = map.edgePortals || [];
  const wgPlaces = map.worldGraph?.places || [];
  const N = MAP_SIZE * MAP_SIZE;
  const OCTO: ReadonlyArray<readonly [number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];

  const analyze = (list: readonly MapBridge[]) => {
    const bridgeMask = new Uint8Array(N);
    for (let i = 0; i < list.length; i++) {
      for (let j = 0; j < list[i].tiles.length; j++) {
        const t = list[i].tiles[j];
        if (t.tx >= 0 && t.tx < MAP_SIZE && t.tz >= 0 && t.tz < MAP_SIZE) {
          bridgeMask[t.tz * MAP_SIZE + t.tx] = 1;
        }
      }
    }
    const compId = new Int32Array(N).fill(-1);
    const compSizes: number[] = [];
    const q = new Int32Array(N);
    for (let i = 0; i < N; i++) {
      if (biomes[i] !== BIOME.ASPHALT || compId[i] >= 0 || bridgeMask[i]) continue;
      const cid = compSizes.length;
      let head = 0;
      let tail = 0;
      compId[i] = cid;
      q[tail++] = i;
      while (head < tail) {
        const cur = q[head++];
        const cx = cur % MAP_SIZE;
        const cz = (cur - cx) / MAP_SIZE;
        for (let d = 0; d < OCTO.length; d++) {
          const nx = cx + OCTO[d][0];
          const nz = cz + OCTO[d][1];
          if (nx < 0 || nx >= MAP_SIZE || nz < 0 || nz >= MAP_SIZE) continue;
          const nIdx = nz * MAP_SIZE + nx;
          if (compId[nIdx] >= 0 || biomes[nIdx] !== BIOME.ASPHALT || bridgeMask[nIdx]) continue;
          compId[nIdx] = cid;
          q[tail++] = nIdx;
        }
      }
      compSizes.push(tail);
    }

    const nearComps = (cx: number, cz: number, r: number): number[] => {
      const seen = new Set<number>();
      const r2 = r * r;
      const x0 = Math.max(0, Math.floor(cx - r));
      const x1 = Math.min(MAP_SIZE - 1, Math.ceil(cx + r));
      const z0 = Math.max(0, Math.floor(cz - r));
      const z1 = Math.min(MAP_SIZE - 1, Math.ceil(cz + r));
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          if ((x - cx) ** 2 + (z - cz) ** 2 > r2) continue;
          const cid = compId[z * MAP_SIZE + x];
          if (cid >= 0) seen.add(cid);
        }
      }
      return [...seen];
    };

    const reachesPlace = new Uint8Array(compSizes.length);
    for (let i = 0; i < spawns.length; i++) {
      for (const cid of nearComps(spawns[i].tx, spawns[i].tz, 13)) reachesPlace[cid] = 1;
    }
    for (let i = 0; i < districts.length; i++) {
      const d = districts[i];
      for (const cid of nearComps(d.cx, d.cz, d.radius + 2)) reachesPlace[cid] = 1;
    }
    for (let i = 0; i < edgePortals.length; i++) {
      for (const cid of nearComps(edgePortals[i].tx, edgePortals[i].tz, 8)) reachesPlace[cid] = 1;
    }
    for (let i = 0; i < wgPlaces.length; i++) {
      const pl = wgPlaces[i];
      if (pl.kind !== 'portal' && pl.kind !== 'scene') continue;
      for (const cid of nearComps(pl.tx, pl.tz, 8)) reachesPlace[cid] = 1;
    }

    const brEnds: Array<{ aComps: number[]; bComps: number[] }> = new Array(list.length);
    const compAdj: Array<Array<{ toComp: number; bridgeIdx: number }>> = Array.from(
      { length: compSizes.length },
      () => []
    );
    for (let i = 0; i < list.length; i++) {
      const br = list[i];
      const ax = br.ax ?? br.tx;
      const az = br.az ?? br.tz;
      const bx = br.bx ?? br.tx;
      const bz = br.bz ?? br.tz;
      const aComps = nearComps(ax, az, 4);
      const bComps = nearComps(bx, bz, 4);
      brEnds[i] = { aComps, bComps };
      for (const ca of aComps) {
        for (const cb of bComps) {
          if (ca !== cb) {
            compAdj[ca].push({ toComp: cb, bridgeIdx: i });
            compAdj[cb].push({ toComp: ca, bridgeIdx: i });
          }
        }
      }
    }

    const sideOk = (startComps: number[], blockedBridgeIdx: number): boolean => {
      if (startComps.length === 0) return false;
      const seen = new Uint8Array(compSizes.length);
      const qq: number[] = [];
      for (const c of startComps) {
        if (reachesPlace[c]) return true;
        if (!seen[c]) {
          seen[c] = 1;
          qq.push(c);
        }
      }
      for (let qh = 0; qh < qq.length; qh++) {
        for (const e of compAdj[qq[qh]]) {
          if (e.bridgeIdx === blockedBridgeIdx || seen[e.toComp]) continue;
          if (reachesPlace[e.toComp]) return true;
          seen[e.toComp] = 1;
          qq.push(e.toComp);
        }
      }
      return false;
    };

    return { compId, reachesPlace, brEnds, sideOk };
  };

  // Pass 1: link any dangling bridge side along dry land to the nearest road/place reaching a place
  const pass1 = analyze(bridges);
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    const ax = br.ax ?? br.tx;
    const az = br.az ?? br.tz;
    const bx = br.bx ?? br.tx;
    const bz = br.bz ?? br.tz;
    const badEnds: Array<[number, number]> = [];
    if (!pass1.sideOk(pass1.brEnds[i].aComps, i)) badEnds.push([ax, az]);
    if (!pass1.sideOk(pass1.brEnds[i].bComps, i)) badEnds.push([bx, bz]);
    for (const [ex, ez] of badEnds) {
      let bestTx = -1;
      let bestTz = -1;
      let bestD2 = 28 * 28;
      for (let tz = Math.max(2, Math.floor(ez - 24)); tz <= Math.min(MAP_SIZE - 3, Math.ceil(ez + 24)); tz++) {
        for (let tx = Math.max(2, Math.floor(ex - 24)); tx <= Math.min(MAP_SIZE - 3, Math.ceil(ex + 24)); tx++) {
          const cid = pass1.compId[tz * MAP_SIZE + tx];
          if (cid < 0 || !pass1.reachesPlace[cid]) continue;
          const d2 = (tx - ex) ** 2 + (tz - ez) ** 2;
          if (d2 < bestD2 && d2 >= 2) {
            bestD2 = d2;
            bestTx = tx;
            bestTz = tz;
          }
        }
      }
      if (bestTx >= 0) {
        paintAsphaltPolyline(
          [
            [ex, ez],
            [bestTx, bestTz],
          ],
          1.2,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          null,
          MAP_SIZE,
          true
        );
      }
    }
  }

  // Pass 2: drop any remaining bridge whose side reaches no place and clean its over-water deck
  let active = bridges.slice();
  for (let iter = 0; iter < 4; iter++) {
    const res = analyze(active);
    const keep: MapBridge[] = [];
    let droppedAny = false;
    for (let i = 0; i < active.length; i++) {
      const br = active[i];
      const aOk = res.sideOk(res.brEnds[i].aComps, i);
      const bOk = res.sideOk(res.brEnds[i].bComps, i);
      if (aOk && bOk) {
        keep.push(br);
      } else {
        droppedAny = true;
        const brAx = br.ax ?? br.tx;
        const brAz = br.az ?? br.tz;
        const brBx = br.bx ?? br.tx;
        const brBz = br.bz ?? br.tz;
        const others = active.filter((_, idx) => idx !== i);
        revertBridgeWaterDeck(map, brAx, brAz, brBx, brBz, others);
      }
    }
    active = keep;
    if (!droppedAny) break;
  }

  for (let i = 0; i < active.length; i++) {
    active[i].id = `bridge_${i}`;
  }
  return active;
}
