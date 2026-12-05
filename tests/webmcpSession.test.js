// Issue #167: reliable WebMCP results and session state in multiplayer. Drives host and guest
// NetSessions over in-memory fake rooms (no browser) and the WebMcpBridge over a mock modelContext.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { SIM_DT } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { Simulation } from '../src/game/simulation.js';
import { NetSession } from '../src/net/netSync.js';

const SLOTS = [
  { slotIndex: 0, isHuman: true, faction: 'ironbloom', difficulty: 'normal', allianceTeam: 1, colorIndex: 0 },
  { slotIndex: 1, isHuman: true, faction: 'chitin', difficulty: 'normal', allianceTeam: 2, colorIndex: 2 },
];

/** Host (slot 0) and one guest (slot 1) joined by synchronous fake rooms, each with its own Simulation. */
export function makeNetPair({ mapId = 'rustbasin' } = {}) {
  const hostPackets = [];
  const guestPackets = [];
  let guestNet = null;
  let linkUp = true;
  const hostRoom = {
    localPeerId: 'host',
    peers: new Map([['guest', { peerId: 'guest', callsign: 'Guest' }]]),
    getPeers: () => (linkUp ? [{ peerId: 'guest', callsign: 'Guest' }] : []),
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 12,
    close() {},
    send(peerId, msg) {
      hostPackets.push({ peerId, msg });
      if (linkUp && peerId === 'guest') guestNet.room.onMessage('host', JSON.parse(JSON.stringify(msg)));
    },
    broadcast(msg) {
      hostPackets.push({ peerId: '*', msg });
      if (!linkUp) return 0;
      guestNet.room.onMessage('host', JSON.parse(JSON.stringify(msg)));
      return 1;
    },
    sendToHost: () => false,
  };
  const hostNet = new NetSession({ room: hostRoom, callsign: 'Host' });
  hostNet.role = 'host';
  hostNet.inMatch = true;
  hostNet.localPeerId = 'host';
  hostNet._peerToSlot.set('host', 0);
  hostNet._peerToSlot.set('guest', 1);
  hostNet.lobbyState = {
    slots: SLOTS.map((s) => ({ ...s, type: 'human', peerId: s.slotIndex === 0 ? 'host' : 'guest', ready: true })),
  };

  const guestRoom = {
    localPeerId: 'guest',
    peers: new Map(),
    getPeers: () => (linkUp ? [{ peerId: 'host', callsign: 'Host' }] : []),
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 12,
    close() {},
    send() {},
    broadcast() {},
    sendToHost(msg) {
      guestPackets.push(msg);
      if (!linkUp) return false;
      hostNet.room.onMessage('guest', JSON.parse(JSON.stringify(msg)));
      return true;
    },
  };
  guestNet = new NetSession({ room: guestRoom, callsign: 'Guest' });
  guestNet.role = 'guest';
  guestNet.inMatch = true;
  guestNet.localPeerId = 'guest';
  guestNet.localTeam = 1;

  const hostSim = new Simulation(generateMap(mapId), {
    slots: SLOTS,
    localTeam: 0,
    isNetClient: false,
    enableAI: false,
  });
  const guestSim = new Simulation(generateMap(mapId), {
    slots: SLOTS,
    localTeam: 1,
    isNetClient: true,
    enableAI: false,
  });
  guestSim.applyNetSnapshot(hostSim.packNetSnapshot(0));

  // What main.ts does: the host executes (and answers for) every command; the guest applies snapshots.
  hostNet.onCommand = (team, cmd, payload) => hostSim.executeNetCommand(team, cmd, payload);
  guestNet.onSnapshot = (snap) => guestSim.applyNetSnapshot(snap);

  return {
    hostNet,
    guestNet,
    hostSim,
    guestSim,
    hostPackets,
    guestPackets,
    dropLink: () => {
      linkUp = false;
    },
  };
}

/** Destroy every entity of `team` on the host so the next step ends the match. */
function wipeTeam(sim, team) {
  for (const u of sim.units) if (u.team === team) u.hp = 0;
  for (const b of sim.buildings) if (b.team === team) b.hp = 0;
}

