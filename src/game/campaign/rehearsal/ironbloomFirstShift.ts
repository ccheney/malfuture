import { SAVE_VERSION } from '../../sim/saveVersion.js';
/**
 * End-to-End Deterministic Beginner Journey Rehearsal for Ironbloom First Shift (Issue #401).
 *
 * Orchestrates the complete Ironbloom first deployment from a fresh empty `CampaignProfileStore`:
 *  1. Fresh profile & spoiler-safe launch state (`#331`, `#336`)
 *  2. Opening film (*The Number Nine*) & Broadcast 1 (*The missing note*) with 2-note Ironbloom chime & intact horizon (`#343`)
 *  3. Ironbloom 01 (*Six minutes past*) with Chapter 1 zero-production policy, lunch/no-lunch, and both shift buses (`#333`, `#356`)
 *  4. Time Office Visit 1 (*A hat going the wrong way*) — complete, decline-at-office, or skip-direct (`#351`)
 *  5. Ironbloom 02 (*Keeping heat*) with precisely Chapter 2 earned plans (`yard`, `power`, `refinery`, `droidbay`, `droid` — zero Ch 3+ leaks!) and honored M1/V1 carryover (`#333`, `#357`)
 *  6. Pre-cast checkpoint bundle capture, verification, restore, and duplicate witness/reward guard (`#334`)
 *  7. Silent-playthrough caption/visual parity audit & keyboard traversal contract (`#337`)
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import {
  CampaignBroadcastPlayer,
  FORBIDDEN_EARLY_CHIME_CUE_ID,
  validateStagedBroadcasts,
  type BroadcastBriefingRecord,
  type ResolvedBroadcastScript,
} from '../broadcasts/index.js';
import { getCampaignMission } from '../catalog.js';
import {
  attachCampaignChapterRoster,
  buildChapterRosterHudView,
  getCampaignNetCommandFailureReason,
  resolveCampaignChapterRoster,
  type CampaignChapterRosterPolicy,
  type CampaignHudRosterView,
} from '../chapterRoster.js';
import {
  captureCampaignCheckpointBundle,
  computeSimCampaignHash,
  createCampaignCheckpointStore,
  resolveRestartOptions,
  restoreCampaignCheckpointBundle,
  saveCampaignCheckpointToStore,
  serializeCampaignCheckpointBundle,
  verifyCampaignCheckpointBundle,
  type CampaignCheckpointBundle,
  type CampaignCheckpointSimLike,
} from '../checkpoints.js';
import {
  IRONBLOOM_01_DISCOVERIES,
  IRONBLOOM_01_PRODUCTION_REFS,
  IRONBLOOM_02_DISCOVERIES,
  IRONBLOOM_02_MAP_SPEC,
  IRONBLOOM_02_PRODUCTION_REFS,
  IRONBLOOM_HOME_ENVIRONMENTAL_STATES,
  IRONBLOOM_HOME_FIXED_LANDMARKS,
  buildIronbloom02Encounters,
  resolveIronbloomHomeCarryover,
  runIronbloom01Scenario,
  runIronbloom02Scenario,
  runIronbloomHomeVisit1,
  type Ironbloom01RunOptions,
  type Ironbloom01ScenarioResult,
  type Ironbloom02LossMode,
  type Ironbloom02RunOptions,
  type Ironbloom02ScenarioResult,
  type IronbloomFlywheelHatId,
  type IronbloomHomeAssignmentResult,
  type IronbloomVisit1Options,
} from '../content/ironbloom/firstShiftIndex.js';
import { CampaignPatrolDirector } from '../encounters/index.js';
import {
  createFreshCampaignProfileStore,
  recordMissionVictory,
  resolvePlaySessionPlans,
  startCampaignRun,
  type CampaignCommandProfileRecord,
  type CampaignDiscoveryRecord,
  type CampaignMissionVictoryGrantSummary,
  type CampaignProfileStore,
} from '../profiles.js';
import {
  CAMPAIGN_SIM_DT,
  CampaignScenarioEngine,
  computeCanonicalHash,
  createRuntimeScenarioFromMission,
  type CampaignCommand,
  type CampaignScenarioRuntimeDef,
} from '../runtime/index.js';
import type { CampaignChapterPlans, CampaignDifficultyId } from '../types.js';

// ============================================================================
// Canonical Chapter 1 & Chapter 2 Earned Plan Contracts (progression.md)
// ============================================================================

export const IRONBLOOM_CHAPTER_1_EXPECTED_PLANS = Object.freeze({
  maxYardTier: 0 as const,
  buildings: Object.freeze([] as readonly string[]),
  units: Object.freeze([] as readonly string[]),
  visibleTabs: Object.freeze([] as readonly string[]),
});

export const IRONBLOOM_CHAPTER_2_EXPECTED_PLANS = Object.freeze({
  maxYardTier: 1 as const,
  buildings: Object.freeze(['yard', 'power', 'refinery', 'droidbay'] as const),
  buildableBuildings: Object.freeze(['droidbay', 'power', 'refinery'] as const),
  units: Object.freeze(['harvester', 'droid'] as const),
  trainableUnits: Object.freeze(['droid'] as const),
  visibleTabs: Object.freeze(['structures', 'droids'] as const),
  forbiddenCh3PlusPlans: Object.freeze([
    'extractor',
    'factory',
    'wall',
    'wallgate',
    'turret',
    'salvager',
    'scout',
    'tank',
    'towrig',
    'upg_wall_t2',
    'radar',
    'tech',
  ] as const),
});

export interface Chapter2PlanVerification {
  readonly exactMatch: boolean;
  readonly maxYardTierOk: boolean;
  readonly earnedBuildingsSorted: readonly string[];
  readonly buildableBuildingsSorted: readonly string[];
  readonly earnedUnitsSorted: readonly string[];
  readonly trainableUnitsSorted: readonly string[];
  readonly visibleTabs: readonly string[];
  readonly missingExpected: readonly string[];
  readonly unexpectedExtras: readonly string[];
  readonly ch3LeakDetected: boolean;
  readonly zeroResearchDoctrinesDirectivesPowers: boolean;
}

function sortedUnique(list: Iterable<string>): readonly string[] {
  return Object.freeze([...new Set(list)].sort());
}

function sameSortedList(actual: readonly string[], expected: readonly string[]): boolean {
  const a = sortedUnique(actual);
  const e = sortedUnique(expected);
  return a.length === e.length && a.every((v, i) => v === e[i]);
}

/**
 * Verifies that Chapter 2 earned plans, roster policy, and HUD view contain
 * precisely `yard`, `power`, `refinery`, `droidbay`, `harvester`/`droid` — zero Ch 3+ leaks.
 */
