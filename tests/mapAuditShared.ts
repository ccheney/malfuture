/**
 * Shared pieces of the map audit suites: the procedural sweep configs, the per-phase row asserts
 * and summaries, and the 200-seed sweep shards. Not a test file; tests/mapAudit.test.ts and
 * tests/mapAuditSweep<N>.test.ts import it. Vitest runs test files in parallel (pool: forks), so the
 * 200-seed sweep is split across shard files rather than tests in one file.
 *
 * Each phase has one row-assert function taking a label and a report (`assertPhase1Rows`,
 * `assertPhase2aRows`, `assertPhase2bRows`); a later phase adds its own function here and calls it
 * from `runSweepShard` and from the preset test in tests/mapAudit.test.ts.
 */
import { expect, test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_CATALOG } from '../src/game/config.js';
import { generateMap, type ProceduralMapOptions } from '../src/game/mapGen.js';
import { auditMap } from '../src/game/map/mapAudit.js';
import { assertCoverRows } from './mapAuditCoverShared.js';

export type GeneratedMap = ReturnType<typeof generateMap>;
export type MapAuditReport = ReturnType<typeof auditMap>;

export interface ProceduralSweepConfig extends ProceduralMapOptions {
  players: number;
  theme: string;
  resources: string;
  urbanDensity: string;
  waterLevel: string;
  seed: number;
}

export interface SweepShardConfig {
  file: string;
  start: number;
  end: number;
  shortMapsMax: number;
  sparseMapsMax: number;
  diffOverMax: number;
  startViewShareMin: number;
}

export interface SweepShortRegressionEntry {
  sites: number;
  kits: number;
  master: string;
}

export const PRESETS = MAP_CATALOG.filter((m) => m.id !== 'procedural');

export const PROCEDURAL_SWEEP: ProceduralSweepConfig[] = [
  {
    players: 2,
    theme: 'megacity',
    resources: 'standard',
    urbanDensity: 'standard',
    waterLevel: 'rivers',
    seed: 1001,
  },
  {
    players: 2,
    theme: 'wasteland',
    resources: 'standard',
    urbanDensity: 'standard',
    waterLevel: 'dry',
    seed: 1002,
  },
  {
    players: 2,
    theme: 'acid_marsh',
    resources: 'rich',
    urbanDensity: 'standard',
    waterLevel: 'islands',
    seed: 1003,
  },
  {
    players: 2,
    theme: 'voltaic_caldera',
    resources: 'scarce',
    urbanDensity: 'sparse',
    waterLevel: 'dry',
    seed: 1004,
  },
  {
    players: 2,
    theme: 'megacity',
    resources: 'abundant',
    urbanDensity: 'dense',
    waterLevel: 'rivers',
    seed: 1005,
  },
  {
    players: 2,
    theme: 'wasteland',
    resources: 'standard',
    urbanDensity: 'standard',
    waterLevel: 'rivers',
    seed: 1006,
  },
  {
    players: 3,
    theme: 'megacity',
    resources: 'standard',
    urbanDensity: 'standard',
    waterLevel: 'rivers',
    seed: 2001,
  },
  {
    players: 3,
    theme: 'wasteland',
    resources: 'scarce',
    urbanDensity: 'sparse',
    waterLevel: 'dry',
    seed: 2002,
  },
  {
    players: 3,
    theme: 'acid_marsh',
    resources: 'rich',
    urbanDensity: 'standard',
    waterLevel: 'islands',
    seed: 2003,
  },
  {
    players: 3,
    theme: 'voltaic_caldera',
    resources: 'standard',
    urbanDensity: 'dense',
    waterLevel: 'rivers',
    seed: 2004,
  },
  {
    players: 3,
    theme: 'megacity',
    resources: 'abundant',
    urbanDensity: 'dense',
    waterLevel: 'islands',
    seed: 2005,
  },
  {
    players: 3,
    theme: 'acid_marsh',
    resources: 'standard',
    urbanDensity: 'standard',
    waterLevel: 'dry',
    seed: 2006,
  },
  {
    players: 4,
    theme: 'megacity',
    resources: 'standard',
    urbanDensity: 'standard',
    waterLevel: 'rivers',
    seed: 3001,
  },
  {
    players: 4,
    theme: 'wasteland',
    resources: 'rich',
    urbanDensity: 'dense',
    waterLevel: 'dry',
    seed: 3002,
  },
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
  {
    players: 4,
    theme: 'megacity',
    resources: 'scarce',
    urbanDensity: 'sparse',
    waterLevel: 'dry',
    seed: 3005,
  },
  {
    players: 4,
    theme: 'wasteland',
    resources: 'standard',
    urbanDensity: 'standard',
    waterLevel: 'rivers',
    seed: 3006,
  },
  {
    players: 6,
    theme: 'megacity',
    resources: 'standard',
    urbanDensity: 'dense',
    waterLevel: 'rivers',
    seed: 4001,
  },
  {
    players: 6,
    theme: 'wasteland',
    resources: 'abundant',
    urbanDensity: 'standard',
    waterLevel: 'dry',
    seed: 4002,
  },
  {
    players: 6,
    theme: 'acid_marsh',
    resources: 'rich',
    urbanDensity: 'standard',
    waterLevel: 'islands',
    seed: 4003,
  },
  {
    players: 6,
    theme: 'voltaic_caldera',
    resources: 'standard',
    urbanDensity: 'dense',
    waterLevel: 'rivers',
    seed: 4004,
  },
  {
    players: 6,
    theme: 'megacity',
    resources: 'standard',
    urbanDensity: 'sparse',
    waterLevel: 'rivers',
    seed: 4005,
  },
  {
    players: 6,
    theme: 'acid_marsh',
    resources: 'abundant',
    urbanDensity: 'standard',
    waterLevel: 'dry',
    seed: 4006,
  },
];

