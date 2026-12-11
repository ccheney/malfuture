/**
 * Seeded headless game loop and host → JSON → guest benchmark.
 * Build with bun build tools/measure-match.mjs --target=node --outfile=/tmp/match.mjs.
 * Run with node /tmp/match.mjs [players] [ticks] [mapId] [reinforcements per team].
 * For a V8 profile, add --cpu-prof before the script name.
 */
import { createHash } from 'node:crypto';
import { WORLD_SIZE } from '../src/engine/math.js';
import { Simulation } from '../src/game/simulation.js';
import { SIM_DT, FACTION_ORDER } from '../src/game/config.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';

const players = Number(process.argv[2] ?? 6);
const ticks = Number(process.argv[3] ?? 3600);
const mapId = process.argv[4] ?? (players === 2 ? 'rustbasin' : 'helios_commons');
const reinforcements = Number(process.argv[5] ?? 0);
const config = {
  mapId,
  seed: 1337,
  procedural: { players },
  slots: Array.from({ length: players }, (_, i) => ({
    faction: FACTION_ORDER[i % FACTION_ORDER.length],
    allianceTeam: i + 1,
    isHuman: false,
    difficulty: 'brutal',
  })),
};
const samples = new Map();
const wireHash = createHash('sha256');
const record = (key, start) => {
  const elapsed = performance.now() - start;
  if (!samples.has(key)) samples.set(key, []);
  samples.get(key).push(elapsed);
};
const start = performance.now();
const host = new Simulation(config);
record('init', start);
if (host.teams.length !== players) throw new Error('Map does not support requested player count');
const guest = new Simulation({ ...config, isNetClient: true, localTeam: 1 });
// Dense, converging armies exercise movement, target acquisition and large snapshots.
const orderStart = performance.now();
const center = WORLD_SIZE / 2;
for (let team = 0; team < players && reinforcements; team++) {
  const ids = [];
  const angle = team * Math.PI * 2 / players;
  for (let i = 0; i < reinforcements; i++) {
    const x = center + 48 * Math.cos(angle) + (i % 10) * 2 - 9;
    const z = center + 48 * Math.sin(angle) + Math.floor(i / 10) * 2 - 9;
    const unit = host.spawnUnit(team, i % 3 ? 'droid' : 'scout', x, z);
    if (unit) ids.push(unit.id);
  }
  host.issueMove(ids, center, center, { attackMove: true });
}
if (reinforcements) record('deploy', orderStart);
let hostBase = null;
let guestBase = null;
let wireBytes = 0;
let snapshots = 0;
let nextSend = 0;
let maxUnits = 0;
for (let i = 0; i < ticks && !host.gameOver; i++) {
  const t = performance.now();
  host.step(SIM_DT);
  record('step', t);
  maxUnits = Math.max(maxUnits, host.units.length);
  if (i * SIM_DT * 1000 < nextSend) continue;
  nextSend += 80;
  const packStart = performance.now();
  const packet = host.packNetSnapshot(hostBase?.eventSeq ?? 0, hostBase);
  packet.netSeq = ++snapshots;
  record('pack', packStart);
  const rebuildStart = performance.now();
  hostBase = reconstructFullNetSnapshot(hostBase, packet);
  record('rebuild', rebuildStart);
  const jsonStart = performance.now();
  const json = JSON.stringify(packet);
  const incoming = JSON.parse(json);
  record('json', jsonStart);
  wireBytes += Buffer.byteLength(json);
  wireHash.update(json);
  const applyStart = performance.now();
  guestBase = reconstructFullNetSnapshot(guestBase, incoming);
  if (!guest.applyNetSnapshot(guestBase)) throw new Error('Rejected snapshot');
  record('receive', applyStart);
}
const saveStart = performance.now();
const save = JSON.stringify(host.serializeState());
record('save', saveStart);
function crystalHash({ crystalSim }) {
  const { rootTexData, instanceData } = crystalSim;
  const bytes = new Uint8Array(instanceData.buffer, instanceData.byteOffset, instanceData.byteLength);
  return createHash('sha256').update(rootTexData).update(bytes).digest('hex');
}

const milliseconds = {};
for (const [key, times] of samples) {
  times.sort((a, b) => a - b);
  const at = (p) => times[Math.floor((times.length - 1) * p)];
  milliseconds[key] = {
    total: times.reduce((a, b) => a + b, 0),
    median: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
  };
}
const result = {
  players, mapId, ticks: host.tick, maxUnits, snapshots, wireBytes,
  wire: wireHash.digest('hex'),
  crystals: crystalHash(host),
  guestCrystals: crystalHash(guest),
  save: createHash('sha256').update(save).digest('hex'),
  milliseconds,
};
console.log(JSON.stringify(result, null, 2));
