import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_UPDATE_MIN_CHECK_GAP_MS,
  DEFAULT_UPDATE_POLL_MS,
  UpdateNoticeController,
  getCurrentBuildId,
  isNewerBuildId,
  shouldShowUpdateNotice,
} from '../src/ui/updateNotice.js';

function createFakeDom({ withPopover = true, withAriaNotify = false, withMoveBefore = false } = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const ariaNotifications = [];
  const doc = {
    visibilityState: 'visible',
    activeElement: null,
    documentElement: null,
    body: null,
    createElement: null,
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(type) {
      for (const fn of [...(docListeners.get(type) || [])]) fn({ type });
    },
  };

  class FakeHTMLElement {
    constructor(tagName) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.id = '';
      this.className = '';
      this.hidden = false;
      this.title = '';
      this.type = '';
      this._textContent = '';
      this._attrs = new Map();
      this._classes = new Set();
      this._listeners = new Map();
      this.children = [];
      this.parentNode = null;
      this._popoverOpen = false;
      this.showPopoverCalls = 0;
      this.hidePopoverCalls = 0;
      this.focusCalls = 0;
      this.moveBeforeCalls = 0;
      this.style = { cssText: '', display: '' };

      this.classList = {
        add: (...names) => {
          for (const n of names) this._classes.add(n);
        },
        remove: (...names) => {
          for (const n of names) this._classes.delete(n);
        },
        contains: (name) => this._classes.has(name),
      };
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.body || cur === doc.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    get textContent() {
      return this._textContent;
    }

    set textContent(v) {
      this._textContent = String(v ?? '');
    }

    setAttribute(k, v) {
      this._attrs.set(k, String(v));
    }

    getAttribute(k) {
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    }

    hasAttribute(k) {
      return this._attrs.has(k);
    }

    removeAttribute(k) {
      this._attrs.delete(k);
    }

    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    }

    appendChild(node) {
      if (node.parentNode) {
        const idx = node.parentNode.children.indexOf(node);
        if (idx >= 0) node.parentNode.children.splice(idx, 1);
      }
      node.parentNode = this;
      this.children.push(node);
      return node;
    }

    remove() {
      if (this.parentNode) {
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
        this.parentNode = null;
      }
    }

    contains(target) {
      if (!target) return false;
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    focus() {
      this.focusCalls++;
      doc.activeElement = this;
    }

    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }

    dispatchEvent(ev) {
      const event = typeof ev === 'string' ? { type: ev, preventDefault() {} } : ev;
      for (const fn of [...(this._listeners.get(event.type) || [])]) {
        fn(event);
      }
      return true;
    }

    matches(selector) {
      if (selector === ':popover-open') return this._popoverOpen;
      return false;
    }
  }

  if (withPopover) {
    FakeHTMLElement.prototype.popover = null;
    FakeHTMLElement.prototype.showPopover = function showPopover() {
      this.showPopoverCalls++;
      this._popoverOpen = true;
    };
    FakeHTMLElement.prototype.hidePopover = function hidePopover() {
      this.hidePopoverCalls++;
      this._popoverOpen = false;
    };
  }

  if (withMoveBefore) {
    FakeHTMLElement.prototype.moveBefore = function moveBefore(node, ref) {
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

  doc.createElement = (tag) => new FakeHTMLElement(tag);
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
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(type) {
      for (const fn of [...(winListeners.get(type) || [])]) fn({ type });
    },
  };

  return { doc, win, FakeHTMLElement, docListeners, winListeners, ariaNotifications };
}

