import { describe, it, expect, test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAP_CATALOG, SIM_DT, SURVIVAL_MAPS, getMapsForMode } from '../src/game/config.js';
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
import { DialogsController, normalizeSuperweaponConfig } from '../src/ui/dialogs.js';
import { getDoomsdayStackViewState, getVisibleDoomsdayStrikes } from '../src/ui/hud.js';
import { ObserverHud } from '../src/ui/observerHud.js';
import { captureSkirmishSetup, normalizeSkirmishSetup, skirmishSetupToOptions } from '../src/ui/skirmishSetupStore.js';

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function stepTicks(sim, ticks) {
  for (let i = 0; i < ticks; i++) {
    sim.step(SIM_DT);
  }
}

function stepSeconds(sim, sec) {
  stepTicks(sim, Math.round(sec / SIM_DT));
}

function placeBuildingNearTeam(sim, team, type, options = { free: true, instant: true }) {
  const yard = sim.buildings.find((b) => b && b.team === team && b.type === 'yard' && b.hp > 0);
  const baseTx = yard ? yard.tx : 20;
  const baseTz = yard ? yard.tz : 20;
  for (let r = 3; r <= 28; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        if (sim.canPlaceBuilding(team, type, baseTx + dx, baseTz + dz)) {
          const placed = sim.placeBuilding(team, type, baseTx + dx, baseTz + dz, options);
          if (placed) return placed;
        }
      }
    }
  }
  for (let r = 4; r <= 30; r += 2) {
    for (let dz = -r; dz <= r; dz += 2) {
      for (let dx = -r; dx <= r; dx += 2) {
        const placed = sim.placeBuilding(team, type, baseTx + dx, baseTz + dz, {
          ignoreInfluence: true,
          ...options,
        });
        if (placed) return placed;
      }
    }
  }
  return null;
}

function makeDoomsdaySim(opts = {}) {
  const seed = opts.seed ?? 6208;
  const mapId = opts.mapId || 'rustbasin';
  const map = opts.map || generateMap(mapId, seed);
  return new Simulation(map, {
    enableAI: opts.enableAI ?? false,
    seed,
    dayNightEnabled: false,
    weatherEnabled: false,
    gameMode: 'superweapon_race',
    superweaponConfig: {
      economyPace: 'fast',
      catalystCap: 2,
      catalystCooldownSec: 45,
      wonderCountdownSec: 150,
      globalTelemetry: true,
      ...(opts.superweaponConfig || {}),
    },
    ...(opts.slots ? { slots: opts.slots } : {}),
    ...(opts.localTeam !== undefined ? { localTeam: opts.localTeam } : {}),
    ...(opts.isNetClient !== undefined ? { isNetClient: opts.isNetClient } : {}),
    ...(opts.mutators ? { mutators: opts.mutators } : {}),
  });
}

// =========================================================================
// Minimal DOM Harness for Lobby & Observer HUD tests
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
      const next = force !== undefined ? Boolean(force) : !set.has(c);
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
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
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
    arc() {},
    rect() {},
    fillRect() {},
    strokeRect() {},
    clearRect() {},
    fill() {},
    stroke() {},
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
  const style = { setProperty() {} };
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
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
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
  for (const [id, gm] of [
    ['btn-gamemode-skirmish', 'skirmish'],
    ['btn-gamemode-siege', 'siege_protocol'],
    ['btn-gamemode-doomsday', 'superweapon_race'],
  ]) {
    const b = reg(id, 'button', 'lobby-mode-btn');
    b.setAttribute('role', 'tab');
    b.dataset.gameMode = gm;
    toggleGroup.appendChild(b);
  }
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

  // Siege Panel
  const siegePanel = reg('lobby-siege-panel');
  siegePanel.hidden = true;
  siegePanel.appendChild(reg('siege-variant-group'));
  siegePanel.appendChild(reg('siege-difficulty-group'));
  siegePanel.appendChild(reg('siege-defeat-group'));
  siegePanel.appendChild(reg('lobby-siege-hint'));
  skirmishDialog.appendChild(siegePanel);

  // Doomsday Panel
  const doomsdayPanel = reg('lobby-doomsday-panel');
  doomsdayPanel.hidden = true;
  const capGroup = reg('doomsday-cap-group');
  for (const cap of ['1', '2', 'unlimited']) {
    const b = createMockElement('button');
    b.className = 'lobby-seg-btn';
    b.dataset.doomsdayCap = cap;
    capGroup.appendChild(b);
  }
  const paceGroup = reg('doomsday-pace-group');
  for (const pace of ['fast', 'overdrive']) {
    const b = createMockElement('button');
    b.className = 'lobby-seg-btn';
    b.dataset.doomsdayPace = pace;
    paceGroup.appendChild(b);
  }
  const wonderGroup = reg('doomsday-wonder-group');
  for (const w of ['120', '150', '240']) {
    const b = createMockElement('button');
    b.className = 'lobby-seg-btn';
    b.dataset.doomsdayWonder = w;
    wonderGroup.appendChild(b);
  }
  doomsdayPanel.append(
    capGroup,
    reg('doomsday-cap-desc', 'p'),
    paceGroup,
    reg('doomsday-pace-desc', 'p'),
    wonderGroup,
    reg('doomsday-wonder-desc', 'p'),
    reg('lobby-doomsday-hint')
  );
  skirmishDialog.appendChild(doomsdayPanel);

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
  skirmishDialog.appendChild(reg('lobby-procedural-panel'));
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
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => (sel.startsWith('#') ? byId.get(sel.slice(1)) || null : root.querySelector(sel)),
    querySelectorAll: (sel) => root.querySelectorAll(sel),
    createElement: (tag) => createMockElement(tag),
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
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };

  globalThis.document = doc;
  globalThis.window = { localStorage: mockLocalStorage, addEventListener() {}, removeEventListener() {} };
  globalThis.localStorage = mockLocalStorage;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.HTMLInputElement = function HTMLInputElement() {};
  globalThis.HTMLDialogElement = function HTMLDialogElement() {};

  return {
    byId,
    mockLocalStorage,
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.localStorage = prevLocalStorage;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCancelRaf;
      globalThis.HTMLInputElement = prevHtmlInput;
      globalThis.HTMLDialogElement = prevHtmlDialog;
    },
  };
}

