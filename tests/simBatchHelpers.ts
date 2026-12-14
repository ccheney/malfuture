import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import type { AIController } from '../src/game/ai.js';
import type { CacheVaultSystem } from '../src/game/cacheVaultSystem.js';
import type { createCrystalSim } from '../src/game/crystalSim.js';
import type { DisasterSystem } from '../src/game/disasterSystem.js';
import type { FogOfWar } from '../src/game/fogOfWar.js';
import type { HazardSystem } from '../src/game/hazardSystem.js';
import { generateMap } from '../src/game/mapGen.js';
import type { Pathfinder } from '../src/game/pathfinding.js';
import type { RelicSystem } from '../src/game/relicSystem.js';
import { computeSimCheckpointHash, ReplayManager, type ReplaySimLike } from '../src/game/replayManager.js';
import { Simulation } from '../src/game/simulation.js';
import type { SleeperSystem } from '../src/game/sleeperSystem.js';
import type { StrategySystem } from '../src/game/strategySystem.js';
import type { FactionId, NetSnapshot, SimulationLike } from '../src/game/types.js';
import type { WorldMechanics } from '../src/game/worldMechanics.js';
import { NetSession, type NetSessionOptions } from '../src/net/netSync.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';

export function asSimLike(sim: Simulation): SimulationLike {
  return sim as unknown as SimulationLike;
}

export function asReplaySim(sim: Simulation): ReplaySimLike {
  return sim as unknown as ReplaySimLike;
}

export function computeCheckpointHash(sim: Simulation): string {
  return computeSimCheckpointHash(asReplaySim(sim));
}

export function strat(sim: Simulation): StrategySystem {
  return sim.strategy as unknown as StrategySystem;
}

export function fogOf(sim: Simulation): FogOfWar {
  return sim.fog as unknown as FogOfWar;
}

export function teamFog(sim: Simulation, team: number): FogOfWar {
  return must(sim.getTeamFog(team)) as unknown as FogOfWar;
}

export function crystals(sim: Simulation): ReturnType<typeof createCrystalSim> {
  return sim.crystalSim as unknown as ReturnType<typeof createCrystalSim>;
}

export function relicsOf(sim: Simulation): RelicSystem {
  return sim.relics as unknown as RelicSystem;
}

export function cachesOf(sim: Simulation): CacheVaultSystem {
  return sim.caches as unknown as CacheVaultSystem;
}

export function worldMech(sim: Simulation): WorldMechanics {
  return sim.worldMechanics as unknown as WorldMechanics;
}

export function disastersOf(sim: Simulation): DisasterSystem {
  return sim.disasters as unknown as DisasterSystem;
}

export function sleepersOf(sim: Simulation): SleeperSystem {
  return sim.sleepers as unknown as SleeperSystem;
}

export function hazardsOf(sim: Simulation): HazardSystem {
  return sim.hazards as unknown as HazardSystem;
}

export function aiOf(sim: Simulation, index = 0): InstanceType<typeof AIController> {
  return must(sim.aiControllers[index]) as unknown as InstanceType<typeof AIController>;
}

export function pathfinderOf(sim: Simulation): Pathfinder {
  return sim.pathfinder as unknown as Pathfinder;
}

export function must<T>(val: T | null | undefined, message = 'Expected value to be defined'): T {
  assert.ok(val !== null && val !== undefined, message);
  return val;
}

export interface MockApiRes {
  statusCode: number;
  setHeader(k: string, v: unknown): void;
  getHeader(k: string): string | undefined;
  end(chunk?: string | Buffer | Uint8Array | null): void;
  readonly buffer: Buffer;
  readonly text: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  json<T = any>(): T;
}

