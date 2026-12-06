import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getMapsForMode } from '../src/game/config.js';
import { DialogsController } from '../src/ui/dialogs.js';
import { FRONT_MENU_MODES } from '../src/ui/frontMenu.js';
import { getModeMapPool } from '../src/ui/frontMapBrowser.js';
import { EXPANSION_MUTATOR_DEFAULTS, ExpansionHud } from '../src/ui/expansionHud.js';

const rootDir = path.resolve(import.meta.dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(rootDir, ...parts), 'utf8');

function extractMediaBlock(css, mediaHeader) {
  const idx = css.indexOf(mediaHeader);
  assert.ok(idx >= 0, `expected media block "${mediaHeader}"`);
  const braceStart = css.indexOf('{', idx);
  let depth = 1;
  let i = braceStart + 1;
  while (i < css.length && depth > 0) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') depth--;
    i++;
  }
  return css.slice(braceStart + 1, i - 1);
}

function splitTopLevelSelectors(sel) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of sel) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function makeFakeElement(tag = 'div', id = '') {
  const listeners = new Map();
  const classes = new Set();
  const attrs = new Map();
  const styles = new Map();
  const el = {
    tagName: String(tag).toUpperCase(),
    id,
    type: '',
    value: '',
    checked: false,
    hidden: false,
    disabled: false,
    open: false,
    returnValue: '',
    tabIndex: 0,
    width: 340,
    height: 340,
    scrollTop: 0,
    scrollHeight: 100,
    isConnected: true,
    parentNode: null,
    parentElement: null,
    children: [],
    dataset: {},
    style: {
      setProperty(k, v) {
        styles.set(k, String(v));
      },
      getPropertyValue(k) {
        return styles.get(k) || '';
      },
      removeProperty(k) {
        styles.delete(k);
      },
    },
    classList: {
      add(...c) {
        for (const x of c) if (x) classes.add(x);
        el._syncClassName();
      },
      remove(...c) {
        for (const x of c) classes.delete(x);
        el._syncClassName();
      },
      toggle(c, force) {
        const next = force === undefined ? !classes.has(c) : Boolean(force);
        if (next) classes.add(c);
        else classes.delete(c);
        el._syncClassName();
        return next;
      },
      contains(c) {
        return classes.has(c);
      },
    },
    _className: '',
    _syncClassName() {
      this._className = [...classes].join(' ');
    },
    get className() {
      return this._className;
    },
    set className(v) {
      classes.clear();
      for (const c of String(v || '').split(/\s+/)) if (c) classes.add(c);
      this._syncClassName();
    },
    _textContent: '',
    get textContent() {
      if (this.children.length > 0 && !this._textContent) {
        return this.children.map((c) => c.textContent || '').join('');
      }
      return this._textContent;
    },
    set textContent(v) {
      this._textContent = String(v ?? '');
      this.children.length = 0;
    },
    innerHTML: '',
    title: '',
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === 'type') this.type = String(v);
      if (k === 'tabindex') this.tabIndex = Number(v);
      if (k === 'hidden') this.hidden = true;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = String(v);
      }
    },
    getAttribute(k) {
      if (attrs.has(k)) return attrs.get(k);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        return camel in this.dataset ? this.dataset[camel] : null;
      }
      return null;
    },
    hasAttribute(k) {
      return attrs.has(k);
    },
    removeAttribute(k) {
      attrs.delete(k);
      if (k === 'hidden') this.hidden = false;
    },
    appendChild(child) {
      if (!child || typeof child === 'string') return child;
      if (child.parentNode && Array.isArray(child.parentNode.children)) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      child.parentElement = this;
      this.children.push(child);
      return child;
    },
    append(...nodes) {
      for (const n of nodes) {
        if (n && typeof n !== 'string') this.appendChild(n);
      }
    },
    replaceChildren(...nodes) {
      for (const c of this.children) {
        c.parentNode = null;
        c.parentElement = null;
      }
      this.children = [];
      this._textContent = '';
      this.append(...nodes);
    },
    remove() {
      if (this.parentNode && Array.isArray(this.parentNode.children)) {
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
      }
      this.parentNode = null;
      this.parentElement = null;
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
    _listeners: listeners,
    dispatchEvent(ev) {
      let stopped = false;
      const evt = Object.assign(
        {
          target: this,
          currentTarget: this,
          defaultPrevented: false,
          preventDefault() {
            this.defaultPrevented = true;
          },
          stopPropagation() {
            stopped = true;
          },
        },
        ev
      );
      let cur = this;
      while (cur && !stopped) {
        evt.currentTarget = cur;
        for (const fn of cur._listeners?.get(evt.type) || []) fn(evt);
        cur = cur.parentNode;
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
    blur() {
      if (globalThis.document?.activeElement === this) globalThis.document.activeElement = null;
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
        if (matchesSimple(cur, sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const parts = sel
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (parts.some((p) => matchesSimple(ch, p))) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
    getBoundingClientRect: () => ({ width: 1280, height: 720, top: 0, left: 0, right: 1280, bottom: 720 }),
    getContext: () => null,
  };
  return el;
}

function matchesSimple(el, sel) {
  const s = sel.trim();
  if (!s) return false;
  // Support compound simple selectors like `.mutator-seg-btn.active[data-mutator="caches"]` or `tag.cls[attr]`
  let rest = s;
  const tagMatch = rest.match(/^([a-zA-Z][\w-]*)/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[1].toUpperCase()) return false;
    rest = rest.slice(tagMatch[1].length);
  }
  while (rest.length > 0) {
    if (rest.startsWith('#')) {
      const m = rest.match(/^#([\w-]+)/);
      if (!m || el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('.')) {
      const m = rest.match(/^\.([\w-]+)/);
      if (!m || !el.classList.contains(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('[')) {
      const m = rest.match(/^\[([^\]]+)\]/);
      if (!m) return false;
      const inner = m[1];
      const eq = inner.indexOf('=');
      if (eq === -1) {
        if (el.getAttribute(inner) === null) return false;
      } else {
        const k = inner.slice(0, eq);
        const v = inner.slice(eq + 1).replace(/^['"]|['"]$/g, '');
        if (el.getAttribute(k) !== v) return false;
      }
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }
  return true;
}

function installFrontEndHarness() {
  const byId = new Map();
  const reg = (id, tag = 'div', cls = '', attrs = {}) => {
    const el = makeFakeElement(tag, id);
    if (cls) el.className = cls;
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    if (id) byId.set(id, el);
    return el;
  };

  const skirmishDialog = reg('skirmish-dialog', 'dialog');
  skirmishDialog.dataset.frontView = 'menu';

  // #front-menu
  const frontMenu = reg('front-menu', 'section', 'front-menu');
  const frontMenuChrome = reg('front-menu-top-chrome', 'div', 'fm-tr front-top-chrome');
  const historyBadge = reg('lobby-history-badge');
  const settingsBtn = reg('btn-lobby-settings', 'button');
  frontMenuChrome.append(historyBadge, settingsBtn);

  const navMl = reg('', 'nav', 'fm-ml');
  const continueBox = reg('front-continue', 'div', 'fm-cont');
  continueBox.hidden = true;
  const btnResumeAutosave = reg('btn-resume-autosave', 'button', 'fm-cgo');
  btnResumeAutosave.append(
    reg('front-continue-title', 'b'),
    reg('front-continue-sub', 'small'),
    reg('front-continue-time', 'span')
  );
  const btnDiscardAutosave = reg('btn-discard-autosave', 'button', 'fm-cclose');
  continueBox.append(btnResumeAutosave, btnDiscardAutosave);

  const modeList = reg('front-mode-list', 'div', 'fm-modes');
  const btnFrontMultiplayer = reg('btn-front-multiplayer', 'button', 'fm-mr fm-mp');
  navMl.append(continueBox, modeList, btnFrontMultiplayer);

  const frontBrief = reg('front-brief', 'section', 'pl fm-brief');
  const btnMatchSetup = reg('btn-front-match-setup', 'button', 'bt pr dep');
  const btnHostOnline = reg('btn-front-host-online', 'button', 'bt dep');
  frontBrief.append(
    reg('front-brief-kind', 'span'),
    reg('front-brief-name', 'h2'),
    reg('front-brief-tag', 'p'),
    reg('front-brief-players', 'span'),
    reg('front-brief-maps', 'span'),
    reg('front-brief-strip', 'div'),
    reg('front-brief-win', 'ul'),
    reg('front-brief-lose', 'ul'),
    btnMatchSetup,
    btnHostOnline
  );
  const btnFrontGuided = reg('btn-front-guided-skirmish', 'button', 'bt');
  const btnLobbySaves = reg('btn-lobby-saves', 'button', 'bt');
  const btnLobbyHelp = reg('btn-lobby-help', 'button', 'bt');
  const btnFrontSettings = reg('btn-front-settings', 'button', 'bt');
  frontMenu.append(frontMenuChrome, navMl, btnFrontGuided, btnLobbySaves, btnLobbyHelp, btnFrontSettings, frontBrief);

  // #match-setup
  const matchSetup = reg('match-setup', 'div', 'front-setup');
  matchSetup.hidden = true;
  const setupHeader = reg('', 'header', 'fs-tb');
  const btnSetupBack = reg('btn-setup-back', 'button', 'fs-bk');
  const modeToggle = reg('lobby-gamemode-toggle', 'nav', 'fs-mtabs lobby-gamemode-toggle', { role: 'tablist' });
  for (const [id, mode, sel] of [
    ['btn-gamemode-skirmish', 'skirmish', true],
    ['btn-gamemode-siege', 'siege_protocol', false],
    ['btn-gamemode-monolith', 'monolith_siege', false],
    ['btn-gamemode-doomsday', 'superweapon_race', false],
    ['btn-gamemode-nomadic', 'nomadic_mcv', false],
    ['btn-gamemode-gauntlet', 'tactical_gauntlet', false],
  ]) {
    modeToggle.appendChild(
      reg(id, 'button', `fs-mtab${sel ? ' on' : ''}`, {
        role: 'tab',
        'data-game-mode': mode,
        'aria-selected': String(sel),
        tabindex: sel ? '0' : '-1',
      })
    );
  }
  const setupTopChrome = reg('setup-top-chrome', 'div', 'front-top-chrome');
  setupHeader.append(btnSetupBack, modeToggle, setupTopChrome);

  const form = reg('skirmish-form', 'form', 'fs-form');
  const setupMpBarSlot = reg('setup-mp-bar-slot');
  const mpBar = reg('mp-bar', 'section', 'mp-bar');
  mpBar.hidden = true;
  const mpLiveBar = reg('mp-live-bar', 'div', 'mp-row mp-rb');
  mpLiveBar.hidden = true;
  const mpRoomCodeBadge = reg('mp-room-code-badge', 'button', 'mp-room-badge nm');
  const mpRoomCodeLbl = reg('', 'span', 'mp-btn-label');
  mpRoomCodeBadge.appendChild(mpRoomCodeLbl);
  const btnMpCopyCode = reg('btn-mp-copy-code', 'button', 'bt mp-mini-btn');
  const btnMpCopyLink = reg('btn-mp-copy-link', 'button', 'bt mp-mini-btn');
  const mpStatusPill = reg('mp-status-pill', 'span', 'mp-pill');
  const mpSnapBadge = reg('mp-snap-badge', 'span', 'mp-pill');
  mpSnapBadge.hidden = true;
  const mpBarDivider = reg('mp-bar-divider', 'span', 'mp-vr');
  mpBarDivider.hidden = true;
  const mpPublicGroup = reg('mp-public-group', 'div', 'seg mp-rb-seg', { role: 'group' });
  mpPublicGroup.hidden = true;
  const btnMpPublic = reg('btn-mp-public-toggle', 'button', 'bt mp-public-toggle', {
    'aria-pressed': 'false',
    tabindex: '-1',
  });
  const btnMpPrivate = reg('btn-mp-private-toggle', 'button', 'bt on', { 'aria-pressed': 'true', tabindex: '0' });
  mpPublicGroup.append(btnMpPublic, btnMpPrivate);
  const mpSpecLabel = reg('mp-spectator-host-label', 'span', 'fs-rl3');
  mpSpecLabel.hidden = true;
  const btnMpSpec = reg('btn-mp-spectator-host', 'button', 'mp-sw', { role: 'switch', 'aria-checked': 'false' });
  btnMpSpec.hidden = true;
  const btnMpSdpLive = reg('btn-mp-sdp-toggle-live', 'button', 'bt mp-manual-btn', { 'aria-expanded': 'false' });
  const btnMpLeave = reg('btn-mp-leave', 'button', 'bt dg');
  mpLiveBar.append(
    mpRoomCodeBadge,
    btnMpCopyCode,
    btnMpCopyLink,
    mpStatusPill,
    mpSnapBadge,
    mpBarDivider,
    mpPublicGroup,
    mpSpecLabel,
    btnMpSpec,
    btnMpSdpLive,
    btnMpLeave
  );
  const callsignDock = reg('mp-callsign-live-dock');
  callsignDock.hidden = true;
  const callsignLive = reg('mp-callsign-live', 'input', 'fc-cin');
  callsignLive.value = 'Commander';
  callsignDock.appendChild(callsignLive);
  const setupSdpSlot = reg('setup-mp-sdp-slot');
  const mpSdpDrawer = reg('mp-sdp-drawer', 'div', 'mp-sdp-drawer');
  mpSdpDrawer.hidden = true;
  const manualOfferOut = reg('mp-manual-offer-out', 'textarea', 'mp-sdp-text');
  const manualOfferIn = reg('mp-manual-offer-in', 'textarea', 'mp-sdp-text');
  const manualAnswerOut = reg('mp-manual-answer-out', 'textarea', 'mp-sdp-text');
  const manualAnswerIn = reg('mp-manual-answer-in', 'textarea', 'mp-sdp-text');
  mpSdpDrawer.append(
    reg('btn-mp-manual-offer', 'button', 'bt'),
    manualOfferOut,
    reg('btn-mp-manual-accept', 'button', 'bt'),
    manualOfferIn,
    manualAnswerOut,
    reg('btn-mp-manual-complete', 'button', 'bt'),
    manualAnswerIn
  );
  setupSdpSlot.appendChild(mpSdpDrawer);
  mpBar.append(mpLiveBar, callsignDock, setupSdpSlot);
  setupMpBarSlot.appendChild(mpBar);

  const modeBrief = reg('lobby-mode-brief', 'section', 'fs-hdr');
  modeBrief.append(
    reg('lobby-subtitle', 'h1'),
    reg('lobby-mode-kind', 'span'),
    reg('lobby-mode-tagline', 'p'),
    reg('lobby-mode-brief-win', 'div'),
    reg('lobby-mode-brief-lose', 'div')
  );

  // Battlefield col
  const battlefieldCol = reg('', 'section', 'fs-col fs-col-battlefield lobby-theater-panel');
  const includeSkirmish = reg('lobby-siege-include-skirmish', 'input', 'fs-sw', { type: 'checkbox' });
  const includeWrap = reg('lobby-siege-include-wrap', 'label');
  includeWrap.hidden = true;
  includeWrap.appendChild(includeSkirmish);
  const btnMapPrev = reg('btn-map-prev', 'button', 'bt ib');
  const btnChangeMap = reg('btn-change-map', 'button', 'bt');
  const btnMapNext = reg('btn-map-next', 'button', 'bt ib');
  battlefieldCol.append(
    includeWrap,
    reg('lobby-map-pos', 'span'),
    reg('lobby-map-preview', 'canvas'),
    reg('lobby-preview-badge', 'span'),
    reg('lobby-preview-name', 'div'),
    reg('lobby-preview-tag', 'div'),
    reg('lobby-preview-specs', 'dl'),
    reg('lobby-preview-desc', 'p'),
    btnMapPrev,
    btnChangeMap,
    btnMapNext
  );

  // Commanders col
  const rosterCol = reg('lobby-col-roster', 'section', 'fs-col fs-col-commanders', { 'data-compact-panel': 'roster' });
  const mapPlayerCounts = reg('lobby-map-player-counts', 'div', 'seg', { role: 'group' });
  mapPlayerCounts.hidden = true;
  const teamPresets = reg('lobby-team-presets', 'div', 'seg', { role: 'group' });
  const btnSwapSides = reg('btn-monolith-swap-sides', 'button', 'bt');
  btnSwapSides.hidden = true;
  const gauntletCoop = reg('gauntlet-coop-group', 'div', 'seg', { role: 'group' });
  gauntletCoop.hidden = true;
  gauntletCoop.append(
    reg('', 'button', 'bt lobby-seg-btn active', {
      'data-gauntlet-players': '1',
      'aria-pressed': 'true',
      tabindex: '0',
    }),
    reg('', 'button', 'bt lobby-seg-btn', { 'data-gauntlet-players': '2', 'aria-pressed': 'false', tabindex: '-1' })
  );
  const rosterCommsTabs = reg('lobby-roster-comms-tabs', 'div', 'fc-roster-comms-tabs', { role: 'tablist' });
  rosterCommsTabs.hidden = true;
  rosterCommsTabs.append(
    reg('tab-lobby-roster', 'button', 'fc-rc-tab on', {
      role: 'tab',
      'data-roster-tab': 'roster',
      'aria-selected': 'true',
      tabindex: '0',
    }),
    reg('tab-lobby-comms', 'button', 'fc-rc-tab', {
      role: 'tab',
      'data-roster-tab': 'comms',
      'aria-selected': 'false',
      tabindex: '-1',
    })
  );
  const rosterList = reg('lobby-roster-list', 'div', 'lobby-roster-list fc-roster');
  const factionBrief = reg('lobby-faction-brief', 'section', 'lobby-faction-brief');
  const chatPanel = reg('mp-chat-panel', 'section', 'mp-chat-panel');
  chatPanel.hidden = true;
  chatPanel.append(
    reg('btn-mp-chat-translate', 'button', 'mp-sw on'),
    reg('mp-chat-log', 'div'),
    reg('mp-chat-input', 'input'),
    reg('btn-mp-chat-send', 'button', 'bt')
  );
  rosterCol.append(
    reg('lobby-roster-count', 'span'),
    mapPlayerCounts,
    teamPresets,
    btnSwapSides,
    gauntletCoop,
    rosterCommsTabs,
    rosterList,
    factionBrief,
    chatPanel
  );

  // Rules col
  const rulesCol = reg('', 'section', 'fs-col fs-col-rules');
  const leftTabs = reg('lobby-left-tabs', 'div', 'lobby-left-tablist', { role: 'tablist' });
  const tabSetup = reg('tab-lobby-setup', 'button', 'lobby-left-tab on', {
    role: 'tab',
    'data-left-tab': 'setup',
    'aria-selected': 'true',
    tabindex: '0',
  });
  const tabMutators = reg('tab-lobby-mutators', 'button', 'lobby-left-tab', {
    role: 'tab',
    'data-left-tab': 'mutators',
    'aria-selected': 'false',
    tabindex: '-1',
  });
  tabMutators.appendChild(reg('lobby-mutators-count', 'span'));
  leftTabs.append(tabSetup, tabMutators);

  const setupPane = reg('lobby-setup-pane', 'div');
  const makeSegGroup = (id, attr, values, activeVal) => {
    const g = reg(id, 'div', 'lobby-seg-group fs-seg', { role: 'group' });
    for (const v of values) {
      const active = v === activeVal;
      g.appendChild(
        reg('', 'button', `lobby-seg-btn${active ? ' active' : ''}`, {
          [attr]: v,
          'aria-pressed': String(active),
          tabindex: active ? '0' : '-1',
        })
      );
    }
    return g;
  };

  const siegePanel = reg('lobby-siege-panel', 'section', 'lobby-panel');
  siegePanel.hidden = true;
  siegePanel.append(
    makeSegGroup('siege-variant-group', 'data-siege-variant', ['endless', 'holdout_15', 'holdout_20'], 'endless'),
    makeSegGroup(
      'siege-difficulty-group',
      'data-siege-difficulty',
      ['standard', 'hard', 'brutal', 'nightmare'],
      'standard'
    ),
    makeSegGroup('siege-defeat-group', 'data-siege-defeat', ['essential', 'all_buildings'], 'essential')
  );

  const doomsdayPanel = reg('lobby-doomsday-panel', 'section', 'lobby-panel');
  doomsdayPanel.hidden = true;
  doomsdayPanel.append(
    makeSegGroup('doomsday-cap-group', 'data-doomsday-cap', ['1', '2', 'unlimited'], '2'),
    makeSegGroup('doomsday-pace-group', 'data-doomsday-pace', ['fast', 'overdrive'], 'fast'),
    makeSegGroup('doomsday-wonder-group', 'data-doomsday-wonder', ['120', '150', '240'], '150')
  );

  const nomadicPanel = reg('lobby-nomadic-panel', 'section', 'lobby-panel');
  nomadicPanel.hidden = true;
  nomadicPanel.append(
    makeSegGroup('nomadic-depletion-group', 'data-nomadic-depletion', ['fast', 'extreme'], 'fast'),
    makeSegGroup('nomadic-sudden-death-group', 'data-nomadic-sudden-death', ['on', 'off'], 'on'),
    makeSegGroup('nomadic-cap-group', 'data-nomadic-cap', ['10', '14', '20'], '14')
  );

  const monolithPanel = reg('lobby-monolith-panel', 'section', 'lobby-panel');
  monolithPanel.hidden = true;
  monolithPanel.append(
    makeSegGroup('monolith-role-group', 'data-monolith-role', ['defender', 'attacker'], 'defender'),
    makeSegGroup('monolith-duration-group', 'data-monolith-duration', ['900', '1200', '1500'], '1200'),
    makeSegGroup('monolith-tier-group', 'data-monolith-tier', ['standard', 'fortified'], 'standard')
  );

  const gauntletPanel = reg('lobby-gauntlet-panel', 'section', 'lobby-panel');
  gauntletPanel.hidden = true;
  gauntletPanel.append(
    makeSegGroup(
      'gauntlet-loadout-group',
      'data-gauntlet-loadout',
      ['combined_arms', 'stealth_specops', 'heavy_breacher'],
      'combined_arms'
    ),
    makeSegGroup('gauntlet-difficulty-group', 'data-gauntlet-difficulty', ['standard', 'hard', 'brutal'], 'standard')
  );

  const optionsPanel = reg('', 'section', 'lobby-panel lobby-options-panel');
  const creditsGroup = makeSegGroup('lobby-credits-group', 'data-credits', ['1000', '1500', '3000', '7500'], '1500');
  optionsPanel.append(reg('lobby-credits-val', 'span'), creditsGroup);
  setupPane.append(siegePanel, doomsdayPanel, nomadicPanel, monolithPanel, gauntletPanel, optionsPanel);

  const mutatorsPane = reg('lobby-mutators-pane', 'div');
  mutatorsPane.hidden = true;
  const mutatorsHost = reg('lobby-mutators-host', 'div');
  // Populate static mutator groups with the same markup structure as ExpansionHudController
  const cachesGroup = makeSegGroup('mut-caches-group', 'data-value', ['off', 'standard', 'chaos'], 'standard');
  for (const ch of cachesGroup.children) {
    ch.className = `mutator-seg-btn${ch.dataset.value === 'standard' ? ' active' : ''}`;
    ch.dataset.mutator = 'caches';
  }
  const disastersGroup = makeSegGroup(
    'mut-disasters-group',
    'data-value',
    ['off', 'rare', 'standard', 'chaos'],
    'rare'
  );
  for (const ch of disastersGroup.children) {
    ch.className = `mutator-seg-btn${ch.dataset.value === 'rare' ? ' active' : ''}`;
    ch.dataset.mutator = 'disasters';
  }
  cachesGroup.className = 'mutator-seg-group';
  disastersGroup.className = 'mutator-seg-group';
  const mutPanel = reg('', 'div', 'mutator-panel');
  mutPanel.append(cachesGroup, disastersGroup);
  mutatorsHost.appendChild(mutPanel);
  mutatorsPane.appendChild(mutatorsHost);
  rulesCol.append(leftTabs, setupPane, mutatorsPane);

  const footer = reg('', 'footer', 'fs-ft lobby-actions');
  const btnDeploy = reg('btn-deploy-skirmish', 'button', 'bt pr fs-dep lobby-deploy-btn');
  const btnGuidedSetup = reg('btn-guided-skirmish', 'button', 'bt fs-guided');
  const btnResumeSkirmish = reg('btn-resume-skirmish', 'button', 'bt fs-resume');
  btnResumeSkirmish.hidden = true;
  const btnMpReady = reg('btn-mp-ready', 'button', 'bt mp-ready-btn');
  btnMpReady.hidden = true;
  const btnMpLaunch = reg('btn-mp-launch', 'button', 'bt pr fs-dep lobby-deploy-btn');
  btnMpLaunch.hidden = true;
  const readyCount = reg('mp-ready-count', 'span');
  readyCount.hidden = true;
  const guestWait = reg('mp-guest-wait-label', 'span');
  guestWait.hidden = true;
  footer.append(
    reg('lobby-summary-pill', 'div'),
    readyCount,
    guestWait,
    btnMpReady,
    btnMpLaunch,
    btnGuidedSetup,
    btnResumeSkirmish,
    btnDeploy
  );

  form.append(setupMpBarSlot, modeBrief, battlefieldCol, rosterCol, rulesCol, footer);
  matchSetup.append(setupHeader, form);

  // #front-maps
  const frontMaps = reg('front-maps', 'section', 'fm-subview maps-view');
  frontMaps.hidden = true;
  const btnMapsBack = reg('btn-maps-back', 'button', 'front-back-btn maps-back-btn');
  const frontMapsTopChrome = reg('front-maps-top-chrome', 'div', 'front-top-chrome');
  const mapsFilterPlayers = reg('maps-filter-players', 'div', 'seg maps-seg', { role: 'group' });
  const mapsFilterBiomes = reg('maps-filter-biomes', 'div', 'seg maps-seg', { role: 'group' });
  const mapCards = reg('lobby-map-cards', 'div', 'lobby-map-cards maps-gr', { role: 'listbox' });
  const mapsDetailMap = reg('maps-detail-map', 'div');
  mapsDetailMap.append(
    reg('maps-detail-preview', 'canvas'),
    reg('maps-detail-badge', 'span'),
    reg('maps-detail-name', 'div'),
    reg('maps-detail-tag', 'div'),
    reg('maps-detail-desc', 'p'),
    reg('maps-detail-specs', 'dl')
  );
  const procPanel = reg('lobby-procedural-panel', 'div');
  procPanel.hidden = true;
  const procPlayersGroup = makeSegGroup('proc-players-group', 'data-players', ['2', '3', '4', '6'], '2');
  const procThemeGroup = makeSegGroup(
    'proc-theme-group',
    'data-proc-theme',
    ['megacity', 'wasteland', 'acid_marsh', 'voltaic_caldera'],
    'megacity'
  );
  const procResourcesGroup = makeSegGroup(
    'proc-resources-group',
    'data-proc-resources',
    ['scarce', 'standard', 'rich', 'abundant'],
    'standard'
  );
  const procUrbanGroup = makeSegGroup(
    'proc-urban-group',
    'data-proc-urban',
    ['sparse', 'standard', 'dense'],
    'standard'
  );
  const procWaterGroup = makeSegGroup('proc-water-group', 'data-proc-water', ['dry', 'rivers', 'islands'], 'rivers');
  const procSeed = reg('proc-seed', 'input', 'in');
  procSeed.value = '1337';
  const btnProcRand = reg('btn-proc-randomize', 'button', 'bt');
  procPanel.append(
    reg('proc-players-val', 'span'),
    procPlayersGroup,
    reg('proc-theme-val', 'span'),
    procThemeGroup,
    reg('proc-theme-desc', 'p'),
    reg('proc-theme', 'select'),
    reg('proc-resources-val', 'span'),
    procResourcesGroup,
    reg('proc-resources', 'select'),
    reg('proc-urban-val', 'span'),
    procUrbanGroup,
    reg('proc-urban', 'select'),
    reg('proc-water-val', 'span'),
    procWaterGroup,
    reg('proc-water', 'select'),
    procSeed,
    btnProcRand
  );
  const btnMapsConfirm = reg('btn-maps-confirm', 'button', 'bt pr fs-dep maps-confirm-btn');
  frontMaps.append(
    btnMapsBack,
    reg('maps-mode-badge', 'span'),
    reg('maps-shown-count', 'span'),
    frontMapsTopChrome,
    mapsFilterPlayers,
    mapsFilterBiomes,
    mapCards,
    mapsDetailMap,
    procPanel,
    btnMapsConfirm
  );

  // #front-multiplayer
  const frontMp = reg('front-multiplayer', 'section', 'fm-subview mp-view');
  frontMp.hidden = true;
  const btnMpBack = reg('btn-mp-back', 'button', 'front-back-btn mp-back-btn');
  const frontMpTopChrome = reg('front-mp-top-chrome', 'div', 'front-top-chrome');
  const mpCallsign = reg('mp-callsign', 'input', 'in');
  mpCallsign.value = 'Commander';
  const mpQmSize = reg('mp-qm-size', 'div', 'seg mp-seg', { role: 'group' });
  const btnQuickMatch = reg('btn-mp-quickmatch', 'button', 'bt pr mp-qm');
  const btnMpHost = reg('btn-mp-host', 'button', 'bt mp-host-btn');
  const mpRoomInput = reg('mp-room-input', 'input', 'in');
  const btnMpJoin = reg('btn-mp-join', 'button', 'bt');
  const btnMpSdpToggle = reg('btn-mp-sdp-toggle', 'button', 'mp-dis', { 'aria-expanded': 'false' });
  const frontMpSdpSlot = reg('front-mp-sdp-slot', 'div');
  const mpOpenLobbies = reg('mp-open-lobbies', 'section');
  const mpOpenCount = reg('mp-open-lobbies-count', 'span');
  const mpModeFilters = reg('mp-lobby-mode-filters', 'div', 'mp-chips', { role: 'group' });
  const btnMpRefresh = reg('btn-mp-refresh-lobbies', 'button', 'bt');
  const mpOpenList = reg('mp-open-lobbies-list', 'div');
  mpOpenLobbies.append(mpOpenCount, mpModeFilters, btnMpRefresh, mpOpenList);
  frontMp.append(
    btnMpBack,
    frontMpTopChrome,
    mpCallsign,
    mpQmSize,
    btnQuickMatch,
    btnMpHost,
    mpRoomInput,
    btnMpJoin,
    btnMpSdpToggle,
    frontMpSdpSlot,
    mpOpenLobbies
  );

  skirmishDialog.append(frontMenu, matchSetup, frontMaps, frontMp);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevHtmlInput = globalThis.HTMLInputElement;
  const prevHtmlDialog = globalThis.HTMLDialogElement;
  const prevLs = globalThis.localStorage;
  const lsStore = new Map();
  globalThis.document = {
    activeElement: null,
    documentElement: makeFakeElement('html'),
    body: makeFakeElement('body'),
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => skirmishDialog.querySelector(sel),
    querySelectorAll: (sel) => skirmishDialog.querySelectorAll(sel),
    createElement: (tag) => makeFakeElement(tag),
    createElementNS: (_ns, tag) => makeFakeElement(tag),
    addEventListener: () => {},
  };
  globalThis.window = {
    location: { href: 'http://localhost/' },
    addEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
  };
  globalThis.HTMLInputElement = { prototype: {} };
  globalThis.HTMLDialogElement = function () {};
  globalThis.localStorage = {
    getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
    setItem: (k, v) => lsStore.set(k, String(v)),
    removeItem: (k) => lsStore.delete(k),
  };

  return {
    byId,
    skirmishDialog,
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.HTMLInputElement = prevHtmlInput;
      globalThis.HTMLDialogElement = prevHtmlDialog;
      globalThis.localStorage = prevLs;
    },
  };
}

describe('Front End polish, keyboard, responsive & reduced-motion (#287)', () => {
  test('DOM ID contracts & single-instance shared chrome across all 4 front-end views', () => {
    const html = read('index.html');
    const requiredIds = [
      'skirmish-dialog',
      'front-menu',
      'front-menu-top-chrome',
      'front-continue',
      'front-mode-list',
      'btn-front-multiplayer',
      'front-brief',
      'btn-front-match-setup',
      'btn-front-host-online',
      'match-setup',
      'btn-setup-back',
      'lobby-gamemode-toggle',
      'setup-top-chrome',
      'setup-mp-bar-slot',
      'mp-bar',
      'mp-live-bar',
      'mp-public-group',
      'setup-mp-sdp-slot',
      'mp-sdp-drawer',
      'lobby-mode-brief',
      'lobby-col-roster',
      'lobby-roster-comms-tabs',
      'tab-lobby-roster',
      'tab-lobby-comms',
      'lobby-roster-list',
      'lobby-faction-brief',
      'mp-chat-panel',
      'lobby-left-tabs',
      'tab-lobby-setup',
      'tab-lobby-mutators',
      'lobby-credits-group',
      'btn-deploy-skirmish',
      'front-maps',
      'btn-maps-back',
      'front-maps-top-chrome',
      'maps-filter-players',
      'maps-filter-biomes',
      'lobby-map-cards',
      'lobby-procedural-panel',
      'btn-maps-confirm',
      'front-multiplayer',
      'btn-mp-back',
      'front-mp-top-chrome',
      'mp-qm-size',
      'mp-lobby-mode-filters',
      'front-mp-sdp-slot',
    ];
    for (const id of requiredIds) {
      const matches = [...html.matchAll(new RegExp(`id="${id}"`, 'g'))];
      assert.equal(matches.length, 1, `index.html has exactly one #${id}`);
    }
    assert.doesNotMatch(
      html,
      /id="btn-deploy-skirmish"[^>]*\bautofocus\b/,
      'Deploy button does not steal focus from front-menu'
    );
  });

  test('Mode switching across all 6 modes, map pools, player counts, and presets', () => {
    // Map pools per mode
    const skirmishPool = getModeMapPool('skirmish');
    const siegePoolDefault = getModeMapPool('siege_protocol', { includeSkirmishMaps: false });
    const siegePoolExpanded = getModeMapPool('siege_protocol', { includeSkirmishMaps: true });
    const monolithPool = getModeMapPool('monolith_siege');
    const doomsdayPool = getModeMapPool('superweapon_race');
    const nomadicPool = getModeMapPool('nomadic_mcv');
    const gauntletPool = getModeMapPool('tactical_gauntlet');

    assert.equal(skirmishPool.allowsCustomSeed, true);
    assert.equal(siegePoolDefault.allowsCustomSeed, false);
    assert.equal(siegePoolExpanded.allowsCustomSeed, true);
    assert.ok(siegePoolExpanded.presetMaps.length > siegePoolDefault.presetMaps.length);
    assert.equal(monolithPool.allowsCustomSeed, true);
    assert.equal(doomsdayPool.allowsCustomSeed, true);
    assert.equal(nomadicPool.allowsCustomSeed, true);
    assert.equal(gauntletPool.allowsCustomSeed, false);
    assert.equal(gauntletPool.presetMaps.length, getMapsForMode('tactical_gauntlet').length);

    const dom = installFrontEndHarness();
    try {
      const dialogs = new DialogsController();
      dialogs.openSkirmish({ view: 'setup' });

      const expectedDeployLabels = {
        skirmish: 'Deploy Skirmish',
        siege_protocol: 'Deploy Siege',
        monolith_siege: 'Deploy Monolith Siege',
        superweapon_race: 'Deploy Doomsday',
        nomadic_mcv: 'Deploy Nomadic',
        tactical_gauntlet: 'Deploy Operation',
      };

      for (const mode of FRONT_MENU_MODES) {
        dialogs._selectGameMode(mode);
        assert.equal(dialogs._getLobbyGameMode(), mode);
        assert.equal(dom.skirmishDialog.dataset.gameMode, mode);
        assert.equal(dom.byId.get('btn-deploy-skirmish').textContent, expectedDeployLabels[mode]);

        const modeTabs = dom.byId.get('lobby-gamemode-toggle').querySelectorAll('[data-game-mode]');
        for (const tab of modeTabs) {
          const isCur = tab.dataset.gameMode === mode;
          assert.equal(tab.getAttribute('aria-selected'), String(isCur));
          assert.equal(tab.tabIndex, isCur ? 0 : -1);
        }
      }

      // Player counts & presets per mode
      dialogs._selectGameMode('skirmish');
      dialogs._selectMapCategory('6');
      assert.equal(dialogs._getActivePlayerCount(), 6);
      assert.deepEqual(
        dom.byId.get('lobby-team-presets').children.map((b) => b.dataset.preset),
        ['ffa', '3v3', '2v2v2']
      );

      dialogs._selectGameMode('siege_protocol');
      assert.deepEqual(
        dom.byId.get('lobby-team-presets').children.map((b) => b.dataset.siegePlayers),
        ['1', '2', '3', '4']
      );

      dialogs._selectGameMode('monolith_siege');
      assert.equal(dom.byId.get('lobby-map-player-counts').hidden, false);
      assert.deepEqual(
        dom.byId.get('lobby-team-presets').children.map((b) => b.dataset.monolithPreset),
        ['1v3', '2v2']
      );

      dialogs._selectGameMode('tactical_gauntlet');
      assert.equal(dom.byId.get('gauntlet-coop-group').hidden, false);
      assert.equal(dom.byId.get('gauntlet-coop-group').children[1].disabled, true);
    } finally {
      dom.restore();
    }
  });

  test('Full keyboard flows (boot -> Deploy, boot -> joined room), focus landing, roving tabindex & Escape chain', () => {
    const dom = installFrontEndHarness();
    try {
      const deployed = [];
      const dialogs = new DialogsController({
        onDeploy: (cfg) => deployed.push(cfg),
        onRefreshOpenLobbies: () => {},
      });

      // 1) Boot -> Main Menu: focus lands on selected .fm-mr mode row
      dialogs.openSkirmish({ view: 'menu' });
      const modeRows = dom.byId.get('front-mode-list').querySelectorAll('.fm-mr');
      assert.equal(globalThis.document.activeElement, modeRows[0]);
      assert.equal(modeRows[0].dataset.frontMode, 'skirmish');

      // ArrowDown / End / Home / ArrowUp move between .fm-mr rows and update brief
      modeRows[0].dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
      assert.equal(globalThis.document.activeElement, modeRows[1]);
      assert.equal(dialogs.frontMenu.selectedMode, 'siege_protocol');

      modeRows[1].dispatchEvent({ type: 'keydown', key: 'End' });
      assert.equal(globalThis.document.activeElement, dom.byId.get('btn-front-multiplayer'));

      dom.byId.get('btn-front-multiplayer').dispatchEvent({ type: 'keydown', key: 'Home' });
      assert.equal(globalThis.document.activeElement, modeRows[0]);
      assert.equal(dialogs.frontMenu.selectedMode, 'skirmish');

      // Enter on mode row opens #match-setup and focuses first interactive control (#btn-setup-back)
      modeRows[0].dispatchEvent({ type: 'keydown', key: 'Enter' });
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(globalThis.document.activeElement, dom.byId.get('btn-setup-back'));

      // Roving tabindex on #lobby-gamemode-toggle with ArrowRight / Home
      const skirmishTab = dom.byId.get('btn-gamemode-skirmish');
      skirmishTab.focus();
      skirmishTab.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
      assert.equal(dialogs._getLobbyGameMode(), 'siege_protocol');
      assert.equal(globalThis.document.activeElement, dom.byId.get('btn-gamemode-siege'));
      assert.equal(dom.byId.get('btn-gamemode-siege').tabIndex, 0);
      assert.equal(skirmishTab.tabIndex, -1);

      dom.byId.get('btn-gamemode-siege').dispatchEvent({ type: 'keydown', key: 'Home' });
      assert.equal(dialogs._getLobbyGameMode(), 'skirmish');
      assert.equal(globalThis.document.activeElement, skirmishTab);

      // Roving tabindex across Credits & Rules segmented groups
      const creditsGroup = dom.byId.get('lobby-credits-group');
      creditsGroup.children[1].click();
      assert.equal(creditsGroup.children[1].tabIndex, 0);
      assert.equal(creditsGroup.children[0].tabIndex, -1);
      creditsGroup.children[1].focus();
      creditsGroup.children[1].dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
      assert.equal(dialogs.lobbyState.startingCredits, 3000);
      assert.equal(globalThis.document.activeElement, creditsGroup.children[2]);
      assert.equal(creditsGroup.children[2].tabIndex, 0);
      assert.equal(creditsGroup.children[1].tabIndex, -1);

      // Roving tabindex across Mutators segmented group (via ExpansionHud)
      const mutHost = dom.byId.get('lobby-mutators-host');
      const cachesBtns = mutHost.querySelectorAll('.mutator-seg-btn');
      assert.equal(cachesBtns[1].tabIndex, 0);
      cachesBtns[1].focus();
      cachesBtns[1].dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
      assert.equal(cachesBtns[2].classList.contains('active'), true);
      assert.equal(cachesBtns[2].tabIndex, 0);
      assert.equal(cachesBtns[1].tabIndex, -1);
      // Verify standalone ExpansionHud.bindMutators also preserves roving tabindex
      const standaloneExp = new ExpansionHud();
      standaloneExp.syncMutators(mutHost, EXPANSION_MUTATOR_DEFAULTS);
      assert.equal(cachesBtns[1].tabIndex, 0);

      // Open #front-maps -> focus lands on #btn-maps-back -> Escape returns to #match-setup
      dom.byId.get('btn-change-map').click();
      assert.equal(dialogs.frontViewHost.currentView, 'maps');
      assert.equal(globalThis.document.activeElement, dom.byId.get('btn-maps-back'));

      // Roving tabindex on #maps-filter-players & #maps-filter-biomes
      const pFilters = dom.byId.get('maps-filter-players').children;
      assert.equal(pFilters[0].tabIndex, 0);
      assert.equal(pFilters[1].tabIndex, -1);
      pFilters[0].focus();
      pFilters[0].dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
      assert.equal(dialogs.frontMapBrowser.playerFilter, pFilters[1].getAttribute('data-player-filter'));

      // Escape: #front-maps -> #match-setup -> #front-menu
      dom.skirmishDialog.dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(globalThis.document.activeElement, dom.byId.get('btn-setup-back'));

      // Deploy from keyboard/submit closes dialog and invokes onDeploy
      dom.skirmishDialog.close('deploy');
      assert.equal(deployed.length, 1);

      // 2) Boot -> Multiplayer -> SDP Escape -> Joined Room
      dialogs.openSkirmish({ view: 'menu' });
      dom.byId.get('btn-front-multiplayer').focus();
      dom.byId.get('btn-front-multiplayer').dispatchEvent({ type: 'keydown', key: 'Enter' });
      assert.equal(dialogs.frontViewHost.currentView, 'multiplayer');
      assert.equal(globalThis.document.activeElement, dom.byId.get('btn-mp-back'));

      // Roving tabindex on #mp-qm-size
      const qmBtns = dom.byId.get('mp-qm-size').children;
      assert.equal(qmBtns[0].tabIndex, 0);
      assert.equal(qmBtns[1].tabIndex, -1);
      qmBtns[0].focus();
      qmBtns[0].dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
      assert.equal(dialogs.frontMultiplayer.getQuickMatchSize(), 2);
      assert.equal(qmBtns[1].tabIndex, 0);

      // Open Manual Link drawer while focused on toggle -> Escape closes drawer first, second Escape -> #front-menu
      const sdpToggle = dom.byId.get('btn-mp-sdp-toggle');
      sdpToggle.focus();
      sdpToggle.click();
      assert.equal(dom.byId.get('mp-sdp-drawer').hidden, false);
      dom.skirmishDialog.dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(dom.byId.get('mp-sdp-drawer').hidden, true);
      assert.equal(dialogs.frontViewHost.currentView, 'multiplayer');
      assert.equal(globalThis.document.activeElement, sdpToggle);

      dom.skirmishDialog.dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(dialogs.frontViewHost.currentView, 'menu');
      assert.equal(globalThis.document.activeElement, modeRows[0]);

      // Escape in solo #match-setup -> #front-menu
      dialogs.setFrontView('setup');
      assert.equal(globalThis.document.activeElement, dom.byId.get('btn-setup-back'));
      dom.skirmishDialog.dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(dialogs.frontViewHost.currentView, 'menu');

      // Joined room: #lobby-roster-comms-tabs switches compact panel via keyboard & click
      dialogs.syncMultiplayerState({
        role: 'host',
        roomCode: 'MALF-2870',
        localTeam: 0,
        slots: Array.from({ length: 6 }, (_, i) => ({
          slotIndex: i,
          type: i === 0 ? 'human' : 'ai',
          name: i === 0 ? 'HostCmd' : `AI ${i + 1}`,
          faction: 'ironbloom',
          allianceTeam: i + 1,
          ready: true,
          colorIndex: i,
        })),
      });
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dom.byId.get('lobby-roster-comms-tabs').hidden, false);
      assert.equal(dom.byId.get('lobby-col-roster').dataset.compactPanel, 'roster');
      const tabRoster = dom.byId.get('tab-lobby-roster');
      const tabComms = dom.byId.get('tab-lobby-comms');
      tabRoster.focus();
      tabRoster.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
      assert.equal(dom.byId.get('lobby-col-roster').dataset.compactPanel, 'comms');
      assert.equal(tabComms.getAttribute('aria-selected'), 'true');
      assert.equal(tabComms.tabIndex, 0);
      assert.equal(tabRoster.tabIndex, -1);

      // Roving tabindex on #mp-public-group in room bar
      const pubBtns = dom.byId.get('mp-public-group').children;
      assert.equal(pubBtns[1].tabIndex, 0);
      assert.equal(pubBtns[0].tabIndex, -1);

      // Online room with open #mp-sdp-drawer: Escape closes drawer first and stays in room
      const liveSdpBtn = dom.byId.get('btn-mp-sdp-toggle-live');
      liveSdpBtn.focus();
      liveSdpBtn.click();
      assert.equal(dom.byId.get('mp-sdp-drawer').hidden, false);
      dom.skirmishDialog.dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(dom.byId.get('mp-sdp-drawer').hidden, true);
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(globalThis.document.activeElement, liveSdpBtn);
      // Second Escape inside an online room does NOT exit the room
      dom.skirmishDialog.dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
    } finally {
      dom.restore();
    }
  });

  test('Roving tabindex & arrow-key navigation work across every front-end segmented group and guest focus landing', () => {
    const dom = installFrontEndHarness();
    try {
      const publicToggles = [];
      const dialogs = new DialogsController({
        onTogglePublicLobby: () => publicToggles.push(true),
      });
      dialogs.openSkirmish({ view: 'setup' });

      const verifyHorizontalRoving = (groupEl, expectedNextFocusIdx) => {
        const btns = groupEl.children.filter((b) => !b.hidden && !b.disabled);
        const curIdx = btns.findIndex((b) => b.tabIndex === 0);
        assert.ok(curIdx >= 0, `${groupEl.id} has one button with tabIndex === 0`);
        for (let i = 0; i < btns.length; i++) {
          assert.equal(btns[i].tabIndex, i === curIdx ? 0 : -1, `${groupEl.id}[${i}] roving tabIndex`);
        }
        btns[curIdx].focus();
        btns[curIdx].dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
        const nextIdx = expectedNextFocusIdx ?? (curIdx + 1) % btns.length;
        assert.ok(globalThis.document.activeElement === btns[nextIdx], `${groupEl.id} moves focus on ArrowRight`);
        assert.equal(btns[nextIdx].tabIndex, 0);
        assert.equal(btns[curIdx].tabIndex, -1);
      };

      // Skirmish 6P team presets
      dialogs._selectMapCategory('6');
      verifyHorizontalRoving(dom.byId.get('lobby-team-presets'));

      // Siege Protocol rule groups
      dialogs._selectGameMode('siege_protocol');
      verifyHorizontalRoving(dom.byId.get('siege-variant-group'));
      verifyHorizontalRoving(dom.byId.get('siege-difficulty-group'));
      verifyHorizontalRoving(dom.byId.get('siege-defeat-group'));

      // Monolith Siege rule groups + map player counts
      dialogs._selectGameMode('monolith_siege');
      verifyHorizontalRoving(dom.byId.get('lobby-map-player-counts'));
      verifyHorizontalRoving(dom.byId.get('monolith-role-group'));
      verifyHorizontalRoving(dom.byId.get('monolith-duration-group'));
      verifyHorizontalRoving(dom.byId.get('monolith-tier-group'));

      // Doomsday Protocol rule groups
      dialogs._selectGameMode('superweapon_race');
      verifyHorizontalRoving(dom.byId.get('doomsday-cap-group'));
      verifyHorizontalRoving(dom.byId.get('doomsday-pace-group'));
      verifyHorizontalRoving(dom.byId.get('doomsday-wonder-group'));

      // Nomadic Protocol rule groups
      dialogs._selectGameMode('nomadic_mcv');
      verifyHorizontalRoving(dom.byId.get('nomadic-depletion-group'));
      verifyHorizontalRoving(dom.byId.get('nomadic-sudden-death-group'));
      verifyHorizontalRoving(dom.byId.get('nomadic-cap-group'));

      // Tactical Gauntlet rule groups + 1P/2P coop group
      dialogs._selectGameMode('tactical_gauntlet');
      verifyHorizontalRoving(dom.byId.get('gauntlet-loadout-group'));
      verifyHorizontalRoving(dom.byId.get('gauntlet-difficulty-group'));
      assert.equal(dom.byId.get('gauntlet-coop-group').children[0].tabIndex, 0);
      assert.equal(dom.byId.get('gauntlet-coop-group').children[1].tabIndex, -1);

      // Map Browser filters + Custom Seed procedural segmented groups
      dialogs._selectGameMode('skirmish');
      dom.byId.get('btn-change-map').click();
      verifyHorizontalRoving(dom.byId.get('maps-filter-players'));
      verifyHorizontalRoving(dom.byId.get('maps-filter-biomes'));
      dom.byId.get('lobby-map-cards').querySelector('#btn-maps-custom-seed').click();
      verifyHorizontalRoving(dom.byId.get('proc-players-group'));
      verifyHorizontalRoving(dom.byId.get('proc-theme-group'));
      verifyHorizontalRoving(dom.byId.get('proc-resources-group'));
      verifyHorizontalRoving(dom.byId.get('proc-urban-group'));
      verifyHorizontalRoving(dom.byId.get('proc-water-group'));

      // Multiplayer view mode filter chips
      dialogs.setFrontView('multiplayer');
      verifyHorizontalRoving(dom.byId.get('mp-lobby-mode-filters'));

      // Joined room: #mp-public-group arrow key toggles public/private; guest lands focus on #btn-lobby-settings
      dialogs.syncMultiplayerState({
        role: 'host',
        roomCode: 'MALF-HOST',
        localTeam: 0,
        publicMode: false,
        slots: [
          {
            slotIndex: 0,
            type: 'human',
            name: 'Host',
            faction: 'ironbloom',
            allianceTeam: 1,
            ready: true,
            colorIndex: 0,
          },
          {
            slotIndex: 1,
            type: 'open',
            name: 'Open',
            faction: 'glassbone',
            allianceTeam: 2,
            ready: false,
            colorIndex: 1,
          },
        ],
      });
      const pubGroup = dom.byId.get('mp-public-group');
      pubGroup.children[1].focus();
      pubGroup.children[1].dispatchEvent({ type: 'keydown', key: 'ArrowLeft' });
      assert.equal(publicToggles.length, 1);

      // Transition from menu -> guest room lands focus on first enabled visible control (#btn-lobby-settings, since back is hidden & mode tabs are disabled)
      dialogs.syncMultiplayerState({ role: 'offline', roomCode: '', slots: [] });
      dialogs.setFrontView('menu');
      dialogs.syncMultiplayerState({
        role: 'guest',
        roomCode: 'MALF-GST1',
        localTeam: 1,
        slots: [
          {
            slotIndex: 0,
            type: 'human',
            name: 'Host',
            faction: 'ironbloom',
            allianceTeam: 1,
            ready: true,
            colorIndex: 0,
          },
          {
            slotIndex: 1,
            type: 'human',
            name: 'Guest',
            faction: 'glassbone',
            allianceTeam: 2,
            ready: false,
            colorIndex: 1,
          },
        ],
      });
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(globalThis.document.activeElement?.id, 'btn-lobby-settings');
    } finally {
      dom.restore();
    }
  });

  test('Responsive CSS covers all 4 front-end views across all 6 breakpoints and keeps 1280x720 6P fit without roster scrollbars', () => {
    const responsive = read('styles', 'hud', 'responsive.css');
    const breakpoints = [
      '@media (max-width: 1420px)',
      '@media (max-height: 850px)',
      '@media (max-width: 1180px)',
      '@media (max-width: 920px)',
      '@media (max-width: 720px)',
      '@media (max-width: 960px), (pointer: coarse) and (max-height: 540px)',
    ];
    const views = ['#front-menu', '#match-setup', '#front-maps', '#front-multiplayer'];

    for (const bp of breakpoints) {
      const block = extractMediaBlock(responsive, bp);
      for (const view of views) {
        assert.ok(block.includes(view), `${bp} includes rules for ${view}`);
      }
    }

    // 1280x720 (max-height: 850px): compact rows, zero roster scrollbar, Roster/Lobby Comms swap in online room
    const shortBlock = extractMediaBlock(responsive, '@media (max-height: 850px)');
    assert.match(shortBlock, /#lobby-roster-list\.fc-roster[\s\S]*overflow:\s*visible/);
    assert.match(
      shortBlock,
      /#match-setup\[data-room='true'\]\s+\.fc-roster-comms-tabs:not\(\[hidden\]\)\s*\{\s*display:\s*flex;/
    );
    assert.match(
      shortBlock,
      /#lobby-col-roster\[data-compact-panel='roster'\]\s+#mp-chat-panel\s*\{\s*display:\s*none;/
    );
    assert.match(
      shortBlock,
      /#lobby-col-roster\[data-compact-panel='comms'\]\s+#lobby-roster-list\s*\{\s*display:\s*none;/
    );

    // <= 920px: stacked columns, page scroll, roster never gets its own scrollbar
    const stackBlock = extractMediaBlock(responsive, '@media (max-width: 920px)');
    assert.match(stackBlock, /#match-setup \.fs-cols[\s\S]*grid-template-columns:\s*1fr/);
    assert.match(stackBlock, /#lobby-roster-list\.fc-roster[\s\S]*overflow:\s*visible/);
  });

  test('Reduced motion rules gate every front-end view, entrance, room bar, and SDP drawer cleanly', () => {
    const offGate = ":where(:root:not([data-reduced-motion='false']))";
    const files = [
      'styles/hud/lobbyEntrance.css',
      'styles/hud/frontMenu.css',
      'styles/hud/frontSetup.css',
      'styles/hud/lobbyMaps.css',
      'styles/hud/multiplayer.css',
    ];
    const combined = files.map((f) => read(...f.split('/'))).join('\n');

    for (const target of [
      '#front-menu',
      '#match-setup',
      '#front-maps',
      '#front-multiplayer',
      '#mp-bar',
      '#mp-sdp-drawer',
    ]) {
      assert.ok(
        combined.includes(`${offGate} ${target}`) ||
          combined.includes(`${offGate} #skirmish-dialog.is-entering ${target}`),
        `@media (prefers-reduced-motion: reduce) covers ${target}`
      );
      assert.ok(
        combined.includes(`:root[data-reduced-motion='true'] ${target}`) ||
          combined.includes(`:root[data-reduced-motion='true'] #skirmish-dialog.is-entering ${target}`),
        `data-reduced-motion='true' covers ${target}`
      );
    }

    for (const file of files) {
      const css = read(...file.split('/')).replace(/\/\*[\s\S]*?\*\//g, '');
      const head = '@media (prefers-reduced-motion: reduce) {';
      for (let i = css.indexOf(head); i >= 0; i = css.indexOf(head, i + 1)) {
        const block = extractMediaBlock(css.slice(i), head);
        for (const match of block.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
          for (const sel of splitTopLevelSelectors(match[1])) {
            assert.ok(sel.startsWith(offGate), `${file}: "${sel}" must start with ${offGate}`);
          }
        }
      }
    }
  });

  test('CSS [hidden] always wins over front-end display rules and 1280px 6P steppers fit without truncation', () => {
    const mpCss = read('styles', 'hud', 'multiplayer.css');
    const mapsCss = read('styles', 'hud', 'lobbyMaps.css');
    const responsive = read('styles', 'hud', 'responsive.css');

    // Specific high-specificity [hidden] conflicts fixed cleanly
    assert.match(mpCss, /#front-multiplayer \.mp-sdp-drawer:not\(\[hidden\]\)\s*\{/);
    assert.doesNotMatch(mpCss, /#front-multiplayer \.mp-sdp-drawer\s*\{/);
    assert.match(mpCss, /\.mp-sdp-drawer:not\(\[hidden\]\)\s*\{/);
    assert.match(mpCss, /\.fs-col-commanders #mp-chat-panel\.fc-chat:not\(\[hidden\]\)\s*\{/);
    assert.doesNotMatch(mpCss, /\.fs-col-commanders #mp-chat-panel\.fc-chat\s*\{[\s\S]*?display:\s*flex;/);
    assert.match(mpCss, /\.mp-pill\[hidden\]/);
    assert.match(mpCss, /#mp-snap-badge\[hidden\]/);
    assert.match(mpCss, /#front-multiplayer \.mp-sdp-drawer\[hidden\]/);
    assert.match(mpCss, /#mp-sdp-drawer\[hidden\]/);
    assert.match(mpCss, /\.fs-col-commanders #mp-chat-panel\.fc-chat\[hidden\]/);
    assert.match(mpCss, /#mp-chat-panel\[hidden\]/);
    assert.match(mapsCss, /\.lobby-select\[hidden\]/);

    // Audit all front-end CSS files: every selector setting display != none on a [hidden]-controllable
    // front-end container must either include :not([hidden]) or be beaten by a matching [hidden] { display: none } rule
    const frontCssFiles = [
      'styles/hud/multiplayer.css',
      'styles/hud/lobbyMaps.css',
      'styles/hud/lobbyRosterSettings.css',
      'styles/hud/frontMenu.css',
      'styles/hud/frontSetup.css',
      'styles/hud/responsive.css',
    ];
    const calcSpec = (sel) => {
      let s = sel.replace(/:where\([^)]*\)/g, '').replace(/:not\(([^)]*)\)/g, ' $1 ');
      const ids = (s.match(/#[\w-]+/g) || []).length;
      s = s.replace(/#[\w-]+/g, ' ');
      const clsAttr = (s.match(/\.[\w-]+|\[[^\]]+\]|:[a-zA-Z-]+(\([^)]*\))?/g) || []).length;
      s = s.replace(/\.[\w-]+|\[[^\]]+\]|:[a-zA-Z-]+(\([^)]*\))?/g, ' ');
      const tags = (s.match(/\b[a-zA-Z][\w-]*/g) || []).length;
      return [ids, clsAttr, tags];
    };
    const cmpSpec = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
    const allRules = [];
    let order = 0;
    for (const file of frontCssFiles) {
      const clean = read(...file.split('/')).replace(/\/\*[\s\S]*?\*\//g, '');
      for (const m of clean.matchAll(/([^{}@]+)\{([^{}]+)\}/g)) {
        const disp = m[2].match(/display\s*:\s*([^;!}]+)(!important)?/i);
        if (!disp) continue;
        for (const sel of splitTopLevelSelectors(m[1])) {
          allRules.push({
            file,
            order: order++,
            sel,
            display: disp[1].trim(),
            important: Boolean(disp[2]),
            spec: calcSpec(sel),
          });
        }
      }
    }
    const hiddenContainers = [
      { name: '#front-menu', tokens: ['#front-menu', '.front-menu'] },
      { name: '#match-setup', tokens: ['#match-setup', '.front-setup'] },
      { name: '#front-maps', tokens: ['#front-maps', '.maps-view', '.fm-subview'] },
      { name: '#front-multiplayer', tokens: ['#front-multiplayer', '.mp-view', '.fm-subview'] },
      { name: '#front-continue', tokens: ['#front-continue', '.fm-cont'] },
      { name: '#mp-bar', tokens: ['#mp-bar', '.mp-bar'] },
      { name: '#mp-live-bar', tokens: ['#mp-live-bar', '.mp-rb', '.mp-row'] },
      { name: '#mp-snap-badge', tokens: ['#mp-snap-badge', '.mp-pill'] },
      { name: '#mp-public-group', tokens: ['#mp-public-group', '.mp-rb-seg'] },
      { name: '#mp-sdp-drawer', tokens: ['#mp-sdp-drawer', '.mp-sdp-drawer'] },
      { name: '#lobby-roster-comms-tabs', tokens: ['#lobby-roster-comms-tabs', '.fc-roster-comms-tabs'] },
      { name: '#mp-chat-panel', tokens: ['#mp-chat-panel', '.mp-chat-panel', '.fc-chat'] },
      { name: '#lobby-faction-brief', tokens: ['#lobby-faction-brief', '.fc-fb'] },
      { name: '#lobby-setup-pane', tokens: ['#lobby-setup-pane', '.lobby-left-pane'] },
      { name: '#lobby-mutators-pane', tokens: ['#lobby-mutators-pane', '.lobby-left-pane'] },
      { name: '#maps-detail-map', tokens: ['#maps-detail-map', '.maps-detail-map'] },
      { name: '#lobby-procedural-panel', tokens: ['#lobby-procedural-panel', '.maps-proc-panel'] },
      { name: '.lobby-select', tokens: ['.lobby-select'] },
    ];
    for (const target of hiddenContainers) {
      const matchesTarget = (sel) => {
        const last = sel.split(/\s+/).pop() || '';
        return target.tokens.some((tok) => last.includes(tok));
      };
      const showRules = allRules.filter(
        (r) => r.display !== 'none' && !r.sel.includes(':not([hidden])') && matchesTarget(r.sel)
      );
      const hideRules = allRules.filter(
        (r) =>
          r.display === 'none' &&
          r.sel.includes('[hidden]') &&
          !r.sel.includes(':not([hidden])') &&
          matchesTarget(r.sel)
      );
      assert.ok(hideRules.length > 0, `${target.name} has an explicit [hidden] { display: none } rule`);
      for (const show of showRules) {
        const beaten = hideRules.some(
          (hide) =>
            hide.important ||
            (!show.important &&
              (cmpSpec(hide.spec, show.spec) > 0 || (cmpSpec(hide.spec, show.spec) === 0 && hide.order > show.order)))
        );
        assert.ok(beaten, `${target.name}: "${show.sel}" (${show.file}) must not override [hidden]`);
      }
    }

    // 1280x720 (@media (max-width: 1420px)): wider team/role & difficulty stepper tracks and 18px chevrons
    const narrow1420 = extractMediaBlock(responsive, '@media (max-width: 1420px)');
    assert.match(
      narrow1420,
      /#match-setup \.fs-col-commanders \.lobby-slot-row\.fc-rr\s*\{[\s\S]*?grid-template-columns:\s*3px 18px minmax\(0,\s*1fr\) 138px 114px 102px;/
    );
    assert.match(narrow1420, /#match-setup \.fs-col-commanders \.fc-stp-btn\s*\{\s*width:\s*18px;\s*\}/);

    const short850 = extractMediaBlock(responsive, '@media (max-height: 850px)');
    assert.match(
      short850,
      /#match-setup\[data-room='true'\] #lobby-col-roster\[data-compact-panel='comms'\] \.fc-col-body\s*\{\s*overflow:\s*hidden;/
    );
  });

  test('Map Browser cancel reverts procedural edits even when procedural.enabled starts true, Siege clamps to 4P, and openMultiplayerJoin skips hidden focus', () => {
    const dom = installFrontEndHarness();
    try {
      const dialogs = new DialogsController();
      dialogs.openSkirmish({ view: 'setup' });

      // When procedural.enabled starts false, selecting Custom Seed + 6P and cancelling reverts everything
      assert.equal(dialogs.lobbyState.procedural.enabled, false);
      assert.equal(dialogs.lobbyState.mapId, 'rustbasin');
      dom.byId.get('btn-change-map').click();
      dom.byId.get('lobby-map-cards').querySelector('#btn-maps-custom-seed').click();
      dom.byId.get('proc-players-group').querySelector('[data-players="6"]').click();
      dom.byId.get('btn-maps-back').click();
      assert.equal(dialogs.lobbyState.procedural.enabled, false);
      assert.equal(dialogs.lobbyState.procedural.players, 2);
      assert.equal(dialogs.lobbyState.mapId, 'rustbasin');

      // Confirm a 2P Custom Seed first so procedural.enabled is ALREADY true before re-opening #front-maps
      dom.byId.get('btn-change-map').click();
      dom.byId.get('lobby-map-cards').querySelector('#btn-maps-custom-seed').click();
      dom.byId.get('proc-seed').value = '4242';
      dom.byId.get('proc-seed').dispatchEvent({ type: 'input', target: dom.byId.get('proc-seed') });
      dom.byId.get('btn-maps-confirm').click();

      assert.equal(dialogs.lobbyState.mapId, 'procedural');
      assert.equal(dialogs.lobbyState.procedural.enabled, true);
      assert.equal(dialogs.lobbyState.procedural.players, 2);
      assert.equal(dialogs.lobbyState.procedural.seed, 4242);
      const savedTeams = dialogs.lobbyState.slots.map((s) => s.allianceTeam);

      // Re-open #front-maps while procedural.enabled === true, mutate 6P + theme + seed, then cancel via Back
      dom.byId.get('btn-change-map').click();
      assert.equal(dialogs.frontViewHost.currentView, 'maps');
      dom.byId.get('proc-players-group').querySelector('[data-players="6"]').click();
      dom.byId.get('proc-theme-group').querySelector('[data-proc-theme="acid_marsh"]').click();
      dom.byId.get('proc-seed').value = '99999';
      dom.byId.get('proc-seed').dispatchEvent({ type: 'input', target: dom.byId.get('proc-seed') });
      assert.equal(dialogs.lobbyState.procedural.players, 6);

      dom.byId.get('btn-maps-back').click();
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs.lobbyState.mapId, 'procedural');
      assert.equal(dialogs.lobbyState.procedural.enabled, true);
      assert.equal(dialogs.lobbyState.procedural.players, 2);
      assert.equal(dialogs.lobbyState.procedural.theme, 'megacity');
      assert.equal(dialogs.lobbyState.procedural.seed, 4242);
      assert.equal(dialogs.lobbyState.procedural.seedText, '4242');
      assert.equal(dom.byId.get('proc-seed').value, '4242');
      assert.deepEqual(
        dialogs.lobbyState.slots.map((s) => s.allianceTeam),
        savedTeams
      );
      assert.equal(
        dom.byId.get('proc-players-group').querySelector('[data-players="2"]').classList.contains('active'),
        true
      );
      assert.equal(
        dom.byId.get('proc-players-group').querySelector('[data-players="6"]').classList.contains('active'),
        false
      );

      // Repeat mutation and cancel via Escape while #proc-seed is focused
      dom.byId.get('btn-change-map').click();
      dom.byId.get('proc-players-group').querySelector('[data-players="6"]').click();
      dom.byId.get('proc-seed').focus();
      dom.byId.get('proc-seed').value = '77777';
      dom.byId.get('proc-seed').dispatchEvent({ type: 'input', target: dom.byId.get('proc-seed') });
      dom.skirmishDialog.dispatchEvent({ type: 'keydown', key: 'Escape', target: dom.byId.get('proc-seed') });
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs.lobbyState.procedural.players, 2);
      assert.equal(dialogs.lobbyState.procedural.seed, 4242);
      assert.equal(dom.byId.get('proc-seed').value, '4242');

      // Siege 4P clamping when restoring a saved procedural map whose players exceeded 4
      dialogs._selectGameMode('siege_protocol');
      dom.byId.get('lobby-siege-include-skirmish').click();
      dom.byId.get('btn-change-map').click();
      dom.byId.get('lobby-map-cards').querySelector('#btn-maps-custom-seed').click();
      dom.byId.get('btn-maps-confirm').click();
      assert.equal(dialogs.lobbyState.mapId, 'procedural');

      // Switch to Skirmish, set procedural to 6P, then switch back to Siege
      dialogs._selectGameMode('skirmish');
      dialogs.lobbyState.procedural.players = 6;
      dialogs._selectGameMode('siege_protocol');
      assert.equal(dialogs.lobbyState.mapId, 'procedural');
      assert.equal(dialogs.lobbyState.procedural.enabled, true);
      assert.equal(dialogs.lobbyState.procedural.players, 4);
      assert.equal(
        dom.byId.get('proc-players-group').querySelector('[data-players="4"]').classList.contains('active'),
        true
      );
      assert.equal(dom.byId.get('proc-players-group').querySelector('[data-players="6"]').hidden, true);

      // openMultiplayerJoin lands on 'setup' and does not focus hidden #btn-mp-join or #mp-room-input
      dialogs.openMultiplayerJoin('MALF-4242');
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dom.byId.get('mp-room-input').value, 'MALF-4242');
      assert.notEqual(globalThis.document.activeElement, dom.byId.get('btn-mp-join'));
      assert.notEqual(globalThis.document.activeElement, dom.byId.get('mp-room-input'));
    } finally {
      dom.restore();
    }
  });
});
