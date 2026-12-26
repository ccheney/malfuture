import { uiById, mountView } from './deferredDom.js';
/**
 * Front-end view host (`src/ui/frontViewHost.ts`).
 *
 * Manages the four front-end views hosted inside `#skirmish-dialog` (`menu`, `setup`,
 * `maps`, `multiplayer`), showing one view at a time and moving shared single-element
 * chrome (`#lobby-history-badge`, `#btn-lobby-settings`, `#mp-sdp-drawer`) into the
 * active view's slot so every element keeps one ID in the document.
 */

export type FrontViewId = 'menu' | 'setup' | 'maps' | 'multiplayer';

export const FRONT_VIEWS: readonly FrontViewId[] = Object.freeze(['menu', 'setup', 'maps', 'multiplayer']);

export function normalizeFrontView(value: unknown): FrontViewId {
  if (value === 'setup' || value === 'maps' || value === 'multiplayer') return value;
  return 'menu';
}

function moveIntoSlot(el: HTMLElement | null, slot: HTMLElement | null): void {
  if (!el || !slot || el.parentNode === slot) return;
  slot.appendChild(el);
}

export class FrontViewHost {
  dialog: HTMLElement | null;
  views: Record<FrontViewId, HTMLElement | null>;
  chromeSlots: Record<FrontViewId, HTMLElement | null>;
  historyBadge: HTMLElement | null;
  settingsBtn: HTMLElement | null;
  mpBar: HTMLElement | null;
  setupMpSlot: HTMLElement | null;
  mpSdpDrawer: HTMLElement | null;
  setupMpSdpSlot: HTMLElement | null;
  multiplayerMpSdpSlot: HTMLElement | null;
  private _currentView: FrontViewId = 'menu';

  constructor(dialog: HTMLElement | null) {
    this.dialog = dialog;
    const byId = (id: string): HTMLElement | null => (typeof document !== 'undefined' ? uiById(id) : null);

    this.views = {
      menu: byId('front-menu'),
      setup: byId('match-setup'),
      maps: byId('front-maps'),
      multiplayer: byId('front-multiplayer'),
    };
    this.chromeSlots = {
      menu: byId('front-menu-top-chrome'),
      setup: byId('setup-top-chrome'),
      maps: byId('front-maps-top-chrome'),
      multiplayer: byId('front-mp-top-chrome'),
    };
    this.historyBadge = byId('lobby-history-badge');
    this.settingsBtn = byId('btn-lobby-settings');
    this.mpBar = byId('mp-bar');
    this.setupMpSlot = byId('setup-mp-bar-slot');
    this.mpSdpDrawer = byId('mp-sdp-drawer');
    this.setupMpSdpSlot = byId('setup-mp-sdp-slot');
    this.multiplayerMpSdpSlot = byId('front-mp-sdp-slot');

    const initial = normalizeFrontView(dialog?.dataset?.frontView);
    this.showView(initial);
  }

  get currentView(): FrontViewId {
    return this._currentView;
  }

  showView(view: FrontViewId = 'menu'): FrontViewId {
    const next = normalizeFrontView(view);
    mountView(next);
    this._currentView = next;

    if (this.dialog?.dataset) {
      this.dialog.dataset.frontView = next;
    }

    for (const id of FRONT_VIEWS) {
      const el = this.views[id];
      if (el) el.hidden = id !== next;
    }

    const slot = this.chromeSlots[next];
    if (slot) {
      moveIntoSlot(this.historyBadge, slot);
      moveIntoSlot(this.settingsBtn, slot);
    }

    if (next === 'multiplayer') {
      moveIntoSlot(this.mpSdpDrawer, this.multiplayerMpSdpSlot);
    } else if (next === 'setup') {
      moveIntoSlot(this.mpSdpDrawer, this.setupMpSdpSlot);
    }

    return next;
  }
}
