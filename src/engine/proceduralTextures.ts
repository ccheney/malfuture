/**
 * Procedural tileable comic cross-hatch, halftone, panel ink atlas, noise, and map data textures.
 * Zero external image assets.
 */

import { bakedPixels, reliefPixels } from './bakedPixels.js';
import { makePeriodicGrid, PANEL_INK_SIZE } from './render/panelInk.js';
import { SURFACE_ART_LAYERS } from './render/surfaceRelief.js';
import { TERRAIN_INK_LAYERS, TERRAIN_INK_SIZE } from './render/terrainInk.js';
import { clamp } from './math.js';
import { applyTextureAnisotropy, createTexture2D } from './gl.js';

export interface ProceduralTexturePack {
  hatchTex: WebGLTexture | null;
  noiseTex: WebGLTexture | null;
  /** Ink plates and carved relief in one array (see `render/terrainInk.ts` and `render/surfaceRelief.ts`). */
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

/** Upload the ink plates and their relief as one repeating, mipmapped array. Returns null on a context without 3D uploads. */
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
  const fill = (from: number, layers: number, pixels: Uint8Array): void =>
    gl.texSubImage3D(target, 0, 0, 0, from, size, size, layers, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  gl.texImage3D(target, 0, gl.RGBA8, size, size, SURFACE_ART_LAYERS, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  fill(0, TERRAIN_INK_LAYERS, bakedPixels('terrainInk'));
  const reliefLayers = SURFACE_ART_LAYERS - TERRAIN_INK_LAYERS;
  const relief = reliefPixels((pixels) => {
    // The context may be gone by now, or the renderer that asked for this.
    if (!gl.isTexture(tex)) return;
    gl.bindTexture(target, tex);
    fill(TERRAIN_INK_LAYERS, reliefLayers, pixels);
    gl.generateMipmap(target);
    gl.bindTexture(target, null);
  });
  // Middle grey is a flat, plain surface.
  fill(TERRAIN_INK_LAYERS, reliefLayers, relief ?? new Uint8Array(size * size * 4 * reliefLayers).fill(128));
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
  const panelInkTex = createRepeatingProceduralTexture(gl, PANEL_INK_SIZE, bakedPixels('panelInk'));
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
