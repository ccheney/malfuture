import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP_CATALOG } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { auditMap, auditSignTruth, deriveWayfindingSigns } from '../src/game/map/mapAudit.js';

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
    avgOutskirtsOnLink: +(sum((r) => r.outskirtsStructuresOnLink) / n).toFixed(1),
    avgOutskirtsOutsideScene: +(sum((r) => r.outskirtsStructuresOutsideScene) / n).toFixed(1),
    maxOutskirtsOutsideScene: max((r) => r.outskirtsStructuresOutsideScene),
    avgEmptyOutskirtsRatio: +(sum((r) => r.emptyOutskirtsRatio) / n).toFixed(4),
    minEmptyOutskirtsRatio: +min((r) => r.emptyOutskirtsRatio).toFixed(4),
    minTotalProps: min((r) => r.totalPropsCount),
    maxTotalProps: max((r) => r.totalPropsCount),
    kitsAvailable: reports[0]?.kitsAvailableCount ?? 0,
    scenesRange: `${min((r) => r.scenesCount)}..${max((r) => r.scenesCount)}`,
    scenicScenesRange: `${min((r) => r.scenicScenesCount)}..${max((r) => r.scenicScenesCount)}`,
    sceneKindsRange: `${min((r) => r.sceneKindsCount)}..${max((r) => r.sceneKindsCount)}`,
    roadServedScenesTotal: sum((r) => r.roadServedScenesCount),
    roadServedScenesMissingSpurTotal: sum((r) => r.roadServedScenesMissingSpurCount),
    maxSpawnPathDeltaPct: +(max((r) => r.spawnToSpawnPathDeltaRatio) * 100).toFixed(3),
    linkLaneBlockingViolationsTotal: sum((r) => r.linkLaneBlockingViolationsCount),
    unreachableAnchorsTotal: sum((r) => r.anchorFairness.unreachableAnchorsCount),
    maxNewRuleAnchorsRatio: +max(
      (r) => r.anchorFairness.newRuleAnchorsCount / Math.max(1, r.anchorFairness.newRuleAnchorsCap)
    ).toFixed(3),
    maxNewMirroredSpreadPct: +(max((r) => r.anchorFairness.maxNewMirroredSpreadRatio) * 100).toFixed(2),
    maxUniqueContestedDiffPct: +(max((r) => r.anchorFairness.maxUniqueLandmarkContestedDiffRatio) * 100).toFixed(2),
    maxFortifiedRuinContestedDiffPct: +(max((r) => r.anchorFairness.maxFortifiedRuinContestedDiffRatio) * 100).toFixed(
      2
    ),
    maxRelayContestedDiffPct: +(max((r) => r.anchorFairness.maxRelayContestedDiffRatio) * 100).toFixed(2),
    minAnchorSpawnDistance: +min((r) => r.anchorFairness.minAnchorSpawnDistance).toFixed(2),
    anchorsWithin18TilesTotal: sum((r) => r.anchorFairness.anchorsWithin18TilesCount),
    cutCrossingsDisconnectingSpawnsTotal: sum((r) => r.cutCrossingsDisconnectingSpawnsCount),
    avgTechLandmarkContestedDiffPct: +(
      (sum((r) => r.anchorFairness.avgTechLandmarkContestedDiffRatio) / n) *
      100
    ).toFixed(1),
    maxTechLandmarkContestedDiffPct: +(max((r) => r.anchorFairness.maxTechLandmarkContestedDiffRatio) * 100).toFixed(1),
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