export function makeMockApiRes(): MockApiRes {
  const headers = new Map<string, string>();
  const chunks: Buffer[] = [];
  return {
    statusCode: 200,
    setHeader(k: string, v: unknown) {
      headers.set(String(k).toLowerCase(), String(v));
    },
    getHeader(k: string) {
      return headers.get(String(k).toLowerCase());
    },
    end(chunk?: string | Buffer | Uint8Array | null) {
      if (chunk !== undefined && chunk !== null) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
    },
    get buffer(): Buffer {
      return Buffer.concat(chunks);
    },
    get text(): string {
      return this.buffer.toString('utf8');
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    json<T = any>(): T {
      return (this.text ? JSON.parse(this.text) : null) as T;
    },
  };
}

export interface MockApiReq extends Readable {
  method: string;
  url: string;
  headers: Record<string, string | undefined>;
  socket: { remoteAddress: string };
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

export interface InvokeApiOptions {
  method?: string;
  url?: string;
  headers?: Record<string, string | undefined>;
  body?: unknown;
  rawStreamBody?: string;
  rawStream?: string | Buffer;
  query?: Record<string, string | string[] | undefined>;
}

export async function invokeApiHandler<Req = MockApiReq, Res = MockApiRes>(
  handler: (req: Req, res: Res) => unknown,
  { method = 'GET', url = '/api/matchmake', headers = {}, body, rawStreamBody, rawStream, query }: InvokeApiOptions = {}
): Promise<MockApiRes> {
  let stream: Readable;
  if (rawStream !== undefined) {
    stream = Readable.from([rawStream]);
  } else if (rawStreamBody !== undefined) {
    stream = Readable.from([Buffer.from(rawStreamBody, 'utf8')]);
  } else {
    stream = Readable.from([]);
  }
  const req = stream as MockApiReq;
  req.method = method;
  req.url = url;
  req.headers = headers;
  req.socket = { remoteAddress: headers['x-forwarded-for'] || '203.0.113.10' };
  if (body !== undefined && rawStreamBody === undefined && rawStream === undefined) {
    req.body = body;
  }
  if (query !== undefined) {
    req.query = query;
  }
  const res = makeMockApiRes();
  await handler(req as unknown as Req, res as unknown as Res);
  return res;
}

export function createReplayRustbasinOpts() {
  return {
    mapId: 'rustbasin',
    seed: 77,
    enableAI: false,
    localTeam: -1,
    dayNightEnabled: false,
    weatherEnabled: false,
  };
}

export function recordBareRustbasinReplay(endTick: number) {
  const rec = new ReplayManager();
  rec.startRecording({
    mapId: 'rustbasin',
    seed: 77,
    localTeam: -1,
    dayNightEnabled: false,
    weatherEnabled: false,
  });
  return rec.stopRecording(endTick);
}

export function placeNearAnchor(
  sim: Simulation,
  team: number,
  type: Parameters<Simulation['placeBuilding']>[1],
  anchor: { tx: number; tz: number },
  opts: Parameters<Simulation['placeBuilding']>[4] = { free: true, instant: true },
  minR = 3,
  maxR = 12
) {
  for (let r = minR; r <= maxR; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = anchor.tx + dx;
        const tz = anchor.tz + dz;
        if (sim.canPlaceBuilding(team, type, tx, tz)) {
          return sim.placeBuilding(team, type, tx, tz, opts);
        }
      }
    }
  }
  return null;
}

