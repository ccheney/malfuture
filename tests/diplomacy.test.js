import { test } from 'vitest';
import assert from 'node:assert/strict';
import { SIM_DT } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { MUTATOR_DEFAULTS, MUTATOR_OPTIONS } from '../src/game/expansionConfig.js';
import { canUseDiplomacy, isDiplomacyAvailable } from '../src/game/strategySystem.js';
import { Simulation } from '../src/game/simulation.js';
import { NetSession } from '../src/net/netSync.js';
import { HudV2 } from '../src/ui/hudV2.js';
import { EXPANSION_MUTATOR_DEFAULTS, ExpansionHud } from '../src/ui/expansionHud.js';
import { REPLAY_SIM_VERSION, replaySimVersionDiffers } from '../src/game/replayManager.js';

// Diplomacy is between human players only. AI teams never propose, accept, change or break a
// stance, never post a bounty, and every relationship that involves an AI team stays as the lobby
// set it for the whole match. The host can turn diplomacy off for a match with the `diplomacy` rule.

const slot = (slotIndex, isHuman, allianceTeam, faction, difficulty = 'hard') => ({
  slotIndex,
  isHuman,
  faction,
  difficulty,
  allianceTeam,
  colorIndex: slotIndex,
});

/** Every pair's stance, ally and enemy flags, plus each team's alliance id. */
function relationMatrix(sim) {
  const out = { alliances: sim.teams.map((t) => t.allianceTeam), pairs: {} };
  for (let a = 0; a < sim.teams.length; a++) {
    for (let b = a + 1; b < sim.teams.length; b++) {
      out.pairs[`${a}:${b}`] = {
        stance: sim.strategy.getDiplomacy(a, b),
        ally: sim.isAllyTeam(a, b),
        enemy: sim.isEnemyTeam(a, b),
      };
    }
  }
  return out;
}

function lobbyStance(slots, a, b) {
  return slots[a].allianceTeam === slots[b].allianceTeam ? 'ally' : 'war';
}

// The owner's report: a 6-player match, the local human plus two AI teammates against three AI
// enemies on their own teams. About five minutes in, hard and brutal AI commanders started calling
// truces with every team at war with them (the human included), and the Diplomacy panel showed those
// truces as ALLY. On master the first stance changed at tick 6,790 (5:39 of game time).
test('a 6-player match keeps the lobby stance between every pair of teams for 10 minutes of AI play', () => {
  const slots = [
    slot(0, true, 1, 'chitin'),
    slot(1, false, 1, 'ironbloom', 'brutal'),
    slot(2, false, 1, 'glassbone'),
    slot(3, false, 2, 'aurelia', 'brutal'),
    slot(4, false, 3, 'rustborn'),
    slot(5, false, 4, 'chitin', 'brutal'),
  ];
  const sim = new Simulation(generateMap('six_sector_ring'), { slots, enableAI: true });
  assert.equal(sim.aiControllers.length, 5);

  const initial = relationMatrix(sim);
  for (let a = 0; a < 6; a++) {
    for (let b = a + 1; b < 6; b++) {
      const want = lobbyStance(slots, a, b);
      assert.deepEqual(
        initial.pairs[`${a}:${b}`],
        { stance: want, ally: want === 'ally', enemy: want === 'war' },
        `lobby stance ${a}:${b}`
      );
    }
  }

  const TEN_MINUTES = 10 * 60 * 20;
  for (let tick = 1; tick <= TEN_MINUTES && !sim.gameOver; tick++) {
    sim.step(SIM_DT);
    if (tick % 600 === 0) {
      assert.deepEqual(relationMatrix(sim), initial, `stances unchanged at tick ${sim.tick}`);
      assert.deepEqual(sim.strategy.bounties, {}, `no bounties at tick ${sim.tick}`);
    }
  }
  assert.ok(sim.tick >= 6790, `the match must run past the tick where master broke (ran ${sim.tick})`);
  assert.deepEqual(relationMatrix(sim), initial);
  assert.deepEqual(sim.strategy.bounties, {});
});

