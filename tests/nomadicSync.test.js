import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { MAP_CATALOG, NOMAD_MAPS, SIM_DT, getMapsForMode } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import {
  PlaybackController,
  ReplayManager,
  REPLAY_SIM_VERSION,
  computeSimCheckpointHash,
} from '../src/game/replayManager.js';
import { ReplayEventTracker, buildReplaySummary } from '../src/game/replaySession.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { Simulation } from '../src/game/simulation.js';
import { NetSession } from '../src/net/netSync.js';
import {
  ALERT_MERGE_RADIUS,
  AlertStackModel,
  NOMADIC_ALERT_FAMILIES,
  alertFamilyFor,
  alertToastOptions,
} from '../src/ui/alertStack.js';
import { DialogsController } from '../src/ui/dialogs.js';
import { HUDController, getNomadicCaravanViewState } from '../src/ui/hud.js';
import { MinimapController, getVisibleHostileMcvTransits, getVisibleOasisBeacons } from '../src/ui/minimap.js';
import { ObserverHud } from '../src/ui/observerHud.js';
import { captureSkirmishSetup, normalizeSkirmishSetup, skirmishSetupToOptions } from '../src/ui/skirmishSetupStore.js';

function stepTicks(sim, ticks) {
  for (let i = 0; i < ticks; i++) {
    sim.step(SIM_DT);
  }
}

function stepSeconds(sim, sec) {
  stepTicks(sim, Math.round(sec / SIM_DT));
}

function makeNomadicSim(opts = {}) {
  const seed = opts.seed ?? 7203;
  const mapId = opts.mapId || 'caravan_wastes';
  const map = opts.map || generateMap(mapId, seed, opts.players ? { players: opts.players } : undefined);
  return new Simulation(map, {
    enableAI: opts.enableAI ?? false,
    seed,
    dayNightEnabled: false,
    weatherEnabled: false,
    gameMode: 'nomadic_mcv',
    nomadicConfig: {
      depletionRate: 'fast',
      suddenDeathMcv: true,
      maxYardCount: 1,
      buildingCap: 14,
      packDurationSec: 4.0,
      salvageRefundMult: 0.85,
      ...(opts.nomadicConfig || {}),
    },
    ...(opts.slots ? { slots: opts.slots } : {}),
    ...(opts.localTeam !== undefined ? { localTeam: opts.localTeam } : {}),
    ...(opts.isNetClient !== undefined ? { isNetClient: opts.isNetClient } : {}),
    ...(opts.mutators ? { mutators: opts.mutators } : {}),
  });
}

// =========================================================================
// Minimal DOM Harness for Lobby, Caravan HUD, Minimap & Observer HUD tests
// =========================================================================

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

function matchesSimpleSelector(node, sel) {
  const s = sel.trim();
  if (!s) return false;
  if (s.startsWith('#')) return node.id === s.slice(1);
  if (s.startsWith('.')) {
    return s
      .slice(1)
      .split('.')
      .every((c) => node.classList.contains(c));
  }
  const mAttr = s.match(/^([a-z0-9_-]*)\[([^=\]]+)(?:="([^"]*)")?\]$/i);
  if (mAttr) {
    if (mAttr[1] && node.tagName.toLowerCase() !== mAttr[1].toLowerCase()) return false;
    const val = node.getAttribute(mAttr[2]);
    return mAttr[3] !== undefined ? val === mAttr[3] : val !== null;
  }
  return node.tagName.toLowerCase() === s.toLowerCase();
}

function createTrackingCanvasCtx() {
  const calls = [];
  return {
    _calls: calls,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    save() {},
    restore() {},
    translate() {},
    scale() {},
    rotate() {},
    setTransform() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc(x, y, r) {
      calls.push({ op: 'arc', x, y, r, fillStyle: this.fillStyle, strokeStyle: this.strokeStyle });
    },
    rect() {},
    fillRect() {},
    strokeRect() {},
    clearRect() {},
    fill() {
      calls.push({ op: 'fill', fillStyle: this.fillStyle });
    },
    stroke() {
      calls.push({ op: 'stroke', strokeStyle: this.strokeStyle });
    },
    fillText() {},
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
  const style = { setProperty() {}, width: '' };
  const attrs = new Map();
  let _innerHTML = '';
  let _textContent = '';

  const el = {
    tagName: tag.toUpperCase(),
    id,
    _className: '',
    _ctx: null,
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
    parentNode: null,
    hidden: false,
    disabled: false,
    checked: false,
    type: '',
    value: '',
    min: '',
    max: '',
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
    },
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') _textContent += n;
        else if (n) this.appendChild(n);
      }
    },
    appendChild(child) {
      child.parentElement = this;
      child.parentNode = this;
      children.push(child);
      return child;
    },
    replaceChildren(...nodes) {
      for (const c of children) {
        c.parentElement = null;
        c.parentNode = null;
      }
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
    hasAttribute(k) {
      return attrs.has(k) || this.getAttribute(k) !== null;
    },
    removeAttribute(k) {
      attrs.delete(k);
      if (k.startsWith('data-')) {
        const key = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete dataset[key];
      }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      let stopped = false;
      const event = {
        type: evt?.type || 'click',
        target: evt?.target || this,
        currentTarget: this,
        preventDefault() {},
        stopPropagation() {
          stopped = true;
        },
        ...evt,
      };
      let cur = this;
      while (cur && !stopped) {
        event.currentTarget = cur;
        const arr = cur._listeners?.get(event.type) || [];
        for (const fn of [...arr]) fn(event);
        cur = cur.parentElement;
      }
      return true;
    },
    _listeners: listeners,
    click() {
      this.dispatchEvent({ type: 'click', target: this });
    },
    focus() {},
    blur() {},
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const selectors = sel.split(',').map((s) => s.trim());
      const walk = (node) => {
        for (const child of node.children) {
          if (selectors.some((s) => matchesSimpleSelector(child, s))) out.push(child);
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
      if (!this._ctx) this._ctx = createTrackingCanvasCtx();
      return this._ctx;
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 240, height: 160 };
    },
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
    },
  };
  el.classList = createClassList(el);
  if (id) attrs.set('id', id);
  return el;
}

