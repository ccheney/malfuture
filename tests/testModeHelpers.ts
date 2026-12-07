import assert from 'node:assert/strict';
import { WORLD_SIZE } from '../src/engine/math.js';
import { SIM_DT } from '../src/game/config.js';
import type { ReplayHeader } from '../src/game/replayManager.js';
import { Simulation } from '../src/game/simulation.js';
import { NetSession, type NetSessionOptions } from '../src/net/netSync.js';
import { WebMcpBridge } from '../src/net/webmcp.js';

export function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

export function stepTicks(sim: Simulation, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    sim.step(SIM_DT);
  }
}

export function stepSeconds(sim: Simulation, seconds: number): void {
  stepTicks(sim, Math.round(seconds / SIM_DT));
}

export function assertNoNaNsInSim(sim: Simulation, label: string): void {
  assert.ok(Number.isFinite(sim.time), `${label}: sim.time finite`);
  assert.ok(Number.isFinite(sim.tick), `${label}: sim.tick finite`);
  for (const ts of sim.teams) {
    if (!ts) continue;
    assert.ok(Number.isFinite(ts.credits) && ts.credits >= 0, `${label}: team ${ts.id} credits finite & >= 0`);
    assert.ok(Number.isFinite(ts.alloy) && ts.alloy >= 0, `${label}: team ${ts.id} alloy finite & >= 0`);
    assert.ok(Number.isFinite(ts.powerProduced), `${label}: team ${ts.id} powerProduced finite`);
    assert.ok(Number.isFinite(ts.powerConsumed), `${label}: team ${ts.id} powerConsumed finite`);
  }
  for (const u of sim.units) {
    if (!u) continue;
    assert.ok(
      Number.isFinite(u.x) && Number.isFinite(u.z) && Number.isFinite(u.hp),
      `${label}: unit ${u.id} (${u.type}) finite coords/hp (${u.x}, ${u.z}, ${u.hp})`
    );
    assert.ok(u.x >= 0 && u.x <= WORLD_SIZE && u.z >= 0 && u.z <= WORLD_SIZE, `${label}: unit ${u.id} in world bounds`);
  }
  for (const b of sim.buildings) {
    if (!b) continue;
    assert.ok(
      Number.isFinite(b.x) && Number.isFinite(b.z) && Number.isFinite(b.hp),
      `${label}: building ${b.id} (${b.type}) finite coords/hp (${b.x}, ${b.z}, ${b.hp})`
    );
  }
  for (const p of sim.projectiles) {
    if (!p) continue;
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z), `${label}: projectile finite coords`);
  }
  if (sim.monolithSiege) {
    const ms = sim.monolithSiege.getState();
    assert.ok(Number.isFinite(ms.clockRemainingSec) && ms.clockRemainingSec >= 0, `${label}: clock finite`);
    assert.ok(Number.isFinite(ms.elapsedSec) && ms.elapsedSec >= 0, `${label}: elapsedSec finite`);
    assert.ok(Number.isFinite(ms.integrity.totalPct), `${label}: integrity.totalPct finite`);
    assert.ok(Number.isFinite(ms.integrity.outerBaileyPct), `${label}: integrity.outerBaileyPct finite`);
    assert.ok(Number.isFinite(ms.integrity.innerKeepPct), `${label}: integrity.innerKeepPct finite`);
  }
}

export interface RegisteredMcpTool {
  name: string;
  execute(args: Record<string, unknown>): Promise<string> | string;
}

export interface WebMcpTestCaller {
  bridge: WebMcpBridge;
  registered: Map<string, RegisteredMcpTool>;
  call(name: string, args?: Record<string, unknown>): Promise<Record<string, unknown>>;
}

export function makeWebMcpCaller(opts: Record<string, unknown> = {}): WebMcpTestCaller {
  const registered = new Map<string, RegisteredMcpTool>();
  const modelContext = {
    registerTool(tool: RegisteredMcpTool, { signal }: { signal?: AbortSignal } = {}) {
      registered.set(tool.name, tool);
      signal?.addEventListener('abort', () => registered.delete(tool.name));
    },
  };
  const bridge = new WebMcpBridge({
    modelContext,
    allowDevTools: false,
    ...opts,
  } as ConstructorParameters<typeof WebMcpBridge>[0]);
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    const tool = registered.get(name);
    assert.ok(tool, `tool ${name} is registered`);
    return JSON.parse(await tool.execute(args)) as Record<string, unknown>;
  };
  return { bridge, registered, call };
}

