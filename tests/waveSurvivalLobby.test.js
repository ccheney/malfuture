import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DialogsController,
  clearSiegeBestMemoryFallback,
  loadSiegePersonalBests,
  recordSiegePersonalBest,
} from '../src/ui/dialogs.ts';
import { getSiegePersonalBest, formatSiegeBestBadge, makeSiegeBestKey } from '../src/ui/matchHistory.ts';
import { extractWorldGraphDiagramData, drawWorldGraphDiagram } from '../src/ui/worldGraphDiagram.ts';
import { BootSplashController } from '../src/ui/bootSplash.ts';
import { normalizeSkirmishSetup, captureSkirmishSetup, skirmishSetupToOptions } from '../src/ui/skirmishSetupStore.ts';
import { getMapsForMode, SIEGE_PROTOCOL_CONFIG, SURVIVAL_MAPS } from '../src/game/config.ts';
import { generateMap } from '../src/game/mapGen.ts';
import { Simulation } from '../src/game/simulation.ts';

function createClassList(el) {
  const set = new Set();
  return {
    add(...cls) {
      for (const c of cls) if (c) set.add(c);
      el._className = [...set].join(' ');
    },
    remove(...cls) {
      for (const c of cls) set.delete(c);
      el._className = [...set].join(' ');
    },
    toggle(c, force) {
      const has = set.has(c);
      const next = force !== undefined ? Boolean(force) : !has;
      if (next) set.add(c);
      else set.delete(c);
      el._className = [...set].join(' ');
      return next;
    },
    contains(c) {
      return set.has(c);
    },
    _sync(str) {
      set.clear();
      for (const c of String(str || '').split(/\s+/)) {
        if (c) set.add(c);
      }
    },
  };
}

function matchesSimpleSelector(node, sel) {
  const s = sel.trim();
  if (!s) return false;
  if (s.startsWith('#')) return node.id === s.slice(1);
  if (s.startsWith('.')) {
    const classes = s.slice(1).split('.');
    return classes.every((c) => node.classList.contains(c));
  }
  const mAttr = s.match(/^([a-z0-9_-]*)\[([^=\]]+)(?:="([^"]*)")?\]$/i);
  if (mAttr) {
    if (mAttr[1] && node.tagName.toLowerCase() !== mAttr[1].toLowerCase()) {
      return false;
    }
    const val = node.getAttribute(mAttr[2]);
    return mAttr[3] !== undefined ? val === mAttr[3] : val !== null;
  }
  return node.tagName.toLowerCase() === s.toLowerCase();
}

function createTrackingCanvasCtx() {
  const ops = [];
  return {
    ops,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    shadowColor: '',
    shadowBlur: 0,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() {},
    restore() {},
    translate() {},
    scale() {},
    rotate() {},
    setTransform() {},
    beginPath() {
      ops.push(['beginPath']);
    },
    closePath() {
      ops.push(['closePath']);
    },
    moveTo(x, y) {
      ops.push(['moveTo', x, y]);
    },
    lineTo(x, y) {
      ops.push(['lineTo', x, y]);
    },
    arc(x, y, r) {
      ops.push(['arc', x, y, r]);
    },
    rect(x, y, w, h) {
      ops.push(['rect', x, y, w, h]);
    },
    fillRect(x, y, w, h) {
      ops.push(['fillRect', x, y, w, h]);
    },
    strokeRect(x, y, w, h) {
      ops.push(['strokeRect', x, y, w, h]);
    },
    clearRect(x, y, w, h) {
      ops.push(['clearRect', x, y, w, h]);
    },
    fill() {
      ops.push(['fill', this.fillStyle]);
    },
    stroke() {
      ops.push(['stroke', this.strokeStyle]);
    },
    fillText(txt, x, y) {
      ops.push(['fillText', txt, x, y]);
    },
    measureText(txt) {
      return { width: String(txt || '').length * 7 };
    },
    setLineDash() {},
    drawImage() {},
    createImageData(w, h) {
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    },
    putImageData() {},
    createLinearGradient() {
      return { addColorStop() {} };
    },
    createRadialGradient() {
      return { addColorStop() {} };
    },
  };
}

