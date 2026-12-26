/**
 * Terrain mesh construction, dynamic crater/deformation sync, road corridor SDF upload,
 * influence/crater texture upload, and terrain G-Buffer draw pass.
 */

import { visitTerrainChanges } from '../../game/sim/terrainChanges.js';
import { influenceFieldRevision } from '../../game/sim/textureChanges.js';
import { uploadBufferSlice } from './partBatchPool.js';
import { uploadMapRect } from './mapTextureUpload.js';
import { drawTerrainRelief, drawUnderworld } from './terrainRelief.js';
import { TILE_SIZE, clamp, lerp } from '../math.js';
import { PALETTE, SOLARPUNK_TERRAIN_PALETTE, isSolarpunkMap } from '../../assets/palette.js';
import { BIOME, deformTerrainVertices, resolveThemeGroundColors } from '../../game/mapGen.js';
import { VERTEX_STRIDE_FLOATS, setStaticSampler } from '../gl.js';
import { refreshMapTextureMipmaps } from '../proceduralTextures.js';
import {
  TILE_COLOR_MAP,
  normalizeTileKind,
  type CameraLike,
  type RenderMapLike,
  type RenderSimulationLike,
  type RenderUiStateLike,
  type RendererContext,
} from './programsAndBuffers.js';
import {
  rewindGroundLayersIfTickWentBack,
  syncGroundDecalFogAndRules,
  syncGroundHeightFieldBuildings,
  syncGroundLightFogAndDestruction,
  type HeightFieldBuildingSyncOptions,
} from './groundLayers.js';

const CRATER_HEAT_SECONDS = 24;
const CRATER_REFRESH_SECONDS = 1.5;

const _hfSyncOptsCache = new WeakMap<
  RendererContext,
  { sim: RenderSimulationLike | null | undefined; opts: HeightFieldBuildingSyncOptions }
>();

function getHeightFieldSyncOpts(
  ctx: RendererContext,
  sim: RenderSimulationLike | null | undefined,
  ignoreFog: boolean
): HeightFieldBuildingSyncOptions {
  let entry = _hfSyncOptsCache.get(ctx);
  if (!entry) {
    const holder: { sim: RenderSimulationLike | null | undefined; opts: HeightFieldBuildingSyncOptions } = {
      sim,
      opts: {
        ignoreFog,
        isFriendlyTeam: (team: number): boolean => ctx._isFriendlyTeam(holder.sim, team),
      },
    };
    _hfSyncOptsCache.set(ctx, holder);
    entry = holder;
  } else {
    entry.sim = sim;
    entry.opts.ignoreFog = ignoreFog;
  }
  return entry.opts;
}

/** Seeded terrain colours live on the mesh. The splat holds the local
 * surface weights. Roads have a separate distance field, leaving alpha for
 * wet banks and dry passes, with a neutral value of 128. */
export function bakeBiomeWeights(bPix: Uint8Array, biomes: ArrayLike<number>, size: number) {
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      let rS = 0,
        gS = 0,
        bS = 0,
        aS = 0,
        wS = 0;
      for (let dz = -1; dz <= 1; dz++) {
        const nz = clamp(z + dz, 0, size - 1);
        for (let dx = -1; dx <= 1; dx++) {
          const nx = clamp(x + dx, 0, size - 1);
          const w = dx === 0 && dz === 0 ? 4 : dx === 0 || dz === 0 ? 2 : 1;
          const bm = biomes[nz * size + nx];
          if (bm === BIOME.SEEP) rS += w;
          else if (bm === BIOME.MARSH) gS += w;
          else if (bm === BIOME.CONCRETE) bS += w;
          else if (bm === BIOME.WATER || bm === BIOME.FORD) aS += w;
          else if (bm === BIOME.RAMP) aS -= w;
          wS += w;
        }
      }
      const o = (z * size + x) * 4;
      bPix[o] = Math.round((rS / wS) * 255);
      bPix[o + 1] = Math.round((gS / wS) * 255);
      bPix[o + 2] = Math.round((bS / wS) * 255);
      bPix[o + 3] = 128 + Math.round((aS / wS) * 127);
    }
  }
}

// Soften the *distance* before drawing crisp curb lines. A separable binomial
// filter removes tile steps along diagonals, with no new per-pixel work.
function smoothRoadEdges(mask: Uint8Array, inside: Float32Array, outside: Float32Array, width: number) {
  for (let i = 0; i < mask.length; i++) {
    inside[i] = mask[i] ? Math.min(6, inside[i] - 0.5) : Math.max(-6, 0.5 - outside[i]);
  }
  const filter = (src: Float32Array, dst: Float32Array, step: number) => {
    for (let z = 0; z < width; z++)
      for (let x = 0; x < width; x++) {
        const i = z * width + x;
        const k = step === 1 ? x : z;
        dst[i] =
          k < 2 || k >= width - 2
            ? src[i]
            : (src[i - 2 * step] + 4 * src[i - step] + 6 * src[i] + 4 * src[i + step] + src[i + 2 * step]) / 16;
      }
  };
  filter(inside, outside, 1);
  filter(outside, inside, width);
}

// Pigments for secondary ground cover, matched to the local vegetation and rock.
const groundCover: Record<string, readonly [number, number, number, number]> = {
  arid: [0.69, 0.48, 0.29, 0],
  volcanic: [0.49, 0.26, 0.18, 1],
  highland: [0.42, 0.53, 0.36, 2],
  coastal: [0.64, 0.58, 0.42, 3],
  marsh: [0.36, 0.55, 0.28, 4],
  urban_scrub: [0.42, 0.435, 0.345, 5],
  solarpunk_garden: [0.47, 0.66, 0.265, 6],
};

