import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { SIM_DT, getMapsForMode, normalizeGauntletConfig } from '../src/game/config.js';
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
import { alertFamilyFor, alertToastOptions } from '../src/ui/alertStack.js';
import {
  DialogsController,
  buildNextGauntletOperationOptions,
  computeGauntletDebriefStats,
  getNextGauntletOperationId,
} from '../src/ui/dialogs.js';
import { HUDController, getGauntletHudViewState } from '../src/ui/hud.js';
import {
  clearGauntletMedalsMemoryFallback,
  formatGauntletMedalBadge,
  getGauntletBestMedal,
  loadGauntletMedals,
  recordGauntletMedal,
} from '../src/ui/matchHistory.js';
import { getVisibleGauntletMarkers } from '../src/ui/minimap.js';
import { ObserverHud } from '../src/ui/observerHud.js';
import { captureSkirmishSetup, normalizeSkirmishSetup, skirmishSetupToOptions } from '../src/ui/skirmishSetupStore.js';

function stepTicks(sim, ticks) {
  for (let i = 0; i < ticks; i++) {
    sim.step(SIM_DT);
  }
}

function makeGauntletSlots(playerCount = 1, loadoutFaction = 'aurelia') {
  const slots = [];
  for (let i = 0; i < playerCount; i++) {
    slots.push({
      slotIndex: i,
      isHuman: true,
      name: `Commander ${i + 1}`,
      faction: i === 0 ? loadoutFaction : 'ironbloom',
      difficulty: 'normal',
      allianceTeam: 1,
      colorIndex: i,
    });
  }
  slots.push({
    slotIndex: playerCount,
    isHuman: false,
    name: 'Hostile Garrison',
    faction: 'ironbloom',
    difficulty: 'hard',
    allianceTeam: 2,
    colorIndex: 2,
  });
  return slots;
}

function makeGauntletSim(opts = {}) {
  const seed = opts.seed ?? 21301;
  const operationId = opts.operationId || 'gauntlet_blackout';
  const playerCount = opts.players ?? 1;
  const map = opts.map || generateMap(operationId, seed, { players: playerCount });
  return new Simulation(map, {
    enableAI: opts.enableAI ?? false,
    seed,
    dayNightEnabled: false,
    weatherEnabled: false,
    gameMode: 'tactical_gauntlet',
    gauntletConfig: normalizeGauntletConfig({
      operationId,
      loadout: opts.loadout || 'combined_arms',
      difficulty: opts.difficulty || 'standard',
      ...(opts.gauntletConfig || {}),
    }),
    slots: opts.slots || makeGauntletSlots(playerCount),
    ...(opts.localTeam !== undefined ? { localTeam: opts.localTeam } : {}),
    ...(opts.isNetClient !== undefined ? { isNetClient: opts.isNetClient } : {}),
  });
}

// =========================================================================
// Minimal DOM Harness for Lobby, No-Base RTT HUD, Debrief & Observer HUD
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