export function verifyChapter2EarnedPlansStrict(
  plans: CampaignChapterPlans,
  policy: CampaignChapterRosterPolicy,
  hudView: CampaignHudRosterView
): Chapter2PlanVerification {
  const earnedBuildingsSorted = sortedUnique(plans.buildings);
  const buildableBuildingsSorted = sortedUnique(policy.allowedBuildableBuildings);
  const earnedUnitsSorted = sortedUnique(plans.units);
  const trainableUnitsSorted = sortedUnique(policy.allowedTrainableUnits);
  const expectedAll = new Set<string>([
    ...IRONBLOOM_CHAPTER_2_EXPECTED_PLANS.buildings,
    ...IRONBLOOM_CHAPTER_2_EXPECTED_PLANS.units,
  ]);
  const actualAll = new Set<string>([...earnedBuildingsSorted, ...earnedUnitsSorted]);

  const missingExpected = [...expectedAll].filter((id) => !actualAll.has(id)).sort();
  const unexpectedExtras = [...actualAll].filter((id) => !expectedAll.has(id)).sort();
  const forbiddenSet = new Set<string>(IRONBLOOM_CHAPTER_2_EXPECTED_PLANS.forbiddenCh3PlusPlans);

  const ch3LeakDetected =
    [
      ...earnedBuildingsSorted,
      ...earnedUnitsSorted,
      ...plans.research,
      ...plans.doctrines,
      ...plans.directives,
      ...plans.powers,
      ...policy.allowedBuildings,
      ...policy.allowedUnits,
    ].some((id) => forbiddenSet.has(id)) || hudView.visibleTabs.some((t) => t === 'vehicles' || t === 'research');

  const zeroResearchDoctrinesDirectivesPowers =
    plans.research.length === 0 &&
    plans.doctrines.length === 0 &&
    plans.directives.length === 0 &&
    plans.powers.length === 0 &&
    policy.allowedResearch.size === 0 &&
    policy.allowedDoctrines.size === 0 &&
    policy.allowedDirectives.size === 0 &&
    policy.allowedPowers.size === 0;

  const maxYardTierOk =
    plans.maxYardTier === IRONBLOOM_CHAPTER_2_EXPECTED_PLANS.maxYardTier &&
    policy.maxYardTier === IRONBLOOM_CHAPTER_2_EXPECTED_PLANS.maxYardTier &&
    hudView.maxYardTier === IRONBLOOM_CHAPTER_2_EXPECTED_PLANS.maxYardTier;

  const exactMatch =
    maxYardTierOk &&
    missingExpected.length === 0 &&
    unexpectedExtras.length === 0 &&
    sameSortedList(buildableBuildingsSorted, IRONBLOOM_CHAPTER_2_EXPECTED_PLANS.buildableBuildings) &&
    sameSortedList(trainableUnitsSorted, IRONBLOOM_CHAPTER_2_EXPECTED_PLANS.trainableUnits) &&
    sameSortedList(hudView.visibleTabs, IRONBLOOM_CHAPTER_2_EXPECTED_PLANS.visibleTabs) &&
    !ch3LeakDetected &&
    zeroResearchDoctrinesDirectivesPowers;

  return Object.freeze({
    exactMatch,
    maxYardTierOk,
    earnedBuildingsSorted,
    buildableBuildingsSorted,
    earnedUnitsSorted,
    trainableUnitsSorted,
    visibleTabs: Object.freeze([...hudView.visibleTabs]),
    missingExpected: Object.freeze(missingExpected),
    unexpectedExtras: Object.freeze(unexpectedExtras),
    ch3LeakDetected,
    zeroResearchDoctrinesDirectivesPowers,
  });
}

// ============================================================================
// Stage 1: Opening Film & Broadcast 1 Deterministic Rehearsal (#343)
// ============================================================================

export type FirstShiftBroadcastMode = 'watch_full' | 'skip_both';

export interface IronbloomOpeningSequenceOptions {
  readonly mode?: FirstShiftBroadcastMode;
  readonly soundDisabled?: boolean;
  readonly reducedMotion?: boolean;
}

export interface IronbloomOpeningSequenceReport {
  readonly mode: FirstShiftBroadcastMode;
  readonly soundDisabled: boolean;
  readonly reducedMotion: boolean;
  readonly validationOk: boolean;
  readonly openingFilm: ResolvedBroadcastScript;
  readonly broadcast1: ResolvedBroadcastScript;
  readonly briefingBook: readonly BroadcastBriefingRecord[];
  readonly intactHorizonVerified: boolean;
  readonly twoNoteIronbloomChimeOnly: boolean;
  readonly zeroEarlyThirdNote: boolean;
  readonly idempotentReplayBlockedDuplicates: number;
  readonly silentCaptionParityOk: boolean;
  readonly subtitleBeatCount: number;
  readonly audioDescriptions: readonly string[];
}

function playSingleBroadcast(
  player: CampaignBroadcastPlayer,
  id: 'opening-film' | 'broadcast-1-missing-note',
  mode: FirstShiftBroadcastMode
): ResolvedBroadcastScript {
  const script = player.play(id, { commandId: 'ironbloom' });
  if (mode === 'skip_both') {
    player.skip();
  } else {
    player.advance(script.totalDurationMs);
  }
  return script;
}

export function rehearseIronbloomOpeningSequence(
  options: IronbloomOpeningSequenceOptions = {}
): IronbloomOpeningSequenceReport {
  const mode: FirstShiftBroadcastMode = options.mode ?? 'watch_full';
  const soundDisabled = Boolean(options.soundDisabled);
  const reducedMotion = Boolean(options.reducedMotion);

  const player = new CampaignBroadcastPlayer({
    defaultCommandId: 'ironbloom',
    reducedMotion,
    subtitlesEnabled: true,
    audioDescriptionsEnabled: true,
  });

  const openingFilm = playSingleBroadcast(player, 'opening-film', mode);
  const broadcast1 = playSingleBroadcast(player, 'broadcast-1-missing-note', mode);

  // Confirm archive replay blocks duplicate order dispatch cleanly
  const replayB1 = player.replay('broadcast-1-missing-note', { commandId: 'ironbloom' });
  player.advance(replayB1.totalDurationMs);

  const validation = validateStagedBroadcasts([openingFilm, broadcast1]);
  const allBeats = [...openingFilm.beats, ...broadcast1.beats];
  const intactHorizonVerified =
    openingFilm.horizonState === 'intact' &&
    broadcast1.horizonState === 'intact' &&
    allBeats.every((b) => b.horizonState === 'intact');

  const chimeBeats = allBeats.filter((b) => b.chimeNoteCount > 0);
  const twoNoteIronbloomChimeOnly =
    chimeBeats.length >= 2 &&
    chimeBeats.every((b) => b.chimeNoteCount === 2 && b.audioCueIds.includes('chime:2note:ironbloom'));
  const zeroEarlyThirdNote = allBeats.every(
    (b) => !b.audioCueIds.includes(FORBIDDEN_EARLY_CHIME_CUE_ID) && b.chimeNoteCount <= 2
  );

  const audioDescriptions = allBeats.map((b) => b.audioDescription);
  const silentCaptionParityOk =
    allBeats.every((b) => b.audioDescription.trim().length > 0 && b.narration.trim().length > 0) &&
    openingFilm.briefing.mandatoryClues.length > 0 &&
    broadcast1.briefing.mandatoryClues.length > 0;

  return Object.freeze({
    mode,
    soundDisabled,
    reducedMotion,
    validationOk: validation.ok,
    openingFilm,
    broadcast1,
    briefingBook: player.getBriefingBook(),
    intactHorizonVerified,
    twoNoteIronbloomChimeOnly,
    zeroEarlyThirdNote,
    idempotentReplayBlockedDuplicates: player.getState().blockedDuplicateDispatchCount,
    silentCaptionParityOk,
    subtitleBeatCount: allBeats.length,
    audioDescriptions: Object.freeze(audioDescriptions),
  });
}

// ============================================================================
// Complete Beginner Journey Orchestrator (Menu -> Film -> B1 -> M1 -> Home -> M2)
// ============================================================================

export type IronbloomFirstShiftHomeMode = 'complete_visit' | 'decline_at_office' | 'skip_direct';

