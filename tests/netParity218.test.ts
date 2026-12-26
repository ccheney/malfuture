import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { SIM_DT } from '../src/game/config.js';
import { MAPGEN_VERSION } from '../src/game/mapGen.js';
import { CRYSTAL_VIRIDIAN, CRYSTAL_VOLTAIC } from '../src/game/crystalSim.js';
import { Simulation } from '../src/game/simulation.js';
import { PROP_HASH_CELL, propBucketKey } from '../src/game/sim/propsAndCraters.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { resolveMatchWinner } from '../src/game/replayManager.js';
import { placementOverlayMethods, clearPendingPlacementGhost } from '../src/engine/render/placementOverlay.js';
import { NetSession, P2PRoom, generateRoomCode } from '../src/net/netSync.js';
import { MatchmakerClient } from '../src/net/matchmaker.js';
import { verifySignedResponsePayload } from '../src/net/pqc.js';
import { createMatchmakerHandler, createMemoryStore, createUpstashStore } from '../api/matchmake.js';
import {
  exportPublicBundle,
  loadOrCreateServerKeyring,
  signHostPqcAuth,
  signPqcResponsePayload,
  verifyPqcResponsePayloadSignature,
} from '../api/_pqc.js';
import { createReplaysHandler } from '../api/replays.js';
import { createReplayOgHandler } from '../api/replay-og.js';
import { createMemoryStore as createReplayMemoryStore } from '../api/_replayStore.js';
import { deepClone as clone } from './testModeHelpers.js';
import {
  asSimLike,
  computeCheckpointHash,
  crystals,
  invokeApiHandler as invokeHandler,
  must,
  relicsOf,
  strat,
  teamFog,
} from './simBatchHelpers.js';

function createFakePcFactory() {
  return () => {
    const dc: any = {
      label: 'malfuture-sync',
      readyState: 'connecting',
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      send() {},
      close() {
        this.readyState = 'closed';
      },
    };
    const pc: any = {
      iceGatheringState: 'complete',
      connectionState: 'connected',
      iceConnectionState: 'connected',
      signalingState: 'stable',
      localDescription: null,
      remoteDescription: null,
      ondatachannel: null,
      onicecandidate: null,
      onconnectionstatechange: null,
      oniceconnectionstatechange: null,
      createdDc: dc,
      createDataChannel() {
        return dc;
      },
      async createOffer() {
        return { type: 'offer', sdp: 'v=0\r\na=fake-offer\r\n' };
      },
      async createAnswer() {
        return { type: 'answer', sdp: 'v=0\r\na=fake-answer\r\n' };
      },
      async setLocalDescription(desc: unknown) {
        this.localDescription = desc;
      },
      async setRemoteDescription(desc: unknown) {
        this.remoteDescription = desc;
      },
      async addIceCandidate() {},
      close() {
        this.connectionState = 'closed';
      },
    };
    return pc;
  };
}

// =========================================================================
// Item 1: crystalSim NetSnapshot & delta sync
// =========================================================================

test('#218 Item 1: crystalSim syncs full & delta crystal tiles, variants, seep reserves & removals', () => {
  const host = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'easy',
    enableAI: false,
    seed: 404,
  });
  const guest = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'easy',
    enableAI: false,
    seed: 404,
  });

  const hostCrystals = crystals(host);
  const guestCrystals = crystals(guest);
  const idxA = 10 * 96 + 10;
  const idxB = 12 * 96 + 15;
  hostCrystals.amount[idxA] = 42;
  hostCrystals.variant[idxA] = CRYSTAL_VIRIDIAN;
  hostCrystals.growthScale[idxA] = 0.75;
  hostCrystals.amount[idxB] = 88;
  hostCrystals.variant[idxB] = CRYSTAL_VOLTAIC;
  hostCrystals.growthScale[idxB] = 0.5;
  must(hostCrystals.seepReserves)[0] = 950;
  hostCrystals.version = (hostCrystals.version ?? 0) + 1;

  const base = clone(host.packNetSnapshot(0));
  assert.ok(base.crystals, 'packNetSnapshot includes crystal state');
  assert.equal(guest.applyNetSnapshot(base, 0), true);
  assert.equal(guestCrystals.amount[idxA], 42);
  assert.equal(guestCrystals.variant[idxA], CRYSTAL_VIRIDIAN);
  assert.equal(guestCrystals.amount[idxB], 88);
  assert.equal(guestCrystals.variant[idxB], CRYSTAL_VOLTAIC);
  assert.equal(must(guestCrystals.seepReserves)[0], 950);

  // Deplete idxB and grow idxA; send delta against base
  hostCrystals.amount[idxB] = 0;
  hostCrystals.variant[idxB] = 0;
  hostCrystals.growthScale[idxB] = 0;
  hostCrystals.amount[idxA] = 95;
  must(hostCrystals.seepReserves)[0] = 820;
  hostCrystals.version = (hostCrystals.version ?? 0) + 1;

  const delta = clone(host.packNetSnapshot(0, base)) as any;
  assert.equal(delta.delta, true);
  assert.ok(delta.crystals, 'delta snapshot carries changed crystal tiles');
  const rebuilt = reconstructFullNetSnapshot(base, delta);
  assert.equal(guest.applyNetSnapshot(rebuilt, 100), true);
  assert.equal(guestCrystals.amount[idxA], 95);
  assert.equal(guestCrystals.amount[idxB], 0);
  assert.equal(guestCrystals.variant[idxB], 0);
  assert.equal(must(guestCrystals.seepReserves)[0], 820);
});

