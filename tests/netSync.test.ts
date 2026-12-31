import { appSource } from './appSource.js';
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE, SeededRNG } from '../src/engine/math.js';
import { SIM_DT, BUILDINGS, BASE_ALLOY_STORAGE, MAP_CATALOG, UNITS } from '../src/game/config.js';
import { MAPGEN_VERSION, deriveStablePropId, generateMap, resolveMapSeed } from '../src/game/mapGen.js';
import { MAP_SEEDS, resolveSkirmishSeed } from '../src/game/map/constants.js';
import { DialogsController } from '../src/ui/dialogs.js';
import { populateRichProps } from '../src/game/map/urbanProps.js';
import {
  NetSession,
  P2PRoom,
  generateRoomCode,
  normalizeRoomCode,
  isValidRoomCode,
  encodeManualToken,
  decodeManualToken,
  SUPPORTED_COMMAND_LIST,
  MAX_REPLAY_TRANSFER_CHUNKS,
  REPLAY_CHUNK_B64_SIZE,
  replayTransferChunkCount,
  replayFitsGuestTransfer,
  type NetMatchStartPayload,
  type NetSessionOptions,
} from '../src/net/netSync.js';
import { SNAPSHOT_BACKPRESSURE_BYTES, REPLAY_BACKPRESSURE_BYTES, CHANNEL_MAX_BUFFERED_BYTES } from '../src/net/p2p.js';
import { handOffSlotToAi, handBackSlotToHuman } from '../src/game/replaySession.js';
import { CRYSTAL_VOLTAIC } from '../src/game/crystalSim.js';
import { HudV2, HUD2_LENSES } from '../src/ui/hudV2.js';
import { placementOverlayMethods, clearPendingPlacementGhost } from '../src/engine/render/placementOverlay.js';
import { FogOfWar, FOG_UNEXPLORED, FOG_EXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import {
  Simulation,
  validateSavedMatchPayload,
  validateSavedSnapshot,
  type SimulationSlot,
} from '../src/game/simulation.js';
import { ReplayManager, resolveMatchWinner } from '../src/game/replayManager.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import {
  pushOptimisticQueueEntry,
  dropOptimisticQueueEntry,
  isOptimisticQueueEntry,
} from '../src/game/sim/netSnapshotApply.js';
import type { FactionId } from '../src/game/types.js';
import { commandFailureText } from '../src/net/webmcp.js';
import {
  asSimLike,
  cachesOf,
  createDirectHostGuestLobby,
  createThreeWayHexSim,
  disastersOf,
  fogOf,
  hazardsOf,
  must,
  placeNearAnchor,
  relicsOf,
  strat,
  worldMech,
  type FakeDirectRoom,
} from './simBatchHelpers.js';

type ChatMessagePayload = Parameters<NonNullable<NetSessionOptions['onChat']>>[0];
type MatchStartPayload = NetMatchStartPayload;
type NetSnapshot = ReturnType<Simulation['packNetSnapshot']> & { delta?: boolean };
type NetSnapshotDelta = NetSnapshot & {
  baseNetSeq?: number;
  removedUnits?: number[];
  removedBuildings?: number[];
  units: Array<unknown[]>;
  buildings: Array<unknown[]>;
  scrapFields: Array<unknown[]>;
  salvageNodes: Array<unknown[]>;
};
type OptQueueEntry = ReturnType<typeof pushOptimisticQueueEntry>;

interface TestRoom extends Omit<FakeDirectRoom, 'getRttMs' | 'onPeerLeft'> {
  roomCode?: string;
  isHost?: boolean;
  lobbyConfig?: unknown;
  getRttMs: () => number | null;
  sendSerialized?: (peerId: string, frame: string, opts?: unknown) => boolean;
  broadcastSerialized?: (frame: string, excludePeerId?: string | null, opts?: unknown) => number;
  hostRoom?: () => Promise<{ roomCode: string; peerId: string }>;
  setMaxPeers?: (n: number) => void;
  setInMatch?: (inMatch: boolean, guestSeats?: number) => void;
  disconnectPeer?: (pid: string, reason?: string) => boolean;
  getPeerBufferedAmount?: (pid: string) => number;
  isPeerBackpressured?: (pid: string, threshold?: number) => boolean;
  onPeerLeft?: (peerId: string, reason?: string) => void;
  onPeerResumed?: (peerId: string) => void;
}

function makeFakeRoom(localPeerId: string, overrides: Partial<TestRoom> = {}): TestRoom {
  const peers = overrides.peers ?? new Map<string, { peerId: string; callsign: string }>();
  return {
    localPeerId,
    peers,
    getPeers: () => [...peers.values()],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 10,
    close() {},
    send() {},
    broadcast() {
      return 0;
    },
    sendToHost: () => false,
    ...overrides,
  };
}

function createInMatchHostNet(room: TestRoom, hostSim: Simulation): NetSession {
  const host = new NetSession({ room: asRoomOption(room), callsign: 'Host' });
  host.role = 'host';
  host.inMatch = true;
  host.mapgenVersion = hostSim.map.mapgenVersion ?? MAPGEN_VERSION;
  return host;
}

function countJsonStringify<T>(fn: () => T): { result: T; calls: number } {
  const origStringify = JSON.stringify;
  let calls = 0;
  JSON.stringify = ((...args: unknown[]) => {
    calls++;
    return origStringify(args[0], args[1] as never, args[2] as never);
  }) as typeof JSON.stringify;
  try {
    return { result: fn(), calls };
  } finally {
    JSON.stringify = origStringify;
  }
}

function roomOf(net: NetSession): TestRoom {
  return net.room as unknown as TestRoom;
}

function asRoomOption(room: TestRoom): NetSessionOptions['room'] {
  return Object.assign(room, { isObserver: () => true }) as unknown as NetSessionOptions['room'];
}

function makeTwoHumanRustbasinPair(
  opts: {
    factions?: [FactionId, FactionId];
    colorIndices?: [number, number];
    enableAI?: boolean;
    applyInitialSnap?: boolean;
  } = {}
) {
  const [f0, f1] = opts.factions ?? ['ironbloom', 'chitin'];
  const [c0, c1] = opts.colorIndices ?? [0, 2];
  const enableAI = opts.enableAI ?? false;
  const slots: SimulationSlot[] = [
    { isHuman: true, faction: f0, difficulty: 'normal', allianceTeam: 1, colorIndex: c0 },
    { isHuman: true, faction: f1, difficulty: 'normal', allianceTeam: 2, colorIndex: c1 },
  ];
  const hostSim = new Simulation(generateMap('rustbasin'), {
    slots,
    localTeam: 0,
    isNetClient: false,
    enableAI,
  });
  const guestSim = new Simulation(generateMap('rustbasin'), {
    slots,
    localTeam: 1,
    isNetClient: true,
    enableAI,
  });
  if (opts.applyInitialSnap) {
    guestSim.applyNetSnapshot(hostSim.packNetSnapshot(0));
    guestSim.drainAudioEvents();
  }
  return { hostSim, guestSim, slots };
}

function createHostSeedSession(roomCode = 'MALF-SEED'): NetSession {
  const room = makeFakeRoom('host-1');
  const host = new NetSession({ room: asRoomOption(room), callsign: 'Host' });
  host.role = 'host';
  host.localTeam = 0;
  host.roomCode = roomCode;
  host._peerToSlot.set('host-1', 0);
  host.lobbyState = host._buildInitialLobbyState({ playerCount: 2 });
  return host;
}

function attachFakeP2PPeer(
  room: P2PRoom,
  peerId: string,
  dc: { readyState: string; bufferedAmount?: number; send: (s: string) => void; close: () => void },
  extra: Record<string, unknown> = {}
) {
  const peersMap = (room as unknown as { _peers: Map<string, Record<string, unknown>> })._peers;
  peersMap.set(peerId, {
    peerId,
    callsign: peerId.toUpperCase(),
    role: 'guest',
    open: true,
    dc,
    pc: null,
    ...extra,
  });
}

// 9. Fog of War Transitions
test('Fog of War transitions between 0=unexplored, 1=explored, 2=visible', () => {
  const fog = new FogOfWar(MAP_SIZE);
  const v0 = fog.version;
  const u = {
    id: 1,
    team: 0,
    type: 'scout',
    x: 20 * TILE_SIZE,
    z: 20 * TILE_SIZE,
    hp: 100,
    sight: 6,
  };
  fog.update([u] as unknown as Parameters<FogOfWar['update']>[0], [], 0);
  assert.equal(fog.version, v0 + 1, 'FogOfWar.version must increment on update');
  assert.equal(fog.getVisibility(20, 20), FOG_VISIBLE);
  assert.equal(fog.isWorldVisible(20 * TILE_SIZE + 0.5, 20 * TILE_SIZE + 0.5), true);
  assert.equal(fog.isWorldVisible(70 * TILE_SIZE, 70 * TILE_SIZE), false);
  assert.equal(fog.getVisibility(70, 70), FOG_UNEXPLORED);
  assert.equal(fog.isFootprintExplored(19, 19, 3, 3), true);
  assert.equal(fog.isFootprintExplored(68, 68, 3, 3), false);

  u.x = 60 * TILE_SIZE;
  u.z = 60 * TILE_SIZE;
  fog.update([u] as unknown as Parameters<FogOfWar['update']>[0], [], 0);
  assert.equal(fog.version, v0 + 2);
  assert.equal(fog.getVisibility(20, 20), FOG_EXPLORED);
  assert.equal(fog.isFootprintExplored(19, 19, 2, 2), true);
  assert.equal(fog.getVisibility(60, 60), FOG_VISIBLE);
  const texData = must(fog.texData);
  assert.equal(texData[(20 * MAP_SIZE + 20) * 4], 115);
  assert.equal(texData[(60 * MAP_SIZE + 60) * 4], 255);
  assert.equal(texData[(5 * MAP_SIZE + 5) * 4], 0);

  fog.reset();
  assert.equal(fog.version, v0 + 3, 'FogOfWar.version must increment on reset');
  assert.equal(fog.isFootprintExplored(19, 19, 2, 2), false);
});

// 12. Determinism & Loaded Harvester Destruction across Maps
test('Deterministic 20Hz simulation & loaded Harvester explosion', () => {
  const simA = new Simulation({ mapId: 'bridgehead', seed: 999, difficulty: 'normal' });
  const simB = new Simulation({ mapId: 'bridgehead', seed: 999, difficulty: 'normal' });
  for (let i = 0; i < 400; i++) {
    simA.step(SIM_DT);
    simB.step(SIM_DT);
  }
  assert.equal(simA.teams[0].credits, simB.teams[0].credits);
  assert.equal(simA.teams[1].credits, simB.teams[1].credits);
  assert.equal(simA.units.length, simB.units.length);
  for (let i = 0; i < simA.units.length; i++) {
    assert.equal(simA.units[i].x, simB.units[i].x);
    assert.equal(simA.units[i].z, simB.units[i].z);
    assert.equal(simA.units[i].hp, simB.units[i].hp);
  }

  const harv = must(simA.units.find((u) => u.team === 0 && u.type === 'harvester'));
  harv.cargo = 30;
  harv.cargoVariant = CRYSTAL_VOLTAIC;
  const raider = must(simA.spawnUnit(1, 'scout', harv.x + 1.5, harv.z));
  const raiderHp = raider.hp;
  simA.damageUnit(harv, 9999);
  simA.step(SIM_DT);
  assert.ok(raider.hp < raiderHp, 'Loaded harvester death must blast nearby units');
});

// ============================================================================
// ROUND 3 DEEP RTS SYSTEMS & MAP OVERHAUL VERIFICATION
// ============================================================================

// 34 (Test #36). Match serializeState() / restoreState() Round-Trip
test('Match serializeState() and restoreState() round-trip preserves buildings, units, credits, craters, destroyed props & rubble', () => {
  const simA = new Simulation({ mapId: 'rustbasin', enableAI: false });
  simA.teams[0].credits = 4321;
  const sw = simA.map.spawns[0];
  simA.placeBuilding(0, 'power', sw.tx - 4, sw.tz - 1, { free: true, instant: true });
  simA.spawnUnit(0, 'tank', sw.tx * TILE_SIZE - 4, sw.tz * TILE_SIZE);
  const prop = must(simA.destructibleProps.find((p) => p.state === 'intact' && (p.blockedTiles?.length ?? 0) > 0));
  simA.damageProp(prop, 99999);
  for (let i = 0; i < 35; i++) simA.step(SIM_DT);

  const snap = simA.serializeState();
  assert.equal(snap.v, 2);
  assert.equal(snap.mapgenVersion, MAPGEN_VERSION);
  const jsonStr = JSON.stringify(snap);
  assert.ok(jsonStr.length > 500 && jsonStr.length < 500_000, `Compact JSON snapshot (${jsonStr.length} bytes)`);

  const mapB = generateMap('rustbasin', simA.seed);
  const simB = new Simulation(mapB, { enableAI: false });
  assert.equal(simB.restoreState(JSON.parse(jsonStr)), true, 'restoreState must succeed');
  assert.equal(simB.tick, simA.tick);
  assert.equal(Math.floor(simB.teams[0].credits), Math.floor(simA.teams[0].credits));
  assert.equal(simB.buildings.length, simA.buildings.length, 'Restored building count must match');
  assert.equal(simB.units.length, simA.units.length, 'Restored unit count must match');
  assert.equal(simB.rubblePiles.length, simA.rubblePiles.length, 'Restored rubblePiles count must match');
  assert.ok(simB.craters.length > 0, 'Restored craters must be preserved');
  const restoredProp = simB.destructibleProps.find((p) => p.propId === prop.propId);
  assert.equal(restoredProp?.state, 'destroyed', 'Destroyed city building must stay destroyed after restore');
  assert.equal(simB.terrainFullDirty, true, 'restoreState must flag terrainFullDirty');
  assert.equal(simB.influenceDirty, true, 'restoreState must flag influenceDirty');
});

test('Save restore preserves positive fractional unit health and bounds invalid health', () => {
  const live = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const [wounded, dead] = live.units;
  wounded.hp = 0.65;
  dead.hp = 0;
  const save = JSON.parse(JSON.stringify(live.serializeState())) as {
    units: { id: number; hp: number; maxHp: number }[];
  };
  const [empty, over] = save.units.filter((u) => u.id !== wounded.id);
  empty.hp = 0;
  over.hp = over.maxHp + 1;
  const restored = new Simulation(generateMap('rustbasin', live.seed), { enableAI: false });
  assert.ok(restored.restoreState(save));
  assert.equal(restored.unitById.get(wounded.id)?.hp, wounded.hp);
  assert.ok(!restored.unitById.has(dead.id));
  assert.equal(restored.unitById.get(empty.id)?.hp, 1);
  assert.equal(restored.unitById.get(over.id)?.hp, over.maxHp);
});

// 36 (Test #38). P2P NetSession Helpers & Host <-> Guest Simulation Sync Round-Trip
test('P2P room codes/tokens and Host <-> Guest executeNetCommand, packNetSnapshot, applyNetSnapshot & localTeam round-trip', () => {
  const code = generateRoomCode();
  assert.equal(isValidRoomCode(code), true, `Generated room code must be valid: ${code}`);
  assert.equal(normalizeRoomCode(code.slice(5).toLowerCase()), code, '4-char lowercase normalizes to MALF-XXXX');
  assert.equal(
    normalizeRoomCode(`https://malfuture.com/?room=${code}`),
    code,
    'Full invite URL normalizes to MALF-XXXX'
  );
  assert.equal(
    normalizeRoomCode(`http://127.0.0.1:5173/?room=${code.toLowerCase()}&foo=1`),
    code,
    'Local invite URL with extra query params normalizes to MALF-XXXX'
  );
  const tok = encodeManualToken('MF-OFFER-', {
    id: 'o1',
    sdp: 'v=0',
    peerId: 'test',
    roomCode: code,
  });
  const dec = decodeManualToken(tok, 'MF-OFFER-');
  assert.equal(dec.peerId, 'test', 'Manual SDP token round-trips cleanly');

  const net = new NetSession();
  assert.equal(net.role, 'offline');
  assert.equal(net.localTeam, 0);

  const { hostSim, guestSim } = makeTwoHumanRustbasinPair({ enableAI: true });
  assert.equal(hostSim.aiControllers.length, 0, '2-human P2P match creates 0 AI controllers');
  assert.equal(guestSim.aiControllers.length, 0, 'Guest net client creates 0 AI controllers');
  assert.equal(guestSim.localTeam, 1);

  // Per-team independent orbital radar satellites & opening Fog of War privacy
  assert.ok(
    Array.isArray(hostSim.orbitalSats) && hostSim.orbitalSats.length === 2,
    'Host must initialize 2 independent orbitalSats'
  );
  assert.ok(
    Array.isArray(guestSim.orbitalSats) && guestSim.orbitalSats.length === 2,
    'Guest must initialize 2 independent orbitalSats'
  );
  const hostSat = must(hostSim.orbitalSat);
  const guestSat = must(guestSim.orbitalSat);
  const distSatStart = Math.hypot(hostSat.x - guestSat.x, hostSat.z - guestSat.z);
  assert.ok(
    distSatStart > 40,
    `Host and Guest orbitalSats must start at distinct base frontiers (dist=${distSatStart.toFixed(1)})`
  );

  const hYard0 = must(hostSim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  const hYard1 = must(hostSim.buildings.find((b) => b.team === 1 && b.type === 'yard'));
  assert.ok(
    Math.hypot(hostSat.x - hYard1.x, hostSat.z - hYard1.z) > 40,
    'Host orbitalSat must NOT start on top of Guest base'
  );
  assert.ok(
    Math.hypot(guestSat.x - hYard0.x, guestSat.z - hYard0.z) > 40,
    'Guest orbitalSat must NOT start on top of Host base'
  );
  assert.equal(
    fogOf(hostSim).isWorldVisible(hYard1.x, hYard1.z),
    false,
    'Host must NOT have live Fog vision of Guest yard at t=0'
  );
  assert.equal(
    fogOf(guestSim).isWorldVisible(hYard0.x, hYard0.z),
    false,
    'Guest must NOT have live Fog vision of Host yard at t=0'
  );

  // Guest commands Team 1 unit via Host executeNetCommand; cannot command Team 0 unit
  const p0Unit = must(hostSim.units.find((u) => u.team === 0 && u.type === 'droid'));
  const p1Unit = must(hostSim.units.find((u) => u.team === 1 && u.type === 'droid'));
  const p0StartX = p0Unit.x;
  const p1StartX = p1Unit.x;
  hostSim.executeNetCommand(1, 'move', {
    unitIds: [p0Unit.id, p1Unit.id],
    wx: p1Unit.x - 10,
    wz: p1Unit.z,
  });
  for (let i = 0; i < 15; i++) hostSim.step(SIM_DT);
  assert.ok(Math.abs(p0Unit.x - p0StartX) < 0.2, 'Team 1 net command must NOT move Team 0 unit');
  assert.ok(Math.hypot(p1Unit.x - p1StartX, 0) > 0.5, 'Team 1 net command MUST move Team 1 unit');

  // Host packs snapshot -> Guest applies & steps smoothly, keeping own localTeam orbitalSat distinct
  const snap = hostSim.packNetSnapshot(0);
  assert.ok(snap && snap.units.length >= 4 && snap.buildings.length >= 4);
  assert.ok(
    Array.isArray(snap.orbitalSats) && snap.orbitalSats.length === 2,
    'Snapshot must carry per-team orbitalSats'
  );
  guestSim.applyNetSnapshot(snap);
  for (let i = 0; i < 10; i++) guestSim.stepNetClient(SIM_DT);
  const guestP1 = guestSim.units.find((u) => u.id === p1Unit.id);
  assert.ok(
    guestP1 && Math.hypot(guestP1.x - p1Unit.x, guestP1.z - p1Unit.z) < 1.5,
    'Guest unit must sync & interpolate toward Host state'
  );
  const guestSatAfter = must(guestSim.orbitalSat);
  assert.ok(
    Math.hypot(guestSatAfter.x - hostSat.x, guestSatAfter.z - hostSat.z) > 40,
    'After snapshot sync, Guest orbitalSat must track Team 1 own satellite rather than Team 0'
  );
  assert.equal(
    fogOf(guestSim).isWorldVisible(hYard0.x, hYard0.z),
    false,
    'After snapshot sync, Guest must still NOT see Host yard'
  );

  // Mid-match Guest disconnect AI takeover
  hostSim.enableAIForTeam(1, 'normal');
  assert.equal(hostSim.aiControllers.length, 1, 'enableAIForTeam must attach AIController for disconnected guest');
});

// 54. Multiplayer Live Callsign Updates (Guest & Host) Sync Across Lobby & Chat
test('Joined multiplayer guest and host can update callsigns live without losing host guard on other peers', () => {
  const {
    hostSession: hostNet,
    guestSession: guestNet,
    peers,
  } = createDirectHostGuestLobby({
    hostCallsign: 'HostAlpha',
    guestCallsign: 'Commander',
    roomCode: 'MALF-TEST',
    lobbyConfig: { playerCount: 2 },
  });
  const hostLobby = must(hostNet.lobbyState);
  const guestLobby = must(guestNet.lobbyState);
  assert.equal(hostLobby.slots[1].name, 'Commander');
  assert.equal(guestLobby.slots[1].name, 'Commander');
  assert.equal(guestNet.localTeam, 1);

  // Guest changes callsign live in lobby after joining -> updates host, guest, and chat senderName
  assert.equal(guestNet.updateMySlot({ name: 'NovaVanguard' }), true);
  assert.equal(guestNet.callsign, 'NovaVanguard');
  assert.equal(hostLobby.slots[1].name, 'NovaVanguard');
  assert.equal(must(guestNet.lobbyState).slots[1].name, 'NovaVanguard');
  assert.equal(must(peers.get('guest-2')).callsign, 'NovaVanguard');

  let lastGuestChat: ChatMessagePayload | null = null;
  hostNet.onChat = (m) => {
    lastGuestChat = m;
  };
  guestNet.sendChat('ready to roll');
  assert.equal((lastGuestChat as ChatMessagePayload | null)?.senderName, 'NovaVanguard');

  // Host changes own callsign live -> updates host & broadcasts to guest
  assert.equal(hostNet.updateMySlot({ name: 'IronLead' }), true);
  assert.equal(hostNet.callsign, 'IronLead');
  assert.equal(hostLobby.slots[0].name, 'IronLead');
  assert.equal(must(guestNet.lobbyState).slots[0].name, 'IronLead');

  // Host updating another human slot directly must still NOT overwrite their callsign
  hostNet.updateHostSlot(1, { name: 'OverrideAttempt' });
  assert.equal(hostLobby.slots[1].name, 'NovaVanguard');
});

// 55. Construction Yard Unsellable, MCV Pack/Deploy Cycle & Net Commands
test('Construction Yard cannot be sold; packs into MCV and deploys back into Yard outside influence via net commands', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard, 'Team 0 must start with a Construction Yard');
  assert.equal(sim.sellBuilding(0, yard.id), false, 'Yard must not be sellable');
  assert.ok(
    sim.buildings.some((b) => b.id === yard.id && b.hp > 0),
    'Yard must remain intact after sell attempt'
  );

  assert.equal(
    sim.executeNetCommand(0, 'packYard', { buildingId: yard.id }),
    true,
    'packYard net command must start packing'
  );
  assert.equal(yard.packing, true, 'Yard must enter packing state');

  for (let i = 0; i < 65; i++) sim.step(SIM_DT);
  const mcv = sim.units.find((u) => u.team === 0 && u.type === 'mcv' && u.hp > 0);
  assert.ok(mcv, 'Yard must convert into MCV unit after 3s packing');
  assert.equal(
    sim.buildings.some((b) => b.id === yard.id),
    false,
    'Original Yard should be removed once packed'
  );
  assert.ok(
    sim._selectionSwaps.some((s) => s.oldId === yard.id && s.newId === mcv.id),
    'Selection swap must record Yard -> MCV'
  );

  // Move/place MCV onto an empty patch far from remaining structures and deploy via net command
  let deployX = mcv.x;
  let deployZ = mcv.z;
  for (let tz = 30; tz < 50; tz++) {
    let found = false;
    for (let tx = 30; tx < 50; tx++) {
      if (sim.canDeployMcvAt(0, tx, tz, mcv.id)) {
        deployX = (tx + 1.5) * TILE_SIZE;
        deployZ = (tz + 1.5) * TILE_SIZE;
        found = true;
        break;
      }
    }
    if (found) break;
  }
  mcv.x = deployX;
  mcv.z = deployZ;
  assert.equal(
    sim.executeNetCommand(0, 'deployMcv', { unitIds: [mcv.id] }),
    true,
    'deployMcv net command must deploy Yard'
  );
  const newYard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard' && b.hp > 0);
  assert.ok(newYard, 'Deployed Yard must be placed on map');
  assert.ok(
    sim._selectionSwaps.some((s) => s.oldId === mcv.id && s.newId === newYard.id),
    'Selection swap must record MCV -> Yard'
  );

  for (let i = 0; i < 55; i++) sim.step(SIM_DT);
  assert.equal(newYard.buildProgress, 1.0, 'Deployed Yard must complete unpacking cleanly');
});

