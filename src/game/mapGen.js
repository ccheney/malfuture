/**
 * Deterministic 192x192 Skirmish Map Generator & 14-float Terrain Mesh Builder.
 * Right-handed Y-up: X = East, Y = Up, Z = South.
 * WORLD_SIZE = 384.0 (TILE_SIZE = 2.0).
 *
 * Biomes:
 *   0 = dirt (terracotta)
 *   1 = concrete (industrial base pads)
 *   2 = asphalt (highways / causeways / relay pads)
 *   3 = marsh (toxic swamp)
 *   4 = seep (glowing acid seep channels)
 *   5 = cliff (steep rocky ridges)
 *   6 = water (deep navigable coastal/canal water)
 *   7 = ford (shallow navigable crossing)
 *   8 = ramp (smooth driveable switchback ramp)
 */

import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, lerp, smoothstep, SeededRNG } from '../engine/math.js';
import { PALETTE } from '../assets/palette.js';
import { EXPANSION_MAPS } from './expansionConfig.js';
import {
  WAVE2_MAPS,
  WAVE2_MAP_CATALOG,
  WAVE2_MAP_BY_ID,
  WAVE2_MAP_SEEDS,
  WAVE2_HAZARD_CONFIG,
} from './wave2MapConfig.js';

export { WAVE2_MAPS, WAVE2_MAP_CATALOG };

const LEGACY_GEN_SIZE = 144;
const DEFAULT_ROAD_GRID_LINES = [28, 58, 88, 118, 148, 174];

export const BIOME = {
  DIRT: 0,
  CONCRETE: 1,
  ASPHALT: 2,
  MARSH: 3,
  SEEP: 4,
  CLIFF: 5,
  WATER: 6,
  FORD: 7,
  RAMP: 8,
};

export const TERRAIN_VERTEX_STRIDE = 14; // pos(3), normal(3), color(3), emissive(3), uv(2)

const EXPANSION_MAP_BY_ID = Object.fromEntries(EXPANSION_MAPS.map((m) => [m.id, m]));

const MAP_SEEDS = {
  // 2P (locked deterministic seeds)
  rustbasin: 104729,
  bridgehead: 224737,
  caldera: 350377,
  // 3P
  triad_foundry: 412903,
  hex_crossing: 523841,
  slag_delta: 639119,
  // 4P
  quadrant_megaplex: 741287,
  fourway_overpass: 852913,
  vitrix_basin: 963421,
  // 6P
  six_sector_ring: 1074209,
  spire_citadel_hex: 1185317,
  grand_causeway: 1296443,
  // Expansion maps
  orbital_graveyard: 1384511,
  maglev_ringline: 1495627,
  shattered_causeway: 1606739,
  resonator_spire: 1717853,
  blackout_megaplex: 1828969,
  // Wave 2 signature maps
  ...WAVE2_MAP_SEEDS,
};

const LEGACY_2P_MAPS = new Set(['rustbasin', 'bridgehead', 'caldera']);

function normalizeSeed(raw, fallback = 1337) {
  if (raw === undefined || raw === null || raw === '') return fallback >>> 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.floor(raw) >>> 0;
  const str = String(raw).trim();
  if (!str) return fallback >>> 0;
  const num = Number(str);
  if (Number.isFinite(num)) return Math.floor(num) >>> 0;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function hash2D(ix, iz, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2D(x, z, seed) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

function fbm2D(x, z, seed, octaves = 3) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, z * freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / (norm || 1);
}

function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function paintDisk(arr, cx, cz, radius, val, gridSize = MAP_SIZE) {
  const r2 = radius * radius;
  const minX = Math.max(0, Math.floor(cx - radius));
  const maxX = Math.min(gridSize - 1, Math.ceil(cx + radius));
  const minZ = Math.max(0, Math.floor(cz - radius));
  const maxZ = Math.min(gridSize - 1, Math.ceil(cz + radius));
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const dx = tx - cx;
      const dz = tz - cz;
      if (dx * dx + dz * dz <= r2) {
        arr[tz * gridSize + tx] = val;
      }
    }
  }
}

function paintAsphaltPolyline(
  points,
  halfWidth,
  biomes,
  heights,
  walkGrid,
  buildGrid,
  targetHeight = null,
  gridSize = MAP_SIZE
) {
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

function paintCityRoadGrid(
  biomes,
  heights,
  walkGrid,
  buildGrid,
  spawns,
  seepNodes,
  salvageNodes,
  starterClusters = null,
  gridLines = DEFAULT_ROAD_GRID_LINES,
  preserveElevation = false
) {
  const scale = MAP_SIZE / LEGACY_GEN_SIZE;
  const clusterOff = Math.round(12 * scale);
  const clusters = starterClusters || [
    { tx: spawns[0].tx + clusterOff, tz: spawns[0].tz - clusterOff },
    { tx: spawns[1].tx - clusterOff, tz: spawns[1].tz + clusterOff },
  ];

  const paintRoadTile = (tx, tz) => {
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

function paintRingRoad(
  cx,
  cz,
  radius,
  halfWidth,
  segments,
  biomes,
  heights,
  walkGrid,
  buildGrid,
  targetHeight = 0.14,
  gridSize = MAP_SIZE
) {
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push([
      clamp(Math.round(cx + Math.cos(a) * radius), 5, gridSize - 6),
      clamp(Math.round(cz + Math.sin(a) * radius), 5, gridSize - 6),
    ]);
  }
  paintAsphaltPolyline(pts, halfWidth, biomes, heights, walkGrid, buildGrid, targetHeight, gridSize);
}

function paintSpawnSpokesAndRing(
  spawns,
  halfWidth,
  biomes,
  heights,
  walkGrid,
  buildGrid,
  targetHeight = 0.14,
  centerRadius = 2.4,
  gridSize = MAP_SIZE
) {
  const cx = gridSize * 0.5;
  const cz = gridSize * 0.5;
  if (centerRadius > 0) {
    paintDisk(biomes, cx, cz, centerRadius, BIOME.ASPHALT, gridSize);
    if (targetHeight !== null) {
      paintDisk(heights, cx, cz, centerRadius, targetHeight, gridSize);
    }
    paintDisk(walkGrid, cx, cz, centerRadius, 1, gridSize);
    paintDisk(buildGrid, cx, cz, centerRadius, 1, gridSize);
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
      gridSize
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
        gridSize
      );
    }
  }
}

function cleanAsphaltArtifacts(biomes, walkGrid, gridSize = MAP_SIZE) {
  const N = gridSize * gridSize;
  const fillIdx = [];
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

  const pruneIdx = [];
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

function scatterSectorPoints({
  rng,
  count,
  spawns,
  walkGrid,
  biomes,
  heights,
  avoidPoints = [],
  existingPoints = [],
  minPeerDist = 34,
  minSpawnDist = 27,
  allowRareFringe = false,
  rareUsedRef = null,
  requireFlat = false,
  avoidAsphalt = false,
  avoidMarsh = true,
  usedCrystalSet = null,
  gridSize = MAP_SIZE,
}) {
  const results = [];
  if (count <= 0) return results;
  const cx = gridSize * 0.5;
  const cz = gridSize * 0.5;
  const margin = Math.max(12, Math.round(gridSize * 0.075));
  const usable = gridSize - margin * 2;
  const rotOffset = rng.range(0, Math.PI * 2);

  // Build spatial sectors (angular sectors for <=4 points, shuffled 3x3 grid for >=5)
  const sectors = [];
  if (count <= 4) {
    for (let i = 0; i < count; i++) {
      const ang0 = rotOffset + (i / count) * Math.PI * 2;
      const angSpan = (Math.PI * 2) / count;
      sectors.push({ kind: 'wedge', ang0, angSpan, rMin: gridSize * 0.16, rMax: gridSize * 0.42 });
    }
  } else {
    const cells = [];
    const cols = 3;
    const rows = 3;
    for (let gz = 0; gz < rows; gz++) {
      for (let gx = 0; gx < cols; gx++) {
        cells.push({
          kind: 'box',
          x0: margin + Math.floor((gx * usable) / cols),
          x1: margin + Math.floor(((gx + 1) * usable) / cols),
          z0: margin + Math.floor((gz * usable) / rows),
          z1: margin + Math.floor(((gz + 1) * usable) / rows),
        });
      }
    }
    for (let i = cells.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      const tmp = cells[i];
      cells[i] = cells[j];
      cells[j] = tmp;
    }
    for (let i = 0; i < count; i++) {
      sectors.push(cells[i % cells.length]);
    }
  }

  const isFlat = (tx, tz) => {
    let minH = Infinity;
    let maxH = -Infinity;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = tx + dx;
        const nz = tz + dz;
        if (nx < 1 || nx >= gridSize - 1 || nz < 1 || nz >= gridSize - 1) return false;
        const nIdx = nz * gridSize + nx;
        if (walkGrid[nIdx] !== 1) return false;
        const h = heights[nIdx];
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
      }
    }
    return maxH - minH <= 0.55;
  };

  const evalCandidate = (tx, tz, effPeerDist, effSpawnDist, strictFlags) => {
    if (tx < margin || tx >= gridSize - margin || tz < margin || tz >= gridSize - margin) return -1;
    const idx = tz * gridSize + tx;
    if (walkGrid[idx] !== 1) return -1;
    if (isInsideSpawnBuildZone(tx, tz, spawns)) return -1;
    if (usedCrystalSet && usedCrystalSet.has(idx)) return -1;
    const b = biomes[idx];
    if (b === BIOME.WATER || b === BIOME.SEEP || b === BIOME.CLIFF || b === BIOME.FORD || b === BIOME.RAMP) return -1;
    if (strictFlags && avoidMarsh && b === BIOME.MARSH) return -1;
    if (strictFlags && avoidAsphalt && b === BIOME.ASPHALT) return -1;
    if (strictFlags && requireFlat && !isFlat(tx, tz)) return -1;

    const dSpawn = minDistToSpawns(tx, tz, spawns);
    if (dSpawn < effSpawnDist) return -1;

    for (let i = 0; i < avoidPoints.length; i++) {
      const ap = avoidPoints[i];
      if (!ap) continue;
      if (Math.hypot(tx - ap.tx, tz - ap.tz) < (ap.r ?? 5.5)) return -1;
    }

    let minPeer = Infinity;
    for (let i = 0; i < results.length; i++) {
      const d = Math.hypot(tx - results[i].tx, tz - results[i].tz);
      if (d < effPeerDist) return -1;
      if (d < minPeer) minPeer = d;
    }
    for (let i = 0; i < existingPoints.length; i++) {
      const ep = existingPoints[i];
      const d = Math.hypot(tx - ep.tx, tz - ep.tz);
      if (d < Math.max(effPeerDist * 0.5, ep.r ?? 12)) return -1;
      if (d < minPeer) minPeer = d;
    }
    if (!Number.isFinite(minPeer)) minPeer = 64;
    const dCenter = Math.hypot(tx - cx, tz - cz);
    const centerPenalty = dCenter < 12 ? (12 - dCenter) * 0.8 : 0;
    return minPeer + Math.min(dSpawn, 52) * 0.18 - centerPenalty;
  };

  for (let sIdx = 0; sIdx < sectors.length; sIdx++) {
    const sec = sectors[sIdx];
    const rollRareFringe =
      allowRareFringe &&
      rareUsedRef &&
      !rareUsedRef.used &&
      sIdx === sectors.length - 1 &&
      spawns.length > 0 &&
      rng.next() < 0.1;

    let bestPt = null;
    if (rollRareFringe) {
      const sp = spawns[rng.int(0, spawns.length - 1)];
      for (let attempt = 0; attempt < 36; attempt++) {
        const ang = rng.range(0, Math.PI * 2);
        const rad = rng.range(19.5, 25.0);
        const tx = clamp(Math.round(sp.tx + Math.cos(ang) * rad), margin, gridSize - margin - 1);
        const tz = clamp(Math.round(sp.tz + Math.sin(ang) * rad), margin, gridSize - margin - 1);
        const score = evalCandidate(tx, tz, Math.min(minPeerDist, 22), 19.0, true);
        if (score >= 0) {
          bestPt = { tx, tz };
          rareUsedRef.used = true;
          break;
        }
      }
    }

    if (!bestPt) {
      const passes = [
        { secOnly: true, peer: minPeerDist, spawn: minSpawnDist, strict: true, samples: 48 },
        { secOnly: true, peer: minPeerDist * 0.72, spawn: minSpawnDist, strict: false, samples: 40 },
        {
          secOnly: false,
          peer: minPeerDist * 0.65,
          spawn: Math.max(19, minSpawnDist * 0.85),
          strict: false,
          samples: 64,
        },
        { secOnly: false, peer: 14, spawn: 16, strict: false, samples: 64 },
      ];
      for (let p = 0; p < passes.length && !bestPt; p++) {
        const pass = passes[p];
        let bestScore = -1;
        for (let k = 0; k < pass.samples; k++) {
          let tx;
          let tz;
          if (pass.secOnly && sec.kind === 'wedge') {
            const ang = sec.ang0 + rng.range(0.08, 0.92) * sec.angSpan;
            const rad = rng.range(sec.rMin, sec.rMax);
            tx = clamp(Math.round(cx + Math.cos(ang) * rad), margin, gridSize - margin - 1);
            tz = clamp(Math.round(cz + Math.sin(ang) * rad), margin, gridSize - margin - 1);
          } else if (pass.secOnly && sec.kind === 'box') {
            tx = rng.int(sec.x0, sec.x1);
            tz = rng.int(sec.z0, sec.z1);
          } else {
            tx = rng.int(margin, gridSize - margin - 1);
            tz = rng.int(margin, gridSize - margin - 1);
          }
          const score = evalCandidate(tx, tz, pass.peer, pass.spawn, pass.strict);
          if (score > bestScore) {
            bestScore = score;
            bestPt = { tx, tz };
          }
        }
      }
    }

    if (bestPt) {
      results.push(bestPt);
    }
  }
  return results;
}

function spreadSalvageNodes(
  salvageNodes,
  {
    rng,
    spawns,
    walkGrid,
    biomes,
    heights,
    seepNodes = [],
    starterClusters = [],
    minPeerDist = 36,
    minSpawnDist = 32,
    gridSize = MAP_SIZE,
  }
) {
  if (!Array.isArray(salvageNodes) || salvageNodes.length === 0) return;
  const avoidPoints = [
    ...seepNodes.map((n) => ({ tx: n.tx, tz: n.tz, r: 6.0 })),
    ...starterClusters.map((c) => ({ tx: c.tx, tz: c.tz, r: 15.0 })),
  ];
  const pts = scatterSectorPoints({
    rng,
    count: salvageNodes.length,
    spawns,
    walkGrid,
    biomes,
    heights,
    avoidPoints,
    minPeerDist,
    minSpawnDist,
    requireFlat: false,
    avoidAsphalt: false,
    avoidMarsh: true,
    gridSize,
  });
  for (let i = 0; i < Math.min(pts.length, salvageNodes.length); i++) {
    salvageNodes[i].tx = pts[i].tx;
    salvageNodes[i].tz = pts[i].tz;
  }
}

function paintCliffMesa(
  cx,
  cz,
  radius,
  height,
  biomes,
  heights,
  walkGrid,
  buildGrid,
  seed,
  spawns,
  gridSize = MAP_SIZE
) {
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
        if (biomes[idx] === BIOME.ASPHALT || biomes[idx] === BIOME.CONCRETE) continue;
        biomes[idx] = BIOME.CLIFF;
        heights[idx] = height;
        walkGrid[idx] = 0;
        buildGrid[idx] = 0;
      }
    }
  }
}

function computeRegularSpawns(players, radius = 54, angleOffsetDeg = 135, gridSize = MAP_SIZE) {
  const cx = gridSize * 0.5;
  const cz = gridSize * 0.5;
  const toPoint = (deg) => {
    const rad = (deg * Math.PI) / 180;
    return {
      tx: clamp(Math.round(cx + Math.cos(rad) * radius), 16, gridSize - 17),
      tz: clamp(Math.round(cz + Math.sin(rad) * radius), 16, gridSize - 17),
    };
  };
  if (players === 2) {
    return [toPoint(angleOffsetDeg), toPoint(angleOffsetDeg + 180)];
  }
  if (players === 3) {
    return [toPoint(angleOffsetDeg), toPoint(angleOffsetDeg + 120), toPoint(angleOffsetDeg + 240)];
  }
  if (players === 4) {
    return [
      toPoint(angleOffsetDeg),
      toPoint(angleOffsetDeg + 180),
      toPoint(angleOffsetDeg + 90),
      toPoint(angleOffsetDeg + 270),
    ];
  }
  // 6 players: opposite pairs so Slot 0 vs Slot 1 is always symmetric
  return [
    toPoint(angleOffsetDeg),
    toPoint(angleOffsetDeg + 180),
    toPoint(angleOffsetDeg + 60),
    toPoint(angleOffsetDeg + 240),
    toPoint(angleOffsetDeg + 120),
    toPoint(angleOffsetDeg + 300),
  ];
}

function computeStarterClusters(spawns, gridSize = MAP_SIZE) {
  const cx = gridSize * 0.5;
  const cz = gridSize * 0.5;
  const scale = gridSize / LEGACY_GEN_SIZE;
  return spawns.map((s) => {
    const dx = cx - s.tx;
    const dz = cz - s.tz;
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    const px = -uz;
    const pz = ux;
    return {
      tx: clamp(Math.round(s.tx + ux * (14.5 * scale) + px * (6.5 * scale)), 8, gridSize - 9),
      tz: clamp(Math.round(s.tz + uz * (14.5 * scale) + pz * (6.5 * scale)), 8, gridSize - 9),
    };
  });
}

function ensureCrystalPocketWalkable(
  cx,
  cz,
  radius,
  biomes,
  heights,
  walkGrid,
  buildGrid,
  spawns,
  targetHeight = 0.15
) {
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
function paintRollingHills(heights, biomes, seed, opts = {}, gridSize = MAP_SIZE) {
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
function paintTerracedPlateau(
  cx,
  cz,
  rx,
  rz,
  plateauHeight,
  biomes,
  heights,
  walkGrid,
  buildGrid,
  seed,
  spawns,
  opts = {},
  gridSize = MAP_SIZE
) {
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
function paintSwitchbackRamp(
  waypoints,
  halfWidth,
  hStart,
  hEnd,
  biomes,
  heights,
  walkGrid,
  buildGrid,
  gridSize = MAP_SIZE
) {
  if (!Array.isArray(waypoints) || waypoints.length < 2) return;
  const segLens = [];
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
function paintWaterStream(
  points,
  waterRadius,
  bankRadius,
  biomes,
  heights,
  moisture,
  walkGrid,
  buildGrid,
  seed,
  gridSize = MAP_SIZE
) {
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
function paintWaterBay(cx, cz, rx, rz, biomes, heights, moisture, walkGrid, buildGrid, seed, gridSize = MAP_SIZE) {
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
function paintFordCrossing(
  ax,
  az,
  bx,
  bz,
  halfWidth,
  biomes,
  heights,
  moisture,
  walkGrid,
  buildGrid,
  depth = -0.22,
  gridSize = MAP_SIZE
) {
  const minX = Math.max(2, Math.floor(Math.min(ax, bx) - halfWidth - 1));
  const maxX = Math.min(gridSize - 3, Math.ceil(Math.max(ax, bx) + halfWidth + 1));
  const minZ = Math.max(2, Math.floor(Math.min(az, bz) - halfWidth - 1));
  const maxZ = Math.min(gridSize - 3, Math.ceil(Math.max(az, bz) + halfWidth + 1));
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if (distToSegment(tx, tz, ax, az, bx, bz) <= halfWidth) {
        const idx = tz * gridSize + tx;
        if (biomes[idx] === BIOME.ASPHALT || biomes[idx] === BIOME.CONCRETE || biomes[idx] === BIOME.RAMP) continue;
        biomes[idx] = BIOME.FORD;
        heights[idx] = depth;
        moisture[idx] = Math.max(moisture[idx], 0.9);
        walkGrid[idx] = 1;
        buildGrid[idx] = 0;
      }
    }
  }
}

function paintSeepStream(
  points,
  seepRadius,
  marshRadius,
  biomes,
  heights,
  moisture,
  walkGrid,
  buildGrid,
  seed,
  gridSize = MAP_SIZE
) {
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

function stampSalvagePad(node, biomes, heights, walkGrid, buildGrid) {
  const { tx: cx, tz: cz } = node;
  const h = heights[cz * MAP_SIZE + cx] > -0.2 ? heights[cz * MAP_SIZE + cx] : 0.2;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      const tx = cx + dx;
      const tz = cz + dz;
      if (tx < 1 || tx >= MAP_SIZE - 1 || tz < 1 || tz >= MAP_SIZE - 1) continue;
      const idx = tz * MAP_SIZE + tx;
      if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) {
        biomes[idx] = BIOME.ASPHALT;
        heights[idx] = h;
      } else if (biomes[idx] === BIOME.CLIFF || biomes[idx] === BIOME.SEEP || biomes[idx] === BIOME.WATER) {
        biomes[idx] = BIOME.DIRT;
        heights[idx] = h;
      }
      walkGrid[idx] = 1;
      buildGrid[idx] = 0;
    }
  }
}

function buildCornerHeights(heights) {
  const stride = MAP_SIZE + 1;
  const corners = new Float32Array(stride * stride);
  for (let gz = 0; gz <= MAP_SIZE; gz++) {
    for (let gx = 0; gx <= MAP_SIZE; gx++) {
      let sum = 0;
      let count = 0;
      for (let dz = -1; dz <= 0; dz++) {
        for (let dx = -1; dx <= 0; dx++) {
          const tx = gx + dx;
          const tz = gz + dz;
          if (tx >= 0 && tx < MAP_SIZE && tz >= 0 && tz < MAP_SIZE) {
            sum += heights[tz * MAP_SIZE + tx];
            count++;
          }
        }
      }
      corners[gz * stride + gx] = count > 0 ? sum / count : 0;
    }
  }
  return corners;
}

function seedCluster(crystals, usedSet, map, cx, cz, radius, variant, baseAmount, rng, opts = {}) {
  const targetTiles = Number.isFinite(opts.targetTiles) ? Math.max(1, Math.round(opts.targetTiles)) : null;
  const starfireCore = Number.isFinite(opts.starfireCore) ? Math.max(0, Math.round(opts.starfireCore)) : 0;
  const searchRadius = targetTiles ? Math.max(radius, 3.6) : radius;
  const minX = Math.max(2, Math.floor(cx - searchRadius));
  const maxX = Math.min(MAP_SIZE - 3, Math.ceil(cx + searchRadius));
  const minZ = Math.max(2, Math.floor(cz - searchRadius));
  const maxZ = Math.min(MAP_SIZE - 3, Math.ceil(cz + searchRadius));

  if (targetTiles) {
    const candidates = [];
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const idx = tz * MAP_SIZE + tx;
        if (usedSet.has(idx)) continue;
        if (map.walkGrid[idx] !== 1) continue;
        const b = map.biomes[idx];
        if (b === BIOME.CONCRETE || b === BIOME.ASPHALT || b === BIOME.WATER || b === BIOME.FORD || b === BIOME.RAMP)
          continue;
        const d = Math.hypot(tx - cx, tz - cz);
        if (d > searchRadius) continue;
        candidates.push({ tx, tz, idx, d, sortKey: d + rng.range(-0.35, 0.35) });
      }
    }
    candidates.sort((a, b) => a.sortKey - b.sortKey);
    const chosen = candidates.slice(0, targetTiles);
    for (let i = 0; i < chosen.length; i++) {
      const c = chosen[i];
      usedSet.add(c.idx);
      const tileVar = i < starfireCore ? 3 : variant;
      const falloff = 1 - Math.min(1, c.d / (searchRadius + 0.5));
      const amt = Math.round(clamp(baseAmount * (0.82 + 0.24 * falloff + rng.range(-0.08, 0.12)), 48, 96));
      crystals.push({ tx: c.tx, tz: c.tz, amount: amt, variant: tileVar });
    }
    return chosen.length;
  }

  let count = 0;
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const idx = tz * MAP_SIZE + tx;
      if (usedSet.has(idx)) continue;
      if (map.walkGrid[idx] !== 1) continue;
      const b = map.biomes[idx];
      if (b === BIOME.CONCRETE || b === BIOME.ASPHALT || b === BIOME.WATER || b === BIOME.FORD || b === BIOME.RAMP)
        continue;
      const d = Math.hypot(tx - cx, tz - cz);
      if (d > radius) continue;
      const prob = smoothstep(radius + 0.3, 0.3, d);
      if (rng.next() < prob * 0.85) {
        usedSet.add(idx);
        const tileVar = count < starfireCore && d <= 1.25 ? 3 : variant;
        const amt = Math.round(
          clamp(baseAmount * (0.45 + 0.55 * (1 - d / (radius + 0.5)) + rng.range(-0.15, 0.2)), 18, 95)
        );
        crystals.push({ tx, tz, amount: amt, variant: tileVar });
        count++;
      }
    }
  }
  return count;
}

function populateScrapFields(map, spawns, starterClusters, seepNodes, salvageNodes, usedSet, rng, contestedCount = 4) {
  const { biomes, heights, walkGrid, buildGrid } = map;
  const scrapFields = [];
  let nextId = 1;

  const isTileClearForScrap = (tx, tz, minClearRadius = 2) => {
    if (tx < 6 || tx >= MAP_SIZE - 6 || tz < 6 || tz >= MAP_SIZE - 6) return false;
    const idx = tz * MAP_SIZE + tx;
    if (walkGrid[idx] !== 1) return false;
    const b = biomes[idx];
    if (
      b === BIOME.CONCRETE ||
      b === BIOME.ASPHALT ||
      b === BIOME.WATER ||
      b === BIOME.SEEP ||
      b === BIOME.CLIFF ||
      b === BIOME.FORD ||
      b === BIOME.RAMP
    ) {
      return false;
    }
    if (usedSet.has(idx)) return false;
    for (let i = 0; i < spawns.length; i++) {
      const sb = getSpawnZoneBounds(spawns[i]);
      if (tx >= sb.minX - 1 && tx <= sb.maxX + 1 && tz >= sb.minZ - 1 && tz <= sb.maxZ + 1) {
        return false;
      }
    }
    for (let i = 0; i < salvageNodes.length; i++) {
      if (Math.hypot(tx - salvageNodes[i].tx, tz - salvageNodes[i].tz) < 5.5) return false;
    }
    for (let i = 0; i < seepNodes.length; i++) {
      if (Math.hypot(tx - seepNodes[i].tx, tz - seepNodes[i].tz) < 6.0) return false;
    }
    for (let i = 0; i < starterClusters.length; i++) {
      if (Math.hypot(tx - starterClusters[i].tx, tz - starterClusters[i].tz) < 6.5) return false;
    }
    for (let i = 0; i < scrapFields.length; i++) {
      if (Math.hypot(tx - scrapFields[i].tx, tz - scrapFields[i].tz) < 8.0) return false;
    }
    for (let dz = -minClearRadius; dz <= minClearRadius; dz++) {
      for (let dx = -minClearRadius; dx <= minClearRadius; dx++) {
        const ntx = tx + dx;
        const ntz = tz + dz;
        if (ntx < 2 || ntx >= MAP_SIZE - 2 || ntz < 2 || ntz >= MAP_SIZE - 2) return false;
        const nIdx = ntz * MAP_SIZE + ntx;
        if (usedSet.has(nIdx)) return false;
        const nb = biomes[nIdx];
        if (nb === BIOME.WATER || nb === BIOME.SEEP) return false;
      }
    }
    return true;
  };

  const reserveScrapSpot = (tx, tz, amount, isStarter) => {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const ntx = tx + dx;
        const ntz = tz + dz;
        if (ntx < 2 || ntx >= MAP_SIZE - 2 || ntz < 2 || ntz >= MAP_SIZE - 2) continue;
        const nIdx = ntz * MAP_SIZE + ntx;
        if (biomes[nIdx] === BIOME.CLIFF || biomes[nIdx] === BIOME.SEEP || biomes[nIdx] === BIOME.WATER) {
          biomes[nIdx] = BIOME.DIRT;
          heights[nIdx] = Math.max(0.12, heights[tz * MAP_SIZE + tx] || 0.16);
        }
        walkGrid[nIdx] = 1;
        if (!isInsideSpawnBuildZone(ntx, ntz, spawns)) {
          buildGrid[nIdx] = 0;
        }
      }
    }
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const ntx = tx + dx;
        const ntz = tz + dz;
        if (ntx >= 0 && ntx < MAP_SIZE && ntz >= 0 && ntz < MAP_SIZE) {
          usedSet.add(ntz * MAP_SIZE + ntx);
        }
      }
    }
    const w = map.tileToWorld(tx, tz);
    scrapFields.push({
      id: nextId++,
      tx,
      tz,
      x: w.x,
      y: map.getHeightAtWorld(w.x, w.z),
      z: w.z,
      amount,
      maxAmount: amount,
      isStarter,
    });
  };

  // 1. Starter scrap deposit per spawn (1400 Alloy, close to base pad)
  const cxMid = MAP_SIZE * 0.5;
  const czMid = MAP_SIZE * 0.5;
  for (let i = 0; i < spawns.length; i++) {
    const sp = spawns[i];
    const cl = starterClusters[i];
    const baseAng = cl
      ? Math.atan2(cl.tz - sp.tz, cl.tx - sp.tx) + Math.PI * 0.65
      : Math.atan2(czMid - sp.tz, cxMid - sp.tx) - Math.PI * 0.55;
    let chosen = null;
    for (let r = 12; r <= 22 && !chosen; r++) {
      for (let step = 0; step < 16 && !chosen; step++) {
        const angOff = (step % 2 === 0 ? 1 : -1) * Math.ceil(step / 2) * 0.22;
        const ang = baseAng + angOff;
        const tx = clamp(Math.round(sp.tx + Math.cos(ang) * r), 6, MAP_SIZE - 7);
        const tz = clamp(Math.round(sp.tz + Math.sin(ang) * r), 6, MAP_SIZE - 7);
        if (isTileClearForScrap(tx, tz, 1)) {
          chosen = { tx, tz };
        }
      }
    }
    if (!chosen) {
      for (let r = 12; r <= 24 && !chosen; r++) {
        for (let dz = -r; dz <= r && !chosen; dz += 2) {
          for (let dx = -r; dx <= r && !chosen; dx += 2) {
            const tx = clamp(sp.tx + dx, 6, MAP_SIZE - 7);
            const tz = clamp(sp.tz + dz, 6, MAP_SIZE - 7);
            if (isTileClearForScrap(tx, tz, 0)) chosen = { tx, tz };
          }
        }
      }
    }
    if (chosen) {
      reserveScrapSpot(chosen.tx, chosen.tz, 1400, true);
    }
  }

  // 2. 4-6 contested mid-map salvage yards (3200 Alloy each, stratified spread)
  const targetContested = clamp(Math.round(contestedCount), 4, 6);
  const avoidPoints = [
    ...seepNodes.map((n) => ({ tx: n.tx, tz: n.tz, r: 7.0 })),
    ...salvageNodes.map((n) => ({ tx: n.tx, tz: n.tz, r: 7.0 })),
    ...starterClusters.map((c) => ({ tx: c.tx, tz: c.tz, r: 10.0 })),
    ...scrapFields.map((sf) => ({ tx: sf.tx, tz: sf.tz, r: 14.0 })),
  ];
  const scattered = scatterSectorPoints({
    rng,
    count: targetContested,
    spawns,
    walkGrid,
    biomes,
    heights,
    avoidPoints,
    minPeerDist: 30,
    minSpawnDist: 24,
    requireFlat: false,
    avoidAsphalt: true,
    avoidMarsh: true,
    usedCrystalSet: usedSet,
    gridSize: MAP_SIZE,
  });
  for (let i = 0; i < scattered.length; i++) {
    reserveScrapSpot(scattered[i].tx, scattered[i].tz, 3200, false);
  }
  // Ensure at least 4 contested scrap yards even on constrained island maps
  let contestedNow = scrapFields.filter((s) => !s.isStarter).length;
  for (let attempt = 0; attempt < 160 && contestedNow < 4; attempt++) {
    const tx = rng.int(16, MAP_SIZE - 17);
    const tz = rng.int(16, MAP_SIZE - 17);
    if (minDistToSpawns(tx, tz, spawns) < 22) continue;
    if (!isTileClearForScrap(tx, tz, 1)) continue;
    reserveScrapSpot(tx, tz, 3200, false);
    contestedNow++;
  }

  map.scrapFields = scrapFields;
  return scrapFields;
}

