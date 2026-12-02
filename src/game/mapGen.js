/**
 * Deterministic 80x80 Skirmish Map Generator & 14-float Terrain Mesh Builder.
 * Right-handed Y-up: X = East, Y = Up, Z = South.
 *
 * Biomes:
 *   0 = dirt (terracotta)
 *   1 = concrete (industrial base pads)
 *   2 = asphalt (highways / causeways)
 *   3 = marsh (toxic swamp)
 *   4 = seep (glowing acid seep channels)
 *   5 = cliff (steep rocky ridges)
 */

import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, lerp, smoothstep, SeededRNG } from '../engine/math.js';
import { PALETTE } from '../assets/palette.js';

export const BIOME = {
  DIRT: 0,
  CONCRETE: 1,
  ASPHALT: 2,
  MARSH: 3,
  SEEP: 4,
  CLIFF: 5,
};

export const TERRAIN_VERTEX_STRIDE = 14; // pos(3), normal(3), color(3), emissive(3), uv(2)

const MAP_SEEDS = {
  rustbasin: 104729,
  bridgehead: 224737,
  caldera: 350377,
};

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

function paintDisk(arr, cx, cz, radius, val) {
  const r2 = radius * radius;
  const minX = Math.max(0, Math.floor(cx - radius));
  const maxX = Math.min(MAP_SIZE - 1, Math.ceil(cx + radius));
  const minZ = Math.max(0, Math.floor(cz - radius));
  const maxZ = Math.min(MAP_SIZE - 1, Math.ceil(cz + radius));
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const dx = tx - cx;
      const dz = tz - cz;
      if (dx * dx + dz * dz <= r2) {
        arr[tz * MAP_SIZE + tx] = val;
      }
    }
  }
}

function paintAsphaltPolyline(points, halfWidth, biomes, heights, walkGrid, buildGrid, targetHeight = null) {
  for (let p = 0; p < points.length - 1; p++) {
    const [ax, az] = points[p];
    const [bx, bz] = points[p + 1];
    const lenSq = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
    const minX = Math.max(0, Math.floor(Math.min(ax, bx) - halfWidth - 1));
    const maxX = Math.min(MAP_SIZE - 1, Math.ceil(Math.max(ax, bx) + halfWidth + 1));
    const minZ = Math.max(0, Math.floor(Math.min(az, bz) - halfWidth - 1));
    const maxZ = Math.min(MAP_SIZE - 1, Math.ceil(Math.max(az, bz) + halfWidth + 1));
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const d = distToSegment(tx, tz, ax, az, bx, bz);
        if (d <= halfWidth) {
          const idx = tz * MAP_SIZE + tx;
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
          buildGrid[idx] = 0;
        }
      }
    }
  }
}

function paintSeepStream(points, seepRadius, marshRadius, biomes, heights, moisture, walkGrid, buildGrid, seed) {
  for (let p = 0; p < points.length - 1; p++) {
    const [ax, az] = points[p];
    const [bx, bz] = points[p + 1];
    const minX = Math.max(1, Math.floor(Math.min(ax, bx) - marshRadius - 2));
    const maxX = Math.min(MAP_SIZE - 2, Math.ceil(Math.max(ax, bx) + marshRadius + 2));
    const minZ = Math.max(1, Math.floor(Math.min(az, bz) - marshRadius - 2));
    const maxZ = Math.min(MAP_SIZE - 2, Math.ceil(Math.max(az, bz) + marshRadius + 2));
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const idx = tz * MAP_SIZE + tx;
        if (biomes[idx] === BIOME.ASPHALT || biomes[idx] === BIOME.CONCRETE) continue;
        const jitter = (fbm2D(tx * 0.16, tz * 0.16, seed + 19) - 0.5) * 1.1;
        const d = distToSegment(tx, tz, ax, az, bx, bz) + jitter;
        if (d <= seepRadius) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.58;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (d <= marshRadius) {
          if (biomes[idx] !== BIOME.SEEP) {
            biomes[idx] = BIOME.MARSH;
            heights[idx] = Math.min(heights[idx], -0.18);
            moisture[idx] = Math.max(moisture[idx], clamp(1.0 - (d - seepRadius) / (marshRadius - seepRadius + 0.1), 0.58, 0.96));
            buildGrid[idx] = 0;
          }
        }
      }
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

function seedCluster(crystals, usedSet, map, cx, cz, radius, variant, baseAmount, rng) {
  const minX = Math.max(2, Math.floor(cx - radius));
  const maxX = Math.min(MAP_SIZE - 3, Math.ceil(cx + radius));
  const minZ = Math.max(2, Math.floor(cz - radius));
  const maxZ = Math.min(MAP_SIZE - 3, Math.ceil(cz + radius));
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const idx = tz * MAP_SIZE + tx;
      if (usedSet.has(idx)) continue;
      if (map.walkGrid[idx] !== 1) continue;
      if (map.biomes[idx] === BIOME.CONCRETE || map.biomes[idx] === BIOME.ASPHALT) continue;
      const d = Math.hypot(tx - cx, tz - cz);
      if (d > radius) continue;
      const prob = smoothstep(radius + 0.3, 0.3, d);
      if (rng.next() < prob * 0.85) {
        usedSet.add(idx);
        const amt = Math.round(clamp(baseAmount * (0.45 + 0.55 * (1 - d / (radius + 0.5)) + rng.range(-0.15, 0.2)), 18, 95));
        crystals.push({ tx, tz, amount: amt, variant });
      }
    }
  }
}