// 56. Alloy Storage Cap, Deposit Clamping & Alloy Vault Expansion
test('Alloy storage cap clamps deposits and expands via Alloy Vault (alloysilo) across save/restore and netSync', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const expectedStartCap = BASE_ALLOY_STORAGE + (BUILDINGS.yard.alloyStorage || 0);
  sim.recalculateEconomy();
  assert.equal(sim.teams[0].alloyStorageCap, expectedStartCap, 'Starting alloy cap = base + yard');

  sim.teams[0].alloy = expectedStartCap - 20;
  const added = sim.depositAlloy(0, 500, { silent: true });
  assert.equal(added, 20, 'depositAlloy must clamp to storage cap');
  assert.equal(sim.teams[0].alloy, expectedStartCap, 'Alloy must not exceed alloyStorageCap');

  // Place Alloy Vault (+1500 capacity)
  sim.teams[0].credits = 8000;
  const yard = must(sim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  const vault = placeNearAnchor(sim, 0, 'alloysilo', yard, { instant: true }, 1, 6);
  assert.ok(vault, 'Must be able to place Alloy Vault near Yard');
  assert.equal(
    sim.teams[0].alloyStorageCap,
    expectedStartCap + (BUILDINGS.alloysilo.alloyStorage ?? 0),
    'Alloy Vault must increase cap'
  );

  const snap = sim.packNetSnapshot();
  const guest = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: sim.seed });
  guest.localTeam = 1;
  guest.applyNetSnapshot(snap);
  assert.equal(
    guest.teams[0].alloyStorageCap,
    sim.teams[0].alloyStorageCap,
    'Guest must receive alloyStorageCap via snapshot'
  );

  const saved = sim.serializeState();
  const restored = new Simulation({ mapId: 'rustbasin', enableAI: false });
  restored.restoreState(saved);
  assert.equal(
    restored.teams[0].alloyStorageCap,
    sim.teams[0].alloyStorageCap,
    'Save/restore must preserve alloyStorageCap'
  );
});

// 57. Rally Point Net Command (Plural buildingIds) & Sibling Factory Propagation
test('setRally net command supports plural buildingIds, propagates to uncustomized siblings, and syncs to guests', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.teams[0].credits = 20000;
  sim.teams[0].alloy = 2000;
  const yard = must(sim.buildings.find((b) => b.team === 0 && b.type === 'yard'));

  assert.ok(placeNearAnchor(sim, 0, 'power', yard));
  assert.ok(placeNearAnchor(sim, 0, 'refinery', yard));
  const f1 = placeNearAnchor(sim, 0, 'factory', yard);
  const f2 = placeNearAnchor(sim, 0, 'factory', yard);
  assert.ok(f1 && f2, 'Must place two War Foundries');

  const rx = 210;
  const rz = 215;
  assert.equal(
    sim.executeNetCommand(0, 'setRally', { buildingIds: [f1.id], wx: rx, wz: rz }),
    true,
    'Plural buildingIds setRally must succeed'
  );
  assert.equal(f1.rallyPoint?.x, rx);
  assert.equal(f1.rallyPoint?.z, rz);
  assert.equal(f2.rallyPoint?.x, rx, 'Uncustomized sibling factory must inherit rally point');

  // Explicit custom rally on f2 must not be overwritten later by f1
  assert.equal(sim.executeNetCommand(0, 'setRally', { buildingIds: [f2.id], wx: 260, wz: 265 }), true);
  assert.equal(sim.executeNetCommand(0, 'setRally', { buildingIds: [f1.id], wx: 180, wz: 185 }), true);
  assert.equal(f2.rallyPoint?.x, 260, 'Customized sibling factory must retain its own rally point');

  const guest = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: sim.seed });
  guest.localTeam = 1;
  guest.applyNetSnapshot(sim.packNetSnapshot());
  const gf1 = guest.buildings.find((b) => b.id === f1.id);
  const gf2 = guest.buildings.find((b) => b.id === f2.id);
  assert.equal(gf1?.rallyPoint?.x, 180, 'Guest must sync f1 rallyPoint via net snapshot');
  assert.equal(gf2?.rallyPoint?.x, 260, 'Guest must sync f2 rallyPoint via net snapshot');
});

// 65. Lobby Mutators Cleanly Toggle Relics, Caches, Disasters, Bridges & Sacred Victory
test('Lobby mutators cleanly disable Relics, Caches, Disasters, Bridges, and Sacred Victory when configured', () => {
  const sim = new Simulation({
    mapId: 'resonator_spire',
    enableAI: false,
    mutators: {
      relics: false,
      relicVictory: false,
      caches: 'off',
      disasters: 'off',
      bridges: false,
      sacredVictory: false,
    },
  });
  assert.equal(relicsOf(sim).relics.length, 0);
  assert.equal(cachesOf(sim).caches.length, 0);
  assert.equal(cachesOf(sim).vaults.length, 0);
  assert.equal(disastersOf(sim).mode, 'off');
  const wm = worldMech(sim);
  assert.equal(wm.bridges.length, 0);
  for (const s of wm.sacredSites) sim.spawnUnit(0, 'tank', s.x, s.z);
  for (let i = 0; i < 100; i++) wm.update(SIM_DT);
  assert.equal(wm.sacredVictory.active, false, 'sacredVictory: false mutator must suppress Sacred Victory timer');
});

// 68. Wave 1 Save/Restore & NetSync Snapshot Round-Trip Preserves Relics, Vaults, Landmarks & Disasters
test('Wave 1 serializeState/restoreState and packNetSnapshot/applyNetSnapshot preserve relics, vaults, landmarks & disasters', () => {
  const simA = new Simulation({ mapId: 'shattered_causeway', enableAI: false });
  const wmA = worldMech(simA);
  const s0 = must(simA.spawnUnit(0, 'engineer', 60, 60));
  const geo = wmA.techLandmarks.find((l) => l.type === 'geo_reactor') || wmA.techLandmarks[0];
  s0.x = geo.x;
  s0.z = geo.z;
  wmA.captureLandmark(s0, geo.id);
  disastersOf(simA).triggerDisaster('ion_storm');
  for (let i = 0; i < 10; i++) simA.step(SIM_DT);

  assert.equal(wmA.getTeamPowerBonus(0), 90, 'geo_reactor bonus must be +90 before round-trip (#51)');

  const saved = simA.serializeState();
  const simB = new Simulation({ mapId: 'shattered_causeway', enableAI: false });
  assert.equal(simB.restoreState(saved), true);
  const wmB = worldMech(simB);
  const geoRestored = wmB.techLandmarks.find((l) => l.id === geo.id);
  assert.equal(geoRestored?.owner, 0, 'restoreState must preserve Landmark ownership');
  assert.equal(wmB.getTeamPowerBonus(0), 90, 'restoreState must preserve +90 geo_reactor bonus');
  assert.equal(disastersOf(simB).ionStormActive, true, 'restoreState must preserve Ion Storm active state');

  const client = new Simulation({
    mapId: 'shattered_causeway',
    enableAI: false,
    isNetClient: true,
  });
  const netSnap = simA.packNetSnapshot(0);
  assert.equal(client.applyNetSnapshot(netSnap), true);
  const wmC = worldMech(client);
  const geoClient = wmC.techLandmarks.find((l) => l.id === geo.id);
  assert.equal(geoClient?.owner, 0, 'applyNetSnapshot must sync Landmark ownership');
  assert.equal(wmC.getTeamPowerBonus(0), 90, 'applyNetSnapshot must preserve +90 geo_reactor bonus');
  assert.equal(disastersOf(client).ionStormActive, true, 'applyNetSnapshot must sync active disaster state');
});

// ============================================================================
// WAVE 2 TESTS (#69 - #78): FACTIONS, MAPS, MOVEMENT CLASSES, SLEEPERS,
// HAZARDS, STRATEGY, DOCTRINES, WONDERS, DIPLOMACY & HUD 2.0
// ============================================================================

