import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAP_SIZE } from '../src/engine/math.js';
import { MONOLITH_SIEGE_CONFIG, SIM_DT, getMapsForMode } from '../src/game/config.js';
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
import {
  NetSession,
  deriveMonolithSiegeSplit,
  normalizeMonolithSlotRoles,
  setMonolithSlotRole,
  swapMonolithSlotRoles,
} from '../src/net/netSync.js';
import {
  DialogsController,
  buildSwapSidesRematchOptions,
  computeMonolithSiegeDebriefStats,
  getDebriefTeamRows,
} from '../src/ui/dialogs.js';
import { HUDController, getMonolithSiegeViewState } from '../src/ui/hud.js';
import { MinimapController, getVisibleCitadelPerimeterMarkers } from '../src/ui/minimap.js';
import { ObserverHud } from '../src/ui/observerHud.js';
import { captureSkirmishSetup, normalizeSkirmishSetup, skirmishSetupToOptions } from '../src/ui/skirmishSetupStore.js';

function stepTicks(sim, ticks) {
  for (let i = 0; i < ticks; i++) {
    sim.step(SIM_DT);
  }
}

function makeMonolithSim(opts = {}) {
  const seed = opts.seed ?? 19801;
  const mapId = opts.mapId || 'monolith_citadel';
  const map =
    opts.map ||
    generateMap(mapId, seed, opts.players ? { players: opts.players, siegeSplit: opts.siegeSplit } : undefined);
  return new Simulation(map, {
    enableAI: opts.enableAI ?? false,
    seed,
    dayNightEnabled: false,
    weatherEnabled: false,
    gameMode: 'monolith_siege',
    monolithSiegeConfig: {
      siegeDurationSec: 1200,
      citadelTier: 'standard',
      defenderResources: 'boosted',
      ...(opts.monolithSiegeConfig || {}),
    },
    ...(opts.slots ? { slots: opts.slots } : {}),
    ...(opts.localTeam !== undefined ? { localTeam: opts.localTeam } : {}),
    ...(opts.isNetClient !== undefined ? { isNetClient: opts.isNetClient } : {}),
  });
}

// =========================================================================
// Minimal DOM Harness for Lobby, Siege Clock HUD, Debrief & Observer HUD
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
      if (force === undefined) {
        if (set.has(c)) set.delete(c);
        else set.add(c);
      } else if (force) set.add(c);
      else set.delete(c);
      el._className = [...set].join(' ');
      return set.has(c);
    },
    contains(c) {
      return set.has(c);
    },
    _syncFromString(str) {
      set.clear();
      for (const c of String(str || '').split(/\s+/)) {
        if (c) set.add(c);
      }
    },
  };
}

