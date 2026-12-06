import { test } from 'vitest';
import assert from 'node:assert/strict';
import { SIM_DT } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import {
  PlaybackController,
  ReplayManager,
  REPLAY_SIM_VERSION,
  computeSimCheckpointHash,
  resolveMatchWinner,
} from '../src/game/replayManager.js';
import { ReplayEventTracker, buildReplaySummary, handOffSlotToAi } from '../src/game/replaySession.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { Simulation } from '../src/game/simulation.js';
import { NetSession } from '../src/net/netSync.js';
import { ObserverHud } from '../src/ui/observerHud.js';

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function stepTicks(sim, ticks) {
  for (let i = 0; i < ticks; i++) {
    sim.step(SIM_DT);
  }
}

function placeNearYard(sim, team, type, yard) {
  for (let r = 4; r <= 24; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const b = sim.placeBuilding(team, type, yard.tx + dx, yard.tz + dz, { free: true, instant: true });
        if (b) return b;
      }
    }
  }
  return null;
}

function makeSiegeSim(opts = {}) {
  const seed = opts.seed ?? 4187;
  const mapId = opts.mapId || 'quadrant_megaplex';
  const map = opts.map || generateMap(mapId, seed);
  return new Simulation(map, {
    enableAI: opts.enableAI ?? false,
    seed,
    dayNightEnabled: false,
    weatherEnabled: false,
    gameMode: 'siege_protocol',
    siegeConfig: {
      variant: 'endless',
      difficulty: 'standard',
      defeatRule: 'essential',
      graceSec: 4,
      ...(opts.siegeConfig || {}),
    },
    ...(opts.slots ? { slots: opts.slots } : {}),
    ...(opts.localTeam !== undefined ? { localTeam: opts.localTeam } : {}),
    ...(opts.isNetClient !== undefined ? { isNetClient: opts.isNetClient } : {}),
    ...(opts.mutators ? { mutators: opts.mutators } : {}),
  });
}

function assertFullSimBitParity(simA, simB, label) {
  assert.equal(simA.tick, simB.tick, `${label}: tick`);
  assert.equal(simA.time, simB.time, `${label}: time`);
  assert.equal(simA.rng.state, simB.rng.state, `${label}: main RNG`);
  assert.equal(simA.nextEntityId, simB.nextEntityId, `${label}: nextEntityId`);
  assert.equal(simA.gameOver, simB.gameOver, `${label}: gameOver`);
  assert.equal(simA.winner, simB.winner, `${label}: winner`);
  assert.equal(simA.victoryReason, simB.victoryReason, `${label}: victoryReason`);
  assert.equal(computeSimCheckpointHash(simA), computeSimCheckpointHash(simB), `${label}: checkpoint hash`);

  assert.ok(simA.waveSurvival && simB.waveSurvival, `${label}: waveSurvival present`);
  assert.equal(simA.waveSurvival.rng.state >>> 0, simB.waveSurvival.rng.state >>> 0, `${label}: wave RNG`);
  assert.deepEqual(simA.waveSurvival.serialize(), simB.waveSurvival.serialize(), `${label}: serialized wave state`);
  assert.deepEqual(simA.waveSurvival.getSnapshot(), simB.waveSurvival.getSnapshot(), `${label}: wave snapshot`);

  assert.equal(simA.units.length, simB.units.length, `${label}: unit count`);
  for (let i = 0; i < simA.units.length; i++) {
    const ua = simA.units[i];
    const ub = simB.units[i];
    assert.equal(ua.id, ub.id, `${label}: unit[${i}].id`);
    assert.equal(ua.hp, ub.hp, `${label}: unit[${i}].hp`);
    assert.equal(ua.x, ub.x, `${label}: unit[${i}].x`);
    assert.equal(ua.z, ub.z, `${label}: unit[${i}].z`);
    assert.equal(ua.cooldown, ub.cooldown, `${label}: unit[${i}].cooldown`);
  }

  assert.equal(simA.buildings.length, simB.buildings.length, `${label}: building count`);
  for (let i = 0; i < simA.buildings.length; i++) {
    const ba = simA.buildings[i];
    const bb = simB.buildings[i];
    assert.equal(ba.id, bb.id, `${label}: building[${i}].id`);
    assert.equal(ba.hp, bb.hp, `${label}: building[${i}].hp`);
    assert.equal(ba.cooldown, bb.cooldown, `${label}: building[${i}].cooldown`);
  }
}

