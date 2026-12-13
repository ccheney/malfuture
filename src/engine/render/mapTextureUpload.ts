import type { TextureChanges } from '../../game/sim/textureChanges.js';
import type { GroundDirtyRect } from './groundLayers.js';
import type { RendererContext } from './programsAndBuffers.js';

const pending: GroundDirtyRect = { x0: 0, z0: 0, x1: 0, z1: 0 };

/** Consume the result immediately. Replaced sources and expired history require a full upload. */
export function nextMapRect(
  changes: Readonly<TextureChanges> | undefined,
  lastRef: unknown,
  lastRevision: number
): GroundDirtyRect | null {
  return changes && changes === lastRef && changes.boundsSince(lastRevision, pending) ? pending : null;
}

/** WebGL 2 can read the rectangle directly from the full RGBA grid. */
export function uploadMapRect(
  ctx: RendererContext,
  tex: WebGLTexture | null,
  pixels: Uint8Array,
  size: number,
  rect: GroundDirtyRect | null
): void {
  const gl = ctx.gl;
  if (
    !rect ||
    pixels.length !== size * size * 4 ||
    (rect.x0 === 0 && rect.z0 === 0 && rect.x1 === size - 1 && rect.z1 === size - 1) ||
    gl.UNPACK_ROW_LENGTH === undefined ||
    typeof gl.pixelStorei !== 'function'
  ) {
    ctx._uploadMapTex(tex, pixels, size, size);
    return;
  }
  const width = rect.x1 - rect.x0 + 1;
  const height = rect.z1 - rect.z0 + 1;
  const offset = (rect.z0 * size + rect.x0) * 4;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  if (width !== size) gl.pixelStorei(gl.UNPACK_ROW_LENGTH, size);
  try {
    gl.texSubImage2D(gl.TEXTURE_2D, 0, rect.x0, rect.z0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels, offset);
  } finally {
    if (width !== size) gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
}