export function getSpawnZoneBounds(spawn) {
  const minX = clamp(spawn.tx - 10, 2, MAP_SIZE - 3);
  const maxX = clamp(spawn.tx + 10, 2, MAP_SIZE - 3);
  const minZ = clamp(spawn.tz - 10, 2, MAP_SIZE - 3);
  const maxZ = clamp(spawn.tz + 10, 2, MAP_SIZE - 3);
  return { minX, maxX, minZ, maxZ };
}

function isInsideSpawnBuildZone(tx, tz, spawns) {
  for (let i = 0; i < spawns.length; i++) {
    const b = getSpawnZoneBounds(spawns[i]);
    if (tx >= b.minX && tx <= b.maxX && tz >= b.minZ && tz <= b.maxZ) return true;
  }
  return false;
}

function stampBaseZones(spawns, biomes, heights, walkGrid, buildGrid, moisture, baseHeight) {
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

function upsampleTerrainToMapSize(srcSize, dstSize, src, dst) {
  if (srcSize === dstSize) {
    dst.heights.set(src.heights);
    dst.biomes.set(src.biomes);
    dst.moisture.set(src.moisture);
    dst.walkGrid.set(src.walkGrid);
    dst.buildGrid.set(src.buildGrid);
    return;
  }

  const ratio = srcSize / dstSize;
  const isNavPath = (b) => b === BIOME.ASPHALT || b === BIOME.RAMP || b === BIOME.FORD;
  const isWaterOrSeep = (b) => b === BIOME.WATER || b === BIOME.SEEP;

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
        const ok = (k) => dst.walkGrid[k] === 1 && dst.biomes[k] !== BIOME.CLIFF && !isWaterOrSeep(dst.biomes[k]);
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

function ensureMapConnectivity(map) {
  const { spawns, biomes, walkGrid, heights } = map;
  if (!Array.isArray(spawns) || spawns.length < 2) return;
  const size = map.size || MAP_SIZE;
  const N = size * size;
  const visited = new Uint8Array(N);
  const isPassable = (idx) => {
    if (walkGrid[idx] !== 1) return false;
    const b = biomes[idx];
    return b !== BIOME.CLIFF && b !== BIOME.SEEP && b !== BIOME.WATER;
  };
  const canStep = (aIdx, bIdx) => {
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

  // If any spawn is disconnected due to a subtle bridgehead gap, carve a crisp asphalt causeway from that spawn toward map center
  const midX = size * 0.5;
  const midZ = size * 0.5;
  for (let i = 1; i < spawns.length; i++) {
    const s = spawns[i];
    if (visited[s.tz * size + s.tx]) continue;
    paintAsphaltPolyline(
      [
        [s.tx, s.tz],
        [midX, midZ],
      ],
      1.45,
      biomes,
      heights,
      walkGrid,
      map.buildGrid,
      0.24,
      size
    );
  }
}

function hasAdjacentBiome(biomes, tx, tz, targetBiome, radius = 1) {
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx === 0 && dz === 0) continue;
      const nx = tx + dx;
      const nz = tz + dz;
      if (nx < 0 || nx >= MAP_SIZE || nz < 0 || nz >= MAP_SIZE) continue;
      if (biomes[nz * MAP_SIZE + nx] === targetBiome) return true;
    }
  }
  return false;
}

function minDistToSpawns(tx, tz, spawns) {
  let m = Infinity;
  for (let i = 0; i < spawns.length; i++) {
    const d = Math.hypot(tx - spawns[i].tx, tz - spawns[i].tz);
    if (d < m) m = d;
  }
  return m;
}

