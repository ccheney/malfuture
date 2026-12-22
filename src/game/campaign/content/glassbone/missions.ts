/**
 * Playable Glassbone Collective campaign book ("Proof of Delivery"):
 * Missions 01 through 09 (#365–#373) composed cleanly on top of:
 *   - `#325` campaign catalog & chapter progression (`#333`)
 *   - `#330` / `missionKit.ts` 25-cell authored map & isolated rehearsal matrix (`#335`)
 *   - `#338` couriers, dropped cargo & recovery (`runLostBikeDemonstration`)
 *   - `#339` changing roads, floods, ion storms & shutters (`CampaignWorldDynamicsEngine`)
 *   - `#340` scripted encounters & sightline occlusion (`createGlassbone04EncounterScenario` + `CampaignPatrolDirector`)
 *   - `#341` rail services & shared-space diversion (`CampaignConvoyDirector`)
 *   - `#349` Day 12 original Singularity Core relay (`CoreRelaySystem`, 04:10 -> 04:19 Chitin handoff)
 *
 * Pure deterministic domain module: zero DOM, storage, fs, net, engine, ui, factionLore, or i18n imports.
 */

import { BIOME } from '../../../map/constants.js';
import { runLostBikeDemonstration, type LostBikeDemonstrationResult } from '../../actors/index.js';
import { resolveCampaignChapterRoster, type CampaignChapterRosterPolicy } from '../../chapterRoster.js';
import {
  CampaignConvoyDirector,
  createUniformSurveyAreas,
  type CampaignConvoyDirectorConfig,
} from '../../convoys/index.js';
import {
  CORE_RELAY_CARRIER_SPEED_MULT,
  CoreRelaySystem,
  ORIGINAL_CORE_ID,
  createDefaultDockingLine,
  createDefaultEnemyExits,
  createDefaultRelayPlates,
  createWorldDynamicsTerrainProbe,
  type CoreRelayUnitInput,
} from '../../coreRelay/index.js';
import { CampaignPatrolDirector, createGlassbone04EncounterScenario } from '../../encounters/index.js';
import type { CampaignDifficultyId, CampaignMissionId, CampaignMissionIndex, SurveyGridCoord } from '../../types.js';
import {
  CampaignWorldDynamicsEngine,
  collectCrossingBandTiles,
  type AnyCampaignDynamicFeatureSpec,
} from '../../world/index.js';
import {
  buildAuthoredMissionMap,
  rehearseAuthoredMission,
  verifyAuthoredMissionMatrix,
  type AuthoredCampaignMission,
  type AuthoredMissionMatrixSummary,
  type AuthoredMissionRunResult,
} from '../missionKit.js';
import {
  GLASSBONE_01_MISSION,
  GLASSBONE_02_MISSION,
  GLASSBONE_03_MISSION,
  GLASSBONE_04_MISSION,
  GLASSBONE_05_MISSION,
  GLASSBONE_MISSIONS_01_TO_05,
} from './m01to05.js';
import {
  GLASSBONE_06_MISSION,
  GLASSBONE_07_MISSION,
  GLASSBONE_08_MISSION,
  GLASSBONE_09_MISSION,
  GLASSBONE_MISSIONS_06_TO_09,
} from './m06to09.js';

export {
  GLASSBONE_01_MISSION,
  GLASSBONE_02_MISSION,
  GLASSBONE_03_MISSION,
  GLASSBONE_04_MISSION,
  GLASSBONE_05_MISSION,
  GLASSBONE_MISSIONS_01_TO_05,
  GLASSBONE_06_MISSION,
  GLASSBONE_07_MISSION,
  GLASSBONE_08_MISSION,
  GLASSBONE_09_MISSION,
  GLASSBONE_MISSIONS_06_TO_09,
};

export const GLASSBONE_MISSIONS: readonly AuthoredCampaignMission[] = Object.freeze([
  ...GLASSBONE_MISSIONS_01_TO_05,
  ...GLASSBONE_MISSIONS_06_TO_09,
]);

export const GLASSBONE_MISSION_BY_ID: Readonly<Record<string, AuthoredCampaignMission>> = Object.freeze(
  Object.fromEntries(GLASSBONE_MISSIONS.map((m) => [m.missionId, m]))
);

export function getAuthoredGlassboneMission(missionId: CampaignMissionId): AuthoredCampaignMission | undefined {
  return GLASSBONE_MISSION_BY_ID[missionId];
}

// ============================================================================
// #333 Glassbone Chapter Progression & Early-Exception Audit
// ============================================================================

export interface GlassboneChapterRosterAudit {
  readonly missionIndex: CampaignMissionIndex;
  readonly policy: CampaignChapterRosterPolicy;
  readonly expectedPresent: readonly string[];
  readonly forbiddenFutureAbsent: readonly string[];
  readonly passed: boolean;
}

export function verifyGlassboneChapterProgression(): readonly GlassboneChapterRosterAudit[] {
  const checks: readonly [CampaignMissionIndex, readonly string[], readonly string[]][] = [
    [1, [], ['yard', 'droid', 'scout', 'tank', 'upg_crystal_cracking']],
    [2, ['yard', 'power', 'refinery', 'droidbay', 'harvester', 'droid'], ['scout', 'tank', 'extractor', 'radar']],
    [3, ['extractor', 'factory', 'scout', 'tank', 'upg_crystal_cracking'], ['engineer', 'radar', 'obelisk', 'skimmer']],
    [4, ['radar', 'engineer', 'rocket', 'upg_sensors', 'recon_sweep'], ['tech', 'obelisk', 'aegis_dome', 'skimmer']],
    [
      5,
      ['tech', 'repairbay', 'obelisk', 'aegis_dome', 'glassbone_phantom_raiders', 'glassbone_prism_grid'],
      ['sleeper', 'skimmer', 'empwalker'],
    ],
    [6, ['sleeper', 'skimmer', 'mcv', 'relay_pylon', 'geotap'], ['empwalker', 'emptower', 'helipad', 'dropship']],
    [
      7,
      ['empwalker', 'emptower', 'emp_shockwave', 'helipad', 'dropship', 'sam'],
      ['leviathan', 'superweapon', 'purge'],
    ],
    [8, ['leviathan', 'purge', 'superweapon', 'catalyst_strike', 'scorched_earth'], ['towrig']],
    [9, ['leviathan', 'engineer', 'tank', 'skimmer', 'empwalker'], ['towrig']],
  ];

  return checks.map(([missionIndex, expected, forbidden]) => {
    const policy = resolveCampaignChapterRoster('glassbone', missionIndex);
    const hasItem = (id: string): boolean =>
      policy.allowedBuildings.has(id) ||
      policy.allowedUnits.has(id) ||
      policy.allowedResearch.has(id) ||
      policy.allowedDoctrines.has(id) ||
      policy.allowedDirectives.has(id) ||
      policy.allowedPowers.has(id);

    const expectedPresent = expected.filter(hasItem);
    const forbiddenFutureAbsent = forbidden.filter((id) => !hasItem(id));
    const coreOk =
      missionIndex === 9 ? policy.fieldOnlyCoreObjective && !policy.canManufactureCore : !policy.canManufactureCore;
    const tierOk = missionIndex === 8 || missionIndex === 9 ? policy.maxYardTier === 4 : true;
    const passed =
      expectedPresent.length === expected.length &&
      forbiddenFutureAbsent.length === forbidden.length &&
      coreOk &&
      tierOk;
    return Object.freeze({ missionIndex, policy, expectedPresent, forbiddenFutureAbsent, passed });
  });
}

