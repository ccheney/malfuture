/** The keyframes of one replay playback, and which of them are worth their memory. */

import type { SimKeyframe } from './sim/serialization.js';

/** A playback keyframe: a whole-sim keyframe when the sim supports it, else a serialized snapshot. */
export type PlaybackKeyframe = SimKeyframe | Record<string, unknown>;

/** Spread over the whole replay for jumps: one every 30 s at 20 Hz. */
export const KEYFRAME_INTERVAL_TICKS = 600;
/** Extra ones around the playhead for going back in steps of 10 s, as the bracket keys do. */
export const NEAR_INTERVAL_TICKS = 200;
/** How far from the playhead the extra ones are kept. */
const NEAR_WINDOW_TICKS = 2400;
const MAX_NEAR_KEYFRAMES = 8;
/**
 * Most keyframes a playback spreads over the replay. Keyframes share every buffer and object that
 * did not change since the previous one. The first holds 15 to 23 MB and each later one 5 to 9 MB
 * (two to six teams, 12 minutes in). Past this budget the one closest to its neighbours goes
 * first; tick 0 and the newest always stay. A seek then fast-forwards a little further.
 */
export const MAX_PLAYBACK_KEYFRAMES = 12;

export class ReplayKeyframes {
  private readonly byTick = new Map<number, PlaybackKeyframe>();

  private readonly playhead: () => number;
  private readonly maxSpread: number;

  constructor(playhead: () => number, maxSpread: number) {
    this.playhead = playhead;
    this.maxSpread = maxSpread;
  }

  get size(): number {
    return this.byTick.size;
  }

  keys(): IterableIterator<number> {
    return this.byTick.keys();
  }

  has(tick: number): boolean {
    return this.byTick.has(tick);
  }

  get(tick: number): PlaybackKeyframe | undefined {
    return this.byTick.get(tick);
  }

  delete(tick: number): boolean {
    return this.byTick.delete(tick);
  }

  /** The last keyframe at or before `tick`, or -1. */
  lastBefore(tick: number): number {
    let best = -1;
    for (const t of this.byTick.keys()) if (t <= tick && t > best) best = t;
    return best;
  }

  add(tick: number, keyframe: PlaybackKeyframe): void {
    this.byTick.set(tick, keyframe);
    this.thin();
  }

  private thin(): void {
    const playhead = this.playhead();
    const distance = (t: number) => Math.abs(t - playhead);
    const ticks = [...this.byTick.keys()].sort((a, b) => a - b);
    const near = new Set(
      ticks
        .filter((t) => t > 0 && distance(t) <= NEAR_WINDOW_TICKS)
        .sort((a, b) => distance(a) - distance(b))
        .slice(0, MAX_NEAR_KEYFRAMES)
    );
    const spread = ticks.filter((t) => !near.has(t));
    while (spread.length > this.maxSpread) {
      let drop = 1;
      for (let i = 2; i < spread.length - 1; i++) {
        if (spread[i + 1] - spread[i - 1] < spread[drop + 1] - spread[drop - 1]) drop = i;
      }
      this.byTick.delete(spread[drop]);
      spread.splice(drop, 1);
    }
  }
}