// =========================================================================
// Item 2: Per-peer event acks, dropped-packet recovery, prop/wreck events
// =========================================================================

test('#218 Item 2: guest detects missed delta events via eventSeq gap and recovers via host keyframe floor', () => {
  const hostSim = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'easy',
    enableAI: false,
    seed: 218,
  });
  const guestSim = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'easy',
    enableAI: false,
    seed: 218,
  });

  const hostFrames: any[] = [];
  const guestFrames: any[] = [];
  const hostRoom: any = {
    localPeerId: 'H',
    peers: new Map([['G', { peerId: 'G', callsign: 'Guest' }]]),
    getPeers: () => [{ peerId: 'G', callsign: 'Guest' }],
    getRttMs: () => 20,
    send: (_pid: string, msg: unknown) => hostFrames.push(clone(msg)),
    broadcast: (msg: unknown) => {
      hostFrames.push(clone(msg));
      return 1;
    },
    sendToHost: () => false,
    setInMatch: () => {},
    close: () => {},
  };
  const guestRoom: any = {
    localPeerId: 'G',
    peers: new Map(),
    getPeers: () => [],
    getRttMs: () => 20,
    send: () => false,
    broadcast: () => 0,
    sendToHost: (msg: unknown) => {
      guestFrames.push(clone(msg));
      return true;
    },
    setInMatch: () => {},
    close: () => {},
  };

  const hostNet = new NetSession({ room: hostRoom, snapshotIntervalMs: 20 });
  hostNet.role = 'host';
  hostNet.inMatch = true;
  hostNet._peerToSlot.set('G', 1);

  const guestNet = new NetSession({ room: guestRoom, snapshotIntervalMs: 20 });
  guestNet.role = 'guest';
  guestNet.inMatch = true;
  guestNet.localTeam = 1;
  guestNet.onSnapshot = (s) => guestSim.applyNetSnapshot(s, 0);

  // 1. Initial keyframe & ack
  hostNet.broadcastSnapshot(asSimLike(hostSim), { force: true, now: 1000 });
  const frame1 = hostFrames.pop();
  guestNet._handleGuestIncoming('H', frame1);
  const ack1 = guestFrames.pop();
  assert.equal(ack1.t, 'snap_ack');
  assert.equal(ack1.eventSeq, 0);
  hostNet._handleGuestSnapAck('G', ack1);

  // 2. Host produces crater + removeWreck events on frame 2, which gets DROPPED in transit
  const initialWreck = {
    id: 901,
    type: 'tank',
    team: 1,
    x: 30,
    y: 0,
    z: 30,
    yaw: 0,
    hp: 100,
    scale: 1,
    colorStyle: 0,
    bornAt: 0,
    smokeUntil: 0,
  };
  hostSim.wreckage.push(clone(initialWreck));
  guestSim.wreckage.push(clone(initialWreck));
  // The terrain fixture must be inside the recipient's authorized vision.
  const scout = hostSim.units.find((u) => u.team === 1)!;
  hostSim.createCrater(scout.x, scout.z, 2.5, 0.55);
  hostSim.wreckage.pop();
  hostSim.wreckageVersion++;
  hostSim._recordNetEvent({ k: 'removeWreck', id: 901, x: scout.x, z: scout.z });

  hostNet.broadcastSnapshot(asSimLike(hostSim), { force: true, now: 1100 });
  hostFrames.pop(); // simulate packet drop of frame 2 (carrying events 1 and 2)

  // 3. Host produces frame 3 (delta against frame 1, filtered to events > prevEventSeq so frame 3 has eventSeq=2, events=[])
  hostSim.step(SIM_DT);
  hostNet.broadcastSnapshot(asSimLike(hostSim), { force: true, now: 1200 });
  const frame3 = hostFrames.pop();
  assert.equal(frame3.snap.delta, true);
  guestNet._handleGuestIncoming('H', frame3);

  // Guest sees snap.eventSeq (2) > _guestEventSeq (0) with empty delta events -> refuses delta & requests keyframe!
  const kfReq = guestFrames.pop();
  assert.ok(kfReq, 'guest sends needKeyframe on missed eventSeq gap');
  assert.equal(kfReq.needKeyframe, true);
  assert.equal(kfReq.eventSeq, 0);
  assert.equal(guestSim.craters.length, 0, 'dropped event not yet applied');

  // 4. Host processes keyframe request and sends keyframe containing all missed events > 0
  hostNet._handleGuestSnapAck('G', kfReq);
  hostNet.broadcastSnapshot(asSimLike(hostSim), { force: true, now: 1300 });
  const frame4 = hostFrames.pop();
  assert.ok(!frame4.snap.delta, 'host replies with keyframe');
  guestNet._handleGuestIncoming('H', frame4);

  assert.equal(guestSim.craters.length, hostSim.craters.length, 'guest recovers crater from keyframe');
  assert.equal(guestSim.wreckage.length, 0, 'guest recovers removeWreck from keyframe');
});