function isInsideSpawnBuildZone(tx, tz, spawns) {
  // Exact 14x14 walkable/buildable base zone around spawns:
  // Team 0 (12, 67): [5..18, 60..73]; Team 1 (67, 12): [61..74, 6..19]
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    const minX = s.tx === 12 ? s.tx - 7 : s.tx - 6;
    const maxX = s.tx === 12 ? s.tx + 6 : s.tx + 7;
    const minZ = s.tz === 67 ? s.tz - 7 : s.tz - 6;
    const maxZ = s.tz === 67 ? s.tz + 6 : s.tz + 7;
    if (tx >= minX && tx <= maxX && tz >= minZ && tz <= maxZ) return true;
  }
  return false;
}

function stampBaseZones(spawns, biomes, heights, walkGrid, buildGrid, moisture, baseHeight) {
  // Keep 14x14 walkable & buildable terrace around each spawn, with an 11x11 weathered concrete pad at center
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    const minX = s.tx === 12 ? s.tx - 7 : s.tx - 6;
    const maxX = s.tx === 12 ? s.tx + 6 : s.tx + 7;
    const minZ = s.tz === 67 ? s.tz - 7 : s.tz - 6;
    const maxZ = s.tz === 67 ? s.tz + 6 : s.tz + 7;

    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        if (tx < 0 || tx >= MAP_SIZE || tz < 0 || tz >= MAP_SIZE) continue;
        const idx = tz * MAP_SIZE + tx;
        const inConcretePad = Math.abs(tx - s.tx) <= 5 && Math.abs(tz - s.tz) <= 5;
        biomes[idx] = inConcretePad ? BIOME.CONCRETE : BIOME.DIRT;
        heights[idx] = baseHeight;
        walkGrid[idx] = 1;
        buildGrid[idx] = 1;
        moisture[idx] = inConcretePad ? 0.08 : 0.16;
      }
    }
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

