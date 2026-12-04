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
  skipObstacles = false
): void {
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
      heights[idx] = 0.08;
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
  skipObstacles = false
): void {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push([
      clamp(Math.round(cx + Math.cos(a) * radius), 5, gridSize - 6),
      clamp(Math.round(cz + Math.sin(a) * radius), 5, gridSize - 6),
    ]);
  }
  paintAsphaltPolyline(pts, halfWidth, biomes, heights, walkGrid, buildGrid, targetHeight, gridSize, skipObstacles);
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
  skipObstacles = false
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
      skipObstacles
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
        skipObstacles
      );
    }
  }
}

export function cleanAsphaltArtifacts(biomes: Uint8Array, walkGrid: Uint8Array | null, gridSize = MAP_SIZE): void {
  const N = gridSize * gridSize;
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
      if (card >= 3) fillIdx.push(idx);
    }
  }
  for (let i = 0; i < fillIdx.length; i++) biomes[fillIdx[i]] = BIOME.ASPHALT;

  const pruneIdx: number[] = [];
  for (let tz = 2; tz < gridSize - 2; tz++) {
    for (let tx = 2; tx < gridSize - 2; tx++) {
      const idx = tz * gridSize + tx;
      if (biomes[idx] !== BIOME.ASPHALT) continue;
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

  const tiles: TilePoint[] = [];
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
      tiles.push({ tx, tz });
      tileSet.add(idx);
    }
  }
  if (tiles.length < 4) return null;

  // Ensure both bridge endpoints anchor cleanly onto walkable dry approaches
  const dx = bx - ax;
  const dz = bz - az;
  const spanLen = Math.hypot(dx, dz) || 1;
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
  const sc = (v: number): number => Math.round(v * scale);
  const half = MAP_SIZE * 0.5;
  const specs: Array<[number, number, number, number, number?]> = [];
  if (Array.isArray(extraHints.explicitBridges) && extraHints.explicitBridges.length > 0) {
    specs.push(...extraHints.explicitBridges);
  } else if (map.id === 'rustbasin') {
    specs.push(
      [sc(37), sc(45), sc(51), sc(33), 1.5 * scale],
      [sc(63), sc(81), sc(81), sc(63), 1.5 * scale],
      [sc(92), sc(110), sc(106), sc(98), 1.5 * scale]
    );
  } else if (map.id === 'bridgehead') {
    specs.push(
      [sc(25), sc(45), sc(45), sc(25), 1.5 * scale],
      [sc(98), sc(118), sc(118), sc(98), 1.5 * scale],
      [sc(43), sc(81), sc(62), sc(62), 1.5 * scale],
      [sc(82), sc(102), sc(102), sc(82), 1.5 * scale],
      [sc(53), sc(91), sc(64), sc(80), 1.5 * scale],
      [sc(80), sc(64), sc(91), sc(53), 1.5 * scale]
    );
  } else if (map.id === 'slag_delta') {
    for (const deg of [90, 210, 330]) {
      const rad = (deg * Math.PI) / 180;
      const ux = Math.cos(rad);
      const uz = Math.sin(rad);
      const px = -uz;
      const pz = ux;
      for (const r of [22 * scale, 46 * scale]) {
        const cx = half + ux * r;
        const cz = half + uz * r;
        const span = 6 * scale;
        specs.push([
          Math.round(cx - px * span),
          Math.round(cz - pz * span),
          Math.round(cx + px * span),
          Math.round(cz + pz * span),
          1.6 * scale,
        ]);
      }
    }
  } else if (map.id === 'fourway_overpass') {
    specs.push(
      [sc(63), 44.5 * scale, sc(81), 44.5 * scale, 1.5 * scale],
      [sc(63), 100.5 * scale, sc(81), 100.5 * scale, 1.5 * scale],
      [44.5 * scale, sc(63), 44.5 * scale, sc(81), 1.5 * scale],
      [100.5 * scale, sc(63), 100.5 * scale, sc(81), 1.5 * scale]
    );
  } else if (map.id === 'grand_causeway') {
    for (const bz of [25, 49, 95, 118]) {
      specs.push([sc(56), (bz - 0.5) * scale, sc(87), (bz - 0.5) * scale, 1.5 * scale]);
    }
  } else if (map.id === 'spire_citadel_hex') {
    for (let i = 0; i < map.spawns.length; i++) {
      const s = map.spawns[i];
      const dx = half - s.tx;
      const dz = half - s.tz;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      specs.push([
        Math.round(half - ux * (29 * scale)),
        Math.round(half - uz * (29 * scale)),
        Math.round(half - ux * (16 * scale)),
        Math.round(half - uz * (16 * scale)),
        1.6 * scale,
      ]);
    }
  }

  // Merge validated highway water-crossings (autoBridges), deduplicating against explicit specs
  if (Array.isArray(extraHints.autoBridges) && extraHints.autoBridges.length > 0) {
    for (const ab of extraHints.autoBridges) {
      const dup = specs.some(
        ([ex0, ez0, ex1, ez1]) =>
          distToSegment(ab[0], ab[1], ex0, ez0, ex1, ez1) <= 2.5 &&
          distToSegment(ab[2], ab[3], ex0, ez0, ex1, ez1) <= 2.5
      );
      if (!dup) specs.push(ab);
    }
  }

  const bridges: MapBridge[] = [];
  for (let i = 0; i < specs.length; i++) {
    const [ax, az, bx, bz, hw] = specs[i];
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
    if (br) bridges.push(br);
  }
  return bridges;
}