// 78. Wave 2 Save/Restore, NetSync Supported Commands & HUD 2.0 Lenses/Inspector Smoke Test
test('Wave 2 serialize/restore, netSync snapshot round-trip & HudV2 lenses/inspector', () => {
  assert.ok(SUPPORTED_COMMAND_LIST.includes('setDirective'));
  assert.ok(SUPPORTED_COMMAND_LIST.includes('chooseDoctrine'));
  assert.ok(SUPPORTED_COMMAND_LIST.includes('tradeMarket'));
  assert.equal(HUD2_LENSES.length, 5);
  assert.ok(HUD2_LENSES.includes('transit'), 'HUD2_LENSES must include transit lens');

  const simA = new Simulation({
    mapId: 'neon_undercity',
    playerFaction: 'aurelia',
    aiFaction: 'rustborn',
    enableAI: false,
  });
  const sw = simA.map.spawns[0];
  const yardA = simA.buildings.find((b) => b.team === 0 && b.type === 'yard');
  simA.placeBuilding(0, 'sleeper', sw.tx + 5, sw.tz, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  const tank = must(simA.spawnUnit(0, 'tank', (yardA?.x ?? sw.tx * 2) + 3, (yardA?.z ?? sw.tz * 2) + 3));
  simA.teams[0].alloy = 200;
  simA.damageUnit(tank, (tank.shieldHp ?? 0) + 120, null);
  tank._prevHp = tank.hp;
  tank.selfRepairCooldown = 0;
  simA.teams[0].research.add('upg_edict_silent_grid');
  assert.ok(simA.executeNetCommand(0, 'setDirective', { edictId: 'silent_grid' }));
  // Bounties are between human players in a 3+ team match; restore round-trips the pool as-is.
  strat(simA).bounties[1] = { total: 300, contributors: { 0: 300 } };
  simA.step(SIM_DT);
  assert.equal(simA.unitRepairDrones.length, 4, 'Damaged tank spawns 4 unit repair micro-drones');

  const saved = simA.serializeState();
  const simB = new Simulation({
    mapId: 'neon_undercity',
    playerFaction: 'aurelia',
    aiFaction: 'rustborn',
    enableAI: false,
  });
  assert.equal(simB.restoreState(saved), true);
  assert.equal(simB.teams[0].research.has('upg_edict_silent_grid'), true);
  assert.equal(strat(simB).getDirectiveBonuses(0).activeId, 'silent_grid');
  assert.equal(strat(simB).bounties[1].total, 300);
  assert.equal(simB.unitRepairDrones.length, 4, 'Unit repair micro-drones round-trip via save/restore');
  const tankB = must(simB.units.find((u) => u.id === tank.id));
  assert.equal(tankB.selfRepairDrones, 4);

  const client = new Simulation({
    mapId: 'neon_undercity',
    playerFaction: 'aurelia',
    aiFaction: 'rustborn',
    enableAI: false,
    isNetClient: true,
  });
  assert.equal(client.applyNetSnapshot(simA.packNetSnapshot(0)), true);
  assert.equal(client.teams[0].research.has('upg_edict_silent_grid'), true);
  assert.equal(strat(client).getDirectiveBonuses(0).activeId, 'silent_grid');
  assert.equal(client.unitRepairDrones.length, 4, 'Unit repair micro-drones sync via netSnapshot');
  const tankC = must(client.units.find((u) => u.id === tank.id));
  assert.equal(tankC.selfRepairDrones, 4);

  const hud2 = new HudV2({});
  hud2.setLens('threat');
  assert.equal(hud2.getLens(), 'threat');
  const slp = must(simA.buildings.find((b) => b.type === 'sleeper'));
  const extras = hud2.getStrategyInspectorExtras(asSimLike(simA), { selectedIds: [slp.id] });
  assert.ok(
    extras.actions.some((a) => a.id === 'sleeper-spring'),
    'HudV2 inspector provides Sleeper spring action'
  );
});

// ============================================================================
// WAVE 3: COGNITIVE AI 2.0 (LAYERS 1-5, FAIRNESS, UNFAIR OPT-IN & TOURNAMENT)
// ============================================================================

// 86. 1v1 Diplomacy Guard, Ceasefire Non-Victory & HudV2 2P/3P Drawer Visibility
test('1v1 blocks Diplomacy stance switches, 3P ceasefire never triggers false victory, and HudV2 hides Diplomacy in 2P', () => {
  // Diplomacy is between human players only, so the 3P match below has three humans.
  // 2P match rejects setDiplomacy('ceasefire'/'ally') and never ends prematurely
  const sim2 = new Simulation({ mapId: 'rustbasin', difficulty: 'easy', enableAI: true });
  assert.equal(sim2.executeNetCommand(0, 'setDiplomacy', { targetTeam: 1, stance: 'ceasefire' }), false);
  assert.equal(sim2.executeNetCommand(0, 'setDiplomacy', { targetTeam: 1, stance: 'ally' }), false);
  assert.equal(sim2.gameOver, false, '2P match must remain active after rejected diplomacy commands');

  // 3P match: temporary ceasefire with all opponents must NOT satisfy victory
  const sim3 = createThreeWayHexSim();
  assert.ok(sim3.executeNetCommand(0, 'setDiplomacy', { targetTeam: 1, stance: 'ceasefire' }));
  assert.ok(sim3.executeNetCommand(0, 'setDiplomacy', { targetTeam: 2, stance: 'ceasefire' }));
  sim3._checkVictory();
  assert.equal(sim3.gameOver, false, 'Temporary ceasefires must not falsely award victory while rival alliances live');

  // HudV2 drawer hides in 2P and shows in 3P
  let hiddenVal: boolean | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const stubHud: any = Object.create(HudV2.prototype);
  stubHud.diplomacyEl = {};
  stubHud.diploListEl = null;
  stubHud._diploRowMap = new Map();
  stubHud._setHidden = (key: string, _el: unknown, hide: boolean) => {
    if (key === 'diploDrawerHide') hiddenVal = hide;
  };
  stubHud._setText = () => {};

  stubHud._updateDiplomacyDrawer(sim2, 0, sim2.teams[0], sim2.strategy, null);
  assert.equal(hiddenVal, true, 'HudV2 must hide Diplomacy drawer in 2P (1v1)');
  stubHud._updateDiplomacyDrawer(sim3, 0, sim3.teams[0], sim3.strategy, null);
  assert.equal(hiddenVal, false, 'HudV2 must show Diplomacy drawer in 3P+');
});

test('HudV2 hides Edicts bar until researched and drives live active/cooldown/busy states', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const s = strat(sim);
  const makeStubEl = () => {
    const attrs = new Map<string, string>();
    return {
      hidden: false,
      className: '',
      textContent: '',
      style: { width: '' },
      setAttribute: (k: string, v: unknown) => attrs.set(k, String(v)),
      getAttribute: (k: string) => attrs.get(k) ?? null,
    };
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const stub: any = Object.create(HudV2.prototype);
  stub._domCache = Object.create(null);
  stub.commandBarEl = makeStubEl();
  stub.directivesRowEl = makeStubEl();
  stub.edictStatusEl = makeStubEl();
  stub.doctrineStripEl = makeStubEl();
  stub.doctrineChoicesEl = null;
  stub.doctrineBadgeEl = makeStubEl();
  stub.directiveButtons = new Map([
    ['martial_overdrive', { btn: makeStubEl(), timerEl: makeStubEl(), fillEl: makeStubEl() }],
    ['silent_grid', { btn: makeStubEl(), timerEl: makeStubEl(), fillEl: makeStubEl() }],
    ['scorched_earth', { btn: makeStubEl(), timerEl: makeStubEl(), fillEl: makeStubEl() }],
  ]);

  // 1. Zero edicts unlocked -> bar hidden
  stub._updateDirectivesAndDoctrines(sim, 0, sim.teams[0], s, s.getHudSummary(0));
  assert.equal(stub.directivesRowEl.hidden, true, 'Edicts row must be hidden before any edict is researched');
  assert.equal(stub.commandBarEl.hidden, true, 'Command bar hidden when neither edicts nor doctrines are available');

  // 2. Unlock 2 edicts -> bar visible, only those 2 buttons visible
  sim.teams[0].research.add('upg_edict_overdrive');
  sim.teams[0].research.add('upg_edict_silent_grid');
  stub._updateDirectivesAndDoctrines(sim, 0, sim.teams[0], s, s.getHudSummary(0));
  assert.equal(stub.directivesRowEl.hidden, false);
  assert.equal(stub.directiveButtons.get('martial_overdrive').btn.hidden, false);
  assert.equal(stub.directiveButtons.get('silent_grid').btn.hidden, false);
  assert.equal(stub.directiveButtons.get('scorched_earth').btn.hidden, true);
  assert.equal(stub.directiveButtons.get('martial_overdrive').timerEl.textContent, 'READY');
  assert.equal(stub.directiveButtons.get('martial_overdrive').btn.className.includes('is-ready'), true);

  // 3. Activate Overdrive -> Overdrive shows ACTIVE countdown, Silent Grid shows busy CD countdown
  assert.ok(sim.executeNetCommand(0, 'setDirective', { edictId: 'martial_overdrive' }));
  stub._updateDirectivesAndDoctrines(sim, 0, sim.teams[0], s, s.getHudSummary(0));
  const odRefs = stub.directiveButtons.get('martial_overdrive');
  const sgRefs = stub.directiveButtons.get('silent_grid');
  assert.equal(odRefs.btn.className.includes('is-active'), true, 'Active edict must have is-active class');
  assert.equal(odRefs.timerEl.textContent, 'ACTIVE 45s', 'Active edict must display remaining duration');
  assert.equal(odRefs.fillEl.style.width, '100.0%');
  assert.equal(odRefs.btn.getAttribute('aria-disabled'), 'true');
  assert.equal(sgRefs.btn.className.includes('is-busy'), true, 'Other unlocked edict shows busy while one runs');
  assert.equal(sgRefs.timerEl.textContent, 'CD 1:30');
  assert.equal(stub.edictStatusEl.hidden, false);
  assert.equal(stub.edictStatusEl.textContent, 'RUNNING · 45s');

  // 4. Advance past active duration into cooldown -> both buttons show CD state
  for (let i = 0; i < 460; i++) s.update(0.1);
  stub._updateDirectivesAndDoctrines(sim, 0, sim.teams[0], s, s.getHudSummary(0));
  assert.equal(odRefs.btn.className.includes('is-cooldown'), true, 'Post-active edict shows is-cooldown');
  assert.ok(odRefs.timerEl.textContent.startsWith('CD '), 'Cooldown timer displays remaining CD');
  assert.equal(stub.edictStatusEl.textContent.startsWith('CD '), true);
});

test('Launchpad net command & orbitalSats passes/rockets/burnup snapshot parity', () => {
  const { hostSim, guestSim } = makeTwoHumanRustbasinPair({
    factions: ['ironbloom', 'glassbone'],
    colorIndices: [0, 1],
  });

  const yard = must(hostSim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  hostSim.teams[0].credits = 6000;
  hostSim.teams[0].alloy = 3000;
  hostSim.placeBuilding(0, 'power', yard.tx - 5, yard.tz, { free: true, instant: true });
  hostSim.placeBuilding(0, 'power', yard.tx - 5, yard.tz + 4, { free: true, instant: true });
  hostSim.placeBuilding(0, 'refinery', yard.tx + 5, yard.tz, { free: true, instant: true });
  hostSim.placeBuilding(0, 'radar', yard.tx + 5, yard.tz + 4, { free: true, instant: true });
  const pad = hostSim.placeBuilding(0, 'launchpad', yard.tx, yard.tz - 6, {
    free: true,
    instant: true,
  });
  assert.ok(pad);

  assert.equal(hostSim.executeNetCommand(0, 'launchpadAction', { buildingId: pad.id, action: 'build_rocket' }), true);
  for (let i = 0; i < 370; i++) hostSim.step(SIM_DT);
  assert.equal(hostSim.executeNetCommand(0, 'launchpadAction', { buildingId: pad.id, action: 'build_sat' }), true);
  for (let i = 0; i < 170; i++) hostSim.step(SIM_DT);
  assert.equal(hostSim.executeNetCommand(0, 'launchpadAction', { buildingId: pad.id, action: 'launch' }), true);
  for (let i = 0; i < 110; i++) hostSim.step(SIM_DT); // Advance to T+5.5s mid-flight after stage separation

  const snap = hostSim.packNetSnapshot(0);
  for (const row of snap.buildings) {
    assert.equal(
      row.length,
      row[1] === 'launchpad' ? 32 : 28,
      `${row[1]} snapshot row carries launchpad fields only on launchpads`
    );
  }
  guestSim.applyNetSnapshot(snap);
  assert.equal(guestSim.orbitalSats[0].launchingRockets.length, 1, 'Guest must sync mid-flight Starship mission');
  const guestRocket = guestSim.orbitalSats[0].launchingRockets[0];
  assert.equal(guestRocket.phase, 'booster_return');
  assert.ok(guestRocket.booster && guestRocket.ship, 'Guest must receive dual booster & ship pose telemetry');
  assert.equal(guestRocket.ship.flameKind, 'vacuum_cyan');
  const guestPad = must(guestSim.buildings.find((b) => b.id === pad.id));
  assert.equal(guestPad.rocketStage, 'launching');
  assert.equal(guestPad.missionPhase, 'booster_return');
  assert.ok(typeof guestPad.catchCarriageY === 'number' && guestPad.catchCarriageY > 2.0);

  // Verify save/restore round-trips flightCount after recovery completes
  for (let i = 0; i < 380; i++) hostSim.step(SIM_DT); // Complete 23.5s cycle
  assert.equal(pad.rocketStage, 'rocket_ready');
  assert.equal(pad.flightCount, 1);
  const saved = hostSim.serializeState();
  const restoreSim = new Simulation(generateMap('rustbasin'), { enableAI: false });
  restoreSim.restoreState(saved);
  const restoredPad = must(restoreSim.buildings.find((b) => b.id === pad.id));
  assert.equal(restoredPad.rocketStage, 'rocket_ready');
  assert.equal(restoredPad.flightCount, 1);
});

test('Mismatched or unversioned saves, net snapshots, and lobby handshakes are refused with plain messages', () => {
  const simA = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const simB = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const saved = simA.serializeState();
  assert.equal(saved.mapgenVersion, MAPGEN_VERSION);

  const unversionedSave: Record<string, unknown> = { ...saved };
  delete unversionedSave.mapgenVersion;
  assert.throws(
    () => simB.restoreState(unversionedSave as unknown as Parameters<Simulation['restoreState']>[0]),
    /This save was made on an older version of the game and can no longer be loaded\.$/,
    'Unversioned save must be refused with a plain message'
  );

  const wrongVersionSave = { ...saved, mapgenVersion: MAPGEN_VERSION + 1 };
  assert.throws(
    () => simB.restoreState(wrongVersionSave),
    /This save was made on a newer version of the game and can no longer be loaded\.$/,
    'Mismatched save version must be refused with a plain message'
  );

  // A mismatched net snapshot is refused like any other invalid input: false, no throw.
  const netSnap = simA.packNetSnapshot(0);
  assert.equal(netSnap.mapgenVersion, MAPGEN_VERSION);
  const tickBefore = simB.tick;
  assert.equal(simB.applyNetSnapshot({ ...netSnap, tick: 999, mapgenVersion: MAPGEN_VERSION - 1 }), false);
  assert.equal(simB.tick, tickBefore, 'A refused snapshot must not touch simulation state');

  // Lobby peer handshake version mismatch (Host refuses outdated Guest; Guest sees plain error)
  const hostErrors: string[] = [];
  const guestErrors: string[] = [];
  const guestDisconnects: string[] = [];
  const { hostSession: hostNet, guestSession: guestNet } = createDirectHostGuestLobby({
    guestPeerId: 'guest-old',
    hostCallsign: 'Host',
    guestCallsign: 'OutdatedGuest',
    roomCode: 'MALF-VER1',
    lobbyConfig: { playerCount: 2 },
    hostOptions: { onError: (err) => hostErrors.push(err.message) },
    guestOptions: {
      mapgenVersion: MAPGEN_VERSION - 1,
      onError: (err) => guestErrors.push(err.message),
      onHostDisconnected: (reason) => guestDisconnects.push(reason),
    },
  });
  assert.equal(must(hostNet.lobbyState).slots[1].type, 'open', 'Mismatched peer must not be assigned a lobby slot');
  assert.equal(hostNet._peerToSlot.has('guest-old'), false);
  assert.ok(
    hostErrors.includes('A player couldn’t join because they’re running a different version of the game.'),
    'Host must report plain mapgen version mismatch error'
  );
  assert.ok(
    guestErrors.some((m) => m === 'The host is running a different version of the game. Reload to update.'),
    'Guest must receive plain mapgen version mismatch error'
  );
  assert.ok(
    guestDisconnects.some((m) => /different version of the game\. Reload to update\./.test(m)),
    'Guest must be disconnected cleanly with plain message on version mismatch'
  );
  assert.equal(guestErrors.length, 1, 'Guest reports a version mismatch once');
  assert.equal(guestNet.role, 'offline', 'Guest leaves the room after a version mismatch');
});

test('A mismatched host snapshot is reported once and the guest disconnects instead of erroring per snapshot', () => {
  const errors: string[] = [];
  const disconnects: string[] = [];
  let closed = 0;
  const room = makeFakeRoom('guest-1', {
    getPeers: () => [{ peerId: 'host-1', callsign: 'Host' }],
    close() {
      closed++;
    },
    sendToHost: () => true,
  });
  const snapshots: unknown[] = [];
  const guest = new NetSession({
    room: asRoomOption(room),
    callsign: 'Guest',
    onError: (err) => errors.push(err.message),
    onHostDisconnected: (reason) => disconnects.push(reason),
    onSnapshot: (snap) => snapshots.push(snap),
  });
  guest.role = 'guest';
  guest.roomCode = 'MALF-SNAP';
  guest.inMatch = true;
  for (let i = 1; i <= 20; i++) {
    room.onMessage?.('host-1', { t: 'snap', snap: { netSeq: i, mapgenVersion: MAPGEN_VERSION + 1 } });
  }
  assert.equal(errors.length, 1, 'One report per mismatch, not one per snapshot');
  assert.equal(disconnects.length, 1);
  assert.equal(errors[0], 'The host is running a different version of the game. Reload to update.');
  assert.equal(closed, 1, 'Guest closes the room once');
  assert.equal(guest.role, 'offline');
  assert.equal(snapshots.length, 0, 'No mismatched snapshot reaches the simulation');
});

test('A save whose inner snapshot version disagrees is refused before the running match is replaced', () => {
  const running = new Simulation({ mapId: 'rustbasin', enableAI: false });
  running.step(SIM_DT);
  const before = JSON.stringify(running.serializeState());

  const savedSim = new Simulation({ mapId: 'rustbasin', enableAI: false }).serializeState();
  const payload = {
    v: 1,
    mapgenVersion: MAPGEN_VERSION,
    sim: savedSim,
    matchConfig: { mapId: 'rustbasin' },
  };
  assert.doesNotThrow(() => validateSavedMatchPayload(payload));

  const innerMismatch = { ...payload, sim: { ...savedSim, mapgenVersion: MAPGEN_VERSION + 1 } };
  assert.throws(
    () => validateSavedMatchPayload(innerMismatch),
    /This save was made on a newer version of the game and can no longer be loaded\.$/
  );
  const badInnerV = { ...payload, sim: { ...savedSim, v: 99 } };
  assert.throws(() => validateSavedMatchPayload(badInnerV), /can no longer be loaded/);
  assert.throws(() => validateSavedSnapshot(badInnerV.sim), /can no longer be loaded/);
  assert.throws(() => validateSavedMatchPayload({ ...payload, mapgenVersion: MAPGEN_VERSION - 1 }), /older version/);

  // The running match is untouched by the refusal.
  assert.equal(JSON.stringify(running.serializeState()), before);

  // main.ts validates the payload before it builds the new Simulation.
  const mainSrc = appSource;
  const restoreFn = mainSrc.slice(mainSrc.indexOf('function restoreSavedPayload'));
  const validateAt = restoreFn.indexOf('validateSavedMatchPayload(saved');
  const swapAt = restoreFn.indexOf('sim = new Simulation(');
  assert.ok(
    validateAt > 0 && swapAt > 0 && validateAt < swapAt,
    'restoreSavedPayload must validate before swapping sim'
  );
});

test('Stable prop IDs stay unchanged when a dummy generation stage is added before/between stages', () => {
  // 1. Verify populateRichProps with an inserted dummy stage preserves IDs of every other stage
  const baseMap = generateMap('rustbasin', undefined, { previewOnly: true });
  const withDummyMap = generateMap('rustbasin', undefined, { previewOnly: true });

  const baseUsed = new Set<number>();
  const dummyUsed = new Set<number>();
  populateRichProps(baseMap, baseUsed, new SeededRNG(9001));
  populateRichProps(withDummyMap, dummyUsed, new SeededRNG(9001), {
    extraStageBeforeVignettes: ({ addStageProp }) => {
      addStageProp('dummy_stage', 'habBlock', 4, 4);
      addStageProp('dummy_stage', 'streetLamp', 4, 5);
      addStageProp('dummy_stage', 'cyberFence', 5, 4);
    },
  });

  const dummyProps = withDummyMap.props.filter((p) => p.stage === 'dummy_stage');
  assert.equal(dummyProps.length, 3, 'Dummy stage must insert its 3 props');
  assert.equal(
    withDummyMap.props.length,
    baseMap.props.length + 3,
    'Non-dummy stages must place the exact same count of props'
  );

  const nonDummyProps = withDummyMap.props.filter((p) => p.stage !== 'dummy_stage');
  assert.equal(nonDummyProps.length, baseMap.props.length);
  for (let i = 0; i < baseMap.props.length; i++) {
    assert.equal(nonDummyProps[i].id, baseMap.props[i].id, `Prop[${i}] (${baseMap.props[i].stage}) ID must not shift`);
    assert.equal(nonDummyProps[i].type, baseMap.props[i].type);
    assert.equal(nonDummyProps[i].x, baseMap.props[i].x);
    assert.equal(nonDummyProps[i].z, baseMap.props[i].z);
  }

  // 2. Verify Simulation._initDestructibleProps preserves propIds & save/restore when dummy stage props are prepended
  const simBase = new Simulation(generateMap('rustbasin'), { enableAI: false });
  const targetBaseProp = simBase.destructibleProps.find(
    (p) => p.state === 'intact' && (p.blockedTiles?.length ?? 0) > 0
  );
  assert.ok(targetBaseProp);

  const prependedMap = generateMap('rustbasin');
  const dummyFront = [
    {
      id: deriveStablePropId('dummy_front', 4 * MAP_SIZE + 4, 0),
      stage: 'dummy_front',
      type: 'habBlock',
      x: 9,
      y: 0,
      z: 9,
      yaw: 0,
      scale: 1,
    },
    {
      id: deriveStablePropId('dummy_front', 4 * MAP_SIZE + 5, 0),
      stage: 'dummy_front',
      type: 'streetLamp',
      x: 9,
      y: 0,
      z: 11,
      yaw: 0,
      scale: 1,
    },
  ];
  prependedMap.props = [...dummyFront, ...prependedMap.props];
  const simWithDummy = new Simulation(prependedMap, { enableAI: false });
  const matchedProp = simWithDummy.destructibleProps.find(
    (p) =>
      p.stage !== 'dummy_front' &&
      p.x === targetBaseProp.x &&
      p.z === targetBaseProp.z &&
      p.type === targetBaseProp.type
  );
  assert.ok(matchedProp, 'Matching prop must exist in simulation with prepended dummy stage');
  assert.equal(matchedProp.propId, targetBaseProp.propId, 'propId must stay unchanged when dummy props are prepended');
});

test('Blackout Megaplex wires forceNight, neonRain, and ionStormBias deterministically with save/restore & netSnapshot parity', () => {
  const sim = new Simulation({
    mapId: 'blackout_megaplex',
    seed: 4242,
    enableAI: false,
    dayNightEnabled: false,
    weatherEnabled: false,
  });
  const simClone = new Simulation({
    mapId: 'blackout_megaplex',
    seed: 4242,
    enableAI: false,
  });

  // 1. Flags read deterministically at simulation start regardless of global day/night & weather toggles
  assert.equal(sim.dayNight.forceNight, true);
  assert.equal(sim.dayNight.enabled, true);
  assert.equal(sim.dayNight.timeOfDay, 0.85);
  assert.equal(sim.weather.neonRain, true);
  assert.equal(sim.weather.enabled, true);
  assert.ok(sim.weather.type === 'rain' || sim.weather.type === 'downpour');
  assert.ok(sim.weather.precipIntensity > 0.5);
  assert.ok(sim.weather.wetness > 0.5);
  assert.equal(disastersOf(sim).ionStormBias, 'frequent');
  assert.equal(disastersOf(sim).nextDisasterTimer, disastersOf(simClone).nextDisasterTimer);

  // ionStormBias ('frequent') shortens disaster cadence (0.8x) and biases auto disaster selection toward ion_storm
  const normalSim = new Simulation({ mapId: 'rustbasin', seed: 4242, enableAI: false });
  assert.equal(disastersOf(normalSim).ionStormBias, null);
  // The bias comes from the map's terrain features only, never from the map id.
  const flaggedMap = generateMap('rustbasin', 4242, { previewOnly: true });
  flaggedMap.ionStormBias = 'frequent';
  assert.equal(
    disastersOf(new Simulation(flaggedMap, { mapId: 'rustbasin', enableAI: false })).ionStormBias,
    'frequent'
  );
  const unflaggedBlackout = generateMap('blackout_megaplex', 4242, { previewOnly: true });
  unflaggedBlackout.ionStormBias = null;
  unflaggedBlackout.terrainFeatures = {
    ...unflaggedBlackout.terrainFeatures,
    ionStormBias: undefined,
  };
  assert.equal(
    disastersOf(new Simulation(unflaggedBlackout, { mapId: 'blackout_megaplex', enableAI: false })).ionStormBias,
    null
  );
  assert.ok(
    Math.abs(disastersOf(sim).nextDisasterTimer - disastersOf(normalSim).nextDisasterTimer * 0.8) < 1e-6,
    'ionStormBias="frequent" must apply 0.8x cadence multiplier deterministically'
  );
  let ionCountBias = 0;
  let ionCountNormal = 0;
  for (let i = 0; i < 30; i++) {
    if (disastersOf(sim)._pickAutoDisasterType() === 'ion_storm') ionCountBias++;
    if (disastersOf(normalSim)._pickAutoDisasterType() === 'ion_storm') ionCountNormal++;
  }
  assert.ok(
    ionCountBias > ionCountNormal,
    `ionStormBias="frequent" must yield more ion_storm picks (${ionCountBias}) than normal (${ionCountNormal})`
  );

  // 2. Stays at night with neon rain active across an entire cycle + attempts to toggle off or clear
  sim.setDayNightEnabled(false);
  sim.setTimeOfDay(0.28);
  sim.setWeatherEnabled(false);
  sim.setWeather('clear', { instant: true });
  for (let i = 0; i < 2500; i++) {
    sim.step(SIM_DT);
  }
  assert.equal(sim.dayNight.enabled, true);
  assert.equal(sim.dayNight.timeOfDay, 0.85, 'Blackout Megaplex must remain locked at night across match duration');
  assert.equal(sim.weather.enabled, true);
  assert.ok(
    sim.weather.type === 'rain' || sim.weather.type === 'downpour',
    `Blackout Megaplex must keep neon rain active (got ${sim.weather.type})`
  );
  assert.ok(sim.weather.precipIntensity > 0.5);
  assert.ok(sim.weather.wetness > 0.5);

  // 3. Round-trip parity through serializeState/restoreState and packNetSnapshot/applyNetSnapshot
  const saved = sim.serializeState();
  const restored = new Simulation({ mapId: 'rustbasin', seed: 99, enableAI: false });
  assert.equal(restored.restoreState(saved), true);
  assert.equal(restored.dayNight.forceNight, true);
  assert.equal(restored.dayNight.timeOfDay, 0.85);
  assert.equal(restored.weather.neonRain, true);
  assert.equal(restored.weather.type, sim.weather.type);
  assert.equal(disastersOf(restored).ionStormBias, 'frequent');

  const netSnap = sim.packNetSnapshot(0);
  const netGuest = new Simulation({
    mapId: 'rustbasin',
    seed: 99,
    enableAI: false,
    isNetClient: true,
  });
  assert.equal(netGuest.applyNetSnapshot(netSnap), true);
  assert.equal(netGuest.dayNight.forceNight, true);
  assert.equal(netGuest.dayNight.timeOfDay, 0.85);
  assert.equal(netGuest.weather.neonRain, true);
  assert.equal(netGuest.weather.type, sim.weather.type);
  assert.equal(disastersOf(netGuest).ionStormBias, 'frequent');
});

test('A preset never reads procedural.seed: skirmish, generateMap and launchMatch all generate at the curated preset seed (#32, #79)', () => {
  const procOnly = { enabled: false, players: 2, theme: 'megacity', seed: 999 };
  const PRESET_SEED = MAP_SEEDS.rustbasin;

  // Seed rule in one place: for a preset only an explicit top-level seed overrides the default.
  assert.equal(resolveMapSeed('rustbasin', undefined, 999), PRESET_SEED);
  assert.equal(resolveMapSeed('rustbasin', 4242, 999), 4242, 'Explicit top-level seed still overrides a preset');
  assert.equal(resolveMapSeed('procedural', undefined, 999), 999, 'Procedural maps keep their procedural seed');
  assert.equal(resolveMapSeed('procedural', 4242, 999), 999, 'Procedural seed precedence is unchanged');

  // Skirmish path: Simulation built with procedural.seed = 999 and no top-level seed.
  const sim = new Simulation({ mapId: 'rustbasin', procedural: procOnly, enableAI: false });
  assert.equal(sim.seed, PRESET_SEED);
  assert.equal(sim.map.seed, PRESET_SEED);
  assert.equal(generateMap('rustbasin', { seed: 999, previewOnly: true }).seed, PRESET_SEED);

  // main.ts resolves seeds itself before building the Simulation, so check it never hands a
  // procedural seed to resolveMapSeed as the explicit (second) argument for a map that may be a preset.
  const mainSrc = appSource;
  const seedCalls = [...mainSrc.matchAll(/resolveMapSeed\(([^;]*?)\)(?=[,;\n])/g)].map((m) => m[1]);
  assert.ok(seedCalls.length >= 4, 'main.ts seed calls found');
  for (const args of seedCalls) {
    if (/^\s*'procedural'/.test(args)) continue;
    const explicitArg = args.split(',')[1] ?? '';
    assert.doesNotMatch(explicitArg, /procedural/, `main.ts passes a procedural seed as the explicit seed: ${args}`);
  }

  // Multiplayer path: the lobby config always carries procedural.seed, even with a preset selected.
  const host = createHostSeedSession('MALF-SEED');
  const hostLobby = must(host.lobbyState);
  hostLobby.mapId = 'rustbasin';
  hostLobby.procedural = { ...hostLobby.procedural, enabled: false, seed: 999 };

  const presetStart = must(host.launchMatch({ mapId: 'rustbasin', procedural: procOnly }));
  assert.equal(presetStart.mapSeed, PRESET_SEED, 'launchMatch must ignore procedural.seed for a preset');

  const explicitStart = must(host.launchMatch({ mapId: 'rustbasin', seed: 4242, procedural: procOnly }));
  assert.equal(explicitStart.mapSeed, 4242, 'launchMatch still honours an explicit top-level seed');

  const procStart = must(
    host.launchMatch({
      mapId: 'procedural',
      procedural: { ...procOnly, enabled: true },
    })
  );
  assert.equal(procStart.mapSeed, 999, 'launchMatch keeps the procedural seed for procedural maps');

  // procedural.enabled with no mapId: the lobby map decides. The map is chosen by mapId, so a preset
  // lobby map is played as that preset at the preset seed, and a procedural lobby map keeps 999.
  hostLobby.mapId = 'procedural';
  const lobbyProcStart = must(host.launchMatch({ procedural: { ...procOnly, enabled: true } }));
  assert.equal(lobbyProcStart.matchConfig.mapId, 'procedural');
  assert.equal(lobbyProcStart.mapSeed, 999, 'A procedural lobby map keeps its procedural seed');

  hostLobby.mapId = 'rustbasin';
  const lobbyPresetStart = must(host.launchMatch({ procedural: { ...procOnly, enabled: true } }));
  assert.equal(lobbyPresetStart.matchConfig.mapId, 'rustbasin');
  assert.equal(lobbyPresetStart.mapSeed, PRESET_SEED, 'A preset lobby map plays at the preset seed');
});

test('A preset started from the lobby, single player or multiplayer, plays its curated seed (#79)', () => {
  // The options the lobby sends: DialogsController.getSkirmishOptions on a default lobby state, whose
  // procedural card keeps its default seed 1337 while a preset is selected.
  const lobbyOptionsFor = (mapId: string, players: number) =>
    DialogsController.prototype.getSkirmishOptions.call({
      lobbyState: {
        mapId,
        procedural: {
          enabled: false,
          players,
          theme: 'megacity',
          resources: 'standard',
          urbanDensity: 'standard',
          waterLevel: 'rivers',
          seed: 1337,
          seedText: '1337',
        },
        startingCredits: 1500,
        mutators: {},
        slots: Array.from({ length: 6 }, (_, i) => ({
          faction: 'ironbloom',
          difficulty: 'normal',
          allianceTeam: i + 1,
        })),
      },
      _getActivePlayerCount: () => players,
    } as unknown as DialogsController);
  const host = createHostSeedSession('MALF-SEED');
  const hostLobby = must(host.lobbyState);
  const wrong: string[] = [];
  for (const entry of MAP_CATALOG) {
    if (entry.id === 'procedural') continue;
    const opts = lobbyOptionsFor(entry.id, entry.players || 2);
    const single = resolveSkirmishSeed(opts.mapId, opts, opts.procedural);
    if (single !== MAP_SEEDS[entry.id]) wrong.push(`${entry.id}: single player ${single}`);
    hostLobby.mapId = entry.id;
    const multi = must(host.launchMatch(opts)).mapSeed;
    if (multi !== MAP_SEEDS[entry.id]) wrong.push(`${entry.id}: multiplayer ${multi}`);
  }
  assert.deepEqual(wrong, [], 'every preset started from the lobby must play MAP_SEEDS[id]');

  // A procedural map still plays the seed on the procedural card.
  const procOpts = lobbyOptionsFor('procedural', 2);
  procOpts.procedural.enabled = true;
  procOpts.seed = procOpts.procedural.seed = 4242;
  assert.equal(resolveSkirmishSeed(procOpts.mapId, procOpts, procOpts.procedural), 4242);
  // A rematch reuses the resolved match config, whose top-level seed is the seed just played.
  assert.equal(resolveSkirmishSeed('rustbasin', { seed: MAP_SEEDS.rustbasin }), MAP_SEEDS.rustbasin);
});

// Phase 2b (#58-#60): sceneRules mutator, lobby handshake, inertness/ring-hiding & sealed/crossing round-trip
test('Phase 2b (#60): sceneRules mutator defaults on, syncs via lobby handshake, keeps mapgen identical & makes new anchors inert when off', async () => {
  const { MUTATOR_DEFAULTS, MUTATOR_OPTIONS } = await import('../src/game/expansionConfig.js');
  const { getInspectableMapObjects, describeMapObject } = await import('../src/game/mapObjects.js');
  assert.equal(MUTATOR_DEFAULTS.sceneRules, true);
  assert.ok(MUTATOR_OPTIONS.some((o) => o.key === 'sceneRules' && o.default === true));

  // Lobby handshake syncs sceneRules from host to guest
  let guestStartCfg: MatchStartPayload | null = null;
  const { hostSession, guestSession } = createDirectHostGuestLobby({
    hostCallsign: 'Host',
    guestCallsign: 'Guest',
    roomCode: 'MALF-6000',
    lobbyConfig: { mapId: 'rustbasin', mutators: { sceneRules: false } },
    guestOptions: {
      onMatchStart: (cfg) => {
        guestStartCfg = cfg;
      },
    },
  });
  assert.equal(must(hostSession.lobbyState).mutators.sceneRules, false);
  assert.equal(
    must(guestSession.lobbyState).mutators.sceneRules,
    false,
    'Guest must receive sceneRules from lobby handshake'
  );

  hostSession.launchMatch({ seed: 777 });
  assert.equal(
    (guestStartCfg as MatchStartPayload | null)?.matchConfig?.mutators?.sceneRules,
    false,
    'Start match payload carries sceneRules mutator'
  );

  // Map generation identical whether sceneRules is true or false
  const simOn = new Simulation({
    mapId: 'orbital_graveyard',
    seed: 101,
    enableAI: false,
    mutators: { sceneRules: true },
  });
  const simOff = new Simulation({
    mapId: 'orbital_graveyard',
    seed: 101,
    enableAI: false,
    mutators: { sceneRules: false },
  });
  assert.equal(
    must(simOn.map.props).length,
    must(simOff.map.props).length,
    'Map props must be 100% identical with sceneRules on vs off'
  );
  assert.equal(
    (simOn.map.sceneSites as unknown[]).length,
    (simOff.map.sceneSites as unknown[]).length,
    'Scene sites must be identical with sceneRules on vs off'
  );
  type LandmarkAnchor = { id: string; tx: number; tz: number };
  assert.deepEqual(
    (simOn.map.techLandmarks as LandmarkAnchor[]).map((l) => [l.id, l.tx, l.tz]),
    (simOff.map.techLandmarks as LandmarkAnchor[]).map((l) => [l.id, l.tx, l.tz]),
    'Tech landmark anchors must be identical regardless of sceneRules'
  );

  // When sceneRules=false, new anchors are inert and hidden from mapObjects/HUD while classic objectives & bridges stay active
  const wmOff = worldMech(simOff);
  const subOff = wmOff.techLandmarks.find((l) => l.type === 'substation');
  const wpOff = wmOff.techLandmarks.find((l) => l.type === 'watch_post');
  const geoOff = wmOff.techLandmarks.find((l) => l.type === 'geo_reactor');
  const ruinOff = wmOff.garrisons.find((g) => g.type === 'fortified_ruin');
  const tunOff = wmOff.collapsibleChokes.find((c) => c.kind === 'tunnel');
  assert.ok(subOff && wpOff && geoOff && ruinOff && tunOff);

  const engSub = must(simOff.spawnUnit(0, 'engineer', subOff.x, subOff.z));
  const engGeo = must(simOff.spawnUnit(0, 'engineer', geoOff.x, geoOff.z));
  const droidRuin = must(simOff.spawnUnit(0, 'droid', ruinOff.x, ruinOff.z));
  assert.equal(wmOff.captureLandmark(engSub, subOff.id), null, 'Substation inert when sceneRules=false');
  assert.ok(wmOff.captureLandmark(engGeo, geoOff.id), 'Classic geo_reactor still captures when sceneRules=false');
  assert.equal(wmOff.enterGarrison(droidRuin, ruinOff.id), false, 'Fortified ruin inert when sceneRules=false');
  assert.equal(wmOff.collapseChoke(tunOff.id), false, 'Collapsible tunnel inert when sceneRules=false');
  assert.equal(wmOff.getTeamPowerBonus(0), 90, 'Only classic geo_reactor power applies when sceneRules=false');

  // Bridges / viaducts follow bridges mutator (NOT sceneRules)
  const brOff = wmOff.bridges[0];
  assert.ok(brOff);
  assert.equal(wmOff.destroyBridge(brOff.id), true, 'Crossings stay destroyable when sceneRules=false & bridges=true');

  // Hidden rings / glyphs / inspector entries for inert sceneRules anchors
  fogOf(simOff).grid.fill(2);
  const visibleOff = getInspectableMapObjects(asSimLike(simOff), 0);
  assert.equal(
    visibleOff.some((o) => o.kind === 'tech_landmark' && o.id === subOff.id),
    false
  );
  assert.equal(
    visibleOff.some((o) => o.kind === 'tech_landmark' && o.id === geoOff.id),
    true
  );
  assert.equal(describeMapObject(asSimLike(simOff), { kind: 'tech_landmark', id: subOff.id }, 0), null);
  assert.equal(describeMapObject(asSimLike(simOff), { kind: 'garrison', id: ruinOff.id }, 0), null);
  assert.equal(describeMapObject(asSimLike(simOff), { kind: 'choke', id: tunOff.id }, 0), null);
  const hudOff = wmOff.getHudSummary(0);
  assert.equal(
    hudOff.techLandmarks.some((l) => l.type === 'substation' || l.type === 'watch_post'),
    false
  );

  // Save/restore + netSync round-trip preserves sceneRules, sealed cryo leaks & collapsed tunnel
  const savedOff = simOff.serializeState();
  const restoredOff = new Simulation({ mapId: 'orbital_graveyard', seed: 101, enableAI: false });
  assert.equal(restoredOff.restoreState(savedOff), true);
  assert.equal(restoredOff.mutators.sceneRules, false);

  const hzOn = hazardsOf(simOn);
  const wmOn = worldMech(simOn);
  const leakOn = hzOn.cryoLeaks[0];
  const engLeak = must(simOn.spawnUnit(0, 'engineer', leakOn.pumpX, leakOn.pumpZ));
  assert.ok(hzOn.sealCryoLeak(engLeak, leakOn.id));
  const tunOn = must(wmOn.collapsibleChokes.find((c) => c.kind === 'tunnel'));
  assert.equal(wmOn.collapseChoke(tunOn.id), true);

  const guestOn = new Simulation({
    mapId: 'orbital_graveyard',
    seed: 101,
    enableAI: false,
    isNetClient: true,
  });
  assert.equal(guestOn.applyNetSnapshot(simOn.packNetSnapshot(0)), true);
  assert.equal(
    hazardsOf(guestOn).cryoLeaks[0].sealed,
    true,
    'packNetSnapshot/applyNetSnapshot syncs cryo sealed state'
  );
  const guestTun = worldMech(guestOn).collapsibleChokes.find((c) => c.id === tunOn.id);
  assert.equal(guestTun?.state, 'collapsed', 'packNetSnapshot/applyNetSnapshot syncs collapsed tunnel state');
});

test('Phase 2b (#63): packNetSnapshot/applyNetSnapshot parity and entry budgets for substation, watch_post, fortified_ruin, sealed leaks, crossing kinds, tunnels, worldGraph & sceneRules', () => {
  // 1. Full rule-anchor parity on orbital_graveyard (substation, watch_post, fortified_ruin, sealed leak, causeway, tunnel, plus viaduct)
  const host = new Simulation({ mapId: 'orbital_graveyard', enableAI: false, localTeam: 0 });
  const guest = new Simulation({
    mapId: 'orbital_graveyard',
    enableAI: false,
    localTeam: 1,
    isNetClient: true,
  });
  const hWm = worldMech(host);
  const gWm = worldMech(guest);
  const hHz = hazardsOf(host);
  const gHz = hazardsOf(guest);

  const subs = hWm.techLandmarks.filter((l) => l.type === 'substation');
  const wps = hWm.techLandmarks.filter((l) => l.type === 'watch_post');
  const ruins = hWm.garrisons.filter((g) => g.type === 'fortified_ruin');
  const tunnels = hWm.collapsibleChokes.filter((c) => c.kind === 'tunnel');
  // Since the Phase 1 span rule, the short spans here are built as bridges; causeway kind parity is
  // checked on shattered_causeway below. Any span works for the sync round trip.
  const causeways = hWm.bridges.filter((b) => b.kind === 'causeway' || b.kind === 'bridge');
  assert.ok(subs.length >= 2 && wps.length >= 2 && ruins.length >= 1 && tunnels.length >= 1 && causeways.length >= 1);

  // Add a viaduct on both host and guest matching a clean road link (with no other crossings) in worldGraph
  type GraphLink = {
    cls: string;
    state: string;
    path: Array<[number, number]>;
    crossings: Array<{ kind: string; a: [number, number]; b: [number, number]; bridgeId?: string }>;
  };
  const addViaductToSim = (sim: Simulation) => {
    const graph = sim.map.worldGraph as { links: GraphLink[] };
    const link = graph.links.find(
      (l) => (l.cls === 'highway' || l.cls === 'arterial') && l.state === 'intact' && l.crossings.length === 0
    );
    assert.ok(link, 'Expected a crossing-free road link for viaduct test');
    const pt = link.path[Math.floor(link.path.length / 2)] || [72, 72];
    link.crossings.push({
      kind: 'viaduct',
      a: [pt[0], pt[1]],
      b: [pt[0] + 2, pt[1]],
      bridgeId: 'viaduct_sync',
    });
    worldMech(sim).bridges.push({
      id: 'viaduct_sync',
      kind: 'viaduct',
      tx: pt[0],
      tz: pt[1],
      length: 4,
      axis: 'x',
      yaw: Math.PI * 0.5,
      x: (pt[0] + 0.5) * TILE_SIZE,
      y: 0.3,
      z: (pt[1] + 0.5) * TILE_SIZE,
      kioskTx: pt[0],
      kioskTz: pt[1],
      kioskX: (pt[0] + 0.5) * TILE_SIZE,
      kioskZ: (pt[1] + 0.5) * TILE_SIZE,
      state: 'intact',
      hp: 800,
      maxHp: 800,
      holoTeam: -1,
      tiles: [{ tx: pt[0], tz: pt[1], idx: pt[1] * MAP_SIZE + pt[0], prevWalk: 1 }],
    });
    return link;
  };
  const hostViaductLink = addViaductToSim(host);
  const guestViaductLink = addViaductToSim(guest);

  // Capture substation_0 (team 0), partial capture on substation_1, capture watch_post_0 (team 1 = guest localTeam)
  const engSub0 = must(host.spawnUnit(0, 'engineer', subs[0].x, subs[0].z));
  assert.ok(hWm.captureLandmark(engSub0, subs[0].id));
  subs[1].captureTeam = 1;
  subs[1].captureProgress = 0.42;
  const engWp0 = must(host.spawnUnit(1, 'engineer', wps[0].x, wps[0].z));
  assert.ok(hWm.captureLandmark(engWp0, wps[0].id));
  host.units = host.units.filter((u) => u.id !== engWp0.id);

  // Garrison 2 units in fortified_ruin and damage it
  const ruin = ruins[0];
  const d1 = must(host.spawnUnit(0, 'droid', ruin.x, ruin.z));
  const r1 = must(host.spawnUnit(0, 'rocket', ruin.x, ruin.z));
  assert.equal(hWm.enterGarrison(d1, ruin.id), true);
  assert.equal(hWm.enterGarrison(r1, ruin.id), true);
  hWm.damageGarrison(ruin.id, 120);

  // Seal cryo_leak_0 via engineer, flash-boil cryo_leak_1
  const leak0 = hHz.cryoLeaks[0];
  const leak1 = hHz.cryoLeaks[1];
  const engSeal = must(host.spawnUnit(0, 'engineer', leak0.pumpX, leak0.pumpZ));
  assert.ok(hHz.sealCryoLeak(engSeal, leak0.id));
  assert.ok(hHz.triggerFlashBoil(leak1.x, leak1.z, 2.0) >= 1);

  // Destroy causeway & viaduct; collapse tunnel choke
  const causeway = causeways[0];
  assert.equal(hWm.destroyBridge(causeway.id), true);
  assert.equal(hWm.destroyBridge('viaduct_sync'), true);
  assert.equal(hostViaductLink.state, 'severed');
  const tunnel = tunnels[0];
  assert.equal(hWm.collapseChoke(tunnel.id), true);

  host.recalculateEconomy();
  const snap = host.packNetSnapshot(0);
  const snapWm = must(snap.worldMechanics) as {
    techLandmarks: unknown[][];
    garrisons: unknown[][];
    bridges: unknown[][];
    chokes: unknown[][];
  };
  const snapHz = must(snap.hazards) as { cryoLeaks: unknown[][] };

  // Check compact net snapshot entry budgets (4 entries per landmark, 6 per garrison, 3 per cryoLeak, 5 per bridge/choke)
  assert.ok(
    snapWm.techLandmarks.every((row) => row.length === 4),
    'Each landmark snapshot entry must be 4 elements'
  );
  assert.ok(
    snapWm.garrisons.every((row) => row.length === 6),
    'Each garrison snapshot entry must be 6 elements'
  );
  assert.ok(
    snapHz.cryoLeaks.every((row) => row.length === 3),
    'Each cryoLeak snapshot entry must carry 3 elements (with sealed)'
  );
  assert.ok(
    snapWm.bridges.every((row) => row.length === 5),
    'Each bridge snapshot entry must carry kind (5 elements)'
  );
  assert.ok(
    snapWm.chokes.every((row) => row.length === 5),
    'Each choke snapshot entry must carry kind (5 elements)'
  );
  assert.equal(snap.mutators?.sceneRules, true);

  assert.equal(guest.applyNetSnapshot(snap), true);

  // Verify substation & watch_post sync + radar fog
  const gSub0 = gWm.techLandmarks.find((l) => l.id === subs[0].id);
  const gSub1 = gWm.techLandmarks.find((l) => l.id === subs[1].id);
  const gWp0 = must(gWm.techLandmarks.find((l) => l.id === wps[0].id));
  assert.equal(gSub0?.owner, 0);
  assert.equal(gSub1?.captureTeam, 1);
  assert.equal(gSub1?.captureProgress, 0.42);
  assert.equal(gWm.getTeamPowerBonus(0), 60);
  assert.equal(gWp0.owner, 1);
  assert.equal(
    fogOf(guest).isWorldVisible(gWp0.x, gWp0.z),
    true,
    'Guest watch_post radar must reveal fog on applyNetSnapshot'
  );

  // Verify fortified_ruin sync (owner, hp, occupantCount, maxOccupants)
  const gRuin = gWm.garrisons.find((g) => g.id === ruin.id);
  assert.equal(gRuin?.owner, 0);
  assert.equal(gRuin?.hp, Math.round(ruin.hp));
  assert.equal(gRuin?.occupantCount, 2);
  assert.equal(gRuin?.maxOccupants, 3);
  assert.equal(gWm.getHudSummary(1).garrisons.find((g) => g.id === ruin.id)?.count, 2);

  // Verify sealed vs unsealed cryo leaks
  assert.equal(gHz.cryoLeaks.find((c) => c.id === leak0.id)?.sealed, true);
  assert.equal(gHz.cryoLeaks.find((c) => c.id === leak1.id)?.sealed, false);
  assert.ok((gHz.cryoLeaks.find((c) => c.id === leak1.id)?.steamTimer ?? 0) > 0);

  // Verify crossing kinds, collapsed tunnel, walkability & worldGraph link states
  const gCauseway = gWm.bridges.find((b) => b.id === causeway.id);
  const gViaduct = must(gWm.bridges.find((b) => b.id === 'viaduct_sync'));
  const gTunnel = must(gWm.collapsibleChokes.find((c) => c.id === tunnel.id));
  assert.equal(gCauseway?.kind, causeway.kind);
  assert.equal(gCauseway?.state, 'destroyed');
  assert.equal(gViaduct.kind, 'viaduct');
  assert.equal(gViaduct.state, 'destroyed');
  assert.equal(guestViaductLink.state, 'severed', 'Guest worldGraph viaduct link must become severed');
  assert.equal(gTunnel.kind, 'tunnel');
  assert.equal(gTunnel.state, 'collapsed');
  assert.equal(guest.map.walkGrid[gTunnel.tiles[0].idx], 0);

  // Verify bridge/causeway kind on shattered_causeway (has both 'bridge' and 'causeway')
  const hostCause = new Simulation({ mapId: 'shattered_causeway', enableAI: false });
  const guestCause = new Simulation({
    mapId: 'shattered_causeway',
    enableAI: false,
    isNetClient: true,
  });
  const hcWm = worldMech(hostCause);
  const gcWm = worldMech(guestCause);
  const realBridge = hcWm.bridges.find((b) => b.kind === 'bridge');
  const realCauseway = hcWm.bridges.find((b) => b.kind === 'causeway');
  assert.ok(realBridge && realCauseway);
  hcWm.destroyBridge(realBridge.id);
  hcWm.destroyBridge(realCauseway.id);
  assert.equal(guestCause.applyNetSnapshot(hostCause.packNetSnapshot(0)), true);
  assert.equal(gcWm.bridges.find((b) => b.id === realBridge.id)?.kind, 'bridge');
  assert.equal(gcWm.bridges.find((b) => b.id === realBridge.id)?.state, 'destroyed');
  assert.equal(gcWm.bridges.find((b) => b.id === realCauseway.id)?.kind, 'causeway');
  assert.equal(gcWm.bridges.find((b) => b.id === realCauseway.id)?.state, 'destroyed');

  // Hack viaduct & clear tunnel on host -> host & guest worldGraph viaduct links flip back to intact
  const engHack = must(host.spawnUnit(0, 'engineer', gViaduct.x, gViaduct.z));
  assert.ok(hWm.hackBridge(engHack, 'viaduct_sync'));
  assert.equal(hostViaductLink.state, 'intact', 'Hacked viaduct must restore worldGraph link to intact on host');
  assert.equal(hWm.clearChoke(tunnel.id), true);
  assert.equal(guest.applyNetSnapshot(host.packNetSnapshot(0)), true);
  assert.equal(gWm.bridges.find((b) => b.id === 'viaduct_sync')?.state, 'holo');
  assert.equal(guestViaductLink.state, 'intact', 'Hacked viaduct must restore worldGraph link to intact on guest');
  assert.equal(gWm.collapsibleChokes.find((c) => c.id === tunnel.id)?.state, 'cleared');

  // sceneRules: false mutator syncs through packNetSnapshot -> applyNetSnapshot even if guest started with default true
  const hostOff = new Simulation({
    mapId: 'orbital_graveyard',
    enableAI: false,
    mutators: { sceneRules: false },
  });
  const guestDefaultOn = new Simulation({
    mapId: 'orbital_graveyard',
    enableAI: false,
    localTeam: 1,
    isNetClient: true,
  });
  assert.equal(guestDefaultOn.applyNetSnapshot(hostOff.packNetSnapshot(0)), true);
  assert.equal(guestDefaultOn.mutators.sceneRules, false, 'applyNetSnapshot must sync sceneRules mutator from host');
});

test('Spectator Host opens Slot 0, hosts 6 human guests, routes Slot 0 cmds/ally-chat, and reclaims on toggle off', async () => {
  let maxPeersSeen = 5;
  const peers = new Map<string, { peerId: string; callsign: string }>();
  const guestNets = new Map<string, NetSession>();
  let hostNet!: NetSession;

  const hostRoom = makeFakeRoom('host-obs', {
    roomCode: 'MALF-OBS1',
    peers,
    async hostRoom() {
      return { roomCode: 'MALF-OBS1', peerId: 'host-obs' };
    },
    setMaxPeers(n) {
      maxPeersSeen = n;
    },
    getRttMs: () => 8,
    send(peerId, msg) {
      const target = guestNets.get(peerId);
      if (target) roomOf(target).onMessage?.('host-obs', msg);
    },
    broadcast(msg) {
      for (const peerId of peers.keys()) {
        const target = guestNets.get(peerId);
        if (target) roomOf(target).onMessage?.('host-obs', msg);
      }
      return peers.size;
    },
  });

  const makeGuest = (peerId: string, callsign: string) => {
    const guestRoom = makeFakeRoom(peerId, {
      getPeers: () => [{ peerId: 'host-obs', callsign: hostNet.callsign }],
      getRttMs: () => 8,
      sendToHost(msg) {
        roomOf(hostNet).onMessage?.(peerId, msg);
        return true;
      },
    });
    const g = new NetSession({ room: asRoomOption(guestRoom), callsign });
    g.role = 'guest';
    g.roomCode = 'MALF-OBS1';
    guestNets.set(peerId, g);
    return g;
  };

  const recordedCommands: Array<{ team: number; cmd: string; payload: unknown; peerId: string }> = [];
  const hostChats: ChatMessagePayload[] = [];
  let hostMatchStart: MatchStartPayload | null = null;
  hostNet = new NetSession({
    room: asRoomOption(hostRoom),
    callsign: 'CasterPrime',
    onChat: (m) => hostChats.push(m),
    onMatchStart: (p) => {
      hostMatchStart = p;
    },
    onCommand: (team, cmd, payload, peerId) => {
      recordedCommands.push({ team, cmd, payload, peerId });
    },
  });

  await hostNet.host('CasterPrime', { playerCount: 2 });
  assert.equal(hostNet.localTeam, 0);
  assert.equal(maxPeersSeen, 5);

  assert.equal(hostNet.setSpectatorHost(true), true);
  assert.equal(hostNet.isSpectatorHost, true);
  assert.equal(hostNet.localTeam, -1);
  assert.equal(maxPeersSeen, 6);
  assert.equal(must(hostNet.lobbyState).slots[0].type, 'open');

  // Connect 6 human guests into Slots 0..5
  const guestStarts = new Map<string, MatchStartPayload>();
  const guestChats = new Map<string, ChatMessagePayload[]>();
  const guests: NetSession[] = [];
  for (let i = 0; i < 6; i++) {
    const peerId = `guest-${i + 1}`;
    const g = makeGuest(peerId, `ProPlayer${i + 1}`);
    guestChats.set(peerId, []);
    g.onChat = (m) => must(guestChats.get(peerId)).push(m);
    g.onMatchStart = (p) => guestStarts.set(peerId, p);
    peers.set(peerId, { peerId, callsign: `ProPlayer${i + 1}` });
    roomOf(g).onPeerJoined?.({ peerId: 'host-obs' });
    guests.push(g);
  }

  const hostLobby = must(hostNet.lobbyState);
  assert.equal(hostLobby.slots.length, 6);
  assert.ok(hostLobby.slots.every((s) => s.type === 'human'));
  assert.equal(guests[0].localTeam, 0);
  assert.equal(guests[5].localTeam, 5);

  // Guest in Slot 0 can update their own slot and share alliance 1 with Guest 2 (while Guest 3 is alliance 2)
  assert.equal(guests[0].updateMySlot({ ready: true, faction: 'glassbone', allianceTeam: 1 }), true);
  assert.equal(guests[1].updateMySlot({ ready: true, allianceTeam: 1 }), true);
  assert.equal(guests[2].updateMySlot({ allianceTeam: 2 }), true);
  assert.equal(hostLobby.slots[0].faction, 'glassbone');
  assert.equal(hostLobby.slots[0].ready, true);

  // Spectator Host global chat stamps senderTeam = -1; Slot 0 ally chat routes to Host + ally, excluding enemies
  hostNet.sendChat('Welcome to the Grand Finals!');
  assert.equal(hostChats.at(-1)?.senderTeam, -1);
  assert.equal(must(guestChats.get('guest-1')).at(-1)?.senderTeam, -1);

  const allyPrevG3 = must(guestChats.get('guest-3')).length;
  guests[0].sendChat('Double rush north', 'ally');
  assert.equal(hostChats.at(-1)?.text, 'Double rush north', 'Spectator Host observes ally chat');
  assert.equal(must(guestChats.get('guest-2')).at(-1)?.text, 'Double rush north');
  assert.equal(must(guestChats.get('guest-3')).length, allyPrevG3, 'Enemy team must not receive Slot 0 ally chat');

  // Spectator Host launches live match with localTeam === -1; Host sendCommand blocked; Slot 0 guest cmds accepted
  hostNet.launchMatch();
  // Every peer reports its intro done, as main.ts does at match start when no intro plays (#108)
  hostNet.notifyIntroReady();
  guests.forEach((g) => g.notifyIntroReady());
  const hStart = must(hostMatchStart as MatchStartPayload | null);
  assert.equal(hStart.localTeam, -1);
  assert.equal(hStart.isSpectatorHost, true);
  assert.equal(must(guestStarts.get('guest-1')).localTeam, 0);
  assert.equal(must(guestStarts.get('guest-6')).localTeam, 5);

  assert.equal(hostNet.sendCommand('move', { unitIds: [1], x: 10, z: 10 }), false);
  assert.equal(recordedCommands.length, 0);

  assert.equal(guests[0].sendCommand('move', { unitIds: [42], x: 30, z: 40 }), true);
  assert.equal(recordedCommands.length, 1);
  assert.equal(recordedCommands[0].team, 0);
  assert.equal(recordedCommands[0].peerId, 'guest-1');

  // Toggle Spectator Host off on a room with open Slot 1 -> relocates Slot 0 guest cleanly and restores maxPeers=5
  const relocateRoom: TestRoom = { ...hostRoom, peers: new Map() };
  const h2Chats: ChatMessagePayload[] = [];
  const h2 = new NetSession({
    room: asRoomOption(relocateRoom),
    callsign: 'HostBack',
    onChat: (m) => h2Chats.push(m),
  });
  await h2.host('HostBack', { playerCount: 3 });
  assert.equal(h2.setSpectatorHost(true), true);
  const soloGuestRoom = makeFakeRoom('g-slot0', {
    getPeers: () => [],
    getRttMs: () => 5,
    sendToHost: (msg) => {
      roomOf(h2).onMessage?.('g-slot0', msg);
      return true;
    },
  });
  let kickedReason: string | null = null;
  const soloGuest = new NetSession({ room: asRoomOption(soloGuestRoom), callsign: 'Mover' });
  soloGuest.role = 'guest';
  soloGuest.onError = (e) => {
    kickedReason = e.message;
  };
  relocateRoom.send = (pid, m) => {
    if (pid === 'g-slot0') roomOf(soloGuest).onMessage?.('host-obs', m);
  };
  relocateRoom.broadcast = (m) => {
    roomOf(soloGuest).onMessage?.('host-obs', m);
    return 1;
  };
  relocateRoom.peers.set('g-slot0', { peerId: 'g-slot0', callsign: 'Mover' });
  roomOf(soloGuest).onPeerJoined?.({ peerId: 'host-obs' });
  assert.equal(soloGuest.localTeam, 0);

  assert.equal(h2.setSpectatorHost(false), true);
  assert.equal(kickedReason, null);
  assert.equal(h2.localTeam, 0);
  assert.equal(soloGuest.localTeam, 1, 'Guest in Slot 0 relocates to open Slot 1 when Host disables Spectator Host');
  assert.equal(maxPeersSeen, 5);
});

interface ReplayGuestEntry {
  net: NetSession;
  received: Array<{ bytes: Uint8Array; meta: Record<string, unknown> }>;
}

function makeReplayPair({ guestPeers = ['g-replay'] }: { guestPeers?: string[] } = {}) {
  const hostSentPackets: Array<{ peerId: string; msg: Record<string, unknown> }> = [];
  const guestSentPackets: Array<{ from: string; msg: Record<string, unknown> }> = [];
  const guests = new Map<string, ReplayGuestEntry>();
  const replayRequests: string[] = [];
  const hostRoom = makeFakeRoom('h-replay', {
    peers: new Map(guestPeers.map((id) => [id, { peerId: id, callsign: id }])),
    send(peerId, msg) {
      hostSentPackets.push({ peerId, msg });
      const g = guests.get(peerId);
      if (g) roomOf(g.net).onMessage?.('h-replay', msg);
    },
    broadcast(msg) {
      hostSentPackets.push({ peerId: '*', msg });
      for (const g of guests.values()) roomOf(g.net).onMessage?.('h-replay', msg);
      return guests.size;
    },
  });
  const hostNet = new NetSession({
    room: asRoomOption(hostRoom),
    callsign: 'Host',
    onReplayRequest: (id) => replayRequests.push(id),
  });
  hostNet.role = 'host';
  hostNet.inMatch = true;
  hostNet._peerToSlot.set('h-replay', 0);
  for (const [i, id] of guestPeers.entries()) {
    const received: Array<{ bytes: Uint8Array; meta: Record<string, unknown> }> = [];
    const room = makeFakeRoom(id, {
      getPeers: () => [{ peerId: 'h-replay', callsign: 'Host' }],
      sendToHost(msg) {
        guestSentPackets.push({ from: id, msg });
        roomOf(hostNet).onMessage?.(id, msg);
        return true;
      },
    });
    const net = new NetSession({
      room: asRoomOption(room),
      callsign: id,
      onReplayReceived: (bytes, meta) => {
        received.push({ bytes, meta });
      },
    });
    net.role = 'guest';
    net.inMatch = true;
    hostNet._peerToSlot.set(id, i + 1);
    guests.set(id, { net, received });
  }
  return { hostNet, guests, hostSentPackets, guestSentPackets, replayRequests };
}

function makeReplayBytes(n = 22_500): Uint8Array {
  const bytes = new Uint8Array(n);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 73 + (i >> 5)) & 0xff;
  return bytes;
}

test('NetSession transfers multi-chunk >16KB .malfreplay binary from Host to Guests losslessly & supports request_replay', () => {
  const { hostNet, guests, hostSentPackets, guestSentPackets, replayRequests } = makeReplayPair();
  const guest = must(guests.get('g-replay'));
  const replayBytes = makeReplayBytes();
  hostNet.onReplayRequest = (peerId) => {
    replayRequests.push(peerId);
    hostNet.sendReplayToGuests(replayBytes, { title: 'OnDemandTitle', mapId: 'rustbasin' }, peerId);
  };
  hostNet.markMatchOver();
  guest.net.markMatchOver();

  // Guest requests at its game over -> Host answers that peer with >=3 chunks -> exact byte parity
  assert.equal(guest.net.requestReplayFromHost(), true);
  assert.equal(guestSentPackets[0].msg.t, 'request_replay');
  assert.deepEqual(replayRequests, ['g-replay']);
  assert.ok(hostSentPackets.length >= 3, `Expected >=3 chunks for 22.5KB payload, got ${hostSentPackets.length}`);
  assert.equal(guest.received.length, 1);
  assert.equal(guest.received[0].meta.title, 'OnDemandTitle');
  assert.equal(Buffer.from(guest.received[0].bytes).equals(Buffer.from(replayBytes)), true);

  // Once a replay arrived the guest stops asking.
  assert.equal(guest.net.requestReplayFromHost(), false);
});

test('Issue #123: guests accept one replay per match, only after game over', () => {
  const { hostNet, guests } = makeReplayPair();
  const guest = must(guests.get('g-replay'));
  const bytes = makeReplayBytes(30_000);

  // Unsolicited transfer while the match runs (neither side over): dropped.
  hostNet.markMatchOver();
  assert.equal(hostNet.sendReplayToGuests(bytes, { title: 'Early' }, 'g-replay'), true);
  assert.equal(guest.received.length, 0, 'mid-match transfer is dropped');
  assert.equal(guest.net._replayRxBuffers.size, 0, 'mid-match chunks are not buffered');

  // A fresh match on the host side clears the served set; a guest that is over takes one transfer.
  hostNet._resetReplayDelivery();
  hostNet.markMatchOver();
  guest.net.markMatchOver();
  assert.equal(hostNet.sendReplayToGuests(bytes, { title: 'Final' }, 'g-replay'), true);
  assert.equal(guest.received.length, 1);
  assert.equal(guest.received[0].meta.title, 'Final');

  // The host sends each peer once per match; a duplicate forced through is dropped by the guest.
  assert.equal(hostNet.sendReplayToGuests(bytes, { title: 'Again' }, 'g-replay'), false);
  hostNet._replayServedPeers.clear();
  assert.equal(hostNet.sendReplayToGuests(bytes, { title: 'Duplicate' }), true);
  assert.equal(guest.received.length, 1, 'duplicate transfer is dropped');

  // A second transfer id interleaved with the first is ignored; only the first one completes.
  const g2 = must(makeReplayPair().guests.get('g-replay'));
  g2.net.markMatchOver();
  const mk = (transferId: string, index: number, total: number, data: string, meta?: Record<string, unknown>) => ({
    t: 'replay_chunk',
    transferId,
    index,
    total,
    data,
    meta,
  });
  const b64 = Buffer.from(bytes.subarray(0, 18_000)).toString('base64');
  const parts = [b64.slice(0, 12_000), b64.slice(12_000)];
  roomOf(g2.net).onMessage?.('h-replay', mk('7', 0, 2, parts[0], { title: 'first' }));
  roomOf(g2.net).onMessage?.('h-replay', mk('8', 0, 2, parts[0], { title: 'second' }));
  roomOf(g2.net).onMessage?.('h-replay', mk('8', 1, 2, parts[1]));
  assert.equal(g2.received.length, 0);
  roomOf(g2.net).onMessage?.('h-replay', mk('7', 1, 2, parts[1]));
  assert.equal(g2.received.length, 1);
  assert.equal(g2.received[0].meta.title, 'first');
});

test('Issue #123: malformed and oversized replay chunks are dropped', () => {
  const g = must(makeReplayPair().guests.get('g-replay'));
  g.net.markMatchOver();
  const send = (msg: Record<string, unknown>) => roomOf(g.net).onMessage?.('h-replay', { t: 'replay_chunk', ...msg });
  send({ transferId: '1', index: 0, total: 1, data: 'A'.repeat(12_004) }); // chunk larger than the chunk size
  send({ transferId: '1', index: 0, total: 1, data: '' }); // empty chunk
  send({ transferId: '1', index: 0, total: 257, data: 'AAAA' }); // more chunks than a guest accepts
  send({ transferId: '1', index: 3, total: 2, data: 'AAAA' }); // index out of range
  send({ transferId: '1', index: -1, total: 2, data: 'AAAA' });
  send({ transferId: '', index: 0, total: 1, data: 'AAAA' });
  send({ transferId: '1', index: 'x', total: 1, data: 'AAAA' });
  send({ transferId: '1', index: 0, total: 1, data: 42 });
  assert.equal(g.received.length, 0);
  assert.equal(g.net._replayRxBuffers.size, 0);
  // A well-formed chunk still lands afterwards.
  send({ transferId: '1', index: 0, total: 1, data: Buffer.from([1, 2, 3]).toString('base64') });
  assert.equal(g.received.length, 1);
  assert.deepEqual([...g.received[0].bytes], [1, 2, 3]);
});

test('Issue #123: a replay request the host cannot answer gets a refusal the guest sees, and the guest may ask again', () => {
  const { hostNet, guests, replayRequests } = makeReplayPair({ guestPeers: ['g-a', 'g-b', 'g-c'] });
  const refusals: string[] = [];
  for (const [id, g] of guests) {
    g.net.onReplayUnavailable = (reason) => refusals.push(`${id}:${reason}`);
    g.net.markMatchOver();
  }
  hostNet.markMatchOver();

  const ga = must(guests.get('g-a'));
  const gb = must(guests.get('g-b'));
  const gc = must(guests.get('g-c'));

  // No replay to send (not recorded, export refused, or it changed while exporting).
  assert.equal(ga.net.requestReplayFromHost(), true);
  assert.deepEqual(replayRequests, ['g-a']);
  hostNet.answerReplayRequests(['g-a'], null);
  assert.deepEqual(refusals, ['g-a:unavailable']);
  assert.deepEqual(hostNet.pendingReplayRequests(), [], 'a refused request is forgotten');
  assert.equal(ga.net.requestReplayFromHost(), true, 'the guest may ask again');
  assert.deepEqual(replayRequests, ['g-a', 'g-a'], 'and the host hears it again');

  // Too large for a guest: refused, nothing sent.
  const tooLarge = new Uint8Array(Math.floor((MAX_REPLAY_TRANSFER_CHUNKS * REPLAY_CHUNK_B64_SIZE * 3) / 4) + 1);
  assert.equal(gb.net.requestReplayFromHost(), true);
  hostNet.answerReplayRequests(['g-b'], tooLarge);
  assert.deepEqual(refusals, ['g-a:unavailable', 'g-b:too_large']);
  assert.equal(gb.received.length, 0);

  // Sent once; a later request from the same guest is told so instead of left waiting.
  assert.equal(gc.net.requestReplayFromHost(), true);
  hostNet.answerReplayRequests(['g-c'], makeReplayBytes(200), { title: 'T' });
  assert.equal(gc.received.length, 1);
  gc.net._replayAccepted = false;
  assert.equal(gc.net.requestReplayFromHost(), true);
  assert.deepEqual(refusals, ['g-a:unavailable', 'g-b:too_large', 'g-c:already_sent']);

  // An unknown reason from the wire reads as unavailable; a refusal before game over is dropped.
  roomOf(ga.net).onMessage?.('h-replay', { t: 'replay_unavailable', reason: '__proto__' });
  assert.equal(refusals.at(-1), 'g-a:unavailable');
  ga.net._resetReplayDelivery();
  const before = refusals.length;
  roomOf(ga.net).onMessage?.('h-replay', { t: 'replay_unavailable', reason: 'too_large' });
  assert.equal(refusals.length, before);
});

test('Issue #123: a guest counts the replay as received only once it is imported', async () => {
  const { hostNet, guests } = makeReplayPair({ guestPeers: ['g-a', 'g-b'] });
  const bytes = makeReplayBytes(30_000);
  hostNet.markMatchOver();

  // A synchronous refusal from the importer: not accepted, the guest may ask again.
  const a = must(guests.get('g-a'));
  a.net.markMatchOver();
  a.net.onReplayReceived = () => false;
  assert.equal(hostNet.sendReplayToGuests(bytes, {}, 'g-a'), true);
  assert.equal(a.net._replayAccepted, false);
  assert.equal(a.net.requestReplayFromHost(), true);

  // An asynchronous import: while it runs, requests and further transfers wait.
  const b = must(guests.get('g-b'));
  b.net.markMatchOver();
  let finish!: (ok: boolean) => void;
  const imported: number[] = [];
  b.net.onReplayReceived = (data) => {
    imported.push(data.byteLength);
    return new Promise<boolean>((resolve) => {
      finish = resolve;
    });
  };
  assert.equal(hostNet.sendReplayToGuests(bytes, {}, 'g-b'), true);
  assert.equal(b.net._replayImporting, true);
  assert.equal(b.net.requestReplayFromHost(), false, 'no request while the import runs');
  hostNet._replayServedPeers.delete('g-b');
  hostNet.sendReplayToGuests(bytes, {}, 'g-b');
  assert.deepEqual(imported, [30_000], 'a second transfer during the import is dropped');

  // The import fails: the guest may ask again and takes the next transfer.
  finish(false);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(b.net._replayAccepted, false);
  assert.equal(b.net._replayImporting, false);
  assert.equal(b.net.requestReplayFromHost(), true);

  // The next import succeeds: now the replay is the match's, and the guest stops asking.
  b.net.onReplayReceived = async () => true;
  hostNet._replayServedPeers.delete('g-b');
  assert.equal(hostNet.sendReplayToGuests(bytes, {}, 'g-b'), true);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(b.net._replayAccepted, true);
  assert.equal(b.net.requestReplayFromHost(), false);

  // The same transfer sent again after the replay was accepted is not delivered a second time.
  let again = 0;
  b.net.onReplayReceived = () => {
    again++;
    return true;
  };
  const sameId = b.net._replayRxTransferId;
  assert.ok(sameId, 'the accepted transfer id is kept');
  roomOf(b.net).onMessage?.('h-replay', {
    t: 'replay_chunk',
    transferId: sameId,
    index: 0,
    total: 1,
    data: Buffer.from([7, 7, 7]).toString('base64'),
  });
  assert.equal(again, 0);

  // A rejected import counts as a failure too.
  const { hostNet: h2, guests: g2 } = makeReplayPair();
  const c = must(g2.get('g-replay'));
  h2.markMatchOver();
  c.net.markMatchOver();
  const errors: Error[] = [];
  c.net.onError = (e) => errors.push(e);
  c.net.onReplayReceived = () => Promise.reject(new Error('corrupt replay'));
  h2.sendReplayToGuests(bytes, {}, 'g-replay');
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(c.net._replayAccepted, false);
  assert.equal(c.net.requestReplayFromHost(), true);
});

test('Issue #123: the host answers each slotted guest one replay request per match and refuses oversized replays', () => {
  const { hostNet, guests, replayRequests } = makeReplayPair({ guestPeers: ['g-a', 'g-b'] });
  const ga = must(guests.get('g-a'));
  const gb = must(guests.get('g-b'));
  // A guest that is not over yet does not ask.
  assert.equal(ga.net.requestReplayFromHost(), false);
  ga.net.markMatchOver();
  gb.net.markMatchOver();

  // Requests that arrive before the host's match is over are kept, not answered.
  assert.equal(ga.net.requestReplayFromHost(), true);
  assert.deepEqual(replayRequests, []);
  assert.deepEqual(hostNet.pendingReplayRequests(), ['g-a']);

  hostNet.markMatchOver();
  assert.equal(ga.net.requestReplayFromHost(), true, 'guest may ask again');
  assert.equal(gb.net.requestReplayFromHost(), true);
  assert.equal(gb.net.requestReplayFromHost(), true);
  assert.deepEqual(replayRequests, ['g-b'], 'repeated requests reach the app once per peer');
  assert.deepEqual(hostNet.pendingReplayRequests().sort(), ['g-a', 'g-b']);

  // A peer without a slot is never answered.
  roomOf(hostNet).onMessage?.('stranger', { t: 'request_replay' });
  assert.deepEqual(replayRequests, ['g-b']);
  assert.ok(!hostNet.pendingReplayRequests().includes('stranger'));

  // Serving marks the peer; it drops out of the pending list and is not sent again.
  assert.equal(hostNet.sendReplayToGuests(makeReplayBytes(100), {}, 'g-a'), true);
  assert.deepEqual(hostNet.pendingReplayRequests(), ['g-b']);
  assert.equal(ga.received.length, 1);

  // Over the guest's chunk ceiling: nothing is sent and the caller is told.
  const limitBytes = Math.floor((MAX_REPLAY_TRANSFER_CHUNKS * REPLAY_CHUNK_B64_SIZE * 3) / 4);
  assert.equal(replayTransferChunkCount(limitBytes), MAX_REPLAY_TRANSFER_CHUNKS);
  assert.equal(replayFitsGuestTransfer(limitBytes), true);
  assert.equal(replayFitsGuestTransfer(limitBytes + 1), false);
  assert.equal(hostNet.sendReplayToGuests(new Uint8Array(limitBytes + 1), {}, 'g-b'), false);
  assert.equal(gb.received.length, 0);
  assert.deepEqual(hostNet.pendingReplayRequests(), ['g-b']);
});

test('Issue #123: a guest cannot send the host-only aiTakeover command', () => {
  const net = new NetSession();
  const received: Array<{ team: number; cmd: string }> = [];
  net.onCommand = (team, cmd) => {
    received.push({ team, cmd });
  };
  net.inMatch = true;
  net._peerToSlot.set('peer-guest', 1);
  net._handleGuestCommand('peer-guest', { cmd: 'aiTakeover', payload: { difficulty: 'brutal' } });
  assert.deepEqual(received, []);
  net._handleGuestCommand('peer-guest', { cmd: 'stop', payload: { unitIds: [1] } });
  assert.deepEqual(received, [{ team: 1, cmd: 'stop' }]);
});

/** A spectator host and `n` guests wired through in-memory rooms. */
async function makeSpectatorRoom(n: number, { playerCount = n }: { playerCount?: number } = {}) {
  const peers = new Map<string, { peerId: string; callsign: string }>();
  const guestNets = new Map<string, NetSession>();
  const kicked: string[] = [];
  let hostNet!: NetSession;
  const hostRoom = makeFakeRoom('host-spec', {
    roomCode: 'MALF-SPEC',
    peers,
    async hostRoom() {
      return { roomCode: 'MALF-SPEC', peerId: 'host-spec' };
    },
    setMaxPeers() {},
    getRttMs: () => 5,
    send(peerId, msg) {
      if (msg.t === 'kicked') kicked.push(peerId);
      const target = guestNets.get(peerId);
      if (target) roomOf(target).onMessage?.('host-spec', msg);
    },
    broadcast(msg) {
      for (const id of peers.keys()) {
        const target = guestNets.get(id);
        if (target) roomOf(target).onMessage?.('host-spec', msg);
      }
      return peers.size;
    },
  });
  hostNet = new NetSession({ room: asRoomOption(hostRoom), callsign: 'Caster' });
  await hostNet.host('Caster', { playerCount });
  assert.equal(hostNet.updateMySlot({ faction: 'chitin' }), true);
  assert.equal(hostNet.setSpectatorHost(true), true);
  const guests: NetSession[] = [];
  for (let i = 0; i < n; i++) {
    const peerId = `spec-g${i}`;
    const room = makeFakeRoom(peerId, {
      getPeers: () => [{ peerId: 'host-spec', callsign: 'Caster' }],
      getRttMs: () => 5,
      sendToHost(msg) {
        roomOf(hostNet).onMessage?.(peerId, msg);
        return true;
      },
    });
    const g = new NetSession({ room: asRoomOption(room), callsign: `Player${i}` });
    g.role = 'guest';
    g.roomCode = 'MALF-SPEC';
    guestNets.set(peerId, g);
    peers.set(peerId, { peerId, callsign: `Player${i}` });
    roomOf(g).onPeerJoined?.({ peerId: 'host-spec' });
    guests.push(g);
  }
  return { hostNet, guests, kicked };
}

test('Issue #123: toggling spectator host off in a full room kicks the slot 0 guest and restores the host faction', async () => {
  const { hostNet, guests, kicked } = await makeSpectatorRoom(6, { playerCount: 6 });
  const slots = must(hostNet.lobbyState).slots;
  assert.ok(
    slots.every((sl) => sl.type === 'human' && sl.peerId !== 'host-spec'),
    'six guests fill every slot'
  );
  assert.equal(guests[0].updateMySlot({ faction: 'glassbone' }), true);
  assert.equal(slots[0].faction, 'glassbone');

  assert.equal(hostNet.setSpectatorHost(false), true);
  assert.deepEqual(kicked, ['spec-g0'], 'no open or AI slot: the slot 0 guest is told to leave');
  assert.equal(hostNet.isSpectatorHost, false);
  assert.equal(hostNet.localTeam, 0);
  assert.equal(slots[0].peerId, 'host-spec');
  assert.equal(slots[0].faction, 'chitin', 'the host gets its own faction back, not the guest pick');
  assert.equal(hostNet._peerToSlot.has('spec-g0'), false);
  for (let i = 1; i < 6; i++) {
    assert.equal(slots[i].peerId, `spec-g${i}`, `guest ${i} keeps slot ${i}`);
    assert.equal(hostNet._peerToSlot.get(`spec-g${i}`), i);
  }
});

for (const n of [2, 3]) {
  test(`Issue #123: a spectator-hosted match with ${n} guests ends with the right result for each guest and records every team`, async () => {
    const { hostNet, guests } = await makeSpectatorRoom(n);
    // 2 guests: 1v1. 3 guests: guests 0 and 1 share alliance 3 against guest 2 in alliance 1, so the
    // winning alliance id (1) is also the id of a losing team.
    const alliances = n === 2 ? [1, 2] : [3, 3, 1];
    if (n > 2) assert.equal(hostNet.updateLobbyConfig({ mapId: 'quadrant_megaplex' }), true);
    guests.forEach((g, i) => assert.equal(g.updateMySlot({ ready: true, allianceTeam: alliances[i] }), true));

    let hostStart: MatchStartPayload | null = null;
    const guestStarts: MatchStartPayload[] = [];
    hostNet.onMatchStart = (p) => {
      hostStart = p;
    };
    guests.forEach((g, i) => {
      g.onMatchStart = (p) => {
        guestStarts[i] = p;
      };
    });
    hostNet.launchMatch();
    // Every peer reports its intro done, as main.ts does at match start when no intro plays (#108)
    hostNet.notifyIntroReady();
    guests.forEach((g) => g.notifyIntroReady());
    const startPayload = must(hostStart as MatchStartPayload | null);
    assert.equal(startPayload.localTeam, -1);
    assert.equal(startPayload.isSpectatorHost, true);

    const cfg = startPayload.matchConfig;
    const mkSim = (localTeam: number, isNetClient: boolean) =>
      new Simulation(
        generateMap(cfg.mapId, startPayload.mapSeed, cfg.procedural?.enabled ? cfg.procedural : undefined),
        {
          ...cfg,
          slots: cfg.slots,
          localTeam,
          isNetClient,
          enableAI: !isNetClient,
        } as unknown as ConstructorParameters<typeof Simulation>[1]
      );
    const hostSim = mkSim(-1, false);
    const guestSims = guests.map((_, i) => mkSim(guestStarts[i].localTeam, true));
    assert.deepEqual(
      guestStarts.map((p) => p.localTeam),
      guests.map((_, i) => i)
    );

    // The host records what main.ts records: every guest command at the host's tick.
    const rm = new ReplayManager();
    rm.startRecording({
      mapId: cfg.mapId,
      seed: startPayload.mapSeed,
      teams: hostSim.teams.map((t) => ({
        id: t.id,
        allianceTeam: t.allianceTeam,
        isHuman: t.isHuman,
      })),
      localTeam: -1,
    });
    hostNet.onCommand = (team, cmd, payload) => {
      rm.recordCommand(hostSim.tick, team, cmd, payload);
      hostSim.executeNetCommand(team, cmd, payload);
    };
    guests.forEach((g, i) => {
      g.onSnapshot = (snap) => guestSims[i].applyNetSnapshot(snap as NetSnapshot);
    });

    guests.forEach((g, i) => {
      const unit = hostSim.units.find((u) => u.team === i);
      assert.ok(unit, `team ${i} has a unit`);
      assert.equal(g.sendCommand('move', { unitIds: [unit.id], wx: unit.x + 2, wz: unit.z }), true);
    });
    assert.equal(
      hostNet.sendCommand('move', { unitIds: [1], wx: 1, wz: 1 }),
      false,
      'the spectator host issues no orders'
    );

    // End the match: every entity of alliance `losing` is destroyed on the host.
    const losingTeams = hostSim.teams.filter((t) => t.allianceTeam === alliances[0]).map((t) => t.id);
    for (let tick = 0; tick < 400 && !hostSim.gameOver; tick++) {
      for (const u of hostSim.units) if (losingTeams.includes(u.team)) u.hp = 0;
      for (const b of hostSim.buildings) if (losingTeams.includes(b.team)) b.hp = 0;
      hostSim.step(SIM_DT);
      rm.advanceTick(hostSim.tick);
      if (tick % 4 === 0) hostNet.broadcastSnapshot(asSimLike(hostSim), { force: true });
    }
    assert.equal(hostSim.gameOver, true, 'the match ends');
    hostNet.broadcastSnapshot(asSimLike(hostSim), { force: true });

    if (n === 3) assert.equal(hostSim.winner, 1, 'sim.winner holds alliance 1, which is also losing team 1');
    type WinnerArg = Parameters<typeof resolveMatchWinner>[0];
    const resolved = resolveMatchWinner(hostSim as unknown as WinnerArg);
    const winningTeams = hostSim.teams.filter((t) => t.allianceTeam !== alliances[0]).map((t) => t.id);
    assert.deepEqual(resolved.winningTeams, winningTeams);
    guestSims.forEach((gs, i) => {
      assert.equal(gs.gameOver, true, `guest ${i} sees the match end`);
      const result = resolveMatchWinner(gs as unknown as WinnerArg);
      assert.deepEqual(result.winningTeams, winningTeams, `guest ${i} sees the same winners`);
      assert.equal(result.winningTeams.includes(i), !losingTeams.includes(i), `guest ${i} sees the right result`);
    });

    const replay = rm.stopRecording(hostSim.tick, { ...resolved });
    const teamsWithCommands = [...new Set(replay.commands.map((c) => c.team))].sort();
    assert.deepEqual(
      teamsWithCommands,
      guests.map((_, i) => i),
      'the host replay holds every team commands'
    );
    assert.deepEqual(must(replay.summary).winningTeams, winningTeams);
  });
}

test('A guest hears its yard hit once: the snapshot path keeps the ping but does not voice under_attack for the yard (#127)', () => {
  // Guest's own yard takes damage on the host
  {
    const { hostSim: host, guestSim: guest } = makeTwoHumanRustbasinPair({ applyInitialSnap: true });
    const hYard = must(host.buildings.find((b) => b.team === 1 && b.type === 'yard'));
    hYard.hp -= 50;
    guest.applyNetSnapshot(host.packNetSnapshot(0));
    const ev = guest.drainAudioEvents().find((e) => e.kind === 'announce' && e.cue === 'under_attack');
    assert.ok(ev, 'yard hit keeps the announce event (ping sound, toast, combat music)');
    assert.equal(ev.pingKind, 'attack');
    assert.equal(ev.voiced, false, 'yard_under_attack owns the yard voice on the guest too');
    assert.ok(
      guest.alertPings.some((p) => p.kind === 'attack'),
      'radar ping is kept'
    );
  }

  // Any other guest building is still voiced
  {
    const { hostSim: host, guestSim: guest } = makeTwoHumanRustbasinPair({ applyInitialSnap: true });
    const hYard = must(host.buildings.find((b) => b.team === 1 && b.type === 'yard'));
    const other = host.buildings.find((b) => b.team === 1 && b.type !== 'yard');
    const target =
      other ||
      host.placeBuilding(1, 'power', Math.floor(hYard.x / TILE_SIZE) + 5, Math.floor(hYard.z / TILE_SIZE) - 6, {
        free: true,
        instant: true,
      });
    assert.ok(target, 'need a non-yard guest building');
    guest.applyNetSnapshot(host.packNetSnapshot(0));
    guest.drainAudioEvents();
    target.hp -= 50;
    guest.applyNetSnapshot(host.packNetSnapshot(0));
    const ev = guest.drainAudioEvents().find((e) => e.kind === 'announce' && e.cue === 'under_attack');
    assert.ok(ev, 'non-yard hit emits under_attack');
    assert.notEqual(ev.voiced, false, 'non-yard hit is voiced');
  }
});

test('Issue #172: jitter-buffer interpolation smoothly advances guest sim.time, unit poses & building articulated state', () => {
  const { hostSim, guestSim } = makeTwoHumanRustbasinPair();

  // Place a turret, gate, and launchpad on host for articulated state interpolation
  const hYard = must(hostSim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  assert.ok(
    placeNearAnchor(hostSim, 0, 'power', hYard) &&
      placeNearAnchor(hostSim, 0, 'refinery', hYard) &&
      placeNearAnchor(hostSim, 0, 'droidbay', hYard) &&
      placeNearAnchor(hostSim, 0, 'radar', hYard)
  );
  const turret = placeNearAnchor(hostSim, 0, 'turret', hYard);
  const gate = placeNearAnchor(hostSim, 0, 'wallgate', hYard);
  const pad = placeNearAnchor(hostSim, 0, 'launchpad', hYard);
  assert.ok(turret && gate && pad, 'Must place turret, wallgate, and launchpad');

  const unit = must(hostSim.units.find((u) => u.team === 0));

  // Wire mock NetSession host <-> guest
  let hostNet!: NetSession;
  let guestNet!: NetSession;
  const peers = new Map([['guest-1', { peerId: 'guest-1', callsign: 'Guest' }]]);
  const hostRoom = makeFakeRoom('host-1', {
    peers,
    send(peerId, msg) {
      if (peerId === 'guest-1') roomOf(guestNet).onMessage?.('host-1', msg);
    },
    broadcast(msg) {
      roomOf(guestNet).onMessage?.('host-1', msg);
      return 1;
    },
  });
  const guestRoom = makeFakeRoom('guest-1', {
    getPeers: () => [{ peerId: 'host-1', callsign: 'Host' }],
    sendToHost(msg) {
      roomOf(hostNet).onMessage?.('guest-1', msg);
      return true;
    },
  });

  hostNet = new NetSession({ room: asRoomOption(hostRoom), callsign: 'Host' });
  hostNet.role = 'host';
  hostNet.inMatch = true;
  guestNet = new NetSession({
    room: asRoomOption(guestRoom),
    callsign: 'Guest',
    onSnapshot: (snap) => guestSim.applyNetSnapshot(snap as NetSnapshot),
  });
  guestNet.role = 'guest';
  guestNet.inMatch = true;

  // Frame 0: initial snapshot
  hostNet.broadcastSnapshot(asSimLike(hostSim), { force: true, now: 1000 });
  assert.equal(guestNet.getSnapshotBuffer().length, 1);

  // Activate smoothing via first stepNetClient call
  guestSim.stepNetClient(0.016, guestNet.getSnapshotBuffer());
  const startTime = guestSim.time;
  const gTurret = guestSim.buildings.find((b) => b.id === turret.id);
  const gGate = guestSim.buildings.find((b) => b.id === gate.id);
  const gPad = guestSim.buildings.find((b) => b.id === pad.id);
  const gUnit = guestSim.units.find((u) => u.id === unit.id);
  assert.ok(gTurret && gGate && gPad && gUnit);

  const unitStartX = unit.x;
  const turretStartYaw = gTurret.turretYaw;

  // Host advances 80 ms (4 ticks? 2 ticks = 0.1s), moves unit and articulates turret/gate/launchpad
  hostSim.step(SIM_DT);
  hostSim.step(SIM_DT);
  unit.x = unitStartX + 4.0;
  turret.turretYaw = 1.4;
  gate.gateOpen = 1.0;
  pad.catchCarriageY = 12.5;
  pad.catchArmClose = 0.95;
  hostNet.broadcastSnapshot(asSimLike(hostSim), { force: true, now: 1100 });

  // Host advances another 100 ms so buffer holds [t0, t1, t2]
  hostSim.step(SIM_DT);
  hostSim.step(SIM_DT);
  unit.x = unitStartX + 8.0;
  turret.turretYaw = 2.0;
  hostNet.broadcastSnapshot(asSimLike(hostSim), { force: true, now: 1200 });

  assert.equal(guestNet.getSnapshotBuffer().length, 3);
  // After snapshot arrival, guestSim.time must NOT have jumped straight to 0.20s
  assert.ok(guestSim.time < 0.15, `guestSim.time (${guestSim.time}) must stay smooth rather than jumping to 0.20`);
  // applyNetSnapshot must store _net* targets rather than overwriting turretYaw/gateOpen/catch* directly
  assert.equal(gTurret.turretYaw, turretStartYaw, 'applyNetSnapshot must not snap turretYaw directly');
  assert.equal(gGate.gateOpen, 0, 'applyNetSnapshot must not snap gateOpen directly');
  assert.ok(Math.abs(must(gPad.catchCarriageY) - 2.2) < 0.01, 'applyNetSnapshot must not snap catchCarriageY directly');

  const times = [guestSim.time];
  const unitXs = [gUnit.x];
  for (let f = 0; f < 8; f++) {
    guestSim.stepNetClient(0.016, guestNet.getSnapshotBuffer());
    assert.equal(gUnit.x, gUnit._netX, 'jitter interpolation must not be chased a second time');
    times.push(guestSim.time);
    unitXs.push(gUnit.x);
  }

  // Verify guestSim.time advances smoothly and monotonically across intermediate frames
  for (let i = 1; i < times.length; i++) {
    assert.ok(
      times[i] > times[i - 1],
      `guestSim.time must advance smoothly frame ${i}: ${times[i - 1]} -> ${times[i]}`
    );
    assert.ok(times[i] - times[i - 1] < 0.03, `step must be smooth (<30ms), got ${times[i] - times[i - 1]}`);
  }
  // Verify unit and building articulated values interpolated smoothly toward host targets
  assert.ok(gUnit.x > unitStartX + 0.5 && gUnit.x < unitStartX + 8.0, `unit.x interpolated (${gUnit.x})`);
  assert.ok(gTurret.turretYaw > 0.2, `turretYaw smoothed toward target (${gTurret.turretYaw})`);
  assert.ok(gGate.gateOpen > 0.2 && gGate.gateOpen <= 1.0, `gateOpen smoothed (${gGate.gateOpen})`);
  assert.ok(must(gPad.catchCarriageY) > 3.0, `catchCarriageY smoothed (${gPad.catchCarriageY})`);
  assert.ok(must(gPad.catchArmClose) > 0.3, `catchArmClose smoothed (${gPad.catchArmClose})`);
  assert.ok(startTime >= 0);
});

test('Issue #173: delta pack omits unchanged static/idle entities; applyNetSnapshot refuses a raw delta', () => {
  const { hostSim, guestSim } = makeTwoHumanRustbasinPair();

  const baseSnap = hostSim.packNetSnapshot(0);
  baseSnap.netSeq = 1;
  assert.equal(guestSim.applyNetSnapshot(baseSnap), true);

  // Mutate one unit's position, spawn a new unit, kill another unit, and leave remaining entities idle
  const uMove = hostSim.units.find((u) => u.team === 0);
  const uKill = hostSim.units.find((u) => u.team === 1);
  assert.ok(uMove && uKill);
  const movedTargetX = uMove.x + 3.5;
  const movedTargetZ = uMove.z - 2.0;
  uMove.x = movedTargetX;
  uMove.z = movedTargetZ;
  uKill.hp = 0;
  const spawned = hostSim.spawnUnit(0, 'scout', uMove.x + 2, uMove.z + 2, 0.5);
  assert.ok(spawned);
  hostSim.tick += 1;
  hostSim.time += SIM_DT;

  const fullSnap = hostSim.packNetSnapshot(0);
  const deltaSnap = hostSim.packNetSnapshot(0, baseSnap) as NetSnapshotDelta;

  assert.equal(deltaSnap.delta, true, 'Delta pack must mark delta: true');
  assert.equal(deltaSnap.baseNetSeq, 1, 'Delta must reference baseline netSeq');
  assert.ok(
    deltaSnap.buildings.length === 0,
    `Unchanged idle buildings must be omitted from delta (got ${deltaSnap.buildings.length})`
  );
  assert.ok(
    deltaSnap.scrapFields.length === 0,
    `Unchanged scrapFields must be omitted from delta (got ${deltaSnap.scrapFields.length})`
  );
  assert.ok(
    deltaSnap.salvageNodes.length === 0,
    `Unchanged salvageNodes must be omitted from delta (got ${deltaSnap.salvageNodes.length})`
  );
  assert.deepEqual(deltaSnap.removedUnits, [uKill.id], 'Removed unit ID must be listed in removedUnits');

  // Moved unit entry must be a sparse column patch omitting static fields (type, team, maxHp)
  const moveEntry = deltaSnap.units.find((r) => r[0] === uMove.id);
  assert.ok(moveEntry && Array.isArray(moveEntry[1]), 'Changed existing unit must be encoded as sparse patch');
  const patchCols = new Set<unknown>();
  for (let i = 0; i < moveEntry[1].length; i += 2) patchCols.add(moveEntry[1][i]);
  assert.equal(patchCols.has(1), false, 'Static field type (col 1) must be omitted');
  assert.equal(patchCols.has(2), false, 'Static field team (col 2) must be omitted');
  assert.equal(patchCols.has(8), false, 'Static field maxHp (col 8) must be omitted');
  assert.equal(patchCols.has(3), true, 'Changed x (col 3) must be present');
  assert.equal(patchCols.has(5), true, 'Changed z (col 5) must be present');

  // Newly created unit must be encoded as a full row
  const spawnedEntry = deltaSnap.units.find((r) => r[0] === spawned.id);
  assert.ok(spawnedEntry && !Array.isArray(spawnedEntry[1]) && spawnedEntry[1] === 'scout');

  // Delta payload must be significantly smaller than full keyframe
  const deltaBytes = JSON.stringify(deltaSnap).length;
  const fullBytes = JSON.stringify(fullSnap).length;
  assert.ok(deltaBytes < fullBytes * 0.6, `Delta (${deltaBytes}B) must be much smaller than full (${fullBytes}B)`);

  // NetSession rebuilds every delta into a full snapshot before the sim sees it; a raw delta is refused.
  const guestBefore = JSON.stringify(guestSim.units.map((u) => u.id));
  assert.equal(guestSim.applyNetSnapshot(deltaSnap), false, 'a raw delta must be refused');
  assert.equal(JSON.stringify(guestSim.units.map((u) => u.id)), guestBefore, 'a refused delta changes nothing');
});

test('Issue #173: shared binary snapshot per broadcast, chunking over 16KB, baseline acks & full-keyframe fallback', () => {
  const hostSim = new Simulation(generateMap('rustbasin'), {
    localTeam: 0,
    isNetClient: false,
    enableAI: false,
  });

  // 1. Test P2PRoom single serialization + chunking via NetSession.broadcastSnapshot
  const p2pHost = new P2PRoom();
  p2pHost.role = 'host';
  p2pHost.localPeerId = 'host-p2p';

  const sentByPeer: Record<string, Array<string | ArrayBuffer>> = { g1: [], g2: [] };
  const mkDc = (bucket: Array<string | ArrayBuffer>) => ({
    readyState: 'open',
    send(str: string | ArrayBuffer) {
      bucket.push(str);
    },
    close() {},
  });
  attachFakeP2PPeer(p2pHost, 'g1', mkDc(sentByPeer.g1));
  attachFakeP2PPeer(p2pHost, 'g2', mkDc(sentByPeer.g2));

  Object.assign(p2pHost, { isObserver: () => true });
  const hostNet = new NetSession({ room: p2pHost as unknown as NetSessionOptions['room'], callsign: 'Host' });
  hostNet.role = 'host';
  hostNet.inMatch = true;

  const { result: ok, calls: stringifyCalls } = countJsonStringify(() =>
    hostNet.broadcastSnapshot(asSimLike(hostSim), { force: true, now: 1000 })
  );
  assert.equal(ok, true);
  assert.equal(stringifyCalls, 0, 'the snapshot path must not stringify data');
  assert.ok(sentByPeer.g1[0] instanceof ArrayBuffer);
  for (let i = 0; i < sentByPeer.g1.length; i++) {
    assert.equal(sentByPeer.g1[i], sentByPeer.g2[i], 'the same encoded frame is shared across peers');
  }
  assert.equal(sentByPeer.g1.length, sentByPeer.g2.length);
  assert.ok(hostNet.stats.lastSnapshotBytes > 0);

  // Test chunking over CHUNK_THRESHOLD_CHARS with pre-serialized frame
  sentByPeer.g1.length = 0;
  sentByPeer.g2.length = 0;
  const bigFrame = JSON.stringify({ __p2p: 'app', payload: { t: 'test', pad: 'x'.repeat(20000) } });
  const chunkedSent = p2pHost.broadcastSerialized(bigFrame);
  assert.equal(chunkedSent, 2);
  assert.ok(sentByPeer.g1.length >= 2, 'Large pre-serialized frame must chunk across DataChannel');
  assert.equal(JSON.parse(String(sentByPeer.g1[0])).__p2p, 'chunk');

  // 2. Test baseline acks & automatic full-keyframe fallback on missed baseline and reconnect
  const wireToGuest: Record<string, Array<NetSnapshot | NetSnapshotDelta>> = { g1: [], g2: [] };
  const guestSessions: Record<string, NetSession> = {};
  const mockPeers = new Map([
    ['g1', { peerId: 'g1', callsign: 'G1' }],
    ['g2', { peerId: 'g2', callsign: 'G2' }],
  ]);
  let hostAckSession!: NetSession;
  const mockHostRoom = makeFakeRoom('host-1', {
    peers: mockPeers,
    getRttMs: () => 5,
    send(pid, msg) {
      if (msg.t === 'snap') wireToGuest[pid].push(msg.snap as NetSnapshot | NetSnapshotDelta);
      roomOf(guestSessions[pid]).onMessage?.('host-1', msg);
      return true;
    },
    broadcast(msg) {
      for (const pid of mockPeers.keys()) {
        wireToGuest[pid].push(msg.snap as NetSnapshot | NetSnapshotDelta);
        roomOf(guestSessions[pid]).onMessage?.('host-1', msg);
      }
      return mockPeers.size;
    },
  });
  hostAckSession = new NetSession({ room: asRoomOption(mockHostRoom), callsign: 'Host' });
  hostAckSession.role = 'host';
  hostAckSession.inMatch = true;

  for (const pid of ['g1', 'g2']) {
    const gRoom = makeFakeRoom(pid, {
      getPeers: () => [{ peerId: 'host-1', callsign: 'Host' }],
      getRttMs: () => 5,
      sendToHost(msg) {
        roomOf(hostAckSession).onMessage?.(pid, msg);
        return true;
      },
    });
    const gs = new NetSession({ room: asRoomOption(gRoom), callsign: pid });
    gs.role = 'guest';
    gs.inMatch = true;
    guestSessions[pid] = gs;
  }

  // Snap 1: first snapshot -> full keyframe (both guests ack netSeq 1)
  hostAckSession.broadcastSnapshot(asSimLike(hostSim), { force: true, now: 1000 });
  assert.ok(!wireToGuest.g1[0].delta, 'First snapshot must be a full keyframe');

  // Snap 2: both guests acked 1 -> delta frame
  hostSim.step(SIM_DT);
  hostAckSession.broadcastSnapshot(asSimLike(hostSim), { force: true, now: 1100 });
  assert.equal(wireToGuest.g1[1].delta, true, 'Acked baseline must produce delta frame');
  assert.equal((wireToGuest.g1[1] as NetSnapshotDelta).baseNetSeq, 1);

  // Missed/mismatched baseline: clear g1's stored baselines and send a delta referencing netSeq 2
  guestSessions.g1._guestFullSnapshots.clear();
  hostSim.step(SIM_DT);
  hostAckSession.broadcastSnapshot(asSimLike(hostSim), { force: true, now: 1200 });
  assert.equal(wireToGuest.g1[2].delta, true);
  // g1 rejected the orphaned delta and sent needKeyframe -> Snap 4 falls back to full keyframe!
  hostSim.step(SIM_DT);
  hostAckSession.broadcastSnapshot(asSimLike(hostSim), { force: true, now: 1300 });
  assert.ok(!wireToGuest.g1[3].delta, 'Missing baseline must trigger full-keyframe fallback');
  assert.equal(wireToGuest.g2[3].delta, true, 'The other guest keeps getting deltas');

  // Reconnect fallback: g2 rejoins -> next broadcast falls back to full keyframe
  hostSim.step(SIM_DT);
  mockHostRoom.onPeerJoined?.({ peerId: 'g2', callsign: 'G2' });
  hostAckSession.broadcastSnapshot(asSimLike(hostSim), { force: true, now: 1400 });
  assert.ok(!wireToGuest.g2[4].delta, 'Guest reconnect must trigger full-keyframe fallback');
});

test('Issue #172: pending placement ghost rendering clears on host confirmation or 2s timeout', () => {
  const quads: unknown[][] = [];
  const fakeCtx = {
    sampleTerrainHeight: () => 0,
    _pushFxQuadRaw(...args: unknown[]) {
      quads.push(args);
    },
    _pushFxQuad() {},
    _pushGroundLine() {},
  };

  const nowMs = Date.now();
  const uiState = {
    placement: null,
    pendingPlacements: [
      { type: 'power', tx: 10, tz: 12, createdAtMs: nowMs - 200 },
      { type: 'power', tx: 20, tz: 22, createdAtMs: nowMs - 2500 }, // expired (> 2s)
    ],
  };
  const sim: {
    isNetClient: boolean;
    localTeam: number;
    buildings: Array<{ type: string; tx: number; tz: number; team: number; hp: number }>;
  } = {
    isNetClient: true,
    localTeam: 0,
    buildings: [],
  };

  placementOverlayMethods._pushPlacementOverlay.call(
    fakeCtx as unknown as Parameters<typeof placementOverlayMethods._pushPlacementOverlay>[0] extends never
      ? never
      : // eslint-disable-next-line @typescript-eslint/no-explicit-any
        any,
    sim as unknown as Parameters<typeof placementOverlayMethods._pushPlacementOverlay>[0],
    uiState,
    1.0
  );
  // 3x2 power building = 6 tiles rendered; expired entry pruned
  assert.equal(uiState.pendingPlacements.length, 1);
  assert.equal(quads.length, 6, 'Active pending placement ghost must render 6 tiles via _pushFxQuadRaw');

  // Host snapshot confirms building at (10, 12) -> ghost cleared and no longer drawn
  quads.length = 0;
  sim.buildings.push({ type: 'power', tx: 10, tz: 12, team: 0, hp: 400 });
  placementOverlayMethods._pushPlacementOverlay.call(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fakeCtx as any,
    sim as unknown as Parameters<typeof placementOverlayMethods._pushPlacementOverlay>[0],
    uiState,
    1.1
  );
  assert.equal(uiState.pendingPlacements.length, 0, 'Confirmed building must clear pending placement ghost');
  assert.equal(quads.length, 0);
});

// ---------------------------------------------------------------------------
// Host and guest NetSessions over a fake room that JSON-clones every message, with a
// broadcast-step latency queue in each direction (#172/#173 follow-ups).
// ---------------------------------------------------------------------------
interface ClonedNetRigOptions {
  guests?: string[];
  latency?: number;
  dropAcks?: string[];
  onSnapshot?: ((pid: string, snap: NetSnapshot) => void) | null;
}

function makeClonedNetRig(
  hostSim: Simulation,
  { guests = ['g1'], latency = 0, dropAcks = [], onSnapshot = null }: ClonedNetRigOptions = {}
) {
  const peers = new Map(guests.map((id) => [id, { peerId: id, callsign: id.toUpperCase() }]));
  const toGuest = new Map<string, string[]>(guests.map((id) => [id, []]));
  const toHost: Array<[string, string]> = [];
  const dropAckSet = new Set(dropAcks);
  const framesTo = new Map<string, Array<NetSnapshot | NetSnapshotDelta>>(guests.map((id) => [id, []]));
  const queueTo = (pid: string, json: string) => {
    const q = toGuest.get(pid);
    if (!q) return false;
    q.push(json);
    const parsed = JSON.parse(json) as { t?: string; snap?: NetSnapshot | NetSnapshotDelta };
    if (parsed.t === 'snap' && parsed.snap) must(framesTo.get(pid)).push(parsed.snap);
    return true;
  };
  const hostRoom = makeFakeRoom('host', {
    peers,
    getRttMs: () => 20,
    send(pid, msg) {
      return queueTo(pid, JSON.stringify(msg));
    },
    sendSerialized(pid, frame) {
      return queueTo(pid, JSON.stringify(JSON.parse(frame).payload));
    },
    broadcast(msg) {
      const json = JSON.stringify(msg);
      for (const pid of peers.keys()) queueTo(pid, json);
      return peers.size;
    },
    broadcastSerialized(frame) {
      const json = JSON.stringify(JSON.parse(frame).payload);
      for (const pid of peers.keys()) queueTo(pid, json);
      return peers.size;
    },
  });
  const host = createInMatchHostNet(hostRoom, hostSim);
  const guestNets = new Map<string, NetSession>();
  const resolved = new Map<string, NetSnapshot[]>();
  const keyframeRequests = new Map<string, number>(guests.map((id) => [id, 0]));
  for (const pid of guests) {
    const gRoom = makeFakeRoom(pid, {
      getPeers: () => [{ peerId: 'host', callsign: 'Host' }],
      getRttMs: () => 20,
      send: () => true,
      broadcast: () => 0,
      sendToHost(msg) {
        if (msg.t === 'snap_ack' && dropAckSet.has(pid)) return true;
        if (msg.t === 'snap_ack' && msg.needKeyframe) {
          keyframeRequests.set(pid, (keyframeRequests.get(pid) ?? 0) + 1);
        }
        toHost.push([pid, JSON.stringify(msg)]);
        return true;
      },
    });
    resolved.set(pid, []);
    const g = new NetSession({
      room: asRoomOption(gRoom),
      callsign: pid,
      onSnapshot: (s) => {
        const snap = s as NetSnapshot;
        must(resolved.get(pid)).push(snap);
        if (onSnapshot) onSnapshot(pid, snap);
      },
    });
    g.role = 'guest';
    g.inMatch = true;
    g._introStartAnnounced = true;
    g.mapgenVersion = hostSim.map.mapgenVersion ?? MAPGEN_VERSION;
    guestNets.set(pid, g);
  }
  const inflight: Array<{ g: Array<[string, string[]]>; h: Array<[string, string]> }> = [];
  const deliver = (batch: { g: Array<[string, string[]]>; h: Array<[string, string]> }) => {
    for (const [pid, list] of batch.g) {
      const gNet = must(guestNets.get(pid));
      for (const m of list) roomOf(gNet).onMessage?.('host', JSON.parse(m));
    }
    for (const [pid, m] of batch.h) hostRoom.onMessage?.(pid, JSON.parse(m));
  };
  const pump = () => {
    const g: Array<[string, string[]]> = [];
    for (const [pid, list] of toGuest) g.push([pid, list.splice(0)]);
    inflight.push({ g, h: toHost.splice(0) });
    while (inflight.length > latency) deliver(must(inflight.shift()));
  };
  const flush = () => {
    for (let i = 0; i <= latency + 2; i++) pump();
  };
  return { host, hostRoom, guestNets, resolved, framesTo, keyframeRequests, pump, flush, peers };
}

type ClonedNetRig = ReturnType<typeof makeClonedNetRig>;

/** Run a busy host with marker events against `guests`; `onTick(t)` can break a guest mid-run. */
function runMarkerMatch({
  guests,
  latency,
  onTick,
}: {
  guests: string[];
  latency: number;
  onTick?: (t: number, rig: ClonedNetRig) => void;
}) {
  const hostSim = new Simulation({
    mapId: 'quadrant_megaplex',
    difficulty: 'brutal',
    enableAI: true,
  });
  const realNow = Date.now;
  let nowMs = 1000;
  // The guest's keyframe re-request timer reads the wall clock: pin it to the simulated one.
  Date.now = () => nowMs;
  try {
    const rig = makeClonedNetRig(hostSim, { guests, latency });
    let sentEvents = 0;
    for (let t = 0; t < 600; t++) {
      nowMs = 1000 + t * 50;
      hostSim.step(SIM_DT);
      onTick?.(t, rig);
      if (t % 2) continue;
      hostSim._recordNetEvent({ kind: 'net_test_marker', n: t } as unknown as Parameters<
        Simulation['_recordNetEvent']
      >[0]);
      sentEvents++;
      rig.host.broadcastSnapshot(asSimLike(hostSim), { force: true, now: nowMs });
      rig.pump();
    }
    rig.flush();
    const markerCounts = (pid: string) => {
      const counts = new Map<number, number>();
      for (const s of must(rig.resolved.get(pid))) {
        for (const e of (s.events || []) as Array<{ kind?: string; n?: number }>) {
          if (e.kind === 'net_test_marker' && typeof e.n === 'number') {
            counts.set(e.n, (counts.get(e.n) || 0) + 1);
          }
        }
      }
      return counts;
    };
    return { rig, sentEvents, markerCounts };
  } finally {
    Date.now = realNow;
  }
}

test('Snapshot sync: a rejected delta costs one keyframe request and loses no events under 2-step latency', () => {
  const { rig, sentEvents, markerCounts } = runMarkerMatch({
    guests: ['g1'],
    latency: 2,
    onTick: (t, r) => {
      if (t === 400) must(r.guestNets.get('g1'))._guestFullSnapshots.clear();
    },
  });
  const requests = rig.keyframeRequests.get('g1');
  assert.equal(requests, 1, `one lost baseline must cost one keyframe request (got ${requests})`);
  assert.equal(markerCounts('g1').size, sentEvents, `every marker event must reach the guest`);
});

test('Snapshot sync: one guest losing its baseline gets a keyframe with its missed events; the other keeps deltas', () => {
  const { rig, sentEvents, markerCounts } = runMarkerMatch({
    guests: ['g1', 'g2'],
    latency: 2,
    onTick: (t, r) => {
      if (t === 400) must(r.guestNets.get('g1'))._guestFullSnapshots.clear();
    },
  });
  assert.equal(rig.keyframeRequests.get('g1'), 1);
  assert.equal(rig.keyframeRequests.get('g2'), 0);
  assert.equal(markerCounts('g1').size, sentEvents, 'the broken guest gets every marker');
  const g2 = markerCounts('g2');
  assert.equal(g2.size, sentEvents, 'the other guest gets every marker');
  assert.ok(
    [...g2.values()].every((n) => n === 1),
    'the other guest is not sent the re-sent events'
  );
  const g2Late = must(rig.framesTo.get('g2')).slice(195);
  assert.ok(
    g2Late.filter((f) => f.delta).length / g2Late.length > 0.9,
    'the other guest stays on deltas while the broken one recovers'
  );
  const g1Frames = must(rig.framesTo.get('g1'));
  assert.ok(
    g1Frames.slice(200).some((f) => !f.delta),
    'the broken guest got a keyframe'
  );
  assert.ok(
    g1Frames.slice(-20).every((f) => f.delta),
    'and is back on deltas afterwards'
  );
});

test('Snapshot sync: a guest that moved to a new connection gets keyframes with the missed events until it acknowledges one', () => {
  let resumed = 0;
  const { rig, sentEvents, markerCounts } = runMarkerMatch({
    guests: ['g1'],
    latency: 2,
    onTick: (t, r) => {
      const peer = { peerId: 'g1', callsign: 'G1' };
      if (t === 400) r.peers.delete('g1');
      if (t !== 410) return;
      r.peers.set('g1', peer);
      r.host.onPeerResumedInGame = () => resumed++;
      r.hostRoom.onPeerResumed?.('g1');
    },
  });
  assert.equal(resumed, 1);
  assert.equal(rig.keyframeRequests.get('g1'), 0, 'the host sends the keyframe unasked');
  assert.equal(markerCounts('g1').size, sentEvents, 'every marker event reaches the guest');
  const late = must(rig.framesTo.get('g1')).slice(200);
  const firstDelta = late.findIndex((f) => f.delta);
  assert.ok(firstDelta >= 1 && firstDelta <= 6, `deltas return after one round trip (got ${firstDelta} keyframes)`);
  assert.ok(late.slice(firstDelta).every((f) => f.delta));
});

test('Snapshot sync: the final game-over snapshot is a keyframe even when the guest lost its baseline', () => {
  const hostSim = new Simulation({
    mapId: 'quadrant_megaplex',
    difficulty: 'brutal',
    enableAI: true,
  });
  const rig = makeClonedNetRig(hostSim, { latency: 0 });
  for (let t = 0; t < 200; t++) {
    hostSim.step(SIM_DT);
    if (t % 2 === 0) {
      rig.host.broadcastSnapshot(asSimLike(hostSim), { force: true, now: 1000 + t * 50 });
      rig.pump();
    }
  }
  must(rig.guestNets.get('g1'))._guestFullSnapshots.clear();
  hostSim.gameOver = true;
  hostSim.winner = 1;
  hostSim.victoryReason = 'annihilation';
  const before = must(rig.resolved.get('g1')).length;
  rig.host.broadcastSnapshot(asSimLike(hostSim), { now: 900000 });
  // The host's frame loop stops at game over, so nothing else is broadcast.
  rig.flush();
  const frames = must(rig.framesTo.get('g1'));
  assert.ok(!frames[frames.length - 1].delta, 'the final snapshot must be a full keyframe');
  assert.ok(
    must(rig.resolved.get('g1'))
      .slice(before)
      .some((s) => s.gameOver),
    'the guest must apply the final game-over state'
  );
});

test('Snapshot sync: a guest that never acks gets keyframes while acking guests get deltas, with counts in stats', () => {
  const hostSim = new Simulation({
    mapId: 'quadrant_megaplex',
    difficulty: 'brutal',
    enableAI: true,
  });
  const rig = makeClonedNetRig(hostSim, { guests: ['g1', 'old'], latency: 1, dropAcks: ['old'] });
  for (let t = 0; t < 400; t++) {
    hostSim.step(SIM_DT);
    if (t % 2) continue;
    rig.host.broadcastSnapshot(asSimLike(hostSim), { force: true, now: 1000 + t * 50 });
    rig.pump();
  }
  rig.flush();
  const late = (pid: string) => must(rig.framesTo.get(pid)).slice(-100);
  const deltaShare = late('g1').filter((s) => s.delta).length / late('g1').length;
  assert.ok(deltaShare > 0.9, `the acking guest must get deltas (share ${deltaShare.toFixed(2)})`);
  assert.equal(late('old').filter((s) => s.delta).length, 0, 'a guest that never acks gets only keyframes');
  assert.ok(must(rig.resolved.get('old')).length >= 190, 'the non-acking guest keeps applying snapshots');
  assert.ok(rig.host.stats.deltasSent > 0 && rig.host.stats.keyframesSent > 0, 'stats count deltas and keyframes');
  const g1Resolved = must(rig.resolved.get('g1'));
  const oldResolved = must(rig.resolved.get('old'));
  assert.deepEqual(
    g1Resolved[g1Resolved.length - 1].units,
    oldResolved[oldResolved.length - 1].units,
    'both guests rebuild the same final state'
  );
});

test('P2PRoom chunks a large frame once and reuses the chunks for every peer', () => {
  const room = new P2PRoom();
  room.role = 'host';
  room.localPeerId = 'host-p2p';
  const sent: Record<string, string[]> = { a: [], b: [], c: [] };
  for (const pid of Object.keys(sent)) {
    attachFakeP2PPeer(room, pid, { readyState: 'open', send: (s: string) => sent[pid].push(s), close() {} });
  }
  const bigFrame = JSON.stringify({ __p2p: 'app', payload: { t: 'test', pad: 'x'.repeat(40000) } });
  const { result: delivered, calls } = countJsonStringify(() => room.broadcastSerialized(bigFrame));
  assert.equal(delivered, 3);
  const chunks = sent.a.length;
  assert.ok(chunks >= 3);
  assert.equal(calls, chunks, `chunk frames must be serialized once (${calls} calls for ${chunks} chunks x 3 peers)`);
  assert.deepEqual(sent.a, sent.b);
  assert.deepEqual(sent.a, sent.c);
  const rebuilt = sent.a.map((s) => JSON.parse(s).data).join('');
  assert.equal(rebuilt, bigFrame);
});

test('Snapshot sync fidelity: every snapshot a guest rebuilds from deltas equals the host full pack in a busy match', () => {
  const mutators = { disasters: 'chaos', caches: 'chaos', relics: true };
  const hostSim = new Simulation({
    mapId: 'quadrant_megaplex',
    difficulty: 'brutal',
    enableAI: true,
    mutators,
  });
  const guestSim = new Simulation({
    mapId: 'quadrant_megaplex',
    isNetClient: true,
    enableAI: false,
    localTeam: 1,
    mutators,
  });
  const rig = makeClonedNetRig(hostSim, {
    latency: 2,
    onSnapshot: (_pid, s) => assert.equal(guestSim.applyNetSnapshot(s), true),
  });
  const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o)) as T;
  // Everything applyNetSnapshot reads; events and sequence numbers travel separately.
  const SKIP = new Set(['events', 'eventsAfter', 'netSeq', 'serverTime', 'eventSeq', 'lastEventSeq', 'audioEventSeq']);
  const ROWS = [
    'units',
    'buildings',
    'activeSwarms',
    'repairDrones',
    'unitRepairDrones',
    'salvageNodes',
    'scrapFields',
  ];
  const norm = (snap: NetSnapshot) => {
    const src = snap as unknown as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(src).sort()) {
      if (SKIP.has(k)) continue;
      out[k] = ROWS.includes(k)
        ? [...((src[k] as Array<[number, ...unknown[]]>) || [])].sort((a, b) => a[0] - b[0])
        : src[k];
    }
    return out;
  };
  const fullBySeq = new Map<number, NetSnapshot>();
  const seen = { removedUnits: 0, removedBuildings: 0, disasters: 0, caches: 0, relics: 0 };
  let prevFull: NetSnapshot | null = null;
  const enemyYard = () => hostSim.buildings.find((b) => b.team === 2 && b.type === 'yard' && b.hp > 0);
  const disHost = disastersOf(hostSim);
  for (let t = 0; t < 2400; t++) {
    if (t === 700) {
      const yard = enemyYard();
      disHost.triggerDisaster('orbital_crash', yard ? { wx: yard.x, wz: yard.z } : {});
    }
    if (t === 1500) disHost.triggerDisaster('ion_storm');
    if (t === 1900) {
      // A burst of losses on top of whatever the AI and the disasters did.
      for (const u of hostSim.units.filter((x) => x.team === 3).slice(0, 4)) u.hp = 0;
      for (const b of hostSim.buildings.filter((x) => x.team === 3 && x.type !== 'yard').slice(0, 2)) b.hp = 0;
    }
    hostSim.step(SIM_DT);
    if (t % 2) continue;
    const full = clone(hostSim.packNetSnapshot(0));
    if (prevFull) {
      for (const k of ['disasters', 'caches', 'relics'] as const) {
        if (JSON.stringify(full[k]) !== JSON.stringify(prevFull[k])) seen[k]++;
      }
    }
    prevFull = full;
    const before = rig.host._snapshotSeq;
    rig.host.broadcastSnapshot(asSimLike(hostSim), { force: true, now: 1000 + t * 50 });
    if (rig.host._snapshotSeq !== before) fullBySeq.set(rig.host._snapshotSeq, full);
    rig.pump();
  }
  rig.flush();
  const frames = must(rig.framesTo.get('g1'));
  for (const f of frames) {
    const df = f as NetSnapshotDelta;
    if (df.removedUnits?.length) seen.removedUnits++;
    if (df.removedBuildings?.length) seen.removedBuildings++;
  }
  const deltaShare = frames.filter((f) => f.delta).length / frames.length;
  assert.ok(deltaShare > 0.9, `the run must exercise deltas (share ${deltaShare.toFixed(2)})`);
  for (const [k, n] of Object.entries(seen)) assert.ok(n > 0, `the run must exercise ${k} (${n})`);

  const resolved = must(rig.resolved.get('g1'));
  assert.ok(resolved.length >= 1190, `the guest applies every snapshot (${resolved.length})`);
  for (const s of resolved) {
    const f = fullBySeq.get(must(s.netSeq));
    assert.ok(f, `host pack for netSeq ${s.netSeq}`);
    assert.deepEqual(norm(clone(s)), norm(f), `rebuilt snapshot ${s.netSeq} differs from the host pack`);
  }

  // The guest sim built from those snapshots matches the host's last broadcast state.
  const last = must(fullBySeq.get(must(resolved[resolved.length - 1].netSeq)));
  const ids = (rows: Array<[number, ...unknown[]]>) => rows.map((r) => r[0]).sort((a, b) => a - b);
  assert.deepEqual(
    guestSim.units.map((u) => u.id).sort((a, b) => a - b),
    ids(last.units as Array<[number, ...unknown[]]>)
  );
  assert.deepEqual(
    guestSim.buildings.map((b) => b.id).sort((a, b) => a - b),
    ids(last.buildings as Array<[number, ...unknown[]]>)
  );
  const hpById = new Map((last.buildings as Array<[number, ...unknown[]]>).map((r) => [r[0], r[5]]));
  for (const b of guestSim.buildings) assert.equal(b.hp, hpById.get(b.id), `building ${b.id} hp`);
  for (let t = 0; t < last.teams.length; t++) {
    assert.equal(guestSim.teams[t].credits, last.teams[t].credits, `team ${t} credits`);
    assert.deepEqual(guestSim.getPopUsage(t), hostSim.getPopUsage(t), `team ${t} population`);
  }
});