export interface IronbloomFirstShiftRehearsalOptions {
  readonly label?: string;
  readonly seed?: number;
  readonly difficulty?: CampaignDifficultyId;
  readonly broadcastMode?: FirstShiftBroadcastMode;
  readonly soundDisabled?: boolean;
  readonly reducedMotion?: boolean;
  readonly mission01?: Ironbloom01RunOptions;
  readonly homeVisitMode?: IronbloomFirstShiftHomeMode;
  readonly homeVisit1?: IronbloomVisit1Options;
  readonly mission02?: Omit<
    Ironbloom02RunOptions,
    'laundryGatePreopenedFromM1' | 'homeVisitHat' | 'bootInvoicePendingFromV1'
  >;
  readonly startTimestampIso?: string;
}

export interface IronbloomFirstShiftSilentAudit {
  readonly soundDisabled: boolean;
  readonly openingAndBroadcast1Captioned: boolean;
  readonly mission01PairedHornsNoDepartureChime: boolean;
  readonly mission01CosmeticSteamVisual: boolean;
  readonly mission01TackHammerVisual: boolean;
  readonly homeVisitCaptionedOrSkipped: boolean;
  readonly mission02CraneJamVisual: boolean;
  readonly mission02CoolingSteelRailShiverVisual: boolean;
  readonly decisionParity100Percent: boolean;
  readonly totalCaptionLines: number;
}

export interface IronbloomFirstShiftRehearsalReport {
  readonly label: string;
  readonly seed: number;
  readonly difficulty: CampaignDifficultyId;
  readonly soundDisabled: boolean;
  readonly homeVisitMode: IronbloomFirstShiftHomeMode;
  readonly freshProfileVerified: {
    readonly startsLockedBeyondM1: boolean;
    readonly homeVisit1InitiallyLocked: boolean;
    readonly chapter1ZeroProduction: boolean;
  };
  readonly openingSequence: IronbloomOpeningSequenceReport;
  readonly mission01: Ironbloom01ScenarioResult;
  readonly mission01Grants: CampaignMissionVictoryGrantSummary;
  readonly homeVisit1: IronbloomHomeAssignmentResult | null;
  readonly homeLandmarksStable: boolean;
  readonly chapter2EntryVerification: Chapter2PlanVerification;
  readonly mission02: Ironbloom02ScenarioResult;
  readonly mission02Grants: CampaignMissionVictoryGrantSummary;
  readonly carryoverVerification: {
    readonly m1LaundryGateHonored: boolean;
    readonly m1FootbridgeSpotterHonored: boolean;
    readonly v1HatHonored: boolean;
    readonly v1BootInvoiceHonored: boolean;
    readonly zeroUnseenActorLeaks: boolean;
  };
  readonly silentAudit: IronbloomFirstShiftSilentAudit;
  readonly storeAfterM1: CampaignProfileStore;
  readonly storeBeforeM2: CampaignProfileStore;
  readonly finalStore: CampaignProfileStore;
  readonly finalProfile: CampaignCommandProfileRecord;
  readonly journeyStateHash: string;
}

function toProfileDiscoveries(
  missionId: 'ironbloom-01' | 'ironbloom-02',
  witnessedIds: readonly string[],
  catalog: readonly {
    readonly id: string;
    readonly coord: string;
    readonly title: string;
    readonly verbatimText: string;
  }[]
): readonly Omit<CampaignDiscoveryRecord, 'firstWitnessedAtIso'>[] {
  const witnessed = new Set(witnessedIds);
  return catalog
    .filter((d) => witnessed.has(d.id))
    .map((d) => ({
      id: d.id,
      kind: 'witnessed' as const,
      title: d.title,
      summary: d.verbatimText,
      missionId,
      coord: d.coord as CampaignDiscoveryRecord['coord'],
    }));
}

/**
 * Executes a complete deterministic Ironbloom beginner journey starting from a fresh empty
 * `CampaignProfileStore`, verifying every progression boundary, roster gate, carryover flag,
 * silent-play caption equivalent, and profile mutation from fresh menu through Mission 02 victory.
 */
