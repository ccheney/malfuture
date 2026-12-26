// Consolidated Issue #301 (#297, #298, #299, #300 + Singularity Core & Alloy Salvage Relay awareness)
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Simulation } from '../src/game/simulation.js';
import { generateMap } from '../src/game/mapGen.js';
import { TILE_SIZE } from '../src/engine/math.js';
import { FOG_EXPLORED, FOG_UNEXPLORED } from '../src/game/fogOfWar.js';
import { HostBackgroundTicker } from '../src/net/hostHeartbeat.js';
import { P2PRoom, MATCH_LOAD_GRACE_MS } from '../src/net/p2p.js';
import { NetSession } from '../src/net/netSync.js';
import { WebMcpBridge } from '../src/net/webmcp.js';
import { MinimapController } from '../src/ui/minimap.js';
import type { NetRoomLike } from '../src/net/netSync.js';
import type { BroadcastChannelLike, DataChannelLike, PeerConnectionLike } from '../src/net/p2p.js';
import { invokeWebMcpTool as invokeToolAny, overrideGlobals, type AnyRecord as AnyRec } from './uiBatchHelpers.js';

type WebMcpBridgeOpts = NonNullable<ConstructorParameters<typeof WebMcpBridge>[0]>;
type WebMcpSimLike = NonNullable<WebMcpBridgeOpts['sim']>;

function makeSimPair(mapId = 'rustbasin') {
  const slots = [
    {
      slotIndex: 0,
      isHuman: true,
      faction: 'ironbloom',
      difficulty: 'normal',
      allianceTeam: 1,
      colorIndex: 0,
    },
    {
      slotIndex: 1,
      isHuman: true,
      faction: 'aurelia',
      difficulty: 'normal',
      allianceTeam: 2,
      colorIndex: 1,
    },
  ];
  const sim = new Simulation(generateMap(mapId), {
    slots,
    localTeam: 0,
    isNetClient: false,
    enableAI: false,
  });
  return sim;
}

// ---------------------------------------------------------------------------
// 1. HostBackgroundTicker keeps host sim stepping when tab is hidden
// ---------------------------------------------------------------------------
test('#301: HostBackgroundTicker ticks on schedule, caps dt to 0.25s, and cleans up', async () => {
  let fakeNow = 1_000;
  const ticks: Array<{ dtSec: number; nowMs: number }> = [];
  const ticker = new HostBackgroundTicker({
    intervalMs: 25,
    now: () => fakeNow,
    onTick: (dtSec, nowMs) => {
      ticks.push({ dtSec, nowMs });
    },
  });

  assert.equal(ticker.isRunning(), false);
  ticker.start();
  assert.equal(ticker.isRunning(), true);

  fakeNow += 50;
  await new Promise((r) => setTimeout(r, 40));
  fakeNow += 500; // Simulate a long pause -> dt must be capped to 0.25s
  await new Promise((r) => setTimeout(r, 40));
  ticker.stop();
  assert.equal(ticker.isRunning(), false);
  const countAfterStop = ticks.length;
  assert.ok(countAfterStop >= 1, 'ticker fired at least once');
  for (const t of ticks) {
    assert.ok(t.dtSec > 0 && t.dtSec <= 0.25, `dtSec=${t.dtSec} must be in (0, 0.25]`);
  }

  fakeNow += 50;
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(ticks.length, countAfterStop, 'no ticks fire after stop()');
  ticker.destroy();
});

