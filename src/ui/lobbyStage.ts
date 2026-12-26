import { listenerOptions } from './lifetime.js';
/**
 * Lobby stage: the full-bleed key-art layer behind the Skirmish Setup dialog, and the holo-panel
 * entrance that plays when the dialog opens.
 *
 * The stage is an opaque fixed layer above the game canvas and below the boot splash, so the
 * battlefield never shows between the splash and the setup dialog. It is raised before the
 * splash starts to fade and before any other path opens the dialog, and lowered when the dialog
 * closes. Its scene fades up from black inside the opaque layer; the layer itself only fades out.
 *
 * Scenes rotate one per opening, with the index kept in localStorage. UI code only: nothing here
 * touches the simulation.
 */

import { resolveAssetUrl } from '../engine/assetUrl.js';

export const LOBBY_SCENES = ['lobby-bg', 'lobby-bg_alt1', 'lobby-bg_alt2'] as const;
export const LOBBY_SCENE_STORAGE_KEY = 'malfuture.lobbyScene.v1';
/** Relative to the app root; static files under `assets/` are copied to `dist/assets/` as-is. */
export const LOBBY_SCENE_DIR = './assets/lobby-bg/';
export const LOBBY_SCENE_WIDTHS = [1600, 2560] as const;
/** How long the scene gets to come up before the dialog's ignition line starts. */
export const LOBBY_SCENE_LEAD_MS = 260;
/** Longest the dialog waits for the scene to decode before it plays anyway. */
export const LOBBY_SCENE_DECODE_WAIT_MS = 650;

/** The CSS animation whose end marks the end of the entrance (full and reduced motion). */
export const LOBBY_ENTRANCE_END_ANIMATIONS = ['lobbyFxOut', 'lobbyReducedIn'] as const;
export const LOBBY_STAGE_LOWER_ANIMATIONS = ['lobbyStageOut'] as const;

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export interface LobbySceneSources {
  src: string;
  srcset: string;
  sizes: string;
}

function sceneCount(): number {
  return LOBBY_SCENES.length;
}

export function normalizeLobbySceneIndex(value: unknown): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 0) return 0;
  return n % sceneCount();
}

/** Relative `./assets/lobby-bg/...` URLs for one scene: the 2560 file is the fallback `src`. */
export function lobbySceneSources(index: number): LobbySceneSources {
  const name = LOBBY_SCENES[normalizeLobbySceneIndex(index)];
  const url = (w: number) => `${LOBBY_SCENE_DIR}${name}-${w}.webp`;
  return {
    src: url(2560),
    srcset: LOBBY_SCENE_WIDTHS.map((w) => `${url(w)} ${w}w`).join(', '),
    sizes: '100vw',
  };
}

/** The scene for the next opening. A first visit (nothing stored) shows `lobby-bg`. */
export function readLobbySceneIndex(storage: StorageLike | null | undefined): number {
  try {
    const raw = storage?.getItem(LOBBY_SCENE_STORAGE_KEY);
    return raw == null ? 0 : normalizeLobbySceneIndex(raw);
  } catch {
    return 0;
  }
}

