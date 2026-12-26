import { test, vi } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import {
  createMemorySignalStore,
  createSignalHandler,
  createUpstashSignalStore,
  type SignalRequest,
  type SignalResponse,
} from '../api/signal.js';
import { P2PRoom } from '../src/net/p2p.js';

/**
 * Real hosts and guests against the real `/api/signal` handler, over random schedules of lost, late, repeated and
 * reordered requests, a store that is slow or fails halfway, and pages that reload. Once the trouble ends, every
 * guest must be connected exactly once, and nobody may wait for ever.
 */
const SEEDS = Number(process.env.SIGNAL_SEEDS) || 60;
const FIRST_SEED = Number(process.env.SIGNAL_FIRST_SEED) || 1;
const VERBOSE = Boolean(process.env.SIGNAL_VERBOSE);
const TROUBLE_MS = 40_000;
const SETTLE_MS = Number(process.env.SIGNAL_SETTLE_MS) || 90_000;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function createRandom(seed: number) {
  let s = seed * 0x9e3779b1;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  return { next, chance: (p: number) => next() < p, between: (a: number, b: number) => a + next() * (b - a) };
}
type Random = ReturnType<typeof createRandom>;

/** The Upstash REST commands the store uses, with their expiry. */
function createFakeRedis() {
  const data = new Map<string, { value: string | Map<string, string>; exp: number }>();
  const live = (key: string) => {
    const e = data.get(key);
    if (e && Date.now() >= e.exp) data.delete(key);
    return data.get(key);
  };
  return (cmd: string[]): unknown => {
    const [name, key, ...args] = cmd;
    const entry = live(key);
    const hash = entry?.value instanceof Map ? entry.value : new Map<string, string>();
    switch (name) {
      case 'TIME': {
        const now = Date.now();
        return [String(Math.floor(now / 1000)), String((now % 1000) * 1000)];
      }
      case 'GET':
        return (entry?.value as string) ?? null;
      case 'SET':
        if (args.includes('NX') && entry) return null;
        data.set(key, { value: args[0], exp: args[1] === 'EX' ? Date.now() + Number(args[2]) * 1000 : Infinity });
        return 'OK';
      case 'INCR': {
        const n = Number(entry?.value || 0) + 1;
        data.set(key, { value: String(n), exp: entry?.exp ?? Infinity });
        return n;
      }
      case 'EXPIRE':
        if (entry && !(args[1] === 'NX' && entry.exp < Infinity)) entry.exp = Date.now() + Number(args[0]) * 1000;
        return entry ? 1 : 0;
      case 'DEL':
        return data.delete(key) ? 1 : 0;
      case 'HSET':
        hash.set(args[0], args[1]);
        data.set(key, { value: hash, exp: entry?.exp ?? Infinity });
        return 1;
      case 'HDEL': {
        const n = args.filter((field) => hash.delete(field)).length;
        if (hash.size === 0) data.delete(key);
        return n;
      }
      case 'HKEYS':
        return [...hash.keys()];
      case 'HGET':
        return hash.get(args[0]) ?? null;
      case 'HGETALL':
        return [...hash].flat();
      case 'HEXISTS':
        return hash.has(args[0]) ? 1 : 0;
      case 'HLEN':
        return hash.size;
      default:
        throw new Error(`Unexpected command ${name}`);
    }
  };
}

