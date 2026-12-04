import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP_CATALOG } from '../src/game/config.js';
import { generateMap, MAPGEN_VERSION } from '../src/game/mapGen.js';
import { auditMap } from '../src/game/map/mapAudit.js';
import { Simulation } from '../src/game/simulation.js';
import { getInspectableMapObjects, pickMapObjectAtScreen } from '../src/game/mapObjects.js';
import { FOG_VISIBLE } from '../src/game/fogOfWar.js';

const PRESETS = MAP_CATALOG.filter((m) => m.id !== 'procedural');

const PROCEDURAL_SWEEP = [
  { players: 2, theme: 'megacity', resources: 'standard', urbanDensity: 'standard', waterLevel: 'rivers', seed: 1001 },
  { players: 2, theme: 'wasteland', resources: 'standard', urbanDensity: 'standard', waterLevel: 'dry', seed: 1002 },
  { players: 2, theme: 'acid_marsh', resources: 'rich', urbanDensity: 'standard', waterLevel: 'islands', seed: 1003 },
  { players: 2, theme: 'voltaic_caldera', resources: 'scarce', urbanDensity: 'sparse', waterLevel: 'dry', seed: 1004 },
  { players: 2, theme: 'megacity', resources: 'abundant', urbanDensity: 'dense', waterLevel: 'rivers', seed: 1005 },
  { players: 2, theme: 'wasteland', resources: 'standard', urbanDensity: 'standard', waterLevel: 'rivers', seed: 1006 },
  { players: 3, theme: 'megacity', resources: 'standard', urbanDensity: 'standard', waterLevel: 'rivers', seed: 2001 },
  { players: 3, theme: 'wasteland', resources: 'scarce', urbanDensity: 'sparse', waterLevel: 'dry', seed: 2002 },
  { players: 3, theme: 'acid_marsh', resources: 'rich', urbanDensity: 'standard', waterLevel: 'islands', seed: 2003 },
  {
    players: 3,
    theme: 'voltaic_caldera',
    resources: 'standard',
    urbanDensity: 'dense',
    waterLevel: 'rivers',
    seed: 2004,
  },
  { players: 3, theme: 'megacity', resources: 'abundant', urbanDensity: 'dense', waterLevel: 'islands', seed: 2005 },
  { players: 3, theme: 'acid_marsh', resources: 'standard', urbanDensity: 'standard', waterLevel: 'dry', seed: 2006 },
  { players: 4, theme: 'megacity', resources: 'standard', urbanDensity: 'standard', waterLevel: 'rivers', seed: 3001 },
  { players: 4, theme: 'wasteland', resources: 'rich', urbanDensity: 'dense', waterLevel: 'dry', seed: 3002 },
  {
    players: 4,
    theme: 'acid_marsh',
    resources: 'standard',
    urbanDensity: 'standard',
    waterLevel: 'islands',
    seed: 3003,
  },
  {
    players: 4,
    theme: 'voltaic_caldera',
    resources: 'abundant',
    urbanDensity: 'standard',
    waterLevel: 'rivers',
    seed: 3004,
  },
  { players: 4, theme: 'megacity', resources: 'scarce', urbanDensity: 'sparse', waterLevel: 'dry', seed: 3005 },
  { players: 4, theme: 'wasteland', resources: 'standard', urbanDensity: 'standard', waterLevel: 'rivers', seed: 3006 },
  { players: 6, theme: 'megacity', resources: 'standard', urbanDensity: 'dense', waterLevel: 'rivers', seed: 4001 },
  { players: 6, theme: 'wasteland', resources: 'abundant', urbanDensity: 'standard', waterLevel: 'dry', seed: 4002 },
  { players: 6, theme: 'acid_marsh', resources: 'rich', urbanDensity: 'standard', waterLevel: 'islands', seed: 4003 },
  {
    players: 6,
    theme: 'voltaic_caldera',
    resources: 'standard',
    urbanDensity: 'dense',
    waterLevel: 'rivers',
    seed: 4004,
  },
  { players: 6, theme: 'megacity', resources: 'standard', urbanDensity: 'sparse', waterLevel: 'rivers', seed: 4005 },
  { players: 6, theme: 'acid_marsh', resources: 'abundant', urbanDensity: 'standard', waterLevel: 'dry', seed: 4006 },
];

