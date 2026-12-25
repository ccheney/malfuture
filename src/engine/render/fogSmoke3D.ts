import { bakedPixels } from '../bakedPixels.js';
import { SMOKE_NOISE_3D_SIZE } from './smokeNoise.js';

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
  const data = bakedPixels('smokeNoise');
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
