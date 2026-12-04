import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP_CATALOG } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { auditMap } from '../src/game/map/mapAudit.js';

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
    realBridgesTotal: sum((r) => r.realBridgesCount),
    mapsWithNoBridges: reports.filter((r) => r.realBridgesCount === 0).length,
    bridgeSidesReachingNoPlace: sum((r) => r.bridgeSidesReachingNoPlace),
    bridgesShorterThan8Tiles: sum((r) => r.bridgesShorterThan8Tiles),
    standaloneBridgePropsTotal: sum((r) => r.standaloneBridgePropsCount),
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

test('Phase 0 Map Audit: all 21 presets enforce #28/#29 targets, valid work counters & report baseline metrics', () => {
  assert.equal(PRESETS.length, 21, 'Expected 21 preset maps');
  const reports = [];
  const wallMs = new Map();

  for (const preset of PRESETS) {
    const { map, ms } = timedGenerate(preset.id);
    const report = auditMap(map);
    reports.push(report);
    wallMs.set(preset.id, ms);

    assert.equal(
      report.standaloneBridgePropsCount,
      0,
      `${preset.id}: expected 0 standalone bridge-shaped props (#28), got ${report.standaloneBridgePropsCount}`
    );
    assert.equal(
      report.standaloneFrontierOutpostPropsCount,
      0,
      `${preset.id}: expected 0 standalone frontier outpost props (#29), got ${report.standaloneFrontierOutpostPropsCount}`
    );
    assert.ok(
      report.generationMetrics.routerNodeExpansions > 0,
      `${preset.id}: expected routerNodeExpansions > 0, got ${report.generationMetrics.routerNodeExpansions}`
    );
    assert.ok(
      report.generationMetrics.placementAttempts > 0,
      `${preset.id}: expected placementAttempts > 0, got ${report.generationMetrics.placementAttempts}`
    );
    assert.ok(
      report.totalPropsCount >= 1600 && report.totalPropsCount <= 4800,
      `${preset.id}: prop budget out of range (${report.totalPropsCount})`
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
  console.info(
    '[mapAudit] Presets Baseline Counters:',
    JSON.stringify(
      reports.map((r) => ({
        id: r.mapId,
        ms: +(wallMs.get(r.mapId) ?? 0).toFixed(1),
        exp: r.generationMetrics.routerNodeExpansions,
        att: r.generationMetrics.placementAttempts,
        props: r.totalPropsCount,
        bridges: r.realBridgesCount,
        tunnels: r.tunnelsCount,
        portals: r.edgePortalsCount,
        scenes: r.scenesCount,
        roadEnds: r.roadEndsNotAtPlace,
        orphans: r.orphanAsphaltFragments,
      }))
    )
  );
});

test('Phase 0 Map Audit: 24-seed procedural sweep enforces #28/#29 targets, determinism & work counters', () => {
  const reports = [];

  for (const cfg of PROCEDURAL_SWEEP) {
    const map = generateMap('procedural', cfg.seed, cfg);
    const report = auditMap(map);
    reports.push(report);

    assert.equal(
      report.standaloneBridgePropsCount,
      0,
      `procedural(${cfg.seed}): expected 0 standalone bridge-shaped props (#28), got ${report.standaloneBridgePropsCount}`
    );
    assert.equal(
      report.standaloneFrontierOutpostPropsCount,
      0,
      `procedural(${cfg.seed}): expected 0 standalone frontier outpost props (#29), got ${report.standaloneFrontierOutpostPropsCount}`
    );
    assert.ok(
      report.generationMetrics.routerNodeExpansions > 0,
      `procedural(${cfg.seed}): expected routerNodeExpansions > 0`
    );
    assert.ok(
      report.generationMetrics.placementAttempts > 0,
      `procedural(${cfg.seed}): expected placementAttempts > 0`
    );
  }

  // Verify deterministic work counters & audit output across repeated generation
  const sampleCfg = PROCEDURAL_SWEEP[0];
  const mapA = generateMap('procedural', sampleCfg.seed, sampleCfg);
  const mapB = generateMap('procedural', sampleCfg.seed, sampleCfg);
  const repA = auditMap(mapA);
  const repB = auditMap(mapB);
  assert.equal(repA.generationMetrics.routerNodeExpansions, repB.generationMetrics.routerNodeExpansions);
  assert.equal(repA.generationMetrics.placementAttempts, repB.generationMetrics.placementAttempts);
  assert.equal(repA.generationMetrics.propsPlaced, repB.generationMetrics.propsPlaced);
  assert.deepEqual(repA, repB);
  assert.deepEqual(
    mapDataOnly(mapA),
    mapDataOnly(mapB),
    'two procedural generations with one seed must be deeply equal, metrics included'
  );

  const summary = summarizeReports('procedural-24', reports);
  console.info('[mapAudit] Procedural Sweep Summary:', JSON.stringify(summary));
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
