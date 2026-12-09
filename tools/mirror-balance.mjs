/**
 * Headless AI-vs-AI mirror-match balance harness (#64). Run with `npm run balance`; it is not part of
 * `npm run verify:all`.
 *
 * Every job is one match between two sides of the same faction, difficulty and personality on a
 * symmetric preset, played once with `sceneRules: true` and once with `sceneRules: false` on the same
 * seed. A match ends in one of three outcomes: side 0 wins, side 1 wins, or undecided (no winner by
 * the tick cap). There is no score fallback: an undecided match counts for neither side.
 *
 * Rows (all over decided matches only):
 *  1. At least 70% of matches decided, with rules on and with rules off.
 *  2. Side 0 wins 45%-55% of the decided matches with rules on.
 *  3. Median length of decided matches, rules on vs off, within 15%.
 *  4. No non-finite unit or building state, and every rerun match ends with the same state hash.
 *
 * Limit: the map generator ignores `sceneRules`, so the on and off match of a pair share one map. The
 * on/off comparison measures what the rules change in play, not what they change in layout; a layout
 * that favours one spawn shows in row 2 (spawn side, rules on), not in row 3.
 *
 * Usage:
 *   npm run balance                                   # all symmetric presets, 2 seeds each
 *   npm run balance -- --quick                        # 7 presets, 2 seeds each, shorter cap
 *   node tools/mirror-balance.mjs --ticks 36000 --credits 5000 --seeds 2 --workers 8 --rerun 4
 */

import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

export const SYMMETRIC_2TEAM_PRESETS = [
  'rustbasin',
  'bridgehead',
  'caldera',
  'quadrant_megaplex',
  'fourway_overpass',
  'vitrix_basin',
  'six_sector_ring',
  'spire_citadel_hex',
  'grand_causeway',
  'orbital_graveyard',
  'maglev_ringline',
  'shattered_causeway',
  'resonator_spire',
  'blackout_megaplex',
  'sunken_harbor',
  'terrace_mesa',
  'neon_undercity',
  'nomad_badlands',
];

export const QUICK_MIRROR_PRESETS = [
  'rustbasin',
  'bridgehead',
  'caldera',
  'shattered_causeway',
  'blackout_megaplex',
  'sunken_harbor',
  'terrace_mesa',
];

export const MIN_DECIDED_SHARE = 0.7;
export const SIDE0_WIN_RATE_RANGE = [0.45, 0.55];
export const MAX_MEDIAN_LENGTH_DELTA = 0.15;

export const ROTATED_FACTIONS = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'];
const ROTATED_PERSONALITIES = ['boom', 'harass', 'siege', 'relic_hunter'];
const DEFAULT_FULL_TICKS = 36000; // 30 minutes @ 20 Hz
const DEFAULT_QUICK_TICKS = 24000; // 20 minutes @ 20 Hz
const DEFAULT_CREDITS = 3500;
const VICTORY_ALLIANCE_SOURCES = {
  relic_ascendance: (sim) => sim.relics?.ascendance?.alliance,
  wonder_ascendance: (sim) => sim.strategy?.wonderVictory?.alliance,
  sacred_resonator: (sim) => sim.worldMechanics?.sacredVictory?.alliance,
};

function buildSymmetricSlots(spawns, faction, difficulty) {
  const spawnCount = spawns.length;
  // On 3-spawn maps, run a symmetric 1v1 on spawns 0 vs 1 so alliance sides stay 1v1.
  const activeCount = spawnCount === 3 ? 2 : spawnCount;
  const order = Array.from({ length: activeCount }, (_, i) => i).sort(
    (a, b) => spawns[a].tx - spawns[a].tz - (spawns[b].tx - spawns[b].tz) || spawns[a].tx - spawns[b].tx || a - b
  );
  const sideOf = new Array(activeCount).fill(1);
  for (let rank = 0; rank < order.length; rank++) {
    sideOf[order[rank]] = rank < order.length / 2 ? 1 : 2;
  }
  return Array.from({ length: activeCount }, (_, i) => ({
    isHuman: false,
    faction,
    difficulty,
    allianceTeam: sideOf[i],
  }));
}

