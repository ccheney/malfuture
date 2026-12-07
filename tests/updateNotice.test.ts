import { test, vi } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  DEFAULT_UPDATE_MIN_CHECK_GAP_MS,
  DEFAULT_UPDATE_POLL_MS,
  UpdateNoticeController,
  getCurrentBuildId,
  isNewerBuildId,
  shouldShowUpdateNotice,
} from '../src/ui/updateNotice.js';
import { overrideGlobals, readRepoFile } from './uiBatchHelpers.js';

type EventHandler = (event: { type: string; preventDefault?: () => void }) => void;

interface ListenerBus {
  listeners: Map<string, Set<EventHandler>>;
  add(type: string, fn: EventHandler): void;
  remove(type: string, fn: EventHandler): void;
  emit(ev: string | { type: string; preventDefault?: () => void }): void;
}

function createListenerBus(): ListenerBus {
  const listeners = new Map<string, Set<EventHandler>>();
  return {
    listeners,
    add(type, fn) {
      let bucket = listeners.get(type);
      if (!bucket) {
        bucket = new Set();
        listeners.set(type, bucket);
      }
      bucket.add(fn);
    },
    remove(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    emit(ev) {
      const event = typeof ev === 'string' ? { type: ev, preventDefault() {} } : ev;
      for (const fn of [...(listeners.get(event.type) ?? [])]) {
        fn(event);
      }
    },
  };
}

interface FakeUpdateElement {
  tagName: string;
  id: string;
  className: string;
  hidden: boolean;
  open: boolean;
  title: string;
  type: string;
  _textContent: string;
  _attrs: Map<string, string>;
  _classes: Set<string>;
  _bus: ListenerBus;
  children: FakeUpdateElement[];
  parentNode: FakeUpdateElement | null;
  _popoverOpen: boolean;
  showPopoverCalls: number;
  hidePopoverCalls: number;
  focusCalls: number;
  moveBeforeCalls: number;
  style: { cssText: string; display: string };
  classList: {
    add(...names: string[]): void;
    remove(...names: string[]): void;
    contains(name: string): boolean;
  };
  readonly isConnected: boolean;
  textContent: string;
  popover?: string | null;
  showPopover?: () => void;
  hidePopover?: () => void;
  moveBefore?: (node: FakeUpdateElement, ref?: FakeUpdateElement | null) => void;
  setAttribute(k: string, v: unknown): void;
  getAttribute(k: string): string | null;
  hasAttribute(k: string): boolean;
  removeAttribute(k: string): void;
  append(...nodes: FakeUpdateElement[]): void;
  appendChild(node: FakeUpdateElement): FakeUpdateElement;
  remove(): void;
  contains(target: FakeUpdateElement | null | undefined): boolean;
  focus(): void;
  addEventListener(type: string, fn: EventHandler): void;
  removeEventListener(type: string, fn: EventHandler): void;
  dispatchEvent(ev: string | { type: string; preventDefault?: () => void }): boolean;
  matches(selector: string): boolean;
}

interface FakeUpdateDoc {
  visibilityState: string;
  activeElement: FakeUpdateElement | null;
  documentElement: FakeUpdateElement;
  body: FakeUpdateElement;
  createElement(tag: string): FakeUpdateElement;
  addEventListener(type: string, fn: EventHandler): void;
  removeEventListener(type: string, fn: EventHandler): void;
  dispatchEvent(type: string): void;
  ariaNotify?: (text: string, opts?: Record<string, unknown>) => void;
}

interface FakeDomBundle {
  doc: FakeUpdateDoc;
  win: {
    location: { reload: ReturnType<typeof vi.fn> };
    addEventListener(type: string, fn: EventHandler): void;
    removeEventListener(type: string, fn: EventHandler): void;
    dispatchEvent(type: string): void;
  };
  FakeHTMLElement: new (tagName: string) => FakeUpdateElement;
  docListeners: Map<string, Set<EventHandler>>;
  winListeners: Map<string, Set<EventHandler>>;
  ariaNotifications: Array<{ text: string; opts?: Record<string, unknown> }>;
}

function createFakeDom({ withPopover = true, withAriaNotify = false, withMoveBefore = false } = {}): FakeDomBundle {
  const docBus = createListenerBus();
  const winBus = createListenerBus();
  const ariaNotifications: Array<{ text: string; opts?: Record<string, unknown> }> = [];
  const doc = {
    visibilityState: 'visible',
    activeElement: null as FakeUpdateElement | null,
    documentElement: null as unknown as FakeUpdateElement,
    body: null as unknown as FakeUpdateElement,
    createElement: null as unknown as (tag: string) => FakeUpdateElement,
    addEventListener: (type: string, fn: EventHandler) => docBus.add(type, fn),
    removeEventListener: (type: string, fn: EventHandler) => docBus.remove(type, fn),
    dispatchEvent: (type: string) => docBus.emit(type),
  } as FakeUpdateDoc;

  class FakeHTMLElement implements FakeUpdateElement {
    tagName: string;
    id = '';
    className = '';
    hidden = false;
    open = false;
    title = '';
    type = '';
    _textContent = '';
    _attrs = new Map<string, string>();
    _classes = new Set<string>();
    _bus = createListenerBus();
    children: FakeUpdateElement[] = [];
    parentNode: FakeUpdateElement | null = null;
    _popoverOpen = false;
    showPopoverCalls = 0;
    hidePopoverCalls = 0;
    focusCalls = 0;
    moveBeforeCalls = 0;
    style = { cssText: '', display: '' };
    classList: FakeUpdateElement['classList'];
    declare popover?: string | null;
    declare showPopover?: () => void;
    declare hidePopover?: () => void;
    declare moveBefore?: (node: FakeUpdateElement, ref?: FakeUpdateElement | null) => void;

    constructor(tagName: string) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.classList = {
        add: (...names: string[]) => {
          for (const n of names) this._classes.add(n);
        },
        remove: (...names: string[]) => {
          for (const n of names) this._classes.delete(n);
        },
        contains: (name: string) => this._classes.has(name),
      };
    }

    get isConnected(): boolean {
      let cur: FakeUpdateElement | null = this;
      while (cur) {
        if (cur === doc.body || cur === doc.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    get textContent(): string {
      return this._textContent;
    }

    set textContent(v: string) {
      this._textContent = String(v ?? '');
    }

    setAttribute(k: string, v: unknown): void {
      this._attrs.set(k, String(v));
    }

    getAttribute(k: string): string | null {
      return this._attrs.has(k) ? (this._attrs.get(k) ?? null) : null;
    }

    hasAttribute(k: string): boolean {
      return this._attrs.has(k);
    }

    removeAttribute(k: string): void {
      this._attrs.delete(k);
    }

    append(...nodes: FakeUpdateElement[]): void {
      for (const n of nodes) this.appendChild(n);
    }

    appendChild(node: FakeUpdateElement): FakeUpdateElement {
      if (node.parentNode) {
        const idx = node.parentNode.children.indexOf(node);
        if (idx >= 0) node.parentNode.children.splice(idx, 1);
      }
      node.parentNode = this;
      this.children.push(node);
      return node;
    }

    remove(): void {
      if (this.parentNode) {
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
        this.parentNode = null;
      }
    }

    contains(target: FakeUpdateElement | null | undefined): boolean {
      if (!target) return false;
      let cur: FakeUpdateElement | null = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    focus(): void {
      this.focusCalls++;
      doc.activeElement = this;
    }

    addEventListener(type: string, fn: EventHandler): void {
      this._bus.add(type, fn);
    }

    removeEventListener(type: string, fn: EventHandler): void {
      this._bus.remove(type, fn);
    }

    dispatchEvent(ev: string | { type: string; preventDefault?: () => void }): boolean {
      this._bus.emit(ev);
      return true;
    }

    matches(selector: string): boolean {
      if (selector === ':popover-open') return this._popoverOpen;
      return false;
    }
  }

  if (withPopover) {
    FakeHTMLElement.prototype.popover = null;
    FakeHTMLElement.prototype.showPopover = function showPopover(this: FakeHTMLElement) {
      this.showPopoverCalls++;
      this._popoverOpen = true;
    };
    FakeHTMLElement.prototype.hidePopover = function hidePopover(this: FakeHTMLElement) {
      this.hidePopoverCalls++;
      this._popoverOpen = false;
    };
  }

  if (withMoveBefore) {
    FakeHTMLElement.prototype.moveBefore = function moveBefore(
      this: FakeHTMLElement,
      node: FakeUpdateElement,
      ref?: FakeUpdateElement | null
    ) {
      this.moveBeforeCalls++;
      if (node.parentNode) {
        const idx = node.parentNode.children.indexOf(node);
        if (idx >= 0) node.parentNode.children.splice(idx, 1);
      }
      node.parentNode = this;
      if (ref) {
        const refIdx = this.children.indexOf(ref);
        if (refIdx >= 0) {
          this.children.splice(refIdx, 0, node);
          return;
        }
      }
      this.children.push(node);
    };
  }

  doc.createElement = (tag: string) => new FakeHTMLElement(tag);
  doc.documentElement = new FakeHTMLElement('html');
  doc.body = new FakeHTMLElement('body');
  doc.documentElement.appendChild(doc.body);

  if (withAriaNotify) {
    doc.ariaNotify = (text, opts) => {
      ariaNotifications.push({ text, opts });
    };
  }

  const win = {
    location: { reload: vi.fn() },
    addEventListener: (type: string, fn: EventHandler) => winBus.add(type, fn),
    removeEventListener: (type: string, fn: EventHandler) => winBus.remove(type, fn),
    dispatchEvent: (type: string) => winBus.emit(type),
  };

  return {
    doc,
    win,
    FakeHTMLElement,
    docListeners: docBus.listeners,
    winListeners: winBus.listeners,
    ariaNotifications,
  };
}

function withMockGlobals<T>(dom: FakeDomBundle, fn: () => T): T {
  const restore = overrideGlobals({
    document: dom.doc,
    window: dom.win,
    HTMLElement: dom.FakeHTMLElement,
  });

  try {
    const out = fn();
    if (out && typeof (out as { then?: unknown }).then === 'function') {
      return (out as unknown as Promise<unknown>).finally(restore) as unknown as T;
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

function findById(root: FakeUpdateElement | null, id: string): FakeUpdateElement | null {
  if (!root) return null;
  if (root.id === id) return root;
  for (const child of root.children || []) {
    const hit = findById(child, id);
    if (hit) return hit;
  }
  return null;
}

function makeBuildFetch(getBuildId: () => string, calls?: Array<{ url: string; init?: RequestInit }>): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls?.push({ url: String(input), init });
    return { ok: true, json: async () => ({ buildId: getBuildId() }) } as unknown as Response;
  }) as typeof fetch;
}

// ---------------------------------------------------------------------------
// 1. Pure helpers
// ---------------------------------------------------------------------------

test('updateNotice pure helpers: isNewerBuildId & shouldShowUpdateNotice', () => {
  assert.equal(getCurrentBuildId(), 'dev');

  // Dev & empty/invalid builds are ignored
  assert.equal(isNewerBuildId('dev', 'build-2'), false);
  assert.equal(isNewerBuildId('build-1', 'dev'), false);
  assert.equal(isNewerBuildId('dev', 'dev'), false);
  assert.equal(isNewerBuildId('', 'build-2'), false);
  assert.equal(isNewerBuildId(null, 'build-2'), false);
  assert.equal(isNewerBuildId('build-1', ''), false);
  assert.equal(isNewerBuildId('build-1', null), false);
  assert.equal(isNewerBuildId('build-1', 12345), false);

  // Same build (including surrounding whitespace) is ignored
  assert.equal(isNewerBuildId('build-1', 'build-1'), false);
  assert.equal(isNewerBuildId('build-1', '  build-1  '), false);

  // Newer / different non-dev build is detected
  assert.equal(isNewerBuildId('build-1', 'build-2'), true);

  // Visibility policy: gameplay suppresses, dismiss suppresses only that buildId
  assert.equal(
    shouldShowUpdateNotice({
      availableBuildId: 'build-2',
      dismissedBuildId: null,
      isNonGameplayScreen: false,
    }),
    false,
    'active gameplay suppresses notice'
  );
  assert.equal(
    shouldShowUpdateNotice({
      availableBuildId: null,
      dismissedBuildId: null,
      isNonGameplayScreen: true,
    }),
    false,
    'no available build stays hidden'
  );
  assert.equal(
    shouldShowUpdateNotice({
      availableBuildId: 'build-2',
      dismissedBuildId: 'build-2',
      isNonGameplayScreen: true,
    }),
    false,
    'dismissed build stays suppressed'
  );
  assert.equal(
    shouldShowUpdateNotice({
      availableBuildId: 'build-3',
      dismissedBuildId: 'build-2',
      isNonGameplayScreen: true,
    }),
    true,
    'newer build after dismiss re-appears'
  );
});

// ---------------------------------------------------------------------------
// 2. Controller behavior: gameplay suppression, polling, popover chip
// ---------------------------------------------------------------------------

test('UpdateNoticeController does NOT poll or render during gameplay', async () => {
  vi.useFakeTimers();
  const dom = createFakeDom();
  try {
    await withMockGlobals(dom, async () => {
      const fetchCalls: Array<{ url: string; init?: RequestInit }> = [];
      const controller = new UpdateNoticeController({
        currentBuildId: 'build-1',
        pollMs: 60_000,
        minCheckGapMs: 10_000,
        isNonGameplayScreen: () => false,
        fetchImpl: makeBuildFetch(() => 'build-2', fetchCalls),
      });

      controller.start();
      await Promise.resolve();
      assert.equal(fetchCalls.length, 0, 'start() does not poll during gameplay');
      assert.equal(controller.isVisible, false);

      await vi.advanceTimersByTimeAsync(DEFAULT_UPDATE_POLL_MS * 2);
      assert.equal(fetchCalls.length, 0, 'interval ticks skip polling during gameplay');

      const checked = await controller.checkNow();
      assert.equal(checked, false);
      assert.equal(fetchCalls.length, 0, 'unforced checkNow() skips polling during gameplay');

      // Even if a build is flagged, active gameplay suppresses the DOM chip
      controller.notifyAvailableBuild('build-2');
      assert.equal(controller.availableBuildId, 'build-2');
      assert.equal(controller.isVisible, false);
      assert.equal(findById(dom.doc.body, 'update-notice-chip'), null);

      controller.destroy();
    });
  } finally {
    vi.useRealTimers();
  }
});

test('UpdateNoticeController polls with no-store on non-gameplay screens, renders popover="manual", and transitions across gameplay', async () => {
  vi.useFakeTimers();
  const dom = createFakeDom({ withPopover: true });
  try {
    await withMockGlobals(dom, async () => {
      let clock = 100_000;
      let nonGameplay = true;
      let remoteBuild = 'build-1';
      const fetchCalls: Array<{ url: string; init?: RequestInit }> = [];

      const controller = new UpdateNoticeController({
        currentBuildId: 'build-1',
        pollMs: DEFAULT_UPDATE_POLL_MS,
        minCheckGapMs: DEFAULT_UPDATE_MIN_CHECK_GAP_MS,
        isNonGameplayScreen: () => nonGameplay,
        now: () => clock,
        fetchImpl: makeBuildFetch(() => remoteBuild, fetchCalls),
      });

      controller.start();
      await Promise.resolve();
      await Promise.resolve();

      assert.equal(fetchCalls.length, 1);
      assert.match(fetchCalls[0].url, /^\.\/version\.json\?t=100000$/);
      assert.equal(fetchCalls[0].init?.cache, 'no-store');
      assert.equal(controller.isVisible, false, 'same build does not show chip');

      // Next scheduled poll detects a new deployment
      remoteBuild = 'build-2';
      clock += DEFAULT_UPDATE_POLL_MS;
      await vi.advanceTimersByTimeAsync(DEFAULT_UPDATE_POLL_MS);

      assert.equal(fetchCalls.length, 2);
      assert.equal(controller.availableBuildId, 'build-2');
      assert.equal(controller.isVisible, true);

      const chip = findById(dom.doc.body, 'update-notice-chip');
      assert.ok(chip, 'chip rendered into document.body');
      assert.equal(chip.getAttribute('popover'), 'manual');
      assert.equal(chip.hidden, false);
      assert.equal(chip.showPopoverCalls, 1);
      assert.equal(chip.matches(':popover-open'), true);

      // Entering gameplay hides the chip
      nonGameplay = false;
      assert.equal(controller.syncVisibility(), false);
      assert.equal(controller.isVisible, false);
      assert.equal(chip.hidden, true);
      assert.equal(chip.hidePopoverCalls, 1);
      assert.equal(chip.matches(':popover-open'), false);

      // Returning to a non-gameplay screen re-shows the chip
      nonGameplay = true;
      clock += 1_000; // within minCheckGapMs so no extra fetch needed to re-show
      assert.equal(controller.syncVisibility(), true);
      assert.equal(controller.isVisible, true);
      assert.equal(chip.hidden, false);
      assert.equal(chip.showPopoverCalls, 2);
      assert.equal(chip.matches(':popover-open'), true);

      controller.destroy();
      assert.equal(findById(dom.doc.body, 'update-notice-region'), null, 'destroy removes region');
      assert.equal(dom.docListeners.get('visibilitychange')?.size ?? 0, 0);
      assert.equal(dom.winListeners.get('focus')?.size ?? 0, 0);
    });
  } finally {
    vi.useRealTimers();
  }
});

// ---------------------------------------------------------------------------
// 3. Re-homing into open modal <dialog>, dismiss + focus restore, reload, ARIA
// ---------------------------------------------------------------------------

test('UpdateNoticeController re-homes into getActiveModalHost() open <dialog> and back to document.body', () => {
  const dom = createFakeDom({ withPopover: true, withMoveBefore: true });
  withMockGlobals(dom, () => {
    const dialog = dom.doc.createElement('dialog');
    dialog.id = 'skirmish-dialog';
    dialog.open = true;
    dom.doc.body.appendChild(dialog);

    let activeHost: FakeUpdateElement | null = dialog;
    const controller = new UpdateNoticeController({
      currentBuildId: 'build-1',
      isNonGameplayScreen: () => true,
      getActiveModalHost: () => activeHost as unknown as HTMLElement | null,
    });

    controller.notifyAvailableBuild('build-2');
    const region = findById(dom.doc.body, 'update-notice-region');
    assert.ok(region);
    assert.equal(region.parentNode, dialog, 'chip region mounts inside open modal dialog');

    // Closing the modal while staying on a non-gameplay screen moves region back to document.body
    activeHost = null;
    controller.syncVisibility();
    assert.equal(region.parentNode, dom.doc.body, 'chip region re-homes back to document.body');
    assert.equal(dom.doc.body.moveBeforeCalls, 1, 'uses moveBefore when connected and supported');

    // Re-opening a modal moves it back into the dialog
    activeHost = dialog;
    controller.syncVisibility();
    assert.equal(region.parentNode, dialog);
    assert.equal(dialog.moveBeforeCalls, 1);

    controller.destroy();
  });
});

test('UpdateNoticeController dismiss suppresses only that buildId, restores focus, and reload triggers onReload', async () => {
  const dom = createFakeDom({ withPopover: false });
  await withMockGlobals(dom, async () => {
    let clock = 50_000;
    let remoteBuild = 'build-2';
    const onReload = vi.fn();

    const triggerBtn = dom.doc.createElement('button');
    triggerBtn.id = 'lobby-btn';
    dom.doc.body.appendChild(triggerBtn);
    triggerBtn.focus();

    const controller = new UpdateNoticeController({
      currentBuildId: 'build-1',
      minCheckGapMs: 0,
      isNonGameplayScreen: () => true,
      onReload,
      now: () => clock,
      fetchImpl: makeBuildFetch(() => remoteBuild),
    });

    await controller.checkNow();
    assert.equal(controller.isVisible, true);

    const chip = findById(dom.doc.body, 'update-notice-chip');
    const refreshBtn = findById(dom.doc.body, 'btn-update-refresh');
    const dismissBtn = findById(dom.doc.body, 'btn-update-dismiss');
    assert.ok(chip && refreshBtn && dismissBtn);
    assert.equal(chip.classList.contains('is-open'), true, 'class fallback when native popover is unavailable');

    // Reload button triggers onReload
    refreshBtn.dispatchEvent({ type: 'click', preventDefault() {} });
    assert.equal(onReload.mock.calls.length, 1);

    // Move focus into the dismiss button, then dismiss
    dom.doc.activeElement = dismissBtn;
    let prevented = false;
    dismissBtn.dispatchEvent({
      type: 'click',
      preventDefault() {
        prevented = true;
      },
    });
    assert.equal(prevented, true);
    assert.equal(controller.isVisible, false);
    assert.equal(chip.hidden, true);
    assert.equal(chip.classList.contains('is-open'), false);
    assert.equal(triggerBtn.focusCalls, 2, 'focus restored to prior active element on dismiss');
    assert.equal(dom.doc.activeElement, triggerBtn);

    // Same build remains suppressed on future checks & syncs
    clock += 1_000;
    await controller.checkNow();
    assert.equal(controller.isVisible, false);

    // Newer build supersedes the dismissed buildId and re-appears
    remoteBuild = 'build-3';
    clock += 1_000;
    await controller.checkNow();
    assert.equal(controller.availableBuildId, 'build-3');
    assert.equal(controller.isVisible, true);
    assert.equal(chip.hidden, false);

    controller.destroy();
  });
});

test('UpdateNoticeController uses document.ariaNotify when present and live-region fallback otherwise', () => {
  // 1. ariaNotify present
  const domWithNotify = createFakeDom({ withAriaNotify: true });
  withMockGlobals(domWithNotify, () => {
    const controller = new UpdateNoticeController({
      currentBuildId: 'build-1',
      isNonGameplayScreen: () => true,
    });
    controller.notifyAvailableBuild('build-2');
    assert.equal(domWithNotify.ariaNotifications.length, 1);
    assert.match(domWithNotify.ariaNotifications[0].text, /NEW UPDATE READY/);
    assert.deepEqual(domWithNotify.ariaNotifications[0].opts, { priority: 'normal' });

    const liveEl = findById(domWithNotify.doc.body, 'update-notice-live');
    assert.ok(liveEl);
    assert.equal(liveEl.textContent, '', 'live region left empty when ariaNotify succeeds');

    // Re-showing the same build does not repeat announcement
    controller.syncVisibility();
    assert.equal(domWithNotify.ariaNotifications.length, 1);
    controller.destroy();
  });

  // 2. Live-region fallback when ariaNotify is absent
  const domFallback = createFakeDom({ withAriaNotify: false });
  withMockGlobals(domFallback, () => {
    const controller = new UpdateNoticeController({
      currentBuildId: 'build-1',
      isNonGameplayScreen: () => true,
    });
    controller.notifyAvailableBuild('build-2');
    const liveEl = findById(domFallback.doc.body, 'update-notice-live');
    assert.ok(liveEl);
    assert.equal(liveEl.getAttribute('aria-live'), 'polite');
    assert.equal(liveEl.getAttribute('aria-atomic'), 'true');
    assert.match(liveEl.textContent, /NEW UPDATE READY.*Refresh to load the latest deployment\./);
    controller.destroy();
  });
});

// ---------------------------------------------------------------------------
// 4. Config checks: vite.config.ts & vercel.json
// ---------------------------------------------------------------------------

test('vite.config.ts defines __MALFUTURE_BUILD_ID__ and writes version.json; vercel.json sets no-store on /version.json', async () => {
  const viteSrc = readRepoFile('vite.config.ts');
  assert.match(viteSrc, /__MALFUTURE_BUILD_ID__:\s*JSON\.stringify\(buildId\)/);
  assert.match(viteSrc, /resolve\(outDir,\s*['"]version\.json['"]\)/);

  const viteMod = await import('../vite.config.js');
  const serveCfg = viteMod.default({ command: 'serve', mode: 'development' });
  const buildCfg = viteMod.default({ command: 'build', mode: 'production' });
  assert.equal(serveCfg.define?.__MALFUTURE_BUILD_ID__, JSON.stringify('dev'));
  assert.notEqual(buildCfg.define?.__MALFUTURE_BUILD_ID__, JSON.stringify('dev'));
  const plugins = (buildCfg.plugins ?? []) as Array<{ name?: string; closeBundle?: unknown } | null | false>;
  assert.ok(
    plugins.some((p) => Boolean(p && p.name === 'copy-static-runtime-assets' && typeof p.closeBundle === 'function')),
    'build plugin writes version.json on closeBundle'
  );

  const vercelCfg = JSON.parse(readRepoFile('vercel.json')) as {
    headers?: Array<{ source: string; headers?: Array<{ key: string; value: string }> }>;
  };
  const versionRule = (vercelCfg.headers ?? []).find((h) => h.source === '/version.json');
  assert.ok(versionRule, 'vercel.json defines a header rule for /version.json');
  const cacheHdr = (versionRule.headers ?? []).find((h) => h.key.toLowerCase() === 'cache-control');
  assert.ok(cacheHdr, '/version.json specifies Cache-Control');
  assert.match(cacheHdr.value, /\bno-store\b/);
});
