/**
 * Shared keyboard navigation, roving tabindex, and focus-landing helpers (`src/ui/frontKeyboard.ts`).
 *
 * Keeps WAI-ARIA roving tabindex (`ArrowLeft`/`ArrowRight`, `ArrowUp`/`ArrowDown`, `Home`/`End`)
 * and deterministic view-entry focus landing consistent across `#front-menu`, `#match-setup`,
 * `#front-maps`, `#front-multiplayer`, and mutator groups without bloating `dialogs.ts`.
 */

export type RovingOrientation = 'horizontal' | 'vertical' | 'both';

export interface BindRovingGroupOptions {
  /** Simple selector matching items inside the group (e.g. `'button'`, `'.lobby-seg-btn'`). */
  itemSelector: string;
  /** Navigation axis; `'horizontal'` uses Left/Right, `'vertical'` uses Up/Down, `'both'` uses all four. */
  orientation?: RovingOrientation;
  /** When true (default), moving focus also activates the target control (`onActivate` or `.click()`). */
  activateOnMove?: boolean;
  /** Custom activation callback invoked instead of `el.click()` when `activateOnMove` is true. */
  onActivate?: (el: HTMLElement) => void;
  /** Predicate used to determine the active item when syncing roving tabindex. */
  isSelected?: (el: HTMLElement) => boolean;
}

const INTERACTIVE_TAGS: ReadonlySet<string> = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'A']);

const boundRovingContainers = new WeakSet<HTMLElement>();

export function isElementHidden(el: HTMLElement | null, stopAt?: HTMLElement | null): boolean {
  let cur: HTMLElement | null = el;
  while (cur) {
    if (cur.hidden) return true;
    if (typeof cur.getAttribute === 'function' && cur.getAttribute('hidden') !== null) return true;
    if (cur === stopAt) break;
    cur = cur.parentNode as HTMLElement | null;
  }
  return false;
}

function isChildHiddenInGroup(el: HTMLElement | null, group: HTMLElement): boolean {
  let cur: HTMLElement | null = el;
  while (cur && cur !== group) {
    if (cur.hidden) return true;
    if (typeof cur.getAttribute === 'function' && cur.getAttribute('hidden') !== null) return true;
    cur = cur.parentNode as HTMLElement | null;
  }
  return false;
}

export function isElementDisabled(el: HTMLElement | null): boolean {
  if (!el) return true;
  if ((el as HTMLButtonElement).disabled) return true;
  if (typeof el.getAttribute === 'function' && el.getAttribute('aria-disabled') === 'true') return true;
  return false;
}

export function defaultIsSelected(el: HTMLElement): boolean {
  if (el.classList?.contains('active') || el.classList?.contains('on') || el.classList?.contains('selected')) {
    return true;
  }
  if (typeof el.getAttribute === 'function') {
    if (el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-selected') === 'true') {
      return true;
    }
  }
  return false;
}

/**
 * Queries matching items inside `container` and ensures exactly one visible, enabled item
 * carries `tabIndex = 0` while all siblings carry `tabIndex = -1`.
 */
export function syncRovingTabindex(
  container: HTMLElement | null,
  itemSelector: string,
  isSelected: (el: HTMLElement) => boolean = defaultIsSelected
): HTMLElement | null {
  if (!container || typeof container.querySelectorAll !== 'function') return null;
  const items = [...container.querySelectorAll<HTMLElement>(itemSelector)];
  if (items.length === 0) return null;

  const navigable = items.filter((el) => !isChildHiddenInGroup(el, container) && !isElementDisabled(el));
  const selected = navigable.find((el) => isSelected(el)) ?? navigable[0] ?? null;

  for (const el of items) {
    el.tabIndex = el === selected ? 0 : -1;
  }
  return selected;
}

function findItemContaining(
  items: readonly HTMLElement[],
  active: HTMLElement | null,
  stopAt: HTMLElement
): HTMLElement | null {
  let cur: HTMLElement | null = active;
  while (cur) {
    if (items.includes(cur)) return cur;
    if (cur === stopAt) break;
    cur = cur.parentNode as HTMLElement | null;
  }
  return null;
}

/**
 * Attaches roving-tabindex arrow-key (`Home`/`End` included) navigation to a segmented group
 * or tablist container. Safe to call repeatedly; binds at most once per container element.
 */