function buildLobbyDomHarness() {
  const byId = new Map();
  const reg = (tag, id, attrs = {}) => {
    const el = createMockElement(tag, id);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (id) byId.set(id, el);
    return el;
  };

  const skirmishDialog = reg('dialog', 'skirmish-dialog');
  const lobbySubtitle = reg('p', 'lobby-subtitle');
  const lobbyGamemodeToggle = reg('div', 'lobby-gamemode-toggle');
  const btnSkirmish = reg('button', 'btn-gamemode-skirmish', {
    role: 'tab',
    'data-game-mode': 'skirmish',
    'aria-selected': 'true',
  });
  const btnSiege = reg('button', 'btn-gamemode-siege', {
    role: 'tab',
    'data-game-mode': 'siege_protocol',
    'aria-selected': 'false',
  });
  const btnDoomsday = reg('button', 'btn-gamemode-doomsday', {
    role: 'tab',
    'data-game-mode': 'superweapon_race',
    'aria-selected': 'false',
  });
  const btnNomadic = reg('button', 'btn-gamemode-nomadic', {
    role: 'tab',
    'data-game-mode': 'nomadic_mcv',
    'aria-selected': 'false',
  });
  lobbyGamemodeToggle.append(btnSkirmish, btnSiege, btnDoomsday, btnNomadic);

  const lobbyNomadicPanel = reg('section', 'lobby-nomadic-panel', { class: 'lobby-panel lobby-nomadic-panel' });
  lobbyNomadicPanel.hidden = true;
  const lobbyNomadicHint = reg('span', 'lobby-nomadic-hint');
  const nomadicDepletionGroup = reg('div', 'nomadic-depletion-group');
  const depFast = reg('button', '', { class: 'lobby-seg-btn active', 'data-nomadic-depletion': 'fast' });
  const depExtreme = reg('button', '', { class: 'lobby-seg-btn', 'data-nomadic-depletion': 'extreme' });
  nomadicDepletionGroup.append(depFast, depExtreme);

  const nomadicSuddenDeathGroup = reg('div', 'nomadic-sudden-death-group');
  const sdOn = reg('button', '', { class: 'lobby-seg-btn active', 'data-nomadic-sudden-death': 'on' });
  const sdOff = reg('button', '', { class: 'lobby-seg-btn', 'data-nomadic-sudden-death': 'off' });
  nomadicSuddenDeathGroup.append(sdOn, sdOff);

  const nomadicCapGroup = reg('div', 'nomadic-cap-group');
  const cap10 = reg('button', '', { class: 'lobby-seg-btn', 'data-nomadic-cap': '10' });
  const cap14 = reg('button', '', { class: 'lobby-seg-btn active', 'data-nomadic-cap': '14' });
  const cap20 = reg('button', '', { class: 'lobby-seg-btn', 'data-nomadic-cap': '20' });
  nomadicCapGroup.append(cap10, cap14, cap20);
  lobbyNomadicPanel.append(lobbyNomadicHint, nomadicDepletionGroup, nomadicSuddenDeathGroup, nomadicCapGroup);

  const lobbyMapTabs = reg('div', 'lobby-map-tabs');
  const tab2 = reg('button', 'tab-map-2p', { role: 'tab', 'data-category': '2' });
  const tab3 = reg('button', 'tab-map-3p', { role: 'tab', 'data-category': '3' });
  const tab4 = reg('button', 'tab-map-4p', { role: 'tab', 'data-category': '4' });
  const tab6 = reg('button', 'tab-map-6p', { role: 'tab', 'data-category': '6' });
  const tabSurv = reg('button', 'tab-map-survival', { role: 'tab', 'data-category': 'survival' });
  const tabProc = reg('button', 'tab-map-procedural', { role: 'tab', 'data-category': 'procedural' });
  lobbyMapTabs.append(tab2, tab3, tab4, tab6, tabSurv, tabProc);

  const lobbyPrebuiltPanel = reg('div', 'lobby-prebuilt-panel');
  const lobbyProceduralPanel = reg('div', 'lobby-procedural-panel');
  const lobbyMapCards = reg('div', 'lobby-map-cards');
  const lobbySummaryPill = reg('div', 'lobby-summary-pill');
  const btnDeploySkirmish = reg('button', 'btn-deploy-skirmish');
  const lobbyRosterList = reg('div', 'lobby-roster-list');
  const lobbyRosterCount = reg('span', 'lobby-roster-count');
  const lobbyTeamPresets = reg('div', 'lobby-team-presets');

  skirmishDialog.append(
    lobbySubtitle,
    lobbyGamemodeToggle,
    lobbyNomadicPanel,
    lobbyMapTabs,
    lobbyPrebuiltPanel,
    lobbyProceduralPanel,
    lobbyMapCards,
    lobbySummaryPill,
    btnDeploySkirmish,
    lobbyRosterList,
    lobbyRosterCount,
    lobbyTeamPresets
  );

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  const prevHtmlInput = globalThis.HTMLInputElement;
  const prevHtmlDialog = globalThis.HTMLDialogElement;
  globalThis.document = {
    documentElement: createMockElement('html'),
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => skirmishDialog.querySelector(sel),
    querySelectorAll: (sel) => skirmishDialog.querySelectorAll(sel),
    createElement: (tag) => createMockElement(tag),
    body: createMockElement('body'),
    addEventListener() {},
  };
  globalThis.window = {
    matchMedia: () => ({ matches: false }),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.HTMLInputElement = function HTMLInputElement() {};
  globalThis.HTMLDialogElement = function HTMLDialogElement() {};

  return {
    byId,
    skirmishDialog,
    lobbySubtitle,
    btnSkirmish,
    btnNomadic,
    lobbyNomadicPanel,
    lobbyNomadicHint,
    depFast,
    depExtreme,
    sdOn,
    sdOff,
    cap10,
    cap14,
    cap20,
    lobbyMapCards,
    lobbySummaryPill,
    btnDeploySkirmish,
    cleanup() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCancelRaf;
      globalThis.HTMLInputElement = prevHtmlInput;
      globalThis.HTMLDialogElement = prevHtmlDialog;
    },
  };
}