function createMockElement(tag = 'div', id = '') {
  const listeners = new Map();
  const children = [];
  const dataset = {};
  const style = {
    setProperty() {},
  };
  const attrs = new Map();
  let _innerHTML = '';
  let _textContent = '';

  const el = {
    tagName: tag.toUpperCase(),
    id,
    _className: '',
    get className() {
      return this._className;
    },
    set className(val) {
      this._className = String(val || '');
      this.classList._sync(this._className);
    },
    classList: null,
    style,
    dataset,
    children,
    parentElement: null,
    hidden: false,
    disabled: false,
    checked: false,
    type: '',
    value: '',
    title: '',
    width: 240,
    height: 160,
    tabIndex: 0,
    open: false,
    get textContent() {
      if (_textContent) return _textContent;
      return children.map((c) => c.textContent || '').join('');
    },
    set textContent(v) {
      _textContent = String(v ?? '');
    },
    get innerHTML() {
      return _innerHTML;
    },
    set innerHTML(v) {
      _innerHTML = String(v ?? '');
      children.length = 0;
      _textContent = '';
      if (!_innerHTML.trim()) return;
      const voidTags = new Set(['input', 'br', 'hr', 'img', 'meta', 'link']);
      const stack = [this];
      const tagRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>/g;
      let match;
      while ((match = tagRe.exec(_innerHTML))) {
        const isClose = match[1] === '/';
        const tagName = match[2].toLowerCase();
        const attrStr = match[3] || '';
        if (isClose) {
          for (let i = stack.length - 1; i >= 1; i--) {
            if (stack[i].tagName.toLowerCase() === tagName) {
              stack.length = i;
              break;
            }
          }
          continue;
        }
        const node = createMockElement(tagName);
        const attrRe = /([a-zA-Z0-9:-]+)(?:="([^"]*)")?/g;
        let am;
        while ((am = attrRe.exec(attrStr))) {
          const k = am[1];
          const val = am[2] ?? '';
          if (k === 'class') node.className = val;
          else if (k === 'id') node.id = val;
          else if (k === 'checked') node.checked = true;
          else if (k === 'hidden') node.hidden = true;
          else if (k !== '/') node.setAttribute(k, val);
        }
        stack[stack.length - 1].appendChild(node);
        if (!voidTags.has(tagName) && !attrStr.trim().endsWith('/')) {
          stack.push(node);
        }
      }
    },
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') _textContent += n;
        else if (n) this.appendChild(n);
      }
    },
    appendChild(child) {
      child.parentElement = this;
      children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx >= 0) children.splice(idx, 1);
      return child;
    },
    insertBefore(child, ref) {
      const idx = children.indexOf(ref);
      child.parentElement = this;
      if (idx >= 0) children.splice(idx, 0, child);
      else children.push(child);
      return child;
    },
    replaceChildren(...nodes) {
      children.length = 0;
      _textContent = '';
      this.append(...nodes);
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === 'id') this.id = String(v);
      if (k === 'class') this.className = String(v);
      if (k.startsWith('data-')) {
        const key = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        dataset[key] = String(v);
      }
    },
    getAttribute(k) {
      if (k === 'id') return this.id || null;
      if (attrs.has(k)) return attrs.get(k);
      if (k.startsWith('data-')) {
        const key = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        return dataset[key] ?? null;
      }
      return null;
    },
    removeAttribute(k) {
      attrs.delete(k);
      if (k.startsWith('data-')) {
        const key = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete dataset[key];
      }
    },
    hasAttribute(k) {
      return attrs.has(k) || this.getAttribute(k) !== null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(evt) {
      const event = {
        type: evt?.type || 'click',
        target: evt?.target || this,
        currentTarget: this,
        preventDefault() {},
        stopPropagation() {},
        ...evt,
      };
      let cur = this;
      while (cur) {
        event.currentTarget = cur;
        const arr = cur._listeners?.get(event.type) || [];
        for (const fn of [...arr]) fn(event);
        cur = cur.parentElement;
      }
      return true;
    },
    _listeners: listeners,
    click() {
      if (this.tagName === 'INPUT') {
        this.checked = !this.checked;
        this.dispatchEvent({ type: 'change', target: this });
      }
      this.dispatchEvent({ type: 'click', target: this });
    },
    focus() {},
    blur() {},
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const selectors = sel.split(',').map((s) => s.trim());
      const walk = (node) => {
        for (const child of node.children) {
          if (selectors.some((s) => matchesSimpleSelector(child, s))) {
            out.push(child);
          }
          walk(child);
        }
      };
      walk(this);
      return out;
    },
    closest(sel) {
      const selectors = sel.split(',').map((s) => s.trim());
      let cur = this;
      while (cur) {
        if (selectors.some((s) => matchesSimpleSelector(cur, s))) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    getContext() {
      return createTrackingCanvasCtx();
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 240, height: 160 };
    },
  };
  el.classList = createClassList(el);
  return el;
}

