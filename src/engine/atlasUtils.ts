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

/** Sent to the game canvas when a late image changed an atlas outside a frame, so a held picture is drawn again. */
export const ATLAS_CHANGED_EVENT = 'atlaschanged';

export function announceAtlasChange(canvas: EventTarget | null | undefined): void {
  if (typeof Event === 'function') canvas?.dispatchEvent?.(new Event(ATLAS_CHANGED_EVENT));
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
  const tex = createTexture2D(gl, width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, {
    minFilter,
    magFilter: gl.LINEAR,
    wrapS: gl.CLAMP_TO_EDGE,
    wrapT: gl.CLAMP_TO_EDGE,
  });
  applyAtlasTextureAnisotropy(gl, tex, false);
  return tex;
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

export function getHtmlInCanvasRasterScale(gl: WebGL2RenderingContext | null | undefined): number {
  const raw = getRawDevicePixelRatio();
  const canvas = gl?.canvas as HTMLCanvasElement | undefined;
  if (canvas && typeof canvas.getBoundingClientRect === 'function' && canvas.width > 0 && canvas.height > 0) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 1 && rect.height > 1) {
      const scale = Math.max(canvas.width / rect.width, canvas.height / rect.height);
      if (Number.isFinite(scale) && scale > 0) return scale;
    }
  }
  return raw;
}

export function getEffectiveAtlasDpr(gl: WebGL2RenderingContext | null | undefined, width: number): number {
  const raw = getHtmlInCanvasRasterScale(gl);
  const maxTex = getAtlasMaxTextureSize(gl);
  return Math.min(raw, Math.max(1, maxTex / Math.max(1, width)));
}

export function fitsMaxTexForHtmlInCanvas(gl: WebGL2RenderingContext | null | undefined, width: number): boolean {
  return Math.ceil(width * getHtmlInCanvasRasterScale(gl)) <= getAtlasMaxTextureSize(gl);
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
      glExt.texParameterf(glExt.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, maxAniso));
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

export interface AtlasRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export function computeScaledAtlasDimensions(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  useDpr: boolean
): { w: number; h: number } {
  const scale = useDpr ? getEffectiveAtlasDpr(gl, width) : 1;
  return {
    w: Math.max(1, Math.ceil(width * scale)),
    h: Math.max(1, Math.ceil(height * scale)),
  };
}

export function createDrawableAtlasRoot(canvas: DrawableCanvasLike, rootId: string): HTMLDivElement {
  if (canvas.getAttribute('content') !== 'drawable') {
    canvas.setAttribute('content', 'drawable');
  }
  const root = document.createElement('div');
  root.id = rootId;
  root.setAttribute('drawable', '');
  root.setAttribute('aria-hidden', 'true');
  return root;
}

export function uploadDrawableAtlasElements(params: {
  gl: WebGL2RenderingContext;
  texture: WebGLTexture;
  slots: readonly AtlasRect[];
  elements: readonly (HTMLElement | null | undefined)[];
  elToSlotIdx: ReadonlyMap<unknown, number>;
  pendingDirtySlots: Set<number>;
  ev?: Event & { changedElements?: unknown[] };
  resized: boolean;
  atlasWidth: number;
  atlasHeight: number;
  texWidth: number;
  texHeight: number;
}): number[] {
  const { gl, texture, slots, elements, elToSlotIdx, pendingDirtySlots, ev, resized } = params;
  const drawableGl = gl as DrawableWebGL2Context;
  gl.bindTexture(gl.TEXTURE_2D, texture);

  const changedIds: number[] = [];
  const rawChanged = ev && 'changedElements' in ev && Array.isArray(ev.changedElements) ? ev.changedElements : null;
  if (rawChanged) {
    for (let c = 0; c < rawChanged.length; c++) {
      const idx = elToSlotIdx.get(rawChanged[c]);
      if (idx !== undefined) changedIds.push(idx);
    }
  }

  const full = resized || pendingDirtySlots.size === slots.length;
  const dirtyIds = full ? slots.map((_, i) => i) : changedIds.length > 0 ? changedIds : Array.from(pendingDirtySlots);
  pendingDirtySlots.clear();

  if (!dirtyIds.length) {
    gl.bindTexture(gl.TEXTURE_2D, null);
    return [];
  }

  const scaleX = params.texWidth / Math.max(1, params.atlasWidth);
  const scaleY = params.texHeight / Math.max(1, params.atlasHeight);
  const uploaded: number[] = [];
  for (const idx of dirtyIds) {
    const slot = slots[idx];
    const el = elements[idx];
    if (!slot || !el) continue;
    const dstX = Math.min(Math.floor(slot.x * scaleX), Math.max(0, params.texWidth - Math.ceil(slot.w * scaleX)));
    const dstY = Math.min(Math.floor(slot.y * scaleY), Math.max(0, params.texHeight - Math.ceil(slot.h * scaleY)));
    drawableGl.texElementSubImage2D?.(gl.TEXTURE_2D, 0, dstX, dstY, el);
    uploaded.push(idx);
  }
  if (typeof gl.generateMipmap === 'function') {
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  gl.bindTexture(gl.TEXTURE_2D, null);
  return uploaded;
}

/** More rects than this cost less as one large upload. */
const MAX_RECT_UPLOADS = 8;

/**
 * Uploads parts of a canvas, each through a small canvas of its own size. Safari and Firefox read back the
 * whole source canvas for every upload, even when only a part of it is asked for.
 */
export class AtlasRectUploader {
  /** One canvas for each size: changing the size of a canvas allocates it again. */
  private _scratch = new Map<string, CanvasRenderingContext2D | null>();

  /** Copies the rects to the same place in the bound texture. `false` means nothing was uploaded. */
  upload(
    gl: WebGL2RenderingContext,
    source: HTMLCanvasElement | OffscreenCanvas,
    slots: readonly AtlasRect[],
    dirtyIndices: readonly number[]
  ): boolean {
    if (dirtyIndices.length > MAX_RECT_UPLOADS) return false;
    if (dirtyIndices.some((idx) => !this._scratchFor(slots[idx]))) return false;
    for (const idx of dirtyIndices) {
      const s = slots[idx];
      const ctx = this._scratchFor(s) as CanvasRenderingContext2D;
      ctx.drawImage(source, s.x, s.y, s.w, s.h, 0, 0, s.w, s.h);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, s.x, s.y, gl.RGBA, gl.UNSIGNED_BYTE, ctx.canvas);
    }
    return true;
  }

  private _scratchFor({ w, h }: AtlasRect): CanvasRenderingContext2D | null {
    const size = `${w}x${h}`;
    let ctx = this._scratch.get(size);
    if (ctx === undefined) {
      ctx = (createAtlasCanvas(w, h)?.getContext('2d') ?? null) as CanvasRenderingContext2D | null;
      this._scratch.set(size, ctx);
    }
    return ctx;
  }

  dispose(): void {
    this._scratch.clear();
  }
}

export function uploadFallbackCanvasRects(
  gl: WebGL2RenderingContext,
  texture: WebGLTexture,
  sourceCanvas: HTMLCanvasElement | OffscreenCanvas,
  uploader: AtlasRectUploader,
  slots: readonly AtlasRect[],
  dirtyIndices: readonly number[],
  updateMips = true
): void {
  if (!dirtyIndices.length || gl.isContextLost?.()) return;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  if (!uploader.upload(gl, sourceCanvas, slots, dirtyIndices)) {
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
  }
  if (updateMips && typeof gl.generateMipmap === 'function') {
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  gl.bindTexture(gl.TEXTURE_2D, null);
}
