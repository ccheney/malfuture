/**
 * 14-float Terrain Mesh Builder, corner height smoothing, and dynamic crater sculpting/deformation.
 */

import { createFaultSampler } from './fault.js';
import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, lerp, smoothstep } from '../../engine/math.js';
import { PALETTE, SOLARPUNK_TERRAIN_PALETTE, hexToRgb, isSolarpunkMap, type RGB } from '../../assets/palette.js';
import {
  BIOME,
  TERRAIN_VERTEX_STRIDE,
  LEGACY_2P_MAPS,
  hash2D,
  fbm2D,
  createBiomeAdjacency,
  type CraterBounds,
  type FlattenCraterBounds,
  type GameMapLike,
} from './constants.js';

export interface ThemeGroundColors {
  hasThemeGround: boolean;
  primary: RGB;
  dark: RGB;
  highlight: RGB;
}

function parseGroundHex(hex: unknown, fallback: RGB): RGB {
  if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return fallback;
  return hexToRgb(hex);
}

/**
 * Resolve the 3-color ground palette (`[primary, dark, highlight]`) from `map.mapTheme.ground`,
 * falling back to `PALETTE.terrain` when a test or caller supplies a map without `mapTheme`.
 */
export function resolveThemeGroundColors(
  map: { mapTheme?: { ground?: readonly (string | undefined)[] } } | null | undefined
): ThemeGroundColors {
  const ground = map?.mapTheme?.ground;
  const hasThemeGround =
    Array.isArray(ground) && ground.length >= 2 && typeof ground[0] === 'string' && typeof ground[1] === 'string';
  if (!hasThemeGround) {
    return {
      hasThemeGround: false,
      primary: PALETTE.terrain.dirt,
      dark: PALETTE.terrain.dirtDark,
      highlight: PALETTE.terrain.sandstone,
    };
  }
  const primary = parseGroundHex(ground[0], PALETTE.terrain.dirt);
  const dark = parseGroundHex(ground[1], PALETTE.terrain.dirtDark);
  const highlight = parseGroundHex(ground[2], primary);
  return { hasThemeGround: true, primary, dark, highlight };
}

function sampleCornerMatScale(biomes: Uint8Array | undefined, gx: number, gz: number): number {
  if (!biomes) return 1.0;
  let sum = 0;
  let count = 0;
  for (let dz = -1; dz <= 0; dz++) {
    const tz = gz + dz;
    if (tz < 0 || tz >= MAP_SIZE) continue;
    const row = tz * MAP_SIZE;
    for (let dx = -1; dx <= 0; dx++) {
      const tx = gx + dx;
      if (tx < 0 || tx >= MAP_SIZE) continue;
      sum += biomes[row + tx] === BIOME.CONCRETE ? 0.6 : 1.0;
      count++;
    }
  }
  return count > 0 ? sum / count : 1.0;
}

