import { clamp } from '../math.js';
import type { Wave2Renderer, Wave2TrackMark } from '../wave2Renderer.js';
import { isPointInBounds, type SubRendererBounds } from './subRendererCommon.js';

// Keep the four corner calculations and the instance write together. The
// visibility loop can pass the original mark without boxing coordinates.
function emitTrackMark(wave: Wave2Renderer, tr: Wave2TrackMark): void {
  const fade = clamp(tr.life / 4.0, 0, 1);
  const px = tr.sideX;
  const pz = tr.sideZ;
  if (px === undefined || pz === undefined) {
    wave._pushGroundLine(tr.ax, tr.ay, tr.az, tr.bx, tr.by, tr.bz, tr.hw, tr.col, 0.0, 0.56 * fade, 8.0, 0);
  } else {
    wave._fxBuf.emit(
      tr.ax - px,
      tr.ay,
      tr.az - pz,
      tr.ax + px,
      tr.ay,
      tr.az + pz,
      tr.bx + px,
      tr.by,
      tr.bz + pz,
      tr.bx - px,
      tr.by,
      tr.bz - pz,
      tr.col[0],
      tr.col[1],
      tr.col[2],
      0,
      0.56 * fade,
      8
    );
  }
}

export function emitTireTracks(wave: Wave2Renderer, sim: unknown, bounds: SubRendererBounds): void {
  for (let i = 0; i < wave._tracks.length; i++) {
    const tr = wave._tracks[i];
    if (!isPointInBounds(bounds, tr.ax, tr.az, 4)) continue;
    if (!wave._isExplored(sim, tr.ax, tr.az) && !wave._isExplored(sim, tr.bx, tr.bz)) continue;
    emitTrackMark(wave, tr);
  }
}