export function runIronbloomFirstShiftRehearsal(
  options: IronbloomFirstShiftRehearsalOptions = {}
): IronbloomFirstShiftRehearsalReport {
  const seed = options.seed ?? 40101;
  const difficulty: CampaignDifficultyId = options.difficulty ?? 'standard';
  const soundDisabled = Boolean(options.soundDisabled);
  const homeVisitMode: IronbloomFirstShiftHomeMode = options.homeVisitMode ?? 'complete_visit';
  const label = options.label ?? `ironbloom-first-shift:${homeVisitMode}:${difficulty}`;
  const t0 = options.startTimestampIso ?? '2026-10-12T06:06:00.000Z';

  // 0. Fresh clean profile verification (#331)
  let store = createFreshCampaignProfileStore(t0);
  const freshIron = store.commands.ironbloom;
  const ch1Roster = resolveCampaignChapterRoster('ironbloom', 1, { team: 0, detachmentOnly: true });
  const ch1Hud = buildChapterRosterHudView(ch1Roster, { factionId: 'ironbloom' });
  const freshProfileVerified = Object.freeze({
    startsLockedBeyondM1:
      freshIron.unlockedMissionIds.length === 1 &&
      freshIron.unlockedMissionIds[0] === 'ironbloom-01' &&
      freshIron.completedMissionIds.length === 0,
    homeVisit1InitiallyLocked: freshIron.homeVisitStates['ironbloom-visit-1'] === 'locked',
    chapter1ZeroProduction:
      freshIron.earnedPlans.maxYardTier === 0 &&
      freshIron.earnedPlans.buildings.length === 0 &&
      freshIron.earnedPlans.units.length === 0 &&
      !ch1Hud.hasAnyProduction &&
      ch1Hud.visibleTabs.length === 0,
  });

  // 1. Opening film + Broadcast 1 (#343)
  const openingSequence = rehearseIronbloomOpeningSequence({
    mode: options.broadcastMode ?? 'watch_full',
    soundDisabled,
    reducedMotion: options.reducedMotion,
  });

  // 2. Deploy & complete Ironbloom 01 ("Six minutes past", #356)
  store = startCampaignRun(store, {
    commandId: 'ironbloom',
    kind: 'mission',
    scenarioId: 'ironbloom-01',
    runId: `rehearsal-m1-${seed}`,
    difficulty,
    timestampIso: '2026-10-12T06:08:00.000Z',
  }).store;

  const mission01 = runIronbloom01Scenario({
    seed,
    difficulty,
    discoveryOrder: 'may_first',
    pitResolution: 'wheel_trade',
    sideJobMode: 'deliver_tins_and_catch_thief',
    escortMode: 'full_party',
    witnessAllLocalDiscoveries: true,
    pauseTackRepairMidway: true,
    silentPlaythrough: soundDisabled,
    ...(options.mission01 ?? {}),
  });

  const m1Catalog = getCampaignMission('ironbloom-01')!;
  const m1PaidRewards = mission01.tinsDeliveredCount >= 2 && m1Catalog.sideJob ? [m1Catalog.sideJob.rewardId] : [];
  const m1Record = recordMissionVictory(store, {
    missionId: 'ironbloom-01',
    difficulty: mission01.difficulty,
    durationSec: 612,
    paidSideJobRewardIds: m1PaidRewards,
    discoveries: toProfileDiscoveries(
      'ironbloom-01',
      mission01.debriefCarryover.discoveriesWitnessed,
      IRONBLOOM_01_DISCOVERIES
    ),
    viewedBroadcastIds: ['opening-film', 'broadcast-1-missing-note'],
    storyFlags: {
      'ironbloom.m1_power_house_keys': mission01.debriefCarryover.powerHouseKeysCarried,
      'ironbloom.m1_laundry_gate_preopened': mission01.debriefCarryover.laundryGatePreopenedTomorrow,
      'ironbloom.m1_thief_caught': mission01.debriefCarryover.thiefCaughtAtBusWash,
    },
    timestampIso: '2026-10-12T06:20:00.000Z',
  });
  store = m1Record.store;
  const storeAfterM1 = store;

  // 3. Time Office Home Visit 1 ("A hat going the wrong way", #351) — complete, decline, or skip direct!
  let homeVisit1: IronbloomHomeAssignmentResult | null = null;
  if (homeVisitMode === 'complete_visit') {
    homeVisit1 = runIronbloomHomeVisit1(
      store,
      options.homeVisit1 ?? {
        approach: 'leave_lane_open',
        outcome: 'return-to-clerk',
        timestampIso: '2026-10-12T06:28:00.000Z',
      }
    );
    store = homeVisit1.store;
  } else if (homeVisitMode === 'decline_at_office') {
    homeVisit1 = runIronbloomHomeVisit1(store, {
      outcome: 'decline',
      timestampIso: '2026-10-12T06:28:00.000Z',
    });
    store = homeVisit1.store;
  }
  const storeBeforeM2 = store;

  const homeEnv = IRONBLOOM_HOME_ENVIRONMENTAL_STATES.after_m1;
  const homeLandmarksStable =
    IRONBLOOM_HOME_FIXED_LANDMARKS.length === 5 &&
    homeEnv.activeLandmarkCoords.highHopperStool === 'C3' &&
    homeEnv.activeLandmarkCoords.blueTimeRack === 'B2' &&
    homeEnv.activeLandmarkCoords.freightLift === 'C1';

  // 4. Verify precisely Chapter 2 earned plans upon entering Ironbloom 02 ("Keeping heat", #333/#357)
  const sessionM2 = resolvePlaySessionPlans(store.commands.ironbloom, {
    kind: 'mission',
    missionId: 'ironbloom-02',
  });
  const ch2Policy = resolveCampaignChapterRoster('ironbloom', 2, { team: 0, detachmentOnly: false });
  const ch2Hud = buildChapterRosterHudView(ch2Policy, { factionId: 'ironbloom' });
  const chapter2EntryVerification = verifyChapter2EarnedPlansStrict(sessionM2.activePlans, ch2Policy, ch2Hud);

  store = startCampaignRun(store, {
    commandId: 'ironbloom',
    kind: 'mission',
    scenarioId: 'ironbloom-02',
    runId: `rehearsal-m2-${seed}`,
    difficulty,
    timestampIso: '2026-10-12T06:32:00.000Z',
  }).store;

  const expectedHomeCarryover = resolveIronbloomHomeCarryover(store.commands.ironbloom);
  const expectedHat: IronbloomFlywheelHatId = homeVisit1
    ? homeVisit1.carryover.chosenHatForMission02
    : expectedHomeCarryover.chosenHatForMission02;
  const expectedBootInvoice = homeVisit1
    ? homeVisit1.carryover.bootInvoicePending
    : expectedHomeCarryover.bootInvoicePending;
  const expectedLaundryPreopened = mission01.debriefCarryover.laundryGatePreopenedTomorrow;

  const mission02 = runIronbloom02Scenario({
    seed: seed + 100,
    difficulty,
    openingOrder: 'power_first',
    placeAssemblyInOverpressureRange: true,
    bathMode: 'route_both_baths',
    repoMode: 'settle_with_sample',
    witnessAllLocalDiscoveries: true,
    simulateEmptyBedRecovery: true,
    silentPlaythrough: soundDisabled,
    ...(options.mission02 ?? {}),
    laundryGatePreopenedFromM1: expectedLaundryPreopened,
    homeVisitHat: expectedHat,
    bootInvoicePendingFromV1: expectedBootInvoice,
  });

  const m2Catalog = getCampaignMission('ironbloom-02')!;
  const m2PaidRewards =
    mission02.towelCartBucketsVerified.routedToBothBaths && m2Catalog.sideJob ? [m2Catalog.sideJob.rewardId] : [];
  const m2Record = recordMissionVictory(store, {
    missionId: 'ironbloom-02',
    difficulty: mission02.difficulty,
    durationSec: 940,
    paidSideJobRewardIds: m2PaidRewards,
    discoveries: toProfileDiscoveries(
      'ironbloom-02',
      mission02.debriefCarryover.discoveriesWitnessed,
      IRONBLOOM_02_DISCOVERIES
    ),
    storyFlags: {
      'ironbloom.m2_spare_ring_cast': mission02.debriefCarryover.spareRingCast,
      'ironbloom.m2_twelve_names_revealed': mission02.debriefCarryover.twelveMissingNamesRevealed,
      'ironbloom.m2_tack_bell_sample': mission02.debriefCarryover.tackBellSampleForMission04,
      'ironbloom.m2_footbridge_spotter_posted': mission02.debriefCarryover.footbridgeSpotterPosted,
    },
    timestampIso: '2026-10-12T06:50:00.000Z',
  });
  store = m2Record.store;

  // 5. Carryover & silent-play parity checks
  const expectedSpotter = expectedLaundryPreopened && mission02.towelCartBucketsVerified.routedToBothBaths;
  const carryoverVerification = Object.freeze({
    m1LaundryGateHonored: expectedLaundryPreopened
      ? mission02.laundryGateOpen
      : mission02.towelCartBucketsVerified.routedToBothBaths || !mission02.laundryGateOpen,
    m1FootbridgeSpotterHonored: mission02.footbridgeSpotterPosted === expectedSpotter,
    v1HatHonored: mission02.hatDisplayedOnFlywheel === expectedHat,
    v1BootInvoiceHonored: mission02.debriefCarryover.bootInvoiceNoted === expectedBootInvoice,
    zeroUnseenActorLeaks: mission01.unseenActorsHiddenBeforePitSight && mission02.unseenRaidersHiddenBeforeTrigger,
  });

  const m1Log = mission01.silentEvidenceLog;
  const m2Log = mission02.silentEvidenceLog;
  const homeLog = homeVisit1?.silentCaptions ?? [];
  const openingAndBroadcast1Captioned = openingSequence.silentCaptionParityOk;
  const mission01PairedHornsNoDepartureChime =
    !mission01.playsDepartureChime && m1Log.includes(IRONBLOOM_01_PRODUCTION_REFS.silentEquivalents.mayBrotherHorns);
  const mission01CosmeticSteamVisual =
    mission01.steamRemainedCosmetic && m1Log.includes(IRONBLOOM_01_PRODUCTION_REFS.silentEquivalents.steamCosmetic);
  const mission01TackHammerVisual = m1Log.includes(IRONBLOOM_01_PRODUCTION_REFS.silentEquivalents.tackHammering);
  const homeVisitCaptionedOrSkipped = homeVisit1 === null || homeLog.length >= 2;
  const mission02CraneJamVisual =
    mission02.craneBlocksVehiclesAllowsSingleFileDroids &&
    m2Log.includes(IRONBLOOM_02_PRODUCTION_REFS.silentEquivalents.craneJamSingleFile);
  const mission02CoolingSteelRailShiverVisual =
    mission02.coolingSteelShiverVisualShown &&
    m2Log.includes(IRONBLOOM_02_PRODUCTION_REFS.silentEquivalents.coolingSteelShiver);

  const silentAudit: IronbloomFirstShiftSilentAudit = Object.freeze({
    soundDisabled,
    openingAndBroadcast1Captioned,
    mission01PairedHornsNoDepartureChime,
    mission01CosmeticSteamVisual,
    mission01TackHammerVisual,
    homeVisitCaptionedOrSkipped,
    mission02CraneJamVisual,
    mission02CoolingSteelRailShiverVisual,
    decisionParity100Percent:
      openingAndBroadcast1Captioned &&
      mission01PairedHornsNoDepartureChime &&
      mission01CosmeticSteamVisual &&
      mission01TackHammerVisual &&
      homeVisitCaptionedOrSkipped &&
      mission02CraneJamVisual &&
      mission02CoolingSteelRailShiverVisual,
    totalCaptionLines: openingSequence.audioDescriptions.length + m1Log.length + homeLog.length + m2Log.length,
  });

  const journeyStateHash = computeCanonicalHash({
    label,
    seed,
    difficulty,
    homeVisitMode,
    m1Hash: mission01.stateHash,
    homeChoice: homeVisit1?.choiceId ?? null,
    m2Hash: mission02.stateHash,
    completed: store.commands.ironbloom.completedMissionIds,
    unlocked: store.commands.ironbloom.unlockedMissionIds,
    paidRewards: store.commands.ironbloom.paidSideJobRewardIds,
    discoveries: store.commands.ironbloom.discoveries.map((d) => d.id),
    storyFlags: store.commands.ironbloom.localStoryFlags,
  });

  return Object.freeze({
    label,
    seed,
    difficulty,
    soundDisabled,
    homeVisitMode,
    freshProfileVerified,
    openingSequence,
    mission01,
    mission01Grants: m1Record.grants,
    homeVisit1,
    homeLandmarksStable,
    chapter2EntryVerification,
    mission02,
    mission02Grants: m2Record.grants,
    carryoverVerification,
    silentAudit,
    storeAfterM1,
    storeBeforeM2,
    finalStore: store,
    finalProfile: store.commands.ironbloom,
    journeyStateHash,
  });
}