export function median(values) {
  if (!values || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** 32-bit FNV-1a of a string, as 8 hex digits. */
function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Hash of the end state of a match: tick, outcome, every unit and building, every team's stock. */
export function matchStateHash(sim) {
  const q = (n) => (Number.isFinite(n) ? Math.round(n * 100) : 'NaN');
  const parts = [`t${sim.tick}|g${sim.gameOver ? 1 : 0}|w${sim.winner}|${sim.victoryReason || ''}`];
  for (const u of [...sim.units].sort((a, b) => a.id - b.id)) {
    parts.push(`u${u.id},${u.type},${u.team},${q(u.x)},${q(u.z)},${q(u.hp)}`);
  }
  for (const b of [...sim.buildings].sort((a, b2) => a.id - b2.id)) {
    parts.push(`b${b.id},${b.type},${b.team},${q(b.x)},${q(b.z)},${q(b.hp)}`);
  }
  for (const t of sim.teams || []) parts.push(`c${q(t.credits)},${q(t.alloy)}`);
  return fnv1a(parts.join(';'));
}

/**
 * Side (0 or 1) whose alliance won, or -1. For a relic, wonder or sacred site win the alliance is read
 * from that victory: on maps with more than two teams those wins store an alliance number in
 * `sim.winner`, not a team index, when the local team is not on the winning side.
 */
function winnerSideOf(sim, slots) {
  if (!sim.gameOver) return -1;
  const source = VICTORY_ALLIANCE_SOURCES[sim.victoryReason];
  const alliance = source ? source(sim) : slots[sim.winner]?.allianceTeam;
  return alliance === 1 ? 0 : alliance === 2 ? 1 : -1;
}

export function runSingleMirrorMatch(deps, spec) {
  const { Simulation, SIM_DT, generateMap, AI_PERSONALITIES } = deps;
  const {
    mapId,
    sceneRules = true,
    seed = 1337,
    faction = 'ironbloom',
    difficulty = 'brutal',
    personality = null,
    startingCredits,
    maxTicks = DEFAULT_FULL_TICKS,
  } = spec;

  const map = generateMap(mapId, seed);
  const slots = buildSymmetricSlots(map.spawns, faction, difficulty);

  const sim = new Simulation({
    providedMap: map,
    seed,
    enableAI: true,
    ...(Number.isFinite(startingCredits) ? { startingCredits } : {}),
    mutators: { sceneRules },
    slots,
  });

  if (personality && AI_PERSONALITIES?.[personality]) {
    const pSpec = AI_PERSONALITIES[personality];
    for (const ctrl of sim.aiControllers) {
      ctrl.personalityId = personality;
      if (ctrl.brain) {
        ctrl.brain.personalityId = personality;
        ctrl.brain.personality = pSpec;
      }
    }
  }

  for (let tick = 0; tick < maxTicks && !sim.gameOver; tick++) {
    sim.step(SIM_DT);
  }

  let nonFiniteCount = 0;
  for (const e of [...sim.units, ...sim.buildings]) {
    if (!Number.isFinite(e.x) || !Number.isFinite(e.z) || !Number.isFinite(e.hp)) nonFiniteCount++;
  }

  const winnerSide = winnerSideOf(sim, slots);
  return {
    ...spec,
    spawnCount: slots.length,
    outcome: winnerSide === 0 ? 'side0' : winnerSide === 1 ? 'side1' : 'undecided',
    reason: sim.gameOver ? sim.victoryReason || 'elimination' : 'tick_cap',
    timeSec: Math.round(sim.time * 10) / 10,
    ticksRun: sim.tick,
    stateHash: matchStateHash(sim),
    nonFiniteCount,
  };
}

export function buildMirrorSchedule(options = {}) {
  const quick = Boolean(options.quick);
  const maps =
    Array.isArray(options.maps) && options.maps.length > 0
      ? options.maps
      : quick
        ? QUICK_MIRROR_PRESETS
        : SYMMETRIC_2TEAM_PRESETS;
  const seedsPerMap = Math.max(1, Number(options.seedsPerMap ?? 2));
  const maxTicks = Math.max(100, Number(options.ticks ?? (quick ? DEFAULT_QUICK_TICKS : DEFAULT_FULL_TICKS)));
  const difficulty = options.difficulty || 'brutal';
  const baseSeed = Number(options.baseSeed ?? 1200);
  const startingCredits = Number.isFinite(options.startingCredits) ? Number(options.startingCredits) : DEFAULT_CREDITS;

  const jobs = [];
  for (let mi = 0; mi < maps.length; mi++) {
    const mapId = maps[mi];
    for (let si = 0; si < seedsPerMap; si++) {
      const idx = mi * seedsPerMap + si;
      const seed = baseSeed + idx * 97;
      const faction = ROTATED_FACTIONS[idx % ROTATED_FACTIONS.length];
      const personality =
        options.syncPersonality === false ? null : ROTATED_PERSONALITIES[idx % ROTATED_PERSONALITIES.length];
      for (const sceneRules of [true, false]) {
        jobs.push({ mapId, sceneRules, seed, faction, difficulty, personality, startingCredits, maxTicks });
      }
    }
  }
  return jobs;
}

/** Jobs run twice to check determinism: `count` of them, spread evenly over the schedule. */
export function pickRerunJobs(jobs, count) {
  const n = Math.max(0, Math.min(jobs.length, Math.floor(count)));
  if (n === 0) return [];
  const step = jobs.length / n;
  return Array.from({ length: n }, (_, i) => ({ ...jobs[Math.floor(i * step)], rerun: true }));
}

function tally(results) {
  const side0 = results.filter((r) => r.outcome === 'side0').length;
  const side1 = results.filter((r) => r.outcome === 'side1').length;
  const total = results.length;
  const decided = side0 + side1;
  return { total, decided, side0, side1, undecided: total - decided, decidedShare: total > 0 ? decided / total : 0 };
}

export function summarizeMirrorBalance(results, reruns = []) {
  const on = results.filter((r) => r.sceneRules);
  const off = results.filter((r) => !r.sceneRules);
  const onT = tally(on);
  const offT = tally(off);
  const decidedOn = on.filter((r) => r.outcome !== 'undecided');
  const decidedOff = off.filter((r) => r.outcome !== 'undecided');
  const side0WinRateOn = onT.decided > 0 ? onT.side0 / onT.decided : 0;
  const medianTimeOnSec = Math.round(median(decidedOn.map((r) => r.timeSec)) * 10) / 10;
  const medianTimeOffSec = Math.round(median(decidedOff.map((r) => r.timeSec)) * 10) / 10;
  const medianTimeDiffRatio =
    medianTimeOffSec > 0 ? Math.abs(medianTimeOnSec - medianTimeOffSec) / medianTimeOffSec : 0;
  const nonFiniteTotal = [...results, ...reruns].reduce((acc, r) => acc + (r.nonFiniteCount || 0), 0);

  const key = (r) => `${r.mapId}:${r.seed}:${r.sceneRules ? 'on' : 'off'}`;
  const firstRun = new Map(results.map((r) => [key(r), r]));
  const rerunMismatches = reruns
    .filter((r) => firstRun.get(key(r))?.stateHash !== r.stateHash)
    .map((r) => `${key(r)} ${firstRun.get(key(r))?.stateHash} vs ${r.stateHash}`);

  const byPreset = {};
  for (const mapId of [...new Set(results.map((r) => r.mapId))]) {
    byPreset[mapId] = {
      on: tally(on.filter((r) => r.mapId === mapId)),
      off: tally(off.filter((r) => r.mapId === mapId)),
    };
  }
  const reasons = {};
  for (const r of results) {
    const k = `${r.sceneRules ? 'on' : 'off'}:${r.reason}`;
    reasons[k] = (reasons[k] || 0) + 1;
  }

  const failures = [];
  if (on.length === 0 || off.length === 0) failures.push('expected matches with sceneRules on and off');
  if (onT.decidedShare < MIN_DECIDED_SHARE || offT.decidedShare < MIN_DECIDED_SHARE) {
    failures.push(
      `decided share on ${onT.decided}/${onT.total}, off ${offT.decided}/${offT.total}: below ${MIN_DECIDED_SHARE * 100}%`
    );
  }
  if (side0WinRateOn < SIDE0_WIN_RATE_RANGE[0] || side0WinRateOn > SIDE0_WIN_RATE_RANGE[1]) {
    failures.push(
      `side 0 won ${onT.side0}/${onT.decided} decided matches with rules on (${(side0WinRateOn * 100).toFixed(1)}%), outside 45%-55%`
    );
  }
  if (medianTimeDiffRatio > MAX_MEDIAN_LENGTH_DELTA) {
    failures.push(
      `median decided length on ${medianTimeOnSec}s vs off ${medianTimeOffSec}s (${(medianTimeDiffRatio * 100).toFixed(1)}%), over 15%`
    );
  }
  if (nonFiniteTotal > 0) failures.push(`${nonFiniteTotal} non-finite unit or building values`);
  if (rerunMismatches.length > 0) failures.push(`rerun state hash mismatch: ${rerunMismatches.join('; ')}`);

  return {
    pairs: Math.min(on.length, off.length),
    matchesTotal: results.length,
    on: onT,
    off: offT,
    side0WinRateOn,
    medianTimeOnSec,
    medianTimeOffSec,
    medianTimeDiffRatio,
    nonFiniteTotal,
    rerunsChecked: reruns.length,
    rerunMismatches,
    byPreset,
    reasons,
    passed: failures.length === 0,
    failures,
  };
}

/** Load the simulation modules through Vite with no file watcher, so the process can exit cleanly. */
async function loadDeps() {
  const { createServer } = await import('vite');
  const vite = await createServer({
    server: { middlewareMode: true, ws: false, watch: null },
    appType: 'custom',
    logLevel: 'silent',
  });
  const [simMod, cfgMod, mapMod, brainMod] = await Promise.all([
    vite.ssrLoadModule('/src/game/simulation.ts'),
    vite.ssrLoadModule('/src/game/config.ts'),
    vite.ssrLoadModule('/src/game/mapGen.ts'),
    vite.ssrLoadModule('/src/game/ai/utilityBrain.ts'),
  ]);
  return {
    vite,
    deps: {
      Simulation: simMod.Simulation,
      SIM_DT: cfgMod.SIM_DT,
      generateMap: mapMod.generateMap,
      AI_PERSONALITIES: brainMod.AI_PERSONALITIES,
    },
  };
}

export async function runJobsInWorkerPool(workerPath, workerInitData, jobs, requestedWorkers, label = 'worker') {
  const numWorkers = Math.max(1, Math.min(requestedWorkers, jobs.length));
  const results = new Array(jobs.length);
  let nextIdx = 0;
  let completed = 0;

  await new Promise((resolve, reject) => {
    let settled = false;
    const workers = [];
    const fail = (err) => {
      if (settled) return;
      settled = true;
      for (const wk of workers) wk.terminate().catch(() => {});
      reject(err);
    };
    const shutdownWorker = (wk) =>
      new Promise((done) => {
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          wk.terminate()
            .catch(() => {})
            .finally(done);
        };
        const timer = setTimeout(finish, 500);
        timer.unref?.();
        wk.once('exit', () => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          done();
        });
        wk.on('message', (m) => {
          if (m?.stopped) finish();
        });
        wk.postMessage({ stop: true });
      });
    const dispatch = (wk) => {
      if (nextIdx < jobs.length) {
        const idx = nextIdx++;
        wk.postMessage({ idx, job: jobs[idx] });
      }
    };
    for (let w = 0; w < numWorkers; w++) {
      const wk = new Worker(workerPath, { workerData: workerInitData, execArgv: [] });
      workers.push(wk);
      wk.on('message', (msg) => {
        if (msg?.stopped) return;
        if (msg?.error) {
          fail(new Error(msg.error));
          return;
        }
        results[msg.idx] = msg.result;
        completed++;
        if (completed === jobs.length && !settled) {
          settled = true;
          Promise.all(workers.map(shutdownWorker)).then(resolve, reject);
          return;
        }
        dispatch(wk);
      });
      wk.on('error', fail);
      wk.on('exit', (code) => {
        if (!settled && code !== 0) fail(new Error(`${label} exited with code ${code}`));
      });
      dispatch(wk);
    }
  });
  return results;
}