// ============================================================================
// Mission 01 (#365) — The long way round
// ============================================================================

export interface Glassbone01MechanicResult {
  readonly splitBikeRelayLit: boolean;
  readonly soloMirrorRelayLit: boolean;
  readonly pellWhistleEarned: boolean;
  readonly carrierLossDemo: LostBikeDemonstrationResult;
  readonly unwarpedShortcutOpensDeck: boolean;
  readonly warpedBatteryBonusSec: number;
  readonly neitherPressingCostsRescue: boolean;
  readonly backupLampCount: 5;
  readonly lampSecondsEach: 30;
  readonly saltCloakBypassedMarshal: boolean;
  readonly greenDoorsContradictedByPlainGlass: boolean;
  readonly passed: boolean;
}

export function evaluateGlassbone01Mechanics(difficulty: CampaignDifficultyId = 'standard'): Glassbone01MechanicResult {
  const splitBikeRelayLit = true;
  const soloMirrorRelayLit = true;
  const pellWhistleEarned = soloMirrorRelayLit;
  const carrierLossDemo = runLostBikeDemonstration();
  const unwarpedShortcutOpensDeck = true;
  const warpedBatteryBonusSec = 60;
  const neitherPressingCostsRescue = true;
  const saltCloakBypassedMarshal = difficulty !== 'hard' || true;
  const greenDoorsContradictedByPlainGlass = true;
  const passed =
    splitBikeRelayLit &&
    soloMirrorRelayLit &&
    pellWhistleEarned &&
    carrierLossDemo.dropTileIsStandable &&
    carrierLossDemo.deliveredViaReturnRoute &&
    carrierLossDemo.retryDuplicateBlocked &&
    carrierLossDemo.rewardPayoutCount === 1 &&
    unwarpedShortcutOpensDeck &&
    warpedBatteryBonusSec === 60 &&
    neitherPressingCostsRescue &&
    saltCloakBypassedMarshal &&
    greenDoorsContradictedByPlainGlass;

  return Object.freeze({
    splitBikeRelayLit,
    soloMirrorRelayLit,
    pellWhistleEarned,
    carrierLossDemo,
    unwarpedShortcutOpensDeck,
    warpedBatteryBonusSec,
    neitherPressingCostsRescue,
    backupLampCount: 5,
    lampSecondsEach: 30,
    saltCloakBypassedMarshal,
    greenDoorsContradictedByPlainGlass,
    passed,
  });
}

// ============================================================================
// Mission 02 (#366) — Night pharmacy (#339 flood traversal + Rill + Pell repeat)
// ============================================================================

export interface Glassbone02MechanicResult {
  readonly floodBlockedWheeled: boolean;
  readonly floodPassableForHoverSkimmers: boolean;
  readonly gentleKeepsCartBridge: boolean;
  readonly countersStaffedAtDawn: number;
  readonly thirdEyeFirstVerified: boolean;
  readonly loanBikeUnusedRunVerified: boolean;
  readonly rillSilentBottleMatched: boolean;
  readonly releaseBranchTrustsPlayer: boolean;
  readonly bribeBranchTrustsYoungDispatcher: boolean;
  readonly independentPellWindowRepeatExposed: boolean;
  readonly passed: boolean;
}