export function buildCornerHeights(heights: Float32Array): Float32Array {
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

/**
 * Recompute the corner heights (and the crater baseline) around tiles whose height changed after
 * `buildCornerHeights` ran, with the same 4-tile average.
 */
export function refreshCornerHeightsAround(
  map: { heights: Float32Array; cornerHeights: Float32Array; baseCornerHeights: Float32Array },
  tiles: readonly number[]
): void {
  const stride = MAP_SIZE + 1;
  const done = new Set<number>();
  for (const idx of tiles) {
    const tx = idx % MAP_SIZE;
    const tz = (idx - tx) / MAP_SIZE;
    for (let gz = tz; gz <= tz + 1; gz++) {
      for (let gx = tx; gx <= tx + 1; gx++) {
        const c = gz * stride + gx;
        if (done.has(c)) continue;
        done.add(c);
        let sum = 0;
        let count = 0;
        for (let dz = -1; dz <= 0; dz++) {
          for (let dx = -1; dx <= 0; dx++) {
            const x = gx + dx;
            const z = gz + dz;
            if (x >= 0 && x < MAP_SIZE && z >= 0 && z < MAP_SIZE) {
              sum += map.heights[z * MAP_SIZE + x];
              count++;
            }
          }
        }
        const h = count > 0 ? sum / count : 0;
        map.cornerHeights[c] = h;
        map.baseCornerHeights[c] = h;
      }
    }
  }
}

/**
 * Builds the 192x192 terrain mesh in exact 14-float vertex stride matching gl.js & shaders.js:
 * [x, y, z, nx, ny, nz, u, v, r, g, b, emissive, specHatch, factionMask]
 */
export function buildTerrainMesh(map: GameMapLike): { vertices: Float32Array; indices: Uint32Array } {
  const N = MAP_SIZE * MAP_SIZE;
  const vertices = new Float32Array(N * 4 * TERRAIN_VERTEX_STRIDE);
  const indices = new Uint32Array(N * 6);
  const stride = MAP_SIZE + 1;

  let vOffset = 0;
  let iOffset = 0;
  let vertBase = 0;

  // Precompute tile colors & corner-blended vertices so biome boundaries transition organically
  const isSolarpunk = isSolarpunkMap(map);
  const groundColors = resolveThemeGroundColors(map);
  const hasBiomeNear = createBiomeAdjacency(map.biomes);
  const tileR = new Float32Array(N);
  const tileG = new Float32Array(N);
  const tileB = new Float32Array(N);
  const tileEmissive = new Float32Array(N);
  const tileSpec = new Float32Array(N);

  // Subtle wheel-rut tint mask along non-paving worldGraph 'track' links (render-only, never alters walkGrid/buildGrid)
  const trackRutMask = new Uint8Array(N);
  const wgLinks = map.worldGraph?.links;
  if (Array.isArray(wgLinks)) {
    for (let li = 0; li < wgLinks.length; li++) {
      const link = wgLinks[li];
      if (link.cls !== 'track' || link.path.length < 2) continue;
      for (let s = 0; s < link.path.length - 1; s++) {
        const [ax, az] = link.path[s];
        const [bx, bz] = link.path[s + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const lenSq = dx * dx + dz * dz;
        if (lenSq < 1e-4) continue;
        const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - 1));
        const x1 = Math.min(MAP_SIZE - 1, Math.ceil(Math.max(ax, bx) + 1));
        const z0 = Math.max(0, Math.floor(Math.min(az, bz) - 1));
        const z1 = Math.min(MAP_SIZE - 1, Math.ceil(Math.max(az, bz) + 1));
        for (let tz = z0; tz <= z1; tz++) {
          for (let tx = x0; tx <= x1; tx++) {
            const t = clamp(((tx - ax) * dx + (tz - az) * dz) / lenSq, 0, 1);
            const distSq = (tx - (ax + dx * t)) ** 2 + (tz - (az + dz * t)) ** 2;
            if (distSq <= 0.72) {
              trackRutMask[tz * MAP_SIZE + tx] = 1;
            }
          }
        }
      }
    }
  }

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
        const dr = lerp(groundColors.primary[0], groundColors.dark[0], t) + band * 0.42;
        const dg = lerp(groundColors.primary[1], groundColors.dark[1], t) + band * 0.36;
        const db = lerp(groundColors.primary[2], groundColors.dark[2], t) + band * 0.32;

        // Theme-authored 3-color ground blend along broad erosion bands and elevation
        const wash = fbm2D(tx * 0.071 + tz * 0.034, tz * 0.068 - tx * 0.025, map.seed + 911);
        const tone = clamp(0.5 + (wash - 0.5) * 1.24 + (h - 0.5) * 0.15, 0, 1);
        let pr: number, pg: number, pb: number;
        if (groundColors.hasThemeGround) {
          const elevT = clamp(((map.heights[idx] ?? 0) - 0.35) * 0.14, 0, 0.24);
          const baseR =
            tone < 0.5
              ? lerp(groundColors.dark[0], groundColors.primary[0], tone * 2)
              : lerp(groundColors.primary[0], groundColors.highlight[0], (tone - 0.5) * 2);
          const baseG =
            tone < 0.5
              ? lerp(groundColors.dark[1], groundColors.primary[1], tone * 2)
              : lerp(groundColors.primary[1], groundColors.highlight[1], (tone - 0.5) * 2);
          const baseB =
            tone < 0.5
              ? lerp(groundColors.dark[2], groundColors.primary[2], tone * 2)
              : lerp(groundColors.primary[2], groundColors.highlight[2], (tone - 0.5) * 2);
          pr = lerp(baseR, groundColors.highlight[0], elevT) + band * 0.24;
          pg = lerp(baseG, groundColors.highlight[1], elevT) + band * 0.24;
          pb = lerp(baseB, groundColors.highlight[2], elevT) + band * 0.24;
        } else {
          const isBasaltCaldera = !LEGACY_2P_MAPS.has(map.id) && map.theme === 'voltaic_caldera';
          pr = lerp(isBasaltCaldera ? 0.25 : 0.3, isBasaltCaldera ? 0.38 : 0.43, tone) + band * 0.16;
          pg = lerp(isBasaltCaldera ? 0.27 : 0.32, isBasaltCaldera ? 0.4 : 0.44, tone) + band * 0.16;
          pb = lerp(isBasaltCaldera ? 0.31 : 0.36, isBasaltCaldera ? 0.44 : 0.47, tone) + band * 0.16;
        }

        // Slightly lighter concrete sidewalk curb tone on tiles adjacent to asphalt boulevards
        if (hasBiomeNear(tx, tz, BIOME.ASPHALT, 1)) {
          if (isSolarpunk) {
            const curbR = lerp(groundColors.highlight[0], SOLARPUNK_TERRAIN_PALETTE.asphaltLight[0], 0.55);
            const curbG = lerp(groundColors.highlight[1], SOLARPUNK_TERRAIN_PALETTE.asphaltLight[1], 0.55);
            const curbB = lerp(groundColors.highlight[2], SOLARPUNK_TERRAIN_PALETTE.asphaltLight[2], 0.55);
            pr = lerp(pr, curbR, 0.52);
            pg = lerp(pg, curbG, 0.52);
            pb = lerp(pb, curbB, 0.52);
          } else {
            const curbR = groundColors.hasThemeGround ? lerp(groundColors.highlight[0], 0.46, 0.45) : 0.46;
            const curbG = groundColors.hasThemeGround ? lerp(groundColors.highlight[1], 0.47, 0.45) : 0.47;
            const curbB = groundColors.hasThemeGround ? lerp(groundColors.highlight[2], 0.5, 0.45) : 0.5;
            pr = lerp(pr, curbR, 0.55);
            pg = lerp(pg, curbG, 0.55);
            pb = lerp(pb, curbB, 0.55);
          }
        }

        // Smooth blend to organic damp soil near MARSH/SEEP or high moisture > 0.45
        const nearOrganic = hasBiomeNear(tx, tz, BIOME.MARSH, 2) || hasBiomeNear(tx, tz, BIOME.SEEP, 3);
        const moistBlend = moist > 0.45 ? smoothstep(0.45, 0.65, moist) : 0.0;
        const themeWarmth = map.isProcedural && map.theme === 'wasteland' ? 0.42 : 0.0;
        const organicBlend = Math.max(nearOrganic ? Math.max(moistBlend, 0.72) : moistBlend, themeWarmth);

        r = lerp(pr, dr, organicBlend);
        g = lerp(pg, dg, organicBlend);
        b = lerp(pb, db, organicBlend);
      } else if (biome === BIOME.CONCRETE) {
        if (isSolarpunk) {
          // Sunlit travertine tilework (#c8bfa8 -> #d8d0bc)
          const t = clamp(h * 0.65 + (hash2D(tx >> 1, tz >> 1, map.seed + 313) - 0.5) * 0.25, 0, 1);
          r = lerp(SOLARPUNK_TERRAIN_PALETTE.concrete[0], SOLARPUNK_TERRAIN_PALETTE.concreteLight[0], t) + band * 0.16;
          g = lerp(SOLARPUNK_TERRAIN_PALETTE.concrete[1], SOLARPUNK_TERRAIN_PALETTE.concreteLight[1], t) + band * 0.16;
          b = lerp(SOLARPUNK_TERRAIN_PALETTE.concrete[2], SOLARPUNK_TERRAIN_PALETTE.concreteLight[2], t) + band * 0.15;
        } else {
          const t = h * 0.35;
          r = lerp(PALETTE.terrain.concrete[0], PALETTE.terrain.concreteLight[0], t) + band * 0.22;
          g = lerp(PALETTE.terrain.concrete[1], PALETTE.terrain.concreteLight[1], t) + band * 0.22;
          b = lerp(PALETTE.terrain.concrete[2], PALETTE.terrain.concreteLight[2], t) + band * 0.22;
        }
      } else if (biome === BIOME.ASPHALT) {
        if (isSolarpunk) {
          // Pale permeable sandstone-cobble promenades (#a89d86 with subtle stone variation)
          const stoneT = clamp(h * 0.55 + ((tx + tz) % 3 === 0 ? 0.18 : 0.0), 0, 1);
          r =
            lerp(SOLARPUNK_TERRAIN_PALETTE.asphalt[0], SOLARPUNK_TERRAIN_PALETTE.asphaltLight[0], stoneT) + band * 0.14;
          g =
            lerp(SOLARPUNK_TERRAIN_PALETTE.asphalt[1], SOLARPUNK_TERRAIN_PALETTE.asphaltLight[1], stoneT) + band * 0.14;
          b =
            lerp(SOLARPUNK_TERRAIN_PALETTE.asphalt[2], SOLARPUNK_TERRAIN_PALETTE.asphaltLight[2], stoneT) + band * 0.12;
        } else {
          const stripe = (tx + tz) % 6 === 0 && h > 0.72 ? 0.035 : 0.0;
          r = PALETTE.terrain.asphalt[0] + band * 0.25 + stripe;
          g = PALETTE.terrain.asphalt[1] + band * 0.25 + stripe;
          b = PALETTE.terrain.asphalt[2] + band * 0.25 + stripe * 0.7;
        }
      } else if (biome === BIOME.MARSH) {
        if (isSolarpunk) {
          // Clean lush terraced rain-garden & clover-moss (#467255 -> #5e8a5c)
          const mT = clamp(h * 0.58 + moist * 0.32, 0, 1);
          r = lerp(SOLARPUNK_TERRAIN_PALETTE.marsh[0], SOLARPUNK_TERRAIN_PALETTE.marshHighlight[0], mT) + band * 0.18;
          g = lerp(SOLARPUNK_TERRAIN_PALETTE.marsh[1], SOLARPUNK_TERRAIN_PALETTE.marshHighlight[1], mT) + band * 0.22;
          b = lerp(SOLARPUNK_TERRAIN_PALETTE.marsh[2], SOLARPUNK_TERRAIN_PALETTE.marshHighlight[2], mT) + band * 0.16;
        } else {
          r = PALETTE.terrain.marsh[0] + band * 0.32;
          g = PALETTE.terrain.marsh[1] + band * 0.48 + moist * 0.04;
          b = PALETTE.terrain.marsh[2] + band * 0.32;
          if (moist > 0.78) {
            eg = 0.08 * moist;
            er = 0.03 * moist;
          }
        }
      } else if (biome === BIOME.SEEP) {
        if (isSolarpunk) {
          const wave = fbm2D(tx * 0.16, tz * 0.16, map.seed + 409);
          r = lerp(SOLARPUNK_TERRAIN_PALETTE.waterMid[0], SOLARPUNK_TERRAIN_PALETTE.waterCrest[0], wave);
          g = lerp(SOLARPUNK_TERRAIN_PALETTE.waterMid[1], SOLARPUNK_TERRAIN_PALETTE.waterCrest[1], wave);
          b = lerp(SOLARPUNK_TERRAIN_PALETTE.waterMid[2], SOLARPUNK_TERRAIN_PALETTE.waterCrest[2], wave);
          eg = 0.06 * wave;
          eb = 0.08 * wave;
        } else {
          r = PALETTE.terrain.seep[0];
          g = PALETTE.terrain.seep[1];
          b = PALETTE.terrain.seep[2];
          er = 0.25;
          eg = 0.75 + band * 0.3;
          eb = 0.18;
        }
      } else if (biome === BIOME.WATER) {
        const wave = fbm2D(tx * 0.14, tz * 0.14, map.seed + 409);
        if (isSolarpunk) {
          // Bright clear turquoise freshwater canal water matching ref01_daylight_overview
          const midT = clamp(wave * 1.15, 0, 1);
          const crestT = smoothstep(0.62, 0.92, wave);
          r =
            lerp(
              lerp(SOLARPUNK_TERRAIN_PALETTE.waterDeep[0], SOLARPUNK_TERRAIN_PALETTE.waterMid[0], midT),
              SOLARPUNK_TERRAIN_PALETTE.waterCrest[0],
              crestT * 0.65
            ) +
            band * 0.12;
          g =
            lerp(
              lerp(SOLARPUNK_TERRAIN_PALETTE.waterDeep[1], SOLARPUNK_TERRAIN_PALETTE.waterMid[1], midT),
              SOLARPUNK_TERRAIN_PALETTE.waterCrest[1],
              crestT * 0.65
            ) +
            band * 0.16;
          b =
            lerp(
              lerp(SOLARPUNK_TERRAIN_PALETTE.waterDeep[2], SOLARPUNK_TERRAIN_PALETTE.waterMid[2], midT),
              SOLARPUNK_TERRAIN_PALETTE.waterCrest[2],
              crestT * 0.65
            ) +
            band * 0.18;
          eg = 0.05 * wave;
          eb = 0.07 * wave;
        } else {
          // Rich deep teal-blue coastal bay & canal water
          r = lerp(0.04, 0.1, wave) + band * 0.16;
          g = lerp(0.24, 0.42, wave) + band * 0.22;
          b = lerp(0.38, 0.56, wave) + band * 0.26;
          eg = 0.03 * wave;
          eb = 0.08 * wave;
        }
      } else if (biome === BIOME.FORD) {
        const ripple = fbm2D(tx * 0.22, tz * 0.22, map.seed + 521);
        if (isSolarpunk) {
          // Translucent sunlit turquoise-mint over warm limestone pebbles
          const pebbleT = clamp(ripple * 0.55 + h * 0.25, 0, 0.55);
          r =
            lerp(SOLARPUNK_TERRAIN_PALETTE.fordShallow[0], SOLARPUNK_TERRAIN_PALETTE.fordPebble[0], pebbleT) +
            band * 0.12;
          g =
            lerp(SOLARPUNK_TERRAIN_PALETTE.fordShallow[1], SOLARPUNK_TERRAIN_PALETTE.fordPebble[1], pebbleT) +
            band * 0.14;
          b =
            lerp(SOLARPUNK_TERRAIN_PALETTE.fordShallow[2], SOLARPUNK_TERRAIN_PALETTE.fordPebble[2], pebbleT) +
            band * 0.12;
          eg = 0.03;
          eb = 0.04;
        } else {
          // Shallow turquoise-slate crossing bed
          r = lerp(0.22, 0.33, ripple) + band * 0.2;
          g = lerp(0.45, 0.56, ripple) + band * 0.22;
          b = lerp(0.48, 0.58, ripple) + band * 0.22;
          eb = 0.03;
        }
      } else if (biome === BIOME.RAMP) {
        // Grooved driveable switchback ramp surface
        const tread = 0.025 * (moist - 0.5);
        if (isSolarpunk) {
          r = SOLARPUNK_TERRAIN_PALETTE.ramp[0] + band * 0.16 + tread;
          g = SOLARPUNK_TERRAIN_PALETTE.ramp[1] + band * 0.16 + tread;
          b = SOLARPUNK_TERRAIN_PALETTE.ramp[2] + band * 0.14 + tread;
        } else {
          r = 0.42 + band * 0.2 + tread;
          g = 0.44 + band * 0.2 + tread;
          b = 0.48 + band * 0.2 + tread;
        }
      } else {
        if (isSolarpunk) {
          // Warm stratified golden-buff limestone (#9b8566 -> #c4ad87)
          const cliffT = clamp(0.22 + h * 0.38 + clamp(((map.heights[idx] ?? 0) - 0.45) * 0.16, 0, 0.34), 0, 0.92);
          r =
            lerp(SOLARPUNK_TERRAIN_PALETTE.cliffDark[0], SOLARPUNK_TERRAIN_PALETTE.cliffLight[0], cliffT) + band * 0.24;
          g =
            lerp(SOLARPUNK_TERRAIN_PALETTE.cliffDark[1], SOLARPUNK_TERRAIN_PALETTE.cliffLight[1], cliffT) + band * 0.22;
          b =
            lerp(SOLARPUNK_TERRAIN_PALETTE.cliffDark[2], SOLARPUNK_TERRAIN_PALETTE.cliffLight[2], cliffT) + band * 0.2;
        } else if (groundColors.hasThemeGround) {
          const cliffT = clamp(0.24 + h * 0.32 + clamp(((map.heights[idx] ?? 0) - 0.5) * 0.12, 0, 0.24), 0, 0.72);
          r = lerp(groundColors.dark[0], groundColors.highlight[0], cliffT) + band * 0.35;
          g = lerp(groundColors.dark[1], groundColors.highlight[1], cliffT) + band * 0.32;
          b = lerp(groundColors.dark[2], groundColors.highlight[2], cliffT) + band * 0.32;
        } else {
          r = PALETTE.terrain.cliff[0] + band * 0.4;
          g = PALETTE.terrain.cliff[1] + band * 0.35;
          b = PALETTE.terrain.cliff[2] + band * 0.35;
        }
      }

      if (trackRutMask[idx] && (biome === BIOME.DIRT || biome === BIOME.MARSH)) {
        const rutMod = 0.84 + moist * 0.07;
        if (isSolarpunk) {
          r = lerp(r * (0.92 + (rutMod - 0.84) * 0.5), 0.62, 0.2);
          g = lerp(g * (0.92 + (rutMod - 0.84) * 0.5), 0.58, 0.2);
          b = lerp(b * (0.92 + (rutMod - 0.84) * 0.5), 0.46, 0.2);
        } else {
          r = lerp(r * rutMod, 0.24, 0.22);
          g = lerp(g * rutMod, 0.21, 0.22);
          b = lerp(b * rutMod, 0.19, 0.22);
        }
      }

      tileR[idx] = clamp(r, 0, 1);
      tileG[idx] = clamp(g, 0, 1);
      tileB[idx] = clamp(b, 0, 1);
      tileEmissive[idx] = Math.max(er, eg, eb);
      tileSpec[idx] =
        trackRutMask[idx] && (biome === BIOME.DIRT || biome === BIOME.MARSH)
          ? 0.14
          : biome === BIOME.WATER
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

  // Terrain uses world-space material UVs. The second mesh coordinate
  // carries the signed distance to the actual geology rather than a decal.
  const cornerN = stride * stride;
  const distance = new Float32Array(cornerN);
  const fault = createFaultSampler(map);
  const cornerR = new Float32Array(cornerN);
  const cornerG = new Float32Array(cornerN);
  const cornerB = new Float32Array(cornerN);
  const cornerSpec = new Float32Array(cornerN);
  const tileNx = new Float32Array(N);
  const tileNy = new Float32Array(N);
  const tileNz = new Float32Array(N);

  const forEachTileQuad = (
    visit: (tx: number, tz: number, idx: number, x0: number, x1: number, z0: number, z1: number) => void
  ): void => {
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      const z0 = tz * TILE_SIZE;
      const z1 = (tz + 1) * TILE_SIZE;
      const row = tz * MAP_SIZE;
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        visit(tx, tz, row + tx, tx * TILE_SIZE, (tx + 1) * TILE_SIZE, z0, z1);
      }
    }
  };

  forEachTileQuad((tx, tz, idx, x0, x1, z0, z1) => {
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
    const nx = d1y * d2z - d1z * d2y;
    const ny = d1z * d2x - d1x * d2z;
    const nz = d1x * d2y - d1y * d2x;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    tileNx[idx] = nx / nLen;
    tileNy[idx] = ny / nLen;
    tileNz[idx] = nz / nLen;
  });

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
      distance[cIdx] = fault(cx, cz);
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
      const mx = cx > 0 ? cx - 1 : 0;
      const px = cx + 1 < stride ? cx + 1 : stride - 1;
      const mz = cz > 0 ? cz - 1 : 0;
      const pz = cz + 1 < stride ? cz + 1 : stride - 1;
      const nIdxW = cz * stride + mx;
      const nIdxE = cz * stride + px;
      const nIdxN = mz * stride + cx;
      const nIdxS = pz * stride + cx;
      sx += rawNx[nIdxW] + rawNx[nIdxE] + rawNx[nIdxN] + rawNx[nIdxS];
      sy += rawNy[nIdxW] + rawNy[nIdxE] + rawNy[nIdxN] + rawNy[nIdxS];
      sz += rawNz[nIdxW] + rawNz[nIdxE] + rawNz[nIdxN] + rawNz[nIdxS];
      const len = Math.hypot(sx, sy, sz) || 1;
      cornerNx[cIdx] = sx / len;
      cornerNy[cIdx] = sy / len;
      cornerNz[cIdx] = sz / len;
    }
  }

  forEachTileQuad((tx, tz, idx, x0, x1, z0, z1) => {
    const cIdx0 = tz * stride + tx;
    const cIdx1 = tz * stride + tx + 1;
    const cIdx2 = (tz + 1) * stride + tx + 1;
    const cIdx3 = (tz + 1) * stride + tx;

    const y0 = map.cornerHeights[cIdx0];
    const y1 = map.cornerHeights[cIdx1];
    const y2 = map.cornerHeights[cIdx2];
    const y3 = map.cornerHeights[cIdx3];

    const emissive = tileEmissive[idx];
    const u0 = x0 / WORLD_SIZE;
    const u1 = x1 / WORLD_SIZE;

    vertices[vOffset++] = x0;
    vertices[vOffset++] = y0;
    vertices[vOffset++] = z0;
    vertices[vOffset++] = cornerNx[cIdx0];
    vertices[vOffset++] = cornerNy[cIdx0];
    vertices[vOffset++] = cornerNz[cIdx0];
    vertices[vOffset++] = u0;
    vertices[vOffset++] = distance[cIdx0];
    vertices[vOffset++] = cornerR[cIdx0];
    vertices[vOffset++] = cornerG[cIdx0];
    vertices[vOffset++] = cornerB[cIdx0];
    vertices[vOffset++] = emissive;
    vertices[vOffset++] = cornerSpec[cIdx0];
    vertices[vOffset++] = 0.0;

    vertices[vOffset++] = x1;
    vertices[vOffset++] = y1;
    vertices[vOffset++] = z0;
    vertices[vOffset++] = cornerNx[cIdx1];
    vertices[vOffset++] = cornerNy[cIdx1];
    vertices[vOffset++] = cornerNz[cIdx1];
    vertices[vOffset++] = u1;
    vertices[vOffset++] = distance[cIdx1];
    vertices[vOffset++] = cornerR[cIdx1];
    vertices[vOffset++] = cornerG[cIdx1];
    vertices[vOffset++] = cornerB[cIdx1];
    vertices[vOffset++] = emissive;
    vertices[vOffset++] = cornerSpec[cIdx1];
    vertices[vOffset++] = 0.0;

    vertices[vOffset++] = x1;
    vertices[vOffset++] = y2;
    vertices[vOffset++] = z1;
    vertices[vOffset++] = cornerNx[cIdx2];
    vertices[vOffset++] = cornerNy[cIdx2];
    vertices[vOffset++] = cornerNz[cIdx2];
    vertices[vOffset++] = u1;
    vertices[vOffset++] = distance[cIdx2];
    vertices[vOffset++] = cornerR[cIdx2];
    vertices[vOffset++] = cornerG[cIdx2];
    vertices[vOffset++] = cornerB[cIdx2];
    vertices[vOffset++] = emissive;
    vertices[vOffset++] = cornerSpec[cIdx2];
    vertices[vOffset++] = 0.0;

    vertices[vOffset++] = x0;
    vertices[vOffset++] = y3;
    vertices[vOffset++] = z1;
    vertices[vOffset++] = cornerNx[cIdx3];
    vertices[vOffset++] = cornerNy[cIdx3];
    vertices[vOffset++] = cornerNz[cIdx3];
    vertices[vOffset++] = u0;
    vertices[vOffset++] = distance[cIdx3];
    vertices[vOffset++] = cornerR[cIdx3];
    vertices[vOffset++] = cornerG[cIdx3];
    vertices[vOffset++] = cornerB[cIdx3];
    vertices[vOffset++] = emissive;
    vertices[vOffset++] = cornerSpec[cIdx3];
    vertices[vOffset++] = 0.0;

    indices[iOffset++] = vertBase;
    indices[iOffset++] = vertBase + 3;
    indices[iOffset++] = vertBase + 1;
    indices[iOffset++] = vertBase + 1;
    indices[iOffset++] = vertBase + 3;
    indices[iOffset++] = vertBase + 2;
    vertBase += 4;
  });

  // Retain un-charred corner RGB on map so regional crater deformation is idempotent
  map._baseCornerR = cornerR;
  map._baseCornerG = cornerG;
  map._baseCornerB = cornerB;

  return { vertices, indices };
}