// 24 curated configs plus 176 deterministic configs = 200 procedural seeds (including known edge-case seed 15588)
const PROCEDURAL_EXTRA_PLAYERS = [2, 3, 4, 6];
const PROCEDURAL_EXTRA_THEMES = ['megacity', 'wasteland', 'acid_marsh', 'voltaic_caldera'];
const PROCEDURAL_EXTRA_RESOURCES = ['scarce', 'standard', 'rich', 'abundant'];
const PROCEDURAL_EXTRA_DENSITY = ['sparse', 'standard', 'dense'];
const PROCEDURAL_EXTRA_WATER = ['rivers', 'dry', 'islands'];

const PROCEDURAL_SWEEP_200 = [
  ...PROCEDURAL_SWEEP,
  ...Array.from({ length: 176 }, (_, i) => ({
    players: PROCEDURAL_EXTRA_PLAYERS[i % PROCEDURAL_EXTRA_PLAYERS.length],
    theme: PROCEDURAL_EXTRA_THEMES[(i + Math.floor(i / 4)) % PROCEDURAL_EXTRA_THEMES.length],
    resources: PROCEDURAL_EXTRA_RESOURCES[(i + Math.floor(i / 3)) % PROCEDURAL_EXTRA_RESOURCES.length],
    urbanDensity: PROCEDURAL_EXTRA_DENSITY[(i + Math.floor(i / 5)) % PROCEDURAL_EXTRA_DENSITY.length],
    waterLevel: i === 0 ? 'rivers' : PROCEDURAL_EXTRA_WATER[i % PROCEDURAL_EXTRA_WATER.length],
    seed: i === 0 ? 15588 : 10000 + i * 79,
  })),
];

// Wall-clock time is measured here, outside the generator, so generateMap stays clock-free and
// deterministic. It is printed for the record and never committed or asserted.
function timedGenerate(...args) {
  const t0 = performance.now();
  const map = generateMap(...args);
  return { map, ms: performance.now() - t0 };
}

// Map data without its per-instance helper methods (inBounds, getHeightAt, ...), which are fresh
// closures on every generation and so never compare equal.
function mapDataOnly(map) {
  return Object.fromEntries(Object.entries(map).filter(([, v]) => typeof v !== 'function'));
}