// Growth in shade, in the open and in full sun. Shade leans blue and sun leans gold, so the three flat
// tones of a meadow part by hue as well as by value.
const turfTones: Record<string, Float32Array> = {
  arid: new Float32Array([0.42, 0.31, 0.22, 0.6, 0.44, 0.22, 0.74, 0.57, 0.27]),
  volcanic: new Float32Array([0.34, 0.2, 0.24, 0.53, 0.3, 0.2, 0.72, 0.42, 0.18]),
  coastal: new Float32Array([0.2, 0.43, 0.33, 0.37, 0.54, 0.29, 0.58, 0.62, 0.32]),
  highland: new Float32Array([0.21, 0.39, 0.28, 0.33, 0.5, 0.25, 0.51, 0.58, 0.28]),
  marsh: new Float32Array([0.18, 0.35, 0.28, 0.31, 0.47, 0.25, 0.48, 0.55, 0.25]),
  urban_scrub: new Float32Array([0.24, 0.37, 0.3, 0.37, 0.48, 0.28, 0.55, 0.55, 0.29]),
  solarpunk_garden: new Float32Array([0.19, 0.48, 0.31, 0.35, 0.6, 0.27, 0.56, 0.69, 0.28]),
};

export const terrainPassMethods = {
  _buildAndUploadRoadTex(this: RendererContext, biomes: ArrayLike<number> | null | undefined, size: number): void {
    if (!this.roadTex || !this._roadPixels || !biomes) return;
    const W = size * 2;
    const N = W * W;
    const rawMask = new Uint8Array(N);
    for (let tz = 0; tz < size; tz++) {
      const bRow = tz * size;
      const sz0 = tz * 2;
      for (let tx = 0; tx < size; tx++) {
        if (biomes[bRow + tx] === 2) {
          const sx0 = tx * 2;
          rawMask[sz0 * W + sx0] = 1;
          rawMask[sz0 * W + sx0 + 1] = 1;
          rawMask[(sz0 + 1) * W + sx0] = 1;
          rawMask[(sz0 + 1) * W + sx0 + 1] = 1;
        }
      }
    }

    // Gentle 1-subcell diagonal & inside-corner bevel so 45-deg roads & turns have smooth curbs
    const mask = new Uint8Array(rawMask);
    for (let z = 1; z < W - 1; z++) {
      const row = z * W;
      for (let x = 1; x < W - 1; x++) {
        const i = row + x;
        if (rawMask[i]) continue;
        const n = rawMask[i - W];
        const s = rawMask[i + W];
        const w = rawMask[i - 1];
        const e = rawMask[i + 1];
        const cCount = n + s + w + e;
        if (
          cCount >= 3 ||
          (n && w && !rawMask[i - W - 1]) ||
          (n && e && !rawMask[i - W + 1]) ||
          (s && w && !rawMask[i + W - 1]) ||
          (s && e && !rawMask[i + W + 1])
        ) {
          mask[i] = 1;
        }
      }
    }

    // Two-pass 2D Chamfer Euclidean distance transform (in world units, 1 subcell = 1.0 world unit)
    const INF = 1e6;
    const SQ2 = Math.SQRT2;
    const distIn = new Float32Array(N);
    const distOut = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      if (mask[i]) {
        distIn[i] = INF;
        distOut[i] = 0;
      } else {
        distIn[i] = 0;
        distOut[i] = INF;
      }
    }
    const runChamfer = (arr: Float32Array): void => {
      const relaxChamfer = (i: number, dx: number, dz: number): void => {
        let v = arr[i];
        if (v === 0) return;
        const a = arr[i + dx] + 1;
        const b = arr[i + dz] + 1;
        const c = arr[i + dz + dx] + SQ2;
        const d = arr[i + dz - dx] + SQ2;
        if (a < v) v = a;
        if (b < v) v = b;
        if (c < v) v = c;
        if (d < v) v = d;
        arr[i] = v;
      };
      for (let z = 1; z < W - 1; z++) {
        const row = z * W;
        for (let x = 1; x < W - 1; x++) relaxChamfer(row + x, -1, -W);
      }
      for (let z = W - 2; z >= 1; z--) {
        const row = z * W;
        for (let x = W - 2; x >= 1; x--) relaxChamfer(row + x, 1, W);
      }
    };
    runChamfer(distIn);
    runChamfer(distOut);
    smoothRoadEdges(mask, distIn, distOut, W);

    // Measure corridor orientation & signed lateral offset along 4 principal road axes
    const axisArr = new Int8Array(N);
    axisArr.fill(-1);
    const offsetArr = new Float32Array(N);
    const pureCorridor = new Uint8Array(N);

    const marchDist = (x0: number, z0: number, dx: number, dz: number, stepLen: number): number => {
      let s = 1;
      while (s <= 10) {
        const nx = x0 + dx * s;
        const nz = z0 + dz * s;
        if (nx < 0 || nx >= W || nz < 0 || nz >= W || !mask[nz * W + nx]) {
          return (s - 0.5) * stepLen;
        }
        s++;
      }
      return 10.5 * stepLen;
    };

    const forEachMaskedCell = (visit: (x: number, z: number, i: number) => void): void => {
      for (let z = 0; z < W; z++) {
        for (let x = 0; x < W; x++) {
          const i = z * W + x;
          if (mask[i]) visit(x, z, i);
        }
      }
    };

    forEachMaskedCell((x, z, i) => {
      // Axis 0: N/S road (lateral E/W)
      const dE = marchDist(x, z, 1, 0, 1.0);
      const dW = marchDist(x, z, -1, 0, 1.0);
      const sp0 = dE + dW;
      // Axis 1: E/W road (lateral N/S)
      const dS = marchDist(x, z, 0, 1, 1.0);
      const dN = marchDist(x, z, 0, -1, 1.0);
      const sp1 = dN + dS;
      // Axis 2: NW-SE road (lateral NE-SW)
      const dNE = marchDist(x, z, 1, -1, SQ2);
      const dSW = marchDist(x, z, -1, 1, SQ2);
      const sp2 = dNE + dSW;
      // Axis 3: NE-SW road (lateral NW-SE)
      const dSE = marchDist(x, z, 1, 1, SQ2);
      const dNW = marchDist(x, z, -1, -1, SQ2);
      const sp3 = dSE + dNW;

      const spans = [sp0, sp1, sp2, sp3];
      const offs = [(dW - dE) * 0.5, (dN - dS) * 0.5, (dSW - dNE) * 0.5, (dNW - dSE) * 0.5];

      let best = 0;
      let second = Infinity;
      for (let k = 1; k < 4; k++) {
        if (spans[k] < spans[best]) best = k;
      }
      for (let k = 0; k < 4; k++) {
        if (k !== best && spans[k] < second) second = spans[k];
      }
      const minSpan = spans[best];
      axisArr[i] = best;
      offsetArr[i] = offs[best];
      // An axis-aligned street has a diagonal span of sqrt(2) times its width.
      if (minSpan >= 2.2 && minSpan <= 7.2 && second >= minSpan * 1.3) {
        pureCorridor[i] = 1;
      }
    });

    // Corridor valid ONLY when nearby asphalt subcells share the same axis (zero intersection smear)
    const corridorMask = new Float32Array(N);
    for (let z = 0; z < W; z++) {
      for (let x = 0; x < W; x++) {
        const i = z * W + x;
        if (!pureCorridor[i]) continue;
        const myAxis = axisArr[i];
        let consistent = true;
        for (let dz = -2; dz <= 2 && consistent; dz++) {
          const nz = z + dz;
          if (nz < 0 || nz >= W) continue;
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= W) continue;
            const ni = nz * W + nx;
            if (mask[ni] && (!pureCorridor[ni] || axisArr[ni] !== myAxis)) {
              consistent = false;
              break;
            }
          }
        }
        if (consistent) corridorMask[i] = 1.0;
      }
    }

    // Require a real approach lane. An isolated sliver of axis-aligned road
    // on a curve otherwise turns into a warped zebra crossing after filtering.
    const stepX = [0, 1, 1, 1],
      stepZ = [1, 0, 1, -1];
    forEachMaskedCell((x, z, i) => {
      if (!corridorMask[i]) return;
      const axis = axisArr[i];
      let run = 1;
      for (let sign = -1; sign <= 1; sign += 2) {
        for (let d = 1; d < 5; d++) {
          const nx = x + stepX[axis] * d * sign,
            nz = z + stepZ[axis] * d * sign;
          if (nx < 0 || nx >= W || nz < 0 || nz >= W) break;
          const other = nz * W + nx;
          if (!corridorMask[other] || axisArr[other] !== axis) break;
          run++;
        }
      }
      pureCorridor[i] = run >= 5 ? 1 : 0;
    });
    // Light 1-step smooth on corridor intensity so centerlines taper before junctions
    const corridorBlur = new Float32Array(N);
    forEachMaskedCell((x, z, i) => {
      const myAxis = axisArr[i];
      let sum = 0;
      let cnt = 0;
      for (let dz = -1; dz <= 1; dz++) {
        const nz = z + dz;
        if (nz < 0 || nz >= W) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= W) continue;
          const ni = nz * W + nx;
          if (mask[ni] && axisArr[ni] === myAxis) {
            sum += corridorMask[ni] * pureCorridor[ni];
            cnt++;
          }
        }
      }
      corridorBlur[i] = cnt > 0 ? sum / cnt : 0;
    });

    const out = this._roadPixels;
    for (let i = 0; i < N; i++) {
      const sdf = distIn[i] + 0.12;
      const r = clamp(Math.round((sdf / 12.0 + 0.5) * 255), 0, 255);
      const g = mask[i] ? clamp(Math.round((offsetArr[i] / 8.0 + 0.5) * 255), 0, 255) : 128;
      const b = Math.round(clamp(corridorBlur[i], 0, 1) * 255);
      const a = axisArr[i] >= 0 ? Math.round((axisArr[i] / 3.0) * 255) : 0;
      const o = i * 4;
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = a;
    }

    this._uploadMapTex(this.roadTex, out, W, W);
    refreshMapTextureMipmaps(this.gl, this.roadTex, 8);
  },

  _syncDynamicTerrain(this: RendererContext, sim: RenderSimulationLike | null | undefined): void {
    if (!sim || !this.map || !this._terrainVerts || !this.terrainMesh?.vbo) return;
    const version = sim.terrainVersion;
    if (version === undefined ? !sim.terrainFullDirty : version === this._lastTerrainVersion) return;

    const gl = this.gl;
    const map = this.map as Parameters<typeof deformTerrainVertices>[0];
    const vertices = this._terrainVerts;
    const vbo = this.terrainMesh.vbo;
    const size = this.mapSize;
    const spans: ReturnType<typeof deformTerrainVertices>[] = [];
    const patch = (minTx: number, maxTx: number, minTz: number, maxTz: number) => {
      spans.push(deformTerrainVertices(map, vertices, minTx, maxTx, minTz, maxTz));
    };
    const from = Math.max(0, this._lastTerrainVersion ?? 0);
    if (version === undefined || !visitTerrainChanges(map, from, version, patch)) {
      const bounds = sim.terrainDirtyBounds;
      if (sim.terrainFullDirty) patch(0, size - 1, 0, size - 1);
      else if (bounds) patch(bounds.minTx, bounds.maxTx, bounds.minTz, bounds.maxTz);
    }
    if (spans.length) {
      // Submitting every row separately can stall the GPU on a live mesh.
      // Group nearby edits, skipping gaps larger than eight full tile rows.
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      const stride = 4 * VERTEX_STRIDE_FLOATS;
      spans.sort((a, b) => a.minTileIdx - b.minTileIdx);
      let { minTileIdx, maxTileIdx } = spans[0];
      for (let i = 1; i <= spans.length; i++) {
        const next = spans[i];
        if (next && next.minTileIdx - maxTileIdx <= size * 8) {
          maxTileIdx = Math.max(maxTileIdx, next.maxTileIdx);
          continue;
        }
        const start = minTileIdx * stride;
        const end = Math.min(vertices.length, (maxTileIdx + 1) * stride);
        if (end > start) uploadBufferSlice(gl, vertices, end - start, start);
        if (next) ({ minTileIdx, maxTileIdx } = next);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }
    if (version !== undefined) this._lastTerrainVersion = version;
    this._lastCraterTexVersion = -1;
  },

  /**
   * Sample terrain world elevation cleanly for entities, crystals, and ground FX.
   */
  sampleTerrainHeight(this: RendererContext, wx: number, wz: number): number {
    if (this.map && typeof this.map.getHeightAt === 'function') {
      return this.map.getHeightAt(wx, wz);
    }
    const heights = this.map?.heights;
    if (!heights) return 0;
    const size = this.mapSize;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, size - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, size - 1);
    return heights[tz * size + tx] || 0;
  },

  _buildTerrainMesh(
    this: RendererContext,
    map: RenderMapLike | null | undefined,
    size: number
  ): { vertices: Float32Array; indices: Uint32Array } {
    const heights = map?.heights || null;
    const tiles = map?.tiles || map?.biomes || null;

    // Build shared (size + 1) x (size + 1) corner heights so terrain is 100% watertight
    const vStride = size + 1;
    const cornerH = new Float32Array(vStride * vStride);
    const getTileH = (tx: number, tz: number): number => {
      if (!heights) return 0;
      const cx = clamp(tx, 0, size - 1);
      const cz = clamp(tz, 0, size - 1);
      return heights[cz * size + cx] || 0;
    };

    for (let vz = 0; vz <= size; vz++) {
      for (let vx = 0; vx <= size; vx++) {
        const h00 = getTileH(vx - 1, vz - 1);
        const h10 = getTileH(vx, vz - 1);
        const h01 = getTileH(vx - 1, vz);
        const h11 = getTileH(vx, vz);
        cornerH[vz * vStride + vx] = (h00 + h10 + h01 + h11) * 0.25;
      }
    }

    // Smooth vertex normals on continuous terrain so flat ground has zero Sobel seam artifacts
    const cornerN = new Float32Array(vStride * vStride * 3);
    for (let vz = 0; vz <= size; vz++) {
      for (let vx = 0; vx <= size; vx++) {
        const hL = cornerH[vz * vStride + Math.max(0, vx - 1)];
        const hR = cornerH[vz * vStride + Math.min(size, vx + 1)];
        const hD = cornerH[Math.max(0, vz - 1) * vStride + vx];
        const hU = cornerH[Math.min(size, vz + 1) * vStride + vx];
        const nx = (hL - hR) / (TILE_SIZE * 2);
        const ny = 1.0;
        const nz = (hD - hU) / (TILE_SIZE * 2);
        const len = Math.hypot(nx, ny, nz) || 1;
        const o = (vz * vStride + vx) * 3;
        cornerN[o] = nx / len;
        cornerN[o + 1] = ny / len;
        cornerN[o + 2] = nz / len;
      }
    }

    const isSolarpunk = isSolarpunkMap(map);
    const groundColors = resolveThemeGroundColors(map);
    const tileCount = size * size;
    const vertices = new Float32Array(tileCount * 4 * VERTEX_STRIDE_FLOATS);
    const indices = new Uint32Array(tileCount * 6);

    let vCursor = 0;
    let iCursor = 0;
    let baseVert = 0;

    for (let tz = 0; tz < size; tz++) {
      for (let tx = 0; tx < size; tx++) {
        const idx = tz * size + tx;
        const rawTile = tiles ? tiles[idx] : 0;
        const kind = normalizeTileKind(rawTile);

        const h00 = cornerH[tz * vStride + tx];
        const h10 = cornerH[tz * vStride + (tx + 1)];
        const h01 = cornerH[(tz + 1) * vStride + tx];
        const h11 = cornerH[(tz + 1) * vStride + (tx + 1)];

        const minH = Math.min(h00, h10, h01, h11);
        const maxH = Math.max(h00, h10, h01, h11);
        const isCliff = kind === 'cliff' || maxH - minH > 0.42;

        let emissive = 0.0;
        let specHatch = 0.28;
        let surfaceType = 0.0;

        if (isCliff) {
          specHatch = 0.55;
        } else if (kind === 'seep') {
          emissive = 0.85;
          specHatch = 0.1;
        } else if (kind === 'marsh') {
          specHatch = 0.2;
        } else if (kind === 'concrete') {
          specHatch = 0.18;
          surfaceType = 1.0;
        } else if (kind === 'asphalt') {
          specHatch = 0.22;
          surfaceType = 2.0;
        }

        // Compute flat face normal for cliffs so Sobel highlights ridges sharply
        let fnx = 0,
          fny = 1,
          fnz = 0;
        if (isCliff) {
          const ax = TILE_SIZE,
            ay = h10 - h00,
            az = 0;
          const bx = 0,
            by = h01 - h00,
            bz = TILE_SIZE;
          const cx = ay * bz - az * by;
          const cy = az * bx - ax * bz;
          const cz = ax * by - ay * bx;
          const len = Math.hypot(cx, cy, cz) || 1;
          fnx = cx / len;
          fny = Math.abs(cy / len);
          fnz = cz / len;
        }

        const x0 = tx * TILE_SIZE;
        const x1 = x0 + TILE_SIZE;
        const z0 = tz * TILE_SIZE;
        const z1 = z0 + TILE_SIZE;

        const corners: Array<[number, number, number, number, number, number]> = [
          [x0, h00, z0, 0, 0, tz * vStride + tx],
          [x1, h10, z0, 1, 0, tz * vStride + (tx + 1)],
          [x1, h11, z1, 1, 1, (tz + 1) * vStride + (tx + 1)],
          [x0, h01, z1, 0, 1, (tz + 1) * vStride + tx],
        ];

        for (let c = 0; c < 4; c++) {
          const [px, py, pz, u, v, cIdx] = corners[c];
          const nOff = cIdx * 3;
          const nx = isCliff ? fnx : cornerN[nOff];
          const ny = isCliff ? fny : cornerN[nOff + 1];
          const nz = isCliff ? fnz : cornerN[nOff + 2];

          // Continuous macro variation from world (wx, wz) coordinates (no 2m tile checkerboard)
          const wtx = px / TILE_SIZE;
          const wtz = pz / TILE_SIZE;
          const macro = Math.sin(wtx * 0.22) * Math.cos(wtz * 0.24);
          let cr: number, cg: number, cb: number;
          if (isCliff) {
            if (isSolarpunk) {
              const ct = clamp(0.32 + macro * 0.2, 0.08, 0.85);
              cr = clamp(
                lerp(SOLARPUNK_TERRAIN_PALETTE.cliffDark[0], SOLARPUNK_TERRAIN_PALETTE.cliffLight[0], ct),
                0,
                1
              );
              cg = clamp(
                lerp(SOLARPUNK_TERRAIN_PALETTE.cliffDark[1], SOLARPUNK_TERRAIN_PALETTE.cliffLight[1], ct),
                0,
                1
              );
              cb = clamp(
                lerp(SOLARPUNK_TERRAIN_PALETTE.cliffDark[2], SOLARPUNK_TERRAIN_PALETTE.cliffLight[2], ct),
                0,
                1
              );
            } else if (groundColors.hasThemeGround) {
              const ct = clamp(0.28 + macro * 0.16, 0.08, 0.65);
              cr = clamp(lerp(groundColors.dark[0], groundColors.highlight[0], ct), 0, 1);
              cg = clamp(lerp(groundColors.dark[1], groundColors.highlight[1], ct), 0, 1);
              cb = clamp(lerp(groundColors.dark[2], groundColors.highlight[2], ct), 0, 1);
            } else {
              const cCol = PALETTE.terrain.cliff;
              const m = 0.94 + macro * 0.07;
              cr = clamp(cCol[0] * m, 0, 1);
              cg = clamp(cCol[1] * m, 0, 1);
              cb = clamp(cCol[2] * m, 0, 1);
            }
          } else if (kind === 'concrete') {
            const t = clamp(0.22 + macro * 0.22, 0, 1);
            const c0 = isSolarpunk ? SOLARPUNK_TERRAIN_PALETTE.concrete : PALETTE.terrain.concrete;
            const c1 = isSolarpunk ? SOLARPUNK_TERRAIN_PALETTE.concreteLight : PALETTE.terrain.concreteLight;
            cr = clamp(lerp(c0[0], c1[0], t), 0, 1);
            cg = clamp(lerp(c0[1], c1[1], t), 0, 1);
            cb = clamp(lerp(c0[2], c1[2], t), 0, 1);
          } else if (isSolarpunk && kind === 'asphalt') {
            const t = clamp(0.3 + macro * 0.25, 0, 1);
            cr = clamp(lerp(SOLARPUNK_TERRAIN_PALETTE.asphalt[0], SOLARPUNK_TERRAIN_PALETTE.asphaltLight[0], t), 0, 1);
            cg = clamp(lerp(SOLARPUNK_TERRAIN_PALETTE.asphalt[1], SOLARPUNK_TERRAIN_PALETTE.asphaltLight[1], t), 0, 1);
            cb = clamp(lerp(SOLARPUNK_TERRAIN_PALETTE.asphalt[2], SOLARPUNK_TERRAIN_PALETTE.asphaltLight[2], t), 0, 1);
          } else if (isSolarpunk && kind === 'marsh') {
            const t = clamp(0.35 + macro * 0.3, 0, 1);
            cr = clamp(lerp(SOLARPUNK_TERRAIN_PALETTE.marsh[0], SOLARPUNK_TERRAIN_PALETTE.marshHighlight[0], t), 0, 1);
            cg = clamp(lerp(SOLARPUNK_TERRAIN_PALETTE.marsh[1], SOLARPUNK_TERRAIN_PALETTE.marshHighlight[1], t), 0, 1);
            cb = clamp(lerp(SOLARPUNK_TERRAIN_PALETTE.marsh[2], SOLARPUNK_TERRAIN_PALETTE.marshHighlight[2], t), 0, 1);
          } else if (isSolarpunk && (kind === 'water' || kind === 'seep')) {
            const t = clamp(0.4 + macro * 0.3, 0, 1);
            cr = clamp(lerp(SOLARPUNK_TERRAIN_PALETTE.waterDeep[0], SOLARPUNK_TERRAIN_PALETTE.waterMid[0], t), 0, 1);
            cg = clamp(lerp(SOLARPUNK_TERRAIN_PALETTE.waterDeep[1], SOLARPUNK_TERRAIN_PALETTE.waterMid[1], t), 0, 1);
            cb = clamp(lerp(SOLARPUNK_TERRAIN_PALETTE.waterDeep[2], SOLARPUNK_TERRAIN_PALETTE.waterMid[2], t), 0, 1);
          } else if (isSolarpunk && kind === 'ford') {
            const t = clamp(0.3 + macro * 0.25, 0, 1);
            cr = clamp(
              lerp(SOLARPUNK_TERRAIN_PALETTE.fordShallow[0], SOLARPUNK_TERRAIN_PALETTE.fordPebble[0], t * 0.45),
              0,
              1
            );
            cg = clamp(
              lerp(SOLARPUNK_TERRAIN_PALETTE.fordShallow[1], SOLARPUNK_TERRAIN_PALETTE.fordPebble[1], t * 0.45),
              0,
              1
            );
            cb = clamp(
              lerp(SOLARPUNK_TERRAIN_PALETTE.fordShallow[2], SOLARPUNK_TERRAIN_PALETTE.fordPebble[2], t * 0.45),
              0,
              1
            );
          } else if (kind === 'dirt') {
            const t = clamp(0.32 + macro * 0.28 + 0.1 * Math.sin((wtx + wtz) * 0.14), 0, 1);
            if (groundColors.hasThemeGround) {
              cr = clamp(
                t < 0.5
                  ? lerp(groundColors.dark[0], groundColors.primary[0], t * 2)
                  : lerp(groundColors.primary[0], groundColors.highlight[0], (t - 0.5) * 2),
                0,
                1
              );
              cg = clamp(
                t < 0.5
                  ? lerp(groundColors.dark[1], groundColors.primary[1], t * 2)
                  : lerp(groundColors.primary[1], groundColors.highlight[1], (t - 0.5) * 2),
                0,
                1
              );
              cb = clamp(
                t < 0.5
                  ? lerp(groundColors.dark[2], groundColors.primary[2], t * 2)
                  : lerp(groundColors.primary[2], groundColors.highlight[2], (t - 0.5) * 2),
                0,
                1
              );
            } else {
              cr = clamp(lerp(PALETTE.terrain.dirt[0], PALETTE.terrain.dirtDark[0], t), 0, 1);
              cg = clamp(lerp(PALETTE.terrain.dirt[1], PALETTE.terrain.dirtDark[1], t), 0, 1);
              cb = clamp(lerp(PALETTE.terrain.dirt[2], PALETTE.terrain.dirtDark[2], t), 0, 1);
            }
          } else {
            const baseCol = TILE_COLOR_MAP[kind] || PALETTE.terrain.dirt;
            const m = 0.96 + macro * 0.05;
            cr = clamp(baseCol[0] * m, 0, 1);
            cg = clamp(baseCol[1] * m, 0, 1);
            cb = clamp(baseCol[2] * m, 0, 1);
          }

          vertices[vCursor++] = px;
          vertices[vCursor++] = py;
          vertices[vCursor++] = pz;
          vertices[vCursor++] = nx;
          vertices[vCursor++] = ny;
          vertices[vCursor++] = nz;
          vertices[vCursor++] = u;
          vertices[vCursor++] = v;
          vertices[vCursor++] = cr;
          vertices[vCursor++] = cg;
          vertices[vCursor++] = cb;
          vertices[vCursor++] = emissive;
          vertices[vCursor++] = specHatch;
          vertices[vCursor++] = surfaceType;
        }

        // Counter-clockwise winding looking from +Y: (0, 3, 2), (0, 2, 1)
        indices[iCursor++] = baseVert;
        indices[iCursor++] = baseVert + 3;
        indices[iCursor++] = baseVert + 2;
        indices[iCursor++] = baseVert;
        indices[iCursor++] = baseVert + 2;
        indices[iCursor++] = baseVert + 1;
        baseVert += 4;
      }
    }

    return { vertices, indices };
  },

  _updateInfluenceAndCraterTex(this: RendererContext, sim: RenderSimulationLike | null | undefined): void {
    if (!sim || !this._influencePixels) return;
    const size = this.mapSize;
    const total = size * size;
    const simTime = sim.time ?? 0;
    const heatTick = simTime < this._lastCraterHeatRefresh || simTime >= (this._nextCraterHeatRefresh ?? Infinity);

    const revision = influenceFieldRevision(sim.influenceField);
    const infDirty =
      sim !== this._lastInfluenceSim ||
      (revision === undefined ? Boolean(sim.influenceDirty) : revision !== this._lastInfluenceRevision);
    const latest = sim.terrainVersion === undefined ? sim.craters?.at(-1) : undefined;
    const craterDirty =
      sim.terrainVersion === undefined
        ? latest !== this._lastUnversionedCrater
        : sim.terrainVersion !== this._lastCraterTexVersion;

    if (!infDirty && !craterDirty && !heatTick) return;

    const pix = this._influencePixels;
    const infField = sim.influenceField;
    const craterDepth = this.map?.craterDepth || sim.map?.craterDepth;

    for (let i = 0; i < total; i++) {
      const o = i * 4;
      pix[o] = infField && i < infField.length ? infField[i] : 0;
      const cd = craterDepth && i < craterDepth.length ? craterDepth[i] : 0;
      pix[o + 1] = cd > 0 ? clamp(Math.round(cd * 255), 0, 255) : 0;
      pix[o + 2] = 0;
      pix[o + 3] = 255;
    }

    // The sim publishes impact time in seconds. Some callers use bornAt.
    // Never treat retained terrain geometry as a new impact on every upload.
    let lastExpiry = -Infinity;
    let nextRefresh = Infinity;
    const craters = sim.craters;
    if (craters) {
      for (let i = 0; i < craters.length; i++) {
        const c = craters[i];
        if (!c || (c.depth ?? 0) < 0.45) continue;
        const impact = c.time ?? c.bornAt;
        if (impact === undefined || !Number.isFinite(impact)) continue;
        if (impact > simTime) {
          nextRefresh = Math.min(nextRefresh, impact);
          continue;
        }
        const age = simTime - impact;
        if (age >= CRATER_HEAT_SECONDS) continue;
        lastExpiry = Math.max(lastExpiry, impact + CRATER_HEAT_SECONDS);
        const heat = 1 - age / CRATER_HEAT_SECONDS;
        const cx = Math.floor((c.x ?? 0) / TILE_SIZE);
        const cz = Math.floor((c.z ?? 0) / TILE_SIZE);
        const rTiles = Math.max(1, Math.ceil(((c.radius ?? 2.5) * 0.72) / TILE_SIZE));
        const r2 = rTiles * rTiles + 0.5;
        for (let dz = -rTiles; dz <= rTiles; dz++) {
          const tz = cz + dz;
          if (tz < 0 || tz >= size) continue;
          for (let dx = -rTiles; dx <= rTiles; dx++) {
            const tx = cx + dx;
            if (tx < 0 || tx >= size) continue;
            const d2 = dx * dx + dz * dz;
            if (d2 > r2) continue;
            const falloff = 1.0 - Math.sqrt(d2) / (rTiles + 0.5);
            const hByte = clamp(Math.round(heat * falloff * 255), 0, 255);
            const pIdx = (tz * size + tx) * 4 + 2;
            if (hByte > pix[pIdx]) pix[pIdx] = hByte;
          }
        }
      }
    }

    this._uploadMapTex(this.influenceTex, pix, size, size);
    this._lastInfluenceRevision = revision;
    this._lastInfluenceSim = sim;
    this._lastUnversionedCrater = latest;
    if (sim.terrainVersion !== undefined) {
      this._lastCraterTexVersion = sim.terrainVersion;
    }
    // Schedule one final clear even when the last ember expires between
    // regular samples. No periodic uploads remain once the field is cold.
    this._lastCraterHeatRefresh = simTime;
    this._nextCraterHeatRefresh =
      lastExpiry > simTime ? Math.min(nextRefresh, lastExpiry, simTime + CRATER_REFRESH_SECONDS) : nextRefresh;
  },

  _updateGroundLayers(this: RendererContext, sim: RenderSimulationLike | null | undefined): void {
    if (!this.groundLayers) return;
    const size = this.groundLayers.size;
    const ignoreFog = Boolean(this.ignoreFog);
    rewindGroundLayersIfTickWentBack(this.groundLayers, sim, sim?.map || this.map);
    // Buildings have their own stamps, so a building placed or destroyed reaches the
    // occluder channel on the next frame whether or not the light map changed.
    if (
      this.heightFieldTex &&
      syncGroundHeightFieldBuildings(
        this.groundLayers,
        sim,
        sim?.map || this.map,
        this.modelLibrary,
        getHeightFieldSyncOpts(this, sim, ignoreFog)
      )
    ) {
      uploadMapRect(
        this,
        this.heightFieldTex,
        this.groundLayers.heightFieldPixels,
        size,
        this.groundLayers.heightDirtyRect ?? null,
        2
      );
    }

    if (this.decalMapTex) {
      const decalRes = syncGroundDecalFogAndRules(this.groundLayers, sim, ignoreFog);
      if (decalRes.updated) {
        uploadMapRect(this, this.decalMapTex, this.groundLayers.decalPixels, size, decalRes.dirtyRect);
      }
    }

    if (!this.bakedLightTex) return;
    const res = syncGroundLightFogAndDestruction(this.groundLayers, sim, ignoreFog, this.staticProps);
    if (res.updated) {
      uploadMapRect(this, this.bakedLightTex, this.groundLayers.lightPixels, size, res.dirtyRect);
    }
  },

  _drawTerrainGBuffer(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    uiState: RenderUiStateLike | null | undefined
  ): void {
    if (!this.terrainMesh || !this.terrainMesh.vao) return;
    const gl = this.gl;
    const tProg = this.programs.terrainCel;
    if (!tProg) return;
    gl.useProgram(tProg);
    this._bindCommonLightingUniforms(tProg, camera, time);

    this._applyTerrainPlacementUniforms(tProg, sim, uiState);

    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.procTex.noiseTex);
    setStaticSampler(gl, tProg, 'uNoiseTex', tProg._uniforms.uNoiseTex, 4);

    if (tProg._uniforms.uTerrainDetail) {
      gl.activeTexture(gl.TEXTURE15);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.procTex.terrainDetailTex ?? null);
      setStaticSampler(gl, tProg, 'uTerrainDetail', tProg._uniforms.uTerrainDetail, 15);
    }
    const cover = groundCover[this.map?.mapTheme?.naturalSet ?? ''] ?? groundCover.urban_scrub;
    if (tProg._uniforms.uGroundCover) gl.uniform4fv(tProg._uniforms.uGroundCover, cover);
    const turf = tProg._uniforms['uTurf[0]'] ?? tProg._uniforms.uTurf;
    if (turf) gl.uniform3fv(turf, turfTones[this.map?.mapTheme?.naturalSet ?? ''] ?? turfTones.urban_scrub);

    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.rootTex);
    setStaticSampler(gl, tProg, 'uRootTex', tProg._uniforms.uRootTex, 5);

    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, this.biomeTex);
    setStaticSampler(gl, tProg, 'uBiomeTex', tProg._uniforms.uBiomeTex, 6);

    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, this.influenceTex);
    setStaticSampler(gl, tProg, 'uInfluenceTex', tProg._uniforms.uInfluenceTex, 7);

    if (this.snowTrackTex) {
      gl.activeTexture(gl.TEXTURE8);
      gl.bindTexture(gl.TEXTURE_2D, this.snowTrackTex);
      setStaticSampler(gl, tProg, 'uSnowTrackTex', tProg._uniforms.uSnowTrackTex, 8);
    }
    if (this.roadTex) {
      gl.activeTexture(gl.TEXTURE9);
      gl.bindTexture(gl.TEXTURE_2D, this.roadTex);
      setStaticSampler(gl, tProg, 'uRoadTex', tProg._uniforms.uRoadTex, 9);
    }
    if (this.bakedLightTex) {
      gl.activeTexture(gl.TEXTURE11);
      gl.bindTexture(gl.TEXTURE_2D, this.bakedLightTex);
      setStaticSampler(gl, tProg, 'uBakedLightTex', tProg._uniforms.uBakedLightTex, 11);
    }
    if (this.decalMapTex) {
      gl.activeTexture(gl.TEXTURE12);
      gl.bindTexture(gl.TEXTURE_2D, this.decalMapTex);
      setStaticSampler(gl, tProg, 'uDecalMapTex', tProg._uniforms.uDecalMapTex, 12);
    }
    if (this.decalAtlasTex) {
      gl.activeTexture(gl.TEXTURE13);
      gl.bindTexture(gl.TEXTURE_2D, this.decalAtlasTex);
      setStaticSampler(gl, tProg, 'uDecalAtlasTex', tProg._uniforms.uDecalAtlasTex, 13);
    }
    if (this.heightFieldTex && tProg._uniforms.uHeightFieldTex) {
      gl.activeTexture(gl.TEXTURE14);
      gl.bindTexture(gl.TEXTURE_2D, this.heightFieldTex);
      setStaticSampler(gl, tProg, 'uHeightFieldTex', tProg._uniforms.uHeightFieldTex, 14);
    }
    if (tProg._uniforms.uHasHeightField) {
      gl.uniform1f(tProg._uniforms.uHasHeightField, this.heightFieldTex ? 1.0 : 0.0);
    }

    gl.bindVertexArray(this.terrainMesh.vao);
    const size = this.mapSize;
    const expectedTotal = size * size * 6;
    const b = this._ambientCullBounds;
    if (
      b &&
      size > 0 &&
      this.terrainMesh.indexCount === expectedTotal &&
      b.maxZ > b.minZ &&
      Number.isFinite(b.minZ) &&
      Number.isFinite(b.maxZ)
    ) {
      const tzMin = clamp(Math.floor(b.minZ / TILE_SIZE) - 3, 0, size - 1);
      const tzMax = clamp(Math.ceil(b.maxZ / TILE_SIZE) + 3, 0, size - 1);
      const rowIndices = size * 6;
      const drawCount = (tzMax - tzMin + 1) * rowIndices;
      const offsetBytes = tzMin * rowIndices * (this.terrainMesh.indexType === gl.UNSIGNED_SHORT ? 2 : 4);
      gl.drawElements(gl.TRIANGLES, drawCount, this.terrainMesh.indexType || gl.UNSIGNED_INT, offsetBytes);
      this._stats.drawCalls++;
      this._stats.triangles += drawCount / 3;
    } else {
      gl.drawElements(gl.TRIANGLES, this.terrainMesh.indexCount, this.terrainMesh.indexType || gl.UNSIGNED_INT, 0);
      this._stats.drawCalls++;
      this._stats.triangles += this.terrainMesh.indexCount / 3;
    }
    // The ground's textures are still bound, so the rim only needs to know their units.
    const rim = this.programs.worldRim;
    if (rim) {
      gl.useProgram(rim);
      this._bindCommonLightingUniforms(rim, camera, time);
      setStaticSampler(gl, rim, 'uNoiseTex', rim._uniforms.uNoiseTex, 4);
      setStaticSampler(gl, rim, 'uTerrainDetail', rim._uniforms.uTerrainDetail, 15);
      setStaticSampler(gl, rim, 'uInfluenceTex', rim._uniforms.uInfluenceTex, 7);
      if (rim._uniforms.uGroundCover) gl.uniform4fv(rim._uniforms.uGroundCover, cover);
      drawUnderworld(this);
      gl.useProgram(tProg);
    }
    drawTerrainRelief(this);
  },
};