test('Snapshot sync: a salvage node gone from the host is gone from the rebuilt snapshot', () => {
  const hostSim = new Simulation(generateMap('rustbasin'), {
    localTeam: 0,
    isNetClient: false,
    enableAI: false,
  });
  assert.ok(hostSim.salvageNodes.length >= 2, 'the map has salvage nodes');
  const base = hostSim.packNetSnapshot(0);
  base.netSeq = 1;
  const goneId = hostSim.salvageNodes[0].id;
  hostSim.salvageNodes.splice(0, 1);
  const delta = hostSim.packNetSnapshot(0, base) as NetSnapshotDelta;
  assert.equal(delta.delta, true);
  const rebuilt = must(reconstructFullNetSnapshot(base, delta));
  assert.equal(
    must(rebuilt.salvageNodes).some((r) => r[0] === goneId),
    false,
    'the removed salvage node must not survive the rebuild'
  );
  assert.deepEqual(rebuilt.salvageNodes, hostSim.packNetSnapshot(0).salvageNodes);
});

// Guest playout under arrival jitter: the host broadcasts every 80 ms from a 20 Hz sim; each
// snapshot arrives 40 ms plus up to `jitterMs` later (in order). Returns per-frame stats.
function runGuestPlayout(jitterMs: number) {
  const hostSim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 101 });
  const guestSim = new Simulation({
    mapId: 'rustbasin',
    enableAI: false,
    isNetClient: true,
    localTeam: 1,
    seed: 101,
  });
  const unit = must(hostSim.units.find((x) => x.team === 0));
  let nowMs = 0;
  const realNow = Date.now;
  Date.now = () => nowMs;
  try {
    const rig = makeClonedNetRig(hostSim, {
      onSnapshot: (_pid, s) => guestSim.applyNetSnapshot(s),
    });
    const guest = must(rig.guestNets.get('g1'));
    const rng = new SeededRNG(7);
    const queue: Array<{ arr: number; snap: NetSnapshot | NetSnapshotDelta }> = [];
    let lastArrival = 0;
    let acc = 0;
    let dir = 1;
    const samples: Array<{ t: number; x: number; hostX: number; hostT: number }> = [];
    const frameDt = 1 / 60;
    for (let f = 0; f < 60 * 8; f++) {
      nowMs += frameDt * 1000;
      acc += frameDt;
      while (acc >= SIM_DT) {
        acc -= SIM_DT;
        if (hostSim.tick % 80 === 0) {
          dir = -dir;
          hostSim.issueMove([unit.id], unit.x + 40 * dir, unit.z, {});
        }
        hostSim.step(SIM_DT);
      }
      rig.host.broadcastSnapshot(asSimLike(hostSim), { now: nowMs });
      const frames = must(rig.framesTo.get('g1')).splice(0);
      for (const snap of frames) {
        const arr = Math.max(lastArrival, nowMs + 40 + rng.next() * jitterMs);
        lastArrival = arr;
        queue.push({ arr, snap });
      }
      while (queue.length && queue[0].arr <= nowMs) {
        roomOf(guest).onMessage?.('host', { t: 'snap', snap: must(queue.shift()).snap });
      }
      guestSim.stepNetClient(frameDt, guest.getSnapshotBuffer());
      const gu = guestSim.units.find((x) => x.id === unit.id);
      if (gu && f > 120) samples.push({ t: guestSim.time, x: gu.x, hostX: unit.x, hostT: hostSim.time });
    }
    const dts: number[] = [];
    for (let i = 1; i < samples.length; i++) dts.push(samples[i].t - samples[i - 1].t);
    const mean = dts.reduce((a, b) => a + b, 0) / dts.length;
    const sd = Math.sqrt(dts.reduce((a, b) => a + (b - mean) ** 2, 0) / dts.length);
    const lagSec = samples.reduce((a, s) => a + (s.hostT - s.t), 0) / samples.length;
    return {
      mean,
      sd,
      min: Math.min(...dts),
      backwards: dts.filter((d) => d < 0).length,
      zeroFrames: dts.filter((d) => d < 1e-6).length,
      lagSec,
    };
  } finally {
    Date.now = realNow;
  }
}