export interface TileBoundsRect {
  minTx: number;
  maxTx: number;
  minTz: number;
  maxTz: number;
}

export function computeCraterBounds(wx: number, wz: number, outerR: number, minBound = 0): TileBoundsRect {
  return {
    minTx: clamp(Math.floor((wx - outerR) / TILE_SIZE), minBound, MAP_SIZE - 1),
    maxTx: clamp(Math.ceil((wx + outerR) / TILE_SIZE), minBound, MAP_SIZE - 1),
    minTz: clamp(Math.floor((wz - outerR) / TILE_SIZE), minBound, MAP_SIZE - 1),
    maxTz: clamp(Math.ceil((wz + outerR) / TILE_SIZE), minBound, MAP_SIZE - 1),
  };
}

export function forEachCraterCorner(
  wx: number,
  wz: number,
  outerR: number,
  visit: (gx: number, gz: number, dist: number) => void
): void {
  const { minTx: minGx, maxTx: maxGx, minTz: minGz, maxTz: maxGz } = computeCraterBounds(wx, wz, outerR, 1);
  for (let gz = minGz; gz <= maxGz; gz++) {
    const cz = gz * TILE_SIZE;
    for (let gx = minGx; gx <= maxGx; gx++) {
      const cx = gx * TILE_SIZE;
      const dist = Math.hypot(cx - wx, cz - wz);
      if (dist < outerR) visit(gx, gz, dist);
    }
  }
}

