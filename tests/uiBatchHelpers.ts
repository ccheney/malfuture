import fs from 'node:fs';
import path from 'node:path';
import {
  addMapListener,
  createDefaultFakeWindow,
  createElementRegistrar,
  createFakeCanvasCtx,
  createFakeElement,
  createMockStorage,
  removeMapListener,
  type FakeCanvasContext,
  type FakeElement,
  type FakeEvent,
  type FakeListener,
  type MockStorage,
} from './testDom.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

export function readRepoFile(...parts: string[]): string {
  return fs.readFileSync(path.join(REPO_ROOT, ...parts), 'utf8');
}

/** Returns the declaration block of the first rule whose selector list is exactly `selector`. */
export function cssRuleBody(css: string, selector: string): string {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = css.match(new RegExp(`(?:^|\\n)${esc}\\s*\\{([^}]*)\\}`));
  if (!m) throw new Error(`rule ${selector} not found`);
  return m[1];
}

/**
 * Every innermost rule in `css`, including those nested in @media or other at-rule blocks, with its
 * selectors split and trimmed. Comments and leading `@import`-style statements are dropped so their
 * text is never read as a selector.
 */
export function cssRules(css: string): { selectors: string[]; body: string }[] {
  const out: { selectors: string[]; body: string }[] = [];
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const prelude = m[1].slice(m[1].lastIndexOf(';') + 1);
    out.push({ selectors: splitTopLevelSelectors(prelude), body: m[2] });
  }
  return out;
}

export function splitTopLevelSelectors(sel: string, trim = true): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of sel) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(trim ? cur.trim() : cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (!trim || cur.trim()) out.push(trim ? cur.trim() : cur);
  return out;
}

export function overrideGlobals(overrides: Record<string, unknown>): () => void {
  const g = globalThis as Record<string, unknown>;
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries(overrides)) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    if (value === undefined) {
      Reflect.deleteProperty(g, key);
    } else {
      try {
        g[key] = value;
      } catch {
        Object.defineProperty(globalThis, key, {
          value,
          configurable: true,
          writable: true,
          enumerable: true,
        });
      }
    }
  }
  return () => {
    for (const [key, desc] of saved.entries()) {
      if (!desc) {
        Reflect.deleteProperty(g, key);
      } else {
        try {
          Object.defineProperty(globalThis, key, desc);
        } catch {
          g[key] = desc.value;
        }
      }
    }
  };
}

export interface FrontFakeElement extends FakeElement {
  scrollTop: number;
  scrollHeight: number;
  _focused: boolean;
  _textContent: string;
  dispatchEvent(evt: Partial<FakeEvent> | string): boolean;
  getContext(kind?: string): FrontFakeCanvasContext | null;
}

export interface FrontFakeCanvasContext extends FakeCanvasContext {
  lineCap: string;
  lineJoin: string;
  imageSmoothingEnabled: boolean;
}