test('Guest playout keeps a steady clock under arrival jitter', () => {
  for (const jitterMs of [0, 40, 120]) {
    const r = runGuestPlayout(jitterMs);
    assert.equal(r.backwards, 0, `jitter ${jitterMs}: guest time must never step back`);
    assert.equal(r.zeroFrames, 0, `jitter ${jitterMs}: guest time must advance every frame (min ${r.min})`);
    assert.ok(r.sd < 0.002, `jitter ${jitterMs}: frame step must be steady (sd ${r.sd.toFixed(4)})`);
    assert.ok(r.lagSec < 0.45, `jitter ${jitterMs}: playout lag stays bounded (${r.lagSec.toFixed(3)} s)`);
  }
});

/** A two-team guest sim with a snapshot of the host applied, plus the guest's team index. */
function makeQueueGuest() {
  const { hostSim, guestSim } = makeTwoHumanRustbasinPair();
  assert.equal(guestSim.applyNetSnapshot(hostSim.packNetSnapshot(0), 0), true);
  return { hostSim, guestSim, team: 1 };
}

test('Guest pending queue entries: quick clicks wait for their own confirmation, and a refused one goes at once', () => {
  const { hostSim, guestSim, team } = makeQueueGuest();
  const q = guestSim.teams[team].queues.droid;
  q.length = 0;
  const entry = { type: 'scout', progress: 0, buildTime: 6 };
  const first = pushOptimisticQueueEntry(q, entry, { nowMs: 1000, cost: 100, alloy: 0 });
  const second = pushOptimisticQueueEntry(q, entry, { nowMs: 1010, cost: 100, alloy: 0 });
  assert.notEqual(first._optId, second._optId);
  assert.equal(first._optBaseCount, 0);
  assert.equal(second._optBaseCount, 1, 'the second click waits for a second host entry');

  // The host confirms the first order only: the second stays pending.
  hostSim.teams[team].queues.droid = [{ type: 'scout', progress: 0.1, buildTime: 6 }];
  guestSim.applyNetSnapshot(hostSim.packNetSnapshot(0), 1100);
  const after = guestSim.teams[team].queues.droid;
  assert.equal(after.length, 2, 'one confirmed entry and one still pending');
  assert.equal(after.filter(isOptimisticQueueEntry).length, 1);
  assert.equal((must(after.find(isOptimisticQueueEntry)) as OptQueueEntry)._optId, second._optId);

  // A refusal names the entry by id; it goes before any snapshot or timeout.
  const third = pushOptimisticQueueEntry(guestSim.teams[team].queues.droid, entry, {
    nowMs: 1200,
    cost: 100,
    alloy: 0,
  });
  assert.equal(third._optBaseCount, 2);
  assert.equal(dropOptimisticQueueEntry(guestSim.teams[team].queues, must(second._optId)), true);
  const left = guestSim.teams[team].queues.droid.filter(isOptimisticQueueEntry) as OptQueueEntry[];
  assert.deepEqual(
    left.map((e) => [e._optId, e._optBaseCount]),
    [[third._optId, 1]],
    'later entries of the type move down one place'
  );
  assert.equal(
    dropOptimisticQueueEntry(guestSim.teams[team].queues, must(second._optId)),
    false,
    'dropping twice is a no-op'
  );
});