export function sculptCraterOnMap(
  map: GameMapLike,
  wx: number,
  wz: number,
  radius = 3.0,
  depth = 1.15
): CraterBounds | null {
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

  forEachCraterCorner(wx, wz, outerR, (gx, gz, dist) => {
    const matScale = sampleCornerMatScale(map.biomes, gx, gz);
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
  });

  const { minTx, maxTx, minTz, maxTz } = computeCraterBounds(wx, wz, outerR, 0);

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

export function flattenCraterAreaOnMap(
  map: GameMapLike,
  tx: number,
  tz: number,
  w = 1,
  h = 1
): FlattenCraterBounds | null {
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

function applyCraterChar(baseR: number, baseG: number, baseB: number, depth: number): [number, number, number] {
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
export function deformTerrainVertices(
  map: GameMapLike,
  vertices: Float32Array,
  minTx: number,
  maxTx: number,
  minTz: number,
  maxTz: number
): { minTileIdx: number; maxTileIdx: number } {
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

  const sampleCornerDepth = (cx: number, cz: number): number => {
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

  const sampleMaxNeighborDepth = (cx: number, cz: number): number => {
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

  const computeSculptedCornerHeight = (cx: number, cz: number, depth: number): number => {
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

    const matScale = sampleCornerMatScale(map.biomes, gx, gz);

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
