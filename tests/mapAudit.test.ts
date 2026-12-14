import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { generateMap, MAPGEN_VERSION, resolveMapSeed } from '../src/game/mapGen.js';
import { auditMap, auditSignTruth } from '../src/game/map/mapAudit.js';
import { buildWayfindingSignList, type WayfindingSignSpec } from '../src/game/map/wayfindingSigns.js';
import { Simulation } from '../src/game/simulation.js';
import { getInspectableMapObjects, pickMapObjectAtScreen } from '../src/game/mapObjects.js';
import { FOG_VISIBLE } from '../src/game/fogOfWar.js';
import {
  PRESETS,
  PROCEDURAL_SWEEP,
  PROCEDURAL_SWEEP_200,
  SWEEP_SHARDS,
  SWEEP_SHORT_MAPS_MAX,
  SWEEP_SPARSE_MAPS_MAX,
  SWEEP_CONTESTED_DIFF_OVER_MAX,
  assertPhase1Rows,
  assertPhase2aRows,
  assertPhase2bRows,
  assertPhase3Rows,
  assertPhase5Rows,
  assertEveryMap,
  mapDataOnly,
  summarizePhase2a,
  summarizePhase2b,
  summarizeReports,
  sweepKey,
  timedGenerate,
  type GeneratedMap,
  type MapAuditReport,
} from './mapAuditShared.js';

interface CollectedReports {
  presets: MapAuditReport[];
  sweep: Array<{ key: string; report: MapAuditReport }>;
  wallMs: Map<string, number>;
  propIdProblems: string[];
  pickProblems: string[];
  objectiveOverlaps: string[];
}

type AuditSignTruthReport = ReturnType<typeof auditSignTruth>;