function generateUrbanDistricts(map, rng, densityMult = 0.8) {
  const { biomes, walkGrid, moisture, spawns, salvageNodes } = map;
  const isSparse = densityMult < 0.65;

  const megacityCount = isSparse ? 2 : map.theme === 'megacity' ? 4 : 3;
  const industrialCount = isSparse ? 2 : map.theme === 'wasteland' || map.theme === 'voltaic_caldera' ? 4 : 3;
  const bioCivicCount = isSparse ? 2 : map.theme === 'acid_marsh' || map.theme === 'megacity' ? 3 : 2;

  const specs = [];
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

  const districts = [];
  const halfMap = MAP_SIZE * 0.5;
  const isBlockedTerrain = (b) => b === BIOME.WATER || b === BIOME.SEEP || b === BIOME.CLIFF || b === BIOME.CONCRETE;

  const placeDistrict = (spec, minWalkRatio, minGap, relaxSpawnKeepout = false) => {
    const { kind, radius, label } = spec;
    const margin = Math.max(18, radius + 4);
    const spawnKeepout = radius + (relaxSpawnKeepout ? 9 : 12);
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

function populateRichProps(map, usedCrystals, rng, propOpts = {}) {
  const { biomes, walkGrid, spawns, salvageNodes, props } = map;
  const densityMult = propOpts.densityMult ?? 0.8;
  const allowSparseDry = !!propOpts.allowSparseDry;
  const isLegacy2P = LEGACY_2P_MAPS.has(map.id) && densityMult >= 0.72 && !map.isProcedural;
  const scaleCount = (n) => Math.max(2, Math.round(n * densityMult));
  const maxPropCap = densityMult < 0.65 ? 2300 : densityMult > 0.95 ? 4500 : 4100;
  const occupied = new Set();
  const propTileMap = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const crystalBuildingClearance = new Uint8Array(MAP_SIZE * MAP_SIZE);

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
  const anchorClearSet = new Set();
  const markAnchorRadius = (targetSet, list, r) => {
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

  const canPlaceProp = (tx, tz, allowImpassable = false, allowSeep = false, allowNearCrystal = false) => {
    if (tx < 2 || tx >= MAP_SIZE - 2 || tz < 2 || tz >= MAP_SIZE - 2) return false;
    const idx = tz * MAP_SIZE + tx;
    if (occupied.has(idx)) return false;
    if (usedCrystals.has(idx)) return false;
    if (!allowNearCrystal && crystalBuildingClearance[idx]) return false;
    if (isInsideSpawnBuildZone(tx, tz, spawns)) return false;
    const b = biomes[idx];
    if (b === BIOME.ASPHALT || b === BIOME.CONCRETE || b === BIOME.WATER || b === BIOME.FORD || b === BIOME.RAMP)
      return false;
    if (!allowSeep && b === BIOME.SEEP) return false;
    if (!allowImpassable && walkGrid[idx] !== 1) return false;
    return true;
  };

  // Spatial hash for fast O(1) distance queries across props
  const cellSize = 10;
  const propBuckets = new Map();
  const bucketKey = (cx, cz) => ((cx + 128) << 10) | (cz + 128);

  const COLORED_URBAN_TYPES = new Set([
    'megaTower',
    'cyberSpire',
    'habBlock',
    'arcologyBlock',
    'megaplexBlock',
    'skylineCitadel',
    'urbanCanopyBlock',
    'industrialComplex',
    'holoBillboard',
    'neonSign',
    'pyramidZiggurat',
    'hexArcology',
    'neonShantyStack',
    'dataMonolith',
    'domeConservatory',
    'vertSignTower',
    'refinerySiloBlock',
    'cantileverPlaza',
    'commsRelayTower',
    'transitArcade',
    'neoPagoda',
    'holoMall',
    'skybridgeTwin',
    'ramenArcade',
    'corpPyramid',
    'neonBillboardStack',
    'monorailGantry',
    'serverVault',
    'cyberFence',
    'streetLamp',
    'parkedCar',
    // Wave 4 urban/infrastructure/bio-civic props
    'coolingTowerTwin',
    'solarConcentrator',
    'plasmaSubstation',
    'desalinationPlant',
    'wasteIncinerator',
    'cryoStorageSpheres',
    'scrapRecyclerYard',
    'cargoContainerYard',
    'orbitalRailTerminal',
    'droneHangarBay',
    'automatedDockCrane',
    'neonFuelDepot',
    'highwayCloverleaf',
    'freightSiloRow',
    'hydroponicFarm',
    'botanicalBiodome',
    'verticalGreenhouse',
    'sewageTreatmentBasin',
    'waterTankGantry',
    'civicArenaDome',
    'nightMarketBazaar',
    'holoMonument',
    'modularClinicBlock',
    'civicCourthousePlaza',
    'radarDishArray',
    'cyberParkFountain',
    'transitHubPavilion',
    'solarMarketCanopy',
    // Wave 5 Neon Monolith illuminated city buildings
    'neonCapsuleHotel',
    'monorailStation',
    'skyGardenTerrace',
    'synthBroadcastSpire',
    'holoArcadePlaza',
    'orbitalLiftAnchor',
    'substationRelayTower',
    'cyberBazaarPavilion',
  ]);
  const STREET_FURNITURE_TYPES = new Set(['cyberFence', 'streetLamp', 'parkedCar']);

  // Generate 5-8 condensed functional urban districts and store on map.urbanDistricts
  const districts = generateUrbanDistricts(map, rng, densityMult);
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
  const getCardinalRoadYaw = (kind, tx, tz) => {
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

  const addProp = (type, tx, tz, scaleMin, scaleMax, yawOverride = null) => {
    const idx = tz * MAP_SIZE + tx;
    occupied.add(idx);
    propTileMap[idx] = 1;
    const { x, z } = map.tileToWorld(tx, tz);
    const wx = clamp(x + rng.range(-0.32, 0.32), 2.5, WORLD_SIZE - 2.5);
    const wz = clamp(z + rng.range(-0.32, 0.32), 2.5, WORLD_SIZE - 2.5);
    const wy = map.getHeightAtWorld(wx, wz);
    const dIdx = districtTileIndex[idx];
    const districtBias =
      dIdx >= 0 ? (dIdx * 3 + Math.floor(tx / 32)) % 10 : (Math.floor(tx / 24) * 3 + Math.floor(tz / 24)) % 10;
    const colorStyle = COLORED_URBAN_TYPES.has(type)
      ? rng.next() < (dIdx >= 0 ? 0.62 : 0.42)
        ? districtBias
        : rng.int(0, 9)
      : -1;
    const prop = {
      type,
      x: wx,
      y: wy,
      z: wz,
      yaw: yawOverride !== null ? yawOverride : rng.range(0, Math.PI * 2),
      scale: rng.range(scaleMin, scaleMax),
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

  const outerRidgeTiles = [];
  const cliffSlopeTiles = [];
  const cliffRimTiles = [];
  const riverbankTiles = [];
  const marshTiles = [];
  const seepTiles = [];
  const curbTiles = [];
  const roadsideTiles = [];
  const baseRimTiles = [];
  const dirtScatterTiles = [];

  const districtTileBuckets = districts.map(() => ({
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
      const adjAsphalt = hasAdjacentBiome(biomes, tx, tz, BIOME.ASPHALT, 1);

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
      const nearCliff = hasAdjacentBiome(biomes, tx, tz, BIOME.CLIFF, 2);
      const nearSeep =
        hasAdjacentBiome(biomes, tx, tz, BIOME.SEEP, 2) || hasAdjacentBiome(biomes, tx, tz, BIOME.WATER, 2);
      const nearMarsh = hasAdjacentBiome(biomes, tx, tz, BIOME.MARSH, 2);
      const nearAsphalt = adjAsphalt || hasAdjacentBiome(biomes, tx, tz, BIOME.ASPHALT, 2);
      const nearConcrete = hasAdjacentBiome(biomes, tx, tz, BIOME.CONCRETE, 4);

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

  const shuffle = (arr) => {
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

  const farEnough = (type, tx, tz, minDist) => {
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
  const isTacticalAvenue = (tx, tz) => (tx + 10) % 20 < 2 || (tz + 10) % 20 < 2;

  // District architectural catalogs (functional zoning: skyscrapers strictly inside megacity_core!)
  const MEGA_TOWERS = [
    'megaTower',
    'cyberSpire',
    'skylineCitadel',
    'corpPyramid',
    'skybridgeTwin',
    'pyramidZiggurat',
    'hexArcology',
    'vertSignTower',
    'dataMonolith',
    'neoPagoda',
    'holoMall',
    'cantileverPlaza',
    'neonCapsuleHotel',
    'synthBroadcastSpire',
    'orbitalLiftAnchor',
  ];
  const MEGA_MID_BLOCKS = [
    'arcologyBlock',
    'megaplexBlock',
    'urbanCanopyBlock',
    'habBlock',
    'neonShantyStack',
    'serverVault',
    'commsRelayTower',
    'transitArcade',
    'ramenArcade',
    'monorailGantry',
    'skyGardenTerrace',
    'monorailStation',
  ];
  const MEGA_PLAZA_LANDMARKS = [
    'orbitalRailTerminal',
    'civicArenaDome',
    'nightMarketBazaar',
    'holoMonument',
    'transitHubPavilion',
    'holoArcadePlaza',
    'cyberBazaarPavilion',
  ];
  const MEGA_STREET_ACCENTS = [
    'streetLamp',
    'streetLamp',
    'parkedCar',
    'cyberFence',
    'neonBillboardStack',
    'holoBillboard',
    'neonSign',
  ];

  const INDUSTRIAL_PROPS = [
    'coolingTowerTwin',
    'cargoContainerYard',
    'plasmaSubstation',
    'desalinationPlant',
    'wasteIncinerator',
    'cryoStorageSpheres',
    'scrapRecyclerYard',
    'automatedDockCrane',
    'neonFuelDepot',
    'freightSiloRow',
    'droneHangarBay',
    'refinerySiloBlock',
    'industrialComplex',
    'substationRelayTower',
    'orbitalLiftAnchor',
    'monorailStation',
  ];
  const INDUSTRIAL_ACCENTS = ['pipeBridge', 'cyberCrateCluster', 'streetLamp', 'cyberFence', 'parkedCar'];

  const BIO_CIVIC_PROPS = [
    'hydroponicFarm',
    'botanicalBiodome',
    'verticalGreenhouse',
    'solarConcentrator',
    'waterTankGantry',
    'sewageTreatmentBasin',
    'modularClinicBlock',
    'civicCourthousePlaza',
    'cyberParkFountain',
    'solarMarketCanopy',
    'domeConservatory',
    'skyGardenTerrace',
    'treeCluster',
    'bushMoss',
  ];
  const BIO_CIVIC_ACCENTS = [
    'sporeFern',
    'nightMarketBazaar',
    'holoArcadePlaza',
    'cyberBazaarPavilion',
    'holoMonument',
    'transitHubPavilion',
    'streetLamp',
    'cyberFence',
  ];

  // 1. Seed condensed district signature cores & ensure functional diversity inside every district
  const seedFromDistrictList = (bucket, typeList, minDist, minScale, maxScale, allowImpassable = false) => {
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
        const yaw = isFurn ? getCardinalRoadYaw(kind, tx, tz) : null;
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
  const hasPropInBox = (x0, z0, x1, z1) => {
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

  const pickDistrictProp = (district, tx, tz) => {
    const distRatio = Math.hypot(tx - district.cx, tz - district.cz) / Math.max(1, district.radius);
    const adjAsphalt = hasAdjacentBiome(biomes, tx, tz, BIOME.ASPHALT, 1);
    const roll = rng.next();

    if (district.kind === 'megacity_core') {
      if (adjAsphalt && roll < 0.24) {
        const fk = MEGA_STREET_ACCENTS[rng.int(0, MEGA_STREET_ACCENTS.length - 1)];
        const isFurn = STREET_FURNITURE_TYPES.has(fk);
        return { kind: fk, minS: 0.92, maxS: 1.18, yaw: isFurn ? getCardinalRoadYaw(fk, tx, tz) : null };
      }
      if (distRatio < 0.56) {
        if (roll < 0.16) {
          const pk = MEGA_PLAZA_LANDMARKS[rng.int(0, MEGA_PLAZA_LANDMARKS.length - 1)];
          return { kind: pk, minS: 1.02, maxS: 1.34, yaw: null };
        }
        const tk = MEGA_TOWERS[rng.int(0, MEGA_TOWERS.length - 1)];
        return { kind: tk, minS: 1.06, maxS: 1.56, yaw: null };
      }
      if (roll < 0.52) {
        const tk = MEGA_TOWERS[rng.int(0, MEGA_TOWERS.length - 1)];
        return { kind: tk, minS: 0.98, maxS: 1.44, yaw: null };
      }
      const mk = MEGA_MID_BLOCKS[rng.int(0, MEGA_MID_BLOCKS.length - 1)];
      return { kind: mk, minS: 0.96, maxS: 1.38, yaw: null };
    }

    if (district.kind === 'industrial_hub') {
      if (adjAsphalt && roll < 0.2) {
        const fk = ['streetLamp', 'cyberFence', 'parkedCar'][rng.int(0, 2)];
        return { kind: fk, minS: 0.92, maxS: 1.14, yaw: getCardinalRoadYaw(fk, tx, tz) };
      }
      if (roll < 0.85) {
        const ik = INDUSTRIAL_PROPS[rng.int(0, INDUSTRIAL_PROPS.length - 1)];
        return { kind: ik, minS: 0.96, maxS: 1.36, yaw: null };
      }
      const ak = INDUSTRIAL_ACCENTS[rng.int(0, INDUSTRIAL_ACCENTS.length - 1)];
      const isFurn = STREET_FURNITURE_TYPES.has(ak);
      return { kind: ak, minS: 0.92, maxS: 1.24, yaw: isFurn ? getCardinalRoadYaw(ak, tx, tz) : null };
    }

    // bio_civic
    if (adjAsphalt && roll < 0.18) {
      const fk = ['streetLamp', 'cyberFence', 'solarMarketCanopy', 'transitHubPavilion'][rng.int(0, 3)];
      const isFurn = STREET_FURNITURE_TYPES.has(fk);
      return { kind: fk, minS: 0.92, maxS: 1.18, yaw: isFurn ? getCardinalRoadYaw(fk, tx, tz) : null };
    }
    if (roll < 0.84) {
      const bk = BIO_CIVIC_PROPS[rng.int(0, BIO_CIVIC_PROPS.length - 1)];
      return { kind: bk, minS: 0.94, maxS: 1.36, yaw: null };
    }
    const ak = BIO_CIVIC_ACCENTS[rng.int(0, BIO_CIVIC_ACCENTS.length - 1)];
    const isFurn = STREET_FURNITURE_TYPES.has(ak);
    return { kind: ak, minS: 0.92, maxS: 1.22, yaw: isFurn ? getCardinalRoadYaw(ak, tx, tz) : null };
  };

  const districtBudget = Math.min(
    Math.round(maxPropCap * 0.67),
    densityMult < 0.65 ? 1450 : densityMult > 0.95 ? 3050 : 2750
  );

  const lotStride = densityMult < 0.65 ? 3 : 2;
  const lotMinDist = densityMult < 0.65 ? 3.2 : densityMult > 0.95 ? 1.98 : 2.15;
  const lotCoords = [];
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

  const span = lotStride - 1;
  for (let i = 0; i < lotCoords.length && props.length < districtBudget; i++) {
    const [gx, gz, di] = lotCoords[i];
    if (hasPropInBox(gx, gz, gx + span, gz + span)) continue;

    const cands = [];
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
  if (props.length < districtBudget) {
    const tightMinDist = densityMult < 0.65 ? 2.65 : 1.95;
    for (let di = 0; di < districts.length && props.length < districtBudget; di++) {
      const tiles = districtTileBuckets[di].allTiles;
      for (let i = 0; i < tiles.length && props.length < districtBudget; i++) {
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
    kind,
    pools,
    targetCount,
    minDist,
    minScale,
    maxScale,
    allowImpassable = false,
    allowNearCrystal = false
  ) => {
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

  // Enriched roadside hardware & highway structures along avenues & base rims (ZERO skyscrapers)
  addFrontierPool('streetLamp', [curbTiles, baseRimTiles, roadsideTiles], 120, 9.0, 0.94, 1.12, false, true);
  addFrontierPool('cyberFence', [curbTiles, baseRimTiles, roadsideTiles], 90, 9.5, 0.94, 1.15, false, true);
  addFrontierPool('parkedCar', [curbTiles, baseRimTiles, roadsideTiles], 78, 10.0, 0.92, 1.12, false, true);
  addFrontierPool('holoBillboard', [baseRimTiles, roadsideTiles, cliffRimTiles], 38, 13.5, 0.95, 1.28, false, false);
  addFrontierPool('neonSign', [baseRimTiles, roadsideTiles, cliffRimTiles], 40, 12.5, 0.95, 1.32, false, false);
  addFrontierPool('highwayCloverleaf', [roadsideTiles, dirtScatterTiles], 22, 20.0, 0.96, 1.24, false, false);
  addFrontierPool(
    'ruinedOverpass',
    [baseRimTiles, roadsideTiles, cliffRimTiles, dirtScatterTiles],
    34,
    14.0,
    0.98,
    1.32,
    false,
    false
  );
  addFrontierPool(
    'pipeBridge',
    [baseRimTiles, roadsideTiles, riverbankTiles, cliffRimTiles],
    36,
    13.5,
    0.95,
    1.32,
    false,
    false
  );

  // Frontier utility & tactical outposts across plains, base perimeters & ridges
  addFrontierPool(
    'solarConcentrator',
    [baseRimTiles, dirtScatterTiles, cliffRimTiles, outerRidgeTiles],
    68,
    10.5,
    0.96,
    1.3,
    false,
    false
  );
  addFrontierPool(
    'radarDishArray',
    [outerRidgeTiles, cliffRimTiles, cliffSlopeTiles, dirtScatterTiles],
    46,
    13.0,
    0.98,
    1.34,
    true,
    false
  );
  addFrontierPool(
    'waterTankGantry',
    [baseRimTiles, riverbankTiles, roadsideTiles, dirtScatterTiles],
    46,
    12.0,
    0.95,
    1.28,
    false,
    false
  );
  addFrontierPool(
    'cyberCrateCluster',
    [baseRimTiles, roadsideTiles, dirtScatterTiles],
    60,
    10.5,
    0.92,
    1.26,
    false,
    false
  );

  // Non-skyscraper cyberpunk infrastructure & civic outskirts (~30% richer frontier around bases & roads)
  const frontierOutskirtSpecs = [
    ['cargoContainerYard', [baseRimTiles, roadsideTiles, dirtScatterTiles], 22, 15.0],
    ['droneHangarBay', [baseRimTiles, roadsideTiles, dirtScatterTiles], 16, 16.5],
    ['plasmaSubstation', [baseRimTiles, roadsideTiles, dirtScatterTiles], 20, 15.0],
    ['neonFuelDepot', [baseRimTiles, roadsideTiles, dirtScatterTiles], 18, 15.5],
    ['coolingTowerTwin', [riverbankTiles, baseRimTiles, dirtScatterTiles], 16, 16.5],
    ['freightSiloRow', [roadsideTiles, baseRimTiles, dirtScatterTiles], 18, 15.5],
    ['hydroponicFarm', [riverbankTiles, baseRimTiles, dirtScatterTiles], 20, 15.0],
    ['botanicalBiodome', [riverbankTiles, cliffRimTiles, dirtScatterTiles], 16, 16.5],
    ['verticalGreenhouse', [baseRimTiles, riverbankTiles, dirtScatterTiles], 16, 16.0],
    ['nightMarketBazaar', [baseRimTiles, roadsideTiles, dirtScatterTiles], 16, 16.5],
    ['modularClinicBlock', [baseRimTiles, roadsideTiles, dirtScatterTiles], 14, 17.0],
    ['transitHubPavilion', [curbTiles, roadsideTiles, baseRimTiles], 16, 16.0],
    ['solarMarketCanopy', [baseRimTiles, roadsideTiles, dirtScatterTiles], 18, 15.5],
    ['cyberParkFountain', [baseRimTiles, roadsideTiles, dirtScatterTiles], 14, 17.5],
    ['holoMonument', [baseRimTiles, cliffRimTiles, roadsideTiles], 14, 18.0],
    ['neonCapsuleHotel', [curbTiles, roadsideTiles, baseRimTiles], 14, 16.5],
    ['monorailStation', [roadsideTiles, curbTiles, baseRimTiles], 12, 17.5],
    ['skyGardenTerrace', [riverbankTiles, baseRimTiles, cliffRimTiles], 12, 17.5],
    ['synthBroadcastSpire', [cliffRimTiles, outerRidgeTiles, baseRimTiles], 14, 17.0],
    ['holoArcadePlaza', [curbTiles, roadsideTiles, baseRimTiles], 14, 16.5],
    ['orbitalLiftAnchor', [cliffRimTiles, baseRimTiles, dirtScatterTiles], 10, 18.5],
    ['substationRelayTower', [roadsideTiles, baseRimTiles, dirtScatterTiles], 16, 15.5],
    ['cyberBazaarPavilion', [curbTiles, roadsideTiles, baseRimTiles], 16, 15.5],
  ];
  for (const [kind, pools, targetCount, minDist] of frontierOutskirtSpecs) {
    addFrontierPool(kind, pools, targetCount, minDist, 0.94, 1.26, false, false);
  }

  // River/chasm islets (acidIslet) & overhead drones (skyDrone)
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
}

function buildBridgeDescriptor(map, id, ax, az, bx, bz, halfWidth = 1.6, preferEnd = 0, usedCrystalSet = null) {
  const { biomes, walkGrid, spawns, salvageNodes } = map;
  const minX = clamp(Math.floor(Math.min(ax, bx) - halfWidth - 1), 2, MAP_SIZE - 3);
  const maxX = clamp(Math.ceil(Math.max(ax, bx) + halfWidth + 1), 2, MAP_SIZE - 3);
  const minZ = clamp(Math.floor(Math.min(az, bz) - halfWidth - 1), 2, MAP_SIZE - 3);
  const maxZ = clamp(Math.ceil(Math.max(az, bz) + halfWidth + 1), 2, MAP_SIZE - 3);

  const tiles = [];
  const tileSet = new Set();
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

  const dx = bx - ax;
  const dz = bz - az;
  const spanLen = Math.hypot(dx, dz) || 1;
  const ux = dx / spanLen;
  const uz = dz / spanLen;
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
  let kioskTx = null;
  let kioskTz = null;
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

  if (kioskTx === null) {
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
    length: Math.max(4, Math.round(spanLen)),
    axis,
    kioskTx,
    kioskTz,
    kioskX: kioskWorld.x,
    kioskZ: kioskWorld.z,
    tiles,
  };
}

function buildMapBridges(map, usedCrystalSet, extraHints = {}) {
  const scale = MAP_SIZE / LEGACY_GEN_SIZE;
  const sc = (v) => Math.round(v * scale);
  const half = MAP_SIZE * 0.5;
  const specs = [];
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
      [sc(45), sc(99), sc(62), sc(82), 1.5 * scale],
      [sc(82), sc(62), sc(99), sc(45), 1.5 * scale]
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
  } else if (map.id === 'procedural' && map.proceduralConfig?.waterLevel && map.proceduralConfig.waterLevel !== 'dry') {
    const midAngles = extraHints.midAngles || [];
    const ringR = 32 * scale;
    const span = 6 * scale;
    for (let i = 0; i < midAngles.length; i++) {
      const ang = midAngles[i];
      const ux = Math.cos(ang);
      const uz = Math.sin(ang);
      const px = -uz;
      const pz = ux;
      const cx = half + ux * ringR;
      const cz = half + uz * ringR;
      specs.push([
        Math.round(cx - px * span),
        Math.round(cz - pz * span),
        Math.round(cx + px * span),
        Math.round(cz + pz * span),
        1.6 * scale,
      ]);
    }
  }

  const bridges = [];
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
      usedCrystalSet
    );
    if (br) bridges.push(br);
  }
  return bridges;
}

function attachExpansionFeatures(map, rng, usedCrystalSet, extraHints = {}) {
  const { biomes, heights, walkGrid, spawns, salvageNodes, seepNodes } = map;
  const scale = MAP_SIZE / LEGACY_GEN_SIZE;
  const sc = (v) => Math.round(v * scale);
  const scPairs = (arr) => arr.map(([x, z, ...rest]) => [sc(x), sc(z), ...rest]);

  const bridges = buildMapBridges(map, usedCrystalSet, extraHints);
  const bridgeTileSet = new Set();
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    for (let j = 0; j < br.tiles.length; j++) {
      bridgeTileSet.add(br.tiles[j].tz * MAP_SIZE + br.tiles[j].tx);
    }
  }

  const placedPoints = [];
  for (let i = 0; i < bridges.length; i++) {
    placedPoints.push({ tx: bridges[i].kioskTx, tz: bridges[i].kioskTz, r: 2.5 });
  }

  const isFlat3x3 = (tx, tz, maxDiff = 0.55) => {
    let minH = Infinity;
    let maxH = -Infinity;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = tx + dx;
        const nz = tz + dz;
        if (nx < 1 || nx >= MAP_SIZE - 1 || nz < 1 || nz >= MAP_SIZE - 1) return false;
        const nIdx = nz * MAP_SIZE + nx;
        if (walkGrid[nIdx] !== 1) return false;
        const h = heights[nIdx];
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
      }
    }
    return maxH - minH <= maxDiff;
  };

  const canUseTile = (tx, tz, opts = {}) => {
    if (tx < 5 || tx > MAP_SIZE - 6 || tz < 5 || tz > MAP_SIZE - 6) return false;
    const idx = tz * MAP_SIZE + tx;
    if (walkGrid[idx] !== 1) return false;
    if (isInsideSpawnBuildZone(tx, tz, spawns)) return false;
    const minSpawnDist = opts.minSpawnDist ?? 13.0;
    if (minDistToSpawns(tx, tz, spawns) < minSpawnDist) return false;
    if (usedCrystalSet && usedCrystalSet.has(idx)) return false;
    if (!opts.allowOnBridge && bridgeTileSet.has(idx)) return false;

    for (let i = 0; i < salvageNodes.length; i++) {
      if (Math.hypot(tx - salvageNodes[i].tx, tz - salvageNodes[i].tz) < 4.5) return false;
    }
    for (let i = 0; i < seepNodes.length; i++) {
      if (Math.hypot(tx - seepNodes[i].tx, tz - seepNodes[i].tz) < 3.6) return false;
    }
    if (opts.requireAsphalt && biomes[idx] !== BIOME.ASPHALT) return false;
    if (opts.avoidAsphalt && biomes[idx] === BIOME.ASPHALT) return false;
    if (opts.avoidMarsh && biomes[idx] === BIOME.MARSH) return false;
    if (biomes[idx] === BIOME.WATER || biomes[idx] === BIOME.SEEP || biomes[idx] === BIOME.CLIFF) return false;
    if (!opts.allowOnFord && biomes[idx] === BIOME.FORD) return false;
    if (!opts.allowOnRamp && biomes[idx] === BIOME.RAMP) return false;
    if (opts.minHeight !== undefined && heights[idx] < opts.minHeight) return false;
    if (opts.requireFlat && !isFlat3x3(tx, tz)) return false;

    const minPeerDist = opts.minPeerDist ?? 5.5;
    for (let i = 0; i < placedPoints.length; i++) {
      const p = placedPoints[i];
      const dReq = Math.max(minPeerDist, p.r || 0);
      if (Math.hypot(tx - p.tx, tz - p.tz) < dReq) return false;
    }
    return true;
  };

  const placeAnchor = (targetTx, targetTz, opts = {}) => {
    const cx = clamp(Math.round(targetTx), 6, MAP_SIZE - 7);
    const cz = clamp(Math.round(targetTz), 6, MAP_SIZE - 7);
    const maxR = opts.maxSearch ?? sc(24);
    const passes = [
      opts,
      { ...opts, avoidAsphalt: false, avoidMarsh: false, requireFlat: false, minHeight: undefined },
      { minSpawnDist: 12.0, minPeerDist: 3.0, allowOnBridge: opts.allowOnBridge },
    ];
    for (let pIdx = 0; pIdx < passes.length; pIdx++) {
      const passOpts = passes[pIdx];
      for (let r = 0; r <= maxR; r++) {
        for (let dz = -r; dz <= r; dz++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
            const tx = cx + dx;
            const tz = cz + dz;
            if (!canUseTile(tx, tz, passOpts)) continue;
            placedPoints.push({ tx, tz, r: opts.reserveRadius ?? 3.5 });
            const w = map.tileToWorld(tx, tz);
            return { tx, tz, x: w.x, z: w.z };
          }
        }
      }
    }
    return null;
  };

  const pCount = spawns.length;
  const cx = Math.round(MAP_SIZE * 0.5);
  const cz = Math.round(MAP_SIZE * 0.5);
  const featRng = new SeededRNG((map.seed ^ 0x9e3779b9) >>> 0);
  const rareUsedRef = { used: false };
  const avoidList = [
    ...salvageNodes.map((n) => ({ tx: n.tx, tz: n.tz, r: 7.5 })),
    ...seepNodes.map((n) => ({ tx: n.tx, tz: n.tz, r: 6.5 })),
  ];

  // 1. Sacred Resonator Sites (3 widely scattered pads across map, or explicit elevated plateau pads)
  const sacredTargets = Array.isArray(extraHints.explicitSacred)
    ? extraHints.explicitSacred
    : scatterSectorPoints({
        rng: featRng,
        count: 3,
        spawns,
        walkGrid,
        biomes,
        heights,
        avoidPoints: avoidList,
        minPeerDist: 46,
        minSpawnDist: 28,
        requireFlat: true,
        avoidMarsh: true,
        usedCrystalSet,
      }).map((p) => [p.tx, p.tz]);
  if (sacredTargets.length < 3) {
    const fallbackSacred = [
      [cx, cz - sc(32)],
      [cx - sc(30), cz + sc(26)],
      [cx + sc(30), cz + sc(26)],
    ];
    while (sacredTargets.length < 3) sacredTargets.push(fallbackSacred[sacredTargets.length]);
  }
  const sacredSites = [];
  for (let i = 0; i < sacredTargets.length; i++) {
    const [tx, tz] = sacredTargets[i];
    const pt = placeAnchor(tx, tz, {
      minPeerDist: 8.0,
      reserveRadius: 4.5,
      avoidMarsh: true,
      requireFlat: true,
      minHeight: extraHints.sacredMinHeight,
    });
    if (pt) {
      sacredSites.push({ id: `sacred_${i}`, ...pt, radius: 4.0 });
      avoidList.push({ tx: pt.tx, tz: pt.tz, r: 10.0 });
    }
  }

  // 2. 4 Distinct Neutral Tech Landmarks (stratified across the 4 quadrants)
  const landmarkKinds = ['overwatch_spire', 'nano_gantry', 'skydrop_pad', 'geo_reactor'];
  const landmarkTargets = Array.isArray(extraHints.explicitLandmarks)
    ? extraHints.explicitLandmarks
    : scatterSectorPoints({
        rng: featRng,
        count: landmarkKinds.length,
        spawns,
        walkGrid,
        biomes,
        heights,
        avoidPoints: avoidList,
        minPeerDist: 44,
        minSpawnDist: 27,
        requireFlat: true,
        avoidAsphalt: true,
        avoidMarsh: true,
        usedCrystalSet,
      }).map((p) => [p.tx, p.tz]);
  if (landmarkTargets.length < landmarkKinds.length) {
    const fallbackLms = scPairs([
      [28, 28],
      [116, 116],
      [116, 28],
      [28, 116],
    ]);
    while (landmarkTargets.length < landmarkKinds.length) landmarkTargets.push(fallbackLms[landmarkTargets.length]);
  }
  const techLandmarks = [];
  for (let i = 0; i < landmarkKinds.length; i++) {
    const kind = landmarkKinds[i];
    const [tx, tz] = landmarkTargets[i];
    const pt = placeAnchor(tx, tz, {
      minPeerDist: 8.0,
      reserveRadius: 4.5,
      avoidAsphalt: true,
      avoidMarsh: true,
      requireFlat: true,
    });
    if (pt) {
      techLandmarks.push({ id: kind, type: kind, kind, ...pt });
      avoidList.push({ tx: pt.tx, tz: pt.tz, r: 9.0 });
    }
  }

  // 3. Singularity Relic Spawns (3-5 widely dispersed across the map; never clumped in center)
  const relicCount = pCount >= 6 ? 5 : pCount >= 4 ? 4 : 3;
  const relicTargets = Array.isArray(extraHints.explicitRelics)
    ? extraHints.explicitRelics
    : scatterSectorPoints({
        rng: featRng,
        count: relicCount,
        spawns,
        walkGrid,
        biomes,
        heights,
        avoidPoints: avoidList,
        minPeerDist: 40,
        minSpawnDist: 27,
        allowRareFringe: false,
        avoidMarsh: true,
        usedCrystalSet,
      }).map((p) => [p.tx, p.tz]);
  if (relicTargets.length < relicCount) {
    const fallbackRelics = [
      [cx, cz - sc(36)],
      [cx - sc(34), cz + sc(30)],
      [cx + sc(34), cz + sc(30)],
      [cx - sc(42), cz],
      [cx + sc(42), cz],
    ];
    while (relicTargets.length < relicCount) relicTargets.push(fallbackRelics[relicTargets.length]);
  }
  const relicSpawns = [];
  for (let i = 0; i < relicTargets.length; i++) {
    const [tx, tz] = relicTargets[i];
    const pt = placeAnchor(tx, tz, {
      minPeerDist: 6.5,
      reserveRadius: 3.5,
      avoidMarsh: true,
    });
    if (pt) {
      relicSpawns.push({ id: `relic_${i}`, ...pt });
      avoidList.push({ tx: pt.tx, tz: pt.tz, r: 8.0 });
    }
  }

  // 4. Guarded Corporate Vaults (4-6 coords widely dispersed; rare fringe allowed)
  const vaultCount = pCount >= 6 ? 6 : pCount === 4 ? 5 : 4;
  const vaultTargets = Array.isArray(extraHints.explicitVaults)
    ? extraHints.explicitVaults
    : scatterSectorPoints({
        rng: featRng,
        count: vaultCount,
        spawns,
        walkGrid,
        biomes,
        heights,
        avoidPoints: avoidList,
        minPeerDist: 38,
        minSpawnDist: 26,
        allowRareFringe: true,
        rareUsedRef,
        requireFlat: true,
        avoidMarsh: true,
        usedCrystalSet,
      }).map((p) => [p.tx, p.tz]);
  const vaultSpawns = [];
  for (let i = 0; i < vaultTargets.length; i++) {
    const [tx, tz] = vaultTargets[i];
    const pt = placeAnchor(tx, tz, {
      minPeerDist: 7.5,
      reserveRadius: 4.0,
      avoidMarsh: true,
      requireFlat: true,
    });
    if (pt) {
      vaultSpawns.push({ id: `vault_${i}`, ...pt });
      avoidList.push({ tx: pt.tx, tz: pt.tz, r: 8.0 });
    }
  }

  // 5. Maglev Freight Route & Waystations (closed loop + 2-4 waystations)
  const rawRoute = Array.isArray(extraHints.explicitMaglev)
    ? extraHints.explicitMaglev
    : scPairs([
        [72, 30],
        [98, 36],
        [112, 54],
        [112, 90],
        [98, 108],
        [72, 114],
        [46, 108],
        [32, 90],
        [32, 54],
        [46, 36],
      ]);
  const maglevRoute = rawRoute.map(([rtx, rtz]) => {
    const tx = clamp(Math.round(rtx), 6, MAP_SIZE - 7);
    const tz = clamp(Math.round(rtz), 6, MAP_SIZE - 7);
    const w = map.tileToWorld(tx, tz);
    return { tx, tz, x: w.x, z: w.z };
  });

  const waystationSpecs = Array.isArray(extraHints.explicitWaystations)
    ? extraHints.explicitWaystations
    : scPairs(
        pCount <= 2
          ? [
              [72, 30, 0],
              [72, 114, 5],
            ]
          : pCount === 3
            ? [
                [72, 30, 0],
                [112, 90, 3],
                [32, 90, 7],
              ]
            : [
                [72, 30, 0],
                [112, 72, 2],
                [72, 114, 5],
                [32, 72, 8],
              ]
      );
  const waystations = [];
  for (let i = 0; i < waystationSpecs.length; i++) {
    const [wtx, wtz, rIdx] = waystationSpecs[i];
    const pt = placeAnchor(wtx, wtz, {
      minPeerDist: 7.0,
      reserveRadius: 4.0,
      requireFlat: true,
    });
    if (pt) {
      waystations.push({ id: `waystation_${i}`, ...pt, routeIndex: rIdx ?? i });
    }
  }

  // 6. Garrison Urban Strongpoints (4-6)
  const garrisonTargets = Array.isArray(extraHints.explicitGarrisons)
    ? extraHints.explicitGarrisons
    : scPairs(
        pCount >= 4 || map.id === 'maglev_ringline'
          ? [
              [40, 56],
              [103, 87],
              [56, 103],
              [87, 40],
              [56, 40],
              [87, 103],
            ]
          : [
              [40, 56],
              [103, 87],
              [56, 103],
              [87, 40],
            ]
      );
  const garrisons = [];
  for (let i = 0; i < garrisonTargets.length; i++) {
    const [gtx, gtz] = garrisonTargets[i];
    const pt = placeAnchor(gtx, gtz, {
      minPeerDist: 6.5,
      reserveRadius: 3.5,
      avoidAsphalt: true,
      avoidMarsh: true,
      requireFlat: true,
    });
    if (pt) {
      garrisons.push({
        id: `garrison_${i}`,
        type: i % 2 === 0 ? 'garrison_strongpoint' : 'precinct_bunker',
        ...pt,
        maxOccupants: 4,
      });
    }
  }

  // 7. Collapsible Urban Chokepoints (2-4 avenue gantry/arch tiles)
  const chokeTargets = scPairs([
    [44, 72, 'z'],
    [99, 72, 'z'],
    [72, 44, 'x'],
    [72, 99, 'x'],
  ]).slice(0, pCount >= 4 ? 4 : 3);
  const collapsibleChokes = [];
  for (let i = 0; i < chokeTargets.length; i++) {
    const [ctx, ctz, axis] = chokeTargets[i];
    const pt = placeAnchor(ctx, ctz, {
      minPeerDist: 8.0,
      reserveRadius: 3.0,
      requireAsphalt: true,
      allowOnBridge: false,
    });
    if (pt) {
      const tiles = [];
      for (let off = -1; off <= 1; off++) {
        const ttx = axis === 'z' ? pt.tx : pt.tx + off;
        const ttz = axis === 'z' ? pt.tz + off : pt.tz;
        if (ttx >= 2 && ttx < MAP_SIZE - 2 && ttz >= 2 && ttz < MAP_SIZE - 2 && walkGrid[ttz * MAP_SIZE + ttx] === 1) {
          tiles.push({ tx: ttx, tz: ttz });
        }
      }
      if (tiles.length === 0) tiles.push({ tx: pt.tx, tz: pt.tz });
      collapsibleChokes.push({
        id: `choke_${i}`,
        type: i % 2 === 0 ? 'collapsible_gantry' : 'holo_arch',
        ...pt,
        axis,
        tiles,
      });
    }
  }

  // 8. Outskirts & Median Supply Caches (8-14 coords widely scattered)
  const cacheTargetCount = pCount >= 4 ? 12 : 10;
  const cacheTargets = scatterSectorPoints({
    rng: featRng,
    count: cacheTargetCount,
    spawns,
    walkGrid,
    biomes,
    heights,
    avoidPoints: avoidList,
    minPeerDist: 24,
    minSpawnDist: 24,
    allowRareFringe: true,
    rareUsedRef,
    avoidMarsh: true,
    usedCrystalSet,
  }).map((p) => [p.tx, p.tz]);
  const cacheSpawns = [];
  for (let i = 0; i < cacheTargets.length && cacheSpawns.length < cacheTargetCount; i++) {
    const [stx, stz] = cacheTargets[i];
    const pt = placeAnchor(stx, stz, {
      minPeerDist: 5.5,
      reserveRadius: 2.5,
      avoidMarsh: true,
    });
    if (pt) {
      cacheSpawns.push({ id: `cache_${cacheSpawns.length}`, ...pt });
      avoidList.push({ tx: pt.tx, tz: pt.tz, r: 5.5 });
    }
  }

  map.relicSpawns = relicSpawns;
  map.cacheSpawns = cacheSpawns;
  map.vaultSpawns = vaultSpawns;
  map.techLandmarks = techLandmarks;
  map.maglevRoute = maglevRoute;
  map.waystations = waystations;
  map.bridges = bridges;
  map.garrisons = garrisons;
  map.sacredSites = sacredSites;
  map.collapsibleChokes = collapsibleChokes;

  // 9. Wave 2 Environmental Hazards & Interactive Nodes (stealthParks, geoVents, cryoLeaks, streetTransformers)
  const parkCount = pCount >= 4 ? 4 : 3;
  const parkTargets = Array.isArray(extraHints.explicitStealthParks)
    ? extraHints.explicitStealthParks
    : scatterSectorPoints({
        rng: featRng,
        count: parkCount,
        spawns,
        walkGrid,
        biomes,
        heights,
        avoidPoints: avoidList,
        minPeerDist: 32,
        minSpawnDist: 25,
        allowRareFringe: true,
        rareUsedRef,
        avoidAsphalt: true,
        avoidMarsh: false,
        usedCrystalSet,
      }).map((p) => [p.tx, p.tz]);
  const stealthParks = [];
  for (let i = 0; i < parkTargets.length; i++) {
    const [ptx, ptz] = parkTargets[i];
    const pt = placeAnchor(ptx, ptz, {
      minPeerDist: 6.5,
      reserveRadius: 3.5,
      avoidAsphalt: true,
      avoidMarsh: false,
    });
    if (pt) {
      stealthParks.push({
        id: `stealth_park_${stealthParks.length}`,
        ...pt,
        radius: WAVE2_HAZARD_CONFIG.stealthPark.defaultRadius,
      });
      avoidList.push({ tx: pt.tx, tz: pt.tz, r: 6.5 });
    }
  }

  const ventTargets = Array.isArray(extraHints.explicitGeoVents)
    ? extraHints.explicitGeoVents
    : scatterSectorPoints({
        rng: featRng,
        count: 4,
        spawns,
        walkGrid,
        biomes,
        heights,
        avoidPoints: avoidList,
        minPeerDist: 32,
        minSpawnDist: 25,
        allowRareFringe: true,
        rareUsedRef,
        avoidAsphalt: true,
        avoidMarsh: true,
        usedCrystalSet,
      }).map((p) => [p.tx, p.tz]);
  const geoVents = [];
  for (let i = 0; i < ventTargets.length; i++) {
    const [vtx, vtz] = ventTargets[i];
    const pt = placeAnchor(vtx, vtz, {
      minPeerDist: 6.5,
      reserveRadius: 3.0,
      avoidAsphalt: true,
      avoidMarsh: true,
    });
    if (pt) {
      geoVents.push({
        id: `geo_vent_${geoVents.length}`,
        ...pt,
        radius: WAVE2_HAZARD_CONFIG.geoVent.defaultRadius,
      });
      avoidList.push({ tx: pt.tx, tz: pt.tz, r: 6.5 });
    }
  }

  const cryoCount = pCount >= 4 ? 4 : 3;
  const cryoTargets = Array.isArray(extraHints.explicitCryoLeaks)
    ? extraHints.explicitCryoLeaks
    : scatterSectorPoints({
        rng: featRng,
        count: cryoCount,
        spawns,
        walkGrid,
        biomes,
        heights,
        avoidPoints: avoidList,
        minPeerDist: 32,
        minSpawnDist: 25,
        allowRareFringe: true,
        rareUsedRef,
        avoidMarsh: true,
        usedCrystalSet,
      }).map((p) => [p.tx, p.tz]);
  const cryoLeaks = [];
  for (let i = 0; i < cryoTargets.length; i++) {
    const [ctx2, ctz2] = cryoTargets[i];
    const pt = placeAnchor(ctx2, ctz2, {
      minPeerDist: 6.0,
      reserveRadius: 3.0,
      avoidMarsh: true,
    });
    if (pt) {
      cryoLeaks.push({
        id: `cryo_leak_${cryoLeaks.length}`,
        ...pt,
        radius: WAVE2_HAZARD_CONFIG.cryoLeak.defaultRadius,
      });
      avoidList.push({ tx: pt.tx, tz: pt.tz, r: 6.0 });
    }
  }

  const transformerCount = pCount >= 4 ? 6 : 4;
  const transformerTargets = Array.isArray(extraHints.explicitTransformers)
    ? extraHints.explicitTransformers
    : scatterSectorPoints({
        rng: featRng,
        count: transformerCount,
        spawns,
        walkGrid,
        biomes,
        heights,
        avoidPoints: avoidList,
        minPeerDist: 28,
        minSpawnDist: 24,
        allowRareFringe: true,
        rareUsedRef,
        avoidMarsh: true,
        usedCrystalSet,
      }).map((p) => [p.tx, p.tz]);
  const streetTransformers = [];
  for (let i = 0; i < transformerTargets.length; i++) {
    const [ttx, ttz] = transformerTargets[i];
    const pt = placeAnchor(ttx, ttz, {
      minPeerDist: 6.0,
      reserveRadius: 2.5,
      requireAsphalt: false,
      avoidMarsh: true,
    });
    if (pt) {
      streetTransformers.push({
        id: `transformer_${streetTransformers.length}`,
        ...pt,
        radius: WAVE2_HAZARD_CONFIG.streetTransformer.defaultRadius,
        hp: WAVE2_HAZARD_CONFIG.streetTransformer.hp,
      });
    }
  }

  map.stealthParks = stealthParks;
  map.geoVents = geoVents;
  map.cryoLeaks = cryoLeaks;
  map.streetTransformers = streetTransformers;
}

function runLegacyMapRecipe(id, seed, reqPlayers, GS) {
  const GC = GS * 0.5;
  const GN = GS * GS;
  const heights = new Float32Array(GN);
  const biomes = new Uint8Array(GN);
  const moisture = new Float32Array(GN);
  const walkGrid = new Uint8Array(GN);
  const buildGrid = new Uint8Array(GN);
  walkGrid.fill(1);
  buildGrid.fill(1);

  let spawns = [
    { tx: 16, tz: 127 },
    { tx: 127, tz: 16 },
  ];
  const seepNodes = [];
  const salvageNodes = [];
  let baseHeight = 2.0;
  let theme = 'megacity';
  let roadGridLines = null;
  let preserveRoadElevation = false;
  const expansionHints = {};

  if (id === 'rustbasin') {
    theme = 'wasteland';
    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.55;
        biomes[idx] = BIOME.DIRT;
      }
    }

    // Winding diagonal toxic canyon river across valley
    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const warp = (fbm2D(tx * 0.06, tz * 0.06, seed + 31) - 0.5) * 11.0;
        const dDiag = Math.abs(tx - tz + warp);
        if (dDiag < 3.4) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.62;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dDiag < 10.2) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.2;
          moisture[idx] = clamp(1.0 - (dDiag - 3.4) / 7.2, 0.55, 0.95);
          buildGrid[idx] = 0;
        } else if (dDiag < 20.0) {
          moisture[idx] = clamp(0.65 * (1.0 - (dDiag - 10.2) / 10.0), 0.12, 0.65);
        } else {
          moisture[idx] = 0.12;
        }
      }
    }

    // Acid-seep side streams visible near SW & NE expansions
    paintSeepStream(
      [
        [30, 96],
        [38, 102],
        [46, 106],
      ],
      1.8,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed,
      GS
    );
    paintSeepStream(
      [
        [113, 47],
        [105, 41],
        [97, 37],
      ],
      1.8,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 7,
      GS
    );
    paintSeepStream(
      [
        [24, 34],
        [34, 24],
      ],
      1.7,
      4.2,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 19,
      GS
    );
    paintSeepStream(
      [
        [119, 109],
        [109, 119],
      ],
      1.7,
      4.2,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 23,
      GS
    );

    // Three crisp 2-tile highway bridges over the central acid river + tight center intersection
    paintAsphaltPolyline(
      [
        [37, 45],
        [51, 33],
      ],
      1.35,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.08,
      GS
    );
    paintAsphaltPolyline(
      [
        [92, 110],
        [106, 98],
      ],
      1.35,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.08,
      GS
    );
    paintAsphaltPolyline(
      [
        [63, 81],
        [81, 63],
      ],
      1.35,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.08,
      GS
    );
    paintDisk(biomes, GC, GC, 2.3, BIOME.ASPHALT, GS);
    paintDisk(heights, GC, GC, 2.3, 0.08, GS);
    paintDisk(walkGrid, GC, GC, 2.3, 1, GS);
    paintDisk(buildGrid, GC, GC, 2.3, 0, GS);

    // Elevated SW & NE base plateaus (14x14 build zones + ramps + feeder highways)
    const plateaus = [
      {
        x0: 9,
        z0: 120,
        x1: 22,
        z1: 133,
        ramps: [
          [
            [16, 119],
            [20, 110],
          ],
          [
            [23, 127],
            [32, 125],
          ],
        ],
        roads: [
          [
            [20, 110],
            [28, 92],
            [48, 80],
            [GC, GC],
          ],
          [
            [32, 125],
            [64, 122],
            [92, 110],
          ],
        ],
      },
      {
        x0: 121,
        z0: 10,
        x1: 134,
        z1: 23,
        ramps: [
          [
            [127, 24],
            [123, 33],
          ],
          [
            [120, 16],
            [111, 18],
          ],
        ],
        roads: [
          [
            [123, 33],
            [115, 51],
            [95, 63],
            [GC, GC],
          ],
          [
            [111, 18],
            [79, 21],
            [51, 33],
          ],
        ],
      },
    ];

    for (const p of plateaus) {
      for (let tz = p.z0 - 3; tz <= p.z1 + 3; tz++) {
        for (let tx = p.x0 - 3; tx <= p.x1 + 3; tx++) {
          if (tx < 0 || tx >= GS || tz < 0 || tz >= GS) continue;
          const idx = tz * GS + tx;
          const inside = tx >= p.x0 && tx <= p.x1 && tz >= p.z0 && tz <= p.z1;
          if (!inside) {
            biomes[idx] = BIOME.CLIFF;
            heights[idx] = 1.1;
            walkGrid[idx] = 0;
            buildGrid[idx] = 0;
          }
        }
      }
      for (const ramp of p.ramps) {
        paintAsphaltPolyline(ramp, 1.35, biomes, heights, walkGrid, buildGrid, (tProj) => lerp(2.0, 0.0, tProj), GS);
      }
      for (const road of p.roads) {
        paintAsphaltPolyline(road, 1.05, biomes, heights, walkGrid, buildGrid, 0.08, GS);
      }
    }

    // Flanking scenic terraced rock mesas
    const rockRidges = [
      [10, 68, 5.2],
      [133, 75, 5.2],
      [68, 133, 4.8],
      [75, 10, 4.8],
      [10, 10, 6.2],
      [133, 133, 6.2],
      [44, 62, 3.6],
      [99, 81, 3.6],
    ];
    for (const [rx, rz, rr] of rockRidges) {
      for (let tz = Math.floor(rz - rr); tz <= Math.ceil(rz + rr); tz++) {
        for (let tx = Math.floor(rx - rr); tx <= Math.ceil(rx + rr); tx++) {
          if (tx < 1 || tx >= GS - 1 || tz < 1 || tz >= GS - 1) continue;
          if (Math.hypot(tx - rx, tz - rz) <= rr) {
            const idx = tz * GS + tx;
            biomes[idx] = BIOME.CLIFF;
            heights[idx] = 2.6;
            walkGrid[idx] = 0;
            buildGrid[idx] = 0;
          }
        }
      }
    }

    baseHeight = 2.0;

    seepNodes.push(
      { tx: 61, tz: 66, variant: 2 },
      { tx: 82, tz: 77, variant: 2 },
      { tx: 36, tz: 92, variant: 1 },
      { tx: 107, tz: 51, variant: 1 },
      { tx: 46, tz: 24, variant: 1 },
      { tx: 97, tz: 119, variant: 1 },
      { tx: 28, tz: 54, variant: 1 },
      { tx: 115, tz: 89, variant: 1 }
    );

    salvageNodes.push(
      { tx: 40, tz: 114 },
      { tx: 103, tz: 29 },
      { tx: 30, tz: 74 },
      { tx: 113, tz: 69 },
      { tx: 60, tz: 36 },
      { tx: 83, tz: 107 }
    );
  } else if (id === 'bridgehead') {
    theme = 'acid_marsh';
    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        const dDiag = Math.abs(tx - tz);
        if (dDiag < 16.5) {
          biomes[idx] = dDiag < 10.5 ? BIOME.SEEP : BIOME.MARSH;
          heights[idx] = dDiag < 10.5 ? -0.95 : -0.25;
          moisture[idx] = dDiag < 10.5 ? 1.0 : 0.78;
          walkGrid[idx] = dDiag < 10.5 ? 0 : 1;
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.35;
          moisture[idx] = clamp(0.62 - (dDiag - 16.5) * 0.03, 0.12, 0.62);
        }
      }
    }

    // Side acid basins near base edges
    paintSeepStream(
      [
        [32, 92],
        [40, 99],
      ],
      2.0,
      4.8,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed,
      GS
    );
    paintSeepStream(
      [
        [111, 51],
        [103, 44],
      ],
      2.0,
      4.8,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 13,
      GS
    );

    // Central fortified Voltaic island inside chasm
    paintDisk(biomes, GC, GC, 13.0, BIOME.DIRT, GS);
    paintDisk(heights, GC, GC, 13.0, 0.25, GS);
    paintDisk(walkGrid, GC, GC, 13.0, 1, GS);
    paintDisk(buildGrid, GC, GC, 13.0, 0, GS);

    // Outer megacity canyon cliff rims behind SW/NE flanks
    const cliffBanks = [
      [3, 110, 6, 139],
      [6, 137, 34, 140],
      [137, 4, 140, 34],
      [109, 3, 138, 6],
    ];
    for (const [x0, z0, x1, z1] of cliffBanks) {
      for (let tz = z0; tz <= z1; tz++) {
        for (let tx = x0; tx <= x1; tx++) {
          const idx = tz * GS + tx;
          biomes[idx] = BIOME.CLIFF;
          heights[idx] = 1.9;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        }
      }
    }

    // 4 wide industrial highway causeways across the chasm + arterial ring roads
    const bridges = [
      [
        [26, 118],
        [GC, GC],
        [118, 26],
      ],
      [
        [22, 48],
        [48, 22],
      ],
      [
        [95, 121],
        [121, 95],
      ],
      [
        [42, 82],
        [62, 62],
      ],
      [
        [82, 102],
        [102, 82],
      ],
      [
        [18, 114],
        [20, 82],
        [22, 48],
      ],
      [
        [121, 95],
        [123, 62],
        [125, 29],
      ],
      [
        [26, 127],
        [60, 125],
        [95, 121],
      ],
      [
        [48, 22],
        [83, 18],
        [117, 16],
      ],
    ];
    for (const road of bridges) {
      paintAsphaltPolyline(road, 1.35, biomes, heights, walkGrid, buildGrid, 0.25, GS);
    }

    baseHeight = 0.25;

    seepNodes.push(
      { tx: 66, tz: 66, variant: 2 },
      { tx: 78, tz: 78, variant: 2 },
      { tx: 34, tz: 88, variant: 1 },
      { tx: 109, tz: 55, variant: 1 },
      { tx: 34, tz: 36, variant: 1 },
      { tx: 109, tz: 107, variant: 1 },
      { tx: 54, tz: 108, variant: 1 },
      { tx: 89, tz: 35, variant: 1 }
    );

    salvageNodes.push(
      { tx: GC, tz: 62 },
      { tx: GC, tz: 82 },
      { tx: 32, tz: 52 },
      { tx: 111, tz: 91 },
      { tx: 52, tz: 114 },
      { tx: 91, tz: 29 }
    );
  } else if (id === 'caldera') {
    theme = 'voltaic_caldera';
    // 'caldera' — Expansive Concentric Crater with Rocky Containment Rings
    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const dCenter = Math.hypot(tx - GC, tz - GC);
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        if (dCenter < 5.5) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.68;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCenter < 18.0) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.18;
          moisture[idx] = clamp(1.0 - (dCenter - 5.5) / 13.5, 0.5, 0.95);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.45 + smoothstep(26, 52, dCenter) * 0.65;
          moisture[idx] = clamp(0.48 * (1.0 - (dCenter - 18.0) / 22.0), 0.12, 0.48);
        }
      }
    }

    paintSeepStream(
      [
        [34, 96],
        [42, 102],
        [50, 108],
      ],
      1.8,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed,
      GS
    );
    paintSeepStream(
      [
        [109, 47],
        [101, 41],
        [93, 35],
      ],
      1.8,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 11,
      GS
    );

    // 4 crisp 2-tile radial containment highways leading into the caldera bowl + perimeter lanes
    paintAsphaltPolyline(
      [
        [18, 118],
        [28, 98],
        [46, 84],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.32,
      GS
    );
    paintAsphaltPolyline(
      [
        [25, 126],
        [48, 120],
        [64, 96],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.32,
      GS
    );
    paintAsphaltPolyline(
      [
        [125, 25],
        [115, 45],
        [97, 59],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.32,
      GS
    );
    paintAsphaltPolyline(
      [
        [118, 17],
        [95, 23],
        [79, 47],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.32,
      GS
    );
    paintAsphaltPolyline(
      [
        [22, GC],
        [44, 44],
        [GC, 22],
      ],
      1.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.35,
      GS
    );
    paintAsphaltPolyline(
      [
        [GC, 121],
        [99, 99],
        [121, GC],
      ],
      1.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.35,
      GS
    );

    const bankRects = [
      [3, 108, 6, 139],
      [6, 137, 34, 140],
      [137, 4, 140, 35],
      [109, 3, 138, 6],
    ];
    for (const [x0, z0, x1, z1] of bankRects) {
      for (let tz = z0; tz <= z1; tz++) {
        for (let tx = x0; tx <= x1; tx++) {
          const idx = tz * GS + tx;
          biomes[idx] = BIOME.CLIFF;
          heights[idx] = 2.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        }
      }
    }

    for (const [cx, cz, cr] of [
      [11, 11, 8.5],
      [132, 132, 8.5],
      [52, 52, 3.8],
      [91, 91, 3.8],
    ]) {
      paintDisk(biomes, cx, cz, cr, BIOME.CLIFF, GS);
      paintDisk(heights, cx, cz, cr, 2.5, GS);
      paintDisk(walkGrid, cx, cz, cr, 0, GS);
      paintDisk(buildGrid, cx, cz, cr, 0, GS);
    }

    baseHeight = 0.45;

    seepNodes.push(
      { tx: 66, tz: GC, variant: 2 },
      { tx: 78, tz: GC, variant: 2 },
      { tx: 34, tz: 34, variant: 1 },
      { tx: 109, tz: 109, variant: 1 },
      { tx: 46, tz: 96, variant: 1 },
      { tx: 97, tz: 47, variant: 1 },
      { tx: 32, tz: 108, variant: 1 },
      { tx: 111, tz: 35, variant: 1 }
    );

    salvageNodes.push(
      { tx: 54, tz: GC },
      { tx: 89, tz: GC },
      { tx: GC, tz: 54 },
      { tx: GC, tz: 89 },
      { tx: 36, tz: 114 },
      { tx: 107, tz: 29 }
    );
  } else if (id === 'triad_foundry') {
    // 3P Megacity: Three heavy smelter districts converging on a central foundry core
    theme = 'megacity';
    baseHeight = 0.22;
    spawns = computeRegularSpawns(3, 54, 150, GS);

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.3;
        biomes[idx] = BIOME.DIRT;
        moisture[idx] = 0.14;
      }
    }

    // Three industrial acid coolant trenches along the mid-sector angles (90°, 210°, 330°)
    for (const deg of [90, 210, 330]) {
      const rad = (deg * Math.PI) / 180;
      const p0 = [Math.round(GC + Math.cos(rad) * 18), Math.round(GC + Math.sin(rad) * 18)];
      const p1 = [Math.round(GC + Math.cos(rad) * 42), Math.round(GC + Math.sin(rad) * 42)];
      const p2 = [Math.round(GC + Math.cos(rad) * 60), Math.round(GC + Math.sin(rad) * 60)];
      paintSeepStream([p0, p1, p2], 2.0, 4.8, biomes, heights, moisture, walkGrid, buildGrid, seed + deg, GS);
    }

    // Outer foundry perimeter rock walls on far corners away from spawns
    for (const [cx, cz, cr] of [
      [12, 12, 6.5],
      [131, 12, 6.5],
      [GC, 134, 6.2],
      [14, 131, 5.5],
      [130, 131, 5.5],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.3, biomes, heights, walkGrid, buildGrid, seed + cx, spawns, GS);
    }

    // Tight central foundry intersection + 3 crisp 2-tile smelter highways + perimeter & inner rings
    paintSpawnSpokesAndRing(spawns, 1.15, biomes, heights, walkGrid, buildGrid, 0.16, 2.6, GS);
    paintRingRoad(GC, GC, 28, 1.05, 18, biomes, heights, walkGrid, buildGrid, 0.16, GS);

    for (const deg of [90, 210, 330]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 16), tz: Math.round(GC + Math.sin(rad) * 16), variant: 2 });
      salvageNodes.push({ tx: Math.round(GC + Math.cos(rad) * 28), tz: Math.round(GC + Math.sin(rad) * 28) });
      salvageNodes.push({ tx: Math.round(GC + Math.cos(rad) * 52), tz: Math.round(GC + Math.sin(rad) * 52) });
    }
    for (const deg of [120, 180, 240, 300, 0, 60]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 44), tz: Math.round(GC + Math.sin(rad) * 44), variant: 1 });
    }
  } else if (id === 'hex_crossing') {
    // 3P Voltaic Caldera: Tri-axis transit boulevards radiating from a hexagonal Vitrix nexus
    theme = 'voltaic_caldera';
    baseHeight = 0.48;
    spawns = computeRegularSpawns(3, 54, 135, GS);

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const dCenter = Math.hypot(tx - GC, tz - GC);
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        if (dCenter < 4.5) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.72;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCenter < 14.5) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.18;
          moisture[idx] = clamp(1.0 - (dCenter - 4.5) / 11.0, 0.52, 0.96);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.42 + smoothstep(24, 56, dCenter) * 0.72;
          moisture[idx] = clamp(0.46 * (1.0 - (dCenter - 14.5) / 22.0), 0.12, 0.46);
        }
      }
    }

    // Rocky basalt mesa arcs between spawns
    for (const deg of [75, 195, 315]) {
      const rad = (deg * Math.PI) / 180;
      paintCliffMesa(
        GC + Math.cos(rad) * 46,
        GC + Math.sin(rad) * 46,
        6.2,
        2.5,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        seed + deg,
        spawns,
        GS
      );
      paintCliffMesa(
        GC + Math.cos(rad) * 62,
        GC + Math.sin(rad) * 62,
        5.4,
        2.7,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        seed + deg + 7,
        spawns,
        GS
      );
    }

    // Crisp 2-tile tri-axis highways crossing the central nexus + hexagonal inner bypass ring
    paintRingRoad(GC, GC, 24, 1.05, 6, biomes, heights, walkGrid, buildGrid, 0.24, GS);
    paintSpawnSpokesAndRing(spawns, 1.15, biomes, heights, walkGrid, buildGrid, 0.24, 0, GS);

    for (const deg of [75, 195, 315]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 14), tz: Math.round(GC + Math.sin(rad) * 14), variant: 2 });
      salvageNodes.push({ tx: Math.round(GC + Math.cos(rad) * 24), tz: Math.round(GC + Math.sin(rad) * 24) });
      salvageNodes.push({ tx: Math.round(GC + Math.cos(rad) * 38), tz: Math.round(GC + Math.sin(rad) * 38) });
    }
    for (const deg of [105, 165, 225, 285, 345, 45]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 45), tz: Math.round(GC + Math.sin(rad) * 45), variant: 1 });
    }
  } else if (id === 'slag_delta') {
    // 3P Acid Marsh: Three-branching acid estuary dividing industrial districts
    theme = 'acid_marsh';
    baseHeight = 0.24;
    spawns = computeRegularSpawns(3, 54, 150, GS);

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.34;
        biomes[idx] = BIOME.DIRT;
        moisture[idx] = 0.22;
      }
    }

    // Three wide branching acid estuaries from center out to edges along 90°, 210°, 330°
    for (const deg of [90, 210, 330]) {
      const rad = (deg * Math.PI) / 180;
      const pts = [];
      for (let r = 0; r <= 70; r += 14) {
        const wobble = r === 0 || r >= 65 ? 0 : Math.sin(r * 0.14 + deg) * 4.5;
        pts.push([
          clamp(Math.round(GC + Math.cos(rad) * r - Math.sin(rad) * wobble), 3, GS - 4),
          clamp(Math.round(GC + Math.sin(rad) * r + Math.cos(rad) * wobble), 3, GS - 4),
        ]);
      }
      paintSeepStream(pts, 4.2, 10.0, biomes, heights, moisture, walkGrid, buildGrid, seed + deg, GS);
    }

    // Central fertile Vitrix island inside the estuary confluence
    paintDisk(biomes, GC, GC, 12.0, BIOME.DIRT, GS);
    paintDisk(heights, GC, GC, 12.0, 0.22, GS);
    paintDisk(walkGrid, GC, GC, 12.0, 1, GS);
    paintDisk(buildGrid, GC, GC, 12.0, 0, GS);

    for (const [cx, cz, cr] of [
      [12, 12, 6.0],
      [131, 12, 6.0],
      [14, 131, 5.5],
      [130, 131, 5.5],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.2, biomes, heights, walkGrid, buildGrid, seed + cx, spawns, GS);
    }

    // Elevated 2-tile causeway bridges spanning all 3 estuary branches + compact central hub
    paintRingRoad(GC, GC, 22, 1.3, 18, biomes, heights, walkGrid, buildGrid, 0.26, GS);
    paintRingRoad(GC, GC, 46, 1.3, 24, biomes, heights, walkGrid, buildGrid, 0.26, GS);
    paintSpawnSpokesAndRing(spawns, 1.3, biomes, heights, walkGrid, buildGrid, 0.26, 2.4, GS);

    for (const deg of [30, 150, 270]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 10), tz: Math.round(GC + Math.sin(rad) * 10), variant: 2 });
    }
    for (const deg of [60, 120, 180, 240, 300, 0]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 34), tz: Math.round(GC + Math.sin(rad) * 34), variant: 1 });
      salvageNodes.push({ tx: Math.round(GC + Math.cos(rad) * 46), tz: Math.round(GC + Math.sin(rad) * 46) });
    }
  } else if (id === 'quadrant_megaplex') {
    // 4P Megacity: Four fortified megacity quadrants linked by orthogonal neon boulevards
    theme = 'megacity';
    baseHeight = 0.2;
    spawns = [
      { tx: 18, tz: 125 }, // SW
      { tx: 125, tz: 18 }, // NE
      { tx: 18, tz: 18 }, // NW
      { tx: 125, tz: 125 }, // SE
    ];

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.26;
        biomes[idx] = BIOME.DIRT;
        moisture[idx] = 0.12;
      }
    }

    // 4 quadrant drainage basins tucked off the main boulevards
    paintSeepStream(
      [
        [42, 42],
        [48, 48],
      ],
      2.1,
      5.0,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 1,
      GS
    );
    paintSeepStream(
      [
        [101, 42],
        [95, 48],
      ],
      2.1,
      5.0,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 2,
      GS
    );
    paintSeepStream(
      [
        [42, 101],
        [48, 95],
      ],
      2.1,
      5.0,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 3,
      GS
    );
    paintSeepStream(
      [
        [101, 101],
        [95, 95],
      ],
      2.1,
      5.0,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 4,
      GS
    );

    // 4 symmetrical urban bastion rock outcrops on outer cardinal rims
    for (const [cx, cz, cr] of [
      [GC, 6, 4.5],
      [GC, 137, 4.5],
      [6, GC, 4.5],
      [137, GC, 4.5],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.2, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns, GS);
    }

    // Crisp 2-tile orthogonal grand cross boulevards + compact central junction + diagonal spokes + outer ring
    paintAsphaltPolyline(
      [
        [8, 71.5],
        [135, 71.5],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.14,
      GS
    );
    paintAsphaltPolyline(
      [
        [71.5, 8],
        [71.5, 135],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.14,
      GS
    );
    paintSpawnSpokesAndRing(spawns, 1.05, biomes, heights, walkGrid, buildGrid, 0.14, 2.5, GS);

    seepNodes.push(
      { tx: 57, tz: 57, variant: 2 },
      { tx: 86, tz: 86, variant: 2 },
      { tx: 57, tz: 86, variant: 2 },
      { tx: 86, tz: 57, variant: 2 },
      { tx: GC, tz: 24, variant: 1 },
      { tx: GC, tz: 119, variant: 1 },
      { tx: 24, tz: GC, variant: 1 },
      { tx: 119, tz: GC, variant: 1 }
    );
    salvageNodes.push(
      { tx: 46, tz: GC },
      { tx: 97, tz: GC },
      { tx: GC, tz: 46 },
      { tx: GC, tz: 97 },
      { tx: 36, tz: 36 },
      { tx: 107, tz: 107 }
    );
  } else if (id === 'fourway_overpass') {
    // 4P Acid Marsh: Cruciform acid canals crossed by four elevated highway causeways
    theme = 'acid_marsh';
    baseHeight = 0.25;
    spawns = [
      { tx: 18, tz: 125 }, // SW
      { tx: 125, tz: 18 }, // NE
      { tx: 18, tz: 18 }, // NW
      { tx: 125, tz: 125 }, // SE
    ];

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        const warpX = (fbm2D(tx * 0.05, tz * 0.05, seed + 17) - 0.5) * 4.5;
        const warpZ = (fbm2D(tx * 0.05, tz * 0.05, seed + 37) - 0.5) * 4.5;
        const dCross = Math.min(Math.abs(tx - GC + warpX), Math.abs(tz - GC + warpZ));
        if (dCross < 4.6) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.88;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCross < 10.8) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.22;
          moisture[idx] = clamp(1.0 - (dCross - 4.6) / 6.8, 0.58, 0.96);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.34;
          moisture[idx] = clamp(0.55 - (dCross - 10.8) * 0.03, 0.14, 0.55);
        }
      }
    }

    // Central overpass island
    paintDisk(biomes, GC, GC, 13.0, BIOME.DIRT, GS);
    paintDisk(heights, GC, GC, 13.0, 0.25, GS);
    paintDisk(walkGrid, GC, GC, 13.0, 1, GS);
    paintDisk(buildGrid, GC, GC, 13.0, 0, GS);

    // Outer corner cliffs
    for (const [cx, cz, cr] of [
      [6, 54, 4.0],
      [137, 89, 4.0],
      [54, 6, 4.0],
      [89, 137, 4.0],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.2, biomes, heights, walkGrid, buildGrid, seed + cx, spawns, GS);
    }

    // 4 crisp 2-tile causeway bridges crossing the cruciform canals (aligned cleanly with gridLines) + diagonal spokes
    paintAsphaltPolyline(
      [
        [44.5, 44.5],
        [100.5, 44.5],
        [100.5, 100.5],
        [44.5, 100.5],
        [44.5, 44.5],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS
    );
    paintSpawnSpokesAndRing(spawns, 1.25, biomes, heights, walkGrid, buildGrid, 0.28, 2.2, GS);

    seepNodes.push(
      { tx: 65, tz: 65, variant: 2 },
      { tx: 78, tz: 78, variant: 2 },
      { tx: 65, tz: 78, variant: 2 },
      { tx: 78, tz: 65, variant: 2 },
      { tx: 46, tz: 24, variant: 1 },
      { tx: 97, tz: 119, variant: 1 },
      { tx: 24, tz: 46, variant: 1 },
      { tx: 119, tz: 97, variant: 1 }
    );
    salvageNodes.push(
      { tx: GC, tz: 42 },
      { tx: GC, tz: 101 },
      { tx: 42, tz: GC },
      { tx: 101, tz: GC },
      { tx: 54, tz: 54 },
      { tx: 89, tz: 89 }
    );
  } else if (id === 'vitrix_basin') {
    // 4P Voltaic Caldera: Four diamond command plateaus overlooking a sunken Vitrix super-deposit
    theme = 'voltaic_caldera';
    baseHeight = 1.45;
    spawns = [
      { tx: GC, tz: 125 }, // S
      { tx: GC, tz: 18 }, // GN
      { tx: 18, tz: GC }, // W
      { tx: 125, tz: GC }, // E
    ];

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const dCenter = Math.hypot(tx - GC, tz - GC);
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        if (dCenter < 5.0) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.78;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCenter < 20.0) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.22;
          moisture[idx] = clamp(1.0 - (dCenter - 5.0) / 16.0, 0.54, 0.96);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.4 + smoothstep(26, 52, dCenter) * 1.15;
          moisture[idx] = clamp(0.48 * (1.0 - (dCenter - 20.0) / 24.0), 0.12, 0.48);
        }
      }
    }

    // 4 corner caldera mesas framing the diagonal expansion valleys
    for (const [cx, cz, cr] of [
      [12, 12, 8.0],
      [131, 131, 8.0],
      [12, 131, 8.0],
      [131, 12, 8.0],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.7, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns, GS);
    }

    // Elevated plateau cliff skirts around each spawn with wide asphalt ramps into the basin
    for (const s of spawns) {
      const isSW = s.tx < GC;
      const b = {
        minX: isSW ? s.tx - 7 : s.tx - 6,
        maxX: isSW ? s.tx + 6 : s.tx + 7,
        minZ: isSW ? s.tz - 7 : s.tz - 6,
        maxZ: isSW ? s.tz + 6 : s.tz + 7,
      };
      for (let tz = b.minZ - 3; tz <= b.maxZ + 3; tz++) {
        for (let tx = b.minX - 3; tx <= b.maxX + 3; tx++) {
          if (tx < 1 || tx >= GS - 1 || tz < 1 || tz >= GS - 1) continue;
          const inside = tx >= b.minX && tx <= b.maxX && tz >= b.minZ && tz <= b.maxZ;
          if (!inside) {
            const idx = tz * GS + tx;
            biomes[idx] = BIOME.CLIFF;
            heights[idx] = 1.15;
            walkGrid[idx] = 0;
            buildGrid[idx] = 0;
          }
        }
      }
      const dx = GC - s.tx;
      const dz = GC - s.tz;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const rampStart = [Math.round(s.tx + ux * 7), Math.round(s.tz + uz * 7)];
      const rampEnd = [Math.round(s.tx + ux * 24), Math.round(s.tz + uz * 24)];
      paintAsphaltPolyline(
        [rampStart, rampEnd],
        1.35,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        (t) => lerp(1.45, 0.25, t),
        GS
      );
    }

    // Crisp 2-tile inner basin ring + perimeter rim highway
    paintRingRoad(GC, GC, 24, 1.05, 24, biomes, heights, walkGrid, buildGrid, 0.22, GS);
    paintRingRoad(GC, GC, 46, 1.05, 28, biomes, heights, walkGrid, buildGrid, 0.95, GS);

    seepNodes.push(
      { tx: 60, tz: 60, variant: 2 },
      { tx: 83, tz: 83, variant: 2 },
      { tx: 60, tz: 83, variant: 2 },
      { tx: 83, tz: 60, variant: 2 },
      { tx: 32, tz: 32, variant: 1 },
      { tx: 111, tz: 111, variant: 1 },
      { tx: 32, tz: 111, variant: 1 },
      { tx: 111, tz: 32, variant: 1 }
    );
    salvageNodes.push(
      { tx: 42, tz: 42 },
      { tx: 101, tz: 101 },
      { tx: 42, tz: 101 },
      { tx: 101, tz: 42 },
      { tx: GC, tz: 48 },
      { tx: GC, tz: 95 }
    );
  } else if (id === 'six_sector_ring') {
    // 6P Megacity: Six perimeter districts orbiting a ring boulevard and contested metro core
    theme = 'megacity';
    baseHeight = 0.2;
    spawns = computeRegularSpawns(6, 55, 150, GS);

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.26;
        biomes[idx] = BIOME.DIRT;
        moisture[idx] = 0.12;
      }
    }

    // 6 compact acid-coolant basins nestled in the mid-ring pockets between spokes
    for (const deg of [0, 60, 120, 180, 240, 300]) {
      const rad = (deg * Math.PI) / 180;
      const p0 = [Math.round(GC + Math.cos(rad) * 33), Math.round(GC + Math.sin(rad) * 33)];
      const p1 = [Math.round(GC + Math.cos(rad) * 41), Math.round(GC + Math.sin(rad) * 41)];
      paintSeepStream([p0, p1], 1.8, 4.3, biomes, heights, moisture, walkGrid, buildGrid, seed + deg, GS);
    }

    // Outer corner cliffs
    for (const [cx, cz, cr] of [
      [10, 10, 6.2],
      [133, 10, 6.2],
      [10, 133, 6.2],
      [133, 133, 6.2],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.3, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns, GS);
    }

    // Crisp 2-tile metro ring boulevards + 6 radial spokes to compact central intersection
    paintRingRoad(GC, GC, 23, 1.05, 24, biomes, heights, walkGrid, buildGrid, 0.14, GS);
    paintRingRoad(GC, GC, 48, 1.05, 30, biomes, heights, walkGrid, buildGrid, 0.14, GS);
    paintSpawnSpokesAndRing(spawns, 1.05, biomes, heights, walkGrid, buildGrid, 0.14, 2.5, GS);

    for (const deg of [0, 60, 120, 180, 240, 300]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 16), tz: Math.round(GC + Math.sin(rad) * 16), variant: 2 });
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 56), tz: Math.round(GC + Math.sin(rad) * 56), variant: 1 });
      salvageNodes.push({ tx: Math.round(GC + Math.cos(rad) * 28), tz: Math.round(GC + Math.sin(rad) * 28) });
    }
  } else if (id === 'spire_citadel_hex') {
    // 6P Voltaic Caldera: Six symmetrical bastions converging on an elevated Voltaic citadel
    theme = 'voltaic_caldera';
    baseHeight = 0.85;
    spawns = computeRegularSpawns(6, 55, 150, GS);

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const dCenter = Math.hypot(tx - GC, tz - GC);
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        if (dCenter < 16.5) {
          // Elevated central Voltaic Citadel plateau
          biomes[idx] = BIOME.DIRT;
          heights[idx] = 1.35 + (n - 0.5) * 0.2;
          moisture[idx] = 0.2;
        } else if (dCenter < 19.5) {
          // Citadel cliff wall (bridged by 6 ramps)
          biomes[idx] = BIOME.CLIFF;
          heights[idx] = 1.65;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCenter < 25.5) {
          // Sunken glowing acid moat encircling the citadel
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.82;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCenter < 31.0) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.2;
          moisture[idx] = clamp(1.0 - (dCenter - 25.5) / 6.0, 0.58, 0.96);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.38 + smoothstep(32, 54, dCenter) * 0.85;
          moisture[idx] = clamp(0.45 * (1.0 - (dCenter - 31.0) / 18.0), 0.12, 0.45);
        }
      }
    }

    // 6 wide bridge-ramps crossing the acid moat and climbing onto the central citadel
    for (let i = 0; i < spawns.length; i++) {
      const s = spawns[i];
      const dx = GC - s.tx;
      const dz = GC - s.tz;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const moatOuter = [Math.round(GC - ux * 33), Math.round(GC - uz * 33)];
      const citadelEdge = [Math.round(GC - ux * 13), Math.round(GC - uz * 13)];
      paintAsphaltPolyline(
        [[s.tx, s.tz], moatOuter],
        1.15,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        (t) => lerp(0.85, 0.25, t),
        GS
      );
      paintAsphaltPolyline(
        [moatOuter, citadelEdge],
        1.35,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        (t) => lerp(0.25, 1.35, t),
        GS
      );
    }
    paintDisk(biomes, GC, GC, 2.4, BIOME.ASPHALT, GS);
    paintDisk(heights, GC, GC, 2.4, 1.35, GS);
    paintDisk(walkGrid, GC, GC, 2.4, 1, GS);
    paintDisk(buildGrid, GC, GC, 2.4, 0, GS);
    paintRingRoad(GC, GC, 46, 1.05, 30, biomes, heights, walkGrid, buildGrid, 0.65, GS);

    for (const [cx, cz, cr] of [
      [10, 10, 6.2],
      [133, 10, 6.2],
      [10, 133, 6.2],
      [133, 133, 6.2],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.6, biomes, heights, walkGrid, buildGrid, seed + cx, spawns, GS);
    }

    for (const deg of [0, 60, 120, 180, 240, 300]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 11), tz: Math.round(GC + Math.sin(rad) * 11), variant: 2 });
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 40), tz: Math.round(GC + Math.sin(rad) * 40), variant: 1 });
      salvageNodes.push({ tx: Math.round(GC + Math.cos(rad) * 34), tz: Math.round(GC + Math.sin(rad) * 34) });
    }
  } else if (id === 'grand_causeway') {
    // 'grand_causeway' — 6P Acid Marsh 3v3 Split Theater (3 West vs 3 East across bridged acid canal)
    theme = 'acid_marsh';
    baseHeight = 0.26;
    spawns = [
      { tx: 20, tz: 118 }, // West-South (Slot 0)
      { tx: 123, tz: 25 }, // East-North (Slot 1)
      { tx: 18, tz: GC }, // West-Mid   (Slot 2)
      { tx: 125, tz: GC }, // East-Mid   (Slot 3)
      { tx: 20, tz: 25 }, // West-North (Slot 4)
      { tx: 123, tz: 118 }, // East-South (Slot 5)
    ];

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        const warp = (fbm2D(tx * 0.04, tz * 0.04, seed + 29) - 0.5) * 8.0;
        const dCanal = Math.abs(tx - GC + warp);
        if (dCanal < 6.5) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.92;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCanal < 13.5) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.22;
          moisture[idx] = clamp(1.0 - (dCanal - 6.5) / 7.5, 0.58, 0.96);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.34;
          moisture[idx] = clamp(0.56 - (dCanal - 13.5) * 0.025, 0.14, 0.56);
        }
      }
    }

    // Central fortified Voltaic island inside the grand canal
    paintDisk(biomes, GC, GC, 12.0, BIOME.DIRT, GS);
    paintDisk(heights, GC, GC, 12.0, 0.26, GS);
    paintDisk(walkGrid, GC, GC, 12.0, 1, GS);
    paintDisk(buildGrid, GC, GC, 12.0, 0, GS);

    // Scenic flank rock walls behind north & south edges
    for (const [cx, cz, cr] of [
      [46, 8, 5.0],
      [97, 8, 5.0],
      [46, 135, 5.0],
      [97, 135, 5.0],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.3, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns, GS);
    }

    // 5 crisp 2-tile West <-> East grand causeway bridges + West & East north-south supply highways
    for (const bz of [25, 49, GC, 95, 118]) {
      paintAsphaltPolyline(
        [
          [24, bz - 0.5],
          [119, bz - 0.5],
        ],
        0.95,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        0.28,
        GS
      );
    }
    paintAsphaltPolyline(
      [
        [31.5, 20],
        [31.5, 123],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS
    );
    paintAsphaltPolyline(
      [
        [110.5, 20],
        [110.5, 123],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS
    );
    paintAsphaltPolyline(
      [
        [20, 24.5],
        [32, 24.5],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS
    );
    paintAsphaltPolyline(
      [
        [18, 71.5],
        [32, 71.5],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS
    );
    paintAsphaltPolyline(
      [
        [20, 117.5],
        [32, 117.5],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS
    );
    paintAsphaltPolyline(
      [
        [123, 24.5],
        [111, 24.5],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS
    );
    paintAsphaltPolyline(
      [
        [125, 71.5],
        [111, 71.5],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS
    );
    paintAsphaltPolyline(
      [
        [123, 117.5],
        [111, 117.5],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS
    );

    seepNodes.push(
      { tx: GC, tz: 65, variant: 2 },
      { tx: GC, tz: 79, variant: 2 },
      { tx: 46, tz: 36, variant: 1 },
      { tx: 46, tz: GC, variant: 1 },
      { tx: 46, tz: 108, variant: 1 },
      { tx: 97, tz: 36, variant: 1 },
      { tx: 97, tz: GC, variant: 1 },
      { tx: 97, tz: 108, variant: 1 }
    );
    salvageNodes.push(
      { tx: 52, tz: 25 },
      { tx: 52, tz: GC },
      { tx: 52, tz: 118 },
      { tx: 91, tz: 25 },
      { tx: 91, tz: GC },
      { tx: 91, tz: 118 }
    );
  } else if (id === 'orbital_graveyard') {
    // Expansion 1: Orbital Graveyard (2P/4P default 4P) — pre-Fracture dreadnought crater spine, 5 Singularity Cores, Starfire pockets
    theme = 'voltaic_caldera';
    baseHeight = 0.65;
    preserveRoadElevation = true;
    const pCount = reqPlayers || 4;
    if (pCount === 2) {
      spawns = [
        { tx: 18, tz: 125 },
        { tx: 125, tz: 18 },
      ];
    } else if (pCount === 4) {
      spawns = [
        { tx: 20, tz: 123 },
        { tx: 123, tz: 20 },
        { tx: 20, tz: 20 },
        { tx: 123, tz: 123 },
      ];
    } else {
      spawns = computeRegularSpawns(pCount, 55, 150, GS);
    }

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        const dCenter = Math.hypot(tx - GC, tz - GC);
        const warpZ = (fbm2D(tx * 0.05, tz * 0.05, seed + 41) - 0.5) * 3.2;
        const inTrenchX = tx >= 20 && tx <= 123;
        const dTrench = Math.abs(tz - GC + warpZ);
        if (inTrenchX && dTrench < 8.0) {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = -0.32 + (n - 0.5) * 0.16;
          moisture[idx] = 0.44;
        } else if (inTrenchX && dTrench >= 8.0 && dTrench < 10.6) {
          // Upturned dreadnought trench rim ridges (broken cleanly at bridge crossings)
          biomes[idx] = BIOME.CLIFF;
          heights[idx] = 1.65;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.36 + smoothstep(26, 60, dCenter) * 0.55;
          moisture[idx] = 0.2;
        }
      }
    }

    // 3 glowing reactor impact craters inside the dreadnought spine
    for (const cx of [44, GC, 100]) {
      paintSeepStream(
        [
          [cx - 2, GC],
          [cx + 2, GC],
        ],
        3.8,
        6.2,
        biomes,
        heights,
        moisture,
        walkGrid,
        buildGrid,
        seed + cx,
        GS
      );
    }

    // Outer caldera cliff mesas framing flanks
    for (const [cx, cz, cr] of [
      [10, GC, 5.2],
      [133, GC, 5.2],
      [GC, 10, 5.5],
      [GC, 133, 5.5],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.5, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns, GS);
    }

    // Dreadnought crossing causeway bridges + perimeter ring & spawn spokes
    for (const bx of [44, GC, 100]) {
      paintAsphaltPolyline(
        [
          [bx - 0.5, 59],
          [bx - 0.5, 85],
        ],
        1.25,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        0.25,
        GS
      );
    }
    paintRingRoad(GC, GC, 46, 1.05, 28, biomes, heights, walkGrid, buildGrid, 0.52, GS);
    paintRingRoad(GC, GC, 24, 1.0, 20, biomes, heights, walkGrid, buildGrid, 0.25, GS);
    paintSpawnSpokesAndRing(spawns, 1.1, biomes, heights, walkGrid, buildGrid, null, 0, GS);

    // Starfire Vitrix pockets (variant: 3) along the dreadnought spine + Voltaic outer fields
    seepNodes.push(
      { tx: 58, tz: GC, variant: 3 },
      { tx: 86, tz: GC, variant: 3 },
      { tx: GC, tz: 56, variant: 3 },
      { tx: GC, tz: 88, variant: 3 },
      { tx: 34, tz: 48, variant: 2 },
      { tx: 109, tz: 95, variant: 2 },
      { tx: 34, tz: 95, variant: 2 },
      { tx: 109, tz: 48, variant: 2 }
    );
    salvageNodes.push(
      { tx: 32, tz: GC },
      { tx: 111, tz: GC },
      { tx: 56, tz: 36 },
      { tx: 87, tz: 107 },
      { tx: 56, tz: 107 },
      { tx: 87, tz: 36 }
    );
    expansionHints.explicitBridges = [
      [43.5, 64, 43.5, 80, 1.6],
      [71.5, 64, 71.5, 80, 1.6],
      [99.5, 64, 99.5, 80, 1.6],
    ];
    expansionHints.explicitRelics = [
      [GC, GC],
      [44, 62],
      [100, 82],
      [58, 84],
      [86, 60],
    ];
  } else if (id === 'maglev_ringline') {
    // Expansion 2: Maglev Ringline (4P/6P default 4P) — multi-district city encircled by elevated Maglev Freight Loop + 4 Waystations
    theme = 'megacity';
    baseHeight = 0.22;
    preserveRoadElevation = true;
    const pCount = reqPlayers || 4;
    if (pCount === 2) {
      spawns = [
        { tx: 18, tz: 125 },
        { tx: 125, tz: 18 },
      ];
    } else if (pCount === 4) {
      spawns = [
        { tx: 18, tz: 125 },
        { tx: 125, tz: 18 },
        { tx: 18, tz: 18 },
        { tx: 125, tz: 125 },
      ];
    } else {
      spawns = computeRegularSpawns(pCount, 55, 150, GS);
    }

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.22;
        biomes[idx] = BIOME.DIRT;
        moisture[idx] = 0.14;
      }
    }

    // Elevated Maglev Freight Ring embankment & track corridor (r ~ 36 octagonal loop)
    const maglevPts = [
      [GC, 34],
      [98, 44],
      [108, GC],
      [98, 100],
      [GC, 110],
      [46, 100],
      [36, GC],
      [46, 44],
    ];
    const maglevClosed = [...maglevPts, maglevPts[0]];
    paintAsphaltPolyline(maglevClosed, 2.2, biomes, heights, walkGrid, buildGrid, 0.72, GS);
    // Gentle sloped outer/inner shoulders along the maglev embankment
    for (let tz = 28; tz <= 116; tz++) {
      for (let tx = 28; tx <= 116; tx++) {
        const idx = tz * GS + tx;
        if (biomes[idx] === BIOME.ASPHALT) continue;
        let minD = Infinity;
        for (let i = 0; i < maglevPts.length; i++) {
          const [ax, az] = maglevPts[i];
          const [bx, bz] = maglevPts[(i + 1) % maglevPts.length];
          const d = distToSegment(tx, tz, ax, az, bx, bz);
          if (d < minD) minD = d;
        }
        if (minD < 4.5) {
          heights[idx] = lerp(0.72, 0.16, (minD - 2.2) / 2.3);
        }
      }
    }

    // 4 dedicated Waystation plazas at GN/E/S/W of the loop
    const wsCoords = [
      [GC, 34],
      [108, GC],
      [GC, 110],
      [36, GC],
    ];
    for (const [wx, wz] of wsCoords) {
      paintDisk(biomes, wx, wz, 3.6, BIOME.ASPHALT, GS);
      paintDisk(heights, wx, wz, 3.6, 0.72, GS);
      paintDisk(walkGrid, wx, wz, 3.6, 1, GS);
    }

    // Coolant basins inside the 4 urban quadrants + orthogonal boulevards
    paintSeepStream(
      [
        [52, 52],
        [57, 57],
      ],
      1.8,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 1,
      GS
    );
    paintSeepStream(
      [
        [91, 52],
        [86, 57],
      ],
      1.8,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 2,
      GS
    );
    paintSeepStream(
      [
        [52, 91],
        [57, 86],
      ],
      1.8,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 3,
      GS
    );
    paintSeepStream(
      [
        [91, 91],
        [86, 86],
      ],
      1.8,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 4,
      GS
    );

    paintAsphaltPolyline(
      [
        [12, 71.5],
        [131, 71.5],
      ],
      1.0,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      null,
      GS
    );
    paintAsphaltPolyline(
      [
        [71.5, 12],
        [71.5, 131],
      ],
      1.0,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      null,
      GS
    );
    paintSpawnSpokesAndRing(spawns, 1.05, biomes, heights, walkGrid, buildGrid, null, 2.6, GS);

    seepNodes.push(
      { tx: 60, tz: 60, variant: 2 },
      { tx: 83, tz: 83, variant: 2 },
      { tx: 60, tz: 83, variant: 2 },
      { tx: 83, tz: 60, variant: 2 },
      { tx: GC, tz: 20, variant: 1 },
      { tx: GC, tz: 123, variant: 1 },
      { tx: 20, tz: GC, variant: 1 },
      { tx: 123, tz: GC, variant: 1 }
    );
    salvageNodes.push(
      { tx: 46, tz: GC },
      { tx: 97, tz: GC },
      { tx: GC, tz: 46 },
      { tx: GC, tz: 97 },
      { tx: 34, tz: 34 },
      { tx: 109, tz: 109 }
    );
    expansionHints.explicitMaglev = maglevPts;
    expansionHints.explicitWaystations = [
      [GC, 34, 0],
      [108, GC, 2],
      [GC, 110, 4],
      [36, GC, 6],
    ];
    expansionHints.explicitGarrisons = [
      [54, 48],
      [89, 95],
      [54, 95],
      [89, 48],
      [48, GC],
      [95, GC],
    ];
  } else if (id === 'shattered_causeway') {
    // Expansion 3: Shattered Causeway (2P/4P default 2P) — 5 destructible bridges over wide glowing acid sea + island vaults
    theme = 'acid_marsh';
    baseHeight = 0.3;
    const pCount = reqPlayers || 2;
    if (pCount === 2) {
      spawns = [
        { tx: 18, tz: GC },
        { tx: 125, tz: GC },
      ];
    } else if (pCount === 3) {
      spawns = [
        { tx: 20, tz: 118 },
        { tx: 123, tz: GC },
        { tx: 20, tz: 25 },
      ];
    } else if (pCount === 4) {
      spawns = [
        { tx: 20, tz: 118 },
        { tx: 123, tz: 25 },
        { tx: 20, tz: 25 },
        { tx: 123, tz: 118 },
      ];
    } else {
      spawns = [
        { tx: 20, tz: 118 },
        { tx: 123, tz: 25 },
        { tx: 18, tz: GC },
        { tx: 125, tz: GC },
        { tx: 20, tz: 25 },
        { tx: 123, tz: 118 },
      ];
    }

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        const warp = (fbm2D(tx * 0.04, tz * 0.04, seed + 61) - 0.5) * 4.5;
        const dSea = Math.abs(tx - GC + warp);
        if (dSea < 13.5) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.95;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dSea < 19.5) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.22;
          moisture[idx] = clamp(1.0 - (dSea - 13.5) / 6.5, 0.58, 0.96);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.32;
          moisture[idx] = clamp(0.55 - (dSea - 19.5) * 0.03, 0.14, 0.55);
        }
      }
    }

    // 4 fortified mid-sea Vault Islands alternating piers to West & East shores (never creating a dry bypass)
    const islandSpecs = [
      { cx: GC, cz: 36, shoreX: 54 },
      { cx: GC, cz: 60, shoreX: 89 },
      { cx: GC, cz: 84, shoreX: 54 },
      { cx: GC, cz: 108, shoreX: 89 },
    ];
    for (const isl of islandSpecs) {
      paintDisk(biomes, isl.cx, isl.cz, 5.2, BIOME.DIRT, GS);
      paintDisk(heights, isl.cx, isl.cz, 5.2, 0.3, GS);
      paintDisk(walkGrid, isl.cx, isl.cz, 5.2, 1, GS);
      paintDisk(buildGrid, isl.cx, isl.cz, 5.2, 0, GS);
      paintAsphaltPolyline(
        [
          [isl.shoreX, isl.cz],
          [isl.cx, isl.cz],
        ],
        1.1,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        0.3,
        GS
      );
    }

    // 5 major destructible East-West highway causeway bridges across the acid sea
    const bridgeRows = [24, 48, GC, 96, 120];
    for (const bz of bridgeRows) {
      paintAsphaltPolyline(
        [
          [24, bz - 0.5],
          [119, bz - 0.5],
        ],
        1.25,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        0.32,
        GS
      );
    }
    // West & East coastal supply highways linking all 5 bridgeheads and spawns
    paintAsphaltPolyline(
      [
        [32, 18],
        [32, 125],
      ],
      1.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.32,
      GS
    );
    paintAsphaltPolyline(
      [
        [111, 18],
        [111, 125],
      ],
      1.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.32,
      GS
    );
    for (const s of spawns) {
      const targetX = s.tx < GC ? 32 : 111;
      paintAsphaltPolyline(
        [
          [s.tx, s.tz],
          [targetX, s.tz],
        ],
        1.05,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        0.32,
        GS
      );
    }

    seepNodes.push(
      { tx: 46, tz: 36, variant: 2 },
      { tx: 97, tz: 36, variant: 2 },
      { tx: 46, tz: 108, variant: 2 },
      { tx: 97, tz: 108, variant: 2 },
      { tx: 42, tz: GC, variant: 1 },
      { tx: 101, tz: GC, variant: 1 },
      { tx: 38, tz: 54, variant: 1 },
      { tx: 105, tz: 89, variant: 1 }
    );
    salvageNodes.push(
      { tx: 46, tz: 24 },
      { tx: 97, tz: 24 },
      { tx: 46, tz: 120 },
      { tx: 97, tz: 120 },
      { tx: 48, tz: GC },
      { tx: 95, tz: GC }
    );
    expansionHints.explicitBridges = bridgeRows.map((bz) => [56, bz - 0.5, 87, bz - 0.5, 1.6]);
    expansionHints.explicitVaults = islandSpecs.map((isl) => [isl.cx, isl.cz]);
  } else if (id === 'resonator_spire') {
    // Expansion 4: Resonator Spire (3P/6P default 6P) — terraced hill climbing to 3 central elevated Sacred Resonators for KOTH
    theme = 'voltaic_caldera';
    baseHeight = 0.45;
    preserveRoadElevation = true;
    const pCount = reqPlayers || 6;
    const angleOff = pCount === 3 || pCount === 6 ? 150 : 135;
    spawns = computeRegularSpawns(pCount, 56, angleOff, GS);

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const dCenter = Math.hypot(tx - GC, tz - GC);
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        if (dCenter < 20.0) {
          // Tier 3: Top Sacred Citadel Plateau
          biomes[idx] = BIOME.DIRT;
          heights[idx] = 2.05 + (n - 0.5) * 0.14;
          moisture[idx] = 0.16;
        } else if (dCenter < 22.8) {
          // Upper cliff wall
          biomes[idx] = BIOME.CLIFF;
          heights[idx] = 2.15;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCenter < 37.0) {
          // Tier 2: Middle Terrace Ring
          biomes[idx] = BIOME.DIRT;
          heights[idx] = 1.25 + (n - 0.5) * 0.18;
          moisture[idx] = 0.18;
        } else if (dCenter < 39.8) {
          // Lower cliff wall
          biomes[idx] = BIOME.CLIFF;
          heights[idx] = 1.35;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else {
          // Tier 1: Outer Foothills
          biomes[idx] = BIOME.DIRT;
          heights[idx] = 0.45 + (n - 0.5) * 0.24;
          moisture[idx] = 0.2;
        }
      }
    }

    // 6 wide paved climb ramps from outer foothills -> mid terrace -> top Sacred Citadel
    const rampCount = 6;
    for (let i = 0; i < rampCount; i++) {
      const rad = ((i * 60 + 30) * Math.PI) / 180;
      const ux = Math.cos(rad);
      const uz = Math.sin(rad);
      const foot = [Math.round(GC + ux * 45), Math.round(GC + uz * 45)];
      const mid = [Math.round(GC + ux * 31), Math.round(GC + uz * 31)];
      const top = [Math.round(GC + ux * 16), Math.round(GC + uz * 16)];
      paintAsphaltPolyline([foot, mid], 1.45, biomes, heights, walkGrid, buildGrid, (t) => lerp(0.45, 1.25, t), GS);
      paintAsphaltPolyline([mid, top], 1.45, biomes, heights, walkGrid, buildGrid, (t) => lerp(1.25, 2.05, t), GS);
    }
    paintRingRoad(GC, GC, 30, 1.05, 24, biomes, heights, walkGrid, buildGrid, 1.25, GS);
    paintRingRoad(GC, GC, 15, 1.0, 18, biomes, heights, walkGrid, buildGrid, 2.05, GS);
    paintRingRoad(GC, GC, 50, 1.05, 30, biomes, heights, walkGrid, buildGrid, 0.45, GS);
    for (const s of spawns) {
      const dx = GC - s.tx;
      const dz = GC - s.tz;
      const len = Math.hypot(dx, dz) || 1;
      const rim = [Math.round(GC - (dx / len) * 48), Math.round(GC - (dz / len) * 48)];
      paintAsphaltPolyline([[s.tx, s.tz], rim], 1.1, biomes, heights, walkGrid, buildGrid, 0.45, GS);
    }

    // 3 prominent elevated concrete pads for the 3 central Sacred Resonators
    const sacredTargets = [
      [GC, 62],
      [63, 77],
      [81, 77],
    ];
    for (const [sx, sz] of sacredTargets) {
      paintDisk(biomes, sx, sz, 3.0, BIOME.ASPHALT, GS);
      paintDisk(heights, sx, sz, 3.0, 2.05, GS);
      paintDisk(walkGrid, sx, sz, 3.0, 1, GS);
    }

    for (const deg of [0, 60, 120, 180, 240, 300]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({
        tx: Math.round(GC + Math.cos(rad) * 48),
        tz: Math.round(GC + Math.sin(rad) * 48),
        variant: deg % 120 === 0 ? 2 : 1,
      });
      salvageNodes.push({ tx: Math.round(GC + Math.cos(rad) * 30), tz: Math.round(GC + Math.sin(rad) * 30) });
    }
    expansionHints.explicitSacred = sacredTargets;
    expansionHints.sacredMinHeight = 1.85;
  } else if (id === 'blackout_megaplex') {
    // Expansion 5: Blackout Megaplex (2P/4P default 2P) — neon-rain night map with Overwatch Sensor Spires & frequent Ion Storms
    theme = 'megacity';
    baseHeight = 0.18;
    const pCount = reqPlayers || 2;
    if (pCount === 2) {
      spawns = [
        { tx: 18, tz: 125 },
        { tx: 125, tz: 18 },
      ];
    } else if (pCount === 4) {
      spawns = [
        { tx: 18, tz: 125 },
        { tx: 125, tz: 18 },
        { tx: 18, tz: 18 },
        { tx: 125, tz: 125 },
      ];
    } else {
      spawns = computeRegularSpawns(pCount, 54, 150, GS);
    }

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.22;
        biomes[idx] = BIOME.DIRT;
        moisture[idx] = 0.2;
      }
    }

    // Neon-acid industrial cooling pockets flanking the central Overwatch corridor
    paintSeepStream(
      [
        [34, 52],
        [38, 60],
      ],
      2.0,
      4.6,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 11,
      GS
    );
    paintSeepStream(
      [
        [109, 91],
        [105, 83],
      ],
      2.0,
      4.6,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 17,
      GS
    );
    paintSeepStream(
      [
        [52, 34],
        [60, 38],
      ],
      1.9,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 23,
      GS
    );
    paintSeepStream(
      [
        [91, 109],
        [83, 105],
      ],
      1.9,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 29,
      GS
    );

    paintAsphaltPolyline(
      [
        [12, 71.5],
        [131, 71.5],
      ],
      1.0,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.14,
      GS
    );
    paintAsphaltPolyline(
      [
        [71.5, 12],
        [71.5, 131],
      ],
      1.0,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.14,
      GS
    );
    paintSpawnSpokesAndRing(spawns, 1.05, biomes, heights, walkGrid, buildGrid, 0.14, 2.8, GS);

    seepNodes.push(
      { tx: 56, tz: 56, variant: 2 },
      { tx: 87, tz: 87, variant: 2 },
      { tx: 56, tz: 87, variant: 1 },
      { tx: 87, tz: 56, variant: 1 },
      { tx: 30, tz: 90, variant: 1 },
      { tx: 113, tz: 53, variant: 1 }
    );
    salvageNodes.push(
      { tx: 46, tz: GC },
      { tx: 97, tz: GC },
      { tx: GC, tz: 42 },
      { tx: GC, tz: 101 },
      { tx: 36, tz: 36 },
      { tx: 107, tz: 107 }
    );
  } else if (id === 'sunken_harbor') {
    // Wave 2 Signature 1: Sunken Harbor (2P default, 4P supported) — Flooded coastal bays, bridges & shallow fords
    theme = 'megacity';
    baseHeight = 0.24;
    preserveRoadElevation = true;
    const pCount = reqPlayers || 2;
    if (pCount === 2) {
      spawns = [
        { tx: 18, tz: 124 },
        { tx: 125, tz: 19 },
      ];
    } else if (pCount === 4) {
      spawns = [
        { tx: 18, tz: 124 },
        { tx: 125, tz: 19 },
        { tx: 18, tz: 19 },
        { tx: 125, tz: 124 },
      ];
    } else {
      spawns = computeRegularSpawns(pCount, 55, 135, GS);
    }

    for (let i = 0; i < GN; i++) {
      biomes[i] = BIOME.DIRT;
      moisture[i] = 0.28;
    }
    paintRollingHills(heights, biomes, seed, { baseHeight: 0.26, amplitude: 0.44, frequency: 0.036 }, GS);

    // Flanking coastal headland plateaus (>= 1.8m) with smooth switchback ramps
    paintTerracedPlateau(26, 90, 9, 8, 1.98, biomes, heights, walkGrid, buildGrid, seed + 11, spawns, {}, GS);
    paintTerracedPlateau(117, 53, 9, 8, 1.98, biomes, heights, walkGrid, buildGrid, seed + 17, spawns, {}, GS);
    paintSwitchbackRamp(
      [
        [26, 102],
        [35, 100],
        [29, 92],
      ],
      1.8,
      0.26,
      1.98,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [117, 41],
        [108, 43],
        [114, 51],
      ],
      1.8,
      0.26,
      1.98,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );

    // Flooded deep teal-blue harbor channel & twin tidal bays bisecting the port
    paintWaterStream(
      [
        [6, 44],
        [38, 52],
        [GC, GC],
        [106, 92],
        [137, 100],
      ],
      7.5,
      10.5,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 31,
      GS
    );
    paintWaterBay(48, 58, 12, 10, biomes, heights, moisture, walkGrid, buildGrid, seed + 41, GS);
    paintWaterBay(95, 86, 12, 10, biomes, heights, moisture, walkGrid, buildGrid, seed + 43, GS);
    paintWaterBay(GC, GC, 14, 11, biomes, heights, moisture, walkGrid, buildGrid, seed + 47, GS);

    // Shallow navigable BIOME.FORD crossings flanking the bridges
    paintFordCrossing(21, 35, 21, 58, 2.5, biomes, heights, moisture, walkGrid, buildGrid, -0.22, GS);
    paintFordCrossing(56, 48, 56, 76, 2.5, biomes, heights, moisture, walkGrid, buildGrid, -0.22, GS);
    paintFordCrossing(88, 68, 88, 96, 2.5, biomes, heights, moisture, walkGrid, buildGrid, -0.22, GS);
    paintFordCrossing(122, 86, 122, 109, 2.5, biomes, heights, moisture, walkGrid, buildGrid, -0.22, GS);

    // 3 Destructible harbor highway bridges + waterfront boulevards
    paintAsphaltPolyline(
      [
        [38, 34],
        [38, 70],
      ],
      1.35,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.3,
      GS
    );
    paintAsphaltPolyline(
      [
        [GC, 50],
        [GC, 94],
      ],
      1.45,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.3,
      GS
    );
    paintAsphaltPolyline(
      [
        [106, 74],
        [106, 110],
      ],
      1.35,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.3,
      GS
    );
    paintAsphaltPolyline(
      [
        [18, 108],
        [38, 108],
        [GC, 94],
        [106, 110],
        [125, 110],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.26,
      GS
    );
    paintAsphaltPolyline(
      [
        [18, 34],
        [38, 34],
        [GC, 50],
        [106, 34],
        [125, 34],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.26,
      GS
    );
    for (const s of spawns) {
      const targetZ = s.tz > GC ? 108 : 34;
      paintAsphaltPolyline(
        [
          [s.tx, s.tz],
          [s.tx, targetZ],
        ],
        1.1,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        0.24,
        GS
      );
    }

    seepNodes.push(
      { tx: 42, tz: 88, variant: 2 },
      { tx: 101, tz: 55, variant: 2 },
      { tx: 30, tz: 112, variant: 1 },
      { tx: 113, tz: 31, variant: 1 },
      { tx: 60, tz: 104, variant: 1 },
      { tx: 83, tz: 39, variant: 1 }
    );
    salvageNodes.push(
      { tx: 38, tz: 74 },
      { tx: 106, tz: 70 },
      { tx: GC, tz: 46 },
      { tx: GC, tz: 98 },
      { tx: 28, tz: 66 },
      { tx: 115, tz: 77 }
    );
    roadGridLines = [24, 48, 96, 120];
    expansionHints.explicitBridges = [
      [38, 42, 38, 62, 1.6],
      [GC, 58, GC, 86, 1.6],
      [106, 82, 106, 102, 1.6],
    ];
    expansionHints.explicitTransformers = [
      [38, 76],
      [106, 68],
      [GC, 48],
      [GC, 96],
    ];
    expansionHints.explicitStealthParks = [
      [50, 98],
      [93, 45],
      [26, 76],
    ];
  } else if (id === 'terrace_mesa') {
    // Wave 2 Signature 2: Terrace Mesa (2P default, 4P supported) — Multi-tier plateaus + switchback ramps + geo-vents
    theme = 'wasteland';
    baseHeight = 0.28;
    preserveRoadElevation = true;
    const pCount = reqPlayers || 2;
    if (pCount === 2) {
      spawns = [
        { tx: 16, tz: 127 },
        { tx: 127, tz: 16 },
      ];
    } else if (pCount === 4) {
      spawns = [
        { tx: 18, tz: 125 },
        { tx: 125, tz: 18 },
        { tx: 18, tz: 18 },
        { tx: 125, tz: 125 },
      ];
    } else {
      spawns = computeRegularSpawns(pCount, 56, 135, GS);
    }

    for (let i = 0; i < GN; i++) {
      biomes[i] = BIOME.DIRT;
      moisture[i] = 0.14;
    }
    paintRollingHills(heights, biomes, seed, { baseHeight: 0.28, amplitude: 0.45, frequency: 0.038 }, GS);

    // Canyon oasis water stream + shallow fords in outer NW/SE flanks
    paintWaterStream(
      [
        [12, 66],
        [24, 74],
        [32, 82],
      ],
      2.6,
      4.6,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 13,
      GS
    );
    paintWaterStream(
      [
        [131, 77],
        [119, 69],
        [111, 61],
      ],
      2.6,
      4.6,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 19,
      GS
    );
    paintFordCrossing(18, 66, 26, 78, 2.2, biomes, heights, moisture, walkGrid, buildGrid, -0.2, GS);
    paintFordCrossing(125, 77, 117, 65, 2.2, biomes, heights, moisture, walkGrid, buildGrid, -0.2, GS);

    // Multi-tier buildable plateaus (>= 1.8m)
    paintTerracedPlateau(GC, GC, 22, 22, 2.05, biomes, heights, walkGrid, buildGrid, seed + 23, spawns, {}, GS);
    paintTerracedPlateau(GC, GC, 11, 11, 2.95, biomes, heights, walkGrid, buildGrid, seed + 29, spawns, {}, GS);
    paintTerracedPlateau(38, 46, 12, 11, 2.15, biomes, heights, walkGrid, buildGrid, seed + 37, spawns, {}, GS);
    paintTerracedPlateau(106, 98, 12, 11, 2.15, biomes, heights, walkGrid, buildGrid, seed + 41, spawns, {}, GS);

    // Smooth driveable switchback ramps (BIOME.RAMP) climbing Tier 1 -> Tier 2 -> Tier 3
    paintSwitchbackRamp(
      [
        [42, 88],
        [52, 92],
        [55, 80],
      ],
      2.1,
      0.28,
      2.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [102, 56],
        [92, 52],
        [89, 64],
      ],
      2.1,
      0.28,
      2.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [56, 62],
        [60, 56],
        [66, 64],
      ],
      1.9,
      2.05,
      2.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [88, 82],
        [84, 88],
        [78, 80],
      ],
      1.9,
      2.05,
      2.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [24, 58],
        [32, 62],
        [35, 51],
      ],
      1.9,
      0.28,
      2.15,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [120, 86],
        [112, 82],
        [109, 93],
      ],
      1.9,
      0.28,
      2.15,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );

    // Connecting valley highways to switchback bases
    paintAsphaltPolyline(
      [
        [24, 120],
        [42, 88],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS
    );
    paintAsphaltPolyline(
      [
        [120, 24],
        [102, 56],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS
    );
    paintAsphaltPolyline(
      [
        [24, 112],
        [24, 58],
      ],
      1.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS
    );
    paintAsphaltPolyline(
      [
        [120, 32],
        [120, 86],
      ],
      1.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS
    );

    seepNodes.push(
      { tx: GC, tz: GC, variant: 3 },
      { tx: 38, tz: 46, variant: 2 },
      { tx: 106, tz: 98, variant: 2 },
      { tx: 46, tz: 106, variant: 1 },
      { tx: 97, tz: 37, variant: 1 },
      { tx: 60, tz: 120, variant: 1 },
      { tx: 83, tz: 23, variant: 1 }
    );
    salvageNodes.push(
      { tx: 58, tz: GC },
      { tx: 86, tz: GC },
      { tx: 38, tz: 88 },
      { tx: 106, tz: 56 },
      { tx: 54, tz: 34 },
      { tx: 89, tz: 109 }
    );
    roadGridLines = [22, 122];
    expansionHints.explicitGeoVents = [
      [GC, 64],
      [GC, 80],
      [38, 40],
      [106, 104],
      [48, 104],
    ];
    expansionHints.explicitSacred = [
      [GC, 66],
      [66, 77],
      [78, 77],
    ];
    expansionHints.sacredMinHeight = 1.85;
  } else if (id === 'neon_undercity') {
    // Wave 2 Signature 3: Neon Undercity (4P default, 2P supported) — Cyberpunk avenues + stealth bio-parks + street transformers
    theme = 'megacity';
    baseHeight = 0.2;
    preserveRoadElevation = true;
    const pCount = reqPlayers || 4;
    if (pCount === 2) {
      spawns = [
        { tx: 18, tz: 125 },
        { tx: 125, tz: 18 },
      ];
    } else {
      spawns = [
        { tx: 18, tz: 125 },
        { tx: 125, tz: 18 },
        { tx: 18, tz: 18 },
        { tx: 125, tz: 125 },
      ];
    }

    for (let i = 0; i < GN; i++) {
      biomes[i] = BIOME.DIRT;
      moisture[i] = 0.18;
    }
    paintRollingHills(heights, biomes, seed, { baseHeight: 0.2, amplitude: 0.22, frequency: 0.04 }, GS);

    // Central elevated Sky-Plaza terrace (>= 1.8m) with 4 switchback ramps
    paintTerracedPlateau(GC, GC, 16, 16, 1.95, biomes, heights, walkGrid, buildGrid, seed + 17, spawns, {}, GS);
    paintSwitchbackRamp(
      [
        [GC, 48],
        [64, 51],
        [68, 59],
      ],
      1.9,
      0.2,
      1.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [GC, 96],
        [80, 93],
        [76, 85],
      ],
      1.9,
      0.2,
      1.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [48, GC],
        [51, 80],
        [59, 76],
      ],
      1.9,
      0.2,
      1.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [96, GC],
        [93, 64],
        [85, 68],
      ],
      1.9,
      0.2,
      1.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );

    // Urban cooling canals (BIOME.WATER) with shallow maintenance fords & highway bridges
    paintWaterStream(
      [
        [40, 26],
        [40, 56],
      ],
      2.6,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 51,
      GS
    );
    paintWaterStream(
      [
        [103, 88],
        [103, 118],
      ],
      2.6,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 53,
      GS
    );
    paintFordCrossing(36, 36, 44, 36, 2.2, biomes, heights, moisture, walkGrid, buildGrid, -0.2, GS);
    paintFordCrossing(99, 108, 107, 108, 2.2, biomes, heights, moisture, walkGrid, buildGrid, -0.2, GS);

    // Wide cyberpunk boulevard grid & outer ring
    paintAsphaltPolyline(
      [
        [32, 48],
        [48, 48],
      ],
      1.25,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.22,
      GS
    );
    paintAsphaltPolyline(
      [
        [96, 96],
        [112, 96],
      ],
      1.25,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.22,
      GS
    );
    paintRingRoad(GC, GC, 42, 1.15, 24, biomes, heights, walkGrid, buildGrid, 0.2, GS);
    paintSpawnSpokesAndRing(spawns, 1.1, biomes, heights, walkGrid, buildGrid, null, 0, GS);

    seepNodes.push(
      { tx: GC, tz: GC, variant: 3 },
      { tx: 54, tz: 54, variant: 2 },
      { tx: 89, tz: 89, variant: 2 },
      { tx: 54, tz: 89, variant: 1 },
      { tx: 89, tz: 54, variant: 1 },
      { tx: 28, tz: GC, variant: 1 },
      { tx: 115, tz: GC, variant: 1 }
    );
    salvageNodes.push(
      { tx: 46, tz: 96 },
      { tx: 97, tz: 46 },
      { tx: 30, tz: GC },
      { tx: 113, tz: GC },
      { tx: GC, tz: 30 },
      { tx: GC, tz: 113 }
    );
    roadGridLines = [24, 48, 96, 120];
    expansionHints.explicitBridges = [
      [34, 48, 46, 48, 1.5],
      [98, 96, 110, 96, 1.5],
    ];
    expansionHints.explicitStealthParks = [
      [34, 88],
      [109, 55],
      [55, 34],
      [88, 109],
      [GC, GC],
    ];
    expansionHints.explicitTransformers = [
      [48, 48],
      [96, 96],
      [48, 96],
      [96, 48],
      [GC, 46],
      [GC, 98],
    ];
  } else if (id === 'nomad_badlands') {
    // Wave 2 Signature 4: Nomad Badlands (6P default, 3P supported) — Badlands mesas + cryo leaks + broad armor dunes
    theme = 'wasteland';
    baseHeight = 0.28;
    preserveRoadElevation = true;
    const pCount = reqPlayers || 6;
    spawns = computeRegularSpawns(pCount, 56, 150, GS);

    for (let i = 0; i < GN; i++) {
      biomes[i] = BIOME.DIRT;
      moisture[i] = 0.12;
    }
    paintRollingHills(
      heights,
      biomes,
      seed,
      { baseHeight: 0.3, amplitude: 0.48, frequency: 0.03, duneWeight: 0.55, duneAngle: 0.58 },
      GS
    );

    // Badlands oasis channel & shallow fords in mid-outer sector
    paintWaterStream(
      [
        [26, 92],
        [38, GC],
        [26, 52],
      ],
      2.5,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 71,
      GS
    );
    paintWaterStream(
      [
        [117, 52],
        [105, GC],
        [117, 92],
      ],
      2.5,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 73,
      GS
    );
    paintFordCrossing(28, GC, 42, GC, 2.4, biomes, heights, moisture, walkGrid, buildGrid, -0.18, GS);
    paintFordCrossing(101, GC, 115, GC, 2.4, biomes, heights, moisture, walkGrid, buildGrid, -0.18, GS);
    paintFordCrossing(68, 30, 76, 30, 2.2, biomes, heights, moisture, walkGrid, buildGrid, -0.18, GS);

    // Central high badlands mesa + 3 flanking terraced mesas (>= 1.8m) with smooth switchback ramps
    paintTerracedPlateau(GC, GC, 13, 13, 2.25, biomes, heights, walkGrid, buildGrid, seed + 83, spawns, {}, GS);
    paintSwitchbackRamp(
      [
        [54, 76],
        [56, 66],
        [62, 70],
      ],
      1.9,
      0.35,
      2.25,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [90, 68],
        [88, 78],
        [82, 74],
      ],
      1.9,
      0.35,
      2.25,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );

    for (const deg of [30, 150, 270]) {
      const rad = (deg * Math.PI) / 180;
      const mx = Math.round(GC + Math.cos(rad) * 32);
      const mz = Math.round(GC + Math.sin(rad) * 32);
      paintTerracedPlateau(mx, mz, 9, 9, 2.05, biomes, heights, walkGrid, buildGrid, seed + deg, spawns, {}, GS);
      const rx0 = Math.round(GC + Math.cos(rad) * 44);
      const rz0 = Math.round(GC + Math.sin(rad) * 44);
      const rxMid = Math.round(rx0 - Math.sin(rad) * 6);
      const rzMid = Math.round(rz0 + Math.cos(rad) * 6);
      const rxTop = Math.round(GC + Math.cos(rad) * 36);
      const rzTop = Math.round(GC + Math.sin(rad) * 36);
      paintSwitchbackRamp(
        [
          [rx0, rz0],
          [rxMid, rzMid],
          [rxTop, rzTop],
        ],
        1.8,
        0.32,
        2.05,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        GS
      );
    }

    // Broad outer armor ring road + spokes
    paintRingRoad(GC, GC, 48, 1.15, 24, biomes, heights, walkGrid, buildGrid, null, GS);
    paintSpawnSpokesAndRing(spawns, 1.1, biomes, heights, walkGrid, buildGrid, null, 0, GS);

    for (let i = 0; i < 6; i++) {
      const rad = (i * 60 * Math.PI) / 180;
      seepNodes.push({
        tx: clamp(Math.round(GC + Math.cos(rad) * 26), 10, GS - 11),
        tz: clamp(Math.round(GC + Math.sin(rad) * 26), 10, GS - 11),
        variant: i % 2 === 0 ? 2 : 1,
      });
      salvageNodes.push({
        tx: clamp(Math.round(GC + Math.cos(rad) * (i % 2 === 0 ? 46 : 36)), 12, GS - 13),
        tz: clamp(Math.round(GC + Math.sin(rad) * (i % 2 === 0 ? 46 : 36)), 12, GS - 13),
      });
    }
    roadGridLines = [26, 118];
    expansionHints.explicitCryoLeaks = [
      [50, 50],
      [93, 93],
      [50, 93],
      [93, 50],
      [GC, 42],
    ];
    expansionHints.explicitGeoVents = [
      [GC, GC],
      [44, GC],
      [99, GC],
    ];
  }

  return {
    genHeights: heights,
    genBiomes: biomes,
    genMoisture: moisture,
    genWalkGrid: walkGrid,
    genBuildGrid: buildGrid,
    spawns,
    seepNodes,
    salvageNodes,
    baseHeight,
    theme,
    roadGridLines,
    preserveRoadElevation,
    expansionHints,
  };
}

