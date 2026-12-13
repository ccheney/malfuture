import { clamp } from '../math.js';
import type { Wave2Renderer, Wave2TrackMark } from '../wave2Renderer.js';
import { isPointInBounds, type SubRendererBounds } from './subRendererCommon.js';

const FADE_SECONDS = 4;

// Keep the four corner calculations and the instance write together. The
// visibility loop can pass the original mark without boxing coordinates.
function emitTrackMark(wave: Wave2Renderer, tr: Wave2TrackMark): void {
  const fade = clamp(tr.life / FADE_SECONDS, 0, 1);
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
  const buf = wave._fxBuf;
  for (let i = 0; i < wave._tracks.length; i++) {
    const tr = wave._tracks[i];
    if (!isPointInBounds(bounds, tr.ax, tr.az, 4)) continue;
    if (!wave._isExplored(sim, tr.ax, tr.az) && !wave._isExplored(sim, tr.bx, tr.bz)) continue;
    // Only stamped marks have fixed endpoints until their slot is recycled.
    // Recheck shroud and bounds every frame, even for previously clipped marks.
    if (!buf.sameView || tr.packedFrame === undefined) {
      emitTrackMark(wave, tr);
      continue;
    }
    const row = buf.count;
    if (
      tr.packedFrame === buf.frame - 1 &&
      tr.life >= FADE_SECONDS &&
      tr.packedRow !== undefined &&
      buf.retain(tr.packedRow, tr.col)
    ) {
      tr.packedFrame = buf.frame;
      continue;
    }
    emitTrackMark(wave, tr);
    tr.packedRow = row === buf.count ? -1 : row;
    tr.packedFrame = tr.life >= FADE_SECONDS ? buf.frame : -1;
  }
}