function makeConnectedMesh(hostCallsign = 'HostCmdr', guestCallsigns = ['Guest1']) {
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
      if (g) g.room.onMessage('peer-host', clone(msg));
      return true;
    },
    broadcast(msg, excludePeerId = null) {
      let sent = 0;
      for (const [pid, g] of peerSessions.entries()) {
        if (pid === excludePeerId) continue;
        g.room.onMessage('peer-host', clone(msg));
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
  hostNet.roomCode = 'DOOM-SYNC';
  hostNet._peerToSlot.set('peer-host', 0);

  const guests = guestCallsigns.map((callsign, i) => {
    const pid = `peer-guest-${i + 1}`;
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
        hostNet.room.onMessage(pid, clone(msg));
        return true;
      },
    };
    const g = new NetSession({ room: guestRoom, callsign });
    g.role = 'guest';
    g.roomCode = 'DOOM-SYNC';
    peerSessions.set(pid, g);
    hostPeers.set(pid, { peerId: pid, callsign });
    return { peerId: pid, net: g, room: guestRoom };
  });

  return {
    hostNet,
    guests,
    connectGuests() {
      for (const g of guests) g.room.onPeerJoined({ peerId: 'peer-host' });
    },
  };
}

// =========================================================================
// 1. Lobby Mode Switcher, Ruleset Controls, All 21 Maps & Store Round-Trip
// =========================================================================