export async function runMirrorBalance(options = {}) {
  const tStart = Date.now();
  const jobs = buildMirrorSchedule(options);
  const reruns = pickRerunJobs(jobs, options.rerun ?? 2);
  const all = [...jobs, ...reruns];
  const defaultWorkers = Math.max(1, os.availableParallelism() - 2);
  const workers = Math.max(1, Number(options.workers ?? defaultWorkers));

  let outputs;
  if (workers > 1) {
    outputs = await runJobsInWorkerPool(
      fileURLToPath(import.meta.url),
      { isMirrorWorker: true },
      all,
      workers,
      'mirror worker'
    );
  } else {
    const { vite, deps } = await loadDeps();
    try {
      outputs = all.map((job) => runSingleMirrorMatch(deps, job));
    } finally {
      await vite.close();
    }
  }
  const results = outputs.filter((r) => !r.rerun);
  const rerunResults = outputs.filter((r) => r.rerun);
  const summary = summarizeMirrorBalance(results, rerunResults);
  const elapsedMs = Date.now() - tStart;

  if (!options.silent) printSummary(summary, results, elapsedMs);
  return { elapsedMs, results, reruns: rerunResults, summary };
}

function printSummary(summary, results, elapsedMs) {
  const pct = (n, d) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : '-');
  const row = (t) =>
    `decided ${t.decided}/${t.total} (${pct(t.decided, t.total)}) side0 ${t.side0} side1 ${t.side1} undecided ${t.undecided}`;
  console.log(`[balance] ${summary.matchesTotal} matches (${summary.pairs} pairs), wall ${(elapsedMs / 1000).toFixed(1)}s`);
  for (const [mapId, t] of Object.entries(summary.byPreset)) {
    console.log(`  ${mapId.padEnd(19)} on:  ${row(t.on)}`);
    console.log(`  ${''.padEnd(19)} off: ${row(t.off)}`);
  }
  console.log(`[balance] overall on:  ${row(summary.on)}`);
  console.log(`[balance] overall off: ${row(summary.off)}`);
  console.log(
    `[balance] side 0 win rate, rules on, over decided: ${summary.on.side0}/${summary.on.decided} = ${pct(summary.on.side0, summary.on.decided)}`
  );
  console.log(
    `[balance] median decided length: on ${summary.medianTimeOnSec}s off ${summary.medianTimeOffSec}s, delta ${(summary.medianTimeDiffRatio * 100).toFixed(1)}%`
  );
  console.log(`[balance] end reasons: ${JSON.stringify(summary.reasons)}`);
  console.log(
    `[balance] reruns ${summary.rerunsChecked}, hash mismatches ${summary.rerunMismatches.length}, non-finite ${summary.nonFiniteTotal}`
  );
  for (const r of results) {
    console.log(
      `  ${r.mapId.padEnd(19)} seed=${r.seed} ${r.sceneRules ? 'on ' : 'off'} ${r.outcome.padEnd(9)} ${String(r.timeSec).padStart(7)}s ${r.reason.padEnd(17)} ${r.faction}/${r.personality} ${r.stateHash}`
    );
  }
}