test('mapAudit.ts remains pure and imports nothing from engine, ui, or ai', () => {
  const auditPath = path.resolve(process.cwd(), 'src/game/map/mapAudit.ts');
  const src = fs.readFileSync(auditPath, 'utf8');
  assert.equal(/\bfrom\s+['"][^'"]*(?:engine|ui|ai)\b/.test(src), false, 'mapAudit.ts must not import engine/ui/ai');
  assert.equal(/\b(?:Math\.random|Date\.now|window|document)\b/.test(src), false, 'mapAudit.ts must remain pure');
});

// Reports are generated once per suite run and shared by the tests below.
let collected: CollectedReports | null = null;
function collectReports(): CollectedReports {
  if (collected) return collected;
  const presets: MapAuditReport[] = [];
  const sweep: Array<{ key: string; report: MapAuditReport }> = [];
  const wallMs = new Map<string, number>();
  const propIdProblems: string[] = [];
  const pickProblems: string[] = [];
  const objectiveOverlaps: string[] = [];
  // Props from populateRichProps carry a generator id; district buildings get theirs from the
  // simulation (stage 'sim_prop', anchor tile, slot). Check both: generator ids are unique, and the
  // simulation, which throws on a duplicate, assigns every prop a unique positive id.
  const checkPropIds = (key: string, map: GeneratedMap): void => {
    const seen = new Set<number>();
    for (const p of map.props) {
      if (p.id === undefined) continue;
      if (!(Number.isSafeInteger(p.id) && p.id > 0)) propIdProblems.push(`${key}: ${p.type} has invalid id ${p.id}`);
      else if (seen.has(p.id)) propIdProblems.push(`${key}: duplicate generator prop id ${p.id} (${p.type})`);
      seen.add(p.id);
    }
    const sim = new Simulation(map, { mapId: map.id, enableAI: false });
    const simIds = new Set<number>();
    for (const p of sim.map.props ?? []) {
      if (!(typeof p.id === 'number' && Number.isSafeInteger(p.id) && p.id > 0)) {
        propIdProblems.push(`${key}: ${p.type} has no id in the sim`);
      } else if (simIds.has(p.id)) {
        propIdProblems.push(`${key}: duplicate sim prop id ${p.id} (${p.type})`);
      }
      if (typeof p.id === 'number') simIds.add(p.id);
    }
    // #51: a pick at an objective's own position never returns a scene card. Two objectives that
    // stand on one another (a few, the same on master) are counted apart and only reported.
    sim.getTeamFog(0)?.grid.fill(FOG_VISIBLE);
    const simLike = sim as unknown as Parameters<typeof getInspectableMapObjects>[0];
    for (const obj of getInspectableMapObjects(simLike, 0)) {
      assert.notEqual(obj.kind, 'vignette', `${key}: decorative scenery must be absent from the picker`);
      const picked = pickMapObjectAtScreen(simLike, 0, 0, 0, null, 0, 0, { wx: obj.x, wz: obj.z });
      const text = `${key}: pick at ${obj.kind} ${obj.id} returned ${picked ? picked.kind : 'nothing'}`;
      if (!picked) pickProblems.push(text);
      else if (picked.kind !== obj.kind) objectiveOverlaps.push(text);
    }
  };
  for (const preset of PRESETS) {
    const { map, ms } = timedGenerate(preset.id);
    presets.push(auditMap(map));
    checkPropIds(preset.id, map);
    wallMs.set(preset.id, ms);
  }
  for (const cfg of PROCEDURAL_SWEEP) {
    const { map, ms } = timedGenerate('procedural', cfg.seed, cfg);
    sweep.push({ key: sweepKey(cfg), report: auditMap(map) });
    checkPropIds(sweepKey(cfg), map);
    wallMs.set(sweepKey(cfg), ms);
  }
  collected = { presets, sweep, wallMs, propIdProblems, pickProblems, objectiveOverlaps };
  return collected;
}

test('Phase 0 Map Audit: all 27 presets enforce #28/#29 targets, valid work counters & report baseline metrics', () => {
  assert.equal(PRESETS.length, 27, 'Expected 27 preset maps');
  const { presets: reports, wallMs } = collectReports();

  for (const report of reports) {
    const id = report.mapId;
    assert.equal(
      report.standaloneBridgePropsCount,
      0,
      `${id}: expected 0 standalone bridge-shaped props (#28), got ${report.standaloneBridgePropsCount}`
    );
    assert.equal(
      report.standaloneFrontierOutpostPropsCount,
      0,
      `${id}: expected 0 standalone frontier outpost props (#29), got ${report.standaloneFrontierOutpostPropsCount}`
    );
    assert.ok(
      report.generationMetrics.routerNodeExpansions > 0,
      `${id}: expected routerNodeExpansions > 0, got ${report.generationMetrics.routerNodeExpansions}`
    );
    assert.ok(
      report.generationMetrics.placementAttempts > 0,
      `${id}: expected placementAttempts > 0, got ${report.generationMetrics.placementAttempts}`
    );
    const maxProps = id === 'helios_commons' ? 6800 : 4800;
    assert.ok(
      report.totalPropsCount >= 1600 && report.totalPropsCount <= maxProps,
      `${id}: prop budget out of range (${report.totalPropsCount})`
    );
  }

  // Two generations of one preset must be deeply equal, generation metrics included.
  const first = PRESETS[0].id;
  assert.deepEqual(
    mapDataOnly(generateMap(first)),
    mapDataOnly(generateMap(first)),
    `${first}: two generations must be deeply equal`
  );

  const summary = summarizeReports('presets-21', reports);
  console.info('[mapAudit] Presets Summary:', JSON.stringify(summary));
  // Wall-clock time is printed for the record only; it is never committed or asserted.
  console.info(
    '[mapAudit] Presets wall-clock ms (not committed):',
    JSON.stringify(Object.fromEntries(reports.map((r) => [r.mapId, +(wallMs.get(r.mapId) ?? 0).toFixed(1)])))
  );
});

test('Phase 0 Map Audit: every prop on every preset and sweep map has a unique stable id (#31)', () => {
  const { propIdProblems } = collectReports();
  assert.deepEqual(propIdProblems.slice(0, 10), [], `${propIdProblems.length} prop id problems`);

  // The simulation refuses a duplicate id instead of silently renumbering it.
  const map = generateMap('rustbasin', undefined, { previewOnly: true });
  map.props = [
    { type: 'jerseyBarrierRun', x: 100, y: 0, z: 100, id: 42, stage: 'test', scale: 1, yaw: 0 },
    { type: 'jerseyBarrierRun', x: 120, y: 0, z: 100, id: 42, stage: 'test', scale: 1, yaw: 0 },
  ];
  assert.throws(() => new Simulation(map, { mapId: 'rustbasin', enableAI: false }), /Duplicate prop id 42/);
});

test('Phase 0 Map Audit: 24-seed procedural sweep enforces #28/#29 targets, determinism & work counters', () => {
  const { sweep } = collectReports();
  const reports = sweep.map((s) => s.report);

  for (const { key, report } of sweep) {
    assert.equal(
      report.standaloneBridgePropsCount,
      0,
      `${key}: expected 0 standalone bridge-shaped props (#28), got ${report.standaloneBridgePropsCount}`
    );
    assert.equal(
      report.standaloneFrontierOutpostPropsCount,
      0,
      `${key}: expected 0 standalone frontier outpost props (#29), got ${report.standaloneFrontierOutpostPropsCount}`
    );
    assert.ok(report.generationMetrics.routerNodeExpansions > 0, `${key}: expected routerNodeExpansions > 0`);
    assert.ok(report.generationMetrics.placementAttempts > 0, `${key}: expected placementAttempts > 0`);
  }

  // Verify deterministic work counters & audit output across repeated generation
  const sampleCfg = PROCEDURAL_SWEEP[0];
  const mapA = generateMap('procedural', sampleCfg.seed, sampleCfg);
  const mapB = generateMap('procedural', sampleCfg.seed, sampleCfg);
  assert.deepEqual(auditMap(mapA), auditMap(mapB));
  assert.deepEqual(
    mapDataOnly(mapA),
    mapDataOnly(mapB),
    'two procedural generations with one seed must be deeply equal, metrics included'
  );

  const summary = summarizeReports('procedural-24', reports);
  console.info('[mapAudit] Procedural Sweep Summary:', JSON.stringify(summary));
});

// ---------------------------------------------------------------------------
// Phase 1 (#46): world-graph and infrastructure rows on all 21 presets. The 200-seed sweep runs in
// tests/mapAuditSweep<N>.test.ts, one shard per file (see SWEEP_SHARDS in tests/mapAuditShared.ts).
// ---------------------------------------------------------------------------
test('Phase 1 Map Audit: all 21 presets enforce the infrastructure checks and paved worldGraph connectivity (#46)', () => {
  const { presets: reports } = collectReports();
  assertEveryMap('presets', reports, (report) => assertPhase1Rows(report.mapId, report));
  console.info('[mapAudit] Phase 1 Presets Summary:', JSON.stringify(summarizeReports('presets-21', reports)));
});

test('Map audit sweep shards: the 200 configs are covered exactly once by the shard files', () => {
  assert.equal(PROCEDURAL_SWEEP_200.length, 200, 'Expected 200 procedural configs');
  assert.equal(new Set(PROCEDURAL_SWEEP_200.map(sweepKey)).size, 200, 'Expected 200 distinct seeds');
  const hits = new Array(PROCEDURAL_SWEEP_200.length).fill(0);
  for (const shard of SWEEP_SHARDS) for (let i = shard.start; i < shard.end; i++) hits[i]++;
  assert.deepEqual(
    hits.flatMap((n, i) => (n === 1 ? [] : [i])),
    [],
    'every sweep index must belong to exactly one shard'
  );
  assert.equal(
    SWEEP_SHARDS.reduce((acc, s) => acc + s.shortMapsMax, 0),
    SWEEP_SHORT_MAPS_MAX,
    'the per-shard #55 shortfall allowances must add up to the 200-seed allowance'
  );
  assert.equal(
    SWEEP_SHARDS.reduce((acc, s) => acc + s.sparseMapsMax, 0),
    SWEEP_SPARSE_MAPS_MAX,
    'the per-shard sparse-map allowances must add up to the 200-seed allowance'
  );
  assert.equal(
    SWEEP_SHARDS.reduce((acc, s) => acc + s.diffOverMax, 0),
    SWEEP_CONTESTED_DIFF_OVER_MAX,
    'the per-shard walk-difference allowances must add up to the 200-seed allowance'
  );
  const files = fs
    .readdirSync(path.resolve(process.cwd(), 'tests'))
    .filter((f) => /^mapAuditSweep\d+\.test\.ts$/.test(f));
  assert.deepEqual(files.sort(), SWEEP_SHARDS.map((s) => s.file).sort(), 'one shard file per SWEEP_SHARDS entry');
  SWEEP_SHARDS.forEach((shard, i) => {
    const text = fs.readFileSync(path.resolve(process.cwd(), 'tests', shard.file), 'utf8');
    assert.match(text, new RegExp(`runSweepShard\\(${i}\\)`), `${shard.file} must run shard ${i}`);
  });
});

// ---------------------------------------------------------------------------
// Phase 2a (#22, #47-#55): scene kit rows on all 21 presets; the sweep shards run them on the 200
// procedural seeds.
// ---------------------------------------------------------------------------
test('Phase 2a Map Audit: all 21 presets enforce the scene kit rows (#55)', () => {
  const { presets: reports, pickProblems, objectiveOverlaps } = collectReports();
  assertEveryMap('presets', reports, (report) => assertPhase2aRows(report.mapId, report));
  assert.deepEqual(pickProblems.slice(0, 10), [], `${pickProblems.length} objective picks returned nothing (#51)`);
  console.info('[mapAudit] Objective picks that return another objective (not scene cards):', objectiveOverlaps.length);
  console.info('[mapAudit] Phase 2a Presets Summary:', JSON.stringify(summarizePhase2a('presets-21', reports)));
});

// ---------------------------------------------------------------------------
// Phase 2b (#56-#64): scene rule rows on all 21 presets; the sweep shards run them on the 200
// procedural seeds (cut crossings reported there, not enforced).
// ---------------------------------------------------------------------------
test('Phase 2b Map Audit: all 21 presets enforce the scene rule rows (#56-#64)', () => {
  const { presets: reports } = collectReports();
  assertEveryMap('presets', reports, (report) => assertPhase2bRows(report.mapId, report));
  console.info('[mapAudit] Phase 2b Presets Summary:', JSON.stringify(summarizePhase2b('presets-21', reports)));
});

// ---------------------------------------------------------------------------
// Phase 3 (#19): district buildings are not turned into kerb accents by the kept-clear paths.
// ---------------------------------------------------------------------------
test('Phase 3 Map Audit: all 21 presets hold their kerb-accent share of district props (#19)', () => {
  const { presets: reports } = collectReports();
  assertEveryMap('presets', reports, (report) => assertPhase3Rows(report.mapId, report));
});

// ---------------------------------------------------------------------------
// Phase 5 (#100): the sign list the atlas paints, built from every resolved prop face, tells the truth
// on all 21 presets; the sweep shards run the same rows on the 200 procedural seeds.
// ---------------------------------------------------------------------------
test('Phase 5 Map Audit: all 21 presets hold the sign-truth rows (#100)', () => {
  const { presets: reports } = collectReports();
  assertEveryMap('presets', reports, (report) => assertPhase5Rows(report.mapId, report));
});

// A sign is painted from the graph as it stood. Severing a link the sign's route uses must make the
// painted list fail the audit, and the list built again from the severed graph must pass.
function withLinkState(map: GeneratedMap, linkId: number, state: 'intact' | 'severed'): GeneratedMap {
  return {
    ...map,
    worldGraph: map.worldGraph
      ? {
          ...map.worldGraph,
          links: map.worldGraph.links.map((l) => (l.id === linkId ? { ...l, state } : l)),
        }
      : map.worldGraph,
  };
}

test('Phase 5 Map Audit: severing a link a destination sign relies on fails the painted list, and the rebuilt list passes (#100)', () => {
  const map = generateMap('rustbasin', resolveMapSeed('rustbasin'));
  const painted = buildWayfindingSignList(map);
  const base = auditSignTruth(map, painted);
  assert.equal(base.passed, true, 'the painted list passes on the map it was built from');
  const unboarded = auditSignTruth(
    map,
    painted.filter((s) => s.kind !== 'hazard')
  );
  assert.ok(base.hazardsTotal > 0);
  assert.equal(unboarded.hazardsMissingWarningSignCount, base.hazardsTotal, 'a list with no hazard boards fails');
  const destSigns = painted.filter((s) => s.kind === 'destination' && (s.destinations?.length ?? 0) > 0);
  assert.ok(destSigns.length > 0);
  const roadLinks = (map.worldGraph?.links ?? []).filter((l) => l.state !== 'severed' && (l.path?.length ?? 0) > 1);
  let found: {
    sign: WayfindingSignSpec;
    link: (typeof roadLinks)[number];
    cut: GeneratedMap;
    report: AuditSignTruthReport;
  } | null = null;
  for (const sign of destSigns) {
    for (const link of roadLinks) {
      const cut = withLinkState(map, link.id, 'severed');
      const report = auditSignTruth(cut, [sign]);
      if (report.unreachableOrMissingDestinationCount + report.distanceMismatchCount > 0) {
        found = { sign, link, cut, report };
        break;
      }
    }
    if (found) break;
  }
  assert.ok(found, 'some road link carries a destination sign route');
  assert.equal(
    auditSignTruth(map, [found.sign]).distanceMismatchCount,
    0,
    'the same sign holds on the map it was built from'
  );
  assert.equal(auditSignTruth(found.cut, painted).passed, false, 'the whole painted list fails on the severed map');
  const rebuilt = buildWayfindingSignList(found.cut);
  const again = auditSignTruth(found.cut, rebuilt);
  assert.equal(again.passed, true, `the rebuilt list passes: ${again.violations.slice(0, 3).join('; ')}`);
});

test('Phase 5 Map Audit: a ROAD CLOSED board beside a link that is open again fails the audit (#100)', () => {
  const map = generateMap('shattered_causeway', resolveMapSeed('shattered_causeway'));
  const painted = buildWayfindingSignList(map);
  const closed = painted.filter((s) => s.kind === 'closed_road');
  assert.ok(closed.length > 0, 'shattered_causeway paints a ROAD CLOSED board');
  const base = auditSignTruth(map, painted);
  assert.equal(base.closedRoadViolationCount, 0);
  assert.ok(closed[0].closedLinkId, 'closed board names a link id');
  const reopened = withLinkState(map, closed[0].closedLinkId, 'intact');
  const report = auditSignTruth(reopened, closed);
  assert.equal(report.passed, false);
  assert.ok(report.closedRoadViolationCount >= 1);
});

// ---------------------------------------------------------------------------
// Committed per-map baseline (#30): deterministic work counters and report-only audit rows.
//
// Regenerate after an intended generator change with:
//   UPDATE_MAP_AUDIT_BASELINE=1 bun run test -- tests/mapAudit.test.ts
// Without the flag the suite only reads the file, so two runs never change it. Wall-clock time is
// never written to it.
// ---------------------------------------------------------------------------
const BASELINE_PATH = path.resolve(process.cwd(), 'tests/fixtures/mapAuditBaseline.json');
const WORK_COUNTER_CAP = 1.25;
// routerNodeExpansions counts the inter-settlement road router only; the portal/connector, track and
// utility searches added with the world graph (#46) are capped on their own counters.
const WORK_COUNTERS = [
  'routerNodeExpansions',
  'networkNodeExpansions',
  'trackNodeExpansions',
  'utilityNodeExpansions',
  'placementAttempts',
] as const;

function baselineRow(report: MapAuditReport) {
  const gm = report.generationMetrics;
  return {
    routerNodeExpansions: gm.routerNodeExpansions,
    networkNodeExpansions: gm.networkNodeExpansions,
    trackNodeExpansions: gm.trackNodeExpansions,
    utilityNodeExpansions: gm.utilityNodeExpansions,
    placementAttempts: gm.placementAttempts,
    propsPlaced: gm.propsPlaced,
    spawnCount: report.spawnCount,
    districtCount: report.districtCount,
    walkableConnectedSpawns: report.walkableConnectedSpawns,
    roadJoinedBases: report.roadJoinedBases,
    roadJoinedDistricts: report.roadJoinedDistricts,
    realBridgesCount: report.realBridgesCount,
    bridgeSidesReachingNoPlace: report.bridgeSidesReachingNoPlace,
    bridgesShorterThan8Tiles: report.bridgesShorterThan8Tiles,
    tunnelsCount: report.tunnelsCount,
    standaloneBridgePropsCount: report.standaloneBridgePropsCount,
    standaloneFrontierOutpostPropsCount: report.standaloneFrontierOutpostPropsCount,
    outskirtsStructuresInScene: report.outskirtsStructuresInScene,
    outskirtsStructuresOutsideScene: report.outskirtsStructuresOutsideScene,
    scenesCount: report.scenesCount,
    roadEndsNotAtPlace: report.roadEndsNotAtPlace,
    orphanAsphaltFragments: report.orphanAsphaltFragments,
    asphaltOnWaterNoStructure: report.asphaltOnWaterNoStructure,
    edgePortalsCount: report.edgePortalsCount,
    nonTapPowerLinks: report.nonTapPowerLinks,
    nonTapPipelineLinks: report.nonTapPipelineLinks,
    networkPipeBridges: report.networkPipeBridges,
    networkUtilitySitesOnLane: report.networkUtilitySitesOnLane,
    objectiveSitesWithoutProps: report.objectiveSitesWithoutProps,
    spawnToSpawnPropPathDeltaRatio: report.spawnToSpawnPropPathDeltaRatio,
    objectCounts: report.objectCounts,
  };
}

// Preset rows held against the baseline (#22 review): scenes may not take a network power or
// pipeline link or a pipe bridge, nor add network sites on a lane core or empty objective sites.
type BaselineRow = ReturnType<typeof baselineRow>;

const PRESET_FLOOR_ROWS = ['nonTapPowerLinks', 'nonTapPipelineLinks', 'networkPipeBridges'] as const;
// Phase 2b (#64) plans the network again around the moved relays, so the preset rows were taken again
// from this generator. The totals over the 21 presets stay at or above master's (Phase 2a), so a later
// phase that plans the network again is still held to something. The cover field hosts (#112) change
// the scene draw, and hex_crossing and terrace_mesa each keep one non-tap power link fewer (226);
// enabling preset tunnel adoption (#224) restores 7 preset tunnels on orbital_graveyard (10 total vs
// 3 before), leaving one fewer non-tap power link there (225).
const PRESET_FLOOR_ROW_TOTALS_MIN: Record<(typeof PRESET_FLOOR_ROWS)[number], number> = {
  nonTapPowerLinks: 225,
  nonTapPipelineLinks: 139,
  networkPipeBridges: 177,
};
// #75 path row: every spawn pair with every prop blocker on its footprint, against the bare walk grid,
// held per preset at the played seed.
const PRESET_CEILING_ROWS = [
  'networkUtilitySitesOnLane',
  'objectiveSitesWithoutProps',
  'spawnToSpawnPropPathDeltaRatio',
] as const;

function buildBaseline() {
  const { presets, sweep } = collectReports();
  return {
    regenerate: 'UPDATE_MAP_AUDIT_BASELINE=1 bun run test -- tests/mapAudit.test.ts',
    mapgenVersion: MAPGEN_VERSION,
    workCounterCap: WORK_COUNTER_CAP,
    presets: Object.fromEntries(presets.map((r) => [r.mapId, baselineRow(r)])) as Record<string, BaselineRow>,
    proceduralSweep: Object.fromEntries(sweep.map(({ key, report }) => [key, baselineRow(report)])) as Record<
      string,
      BaselineRow
    >,
  };
}

test('Map audit baseline: work counters stay within 25% of the committed per-map baseline', () => {
  const current = buildBaseline();
  if (process.env.UPDATE_MAP_AUDIT_BASELINE === '1') {
    fs.mkdirSync(path.dirname(BASELINE_PATH), { recursive: true });
    fs.writeFileSync(BASELINE_PATH, `${JSON.stringify(current, null, 2)}\n`);
  }
  assert.ok(fs.existsSync(BASELINE_PATH), `Missing ${BASELINE_PATH}; run: ${current.regenerate}`);
  const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')) as ReturnType<typeof buildBaseline>;

  const rows: Array<{ group: 'presets' | 'proceduralSweep'; key: string; row: BaselineRow }> = [];
  for (const group of ['presets', 'proceduralSweep'] as const) {
    for (const [key, row] of Object.entries(current[group])) rows.push({ group, key, row });
  }
  assertEveryMap('baseline', rows, ({ group, key, row }) => {
    {
      const base = baseline[group][key];
      assert.ok(base, `${group}.${key} has no baseline row; run: ${current.regenerate}`);
      for (const counter of WORK_COUNTERS) {
        const baseVal = base[counter] ?? 0;
        const rowVal = row[counter] ?? 0;
        const limit = Math.floor(baseVal * WORK_COUNTER_CAP);
        assert.ok(
          rowVal <= limit,
          `${key}: ${counter} ${rowVal} exceeds the baseline ${baseVal} by more than 25% (limit ${limit})`
        );
      }
      // #64: Phase 2b moves objects onto contested ground but places as many of each as master; the
      // baseline holds master's counts. Bridges and tunnels follow the road plan, which follows the
      // relays #64 moves, so the baseline takes them from this generator where the plan changed:
      // terrace_mesa and resonator_spire have 0 tunnels (open-air slope ramps replaced former slope
      // tunnels), procedural-4001 has 0 tunnels (3), and procedural-1001, 2003, 2004 and 4003 have one
      // bridge fewer.
      assert.deepEqual(row.objectCounts, base.objectCounts, `${key}: object counts differ from the baseline`);
      if (group !== 'presets') return;
      for (const r of PRESET_FLOOR_ROWS) {
        assert.ok(row[r] >= base[r], `${key}: ${r} ${row[r]} fell below the baseline ${base[r]}`);
      }
      for (const r of PRESET_CEILING_ROWS) {
        assert.ok(row[r] <= base[r], `${key}: ${r} ${row[r]} rose above the baseline ${base[r]}`);
      }
    }
  });
  for (const r of PRESET_FLOOR_ROWS) {
    const min = PRESET_FLOOR_ROW_TOTALS_MIN[r];
    const total = Object.values(current.presets).reduce((n, row) => n + row[r], 0);
    assert.ok(total >= min, `presets: ${r} total ${total} fell below ${min}`);
  }
});

test('Map audit baseline: the cap check fails on a counter more than 25% over baseline', () => {
  const base = {
    routerNodeExpansions: 1000,
    networkNodeExpansions: 800,
    trackNodeExpansions: 600,
    utilityNodeExpansions: 200,
    placementAttempts: 400,
  };
  const within = (row: typeof base): boolean =>
    WORK_COUNTERS.every((c) => row[c] <= Math.floor(base[c] * WORK_COUNTER_CAP));
  const ok = { ...base, routerNodeExpansions: 1250, placementAttempts: 500 };
  assert.equal(within(ok), true);
  assert.equal(within({ ...base, routerNodeExpansions: 1251 }), false);
  assert.equal(within({ ...base, networkNodeExpansions: 1001 }), false);
  assert.equal(within({ ...base, trackNodeExpansions: 751 }), false);
  assert.equal(within({ ...base, utilityNodeExpansions: 251 }), false);
  assert.equal(within({ ...base, placementAttempts: 501 }), false);
});

// ---------------------------------------------------------------------------
// Fixture tests on small synthetic maps for the road connectivity rows.
// ---------------------------------------------------------------------------
const B_DIRT = 0;
const B_ASPHALT = 2;

interface FixtureMapOptions {
  size?: number;
  spawns?: Array<{ tx: number; tz: number }>;
  districts?: Array<{ cx: number; cz: number; radius: number }>;
  bridges?: Array<{
    id: string;
    tx: number;
    tz: number;
    x: number;
    z: number;
    ax: number;
    az: number;
    bx: number;
    bz: number;
    length: number;
    axis: string;
  }>;
  tunnels?: unknown[];
}

function fixtureMap({ size = 64, spawns = [], districts = [], bridges = [], tunnels = [] }: FixtureMapOptions = {}) {
  const N = size * size;
  return {
    id: 'fixture',
    seed: 1,
    isProcedural: false,
    size,
    tileSize: 2,
    biomes: new Uint8Array(N).fill(B_DIRT),
    walkGrid: new Uint8Array(N).fill(1),
    heights: new Float32Array(N),
    spawns,
    urbanDistricts: districts,
    salvageNodes: [],
    props: [],
    vignettes: [],
    bridges,
    tunnels,
    edgePortals: [],
  } as unknown as Parameters<typeof auditMap>[0];
}

function paintRoad(map: { size: number; biomes: Uint8Array }, x0: number, z0: number, x1: number, z1: number): void {
  for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) {
      map.biomes[z * map.size + x] = B_ASPHALT;
    }
  }
}

