import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP_CATALOG, PROCEDURAL_OPTIONS, getMapsForMode } from '../src/game/config.js';
import { DialogsController } from '../src/ui/dialogs.js';
import {
  buildBattlefieldSpecs,
  computeBiomeFilterOptions,
  computePlayerFilterOptions,
  formatMapPlayerBadge,
  getModeMapPool,
  mapMatchesPlayerFilter,
  stepModeMapPool,
} from '../src/ui/frontMapBrowser.js';
import { MODE_SETTING_FIELDS } from '../src/ui/lobbyModeBriefs.js';

const rootDir = path.resolve(import.meta.dirname, '..');
const read = (...p) => fs.readFileSync(path.join(rootDir, ...p), 'utf8');

function createMock2dCtx() {
  return {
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
    save() {},
    restore() {},
    setLineDash() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    fill() {},
    stroke() {},
    fillRect() {},
    strokeRect() {},
    fillText() {},
    clearRect() {},
    drawImage() {},
    createImageData(w, h) {
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    },
    putImageData() {},
  };
}

function createFakeElement(tag = 'div', id = '') {
  const el = {
    tagName: String(tag).toUpperCase(),
    id,
    className: '',
    textContent: '',
    title: '',
    value: '',
    type: '',
    checked: false,
    hidden: false,
    disabled: false,
    open: false,
    returnValue: '',
    tabIndex: 0,
    width: 340,
    height: 340,
    isConnected: true,
    parentNode: null,
    dataset: {},
    attributes: {},
    children: [],
    listeners: new Map(),
    style: {
      _map: new Map(),
      setProperty(k, v) {
        this._map.set(k, String(v));
      },
      getPropertyValue(k) {
        return this._map.get(k) || '';
      },
      removeProperty(k) {
        this._map.delete(k);
      },
    },
    classList: {
      _set: new Set(),
      add(...names) {
        for (const n of names) {
          this._set.add(n);
          el.className = [...this._set].join(' ');
        }
      },
      remove(...names) {
        for (const n of names) {
          this._set.delete(n);
          el.className = [...this._set].join(' ');
        }
      },
      toggle(name, force) {
        const has = this._set.has(name);
        const next = force === undefined ? !has : Boolean(force);
        if (next) this._set.add(name);
        else this._set.delete(name);
        el.className = [...this._set].join(' ');
        return next;
      },
      contains(name) {
        return this._set.has(name);
      },
    },
    setAttribute(k, v) {
      this.attributes[k] = String(v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = String(v);
      }
    },
    getAttribute(k) {
      if (k in this.attributes) return this.attributes[k];
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        return camel in this.dataset ? this.dataset[camel] : null;
      }
      return null;
    },
    hasAttribute(k) {
      return k in this.attributes;
    },
    removeAttribute(k) {
      delete this.attributes[k];
    },
    getBoundingClientRect() {
      return { width: 1440, height: 900, top: 0, left: 0, right: 1440, bottom: 900 };
    },
    appendChild(child) {
      if (!child || typeof child === 'string') return child;
      if (child.parentNode && child.parentNode.children) {
        const oldIdx = child.parentNode.children.indexOf(child);
        if (oldIdx >= 0) child.parentNode.children.splice(oldIdx, 1);
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    append(...nodes) {
      for (const n of nodes) {
        if (n && typeof n !== 'string') this.appendChild(n);
      }
    },
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      for (const n of nodes) {
        if (n && typeof n !== 'string') this.appendChild(n);
      }
    },
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(event) {
      const evt = Object.assign(
        {
          target: this,
          currentTarget: this,
          defaultPrevented: false,
          preventDefault() {
            this.defaultPrevented = true;
          },
          stopPropagation() {},
        },
        event
      );
      let node = this;
      while (node) {
        evt.currentTarget = node;
        for (const fn of node.listeners?.get(evt.type) || []) fn(evt);
        if (evt.type === 'change' || evt.type === 'input' || evt.type === 'keydown' || evt.type === 'cancel') break;
        node = node.parentNode;
      }
      return !evt.defaultPrevented;
    },
    click() {
      if (this.disabled) return;
      if (this.tagName === 'INPUT' && this.type === 'checkbox') {
        this.checked = !this.checked;
        this.dispatchEvent({ type: 'change', target: this });
        return;
      }
      this.dispatchEvent({ type: 'click', target: this });
    },
    focus() {
      if (globalThis.document) globalThis.document.activeElement = this;
    },
    showModal() {
      this.open = true;
    },
    close(rv = '') {
      this.open = false;
      this.returnValue = rv;
      this.dispatchEvent({ type: 'close', target: this });
    },
    closest(sel) {
      const matches = (node) => {
        if (sel.startsWith('#')) return node.id === sel.slice(1);
        if (sel.startsWith('.')) return node.classList.contains(sel.slice(1));
        if (sel.startsWith('[') && sel.endsWith(']')) {
          const inner = sel.slice(1, -1);
          const eqIdx = inner.indexOf('=');
          if (eqIdx === -1) return node.getAttribute(inner) !== null;
          const k = inner.slice(0, eqIdx);
          const v = inner.slice(eqIdx + 1).replace(/^['"]|['"]$/g, '');
          return node.getAttribute(k) === v;
        }
        return false;
      };
      let cur = this;
      while (cur) {
        if (matches(cur)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const matches = (node) => {
        if (sel.startsWith('#')) return node.id === sel.slice(1);
        if (sel.startsWith('.')) return node.classList.contains(sel.slice(1));
        if (sel.startsWith('[') && sel.endsWith(']')) {
          const inner = sel.slice(1, -1);
          const eqIdx = inner.indexOf('=');
          if (eqIdx === -1) return node.getAttribute(inner) !== null;
          const k = inner.slice(0, eqIdx);
          const v = inner.slice(eqIdx + 1).replace(/^['"]|['"]$/g, '');
          return node.getAttribute(k) === v;
        }
        return node.tagName.toLowerCase() === sel.toLowerCase();
      };
      const walk = (node) => {
        for (const c of node.children || []) {
          if (matches(c)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
  };
  if (el.tagName === 'CANVAS') {
    el.getContext = () => createMock2dCtx();
  }
  return el;
}

function installMapBrowserHarness() {
  const byId = new Map();
  const reg = (id, tag = 'div', cls = '', attrs = {}) => {
    const el = createFakeElement(tag, id);
    if (cls) {
      for (const c of cls.split(/\s+/).filter(Boolean)) el.classList.add(c);
    }
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v);
    }
    if (id) byId.set(id, el);
    return el;
  };

  const skirmishDialog = reg('skirmish-dialog', 'dialog');
  skirmishDialog.dataset.frontView = 'menu';

  const frontMenu = reg('front-menu', 'section');
  const menuChrome = reg('front-menu-top-chrome');
  menuChrome.append(reg('lobby-history-badge'), reg('btn-lobby-settings', 'button'));
  frontMenu.append(menuChrome, reg('front-mode-list'), reg('front-brief', 'section'));

  const matchSetup = reg('match-setup', 'div', 'front-setup');
  matchSetup.hidden = true;
  const modeToggle = reg('lobby-gamemode-toggle', 'nav', 'fs-mtabs', { role: 'tablist' });
  for (const [id, mode, sel] of [
    ['btn-gamemode-skirmish', 'skirmish', true],
    ['btn-gamemode-siege', 'siege_protocol', false],
    ['btn-gamemode-monolith', 'monolith_siege', false],
    ['btn-gamemode-doomsday', 'superweapon_race', false],
    ['btn-gamemode-nomadic', 'nomadic_mcv', false],
    ['btn-gamemode-gauntlet', 'tactical_gauntlet', false],
  ]) {
    modeToggle.appendChild(reg(id, 'button', 'fs-mtab', { role: 'tab', 'data-game-mode': mode, 'aria-selected': sel }));
  }

  const colBf = reg('', 'section', 'fs-col fs-col-battlefield');
  const siegeIncWrap = reg('lobby-siege-include-wrap', 'label');
  siegeIncWrap.hidden = true;
  const siegeIncCb = reg('lobby-siege-include-skirmish', 'input', 'fs-sw', { type: 'checkbox', role: 'switch' });
  siegeIncCb.type = 'checkbox';
  siegeIncWrap.appendChild(siegeIncCb);
  const mapPos = reg('lobby-map-pos', 'span');
  const previewCanvas = reg('lobby-map-preview', 'canvas');
  const previewBadge = reg('lobby-preview-badge', 'span');
  const previewName = reg('lobby-preview-name', 'div');
  const previewTag = reg('lobby-preview-tag', 'div');
  const previewSpecs = reg('lobby-preview-specs', 'dl');
  const previewDesc = reg('lobby-preview-desc', 'p');
  const btnMapPrev = reg('btn-map-prev', 'button');
  const btnChangeMap = reg('btn-change-map', 'button');
  const btnMapNext = reg('btn-map-next', 'button');
  colBf.append(
    siegeIncWrap,
    mapPos,
    previewCanvas,
    previewBadge,
    previewName,
    previewTag,
    previewSpecs,
    previewDesc,
    btnMapPrev,
    btnChangeMap,
    btnMapNext
  );

  matchSetup.append(
    reg('btn-setup-back', 'button'),
    modeToggle,
    reg('setup-top-chrome'),
    reg('setup-mp-bar-slot'),
    reg('lobby-mode-brief', 'section'),
    colBf,
    reg('lobby-roster-list'),
    reg('lobby-team-presets'),
    reg('lobby-roster-count'),
    reg('lobby-credits-group'),
    reg('lobby-mutators-host'),
    reg('lobby-summary-pill'),
    reg('btn-guided-skirmish', 'button'),
    reg('btn-resume-skirmish', 'button'),
    reg('btn-deploy-skirmish', 'button')
  );

  const frontMaps = reg('front-maps', 'section', 'fm-subview maps-view');
  frontMaps.hidden = true;
  const mapsTopChrome = reg('front-maps-top-chrome');
  const btnMapsBack = reg('btn-maps-back', 'button');
  const mapsModeBadge = reg('maps-mode-badge', 'span');
  const mapsShownCount = reg('maps-shown-count', 'span');
  const mapsFilterPlayers = reg('maps-filter-players', 'div');
  const mapsFilterBiomes = reg('maps-filter-biomes', 'div');
  const lobbyMapCards = reg('lobby-map-cards', 'div');
  const detailMap = reg('maps-detail-map', 'div');
  const detailPreview = reg('maps-detail-preview', 'canvas');
  const detailBadge = reg('maps-detail-badge', 'span');
  const detailName = reg('maps-detail-name', 'div');
  const detailTag = reg('maps-detail-tag', 'div');
  const detailDesc = reg('maps-detail-desc', 'p');
  const detailSpecs = reg('maps-detail-specs', 'dl');
  detailMap.append(detailPreview, detailBadge, detailName, detailTag, detailDesc, detailSpecs);

  const procPanel = reg('lobby-procedural-panel', 'div');
  procPanel.hidden = true;
  const procPlayersVal = reg('proc-players-val', 'span');
  const procPlayersGroup = reg('proc-players-group', 'div');
  for (const p of ['2', '3', '4', '6']) {
    procPlayersGroup.appendChild(reg('', 'button', 'bt lobby-seg-btn', { 'data-players': p }));
  }
  const procThemeVal = reg('proc-theme-val', 'span');
  const procThemeGroup = reg('proc-theme-group', 'div');
  for (const t of PROCEDURAL_OPTIONS.themes) {
    procThemeGroup.appendChild(reg('', 'button', 'bt', { 'data-proc-theme': t.id }));
  }
  const procThemeDesc = reg('proc-theme-desc', 'p');
  const procThemeSel = reg('proc-theme', 'select');
  procThemeSel.value = 'megacity';
  const procResVal = reg('proc-resources-val', 'span');
  const procResGroup = reg('proc-resources-group', 'div');
  for (const r of PROCEDURAL_OPTIONS.resources) {
    procResGroup.appendChild(reg('', 'button', 'bt', { 'data-proc-resources': r.id }));
  }
  const procResSel = reg('proc-resources', 'select');
  procResSel.value = 'standard';
  const procUrbanVal = reg('proc-urban-val', 'span');
  const procUrbanGroup = reg('proc-urban-group', 'div');
  for (const u of PROCEDURAL_OPTIONS.urbanDensity) {
    procUrbanGroup.appendChild(reg('', 'button', 'bt', { 'data-proc-urban': u.id }));
  }
  const procUrbanSel = reg('proc-urban', 'select');
  procUrbanSel.value = 'standard';
  const procWaterVal = reg('proc-water-val', 'span');
  const procWaterGroup = reg('proc-water-group', 'div');
  for (const w of PROCEDURAL_OPTIONS.waterLevel) {
    procWaterGroup.appendChild(reg('', 'button', 'bt', { 'data-proc-water': w.id }));
  }
  const procWaterSel = reg('proc-water', 'select');
  procWaterSel.value = 'rivers';
  const procSeed = reg('proc-seed', 'input');
  procSeed.value = '1337';
  const btnProcRandomize = reg('btn-proc-randomize', 'button');
  procPanel.append(
    procPlayersVal,
    procPlayersGroup,
    procThemeVal,
    procThemeGroup,
    procThemeDesc,
    procThemeSel,
    procResVal,
    procResGroup,
    procResSel,
    procUrbanVal,
    procUrbanGroup,
    procUrbanSel,
    procWaterVal,
    procWaterGroup,
    procWaterSel,
    procSeed,
    btnProcRandomize
  );

  const btnMapsConfirm = reg('btn-maps-confirm', 'button');
  frontMaps.append(
    btnMapsBack,
    mapsModeBadge,
    mapsShownCount,
    mapsTopChrome,
    mapsFilterPlayers,
    mapsFilterBiomes,
    lobbyMapCards,
    detailMap,
    procPanel,
    btnMapsConfirm
  );

  const frontMp = reg('front-multiplayer', 'section');
  frontMp.hidden = true;
  skirmishDialog.append(frontMenu, matchSetup, frontMaps, frontMp);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevLocalStorage = globalThis.localStorage;
  const prevHtmlInput = globalThis.HTMLInputElement;
  const prevHtmlDialog = globalThis.HTMLDialogElement;

  const store = new Map();
  const mockLocalStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };

  globalThis.document = {
    body: createFakeElement('body'),
    activeElement: null,
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => (sel.startsWith('#') ? byId.get(sel.slice(1)) || null : skirmishDialog.querySelector(sel)),
    querySelectorAll: (sel) => skirmishDialog.querySelectorAll(sel),
    createElement: (tag) => createFakeElement(tag),
    addEventListener() {},
  };
  globalThis.window = {
    localStorage: mockLocalStorage,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.localStorage = mockLocalStorage;
  globalThis.HTMLInputElement = function HTMLInputElement() {};
  globalThis.HTMLDialogElement = function HTMLDialogElement() {};

  return {
    byId,
    colBf,
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.localStorage = prevLocalStorage;
      globalThis.HTMLInputElement = prevHtmlInput;
      globalThis.HTMLDialogElement = prevHtmlDialog;
    },
  };
}

describe('Issue #284: Battlefield column and full-screen map browser', () => {
  test('index.html, lobbyMaps.css, and lobbyModeBriefs.ts implement Battlefield column, Map Browser, no scrolling setup list, and reduced-motion gate', () => {
    const html = read('index.html');
    const mapsCss = read('styles', 'hud', 'lobbyMaps.css');

    // No scrolling map list in Setup (#lobby-map-tabs / #lobby-prebuilt-panel / #tab-map-* removed)
    assert.equal(html.includes('id="lobby-map-tabs"'), false);
    assert.equal(html.includes('id="lobby-prebuilt-panel"'), false);
    assert.equal(html.includes('id="tab-map-2p"'), false);

    // Tactical Gauntlet operation picker replaced by Battlefield pool
    assert.equal(html.includes('id="gauntlet-operation-group"'), false);
    assert.equal(MODE_SETTING_FIELDS.tactical_gauntlet.includes('gauntlet-operation'), false);

    // Battlefield column elements inside #match-setup
    for (const id of [
      'lobby-siege-include-skirmish',
      'lobby-map-pos',
      'lobby-map-preview',
      'lobby-preview-badge',
      'lobby-preview-name',
      'lobby-preview-tag',
      'lobby-preview-specs',
      'lobby-preview-desc',
      'btn-map-prev',
      'btn-change-map',
      'btn-map-next',
    ]) {
      assert.ok(html.includes(`id="${id}"`), `#${id} exists in index.html`);
    }

    // Full-screen Map Browser elements inside #front-maps
    for (const id of [
      'btn-maps-back',
      'front-maps-top-chrome',
      'maps-filter-players',
      'maps-filter-biomes',
      'lobby-map-cards',
      'maps-detail-preview',
      'lobby-procedural-panel',
      'proc-players-group',
      'proc-theme',
      'proc-resources',
      'proc-urban',
      'proc-water',
      'proc-seed',
      'btn-proc-randomize',
      'btn-maps-confirm',
    ]) {
      assert.ok(html.includes(`id="${id}"`), `#${id} exists in #front-maps`);
    }
    assert.ok(html.includes('SELECT BATTLEFIELD'));

    // CSS geometry & typography invariants
    assert.match(mapsCss, /#lobby-preview-name\s*\{[\s\S]*?font-size:\s*22px;/);
    assert.match(mapsCss, /\.lobby-preview-desc\s*\{[\s\S]*?--lobby-desc-lines:\s*2;/);
    assert.match(mapsCss, /\.maps-gr\s*\{[\s\S]*?grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\);/);
    assert.match(
      mapsCss,
      /\.maps-main\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*968fr\)\s+minmax\(340px,\s*384fr\);/
    );

    // Reduced-motion CSS invariant
    const rmHead = '@media (prefers-reduced-motion: reduce) {';
    const rmStart = mapsCss.indexOf(rmHead);
    assert.ok(rmStart >= 0, 'lobbyMaps.css defines prefers-reduced-motion block');
    assert.match(mapsCss.slice(rmStart), /:where\(:root:not\(\[data-reduced-motion='false'\]\)\)/);
    assert.match(mapsCss, /:root\[data-reduced-motion='true'\]/);
  });

  test('pure pool, filter, spec, and step helpers match mode rules and Siege 4P cap', () => {
    const skirmishPool = getModeMapPool('skirmish');
    assert.equal(skirmishPool.presetMaps.length, 21);
    assert.equal(skirmishPool.allowsCustomSeed, true);

    const siegeDefault = getModeMapPool('siege_protocol', { includeSkirmishMaps: false });
    assert.equal(siegeDefault.presetMaps.length, 3);
    assert.equal(siegeDefault.allowsCustomSeed, false);

    const siegeExpanded = getModeMapPool('siege_protocol', { includeSkirmishMaps: true });
    assert.equal(siegeExpanded.presetMaps.length, 19);
    assert.equal(siegeExpanded.allowsCustomSeed, true);
    assert.equal(
      siegeExpanded.presetMaps.some((m) => m.players > 4),
      false,
      'Siege pool excludes 6P maps'
    );

    const gauntletPool = getModeMapPool('tactical_gauntlet');
    assert.equal(gauntletPool.presetMaps.length, 3);
    assert.equal(gauntletPool.allowsCustomSeed, false);

    // Specs: 4 for catalog maps, 2 (BIOME, TYPE) for mode maps
    const catalogSpecs = buildBattlefieldSpecs(MAP_CATALOG[0]);
    assert.deepEqual(
      catalogSpecs.map((s) => s.label),
      ['BIOME', 'VITRIX', 'URBAN', 'LAYOUT']
    );
    const siegeSpecs = buildBattlefieldSpecs(getMapsForMode('siege_protocol')[0]);
    assert.deepEqual(
      siegeSpecs.map((s) => s.label),
      ['BIOME', 'TYPE']
    );
    const procSpecs = buildBattlefieldSpecs(MAP_CATALOG[0], {
      isProcedural: true,
      procedural: { theme: 'acid_marsh', resources: 'rich', urbanDensity: 'dense', waterLevel: 'islands' },
    });
    assert.deepEqual(procSpecs, [
      { label: 'BIOME', value: 'Acid Marsh' },
      { label: 'VITRIX', value: 'Rich' },
      { label: 'URBAN', value: 'Dense' },
      { label: 'LAYOUT', value: 'Islands' },
    ]);

    // Player & biome cross-filters
    const pOpts = computePlayerFilterOptions(skirmishPool.presetMaps, 'all', 'megacity');
    assert.equal(pOpts[0].label, 'ALL');
    assert.equal(pOpts[0].count, skirmishPool.presetMaps.filter((m) => m.theme === 'megacity').length);
    const bOpts = computeBiomeFilterOptions(skirmishPool.presetMaps, '6', 'all');
    assert.equal(bOpts[0].count, 5);

    // Nomad multi-player map matches 2P, 4P, 6P
    const caravan = getMapsForMode('nomadic_mcv').find((m) => m.id === 'caravan_wastes');
    assert.equal(mapMatchesPlayerFilter(caravan, '2'), true);
    assert.equal(mapMatchesPlayerFilter(caravan, '3'), false);
    assert.equal(mapMatchesPlayerFilter(caravan, '4'), true);
    assert.equal(mapMatchesPlayerFilter(caravan, '6'), true);
    assert.equal(formatMapPlayerBadge(caravan), '2/4/6P');

    // Prev/Next wrapping
    const first = skirmishPool.presetMaps[0];
    const last = skirmishPool.presetMaps[skirmishPool.presetMaps.length - 1];
    assert.equal(stepModeMapPool(skirmishPool.presetMaps, first.id, -1).id, last.id);
    assert.equal(stepModeMapPool(skirmishPool.presetMaps, last.id, 1).id, first.id);
    assert.equal(stepModeMapPool(skirmishPool.presetMaps, 'procedural', 1).id, first.id);
  });

  test('Battlefield column Prev/Next, Siege switch, two-click Map Browser selection, Custom Seed, and Escape work end-to-end', () => {
    const dom = installMapBrowserHarness();
    try {
      const dialogs = new DialogsController();
      dialogs.openSkirmish({ isPauseMenu: false, view: 'setup' });

      // Initial Skirmish Battlefield column: 1 / 21, 4 catalog specs, full desc in title
      assert.equal(dom.byId.get('lobby-map-pos').textContent, '1 / 21');
      assert.equal(dom.byId.get('lobby-preview-name').textContent, 'Rustbasin Gulch');
      assert.equal(dom.byId.get('lobby-preview-specs').children.length, 4);
      assert.equal(dom.byId.get('lobby-preview-desc').title.length > 20, true);
      assert.equal(dom.byId.get('lobby-siege-include-wrap').hidden, true);

      // Next / Prev step through Skirmish pool cleanly
      dom.byId.get('btn-map-next').click();
      assert.equal(dialogs.lobbyState.mapId, 'bridgehead');
      assert.equal(dom.byId.get('lobby-map-pos').textContent, '2 / 21');
      dom.byId.get('btn-map-prev').click();
      assert.equal(dialogs.lobbyState.mapId, 'rustbasin');
      assert.equal(dom.byId.get('lobby-map-pos').textContent, '1 / 21');

      // Two-click map selection via CHANGE MAP -> Map Browser -> Filter -> Card -> Confirm
      dom.byId.get('btn-change-map').click();
      assert.equal(dialogs.frontViewHost.currentView, 'maps');
      assert.equal(dom.byId.get('front-maps').hidden, false);
      assert.equal(dom.byId.get('maps-shown-count').textContent, '21 OF 21 MAPS');

      // Custom Seed leads grid on Skirmish
      const cards = dom.byId.get('lobby-map-cards').children;
      assert.equal(cards[0].dataset.mapId, 'procedural');
      assert.equal(cards.length, 22);

      // Filter to 6P maps
      dom.byId.get('maps-filter-players').querySelector('[data-player-filter="6"]').click();
      assert.equal(dom.byId.get('maps-shown-count').textContent, '5 OF 21 MAPS');

      // Click Six-Sector Ring card: previews in Detail panel without committing yet
      dom.byId.get('lobby-map-cards').querySelector('[data-map-id="six_sector_ring"]').click();
      assert.equal(dom.byId.get('maps-detail-name').textContent, 'Six-Sector Ring');
      assert.equal(dialogs.lobbyState.mapId, 'rustbasin');

      // Confirm Map commits selection and returns to Setup
      dom.byId.get('btn-maps-confirm').click();
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs.lobbyState.mapId, 'six_sector_ring');
      assert.equal(dom.byId.get('lobby-preview-name').textContent, 'Six-Sector Ring');
      assert.equal(dom.byId.get('lobby-map-pos').textContent, '10 / 21');

      // Custom Seed card opens #lobby-procedural-panel with theme desc from PROCEDURAL_OPTIONS & dice roll
      dom.byId.get('btn-change-map').click();
      dom.byId.get('lobby-map-cards').querySelector('#btn-maps-custom-seed').click();
      assert.equal(dom.byId.get('maps-detail-map').hidden, true);
      assert.equal(dom.byId.get('lobby-procedural-panel').hidden, false);
      dom.byId.get('proc-theme-group').querySelector('[data-proc-theme="acid_marsh"]').click();
      assert.equal(dom.byId.get('proc-theme').value, 'acid_marsh');
      assert.equal(
        dom.byId.get('proc-theme-desc').textContent,
        PROCEDURAL_OPTIONS.themes.find((t) => t.id === 'acid_marsh').desc
      );
      dom.byId.get('btn-proc-randomize').click();
      const rolledSeed = dom.byId.get('proc-seed').value;
      assert.ok(Number(rolledSeed) >= 10000);
      dom.byId.get('btn-maps-confirm').click();
      assert.equal(dialogs.lobbyState.mapId, 'procedural');
      assert.equal(dialogs.lobbyState.procedural.enabled, true);
      assert.equal(dialogs.lobbyState.procedural.theme, 'acid_marsh');

      // Escape in 'maps' view returns cleanly to 'setup' without changing active map
      dom.byId.get('btn-change-map').click();
      assert.equal(dialogs.frontViewHost.currentView, 'maps');
      dom.byId.get('lobby-map-cards').querySelector('[data-map-id="caldera"]').click();
      dom.byId
        .get('skirmish-dialog')
        .dispatchEvent({ type: 'keydown', key: 'Escape', target: dom.byId.get('skirmish-dialog') });
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs.lobbyState.mapId, 'procedural');

      // Siege Protocol: 1 / 3 -> SKIRMISH MAPS switch -> 1 / 19 (max 4P) + Custom Seed capped at 4P
      dom.byId.get('btn-gamemode-siege').click();
      assert.equal(dom.byId.get('lobby-siege-include-wrap').hidden, false);
      assert.equal(dom.byId.get('lobby-map-pos').textContent, '1 / 3');
      assert.equal(dom.byId.get('lobby-preview-specs').children.length, 2);
      dom.byId.get('btn-change-map').click();
      assert.equal(dom.byId.get('lobby-map-cards').querySelector('#btn-maps-custom-seed'), null);
      dom.byId.get('btn-maps-back').click();

      dom.byId.get('lobby-siege-include-skirmish').click();
      assert.equal(dom.byId.get('lobby-map-pos').textContent, '1 / 19');
      dom.byId.get('btn-change-map').click();
      const siegeCustom = dom.byId.get('lobby-map-cards').querySelector('#btn-maps-custom-seed');
      assert.ok(siegeCustom, 'Custom Seed enabled when Siege Skirmish Maps is on');
      siegeCustom.click();
      assert.equal(dom.byId.get('proc-players-group').querySelector('[data-players="6"]').hidden, true);
      dom.byId.get('btn-maps-back').click();

      // Tactical Gauntlet: 3 operations, no Custom Seed, Prev/Next updates operationId
      dom.byId.get('btn-gamemode-gauntlet').click();
      assert.equal(dom.byId.get('lobby-map-pos').textContent, '1 / 3');
      assert.equal(dom.byId.get('lobby-preview-specs').children.length, 2);
      dom.byId.get('btn-map-next').click();
      assert.equal(dialogs.lobbyState.gauntletConfig.operationId, 'gauntlet_cryo_pass');
      assert.equal(dom.byId.get('lobby-map-pos').textContent, '2 / 3');
      dom.byId.get('btn-change-map').click();
      assert.equal(dom.byId.get('lobby-map-cards').querySelector('#btn-maps-custom-seed'), null);
      assert.equal(dom.byId.get('lobby-map-cards').children.length, 3);
      dom.byId.get('btn-maps-back').click();

      // Guest read-only locks Battlefield controls
      dialogs.setLobbyMode('multiplayer');
      dialogs.mpState.role = 'guest';
      dialogs._renderLobbyAll();
      assert.equal(dom.byId.get('btn-change-map').disabled, true);
      assert.equal(dom.byId.get('btn-map-prev').disabled, true);
      assert.equal(dom.byId.get('btn-map-next').disabled, true);
    } finally {
      dom.restore();
    }
  });
});