function summarizeReports(label, reports) {
  const sum = (fn) => reports.reduce((acc, r) => acc + fn(r), 0);
  const max = (fn) => reports.reduce((acc, r) => Math.max(acc, fn(r)), 0);
  const min = (fn) => reports.reduce((acc, r) => Math.min(acc, fn(r)), Infinity);
  const n = Math.max(1, reports.length);

  return {
    label,
    maps: reports.length,
    allWalkableConnected: reports.filter((r) => r.walkableConnectedSpawns === r.spawnCount).length,
    allRoadJoined: reports.filter((r) => r.allBasesAndDistrictsJoinedByRoad).length,
    allPavedSpawnConnected: reports.filter((r) => r.allSpawnsConnectedByPavedLinks).length,
    realBridgesTotal: sum((r) => r.realBridgesCount),
    mapsWithNoBridges: reports.filter((r) => r.realBridgesCount === 0).length,
    bridgeSidesReachingNoPlace: sum((r) => r.bridgeSidesReachingNoPlace),
    bridgeSidesReachingNoPlaceViaCrossings: sum((r) => r.bridgeSidesReachingNoPlaceViaCrossings),
    bridgesShorterThan8Tiles: sum((r) => r.bridgesShorterThan8Tiles),
    standaloneBridgePropsTotal: sum((r) => r.standaloneBridgePropsCount),
    bridgePropsNotOnLinkTotal: sum((r) => r.bridgePropsNotOnLink),
    cloverleafsTotal: sum((r) => r.bridgePropsByType.highwayCloverleaf),
    ruinedOverpassesTotal: sum((r) => r.bridgePropsByType.ruinedOverpass),
    pipeBridgesTotal: sum((r) => r.bridgePropsByType.pipeBridge),
    severedLinksTotal: sum((r) => r.severedLinksCount),
    powerLinksTotal: sum((r) => r.powerLinksCount),
    pipelineLinksTotal: sum((r) => r.pipelineLinksCount),
    utilityLinksMissingPlaceTotal: sum((r) => r.utilityLinksMissingPlaceCount),
    powerPylonsNotOnLinkTotal: sum((r) => r.powerPylonsNotOnLink),
    linkEndsOutsidePlaceReachTotal: sum((r) => r.linkEndsOutsidePlaceReach),
    linksSharingPathTotal: sum((r) => r.linksSharingPath),
    selfLinksTotal: sum((r) => r.selfLinks),
    pipelineCrossingsWithoutBridgeTotal: sum((r) => r.pipelineCrossingsWithoutBridge),
    bridgesNamedByNoCrossingTotal: sum((r) => r.bridgesNamedByNoCrossing),
    crossingsNamingForeignBridgeTotal: sum((r) => r.crossingsNamingForeignBridge),
    bridgeCrossingsNamingNoBridgeTotal: sum((r) => r.bridgeCrossingsNamingNoBridge),
    pipeBridgesWithoutPipeOnBothApproachesTotal: sum((r) => r.pipeBridgesWithoutPipeOnBothApproaches),
    powerLinksWithFewerThanTwoPylonsTotal: sum((r) => r.powerLinksWithFewerThanTwoPylons),
    crystalTilesOnAsphaltTotal: sum((r) => r.crystalTilesOnAsphalt),
    standaloneFrontierOutpostPropsTotal: sum((r) => r.standaloneFrontierOutpostPropsCount),
    avgOutskirtsInScene: +(sum((r) => r.outskirtsStructuresInScene) / n).toFixed(1),
    avgOutskirtsOutsideScene: +(sum((r) => r.outskirtsStructuresOutsideScene) / n).toFixed(1),
    scenesRange: `${min((r) => r.scenesCount)}..${max((r) => r.scenesCount)}`,
    tunnelsTotal: sum((r) => r.tunnelsCount),
    mapsWithTunnels: reports.filter((r) => r.tunnelsCount > 0).length,
    avgRoadEndsNotAtPlace: +(sum((r) => r.roadEndsNotAtPlace) / n).toFixed(2),
    avgOrphanAsphaltFragments: +(sum((r) => r.orphanAsphaltFragments) / n).toFixed(2),
    asphaltOnWaterNoStructureTotal: sum((r) => r.asphaltOnWaterNoStructure),
    mapsWithTwoPlusEdgePortals: reports.filter((r) => r.hasAtLeastTwoEdgePortals).length,
    mapsThreePlusSettlementsNoLoop: reports.filter((r) => r.threePlusSettlementsNoLoop).length,
    maxRouterExpansions: max((r) => r.generationMetrics.routerNodeExpansions),
    maxPlacementAttempts: max((r) => r.generationMetrics.placementAttempts),
  };
}