/** Peer connections that only open when both ends of one exact offer and answer are still there. */
function createPeerConnections(rnd: Random) {
  type Channel = {
    readyState: string;
    onopen: (() => void) | null;
    onclose: (() => void) | null;
    onerror: (() => void) | null;
    onmessage: ((ev: { data: string }) => void) | null;
    other: Channel | null;
    send(data: string): void;
    close(): void;
  };
  const makeChannel = (): Channel => {
    const dc: Channel = {
      readyState: 'connecting',
      onopen: null,
      onclose: null,
      onerror: null,
      onmessage: null,
      other: null,
      send(data) {
        const to = dc.other;
        if (dc.readyState !== 'open') throw new Error('closed');
        setTimeout(() => to?.readyState === 'open' && to.onmessage?.({ data }), 20);
      },
      close() {
        if (dc.readyState === 'closed') return;
        dc.readyState = 'closed';
        const to = dc.other;
        setTimeout(() => {
          if (!to || to.readyState === 'closed') return;
          to.readyState = 'closed';
          to.onclose?.();
        }, 50);
      },
    };
    return dc;
  };
  const ends = new Map<string, { closed: boolean; dc: Channel | null; attach?: (dc: Channel) => void }>();
  let seq = 0;
  const sdp = (tag: string) =>
    `v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=ice-ufrag:x\r\na=fingerprint:sha-256 AA\r\na=tag:${tag}`;
  const tagOf = (s: string) => /a=tag:(\w+)/.exec(s)?.[1] ?? '';

  return () => {
    const id = `T${++seq}`;
    const end = { closed: false, dc: null as Channel | null, attach: undefined as ((dc: Channel) => void) | undefined };
    ends.set(id, end);
    let remote = '';
    const pc = {
      iceGatheringState: 'complete',
      connectionState: 'new',
      iceConnectionState: 'new',
      localDescription: null as { type: string; sdp: string } | null,
      ondatachannel: null as ((ev: { channel: Channel }) => void) | null,
      onconnectionstatechange: null as (() => void) | null,
      oniceconnectionstatechange: null,
      onicecandidate: null,
      createDataChannel: () => (end.dc = makeChannel()),
      createOffer: async () => ({ type: 'offer', sdp: sdp(id) }),
      createAnswer: async () => ({ type: 'answer', sdp: sdp(id) }),
      async setLocalDescription(d: { type: string; sdp: string }) {
        pc.localDescription = d;
      },
      async setRemoteDescription(d: { type: string; sdp: string }) {
        remote = tagOf(d.sdp);
        const fail = (p: typeof pc, e: typeof end) =>
          setTimeout(() => {
            if (e.closed || p.connectionState === 'connected') return;
            p.connectionState = 'failed';
            p.onconnectionstatechange?.();
          }, 15_000);
        fail(pc, end);
        if (d.type === 'offer') {
          end.attach = (dc) => pc.ondatachannel?.({ channel: dc });
          Object.assign(end, { answers: remote, mark: () => (pc.connectionState = 'connected') });
          return;
        }
        const far = ends.get(remote) as (typeof end & { answers?: string; mark?: () => void }) | undefined;
        if (far?.answers !== id) return;
        setTimeout(
          () => {
            if (end.closed || far.closed || !end.dc || end.dc.readyState === 'closed') return;
            const hostDc = makeChannel();
            far.dc = hostDc;
            hostDc.other = end.dc;
            end.dc.other = hostDc;
            pc.connectionState = 'connected';
            far.mark?.();
            hostDc.readyState = end.dc.readyState = 'open';
            far.attach?.(hostDc);
            end.dc.onopen?.();
          },
          rnd.between(20, 300)
        );
      },
      addIceCandidate: async () => {},
      close() {
        if (end.closed) return;
        end.closed = true;
        end.dc?.close();
      },
    };
    return pc;
  };
}

interface Trouble {
  on: boolean;
  lost: number;
  late: number;
  repeat: number;
  store: number;
}