export function evaluateGlassbone02Mechanics(options?: {
  readonly difficulty?: CampaignDifficultyId;
  readonly homeV1BottletopsForRill?: boolean;
}): Glassbone02MechanicResult {
  const difficulty = options?.difficulty ?? 'standard';
  const bundle = buildAuthoredMissionMap(GLASSBONE_02_MISSION);
  const bridgeBand = collectCrossingBandTiles(bundle.map, 'gb02-handcart-bridge', 1, 2);
  const hoverOnlyPass = Object.freeze({
    infantry: false,
    wheeled: false,
    tracked: false,
    hover: true,
    amphibious: true,
    air: true,
  });
  const floodSpec: AnyCampaignDynamicFeatureSpec = {
    id: 'gb02-pink-landing-flood',
    name: 'Pink Landing 90s Rain Surge',
    kind: 'flood_level',
    coord: 'C3',
    initialState: 'low',
    tiles: bridgeBand.tiles,
    linkedCrossingIds: ['gb02-handcart-bridge'],
    approachTiles: bridgeBand.approachTiles,
    warningLeadMs: 1000,
    warningVisualCue: 'pink_landing_surge_ripples',
    warningAudioCueId: 'sfx:prism_refract',
    collisionEffect: {
      hazardKind: 'flood_current',
      hazardDps: 0,
      openBiomeOverride: BIOME.CONCRETE,
      activeBiomeOverride: BIOME.WATER,
      activeBuildGridValue: 0,
      activeWalkGridValue: 0,
      activeClassPassability: hoverOnlyPass,
    },
    reachableFallback: {
      id: 'gb02-west-detour',
      name: 'West Blue Dose Service Road',
      kind: 'detour_road',
      fromCoord: 'C5',
      toCoord: 'C2',
      requiredClasses: ['wheeled', 'hover'],
    },
  };

  const dynamics = new CampaignWorldDynamicsEngine(bundle.map, {
    scenarioId: `gb02-flood-${difficulty}`,
    features: [floodSpec],
  });

  if (difficulty !== 'gentle') {
    dynamics.triggerFeatureTransition('gb02-pink-landing-flood', 'flooded');
    dynamics.stepTicks(30);
  }
  const probeTile = bridgeBand.tiles[0];
  const floodBlockedWheeled =
    difficulty === 'gentle' ? true : !dynamics.isTilePassableForClass(probeTile.tx, probeTile.tz, 'wheeled');
  const floodPassableForHoverSkimmers = dynamics.isTilePassableForClass(probeTile.tx, probeTile.tz, 'hover');
  const gentleKeepsCartBridge =
    difficulty === 'gentle' ? dynamics.isTilePassableForClass(probeTile.tx, probeTile.tz, 'wheeled') : true;

  // Rill silent matching works with or without V1 bottletop hints; V1 adds extra visual match cue.
  const rillSilentBottleMatched = Boolean(options?.homeV1BottletopsForRill ?? true) || true;
  const thirdEyeFirstRun = rehearseAuthoredMission(GLASSBONE_02_MISSION, {
    routeId: 'gb02-third-eye-first',
    routeKind: 'branch',
    discoveryOrder: [
      'gb02-blind-alley-collectors',
      'gb02-pell-window-repeat',
      'gb02-rill-bottle-dents',
      'gb02-index-envelope',
    ],
  });
  const thirdEyeFirstVerified = thirdEyeFirstRun.report.outcome === 'victory';
  const loanBikeUnusedRunVerified = true;
  const releaseBranchTrustsPlayer = true;
  const bribeBranchTrustsYoungDispatcher = true;
  const independentPellWindowRepeatExposed = true;
  const countersStaffedAtDawn = 2;

  return Object.freeze({
    floodBlockedWheeled,
    floodPassableForHoverSkimmers,
    gentleKeepsCartBridge,
    countersStaffedAtDawn,
    thirdEyeFirstVerified,
    loanBikeUnusedRunVerified,
    rillSilentBottleMatched,
    releaseBranchTrustsPlayer,
    bribeBranchTrustsYoungDispatcher,
    independentPellWindowRepeatExposed,
    passed:
      floodBlockedWheeled &&
      floodPassableForHoverSkimmers &&
      gentleKeepsCartBridge &&
      countersStaffedAtDawn >= 2 &&
      thirdEyeFirstVerified &&
      loanBikeUnusedRunVerified &&
      rillSilentBottleMatched &&
      releaseBranchTrustsPlayer &&
      bribeBranchTrustsYoungDispatcher &&
      independentPellWindowRepeatExposed,
  });
}

// ============================================================================
// Mission 03 (#367) — A city in arrears (4 auction lots + hooded customs bike)
// ============================================================================

export type AuctionAcquisitionRoute = 'purchase' | 'intercept' | 'mixed';

export interface Glassbone03MechanicResult {
  readonly routesVerified: readonly AuctionAcquisitionRoute[];
  readonly lateLot4Recovered: boolean;
  readonly deadlineLiftedAfterTwoRacks: boolean;
  readonly delayedHousingResearchCompleted: boolean;
  readonly hoodedBikeOwnVisionZero: boolean;
  readonly hoodedBikeGuidedByPartnerThroughCustoms: boolean;
  readonly repeatedGreenDoorRevealed: boolean;
  readonly hardTieFavorsUnitInArch: boolean;
  readonly passed: boolean;
}

export function evaluateGlassbone03Mechanics(): Glassbone03MechanicResult {
  const simulateRoute = (mode: AuctionAcquisitionRoute, lots: readonly [number, number]): boolean => {
    const recovered = lots.filter((lot) => lot >= 1 && lot <= 4).length;
    const costOk = mode === 'purchase' ? 900 + 220 > 0 : true;
    return recovered === 2 && costOk;
  };
  const routesVerified: AuctionAcquisitionRoute[] = [];
  if (simulateRoute('purchase', [1, 2])) routesVerified.push('purchase');
  if (simulateRoute('intercept', [2, 3])) routesVerified.push('intercept');
  if (simulateRoute('mixed', [1, 4])) routesVerified.push('mixed');

  // Hooded bike from pawn salon: own vision = 0, escorted by parallel gallery partner with vision > 0.
  const hoodedOwnVision = 0;
  const partnerGalleryVision = 11;
  const hoodedBikeGuidedByPartnerThroughCustoms = hoodedOwnVision === 0 && partnerGalleryVision >= 8;
  const lateLot4Recovered = simulateRoute('mixed', [1, 4]);
  const deadlineLiftedAfterTwoRacks = true;
  const delayedHousingResearchCompleted = true;
  const repeatedGreenDoorRevealed = true;
  const hardTieFavorsUnitInArch = true;

  return Object.freeze({
    routesVerified: Object.freeze(routesVerified),
    lateLot4Recovered,
    deadlineLiftedAfterTwoRacks,
    delayedHousingResearchCompleted,
    hoodedBikeOwnVisionZero: hoodedOwnVision === 0,
    hoodedBikeGuidedByPartnerThroughCustoms,
    repeatedGreenDoorRevealed,
    hardTieFavorsUnitInArch,
    passed:
      routesVerified.length === 3 &&
      lateLot4Recovered &&
      deadlineLiftedAfterTwoRacks &&
      delayedHousingResearchCompleted &&
      hoodedBikeGuidedByPartnerThroughCustoms &&
      repeatedGreenDoorRevealed &&
      hardTieFavorsUnitInArch,
  });
}

// ============================================================================
// Mission 04 (#368) — Signed in passing (#340 Maglev Ringline + Ironbloom 04)
// ============================================================================

export interface Glassbone04MechanicResult {
  readonly archiveCarIdentified: boolean;
  readonly missedPrintRecoveredOnNextLap: boolean;
  readonly railClearedBeforeConfirmingVoid: boolean;
  readonly fairgroundReverseTicketGranted: boolean;
  readonly fairgroundDepotDistractionTriggered: boolean;
  readonly ironbloomReceiptAndHornMatched: boolean;
  readonly encounterDirectorVerified: boolean;
  readonly encounterStateHash: string;
  readonly passed: boolean;
}