describe('Issue #208: Doomsday Protocol lobby ruleset controls, setup store & main wiring', () => {
  it('switches cleanly between Skirmish, Siege Protocol, and Doomsday Protocol across all 21 2P-6P + procedural maps', () => {
    const { byId, restore } = createLobbyDomHarness();
    try {
      const ctrl = new DialogsController();

      // Default is Skirmish: Doomsday panel hidden
      expect(ctrl.lobbyState.gameMode).toBe('skirmish');
      expect(byId.get('lobby-doomsday-panel').hidden).toBe(true);
      expect(byId.get('lobby-siege-panel').hidden).toBe(true);

      // Switch to Doomsday Protocol
      byId.get('btn-gamemode-doomsday').click();
      expect(ctrl.lobbyState.gameMode).toBe('superweapon_race');
      expect(byId.get('skirmish-dialog').dataset.gameMode).toBe('superweapon_race');
      expect(byId.get('lobby-subtitle').textContent).toBe('Doomsday Protocol');
      expect(byId.get('lobby-doomsday-panel').hidden).toBe(false);
      expect(byId.get('lobby-siege-panel').hidden).toBe(true);
      expect(byId.get('tab-map-survival').hidden).toBe(true);
      expect(byId.get('tab-map-2p').hidden).toBe(false);
      expect(byId.get('tab-map-3p').hidden).toBe(false);
      expect(byId.get('tab-map-4p').hidden).toBe(false);
      expect(byId.get('tab-map-6p').hidden).toBe(false);
      expect(byId.get('tab-map-procedural').hidden).toBe(false);

      // All 21 existing 2P-6P maps + procedural are available in Doomsday Protocol
      const nonProcMaps = MAP_CATALOG.filter((m) => m.id !== 'procedural');
      expect(nonProcMaps).toHaveLength(21);
      const modeMaps = getMapsForMode('superweapon_race');
      expect(modeMaps.filter((m) => m.id !== 'procedural').map((m) => m.id)).toEqual(nonProcMaps.map((m) => m.id));
      expect(modeMaps.some((m) => m.id === 'procedural')).toBe(true);

      // Check rendered map cards across 2P, 3P, 4P, 6P filters in the Map Browser (led by Custom Seed)
      for (const cat of ['2', '3', '4', '6']) {
        ctrl.frontMapBrowser.setPlayerFilter(cat);
        const expectedIds = ['procedural', ...nonProcMaps.filter((m) => m.players === Number(cat)).map((m) => m.id)];
        const renderedIds = byId.get('lobby-map-cards').children.map((c) => c.dataset.mapId);
        expect(renderedIds).toEqual(expectedIds);
      }

      // Ruleset controls: Catalyst Cap (1 | 2 | unlimited), Economy Pace (fast | overdrive), Wonder Countdown (120 | 150 | 240)
      byId.get('doomsday-cap-group').querySelector('[data-doomsday-cap="unlimited"]').click();
      byId.get('doomsday-pace-group').querySelector('[data-doomsday-pace="overdrive"]').click();
      byId.get('doomsday-wonder-group').querySelector('[data-doomsday-wonder="120"]').click();

      expect(ctrl.lobbyState.superweaponConfig).toEqual({
        economyPace: 'overdrive',
        catalystCap: 'unlimited',
        catalystCooldownSec: 45,
        wonderCountdownSec: 120,
        globalTelemetry: true,
      });
      expect(byId.get('lobby-doomsday-hint').textContent).toContain('2.25×');
      expect(byId.get('lobby-doomsday-hint').textContent).toContain('Cap Unlimited');
      expect(byId.get('lobby-doomsday-hint').textContent).toContain('120s Wonder');
      expect(byId.get('lobby-doomsday-hint').textContent).toContain('-40% Tech');
      expect(byId.get('lobby-summary-pill').textContent).toContain('Doomsday');

      // Each setting carries a line saying what the selected option does
      expect(byId.get('doomsday-cap-desc').textContent).toMatch(/^No limit\. Every Orbital Slag-Silo/);
      expect(byId.get('doomsday-pace-desc').textContent).toContain('×2.25');
      expect(byId.get('doomsday-wonder-desc').textContent).toContain('120s');

      // Pointing at another option previews its line; leaving the panel restores the selected one
      const capOne = byId.get('doomsday-cap-group').querySelector('[data-doomsday-cap="1"]');
      capOne.dispatchEvent({ type: 'pointerover', target: capOne });
      expect(byId.get('doomsday-cap-desc').textContent).toMatch(/^One Orbital Slag-Silo per commander/);
      expect(byId.get('doomsday-cap-desc').classList.contains('is-preview')).toBe(true);
      byId
        .get('lobby-doomsday-panel')
        .dispatchEvent({ type: 'pointerleave', target: byId.get('lobby-doomsday-panel') });
      expect(byId.get('doomsday-cap-desc').textContent).toMatch(/^No limit\. Every Orbital Slag-Silo/);
      expect(byId.get('doomsday-cap-desc').classList.contains('is-preview')).toBe(false);

      // Test remaining ruleset buttons (Cap 1, Pace Fast, Wonder 240s)
      byId.get('doomsday-cap-group').querySelector('[data-doomsday-cap="1"]').click();
      byId.get('doomsday-pace-group').querySelector('[data-doomsday-pace="fast"]').click();
      byId.get('doomsday-wonder-group').querySelector('[data-doomsday-wonder="240"]').click();
      expect(ctrl.lobbyState.superweaponConfig).toEqual({
        economyPace: 'fast',
        catalystCap: 1,
        catalystCooldownSec: 45,
        wonderCountdownSec: 240,
        globalTelemetry: true,
      });

      const opts = ctrl.getSkirmishOptions();
      expect(opts.gameMode).toBe('superweapon_race');
      expect(opts.superweaponConfig).toEqual({
        economyPace: 'fast',
        catalystCap: 1,
        catalystCooldownSec: 45,
        wonderCountdownSec: 240,
        globalTelemetry: true,
      });

      // Switching to Siege Protocol and back to Doomsday preserves superweaponConfig & returns from survival maps
      byId.get('btn-gamemode-siege').click();
      expect(ctrl.lobbyState.gameMode).toBe('siege_protocol');
      expect(byId.get('lobby-siege-panel').hidden).toBe(false);
      expect(byId.get('lobby-doomsday-panel').hidden).toBe(true);
      expect(SURVIVAL_MAPS.some((m) => m.id === ctrl.lobbyState.mapId)).toBe(true);

      byId.get('btn-gamemode-doomsday').click();
      expect(ctrl.lobbyState.gameMode).toBe('superweapon_race');
      expect(byId.get('lobby-doomsday-panel').hidden).toBe(false);
      expect(byId.get('lobby-siege-panel').hidden).toBe(true);
      expect(SURVIVAL_MAPS.some((m) => m.id === ctrl.lobbyState.mapId)).toBe(false);
      expect(ctrl.lobbyState.superweaponConfig.catalystCap).toBe(1);

      // Switching back to Skirmish keeps Skirmish flow 100% intact
      byId.get('btn-gamemode-skirmish').click();
      expect(ctrl.lobbyState.gameMode).toBe('skirmish');
      expect(byId.get('lobby-doomsday-panel').hidden).toBe(true);
      expect(ctrl.getSkirmishOptions().gameMode).toBe('skirmish');
      expect(ctrl.getSkirmishOptions().superweaponConfig).toBeUndefined();

      // Guest syncMultiplayerState receives Doomsday config and locks Doomsday panel read-only
      ctrl.syncMultiplayerState({
        roomCode: 'DOOM1',
        role: 'guest',
        localTeam: 1,
        gameMode: 'superweapon_race',
        superweaponConfig: {
          economyPace: 'overdrive',
          catalystCap: 'unlimited',
          wonderCountdownSec: 120,
        },
        mapId: 'six_sector_ring',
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
            faction: 'glassbone',
            allianceTeam: 2,
            ready: false,
          },
        ],
      });
      expect(ctrl.lobbyState.gameMode).toBe('superweapon_race');
      expect(ctrl.lobbyState.superweaponConfig.economyPace).toBe('overdrive');
      expect(ctrl.lobbyState.superweaponConfig.catalystCap).toBe('unlimited');
      expect(ctrl.lobbyState.superweaponConfig.wonderCountdownSec).toBe(120);
      expect(byId.get('lobby-doomsday-panel').hidden).toBe(false);
      expect(byId.get('lobby-doomsday-panel').classList.contains('is-readonly')).toBe(true);
      expect(byId.get('btn-gamemode-doomsday').disabled).toBe(true);
    } finally {
      restore();
    }
  });

  it('persists superweapon_race & superweaponConfig through skirmishSetupStore, setSkirmishOptions, and HTML/main.ts wiring', () => {
    const { byId, restore } = createLobbyDomHarness();
    try {
      expect(
        normalizeSuperweaponConfig({
          economyPace: 'overdrive',
          catalystCap: 'unlimited',
          wonderCountdownSec: 240,
        })
      ).toEqual({
        economyPace: 'overdrive',
        catalystCap: 'unlimited',
        catalystCooldownSec: 45,
        wonderCountdownSec: 240,
        globalTelemetry: true,
      });

      const captured = captureSkirmishSetup(
        {
          gameMode: 'superweapon_race',
          superweaponConfig: {
            economyPace: 'overdrive',
            catalystCap: 1,
            catalystCooldownSec: 45,
            wonderCountdownSec: 120,
            globalTelemetry: true,
          },
          mapId: 'quadrant_megaplex',
          procedural: { enabled: false, players: 4, theme: 'megacity', seedText: '1337' },
          startingCredits: 3000,
          slots: [
            { isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
            { isHuman: false, faction: 'glassbone', difficulty: 'hard', allianceTeam: 2 },
            { isHuman: false, faction: 'chitin', difficulty: 'hard', allianceTeam: 3 },
            { isHuman: false, faction: 'aurelia', difficulty: 'hard', allianceTeam: 4 },
          ],
        },
        4
      );
      const restoredRecord = normalizeSkirmishSetup(clone(captured));
      expect(restoredRecord.gameMode).toBe('superweapon_race');
      expect(restoredRecord.superweaponConfig).toEqual({
        economyPace: 'overdrive',
        catalystCap: 1,
        catalystCooldownSec: 45,
        wonderCountdownSec: 120,
        globalTelemetry: true,
      });

      const opts = skirmishSetupToOptions(restoredRecord);
      expect(opts.gameMode).toBe('superweapon_race');
      expect(opts.superweaponConfig.wonderCountdownSec).toBe(120);

      const ctrl = new DialogsController();
      ctrl.setSkirmishOptions(opts);
      expect(ctrl.lobbyState.gameMode).toBe('superweapon_race');
      expect(ctrl.lobbyState.superweaponConfig).toEqual(restoredRecord.superweaponConfig);
      expect(byId.get('lobby-doomsday-panel').hidden).toBe(false);
      expect(byId.get('doomsday-cap-group').querySelector('[data-doomsday-cap="1"]').classList.contains('active')).toBe(
        true
      );
      expect(
        byId.get('doomsday-pace-group').querySelector('[data-doomsday-pace="overdrive"]').classList.contains('active')
      ).toBe(true);
      expect(
        byId.get('doomsday-wonder-group').querySelector('[data-doomsday-wonder="120"]').classList.contains('active')
      ).toBe(true);

      const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
      expect(html).toContain('id="btn-gamemode-doomsday"');
      expect(html).toContain('data-game-mode="superweapon_race"');
      expect(html).toContain('id="lobby-doomsday-panel"');
      expect(html).toContain('id="doomsday-cap-group"');
      expect(html).toContain('id="doomsday-pace-group"');
      expect(html).toContain('id="doomsday-wonder-group"');

      const mainSrc = readFileSync(join(process.cwd(), 'src/main.ts'), 'utf8');
      expect(mainSrc).toContain('normalizeSuperweaponRaceConfig');
      expect(mainSrc).toContain("opts.superweaponConfig ? 'superweapon_race'");
    } finally {
      restore();
    }
  });
});

