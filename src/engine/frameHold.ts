/**
 * Decides whether the frame loop has to draw while a match stands still.
 *
 * A paused match and the debrief behind a finished one show the same picture until the player does
 * something, so drawing them at the display rate is wasted work. Three things bring a drawing back:
 * a changed value (camera, tick, canvas size, ...), a wake() call from an event, and a safety
 * drawing about once a second. A case nobody thought of is therefore late by a second at most.
 *
 * It also owns the picture's clock. The clock stops with the match, so dust and water hold still in
 * the safety drawings and carry on from the same moment afterwards.
 */

import { ATLAS_CHANGED_EVENT } from './atlasUtils.js';

/** Keep drawing this long after the last change: shadows and live signs may update every few frames. */
export const HOLD_SETTLE_MS = 250;
export const HOLD_SETTLE_FRAMES = 5;
export const HOLD_SAFETY_MS = 1000;
/** The last explosions and the fade to black finish behind the debrief before the picture stops. */
export const DEBRIEF_GRACE_MS = 4000;

export interface FrameHoldInput {
  now: number;
  paused: boolean;
  /** The match is over and its debrief is on screen. */
  debriefOpen: boolean;
  /** Never hold: online play, a film, a replay seek, a review tool. */
  live: boolean;
  /** Something short is playing in a held picture, such as an order marker. */
  animating: boolean;
  view: ArrayLike<number> | null | undefined;
  /** Every value that changes the picture and does not come with an event. Compared one by one. */
  state: readonly unknown[];
}

export class FrameHold {
  /** The picture stands still this frame, whether or not it is drawn. */
  frozen = false;
  /** The debrief has been up long enough for what is behind it to stop. */
  debriefSettled = false;

  private _stoppedMs = 0;
  private _prevNow: number | null = null;
  private _debriefSince: number | null = null;
  private _woken = true;
  private _settleUntil = 0;
  private _settleFrames = 0;
  private _lastDrawAt = -Infinity;
  private _view: number[] = [];
  private _state: unknown[] = [];

  /** Something visible may have changed: draw from the next frame until it settles. */
  wake(): void {
    this._woken = true;
  }

  /** Call once per frame, before drawing. Returns whether this frame must be drawn. */
  step(input: FrameHoldInput): boolean {
    const { now } = input;
    if (!input.debriefOpen) this._debriefSince = null;
    else this._debriefSince ??= now;
    this.debriefSettled = this._debriefSince !== null && now - this._debriefSince >= DEBRIEF_GRACE_MS;

    const wasFrozen = this.frozen;
    this.frozen = !input.live && (input.paused || this.debriefSettled);
    if (this.frozen && this._prevNow !== null) this._stoppedMs += Math.max(0, now - this._prevNow);
    this._prevNow = now;

    if (!this.frozen) {
      this._woken = false;
      this._lastDrawAt = now;
      return true;
    }
    const changed = this._remember(input);
    if (changed || this._woken || input.animating || !wasFrozen) {
      this._woken = false;
      this._settleUntil = now + HOLD_SETTLE_MS;
      this._settleFrames = HOLD_SETTLE_FRAMES;
    }
    const settling = this._settleFrames > 0 || now < this._settleUntil;
    if (!settling && now - this._lastDrawAt < HOLD_SAFETY_MS) return false;
    if (this._settleFrames > 0) this._settleFrames--;
    this._lastDrawAt = now;
    return true;
  }

  /** The picture's time in seconds. Equal to the frame time until something has been held. */
  timeSec(now: number): number {
    return (now - this._stoppedMs) * 0.001;
  }

  private _remember(input: FrameHoldInput): boolean {
    const { state } = input;
    const view = input.view ?? [];
    let changed = view.length !== this._view.length || state.length !== this._state.length;
    this._view.length = view.length;
    this._state.length = state.length;
    for (let i = 0; i < view.length; i++) {
      if (Object.is(view[i], this._view[i])) continue;
      this._view[i] = view[i];
      changed = true;
    }
    for (let i = 0; i < state.length; i++) {
      if (Object.is(state[i], this._state[i])) continue;
      this._state[i] = state[i];
      changed = true;
    }
    return changed;
  }
}

/** Events after which a held picture may look different. Pointer moves are left to the caller. */
const WAKE_EVENTS = [
  'pointerdown',
  'pointerup',
  'pointercancel',
  'pointerout',
  'click',
  'dblclick',
  'contextmenu',
  'wheel',
  'keydown',
  'keyup',
  'input',
  'change',
  'focus',
  'blur',
  'resize',
  'pageshow',
  'message',
] as const;

/** Wakes the hold on input, window, tab, font and canvas events. */
export function wakeOnEvents(
  hold: FrameHold,
  canvas: HTMLCanvasElement,
  isModalOpen: () => boolean,
  signal?: AbortSignal
): void {
  const wake = () => hold.wake();
  const options = { capture: true, passive: true, signal };
  for (const type of WAKE_EVENTS) window.addEventListener(type, wake, options);
  // Behind a dialog the pointer neither hovers nor drags anything on the battlefield.
  window.addEventListener(
    'pointermove',
    () => {
      if (!isModalOpen()) hold.wake();
    },
    options
  );
  for (const type of ['visibilitychange', 'fullscreenchange', 'pointerlockchange']) {
    document.addEventListener(type, wake, options);
  }
  document.fonts?.addEventListener?.('loadingdone', wake, { signal });
  // 'paint' and ATLAS_CHANGED_EVENT: live signs and posters that finished after the last drawing.
  for (const type of ['webglcontextrestored', 'paint', ATLAS_CHANGED_EVENT])
    canvas.addEventListener(type, wake, { signal });
}
