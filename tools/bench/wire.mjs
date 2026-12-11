import { encodeProto, decodeProto } from './protobuf.mjs';
import { matchConfig, deployArmies } from './scenarios.mjs';
import { encodeBinarySnapshot, decodeBinarySnapshot } from '../../src/net/snapshotBinary.ts';
import { snapshotFrames, SnapshotAssembler } from '../../src/net/snapshotFrames.ts';
import { P2PRoom } from '../../src/net/p2p.ts';
import { Simulation } from '../../src/game/simulation.ts';
import { reconstructFullNetSnapshot } from '../../src/game/sim/netCommands.ts';
import { SIM_DT } from '../../src/game/config.ts';

const utf8 = new TextEncoder();
const codecs = [
  { name: 'json' },
  { name: 'protobuf', encode: encodeProto, decode: decodeProto, version: 2 },
  { name: 'compact', encode: encodeBinarySnapshot, decode: decodeBinarySnapshot, version: 1 },
];
const now = () => performance.now();
const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
const pct = (arr, p) => arr.slice().sort((a, b) => a - b)[Math.floor(p * (arr.length - 1))];
function summarize(samples) {
  const field = (k) => samples.map((s) => s[k]);
  const latency = field('latency');
  return {
    packets: samples.length,
    framedBytes: field('bytes').reduce((a, b) => a + b, 0),
    messages: field('chunks').reduce((a, b) => a + b, 0),
    fragmented: samples.filter((s) => s.chunks > 1).length,
    encodeMs: avg(field('encode')),
    decodeMs: avg(field('decode')),
    hostMs: avg(field('host')),
    guestMs: avg(field('guest')),
    medianMs: pct(latency, 0.5),
    p95Ms: pct(latency, 0.95),
  };
}

function frame(room, codec, snap) {
  if (codec.encode) {
    const bytes = codec.encode(snap);
    if (!bytes) throw new Error('unsupported snapshot');
    return snapshotFrames(bytes, codec.version);
  }
  const text = JSON.stringify({ __p2p: 'app', payload: { t: 'snap', snap } });
  return text.length <= 16384 ? [text] : room._chunkFrames(text);
}

async function connect(host, guest) {
  const offer = await host.createManualInviteToken();
  const answer = await guest.acceptManualOfferToken(offer);
  await host.completeManualAnswerToken(answer);
  const deadline = now() + 10000;
  while (!host.getPeers().length || !guest.getPeers().length) {
    if (now() > deadline) throw new Error('RTC timeout');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return [host._peers.values().next().value, guest._peers.values().next().value];
}

export async function measureWire({ players, mapId, army, count, burnIn }) {
  const config = matchConfig(players, mapId);
  const sim = new Simulation(config);
  deployArmies(sim, players, army);
  for (let i = 0; i < burnIn; i++) sim.step(SIM_DT);
  if (sim.gameOver || sim.teams.length !== players) throw new Error('Unexpected benchmark setup');
  let maxUnits = sim.units.length;
  const options = {
    enableBroadcastChannel: false,
    enableTrackers: false,
    enableSignal: false,
    iceServers: [],
    trackers: [],
  };
  const host = new P2PRoom(options);
  const guest = new P2PRoom(options);
  const clients = codecs.map(() => ({
    sim: new Simulation({ ...config, isNetClient: true, localTeam: 1 }),
    base: null,
    samples: [],
  }));
  try {
    const [sender, receiver] = await connect(host, guest);
    receiver.dc.binaryType = 'arraybuffer';
    const assembler = new SnapshotAssembler();
    let incoming, active, decodeTime, complete;
    guest.onMessage = (_id, payload) => {
      if (payload?.t === 'snap') incoming = payload.snap;
    };
    receiver.dc.onmessage = ({ data }) => {
      const start = now();
      if (typeof data === 'string') guest._handleChannelMessage(receiver, data);
      else {
        const bytes = assembler.push(data, active.version);
        if (bytes) incoming = active.decode(bytes);
      }
      decodeTime += now() - start;
      if (incoming) complete();
    };
    let base = null,
      nextSend = 0,
      seq = 0;
    const warmup = 20;
    for (let tick = 0; seq < count + warmup; tick++) {
      sim.step(SIM_DT);
      maxUnits = Math.max(maxUnits, sim.units.length);
      if (tick * SIM_DT * 1000 < nextSend) continue;
      nextSend += 80;
      const keyframe = seq === 0 || (seq - warmup) % 20 === 0;
      const pack = now();
      const packet = sim.packNetSnapshot(base?.eventSeq ?? 0, keyframe ? null : base);
      packet.netSeq = ++seq;
      packet.serverTime = 1740000000000 + nextSend;
      base = reconstructFullNetSnapshot(base, packet);
      const common = now() - pack;
      const expected = JSON.stringify(packet);
      // Rotate order. No next packet until the current one reaches the guest.
      for (let j = 0; j < codecs.length; j++) {
        const mode = (seq + j) % codecs.length;
        const client = clients[mode];
        active = codecs[mode];
        incoming = null;
        decodeTime = 0;
        let timeout;
        const done = new Promise((resolve, reject) => {
          complete = resolve;
          timeout = setTimeout(() => reject(new Error('lost frame ' + seq + ' ' + active.name)), 5000);
        });
        const start = now();
        const frames = frame(host, active, packet);
        const encoded = now();
        for (const part of frames) sender.dc.send(typeof part === 'string' ? part : part.buffer);
        const sent = now();
        await done;
        clearTimeout(timeout);
        const apply = now();
        client.base = reconstructFullNetSnapshot(client.base, incoming);
        if (!client.sim.applyNetSnapshot(client.base)) throw new Error('guest rejected packet');
        const end = now();
        if (JSON.stringify(incoming) !== expected) throw new Error('wire mismatch ' + seq + ' ' + active.name);
        if (seq > warmup)
          client.samples.push({
            keyframe,
            bytes: frames.reduce((sum, f) => sum + (typeof f === 'string' ? utf8.encode(f).length : f.byteLength), 0),
            chunks: frames.length,
            encode: encoded - start,
            decode: decodeTime,
            host: common + sent - start,
            guest: decodeTime + end - apply,
            latency: end - start,
          });
      }
    }
    return {
      mapId,
      burnIn,
      players,
      maxUnits,
      results: clients.map(({ samples }, i) => ({
        codec: codecs[i].name,
        full: summarize(samples.filter((s) => s.keyframe)),
        delta: summarize(samples.filter((s) => !s.keyframe)),
      })),
    };
  } finally {
    guest.close();
    host.close();
  }
}
