import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { FACTION_ORDER } from '../src/game/config.js';
import {
  MIN_DECIDED_SHARE,
  SIDE0_WIN_RATE_RANGE,
  MAX_MEDIAN_LENGTH_DELTA,
  ROTATED_FACTIONS,
  buildMirrorSchedule,
  summarizeMirrorBalance,
  // @ts-expect-error untyped mjs tool
} from '../tools/mirror-balance.mjs';
import {
  MATRIX_DEFAULT_MAPS,
  MATRIX_PASS_WIN_RATE_RANGE,
  MATRIX_WARN_WIN_RATE_RANGE,
  buildFactionMatrixSchedule,
  summarizeFactionMatrix,
  formatFactionMatrixReport,
  parseCliArgs,
  // @ts-expect-error untyped mjs tool
} from '../tools/ai-tournament.mjs';

const EXPECTED_FACTIONS = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'] as const;

interface MatrixJob {
  id: string;
  mapId: string;
  seed: number;
  t0: { faction: string; difficulty: string };
  t1: { faction: string; difficulty: string };
  faction0: string;
  faction1: string;
  difficulty: string;
  maxTicks: number;
  pairKey: string;
  unorderedPairKey: string;
  swapped: boolean;
}

interface SyntheticMatrixResult {
  id?: string;
  mapId: string;
  seed: number;
  faction0: string;
  faction1: string;
  winner: -1 | 0 | 1;
  simTimeSec: number;
  nonFiniteCount: number;
}

function buildBalancedMatrixResults(maps: string[] = ['rustbasin']): SyntheticMatrixResult[] {
  const jobs = buildFactionMatrixSchedule({ maps, seedsPerMap: 1, ticks: 12000 }) as MatrixJob[];
  return jobs.map((job, idx) => ({
    id: job.id,
    mapId: job.mapId,
    seed: job.seed,
    faction0: job.faction0,
    faction1: job.faction1,
    // Side 0 wins every non-swapped match and side 0 also wins every swapped match -> 1-1 split per unordered pair
    winner: 0,
    simTimeSec: 300 + idx * 10,
    nonFiniteCount: 0,
  }));
}

test('mirror-balance buildMirrorSchedule rotates all 5 playable factions and preserves invariants', () => {
  assert.deepEqual(ROTATED_FACTIONS, [...EXPECTED_FACTIONS]);
  assert.deepEqual(ROTATED_FACTIONS, [...FACTION_ORDER]);
  assert.equal(MIN_DECIDED_SHARE, 0.7);
  assert.deepEqual(SIDE0_WIN_RATE_RANGE, [0.45, 0.55]);
  assert.equal(MAX_MEDIAN_LENGTH_DELTA, 0.15);

  const jobs = buildMirrorSchedule({ quick: true }) as Array<{
    mapId: string;
    sceneRules: boolean;
    seed: number;
    faction: string;
  }>;
  assert.equal(jobs.length, 28, 'quick schedule has 7 presets * 2 seeds * 2 (on/off)');

  const onJobs = jobs.filter((j) => j.sceneRules);
  const offJobs = jobs.filter((j) => !j.sceneRules);
  assert.equal(onJobs.length, 14);
  assert.equal(offJobs.length, 14);

  const seenFactions = new Set<string>();
  for (let i = 0; i < onJobs.length; i++) {
    const expectedFaction = EXPECTED_FACTIONS[i % EXPECTED_FACTIONS.length];
    assert.equal(onJobs[i].faction, expectedFaction, `pair ${i} should rotate to ${expectedFaction}`);
    assert.equal(offJobs[i].faction, expectedFaction, `off pair ${i} should match on pair faction`);
    assert.equal(offJobs[i].seed, onJobs[i].seed, `pair ${i} on/off must share seed`);
    seenFactions.add(onJobs[i].faction);
  }
  assert.deepEqual([...seenFactions].sort(), [...EXPECTED_FACTIONS].sort());

  // Backward compatibility check on summarizeMirrorBalance
  const synthMirror = jobs.map((j, idx) => ({
    ...j,
    outcome: Math.floor(idx / 2) % 2 === 0 ? 'side0' : 'side1',
    reason: 'elimination',
    timeSec: 400,
    ticksRun: 8000,
    stateHash: 'deadbeef',
    nonFiniteCount: 0,
  }));
  const mirrorSummary = summarizeMirrorBalance(synthMirror, []);
  assert.equal(mirrorSummary.passed, true);
  assert.equal(mirrorSummary.side0WinRateOn, 0.5);
  assert.equal(mirrorSummary.nonFiniteTotal, 0);
});