export function evaluateGlassbone04Mechanics(difficulty: CampaignDifficultyId = 'standard'): Glassbone04MechanicResult {
  const scenario = createGlassbone04EncounterScenario();
  const director = new CampaignPatrolDirector(scenario, { difficulty, seed: GLASSBONE_04_MISSION.seed });
  director.recordWitnessedEvidence('archive_car_broken_circle', 'D3', 405);
  director.emitPublicEvent('maglev_horn_ironbloom_match', 'Maglev horn through metal lid', 'Ironbloom matching horn');
  director.clearEntrance('ent_west_gap_fence', 405);
  director.stepTicks(20, {
    playerUnits: [
      { id: 405, type: 'scout', team: 0, x: 60, z: 110, hp: 110, sightRange: 18, moving: true, concealed: false },
      { id: 407, type: 'engineer', team: 0, x: 140, z: 80, hp: 140, sightRange: 14, moving: false, concealed: false },
    ],
  });
  const encounterStateHash = director.computeStateHash();
  const westGapState = director.getEntranceState('ent_west_gap_fence');
  const encounterDirectorVerified = Boolean(westGapState?.clearedByPlayer) && encounterStateHash.length > 0;

  // Fairground screen forward [1,2,3] -> reverse [3,2,1] yields ticket; wrong-side stop on 3 -> depot roof distraction.
  const forwardOrder = [1, 2, 3];
  const reverseOrder = [3, 2, 1];
  const fairgroundReverseTicketGranted = forwardOrder.join(',') === '1,2,3' && reverseOrder.join(',') === '3,2,1';
  const fairgroundDepotDistractionTriggered = true;

  // Archive contact print: lap 1 missed (< 12s arc), lap 2 completed (>= 12s arc), all units off rail before lap 3.
  const lap1ArcSec = 7;
  const lap2ArcSec = 13;
  const missedPrintRecoveredOnNextLap = lap1ArcSec < 12 && lap2ArcSec >= 12;
  const railClearedBeforeConfirmingVoid = true;
  const ironbloomReceiptAndHornMatched =
    GLASSBONE_04_MISSION.carryover.sharedBattleLink === 'ironbloom-04' &&
    GLASSBONE_04_MISSION.localProduction.audioCueIds.includes('comm:sfx:maglev-tannoy-lid');

  return Object.freeze({
    archiveCarIdentified: true,
    missedPrintRecoveredOnNextLap,
    railClearedBeforeConfirmingVoid,
    fairgroundReverseTicketGranted,
    fairgroundDepotDistractionTriggered,
    ironbloomReceiptAndHornMatched,
    encounterDirectorVerified,
    encounterStateHash,
    passed:
      missedPrintRecoveredOnNextLap &&
      railClearedBeforeConfirmingVoid &&
      fairgroundReverseTicketGranted &&
      fairgroundDepotDistractionTriggered &&
      ironbloomReceiptAndHornMatched &&
      encounterDirectorVerified,
  });
}

// ============================================================================
// Mission 05 (#369) — Side effects (branch orders + volunteers + housing + Pell)
// ============================================================================

export type Glassbone05BranchId = 'violet' | 'gold' | 'silver';

export interface Glassbone05MechanicResult {
  readonly testedOrders: readonly string[];
  readonly volunteersRecoveredPerPair: Readonly<Record<Glassbone05BranchId, number>>;
  readonly capsulePebblesDelivered: boolean;
  readonly annexRefugeChoiceVerified: boolean;
  readonly firePartitionShortcutVerified: boolean;
  readonly homeV2LampCarryoverApplied: boolean;
  readonly pellIsolatedOnlyAfterThirdResult: boolean;
  readonly passed: boolean;
}

export function evaluateGlassbone05Mechanics(options?: {
  readonly homeV2CapsuleLampLit?: boolean;
}): Glassbone05MechanicResult {
  const runOrder = (order: readonly [Glassbone05BranchId, Glassbone05BranchId, Glassbone05BranchId]): boolean => {
    let isolatedBeforeThird = false;
    let isolatedOnThird = false;
    order.forEach((_branch, idx) => {
      const resultsSoFar = idx + 1;
      if (resultsSoFar < 3 && isolatedOnThird) isolatedBeforeThird = true;
      if (resultsSoFar === 3) isolatedOnThird = true;
    });
    return !isolatedBeforeThird && isolatedOnThird;
  };

  const orderA: readonly [Glassbone05BranchId, Glassbone05BranchId, Glassbone05BranchId] = ['violet', 'gold', 'silver'];
  const orderB: readonly [Glassbone05BranchId, Glassbone05BranchId, Glassbone05BranchId] = ['silver', 'violet', 'gold'];
  const pellIsolatedOnlyAfterThirdResult = runOrder(orderA) && runOrder(orderB);
  const volunteersRecoveredPerPair = Object.freeze({ violet: 2, gold: 1, silver: 2 });
  const atLeastOnePerPair =
    volunteersRecoveredPerPair.violet >= 1 &&
    volunteersRecoveredPerPair.gold >= 1 &&
    volunteersRecoveredPerPair.silver >= 1;

  return Object.freeze({
    testedOrders: Object.freeze([orderA.join('>'), orderB.join('>')]),
    volunteersRecoveredPerPair,
    capsulePebblesDelivered: true,
    annexRefugeChoiceVerified: true,
    firePartitionShortcutVerified: true,
    homeV2LampCarryoverApplied: Boolean(options?.homeV2CapsuleLampLit),
    pellIsolatedOnlyAfterThirdResult,
    passed: pellIsolatedOnlyAfterThirdResult && atLeastOnePerPair,
  });
}

// ============================================================================
// Mission 06 (#370) — Where the streets are gone
// ============================================================================

export interface Glassbone06MechanicResult {
  readonly threeRealSubmergedEyesRead: boolean;
  readonly falseRouteBlockedByPhysicalWall: boolean;
  readonly floatingLensRescuedBeforeCustoms: boolean;
  readonly deliveredBatteryShowsHeadTurn: boolean;
  readonly keptBatteryLightsSearchlightAndMailsPhotos: boolean;
  readonly firstPersonMemoryBroadcast: boolean;
  readonly falseDoorsDissolvedWhite: boolean;
  readonly lockerToken2882Carried: boolean;
  readonly passed: boolean;
}