// ============================================================================
// Pre-Cast Checkpoint Restore & One-Time Witness/Reward Audit (#334 + #357)
// ============================================================================

export interface PreCastCheckpointRestoreOptions {
  readonly seed?: number;
  readonly difficulty?: CampaignDifficultyId;
  readonly defeatMode?: Exclude<Ironbloom02LossMode, 'none'>;
  readonly laundryGatePreopenedFromM1?: boolean;
}

export interface PreCastCheckpointRestoreReport {
  readonly checkpointId: 'ironbloom-02:cp:assembly-ready';
  readonly defeatMode: Exclude<Ironbloom02LossMode, 'none'>;
  readonly bundleVerifiedOk: boolean;
  readonly restartOptionsOffered: readonly string[];
  readonly preCastSimCampaignHash: string | null;
  readonly postRestoreSimCampaignHash: string | null;
  readonly defeatTriggeredBeforeRestore: boolean;
  readonly defeatReason: string | null;
  readonly preCastWitnessesPreservedOnRestore: boolean;
  readonly postCastWitnessClearedOnRestore: boolean;
  readonly restoredAttemptNumber: number;
  readonly bathRewardId: string;
  readonly duplicateBathRewardBlockedCount: number;
  readonly paidRewardIdsFinal: readonly string[];
  readonly finalWitnessIds: readonly string[];
  readonly finalWitnessesStrictlyUnique: boolean;
  readonly profileDoubleSubmitBlockedReward: boolean;
  readonly profileDiscoveryCount: number;
  readonly chapter2RosterPreservedAfterRestore: boolean;
  readonly finalOutcome: 'running' | 'victory' | 'defeat';
  readonly replayStateHashA: string;
  readonly replayStateHashB: string;
  readonly zeroStateHashDrift: boolean;
  readonly capturedBundle: CampaignCheckpointBundle;
}

interface PureCheckpointSimHarness extends CampaignCheckpointSimLike {
  tick: number;
  time: number;
  localTeam: number;
  playerTeam: number;
  gameOver: boolean;
  winner: number | null;
  winningTeam: number | null;
  winningAlliance: number | null;
  victoryReason: string | null;
  teams: Array<{
    id: number;
    faction: string;
    isHuman: boolean;
    defeated: boolean;
    surrendered: boolean;
    credits: number;
    alloy: number;
  }>;
  buildings: Array<{ id: number; type: string; team: number; hp: number; buildProgress: number; yardTier: number }>;
  units: Array<{ id: number; type: string; team: number; hp: number }>;
  campaignRuntime: CampaignScenarioEngine;
}

const PRE_CAST_DEFEAT_SPECS = [
  ['defeat:casting-bed-cold', 'campaign_defeat:casting_bed_cold', 'a_bed_went_cold'],
  ['defeat:foundry-yard-lost', 'campaign_defeat:foundry_yard_lost', 'foundry_yard_destroyed'],
] as const;

export function buildPreCastM2RuntimeDef(
  difficulty: CampaignDifficultyId,
  laundryGatePreopenedFromM1: boolean
): CampaignScenarioRuntimeDef {
  const m2Catalog = getCampaignMission('ironbloom-02')!;
  const bathSpec = m2Catalog.sideJob!;
  const initialRoads: Record<string, string> = {
    A2: laundryGatePreopenedFromM1 ? 'laundry_gate_open_from_m1' : 'laundry_gate_closed',
    C3: 'crane_aisle_open_all',
  };
  const bathJob = {
    spec: bathSpec,
    targetProgress: 2,
    parcelId: 'towel-cart-buckets',
    reward: {
      id: bathSpec.rewardId,
      summary: bathSpec.rewardSummary,
      sideJobId: bathSpec.id,
      storyFlags: { tack_bell_sample_collected: true },
    },
  };
  return createRuntimeScenarioFromMission(m2Catalog, {
    difficulty,
    initialState: { roadState: initialRoads },
    sideJobs: [bathJob],
    discoveries: IRONBLOOM_02_DISCOVERIES.map(({ id, coord, title, verbatimText }) => ({
      id,
      coord,
      title,
      summary: verbatimText,
      requiresFriendlyWitness: true,
    })),
    objectiveOverrides: {
      'ironbloom-02:bring-foundry-online': {
        requestCheckpointOnCompleteId: 'ironbloom-02:cp:assembly-ready',
        completeWhen: {
          kind: 'all',
          conditions: [
            { kind: 'flag_equals', flag: 'punch_in_complete', value: true },
            { kind: 'counter_at_least', counter: 'chalk_strikers_trained', min: 4 },
            { kind: 'flag_equals', flag: 'crane_aisle_guarded', value: true },
          ],
        },
      },
      'ironbloom-02:hold-casting-beds': {
        completeWhen: { kind: 'flag_equals', flag: 'spare_ring_cooled', value: true },
      },
    },
    defeatRules: PRE_CAST_DEFEAT_SPECS.map(([id, reason, flag]) => ({
      id,
      reason,
      when: { kind: 'flag_equals' as const, flag, value: true },
    })),
    triggers: [
      {
        id: 'trig:spare-ring-cooled',
        actions: [
          { kind: 'set_flag', flag: 'spare_ring_cooled', value: true },
          { kind: 'commit_irreversible', eventId: 'ironbloom-02:evt:casting-cooling-start' },
        ],
      },
    ],
  });
}

