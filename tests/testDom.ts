// Shared lightweight fake DOM harness for UI, HUD, lobby, and mode-sync tests.

export interface FakeClassList {
  add(...cls: string[]): void;
  remove(...cls: string[]): void;
  toggle(c: string, force?: boolean): boolean;
  contains(c: string): boolean;
  _sync(str: string): void;
  _syncFromString(str: string): void;
}

export interface FakeStyle {
  _props: Map<string, string>;
  width: string;
  display?: string;
  opacity?: string;
  left?: string;
  top?: string;
  color?: string;
  background?: string;
  backgroundColor?: string;
  setProperty(k: string, v: unknown): void;
  getPropertyValue(k: string): string;
  removeProperty(k: string): void;
  [key: string]: unknown;
}

export interface FakeEvent {
  type: string;
  target?: FakeElement | null;
  currentTarget?: FakeElement | null;
  key?: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  _stopped?: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  [key: string]: unknown;
}

export type FakeListener = (evt: FakeEvent) => void;

export interface FakeElement {
  tagName: string;
  nodeName: string;
  id: string;
  hidden: boolean;
  disabled: boolean;
  open: boolean;
  returnValue: string;
  value: string;
  checked: boolean;
  selected: boolean;
  tabIndex: number;
  width: number;
  height: number;
  isConnected: boolean;
  title: string;
  type: string;
  name: string;
  placeholder: string;
  innerHTML: string;
  dataset: Record<string, string | undefined>;
  attributes: Record<string, string>;
  children: FakeElement[];
  parentNode: FakeElement | null;
  parentElement: FakeElement | null;
  style: FakeStyle;
  classList: FakeClassList;
  _className: string;
  _listeners: Map<string, FakeListener[]>;
  _textWrites: number;
  _styleWidthWrites: number;
  _attrWrites: number;
  className: string;
  textContent: string;
  readonly firstElementChild: FakeElement | null;
  readonly lastElementChild: FakeElement | null;
  setAttribute(k: string, v: unknown): void;
  getAttribute(k: string): string | null;
  hasAttribute(k: string): boolean;
  removeAttribute(k: string): void;
  appendChild<T extends FakeElement | null | undefined>(child: T): T;
  append(...nodes: Array<FakeElement | string | null | undefined>): void;
  replaceChildren(...nodes: Array<FakeElement | string | null | undefined>): void;
  remove(): void;
  addEventListener(type: string, fn: FakeListener): void;
  removeEventListener(type: string, fn: FakeListener): void;
  dispatchEvent(evt: Partial<FakeEvent> | string): void;
  click(): void;
  focus(): void;
  blur(): void;
  showModal(): void;
  close(rv?: string): void;
  closest(sel: string): FakeElement | null;
  querySelector(sel: string): FakeElement | null;
  querySelectorAll(sel: string): FakeElement[];
  getContext(kind?: string): FakeCanvasContext | null;
  getBoundingClientRect(): {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  };
  scrollIntoView(): void;
  [key: string]: unknown;
}

export interface FakeCanvasContext {
  fillStyle?: string;
  strokeStyle?: string;
  lineWidth?: number;
  globalAlpha?: number;
  font?: string;
  textAlign?: string;
  textBaseline?: string;
  save(): void;
  restore(): void;
  clearRect(...args: unknown[]): void;
  fillRect(...args: unknown[]): void;
  strokeRect(...args: unknown[]): void;
  beginPath(): void;
  closePath(): void;
  moveTo(...args: unknown[]): void;
  lineTo(...args: unknown[]): void;
  arc(...args: unknown[]): void;
  fill(...args: unknown[]): void;
  stroke(...args: unknown[]): void;
  fillText(...args: unknown[]): void;
  strokeText(...args: unknown[]): void;
  drawImage(...args: unknown[]): void;
  translate(...args: unknown[]): void;
  rotate(...args: unknown[]): void;
  scale(...args: unknown[]): void;
  setLineDash(...args: unknown[]): void;
  setTransform(...args: unknown[]): void;
  createImageData(w: number, h: number): { width: number; height: number; data: Uint8ClampedArray };
  putImageData(...args: unknown[]): void;
}

export interface MockStorage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
  clear(): void;
  readonly length: number;
  key(index: number): string | null;
  _store: Map<string, string>;
}