test('Guest pending queue entries expire on the time the caller passes, and never count as population', () => {
  const { hostSim, guestSim, team } = makeQueueGuest();
  const q = guestSim.teams[team].queues.droid;
  q.length = 0;
  const popBefore = guestSim.getPopUsage(team);
  pushOptimisticQueueEntry(q, { type: 'scout', progress: 0, buildTime: 6 }, { nowMs: 5000, cost: 100, alloy: 0 });
  assert.deepEqual(guestSim.getPopUsage(team), popBefore, 'a pending entry is not authoritative population');

  const realNow = Date.now;
  Date.now = () => {
    throw new Error('applyNetSnapshot must not read the wall clock');
  };
  try {
    guestSim.applyNetSnapshot(hostSim.packNetSnapshot(0), 5000 + 1400);
    assert.equal(guestSim.teams[team].queues.droid.filter(isOptimisticQueueEntry).length, 1, 'kept inside 1.5 s');
    guestSim.applyNetSnapshot(hostSim.packNetSnapshot(0), 5000 + 1600);
    assert.equal(guestSim.teams[team].queues.droid.filter(isOptimisticQueueEntry).length, 0, 'gone after 1.5 s');
  } finally {
    Date.now = realNow;
  }
});

test('A refused guest placement or order comes back as rejected with a reason, and its ghost clears at once', async () => {
  const { hostSim } = makeQueueGuest();
  const rig = makeClonedNetRig(hostSim);
  rig.host._peerToSlot.set('g1', 1);
  rig.host.onCommand = (t, cmd, payload) =>
    hostSim.executeNetCommand(t, cmd, payload) || {
      ok: false,
      reason: hostSim.getNetCommandFailureReason(t, cmd, payload),
    };
  const guest = must(rig.guestNets.get('g1'));
  guest.localTeam = 1;
  const yard = must(hostSim.buildings.find((b) => b.team === 1 && b.type === 'yard'));
  // On top of the yard: refused for placement.
  const uiState = {
    pendingPlacements: [{ type: 'power', tx: yard.tx, tz: yard.tz, createdAtMs: 1000 }],
  };
  const ackP = guest.sendCommandAwaitAck('placeBuilding', {
    type: 'power',
    tx: yard.tx,
    tz: yard.tz,
  });
  rig.flush();
  const ack = await ackP;
  assert.equal(ack.status, 'rejected');
  assert.ok(ack.reason && ack.reason !== 'REJECTED', `a specific reason (${ack.reason})`);
  assert.equal(clearPendingPlacementGhost(uiState, 'power', yard.tx, yard.tz), true);
  assert.equal(uiState.pendingPlacements.length, 0);
  assert.equal(clearPendingPlacementGhost(uiState, 'power', yard.tx, yard.tz), false);
  assert.ok(commandFailureText(ack.reason).length > 0);
  assert.equal(commandFailureText('NOT_A_CODE'), commandFailureText('REJECTED'));

  hostSim.teams[1].credits = 0;
  hostSim.teams[1].alloy = 0;
  const unitType = Object.keys(UNITS)[0];
  const expected = hostSim.getNetCommandFailureReason(1, 'trainUnit', { type: unitType })?.code;
  assert.ok(expected, 'the order is refused on the host');
  const trainP = guest.sendCommandAwaitAck('trainUnit', { type: unitType });
  rig.flush();
  const trainAck = await trainP;
  assert.equal(trainAck.status, 'rejected');
  assert.equal(trainAck.reason, expected);
});

