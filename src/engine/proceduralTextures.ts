/**
 * Procedural tileable comic cross-hatch, halftone, panel ink atlas, noise, and map data textures.
 * Zero external image assets.
 */

import { terrainInkPixels, TERRAIN_INK_LAYERS, TERRAIN_INK_SIZE } from './render/terrainInk.js';
import { SeededRNG, clamp } from './math.js';
import { applyTextureAnisotropy, createTexture2D } from './gl.js';

export interface ProceduralTexturePack {
  hatchTex: WebGLTexture | null;
  noiseTex: WebGLTexture | null;
  /** Ground art, one `TEXTURE_2D_ARRAY` layer per surface (see `render/terrainInk.ts`). */
  terrainDetailTex: WebGLTexture | null;
  panelInkTex: WebGLTexture | null;
  dispose(): void;
}

export interface MapDataTextureOptions {
  magFilter?: number;
  maxLevel?: number | null;
  anisotropy?: number | null;
  generateMipmap?: boolean;
}

/**
 * Tileable 2D periodic value noise in [0, 1] with wrap-around lattice size `period`.
 */
function makePeriodicGrid(period: number, seed: number): (u: number, v: number) => number {
  const rng = new SeededRNG(seed);
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i++) {
    grid[i] = rng.next();
  }
  return (u: number, v: number): number => {
    const x = (((u % 1) + 1) % 1) * period;
    const y = (((v % 1) + 1) % 1) * period;
    const x0 = Math.floor(x) % period;
    const y0 = Math.floor(y) % period;
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;
    const fx = x - Math.floor(x);
    const fy = y - Math.floor(y);
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);

    const n00 = grid[y0 * period + x0];
    const n10 = grid[y0 * period + x1];
    const n01 = grid[y1 * period + x0];
    const n11 = grid[y1 * period + x1];

    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  };
}

/**
 * Tileable 2D periodic Worley/Voronoi edge distance (F2 - F1) for organic stone/concrete fractures.
 */
function makePeriodicWorleyEdge(cells: number, seed: number): (u: number, v: number) => number {
  const rng = new SeededRNG(seed);
  const px = new Float32Array(cells * cells);
  const py = new Float32Array(cells * cells);
  for (let i = 0; i < cells * cells; i++) {
    px[i] = 0.14 + rng.next() * 0.72;
    py[i] = 0.14 + rng.next() * 0.72;
  }

  return (u: number, v: number): number => {
    const gx = (((u % 1) + 1) % 1) * cells;
    const gy = (((v % 1) + 1) % 1) * cells;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    let f1 = 99.0;
    let f2 = 99.0;

    for (let oy = -1; oy <= 1; oy++) {
      const cy = (iy + oy + cells) % cells;
      for (let ox = -1; ox <= 1; ox++) {
        const cx = (ix + ox + cells) % cells;
        const idx = cy * cells + cx;
        const sx = ix + ox + px[idx];
        const sy = iy + oy + py[idx];
        const dx = sx - gx;
        const dy = sy - gy;
        const d = Math.hypot(dx, dy);
        if (d < f1) {
          f2 = f1;
          f1 = d;
        } else if (d < f2) {
          f2 = d;
        }
      }
    }
    return f2 - f1;
  };
}

/**
 * Generate a seamlessly tileable 256x256 comic cross-hatch + Ben-Day halftone texture.
 *   R: 45-deg diagonal comic ink hatching (1 = paper, 0 = ink stroke)
 *   G: Cross-hatched +/-45-deg ink strokes for deep shadow bands
 *   B: Comic halftone dot screen
 *   A: Subtle paper fiber grain
 */
function createRepeatingProceduralTexture(
  gl: WebGL2RenderingContext,
  size: number,
  data: Uint8Array
): WebGLTexture | null {
  return createTexture2D(gl, size, size, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, data, {
    minFilter: gl.LINEAR_MIPMAP_LINEAR,
    magFilter: gl.LINEAR,
    wrapS: gl.REPEAT,
    wrapT: gl.REPEAT,
    anisotropy: 8,
  });
}