// =========================================================================
// 2. Save/Load Serialization Mid-Windup & Bit-for-Bit Determinism
// =========================================================================

test('Issue #208: Save/Load mid-windup and mid-Wonder countdown restores Doomsday state with bit-for-bit determinism', () => {
  const seed = 7208;
  const superweaponConfig = {
    economyPace: 'overdrive',
    catalystCap: 2,
    catalystCooldownSec: 45,
    wonderCountdownSec: 120,
    globalTelemetry: true,
  };
  const setupMatch = (sim) => {
    for (let t = 0; t < 2; t++) {
      sim.teams[t].credits = 60000;
      sim.teams[t].alloy = 30000;
      for (let i = 0; i < 6; i++) placeBuildingNearTeam(sim, t, 'power', { free: true, instant: true });
      placeBuildingNearTeam(sim, t, 'tech', { free: true, instant: true });
    }
    placeBuildingNearTeam(sim, 0, 'superweapon', { free: true, instant: true });
    placeBuildingNearTeam(sim, 0, 'superweapon', { free: true, instant: true });
    placeBuildingNearTeam(sim, 0, 'wonder', { free: true, instant: true });
    placeBuildingNearTeam(sim, 1, 'aegis_dome', { free: true, instant: true });
    placeBuildingNearTeam(sim, 1, 'superweapon', { free: true, instant: true });
    sim.recalculateEconomy();
  };

  const simRef = makeDoomsdaySim({ mapId: 'rustbasin', seed, superweaponConfig });
  setupMatch(simRef);

  const dome = simRef.buildings.find((b) => b.team === 1 && b.type === 'aegis_dome');
  const wonder = simRef.buildings.find((b) => b.team === 0 && b.type === 'wonder');
  assert.ok(dome && wonder);

  // Advance Wonder to Stage 3 (120s countdown active), fire 1st cannon at t=0, step 1.0s, fire 2nd cannon at t=1.0s
  assert.equal(simRef.strategy.advanceWonder(0, wonder.id)?.ok, true);
  assert.equal(simRef.strategy.advanceWonder(0, wonder.id)?.ok, true);
  assert.equal(simRef.castPower(0, 'catalyst_strike', dome.x, dome.z), true);
  stepSeconds(simRef, 1.0);
  assert.equal(simRef.castPower(0, 'catalyst_strike', dome.x, dome.z), true);
  stepSeconds(simRef, 0.5);

  const midState = simRef.doomsday.getState(-1);
  assert.equal(midState.pendingStrikes.length, 2, 'two active windups in flight');
  assert.equal(midState.wonderVictory.active, true);
  assert.equal(midState.wonderVictory.duration, 120);

  // Save mid-windup and restore onto a fresh sim starting in skirmish mode
  const saved = clone(simRef.serializeState());
  const simLoaded = new Simulation(generateMap('rustbasin', seed), {
    enableAI: false,
    seed,
    dayNightEnabled: false,
    weatherEnabled: false,
    gameMode: 'skirmish',
  });
  assert.equal(simLoaded.restoreState(clone(saved)), true);
  assert.equal(simLoaded.gameMode, 'superweapon_race');
  assert.deepEqual(simLoaded.superweaponConfig, simRef.superweaponConfig);
  assert.equal(computeSimCheckpointHash(simLoaded), computeSimCheckpointHash(simRef));
  assert.deepEqual(simLoaded.doomsday.serialize(), simRef.doomsday.serialize());

  // Step both past both strike impacts and 600 ticks total -> bit-for-bit parity
  stepTicks(simRef, 600);
  stepTicks(simLoaded, 600);

  assert.equal(simLoaded.tick, simRef.tick);
  assert.equal(simLoaded.time, simRef.time);
  assert.equal(simLoaded.rng.state, simRef.rng.state);
  assert.equal(simLoaded.doomsday.rng.state, simRef.doomsday.rng.state);
  assert.equal(computeSimCheckpointHash(simLoaded), computeSimCheckpointHash(simRef));
  assert.deepEqual(simLoaded.doomsday.serialize(), simRef.doomsday.serialize());
  assert.deepEqual(simLoaded.doomsday.getState(-1), simRef.doomsday.getState(-1));
  assert.equal(simLoaded.strategy.wonderVictory.timeLeft, simRef.strategy.wonderVictory.timeLeft);

  // Checkpoint hash detects Doomsday cooldown/strike state changes
  const hashBeforeMut = computeSimCheckpointHash(simLoaded);
  const firstLauncher = Array.from(simLoaded.doomsday.launchers.values())[0];
  assert.ok(firstLauncher);
  firstLauncher.cooldownRemaining += 5;
  assert.notEqual(
    computeSimCheckpointHash(simLoaded),
    hashBeforeMut,
    'computeSimCheckpointHash detects Doomsday cooldown drift'
  );

  // Legacy Skirmish save loaded onto an active Doomsday sim clears Doomsday cleanly
  const skirmish = new Simulation(generateMap('rustbasin', 101), { enableAI: false, seed: 101, gameMode: 'skirmish' });
  stepTicks(skirmish, 10);
  const legacySnap = clone(skirmish.serializeState());
  delete legacySnap.gameMode;
  delete legacySnap.superweaponConfig;
  delete legacySnap.doomsday;
  assert.equal(simLoaded.restoreState(legacySnap), true);
  assert.equal(simLoaded.gameMode, 'skirmish');
  assert.equal(simLoaded.superweaponConfig, null);
  assert.equal(simLoaded.doomsday, null);
});