export function createMockHostSession(
  hostRoom: Record<string, unknown>,
  hostCallsign: string,
  roomCode: string
): NetSession {
  const hostNet = new NetSession({
    room: hostRoom as unknown as NonNullable<NetSessionOptions['room']>,
    callsign: hostCallsign,
  });
  hostNet.role = 'host';
  hostNet.localTeam = 0;
  hostNet.roomCode = roomCode;
  hostNet._peerToSlot.set('peer-host', 0);
  return hostNet;
}

export function createMockGuestRoom(
  localPeerId: string,
  getHostCallsign: () => string,
  onSendToHost: (msg: Record<string, unknown>) => void,
  rttMs = 18
): NonNullable<NetSessionOptions['room']> {
  return {
    localPeerId,
    peers: new Map(),
    getPeers: () => [{ peerId: 'peer-host', callsign: getHostCallsign() }],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => rttMs,
    setMaxPeers() {},
    setInMatch() {},
    close() {},
    send: () => false,
    broadcast: () => 0,
    sendToHost(msg: Record<string, unknown>) {
      onSendToHost(deepClone(msg));
      return true;
    },
  } as unknown as NonNullable<NetSessionOptions['room']>;
}

export function buildReplayHeaderTeams(sim: Simulation): ReplayHeader['teams'] {
  return sim.teams.map((t) => ({
    id: t.id,
    name: t.name,
    faction: t.faction,
    allianceTeam: t.allianceTeam,
    colorIndex: t.colorIndex,
    isHuman: Boolean(t.isHuman),
    difficulty: t.difficulty,
    ...(t.siegeRole ? { siegeRole: t.siegeRole } : {}),
  }));
}

export function createRustbasinRewindSim(ticks = 20): Simulation {
  const sim = new Simulation({
    mapId: 'rustbasin',
    seed: 4242,
    enableAI: false,
    localTeam: -1,
    dayNightEnabled: false,
    weatherEnabled: false,
    slots: [
      { faction: 'ironbloom', isHuman: false },
      { faction: 'glassbone', isHuman: false },
    ],
  });
  for (let i = 0; i < ticks; i++) sim.update(SIM_DT);
  return sim;
}

export function makeTwoPeerMesh(
  hostCallsign = 'HostCommander',
  guestCallsign = 'GuestCommander',
  roomCode = 'MODE-E2E'
): { hostNet: NetSession; guestNet: NetSession } {
  let hostNet!: NetSession;
  let guestNet!: NetSession;
  const hostPeers = new Map([['peer-guest', { peerId: 'peer-guest', callsign: guestCallsign }]]);
  const hostRoom = {
    localPeerId: 'peer-host',
    peers: hostPeers,
    getPeers: () => [...hostPeers.values()],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 18,
    setMaxPeers() {},
    setInMatch() {},
    close() {},
    send(peerId: string, msg: Record<string, unknown>) {
      if (peerId === 'peer-guest') guestNet.room.onMessage?.('peer-host', deepClone(msg));
      return true;
    },
    broadcast(msg: Record<string, unknown>, excludePeerId: string | null = null) {
      if (excludePeerId === 'peer-guest') return 0;
      guestNet.room.onMessage?.('peer-host', deepClone(msg));
      return 1;
    },
    sendToHost: () => false,
  };
  hostNet = createMockHostSession(hostRoom, hostCallsign, roomCode);
  const guestRoom = createMockGuestRoom(
    'peer-guest',
    () => hostCallsign,
    (msg) => hostNet.room.onMessage?.('peer-guest', msg),
    18
  );
  guestNet = new NetSession({ room: guestRoom, callsign: guestCallsign });
  guestNet.role = 'guest';
  guestNet.localTeam = 1;
  guestNet.roomCode = roomCode;
  return { hostNet, guestNet };
}