function buildHudDomHarness() {
  const byId = new Map();
  const reg = (tag, id, attrs = {}) => {
    const el = createMockElement(tag, id);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (id) byId.set(id, el);
    return el;
  };
  const app = reg('div', 'app');
  const overlayCanvas = reg('canvas', 'ui-overlay');
  const pill = reg('section', 'nomadic-caravan-pill', {
    class: 'pl nomadic-caravan-pill',
    'data-status': 'settled',
    'data-reserve-tone': 'ok',
  });
  pill.hidden = true;
  const statusEl = reg('span', 'nomadic-caravan-status');
  const footprintEl = reg('span', 'nomadic-caravan-footprint');
  const actionBtn = reg('button', 'nomadic-action-btn');
  const actionKey = reg('span', 'nomadic-action-key');
  actionKey.textContent = 'U';
  const actionLabel = reg('span', 'nomadic-action-label');
  actionLabel.textContent = 'PACK';
  actionBtn.append(actionKey, actionLabel);
  const intBar = reg('div', 'nomadic-integrity-bar');
  const intFill = reg('i', 'nomadic-integrity-fill');
  intBar.appendChild(intFill);
  const intText = reg('span', 'nomadic-integrity-text');
  const resBar = reg('div', 'nomadic-reserve-bar');
  const resFill = reg('i', 'nomadic-reserve-fill');
  resBar.appendChild(resFill);
  const resText = reg('span', 'nomadic-reserve-text');
  pill.append(statusEl, footprintEl, actionBtn, intBar, intText, resBar, resText);
  app.append(overlayCanvas, pill);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  const prevHtmlInput = globalThis.HTMLInputElement;
  const prevHtmlDialog = globalThis.HTMLDialogElement;
  globalThis.document = {
    documentElement: createMockElement('html'),
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => app.querySelector(sel),
    querySelectorAll: (sel) => app.querySelectorAll(sel),
    createElement: (tag) => createMockElement(tag),
    body: createMockElement('body'),
    addEventListener() {},
  };
  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.HTMLInputElement = function HTMLInputElement() {};
  globalThis.HTMLDialogElement = function HTMLDialogElement() {};

  return {
    byId,
    overlayCanvas,
    pill,
    statusEl,
    footprintEl,
    actionBtn,
    actionKey,
    actionLabel,
    intBar,
    intFill,
    intText,
    resBar,
    resFill,
    resText,
    cleanup() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCancelRaf;
      globalThis.HTMLInputElement = prevHtmlInput;
      globalThis.HTMLDialogElement = prevHtmlDialog;
    },
  };
}

function makeConnectedMesh(hostCallsign = 'NomadHost', guestCallsign = 'NomadGuest') {
  const peerSessions = new Map();
  let hostNet = null;
  const hostPeers = new Map();

  const hostRoom = {
    localPeerId: 'peer-host',
    peers: hostPeers,
    getPeers: () => [...hostPeers.values()],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 15,
    setMaxPeers() {},
    setInMatch() {},
    close() {},
    send(peerId, msg) {
      const g = peerSessions.get(peerId);
      if (g) g.room.onMessage('peer-host', JSON.parse(JSON.stringify(msg)));
      return true;
    },
    broadcast(msg, excludePeerId = null) {
      let sent = 0;
      for (const [pid, g] of peerSessions.entries()) {
        if (pid === excludePeerId) continue;
        g.room.onMessage('peer-host', JSON.parse(JSON.stringify(msg)));
        sent++;
      }
      return sent;
    },
    sendToHost() {
      return false;
    },
  };

  hostNet = new NetSession({ room: hostRoom, callsign: hostCallsign });
  hostNet.role = 'host';
  hostNet.localTeam = 0;
  hostNet.roomCode = 'NOMD-SYNC';
  hostNet._peerToSlot.set('peer-host', 0);

  const pid = 'peer-guest-1';
  const guestRoom = {
    localPeerId: pid,
    peers: new Map(),
    getPeers: () => [{ peerId: 'peer-host', callsign: hostNet.callsign }],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 15,
    setMaxPeers() {},
    setInMatch() {},
    close() {},
    send: () => false,
    broadcast: () => 0,
    sendToHost(msg) {
      hostNet.room.onMessage(pid, JSON.parse(JSON.stringify(msg)));
      return true;
    },
  };
  const guestNet = new NetSession({ room: guestRoom, callsign: guestCallsign });
  guestNet.role = 'guest';
  guestNet.roomCode = 'NOMD-SYNC';
  peerSessions.set(pid, guestNet);
  hostPeers.set(pid, { peerId: pid, callsign: guestCallsign });

  return {
    hostNet,
    guestNet,
    connectGuest() {
      guestRoom.onPeerJoined({ peerId: 'peer-host' });
      hostRoom.onPeerJoined({ peerId: pid, callsign: guestCallsign });
    },
  };
}

// =========================================================================
// 1. Lobby Options, Persistence & MP Lobby Sync (#203)
// =========================================================================