export function createMockStorage(): MockStorage {
  const store = new Map<string, string>();
  return {
    _store: store,
    getItem: (k: string) => (store.has(k) ? (store.get(k) ?? null) : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    get length() {
      return store.size;
    },
    key: (index: number) => [...store.keys()][index] ?? null,
  };
}

export function createFakeClassList(el: { _className: string }): FakeClassList {
  const set = new Set<string>();
  const sync = (str: string): void => {
    set.clear();
    for (const c of String(str || '').split(/\s+/)) {
      if (c) set.add(c);
    }
  };
  return {
    add(...cls: string[]) {
      for (const c of cls) if (c) set.add(c);
      el._className = [...set].join(' ');
    },
    remove(...cls: string[]) {
      for (const c of cls) set.delete(c);
      el._className = [...set].join(' ');
    },
    toggle(c: string, force?: boolean): boolean {
      const next = force === undefined ? !set.has(c) : Boolean(force);
      if (next) set.add(c);
      else set.delete(c);
      el._className = [...set].join(' ');
      return next;
    },
    contains(c: string): boolean {
      return set.has(c);
    },
    _sync: sync,
    _syncFromString: sync,
  };
}

function dataAttrToCamel(attr: string): string {
  return attr.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

function matchesAttrExpr(el: FakeElement, attr: string, val: string | undefined): boolean {
  if (attr.startsWith('data-')) {
    const camel = dataAttrToCamel(attr.slice(5));
    return val === undefined ? el.dataset?.[camel] !== undefined : el.dataset?.[camel] === val;
  }
  return val === undefined ? el.attributes?.[attr] !== undefined : el.attributes?.[attr] === val;
}

export function addMapListener(map: Map<string, FakeListener[]>, type: string, fn: FakeListener): void {
  let arr = map.get(type);
  if (!arr) {
    arr = [];
    map.set(type, arr);
  }
  arr.push(fn);
}

export function removeMapListener(map: Map<string, FakeListener[]>, type: string, fn: FakeListener): void {
  const arr = map.get(type);
  if (!arr) return;
  const idx = arr.indexOf(fn);
  if (idx >= 0) arr.splice(idx, 1);
}

export function createElementRegistrar<T extends FakeElement>(
  byId: Map<string, T>,
  makeEl: (tag: string, id: string) => T
): (id: string, tag?: string, cls?: string, attrs?: Record<string, string | number | boolean>) => T {
  return (id: string, tag = 'div', cls = '', attrs: Record<string, string | number | boolean> = {}): T => {
    const el = makeEl(tag, id);
    if (cls) el.className = cls;
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    if (id) byId.set(id, el);
    return el;
  };
}

export function createDefaultFakeWindow(
  storage: MockStorage,
  docObj: Record<string, unknown>,
  extraWindow?: Record<string, unknown>
): Record<string, unknown> {
  return {
    localStorage: storage,
    document: docObj,
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    ...(extraWindow || {}),
  };
}

export function matchesSimpleSelector(el: FakeElement | null | undefined, sel: string): boolean {
  if (!el || !sel) return false;
  const parts = String(sel)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.some((p) => {
    if (p.startsWith('#')) return el.id === p.slice(1);
    if (p.startsWith('.')) return el.classList?.contains?.(p.slice(1)) ?? false;
    if (/^[a-z0-9-]+$/i.test(p)) return el.tagName === p.toUpperCase();
    const tagClsMatch = /^([a-z0-9-]+)\.([a-zA-Z0-9_-]+)$/i.exec(p);
    if (tagClsMatch) {
      return el.tagName === tagClsMatch[1].toUpperCase() && (el.classList?.contains?.(tagClsMatch[2]) ?? false);
    }
    const attrMatch = /^\[([a-zA-Z0-9_-]+)(?:=["']?([^"'\]]+)["']?)?\]$/.exec(p);
    if (attrMatch) return matchesAttrExpr(el, attrMatch[1], attrMatch[2]);
    const tagAttrMatch = /^([a-z0-9-]+)\[([a-zA-Z0-9_-]+)(?:=["']?([^"'\]]+)["']?)?\]$/i.exec(p);
    if (tagAttrMatch) {
      return el.tagName === tagAttrMatch[1].toUpperCase() && matchesAttrExpr(el, tagAttrMatch[2], tagAttrMatch[3]);
    }
    return false;
  });
}

export function createFakeCanvasCtx(): FakeCanvasContext {
  return {
    save() {},
    restore() {},
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    fill() {},
    stroke() {},
    fillText() {},
    strokeText() {},
    drawImage() {},
    translate() {},
    rotate() {},
    scale() {},
    setLineDash() {},
    setTransform() {},
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {},
  };
}

export function createFakeElement(tagName = 'div', id = ''): FakeElement {
  const listeners = new Map<string, FakeListener[]>();
  const children: FakeElement[] = [];
  let textVal = '';
  let widthVal = '';
  let styleWidthWrites = 0;
  const style: FakeStyle = {
    _props: new Map<string, string>(),
    get width(): string {
      return widthVal;
    },
    set width(v: string) {
      styleWidthWrites++;
      widthVal = String(v);
    },
    setProperty(k: string, v: unknown) {
      this._props.set(k, String(v));
    },
    getPropertyValue(k: string) {
      return this._props.get(k) || '';
    },
    removeProperty(k: string) {
      this._props.delete(k);
    },
  };

  const upper = tagName.toUpperCase();
  const el: FakeElement = {
    tagName: upper,
    nodeName: upper,
    id,
    hidden: false,
    disabled: false,
    open: false,
    returnValue: '',
    value: '',
    checked: false,
    selected: false,
    tabIndex: 0,
    width: 240,
    height: 240,
    isConnected: true,
    title: '',
    type: '',
    name: '',
    placeholder: '',
    innerHTML: '',
    dataset: {},
    attributes: {},
    children,
    parentNode: null,
    parentElement: null,
    style,
    classList: null as unknown as FakeClassList,
    _className: '',
    _listeners: listeners,
    _textWrites: 0,
    get _styleWidthWrites(): number {
      return styleWidthWrites;
    },
    set _styleWidthWrites(v: number) {
      styleWidthWrites = v;
    },
    _attrWrites: 0,
    get className(): string {
      return this._className;
    },
    set className(v: string) {
      this._className = String(v || '');
      this.classList._sync(this._className);
    },
    get textContent(): string {
      return textVal;
    },
    set textContent(v: string) {
      this._textWrites++;
      textVal = String(v ?? '');
    },
    get firstElementChild(): FakeElement | null {
      return children[0] ?? null;
    },
    get lastElementChild(): FakeElement | null {
      return children[children.length - 1] ?? null;
    },
    setAttribute(k: string, v: unknown) {
      this._attrWrites++;
      const str = String(v);
      this.attributes[k] = str;
      if (k === 'hidden') this.hidden = true;
      if (k.startsWith('data-')) {
        this.dataset[dataAttrToCamel(k.slice(5))] = str;
      }
    },
    getAttribute(k: string): string | null {
      if (k.startsWith('data-')) {
        const camel = dataAttrToCamel(k.slice(5));
        if (this.dataset[camel] !== undefined) return this.dataset[camel] ?? null;
      }
      return this.attributes[k] ?? null;
    },
    hasAttribute(k: string): boolean {
      return this.getAttribute(k) !== null;
    },
    removeAttribute(k: string) {
      delete this.attributes[k];
      if (k === 'hidden') this.hidden = false;
      if (k.startsWith('data-')) {
        delete this.dataset[dataAttrToCamel(k.slice(5))];
      }
    },
    appendChild<T extends FakeElement | null | undefined>(child: T): T {
      if (child && typeof child === 'object') {
        child.parentNode = el;
        child.parentElement = el;
        children.push(child);
      }
      return child;
    },
    append(...nodes: Array<FakeElement | string | null | undefined>) {
      for (const n of nodes) {
        if (!n) continue;
        if (typeof n === 'string') {
          textVal += n;
          continue;
        }
        this.appendChild(n);
      }
    },
    replaceChildren(...nodes: Array<FakeElement | string | null | undefined>) {
      children.length = 0;
      this.append(...nodes);
    },
    remove() {
      const parent = this.parentElement || this.parentNode;
      if (!parent) return;
      const idx = parent.children.indexOf(this);
      if (idx >= 0) parent.children.splice(idx, 1);
      this.parentElement = null;
      this.parentNode = null;
    },
    addEventListener(type: string, fn: FakeListener) {
      addMapListener(listeners, type, fn);
    },
    removeEventListener(type: string, fn: FakeListener) {
      removeMapListener(listeners, type, fn);
    },
    dispatchEvent(evt: Partial<FakeEvent> | string) {
      const ev: FakeEvent =
        evt && typeof evt === 'object'
          ? {
              type: evt.type || '',
              preventDefault: evt.preventDefault || (() => {}),
              stopPropagation:
                evt.stopPropagation ||
                (() => {
                  ev._stopped = true;
                }),
              ...evt,
            }
          : {
              type: String(evt),
              preventDefault: () => {},
              stopPropagation: () => {
                ev._stopped = true;
              },
            };
      if (!ev.target) ev.target = el;
      let cur: FakeElement | null = el;
      while (cur) {
        ev.currentTarget = cur;
        for (const fn of cur._listeners.get(ev.type) || []) {
          fn(ev);
        }
        if (ev._stopped) break;
        cur = cur.parentElement || cur.parentNode;
      }
    },
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: el });
    },
    focus() {},
    blur() {},
    showModal() {
      this.open = true;
    },
    close(rv = '') {
      this.returnValue = rv;
      this.open = false;
      this.dispatchEvent({ type: 'close', target: el });
    },
    closest(sel: string): FakeElement | null {
      let cur: FakeElement | null = el;
      while (cur) {
        if (matchesSimpleSelector(cur, sel)) return cur;
        cur = cur.parentElement || cur.parentNode;
      }
      return null;
    },
    querySelector(sel: string): FakeElement | null {
      return this.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel: string): FakeElement[] {
      const out: FakeElement[] = [];
      const visit = (node: FakeElement) => {
        for (const ch of node.children || []) {
          if (matchesSimpleSelector(ch, sel)) out.push(ch);
          visit(ch);
        }
      };
      visit(el);
      return out;
    },
    getContext() {
      return createFakeCanvasCtx();
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 240, bottom: 240, width: 240, height: 240 };
    },
    scrollIntoView() {},
  };
  el.classList = createFakeClassList(el);
  return el;
}