function createLobbyDomHarness() {
  const byId = new Map();
  const root = createMockElement('div', 'root');

  const reg = (id, tag = 'div', cls = '') => {
    const el = createMockElement(tag, id);
    if (cls) el.className = cls;
    byId.set(id, el);
    return el;
  };

  const skirmishDialog = reg('skirmish-dialog', 'dialog');
  root.appendChild(skirmishDialog);

  const toggleGroup = reg('lobby-gamemode-toggle');
  const btnSkirmishMode = reg('btn-gamemode-skirmish', 'button', 'lobby-mode-btn');
  btnSkirmishMode.setAttribute('role', 'tab');
  btnSkirmishMode.dataset.gameMode = 'skirmish';
  const btnSiegeMode = reg('btn-gamemode-siege', 'button', 'lobby-mode-btn');
  btnSiegeMode.setAttribute('role', 'tab');
  btnSiegeMode.dataset.gameMode = 'siege_protocol';
  toggleGroup.appendChild(btnSkirmishMode);
  toggleGroup.appendChild(btnSiegeMode);
  skirmishDialog.appendChild(toggleGroup);

  skirmishDialog.appendChild(reg('lobby-subtitle', 'p'));
  skirmishDialog.appendChild(reg('lobby-history-badge'));
  skirmishDialog.appendChild(reg('btn-front-multiplayer', 'button'));
  skirmishDialog.appendChild(reg('btn-front-host-online', 'button'));
  skirmishDialog.appendChild(reg('lobby-summary-pill'));

  const theaterPanel = createMockElement('div');
  theaterPanel.className = 'lobby-theater-panel';
  skirmishDialog.appendChild(theaterPanel);
  const optionsPanel = createMockElement('div');
  optionsPanel.className = 'lobby-options-panel';
  skirmishDialog.appendChild(optionsPanel);

  skirmishDialog.appendChild(reg('mp-bar'));
  skirmishDialog.appendChild(reg('mp-offline-card'));
  skirmishDialog.appendChild(reg('mp-live-bar'));
  skirmishDialog.appendChild(reg('mp-roster-section'));
  skirmishDialog.appendChild(reg('mp-roster-list'));
  skirmishDialog.appendChild(reg('mp-room-code-badge'));
  skirmishDialog.appendChild(reg('mp-status-pill'));
  skirmishDialog.appendChild(reg('mp-offline-hint'));
  skirmishDialog.appendChild(reg('mp-guest-wait-label'));
  skirmishDialog.appendChild(reg('btn-mp-ready', 'button'));
  skirmishDialog.appendChild(reg('btn-mp-launch', 'button'));

  const siegePanel = reg('lobby-siege-panel');
  siegePanel.hidden = true;
  const variantGroup = reg('siege-variant-group');
  for (const v of ['endless', 'holdout_15', 'holdout_20']) {
    const b = createMockElement('button');
    b.className = 'lobby-seg-btn';
    b.dataset.siegeVariant = v;
    variantGroup.appendChild(b);
  }
  const diffGroup = reg('siege-difficulty-group');
  for (const d of ['standard', 'hard', 'brutal', 'nightmare']) {
    const b = createMockElement('button');
    b.className = 'lobby-seg-btn';
    b.dataset.siegeDifficulty = d;
    diffGroup.appendChild(b);
  }
  const defeatGroup = reg('siege-defeat-group');
  for (const dr of ['essential', 'all_buildings']) {
    const b = createMockElement('button');
    b.className = 'lobby-seg-btn';
    b.dataset.siegeDefeat = dr;
    defeatGroup.appendChild(b);
  }
  siegePanel.appendChild(variantGroup);
  siegePanel.appendChild(diffGroup);
  siegePanel.appendChild(defeatGroup);
  siegePanel.appendChild(reg('lobby-siege-hint'));
  skirmishDialog.appendChild(siegePanel);

  const includeWrap = reg('lobby-siege-include-wrap', 'label');
  includeWrap.hidden = true;
  const includeCb = reg('lobby-siege-include-skirmish', 'input');
  includeCb.type = 'checkbox';
  includeWrap.appendChild(includeCb);
  skirmishDialog.appendChild(includeWrap);

  const mapTabs = reg('lobby-map-tabs');
  for (const [id, cat] of [
    ['tab-map-survival', 'survival'],
    ['tab-map-2p', '2'],
    ['tab-map-3p', '3'],
    ['tab-map-4p', '4'],
    ['tab-map-6p', '6'],
    ['tab-map-procedural', 'procedural'],
  ]) {
    const b = reg(id, 'button', 'lobby-tab');
    b.setAttribute('role', 'tab');
    b.dataset.category = cat;
    mapTabs.appendChild(b);
  }
  skirmishDialog.appendChild(mapTabs);
  skirmishDialog.appendChild(reg('lobby-prebuilt-panel'));
  skirmishDialog.appendChild(reg('lobby-map-cards'));
  const procPanel = reg('lobby-procedural-panel');
  procPanel.hidden = true;
  skirmishDialog.appendChild(procPanel);
  skirmishDialog.appendChild(reg('proc-seed', 'input'));
  skirmishDialog.appendChild(reg('proc-players-group'));
  skirmishDialog.appendChild(reg('proc-theme', 'select'));
  skirmishDialog.appendChild(reg('proc-resources', 'select'));
  skirmishDialog.appendChild(reg('proc-urban', 'select'));
  skirmishDialog.appendChild(reg('proc-water', 'select'));
  skirmishDialog.appendChild(reg('lobby-map-preview', 'canvas'));
  skirmishDialog.appendChild(reg('lobby-preview-badge'));
  skirmishDialog.appendChild(reg('lobby-preview-name'));
  skirmishDialog.appendChild(reg('lobby-preview-tag'));
  skirmishDialog.appendChild(reg('lobby-preview-desc'));
  skirmishDialog.appendChild(reg('lobby-preview-specs'));
  skirmishDialog.appendChild(reg('lobby-spawn-legend'));
  skirmishDialog.appendChild(reg('lobby-roster-count'));
  skirmishDialog.appendChild(reg('lobby-team-presets'));
  skirmishDialog.appendChild(reg('lobby-roster-list'));
  skirmishDialog.appendChild(reg('lobby-faction-brief'));
  skirmishDialog.appendChild(reg('lobby-credits-group'));
  skirmishDialog.appendChild(reg('lobby-mutators-host'));
  skirmishDialog.appendChild(reg('btn-deploy-skirmish', 'button'));
  skirmishDialog.appendChild(reg('btn-guided-skirmish', 'button'));

  const doc = {
    body: createMockElement('body'),
    activeElement: null,
    getElementById(id) {
      return byId.get(id) || null;
    },
    querySelector(sel) {
      if (sel.startsWith('#')) return byId.get(sel.slice(1)) || null;
      return root.querySelector(sel);
    },
    querySelectorAll(sel) {
      return root.querySelectorAll(sel);
    },
    createElement(tag) {
      return createMockElement(tag);
    },
    addEventListener() {},
  };

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevLocalStorage = globalThis.localStorage;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  const prevHtmlInput = globalThis.HTMLInputElement;
  const prevHtmlDialog = globalThis.HTMLDialogElement;

  const store = new Map();
  const mockLocalStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      store.set(k, String(v));
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };

  globalThis.document = doc;
  globalThis.window = {
    localStorage: mockLocalStorage,
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.localStorage = mockLocalStorage;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.HTMLInputElement = function HTMLInputElement() {};
  globalThis.HTMLDialogElement = function HTMLDialogElement() {};

  const restore = () => {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.localStorage = prevLocalStorage;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
    globalThis.HTMLInputElement = prevHtmlInput;
    globalThis.HTMLDialogElement = prevHtmlDialog;
  };

  return { doc, byId, mockLocalStorage, restore };
}

