/**
 * Decides how much brighter than paper white the game may draw, and carries finished frames to the screen.
 *
 * A linear Display P3 canvas alone is not HDR: browsers cut WebGL off at paper white. Two ways lead past it. A browser
 * may let the WebGL canvas ask for the full range itself. Where it cannot, a WebGPU canvas above it shows every
 * finished frame. With neither, the picture is drawn for paper white, so highlights roll off instead of clipping.
 */
import { createHdrPresenter, type HdrPresenter } from '../hdrPresenter.js';

export interface ScreenOutput {
  /** The WebGL canvas itself may go above paper white. */
  native: boolean;
  /** The canvas laid over it, once the browser has granted one. */
  presenter: HdrPresenter | null;
  /** Set while the browser is still deciding. */
  asking: boolean;
  /** How often the browser may still be asked for the canvas. A refusal is final until HDR goes off and on again. */
  chances: number;
  closed: boolean;
  /** The way frames reach the screen has changed, or is about to with the next frame. */
  onChange?: () => void;
}

const CHANCES = 3;

interface ToneMappedContext {
  drawingBufferToneMapping?: (options: { mode: 'standard' | 'extended' }) => void;
}

interface OutputHost {
  readonly canvas: HTMLCanvasElement;
  readonly gl: WebGL2RenderingContext;
  readonly hdrActive: boolean;
  readonly screenOutput: ScreenOutput;
}

export const createScreenOutput = (onChange?: () => void): ScreenOutput => ({
  native: false,
  presenter: null,
  asking: false,
  chances: CHANCES,
  closed: false,
  onChange,
});

/** The browser has granted light above paper white. It reaches the screen with the next frames, if not already. */
export function hasFullRange(output: ScreenOutput | null | undefined): boolean {
  return Boolean(output && (output.native || output.presenter));
}

/** Light above paper white reaches the screen in this very frame. */
export function showsFullRange(output: ScreenOutput | null | undefined): boolean {
  return Boolean(output && (output.native || output.presenter?.active));
}

function askCanvas(gl: WebGL2RenderingContext, mode: 'standard' | 'extended'): boolean {
  const context = gl as ToneMappedContext;
  if (typeof context.drawingBufferToneMapping !== 'function') return false;
  try {
    context.drawingBufferToneMapping({ mode });
    return true;
  } catch {
    return false;
  }
}

function dropPresenter(output: ScreenOutput): void {
  output.presenter?.dispose();
  output.presenter = null;
}

/** Call after every change of the canvas format. `overlay` allows the second canvas, which only the game itself needs. */
export function syncScreenOutput(host: OutputHost, overlay: boolean): void {
  const output = host.screenOutput;
  if (output.closed) return;
  if (!host.hdrActive) {
    if (output.native) askCanvas(host.gl, 'standard');
    output.native = false;
    output.chances = CHANCES;
    dropPresenter(output);
    return;
  }
  output.native = askCanvas(host.gl, 'extended');
  if (output.native) dropPresenter(output);
  if (output.native || !overlay || output.presenter || output.asking || output.chances <= 0) return;

  output.asking = true;
  void createHdrPresenter(host.canvas, {
    onReady: () => output.onChange?.(),
    onLost: () => {
      output.presenter = null;
      output.chances--;
      output.onChange?.();
    },
  }).then((presenter) => {
    output.asking = false;
    // The player may have turned HDR off, or moved the window to a plain screen, while the browser was thinking.
    if (output.closed || !host.hdrActive || output.native) {
      presenter?.dispose();
      return;
    }
    output.presenter = presenter;
    if (!presenter) output.chances = 0;
    output.onChange?.();
  });
}

/** The last step of a frame. Must run in the task that drew it. */
export function presentFrame(output: ScreenOutput | undefined): void {
  output?.presenter?.present();
}

/** Uncover the game canvas until the next frame, for a caller that moves it. */
export function uncoverGameCanvas(output: ScreenOutput | undefined): void {
  output?.presenter?.hide();
}

export function closeScreenOutput(output: ScreenOutput | undefined): void {
  if (!output) return;
  output.closed = true;
  dropPresenter(output);
}
