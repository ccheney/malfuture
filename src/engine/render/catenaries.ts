import { PALETTE } from '../../assets/palette.js';
import { lerp } from '../math.js';
import type { Wave2CameraLike, Wave2Renderer } from '../wave2Renderer.js';
import { isPointInBounds, type SubRendererBounds } from './subRendererCommon.js';

const SEGMENTS = 6;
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
  const ink = wave.renderer?.inkColor || PALETTE.ink;
  for (let i = 0; i < cables.length; i++) {
    const cat = cables[i];
    const mx = (cat.ax + cat.bx) * 0.5;
    const mz = (cat.az + cat.bz) * 0.5;
    if (!isPointInBounds(bounds, mx, mz, 12) || !wave._isExplored(sim, mx, mz)) continue;

    const sway = Math.sin(time * 1.8 + cat.seed) * 0.08;
    let px = cat.ax,
      py = cat.ay,
      pz = cat.az;
    for (let s = 1; s <= SEGMENTS; s++) {
      const f = s / SEGMENTS;
      const drop = cat.sag * 4.0 * f * (1.0 - f);
      const nx = lerp(cat.ax, cat.bx, f) + sway * SWAY[s];
      const ny = lerp(cat.ay, cat.by, f) - drop;
      const nz = lerp(cat.az, cat.bz, f);
      wave._pushBeamRibbon(px, py, pz, nx, ny, nz, 0.045, camera, ink, 0.0, 0.78, 0.0, 0);
      if (s === 2 || s === 4) {
        wave._pushBillboard(
          nx,
          ny - 0.08,
          nz,
          0.16,
          0.16,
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
