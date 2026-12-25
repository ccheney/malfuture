/**
 * Tells the player once when the game is slow because the browser draws without a graphics chip,
 * or on the slower one of a Windows PC. Presentation only: nothing here reaches the simulation,
 * a replay or another player.
 */
import type { GraphicsChipKind } from '../engine/graphicsChip.js';
import { t } from '../i18n/index.js';
import { createMemoryStorage, resolveLocalStorage, type KeyValueStorageLike } from './domUtils.js';

const STORAGE_KEY = 'malfuture.graphicsNotice.v1';

/** Below 25 frames a second. A 30 Hz display, at 33 ms, counts as running well. */
const SLOW_FRAME_MS = 40;
/** From this much relief on, smooth frames were bought with a blurred picture. */
const SLOW_RELIEF_LEVEL = 3;
/** Long enough to leave out the first seconds of a match. */
const SLOW_FOR_MS = 10_000;
/** A longer gap is a hidden page or a single stall. */
const LONGEST_FRAME_MS = 1000;
const SMOOTHING = 0.1;

export interface GraphicsNoticeOptions {
  /** Called once, when the game has been slow for a while. */
  chipKind: () => GraphicsChipKind;
  show: (text: string) => void;
  windows: boolean;
  desktopApp: boolean;
  storage?: KeyValueStorageLike | null;
}

/** What helps, or an empty string when the player can do nothing. */
export function graphicsAdvice(kind: GraphicsChipKind, windows: boolean, desktopApp: boolean): string {
  if (kind === 'software') {
    return desktopApp
      ? t(
          'uiFront.graphics.softwareApp',
          undefined,
          'The game is running without your graphics chip: install the current graphics driver.'
        )
      : t(
          'uiFront.graphics.softwareBrowser',
          undefined,
          "The game is running without your graphics chip: turn on hardware acceleration in your browser's settings."
        );
  }
  if (kind !== 'integrated' || !windows) return '';
  // The app already asks for the fast chip, so a monitor on the mainboard is the likely reason left.
  if (desktopApp) {
    return t(
      'uiFront.graphics.slowChipApp',
      undefined,
      'The game is running on the slow graphics chip built into your processor. If this PC has a graphics card, plug the monitor into it and restart the game.'
    );
  }
  return t(
    'uiFront.graphics.slowChip',
    undefined,
    'The game is running on the slow graphics chip built into your processor. If this PC has a graphics card, plug the monitor into it; on a laptop, choose the fast chip for your browser in the Windows graphics settings.'
  );
}

export class GraphicsNotice {
  private readonly _options: GraphicsNoticeOptions;
  private readonly _storage: KeyValueStorageLike;
  private _frameMs = 0;
  private _slowForMs = 0;
  private _done = false;

  constructor(options: GraphicsNoticeOptions) {
    this._options = options;
    this._storage = resolveLocalStorage(options.storage, createMemoryStorage().storage);
  }

  /** Report every frame of a running match. */
  observe(frameMs: number, reliefLevel: number): void {
    if (this._done || !(frameMs > 0) || frameMs > LONGEST_FRAME_MS) return;
    this._frameMs = this._frameMs ? this._frameMs + (frameMs - this._frameMs) * SMOOTHING : frameMs;
    const slow = this._frameMs >= SLOW_FRAME_MS || reliefLevel >= SLOW_RELIEF_LEVEL;
    this._slowForMs = slow ? this._slowForMs + frameMs : 0;
    if (this._slowForMs < SLOW_FOR_MS) return;

    this._done = true;
    const { chipKind, show, windows, desktopApp } = this._options;
    const kind = chipKind();
    const text = graphicsAdvice(kind, windows, desktopApp);
    if (!text) return;
    try {
      if (this._storage.getItem(STORAGE_KEY) === kind) return;
      this._storage.setItem(STORAGE_KEY, kind);
    } catch {
      // A full or closed store only means the notice can come back on the next visit.
    }
    show(text);
  }
}
