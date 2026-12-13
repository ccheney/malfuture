import { PALETTE } from '../../assets/palette.js';
import { lerp } from '../math.js';
import type { Wave2CameraLike, Wave2Renderer } from '../wave2Renderer.js';
import { isPointInBounds, type SubRendererBounds } from './subRendererCommon.js';

const SEGMENTS = 6;
const SWAY_DISTANCE = 0.08;
const HALF_WIDTH = 0.045;
const LIGHT_DROP = 0.08;
const LIGHT_RADIUS = 0.16;
// Keep the last sample too. sin(pi) is not exactly zero in binary64.
const SWAY = Float64Array.from({ length: SEGMENTS + 1 }, (_, i) => Math.sin((i / SEGMENTS) * Math.PI));

export function emitCatenaries(
  wave: Wave2Renderer,
  sim: unknown,
  camera: Wave2CameraLike | null,
  bounds: SubRendererBounds,
  time: number,
  nightAmt: number
): void {
  const cables = wave._catenaries;
  if (!cables.length) return;
  const ink = wave.renderer?.inkColor || PALETTE.ink;
  // Bound both billboard axes, even when a caller supplies a scaled view.
  const v = camera?.view;
  const axes = v ? Math.hypot(v[0], v[4], v[8]) + Math.hypot(v[1], v[5], v[9]) : 2;
  const padding = SWAY_DISTANCE + Math.max(HALF_WIDTH, LIGHT_DROP + LIGHT_RADIUS * axes);
  for (let i = 0; i < cables.length; i++) {
    const cat = cables[i];
    const mx = (cat.ax + cat.bx) * 0.5;
    const mz = (cat.az + cat.bz) * 0.5;
    if (!isPointInBounds(bounds, mx, mz, 12) || !wave._isExplored(sim, mx, mz)) continue;
    if (wave._fxBuf.rejectSpan(cat.ax, cat.ay, cat.az, cat.bx, cat.by, cat.bz, cat.sag, padding, SEGMENTS + 2))
      continue;

    const sway = Math.sin(time * 1.8 + cat.seed) * SWAY_DISTANCE;
    let px = cat.ax,
      py = cat.ay,
      pz = cat.az;
    for (let s = 1; s <= SEGMENTS; s++) {
      const f = s / SEGMENTS;
      const drop = cat.sag * 4.0 * f * (1.0 - f);
      const nx = lerp(cat.ax, cat.bx, f) + sway * SWAY[s];
      const ny = lerp(cat.ay, cat.by, f) - drop;
      const nz = lerp(cat.az, cat.bz, f);
      wave._pushBeamRibbon(px, py, pz, nx, ny, nz, HALF_WIDTH, camera, ink, 0.0, 0.78, 0.0, 0);
      if (s === 2 || s === 4) {
        wave._pushBillboard(
          nx,
          ny - LIGHT_DROP,
          nz,
          LIGHT_RADIUS,
          LIGHT_RADIUS,
          camera,
          cat.color,
          1.4 + nightAmt * 1.1,
          0.65 + nightAmt * 0.32,
          1.0,
          0
        );
      }
      px = nx;
      py = ny;
      pz = nz;
    }
  }
}