// =========================================================================
// 3. 2P-6P P2P Lobby Sync, Full/Delta Snapshots & Strict Guest FoW
// =========================================================================

test('Issue #208: 2P, 4P, and 6P P2P lobby, match_start, full/delta snapshots, and strict FoW guest telemetry round-trip', () => {
  const cases = [
    { mapId: 'rustbasin', guests: ['Guest1'], alliances: [1, 2] },
    { mapId: 'quadrant_megaplex', guests: ['Guest1', 'Guest2', 'Guest3'], alliances: [1, 2, 1, 2] },
    {
      mapId: 'six_sector_ring',
      guests: ['Guest1', 'Guest2', 'Guest3', 'Guest4', 'Guest5'],
      alliances: [1, 2, 1, 2, 1, 2],
    },
  ];

  for (const tc of cases) {
    const { hostNet, guests, connectGuests } = makeConnectedMesh('HostLead', tc.guests);
    hostNet.lobbyState = hostNet._buildInitialLobbyState({
      mapId: tc.mapId,
      playerCount: tc.guests.length + 1,
      gameMode: 'superweapon_race',
      superweaponConfig: {
        economyPace: 'fast',
        catalystCap: 2,
        wonderCountdownSec: 150,
      },
      slots: tc.alliances.map((a, idx) => ({
        slotIndex: idx,
        allianceTeam: a,
        type: idx === 0 ? 'human' : 'open',
      })),
    });
    connectGuests();

    for (const g of guests) {
      assert.equal(g.net.lobbyState.gameMode, 'superweapon_race');
      assert.deepEqual(g.net.lobbyState.superweaponConfig, {
        economyPace: 'fast',
        catalystCap: 2,
        catalystCooldownSec: 45,
        wonderCountdownSec: 150,
        globalTelemetry: true,
      });
    }

    // Host updates Doomsday ruleset in lobby before launch
    assert.equal(
      hostNet.updateLobbyConfig({
        superweaponConfig: { economyPace: 'overdrive', catalystCap: 'unlimited', wonderCountdownSec: 120 },
      }),
      true
    );
    for (const g of guests) {
      assert.equal(g.net.lobbyState.superweaponConfig.economyPace, 'overdrive');
      assert.equal(g.net.lobbyState.superweaponConfig.catalystCap, 'unlimited');
      assert.equal(g.net.lobbyState.superweaponConfig.wonderCountdownSec, 120);
    }

    let hostSim = null;
    const guestSims = new Map();
    const instantiate = (p, isGuest) => {
      const cfg = p.matchConfig;
      const map = generateMap(cfg.mapId, p.mapSeed);
      return new Simulation(map, {
        ...cfg,
        seed: p.mapSeed,
        localTeam: p.localTeam,
        isNetClient: isGuest,
        enableAI: false,
        dayNightEnabled: false,
        weatherEnabled: false,
      });
    };

    hostNet.onMatchStart = (p) => {
      hostSim = instantiate(p, false);
    };
    for (const g of guests) {
      g.net.onMatchStart = (p) => {
        guestSims.set(g.peerId, instantiate(p, true));
      };
      g.net.onSnapshot = (snap) => {
        guestSims.get(g.peerId)?.applyNetSnapshot(snap, 0);
      };
    }

    hostNet.launchMatch();
    assert.ok(hostSim);
    assert.equal(guestSims.size, tc.guests.length);
    assert.equal(hostSim.gameMode, 'superweapon_race');
    assert.equal(hostSim.superweaponConfig.economyPace, 'overdrive');

    for (const [pid, gSim] of guestSims.entries()) {
      assert.equal(gSim.gameMode, 'superweapon_race', `${pid} gameMode`);
      assert.deepEqual(gSim.superweaponConfig, hostSim.superweaponConfig, `${pid} superweaponConfig`);
      assert.ok(gSim.doomsday?.active, `${pid} doomsday active`);
    }

    // Host places power + tech + superweapon on Team 0 and Team 1
    for (let t = 0; t < 2; t++) {
      for (let i = 0; i < 4; i++) placeBuildingNearTeam(hostSim, t, 'power', { free: true, instant: true });
      placeBuildingNearTeam(hostSim, t, 'tech', { free: true, instant: true });
    }
    const sw0 = placeBuildingNearTeam(hostSim, 0, 'superweapon', { free: true, instant: true });
    const sw1 = placeBuildingNearTeam(hostSim, 1, 'superweapon', { free: true, instant: true });
    assert.ok(sw0 && sw1);
    hostSim.step(SIM_DT);

    // Broadcast keyframe snapshot
    hostNet.broadcastSnapshot(hostSim, { force: true, now: 1000 });

    // Verify Guest 1 (Team 1, hostile to Team 0) sees counts/status but NOT unrevealed Team 0 coordinates
    const g1Sim = guestSims.get(guests[0].peerId);
    const g1View = g1Sim.doomsday.getState(g1Sim.localTeam);
    assert.equal(g1View.teams[0].cannonCount, 1);
    assert.equal(g1View.teams[0].cannons[0].status, 'ready');
    assert.equal(g1View.teams[0].cannons[0].revealed, false);
    assert.equal(g1View.teams[0].cannons[0].x, null, `${tc.mapId} guest1 must not see unrevealed host cannon X`);
    assert.equal(g1View.teams[0].cannons[0].z, null, `${tc.mapId} guest1 must not see unrevealed host cannon Z`);

    const stackView = getDoomsdayStackViewState(g1Sim, g1Sim.localTeam, false);
    assert.equal(stackView.visible, true);
    assert.equal(stackView.teams[0].cannons[0].revealed, false);
    assert.equal(stackView.teams[0].cannons[0].x, null);

    // In 4P/6P, Team 2 is allied with Team 0 and SHOULD see Team 0's cannon coordinates
    if (guests.length >= 2) {
      const g2Sim = guestSims.get(guests[1].peerId);
      const g2View = g2Sim.doomsday.getState(g2Sim.localTeam);
      assert.equal(g2View.teams[0].cannons[0].revealed, true);
      assert.equal(g2View.teams[0].cannons[0].x, sw0.x);
      assert.equal(g2View.teams[0].cannons[0].z, sw0.z);
    }

    // Host (Team 0) fires a strike at an unexplored midpoint & a strike near Team 1's yard
    const yard1 = hostSim.buildings.find((b) => b.team === 1 && b.type === 'yard');
    assert.ok(yard1);
    assert.equal(hostSim.castPower(0, 'catalyst_strike', yard1.x, yard1.z), true);
    stepSeconds(hostSim, 0.5);

    // Verify explicit delta reconstruction + live NetSession delta broadcast
    const baseFull = clone(hostSim.packNetSnapshot(0));
    baseFull.netSeq = 500;
    hostSim.step(SIM_DT);
    const deltaSnap = clone(hostSim.packNetSnapshot(0, baseFull));
    deltaSnap.netSeq = 501;
    assert.equal(deltaSnap.delta, true);
    const rebuilt = reconstructFullNetSnapshot(baseFull, deltaSnap);
    assert.equal(rebuilt.gameMode, 'superweapon_race');
    assert.deepEqual(rebuilt.superweaponConfig, hostSim.superweaponConfig);
    assert.ok(rebuilt.doomsday);

    const prevDeltas = hostNet.stats.deltasSent;
    hostNet.broadcastSnapshot(hostSim, { force: true, now: 2000 });
    assert.ok(hostNet.stats.deltasSent > prevDeltas, `${tc.mapId} sends delta snapshots`);

    const g1AfterDelta = g1Sim.doomsday.getState(g1Sim.localTeam);
    assert.equal(g1AfterDelta.pendingStrikes.length, 1);
    assert.equal(g1AfterDelta.pendingStrikes[0].revealed, true, 'strike targeting Guest 1 base is revealed');
    assert.equal(g1AfterDelta.pendingStrikes[0].x, yard1.x);
    assert.equal(getVisibleDoomsdayStrikes(g1Sim, g1Sim.localTeam, false).length, 1);

    // Guest 1 cannon building charge synced
    const g1Sw1 = g1Sim.buildings.find((b) => b.id === sw1.id);
    assert.ok(g1Sw1);
    assert.equal(g1Sw1.charge, 1);

    // Host launches a 2nd strike into unexplored coordinates -> Guest 1 must NOT see target coordinates
    const sw0b = placeBuildingNearTeam(hostSim, 0, 'superweapon', { free: true, instant: true });
    assert.ok(sw0b);
    const unrevealedX = sw0.x;
    const unrevealedZ = sw0.z;
    hostSim.step(SIM_DT);
    assert.equal(hostSim.castPower(0, 'catalyst_strike', unrevealedX, unrevealedZ), true);
    hostNet.broadcastSnapshot(hostSim, { force: true, now: 3000 });

    const g1Strikes = g1Sim.doomsday.getState(g1Sim.localTeam).pendingStrikes;
    const hiddenStrike = g1Strikes.find((s) => s.launcherId === sw0b.id);
    assert.ok(hiddenStrike, 'pending strike count synced on guest');
    assert.equal(hiddenStrike.revealed, false);
    assert.equal(hiddenStrike.x, null, 'unrevealed strike target X hidden under FoW');
    assert.equal(hiddenStrike.z, null, 'unrevealed strike target Z hidden under FoW');

    // Once Guest 1 scouts Host's superweapon tile, coordinates reveal on Guest 1
    g1Sim.fog.revealCircle(sw0.tx + 2, sw0.tz + 2, 6);
    const g1Scouted = g1Sim.doomsday.getState(g1Sim.localTeam);
    assert.equal(g1Scouted.teams[0].cannons[0].revealed, true);
    assert.equal(g1Scouted.teams[0].cannons[0].x, sw0.x);
  }
});

