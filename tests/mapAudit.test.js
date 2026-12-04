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
    bridgePropsNotOnLinkTotal: sum((r) => r.bridgePropsNotOnLink),
    cloverleafsTotal: sum((r) => r.bridgePropsByType.highwayCloverleaf),
    ruinedOverpassesTotal: sum((r) => r.bridgePropsByType.ruinedOverpass),
    pipeBridgesTotal: sum((r) => r.bridgePropsByType.pipeBridge),
    severedLinksTotal: sum((r) => r.severedLinksCount),
    powerLinksTotal: sum((r) => r.powerLinksCount),
    pipelineLinksTotal: sum((r) => r.pipelineLinksCount),
    utilityLinksMissingPlaceTotal: sum((r) => r.utilityLinksMissingPlaceCount),
    powerPylonsNotOnLinkTotal: sum((r) => r.powerPylonsNotOnLink),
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
    maxGenerationMs: +max((r) => r.generationMetrics.generationMs).toFixed(1),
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

  for (const preset of PRESETS) {
    const map = generateMap(preset.id);
    const report = auditMap(map);
    reports.push(report);

    assert.equal(
      report.standaloneBridgePropsCount,
      0,
      `${preset.id}: expected 0 standalone bridge-shaped props (#28), got ${report.standaloneBridgePropsCount}`
    );
    assert.equal(
      report.bridgePropsNotOnLink,
      0,
      `${preset.id}: expected 0 bridge-shaped props off worldGraph links (#44), got ${report.bridgePropsNotOnLink}`
    );
    assert.ok(
      report.severedLinksCount <= 1 && report.bridgePropsByType.ruinedOverpass <= 1,
      `${preset.id}: expected <= 1 severed-overpass scene (#44)`
    );
    assert.equal(
      report.severedLinksWithoutAlternateRoute,
      0,
      `${preset.id}: severed link must preserve alternate road route (#44)`
    );
    assert.ok(report.powerLinksCount >= 1, `${preset.id}: expected >= 1 power link (#45)`);
    assert.ok(report.pipelineLinksCount >= 1, `${preset.id}: expected >= 1 pipeline link (#45)`);
    assert.equal(
      report.utilityLinksMissingPlaceCount,
      0,
      `${preset.id}: every power/pipeline link must have a Place at both ends (#45)`
    );
    assert.equal(
      report.powerPylonsNotOnLink,
      0,
      `${preset.id}: every utilityPowerPylon must sit along a worldGraph power link (#45)`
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
      Number.isFinite(report.generationMetrics.generationMs) && report.generationMetrics.generationMs >= 0,
      `${preset.id}: expected finite generationMs`
    );
    assert.ok(
      report.totalPropsCount >= 1600 && report.totalPropsCount <= 4800,
      `${preset.id}: prop budget out of range (${report.totalPropsCount})`
    );
    assert.ok(
      report.edgePortalsCount >= 2 && report.edgePortalsCount <= 4,
      `${preset.id}: expected 2-4 map-edge portals (#39), got ${report.edgePortalsCount}`
    );
    assert.equal(
      report.threePlusSettlementsNoLoop,
      false,
      `${preset.id}: expected settlement loop when >=3 settlements (#39)`
    );
    assert.equal(
      report.asphaltOnWaterNoStructure,
      0,
      `${preset.id}: expected 0 bare asphalt tiles on water without structure (#40)`
    );
    assert.equal(report.bridgeSidesReachingNoPlace, 0, `${preset.id}: expected 0 bridge sides reaching no place (#41)`);
    assert.equal(report.roadEndsNotAtPlace, 0, `${preset.id}: expected 0 unexplained road ends (#42)`);
    assert.equal(report.orphanAsphaltFragments, 0, `${preset.id}: expected 0 orphan asphalt fragments (#42)`);
  }

  const summary = summarizeReports('presets-21', reports);
  console.info('[mapAudit] Presets Summary:', JSON.stringify(summary));
  console.info(
    '[mapAudit] Presets Baseline Counters:',
    JSON.stringify(
      reports.map((r) => ({
        id: r.mapId,
        ms: r.generationMetrics.generationMs,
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
      report.bridgePropsNotOnLink,
      0,
      `procedural(${cfg.seed}): expected 0 bridge-shaped props off worldGraph links (#44), got ${report.bridgePropsNotOnLink}`
    );
    assert.ok(
      report.severedLinksCount <= 1 && report.bridgePropsByType.ruinedOverpass <= 1,
      `procedural(${cfg.seed}): expected <= 1 severed-overpass scene (#44)`
    );
    assert.equal(
      report.severedLinksWithoutAlternateRoute,
      0,
      `procedural(${cfg.seed}): severed link must preserve alternate road route (#44)`
    );
    assert.ok(report.powerLinksCount >= 1, `procedural(${cfg.seed}): expected >= 1 power link (#45)`);
    assert.ok(report.pipelineLinksCount >= 1, `procedural(${cfg.seed}): expected >= 1 pipeline link (#45)`);
    assert.equal(
      report.utilityLinksMissingPlaceCount,
      0,
      `procedural(${cfg.seed}): every power/pipeline link must have a Place at both ends (#45)`
    );
    assert.equal(
      report.powerPylonsNotOnLink,
      0,
      `procedural(${cfg.seed}): every utilityPowerPylon must sit along a worldGraph power link (#45)`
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
    assert.ok(
      Number.isFinite(report.generationMetrics.generationMs) && report.generationMetrics.generationMs >= 0,
      `procedural(${cfg.seed}): expected finite generationMs`
    );
    assert.ok(
      report.edgePortalsCount >= 2 && report.edgePortalsCount <= 4,
      `procedural(${cfg.seed}): expected 2-4 map-edge portals (#39), got ${report.edgePortalsCount}`
    );
    assert.equal(
      report.threePlusSettlementsNoLoop,
      false,
      `procedural(${cfg.seed}): expected settlement loop when >=3 settlements (#39)`
    );
    assert.equal(
      report.asphaltOnWaterNoStructure,
      0,
      `procedural(${cfg.seed}): expected 0 bare asphalt tiles on water without structure (#40)`
    );
    assert.equal(
      report.bridgeSidesReachingNoPlace,
      0,
      `procedural(${cfg.seed}): expected 0 bridge sides reaching no place (#41)`
    );
    assert.equal(report.roadEndsNotAtPlace, 0, `procedural(${cfg.seed}): expected 0 unexplained road ends (#42)`);
    assert.equal(
      report.orphanAsphaltFragments,
      0,
      `procedural(${cfg.seed}): expected 0 orphan asphalt fragments (#42)`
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
  assert.deepEqual(
    { ...repA, generationMetrics: { ...repA.generationMetrics, generationMs: 0 } },
    { ...repB, generationMetrics: { ...repB.generationMetrics, generationMs: 0 } }
  );

  const summary = summarizeReports('procedural-24', reports);
  console.info('[mapAudit] Procedural Sweep Summary:', JSON.stringify(summary));
});