function createPureCheckpointSimHarness(
  engine: CampaignScenarioEngine,
  policy: CampaignChapterRosterPolicy
): PureCheckpointSimHarness {
  const sim: PureCheckpointSimHarness = {
    tick: 0,
    time: 0,
    localTeam: 0,
    playerTeam: 0,
    gameOver: false,
    winner: null,
    winningTeam: null,
    winningAlliance: null,
    victoryReason: null,
    teams: [
      { id: 0, faction: 'ironbloom', isHuman: true, defeated: false, surrendered: false, credits: 380, alloy: 0 },
      { id: 1, faction: 'rustborn', isHuman: false, defeated: false, surrendered: false, credits: 0, alloy: 0 },
    ],
    buildings: [
      { id: 1, type: 'yard', team: 0, hp: 4800, buildProgress: 1, yardTier: 1 },
      { id: 2, type: 'power', team: 0, hp: 1400, buildProgress: 1, yardTier: 1 },
      { id: 3, type: 'refinery', team: 0, hp: 2200, buildProgress: 1, yardTier: 1 },
      { id: 4, type: 'droidbay', team: 0, hp: 1800, buildProgress: 1, yardTier: 1 },
    ],
    units: [
      { id: 201, type: 'droid', team: 0, hp: 310 },
      { id: 202, type: 'droid', team: 0, hp: 310 },
      { id: 203, type: 'droid', team: 0, hp: 310 },
      { id: 204, type: 'droid', team: 0, hp: 310 },
    ],
    campaignRuntime: engine,
    serializeState() {
      return {
        v: SAVE_VERSION,
        mapgenVersion: 1,
        tick: sim.tick,
        time: sim.time,
        teams: JSON.parse(JSON.stringify(sim.teams)) as unknown[],
        buildings: JSON.parse(JSON.stringify(sim.buildings)) as unknown[],
        units: JSON.parse(JSON.stringify(sim.units)) as unknown[],
      };
    },
    restoreState(snap: Record<string, unknown>) {
      sim.tick = typeof snap.tick === 'number' ? snap.tick : 0;
      sim.time = typeof snap.time === 'number' ? snap.time : 0;
      if (Array.isArray(snap.teams)) {
        sim.teams = JSON.parse(JSON.stringify(snap.teams)) as PureCheckpointSimHarness['teams'];
      }
      if (Array.isArray(snap.buildings)) {
        sim.buildings = JSON.parse(JSON.stringify(snap.buildings)) as PureCheckpointSimHarness['buildings'];
      }
      if (Array.isArray(snap.units)) {
        sim.units = JSON.parse(JSON.stringify(snap.units)) as PureCheckpointSimHarness['units'];
      }
      return true;
    },
  };
  attachCampaignChapterRoster(sim, policy);
  return sim;
}

function stepHarness(
  sim: PureCheckpointSimHarness,
  cmds: readonly Omit<CampaignCommand, 'seq' | 'simTick'>[],
  ticks = 1
): void {
  for (let i = 0; i < ticks; i++) {
    sim.tick += 1;
    sim.time = Math.round(sim.tick * CAMPAIGN_SIM_DT * 1000) / 1000;
    const batch: CampaignCommand[] =
      i === 0
        ? cmds.map((c, idx) => ({ ...c, seq: sim.tick * 10 + idx + 1, simTick: sim.tick }) as CampaignCommand)
        : [];
    sim.campaignRuntime.step(CAMPAIGN_SIM_DT, batch);
  }
}

function replayPostCastSequence(
  sim: PureCheckpointSimHarness,
  bathRewardId: string,
  director: CampaignPatrolDirector
): void {
  // Attempt to claim the one-time bath reward again -> MUST be blocked!
  stepHarness(sim, [{ kind: 'reward.grant', payload: { rewardId: bathRewardId } }]);
  // Re-witness an already-witnessed pre-cast discovery -> must stay deduplicated!
  stepHarness(sim, [
    {
      kind: 'discovery.witness',
      payload: { discoveryId: 'disc:m2:b3-foreman-chalkboard', witnessUnitId: 201, witnessLabel: 'K-9 #1' },
    },
  ]);
  // Witness remaining two post-cast discoveries cleanly once each
  stepHarness(sim, [
    {
      kind: 'discovery.witness',
      payload: { discoveryId: 'disc:m2:e5-memorial-enamel', witnessUnitId: 202, witnessLabel: 'K-9 #2' },
    },
    {
      kind: 'discovery.witness',
      payload: { discoveryId: 'disc:m2:d5-canteen-order-book', witnessUnitId: 203, witnessLabel: 'K-9 #3' },
    },
  ]);
  // Survive three raids + C3 crane jam + complete cooled cast
  director.emitPublicEvent('public:m2:raid-west-sample', 'Two scrap runners cross B2.', 'Scrap lifted.');
  director.emitPublicEvent('public:m2:raid-east-repo', 'Second whistle: repo cart at D2.', 'Brass whistle.');
  director.emitPublicEvent('public:m2:raid-final-crane-jam', 'Crane jams across C3.', 'Crane brake grind.');
  stepHarness(
    sim,
    [
      { kind: 'state.road', payload: { roadId: 'C3', state: 'crane_jammed_infantry_single_file_only' } },
      { kind: 'trigger.fire', payload: { triggerId: 'trig:spare-ring-cooled' } },
    ],
    4
  );
}

/**
 * Rehearses saving the pre-cast checkpoint (`ironbloom-02:cp:assembly-ready`), failing during the cast,
 * restoring via `#334` `CampaignCheckpointBundle`, and proving exact witnesses, one-time rewards paid
 * strictly once, Chapter 2 roster preservation, and zero state-hash drift across repeated restores.
 */