function matchesSimpleSelector(el, sel) {
  if (!el || !sel) return false;
  const parts = String(sel)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.some((p) => {
    if (p.startsWith('#')) return el.id === p.slice(1);
    if (p.startsWith('.')) return el.classList?.contains?.(p.slice(1));
    if (/^[a-z]+$/i.test(p)) return el.tagName === p.toUpperCase();
    const tagClsMatch = /^([a-z]+)\.([a-zA-Z0-9_-]+)$/i.exec(p);
    if (tagClsMatch) {
      return el.tagName === tagClsMatch[1].toUpperCase() && el.classList?.contains?.(tagClsMatch[2]);
    }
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
        if (!n || typeof n === 'string') continue;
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

function installFakeDom() {
  const byId = new Map();
  const bySelector = new Map();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevHtmlInput = globalThis.HTMLInputElement;
  const prevHtmlDialog = globalThis.HTMLDialogElement;

  let createdCount = 0;

  const reg = (id, tag = 'div', setup) => {
    const el = makeFakeElement(tag, id);
    if (setup) setup(el);
    byId.set(id, el);
    return el;
  };

  const regSel = (sel, tag = 'div', cls = '') => {
    const el = makeFakeElement(tag);
    if (cls) el.className = cls;
    bySelector.set(sel, el);
    return el;
  };

  const lobbyGamemodeToggle = reg('lobby-gamemode-toggle');
  for (const [id, gm, sel] of [
    ['btn-gamemode-skirmish', 'skirmish', 'true'],
    ['btn-gamemode-siege', 'siege_protocol', 'false'],
    ['btn-gamemode-monolith', 'monolith_siege', 'false'],
    ['btn-gamemode-doomsday', 'superweapon_race', 'false'],
    ['btn-gamemode-nomadic', 'nomadic_mcv', 'false'],
    ['btn-gamemode-gauntlet', 'tactical_gauntlet', 'false'],
  ]) {
    const b = reg(id, 'button');
    b.dataset.gameMode = gm;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', sel);
    lobbyGamemodeToggle.appendChild(b);
  }

  const lobbyGauntletPanel = reg('lobby-gauntlet-panel', 'section');
  lobbyGauntletPanel.hidden = true;
  reg('lobby-gauntlet-hint', 'span');
  const gauntletOpGroup = reg('gauntlet-operation-group');
  for (const op of ['gauntlet_blackout', 'gauntlet_cryo_pass', 'gauntlet_causeway']) {
    const b = makeFakeElement('button');
    b.dataset.gauntletOperation = op;
    gauntletOpGroup.appendChild(b);
  }
  const gauntletLoadoutGroup = reg('gauntlet-loadout-group');
  for (const lo of ['combined_arms', 'stealth_specops', 'heavy_breacher']) {
    const b = makeFakeElement('button');
    b.dataset.gauntletLoadout = lo;
    gauntletLoadoutGroup.appendChild(b);
  }
  const gauntletDiffGroup = reg('gauntlet-difficulty-group');
  for (const d of ['standard', 'hard', 'brutal']) {
    const b = makeFakeElement('button');
    b.dataset.gauntletDifficulty = d;
    gauntletDiffGroup.appendChild(b);
  }
  for (const field of ['gauntlet-operation', 'gauntlet-loadout', 'gauntlet-difficulty', 'gauntlet-players']) {
    reg(`${field}-desc`, 'p');
  }
  const gauntletCoopGroup = reg('gauntlet-coop-group');
  for (const p of ['1', '2']) {
    const b = makeFakeElement('button');
    b.dataset.gauntletPlayers = p;
    gauntletCoopGroup.appendChild(b);
  }

  const lobbyMapTabs = reg('lobby-map-tabs');
  for (const [id, cat] of [
    ['tab-map-survival', 'survival'],
    ['tab-map-gauntlet', 'gauntlet'],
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
  regSel('.lobby-theater-panel', 'section', 'lobby-theater-panel');
  regSel('.lobby-options-panel', 'section', 'lobby-options-panel');

  // HUD chrome & Tactical Gauntlet HUD elements
  reg('app');
  reg('match-clock');
  reg('btn-home', 'button');
  reg('btn-harv', 'button');
  reg('btn-army', 'button');
  reg('btn-tech', 'button');
  reg('production-grid');
  reg('powers-bar');
  regSel('.build-tabs', 'div', 'build-tabs');
  regSel('.sidebar-footer', 'div', 'sidebar-footer');
  regSel('.ribbon-resources', 'div', 'ribbon-resources');

  const gPill = reg('gauntlet-objectives-pill', 'section');
  gPill.hidden = true;
  reg('gauntlet-op-badge', 'span');
  reg('gauntlet-medal-badge', 'span');
  reg('gauntlet-skydrop-badge', 'span').hidden = true;
  reg('gauntlet-clock-timer', 'span');
  reg('gauntlet-objectives-list');
  reg('gauntlet-checkpoints-row').hidden = true;

  const gSquad = reg('gauntlet-squad-panel', 'section');
  gSquad.hidden = true;
  reg('gauntlet-squad-count', 'span');
  reg('btn-gauntlet-select-all', 'button');
  reg('gauntlet-squad-list');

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
  reg('btn-endgame-swap-sides', 'button').hidden = true;
  reg('btn-endgame-continue-endless', 'button').hidden = true;
  reg('btn-endgame-play-again', 'button');
  const btnNextOp = reg('btn-endgame-next-operation', 'button');
  btnNextOp.hidden = true;
  endgameDialog.appendChild(btnNextOp);

  // Observer briefing host
  reg('observer-hud-root');
  reg('replay-briefing-overlay');

  globalThis.document = {
    body: makeFakeElement('body'),
    documentElement: makeFakeElement('html'),
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => bySelector.get(sel) || null,
    querySelectorAll: () => [],
    createElement: (tag) => {
      createdCount++;
      return makeFakeElement(tag);
    },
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
    bySelector,
    getCreatedCount: () => createdCount,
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
    this.roomCode = 'MALF-G213';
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
    this.roomCode = 'MALF-G213';
    this.peers.clear();
    this._peersMap.set(this.localPeerId, this);
    return { roomCode: this.roomCode, peerId: this.localPeerId };
  }
  async joinRoom(code, callsign) {
    this.roomCode = code || 'MALF-G213';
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

describe('Tactical Gauntlet UI, Lobby, HUD & Sync (#213)', () => {
  test('Lobby Operation/Loadout/Difficulty/1P-2P picker, medal badges & Skirmish preservation', () => {
    clearGauntletMedalsMemoryFallback();
    const dom = installFakeDom();
    try {
      recordGauntletMedal({
        operationId: 'gauntlet_blackout',
        medal: 'gold',
        difficulty: 'hard',
        score: 2150,
        timeSec: 310,
        preservationPct: 95,
        secondaryCompleted: 2,
        secondaryTotal: 2,
      });

      const dialogs = new DialogsController();
      const gTab = dom.byId.get('btn-gamemode-gauntlet');
      gTab.click();

      assert.equal(dialogs._isGauntletMode(), true);
      assert.equal(dom.byId.get('lobby-gauntlet-panel').hidden, false);
      assert.equal(dom.bySelector.get('.lobby-options-panel').hidden, true);
      assert.equal(dom.byId.get('btn-guided-skirmish').hidden, true);
      assert.equal(dom.byId.get('tab-map-gauntlet').hidden, false);
      assert.equal(dom.byId.get('tab-map-2p').hidden, true);
      assert.equal(dom.byId.get('lobby-subtitle').textContent, 'Tactical Gauntlet');

      // Operation cards render the 3 operations and earned Gold medal badge
      const cards = dom.byId.get('lobby-map-cards').children;
      assert.equal(cards.length, getMapsForMode('tactical_gauntlet').length);
      const blackoutCard = cards.find((c) => c.dataset.mapId === 'gauntlet_blackout');
      assert.ok(blackoutCard, 'Blackout card rendered');
      const medalBadgeEl = blackoutCard.querySelector('.gauntlet-medal-badge');
      assert.ok(medalBadgeEl, 'Gold medal badge rendered on Blackout card');
      assert.equal(medalBadgeEl.textContent, 'GOLD');
      assert.equal(medalBadgeEl.classList.contains('medal-gold'), true);

      // Select Cryo Pass via Battlefield operation cards, Stealth Spec-Ops, Hard difficulty, and 2P Co-op
      const cryoCard = cards.find((c) => c.dataset.mapId === 'gauntlet_cryo_pass');
      assert.ok(cryoCard, 'Cryo Pass card rendered');
      cryoCard.click();
      dialogs.frontMapBrowser.commit();
      dom.byId
        .get('gauntlet-loadout-group')
        .children.find((b) => b.dataset.gauntletLoadout === 'stealth_specops')
        .click();
      dom.byId
        .get('gauntlet-difficulty-group')
        .children.find((b) => b.dataset.gauntletDifficulty === 'hard')
        .click();
      const coop2Btn = dom.byId.get('gauntlet-coop-group').children.find((b) => b.dataset.gauntletPlayers === '2');
      assert.equal(coop2Btn.disabled, true);
      assert.equal(coop2Btn.title, 'Available in Multiplayer Co-op');
      coop2Btn.click();

      // Solo remains 1P-locked when 2P Co-op is disabled
      assert.equal(dom.byId.get('lobby-preview-name').textContent, 'Operation Cryo Pass');
      assert.match(dom.byId.get('lobby-preview-desc').textContent, /canyon assault/i);
      assert.match(dom.byId.get('gauntlet-loadout-desc').textContent, /^Squad of 10: 2 Skimmers/);
      assert.equal(
        dom.byId.get('gauntlet-difficulty-desc').textContent,
        'The Hostile Garrison is commanded by the Hard AI.'
      );
      assert.equal(dom.byId.get('gauntlet-players-desc').textContent, 'You run the whole operation alone.');
      assert.equal(dom.byId.get('lobby-gauntlet-hint').textContent, 'Operation Cryo Pass · 1P Solo');
      const soloOpts = dialogs.getSkirmishOptions();
      assert.equal(soloOpts.gauntletPlayers, 1);
      assert.equal(soloOpts.slots.length, 2);
      assert.equal(soloOpts.slots[0].isHuman, true);
      assert.equal(soloOpts.slots[1].isHuman, false);
      assert.equal(soloOpts.slots[1].allianceTeam, 2);

      // Switching to Multiplayer Co-op unlocks 2P Co-op cleanly
      dialogs.setLobbyMode('multiplayer');
      assert.equal(coop2Btn.disabled, false);
      coop2Btn.click();
      assert.match(dom.byId.get('gauntlet-players-desc').textContent, /^Two players/);
      assert.equal(dom.byId.get('lobby-gauntlet-hint').textContent, 'Operation Cryo Pass · 2P Co-op');

      const opts = dialogs.getSkirmishOptions();
      assert.equal(opts.gameMode, 'tactical_gauntlet');
      assert.equal(opts.mapId, 'gauntlet_cryo_pass');
      assert.equal(opts.gauntletPlayers, 2);
      assert.equal(opts.gauntletConfig.operationId, 'gauntlet_cryo_pass');
      assert.equal(opts.gauntletConfig.loadout, 'stealth_specops');
      assert.equal(opts.gauntletConfig.difficulty, 'hard');
      assert.equal(opts.slots.length, 3);
      assert.equal(opts.slots[0].isHuman, true);
      assert.equal(opts.slots[0].allianceTeam, 1);
      assert.equal(opts.slots[1].isHuman, true);
      assert.equal(opts.slots[1].allianceTeam, 1);
      assert.equal(opts.slots[2].isHuman, false);
      assert.equal(opts.slots[2].allianceTeam, 2);

      // Skirmish setup store captures and restores Gauntlet setup cleanly (in multiplayer)
      const captured = captureSkirmishSetup(dialogs.lobbyState, dialogs._getActivePlayerCount());
      const normalized = normalizeSkirmishSetup(captured);
      assert.ok(normalized);
      assert.equal(normalized.gameMode, 'tactical_gauntlet');
      assert.equal(normalized.mapId, 'gauntlet_cryo_pass');
      assert.equal(normalized.players, 2);
      const restoredOpts = skirmishSetupToOptions(normalized);
      assert.equal(restoredOpts.gameMode, 'tactical_gauntlet');
      assert.equal(restoredOpts.gauntletConfig.loadout, 'stealth_specops');
      assert.equal(restoredOpts.gauntletPlayers, 2);

      dialogs.setLobbyMode('solo');
      assert.equal(dialogs.getSkirmishOptions().gauntletPlayers, 1);

      // Switching back to Skirmish keeps base Skirmish lobby chrome 100% intact and resets slot 2 back to AI
      dom.byId.get('btn-gamemode-skirmish').click();
      assert.equal(dialogs._isGauntletMode(), false);
      assert.equal(dom.byId.get('lobby-gauntlet-panel').hidden, true);
      assert.equal(dom.bySelector.get('.lobby-options-panel').hidden, false);
      assert.equal(dom.byId.get('tab-map-2p').hidden, false);
      assert.equal(dom.byId.get('tab-map-gauntlet').hidden, true);
      assert.equal(dialogs.lobbyState.slots[0].isHuman, true);
      assert.equal(dialogs.lobbyState.slots[1].isHuman, false);
      const slot2Row = dom.byId.get('lobby-roster-list').children[1];
      assert.ok(slot2Row, 'Skirmish Slot 2 roster row rendered');
      assert.ok(
        slot2Row.querySelector('.lobby-slot-diff'),
        'Skirmish Slot 2 renders AI difficulty stepper after leaving 2P Co-op Gauntlet'
      );
      assert.equal(slot2Row.querySelector('.lobby-human-pill'), null, 'Skirmish Slot 2 must not keep HUMAN pill');

      // Toggling Gauntlet 2P Co-op (multiplayer) -> Siege Protocol also resets slot 2 back to AI
      dialogs.setLobbyMode('multiplayer');
      dom.byId.get('btn-gamemode-gauntlet').click();
      dom.byId
        .get('gauntlet-coop-group')
        .children.find((b) => b.dataset.gauntletPlayers === '2')
        .click();
      assert.equal(dialogs.lobbyState.slots[1].isHuman, true);
      dom.byId.get('btn-gamemode-siege').click();
      assert.equal(dialogs.lobbyState.slots[0].isHuman, true);
      assert.equal(dialogs.lobbyState.slots[1].isHuman, false);
      dialogs.setLobbyMode('solo');

      // Medal store keeps higher medal rank (Silver does not overwrite Gold)
      const dupComp = recordGauntletMedal({
        operationId: 'gauntlet_blackout',
        medal: 'silver',
        difficulty: 'hard',
        score: 9999,
      });
      assert.equal(dupComp.isNewBest, false);
      const best = getGauntletBestMedal(loadGauntletMedals(), { operationId: 'gauntlet_blackout' });
      assert.equal(best.bestMedal, 'gold');
      assert.equal(formatGauntletMedalBadge(best).text, 'GOLD');
    } finally {
      clearGauntletMedalsMemoryFallback();
      dom.restore();
    }
  });

  test('No-base RTT HUD hides base tabs in Gauntlet, leaves Skirmish untouched, selects specialists, and satisfies #227 zero-DOM-write cache', () => {
    const dom = installFakeDom();
    try {
      const selectedUnitCalls = [];
      const jumpedTargets = [];
      let selectAllCalls = 0;
      const canvas = dom.byId.get('lobby-map-preview');
      const hud = new HUDController(canvas, {
        onSelectUnit: (id, focus) => selectedUnitCalls.push({ id, focus }),
        onJumpToTarget: (pos) => jumpedTargets.push(pos),
        onSelectAllArmy: () => {
          selectAllCalls++;
        },
      });

      const sim = makeGauntletSim({ operationId: 'gauntlet_blackout', loadout: 'combined_arms', players: 1 });
      stepTicks(sim, 2);

      // Verify specialists exist in Combined-Arms loadout and appear first in Squad Roster
      const view = getGauntletHudViewState(sim, 0, []);
      assert.equal(view.visible, true);
      assert.equal(view.objectives.length >= 2, true);
      const sapper = view.squad.find((u) => u.type === 'engineer');
      const towrig = view.squad.find((u) => u.type === 'towrig');
      assert.ok(sapper, 'Sapper present in Combined-Arms squad roster');
      assert.ok(towrig, 'Tow-Rig present in Combined-Arms squad roster');
      assert.equal(sapper.roleTag, 'SAPPER');
      assert.equal(towrig.roleTag, 'TOW-RIG');

      // Update HUD in Tactical Gauntlet -> base chrome hidden, RTT panels shown
      hud.update(sim, { selectedIds: [sapper.id] });
      assert.equal(dom.bySelector.get('.build-tabs').hidden, true);
      assert.equal(dom.byId.get('btn-tech').hidden, true);
      assert.equal(dom.byId.get('production-grid').hidden, true);
      assert.equal(dom.bySelector.get('.sidebar-footer').hidden, true);
      assert.equal(dom.byId.get('powers-bar').hidden, true);
      assert.equal(dom.byId.get('btn-home').hidden, true);
      assert.equal(dom.byId.get('btn-harv').hidden, true);
      assert.equal(dom.bySelector.get('.ribbon-resources').hidden, true);
      assert.equal(dom.byId.get('gauntlet-objectives-pill').hidden, false);
      assert.equal(dom.byId.get('gauntlet-squad-panel').hidden, false);

      // Click Sapper and Tow-Rig roster rows -> triggers onSelectUnit(id, true)
      const squadRows = dom.byId.get('gauntlet-squad-list').children.filter((c) => !c.hidden);
      assert.equal(squadRows.length, view.squad.length);
      const sapperRow = squadRows.find((r) => Number(r.dataset.unitId) === sapper.id);
      const towRow = squadRows.find((r) => Number(r.dataset.unitId) === towrig.id);
      assert.ok(sapperRow && towRow);
      sapperRow.click();
      towRow.click();
      assert.deepEqual(selectedUnitCalls, [
        { id: sapper.id, focus: true },
        { id: towrig.id, focus: true },
      ]);

      // Click primary objective row -> jumps camera to objective coordinates
      const objRow = dom.byId.get('gauntlet-objectives-list').children.find((c) => !c.hidden && c.dataset.jumpX);
      assert.ok(objRow, 'Objective jump row present');
      objRow.click();
      assert.equal(jumpedTargets.length, 1);

      // Click ALL button -> invokes onSelectAllArmy
      dom.byId.get('btn-gauntlet-select-all').click();
      assert.equal(selectAllCalls, 1);

      // #227 DOM cache check: steady-frame hud.update causes zero element creation and zero writes on pooled rows
      const createdBefore = dom.getCreatedCount();
      const badgeBefore = dom.byId.get('gauntlet-op-badge')._textWrites;
      const sapperWritesBefore = sapperRow.querySelector('.gauntlet-squad-name')._textWrites;
      const sapperWidthBefore = sapperRow.querySelector('.gauntlet-squad-fill')._styleWidthWrites;
      hud.update(sim, { selectedIds: [sapper.id] });
      assert.equal(dom.getCreatedCount(), createdBefore, 'Zero allocations on steady frame');
      assert.equal(
        dom.byId.get('gauntlet-op-badge')._textWrites,
        badgeBefore,
        'Zero badge text writes on steady frame'
      );
      assert.equal(
        sapperRow.querySelector('.gauntlet-squad-name')._textWrites,
        sapperWritesBefore,
        'Zero squad name writes on steady frame'
      );
      assert.equal(
        sapperRow.querySelector('.gauntlet-squad-fill')._styleWidthWrites,
        sapperWidthBefore,
        'Zero squad bar width writes on steady frame'
      );

      // Switching to a Skirmish sim restores all base-building chrome
      const skirmishMap = generateMap('rustbasin', 1337, { players: 2 });
      const skirmishSim = new Simulation(skirmishMap, { enableAI: false, seed: 1337, gameMode: 'skirmish' });
      hud.update(skirmishSim, { selectedIds: [] });
      assert.equal(dom.bySelector.get('.build-tabs').hidden, false);
      assert.equal(dom.byId.get('btn-tech').hidden, false);
      assert.equal(dom.byId.get('production-grid').hidden, false);
      assert.equal(dom.bySelector.get('.sidebar-footer').hidden, false);
      assert.equal(dom.byId.get('powers-bar').hidden, false);
      assert.equal(dom.byId.get('gauntlet-objectives-pill').hidden, true);
      assert.equal(dom.byId.get('gauntlet-squad-panel').hidden, true);
    } finally {
      dom.restore();
    }
  });

  test('Minimap objective/checkpoint markers, strict FoW on sector alarms & alertStack families', () => {
    const sim = makeGauntletSim({ operationId: 'gauntlet_blackout', players: 1 });
    stepTicks(sim, 2);

    const sectors = sim.tacticalGauntlet.getAllSectors();
    assert.ok(sectors.length > 0);
    const farSector = sectors[sectors.length - 1];
    // Force sector into alarmed state while outside player sight
    const secRuntime = sim.tacticalGauntlet.sectors.get(farSector.id);
    secRuntime.alarmState = 'alarmed';
    secRuntime.alarmTimer = 8;

    const tx = Math.floor(secRuntime.anchorX / TILE_SIZE);
    const tz = Math.floor(secRuntime.anchorZ / TILE_SIZE);
    if (sim.teamFogs?.[0]?.grid) {
      sim.teamFogs[0].grid[tz * MAP_SIZE + tx] = 0;
    }

    const foggedMarkers = getVisibleGauntletMarkers(sim, 0, false);
    assert.equal(foggedMarkers.visible, true);
    assert.equal(foggedMarkers.objectives.length >= 2, true);
    assert.equal(
      foggedMarkers.sectorAlarms.some((s) => s.id === farSector.id),
      false,
      'Unseen sector alarm must remain hidden under FoW'
    );

    const observerMarkers = getVisibleGauntletMarkers(sim, -1, false);
    assert.equal(
      observerMarkers.sectorAlarms.some((s) => s.id === farSector.id),
      true,
      'Observer POV sees all alarmed sectors'
    );

    if (sim.teamFogs?.[0]?.grid) {
      sim.teamFogs[0].grid[tz * MAP_SIZE + tx] = 2;
    }
    const scoutedMarkers = getVisibleGauntletMarkers(sim, 0, false);
    assert.equal(
      scoutedMarkers.sectorAlarms.some((s) => s.id === farSector.id),
      true,
      'Visible sector alarm appears on minimap once scouted'
    );

    // alertStack families
    assert.equal(alertFamilyFor('objective_complete', 'objective_complete'), 'objective_complete');
    assert.equal(alertFamilyFor('checkpoint_claimed', 'checkpoint_claimed'), 'checkpoint_claimed');
    assert.equal(alertFamilyFor('sector_alarm', 'sector_alarm'), 'sector_alarm');
    const toastOpts = alertToastOptions('sector_alarm', 'sector_alarm', 120, 140);
    assert.equal(toastOpts.family, 'sector_alarm');
    assert.equal(toastOpts.jump, true);
    assert.equal(toastOpts.x, 120);
    assert.equal(toastOpts.z, 140);
  });

  test('Endgame Debrief Medal stats + Retry Operation & Next Operation actions', () => {
    clearGauntletMedalsMemoryFallback();
    const dom = installFakeDom();
    try {
      const nextCalls = [];
      const retryCalls = [];
      const dialogs = new DialogsController({
        onReplay: (opts) => retryCalls.push(opts),
        onNextOperation: (opts) => nextCalls.push(opts),
      });

      // Set up lobby on Operation 1 (Blackout), Stealth Spec-Ops, Hard, 2P Co-op
      dom.byId.get('btn-gamemode-gauntlet').click();
      dom.byId
        .get('gauntlet-loadout-group')
        .children.find((b) => b.dataset.gauntletLoadout === 'stealth_specops')
        .click();
      dom.byId
        .get('gauntlet-difficulty-group')
        .children.find((b) => b.dataset.gauntletDifficulty === 'hard')
        .click();
      dom.byId
        .get('gauntlet-coop-group')
        .children.find((b) => b.dataset.gauntletPlayers === '2')
        .click();

      const gStats = {
        operationId: 'gauntlet_blackout',
        operationName: 'Operation Blackout',
        loadout: 'stealth_specops',
        difficulty: 'hard',
        victory: true,
        medal: 'gold',
        elapsedSec: 285,
        squadAlive: 9,
        squadInitial: 9,
        preservationPct: 100,
        parGoldSec: 360,
        primaryCompleted: 2,
        primaryTotal: 2,
        secondaryCompleted: 1,
        secondaryTotal: 1,
        checkpointsClaimed: 2,
        checkpointsTotal: 2,
        score: 2650,
      };

      const tiles = computeGauntletDebriefStats(gStats, {
        isNewBest: true,
        previousBestMedal: null,
        bestMedal: 'gold',
        bestScore: 2650,
        bestTimeSec: 285,
      });
      assert.equal(tiles[0].value, 'GOLD');
      assert.equal(tiles[0].badge, 'NEW MEDAL');
      assert.equal(tiles[2].value, '100%');
      assert.equal(tiles[3].value, '1 / 1');

      dialogs.openEndgame({
        victory: true,
        gameMode: 'tactical_gauntlet',
        gauntletStats: gStats,
        mapName: 'Operation Blackout',
        teams: makeGauntletSlots(2),
      });

      assert.equal(dom.byId.get('btn-endgame-new-seed').hidden, true);
      assert.equal(dom.byId.get('btn-endgame-play-again').textContent, 'RETRY OPERATION');
      assert.equal(dom.byId.get('btn-endgame-next-operation').hidden, false);
      assert.equal(getNextGauntletOperationId('gauntlet_blackout'), 'gauntlet_cryo_pass');

      // Retry Operation fires onReplay with current operation
      dom.byId.get('endgame-dialog').close('replay');
      assert.equal(retryCalls.length, 1);
      assert.equal(retryCalls[0].mapId, 'gauntlet_blackout');

      // Reopen and trigger Next Operation -> advances to Cryo Pass keeping loadout/difficulty/2P co-op
      dialogs.openEndgame({
        victory: true,
        gameMode: 'tactical_gauntlet',
        gauntletStats: gStats,
        mapName: 'Operation Blackout',
        teams: makeGauntletSlots(2),
      });
      dom.byId.get('endgame-dialog').close('next-operation');
      assert.equal(nextCalls.length, 1);
      assert.equal(nextCalls[0].gameMode, 'tactical_gauntlet');
      assert.equal(nextCalls[0].mapId, 'gauntlet_cryo_pass');
      assert.equal(nextCalls[0].gauntletConfig.operationId, 'gauntlet_cryo_pass');
      assert.equal(nextCalls[0].gauntletConfig.loadout, 'stealth_specops');
      assert.equal(nextCalls[0].gauntletConfig.difficulty, 'hard');
      assert.equal(nextCalls[0].gauntletPlayers, 1);

      // Verify helper advances Cryo Pass -> Causeway -> null and preserves explicit 2P count
      const afterCryo = buildNextGauntletOperationOptions(
        { ...nextCalls[0], gauntletPlayers: 2 },
        getNextGauntletOperationId('gauntlet_cryo_pass')
      );
      assert.equal(afterCryo.mapId, 'gauntlet_causeway');
      assert.equal(afterCryo.gauntletPlayers, 2);
      assert.equal(getNextGauntletOperationId('gauntlet_causeway'), null);
    } finally {
      clearGauntletMedalsMemoryFallback();
      dom.restore();
    }
  });

  test('Save/Load, Replay v2 timeline/seek parity, ObserverHud banner & 2P Co-op P2P sync', async () => {
    const dom = installFakeDom();
    try {
      // 1. Mid-operation Save/Load bit-for-bit parity (2P Co-op)
      const seed = 21377;
      const simA = makeGauntletSim({
        operationId: 'gauntlet_blackout',
        loadout: 'combined_arms',
        difficulty: 'hard',
        players: 2,
        seed,
      });
      stepTicks(simA, 40);
      // Claim first checkpoint cleanly if present
      const cp0 = simA.tacticalGauntlet.checkpoints[0];
      if (cp0) {
        cp0.reached = true;
        cp0.reachedAtSec = simA.time;
        cp0.reachedByTeam = 0;
      }
      const hashBeforeSave = computeSimCheckpointHash(simA);
      const savedSim = simA.serializeState();

      const mapRestore = generateMap('gauntlet_blackout', seed, { players: 2 });
      const simRestored = new Simulation(mapRestore, {
        enableAI: false,
        seed,
        dayNightEnabled: false,
        weatherEnabled: false,
        gameMode: 'tactical_gauntlet',
        gauntletConfig: normalizeGauntletConfig({
          operationId: 'gauntlet_blackout',
          loadout: 'combined_arms',
          difficulty: 'hard',
        }),
        slots: makeGauntletSlots(2),
      });
      simRestored.restoreState(savedSim);
      assert.equal(
        computeSimCheckpointHash(simRestored),
        hashBeforeSave,
        'Save/Load produces identical checkpoint hash'
      );
      assert.equal(
        getGauntletHudViewState(simRestored, 0).checkpoints[0]?.reached,
        getGauntletHudViewState(simA, 0).checkpoints[0]?.reached
      );

      // 2. Replay v2 recording, objective_complete/checkpoint_claimed events, ObserverHud & seek determinism
      const replayMgr = new ReplayManager();
      const tracker = new ReplayEventTracker();
      const rSim = makeGauntletSim({ operationId: 'gauntlet_blackout', players: 1, seed: 21388 });
      replayMgr.startRecording({
        simVersion: REPLAY_SIM_VERSION,
        mapId: 'gauntlet_blackout',
        seed: 21388,
        mapgenVersion: rSim.map.mapgenVersion,
        gameMode: 'tactical_gauntlet',
        gauntletConfig: rSim.gauntletConfig,
        matchConfig: {
          gameMode: 'tactical_gauntlet',
          mapId: 'gauntlet_blackout',
          gauntletConfig: rSim.gauntletConfig,
        },
        teams: rSim.teams.map((t) => ({
          id: t.id,
          name: t.name,
          faction: t.faction,
          allianceTeam: t.allianceTeam,
          isHuman: Boolean(t.isHuman),
        })),
        localTeam: 0,
      });
      tracker.reset();
      replayMgr.recordCheckpoint(0, computeSimCheckpointHash(rSim));
      stepTicks(rSim, 20);
      replayMgr.recordCheckpoint(rSim.tick, computeSimCheckpointHash(rSim));

      // Verify ReplayEventTracker emits checkpoint_claimed & objective_complete markers
      const evtSim = makeGauntletSim({ operationId: 'gauntlet_blackout', players: 1, seed: 21388 });
      if (evtSim.tacticalGauntlet.checkpoints[0]) {
        evtSim.tacticalGauntlet.checkpoints[0].reached = true;
        evtSim.tacticalGauntlet.checkpoints[0].reachedAtSec = 1.0;
      }
      if (evtSim.tacticalGauntlet.objectives[0]) {
        evtSim.tacticalGauntlet.objectives[0].completed = true;
        evtSim.tacticalGauntlet.objectives[0].completedAtSec = 1.5;
      }
      for (const ev of tracker.collect(evtSim)) {
        replayMgr.recordEvent(ev);
      }

      const replayData = replayMgr.stopRecording(rSim.tick, buildReplaySummary(rSim));
      assert.equal(replayData.header.matchConfig.gauntletConfig.operationId, 'gauntlet_blackout');
      const eventTypes = replayData.summary.events.map((e) => e.type);
      assert.ok(eventTypes.includes('checkpoint_claimed'), 'Replay summary captures checkpoint_claimed');
      assert.ok(eventTypes.includes('objective_complete'), 'Replay summary captures objective_complete');

      // ObserverHud displays TACTICAL GAUNTLET · banner prefix directly from recorded replayData
      const observerHud = new ObserverHud();
      observerHud.showBriefingCard(replayData, { onWatch: () => {}, onLobby: () => {} });
      const modeLine = dom.byId.get('replay-briefing-overlay')?.querySelector('.replay-briefing-meta');
      assert.ok(modeLine && modeLine.textContent.startsWith('TACTICAL GAUNTLET · '));

      // PlaybackController seeks to tick 0 cleanly and replays without divergence
      const pbSim = makeGauntletSim({ operationId: 'gauntlet_blackout', players: 1, seed: 21388 });
      let mismatchCount = 0;
      const pb = new PlaybackController(replayData, {
        sim: pbSim,
        autoPlay: false,
        onCheckpointMismatch: () => {
          mismatchCount++;
        },
      });
      pb.seekToTick(20);
      assert.equal(mismatchCount, 0);
      assert.equal(pbSim.tick, 20);
      pb.seekToTick(0);
      assert.equal(mismatchCount, 0);
      assert.equal(pbSim.tick, 0);

      // 3. 2P Co-op P2P NetSession lobby -> launchMatch -> SNAP full snapshot parity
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

      await hostNet.host('Lead', {
        gameMode: 'tactical_gauntlet',
        mapId: 'gauntlet_cryo_pass',
        gauntletConfig: {
          operationId: 'gauntlet_cryo_pass',
          loadout: 'heavy_breacher',
          difficulty: 'brutal',
        },
        playerCount: 2,
        slots: [
          { slotIndex: 0, type: 'human', faction: 'aurelia', allianceTeam: 1 },
          { slotIndex: 1, type: 'open', faction: 'ironbloom', allianceTeam: 1 },
        ],
      });
      await guestNet.join('MALF-G213', 'Partner');

      assert.equal(guestLobbyState.gameMode, 'tactical_gauntlet');
      assert.equal(guestLobbyState.gauntletConfig.operationId, 'gauntlet_cryo_pass');
      assert.equal(guestLobbyState.gauntletConfig.loadout, 'heavy_breacher');
      assert.equal(guestLobbyState.gauntletConfig.difficulty, 'brutal');

      hostNet.launchMatch();
      assert.ok(hostMatchStart && guestMatchStart);
      const launchCfg = hostMatchStart.matchConfig;
      assert.equal(launchCfg.gameMode, 'tactical_gauntlet');
      assert.equal(launchCfg.mapId, 'gauntlet_cryo_pass');
      assert.equal(launchCfg.slots.length, 3);
      assert.equal(launchCfg.slots[0].isHuman, true);
      assert.equal(launchCfg.slots[0].allianceTeam, 1);
      assert.equal(launchCfg.slots[1].isHuman, true);
      assert.equal(launchCfg.slots[1].allianceTeam, 1);
      assert.equal(launchCfg.slots[2].isHuman, false);
      assert.equal(launchCfg.slots[2].allianceTeam, 2);

      // Full snapshot sync between P0 host sim and P1 co-op guest sim using launched matchConfig
      const mpMap = generateMap('gauntlet_cryo_pass', hostMatchStart.mapSeed, { players: 2 });
      const p0Sim = new Simulation(mpMap, {
        ...hostMatchStart.matchConfig,
        enableAI: false,
        localTeam: 0,
      });
      stepTicks(p0Sim, 25);
      const fullSnap = reconstructFullNetSnapshot(p0Sim.packNetSnapshot({ full: true }));
      const p1Sim = new Simulation(mpMap, {
        ...guestMatchStart.matchConfig,
        enableAI: false,
        localTeam: 1,
        isNetClient: true,
      });
      p1Sim.applyNetSnapshot(fullSnap);
      assert.equal(p1Sim.tacticalGauntlet.config.loadout, 'heavy_breacher');
      assert.equal(p1Sim.tacticalGauntlet.config.difficulty, 'brutal');
      assert.equal(p1Sim.tacticalGauntlet.objectives.length, p0Sim.tacticalGauntlet.objectives.length);
      assert.equal(p1Sim.tacticalGauntlet.checkpoints.length, p0Sim.tacticalGauntlet.checkpoints.length);
      assert.ok(getGauntletHudViewState(p1Sim, 1).squad.length > 0, 'Co-op Partner receives split squad slice');
    } finally {
      dom.restore();
    }
  });
});