function createWorld(seed: number) {
  const rnd = createRandom(seed);
  const trouble: Trouble = {
    on: true,
    lost: rnd.between(0, 0.35),
    late: rnd.between(0, 0.3),
    repeat: rnd.between(0, 0.3),
    store: rnd.chance(0.5) ? rnd.between(0, 0.12) : 0,
  };
  const run = createFakeRedis();
  const storeFetch = async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as string[] | string[][];
    const cmds = (url.endsWith('/pipeline') ? body : [body]) as string[][];
    const abort = new Promise<never>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new Error('timeout')));
      if (!init.signal) return;
      setTimeout(() => reject(new Error('timeout')), 3000);
    });
    abort.catch(() => {});
    const bad = trouble.on && rnd.chance(trouble.store);
    const kind = bad ? Math.floor(rnd.next() * 4) : -1;
    if (kind === 0) return new Response('{}', { status: 500 });
    await Promise.race([wait(kind === 1 ? rnd.between(500, 9000) : 3), abort]);
    const stopAt = kind === 2 ? Math.floor(rnd.next() * cmds.length) : cmds.length; // the rest is never run
    const results = cmds.map((cmd, i) => (i < stopAt ? { result: run(cmd) } : { error: 'ERR server stopped' }));
    if (kind === 3) await Promise.race([new Promise(() => {}), abort]); // done, but the reply is lost
    return new Response(JSON.stringify(url.endsWith('/pipeline') ? results : results[0]));
  };
  vi.stubGlobal('fetch', storeFetch);

  // Two server instances whose clocks are minutes apart, over one store.
  const upstash = createUpstashSignalStore('https://store.example', 'token');
  const memory = createMemorySignalStore();
  const store = rnd.chance(0.8) ? upstash : memory;
  const handlers = [0, rnd.between(-300_000, 300_000)].map((skew) =>
    createSignalHandler({ store, now: () => Date.now() + skew })
  );
  const log: string[] = [];
  const t0 = Date.now();

  const deliver = async (text: string) => {
    const req = Object.assign(Readable.from([Buffer.from(text)]), {
      method: 'POST',
      headers: { origin: 'https://malfuture.com', 'x-malfuture-signal': '1', 'x-forwarded-for': '203.0.113.10' },
      socket: { remoteAddress: '203.0.113.10' },
    });
    const res = { statusCode: 200, raw: '', setHeader() {}, end: (s = '') => (res.raw = s) };
    await handlers[rnd.chance(0.5) ? 1 : 0](req as unknown as SignalRequest, res as unknown as SignalResponse);
    return res;
  };
  const signalFetch = (who: string) =>
    (async (_url: string, init: RequestInit) => {
      const text = String(init.body);
      const body = JSON.parse(text) as { action: string; offerId?: string };
      const delay = () => (trouble.on && rnd.chance(trouble.late) ? rnd.between(500, 15_000) : rnd.between(10, 60));
      const note = (what: string) =>
        log.push(`${((Date.now() - t0) / 1000).toFixed(1)} ${who} ${body.action} ${body.offerId ?? ''} ${what}`);
      if (trouble.on && rnd.chance(trouble.repeat)) {
        const again = rnd.between(50, 20_000);
        setTimeout(() => void deliver(text).then((r) => note(`repeated ${r.statusCode}`)), again);
      }
      await wait(delay());
      if (trouble.on && rnd.chance(trouble.lost)) {
        note('request lost');
        if (rnd.chance(0.3)) await new Promise(() => {});
        throw new TypeError('Failed to fetch');
      }
      const res = await deliver(text);
      await wait(delay());
      if (trouble.on && rnd.chance(trouble.lost)) {
        note(`reply lost ${res.statusCode}`);
        if (rnd.chance(0.3)) await new Promise(() => {});
        throw new TypeError('Failed to fetch');
      }
      note(`${res.statusCode} ${res.raw.replace(/"sdp":"[^"]*tag:(\w+)[^"]*"/g, '"sdp":"$1"')}`);
      return new Response(res.raw, { status: res.statusCode });
    }) as unknown as typeof fetch;

  // Tabs of one browser also find each other over a BroadcastChannel.
  const channels = new Map<string, Set<{ onmessage: ((ev: { data: unknown }) => void) | null }>>();
  const createBroadcastChannel = (name: string) => {
    const group = channels.get(name) ?? new Set();
    channels.set(name, group);
    const bc = {
      onmessage: null as ((ev: { data: unknown }) => void) | null,
      postMessage(data: unknown) {
        const copy = structuredClone(data);
        for (const other of group)
          if (other !== bc) setTimeout(() => group.has(other) && other.onmessage?.({ data: copy }), 5);
      },
      close: () => void group.delete(bc),
    };
    group.add(bc);
    return bc;
  };
  return {
    rnd,
    trouble,
    log,
    note: (s: string) => log.push(`${((Date.now() - t0) / 1000).toFixed(1)} ${s}`),
    signalFetch,
    createBroadcastChannel,
    createPeerConnection: createPeerConnections(rnd),
  };
}

const advance = async (ms: number, until?: () => boolean) => {
  for (let t = 0; t < ms; t += 50) {
    await vi.advanceTimersByTimeAsync(50);
    await new Promise((resolve) => setImmediate(resolve));
    if (until?.()) return t;
  }
  return ms;
};