test('buildFactionMatrixSchedule produces balanced side-swapped pairings across all 20 non-mirror ordered pairs', () => {
  assert.deepEqual(MATRIX_DEFAULT_MAPS, ['rustbasin', 'shattered_causeway', 'caldera', 'blackout_megaplex']);
  assert.deepEqual(MATRIX_PASS_WIN_RATE_RANGE, [0.45, 0.55]);
  assert.deepEqual(MATRIX_WARN_WIN_RATE_RANGE, [0.35, 0.65]);

  const defaultJobs = buildFactionMatrixSchedule() as MatrixJob[];
  assert.equal(defaultJobs.length, 80, '4 default maps * 1 seed * 20 non-mirror ordered pairs');

  const orderedPairCounts = new Map<string, number>();
  const side0Counts = new Map<string, number>();
  const side1Counts = new Map<string, number>();
  const byMapSeedPair = new Map<string, MatrixJob[]>();

  for (const job of defaultJobs) {
    assert.notEqual(job.faction0, job.faction1, `mirror match forbidden: ${job.id}`);
    assert.equal(job.t0.faction, job.faction0);
    assert.equal(job.t1.faction, job.faction1);
    assert.equal(job.t0.difficulty, 'brutal');
    assert.equal(job.t1.difficulty, 'brutal');

    const orderedKey = `${job.faction0}->${job.faction1}`;
    orderedPairCounts.set(orderedKey, (orderedPairCounts.get(orderedKey) ?? 0) + 1);
    side0Counts.set(job.faction0, (side0Counts.get(job.faction0) ?? 0) + 1);
    side1Counts.set(job.faction1, (side1Counts.get(job.faction1) ?? 0) + 1);

    const swapGroupKey = `${job.mapId}:${job.seed}:${job.unorderedPairKey}`;
    const group = byMapSeedPair.get(swapGroupKey) ?? [];
    group.push(job);
    byMapSeedPair.set(swapGroupKey, group);
  }

  assert.equal(orderedPairCounts.size, 20, 'must cover all 5 * 4 = 20 non-mirror ordered pairs');
  for (const fa of EXPECTED_FACTIONS) {
    assert.equal(side0Counts.get(fa), 16, `${fa} must appear 16 times on side 0 across 4 maps`);
    assert.equal(side1Counts.get(fa), 16, `${fa} must appear 16 times on side 1 across 4 maps`);
    for (const fb of EXPECTED_FACTIONS) {
      if (fa === fb) continue;
      assert.equal(orderedPairCounts.get(`${fa}->${fb}`), 4, `${fa}->${fb} must run once per default map`);
    }
  }

  // Every unordered pair on a given (mapId, seed) must appear exactly twice with swapped sides
  assert.equal(byMapSeedPair.size, 40);
  for (const [key, pair] of byMapSeedPair.entries()) {
    assert.equal(pair.length, 2, `swap group ${key} must have exactly 2 side-swapped jobs`);
    const [a, b] = pair;
    assert.equal(a.faction0, b.faction1, `swap group ${key} must swap faction0 <-> faction1`);
    assert.equal(a.faction1, b.faction0, `swap group ${key} must swap faction1 <-> faction0`);
    assert.equal(a.swapped, false);
    assert.equal(b.swapped, true);
  }

  // Custom map/tick/difficulty options propagate cleanly
  const customJobs = buildFactionMatrixSchedule({
    maps: ['rustbasin', 'caldera'],
    ticks: 9600,
    seedsPerMap: 2,
    difficulty: 'hard',
  }) as MatrixJob[];
  assert.equal(customJobs.length, 80, '2 maps * 2 seeds * 20 ordered pairs');
  assert.ok(customJobs.every((j) => j.maxTicks === 9600 && j.difficulty === 'hard'));
});