function makeMockDom() {
  const domRoots = { root: null, doc: null };
  const makeEl = (tag) => {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      parentNode: null,
      children: [],
      hidden: false,
      title: '',
      type: '',
      value: '',
      min: '',
      max: '',
      textContent: '',
      dataset: {},
      style: { setProperty() {} },
      get className() {
        return [...classes].join(' ');
      },
      set className(v) {
        classes.clear();
        for (const c of String(v).split(/\s+/)) if (c) classes.add(c);
      },
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        toggle: (c, force) => {
          const on = force === undefined ? !classes.has(c) : Boolean(force);
          if (on) classes.add(c);
          else classes.delete(c);
          return on;
        },
        contains: (c) => classes.has(c),
      },
      get isConnected() {
        let cur = this;
        while (cur.parentNode) cur = cur.parentNode;
        return cur === domRoots.root;
      },
      append(...nodes) {
        for (const n of nodes) this.appendChild(n);
      },
      appendChild(n) {
        if (n.parentNode) n.parentNode.children.splice(n.parentNode.children.indexOf(n), 1);
        n.parentNode = this;
        this.children.push(n);
        return n;
      },
      replaceChildren(...nodes) {
        for (const c of this.children) c.parentNode = null;
        this.children.length = 0;
        this.append(...nodes);
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
      },
      getAttribute(k) {
        return attrs.get(k) ?? null;
      },
      hasAttribute(k) {
        return attrs.has(k);
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      focus() {
        domRoots.doc.activeElement = el;
      },
      blur() {
        if (domRoots.doc.activeElement === el) domRoots.doc.activeElement = null;
      },
      dispatch(type, init = {}) {
        let stopped = false;
        const ev = {
          type,
          target: el,
          ...init,
          preventDefault() {
            ev.defaultPrevented = true;
          },
          stopPropagation() {
            stopped = true;
          },
        };
        for (let cur = el; cur && !stopped; cur = cur.parentNode) {
          for (const fn of cur._listeners.get(type) || []) fn(ev);
        }
        return ev;
      },
      _listeners: listeners,
      getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }),
      width: 0,
      height: 0,
    };
    return el;
  };
  const root = makeEl('div');
  domRoots.root = root;
  const briefing = makeEl('div');
  const doc = {
    activeElement: null,
    body: { classList: makeEl('body').classList },
    createElement: makeEl,
    getElementById: () => null,
  };
  domRoots.doc = doc;
  return { root, briefing, doc };
}

function makeConnectedMesh(hostCallsign = 'HostCmdr', guestCallsigns = ['Ally1', 'Ally2']) {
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
  hostNet.roomCode = 'MALF-COOP';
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
      send() {
        return false;
      },
      broadcast() {
        return 0;
      },
      sendToHost(msg) {
        hostNet.room.onMessage(pid, clone(msg));
        return true;
      },
    };
    const g = new NetSession({ room: guestRoom, callsign });
    g.role = 'guest';
    g.roomCode = 'MALF-COOP';
    peerSessions.set(pid, g);
    hostPeers.set(pid, { peerId: pid, callsign });
    return { peerId: pid, net: g, room: guestRoom };
  });

  return {
    hostNet,
    guests,
    connectGuests() {
      for (const g of guests) {
        g.room.onPeerJoined({ peerId: 'peer-host' });
      }
    },
    disconnectGuest(index) {
      const g = guests[index];
      hostPeers.delete(g.peerId);
      peerSessions.delete(g.peerId);
      hostRoom.onPeerLeft(g.peerId, 'closed');
    },
  };
}

