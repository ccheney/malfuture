import { test } from 'vitest';
import assert from 'node:assert/strict';
import { SIM_DT } from '../src/game/config.js';
import { NetSession, SUPPORTED_COMMAND_LIST } from '../src/net/netSync.js';
import { MatchIntroSession, advanceHeldSimulation } from '../src/ui/introSettings.js';
import { Simulation } from '../src/game/simulation.js';
import { ReplayManager } from '../src/game/replayManager.js';

test('Single-player holds simulation tick 0 during intro for zero AI head start (#108)', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 2026, difficulty: 'normal', enableAI: true });
  const initialAiCredits = sim.teams[1].credits;
  const initialAiBuildings = sim.buildings.filter((b) => b.team === 1).length;
  const initialAiUnits = sim.units.filter((u) => u.team === 1).map((u) => ({ id: u.id, x: u.x, z: u.z }));

  const introSession = new MatchIntroSession();
  introSession.start({ playIntro: true, isMultiplayer: false, nowMs: 100 });
  assert.equal(introSession.simClockHeld, true);

  let acc = 0;
  for (let i = 0; i < 200; i++) {
    const res = advanceHeldSimulation(introSession, sim, acc, SIM_DT, SIM_DT, 1);
    acc = res.accumulator;
    assert.equal(res.steppedTicks, 0);
  }
  assert.equal(sim.tick, 0, 'sim.tick must remain strictly 0 while SP intro runs');
  assert.equal(sim.time, 0);
  assert.equal(sim.teams[1].credits, initialAiCredits, 'AI credits must not advance during intro');
  assert.equal(sim.buildings.filter((b) => b.team === 1).length, initialAiBuildings);
  assert.deepEqual(
    sim.units.filter((u) => u.team === 1).map((u) => ({ id: u.id, x: u.x, z: u.z })),
    initialAiUnits,
    'AI units must get zero head start during intro'
  );

  // Instant skip hands over at tick 0 and resumes normal stepping
  const skip = introSession.skip(120);
  assert.equal(skip.skipped, true);
  assert.equal(introSession.simClockHeld, false);
  assert.equal(introSession.cameraLocked, false);
  assert.equal(introSession.hudLocked, false);

  const afterSkip = advanceHeldSimulation(introSession, sim, acc, SIM_DT, SIM_DT, 1);
  assert.equal(afterSkip.steppedTicks, 1);
  assert.equal(sim.tick, 1);
});

