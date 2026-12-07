/**
 * Shared canvas, WebGL2 mipmapped texture, DPR, and HTML-in-Canvas teardown helpers
 * used by `HtmlSignageAtlas` and `WayfindingAtlas`.
 */
import { createTexture2D } from './gl.js';

export interface DrawableCanvasLike extends HTMLCanvasElement {
  requestPaint?: () => void;
}

export interface DrawableWebGL2Context extends WebGL2RenderingContext {
  texElementSubImage2D?: (
    target: number,
    level: number,
    xoffset: number,
    yoffset: number,
    formatOrElement: number | HTMLElement,
    type?: number,
    element?: HTMLElement
  ) => void;
}

export function createAtlasCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas | null {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(w, h);
  }
  return null;
}

export function createMipmappedAtlasTexture(
  gl: WebGL2RenderingContext,
  width: number,
  height: number
): WebGLTexture | null {
  const glAny = gl as unknown as {
    LINEAR_MIPMAP_LINEAR?: number;
    LINEAR?: number;
  };
  const minFilter = glAny.LINEAR_MIPMAP_LINEAR ?? glAny.LINEAR ?? 0x2703;
  return createTexture2D(gl, width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, {
    minFilter,
    magFilter: gl.LINEAR,
    wrapS: gl.CLAMP_TO_EDGE,
    wrapT: gl.CLAMP_TO_EDGE,
  });
}

export function generateTextureMipmapsSafe(
  gl: WebGL2RenderingContext | null | undefined,
  texture: WebGLTexture | null | undefined
): void {
  if (!gl || !texture || gl.isContextLost?.()) return;
  if (typeof gl.generateMipmap !== 'function') return;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.bindTexture(gl.TEXTURE_2D, null);
}

export function getRawDevicePixelRatio(): number {
  return typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
    ? Math.max(1, window.devicePixelRatio)
    : 1;
}

export function getAtlasMaxTextureSize(gl: WebGL2RenderingContext | null | undefined): number {
  return gl?._caps?.maxTextureSize && gl._caps.maxTextureSize > 0 ? gl._caps.maxTextureSize : 8192;
}

export function getEffectiveAtlasDpr(gl: WebGL2RenderingContext | null | undefined, width: number): number {
  const raw = getRawDevicePixelRatio();
  const maxTex = getAtlasMaxTextureSize(gl);
  return Math.min(raw, Math.max(1, maxTex / Math.max(1, width)));
}

export function fitsMaxTexForHtmlInCanvas(gl: WebGL2RenderingContext | null | undefined, width: number): boolean {
  return Math.round(width * getRawDevicePixelRatio()) <= getAtlasMaxTextureSize(gl);
}

export function detachAtlasDomBackend(
  canvas: DrawableCanvasLike | null,
  boundOnPaint: ((ev?: Event & { changedElements?: unknown[] }) => void) | null,
  atlasEl: HTMLDivElement | null
): void {
  if (canvas && boundOnPaint) {
    canvas.removeEventListener('paint', boundOnPaint);
  }
  if (atlasEl && atlasEl.parentNode) {
    atlasEl.parentNode.removeChild(atlasEl);
  }
}

export function applyAtlasTextureAnisotropy(
  gl: WebGL2RenderingContext | null | undefined,
  texture: WebGLTexture | null | undefined,
  alreadyBound = false
): void {
  const glExt = gl as
    | (WebGL2RenderingContext & {
        getExtension?: (name: string) => {
          TEXTURE_MAX_ANISOTROPY_EXT: number;
          MAX_TEXTURE_MAX_ANISOTROPY_EXT: number;
        } | null;
        getParameter?: (pname: number) => number;
      })
    | null
    | undefined;
  if (!glExt || !texture || glExt.isContextLost?.()) return;
  if (!alreadyBound) glExt.bindTexture(glExt.TEXTURE_2D, texture);
  const anisoExt =
    glExt.getExtension?.('EXT_texture_filter_anisotropic') ||
    glExt.getExtension?.('WEBKIT_EXT_texture_filter_anisotropic');
  if (anisoExt && typeof glExt.getParameter === 'function') {
    const maxAniso = glExt.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
    if (Number.isFinite(maxAniso) && maxAniso >= 2) {
      glExt.texParameterf(glExt.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, maxAniso));
    }
  }
  if (!alreadyBound) glExt.bindTexture(glExt.TEXTURE_2D, null);
}

export function allocateAtlasTextureStorage(
  gl: WebGL2RenderingContext,
  texture: WebGLTexture,
  targetW: number,
  targetH: number
): void {
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, targetW, targetH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  applyAtlasTextureAnisotropy(gl, texture, true);
  if (typeof gl.generateMipmap === 'function') {
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  gl.bindTexture(gl.TEXTURE_2D, null);
}

export function deleteAtlasTexture(
  gl: WebGL2RenderingContext | null | undefined,
  texture: WebGLTexture | null | undefined,
  freeGpu: boolean
): void {
  if (freeGpu && texture && gl && !gl.isContextLost?.()) {
    gl.deleteTexture(texture);
  }
}