// =========================================================================
// 1. Mid-Wave Save/Load Serialization & 600-Tick Bit-for-Bit Parity
// =========================================================================

test('Issue #187: saving mid-wave during telegraph, spawning, and active steps 600 ticks bit-for-bit identical to uninterrupted run', () => {
  const setupDefenders = (sim) => {
    const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
    assert.ok(yard, 'defender yard exists');
    placeNearYard(sim, 0, 'power', yard);
    placeNearYard(sim, 0, 'power', yard);
    placeNearYard(sim, 0, 'radar', yard);
    placeNearYard(sim, 0, 'turret', yard);
    placeNearYard(sim, 0, 'obelisk', yard);
    sim.spawnUnit(0, 'tank', yard.x + 8, yard.z, 0);
    sim.spawnUnit(0, 'rocket', yard.x + 10, yard.z + 4, 0);
  };

  const simUninterrupted = makeSiegeSim({
    mapId: 'rustbasin',
    seed: 7187,
    siegeConfig: { variant: 'holdout_15', difficulty: 'hard', defeatRule: 'essential', graceSec: 2 },
  });
  setupDefenders(simUninterrupted);

  // Advance until telegraph phase (grace=2s = 40 ticks -> tick 40 enters telegraph)
  stepTicks(simUninterrupted, 45);
  assert.equal(simUninterrupted.waveSurvival.phase, 'telegraph');
  assert.equal(simUninterrupted.waveSurvival.wave, 1);
  const saveTelegraph = clone(simUninterrupted.serializeState());

  // Advance into spawning phase (telegraph=30s -> tick 640 enters spawning)
  while (simUninterrupted.waveSurvival.phase === 'telegraph') {
    stepTicks(simUninterrupted, 1);
  }
  stepTicks(simUninterrupted, 40);
  assert.equal(simUninterrupted.waveSurvival.phase, 'spawning');
  assert.ok(simUninterrupted.waveSurvival.subWaves.some((sw) => sw.dispatched));
  assert.ok(simUninterrupted.waveSurvival.subWaves.some((sw) => !sw.dispatched));
  const saveSpawning = clone(simUninterrupted.serializeState());

  // Advance into active combat phase (with projectiles/cooldowns/damage)
  while (simUninterrupted.waveSurvival.phase === 'spawning') {
    stepTicks(simUninterrupted, 1);
  }
  stepTicks(simUninterrupted, 80);
  assert.equal(simUninterrupted.waveSurvival.phase, 'active');
  const saveActive = clone(simUninterrupted.serializeState());

  const runFromSaveAndVerify = (savedSnap, phaseName) => {
    const restored = new Simulation(generateMap('rustbasin', 7187), {
      enableAI: false,
      seed: 7187,
      dayNightEnabled: false,
      weatherEnabled: false,
    });
    assert.equal(restored.restoreState(clone(savedSnap)), true, `${phaseName}: restoreState succeeds`);
    assert.deepEqual(
      restored.waveSurvival.getPortals(),
      makeSiegeSim({ mapId: 'rustbasin', seed: 7187 }).waveSurvival.getPortals(),
      `${phaseName}: all Breach Portals restored`
    );

    const ref = makeSiegeSim({
      mapId: 'rustbasin',
      seed: 7187,
      siegeConfig: { variant: 'holdout_15', difficulty: 'hard', defeatRule: 'essential', graceSec: 2 },
    });
    setupDefenders(ref);
    stepTicks(ref, savedSnap.tick);
    assertFullSimBitParity(restored, ref, `${phaseName} at save tick`);

    stepTicks(restored, 600);
    stepTicks(ref, 600);
    assertFullSimBitParity(restored, ref, `${phaseName} + 600 ticks`);
  };

  runFromSaveAndVerify(saveTelegraph, 'telegraph');
  runFromSaveAndVerify(saveSpawning, 'spawning');
  runFromSaveAndVerify(saveActive, 'active');

  // Backward compatibility: pre-existing Skirmish save without gameMode/siegeConfig loads as skirmish
  const legacy = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 88 });
  stepTicks(legacy, 20);
  const legacySaved = clone(legacy.serializeState());
  delete legacySaved.gameMode;
  delete legacySaved.siegeConfig;
  delete legacySaved.waveSurvival;

  // Restore legacy skirmish save ON TOP of an active Siege Protocol simulation
  assert.equal(simUninterrupted.restoreState(legacySaved), true);
  assert.equal(simUninterrupted.gameMode, 'skirmish');
  assert.equal(simUninterrupted.siegeConfig, null);
  assert.equal(simUninterrupted.waveSurvival, null);
});

