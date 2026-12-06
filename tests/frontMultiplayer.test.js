import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DialogsController } from '../src/ui/dialogs.js';
import {
  FRONT_MP_MODE_FILTERS,
  FRONT_MP_QUICKMATCH_SIZES,
  FrontMultiplayerController,
  computeModeFilterCounts,
  filterOpenLobbiesByMode,
  formatLobbyAge,
  formatOpenLobbyRow,
  normalizeLobbyGameMode,
} from '../src/ui/frontMultiplayer.js';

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
      let defaultPrevented = false;
      const event = {
        target: this,
        currentTarget: this,
        get defaultPrevented() {
          return defaultPrevented;
        },
        preventDefault() {
          defaultPrevented = true;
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
      return !defaultPrevented;
    },
    _listeners: listeners,
    click() {
      this.dispatchEvent({ type: 'click', target: this });
    },
    focus() {
      el._focused = true;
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
  const attrVal = sel.match(/^\[data-([a-z-]+)="([^"]+)"\]$/);
  if (attrVal) {
    const camel = attrVal[1].replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
    return el.dataset?.[camel] === attrVal[2];
  }
  if (sel === '[data-front-mode]') return Boolean(el.dataset?.frontMode);
  if (sel === '[data-qm-size]') return el.dataset?.qmSize !== undefined;
  if (sel === '[data-mode-filter]') return Boolean(el.dataset?.modeFilter);
  if (sel === '.fm-mr') return el.className?.split(/\s+/).includes('fm-mr') || el.classList.contains('fm-mr');
  if (sel === '[data-game-mode]') return Boolean(el.dataset?.gameMode);
  if (sel === '[role="tab"]') return el.getAttribute('role') === 'tab';
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  if (sel.startsWith('.'))
    return el.classList.contains(sel.slice(1)) || el.className?.split(/\s+/).includes(sel.slice(1));
  return false;
}

function installMultiplayerHarness() {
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
  menuChrome.append(reg('lobby-history-badge'), reg('btn-lobby-settings', 'button'));
  const continueBox = reg('front-continue');
  continueBox.hidden = true;
  continueBox.append(reg('btn-resume-autosave', 'button'), reg('btn-discard-autosave', 'button'));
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
  frontMenu.append(menuChrome, continueBox, modeList, btnMultiplayer, brief);

  const matchSetup = reg('match-setup');
  const setupChrome = reg('setup-top-chrome');
  const setupMpSlot = reg('setup-mp-bar-slot');
  const mpBar = reg('mp-bar', 'section');
  mpBar.hidden = true;
  const mpLiveBar = reg('mp-live-bar');
  mpLiveBar.hidden = true;
  const setupMpSdpSlot = reg('setup-mp-sdp-slot');
  const mpSdpDrawer = reg('mp-sdp-drawer');
  mpSdpDrawer.hidden = true;
  mpSdpDrawer.append(
    reg('btn-mp-manual-offer', 'button'),
    reg('mp-manual-offer-out', 'textarea'),
    reg('btn-mp-manual-accept', 'button'),
    reg('mp-manual-offer-in', 'textarea'),
    reg('mp-manual-answer-out', 'textarea'),
    reg('btn-mp-manual-complete', 'button'),
    reg('mp-manual-answer-in', 'textarea')
  );
  setupMpSdpSlot.appendChild(mpSdpDrawer);
  mpBar.append(mpLiveBar, setupMpSdpSlot);
  setupMpSlot.appendChild(mpBar);
  matchSetup.append(
    setupChrome,
    reg('btn-setup-back', 'button'),
    reg('lobby-subtitle', 'p'),
    reg('lobby-mode-tagline', 'p'),
    setupMpSlot,
    reg('btn-guided-skirmish', 'button'),
    reg('btn-resume-skirmish', 'button'),
    reg('btn-deploy-skirmish', 'button')
  );

  const frontMaps = reg('front-maps', 'section');
  frontMaps.hidden = true;
  frontMaps.append(reg('btn-maps-back', 'button'), reg('front-maps-top-chrome'));

  const frontMp = reg('front-multiplayer', 'section');
  frontMp.hidden = true;
  const mpCallsign = reg('mp-callsign', 'input');
  mpCallsign.value = 'VANTA-7';
  const mpQmSize = reg('mp-qm-size');
  const btnQuickMatch = reg('btn-mp-quickmatch', 'button');
  const btnHost = reg('btn-mp-host', 'button');
  const mpRoomInput = reg('mp-room-input', 'input');
  const btnJoin = reg('btn-mp-join', 'button');
  const btnSdpToggle = reg('btn-mp-sdp-toggle', 'button');
  const frontMpSdpSlot = reg('front-mp-sdp-slot');
  const openLobbiesPanel = reg('mp-open-lobbies', 'section');
  const openLobbiesCount = reg('mp-open-lobbies-count', 'span');
  const modeFilters = reg('mp-lobby-mode-filters');
  const btnRefresh = reg('btn-mp-refresh-lobbies', 'button');
  const openLobbiesList = reg('mp-open-lobbies-list');
  openLobbiesPanel.append(openLobbiesCount, modeFilters, btnRefresh, openLobbiesList);
  frontMp.append(
    reg('btn-mp-back', 'button'),
    reg('front-mp-top-chrome'),
    mpCallsign,
    mpQmSize,
    btnQuickMatch,
    btnHost,
    mpRoomInput,
    btnJoin,
    btnSdpToggle,
    frontMpSdpSlot,
    openLobbiesPanel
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
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.localStorage = prevLocalStorage;
      globalThis.HTMLInputElement = prevHtmlInput;
      globalThis.HTMLDialogElement = prevHtmlDialog;
    },
  };
}