test('A guest wall upgrade ghost clears when the host snapshot shows the upgraded wall', () => {
  const { hostSim, guestSim, team } = makeQueueGuest();
  const yard = must(hostSim.buildings.find((b) => b.team === team && b.type === 'yard'));
  let wall = null;
  for (let r = 3; r < 10 && !wall; r++) {
    for (let dx = -r; dx <= r && !wall; dx++) {
      if (hostSim.canPlaceBuilding(team, 'wall', yard.tx + dx, yard.tz + r)) {
        wall = hostSim.placeBuilding(team, 'wall', yard.tx + dx, yard.tz + r, {
          free: true,
          instant: true,
        });
      }
    }
  }
  assert.ok(wall, 'a wall to upgrade');
  hostSim.teams[team].credits = 99999;
  hostSim.teams[team].alloy = 99999;
  guestSim.applyNetSnapshot(hostSim.packNetSnapshot(0), 0);
  if (
    hostSim.getNetCommandFailureReason(team, 'placeBuilding', {
      type: 'wallturret',
      tx: wall.tx,
      tz: wall.tz,
    })
  ) {
    // Unlock the upgrade the way the tech tree would.
    for (const req of BUILDINGS.wallturret.prereq || []) hostSim.teams[team].research.add(req);
  }
  const uiState = {
    placement: null,
    pendingPlacements: [{ type: 'wallturret', tx: wall.tx, tz: wall.tz, createdAtMs: Date.now() }],
  };
  const fakeCtx = {
    sampleTerrainHeight: () => 0,
    _pushFxQuadRaw() {},
    _pushFxQuad() {},
    _pushGroundLine() {},
  };
  placementOverlayMethods._pushPlacementOverlay.call(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fakeCtx as any,
    asSimLike(guestSim) as unknown as Parameters<typeof placementOverlayMethods._pushPlacementOverlay>[0],
    uiState,
    1.0
  );
  assert.equal(uiState.pendingPlacements.length, 1, 'the ghost waits for the host');
  assert.equal(
    hostSim.executeNetCommand(team, 'placeBuilding', {
      type: 'wallturret',
      tx: wall.tx,
      tz: wall.tz,
    }),
    true
  );
  hostSim.step(SIM_DT);
  guestSim.applyNetSnapshot(hostSim.packNetSnapshot(0), 0);
  placementOverlayMethods._pushPlacementOverlay.call(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fakeCtx as any,
    asSimLike(guestSim) as unknown as Parameters<typeof placementOverlayMethods._pushPlacementOverlay>[0],
    uiState,
    1.1
  );
  assert.equal(uiState.pendingPlacements.length, 0, 'the upgraded wall confirms the ghost');
});

test('Non-numeric placeBuilding coordinates fail safely, ReplayManager.resumeRecording works, and launchMatch clamps restricted mutators', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 9101, enableAI: false });
  assert.equal(
    sim.getNetCommandFailureReason(0, 'placeBuilding', { type: 'power', tx: NaN, tz: 10 })?.code,
    'BLOCKED_TERRAIN'
  );
  assert.equal(
    sim.getNetCommandFailureReason(0, 'placeBuilding', { type: 'power', tx: '10', tz: 10 })?.code,
    'BLOCKED_TERRAIN'
  );

  const rm = new ReplayManager();
  rm.startRecording({
    seed: 1,
    mapId: 'rustbasin',
    players: 2,
    teams: [{ faction: 'ironbloom' }, { faction: 'glassbone' }],
  });
  rm.stopRecording(10, { victoryReason: 'Holdout' });
  assert.equal(rm._recording, false);
  rm.resumeRecording();
  assert.equal(rm._recording, true);

  let startedConfig: MatchStartPayload | null = null;
  const lobbyConfig = {
    gameMode: 'monolith_siege',
    mapId: 'monolith_citadel',
    mutators: { diplomacy: true, sacredVictory: true, relicVictory: true },
    slots: [
      { slotIndex: 0, type: 'human', faction: 'ironbloom', siegeRole: 'defender', allianceTeam: 1 },
      { slotIndex: 1, type: 'ai', faction: 'glassbone', siegeRole: 'attacker', allianceTeam: 2 },
    ],
  };
  const fakeRoom = makeFakeRoom('host-clamp', { isHost: true, roomCode: 'CLMP01', lobbyConfig });
  const session = new NetSession({ room: asRoomOption(fakeRoom) });
  session.role = 'host';
  session.lobbyState = lobbyConfig as unknown as NetSession['lobbyState'];
  session.onMatchStart = (cfg) => {
    startedConfig = cfg;
  };
  session.launchMatch();
  const cfg = must(startedConfig as MatchStartPayload | null);
  assert.equal(cfg.matchConfig.mutators.diplomacy, false);
  assert.equal(cfg.matchConfig.mutators.sacredVictory, false);
  assert.equal(cfg.matchConfig.mutators.relicVictory, false);
});