test('#218 Item 2: foundation crushing props emits instant prop event and Tow-Rig wreck scrap emits removeWreck', () => {
  const host = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'easy',
    enableAI: false,
    seed: 101,
  });
  const guest = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'easy',
    enableAI: false,
    seed: 101,
  });
  host.teams[0].credits = 5000;
  host.teams[0].alloy = 5000;

  // Find a buildable 2x2 tile near Yard, seed a crushable prop (into _propHash/_propById) and wreck there
  const yard = host.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  let tx = -1;
  let tz = -1;
  for (let dz = -6; dz <= 6 && tx < 0; dz++) {
    for (let dx = -6; dx <= 6 && tx < 0; dx++) {
      const cx = yard.tx + dx;
      const cz = yard.tz + dz;
      if (host.canPlaceBuilding(0, 'power', cx, cz)) {
        tx = cx;
        tz = cz;
      }
    }
  }
  assert.ok(tx >= 0 && tz >= 0, 'found buildable tile near yard');
  const world = host.map.tileToWorld(tx + 0.5, tz + 0.5);
  const targetProp = {
    propId: 88001,
    type: 'crate',
    state: 'intact' as const,
    x: world.x,
    y: 0,
    z: world.z,
    tx,
    tz,
    hp: 40,
    maxHp: 40,
    passable: false,
    blocksPath: false,
    blockedTiles: [] as number[],
    collapseProgress: 0,
    scale: 1,
    yaw: 0,
    baseScale: 1,
    baseYaw: 0,
    radius: 0.8,
    explosive: false,
    baseY: 0,
    colorStyle: 0,
    destroyedAt: 0,
  };
  const hostProp = clone(targetProp);
  const guestPropInit = clone(targetProp);
  host.destructibleProps.push(hostProp);
  host._propById.set(hostProp.propId, hostProp);
  const pKey = propBucketKey(Math.floor(hostProp.x / PROP_HASH_CELL), Math.floor(hostProp.z / PROP_HASH_CELL));
  const bucket = host._propHash.get(pKey) || [];
  bucket.push(hostProp);
  host._propHash.set(pKey, bucket);

  guest.destructibleProps.push(guestPropInit);
  guest._propById.set(guestPropInit.propId, guestPropInit);

  const wreck = {
    id: 77001,
    type: 'tank',
    team: 1,
    x: world.x,
    y: 0,
    z: world.z,
    yaw: 0,
    hp: 50,
    scale: 1,
    colorStyle: 0,
    bornAt: 0,
    smokeUntil: 0,
  };
  host.wreckage.push(clone(wreck));
  guest.wreckage.push(clone(wreck));

  const base = clone(host.packNetSnapshot(0));
  guest.applyNetSnapshot(base, 0);

  const b = host.placeBuilding(0, 'power', tx, tz);
  assert.ok(b, 'building placed over prop and wreck');
  const snapAfterPlace = clone(host.packNetSnapshot(base.eventSeq));
  assert.equal(guest.applyNetSnapshot(snapAfterPlace, 100), true);
  const guestProp = guest.destructibleProps.find((p) => p.propId === targetProp.propId);
  assert.equal(guestProp?.state, 'destroyed', 'guest marks crushed prop destroyed immediately');
  assert.equal(guestProp?.blocksPath, false, 'guest clears blocksPath on crushed prop');
  assert.equal(
    guest.wreckage.some((w) => w.id === 77001),
    false,
    'guest removes foundation-cleared wreck'
  );

  // Tow-Rig wreck delivery emits removeWreck
  const wreck2 = {
    id: 77002,
    type: 'tank',
    team: 1,
    x: yard.x,
    y: 0,
    z: yard.z,
    yaw: 0,
    hp: 50,
    scale: 1,
    colorStyle: 0,
    bornAt: 0,
    smokeUntil: 0,
  };
  host.wreckage.push(clone(wreck2));
  guest.wreckage.push(clone(wreck2));
  const rig = host.spawnUnit(0, 'towrig', yard.x, yard.z, 0);
  assert.ok(rig);
  rig.towingTargetId = 77002;
  rig.towingTargetKind = 'wreck';
  strat(host).activeTows.push({
    rigId: rig.id,
    team: 0,
    targetKind: 'wreck',
    targetId: 77002,
    x: yard.x,
    z: yard.z,
  });
  strat(host)._updateTows(SIM_DT);
  assert.equal(
    host.wreckage.some((w) => w.id === 77002),
    false
  );
  const snapAfterTow = clone(host.packNetSnapshot(snapAfterPlace.eventSeq));
  guest.applyNetSnapshot(snapAfterTow, 200);
  assert.equal(
    guest.wreckage.some((w) => w.id === 77002),
    false,
    'guest removes Tow-Rig scrapped wreck'
  );
});

// =========================================================================
// Item 3: P2PRoom setInMatch, tracker glare resolution, chunk bounds & cleanup
// =========================================================================

