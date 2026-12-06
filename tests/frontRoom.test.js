import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DialogsController } from '../src/ui/dialogs.js';
import { computeRoomReadySummary, formatFastLinkBadge, formatRoomStatusPill } from '../src/ui/frontRoom.js';

const ROOT = process.cwd();

function read(...parts) {
  return readFileSync(join(ROOT, ...parts), 'utf8');
}

function makeClassList(el) {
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
      const next = force === undefined ? !set.has(c) : Boolean(force);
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
      for (const c of String(str || '').split(/\s+/)) if (c) set.add(c);
    },
  };
}

function matchesSelector(el, sel) {
  const s = sel.trim();
  if (!s) return false;
  if (s.includes(',')) {
    return s.split(',').some((part) => matchesSelector(el, part));
  }
  if (s.startsWith('#')) return el.id === s.slice(1);
  if (s.startsWith('.')) return el.classList.contains(s.slice(1));
  const attrEq = s.match(/^\[data-([^=]+)="([^"]+)"\]$/);
  if (attrEq) {
    const camel = attrEq[1].replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
    return el.dataset?.[camel] === attrEq[2];
  }
  const attrOnly = s.match(/^\[data-([^\]]+)\]$/);
  if (attrOnly) {
    const camel = attrOnly[1].replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
    return el.dataset && el.dataset[camel] !== undefined;
  }
  if (s === '[role="tab"]') return el.getAttribute('role') === 'tab';
  return el.tagName === s.toUpperCase();
}

function createFakeEl(tagName = 'div', id = '') {
  const listeners = new Map();
  const el = {
    tagName: tagName.toUpperCase(),
    id,
    hidden: false,
    disabled: false,
    open: false,
    value: '',
    checked: false,
    tabIndex: 0,
    width: 240,
    height: 240,
    scrollTop: 0,
    scrollHeight: 100,
    isConnected: true,
    dataset: {},
    attributes: {},
    children: [],
    parentNode: null,
    parentElement: null,
    style: {
      _props: new Map(),
      setProperty(k, v) {
        this._props.set(k, String(v));
      },
      getPropertyValue(k) {
        return this._props.get(k) || '';
      },
      removeProperty(k) {
        this._props.delete(k);
      },
    },
    _className: '',
    get className() {
      return this._className;
    },
    set className(v) {
      this._className = String(v || '');
      this.classList._sync(this._className);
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
      this.attributes[k] = String(v);
      if (k === 'hidden') this.hidden = true;
    },
    getAttribute(k) {
      return this.attributes[k] ?? null;
    },
    removeAttribute(k) {
      delete this.attributes[k];
      if (k === 'hidden') this.hidden = false;
    },
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && child.parentNode !== this && Array.isArray(child.parentNode.children)) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      child.parentElement = this;
      this.children.push(child);
      return child;
    },
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    },
    replaceChildren(...nodes) {
      this._textContent = '';
      for (const ch of this.children) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      this.children.length = 0;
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
    dispatchEvent(evt) {
      const e = evt && typeof evt === 'object' ? evt : { type: String(evt) };
      e.target = e.target || this;
      e.preventDefault = e.preventDefault || (() => {});
      e.stopPropagation = e.stopPropagation || (() => {});
      let cur = this;
      while (cur) {
        for (const fn of cur._listeners?.get(e.type) || []) fn(e);
        cur = cur.parentNode;
      }
    },
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: this });
    },
    focus() {
      if (typeof globalThis.document === 'object' && globalThis.document) {
        globalThis.document.activeElement = this;
      }
    },
    blur() {
      if (typeof globalThis.document === 'object' && globalThis.document?.activeElement === this) {
        globalThis.document.activeElement = null;
      }
    },
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matchesSelector(cur, sel)) return cur;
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
          if (matchesSelector(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
    getContext: () => null,
    getBoundingClientRect: () => ({ width: 1440, height: 900, top: 0, left: 0, right: 1440, bottom: 900 }),
  };
  el._listeners = listeners;
  el.classList = makeClassList(el);
  return el;
}

