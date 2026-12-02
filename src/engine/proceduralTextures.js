/**
 * Procedural tileable comic cross-hatch, halftone, noise, and map data textures.
 * Zero external image assets.
 */

import { SeededRNG, clamp } from './math.js';
import { createTexture2D } from './gl.js';

/**
 * Tileable 2D periodic value noise in [0, 1] with wrap-around lattice size `period`.
 */
function makePeriodicGrid(period, seed) {
  const rng = new SeededRNG(seed);
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i++) {
    grid[i] = rng.next();
  }
  return (u, v) => {
    const x = ((u % 1) + 1) % 1 * period;
    const y = ((v % 1) + 1) % 1 * period;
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
 * Generate a seamlessly tileable 256x256 comic cross-hatch + Ben-Day halftone texture.
 *   R: 45-deg diagonal comic ink hatching (1 = paper, 0 = ink stroke)
 *   G: Cross-hatched +/-45-deg ink strokes for deep shadow bands
 *   B: Comic halftone dot screen
 *   A: Subtle paper fiber grain
 */
export function createHatchTexture(gl, size = 256) {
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
      const line2 = clamp((p2 + 0.30) * 3.6, 0, 1);
      const cross = Math.min(line1, line2);

      // Ben-Day halftone dot lattice (rotated 45 deg via u+v / u-v)
      const hu = ((u + v) * dotFreq) % 1;
      const hv = (((u - v) * dotFreq) % 1 + 1) % 1;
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

  const tex = createTexture2D(
    gl,
    size,
    size,
    gl.RGBA8,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    data,
    {
      minFilter: gl.LINEAR_MIPMAP_LINEAR,
      magFilter: gl.LINEAR,
      wrapS: gl.REPEAT,
      wrapT: gl.REPEAT,
    },
  );
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

/**
 * Generate a seamlessly tileable 128x128 multi-channel procedural noise texture
 * for terrain color variation, Vitrix root veins, and marsh shimmer.
 *   R: Smooth fBm noise
 *   G: Sharp ridge/vein noise (primary subterranean Vitrix roots)
 *   B: Fine ridge/crack noise (secondary root tendrils & concrete cracks)
 *   A: High-frequency surface grain
 */
export function createNoiseTexture(gl, size = 128) {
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

      const fbm = a * 0.42 + b * 0.30 + c * 0.18 + d * 0.10;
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

  const tex = createTexture2D(
    gl,
    size,
    size,
    gl.RGBA8,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    data,
    {
      minFilter: gl.LINEAR_MIPMAP_LINEAR,
      magFilter: gl.LINEAR,
      wrapS: gl.REPEAT,
      wrapT: gl.REPEAT,
    },
  );
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

/**
 * Create a dynamic RGBA8 map-grid data texture (e.g., 80x80 for uFogTex or uRootTex).
 */
export function createMapDataTexture(gl, width, height, filter = gl.LINEAR) {
  const initial = new Uint8Array(width * height * 4);
  return createTexture2D(
    gl,
    width,
    height,
    gl.RGBA8,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    initial,
    {
      minFilter: filter,
      magFilter: filter,
      wrapS: gl.CLAMP_TO_EDGE,
      wrapT: gl.CLAMP_TO_EDGE,
    },
  );
}

/**
 * Create the full procedural texture pack used by ComicRenderer.
 */
export function createProceduralTextures(gl) {
  const hatchTex = createHatchTexture(gl, 256);
  const noiseTex = createNoiseTexture(gl, 128);
  return {
    hatchTex,
    noiseTex,
    dispose() {
      gl.deleteTexture(hatchTex);
      gl.deleteTexture(noiseTex);
    },
  };
}
