import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DialogsController } from '../src/ui/dialogs.js';
import { EXPANSION_MUTATOR_DEFAULTS } from '../src/ui/expansionHud.js';
import {
  FRONT_SETUP_MODE_META,
  countActiveMutators,
  formatModeSettingChosenLabel,
  getSetupModeMeta,
} from '../src/ui/frontSetup.js';
import { MODE_SETTING_FIELDS, describeModeSetting, getModeBrief } from '../src/ui/lobbyModeBriefs.js';

const rootDir = path.resolve(import.meta.dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(rootDir, ...parts), 'utf8');

function createFakeElement(tag = 'div', id = '') {
  const listeners = new Map();
  const classes = new Set();
  const attrs = new Map();
  const styles = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id,
    className: '',
    hidden: false,
    disabled: false,
    value: '',
    _innerHTML: '',
    textContent: '',
    title: '',
    tabIndex: 0,
    type: '',
    checked: false,
    open: false,
    returnValue: '',
    dataset: {},
    parentNode: null,
    children: [],
    isConnected: true,
    get innerHTML() {
      return this._innerHTML;
    },
    set innerHTML(v) {
      this._innerHTML = String(v);
    },
    style: {
      setProperty: (k, v) => styles.set(k, String(v)),
      getPropertyValue: (k) => styles.get(k) || '',
      removeProperty: (k) => styles.delete(k),
    },
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains: (c) => classes.has(c),
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === 'role') this._role = String(v);
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && Array.isArray(child.parentNode.children)) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'object' && n !== null) this.appendChild(n);
      }
    },
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      for (const n of nodes) {
        if (typeof n === 'object' && n !== null) this.appendChild(n);
      }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(ev) {
      let stopped = false;
      let prevented = false;
      const event = {
        target: this,
        currentTarget: this,
        get defaultPrevented() {
          return prevented;
        },
        preventDefault() {
          prevented = true;
        },
        stopPropagation() {
          stopped = true;
        },
        ...ev,
      };
      let cur = this;
      while (cur && !stopped) {
        event.currentTarget = cur;
        for (const fn of cur._listeners?.get(event.type) || []) fn(event);
        cur = cur.parentNode;
      }
      return !prevented;
    },
    _listeners: listeners,
    click() {
      this.dispatchEvent({ type: 'click', target: this });
    },
    focus() {
      if (globalThis.document) globalThis.document.activeElement = this;
    },
    showModal() {
      this.open = true;
    },
    close(rv = '') {
      this.returnValue = rv;
      this.open = false;
      this.dispatchEvent({ type: 'close', target: this });
    },
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matches(cur, sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (matches(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1440, height: 900, right: 1440, bottom: 900 }),
    getContext: () => null,
  };
  return el;
}

function matches(el, sel) {
  if (sel === 'b') return el.tagName === 'B';
  if (sel === '[data-game-mode]') return Boolean(el.dataset?.gameMode);
  if (sel === '[role="tab"]') return el.getAttribute('role') === 'tab';
  if (sel === '[data-credits]') return Boolean(el.dataset?.credits);
  if (sel.startsWith('[data-') && sel.includes('=')) {
    const m = sel.match(/^\[data-([^=]+)="([^"]+)"\]$/);
    if (m) {
      const camel = m[1].replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      return el.dataset?.[camel] === m[2];
    }
  }
  if (sel.startsWith('[data-') && sel.endsWith(']')) {
    const attr = sel.slice(1, -1);
    const camel = attr.replace(/^data-/, '').replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
    return el.dataset && el.dataset[camel] !== undefined;
  }
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
  return false;
}