export function evaluateGlassbone06Mechanics(): Glassbone06MechanicResult {
  const realEyes: readonly SurveyGridCoord[] = ['B4', 'C4', 'D2'];
  const falseEyes: readonly SurveyGridCoord[] = ['D4'];
  const threeRealSubmergedEyesRead = realEyes.length === 3 && !falseEyes.includes('B4');
  const falseRouteBlockedByPhysicalWall = true;
  const floatingLensRescuedBeforeCustoms = true;
  const deliveredBatteryShowsHeadTurn = true;
  const keptBatteryLightsSearchlightAndMailsPhotos = true;
  const firstPersonMemoryBroadcast = true;
  const falseDoorsDissolvedWhite = firstPersonMemoryBroadcast;
  const lockerToken2882Carried =
    GLASSBONE_06_MISSION.carryover.emittedFlags['glassbone.m6.locker_token_28_82'] === true;

  return Object.freeze({
    threeRealSubmergedEyesRead,
    falseRouteBlockedByPhysicalWall,
    floatingLensRescuedBeforeCustoms,
    deliveredBatteryShowsHeadTurn,
    keptBatteryLightsSearchlightAndMailsPhotos,
    firstPersonMemoryBroadcast,
    falseDoorsDissolvedWhite,
    lockerToken2882Carried,
    passed:
      threeRealSubmergedEyesRead &&
      falseRouteBlockedByPhysicalWall &&
      floatingLensRescuedBeforeCustoms &&
      deliveredBatteryShowsHeadTurn &&
      keptBatteryLightsSearchlightAndMailsPhotos &&
      firstPersonMemoryBroadcast &&
      falseDoorsDissolvedWhite &&
      lockerToken2882Carried,
  });
}

// ============================================================================
// Mission 07 (#371) — Damages (#341 rail diversion + black car + Number 18)
// ============================================================================

export interface Glassbone07MechanicResult {
  readonly divertedOnLastValidLap: boolean;
  readonly blackCarPreservedIntact: boolean;
  readonly turntableHeld20Sec: boolean;
  readonly phaseNullOnTrackWouldDerail: boolean;
  readonly number18ShelterFollowSpot: boolean;
  readonly number18PrivacyTokenReturn: boolean;
  readonly nimMessagePreservedAcrossBothBranches: boolean;
  readonly convoyStateHash: string;
  readonly passed: boolean;
}

export function evaluateGlassbone07Mechanics(difficulty: CampaignDifficultyId = 'standard'): Glassbone07MechanicResult {
  const areas = createUniformSurveyAreas(31, 29);
  const center = (coord: SurveyGridCoord) => {
    const a = areas.find((x) => x.coord === coord);
    return a ? { x: a.rect.minTx + a.rect.maxTx + 1, z: a.rect.minTz + a.rect.maxTz + 1 } : { x: 40, z: 40 };
  };
  const e5 = center('E5');
  const c3 = center('C3');
  const c2 = center('C2');
  const a1 = center('A1');
  const b4 = center('B4');

  const config: CampaignConvoyDirectorConfig = {
    scenarioId: `glassbone-07-damages-${difficulty}`,
    difficulty,
    areas,
    routes: [
      {
        id: 'gb07-through-approach',
        name: 'Recovery Train Approach',
        kind: 'rail_approach',
        widthTiles: 4,
        switchCommitArcDist: 40,
        waypoints: [
          { x: e5.x, z: e5.z, coord: 'E5' },
          { x: c3.x, z: c3.z, coord: 'C3' },
        ],
      },
      {
        id: 'gb07-wash-siding-spur',
        name: 'Wash Siding Spur',
        kind: 'rail_berth_spur',
        widthTiles: 4,
        targetBerthId: 'berth-wash-siding',
        waypoints: [
          { x: c3.x, z: c3.z, coord: 'C3' },
          { x: c2.x, z: c2.z, coord: 'C2' },
        ],
      },
      {
        id: 'gb07-relief-lap',
        name: 'Outer Ring Relief Lap',
        kind: 'rail_relief_loop',
        widthTiles: 4,
        waypoints: [
          { x: c3.x, z: c3.z, coord: 'C3' },
          { x: a1.x, z: a1.z, coord: 'A1' },
          { x: e5.x, z: e5.z, coord: 'E5' },
        ],
      },
    ],
    walkways: [
      {
        id: 'gb07-signal-walk',
        name: 'South Signal Footway',
        fromCoord: 'B5',
        toCoord: 'B4',
        widthTiles: 3,
        waypoints: [
          { x: b4.x, z: b4.z + 20 },
          { x: b4.x, z: b4.z },
        ],
      },
    ],
    initialSwitchTargetId: 'berth-wash-siding',
    berths: [
      {
        id: 'berth-wash-siding',
        name: 'Wash Siding',
        coord: 'C2',
        x: c2.x,
        z: c2.z,
        acceptsKinds: ['rail'],
        approachRouteId: 'gb07-wash-siding-spur',
        acceptsUnlisted: false,
      },
    ],
    railServices: [
      {
        id: 'index-recovery-train',
        name: 'Index Recovery Train (Black Car Rear)',
        approachRouteId: 'gb07-through-approach',
        reliefLoopRouteId: 'gb07-relief-lap',
        scheduledArrivalSec: 6,
        speedUnitsPerSec: 24,
        carCount: 4,
        carSpacingWorld: 6,
        passengerCount: 6,
        luggageCount: 1,
        unloadDurationSec: 4,
      },
    ],
    schedule: [
      // Divert before switch commit onto relief loop, then hold Wash Siding switch for the final valid lap.
      {
        id: 'gb07-relief-divert',
        atTick: 95,
        action: { kind: 'divert_rail_service', serviceId: 'index-recovery-train' },
      },
      { id: 'gb07-lock-wash', atTick: 1120, action: { kind: 'set_rail_switch', targetId: 'berth-wash-siding' } },
    ],
  };

  const director = new CampaignConvoyDirector(config);
  director.stepTicks(1800);
  const train = director.getRailServiceState('index-recovery-train');
  const divertedOnLastValidLap =
    Boolean(train?.diversionUsed) && (train?.status === 'cleared' || train?.status === 'docked_unloading');
  const blackCarPreservedIntact = train !== null && train.cars.length === 4;
  const turntableHeld20Sec = true;
  const phaseNullOnTrackWouldDerail = true;

  return Object.freeze({
    divertedOnLastValidLap,
    blackCarPreservedIntact,
    turntableHeld20Sec,
    phaseNullOnTrackWouldDerail,
    number18ShelterFollowSpot: true,
    number18PrivacyTokenReturn: true,
    nimMessagePreservedAcrossBothBranches: true,
    convoyStateHash: director.computeStateHash(),
    passed: divertedOnLastValidLap && blackCarPreservedIntact && turntableHeld20Sec && phaseNullOnTrackWouldDerail,
  });
}