type Story = 'join' | 'guestReload' | 'hostReload' | 'drop' | 'tabs';
const STORIES: Story[] = ['join', 'guestReload', 'hostReload', 'drop', 'tabs'];

async function play(seed: number, story: Story): Promise<{ settled: number; gaveUp: number }> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const world = createWorld(seed);
  const { rnd, note } = world;
  let names = 0;
  const makeRoom = (kind: string) => {
    const name = `${kind}${++names}`;
    const room = new P2PRoom({
      enableBroadcastChannel: story === 'tabs',
      createBroadcastChannel: world.createBroadcastChannel as never,
      enableTrackers: false,
      enableSignal: true,
      signalFetch: world.signalFetch(name),
      createPeerConnection: world.createPeerConnection as never,
    });
    return room;
  };
  let failedReconnects = 0;
  const seats = new Map<string, number>();
  const got = new Map<string, number[]>();
  const makeHost = () => {
    const host = makeRoom('host');
    seats.clear();
    host.onPeerJoined = (p) => {
      note(`HOST joined ${p.peerId.slice(-4)}`);
      seats.set(p.peerId, (seats.get(p.peerId) ?? 0) + 1);
      assert.equal(seats.get(p.peerId), 1, 'a guest must not join twice');
    };
    host.onPeerLeft = (id, why) => {
      note(`HOST left ${id.slice(-4)} ${why}`);
      seats.set(id, (seats.get(id) ?? 0) - 1);
    };
    host.onMessage = (id, msg) => got.set(id, [...(got.get(id) ?? []), (msg as { n: number }).n]);
    return host;
  };
  const guests: P2PRoom[] = [];
  const echoes = new Map<P2PRoom, number[]>();
  const failed = new Set<P2PRoom>();
  const makeGuest = async (code: string) => {
    const guest = makeRoom('guest');
    guest.onReconnectFailed = () => {
      note(`GUEST ${guest.localPeerId.slice(-4)} gave up`);
      failed.add(guest);
    };
    guest.onPeerLeft = (_id, why) => note(`GUEST ${guest.localPeerId.slice(-4)} left ${why}`);
    guest.onMessage = (_id, msg) => echoes.set(guest, [...(echoes.get(guest) ?? []), (msg as { n: number }).n]);
    await guest.joinRoom(code, 'Guest');
    return guest;
  };
  const rooms: P2PRoom[] = [];
  let host = makeHost();
  try {
    let info = await host.hostRoom('Host');
    assert.ok(info);
    const count = 1 + Math.floor(rnd.next() * 5);
    for (let i = 0; i < count; i++) {
      await advance(rnd.between(0, 3000));
      guests.push(await makeGuest(info.roomCode));
    }
    const at = rnd.between(1000, TROUBLE_MS - 15_000);
    await advance(at);
    if (story === 'guestReload') {
      for (let i = 0; i < guests.length; i++) {
        if (!rnd.chance(0.6)) continue;
        note(`reload ${guests[i].localPeerId.slice(-4)}`);
        guests[i].close();
        guests[i] = await makeGuest(info.roomCode);
        await advance(rnd.between(0, 2000));
      }
    }
    if (story === 'hostReload') {
      note('host reload');
      host.close();
      rooms.push(host);
      const before = [...guests];
      host = makeHost();
      info = await host.hostRoom('Host');
      assert.ok(info);
      // The guests are sent the new code. A guest of the closed room must not believe it is still connected.
      await advance(rnd.between(0, 5000));
      for (const old of before) old.close();
      guests.length = 0;
      for (let i = 0; i < count; i++) guests.push(await makeGuest(info.roomCode));
    }
    if (story === 'drop') {
      host.setInMatch(true, count);
      for (const g of guests) {
        g.setInMatch(true);
        if (rnd.chance(0.7) && g.hostPeerId) {
          note(`drop ${g.localPeerId.slice(-4)}`);
          g._removePeer(g.hostPeerId, 'channel_closed');
        }
      }
    }
    await advance(TROUBLE_MS - at);
    world.trouble.on = false;
    note('TROUBLE ENDS');
    const ready = () =>
      host.getPeers().length === guests.length &&
      guests.every(
        (g) => g.getStatus().state === 'connected' && host.getPeers().some((p) => p.peerId === g.localPeerId)
      );
    let settled = 0;
    while (settled < SETTLE_MS && !ready()) {
      settled += await advance(1000, ready);
      // A guest that gave up tells its player, who joins again.
      for (const [i, g] of guests.entries()) {
        if (!failed.has(g)) continue;
        failedReconnects++;
        g.close();
        guests[i] = await makeGuest(info.roomCode);
      }
    }
    await advance(1000);
    if (!ready())
      note(
        `NOT READY host ${JSON.stringify(host.getPeers().map((p) => p.peerId.slice(-4)))} guests ${guests.map((g) => `${g.localPeerId.slice(-4)} ${g.getStatus().state} ${g.getStatus().connectionPhase}`).join(', ')}`
      );
    assert.ok(ready(), 'every guest must be connected');
    for (const n of [1, 2]) {
      for (const g of guests) assert.equal(g.sendToHost({ t: 'x', n }), true);
      assert.equal(host.broadcast({ t: 'x', n }), guests.length);
      await advance(200);
    }
    for (const g of guests) {
      assert.deepEqual(got.get(g.localPeerId), [1, 2]);
      assert.deepEqual(echoes.get(g), [1, 2]);
      assert.equal(seats.get(g.localPeerId), 1);
    }
    if (VERBOSE && settled > 15_000) console.log(`seed ${seed} ${story} SLOW ${settled}\n${world.log.join('\n')}`);
    return { settled, gaveUp: failedReconnects };
  } catch (err) {
    if (VERBOSE) console.log(`seed ${seed} ${story}\n${world.log.join('\n')}`);
    throw err;
  } finally {
    world.trouble.on = false;
    for (const room of [host, ...guests, ...rooms]) room.close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
}