function withMockGlobals(dom, fn) {
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const prevWin = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevHtmlEl = Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement');

  Object.defineProperty(globalThis, 'document', { value: dom.doc, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'window', { value: dom.win, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'HTMLElement', {
    value: dom.FakeHTMLElement,
    configurable: true,
    writable: true,
  });

  const restore = () => {
    if (prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete globalThis.document;
    if (prevWin) Object.defineProperty(globalThis, 'window', prevWin);
    else delete globalThis.window;
    if (prevHtmlEl) Object.defineProperty(globalThis, 'HTMLElement', prevHtmlEl);
    else delete globalThis.HTMLElement;
  };

  try {
    const out = fn();
    if (out && typeof out.then === 'function') {
      return out.finally(restore);
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

function findById(root, id) {
  if (!root) return null;
  if (root.id === id) return root;
  for (const child of root.children || []) {
    const hit = findById(child, id);
    if (hit) return hit;
  }
  return null;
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
    shouldShowUpdateNotice({ availableBuildId: 'build-2', dismissedBuildId: null, isNonGameplayScreen: false }),
    false,
    'active gameplay suppresses notice'
  );
  assert.equal(
    shouldShowUpdateNotice({ availableBuildId: null, dismissedBuildId: null, isNonGameplayScreen: true }),
    false,
    'no available build stays hidden'
  );
  assert.equal(
    shouldShowUpdateNotice({ availableBuildId: 'build-2', dismissedBuildId: 'build-2', isNonGameplayScreen: true }),
    false,
    'dismissed build stays suppressed'
  );
  assert.equal(
    shouldShowUpdateNotice({ availableBuildId: 'build-3', dismissedBuildId: 'build-2', isNonGameplayScreen: true }),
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
      const fetchCalls = [];
      const controller = new UpdateNoticeController({
        currentBuildId: 'build-1',
        pollMs: 60_000,
        minCheckGapMs: 10_000,
        isNonGameplayScreen: () => false,
        fetchImpl: async (url, init) => {
          fetchCalls.push({ url, init });
          return { ok: true, json: async () => ({ buildId: 'build-2' }) };
        },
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
      const fetchCalls = [];

      const controller = new UpdateNoticeController({
        currentBuildId: 'build-1',
        pollMs: DEFAULT_UPDATE_POLL_MS,
        minCheckGapMs: DEFAULT_UPDATE_MIN_CHECK_GAP_MS,
        isNonGameplayScreen: () => nonGameplay,
        now: () => clock,
        fetchImpl: async (url, init) => {
          fetchCalls.push({ url, init });
          return { ok: true, json: async () => ({ buildId: remoteBuild }) };
        },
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

    let activeHost = dialog;
    const controller = new UpdateNoticeController({
      currentBuildId: 'build-1',
      isNonGameplayScreen: () => true,
      getActiveModalHost: () => activeHost,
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
      fetchImpl: async () => ({ ok: true, json: async () => ({ buildId: remoteBuild }) }),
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
// 4. Config checks: vite.config.js & vercel.json
// ---------------------------------------------------------------------------

test('vite.config.js defines __MALFUTURE_BUILD_ID__ and writes version.json; vercel.json sets no-store on /version.json', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const viteSrc = fs.readFileSync(path.join(rootDir, 'vite.config.js'), 'utf8');
  assert.match(viteSrc, /__MALFUTURE_BUILD_ID__:\s*JSON\.stringify\(buildId\)/);
  assert.match(viteSrc, /resolve\(outDir,\s*['"]version\.json['"]\)/);

  const viteMod = await import('../vite.config.js');
  const serveCfg = viteMod.default({ command: 'serve' });
  const buildCfg = viteMod.default({ command: 'build' });
  assert.equal(serveCfg.define.__MALFUTURE_BUILD_ID__, JSON.stringify('dev'));
  assert.notEqual(buildCfg.define.__MALFUTURE_BUILD_ID__, JSON.stringify('dev'));
  assert.ok(
    buildCfg.plugins.some((p) => p?.name === 'copy-static-runtime-assets' && typeof p.closeBundle === 'function'),
    'build plugin writes version.json on closeBundle'
  );

  const vercelCfg = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));
  const versionRule = (vercelCfg.headers || []).find((h) => h.source === '/version.json');
  assert.ok(versionRule, 'vercel.json defines a header rule for /version.json');
  const cacheHdr = (versionRule.headers || []).find((h) => h.key.toLowerCase() === 'cache-control');
  assert.ok(cacheHdr, '/version.json specifies Cache-Control');
  assert.match(cacheHdr.value, /\bno-store\b/);
});