export interface GlobalDomHarness {
  byId: Map<string, FakeElement>;
  body: FakeElement;
  storage: MockStorage;
  reg(id: string, tag?: string, cls?: string, attrs?: Record<string, string>): FakeElement;
  restore(): void;
}

export function installGlobalFakeDom(opts?: {
  rootEl?: FakeElement;
  extraWindow?: Record<string, unknown>;
  extraDocument?: Record<string, unknown>;
}): GlobalDomHarness {
  const byId = new Map<string, FakeElement>();
  const body = createFakeElement('body');
  const storage = createMockStorage();

  const reg = createElementRegistrar(byId, (tag, id) => createFakeElement(tag, id));

  const g = globalThis as Record<string, unknown>;
  const prevDoc = g.document;
  const prevWin = g.window;
  const prevLs = g.localStorage;
  const prevIn = g.HTMLInputElement;
  const prevDlg = g.HTMLDialogElement;
  const prevBtn = g.HTMLButtonElement;
  const prevCanvas = g.HTMLCanvasElement;
  const prevEl = g.HTMLElement;

  const queryRoot = () => opts?.rootEl || body;
  const docObj = {
    body,
    documentElement: createFakeElement('html'),
    activeElement: null as FakeElement | null,
    hidden: false,
    visibilityState: 'visible',
    getElementById: (id: string) => byId.get(id) || null,
    querySelector: (sel: string) => {
      if (sel.startsWith('#')) return byId.get(sel.slice(1)) || null;
      const fromRoot = queryRoot().querySelector(sel);
      if (fromRoot) return fromRoot;
      for (const el of byId.values()) {
        if (matchesSimpleSelector(el, sel)) return el;
        const found = el.querySelector(sel);
        if (found) return found;
      }
      return null;
    },
    querySelectorAll: (sel: string) => {
      const seen = new Set<FakeElement>();
      const out: FakeElement[] = [];
      const add = (el: FakeElement) => {
        if (!seen.has(el)) {
          seen.add(el);
          out.push(el);
        }
      };
      for (const el of queryRoot().querySelectorAll(sel)) add(el);
      for (const el of byId.values()) {
        if (matchesSimpleSelector(el, sel)) add(el);
        for (const ch of el.querySelectorAll(sel)) add(ch);
      }
      return out;
    },
    createElement: (tag: string) => createFakeElement(tag),
    createTextNode: (text: string) => {
      const el = createFakeElement('#text');
      el.textContent = text;
      return el;
    },
    addEventListener() {},
    removeEventListener() {},
    ...(opts?.extraDocument || {}),
  };

  const winObj = createDefaultFakeWindow(storage, docObj, opts?.extraWindow);

  g.document = docObj;
  g.window = winObj;
  g.localStorage = storage;
  g.HTMLInputElement = function HTMLInputElement() {};
  g.HTMLDialogElement = function HTMLDialogElement() {};
  g.HTMLButtonElement = function HTMLButtonElement() {};
  g.HTMLCanvasElement = function HTMLCanvasElement() {};
  g.HTMLElement = function HTMLElement() {};

  return {
    byId,
    body,
    storage,
    reg,
    restore() {
      g.document = prevDoc;
      g.window = prevWin;
      g.localStorage = prevLs;
      g.HTMLInputElement = prevIn;
      g.HTMLDialogElement = prevDlg;
      g.HTMLButtonElement = prevBtn;
      g.HTMLCanvasElement = prevCanvas;
      g.HTMLElement = prevEl;
    },
  };
}