describe('Nomadic Protocol Lobby Options, Store & MP Config Sync (#203)', () => {
  test('index.html exposes Nomadic Protocol tab, settings panel, and topbar caravan pill', () => {
    const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
    assert.ok(html.includes('data-game-mode="nomadic_mcv"'));
    assert.ok(html.includes('id="lobby-nomadic-panel"'));
    assert.ok(html.includes('id="nomadic-depletion-group"'));
    assert.ok(html.includes('id="nomadic-sudden-death-group"'));
    assert.ok(html.includes('id="nomadic-cap-group"'));
    assert.ok(html.includes('id="nomadic-caravan-pill"'));
    assert.ok(html.includes('id="nomadic-action-btn"'));
  });

  test('getMapsForMode("nomadic_mcv") features caravan_wastes first + all compatible skirmish maps', () => {
    const maps = getMapsForMode('nomadic_mcv');
    assert.equal(maps[0].id, 'caravan_wastes');
    for (const skMap of MAP_CATALOG) {
      assert.ok(
        maps.some((m) => m.id === skMap.id),
        `Expected skirmish map ${skMap.id} in nomadic_mcv catalog`
      );
    }
    assert.ok(NOMAD_MAPS[0].supportedPlayers.includes(2));
    assert.ok(NOMAD_MAPS[0].supportedPlayers.includes(4));
    assert.ok(NOMAD_MAPS[0].supportedPlayers.includes(6));
  });

  test('DialogsController switches to nomadic_mcv, configures Depletion Rate / Sudden Death MCV / Footprint Cap, and lists caravan_wastes on 2P/4P/6P', () => {
    const dom = buildLobbyDomHarness();
    try {
      const dialogs = new DialogsController();
      assert.equal(dom.lobbyNomadicPanel.hidden, true);

      // Select Nomadic Protocol via tab button click
      dom.btnNomadic.click();
      assert.equal(dialogs._isNomadicMode(), true);
      assert.equal(dom.lobbyNomadicPanel.hidden, false);
      assert.equal(dom.lobbySubtitle.textContent, 'Nomadic Protocol');
      assert.equal(dom.btnDeploySkirmish.textContent, 'Deploy Nomadic');
      assert.equal(dialogs.lobbyState.mapId, 'caravan_wastes');

      // Change Depletion Rate -> Extreme, Sudden Death -> Off, Footprint Cap -> 10
      dom.depExtreme.click();
      dom.sdOff.click();
      dom.cap10.click();

      const opts = dialogs.getSkirmishOptions();
      assert.equal(opts.gameMode, 'nomadic_mcv');
      assert.equal(opts.nomadicConfig.depletionRate, 'extreme');
      assert.equal(opts.nomadicConfig.suddenDeathMcv, false);
      assert.equal(opts.nomadicConfig.buildingCap, 10);
      assert.match(dom.lobbyNomadicHint.textContent, /35% Reserves/);
      assert.match(dom.lobbyNomadicHint.textContent, /Standard Defeat/);
      assert.match(dom.lobbyNomadicHint.textContent, /Cap 10/);
      assert.match(dom.lobbySummaryPill.textContent, /Nomadic/);

      // caravan_wastes must be available on 2P, 4P, and 6P tabs alongside skirmish maps
      for (const cat of ['2', '4', '6']) {
        dialogs._selectMapCategory(cat);
        const cardIds = dom.lobbyMapCards.querySelectorAll('.lobby-map-card').map((c) => c.dataset.mapId);
        assert.ok(cardIds.includes('caravan_wastes'), `caravan_wastes missing on ${cat}P tab`);
        assert.ok(cardIds.length > 1, `skirmish maps missing on ${cat}P tab`);
        dialogs.lobbyState.mapId = 'caravan_wastes';
        assert.equal(dialogs._getActivePlayerCount(), Number(cat));
      }

      // Switching back to Skirmish hides panel and leaves caravan_wastes
      dom.btnSkirmish.click();
      assert.equal(dialogs._isNomadicMode(), false);
      assert.equal(dom.lobbyNomadicPanel.hidden, true);
      assert.notEqual(dialogs.lobbyState.mapId, 'caravan_wastes');
    } finally {
      dom.cleanup();
    }
  });

  test('skirmishSetupStore round-trips nomadic_mcv, nomadicConfig, and 2P/6P caravan_wastes player count', () => {
    const captured = captureSkirmishSetup(
      {
        gameMode: 'nomadic_mcv',
        nomadicConfig: {
          depletionRate: 'extreme',
          suddenDeathMcv: false,
          maxYardCount: 1,
          buildingCap: 20,
          packDurationSec: 4,
          salvageRefundMult: 0.85,
        },
        mapId: 'caravan_wastes',
        startingCredits: 3000,
        slots: [
          { isHuman: true, faction: 'ironbloom', allianceTeam: 1, colorIndex: 0 },
          { isHuman: false, faction: 'glassbone', difficulty: 'hard', allianceTeam: 2, colorIndex: 1 },
        ],
      },
      2
    );
    assert.equal(captured.gameMode, 'nomadic_mcv');
    assert.equal(captured.nomadicConfig?.depletionRate, 'extreme');
    assert.equal(captured.nomadicConfig?.suddenDeathMcv, false);
    assert.equal(captured.nomadicConfig?.buildingCap, 20);
    assert.equal(captured.players, 2);

    const normalized = normalizeSkirmishSetup(JSON.parse(JSON.stringify(captured)));
    assert.ok(normalized);
    assert.equal(normalized.gameMode, 'nomadic_mcv');
    assert.equal(normalized.players, 2);
    assert.equal(normalized.nomadicConfig?.buildingCap, 20);

    const opts = skirmishSetupToOptions(normalized);
    assert.equal(opts.gameMode, 'nomadic_mcv');
    assert.equal(opts.nomadicPlayers, 2);
    assert.equal(opts.nomadicConfig.depletionRate, 'extreme');
    assert.equal(opts.nomadicConfig.suddenDeathMcv, false);
  });

  test('NetSession syncs nomadicConfig across lobby updates, guest join, launchMatch, and mode switch', () => {
    const { hostNet, guestNet, connectGuest } = makeConnectedMesh('NomadHost', 'NomadGuest');
    let guestLobby = null;
    let guestMatch = null;
    let hostMatch = null;

    hostNet.onMatchStart = (p) => {
      hostMatch = p;
    };
    guestNet.onLobbyState = (st) => {
      guestLobby = st;
    };
    guestNet.onMatchStart = (p) => {
      guestMatch = p;
    };

    hostNet.lobbyState = hostNet._buildInitialLobbyState({
      gameMode: 'nomadic_mcv',
      nomadicConfig: { depletionRate: 'extreme', suddenDeathMcv: false, buildingCap: 10 },
      mapId: 'caravan_wastes',
      playerCount: 2,
    });
    connectGuest();

    assert.equal(guestLobby?.gameMode, 'nomadic_mcv');
    assert.equal(guestLobby?.nomadicConfig?.depletionRate, 'extreme');
    assert.equal(guestLobby?.nomadicConfig?.suddenDeathMcv, false);
    assert.equal(guestLobby?.nomadicConfig?.buildingCap, 10);

    hostNet.updateLobbyConfig({
      nomadicConfig: { depletionRate: 'fast', suddenDeathMcv: true, buildingCap: 20 },
    });
    assert.equal(guestLobby?.nomadicConfig?.depletionRate, 'fast');
    assert.equal(guestLobby?.nomadicConfig?.suddenDeathMcv, true);
    assert.equal(guestLobby?.nomadicConfig?.buildingCap, 20);

    // Switching back to skirmish clears nomadicConfig cleanly before launch
    hostNet.updateLobbyConfig({ gameMode: 'skirmish' });
    assert.equal(guestLobby?.gameMode, 'skirmish');
    assert.equal(guestLobby?.nomadicConfig, null);

    // Switch back to nomadic_mcv and launch match
    hostNet.updateLobbyConfig({
      gameMode: 'nomadic_mcv',
      nomadicConfig: { depletionRate: 'fast', suddenDeathMcv: true, buildingCap: 20 },
    });
    hostNet.launchMatch();
    assert.equal(hostMatch?.matchConfig?.gameMode, 'nomadic_mcv');
    assert.equal(guestMatch?.matchConfig?.gameMode, 'nomadic_mcv');
    assert.equal(guestMatch?.matchConfig?.nomadicConfig?.buildingCap, 20);
  });
});