// ---------------------------------------------------------------------------
// 1.1 The guest always receives the snapshot that ends the match
// ---------------------------------------------------------------------------

test('#167 1.1: a host driven like main.ts (unforced broadcast each frame, stop at game over) ends the guest match', () => {
  const { hostNet, hostSim, guestSim, hostPackets } = makeNetPair();
  let now = 1_000;
  let accumulator = 0;
  let frames = 0;
  // 60 fps frames; the sim steps at 20 Hz, the snapshot throttle is 80 ms (most frames are throttled).
  while (!hostSim.gameOver && frames < 2_000) {
    frames++;
    now += 1000 / 60;
    accumulator += 1 / 60;
    if (frames === 30) wipeTeam(hostSim, 1);
    while (accumulator >= SIM_DT && !hostSim.gameOver) {
      hostSim.step(SIM_DT);
      accumulator -= SIM_DT;
    }
    // main.ts: the broadcast sits inside `if (sim && !sim.gameOver)` before the step, so the frame that
    // ends the match is the last one to call it.
    hostNet.broadcastSnapshot(hostSim, { now });
  }
  assert.equal(hostSim.gameOver, true, 'the host match ends');
  assert.equal(guestSim.gameOver, true, 'the guest sees the end of the match');
  assert.equal(guestSim.winner, hostSim.winner);
  const endPackets = hostPackets.filter((p) => p.msg.t === 'match_end');
  assert.equal(endPackets.length, 1, 'one match_end packet');
  assert.equal(endPackets[0].msg.winner, hostSim.winner);
});

test('#167 1.1: the final snapshot is sent even inside the throttle window, once', () => {
  const { hostNet, guestNet, hostSim, guestSim, hostPackets } = makeNetPair();
  const ends = [];
  guestNet.onMatchEnd = (info) => ends.push(info);
  assert.equal(hostNet.broadcastSnapshot(hostSim, { now: 5_000 }), true);
  // 1 ms later the throttle would drop an ordinary snapshot
  assert.equal(hostNet.broadcastSnapshot(hostSim, { now: 5_001 }), false);
  wipeTeam(hostSim, 1);
  for (let i = 0; i < 40 && !hostSim.gameOver; i++) hostSim.step(SIM_DT);
  assert.equal(hostSim.gameOver, true);
  const before = hostPackets.length;
  assert.equal(hostNet.broadcastSnapshot(hostSim, { now: 5_002 }), true, 'the game-over snapshot is never throttled');
  assert.equal(guestSim.gameOver, true);
  assert.deepEqual(
    hostPackets.slice(before).map((p) => p.msg.t),
    ['snap', 'match_end'],
    'the snapshot goes first, then match_end'
  );
  assert.equal(ends.length, 1);
  assert.equal(ends[0].winner, hostSim.winner);
  assert.deepEqual(guestNet.getMatchEndInfo(), ends[0]);
  // A second call (main.ts calls again from its endgame block) is an ordinary, throttled one
  assert.equal(hostNet.broadcastSnapshot(hostSim, { now: 5_003 }), false);
  assert.equal(hostPackets.filter((p) => p.msg.t === 'match_end').length, 1);
});

test('#167 1.1: match_end alone ends a guest that missed the final snapshot; an old guest ignores it', () => {
  const { guestNet } = makeNetPair();
  const ends = [];
  guestNet.onMatchEnd = (info) => ends.push(info);
  guestNet.room.onMessage('host', { t: 'match_end', winner: 0, victoryReason: 'annihilation', tick: 900 });
  guestNet.room.onMessage('host', { t: 'match_end', winner: 1, victoryReason: 'x', tick: 901 });
  assert.deepEqual(ends, [{ winner: 0, victoryReason: 'annihilation', tick: 900 }], 'first result wins');

  // A peer that does not know a message type drops it (the default branch of both handlers)
  const { hostNet } = makeNetPair();
  assert.doesNotThrow(() => hostNet.room.onMessage('guest', { t: 'match_end', winner: 0 }));
  assert.doesNotThrow(() => guestNet.room.onMessage('host', { t: 'some_future_packet', x: 1 }));
});