function installRoomHarness() {
  const byId = new Map();
  const reg = (id, tag = 'div', cls = '', attrs = {}) => {
    const el = createFakeEl(tag, id);
    if (cls) el.className = cls;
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
  skirmishDialog.showModal = () => {
    skirmishDialog.open = true;
  };
  skirmishDialog.close = (rv = '') => {
    skirmishDialog.returnValue = rv;
    skirmishDialog.open = false;
    skirmishDialog.dispatchEvent({ type: 'close' });
  };

  const frontMenu = reg('front-menu', 'section');
  const frontModeList = reg('front-mode-list', 'div');
  frontMenu.append(
    frontModeList,
    reg('front-menu-top-chrome'),
    reg('btn-front-multiplayer', 'button'),
    reg('btn-front-guided', 'button')
  );

  const matchSetup = reg('match-setup', 'div');
  const setupMpBarSlot = reg('setup-mp-bar-slot');
  const mpBar = reg('mp-bar', 'section');
  mpBar.hidden = true;
  const mpLiveBar = reg('mp-live-bar', 'div', 'mp-row mp-rb');
  mpLiveBar.hidden = true;

  const mpRoomCodeBadge = reg('mp-room-code-badge', 'button', 'mp-room-badge nm');
  const badgeLbl = reg('', 'span', 'mp-btn-label');
  badgeLbl.textContent = 'MALF-XXXX';
  mpRoomCodeBadge.appendChild(badgeLbl);

  const btnMpCopyCode = reg('btn-mp-copy-code', 'button', 'bt mp-mini-btn');
  const copyCodeLbl = reg('', 'span', 'mp-btn-label');
  copyCodeLbl.textContent = 'COPY CODE';
  btnMpCopyCode.appendChild(copyCodeLbl);

  const btnMpCopyLink = reg('btn-mp-copy-link', 'button', 'bt mp-mini-btn');
  const copyLinkLbl = reg('', 'span', 'mp-btn-label');
  copyLinkLbl.textContent = 'COPY INVITE LINK';
  btnMpCopyLink.appendChild(copyLinkLbl);

  const mpStatusPill = reg('mp-status-pill', 'span', 'mp-status-pill mp-pill');
  const mpSnapBadge = reg('mp-snap-badge', 'span', 'mp-pill mp-snap-badge');
  mpSnapBadge.hidden = true;
  const mpBarDivider = reg('mp-bar-divider', 'span', 'mp-vr');
  mpBarDivider.hidden = true;
  const mpPublicGroup = reg('mp-public-group', 'div', 'seg mp-rb-seg');
  mpPublicGroup.hidden = true;
  const btnMpPublicToggle = reg('btn-mp-public-toggle', 'button', 'bt mp-public-toggle');
  btnMpPublicToggle.textContent = 'PUBLIC';
  const btnMpPrivateToggle = reg('btn-mp-private-toggle', 'button', 'bt on');
  btnMpPrivateToggle.textContent = 'PRIVATE';
  mpPublicGroup.append(btnMpPublicToggle, btnMpPrivateToggle);

  const mpSpectatorHostLabel = reg('mp-spectator-host-label', 'span', 'fs-rl3 mp-obs-label');
  mpSpectatorHostLabel.hidden = true;
  const btnMpSpectatorHost = reg('btn-mp-spectator-host', 'button', 'mp-sw', {
    role: 'switch',
    'aria-checked': 'false',
  });
  btnMpSpectatorHost.hidden = true;
  const btnMpSdpToggleLive = reg('btn-mp-sdp-toggle-live', 'button', 'bt mp-manual-btn', { 'aria-expanded': 'false' });
  const btnMpLeave = reg('btn-mp-leave', 'button', 'bt dg mp-leave-btn');

  mpLiveBar.append(
    mpRoomCodeBadge,
    btnMpCopyCode,
    btnMpCopyLink,
    mpStatusPill,
    mpSnapBadge,
    mpBarDivider,
    mpPublicGroup,
    mpSpectatorHostLabel,
    btnMpSpectatorHost,
    btnMpSdpToggleLive,
    btnMpLeave
  );

  const mpCallsignLiveDock = reg('mp-callsign-live-dock');
  mpCallsignLiveDock.hidden = true;
  const mpCallsignLive = reg('mp-callsign-live', 'input', 'fc-cin mp-callsign-live-input');
  mpCallsignLive.value = 'Commander';
  mpCallsignLiveDock.appendChild(mpCallsignLive);

  const setupMpSdpSlot = reg('setup-mp-sdp-slot');
  const mpSdpDrawer = reg('mp-sdp-drawer');
  mpSdpDrawer.hidden = true;
  setupMpSdpSlot.appendChild(mpSdpDrawer);
  mpBar.append(mpLiveBar, mpCallsignLiveDock, setupMpSdpSlot);
  setupMpBarSlot.appendChild(mpBar);

  const modeToggle = reg('lobby-gamemode-toggle', 'nav', '', { role: 'tablist' });
  for (const [id, mode] of [
    ['btn-gamemode-skirmish', 'skirmish'],
    ['btn-gamemode-siege', 'siege_protocol'],
    ['btn-gamemode-monolith', 'monolith_siege'],
    ['btn-gamemode-doomsday', 'superweapon_race'],
    ['btn-gamemode-nomadic', 'nomadic_mcv'],
    ['btn-gamemode-gauntlet', 'tactical_gauntlet'],
  ]) {
    modeToggle.appendChild(reg(id, 'button', 'fs-mtab', { role: 'tab', 'data-game-mode': mode }));
  }

  const mapPrev = reg('btn-map-prev', 'button');
  const mapNext = reg('btn-map-next', 'button');
  const changeMap = reg('btn-change-map', 'button');
  const includeSkirmish = reg('lobby-siege-include-skirmish', 'input');
  const mapCol = reg('', 'section', 'fs-col-battlefield lobby-theater-panel');
  mapCol.append(includeSkirmish, mapPrev, changeMap, mapNext);

  const rosterCount = reg('lobby-roster-count', 'span', 'lb fc-roster-line');
  const teamPresets = reg('lobby-team-presets', 'div', 'seg fc-hdr-seg');
  const rosterList = reg('lobby-roster-list', 'div', 'fc-roster');
  const factionBrief = reg('lobby-faction-brief', 'section', 'fc-fb');

  const mpChatPanel = reg('mp-chat-panel', 'section', 'lobby-panel mp-chat-panel fc-chat');
  mpChatPanel.hidden = true;
  const btnMpChatTranslate = reg('btn-mp-chat-translate', 'button', 'mp-sw on', {
    role: 'switch',
    'aria-checked': 'true',
  });
  const mpChatLog = reg('mp-chat-log', 'div', 'mp-chat-log');
  const mpChatInput = reg('mp-chat-input', 'input', 'mp-in mp-chat-input');
  const btnMpChatSend = reg('btn-mp-chat-send', 'button', 'bt mp-chat-send-btn');
  mpChatPanel.append(btnMpChatTranslate, mpChatLog, mpChatInput, btnMpChatSend);

  const creditsGroup = reg('lobby-credits-group', 'div');
  for (const cr of ['1000', '1500', '3000', '7500']) {
    creditsGroup.appendChild(reg('', 'button', 'lobby-seg-btn', { 'data-credits': cr }));
  }
  const optionsPanel = reg('', 'section', 'lobby-panel lobby-options-panel');
  optionsPanel.appendChild(creditsGroup);

  const siegePanel = reg('lobby-siege-panel', 'section', 'lobby-panel');
  const siegeVarGroup = reg('siege-variant-group', 'div');
  for (const v of ['endless', 'holdout_15', 'holdout_20']) {
    siegeVarGroup.appendChild(reg('', 'button', 'lobby-seg-btn', { 'data-siege-variant': v }));
  }
  siegePanel.appendChild(siegeVarGroup);

  const doomsdayPanel = reg('lobby-doomsday-panel', 'section', 'lobby-panel');
  const doomsdayCapGroup = reg('doomsday-cap-group', 'div');
  for (const v of ['1', '2', 'unlimited']) {
    doomsdayCapGroup.appendChild(reg('', 'button', 'lobby-seg-btn', { 'data-doomsday-cap': v }));
  }
  doomsdayPanel.appendChild(doomsdayCapGroup);

  const monolithPanel = reg('lobby-monolith-panel', 'section', 'lobby-panel');
  const monolithDurGroup = reg('monolith-duration-group', 'div');
  for (const v of ['900', '1200', '1500']) {
    monolithDurGroup.appendChild(reg('', 'button', 'lobby-seg-btn', { 'data-monolith-duration': v }));
  }
  const monolithRoleGroup = reg('monolith-role-group', 'div');
  for (const v of ['defender', 'attacker']) {
    monolithRoleGroup.appendChild(reg('', 'button', 'lobby-seg-btn', { 'data-monolith-role': v }));
  }
  monolithPanel.append(monolithRoleGroup, monolithDurGroup);

  const mutatorsHost = reg('lobby-mutators-host', 'div');
  const mutPanel = reg('', 'div', 'mutator-panel');
  const mutSwitch = reg('mut-relics', 'input', 'mutator-switch', { 'data-mutator': 'relics' });
  mutSwitch.checked = true;
  const mutSeg = reg('', 'button', 'mutator-seg-btn', { 'data-mutator': 'caches', 'data-value': 'standard' });
  mutPanel.append(mutSwitch, mutSeg);
  mutatorsHost.appendChild(mutPanel);
  const summaryPill = reg('lobby-summary-pill', 'div');
  const mpReadyCount = reg('mp-ready-count', 'span', 'nm mp-ready-count');
  mpReadyCount.hidden = true;
  const mpGuestWaitLabel = reg('mp-guest-wait-label', 'span', 'mp-footer-hint');
  mpGuestWaitLabel.hidden = true;
  const btnMpReady = reg('btn-mp-ready', 'button', 'bt mp-ready-btn');
  btnMpReady.hidden = true;
  const btnMpReadyLbl = reg('', 'span', 'mp-btn-label');
  btnMpReadyLbl.textContent = 'READY UP';
  btnMpReady.appendChild(btnMpReadyLbl);
  const btnMpLaunch = reg('btn-mp-launch', 'button', 'bt pr fs-dep');
  btnMpLaunch.hidden = true;
  const btnDeploy = reg('btn-deploy-skirmish', 'button', 'bt pr fs-dep');

  matchSetup.append(
    setupMpBarSlot,
    modeToggle,
    reg('setup-top-chrome'),
    reg('btn-setup-back', 'button'),
    mapCol,
    rosterCount,
    teamPresets,
    rosterList,
    factionBrief,
    mpChatPanel,
    siegePanel,
    doomsdayPanel,
    monolithPanel,
    optionsPanel,
    mutatorsHost,
    summaryPill,
    mpReadyCount,
    mpGuestWaitLabel,
    btnMpReady,
    btnMpLaunch,
    btnDeploy
  );

  const frontMp = reg('front-multiplayer', 'section');
  frontMp.append(
    reg('btn-mp-back', 'button'),
    reg('front-mp-top-chrome'),
    reg('mp-callsign', 'input'),
    reg('mp-qm-size'),
    reg('btn-mp-quickmatch', 'button'),
    reg('btn-mp-host', 'button'),
    reg('mp-room-input', 'input'),
    reg('btn-mp-join', 'button'),
    reg('btn-mp-sdp-toggle', 'button'),
    reg('front-mp-sdp-slot'),
    reg('mp-lobby-mode-filters'),
    reg('mp-open-lobbies-list')
  );

  const frontMaps = reg('front-maps', 'section');
  frontMaps.append(reg('front-maps-top-chrome'));

  skirmishDialog.append(
    frontMenu,
    matchSetup,
    frontMaps,
    frontMp,
    reg('lobby-history-badge'),
    reg('btn-lobby-settings', 'button')
  );

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevLs = globalThis.localStorage;
  const prevIn = globalThis.HTMLInputElement;
  const prevDlg = globalThis.HTMLDialogElement;

  const store = new Map();
  const mockLs = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const copiedTexts = [];

  globalThis.document = {
    body: createFakeEl('body'),
    activeElement: null,
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => (sel.startsWith('#') ? byId.get(sel.slice(1)) || null : skirmishDialog.querySelector(sel)),
    querySelectorAll: (sel) => skirmishDialog.querySelectorAll(sel),
    createElement: (tag) => createFakeEl(tag),
    addEventListener() {},
  };
  globalThis.window = {
    location: { href: 'https://malfuture.test/', search: '' },
    addEventListener() {},
  };
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      clipboard: {
        writeText: (txt) => {
          copiedTexts.push(txt);
          return Promise.resolve();
        },
      },
    },
    configurable: true,
    writable: true,
  });
  globalThis.localStorage = mockLs;
  globalThis.HTMLInputElement = { prototype: {} };
  globalThis.HTMLDialogElement = function () {};

  return {
    byId,
    copiedTexts,
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      if (prevNavDesc) {
        Object.defineProperty(globalThis, 'navigator', prevNavDesc);
      } else {
        delete globalThis.navigator;
      }
      globalThis.localStorage = prevLs;
      globalThis.HTMLInputElement = prevIn;
      globalThis.HTMLDialogElement = prevDlg;
    },
  };
}

