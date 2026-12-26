/**
 * The ACES 2.0 tone scale, reduced to the two numbers the composite shader needs for one screen range.
 *
 * Range 1 is a normal screen, which ends at paper white. Range 4 is an HDR screen that can show light four times
 * brighter. Middle grey stays middle grey on both, and only the room above it grows.
 */

import { showsFullRange, type ScreenOutput } from './screenOutput.js';

const CONTRAST = 1.15;
const TOE = 0.04;
const MIDDLE_GREY = 0.18;
const MIDDLE_GREY_NITS = 10.013;
const NITS_AT_PAPER = 100;

/** Scale and midpoint of the curve `scale * (x / (x + midpoint)) ^ 1.15`, before the toe. */
export function filmStock(range: number): [scale: number, midpoint: number] {
  const peak = Number.isFinite(range) ? Math.min(100, Math.max(1, range)) : 1;
  // The scene light that reaches the top of the screen: 128 at 100 nits, 896 at 10,000.
  const hit = 128 + (896 - 128) * (Math.log(peak) / Math.log(100));
  const untoe = (shown: number): number => 0.5 * (shown + Math.sqrt(shown * (shown + 4 * TOE)));
  const top = untoe(peak);
  const reach = (midpoint: number): number => (hit / top / (hit / top + midpoint)) ** CONTRAST;
  const grey = untoe((MIDDLE_GREY_NITS / NITS_AT_PAPER) * (1 + 0.14 * Math.log2(peak)));
  const x = (grey / (top / reach(1))) ** (1 / CONTRAST);
  const greyAt = (top * x) / (1 - x);
  const midpoint = MIDDLE_GREY / greyAt;
  return [top / reach(midpoint), midpoint * top];
}

/**
 * What the screen can show, in the form the shaders carry it: 0 for a plain sRGB canvas, otherwise how many times
 * brighter than paper white, negative when the canvas holds sRGB primaries instead of Display P3.
 * A wide-gamut canvas that the browser cuts off at paper white has range 1.
 */
export function screenRange(ctx: {
  hdrActive?: boolean;
  hdrColorSpace?: string;
  hdrPeak?: number;
  screenOutput?: ScreenOutput;
}): number {
  if (!ctx.hdrActive) return 0;
  const peak = showsFullRange(ctx.screenOutput) ? Math.max(1, ctx.hdrPeak ?? 1) : 1;
  return ctx.hdrColorSpace === 'display-p3-linear' ? peak : -peak;
}

/** The curve itself, as the shader evaluates it. Used by tests and by nothing in the frame. */
export function film(light: number, [scale, midpoint]: readonly [number, number]): number {
  const f = scale * (light / (light + midpoint)) ** CONTRAST;
  return (f * f) / (f + TOE);
}
