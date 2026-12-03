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
 *   6 = water (deep navigable coastal/canal water)
 *   7 = ford (shallow navigable crossing)
 *   8 = ramp (smooth driveable switchback ramp)
 */

import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, lerp, smoothstep, SeededRNG } from '../engine/math.js';
import { PALETTE } from '../assets/palette.js';
import { EXPANSION_MAPS } from './expansionConfig.js';
import { WAVE2_MAPS, WAVE2_MAP_CATALOG, WAVE2_MAP_BY_ID, WAVE2_MAP_SEEDS, WAVE2_HAZARD_CONFIG } from './wave2MapConfig.js';

export { WAVE2_MAPS, WAVE2_MAP_CATALOG };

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
  if (typeof raw === 'number' && Number.isFinite(raw)) return (Math.floor(raw) >>> 0);
  const str = String(raw).trim();
  if (!str) return fallback >>> 0;
  const num = Number(str);
  if (Number.isFinite(num)) return (Math.floor(num) >>> 0);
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
          buildGrid[idx] = 1;
        }
      }
    }
  }
}

function paintCityRoadGrid(biomes, heights, walkGrid, buildGrid, spawns, seepNodes, salvageNodes, starterClusters = null, gridLines = [22, 44, 66, 88, 110, 128], preserveElevation = false) {
  const clusters = starterClusters || [
    { tx: spawns[0].tx + 12, tz: spawns[0].tz - 12 },
    { tx: spawns[1].tx - 12, tz: spawns[1].tz + 12 },
  ];

  const paintRoadTile = (tx, tz) => {
    if (tx < 3 || tx >= MAP_SIZE - 3 || tz < 3 || tz >= MAP_SIZE - 3) return;
    const idx = tz * MAP_SIZE + tx;
    if (biomes[idx] !== BIOME.DIRT || walkGrid[idx] !== 1) return;

    for (let i = 0; i < spawns.length; i++) {
      if (Math.hypot(tx - spawns[i].tx, tz - spawns[i].tz) <= 10.0) return;
    }
    for (let i = 0; i < clusters.length; i++) {
      if (Math.hypot(tx - clusters[i].tx, tz - clusters[i].tz) <= 10.0) return;
    }
    for (let i = 0; i < seepNodes.length; i++) {
      if (Math.hypot(tx - seepNodes[i].tx, tz - seepNodes[i].tz) <= 7.0) return;
    }
    for (let i = 0; i < salvageNodes.length; i++) {
      if (Math.hypot(tx - salvageNodes[i].tx, tz - salvageNodes[i].tz) <= 3.0) return;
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

function paintRingRoad(cx, cz, radius, halfWidth, segments, biomes, heights, walkGrid, buildGrid, targetHeight = 0.14) {
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push([
      clamp(Math.round(cx + Math.cos(a) * radius), 5, MAP_SIZE - 6),
      clamp(Math.round(cz + Math.sin(a) * radius), 5, MAP_SIZE - 6),
    ]);
  }
  paintAsphaltPolyline(pts, halfWidth, biomes, heights, walkGrid, buildGrid, targetHeight);
}

function paintSpawnSpokesAndRing(spawns, halfWidth, biomes, heights, walkGrid, buildGrid, targetHeight = 0.14, centerRadius = 2.4) {
  const cx = 72;
  const cz = 72;
  if (centerRadius > 0) {
    paintDisk(biomes, cx, cz, centerRadius, BIOME.ASPHALT);
    paintDisk(heights, cx, cz, centerRadius, targetHeight);
    paintDisk(walkGrid, cx, cz, centerRadius, 1);
    paintDisk(buildGrid, cx, cz, centerRadius, 1);
  }
  // Radial spokes from every spawn to center
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    paintAsphaltPolyline([[s.tx, s.tz], [cx, cz]], halfWidth, biomes, heights, walkGrid, buildGrid, targetHeight);
  }
  // Cyclic perimeter ring connecting spawns in angular order
  if (spawns.length >= 3) {
    const ordered = [...spawns].sort((a, b) => Math.atan2(a.tz - cz, a.tx - cx) - Math.atan2(b.tz - cz, b.tx - cx));
    for (let i = 0; i < ordered.length; i++) {
      const a = ordered[i];
      const b = ordered[(i + 1) % ordered.length];
      paintAsphaltPolyline([[a.tx, a.tz], [b.tx, b.tz]], Math.max(1.0, halfWidth - 0.1), biomes, heights, walkGrid, buildGrid, targetHeight);
    }
  }
}

function paintCliffMesa(cx, cz, radius, height, biomes, heights, walkGrid, buildGrid, seed, spawns) {
  const minX = Math.max(2, Math.floor(cx - radius - 2));
  const maxX = Math.min(MAP_SIZE - 3, Math.ceil(cx + radius + 2));
  const minZ = Math.max(2, Math.floor(cz - radius - 2));
  const maxZ = Math.min(MAP_SIZE - 3, Math.ceil(cz + radius + 2));
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      let nearSpawn = false;
      for (let i = 0; i < spawns.length; i++) {
        if (Math.hypot(tx - spawns[i].tx, tz - spawns[i].tz) <= 13.0) {
          nearSpawn = true;
          break;
        }
      }
      if (nearSpawn) continue;
      const jitter = (fbm2D(tx * 0.14, tz * 0.14, seed + 53) - 0.5) * 1.6;
      if (Math.hypot(tx - cx, tz - cz) + jitter <= radius) {
        const idx = tz * MAP_SIZE + tx;
        if (biomes[idx] === BIOME.ASPHALT || biomes[idx] === BIOME.CONCRETE) continue;
        biomes[idx] = BIOME.CLIFF;
        heights[idx] = height;
        walkGrid[idx] = 0;
        buildGrid[idx] = 0;
      }
    }
  }
}