test('Multiplayer intro_ready/intro_start syncs agreed startTick, handles timeout fallback, and leaves replay/snapshot format unchanged (#108)', async () => {
  // 1. Verify intro_ready / intro_start are transport-only, NOT simulation commands or snapshot/replay entries
  assert.equal(SUPPORTED_COMMAND_LIST.includes('intro_ready'), false);
  assert.equal(SUPPORTED_COMMAND_LIST.includes('intro_start'), false);

  const wireMessages = [];
  const createMeshNetwork = ({ introTimeoutMs = 5000 } = {}) => {
    const peers = new Map();
    const guests = new Map();
    let hostNet = null;

    const hostRoom = {
      localPeerId: 'host-1',
      peers,
      getPeers: () => [...peers.values()],
      getStatus: () => ({ state: 'connected' }),
      getRttMs: () => 10,
      close() {},
      send(peerId, msg) {
        wireMessages.push({ from: 'host-1', to: peerId, msg });
        const g = guests.get(peerId);
        if (g) g.room.onMessage('host-1', msg);
      },
      broadcast(msg) {
        wireMessages.push({ from: 'host-1', to: '*', msg });
        for (const g of guests.values()) {
          g.room.onMessage('host-1', msg);
        }
        return guests.size;
      },
      sendToHost() {
        return false;
      },
    };

    hostNet = new NetSession({ room: hostRoom, callsign: 'Host', introTimeoutMs });
    hostNet.role = 'host';
    hostNet.localTeam = 0;
    hostNet.roomCode = 'MALF-SYNC';
    hostNet._peerToSlot.set('host-1', 0);
    hostNet.lobbyState = hostNet._buildInitialLobbyState({ playerCount: 3 });

    const addGuest = (peerId, callsign) => {
      let gNet = null;
      const gRoom = {
        localPeerId: peerId,
        peers: new Map(),
        getPeers: () => [{ peerId: 'host-1', callsign: 'Host' }],
        getStatus: () => ({ state: 'connected' }),
        getRttMs: () => 10,
        close() {},
        send() {},
        broadcast() {},
        sendToHost(msg) {
          wireMessages.push({ from: peerId, to: 'host-1', msg });
          hostNet.room.onMessage(peerId, msg);
          return true;
        },
      };
      gNet = new NetSession({ room: gRoom, callsign, introTimeoutMs });
      gNet.role = 'guest';
      gNet.roomCode = 'MALF-SYNC';
      guests.set(peerId, gNet);
      peers.set(peerId, { peerId, callsign });
      gRoom.onPeerJoined({ peerId: 'host-1' });
      return gNet;
    };

    return { hostNet, addGuest, hostRoom, peers };
  };

  // 2. Early skip-all agreed start tick across Host + 2 Guests
  const { hostNet, addGuest } = createMeshNetwork({ introTimeoutMs: 5000 });
  const guest1 = addGuest('guest-2', 'Wing1');
  const guest2 = addGuest('guest-3', 'Wing2');

  const introSessions = {
    host: new MatchIntroSession(),
    g1: new MatchIntroSession(),
    g2: new MatchIntroSession(),
  };
  const startEvents = { host: [], g1: [], g2: [] };
  const netCommandsReceived = [];
  hostNet.onCommand = (team, cmd) => netCommandsReceived.push({ team, cmd });

  hostNet.onMatchStart = () => introSessions.host.start({ playIntro: true, isMultiplayer: true });
  guest1.onMatchStart = () => introSessions.g1.start({ playIntro: true, isMultiplayer: true });
  guest2.onMatchStart = () => introSessions.g2.start({ playIntro: true, isMultiplayer: true });

  hostNet.onIntroStart = (p) => {
    startEvents.host.push(p);
    introSessions.host.applyNetIntroStart(p.startTick);
  };
  guest1.onIntroStart = (p) => {
    startEvents.g1.push(p);
    introSessions.g1.applyNetIntroStart(p.startTick);
  };
  guest2.onIntroStart = (p) => {
    startEvents.g2.push(p);
    introSessions.g2.applyNetIntroStart(p.startTick);
  };

  hostNet.launchMatch();

  // Guest 1 skips early: unlocks camera & HUD immediately, sends intro_ready, but sim stays held
  const g1Skip = introSessions.g1.skip();
  assert.equal(g1Skip.shouldNotifyReady, true);
  assert.equal(introSessions.g1.cameraLocked, false);
  assert.equal(introSessions.g1.hudLocked, false);
  assert.equal(introSessions.g1.simClockHeld, true, 'Simulation remains held until all peers ready or timeout');
  assert.equal(guest1.notifyIntroReady(), true);
  assert.equal(startEvents.host.length, 0);

  // Host skips next: still waiting for Guest 2
  const hostSkip = introSessions.host.skip();
  assert.equal(hostSkip.shouldNotifyReady, true);
  assert.equal(hostNet.notifyIntroReady({ startTick: 0 }), true);
  assert.equal(startEvents.host.length, 0);

  // Guest 2 skips last -> Host announces one agreed startTick to all peers immediately
  const g2Skip = introSessions.g2.skip();
  assert.equal(g2Skip.shouldNotifyReady, true);
  assert.equal(guest2.notifyIntroReady(), true);

  assert.equal(startEvents.host.length, 1);
  assert.equal(startEvents.g1.length, 1);
  assert.equal(startEvents.g2.length, 1);
  assert.equal(startEvents.host[0].startTick, 0);
  assert.equal(startEvents.g1[0].startTick, 0);
  assert.equal(startEvents.g2[0].startTick, 0);
  assert.equal(startEvents.host[0].reason, 'all_ready');
  assert.equal(startEvents.host[0].timedOut, false);
  assert.equal(introSessions.host.simClockHeld, false);
  assert.equal(introSessions.g1.simClockHeld, false);
  assert.equal(introSessions.g2.simClockHeld, false);
  assert.equal(netCommandsReceived.length, 0, 'intro_ready/intro_start must NEVER dispatch NetCommands');
  assert.equal(hostNet.sendCommand('intro_ready', {}), false, 'sendCommand must reject intro_ready');

  hostNet.leave();

  // 3. Unresponsive peer timeout fallback
  const timeoutNet = createMeshNetwork({ introTimeoutMs: 35 });
  const slowGuest = timeoutNet.addGuest('guest-slow', 'SlowPeer');
  const timeoutEvents = { host: [], guest: [] };
  timeoutNet.hostNet.onIntroStart = (p) => timeoutEvents.host.push(p);
  slowGuest.onIntroStart = (p) => timeoutEvents.guest.push(p);

  timeoutNet.hostNet.launchMatch();
  timeoutNet.hostNet.notifyIntroReady({ startTick: 0 });
  assert.equal(timeoutEvents.host.length, 0, 'Host waits briefly for slowGuest before timeout');

  await new Promise((r) => setTimeout(r, 85));
  assert.equal(timeoutEvents.host.length, 1, 'Timeout must unblock match start even if peer is unresponsive');
  assert.equal(timeoutEvents.host[0].reason, 'timeout');
  assert.equal(timeoutEvents.host[0].timedOut, true);
  assert.equal(timeoutEvents.host[0].startTick, 0);
  assert.equal(timeoutEvents.guest.length, 1);
  assert.equal(timeoutEvents.guest[0].startTick, 0);
  timeoutNet.hostNet.leave();

  // 4. Snapshot and replay format remain completely unchanged
  const sim = new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false });
  const snap = sim.packNetSnapshot(0);
  assert.equal('intro_ready' in snap, false);
  assert.equal('intro_start' in snap, false);
  assert.equal('introReady' in snap, false);
  assert.equal('introStart' in snap, false);

  const rec = new ReplayManager();
  rec.startRecording({ mapId: 'rustbasin', seed: 1337, localTeam: 0 });
  rec.advanceTick(1);
  const replay = rec.stopRecording(1);
  assert.equal(replay.commands.length, 0, 'No intro sync events leak into replay command log');
  assert.equal(
    wireMessages.some((m) => m.msg?.t === 'cmd' && (m.msg?.cmd === 'intro_ready' || m.msg?.cmd === 'intro_start')),
    false
  );
});