for (const story of STORIES) {
  test(`nobody is locked out, joined twice or left waiting: ${story}`, async () => {
    const failures: string[] = [];
    const times: number[] = [];
    let gaveUp = 0;
    for (let seed = FIRST_SEED; seed < FIRST_SEED + SEEDS / STORIES.length; seed++) {
      try {
        const r = await play(seed, story);
        times.push(r.settled);
        gaveUp += r.gaveUp;
      } catch (err) {
        failures.push(`seed ${seed}: ${(err as Error).message.split('\n')[0]}`);
      }
    }
    times.sort((a, b) => a - b);
    if (process.env.SIGNAL_SEEDS)
      console.log(
        `${story}: runs ${times.length + failures.length}, failed ${failures.length}, gave up ${gaveUp}, settled p50 ${times[times.length >> 1]} p95 ${times[Math.floor(times.length * 0.95)]} max ${times.at(-1)}`
      );
    assert.deepEqual(failures, []);
  });
}

test('a store that loses an expiry never bans an address for good', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const run = createFakeRedis();
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const cmd = JSON.parse(String(init.body)) as string[];
    if (cmd[0] === 'EXPIRE') return new Response('{}', { status: 500 });
    return new Response(JSON.stringify({ result: run(cmd) }));
  });
  try {
    const store = createUpstashSignalStore('https://store.example', 'token');
    const ask = () => store.checkRateLimit('ip:x', 3, 60).catch(() => true);
    for (let i = 0; i < 3; i++) assert.equal(await ask(), true);
    assert.equal(await ask(), false);
    vi.setSystemTime(Date.now() + 61_000);
    assert.equal(await ask(), true);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

test('a late answer to an old offer does not hide the answer to the new one', async () => {
  const run = createFakeRedis();
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    return new Response(JSON.stringify({ result: run(JSON.parse(String(init.body)) as string[]) }));
  });
  try {
    for (const store of [createMemorySignalStore(), createUpstashSignalStore('https://store.example', 'token')]) {
      const answer = (offerId: string) => ({ hostPeerId: 'h', offerId, sdp: offerId, createdAt: 0 });
      await store.putAnswer('MALF-ABCD', 'guest', answer('S:new'), 60);
      await store.putAnswer('MALF-ABCD', 'guest', answer('S:old'), 60);
      assert.equal((await store.getAnswer('MALF-ABCD', 'guest', 'S:new'))?.sdp, 'S:new');
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