export function createFrontCanvasCtx(): FrontFakeCanvasContext {
  return {
    ...createFakeCanvasCtx(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: '',
    lineJoin: '',
    font: '',
    textAlign: '',
    textBaseline: '',
    globalAlpha: 1,
    imageSmoothingEnabled: true,
  };
}

export function createProxyCanvas2dCtx(): Record<string, unknown> {
  return new Proxy<Record<string, unknown>>(
    {},
    {
      get(_target, prop) {
        if (prop === 'createRadialGradient' || prop === 'createLinearGradient') {
          return () => ({ addColorStop() {} });
        }
        if (prop === 'createImageData') {
          return (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
        }
        if (prop === 'measureText') {
          return (s: unknown) => ({ width: String(s || '').length * 8 });
        }
        return () => {};
      },
      set() {
        return true;
      },
    }
  );
}

export interface FrontElementOptions {
  width?: number;
  height?: number;
  rectWidth?: number;
  rectHeight?: number;
  canvasCtx?: '2d' | 'null';
  nonBubblingTypes?: ReadonlySet<string>;
}

export function createFrontFakeElement(tagName = 'div', id = '', opts: FrontElementOptions = {}): FrontFakeElement {
  const base = createFakeElement(tagName, id) as unknown as FrontFakeElement;
  base.width = opts.width ?? 340;
  base.height = opts.height ?? 340;
  base.scrollTop = 0;
  base.scrollHeight = 100;
  base._focused = false;
  base._textContent = '';

  const rectW = opts.rectWidth ?? 1440;
  const rectH = opts.rectHeight ?? 900;
  const nonBubbling = opts.nonBubblingTypes;

  Object.defineProperty(base, 'textContent', {
    configurable: true,
    enumerable: true,
    get(): string {
      if (base.children.length > 0 && !base._textContent) {
        return base.children.map((c) => c.textContent || '').join('');
      }
      return base._textContent;
    },
    set(v: string) {
      base._textWrites++;
      base._textContent = String(v ?? '');
      base.children.length = 0;
    },
  });

  const baseSetAttribute = base.setAttribute.bind(base);
  base.setAttribute = (k: string, v: unknown) => {
    baseSetAttribute(k, v);
    if (k === 'type') base.type = String(v);
    if (k === 'tabindex') base.tabIndex = Number(v);
  };

  // A browser drops the focus of anything taken out of the page, even if it goes straight back in.
  const dropFocus = (node: FakeElement) => {
    const doc = (globalThis as Record<string, unknown>).document as { activeElement?: unknown } | undefined;
    for (let at = doc?.activeElement as FakeElement | null | undefined; at; at = at.parentNode) {
      if (at === node) doc!.activeElement = null;
    }
  };

  const insert = (parent: FakeElement, child: FakeElement, index: () => number) => {
    if (child.parentNode && Array.isArray(child.parentNode.children)) {
      dropFocus(child);
      const idx = child.parentNode.children.indexOf(child);
      if (idx >= 0) child.parentNode.children.splice(idx, 1);
    }
    child.parentNode = parent;
    child.parentElement = parent;
    parent.children.splice(index(), 0, child);
  };

  base.appendChild = <T extends FakeElement | null | undefined>(child: T): T => {
    if (child && typeof child === 'object') insert(base, child, () => base.children.length);
    return child;
  };

  base.before = (...nodes: FakeElement[]) => {
    const parent = base.parentNode;
    if (parent) for (const node of nodes) insert(parent, node, () => parent.children.indexOf(base));
  };

  base.after = (...nodes: FakeElement[]) => {
    const parent = base.parentNode;
    if (parent) for (const node of nodes.reverse()) insert(parent, node, () => parent.children.indexOf(base) + 1);
  };

  const baseRemove = base.remove.bind(base);
  base.remove = () => {
    dropFocus(base);
    baseRemove();
  };

  base.append = (...nodes: Array<FakeElement | string | null | undefined>) => {
    for (const n of nodes) {
      if (n && typeof n === 'object') base.appendChild(n);
    }
  };

  base.replaceChildren = (...nodes: Array<FakeElement | string | null | undefined>) => {
    for (const ch of base.children) {
      dropFocus(ch);
      ch.parentNode = null;
      ch.parentElement = null;
    }
    base.children.length = 0;
    base._textContent = '';
    base.append(...nodes);
  };

  base.dispatchEvent = (evt: Partial<FakeEvent> | string): boolean => {
    let stopped = false;
    let prevented = false;
    const raw = evt && typeof evt === 'object' ? evt : { type: String(evt) };
    const ev: FakeEvent & { defaultPrevented: boolean } = {
      type: raw.type || '',
      target: raw.target || base,
      currentTarget: base,
      get defaultPrevented() {
        return prevented;
      },
      preventDefault() {
        prevented = true;
      },
      stopPropagation() {
        stopped = true;
      },
      ...raw,
    };
    if (!ev.target) ev.target = base;
    let cur: FakeElement | null = base;
    while (cur && !stopped) {
      ev.currentTarget = cur;
      for (const fn of [...(cur._listeners.get(ev.type) || [])]) {
        fn(ev);
      }
      if (nonBubbling?.has(ev.type)) break;
      cur = cur.parentElement || cur.parentNode;
    }
    return !prevented;
  };

  base.click = () => {
    if (base.disabled) return;
    if (base.tagName === 'INPUT' && base.type === 'checkbox') {
      base.checked = !base.checked;
      base.dispatchEvent({ type: 'change', target: base });
      return;
    }
    base.dispatchEvent({ type: 'click', target: base });
  };

  base.focus = () => {
    base._focused = true;
    const doc = (globalThis as Record<string, unknown>).document as { activeElement?: unknown } | undefined;
    if (doc && typeof doc === 'object') doc.activeElement = base;
  };

  base.blur = () => {
    const doc = (globalThis as Record<string, unknown>).document as { activeElement?: unknown } | undefined;
    if (doc && typeof doc === 'object' && doc.activeElement === base) doc.activeElement = null;
  };

  base.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    width: rectW,
    height: rectH,
    right: rectW,
    bottom: rectH,
  });

  if (opts.canvasCtx === 'null' || (opts.canvasCtx === undefined && base.tagName !== 'CANVAS')) {
    base.getContext = () => null;
  } else {
    base.getContext = () => createFrontCanvasCtx();
  }

  return base;
}

