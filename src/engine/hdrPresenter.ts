/**
 * Shows the finished WebGL picture brighter than SDR white on an HDR display.
 *
 * Browsers cut a WebGL canvas off at SDR white, even when its buffer holds brighter values. A WebGPU
 * canvas may ask for the full range of the display, so one is laid exactly over the game canvas and every
 * finished frame is copied into it. The game canvas keeps drawing and taking input underneath, so when
 * anything goes wrong the WebGPU canvas is simply taken away and the same picture is still there in SDR.
 */

export interface HdrPresenter {
  /** Copy the finished WebGL frame. Call at the end of the same task that rendered it. Never throws. */
  present(): void;
  /** The HDR canvas is the one on screen. False until the GPU has accepted a first copy. */
  readonly active: boolean;
  /** Uncover the game canvas until the next frame. */
  hide(): void;
  dispose(): void;
}

export interface HdrPresenterOptions {
  /** The GPU accepted the first copy, so the next frame can be shown. */
  onReady?: () => void;
  /** Called once when the presenter gave up by itself. It is already disposed by then. */
  onLost?: () => void;
}

/** GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT, which lib.dom does not declare. Copies need both. */
const CANVAS_USAGE = 0x02 | 0x10;

/** The renderer draws P3 colours. In this space they need no negative numbers, as they would in sRGB. */
const COLOR_SPACE = 'display-p3';

/**
 * The same box as #game-canvas. With an equal z-index the later sibling is on top, and the HUD starts at 2.
 * Inline, because the game canvas moves to another parent while a campaign film plays.
 */
const CANVAS_STYLE =
  'position:absolute;inset:0;width:100%;height:100%;z-index:1;display:block;contain:strict;pointer-events:none';

/** True when the browser could present extended range through WebGPU (cheap, synchronous, safe in Node). */
export function canPresentHdr(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.gpu) &&
    typeof GPUCanvasContext !== 'undefined' &&
    // Without it there is no way to learn whether the browser understood the request for extended range.
    typeof GPUCanvasContext.prototype.getConfiguration === 'function'
  );
}

/** A device on the GPU that WebGL asked for. On another one every frame would travel through main memory. */
async function requestDevice(gl: WebGL2RenderingContext): Promise<GPUDevice | null> {
  const wanted = gl.getContextAttributes()?.powerPreference;
  const adapter = await navigator.gpu.requestAdapter(
    wanted === 'high-performance' || wanted === 'low-power' ? { powerPreference: wanted } : {}
  );
  // A software adapter would cost more than HDR is worth.
  if (!adapter || adapter.info?.isFallbackAdapter) return null;
  return adapter.requestDevice();
}

/** Null when the browser ignores the request for extended range, as older versions do without an error. */
function configureExtended(canvas: HTMLCanvasElement, device: GPUDevice): GPUCanvasContext | null {
  const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
  if (!context) return null;
  context.configure({
    device,
    format: 'rgba16float',
    usage: CANVAS_USAGE,
    colorSpace: COLOR_SPACE,
    toneMapping: { mode: 'extended' },
    alphaMode: 'opaque',
  });
  return context.getConfiguration()?.toneMapping?.mode === 'extended' ? context : null;
}

/**
 * Resolves to null when anything is missing or fails: no WebGPU, no adapter, extended mode not honoured.
 * The source must already have its WebGL2 context.
 */
export async function createHdrPresenter(
  source: HTMLCanvasElement,
  options: HdrPresenterOptions = {}
): Promise<HdrPresenter | null> {
  if (!canPresentHdr()) return null;
  let device: GPUDevice | null = null;
  try {
    const gl = source.getContext('webgl2');
    device = gl && (await requestDevice(gl));
    if (!gl || !device) return null;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.className = 'hdr-canvas';
    canvas.style.cssText = CANVAS_STYLE;
    const context = configureExtended(canvas, device);
    if (context) return startPresenter(source, gl, canvas, context, device, options);
  } catch {
    // The WebGL canvas is still there and shows the same picture in SDR.
  }
  device?.destroy();
  return null;
}

function startPresenter(
  source: HTMLCanvasElement,
  gl: WebGL2RenderingContext,
  canvas: HTMLCanvasElement,
  context: GPUCanvasContext,
  device: GPUDevice,
  options: HdrPresenterOptions
): HdrPresenter {
  let closed = false;
  let active = false;
  /** Errors arrive later than the copy that caused them, so the first copy is on trial until the GPU answers. */
  let trial: 'none' | 'running' | 'passed' = 'none';
  // Reused every frame. Only the texture is new each time, because the browser hands out a new one.
  const from: GPUCopyExternalImageSourceInfo = { source };
  const size: GPUExtent3DDict = { width: 0, height: 0 };
  let to: GPUCopyExternalImageDestInfo | null = null;

  const show = (): void => {
    if (source.nextSibling !== canvas) source.after(canvas);
    active = true;
  };
  const hide = (): void => {
    canvas.remove();
    active = false;
  };
  const dispose = (): void => {
    if (closed) return;
    closed = true;
    hide();
    source.removeEventListener('webglcontextlost', hide);
    device.removeEventListener('uncapturederror', fail);
    context.unconfigure();
    device.destroy();
  };
  function fail(): void {
    if (closed) return;
    dispose();
    options.onLost?.();
  }

  const copy = (width: number, height: number): void => {
    // Even an unchanged size would clear the canvas.
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    size.width = width;
    size.height = height;
    const texture = context.getCurrentTexture();
    if (to) to.texture = texture;
    else to = { texture, colorSpace: COLOR_SPACE, premultipliedAlpha: true };
    device.queue.copyExternalImageToTexture(from, to, size);
  };

  // A lost WebGL context leaves nothing to copy. The first frame after it is restored shows the canvas again.
  source.addEventListener('webglcontextlost', hide);
  device.addEventListener('uncapturederror', fail);
  // Also resolves after dispose(), which fail() ignores.
  void device.lost.then(fail);

  return {
    present(): void {
      if (closed) return;
      const { width, height } = source;
      if (!width || !height || !source.parentNode || gl.isContextLost()) {
        hide();
        return;
      }
      try {
        if (trial === 'none') {
          trial = 'running';
          device.pushErrorScope('validation');
          copy(width, height);
          device.popErrorScope().then((error) => {
            if (closed) return;
            if (error) return fail();
            trial = 'passed';
            options.onReady?.();
          }, fail);
          return;
        }
        copy(width, height);
        // Shown together with a fresh copy, so no empty canvas is ever on screen.
        if (trial === 'passed') show();
      } catch {
        fail();
      }
    },
    get active(): boolean {
      return active;
    },
    hide,
    dispose,
  };
}