export function createHatchTexture(gl: WebGL2RenderingContext, size = 256): WebGLTexture | null {
  const data = new Uint8Array(size * size * 4);
  const wobbleSampler = makePeriodicGrid(16, 4109);
  const grainSampler = makePeriodicGrid(64, 9012);

  const tau = Math.PI * 2;
  const diagFreq = 13; // integer cycles per tile -> zero seams, crisp at RTS camera height
  const dotFreq = 12;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const wobble = (wobbleSampler(u, v) - 0.5) * 0.24;
      const grain = grainSampler(u, v);

      // Primary 45-degree diagonal pen hatching (bolder ink strokes for RTS readability)
      const p1 = Math.sin(tau * diagFreq * (u + v) + wobble * tau);
      const line1 = clamp((p1 + 0.18) * 3.6, 0, 1);

      // Secondary -45-degree cross-hatch
      const p2 = Math.sin(tau * diagFreq * (u - v) - wobble * tau * 0.8);
      const line2 = clamp((p2 + 0.3) * 3.6, 0, 1);
      const cross = Math.min(line1, line2);

      // Ben-Day halftone dot lattice (rotated 45 deg via u+v / u-v)
      const hu = ((u + v) * dotFreq) % 1;
      const hv = ((((u - v) * dotFreq) % 1) + 1) % 1;
      const dx = hu - 0.5;
      const dy = hv - 0.5;
      const dist = Math.hypot(dx, dy);
      const halftone = clamp((dist - 0.28) * 8.0, 0, 1);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(line1 * 255);
      data[idx + 1] = Math.round(cross * 255);
      data[idx + 2] = Math.round(halftone * 255);
      data[idx + 3] = Math.round(clamp(0.78 + grain * 0.22, 0, 1) * 255);
    }
  }

  return createRepeatingProceduralTexture(gl, size, data);
}

/**
 * Generate a seamlessly tileable 512x512 Moebius / Ligne-Claire Panel Ink & Surface Atlas:
 *   R: Crisp hand-inked industrial metal panel seams, recessed sub-panels, louvers, and rivet dots (0.0 ink line, 1.0 clean)
 *   G: Organic concrete/stone fracture cracks & dry stipple dots (0.0 ink crack/dot, 1.0 clean)
 *   B: Animated comic water-ripple contour noise
 *   A: Warm Moebius brush variation
 */