function makeFakeElement(tagName = 'div', id = '') {
  const listeners = new Map();
  const children = [];
  let textVal = '';
  const el = {
    tagName: tagName.toUpperCase(),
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
    dataset: {},
    attributes: {},
    style: {
      _props: new Map(),
      setProperty(k, v) {
        this._props.set(k, String(v));
      },
      getPropertyValue(k) {
        return this._props.get(k) || '';
      },
    },
    children,
    parentElement: null,
    _textWrites: 0,
    _styleWidthWrites: 0,
    _attrWrites: 0,
    _className: '',
    get className() {
      return this._className;
    },
    set className(v) {
      this._className = String(v || '');
      this.classList._syncFromString(this._className);
    },
    get textContent() {
      return textVal;
    },
    set textContent(v) {
      this._textWrites++;
      textVal = String(v ?? '');
    },
    innerHTML: '',
    setAttribute(k, v) {
      this._attrWrites++;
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
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      const ev = evt && typeof evt === 'object' ? evt : { type: String(evt) };
      if (!ev.target) ev.target = el;
      if (!ev.preventDefault) ev.preventDefault = () => {};
      if (!ev.stopPropagation) {
        ev.stopPropagation = () => {
          ev._stopped = true;
        };
      }
      for (const fn of listeners.get(ev.type) || []) {
        fn(ev);
      }
      if (!ev._stopped && el.parentElement && typeof el.parentElement.dispatchEvent === 'function') {
        el.parentElement.dispatchEvent(ev);
      }
    },
    click() {
      this.dispatchEvent({ type: 'click', target: el });
    },
    append(...nodes) {
      for (const n of nodes) {
        if (!n) continue;
        if (typeof n === 'string') continue;
        n.parentElement = el;
        children.push(n);
      }
    },
    appendChild(n) {
      if (n && typeof n === 'object') {
        n.parentElement = el;
        children.push(n);
      }
      return n;
    },
    replaceChildren(...nodes) {
      children.length = 0;
      this.append(...nodes);
    },
    querySelectorAll(sel) {
      const out = [];
      const visit = (node) => {
        for (const ch of node.children || []) {
          if (matchesSimpleSelector(ch, sel)) out.push(ch);
          visit(ch);
        }
      };
      visit(el);
      return out;
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    closest(sel) {
      let cur = el;
      while (cur) {
        if (matchesSimpleSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    showModal() {
      this.open = true;
    },
    close(rv = '') {
      this.returnValue = rv;
      this.open = false;
      this.dispatchEvent({ type: 'close', target: el });
    },
    focus() {},
    getContext() {
      return makeCanvasCtx();
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 240, height: 240 };
    },
  };
  el.classList = createClassList(el);
  let widthVal = '';
  Object.defineProperty(el.style, 'width', {
    get() {
      return widthVal;
    },
    set(v) {
      el._styleWidthWrites++;
      widthVal = String(v);
    },
  });
  return el;
}

function matchesSimpleSelector(el, sel) {
  if (!el || !sel) return false;
  const parts = String(sel)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.some((p) => {
    if (p.startsWith('#')) return el.id === p.slice(1);
    if (p.startsWith('.')) return el.classList?.contains?.(p.slice(1));
    if (p === '[role="tab"]') return el.attributes?.role === 'tab';
    const attrMatch = /^\[([a-zA-Z0-9_-]+)(?:=["']?([^"'\]]+)["']?)?\]$/.exec(p);
    if (attrMatch) {
      const attr = attrMatch[1];
      const val = attrMatch[2];
      if (attr.startsWith('data-')) {
        const camel = attr.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        return val === undefined ? el.dataset?.[camel] !== undefined : el.dataset?.[camel] === val;
      }
      return val === undefined ? el.attributes?.[attr] !== undefined : el.attributes?.[attr] === val;
    }
    return false;
  });
}

function makeCanvasCtx() {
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
    drawImage() {},
    translate() {},
    rotate() {},
    scale() {},
    setLineDash() {},
    setTransform() {},
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {},
  };
}

function installFakeDom() {
  const byId = new Map();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevHtmlInput = globalThis.HTMLInputElement;
  const prevHtmlDialog = globalThis.HTMLDialogElement;

  const reg = (id, tag = 'div', setup) => {
    const el = makeFakeElement(tag, id);
    if (setup) setup(el);
    byId.set(id, el);
    return el;
  };

  const lobbyGamemodeToggle = reg('lobby-gamemode-toggle');
  for (const [id, gm, sel] of [
    ['btn-gamemode-skirmish', 'skirmish', 'true'],
    ['btn-gamemode-siege', 'siege_protocol', 'false'],
    ['btn-gamemode-monolith', 'monolith_siege', 'false'],
    ['btn-gamemode-doomsday', 'superweapon_race', 'false'],
    ['btn-gamemode-nomadic', 'nomadic_mcv', 'false'],
  ]) {
    const b = reg(id, 'button');
    b.dataset.gameMode = gm;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', sel);
    lobbyGamemodeToggle.appendChild(b);
  }

  const lobbyMonolithPanel = reg('lobby-monolith-panel', 'section');
  lobbyMonolithPanel.hidden = true;
  reg('lobby-monolith-hint', 'span');
  const monolithRoleGroup = reg('monolith-role-group');
  for (const role of ['defender', 'attacker']) {
    const b = makeFakeElement('button');
    b.dataset.monolithRole = role;
    monolithRoleGroup.appendChild(b);
  }
  const btnSwap = reg('btn-monolith-swap-sides', 'button');
  monolithRoleGroup.appendChild(btnSwap);

  const monolithDurationGroup = reg('monolith-duration-group');
  for (const dur of ['900', '1200', '1500']) {
    const b = makeFakeElement('button');
    b.dataset.monolithDuration = dur;
    monolithDurationGroup.appendChild(b);
  }

  for (const field of ['monolith-role', 'monolith-duration', 'monolith-tier']) reg(`${field}-desc`, 'p');

  const monolithTierGroup = reg('monolith-tier-group');
  for (const tier of ['standard', 'fortified']) {
    const b = makeFakeElement('button');
    b.dataset.monolithTier = tier;
    monolithTierGroup.appendChild(b);
  }

  const lobbyMapTabs = reg('lobby-map-tabs');
  for (const [id, cat] of [
    ['tab-map-survival', 'survival'],
    ['tab-map-2p', '2'],
    ['tab-map-3p', '3'],
    ['tab-map-4p', '4'],
    ['tab-map-6p', '6'],
    ['tab-map-procedural', 'procedural'],
  ]) {
    const t = reg(id, 'button');
    t.dataset.category = cat;
    t.setAttribute('role', 'tab');
    lobbyMapTabs.appendChild(t);
  }

  reg('skirmish-dialog', 'dialog');
  reg('lobby-subtitle');
  reg('lobby-roster-count');
  reg('lobby-roster-list');
  reg('lobby-team-presets');
  reg('lobby-map-cards');
  reg('lobby-summary-pill');
  reg('lobby-prebuilt-panel');
  reg('lobby-procedural-panel');
  reg('lobby-spawn-legend');
  reg('lobby-preview-badge');
  reg('lobby-preview-name');
  reg('lobby-preview-tag');
  reg('lobby-preview-desc');
  reg('lobby-preview-specs');
  reg('lobby-map-preview', 'canvas');
  reg('lobby-faction-brief');
  reg('btn-deploy-skirmish', 'button');
  reg('btn-guided-skirmish', 'button');

  // Monolith Siege HUD Pill
  reg('monolith-siege-pill', 'section').hidden = true;
  reg('monolith-role-badge', 'span');
  reg('monolith-phase-badge', 'span');
  reg('monolith-clock-timer', 'span');
  reg('monolith-clock-progress', 'div');
  reg('monolith-clock-fill', 'i');
  reg('monolith-outer-bar', 'div');
  reg('monolith-outer-fill', 'i');
  reg('monolith-outer-text', 'span');
  reg('monolith-keep-bar', 'div');
  reg('monolith-keep-fill', 'i');
  reg('monolith-keep-text', 'span');

  // Endgame dialog elements
  const endgameDialog = reg('endgame-dialog', 'dialog');
  reg('endgame-kicker');
  reg('endgame-title');
  reg('endgame-subtitle');
  reg('endgame-hero-teams');
  reg('endgame-stats');
  reg('endgame-debrief').hidden = true;
  reg('endgame-grade-col');
  reg('endgame-grade-letter');
  reg('endgame-grade-scale');
  reg('btn-endgame-new-seed', 'button');
  const btnEndgameSwap = reg('btn-endgame-swap-sides', 'button');
  btnEndgameSwap.hidden = true;
  reg('btn-endgame-continue-endless', 'button').hidden = true;
  reg('btn-endgame-play-again', 'button');
  endgameDialog.appendChild(btnEndgameSwap);

  // Observer briefing host
  reg('observer-hud-root');
  reg('replay-briefing-overlay');

  globalThis.document = {
    body: makeFakeElement('body'),
    documentElement: makeFakeElement('html'),
    getElementById: (id) => byId.get(id) || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (tag) => makeFakeElement(tag),
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.window = {
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.HTMLInputElement = function HTMLInputElement() {};
  globalThis.HTMLDialogElement = function HTMLDialogElement() {};

  return {
    byId,
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.HTMLInputElement = prevHtmlInput;
      globalThis.HTMLDialogElement = prevHtmlDialog;
    },
  };
}

class FakeRoom {
  constructor(peersMap, localId) {
    this._peersMap = peersMap;
    this.localPeerId = localId;
    this.roomCode = 'MALF-MS98';
    this.peers = new Map();
    this.inMatch = false;
    this.onPeerJoined = null;
    this.onPeerLeft = null;
    this.onMessage = null;
    peersMap.set(localId, this);
  }
  setInMatch(v) {
    this.inMatch = Boolean(v);
  }
  setMaxPeers() {}
  getPeers() {
    return [...this.peers.values()];
  }
  getRttMs() {
    return 12;
  }
  getStatus() {
    return { snapNegotiated: true, dataChannelOpenMs: 8 };
  }
  async hostRoom() {
    this.roomCode = 'MALF-MS98';
    this.peers.clear();
    this._peersMap.set(this.localPeerId, this);
    return { roomCode: this.roomCode, peerId: this.localPeerId };
  }
  async joinRoom(code, callsign) {
    this.roomCode = code || 'MALF-MS98';
    this.peers.clear();
    this._peersMap.set(this.localPeerId, this);
    const host = [...this._peersMap.values()].find((r) => r.localPeerId !== this.localPeerId);
    if (host) {
      host.peers.set(this.localPeerId, { peerId: this.localPeerId, callsign });
      this.peers.set(host.localPeerId, { peerId: host.localPeerId, callsign: 'Host' });
      this.onPeerJoined?.({ peerId: host.localPeerId, callsign: 'Host' });
      host.onPeerJoined?.({ peerId: this.localPeerId, callsign });
    }
    return { roomCode: this.roomCode, peerId: this.localPeerId };
  }
  send(peerId, payload) {
    const dest = this._peersMap.get(peerId);
    if (!dest) return false;
    dest.onMessage?.(this.localPeerId, JSON.parse(JSON.stringify(payload)));
    return true;
  }
  sendToHost(payload) {
    const host = [...this._peersMap.values()].find((r) => r.localPeerId !== this.localPeerId);
    if (!host) return false;
    host.onMessage?.(this.localPeerId, JSON.parse(JSON.stringify(payload)));
    return true;
  }
  broadcast(payload, excludePeerId = null) {
    let count = 0;
    for (const [pid, r] of this._peersMap.entries()) {
      if (pid === this.localPeerId || pid === excludePeerId) continue;
      r.onMessage?.(this.localPeerId, JSON.parse(JSON.stringify(payload)));
      count++;
    }
    return count;
  }
  close() {
    this._peersMap.delete(this.localPeerId);
  }
}

// =========================================================================
// 1. HTML, CSS & Map Catalog Wiring
// =========================================================================

describe('Monolith Siege Lobby, HUD & Sync (#198)', () => {
  test('index.html, CSS modules, and getMapsForMode expose Monolith Siege controls & maps', () => {
    const root = process.cwd();
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    for (const id of [
      'btn-gamemode-monolith',
      'lobby-monolith-panel',
      'monolith-role-group',
      'btn-monolith-swap-sides',
      'monolith-duration-group',
      'monolith-tier-group',
      'monolith-siege-pill',
      'monolith-role-badge',
      'monolith-phase-badge',
      'monolith-clock-timer',
      'monolith-outer-bar',
      'monolith-keep-bar',
      'btn-endgame-swap-sides',
    ]) {
      assert.ok(html.includes(`id="${id}"`), `index.html missing #${id}`);
    }
    assert.ok(html.includes('data-game-mode="monolith_siege"'));

    const lobbyCss = readFileSync(join(root, 'styles/hud/lobbyRosterSettings.css'), 'utf8');
    const topbarCss = readFileSync(join(root, 'styles/hud/topbar.css'), 'utf8');
    const observerCss = readFileSync(join(root, 'styles/hud/observer.css'), 'utf8');
    assert.ok(lobbyCss.includes('.lobby-monolith-panel'));
    assert.ok(topbarCss.includes('.monolith-siege-pill'));
    assert.ok(observerCss.includes('.obs-event-marker.is-citadel_breach'));

    const maps = getMapsForMode('monolith_siege');
    assert.equal(maps[0].id, 'monolith_citadel');
    assert.equal(maps[1].id, 'iron_bastion');
    assert.ok(
      maps.some((m) => m.id === 'rustbasin'),
      'includes compatible skirmish maps'
    );
  });

  // =========================================================================
  // 2. Role Enforcement Helpers, Lobby Role Selector & skirmishSetupStore
  // =========================================================================

  test('role helpers enforce >= 1 Defender and >= 1 Attacker and swap cleanly', () => {
    const slots = [{ siegeRole: 'attacker' }, { siegeRole: 'attacker' }, { siegeRole: 'attacker' }];
    normalizeMonolithSlotRoles(slots);
    assert.equal(slots[0].siegeRole, 'defender');
    assert.equal(slots[0].allianceTeam, 1);
    assert.equal(slots[1].siegeRole, 'attacker');
    assert.equal(slots[1].allianceTeam, 2);
    assert.equal(deriveMonolithSiegeSplit(slots), '1v2');

    // Setting the only Defender to Attacker automatically flips another slot to Defender
    setMonolithSlotRole(slots, 0, 'attacker');
    assert.ok(slots.some((s) => s.siegeRole === 'defender'));
    assert.ok(slots.some((s) => s.siegeRole === 'attacker'));

    // Swap flips every side cleanly
    const twoVtwo = [
      { siegeRole: 'defender' },
      { siegeRole: 'defender' },
      { siegeRole: 'attacker' },
      { siegeRole: 'attacker' },
    ];
    assert.equal(deriveMonolithSiegeSplit(twoVtwo), '2v2');
    swapMonolithSlotRoles(twoVtwo);
    assert.deepEqual(
      twoVtwo.map((s) => s.siegeRole),
      ['attacker', 'attacker', 'defender', 'defender']
    );
    assert.deepEqual(
      twoVtwo.map((s) => s.allianceTeam),
      [2, 2, 1, 1]
    );
  });

  test('DialogsController lobby switches to monolith_siege, exposes Role/Swap/Duration/Tier, and exports options', () => {
    const harness = installFakeDom();
    try {
      const dialogs = new DialogsController();
      harness.byId.get('btn-gamemode-monolith').click();
      assert.equal(dialogs.lobbyState.gameMode, 'monolith_siege');
      assert.equal(dialogs.lobbyState.mapId, 'monolith_citadel');
      assert.equal(harness.byId.get('lobby-monolith-panel').hidden, false);

      // Select 15m duration & Fortified tier
      const durBtn = harness.byId.get('monolith-duration-group').querySelector('[data-monolith-duration="900"]');
      durBtn.click();
      const tierBtn = harness.byId.get('monolith-tier-group').querySelector('[data-monolith-tier="fortified"]');
      tierBtn.click();
      assert.deepEqual(dialogs.lobbyState.monolithSiegeConfig, {
        siegeDurationSec: 900,
        citadelTier: 'fortified',
        defenderResources: MONOLITH_SIEGE_CONFIG.defaults.defenderResources,
      });
      // Each rule row says what its selected option does
      assert.match(harness.byId.get('monolith-duration-desc').textContent, /^Orbital relief lands after 15 minutes/);
      assert.match(harness.byId.get('monolith-tier-desc').textContent, /^T3 Yard behind T2 walls/);
      assert.match(harness.byId.get('monolith-role-desc').textContent, /^Hold the walled Citadel/);
      assert.match(harness.byId.get('lobby-monolith-hint').textContent, /^1 Defender vs 1 Attacker$/);

      // Switching from 2P Skirmish keeps 2P (1v1) on monolith_citadel: slot 0 Defender, slot 1 Attacker
      let opts = dialogs.getSkirmishOptions();
      assert.equal(opts.gameMode, 'monolith_siege');
      assert.equal(opts.slots.length, 2);
      assert.equal(opts.slots[0].siegeRole, 'defender');
      assert.equal(opts.slots[1].siegeRole, 'attacker');

      // Switching to 4P tab scales monolith_citadel to 4 slots (1v3): slot 0 Defender, slots 1..3 Attackers
      harness.byId.get('tab-map-4p').click();
      opts = dialogs.getSkirmishOptions();
      assert.equal(opts.slots.length, 4);
      assert.equal(opts.slots[0].siegeRole, 'defender');
      assert.equal(opts.slots[1].siegeRole, 'attacker');
      assert.equal(opts.slots[3].siegeRole, 'attacker');

      // 1-click Swap Sides flips Attacker/Defender teams cleanly
      harness.byId.get('btn-monolith-swap-sides').click();
      opts = dialogs.getSkirmishOptions();
      assert.equal(opts.slots[0].siegeRole, 'attacker');
      assert.equal(opts.slots[0].allianceTeam, 2);
      assert.equal(opts.slots[1].siegeRole, 'defender');
      assert.equal(opts.slots[1].allianceTeam, 1);
      assert.match(
        harness.byId.get('monolith-role-desc').textContent,
        /^Storm the Citadel/,
        'the line follows the local side'
      );
      assert.ok(opts.slots.some((s) => s.siegeRole === 'defender'));
      assert.ok(opts.slots.some((s) => s.siegeRole === 'attacker'));

      // Switching away clears monolith panel
      harness.byId.get('btn-gamemode-skirmish').click();
      assert.equal(dialogs.lobbyState.gameMode, 'skirmish');
      assert.equal(harness.byId.get('lobby-monolith-panel').hidden, true);
    } finally {
      harness.restore();
    }
  });

  test('skirmishSetupStore round-trips monolith_siege, monolithSiegeConfig, and slot siegeRole', () => {
    const captured = captureSkirmishSetup(
      {
        gameMode: 'monolith_siege',
        monolithSiegeConfig: { siegeDurationSec: 1500, citadelTier: 'fortified', defenderResources: 'abundant' },
        mapId: 'iron_bastion',
        startingCredits: 3000,
        slots: [
          { isHuman: true, faction: 'aurelia', siegeRole: 'attacker', allianceTeam: 2, colorIndex: 0 },
          {
            isHuman: false,
            faction: 'ironbloom',
            difficulty: 'brutal',
            siegeRole: 'defender',
            allianceTeam: 1,
            colorIndex: 1,
          },
          {
            isHuman: false,
            faction: 'chitin',
            difficulty: 'hard',
            siegeRole: 'attacker',
            allianceTeam: 2,
            colorIndex: 2,
          },
        ],
      },
      3
    );
    assert.equal(captured.gameMode, 'monolith_siege');
    assert.equal(captured.players, 3);
    assert.deepEqual(captured.monolithSiegeConfig, {
      siegeDurationSec: 1500,
      citadelTier: 'fortified',
      defenderResources: 'abundant',
    });
    assert.deepEqual(
      captured.slots.map((s) => s.siegeRole),
      ['attacker', 'defender', 'attacker']
    );

    const normalized = normalizeSkirmishSetup(JSON.parse(JSON.stringify(captured)));
    assert.ok(normalized);
    assert.equal(normalized.gameMode, 'monolith_siege');
    assert.equal(normalized.slots[0].siegeRole, 'attacker');
    assert.equal(normalized.slots[1].siegeRole, 'defender');

    const restoredOpts = skirmishSetupToOptions(normalized);
    assert.equal(restoredOpts.gameMode, 'monolith_siege');
    assert.equal(restoredOpts.monolithPlayers, 3);
    assert.equal(restoredOpts.monolithSiegeConfig.citadelTier, 'fortified');
    assert.equal(restoredOpts.slots[1].siegeRole, 'defender');
  });

  // =========================================================================
  // 3. Siege Clock HUD Pill (#227 DOM Caching) & Minimap Perimeter FoW
  // =========================================================================

  test('Topbar Siege Clock Pill caches DOM writes (#227), reflects breach phases, and enforces FoW jump guard', () => {
    const harness = installFakeDom();
    try {
      let jumpedTo = null;
      const hud = new HUDController(makeFakeElement('canvas'), {
        onJumpToTarget: (pos) => {
          jumpedTo = pos;
        },
      });

      // Hidden in Skirmish
      const skirmMap = generateMap('rustbasin', 101);
      const skirmSim = new Simulation(skirmMap, { enableAI: false, seed: 101, gameMode: 'skirmish' });
      hud._updateMonolithSiegeHud(skirmSim, {});
      assert.equal(harness.byId.get('monolith-siege-pill').hidden, true);

      // Defender POV in Monolith Siege
      const simDef = makeMonolithSim({
        seed: 19802,
        monolithSiegeConfig: { siegeDurationSec: 900, citadelTier: 'standard' },
        slots: [
          { isHuman: true, faction: 'ironbloom', siegeRole: 'defender', allianceTeam: 1 },
          { isHuman: false, faction: 'glassbone', siegeRole: 'attacker', allianceTeam: 2 },
        ],
        localTeam: 0,
      });
      const defView = getMonolithSiegeViewState(simDef, 0, false);
      assert.equal(defView.visible, true);
      assert.equal(defView.role, 'defender');
      assert.equal(defView.phaseText, 'HOLDOUT');
      assert.equal(defView.timerText, '15:00');
      assert.equal(defView.citadelRevealed, true);
      assert.ok(defView.targetX !== null && defView.targetZ !== null);

      hud._updateMonolithSiegeHud(simDef, {});
      const pill = harness.byId.get('monolith-siege-pill');
      const clockEl = harness.byId.get('monolith-clock-timer');
      const outerFill = harness.byId.get('monolith-outer-fill');
      assert.equal(pill.hidden, false);
      assert.equal(clockEl.textContent, '15:00');

      // #227 DOM cache: repeated update with no state change writes zero DOM mutations
      const textWrites1 = clockEl._textWrites;
      const widthWrites1 = outerFill._styleWidthWrites;
      hud._updateMonolithSiegeHud(simDef, {});
      assert.equal(clockEl._textWrites, textWrites1);
      assert.equal(outerFill._styleWidthWrites, widthWrites1);

      // Click pill as Defender jumps to Citadel
      assert.equal(hud.handleMonolithPillJump(), true);
      assert.ok(jumpedTo && Number.isFinite(jumpedTo.x));

      // Attacker POV with unexplored fog cannot jump to Citadel
      jumpedTo = null;
      const simAtk = makeMonolithSim({
        seed: 19803,
        slots: [
          { isHuman: true, faction: 'ironbloom', siegeRole: 'attacker', allianceTeam: 2 },
          { isHuman: false, faction: 'glassbone', siegeRole: 'defender', allianceTeam: 1 },
        ],
        localTeam: 0,
      });
      const cc = simAtk.monolithSiege.citadelCenter;
      simAtk.teamFogs[0].grid[cc.tz * MAP_SIZE + cc.tx] = 0;
      const atkViewHidden = getMonolithSiegeViewState(simAtk, 0, false);
      assert.equal(atkViewHidden.role, 'attacker');
      assert.equal(atkViewHidden.citadelRevealed, false);
      assert.equal(atkViewHidden.targetX, null);
      hud._updateMonolithSiegeHud(simAtk, {});
      assert.equal(hud.handleMonolithPillJump(), false);
      assert.equal(jumpedTo, null);

      // Transition to outer_bailey breach updates badge
      const outerId = simAtk.monolithSiege.outerBaileyBaseline[0].id;
      const outerB = simAtk.buildingById.get(outerId);
      outerB.hp = 0;
      simAtk._cleanupDead();
      simAtk.step(SIM_DT);
      const breachView = getMonolithSiegeViewState(simAtk, 0, true);
      assert.equal(breachView.phase, 'outer_bailey');
      assert.equal(breachView.phaseText, 'OUTER BAILEY');
    } finally {
      harness.restore();
    }
  });

  test('Minimap Citadel perimeter markers strictly respect Fog of War for Attackers', () => {
    const harness = installFakeDom();
    try {
      const sim = makeMonolithSim({
        seed: 19804,
        slots: [
          { isHuman: true, faction: 'aurelia', siegeRole: 'attacker', allianceTeam: 2 },
          { isHuman: false, faction: 'ironbloom', siegeRole: 'defender', allianceTeam: 1 },
        ],
        localTeam: 0,
      });
      // Ensure Attacker (team 0) has completely unexplored fog
      sim.teamFogs[0].grid.fill(0);
      const hiddenAtk = getVisibleCitadelPerimeterMarkers(sim, 0, false);
      assert.equal(hiddenAtk.visible, false);
      assert.equal(hiddenAtk.center, null);
      assert.equal(hiddenAtk.markers.length, 0);

      // Defender (team 1) and Observer (-1) see full Citadel perimeter
      const defMarkers = getVisibleCitadelPerimeterMarkers(sim, 1, false);
      assert.equal(defMarkers.visible, true);
      assert.ok(defMarkers.center !== null);
      assert.ok(defMarkers.markers.length > 0);
      const obsMarkers = getVisibleCitadelPerimeterMarkers(sim, -1, false);
      assert.equal(obsMarkers.visible, true);
      assert.equal(obsMarkers.markers.length, defMarkers.markers.length);

      // Once Attacker scouts a Citadel perimeter building tile, only explored markers appear
      const scoutTarget = defMarkers.markers[0];
      sim.teamFogs[0].grid[scoutTarget.tz * MAP_SIZE + scoutTarget.tx] = 2;
      const partialAtk = getVisibleCitadelPerimeterMarkers(sim, 0, false);
      assert.equal(partialAtk.visible, true);
      assert.ok(partialAtk.markers.some((m) => m.id === scoutTarget.id));
      assert.ok(partialAtk.markers.length < defMarkers.markers.length);

      // MinimapController renders Citadel perimeter without throwing
      const canvas = makeFakeElement('canvas');
      const minimap = new MinimapController(canvas);
      minimap._drawCitadelPerimeter(makeCanvasCtx(), sim, 1, false, 200, 200, 1.5);
    } finally {
      harness.restore();
    }
  });

  // =========================================================================
  // 4. Endgame Debrief & Swap Sides Rematch
  // =========================================================================

  test('Endgame Debrief renders Role, Time Held/Breach, Citadel HP, and Swap Sides Rematch flips teams', () => {
    const harness = installFakeDom();
    try {
      let swapRematchCfg = null;
      const dialogs = new DialogsController({
        onSwapSidesRematch: (cfg) => {
          swapRematchCfg = cfg;
        },
      });
      dialogs.setSkirmishOptions({
        gameMode: 'monolith_siege',
        mapId: 'monolith_citadel',
        monolithSiegeConfig: { siegeDurationSec: 1200, citadelTier: 'fortified', defenderResources: 'boosted' },
        slots: [
          { slotIndex: 0, isHuman: true, faction: 'ironbloom', siegeRole: 'defender', allianceTeam: 1 },
          { slotIndex: 1, isHuman: false, faction: 'glassbone', siegeRole: 'attacker', allianceTeam: 2 },
        ],
      });

      const msStats = {
        role: 'defender',
        victory: true,
        victoryReason: 'orbital_relief',
        elapsedSec: 1200,
        siegeDurationSec: 1200,
        clockRemainingSec: 0,
        reliefArrived: true,
        citadelTier: 'fortified',
        citadelHpRemaining: 9500,
        citadelMaxHp: 12000,
        citadelHpPct: 0.792,
        outerBaileyStanding: 8,
        outerBaileyTotal: 12,
        innerKeepStanding: 5,
        innerKeepTotal: 5,
        phase: 'outer_bailey',
        firstOuterBreachAtSec: 610,
        firstInnerBreachAtSec: null,
      };
      const cells = computeMonolithSiegeDebriefStats(msStats, {
        enemiesDestroyed: 42,
        unitsLost: 11,
        creditsHarvested: 8200,
        unitsTrained: 30,
      });
      assert.equal(cells[0].label, 'ROLE');
      assert.equal(cells[0].value, 'DEFENDER');
      assert.equal(cells[1].label, 'TIME HELD');
      assert.equal(cells[1].value, '20:00');
      assert.equal(cells[2].label, 'CITADEL HP REMAINING');
      assert.equal(cells[2].value, '79%');

      const teamRows = getDebriefTeamRows(
        [
          { id: 0, faction: 'ironbloom', siegeRole: 'defender', isHuman: true },
          { id: 1, faction: 'glassbone', siegeRole: 'attacker', isHuman: false },
        ],
        0
      );
      assert.ok(teamRows[0].label.includes('[DEF]'));
      assert.ok(teamRows[1].label.includes('[ATK]'));

      dialogs.openEndgame({
        victory: true,
        gameMode: 'monolith_siege',
        canRematch: true,
        monolithStats: msStats,
        mapName: 'Monolith Citadel',
        localTeam: 0,
        teams: [
          { id: 0, faction: 'ironbloom', siegeRole: 'defender', isHuman: true },
          { id: 1, faction: 'glassbone', siegeRole: 'attacker', isHuman: false },
        ],
        stats: { duration: 1200, enemiesDestroyed: 42, unitsLost: 11, creditsHarvested: 8200, unitsTrained: 30 },
      });

      assert.equal(harness.byId.get('btn-endgame-swap-sides').hidden, false);
      assert.equal(harness.byId.get('endgame-kicker').textContent, 'MONOLITH SIEGE // CITADEL HELD');

      // Trigger Swap Sides Rematch close
      harness.byId.get('endgame-dialog').close('swap-sides');
      assert.ok(swapRematchCfg);
      assert.equal(swapRematchCfg.gameMode, 'monolith_siege');
      assert.equal(swapRematchCfg.slots[0].siegeRole, 'attacker');
      assert.equal(swapRematchCfg.slots[0].allianceTeam, 2);
      assert.equal(swapRematchCfg.slots[1].siegeRole, 'defender');
      assert.equal(swapRematchCfg.slots[1].allianceTeam, 1);

      const flippedHelper = buildSwapSidesRematchOptions(swapRematchCfg);
      assert.equal(flippedHelper.slots[0].siegeRole, 'defender');
      assert.equal(flippedHelper.slots[1].siegeRole, 'attacker');
    } finally {
      harness.restore();
    }
  });

  // =========================================================================
  // 5. P2P NetSession Lobby + Snapshot + Save/Load + Replay v2 Parity
  // =========================================================================

  test('P2P NetSession syncs Monolith Siege lobby roles, Swap Sides, and host->guest snapshots', async () => {
    const peers = new Map();
    let guestLobbyState = null;
    let hostMatchStart = null;
    let guestMatchStart = null;

    const hostNet = new NetSession({
      room: new FakeRoom(peers, 'host-1'),
      onMatchStart: (p) => {
        hostMatchStart = p;
      },
    });
    const guestNet = new NetSession({
      room: new FakeRoom(peers, 'guest-1'),
      onLobbyState: (st) => {
        guestLobbyState = st;
      },
      onMatchStart: (p) => {
        guestMatchStart = p;
      },
    });

    await hostNet.host('HostCmd', {
      gameMode: 'monolith_siege',
      mapId: 'monolith_citadel',
      monolithSiegeConfig: { siegeDurationSec: 1500, citadelTier: 'fortified' },
      playerCount: 2,
      slots: [
        { slotIndex: 0, type: 'human', faction: 'ironbloom', siegeRole: 'defender' },
        { slotIndex: 1, type: 'open', faction: 'glassbone', siegeRole: 'attacker' },
      ],
    });
    await guestNet.join('MALF-MS98', 'GuestCmd');

    assert.equal(guestLobbyState.gameMode, 'monolith_siege');
    assert.deepEqual(guestLobbyState.monolithSiegeConfig, {
      siegeDurationSec: 1500,
      citadelTier: 'fortified',
      defenderResources: 'boosted',
    });
    assert.equal(guestLobbyState.slots[0].siegeRole, 'defender');
    assert.equal(guestLobbyState.slots[1].siegeRole, 'attacker');

    // Host clicks Swap Sides -> guest immediately receives flipped roles
    hostNet.updateLobbyConfig({ swapMonolithSides: true });
    assert.equal(guestLobbyState.slots[0].siegeRole, 'attacker');
    assert.equal(guestLobbyState.slots[0].allianceTeam, 2);
    assert.equal(guestLobbyState.slots[1].siegeRole, 'defender');
    assert.equal(guestLobbyState.slots[1].allianceTeam, 1);

    // Launch match and verify ResolvedMatchConfig + host->guest full & delta snapshots
    hostNet.launchMatch();
    assert.equal(hostMatchStart.matchConfig.gameMode, 'monolith_siege');
    assert.equal(guestMatchStart.matchConfig.slots[0].siegeRole, 'attacker');
    assert.equal(guestMatchStart.matchConfig.slots[1].siegeRole, 'defender');

    const map = generateMap('monolith_citadel', hostMatchStart.mapSeed, {
      players: 2,
      siegeSplit: deriveMonolithSiegeSplit(hostMatchStart.matchConfig.slots),
    });
    const hostSim = new Simulation(map, {
      ...hostMatchStart.matchConfig,
      enableAI: false,
      localTeam: 0,
    });
    const guestSim = new Simulation(map, {
      ...guestMatchStart.matchConfig,
      enableAI: false,
      localTeam: 1,
      isNetClient: true,
    });

    const fullSnap = hostSim.packNetSnapshot();
    guestSim.applyNetSnapshot(fullSnap);
    assert.deepEqual(guestSim.monolithSiege.getState(), hostSim.monolithSiege.getState());
    assert.equal(guestSim.teams[0].siegeRole, 'attacker');
    assert.equal(guestSim.teams[1].siegeRole, 'defender');

    stepSecondsAndTick(hostSim, 3);
    const outerId = hostSim.monolithSiege.outerBaileyBaseline[0].id;
    hostSim.buildingById.get(outerId).hp = 0;
    hostSim._cleanupDead();
    hostSim.step(SIM_DT);

    const deltaSnap = hostSim.packNetSnapshot(0, fullSnap);
    const mergedSnap = reconstructFullNetSnapshot(fullSnap, deltaSnap);
    guestSim.applyNetSnapshot(mergedSnap);
    assert.equal(guestSim.monolithSiege.getState().integrity.phase, 'outer_bailey');
    assert.equal(
      Math.round(guestSim.monolithSiege.getState().clockRemainingSec * 10),
      Math.round(hostSim.monolithSiege.getState().clockRemainingSec * 10)
    );
  });

  test('Replay v2, ReplayEventTracker (citadel_breach), checkpoint hashes, Save/Load & ObserverHud work end-to-end', async () => {
    const harness = installFakeDom();
    try {
      const sim = makeMonolithSim({
        seed: 19805,
        mapId: 'iron_bastion',
        players: 2,
        siegeSplit: '1v1',
        monolithSiegeConfig: { siegeDurationSec: 900, citadelTier: 'standard', defenderResources: 'boosted' },
        slots: [
          { isHuman: true, faction: 'aurelia', siegeRole: 'defender', allianceTeam: 1 },
          { isHuman: false, faction: 'rustborn', siegeRole: 'attacker', allianceTeam: 2 },
        ],
      });

      const recorder = new ReplayManager();
      const tracker = new ReplayEventTracker();
      recorder.startRecording({
        simVersion: REPLAY_SIM_VERSION,
        mapId: 'iron_bastion',
        seed: 19805,
        gameMode: 'monolith_siege',
        monolithSiegeConfig: sim.monolithSiegeConfig,
        matchConfig: {
          gameMode: 'monolith_siege',
          monolithSiegeConfig: sim.monolithSiegeConfig,
        },
        teams: sim.teams.map((t) => ({
          id: t.id,
          name: t.name,
          faction: t.faction,
          allianceTeam: t.allianceTeam,
          siegeRole: t.siegeRole,
          colorIndex: t.colorIndex,
          isHuman: Boolean(t.isHuman),
          difficulty: t.difficulty,
        })),
        localTeam: 0,
      });
      recorder.recordCheckpoint(0, computeSimCheckpointHash(sim));

      // Step 20 ticks, breach Outer Bailey, verify citadel_breach event & checkpoint hash change
      const h0 = computeSimCheckpointHash(sim);
      stepTicks(sim, 20);
      const h1 = computeSimCheckpointHash(sim);
      assert.notEqual(h0, h1, 'checkpoint hash reflects Monolith Siege clock progression');

      const outerId = sim.monolithSiege.outerBaileyBaseline[0].id;
      sim.buildingById.get(outerId).hp = 0;
      sim._cleanupDead();
      sim.step(SIM_DT);
      const eventsAfterOuter = tracker.collect(sim);
      assert.ok(
        eventsAfterOuter.some((e) => e.type === 'citadel_breach' && e.label.includes('OUTER BAILEY')),
        'emits citadel_breach marker on Outer Bailey breach'
      );

      // Save/Restore round-trip preserves exact breach timestamp, clock, and roles
      const saved = sim.serializeState();
      const map2 = generateMap('iron_bastion', 19805, { players: 2, siegeSplit: '1v1' });
      const restored = new Simulation(map2, { enableAI: false, seed: 19805, gameMode: 'monolith_siege' });
      assert.equal(restored.restoreState(saved), true);
      assert.deepEqual(restored.monolithSiege.getState(), sim.monolithSiege.getState());
      assert.equal(computeSimCheckpointHash(restored), computeSimCheckpointHash(sim));

      // Breach Inner Keep and collapse Citadel
      for (const entry of sim.monolithSiege.innerKeepBaseline) {
        const b = sim.buildingById.get(entry.id);
        if (b) b.hp = 0;
      }
      sim._cleanupDead();
      sim.step(SIM_DT);
      const eventsAfterCollapse = tracker.collect(sim);
      assert.ok(
        eventsAfterCollapse.some((e) => e.type === 'citadel_breach' && e.label.includes('COLLAPSED')),
        'emits citadel_breach marker on Citadel collapse'
      );

      recorder.recordCheckpoint(sim.tick, computeSimCheckpointHash(sim));
      const summary = buildReplaySummary(sim, eventsAfterOuter.concat(eventsAfterCollapse));
      const replayData = recorder.stopRecording(sim.tick, summary);

      // Export & Re-import gzipped Replay v2
      const gzBytes = await recorder.exportReplayBytes(replayData);
      const imported = await recorder.importReplayData(gzBytes);
      assert.equal(imported.header.matchConfig.gameMode, 'monolith_siege');
      assert.deepEqual(imported.header.matchConfig.monolithSiegeConfig, {
        siegeDurationSec: 900,
        citadelTier: 'standard',
        defenderResources: 'boosted',
      });
      assert.equal(imported.header.teams[0].siegeRole, 'defender');
      assert.equal(imported.header.teams[1].siegeRole, 'attacker');

      // Playback verification against fresh simulation
      const pbSim = makeMonolithSim({
        seed: 19805,
        mapId: 'iron_bastion',
        players: 2,
        siegeSplit: '1v1',
        monolithSiegeConfig: imported.header.matchConfig.monolithSiegeConfig,
        slots: imported.header.teams,
      });
      let mismatch = null;
      const pb = new PlaybackController(imported, {
        sim: pbSim,
        autoPlay: false,
        onCheckpointMismatch: (info) => {
          mismatch = info;
        },
      });
      pb.seekToTick(20);
      assert.equal(mismatch, null);
      assert.equal(Math.round(pbSim.monolithSiege.clockRemainingSec * 10), 8990);

      // ObserverHud briefing card includes MONOLITH SIEGE tag
      const obsHud = new ObserverHud();
      obsHud.showBriefingCard(imported, { onWatch: () => {}, onLobby: () => {} });
      const metaText = harness.byId.get('replay-briefing-overlay').querySelector('.replay-briefing-meta').textContent;
      assert.ok(metaText.includes('MONOLITH SIEGE ·'), `expected MONOLITH SIEGE tag in: ${metaText}`);
    } finally {
      harness.restore();
    }
  });

  test('Monolith Siege 2v1 slot role patch updates lobby atomically and derives 2v1 split', () => {
    assert.equal(
      deriveMonolithSiegeSplit([{ siegeRole: 'defender' }, { siegeRole: 'defender' }, { siegeRole: 'attacker' }], 3),
      '2v1'
    );
    const fakeRoom = {
      isHost: true,
      peers: new Map(),
      roomCode: 'M2V1TEST',
      lobbyConfig: null,
      updateLobbyConfig(cfg) {
        this.lobbyConfig = cfg;
      },
      broadcastLobbyState() {},
      broadcast() {},
      send() {},
    };
    const session = new NetSession(fakeRoom, { autoReconnect: false });
    session.role = 'host';
    session.lobbyState = {
      gameMode: 'monolith_siege',
      mapId: 'monolith_citadel',
      monolithSiegeConfig: { ...MONOLITH_SIEGE_CONFIG.defaults },
      slots: [
        { slotIndex: 0, type: 'human', faction: 'ironbloom', siegeRole: 'defender', allianceTeam: 1 },
        { slotIndex: 1, type: 'ai', faction: 'aurelia', siegeRole: 'attacker', allianceTeam: 2 },
        { slotIndex: 2, type: 'ai', faction: 'glassbone', siegeRole: 'attacker', allianceTeam: 2 },
      ],
    };
    assert.equal(session.updateLobbyConfig({ monolithSlotRoles: ['defender', 'defender', 'attacker'] }), true);
    assert.equal(session.lobbyState.slots[0].siegeRole, 'defender');
    assert.equal(session.lobbyState.slots[0].allianceTeam, 1);
    assert.equal(session.lobbyState.slots[1].siegeRole, 'defender');
    assert.equal(session.lobbyState.slots[1].allianceTeam, 1);
    assert.equal(session.lobbyState.slots[2].siegeRole, 'attacker');
    assert.equal(session.lobbyState.slots[2].allianceTeam, 2);
  });
});

function stepSecondsAndTick(sim, sec) {
  stepTicks(sim, Math.round(sec / SIM_DT));
}