// =========================================================================
// 2. Caravan HUD, 1-Click [U] Shortcut & FoW-Gated Minimap Beacons (#203)
// =========================================================================

describe('Caravan HUD Warnings, 1-Click [U] Pack/Jump & FoW-Gated Minimap Beacons (#203)', () => {
  test('getNomadicCaravanViewState tracks integrity, status transitions, and amber/red warnings below 20% local reserves', () => {
    const sim = makeNomadicSim({ seed: 7210, players: 2 });
    const mcv = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
    assert.ok(mcv, 'Expected Caravan Start MCV');

    // MCV in transit before deployment
    const transitView = getNomadicCaravanViewState(sim, 0);
    assert.equal(transitView.visible, true);
    assert.equal(transitView.statusKey, 'transit');
    assert.equal(transitView.actionLabel, 'JUMP');
    assert.equal(transitView.integrityPct, 100);

    // Deploy MCV -> Yard settled -> reserves start near 100%
    const yard = sim.deployMcv(0, mcv.id);
    assert.ok(yard);
    stepSeconds(sim, 3.0);
    const settledView = getNomadicCaravanViewState(sim, 0);
    assert.equal(settledView.statusKey, 'settled');
    assert.equal(settledView.actionLabel, 'PACK');
    assert.equal(settledView.reserveTone, 'ok');
    assert.equal(settledView.isLowReserve, false);
    assert.ok(settledView.reservePct >= 80, `Expected full reserves near spawn, got ${settledView.reservePct}%`);

    // Drain local crystals/seeps/scrap to ~15% -> amber warning (< 20%)
    const hx = yard.x;
    const hz = yard.z;
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const wx = (tx + 0.5) * TILE_SIZE;
        const wz = (tz + 0.5) * TILE_SIZE;
        if (Math.hypot(wx - hx, wz - hz) <= 38) {
          const idx = tz * MAP_SIZE + tx;
          sim.crystalSim.amount[idx] = Math.floor(sim.crystalSim.amount[idx] * 0.15);
        }
      }
    }
    for (const n of sim.map.seepNodes || []) {
      const wx = (n.tx + 0.5) * TILE_SIZE;
      const wz = (n.tz + 0.5) * TILE_SIZE;
      if (Math.hypot(wx - hx, wz - hz) <= 38) n.reserve = Math.floor((n.reserve || 0) * 0.15);
    }
    for (const sf of sim.scrapFields || []) {
      if (Math.hypot(sf.x - hx, sf.z - hz) <= 46) sf.amount = Math.floor((sf.amount || 0) * 0.15);
    }
    const amberView = getNomadicCaravanViewState(sim, 0);
    assert.ok(amberView.reservePct > 10 && amberView.reservePct < 20, `Expected 11-19%, got ${amberView.reservePct}%`);
    assert.equal(amberView.reserveTone, 'warn');
    assert.equal(amberView.isLowReserve, true);

    // Drain to <= 5% -> red critical warning
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const wx = (tx + 0.5) * TILE_SIZE;
        const wz = (tz + 0.5) * TILE_SIZE;
        if (Math.hypot(wx - hx, wz - hz) <= 38) {
          sim.crystalSim.amount[tz * MAP_SIZE + tx] = 0;
        }
      }
    }
    for (const sf of sim.scrapFields || []) {
      if (Math.hypot(sf.x - hx, sf.z - hz) <= 46) sf.amount = 0;
    }
    const redView = getNomadicCaravanViewState(sim, 0);
    assert.equal(redView.reservePct, 0);
    assert.equal(redView.reserveTone, 'danger');
    assert.equal(redView.isLowReserve, true);

    // Packing Yard reflects packing status
    sim.startPackYard(0, yard.id);
    stepSeconds(sim, 1.0);
    const packingView = getNomadicCaravanViewState(sim, 0);
    assert.equal(packingView.statusKey, 'packing');
    assert.match(packingView.statusText, /^PACKING /);
    assert.equal(packingView.actionLabel, 'JUMP');

    // Non-nomadic mode hides Caravan HUD
    const skirmishSim = new Simulation(generateMap('rustbasin', 1337), { enableAI: false, gameMode: 'skirmish' });
    assert.equal(getNomadicCaravanViewState(skirmishSim, 0).visible, false);
  });

  test('HUDController caches #nomadic-caravan-pill DOM writes (#227) and wires 1-click [U] shortcut', () => {
    const dom = buildHudDomHarness();
    let packJumpCalls = 0;
    let jumpTargets = [];
    try {
      const hud = new HUDController(dom.overlayCanvas, {
        onNomadicPackOrJump: () => {
          packJumpCalls++;
        },
        onJumpToTarget: (pos) => {
          jumpTargets.push(pos);
        },
      });
      const sim = makeNomadicSim({ seed: 7215, players: 2 });
      const mcv = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
      const yard = sim.deployMcv(0, mcv.id);
      stepSeconds(sim, 3.0);

      hud._updateNomadicCaravanHud(sim, {});
      assert.equal(dom.pill.hidden, false);
      assert.equal(dom.actionLabel.textContent, 'PACK');
      assert.equal(dom.actionKey.textContent, 'U');

      // Steady-state re-invocation must not rewrite textContent when nothing changed
      let textWrites = 0;
      const origDesc = Object.getOwnPropertyDescriptor(dom.statusEl, 'textContent');
      const statusProxy = dom.statusEl;
      let val = statusProxy.textContent;
      Object.defineProperty(statusProxy, 'textContent', {
        get: () => val,
        set: (v) => {
          textWrites++;
          val = v;
        },
      });
      hud._updateNomadicCaravanHud(sim, {});
      assert.equal(textWrites, 0, 'Steady-state _updateNomadicCaravanHud must skip redundant DOM writes');
      if (origDesc) Object.defineProperty(statusProxy, 'textContent', origDesc);

      // Keybind update flows to [U] keycap
      hud.setKeybinds({ packDeploy: 'KeyK' });
      hud._updateNomadicCaravanHud(sim, {});
      assert.equal(dom.actionKey.textContent, 'K');

      // 1-click shortcut triggers onNomadicPackOrJump without bubbling to pill jump
      dom.actionBtn.click();
      assert.equal(packJumpCalls, 1);
      assert.equal(jumpTargets.length, 0);

      // Clicking pill body jumps to Yard
      dom.pill.click();
      assert.equal(jumpTargets.length, 1);
      assert.ok(Math.hypot(jumpTargets[0].x - yard.x, jumpTargets[0].z - yard.z) < 1);
    } finally {
      dom.cleanup();
    }
  });

  test('Minimap Oasis Bloom beacons & strictly FoW-gated hostile MCV transit pings + alertStack merging', () => {
    const sim = makeNomadicSim({ seed: 7220, players: 2 });
    const enemyMcv = sim.units.find((u) => u.team === 1 && u.type === 'mcv');
    assert.ok(enemyMcv);

    // 1. Trigger Oasis Bloom -> visible on minimap beacons
    const oasis = sim.nomadic.triggerOasisBloom({ tx: 60, tz: 60 });
    assert.ok(oasis);
    const beacons = getVisibleOasisBeacons(sim, 0, false);
    assert.equal(beacons.length, 1);
    assert.equal(beacons[0].tx, 60);
    assert.equal(beacons[0].tz, 60);

    // 2. Strict FoW on hostile MCV transit pings:
    // Move enemy MCV into dark unexplored fog
    enemyMcv.x = 120;
    enemyMcv.z = 120;
    const etx = Math.floor(enemyMcv.x / TILE_SIZE);
    const etz = Math.floor(enemyMcv.z / TILE_SIZE);
    const idx = etz * MAP_SIZE + etx;

    sim.fog.grid[idx] = 0; // Unexplored
    assert.equal(getVisibleHostileMcvTransits(sim, 0, false).length, 0, 'Must not leak MCV in unexplored fog');

    sim.fog.grid[idx] = 1; // Explored-only shroud
    assert.equal(getVisibleHostileMcvTransits(sim, 0, false).length, 0, 'Must not leak MCV in explored-only shroud');

    // Live vision (fog === 2) but concealed in Stealth Bio-Park
    sim.fog.grid[idx] = 2;
    enemyMcv.inStealthPark = true;
    assert.equal(getVisibleHostileMcvTransits(sim, 0, false).length, 0, 'Must not leak concealed MCV');

    // Live vision and un-concealed -> visible!
    enemyMcv.inStealthPark = false;
    const visibleTransits = getVisibleHostileMcvTransits(sim, 0, false);
    assert.equal(visibleTransits.length, 1);
    assert.equal(visibleTransits[0].team, 1);

    // Observer (ignoreFog = true) sees all MCVs
    assert.ok(getVisibleHostileMcvTransits(sim, -1, true).length >= 2);

    // environmentAndFog emits FoW-gated 'mcv_transit' alertPing when hostile MCV enters live vision
    const beforeTransitPings = sim.alertPings.filter((p) => p.kind === 'mcv_transit').length;
    enemyMcv.wasVisibleToLocal = false;
    sim.fog.revealCircle(etx, etz, 6);
    // Keep unit near friendly sight by spawning a temporary scout or placing friendly unit nearby
    const scout = sim.spawnUnit(0, 'scout', enemyMcv.x + 2, enemyMcv.z, 0);
    assert.ok(scout);
    stepTicks(sim, 4);
    const afterTransitPings = sim.alertPings.filter((p) => p.kind === 'mcv_transit').length;
    assert.ok(afterTransitPings > beforeTransitPings, 'Expected FoW-gated mcv_transit ping when scout sees enemy MCV');

    // AlertStack classification and spatial merging
    assert.ok(NOMADIC_ALERT_FAMILIES.has('oasis_bloom'));
    assert.ok(NOMADIC_ALERT_FAMILIES.has('mcv_transit'));
    assert.equal(alertFamilyFor('oasis_bloom', 'oasis'), 'oasis_bloom');
    assert.equal(alertFamilyFor('mcv_transit', 'mcv_transit'), 'mcv_transit');
    const oasisOpts = alertToastOptions('oasis_bloom', 'oasis', oasis.x, oasis.z);
    assert.equal(oasisOpts.family, 'oasis_bloom');
    assert.equal(oasisOpts.jump, true);

    const stack = new AlertStackModel(4, ALERT_MERGE_RADIUS);
    const first = stack.push(
      {
        title: 'HOSTILE MCV IN TRANSIT',
        tone: 'danger',
        ttlMs: 6000,
        family: 'mcv_transit',
        x: 100,
        z: 100,
        jump: true,
      },
      1000
    );
    assert.equal(first.merged, false);
    const second = stack.push(
      {
        title: 'HOSTILE MCV IN TRANSIT',
        tone: 'danger',
        ttlMs: 6000,
        family: 'mcv_transit',
        x: 112,
        z: 104,
        jump: true,
      },
      2500
    );
    assert.equal(second.merged, true);
    assert.equal(stack.live(3000).length, 1);

    // MinimapController renders beacons + transits cleanly
    const prevDoc = globalThis.document;
    globalThis.document = {
      getElementById: () => null,
      createElement: (tag) => createMockElement(tag),
    };
    try {
      const mmCanvas = createMockElement('canvas', 'minimap');
      const minimap = new MinimapController(mmCanvas);
      minimap.render(sim, null, 1.5, { ignoreFog: false });
      assert.ok(mmCanvas.getContext()._calls.length > 0);
    } finally {
      globalThis.document = prevDoc;
    }
  });
});