test('stance and bounty commands are rejected when the sender or the target is an AI team', () => {
  const slots = [
    slot(0, true, 1, 'ironbloom'),
    slot(1, true, 2, 'glassbone'),
    slot(2, false, 3, 'chitin'),
    slot(3, false, 4, 'aurelia'),
  ];
  const sim = new Simulation(generateMap('six_sector_ring'), { slots, enableAI: false });
  for (const t of sim.teams) t.credits = 5000;
  const before = relationMatrix(sim);

  for (const [from, to] of [
    [0, 2],
    [2, 0],
    [2, 3],
    [3, 1],
  ]) {
    for (const stance of ['ally', 'truce', 'ceasefire', 'war']) {
      assert.equal(sim.executeNetCommand(from, 'setDiplomacy', { targetTeam: to, stance }), false, `${from}->${to}`);
      assert.equal(sim.executeNetCommand(from, 'setDiplomacy', { targetTeam: to, stance, force: true }), false);
      assert.equal(sim.strategy.setDiplomacy(from, to, stance, { force: true }), false, 'direct call, forced');
    }
    assert.equal(sim.executeNetCommand(from, 'postBounty', { targetTeam: to, amount: 300 }), false);
    assert.equal(sim.strategy.postBounty(from, to, 300), false);
    assert.equal(canUseDiplomacy(sim, from, to), false);
  }
  assert.deepEqual(relationMatrix(sim), before, 'no AI relationship moved');
  assert.deepEqual(sim.strategy.bounties, {});
  assert.deepEqual(
    sim.teams.map((t) => t.credits),
    [5000, 5000, 5000, 5000],
    'a rejected bounty costs nothing'
  );

  // Malformed targets are rejected too.
  assert.equal(sim.executeNetCommand(0, 'setDiplomacy', { targetTeam: '1', stance: 'ally' }), false);
  assert.equal(sim.executeNetCommand(0, 'setDiplomacy', { targetTeam: 0, stance: 'ally' }), false);
  assert.equal(sim.executeNetCommand(0, 'setDiplomacy', { targetTeam: 9, stance: 'ally' }), false);

  // Human to human works, and a command payload cannot skip the stance cooldown.
  assert.equal(canUseDiplomacy(sim, 0, 1), true);
  assert.equal(sim.executeNetCommand(0, 'setDiplomacy', { targetTeam: 1, stance: 'truce' }), true);
  assert.equal(sim.strategy.getDiplomacy(0, 1), 'ceasefire');
  assert.equal(sim.executeNetCommand(1, 'setDiplomacy', { targetTeam: 0, stance: 'war', force: true }), false);
  assert.equal(sim.strategy.getDiplomacy(0, 1), 'ceasefire');
  assert.equal(sim.executeNetCommand(1, 'postBounty', { targetTeam: 0, amount: 300 }), true);
  assert.equal(sim.strategy.bounties[0].total, 300);
  assert.equal(sim.teams[1].credits, 4700);

  // A team handed to the AI mid-match (a dropped guest) leaves diplomacy: its stances go back to the
  // lobby's, so the truce cannot outlive it and leave two teams that can never fight or win.
  assert.equal(sim.enableAIForTeam(1, 'normal'), true);
  assert.equal(canUseDiplomacy(sim, 0, 1), false);
  assert.equal(sim.strategy.getDiplomacy(0, 1), 'war');
  assert.equal(sim.isEnemyTeam(0, 1), true);
  assert.deepEqual(relationMatrix(sim), before);
  for (let i = 0; i < 40 * 20; i++) sim.strategy.update(SIM_DT);
  assert.equal(sim.executeNetCommand(0, 'setDiplomacy', { targetTeam: 1, stance: 'ally' }), false);
  assert.equal(sim.strategy.getDiplomacy(0, 1), 'war');
});

test('a save holding AI truces from an older build comes back with every AI pair at its lobby stance', () => {
  const slots = [
    slot(0, true, 1, 'ironbloom'),
    slot(1, false, 1, 'glassbone'),
    slot(2, true, 2, 'chitin'),
    slot(3, false, 3, 'aurelia'),
  ];
  const sim = new Simulation(generateMap('six_sector_ring'), { slots, enableAI: false });
  assert.equal(sim.executeNetCommand(0, 'setDiplomacy', { targetTeam: 2, stance: 'truce' }), true);
  const saved = sim.serializeState();
  // What a save from the reported match looks like: AI 3 called truces with the human and with AI 1.
  saved.strategy.diplomacy['0:3'] = { stance: 'ceasefire', cooldown: 12 };
  saved.strategy.diplomacy['1:3'] = { stance: 'ceasefire', cooldown: 0 };
  saved.strategy.diplomacy['0:1'] = { stance: 'war', cooldown: 0 };

  const restored = new Simulation(generateMap('six_sector_ring'), { slots, enableAI: false });
  assert.equal(restored.restoreState(saved), true);
  assert.equal(restored.strategy.getDiplomacy(0, 3), 'war');
  assert.equal(restored.strategy.getDiplomacy(1, 3), 'war');
  assert.equal(restored.strategy.getDiplomacy(0, 1), 'ally');
  assert.equal(restored.isEnemyTeam(0, 3), true);
  assert.equal(restored.isAllyTeam(0, 1), true);
  assert.equal(restored.strategy.getDiplomacy(0, 2), 'ceasefire', 'the truce between the two humans stays');
});