// ---------------------------------------------------------------------------
// 2. P2PRoom: match-load grace window & superseding stale host peer on fast reconnect
// ---------------------------------------------------------------------------
test('#301: P2PRoom grants match-load timeout grace and supersedes stale peer on bc_join', async () => {
  const bcChannels = new Map<string, BroadcastChannelLike[]>();
  const makeBc = (name: string): BroadcastChannelLike => {
    const ch: BroadcastChannelLike & { name: string } = {
      name,
      onmessage: null,
      postMessage(msg: unknown) {
        const list = bcChannels.get(name) || [];
        for (const other of list) {
          if (other !== ch && typeof other.onmessage === 'function') {
            queueMicrotask(() => other.onmessage?.({ data: structuredClone(msg) }));
          }
        }
      },
      close() {
        const list = bcChannels.get(name) || [];
        bcChannels.set(
          name,
          list.filter((c) => c !== ch)
        );
      },
    };
    const arr = bcChannels.get(name) ?? [];
    arr.push(ch);
    bcChannels.set(name, arr);
    return ch;
  };

  let createdPcs = 0;
  const makePc = (): PeerConnectionLike => {
    createdPcs++;
    const dc: DataChannelLike = {
      readyState: 'connecting',
      send() {},
      close() {
        this.readyState = 'closed';
      },
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
    };
    return {
      iceGatheringState: 'complete',
      signalingState: 'stable',
      localDescription: null,
      remoteDescription: null,
      createDataChannel: () => dc,
      createOffer: async (): Promise<RTCSessionDescriptionInit> => ({ type: 'offer', sdp: 'v=0\r\n' }),
      createAnswer: async (): Promise<RTCSessionDescriptionInit> => ({ type: 'answer', sdp: 'v=0\r\n' }),
      setLocalDescription: async function (d: RTCSessionDescriptionInit) {
        this.localDescription = d;
      },
      setRemoteDescription: async function (d: RTCSessionDescriptionInit) {
        this.remoteDescription = d;
      },
      addIceCandidate: async () => {},
      close() {},
      ondatachannel: null,
      onicecandidate: null,
      onconnectionstatechange: null,
      oniceconnectionstatechange: null,
    };
  };

  const host = new P2PRoom({
    enableTrackers: false,
    createBroadcastChannel: makeBc,
    createPeerConnection: makePc,
    peerTimeoutMs: 5000,
    pingIntervalMs: 1000,
  });

  await host.hostRoom('Host', { roomCode: 'MALF-TEST' });
  host.setInMatch(true);
  assert.ok(MATCH_LOAD_GRACE_MS >= 30000);

  // Inject a stale peer record whose DataChannel is closed (simulating guest crash before host timeout)
  const staleDc: DataChannelLike = {
    readyState: 'closed',
    send() {},
    close() {},
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  const stalePc = makePc();
  const prevCreated = createdPcs;
  host._registerPeer('guest-1', {
    pc: stalePc,
    dc: staleDc,
    role: 'guest',
    callsign: 'Grok',
    transport: 'broadcast',
  });
  // Now guest-1 sends a fresh bc_join before peerTimeoutMs expires
  await host._handleBroadcastSignal(
    { sig: 'bc_join', roomCode: 'MALF-TEST', from: 'guest-1', callsign: 'Grok' },
    (host as unknown as { _sessionEpoch: number })._sessionEpoch
  );
  assert.ok(createdPcs > prevCreated, 'host must supersede stale peer handle and create a fresh PeerConnection');

  const st = host.getStatus();
  assert.equal(st.reconnectState, 'idle');
  assert.equal(st.reconnectAttempts, 0);
  host.close();
});

// ---------------------------------------------------------------------------
// 3. NetSession: fast reload seat reclaim before timeout, lobbyState restore,
//    explicit cmd_ack rejections, late ack lookup, and requestId deduplication
// ---------------------------------------------------------------------------
test('#301: NetSession reclaims seat on fast same-callsign reload, restores lobbyState, tracks late acks, and deduplicates requestId', async () => {
  const hostSent: Array<{ peerId: string; msg: Record<string, unknown> }> = [];
  const disconnected: Array<{ pid: string; reason: string | undefined }> = [];
  let activeGuestNet: NetSession | null = null;
  let delayAcks = false;
  const heldAcks: Array<Record<string, unknown>> = [];

  const hostRoom: NetRoomLike = {
    localPeerId: 'host',
    getPeers: () => (activeGuestNet ? [{ peerId: activeGuestNet.localPeerId || '', callsign: 'Grok' }] : []),
    getStatus: () => ({ state: 'hosting' }),
    getRttMs: () => 25,
    close() {},
    disconnectPeer(pid: string, reason?: string) {
      disconnected.push({ pid, reason });
      return true;
    },
    send(peerId: string, msg: Record<string, unknown>) {
      hostSent.push({ peerId, msg });
      if (activeGuestNet && peerId === activeGuestNet.localPeerId) {
        if (delayAcks && msg.t === 'cmd_ack') {
          heldAcks.push(structuredClone(msg));
          return true;
        }
        activeGuestNet.room.onMessage?.('host', structuredClone(msg));
      }
      return true;
    },
    broadcast(msg: Record<string, unknown>) {
      hostSent.push({ peerId: '*', msg });
      if (activeGuestNet) {
        activeGuestNet.room.onMessage?.('host', structuredClone(msg));
        return 1;
      }
      return 0;
    },
    sendToHost: () => false,
    hostRoom: async () => ({ roomCode: 'MALF-ABCD', peerId: 'host' }),
  };

  const hostNet = new NetSession({ room: hostRoom, callsign: 'Host' });
  await hostNet.host('Host', { mapId: 'rustbasin', playerCount: 2 });

  const tab = new Map<string, string>();
  const makeGuest = (peerId: string): NetSession => {
    const guestRoom: NetRoomLike = {
      localPeerId: peerId,
      getPeers: () => [{ peerId: 'host', callsign: 'Host' }],
      getStatus: () => ({ state: 'connected' }),
      getRttMs: () => 25,
      close() {},
      send: () => false,
      broadcast: () => 0,
      sendToHost(msg: Record<string, unknown>) {
        hostNet.room.onMessage?.(peerId, structuredClone(msg));
        return true;
      },
      joinRoom: async (code: string) => ({ roomCode: code, peerId }),
    };
    return new NetSession({
      room: guestRoom,
      callsign: 'Grok',
      seatStorage: {
        getItem: (key) => tab.get(key) ?? null,
        setItem: (key, value) => {
          tab.set(key, value);
        },
      },
    });
  };

  const guest1 = makeGuest('peer-old');
  activeGuestNet = guest1;
  await guest1.join('MALF-ABCD', 'Grok');
  guest1.room.onPeerJoined?.({ peerId: 'host', callsign: 'Host' });
  assert.equal(guest1.localTeam, 1);

  // Command before match start must return explicit NOT_IN_MATCH rejection, not silence
  const preAck = await guest1.sendCommandAwaitAck('move', { unitIds: [1], x: 10, z: 10 }, { timeoutMs: 200 });
  assert.equal(preAck.status, 'rejected');
  assert.equal(preAck.reason, 'NOT_IN_MATCH');

  let cmdRuns = 0;
  hostNet.onCommand = (_team, cmd) => {
    cmdRuns++;
    return cmd === 'move' ? true : { ok: false, reason: { code: 'REJECTED' } };
  };

  hostNet.launchMatch();
  // Flush intro hold so commands run immediately
  hostNet._announceIntroStart('all_ready', 0);

  assert.equal(tab.size, 1);
  assert.equal(
    hostSent.some(({ peerId, msg }) => peerId === '*' && JSON.stringify(msg).includes('seatToken')),
    false
  );
  // Fast reload: guest2 joins with a NEW peerId and same callsign "Grok" BEFORE guest1 timed out!
  const guest2 = makeGuest('peer-reloaded');
  activeGuestNet = guest2;
  let reconnectPayload: AnyRec | null = null;
  guest2.onMatchStart = (p) => {
    reconnectPayload = p as AnyRec;
  };
  await guest2.join('MALF-ABCD', 'Grok');
  guest2.room.onPeerJoined?.({ peerId: 'host', callsign: 'Host' });

  assert.equal(guest2.inMatch, true, 'reloaded guest enters running match');
  assert.equal(guest2.localTeam, 1, 'reloaded guest reclaims original slot 1');
  assert.equal((reconnectPayload as AnyRec | null)?.isReconnect, true);
  assert.ok(guest2.getLobbyState() !== null, 'reloaded guest reconstructs lobbyState instead of leaving it null');
  assert.ok(
    disconnected.some((d) => d.pid === 'peer-old' && d.reason === 'superseded_by_rejoin'),
    'old dead peer handle was cleanly superseded'
  );

  // RequestId idempotency: sending the same requestId twice executes onCommand only ONCE
  const ack1 = await guest2.sendCommandAwaitAck('move', { unitIds: [1], x: 5, z: 5 }, { requestId: 'req-alpha' });
  const ack2 = await guest2.sendCommandAwaitAck('move', { unitIds: [1], x: 5, z: 5 }, { requestId: 'req-alpha' });
  assert.equal(ack1.status, 'applied');
  assert.equal(ack2.status, 'applied');
  assert.equal(ack2.deduplicated, true);
  assert.equal(cmdRuns, 1, 'host deduplicated retried requestId');

  // Late cmd_ack: await times out as 'sent', then late host ack arrives and updates getCommandStatus
  delayAcks = true;
  const timedOutAck = await guest2.sendCommandAwaitAck(
    'move',
    { unitIds: [1], x: 8, z: 8 },
    { timeoutMs: 25, requestId: 'req-late' }
  );
  assert.equal(timedOutAck.status, 'sent');
  assert.ok(timedOutAck.seq != null);
  assert.equal(guest2.getCommandStatus(timedOutAck.seq)?.status, 'sent');
  assert.equal(heldAcks.length, 1);
  // Deliver late ack
  guest2.room.onMessage?.('host', heldAcks[0]);
  assert.equal(guest2.getCommandStatus(timedOutAck.seq)?.status, 'applied');
  assert.equal(guest2.getCommandStatus('req-late')?.status, 'applied');

  // Session diagnostics report clear stall reason and recovery hint
  guest2.stats.snapshotsReceived = 1;
  guest2.stats.lastSnapshotAt = 1_000;
  const diag = guest2.getSessionDiagnostics(6_000, 2_000);
  assert.equal(diag.stalled, true);
  assert.match(diag.stallReason || '', /5\.0s/);
  assert.equal(diag.stalledPeer, 'Host');
  assert.equal(diag.canReclaimSlot, true);
  assert.ok(diag.recoveryHint);

  hostNet.leave();
  guest1.leave();
  guest2.leave();
});

// ---------------------------------------------------------------------------
// 4. WebMCP: navigator.modelContext discovery, fallback invokeTool,
//    Singularity Cores, Alloy Salvage Relays, compact snapshot, chained auto-place,
//    tile coords + pathWarning, underAttack damage/direction, and game rules
// ---------------------------------------------------------------------------
test('#301: WebMCP discovers navigator.modelContext, exposes Singularity Cores, Salvage Relays, rules, compact snapshot, and ergonomics', async () => {
  const sim = makeSimPair('rustbasin');
  const ownYard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(ownYard);
  const scout = sim.spawnUnit(0, 'droid', ownYard.x + 6, ownYard.z + 6);
  const enemy = sim.spawnUnit(1, 'tank', ownYard.x + 12, ownYard.z + 6);
  assert.ok(scout && enemy);
  sim.fog.grid.fill(FOG_UNEXPLORED);
  sim.fog.revealCircle(ownYard.tx, ownYard.tz, 14);

  // Place a Singularity Core far away in fog, marked `exposed: true` (as after 240s or after drop)
  const farX = ownYard.x + 120;
  const farZ = ownYard.z + 120;
  if (sim.relics) {
    sim.relics.relics = [
      {
        id: 77,
        x: farX,
        y: 0,
        z: farZ,
        carrierId: null,
        carrierTeam: -1,
        socketBuildingId: null,
        socketTeam: -1,
        cooldown: 0,
        exposed: true,
        revealAt: 240,
        phase: 0,
        source: 'map',
      },
    ];
  }

  // Place an Alloy Salvage Relay on an EXPLORED (not currently live-visible) tile
  const relayTx = Math.min(sim.map.size - 4, ownYard.tx + 24);
  const relayTz = Math.min(sim.map.size - 4, ownYard.tz + 24);
  sim.fog.grid[relayTz * sim.map.size + relayTx] = FOG_EXPLORED;
  sim.salvageNodes = [
    {
      id: 404,
      tx: relayTx,
      tz: relayTz,
      x: (relayTx + 0.5) * TILE_SIZE,
      y: 0,
      z: (relayTz + 0.5) * TILE_SIZE,
      owner: -1,
      captureTeam: -1,
      captureProgress: 0,
      animPhase: 0,
    },
  ];

  // Test navigator.modelContext discovery
  const navRegistered = new Map<string, { name: string }>();
  const restoreNav = overrideGlobals({
    navigator: {
      modelContext: {
        registerTool(def: { name: string }) {
          navRegistered.set(def.name, def);
        },
        unregisterTool(name: string) {
          navRegistered.delete(name);
        },
      },
    },
  });

  const dispatched: Array<{ cmd: string; payload: AnyRec; opts?: Record<string, unknown> }> = [];
  let reconnected = false;
  let allowAgents = false;
  let lastCallsign = 'Commander';
  let lastSettings = { quality: 'high', sfxMuted: false, musicMuted: false };
  const outcomeStore = new Map<number, { seq: number; status: 'applied'; requestId: string }>([
    [99, { seq: 99, status: 'applied', requestId: 'r-99' }],
  ]);

  try {
    const bridge = new WebMcpBridge({
      allowDevTools: false,
      getSim: () => sim as unknown as WebMcpSimLike,
      getLocalTeam: () => 0,
      isOnline: () => true,
      hostAllowsAgents: () => allowAgents,
      getSessionInfo: () => ({
        role: 'guest',
        roomCode: 'MALF-9999',
        inMatch: true,
        peerCount: 1,
        localTeam: 0,
        lastSnapshotAt: Date.now(),
        rttMs: 42,
        firstSnapshotReceived: true,
        canCommand: true,
      }),
      getCommandStatus: (k) => (k === 99 || k === 'r-99' ? (outcomeStore.get(99) ?? null) : null),
      reconnectSession: () => {
        reconnected = true;
        return true;
      },
      setCallsign: (c) => {
        lastCallsign = c;
        return { ok: true, callsign: c };
      },
      setClientSettings: (patch) => {
        lastSettings = { ...lastSettings, ...(patch as Partial<typeof lastSettings>) };
        return { ok: true, settings: lastSettings };
      },
      dispatchCommand: (cmd, payload, opts) => {
        dispatched.push({ cmd, payload: payload as AnyRec, opts });
        // For placeBuilding chained collision test, simulate delayed guest ack (don't place immediately in sim)
        if (cmd === 'placeBuilding') {
          return { ok: true, remote: true, status: 'sent', commandId: dispatched.length };
        }
        const ok = sim.executeNetCommand(0, cmd, payload);
        return ok
          ? {
              ok: true,
              remote: false,
              status: 'applied',
              ...(opts?.requestId ? { requestId: opts.requestId } : {}),
            }
          : {
              ok: false,
              reason: sim.getNetCommandFailureReason(0, cmd, payload)?.code || 'REJECTED',
            };
      },
    });

    assert.equal(bridge.getModelContextSource(), 'navigator');
    assert.equal(bridge.isSupported(), true);

    // Home phase: get_session_status, get_game_rules, set_callsign, set_client_settings available
    bridge.syncMatchState({ phase: 'home', modalOpen: false });
    const homeStatus = await invokeToolAny(bridge, 'get_session_status');
    assert.equal(homeStatus.ok, true);
    assert.equal(homeStatus.phase, 'home');
    assert.equal(homeStatus.webmcpAvailable, true);

    const csRes = await invokeToolAny(bridge, 'set_callsign', { callsign: 'GrokPrime' });
    assert.equal(csRes.ok, true);
    assert.equal(lastCallsign, 'GrokPrime');
    const setRes = await invokeToolAny(bridge, 'set_client_settings', {
      quality: 'low',
      musicMuted: true,
    });
    assert.equal(setRes.ok, true);
    assert.equal(lastSettings.quality, 'low');
    assert.equal(lastSettings.musicMuted, true);

    // Match phase
    bridge.syncMatchState({ phase: 'match', modalOpen: false });
    assert.ok(navRegistered.has('get_session_status'));
    assert.ok(navRegistered.has('get_game_rules'));
    assert.ok(navRegistered.has('find_placement'));
    assert.ok(navRegistered.has('set_rally_point'));
    assert.ok(navRegistered.has('repair_building'));
    assert.ok(navRegistered.has('upgrade_yard'));

    // Game rules briefing clearly explains Singularity Cores & Alloy Salvage Relays
    const rules = await invokeToolAny(bridge, 'get_game_rules');
    assert.equal(rules.ok, true);
    assert.ok(rules.mechanics.singularityCores.tiers.length === 3);
    assert.match(rules.mechanics.economy.alloy, /Salvage Relays/i);

    // Tactical snapshot (compact & full): exposes Singularity Core + explored Salvage Relay!
    const fullSnap = await invokeToolAny(bridge, 'get_tactical_snapshot', { compact: false });
    const compactSnap = await invokeToolAny(bridge, 'get_tactical_snapshot', { compact: true });
    assert.equal(fullSnap.ok, true);
    assert.equal(compactSnap.ok, true);
    assert.equal(compactSnap.compact, true);
    assert.ok(JSON.stringify(compactSnap).length <= JSON.stringify(fullSnap).length);
    assert.ok(
      compactSnap.objectives.relics.some((r: AnyRec) => r.id === 77 && r.state === 'ground' && r.exposed === true),
      'exposed Singularity Core must appear in get_tactical_snapshot.objectives.relics'
    );
    assert.ok(
      compactSnap.objectives.salvageNodes.some((n: AnyRec) => n.id === 404 && n.owner === -1 && n.visibleNow === false),
      'explored Salvage Relay must remain visible in get_tactical_snapshot.objectives.salvageNodes'
    );

    // get_map_objectives includes scoutFrontiers
    const objRes = await invokeToolAny(bridge, 'get_map_objectives');
    assert.equal(objRes.ok, true);
    assert.ok(Array.isArray(objRes.scoutFrontiers) && objRes.scoutFrontiers.length > 0);
    assert.ok(objRes.relics.some((r: AnyRec) => r.id === 77 && r.actionHint.includes('pickupRelic')));

    const refused = await invokeToolAny(bridge, 'issue_unit_order', {
      unitIds: [scout.id],
      order: 'pickupRelic',
      relicId: 77,
    });
    assert.equal(refused.ok, false);
    assert.equal(dispatched.length, 0, 'without host consent no online order reaches the match');
    allowAgents = true;
    // pickupRelic order via issue_unit_order succeeds for exposed ground core
    const pickupRes = await invokeToolAny(bridge, 'issue_unit_order', {
      unitIds: [scout.id],
      order: 'pickupRelic',
      relicId: 77,
    });
    assert.equal(pickupRes.ok, true);
    assert.equal(dispatched.at(-1)?.cmd, 'pickupRelic');
    assert.equal(dispatched.at(-1)?.payload.relicId, 77);

    // Move order with tile coordinates (tx, tz) AND unitIds: "army"
    const moveTileRes = await invokeToolAny(bridge, 'issue_unit_order', {
      unitIds: 'army',
      order: 'attackMove',
      tx: ownYard.tx + 5,
      tz: ownYard.tz + 5,
    });
    assert.equal(moveTileRes.ok, true);
    assert.equal(dispatched.at(-1)?.cmd, 'move');
    assert.equal(dispatched.at(-1)?.payload.attackMove, true);

    // Chained place_building with autoPlaceNearBase: true must NOT collide on the same (tx, tz)!
    sim.teams[0].credits = 5000;
    const p1 = await invokeToolAny(bridge, 'place_building', {
      type: 'power',
      autoPlaceNearBase: true,
    });
    const p2 = await invokeToolAny(bridge, 'place_building', {
      type: 'power',
      autoPlaceNearBase: true,
    });
    assert.equal(p1.ok, true);
    assert.equal(p2.ok, true);
    assert.ok(p1.tx !== p2.tx || p1.tz !== p2.tz, `Chained auto-place collided on (${p1.tx}, ${p1.tz})`);

    // find_placement respects pending reservations
    const fp = await invokeToolAny(bridge, 'find_placement', { type: 'power' });
    assert.equal(fp.ok, true);
    assert.ok((fp.tx !== p1.tx || fp.tz !== p1.tz) && (fp.tx !== p2.tx || fp.tz !== p2.tz));

    // Constructing prereq hint on MISSING_PREREQ
    const underConstPower = sim.placeBuilding(0, 'power', fp.tx, fp.tz, { free: true });
    assert.ok(underConstPower);
    underConstPower.buildProgress = 0.5;
    const dbFail = await invokeToolAny(bridge, 'place_building', {
      type: 'droidbay',
      autoPlaceNearBase: true,
    });
    assert.equal(dbFail.ok, false);
    assert.equal(dbFail.reason, 'MISSING_PREREQ');
    assert.ok(Array.isArray(dbFail.constructingPrereqs) && dbFail.constructingPrereqs[0].type === 'power');
    assert.match(dbFail.waitHint || '', /power/i);

    // get_economy_status reports yardBusy and constructingBuildings
    const econ = await invokeToolAny(bridge, 'get_economy_status');
    assert.equal(econ.ok, true);
    assert.equal(econ.yardBusy, true);
    assert.ok(econ.constructingBuildings.some((b: AnyRec) => b.id === underConstPower.id));

    // get_tech_and_build_options filtering & compact mode
    const filtered = await invokeToolAny(bridge, 'get_tech_and_build_options', {
      kind: 'buildings',
      affordableOnly: true,
      compact: true,
    });
    assert.equal(filtered.ok, true);
    assert.ok(Array.isArray(filtered.buildings) && filtered.buildings.length > 0);
    assert.equal(filtered.units, undefined);
    assert.ok(Array.isArray(filtered.doctrines.options) && filtered.doctrines.options.length > 0);

    // underAttack reports recentDamage, attackType, and FoW-safe compass direction
    await invokeToolAny(bridge, 'get_match_status'); // prime hpMemory
    sim.damageUnit(
      scout,
      25,
      { team: 1, x: enemy.x, z: enemy.z, weapon: { projectile: 'cannon' } } as unknown as Parameters<
        Simulation['damageUnit']
      >[2],
      { projectile: 'cannon' }
    );
    const msAfterHit = await invokeToolAny(bridge, 'get_match_status');
    assert.equal(msAfterHit.underAttack.active, true);
    const hitEntry = msAfterHit.underAttack.units.find((u: AnyRec) => u.id === scout.id);
    assert.ok(hitEntry);
    assert.ok(hitEntry.recentDamage >= 20);
    assert.equal(hitEntry.attackType, 'cannon');
    assert.equal(hitEntry.direction, 'E');

    // get_command_status & reconnect_session
    const cmdSt = await invokeToolAny(bridge, 'get_command_status', { requestId: 'r-99' });
    assert.equal(cmdSt.ok, true);
    assert.equal(cmdSt.found, true);
    assert.equal(cmdSt.status, 'applied');

    const recRes = await invokeToolAny(bridge, 'reconnect_session');
    assert.equal(recRes.ok, true);
    assert.equal(reconnected, true);

    bridge.destroy();
  } finally {
    restoreNav();
  }
});

// ---------------------------------------------------------------------------
// 5. Minimap Attack-Move (G mode left-click & Ctrl+right-click)
// ---------------------------------------------------------------------------
test('#301: MinimapController issues attackMove on left-click in attackMove mode and Ctrl+right-click', () => {
  const listeners = new Map<string, (ev: AnyRec) => void>();
  const fakeCtx = {
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  };
  const fakeCanvas = {
    width: 200,
    height: 200,
    getContext: () => fakeCtx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
    addEventListener(type: string, fn: (ev: AnyRec) => void) {
      listeners.set(type, fn);
    },
  };
  const restoreDoc = overrideGlobals({
    document: {
      createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx }),
      getElementById: () => null,
    },
  });

  try {
    let attackMoveMode = true;
    const pans: Array<{ wx: number; wz: number }> = [];
    const moves: Array<{ wx: number; wz: number; queue: boolean | undefined; attackMove: boolean | undefined }> = [];
    new MinimapController(fakeCanvas as unknown as HTMLCanvasElement, {
      isAttackMoveMode: () => attackMoveMode,
      onPanCamera: (wx, wz) => {
        pans.push({ wx, wz });
      },
      onIssueMove: (wx, wz, queue, attackMove) => {
        moves.push({ wx, wz, queue, attackMove });
      },
    });

    const onPointerDown = listeners.get('pointerdown');
    assert.ok(onPointerDown);

    // Left-click while in Attack-Move mode ('G') issues attackMove instead of panning
    onPointerDown({
      button: 0,
      clientX: 100,
      clientY: 100,
      shiftKey: false,
      ctrlKey: false,
      pointerId: 1,
    });
    assert.equal(pans.length, 0);
    assert.equal(moves.length, 1);
    assert.equal(moves[0].attackMove, true);

    // Left-click when NOT in Attack-Move mode pans normally
    attackMoveMode = false;
    onPointerDown({
      button: 0,
      clientX: 100,
      clientY: 100,
      shiftKey: false,
      ctrlKey: false,
      pointerId: 2,
    });
    assert.equal(pans.length, 1);

    // Ctrl + Right-click issues attackMove
    onPointerDown({
      button: 2,
      clientX: 80,
      clientY: 80,
      shiftKey: true,
      ctrlKey: true,
      pointerId: 3,
    });
    assert.equal(moves.length, 2);
    assert.equal(moves[1].attackMove, true);
    assert.equal(moves[1].queue, true);
  } finally {
    restoreDoc();
  }
});