export function generateMap(mapId = 'rustbasin', customSeed, procOpts = null) {
  const extraOpts =
    customSeed && typeof customSeed === 'object'
      ? customSeed
      : procOpts && typeof procOpts === 'object'
        ? procOpts
        : null;
  const previewOnly = !!extraOpts?.previewOnly;

  if (mapId === 'procedural') {
    const opts = extraOpts ? { ...extraOpts } : {};
    if (customSeed !== undefined && typeof customSeed !== 'object') {
      opts.seed = customSeed;
    }
    return generateProceduralMap(opts);
  }

  const id = MAP_SEEDS[mapId] ? mapId : 'rustbasin';
  const expansionMeta = EXPANSION_MAP_BY_ID[id] || WAVE2_MAP_BY_ID[id] || null;
  const isWave2 = !!WAVE2_MAP_BY_ID[id];
  const reqPlayers = [2, 3, 4, 6].includes(Number(extraOpts?.players))
    ? Number(extraOpts.players)
    : expansionMeta?.players || null;
  const rawSeed = customSeed && typeof customSeed === 'object' ? customSeed.seed : customSeed;
  const seed = rawSeed !== undefined ? normalizeSeed(rawSeed, MAP_SEEDS[id]) : MAP_SEEDS[id];
  const rng = new SeededRNG(seed);
  const isLegacy2P = LEGACY_2P_MAPS.has(id);

  const GEN_SIZE = LEGACY_GEN_SIZE;
  const recipe = runLegacyMapRecipe(id, seed, reqPlayers, GEN_SIZE);

  const N = MAP_SIZE * MAP_SIZE;
  const heights = new Float32Array(N);
  const biomes = new Uint8Array(N);
  const moisture = new Float32Array(N);
  const walkGrid = new Uint8Array(N);
  const buildGrid = new Uint8Array(N);

  upsampleTerrainToMapSize(
    GEN_SIZE,
    MAP_SIZE,
    {
      heights: recipe.genHeights,
      biomes: recipe.genBiomes,
      moisture: recipe.genMoisture,
      walkGrid: recipe.genWalkGrid,
      buildGrid: recipe.genBuildGrid,
    },
    { heights, biomes, moisture, walkGrid, buildGrid }
  );

  const SCALE = MAP_SIZE / GEN_SIZE;
  const scaleCoord = (v, pad = 2) => clamp(Math.round(v * SCALE), pad, MAP_SIZE - pad - 1);
  const scalePairList = (list) =>
    Array.isArray(list) ? list.map(([x, z, ...rest]) => [scaleCoord(x, 4), scaleCoord(z, 4), ...rest]) : undefined;

  const spawns = recipe.spawns.map((s) => ({ ...s, tx: scaleCoord(s.tx, 12), tz: scaleCoord(s.tz, 12) }));
  const seepNodes = recipe.seepNodes.map((n) => ({
    ...n,
    tx: scaleCoord(n.tx, 4),
    tz: scaleCoord(n.tz, 4),
    reserve: n.reserve ?? 850,
    maxReserve: n.maxReserve ?? 850,
  }));
  const salvageNodes = recipe.salvageNodes.map((n) => ({ ...n, tx: scaleCoord(n.tx, 4), tz: scaleCoord(n.tz, 4) }));
  const initialCrystals = [];
  const props = [];
  const baseHeight = recipe.baseHeight;
  const theme = recipe.theme;
  const preserveRoadElevation = recipe.preserveRoadElevation;
  const roadGridLines = recipe.roadGridLines
    ? recipe.roadGridLines.map((v) => scaleCoord(v, 4))
    : DEFAULT_ROAD_GRID_LINES;

  const rawHints = recipe.expansionHints || {};
  const expansionHints = { ...rawHints };
  if (Array.isArray(rawHints.explicitBridges)) {
    expansionHints.explicitBridges = rawHints.explicitBridges.map(([ax, az, bx, bz, hw]) => [
      ax * SCALE,
      az * SCALE,
      bx * SCALE,
      bz * SCALE,
      (hw ?? 1.6) * SCALE,
    ]);
  }
  for (const key of [
    'explicitRelics',
    'explicitVaults',
    'explicitMaglev',
    'explicitWaystations',
    'explicitGarrisons',
    'explicitSacred',
    'explicitStealthParks',
    'explicitGeoVents',
    'explicitCryoLeaks',
    'explicitTransformers',
  ]) {
    if (Array.isArray(rawHints[key])) {
      expansionHints[key] = scalePairList(rawHints[key]);
    }
  }

  const legacyClusterOff = Math.round(13 * SCALE);
  const starterClusters = isLegacy2P
    ? [
        { tx: spawns[0].tx + legacyClusterOff, tz: spawns[0].tz - legacyClusterOff },
        { tx: spawns[1].tx - legacyClusterOff, tz: spawns[1].tz + legacyClusterOff },
      ]
    : computeStarterClusters(spawns);

  if (!isLegacy2P && id !== 'shattered_causeway' && id !== 'orbital_graveyard') {
    spreadSalvageNodes(salvageNodes, {
      rng: new SeededRNG((seed ^ 0x517cc1b7) >>> 0),
      spawns,
      walkGrid,
      biomes,
      heights,
      seepNodes,
      starterClusters,
      minPeerDist: 36,
      minSpawnDist: 32,
    });
  }

  paintCityRoadGrid(
    biomes,
    heights,
    walkGrid,
    buildGrid,
    spawns,
    seepNodes,
    salvageNodes,
    starterClusters,
    roadGridLines,
    preserveRoadElevation
  );
  cleanAsphaltArtifacts(biomes, walkGrid, MAP_SIZE);
  stampBaseZones(spawns, biomes, heights, walkGrid, buildGrid, moisture, baseHeight);

  for (let i = 0; i < salvageNodes.length; i++) {
    stampSalvagePad(salvageNodes[i], biomes, heights, walkGrid, buildGrid);
  }

  if (!isLegacy2P) {
    for (const c of starterClusters) {
      const ch = heights[c.tz * MAP_SIZE + c.tx];
      ensureCrystalPocketWalkable(
        c.tx,
        c.tz,
        4.8 * SCALE,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        spawns,
        ch > 0.25 ? ch : 0.16
      );
    }
    for (const node of seepNodes) {
      const pocketH = heights[node.tz * MAP_SIZE + node.tx] > -0.2 ? heights[node.tz * MAP_SIZE + node.tx] : 0.16;
      ensureCrystalPocketWalkable(node.tx, node.tz, 4.2 * SCALE, biomes, heights, walkGrid, buildGrid, spawns, pocketH);
    }
  }

  ensureMapConnectivity({ spawns, biomes, walkGrid, buildGrid, heights, size: MAP_SIZE });
  cleanAsphaltArtifacts(biomes, walkGrid, MAP_SIZE);

  const cornerHeights = buildCornerHeights(heights);
  const baseCornerHeights = new Float32Array(cornerHeights);
  const craterDepth = new Float32Array(N);

  const map = {
    id,
    seed,
    theme,
    isProcedural: false,
    expansion: !!expansionMeta,
    wave2: isWave2,
    terrainFeatures: expansionMeta?.terrainFeatures ? { ...expansionMeta.terrainFeatures } : {},
    forceNight: !!expansionMeta?.terrainFeatures?.forceNight,
    neonRain: !!expansionMeta?.terrainFeatures?.neonRain,
    ionStormBias: expansionMeta?.terrainFeatures?.ionStormBias || null,
    size: MAP_SIZE,
    tileSize: TILE_SIZE,
    worldSize: WORLD_SIZE,
    heights,
    cornerHeights,
    baseCornerHeights,
    craterDepth,
    biomes,
    moisture,
    walkGrid,
    buildGrid,
    tiles: biomes,
    seepNodes,
    seeps: seepNodes,
    salvageNodes,
    initialCrystals,
    props,
    urbanDistricts: [],
    spawns,

    inBounds(tx, tz) {
      return tx >= 0 && tx < MAP_SIZE && tz >= 0 && tz < MAP_SIZE;
    },

    worldToTile(wx, wz) {
      return {
        tx: clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1),
        tz: clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1),
      };
    },

    tileToWorld(tx, tz) {
      return {
        x: (tx + 0.5) * TILE_SIZE,
        z: (tz + 0.5) * TILE_SIZE,
      };
    },

    getHeightAtWorld(wx, wz) {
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
    getHeightAt(wx, wz) {
      return this.getHeightAtWorld(wx, wz);
    },
    getBiomeAtWorld(wx, wz) {
      const { tx, tz } = this.worldToTile(wx, wz);
      return biomes[tz * MAP_SIZE + tx];
    },
    sculptCrater(wx, wz, radius = 3.0, depth = 1.15) {
      return sculptCraterOnMap(this, wx, wz, radius, depth);
    },
    flattenCraterArea(tx, tz, w = 1, h = 1) {
      return flattenCraterAreaOnMap(this, tx, tz, w, h);
    },
  };

  // Seed initial starter bio-mineral fields right near base vistas + rich expansion blooms
  const used = new Set();
  for (const s of salvageNodes) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        used.add((s.tz + dz) * MAP_SIZE + (s.tx + dx));
      }
    }
  }

  for (const c of starterClusters) {
    seedCluster(initialCrystals, used, map, c.tx, c.tz, 2.8, 1, 82, rng, { targetTiles: 12 });
  }

  for (const node of seepNodes) {
    const rad = clamp(node.variant === 2 ? 3.2 : 3.0, 2.8, 3.4);
    const baseAmt = node.variant >= 2 ? 80 : 76;
    const nodeVar = node.variant >= 2 ? node.variant : 2;
    const starCore = node.variant >= 2 ? 2 : 1;
    seedCluster(initialCrystals, used, map, node.tx, node.tz, rad, nodeVar, baseAmt, rng, {
      targetTiles: 16,
      starfireCore: starCore,
    });
  }

  const contestedScrapCount = spawns.length >= 6 ? 6 : spawns.length >= 3 ? 5 : 4;
  populateScrapFields(map, spawns, starterClusters, seepNodes, salvageNodes, used, rng, contestedScrapCount);

  attachExpansionFeatures(map, rng, used, expansionHints);

  if (!previewOnly) {
    populateRichProps(map, used, rng);
  }

  return map;
}