describe('Issue #286: Front-end room setup with room bar, ready states and lobby comms', () => {
  test('index.html and CSS enforce #286 markup, remove #mp-offline-hint, size 1440x900 cleanly, and gate reduced motion', () => {
    const html = read('index.html');
    const mpCss = read('styles', 'hud', 'multiplayer.css');
    const setupCss = read('styles', 'hud', 'frontSetup.css');

    assert.ok(!html.includes('id="mp-offline-hint"'), '#mp-offline-hint removed from index.html');
    assert.ok(!read('src', 'ui', 'dialogs.ts').includes('mpOfflineHint'), 'mpOfflineHint removed from dialogs.ts');

    for (const id of [
      'mp-bar',
      'mp-live-bar',
      'mp-room-code-badge',
      'btn-mp-copy-code',
      'btn-mp-copy-link',
      'mp-status-pill',
      'mp-snap-badge',
      'mp-bar-divider',
      'mp-public-group',
      'btn-mp-public-toggle',
      'btn-mp-private-toggle',
      'mp-spectator-host-label',
      'btn-mp-spectator-host',
      'btn-mp-sdp-toggle-live',
      'btn-mp-leave',
      'mp-callsign-live-dock',
      'mp-callsign-live',
      'mp-chat-panel',
      'mp-chat-log',
      'btn-mp-chat-translate',
      'mp-chat-input',
      'btn-mp-chat-send',
      'mp-ready-count',
      'mp-guest-wait-label',
      'btn-mp-ready',
      'btn-mp-launch',
    ]) {
      assert.equal(html.match(new RegExp(`id="${id}"`, 'g'))?.length, 1, `exactly one #${id} in index.html`);
    }

    // #mp-callsign-live is outside #mp-live-bar (parked in #mp-callsign-live-dock)
    const liveBarStart = html.indexOf('id="mp-live-bar"');
    const dockStart = html.indexOf('id="mp-callsign-live-dock"');
    const callsignLiveAt = html.indexOf('id="mp-callsign-live"');
    assert.ok(liveBarStart > 0 && dockStart > liveBarStart && callsignLiveAt > dockStart);

    // 48px room bar (47px #mp-live-bar + 1px border), 308px preview in room mode, 92px chat log
    assert.match(setupCss, /#setup-mp-bar-slot \.mp-bar \{[\s\S]*?padding:\s*0;/);
    assert.match(mpCss, /#setup-mp-bar-slot \.mp-rb \{[\s\S]*?height:\s*47px;/);
    assert.match(mpCss, /#match-setup\[data-room='true'\] \.fs-pv[\s\S]*?height:\s*308px;/);
    assert.match(mpCss, /#mp-chat-log\.mp-chat-log \{[\s\S]*?height:\s*92px;/);

    // Reduced motion gates in multiplayer.css
    const rmHead = '@media (prefers-reduced-motion: reduce) {';
    const rmStart = mpCss.indexOf(rmHead);
    assert.ok(rmStart >= 0);
    const rmBlock = mpCss.slice(rmStart, mpCss.indexOf('\n}\n', rmStart));
    assert.match(rmBlock, /:where\(:root:not\(\[data-reduced-motion='false'\]\)\) #mp-bar \.mp-sw/);
    assert.match(mpCss, /:root\[data-reduced-motion='true'\] #mp-bar \.mp-sw/);
  });

  test('pure room helpers format status pill, fast link badge, and ready counts', () => {
    assert.deepEqual(
      formatRoomStatusPill({
        isHost: true,
        peerCount: 3,
        humanCount: 4,
        maxSlots: 6,
        rttMs: 38,
        connectionPhase: 'connected',
      }),
      { text: 'CONNECTED · 4/6 · 38MS', isPending: false }
    );
    assert.deepEqual(
      formatRoomStatusPill({
        isHost: true,
        peerCount: 0,
        humanCount: 1,
        maxSlots: 6,
        rttMs: 0,
        connectionPhase: 'hosting',
      }),
      { text: 'HOSTING · 1/6', isPending: false }
    );
    assert.deepEqual(formatFastLinkBadge({ snapNegotiated: true, dataChannelOpenMs: 24 }), {
      text: 'FAST LINK: ON · OPEN 24MS',
      active: true,
    });
    assert.deepEqual(
      computeRoomReadySummary([
        { type: 'human', ready: true },
        { type: 'human', ready: true },
        { type: 'human', ready: false },
        { type: 'ai', ready: true },
        { type: 'human', ready: true },
      ]),
      { readyCount: 3, totalHumans: 4, allReady: false, label: '3 / 4 READY' }
    );
  });

  test('host view: room bar actions, callsign row placement, spectator dock, ready launch gate, and comms XSS safety', () => {
    const dom = installRoomHarness();
    try {
      let publicCalls = 0;
      let spectatorCalls = 0;
      let leaveCalls = 0;
      let launchCalls = 0;
      const mySlotChanges = [];
      const hostSlotChanges = [];
      const sentChats = [];
      const translateToggles = [];

      const dialogs = new DialogsController({
        onTogglePublicLobby: () => publicCalls++,
        onToggleSpectatorHost: () => spectatorCalls++,
        onLeaveMultiplayer: () => leaveCalls++,
        onMultiplayerLaunch: () => launchCalls++,
        onMultiplayerMySlotChange: (p) => mySlotChanges.push(p),
        onMultiplayerHostSlotChange: (idx, p) => hostSlotChanges.push({ idx, p }),
        onMultiplayerChat: (text, scope) => sentChats.push({ text, scope }),
        onToggleChatTranslation: (v) => translateToggles.push(v),
      });

      const make6pSlots = (hostReady = true, guest2Ready = false) => [
        {
          slotIndex: 0,
          type: 'human',
          peerId: 'h',
          name: 'VANTA-7',
          faction: 'ironbloom',
          allianceTeam: 1,
          ready: hostReady,
          colorIndex: 0,
        },
        {
          slotIndex: 1,
          type: 'human',
          peerId: 'g1',
          name: 'KESTREL',
          faction: 'glassbone',
          allianceTeam: 1,
          ready: true,
          colorIndex: 1,
        },
        {
          slotIndex: 2,
          type: 'human',
          peerId: 'g2',
          name: 'ORBWEAVER',
          faction: 'chitin',
          allianceTeam: 1,
          ready: guest2Ready,
          colorIndex: 2,
        },
        {
          slotIndex: 3,
          type: 'ai',
          name: 'AI 4',
          faction: 'aurelia',
          aiDifficulty: 'hard',
          allianceTeam: 2,
          ready: true,
          colorIndex: 3,
        },
        {
          slotIndex: 4,
          type: 'human',
          peerId: 'g3',
          name: 'NULLSET',
          faction: 'rustborn',
          allianceTeam: 2,
          ready: true,
          colorIndex: 4,
        },
        {
          slotIndex: 5,
          type: 'ai',
          name: 'AI 6',
          faction: 'random',
          aiDifficulty: 'brutal',
          allianceTeam: 2,
          ready: true,
          colorIndex: 5,
        },
      ];

      dialogs.syncMultiplayerState({
        role: 'host',
        roomCode: 'MALF-7Q2K',
        localTeam: 0,
        peerCount: 3,
        rttMs: 38,
        connectionPhase: 'connected',
        snapNegotiated: false,
        publicMode: false,
        isSpectatorHost: false,
        gameMode: 'skirmish',
        mapId: 'six_sector_ring',
        slots: make6pSlots(true, false),
      });

      // Layout flags & room bar visibility
      assert.equal(dom.byId.get('match-setup').dataset.room, 'true');
      assert.equal(dom.byId.get('mp-bar').hidden, false);
      assert.equal(dom.byId.get('mp-live-bar').hidden, false);
      assert.equal(dom.byId.get('lobby-faction-brief').hidden, true);
      assert.equal(dom.byId.get('mp-chat-panel').hidden, false);
      assert.equal(dom.byId.get('mp-room-code-badge').textContent, 'MALF-7Q2K');
      assert.equal(dom.byId.get('mp-status-pill').textContent, 'CONNECTED · 4/6 · 38MS');
      assert.equal(dom.byId.get('mp-snap-badge').textContent, 'FAST LINK: OFF');

      // #mp-callsign-live moved into host's own roster row (row 0) and out of #mp-live-bar
      const rosterRows = dom.byId.get('lobby-roster-list').children;
      assert.equal(dom.byId.get('lobby-roster-list').dataset.room, 'true');
      assert.equal(rosterRows.length, 6);
      assert.equal(dom.byId.get('mp-live-bar').querySelector('#mp-callsign-live'), null);
      assert.equal(rosterRows[0].querySelector('#mp-callsign-live'), dom.byId.get('mp-callsign-live'));
      assert.equal(dom.byId.get('skirmish-dialog').querySelectorAll('#mp-callsign-live').length, 1);

      // Edit live callsign inside roster row
      const liveInput = dom.byId.get('mp-callsign-live');
      liveInput.value = 'VANTA-PRIME';
      liveInput.dispatchEvent({ type: 'change', target: liveInput });
      assert.deepEqual(mySlotChanges.pop(), { name: 'VANTA-PRIME' });

      // Other human rows lock faction stepper (with tooltip) and show READY / NOT READY
      assert.equal(rosterRows[1].querySelector('[data-slot-control="faction"]'), null);
      assert.ok(rosterRows[1].querySelector('.fc-fx').title.includes('Glassbone'));
      assert.equal(rosterRows[1].querySelector('.fc-rdy').textContent, 'READY');
      assert.equal(rosterRows[2].querySelector('.fc-rdy').textContent, 'NOT READY');

      // AI rows show faction stepper (with tooltip) and difficulty stepper
      assert.ok(rosterRows[3].querySelector('[data-slot-control="faction"]'));
      assert.ok(rosterRows[3].querySelector('[data-slot-control="faction"]').title.includes('Aurelia'));
      assert.ok(rosterRows[3].querySelector('[data-slot-control="diff"]'));
      rosterRows[3].querySelector('[data-slot-control="diff"]').querySelector('[data-step="1"]').click();
      assert.equal(hostSlotChanges.at(-1).idx, 3);

      // Footer ready count & Launch disabled until every human is ready
      assert.equal(dom.byId.get('mp-ready-count').textContent, '3 / 4 READY');
      assert.equal(dom.byId.get('btn-mp-ready').hidden, false);
      assert.equal(dom.byId.get('btn-mp-launch').hidden, false);
      assert.equal(dom.byId.get('btn-mp-launch').disabled, true);
      dom.byId.get('btn-mp-launch').click();
      assert.equal(launchCalls, 0);

      // Once all 4 humans are ready, Launch unlocks
      dialogs.syncMultiplayerState({ role: 'host', localTeam: 0, slots: make6pSlots(true, true) });
      assert.equal(dom.byId.get('mp-ready-count').textContent, '4 / 4 READY');
      assert.equal(dom.byId.get('btn-mp-launch').disabled, false);
      dom.byId.get('btn-mp-launch').click();
      assert.equal(launchCalls, 1);

      // Room bar buttons
      dom.byId.get('btn-mp-copy-code').click();
      assert.equal(dom.copiedTexts.at(-1), 'MALF-7Q2K');
      dom.byId.get('btn-mp-copy-link').click();
      assert.match(dom.copiedTexts.at(-1), /\?room=MALF-7Q2K$/);
      dom.byId.get('btn-mp-public-toggle').click();
      assert.equal(publicCalls, 1);
      dom.byId.get('btn-mp-spectator-host').click();
      assert.equal(spectatorCalls, 1);
      dom.byId.get('btn-mp-sdp-toggle-live').click();
      assert.equal(dom.byId.get('mp-sdp-drawer').hidden, false);
      assert.equal(dom.byId.get('btn-mp-sdp-toggle-live').getAttribute('aria-expanded'), 'true');
      dom.byId.get('btn-mp-leave').click();
      assert.equal(leaveCalls, 1);

      // Spectator host parks #mp-callsign-live safely in hidden dock with zero duplicate IDs
      dialogs.syncMultiplayerState({
        role: 'host',
        localTeam: -1,
        isSpectatorHost: true,
        slots: make6pSlots(true, true),
      });
      assert.equal(dom.byId.get('mp-callsign-live').parentNode, dom.byId.get('mp-callsign-live-dock'));
      assert.equal(dom.byId.get('skirmish-dialog').querySelectorAll('#mp-callsign-live').length, 1);
      assert.equal(dom.byId.get('btn-mp-ready').hidden, true);

      // Lobby comms: untrusted chat text + translation badge + toggle
      dialogs.appendMultiplayerChat({
        senderName: '<b>NULLSET</b>',
        senderTeam: 4,
        text: '<img src=x onerror=alert(1)> listos',
        translatedText: 'ready when you are',
        sourceLang: 'es',
      });
      const chatLine = dom.byId.get('mp-chat-log').children[0];
      assert.equal(chatLine.innerHTML, '');
      assert.equal(chatLine.querySelector('.mp-chat-sender').textContent, '<b>NULLSET</b>');
      assert.equal(chatLine.querySelector('.mp-chat-text').textContent, 'ready when you are');
      assert.equal(chatLine.querySelector('.mp-chat-trans-pill').textContent, 'ES → EN');

      dom.byId.get('btn-mp-chat-translate').click();
      assert.equal(translateToggles.at(-1), false);
      assert.equal(chatLine.querySelector('.mp-chat-text').textContent, '<img src=x onerror=alert(1)> listos');
      assert.equal(chatLine.querySelector('.mp-chat-trans-pill').textContent, 'ES · ORIG');

      dom.byId.get('mp-chat-input').value = '  gl hf  ';
      dom.byId.get('btn-mp-chat-send').click();
      assert.deepEqual(sentChats, [{ text: 'gl hf', scope: 'all' }]);
    } finally {
      dom.restore();
    }
  });

  test('guest view: locks mode tabs/setup controls, moves callsign into guest row, and swaps Launch for wait label', () => {
    const dom = installRoomHarness();
    try {
      const readyCalls = [];
      const dialogs = new DialogsController({
        onMultiplayerMySlotChange: (p) => readyCalls.push(p),
      });

      dialogs.syncMultiplayerState({
        role: 'guest',
        roomCode: 'MALF-G286',
        localTeam: 1,
        peerCount: 1,
        rttMs: 22,
        connectionPhase: 'connected',
        gameMode: 'superweapon_race',
        superweaponConfig: { catalystCap: '2', economyPace: 'fast', wonderCountdownSec: 150 },
        mapId: 'six_sector_ring',
        slots: [
          {
            slotIndex: 0,
            type: 'human',
            peerId: 'h',
            name: 'HostCmd',
            faction: 'ironbloom',
            allianceTeam: 1,
            ready: true,
            colorIndex: 0,
          },
          {
            slotIndex: 1,
            type: 'human',
            peerId: 'g',
            name: 'GuestCmd',
            faction: 'glassbone',
            allianceTeam: 2,
            ready: false,
            colorIndex: 1,
          },
          {
            slotIndex: 2,
            type: 'ai',
            name: 'AI 3',
            faction: 'chitin',
            aiDifficulty: 'hard',
            allianceTeam: 3,
            ready: true,
            colorIndex: 2,
          },
          {
            slotIndex: 3,
            type: 'open',
            name: 'Open Slot',
            faction: 'aurelia',
            allianceTeam: 4,
            ready: true,
            colorIndex: 3,
          },
        ],
      });

      // Host-only room bar controls hidden; room bar & status visible
      assert.equal(dom.byId.get('mp-bar').hidden, false);
      assert.equal(dom.byId.get('mp-public-group').hidden, true);
      assert.equal(dom.byId.get('btn-mp-public-toggle').hidden, true);
      assert.equal(dom.byId.get('btn-mp-spectator-host').hidden, true);
      assert.equal(dom.byId.get('mp-bar-divider').hidden, true);

      // Mode tabs show room mode and stay disabled/locked
      const doomsdayTab = dom.byId.get('btn-gamemode-doomsday');
      const skirmishTab = dom.byId.get('btn-gamemode-skirmish');
      assert.equal(doomsdayTab.classList.contains('on'), true);
      assert.equal(doomsdayTab.disabled, true);
      assert.equal(skirmishTab.disabled, true);
      skirmishTab.click();
      assert.equal(dialogs._getLobbyGameMode(), 'superweapon_race');

      // Battlefield, Rules, Credits, and Mutators are read-only / disabled for guests
      assert.equal(dom.byId.get('btn-map-prev').disabled, true);
      assert.equal(dom.byId.get('btn-map-next').disabled, true);
      assert.equal(dom.byId.get('btn-change-map').disabled, true);
      assert.equal(dom.byId.get('lobby-siege-include-skirmish').disabled, true);
      assert.equal(dom.byId.get('lobby-doomsday-panel').classList.contains('is-readonly'), true);
      assert.equal(
        dom.byId.get('lobby-mutators-host').querySelector('.mutator-panel').classList.contains('is-readonly'),
        true
      );
      for (const chk of dom.byId.get('lobby-mutators-host').querySelectorAll('.mutator-switch')) {
        assert.equal(chk.disabled, true);
      }
      for (const btn of dom.byId.get('lobby-credits-group').children) {
        assert.equal(btn.disabled, true);
      }
      const prevCredits = dialogs.lobbyState.startingCredits;
      dom.byId.get('lobby-credits-group').children[3].click();
      assert.equal(dialogs.lobbyState.startingCredits, prevCredits);

      // Guest callsign input moves into guest's own roster row (row 1); other rows locked
      const rows = dom.byId.get('lobby-roster-list').children;
      assert.equal(rows[1].querySelector('#mp-callsign-live'), dom.byId.get('mp-callsign-live'));
      assert.equal(rows[0].querySelector('[data-slot-control="faction"]'), null);
      assert.equal(rows[2].querySelector('[data-slot-control="diff"]'), null);

      // Footer shows ready count, READY UP, and guest wait label instead of Launch
      assert.equal(dom.byId.get('mp-ready-count').textContent, '1 / 2 READY');
      assert.equal(dom.byId.get('btn-mp-launch').hidden, true);
      assert.equal(dom.byId.get('mp-guest-wait-label').hidden, false);
      assert.equal(dom.byId.get('btn-mp-ready').hidden, false);
      dom.byId.get('btn-mp-ready').click();
      assert.deepEqual(readyCalls.pop(), { ready: true });

      // openMultiplayerJoin lands cleanly on Room setup ('setup' view)
      dialogs.openMultiplayerJoin('MALF-9999');
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs.mpRoomInput.value, 'MALF-9999');
    } finally {
      dom.restore();
    }
  });
});