export function rehearsePreCastCheckpointRestore(
  options: PreCastCheckpointRestoreOptions = {}
): PreCastCheckpointRestoreReport {
  const seed = options.seed ?? 40102;
  const difficulty: CampaignDifficultyId = options.difficulty ?? 'standard';
  const defeatMode: Exclude<Ironbloom02LossMode, 'none'> = options.defeatMode ?? 'bed_cold';
  const laundryGatePreopenedFromM1 = Boolean(options.laundryGatePreopenedFromM1);

  const m2Catalog = getCampaignMission('ironbloom-02')!;
  const bathSpec = m2Catalog.sideJob!;
  const runtimeDef = buildPreCastM2RuntimeDef(difficulty, laundryGatePreopenedFromM1);
  const policy = resolveCampaignChapterRoster('ironbloom', 2, { team: 0, detachmentOnly: false });
  const engine = new CampaignScenarioEngine(runtimeDef, { seed, difficulty, playerTeam: 0 });
  const sim = createPureCheckpointSimHarness(engine, policy);

  // 1. Punch in + complete Two Baths + witness 2 pre-cast discoveries (leaving 2 for post-cast!)
  stepHarness(sim, [
    { kind: 'state.flag', payload: { flag: 'punch_in_complete', value: true } },
    { kind: 'state.counter', payload: { counter: 'chalk_strikers_trained', value: 4, mode: 'set' } },
    { kind: 'side_job.accept', payload: { sideJobId: bathSpec.id, unitId: 201 } },
    { kind: 'side_job.progress', payload: { sideJobId: bathSpec.id, stepId: 'warm-bath', summary: 'Warm to A2' } },
    { kind: 'side_job.progress', payload: { sideJobId: bathSpec.id, stepId: 'cold-bath', summary: 'Cold to D5' } },
    {
      kind: 'discovery.witness',
      payload: { discoveryId: 'disc:m2:b3-foreman-chalkboard', witnessUnitId: 201, witnessLabel: 'K-9 #1' },
    },
    {
      kind: 'discovery.witness',
      payload: { discoveryId: 'disc:m2:e4-refuge-scale-94', witnessUnitId: 202, witnessLabel: 'K-9 #2' },
    },
  ]);

  // Guard C3 crane aisle -> saves pre-cast checkpoint `ironbloom-02:cp:assembly-ready`!
  stepHarness(sim, [{ kind: 'state.flag', payload: { flag: 'crane_aisle_guarded', value: true } }], 2);
  const preCastSimCampaignHash = computeSimCampaignHash(sim);

  const capturedBundle = captureCampaignCheckpointBundle(sim, {
    checkpointId: 'ironbloom-02:cp:assembly-ready',
    label: 'Relief shift manned on crane aisle',
    beforeIrreversibleEventId: 'ironbloom-02:evt:casting-cooling-start',
  });
  const serializedBundle = serializeCampaignCheckpointBundle(capturedBundle);
  const verified = verifyCampaignCheckpointBundle(serializedBundle, 'ironbloom-02');
  const cpStore = saveCampaignCheckpointToStore(createCampaignCheckpointStore(), capturedBundle, { serialize: true });
  const restartRes = resolveRestartOptions(cpStore, 'ironbloom-02');

  // 2. Advance past checkpoint, witness a post-cast discovery, and trigger authored defeat
  stepHarness(sim, [
    {
      kind: 'discovery.witness',
      payload: { discoveryId: 'disc:m2:e5-memorial-enamel', witnessUnitId: 202, witnessLabel: 'K-9 #2' },
    },
    {
      kind: 'state.flag',
      payload: {
        flag: defeatMode === 'bed_cold' ? 'a_bed_went_cold' : 'foundry_yard_destroyed',
        value: true,
      },
    },
  ]);
  const defeatSnap = engine.serializeState();
  const defeatTriggeredBeforeRestore = defeatSnap.outcome === 'defeat';
  const defeatReason = defeatSnap.outcomeReason;

  // 3. Restore from serialized pre-cast checkpoint bundle (Attempt #2)
  const restoredRes = restoreCampaignCheckpointBundle(sim, serializedBundle, {
    expectedMissionId: 'ironbloom-02',
    isRetry: true,
  });
  const postRestoreSnap = sim.campaignRuntime.serializeState();
  const postRestoreSimCampaignHash = computeSimCampaignHash(sim);
  const preCastWitnessesPreservedOnRestore =
    postRestoreSnap.discoveryOrder.includes('disc:m2:b3-foreman-chalkboard') &&
    postRestoreSnap.discoveryOrder.includes('disc:m2:e4-refuge-scale-94');
  const postCastWitnessClearedOnRestore = !postRestoreSnap.discoveryOrder.includes('disc:m2:e5-memorial-enamel');

  const ch3RejectedAfterRestore =
    getCampaignNetCommandFailureReason(sim, 0, 'placeBuilding', { type: 'factory' }) !== null &&
    getCampaignNetCommandFailureReason(sim, 0, 'trainUnit', { type: 'tank' }) !== null &&
    getCampaignNetCommandFailureReason(sim, 0, 'placeBuilding', { type: 'power' }) === null;

  // 4. Replay through raids, duplicate reward attempt, witnesses, and cast completion
  const eventsBeforeReplay = sim.campaignRuntime.getRuntimeEvents().length;
  const directorA = new CampaignPatrolDirector(buildIronbloom02Encounters(), {
    seed,
    difficulty,
    bus: sim.campaignRuntime.bus,
  });
  replayPostCastSequence(sim, bathSpec.rewardId, directorA);

  const finalSnapA = sim.campaignRuntime.serializeState();
  const blockedDuplicateEvents = sim.campaignRuntime
    .getRuntimeEvents()
    .slice(eventsBeforeReplay)
    .filter((e) => e.kind === 'reward.blocked_duplicate' && e.payload.rewardId === bathSpec.rewardId);
  const replayStateHashA = computeCanonicalHash({
    objectives: finalSnapA.objectives,
    discoveries: finalSnapA.discoveryOrder,
    paidRewards: finalSnapA.paidRewardIds,
    flags: finalSnapA.flags,
    roadState: finalSnapA.roadState,
    outcome: finalSnapA.outcome,
  });

  // 5. Second clean restore into a fresh harness -> verify bit-identical replay hash (zero drift!)
  const engineB = new CampaignScenarioEngine(runtimeDef, { seed, difficulty, playerTeam: 0 });
  const simB = createPureCheckpointSimHarness(engineB, policy);
  restoreCampaignCheckpointBundle(simB, serializedBundle, { expectedMissionId: 'ironbloom-02', isRetry: true });
  const directorB = new CampaignPatrolDirector(buildIronbloom02Encounters(), {
    seed,
    difficulty,
    bus: simB.campaignRuntime.bus,
  });
  replayPostCastSequence(simB, bathSpec.rewardId, directorB);
  const finalSnapB = simB.campaignRuntime.serializeState();
  const replayStateHashB = computeCanonicalHash({
    objectives: finalSnapB.objectives,
    discoveries: finalSnapB.discoveryOrder,
    paidRewards: finalSnapB.paidRewardIds,
    flags: finalSnapB.flags,
    roadState: finalSnapB.roadState,
    outcome: finalSnapB.outcome,
  });

  // 6. Verify CampaignProfileStore records witnesses and one-time bath reward strictly once even on double submit
  let profStore = createFreshCampaignProfileStore('2026-10-12T06:00:00.000Z');
  profStore = recordMissionVictory(profStore, {
    missionId: 'ironbloom-01',
    timestampIso: '2026-10-12T06:20:00.000Z',
  }).store;
  const witnessedProfileEntries = toProfileDiscoveries(
    'ironbloom-02',
    finalSnapA.discoveryOrder,
    IRONBLOOM_02_DISCOVERIES
  );
  const firstSubmit = recordMissionVictory(profStore, {
    missionId: 'ironbloom-02',
    paidSideJobRewardIds: finalSnapA.paidRewardIds,
    discoveries: witnessedProfileEntries,
    timestampIso: '2026-10-12T06:50:00.000Z',
  });
  const secondSubmit = recordMissionVictory(firstSubmit.store, {
    missionId: 'ironbloom-02',
    paidSideJobRewardIds: finalSnapA.paidRewardIds,
    discoveries: witnessedProfileEntries,
    timestampIso: '2026-10-12T06:55:00.000Z',
  });

  return Object.freeze({
    checkpointId: 'ironbloom-02:cp:assembly-ready',
    defeatMode,
    bundleVerifiedOk: verified.ok && restoredRes.ok,
    restartOptionsOffered: Object.freeze([...restartRes.options]),
    preCastSimCampaignHash,
    postRestoreSimCampaignHash,
    defeatTriggeredBeforeRestore,
    defeatReason,
    preCastWitnessesPreservedOnRestore,
    postCastWitnessClearedOnRestore,
    restoredAttemptNumber: postRestoreSnap.attemptNumber,
    bathRewardId: bathSpec.rewardId,
    duplicateBathRewardBlockedCount: blockedDuplicateEvents.length,
    paidRewardIdsFinal: Object.freeze([...finalSnapA.paidRewardIds]),
    finalWitnessIds: Object.freeze([...finalSnapA.discoveryOrder]),
    finalWitnessesStrictlyUnique:
      finalSnapA.discoveryOrder.length === 4 &&
      new Set(finalSnapA.discoveryOrder).size === finalSnapA.discoveryOrder.length,
    profileDoubleSubmitBlockedReward:
      firstSubmit.grants.newlyPaidSideJobRewardIds.includes(bathSpec.rewardId) &&
      secondSubmit.grants.newlyPaidSideJobRewardIds.length === 0 &&
      secondSubmit.grants.blockedDuplicateSideJobRewardIds.includes(bathSpec.rewardId),
    profileDiscoveryCount: secondSubmit.profile.discoveries.length,
    chapter2RosterPreservedAfterRestore: ch3RejectedAfterRestore,
    finalOutcome: finalSnapA.outcome,
    replayStateHashA,
    replayStateHashB,
    zeroStateHashDrift: replayStateHashA === replayStateHashB,
    capturedBundle,
  });
}