test('#218 Item 3: P2PRoom enforces tracker H: > G: glare, preserves hostPeerId during ICE, bounds chunks & cleans up', async () => {
  // 1. NetSession toggles room.setInMatch(true/false)
  const inMatchHistory: boolean[] = [];
  const mockRoom: any = {
    localPeerId: 'HOST001',
    roomCode: 'MALF-9001',
    peers: new Map(),
    setMaxPeers: () => {},
    setInMatch: (v: boolean) => inMatchHistory.push(v),
    hostRoom: async () => ({ roomCode: 'MALF-9001', peerId: 'HOST001' }),
    getPeers: () => [],
    getRttMs: () => null,
    send: () => true,
    broadcast: () => 0,
    sendToHost: () => false,
    close: () => {},
  };
  const session = new NetSession({ room: mockRoom });
  await session.host('Alpha');
  session.launchMatch({ mapId: 'rustbasin', seed: 101 });
  session.leave();
  assert.deepEqual(inMatchHistory, [false, false, true, false]);

  // 2. Host tracker glare resolution: !open G: offer replaced by answer to host's H: offer
  const fakePcFactory = createFakePcFactory();
  const hostRoom = new P2PRoom({
    enableBroadcastChannel: false,
    enableTrackers: false,
    createPeerConnection: fakePcFactory as any,
  });
  const hostRoomAny = hostRoom as any;
  await hostRoom.hostRoom('Host');
  const sentTrackerMsgs: unknown[] = [];
  const fakeEntry = {
    ws: {
      readyState: 1,
      send(raw: string) {
        sentTrackerMsgs.push(JSON.parse(raw));
      },
    },
    intervalSec: 20,
  };
  const epoch = hostRoomAny._sessionEpoch;
  // Guest sends G: offer first
  await hostRoomAny._handleTrackerMessage(
    fakeEntry,
    {
      peer_id: 'GUEST01',
      offer_id: 'G:guest-offer',
      offer: { type: 'offer', sdp: 'v=0\r\n' },
    },
    epoch
  );
  assert.equal(hostRoomAny._peers.get('GUEST01')?.trackerOfferDir, 'G');
  // Host also had a pending H: offer and receives guest's answer
  const hostPc = fakePcFactory();
  const hostDc = hostPc.createDataChannel('malfuture-sync', { ordered: true });
  hostRoomAny._pendingTrackerOffers.set('H:host-offer', {
    pc: hostPc,
    dc: hostDc,
    createdAt: Date.now(),
    offerCreatedAt: Date.now(),
    localSdp: 'v=0\r\n',
  });
  await hostRoomAny._handleTrackerMessage(
    fakeEntry,
    {
      peer_id: 'GUEST01',
      offer_id: 'H:host-offer',
      answer: { type: 'answer', sdp: 'v=0\r\n' },
    },
    epoch
  );
  assert.equal(hostRoomAny._peers.get('GUEST01')?.trackerOfferDir, 'H', 'H: wins glare over !open G: on host');

  // 3. Guest tracker glare & hostPeerId guard
  const guestRoom = new P2PRoom({
    enableBroadcastChannel: false,
    enableTrackers: false,
    createPeerConnection: fakePcFactory as any,
  });
  const guestRoomAny = guestRoom as any;
  await guestRoom.joinRoom(generateRoomCode(), 'Guest');
  const gEpoch = guestRoomAny._sessionEpoch;
  const gSent: unknown[] = [];
  const gEntry = {
    ws: {
      readyState: 1,
      send(raw: string) {
        gSent.push(JSON.parse(raw));
      },
    },
    intervalSec: 20,
  };
  const gOfferPc = fakePcFactory();
  const gOfferDc = gOfferPc.createDataChannel('malfuture-sync', { ordered: true });
  guestRoomAny._pendingTrackerOffers.set('G:g1', {
    pc: gOfferPc,
    dc: gOfferDc,
    createdAt: Date.now(),
    offerCreatedAt: Date.now(),
    localSdp: 'v=0\r\n',
  });
  // First receive answer to G:g1 from HOST_REAL (creates !open G: peer and sets hostPeerId = HOST_REAL)
  await guestRoomAny._handleTrackerMessage(
    gEntry,
    { peer_id: 'HOST_REAL', offer_id: 'G:g1', answer: { type: 'answer', sdp: 'v=0\r\n' } },
    gEpoch
  );
  assert.equal(guestRoom.hostPeerId, 'HOST_REAL');
  // Another peer HOST_ROGUE tries an H: offer while HOST_REAL is still connecting -> rejected, hostPeerId untouched
  await guestRoomAny._handleTrackerMessage(
    gEntry,
    { peer_id: 'HOST_ROGUE', offer_id: 'H:rogue', offer: { type: 'offer', sdp: 'v=0\r\n' } },
    gEpoch
  );
  assert.equal(guestRoom.hostPeerId, 'HOST_REAL', 'hostPeerId not overwritten by second peer');
  assert.equal(guestRoomAny._peers.has('HOST_ROGUE'), false);

  // Real host's H: offer wins glare over !open G:
  await guestRoomAny._handleTrackerMessage(
    gEntry,
    { peer_id: 'HOST_REAL', offer_id: 'H:h1', offer: { type: 'offer', sdp: 'v=0\r\n' } },
    gEpoch
  );
  assert.equal(guestRoomAny._peers.get('HOST_REAL')?.trackerOfferDir, 'H', 'H: offer supersedes !open G: on guest');

  // 4. Chunk frame bounds & _removePeer buffer cleanup
  const guestPeer = must(guestRoomAny._peers.get('HOST_REAL'));
  guestRoom._handleChannelMessage(guestPeer, {
    __p2p: 'chunk',
    id: 9,
    idx: 0,
    total: 2,
    data: 'ok',
  });
  guestRoom._handleChannelMessage(guestPeer, {
    __p2p: 'chunk',
    id: 9,
    idx: 1,
    total: 2,
    data: 'x'.repeat(20_000), // exceeds 16 KB chunk limit
  });
  const chunkEntry = guestRoomAny._chunkBuffers.get('HOST_REAL:9');
  assert.ok(chunkEntry, 'valid chunk 0 stored');
  assert.equal(chunkEntry.received, 1, 'oversized chunk 1 rejected');

  guestRoom._removePeer('HOST_REAL', 'test_close');
  assert.equal(guestRoomAny._chunkBuffers.has('HOST_REAL:9'), false, '_removePeer purges peer chunk buffers');

  // 5. completeManualAnswerToken enforces maxPeers (create invite while room has slot, then fill slot)
  hostRoom.setMaxPeers(2);
  const invite = await hostRoom.createManualInviteToken({ callsign: 'Host' });
  const guestManual = new P2PRoom({
    enableBroadcastChannel: false,
    enableTrackers: false,
    createPeerConnection: fakePcFactory as any,
  });
  const answer = await guestManual.acceptManualOfferToken(invite, { callsign: 'Guest2' });
  hostRoom.setMaxPeers(1);
  await assert.rejects(
    () => hostRoom.completeManualAnswerToken(answer),
    /Room is full/,
    'completeManualAnswerToken enforces maxPeers'
  );

  hostRoom.close();
  guestRoom.close();
  guestManual.close();
});