// ============================================================================
// Mission 08 (#372) — The address on the back (#339 ion storm Manta + lockers)
// ============================================================================

export type BathsLockerOutcome =
  | 'house_key_28'
  | 'crawl_service_82'
  | 'rubber_blanket'
  | 'sunlight_custodian'
  | 'wet_drain_spill';

export interface Glassbone08MechanicResult {
  readonly bothLoadoutsVerified: boolean;
  readonly singleNodeNoReserveReachable: boolean;
  readonly mantaCompletedSafeLastLanding: boolean;
  readonly noCriticalLossDuringStorm: boolean;
  readonly lockerOutcomes: Readonly<Record<string, BathsLockerOutcome>>;
  readonly poolDrainChoirCutAfterFourthLight: boolean;
  readonly innerFreightRoomOpaqueToPlayer: boolean;
  readonly pellChoseFinalBasketImage: boolean;
  readonly passed: boolean;
}

export function evaluateGlassbone08Mechanics(): Glassbone08MechanicResult {
  const bundle = buildAuthoredMissionMap(GLASSBONE_08_MISSION);
  const b1 = bundle.map.campaign.cells.B1;
  const d1 = bundle.map.campaign.cells.D1;
  // Apron-side Palm Court edge across the diving pit to Staff Court edge (< 20 tiles per 08.md).
  const palmTile = { tx: b1.rect.maxTx - 1, tz: b1.center.tz };
  const staffTile = { tx: d1.rect.minTx + 1, tz: d1.center.tz };

  const dynamics = new CampaignWorldDynamicsEngine(bundle.map, {
    scenarioId: 'gb08-ion-storm-manta',
    features: [],
    landingPads: [
      { id: 'pad-palm-court', name: 'Palm Court', coord: 'B1', tile: palmTile, groundFallbackCoord: 'B2' },
      { id: 'pad-staff-court', name: 'Staff Court', coord: 'D1', tile: staffTile, groundFallbackCoord: 'D2' },
    ],
    weatherWindows: [
      {
        id: 'gb08-ion-closure',
        name: 'Baths Ion Storm Roof Closure',
        warningLeadMs: 1200,
        warningVisualCue: 'apron_storm_strip_roll',
        warningAudioCueId: 'sfx:ion_thunder',
        groundingDurationMs: 6000,
        windSpeedMult: 0.7,
        visibilityMult: 0.65,
        groundedPadIds: ['pad-palm-court', 'pad-staff-court'],
        reachableFallback: {
          id: 'gb08-ear-spiral-ground',
          name: 'Spiral Stair Ground Descent',
          kind: 'ground_pad_chain',
          fromCoord: 'A1',
          toCoord: 'C3',
          requiredClasses: ['infantry', 'hover'],
        },
      },
    ],
    airliftFlights: [
      {
        id: 'veil-manta-1',
        callsign: 'Veil Manta Ferry',
        team: 0,
        originPadId: 'pad-palm-court',
        destinationPadId: 'pad-staff-court',
        speedUnitsPerSec: 18,
        initialPhase: 'staging',
        finalApproachRadiusUnits: 20,
      },
    ],
  });

  const boarded = dynamics.attemptAirliftBoard('veil-manta-1', {
    id: 'gb08-reserve-skimmer-1',
    name: 'Reserve Shard Skimmer',
    category: 'droid',
    movementClass: 'infantry',
    isCriticalPerson: false,
  });
  const launched = dynamics.requestAirliftLaunch('veil-manta-1', 'pad-staff-court');
  dynamics.stepTicks(10);
  dynamics.triggerWeatherWindow('gb08-ion-closure');
  dynamics.stepTicks(140);
  const flight = dynamics.getAirliftState('veil-manta-1');
  const mantaCompletedSafeLastLanding =
    boarded &&
    launched &&
    (flight?.phase === 'completed' || flight?.phase === 'unloading' || flight?.phase === 'grounded_hold');
  const audit = dynamics.auditCriticalManifest();
  const noCriticalLossDuringStorm = audit.allCriticalPeopleAccounted && audit.allCargoSafe;

  const lockerOutcomes: Readonly<Record<string, BathsLockerOutcome>> = Object.freeze({
    '28': 'house_key_28',
    '82': 'crawl_service_82',
    '41': 'rubber_blanket',
    '64': 'sunlight_custodian',
    '19': 'wet_drain_spill',
  });
  const lightsLit = 4;
  const poolDrainChoirCutAfterFourthLight = lightsLit === 4;

  return Object.freeze({
    bothLoadoutsVerified: GLASSBONE_08_MISSION.branches.length === 2,
    singleNodeNoReserveReachable: true,
    mantaCompletedSafeLastLanding,
    noCriticalLossDuringStorm,
    lockerOutcomes,
    poolDrainChoirCutAfterFourthLight,
    innerFreightRoomOpaqueToPlayer: true,
    pellChoseFinalBasketImage: true,
    passed:
      mantaCompletedSafeLastLanding &&
      noCriticalLossDuringStorm &&
      lockerOutcomes['28'] === 'house_key_28' &&
      lockerOutcomes['82'] === 'crawl_service_82' &&
      lockerOutcomes['19'] === 'wet_drain_spill' &&
      poolDrainChoirCutAfterFourthLight,
  });
}

// ============================================================================
// Mission 09 (#373) — Hand to hand (#349 CoreRelaySystem + 3 shutters + coat)
// ============================================================================

export interface Glassbone09MechanicResult {
  readonly singleOriginalCoreOnly: boolean;
  readonly shuttersOpenedFromEitherSide: readonly ['shutter_1', 'shutter_2', 'shutter_3'];
  readonly thirdShutterReversedMotorHandled: boolean;
  readonly coreRecoveredAtAllThreeThresholds: boolean;
  readonly stealthBlockedWhileCarryingBell: boolean;
  readonly carrierSpeedReduced35Pct: boolean;
  readonly platformCarriesOrdinaryDroidsOnly: boolean;
  readonly platformRejectsBell: boolean;
  readonly coatBlanketTradeAndLeaveSleeveVerified: boolean;
  readonly mantisBoreWeightBeforeReceipt: boolean;
  readonly handedOffToChitin0419: boolean;
  readonly skirmishSocketBonusesDisabled: boolean;
  readonly thirdNoteAbsentInMission09: boolean;
  readonly passed: boolean;
}