export type FrontElementRegistrar = (
  id: string,
  tag?: string,
  cls?: string,
  attrs?: Record<string, string | boolean | number>
) => FrontFakeElement;

export function mountCommandMenu(reg: FrontElementRegistrar) {
  const menu = reg('command-menu-dialog', 'dialog');
  const resume = reg('btn-cmd-resume', 'button');
  menu.appendChild(resume);
  return menu;
}

export interface FrontHarness {
  byId: Map<string, FrontFakeElement>;
  body: FrontFakeElement;
  skirmishDialog: FrontFakeElement;
  storage: MockStorage;
  docListeners: Map<string, FakeListener[]>;
  reg: FrontElementRegistrar;
  restore(): void;
}

export function installFrontHarness(opts?: {
  elementOpts?: FrontElementOptions;
  createElement?: (tag?: string, id?: string) => FrontFakeElement;
  extraWindow?: Record<string, unknown>;
  extraDocument?: Record<string, unknown>;
  bodyQuery?: boolean;
}): FrontHarness {
  const byId = new Map<string, FrontFakeElement>();
  const storage = createMockStorage();
  const elOpts = opts?.elementOpts;
  const makeEl = opts?.createElement ?? ((tag = 'div', id = '') => createFrontFakeElement(tag, id, elOpts));
  const body = makeEl('body');
  const docListeners = new Map<string, FakeListener[]>();

  const reg: FrontElementRegistrar = createElementRegistrar(byId, (tag, id) => makeEl(tag, id));

  const skirmishDialog = reg('skirmish-dialog', 'dialog');

  const queryContainer = () => (opts?.bodyQuery ? body : skirmishDialog);
  const docObj: Record<string, unknown> = {
    body,
    documentElement: makeEl('html'),
    activeElement: null as FakeElement | null,
    hidden: false,
    visibilityState: 'visible',
    getElementById: (id: string) => byId.get(id) || null,
    querySelector: (sel: string) =>
      sel.startsWith('#') ? byId.get(sel.slice(1)) || null : queryContainer().querySelector(sel),
    querySelectorAll: (sel: string) => queryContainer().querySelectorAll(sel),
    createElement: (tag: string) => makeEl(tag),
    createTextNode: (text: string) => {
      const node = makeEl('#text');
      node.textContent = text;
      return node;
    },
    addEventListener(type: string, fn: FakeListener) {
      addMapListener(docListeners, type, fn);
    },
    removeEventListener(type: string, fn: FakeListener) {
      removeMapListener(docListeners, type, fn);
    },
    dispatchEvent(evt: Partial<FakeEvent> | string) {
      const ev = typeof evt === 'string' ? { type: evt } : evt;
      for (const fn of [...(docListeners.get(ev.type || '') || [])]) {
        fn({
          type: ev.type || '',
          preventDefault() {},
          stopPropagation() {},
          ...ev,
        });
      }
      return true;
    },
    ...(opts?.extraDocument || {}),
  };

  const winObj: Record<string, unknown> = createDefaultFakeWindow(storage, docObj, opts?.extraWindow);

  const restore = overrideGlobals({
    document: docObj,
    window: winObj,
    localStorage: storage,
    HTMLInputElement: function HTMLInputElement() {},
    HTMLDialogElement: function HTMLDialogElement() {},
    HTMLButtonElement: function HTMLButtonElement() {},
    HTMLCanvasElement: function HTMLCanvasElement() {},
    HTMLElement: function HTMLElement() {},
  });

  return {
    byId,
    body,
    skirmishDialog,
    storage,
    docListeners,
    reg,
    restore,
  };
}

export const FRONT_GAME_MODE_TABS: ReadonlyArray<readonly [string, string]> = [
  ['btn-gamemode-skirmish', 'skirmish'],
  ['btn-gamemode-siege', 'siege_protocol'],
  ['btn-gamemode-monolith', 'monolith_siege'],
  ['btn-gamemode-doomsday', 'superweapon_race'],
  ['btn-gamemode-nomadic', 'nomadic_mcv'],
  ['btn-gamemode-gauntlet', 'tactical_gauntlet'],
];