function populateRichProps(map, usedCrystals, rng) {
  const { biomes, walkGrid, spawns, props } = map;
  const occupied = new Set();

  const canPlaceProp = (tx, tz, allowImpassable = false) => {
    if (tx < 1 || tx >= MAP_SIZE - 1 || tz < 1 || tz >= MAP_SIZE - 1) return false;
    const idx = tz * MAP_SIZE + tx;
    if (occupied.has(idx)) return false;
    if (usedCrystals.has(idx)) return false;
    if (isInsideSpawnBuildZone(tx, tz, spawns)) return false;
    const b = biomes[idx];
    if (b === BIOME.ASPHALT || b === BIOME.CONCRETE || b === BIOME.SEEP) return false;
    if (!allowImpassable && walkGrid[idx] !== 1) return false;
    return true;
  };

  const addProp = (type, tx, tz, scaleMin, scaleMax, yawOverride = null) => {
    const idx = tz * MAP_SIZE + tx;
    occupied.add(idx);
    const { x, z } = map.tileToWorld(tx, tz);
    const wx = clamp(x + rng.range(-0.35, 0.35), 1.5, WORLD_SIZE - 1.5);
    const wz = clamp(z + rng.range(-0.35, 0.35), 1.5, WORLD_SIZE - 1.5);
    const wy = map.getHeightAtWorld(wx, wz);
    props.push({
      type,
      x: wx,
      y: wy,
      z: wz,
      yaw: yawOverride !== null ? yawOverride : rng.range(0, Math.PI * 2),
      scale: rng.range(scaleMin, scaleMax),
    });
  };

  // Pre-collect candidate buckets for each biome/role
  const outerRidgeTiles = [];
  const cliffSlopeTiles = [];
  const cliffRimTiles = [];
  const riverbankTiles = [];
  const marshTiles = [];
  const roadsideTiles = [];
  const baseRimTiles = [];
  const dirtScatterTiles = [];

  for (let tz = 1; tz < MAP_SIZE - 1; tz++) {
    for (let tx = 1; tx < MAP_SIZE - 1; tx++) {
      const idx = tz * MAP_SIZE + tx;
      if (usedCrystals.has(idx) || isInsideSpawnBuildZone(tx, tz, spawns)) continue;
      const b = biomes[idx];
      if (b === BIOME.ASPHALT || b === BIOME.CONCRETE || b === BIOME.SEEP) continue;

      const dSpawn = minDistToSpawns(tx, tz, spawns);
      const isOuterEdge = tx <= 4 || tx >= MAP_SIZE - 5 || tz <= 4 || tz >= MAP_SIZE - 5;
      const isCorner = (tx <= 11 && tz <= 11) || (tx >= MAP_SIZE - 12 && tz >= MAP_SIZE - 12);
      const nearCliff = hasAdjacentBiome(biomes, tx, tz, BIOME.CLIFF, 2);
      const nearSeep = hasAdjacentBiome(biomes, tx, tz, BIOME.SEEP, 2);
      const nearMarsh = hasAdjacentBiome(biomes, tx, tz, BIOME.MARSH, 2);
      const nearAsphalt = hasAdjacentBiome(biomes, tx, tz, BIOME.ASPHALT, 2);
      const nearConcrete = hasAdjacentBiome(biomes, tx, tz, BIOME.CONCRETE, 3);

      if (b === BIOME.CLIFF) {
        cliffSlopeTiles.push([tx, tz]);
        if (isOuterEdge || isCorner) outerRidgeTiles.push([tx, tz]);
      } else {
        if ((isOuterEdge || isCorner) && dSpawn > 14) outerRidgeTiles.push([tx, tz]);
        if (nearCliff) cliffRimTiles.push([tx, tz]);
        if (nearSeep || (nearMarsh && b !== BIOME.MARSH)) riverbankTiles.push([tx, tz]);
        if (b === BIOME.MARSH) marshTiles.push([tx, tz]);
        if (nearAsphalt && !hasAdjacentBiome(biomes, tx, tz, BIOME.ASPHALT, 0)) {
          roadsideTiles.push([tx, tz]);
        }
        if ((nearConcrete || (dSpawn >= 9.5 && dSpawn <= 17.5)) && walkGrid[idx] === 1) {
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
  shuffle(roadsideTiles);
  shuffle(baseRimTiles);
  shuffle(dirtScatterTiles);

  // 1. megaTower clusters framing outer ridges & corners (~32)
  let megaCount = 0;
  for (let i = 0; i < outerRidgeTiles.length && megaCount < 32; i++) {
    const [tx, tz] = outerRidgeTiles[i];
    if (!canPlaceProp(tx, tz, true)) continue;
    // Keep slight spacing between megaTowers
    if (props.some((p) => p.type === 'megaTower' && Math.hypot(p.x - (tx + 0.5) * TILE_SIZE, p.z - (tz + 0.5) * TILE_SIZE) < 4.5)) {
      continue;
    }
    addProp('megaTower', tx, tz, 1.05, 1.75);
    megaCount++;
  }
  // Fallback megaTowers on distant corners if outerRidgeTiles was sparse
  for (let i = 0; i < cliffSlopeTiles.length && megaCount < 28; i++) {
    const [tx, tz] = cliffSlopeTiles[i];
    if (!canPlaceProp(tx, tz, true)) continue;
    if (minDistToSpawns(tx, tz, spawns) < 16) continue;
    addProp('megaTower', tx, tz, 1.0, 1.6);
    megaCount++;
  }

  // 2. neonSign & pipeBridge along highways, bridges, and near base entrances
  // Guarantee prominent opening-frame neonSign & pipeBridge near SW & NE base entrances
  const signatureSpots = [
    ['neonSign', 17, 56],
    ['neonSign', 20, 62],
    ['neonSign', 62, 23],
    ['neonSign', 59, 17],
    ['pipeBridge', 21, 59],
    ['pipeBridge', 15, 57],
    ['pipeBridge', 58, 20],
    ['pipeBridge', 64, 22],
  ];
  let neonCount = 0;
  let pipeCount = 0;
  for (const [kind, stx, stz] of signatureSpots) {
    // Find nearest valid non-road, non-crystal, non-spawn-zone tile within 2 tiles
    for (let r = 0; r <= 2; r++) {
      let placed = false;
      for (let dz = -r; dz <= r && !placed; dz++) {
        for (let dx = -r; dx <= r && !placed; dx++) {
          const tx = stx + dx;
          const tz = stz + dz;
          if (canPlaceProp(tx, tz, true)) {
            addProp(kind, tx, tz, 0.9, 1.25);
            if (kind === 'neonSign') neonCount++;
            else pipeCount++;
            placed = true;
          }
        }
      }
      if (placed) break;
    }
  }

  for (let i = 0; i < roadsideTiles.length && neonCount < 28; i++) {
    const [tx, tz] = roadsideTiles[i];
    if (!canPlaceProp(tx, tz, true)) continue;
    if (props.some((p) => p.type === 'neonSign' && Math.hypot(p.x - (tx + 0.5) * TILE_SIZE, p.z - (tz + 0.5) * TILE_SIZE) < 7.0)) {
      continue;
    }
    addProp('neonSign', tx, tz, 0.85, 1.25);
    neonCount++;
  }

  for (let i = 0; i < roadsideTiles.length && pipeCount < 24; i++) {
    const [tx, tz] = roadsideTiles[i];
    if (!canPlaceProp(tx, tz, true)) continue;
    if (props.some((p) => p.type === 'pipeBridge' && Math.hypot(p.x - (tx + 0.5) * TILE_SIZE, p.z - (tz + 0.5) * TILE_SIZE) < 8.0)) {
      continue;
    }
    addProp('pipeBridge', tx, tz, 0.9, 1.3);
    pipeCount++;
  }

  // 3. rockCrag along cliff slopes (~50)
  let cragCount = 0;
  for (let i = 0; i < cliffSlopeTiles.length && cragCount < 52; i++) {
    const [tx, tz] = cliffSlopeTiles[i];
    if (!canPlaceProp(tx, tz, true)) continue;
    addProp('rockCrag', tx, tz, 0.8, 1.35);
    cragCount++;
  }
  for (let i = 0; i < cliffRimTiles.length && cragCount < 48; i++) {
    const [tx, tz] = cliffRimTiles[i];
    if (!canPlaceProp(tx, tz, true)) continue;
    addProp('rockCrag', tx, tz, 0.75, 1.2);
    cragCount++;
  }

  // 4. Dense treeCluster groves along cliff rims, riverbanks, and outer base edges (~155)
  let treeCount = 0;
  const treePools = [baseRimTiles, riverbankTiles, cliffRimTiles, marshTiles];
  for (const pool of treePools) {
    const poolCap = pool === baseRimTiles ? 46 : pool === riverbankTiles ? 54 : 36;
    let addedHere = 0;
    for (let i = 0; i < pool.length && addedHere < poolCap && treeCount < 160; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, true)) continue;
      addProp('treeCluster', tx, tz, 0.85, 1.45);
      treeCount++;
      addedHere++;
    }
  }

  // 5. bushMoss dotting marsh islets, roadsides, and concrete pad edges (~120)
  let bushCount = 0;
  const bushPools = [marshTiles, baseRimTiles, riverbankTiles, roadsideTiles, dirtScatterTiles];
  for (const pool of bushPools) {
    for (let i = 0; i < pool.length && bushCount < 126; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, false)) continue;
      addProp('bushMoss', tx, tz, 0.75, 1.3);
      bushCount++;
    }
  }

  // 6. Top up to ~395-415 props (strictly inside 360..440) using treeCluster / bushMoss / rockCrag on valid non-blocking tiles
  const fillerPool = [...riverbankTiles, ...cliffRimTiles, ...marshTiles, ...baseRimTiles, ...dirtScatterTiles];
  shuffle(fillerPool);
  for (let i = 0; i < fillerPool.length && props.length < 405; i++) {
    const [tx, tz] = fillerPool[i];
    if (!canPlaceProp(tx, tz, false)) continue;
    const roll = rng.next();
    const kind = roll < 0.48 ? 'treeCluster' : roll < 0.86 ? 'bushMoss' : 'rockCrag';
    addProp(kind, tx, tz, 0.8, 1.35);
  }
}