function installSetupHarness() {
  const byId = new Map();
  const reg = (id, tag = 'div', cls = '', attrs = {}) => {
    const el = createFakeElement(tag, id);
    if (cls) {
      el.className = cls;
      for (const c of cls.split(/\s+/).filter(Boolean)) el.classList.add(c);
    }
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        el.dataset[camel] = String(v);
      } else {
        el.setAttribute(k, String(v));
      }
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
  const btnSetupBack = reg('btn-setup-back', 'button');
  const modeToggle = reg('lobby-gamemode-toggle', 'nav', 'fs-mtabs', { role: 'tablist' });
  const modeTabs = [
    ['btn-gamemode-skirmish', 'skirmish', true],
    ['btn-gamemode-siege', 'siege_protocol', false],
    ['btn-gamemode-monolith', 'monolith_siege', false],
    ['btn-gamemode-doomsday', 'superweapon_race', false],
    ['btn-gamemode-nomadic', 'nomadic_mcv', false],
    ['btn-gamemode-gauntlet', 'tactical_gauntlet', false],
  ];
  for (const [id, mode, sel] of modeTabs) {
    const btn = reg(id, 'button', 'lobby-mode-btn fs-mtab', {
      role: 'tab',
      'data-game-mode': mode,
      'aria-selected': String(sel),
    });
    modeToggle.appendChild(btn);
  }
  const setupTopChrome = reg('setup-top-chrome');

  const setupMpSlot = reg('setup-mp-bar-slot');
  const mpBar = reg('mp-bar', 'section');
  mpBar.hidden = true;
  setupMpSlot.appendChild(mpBar);

  const modeBrief = reg('lobby-mode-brief', 'section', 'fs-hdr');
  const subtitle = reg('lobby-subtitle', 'h1');
  const modeKind = reg('lobby-mode-kind', 'span');
  const modeTagline = reg('lobby-mode-tagline', 'p');
  const modeWin = reg('lobby-mode-brief-win', 'div');
  const modeLose = reg('lobby-mode-brief-lose', 'div');
  modeBrief.append(subtitle, modeKind, modeTagline, modeWin, modeLose);

  const leftTabs = reg('lobby-left-tabs', 'div', 'fs-rules-tabs', { role: 'tablist' });
  const tabSetup = reg('tab-lobby-setup', 'button', 'lobby-left-tab fs-ptab', {
    role: 'tab',
    'data-left-tab': 'setup',
    'aria-selected': 'true',
  });
  const tabMutators = reg('tab-lobby-mutators', 'button', 'lobby-left-tab fs-ptab', {
    role: 'tab',
    'data-left-tab': 'mutators',
    'aria-selected': 'false',
  });
  const mutCountEl = reg('lobby-mutators-count', 'span', 'nm fs-mut-count');
  tabMutators.appendChild(mutCountEl);
  leftTabs.append(tabSetup, tabMutators);

  const setupPane = reg('lobby-setup-pane', 'div', 'fs-rules-pane');
  const buildPanel = (panelId, fields) => {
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
  };

  const siegePanel = buildPanel('lobby-siege-panel', [
    ['siege-variant', ['endless', 'holdout_15', 'holdout_20']],
    ['siege-difficulty', ['standard', 'hard', 'brutal', 'nightmare']],
    ['siege-defeat', ['essential', 'all_buildings']],
  ]);
  const doomsdayPanel = buildPanel('lobby-doomsday-panel', [
    ['doomsday-cap', ['1', '2', 'unlimited']],
    ['doomsday-pace', ['fast', 'overdrive']],
    ['doomsday-wonder', ['120', '150', '240']],
  ]);
  const nomadicPanel = buildPanel('lobby-nomadic-panel', [
    ['nomadic-depletion', ['fast', 'extreme']],
    ['nomadic-sudden-death', ['on', 'off']],
    ['nomadic-cap', ['10', '14', '20']],
  ]);
  const monolithPanel = buildPanel('lobby-monolith-panel', [
    ['monolith-role', ['defender', 'attacker']],
    ['monolith-duration', ['900', '1200', '1500']],
    ['monolith-tier', ['standard', 'fortified']],
  ]);
  const gauntletPanel = buildPanel('lobby-gauntlet-panel', [
    ['gauntlet-operation', ['gauntlet_blackout', 'gauntlet_cryo_pass', 'gauntlet_causeway']],
    ['gauntlet-loadout', ['combined_arms', 'stealth_specops', 'heavy_breacher']],
    ['gauntlet-difficulty', ['standard', 'hard', 'brutal']],
    ['gauntlet-players', ['1', '2']],
  ]);
  const optionsPanel = reg('', 'section', 'lobby-options-panel');
  optionsPanel.appendChild(reg('lobby-credits-val', 'span'));
  const creditsGroup = reg('lobby-credits-group', 'div', 'lobby-seg-group');
  for (const c of ['1000', '1500', '3000', '7500']) {
    creditsGroup.appendChild(reg('', 'button', 'lobby-seg-btn', { 'data-credits': c }));
  }
  optionsPanel.appendChild(creditsGroup);
  setupPane.append(siegePanel, doomsdayPanel, nomadicPanel, monolithPanel, gauntletPanel, optionsPanel);

  const mutatorsPane = reg('lobby-mutators-pane', 'div', 'fs-muts-pane');
  mutatorsPane.hidden = true;
  const mutatorsHost = reg('lobby-mutators-host', 'div');
  mutatorsPane.appendChild(mutatorsHost);

  const summaryPill = reg('lobby-summary-pill', 'div');
  const btnGuided = reg('btn-guided-skirmish', 'button');
  const btnResume = reg('btn-resume-skirmish', 'button');
  btnResume.hidden = true;
  const btnDeploy = reg('btn-deploy-skirmish', 'button');

  matchSetup.append(
    btnSetupBack,
    modeToggle,
    setupTopChrome,
    setupMpSlot,
    modeBrief,
    leftTabs,
    setupPane,
    mutatorsPane,
    summaryPill,
    btnGuided,
    btnResume,
    btnDeploy
  );

  const frontMaps = reg('front-maps', 'section');
  frontMaps.hidden = true;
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
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.localStorage = prevLocalStorage;
      globalThis.HTMLInputElement = prevHtmlInput;
      globalThis.HTMLDialogElement = prevHtmlDialog;
    },
  };
}