test('summarizeFactionMatrix computes balanced 5x5 win rates, median duration, and PASS status', () => {
  const results = buildBalancedMatrixResults(['rustbasin']);
  const summary = summarizeFactionMatrix(results);

  assert.equal(summary.matchesTotal, 20);
  assert.equal(summary.decidedTotal, 20);
  assert.equal(summary.undecidedTotal, 0);
  assert.equal(summary.nonFiniteTotal, 0);
  assert.equal(summary.status, 'PASS');
  assert.equal(summary.passed, true);
  assert.deepEqual(summary.warnings, []);
  assert.deepEqual(summary.failures, []);
  // Durations are 300, 310, ..., 490 (20 items) -> median = (390 + 400) / 2 = 395
  assert.equal(summary.medianDurationSec, 395);

  for (const fa of EXPECTED_FACTIONS) {
    assert.equal(summary.matrix[fa][fa], null, `diagonal ${fa} vs ${fa} must be null`);
    const agg = summary.byFaction[fa];
    assert.equal(agg.matches, 8);
    assert.equal(agg.decided, 8);
    assert.equal(agg.wins, 4);
    assert.equal(agg.losses, 4);
    assert.equal(agg.winRate, 0.5);
    assert.equal(agg.status, 'PASS');
    for (const fb of EXPECTED_FACTIONS) {
      if (fa === fb) continue;
      const cell = summary.matrix[fa][fb];
      assert.equal(cell.total, 2);
      assert.equal(cell.decided, 2);
      assert.equal(cell.wins, 1);
      assert.equal(cell.losses, 1);
      assert.equal(cell.winRate, 0.5);
    }
  }

  const report = formatFactionMatrixReport(summary, {
    maps: ['rustbasin'],
    ticksPerMatch: 12000,
    difficulty: 'brutal',
    elapsedMs: 1500,
  });
  for (const f of EXPECTED_FACTIONS) {
    assert.ok(report.includes(f), `formatted report should include faction ${f}`);
  }
  assert.ok(report.includes('MATRIX RESULT: PASS'));
  assert.ok(report.includes('Non-finite: 0'));
  assert.ok(report.includes('Median duration: 395s'));
});