// =========================================================================
// 2. P2P Co-op Lobby, match_start, Full + Delta Snapshots & AI Takeover
// =========================================================================

test('Issue #187: P2P co-op lobby syncs gameMode & siegeConfig, delta snapshots sync wave state, and mid-match disconnect hands over to allied AI', () => {
  const { hostNet, guests, connectGuests, disconnectGuest } = makeConnectedMesh('HostLead', ['CoopTwo', 'CoopThree']);

  hostNet.lobbyState = hostNet._buildInitialLobbyState({
    mapId: 'quadrant_megaplex',
    playerCount: 3,
    gameMode: 'siege_protocol',
    siegeConfig: { variant: 'holdout_15', difficulty: 'hard', defeatRule: 'essential', graceSec: 2 },
  });
  connectGuests();

  // Lobby state synced to all guests
  for (const g of guests) {
    assert.equal(g.net.lobbyState.gameMode, 'siege_protocol');
    assert.deepEqual(g.net.lobbyState.siegeConfig, {
      variant: 'holdout_15',
      difficulty: 'hard',
      defeatRule: 'essential',
      graceSec: 2,
    });
    assert.ok(g.net.lobbyState.slots.every((s) => s.allianceTeam === 1));
  }

  // Host updates siegeConfig in lobby before launch
  assert.equal(
    hostNet.updateLobbyConfig({
      siegeConfig: { variant: 'holdout_20', difficulty: 'brutal', defeatRule: 'all_buildings', graceSec: 2 },
    }),
    true
  );
  for (const g of guests) {
    assert.equal(g.net.lobbyState.siegeConfig.variant, 'holdout_20');
    assert.equal(g.net.lobbyState.siegeConfig.difficulty, 'brutal');
    assert.equal(g.net.lobbyState.siegeConfig.defeatRule, 'all_buildings');
  }

  // Launch match -> wire match_start carries gameMode, siegeConfig & allied slots
  const startPayloads = new Map();
  let hostSim = null;
  const guestSims = new Map();

  const instantiateFromMatchStart = (p, isGuest) => {
    const cfg = p.matchConfig;
    const map = generateMap(cfg.mapId, p.mapSeed);
    return new Simulation(map, {
      ...cfg,
      seed: p.mapSeed,
      localTeam: p.localTeam,
      isNetClient: isGuest,
      enableAI: !isGuest,
      dayNightEnabled: false,
      weatherEnabled: false,
    });
  };

  hostNet.onMatchStart = (p) => {
    startPayloads.set('host', p);
    hostSim = instantiateFromMatchStart(p, false);
  };
  for (const g of guests) {
    g.net.onMatchStart = (p) => {
      startPayloads.set(g.peerId, p);
      guestSims.set(g.peerId, instantiateFromMatchStart(p, true));
    };
    g.net.onSnapshot = (snap) => {
      guestSims.get(g.peerId)?.applyNetSnapshot(snap, 0);
    };
  }

  hostNet.launchMatch();
  assert.ok(hostSim && guestSims.size === 2);
  assert.equal(hostSim.gameMode, 'siege_protocol');
  assert.equal(hostSim.teams.length, 4, '3 co-op defenders + 1 Wave Director');
  assert.equal(hostSim.teams[3].isWaveDirector, true);
  for (const [pid, gSim] of guestSims.entries()) {
    assert.equal(gSim.gameMode, 'siege_protocol', `${pid} gameMode`);
    assert.deepEqual(gSim.siegeConfig, hostSim.siegeConfig, `${pid} siegeConfig`);
    assert.equal(gSim.teams.length, 4, `${pid} teams count`);
    assert.equal(gSim.teams[3].isWaveDirector, true, `${pid} Wave Director`);
    assert.equal(gSim.isAllyTeam(0, 1), true, `${pid} defenders 0 and 1 allied`);
    assert.equal(gSim.isAllyTeam(0, 2), true, `${pid} defenders 0 and 2 allied`);
    assert.equal(gSim.isAllyTeam(0, 3), false, `${pid} defenders hostile to Wave Director`);
  }

  // Host places a radar so composition preview is unlocked for co-op guests
  const yard0 = hostSim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  placeNearYard(hostSim, 0, 'power', yard0);
  placeNearYard(hostSim, 0, 'radar', yard0);

  // Advance host into wave 1 spawning & trigger an event, broadcasting full + delta snapshots
  stepTicks(hostSim, 45); // telegraph
  hostNet.broadcastSnapshot(hostSim, { force: true, now: 1000 });
  for (const [, gSim] of guestSims.entries()) {
    assert.deepEqual(gSim.waveSurvival.getSnapshot(), hostSim.waveSurvival.getSnapshot());
  }

  stepTicks(hostSim, 610); // into spawning / active
  hostSim.waveSurvival.triggerWaveEvent('ion_storm');
  const baseFullSnap = clone(hostSim.packNetSnapshot(0));
  baseFullSnap.netSeq = 999;
  hostSim.step(SIM_DT);
  const explicitDelta = clone(hostSim.packNetSnapshot(0, baseFullSnap));
  explicitDelta.netSeq = 1000;
  const reconstructedExplicit = reconstructFullNetSnapshot(baseFullSnap, explicitDelta);
  assert.equal(reconstructedExplicit.gameMode, 'siege_protocol');
  assert.deepEqual(reconstructedExplicit.siegeConfig, hostSim.siegeConfig);
  assert.ok(reconstructedExplicit.waveSurvival, 'reconstructFullNetSnapshot preserves waveSurvival');

  const prevDeltaCount = hostNet.stats.deltasSent;
  hostNet.broadcastSnapshot(hostSim, { force: true, now: 2000 });
  assert.ok(hostNet.stats.deltasSent > prevDeltaCount, 'delta snapshots sent to acked guests');

  for (const [pid, gSim] of guestSims.entries()) {
    const hSnap = hostSim.waveSurvival.getSnapshot();
    const gSnap = gSim.waveSurvival.getSnapshot();
    assert.equal(gSnap.wave, hSnap.wave, `${pid} wave`);
    assert.equal(gSnap.phase, hSnap.phase, `${pid} phase`);
    assert.equal(gSnap.phaseTimeLeft, hSnap.phaseTimeLeft, `${pid} countdown`);
    assert.deepEqual(gSnap.activePortals, hSnap.activePortals, `${pid} incoming vectors`);
    assert.equal(gSnap.activeEvent, 'ion_storm', `${pid} active event`);
    assert.equal(gSnap.score, hSnap.score, `${pid} live score`);
    assert.deepEqual(gSnap.compositionPreview, hSnap.compositionPreview, `${pid} composition preview`);
  }

  // Verify mid-match Guest 2 disconnect -> AI takeover as allied defender
  const recorder = new ReplayManager();
  recorder.startRecording({
    mapId: 'quadrant_megaplex',
    seed: hostSim.seed,
    gameMode: 'siege_protocol',
    siegeConfig: hostSim.siegeConfig,
    teams: hostSim.teams,
  });
  hostNet.onPeerDisconnectedInGame = (slotIdx) => {
    handOffSlotToAi(hostSim, recorder, slotIdx);
  };
  disconnectGuest(1); // CoopThree (slot 2) disconnects
  assert.equal(hostSim.teams[2].isHuman, false);
  assert.equal(hostSim.teams[2].isAI, true);
  assert.equal(Boolean(hostSim.teams[2].isWaveDirector), false);
  assert.equal(hostSim.isAllyTeam(0, 2), true, 'AI takeover defender stays allied with team 0');
  assert.equal(hostSim.isAllyTeam(1, 2), true, 'AI takeover defender stays allied with remaining guest');
  assert.ok(
    hostSim.aiControllers.some((c) => c.team === 2),
    'AIController attached to disconnected co-op defender'
  );

  // Step 40 ticks -> game remains active (not ended by disconnect), remaining guest receives delta with AI takeover
  stepTicks(hostSim, 40);
  assert.equal(hostSim.gameOver, false);
  hostNet.broadcastSnapshot(hostSim, { force: true, now: 3000 });
  const remainingGuestSim = guestSims.get(guests[0].peerId);
  assert.equal(remainingGuestSim.teams[2].isHuman, false);
  assert.equal(remainingGuestSim.teams[2].isAI, true);
  assert.equal(remainingGuestSim.isAllyTeam(0, 2), true);

  // Holdout win -> continueSiegeEndless resets host/guest endgame sync cleanly
  hostSim.waveSurvival.wavesCleared = 20;
  hostSim.waveSurvival.finalWaveCleared = true;
  hostSim._checkVictory();
  assert.equal(hostSim.gameOver, true);
  assert.equal(hostSim.victoryReason, 'siege_holdout');
  hostNet.broadcastSnapshot(hostSim, { force: false, now: 4000 });
  assert.equal(remainingGuestSim.gameOver, true);
  assert.ok(guests[0].net.getMatchEndInfo(), 'guest received match_end');

  assert.equal(hostSim.continueSiegeEndless(), true);
  assert.equal(hostSim.gameOver, false);
  assert.equal(hostSim.siegeConfig.variant, 'endless');
  hostNet.broadcastSnapshot(hostSim, { force: true, now: 5000 });
  assert.equal(remainingGuestSim.gameOver, false);
  assert.equal(remainingGuestSim.siegeConfig.variant, 'endless');
  assert.equal(guests[0].net.getMatchEndInfo(), null, 'match_end cleared on endless continuation');
});