const PROC_RESOURCE_PRESETS = {
  scarce: { crystalMult: 0.65, salvageCount: 2 },
  standard: { crystalMult: 1.0, salvageCount: 4 },
  rich: { crystalMult: 1.4, salvageCount: 5 },
  abundant: { crystalMult: 1.85, salvageCount: 6 },
};

const PROC_DENSITY_PRESETS = {
  sparse: 0.48,
  standard: 0.8,
  dense: 1.08,
};

/**
 * Seeded procedural battlefield generator supporting 2/3/4/6 players, 4 themes,
 * resource richness, urban density, and water/acid coverage with guaranteed
 * rotational spawn symmetry and full A* connectivity.
 */
export function generateProceduralMap(procOpts = {}) {
  const players = [2, 3, 4, 6].includes(Number(procOpts.players)) ? Number(procOpts.players) : 2;
  const theme = ['megacity', 'wasteland', 'acid_marsh', 'voltaic_caldera'].includes(procOpts.theme)
    ? procOpts.theme
    : 'megacity';
  const resources = PROC_RESOURCE_PRESETS[procOpts.resources] ? procOpts.resources : 'standard';
  const urbanDensity = PROC_DENSITY_PRESETS[procOpts.urbanDensity] ? procOpts.urbanDensity : 'standard';
  const waterLevel = ['dry', 'rivers', 'islands'].includes(procOpts.waterLevel) ? procOpts.waterLevel : 'rivers';
  const seed = normalizeSeed(procOpts.seed, 1337);
  const mixedSeed = (Math.imul(seed, 0x9e3779b1) ^ (seed >>> 13)) >>> 0 || 1;
  const rng = new SeededRNG(mixedSeed);
  for (let w = 0; w < 6; w++) rng.next();
  const pick = (arr) => arr[rng.int(0, arr.length - 1)];

  const resSpec = PROC_RESOURCE_PRESETS[resources];
  const densityMult = PROC_DENSITY_PRESETS[urbanDensity];

  const N = MAP_SIZE * MAP_SIZE;
  const heights = new Float32Array(N);
  const biomes = new Uint8Array(N);
  const moisture = new Float32Array(N);
  const walkGrid = new Uint8Array(N);
  const buildGrid = new Uint8Array(N);
  walkGrid.fill(1);
  buildGrid.fill(1);

  const scale = MAP_SIZE / LEGACY_GEN_SIZE;
  const cx = MAP_SIZE * 0.5;
  const cz = MAP_SIZE * 0.5;

  // Roll archetype per waterLevel
  const ARCHETYPES_BY_WATER = {
    rivers: [
      ['winding_river', 'Winding River'],
      ['twin_braided', 'Twin Canals'],
      ['delta_forks', 'Delta Forks'],
      ['serpentine_canyon', 'Serpentine Canyon'],
      ['central_lake', 'Central Basin Lake'],
      ['cross_streams', 'Cross Streams'],
    ],
    islands: [
      ['archipelago', 'Archipelago'],
      ['atoll_ring', 'Atoll Ring'],
      ['split_continents', 'Split Continents'],
    ],
    dry: [
      ['highland_mesas', 'Highland Mesas'],
      ['central_crater', 'Impact Crater'],
      ['twin_ridges', 'Twin Ridges'],
      ['rolling_dunes', 'Rolling Dunes'],
      ['urban_tiered', 'Tiered Sector'],
    ],
  };
  const archChoices = ARCHETYPES_BY_WATER[waterLevel];
  const [archetype, archetypeLabel] = archChoices[Math.floor(rng.next() * archChoices.length)];

  // Full 360-degree & N/S/E/W/diagonal/radial spawn layouts
  let spawnLayout = 'radial';
  let baseAngleDeg = rng.range(0, 360);
  if (players === 2) {
    const layoutRoll = rng.int(0, 3);
    if (layoutRoll === 0) {
      spawnLayout = 'cardinal_ns';
      baseAngleDeg = (rng.next() < 0.5 ? 90 : 270) + rng.range(-16, 16);
    } else if (layoutRoll === 1) {
      spawnLayout = 'cardinal_ew';
      baseAngleDeg = (rng.next() < 0.5 ? 0 : 180) + rng.range(-16, 16);
    } else if (layoutRoll === 2) {
      spawnLayout = 'diagonal';
      baseAngleDeg = pick([45, 135, 225, 315]) + rng.range(-18, 18);
    } else {
      spawnLayout = 'free_angle';
      baseAngleDeg = rng.range(0, 360);
    }
  } else if (players === 4) {
    spawnLayout = rng.next() < 0.5 ? 'quad_cardinal' : 'quad_rotated';
    baseAngleDeg = spawnLayout === 'quad_cardinal' ? pick([0, 90, 180, 270]) + rng.range(-14, 14) : rng.range(0, 360);
  } else {
    spawnLayout = 'radial_rotated';
    baseAngleDeg = rng.range(0, 360);
  }
  const baseRad = players === 2 ? rng.range(56, 68) : players === 4 ? rng.range(56, 66) : rng.range(50, 60);
  const spawnRadius = Math.round(baseRad * scale);
  const spawns = computeRegularSpawns(players, spawnRadius, baseAngleDeg);

  const seepNodes = [];
  const salvageNodes = [];
  const initialCrystals = [];
  const props = [];

  // 1. Base elevation & moisture shaped by theme + seed + archetype
  const baseHeight = theme === 'voltaic_caldera' ? 0.5 : theme === 'wasteland' ? 0.34 : 0.2;
  const duneAngle = rng.range(0, Math.PI * 2);
  const duneWeight = archetype === 'rolling_dunes' ? 0.62 : archetype === 'twin_ridges' ? 0.38 : rng.range(0.08, 0.34);
  paintRollingHills(
    heights,
    biomes,
    mixedSeed,
    {
      baseHeight,
      amplitude: theme === 'megacity' ? (archetype === 'urban_tiered' ? 0.3 : 0.22) : rng.range(0.32, 0.58),
      frequency: rng.range(0.03, 0.058),
      duneWeight,
      duneAngle,
    },
    MAP_SIZE
  );
  for (let tz = 0; tz < MAP_SIZE; tz++) {
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const idx = tz * MAP_SIZE + tx;
      const dCenter = Math.hypot(tx - cx, tz - cz);
      const n = fbm2D(tx * 0.038, tz * 0.038, mixedSeed + 19);
      if (theme === 'voltaic_caldera') {
        heights[idx] += smoothstep(22 * scale, 58 * scale, dCenter) * 0.64;
        moisture[idx] = clamp(0.42 * (1.0 - dCenter / (48.0 * scale)), 0.12, 0.48);
      } else if (theme === 'acid_marsh') {
        moisture[idx] = clamp(0.3 + (n - 0.5) * 0.34, 0.16, 0.58);
      } else if (theme === 'wasteland') {
        moisture[idx] = clamp(0.1 + n * 0.14, 0.08, 0.24);
      } else {
        moisture[idx] = 0.14;
      }
      if (archetype === 'central_crater') {
        const rim = Math.exp(-Math.pow((dCenter - 36 * scale) / (10 * scale), 2)) * 1.15;
        const bowl = (1.0 - smoothstep(10 * scale, 26 * scale, dCenter)) * -0.45;
        heights[idx] += rim + bowl;
      }
    }
  }

  // Primary cross-axis orientation orthogonal to spawn axis (with wild variance)
  const orderedSpawns = [...spawns].sort((a, b) => Math.atan2(a.tz - cz, a.tx - cx) - Math.atan2(b.tz - cz, b.tx - cx));
  const midAngles = [];
  for (let i = 0; i < orderedSpawns.length; i++) {
    const a = orderedSpawns[i];
    const b = orderedSpawns[(i + 1) % orderedSpawns.length];
    let angA = Math.atan2(a.tz - cz, a.tx - cx);
    let angB = Math.atan2(b.tz - cz, b.tx - cx);
    if (angB <= angA) angB += Math.PI * 2;
    midAngles.push((angA + angB) * 0.5);
  }
  const primaryCrossAng = (midAngles[0] ?? 0) + rng.range(-0.35, 0.35);
  const crossCos = Math.cos(primaryCrossAng);
  const crossSin = Math.sin(primaryCrossAng);
  const perpCos = -crossSin;
  const perpSin = crossCos;

  const preferBlueWater = (t, roll) => {
    if (t === 'megacity') return roll < 0.65;
    if (t === 'wasteland') return roll < 0.38;
    if (t === 'voltaic_caldera') return roll < 0.25;
    return roll < 0.18;
  };
  const useBlueHydro = preferBlueWater(theme, rng.next());
  const paintChannel = (pts, rad, bankRad, seedOff, forceType = null) => {
    const useWater = forceType === 'water' ? true : forceType === 'seep' ? false : useBlueHydro;
    if (useWater) {
      paintWaterStream(pts, rad, bankRad, biomes, heights, moisture, walkGrid, buildGrid, mixedSeed + seedOff);
    } else {
      paintSeepStream(pts, rad, bankRad, biomes, heights, moisture, walkGrid, buildGrid, mixedSeed + seedOff);
    }
  };
  const buildWavePath = (dirAng, perpShift, spanMin, spanMax, amp, freq, phase) => {
    const pts = [];
    const c = Math.cos(dirAng);
    const s = Math.sin(dirAng);
    const pc = -s;
    const ps = c;
    const step = 11 * scale;
    for (let t = spanMin; t <= spanMax; t += step) {
      const wob = Math.sin((t / scale) * freq + phase) * amp;
      pts.push([
        clamp(Math.round(cx + c * t + pc * (perpShift + wob)), 3, MAP_SIZE - 4),
        clamp(Math.round(cz + s * t + ps * (perpShift + wob)), 3, MAP_SIZE - 4),
      ]);
    }
    return pts;
  };

  // 2. Diverse Water / Island / Highland Topography per Archetype
  if (waterLevel === 'rivers') {
    const seepRad = (theme === 'acid_marsh' ? 3.4 : 2.6) * scale;
    const bankRad = (theme === 'acid_marsh' ? 7.6 : 5.6) * scale;
    if (archetype === 'winding_river') {
      const pts = buildWavePath(
        primaryCrossAng,
        rng.range(-8, 8) * scale,
        -74 * scale,
        74 * scale,
        rng.range(9, 16) * scale,
        rng.range(0.06, 0.11),
        rng.range(0, Math.PI * 2)
      );
      paintChannel(pts, seepRad * 1.15, bankRad * 1.15, 31);
      // Optional side tributary branch
      if (rng.next() < 0.72) {
        const branchSide = rng.next() < 0.5 ? 1 : -1;
        const bPts = buildWavePath(
          primaryCrossAng + branchSide * rng.range(0.75, 1.15),
          rng.range(-10, 10) * scale,
          0,
          68 * scale,
          6 * scale,
          0.1,
          1.2
        );
        paintChannel(bPts, seepRad * 0.85, bankRad * 0.85, 73);
      }
      // 2 strategic fords across river flanks
      for (const side of [-34 * scale, 34 * scale]) {
        const mx = cx + crossCos * side;
        const mz = cz + crossSin * side;
        paintFordCrossing(
          mx - perpCos * 8,
          mz - perpSin * 8,
          mx + perpCos * 8,
          mz + perpSin * 8,
          2.3,
          biomes,
          heights,
          moisture,
          walkGrid,
          buildGrid,
          -0.22
        );
      }
    } else if (archetype === 'twin_braided') {
      const off = rng.range(16, 24) * scale;
      const ptsA = buildWavePath(primaryCrossAng, -off, -74 * scale, 74 * scale, 9 * scale, 0.08, 0.4);
      const ptsB = buildWavePath(primaryCrossAng, off, -74 * scale, 74 * scale, 9 * scale, 0.08, 2.8);
      paintChannel(ptsA, seepRad, bankRad, 41);
      paintChannel(ptsB, seepRad, bankRad, 67);
      // Elevated central contested island between the twin canals
      paintTerracedPlateau(
        cx,
        cz,
        Math.round(13 * scale),
        Math.round(13 * scale),
        baseHeight + 0.65,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        mixedSeed + 99,
        spawns,
        {},
        MAP_SIZE
      );
    } else if (archetype === 'delta_forks') {
      const branches = Math.max(3, players);
      const angOff = rng.range(0, Math.PI * 2);
      for (let i = 0; i < branches; i++) {
        const ang = (i / branches) * Math.PI * 2 + angOff + rng.range(-0.22, 0.22);
        const pts = buildWavePath(ang, 0, 10 * scale, 72 * scale, rng.range(5, 10) * scale, 0.1, i * 1.9);
        paintChannel(pts, seepRad * 0.95, bankRad * 0.95, 101 + i * 29);
      }
      paintWaterBay(cx, cz, 12 * scale, 12 * scale, biomes, heights, moisture, walkGrid, buildGrid, mixedSeed + 17);
    } else if (archetype === 'serpentine_canyon') {
      const pts = buildWavePath(primaryCrossAng, 0, -76 * scale, 76 * scale, 15 * scale, 0.09, rng.range(0, 6.28));
      paintChannel(pts, seepRad * 1.1, bankRad * 1.2, 53);
      // Canyon ridge cliffs along inner bends away from spawns
      for (const offsetSide of [-24 * scale, 24 * scale]) {
        paintCliffMesa(
          cx + perpCos * offsetSide + crossCos * rng.range(-18, 18),
          cz + perpSin * offsetSide + crossSin * rng.range(-18, 18),
          rng.range(6, 8) * scale,
          2.35,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          mixedSeed + Math.round(offsetSide),
          spawns
        );
      }
    } else if (archetype === 'central_lake') {
      const rx = rng.range(24, 34) * scale;
      const rz = rng.range(22, 32) * scale;
      if (useBlueHydro) {
        paintWaterBay(cx, cz, rx, rz, biomes, heights, moisture, walkGrid, buildGrid, mixedSeed + 83);
      } else {
        for (let tz = 0; tz < MAP_SIZE; tz++) {
          for (let tx = 0; tx < MAP_SIZE; tx++) {
            const idx = tz * MAP_SIZE + tx;
            const warp = (fbm2D(tx * 0.055, tz * 0.055, mixedSeed + 83) - 0.5) * 9 * scale;
            const dNorm = Math.hypot((tx - cx) / rx, (tz - cz) / rz) * ((rx + rz) * 0.5) + warp;
            if (dNorm < (rx + rz) * 0.44) {
              biomes[idx] = BIOME.SEEP;
              heights[idx] = -0.84;
              moisture[idx] = 1.0;
              walkGrid[idx] = 0;
              buildGrid[idx] = 0;
            } else if (dNorm < (rx + rz) * 0.54) {
              biomes[idx] = BIOME.MARSH;
              heights[idx] = -0.2;
              moisture[idx] = 0.85;
              buildGrid[idx] = 0;
            }
          }
        }
      }
      // Feeders draining into opposite lake rims
      const feederAng = primaryCrossAng + rng.range(-0.3, 0.3);
      paintChannel(
        buildWavePath(feederAng, 0, -76 * scale, -18 * scale, 8 * scale, 0.09, 0.7),
        seepRad * 0.9,
        bankRad * 0.9,
        121
      );
      paintChannel(
        buildWavePath(feederAng, 0, 18 * scale, 76 * scale, 8 * scale, 0.09, 2.3),
        seepRad * 0.9,
        bankRad * 0.9,
        137
      );
    } else {
      // cross_streams: intersecting channels (1 water cooling canal + 1 acid seep stream)
      const ang1 = primaryCrossAng;
      const ang2 = primaryCrossAng + Math.PI * 0.5 + rng.range(-0.25, 0.25);
      paintChannel(
        buildWavePath(ang1, rng.range(-6, 6) * scale, -76 * scale, 76 * scale, 9 * scale, 0.08, 0.5),
        seepRad,
        bankRad,
        151,
        'water'
      );
      paintChannel(
        buildWavePath(ang2, rng.range(-6, 6) * scale, -76 * scale, 76 * scale, 9 * scale, 0.08, 2.1),
        seepRad,
        bankRad,
        173,
        'seep'
      );
    }
  } else if (waterLevel === 'islands') {
    const seaBiome = useBlueHydro ? BIOME.WATER : BIOME.SEEP;
    // Flood sea outside spawns and island hubs
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const dSpawn = minDistToSpawns(tx, tz, spawns);
        if (dSpawn < 18 * scale) continue;
        biomes[idx] = seaBiome;
        heights[idx] = -0.82;
        moisture[idx] = 1.0;
        walkGrid[idx] = 0;
        buildGrid[idx] = 0;
      }
    }
    const islands = [];
    for (const s of spawns) islands.push({ x: s.tx, z: s.tz, r: 21 * scale });
    if (archetype === 'archipelago') {
      islands.push({ x: cx + rng.range(-6, 6), z: cz + rng.range(-6, 6), r: 16 * scale });
      const ringCount = rng.int(4, 6);
      const rOff = rng.range(0, Math.PI * 2);
      for (let i = 0; i < ringCount; i++) {
        const ang = rOff + (i / ringCount) * Math.PI * 2 + rng.range(-0.2, 0.2);
        const rad = rng.range(32, 54) * scale;
        islands.push({
          x: clamp(cx + Math.cos(ang) * rad, 22, MAP_SIZE - 23),
          z: clamp(cz + Math.sin(ang) * rad, 22, MAP_SIZE - 23),
          r: rng.range(11, 16) * scale,
        });
      }
    } else if (archetype === 'atoll_ring') {
      islands.push({ x: cx, z: cz, r: 19 * scale });
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + baseAngleDeg * (Math.PI / 180) + 0.52;
        islands.push({
          x: clamp(cx + Math.cos(ang) * (42 * scale), 20, MAP_SIZE - 21),
          z: clamp(cz + Math.sin(ang) * (42 * scale), 20, MAP_SIZE - 21),
          r: rng.range(12, 15) * scale,
        });
      }
    } else {
      // split_continents: 2 opposing mainlands flanking a sea channel
      const cOff = 38 * scale;
      islands.push({ x: cx + perpCos * cOff, z: cz + perpSin * cOff, r: 44 * scale });
      islands.push({ x: cx - perpCos * cOff, z: cz - perpSin * cOff, r: 44 * scale });
      islands.push({ x: cx + crossCos * 34 * scale, z: cz + crossSin * 34 * scale, r: 13 * scale });
      islands.push({ x: cx - crossCos * 34 * scale, z: cz - crossSin * 34 * scale, r: 13 * scale });
    }
    for (const isl of islands) {
      const minX = Math.max(2, Math.floor(isl.x - isl.r - 8));
      const maxX = Math.min(MAP_SIZE - 3, Math.ceil(isl.x + isl.r + 8));
      const minZ = Math.max(2, Math.floor(isl.z - isl.r - 8));
      const maxZ = Math.min(MAP_SIZE - 3, Math.ceil(isl.z + isl.r + 8));
      for (let tz = minZ; tz <= maxZ; tz++) {
        for (let tx = minX; tx <= maxX; tx++) {
          const idx = tz * MAP_SIZE + tx;
          const warp = (fbm2D(tx * 0.06, tz * 0.06, mixedSeed + 211) - 0.5) * 7.5;
          const d = Math.hypot(tx - isl.x, tz - isl.z) + warp;
          if (d <= isl.r) {
            biomes[idx] = BIOME.DIRT;
            heights[idx] = Math.max(0.24, baseHeight + (1.0 - d / Math.max(1, isl.r)) * 0.26);
            moisture[idx] = 0.24;
            walkGrid[idx] = 1;
            buildGrid[idx] = 1;
          } else if (d <= isl.r + 3.8 && biomes[idx] === seaBiome) {
            biomes[idx] = BIOME.MARSH;
            heights[idx] = -0.14;
            moisture[idx] = 0.72;
            walkGrid[idx] = 1;
            buildGrid[idx] = 0;
          }
        }
      }
    }
    // Shallow fords linking neighbor islands
    for (let i = 0; i < spawns.length; i++) {
      const s = spawns[i];
      paintFordCrossing(s.tx, s.tz, cx, cz, 2.5, biomes, heights, moisture, walkGrid, buildGrid, -0.18);
    }
  } else {
    // Dry land: distinct highland / ridge / terrace formations
    if (archetype === 'highland_mesas' || archetype === 'urban_tiered') {
      const platCount = rng.int(2, 4);
      const pRot = rng.range(0, Math.PI * 2);
      for (let i = 0; i < platCount; i++) {
        const ang = pRot + (i / platCount) * Math.PI * 2;
        const rad = i === 0 && rng.next() < 0.5 ? 0 : rng.range(26, 48) * scale;
        const px = Math.round(cx + Math.cos(ang) * rad);
        const pz = Math.round(cz + Math.sin(ang) * rad);
        const rx = Math.round(rng.range(10, 15) * scale);
        const rz = Math.round(rng.range(10, 15) * scale);
        paintTerracedPlateau(
          px,
          pz,
          rx,
          rz,
          1.85,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          mixedSeed + 41 + i * 19,
          spawns,
          {},
          MAP_SIZE
        );
        paintSwitchbackRamp(
          [
            [px, pz - rz - 4],
            [px, pz - rz + 3],
          ],
          2.1,
          baseHeight,
          1.85,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          MAP_SIZE
        );
        paintSwitchbackRamp(
          [
            [px, pz + rz + 4],
            [px, pz + rz - 3],
          ],
          2.1,
          baseHeight,
          1.85,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          MAP_SIZE
        );
      }
    } else if (archetype === 'twin_ridges') {
      for (const side of [-26 * scale, 26 * scale]) {
        for (let k = -1; k <= 1; k++) {
          const rx = cx + perpCos * side + crossCos * k * (24 * scale);
          const rz = cz + perpSin * side + crossSin * k * (24 * scale);
          paintCliffMesa(
            rx,
            rz,
            rng.range(6.5, 9.0) * scale,
            rng.range(2.1, 2.8),
            biomes,
            heights,
            walkGrid,
            buildGrid,
            mixedSeed + (k + 4) * 23,
            spawns
          );
        }
      }
    }
  }

  // 3. Varied cliff mesas shaped by theme & seed
  const extraMesaCount =
    waterLevel === 'islands' ? 0 : rng.int(2, theme === 'wasteland' || theme === 'voltaic_caldera' ? 6 : 4);
  for (let i = 0; i < extraMesaCount; i++) {
    const ang = rng.range(0, Math.PI * 2);
    const rad = rng.range(24, 64) * scale;
    paintCliffMesa(
      cx + Math.cos(ang) * rad,
      cz + Math.sin(ang) * rad,
      rng.range(4.2, 7.2) * scale,
      theme === 'voltaic_caldera' ? 2.55 : 2.15,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      mixedSeed + 300 + i * 29,
      spawns
    );
  }

  // 4. Road network topology (4 distinct styles per seed!)
  const roadTopology = pick(['radial_hub', 'orthogonal_grid', 'twin_highways', 'beltway_loop']);
  const roadH = waterLevel === 'islands' ? 0.24 : 0.16;
  const spokeHalfW = waterLevel === 'dry' ? 1.25 : 1.45;
  let procGridLines = [];
  if (roadTopology === 'radial_hub') {
    paintSpawnSpokesAndRing(spawns, spokeHalfW, biomes, heights, walkGrid, buildGrid, roadH, 2.4 * scale);
    paintRingRoad(cx, cz, Math.round(rng.range(26, 36) * scale), 1.2, 28, biomes, heights, walkGrid, buildGrid, roadH);
    procGridLines = theme === 'megacity' ? [44, 148] : [];
  } else if (roadTopology === 'orthogonal_grid') {
    paintSpawnSpokesAndRing(spawns, 1.15, biomes, heights, walkGrid, buildGrid, roadH, 0);
    procGridLines = theme === 'megacity' ? [34, 68, 124, 158] : [40, 96, 152];
  } else if (roadTopology === 'twin_highways') {
    const hwOff = rng.range(18, 28) * scale;
    for (const side of [-hwOff, hwOff]) {
      paintAsphaltPolyline(
        [
          [
            clamp(Math.round(cx - perpCos * 68 * scale + crossCos * side), 8, MAP_SIZE - 9),
            clamp(Math.round(cz - perpSin * 68 * scale + crossSin * side), 8, MAP_SIZE - 9),
          ],
          [
            clamp(Math.round(cx + perpCos * 68 * scale + crossCos * side), 8, MAP_SIZE - 9),
            clamp(Math.round(cz + perpSin * 68 * scale + crossSin * side), 8, MAP_SIZE - 9),
          ],
        ],
        1.35,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        roadH
      );
    }
    paintAsphaltPolyline(
      [
        [spawns[0].tx, spawns[0].tz],
        [cx, cz],
      ],
      1.25,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      roadH
    );
    if (spawns[1])
      paintAsphaltPolyline(
        [
          [spawns[1].tx, spawns[1].tz],
          [cx, cz],
        ],
        1.25,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        roadH
      );
    procGridLines = theme === 'megacity' ? [56, 136] : [];
  } else {
    // beltway_loop
    paintRingRoad(cx, cz, Math.round(rng.range(38, 48) * scale), 1.35, 32, biomes, heights, walkGrid, buildGrid, roadH);
    for (const s of spawns) {
      const ang = Math.atan2(s.tz - cz, s.tx - cx);
      const joinX = Math.round(cx + Math.cos(ang) * 42 * scale);
      const joinZ = Math.round(cz + Math.sin(ang) * 42 * scale);
      paintAsphaltPolyline(
        [
          [s.tx, s.tz],
          [joinX, joinZ],
        ],
        1.25,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        roadH
      );
    }
    procGridLines = theme === 'megacity' ? [30, 96, 162] : [];
  }

  // 5. Widely scattered Seep Nodes & Salvage Relays (Poisson-stratified across whole sector)
  const voltaicRatio = theme === 'voltaic_caldera' ? 1.0 : theme === 'megacity' ? 0.55 : 0.45;
  const totalSeepCount = (resources === 'abundant' ? 10 : resources === 'scarce' ? 6 : 8) + (players >= 4 ? 2 : 0);
  const scatterSeedRng = new SeededRNG((mixedSeed ^ 0x6d2b79f5) >>> 0);
  const scatteredSeeps = scatterSectorPoints({
    rng: scatterSeedRng,
    count: totalSeepCount,
    spawns,
    walkGrid,
    biomes,
    heights,
    minPeerDist: 28,
    minSpawnDist: 23,
    avoidMarsh: waterLevel !== 'islands',
    gridSize: MAP_SIZE,
  });
  for (let i = 0; i < scatteredSeeps.length; i++) {
    const pt = scatteredSeeps[i];
    const isVoltaic = scatterSeedRng.next() < voltaicRatio;
    seepNodes.push({ tx: pt.tx, tz: pt.tz, variant: isVoltaic ? 2 : 1, reserve: 850, maxReserve: 850 });
  }
  if (seepNodes.length === 0) {
    seepNodes.push({
      tx: clamp(Math.round(cx), 12, MAP_SIZE - 13),
      tz: clamp(Math.round(cz), 12, MAP_SIZE - 13),
      variant: 2,
      reserve: 850,
      maxReserve: 850,
    });
  }

  const salvageCount = resSpec.salvageCount;
  const scatteredSalvage = scatterSectorPoints({
    rng: scatterSeedRng,
    count: salvageCount,
    spawns,
    walkGrid,
    biomes,
    heights,
    avoidPoints: seepNodes.map((n) => ({ tx: n.tx, tz: n.tz, r: 8 })),
    minPeerDist: 38,
    minSpawnDist: 25,
    avoidMarsh: true,
    gridSize: MAP_SIZE,
  });
  for (let i = 0; i < scatteredSalvage.length; i++) {
    salvageNodes.push({ tx: scatteredSalvage[i].tx, tz: scatteredSalvage[i].tz });
  }

  const starterClusters = computeStarterClusters(spawns);

  paintCityRoadGrid(
    biomes,
    heights,
    walkGrid,
    buildGrid,
    spawns,
    seepNodes,
    salvageNodes,
    starterClusters,
    procGridLines
  );
  cleanAsphaltArtifacts(biomes, walkGrid, MAP_SIZE);
  stampBaseZones(spawns, biomes, heights, walkGrid, buildGrid, moisture, baseHeight);

  for (let i = 0; i < salvageNodes.length; i++) {
    stampSalvagePad(salvageNodes[i], biomes, heights, walkGrid, buildGrid);
  }

  for (const c of starterClusters) {
    ensureCrystalPocketWalkable(c.tx, c.tz, 4.8 * scale, biomes, heights, walkGrid, buildGrid, spawns, 0.16);
  }
  for (const node of seepNodes) {
    ensureCrystalPocketWalkable(node.tx, node.tz, 4.2 * scale, biomes, heights, walkGrid, buildGrid, spawns, 0.16);
  }

  ensureMapConnectivity({ spawns, biomes, walkGrid, buildGrid, heights, size: MAP_SIZE });
  cleanAsphaltArtifacts(biomes, walkGrid, MAP_SIZE);

  const cornerHeights = buildCornerHeights(heights);
  const baseCornerHeights = new Float32Array(cornerHeights);
  const craterDepth = new Float32Array(N);
  const previewOnly = !!procOpts.previewOnly;

  const map = {
    id: 'procedural',
    seed,
    theme,
    isProcedural: true,
    expansion: false,
    terrainFeatures: {},
    forceNight: false,
    neonRain: false,
    ionStormBias: null,
    proceduralConfig: {
      players,
      theme,
      resources,
      urbanDensity,
      waterLevel,
      seed,
      archetype,
      archetypeLabel,
      spawnLayout,
      roadTopology,
    },
    size: MAP_SIZE,
    tileSize: TILE_SIZE,
    worldSize: WORLD_SIZE,
    heights,
    cornerHeights,
    baseCornerHeights,
    craterDepth,
    biomes,
    moisture,
    walkGrid,
    buildGrid,
    tiles: biomes,
    seepNodes,
    seeps: seepNodes,
    salvageNodes,
    initialCrystals,
    props,
    urbanDistricts: [],
    spawns,

    inBounds(tx, tz) {
      return tx >= 0 && tx < MAP_SIZE && tz >= 0 && tz < MAP_SIZE;
    },

    worldToTile(wx, wz) {
      return {
        tx: clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1),
        tz: clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1),
      };
    },

    tileToWorld(tx, tz) {
      return {
        x: (tx + 0.5) * TILE_SIZE,
        z: (tz + 0.5) * TILE_SIZE,
      };
    },

    getHeightAtWorld(wx, wz) {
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
    getHeightAt(wx, wz) {
      return this.getHeightAtWorld(wx, wz);
    },
    getBiomeAtWorld(wx, wz) {
      const { tx, tz } = this.worldToTile(wx, wz);
      return biomes[tz * MAP_SIZE + tx];
    },
    sculptCrater(wx, wz, radius = 3.0, depth = 1.15) {
      return sculptCraterOnMap(this, wx, wz, radius, depth);
    },
    flattenCraterArea(tx, tz, w = 1, h = 1) {
      return flattenCraterAreaOnMap(this, tx, tz, w, h);
    },
  };

  // Seed initial crystals scaled by resources
  const used = new Set();
  for (const s of salvageNodes) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        used.add((s.tz + dz) * MAP_SIZE + (s.tx + dx));
      }
    }
  }

  const starterRad = clamp(2.8 * Math.sqrt(resSpec.crystalMult), 2.5, 3.2);
  const starterTiles = resources === 'scarce' ? 10 : resources === 'abundant' ? 14 : resources === 'rich' ? 13 : 12;
  const starterAmt = Math.round(clamp(82 * Math.pow(resSpec.crystalMult, 0.2), 74, 88));
  for (const c of starterClusters) {
    seedCluster(initialCrystals, used, map, c.tx, c.tz, starterRad, 1, starterAmt, rng, {
      targetTiles: starterTiles,
    });
  }

  const seepTiles = resources === 'scarce' ? 14 : resources === 'abundant' ? 19 : resources === 'rich' ? 17 : 16;
  for (const node of seepNodes) {
    const baseRad = node.variant === 2 ? 3.2 : 3.0;
    const rad = clamp(baseRad * Math.sqrt(resSpec.crystalMult), 2.8, 3.4);
    const baseAmt = Math.round(clamp((node.variant === 2 ? 80 : 76) * Math.pow(resSpec.crystalMult, 0.2), 70, 90));
    const nodeVar = node.variant >= 2 ? node.variant : 2;
    seedCluster(initialCrystals, used, map, node.tx, node.tz, rad, nodeVar, baseAmt, rng, {
      targetTiles: seepTiles,
      starfireCore: node.variant >= 2 ? 2 : 1,
    });
  }

  const procScrapCount = resources === 'abundant' || players >= 6 ? 6 : resources === 'rich' || players >= 3 ? 5 : 4;
  populateScrapFields(map, spawns, starterClusters, seepNodes, salvageNodes, used, rng, procScrapCount);

  attachExpansionFeatures(map, rng, used, { midAngles });

  if (!previewOnly) {
    populateRichProps(map, used, rng, {
      densityMult,
      allowSparseDry: waterLevel === 'dry',
    });
  }

  return map;
}