export function createPanelInkTexture(gl: WebGL2RenderingContext, size = 512): WebGLTexture | null {
  const data = new Uint8Array(size * size * 4);
  const wobbleA = makePeriodicGrid(24, 5101);
  const wobbleB = makePeriodicGrid(48, 5202);
  const crackWarpU = makePeriodicGrid(10, 6103);
  const crackWarpV = makePeriodicGrid(10, 6204);
  const worleyMajor = makePeriodicWorleyEdge(6, 6305);
  const worleyMinor = makePeriodicWorleyEdge(12, 6406);
  const stippleGrid = makePeriodicGrid(96, 6507);
  const waterN1 = makePeriodicGrid(6, 7108);
  const waterN2 = makePeriodicGrid(12, 7209);
  const waterN3 = makePeriodicGrid(24, 7310);
  const brushN1 = makePeriodicGrid(6, 8111);
  const brushN2 = makePeriodicGrid(16, 8212);
  const brushN3 = makePeriodicGrid(32, 8313);

  const smoothLine = (dist: number, halfWidth: number, feather: number): number =>
    clamp((dist - halfWidth) / feather, 0, 1);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // ---- R: Industrial Metal Panel Seams, Recessed Sub-Panels, Louvers & Rivets ----
      const wX = (wobbleA(u, v) - 0.5) * 0.0045 + (wobbleB(u, v) - 0.5) * 0.002;
      const wY = (wobbleA(u + 0.37, v + 0.61) - 0.5) * 0.0045 + (wobbleB(u + 0.19, v + 0.73) - 0.5) * 0.002;
      const wu = (((u + wX) % 1) + 1) % 1;
      const wv = (((v + wY) % 1) + 1) % 1;

      // 4x4 primary architectural plating grid
      const grid = 4;
      const gu = wu * grid;
      const gv = wv * grid;
      const cellX = Math.floor(gu) % grid;
      const cellY = Math.floor(gv) % grid;
      const lu = gu - Math.floor(gu); // [0, 1) inside cell
      const lv = gv - Math.floor(gv);
      const cellHash = ((cellX * 73 + cellY * 139) % 16) / 16;

      // Primary cell perimeter seam
      const edgeD = Math.min(lu, 1.0 - lu, lv, 1.0 - lv);
      let panelInk = smoothLine(edgeD, 0.011, 0.014);

      // Subtle recessed panel shading along top/left edges
      const recessShade = lu > 0.06 && lu < 0.94 && lv > 0.06 && lv < 0.94 && cellHash > 0.45 ? 0.94 : 1.0;

      // Asymmetric secondary sub-panel seams per cell
      if (cellHash < 0.35) {
        // Horizontal sub-panel seam + vertical divider
        panelInk = Math.min(panelInk, smoothLine(Math.abs(lv - 0.38), 0.008, 0.012));
        if (lv > 0.38) {
          panelInk = Math.min(panelInk, smoothLine(Math.abs(lu - 0.55), 0.008, 0.012));
        }
      } else if (cellHash < 0.68) {
        // Inset mechanical hatch rectangle
        const boxD = Math.max(Math.abs(lu - 0.5) - 0.3, Math.abs(lv - 0.5) - 0.26);
        panelInk = Math.min(panelInk, smoothLine(Math.abs(boxD), 0.009, 0.012));
      } else {
        // Vertical seam + louver vents in lower half
        panelInk = Math.min(panelInk, smoothLine(Math.abs(lu - 0.42), 0.008, 0.012));
        if (lu > 0.48 && lu < 0.88 && lv > 0.16 && lv < 0.52) {
          const slat = Math.abs(((lv * 16.0) % 1) - 0.5);
          panelInk = Math.min(panelInk, smoothLine(slat, 0.08, 0.09) * 0.72 + 0.28);
        }
      }

      // Crisp corner rivet dots
      const rInset = 0.085;
      const rx = Math.min(Math.abs(lu - rInset), Math.abs(lu - (1.0 - rInset)));
      const ry = Math.min(Math.abs(lv - rInset), Math.abs(lv - (1.0 - rInset)));
      const rivetDist = Math.hypot(rx, ry);
      const rivet = smoothLine(rivetDist, 0.014, 0.012);
      panelInk = Math.min(panelInk, rivet * 0.82 + 0.18) * recessShade;

      // ---- G: Organic Concrete/Stone Fracture Cracks & Dry Stipple Dots ----
      const cwU = u + (crackWarpU(u, v) - 0.5) * 0.085;
      const cwV = v + (crackWarpV(u, v) - 0.5) * 0.085;
      const edgeMajor = worleyMajor(cwU, cwV);
      const edgeMinor = worleyMinor(cwU + 0.17, cwV + 0.41);
      const crackMajor = smoothLine(edgeMajor, 0.012, 0.022);
      const crackMinor = smoothLine(edgeMinor, 0.008, 0.018);
      const crackMask = Math.min(crackMajor, crackMinor * 0.65 + 0.35);

      const stipple = stippleGrid(u, v);
      const dotMask = stipple > 0.83 ? 1.0 - clamp((stipple - 0.83) * 5.2, 0, 0.72) : 1.0;
      const stoneG = clamp(crackMask * dotMask, 0, 1);

      // ---- B: Animated Comic Water-Ripple Contour Noise ----
      const wn = waterN1(u, v) * 0.48 + waterN2(u, v) * 0.34 + waterN3(u, v) * 0.18;
      // Smooth wave field with crisp contour ridges when sampled twice in shader
      const contour = 0.5 + 0.5 * Math.sin(wn * Math.PI * 4.0);
      const waterB = clamp(wn * 0.62 + contour * 0.38, 0, 1);

      // ---- A: Warm Moebius Brush Variation (integer U/V periods so REPEAT wrap is seamless) ----
      const brush = brushN1(u + v, v) * 0.45 + brushN2(u, v * 2) * 0.35 + brushN3(u, v) * 0.2;
      const brushA = clamp(0.45 + brush * 0.55, 0, 1);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(clamp(panelInk, 0, 1) * 255);
      data[idx + 1] = Math.round(stoneG * 255);
      data[idx + 2] = Math.round(waterB * 255);
      data[idx + 3] = Math.round(brushA * 255);
    }
  }

  return createRepeatingProceduralTexture(gl, size, data);
}

/**
 * Generate a seamlessly tileable 128x128 multi-channel procedural noise texture
 * for terrain color variation, Vitrix root veins, and marsh shimmer.
 *   R: Smooth fBm noise
 *   G: Sharp ridge/vein noise (primary subterranean Vitrix roots)
 *   B: Fine ridge/crack noise (secondary root tendrils & concrete cracks)
 *   A: High-frequency surface grain
 */