// =========================================================================
// 3. Save/Load, Replay v2 & P2P Parity (#203)
// =========================================================================

describe('Nomadic Protocol Save/Load, Replay v2 & P2P Parity (#203)', () => {
  test('Save/Load mid-relocation preserves packing Yard, deploying Yard, mid-transit MCV, and Oasis Blooms', () => {
    const simA = makeNomadicSim({ seed: 7230, players: 2 });
    const mcv0 = simA.units.find((u) => u.team === 0 && u.type === 'mcv');
    const mcv1 = simA.units.find((u) => u.team === 1 && u.type === 'mcv');
    assert.ok(mcv0 && mcv1);

    // Team 0 deploys Yard, upgrades tier to 3, then starts packing (mid-pack!)
    const yard0 = simA.deployMcv(0, mcv0.id);
    assert.ok(yard0);
    stepSeconds(simA, 3.0);
    yard0.yardTier = 3;
    assert.equal(simA.startPackYard(0, yard0.id), true);
    stepSeconds(simA, 1.8); // ~45% pack progress
    assert.equal(yard0.packing, true);
    assert.ok(yard0.packProgress > 0.3 && yard0.packProgress < 0.8);

    // Team 1 issues move order to MCV (mid-transit MCV with waypoints!)
    mcv1.yardTier = 2;
    simA.executeNetCommand(1, 'move', { unitIds: [mcv1.id], x: 140, z: 140 });
    stepTicks(simA, 6);

    // Trigger an Oasis Bloom so activeOases + Oasis Scrap + Starfire crystals are live
    const oasis = simA.nomadic.triggerOasisBloom({ tx: 65, tz: 65 });
    assert.ok(oasis);

    const saved = simA.serializeState();
    const simB = makeNomadicSim({ seed: 7230, players: 2 });
    simB.restoreState(saved);

    // Verify Nomadic state & active Oases round-trip
    assert.deepEqual(simB.nomadic.getState(), simA.nomadic.getState());
    assert.equal(simB.nomadic.activeOases.length, 1);
    assert.equal(simB.scrapFields.length, simA.scrapFields.length);
    assert.ok(simB.scrapFieldById.get(oasis.scrapFieldId));

    // Verify packing Yard & mid-transit MCV state preserved identically
    const yard0B = simB.buildings.find((b) => b.id === yard0.id);
    assert.ok(yard0B);
    assert.equal(yard0B.packing, true);
    assert.ok(Math.abs(yard0B.packProgress - yard0.packProgress) < 1e-6);
    assert.equal(yard0B.packDuration, yard0.packDuration);
    assert.equal(yard0B.yardTier, 3);

    const mcv1B = simB.units.find((u) => u.id === mcv1.id);
    assert.ok(mcv1B);
    assert.equal(mcv1B.yardTier, 2);
    assert.ok(Math.abs(mcv1B.x - mcv1.x) < 1e-4);

    // Step both simulations forward -> packing completes on exact same tick & preserves yardTier === 3
    stepSeconds(simA, 3.0);
    stepSeconds(simB, 3.0);
    assert.equal(computeSimCheckpointHash(simB), computeSimCheckpointHash(simA));
    const packedMcvA = simA.units.find((u) => u.team === 0 && u.type === 'mcv');
    const packedMcvB = simB.units.find((u) => u.team === 0 && u.type === 'mcv');
    assert.ok(packedMcvA && packedMcvB);
    assert.equal(packedMcvB.yardTier, 3);
    assert.equal(simB.nomadic.teamRelocations[0], 1);
  });

  test('Save/Load while Yard is deploying preserves _deployHpRatio and completes identically', () => {
    const simA = makeNomadicSim({ seed: 7235, players: 2 });
    const mcv0 = simA.units.find((u) => u.team === 0 && u.type === 'mcv');
    mcv0.hp = Math.round(mcv0.maxHp * 0.6);
    const deployingYard = simA.deployMcv(0, mcv0.id);
    assert.ok(deployingYard);
    stepSeconds(simA, 0.8);
    assert.ok(deployingYard.buildProgress < 1.0);
    assert.ok(typeof deployingYard._deployHpRatio === 'number');

    const saved = simA.serializeState();
    const simB = makeNomadicSim({ seed: 7235, players: 2 });
    simB.restoreState(saved);

    const yardB = simB.buildings.find((b) => b.id === deployingYard.id);
    assert.ok(yardB);
    assert.ok(Math.abs(yardB._deployHpRatio - deployingYard._deployHpRatio) < 1e-6);

    stepSeconds(simA, 2.0);
    stepSeconds(simB, 2.0);
    assert.equal(computeSimCheckpointHash(simB), computeSimCheckpointHash(simA));
  });

  test('P2P host -> guest snapshots round-trip NomadicState, Oasis Blooms, packing Yards, and mid-transit MCVs', () => {
    const hostSim = makeNomadicSim({ seed: 7240, players: 2, localTeam: 0 });
    const guestSim = makeNomadicSim({ seed: 7240, players: 2, localTeam: 1, isNetClient: true });

    // Deploy team 0 Yard, start packing; trigger Oasis Bloom; move team 1 MCV
    const mcv0 = hostSim.units.find((u) => u.team === 0 && u.type === 'mcv');
    const mcv1 = hostSim.units.find((u) => u.team === 1 && u.type === 'mcv');
    const yard0 = hostSim.deployMcv(0, mcv0.id);
    stepSeconds(hostSim, 3.0);
    yard0.yardTier = 2;
    hostSim.startPackYard(0, yard0.id);
    stepSeconds(hostSim, 1.2);

    mcv1.yardTier = 3;
    hostSim.executeNetCommand(1, 'move', { unitIds: [mcv1.id], x: 150, z: 150 });
    stepTicks(hostSim, 4);
    const oasis = hostSim.nomadic.triggerOasisBloom({ tx: 70, tz: 70 });
    assert.ok(oasis);

    // Full snapshot sync
    const fullSnap = hostSim.packNetSnapshot();
    guestSim.applyNetSnapshot(fullSnap);

    assert.equal(guestSim.gameMode, 'nomadic_mcv');
    assert.deepEqual(guestSim.nomadic.getState(), hostSim.nomadic.getState());
    assert.equal(guestSim.nomadic.activeOases.length, 1);
    assert.ok(guestSim.scrapFieldById.get(oasis.scrapFieldId));

    const guestYard0 = guestSim.buildings.find((b) => b.id === yard0.id);
    assert.ok(guestYard0);
    assert.equal(guestYard0.packing, true);
    assert.ok(guestYard0.packProgress > 0);
    assert.equal(guestYard0.yardTier, 2);
    assert.ok(guestYard0.buildAnim < 1.0);

    const guestMcv1 = guestSim.units.find((u) => u.id === mcv1.id);
    assert.ok(guestMcv1);
    assert.equal(guestMcv1.yardTier, 3);

    // Delta snapshot after pack completes -> guest sees packed MCV & relocation increment
    stepSeconds(hostSim, 3.5);
    const deltaSnap = hostSim.packNetSnapshot(fullSnap, 0);
    const reconstructed = reconstructFullNetSnapshot(fullSnap, deltaSnap);
    guestSim.applyNetSnapshot(reconstructed);

    assert.equal(guestSim.nomadic.teamRelocations[0], 1);
    const guestPackedMcv = guestSim.units.find((u) => u.team === 0 && u.type === 'mcv');
    assert.ok(guestPackedMcv);
    assert.equal(guestPackedMcv.yardTier, 2);
  });

  test('Replay v2 records mcv_relocate & oasis_bloom markers, covers NomadicState in checkpoint hash, and seeks deterministically', () => {
    const nomadicConfig = { depletionRate: 'extreme', suddenDeathMcv: true, buildingCap: 10 };
    const sim = makeNomadicSim({ seed: 7250, players: 2, nomadicConfig });
    const tracker = new ReplayEventTracker();
    const mgr = new ReplayManager();
    const header = {
      simVersion: REPLAY_SIM_VERSION,
      mapId: 'caravan_wastes',
      seed: 7250,
      gameMode: 'nomadic_mcv',
      nomadicConfig: { depletionRate: 'extreme', suddenDeathMcv: true, buildingCap: 10 },
      matchConfig: {
        gameMode: 'nomadic_mcv',
        nomadicConfig: { depletionRate: 'extreme', suddenDeathMcv: true, buildingCap: 10 },
      },
      teams: sim.teams.map((t) => ({
        id: t.id,
        name: t.name,
        faction: t.faction,
        allianceTeam: t.allianceTeam,
        colorIndex: t.colorIndex,
        isHuman: t.isHuman,
        difficulty: t.difficulty,
      })),
    };
    mgr.startRecording(header);
    mgr.recordCheckpoint(0, computeSimCheckpointHash(sim));
    const events = [];

    const runTick = (cmdList = []) => {
      for (const c of cmdList) {
        sim.executeNetCommand(c.team, c.cmd, c.payload);
        mgr.recordCommand(sim.tick, c.team, c.cmd, c.payload);
      }
      sim.step(SIM_DT);
      for (const ev of tracker.collect(sim)) {
        events.push(ev);
        mgr.recordEvent(ev);
      }
    };

    // Deploy MCV, wait for deploy, then packYard -> mcv_relocate timeline marker
    const mcv0 = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
    runTick([{ team: 0, cmd: 'deployMcv', payload: { unitIds: [mcv0.id] } }]);
    for (let i = 0; i < 60; i++) runTick();
    const yard0 = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
    assert.ok(yard0);
    runTick([{ team: 0, cmd: 'packYard', payload: { buildingId: yard0.id } }]);
    for (let i = 0; i < 95; i++) runTick();

    // Advance naturally until the first Migration Director Oasis Bloom triggers (~145s) -> oasis_bloom timeline marker
    const hashBeforeOasis = computeSimCheckpointHash(sim);
    for (let i = 0; i < 2960 && sim.nomadic.activeOases.length === 0; i++) runTick();
    const hashAfterOasis = computeSimCheckpointHash(sim);
    assert.ok(sim.nomadic.activeOases.length >= 1, 'Expected natural Oasis Bloom during replay recording');
    assert.notEqual(hashAfterOasis, hashBeforeOasis, 'Checkpoint hash must reflect Oasis Bloom');

    assert.ok(
      events.some((e) => e.type === 'mcv_relocate' && e.team === 0),
      'Expected mcv_relocate timeline event'
    );
    assert.ok(
      events.some((e) => e.type === 'oasis_bloom'),
      'Expected oasis_bloom timeline event'
    );

    const endTick = sim.tick;
    const endHash = computeSimCheckpointHash(sim);
    mgr.recordCheckpoint(endTick, endHash);
    const replay = mgr.stopRecording(endTick, buildReplaySummary(sim));
    assert.equal(replay.header.matchConfig.gameMode, 'nomadic_mcv');
    assert.equal(replay.header.matchConfig.nomadicConfig.buildingCap, 10);

    // Replay playback & seek parity
    const playbackSim = makeNomadicSim({
      seed: 7250,
      players: 2,
      nomadicConfig: { depletionRate: 'extreme', suddenDeathMcv: true, buildingCap: 10 },
    });
    const pb = new PlaybackController(replay, { sim: playbackSim });
    pb.seekToTick(endTick);
    assert.equal(computeSimCheckpointHash(playbackSim), endHash);

    // ObserverHud renders NOMADIC PROTOCOL briefing tag & timeline markers
    const prevDoc = globalThis.document;
    const root = createMockElement('div', 'observer-hud-root');
    const briefing = createMockElement('div', 'replay-briefing-overlay');
    globalThis.document = {
      getElementById: (id) => (id === 'observer-hud-root' ? root : id === 'replay-briefing-overlay' ? briefing : null),
      createElement: (tag) => createMockElement(tag),
      addEventListener() {},
      removeEventListener() {},
    };
    try {
      const obs = new ObserverHud(root, briefing);
      obs.showBriefingCard(replay, { onWatch() {}, onLobby() {} });
      const metaEl = briefing.querySelector('.replay-briefing-meta');
      assert.ok(metaEl);
      assert.match(metaEl.textContent, /^NOMADIC PROTOCOL · /);
      obs.enter('replay', 'observer');
      obs.update(
        playbackSim,
        {
          currentTick: endTick,
          totalTicks: endTick,
          speed: 1,
          playing: false,
          paused: true,
          ended: false,
          elapsedSec: endTick / 20,
          totalSec: endTick / 20,
        },
        events
      );
      const markerClasses = root.querySelectorAll('.obs-event-marker').map((m) => m.className);
      assert.ok(markerClasses.some((c) => c.includes('is-mcv_relocate')));
      assert.ok(markerClasses.some((c) => c.includes('is-oasis_bloom')));
    } finally {
      globalThis.document = prevDoc;
    }
  });
});