/**
 * Builds the 192x192 terrain mesh in exact 14-float vertex stride matching gl.js & shaders.js:
 * [x, y, z, nx, ny, nz, u, v, r, g, b, emissive, specHatch, factionMask]
 */
export function buildTerrainMesh(map) {
  const N = MAP_SIZE * MAP_SIZE;
  const vertices = new Float32Array(N * 4 * TERRAIN_VERTEX_STRIDE);
  const indices = new Uint32Array(N * 6);
  const stride = MAP_SIZE + 1;

  let vOffset = 0;
  let iOffset = 0;
  let vertBase = 0;

  // Precompute tile colors & corner-blended vertices so biome boundaries transition organically
  const tileR = new Float32Array(N);
  const tileG = new Float32Array(N);
  const tileB = new Float32Array(N);
  const tileEmissive = new Float32Array(N);
  const tileSpec = new Float32Array(N);

  for (let tz = 0; tz < MAP_SIZE; tz++) {
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const idx = tz * MAP_SIZE + tx;
      const biome = map.biomes[idx];
      const moist = map.moisture[idx];
      const h = hash2D(tx, tz, map.seed + 777);
      const band = h < 0.33 ? -0.035 : h > 0.68 ? 0.03 : 0.0;
      let r = 0,
        g = 0,
        b = 0;
      let er = 0,
        eg = 0,
        eb = 0;

      if (biome === BIOME.DIRT) {
        const t = clamp(0.28 + h * 0.45 + moist * 0.27, 0, 1);
        const dr = lerp(PALETTE.terrain.dirt[0], PALETTE.terrain.dirtDark[0], t) + band * 0.45;
        const dg = lerp(PALETTE.terrain.dirt[1], PALETTE.terrain.dirtDark[1], t) + band * 0.38;
        const db = lerp(PALETTE.terrain.dirt[2], PALETTE.terrain.dirtDark[2], t) + band * 0.32;

        // Weathered dark-concrete / urban-slate cyberpunk pavement & plazas with slab variation
        const slabH = hash2D(tx >> 1, tz >> 1, map.seed + 911);
        const slabT = clamp(slabH * 0.62 + h * 0.38, 0, 1);
        const isBasaltCaldera = !LEGACY_2P_MAPS.has(map.id) && map.theme === 'voltaic_caldera';
        let pr = lerp(isBasaltCaldera ? 0.25 : 0.3, isBasaltCaldera ? 0.38 : 0.43, slabT) + band * 0.16;
        let pg = lerp(isBasaltCaldera ? 0.27 : 0.32, isBasaltCaldera ? 0.4 : 0.44, slabT) + band * 0.16;
        let pb = lerp(isBasaltCaldera ? 0.31 : 0.36, isBasaltCaldera ? 0.44 : 0.47, slabT) + band * 0.16;

        // Slightly lighter concrete sidewalk curb tone on tiles adjacent to asphalt boulevards
        if (hasAdjacentBiome(map.biomes, tx, tz, BIOME.ASPHALT, 1)) {
          pr = lerp(pr, 0.46, 0.68);
          pg = lerp(pg, 0.47, 0.68);
          pb = lerp(pb, 0.5, 0.68);
        }

        // Smooth blend to organic rust-terracotta soil near MARSH/SEEP or high moisture > 0.45
        const nearOrganic =
          hasAdjacentBiome(map.biomes, tx, tz, BIOME.MARSH, 2) || hasAdjacentBiome(map.biomes, tx, tz, BIOME.SEEP, 3);
        const moistBlend = moist > 0.45 ? smoothstep(0.45, 0.65, moist) : 0.0;
        const themeWarmth = map.isProcedural && map.theme === 'wasteland' ? 0.42 : 0.0;
        const organicBlend = Math.max(nearOrganic ? Math.max(moistBlend, 0.72) : moistBlend, themeWarmth);

        r = lerp(pr, dr, organicBlend);
        g = lerp(pg, dg, organicBlend);
        b = lerp(pb, db, organicBlend);
      } else if (biome === BIOME.CONCRETE) {
        const t = h * 0.35;
        r = lerp(PALETTE.terrain.concrete[0], PALETTE.terrain.concreteLight[0], t) + band * 0.22;
        g = lerp(PALETTE.terrain.concrete[1], PALETTE.terrain.concreteLight[1], t) + band * 0.22;
        b = lerp(PALETTE.terrain.concrete[2], PALETTE.terrain.concreteLight[2], t) + band * 0.22;
      } else if (biome === BIOME.ASPHALT) {
        const stripe = (tx + tz) % 6 === 0 && h > 0.72 ? 0.035 : 0.0;
        r = PALETTE.terrain.asphalt[0] + band * 0.25 + stripe;
        g = PALETTE.terrain.asphalt[1] + band * 0.25 + stripe;
        b = PALETTE.terrain.asphalt[2] + band * 0.25 + stripe * 0.7;
      } else if (biome === BIOME.MARSH) {
        r = PALETTE.terrain.marsh[0] + band * 0.32;
        g = PALETTE.terrain.marsh[1] + band * 0.48 + moist * 0.04;
        b = PALETTE.terrain.marsh[2] + band * 0.32;
        if (moist > 0.78) {
          eg = 0.08 * moist;
          er = 0.03 * moist;
        }
      } else if (biome === BIOME.SEEP) {
        r = PALETTE.terrain.seep[0];
        g = PALETTE.terrain.seep[1];
        b = PALETTE.terrain.seep[2];
        er = 0.25;
        eg = 0.75 + band * 0.3;
        eb = 0.18;
      } else if (biome === BIOME.WATER) {
        // Rich deep teal-blue coastal bay & canal water
        const wave = fbm2D(tx * 0.14, tz * 0.14, map.seed + 409);
        r = lerp(0.04, 0.1, wave) + band * 0.16;
        g = lerp(0.24, 0.42, wave) + band * 0.22;
        b = lerp(0.38, 0.56, wave) + band * 0.26;
        eg = 0.03 * wave;
        eb = 0.08 * wave;
      } else if (biome === BIOME.FORD) {
        // Shallow turquoise-slate crossing bed
        const ripple = fbm2D(tx * 0.22, tz * 0.22, map.seed + 521);
        r = lerp(0.22, 0.33, ripple) + band * 0.2;
        g = lerp(0.45, 0.56, ripple) + band * 0.22;
        b = lerp(0.48, 0.58, ripple) + band * 0.22;
        eb = 0.03;
      } else if (biome === BIOME.RAMP) {
        // Grooved driveable switchback ramp surface
        const tread = (tx + tz) % 2 === 0 ? 0.025 : -0.015;
        r = 0.42 + band * 0.2 + tread;
        g = 0.44 + band * 0.2 + tread;
        b = 0.48 + band * 0.2 + tread;
      } else {
        r = PALETTE.terrain.cliff[0] + band * 0.4;
        g = PALETTE.terrain.cliff[1] + band * 0.35;
        b = PALETTE.terrain.cliff[2] + band * 0.35;
      }

      tileR[idx] = clamp(r, 0, 1);
      tileG[idx] = clamp(g, 0, 1);
      tileB[idx] = clamp(b, 0, 1);
      tileEmissive[idx] = Math.max(er, eg, eb);
      tileSpec[idx] =
        biome === BIOME.WATER
          ? 0.65
          : biome === BIOME.CLIFF
            ? 0.48
            : biome === BIOME.FORD
              ? 0.38
              : biome === BIOME.RAMP
                ? 0.26
                : biome === BIOME.SEEP
                  ? 0.1
                  : 0.22;
    }
  }

  const cornerN = stride * stride;
  const cornerR = new Float32Array(cornerN);
  const cornerG = new Float32Array(cornerN);
  const cornerB = new Float32Array(cornerN);
  const cornerSpec = new Float32Array(cornerN);
  const tileNx = new Float32Array(N);
  const tileNy = new Float32Array(N);
  const tileNz = new Float32Array(N);

  for (let tz = 0; tz < MAP_SIZE; tz++) {
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const idx = tz * MAP_SIZE + tx;
      const x0 = tx * TILE_SIZE;
      const x1 = (tx + 1) * TILE_SIZE;
      const z0 = tz * TILE_SIZE;
      const z1 = (tz + 1) * TILE_SIZE;
      const y0 = map.cornerHeights[tz * stride + tx];
      const y1 = map.cornerHeights[tz * stride + tx + 1];
      const y2 = map.cornerHeights[(tz + 1) * stride + tx + 1];
      const y3 = map.cornerHeights[(tz + 1) * stride + tx];
      const d1x = x0 - x1,
        d1y = y3 - y1,
        d1z = z1 - z0;
      const d2x = x1 - x0,
        d2y = y2 - y0,
        d2z = z1 - z0;
      let nx = d1y * d2z - d1z * d2y;
      let ny = d1z * d2x - d1x * d2z;
      let nz = d1x * d2y - d1y * d2x;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      tileNx[idx] = nx / nLen;
      tileNy[idx] = ny / nLen;
      tileNz[idx] = nz / nLen;
    }
  }

  const rawNx = new Float32Array(cornerN);
  const rawNy = new Float32Array(cornerN);
  const rawNz = new Float32Array(cornerN);

  for (let cz = 0; cz < stride; cz++) {
    for (let cx = 0; cx < stride; cx++) {
      let wSum = 0,
        rSum = 0,
        gSum = 0,
        bSum = 0,
        sSum = 0;
      let nxSum = 0,
        nySum = 0,
        nzSum = 0;
      for (let dz = -2; dz <= 1; dz++) {
        for (let dx = -2; dx <= 1; dx++) {
          const sx = cx + dx;
          const sz = cz + dz;
          if (sx < 0 || sz < 0 || sx >= MAP_SIZE || sz >= MAP_SIZE) continue;
          const sIdx = sz * MAP_SIZE + sx;
          const isImmediate = dx >= -1 && dx <= 0 && dz >= -1 && dz <= 0;
          if (isImmediate) {
            nxSum += tileNx[sIdx];
            nySum += tileNy[sIdx];
            nzSum += tileNz[sIdx];
          }
          const w = isImmediate ? 3.0 : 1.0;
          wSum += w;
          rSum += tileR[sIdx] * w;
          gSum += tileG[sIdx] * w;
          bSum += tileB[sIdx] * w;
          sSum += tileSpec[sIdx] * w;
        }
      }
      const cIdx = cz * stride + cx;
      if (wSum > 0) {
        cornerR[cIdx] = rSum / wSum;
        cornerG[cIdx] = gSum / wSum;
        cornerB[cIdx] = bSum / wSum;
        cornerSpec[cIdx] = sSum / wSum;
      }
      const nLen = Math.hypot(nxSum, nySum, nzSum) || 1;
      rawNx[cIdx] = nxSum / nLen;
      rawNy[cIdx] = nySum / nLen;
      rawNz[cIdx] = nzSum / nLen;
    }
  }

  // Gentle normal smoothing pass on non-cliff slopes so Sobel never inks tile grid lines
  const cornerNx = new Float32Array(cornerN);
  const cornerNy = new Float32Array(cornerN);
  const cornerNz = new Float32Array(cornerN);
  for (let cz = 0; cz < stride; cz++) {
    for (let cx = 0; cx < stride; cx++) {
      const cIdx = cz * stride + cx;
      if (rawNy[cIdx] < 0.8) {
        cornerNx[cIdx] = rawNx[cIdx];
        cornerNy[cIdx] = rawNy[cIdx];
        cornerNz[cIdx] = rawNz[cIdx];
        continue;
      }
      let sx = rawNx[cIdx] * 2.0,
        sy = rawNy[cIdx] * 2.0,
        sz = rawNz[cIdx] * 2.0;
      for (const [ox, oz] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]) {
        const nxCoord = clamp(cx + ox, 0, stride - 1);
        const nzCoord = clamp(cz + oz, 0, stride - 1);
        const nIdx = nzCoord * stride + nxCoord;
        sx += rawNx[nIdx];
        sy += rawNy[nIdx];
        sz += rawNz[nIdx];
      }
      const len = Math.hypot(sx, sy, sz) || 1;
      cornerNx[cIdx] = sx / len;
      cornerNy[cIdx] = sy / len;
      cornerNz[cIdx] = sz / len;
    }
  }

  for (let tz = 0; tz < MAP_SIZE; tz++) {
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const idx = tz * MAP_SIZE + tx;

      const x0 = tx * TILE_SIZE;
      const x1 = (tx + 1) * TILE_SIZE;
      const z0 = tz * TILE_SIZE;
      const z1 = (tz + 1) * TILE_SIZE;

      const cIdx0 = tz * stride + tx;
      const cIdx1 = tz * stride + tx + 1;
      const cIdx2 = (tz + 1) * stride + tx + 1;
      const cIdx3 = (tz + 1) * stride + tx;

      const y0 = map.cornerHeights[cIdx0];
      const y1 = map.cornerHeights[cIdx1];
      const y2 = map.cornerHeights[cIdx2];
      const y3 = map.cornerHeights[cIdx3];

      const emissive = tileEmissive[idx];
      const corners = [
        [
          x0,
          y0,
          z0,
          x0 / WORLD_SIZE,
          z0 / WORLD_SIZE,
          cornerNx[cIdx0],
          cornerNy[cIdx0],
          cornerNz[cIdx0],
          cornerR[cIdx0],
          cornerG[cIdx0],
          cornerB[cIdx0],
          cornerSpec[cIdx0],
        ],
        [
          x1,
          y1,
          z0,
          x1 / WORLD_SIZE,
          z0 / WORLD_SIZE,
          cornerNx[cIdx1],
          cornerNy[cIdx1],
          cornerNz[cIdx1],
          cornerR[cIdx1],
          cornerG[cIdx1],
          cornerB[cIdx1],
          cornerSpec[cIdx1],
        ],
        [
          x1,
          y2,
          z1,
          x1 / WORLD_SIZE,
          z1 / WORLD_SIZE,
          cornerNx[cIdx2],
          cornerNy[cIdx2],
          cornerNz[cIdx2],
          cornerR[cIdx2],
          cornerG[cIdx2],
          cornerB[cIdx2],
          cornerSpec[cIdx2],
        ],
        [
          x0,
          y3,
          z1,
          x0 / WORLD_SIZE,
          z1 / WORLD_SIZE,
          cornerNx[cIdx3],
          cornerNy[cIdx3],
          cornerNz[cIdx3],
          cornerR[cIdx3],
          cornerG[cIdx3],
          cornerB[cIdx3],
          cornerSpec[cIdx3],
        ],
      ];

      for (let c = 0; c < 4; c++) {
        const [vx, vy, vz, u, v, cnx, cny, cnz, cr, cg, cb, cs] = corners[c];
        vertices[vOffset++] = vx;
        vertices[vOffset++] = vy;
        vertices[vOffset++] = vz;
        vertices[vOffset++] = cnx;
        vertices[vOffset++] = cny;
        vertices[vOffset++] = cnz;
        vertices[vOffset++] = u;
        vertices[vOffset++] = v;
        vertices[vOffset++] = cr;
        vertices[vOffset++] = cg;
        vertices[vOffset++] = cb;
        vertices[vOffset++] = emissive;
        vertices[vOffset++] = cs;
        vertices[vOffset++] = 0.0;
      }

      indices[iOffset++] = vertBase;
      indices[iOffset++] = vertBase + 3;
      indices[iOffset++] = vertBase + 1;
      indices[iOffset++] = vertBase + 1;
      indices[iOffset++] = vertBase + 3;
      indices[iOffset++] = vertBase + 2;
      vertBase += 4;
    }
  }

  // Retain un-charred corner RGB on map so regional crater deformation is idempotent
  map._baseCornerR = cornerR;
  map._baseCornerG = cornerG;
  map._baseCornerB = cornerB;

  return { vertices, indices };
}