// 24 curated configs plus 176 deterministic configs = 200 procedural seeds (including known edge-case seed 15588)
const PROCEDURAL_EXTRA_PLAYERS = [2, 3, 4, 6];
const PROCEDURAL_EXTRA_THEMES = ['megacity', 'wasteland', 'acid_marsh', 'voltaic_caldera'];
const PROCEDURAL_EXTRA_RESOURCES = ['scarce', 'standard', 'rich', 'abundant'];
const PROCEDURAL_EXTRA_DENSITY = ['sparse', 'standard', 'dense'];
const PROCEDURAL_EXTRA_WATER = ['rivers', 'dry', 'islands'];

export const PROCEDURAL_SWEEP_200: ProceduralSweepConfig[] = [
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
export function timedGenerate(...args: Parameters<typeof generateMap>): { map: GeneratedMap; ms: number } {
  const t0 = performance.now();
  const map = generateMap(...args);
  return { map, ms: performance.now() - t0 };
}

// Map data without its per-instance helper methods (inBounds, getHeightAt, ...), which are fresh
// closures on every generation and so never compare equal.
export function mapDataOnly(map: GeneratedMap): Record<string, unknown> {
  return Object.fromEntries(Object.entries(map).filter(([, v]) => typeof v !== 'function'));
}

export function summarizeReports(label: string, reports: MapAuditReport[]) {
  const sum = (fn: (r: MapAuditReport) => number): number => reports.reduce((acc, r) => acc + fn(r), 0);
  const max = (fn: (r: MapAuditReport) => number): number => reports.reduce((acc, r) => Math.max(acc, fn(r)), 0);
  const min = (fn: (r: MapAuditReport) => number): number => reports.reduce((acc, r) => Math.min(acc, fn(r)), Infinity);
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

export function sweepKey(cfg: { seed: number }): string {
  return `procedural-${cfg.seed}`;
}

// Phase 1 (#46): world-graph and infrastructure rows.
export function assertPhase1Rows(key: string, report: MapAuditReport): void {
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

// Phase 2a (#22, #47-#55): scene kit rows.
export const SCENIC_SITES_RANGE = [40, 60];
export const SCENIC_KITS_RANGE = [10, 14];
// A few small island maps run out of outskirts land a spur can serve before they reach the #55
// minimum. The sweep allows at most this many such maps, each an island map and none below the
// floors here; every other map, and every preset, meets both bounds.
export const SWEEP_SHORT_MAPS_MAX = 5;
export const SWEEP_SHORT_SITES_FLOOR = 25;
export const SWEEP_SHORT_KITS_FLOOR = 9;
// One sparse map may sit below the short-map floor, down to the floors here. It still counts as a
// short map and must be an island map. Previously seed 17268 sat here at 20 sites / 7 kits; after
// #224 restoration it now meets the full #55 minimum (40 sites / 14 kits), leaving 0 sparse maps.
export const SWEEP_SPARSE_MAPS_MAX = 1;
export const SWEEP_SPARSE_SITES_FLOOR = 20;
export const SWEEP_SPARSE_KITS_FLOOR = 8;
export const SWEEP_SPARSE_KITS_FLOOR_BY_KEY: Record<string, number> = {};
export const SWEEP_SHORT_NON_ISLAND_SITES_FLOOR: Record<string, number> = {};
// Phase 3 (#55 review): maps short of the #55 minimum beyond the allowance and floors above, each a
// regression from master. Named with master's count and this generator's, held at this generator's
// sites and kits, and left out of the shard's short-map count. A map that reaches the minimum again must
// leave the list (13318, 14819 and 21376 left it with the cover field hosts, #112; 17268, 20823,
// 22166, 23430 and 3005 left it in #224).
export const SWEEP_SHORT_REGRESSIONS: Record<string, SweepShortRegressionEntry> = {};

export function meetsScenicMinimum(report: MapAuditReport): boolean {
  return report.scenicScenesCount >= SCENIC_SITES_RANGE[0] && report.scenicKitsCount >= SCENIC_KITS_RANGE[0];
}

export function assertPhase2aRows(key: string, report: MapAuditReport, { lowerBounds = true } = {}): void {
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

export function summarizePhase2a(label: string, reports: MapAuditReport[]) {
  const range = (fn: (r: MapAuditReport) => number): string =>
    `${Math.min(...reports.map(fn))}..${Math.max(...reports.map(fn))}`;
  const states: Record<string, number> = {};
  for (const r of reports) for (const [k, v] of Object.entries(r.scenesByState)) states[k] = (states[k] || 0) + v;
  return {
    label,
    scenicSites: range((r) => r.scenicScenesCount),
    scenicKits: range((r) => r.scenicKitsCount),
    objectiveSites: range((r) => r.ruleScenesCount),
    outskirtsOutsideScene: range((r) => r.outskirtsStructuresOutsideScene),
    emptyOutskirtsRatio: range((r) => r.emptyOutskirtsRatio),
    objectiveSitesWithoutProps: reports.reduce((n, r) => n + r.objectiveSitesWithoutProps, 0),
    networkUtilitySitesOnLane: reports.reduce((n, r) => n + r.networkUtilitySitesOnLane, 0),
    sitesByState: states,
  };
}

// Phase 2b (#56-#64): scene rule anchors, the contested set and crossings.
export const CONTESTED_MAX_DIFF_ROW = 0.15;
export const CONTESTED_FLOOR_MIN_ROW = 8;
export const CONTESTED_FLOOR_START_ROW = 12;
// The sweep allows a few maps over the walk-difference row: pylons, pipes and scene props placed after
// the pick block a landmark's walk. None may pass this ceiling; presets get no allowance.
export const SWEEP_CONTESTED_DIFF_CEILING = 0.16;
export const SWEEP_CONTESTED_DIFF_OVER_MAX = 6;
// Two presets cannot hold the contested set 8 tiles apart: in the band, bridge decks, crystal fields,
// asphalt and relay keep-outs leave too few sites (the relaxed site rule keeps 195 of 682 band tiles
// on bridgehead and 53 of 439 on shattered_causeway at 1337). They are held to the gap they reach,
// and their recorded floor is that gap rounded down. shattered_causeway plays seed 2746, the largest
// gap (5.66) of 120 seeds scanned; none reaches 8.
export const CONTESTED_GAP_EXCEPTIONS: Record<string, { minGap: number; floor: number }> = {
  bridgehead: { minGap: 5.5, floor: 5 },
  shattered_causeway: { minGap: 5.5, floor: 5 },
};

/**
 * Phase 2b rows on one map. `cutCrossings` asserts that no single bridge, viaduct, choke or tunnel
 * cuts two spawns apart on the walk grid; the presets hold it, the sweep only reports it (island maps
 * can have one bridge as the only way across).
 */
export function assertPhase2bRows(
  key: string,
  report: MapAuditReport,
  { cutCrossings = true, maxDiff = CONTESTED_MAX_DIFF_ROW } = {}
): void {
  const f = report.anchorFairness;
  assert.equal(f.substationCount, report.spawnCount, `${key}: expected one substation per player (#56)`);
  assert.equal(f.watchPostCount, report.spawnCount, `${key}: expected one watch post per player (#56)`);
  assert.equal(f.fortifiedRuinCount, 2, `${key}: expected two fortified ruins (#57), got ${f.fortifiedRuinCount}`);
  assert.ok(
    f.newRuleAnchorsCount <= f.newRuleAnchorsCap,
    `${key}: expected at most ${f.newRuleAnchorsCap} new rule anchors, got ${f.newRuleAnchorsCount}`
  );
  assert.ok(
    f.maxContestedSetDiffRatio <= maxDiff,
    `${key}: expected every relay, ruin and unique landmark within ${maxDiff} walk difference (#64), got ${f.maxContestedSetDiffRatio}`
  );
  const exception = CONTESTED_GAP_EXCEPTIONS[key];
  if (exception) {
    assert.equal(
      f.contestedAnchorFloor,
      exception.floor,
      `${key}: expected the recorded contested floor ${exception.floor} (#64), got ${f.contestedAnchorFloor}`
    );
    assert.ok(
      f.contestedSetMinPairGap >= exception.minGap,
      `${key}: expected the closest contested pair at least ${exception.minGap} tiles apart (#64), got ${f.contestedSetMinPairGap}`
    );
  } else {
    assert.ok(
      f.contestedAnchorFloor >= CONTESTED_FLOOR_MIN_ROW && f.contestedAnchorFloor <= CONTESTED_FLOOR_START_ROW,
      `${key}: expected a contested spacing floor of 8-12 tiles (#64), got ${f.contestedAnchorFloor}`
    );
  }
  assert.ok(
    f.contestedSetMinPairGap >= f.contestedAnchorFloor,
    `${key}: expected the closest contested pair at least ${f.contestedAnchorFloor} tiles apart (#64), got ${f.contestedSetMinPairGap}`
  );
  assert.equal(
    report.crossingsNamedByNoLink,
    0,
    `${key}: expected every bridge, viaduct and tunnel named by a link crossing (#59), got ${report.crossingsNamedByNoLink}`
  );
  if (cutCrossings) {
    assert.equal(
      report.cutCrossingsDisconnectingSpawnsCount,
      0,
      `${key}: expected no crossing that cuts two spawns apart (#64), got ${report.cutCrossingsDisconnectingSpawns.join(', ')}`
    );
  }
}

export function summarizePhase2b(label: string, reports: MapAuditReport[]) {
  const range = (fn: (r: MapAuditReport) => number): string =>
    `${Math.min(...reports.map(fn))}..${Math.max(...reports.map(fn))}`;
  const floors: Record<number, number> = {};
  for (const r of reports)
    floors[r.anchorFairness.contestedAnchorFloor] = (floors[r.anchorFairness.contestedAnchorFloor] || 0) + 1;
  return {
    label,
    contestedFloors: floors,
    contestedSetMinPairGap: range((r) => r.anchorFairness.contestedSetMinPairGap),
    maxContestedSetDiffRatio: Math.max(...reports.map((r) => r.anchorFairness.maxContestedSetDiffRatio)),
    newRuleAnchors: range((r) => r.anchorFairness.newRuleAnchorsCount),
    unreachableAnchors: reports.reduce((n, r) => n + r.anchorFairness.unreachableAnchorsCount, 0),
    cutCrossingsDisconnectingSpawns: reports.flatMap((r) =>
      r.cutCrossingsDisconnectingSpawns.map((id) => `${r.mapId}:${id}`)
    ),
  };
}

// Phase 3 (#19): the share of district props that are passable kerb accents, not buildings. Each
// preset's ceiling is its measured share with the kept-clear paths fixed plus 0.02, rounded up to the
// hundredth; the sweep holds every map under one ceiling. A rise means kept-clear lanes are turning
// district buildings into accents again (before the fix the share was about 0.42).
export const DISTRICT_KERB_ACCENT_SHARE_CEILING: Record<string, number> = {
  rustbasin: 0.08,
  bridgehead: 0.06,
  caldera: 0.08,
  triad_foundry: 0.1,
  hex_crossing: 0.09,
  slag_delta: 0.05,
  quadrant_megaplex: 0.13,
  fourway_overpass: 0.13,
  vitrix_basin: 0.08,
  pentad_concourse: 0.1,
  pentagon_caldera: 0.06,
  fivefold_estuary: 0.09,
  six_sector_ring: 0.08,
  spire_citadel_hex: 0.09,
  grand_causeway: 0.11,
  orbital_graveyard: 0.1,
  maglev_ringline: 0.09,
  pentad_ringline: 0.08,
  shattered_causeway: 0.11,
  resonator_spire: 0.07,
  blackout_megaplex: 0.1,
  sunken_harbor: 0.06,
  terrace_mesa: 0.05,
  neon_undercity: 0.09,
  nomad_badlands: 0.09,
  canyon_pentad: 0.07,
  helios_commons: 0.26,
};
export const SWEEP_DISTRICT_KERB_ACCENT_SHARE_CEILING = 0.19;

export function assertPhase3Rows(
  key: string,
  report: MapAuditReport,
  { ceiling = DISTRICT_KERB_ACCENT_SHARE_CEILING[key] }: { ceiling?: number } = {}
): void {
  assert.ok(ceiling !== undefined, `${key}: has a kerb-accent share ceiling (#19)`);
  assert.equal(report.capOneKitsOverCap, 0, `${key}: a kit with maxCount 1 placed a second site (#55)`);
  assert.ok(
    report.districtKerbAccentShare <= ceiling,
    `${key}: kerb accents are ${report.districtKerbAccentShare} of district props, above its ceiling ${ceiling} (#19)`
  );
}

// Phase 5 (#100): the sign list the atlas paints (one entry per prop face) tells the truth. Every
// destination names a place the intact roads reach, at the road distance within a tile; every
// ROAD CLOSED board stands at a severed link; every hazard has a board that names it; and each map
// has destination signs.
export function assertPhase5Rows(key: string, report: MapAuditReport): void {
  const st = report.signTruth;
  assert.ok(st.destinationSignsCount > 0, `${key}: no destination signs (#100)`);
  assert.equal(st.unreachableOrMissingDestinationCount, 0, `${key}: ${st.violations.slice(0, 3).join('; ')}`);
  assert.equal(st.distanceMismatchCount, 0, `${key}: ${st.violations.slice(0, 3).join('; ')}`);
  assert.ok(st.maxDistanceErrorTiles <= 1, `${key}: a sign distance is ${st.maxDistanceErrorTiles} tiles off`);
  assert.equal(st.closedRoadViolationCount, 0, `${key}: ${st.violations.slice(0, 3).join('; ')}`);
  assert.equal(
    st.hazardsMissingWarningSignCount,
    0,
    `${key}: ${st.hazardsMissingWarningSignCount} of ${st.hazardsTotal} hazards have no board (#100)`
  );
  assert.equal(st.passed, true, `${key}: sign truth failed`);
}

// ---------------------------------------------------------------------------
// 200-seed sweep shards. Shard i checks PROCEDURAL_SWEEP_200[SWEEP_SHARDS[i].start .. end - 1].
// The #55 shortfall allowance is restated per shard: each shard allows at most `shortMapsMax` maps
// under the #55 minimum, and the allowances add up to SWEEP_SHORT_MAPS_MAX, so the 200-seed total
// stays within it. The sparse-map allowance is split the same way: `sparseMapsMax` per shard, adding
// up to SWEEP_SPARSE_MAPS_MAX, and so is the Phase 2b walk-difference allowance: `diffOverMax` per
// shard, adding up to SWEEP_CONTESTED_DIFF_OVER_MAX. tests/mapAudit.test.ts checks the sums and that the
// shards cover every index exactly once.
// ---------------------------------------------------------------------------
export const SWEEP_SHARDS: SweepShardConfig[] = [
  {
    file: 'mapAuditSweep1.test.ts',
    start: 0,
    end: 50,
    shortMapsMax: 2,
    sparseMapsMax: 0,
    diffOverMax: 1,
    startViewShareMin: 0.919,
  },
  {
    file: 'mapAuditSweep2.test.ts',
    start: 50,
    end: 100,
    shortMapsMax: 0,
    sparseMapsMax: 0,
    diffOverMax: 2,
    startViewShareMin: 0.947,
  },
  {
    file: 'mapAuditSweep3.test.ts',
    start: 100,
    end: 150,
    shortMapsMax: 2,
    sparseMapsMax: 1,
    diffOverMax: 1,
    startViewShareMin: 0.962,
  },
  {
    file: 'mapAuditSweep4.test.ts',
    start: 150,
    end: 200,
    shortMapsMax: 1,
    sparseMapsMax: 0,
    diffOverMax: 2,
    startViewShareMin: 0.979,
  },
];

/** Shared deterministic-generation checks for mode map suites. */
export function assertDeterministicMapCore(a: GeneratedMap, b: GeneratedMap): void {
  expect(a.spawns).toEqual(b.spawns);
  expect(a.heights).toEqual(b.heights);
  expect(a.biomes).toEqual(b.biomes);
  expect(a.salvageNodes.length).toBe(b.salvageNodes.length);
  expect(a.coverFields?.length).toBe(b.coverFields?.length);
}

/** Shared core mapAudit assertions for mode-specific curated map suites (gauntlet, siege, survival). */
export function assertModeCoreMapAudit(
  key: string,
  map: GeneratedMap,
  report: MapAuditReport,
  expectedSpawns: number,
  { checkContestedAndCover = true }: { checkContestedAndCover?: boolean } = {}
): void {
  expect(report.walkableConnectedSpawns, `${key} walkable spawns`).toBe(expectedSpawns);
  expect(report.roadEndsNotAtPlace, `${key} roadEndsNotAtPlace`).toBe(0);
  expect(report.orphanAsphaltFragments, `${key} orphanAsphaltFragments`).toBe(0);
  expect(report.asphaltOnWaterNoStructure, `${key} asphaltOnWaterNoStructure`).toBe(0);
  assertPhase1Rows(key, report);
  assertPhase2aRows(key, report, { lowerBounds: true });
  if (checkContestedAndCover) {
    assertPhase2bRows(key, report, { cutCrossings: true, maxDiff: 1.5 });
    expect(report.anchorFairness.unreachableAnchorsCount, `${key} unreachableAnchors`).toBe(0);
    assertCoverRows(key, map, report, true);
  }
  assertPhase3Rows(key, report, { ceiling: SWEEP_DISTRICT_KERB_ACCENT_SHARE_CEILING });
  assertPhase5Rows(key, report);
}

/**
 * Run `check` on every map and collect each map's failure, then fail once with all of them, so one
 * failing map cannot hide another.
 */
export function assertEveryMap<T>(label: string, entries: T[], check: (entry: T) => void): void {
  const failures: string[] = [];
  for (const entry of entries) {
    try {
      check(entry);
    } catch (err) {
      failures.push(err instanceof Error ? err.message : String(err));
    }
  }
  assert.equal(failures.length, 0, `${label}: ${failures.length} failing:\n${failures.join('\n')}`);
}

interface SweepShardEntry {
  key: string;
  cfg: ProceduralSweepConfig;
  report: MapAuditReport;
}

/** Generate and audit one shard's slice of the 200-seed sweep, once per file. */
function collectShard(shard: SweepShardConfig): SweepShardEntry[] {
  return PROCEDURAL_SWEEP_200.slice(shard.start, shard.end).map((cfg) => ({
    key: sweepKey(cfg),
    cfg,
    report: auditMap(generateMap('procedural', cfg.seed, cfg)),
  }));
}

/** Register the Phase 1, 2a, 2b, 3 and 5 sweep tests for shard `index` of SWEEP_SHARDS. */
export function runSweepShard(index: number): void {
  const shard = SWEEP_SHARDS[index];
  const label = `procedural-200[${shard.start}-${shard.end - 1}]`;
  let maps: SweepShardEntry[] | null = null;
  const getMaps = (): SweepShardEntry[] => (maps ??= collectShard(shard));

  test(`Phase 1 Map Audit: 200-seed procedural sweep ${label} enforces the infrastructure checks and paved connectivity (#46)`, () => {
    const all = getMaps();
    assert.equal(all.length, shard.end - shard.start);
    assertEveryMap(label, all, ({ key, report }) => assertPhase1Rows(key, report));
    const summary = summarizeReports(
      label,
      all.map((s) => s.report)
    );
    console.info('[mapAudit] Phase 1 Procedural Sweep Summary:', JSON.stringify(summary));
  });

  test(`Phase 2a Map Audit: 200-seed procedural sweep ${label} enforces the scene kit rows (#55)`, () => {
    const all = getMaps();
    assertEveryMap(label, all, ({ key, report }) => assertPhase2aRows(key, report, { lowerBounds: false }));
    const named = all.filter(({ key }) => SWEEP_SHORT_REGRESSIONS[key]);
    assertEveryMap(label, named, ({ key, report }) => {
      const held = SWEEP_SHORT_REGRESSIONS[key];
      assert.ok(!meetsScenicMinimum(report), `${key} meets the #55 minimum now; take it off SWEEP_SHORT_REGRESSIONS`);
      assert.ok(
        report.scenicScenesCount >= held.sites && report.scenicKitsCount >= held.kits,
        `${key}: ${report.scenicScenesCount} sites and ${report.scenicKitsCount} kits, below the held ${held.sites} and ${held.kits} (master ${held.master})`
      );
    });
    const short = all.filter(({ key, report }) => !meetsScenicMinimum(report) && !SWEEP_SHORT_REGRESSIONS[key]);
    const shortText = short.map(
      ({ key, report }) => `${key} (${report.scenicScenesCount} sites, ${report.scenicKitsCount} kits)`
    );
    assert.ok(
      short.length <= shard.shortMapsMax,
      `${label}: more than ${shard.shortMapsMax} maps under the #55 minimum: ${shortText.join(', ')}`
    );
    const sparse = short.filter(
      ({ report }) =>
        report.scenicScenesCount < SWEEP_SHORT_SITES_FLOOR || report.scenicKitsCount < SWEEP_SHORT_KITS_FLOOR
    );
    assert.ok(
      sparse.length <= shard.sparseMapsMax,
      `${label}: more than ${shard.sparseMapsMax} maps below the short-map floor: ${sparse.map((s) => s.key).join(', ')}`
    );
    assertEveryMap(label, short, ({ key, cfg, report }) => {
      const nonIslandFloor = SWEEP_SHORT_NON_ISLAND_SITES_FLOOR[key];
      if (nonIslandFloor === undefined) {
        assert.equal(cfg.waterLevel, 'islands', `${key}: only island maps may fall short of the #55 minimum`);
      } else {
        assert.ok(
          report.scenicScenesCount >= nonIslandFloor,
          `${key}: ${report.scenicScenesCount} sites is below its named floor of ${nonIslandFloor}`
        );
      }
      const kitsFloor = SWEEP_SPARSE_KITS_FLOOR_BY_KEY[key] ?? SWEEP_SPARSE_KITS_FLOOR;
      assert.ok(
        report.scenicScenesCount >= SWEEP_SPARSE_SITES_FLOOR && report.scenicKitsCount >= kitsFloor,
        `${key}: ${report.scenicScenesCount} sites and ${report.scenicKitsCount} kits is below the sparse-map floor`
      );
    });
    if (short.length > 0) console.info('[mapAudit] Phase 2a maps under the #55 minimum:', shortText.join(', '));
    console.info(
      '[mapAudit] Phase 2a Procedural Sweep Summary:',
      JSON.stringify(
        summarizePhase2a(
          label,
          all.map((s) => s.report)
        )
      )
    );
  });

  test(`Phase 3 Map Audit: 200-seed procedural sweep ${label} holds the start-view share (#81) and the kerb-accent share (#19)`, () => {
    const all = getMaps();
    assertEveryMap(label, all, ({ key, report }) =>
      assertPhase3Rows(key, report, { ceiling: SWEEP_DISTRICT_KERB_ACCENT_SHARE_CEILING })
    );
    const maxAccentShare = Math.max(...all.map(({ report }) => report.districtKerbAccentShare));
    console.info(`[mapAudit] Phase 3 kerb-accent share: ${label} max ${maxAccentShare}`);
    // Phase 3 (#81): the share of spawns whose start frame shows a lit scene's skyline sign is held at
    // the shard's measured floor; a procedural map places nothing where no site fits the frame.
    const spawnTotal = all.reduce((n, { report }) => n + report.spawnCount, 0);
    const startViewFilled = all.reduce((n, { report }) => n + report.startViewSpawnsFilled, 0);
    const startViewShare = Math.round((startViewFilled / Math.max(1, spawnTotal)) * 1000) / 1000;
    console.info(`[mapAudit] Phase 3 start view: ${label} ${startViewFilled}/${spawnTotal} spawns (${startViewShare})`);
    assert.ok(
      startViewShare >= shard.startViewShareMin,
      `${label}: start-view share ${startViewShare} fell below its floor ${shard.startViewShareMin} (#81)`
    );
  });

  test(`Phase 5 Map Audit: 200-seed procedural sweep ${label} holds the sign-truth rows (#100)`, () => {
    const all = getMaps();
    assertEveryMap(label, all, ({ key, report }) => assertPhase5Rows(key, report));
    const hazards = all.reduce((n, { report }) => n + report.signTruth.hazardsTotal, 0);
    const destinations = all.reduce((n, { report }) => n + report.signTruth.destinationSignsCount, 0);
    console.info(
      `[mapAudit] Phase 5 sign truth: ${label} ${destinations} destination signs, ${hazards} hazards boarded`
    );
  });

  test(`Phase 2b Map Audit: 200-seed procedural sweep ${label} enforces the scene rule rows (#56-#64)`, () => {
    const all = getMaps();
    assertEveryMap(label, all, ({ key, report }) =>
      assertPhase2bRows(key, report, {
        cutCrossings: false,
        maxDiff: SWEEP_CONTESTED_DIFF_CEILING,
      })
    );
    const over = all.filter(({ report }) => report.anchorFairness.maxContestedSetDiffRatio > CONTESTED_MAX_DIFF_ROW);
    const overText = over.map(({ key, report }) => `${key} (${report.anchorFairness.maxContestedSetDiffRatio})`);
    assert.ok(
      over.length <= shard.diffOverMax,
      `${label}: more than ${shard.diffOverMax} maps over the ${CONTESTED_MAX_DIFF_ROW} walk difference: ${overText.join(', ')}`
    );
    if (over.length > 0) console.info('[mapAudit] Phase 2b maps over the walk difference:', overText.join(', '));
    const summary = summarizePhase2b(
      label,
      all.map((s) => ({ ...s.report, mapId: s.key }))
    );
    console.info('[mapAudit] Phase 2b Procedural Sweep Summary:', JSON.stringify(summary));
  });
}