export function createThreeWayHexSim(
  slots: Array<{ slotIndex: number; isHuman: boolean; faction: FactionId; allianceTeam: number }> = [
    { slotIndex: 0, isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
    { slotIndex: 1, isHuman: true, faction: 'glassbone', allianceTeam: 2 },
    { slotIndex: 2, isHuman: true, faction: 'chitin', allianceTeam: 3 },
  ]
): Simulation {
  return new Simulation(generateMap('hex_crossing'), {
    enableAI: false,
    slots,
  });
}

export interface FakeDirectRoom {
  localPeerId: string;
  peers: Map<string, { peerId: string; callsign: string }>;
  getPeers: () => Array<{ peerId: string; callsign: string }>;
  getStatus: () => { state: string };
  getRttMs: () => number;
  close: () => void;
  send: (peerId: string, msg: Record<string, unknown>) => boolean | void;
  broadcast: (msg: Record<string, unknown>, excludePeerId?: string | null) => number | void;
  sendToHost: (msg: Record<string, unknown>) => boolean;
  onMessage?: (peerId: string, msg: Record<string, unknown>) => void;
  onPeerJoined?: (peer: { peerId: string; callsign?: string }) => void;
  onPeerLeft?: (peer: { peerId: string }) => void;
}

export interface DirectHostGuestLobbyResult {
  peers: Map<string, { peerId: string; callsign: string }>;
  hostRoom: FakeDirectRoom;
  guestRoom: FakeDirectRoom;
  hostSession: NetSession;
  guestSession: NetSession;
  getGuestStartCfg: () => Record<string, unknown> | null;
}

export function createDirectHostGuestLobby(
  opts: {
    roomCode?: string;
    hostCallsign?: string;
    guestCallsign?: string;
    guestPeerId?: string;
    lobbyConfig?: Record<string, unknown>;
    hostOptions?: Partial<NetSessionOptions>;
    guestOptions?: Partial<NetSessionOptions>;
    joinGuest?: boolean;
  } = {}
): DirectHostGuestLobbyResult {
  const {
    roomCode = 'MALF-6000',
    hostCallsign = 'Host',
    guestCallsign = 'Guest',
    guestPeerId = 'guest-2',
    lobbyConfig = { mapId: 'rustbasin' },
    hostOptions = {},
    guestOptions = {},
    joinGuest = true,
  } = opts;
  const peers = new Map<string, { peerId: string; callsign: string }>();
  let hostSession!: NetSession;
  let guestSession!: NetSession;
  const hostRoom: FakeDirectRoom = {
    localPeerId: 'host-1',
    peers,
    getPeers: () => [...peers.values()],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 12,
    close() {},
    send(peerId: string, msg: Record<string, unknown>) {
      if (peerId === guestPeerId) guestSession.room.onMessage?.('host-1', msg);
    },
    broadcast(msg: Record<string, unknown>) {
      guestSession.room.onMessage?.('host-1', msg);
    },
    sendToHost: () => false,
  };
  const guestRoom: FakeDirectRoom = {
    localPeerId: guestPeerId,
    peers: new Map(),
    getPeers: () => [{ peerId: 'host-1', callsign: hostSession.callsign }],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 12,
    close() {},
    send() {},
    broadcast() {},
    sendToHost(msg: Record<string, unknown>) {
      hostSession.room.onMessage?.(guestPeerId, msg);
      return true;
    },
  };
  hostSession = new NetSession({
    room: hostRoom as unknown as NonNullable<NetSessionOptions['room']>,
    callsign: hostCallsign,
    ...hostOptions,
  });
  hostSession.role = 'host';
  hostSession.localTeam = 0;
  hostSession.roomCode = roomCode;
  hostSession._peerToSlot.set('host-1', 0);
  hostSession.lobbyState = hostSession._buildInitialLobbyState(lobbyConfig);

  let guestStartCfg: Record<string, unknown> | null = null;
  const userOnMatchStart = guestOptions.onMatchStart;
  guestSession = new NetSession({
    room: guestRoom as unknown as NonNullable<NetSessionOptions['room']>,
    callsign: guestCallsign,
    ...guestOptions,
    onMatchStart: (cfg) => {
      guestStartCfg = cfg as unknown as Record<string, unknown>;
      userOnMatchStart?.(cfg);
    },
  });
  guestSession.role = 'guest';
  guestSession.roomCode = roomCode;
  if (joinGuest) {
    peers.set(guestPeerId, { peerId: guestPeerId, callsign: guestSession.callsign });
    guestRoom.onPeerJoined?.({ peerId: 'host-1' });
  }
  return {
    peers,
    hostRoom,
    guestRoom,
    hostSession,
    guestSession,
    getGuestStartCfg: () => guestStartCfg,
  };
}

/** Bind two simulations to the direct host/guest transport, including real binary keyframes and deltas. */
export function connectGuestSimulation(sim: Simulation, client: Simulation) {
  const { hostSession: host, guestSession: guest, hostRoom } = createDirectHostGuestLobby();
  host.inMatch = guest.inMatch = true;
  assert.equal(guest.localTeam, client.localTeam);
  const send = hostRoom.broadcast;
  hostRoom.broadcast = (frame) => {
    const bytes = must(encodeBinarySnapshot(frame.snap as NetSnapshot));
    send({ ...frame, snap: must(decodeBinarySnapshot(bytes)) });
    return 1;
  };
  guest.onSnapshot = (snap) => assert.ok(client.applyNetSnapshot(snap));
  host.onCommand = (team, name, payload) => sim.executeNetCommand(team, name, payload);
  const sync = () => assert.ok(host.broadcastSnapshot(asSimLike(sim), { force: true }));
  sync();
  return { host, guest, sync };
}