function assertPhase2bFairnessAndCaps(label, report) {
  const af = report.anchorFairness;
  assert.ok(
    af.newRuleAnchorsCount <= af.newRuleAnchorsCap,
    `${label}: new rule anchors (${af.newRuleAnchorsCount}) exceeded cap ${af.newRuleAnchorsCap}`
  );
  assert.equal(
    af.substationCount,
    report.spawnCount,
    `${label}: expected 1 substation per player (${report.spawnCount}), got ${af.substationCount}`
  );
  assert.equal(
    af.watchPostCount,
    report.spawnCount,
    `${label}: expected 1 watch_post per player (${report.spawnCount}), got ${af.watchPostCount}`
  );
  assert.ok(
    af.substationMirroredSpreadRatio <= 0.1,
    `${label}: substation mirroredSpreadRatio ${(af.substationMirroredSpreadRatio * 100).toFixed(1)}% exceeded 10%`
  );
  assert.ok(
    af.watchPostMirroredSpreadRatio <= 0.1,
    `${label}: watch_post mirroredSpreadRatio ${(af.watchPostMirroredSpreadRatio * 100).toFixed(1)}% exceeded 10%`
  );
  assert.ok(
    af.maxUniqueLandmarkContestedDiffRatio <= 0.15,
    `${label}: unique landmarks max contestedDiffRatio ${(af.maxUniqueLandmarkContestedDiffRatio * 100).toFixed(1)}% exceeded 15%`
  );
  assert.ok(
    af.maxFortifiedRuinContestedDiffRatio <= 0.15,
    `${label}: fortified_ruin max contestedDiffRatio ${(af.maxFortifiedRuinContestedDiffRatio * 100).toFixed(1)}% exceeded 15%`
  );
  assert.ok(
    af.maxRelayContestedDiffRatio <= 0.15,
    `${label}: salvageRelay max contestedDiffRatio ${(af.maxRelayContestedDiffRatio * 100).toFixed(1)}% exceeded 15%`
  );
  assert.equal(
    af.anchorsWithin18TilesCount,
    0,
    `${label}: expected 0 rule anchors within 18 tiles of any spawn (minDist=${af.minAnchorSpawnDistance})`
  );
  assert.equal(
    report.cutCrossingsDisconnectingSpawnsCount,
    0,
    `${label}: expected 0 cut crossings/chokes disconnecting spawns, got ${report.cutCrossingsDisconnectingSpawnsCount}`
  );
  assert.equal(
    report.coverFieldsWithin18TilesCount,
    0,
    `${label}: expected 0 cover fields within 18 tiles of any spawn (minDist=${report.coverFieldsMinSpawnDistance})`
  );
  assert.equal(
    report.coverFieldsRuleOverlapCount,
    0,
    `${label}: expected 0 cover fields on rule/hazard anchors (one-anchor-one-rule), got ${report.coverFieldsRuleOverlapCount}`
  );
}