test('two humans in a 1v1 cannot use diplomacy, and the rule turned off rejects every stance change', () => {
  const duel = new Simulation(generateMap('rustbasin'), {
    slots: [slot(0, true, 1, 'ironbloom'), slot(1, true, 2, 'glassbone')],
    enableAI: false,
  });
  duel.teams[0].credits = 5000;
  assert.equal(isDiplomacyAvailable(duel), false, 'diplomacy needs three or more teams');
  assert.equal(duel.executeNetCommand(0, 'setDiplomacy', { targetTeam: 1, stance: 'ally' }), false);
  assert.equal(duel.executeNetCommand(0, 'postBounty', { targetTeam: 1, amount: 300 }), false);

  const slots = [slot(0, true, 1, 'ironbloom'), slot(1, true, 2, 'glassbone'), slot(2, true, 3, 'chitin')];
  const off = new Simulation(generateMap('hex_crossing'), { slots, enableAI: false, mutators: { diplomacy: false } });
  off.teams[0].credits = 5000;
  assert.equal(off.mutators.diplomacy, false);
  assert.equal(isDiplomacyAvailable(off), false);
  const before = relationMatrix(off);
  for (const stance of ['ally', 'truce', 'war']) {
    assert.equal(off.executeNetCommand(0, 'setDiplomacy', { targetTeam: 1, stance }), false);
    assert.equal(off.strategy.setDiplomacy(0, 1, stance, { force: true }), false);
  }
  assert.equal(off.executeNetCommand(0, 'postBounty', { targetTeam: 2, amount: 300 }), false);
  assert.deepEqual(relationMatrix(off), before);
  assert.deepEqual(off.strategy.bounties, {});

  const on = new Simulation(generateMap('hex_crossing'), { slots, enableAI: false });
  assert.equal(on.mutators.diplomacy, true, 'the rule defaults on');
  assert.equal(isDiplomacyAvailable(on), true);
  assert.equal(on.executeNetCommand(0, 'setDiplomacy', { targetTeam: 1, stance: 'ally' }), true);
  assert.equal(on.isAllyTeam(0, 1), true);
});