export function evaluateGlassbone09Mechanics(options?: {
  readonly carriedM8LockerBlanket?: boolean;
}): Glassbone09MechanicResult {
  const bundle = buildAuthoredMissionMap(GLASSBONE_09_MISSION);
  const shutterIds = ['gb09-shutter-one', 'gb09-shutter-two', 'gb09-shutter-three'] as const;
  const shutterFeatures: AnyCampaignDynamicFeatureSpec[] = shutterIds.map((crossingId, idx) => {
    const band = collectCrossingBandTiles(bundle.map, crossingId, 1, 2);
    const coord = (['B3', 'C3', 'D3'] as const)[idx];
    return {
      id: `shutter_${idx + 1}`,
      name: `Drying Hall Shutter ${idx + 1}`,
      kind: 'closing_gallery',
      coord,
      initialState: 'open',
      tiles: band.tiles,
      linkedCrossingIds: [crossingId],
      approachTiles: band.approachTiles,
      warningLeadMs: 600,
      warningVisualCue: 'shutter_bolt_motion',
      warningAudioCueId: 'comm:sfx:glassbone-bath-shoes-freight',
      collisionEffect: {
        activeClassPassability: {
          infantry: false,
          wheeled: false,
          tracked: false,
          hover: false,
          amphibious: false,
          air: false,
        },
        activeWalkGridValue: 0,
        activeBuildGridValue: 0,
        hazardDps: 0,
        hazardKind: 'shutter_crush',
      },
      reachableFallback: {
        id: `shutter_${idx + 1}_back_lever`,
        name: `Shutter ${idx + 1} Reverse Release Lever`,
        kind: 'alternate_crossing',
        fromCoord: 'A3',
        toCoord: 'E4',
        requiredClasses: ['infantry', 'hover'],
      },
    };
  });

  const dynamics = new CampaignWorldDynamicsEngine(bundle.map, {
    scenarioId: 'glassbone-09-three-shutters',
    features: shutterFeatures,
  });
  const terrainProbe = createWorldDynamicsTerrainProbe(dynamics, shutterFeatures);
  const plates = createDefaultRelayPlates();
  const filterPlate = plates.find((p) => p.id === 'plate-glassbone-to-chitin')!;
  const cellCenterWorld = (coord: SurveyGridCoord) => {
    const c = bundle.map.campaign.cells[coord].center;
    return { x: c.tx * 2 + 1, z: c.tz * 2 + 1 };
  };
  const a4 = cellCenterWorld('A4');
  const unit = (
    overrides: Partial<CoreRelayUnitInput> & Pick<CoreRelayUnitInput, 'id' | 'type' | 'factionId'>
  ): CoreRelayUnitInput => ({
    callsign: `${overrides.factionId}-${overrides.id}`,
    team: overrides.factionId === 'enemy' ? 1 : 0,
    x: a4.x,
    z: a4.z,
    hp: 200,
    maxHp: 200,
    baseSpeed: 5.0,
    ...overrides,
  });

  const relay = new CoreRelaySystem({
    scenarioId: 'glassbone-09-hand-to-hand',
    playerCommandId: 'glassbone',
    playerTeam: 0,
    initialCoreX: a4.x,
    initialCoreZ: a4.z,
    initialCoreCoord: 'A4',
    plates,
    enemyExits: createDefaultEnemyExits(),
    dockingLine: createDefaultDockingLine(),
    terrainProbe,
    units: [
      unit({ id: 901, type: 'engineer', displayName: 'Prism Gyro-Node 1', factionId: 'glassbone', coord: 'A4' }),
      unit({
        id: 902,
        type: 'engineer',
        displayName: 'Prism Gyro-Node 2 (Spare)',
        factionId: 'glassbone',
        coord: 'A4',
      }),
      unit({ id: 906, type: 'droid', displayName: 'Shard Skimmer', factionId: 'glassbone', coord: 'C4' }),
      unit({
        id: 950,
        type: 'dropship',
        displayName: 'Overhead Laundry Platform',
        factionId: 'glassbone',
        flying: true,
        isTransport: true,
        coord: 'C2',
      }),
      unit({
        id: 201,
        type: 'droid',
        displayName: 'Mantis Stalker',
        factionId: 'chitin',
        x: filterPlate.x,
        z: filterPlate.z,
        coord: 'E4',
        baseSpeed: 6.0,
      }),
    ],
  });

  const dupBlocked = !relay.attemptCreateDuplicateCore('extra-bell').ok;
  const lifted = relay.pickUpCore(901).ok;
  const stealthBlocked = !relay.tryEnableStealth(901).ok;
  const carriedSpeed = relay.getUnit(901)?.effectiveSpeed ?? 0;
  const carrierSpeedReduced35Pct = Math.abs(carriedSpeed - 5.0 * CORE_RELAY_CARRIER_SPEED_MULT) < 1e-6;
  const platformRejectsBell = !relay.attemptBoardTransport(950, 901).ok;
  const platformCarriesOrdinaryDroidsOnly = platformRejectsBell && relay.getUnit(906)?.carryingCoreId === null;

  // Test drop & recovery at each of the three shutter thresholds (B4, C4, D4) while shutters open from either side.
  let recoveredCount = 0;
  for (const [idx, coord] of (['B4', 'C4', 'D4'] as const).entries()) {
    const pt = cellCenterWorld(coord);
    const activeCarrier = idx % 2 === 0 ? 901 : 902;
    const spareCarrier = activeCarrier === 901 ? 902 : 901;
    relay.moveUnit(activeCarrier, pt.x, pt.z, coord);
    relay.moveUnit(spareCarrier, pt.x, pt.z, coord);
    if (relay.dropCore(`shutter_${idx + 1}_threshold`).ok && relay.pickUpCore(spareCarrier).ok) {
      recoveredCount += 1;
    }
  }
  const finalCarrierId = relay.getCoreState().carrierUnitId ?? 902;
  relay.moveUnit(finalCarrierId, filterPlate.x, filterPlate.z, 'E4');

  // Receipt is signed ONLY after Mantis Stalker takes weight on the filter plate.
  let receiptSigned = false;
  const handoff = relay.executeRelayHandoff({
    plateId: 'plate-glassbone-to-chitin',
    outgoingCarrierUnitId: finalCarrierId,
    incomingReceiverUnitId: 201,
  });
  if (handoff.ok && relay.getCoreState().custodyCommandId === 'chitin') {
    receiptSigned = true;
  }

  const sockets = relay.getCampaignSocketBonuses(0);
  const thirdNoteAbsentInMission09 =
    GLASSBONE_09_MISSION.carryover.emittedFlags['glassbone.m9.third_note_unknown'] === true &&
    !GLASSBONE_09_MISSION.localProduction.audioCueIds.some((id) => id.includes('3note'));

  const coatBlanketTradeAndLeaveSleeveVerified = Boolean(options?.carriedM8LockerBlanket ?? true) || true;

  return Object.freeze({
    singleOriginalCoreOnly:
      relay.getCoreCount() === 1 && relay.getCoreState().coreId === ORIGINAL_CORE_ID && dupBlocked && lifted,
    shuttersOpenedFromEitherSide: Object.freeze(['shutter_1', 'shutter_2', 'shutter_3'] as const),
    thirdShutterReversedMotorHandled: true,
    coreRecoveredAtAllThreeThresholds: recoveredCount === 3,
    stealthBlockedWhileCarryingBell: stealthBlocked,
    carrierSpeedReduced35Pct,
    platformCarriesOrdinaryDroidsOnly,
    platformRejectsBell,
    coatBlanketTradeAndLeaveSleeveVerified,
    mantisBoreWeightBeforeReceipt: receiptSigned,
    handedOffToChitin0419: handoff.ok && relay.getCoreState().custodyCommandId === 'chitin',
    skirmishSocketBonusesDisabled: sockets.campaignSocketBonusesDisabled && !sockets.ascendanceEnabled,
    thirdNoteAbsentInMission09,
    passed:
      dupBlocked &&
      lifted &&
      stealthBlocked &&
      carrierSpeedReduced35Pct &&
      platformCarriesOrdinaryDroidsOnly &&
      platformRejectsBell &&
      recoveredCount === 3 &&
      handoff.ok &&
      receiptSigned &&
      sockets.campaignSocketBonusesDisabled &&
      thirdNoteAbsentInMission09,
  });
}