describe('Issue #285: Multiplayer view and open lobbies by mode', () => {
  test('index.html, multiplayer.css and dialogs.ts implement #front-multiplayer, remove #mp-offline-card, and gate reduced motion', () => {
    const html = read('index.html');
    const hudCss = read('styles', 'hud.css');
    const mpCss = read('styles', 'hud', 'multiplayer.css');
    const dialogsTs = read('src', 'ui', 'dialogs.ts');

    assert.ok(hudCss.includes("@import './hud/multiplayer.css';"));
    assert.ok(!html.includes('id="mp-offline-card"'), '#mp-offline-card removed from index.html');
    assert.ok(!dialogsTs.includes('mpOfflineCard'), 'mpOfflineCard removed from dialogs.ts');
    assert.ok(!html.includes('id="front-mp-bar-slot"'), 'interim #front-mp-bar-slot replaced by #front-multiplayer');

    // Every multiplayer element ID is unique in index.html
    for (const id of [
      'front-multiplayer',
      'btn-mp-back',
      'front-mp-top-chrome',
      'mp-callsign',
      'mp-qm-size',
      'btn-mp-quickmatch',
      'btn-mp-host',
      'mp-room-input',
      'btn-mp-join',
      'btn-mp-sdp-toggle',
      'front-mp-sdp-slot',
      'mp-open-lobbies',
      'mp-open-lobbies-count',
      'mp-lobby-mode-filters',
      'btn-mp-refresh-lobbies',
      'mp-open-lobbies-list',
      'mp-bar',
      'mp-live-bar',
      'setup-mp-sdp-slot',
      'mp-sdp-drawer',
    ]) {
      assert.equal(html.match(new RegExp(`id="${id}"`, 'g'))?.length, 1, `exactly one #${id}`);
    }

    // Left and right panels are inside #front-multiplayer and #mp-bar remains in #setup-mp-bar-slot
    const setupStart = html.indexOf('id="match-setup"');
    const mpStart = html.indexOf('id="front-multiplayer"');
    assert.ok(setupStart > 0 && mpStart > setupStart);
    assert.ok(html.indexOf('id="mp-bar"') > setupStart && html.indexOf('id="mp-bar"') < mpStart);
    assert.ok(html.indexOf('id="mp-open-lobbies"') > mpStart);
    assert.ok(html.indexOf('id="mp-callsign"') > mpStart);

    // Reduced-motion gate in multiplayer.css
    const rmHead = '@media (prefers-reduced-motion: reduce) {';
    const rmStart = mpCss.indexOf(rmHead);
    assert.ok(rmStart >= 0, 'multiplayer.css defines prefers-reduced-motion block');
    assert.match(mpCss.slice(rmStart), /:where\(:root:not\(\[data-reduced-motion='false'\]\)\)/);
  });

  test('Mode normalization, filtering, chip counts, and age formatting default missing rooms to Skirmish', () => {
    assert.equal(normalizeLobbyGameMode(undefined), 'skirmish');
    assert.equal(normalizeLobbyGameMode(''), 'skirmish');
    assert.equal(normalizeLobbyGameMode('unknown_mode'), 'skirmish');
    assert.equal(normalizeLobbyGameMode('monolith_siege'), 'monolith_siege');

    const rooms = [
      { code: 'MALF-A111', hostName: 'Alpha', mapId: 'rustbasin', players: 1, maxPlayers: 2 }, // no gameMode -> skirmish
      {
        code: 'MALF-B222',
        hostName: 'Bravo',
        gameMode: 'siege_protocol',
        mapId: 'bastion_caldera',
        players: 2,
        maxPlayers: 4,
      },
      {
        code: 'MALF-C333',
        hostName: 'Charlie',
        gameMode: 'monolith_siege',
        mapId: 'monolith_citadel',
        players: 3,
        maxPlayers: 4,
      },
      {
        code: 'MALF-D444',
        hostName: 'Delta',
        gameMode: 'skirmish',
        mapId: 'six_sector_ring',
        players: 4,
        maxPlayers: 6,
      },
    ];

    assert.equal(filterOpenLobbiesByMode(rooms, 'all').length, 4);
    assert.deepEqual(
      filterOpenLobbiesByMode(rooms, 'skirmish').map((r) => r.code),
      ['MALF-A111', 'MALF-D444']
    );
    assert.deepEqual(
      filterOpenLobbiesByMode(rooms, 'siege_protocol').map((r) => r.code),
      ['MALF-B222']
    );
    assert.deepEqual(filterOpenLobbiesByMode(rooms, 'tactical_gauntlet'), []);

    const counts = computeModeFilterCounts(rooms);
    assert.equal(counts.all, 4);
    assert.equal(counts.skirmish, 2);
    assert.equal(counts.siege_protocol, 1);
    assert.equal(counts.monolith_siege, 1);
    assert.equal(counts.superweapon_race, 0);

    const now = 1_700_000_000_000;
    assert.equal(formatLobbyAge({ ageSec: 25 }, now), '<1M');
    assert.equal(formatLobbyAge({ createdAt: now - 185_000 }, now), '3M');
    assert.equal(formatLobbyAge({ createdAt: now - 7_200_000 }, now), '2H');
    assert.equal(formatLobbyAge({}, now), '—');

    const row = formatOpenLobbyRow(
      {
        code: 'MALF-A111',
        hostName: 'Alpha',
        mapId: 'rustbasin',
        players: 1,
        maxPlayers: 2,
        createdAt: now - 120_000,
      },
      now
    );
    assert.equal(row.mode, 'skirmish');
    assert.equal(row.modeName, 'Skirmish');
    assert.equal(row.mapName, 'Rustbasin Gulch');
    assert.equal(row.slotsText, '1/2');
    assert.equal(row.fillPct, 50);
    assert.equal(row.ageText, '2M');
  });

  test('FrontMultiplayerController renders size controls, 7 mode chips, filters rooms, and wires actions', async () => {
    const dom = installMultiplayerHarness();
    try {
      const actions = [];
      const mp = new FrontMultiplayerController({
        onBack: () => actions.push({ type: 'back' }),
        onQuickMatch: async (callsign, desiredPlayers) => actions.push({ type: 'qm', callsign, desiredPlayers }),
        onHostPrivate: (callsign) => actions.push({ type: 'host', callsign }),
        onJoinByCode: (code, callsign) => actions.push({ type: 'join', code, callsign }),
        onRefreshLobbies: () => actions.push({ type: 'refresh' }),
        onToggleManualLink: () => actions.push({ type: 'sdp' }),
      });

      // Quick match size segmented buttons
      const sizeButtons = dom.byId.get('mp-qm-size').querySelectorAll('[data-qm-size]');
      assert.equal(sizeButtons.length, FRONT_MP_QUICKMATCH_SIZES.length);
      assert.equal(mp.getQuickMatchSize(), 0);
      sizeButtons.find((b) => b.dataset.qmSize === '4').click();
      assert.equal(mp.getQuickMatchSize(), 4);
      assert.equal(sizeButtons.find((b) => b.dataset.qmSize === '4').getAttribute('aria-pressed'), 'true');
      assert.equal(sizeButtons.find((b) => b.dataset.qmSize === '0').getAttribute('aria-pressed'), 'false');

      await dom.byId.get('btn-mp-quickmatch').click();
      assert.deepEqual(actions.pop(), { type: 'qm', callsign: 'VANTA-7', desiredPlayers: 4 });

      dom.byId.get('btn-mp-host').click();
      assert.deepEqual(actions.pop(), { type: 'host', callsign: 'VANTA-7' });

      dom.byId.get('mp-room-input').value = ' malf-8842 ';
      dom.byId.get('btn-mp-join').click();
      assert.deepEqual(actions.pop(), { type: 'join', code: 'MALF-8842', callsign: 'VANTA-7' });

      dom.byId.get('btn-mp-refresh-lobbies').click();
      assert.deepEqual(actions.pop(), { type: 'refresh' });

      dom.byId.get('btn-mp-sdp-toggle').click();
      assert.deepEqual(actions.pop(), { type: 'sdp' });

      // Mode filter chips (ALL + 6 modes)
      const chips = dom.byId.get('mp-lobby-mode-filters').querySelectorAll('[data-mode-filter]');
      assert.equal(chips.length, FRONT_MP_MODE_FILTERS.length);
      assert.equal(chips.length, 7);

      const now = 1_700_000_000_000;
      mp.renderOpenLobbies(
        [
          {
            code: 'MALF-SK01',
            hostName: 'Kestrel',
            mapId: 'six_sector_ring',
            players: 4,
            maxPlayers: 6,
            createdAt: now - 60_000,
          },
          {
            code: 'MALF-SG02',
            hostName: 'Halcyon',
            gameMode: 'siege_protocol',
            mapId: 'bastion_caldera',
            players: 2,
            maxPlayers: 4,
            createdAt: now - 180_000,
          },
          {
            code: 'MALF-DM03',
            hostName: 'Orbweaver',
            gameMode: 'superweapon_race',
            mapId: 'neon_undercity',
            players: 1,
            maxPlayers: 4,
            createdAt: now - 20_000,
          },
        ],
        { nowMs: now }
      );

      assert.equal(dom.byId.get('mp-open-lobbies-count').textContent, '3');
      assert.equal(dom.byId.get('mp-open-lobbies-list').children.length, 3);

      // Filter by Skirmish -> includes legacy room missing gameMode
      chips.find((c) => c.dataset.modeFilter === 'skirmish').click();
      assert.equal(dom.byId.get('mp-open-lobbies-list').children.length, 1);
      assert.equal(dom.byId.get('mp-open-lobbies-list').children[0].dataset.roomCode, 'MALF-SK01');
      // Join button inside the filtered row
      const joinRowBtn = dom.byId.get('mp-open-lobbies-list').children[0].querySelector('.mp-row-join');
      joinRowBtn.click();
      assert.deepEqual(actions.pop(), { type: 'join', code: 'MALF-SK01', callsign: 'VANTA-7' });

      // Filter by Nomadic -> empty state message
      chips.find((c) => c.dataset.modeFilter === 'nomadic_mcv').click();
      assert.equal(dom.byId.get('mp-open-lobbies-list').children.length, 1);
      assert.equal(dom.byId.get('mp-open-lobbies-list').children[0].textContent, 'NO OPEN LOBBIES FOR THIS MODE');

      // Escape & Back
      dom.byId.get('front-multiplayer').dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.deepEqual(actions.pop(), { type: 'back' });
      dom.byId.get('btn-mp-back').click();
      assert.deepEqual(actions.pop(), { type: 'back' });
    } finally {
      dom.restore();
    }
  });

  test('DialogsController integrates #front-multiplayer: uses chosen mode, shares #mp-sdp-drawer, handles Escape, and hides #mp-bar offline', async () => {
    const dom = installMultiplayerHarness();
    try {
      const quickMatches = [];
      const hosts = [];
      const joins = [];
      let refreshes = 0;

      const dialogs = new DialogsController({
        onQuickMatch: (callsign, desiredPlayers, lobbyCfg) => {
          quickMatches.push({ callsign, desiredPlayers, lobbyCfg });
        },
        onHostMultiplayer: (callsign, lobbyCfg) => {
          hosts.push({ callsign, lobbyCfg });
        },
        onJoinMultiplayer: (code, callsign) => {
          joins.push({ code, callsign });
        },
        onRefreshOpenLobbies: () => {
          refreshes++;
        },
      });

      dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true });

      // Default mode is Skirmish -> open Multiplayer -> Quick Match & Host use Skirmish
      dom.byId.get('btn-front-multiplayer').click();
      assert.equal(dialogs.frontViewHost.currentView, 'multiplayer');
      assert.equal(dom.byId.get('front-multiplayer').hidden, false);
      assert.equal(dom.byId.get('mp-bar').hidden, true);
      assert.equal(dom.byId.get('mp-sdp-drawer').parentNode, dom.byId.get('front-mp-sdp-slot'));
      assert.ok(refreshes >= 1, 'opening multiplayer refreshes open lobbies');

      dom.byId.get('btn-mp-quickmatch').click();
      await new Promise((r) => setTimeout(r, 0));
      assert.equal(quickMatches[0].lobbyCfg.gameMode, 'skirmish');

      // Open Manual Link drawer in multiplayer view, then switch to setup -> same element moves cleanly
      dom.byId.get('btn-mp-sdp-toggle').click();
      assert.equal(dom.byId.get('mp-sdp-drawer').hidden, false);
      assert.equal(dom.byId.get('btn-mp-sdp-toggle').getAttribute('aria-expanded'), 'true');

      // Escape in multiplayer view returns to Main Menu (without closing #skirmish-dialog)
      dom.byId.get('skirmish-dialog').dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(dialogs.skirmishDialog.open, true);
      assert.equal(dialogs.frontViewHost.currentView, 'menu');
      assert.equal(dialogs._lobbyMode, 'solo');

      // Choose Siege Protocol on main menu -> back to menu -> Multiplayer -> Quick Match & Host use Siege Protocol
      const siegeRow = dom.byId.get('front-mode-list').children.find((b) => b.dataset.frontMode === 'siege_protocol');
      siegeRow.click();
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      dom.byId.get('btn-setup-back').click();
      dom.byId.get('btn-front-multiplayer').click();

      dom.byId.get('mp-qm-size').querySelector('[data-qm-size="3"]').click();
      dom.byId.get('btn-mp-quickmatch').click();
      await new Promise((r) => setTimeout(r, 0));
      assert.equal(quickMatches[1].desiredPlayers, 3);
      assert.equal(quickMatches[1].lobbyCfg.gameMode, 'siege_protocol');

      dom.byId.get('btn-mp-host').click();
      assert.equal(hosts[0].lobbyCfg.gameMode, 'siege_protocol');

      // Joining/hosting enters setup with #mp-bar + #mp-live-bar visible and #mp-sdp-drawer moved to #setup-mp-sdp-slot
      dialogs.syncMultiplayerState({
        role: 'host',
        roomCode: 'MALF-9988',
        gameMode: 'siege_protocol',
        slots: [
          { slotIndex: 0, type: 'human', name: 'VANTA-7', faction: 'ironbloom', allianceTeam: 1 },
          { slotIndex: 1, type: 'open', faction: 'glassbone', allianceTeam: 1 },
        ],
      });
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dom.byId.get('mp-bar').hidden, false);
      assert.equal(dom.byId.get('mp-live-bar').hidden, false);
      assert.equal(dom.byId.get('mp-sdp-drawer').parentNode, dom.byId.get('setup-mp-sdp-slot'));

      // Leaving room returns to multiplayer view and hides #mp-bar again
      dialogs.syncMultiplayerState({ role: 'offline', roomCode: '', slots: [] });
      assert.equal(dialogs.frontViewHost.currentView, 'multiplayer');
      assert.equal(dom.byId.get('mp-bar').hidden, true);
      assert.equal(dom.byId.get('mp-sdp-drawer').parentNode, dom.byId.get('front-mp-sdp-slot'));
    } finally {
      dom.restore();
    }
  });
});