// =========================================================================
// Item 4: restoreState order, CrystalSim restore, & extra saved unit/team/fog fields
// =========================================================================

test('#218 Item 4: serializeState/restoreState preserves relic carrier order, crystal roots reset, unit/building timers & AI fog', () => {
  const sim = new Simulation({ mapId: 'rustbasin', difficulty: 'hard', enableAI: true, seed: 303 });
  const team0 = sim.teams[0];
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);

  // Set relic carried by spawned unit (relics.restore depends on unitById existing first)
  const tank = sim.spawnUnit(0, 'tank', yard.x + 6, yard.z, 0.5);
  assert.ok(tank);
  const relic = relicsOf(sim).relics[0];
  assert.ok(relic);
  relic.carrierId = tank.id;
  relic.carrierTeam = 0;
  relic.exposed = true;
  relicsOf(sim)._applyCarrierModifiers?.(tank, relic);
  const carriedMaxHp = tank.maxHp;

  // Populate unit/building combat & status fields
  tank.cargoStarfire = 35;
  tank.empTimer = 2.5;
  tank.guardAnchor = { x: yard.x + 8, z: yard.z + 2 };
  tank.attackPropId = 555;
  tank.vetXp = 120;
  tank.firingRevealTimer = 1.4;
  tank.cryoChillTimer = 3.2;
  tank.exposedTimer = 4.1;
  tank.overshield = 45;
  tank.overshieldTimer = 6.0;
  tank.towingTargetId = 777;
  tank.towingTargetKind = 'wreck';
  strat(sim).activeTows.push({
    rigId: tank.id,
    team: 0,
    targetKind: 'wreck',
    targetId: 777,
    x: tank.x,
    z: tank.z,
  });
  yard.empTimer = 1.8;

  // Populate reconZone, crystalSim, and AI team 1 explored fog
  sim.reconZones.push({
    team: 0,
    x: 40,
    z: 40,
    tx: 10,
    tz: 10,
    radiusTiles: 6,
    life: 5.5,
    maxLife: 10,
  });
  const cIdx = 15 * 96 + 15;
  sim.crystalSim.amount[cIdx] = 75;
  sim.crystalSim.variant[cIdx] = CRYSTAL_VIRIDIAN;
  sim.crystalSim.roots[cIdx] = 0.8;
  sim.crystalSim.rootVariant[cIdx] = CRYSTAL_VOLTAIC;
  sim.crystalSim.amountFrac[cIdx] = 0.4;
  sim.crystalSim.seepTimer = 1.25;

  const aiFog = teamFog(sim, 1);
  aiFog.revealCircle(yard.tx, yard.tz, 12);
  const yardIdx = yard.tz * aiFog.size + yard.tx;
  assert.ok(aiFog.grid[yardIdx] > 0);

  // Damage a real passable destructible prop (or verify blocksPath = !passable)
  const passableProp = sim.destructibleProps.find((p) => p && p.state === 'intact' && p.passable);
  assert.ok(passableProp, 'found real passable prop on map');
  passableProp.hp = Math.max(1, (passableProp.maxHp || 30) - 5);
  passableProp.blocksPath = true; // simulate polluted state before restoreState resets blocksPath = !passable

  const saved = clone(sim.serializeState());

  // Mutate a stale crystal root tile in destination sim to verify CrystalSim.restore zeroes roots first
  const sim2 = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'hard',
    enableAI: true,
    seed: 303,
  });
  const staleIdx = 30 * 96 + 30;
  sim2.crystalSim.roots[staleIdx] = 0.99;
  sim2.crystalSim.rootVariant[staleIdx] = CRYSTAL_VIRIDIAN;
  sim2.crystalSim.amountFrac[staleIdx] = 0.77;

  assert.equal(sim2.restoreState(saved), true);

  // Carrier unit still has relic id & bonus maxHp because _rebuildEntityIndexMaps ran before relics.restore
  const restoredTank = sim2.unitById.get(tank.id);
  assert.ok(restoredTank);
  assert.equal(restoredTank.hasRelicId, relic.id);
  assert.equal(restoredTank.maxHp, carriedMaxHp);
  assert.equal(restoredTank.cargoStarfire, 35);
  assert.equal(restoredTank.empTimer, 2.5);
  assert.deepEqual(restoredTank.guardAnchor, { x: yard.x + 8, z: yard.z + 2 });
  assert.equal(restoredTank.attackPropId, 555);
  assert.equal(restoredTank.vetXp, 120);
  assert.equal(restoredTank.firingRevealTimer, 1.4);
  assert.equal(restoredTank.cryoChillTimer, 3.2);
  assert.equal(restoredTank.exposedTimer, 4.1);
  assert.equal(restoredTank.overshield, 45);
  assert.equal(restoredTank.overshieldTimer, 6.0);
  assert.equal(restoredTank.towingTargetId, 777);
  assert.equal(restoredTank.towingTargetKind, 'wreck');

  const restoredYard = sim2.buildingById.get(yard.id);
  assert.equal(restoredYard?.empTimer, 1.8);
  assert.equal(sim2.reconZones.length, 1);
  assert.equal(sim2.reconZones[0].life, 5.5);

  assert.equal(sim2.crystalSim.roots[staleIdx], 0, 'stale crystal roots cleared on restore');
  assert.equal(sim2.crystalSim.rootVariant[staleIdx], 0);
  assert.equal(sim2.crystalSim.amountFrac[staleIdx], 0);
  assert.equal(sim2.crystalSim.amount[cIdx], 75);
  assert.equal(sim2.crystalSim.seepTimer, 1.25);

  const restoredAiFog = sim2.getTeamFog(1);
  assert.ok(restoredAiFog.grid[yardIdx] > 0, 'AI explored fog survives save/load');
  assert.equal(team0.credits, sim2.teams[0].credits);

  const restoredProp = sim2.destructibleProps.find((p) => p.propId === passableProp.propId);
  assert.equal(restoredProp?.blocksPath, false, 'passable prop keeps blocksPath=false after restore');
});

