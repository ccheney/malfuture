/**
 * Shared browser DOM, formatting, and storage utilities for UI modules and `src/main.ts`.
 */

export interface KeyValueStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export function createMemoryStorage(): { storage: KeyValueStorageLike; clear: () => void } {
  const store = new Map<string, string>();
  return {
    storage: {
      getItem: (key: string) => (store.has(key) ? (store.get(key) ?? null) : null),
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
    clear: () => {
      store.clear();
    },
  };
}

export function resolveLocalStorage<T extends KeyValueStorageLike>(
  explicitStorage: T | null | undefined,
  fallback: KeyValueStorageLike
): T {
  if (explicitStorage) return explicitStorage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage as unknown as T;
    }
  } catch {
    // Accessing window.localStorage can throw SecurityError in restricted/sandboxed frames
  }
  try {
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    if (desc && 'value' in desc && desc.value) {
      return desc.value as T;
    }
  } catch {
    // Fall through to in-memory store
  }
  return fallback as T;
}

export function formatClockMmSs(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Floating world text for display: any number with a fraction is shown whole from 10 up and to one
 * decimal below 10 ("+$101.6199" -> "+$102", "+2.44A" -> "+2.4A"). The sim keeps the exact value.
 */
export function formatPopupText(text: unknown): string {
  return String(text ?? '').replace(/\d+\.\d+/g, (m) => {
    const n = Number(m);
    if (!Number.isFinite(n)) return m;
    return n >= 10 ? String(Math.round(n)) : String(Math.round(n * 10) / 10);
  });
}

export function formatCeilClockMmSs(sec: unknown): string {
  const raw = Number(sec);
  const s = Math.max(0, Math.ceil(Number.isFinite(raw) ? raw : 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

/**
 * Set an element's text by editing its text node in place. Assigning `textContent` swaps the node, and
 * every node added below `#app` makes the browser re-check the `:has()` rules that hang off it, which
 * restyles the whole HUD for a changed digit.
 */
export function writeText(el: Element, text: string): void {
  const node = el.firstChild;
  if (text && node && node === el.lastChild && node.nodeType === 3) {
    if (node.nodeValue !== text) node.nodeValue = text;
  } else {
    el.textContent = text;
  }
}

export class CachedDomController {
  _domCache: Record<string, any> = Object.create(null);

  _setText(key: string, el: HTMLElement | null, val: string): void {
    if (!el || this._domCache[key] === val) return;
    this._domCache[key] = val;
    writeText(el, val);
  }

  _setHidden(key: string, el: HTMLElement | null, val: boolean): void {
    const b = Boolean(val);
    if (!el || this._domCache[key] === b) return;
    this._domCache[key] = b;
    el.hidden = b;
  }

  _setClass(key: string, el: HTMLElement | null, val: string): void {
    if (!el || this._domCache[key] === val) return;
    this._domCache[key] = val;
    el.className = val;
  }

  _setWidth(key: string, el: HTMLElement | null, val: string): void {
    if (!el || this._domCache[key] === val) return;
    this._domCache[key] = val;
    el.style.width = val;
  }

  _setTitle(key: string, el: HTMLElement | null, val: string): void {
    if (!el || this._domCache[key] === val) return;
    this._domCache[key] = val;
    el.title = val;
  }

  _setDisabled(key: string, el: HTMLButtonElement | null, val: boolean): void {
    const b = Boolean(val);
    if (!el || this._domCache[key] === b) return;
    this._domCache[key] = b;
    el.disabled = b;
  }

  _setAttr(key: string, el: HTMLElement | null, attr: string, val: string | boolean): void {
    const s = String(val);
    if (!el || this._domCache[key] === s) return;
    this._domCache[key] = s;
    el.setAttribute(attr, s);
  }
}

/**
 * Reserve the widest localized label before the first interaction. Pass the
 * text span for a button that also has an icon or shortcut. See tokens.css.
 */
export function reserveButtonLabels(target: Element | null, ...labels: string[]): void {
  if (!target) return;
  const options = labels.join('\n');
  if (target.getAttribute('data-button-labels') !== options) target.setAttribute('data-button-labels', options);
}

export function setToggleLabel(target: Element, active: boolean, on: string, off: string): void {
  reserveButtonLabels(target, on, off);
  const label = active ? on : off;
  if (target.textContent !== label) writeText(target, label);
}

export function setButtonPressedState(btn: HTMLElement, active: boolean): void {
  btn.classList.toggle('active', active);
  btn.classList.toggle('on', active);
  btn.setAttribute('aria-pressed', String(active));
  btn.tabIndex = active ? 0 : -1;
}

export function syncSelectedTabButton(btn: HTMLElement, selected: boolean, disabled?: boolean): void {
  btn.classList.toggle('on', selected);
  btn.setAttribute('aria-selected', String(selected));
  btn.tabIndex = selected ? 0 : -1;
  if (disabled !== undefined && 'disabled' in btn) {
    (btn as HTMLButtonElement).disabled = disabled;
  }
}

export function handleRovingTabKeydown(
  e: KeyboardEvent,
  tabs: readonly HTMLElement[],
  onSelect: (tab: HTMLElement) => void,
  opts: { skipDisabled?: boolean } = {}
): void {
  if (tabs.length === 0) return;
  const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
  const idx = tabs.indexOf(active as HTMLElement);
  if (idx === -1) return;
  let next = -1;
  if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
  else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = tabs.length - 1;
  if (next < 0) return;
  const nextTab = tabs[next];
  if (opts.skipDisabled && (nextTab as HTMLButtonElement).disabled) return;
  e.preventDefault();
  nextTab.focus?.();
  onSelect(nextTab);
}

export function syncPressedButtonGroup(
  container: HTMLElement | null | undefined,
  selector: string,
  datasetKey: string,
  currentValue: string
): void {
  if (!container) return;
  for (const btn of container.querySelectorAll<HTMLElement>(selector)) {
    setButtonPressedState(btn, btn.dataset[datasetKey] === currentValue);
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    // Fallback below handles insecure contexts or restricted clipboard permissions
  }
  if (!copied && typeof document !== 'undefined') {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      copied = document.execCommand('copy');
      document.body.removeChild(ta);
    } catch {
      copied = false;
    }
  }
  return copied;
}

export function navigateList<T>(event: KeyboardEvent, items: readonly T[], active: T, select: (next: T) => void): void {
  const at = items.indexOf(active);
  const direction =
    event.key === 'ArrowDown' || event.key === 'ArrowRight'
      ? 1
      : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
        ? -1
        : 0;
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : direction
          ? (at + direction + items.length) % items.length
          : -1;
  if (next < 0) return;
  event.preventDefault();
  event.stopPropagation();
  select(items[next]);
}