// ============================================================================
// Named Rehearsal Presets & Canonical Keyboard Traversal Contract (#401)
// ============================================================================

export const IRONBLOOM_FIRST_SHIFT_PRESETS: Readonly<Record<string, IronbloomFirstShiftRehearsalOptions>> =
  Object.freeze({
    fullBeginner: {
      label: 'full-beginner-ironbloom-shift',
      seed: 40101,
      difficulty: 'standard',
      broadcastMode: 'watch_full',
      soundDisabled: false,
      homeVisitMode: 'complete_visit',
      homeVisit1: { approach: 'leave_lane_open', outcome: 'return-to-clerk' },
      mission01: {
        discoveryOrder: 'may_first',
        pitResolution: 'wheel_trade',
        sideJobMode: 'deliver_tins_and_catch_thief',
        escortMode: 'full_party',
        witnessAllLocalDiscoveries: true,
        pauseTackRepairMidway: true,
      },
      mission02: {
        openingOrder: 'power_first',
        placeAssemblyInOverpressureRange: true,
        bathMode: 'route_both_baths',
        repoMode: 'settle_with_sample',
        witnessAllLocalDiscoveries: true,
        simulateEmptyBedRecovery: true,
      },
    },
    noLunchDirectDeparture: {
      label: 'no-lunch-direct-departure',
      seed: 40102,
      difficulty: 'standard',
      broadcastMode: 'skip_both',
      soundDisabled: false,
      homeVisitMode: 'skip_direct',
      mission01: {
        discoveryOrder: 'may_first',
        pitResolution: 'wheel_trade',
        sideJobMode: 'none',
        escortMode: 'truck_only_finish',
        witnessAllLocalDiscoveries: false,
      },
      mission02: {
        openingOrder: 'refinery_first',
        placeAssemblyInOverpressureRange: false,
        bathMode: 'none',
        repoMode: 'clear_escorts',
        witnessAllLocalDiscoveries: false,
      },
    },
    noLunchDeclinedHome: {
      label: 'no-lunch-declined-home',
      seed: 40103,
      difficulty: 'standard',
      broadcastMode: 'skip_both',
      soundDisabled: false,
      homeVisitMode: 'decline_at_office',
      mission01: {
        discoveryOrder: 'brother_first',
        pitResolution: 'jack_rescue',
        sideJobMode: 'none',
        escortMode: 'single_droid_finish',
        witnessAllLocalDiscoveries: false,
      },
      mission02: {
        openingOrder: 'power_first',
        placeAssemblyInOverpressureRange: true,
        bathMode: 'none',
        repoMode: 'clear_escorts',
        witnessAllLocalDiscoveries: false,
      },
    },
    silentBeginner: {
      label: 'silent-beginner-ironbloom-shift',
      seed: 40104,
      difficulty: 'standard',
      broadcastMode: 'watch_full',
      soundDisabled: true,
      reducedMotion: true,
      homeVisitMode: 'complete_visit',
      homeVisit1: { approach: 'block_lane_follow_moths', outcome: 'press-hook' },
      mission01: {
        discoveryOrder: 'may_first',
        pitResolution: 'wheel_trade',
        sideJobMode: 'deliver_tins_and_catch_thief',
        escortMode: 'full_party',
        witnessAllLocalDiscoveries: true,
        pauseTackRepairMidway: true,
        silentPlaythrough: true,
      },
      mission02: {
        openingOrder: 'refinery_first',
        placeAssemblyInOverpressureRange: true,
        bathMode: 'wrong_pair_swap_at_canteen',
        repoMode: 'settle_with_sample',
        witnessAllLocalDiscoveries: true,
        simulateFirstHaulerLossAndReissue: true,
        simulateEmptyBedRecovery: true,
        silentPlaythrough: true,
      },
    },
  });

export interface FirstShiftKeyboardStep {
  readonly stage: string;
  readonly surface: string;
  readonly keys: readonly string[];
  readonly expectedFocusAndOutcome: string;
}

export const IRONBLOOM_FIRST_SHIFT_KEYBOARD_STEPS: readonly FirstShiftKeyboardStep[] = Object.freeze([
  {
    stage: 'Main Menu -> Campaign Desk',
    surface: 'FrontMenuController + FrontCampaignController',
    keys: ['ArrowUp', 'Enter', 'ArrowDown', 'Home', 'Enter'],
    expectedFocusAndOutcome:
      'Reaches #btn-front-campaign, opens 5-command desk focused on Ironbloom (tabIndex=0), moves focus to START COMMAND.',
  },
  {
    stage: 'Desk Difficulty & Layered Escape',
    surface: 'FrontCampaignController',
    keys: ['ArrowRight', 'ArrowLeft', 'Escape'],
    expectedFocusAndOutcome:
      'Switches difficulty with roving radio group; Escape exits desk cleanly and restores focus to #btn-front-campaign.',
  },
  {
    stage: 'Opening Film & Broadcast 1',
    surface: 'CampaignBroadcastStage',
    keys: ['Space', 'Space', 'Escape', 'Escape'],
    expectedFocusAndOutcome:
      'Space pauses and resumes intact-Vesper film; first Escape skips to identical mandatory briefing card; second Escape closes stage.',
  },
  {
    stage: 'Pre-Play Briefing Modal',
    surface: 'CampaignHudController (briefing)',
    keys: ['Tab', 'Shift+Tab', 'Escape'],
    expectedFocusAndOutcome:
      'Focus lands on DEPLOY, Tab wraps strictly inside modal, Escape deploys and unpauses scenario clock with focus on Briefing Book toggle.',
  },
  {
    stage: 'Live HUD Briefing Book Drawer',
    surface: 'CampaignHudController (live + book)',
    keys: ['b', 'ArrowRight', 'ArrowRight', 'Home', 'Tab', 'Escape'],
    expectedFocusAndOutcome:
      'B opens Briefing Book focused on Orders tab; arrows rove Orders -> Discoveries -> Audio Log; Escape closes drawer restoring focus to btnBookToggle.',
  },
  {
    stage: 'Defeat Retry & Victory Debrief Modals',
    surface: 'CampaignHudController (defeat + debrief)',
    keys: ['Tab', 'Enter', 'Tab', 'Escape'],
    expectedFocusAndOutcome:
      'Defeat focuses Retry Checkpoint and traps Tab; Victory Debrief focuses Proceed CTA, traps Tab, and Escape focuses Command Desk button.',
  },
]);

export const IRONBLOOM_FIRST_SHIFT_MAP_SPECS = Object.freeze({
  mission01: 'campaign_ironbloom_01_sand_fan',
  home: 'campaign_ironbloom_home_time_office',
  mission02: IRONBLOOM_02_MAP_SPEC.id,
});
