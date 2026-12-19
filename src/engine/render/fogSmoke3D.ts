/**
 * Seamless tileable 3D Nubis-style Perlin-Worley + multi-octave Worley volumetric
 * smoke cloud volume (`48x48x48` RGBA8 WebGL2 `TEXTURE_3D`) for `composite.frag`.
 *
 * Channels (pure fluffy billowing clouds — zero marble/noodle ridges):
 *  - R: Broad Perlin-Worley cloud mass (massive irregular bulbous storm domes)
 *  - G: Medium cauliflower Worley puffs (freq 6 + 12) for varied billowing plumes
 *  - B: Fine fluffy Worley + fBm smoke wisps (freq 12 + 16 + 24) for crisp close-up edges
 *  - A: Smooth periodic 3D curl/wind potential (freq 3 + 6) for organic swirling motion
 *
 * Generated once on first upload and cached in a module-level `Uint8Array`
 * (zero per-frame allocations, zero sim mutation).
 */

export const SMOKE_NOISE_3D_SIZE = 48;

let _cachedSmokeVolume: Uint8Array | null = null;

function hashInt3(ix: number, iy: number, iz: number, salt: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647) + Math.imul(salt, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function buildWorleyGrid(freq: number, salt: number): Float32Array {
  const count = freq * freq * freq;
  const pts = new Float32Array(count * 3);
  let idx = 0;
  for (let z = 0; z < freq; z++) {
    for (let y = 0; y < freq; y++) {
      for (let x = 0; x < freq; x++) {
        pts[idx++] = 0.06 + 0.88 * hashInt3(x, y, z, salt);
        pts[idx++] = 0.06 + 0.88 * hashInt3(x, y, z, salt + 31);
        pts[idx++] = 0.06 + 0.88 * hashInt3(x, y, z, salt + 67);
      }
    }
  }
  return pts;
}

function samplePeriodicWorleyBillow(ux: number, uy: number, uz: number, freq: number, pts: Float32Array): number {
  const px = ux * freq;
  const py = uy * freq;
  const pz = uz * freq;
  const cx = Math.floor(px);
  const cy = Math.floor(py);
  const cz = Math.floor(pz);
  const fx = px - cx;
  const fy = py - cy;
  const fz = pz - cz;
  let minD2 = 9.0;
  for (let dz = -1; dz <= 1; dz++) {
    const nz = (cz + dz + freq) % freq;
    const zRow = nz * freq;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = (cy + dy + freq) % freq;
      const yRow = (zRow + ny) * freq;
      for (let dx = -1; dx <= 1; dx++) {
        const nx = (cx + dx + freq) % freq;
        const o = (yRow + nx) * 3;
        const ddx = dx + pts[o] - fx;
        const ddy = dy + pts[o + 1] - fy;
        const ddz = dz + pts[o + 2] - fz;
        const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
        if (d2 < minD2) minD2 = d2;
      }
    }
  }
  const billow = Math.max(0, 1.0 - Math.sqrt(minD2) * 1.04);
  return billow * billow * (3.0 - 2.0 * billow);
}

function samplePeriodicValue3D(ux: number, uy: number, uz: number, freq: number, salt: number): number {
  const px = ux * freq;
  const py = uy * freq;
  const pz = uz * freq;
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const z0 = Math.floor(pz);
  const tx = px - x0;
  const ty = py - y0;
  const tz = pz - z0;
  const sx = tx * tx * tx * (tx * (tx * 6.0 - 15.0) + 10.0);
  const sy = ty * ty * ty * (ty * (ty * 6.0 - 15.0) + 10.0);
  const sz = tz * tz * tz * (tz * (tz * 6.0 - 15.0) + 10.0);

  const ix0 = ((x0 % freq) + freq) % freq;
  const iy0 = ((y0 % freq) + freq) % freq;
  const iz0 = ((z0 % freq) + freq) % freq;
  const ix1 = (ix0 + 1) % freq;
  const iy1 = (iy0 + 1) % freq;
  const iz1 = (iz0 + 1) % freq;

  const c000 = hashInt3(ix0, iy0, iz0, salt);
  const c100 = hashInt3(ix1, iy0, iz0, salt);
  const c010 = hashInt3(ix0, iy1, iz0, salt);
  const c110 = hashInt3(ix1, iy1, iz0, salt);
  const c001 = hashInt3(ix0, iy0, iz1, salt);
  const c101 = hashInt3(ix1, iy0, iz1, salt);
  const c011 = hashInt3(ix0, iy1, iz1, salt);
  const c111 = hashInt3(ix1, iy1, iz1, salt);

  const x00 = c000 + (c100 - c000) * sx;
  const x10 = c010 + (c110 - c010) * sx;
  const x01 = c001 + (c101 - c001) * sx;
  const x11 = c011 + (c111 - c011) * sx;
  const y0v = x00 + (x10 - x00) * sy;
  const y1v = x01 + (x11 - x01) * sy;
  return y0v + (y1v - y0v) * sz;
}