function sculptCraterOnMap(map, wx, wz, radius = 3.0, depth = 1.15) {
  if (!Number.isFinite(wx) || !Number.isFinite(wz) || radius <= 0 || depth <= 0) return null;
  const stride = MAP_SIZE + 1;
  const cornerHeights = map.cornerHeights;
  const baseCornerHeights = map.baseCornerHeights || cornerHeights;
  if (!map.craterDepth) map.craterDepth = new Float32Array(MAP_SIZE * MAP_SIZE);
  const craterDepth = map.craterDepth;

  const innerR = radius * 0.85;
  const outerR = radius * 1.18;
  const lipSpan = Math.max(0.001, outerR - innerR);
  const clampedDepth = clamp(depth, 0.22, 1.55);

  const minGx = clamp(Math.floor((wx - outerR) / TILE_SIZE), 1, MAP_SIZE - 1);
  const maxGx = clamp(Math.ceil((wx + outerR) / TILE_SIZE), 1, MAP_SIZE - 1);
  const minGz = clamp(Math.floor((wz - outerR) / TILE_SIZE), 1, MAP_SIZE - 1);
  const maxGz = clamp(Math.ceil((wz + outerR) / TILE_SIZE), 1, MAP_SIZE - 1);

  for (let gz = minGz; gz <= maxGz; gz++) {
    const cz = gz * TILE_SIZE;
    for (let gx = minGx; gx <= maxGx; gx++) {
      const cx = gx * TILE_SIZE;
      const dist = Math.hypot(cx - wx, cz - wz);
      if (dist >= outerR) continue;

      const tIdx = Math.min(gz, MAP_SIZE - 1) * MAP_SIZE + Math.min(gx, MAP_SIZE - 1);
      const biome = map.biomes[tIdx];
      const matScale = biome === BIOME.CONCRETE ? 0.6 : 1.0;
      const cIdx = gz * stride + gx;
      const baseH = baseCornerHeights[cIdx];

      if (dist <= innerR) {
        const t = dist / Math.max(0.001, innerR);
        const bowl = Math.pow(Math.cos(t * Math.PI * 0.5), 1.45);
        const drop = clampedDepth * matScale * bowl;
        const targetH = Math.max(baseH - 1.55, cornerHeights[cIdx] - drop);
        cornerHeights[cIdx] = Math.max(-2.4, Math.min(cornerHeights[cIdx], targetH));
      } else {
        const lt = (dist - innerR) / lipSpan;
        const rimPeak = clamp(clampedDepth * 0.3, 0.26, 0.44) * matScale;
        const lift = Math.sin(lt * Math.PI) * rimPeak;
        // Raise upturned rim lip unless vertex is already deep inside an overlapping pit
        if (cornerHeights[cIdx] >= baseH - 0.18) {
          cornerHeights[cIdx] = Math.min(baseH + 0.44, Math.max(cornerHeights[cIdx], baseH + lift));
        }
      }
    }
  }

  const minTx = clamp(Math.floor((wx - outerR) / TILE_SIZE), 0, MAP_SIZE - 1);
  const maxTx = clamp(Math.ceil((wx + outerR) / TILE_SIZE), 0, MAP_SIZE - 1);
  const minTz = clamp(Math.floor((wz - outerR) / TILE_SIZE), 0, MAP_SIZE - 1);
  const maxTz = clamp(Math.ceil((wz + outerR) / TILE_SIZE), 0, MAP_SIZE - 1);

  for (let tz = minTz; tz <= maxTz; tz++) {
    const tWz = (tz + 0.5) * TILE_SIZE;
    for (let tx = minTx; tx <= maxTx; tx++) {
      const tWx = (tx + 0.5) * TILE_SIZE;
      const dist = Math.hypot(tWx - wx, tWz - wz);
      if (dist >= outerR) continue;
      const norm = clamp(1.0 - dist / outerR, 0, 1);
      const strength = clamp(norm * (0.45 + clampedDepth * 0.55), 0, 1);
      const idx = tz * MAP_SIZE + tx;
      if (strength > craterDepth[idx]) {
        craterDepth[idx] = strength;
      }
    }
  }

  return { minTx, maxTx, minTz, maxTz };
}

