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

function paintRect(arr, x0, z0, x1, z1, val) {
  const minX = Math.max(0, x0);
  const maxX = Math.min(MAP_SIZE - 1, x1);
  const minZ = Math.max(0, z0);
  const maxZ = Math.min(MAP_SIZE - 1, z1);
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      arr[tz * MAP_SIZE + tx] = val;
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
    // Base organic dirt terrain with gentle hills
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
          moisture[idx] = 0.1;
        }
      }
    }

    // Two wide asphalt ford crossings over the river + flank dirt passes
    const fords = [
      [23, 27, 33, 21],
      [47, 59, 57, 53],
    ];
    for (const [ax, az, bx, bz] of fords) {
      for (let tz = 0; tz < MAP_SIZE; tz++) {
        for (let tx = 0; tx < MAP_SIZE; tx++) {
          const d = distToSegment(tx, tz, ax, az, bx, bz);
          if (d <= 2.4) {
            const idx = tz * MAP_SIZE + tx;
            biomes[idx] = BIOME.ASPHALT;
            heights[idx] = 0.05;
            walkGrid[idx] = 1;
            buildGrid[idx] = 0;
          }
        }
      }
    }

    // Center crossing around (40,40)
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

    // SW & NE concrete base plateaus with cliff rims and generous ramps
    const plateaus = [
      { x0: 4, z0: 56, x1: 23, z1: 75, rampA: [12, 55, 16, 51], rampB: [24, 65, 29, 65] },
      { x0: 56, z0: 4, x1: 75, z1: 23, rampA: [63, 24, 67, 28], rampB: [50, 14, 55, 14] },
    ];

    for (const p of plateaus) {
      // Cliff ring 2 tiles thick around plateau
      for (let tz = p.z0 - 2; tz <= p.z1 + 2; tz++) {
        for (let tx = p.x0 - 2; tx <= p.x1 + 2; tx++) {
          if (tx < 0 || tx >= MAP_SIZE || tz < 0 || tz >= MAP_SIZE) continue;
          const idx = tz * MAP_SIZE + tx;
          const inside = tx >= p.x0 && tx <= p.x1 && tz >= p.z0 && tz <= p.z1;
          if (inside) {
            biomes[idx] = BIOME.CONCRETE;
            heights[idx] = 2.0;
            walkGrid[idx] = 1;
            buildGrid[idx] = 1;
            moisture[idx] = 0.08;
          } else {
            biomes[idx] = BIOME.CLIFF;
            heights[idx] = 0.9;
            walkGrid[idx] = 0;
            buildGrid[idx] = 0;
          }
        }
      }

      // Carve two wide concrete/asphalt ramps per plateau
      for (const [ax, az, bx, bz] of [p.rampA, p.rampB]) {
        for (let tz = 0; tz < MAP_SIZE; tz++) {
          for (let tx = 0; tx < MAP_SIZE; tx++) {
            const d = distToSegment(tx, tz, ax, az, bx, bz);
            if (d <= 2.3) {
              const idx = tz * MAP_SIZE + tx;
              const tProj = clamp(((tx - ax) * (bx - ax) + (tz - az) * (bz - az)) / (Math.hypot(bx - ax, bz - az) ** 2 || 1), 0, 1);
              biomes[idx] = BIOME.ASPHALT;
              heights[idx] = lerp(2.0, 0.0, tProj);
              walkGrid[idx] = 1;
              buildGrid[idx] = 0;
            }
          }
        }
      }
    }

    // Decorative tactical rocky outcrops along far flanks (preserving wide routes)
    const rockRidges = [[7, 36, 3.0], [72, 43, 3.0], [36, 72, 2.8], [43, 7, 2.8]];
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
          moisture[idx] = clamp(0.6 - (dDiag - 11.5) * 0.04, 0.1, 0.6);
        }
      }
    }

    // Flat SW & NE concrete base sectors
    paintRect(biomes, 3, 55, 24, 76, BIOME.CONCRETE);
    paintRect(heights, 3, 55, 24, 76, 0.25);
    paintRect(walkGrid, 3, 55, 24, 76, 1);
    paintRect(buildGrid, 3, 55, 24, 76, 1);

    paintRect(biomes, 55, 3, 76, 24, BIOME.CONCRETE);
    paintRect(heights, 55, 3, 76, 24, 0.25);
    paintRect(walkGrid, 55, 3, 76, 24, 1);
    paintRect(buildGrid, 55, 3, 76, 24, 1);

    // Central Voltaic island
    paintDisk(biomes, 40, 40, 8.5, BIOME.DIRT);
    paintDisk(heights, 40, 40, 8.5, 0.2);
    paintDisk(walkGrid, 40, 40, 8.5, 1);
    paintDisk(buildGrid, 40, 40, 8.5, 0);

    // Three wide asphalt highway causeways across the chasm
    const bridges = [
      [18, 61, 61, 18], // Central highway
      [14, 28, 28, 14], // NW bridge
      [51, 65, 65, 51], // SE bridge
      [14, 55, 14, 28], // West feeder road
      [65, 51, 65, 24], // East feeder road
      [24, 65, 51, 65], // South feeder road
      [28, 14, 55, 14], // North feeder road
    ];
    for (const [ax, az, bx, bz] of bridges) {
      for (let tz = 0; tz < MAP_SIZE; tz++) {
        for (let tx = 0; tx < MAP_SIZE; tx++) {
          if (distToSegment(tx, tz, ax, az, bx, bz) <= 2.6) {
            const idx = tz * MAP_SIZE + tx;
            biomes[idx] = BIOME.ASPHALT;
            heights[idx] = 0.25;
            walkGrid[idx] = 1;
            buildGrid[idx] = 0;
          }
        }
      }
    }

    seepNodes.push(
      { tx: 37, tz: 37, variant: 2 },
      { tx: 43, tz: 43, variant: 2 },
      { tx: 22, tz: 46, variant: 1 },
      { tx: 57, tz: 33, variant: 1 },
      { tx: 19, tz: 21, variant: 1 },
      { tx: 60, tz: 58, variant: 1 }
    );
  } else {
    // 'caldera' — Twin Seep Caldera: open bowl with massive central Voltaic crater & 4 Viridian blooms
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
          moisture[idx] = clamp(0.45 * (1.0 - (dCenter - 11.5) / 14.0), 0.1, 0.45);
        }
      }
    }

    // Flat SW & NE concrete bases
    paintRect(biomes, 4, 56, 24, 75, BIOME.CONCRETE);
    paintRect(heights, 4, 56, 24, 75, 0.45);
    paintRect(walkGrid, 4, 56, 24, 75, 1);
    paintRect(buildGrid, 4, 56, 24, 75, 1);

    paintRect(biomes, 56, 4, 75, 24, BIOME.CONCRETE);
    paintRect(heights, 56, 4, 75, 24, 0.45);
    paintRect(walkGrid, 56, 4, 75, 24, 1);
    paintRect(buildGrid, 56, 4, 75, 24, 1);

    // Outer rocky rim cliffs in far NW and SE corners
    paintDisk(biomes, 7, 7, 5.5, BIOME.CLIFF);
    paintDisk(heights, 7, 7, 5.5, 2.3);
    paintDisk(walkGrid, 7, 7, 5.5, 0);
    paintDisk(buildGrid, 7, 7, 5.5, 0);

    paintDisk(biomes, 72, 72, 5.5, BIOME.CLIFF);
    paintDisk(heights, 72, 72, 5.5, 2.3);
    paintDisk(walkGrid, 72, 72, 5.5, 0);
    paintDisk(buildGrid, 72, 72, 5.5, 0);

    seepNodes.push(
      { tx: 37, tz: 40, variant: 2 },
      { tx: 43, tz: 40, variant: 2 },
      { tx: 21, tz: 21, variant: 1 },
      { tx: 58, tz: 58, variant: 1 },
      { tx: 28, tz: 52, variant: 1 },
      { tx: 51, tz: 27, variant: 1 }
    );
  }

  // Ensure spawns and immediate base surroundings are strictly flat, walkable, buildable concrete
  for (const s of spawns) {
    const baseH = heights[s.tz * MAP_SIZE + s.tx];
    for (let tz = s.tz - 6; tz <= s.tz + 6; tz++) {
      for (let tx = s.tx - 6; tx <= s.tx + 6; tx++) {
        if (tx >= 0 && tx < MAP_SIZE && tz >= 0 && tz < MAP_SIZE) {
          const idx = tz * MAP_SIZE + tx;
          biomes[idx] = BIOME.CONCRETE;
          heights[idx] = baseH;
          walkGrid[idx] = 1;
          buildGrid[idx] = 1;
        }
      }
    }
  }

  // Keep map outer 1-tile border impassable cliff/boundary? Wait: keeping border walkable or slightly blocked avoids edge clipping,
  // let's leave border walkable inside 0..79 or clamp unit positions inside [1, WORLD_SIZE - 1].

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

  // Seed initial crystal clusters: starter fields near both bases + rich valley/crater fields
  const used = new Set();
  // Starter Viridian near Team 0 SW & Team 1 NE
  if (id === 'rustbasin') {
    seedCluster(initialCrystals, used, map, 29, 60, 4.2, 1, 78, rng);
    seedCluster(initialCrystals, used, map, 50, 19, 4.2, 1, 78, rng);
  } else if (id === 'bridgehead') {
    seedCluster(initialCrystals, used, map, 25, 48, 4.0, 1, 78, rng);
    seedCluster(initialCrystals, used, map, 54, 31, 4.0, 1, 78, rng);
  } else {
    seedCluster(initialCrystals, used, map, 27, 55, 4.2, 1, 78, rng);
    seedCluster(initialCrystals, used, map, 52, 24, 4.2, 1, 78, rng);
  }

  // Seep-node blooms
  for (const node of seepNodes) {
    const rad = node.variant === 2 ? 4.8 : 4.2;
    const baseAmt = node.variant === 2 ? 82 : 74;
    seedCluster(initialCrystals, used, map, node.tx, node.tz, rad, node.variant, baseAmt, rng);
  }

  // Scatter decorative props (olive trees, industrial ruins, billboards, crates) away from spawns & roads
  const propTypes = ['ruin', 'tree', 'billboard', 'crate'];
  for (let i = 0; i < 95; i++) {
    const tx = rng.int(2, MAP_SIZE - 3);
    const tz = rng.int(2, MAP_SIZE - 3);
    const idx = tz * MAP_SIZE + tx;
    const b = biomes[idx];
    if (b === BIOME.CONCRETE || b === BIOME.ASPHALT || b === BIOME.SEEP) continue;
    if (used.has(idx)) continue;
    // Stay away from spawns
    if (Math.hypot(tx - spawns[0].tx, tz - spawns[0].tz) < 15) continue;
    if (Math.hypot(tx - spawns[1].tx, tz - spawns[1].tz) < 15) continue;
    // Prefer ruins on cliffs, trees near marsh, ruins/billboards/crates on dirt
    let type;
    if (b === BIOME.CLIFF) type = 'ruin';
    else if (b === BIOME.MARSH) type = rng.next() < 0.78 ? 'tree' : 'crate';
    else type = propTypes[rng.int(0, propTypes.length - 1)];

    // Only place non-blocking props on edge/cliff/marsh or keep dirt props sparse
    if (b === BIOME.DIRT && rng.next() < 0.45) continue;

    const { x, z } = map.tileToWorld(tx, tz);
    const wx = x + rng.range(-0.4, 0.4);
    const wz = z + rng.range(-0.4, 0.4);
    const wy = map.getHeightAtWorld(wx, wz);
    props.push({
      type,
      x: wx,
      y: wy,
      z: wz,
      yaw: rng.range(0, Math.PI * 2),
      scale: rng.range(0.75, 1.35),
    });
  }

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

      // Quad normal from diagonals (v0->v2) x (v3->v1)
      // Wait: v0->v3 is +Z, v0->v1 is +X, (+Z) x (+X) = +Y.
      // Diagonal v0->v2 = (+X, dy02, +Z), v1->v3 = (-X, dy13, +Z) -> (v1->v3) x (v0->v2) -> (-X,+Z) x (+X,+Z) = +2Y!
      const d1x = x0 - x1; // -TILE_SIZE
      const d1y = y3 - y1;
      const d1z = z1 - z0; // +TILE_SIZE
      const d2x = x1 - x0; // +TILE_SIZE
      const d2y = y2 - y0;
      const d2z = z1 - z0; // +TILE_SIZE
      let nx = d1y * d2z - d1z * d2y;
      let ny = d1z * d2x - d1x * d2z;
      let nz = d1x * d2y - d1y * d2x;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;

      // Comic shading variation using deterministic tile hash & biome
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
        // CLIFF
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