test('P2PRoom enforces DataChannel bufferedAmount backpressure, prevents partial chunk leaks, and throttles queue-full errors', () => {
  const errors: string[] = [];
  const room = new P2PRoom({ onError: (err) => errors.push(err.message) });
  room.role = 'host';
  room.localPeerId = 'host-bp';

  const sent: string[] = [];
  const dc = {
    readyState: 'open',
    bufferedAmount: 0,
    send(data: string) {
      sent.push(data);
    },
    close() {},
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  attachFakeP2PPeer(room, 'g1', dc, { joinedEmitted: true });

  // 1. Droppable snapshot at bufferedAmount === 0 succeeds even if single frame > SNAPSHOT_BACKPRESSURE_BYTES
  const hugeIdleFrame = JSON.stringify({
    __p2p: 'app',
    payload: { t: 'snap', pad: 'x'.repeat(SNAPSHOT_BACKPRESSURE_BYTES + 4096) },
  });
  assert.equal(
    room.sendSerialized('g1', hugeIdleFrame, {
      maxBufferedBytes: SNAPSHOT_BACKPRESSURE_BYTES,
      silentOnBackpressure: true,
    }),
    true
  );
  assert.ok(sent.length >= 4);

  // 2. Once bufferedAmount >= SNAPSHOT_BACKPRESSURE_BYTES, droppable snapshots are silently skipped
  sent.length = 0;
  dc.bufferedAmount = SNAPSHOT_BACKPRESSURE_BYTES;
  assert.equal(room.isPeerBackpressured('g1'), true);
  assert.equal(
    room.sendSerialized('g1', JSON.stringify({ __p2p: 'app', payload: { t: 'snap' } }), {
      maxBufferedBytes: SNAPSHOT_BACKPRESSURE_BYTES,
      silentOnBackpressure: true,
    }),
    false
  );
  assert.equal(sent.length, 0, 'backpressured peer must not have droppable snapshots queued');
  assert.equal(errors.length, 0, 'silent backpressure drop must not spam onError');

  // 3. Control frames still pass while below CHANNEL_MAX_BUFFERED_BYTES, but multi-chunk frames
  // that would exceed CHANNEL_MAX_BUFFERED_BYTES are rejected BEFORE sending chunk 0 (zero partial chunks)
  assert.equal(room.send('g1', { t: 'cmd_ack', seq: 1, status: 'applied' }), true);
  assert.equal(sent.length, 1);

  sent.length = 0;
  dc.bufferedAmount = CHANNEL_MAX_BUFFERED_BYTES - 10_000;
  const multiChunkFrame = JSON.stringify({
    __p2p: 'app',
    payload: { t: 'big', pad: 'y'.repeat(40_000) },
  });
  assert.equal(room.sendSerialized('g1', multiChunkFrame), false);
  assert.equal(sent.length, 0, 'multi-chunk frame exceeding hard cap must not send partial chunks');

  // 4. Even if browser send() throws send queue is full, silentOnBackpressure suppresses toast spam
  dc.bufferedAmount = 0;
  dc.send = () => {
    throw new Error("Failed to execute 'send' on 'RTCDataChannel': RTCDataChannel send queue is full");
  };
  for (let i = 0; i < 20; i++) {
    assert.equal(room.send('g1', { t: 'snap' }, { silentOnBackpressure: true }), false);
  }
  assert.equal(errors.length, 0, 'silent backpressure throws must not trigger HUD error toasts');
  for (let i = 0; i < 10; i++) {
    assert.equal(room.send('g1', { t: 'chat', text: 'hi' }), false);
  }
  assert.equal(errors.length, 1, 'non-silent queue-full throws are throttled to a single alert per window');
});

test('broadcastSnapshot skips backpressured peers without spinning or evicting history, and replay transfer paces on backpressure', async () => {
  const hostSim = new Simulation({
    mapId: 'quadrant_megaplex',
    difficulty: 'easy',
    enableAI: false,
    seed: 2266,
  });
  const bufferedByPeer: Record<string, number> = { g1: 0, g2: SNAPSHOT_BACKPRESSURE_BYTES + 1024 };
  const sentByPeer: Record<string, unknown[]> = { g1: [], g2: [] };
  const peers = new Map([
    ['g1', { peerId: 'g1', callsign: 'G1' }],
    ['g2', { peerId: 'g2', callsign: 'G2' }],
  ]);
  const hostRoom = makeFakeRoom('host-1', {
    peers,
    getRttMs: () => 5,
    getPeerBufferedAmount: (pid) => bufferedByPeer[pid] || 0,
    isPeerBackpressured: (pid, threshold = SNAPSHOT_BACKPRESSURE_BYTES) => (bufferedByPeer[pid] || 0) >= threshold,
    send(pid, msg) {
      sentByPeer[pid].push(msg);
      return true;
    },
    sendSerialized(pid, frame) {
      sentByPeer[pid].push(JSON.parse(frame).payload);
      return true;
    },
    broadcast(msg) {
      for (const pid of peers.keys()) sentByPeer[pid].push(msg);
      return peers.size;
    },
    broadcastSerialized(frame) {
      const payload = JSON.parse(frame).payload;
      for (const pid of peers.keys()) sentByPeer[pid].push(payload);
      return peers.size;
    },
  });

  const host = createInMatchHostNet(hostRoom, hostSim);

  // g2 is backpressured, g1 is healthy -> only g1 receives snapshot
  assert.equal(host.broadcastSnapshot(asSimLike(hostSim), { now: 1000 }), true);
  assert.equal(sentByPeer.g1.length, 1);
  assert.equal(sentByPeer.g2.length, 0);

  // Now BOTH peers are backpressured -> broadcastSnapshot advances _lastSnapshotSentAt, skips packing,
  // does NOT increment _snapshotSeq, and obeys snapshotIntervalMs instead of spinning every 16ms frame!
  bufferedByPeer.g1 = SNAPSHOT_BACKPRESSURE_BYTES + 1024;
  const seqBefore = host._snapshotSeq;
  assert.equal(host.broadcastSnapshot(asSimLike(hostSim), { now: 1100 }), false);
  assert.equal(host._snapshotSeq, seqBefore, 'no snapshotSeq increment when all peers are backpressured');
  assert.equal(host._lastSnapshotSentAt, 1100, '_lastSnapshotSentAt must advance even when sentCount === 0');
  // 16ms later (next rAF) is cleanly throttled
  bufferedByPeer.g1 = 0;
  assert.equal(host.broadcastSnapshot(asSimLike(hostSim), { now: 1116 }), false);
  // After 80ms interval elapses, healthy peer resumes cleanly
  assert.equal(host.broadcastSnapshot(asSimLike(hostSim), { now: 1185 }), true);
  assert.equal(sentByPeer.g1.length, 2);

  // Replay transfer pacing: pauses when bufferedAmount >= REPLAY_BACKPRESSURE_BYTES and resumes once drained
  sentByPeer.g1.length = 0;
  bufferedByPeer.g1 = REPLAY_BACKPRESSURE_BYTES + 1;
  const replayBytes = new Uint8Array(25_000);
  for (let i = 0; i < replayBytes.length; i++) replayBytes[i] = (i * 31) & 0xff;
  assert.equal(host.sendReplayToGuests(replayBytes, { title: 'Paced' }, 'g1'), true);
  assert.equal(sentByPeer.g1.length, 0, 'replay transfer pauses while peer buffer is above threshold');
  bufferedByPeer.g1 = 0;
  await new Promise((r) => setTimeout(r, 90));
  assert.equal(
    sentByPeer.g1.length,
    replayTransferChunkCount(replayBytes.byteLength),
    'replay transfer delivers all chunks once buffer drains'
  );
  host.leave();
});

test('In-match P2PRoom auto-reconnect + manual reconnect(), mid-match seat reclamation from AI, and unauthorized ghost-guest rejection', async () => {
  // 1. P2PRoom triggers auto-reconnect on transient drop even when inMatch === true, and supports manual reconnect()
  const gThis = globalThis as unknown as { BroadcastChannel?: new (name: string) => unknown };
  const prevBc = gThis.BroadcastChannel;
  gThis.BroadcastChannel = class MockBC {
    onmessage: ((ev: unknown) => void) | null = null;
    postMessage() {}
    close() {}
  };
  try {
    const failed: unknown[] = [];
    const p2pGuest = new P2PRoom({
      reconnectTimeoutMs: 40,
      enableTrackers: false,
      createBroadcastChannel: () =>
        new (must(gThis.BroadcastChannel))('test-inmatch') as unknown as ReturnType<
          NonNullable<ConstructorParameters<typeof P2PRoom>[0]>['createBroadcastChannel'] & ((...a: never[]) => unknown)
        > extends never
          ? never
          : // eslint-disable-next-line @typescript-eslint/no-explicit-any
            any,
      onReconnectFailed: (info) => failed.push(info),
    });
    p2pGuest.role = 'guest';
    p2pGuest.roomCode = 'MALF-7777';
    p2pGuest.setInMatch(true);
    const fakeDc = {
      readyState: 'open',
      send() {},
      close() {},
      onopen: null as (() => void) | null,
      onmessage: null,
      onerror: null,
      onclose: null,
    };
    const p2pInt = p2pGuest as unknown as {
      _registerPeer: (id: string, info: Record<string, unknown>) => { peerId: string };
      _attachDataChannel: (peer: { peerId: string }, dc: unknown) => void;
      _removePeer: (id: string, reason: string) => void;
    };
    const peer = p2pInt._registerPeer('host-peer', {
      pc: { close() {} },
      dc: null,
      role: 'host',
      callsign: 'Host',
      transport: 'broadcast',
    });
    p2pGuest.hostPeerId = peer.peerId;
    p2pInt._attachDataChannel(peer, fakeDc);
    fakeDc.onopen?.();
    p2pInt._removePeer('host-peer', 'timeout');
    assert.equal(p2pGuest.isReconnecting(), true, 'in-match transient timeout must trigger auto-reconnect');
    await new Promise((r) => setTimeout(r, 70));
    assert.equal(failed.length, 1);
    assert.equal(p2pGuest.state, 'closed');
    // Manual reconnect re-engages reconnect cleanly
    assert.equal(p2pGuest.reconnect(), true);
    assert.equal(p2pGuest.isReconnecting(), true);
    p2pGuest.close();
  } finally {
    if (prevBc === undefined) delete gThis.BroadcastChannel;
    else gThis.BroadcastChannel = prevBc;
  }

  // 2. Host <-> Guest mid-match disconnect -> AI takeover -> unauthorized stranger rejected -> returning player reclaims seat
  const hostSim = new Simulation({
    mapId: 'quadrant_megaplex',
    difficulty: 'easy',
    enableAI: false,
    seed: 3344,
  });
  const rm = new ReplayManager();
  rm.startRecording({
    seed: 3344,
    mapId: 'quadrant_megaplex',
    players: 2,
    teams: [{ faction: 'ironbloom' }, { faction: 'glassbone' }],
  });

  const peerInbox = new Map<string, Array<Record<string, unknown>>>();
  const disconnectedReasons = new Map<string, string | undefined>();
  const activePeers = new Map([['peer-grok-1', { peerId: 'peer-grok-1', callsign: 'Grok' }]]);
  const pushInbox = (pid: string, msg: Record<string, unknown>) => {
    let list = peerInbox.get(pid);
    if (!list) {
      list = [];
      peerInbox.set(pid, list);
    }
    list.push(msg);
  };
  const inMatchCalls: unknown[][] = [];
  const hostRoom = makeFakeRoom('host-0', {
    peers: activePeers,
    getRttMs: () => 8,
    setInMatch: (...args) => inMatchCalls.push(args),
    setMaxPeers() {},
    disconnectPeer(pid, reason) {
      disconnectedReasons.set(pid, reason);
      activePeers.delete(pid);
      return true;
    },
    send(pid, msg) {
      pushInbox(pid, msg);
      return true;
    },
    sendSerialized(pid, frame) {
      pushInbox(pid, JSON.parse(frame).payload);
      return true;
    },
    broadcast(msg) {
      for (const pid of activePeers.keys()) pushInbox(pid, msg);
      return activePeers.size;
    },
    broadcastSerialized(frame) {
      const payload = JSON.parse(frame).payload;
      for (const pid of activePeers.keys()) pushInbox(pid, payload);
      return activePeers.size;
    },
  });

  const reclaimedEvents: Array<{ slotIdx: number; name: string; peerId: string }> = [];
  const hostNet = new NetSession({
    room: asRoomOption(hostRoom),
    callsign: 'Host',
    onPeerDisconnectedInGame: (slotIdx) => {
      handOffSlotToAi(hostSim as unknown as Parameters<typeof handOffSlotToAi>[0], rm, slotIdx);
    },
    onPeerReconnectedInGame: (slotIdx, name, peerId) => {
      reclaimedEvents.push({ slotIdx, name, peerId });
      handBackSlotToHuman(hostSim as unknown as Parameters<typeof handBackSlotToHuman>[0], rm, slotIdx);
    },
    onCommand: (teamIdx, cmd, payload) => hostSim.executeNetCommand(teamIdx, cmd, payload),
  });
  hostNet.role = 'host';
  hostNet.localPeerId = 'host-0';
  hostNet.roomCode = 'MALF-BZCA';
  hostNet.lobbyState = hostNet._buildInitialLobbyState({
    mapId: 'quadrant_megaplex',
  });
  hostNet.lobbyState.slots[0].peerId = 'host-0';
  hostRoom.onPeerJoined?.({ peerId: 'peer-grok-1', callsign: 'Grok' });
  hostRoom.onMessage?.('peer-grok-1', {
    t: 'hello',
    name: 'Grok',
    mapgenVersion: hostNet.mapgenVersion,
  });
  assert.equal(hostNet._peerToSlot.get('peer-grok-1'), 1);

  hostNet.launchMatch();
  assert.deepEqual(inMatchCalls, [[true, 1]], 'the room knows how many guests the match has');
  hostNet._announceIntroStart('all_ready', 0);

  // Guest cannot issue host-only humanReclaim
  assert.equal(SUPPORTED_COMMAND_LIST.includes('humanReclaim'), false);

  const token = peerInbox.get('peer-grok-1')?.find((m) => m.t === 'seat')?.seatToken;
  assert.ok(typeof token === 'string' && token.length >= 32);
  assert.equal(JSON.stringify(hostNet.lobbyState).includes(token), false);
  for (const [id, seatToken] of [
    ['fake-a', undefined],
    ['fake-b', 'wrong'],
  ] as const) {
    hostRoom.onMessage?.(id, { t: 'hello', name: 'Grok', mapgenVersion: hostNet.mapgenVersion, seatToken });
    assert.equal(disconnectedReasons.get(id), 'match_in_progress');
    assert.equal(disconnectedReasons.has('peer-grok-1'), false);
    assert.equal(hostNet._peerToSlot.get('peer-grok-1'), 1);
  }

  // Grok disconnects mid-match -> AI takes over Slot 1
  activePeers.delete('peer-grok-1');
  hostRoom.onPeerLeft?.('peer-grok-1', 'timeout');
  assert.equal(hostSim.teams[1].isHuman, false, 'disconnect hands slot to AI');
  assert.equal(hostSim.teams[1].isAI, true);
  assert.equal(hostNet.lobbyState.slots[1].type, 'ai');

  // Unauthorized stranger tries to join mid-match -> refused, disconnected, no snapshots, no chat
  activePeers.set('stranger-99', { peerId: 'stranger-99', callsign: 'Intruder' });
  hostRoom.onPeerJoined?.({ peerId: 'stranger-99', callsign: 'Intruder' });
  hostRoom.onMessage?.('stranger-99', {
    t: 'hello',
    name: 'Intruder',
    mapgenVersion: hostNet.mapgenVersion,
  });
  assert.equal(disconnectedReasons.get('stranger-99'), 'match_in_progress');
  assert.ok(
    (peerInbox.get('stranger-99') || []).some((m) => m.t === 'error' && m.code === 'SEAT_TOKEN_REQUIRED'),
    'stranger receives SEAT_TOKEN_REQUIRED error'
  );
  const chatCountBefore = hostNet.chatHistory.length;
  hostRoom.onMessage?.('stranger-99', { t: 'chat', text: 'ghost spam', scope: 'all' });
  assert.equal(hostNet.chatHistory.length, chatCountBefore, 'rejected mid-match peer cannot send chat');

  // Guest-side guard: a guest not inMatch ignores stray snap frames
  let straySnaps = 0;
  const unseatedGuest = new NetSession({
    room: asRoomOption(makeFakeRoom('stranger-99', { getRttMs: () => null })),
    onSnapshot: () => {
      straySnaps++;
    },
  });
  unseatedGuest.role = 'guest';
  unseatedGuest.localTeam = -1;
  unseatedGuest.inMatch = false;
  roomOf(unseatedGuest).onMessage?.('host-0', { t: 'snap', snap: hostSim.packNetSnapshot(0) });
  assert.equal(straySnaps, 0, 'unseated guest must ignore match snapshots');

  // Grok rejoins manually with a brand-new peerId ('peer-grok-2') and matching callsign 'Grok'
  activePeers.set('peer-grok-2', { peerId: 'peer-grok-2', callsign: 'Grok' });
  hostRoom.onPeerJoined?.({ peerId: 'peer-grok-2', callsign: 'Grok' });
  hostRoom.onMessage?.('peer-grok-2', {
    t: 'hello',
    seatToken: token,
    name: 'Grok',
    mapgenVersion: hostNet.mapgenVersion,
  });

  assert.equal(reclaimedEvents.length, 1);
  assert.equal(reclaimedEvents[0].slotIdx, 1);
  assert.equal(hostNet._peerToSlot.get('peer-grok-2'), 1, 'rejoined Grok regains Slot 1');
  assert.equal(hostNet.lobbyState.slots[1].type, 'human');
  assert.equal(hostNet.lobbyState.slots[1].peerId, 'peer-grok-2');
  assert.equal(hostSim.teams[1].isHuman, true, 'sim restores human control on reclaimed slot');
  assert.equal(hostSim.teams[1].isAI, false);
  assert.equal(
    hostSim.aiControllers.some((c) => c && c.team === 1),
    false,
    'temporary AI controller is removed on human reclaim'
  );

  const grokInbox = peerInbox.get('peer-grok-2') || [];
  const startMsg = grokInbox.find((m) => m.t === 'match_start');
  assert.ok(startMsg, 'rejoining guest receives match_start');
  assert.equal(startMsg.isReconnect, true);
  assert.equal(startMsg.assignedSlot, 1);

  // Guest NetSession processes the reconnect match_start -> localTeam = 1, inMatch = true, hostLost = false
  let receivedStart: MatchStartPayload | null = null;
  const grokNet = new NetSession({
    room: asRoomOption(
      makeFakeRoom('peer-grok-2', {
        getPeers: () => [{ peerId: 'host-0', callsign: 'Host' }],
        getRttMs: () => 8,
        setInMatch() {},
        sendToHost(msg) {
          hostRoom.onMessage?.('peer-grok-2', msg);
          return true;
        },
      })
    ),
    onMatchStart: (p) => {
      receivedStart = p;
    },
  });
  grokNet.role = 'guest';
  grokNet.localPeerId = 'peer-grok-2';
  grokNet._hostLost = true;
  roomOf(grokNet).onMessage?.('host-0', startMsg);
  assert.equal(grokNet.localTeam, 1);
  assert.equal(grokNet.inMatch, true);
  assert.equal(grokNet.isHostLost(), false);
  assert.equal((receivedStart as MatchStartPayload | null)?.isReconnect, true);

  // Grok can now issue commands that execute on the host!
  const cmdBefore = hostNet.stats.commandsReceived;
  assert.equal(grokNet.sendCommand('move', { unitIds: [], x: 10, z: 10 }), true);
  assert.equal(hostNet.stats.commandsReceived, cmdBefore + 1);
});

test('Host acknowledges only applied attacks and gives no information about unseen targets', async () => {
  const { hostSim: s } = makeQueueGuest();
  const rig = makeClonedNetRig(s);
  rig.host._peerToSlot.set('g1', 1);
  rig.host.onCommand = (t, cmd, payload) =>
    s.executeNetCommand(t, cmd, payload) || { ok: false, reason: s.getNetCommandFailureReason(t, cmd, payload) };
  const guest = must(rig.guestNets.get('g1'));
  guest.localTeam = 1;
  const yard = must(s.buildings.find((b) => b.team === 1 && b.type === 'yard'));
  const { x, z } = yard;
  const u = must(s.spawnUnit(1, 'droid', x + 5, z));
  const air = must(s.spawnUnit(0, 'gunship', x + 6, z));
  const hidden = must(s.spawnUnit(0, 'scout', x + 7, z));
  hidden.stealthed = true;
  const ack = async (targetId: number, unitIds = [u.id], queue = false) => {
    const sent = guest.sendCommandAwaitAck('attackTarget', { unitIds, targetId, queue });
    rig.flush();
    return await sent;
  };
  s.issueMove(u.id, x + 10, z);
  s.issueMove(u.id, x + 12, z, { queue: true });
  const manualOrders: Array<number | readonly number[]> = [];
  const strategy = must(s.strategy);
  const noteManual = strategy.noteManualTowOrder!.bind(strategy);
  strategy.noteManualTowOrder = (ids) => {
    manualOrders.push(ids);
    noteManual(ids);
  };
  const before = JSON.stringify(u);
  const stale = await ack(99000);
  assert.equal(stale.status, 'rejected');
  for (const id of [air.id, hidden.id, must(s.buildings.find((b) => b.team === 0)).id]) {
    const refused = await ack(id);
    assert.equal(refused.status, 'rejected');
    assert.equal(refused.reason, stale.reason);
  }
  assert.deepEqual(manualOrders, [], 'refused attacks must not cancel towing or patrols');
  assert.equal(JSON.stringify(u), before);
  hidden.stealthed = false;
  const rigUnit = must(s.spawnUnit(1, 'harvester', x + 5, z + 2));
  assert.equal((await ack(hidden.id, [rigUnit.id, u.id], true)).status, 'applied');
  assert.deepEqual(manualOrders, [u.id], 'only the capable attacker relinquishes its prior assignment');
  assert.equal((u.waypoints?.at(-1) as { kind?: string })?.kind, 'attack');
  assert.equal((await ack(hidden.id)).status, 'applied');
  assert.equal(u.attackTargetId, hidden.id);
  const eng = must(s.spawnUnit(1, 'engineer', x + 5, z));
  assert.equal((await ack(yard.id, [eng.id])).status, 'applied');
  assert.equal(eng.engineerTargetId, yard.id);
});
test('host limits command work by seat, with an independent expensive-action budget', () => {
  let accepted = 0;
  let refused = 0;
  const room = makeFakeRoom('host', {
    send(_pid, msg) {
      if (msg.reason === 'RATE_LIMITED') refused++;
    },
  });
  const host = new NetSession({
    room: asRoomOption(room),
    onCommand: () => {
      accepted++;
      return true;
    },
  });
  host.role = 'host';
  host.inMatch = true;
  host._peerToSlot.set('one', 1);
  host._peerToSlot.set('two', 2);
  const move = { t: 'cmd', cmd: 'move', ack: true, seq: 1, payload: { unitIds: [1], x: 5, z: 5 } };
  for (let i = 0; i < 24; i++) host._handleGuestCommand('one', move);
  assert.equal(accepted, 20);
  assert.equal(refused, 4);
  host._handleGuestCommand('two', move);
  assert.equal(accepted, 21);
});

test('online AI agent use is opt-in for each lobby and immutable at match launch', () => {
  const host = new NetSession({ room: asRoomOption(makeFakeRoom('host')) });
  host.role = 'host';
  host.localPeerId = 'host';
  host.lobbyState = host._buildInitialLobbyState({ allowAgents: true, playerCount: 2 });
  assert.equal(host.lobbyState.allowAgents, false);
  assert.equal(host.updateLobbyConfig({ allowAgents: true }), true);
  const result = host.launchMatch({ allowAgents: false });
  assert.ok(result);
  assert.equal(result.matchConfig.allowAgents, true);
  assert.equal(host.updateLobbyConfig({ allowAgents: false }), false);
});
