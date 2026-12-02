/**
 * Deterministic 144x144 Skirmish Map Generator & 14-float Terrain Mesh Builder.
 * Right-handed Y-up: X = East, Y = Up, Z = South.
 * WORLD_SIZE = 288.0 (TILE_SIZE = 2.0).
 *
 * Biomes:
 *   0 = dirt (terracotta)
 *   1 = concrete (industrial base pads)
 *   2 = asphalt (highways / causeways / relay pads)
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
        const jitter = (fbm2D(tx * 0.14, tz * 0.14, seed + 19) - 0.5) * 1.3;
        const d = distToSegment(tx, tz, ax, az, bx, bz) + jitter;
        if (d <= seepRadius) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.60;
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
      } else if (biomes[idx] === BIOME.CLIFF || biomes[idx] === BIOME.SEEP) {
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

export function getSpawnZoneBounds(spawn) {
  // Team 0 at SW corner uses [tx-7..tx+6, tz-7..tz+6]
  // Team 1 at NE corner uses [tx-6..tx+7, tz-6..tz+7]
  const isSW = spawn.tx < MAP_SIZE * 0.5;
  const minX = isSW ? spawn.tx - 7 : spawn.tx - 6;
  const maxX = isSW ? spawn.tx + 6 : spawn.tx + 7;
  const minZ = isSW ? spawn.tz - 7 : spawn.tz - 6;
  const maxZ = isSW ? spawn.tz + 6 : spawn.tz + 7;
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
  const { biomes, walkGrid, spawns, salvageNodes, props } = map;
  const occupied = new Set();

  for (const s of salvageNodes) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        occupied.add((s.tz + dz) * MAP_SIZE + (s.tx + dx));
      }
    }
  }

  const canPlaceProp = (tx, tz, allowImpassable = false, allowSeep = false) => {
    if (tx < 2 || tx >= MAP_SIZE - 2 || tz < 2 || tz >= MAP_SIZE - 2) return false;
    const idx = tz * MAP_SIZE + tx;
    if (occupied.has(idx)) return false;
    if (usedCrystals.has(idx)) return false;
    if (isInsideSpawnBuildZone(tx, tz, spawns)) return false;
    const b = biomes[idx];
    if (b === BIOME.ASPHALT || b === BIOME.CONCRETE) return false;
    if (!allowSeep && b === BIOME.SEEP) return false;
    if (!allowImpassable && walkGrid[idx] !== 1) return false;
    return true;
  };

  // Spatial hash for fast O(1) distance queries across ~2,200 props
  const cellSize = 10;
  const propBuckets = new Map();
  const bucketKey = (cx, cz) => ((cx + 128) << 10) | (cz + 128);

  const addProp = (type, tx, tz, scaleMin, scaleMax, yawOverride = null) => {
    const idx = tz * MAP_SIZE + tx;
    occupied.add(idx);
    const { x, z } = map.tileToWorld(tx, tz);
    const wx = clamp(x + rng.range(-0.35, 0.35), 2.5, WORLD_SIZE - 2.5);
    const wz = clamp(z + rng.range(-0.35, 0.35), 2.5, WORLD_SIZE - 2.5);
    const wy = map.getHeightAtWorld(wx, wz);
    const prop = {
      type,
      x: wx,
      y: wy,
      z: wz,
      yaw: yawOverride !== null ? yawOverride : rng.range(0, Math.PI * 2),
      scale: rng.range(scaleMin, scaleMax),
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

  // Reserve a wider 4-tile ring around Salvage Relays for clean capture & visual legibility
  for (const s of salvageNodes) {
    for (let dz = -4; dz <= 4; dz++) {
      for (let dx = -4; dx <= 4; dx++) {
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
  const roadsideTiles = [];
  const baseRimTiles = [];
  const dirtScatterTiles = [];

  for (let tz = 2; tz < MAP_SIZE - 2; tz++) {
    for (let tx = 2; tx < MAP_SIZE - 2; tx++) {
      const idx = tz * MAP_SIZE + tx;
      if (usedCrystals.has(idx) || occupied.has(idx) || isInsideSpawnBuildZone(tx, tz, spawns)) continue;
      const b = biomes[idx];
      if (b === BIOME.ASPHALT || b === BIOME.CONCRETE) continue;
      if (b === BIOME.SEEP) {
        seepTiles.push([tx, tz]);
        continue;
      }

      const dSpawn = minDistToSpawns(tx, tz, spawns);
      const isOuterEdge = tx <= 8 || tx >= MAP_SIZE - 9 || tz <= 8 || tz >= MAP_SIZE - 9;
      const isCorner = (tx <= 18 && tz <= 18) || (tx >= MAP_SIZE - 19 && tz >= MAP_SIZE - 19);
      const nearCliff = hasAdjacentBiome(biomes, tx, tz, BIOME.CLIFF, 2);
      const nearSeep = hasAdjacentBiome(biomes, tx, tz, BIOME.SEEP, 2);
      const nearMarsh = hasAdjacentBiome(biomes, tx, tz, BIOME.MARSH, 2);
      const nearAsphalt = hasAdjacentBiome(biomes, tx, tz, BIOME.ASPHALT, 2);
      const nearConcrete = hasAdjacentBiome(biomes, tx, tz, BIOME.CONCRETE, 4);

      if (b === BIOME.CLIFF) {
        cliffSlopeTiles.push([tx, tz]);
        if (isOuterEdge || isCorner) outerRidgeTiles.push([tx, tz]);
      } else {
        if ((isOuterEdge || isCorner) && dSpawn > 15) outerRidgeTiles.push([tx, tz]);
        if (nearCliff) cliffRimTiles.push([tx, tz]);
        if (nearSeep || (nearMarsh && b !== BIOME.MARSH)) riverbankTiles.push([tx, tz]);
        if (b === BIOME.MARSH) marshTiles.push([tx, tz]);
        if (nearAsphalt && !hasAdjacentBiome(biomes, tx, tz, BIOME.ASPHALT, 0)) {
          roadsideTiles.push([tx, tz]);
        }
        if ((nearConcrete || (dSpawn >= 9 && dSpawn <= 23)) && walkGrid[idx] === 1) {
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
  shuffle(roadsideTiles);
  shuffle(baseRimTiles);
  shuffle(dirtScatterTiles);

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

  // City-grid 4-tile tactical maneuver avenues every 14 tiles for open-ground city blocks
  const isTacticalAvenue = (tx, tz) => (tx % 14 < 4) || (tz % 14 < 4);

  // Signature cyberpunk skyline vistas framing SW & NE starting hubs (strictly outside 14x14 build zones)
  const sw = spawns[0];
  const ne = spawns[1];
  const signatureSpots = [
    ['megaplexBlock', sw.tx + 9, sw.tz - 12],
    ['skylineCitadel', sw.tx - 11, sw.tz - 10],
    ['urbanCanopyBlock', sw.tx + 10, sw.tz + 5],
    ['cyberSpire', sw.tx + 12, sw.tz - 14],
    ['arcologyBlock', sw.tx - 10, sw.tz - 4],
    ['habBlock', sw.tx + 8, sw.tz + 9],
    ['megaplexBlock', ne.tx - 9, ne.tz + 12],
    ['skylineCitadel', ne.tx + 11, ne.tz + 10],
    ['urbanCanopyBlock', ne.tx - 10, ne.tz - 5],
    ['cyberSpire', ne.tx - 12, ne.tz + 14],
    ['arcologyBlock', ne.tx + 9, ne.tz - 8],
    ['habBlock', ne.tx - 8, ne.tz - 9],
    ['industrialComplex', sw.tx - 9, sw.tz + 9],
    ['industrialComplex', ne.tx + 9, ne.tz + 4],
    ['holoBillboard', sw.tx + 8, sw.tz - 6],
    ['holoBillboard', ne.tx - 8, ne.tz + 6],
    ['neonSign', sw.tx + 5, sw.tz - 10],
    ['neonSign', ne.tx - 5, ne.tz + 10],
    ['pipeBridge', sw.tx + 9, sw.tz - 2],
    ['pipeBridge', ne.tx - 9, ne.tz + 2],
    ['ruinedOverpass', sw.tx + 13, sw.tz - 8],
    ['ruinedOverpass', ne.tx - 13, ne.tz + 8],
    ['cyberCrateCluster', sw.tx + 8, sw.tz + 1],
    ['cyberCrateCluster', ne.tx - 8, ne.tz - 1],
  ];
  for (const [kind, stx, stz] of signatureSpots) {
    for (let r = 0; r <= 4; r++) {
      let placed = false;
      for (let dz = -r; dz <= r && !placed; dz++) {
        for (let dx = -r; dx <= r && !placed; dx++) {
          const tx = stx + dx;
          const tz = stz + dz;
          if (canPlaceProp(tx, tz, true, false)) {
            addProp(kind, tx, tz, 1.05, 1.48);
            placed = true;
          }
        }
      }
      if (placed) break;
    }
  }

  // 1. Dense Interlocking Cyberpunk Megacity Skyline & Corporate Arcologies
  const addUrbanPool = (kind, pools, targetCount, minDist, minScale, maxScale, gateAvenues = true) => {
    let count = 0;
    for (const pool of pools) {
      const bypassAvenue = !gateAvenues
        || pool === outerRidgeTiles
        || pool === cliffSlopeTiles
        || pool === cliffRimTiles
        || pool === roadsideTiles;
      for (let i = 0; i < pool.length && count < targetCount; i++) {
        const [tx, tz] = pool[i];
        if (!bypassAvenue && isTacticalAvenue(tx, tz)) continue;
        if (!canPlaceProp(tx, tz, true, false)) continue;
        if (!farEnough(kind, tx, tz, minDist)) continue;
        addProp(kind, tx, tz, minScale, maxScale);
        count++;
      }
    }
  };

  addUrbanPool('megaplexBlock', [outerRidgeTiles, cliffRimTiles, roadsideTiles, cliffSlopeTiles, dirtScatterTiles], 120, 5.4, 1.05, 1.55);
  addUrbanPool('skylineCitadel', [outerRidgeTiles, cliffSlopeTiles, cliffRimTiles, roadsideTiles], 85, 6.2, 1.05, 1.65);
  addUrbanPool('urbanCanopyBlock', [riverbankTiles, cliffRimTiles, roadsideTiles, baseRimTiles, dirtScatterTiles], 125, 5.2, 1.05, 1.55);
  addUrbanPool('cyberSpire', [outerRidgeTiles, cliffSlopeTiles, cliffRimTiles, roadsideTiles, dirtScatterTiles], 155, 4.2, 1.05, 1.65);
  addUrbanPool('habBlock', [roadsideTiles, cliffRimTiles, outerRidgeTiles, baseRimTiles, dirtScatterTiles], 220, 3.6, 1.0, 1.50);
  addUrbanPool('arcologyBlock', [outerRidgeTiles, cliffRimTiles, roadsideTiles, cliffSlopeTiles, dirtScatterTiles], 115, 4.8, 1.0, 1.48);
  addUrbanPool('megaTower', [outerRidgeTiles, cliffSlopeTiles, cliffRimTiles, roadsideTiles, dirtScatterTiles], 125, 4.5, 1.05, 1.75);
  addUrbanPool('industrialComplex', [cliffRimTiles, roadsideTiles, outerRidgeTiles, dirtScatterTiles], 95, 5.4, 1.0, 1.48);

  // 2. Dense Urban Infrastructure & Street Hardware
  addUrbanPool('ruinedOverpass', [roadsideTiles, cliffRimTiles, dirtScatterTiles], 55, 6.8, 1.0, 1.38, false);
  addUrbanPool('holoBillboard', [roadsideTiles, baseRimTiles, cliffRimTiles, dirtScatterTiles], 70, 5.8, 0.95, 1.32, false);
  addUrbanPool('neonSign', [roadsideTiles, baseRimTiles, cliffRimTiles, dirtScatterTiles], 90, 4.6, 0.95, 1.38, false);
  addUrbanPool('pipeBridge', [roadsideTiles, cliffRimTiles, riverbankTiles], 65, 5.8, 0.95, 1.38, false);

  let crateCount = 0;
  for (const pool of [roadsideTiles, baseRimTiles, dirtScatterTiles]) {
    for (let i = 0; i < pool.length && crateCount < 75; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, false, false) || !farEnough('cyberCrateCluster', tx, tz, 5.5)) continue;
      addProp('cyberCrateCluster', tx, tz, 0.95, 1.32);
      crateCount++;
    }
  }

  // 3. River/chasm islets (acidIslet) and floating overhead cargo drones (skyDrone)
  let isletCount = 0;
  for (const pool of [seepTiles, marshTiles]) {
    for (let i = 0; i < pool.length && isletCount < 42; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, true, true) || !farEnough('acidIslet', tx, tz, 5.5)) continue;
      addProp('acidIslet', tx, tz, 0.9, 1.45);
      isletCount++;
    }
  }

  let skyCount = 0;
  for (const pool of [seepTiles, riverbankTiles, cliffRimTiles, roadsideTiles]) {
    for (let i = 0; i < pool.length && skyCount < 38; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, true, true) || !farEnough('skyDrone', tx, tz, 9.5)) continue;
      addProp('skyDrone', tx, tz, 1.0, 1.38);
      skyCount++;
    }
  }

  // 4. Geological crags along cliff slopes & ridges (~95)
  let cragCount = 0;
  for (const pool of [cliffSlopeTiles, cliffRimTiles]) {
    for (let i = 0; i < pool.length && cragCount < 95; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, true, false)) continue;
      addProp('rockCrag', tx, tz, 0.9, 1.45);
      cragCount++;
    }
  }

  // 5. Lush overgrown city canopy trees (~270), moss bushes (~170), and spore ferns (~140)
  let treeCount = 0;
  for (const pool of [baseRimTiles, riverbankTiles, cliffRimTiles, marshTiles, dirtScatterTiles]) {
    const cap = pool === riverbankTiles ? 75 : 55;
    let here = 0;
    for (let i = 0; i < pool.length && here < cap && treeCount < 270; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, true, false)) continue;
      addProp('treeCluster', tx, tz, 0.92, 1.55);
      treeCount++;
      here++;
    }
  }

  let fernCount = 0;
  for (const pool of [marshTiles, riverbankTiles, baseRimTiles]) {
    for (let i = 0; i < pool.length && fernCount < 140; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, false, false)) continue;
      addProp('sporeFern', tx, tz, 0.85, 1.4);
      fernCount++;
    }
  }

  let bushCount = 0;
  for (const pool of [marshTiles, riverbankTiles, roadsideTiles, dirtScatterTiles]) {
    for (let i = 0; i < pool.length && bushCount < 170; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, false, false)) continue;
      addProp('bushMoss', tx, tz, 0.82, 1.38);
      bushCount++;
    }
  }

  // Top up to ~2,200 dense interlocking cyberpunk props (cleanly inside 1800..2700)
  const filler = [...cliffRimTiles, ...roadsideTiles, ...outerRidgeTiles, ...dirtScatterTiles, ...riverbankTiles, ...marshTiles];
  shuffle(filler);
  for (let i = 0; i < filler.length && props.length < 2200; i++) {
    const [tx, tz] = filler[i];
    if (!canPlaceProp(tx, tz, false, false)) continue;
    const roll = rng.next();
    const inAve = isTacticalAvenue(tx, tz);
    const kind = inAve
      ? (roll < 0.45 ? 'bushMoss' : roll < 0.80 ? 'treeCluster' : 'holoBillboard')
      : roll < 0.16 ? 'habBlock'
      : roll < 0.30 ? 'megaplexBlock'
      : roll < 0.44 ? 'urbanCanopyBlock'
      : roll < 0.56 ? 'cyberSpire'
      : roll < 0.66 ? 'skylineCitadel'
      : roll < 0.76 ? 'arcologyBlock'
      : roll < 0.84 ? 'megaTower'
      : roll < 0.92 ? 'treeCluster'
      : 'bushMoss';
    addProp(kind, tx, tz, 0.95, 1.52);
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
    { tx: 16, tz: 127 }, // Team 0 SW
    { tx: 127, tz: 16 }, // Team 1 NE
  ];

  const seepNodes = [];
  const salvageNodes = [];
  const initialCrystals = [];
  const props = [];

  if (id === 'rustbasin') {
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.55;
        biomes[idx] = BIOME.DIRT;
      }
    }

    // Winding diagonal toxic canyon river across 144x144 valley
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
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
          heights[idx] = -0.20;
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
    paintSeepStream([[30, 96], [38, 102], [46, 106]], 1.8, 4.4, biomes, heights, moisture, walkGrid, buildGrid, seed);
    paintSeepStream([[113, 47], [105, 41], [97, 37]], 1.8, 4.4, biomes, heights, moisture, walkGrid, buildGrid, seed + 7);
    paintSeepStream([[24, 34], [34, 24]], 1.7, 4.2, biomes, heights, moisture, walkGrid, buildGrid, seed + 19);
    paintSeepStream([[119, 109], [109, 119]], 1.7, 4.2, biomes, heights, moisture, walkGrid, buildGrid, seed + 23);

    // Three highway bridges over the central acid river + center rotary
    paintAsphaltPolyline([[37, 45], [51, 33]], 2.8, biomes, heights, walkGrid, buildGrid, 0.08);
    paintAsphaltPolyline([[92, 110], [106, 98]], 2.8, biomes, heights, walkGrid, buildGrid, 0.08);
    paintAsphaltPolyline([[63, 81], [81, 63]], 3.0, biomes, heights, walkGrid, buildGrid, 0.08);
    paintDisk(biomes, 72, 72, 4.8, BIOME.ASPHALT);
    paintDisk(heights, 72, 72, 4.8, 0.08);
    paintDisk(walkGrid, 72, 72, 4.8, 1);
    paintDisk(buildGrid, 72, 72, 4.8, 0);

    // Elevated SW & NE base plateaus (14x14 build zones + ramps + feeder highways)
    const plateaus = [
      {
        x0: 9, z0: 120, x1: 22, z1: 133,
        ramps: [[[16, 119], [20, 110]], [[23, 127], [32, 125]]],
        roads: [[[20, 110], [28, 92], [48, 80], [72, 72]], [[32, 125], [64, 122], [92, 110]]],
      },
      {
        x0: 121, z0: 10, x1: 134, z1: 23,
        ramps: [[[127, 24], [123, 33]], [[120, 16], [111, 18]]],
        roads: [[[123, 33], [115, 51], [95, 63], [72, 72]], [[111, 18], [79, 21], [51, 33]]],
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
            heights[idx] = 1.1;
            walkGrid[idx] = 0;
            buildGrid[idx] = 0;
          }
        }
      }
      for (const ramp of p.ramps) {
        paintAsphaltPolyline(ramp, 2.4, biomes, heights, walkGrid, buildGrid, (tProj) => lerp(2.0, 0.0, tProj));
      }
      for (const road of p.roads) {
        paintAsphaltPolyline(road, 2.1, biomes, heights, walkGrid, buildGrid, 0.08);
      }
    }

    // Flanking scenic terraced rock mesas
    const rockRidges = [
      [10, 68, 5.2], [133, 75, 5.2], [68, 133, 4.8], [75, 10, 4.8],
      [10, 10, 6.2], [133, 133, 6.2], [44, 62, 3.6], [99, 81, 3.6],
    ];
    for (const [rx, rz, rr] of rockRidges) {
      for (let tz = Math.floor(rz - rr); tz <= Math.ceil(rz + rr); tz++) {
        for (let tx = Math.floor(rx - rr); tx <= Math.ceil(rx + rr); tx++) {
          if (tx < 1 || tx >= MAP_SIZE - 1 || tz < 1 || tz >= MAP_SIZE - 1) continue;
          if (Math.hypot(tx - rx, tz - rz) <= rr) {
            const idx = tz * MAP_SIZE + tx;
            biomes[idx] = BIOME.CLIFF;
            heights[idx] = 2.6;
            walkGrid[idx] = 0;
            buildGrid[idx] = 0;
          }
        }
      }
    }

    stampBaseZones(spawns, biomes, heights, walkGrid, buildGrid, moisture, 2.0);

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
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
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
    paintSeepStream([[32, 92], [40, 99]], 2.0, 4.8, biomes, heights, moisture, walkGrid, buildGrid, seed);
    paintSeepStream([[111, 51], [103, 44]], 2.0, 4.8, biomes, heights, moisture, walkGrid, buildGrid, seed + 13);

    // Central fortified Voltaic island inside chasm
    paintDisk(biomes, 72, 72, 13.0, BIOME.DIRT);
    paintDisk(heights, 72, 72, 13.0, 0.25);
    paintDisk(walkGrid, 72, 72, 13.0, 1);
    paintDisk(buildGrid, 72, 72, 13.0, 0);

    // Outer megacity canyon cliff rims behind SW/NE flanks
    const cliffBanks = [
      [3, 110, 6, 139], [6, 137, 34, 140],
      [137, 4, 140, 34], [109, 3, 138, 6],
    ];
    for (const [x0, z0, x1, z1] of cliffBanks) {
      for (let tz = z0; tz <= z1; tz++) {
        for (let tx = x0; tx <= x1; tx++) {
          const idx = tz * MAP_SIZE + tx;
          biomes[idx] = BIOME.CLIFF;
          heights[idx] = 1.9;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        }
      }
    }

    // 4 wide industrial highway causeways across the chasm + arterial ring roads
    const bridges = [
      [[26, 118], [72, 72], [118, 26]],
      [[22, 48], [48, 22]],
      [[95, 121], [121, 95]],
      [[42, 82], [62, 62]],
      [[82, 102], [102, 82]],
      [[18, 114], [20, 82], [22, 48]],
      [[121, 95], [123, 62], [125, 29]],
      [[26, 127], [60, 125], [95, 121]],
      [[48, 22], [83, 18], [117, 16]],
    ];
    for (const road of bridges) {
      paintAsphaltPolyline(road, 2.7, biomes, heights, walkGrid, buildGrid, 0.25);
    }

    stampBaseZones(spawns, biomes, heights, walkGrid, buildGrid, moisture, 0.25);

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
      { tx: 72, tz: 62 },
      { tx: 72, tz: 82 },
      { tx: 32, tz: 52 },
      { tx: 111, tz: 91 },
      { tx: 52, tz: 114 },
      { tx: 91, tz: 29 }
    );
  } else {
    // 'caldera' — Expansive Concentric Crater with Rocky Containment Rings
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const dCenter = Math.hypot(tx - 72, tz - 72);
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

    paintSeepStream([[34, 96], [42, 102], [50, 108]], 1.8, 4.4, biomes, heights, moisture, walkGrid, buildGrid, seed);
    paintSeepStream([[109, 47], [101, 41], [93, 35]], 1.8, 4.4, biomes, heights, moisture, walkGrid, buildGrid, seed + 11);

    // 4 radial containment highways leading into the caldera bowl + perimeter lanes
    paintAsphaltPolyline([[18, 118], [28, 98], [46, 84]], 2.3, biomes, heights, walkGrid, buildGrid, 0.32);
    paintAsphaltPolyline([[25, 126], [48, 120], [64, 96]], 2.3, biomes, heights, walkGrid, buildGrid, 0.32);
    paintAsphaltPolyline([[125, 25], [115, 45], [97, 59]], 2.3, biomes, heights, walkGrid, buildGrid, 0.32);
    paintAsphaltPolyline([[118, 17], [95, 23], [79, 47]], 2.3, biomes, heights, walkGrid, buildGrid, 0.32);
    paintAsphaltPolyline([[22, 72], [44, 44], [72, 22]], 2.1, biomes, heights, walkGrid, buildGrid, 0.35);
    paintAsphaltPolyline([[72, 121], [99, 99], [121, 72]], 2.1, biomes, heights, walkGrid, buildGrid, 0.35);

    const bankRects = [
      [3, 108, 6, 139], [6, 137, 34, 140],
      [137, 4, 140, 35], [109, 3, 138, 6],
    ];
    for (const [x0, z0, x1, z1] of bankRects) {
      for (let tz = z0; tz <= z1; tz++) {
        for (let tx = x0; tx <= x1; tx++) {
          const idx = tz * MAP_SIZE + tx;
          biomes[idx] = BIOME.CLIFF;
          heights[idx] = 2.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        }
      }
    }

    for (const [cx, cz, cr] of [[11, 11, 8.5], [132, 132, 8.5], [52, 52, 3.8], [91, 91, 3.8]]) {
      paintDisk(biomes, cx, cz, cr, BIOME.CLIFF);
      paintDisk(heights, cx, cz, cr, 2.5);
      paintDisk(walkGrid, cx, cz, cr, 0);
      paintDisk(buildGrid, cx, cz, cr, 0);
    }

    stampBaseZones(spawns, biomes, heights, walkGrid, buildGrid, moisture, 0.45);

    seepNodes.push(
      { tx: 66, tz: 72, variant: 2 },
      { tx: 78, tz: 72, variant: 2 },
      { tx: 34, tz: 34, variant: 1 },
      { tx: 109, tz: 109, variant: 1 },
      { tx: 46, tz: 96, variant: 1 },
      { tx: 97, tz: 47, variant: 1 },
      { tx: 32, tz: 108, variant: 1 },
      { tx: 111, tz: 35, variant: 1 }
    );

    salvageNodes.push(
      { tx: 54, tz: 72 },
      { tx: 89, tz: 72 },
      { tx: 72, tz: 54 },
      { tx: 72, tz: 89 },
      { tx: 36, tz: 114 },
      { tx: 107, tz: 29 }
    );
  }

  for (let i = 0; i < salvageNodes.length; i++) {
    stampSalvagePad(salvageNodes[i], biomes, heights, walkGrid, buildGrid);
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
    salvageNodes,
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

  // Seed initial starter bio-mineral fields right near base vistas + rich expansion blooms
  const used = new Set();
  for (const s of salvageNodes) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        used.add((s.tz + dz) * MAP_SIZE + (s.tx + dx));
      }
    }
  }

  seedCluster(initialCrystals, used, map, spawns[0].tx + 12, spawns[0].tz - 12, 4.6, 1, 78, rng);
  seedCluster(initialCrystals, used, map, spawns[1].tx - 12, spawns[1].tz + 12, 4.6, 1, 78, rng);

  for (const node of seepNodes) {
    const rad = node.variant === 2 ? 5.2 : 4.5;
    const baseAmt = node.variant === 2 ? 84 : 74;
    seedCluster(initialCrystals, used, map, node.tx, node.tz, rad, node.variant, baseAmt, rng);
  }

  populateRichProps(map, used, rng);

  return map;
}

/**
 * Builds the 144x144 terrain mesh in exact 14-float vertex stride matching gl.js & shaders.js:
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
      let r = 0, g = 0, b = 0;
      let er = 0, eg = 0, eb = 0;

      if (biome === BIOME.DIRT) {
        const t = clamp(0.28 + h * 0.45 + moist * 0.27, 0, 1);
        r = lerp(PALETTE.terrain.dirt[0], PALETTE.terrain.dirtDark[0], t) + band * 0.45;
        g = lerp(PALETTE.terrain.dirt[1], PALETTE.terrain.dirtDark[1], t) + band * 0.38;
        b = lerp(PALETTE.terrain.dirt[2], PALETTE.terrain.dirtDark[2], t) + band * 0.32;
      } else if (biome === BIOME.CONCRETE) {
        const t = h * 0.35;
        r = lerp(PALETTE.terrain.concrete[0], PALETTE.terrain.concreteLight[0], t) + band * 0.22;
        g = lerp(PALETTE.terrain.concrete[1], PALETTE.terrain.concreteLight[1], t) + band * 0.22;
        b = lerp(PALETTE.terrain.concrete[2], PALETTE.terrain.concreteLight[2], t) + band * 0.22;
      } else if (biome === BIOME.ASPHALT) {
        const stripe = ((tx + tz) % 6 === 0 && h > 0.72) ? 0.035 : 0.0;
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
      } else {
        r = PALETTE.terrain.cliff[0] + band * 0.4;
        g = PALETTE.terrain.cliff[1] + band * 0.35;
        b = PALETTE.terrain.cliff[2] + band * 0.35;
      }

      tileR[idx] = clamp(r, 0, 1);
      tileG[idx] = clamp(g, 0, 1);
      tileB[idx] = clamp(b, 0, 1);
      tileEmissive[idx] = Math.max(er, eg, eb);
      tileSpec[idx] = biome === BIOME.CLIFF ? 0.48 : biome === BIOME.SEEP ? 0.1 : 0.22;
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
      const d1x = x0 - x1, d1y = y3 - y1, d1z = z1 - z0;
      const d2x = x1 - x0, d2y = y2 - y0, d2z = z1 - z0;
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
      let wSum = 0, rSum = 0, gSum = 0, bSum = 0, sSum = 0;
      let nxSum = 0, nySum = 0, nzSum = 0;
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
      if (rawNy[cIdx] < 0.80) {
        cornerNx[cIdx] = rawNx[cIdx];
        cornerNy[cIdx] = rawNy[cIdx];
        cornerNz[cIdx] = rawNz[cIdx];
        continue;
      }
      let sx = rawNx[cIdx] * 2.0, sy = rawNy[cIdx] * 2.0, sz = rawNz[cIdx] * 2.0;
      for (const [ox, oz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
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
        [x0, y0, z0, x0 / WORLD_SIZE, z0 / WORLD_SIZE, cornerNx[cIdx0], cornerNy[cIdx0], cornerNz[cIdx0], cornerR[cIdx0], cornerG[cIdx0], cornerB[cIdx0], cornerSpec[cIdx0]],
        [x1, y1, z0, x1 / WORLD_SIZE, z0 / WORLD_SIZE, cornerNx[cIdx1], cornerNy[cIdx1], cornerNz[cIdx1], cornerR[cIdx1], cornerG[cIdx1], cornerB[cIdx1], cornerSpec[cIdx1]],
        [x1, y2, z1, x1 / WORLD_SIZE, z1 / WORLD_SIZE, cornerNx[cIdx2], cornerNy[cIdx2], cornerNz[cIdx2], cornerR[cIdx2], cornerG[cIdx2], cornerB[cIdx2], cornerSpec[cIdx2]],
        [x0, y3, z1, x0 / WORLD_SIZE, z1 / WORLD_SIZE, cornerNx[cIdx3], cornerNy[cIdx3], cornerNz[cIdx3], cornerR[cIdx3], cornerG[cIdx3], cornerB[cIdx3], cornerSpec[cIdx3]],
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

  return { vertices, indices };
}