test('mapAudit.ts remains pure and imports nothing from engine, ui, or ai', () => {
  const auditPath = path.resolve(process.cwd(), 'src/game/map/mapAudit.ts');
  const src = fs.readFileSync(auditPath, 'utf8');
  assert.equal(/\bfrom\s+['"][^'"]*(?:engine|ui|ai)\b/.test(src), false, 'mapAudit.ts must not import engine/ui/ai');
  assert.equal(/\b(?:Math\.random|Date\.now|window|document)\b/.test(src), false, 'mapAudit.ts must remain pure');
});

test('Phase 1 & 2a Map Audit: all 21 presets enforce infrastructure, scene, link-clearance & fairness checks (#46, #55)', () => {
  assert.equal(PRESETS.length, 21, 'Expected 21 preset maps');
  const reports = [];

  for (const preset of PRESETS) {
    const map = generateMap(preset.id);
    const report = auditMap(map);
    reports.push(report);

    assert.equal(
      report.walkableConnectedSpawns,
      report.spawnCount,
      `${preset.id}: expected all ${report.spawnCount} spawns walkable-connected, got ${report.walkableConnectedSpawns}`
    );
    assert.equal(
      report.allBasesAndDistrictsJoinedByRoad,
      true,
      `${preset.id}: expected all bases & districts joined by asphalt road`
    );
    assert.equal(
      report.allSpawnsConnectedByPavedLinks,
      true,
      `${preset.id}: expected all ${report.spawnCount} spawns connected by intact paved links in worldGraph (got ${report.worldGraphPavedConnectedSpawns})`
    );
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
      report.outskirtsStructuresOutsideScene < 40,
      `${preset.id}: expected <40 loose outskirts built structures outside scenes/links (#50), got ${report.outskirtsStructuresOutsideScene}`
    );
    assert.ok(
      report.emptyOutskirtsRatio >= 0.7,
      `${preset.id}: expected emptyOutskirtsRatio >= 0.70 (#54), got ${report.emptyOutskirtsRatio}`
    );
    assert.ok(
      report.generationMetrics.routerNodeExpansions > 0 && report.generationMetrics.routerNodeExpansions <= 10000,
      `${preset.id}: routerNodeExpansions out of cap (${report.generationMetrics.routerNodeExpansions})`
    );
    assert.ok(
      report.generationMetrics.placementAttempts > 0 && report.generationMetrics.placementAttempts <= 35000,
      `${preset.id}: placementAttempts out of cap (${report.generationMetrics.placementAttempts})`
    );
    assert.ok(
      Number.isFinite(report.generationMetrics.generationMs) && report.generationMetrics.generationMs >= 0,
      `${preset.id}: expected finite generationMs`
    );
    assert.ok(
      report.totalPropsCount >= 1600 && report.totalPropsCount <= 4800,
      `${preset.id}: prop budget out of range (${report.totalPropsCount})`
    );
    assert.equal(report.hasAtLeastTwoEdgePortals, true, `${preset.id}: expected >= 2 map-edge portals (#39/#46)`);
    assert.ok(
      report.edgePortalsCount >= 2 && report.edgePortalsCount <= 4,
      `${preset.id}: expected 2-4 map-edge portals (#39), got ${report.edgePortalsCount}`
    );
    assert.equal(
      report.threePlusSettlementsNoLoop,
      false,
      `${preset.id}: expected settlement loop when >=3 settlements (#39/#46)`
    );
    if (report.settlementCount >= 3) {
      assert.equal(report.hasSettlementLoop, true, `${preset.id}: hasSettlementLoop must be true (#46)`);
    }
    assert.equal(
      report.asphaltOnWaterNoStructure,
      0,
      `${preset.id}: expected 0 bare asphalt tiles on water without structure (#40)`
    );
    assert.equal(report.bridgeSidesReachingNoPlace, 0, `${preset.id}: expected 0 bridge sides reaching no place (#41)`);
    assert.equal(report.roadEndsNotAtPlace, 0, `${preset.id}: expected 0 unexplained road ends (#42)`);
    assert.equal(report.orphanAsphaltFragments, 0, `${preset.id}: expected 0 orphan asphalt fragments (#42)`);

    // Phase 2a Scene Audit Checks & Anchor Fairness Report (#55)
    assert.ok(
      report.kitsAvailableCount >= 30,
      `${preset.id}: expected >= 30 kits available, got ${report.kitsAvailableCount}`
    );
    assert.ok(report.scenesCount >= 40, `${preset.id}: expected >= 40 total scenes, got ${report.scenesCount}`);
    assert.ok(
      report.scenicScenesCount >= 40,
      `${preset.id}: expected >= 40 scenic scenes, got ${report.scenicScenesCount}`
    );
    assert.ok(
      report.sceneKindsCount >= 10,
      `${preset.id}: expected >= 10 scene kinds used, got ${report.sceneKindsCount}`
    );
    assert.ok(report.roadServedScenesCount > 0, `${preset.id}: expected > 0 road-served scenes`);
    assert.equal(
      report.roadServedScenesMissingSpurCount,
      0,
      `${preset.id}: every road-served scene must have a valid worldGraph spur link`
    );
    assert.ok(
      report.spawnToSpawnPathDeltaRatio <= 0.02,
      `${preset.id}: spawn-to-spawn path delta after scenes exceeded 2% (${(report.spawnToSpawnPathDeltaRatio * 100).toFixed(2)}%)`
    );
    assert.equal(
      report.linkLaneBlockingViolationsCount,
      0,
      `${preset.id}: expected 0 blocking props on asphalt or intact link lanes, got ${report.linkLaneBlockingViolationsCount}`
    );
    assert.ok(report.anchorFairness.totalRuleAnchors > 0, `${preset.id}: expected rule anchors in fairness report`);
    assert.equal(
      report.anchorFairness.unreachableAnchorsCount,
      0,
      `${preset.id}: expected all rule anchors reachable from all spawns`
    );
    assert.equal(
      report.signTruth.passed,
      true,
      `${preset.id}: signTruth failed (${report.signTruth.violations.join('; ')})`
    );
    assert.equal(report.signTruth.unreachableOrMissingDestinationCount, 0);
    assert.equal(report.signTruth.distanceMismatchCount, 0);
    assert.ok(report.signTruth.maxDistanceErrorTiles <= 1);
    assert.equal(report.signTruth.hazardsMissingWarningSignCount, 0);
    assert.equal(report.signTruth.hazardWarningCoverageRatio, 1);
    assert.ok(report.signTruth.destinationSignsCount > 0, `${preset.id}: expected > 0 destination signs`);
    for (const anchor of report.anchorFairness.anchors) {
      assert.equal(
        anchor.spawnDistances.length,
        report.spawnCount,
        `${preset.id}: anchor ${anchor.kind}:${anchor.id} must report distance from every spawn`
      );
      assert.ok(
        anchor.spawnDistances.every((d) => Number.isFinite(d) && d >= 0),
        `${preset.id}: anchor ${anchor.kind}:${anchor.id} has non-finite spawn distance`
      );
    }
    assertPhase2bFairnessAndCaps(preset.id, report);
  }

  const summary = summarizeReports('presets-21', reports);
  console.info('[mapAudit] Presets Summary:', JSON.stringify(summary));
  console.info(
    '[mapAudit] Presets Anchor Fairness Report (21 presets):',
    JSON.stringify(
      reports.map((r) => ({
        id: r.mapId,
        players: r.spawnCount,
        totalRuleAnchors: r.anchorFairness.totalRuleAnchors,
        maxTechContestedPct: +(r.anchorFairness.maxTechLandmarkContestedDiffRatio * 100).toFixed(1),
        avgTechContestedPct: +(r.anchorFairness.avgTechLandmarkContestedDiffRatio * 100).toFixed(1),
        techLandmarks: r.anchorFairness.techLandmarks.map((lm) => ({
          id: lm.id,
          dists: lm.spawnDistances,
          contestedPct: +(lm.contestedDiffRatio * 100).toFixed(1),
          spreadPct: +(lm.allSpawnsSpreadRatio * 100).toFixed(1),
        })),
        byKindSpreadPct: Object.fromEntries(
          Object.entries(r.anchorFairness.byKind).map(([k, v]) => [
            k,
            {
              n: v.count,
              mirroredSpreadPct: +(v.mirroredSpreadRatio * 100).toFixed(1),
              maxContestedPct: +(v.maxContestedDiffRatio * 100).toFixed(1),
            },
          ])
        ),
      }))
    )
  );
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

test('Phase 1 & 2a Map Audit: 200-seed procedural sweep enforces infrastructure, scene, link-clearance & fairness checks (#46, #55)', () => {
  assert.equal(PROCEDURAL_SWEEP_200.length, 200, 'Expected 200 procedural configs');
  const reports = [];

  for (const cfg of PROCEDURAL_SWEEP_200) {
    const map = generateMap('procedural', cfg.seed, cfg);
    const report = auditMap(map);
    reports.push(report);

    assert.equal(
      report.walkableConnectedSpawns,
      report.spawnCount,
      `procedural(${cfg.seed}): expected all ${report.spawnCount} spawns walkable-connected, got ${report.walkableConnectedSpawns}`
    );
    assert.equal(
      report.allBasesAndDistrictsJoinedByRoad,
      true,
      `procedural(${cfg.seed}): expected all bases & districts joined by asphalt road`
    );
    assert.equal(
      report.allSpawnsConnectedByPavedLinks,
      true,
      `procedural(${cfg.seed}): expected all ${report.spawnCount} spawns connected by intact paved links in worldGraph (got ${report.worldGraphPavedConnectedSpawns})`
    );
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
      report.outskirtsStructuresOutsideScene < 40,
      `procedural(${cfg.seed}): expected <40 loose outskirts built structures outside scenes/links (#50/#54), got ${report.outskirtsStructuresOutsideScene}`
    );
    assert.ok(
      report.emptyOutskirtsRatio >= 0.7,
      `procedural(${cfg.seed}): expected emptyOutskirtsRatio >= 0.70 (#54), got ${report.emptyOutskirtsRatio}`
    );
    assert.ok(
      report.generationMetrics.routerNodeExpansions > 0 && report.generationMetrics.routerNodeExpansions <= 20000,
      `procedural(${cfg.seed}): routerNodeExpansions out of cap (${report.generationMetrics.routerNodeExpansions})`
    );
    assert.ok(
      report.generationMetrics.placementAttempts > 0 && report.generationMetrics.placementAttempts <= 50000,
      `procedural(${cfg.seed}): placementAttempts out of cap (${report.generationMetrics.placementAttempts})`
    );
    assert.ok(
      Number.isFinite(report.generationMetrics.generationMs) && report.generationMetrics.generationMs >= 0,
      `procedural(${cfg.seed}): expected finite generationMs`
    );
    assert.equal(
      report.hasAtLeastTwoEdgePortals,
      true,
      `procedural(${cfg.seed}): expected >= 2 map-edge portals (#39/#46)`
    );
    assert.ok(
      report.edgePortalsCount >= 2 && report.edgePortalsCount <= 4,
      `procedural(${cfg.seed}): expected 2-4 map-edge portals (#39), got ${report.edgePortalsCount}`
    );
    assert.equal(
      report.threePlusSettlementsNoLoop,
      false,
      `procedural(${cfg.seed}): expected settlement loop when >=3 settlements (#39/#46)`
    );
    if (report.settlementCount >= 3) {
      assert.equal(report.hasSettlementLoop, true, `procedural(${cfg.seed}): hasSettlementLoop must be true (#46)`);
    }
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

    // Phase 2a Scene Audit Checks & Anchor Fairness Report (#55)
    assert.ok(
      report.kitsAvailableCount >= 30,
      `procedural(${cfg.seed}): expected >= 30 kits available, got ${report.kitsAvailableCount}`
    );
    assert.ok(
      report.scenesCount >= 40,
      `procedural(${cfg.seed}): expected >= 40 total scenes, got ${report.scenesCount}`
    );
    assert.ok(
      report.sceneKindsCount >= 10,
      `procedural(${cfg.seed}): expected >= 10 scene kinds used, got ${report.sceneKindsCount}`
    );
    assert.ok(report.roadServedScenesCount > 0, `procedural(${cfg.seed}): expected > 0 road-served scenes`);
    assert.equal(
      report.roadServedScenesMissingSpurCount,
      0,
      `procedural(${cfg.seed}): every road-served scene must have a valid worldGraph spur link`
    );
    assert.ok(
      report.spawnToSpawnPathDeltaRatio <= 0.02,
      `procedural(${cfg.seed}): spawn-to-spawn path delta after scenes exceeded 2% (${(report.spawnToSpawnPathDeltaRatio * 100).toFixed(2)}%)`
    );
    assert.equal(
      report.linkLaneBlockingViolationsCount,
      0,
      `procedural(${cfg.seed}): expected 0 blocking props on asphalt or intact link lanes, got ${report.linkLaneBlockingViolationsCount}`
    );
    assert.ok(
      report.anchorFairness.totalRuleAnchors > 0,
      `procedural(${cfg.seed}): expected rule anchors in fairness report`
    );
    assert.equal(
      report.anchorFairness.unreachableAnchorsCount,
      0,
      `procedural(${cfg.seed}): expected all rule anchors reachable from all spawns`
    );
    assert.equal(
      report.signTruth.passed,
      true,
      `procedural(${cfg.seed}): signTruth failed (${report.signTruth.violations.join('; ')})`
    );
    assert.equal(report.signTruth.unreachableOrMissingDestinationCount, 0);
    assert.equal(report.signTruth.distanceMismatchCount, 0);
    assert.ok(report.signTruth.maxDistanceErrorTiles <= 1);
    assert.equal(report.signTruth.hazardsMissingWarningSignCount, 0);
    assert.equal(report.signTruth.hazardWarningCoverageRatio, 1);
    assertPhase2bFairnessAndCaps(`procedural(${cfg.seed})`, report);
  }

  // Verify deterministic work counters & audit output across repeated generation
  const sampleCfg = PROCEDURAL_SWEEP_200[0];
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

  const summary = summarizeReports('procedural-200', reports);
  console.info('[mapAudit] Procedural Sweep Summary:', JSON.stringify(summary));
});

test('Phase 5 (#100): sign-truth audit passes on valid worldGraph signs and FAILS on unreachable places, distance mismatches, or unguarded hazards', () => {
  const map = generateMap('rustbasin', 101);
  const derived = deriveWayfindingSigns(map);
  const baseAudit = auditSignTruth(map, derived);
  assert.equal(baseAudit.passed, true);
  assert.ok(baseAudit.destinationSignsCount > 0, 'Expected derived destination signs');
  assert.equal(baseAudit.unreachableOrMissingDestinationCount, 0);
  assert.equal(baseAudit.distanceMismatchCount, 0);
  assert.ok(baseAudit.maxDistanceErrorTiles <= 1);
  assert.equal(baseAudit.hazardsMissingWarningSignCount, 0);
  assert.equal(baseAudit.hazardWarningCoverageRatio, 1);

  const sampleDestSign = derived.find((s) => s.kind === 'destination' && (s.destinations?.length ?? 0) > 0);
  assert.ok(sampleDestSign);

  // 1. Negative test: destination sign names a missing / non-existent place -> MUST FAIL
  const missingPlaceSigns = derived.map((s) =>
    s.id === sampleDestSign.id ? { ...s, destinations: [{ placeName: 'Phantom Citadel 99', distanceTiles: 18 }] } : s
  );
  const missingReport = auditSignTruth(map, missingPlaceSigns);
  assert.equal(missingReport.passed, false, 'Audit must fail when a destination sign names a missing place');
  assert.ok(missingReport.unreachableOrMissingDestinationCount >= 1);

  // 2. Negative test: destination sign names an isolated/unreachable worldGraph Place -> MUST FAIL
  const isolatedPlaceId = map.worldGraph.places.length;
  const isolatedMap = {
    ...map,
    worldGraph: {
      places: [
        ...map.worldGraph.places,
        { id: isolatedPlaceId, kind: 'scene', tx: 12, tz: 12, name: 'Severed Island Outpost' },
      ],
      links: [...map.worldGraph.links],
    },
  };
  const unreachableSigns = derived.map((s) =>
    s.id === sampleDestSign.id
      ? { ...s, destinations: [{ placeName: 'Severed Island Outpost', placeId: isolatedPlaceId, distanceTiles: 24 }] }
      : s
  );
  const unreachableReport = auditSignTruth(isolatedMap, unreachableSigns);
  assert.equal(unreachableReport.passed, false, 'Audit must fail when a destination sign names an unreachable place');
  assert.ok(unreachableReport.unreachableOrMissingDestinationCount >= 1);

  // 3. Negative test: destination sign distance off by > 1 tile -> MUST FAIL
  const wrongDistSigns = derived.map((s) =>
    s.id === sampleDestSign.id
      ? {
          ...s,
          destinations: [
            {
              ...s.destinations[0],
              distanceTiles: s.destinations[0].distanceTiles + 5,
            },
          ],
        }
      : s
  );
  const wrongDistReport = auditSignTruth(map, wrongDistSigns);
  assert.equal(wrongDistReport.passed, false, 'Audit must fail when sign distance differs by > 1 tile');
  assert.ok(wrongDistReport.distanceMismatchCount >= 1);
  assert.ok(wrongDistReport.maxDistanceErrorTiles > 1);

  // 4. Negative test: hazard missing perimeter warning sign -> MUST FAIL
  if (baseAudit.hazardsTotal > 0) {
    const noHazardSigns = derived.filter((s) => s.kind !== 'hazard');
    const missingHazardReport = auditSignTruth(map, noHazardSigns);
    assert.equal(missingHazardReport.passed, false, 'Audit must fail when a hazard lacks a perimeter warning sign');
    assert.equal(missingHazardReport.hazardsMissingWarningSignCount, baseAudit.hazardsTotal);
    assert.equal(missingHazardReport.hazardWarningCoverageRatio, 0);
  }
});

test('Living Maps (#112): cover fields emit strictly from allowed Tier-3 ruin kits, >=18 tiles from spawns, one-anchor-one-rule & mirror balanced', () => {
  const ALLOWED_COVER_KITS = new Set([
    'megastructure_remnant',
    'shanty_settlement',
    'quarry_crusher_pit',
    'sign_boneyard_lot',
  ]);
  for (const preset of PRESETS) {
    const map = generateMap(preset.id, 101);
    const report = auditMap(map);
    assert.equal(report.coverFieldsWithin18TilesCount, 0, `${preset.id}: cover fields must be >= 18 tiles from spawns`);
    assert.equal(report.coverFieldsRuleOverlapCount, 0, `${preset.id}: cover fields must satisfy one-anchor-one-rule`);

    const fields = map.coverFields || [];
    for (const cf of fields) {
      assert.ok(ALLOWED_COVER_KITS.has(cf.kitId), `${preset.id}: unexpected cover field kitId "${cf.kitId}"`);
      const site = map.sceneSites?.find((s) => s.id === cf.siteId);
      assert.ok(
        site && !site.rule && !site.hazardKind,
        `${preset.id}: cover host site must carry zero rules or hazards`
      );
    }

    // For 2P maps with symmetric cover fields >= 2, verify balanced min distance to each spawn
    if (map.spawns.length === 2 && fields.length >= 2) {
      const minD0 = Math.min(...fields.map((cf) => Math.hypot(cf.tx - map.spawns[0].tx, cf.tz - map.spawns[0].tz)));
      const minD1 = Math.min(...fields.map((cf) => Math.hypot(cf.tx - map.spawns[1].tx, cf.tz - map.spawns[1].tz)));
      const diffRatio = Math.abs(minD0 - minD1) / Math.max(1, minD0, minD1);
      assert.ok(
        diffRatio <= 0.15,
        `${preset.id}: nearest cover field spawn symmetry off (${minD0.toFixed(1)} vs ${minD1.toFixed(1)})`
      );
    }
  }
});