test('stance changes between humans never move a relationship that involves an AI team', () => {
  // Three human-led teams, each with one AI teammate.
  const slots = [
    slot(0, true, 1, 'ironbloom'),
    slot(1, false, 1, 'glassbone'),
    slot(2, true, 2, 'chitin'),
    slot(3, false, 2, 'aurelia'),
    slot(4, true, 3, 'rustborn'),
    slot(5, false, 3, 'ironbloom'),
  ];
  const sim = new Simulation(generateMap('six_sector_ring'), { slots, enableAI: false });
  // Every pair with at least one AI team in it, plus every team's alliance id.
  const aiPairs = (m, sim) => ({
    alliances: m.alliances,
    pairs: Object.fromEntries(
      Object.entries(m.pairs).filter(([k]) => k.split(':').some((t) => !sim.teams[Number(t)].isHuman))
    ),
  });
  const before = aiPairs(relationMatrix(sim), sim);
  assert.deepEqual(before.alliances, [1, 1, 2, 2, 3, 3]);

  assert.equal(sim.executeNetCommand(0, 'setDiplomacy', { targetTeam: 2, stance: 'ally' }), true);
  assert.equal(sim.executeNetCommand(4, 'setDiplomacy', { targetTeam: 0, stance: 'truce' }), true);
  assert.equal(sim.isAllyTeam(0, 2), true);
  assert.equal(sim.strategy.getDiplomacy(0, 4), 'ceasefire');
  assert.deepEqual(aiPairs(relationMatrix(sim), sim), before, 'AI pairs after ally and truce');

  for (let i = 0; i < 31 * 20; i++) sim.strategy.update(SIM_DT);
  assert.equal(sim.executeNetCommand(2, 'setDiplomacy', { targetTeam: 0, stance: 'war' }), true);
  assert.equal(sim.isEnemyTeam(0, 2), true);
  assert.deepEqual(aiPairs(relationMatrix(sim), sim), before, 'AI pairs after the alliance breaks');

  // Two humans on one lobby team with an AI teammate: a truce, then an alliance again, between the
  // humans leaves the AI teammate allied with both and every alliance id where the lobby put it.
  const teamSlots = [
    slot(0, true, 1, 'ironbloom'),
    slot(1, true, 1, 'glassbone'),
    slot(2, false, 1, 'chitin'),
    slot(3, false, 2, 'aurelia'),
  ];
  const same = new Simulation(generateMap('six_sector_ring'), { slots: teamSlots, enableAI: false });
  const sameBefore = aiPairs(relationMatrix(same), same);
  assert.equal(same.executeNetCommand(0, 'setDiplomacy', { targetTeam: 1, stance: 'truce' }), true);
  assert.equal(same.isAllyTeam(0, 1), false);
  assert.deepEqual(aiPairs(relationMatrix(same), same), sameBefore);
  for (let i = 0; i < 31 * 20; i++) same.strategy.update(SIM_DT);
  assert.equal(same.executeNetCommand(1, 'setDiplomacy', { targetTeam: 0, stance: 'ally' }), true);
  assert.equal(same.isAllyTeam(0, 1), true);
  assert.deepEqual(aiPairs(relationMatrix(same), same), sameBefore);
});

test('the match ends when the last teams standing are humans allied through diplomacy', () => {
  const slots = [
    slot(0, true, 1, 'ironbloom'),
    slot(1, true, 2, 'glassbone'),
    slot(2, false, 3, 'chitin'),
    slot(3, false, 4, 'aurelia'),
  ];
  for (const localTeam of [0, -1]) {
    const sim = new Simulation(generateMap('six_sector_ring'), { slots, enableAI: false, localTeam });
    assert.equal(sim.executeNetCommand(0, 'setDiplomacy', { targetTeam: 1, stance: 'ally' }), true);
    sim.teams[2].surrendered = true;
    sim._checkVictory();
    assert.equal(sim.gameOver, false, `an AI enemy is still alive (localTeam ${localTeam})`);
    sim.teams[3].surrendered = true;
    sim._checkVictory();
    assert.equal(sim.gameOver, true, `allied humans win together (localTeam ${localTeam})`);

    // A truce is not an alliance: the match goes on.
    const truce = new Simulation(generateMap('six_sector_ring'), { slots, enableAI: false, localTeam });
    assert.equal(truce.executeNetCommand(0, 'setDiplomacy', { targetTeam: 1, stance: 'truce' }), true);
    truce.teams[2].surrendered = true;
    truce.teams[3].surrendered = true;
    truce._checkVictory();
    assert.equal(truce.gameOver, false, `a truce does not end the match (localTeam ${localTeam})`);
  }
});

/** A HudV2 whose diplomacy drawer runs without a DOM: records visibility, count and the rows built. */
function stubDiplomacyHud() {
  const state = { hidden: null, count: null, rows: [] };
  const hud = Object.create(HudV2.prototype);
  hud.cb = {};
  hud.diplomacyEl = {};
  hud._lastDiploTeamKey = '';
  hud._diploRowMap = new Map();
  hud.diploListEl = {
    replaceChildren: () => {
      state.rows = [];
    },
    appendChild: (row) => state.rows.push(Number(row.dataset.team)),
  };
  hud._setHidden = (key, _el, hide) => {
    if (key === 'diploDrawerHide') state.hidden = hide;
  };
  hud._setText = (key, _el, text) => {
    if (key === 'diploCount') state.count = text;
  };
  hud._setClass = () => {};
  hud._setDisabled = () => {};
  return { hud, state };
}