function flattenCraterAreaOnMap(map, tx, tz, w = 1, h = 1) {
  const stride = MAP_SIZE + 1;
  const cornerHeights = map.cornerHeights;
  const baseCornerHeights = map.baseCornerHeights;
  const craterDepth = map.craterDepth;
  if (!cornerHeights || !baseCornerHeights || !craterDepth) return null;

  const padX0 = clamp(Math.floor(tx), 0, MAP_SIZE - 1);
  const padZ0 = clamp(Math.floor(tz), 0, MAP_SIZE - 1);
  const padX1 = clamp(Math.floor(tx + Math.max(1, w)) - 1, padX0, MAP_SIZE - 1);
  const padZ1 = clamp(Math.floor(tz + Math.max(1, h)) - 1, padZ0, MAP_SIZE - 1);

  const minTx = clamp(padX0 - 1, 0, MAP_SIZE - 1);
  const maxTx = clamp(padX1 + 1, 0, MAP_SIZE - 1);
  const minTz = clamp(padZ0 - 1, 0, MAP_SIZE - 1);
  const maxTz = clamp(padZ1 + 1, 0, MAP_SIZE - 1);

  const minVx = minTx;
  const maxVx = maxTx + 1;
  const minVz = minTz;
  const maxVz = maxTz + 1;

  let changed = false;
  for (let z = minTz; z <= maxTz && !changed; z++) {
    const row = z * MAP_SIZE;
    for (let x = minTx; x <= maxTx; x++) {
      if (craterDepth[row + x] > 0.001) {
        changed = true;
        break;
      }
    }
  }
  for (let vz = minVz; vz <= maxVz && !changed; vz++) {
    const row = vz * stride;
    for (let vx = minVx; vx <= maxVx; vx++) {
      if (Math.abs(cornerHeights[row + vx] - baseCornerHeights[row + vx]) > 0.002) {
        changed = true;
        break;
      }
    }
  }
  if (!changed) return null;

  for (let z = minTz; z <= maxTz; z++) {
    const row = z * MAP_SIZE;
    const inPadZ = z >= padZ0 && z <= padZ1;
    for (let x = minTx; x <= maxTx; x++) {
      const idx = row + x;
      if (inPadZ && x >= padX0 && x <= padX1) {
        craterDepth[idx] = 0;
      } else {
        craterDepth[idx] = craterDepth[idx] < 0.14 ? 0 : craterDepth[idx] * 0.35;
      }
    }
  }

  for (let vz = minVz; vz <= maxVz; vz++) {
    const row = vz * stride;
    const inPadVz = vz >= padZ0 && vz <= padZ1 + 1;
    for (let vx = minVx; vx <= maxVx; vx++) {
      const cIdx = row + vx;
      if (inPadVz && vx >= padX0 && vx <= padX1 + 1) {
        cornerHeights[cIdx] = baseCornerHeights[cIdx];
      } else {
        cornerHeights[cIdx] = lerp(cornerHeights[cIdx], baseCornerHeights[cIdx], 0.65);
      }
    }
  }

  return { minVx, maxVx, minVz, maxVz, minTx, maxTx, minTz, maxTz };
}

function applyCraterChar(baseR, baseG, baseB, depth) {
  const d = clamp(depth, 0, 1);
  if (d <= 0.001) return [baseR, baseG, baseB];
  const rimBlend = smoothstep(0.02, 0.38, d);
  const coreBlend = smoothstep(0.3, 0.82, d);
  // Deep charcoal soot (0.09, 0.08, 0.09) in crater cavity, scorched rusty umber rim (0.26, 0.20, 0.17) on upturned lip
  const scR = lerp(0.26, 0.09, coreBlend);
  const scG = lerp(0.2, 0.08, coreBlend);
  const scB = lerp(0.17, 0.09, coreBlend);
  const charAmt = clamp(Math.max(rimBlend * 0.84, coreBlend * 0.96), 0, 0.96);
  return [lerp(baseR, scR, charAmt), lerp(baseG, scG, charAmt), lerp(baseB, scB, charAmt)];
}

/**
 * Fast regional terrain mesh updater after crater sculpting or foundation flattening.
 * Sculpts deep 3D blast bowls (up to -1.55) with raised upturned rim lips (+0.26..0.44),
 * recomputes crisp per-vertex normals (+1-vertex margin) for sunlit rim & shadowed cavity,
 * updates charred vertex RGB, and writes crater intensity into aFlags.z (offset 13).
 * Returns { minTileIdx, maxTileIdx } for gl.bufferSubData upload (56 floats/tile).
 */
export function deformTerrainVertices(map, vertices, minTx, maxTx, minTz, maxTz) {
  const stride = MAP_SIZE + 1;
  const x0 = clamp(Math.floor(minTx) - 2, 0, MAP_SIZE - 1);
  const x1 = clamp(Math.ceil(maxTx) + 2, 0, MAP_SIZE - 1);
  const z0 = clamp(Math.floor(minTz) - 2, 0, MAP_SIZE - 1);
  const z1 = clamp(Math.ceil(maxTz) + 2, 0, MAP_SIZE - 1);

  const cornerHeights = map.cornerHeights;
  const baseCornerHeights = map.baseCornerHeights;
  const craterDepth = map.craterDepth;
  const baseR = map._baseCornerR;
  const baseG = map._baseCornerG;
  const baseB = map._baseCornerB;

  const cw = x1 - x0 + 2;
  const ch = z1 - z0 + 2;
  const cLen = cw * ch;

  // Expanded +1-vertex margin height grid so per-vertex normals capture the exact sculpted rim & pit
  const ew = cw + 2;
  const eh = ch + 2;
  const eH = new Float32Array(ew * eh);

  const cDepth = new Float32Array(cLen);
  const cSculptH = new Float32Array(cLen);
  const cNx = new Float32Array(cLen);
  const cNy = new Float32Array(cLen);
  const cNz = new Float32Array(cLen);
  const cR = new Float32Array(cLen);
  const cG = new Float32Array(cLen);
  const cB = new Float32Array(cLen);

  const sampleCornerDepth = (cx, cz) => {
    if (!craterDepth) return 0;
    let dSum = 0;
    let dMax = 0;
    let dCnt = 0;
    for (let dz = -1; dz <= 0; dz++) {
      const tz = cz + dz;
      if (tz < 0 || tz >= MAP_SIZE) continue;
      for (let dx = -1; dx <= 0; dx++) {
        const tx = cx + dx;
        if (tx < 0 || tx >= MAP_SIZE) continue;
        const dVal = craterDepth[tz * MAP_SIZE + tx];
        dSum += dVal;
        if (dVal > dMax) dMax = dVal;
        dCnt++;
      }
    }
    const dAvg = dCnt > 0 ? dSum / dCnt : 0;
    return clamp(dMax * 0.6 + dAvg * 0.4, 0, 1);
  };

  const sampleMaxNeighborDepth = (cx, cz) => {
    if (!craterDepth) return 0;
    let m = 0;
    for (let dz = -2; dz <= 1; dz++) {
      const tz = cz + dz;
      if (tz < 0 || tz >= MAP_SIZE) continue;
      const row = tz * MAP_SIZE;
      for (let dx = -2; dx <= 1; dx++) {
        const tx = cx + dx;
        if (tx < 0 || tx >= MAP_SIZE) continue;
        const v = craterDepth[row + tx];
        if (v > m) m = v;
      }
    }
    return m;
  };

  const computeSculptedCornerHeight = (cx, cz, depth) => {
    const gx = clamp(cx, 0, MAP_SIZE);
    const gz = clamp(cz, 0, MAP_SIZE);
    const cIdx = gz * stride + gx;
    const rawH = cornerHeights[cIdx];
    if (!baseCornerHeights) return rawH;

    const baseH = baseCornerHeights[cIdx];
    const rawDelta = rawH - baseH;
    if (depth <= 0.001 && Math.abs(rawDelta) <= 0.002) {
      return rawH;
    }

    const tIdx = Math.min(gz, MAP_SIZE - 1) * MAP_SIZE + Math.min(gx, MAP_SIZE - 1);
    const matScale = map.biomes && map.biomes[tIdx] === BIOME.CONCRETE ? 0.6 : 1.0;

    if (rawDelta < -0.02 || depth >= 0.36) {
      // Deep dramatic sunken blast bowl (up to -1.55 world units below original ground)
      const desiredDrop = clamp(Math.max(-rawDelta, depth * 1.48 * matScale), 0, 1.55);
      return baseH - desiredDrop;
    }

    const maxNear = sampleMaxNeighborDepth(gx, gz);
    if (rawDelta > 0.004 || (maxNear > 0.3 && depth < 0.36)) {
      // Raised upturned dirt/asphalt rim lip (+0.26..0.44 units) framing the blast cavity
      const rimStrength =
        rawDelta > 0.004
          ? clamp(rawDelta / 0.12, 0.62, 1.0)
          : smoothstep(0.3, 0.8, maxNear) * (1.0 - smoothstep(0.14, 0.36, depth));
      const rimLift = clamp(Math.max(rawDelta, rimStrength * 0.38 * matScale), 0, 0.44);
      return baseH + rimLift;
    }

    return rawH;
  };

  // Pass 1: Evaluate sculpted heights across expanded +1-vertex margin grid
  for (let ez = 0; ez < eh; ez++) {
    const cz = z0 - 1 + ez;
    for (let ex = 0; ex < ew; ex++) {
      const cx = x0 - 1 + ex;
      const depth = sampleCornerDepth(clamp(cx, 0, MAP_SIZE), clamp(cz, 0, MAP_SIZE));
      const sh = computeSculptedCornerHeight(cx, cz, depth);
      eH[ez * ew + ex] = sh;

      const lx = ex - 1;
      const lz = ez - 1;
      if (lx >= 0 && lx < cw && lz >= 0 && lz < ch) {
        const localIdx = lz * cw + lx;
        cDepth[localIdx] = depth;
        cSculptH[localIdx] = sh;
      }
    }
  }

  // Pass 2: Crisp per-vertex normals from sculpted height grid + charred RGB
  for (let lz = 0; lz < ch; lz++) {
    const cz = z0 + lz;
    const ez = lz + 1;
    for (let lx = 0; lx < cw; lx++) {
      const cx = x0 + lx;
      const ex = lx + 1;
      const localIdx = lz * cw + lx;

      const hL = eH[ez * ew + (ex - 1)];
      const hR = eH[ez * ew + (ex + 1)];
      const hU = eH[(ez - 1) * ew + ex];
      const hD = eH[(ez + 1) * ew + ex];

      const dxSpan = (Math.min(MAP_SIZE, cx + 1) - Math.max(0, cx - 1)) * TILE_SIZE || TILE_SIZE;
      const dzSpan = (Math.min(MAP_SIZE, cz + 1) - Math.max(0, cz - 1)) * TILE_SIZE || TILE_SIZE;

      const depth = cDepth[localIdx];
      const cIdx = cz * stride + cx;
      const isDeformed =
        depth > 0.01 || (baseCornerHeights && Math.abs(cSculptH[localIdx] - baseCornerHeights[cIdx]) > 0.04);
      const slopeBoost = isDeformed ? 1.25 : 1.0;

      const dhdx = ((hR - hL) / dxSpan) * slopeBoost;
      const dhdz = ((hD - hU) / dzSpan) * slopeBoost;
      const nx = -dhdx;
      const ny = 1.0;
      const nz = -dhdz;
      const nLen = Math.hypot(nx, ny, nz) || 1.0;
      cNx[localIdx] = nx / nLen;
      cNy[localIdx] = ny / nLen;
      cNz[localIdx] = nz / nLen;

      if (baseR && baseG && baseB) {
        const [r, g, b] = applyCraterChar(baseR[cIdx], baseG[cIdx], baseB[cIdx], depth);
        cR[localIdx] = r;
        cG[localIdx] = g;
        cB[localIdx] = b;
      } else {
        cR[localIdx] = -1;
      }
    }
  }

  // Pass 3: Write updated corner Y, normals, charred RGB, and aFlags.z (crater intensity)
  const FLOATS_PER_TILE = 4 * TERRAIN_VERTEX_STRIDE; // 56
  for (let tz = z0; tz <= z1; tz++) {
    const lz = tz - z0;
    for (let tx = x0; tx <= x1; tx++) {
      const lx = tx - x0;
      const tileIdx = tz * MAP_SIZE + tx;
      const baseOff = tileIdx * FLOATS_PER_TILE;

      const lIdx0 = lz * cw + lx;
      const lIdx1 = lz * cw + lx + 1;
      const lIdx2 = (lz + 1) * cw + lx + 1;
      const lIdx3 = (lz + 1) * cw + lx;
      const lIndices = [lIdx0, lIdx1, lIdx2, lIdx3];

      for (let c = 0; c < 4; c++) {
        const off = baseOff + c * TERRAIN_VERTEX_STRIDE;
        const lIdx = lIndices[c];
        vertices[off + 1] = cSculptH[lIdx];
        vertices[off + 3] = cNx[lIdx];
        vertices[off + 4] = cNy[lIdx];
        vertices[off + 5] = cNz[lIdx];
        if (cR[lIdx] >= 0) {
          vertices[off + 8] = cR[lIdx];
          vertices[off + 9] = cG[lIdx];
          vertices[off + 10] = cB[lIdx];
        } else if (cDepth[lIdx] > 0.001) {
          const [r, g, b] = applyCraterChar(vertices[off + 8], vertices[off + 9], vertices[off + 10], cDepth[lIdx]);
          vertices[off + 8] = r;
          vertices[off + 9] = g;
          vertices[off + 10] = b;
        }
        // Pack per-vertex crater intensity (0..1) into aFlags.z for TERRAIN_CEL_FS cavity AO & rim cracks
        vertices[off + 13] = cDepth[lIdx];
      }
    }
  }

  return {
    minTileIdx: z0 * MAP_SIZE + x0,
    maxTileIdx: z1 * MAP_SIZE + x1,
  };
}