// =========================================================================
// 4. Replay v2 Recording, Export/Import, Timeline Markers, Seek & Observer HUD
// =========================================================================

test('Issue #208: Replay v2 records Doomsday header & superweapon_built/catalyst_launch/wonder_stage markers, seeks deterministically, and renders Observer HUD', async () => {
  const seed = 9208;
  const superweaponConfig = {
    economyPace: 'overdrive',
    catalystCap: 2,
    catalystCooldownSec: 45,
    wonderCountdownSec: 120,
    globalTelemetry: true,
  };
  const slots = [
    { isHuman: true, name: 'CmdrAlpha', faction: 'ironbloom', allianceTeam: 1 },
    { isHuman: false, name: 'CmdrBravo', faction: 'glassbone', allianceTeam: 2, difficulty: 'normal' },
  ];
  const makeMatchSim = () =>
    makeDoomsdaySim({
      mapId: 'rustbasin',
      seed,
      superweaponConfig,
      slots,
      localTeam: 0,
    });

  const liveSim = makeMatchSim();
  // Seed tech + power + superweapon + wonder via placeBuilding + deterministic net commands
  for (let t = 0; t < 2; t++) {
    liveSim.teams[t].credits = 60000;
    liveSim.teams[t].alloy = 30000;
    for (let i = 0; i < 6; i++) placeBuildingNearTeam(liveSim, t, 'power', { free: true, instant: true });
    placeBuildingNearTeam(liveSim, t, 'tech', { free: true, instant: true });
  }
  const sw0 = placeBuildingNearTeam(liveSim, 0, 'superweapon', { free: true, instant: true });
  const wonder0 = placeBuildingNearTeam(liveSim, 0, 'wonder', { free: true, instant: true });
  liveSim.recalculateEconomy();
  liveSim.doomsday.syncNow();
  const yard1 = liveSim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(sw0 && wonder0 && yard1);

  const recorder = new ReplayManager();
  const tracker = new ReplayEventTracker();
  recorder.startRecording({
    simVersion: REPLAY_SIM_VERSION,
    mapId: 'rustbasin',
    seed,
    dayNightEnabled: false,
    weatherEnabled: false,
    matchConfig: {
      mapId: 'rustbasin',
      seed,
      gameMode: 'superweapon_race',
      superweaponConfig,
      slots,
    },
    teams: liveSim.teams.map((t) => ({
      id: t.id,
      name: t.name,
      faction: t.faction,
      allianceTeam: t.allianceTeam,
      colorIndex: t.colorIndex,
      isHuman: Boolean(t.isHuman),
      difficulty: t.difficulty,
    })),
  });
  recorder.recordCheckpoint(0, computeSimCheckpointHash(liveSim));

  const recordTick = (tick) => {
    for (const ev of tracker.collect(liveSim)) {
      recorder.recordEvent(ev);
    }
    recorder.advanceTick(tick);
    if (tick > 0 && tick % 200 === 0) {
      recorder.recordCheckpoint(tick, computeSimCheckpointHash(liveSim));
    }
  };

  // Run 500 ticks using deterministic commands for Catalyst Launch & Wonder Stage upgrades
  // Note: sw0 & wonder0 were placed before tick 0 in setup above; to verify command-replayed playback,
  // build a fresh sim that receives those same initial placements or execute via commands.
  // Actually, let's verify PlaybackController against a fresh sim with matching setup!
  for (let tick = 0; tick < 500; tick++) {
    if (tick === 20) {
      const payload = { powerId: 'catalyst_strike', x: yard1.x, z: yard1.z };
      assert.equal(liveSim.executeNetCommand(0, 'usePower', payload), true);
      recorder.recordCommand(tick, 0, 'usePower', payload);
    }
    if (tick === 60) {
      const payload = { buildingId: wonder0.id };
      assert.equal(liveSim.executeNetCommand(0, 'advanceWonder', payload), true);
      recorder.recordCommand(tick, 0, 'advanceWonder', payload);
    }
    if (tick === 120) {
      const payload = { buildingId: wonder0.id };
      assert.equal(liveSim.executeNetCommand(0, 'advanceWonder', payload), true);
      recorder.recordCommand(tick, 0, 'advanceWonder', payload);
    }
    liveSim.step(SIM_DT);
    recordTick(tick + 1);
  }

  const summary = buildReplaySummary(liveSim);
  const rawReplay = recorder.stopRecording(liveSim.tick, summary);

  assert.equal(rawReplay.header.matchConfig.gameMode, 'superweapon_race');
  assert.deepEqual(rawReplay.header.matchConfig.superweaponConfig, superweaponConfig);

  const eventTypes = rawReplay.summary.events.map((e) => e.type);
  assert.ok(eventTypes.includes('superweapon_built'), 'emits superweapon_built timeline event');
  assert.ok(eventTypes.includes('catalyst_launch'), 'emits catalyst_launch timeline event');
  assert.ok(eventTypes.includes('wonder_stage'), 'emits wonder_stage timeline events');
  assert.equal(
    eventTypes.includes('superweapon'),
    false,
    'does not emit duplicate generic superweapon ping in superweapon_race'
  );
  assert.equal(
    rawReplay.summary.events.filter((e) => e.type === 'wonder_stage').length,
    3,
    'records wonder stages 1, 2, and 3'
  );

  // Verify Skirmish ReplayEventTracker behavior remains untouched
  const skirmishTracker = new ReplayEventTracker();
  const skirmishEvents = skirmishTracker.collect({
    tick: 100,
    gameMode: 'skirmish',
    teams: [{ id: 0, name: 'P1', defeated: false }],
    alertPings: [{ kind: 'superweapon', x: 50, z: 60, life: 5.5, duration: 5.5 }],
  });
  assert.equal(skirmishEvents.length, 1);
  assert.equal(skirmishEvents[0].type, 'superweapon');

  // Export -> gzip -> import round-trip
  const bytes = await recorder.exportReplayBytes(rawReplay);
  const imported = await recorder.importReplayData(bytes);
  assert.equal(imported.header.matchConfig.gameMode, 'superweapon_race');
  assert.deepEqual(imported.header.matchConfig.superweaponConfig, superweaponConfig);

  // PlaybackController seek forward & rewind mid-windup
  const makePbSim = () => {
    const s = makeMatchSim();
    for (let t = 0; t < 2; t++) {
      s.teams[t].credits = 60000;
      s.teams[t].alloy = 30000;
      for (let i = 0; i < 6; i++) placeBuildingNearTeam(s, t, 'power', { free: true, instant: true });
      placeBuildingNearTeam(s, t, 'tech', { free: true, instant: true });
    }
    placeBuildingNearTeam(s, 0, 'superweapon', { free: true, instant: true });
    placeBuildingNearTeam(s, 0, 'wonder', { free: true, instant: true });
    s.recalculateEconomy();
    s.doomsday.syncNow();
    return s;
  };
  const mismatches = [];
  const pb = new PlaybackController(imported, {
    sim: makePbSim(),
    speed: 4,
    onCheckpointMismatch: (info) => mismatches.push(info),
  });

  // Seek to tick 400 -> zero mismatches
  pb.seekToTick(400);
  assert.deepEqual(mismatches, []);
  const hashAt400 = computeSimCheckpointHash(pb.sim);
  const ddAt400 = clone(pb.sim.doomsday.getState(-1));

  // Rewind to mid-windup (tick 35, 0.75s after catalyst_strike at tick 20)
  pb.seekToTick(35);
  assert.equal(pb.sim.doomsday.getState(-1).pendingStrikes.length, 1, 'mid-windup strike restored on rewind');
  assert.equal(pb.sim.doomsday.getState(-1).wonderVictory.active, false, 'wonder countdown not started yet at tick 35');

  // Re-seek forward to 400 -> identical checkpoint hash & telemetry
  pb.seekToTick(400);
  assert.equal(computeSimCheckpointHash(pb.sim), hashAt400);
  assert.deepEqual(pb.sim.doomsday.getState(-1), ddAt400);
  assert.deepEqual(mismatches, []);

  // ObserverHud briefing card + scrubber markers
  const { byId, restore } = createLobbyDomHarness();
  try {
    const obsRoot = createMockElement('div', 'observer-hud-root');
    const briefing = createMockElement('div', 'replay-briefing-overlay');
    const seeks = [];
    const hud = new ObserverHud(obsRoot, briefing, { onSeekTick: (t) => seeks.push(t) });
    hud.showBriefingCard(imported, { onWatch() {}, onLobby() {} });
    assert.match(briefing.children[0].children[2].textContent, /DOOMSDAY PROTOCOL/);

    hud.enter('replay', 'observer');
    hud.update(pb.sim, pb.getState(), imported.summary.events);

    const bottomBar = obsRoot.children[2];
    const timelineRow = bottomBar.children[1];
    const trackWrap = timelineRow.children[0];
    const markersEl = trackWrap.children[0];
    const classes = markersEl.children.map((m) => m.className);
    assert.ok(classes.some((c) => c.includes('is-superweapon_built')));
    assert.ok(classes.some((c) => c.includes('is-catalyst_launch')));
    assert.ok(classes.some((c) => c.includes('is-wonder_stage')));

    const launchMarker = markersEl.children.find((m) => m.className.includes('is-catalyst_launch'));
    launchMarker.dispatchEvent({ type: 'click', target: launchMarker, detail: 0 });
    assert.equal(seeks.length, 1);
    assert.equal(seeks[0], imported.summary.events.find((e) => e.type === 'catalyst_launch').tick);
    assert.ok(byId.size >= 0);
  } finally {
    restore();
  }
});