function computeRegularSpawns(players, radius = 54, angleOffsetDeg = 135) {
  const cx = 72;
  const cz = 72;
  const toPoint = (deg) => {
    const rad = (deg * Math.PI) / 180;
    return {
      tx: clamp(Math.round(cx + Math.cos(rad) * radius), 16, MAP_SIZE - 17),
      tz: clamp(Math.round(cz + Math.sin(rad) * radius), 16, MAP_SIZE - 17),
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

function computeStarterClusters(spawns) {
  const cx = 72;
  const cz = 72;
  return spawns.map((s) => {
    const dx = cx - s.tx;
    const dz = cz - s.tz;
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    const px = -uz;
    const pz = ux;
    return {
      tx: clamp(Math.round(s.tx + ux * 13.5 + px * 6.5), 8, MAP_SIZE - 9),
      tz: clamp(Math.round(s.tz + uz * 13.5 + pz * 6.5), 8, MAP_SIZE - 9),
    };
  });
}

function ensureCrystalPocketWalkable(cx, cz, radius, biomes, heights, walkGrid, buildGrid, spawns, targetHeight = 0.15) {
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
function paintRollingHills(heights, biomes, seed, opts = {}) {
  const baseH = opts.baseHeight ?? 0.25;
  const amp = opts.amplitude ?? 0.62;
  const freq = opts.frequency ?? 0.036;
  const duneWeight = opts.duneWeight ?? 0.0;
  const duneAngle = opts.duneAngle ?? 0.65;
  const cosA = Math.cos(duneAngle);
  const sinA = Math.sin(duneAngle);

  for (let tz = 0; tz < MAP_SIZE; tz++) {
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const idx = tz * MAP_SIZE + tx;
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
function paintTerracedPlateau(cx, cz, rx, rz, plateauHeight, biomes, heights, walkGrid, buildGrid, seed, spawns, opts = {}) {
  const h = Math.max(1.85, plateauHeight);
  const cliffThick = opts.cliffThickness ?? 2.2;
  const minDistFromSpawn = opts.minSpawnDist ?? 13.5;
  const chamfer = opts.chamfer ?? 0.18;
  const minX = Math.max(2, Math.floor(cx - rx - cliffThick - 2));
  const maxX = Math.min(MAP_SIZE - 3, Math.ceil(cx + rx + cliffThick + 2));
  const minZ = Math.max(2, Math.floor(cz - rz - cliffThick - 2));
  const maxZ = Math.min(MAP_SIZE - 3, Math.ceil(cz + rz + cliffThick + 2));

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
      const idx = tz * MAP_SIZE + tx;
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
function paintSwitchbackRamp(waypoints, halfWidth, hStart, hEnd, biomes, heights, walkGrid, buildGrid) {
  if (!Array.isArray(waypoints) || waypoints.length < 2) return;
  const segLens = [];
  let totalLen = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const d = Math.hypot(waypoints[i + 1][0] - waypoints[i][0], waypoints[i + 1][1] - waypoints[i][1]);
    segLens.push(d);
    totalLen += d;
  }
  totalLen = Math.max(1e-4, totalLen);

  let minX = MAP_SIZE - 1;
  let maxX = 0;
  let minZ = MAP_SIZE - 1;
  let maxZ = 0;
  for (const [wx, wz] of waypoints) {
    minX = Math.min(minX, Math.floor(wx - halfWidth - 2));
    maxX = Math.max(maxX, Math.ceil(wx + halfWidth + 2));
    minZ = Math.min(minZ, Math.floor(wz - halfWidth - 2));
    maxZ = Math.max(maxZ, Math.ceil(wz + halfWidth + 2));
  }
  minX = clamp(minX, 2, MAP_SIZE - 3);
  maxX = clamp(maxX, 2, MAP_SIZE - 3);
  minZ = clamp(minZ, 2, MAP_SIZE - 3);
  maxZ = clamp(maxZ, 2, MAP_SIZE - 3);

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
        const idx = tz * MAP_SIZE + tx;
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
function paintWaterStream(points, waterRadius, bankRadius, biomes, heights, moisture, walkGrid, buildGrid, seed) {
  for (let p = 0; p < points.length - 1; p++) {
    const [ax, az] = points[p];
    const [bx, bz] = points[p + 1];
    const minX = Math.max(1, Math.floor(Math.min(ax, bx) - bankRadius - 2));
    const maxX = Math.min(MAP_SIZE - 2, Math.ceil(Math.max(ax, bx) + bankRadius + 2));
    const minZ = Math.max(1, Math.floor(Math.min(az, bz) - bankRadius - 2));
    const maxZ = Math.min(MAP_SIZE - 2, Math.ceil(Math.max(az, bz) + bankRadius + 2));
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const idx = tz * MAP_SIZE + tx;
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
          heights[idx] = Math.min(heights[idx], lerp(-0.20, 0.14, (d - waterRadius) / Math.max(0.5, bankRadius - waterRadius)));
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
function paintWaterBay(cx, cz, rx, rz, biomes, heights, moisture, walkGrid, buildGrid, seed) {
  const minX = Math.max(1, Math.floor(cx - rx - 3));
  const maxX = Math.min(MAP_SIZE - 2, Math.ceil(cx + rx + 3));
  const minZ = Math.max(1, Math.floor(cz - rz - 3));
  const maxZ = Math.min(MAP_SIZE - 2, Math.ceil(cz + rz + 3));
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const idx = tz * MAP_SIZE + tx;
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
function paintFordCrossing(ax, az, bx, bz, halfWidth, biomes, heights, moisture, walkGrid, buildGrid, depth = -0.22) {
  const minX = Math.max(2, Math.floor(Math.min(ax, bx) - halfWidth - 1));
  const maxX = Math.min(MAP_SIZE - 3, Math.ceil(Math.max(ax, bx) + halfWidth + 1));
  const minZ = Math.max(2, Math.floor(Math.min(az, bz) - halfWidth - 1));
  const maxZ = Math.min(MAP_SIZE - 3, Math.ceil(Math.max(az, bz) + halfWidth + 1));
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if (distToSegment(tx, tz, ax, az, bx, bz) <= halfWidth) {
        const idx = tz * MAP_SIZE + tx;
        if (biomes[idx] === BIOME.ASPHALT || biomes[idx] === BIOME.CONCRETE || biomes[idx] === BIOME.RAMP) continue;
        biomes[idx] = BIOME.FORD;
        heights[idx] = depth;
        moisture[idx] = Math.max(moisture[idx], 0.90);
        walkGrid[idx] = 1;
        buildGrid[idx] = 0;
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
        const rawD = distToSegment(tx, tz, ax, az, bx, bz);
        if (rawD > marshRadius + 0.7) continue;
        const jitter = (fbm2D(tx * 0.14, tz * 0.14, seed + 19) - 0.5) * 1.3;
        const d = rawD + jitter;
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
      const b = map.biomes[idx];
      if (b === BIOME.CONCRETE || b === BIOME.ASPHALT || b === BIOME.WATER || b === BIOME.FORD || b === BIOME.RAMP) continue;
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

function populateRichProps(map, usedCrystals, rng, propOpts = {}) {
  const { biomes, walkGrid, spawns, salvageNodes, props } = map;
  const densityMult = propOpts.densityMult ?? 0.80;
  const allowSparseDry = !!propOpts.allowSparseDry;
  const isLegacy2P = LEGACY_2P_MAPS.has(map.id) && densityMult >= 0.72 && !map.isProcedural;
  const scaleCount = (n) => Math.max(2, Math.round(n * densityMult));
  const maxPropCap = densityMult < 0.65 ? 2100 : densityMult > 0.95 ? 4650 : 3650;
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
        occupied.add((s.tz + dz) * MAP_SIZE + (s.tx + dx));
      }
    }
  }

  // Reserve clean clearance around expansion tactical anchors so urban props never overlap them.
  // For legacy/procedural maps, filter props after generation to keep existing deterministic prop placement intact.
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
    if (b === BIOME.ASPHALT || b === BIOME.CONCRETE || b === BIOME.WATER || b === BIOME.FORD || b === BIOME.RAMP) return false;
    if (!allowSeep && b === BIOME.SEEP) return false;
    if (!allowImpassable && walkGrid[idx] !== 1) return false;
    return true;
  };

  // Spatial hash for fast O(1) distance queries across ~2,200 props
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
  ]);
  const STREET_FURNITURE_TYPES = new Set(['cyberFence', 'streetLamp', 'parkedCar']);

  // Exact cardinal alignment matching models.js local axes:
  //   cyberFence runs along local X; streetLamp arm overhangs local +Z; parkedCar faces local +Z
  //   (PROP_INSTANCED_VS rotation: rx = x*cos + z*sin, rz = -x*sin + z*cos)
  const getCardinalRoadYaw = (kind, tx, tz) => {
    const eRoad = tx + 1 < MAP_SIZE && biomes[tz * MAP_SIZE + tx + 1] === BIOME.ASPHALT;
    const wRoad = tx - 1 >= 0 && biomes[tz * MAP_SIZE + tx - 1] === BIOME.ASPHALT;
    const sRoad = tz + 1 < MAP_SIZE && biomes[(tz + 1) * MAP_SIZE + tx] === BIOME.ASPHALT;
    const nRoad = tz - 1 >= 0 && biomes[(tz - 1) * MAP_SIZE + tx] === BIOME.ASPHALT;
    if (kind === 'parkedCar') {
      if (eRoad || wRoad) return eRoad ? 0 : Math.PI;
      if (nRoad || sRoad) return sRoad ? Math.PI * 0.5 : Math.PI * 1.5;
    } else {
      // streetLamp overhangs toward road (+Z -> road direction); cyberFence runs parallel to road (X -> road tangent)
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
    const wx = clamp(x + rng.range(-0.35, 0.35), 2.5, WORLD_SIZE - 2.5);
    const wz = clamp(z + rng.range(-0.35, 0.35), 2.5, WORLD_SIZE - 2.5);
    const wy = map.getHeightAtWorld(wx, wz);
    const districtBias = (Math.floor(tx / 24) * 3 + Math.floor(tz / 24)) % 10;
    const colorStyle = COLORED_URBAN_TYPES.has(type)
      ? (rng.next() < 0.42 ? districtBias : rng.int(0, 9))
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

  // Reserve a tight 3-tile ring around Salvage Relays for clean capture while letting buildings hug the plaza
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

  for (let tz = 2; tz < MAP_SIZE - 2; tz++) {
    for (let tx = 2; tx < MAP_SIZE - 2; tx++) {
      const idx = tz * MAP_SIZE + tx;
      if (usedCrystals.has(idx) || occupied.has(idx) || isInsideSpawnBuildZone(tx, tz, spawns)) continue;
      const b = biomes[idx];
      if (b === BIOME.ASPHALT || b === BIOME.CONCRETE || b === BIOME.WATER || b === BIOME.FORD || b === BIOME.RAMP) continue;
      if (b === BIOME.SEEP) {
        seepTiles.push([tx, tz]);
        continue;
      }

      const dSpawn = minDistToSpawns(tx, tz, spawns);
      const isOuterEdge = tx <= 8 || tx >= MAP_SIZE - 9 || tz <= 8 || tz >= MAP_SIZE - 9;
      const isCorner = (tx <= 18 && tz <= 18) || (tx >= MAP_SIZE - 19 && tz >= MAP_SIZE - 19);
      const nearCliff = hasAdjacentBiome(biomes, tx, tz, BIOME.CLIFF, 2);
      const nearSeep = hasAdjacentBiome(biomes, tx, tz, BIOME.SEEP, 2) || hasAdjacentBiome(biomes, tx, tz, BIOME.WATER, 2);
      const nearMarsh = hasAdjacentBiome(biomes, tx, tz, BIOME.MARSH, 2);
      const adjAsphalt = hasAdjacentBiome(biomes, tx, tz, BIOME.ASPHALT, 1);
      const nearAsphalt = adjAsphalt || hasAdjacentBiome(biomes, tx, tz, BIOME.ASPHALT, 2);
      const nearConcrete = hasAdjacentBiome(biomes, tx, tz, BIOME.CONCRETE, 4);

      if (b === BIOME.CLIFF) {
        cliffSlopeTiles.push([tx, tz]);
        if (isOuterEdge || isCorner) outerRidgeTiles.push([tx, tz]);
      } else {
        if ((isOuterEdge || isCorner) && dSpawn > 15) outerRidgeTiles.push([tx, tz]);
        if (nearCliff) cliffRimTiles.push([tx, tz]);
        if (nearSeep || (nearMarsh && b !== BIOME.MARSH)) riverbankTiles.push([tx, tz]);
        if (b === BIOME.MARSH) marshTiles.push([tx, tz]);
        if (adjAsphalt && walkGrid[idx] === 1) {
          curbTiles.push([tx, tz]);
        }
        if (nearAsphalt) {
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
  shuffle(curbTiles);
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

  // Clean 2-tile walkable cross-alleys bisecting every 22-tile cyberpunk city block into 9x9 sub-blocks
  const isTacticalAvenue = (tx, tz) => ((tx + 11) % 22 < 2) || ((tz + 11) % 22 < 2);

  // Signature cyberpunk skyline vistas framing starting hubs (strictly outside 14x14 build zones)
  let signatureSpots;
  if (isLegacy2P) {
    const sw = spawns[0];
    const ne = spawns[1];
    signatureSpots = [
      ['pyramidZiggurat', sw.tx + 9, sw.tz - 12],
      ['vertSignTower', sw.tx - 11, sw.tz - 10],
      ['hexArcology', sw.tx + 10, sw.tz + 5],
      ['neonShantyStack', sw.tx + 12, sw.tz - 14],
      ['cantileverPlaza', sw.tx - 10, sw.tz - 4],
      ['domeConservatory', sw.tx + 8, sw.tz + 9],
      ['dataMonolith', sw.tx - 12, sw.tz + 5],
      ['refinerySiloBlock', sw.tx - 8, sw.tz + 10],
      ['commsRelayTower', sw.tx + 13, sw.tz - 9],
      ['transitArcade', sw.tx + 8, sw.tz - 3],
      ['neoPagoda', sw.tx + 11, sw.tz - 5],
      ['holoMall', sw.tx + 14, sw.tz + 3],
      ['skybridgeTwin', sw.tx - 9, sw.tz + 8],
      ['ramenArcade', sw.tx + 7, sw.tz + 4],
      ['corpPyramid', sw.tx - 13, sw.tz - 6],
      ['neonBillboardStack', sw.tx + 6, sw.tz - 9],
      ['monorailGantry', sw.tx + 9, sw.tz + 2],
      ['serverVault', sw.tx - 10, sw.tz + 11],
      ['pyramidZiggurat', ne.tx - 9, ne.tz + 12],
      ['vertSignTower', ne.tx + 11, ne.tz + 10],
      ['hexArcology', ne.tx - 10, ne.tz - 5],
      ['neonShantyStack', ne.tx - 12, ne.tz + 14],
      ['cantileverPlaza', ne.tx + 9, ne.tz - 8],
      ['domeConservatory', ne.tx - 8, ne.tz - 9],
      ['dataMonolith', ne.tx + 12, ne.tz - 4],
      ['refinerySiloBlock', ne.tx + 8, ne.tz + 10],
      ['commsRelayTower', ne.tx - 13, ne.tz + 9],
      ['transitArcade', ne.tx - 8, ne.tz + 3],
      ['megaplexBlock', sw.tx + 15, sw.tz - 4],
      ['megaplexBlock', ne.tx - 15, ne.tz + 4],
      ['urbanCanopyBlock', sw.tx - 4, sw.tz - 12],
      ['urbanCanopyBlock', ne.tx + 4, ne.tz + 12],
      ['skylineCitadel', sw.tx + 4, sw.tz + 12],
      ['skylineCitadel', ne.tx - 4, ne.tz - 12],
      ['cyberSpire', sw.tx - 14, sw.tz - 8],
      ['cyberSpire', ne.tx + 14, ne.tz + 8],
      ['holoBillboard', sw.tx + 8, sw.tz - 6],
      ['holoBillboard', ne.tx - 8, ne.tz + 6],
      ['neonSign', sw.tx + 5, sw.tz - 10],
      ['neonSign', ne.tx - 5, ne.tz + 10],
      ['pipeBridge', sw.tx + 9, sw.tz - 1],
      ['pipeBridge', ne.tx - 9, ne.tz + 1],
      ['ruinedOverpass', sw.tx + 13, sw.tz - 8],
      ['ruinedOverpass', ne.tx - 13, ne.tz + 8],
      ['cyberCrateCluster', sw.tx + 8, sw.tz + 1],
      ['cyberCrateCluster', ne.tx - 8, ne.tz - 1],
      ['streetLamp', sw.tx + 7, sw.tz - 5],
      ['streetLamp', sw.tx + 4, sw.tz - 8],
      ['cyberFence', sw.tx + 7, sw.tz - 2],
      ['cyberFence', sw.tx + 1, sw.tz - 8],
      ['parkedCar', sw.tx + 7, sw.tz + 2],
      ['parkedCar', sw.tx + 6, sw.tz - 8],
      ['streetLamp', ne.tx - 7, ne.tz + 5],
      ['streetLamp', ne.tx - 4, ne.tz + 8],
      ['cyberFence', ne.tx - 7, ne.tz + 2],
      ['cyberFence', ne.tx - 1, ne.tz + 8],
      ['parkedCar', ne.tx - 7, ne.tz - 2],
      ['parkedCar', ne.tx - 6, ne.tz + 8],
    ];
  } else {
    signatureSpots = [];
    const perSpawnDefs = [
      ['pyramidZiggurat', 11, -7],
      ['vertSignTower', 10, 7],
      ['hexArcology', -8, 9],
      ['cantileverPlaza', 8, -9],
      ['megaplexBlock', 13, 3],
      ['cyberSpire', -10, -8],
      ['holoBillboard', 9, -4],
      ['neonSign', 9, 4],
      ['streetLamp', 8, -3],
      ['cyberFence', 8, 2],
      ['parkedCar', 9, -6],
      ['neoPagoda', 11, 5],
      ['ramenArcade', 8, 6],
      ['neonBillboardStack', 9, -8],
      ['monorailGantry', -9, -4],
      ['serverVault', -10, 6],
      ['holoMall', 13, -5],
      ['skybridgeTwin', -12, 10],
      ['corpPyramid', 12, 8],
    ];
    for (let si = 0; si < spawns.length; si++) {
      const s = spawns[si];
      const dx = 72 - s.tx;
      const dz = 72 - s.tz;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const px = -uz;
      const pz = ux;
      for (const [kind, fwd, side] of perSpawnDefs) {
        const tx = clamp(Math.round(s.tx + ux * fwd + px * side), 4, MAP_SIZE - 5);
        const tz = clamp(Math.round(s.tz + uz * fwd + pz * side), 4, MAP_SIZE - 5);
        signatureSpots.push([kind, tx, tz]);
      }
    }
  }
  for (const [kind, stx, stz] of signatureSpots) {
    const isFurniture = STREET_FURNITURE_TYPES.has(kind);
    const maxR = isFurniture ? 6 : 4;
    for (let r = 0; r <= maxR; r++) {
      let placed = false;
      for (let dz = -r; dz <= r && !placed; dz++) {
        for (let dx = -r; dx <= r && !placed; dx++) {
          const tx = stx + dx;
          const tz = stz + dz;
          if (canPlaceProp(tx, tz, !isFurniture, false, isFurniture)) {
            if (isFurniture) {
              addProp(kind, tx, tz, 0.94, 1.14, getCardinalRoadYaw(kind, tx, tz));
            } else {
              addProp(kind, tx, tz, 1.05, 1.48);
            }
            placed = true;
          }
        }
      }
      if (placed) break;
    }
  }

  // 0. Cardinal-aligned Cyberpunk Street Furniture lining boulevards & base rims
  const addStreetFurniturePool = (kind, pools, targetCount, minDist, minScale, maxScale) => {
    const cap = scaleCount(targetCount);
    let count = 0;
    for (const pool of pools) {
      for (let i = 0; i < pool.length && count < cap && props.length < maxPropCap; i++) {
        const [tx, tz] = pool[i];
        if (!canPlaceProp(tx, tz, false, false, true)) continue;
        if (!farEnough(kind, tx, tz, minDist)) continue;
        addProp(kind, tx, tz, minScale, maxScale, getCardinalRoadYaw(kind, tx, tz));
        count++;
      }
    }
  };

  addStreetFurniturePool('streetLamp', [curbTiles, roadsideTiles, baseRimTiles], 185, 4.2, 0.95, 1.15);
  addStreetFurniturePool('cyberFence', [curbTiles, roadsideTiles, baseRimTiles], 165, 4.0, 0.95, 1.18);
  addStreetFurniturePool('parkedCar', [curbTiles, roadsideTiles, baseRimTiles], 165, 4.2, 0.92, 1.12);

  // 1. Dense Interlocking Cyberpunk Megacity Skyline & Corporate Arcologies
  const addUrbanPool = (kind, pools, targetCount, minDist, minScale, maxScale, gateAvenues = true) => {
    const cap = scaleCount(targetCount);
    let count = 0;
    for (const pool of pools) {
      const bypassAvenue = !gateAvenues
        || pool === outerRidgeTiles
        || pool === cliffSlopeTiles
        || pool === cliffRimTiles
        || pool === roadsideTiles;
      for (let i = 0; i < pool.length && count < cap && props.length < maxPropCap; i++) {
        const [tx, tz] = pool[i];
        if (!bypassAvenue && isTacticalAvenue(tx, tz)) continue;
        if (!canPlaceProp(tx, tz, true, false)) continue;
        if (!farEnough(kind, tx, tz, minDist)) continue;
        addProp(kind, tx, tz, minScale, maxScale);
        count++;
      }
    }
  };

  // 1. Dense Interlocking Cyberpunk Megacity Skyline & 25 Architectural Styles
  addUrbanPool('pyramidZiggurat', [outerRidgeTiles, cliffSlopeTiles, cliffRimTiles, dirtScatterTiles], 42, 8.5, 1.0, 1.45);
  addUrbanPool('hexArcology', [outerRidgeTiles, cliffRimTiles, roadsideTiles, dirtScatterTiles], 54, 6.2, 1.0, 1.50);
  addUrbanPool('neonShantyStack', [roadsideTiles, riverbankTiles, baseRimTiles, dirtScatterTiles], 80, 4.4, 1.0, 1.48);
  addUrbanPool('dataMonolith', [outerRidgeTiles, cliffRimTiles, roadsideTiles, dirtScatterTiles], 60, 5.5, 1.0, 1.52);
  addUrbanPool('domeConservatory', [riverbankTiles, baseRimTiles, cliffRimTiles, dirtScatterTiles], 38, 7.5, 1.0, 1.40);
  addUrbanPool('vertSignTower', [roadsideTiles, cliffRimTiles, outerRidgeTiles, dirtScatterTiles], 72, 4.8, 1.0, 1.55);
  addUrbanPool('refinerySiloBlock', [cliffRimTiles, dirtScatterTiles, outerRidgeTiles, roadsideTiles], 46, 6.8, 1.0, 1.42);
  addUrbanPool('cantileverPlaza', [roadsideTiles, cliffRimTiles, baseRimTiles, dirtScatterTiles], 52, 6.4, 1.0, 1.42);
  addUrbanPool('commsRelayTower', [outerRidgeTiles, cliffSlopeTiles, cliffRimTiles, dirtScatterTiles], 44, 7.2, 1.0, 1.48);
  addUrbanPool('transitArcade', [roadsideTiles, baseRimTiles, dirtScatterTiles], 48, 6.6, 1.0, 1.40);
  addUrbanPool('neoPagoda', [roadsideTiles, riverbankTiles, cliffRimTiles, outerRidgeTiles, dirtScatterTiles], 52, 5.8, 1.0, 1.46);
  addUrbanPool('holoMall', [roadsideTiles, outerRidgeTiles, cliffRimTiles, dirtScatterTiles], 40, 7.8, 1.0, 1.45);
  addUrbanPool('skybridgeTwin', [outerRidgeTiles, cliffRimTiles, roadsideTiles, dirtScatterTiles], 38, 8.2, 1.0, 1.48);
  addUrbanPool('ramenArcade', [roadsideTiles, baseRimTiles, riverbankTiles, dirtScatterTiles], 68, 4.5, 0.98, 1.38);
  addUrbanPool('corpPyramid', [outerRidgeTiles, cliffSlopeTiles, cliffRimTiles, dirtScatterTiles], 36, 8.5, 1.02, 1.50);
  addUrbanPool('neonBillboardStack', [roadsideTiles, baseRimTiles, cliffRimTiles, dirtScatterTiles], 60, 4.8, 0.96, 1.38);
  addUrbanPool('monorailGantry', [roadsideTiles, cliffRimTiles, baseRimTiles, dirtScatterTiles], 46, 5.8, 0.98, 1.36);
  addUrbanPool('serverVault', [outerRidgeTiles, cliffRimTiles, roadsideTiles, dirtScatterTiles], 50, 5.6, 1.0, 1.46);
  addUrbanPool('megaplexBlock', [outerRidgeTiles, cliffRimTiles, roadsideTiles, cliffSlopeTiles, dirtScatterTiles], 45, 6.8, 1.05, 1.50);
  addUrbanPool('skylineCitadel', [outerRidgeTiles, cliffSlopeTiles, cliffRimTiles, roadsideTiles, dirtScatterTiles], 38, 7.6, 1.05, 1.58);
  addUrbanPool('urbanCanopyBlock', [riverbankTiles, cliffRimTiles, roadsideTiles, baseRimTiles, dirtScatterTiles], 46, 6.5, 1.05, 1.48);
  addUrbanPool('cyberSpire', [outerRidgeTiles, cliffSlopeTiles, cliffRimTiles, roadsideTiles, dirtScatterTiles], 60, 5.2, 1.05, 1.55);
  addUrbanPool('habBlock', [roadsideTiles, cliffRimTiles, outerRidgeTiles, baseRimTiles, dirtScatterTiles], 76, 4.4, 1.0, 1.48);
  addUrbanPool('arcologyBlock', [outerRidgeTiles, cliffRimTiles, roadsideTiles, cliffSlopeTiles, dirtScatterTiles], 54, 5.8, 1.0, 1.45);
  addUrbanPool('megaTower', [outerRidgeTiles, cliffSlopeTiles, cliffRimTiles, roadsideTiles, dirtScatterTiles], 56, 5.4, 1.05, 1.62);
  addUrbanPool('industrialComplex', [cliffRimTiles, roadsideTiles, outerRidgeTiles, dirtScatterTiles], 50, 5.8, 1.0, 1.48);

  // 2. Dense Urban Infrastructure & Street Hardware
  addUrbanPool('ruinedOverpass', [roadsideTiles, cliffRimTiles, dirtScatterTiles], 48, 6.8, 1.0, 1.38, false);
  addUrbanPool('holoBillboard', [roadsideTiles, baseRimTiles, cliffRimTiles, dirtScatterTiles], 62, 5.8, 0.95, 1.32, false);
  addUrbanPool('neonSign', [roadsideTiles, baseRimTiles, cliffRimTiles, dirtScatterTiles], 78, 4.6, 0.95, 1.38, false);
  addUrbanPool('pipeBridge', [roadsideTiles, cliffRimTiles, riverbankTiles, dirtScatterTiles], 56, 5.8, 0.95, 1.38, false);

  const crateCap = scaleCount(64);
  let crateCount = 0;
  for (const pool of [roadsideTiles, baseRimTiles, dirtScatterTiles]) {
    for (let i = 0; i < pool.length && crateCount < crateCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, false, false) || !farEnough('cyberCrateCluster', tx, tz, 5.5)) continue;
      addProp('cyberCrateCluster', tx, tz, 0.95, 1.32);
      crateCount++;
    }
  }

  // 3. River/chasm islets (acidIslet) and floating overhead cargo drones (skyDrone)
  const isletCap = scaleCount(38);
  let isletCount = 0;
  for (const pool of [seepTiles, marshTiles]) {
    for (let i = 0; i < pool.length && isletCount < isletCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, true, true, true) || !farEnough('acidIslet', tx, tz, 5.5)) continue;
      addProp('acidIslet', tx, tz, 0.9, 1.45);
      isletCount++;
    }
  }
  if (isletCount === 0 && !allowSparseDry) {
    for (let i = 0; i < dirtScatterTiles.length && isletCount < 4; i++) {
      const [tx, tz] = dirtScatterTiles[i];
      if (!canPlaceProp(tx, tz, false, false, true)) continue;
      addProp('acidIslet', tx, tz, 0.9, 1.25);
      isletCount++;
    }
  }

  const skyCap = scaleCount(34);
  let skyCount = 0;
  for (const pool of [seepTiles, riverbankTiles, cliffRimTiles, roadsideTiles, dirtScatterTiles]) {
    for (let i = 0; i < pool.length && skyCount < skyCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, true, true, true) || !farEnough('skyDrone', tx, tz, 9.5)) continue;
      addProp('skyDrone', tx, tz, 1.0, 1.38);
      skyCount++;
    }
  }

  // 4. Geological crags along cliff slopes & ridges (~78)
  const cragCap = scaleCount(78);
  let cragCount = 0;
  for (const pool of [cliffSlopeTiles, cliffRimTiles, ...(isLegacy2P ? [] : [outerRidgeTiles])]) {
    for (let i = 0; i < pool.length && cragCount < cragCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, true, false)) continue;
      addProp('rockCrag', tx, tz, 0.9, 1.45);
      cragCount++;
    }
  }

  // 5. Lush overgrown city canopy trees (~195), moss bushes (~115), and spore ferns (~95)
  const treeCap = scaleCount(195);
  let treeCount = 0;
  for (const pool of [baseRimTiles, riverbankTiles, cliffRimTiles, marshTiles, dirtScatterTiles]) {
    const cap = scaleCount(pool === riverbankTiles ? 58 : 42);
    let here = 0;
    for (let i = 0; i < pool.length && here < cap && treeCount < treeCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, true, false)) continue;
      addProp('treeCluster', tx, tz, 0.92, 1.55);
      treeCount++;
      here++;
    }
  }

  const fernCap = scaleCount(95);
  let fernCount = 0;
  for (const pool of [marshTiles, riverbankTiles, baseRimTiles, ...(isLegacy2P ? [] : [dirtScatterTiles])]) {
    for (let i = 0; i < pool.length && fernCount < fernCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, false, false, true)) continue;
      addProp('sporeFern', tx, tz, 0.85, 1.4);
      fernCount++;
    }
  }

  const bushCap = scaleCount(115);
  let bushCount = 0;
  for (const pool of [marshTiles, riverbankTiles, roadsideTiles, dirtScatterTiles]) {
    for (let i = 0; i < pool.length && bushCount < bushCap && props.length < maxPropCap; i++) {
      const [tx, tz] = pool[i];
      if (!canPlaceProp(tx, tz, false, false, true)) continue;
      addProp('bushMoss', tx, tz, 0.82, 1.38);
      bushCount++;
    }
  }

  // 6. Systematic Architectural City-Block Infill — fills every non-spawn/non-road/non-crystal block densely
  //    while preserving 2-tile cross-alleys & flanking gaps so zero giant empty gray city squares remain.
  const districtPools = [
    // 0: Corporate Megatower Core
    ['megaTower', 'cyberSpire', 'skylineCitadel', 'dataMonolith', 'skybridgeTwin', 'corpPyramid', 'serverVault', 'holoMall'],
    // 1: Arcology & Canopy Terraces
    ['arcologyBlock', 'hexArcology', 'urbanCanopyBlock', 'domeConservatory', 'pyramidZiggurat', 'neoPagoda', 'cantileverPlaza', 'habBlock'],
    // 2: High-Density Neon Residential & Transit
    ['neonShantyStack', 'habBlock', 'ramenArcade', 'transitArcade', 'vertSignTower', 'neonBillboardStack', 'monorailGantry', 'holoMall'],
    // 3: Heavy Industrial & Server Vault Annex
    ['industrialComplex', 'refinerySiloBlock', 'commsRelayTower', 'serverVault', 'monorailGantry', 'megaplexBlock', 'pipeBridge', 'ruinedOverpass'],
  ];
  const perimeterPools = [
    'habBlock', 'neonShantyStack', 'ramenArcade', 'transitArcade', 'vertSignTower',
    'neonBillboardStack', 'neoPagoda', 'monorailGantry', 'cantileverPlaza', 'holoBillboard', 'neonSign',
  ];
  const urbanFillerPool = [
    'neonShantyStack', 'vertSignTower', 'habBlock', 'ramenArcade', 'neoPagoda', 'neonBillboardStack',
    'monorailGantry', 'serverVault', 'hexArcology', 'dataMonolith', 'cantileverPlaza', 'transitArcade',
    'domeConservatory', 'refinerySiloBlock', 'commsRelayTower', 'pyramidZiggurat', 'corpPyramid',
    'skybridgeTwin', 'holoMall', 'megaplexBlock', 'urbanCanopyBlock', 'cyberSpire', 'skylineCitadel',
    'arcologyBlock', 'megaTower', 'industrialComplex',
  ];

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

  const pickBlockProp = (tx, tz) => {
    const bx = Math.floor(tx / 22);
    const bz = Math.floor(tz / 22);
    const dHash = hash2D(bx, bz, map.seed + 503);
    const dPool = districtPools[Math.floor(dHash * districtPools.length) % districtPools.length];
    const adjAsphalt = hasAdjacentBiome(biomes, tx, tz, BIOME.ASPHALT, 1);
    const nearAsphalt = adjAsphalt || hasAdjacentBiome(biomes, tx, tz, BIOME.ASPHALT, 2);
    const roll = rng.next();

    if (adjAsphalt && roll < 0.34) {
      const fKinds = ['parkedCar', 'streetLamp', 'cyberFence', 'holoBillboard', 'neonSign'];
      const fk = fKinds[rng.int(0, fKinds.length - 1)];
      if (STREET_FURNITURE_TYPES.has(fk)) {
        return { kind: fk, minS: 0.92, maxS: 1.14, yaw: getCardinalRoadYaw(fk, tx, tz) };
      }
      return { kind: fk, minS: 0.95, maxS: 1.28, yaw: null };
    }
    if (nearAsphalt && roll < 0.78) {
      const pk = perimeterPools[rng.int(0, perimeterPools.length - 1)];
      return { kind: pk, minS: 0.96, maxS: 1.42, yaw: null };
    }
    if (roll < 0.84) {
      const bk = dPool[rng.int(0, dPool.length - 1)];
      return { kind: bk, minS: 0.98, maxS: 1.52, yaw: null };
    }
    if (roll < 0.92) {
      const acc = ['cyberCrateCluster', 'holoBillboard', 'neonSign', 'ruinedOverpass', 'pipeBridge'];
      return { kind: acc[rng.int(0, acc.length - 1)], minS: 0.92, maxS: 1.28, yaw: null };
    }
    return { kind: roll < 0.97 ? 'treeCluster' : 'bushMoss', minS: 0.88, maxS: 1.38, yaw: null };
  };

  // Pass 6a: Lot-grid architectural infill across all city blocks (20% de-cluttered spacing & clear district zoning)
  const lotStride = densityMult < 0.65 ? 5 : 3;
  const lotMinDist = densityMult < 0.65 ? 5.8 : densityMult > 0.95 ? 2.85 : 3.55;
  const lotFillProb = densityMult < 0.65 ? 0.52 : densityMult > 0.95 ? 0.96 : 0.80;
  const lotCoords = [];
  for (let gz = 3; gz < MAP_SIZE - 4; gz += lotStride) {
    for (let gx = 3; gx < MAP_SIZE - 4; gx += lotStride) {
      lotCoords.push([gx, gz]);
    }
  }
  shuffle(lotCoords);

  for (let i = 0; i < lotCoords.length && props.length < maxPropCap; i++) {
    const [gx, gz] = lotCoords[i];
    if (rng.next() > lotFillProb) continue;
    const span = lotStride - 1;
    if (hasPropInBox(gx, gz, gx + span, gz + span)) continue;

    // Gather valid city-block interior tiles in this lot
    const cands = [];
    for (let dz = 0; dz <= span; dz++) {
      for (let dx = 0; dx <= span; dx++) {
        const tx = gx + dx;
        const tz = gz + dz;
        if (!canPlaceProp(tx, tz, false, false)) continue;
        if (biomes[tz * MAP_SIZE + tx] !== BIOME.DIRT) continue;
        if (isTacticalAvenue(tx, tz)) continue;
        cands.push([tx, tz]);
      }
    }
    if (cands.length === 0) continue;

    // Pick a jittered lot tile with clean building spacing
    const startIdx = rng.int(0, cands.length - 1);
    for (let k = 0; k < cands.length; k++) {
      const [tx, tz] = cands[(startIdx + k) % cands.length];
      if (!farEnough(null, tx, tz, lotMinDist)) continue;
      const spec = pickBlockProp(tx, tz);
      addProp(spec.kind, tx, tz, spec.minS, spec.maxS, spec.yaw);
      break;
    }
  }

  // Pass 6b: Strict void-elimination sweep on standard/dense maps — guarantees ZERO empty 6x6 city blocks
  if (densityMult >= 0.72) {
    for (let wz = 3; wz <= MAP_SIZE - 9 && props.length < maxPropCap; wz += 2) {
      for (let wx = 3; wx <= MAP_SIZE - 9 && props.length < maxPropCap; wx += 2) {
        if (hasPropInBox(wx, wz, wx + 5, wz + 5)) continue;

        let validCount = 0;
        let bestTile = null;
        let bestDistSq = Infinity;
        const cx = wx + 2.5;
        const cz = wz + 2.5;
        for (let dz = 0; dz < 6; dz++) {
          for (let dx = 0; dx < 6; dx++) {
            const tx = wx + dx;
            const tz = wz + dz;
            const idx = tz * MAP_SIZE + tx;
            if (!canPlaceProp(tx, tz, false, false)) continue;
            if (biomes[idx] !== BIOME.DIRT) continue;
            validCount++;
            if (isTacticalAvenue(tx, tz)) continue;
            const d2 = (tx - cx) * (tx - cx) + (tz - cz) * (tz - cz);
            if (d2 < bestDistSq) {
              bestDistSq = d2;
              bestTile = [tx, tz];
            }
          }
        }
        // Only fill genuine vacant interior city blocks (not tiny slivers next to spawns/crystals/rivers)
        if (validCount >= 14 && bestTile) {
          const [tx, tz] = bestTile;
          const spec = pickBlockProp(tx, tz);
          addProp(spec.kind, tx, tz, spec.minS, spec.maxS, spec.yaw);
        }
      }
    }
  }

  // Pass 6c: Top-up floor for megacity skyline richness with ~20% de-cluttered avenues
  const fillerTarget = Math.min(maxPropCap, Math.round(3950 * densityMult));
  const filler = [...dirtScatterTiles, ...roadsideTiles, ...cliffRimTiles, ...outerRidgeTiles];
  shuffle(filler);
  for (let i = 0; i < filler.length && props.length < fillerTarget; i++) {
    const [tx, tz] = filler[i];
    if (!canPlaceProp(tx, tz, false, false)) continue;
    if (isTacticalAvenue(tx, tz)) continue;
    if (!farEnough(null, tx, tz, lotMinDist)) continue;
    const spec = pickBlockProp(tx, tz);
    addProp(spec.kind, tx, tz, spec.minS, spec.maxS, spec.yaw);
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
  const axis = Math.abs(dx) >= Math.abs(dz) * 1.4
    ? 'x'
    : Math.abs(dz) >= Math.abs(dx) * 1.4
      ? 'z'
      : 'diag';
  const cx = clamp(Math.round((ax + bx) * 0.5), 4, MAP_SIZE - 5);
  const cz = clamp(Math.round((az + bz) * 0.5), 4, MAP_SIZE - 5);

  const endOrder = preferEnd % 2 === 0 ? [[ax, az, -ux, -uz], [bx, bz, ux, uz]] : [[bx, bz, ux, uz], [ax, az, -ux, -uz]];
  let kioskTx = null;
  let kioskTz = null;
  for (const [ex, ez, ox, oz] of endOrder) {
    for (let step = 1; step <= 6 && kioskTx === null; step++) {
      for (const side of [0, 1, -1, 2, -2]) {
        const kx = clamp(Math.round(ex + ox * step - oz * side), 4, MAP_SIZE - 5);
        const kz = clamp(Math.round(ez + oz * step + ox * side), 4, MAP_SIZE - 5);
        const kIdx = kz * MAP_SIZE + kx;
        if (walkGrid[kIdx] !== 1 || biomes[kIdx] === BIOME.SEEP || biomes[kIdx] === BIOME.WATER || biomes[kIdx] === BIOME.CLIFF) continue;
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
  const specs = [];
  if (Array.isArray(extraHints.explicitBridges) && extraHints.explicitBridges.length > 0) {
    specs.push(...extraHints.explicitBridges);
  } else if (map.id === 'rustbasin') {
    specs.push(
      [37, 45, 51, 33, 1.5],
      [63, 81, 81, 63, 1.5],
      [92, 110, 106, 98, 1.5]
    );
  } else if (map.id === 'bridgehead') {
    specs.push(
      [25, 45, 45, 25, 1.5],
      [98, 118, 118, 98, 1.5],
      [45, 99, 62, 82, 1.5],
      [82, 62, 99, 45, 1.5]
    );
  } else if (map.id === 'slag_delta') {
    for (const deg of [90, 210, 330]) {
      const rad = (deg * Math.PI) / 180;
      const ux = Math.cos(rad);
      const uz = Math.sin(rad);
      const px = -uz;
      const pz = ux;
      for (const r of [22, 46]) {
        const cx = 72 + ux * r;
        const cz = 72 + uz * r;
        specs.push([
          Math.round(cx - px * 6),
          Math.round(cz - pz * 6),
          Math.round(cx + px * 6),
          Math.round(cz + pz * 6),
          1.6,
        ]);
      }
    }
  } else if (map.id === 'fourway_overpass') {
    specs.push(
      [63, 44.5, 81, 44.5, 1.5],
      [63, 100.5, 81, 100.5, 1.5],
      [44.5, 63, 44.5, 81, 1.5],
      [100.5, 63, 100.5, 81, 1.5]
    );
  } else if (map.id === 'grand_causeway') {
    for (const bz of [25, 49, 95, 118]) {
      specs.push([56, bz - 0.5, 87, bz - 0.5, 1.5]);
    }
  } else if (map.id === 'spire_citadel_hex') {
    for (let i = 0; i < map.spawns.length; i++) {
      const s = map.spawns[i];
      const dx = 72 - s.tx;
      const dz = 72 - s.tz;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      specs.push([
        Math.round(72 - ux * 29),
        Math.round(72 - uz * 29),
        Math.round(72 - ux * 16),
        Math.round(72 - uz * 16),
        1.6,
      ]);
    }
  } else if (map.id === 'procedural' && map.proceduralConfig?.waterLevel && map.proceduralConfig.waterLevel !== 'dry') {
    const midAngles = extraHints.midAngles || [];
    const ringR = 32;
    for (let i = 0; i < midAngles.length; i++) {
      const ang = midAngles[i];
      const ux = Math.cos(ang);
      const uz = Math.sin(ang);
      const px = -uz;
      const pz = ux;
      const cx = 72 + ux * ringR;
      const cz = 72 + uz * ringR;
      specs.push([
        Math.round(cx - px * 6),
        Math.round(cz - pz * 6),
        Math.round(cx + px * 6),
        Math.round(cz + pz * 6),
        1.6,
      ]);
    }
  }

  const bridges = [];
  for (let i = 0; i < specs.length; i++) {
    const [ax, az, bx, bz, hw] = specs[i];
    const br = buildBridgeDescriptor(map, `bridge_${bridges.length}`, ax, az, bx, bz, hw ?? 1.6, i, usedCrystalSet);
    if (br) bridges.push(br);
  }
  return bridges;
}

function attachExpansionFeatures(map, rng, usedCrystalSet, extraHints = {}) {
  const { biomes, heights, walkGrid, spawns, salvageNodes, seepNodes } = map;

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
    return (maxH - minH) <= maxDiff;
  };

  const canUseTile = (tx, tz, opts = {}) => {
    if (tx < 5 || tx > MAP_SIZE - 6 || tz < 5 || tz > MAP_SIZE - 6) return false;
    const idx = tz * MAP_SIZE + tx;
    if (walkGrid[idx] !== 1) return false;
    if (isInsideSpawnBuildZone(tx, tz, spawns)) return false;
    const minSpawnDist = opts.minSpawnDist ?? 11.0;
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
    const maxR = opts.maxSearch ?? 24;
    const passes = [
      opts,
      { ...opts, avoidAsphalt: false, avoidMarsh: false, requireFlat: false, minHeight: undefined },
      { minSpawnDist: 9.5, minPeerDist: 3.0, allowOnBridge: opts.allowOnBridge },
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
  const cx = 72;
  const cz = 72;

  // 1. Sacred Resonator Sites (3 central elevated/plaza pads)
  const sacredTargets = Array.isArray(extraHints.explicitSacred)
    ? extraHints.explicitSacred
    : [
      [cx, cz - 10],
      [cx - 10, cz + 8],
      [cx + 10, cz + 8],
    ];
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
    }
  }

  // 2. 4 Distinct Neutral Tech Landmarks
  const landmarkKinds = ['overwatch_spire', 'nano_gantry', 'skydrop_pad', 'geo_reactor'];
  const defaultLandmarkTargets = map.id === 'blackout_megaplex'
    ? [[72, 54], [42, 72], [101, 72], [72, 90]]
    : [[46, 46], [97, 97], [97, 46], [46, 97]];
  const landmarkTargets = extraHints.explicitLandmarks || defaultLandmarkTargets;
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
    }
  }

  // 3. Singularity Relic Spawns (3-5 balanced mid-map coords; 5 on orbital_graveyard)
  const relicTargets = Array.isArray(extraHints.explicitRelics)
    ? extraHints.explicitRelics
    : pCount <= 3
      ? [[cx, cz], [cx - 20, cz - 20], [cx + 20, cz + 20]]
      : [[cx, cz], [cx - 22, cz], [cx + 22, cz], [cx, cz - 22], [cx, cz + 22]].slice(0, pCount >= 6 ? 5 : 4);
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
    }
  }

  // 4. Guarded Corporate Vaults (4-6 coords; island vaults on shattered_causeway)
  const vaultTargets = Array.isArray(extraHints.explicitVaults)
    ? extraHints.explicitVaults
    : pCount >= 6
      ? [[34, 34], [109, 109], [34, 109], [109, 34], [72, 24], [72, 119]]
      : pCount === 4
        ? [[34, 72], [109, 72], [72, 34], [72, 109], [48, 96]]
        : [[34, 72], [109, 72], [72, 34], [72, 109]];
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
    }
  }

  // 5. Maglev Freight Route & Waystations (closed loop + 2-4 waystations)
  const rawRoute = Array.isArray(extraHints.explicitMaglev)
    ? extraHints.explicitMaglev
    : [
      [72, 30], [98, 36], [112, 54], [112, 90],
      [98, 108], [72, 114], [46, 108], [32, 90],
      [32, 54], [46, 36],
    ];
  const maglevRoute = rawRoute.map(([rtx, rtz]) => {
    const tx = clamp(Math.round(rtx), 6, MAP_SIZE - 7);
    const tz = clamp(Math.round(rtz), 6, MAP_SIZE - 7);
    const w = map.tileToWorld(tx, tz);
    return { tx, tz, x: w.x, z: w.z };
  });

  const waystationSpecs = Array.isArray(extraHints.explicitWaystations)
    ? extraHints.explicitWaystations
    : pCount <= 2
      ? [[72, 30, 0], [72, 114, 5]]
      : pCount === 3
        ? [[72, 30, 0], [112, 90, 3], [32, 90, 7]]
        : [[72, 30, 0], [112, 72, 2], [72, 114, 5], [32, 72, 8]];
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
    : pCount >= 4 || map.id === 'maglev_ringline'
      ? [[40, 56], [103, 87], [56, 103], [87, 40], [56, 40], [87, 103]]
      : [[40, 56], [103, 87], [56, 103], [87, 40]];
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
  const chokeTargets = [
    [44, 72, 'z'],
    [99, 72, 'z'],
    [72, 44, 'x'],
    [72, 99, 'x'],
  ].slice(0, pCount >= 4 ? 4 : 3);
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

  // 8. Outskirts & Median Supply Caches (8-14 coords)
  const featRng = new SeededRNG((map.seed ^ 0x9e3779b9) >>> 0);
  const cacheTargets = [
    [22, 54], [22, 89], [121, 54], [121, 89],
    [54, 22], [89, 22], [54, 121], [89, 121],
    [36, 72], [107, 72], [72, 36], [72, 107],
  ];
  const cacheSpawns = [];
  const cacheTargetCount = pCount >= 4 ? 12 : 10;
  for (let i = 0; i < cacheTargets.length && cacheSpawns.length < cacheTargetCount; i++) {
    const [stx, stz] = cacheTargets[i];
    const jx = stx + featRng.int(-3, 3);
    const jz = stz + featRng.int(-3, 3);
    const pt = placeAnchor(jx, jz, {
      minPeerDist: 5.5,
      reserveRadius: 2.5,
      avoidMarsh: true,
    });
    if (pt) {
      cacheSpawns.push({ id: `cache_${cacheSpawns.length}`, ...pt });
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
  const parkTargets = Array.isArray(extraHints.explicitStealthParks)
    ? extraHints.explicitStealthParks
    : pCount >= 4
      ? [[46, 72], [97, 72], [72, 46], [72, 97]]
      : [[48, 48], [95, 95], [72, 72]];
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
    }
  }

  const ventTargets = Array.isArray(extraHints.explicitGeoVents)
    ? extraHints.explicitGeoVents
    : pCount >= 4
      ? [[36, 56], [107, 87], [56, 107], [87, 36]]
      : [[38, 66], [105, 77], [66, 38], [77, 105]];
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
    }
  }

  const cryoTargets = Array.isArray(extraHints.explicitCryoLeaks)
    ? extraHints.explicitCryoLeaks
    : pCount >= 4
      ? [[60, 42], [83, 101], [42, 83], [101, 60]]
      : [[54, 88], [89, 55], [72, 36]];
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
    }
  }

  const transformerTargets = Array.isArray(extraHints.explicitTransformers)
    ? extraHints.explicitTransformers
    : pCount >= 4
      ? [[44, 44], [99, 99], [44, 99], [99, 44], [72, 54], [72, 89]]
      : [[44, 72], [99, 72], [66, 44], [77, 99]];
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