export function bindRovingGroup(
  container: HTMLElement | null,
  opts: BindRovingGroupOptions,
  listeners?: AddEventListenerOptions
): void {
  if (!container || typeof container.addEventListener !== 'function') return;
  if (boundRovingContainers.has(container)) return;
  if (listeners?.signal?.aborted) return;
  boundRovingContainers.add(container);
  listeners?.signal?.addEventListener('abort', () => boundRovingContainers.delete(container), { once: true });

  const orientation = opts.orientation ?? 'horizontal';
  const activateOnMove = opts.activateOnMove ?? true;
  const isSelected = opts.isSelected ?? defaultIsSelected;

  container.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      const key = e.key;
      const isPrev =
        (orientation !== 'vertical' && key === 'ArrowLeft') || (orientation !== 'horizontal' && key === 'ArrowUp');
      const isNext =
        (orientation !== 'vertical' && key === 'ArrowRight') || (orientation !== 'horizontal' && key === 'ArrowDown');
      const isHome = key === 'Home';
      const isEnd = key === 'End';
      if (!isPrev && !isNext && !isHome && !isEnd) return;

      const allItems = [...container.querySelectorAll<HTMLElement>(opts.itemSelector)];
      const items = allItems.filter((el) => !isElementHidden(el, container) && !isElementDisabled(el));
      if (items.length === 0) return;

      const activeEl = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
      const currentItem = findItemContaining(items, activeEl, container);
      if (!currentItem) return;

      const idx = items.indexOf(currentItem);
      if (idx < 0) return;

      let nextIdx = idx;
      if (isNext) nextIdx = (idx + 1) % items.length;
      else if (isPrev) nextIdx = (idx - 1 + items.length) % items.length;
      else if (isHome) nextIdx = 0;
      else if (isEnd) nextIdx = items.length - 1;

      const nextItem = items[nextIdx];
      if (!nextItem) return;

      e.preventDefault();
      for (const el of allItems) {
        el.tabIndex = el === nextItem ? 0 : -1;
      }
      nextItem.focus?.();

      if (activateOnMove) {
        if (opts.onActivate) {
          opts.onActivate(nextItem);
        } else {
          nextItem.click?.();
        }
        // Ensure roving tabindex stays aligned after any re-render caused by activation.
        const selected = syncRovingTabindex(container, opts.itemSelector, isSelected);
        // A re-render also takes the focused item off the page, so its replacement gets the focus back.
        const focused = document.activeElement;
        if (!focused || focused === document.body) selected?.focus?.();
      }
    },
    listeners
  );
}

function isFocusableControl(el: HTMLElement, root: HTMLElement): boolean {
  if (isElementHidden(el, root) || isElementDisabled(el)) return false;
  if (el.tabIndex < 0) return false;
  const tag = String(el.tagName || '').toUpperCase();
  if (tag === 'INPUT' && (el as HTMLInputElement).type === 'hidden') return false;
  if (INTERACTIVE_TAGS.has(tag)) return true;
  if (typeof el.getAttribute === 'function') {
    const rawTabIndex = el.getAttribute('tabindex');
    if (rawTabIndex !== null && Number(rawTabIndex) >= 0) return true;
  }
  return false;
}

/**
 * Finds and focuses the first visible, enabled interactive control inside `root` in DOM order,
 * or the first matching `preferredSelector` target if one is focusable.
 */
export function focusFirstInteractive(root: HTMLElement | null, preferredSelector?: string): HTMLElement | null {
  if (!root) return null;

  if (preferredSelector && typeof root.querySelectorAll === 'function') {
    for (const candidate of root.querySelectorAll<HTMLElement>(preferredSelector)) {
      if (isFocusableControl(candidate, root)) {
        candidate.focus?.();
        return candidate;
      }
    }
  }

  const walk = (node: HTMLElement): HTMLElement | null => {
    for (const child of (node.children || []) as unknown as HTMLElement[]) {
      if (!child || isElementHidden(child, root)) continue;
      if (isFocusableControl(child, root)) return child;
      const nested = walk(child);
      if (nested) return nested;
    }
    return null;
  };

  const target = walk(root);
  target?.focus?.();
  return target;
}
