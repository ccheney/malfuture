/**
 * Compare two builds of measure-match.mjs in fresh, alternating processes.
 * node tools/compare-matches.mjs before.mjs after.mjs [--runs 5] [--scenarios offline,battle] [--hash-every N] [--json]
 * See docs/performance-hill-climb.md for building identical benchmark drivers.
 */
import { deepStrictEqual } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { summarizePairs } from './bench/pairs.mjs';

const scenarios = {
  offline: [2, 3600, 'rustbasin', 0, '--offline'],
  offlineSix: [6, 3600, 'helios_commons', 0, '--offline'],
  duel: [2, 3600, 'rustbasin', 0, '--binary'],
  six: [6, 3600, 'helios_commons', 0, '--binary'],
  city: [2, 3600, 'blackout_megaplex', 0, '--binary', '--seed', 31781],
  battle: [6, 600, 'helios_commons', 80, '--binary'],
  battle2: [6, 1200, 'helios_commons', 80, '--binary', '--seed', 31781],
  playback: [6, 1200, 'helios_commons', 80, '--binary', '--playback', '--seed', 31781],
  ring: [6, 1200, 'six_sector_ring', 80, '--binary', '--seed', 8675309],
  fronts: [6, 900, 'helios_commons', 0, '--fronts', '--binary', '--seed', 31781],
  late: [6, 12000, 'helios_commons', 0, '--binary'],
};
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    runs: { type: 'string', default: '5' },
    scenarios: { type: 'string', default: 'offline,duel,six,battle' },
    'hash-every': { type: 'string', default: '0' },
    json: { type: 'boolean' },
  },
});
const runs = Number(values.runs);
const selected = values.scenarios.split(',');
const interval = Number(values['hash-every']);
if (!Number.isSafeInteger(interval) || interval < 0) throw new Error('Expected a nonnegative hash interval');
if (positionals.length !== 2 || !Number.isSafeInteger(runs) || runs <= 0)
  throw new Error('Provide before and after bundles and a positive run count');
if (selected.some((name) => !Object.hasOwn(scenarios, name)) || new Set(selected).size !== selected.length)
  throw new Error('Choose distinct scenarios from ' + Object.keys(scenarios).join(', '));

function metrics(times) {
  const result = Object.fromEntries(Object.entries(times).map(([name, entry]) => [name, entry.total]));
  for (const key of ['median', 'p95', 'p99', 'max', 'overBudget']) result[key] = times.step[key];
  for (const key of ['firstTick', 'maxAfterFirst']) {
    if (Object.hasOwn(times.step, key)) result[key] = times.step[key];
  }
  if (times.client) result.clientP95 = times.client.p95;
  if (times.pack) result.network = result.pack + result.rebuild + result.encode + result.decode + result.receive;
  for (const [key, value] of Object.entries(result)) {
    if (!Number.isFinite(value)) throw new Error('Missing or invalid measurement for ' + key);
  }
  return result;
}

const bundles = { before: resolve(positionals[0]), after: resolve(positionals[1]) };
const results = {};
for (const name of selected) {
  const args = scenarios[name].map(String);
  if (interval) args.push('--hash-every', String(interval));
  const measurements = { before: [], after: [] };
  let reference;
  for (let run = 0; run < runs; run++) {
    for (const side of run % 2 ? ['after', 'before'] : ['before', 'after']) {
      console.error(`${name} ${run + 1}/${runs} ${side}`);
      // Frequent intermediate hashes in the long match exceed the default pipe limit.
      const raw = execFileSync(process.execPath, [bundles[side], ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 ** 2 });
      const { milliseconds, ...outcome } = JSON.parse(raw);
      if (!outcome.save || !outcome.crystals || !outcome.ambient || !outcome.fog || !outcome.replay ||
          (interval && outcome.checkpoints?.length !== Math.floor(outcome.ticks / interval)) ||
          (args.includes('--playback') && (!outcome.guestVisuals || !outcome.clientFrames || !milliseconds.client)) ||
          (!outcome.offline && (!outcome.binary || !outcome.guestSave || !outcome.guestCrystals || !outcome.guestFog || !outcome.wire))) {
        throw new Error('Both bundles must use the same current benchmark driver');
      }
      reference ??= outcome;
      if (interval) {
        for (const [index, checkpoint] of reference.checkpoints.entries()) {
          deepStrictEqual(outcome.checkpoints[index], checkpoint, `${name} diverged by tick ${checkpoint.tick}`);
        }
      }
      deepStrictEqual(outcome, reference);
      measurements[side].push(metrics(milliseconds));
    }
  }
  const summary = {};
  deepStrictEqual(Object.keys(measurements.before[0]), Object.keys(measurements.after[0]),
    'Use the same benchmark driver for both builds');
  for (const key of Object.keys(measurements.before[0])) {
    summary[key] = summarizePairs(measurements.before.map((m) => m[key]), measurements.after.map((m) => m[key]));
  }
  results[name] = { args, outcome: reference, summary, measurements };
  if (!values.json) {
    console.log(`\n${name}  ${reference.ticks} ticks  ${reference.maxUnits} peak units  ${reference.wireBytes} bytes  hashes matched`);
    for (const [key, { before, after, changePercent, lower, tied }] of Object.entries(summary)) {
      const change = changePercent === null ? '' : ` (${changePercent.toFixed(1)}%)`;
      const unit = key === 'overBudget' ? 'ticks' : 'ms';
      console.log(`${key.padEnd(12)} ${before.toFixed(3)} → ${after.toFixed(3)} ${unit}${change}  lower in ${lower}/${runs}, tied in ${tied}`);
    }
  }
}
const engine = process.versions.bun ? `Bun ${process.versions.bun}` : `Node ${process.version}`;
if (values.json) console.log(JSON.stringify({ engine, platform: process.platform, arch: process.arch, bundles, runs, results }, null, 2));