const TWO_BASES = [
  { tx: 10, tz: 32 },
  { tx: 54, tz: 32 },
];

test('mapAudit fixture: two bases on one road are joined, with no orphan fragment and no loose end', () => {
  const map = fixtureMap({ spawns: TWO_BASES });
  paintRoad(map, 22, 32, 42, 32);
  const r = auditMap(map);
  assert.equal(r.roadJoinedBases, 2);
  assert.equal(r.allBasesAndDistrictsJoinedByRoad, true);
  assert.equal(r.orphanAsphaltFragments, 0);
  assert.equal(r.roadEndsNotAtPlace, 0);
});

test('mapAudit fixture: a gap in the road with nothing between leaves the bases not joined', () => {
  const map = fixtureMap({ spawns: TWO_BASES });
  paintRoad(map, 22, 32, 29, 32);
  paintRoad(map, 35, 32, 42, 32);
  const r = auditMap(map);
  assert.equal(r.roadJoinedBases, 1, 'only the base in the main network counts');
  assert.equal(r.allBasesAndDistrictsJoinedByRoad, false);
  assert.equal(r.orphanAsphaltFragments, 1);
});

test('mapAudit fixture: two roads that meet at a district, or at a bridge, are joined', () => {
  const viaDistrict = fixtureMap({ spawns: TWO_BASES, districts: [{ cx: 32, cz: 32, radius: 2 }] });
  paintRoad(viaDistrict, 22, 32, 29, 32);
  paintRoad(viaDistrict, 35, 32, 42, 32);
  const rd = auditMap(viaDistrict);
  assert.equal(rd.roadJoinedBases, 2);
  assert.equal(rd.roadJoinedDistricts, 1);
  assert.equal(rd.allBasesAndDistrictsJoinedByRoad, true);

  const viaBridge = fixtureMap({
    spawns: TWO_BASES,
    bridges: [
      {
        id: 'b0',
        tx: 32,
        tz: 32,
        x: 65,
        z: 65,
        ax: 29,
        az: 32,
        bx: 35,
        bz: 32,
        length: 6,
        axis: 'x',
      },
    ],
  });
  paintRoad(viaBridge, 22, 32, 29, 32);
  paintRoad(viaBridge, 35, 32, 42, 32);
  assert.equal(auditMap(viaBridge).allBasesAndDistrictsJoinedByRoad, true);
});