describe('Issue #186: Siege Protocol lobby, co-op roster & survival map cards', () => {
  beforeEach(() => {
    clearSiegeBestMemoryFallback();
  });

  it('toggles between Skirmish (default uncluttered) and Siege Protocol with isolated settings & mutators', () => {
    const { byId, restore } = createLobbyDomHarness();
    try {
      const ctrl = new DialogsController();
      const mutHost = byId.get('lobby-mutators-host');
      const mutItem = (name) => mutHost.querySelector(`[data-mutator="${name}"]`)?.closest('.mutator-item');

      // Default is Skirmish: Siege panel & survival map tab remain hidden, all mutators visible
      expect(ctrl.lobbyState.gameMode).toBe('skirmish');
      expect(byId.get('lobby-siege-panel').hidden).toBe(true);
      expect(byId.get('lobby-siege-include-wrap').hidden).toBe(true);
      expect(byId.get('tab-map-survival').hidden).toBe(true);
      expect(mutItem('diplomacy')?.hidden).toBe(false);
      expect(mutItem('sacredVictory')?.hidden).toBe(false);
      expect(mutItem('relicVictory')?.hidden).toBe(false);

      // Switch to Siege Protocol: defaults to 3 signature maps, hides Skirmish-only rules
      byId.get('btn-gamemode-siege').click();
      expect(ctrl.lobbyState.gameMode).toBe('siege_protocol');
      expect(byId.get('lobby-siege-panel').hidden).toBe(false);
      expect(byId.get('lobby-siege-include-wrap').hidden).toBe(false);
      expect(byId.get('tab-map-survival').hidden).toBe(false);
      expect(ctrl.lobbyState.category).toBe('survival');
      expect(ctrl.lobbyState.mapId).toBe(SURVIVAL_MAPS[0].id);

      expect(mutItem('diplomacy')?.hidden).toBe(true);
      expect(mutItem('sacredVictory')?.hidden).toBe(true);
      expect(mutItem('relicVictory')?.hidden).toBe(true);
      expect(mutItem('disasters')?.hidden).toBe(false);
      expect(mutItem('caches')?.hidden).toBe(false);
      expect(mutItem('relics')?.hidden).toBe(false);
      expect(mutItem('bridges')?.hidden).toBe(false);
      expect(mutItem('sceneRules')?.hidden).toBe(false);

      const optsEndless = ctrl.getSkirmishOptions();
      expect(optsEndless.mutators.diplomacy).toBe(false);
      expect(optsEndless.mutators.sacredVictory).toBe(false);
      expect(optsEndless.mutators.relicVictory).toBe(false);

      // Variant Holdout 15 shows Relic Ascendance Win while keeping Endless hidden
      byId.get('siege-variant-group').querySelector('[data-siege-variant="holdout_15"]').click();
      expect(ctrl.lobbyState.siegeConfig.variant).toBe('holdout_15');
      expect(mutItem('relicVictory')?.hidden).toBe(false);
      expect(ctrl.getSkirmishOptions().mutators.relicVictory).toBe(true);

      // Difficulty + Defeat Rule toggles update siegeConfig
      byId.get('siege-difficulty-group').querySelector('[data-siege-difficulty="nightmare"]').click();
      byId.get('siege-defeat-group').querySelector('[data-siege-defeat="all_buildings"]').click();
      expect(ctrl.lobbyState.siegeConfig).toEqual({
        variant: 'holdout_15',
        difficulty: 'nightmare',
        defeatRule: 'all_buildings',
      });

      // Returning to Skirmish cleanly restores Skirmish-only rules & map tab
      byId.get('btn-gamemode-skirmish').click();
      expect(ctrl.lobbyState.gameMode).toBe('skirmish');
      expect(byId.get('lobby-siege-panel').hidden).toBe(true);
      expect(byId.get('tab-map-survival').hidden).toBe(true);
      expect(mutItem('diplomacy')?.hidden).toBe(false);
      expect(mutItem('sacredVictory')?.hidden).toBe(false);
      expect(mutItem('relicVictory')?.hidden).toBe(false);
      expect(ctrl.getSkirmishOptions().mutators.diplomacy).toBe(true);
    } finally {
      restore();
    }
  });

  it('shows only the 3 signature survival maps by default and reveals Skirmish tabs on Include Skirmish Maps', () => {
    const { byId, restore } = createLobbyDomHarness();
    try {
      const ctrl = new DialogsController();
      ctrl._selectGameMode('siege_protocol');

      const sigIds = getMapsForMode('siege_protocol').map((m) => m.id);
      expect(sigIds).toEqual(['bastion_caldera', 'spire_causeway', 'deadlock_precinct']);

      const renderedIds = byId.get('lobby-map-cards').children.map((c) => c.dataset.mapId);
      expect(renderedIds).toEqual(sigIds);
      expect(byId.get('tab-map-2p').hidden).toBe(true);
      expect(byId.get('tab-map-3p').hidden).toBe(true);
      expect(byId.get('tab-map-4p').hidden).toBe(true);
      expect(byId.get('tab-map-6p').hidden).toBe(true);
      expect(byId.get('tab-map-procedural').hidden).toBe(true);

      // Toggle Include Skirmish Maps on: 2P/3P/4P/proc appear, 6P stays hidden (Siege 1-4P cap)
      ctrl._setIncludeSkirmishMaps(true);
      expect(byId.get('tab-map-2p').hidden).toBe(false);
      expect(byId.get('tab-map-3p').hidden).toBe(false);
      expect(byId.get('tab-map-4p').hidden).toBe(false);
      expect(byId.get('tab-map-6p').hidden).toBe(true);
      expect(byId.get('tab-map-procedural').hidden).toBe(false);

      // Check _buildCardGraph uses graphOnly caching without populating _previewMapCache (#227)
      ctrl._previewMapCache.clear();
      const graph = ctrl._buildCardGraph('bastion_caldera', 'volcanic');
      expect(graph).toBeTruthy();
      expect(graph.data.breachPortals?.length).toBeGreaterThanOrEqual(3);
      expect(ctrl._previewMapCache.size).toBe(0);

      // Unchecking Include Skirmish Maps returns to Survival tab cleanly
      ctrl._selectMapCategory('2');
      ctrl._setIncludeSkirmishMaps(false);
      expect(ctrl.lobbyState.category).toBe('survival');
      expect(sigIds).toContain(ctrl.lobbyState.mapId);
    } finally {
      restore();
    }
  });

  it('renders Breach Portal markers on worldGraphDiagram and BootSplashController loading screen', () => {
    const survivalMap = generateMap('bastion_caldera', 4242, {
      players: 2,
      graphOnly: true,
    });
    const skirmishMap = generateMap('rustbasin', 4242, {
      players: 2,
      graphOnly: true,
    });

    const diagSurvival = extractWorldGraphDiagramData(survivalMap);
    expect(diagSurvival.breachPortals?.length).toBeGreaterThanOrEqual(3);

    const ctxSurvival = createTrackingCanvasCtx();
    const statsSurvival = drawWorldGraphDiagram(ctxSurvival, diagSurvival, {
      width: 240,
      height: 160,
      showPortals: true,
    });
    expect(statsSurvival.portalsDrawn).toBeGreaterThanOrEqual(3);

    const ctxSkirmish = createTrackingCanvasCtx();
    const statsSkirmish = drawWorldGraphDiagram(ctxSkirmish, skirmishMap, {
      width: 240,
      height: 160,
      showPortals: true,
    });
    expect(statsSkirmish.portalsDrawn).toBe(0);

    // BootSplash deploy loading screen propagates breachPortals and siege kicker
    const doc = createLobbyDomHarness();
    try {
      const bootEl = createMockElement('div', 'boot-splash');
      const metaEl = createMockElement('div', 'boot-match-meta');
      const kicker = createMockElement('div');
      kicker.className = 'boot-match-kicker';
      metaEl.appendChild(kicker);
      bootEl.appendChild(metaEl);
      const prevGetById = globalThis.document.getElementById;
      globalThis.document.getElementById = (id) => (id === 'boot-splash' ? bootEl : prevGetById(id));

      const boot = new BootSplashController();
      boot.setMatchContext({
        mapId: 'bastion_caldera',
        mapName: 'Bastion Caldera',
        gameMode: 'siege_protocol',
        worldGraph: survivalMap.worldGraph,
        breachPortals: survivalMap.breachPortals,
        mapSize: survivalMap.size,
      });
      const state = boot.getWorldGraphState();
      expect(state.portals).toBeGreaterThanOrEqual(3);
      expect(kicker.textContent).toContain('SIEGE PROTOCOL');

      const overlayCtx = createTrackingCanvasCtx();
      boot.drawWorldGraphOverlay(overlayCtx, 320, 200, state.totalLinks);
      const hasPortalCore = overlayCtx.ops.some((op) => op[0] === 'fill' && String(op[1]).toLowerCase() === '#ffd166');
      expect(hasPortalCore).toBe(true);
    } finally {
      doc.restore();
    }
  });

  it('enforces 1P-4P co-op defender roster locked to Alliance 1 and propagates gameMode/siegeConfig', () => {
    const { byId, restore } = createLobbyDomHarness();
    try {
      const ctrl = new DialogsController();
      ctrl._selectGameMode('siege_protocol');

      // 1P Solo default in Siege mode, adjustable up to 4P
      ctrl._setSiegeDefenderCount(1);
      expect(ctrl.getSkirmishOptions().slots).toHaveLength(1);
      expect(ctrl.getSkirmishOptions().slots[0].isHuman).toBe(true);
      expect(ctrl.getSkirmishOptions().slots[0].allianceTeam).toBe(1);

      ctrl._setSiegeDefenderCount(4);
      const fourSlots = ctrl.getSkirmishOptions().slots;
      expect(fourSlots).toHaveLength(4);
      for (const s of fourSlots) {
        expect(s.allianceTeam).toBe(1);
      }
      const lockedBadges = byId.get('lobby-roster-list').querySelectorAll('.lobby-ally-lock-pill');
      expect(lockedBadges).toHaveLength(4);

      // Wave Director is auto-reserved & hidden in Simulation without user config
      const opts = ctrl.getSkirmishOptions();
      expect(opts.gameMode).toBe('siege_protocol');
      expect(opts.siegeConfig).toEqual(SIEGE_PROTOCOL_CONFIG.defaults);
      const map = generateMap('bastion_caldera', 1337, { players: 4 });
      const sim = new Simulation(map, opts);
      expect(sim.gameMode).toBe('siege_protocol');
      expect(sim.teams).toHaveLength(5);
      for (let i = 0; i < 4; i++) {
        expect(sim.teams[i].allianceTeam).toBe(1);
        expect(Boolean(sim.teams[i].isWaveDirector)).toBe(false);
      }
      expect(sim.teams[4].isWaveDirector).toBe(true);
      expect(sim.teams[4].allianceTeam).toBe(99);
      expect(sim.waveSurvival.getPortals().length).toBeGreaterThanOrEqual(3);

      // Multiplayer host config clamps to <= 4 players, forces Alliance 1, keeps gameMode + siegeConfig
      ctrl.lobbyState.slots[2].allianceTeam = 3;
      ctrl.lobbyState.slots[3].allianceTeam = 4;
      const mpCfg = ctrl._buildMpLobbyConfig();
      expect(mpCfg.gameMode).toBe('siege_protocol');
      expect(mpCfg.siegeConfig).toEqual(ctrl.lobbyState.siegeConfig);
      expect(mpCfg.slots.length).toBeGreaterThanOrEqual(2);
      expect(mpCfg.slots.length).toBeLessThanOrEqual(4);
      for (const s of mpCfg.slots) {
        expect(s.allianceTeam).toBe(1);
      }

      // Guest syncMultiplayerState receives Siege config and renders locked ALLY T1 badges
      ctrl.syncMultiplayerState({
        roomCode: 'SIEGE1',
        role: 'guest',
        localTeam: 1,
        gameMode: 'siege_protocol',
        siegeConfig: {
          variant: 'holdout_20',
          difficulty: 'brutal',
          defeatRule: 'all_buildings',
        },
        mapId: 'spire_causeway',
        slots: [
          {
            slotIndex: 0,
            type: 'human',
            peerId: 'p1',
            name: 'Host',
            faction: 'ironbloom',
            allianceTeam: 1,
            ready: true,
          },
          {
            slotIndex: 1,
            type: 'human',
            peerId: 'p2',
            name: 'Guest',
            faction: 'voidcoil',
            allianceTeam: 1,
            ready: false,
          },
        ],
      });
      expect(ctrl.lobbyState.gameMode).toBe('siege_protocol');
      expect(ctrl.lobbyState.siegeConfig.variant).toBe('holdout_20');
      expect(byId.get('lobby-roster-list').querySelectorAll('.lobby-ally-lock-pill')).toHaveLength(2);
    } finally {
      restore();
    }
  });

  it('persists Siege personal bests per (mapId, difficulty, variant) and renders compact map card badges', () => {
    const { byId, mockLocalStorage, restore } = createLobbyDomHarness();
    try {
      const first = recordSiegePersonalBest(
        {
          mapId: 'bastion_caldera',
          variant: 'endless',
          difficulty: 'hard',
          wavesCleared: 9,
          score: 12450,
          survivalTimeSec: 615,
        },
        mockLocalStorage
      );
      expect(first.isNewBest).toBe(true);
      expect(first.bestWavesCleared).toBe(9);
      expect(first.bestScore).toBe(12450);

      // Different mapId/difficulty/variant has separate record slot
      const loaded = loadSiegePersonalBests(mockLocalStorage);
      expect(
        getSiegePersonalBest(loaded, {
          mapId: 'bastion_caldera',
          variant: 'endless',
          difficulty: 'hard',
        }).bestWavesCleared
      ).toBe(9);
      expect(
        getSiegePersonalBest(loaded, {
          mapId: 'spire_causeway',
          variant: 'endless',
          difficulty: 'hard',
        }).bestWavesCleared
      ).toBe(0);
      expect(
        makeSiegeBestKey({
          mapId: 'bastion_caldera',
          difficulty: 'hard',
          variant: 'endless',
        })
      ).toBe('bastion_caldera:hard:endless');

      const badge = formatSiegeBestBadge(
        getSiegePersonalBest(loaded, {
          mapId: 'bastion_caldera',
          variant: 'endless',
          difficulty: 'hard',
        })
      );
      expect(badge.hasRecord).toBe(true);
      expect(badge.text).toContain('W9');
      expect(badge.text).toContain('12,450');

      // Card badge updates dynamically when difficulty changes in the Siege panel
      const ctrl = new DialogsController();
      ctrl._selectGameMode('siege_protocol');
      byId.get('siege-difficulty-group').querySelector('[data-siege-difficulty="hard"]').click();

      const bastionCard = byId.get('lobby-map-cards').children.find((c) => c.dataset.mapId === 'bastion_caldera');
      const recordEl = bastionCard?.querySelector('.lobby-map-record-badge');
      expect(recordEl).toBeTruthy();
      expect(recordEl.textContent).toContain('W9');
    } finally {
      restore();
    }
  });

  it('round-trips Siege setup in skirmishSetupStore while keeping legacy Skirmish records untouched', () => {
    const legacy = normalizeSkirmishSetup({
      version: 1,
      mapId: 'rustbasin',
      slots: [
        { isHuman: true, faction: 'ironbloom', difficulty: 'normal', allianceTeam: 1 },
        { isHuman: false, faction: 'glassbone', difficulty: 'normal', allianceTeam: 2 },
      ],
    });
    expect(legacy).toBeTruthy();
    expect(legacy.gameMode).toBeUndefined();
    expect(skirmishSetupToOptions(legacy).gameMode).toBeUndefined();

    const siege = captureSkirmishSetup(
      {
        gameMode: 'siege_protocol',
        siegeConfig: {
          variant: 'holdout_20',
          difficulty: 'brutal',
          defeatRule: 'all_buildings',
        },
        includeSkirmishMaps: true,
        category: 'survival',
        mapId: 'deadlock_precinct',
        procedural: {
          enabled: false,
          players: 2,
          theme: 'megacity',
          resources: 'standard',
          urbanDensity: 'standard',
          waterLevel: 'rivers',
          seed: 99,
          seedText: '99',
        },
        startingCredits: 2800,
        mutators: {
          disasters: true,
          caches: true,
          relics: true,
          diplomacy: false,
          sacredVictory: false,
          relicVictory: false,
          bridges: true,
          sceneRules: true,
        },
        slots: [
          {
            slotIndex: 0,
            isHuman: true,
            faction: 'verdant',
            difficulty: 'normal',
            allianceTeam: 1,
            colorIndex: 0,
          },
        ],
      },
      1
    );
    const roundTripped = normalizeSkirmishSetup(JSON.parse(JSON.stringify(siege)));
    expect(roundTripped.gameMode).toBe('siege_protocol');
    expect(roundTripped.siegeConfig).toEqual({
      variant: 'holdout_20',
      difficulty: 'brutal',
      defeatRule: 'all_buildings',
    });
    expect(roundTripped.includeSkirmishMaps).toBe(true);
    expect(roundTripped.slots).toHaveLength(1);
    const opts = skirmishSetupToOptions(roundTripped);
    expect(opts.gameMode).toBe('siege_protocol');
    expect(opts.siegeConfig.variant).toBe('holdout_20');
  });

  it('wires Siege launch and endgame personal-best mapId cleanly in src/main.ts', () => {
    const mainSrc = readFileSync(join(process.cwd(), 'src/main.ts'), 'utf8');
    expect(mainSrc).toContain('SURVIVAL_MAP_BY_ID');
    expect(mainSrc).toContain('normalizeSiegeConfig');
    expect(mainSrc).toContain('opts.slots.length >= 1');
    expect(mainSrc).toContain("finishedSim.map?.id || currentMatchOpts.mapId || 'bastion_caldera'");
  });
});