export const MAP_CATEGORY_TABS: ReadonlyArray<readonly [string, string]> = [
  ['tab-map-survival', 'survival'],
  ['tab-map-gauntlet', 'gauntlet'],
  ['tab-map-2p', '2'],
  ['tab-map-3p', '3'],
  ['tab-map-4p', '4'],
  ['tab-map-6p', '6'],
  ['tab-map-procedural', 'procedural'],
];

export function buildModeToggleNav(
  reg: FrontElementRegistrar,
  opts?: { navCls?: string; btnCls?: string; includeAriaSelected?: boolean }
): FrontFakeElement {
  const modeToggle = reg('lobby-gamemode-toggle', 'nav', opts?.navCls ?? 'fs-mtabs', { role: 'tablist' });
  const btnCls = opts?.btnCls ?? 'fs-mtab';
  for (const [id, mode] of FRONT_GAME_MODE_TABS) {
    const attrs: Record<string, string> = { role: 'tab', 'data-game-mode': mode };
    if (opts?.includeAriaSelected) attrs['aria-selected'] = String(mode === 'skirmish');
    modeToggle.appendChild(reg(id, 'button', btnCls, attrs));
  }
  return modeToggle;
}

export function buildMapCategoryTabs(reg: FrontElementRegistrar): FrontFakeElement {
  const mapTabs = reg('lobby-map-tabs', 'div');
  for (const [id, cat] of MAP_CATEGORY_TABS) {
    mapTabs.appendChild(reg(id, 'button', '', { role: 'tab', 'data-category': cat }));
  }
  return mapTabs;
}

/** The landing page and mode browser share a single dialog view and top chrome. */
export function buildFrontMenu(reg: FrontElementRegistrar): FrontFakeElement {
  const menu = reg('front-menu', 'section', 'front-menu', { 'data-front-view': 'menu' });
  const chrome = reg('front-menu-top-chrome', 'div', 'fm-tr front-top-chrome');
  chrome.append(reg('lobby-history-badge'), reg('btn-lobby-settings', 'button'));

  const home = reg('front-home');
  const core = reg('', 'div', 'fm-home-core');
  const resume = reg('btn-resume-autosave', 'button', 'fm-cgo');
  resume.append(
    reg('front-continue-title', 'b'),
    reg('front-continue-sub', 'small'),
    reg('front-continue-time', 'span')
  );
  const saved = reg('front-continue', 'div', 'fm-cont');
  saved.hidden = true;
  saved.append(resume, reg('btn-discard-autosave', 'button', 'fm-cclose'));
  const choices = reg('', 'nav', 'fm-ml');
  for (const id of ['campaign', 'modes', 'multiplayer', 'settings']) {
    const button = reg('btn-front-' + id, 'button', 'fm-home-choice');
    button.append(reg('', 'span', 'fm-home-label'));
    if (id === 'campaign') {
      const badge = reg('', 'span', 'fm-camp-badge');
      badge.hidden = true;
      button.append(badge);
    }
    choices.append(button);
  }
  core.append(saved, choices);
  const footer = reg('', 'div', 'fm-sec');
  footer.append(reg('btn-lobby-saves', 'button'), reg('btn-lobby-help', 'button'));
  home.append(core, footer);

  const modes = reg('front-modes', 'section');
  modes.hidden = true;
  const heading = reg('', 'header', 'fm-modes-heading');
  heading.append(reg('btn-modes-back', 'button', 'front-back-btn'), reg('front-modes-title', 'h2'));
  const rail = reg('', 'div', 'fm-mode-rail');
  const list = reg('front-mode-list', 'nav', 'fm-modes');
  const tutorial = reg('btn-front-tutorial', 'button', 'fm-mr fm-tutorial', { 'data-front-mode': 'guided' });
  tutorial.hidden = true;
  list.append(tutorial);
  for (const [, mode] of FRONT_GAME_MODE_TABS) {
    const row = reg('', 'button', 'fm-mr', { 'data-front-mode': mode });
    row.append(reg('', 'span', 'fm-mn'), reg('', 'span', 'fm-kd'), reg('', 'span', 'fm-pc'));
    list.append(row);
  }
  rail.append(list, reg('btn-front-guided-skirmish', 'button'));
  modes.append(heading, rail, buildFrontBriefSection(reg));
  menu.append(chrome, home, modes);
  return menu;
}