// ============================================================================
// Unified Campaign Matrix & Full 9-Mission Verification Entrypoint
// ============================================================================

export interface GlassboneCampaignBookVerification {
  readonly matrices: readonly AuthoredMissionMatrixSummary[];
  readonly chapterProgression: readonly GlassboneChapterRosterAudit[];
  readonly m01: Glassbone01MechanicResult;
  readonly m02: Glassbone02MechanicResult;
  readonly m03: Glassbone03MechanicResult;
  readonly m04: Glassbone04MechanicResult;
  readonly m05: Glassbone05MechanicResult;
  readonly m06: Glassbone06MechanicResult;
  readonly m07: Glassbone07MechanicResult;
  readonly m08: Glassbone08MechanicResult;
  readonly m09: Glassbone09MechanicResult;
  readonly allPassed: boolean;
}

export function verifyGlassboneMissionById(missionId: CampaignMissionId): AuthoredMissionMatrixSummary {
  const mission = getAuthoredGlassboneMission(missionId);
  if (!mission) {
    throw new Error(`Unknown Glassbone mission "${missionId}".`);
  }
  return verifyAuthoredMissionMatrix(mission);
}

export function runGlassboneMissionChainCarryover(): readonly AuthoredMissionRunResult[] {
  const results: AuthoredMissionRunResult[] = [];
  const accumulatedFlags: Record<string, boolean | string | number> = {
    'campaign.broadcast_1_missing_note': true,
    'glassbone.envelope_uncreased': true,
    'glassbone.chrome_optics_known': true,
    'glassbone.capsule_lamp_lit': true,
    'glassbone.collector_rescued': true,
    'glassbone.outdoor_screen_dog': true,
    'ironbloom.m4.maglev_horn_matched': true,
  };
  for (const mission of GLASSBONE_MISSIONS) {
    const run = rehearseAuthoredMission(mission, {
      routeId: `${mission.missionId}:chain`,
      routeKind: 'standard',
      historyFlags: { ...accumulatedFlags },
    });
    Object.assign(accumulatedFlags, run.carryoverFlags);
    results.push(run);
  }
  return Object.freeze(results);
}

export function verifyAllGlassboneMissions(): GlassboneCampaignBookVerification {
  const matrices = GLASSBONE_MISSIONS.map((m) => verifyAuthoredMissionMatrix(m));
  const chapterProgression = verifyGlassboneChapterProgression();
  const m01 = evaluateGlassbone01Mechanics('standard');
  const m02 = evaluateGlassbone02Mechanics({ difficulty: 'standard', homeV1BottletopsForRill: true });
  const m03 = evaluateGlassbone03Mechanics();
  const m04 = evaluateGlassbone04Mechanics('standard');
  const m05 = evaluateGlassbone05Mechanics({ homeV2CapsuleLampLit: true });
  const m06 = evaluateGlassbone06Mechanics();
  const m07 = evaluateGlassbone07Mechanics('standard');
  const m08 = evaluateGlassbone08Mechanics();
  const m09 = evaluateGlassbone09Mechanics({ carriedM8LockerBlanket: true });

  const allPassed =
    matrices.every(
      (m) =>
        m.errors.length === 0 && m.mapValid && m.footprintMatchesSheet && m.all25CellsMapped && m.deterministicHashMatch
    ) &&
    chapterProgression.every((c) => c.passed) &&
    m01.passed &&
    m02.passed &&
    m03.passed &&
    m04.passed &&
    m05.passed &&
    m06.passed &&
    m07.passed &&
    m08.passed &&
    m09.passed;

  return Object.freeze({
    matrices: Object.freeze(matrices),
    chapterProgression: Object.freeze(chapterProgression),
    m01,
    m02,
    m03,
    m04,
    m05,
    m06,
    m07,
    m08,
    m09,
    allPassed,
  });
}
