import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getMapsForMode } from '../src/game/config.js';
import { DialogsController } from '../src/ui/dialogs.js';
import { FRONT_VIEWS, FrontViewHost, normalizeFrontView } from '../src/ui/frontViewHost.js';
import { FRONT_MENU_MODES, formatContinueState, getModeMenuMeta } from '../src/ui/frontMenu.js';
import { getModeBrief } from '../src/ui/lobbyModeBriefs.js';
import { saveSkirmishSetup } from '../src/ui/skirmishSetupStore.js';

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
      const event = {
        target: this,
        currentTarget: this,
        preventDefault() {},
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
      return true;
    },
    _listeners: listeners,
    click() {
      this.dispatchEvent({ type: 'click', target: this });
    },
    focus() {},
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
        if (sel.startsWith('[') && sel.endsWith(']')) {
          const attr = sel.slice(1, -1);
          const camel = attr.replace(/^data-/, '').replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          if (cur.dataset && cur.dataset[camel] !== undefined) return cur;
        } else if (sel.startsWith('.') && cur.classList?.contains(sel.slice(1))) {
          return cur;
        }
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
  if (sel === '[data-front-mode]') return Boolean(el.dataset?.frontMode);
  if (sel === '.fm-mr') return el.className?.split(/\s+/).includes('fm-mr') || el.classList.contains('fm-mr');
  if (sel === '[data-game-mode]') return Boolean(el.dataset?.gameMode);
  if (sel === '[role="tab"]') return el.getAttribute('role') === 'tab';
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
  return false;
}

function installMenuHarness() {
  const byId = new Map();
  const reg = (id, tag = 'div', cls = '') => {
    const el = createFakeElement(tag, id);
    if (cls) {
      el.className = cls;
      for (const c of cls.split(/\s+/).filter(Boolean)) el.classList.add(c);
    }
    byId.set(id, el);
    return el;
  };

  const skirmishDialog = reg('skirmish-dialog', 'dialog');
  skirmishDialog.dataset.frontView = 'menu';

  const frontMenu = reg('front-menu', 'section');
  const menuChrome = reg('front-menu-top-chrome');
  const historyBadge = reg('lobby-history-badge');
  const settingsBtn = reg('btn-lobby-settings', 'button');
  menuChrome.append(historyBadge, settingsBtn);

  const continueBox = reg('front-continue');
  continueBox.hidden = true;
  const btnResumeAutosave = reg('btn-resume-autosave', 'button');
  btnResumeAutosave.append(
    reg('front-continue-title', 'b'),
    reg('front-continue-sub', 'small'),
    reg('front-continue-time', 'span')
  );
  const btnDiscardAutosave = reg('btn-discard-autosave', 'button');
  continueBox.append(btnResumeAutosave, btnDiscardAutosave);

  const modeList = reg('front-mode-list');
  const btnMultiplayer = reg('btn-front-multiplayer', 'button', 'fm-mr');
  const brief = reg('front-brief', 'section');
  brief.append(
    reg('front-brief-kind', 'span'),
    reg('front-brief-name', 'h2'),
    reg('front-brief-tag', 'p'),
    reg('front-brief-players', 'span'),
    reg('front-brief-maps', 'span'),
    reg('front-brief-strip'),
    reg('front-brief-win', 'ul'),
    reg('front-brief-lose', 'ul'),
    reg('btn-front-match-setup', 'button'),
    reg('btn-front-host-online', 'button')
  );
  const btnFrontGuided = reg('btn-front-guided-skirmish', 'button');
  const btnLobbySaves = reg('btn-lobby-saves', 'button');
  const btnLobbyHelp = reg('btn-lobby-help', 'button');
  const btnFrontSettings = reg('btn-front-settings', 'button');
  frontMenu.append(
    menuChrome,
    continueBox,
    modeList,
    btnMultiplayer,
    brief,
    btnFrontGuided,
    btnLobbySaves,
    btnLobbyHelp,
    btnFrontSettings
  );

  const matchSetup = reg('match-setup');
  const setupChrome = reg('setup-top-chrome');
  const btnSetupBack = reg('btn-setup-back', 'button');
  const setupMpSlot = reg('setup-mp-bar-slot');
  const mpBar = reg('mp-bar', 'section');
  mpBar.hidden = true;
  const setupMpSdpSlot = reg('setup-mp-sdp-slot');
  const mpSdpDrawer = reg('mp-sdp-drawer');
  mpSdpDrawer.hidden = true;
  setupMpSdpSlot.appendChild(mpSdpDrawer);
  mpBar.appendChild(setupMpSdpSlot);
  setupMpSlot.appendChild(mpBar);
  const btnGuidedSkirmish = reg('btn-guided-skirmish', 'button');
  const btnResumeSkirmish = reg('btn-resume-skirmish', 'button');
  btnResumeSkirmish.hidden = true;
  const btnDeploySkirmish = reg('btn-deploy-skirmish', 'button');
  matchSetup.append(
    setupChrome,
    btnSetupBack,
    reg('lobby-subtitle', 'p'),
    reg('lobby-mode-tagline', 'p'),
    setupMpSlot,
    btnGuidedSkirmish,
    btnResumeSkirmish,
    btnDeploySkirmish
  );

  const frontMaps = reg('front-maps', 'section');
  frontMaps.hidden = true;
  frontMaps.append(reg('btn-maps-back', 'button'), reg('front-maps-top-chrome'));

  const frontMp = reg('front-multiplayer', 'section');
  frontMp.hidden = true;
  const mpCallsign = reg('mp-callsign', 'input');
  mpCallsign.value = 'Commander';
  const mpRoomInput = reg('mp-room-input', 'input');
  const btnMpJoin = reg('btn-mp-join', 'button');
  const frontMpSdpSlot = reg('front-mp-sdp-slot');
  frontMp.append(
    reg('btn-mp-back', 'button'),
    reg('front-mp-top-chrome'),
    mpCallsign,
    mpRoomInput,
    btnMpJoin,
    frontMpSdpSlot
  );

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
    mockLocalStorage,
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.localStorage = prevLocalStorage;
      globalThis.HTMLInputElement = prevHtmlInput;
      globalThis.HTMLDialogElement = prevHtmlDialog;
    },
  };
}