test('mapAudit fixture: a road that arrives at the corner of the base build zone reaches the base', () => {
  // Highways stop at the edge of the 21x21 spawn build zone, so a corner arrival is ~15 tiles out
  // in a straight line (the blackout_megaplex case) but inside BASE_ROAD_REACH as a square.
  const map = fixtureMap({ spawns: TWO_BASES });
  paintRoad(map, 21, 21, 21, 21);
  paintRoad(map, 21, 21, 43, 21);
  paintRoad(map, 43, 21, 43, 21);
  const r = auditMap(map);
  assert.ok(Math.hypot(21 - 10, 21 - 32) > 13, 'fixture road stays beyond the old 13-tile circle');
  assert.equal(r.roadJoinedBases, 2);
  assert.equal(r.allBasesAndDistrictsJoinedByRoad, true);
});

test('mapAudit fixture: one orphan asphalt fragment and one road end at no place are each counted once', () => {
  const map = fixtureMap({ spawns: TWO_BASES });
  paintRoad(map, 22, 32, 42, 32);
  paintRoad(map, 2, 2, 3, 3); // orphan 2x2 fragment far from the network
  const orphan = auditMap(map);
  assert.equal(orphan.orphanAsphaltFragments, 1);
  assert.equal(orphan.allBasesAndDistrictsJoinedByRoad, true, 'an orphan fragment does not unjoin the places');

  const spur = fixtureMap({ spawns: TWO_BASES });
  paintRoad(spur, 22, 32, 42, 32);
  paintRoad(spur, 32, 8, 32, 32); // spur that ends 24 tiles north of the road, far from any place
  const r = auditMap(spur);
  assert.equal(r.roadEndsNotAtPlace, 1);
  assert.equal(r.orphanAsphaltFragments, 0);
});