export function generateMap(mapId = 'rustbasin', customSeed, procOpts = null) {
  const extraOpts = (customSeed && typeof customSeed === 'object')
    ? customSeed
    : (procOpts && typeof procOpts === 'object' ? procOpts : null);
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
    : (expansionMeta?.players || null);
  const rawSeed = (customSeed && typeof customSeed === 'object') ? customSeed.seed : customSeed;
  const seed = rawSeed !== undefined ? normalizeSeed(rawSeed, MAP_SEEDS[id]) : MAP_SEEDS[id];
  const rng = new SeededRNG(seed);
  const isLegacy2P = LEGACY_2P_MAPS.has(id);

  const N = MAP_SIZE * MAP_SIZE;
  const heights = new Float32Array(N);
  const biomes = new Uint8Array(N);
  const moisture = new Float32Array(N);
  const walkGrid = new Uint8Array(N);
  const buildGrid = new Uint8Array(N);

  walkGrid.fill(1);
  buildGrid.fill(1);

  let spawns = [
    { tx: 16, tz: 127 }, // Team 0 SW
    { tx: 127, tz: 16 }, // Team 1 NE
  ];

  const seepNodes = [];
  const salvageNodes = [];
  const initialCrystals = [];
  const props = [];
  let baseHeight = 2.0;
  let theme = 'megacity';
  let roadGridLines = [22, 44, 66, 88, 110, 128];
  let preserveRoadElevation = false;
  const expansionHints = {};

  if (id === 'rustbasin') {
    theme = 'wasteland';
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

    // Three crisp 2-tile highway bridges over the central acid river + tight center intersection
    paintAsphaltPolyline([[37, 45], [51, 33]], 1.35, biomes, heights, walkGrid, buildGrid, 0.08);
    paintAsphaltPolyline([[92, 110], [106, 98]], 1.35, biomes, heights, walkGrid, buildGrid, 0.08);
    paintAsphaltPolyline([[63, 81], [81, 63]], 1.35, biomes, heights, walkGrid, buildGrid, 0.08);
    paintDisk(biomes, 72, 72, 2.3, BIOME.ASPHALT);
    paintDisk(heights, 72, 72, 2.3, 0.08);
    paintDisk(walkGrid, 72, 72, 2.3, 1);
    paintDisk(buildGrid, 72, 72, 2.3, 0);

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
        paintAsphaltPolyline(ramp, 1.35, biomes, heights, walkGrid, buildGrid, (tProj) => lerp(2.0, 0.0, tProj));
      }
      for (const road of p.roads) {
        paintAsphaltPolyline(road, 1.05, biomes, heights, walkGrid, buildGrid, 0.08);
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
      paintAsphaltPolyline(road, 1.35, biomes, heights, walkGrid, buildGrid, 0.25);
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
      { tx: 72, tz: 62 },
      { tx: 72, tz: 82 },
      { tx: 32, tz: 52 },
      { tx: 111, tz: 91 },
      { tx: 52, tz: 114 },
      { tx: 91, tz: 29 }
    );
  } else if (id === 'caldera') {
    theme = 'voltaic_caldera';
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

    // 4 crisp 2-tile radial containment highways leading into the caldera bowl + perimeter lanes
    paintAsphaltPolyline([[18, 118], [28, 98], [46, 84]], 1.10, biomes, heights, walkGrid, buildGrid, 0.32);
    paintAsphaltPolyline([[25, 126], [48, 120], [64, 96]], 1.10, biomes, heights, walkGrid, buildGrid, 0.32);
    paintAsphaltPolyline([[125, 25], [115, 45], [97, 59]], 1.10, biomes, heights, walkGrid, buildGrid, 0.32);
    paintAsphaltPolyline([[118, 17], [95, 23], [79, 47]], 1.10, biomes, heights, walkGrid, buildGrid, 0.32);
    paintAsphaltPolyline([[22, 72], [44, 44], [72, 22]], 1.05, biomes, heights, walkGrid, buildGrid, 0.35);
    paintAsphaltPolyline([[72, 121], [99, 99], [121, 72]], 1.05, biomes, heights, walkGrid, buildGrid, 0.35);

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

    baseHeight = 0.45;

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
  } else if (id === 'triad_foundry') {
    // 3P Megacity: Three heavy smelter districts converging on a central foundry core
    theme = 'megacity';
    baseHeight = 0.22;
    spawns = computeRegularSpawns(3, 54, 150);

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.30;
        biomes[idx] = BIOME.DIRT;
        moisture[idx] = 0.14;
      }
    }

    // Three industrial acid coolant trenches along the mid-sector angles (90°, 210°, 330°)
    for (const deg of [90, 210, 330]) {
      const rad = (deg * Math.PI) / 180;
      const p0 = [Math.round(72 + Math.cos(rad) * 18), Math.round(72 + Math.sin(rad) * 18)];
      const p1 = [Math.round(72 + Math.cos(rad) * 42), Math.round(72 + Math.sin(rad) * 42)];
      const p2 = [Math.round(72 + Math.cos(rad) * 60), Math.round(72 + Math.sin(rad) * 60)];
      paintSeepStream([p0, p1, p2], 2.0, 4.8, biomes, heights, moisture, walkGrid, buildGrid, seed + deg);
    }

    // Outer foundry perimeter rock walls on far corners away from spawns
    for (const [cx, cz, cr] of [[12, 12, 6.5], [131, 12, 6.5], [72, 134, 6.2], [14, 131, 5.5], [130, 131, 5.5]]) {
      paintCliffMesa(cx, cz, cr, 2.3, biomes, heights, walkGrid, buildGrid, seed + cx, spawns);
    }

    // Tight central foundry intersection + 3 crisp 2-tile smelter highways + perimeter & inner rings
    paintSpawnSpokesAndRing(spawns, 1.15, biomes, heights, walkGrid, buildGrid, 0.16, 2.6);
    paintRingRoad(72, 72, 28, 1.05, 18, biomes, heights, walkGrid, buildGrid, 0.16);

    for (const deg of [90, 210, 330]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(72 + Math.cos(rad) * 16), tz: Math.round(72 + Math.sin(rad) * 16), variant: 2 });
      salvageNodes.push({ tx: Math.round(72 + Math.cos(rad) * 28), tz: Math.round(72 + Math.sin(rad) * 28) });
      salvageNodes.push({ tx: Math.round(72 + Math.cos(rad) * 52), tz: Math.round(72 + Math.sin(rad) * 52) });
    }
    for (const deg of [120, 180, 240, 300, 0, 60]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(72 + Math.cos(rad) * 44), tz: Math.round(72 + Math.sin(rad) * 44), variant: 1 });
    }
  } else if (id === 'hex_crossing') {
    // 3P Voltaic Caldera: Tri-axis transit boulevards radiating from a hexagonal Vitrix nexus
    theme = 'voltaic_caldera';
    baseHeight = 0.48;
    spawns = computeRegularSpawns(3, 54, 135);

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const dCenter = Math.hypot(tx - 72, tz - 72);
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
      paintCliffMesa(72 + Math.cos(rad) * 46, 72 + Math.sin(rad) * 46, 6.2, 2.5, biomes, heights, walkGrid, buildGrid, seed + deg, spawns);
      paintCliffMesa(72 + Math.cos(rad) * 62, 72 + Math.sin(rad) * 62, 5.4, 2.7, biomes, heights, walkGrid, buildGrid, seed + deg + 7, spawns);
    }

    // Crisp 2-tile tri-axis highways crossing the central nexus + hexagonal inner bypass ring
    paintRingRoad(72, 72, 24, 1.05, 6, biomes, heights, walkGrid, buildGrid, 0.24);
    paintSpawnSpokesAndRing(spawns, 1.15, biomes, heights, walkGrid, buildGrid, 0.24, 0);

    for (const deg of [75, 195, 315]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(72 + Math.cos(rad) * 14), tz: Math.round(72 + Math.sin(rad) * 14), variant: 2 });
      salvageNodes.push({ tx: Math.round(72 + Math.cos(rad) * 24), tz: Math.round(72 + Math.sin(rad) * 24) });
      salvageNodes.push({ tx: Math.round(72 + Math.cos(rad) * 38), tz: Math.round(72 + Math.sin(rad) * 38) });
    }
    for (const deg of [105, 165, 225, 285, 345, 45]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(72 + Math.cos(rad) * 45), tz: Math.round(72 + Math.sin(rad) * 45), variant: 1 });
    }
  } else if (id === 'slag_delta') {
    // 3P Acid Marsh: Three-branching acid estuary dividing industrial districts
    theme = 'acid_marsh';
    baseHeight = 0.24;
    spawns = computeRegularSpawns(3, 54, 150);

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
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
        const wobble = (r === 0 || r >= 65) ? 0 : Math.sin(r * 0.14 + deg) * 4.5;
        pts.push([
          clamp(Math.round(72 + Math.cos(rad) * r - Math.sin(rad) * wobble), 3, MAP_SIZE - 4),
          clamp(Math.round(72 + Math.sin(rad) * r + Math.cos(rad) * wobble), 3, MAP_SIZE - 4),
        ]);
      }
      paintSeepStream(pts, 4.2, 10.0, biomes, heights, moisture, walkGrid, buildGrid, seed + deg);
    }

    // Central fertile Vitrix island inside the estuary confluence
    paintDisk(biomes, 72, 72, 12.0, BIOME.DIRT);
    paintDisk(heights, 72, 72, 12.0, 0.22);
    paintDisk(walkGrid, 72, 72, 12.0, 1);
    paintDisk(buildGrid, 72, 72, 12.0, 0);

    for (const [cx, cz, cr] of [[12, 12, 6.0], [131, 12, 6.0], [14, 131, 5.5], [130, 131, 5.5]]) {
      paintCliffMesa(cx, cz, cr, 2.2, biomes, heights, walkGrid, buildGrid, seed + cx, spawns);
    }

    // Elevated 2-tile causeway bridges spanning all 3 estuary branches + compact central hub
    paintRingRoad(72, 72, 22, 1.30, 18, biomes, heights, walkGrid, buildGrid, 0.26);
    paintRingRoad(72, 72, 46, 1.30, 24, biomes, heights, walkGrid, buildGrid, 0.26);
    paintSpawnSpokesAndRing(spawns, 1.30, biomes, heights, walkGrid, buildGrid, 0.26, 2.4);

    for (const deg of [30, 150, 270]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(72 + Math.cos(rad) * 10), tz: Math.round(72 + Math.sin(rad) * 10), variant: 2 });
    }
    for (const deg of [60, 120, 180, 240, 300, 0]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(72 + Math.cos(rad) * 34), tz: Math.round(72 + Math.sin(rad) * 34), variant: 1 });
      salvageNodes.push({ tx: Math.round(72 + Math.cos(rad) * 46), tz: Math.round(72 + Math.sin(rad) * 46) });
    }
  } else if (id === 'quadrant_megaplex') {
    // 4P Megacity: Four fortified megacity quadrants linked by orthogonal neon boulevards
    theme = 'megacity';
    baseHeight = 0.20;
    spawns = [
      { tx: 18, tz: 125 }, // SW
      { tx: 125, tz: 18 }, // NE
      { tx: 18, tz: 18 },  // NW
      { tx: 125, tz: 125 }, // SE
    ];

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.26;
        biomes[idx] = BIOME.DIRT;
        moisture[idx] = 0.12;
      }
    }

    // 4 quadrant drainage basins tucked off the main boulevards
    paintSeepStream([[42, 42], [48, 48]], 2.1, 5.0, biomes, heights, moisture, walkGrid, buildGrid, seed + 1);
    paintSeepStream([[101, 42], [95, 48]], 2.1, 5.0, biomes, heights, moisture, walkGrid, buildGrid, seed + 2);
    paintSeepStream([[42, 101], [48, 95]], 2.1, 5.0, biomes, heights, moisture, walkGrid, buildGrid, seed + 3);
    paintSeepStream([[101, 101], [95, 95]], 2.1, 5.0, biomes, heights, moisture, walkGrid, buildGrid, seed + 4);

    // 4 symmetrical urban bastion rock outcrops on outer cardinal rims
    for (const [cx, cz, cr] of [[72, 6, 4.5], [72, 137, 4.5], [6, 72, 4.5], [137, 72, 4.5]]) {
      paintCliffMesa(cx, cz, cr, 2.2, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns);
    }

    // Crisp 2-tile orthogonal grand cross boulevards + compact central junction + diagonal spokes + outer ring
    paintAsphaltPolyline([[8, 71.5], [135, 71.5]], 0.95, biomes, heights, walkGrid, buildGrid, 0.14);
    paintAsphaltPolyline([[71.5, 8], [71.5, 135]], 0.95, biomes, heights, walkGrid, buildGrid, 0.14);
    paintSpawnSpokesAndRing(spawns, 1.05, biomes, heights, walkGrid, buildGrid, 0.14, 2.5);

    seepNodes.push(
      { tx: 57, tz: 57, variant: 2 },
      { tx: 86, tz: 86, variant: 2 },
      { tx: 57, tz: 86, variant: 2 },
      { tx: 86, tz: 57, variant: 2 },
      { tx: 72, tz: 24, variant: 1 },
      { tx: 72, tz: 119, variant: 1 },
      { tx: 24, tz: 72, variant: 1 },
      { tx: 119, tz: 72, variant: 1 }
    );
    salvageNodes.push(
      { tx: 46, tz: 72 },
      { tx: 97, tz: 72 },
      { tx: 72, tz: 46 },
      { tx: 72, tz: 97 },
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
      { tx: 18, tz: 18 },  // NW
      { tx: 125, tz: 125 }, // SE
    ];

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        const warpX = (fbm2D(tx * 0.05, tz * 0.05, seed + 17) - 0.5) * 4.5;
        const warpZ = (fbm2D(tx * 0.05, tz * 0.05, seed + 37) - 0.5) * 4.5;
        const dCross = Math.min(Math.abs(tx - 72 + warpX), Math.abs(tz - 72 + warpZ));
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
    paintDisk(biomes, 72, 72, 13.0, BIOME.DIRT);
    paintDisk(heights, 72, 72, 13.0, 0.25);
    paintDisk(walkGrid, 72, 72, 13.0, 1);
    paintDisk(buildGrid, 72, 72, 13.0, 0);

    // Outer corner cliffs
    for (const [cx, cz, cr] of [[6, 54, 4.0], [137, 89, 4.0], [54, 6, 4.0], [89, 137, 4.0]]) {
      paintCliffMesa(cx, cz, cr, 2.2, biomes, heights, walkGrid, buildGrid, seed + cx, spawns);
    }

    // 4 crisp 2-tile causeway bridges crossing the cruciform canals (aligned cleanly with gridLines) + diagonal spokes
    paintAsphaltPolyline([[44.5, 44.5], [100.5, 44.5], [100.5, 100.5], [44.5, 100.5], [44.5, 44.5]], 0.95, biomes, heights, walkGrid, buildGrid, 0.28);
    paintSpawnSpokesAndRing(spawns, 1.25, biomes, heights, walkGrid, buildGrid, 0.28, 2.2);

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
      { tx: 72, tz: 42 },
      { tx: 72, tz: 101 },
      { tx: 42, tz: 72 },
      { tx: 101, tz: 72 },
      { tx: 54, tz: 54 },
      { tx: 89, tz: 89 }
    );
  } else if (id === 'vitrix_basin') {
    // 4P Voltaic Caldera: Four diamond command plateaus overlooking a sunken Vitrix super-deposit
    theme = 'voltaic_caldera';
    baseHeight = 1.45;
    spawns = [
      { tx: 72, tz: 125 }, // S
      { tx: 72, tz: 18 },  // N
      { tx: 18, tz: 72 },  // W
      { tx: 125, tz: 72 }, // E
    ];

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const dCenter = Math.hypot(tx - 72, tz - 72);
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
          heights[idx] = (n - 0.5) * 0.40 + smoothstep(26, 52, dCenter) * 1.15;
          moisture[idx] = clamp(0.48 * (1.0 - (dCenter - 20.0) / 24.0), 0.12, 0.48);
        }
      }
    }

    // 4 corner caldera mesas framing the diagonal expansion valleys
    for (const [cx, cz, cr] of [[12, 12, 8.0], [131, 131, 8.0], [12, 131, 8.0], [131, 12, 8.0]]) {
      paintCliffMesa(cx, cz, cr, 2.7, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns);
    }

    // Elevated plateau cliff skirts around each spawn with wide asphalt ramps into the basin
    for (const s of spawns) {
      const b = getSpawnZoneBounds(s);
      for (let tz = b.minZ - 2; tz <= b.maxZ + 2; tz++) {
        for (let tx = b.minX - 2; tx <= b.maxX + 2; tx++) {
          if (tx < 1 || tx >= MAP_SIZE - 1 || tz < 1 || tz >= MAP_SIZE - 1) continue;
          const inside = tx >= b.minX && tx <= b.maxX && tz >= b.minZ && tz <= b.maxZ;
          if (!inside) {
            const idx = tz * MAP_SIZE + tx;
            biomes[idx] = BIOME.CLIFF;
            heights[idx] = 1.15;
            walkGrid[idx] = 0;
            buildGrid[idx] = 0;
          }
        }
      }
      const dx = 72 - s.tx;
      const dz = 72 - s.tz;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const rampStart = [Math.round(s.tx + ux * 7), Math.round(s.tz + uz * 7)];
      const rampEnd = [Math.round(s.tx + ux * 24), Math.round(s.tz + uz * 24)];
      paintAsphaltPolyline([rampStart, rampEnd], 1.35, biomes, heights, walkGrid, buildGrid, (t) => lerp(1.45, 0.25, t));
    }

    // Crisp 2-tile inner basin ring + perimeter rim highway
    paintRingRoad(72, 72, 24, 1.05, 24, biomes, heights, walkGrid, buildGrid, 0.22);
    paintRingRoad(72, 72, 46, 1.05, 28, biomes, heights, walkGrid, buildGrid, 0.95);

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
      { tx: 72, tz: 48 },
      { tx: 72, tz: 95 }
    );
  } else if (id === 'six_sector_ring') {
    // 6P Megacity: Six perimeter districts orbiting a ring boulevard and contested metro core
    theme = 'megacity';
    baseHeight = 0.20;
    spawns = computeRegularSpawns(6, 55, 150);

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.26;
        biomes[idx] = BIOME.DIRT;
        moisture[idx] = 0.12;
      }
    }

    // 6 compact acid-coolant basins nestled in the mid-ring pockets between spokes
    for (const deg of [0, 60, 120, 180, 240, 300]) {
      const rad = (deg * Math.PI) / 180;
      const p0 = [Math.round(72 + Math.cos(rad) * 33), Math.round(72 + Math.sin(rad) * 33)];
      const p1 = [Math.round(72 + Math.cos(rad) * 41), Math.round(72 + Math.sin(rad) * 41)];
      paintSeepStream([p0, p1], 1.8, 4.3, biomes, heights, moisture, walkGrid, buildGrid, seed + deg);
    }

    // Outer corner cliffs
    for (const [cx, cz, cr] of [[10, 10, 6.2], [133, 10, 6.2], [10, 133, 6.2], [133, 133, 6.2]]) {
      paintCliffMesa(cx, cz, cr, 2.3, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns);
    }

    // Crisp 2-tile metro ring boulevards + 6 radial spokes to compact central intersection
    paintRingRoad(72, 72, 23, 1.05, 24, biomes, heights, walkGrid, buildGrid, 0.14);
    paintRingRoad(72, 72, 48, 1.05, 30, biomes, heights, walkGrid, buildGrid, 0.14);
    paintSpawnSpokesAndRing(spawns, 1.05, biomes, heights, walkGrid, buildGrid, 0.14, 2.5);

    for (const deg of [0, 60, 120, 180, 240, 300]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(72 + Math.cos(rad) * 16), tz: Math.round(72 + Math.sin(rad) * 16), variant: 2 });
      seepNodes.push({ tx: Math.round(72 + Math.cos(rad) * 56), tz: Math.round(72 + Math.sin(rad) * 56), variant: 1 });
      salvageNodes.push({ tx: Math.round(72 + Math.cos(rad) * 28), tz: Math.round(72 + Math.sin(rad) * 28) });
    }
  } else if (id === 'spire_citadel_hex') {
    // 6P Voltaic Caldera: Six symmetrical bastions converging on an elevated Voltaic citadel
    theme = 'voltaic_caldera';
    baseHeight = 0.85;
    spawns = computeRegularSpawns(6, 55, 150);

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const dCenter = Math.hypot(tx - 72, tz - 72);
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        if (dCenter < 16.5) {
          // Elevated central Voltaic Citadel plateau
          biomes[idx] = BIOME.DIRT;
          heights[idx] = 1.35 + (n - 0.5) * 0.20;
          moisture[idx] = 0.20;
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
          heights[idx] = -0.20;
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
      const dx = 72 - s.tx;
      const dz = 72 - s.tz;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const moatOuter = [Math.round(72 - ux * 33), Math.round(72 - uz * 33)];
      const citadelEdge = [Math.round(72 - ux * 13), Math.round(72 - uz * 13)];
      paintAsphaltPolyline([[s.tx, s.tz], moatOuter], 1.15, biomes, heights, walkGrid, buildGrid, (t) => lerp(0.85, 0.25, t));
      paintAsphaltPolyline([moatOuter, citadelEdge], 1.35, biomes, heights, walkGrid, buildGrid, (t) => lerp(0.25, 1.35, t));
    }
    paintDisk(biomes, 72, 72, 2.4, BIOME.ASPHALT);
    paintDisk(heights, 72, 72, 2.4, 1.35);
    paintDisk(walkGrid, 72, 72, 2.4, 1);
    paintDisk(buildGrid, 72, 72, 2.4, 0);
    paintRingRoad(72, 72, 46, 1.05, 30, biomes, heights, walkGrid, buildGrid, 0.65);

    for (const [cx, cz, cr] of [[10, 10, 6.2], [133, 10, 6.2], [10, 133, 6.2], [133, 133, 6.2]]) {
      paintCliffMesa(cx, cz, cr, 2.6, biomes, heights, walkGrid, buildGrid, seed + cx, spawns);
    }

    for (const deg of [0, 60, 120, 180, 240, 300]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(72 + Math.cos(rad) * 11), tz: Math.round(72 + Math.sin(rad) * 11), variant: 2 });
      seepNodes.push({ tx: Math.round(72 + Math.cos(rad) * 40), tz: Math.round(72 + Math.sin(rad) * 40), variant: 1 });
      salvageNodes.push({ tx: Math.round(72 + Math.cos(rad) * 34), tz: Math.round(72 + Math.sin(rad) * 34) });
    }
  } else if (id === 'grand_causeway') {
    // 'grand_causeway' — 6P Acid Marsh 3v3 Split Theater (3 West vs 3 East across bridged acid canal)
    theme = 'acid_marsh';
    baseHeight = 0.26;
    spawns = [
      { tx: 20, tz: 118 },  // West-South (Slot 0)
      { tx: 123, tz: 25 },  // East-North (Slot 1)
      { tx: 18, tz: 72 },   // West-Mid   (Slot 2)
      { tx: 125, tz: 72 },  // East-Mid   (Slot 3)
      { tx: 20, tz: 25 },   // West-North (Slot 4)
      { tx: 123, tz: 118 }, // East-South (Slot 5)
    ];

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        const warp = (fbm2D(tx * 0.04, tz * 0.04, seed + 29) - 0.5) * 8.0;
        const dCanal = Math.abs(tx - 72 + warp);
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
    paintDisk(biomes, 72, 72, 12.0, BIOME.DIRT);
    paintDisk(heights, 72, 72, 12.0, 0.26);
    paintDisk(walkGrid, 72, 72, 12.0, 1);
    paintDisk(buildGrid, 72, 72, 12.0, 0);

    // Scenic flank rock walls behind north & south edges
    for (const [cx, cz, cr] of [[46, 8, 5.0], [97, 8, 5.0], [46, 135, 5.0], [97, 135, 5.0]]) {
      paintCliffMesa(cx, cz, cr, 2.3, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns);
    }

    // 5 crisp 2-tile West <-> East grand causeway bridges + West & East north-south supply highways
    for (const bz of [25, 49, 72, 95, 118]) {
      paintAsphaltPolyline([[24, bz - 0.5], [119, bz - 0.5]], 0.95, biomes, heights, walkGrid, buildGrid, 0.28);
    }
    paintAsphaltPolyline([[31.5, 20], [31.5, 123]], 0.95, biomes, heights, walkGrid, buildGrid, 0.28);
    paintAsphaltPolyline([[110.5, 20], [110.5, 123]], 0.95, biomes, heights, walkGrid, buildGrid, 0.28);
    paintAsphaltPolyline([[20, 24.5], [32, 24.5]], 0.95, biomes, heights, walkGrid, buildGrid, 0.28);
    paintAsphaltPolyline([[18, 71.5], [32, 71.5]], 0.95, biomes, heights, walkGrid, buildGrid, 0.28);
    paintAsphaltPolyline([[20, 117.5], [32, 117.5]], 0.95, biomes, heights, walkGrid, buildGrid, 0.28);
    paintAsphaltPolyline([[123, 24.5], [111, 24.5]], 0.95, biomes, heights, walkGrid, buildGrid, 0.28);
    paintAsphaltPolyline([[125, 71.5], [111, 71.5]], 0.95, biomes, heights, walkGrid, buildGrid, 0.28);
    paintAsphaltPolyline([[123, 117.5], [111, 117.5]], 0.95, biomes, heights, walkGrid, buildGrid, 0.28);

    seepNodes.push(
      { tx: 72, tz: 65, variant: 2 },
      { tx: 72, tz: 79, variant: 2 },
      { tx: 46, tz: 36, variant: 1 },
      { tx: 46, tz: 72, variant: 1 },
      { tx: 46, tz: 108, variant: 1 },
      { tx: 97, tz: 36, variant: 1 },
      { tx: 97, tz: 72, variant: 1 },
      { tx: 97, tz: 108, variant: 1 }
    );
    salvageNodes.push(
      { tx: 52, tz: 25 },
      { tx: 52, tz: 72 },
      { tx: 52, tz: 118 },
      { tx: 91, tz: 25 },
      { tx: 91, tz: 72 },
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
      spawns = computeRegularSpawns(pCount, 55, 150);
    }

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        const dCenter = Math.hypot(tx - 72, tz - 72);
        const warpZ = (fbm2D(tx * 0.05, tz * 0.05, seed + 41) - 0.5) * 3.2;
        const inTrenchX = tx >= 20 && tx <= 123;
        const dTrench = Math.abs(tz - 72 + warpZ);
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
          moisture[idx] = 0.20;
        }
      }
    }

    // 3 glowing reactor impact craters inside the dreadnought spine
    for (const cx of [44, 72, 100]) {
      paintSeepStream([[cx - 2, 72], [cx + 2, 72]], 3.8, 6.2, biomes, heights, moisture, walkGrid, buildGrid, seed + cx);
    }

    // Outer caldera cliff mesas framing flanks
    for (const [cx, cz, cr] of [[10, 72, 5.2], [133, 72, 5.2], [72, 10, 5.5], [72, 133, 5.5]]) {
      paintCliffMesa(cx, cz, cr, 2.5, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns);
    }

    // Dreadnought crossing causeway bridges + perimeter ring & spawn spokes
    for (const bx of [44, 72, 100]) {
      paintAsphaltPolyline([[bx - 0.5, 59], [bx - 0.5, 85]], 1.25, biomes, heights, walkGrid, buildGrid, 0.25);
    }
    paintRingRoad(72, 72, 46, 1.05, 28, biomes, heights, walkGrid, buildGrid, 0.52);
    paintRingRoad(72, 72, 24, 1.0, 20, biomes, heights, walkGrid, buildGrid, 0.25);
    paintSpawnSpokesAndRing(spawns, 1.1, biomes, heights, walkGrid, buildGrid, null, 0);

    // Starfire Vitrix pockets (variant: 3) along the dreadnought spine + Voltaic outer fields
    seepNodes.push(
      { tx: 58, tz: 72, variant: 3 },
      { tx: 86, tz: 72, variant: 3 },
      { tx: 72, tz: 56, variant: 3 },
      { tx: 72, tz: 88, variant: 3 },
      { tx: 34, tz: 48, variant: 2 },
      { tx: 109, tz: 95, variant: 2 },
      { tx: 34, tz: 95, variant: 2 },
      { tx: 109, tz: 48, variant: 2 }
    );
    salvageNodes.push(
      { tx: 32, tz: 72 },
      { tx: 111, tz: 72 },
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
      [72, 72],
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
      spawns = [{ tx: 18, tz: 125 }, { tx: 125, tz: 18 }];
    } else if (pCount === 4) {
      spawns = [
        { tx: 18, tz: 125 },
        { tx: 125, tz: 18 },
        { tx: 18, tz: 18 },
        { tx: 125, tz: 125 },
      ];
    } else {
      spawns = computeRegularSpawns(pCount, 55, 150);
    }

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.22;
        biomes[idx] = BIOME.DIRT;
        moisture[idx] = 0.14;
      }
    }

    // Elevated Maglev Freight Ring embankment & track corridor (r ~ 36 octagonal loop)
    const maglevPts = [
      [72, 34], [98, 44], [108, 72], [98, 100],
      [72, 110], [46, 100], [36, 72], [46, 44],
    ];
    const maglevClosed = [...maglevPts, maglevPts[0]];
    paintAsphaltPolyline(maglevClosed, 2.2, biomes, heights, walkGrid, buildGrid, 0.72);
    // Gentle sloped outer/inner shoulders along the maglev embankment
    for (let tz = 28; tz <= 116; tz++) {
      for (let tx = 28; tx <= 116; tx++) {
        const idx = tz * MAP_SIZE + tx;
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

    // 4 dedicated Waystation plazas at N/E/S/W of the loop
    const wsCoords = [[72, 34], [108, 72], [72, 110], [36, 72]];
    for (const [wx, wz] of wsCoords) {
      paintDisk(biomes, wx, wz, 3.6, BIOME.ASPHALT);
      paintDisk(heights, wx, wz, 3.6, 0.72);
      paintDisk(walkGrid, wx, wz, 3.6, 1);
    }

    // Coolant basins inside the 4 urban quadrants + orthogonal boulevards
    paintSeepStream([[52, 52], [57, 57]], 1.8, 4.4, biomes, heights, moisture, walkGrid, buildGrid, seed + 1);
    paintSeepStream([[91, 52], [86, 57]], 1.8, 4.4, biomes, heights, moisture, walkGrid, buildGrid, seed + 2);
    paintSeepStream([[52, 91], [57, 86]], 1.8, 4.4, biomes, heights, moisture, walkGrid, buildGrid, seed + 3);
    paintSeepStream([[91, 91], [86, 86]], 1.8, 4.4, biomes, heights, moisture, walkGrid, buildGrid, seed + 4);

    paintAsphaltPolyline([[12, 71.5], [131, 71.5]], 1.0, biomes, heights, walkGrid, buildGrid, null);
    paintAsphaltPolyline([[71.5, 12], [71.5, 131]], 1.0, biomes, heights, walkGrid, buildGrid, null);
    paintSpawnSpokesAndRing(spawns, 1.05, biomes, heights, walkGrid, buildGrid, null, 2.6);

    seepNodes.push(
      { tx: 60, tz: 60, variant: 2 },
      { tx: 83, tz: 83, variant: 2 },
      { tx: 60, tz: 83, variant: 2 },
      { tx: 83, tz: 60, variant: 2 },
      { tx: 72, tz: 20, variant: 1 },
      { tx: 72, tz: 123, variant: 1 },
      { tx: 20, tz: 72, variant: 1 },
      { tx: 123, tz: 72, variant: 1 }
    );
    salvageNodes.push(
      { tx: 46, tz: 72 },
      { tx: 97, tz: 72 },
      { tx: 72, tz: 46 },
      { tx: 72, tz: 97 },
      { tx: 34, tz: 34 },
      { tx: 109, tz: 109 }
    );
    expansionHints.explicitMaglev = maglevPts;
    expansionHints.explicitWaystations = [
      [72, 34, 0],
      [108, 72, 2],
      [72, 110, 4],
      [36, 72, 6],
    ];
    expansionHints.explicitGarrisons = [
      [54, 48], [89, 95], [54, 95], [89, 48], [48, 72], [95, 72],
    ];
  } else if (id === 'shattered_causeway') {
    // Expansion 3: Shattered Causeway (2P/4P default 2P) — 5 destructible bridges over wide glowing acid sea + island vaults
    theme = 'acid_marsh';
    baseHeight = 0.30;
    const pCount = reqPlayers || 2;
    if (pCount === 2) {
      spawns = [
        { tx: 18, tz: 72 },
        { tx: 125, tz: 72 },
      ];
    } else if (pCount === 3) {
      spawns = [
        { tx: 20, tz: 118 },
        { tx: 123, tz: 72 },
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
        { tx: 18, tz: 72 },
        { tx: 125, tz: 72 },
        { tx: 20, tz: 25 },
        { tx: 123, tz: 118 },
      ];
    }

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        const warp = (fbm2D(tx * 0.04, tz * 0.04, seed + 61) - 0.5) * 4.5;
        const dSea = Math.abs(tx - 72 + warp);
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
      { cx: 72, cz: 36, shoreX: 54 },
      { cx: 72, cz: 60, shoreX: 89 },
      { cx: 72, cz: 84, shoreX: 54 },
      { cx: 72, cz: 108, shoreX: 89 },
    ];
    for (const isl of islandSpecs) {
      paintDisk(biomes, isl.cx, isl.cz, 5.2, BIOME.DIRT);
      paintDisk(heights, isl.cx, isl.cz, 5.2, 0.30);
      paintDisk(walkGrid, isl.cx, isl.cz, 5.2, 1);
      paintDisk(buildGrid, isl.cx, isl.cz, 5.2, 0);
      paintAsphaltPolyline([[isl.shoreX, isl.cz], [isl.cx, isl.cz]], 1.1, biomes, heights, walkGrid, buildGrid, 0.30);
    }

    // 5 major destructible East-West highway causeway bridges across the acid sea
    const bridgeRows = [24, 48, 72, 96, 120];
    for (const bz of bridgeRows) {
      paintAsphaltPolyline([[24, bz - 0.5], [119, bz - 0.5]], 1.25, biomes, heights, walkGrid, buildGrid, 0.32);
    }
    // West & East coastal supply highways linking all 5 bridgeheads and spawns
    paintAsphaltPolyline([[32, 18], [32, 125]], 1.05, biomes, heights, walkGrid, buildGrid, 0.32);
    paintAsphaltPolyline([[111, 18], [111, 125]], 1.05, biomes, heights, walkGrid, buildGrid, 0.32);
    for (const s of spawns) {
      const targetX = s.tx < 72 ? 32 : 111;
      paintAsphaltPolyline([[s.tx, s.tz], [targetX, s.tz]], 1.05, biomes, heights, walkGrid, buildGrid, 0.32);
    }

    seepNodes.push(
      { tx: 46, tz: 36, variant: 2 },
      { tx: 97, tz: 36, variant: 2 },
      { tx: 46, tz: 108, variant: 2 },
      { tx: 97, tz: 108, variant: 2 },
      { tx: 42, tz: 72, variant: 1 },
      { tx: 101, tz: 72, variant: 1 },
      { tx: 38, tz: 54, variant: 1 },
      { tx: 105, tz: 89, variant: 1 }
    );
    salvageNodes.push(
      { tx: 46, tz: 24 },
      { tx: 97, tz: 24 },
      { tx: 46, tz: 120 },
      { tx: 97, tz: 120 },
      { tx: 48, tz: 72 },
      { tx: 95, tz: 72 }
    );
    expansionHints.explicitBridges = bridgeRows.map((bz) => [56, bz - 0.5, 87, bz - 0.5, 1.6]);
    expansionHints.explicitVaults = islandSpecs.map((isl) => [isl.cx, isl.cz]);
  } else if (id === 'resonator_spire') {
    // Expansion 4: Resonator Spire (3P/6P default 6P) — terraced hill climbing to 3 central elevated Sacred Resonators for KOTH
    theme = 'voltaic_caldera';
    baseHeight = 0.45;
    preserveRoadElevation = true;
    const pCount = reqPlayers || 6;
    const angleOff = (pCount === 3 || pCount === 6) ? 150 : 135;
    spawns = computeRegularSpawns(pCount, 56, angleOff);

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const dCenter = Math.hypot(tx - 72, tz - 72);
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
          moisture[idx] = 0.20;
        }
      }
    }

    // 6 wide paved climb ramps from outer foothills -> mid terrace -> top Sacred Citadel
    const rampCount = 6;
    for (let i = 0; i < rampCount; i++) {
      const rad = ((i * 60 + 30) * Math.PI) / 180;
      const ux = Math.cos(rad);
      const uz = Math.sin(rad);
      const foot = [Math.round(72 + ux * 45), Math.round(72 + uz * 45)];
      const mid = [Math.round(72 + ux * 31), Math.round(72 + uz * 31)];
      const top = [Math.round(72 + ux * 16), Math.round(72 + uz * 16)];
      paintAsphaltPolyline([foot, mid], 1.45, biomes, heights, walkGrid, buildGrid, (t) => lerp(0.45, 1.25, t));
      paintAsphaltPolyline([mid, top], 1.45, biomes, heights, walkGrid, buildGrid, (t) => lerp(1.25, 2.05, t));
    }
    paintRingRoad(72, 72, 30, 1.05, 24, biomes, heights, walkGrid, buildGrid, 1.25);
    paintRingRoad(72, 72, 15, 1.0, 18, biomes, heights, walkGrid, buildGrid, 2.05);
    paintRingRoad(72, 72, 50, 1.05, 30, biomes, heights, walkGrid, buildGrid, 0.45);
    for (const s of spawns) {
      const dx = 72 - s.tx;
      const dz = 72 - s.tz;
      const len = Math.hypot(dx, dz) || 1;
      const rim = [Math.round(72 - (dx / len) * 48), Math.round(72 - (dz / len) * 48)];
      paintAsphaltPolyline([[s.tx, s.tz], rim], 1.1, biomes, heights, walkGrid, buildGrid, 0.45);
    }

    // 3 prominent elevated concrete pads for the 3 central Sacred Resonators
    const sacredTargets = [[72, 62], [63, 77], [81, 77]];
    for (const [sx, sz] of sacredTargets) {
      paintDisk(biomes, sx, sz, 3.0, BIOME.ASPHALT);
      paintDisk(heights, sx, sz, 3.0, 2.05);
      paintDisk(walkGrid, sx, sz, 3.0, 1);
    }

    for (const deg of [0, 60, 120, 180, 240, 300]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(72 + Math.cos(rad) * 48), tz: Math.round(72 + Math.sin(rad) * 48), variant: deg % 120 === 0 ? 2 : 1 });
      salvageNodes.push({ tx: Math.round(72 + Math.cos(rad) * 30), tz: Math.round(72 + Math.sin(rad) * 30) });
    }
    expansionHints.explicitSacred = sacredTargets;
    expansionHints.sacredMinHeight = 1.85;
  } else if (id === 'blackout_megaplex') {
    // Expansion 5: Blackout Megaplex (2P/4P default 2P) — neon-rain night map with Overwatch Sensor Spires & frequent Ion Storms
    theme = 'megacity';
    baseHeight = 0.18;
    const pCount = reqPlayers || 2;
    if (pCount === 2) {
      spawns = [{ tx: 18, tz: 125 }, { tx: 125, tz: 18 }];
    } else if (pCount === 4) {
      spawns = [
        { tx: 18, tz: 125 },
        { tx: 125, tz: 18 },
        { tx: 18, tz: 18 },
        { tx: 125, tz: 125 },
      ];
    } else {
      spawns = computeRegularSpawns(pCount, 54, 150);
    }

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.22;
        biomes[idx] = BIOME.DIRT;
        moisture[idx] = 0.20;
      }
    }

    // Neon-acid industrial cooling pockets flanking the central Overwatch corridor
    paintSeepStream([[34, 52], [38, 60]], 2.0, 4.6, biomes, heights, moisture, walkGrid, buildGrid, seed + 11);
    paintSeepStream([[109, 91], [105, 83]], 2.0, 4.6, biomes, heights, moisture, walkGrid, buildGrid, seed + 17);
    paintSeepStream([[52, 34], [60, 38]], 1.9, 4.4, biomes, heights, moisture, walkGrid, buildGrid, seed + 23);
    paintSeepStream([[91, 109], [83, 105]], 1.9, 4.4, biomes, heights, moisture, walkGrid, buildGrid, seed + 29);

    paintAsphaltPolyline([[12, 71.5], [131, 71.5]], 1.0, biomes, heights, walkGrid, buildGrid, 0.14);
    paintAsphaltPolyline([[71.5, 12], [71.5, 131]], 1.0, biomes, heights, walkGrid, buildGrid, 0.14);
    paintSpawnSpokesAndRing(spawns, 1.05, biomes, heights, walkGrid, buildGrid, 0.14, 2.8);

    seepNodes.push(
      { tx: 56, tz: 56, variant: 2 },
      { tx: 87, tz: 87, variant: 2 },
      { tx: 56, tz: 87, variant: 1 },
      { tx: 87, tz: 56, variant: 1 },
      { tx: 30, tz: 90, variant: 1 },
      { tx: 113, tz: 53, variant: 1 }
    );
    salvageNodes.push(
      { tx: 46, tz: 72 },
      { tx: 97, tz: 72 },
      { tx: 72, tz: 42 },
      { tx: 72, tz: 101 },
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
      spawns = [{ tx: 18, tz: 124 }, { tx: 125, tz: 19 }];
    } else if (pCount === 4) {
      spawns = [
        { tx: 18, tz: 124 },
        { tx: 125, tz: 19 },
        { tx: 18, tz: 19 },
        { tx: 125, tz: 124 },
      ];
    } else {
      spawns = computeRegularSpawns(pCount, 55, 135);
    }

    for (let i = 0; i < N; i++) {
      biomes[i] = BIOME.DIRT;
      moisture[i] = 0.28;
    }
    paintRollingHills(heights, biomes, seed, { baseHeight: 0.26, amplitude: 0.44, frequency: 0.036 });

    // Flanking coastal headland plateaus (>= 1.8m) with smooth switchback ramps
    paintTerracedPlateau(26, 90, 9, 8, 1.98, biomes, heights, walkGrid, buildGrid, seed + 11, spawns);
    paintTerracedPlateau(117, 53, 9, 8, 1.98, biomes, heights, walkGrid, buildGrid, seed + 17, spawns);
    paintSwitchbackRamp([[26, 102], [35, 100], [29, 92]], 1.8, 0.26, 1.98, biomes, heights, walkGrid, buildGrid);
    paintSwitchbackRamp([[117, 41], [108, 43], [114, 51]], 1.8, 0.26, 1.98, biomes, heights, walkGrid, buildGrid);

    // Flooded deep teal-blue harbor channel & twin tidal bays bisecting the port
    paintWaterStream([[6, 44], [38, 52], [72, 72], [106, 92], [137, 100]], 7.5, 10.5, biomes, heights, moisture, walkGrid, buildGrid, seed + 31);
    paintWaterBay(48, 58, 12, 10, biomes, heights, moisture, walkGrid, buildGrid, seed + 41);
    paintWaterBay(95, 86, 12, 10, biomes, heights, moisture, walkGrid, buildGrid, seed + 43);
    paintWaterBay(72, 72, 14, 11, biomes, heights, moisture, walkGrid, buildGrid, seed + 47);

    // Shallow navigable BIOME.FORD crossings flanking the bridges
    paintFordCrossing(21, 35, 21, 58, 2.5, biomes, heights, moisture, walkGrid, buildGrid, -0.22);
    paintFordCrossing(56, 48, 56, 76, 2.5, biomes, heights, moisture, walkGrid, buildGrid, -0.22);
    paintFordCrossing(88, 68, 88, 96, 2.5, biomes, heights, moisture, walkGrid, buildGrid, -0.22);
    paintFordCrossing(122, 86, 122, 109, 2.5, biomes, heights, moisture, walkGrid, buildGrid, -0.22);

    // 3 Destructible harbor highway bridges + waterfront boulevards
    paintAsphaltPolyline([[38, 34], [38, 70]], 1.35, biomes, heights, walkGrid, buildGrid, 0.30);
    paintAsphaltPolyline([[72, 50], [72, 94]], 1.45, biomes, heights, walkGrid, buildGrid, 0.30);
    paintAsphaltPolyline([[106, 74], [106, 110]], 1.35, biomes, heights, walkGrid, buildGrid, 0.30);
    paintAsphaltPolyline([[18, 108], [38, 108], [72, 94], [106, 110], [125, 110]], 1.1, biomes, heights, walkGrid, buildGrid, 0.26);
    paintAsphaltPolyline([[18, 34], [38, 34], [72, 50], [106, 34], [125, 34]], 1.1, biomes, heights, walkGrid, buildGrid, 0.26);
    for (const s of spawns) {
      const targetZ = s.tz > 72 ? 108 : 34;
      paintAsphaltPolyline([[s.tx, s.tz], [s.tx, targetZ]], 1.1, biomes, heights, walkGrid, buildGrid, 0.24);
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
      { tx: 72, tz: 46 },
      { tx: 72, tz: 98 },
      { tx: 28, tz: 66 },
      { tx: 115, tz: 77 }
    );
    roadGridLines = [24, 48, 96, 120];
    expansionHints.explicitBridges = [
      [38, 42, 38, 62, 1.6],
      [72, 58, 72, 86, 1.6],
      [106, 82, 106, 102, 1.6],
    ];
    expansionHints.explicitTransformers = [[38, 76], [106, 68], [72, 48], [72, 96]];
    expansionHints.explicitStealthParks = [[50, 98], [93, 45], [26, 76]];
  } else if (id === 'terrace_mesa') {
    // Wave 2 Signature 2: Terrace Mesa (2P default, 4P supported) — Multi-tier plateaus + switchback ramps + geo-vents
    theme = 'wasteland';
    baseHeight = 0.28;
    preserveRoadElevation = true;
    const pCount = reqPlayers || 2;
    if (pCount === 2) {
      spawns = [{ tx: 16, tz: 127 }, { tx: 127, tz: 16 }];
    } else if (pCount === 4) {
      spawns = [
        { tx: 18, tz: 125 },
        { tx: 125, tz: 18 },
        { tx: 18, tz: 18 },
        { tx: 125, tz: 125 },
      ];
    } else {
      spawns = computeRegularSpawns(pCount, 56, 135);
    }

    for (let i = 0; i < N; i++) {
      biomes[i] = BIOME.DIRT;
      moisture[i] = 0.14;
    }
    paintRollingHills(heights, biomes, seed, { baseHeight: 0.28, amplitude: 0.45, frequency: 0.038 });

    // Canyon oasis water stream + shallow fords in outer NW/SE flanks
    paintWaterStream([[12, 66], [24, 74], [32, 82]], 2.6, 4.6, biomes, heights, moisture, walkGrid, buildGrid, seed + 13);
    paintWaterStream([[131, 77], [119, 69], [111, 61]], 2.6, 4.6, biomes, heights, moisture, walkGrid, buildGrid, seed + 19);
    paintFordCrossing(18, 66, 26, 78, 2.2, biomes, heights, moisture, walkGrid, buildGrid, -0.20);
    paintFordCrossing(125, 77, 117, 65, 2.2, biomes, heights, moisture, walkGrid, buildGrid, -0.20);

    // Multi-tier buildable plateaus (>= 1.8m)
    paintTerracedPlateau(72, 72, 22, 22, 2.05, biomes, heights, walkGrid, buildGrid, seed + 23, spawns);
    paintTerracedPlateau(72, 72, 11, 11, 2.95, biomes, heights, walkGrid, buildGrid, seed + 29, spawns);
    paintTerracedPlateau(38, 46, 12, 11, 2.15, biomes, heights, walkGrid, buildGrid, seed + 37, spawns);
    paintTerracedPlateau(106, 98, 12, 11, 2.15, biomes, heights, walkGrid, buildGrid, seed + 41, spawns);

    // Smooth driveable switchback ramps (BIOME.RAMP) climbing Tier 1 -> Tier 2 -> Tier 3
    paintSwitchbackRamp([[42, 88], [52, 92], [55, 80]], 2.1, 0.28, 2.05, biomes, heights, walkGrid, buildGrid);
    paintSwitchbackRamp([[102, 56], [92, 52], [89, 64]], 2.1, 0.28, 2.05, biomes, heights, walkGrid, buildGrid);
    paintSwitchbackRamp([[56, 62], [60, 56], [66, 64]], 1.9, 2.05, 2.95, biomes, heights, walkGrid, buildGrid);
    paintSwitchbackRamp([[88, 82], [84, 88], [78, 80]], 1.9, 2.05, 2.95, biomes, heights, walkGrid, buildGrid);
    paintSwitchbackRamp([[24, 58], [32, 62], [35, 51]], 1.9, 0.28, 2.15, biomes, heights, walkGrid, buildGrid);
    paintSwitchbackRamp([[120, 86], [112, 82], [109, 93]], 1.9, 0.28, 2.15, biomes, heights, walkGrid, buildGrid);

    // Connecting valley highways to switchback bases
    paintAsphaltPolyline([[24, 120], [42, 88]], 1.1, biomes, heights, walkGrid, buildGrid, 0.28);
    paintAsphaltPolyline([[120, 24], [102, 56]], 1.1, biomes, heights, walkGrid, buildGrid, 0.28);
    paintAsphaltPolyline([[24, 112], [24, 58]], 1.05, biomes, heights, walkGrid, buildGrid, 0.28);
    paintAsphaltPolyline([[120, 32], [120, 86]], 1.05, biomes, heights, walkGrid, buildGrid, 0.28);

    seepNodes.push(
      { tx: 72, tz: 72, variant: 3 },
      { tx: 38, tz: 46, variant: 2 },
      { tx: 106, tz: 98, variant: 2 },
      { tx: 46, tz: 106, variant: 1 },
      { tx: 97, tz: 37, variant: 1 },
      { tx: 60, tz: 120, variant: 1 },
      { tx: 83, tz: 23, variant: 1 }
    );
    salvageNodes.push(
      { tx: 58, tz: 72 },
      { tx: 86, tz: 72 },
      { tx: 38, tz: 88 },
      { tx: 106, tz: 56 },
      { tx: 54, tz: 34 },
      { tx: 89, tz: 109 }
    );
    roadGridLines = [22, 122];
    expansionHints.explicitGeoVents = [[72, 64], [72, 80], [38, 40], [106, 104], [48, 104]];
    expansionHints.explicitSacred = [[72, 66], [66, 77], [78, 77]];
    expansionHints.sacredMinHeight = 1.85;
  } else if (id === 'neon_undercity') {
    // Wave 2 Signature 3: Neon Undercity (4P default, 2P supported) — Cyberpunk avenues + stealth bio-parks + street transformers
    theme = 'megacity';
    baseHeight = 0.20;
    preserveRoadElevation = true;
    const pCount = reqPlayers || 4;
    if (pCount === 2) {
      spawns = [{ tx: 18, tz: 125 }, { tx: 125, tz: 18 }];
    } else {
      spawns = [
        { tx: 18, tz: 125 },
        { tx: 125, tz: 18 },
        { tx: 18, tz: 18 },
        { tx: 125, tz: 125 },
      ];
    }

    for (let i = 0; i < N; i++) {
      biomes[i] = BIOME.DIRT;
      moisture[i] = 0.18;
    }
    paintRollingHills(heights, biomes, seed, { baseHeight: 0.20, amplitude: 0.22, frequency: 0.04 });

    // Central elevated Sky-Plaza terrace (>= 1.8m) with 4 switchback ramps
    paintTerracedPlateau(72, 72, 16, 16, 1.95, biomes, heights, walkGrid, buildGrid, seed + 17, spawns);
    paintSwitchbackRamp([[72, 48], [64, 51], [68, 59]], 1.9, 0.20, 1.95, biomes, heights, walkGrid, buildGrid);
    paintSwitchbackRamp([[72, 96], [80, 93], [76, 85]], 1.9, 0.20, 1.95, biomes, heights, walkGrid, buildGrid);
    paintSwitchbackRamp([[48, 72], [51, 80], [59, 76]], 1.9, 0.20, 1.95, biomes, heights, walkGrid, buildGrid);
    paintSwitchbackRamp([[96, 72], [93, 64], [85, 68]], 1.9, 0.20, 1.95, biomes, heights, walkGrid, buildGrid);

    // Urban cooling canals (BIOME.WATER) with shallow maintenance fords & highway bridges
    paintWaterStream([[40, 26], [40, 56]], 2.6, 4.4, biomes, heights, moisture, walkGrid, buildGrid, seed + 51);
    paintWaterStream([[103, 88], [103, 118]], 2.6, 4.4, biomes, heights, moisture, walkGrid, buildGrid, seed + 53);
    paintFordCrossing(36, 36, 44, 36, 2.2, biomes, heights, moisture, walkGrid, buildGrid, -0.20);
    paintFordCrossing(99, 108, 107, 108, 2.2, biomes, heights, moisture, walkGrid, buildGrid, -0.20);

    // Wide cyberpunk boulevard grid & outer ring
    paintAsphaltPolyline([[32, 48], [48, 48]], 1.25, biomes, heights, walkGrid, buildGrid, 0.22);
    paintAsphaltPolyline([[96, 96], [112, 96]], 1.25, biomes, heights, walkGrid, buildGrid, 0.22);
    paintRingRoad(72, 72, 42, 1.15, 24, biomes, heights, walkGrid, buildGrid, 0.20);
    paintSpawnSpokesAndRing(spawns, 1.1, biomes, heights, walkGrid, buildGrid, null, 0);

    seepNodes.push(
      { tx: 72, tz: 72, variant: 3 },
      { tx: 54, tz: 54, variant: 2 },
      { tx: 89, tz: 89, variant: 2 },
      { tx: 54, tz: 89, variant: 1 },
      { tx: 89, tz: 54, variant: 1 },
      { tx: 28, tz: 72, variant: 1 },
      { tx: 115, tz: 72, variant: 1 }
    );
    salvageNodes.push(
      { tx: 46, tz: 96 },
      { tx: 97, tz: 46 },
      { tx: 30, tz: 72 },
      { tx: 113, tz: 72 },
      { tx: 72, tz: 30 },
      { tx: 72, tz: 113 }
    );
    roadGridLines = [24, 48, 96, 120];
    expansionHints.explicitBridges = [
      [34, 48, 46, 48, 1.5],
      [98, 96, 110, 96, 1.5],
    ];
    expansionHints.explicitStealthParks = [[34, 88], [109, 55], [55, 34], [88, 109], [72, 72]];
    expansionHints.explicitTransformers = [[48, 48], [96, 96], [48, 96], [96, 48], [72, 46], [72, 98]];
  } else if (id === 'nomad_badlands') {
    // Wave 2 Signature 4: Nomad Badlands (6P default, 3P supported) — Badlands mesas + cryo leaks + broad armor dunes
    theme = 'wasteland';
    baseHeight = 0.28;
    preserveRoadElevation = true;
    const pCount = reqPlayers || 6;
    spawns = computeRegularSpawns(pCount, 56, 150);

    for (let i = 0; i < N; i++) {
      biomes[i] = BIOME.DIRT;
      moisture[i] = 0.12;
    }
    paintRollingHills(heights, biomes, seed, { baseHeight: 0.30, amplitude: 0.48, frequency: 0.030, duneWeight: 0.55, duneAngle: 0.58 });

    // Badlands oasis channel & shallow fords in mid-outer sector
    paintWaterStream([[26, 92], [38, 72], [26, 52]], 2.5, 4.4, biomes, heights, moisture, walkGrid, buildGrid, seed + 71);
    paintWaterStream([[117, 52], [105, 72], [117, 92]], 2.5, 4.4, biomes, heights, moisture, walkGrid, buildGrid, seed + 73);
    paintFordCrossing(28, 72, 42, 72, 2.4, biomes, heights, moisture, walkGrid, buildGrid, -0.18);
    paintFordCrossing(101, 72, 115, 72, 2.4, biomes, heights, moisture, walkGrid, buildGrid, -0.18);
    paintFordCrossing(68, 30, 76, 30, 2.2, biomes, heights, moisture, walkGrid, buildGrid, -0.18);

    // Central high badlands mesa + 3 flanking terraced mesas (>= 1.8m) with smooth switchback ramps
    paintTerracedPlateau(72, 72, 13, 13, 2.25, biomes, heights, walkGrid, buildGrid, seed + 83, spawns);
    paintSwitchbackRamp([[54, 76], [56, 66], [62, 70]], 1.9, 0.35, 2.25, biomes, heights, walkGrid, buildGrid);
    paintSwitchbackRamp([[90, 68], [88, 78], [82, 74]], 1.9, 0.35, 2.25, biomes, heights, walkGrid, buildGrid);

    for (const deg of [30, 150, 270]) {
      const rad = (deg * Math.PI) / 180;
      const mx = Math.round(72 + Math.cos(rad) * 32);
      const mz = Math.round(72 + Math.sin(rad) * 32);
      paintTerracedPlateau(mx, mz, 9, 9, 2.05, biomes, heights, walkGrid, buildGrid, seed + deg, spawns);
      const rx0 = Math.round(72 + Math.cos(rad) * 44);
      const rz0 = Math.round(72 + Math.sin(rad) * 44);
      const rxMid = Math.round(rx0 - Math.sin(rad) * 6);
      const rzMid = Math.round(rz0 + Math.cos(rad) * 6);
      const rxTop = Math.round(72 + Math.cos(rad) * 36);
      const rzTop = Math.round(72 + Math.sin(rad) * 36);
      paintSwitchbackRamp([[rx0, rz0], [rxMid, rzMid], [rxTop, rzTop]], 1.8, 0.32, 2.05, biomes, heights, walkGrid, buildGrid);
    }

    // Broad outer armor ring road + spokes
    paintRingRoad(72, 72, 48, 1.15, 24, biomes, heights, walkGrid, buildGrid, null);
    paintSpawnSpokesAndRing(spawns, 1.1, biomes, heights, walkGrid, buildGrid, null, 0);

    for (let i = 0; i < 6; i++) {
      const rad = ((i * 60) * Math.PI) / 180;
      seepNodes.push({
        tx: clamp(Math.round(72 + Math.cos(rad) * 26), 10, MAP_SIZE - 11),
        tz: clamp(Math.round(72 + Math.sin(rad) * 26), 10, MAP_SIZE - 11),
        variant: i % 2 === 0 ? 2 : 1,
      });
      salvageNodes.push({
        tx: clamp(Math.round(72 + Math.cos(rad) * (i % 2 === 0 ? 46 : 36)), 12, MAP_SIZE - 13),
        tz: clamp(Math.round(72 + Math.sin(rad) * (i % 2 === 0 ? 46 : 36)), 12, MAP_SIZE - 13),
      });
    }
    roadGridLines = [26, 118];
    expansionHints.explicitCryoLeaks = [[50, 50], [93, 93], [50, 93], [93, 50], [72, 42]];
    expansionHints.explicitGeoVents = [[72, 72], [44, 72], [99, 72]];
  }

  const starterClusters = isLegacy2P
    ? [
      { tx: spawns[0].tx + 12, tz: spawns[0].tz - 12 },
      { tx: spawns[1].tx - 12, tz: spawns[1].tz + 12 },
    ]
    : computeStarterClusters(spawns);

  paintCityRoadGrid(biomes, heights, walkGrid, buildGrid, spawns, seepNodes, salvageNodes, starterClusters, roadGridLines, preserveRoadElevation);
  stampBaseZones(spawns, biomes, heights, walkGrid, buildGrid, moisture, baseHeight);

  for (let i = 0; i < salvageNodes.length; i++) {
    stampSalvagePad(salvageNodes[i], biomes, heights, walkGrid, buildGrid);
  }

  if (!isLegacy2P) {
    for (const c of starterClusters) {
      const ch = heights[c.tz * MAP_SIZE + c.tx];
      ensureCrystalPocketWalkable(c.tx, c.tz, 4.8, biomes, heights, walkGrid, buildGrid, spawns, ch > 0.25 ? ch : 0.16);
    }
    for (const node of seepNodes) {
      const pocketH = heights[node.tz * MAP_SIZE + node.tx] > -0.2 ? heights[node.tz * MAP_SIZE + node.tx] : 0.16;
      ensureCrystalPocketWalkable(node.tx, node.tz, 4.2, biomes, heights, walkGrid, buildGrid, spawns, pocketH);
    }
  }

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
    seedCluster(initialCrystals, used, map, c.tx, c.tz, 4.6, 1, 78, rng);
  }

  for (const node of seepNodes) {
    const rad = node.variant === 2 ? 5.2 : node.variant === 3 ? 4.6 : 4.5;
    const baseAmt = node.variant === 3 ? 88 : node.variant === 2 ? 84 : 74;
    seedCluster(initialCrystals, used, map, node.tx, node.tz, rad, node.variant, baseAmt, rng);
  }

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
  standard: 0.80,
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
  const waterLevel = ['dry', 'rivers', 'islands'].includes(procOpts.waterLevel)
    ? procOpts.waterLevel
    : 'rivers';
  const seed = normalizeSeed(procOpts.seed, 1337);
  const rng = new SeededRNG(seed);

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

  // Rotational spawn symmetry around center (72, 72)
  const baseAngles = { 2: 135, 3: 150, 4: 135, 6: 150 };
  const angleJitter = rng.range(-14, 14);
  const spawnRadius = players === 2 ? 64 : players === 4 ? 62 : 54;
  const spawns = computeRegularSpawns(players, spawnRadius, baseAngles[players] + angleJitter);

  const seepNodes = [];
  const salvageNodes = [];
  const initialCrystals = [];
  const props = [];

  // 1. Base elevation & moisture shaped by theme
  const baseHeight = theme === 'voltaic_caldera' ? 0.55 : theme === 'wasteland' ? 0.35 : 0.20;
  for (let tz = 0; tz < MAP_SIZE; tz++) {
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const idx = tz * MAP_SIZE + tx;
      const n = fbm2D(tx * 0.055, tz * 0.055, seed);
      const dCenter = Math.hypot(tx - 72, tz - 72);
      biomes[idx] = BIOME.DIRT;
      if (theme === 'voltaic_caldera') {
        heights[idx] = (n - 0.5) * 0.45 + smoothstep(24, 56, dCenter) * 0.72;
        moisture[idx] = clamp(0.46 * (1.0 - dCenter / 42.0), 0.12, 0.46);
      } else if (theme === 'acid_marsh') {
        heights[idx] = (n - 0.5) * 0.30;
        moisture[idx] = clamp(0.32 + (n - 0.5) * 0.30, 0.18, 0.56);
      } else if (theme === 'wasteland') {
        heights[idx] = (n - 0.5) * 0.65 + smoothstep(42, 68, dCenter) * 0.30;
        moisture[idx] = clamp(0.10 + n * 0.14, 0.08, 0.24);
      } else {
        // megacity
        heights[idx] = (n - 0.5) * 0.24;
        moisture[idx] = 0.12;
      }
    }
  }

  // 2. Water / Acid Seep coverage scaled by waterLevel (rotational symmetry)
  const orderedSpawns = [...spawns].sort((a, b) => Math.atan2(a.tz - 72, a.tx - 72) - Math.atan2(b.tz - 72, b.tx - 72));
  const midAngles = [];
  for (let i = 0; i < orderedSpawns.length; i++) {
    const a = orderedSpawns[i];
    const b = orderedSpawns[(i + 1) % orderedSpawns.length];
    let angA = Math.atan2(a.tz - 72, a.tx - 72);
    let angB = Math.atan2(b.tz - 72, b.tx - 72);
    if (angB <= angA) angB += Math.PI * 2;
    midAngles.push((angA + angB) * 0.5);
  }

  if (waterLevel === 'rivers') {
    const seepRad = theme === 'acid_marsh' ? 3.2 : 2.3;
    const marshRad = theme === 'acid_marsh' ? 8.2 : 5.6;
    for (let i = 0; i < midAngles.length; i++) {
      const ang = midAngles[i];
      const pts = [];
      for (let r = 0; r <= 68; r += 13) {
        const wob = r === 0 ? 0 : Math.sin(r * 0.13 + i * 2.1 + (seed % 11)) * 4.2;
        pts.push([
          clamp(Math.round(72 + Math.cos(ang) * r - Math.sin(ang) * wob), 3, MAP_SIZE - 4),
          clamp(Math.round(72 + Math.sin(ang) * r + Math.cos(ang) * wob), 3, MAP_SIZE - 4),
        ]);
      }
      paintSeepStream(pts, seepRad, marshRad, biomes, heights, moisture, walkGrid, buildGrid, seed + i * 31);
    }
  } else if (waterLevel === 'islands') {
    // Wide central acid basin + radiating channels isolating each spawn's island + central stronghold island
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const dCenter = Math.hypot(tx - 72, tz - 72);
        if (dCenter < 9.5 || dCenter > 37.0) continue;
        const idx = tz * MAP_SIZE + tx;
        const warp = (fbm2D(tx * 0.06, tz * 0.06, seed + 41) - 0.5) * 6.0;
        const dc = dCenter + warp;
        if (dc >= 13.5 && dc < 27.5) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.86;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dc >= 27.5 && dc < 33.0) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.22;
          moisture[idx] = clamp(1.0 - (dc - 27.5) / 6.0, 0.56, 0.96);
          buildGrid[idx] = 0;
        }
      }
    }
    for (let i = 0; i < midAngles.length; i++) {
      const ang = midAngles[i];
      const pts = [];
      for (let r = 20; r <= 70; r += 12) {
        const wob = Math.sin(r * 0.12 + i * 1.7) * 3.5;
        pts.push([
          clamp(Math.round(72 + Math.cos(ang) * r - Math.sin(ang) * wob), 3, MAP_SIZE - 4),
          clamp(Math.round(72 + Math.sin(ang) * r + Math.cos(ang) * wob), 3, MAP_SIZE - 4),
        ]);
      }
      paintSeepStream(pts, 4.0, 9.2, biomes, heights, moisture, walkGrid, buildGrid, seed + 101 + i * 19);
    }
    // Central contested island
    paintDisk(biomes, 72, 72, 13.0, BIOME.DIRT);
    paintDisk(heights, 72, 72, 13.0, 0.26);
    paintDisk(walkGrid, 72, 72, 13.0, 1);
    paintDisk(buildGrid, 72, 72, 13.0, 0);
  }

  // 3. Symmetrical cliff mesas shaped by theme
  const mesaCountPerSector = theme === 'wasteland' || theme === 'voltaic_caldera' ? 2 : 1;
  for (let i = 0; i < midAngles.length; i++) {
    const ang = midAngles[i];
    const rOuter = 54 + (i % 2) * 4;
    paintCliffMesa(
      72 + Math.cos(ang) * rOuter,
      72 + Math.sin(ang) * rOuter,
      theme === 'wasteland' ? 6.5 : 5.2,
      theme === 'voltaic_caldera' ? 2.6 : 2.2,
      biomes, heights, walkGrid, buildGrid, seed + i * 17, spawns
    );
    if (mesaCountPerSector > 1) {
      paintCliffMesa(
        72 + Math.cos(ang) * 36,
        72 + Math.sin(ang) * 36,
        4.2,
        2.4,
        biomes, heights, walkGrid, buildGrid, seed + 200 + i * 17, spawns
      );
    }
  }

  // 4. Guaranteed walkable 2-tile asphalt highway ring + radial spokes bridging every river/channel
  const roadH = waterLevel === 'islands' ? 0.26 : 0.16;
  const spokeHalfW = waterLevel === 'dry' ? 1.05 : 1.25;
  paintSpawnSpokesAndRing(spawns, spokeHalfW, biomes, heights, walkGrid, buildGrid, roadH, 2.4);
  paintRingRoad(72, 72, 32, 1.05, 24, biomes, heights, walkGrid, buildGrid, roadH);

  // 5. Symmetrical expansion seepNodes & Salvage Relays scaled by resources
  const voltaicRatio = theme === 'voltaic_caldera' ? 1.0 : 0.5;
  const innerRingR = waterLevel === 'islands' ? 10 : 18;
  const outerRingR = 46;
  const innerSlots = Math.max(2, players);
  for (let i = 0; i < innerSlots; i++) {
    const ang = midAngles[i % midAngles.length] + (i >= midAngles.length ? Math.PI / innerSlots : 0);
    seepNodes.push({
      tx: clamp(Math.round(72 + Math.cos(ang) * innerRingR), 10, MAP_SIZE - 11),
      tz: clamp(Math.round(72 + Math.sin(ang) * innerRingR), 10, MAP_SIZE - 11),
      variant: 2,
    });
  }
  const outerNodeSets = resources === 'abundant' ? 2 : 1;
  for (let sIdx = 0; sIdx < outerNodeSets; sIdx++) {
    const r = sIdx === 0 ? outerRingR : 32;
    const shift = sIdx === 0 ? 0 : 0.35;
    for (let i = 0; i < midAngles.length; i++) {
      const ang = midAngles[i] + shift;
      const isVoltaic = (sIdx > 0 && voltaicRatio >= 0.5) || (theme === 'voltaic_caldera' && i % 2 === 0);
      seepNodes.push({
        tx: clamp(Math.round(72 + Math.cos(ang) * r), 10, MAP_SIZE - 11),
        tz: clamp(Math.round(72 + Math.sin(ang) * r), 10, MAP_SIZE - 11),
        variant: isVoltaic ? 2 : 1,
      });
    }
  }

  const salvageCount = resSpec.salvageCount;
  const salvageR = waterLevel === 'islands' ? 34 : 30;
  for (let i = 0; i < salvageCount; i++) {
    const ang = (i / salvageCount) * Math.PI * 2 + (midAngles[0] || 0);
    salvageNodes.push({
      tx: clamp(Math.round(72 + Math.cos(ang) * salvageR), 12, MAP_SIZE - 13),
      tz: clamp(Math.round(72 + Math.sin(ang) * salvageR), 12, MAP_SIZE - 13),
    });
  }

  const starterClusters = computeStarterClusters(spawns);
  const procGridLines = theme === 'megacity' ? [22, 44, 66, 88, 110, 128] : [28, 58, 86, 116];

  paintCityRoadGrid(biomes, heights, walkGrid, buildGrid, spawns, seepNodes, salvageNodes, starterClusters, procGridLines);
  stampBaseZones(spawns, biomes, heights, walkGrid, buildGrid, moisture, baseHeight);

  for (let i = 0; i < salvageNodes.length; i++) {
    stampSalvagePad(salvageNodes[i], biomes, heights, walkGrid, buildGrid);
  }

  for (const c of starterClusters) {
    ensureCrystalPocketWalkable(c.tx, c.tz, 4.8, biomes, heights, walkGrid, buildGrid, spawns, 0.16);
  }
  for (const node of seepNodes) {
    ensureCrystalPocketWalkable(node.tx, node.tz, 4.2, biomes, heights, walkGrid, buildGrid, spawns, 0.16);
  }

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
    proceduralConfig: { players, theme, resources, urbanDensity, waterLevel, seed },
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

  const starterRad = clamp(4.4 * Math.sqrt(resSpec.crystalMult), 3.4, 5.6);
  const starterAmt = Math.round(clamp(76 * Math.pow(resSpec.crystalMult, 0.35), 52, 92));
  for (const c of starterClusters) {
    seedCluster(initialCrystals, used, map, c.tx, c.tz, starterRad, 1, starterAmt, rng);
  }

  for (const node of seepNodes) {
    const baseRad = node.variant === 2 ? 5.0 : 4.3;
    const rad = clamp(baseRad * Math.sqrt(resSpec.crystalMult), 3.2, 6.2);
    const baseAmt = Math.round(clamp((node.variant === 2 ? 84 : 74) * Math.pow(resSpec.crystalMult, 0.35), 50, 95));
    seedCluster(initialCrystals, used, map, node.tx, node.tz, rad, node.variant, baseAmt, rng);
  }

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
        const dr = lerp(PALETTE.terrain.dirt[0], PALETTE.terrain.dirtDark[0], t) + band * 0.45;
        const dg = lerp(PALETTE.terrain.dirt[1], PALETTE.terrain.dirtDark[1], t) + band * 0.38;
        const db = lerp(PALETTE.terrain.dirt[2], PALETTE.terrain.dirtDark[2], t) + band * 0.32;

        // Weathered dark-concrete / urban-slate cyberpunk pavement & plazas with slab variation
        const slabH = hash2D(tx >> 1, tz >> 1, map.seed + 911);
        const slabT = clamp(slabH * 0.62 + h * 0.38, 0, 1);
        const isBasaltCaldera = !LEGACY_2P_MAPS.has(map.id) && map.theme === 'voltaic_caldera';
        let pr = lerp(isBasaltCaldera ? 0.25 : 0.30, isBasaltCaldera ? 0.38 : 0.43, slabT) + band * 0.16;
        let pg = lerp(isBasaltCaldera ? 0.27 : 0.32, isBasaltCaldera ? 0.40 : 0.44, slabT) + band * 0.16;
        let pb = lerp(isBasaltCaldera ? 0.31 : 0.36, isBasaltCaldera ? 0.44 : 0.47, slabT) + band * 0.16;

        // Slightly lighter concrete sidewalk curb tone on tiles adjacent to asphalt boulevards
        if (hasAdjacentBiome(map.biomes, tx, tz, BIOME.ASPHALT, 1)) {
          pr = lerp(pr, 0.46, 0.68);
          pg = lerp(pg, 0.47, 0.68);
          pb = lerp(pb, 0.50, 0.68);
        }

        // Smooth blend to organic rust-terracotta soil near MARSH/SEEP or high moisture > 0.45
        const nearOrganic =
          hasAdjacentBiome(map.biomes, tx, tz, BIOME.MARSH, 2) ||
          hasAdjacentBiome(map.biomes, tx, tz, BIOME.SEEP, 3);
        const moistBlend = moist > 0.45 ? smoothstep(0.45, 0.65, moist) : 0.0;
        const themeWarmth = (map.isProcedural && map.theme === 'wasteland') ? 0.42 : 0.0;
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
      } else if (biome === BIOME.WATER) {
        // Rich deep teal-blue coastal bay & canal water
        const wave = fbm2D(tx * 0.14, tz * 0.14, map.seed + 409);
        r = lerp(0.04, 0.10, wave) + band * 0.16;
        g = lerp(0.24, 0.42, wave) + band * 0.22;
        b = lerp(0.38, 0.56, wave) + band * 0.26;
        eg = 0.03 * wave;
        eb = 0.08 * wave;
      } else if (biome === BIOME.FORD) {
        // Shallow turquoise-slate crossing bed
        const ripple = fbm2D(tx * 0.22, tz * 0.22, map.seed + 521);
        r = lerp(0.22, 0.33, ripple) + band * 0.20;
        g = lerp(0.45, 0.56, ripple) + band * 0.22;
        b = lerp(0.48, 0.58, ripple) + band * 0.22;
        eb = 0.03;
      } else if (biome === BIOME.RAMP) {
        // Grooved driveable switchback ramp surface
        const tread = ((tx + tz) % 2 === 0) ? 0.025 : -0.015;
        r = 0.42 + band * 0.20 + tread;
        g = 0.44 + band * 0.20 + tread;
        b = 0.48 + band * 0.20 + tread;
      } else {
        r = PALETTE.terrain.cliff[0] + band * 0.4;
        g = PALETTE.terrain.cliff[1] + band * 0.35;
        b = PALETTE.terrain.cliff[2] + band * 0.35;
      }

      tileR[idx] = clamp(r, 0, 1);
      tileG[idx] = clamp(g, 0, 1);
      tileB[idx] = clamp(b, 0, 1);
      tileEmissive[idx] = Math.max(er, eg, eb);
      tileSpec[idx] = biome === BIOME.WATER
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
      const matScale = biome === BIOME.CONCRETE ? 0.60 : 1.0;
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
        const rimPeak = clamp(clampedDepth * 0.30, 0.26, 0.44) * matScale;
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
  const coreBlend = smoothstep(0.30, 0.82, d);
  // Deep charcoal soot (0.09, 0.08, 0.09) in crater cavity, scorched rusty umber rim (0.26, 0.20, 0.17) on upturned lip
  const scR = lerp(0.26, 0.09, coreBlend);
  const scG = lerp(0.20, 0.08, coreBlend);
  const scB = lerp(0.17, 0.09, coreBlend);
  const charAmt = clamp(Math.max(rimBlend * 0.84, coreBlend * 0.96), 0, 0.96);
  return [
    lerp(baseR, scR, charAmt),
    lerp(baseG, scG, charAmt),
    lerp(baseB, scB, charAmt),
  ];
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

  const cw = (x1 - x0) + 2;
  const ch = (z1 - z0) + 2;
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
    return clamp(dMax * 0.60 + dAvg * 0.40, 0, 1);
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
    const matScale = map.biomes && map.biomes[tIdx] === BIOME.CONCRETE ? 0.60 : 1.0;

    if (rawDelta < -0.02 || depth >= 0.36) {
      // Deep dramatic sunken blast bowl (up to -1.55 world units below original ground)
      const desiredDrop = clamp(Math.max(-rawDelta, depth * 1.48 * matScale), 0, 1.55);
      return baseH - desiredDrop;
    }

    const maxNear = sampleMaxNeighborDepth(gx, gz);
    if (rawDelta > 0.004 || (maxNear > 0.30 && depth < 0.36)) {
      // Raised upturned dirt/asphalt rim lip (+0.26..0.44 units) framing the blast cavity
      const rimStrength = rawDelta > 0.004
        ? clamp(rawDelta / 0.12, 0.62, 1.0)
        : smoothstep(0.30, 0.80, maxNear) * (1.0 - smoothstep(0.14, 0.36, depth));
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
      const isDeformed = depth > 0.01 || (baseCornerHeights && Math.abs(cSculptH[localIdx] - baseCornerHeights[cIdx]) > 0.04);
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