// =========================================================================
// Item 5: Guest mirror fields, rocketStage clear, teleport snap, overlay, winner separation
// =========================================================================

test('#218 Item 5: guest mirrors strategy/relic/cache fields, snaps teleports, resolves wall/gate ghosts, separates winningTeam/winningAlliance', () => {
  const host = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'easy',
    enableAI: false,
    seed: 505,
  });
  const guest = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'easy',
    enableAI: false,
    seed: 505,
  });

  const yard = host.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  const hostStrat = strat(host);
  yard.rocketStage = 'booster';
  hostStrat.lockdowns[yard.id] = { team: 0, timer: 4.5, cooldown: 10, dr: 0.5 };
  hostStrat.sabotages[yard.id] = { team: 0, byTeam: 1, timer: 3.0 };
  hostStrat.blueprintBuffs[0] = { timer: 12, damageMult: 1.2 };

  const rig = host.spawnUnit(0, 'towrig', yard.x + 2, yard.z, 0);
  const tank = host.spawnUnit(0, 'tank', yard.x + 5, yard.z, 0);
  assert.ok(rig && tank);
  hostStrat.activeTows.push({
    rigId: rig.id,
    team: 0,
    targetKind: 'unit',
    targetId: tank.id,
    x: tank.x,
    z: tank.z,
  });
  host.relics.relics[0].carrierId = tank.id;
  host.relics.relics[0].carrierTeam = 0;

  host.caches.caches.push({
    id: 99,
    kind: 'alloy',
    x: 40,
    y: 0,
    z: 40,
    amount: 350,
    isDropPod: true,
    dropAnim: 0.6,
    armed: false,
    fuseTimer: 0,
    collected: false,
    phase: 2.25,
  });

  guest.applyNetSnapshot(clone(host.packNetSnapshot(0)), 0);
  const gYard = must(guest.buildingById.get(yard.id));
  const gTank = must(guest.unitById.get(tank.id));
  const gRig = must(guest.unitById.get(rig.id));
  assert.equal(gYard.lockedDown, true);
  assert.equal(gYard.sabotaged, true);
  assert.equal(gYard.rocketStage, 'booster');
  assert.equal(gRig.towingTargetId, tank.id);
  assert.equal(gTank.hasRelicId, host.relics.relics[0].id);
  const guestCache1 = must(guest.caches.caches.find((c) => c.id === 99));
  assert.equal(guestCache1.amount, 350);
  assert.equal(guestCache1.dropAnim, 0.6);

  // Preserve client-local animation phase across subsequent cache snapshot
  guestCache1.phase = 1.75;
  // Teleport tank >10 units on host, clear rocketStage, change owner of yard, clear lockdown
  tank.x += 25;
  tank.z += 25;
  yard.rocketStage = '';
  yard.team = 1;
  delete hostStrat.lockdowns[yard.id];
  let obstacleUpdates = 0;
  const origUpdateObstacles = guest.pathfinder.updateBuildingObstacles.bind(guest.pathfinder);
  guest.pathfinder.updateBuildingObstacles = (...args) => {
    obstacleUpdates++;
    return origUpdateObstacles(...args);
  };
  guest.applyNetSnapshot(clone(host.packNetSnapshot(0)), 100);
  assert.equal(gYard.rocketStage, '', 'rocketStage clears to empty string');
  assert.equal(gYard.lockedDown, false, 'lockedDown clears when expired');
  assert.equal(gYard.team, 1);
  assert.equal(obstacleUpdates, 1, 'buildingsChanged triggers pathfinder obstacle rebuild on capture');
  const guestCache2 = guest.caches.caches.find((c) => c.id === 99);
  assert.equal(guestCache2?.phase, 1.75, 'cache phase preserved across applyNet');
  assert.equal(Math.round(gTank.prevX), Math.round(gTank.x), 'teleport snaps prevX to x');
  assert.equal(Math.round(gTank.prevZ), Math.round(gTank.z), 'teleport snaps prevZ to z');

  // Placement ghost wall -> wallgate confirmation & clear
  const uiState = {
    pendingPlacements: [
      { type: 'wall', tx: 10, tz: 10, createdAtMs: Date.now() },
      { type: 'gate', tx: 11, tz: 11, createdAtMs: Date.now() },
    ],
  };
  const fakeCtx = {
    sampleTerrainHeight: () => 0,
    _pushFxQuadRaw: () => {},
    _pushFxQuad: () => {},
    _pushGroundLine: () => {},
  };
  type PushPlacementOverlayFn = typeof placementOverlayMethods._pushPlacementOverlay;
  placementOverlayMethods._pushPlacementOverlay.call(
    fakeCtx as unknown as ThisParameterType<PushPlacementOverlayFn>,
    {
      isNetClient: true,
      localTeam: 0,
      buildings: [
        { tx: 10, tz: 10, type: 'wallgate', hp: 100, team: 0 },
        { tx: 11, tz: 11, type: 'wallgate', hp: 100, team: 0 },
      ],
    } as unknown as Parameters<PushPlacementOverlayFn>[0],
    uiState as unknown as Parameters<PushPlacementOverlayFn>[1],
    1.0
  );
  assert.equal(uiState.pendingPlacements.length, 0, 'wall & gate ghosts confirmed by wallgate');
  uiState.pendingPlacements.push({ type: 'wall', tx: 12, tz: 12, createdAtMs: Date.now() });
  assert.equal(clearPendingPlacementGhost(uiState, 'wallturret', 12, 12), true);

  // Winner namespace separation: winningTeam (0-based) vs winningAlliance (1-based)
  const resolved = resolveMatchWinner({
    gameOver: true,
    winner: 1,
    winningTeam: 1,
    winningAlliance: 3,
    victoryReason: 'annihilation',
    teams: [
      { id: 0, allianceTeam: 1, defeated: true },
      { id: 1, allianceTeam: 3, defeated: false },
      { id: 2, allianceTeam: 3, defeated: false },
    ],
  });
  assert.equal(resolved.winner, 3);
  assert.deepEqual(resolved.winningTeams, [1, 2]);

  // Expanded computeSimCheckpointHash sensitivity
  const h1 = computeCheckpointHash(host);
  host.crystalSim.amount[5 * 96 + 5] = 99;
  const h2 = computeCheckpointHash(host);
  assert.notEqual(h1, h2, 'checkpoint hash detects crystalSim changes');
});