test('summarizeFactionMatrix flags WARN (35%-65%) and FAIL (<35% / >65% / non-finite / undecided)', () => {
  // WARN case: flip 1 rustborn vs ironbloom match so ironbloom = 5/8 (62.5% WARN), rustborn = 3/8 (37.5% WARN)
  const warnResults = buildBalancedMatrixResults(['rustbasin']);
  const rbVsIb = warnResults.find((r) => r.faction0 === 'rustborn' && r.faction1 === 'ironbloom');
  assert.ok(rbVsIb, 'expected rustborn vs ironbloom match');
  rbVsIb.winner = 1; // ironbloom wins on side 1 as well

  const warnSummary = summarizeFactionMatrix(warnResults);
  assert.equal(warnSummary.matrix.ironbloom.rustborn.wins, 2);
  assert.equal(warnSummary.matrix.ironbloom.rustborn.winRate, 1);
  assert.equal(warnSummary.matrix.rustborn.ironbloom.wins, 0);
  assert.equal(warnSummary.matrix.rustborn.ironbloom.winRate, 0);
  assert.equal(warnSummary.byFaction.ironbloom.winRate, 5 / 8);
  assert.equal(warnSummary.byFaction.ironbloom.status, 'WARN');
  assert.equal(warnSummary.byFaction.rustborn.winRate, 3 / 8);
  assert.equal(warnSummary.byFaction.rustborn.status, 'WARN');
  assert.equal(warnSummary.byFaction.glassbone.status, 'PASS');
  assert.equal(warnSummary.status, 'WARN');
  assert.equal(warnSummary.passed, true, 'WARN band should not fail pass gate');
  assert.equal(warnSummary.warnings.length, 2);
  assert.equal(warnSummary.failures.length, 0);

  // FAIL case: ironbloom wins 6/8 (75% -> FAIL), rustborn wins 2/8 (25% -> FAIL)
  const failResults = buildBalancedMatrixResults(['rustbasin']);
  const rbVsIb2 = failResults.find((r) => r.faction0 === 'rustborn' && r.faction1 === 'ironbloom');
  const gbVsIb = failResults.find((r) => r.faction0 === 'glassbone' && r.faction1 === 'ironbloom');
  const rbVsGb = failResults.find((r) => r.faction0 === 'rustborn' && r.faction1 === 'glassbone');
  assert.ok(rbVsIb2 && gbVsIb && rbVsGb);
  rbVsIb2.winner = 1; // ironbloom +1, rustborn -1
  gbVsIb.winner = 1; // ironbloom +1, glassbone -1
  rbVsGb.winner = 1; // glassbone +1, rustborn -1 (keeps glassbone at 4/8)

  // Also mark one chitin vs aurelia match undecided to verify denominator uses decided count only
  const chVsAu = failResults.find((r) => r.faction0 === 'chitin' && r.faction1 === 'aurelia');
  assert.ok(chVsAu);
  chVsAu.winner = -1;

  const failSummary = summarizeFactionMatrix(failResults);
  assert.equal(failSummary.byFaction.ironbloom.winRate, 6 / 8);
  assert.equal(failSummary.byFaction.ironbloom.status, 'FAIL');
  assert.equal(failSummary.byFaction.rustborn.winRate, 2 / 8);
  assert.equal(failSummary.byFaction.rustborn.status, 'FAIL');
  assert.equal(failSummary.byFaction.glassbone.winRate, 4 / 8);
  assert.equal(failSummary.byFaction.glassbone.status, 'PASS');
  assert.equal(failSummary.matrix.chitin.aurelia.total, 2);
  assert.equal(failSummary.matrix.chitin.aurelia.decided, 1);
  assert.equal(failSummary.matrix.chitin.aurelia.undecided, 1);
  assert.equal(failSummary.status, 'FAIL');
  assert.equal(failSummary.passed, false);
  assert.ok(failSummary.failures.some((msg: string) => msg.includes('ironbloom')));
  assert.ok(failSummary.failures.some((msg: string) => msg.includes('rustborn')));

  // Non-finite entity count must always FAIL even when win rates are perfectly 50%
  const nanResults = buildBalancedMatrixResults(['rustbasin']);
  nanResults[0].nonFiniteCount = 3;
  const nanSummary = summarizeFactionMatrix(nanResults);
  assert.equal(nanSummary.nonFiniteTotal, 3);
  assert.equal(nanSummary.status, 'FAIL');
  assert.equal(nanSummary.passed, false);
  assert.ok(nanSummary.failures.some((msg: string) => msg.includes('non-finite')));
});

test('ai-tournament parseCliArgs handles --matrix, --maps, --ticks, and --workers flags', () => {
  const spaced = parseCliArgs([
    '--matrix',
    '--maps',
    'rustbasin,caldera',
    '--ticks',
    '14400',
    '--workers',
    '4',
    '--seeds',
    '2',
  ]);
  assert.equal(spaced.matrix, true);
  assert.deepEqual(spaced.maps, ['rustbasin', 'caldera']);
  assert.equal(spaced.ticks, 14400);
  assert.equal(spaced.workers, 4);
  assert.equal(spaced.seedsPerMap, 2);

  const inline = parseCliArgs([
    '--matrix',
    '--maps=shattered_causeway,blackout_megaplex',
    '--ticks=7200',
    '--workers=2',
  ]);
  assert.equal(inline.matrix, true);
  assert.deepEqual(inline.maps, ['shattered_causeway', 'blackout_megaplex']);
  assert.equal(inline.ticks, 7200);
  assert.equal(inline.workers, 2);
});