export function generateMap(mapId = 'rustbasin', customSeed) {
  const id = MAP_SEEDS[mapId] ? mapId : 'rustbasin';
  const seed = customSeed !== undefined ? (customSeed >>> 0) : MAP_SEEDS[id];
  const rng = new SeededRNG(seed);

  const N = MAP_SIZE * MAP_SIZE;
  const heights = new Float32Array(N);
  const biomes = new Uint8Array(N);
  const moisture = new Float32Array(N);
  const walkGrid = new Uint8Array(N);
  const buildGrid = new Uint8Array(N);

  walkGrid.fill(1);
  buildGrid.fill(1);

  const spawns = [
    { tx: 12, tz: 67 }, // Team 0 SW
    { tx: 67, tz: 12 }, // Team 1 NE
  ];

  const seepNodes = [];
  const initialCrystals = [];
  const props = [];

  if (id === 'rustbasin') {
    // Base organic terracotta dirt terrain with gentle hills
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const n = fbm2D(tx * 0.08, tz * 0.08, seed);
        heights[idx] = (n - 0.5) * 0.35;
        biomes[idx] = BIOME.DIRT;
      }
    }

    // Diagonal toxic marsh & acid-seep valley from NW (0,0) through center to SE (79,79)
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const warp = (fbm2D(tx * 0.09, tz * 0.09, seed + 31) - 0.5) * 6.5;
        const dDiag = Math.abs(tx - tz + warp);
        if (dDiag < 2.2) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.55;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dDiag < 6.8) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.18;
          moisture[idx] = clamp(1.0 - (dDiag - 2.2) / 5.0, 0.55, 0.95);
          buildGrid[idx] = 0;
        } else if (dDiag < 13.0) {
          moisture[idx] = clamp(0.65 * (1.0 - (dDiag - 6.8) / 6.5), 0.12, 0.65);
        } else {
          moisture[idx] = 0.12;
        }
      }
    }

    // Scenic curving acid-seep tributaries near SW & NE base vistas (visible in opening camera frame)
    paintSeepStream([[22, 48], [26, 52], [30, 56]], 1.45, 3.6, biomes, heights, moisture, walkGrid, buildGrid, seed);
    paintSeepStream([[57, 31], [53, 27], [49, 23]], 1.45, 3.6, biomes, heights, moisture, walkGrid, buildGrid, seed + 7);

    // Two wide asphalt ford crossings over the diagonal river + center hub
    paintAsphaltPolyline([[23, 27], [33, 21]], 2.4, biomes, heights, walkGrid, buildGrid, 0.05);
    paintAsphaltPolyline([[47, 59], [57, 53]], 2.4, biomes, heights, walkGrid, buildGrid, 0.05);

    for (let tz = 37; tz <= 43; tz++) {
      for (let tx = 37; tx <= 43; tx++) {
        const idx = tz * MAP_SIZE + tx;
        if (Math.hypot(tx - 40, tz - 40) <= 3.3) {
          biomes[idx] = BIOME.ASPHALT;
          heights[idx] = 0.04;
          walkGrid[idx] = 1;
          buildGrid[idx] = 0;
        }
      }
    }

    // SW & NE plateaus with terracotta cliff rims framing the 14x14 buildable base zone
    const plateaus = [
      {
        x0: 5, z0: 60, x1: 18, z1: 73,
        ramps: [[[12, 59], [15, 53]], [[19, 66], [25, 65]]],
        roads: [[[15, 53], [19, 44], [29, 39], [40, 40]], [[25, 65], [37, 64], [47, 59]]],
      },
      {
        x0: 61, z0: 6, x1: 74, z1: 19,
        ramps: [[[67, 20], [64, 26]], [[60, 13], [54, 14]]],
        roads: [[[64, 26], [60, 35], [50, 40], [40, 40]], [[54, 14], [42, 15], [32, 20]]],
      },
    ];

    for (const p of plateaus) {
      for (let tz = p.z0 - 2; tz <= p.z1 + 2; tz++) {
        for (let tx = p.x0 - 2; tx <= p.x1 + 2; tx++) {
          if (tx < 0 || tx >= MAP_SIZE || tz < 0 || tz >= MAP_SIZE) continue;
          const idx = tz * MAP_SIZE + tx;
          const inside = tx >= p.x0 && tx <= p.x1 && tz >= p.z0 && tz <= p.z1;
          if (!inside) {
            biomes[idx] = BIOME.CLIFF;
            heights[idx] = 1.05;
            walkGrid[idx] = 0;
            buildGrid[idx] = 0;
          }
        }
      }

      // Carve sloped asphalt ramps through cliff rim
      for (const ramp of p.ramps) {
        paintAsphaltPolyline(ramp, 2.2, biomes, heights, walkGrid, buildGrid, (tProj) => lerp(2.0, 0.0, tProj));
      }
      // Curving asphalt feeder roads leading toward valley crossings
      for (const road of p.roads) {
        paintAsphaltPolyline(road, 1.85, biomes, heights, walkGrid, buildGrid, 0.05);
      }
    }

    // Stamp flat 14x14 base terrace with 11x11 concrete pad inside
    stampBaseZones(spawns, biomes, heights, walkGrid, buildGrid, moisture, 2.0);

    // Decorative tactical rocky outcrops along far flanks & map corners (preserving wide routes)
    const rockRidges = [
      [6, 36, 3.2], [73, 43, 3.2], [36, 73, 3.0], [43, 6, 3.0],
      [6, 6, 4.2], [73, 73, 4.2],
    ];
    for (const [rx, rz, rr] of rockRidges) {
      for (let tz = Math.floor(rz - rr); tz <= Math.ceil(rz + rr); tz++) {
        for (let tx = Math.floor(rx - rr); tx <= Math.ceil(rx + rr); tx++) {
          if (tx < 1 || tx >= MAP_SIZE - 1 || tz < 1 || tz >= MAP_SIZE - 1) continue;
          if (Math.hypot(tx - rx, tz - rz) <= rr) {
            const idx = tz * MAP_SIZE + tx;
            biomes[idx] = BIOME.CLIFF;
            heights[idx] = 2.4;
            walkGrid[idx] = 0;
            buildGrid[idx] = 0;
          }
        }
      }
    }

    seepNodes.push(
      { tx: 33, tz: 37, variant: 2 },
      { tx: 46, tz: 42, variant: 2 },
      { tx: 22, tz: 46, variant: 1 },
      { tx: 57, tz: 33, variant: 1 },
      { tx: 26, tz: 18, variant: 1 },
      { tx: 53, tz: 61, variant: 1 }
    );
  } else if (id === 'bridgehead') {
    // Acid chasm bisecting map diagonally with 3 wide industrial highway causeways
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const n = fbm2D(tx * 0.08, tz * 0.08, seed);
        const dDiag = Math.abs(tx - tz);
        if (dDiag < 11.5) {
          biomes[idx] = dDiag < 7.5 ? BIOME.SEEP : BIOME.MARSH;
          heights[idx] = dDiag < 7.5 ? -0.9 : -0.25;
          moisture[idx] = dDiag < 7.5 ? 1.0 : 0.78;
          walkGrid[idx] = dDiag < 7.5 ? 0 : 1;
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.25;
          moisture[idx] = clamp(0.6 - (dDiag - 11.5) * 0.04, 0.12, 0.6);
        }
      }
    }

    // Scenic acid-seep side-basins visible right in the opening camera frame
    paintSeepStream([[22, 48], [26, 51]], 1.5, 3.6, biomes, heights, moisture, walkGrid, buildGrid, seed);
    paintSeepStream([[57, 31], [53, 28]], 1.5, 3.6, biomes, heights, moisture, walkGrid, buildGrid, seed + 13);

    // Central Voltaic island
    paintDisk(biomes, 40, 40, 8.5, BIOME.DIRT);
    paintDisk(heights, 40, 40, 8.5, 0.2);
    paintDisk(walkGrid, 40, 40, 8.5, 1);
    paintDisk(buildGrid, 40, 40, 8.5, 0);

    // Outer terracotta rock banks framing the rear edges of SW/NE bases
    const cliffBanks = [
      [3, 62, 4, 75], [5, 74, 17, 76],
      [75, 4, 76, 17], [62, 3, 74, 5],
    ];
    for (const [x0, z0, x1, z1] of cliffBanks) {
      for (let tz = z0; tz <= z1; tz++) {
        for (let tx = x0; tx <= x1; tx++) {
          const idx = tz * MAP_SIZE + tx;
          biomes[idx] = BIOME.CLIFF;
          heights[idx] = 1.65;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        }
      }
    }

    // Three wide asphalt highway causeways across the chasm + curving feeder roads
    const bridges = [
      [[19, 60], [40, 40], [60, 19]], // Central highway
      [[14, 28], [28, 14]],           // NW bridge
      [[51, 65], [65, 51]],           // SE bridge
      [[13, 59], [14, 42], [14, 28]], // West curving feeder road
      [[65, 51], [65, 37], [66, 20]], // East curving feeder road
      [[19, 66], [35, 66], [51, 65]], // South feeder road
      [[28, 14], [44, 13], [60, 13]], // North feeder road
    ];
    for (const road of bridges) {
      paintAsphaltPolyline(road, 2.35, biomes, heights, walkGrid, buildGrid, 0.25);
    }

    stampBaseZones(spawns, biomes, heights, walkGrid, buildGrid, moisture, 0.25);

    seepNodes.push(
      { tx: 37, tz: 37, variant: 2 },
      { tx: 43, tz: 43, variant: 2 },
      { tx: 22, tz: 46, variant: 1 },
      { tx: 57, tz: 33, variant: 1 },
      { tx: 19, tz: 21, variant: 1 },
      { tx: 60, tz: 58, variant: 1 }
    );
  } else {
    // 'caldera' — Twin Seep Caldera: open bowl with central Voltaic crater & mossy terraces
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const dCenter = Math.hypot(tx - 40, tz - 40);
        const n = fbm2D(tx * 0.08, tz * 0.08, seed);
        if (dCenter < 3.4) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.6;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCenter < 11.5) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.15;
          moisture[idx] = clamp(1.0 - (dCenter - 3.4) / 9.0, 0.5, 0.95);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.3 + smoothstep(18, 34, dCenter) * 0.5;
          moisture[idx] = clamp(0.45 * (1.0 - (dCenter - 11.5) / 14.0), 0.12, 0.45);
        }
      }
    }

    // Scenic mossy acid-seep brooks visible near SW & NE base openings
    paintSeepStream([[22, 48], [26, 51], [29, 55]], 1.45, 3.6, biomes, heights, moisture, walkGrid, buildGrid, seed);
    paintSeepStream([[57, 31], [53, 28], [50, 24]], 1.45, 3.6, biomes, heights, moisture, walkGrid, buildGrid, seed + 11);

    // Curving asphalt feeder roads from SW & NE bases toward the caldera rim
    paintAsphaltPolyline([[13, 59], [16, 51], [25, 45]], 1.9, biomes, heights, walkGrid, buildGrid, 0.3);
    paintAsphaltPolyline([[19, 66], [28, 63], [36, 54]], 1.9, biomes, heights, walkGrid, buildGrid, 0.3);
    paintAsphaltPolyline([[66, 20], [63, 28], [54, 34]], 1.9, biomes, heights, walkGrid, buildGrid, 0.3);
    paintAsphaltPolyline([[60, 13], [51, 16], [43, 25]], 1.9, biomes, heights, walkGrid, buildGrid, 0.3);

    // Terracotta rock banks behind SW & NE bases + outer rim cliffs in NW/SE corners
    const bankRects = [
      [3, 59, 4, 75], [5, 74, 18, 75],
      [75, 4, 76, 20], [61, 4, 74, 5],
    ];
    for (const [x0, z0, x1, z1] of bankRects) {
      for (let tz = z0; tz <= z1; tz++) {
        for (let tx = x0; tx <= x1; tx++) {
          const idx = tz * MAP_SIZE + tx;
          biomes[idx] = BIOME.CLIFF;
          heights[idx] = 1.85;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        }
      }
    }

    paintDisk(biomes, 7, 7, 5.5, BIOME.CLIFF);
    paintDisk(heights, 7, 7, 5.5, 2.3);
    paintDisk(walkGrid, 7, 7, 5.5, 0);
    paintDisk(buildGrid, 7, 7, 5.5, 0);

    paintDisk(biomes, 72, 72, 5.5, BIOME.CLIFF);
    paintDisk(heights, 72, 72, 5.5, 2.3);
    paintDisk(walkGrid, 72, 72, 5.5, 0);
    paintDisk(buildGrid, 72, 72, 5.5, 0);

    stampBaseZones(spawns, biomes, heights, walkGrid, buildGrid, moisture, 0.45);

    seepNodes.push(
      { tx: 37, tz: 40, variant: 2 },
      { tx: 43, tz: 40, variant: 2 },
      { tx: 21, tz: 21, variant: 1 },
      { tx: 58, tz: 58, variant: 1 },
      { tx: 28, tz: 52, variant: 1 },
      { tx: 51, tz: 27, variant: 1 }
    );
  }

  const cornerHeights = buildCornerHeights(heights);

  const map = {
    id,
    seed,
    size: MAP_SIZE,
    tileSize: TILE_SIZE,
    worldSize: WORLD_SIZE,
    heights,
    cornerHeights,
    biomes,
    moisture,
    walkGrid,
    buildGrid,
    tiles: biomes,
    seepNodes,
    seeps: seepNodes,
    initialCrystals,
    props,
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
  };

  // Seed initial crystal clusters: starter fields right near base vistas + rich valley/crater fields
  const used = new Set();
  if (id === 'rustbasin') {
    seedCluster(initialCrystals, used, map, 24, 58, 4.2, 1, 78, rng);
    seedCluster(initialCrystals, used, map, 55, 21, 4.2, 1, 78, rng);
  } else if (id === 'bridgehead') {
    seedCluster(initialCrystals, used, map, 22, 54, 4.0, 1, 78, rng);
    seedCluster(initialCrystals, used, map, 57, 25, 4.0, 1, 78, rng);
  } else {
    seedCluster(initialCrystals, used, map, 23, 57, 4.2, 1, 78, rng);
    seedCluster(initialCrystals, used, map, 56, 22, 4.2, 1, 78, rng);
  }

  // Seep-node blooms
  for (const node of seepNodes) {
    const rad = node.variant === 2 ? 4.8 : 4.2;
    const baseAmt = node.variant === 2 ? 82 : 74;
    seedCluster(initialCrystals, used, map, node.tx, node.tz, rad, node.variant, baseAmt, rng);
  }

  // Populate 360-440 lush overgrown cyberpunk props keeping 14x14 spawn zones, roads, and crystals clear
  populateRichProps(map, used, rng);

  return map;
}