describe('Issue #288: View host, entry points and main menu', () => {
  test('index.html, tokens.css and lobbyModeBriefs.ts reflect #288 structure, rename and Base Conquest kind', () => {
    const html = read('index.html');
    const tokensCss = read('styles', 'hud', 'tokens.css');
    const entranceCss = read('styles', 'hud', 'lobbyEntrance.css');
    const frontCss = read('styles', 'hud', 'frontMenu.css');

    assert.match(tokensCss, /--gauntlet-accent:\s*#4d8dff;/);
    assert.ok(html.includes('id="front-menu"'));
    assert.ok(html.includes('id="match-setup"'));
    assert.ok(!html.includes('id="main-menu"'), '#main-menu renamed to #match-setup');
    assert.ok(!html.includes('id="lobby-mode-toggle"'), '#lobby-mode-toggle removed');
    assert.ok(!entranceCss.includes('#main-menu'), 'lobbyEntrance.css uses #match-setup');
    assert.ok(entranceCss.includes('#match-setup'));

    // One element per shared chrome ID
    for (const id of ['lobby-history-badge', 'btn-lobby-settings', 'btn-lobby-saves', 'btn-lobby-help', 'mp-bar']) {
      assert.equal(html.match(new RegExp(`id="${id}"`, 'g'))?.length, 1, `exactly one #${id}`);
    }

    // Guided Skirmish stays in #match-setup footer while menu has its own Guided button
    assert.ok(html.includes('id="btn-guided-skirmish"'));
    assert.ok(html.includes('id="btn-front-guided-skirmish"'));
    assert.ok(html.includes('Base Conquest:'));
    assert.ok(!html.includes('Classic RTS'));
    assert.equal(getModeBrief('skirmish').kind, 'Base Conquest');

    // Reduced-motion invariant in frontMenu.css
    const rmHead = '@media (prefers-reduced-motion: reduce) {';
    const rmStart = frontCss.indexOf(rmHead);
    assert.ok(rmStart >= 0, 'frontMenu.css defines prefers-reduced-motion block');
    assert.match(frontCss.slice(rmStart), /:where\(:root:not\(\[data-reduced-motion='false'\]\)\)/);
  });

  test('FrontViewHost displays one view at a time and moves shared chrome without duplicating IDs', () => {
    const dom = installMenuHarness();
    try {
      const dialog = dom.byId.get('skirmish-dialog');
      const host = new FrontViewHost(dialog);
      assert.equal(host.currentView, 'menu');
      assert.equal(normalizeFrontView('unknown'), 'menu');

      for (const view of FRONT_VIEWS) {
        host.showView(view);
        assert.equal(dialog.dataset.frontView, view);
        for (const other of FRONT_VIEWS) {
          assert.equal(host.views[other].hidden, other !== view, `${other} hidden when ${view} active`);
        }
        assert.equal(dom.byId.get('lobby-history-badge').parentNode, host.chromeSlots[view]);
        assert.equal(dom.byId.get('btn-lobby-settings').parentNode, host.chromeSlots[view]);
      }

      host.showView('multiplayer');
      assert.equal(dom.byId.get('mp-sdp-drawer').parentNode, dom.byId.get('front-mp-sdp-slot'));
      assert.equal(dom.byId.get('mp-bar').parentNode, dom.byId.get('setup-mp-bar-slot'));
      host.showView('setup');
      assert.equal(dom.byId.get('mp-sdp-drawer').parentNode, dom.byId.get('setup-mp-sdp-slot'));
      assert.equal(dom.byId.get('mp-bar').parentNode, dom.byId.get('setup-mp-bar-slot'));
    } finally {
      dom.restore();
    }
  });

  test('getModeMenuMeta derives player ranges, map counts and thumbnails from getMapsForMode', () => {
    for (const mode of FRONT_MENU_MODES) {
      const meta = getModeMenuMeta(mode);
      const maps = getMapsForMode(mode);
      const presetCount = maps.filter((m) => m.id !== 'procedural').length;
      assert.equal(meta.stripMaps.length, 3, `${mode} has 3 strip maps`);
      if (mode === 'siege_protocol') {
        assert.equal(meta.playerRange, '1-4P CO-OP');
        assert.equal(meta.mapsLine, `${presetCount} SURVIVAL MAPS + SKIRMISH MAPS`);
      } else if (mode === 'tactical_gauntlet') {
        assert.equal(meta.playerRange, '1-2P CO-OP');
        assert.equal(meta.mapsLine, `${presetCount} OPERATIONS`);
      } else if (mode === 'monolith_siege') {
        assert.equal(meta.playerRange, '2-6P · DEF vs ATK');
        assert.equal(meta.mapsLine, `${presetCount} MAPS + CUSTOM SEED`);
      } else {
        assert.equal(meta.playerRange, '2-6P');
        assert.equal(meta.mapsLine, `${presetCount} MAPS + CUSTOM SEED`);
      }
    }
  });

  test('Main menu hover previews Brief, click opens Setup, Host Online hosts mode, Multiplayer opens MP view', () => {
    const dom = installMenuHarness();
    try {
      const hosted = [];
      const deployed = [];
      const guided = [];
      let resumedAutosave = 0;
      let discardedAutosave = 0;

      const dialogs = new DialogsController({
        onDeploy: (cfg) => deployed.push(cfg),
        onGuidedSkirmish: (cfg) => guided.push(cfg),
        onHostMultiplayer: (callsign, cfg) => hosted.push({ callsign, cfg }),
        onResumeAutosave: () => {
          resumedAutosave++;
        },
        onDiscardAutosave: () => {
          discardedAutosave++;
        },
      });

      // Boot lands on Menu
      dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true });
      assert.equal(dialogs.frontViewHost.currentView, 'menu');
      assert.equal(dom.byId.get('front-continue').hidden, true);

      // Hovering a mode row updates Brief without switching lobbyState.gameMode yet
      const nomadRow = dom.byId.get('front-mode-list').children.find((b) => b.dataset.frontMode === 'nomadic_mcv');
      nomadRow.dispatchEvent({ type: 'pointerover', target: nomadRow });
      assert.equal(dom.byId.get('front-brief-name').textContent, 'NOMADIC PROTOCOL');
      assert.equal(dom.byId.get('front-brief-kind').textContent, 'MOBILE BASE SURVIVAL');
      assert.equal(dialogs.lobbyState.gameMode, 'skirmish');
      assert.ok(dom.byId.get('front-brief-win').children.length >= 2);
      assert.ok(dom.byId.get('front-brief-lose').children[0].title.length > 10);

      // Clicking MATCH SETUP opens Setup on the hovered mode
      dom.byId.get('btn-front-match-setup').click();
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs.lobbyState.gameMode, 'nomadic_mcv');

      // Back returns to Menu
      dom.byId.get('btn-setup-back').click();
      assert.equal(dialogs.frontViewHost.currentView, 'menu');

      // Clicking a mode row directly opens Setup on that mode
      const gauntletRow = dom.byId
        .get('front-mode-list')
        .children.find((b) => b.dataset.frontMode === 'tactical_gauntlet');
      gauntletRow.click();
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs.lobbyState.gameMode, 'tactical_gauntlet');
      assert.equal(dom.byId.get('btn-guided-skirmish').hidden, true);

      // Back to Menu, hover Doomsday and click HOST ONLINE
      dom.byId.get('btn-setup-back').click();
      const doomRow = dom.byId.get('front-mode-list').children.find((b) => b.dataset.frontMode === 'superweapon_race');
      doomRow.dispatchEvent({ type: 'focusin', target: doomRow });
      dom.byId.get('btn-front-host-online').click();
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs._lobbyMode, 'multiplayer');
      assert.equal(hosted.length, 1);
      assert.equal(hosted[0].cfg.gameMode, 'superweapon_race');

      // Back to Menu, click MULTIPLAYER row -> multiplayer view
      dom.byId.get('btn-setup-back').click();
      dom.byId.get('btn-front-multiplayer').click();
      assert.equal(dialogs.frontViewHost.currentView, 'multiplayer');
      assert.equal(dialogs._lobbyMode, 'multiplayer');
      assert.equal(dom.byId.get('front-multiplayer').hidden, false);
      assert.equal(dom.byId.get('mp-bar').hidden, true);
      dom.byId.get('btn-mp-back').click();
      assert.equal(dialogs.frontViewHost.currentView, 'menu');
      assert.equal(dialogs._lobbyMode, 'solo');

      // Continue: autosave resume & discard
      dialogs.setAutosaveInfo({
        mapId: 'rustbasin',
        mapName: 'Rustbasin Gulch',
        elapsedSec: 462,
        buildings: 5,
        units: 12,
      });
      assert.equal(dom.byId.get('front-continue').hidden, false);
      assert.equal(dom.byId.get('front-continue-title').textContent, 'CONTINUE');
      assert.equal(dom.byId.get('front-continue-time').textContent, '07:42');
      dom.byId.get('btn-resume-autosave').click();
      assert.equal(resumedAutosave, 1);
      dom.byId.get('btn-discard-autosave').click();
      assert.equal(discardedAutosave, 1);
      assert.equal(dom.byId.get('front-continue').hidden, true);

      // Guided Skirmish on menu switches back to Skirmish & closes with guided (forceFtue)
      dialogs._selectGameMode('siege_protocol');
      dom.byId.get('btn-front-guided-skirmish').click();
      assert.equal(guided.length, 1);
      assert.equal(guided[0].gameMode, 'skirmish');
      assert.equal(guided[0].forceFtue, true);

      // Guided Skirmish restores the saved Skirmish setup from skirmishSetupStore even after unlaunched Setup edits
      saveSkirmishSetup({
        version: 1,
        gameMode: 'skirmish',
        mapId: 'quadrant_megaplex',
        startingCredits: 3000,
        slots: [
          { isHuman: true, faction: 'chitin', allianceTeam: 1 },
          { isHuman: false, faction: 'glassbone', difficulty: 'hard', allianceTeam: 2 },
          { isHuman: false, faction: 'aurelia', difficulty: 'normal', allianceTeam: 3 },
          { isHuman: false, faction: 'rustborn', difficulty: 'normal', allianceTeam: 4 },
        ],
      });
      dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true });
      dialogs.setFrontView('setup');
      dialogs.lobbyState.mapId = 'rustbasin';
      dialogs.lobbyState.startingCredits = 1000;
      dialogs._selectGameMode('nomadic_mcv');
      dom.byId.get('btn-setup-back').click();
      dom.byId.get('btn-front-guided-skirmish').click();
      assert.equal(guided.length, 2);
      assert.equal(guided[1].gameMode, 'skirmish');
      assert.equal(guided[1].mapId, 'quadrant_megaplex');
      assert.equal(guided[1].startingCredits, 3000);
      assert.equal(guided[1].playerFaction, 'chitin');
      assert.equal(guided[1].forceFtue, true);

      // Returning to 'menu' refreshes Brief win routes (after mutator edits) and Continue card
      dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true });
      dialogs.frontMenu.setSelectedMode('skirmish');
      dialogs.setFrontView('setup');
      dialogs.lobbyState.mutators.relicVictory = false;
      dialogs.lobbyState.mutators.sacredVictory = false;
      dialogs._autosaveSummary = {
        mapId: 'quadrant_megaplex',
        mapName: 'Quadrant Megaplex',
        elapsedSec: 125,
        buildings: 4,
        units: 9,
      };
      dialogs.setFrontView('menu');
      const winLines = dom.byId.get('front-brief-win').children.map((li) => li.textContent);
      assert.equal(
        winLines.some((t) => t.startsWith('Relics for') || t.startsWith('3 Resonators for')),
        false
      );
      assert.equal(dom.byId.get('front-continue').hidden, false);
      assert.equal(dom.byId.get('front-continue-time').textContent, '02:05');
      dialogs._autosaveSummary = null;
      dialogs.skirmishDialog.close('');

      // Pause menu entry -> Menu with Continue reading RESUME BATTLE and btnResumeSkirmish visible
      dialogs.hasActiveMatch = true;
      dialogs.openSkirmish({ isPauseMenu: true, currentlyPaused: false });
      assert.equal(dialogs.frontViewHost.currentView, 'menu');
      assert.equal(dom.byId.get('btn-resume-skirmish').hidden, false);
      assert.equal(dom.byId.get('front-continue').hidden, false);
      assert.equal(dom.byId.get('front-continue-title').textContent, 'RESUME BATTLE');
      assert.equal(dom.byId.get('btn-discard-autosave').hidden, true);
      dom.byId.get('btn-resume-autosave').click();
      assert.equal(dom.byId.get('skirmish-dialog').open, false);

      // openMultiplayerJoin lands on Room setup ('setup' view) even if menu is already open
      dialogs.hasActiveMatch = false;
      dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true });
      assert.equal(dialogs.frontViewHost.currentView, 'menu');
      dialogs.openMultiplayerJoin('MALF-2880');
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs._lobbyMode, 'multiplayer');
      assert.equal(dom.byId.get('mp-room-input').value, 'MALF-2880');
    } finally {
      dom.restore();
    }
  });

  test('formatContinueState and entry points in main.ts & dialogs.ts match #288 table', () => {
    assert.equal(
      formatContinueState({ isPauseMenu: false, hasActiveMatch: false, autosaveSummary: null, autosaveNotice: null })
        .visible,
      false
    );
    const pause = formatContinueState({
      isPauseMenu: true,
      hasActiveMatch: true,
      autosaveSummary: { mapName: 'Old', elapsedSec: 30 },
      autosaveNotice: null,
      activeMode: 'monolith_siege',
      activeMapName: 'Monolith Citadel',
      activePlayers: 4,
    });
    assert.equal(pause.kind, 'resume_battle');
    assert.equal(pause.title, 'RESUME BATTLE');
    assert.equal(pause.canDiscard, false);

    const dialogsSrc = read('src', 'ui', 'dialogs.ts');
    assert.match(dialogsSrc, /rv === 'setup'\) \{\s*this\.openSkirmish\(\{ isPauseMenu: false, view: 'setup' \}\)/);
    assert.match(dialogsSrc, /openMultiplayerJoin[\s\S]*?view: 'setup'/);
  });
});