describe('Issue #282: Match setup frame, mode tabs, header and Rules column', () => {
  test('index.html, hud.css and frontSetup.css implement the full-screen setup frame and non-scrolling Rules column', () => {
    const html = read('index.html');
    const hudCss = read('styles', 'hud.css');
    const setupCss = read('styles', 'hud', 'frontSetup.css');

    assert.match(hudCss, /@import\s+['"]\.\/hud\/frontSetup\.css['"];/);

    // Frame geometry: 64px top bar, 80px header, 372/612/344 columns, 72px footer
    assert.match(
      setupCss,
      /#skirmish-dialog\[data-front-view='setup'\]\s*\{[\s\S]*?width:\s*100vw;[\s\S]*?height:\s*100vh;/
    );
    assert.match(setupCss, /\.fs-tb\s*\{[\s\S]*?height:\s*64px;/);
    assert.match(setupCss, /\.fs-hdr\s*\{[\s\S]*?height:\s*80px;/);
    assert.match(
      setupCss,
      /\.fs-cols\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*372fr\)\s+minmax\(0,\s*612fr\)\s+minmax\(0,\s*344fr\);/
    );
    assert.match(setupCss, /\.fs-ft\.lobby-actions\s*\{[\s\S]*?height:\s*72px;/);

    // Rules column panes do not scroll at 1440x900
    assert.match(
      setupCss,
      /\.fs-col-rules #lobby-setup-pane\.fs-rules-pane,\s*\.fs-col-rules #lobby-mutators-pane\.fs-muts-pane\s*\{[\s\S]*?overflow:\s*hidden;/
    );

    // Reduced-motion invariant in frontSetup.css
    const rmHead = '@media (prefers-reduced-motion: reduce) {';
    const rmStart = setupCss.indexOf(rmHead);
    assert.ok(rmStart >= 0, 'frontSetup.css defines prefers-reduced-motion block');
    assert.match(setupCss.slice(rmStart), /:where\(:root:not\(\[data-reduced-motion='false'\]\)\)/);
    assert.match(setupCss, /:root\[data-reduced-motion='true'\]/);

    // HTML structure: mode tabs have <b>Name</b><small>Kind</small>, header holds WIN/LOSE chips, *-hint removed
    assert.ok(html.includes('id="lobby-mode-kind"'));
    assert.ok(html.includes('id="lobby-mutators-count"'));
    assert.ok(html.includes('id="lobby-credits-val"'));
    assert.ok(html.includes('id="skirmish-title"'));
    for (const hintId of [
      'lobby-siege-hint',
      'lobby-doomsday-hint',
      'lobby-nomadic-hint',
      'lobby-monolith-hint',
      'lobby-gauntlet-hint',
    ]) {
      assert.equal(html.includes(hintId), false, `${hintId} removed from index.html`);
    }
    for (const mode of Object.keys(FRONT_SETUP_MODE_META)) {
      for (const field of MODE_SETTING_FIELDS[mode]) {
        assert.ok(html.includes(`id="${field}-val"`), `${field} has chosen-value readout in index.html`);
      }
    }
  });

  test('countActiveMutators and getSetupModeMeta reflect mode visibility rules accurately', () => {
    assert.equal(countActiveMutators('skirmish', 'endless', EXPANSION_MUTATOR_DEFAULTS), 8);
    assert.equal(countActiveMutators('siege_protocol', 'endless', EXPANSION_MUTATOR_DEFAULTS), 5);
    assert.equal(countActiveMutators('siege_protocol', 'holdout_15', EXPANSION_MUTATOR_DEFAULTS), 6);
    assert.equal(countActiveMutators('monolith_siege', 'endless', EXPANSION_MUTATOR_DEFAULTS), 5);
    assert.equal(countActiveMutators('tactical_gauntlet', 'endless', EXPANSION_MUTATOR_DEFAULTS), 5);
    assert.equal(
      countActiveMutators('skirmish', 'endless', {
        ...EXPANSION_MUTATOR_DEFAULTS,
        relics: false,
        caches: 'off',
        disasters: 'off',
      }),
      4
    );

    assert.equal(getSetupModeMeta('tactical_gauntlet').rulesTabTitle, 'OPERATION');
    assert.equal(formatModeSettingChosenLabel('monolith-duration', '900'), '15M');
  });

  test('Mode tabs switch through all 6 modes, preserve per-mode map & settings, update header/Rules, and Escape returns to Menu', () => {
    const dom = installSetupHarness();
    try {
      const dialogs = new DialogsController();
      dialogs.openSkirmish({ isPauseMenu: false, view: 'setup' });
      assert.equal(dialogs.frontViewHost.currentView, 'setup');

      // Solo Skirmish: Guided Skirmish visible, 4 win routes in header, tab says MATCH RULES
      assert.equal(dom.byId.get('btn-guided-skirmish').hidden, false);
      assert.equal(dom.byId.get('tab-lobby-setup').textContent, 'MATCH RULES');
      assert.equal(dom.byId.get('lobby-mode-kind').textContent, 'Base Conquest');
      assert.equal(dom.byId.get('lobby-mode-brief-win').children.length, 4);
      assert.equal(dom.byId.get('lobby-mode-brief-lose').children.length, 1);
      assert.equal(dom.byId.get('lobby-mutators-count').textContent, '8');

      // Pick a 6P map and $3,000 credits in Skirmish
      dialogs.lobbyState.category = '6';
      dialogs.lobbyState.mapId = 'six_sector_ring';
      dom.byId.get('lobby-credits-group').querySelector('[data-credits="3000"]').click();
      assert.equal(dom.byId.get('lobby-credits-val').textContent, '$3,000');

      // 1. Switch to Siege Protocol: customize map & settings
      dom.byId.get('btn-gamemode-siege').click();
      assert.equal(dialogs.lobbyState.gameMode, 'siege_protocol');
      assert.equal(dom.byId.get('btn-guided-skirmish').hidden, true);
      assert.equal(dom.byId.get('tab-lobby-setup').textContent, 'SIEGE RULES');
      assert.equal(dom.byId.get('lobby-mutators-count').textContent, '5');
      dom.byId.get('siege-variant-group').querySelector('[data-siege-variant="holdout_15"]').click();
      assert.equal(dom.byId.get('siege-variant-val').textContent, 'HOLDOUT · 15 WAVES');
      assert.equal(dom.byId.get('lobby-mutators-count').textContent, '6');
      dialogs.lobbyState.mapId = 'spire_causeway';

      // 2. Switch to Monolith Siege: customize map & settings
      dom.byId.get('btn-gamemode-monolith').click();
      assert.equal(dialogs.lobbyState.gameMode, 'monolith_siege');
      assert.equal(dom.byId.get('tab-lobby-setup').textContent, 'MONOLITH RULES');
      assert.equal(dom.byId.get('lobby-mutators-count').textContent, '5');
      dialogs.lobbyState.mapId = 'iron_bastion';
      dialogs.lobbyState.category = '3';
      dom.byId.get('monolith-duration-group').querySelector('[data-monolith-duration="900"]').click();
      assert.equal(dom.byId.get('monolith-duration-val').textContent, '15M');

      // 3. Switch to Doomsday Protocol: customize map & settings
      dom.byId.get('btn-gamemode-doomsday').click();
      assert.equal(dialogs.lobbyState.gameMode, 'superweapon_race');
      assert.equal(dom.byId.get('tab-lobby-setup').textContent, 'DOOMSDAY RULES');
      dialogs.lobbyState.mapId = 'orbital_graveyard';
      dialogs.lobbyState.category = '4';
      dom.byId.get('doomsday-pace-group').querySelector('[data-doomsday-pace="overdrive"]').click();
      assert.equal(dom.byId.get('doomsday-pace-val').textContent, 'OVERDRIVE');

      // 4. Switch to Nomadic Protocol: customize map & settings
      dom.byId.get('btn-gamemode-nomadic').click();
      assert.equal(dialogs.lobbyState.gameMode, 'nomadic_mcv');
      assert.equal(dom.byId.get('tab-lobby-setup').textContent, 'NOMADIC RULES');
      dialogs.lobbyState.mapId = 'nomad_badlands';
      dialogs.lobbyState.category = '6';
      dom.byId.get('nomadic-cap-group').querySelector('[data-nomadic-cap="20"]').click();
      assert.equal(dom.byId.get('nomadic-cap-val').textContent, '20 (EXPANDED)');

      // 5. Switch to Tactical Gauntlet: customize operation & loadout
      dom.byId.get('btn-gamemode-gauntlet').click();
      assert.equal(dialogs.lobbyState.gameMode, 'tactical_gauntlet');
      assert.equal(dom.byId.get('tab-lobby-setup').textContent, 'OPERATION');
      dom.byId.get('gauntlet-operation-group').querySelector('[data-gauntlet-operation="gauntlet_cryo_pass"]').click();
      dom.byId.get('gauntlet-loadout-group').querySelector('[data-gauntlet-loadout="heavy_breacher"]').click();
      assert.equal(dom.byId.get('gauntlet-operation-val').textContent, 'CRYO PASS');
      assert.equal(dom.byId.get('gauntlet-loadout-val').textContent, 'HEAVY BREACHER');
      assert.equal(
        dom.byId.get('gauntlet-loadout-desc').textContent,
        describeModeSetting('gauntlet-loadout', 'heavy_breacher')
      );

      // Cycle back through all 6 modes and verify each keeps its chosen map and settings!
      dom.byId.get('btn-gamemode-nomadic').click();
      assert.equal(dialogs.lobbyState.mapId, 'nomad_badlands');
      assert.equal(dialogs.lobbyState.nomadicConfig.buildingCap, 20);

      dom.byId.get('btn-gamemode-doomsday').click();
      assert.equal(dialogs.lobbyState.mapId, 'orbital_graveyard');
      assert.equal(dialogs.lobbyState.superweaponConfig.economyPace, 'overdrive');

      dom.byId.get('btn-gamemode-monolith').click();
      assert.equal(dialogs.lobbyState.mapId, 'iron_bastion');
      assert.equal(dialogs.lobbyState.category, '3');
      assert.equal(dialogs.lobbyState.monolithSiegeConfig.siegeDurationSec, 900);

      dom.byId.get('btn-gamemode-siege').click();
      assert.equal(dialogs.lobbyState.mapId, 'spire_causeway');
      assert.equal(dialogs.lobbyState.siegeConfig.variant, 'holdout_15');

      dom.byId.get('btn-gamemode-gauntlet').click();
      assert.equal(dialogs.lobbyState.mapId, 'gauntlet_cryo_pass');
      assert.equal(dialogs.lobbyState.gauntletConfig.loadout, 'heavy_breacher');

      dom.byId.get('btn-gamemode-skirmish').click();
      assert.equal(dialogs.lobbyState.mapId, 'six_sector_ring');
      assert.equal(dialogs.lobbyState.category, '6');
      assert.equal(dialogs.lobbyState.startingCredits, 3000);
      assert.equal(dom.byId.get('btn-guided-skirmish').hidden, false);

      // ArrowRight on focused mode tab switches to next mode
      const skirmishTab = dom.byId.get('btn-gamemode-skirmish');
      skirmishTab.focus();
      dom.byId.get('lobby-gamemode-toggle').dispatchEvent({ type: 'keydown', key: 'ArrowRight', target: skirmishTab });
      assert.equal(dialogs.lobbyState.gameMode, 'siege_protocol');

      // Mutators tab switches pane and updates active count on toggle
      dom.byId.get('tab-lobby-mutators').click();
      assert.equal(dom.byId.get('lobby-setup-pane').hidden, true);
      assert.equal(dom.byId.get('lobby-mutators-pane').hidden, false);
      assert.equal(dom.byId.get('tab-lobby-mutators').classList.contains('on'), true);
      assert.equal(getModeBrief('siege_protocol', { siegeConfig: { variant: 'holdout_15' } }).name, 'Siege Protocol');

      // Escape in solo setup returns to Main Menu instead of closing the dialog
      const dialog = dom.byId.get('skirmish-dialog');
      dialog.dispatchEvent({ type: 'keydown', key: 'Escape', target: dialog });
      assert.equal(dialog.open, true);
      assert.equal(dialogs.frontViewHost.currentView, 'menu');

      // Dialog cancel event in setup also returns to Main Menu
      dialogs.setFrontView('setup');
      dialog.dispatchEvent({ type: 'cancel', target: dialog });
      assert.equal(dialog.open, true);
      assert.equal(dialogs.frontViewHost.currentView, 'menu');
    } finally {
      dom.restore();
    }
  });
});