export function createNoiseTexture(gl: WebGL2RenderingContext, size = 128): WebGLTexture | null {
  const data = new Uint8Array(size * size * 4);
  const n4 = makePeriodicGrid(4, 101);
  const n8 = makePeriodicGrid(8, 202);
  const n16 = makePeriodicGrid(16, 303);
  const n32 = makePeriodicGrid(32, 404);
  const n64 = makePeriodicGrid(64, 505);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const a = n4(u, v);
      const b = n8(u, v);
      const c = n16(u, v);
      const d = n32(u, v);
      const e = n64(u, v);

      const fbm = a * 0.42 + b * 0.3 + c * 0.18 + d * 0.1;
      const ridge1 = 1.0 - Math.abs(2.0 * (b * 0.55 + c * 0.45) - 1.0);
      const vein1 = Math.pow(clamp(ridge1, 0, 1), 3.2);

      const ridge2 = 1.0 - Math.abs(2.0 * (c * 0.5 + d * 0.5) - 1.0);
      const vein2 = Math.pow(clamp(ridge2, 0, 1), 3.6);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(clamp(fbm, 0, 1) * 255);
      data[idx + 1] = Math.round(clamp(vein1, 0, 1) * 255);
      data[idx + 2] = Math.round(clamp(vein2, 0, 1) * 255);
      data[idx + 3] = Math.round(clamp(e, 0, 1) * 255);
    }
  }

  return createRepeatingProceduralTexture(gl, size, data);
}

/**
 * Create a dynamic RGBA8 map-grid data texture (e.g., 80x80 for uFogTex or uRootTex).
 */
export function createMapDataTexture(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  filter: number = gl.LINEAR,
  options: MapDataTextureOptions = {}
): WebGLTexture | null {
  const initial = new Uint8Array(width * height * 4);
  const isMipFilter =
    filter === gl.LINEAR_MIPMAP_LINEAR ||
    filter === gl.LINEAR_MIPMAP_NEAREST ||
    filter === gl.NEAREST_MIPMAP_LINEAR ||
    filter === gl.NEAREST_MIPMAP_NEAREST;
  return createTexture2D(gl, width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, initial, {
    minFilter: filter,
    magFilter: options.magFilter ?? (isMipFilter ? gl.LINEAR : filter),
    wrapS: gl.CLAMP_TO_EDGE,
    wrapT: gl.CLAMP_TO_EDGE,
    maxLevel: options.maxLevel ?? null,
    anisotropy: options.anisotropy ?? null,
    generateMipmap: options.generateMipmap ?? isMipFilter,
  });
}

/**
 * Regenerate mipmaps and refresh anisotropic filtering after sub-image upload on a mipmapped map texture.
 */
export function refreshMapTextureMipmaps(gl: WebGL2RenderingContext, tex: WebGLTexture | null, anisotropy = 8): void {
  if (!tex || typeof gl.bindTexture !== 'function') return;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  if (anisotropy > 1) {
    applyTextureAnisotropy(gl, anisotropy);
  }
  gl.generateMipmap?.(gl.TEXTURE_2D);
  gl.bindTexture(gl.TEXTURE_2D, null);
}

/** Upload the ground art as one repeating, mipmapped array. Returns null on a context without 3D uploads. */
function createTerrainInkTexture(gl: WebGL2RenderingContext): WebGLTexture | null {
  if (typeof gl.texImage3D !== 'function' || !gl.TEXTURE_2D_ARRAY) return null;
  const tex = gl.createTexture();
  if (!tex) return null;
  const target = gl.TEXTURE_2D_ARRAY;
  const size = TERRAIN_INK_SIZE;
  gl.bindTexture(target, tex);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.REPEAT);
  const aniso = gl._anisoExt;
  if (aniso) {
    gl.texParameterf(target, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl._caps?.maxAnisotropy ?? 1));
  }
  const pixels = terrainInkPixels();
  gl.texImage3D(target, 0, gl.RGBA8, size, size, TERRAIN_INK_LAYERS, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  gl.generateMipmap(target);
  gl.bindTexture(target, null);
  return tex;
}

/**
 * Create the full procedural texture pack used by ComicRenderer.
 */
export function createProceduralTextures(gl: WebGL2RenderingContext): ProceduralTexturePack {
  const hatchTex = createHatchTexture(gl, 256);
  const noiseTex = createNoiseTexture(gl, 128);
  const panelInkTex = createPanelInkTexture(gl, 512);
  const terrainDetailTex = createTerrainInkTexture(gl);
  return {
    hatchTex,
    noiseTex,
    panelInkTex,
    terrainDetailTex,
    dispose(): void {
      gl.deleteTexture(hatchTex);
      gl.deleteTexture(noiseTex);
      gl.deleteTexture(panelInkTex);
      gl.deleteTexture(terrainDetailTex);
    },
  };
}