/** Records that `shown` was used, so the next opening shows the scene after it. */
export function advanceLobbySceneIndex(storage: StorageLike | null | undefined, shown: number): number {
  const next = (normalizeLobbySceneIndex(shown) + 1) % sceneCount();
  try {
    storage?.setItem(LOBBY_SCENE_STORAGE_KEY, String(next));
  } catch {
    // Private mode or a full quota: the rotation simply does not persist.
  }
  return next;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export function prefersReducedMotion(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function applySources(img: HTMLImageElement, index: number): void {
  const s = lobbySceneSources(index);
  img.loading = 'eager';
  img.sizes = s.sizes;
  img.srcset = s.srcset
    .split(', ')
    .map((part) => {
      const [u, w] = part.split(' ');
      return `${resolveAssetUrl(u)} ${w}`;
    })
    .join(', ');
  img.src = resolveAssetUrl(s.src);
}

export class LobbyStage {
  root: HTMLElement | null;
  img: HTMLImageElement | null;
  raised: boolean;
  raisedAt: number;
  private _storage: StorageLike | null;
  private _sceneIndex: number;
  private _preloaded: Set<number>;

  constructor(root: HTMLElement | null, { storage = defaultStorage() }: { storage?: StorageLike | null } = {}) {
    this.root = root;
    this.img = root ? root.querySelector<HTMLImageElement>('.lobby-stage-img') : null;
    this.raised = false;
    this.raisedAt = -Infinity;
    this._storage = storage;
    this._preloaded = new Set();
    // Start loading the first opening's scene while the boot splash is still up.
    this._sceneIndex = readLobbySceneIndex(storage);
    if (this.img) applySources(this.img, this._sceneIndex);
    this.root?.addEventListener(
      'animationend',
      (e) => {
        if (e.target !== this.root) return;
        if ((LOBBY_STAGE_LOWER_ANIMATIONS as readonly string[]).includes(e.animationName)) this._finishLower();
      },
      listenerOptions(this)
    );
  }

  /** True while the opaque stage hides the game canvas, so the frame loop can skip the 3D pass. */
  get covering(): boolean {
    return this.raised && Boolean(this.root) && !this.root?.hidden;
  }

  get sceneIndex(): number {
    return this._sceneIndex;
  }

  /**
   * Covers the screen with the stage. Idempotent: raising an already raised stage (boot, then
   * the dialog opening) neither restarts the intro nor advances the rotation again.
   */
  raise(): void {
    const root = this.root;
    if (!root) return;
    if (this.raised) return;
    const wasLowering = root.classList.contains('is-lowering') && !root.hidden;
    this.raised = true;
    root.classList.remove('is-lowering');
    if (wasLowering) return; // still on screen: keep the scene, no second intro
    const idx = readLobbySceneIndex(this._storage);
    if (idx !== this._sceneIndex && this.img) applySources(this.img, idx);
    this._sceneIndex = idx;
    const next = advanceLobbySceneIndex(this._storage, idx);
    this.raisedAt = now();
    root.hidden = false;
    root.setAttribute('aria-hidden', 'true');
    root.classList.add('is-raised');
    this._preload(next);
  }

  /** Fades the stage out (about 300 ms, 150 ms with reduced motion) and hides it. */
  lower(): void {
    const root = this.root;
    if (!root || !this.raised) return;
    this.raised = false;
    if (root.hidden) return;
    root.classList.add('is-lowering');
    // Without the stylesheet's fade (or without CSS animation at all) it goes at once.
    const name = typeof getComputedStyle === 'function' ? getComputedStyle(root).animationName : '';
    if (!(LOBBY_STAGE_LOWER_ANIMATIONS as readonly string[]).includes(name)) this._finishLower();
  }

  private _finishLower(): void {
    const root = this.root;
    if (!root || this.raised) return;
    root.classList.remove('is-lowering', 'is-raised');
    root.hidden = true;
  }

  /** Resolves once the scene is decoded, or after `timeoutMs`, whichever comes first. */
  whenReady(timeoutMs = LOBBY_SCENE_DECODE_WAIT_MS): Promise<void> {
    const img = this.img;
    if (!img || (img.complete && img.naturalWidth > 0)) return Promise.resolve();
    return new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      setTimeout(finish, timeoutMs);
      if (typeof img.decode === 'function') img.decode().then(finish, finish);
      else {
        img.addEventListener('load', finish, listenerOptions(this, { once: true }));
        img.addEventListener('error', finish, listenerOptions(this, { once: true }));
      }
    });
  }

  private _preload(index: number): void {
    if (this._preloaded.has(index) || index === this._sceneIndex || typeof Image === 'undefined') return;
    this._preloaded.add(index);
    const probe = new Image();
    probe.decoding = 'async';
    applySources(probe, index);
  }
}

const entranceListeners = new WeakMap<HTMLDialogElement, (e: AnimationEvent) => void>();

/**
 * Plays the holo-panel entrance on an open dialog. The whole sequence is CSS keyed off
 * `is-entering`, with one delay variable, so it runs on the compositor and can be paused and
 * stepped through `document.getAnimations()`. `is-holding` keeps it parked on its first frame
 * until the scene behind it is decoded.
 */
export function playLobbyEntrance(dialog: HTMLDialogElement, stage: LobbyStage | null): void {
  endLobbyEntrance(dialog);
  const sinceRaise = stage ? now() - stage.raisedAt : Infinity;
  const delay = Math.max(0, Math.round(LOBBY_SCENE_LEAD_MS - sinceRaise));
  dialog.style.setProperty('--lobby-intro-delay', `${delay}ms`);
  // One layout read at open; the edge lines and scan bar travel this far.
  dialog.style.setProperty('--lobby-h', `${Math.round(dialog.getBoundingClientRect().height)}px`);
  dialog.classList.add('is-entering', 'is-holding');
  // The dialog's close handler also ends the entrance, so a close mid-way leaves nothing behind.
  const onEnd = (e: AnimationEvent) => {
    if ((LOBBY_ENTRANCE_END_ANIMATIONS as readonly string[]).includes(e.animationName)) endLobbyEntrance(dialog);
  };
  dialog.addEventListener('animationend', onEnd);
  entranceListeners.set(dialog, onEnd);
  const release = () => dialog.classList.remove('is-holding');
  if (stage) void stage.whenReady().then(release);
  else release();
}

/** Drops every entrance class and variable, leaving the dialog exactly as it was before. */
export function endLobbyEntrance(dialog: HTMLDialogElement): void {
  const fn = entranceListeners.get(dialog);
  if (fn) {
    dialog.removeEventListener('animationend', fn);
    entranceListeners.delete(dialog);
  }
  dialog.classList.remove('is-entering', 'is-holding');
  dialog.style.removeProperty('--lobby-intro-delay');
  dialog.style.removeProperty('--lobby-h');
  if (!dialog.getAttribute('style')) dialog.removeAttribute('style');
}