function buildFrontBriefSection(reg: FrontElementRegistrar): FrontFakeElement {
  const brief = reg('front-brief', 'section', 'fm-brief');
  const projection = reg('front-projection', 'figure');
  projection.hidden = true;
  projection.append(reg('front-projection-model', 'img'));
  const picker = reg('front-tutorial-picker', 'div', 'fm-lessons');
  picker.append(
    reg('choices', 'div', 'fm-commanders'),
    reg('faction-name', 'h3', 'fm-faction-name'),
    reg('faction-desc', 'p', 'fm-faction-desc'),
    reg('faction-tip', 'p', 'fm-faction-tip')
  );
  brief.append(
    projection,
    reg('front-brief-kind', 'span'),
    reg('front-brief-name', 'h2'),
    reg('front-brief-tag', 'p'),
    picker,
    reg('front-brief-players', 'span'),
    reg('front-brief-maps', 'span'),
    reg('front-brief-strip'),
    reg('front-brief-win', 'ul'),
    reg('front-brief-lose', 'ul'),
    reg('btn-front-start-tutorial', 'button'),
    reg('btn-front-match-setup', 'button'),
    reg('btn-front-host-online', 'button')
  );
  return brief;
}

export function buildModeRulePanel(
  reg: FrontElementRegistrar,
  panelId: string,
  fields: ReadonlyArray<readonly [string, ReadonlyArray<string>]>
): FrontFakeElement {
  const panel = reg(panelId, 'section', 'lobby-mode-rules');
  panel.hidden = true;
  for (const [field, values] of fields) {
    panel.appendChild(reg(`${field}-label`, 'span'));
    panel.appendChild(reg(`${field}-val`, 'span'));
    const groupId = field === 'gauntlet-players' ? 'gauntlet-coop-group' : `${field}-group`;
    const group = reg(groupId, 'div', 'lobby-seg-group');
    for (const val of values) {
      group.appendChild(reg('', 'button', 'lobby-seg-btn', { [`data-${field}`]: val }));
    }
    panel.appendChild(group);
    panel.appendChild(reg(`${field}-desc`, 'p'));
  }
  return panel;
}

export interface PerfGovernorMockPill {
  hidden: boolean;
  dataset: Record<string, string | undefined>;
  setAttribute(): void;
  removeAttribute(): void;
  replaceChildren(): void;
  append(): void;
  querySelector(sel: string): { className?: string; textContent?: string };
}

export function installPerfGovernorMockEnv(): {
  pill: PerfGovernorMockPill;
  bodyDataset: Record<string, string | undefined>;
  restore(): void;
} {
  const bodyDataset: Record<string, string | undefined> = {};
  const pill: PerfGovernorMockPill = {
    hidden: true,
    dataset: {},
    setAttribute() {},
    removeAttribute() {},
    replaceChildren() {},
    append() {},
    querySelector: (sel: string) => (sel === '.perf-pill-dot' ? { className: '' } : { textContent: '' }),
  };
  const restore = overrideGlobals({
    document: {
      body: { dataset: bodyDataset },
      getElementById: () => null,
      createElement: () => ({ className: '' }),
    },
  });
  return { pill, bodyDataset, restore };
}

export function createMinimalFtueSim(
  faction: string,
  extra: Record<string, unknown> = {}
): {
  localTeam: number;
  teams: Array<{ faction: string }>;
  buildings: Array<{ id: number; team: number; type: string; x: number; z: number; hp: number; yardTier?: number }>;
  units: Array<Record<string, unknown>>;
  salvageNodes: Array<{ id: number; x: number; z: number; owner: number }>;
  map: { coverFields: Array<Record<string, unknown>> };
  [key: string]: unknown;
} {
  return {
    localTeam: 0,
    teams: [{ faction }],
    buildings: [{ id: 1, team: 0, type: 'yard', x: 20, z: 20, hp: 2000, yardTier: 1 }],
    units: [],
    salvageNodes: [{ id: 1, x: 60, z: 20, owner: -1 }],
    map: { coverFields: [] },
    ...extra,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyRecord = Record<string, any>;

export async function invokeWebMcpTool(
  bridge: { invokeTool(name: string, args?: Record<string, unknown>): Promise<unknown> },
  name: string,
  args?: Record<string, unknown>
): Promise<AnyRecord> {
  return (await bridge.invokeTool(name, args)) as AnyRecord;
}