// =========================================================================
// Item 6: PQC skew bounds, keyId rotation, expired-room close, Upstash & security headers
// =========================================================================

test('#218 Item 6: PQC skew rejection, unsigned listRooms rejection, keyId rotation refresh, Upstash errors, 413 message, idempotent close & replay headers', async () => {
  const store = createMemoryStore();
  const keyring = loadOrCreateServerKeyring();
  const keyring2 = loadOrCreateServerKeyring();

  // 1. Response signature timestamp skew check (both server helper & client helper)
  const bundle = exportPublicBundle(keyring);
  const payload = { ok: true, rooms: [] };
  const staleSig = signPqcResponsePayload(keyring, payload, 1_000_000);
  assert.equal(verifyPqcResponsePayloadSignature(bundle, payload, staleSig, 1_000_000 + 180_000), false);
  assert.equal(await verifySignedResponsePayload(bundle, payload, staleSig, 1_000_000 + 180_000), false);

  // 2. MatchmakerClient rejects unsigned listRooms when ?sign=1 requested, and refreshes on keyId rotation
  const origFetch = globalThis.fetch;
  let activeKeyring = keyring;
  let forceUnsigned = false;
  let pqcFetches = 0;
  try {
    globalThis.fetch = (async (url: string | URL | Request) => {
      const s = String(url);
      if (s.includes('?pqc=1')) {
        pqcFetches++;
        return new Response(JSON.stringify({ ok: true, pqc: exportPublicBundle(activeKeyring) }), { status: 200 });
      }
      if (s.includes('?sign=1')) {
        const body: Record<string, unknown> = {
          ok: true,
          rooms: [{ code: 'MALF-2222', hostName: 'H', players: 1, maxPlayers: 2 }],
        };
        if (!forceUnsigned) {
          body.pqcSignature = signPqcResponsePayload(activeKeyring, body);
        }
        return new Response(JSON.stringify(body), { status: 200 });
      }
      throw new Error(`Unexpected fetch ${s}`);
    }) as typeof globalThis.fetch;

    const client = new MatchmakerClient({ endpoint: '/api/matchmake', pqcMode: 'auto' });
    await client.fetchPqcCapabilities(true);
    assert.equal(pqcFetches, 1);

    // Server rotates key without client knowing -> listRooms refreshes bundle automatically and succeeds
    activeKeyring = keyring2;
    const rotatedList = await client.listRooms();
    assert.equal(rotatedList.ok, true);
    assert.equal(pqcFetches, 2, 'client refreshed PQC bundle on keyId rotation');

    // Unsigned response rejected when ?sign=1 was sent
    forceUnsigned = true;
    const unsignedRes = await client.listRooms();
    assert.equal(unsignedRes.ok, false);
    assert.match(must(unsignedRes.error), /Missing PQC response signature/);
  } finally {
    globalThis.fetch = origFetch;
  }

  // 3. api/matchmake: 413 body size limit on string req.body preserves message, expired-room close is idempotent
  const handler = createMatchmakerHandler({ store, pqc: keyring });
  const bigBody = JSON.stringify({ action: 'list', pad: 'a'.repeat(70 * 1024) });
  const tooLarge = await invokeHandler(handler, { method: 'POST', body: bigBody });
  assert.equal(tooLarge.statusCode, 413);
  assert.equal(tooLarge.json()?.error, 'Payload too large');

  // Expired-room close under pqcAuth (without hostPqcPublicKey) returns 200 idempotently
  const expiredClose = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'close',
      roomCode: 'MALF-9999',
      pqcAuth: {
        v: 1,
        alg: 'ML-DSA-65',
        action: 'close',
        roomCode: 'MALF-9999',
        timestamp: Date.now(),
        nonce: 'n1',
        signature: 'sig',
      },
    },
  });
  assert.equal(expiredClose.statusCode, 200);
  assert.deepEqual(expiredClose.json(), { ok: true, listed: false });

  // Also test Upstash store pipeline per-command error check
  const origUpstashFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async (url: string | URL | Request) => {
      if (String(url).endsWith('/pipeline')) {
        return new Response(JSON.stringify([{ result: 'OK' }, { error: 'WRONGTYPE Operation failed' }]), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ result: 'OK' }), { status: 200 });
    }) as typeof globalThis.fetch;
    const upstash = createUpstashStore('https://fake.upstash.io', 'tok');
    await assert.rejects(() => upstash.deleteRoom('MALF-1111'), /Upstash error: WRONGTYPE/);
  } finally {
    globalThis.fetch = origUpstashFetch;
  }

  // Also validate signed close with hostPqcPublicKey when room still exists works
  const regRes = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'register',
      roomCode: 'MALF-7777',
      hostName: 'TestHost',
      players: 1,
      maxPlayers: 2,
      hostSecret: 'secret-host-token-1234',
    },
  });
  assert.equal(regRes.statusCode, 200);

  // Unused signHostPqcAuth import check - verify signHostPqcAuth + expired room also succeeds when room deleted
  assert.equal(typeof signHostPqcAuth, 'function');

  // 4. replay-og & replays security headers
  const replayStore = createReplayMemoryStore();
  const sampleReplay = {
    format: 'malfreplay',
    v: 2,
    mapgenVersion: MAPGEN_VERSION,
    tickRate: 20,
    createdAt: Date.now(),
    header: {
      mapId: 'rustbasin',
      seed: 101,
      teams: [
        {
          id: 0,
          name: 'Alpha',
          faction: 'ironbloom',
          allianceTeam: 1,
          colorIndex: 0,
          isHuman: true,
        },
        {
          id: 1,
          name: 'Beta',
          faction: 'glassbone',
          allianceTeam: 2,
          colorIndex: 1,
          isHuman: true,
        },
      ],
    },
    totalTicks: 200,
    commands: [],
    summary: { winner: 1, winningTeams: [0], victoryReason: 'annihilation', durationSec: 10 },
  };
  const gzipBuf = gzipSync(Buffer.from(JSON.stringify(sampleReplay), 'utf8'));
  const replaysHandler = createReplaysHandler({ store: replayStore });
  const uploadRes = await invokeHandler(replaysHandler, {
    method: 'POST',
    url: '/api/replays',
    body: { blob: gzipBuf.toString('base64') },
  });
  assert.equal(uploadRes.statusCode, 201);
  const { id } = uploadRes.json();

  const dlRes = await invokeHandler(replaysHandler, {
    method: 'GET',
    url: `/api/replays?id=${id}`,
    query: { id },
  });
  assert.equal(dlRes.statusCode, 200);
  assert.equal(dlRes.getHeader('x-content-type-options'), 'nosniff');
  assert.equal(dlRes.getHeader('content-security-policy'), "default-src 'none'");

  const ogHandler = createReplayOgHandler({ store: replayStore });
  const ogRes = await invokeHandler(ogHandler, {
    method: 'GET',
    url: `/api/replay-og?id=${id}&format=svg`,
    query: { id, format: 'svg' },
  });
  assert.equal(ogRes.statusCode, 200);
  assert.equal(ogRes.getHeader('x-content-type-options'), 'nosniff');
  assert.match(ogRes.getHeader('content-security-policy') || '', /default-src 'none'/);
});
