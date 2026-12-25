/**
 * Seeded headless game loop and host → wire → guest benchmark.
 * Build with bun build tools/measure-match.mjs --target=node --outfile=/tmp/match.mjs.
 * node /tmp/match.mjs [players] [ticks] [mapId] [reinforcements per team] [--seed N] [--fronts] [--binary | --offline]
 * --fronts fights three crater-heavy battles at once and tops them up every five game seconds.
 * Add --hash-every N on separate correctness runs to locate intermediate divergences.
 * Add --playback to run the guest interpolation buffer and visuals at a fixed 60 Hz.
 * Default to JSON for historical comparisons. --binary exercises the shipped codec and framing.
 * Offline runs use one idle local human slot and no guest or snapshot work.
 * For a V8 profile, add --cpu-prof before the script name.
 */
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { matchConfig, deployArmies, deployBattlefronts } from './bench/scenarios.mjs';
import { Simulation } from '../src/game/simulation.js';
import { SIM_DT } from '../src/game/config.js';
import { computeSimCheckpointHash } from '../src/game/replayManager.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { NetSession, SNAPSHOT_HISTORY_SIZE, SNAPSHOT_INTERVAL_MS } from '../src/net/netSync.js';
import { encodeBinarySnapshot, decodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { packSnapshotBytes, unpackSnapshotBytes } from '../src/net/snapshotPacking.js';
import { snapshotFrames, SnapshotAssembler } from '../src/net/snapshotFrames.js';

const { values, positionals: args } = parseArgs({
  allowPositionals: true,
  options: {
    seed: { type: 'string', default: '1337' },
    'hash-every': { type: 'string', default: '0' },
    binary: { type: 'boolean', default: false },
    offline: { type: 'boolean', default: false },
    playback: { type: 'boolean', default: false },
    fronts: { type: 'boolean', default: false },
  },
});
const { offline, binary, playback, fronts } = values;
if (offline && playback) throw new Error('Guest playback requires a networked run');
const seed = Number(values.seed);
const interval = Number(values['hash-every']);
if (fronts && Number(args[3] ?? 0)) throw new Error('Choose fronts or reinforcements');
if (args.length > 4 || (offline && binary)) throw new Error('Expected four positional options at most and one mode');
if (!values.seed.trim() || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
  throw new Error('Expected an unsigned 32-bit seed');
if (!Number.isSafeInteger(interval) || interval < 0) throw new Error('Expected a nonnegative hash interval');
const players = Number(args[0] ?? 6);
const ticks = Number(args[1] ?? 3600);
const mapId = args[2] ?? (players === 2 ? 'rustbasin' : 'helios_commons');
const reinforcements = Number(args[3] ?? 0);
if (
  ![players, ticks, reinforcements].every(Number.isSafeInteger) ||
  players < 2 ||
  players > 6 ||
  ticks < 1 ||
  reinforcements < 0
) {
  throw new Error('Expected 2–6 players, positive ticks and nonnegative reinforcements');
}
const config = { ...matchConfig(players, mapId, offline), seed };
const samples = new Map();
const wireHash = createHash('sha256');
const assembler = new SnapshotAssembler();
let lastBytes;
const record = (key, start) => {
  const elapsed = performance.now() - start;
  if (!samples.has(key)) samples.set(key, []);
  samples.get(key).push(elapsed);
};
const start = performance.now();
const host = new Simulation(config);
record('init', start);
if (host.teams.length !== players) throw new Error('Map does not support requested player count');
const guest = offline ? null : new Simulation({ ...config, isNetClient: true, localTeam: 1 });
const session = playback ? new NetSession() : null;
const history = [];
const framesPerTick = Math.round(60 * SIM_DT);
// Dense, converging armies exercise movement, target acquisition and large snapshots.
const orderStart = performance.now();
deployArmies(host, players, reinforcements);
if (fronts) deployBattlefronts(host);
if (reinforcements || fronts) record('deploy', orderStart);
let hostBase = null;
let guestBase = null;
let wireBytes = 0;
let snapshots = 0;
let nextSend = 0;
let maxUnits = 0;
const checkpoints = interval ? [] : undefined;
const stateHash = (state) => createHash('sha256').update(JSON.stringify(state)).digest('hex');
for (let i = 0; i < ticks && !host.gameOver; i++) {
  if (fronts && i % 100 === 99) deployBattlefronts(host, true);
  const t = performance.now();
  host.step(SIM_DT);
  record('step', t);
  maxUnits = Math.max(maxUnits, host.units.length);
  if (session) {
    // Poll the host throttle once per frame. Let effects expire and
    // advance interpolation even on frames with no new packets.
    for (let frame = 0; frame < framesPerTick; frame++) {
      const now = Math.round((i + frame / framesPerTick) * SIM_DT * 1000);
      if (now >= nextSend) sendSnapshot(now);
      const frameStart = performance.now();
      guest.stepNetClient(SIM_DT / framesPerTick, session.getSnapshotBuffer());
      record('client', frameStart);
    }
  } else if (guest && i * SIM_DT * 1000 >= nextSend) {
    sendSnapshot();
  }
  if (interval && host.tick % interval === 0) {
    checkpoints.push({
      tick: host.tick,
      save: stateHash(host.serializeState()),
      ...worldHashes(),
    });
  }
}
function sendSnapshot(arrivalMs) {
  nextSend = (arrivalMs ?? nextSend) + SNAPSHOT_INTERVAL_MS;
  const packStart = performance.now();
  const packet = host.packNetSnapshot(hostBase?.eventSeq ?? 0, hostBase);
  packet.netSeq = ++snapshots;
  if (session) packet.serverTime = arrivalMs;
  record('pack', packStart);
  const rebuildStart = performance.now();
  hostBase = reconstructFullNetSnapshot(hostBase, packet);
  record('rebuild', rebuildStart);
  const wireStart = performance.now();
  let incoming;
  if (binary) {
    const bytes = encodeBinarySnapshot(packet);
    const frames = bytes && snapshotFrames(packSnapshotBytes(bytes, packet.delta ? lastBytes : undefined));
    if (!frames) throw new Error('Failed to frame snapshot');
    record('encode', wireStart);
    const decodeStart = performance.now();
    let received;
    for (const frame of frames) received = assembler.push(frame.buffer);
    received &&= unpackSnapshotBytes(received, packet.delta ? lastBytes : undefined);
    incoming = received && decodeBinarySnapshot(received);
    lastBytes = bytes;
    if (!incoming) throw new Error('Failed to decode snapshot');
    record('decode', decodeStart);
    for (const frame of frames) {
      wireBytes += frame.byteLength;
      wireHash.update(frame);
    }
  } else {
    const json = JSON.stringify(packet);
    incoming = JSON.parse(json);
    record('json', wireStart);
    wireBytes += Buffer.byteLength(json);
    wireHash.update(json);
  }
  const applyStart = performance.now();
  guestBase = reconstructFullNetSnapshot(guestBase, incoming);
  session?._pushSnapshotToBuffer(guestBase, arrivalMs);
  if (!guest.applyNetSnapshot(guestBase)) throw new Error('Rejected snapshot');
  record('receive', applyStart);
  // Keep the same number of full snapshots live as the host and guest.
  if (session) history[snapshots % SNAPSHOT_HISTORY_SIZE] = [hostBase, guestBase];
}
const saveStart = performance.now();
const save = JSON.stringify(host.serializeState());
record('save', saveStart);
function crystalHash({ crystalSim }) {
  const { amount, amountFrac, roots, variant, rootVariant, loose, growthScale, rootTexData, instanceData } = crystalSim;
  const hash = createHash('sha256');
  for (const layer of [amount, amountFrac, roots, variant, rootVariant, loose, growthScale, rootTexData, instanceData]) {
    hash.update(new Uint8Array(layer.buffer, layer.byteOffset, layer.byteLength));
  }
  return hash.digest('hex');
}

function fogHash(sim) {
  // Save data only distinguishes explored and unexplored terrain. Preserve
  // the current visibility and published texture for each viewpoint too.
  const hash = createHash('sha256');
  for (const fog of [sim.fog, ...sim.teamFogs]) {
    hash.update(fog.grid);
    if (fog.texData) hash.update(fog.texData);
  }
  return hash.digest('hex');
}

function worldHashes() {
  return {
    replay: computeSimCheckpointHash(host),
    crystals: crystalHash(host),
    fog: fogHash(host),
    ambient: stateHash([host.hoverTraffic, host.groundTraffic, host.civilians]),
    guestCrystals: guest ? crystalHash(guest) : null,
    guestFog: guest ? fogHash(guest) : null,
    guestSave: guest ? stateHash(guest.serializeState()) : null,
    ...(playback && {
      clientFrames: samples.get('client').length,
      guestVisuals: stateHash([
        guest.time, guest.hoverTraffic, guest.groundTraffic, guest.civilians,
        guest.effects, guest.beams, guest.projectiles, guest.lights,
        guest.units.map((u) => [u.id, u.x, u.y, u.z, u.yaw, u.turretYaw, u.walkPhase, u.prevX, u.prevZ]),
        guest.buildings.map((b) => [b.id, b.turretYaw, b.gateOpen, b.hitFlash]),
      ]),
    }),
  };
}

const milliseconds = {};
for (const [key, times] of samples) {
  // Keep the first-use spike visible without trimming it out of the distribution.
  const firstTick = times[0];
  let maxAfterFirst = 0;
  if (key === 'step') {
    for (let i = 1; i < times.length; i++) maxAfterFirst = Math.max(maxAfterFirst, times[i]);
  }
  times.sort((a, b) => a - b);
  const at = (p) => times[Math.ceil(times.length * p) - 1];
  milliseconds[key] = {
    samples: times.length,
    total: times.reduce((a, b) => a + b, 0),
    median: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: at(1),
    ...(key === 'step' && {
      firstTick,
      ...(times.length > 1 && { maxAfterFirst }),
      overBudget: times.filter((time) => time > SIM_DT * 1000).length,
    }),
  };
}
const result = {
  seed,
  players,
  mapId,
  reinforcements,
  offline,
  binary,
  ticks: host.tick,
  maxUnits,
  snapshots,
  wireBytes,
  checkpoints,
  wire: guest ? wireHash.digest('hex') : null,
  save: createHash('sha256').update(save).digest('hex'),
  ...worldHashes(),
  milliseconds,
};
// Allow the runtime to flush piped JSON before closing a headless run.
process.stdout.write(JSON.stringify(result, null, 2) + '\n', () => process.exit(0));