function withFakeDocument(fn) {
  const fakeEl = () => ({
    dataset: {},
    className: '',
    innerHTML: '',
    textContent: '',
    addEventListener() {},
    querySelector: () => fakeEl(),
    querySelectorAll: () => [],
  });
  const prev = globalThis.document;
  globalThis.document = { createElement: () => fakeEl() };
  try {
    return fn();
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
}

test('the Diplomacy panel and its top-bar button show only with two or more humans and the rule on', () => {
  withFakeDocument(() => {
    // One human against five AI teams (the owner's match): no panel at all.
    const solo = new Simulation(generateMap('six_sector_ring'), {
      slots: [
        slot(0, true, 1, 'chitin'),
        slot(1, false, 1, 'ironbloom'),
        slot(2, false, 1, 'glassbone'),
        slot(3, false, 2, 'aurelia'),
        slot(4, false, 3, 'rustborn'),
        slot(5, false, 4, 'chitin'),
      ],
      enableAI: false,
    });
    const a = stubDiplomacyHud();
    a.hud._updateDiplomacyDrawer(solo, 0, solo.teams[0], solo.strategy, solo.strategy.getHudSummary(0));
    assert.equal(a.state.hidden, true, 'one human: the panel and its button are hidden');
    assert.deepEqual(a.state.rows, []);

    // Two humans and AI teams: the panel lists only the other human.
    const slots = [
      slot(0, true, 1, 'ironbloom'),
      slot(1, false, 1, 'glassbone'),
      slot(2, true, 2, 'chitin'),
      slot(3, false, 3, 'aurelia'),
    ];
    const duo = new Simulation(generateMap('six_sector_ring'), { slots, enableAI: false });
    const b = stubDiplomacyHud();
    b.hud._updateDiplomacyDrawer(duo, 0, duo.teams[0], duo.strategy, duo.strategy.getHudSummary(0));
    assert.equal(b.state.hidden, false, 'two humans and the rule on: the panel shows');
    assert.deepEqual(b.state.rows, [2], 'only the other human is listed');
    assert.equal(b.state.count, '2P');

    // An AI team's view of the same match never shows the panel.
    const c = stubDiplomacyHud();
    c.hud._updateDiplomacyDrawer(duo, 1, duo.teams[1], duo.strategy, null);
    assert.equal(c.state.hidden, true);

    // The same match with the rule off: hidden.
    const duoOff = new Simulation(generateMap('six_sector_ring'), {
      slots,
      enableAI: false,
      mutators: { diplomacy: false },
    });
    const d = stubDiplomacyHud();
    d.hud._updateDiplomacyDrawer(duoOff, 0, duoOff.teams[0], duoOff.strategy, null);
    assert.equal(d.state.hidden, true, 'rule off: hidden even with two humans');
  });
});

test('a truce between humans shows as TRUCE in the panel, not ALLY', () => {
  const slots = [slot(0, true, 1, 'ironbloom'), slot(1, true, 2, 'glassbone'), slot(2, true, 3, 'chitin')];
  const sim = new Simulation(generateMap('hex_crossing'), { slots, enableAI: false });
  assert.equal(sim.executeNetCommand(0, 'setDiplomacy', { targetTeam: 2, stance: 'truce' }), true);

  const active = new Map();
  const btn = (stance) => ({ dataset: { stance } });
  const { hud } = stubDiplomacyHud();
  for (const t of [1, 2]) {
    hud._diploRowMap.set(t, { row: {}, bountyBadge: {}, stanceBtns: ['war', 'truce', 'ally'].map(btn), bountyBtn: {} });
  }
  hud._lastDiploTeamKey = '1:glassbone|2:chitin';
  hud._setClass = (key, el, cls) => {
    if (key.startsWith('diploStCls_') && cls.includes('is-active')) active.set(key.split('_')[1], el.dataset.stance);
  };
  hud._updateDiplomacyDrawer(sim, 0, sim.teams[0], sim.strategy, sim.strategy.getHudSummary(0));
  assert.equal(active.get('2'), 'truce');
  assert.equal(active.get('1'), 'war');
});

test('the diplomacy rule defaults on, round-trips through saves and snapshots, and syncs in the lobby', () => {
  assert.equal(MUTATOR_DEFAULTS.diplomacy, true);
  assert.equal(EXPANSION_MUTATOR_DEFAULTS.diplomacy, true);
  assert.ok(MUTATOR_OPTIONS.some((o) => o.key === 'diplomacy' && o.type === 'boolean' && o.default === true));
  // The switch sits in Skirmish Setup's Tactical Mutators panel.
  const panel = ExpansionHud.prototype.buildMutatorsMarkup.call({}, { diplomacy: false });
  assert.match(panel, /id="mut-diplomacy"[^>]*data-mutator="diplomacy"(?![^>]*checked)/);
  assert.match(ExpansionHud.prototype.buildMutatorsMarkup.call({}, {}), /data-mutator="diplomacy" checked/);

  // Save round-trip: off stays off; an old save without the field comes back on.
  const off = new Simulation({ mapId: 'rustbasin', enableAI: false, mutators: { diplomacy: false } });
  const saved = off.serializeState();
  assert.equal(saved.mutators.diplomacy, false);
  const restored = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.equal(restored.restoreState(saved), true);
  assert.equal(restored.mutators.diplomacy, false);

  const oldSave = off.serializeState();
  delete oldSave.mutators.diplomacy;
  const restoredOld = new Simulation({ mapId: 'rustbasin', enableAI: false, mutators: { diplomacy: false } });
  assert.equal(restoredOld.restoreState(oldSave), true);
  assert.equal(restoredOld.mutators.diplomacy, true, 'a save from before the rule existed reads as on');

  // Net snapshot: a guest that started with the default takes the host's value.
  const guest = new Simulation({ mapId: 'rustbasin', enableAI: false, localTeam: 1, isNetClient: true });
  assert.equal(guest.mutators.diplomacy, true);
  assert.equal(guest.applyNetSnapshot(off.packNetSnapshot(0)), true);
  assert.equal(guest.mutators.diplomacy, false, 'applyNetSnapshot syncs the rule from the host');

  // Lobby: the host's value reaches the guest in the handshake and in the match start payload.
  const peers = new Map();
  let hostSession = null;
  let guestSession = null;
  const hostRoom = {
    localPeerId: 'host-1',
    peers,
    getPeers: () => [...peers.values()],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 12,
    close() {},
    send(peerId, msg) {
      if (peerId === 'guest-2') guestSession.room.onMessage('host-1', msg);
    },
    broadcast(msg) {
      guestSession.room.onMessage('host-1', msg);
    },
    sendToHost: () => false,
  };
  const guestRoom = {
    localPeerId: 'guest-2',
    peers: new Map(),
    getPeers: () => [{ peerId: 'host-1', callsign: hostSession.callsign }],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 12,
    close() {},
    send() {},
    broadcast() {},
    sendToHost(msg) {
      hostSession.room.onMessage('guest-2', msg);
      return true;
    },
  };
  hostSession = new NetSession({ room: hostRoom, callsign: 'Host' });
  hostSession.role = 'host';
  hostSession.localTeam = 0;
  hostSession.roomCode = 'MALF-6001';
  hostSession._peerToSlot.set('host-1', 0);
  hostSession.lobbyState = hostSession._buildInitialLobbyState({ mapId: 'rustbasin', mutators: { diplomacy: false } });
  let guestStartCfg = null;
  guestSession = new NetSession({
    room: guestRoom,
    callsign: 'Guest',
    onMatchStart: (cfg) => {
      guestStartCfg = cfg;
    },
  });
  guestSession.role = 'guest';
  guestSession.roomCode = 'MALF-6001';
  peers.set('guest-2', { peerId: 'guest-2', callsign: guestSession.callsign });
  guestRoom.onPeerJoined({ peerId: 'host-1' });
  assert.equal(hostSession.lobbyState.mutators.diplomacy, false);
  assert.equal(guestSession.lobbyState.mutators.diplomacy, false, 'the guest receives the rule in the handshake');
  hostSession.launchMatch({ seed: 777 });
  assert.equal(guestStartCfg?.matchConfig?.mutators?.diplomacy, false, 'the match start payload carries the rule');

  // A lobby built without the field defaults on.
  const fresh = new NetSession({ room: { ...hostRoom }, callsign: 'Solo' });
  assert.equal(fresh._buildInitialLobbyState({ mapId: 'rustbasin' }).mutators.diplomacy, true);
});

test('replays recorded before AI diplomacy was removed are reported as a simulation version mismatch', () => {
  assert.notEqual(REPLAY_SIM_VERSION, '2.1.0', 'bumped past 2.1.0 when AI diplomacy was removed');
  assert.equal(replaySimVersionDiffers({ simVersion: '2.1.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: REPLAY_SIM_VERSION }), false);
});
