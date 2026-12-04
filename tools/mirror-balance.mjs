/**
 * Headless Deterministic AI-vs-AI Mirror-Match Balance Runner (#64)
 *
 * Verifies Phase 2b rule anchor parity across maps with `sceneRules: true` vs
 * `sceneRules: false`:
 *  1. Spawn win rate with `sceneRules: true` stays between 45% and 55%.
 *  2. Median match length (`sceneRules: true` vs `false`) stays within 15%.
 *  3. Zero non-finite simulation state across all stepped mirror matches.
 *
 * Usage:
 *   node tools/mirror-balance.mjs                  # All 21 presets x 2 seeds (42 pairs = 84 matches)
 *   node tools/mirror-balance.mjs --quick          # Fast 4-map x 2-seed suite (8 pairs = 16 matches)
 *   node tools/mirror-balance.mjs --ticks 36000 --workers 14 --seeds 2
 */

import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

export const ALL_21_PRESETS = [
  'rustbasin',
  'bridgehead',
  'caldera',
  'triad_foundry',
  'hex_crossing',
  'slag_delta',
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

const ROTATED_FACTIONS = ['ironbloom', 'glassbone', 'chitin'];
const ROTATED_PERSONALITIES = ['boom', 'harass', 'siege', 'relic_hunter'];
const DEFAULT_FULL_TICKS = 24000; // 20 minutes @ 20 Hz
const DEFAULT_QUICK_TICKS = 12000; // 10 minutes @ 20 Hz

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

function median(values) {
  if (!values || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function runSingleMirrorMatch(deps, spec) {
  const { Simulation, SIM_DT, generateMap, AI_PERSONALITIES } = deps;
  const {
    mapId,
    sceneRules = true,
    swapSpawns = false,
    seed = 1337,
    faction = 'ironbloom',
    difficulty = 'brutal',
    personality = null,
    startingCredits,
    maxTicks = DEFAULT_FULL_TICKS,
  } = spec;

  const baseMap = generateMap(mapId, seed);
  let map = baseMap;
  if (swapSpawns && Array.isArray(baseMap.spawns) && baseMap.spawns.length >= 2) {
    const activeCount = baseMap.spawns.length === 3 ? 2 : baseMap.spawns.length;
    const order = Array.from({ length: activeCount }, (_, i) => i).sort(
      (a, b) =>
        baseMap.spawns[a].tx - baseMap.spawns[a].tz - (baseMap.spawns[b].tx - baseMap.spawns[b].tz) ||
        baseMap.spawns[a].tx - baseMap.spawns[b].tx ||
        a - b
    );
    const swappedSpawns = [...baseMap.spawns];
    for (let rank = 0; rank < order.length; rank++) {
      swappedSpawns[order[rank]] = baseMap.spawns[order[order.length - 1 - rank]];
    }
    map = { ...baseMap, spawns: swappedSpawns };
  }
  const slots = buildSymmetricSlots(map.spawns, faction, difficulty);
  const n = slots.length;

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
  for (let i = 0; i < sim.units.length; i++) {
    const u = sim.units[i];
    if (!Number.isFinite(u.x) || !Number.isFinite(u.z) || !Number.isFinite(u.hp)) {
      nonFiniteCount++;
    }
  }
  for (let i = 0; i < sim.buildings.length; i++) {
    const b = sim.buildings[i];
    if (!Number.isFinite(b.x) || !Number.isFinite(b.z) || !Number.isFinite(b.hp)) {
      nonFiniteCount++;
    }
  }

  const sideScores = [0, 0];
  for (let i = 0; i < n; i++) {
    const side = slots[i].allianceTeam - 1;
    const unitsAlive = sim.units.filter((u) => u.team === i && u.hp > 0).length;
    const buildingsAlive = sim.buildings.filter((b) => b.team === i && b.hp > 0).length;
    const damageDealt = sim.stats?.[i]?.damageDealt || 0;
    sideScores[side] += buildingsAlive * 500 + unitsAlive * 120 + damageDealt * 0.1;
  }

  let winnerSide = 0;
  if (sim.gameOver && sim.winner >= 0 && slots[sim.winner]) {
    winnerSide = slots[sim.winner].allianceTeam - 1;
  } else {
    winnerSide = sideScores[0] >= sideScores[1] ? 0 : 1;
  }

  return {
    mapId,
    sceneRules,
    swapSpawns: Boolean(swapSpawns),
    seed,
    spawnCount: n,
    faction,
    personality,
    gameOver: Boolean(sim.gameOver),
    winnerSide,
    reason: sim.victoryReason || (sim.gameOver ? 'elimination' : 'timeout'),
    timeSec: Math.round(sim.time * 10) / 10,
    ticksRun: sim.tick,
    side0Score: Math.round(sideScores[0]),
    side1Score: Math.round(sideScores[1]),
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
        : ALL_21_PRESETS;
  const seedsPerMap = Math.max(1, Number(options.seedsPerMap ?? (quick ? 2 : 1)));
  const maxTicks = Math.max(1000, Number(options.ticks ?? (quick ? DEFAULT_QUICK_TICKS : DEFAULT_FULL_TICKS)));
  const difficulty = options.difficulty || 'brutal';
  const baseSeed = Number(options.baseSeed ?? 1200);
  const startingCredits = Number.isFinite(options.startingCredits) ? Number(options.startingCredits) : 3500;

  const jobs = [];
  for (let mi = 0; mi < maps.length; mi++) {
    const mapId = maps[mi];
    for (let si = 0; si < seedsPerMap; si++) {
      const idx = mi * seedsPerMap + si;
      const seed = baseSeed + idx * 97;
      const faction = ROTATED_FACTIONS[idx % ROTATED_FACTIONS.length];
      const personality = options.syncPersonality === false ? null : ROTATED_PERSONALITIES[idx % ROTATED_PERSONALITIES.length];
      for (const swapSpawns of [false, true]) {
        for (const sceneRules of [true, false]) {
          jobs.push({
            mapId,
            sceneRules,
            swapSpawns,
            seed,
            faction,
            difficulty,
            personality,
            startingCredits,
            maxTicks,
          });
        }
      }
    }
  }
  return jobs;
}

export function summarizeMirrorBalance(results) {
  const on = results.filter((r) => r.sceneRules);
  const off = results.filter((r) => !r.sceneRules);
  const onDecisive = on.filter((r) => r.gameOver);
  const offDecisive = off.filter((r) => r.gameOver);

  const side0WinsOn = on.filter((r) => r.winnerSide === 0).length;
  const side0WinRateOn = on.length > 0 ? side0WinsOn / on.length : 0;
  const side0DecisiveWinRateOn =
    onDecisive.length > 0 ? onDecisive.filter((r) => r.winnerSide === 0).length / onDecisive.length : side0WinRateOn;

  const side0WinsOff = off.filter((r) => r.winnerSide === 0).length;
  const side0WinRateOff = off.length > 0 ? side0WinsOff / off.length : 0;

  const medianTimeOnSec = Math.round(median(on.map((r) => r.timeSec)) * 10) / 10;
  const medianTimeOffSec = Math.round(median(off.map((r) => r.timeSec)) * 10) / 10;
  const medianTimeDiffRatio =
    medianTimeOffSec > 0 ? Math.abs(medianTimeOnSec - medianTimeOffSec) / medianTimeOffSec : 0;

  const medianDecisiveTimeOnSec = Math.round(median(onDecisive.map((r) => r.timeSec)) * 10) / 10;
  const medianDecisiveTimeOffSec = Math.round(median(offDecisive.map((r) => r.timeSec)) * 10) / 10;
  const medianDecisiveDiffRatio =
    onDecisive.length > 0 && offDecisive.length > 0 && medianDecisiveTimeOffSec > 0
      ? Math.abs(medianDecisiveTimeOnSec - medianDecisiveTimeOffSec) / medianDecisiveTimeOffSec
      : 0;

  const nonFiniteTotal = results.reduce((acc, r) => acc + (r.nonFiniteCount || 0), 0);

  const failures = [];
  if (on.length === 0 || off.length === 0) {
    failures.push('Expected both sceneRules:true and sceneRules:false match results');
  }
  if (side0WinRateOn < 0.45 || side0WinRateOn > 0.55) {
    failures.push(`sceneRules:true spawn Side 0 win rate ${(side0WinRateOn * 100).toFixed(1)}% outside 45%-55%`);
  }
  if (medianTimeDiffRatio > 0.15) {
    failures.push(
      `Median match length delta ${(medianTimeDiffRatio * 100).toFixed(1)}% (${medianTimeOnSec}s vs ${medianTimeOffSec}s) exceeded 15%`
    );
  }
  if (nonFiniteTotal > 0) {
    failures.push(`Observed ${nonFiniteTotal} non-finite unit/building coordinates`);
  }

  return {
    pairs: Math.min(on.length, off.length),
    matchesTotal: results.length,
    onDecisiveCount: onDecisive.length,
    offDecisiveCount: offDecisive.length,
    side0WinsOn,
    side0WinRateOn,
    side0DecisiveWinRateOn,
    side0WinsOff,
    side0WinRateOff,
    medianTimeOnSec,
    medianTimeOffSec,
    medianTimeDiffRatio,
    medianDecisiveTimeOnSec,
    medianDecisiveTimeOffSec,
    medianDecisiveDiffRatio,
    nonFiniteTotal,
    passed: failures.length === 0,
    failures,
  };
}

async function runWithWorkerPool(jobs, requestedWorkers) {
  const numWorkers = Math.max(1, Math.min(requestedWorkers, jobs.length));
  const selfPath = fileURLToPath(import.meta.url);
  const results = [];
  let nextIdx = 0;

  await new Promise((resolve, reject) => {
    let completed = 0;
    let settled = false;
    const workers = [];
    const fail = (err) => {
      if (settled) return;
      settled = true;
      for (const wk of workers) wk.terminate().catch(() => {});
      reject(err);
    };

    for (let w = 0; w < numWorkers; w++) {
      const wk = new Worker(selfPath, { workerData: { isMirrorWorker: true }, execArgv: [] });
      workers.push(wk);
      wk.on('message', (msg) => {
        if (msg?.error) {
          fail(new Error(msg.error));
          return;
        }
        results.push(msg.result);
        completed++;
        if (nextIdx < jobs.length) {
          wk.postMessage({ job: jobs[nextIdx++] });
        } else {
          wk.postMessage({ stop: true });
          if (completed === jobs.length && !settled) {
            settled = true;
            resolve();
          }
        }
      });
      wk.on('error', fail);
      wk.on('exit', (code) => {
        if (!settled && code !== 0) {
          fail(new Error(`Mirror worker exited with code ${code}`));
        }
      });
      if (nextIdx < jobs.length) {
        wk.postMessage({ job: jobs[nextIdx++] });
      } else {
        wk.postMessage({ stop: true });
      }
    }
  });

  return results;
}

export async function runMirrorBalance(options = {}) {
  const tStart = Date.now();
  const jobs = buildMirrorSchedule(options);
  const defaultWorkers = Math.max(1, Math.min(14, os.cpus().length - 2));
  const workers = Number(options.workers ?? (options.deps ? 1 : defaultWorkers));

  let results;
  if (workers > 1 && !options.deps) {
    results = await runWithWorkerPool(jobs, workers);
  } else {
    let deps = options.deps;
    let vite = null;
    if (!deps) {
      const { createServer } = await import('vite');
      vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'silent' });
      const [simMod, cfgMod, mapMod, brainMod] = await Promise.all([
        vite.ssrLoadModule('/src/game/simulation.ts'),
        vite.ssrLoadModule('/src/game/config.ts'),
        vite.ssrLoadModule('/src/game/mapGen.ts'),
        vite.ssrLoadModule('/src/game/ai/utilityBrain.ts'),
      ]);
      deps = {
        Simulation: simMod.Simulation,
        SIM_DT: cfgMod.SIM_DT,
        generateMap: mapMod.generateMap,
        AI_PERSONALITIES: brainMod.AI_PERSONALITIES,
      };
    }
    try {
      results = jobs.map((job) => runSingleMirrorMatch(deps, job));
    } finally {
      if (vite) await vite.close();
    }
  }

  const summary = summarizeMirrorBalance(results);
  const elapsedMs = Date.now() - tStart;

  if (!options.silent) {
    console.log(
      `[mirror-balance] pairs=${summary.pairs} matches=${summary.matchesTotal} wall=${(elapsedMs / 1000).toFixed(1)}s`
    );
    console.log(
      `[mirror-balance] sceneRules:true winRate0=${(summary.side0WinRateOn * 100).toFixed(1)}% (${summary.side0WinsOn}/${summary.pairs}), decisive=${summary.onDecisiveCount}/${summary.pairs} (decisive winRate0=${(summary.side0DecisiveWinRateOn * 100).toFixed(1)}%)`
    );
    console.log(
      `[mirror-balance] median length: on=${summary.medianTimeOnSec}s off=${summary.medianTimeOffSec}s diff=${(summary.medianTimeDiffRatio * 100).toFixed(2)}% | decisive median: on=${summary.medianDecisiveTimeOnSec}s off=${summary.medianDecisiveTimeOffSec}s diff=${(summary.medianDecisiveDiffRatio * 100).toFixed(2)}%`
    );
    if (options.verbose) {
      const onList = results.filter((r) => r.sceneRules);
      const offByKey = new Map(
        results.filter((r) => !r.sceneRules).map((r) => [`${r.mapId}:${r.seed}:${r.swapSpawns ? 1 : 0}`, r])
      );
      for (let i = 0; i < onList.length; i++) {
        const on = onList[i];
        const off = offByKey.get(`${on.mapId}:${on.seed}:${on.swapSpawns ? 1 : 0}`);
        console.log(
          `  ${on.mapId.padEnd(19)} seed=${on.seed} swap=${on.swapSpawns ? 1 : 0} ON:${on.gameOver ? 'W' : 'T'}${on.winnerSide} ${String(on.timeSec).padStart(6)}s ${on.reason.padEnd(17)} | OFF:${off?.gameOver ? 'W' : 'T'}${off?.winnerSide} ${String(off?.timeSec).padStart(6)}s ${off?.reason}`
        );
      }
    }
  }

  return {
    elapsedMs,
    results,
    summary,
  };
}

if (!isMainThread && workerData?.isMirrorWorker) {
  (async () => {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'silent' });
    const [simMod, cfgMod, mapMod, brainMod] = await Promise.all([
      vite.ssrLoadModule('/src/game/simulation.ts'),
      vite.ssrLoadModule('/src/game/config.ts'),
      vite.ssrLoadModule('/src/game/mapGen.ts'),
      vite.ssrLoadModule('/src/game/ai/utilityBrain.ts'),
    ]);
    const deps = {
      Simulation: simMod.Simulation,
      SIM_DT: cfgMod.SIM_DT,
      generateMap: mapMod.generateMap,
      AI_PERSONALITIES: brainMod.AI_PERSONALITIES,
    };

    parentPort.on('message', async (msg) => {
      if (msg?.stop) {
        await vite.close();
        process.exit(0);
      }
      if (msg?.job) {
        try {
          const result = runSingleMirrorMatch(deps, msg.job);
          parentPort.postMessage({ result });
        } catch (err) {
          parentPort.postMessage({ error: err instanceof Error ? err.stack || err.message : String(err) });
        }
      }
    });
  })();
} else if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argv = process.argv.slice(2);
  const opts = { quick: false, verbose: true };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--quick') opts.quick = true;
    else if (arg === '--ticks' && argv[i + 1]) opts.ticks = Number.parseInt(argv[++i], 10);
    else if (arg.startsWith('--ticks=')) opts.ticks = Number.parseInt(arg.split('=')[1], 10);
    else if (arg === '--seeds' && argv[i + 1]) opts.seedsPerMap = Number.parseInt(argv[++i], 10);
    else if (arg.startsWith('--seeds=')) opts.seedsPerMap = Number.parseInt(arg.split('=')[1], 10);
    else if (arg === '--workers' && argv[i + 1]) opts.workers = Number.parseInt(argv[++i], 10);
    else if (arg.startsWith('--workers=')) opts.workers = Number.parseInt(arg.split('=')[1], 10);
    else if (arg === '--credits' && argv[i + 1]) opts.startingCredits = Number.parseInt(argv[++i], 10);
    else if (arg.startsWith('--credits=')) opts.startingCredits = Number.parseInt(arg.split('=')[1], 10);
    else if (arg === '--no-sync-personality') opts.syncPersonality = false;
  }

  runMirrorBalance(opts).then((res) => {
    if (!res.summary.passed) {
      console.error('[mirror-balance] FAILED:', res.summary.failures.join('; '));
      process.exit(1);
    }
  });
}