function clampByte(v: number): number {
  const n = Math.round(v * 255);
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

/**
 * Generates (once) and caches the seamless `48x48x48` RGBA8 fluffy volumetric smoke noise array.
 */
export function getSmokeNoise3DData(): Uint8Array {
  if (_cachedSmokeVolume) return _cachedSmokeVolume;
  const N = SMOKE_NOISE_3D_SIZE;
  const invN = 1 / N;
  const out = new Uint8Array(N * N * N * 4);

  const w4 = buildWorleyGrid(4, 17);
  const w6 = buildWorleyGrid(6, 103);
  const w12 = buildWorleyGrid(12, 239);
  const w16 = buildWorleyGrid(16, 409);

  let o = 0;
  for (let z = 0; z < N; z++) {
    const uz = (z + 0.5) * invN;
    for (let y = 0; y < N; y++) {
      const uy = (y + 0.5) * invN;
      for (let x = 0; x < N; x++) {
        const ux = (x + 0.5) * invN;

        const p3 = samplePeriodicValue3D(ux, uy, uz, 3, 131);
        const p6 = samplePeriodicValue3D(ux, uy, uz, 6, 313);
        const p24 = samplePeriodicValue3D(ux, uy, uz, 24, 733);
        const perlinFbm = p3 * 0.65 + p6 * 0.35;

        // Slight organic warp breaks up regular cellular grid spacing while keeping fluffy rounded cloud lobes
        const wx = (ux + (p3 - 0.5) * 0.09 + 1) % 1;
        const wy = (uy + (p6 - 0.5) * 0.07 + 1) % 1;
        const wz = (uz + (p3 - 0.5) * 0.09 + 1) % 1;

        const b4 = samplePeriodicWorleyBillow(wx, wy, wz, 4, w4);
        const b6 = samplePeriodicWorleyBillow(wx, wy, wz, 6, w6);
        const b12 = samplePeriodicWorleyBillow(ux, uy, uz, 12, w12);
        const b16 = samplePeriodicWorleyBillow(ux, uy, uz, 16, w16);

        // R: Nubis Perlin-Worley macro cloud mass (fluffy asymmetric bulbous cloud towers)
        const macroWorley = b4 * 0.65 + b6 * 0.35;
        const perlinWorley = Math.min(1, Math.max(0, perlinFbm * 0.48 + macroWorley * 0.68 - 0.08));

        // G: Medium cauliflower smoke puffs (fluffy, distinct billowing lobes)
        const medBillow = b6 * 0.6 + b12 * 0.4;

        // B: Crisp fine smoky tufts & airy edge erosion for close-up fidelity
        const fineTuft = b12 * 0.44 + b16 * 0.36 + p24 * 0.2;

        // A: Smooth periodic stream-function potential for local eddies & regional wind variation
        const curlPot =
          samplePeriodicValue3D((ux + 0.37) % 1, (uy + 0.19) % 1, (uz + 0.63) % 1, 3, 941) * 0.68 +
          samplePeriodicValue3D((ux + 0.11) % 1, (uy + 0.53) % 1, (uz + 0.29) % 1, 6, 1087) * 0.32;

        out[o++] = clampByte(perlinWorley);
        out[o++] = clampByte(medBillow);
        out[o++] = clampByte(fineTuft);
        out[o++] = clampByte(curlPot);
      }
    }
  }

  _cachedSmokeVolume = out;
  return out;
}

/**
 * Uploads the cached seamless 3D volumetric smoke noise to a WebGL2 `TEXTURE_3D`.
 * Returns `null` if the context does not expose WebGL2 `texImage3D` (e.g. minimal mock GL).
 */
export function createSmokeNoise3DTexture(gl: WebGL2RenderingContext | null | undefined): WebGLTexture | null {
  if (!gl || typeof gl.createTexture !== 'function' || typeof gl.texImage3D !== 'function' || !gl.TEXTURE_3D) {
    return null;
  }
  const tex = gl.createTexture();
  if (!tex) return null;
  const data = getSmokeNoise3DData();
  const N = SMOKE_NOISE_3D_SIZE;
  gl.bindTexture(gl.TEXTURE_3D, tex);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.REPEAT);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, N, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.bindTexture(gl.TEXTURE_3D, null);
  return tex;
}