// =========================================================================
// 3. Replay v2 Recording, Export/Import, Seek Checkpoints & Observer HUD
// =========================================================================

test('Issue #187: Replay v2 records Siege header, wave_start/boss_spawn/wave_cleared markers, seeks deterministically, and renders Observer scrubber markers', async () => {
  const seed = 5187;
  const siegeConfig = { variant: 'endless', difficulty: 'standard', defeatRule: 'essential', graceSec: 1 };
  const slots = [
    { isHuman: true, name: 'DefAlpha', faction: 'ironbloom', allianceTeam: 1 },
    { isHuman: true, name: 'DefBravo', faction: 'glassbone', allianceTeam: 1 },
  ];
  const makeMatchSim = () =>
    makeSiegeSim({
      mapId: 'rustbasin',
      seed,
      siegeConfig,
      slots,
      localTeam: 0,
    });

  const liveSim = makeMatchSim();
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
      gameMode: 'siege_protocol',
      siegeConfig,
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

  const yard = liveSim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);

  // Issue a deterministic build command at tick 5
  const recordTick = (tick) => {
    for (const ev of tracker.collect(liveSim)) {
      recorder.recordEvent(ev);
    }
    recorder.advanceTick(tick);
    if (tick > 0 && tick % 600 === 0) {
      recorder.recordCheckpoint(tick, computeSimCheckpointHash(liveSim));
    }
  };

  for (let tick = 0; tick < 700; tick++) {
    if (tick === 5) {
      const payload = { type: 'power', tx: yard.tx - 4, tz: yard.tz - 1 };
      assert.equal(liveSim.executeNetCommand(0, 'placeBuilding', payload), true);
      recorder.recordCommand(tick, 0, 'placeBuilding', payload);
    }
    if (tick === 650) {
      // Guest disconnects mid-wave -> AI takeover recorded on exact tick
      assert.equal(handOffSlotToAi(liveSim, recorder, 1), true);
    }
    liveSim.step(SIM_DT);
    recordTick(tick + 1);
  }

  // Advance until Wave 1 finishes spawning (enters active) so killing all hostiles clears Wave 1
  while (liveSim.waveSurvival.phase !== 'active' && liveSim.tick < 1200) {
    liveSim.step(SIM_DT);
    recordTick(liveSim.tick);
  }
  assert.equal(liveSim.waveSurvival.wave, 1);
  assert.equal(liveSim.waveSurvival.phase, 'active');
  for (const u of liveSim.units) {
    if (u && liveSim.teams[u.team]?.isWaveDirector && u.hp > 0) {
      liveSim.damageUnit(u, u.hp + 9999, { team: 0, kind: 'unit' });
    }
  }
  liveSim.step(SIM_DT);
  recordTick(liveSim.tick);
  assert.equal(liveSim.waveSurvival.wavesCleared, 1, 'wave 1 cleared after all hostiles eliminated');

  // Also test boss_spawn detection via ReplayEventTracker on a Boss Wave (Wave 10)
  const bossTracker = new ReplayEventTracker();
  const bossSim = makeSiegeSim({
    mapId: 'rustbasin',
    seed: 9187,
    siegeConfig: { variant: 'endless', difficulty: 'standard', graceSec: 1 },
  });
  bossSim.waveSurvival.wave = 9;
  bossSim.waveSurvival._enterLull(0.05);
  const collectedBossEvents = [];
  for (let t = 0; t < 55 * 20; t++) {
    bossSim.step(SIM_DT);
    for (const ev of bossTracker.collect(bossSim)) {
      collectedBossEvents.push(ev);
    }
  }
  assert.ok(
    collectedBossEvents.some((e) => e.type === 'wave_start' && e.label.includes('WAVE 10')),
    'ReplayEventTracker emits wave_start for wave 10'
  );
  assert.ok(
    collectedBossEvents.some((e) => e.type === 'boss_spawn' && e.label.includes('LEVIATHAN')),
    'ReplayEventTracker emits boss_spawn when Leviathan spawns'
  );
  // Inject the verified boss_spawn event into recorder summary check or verify wave_start & wave_cleared from live run
  const summary = buildReplaySummary(liveSim);
  const rawReplay = recorder.stopRecording(liveSim.tick, summary);

  assert.equal(rawReplay.header.matchConfig.gameMode, 'siege_protocol');
  assert.deepEqual(rawReplay.header.matchConfig.siegeConfig, {
    variant: 'endless',
    difficulty: 'standard',
    defeatRule: 'essential',
    graceSec: 1,
  });
  assert.ok(
    rawReplay.summary.events.some((e) => e.type === 'wave_start'),
    'recorded summary contains wave_start marker'
  );
  assert.ok(
    rawReplay.summary.events.some((e) => e.type === 'wave_cleared'),
    'recorded summary contains wave_cleared marker'
  );

  // Export -> gzip -> import round-trip
  const bytes = await recorder.exportReplayBytes(rawReplay);
  const imported = await recorder.importReplayData(bytes);
  assert.equal(imported.header.matchConfig.gameMode, 'siege_protocol');
  assert.deepEqual(imported.header.matchConfig.siegeConfig, rawReplay.header.matchConfig.siegeConfig);

  // PlaybackController parity + keyframe seek backward & forward
  const mismatches = [];
  const pbSim = makeMatchSim();
  const pb = new PlaybackController(imported, {
    sim: pbSim,
    speed: 4,
    onCheckpointMismatch: (info) => mismatches.push(info),
  });

  // Seek to 700 (note: commands/checkpoints match up to tick 700 before the synthetic test damageUnit)
  pb.seekToTick(700);
  assert.deepEqual(mismatches, [], 'zero checkpoint mismatches on forward seek');
  const hashAt700 = computeSimCheckpointHash(pb.sim);
  const waveAt700 = clone(pb.sim.waveSurvival.getSnapshot());
  assert.equal(pb.sim.teams[1].isHuman, false, 'recorded aiTakeover replayed at tick 650');

  // Rewind to tick 120, then seek forward to 700 again
  pb.seekToTick(120);
  assert.equal(pb.currentTick, 120);
  assert.equal(pb.sim.teams[1].isHuman, true, 'team 1 is still human before tick 650 takeover');
  pb.seekToTick(700);
  assert.equal(computeSimCheckpointHash(pb.sim), hashAt700, 'rewind + re-seek produces identical checkpoint hash');
  assert.deepEqual(pb.sim.waveSurvival.getSnapshot(), waveAt700, 'rewind + re-seek produces identical wave state');
  assert.deepEqual(mismatches, []);

  // ObserverHud briefing card & scrubber markers
  const prevDoc = globalThis.document;
  const { root, briefing, doc } = makeMockDom();
  globalThis.document = doc;
  try {
    const seeks = [];
    const hud = new ObserverHud(root, briefing, {
      onSeekTick: (t) => seeks.push(t),
    });

    // Include wave_start, boss_spawn, and wave_cleared in the scrubber event list
    const scrubberEvents = [...imported.summary.events, ...collectedBossEvents.filter((e) => e.type === 'boss_spawn')];
    hud.showBriefingCard(imported, { onWatch() {}, onLobby() {} });
    assert.match(briefing.children[0].children[2].textContent, /SIEGE PROTOCOL/);

    hud.enter('replay', 'observer');
    hud.update(pb.sim, pb.getState(), scrubberEvents);

    const bottomBar = root.children[2];
    const timelineRow = bottomBar.children[1];
    const trackWrap = timelineRow.children[0];
    const markersEl = trackWrap.children[0];
    const markerClasses = markersEl.children.map((m) => m.className);
    assert.ok(
      markerClasses.some((c) => c.includes('is-wave_start')),
      'Observer scrubber renders wave_start marker'
    );
    assert.ok(
      markerClasses.some((c) => c.includes('is-boss_spawn')),
      'Observer scrubber renders boss_spawn marker'
    );
    assert.ok(
      markerClasses.some((c) => c.includes('is-wave_cleared')),
      'Observer scrubber renders wave_cleared marker'
    );

    const bossMarker = markersEl.children.find((m) => m.className.includes('is-boss_spawn'));
    bossMarker.dispatch('click');
    assert.equal(seeks.length, 1);
    assert.equal(seeks[0], scrubberEvents.find((e) => e.type === 'boss_spawn').tick);

    // Check resolveMatchWinner on Siege victory
    const winSim = {
      gameOver: true,
      winner: 0,
      winningTeam: 0,
      winningAlliance: 1,
      victoryReason: 'siege_holdout',
      teams: [
        { id: 0, allianceTeam: 1, defeated: false },
        { id: 1, allianceTeam: 1, defeated: false },
        { id: 2, allianceTeam: 99, defeated: false },
      ],
    };
    assert.deepEqual(resolveMatchWinner(winSim), { winner: 1, winningTeams: [0, 1] });
  } finally {
    globalThis.document = prevDoc;
  }
});