/**
 * Builds the 80x80 terrain mesh in exact 14-float vertex stride matching gl.js & shaders.js:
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

  for (let tz = 0; tz < MAP_SIZE; tz++) {
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const idx = tz * MAP_SIZE + tx;
      const biome = map.biomes[idx];
      const moist = map.moisture[idx];

      const x0 = tx * TILE_SIZE;
      const x1 = (tx + 1) * TILE_SIZE;
      const z0 = tz * TILE_SIZE;
      const z1 = (tz + 1) * TILE_SIZE;

      const y0 = map.cornerHeights[tz * stride + tx];
      const y1 = map.cornerHeights[tz * stride + tx + 1];
      const y2 = map.cornerHeights[(tz + 1) * stride + tx + 1];
      const y3 = map.cornerHeights[(tz + 1) * stride + tx];

      const d1x = x0 - x1;
      const d1y = y3 - y1;
      const d1z = z1 - z0;
      const d2x = x1 - x0;
      const d2y = y2 - y0;
      const d2z = z1 - z0;
      let nx = d1y * d2z - d1z * d2y;
      let ny = d1z * d2x - d1x * d2z;
      let nz = d1x * d2y - d1y * d2x;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;

      const h = hash2D(tx, tz, map.seed + 777);
      const band = h < 0.33 ? -0.06 : h > 0.68 ? 0.05 : 0.0;
      let r = 0, g = 0, b = 0;
      let er = 0, eg = 0, eb = 0;

      if (biome === BIOME.DIRT) {
        const t = clamp(0.25 + h * 0.55 + moist * 0.25, 0, 1);
        r = lerp(PALETTE.terrain.dirt[0], PALETTE.terrain.dirtDark[0], t) + band * 0.5;
        g = lerp(PALETTE.terrain.dirt[1], PALETTE.terrain.dirtDark[1], t) + band * 0.4;
        b = lerp(PALETTE.terrain.dirt[2], PALETTE.terrain.dirtDark[2], t) + band * 0.3;
      } else if (biome === BIOME.CONCRETE) {
        const isSeam = (tx % 3 === 0 || tz % 3 === 0) ? -0.045 : 0.025;
        const t = h * 0.4;
        r = lerp(PALETTE.terrain.concrete[0], PALETTE.terrain.concreteLight[0], t) + isSeam;
        g = lerp(PALETTE.terrain.concrete[1], PALETTE.terrain.concreteLight[1], t) + isSeam;
        b = lerp(PALETTE.terrain.concrete[2], PALETTE.terrain.concreteLight[2], t) + isSeam;
      } else if (biome === BIOME.ASPHALT) {
        const stripe = ((tx + tz) % 4 === 0 && h > 0.6) ? 0.08 : 0.0;
        r = PALETTE.terrain.asphalt[0] + band * 0.4 + stripe;
        g = PALETTE.terrain.asphalt[1] + band * 0.4 + stripe;
        b = PALETTE.terrain.asphalt[2] + band * 0.4 + stripe * 0.7;
      } else if (biome === BIOME.MARSH) {
        r = PALETTE.terrain.marsh[0] + band * 0.4;
        g = PALETTE.terrain.marsh[1] + band * 0.6 + moist * 0.05;
        b = PALETTE.terrain.marsh[2] + band * 0.4;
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
      } else {
        const slopeShade = clamp((ny - 0.5) * 0.35, -0.14, 0.06);
        r = PALETTE.terrain.cliff[0] + band * 0.5 + slopeShade;
        g = PALETTE.terrain.cliff[1] + band * 0.4 + slopeShade;
        b = PALETTE.terrain.cliff[2] + band * 0.4 + slopeShade;
      }

      r = clamp(r, 0, 1);
      g = clamp(g, 0, 1);
      b = clamp(b, 0, 1);

      const corners = [
        [x0, y0, z0, x0 / WORLD_SIZE, z0 / WORLD_SIZE],
        [x1, y1, z0, x1 / WORLD_SIZE, z0 / WORLD_SIZE],
        [x1, y2, z1, x1 / WORLD_SIZE, z1 / WORLD_SIZE],
        [x0, y3, z1, x0 / WORLD_SIZE, z1 / WORLD_SIZE],
      ];

      const emissive = Math.max(er, eg, eb);
      const specHatch = biome === BIOME.CLIFF ? 0.55 : biome === BIOME.SEEP ? 0.1 : 0.25;

      for (let c = 0; c < 4; c++) {
        const [vx, vy, vz, u, v] = corners[c];
        vertices[vOffset++] = vx;
        vertices[vOffset++] = vy;
        vertices[vOffset++] = vz;
        vertices[vOffset++] = nx;
        vertices[vOffset++] = ny;
        vertices[vOffset++] = nz;
        vertices[vOffset++] = u;
        vertices[vOffset++] = v;
        vertices[vOffset++] = r;
        vertices[vOffset++] = g;
        vertices[vOffset++] = b;
        vertices[vOffset++] = emissive;
        vertices[vOffset++] = specHatch;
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

  return { vertices, indices };
}