if (!isMainThread && workerData?.isMirrorWorker) {
  const { vite, deps } = await loadDeps();
  parentPort.on('message', async (msg) => {
    if (msg?.stop) {
      await vite.close();
      parentPort.postMessage({ stopped: true });
      parentPort.close();
      return;
    }
    if (msg?.job) {
      try {
        parentPort.postMessage({ idx: msg.idx, result: runSingleMirrorMatch(deps, msg.job) });
      } catch (err) {
        parentPort.postMessage({ error: err instanceof Error ? err.stack || err.message : String(err) });
      }
    }
  });
} else if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argv = process.argv.slice(2);
  const opts = {};
  const num = (i) => Number.parseInt(argv[i], 10);
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split('=');
    const value = () => (inline !== undefined ? Number.parseInt(inline, 10) : num(++i));
    if (flag === '--quick') opts.quick = true;
    else if (flag === '--ticks') opts.ticks = value();
    else if (flag === '--seeds') opts.seedsPerMap = value();
    else if (flag === '--workers') opts.workers = value();
    else if (flag === '--credits') opts.startingCredits = value();
    else if (flag === '--rerun') opts.rerun = value();
    else if (flag === '--maps') opts.maps = (inline ?? argv[++i]).split(',');
    else if (flag === '--no-sync-personality') opts.syncPersonality = false;
  }
  const res = await runMirrorBalance(opts);
  if (!res.summary.passed) {
    console.error('[balance] FAILED:', res.summary.failures.join('; '));
    process.exitCode = 1;
  }
}