test('mapAudit.ts remains pure and imports nothing from engine, ui, or ai', () => {
  const auditPath = path.resolve(process.cwd(), 'src/game/map/mapAudit.ts');
  const src = fs.readFileSync(auditPath, 'utf8');
  assert.equal(/\bfrom\s+['"][^'"]*(?:engine|ui|ai)\b/.test(src), false, 'mapAudit.ts must not import engine/ui/ai');
  assert.equal(/\b(?:Math\.random|Date\.now|window|document)\b/.test(src), false, 'mapAudit.ts must remain pure');
});

// Reports are generated once per suite run and shared by the tests below.
let collected = null;
function collectReports() {
  if (collected) return collected;
  const presets = [];
  const sweep = [];
  const wallMs = new Map();
  const propIdProblems = [];
  const pickProblems = [];
  const objectiveOverlaps = [];
  // Props from populateRichProps carry a generator id; district buildings get theirs from the
  // simulation (stage 'sim_prop', anchor tile, slot). Check both: generator ids are unique, and the
  // simulation, which throws on a duplicate, assigns every prop a unique positive id.
  const checkPropIds = (key, map) => {
    const seen = new Set();
    for (const p of map.props) {
      if (p.id === undefined) continue;
      if (!(Number.isSafeInteger(p.id) && p.id > 0)) propIdProblems.push(`${key}: ${p.type} has invalid id ${p.id}`);
      else if (seen.has(p.id)) propIdProblems.push(`${key}: duplicate generator prop id ${p.id} (${p.type})`);
      seen.add(p.id);
    }
    const sim = new Simulation(map, { mapId: map.id, enableAI: false });
    const simIds = new Set();
    for (const p of sim.map.props) {
      if (!(Number.isSafeInteger(p.id) && p.id > 0)) propIdProblems.push(`${key}: ${p.type} has no id in the sim`);
      else if (simIds.has(p.id)) propIdProblems.push(`${key}: duplicate sim prop id ${p.id} (${p.type})`);
      simIds.add(p.id);
    }
    // #51: a pick at an objective's own position never returns a scene card. Two objectives that
    // stand on one another (a few, the same on master) are counted apart and only reported.
    sim.getTeamFog(0).grid.fill(FOG_VISIBLE);
    for (const obj of getInspectableMapObjects(sim, 0)) {
      if (obj.kind === 'vignette') continue;
      const picked = pickMapObjectAtScreen(sim, 0, 0, 0, null, 0, 0, { wx: obj.x, wz: obj.z });
      const text = `${key}: pick at ${obj.kind} ${obj.id} returned ${picked ? picked.kind : 'nothing'}`;
      if (!picked || picked.kind === 'vignette') pickProblems.push(text);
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

function sweepKey(cfg) {
  return `procedural-${cfg.seed}`;
}

test('Phase 0 Map Audit: all 21 presets enforce #28/#29 targets, valid work counters & report baseline metrics', () => {
  assert.equal(PRESETS.length, 21, 'Expected 21 preset maps');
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
    assert.ok(
      report.totalPropsCount >= 1600 && report.totalPropsCount <= 4800,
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
  const map = generateMap('rustbasin', 1337, { previewOnly: true });
  map.props = [
    { type: 'jerseyBarrierRun', x: 100, z: 100, id: 42, stage: 'test' },
    { type: 'jerseyBarrierRun', x: 120, z: 100, id: 42, stage: 'test' },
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
// Phase 1 (#46): world-graph and infrastructure rows, enforced on all 21 presets and 200 procedural
// seeds. The 24 curated sweep maps are shared with the Phase 0 tests above; the other 176 seeds are
// generated once here.
// ---------------------------------------------------------------------------
let extraSweep = null;
function collectExtraSweep() {
  if (extraSweep) return extraSweep;
  extraSweep = PROCEDURAL_SWEEP_200.slice(PROCEDURAL_SWEEP.length).map((cfg) => ({
    key: sweepKey(cfg),
    report: auditMap(generateMap('procedural', cfg.seed, cfg)),
  }));
  return extraSweep;
}

function assertPhase1Rows(key, report) {
  assert.equal(
    report.walkableConnectedSpawns,
    report.spawnCount,
    `${key}: expected all ${report.spawnCount} spawns walkable-connected, got ${report.walkableConnectedSpawns}`
  );
  assert.equal(report.allBasesAndDistrictsJoinedByRoad, true, `${key}: expected all bases & districts joined by road`);
  assert.equal(
    report.allSpawnsConnectedByPavedLinks,
    true,
    `${key}: expected all ${report.spawnCount} spawns connected by intact paved links in worldGraph (got ${report.worldGraphPavedConnectedSpawns})`
  );
  assert.equal(
    report.bridgePropsNotOnLink,
    0,
    `${key}: expected 0 bridge-shaped props off worldGraph links (#44), got ${report.bridgePropsNotOnLink}`
  );
  assert.ok(
    report.severedLinksCount <= 1 && report.bridgePropsByType.ruinedOverpass <= 1,
    `${key}: expected <= 1 severed-overpass scene (#44)`
  );
  assert.equal(report.severedLinksWithoutAlternateRoute, 0, `${key}: severed link must keep a second route (#44)`);
  assert.ok(report.powerLinksCount >= 1, `${key}: expected >= 1 power link (#45)`);
  assert.ok(report.pipelineLinksCount >= 1, `${key}: expected >= 1 pipeline link (#45)`);
  assert.equal(report.utilityLinksMissingPlaceCount, 0, `${key}: every power/pipeline link needs a place at both ends`);
  assert.equal(report.powerPylonsNotOnLink, 0, `${key}: every utilityPowerPylon must sit along a power link (#45)`);
  assert.equal(report.hasAtLeastTwoEdgePortals, true, `${key}: expected >= 2 map-edge portals (#39/#46)`);
  assert.ok(
    report.edgePortalsCount >= 2 && report.edgePortalsCount <= 4,
    `${key}: expected 2-4 map-edge portals (#39), got ${report.edgePortalsCount}`
  );
  assert.equal(report.threePlusSettlementsNoLoop, false, `${key}: expected a loop with >= 3 settlements (#39/#46)`);
  assert.equal(report.asphaltOnWaterNoStructure, 0, `${key}: expected 0 asphalt on water without structure (#40)`);
  assert.equal(
    report.bridgeSidesReachingNoPlaceViaCrossings,
    0,
    `${key}: expected 0 bridge sides reaching no place (#41), got ${report.bridgeSidesReachingNoPlaceViaCrossings}`
  );
  assert.equal(report.roadEndsNotAtPlace, 0, `${key}: expected 0 unexplained road ends (#42)`);
  assert.equal(report.orphanAsphaltFragments, 0, `${key}: expected 0 orphan asphalt fragments (#42)`);
  assert.equal(
    report.linkEndsOutsidePlaceReach,
    0,
    `${key}: expected every link to end within reach of its places (#38/#41), got ${report.linkEndsOutsidePlaceReach}`
  );
  assert.equal(report.selfLinks, 0, `${key}: expected no self links, got ${report.selfLinks}`);
  assert.equal(
    report.linksSharingPath,
    0,
    `${key}: expected no two links to share a path, got ${report.linksSharingPath}`
  );
  assert.equal(
    report.pipelineCrossingsWithoutBridge,
    0,
    `${key}: expected a pipeBridge at every pipeline crossing (#44/#45), got ${report.pipelineCrossingsWithoutBridge} bare`
  );
  assert.equal(
    report.pipeBridgesWithoutPipeOnBothApproaches,
    0,
    `${key}: expected pipe on both approaches of every pipeBridge (#45), got ${report.pipeBridgesWithoutPipeOnBothApproaches}`
  );
  assert.equal(
    report.powerLinksWithFewerThanTwoPylons,
    0,
    `${key}: expected >= 2 pylons on every power link (#45), got ${report.powerLinksWithFewerThanTwoPylons}`
  );
  assert.equal(
    report.crystalTilesOnAsphalt,
    0,
    `${key}: expected no crystal tile on asphalt, got ${report.crystalTilesOnAsphalt}`
  );
  assert.equal(
    report.bridgesNamedByNoCrossing,
    0,
    `${key}: expected every bridge and viaduct named by a worldGraph crossing (#41), got ${report.bridgesNamedByNoCrossing} unnamed`
  );
  assert.equal(
    report.crossingsNamingForeignBridge,
    0,
    `${key}: expected every crossing's bridgeId to name a span it belongs to by its ends or deck (#41), got ${report.crossingsNamingForeignBridge}`
  );
  assert.equal(
    report.bridgeCrossingsNamingNoBridge,
    0,
    `${key}: expected every bridge, causeway and viaduct crossing to name a span (#41), got ${report.bridgeCrossingsNamingNoBridge}`
  );
}

test('Phase 1 Map Audit: all 21 presets enforce the infrastructure checks and paved worldGraph connectivity (#46)', () => {
  const { presets: reports } = collectReports();
  for (const report of reports) assertPhase1Rows(report.mapId, report);
  console.info('[mapAudit] Phase 1 Presets Summary:', JSON.stringify(summarizeReports('presets-21', reports)));
});

test('Phase 1 Map Audit: 200-seed procedural sweep enforces the infrastructure checks and paved connectivity (#46)', () => {
  assert.equal(PROCEDURAL_SWEEP_200.length, 200, 'Expected 200 procedural configs');
  const all = [...collectReports().sweep, ...collectExtraSweep()];
  assert.equal(all.length, 200);
  for (const { key, report } of all) assertPhase1Rows(key, report);
  const summary = summarizeReports(
    'procedural-200',
    all.map((s) => s.report)
  );
  console.info('[mapAudit] Phase 1 Procedural Sweep Summary:', JSON.stringify(summary));
});

// ---------------------------------------------------------------------------
// Phase 2a (#22, #47-#55): scene kit rows, enforced on all 21 presets and the 200 procedural seeds.
// ---------------------------------------------------------------------------
const SCENIC_SITES_RANGE = [40, 60];
const SCENIC_KITS_RANGE = [10, 14];
// A few small island maps run out of outskirts land a spur can serve before they reach the #55
// minimum. The sweep allows at most this many such maps, each an island map and none below the
// floors here; every other map, and every preset, meets both bounds.
const SWEEP_SHORT_MAPS_MAX = 3;
const SWEEP_SHORT_SITES_FLOOR = 25;
const SWEEP_SHORT_KITS_FLOOR = 9;

function meetsScenicMinimum(report) {
  return report.scenicScenesCount >= SCENIC_SITES_RANGE[0] && report.scenicKitsCount >= SCENIC_KITS_RANGE[0];
}

function assertPhase2aRows(key, report, { lowerBounds = true } = {}) {
  assert.ok(
    report.scenicScenesCount <= SCENIC_SITES_RANGE[1] && report.scenicKitsCount <= SCENIC_KITS_RANGE[1],
    `${key}: expected at most 60 scenic sites and 14 scenic kits (#55), got ${report.scenicScenesCount} and ${report.scenicKitsCount}`
  );
  if (lowerBounds) {
    assert.ok(
      meetsScenicMinimum(report),
      `${key}: expected at least 40 scenic sites and 10 scenic kits (#55), got ${report.scenicScenesCount} and ${report.scenicKitsCount}`
    );
  }
  assert.equal(report.zeroLengthLinks, 0, `${key}: expected no zero-length links, got ${report.zeroLengthLinks}`);
  assert.equal(
    report.sceneSitePropIdsMissing,
    0,
    `${key}: expected every scene site prop id to match a prop, got ${report.sceneSitePropIdsMissing} missing`
  );
  assert.equal(
    report.sceneSiteRefsDangling,
    0,
    `${key}: expected every scene site place and link id to exist, got ${report.sceneSiteRefsDangling} dangling`
  );
  assert.equal(
    report.scenePowerLinksWithFewerThanTwoPylons,
    0,
    `${key}: expected >= 2 pylons on every scene power link (#48), got ${report.scenePowerLinksWithFewerThanTwoPylons}`
  );
  assert.equal(
    report.roadServedScenesMissingSpurCount,
    0,
    `${key}: expected every road-served scene to have a spur or host link (#48), got ${report.roadServedScenesMissingSpurCount}`
  );
  assert.equal(
    report.spurLinksWithUnpavedPath,
    0,
    `${key}: expected every spur paved outside its pad (#48), got ${report.spurLinksWithUnpavedPath}`
  );
  assert.equal(
    report.scenicPartsInsideKeepout,
    0,
    `${key}: expected no scenic kit part inside the base keep-out (#48), got ${report.scenicPartsInsideKeepout}`
  );
  const stateTotal = Object.values(report.scenesByState).reduce((a, b) => a + b, 0);
  assert.equal(stateTotal, report.scenicScenesCount + report.ruleScenesCount, `${key}: every site has one state`);
}

function summarizePhase2a(label, reports) {
  const range = (fn) => `${Math.min(...reports.map(fn))}..${Math.max(...reports.map(fn))}`;
  const states = {};
  for (const r of reports) for (const [k, v] of Object.entries(r.scenesByState)) states[k] = (states[k] || 0) + v;
  return {
    label,
    scenicSites: range((r) => r.scenicScenesCount),
    scenicKits: range((r) => r.scenicKitsCount),
    objectiveSites: range((r) => r.ruleScenesCount),
    outskirtsOutsideScene: range((r) => r.outskirtsStructuresOutsideScene),
    emptyOutskirtsRatio: range((r) => r.emptyOutskirtsRatio),
    sitesByState: states,
  };
}

test('Phase 2a Map Audit: all 21 presets enforce the scene kit rows (#55)', () => {
  const { presets: reports, pickProblems, objectiveOverlaps } = collectReports();
  for (const report of reports) assertPhase2aRows(report.mapId, report);
  assert.deepEqual(pickProblems.slice(0, 10), [], `${pickProblems.length} objective picks returned a scene card (#51)`);
  console.info('[mapAudit] Objective picks that return another objective (not scene cards):', objectiveOverlaps.length);
  console.info('[mapAudit] Phase 2a Presets Summary:', JSON.stringify(summarizePhase2a('presets-21', reports)));
});

test('Phase 2a Map Audit: 200-seed procedural sweep enforces the scene kit rows (#55)', () => {
  const all = [...collectReports().sweep, ...collectExtraSweep()];
  assert.equal(all.length, 200);
  for (const { key, report } of all) assertPhase2aRows(key, report, { lowerBounds: false });
  const cfgByKey = new Map(PROCEDURAL_SWEEP_200.map((cfg) => [sweepKey(cfg), cfg]));
  const short = all.filter(({ report }) => !meetsScenicMinimum(report));
  const shortText = short.map(
    ({ key, report }) => `${key} (${report.scenicScenesCount} sites, ${report.scenicKitsCount} kits)`
  );
  assert.ok(short.length <= SWEEP_SHORT_MAPS_MAX, `too many maps under the #55 minimum: ${shortText.join(', ')}`);
  for (const { key, report } of short) {
    assert.equal(
      cfgByKey.get(key)?.waterLevel,
      'islands',
      `${key}: only island maps may fall short of the #55 minimum`
    );
    assert.ok(
      report.scenicScenesCount >= SWEEP_SHORT_SITES_FLOOR && report.scenicKitsCount >= SWEEP_SHORT_KITS_FLOOR,
      `${key}: ${report.scenicScenesCount} sites and ${report.scenicKitsCount} kits is below the short-map floor`
    );
  }
  if (short.length > 0) console.info('[mapAudit] Phase 2a maps under the #55 minimum:', shortText.join(', '));
  console.info(
    '[mapAudit] Phase 2a Procedural Sweep Summary:',
    JSON.stringify(
      summarizePhase2a(
        'procedural-200',
        all.map((s) => s.report)
      )
    )
  );
});

// ---------------------------------------------------------------------------
// Committed per-map baseline (#30): deterministic work counters and report-only audit rows.
//
// Regenerate after an intended generator change with:
//   UPDATE_MAP_AUDIT_BASELINE=1 npx vitest run tests/mapAudit.test.js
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
];

function baselineRow(report) {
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
  };
}

function buildBaseline() {
  const { presets, sweep } = collectReports();
  return {
    regenerate: 'UPDATE_MAP_AUDIT_BASELINE=1 npx vitest run tests/mapAudit.test.js',
    mapgenVersion: MAPGEN_VERSION,
    workCounterCap: WORK_COUNTER_CAP,
    presets: Object.fromEntries(presets.map((r) => [r.mapId, baselineRow(r)])),
    proceduralSweep: Object.fromEntries(sweep.map(({ key, report }) => [key, baselineRow(report)])),
  };
}

test('Map audit baseline: work counters stay within 25% of the committed per-map baseline', () => {
  const current = buildBaseline();
  if (process.env.UPDATE_MAP_AUDIT_BASELINE === '1') {
    fs.mkdirSync(path.dirname(BASELINE_PATH), { recursive: true });
    fs.writeFileSync(BASELINE_PATH, `${JSON.stringify(current, null, 2)}\n`);
  }
  assert.ok(fs.existsSync(BASELINE_PATH), `Missing ${BASELINE_PATH}; run: ${current.regenerate}`);
  const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));

  for (const group of ['presets', 'proceduralSweep']) {
    for (const [key, row] of Object.entries(current[group])) {
      const base = baseline[group][key];
      assert.ok(base, `${group}.${key} has no baseline row; run: ${current.regenerate}`);
      for (const counter of WORK_COUNTERS) {
        const limit = Math.floor(base[counter] * WORK_COUNTER_CAP);
        assert.ok(
          row[counter] <= limit,
          `${key}: ${counter} ${row[counter]} exceeds the baseline ${base[counter]} by more than 25% (limit ${limit})`
        );
      }
    }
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
  const within = (row) => WORK_COUNTERS.every((c) => row[c] <= Math.floor(base[c] * WORK_COUNTER_CAP));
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

function fixtureMap({ size = 64, spawns = [], districts = [], bridges = [], tunnels = [] } = {}) {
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
  };
}

function paintRoad(map, x0, z0, x1, z1) {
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
    bridges: [{ id: 'b0', tx: 32, tz: 32, x: 65, z: 65, ax: 29, az: 32, bx: 35, bz: 32, length: 6, axis: 'x' }],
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
