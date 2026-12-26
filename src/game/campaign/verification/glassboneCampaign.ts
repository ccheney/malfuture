import { SAVE_VERSION } from '../../sim/saveVersion.js';
/**
 * End-to-End Glassbone Collective Campaign Verifier (#405).
 *
 * Connects all nine authored Glassbone missions (`glassbone-01`..`glassbone-09`) and
 * all three Dead-Letter Office home visits (`glassbone-visit-1`..`3`) to the real
 * `CampaignProfileStore`, `CampaignBroadcastPlayer`, Civilian Archive reader,
 * `CampaignCheckpointBundleStore`, and `#402` `FractureStageController`:
 *
 *   1. Zero-history full 9-mission + 3-visit playthrough AND no-side-favors / all-visits-declined
 *      playthrough with per-chapter completion, earned plans, historical replay limits,
 *      broadcast beat alignment, and civilian archive spoiler checks.
 *   2. Winning/discovered AND missed-discovery continuity verification for all five Glassbone
 *      threads: medicine signature, Rill, the false street, Pell, and the price of the lesson.
 *   3. Mid-campaign saved failure -> replay earlier mission under historical limits -> resume and
 *      finish current mission -> compare Glassbone 09 handoff directly against #402 joint command.
 *   4. Deterministic smallest-surviving-force vs prepared-army route & timing rehearsal across M1..M9.
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine, ui, factionLore, or i18n imports.
 */

import {
  createArchiveLedger,
  projectArchiveReaderView,
  recordArchiveEncounter,
  recoverMissedArchiveItem,
  syncArchiveLedgerToProfile,
  type ArchiveEncounterLedger,
  type ArchiveReaderContext,
} from '../archive/index.js';
import { CampaignBroadcastPlayer } from '../broadcasts/index.js';
import { getCampaignMission } from '../catalog.js';
import {
  attachCampaignChapterRoster,
  getCampaignChapterRoster,
  resolveCampaignChapterRoster,
} from '../chapterRoster.js';
import {
  captureCampaignCheckpointBundle,
  createCampaignCheckpointStore,
  resolveRestartOptions,
  restoreCampaignCheckpointBundle,
  saveCampaignCheckpointToStore,
  type CampaignCheckpointSimLike,
} from '../checkpoints.js';
import { ORIGINAL_CORE_ID } from '../coreRelay/index.js';
import {
  DEAD_LETTER_OFFICE_ART_HOOKS,
  GLASSBONE_01_MISSION,
  GLASSBONE_02_MISSION,
  GLASSBONE_03_MISSION,
  GLASSBONE_04_MISSION,
  GLASSBONE_05_MISSION,
  GLASSBONE_06_MISSION,
  GLASSBONE_07_MISSION,
  GLASSBONE_08_MISSION,
  GLASSBONE_09_MISSION,
  GLASSBONE_MISSIONS,
  evaluateGlassbone01Mechanics,
  evaluateGlassbone02Mechanics,
  evaluateGlassbone03Mechanics,
  evaluateGlassbone04Mechanics,
  evaluateGlassbone05Mechanics,
  evaluateGlassbone06Mechanics,
  evaluateGlassbone07Mechanics,
  evaluateGlassbone08Mechanics,
  evaluateGlassbone09Mechanics,
  listGlassboneHomeFavorSummary,
  openGlassboneDeadLetterOffice,
  resolveDeadLetterOfficeStage,
  type DeadLetterOfficeStageId,
  type OutdoorScreenState,
  type PellChairPosition,
  type StreetSlideId,
} from '../content/glassbone/index.js';
import { rehearseAuthoredMission, type AuthoredCampaignMission } from '../content/missionKit.js';
import { CAMPAIGN_ENDING } from '../ending.js';
import {
  FRACTURE_SEQUENCE_STAGE_ORDER,
  FRACTURE_THREE_NOTE_CHIME_CUE_ID,
  FractureStageController,
  validateFractureStageContracts,
} from '../finale/index.js';
import {
  createFreshCampaignProfileStore,
  markActiveRunsInterrupted,
  recordLastFreightCard,
  recordMissionVictory,
  resolveHomeVisitHistoricalPlans,
  resolveMissionHistoricalPlans,
  resolvePlaySessionPlans,
  revisitHomeVisit,
  startCampaignRun,
  updateActiveRunCheckpoint,
  type CampaignProfileStore,
} from '../profiles.js';
import type {
  CampaignRehearsalDetachmentUnit,
  CampaignRehearsalForceConfig,
  CampaignRehearsalStep,
} from '../rehearsal/types.js';
import { CampaignScenarioEngine, computeCanonicalHash, createRuntimeScenarioFromMission } from '../runtime/index.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  makeMissionId,
  type CampaignBroadcastId,
  type CampaignChapterPlans,
  type CampaignDay,
  type CampaignHomeVisitId,
  type CampaignHomeVisitIndex,
  type CampaignHomeVisitRecordState,
  type CampaignMissionDef,
  type CampaignMissionId,
  type CampaignMissionIndex,
} from '../types.js';

export type GlassbonePlaythroughMode = 'full_visits_and_favors' | 'no_side_favors';

export type GlassboneContinuityThreadId =
  | 'medicine_signature'
  | 'rill'
  | 'false_street'
  | 'pell'
  | 'price_of_the_lesson';

export interface GlassboneChapterReplayAudit {
  readonly missionId: CampaignMissionId;
  readonly missionIndex: CampaignMissionIndex;
  readonly day: CampaignDay;
  readonly completedCountAfter: number;
  readonly unlockedCountAfter: number;
  readonly standingMaxYardTier: 0 | 1 | 2 | 3 | 4;
  readonly standingPlanHash: string;
  readonly historicalMissionLimitsIntact: boolean;
  readonly historicalVisitLimitsIntact: boolean;
  readonly earlierReplayRestricted: boolean;
  readonly broadcastsPlayedAtBeat: readonly CampaignBroadcastId[];
  readonly archiveRecordedIds: readonly string[];
  readonly archiveFutureSpoilerBlocked: boolean;
  readonly missionOutcome: 'running' | 'victory' | 'defeat';
  readonly missionStateHash: string;
  readonly futurePlansLeaked: readonly string[];
  readonly passed: boolean;
}

export interface GlassboneHomeVisitAudit {
  readonly visitId: CampaignHomeVisitId;
  readonly visitIndex: CampaignHomeVisitIndex;
  readonly resolution: 'completed' | 'declined';
  readonly stageId: DeadLetterOfficeStageId;
  readonly pellChairPosition: PellChairPosition;
  readonly mapValid: boolean;
  readonly historicalChapterIndex: CampaignMissionIndex;
  readonly historicalMaxYardTier: 0 | 1 | 2 | 3 | 4;
  readonly recordedState: CampaignHomeVisitRecordState;
  readonly archivedFromDecline: boolean;
  readonly choiceId: string | null;
  readonly passed: boolean;
}

export interface GlassboneCampaignPlaythroughReport {
  readonly mode: GlassbonePlaythroughMode;
  readonly startedFromZeroHistory: boolean;
  readonly otherCommandsUntouched: boolean;
  readonly broadcastOrderPlayed: readonly CampaignBroadcastId[];
  readonly chapters: readonly GlassboneChapterReplayAudit[];
  readonly homeVisits: readonly GlassboneHomeVisitAudit[];
  readonly archivePreFractureBlocksPostFracture: boolean;
  readonly archiveEarlyReplayHidesFuture: boolean;
  readonly archivePostFractureUnlocked: boolean;
  readonly postM5PellChairAtPlatformEnd: boolean;
  readonly postEndingStageId: DeadLetterOfficeStageId;
  readonly postEndingSouthLaneState: OutdoorScreenState;
  readonly postEndingMusicCueId: string;
  readonly declinedVisitRevisitPreservedRecord: boolean;
  readonly liftOptionId: string;
  readonly standingEarnedPlansFinal: CampaignChapterPlans;
  readonly paidSideJobRewardIds: readonly string[];
  readonly finalStore: CampaignProfileStore;
  readonly errors: readonly string[];
  readonly allPassed: boolean;
}

export interface GlassboneContinuityThreadAudit {
  readonly threadId: GlassboneContinuityThreadId;
  readonly title: string;
  readonly winningVariantSummary: string;
  readonly missedDiscoveryVariantSummary: string;
  readonly winningChecks: Readonly<Record<string, boolean>>;
  readonly missedDiscoveryChecks: Readonly<Record<string, boolean>>;
  readonly winningPassed: boolean;
  readonly missedDiscoveryPassed: boolean;
  readonly passed: boolean;
}

export interface GlassboneFailureReplayResumeReport {
  readonly failureMissionId: CampaignMissionId;
  readonly replayedMissionId: CampaignMissionId;
  readonly savedCheckpointId: string;
  readonly failureRecordedAsDefeat: boolean;
  readonly activeRunMarkedInterrupted: boolean;
  readonly restartOffersCheckpointAndFresh: boolean;
  readonly replayHistoricalChapterIndex: CampaignMissionIndex;
  readonly replayRestrictedComparedToStanding: boolean;
  readonly replayMaxYardTier: 0 | 1 | 2 | 3 | 4;
  readonly replayArchiveEffectiveDay: number | 'post-fracture';
  readonly replayArchiveHiddenFutureCount: number;
  readonly replayDuplicateRewardBlocked: boolean;
  readonly laterMissionsPreserved: readonly CampaignMissionId[];
  readonly standingPlansPreservedAtChapter7: boolean;
  readonly earlierHomeChoicesPreserved: boolean;
  readonly existingStoryFlagsPreserved: boolean;
  readonly activeRunCheckpointPreservedAfterReplay: boolean;
  readonly checkpointRestoreSucceeded: boolean;
  readonly resumedAttemptNumber: number;
  readonly resumedChapterRosterIndex: CampaignMissionIndex | null;
  readonly resumedMissionFinishedVictory: boolean;
  readonly campaignFinishedThroughM9: boolean;
  readonly interruptedStoreSnapshot: CampaignProfileStore;
  readonly finalStoreSnapshot: CampaignProfileStore;
  readonly passed: boolean;
}

export interface GlassboneHandoffComparisonReport {
  readonly glassbone09MechanicPassed: boolean;
  readonly fractureContractsValid: boolean;
  readonly coreIdMatches: boolean;
  readonly liftTimestampMatches: boolean;
  readonly handoffTimestampMatches: boolean;
  readonly jointControlTimestampMatches: boolean;
  readonly outgoingCarrierMatches: boolean;
  readonly incomingReceiverMatches: boolean;
  readonly chronologicalOtherLegsMatch: boolean;
  readonly allOtherDispatchesZeroRemoteSight: boolean;
  readonly pellDayOneWitnessMatches: boolean;
  readonly callsignMatches: boolean;
  readonly signalRoadMatches: boolean;
  readonly thirdNoteAbsentInM9: boolean;
  readonly thirdNoteUnlockedOnlyInFracture: boolean;
  readonly horizonProgressionIntactRisingFractured: boolean;
  readonly nonDockingInteractionsHeldNearSide: boolean;
  readonly explicitDockCompletedAllSixStages: boolean;
  readonly mismatches: readonly string[];
  readonly passed: boolean;
}

export interface GlassboneForceRunMetrics {
  readonly forcePreset: 'minimum_surviving' | 'standard';
  readonly forceLabel: string;
  readonly unitCount: number;
  readonly survivingUnitCount: number;
  readonly credits: number;
  readonly alloy: number;
  readonly outcome: 'running' | 'victory' | 'defeat';
  readonly finalTick: number;
  readonly elapsedBattleTimeSec: number;
  readonly pausedBriefingSec: number;
  readonly exploredCoverageRatio: number;
  readonly reachableMandatoryCount: number;
  readonly totalMandatoryCount: number;
  readonly futurePlansLeaked: readonly string[];
  readonly diagnosticsErrorCount: number;
  readonly stateHash: string;
  readonly deterministicRepeatMatch: boolean;
}

export interface GlassboneForceTimingObservation {
  readonly missionId: CampaignMissionId;
  readonly missionIndex: CampaignMissionIndex;
  readonly title: string;
  readonly day: CampaignDay;
  readonly sheetDurationMinutes: readonly [number, number];
  readonly smallestSurviving: GlassboneForceRunMetrics;
  readonly preparedArmy: GlassboneForceRunMetrics;
  readonly timingDeltaSec: number;
  readonly routeNotes: string;
  readonly proseAdjustmentNeeded: false;
  readonly passed: boolean;
}

export interface GlassboneFullCampaignVerificationReport {
  readonly fullPlaythrough: GlassboneCampaignPlaythroughReport;
  readonly noFavorsPlaythrough: GlassboneCampaignPlaythroughReport;
  readonly standingPlansIdenticalAcrossModes: boolean;
  readonly continuityThreads: readonly GlassboneContinuityThreadAudit[];
  readonly failureReplayResume: GlassboneFailureReplayResumeReport;
  readonly handoffComparison: GlassboneHandoffComparisonReport;
  readonly forceTimings: readonly GlassboneForceTimingObservation[];
  readonly allPassed: boolean;
  readonly summaryHash: string;
}

// ============================================================================
// Deterministic Fixtures & Shared Pure Helpers
// ============================================================================

const STREET_FISH_AND_TRAM: readonly [StreetSlideId, StreetSlideId, StreetSlideId, StreetSlideId, StreetSlideId] =
  Object.freeze(['fish_seller', 'tied_dog', 'tram_stop', 'dry_cleaner_awning', 'freight_lift']);

const STREET_BACK_ALLEY: readonly [StreetSlideId, StreetSlideId, StreetSlideId, StreetSlideId, StreetSlideId] =
  Object.freeze(['fish_seller', 'back_alley', 'dry_cleaner_awning', 'freight_lift', 'tram_stop']);

const STREET_SILENT_COMEDY: readonly [StreetSlideId, StreetSlideId, StreetSlideId, StreetSlideId, StreetSlideId] =
  Object.freeze(['tram_stop', 'fish_seller', 'tied_dog', 'freight_lift', 'dry_cleaner_awning']);

const GLASSBONE_ARCHIVE_BY_CHAPTER: Readonly<Record<CampaignMissionIndex, readonly string[]>> = Object.freeze({
  1: Object.freeze(['exchange-chrome-optics', 'late-spill', 'press-day-01']),
  2: Object.freeze(['ships-reel-d', 'exchange-index', 'press-day-02']),
  3: Object.freeze(['late-laundromat-ferry', 'press-day-03']),
  4: Object.freeze(['press-day-05']),
  5: Object.freeze(['press-day-06']),
  6: Object.freeze(['press-day-08']),
  7: Object.freeze(['higher-lease-68', 'higher-dispatch-day10', 'press-day-10']),
  8: Object.freeze(['press-day-11']),
  9: Object.freeze(['press-day-12']),
});

const GLASSBONE_PREPARED_EXTRA_UNIT_TYPE: Readonly<Record<CampaignMissionIndex, string | null>> = Object.freeze({
  1: null,
  2: 'droid',
  3: 'tank',
  4: 'engineer',
  5: 'tank',
  6: 'skimmer',
  7: 'empwalker',
  8: null,
  9: 'empwalker',
});

const GLASSBONE_ROUTE_NOTES: Readonly<Record<CampaignMissionIndex, string>> = Object.freeze({
  1: 'Solo hand-mirror relay from B5->D4 lets one damaged Delta-Bike beat the 5x30s backup lamps; prepared pair adds Salt Alley dry pressing.',
  2: 'Minimum skimmer staffing holds two dawn counters across the 90s Pink Landing surge; prepared army runs full hover pairs plus Rill bottle match.',
  3: 'Single surviving runner clears two lots via mixed intercept and lifts research clock; prepared force buys early racks via Salvage Relays.',
  4: 'Damaged Node recovers a missed archive print on lap 2 and clears the yellow rail before VOID; prepared wing uses Ghost Railway bypass.',
  5: 'Minimal surviving detachment guides one volunteer per branch along lit plinths; prepared army pairs chosen doctrine with capsule pebbles.',
  6: 'Single cracked-lens Dart sounds three real submerged eyes and beats the seizure launch; prepared fleet builds island Shard-Cache cover.',
  7: 'Smallest squad captures South/East/High boxes sequentially for lap-3 diversion; prepared force adds Halo Null-Stalker air screen off-rail.',
  8: 'One surviving Node + Pell lights all four flights with roof reserves untouched; prepared detachment uses Veil Manta ferry before ion closure.',
  9: 'Single Bell-carrying Node + fast bike opens all three shutters from behind for 04:19 Chitin handoff; prepared wing splits Wraiths through bays.',
});

function isoAt(dayOffset: number, hour: number, minute: number): string {
  const d = String(1 + dayOffset).padStart(2, '0');
  const h = String(hour).padStart(2, '0');
  const m = String(minute).padStart(2, '0');
  return `2026-12-${d}T${h}:${m}:00.000Z`;
}

function plansEqual(a: CampaignChapterPlans, b: CampaignChapterPlans): boolean {
  return computeCanonicalHash(a) === computeCanonicalHash(b);
}

function playBroadcastToCompletion(
  player: CampaignBroadcastPlayer,
  broadcastId: CampaignBroadcastId
): { readonly status: string; readonly voteDelivered: boolean; readonly horizonIntact: boolean } {
  const script = player.play(broadcastId, { commandId: 'glassbone' });
  const endState = player.advance(script.totalDurationMs + 100);
  return {
    status: endState.status,
    voteDelivered: script.voteDelivered,
    horizonIntact: script.horizonState === 'intact' && script.beats.every((b) => b.horizonState === 'intact'),
  };
}

function checkOtherCommandsUntouched(store: CampaignProfileStore): boolean {
  for (const cid of CAMPAIGN_COMMAND_ORDER) {
    if (cid === 'glassbone') continue;
    const p = store.commands[cid];
    if (
      p.completedMissionIds.length !== 0 ||
      p.discoveries.length !== 0 ||
      p.archiveItemIds.length !== 0 ||
      p.viewedBroadcastIds.length !== 0 ||
      p.endingUnlocked ||
      p.endingCompleted ||
      Object.keys(p.localStoryFlags).length !== 0
    ) {
      return false;
    }
  }
  return true;
}

function runGlassboneVisitAction(
  store: CampaignProfileStore,
  visitId: CampaignHomeVisitId,
  mode: GlassbonePlaythroughMode,
  ts: string,
  options?: { readonly visit1Creased?: boolean; readonly visit3SingleStreetOnly?: boolean }
): { readonly store: CampaignProfileStore; readonly audit: GlassboneHomeVisitAudit } {
  const visitIndex = Number(visitId.slice(-1)) as CampaignHomeVisitIndex;
  const home = openGlassboneDeadLetterOffice(store, visitId);
  const hist = resolveHomeVisitHistoricalPlans(visitId);
  let nextStore = store;

  if (mode === 'no_side_favors') {
    nextStore = home.declineAndDepart(store, ts).store;
  } else if (visitId === 'glassbone-visit-1') {
    home.startDoNotBend();
    if (options?.visit1Creased) {
      home.takeBoardinghouseShortRoute();
    } else {
      for (const aerialId of ['aerial_1', 'aerial_2', 'aerial_3'] as const) {
        home.stillAerialWithSpareBike(aerialId);
        home.crossMastAerial(aerialId);
      }
    }
    home.visitGirlWithWoodenHand();
    home.lowerEarModelOnRibbon();
    nextStore = home.commitActiveAssignment(store, ts).store;
  } else if (visitId === 'glassbone-visit-2') {
    home.startCareOfBearer();
    home.inspectStairPlaque('stair_west');
    home.washChalkInHotDrain();
    home.resolveStarchCollector('tow_clothesline');
    home.inspectStairPlaque('stair_canal');
    home.spotWindowFromMast('stair_canal');
    home.deliverInterestCheck('stair_canal');
    nextStore = home.commitActiveAssignment(store, ts).store;
  } else {
    home.startThreeMinutesOfStreet();
    home.projectStreet(STREET_SILENT_COMEDY);
    if (!options?.visit3SingleStreetOnly) {
      home.projectStreet(STREET_FISH_AND_TRAM);
    }
    home.projectStreet(STREET_BACK_ALLEY);
    home.finalizeStreetProjection();
    nextStore = home.commitActiveAssignment(store, ts).store;
  }

  const rec = nextStore.commands.glassbone.homeVisitRecords[visitId];
  const expectedState: CampaignHomeVisitRecordState = mode === 'no_side_favors' ? 'declined' : 'completed';
  const expectedHistChapter = (visitIndex === 1 ? 1 : visitIndex === 2 ? 4 : 7) as CampaignMissionIndex;
  const passed =
    home.mapValidation.valid &&
    hist.chapterIndex === expectedHistChapter &&
    rec.state === expectedState &&
    rec.archived &&
    rec.archivedFromDecline === (mode === 'no_side_favors');

  return {
    store: nextStore,
    audit: Object.freeze({
      visitId,
      visitIndex,
      resolution: mode === 'no_side_favors' ? 'declined' : 'completed',
      stageId: home.stage.stageId,
      pellChairPosition: home.stage.pellChairPosition,
      mapValid: home.mapValidation.valid,
      historicalChapterIndex: hist.chapterIndex,
      historicalMaxYardTier: hist.plans.maxYardTier,
      recordedState: rec.state,
      archivedFromDecline: rec.archivedFromDecline,
      choiceId: rec.choiceId,
      passed,
    }),
  };
}

function verifyHistoricalLimitsUpTo(
  store: CampaignProfileStore,
  completedUpTo: CampaignMissionIndex
): { readonly missionsOk: boolean; readonly visitsOk: boolean; readonly earlierRestrictedOk: boolean } {
  const profile = store.commands.glassbone;
  const highestUnlocked = Math.min(9, completedUpTo + 1);
  let missionsOk = true;
  let earlierRestrictedOk = true;

  for (let idx = 1; idx <= completedUpTo; idx++) {
    const mIdx = idx as CampaignMissionIndex;
    const mid = makeMissionId('glassbone', mIdx);
    const histPlans = resolveMissionHistoricalPlans(mid);
    const roster = resolvePlaySessionPlans(profile, { kind: 'mission', missionId: mid });
    const expectedRoster = resolveCampaignChapterRoster('glassbone', mIdx);
    if (!plansEqual(histPlans, roster.activePlans) || !plansEqual(histPlans, expectedRoster.plans)) {
      missionsOk = false;
    }
    if (!roster.isReplay) missionsOk = false;
    if (mIdx < highestUnlocked && !roster.restrictedComparedToStanding) {
      earlierRestrictedOk = false;
    }
  }

  let visitsOk = true;
  const visitChecks: readonly [CampaignHomeVisitId, CampaignMissionIndex][] = [
    ['glassbone-visit-1', 1],
    ['glassbone-visit-2', 4],
    ['glassbone-visit-3', 7],
  ];
  for (const [vid, unlockChapter] of visitChecks) {
    if (completedUpTo < unlockChapter) continue;
    const vHist = resolveHomeVisitHistoricalPlans(vid);
    const vSession = resolvePlaySessionPlans(profile, { kind: 'home_visit', visitId: vid });
    if (vHist.chapterIndex !== unlockChapter || !plansEqual(vHist.plans, vSession.activePlans)) {
      visitsOk = false;
    }
  }

  return { missionsOk, visitsOk, earlierRestrictedOk };
}

function advanceFractureToCompletion(controller: FractureStageController): void {
  controller.advance(60_000);
}

// ============================================================================
// Acceptance Check 1: Full 9-Mission + 3-Visit & No-Side-Favors Playthroughs
// ============================================================================

export function runGlassboneCampaignPlaythrough(mode: GlassbonePlaythroughMode): GlassboneCampaignPlaythroughReport {
  const errors: string[] = [];
  let store = createFreshCampaignProfileStore(isoAt(0, 5, 0));
  const initialGb = store.commands.glassbone;
  const startedFromZeroHistory =
    initialGb.completedMissionIds.length === 0 &&
    initialGb.unlockedMissionIds.length === 1 &&
    initialGb.unlockedMissionIds[0] === 'glassbone-01' &&
    initialGb.earnedPlans.maxYardTier === 0 &&
    !initialGb.endingUnlocked &&
    !initialGb.endingCompleted &&
    Object.values(initialGb.homeVisitStates).every((s) => s === 'locked');

  const broadcastPlayer = new CampaignBroadcastPlayer({ defaultCommandId: 'glassbone' });
  const broadcastOrderPlayed: CampaignBroadcastId[] = [];
  let archiveLedger: ArchiveEncounterLedger = createArchiveLedger('glassbone');
  const chapters: GlassboneChapterReplayAudit[] = [];
  const homeVisits: GlassboneHomeVisitAudit[] = [];
  let postM5PellChairAtPlatformEnd = false;

  const playBeatBroadcast = (bid: CampaignBroadcastId, bucket: CampaignBroadcastId[]): void => {
    const res = playBroadcastToCompletion(broadcastPlayer, bid);
    if (res.status !== 'completed' || !res.horizonIntact) {
      errors.push(`Broadcast ${bid} failed clean completion (${res.status}).`);
    }
    if (bid === 'broadcast-3-public-hearing' && !res.voteDelivered) {
      errors.push('Glassbone Broadcast 3 must deliver the Pentad vote immediately without signal breakup.');
    }
    broadcastOrderPlayed.push(bid);
    bucket.push(bid);
  };

  for (const authored of GLASSBONE_MISSIONS) {
    const mission = getCampaignMission(authored.missionId)!;
    const idx = mission.index;
    const beatBroadcasts: CampaignBroadcastId[] = [];

    if (idx === 1) {
      playBeatBroadcast('opening-film', beatBroadcasts);
      playBeatBroadcast('broadcast-1-missing-note', beatBroadcasts);
    } else if (idx === 5) {
      playBeatBroadcast('broadcast-2-after-four', beatBroadcasts);
    } else if (idx === 7) {
      playBeatBroadcast('broadcast-3-public-hearing', beatBroadcasts);
    }

    const startTs = isoAt(mission.day, 6, 0);
    const endTs = isoAt(mission.day, 6, 25);
    const runStart = startCampaignRun(store, {
      commandId: 'glassbone',
      kind: 'mission',
      scenarioId: authored.missionId,
      runId: `${mode}:${authored.missionId}`,
      difficulty: 'standard',
      timestampIso: startTs,
    });
    store = runStart.store;

    const historyFlags: Record<string, boolean | string | number> = {
      ...store.commands.glassbone.localStoryFlags,
      ...(idx === 1 ? { 'campaign.broadcast_1_missing_note': true } : {}),
    };

    const includeSideJob = mode === 'full_visits_and_favors';
    const rehearsal = rehearseAuthoredMission(authored, {
      routeId: `${mode}:${authored.missionId}`,
      routeKind: includeSideJob ? 'standard' : 'no_errand',
      includeSideJob,
      historyFlags,
    });

    if (rehearsal.report.outcome !== 'victory') {
      errors.push(`${mode}:${authored.missionId} failed to reach victory.`);
    }
    if (rehearsal.hiddenFuturePlansLeaked.length > 0) {
      errors.push(`${mode}:${authored.missionId} leaked future plans: ${rehearsal.hiddenFuturePlansLeaked.join(',')}`);
    }

    const victory = recordMissionVictory(store, {
      missionId: authored.missionId,
      difficulty: 'standard',
      durationSec: Math.max(120, Math.round(rehearsal.report.elapsedBattleTimeSec * 20)),
      paidSideJobRewardIds: includeSideJob && mission.sideJob ? [mission.sideJob.rewardId] : [],
      discoveries: authored.discoveries.map((d) => ({
        id: d.id,
        kind: 'witnessed' as const,
        title: d.label,
        summary: d.summary,
        missionId: authored.missionId,
        coord: d.coord,
      })),
      storyFlags: rehearsal.carryoverFlags,
      viewedBroadcastIds: beatBroadcasts,
      timestampIso: endTs,
    });
    store = victory.store;

    // Civilian archive discovery & strict spoiler gate for this chapter's in-world day
    const archiveCtx: ArchiveReaderContext = {
      commandId: 'glassbone',
      currentDay: mission.day,
      fractureCompleted: false,
      completedMissionIds: store.commands.glassbone.completedMissionIds,
    };
    const recordedIds: string[] = [];
    for (const itemId of GLASSBONE_ARCHIVE_BY_CHAPTER[idx]) {
      const enc = recordArchiveEncounter(archiveLedger, {
        itemId,
        context: archiveCtx,
        chapterId: authored.missionId,
        timestampIso: endTs,
      });
      archiveLedger = enc.ledger;
      if (enc.added) recordedIds.push(itemId);
    }
    const futureProbeId =
      mission.day < 10 ? 'higher-lease-68' : mission.day < 12 ? 'press-day-12' : 'after-nine-minutes';
    const futureAttempt = recordArchiveEncounter(archiveLedger, {
      itemId: futureProbeId,
      context: archiveCtx,
      timestampIso: endTs,
    });
    const archiveFutureSpoilerBlocked = !futureAttempt.added;
    store = syncArchiveLedgerToProfile(store, archiveLedger, endTs).store;

    if (idx === 5) {
      postM5PellChairAtPlatformEnd =
        resolveDeadLetterOfficeStage(store.commands.glassbone).pellChairPosition === 'platform_end';
    }

    // Home visits after M1, M4, M7
    if (mission.unlocksHomeVisitId) {
      const visitRes = runGlassboneVisitAction(store, mission.unlocksHomeVisitId, mode, isoAt(mission.day, 7, 10));
      store = visitRes.store;
      homeVisits.push(visitRes.audit);
      if (!visitRes.audit.passed) {
        errors.push(`${mode}:${mission.unlocksHomeVisitId} audit failed.`);
      }
    }

    const histCheck = verifyHistoricalLimitsUpTo(store, idx);
    const gbProfile = store.commands.glassbone;
    const expectedUnlocked = idx < 9 ? idx + 1 : 9;
    const chapterPassed =
      rehearsal.report.outcome === 'victory' &&
      rehearsal.hiddenFuturePlansLeaked.length === 0 &&
      gbProfile.completedMissionIds.length === idx &&
      gbProfile.unlockedMissionIds.length === expectedUnlocked &&
      histCheck.missionsOk &&
      histCheck.visitsOk &&
      histCheck.earlierRestrictedOk &&
      archiveFutureSpoilerBlocked;

    if (!chapterPassed) {
      errors.push(`${mode}:${authored.missionId} post-chapter invariant failed.`);
    }

    chapters.push(
      Object.freeze({
        missionId: authored.missionId,
        missionIndex: idx,
        day: mission.day,
        completedCountAfter: gbProfile.completedMissionIds.length,
        unlockedCountAfter: gbProfile.unlockedMissionIds.length,
        standingMaxYardTier: gbProfile.earnedPlans.maxYardTier,
        standingPlanHash: computeCanonicalHash(gbProfile.earnedPlans),
        historicalMissionLimitsIntact: histCheck.missionsOk,
        historicalVisitLimitsIntact: histCheck.visitsOk,
        earlierReplayRestricted: histCheck.earlierRestrictedOk,
        broadcastsPlayedAtBeat: Object.freeze(beatBroadcasts),
        archiveRecordedIds: Object.freeze(recordedIds),
        archiveFutureSpoilerBlocked,
        missionOutcome: rehearsal.report.outcome,
        missionStateHash: rehearsal.report.stateHash,
        futurePlansLeaked: rehearsal.hiddenFuturePlansLeaked,
        passed: chapterPassed,
      })
    );
  }

  // Pre-Fracture Day 12 spoiler check + early-chapter replay spoiler check
  const preFractureAttempt = recordArchiveEncounter(archiveLedger, {
    itemId: 'after-nine-minutes',
    context: {
      commandId: 'glassbone',
      currentDay: 12,
      fractureCompleted: false,
      completedMissionIds: store.commands.glassbone.completedMissionIds,
    },
    timestampIso: isoAt(12, 4, 20),
  });
  const archivePreFractureBlocksPostFracture = !preFractureAttempt.added;

  const earlyReplayView = projectArchiveReaderView(archiveLedger, {
    commandId: 'glassbone',
    currentDay: 12,
    fractureCompleted: false,
    replayMissionId: 'glassbone-02',
    completedMissionIds: store.commands.glassbone.completedMissionIds,
  });
  const archiveEarlyReplayHidesFuture =
    earlyReplayView.replayActive &&
    earlyReplayView.effectiveDay === 2 &&
    earlyReplayView.hiddenFutureEncounterCount > 0 &&
    !earlyReplayView.entries.some((e) => e.item.itemId === 'higher-lease-68');

  // Shared 05:02 Joint Control & Fracture + Signal Road Last Lift choice
  const fracture = new FractureStageController({ playerCommandId: 'glassbone' });
  fracture.skipDispatches();
  const gateRes = fracture.acceptGateCall();
  const dockRes = fracture.issueExplicitDockOrder({ explicitReturnOrder: true });
  advanceFractureToCompletion(fracture);
  if (!gateRes.ok || !dockRes.ok || fracture.phase !== 'fractured_complete') {
    errors.push(`${mode}: FractureStageController did not complete cleanly.`);
  }

  const liftOptionId = mode === 'full_visits_and_favors' ? 'glassbone-lift-racks' : 'glassbone-lift-charts';
  store = recordLastFreightCard(store, {
    commandId: 'glassbone',
    optionId: liftOptionId,
    callsign: 'PRISM TACTICIAN',
    timestampIso: isoAt(12, 5, 15),
  }).store;

  // Post-Fracture archive unlock
  const postFractureCtx: ArchiveReaderContext = {
    commandId: 'glassbone',
    currentDay: 'post-fracture',
    fractureCompleted: true,
    completedMissionIds: store.commands.glassbone.completedMissionIds,
  };
  const postMail = recordArchiveEncounter(archiveLedger, {
    itemId: 'after-nine-minutes',
    context: postFractureCtx,
    chapterId: 'the-fracture-last-lift',
    timestampIso: isoAt(13, 9, 0),
  });
  archiveLedger = postMail.ledger;
  const archivePostFractureUnlocked = postMail.added;
  store = syncArchiveLedgerToProfile(store, archiveLedger, isoAt(13, 9, 0)).store;

  // In no-side-favors mode, verify declined visit can be archived-revisited without mutating standing progress
  let declinedVisitRevisitPreservedRecord = true;
  if (mode === 'no_side_favors') {
    const beforePlans = store.commands.glassbone.earnedPlans;
    const beforeCompleted = [...store.commands.glassbone.completedMissionIds];
    const revisit = revisitHomeVisit(store, {
      visitId: 'glassbone-visit-1',
      commandId: 'glassbone',
      heardChoiceId: 'over-mast-uncreased',
      timestampIso: isoAt(13, 10, 0),
    });
    store = revisit.store;
    declinedVisitRevisitPreservedRecord =
      revisit.isReplay &&
      revisit.visitRecord.state === 'declined' &&
      revisit.visitRecord.archiveEndingHeard &&
      revisit.historicalChapterIndex === 1 &&
      plansEqual(beforePlans, store.commands.glassbone.earnedPlans) &&
      beforeCompleted.join(',') === store.commands.glassbone.completedMissionIds.join(',');
  }

  const postStage = resolveDeadLetterOfficeStage(store.commands.glassbone);
  const otherCommandsUntouched = checkOtherCommandsUntouched(store);
  const allPassed =
    errors.length === 0 &&
    startedFromZeroHistory &&
    otherCommandsUntouched &&
    chapters.every((c) => c.passed) &&
    homeVisits.every((v) => v.passed) &&
    archivePreFractureBlocksPostFracture &&
    archiveEarlyReplayHidesFuture &&
    archivePostFractureUnlocked &&
    postM5PellChairAtPlatformEnd &&
    postStage.stageId === 'after_ending' &&
    postStage.musicCueId === DEAD_LETTER_OFFICE_ART_HOOKS.audio.postFractureMusicIds[0] &&
    declinedVisitRevisitPreservedRecord;

  return Object.freeze({
    mode,
    startedFromZeroHistory,
    otherCommandsUntouched,
    broadcastOrderPlayed: Object.freeze(broadcastOrderPlayed),
    chapters: Object.freeze(chapters),
    homeVisits: Object.freeze(homeVisits),
    archivePreFractureBlocksPostFracture,
    archiveEarlyReplayHidesFuture,
    archivePostFractureUnlocked,
    postM5PellChairAtPlatformEnd,
    postEndingStageId: postStage.stageId,
    postEndingSouthLaneState: postStage.southLaneState,
    postEndingMusicCueId: postStage.musicCueId,
    declinedVisitRevisitPreservedRecord,
    liftOptionId,
    standingEarnedPlansFinal: store.commands.glassbone.earnedPlans,
    paidSideJobRewardIds: store.commands.glassbone.paidSideJobRewardIds,
    finalStore: store,
    errors: Object.freeze(errors),
    allPassed,
  });
}

// ============================================================================
// Acceptance Check 2: Five Continuity Threads (Winning + Missed-Discovery)
// ============================================================================

function buildThreadAudit(
  threadId: GlassboneContinuityThreadId,
  title: string,
  winningVariantSummary: string,
  missedDiscoveryVariantSummary: string,
  winningChecks: Record<string, boolean>,
  missedDiscoveryChecks: Record<string, boolean>
): GlassboneContinuityThreadAudit {
  const winningPassed = Object.values(winningChecks).every(Boolean);
  const missedDiscoveryPassed = Object.values(missedDiscoveryChecks).every(Boolean);
  return Object.freeze({
    threadId,
    title,
    winningVariantSummary,
    missedDiscoveryVariantSummary,
    winningChecks: Object.freeze(winningChecks),
    missedDiscoveryChecks: Object.freeze(missedDiscoveryChecks),
    winningPassed,
    missedDiscoveryPassed,
    passed: winningPassed && missedDiscoveryPassed,
  });
}

function makeProfileCompletedThrough(maxChapter: CampaignMissionIndex): CampaignProfileStore {
  let store = createFreshCampaignProfileStore(isoAt(0, 5, 0));
  for (let i = 1; i <= maxChapter; i++) {
    const idx = i as CampaignMissionIndex;
    store = recordMissionVictory(store, {
      missionId: makeMissionId('glassbone', idx),
      difficulty: 'standard',
      durationSec: 420 + idx * 30,
      timestampIso: isoAt(idx, 8, 0),
    }).store;
  }
  return store;
}

export function verifyGlassboneContinuityThreads(): readonly GlassboneContinuityThreadAudit[] {
  // 1. The medicine signature (M1 pressing & plain glass -> M4 VOID/receipt exchange -> M6/M8)
  const m01Mech = evaluateGlassbone01Mechanics('standard');
  const m04Mech = evaluateGlassbone04Mechanics('standard');
  const m01Unwarped = rehearseAuthoredMission(GLASSBONE_01_MISSION, {
    routeId: 'thread-med-unwarped',
    routeKind: 'branch',
    emittedCarryoverFlags: GLASSBONE_01_MISSION.branches[1].emittedCarryoverFlags,
  });
  const m01MissedErrand = rehearseAuthoredMission(GLASSBONE_01_MISSION, {
    routeId: 'thread-med-missed',
    routeKind: 'no_errand',
    includeSideJob: false,
    emittedCarryoverFlags: GLASSBONE_01_MISSION.branches[3].emittedCarryoverFlags,
  });
  const m04RetryLap = rehearseAuthoredMission(GLASSBONE_04_MISSION, {
    routeId: 'thread-med-m4-retry',
    routeKind: 'branch',
    includeSideJob: false,
    emittedCarryoverFlags: GLASSBONE_04_MISSION.branches[0].emittedCarryoverFlags,
  });
  const medArchiveRecovery = recoverMissedArchiveItem(createArchiveLedger('glassbone'), {
    itemId: 'exchange-chrome-optics',
    context: { commandId: 'glassbone', currentDay: 2, fractureCompleted: false, completedMissionIds: ['glassbone-01'] },
    timestampIso: isoAt(2, 9, 0),
  });

  const threadMedicine = buildThreadAudit(
    'medicine_signature',
    'The medicine signature',
    'M1 intact pressing opens hinge deck, Bed Twelve exposes green-door vs plain-glass contradiction, M4 trades hospital receipt for 31 kg well slip clear of VOID.',
    'M1 skips wax pressing & recovers dropped packet on blue bike; M4 misses first 12s contact print and recovers cleanly on lap 2; bypassed Chrome Optics booklet recovers at home desk.',
    {
      m1PressingsPreserveRescue: m01Mech.unwarpedShortcutOpensDeck && m01Mech.neitherPressingCostsRescue,
      m1RevolvingDoorsContradictGreen: m01Mech.greenDoorsContradictedByPlainGlass,
      m1UnwarpedWin: m01Unwarped.report.outcome === 'victory',
      m4HospitalReceiptExchanged31kg:
        m04Mech.ironbloomReceiptAndHornMatched &&
        m04Mech.railClearedBeforeConfirmingVoid &&
        GLASSBONE_04_MISSION.carryover.emittedFlags['glassbone.m4.weigh_slip_31kg'] === true,
      m6AndM8FollowWellScore:
        GLASSBONE_06_MISSION.carryover.emittedFlags['glassbone.m6.locker_token_28_82'] === true &&
        GLASSBONE_08_MISSION.carryover.emittedFlags['glassbone.m8.bell_located_freight_office'] === true,
    },
    {
      m1NoErrandAndBlueRecoveryWin:
        m01MissedErrand.report.outcome === 'victory' && m01Mech.carrierLossDemo.deliveredViaReturnRoute,
      m4MissedPrintRecoveredNextLap:
        m04Mech.missedPrintRecoveredOnNextLap &&
        m04RetryLap.report.outcome === 'victory' &&
        m04RetryLap.carryoverFlags['glassbone.m4.print_taken_on_retry_lap'] === true,
      bypassedArchiveRecoveredAtDesk: medArchiveRecovery.added,
    }
  );

  // 2. Rill (Visit 1 bottletops + M2 silent bottle match & release key vs declined V1 / kept bribe / loan bike unused)
  const v1StoreClean = runGlassboneVisitAction(
    makeProfileCompletedThrough(1),
    'glassbone-visit-1',
    'full_visits_and_favors',
    isoAt(1, 9, 0)
  ).store;
  const v1CleanFavors = listGlassboneHomeFavorSummary(v1StoreClean.commands.glassbone);
  const v1StoreCreased = runGlassboneVisitAction(
    makeProfileCompletedThrough(1),
    'glassbone-visit-1',
    'full_visits_and_favors',
    isoAt(1, 9, 0),
    { visit1Creased: true }
  ).store;
  const v1CreasedFavors = listGlassboneHomeFavorSummary(v1StoreCreased.commands.glassbone);
  const m02WithV1 = evaluateGlassbone02Mechanics({ difficulty: 'standard', homeV1BottletopsForRill: true });
  const m02WithoutV1 = evaluateGlassbone02Mechanics({ difficulty: 'standard', homeV1BottletopsForRill: false });
  const m02Release = rehearseAuthoredMission(GLASSBONE_02_MISSION, {
    routeId: 'thread-rill-release',
    routeKind: 'branch',
    emittedCarryoverFlags: GLASSBONE_02_MISSION.branches[1].emittedCarryoverFlags,
  });
  const m02BribeKept = rehearseAuthoredMission(GLASSBONE_02_MISSION, {
    routeId: 'thread-rill-bribe-kept',
    routeKind: 'branch',
    includeSideJob: false,
    emittedCarryoverFlags: GLASSBONE_02_MISSION.branches[2].emittedCarryoverFlags,
  });
  const m07Mech = evaluateGlassbone07Mechanics('standard');

  const threadRill = buildThreadAudit(
    'rill',
    'Rill',
    'Visit 1 uncreased mast yields bottletops & Chrome Optics; M2 silent bottle-dent match + returned Blue Dose cash releases Rill’s jaw so he vouches directly in M7.',
    'Visit 1 creased/declined hides Chrome Optics; M2 keeps silence cash or leaves loan bike on rack, Rill breaks seal on traffic booth and M5 volunteers vouch in M7 so Nim’s tape still survives.',
    {
      visit1CleanRevealsChromeOptics: v1CleanFavors.picturePreservedUncreased && v1CleanFavors.chromeOpticsKnown,
      m2SilentBottleMatchedWithV1: m02WithV1.rillSilentBottleMatched && m02WithV1.releaseBranchTrustsPlayer,
      m2ReleaseBranchVictory:
        m02Release.report.outcome === 'victory' &&
        m02Release.carryoverFlags['glassbone.m2.rill_trusts_player'] === true,
      m7NimTapePreserved: m07Mech.nimMessagePreservedAcrossBothBranches,
    },
    {
      visit1CreasedHidesChromeOptics: !v1CreasedFavors.picturePreservedUncreased && !v1CreasedFavors.chromeOpticsKnown,
      m2WorksWithoutV1OrLoanBike: m02WithoutV1.passed && m02WithoutV1.loanBikeUnusedRunVerified,
      m2BribeKeptVictory:
        m02BribeKept.report.outcome === 'victory' &&
        m02BribeKept.carryoverFlags['glassbone.m2.rill_trusts_player'] === false,
      m7FallbackVolunteersPreserveTape:
        m02WithoutV1.bribeBranchTrustsYoungDispatcher && m07Mech.nimMessagePreservedAcrossBothBranches,
    }
  );

  // 3. The false street (M1 green doors -> M3 laundromat -> M6 submerged eyes & Nim broadcast -> Visit 3 both streets)
  const m03Mech = evaluateGlassbone03Mechanics();
  const m06Mech = evaluateGlassbone06Mechanics();
  const m03NoPawn = rehearseAuthoredMission(GLASSBONE_03_MISSION, {
    routeId: 'thread-street-m3-no-pawn',
    routeKind: 'no_errand',
    includeSideJob: false,
  });
  const m06KeepBattery = rehearseAuthoredMission(GLASSBONE_06_MISSION, {
    routeId: 'thread-street-m6-keep-battery',
    routeKind: 'branch',
    includeSideJob: false,
    emittedCarryoverFlags: GLASSBONE_06_MISSION.branches[1].emittedCarryoverFlags,
  });
  const v3Base = makeProfileCompletedThrough(7);
  const v3Both = runGlassboneVisitAction(v3Base, 'glassbone-visit-3', 'full_visits_and_favors', isoAt(10, 9, 0));
  const v3Single = runGlassboneVisitAction(v3Base, 'glassbone-visit-3', 'full_visits_and_favors', isoAt(10, 9, 0), {
    visit3SingleStreetOnly: true,
  });
  const v3Declined = runGlassboneVisitAction(v3Base, 'glassbone-visit-3', 'no_side_favors', isoAt(10, 9, 0));

  const finishEndingStage = (s: CampaignProfileStore): OutdoorScreenState => {
    const with9 = recordMissionVictory(
      recordMissionVictory(s, { missionId: 'glassbone-08', timestampIso: isoAt(11, 8, 0) }).store,
      { missionId: 'glassbone-09', timestampIso: isoAt(12, 4, 20) }
    ).store;
    const ended = recordLastFreightCard(with9, {
      commandId: 'glassbone',
      optionId: 'glassbone-lift-racks',
      timestampIso: isoAt(12, 5, 10),
    }).store;
    return resolveDeadLetterOfficeStage(ended.commands.glassbone).southLaneState;
  };

  const threadFalseStreet = buildThreadAudit(
    'false_street',
    'The false street',
    'M1 green doors -> M3 laundromat rib & hooded sight -> M6 3 genuine submerged eyes trap Index against blind walls & Nim broadcast dissolves false doors -> Visit 3 both streets leave brown dog in rain.',
    'M3 skips pawn salon, M6 keeps dry battery for searchlight (stained photos mailed), Visit 3 shows only back-alley turn or is declined -> solitary alley or blank apron without blocking M8/M9.',
    {
      m1AndM3GreenDoorsLinked: m01Mech.greenDoorsContradictedByPlainGlass && m03Mech.repeatedGreenDoorRevealed,
      m6ThreeRealEyesAndDissolve:
        m06Mech.threeRealSubmergedEyesRead &&
        m06Mech.falseRouteBlockedByPhysicalWall &&
        m06Mech.firstPersonMemoryBroadcast &&
        m06Mech.falseDoorsDissolvedWhite,
      v3BothStreetsKeepBrownDog:
        v3Both.store.commands.glassbone.localStoryFlags['glassbone.outdoor_screen_dog'] === true &&
        finishEndingStage(v3Both.store) === 'brown_dog_in_rain',
    },
    {
      m3NoPawnStillRevealsGreenDoors:
        m03NoPawn.report.outcome === 'victory' &&
        m03NoPawn.carryoverFlags['glassbone.m3.green_door_street_seen'] === true,
      m6KeptBatteryStillDissolvesDoors:
        m06KeepBattery.report.outcome === 'victory' &&
        m06KeepBattery.carryoverFlags['glassbone.m6.stained_photos_mailed'] === true &&
        m06Mech.falseDoorsDissolvedWhite,
      v3SingleStreetSolitaryAlley:
        v3Single.store.commands.glassbone.localStoryFlags['glassbone.outdoor_screen_dog'] === false &&
        finishEndingStage(v3Single.store) === 'solitary_back_alley',
      v3DeclinedLeavesBlankApron: finishEndingStage(v3Declined.store) === 'blank_apron',
    }
  );

  // 4. Pell (M1 whistle -> M4 exchange -> M5 isolation after 3rd result -> M8 chosen basket image -> M9 signed receipt)
  const m05WithV2 = evaluateGlassbone05Mechanics({ homeV2CapsuleLampLit: true });
  const m05NoV2 = evaluateGlassbone05Mechanics({ homeV2CapsuleLampLit: false });
  const m08Mech = evaluateGlassbone08Mechanics();
  const m09WithBlanket = evaluateGlassbone09Mechanics({ carriedM8LockerBlanket: true });
  const m09NoBlanket = evaluateGlassbone09Mechanics({ carriedM8LockerBlanket: false });
  const m01Solo = rehearseAuthoredMission(GLASSBONE_01_MISSION, {
    routeId: 'thread-pell-solo-whistle',
    routeKind: 'branch',
    emittedCarryoverFlags: GLASSBONE_01_MISSION.branches[0].emittedCarryoverFlags,
  });
  const m05Reverse = rehearseAuthoredMission(GLASSBONE_05_MISSION, {
    routeId: 'thread-pell-m5-reverse',
    routeKind: 'branch',
    includeSideJob: false,
    discoveryOrder: GLASSBONE_05_MISSION.branches[1].orderIds,
    emittedCarryoverFlags: GLASSBONE_05_MISSION.branches[1].emittedCarryoverFlags,
  });
  const m09LeaveSleeve = rehearseAuthoredMission(GLASSBONE_09_MISSION, {
    routeId: 'thread-pell-m9-leave-sleeve',
    routeKind: 'branch',
    includeSideJob: false,
    emittedCarryoverFlags: GLASSBONE_09_MISSION.branches[1].emittedCarryoverFlags,
  });

  const postM5Profile = makeProfileCompletedThrough(5).commands.glassbone;
  const threadPell = buildThreadAudit(
    'pell',
    'Pell',
    'M1 solo-mirror whistle -> M4 conveyor receipt exchange -> M5 isolated strictly on 3rd result (chair moves to platform end) -> M8 opaque freight room & basket frame -> M9 signs receipt strictly after Mantis accepts Bell.',
    'M1 standard split (no whistle), Visit 2 declined (no capsule lamp), M5 reverse order without side job, M8 single Node without roof reserve, M9 leaves sleeve tent -> Pell’s confession, private look, and signed 04:19 receipt still hold.',
    {
      m1SoloMirrorWhistle:
        m01Mech.pellWhistleEarned && m01Solo.carryoverFlags['glassbone.m1.solo_mirror_whistle'] === true,
      m4ReceiptExchange: m04Mech.ironbloomReceiptAndHornMatched,
      m5IsolatedOnlyAfterThirdAndChairMoves:
        m05WithV2.pellIsolatedOnlyAfterThirdResult &&
        m05WithV2.homeV2LampCarryoverApplied &&
        resolveDeadLetterOfficeStage(postM5Profile).pellChairPosition === 'platform_end',
      m8OpaqueInnerRoomAndBasketImage: m08Mech.innerFreightRoomOpaqueToPlayer && m08Mech.pellChoseFinalBasketImage,
      m9ReceiptSignedAfterMantisWeight:
        m09WithBlanket.mantisBoreWeightBeforeReceipt && m09WithBlanket.handedOffToChitin0419,
    },
    {
      m5NoV2LampReverseOrderStillIsolatesOnThird:
        m05NoV2.passed &&
        !m05NoV2.homeV2LampCarryoverApplied &&
        m05Reverse.report.outcome === 'victory' &&
        m05Reverse.carryoverFlags['glassbone.m5.pell_confessed_bell'] === true,
      m8SingleNodeNoReserveStillOpaque: m08Mech.singleNodeNoReserveReachable && m08Mech.innerFreightRoomOpaqueToPlayer,
      m9LeaveSleeveStillHandsOffAndSigns:
        m09NoBlanket.passed &&
        m09LeaveSleeve.report.outcome === 'victory' &&
        m09LeaveSleeve.carryoverFlags['glassbone.m9.paper_tag_on_bell'] === false &&
        m09LeaveSleeve.carryoverFlags['glassbone.m9.receipt_signed_after_acceptance'] === true,
    }
  );

  // 5. The price of the lesson (M4 blank card -> M7 Number 18 shelter/privacy -> M8 Locker 82 program & card back -> M9 & closing keyboard lesson)
  const m07Shelter = rehearseAuthoredMission(GLASSBONE_07_MISSION, {
    routeId: 'thread-lesson-m7-shelter',
    routeKind: 'branch',
    emittedCarryoverFlags: GLASSBONE_07_MISSION.branches[0].emittedCarryoverFlags,
  });
  const m07Privacy = rehearseAuthoredMission(GLASSBONE_07_MISSION, {
    routeId: 'thread-lesson-m7-privacy',
    routeKind: 'branch',
    includeSideJob: false,
    discoveryOrder: GLASSBONE_07_MISSION.branches[1].orderIds,
    emittedCarryoverFlags: GLASSBONE_07_MISSION.branches[1].emittedCarryoverFlags,
  });
  const m08NoLocker = rehearseAuthoredMission(GLASSBONE_08_MISSION, {
    routeId: 'thread-lesson-m8-no-locker',
    routeKind: 'no_errand',
    includeSideJob: false,
  });
  const m7MissedArchiveRecovery = recoverMissedArchiveItem(createArchiveLedger('glassbone'), {
    itemId: 'higher-lease-68',
    context: {
      commandId: 'glassbone',
      currentDay: 11,
      fractureCompleted: false,
      completedMissionIds: ['glassbone-07'],
    },
    timestampIso: isoAt(11, 8, 0),
  });
  const gbRoad = CAMPAIGN_ENDING.roadChoices.glassbone;
  const bothLiftOptionsShareKeyboardEpilogue =
    gbRoad.options.length === 2 &&
    gbRoad.epilogueHook.toLowerCase().includes('piano keyboard') &&
    DEAD_LETTER_OFFICE_ART_HOOKS.audio.postFractureMusicIds[0] === 'comm:score:glassbone-piano-lesson';

  const threadPriceOfLesson = buildThreadAudit(
    'price_of_the_lesson',
    'The price of the lesson',
    'M4 blank card -> M7 Film Club shelter & Nim recording -> M8 Locker 82 torn piano program & card-back piano-lesson answer -> M9 (2 notes only) -> Fracture 3rd note & Pell solo keyboard lesson.',
    'M7 keeps dark room private (rear-lane South token fallback) & bypasses curtain archive (recoverable at desk); M8 skips Locker 82; both Signal Road lift options still close on Pell’s solo piano lesson.',
    {
      m4BlankCardEmitted: GLASSBONE_04_MISSION.carryover.emittedFlags['glassbone.m4.blank_business_card'] === true,
      m7ShelterAndYearsKept:
        m07Shelter.report.outcome === 'victory' &&
        m07Shelter.carryoverFlags['glassbone.m7.number_18_choice'] === 'shelter' &&
        m07Mech.number18ShelterFollowSpot,
      m8Locker82AndPianoCardVerified:
        m08Mech.lockerOutcomes['82'] === 'crawl_service_82' &&
        GLASSBONE_08_MISSION.carryover.emittedFlags['glassbone.m8.piano_lesson_card_verified'] === true,
      m9TwoNotesOnlyAndKeyboardEpilogueLinked:
        m09WithBlanket.thirdNoteAbsentInMission09 && bothLiftOptionsShareKeyboardEpilogue,
    },
    {
      m7PrivacyTokenFallbackWins:
        m07Privacy.report.outcome === 'victory' &&
        m07Privacy.carryoverFlags['glassbone.m7.number_18_choice'] === 'privacy' &&
        m07Mech.number18PrivacyTokenReturn,
      m7BypassedCurtainArchiveRecovers: m7MissedArchiveRecovery.added,
      m8NoLockerStillVerifiesPianoCard:
        m08NoLocker.report.outcome === 'victory' &&
        m08NoLocker.carryoverFlags['glassbone.m8.piano_lesson_card_verified'] === true,
      bothLiftChoicesKeepKeyboardEpilogue: bothLiftOptionsShareKeyboardEpilogue,
    }
  );

  return Object.freeze([threadMedicine, threadRill, threadFalseStreet, threadPell, threadPriceOfLesson]);
}

// ============================================================================
// Acceptance Check 3A: Saved Failure -> Replay Earlier Mission -> Resume Current
// ============================================================================

function createCheckpointHostSim(
  mission: CampaignMissionDef,
  chapterIndex: CampaignMissionIndex,
  seed: number
): { readonly sim: CampaignCheckpointSimLike; readonly engine: CampaignScenarioEngine } {
  const def = createRuntimeScenarioFromMission(mission, {
    objectiveOverrides: Object.fromEntries(
      mission.objectives
        .filter((o) => o.priority === 'primary')
        .map((o) => [o.id, { completeWhen: { kind: 'flag_equals' as const, flag: `obj:${o.id}:done`, value: true } }])
    ),
    defeatRules: [
      {
        id: `${mission.id}:derail-loss`,
        reason: 'Recovery train derailed before reaching wash siding',
        when: { kind: 'flag_equals', flag: 'train_derailed_loss', value: true },
      },
    ],
  });
  const engine = new CampaignScenarioEngine(def, { seed, difficulty: 'standard' });
  const simStateRef = { tick: 0, time: 0, credits: mission.economy.credits, alloy: mission.economy.alloy };

  const sim: CampaignCheckpointSimLike = {
    tick: 0,
    time: 0,
    localTeam: 0,
    playerTeam: 0,
    gameOver: false,
    winner: null,
    winningTeam: null,
    winningAlliance: null,
    victoryReason: null,
    teams: [{ id: 0, defeated: false, surrendered: false, credits: simStateRef.credits, alloy: simStateRef.alloy }],
    units: [],
    buildings: [],
    campaignRuntime: engine,
    serializeState: () => ({
      v: SAVE_VERSION,
      mapgenVersion: 1,
      tick: sim.tick ?? 0,
      time: sim.time ?? 0,
      teams: [{ id: 0, defeated: Boolean(sim.teams?.[0]?.defeated), surrendered: false }],
    }),
    restoreState: (snap) => {
      sim.tick = typeof snap.tick === 'number' ? snap.tick : 0;
      sim.time = typeof snap.time === 'number' ? snap.time : 0;
      return true;
    },
  };
  attachCampaignChapterRoster(sim, resolveCampaignChapterRoster('glassbone', chapterIndex));
  return { sim, engine };
}

export function verifyGlassboneFailureReplayAndResume(): GlassboneFailureReplayResumeReport {
  // 1. Advance Glassbone cleanly through M1–M6 + Visit 1 + Visit 2 from zero history
  let store = createFreshCampaignProfileStore(isoAt(0, 5, 0));
  let ledger = createArchiveLedger('glassbone');
  for (let idx = 1; idx <= 6; idx++) {
    const mIdx = idx as CampaignMissionIndex;
    const mid = makeMissionId('glassbone', mIdx);
    const mDef = getCampaignMission(mid)!;
    const extraFlags: Record<string, boolean | string | number> =
      mIdx === 2
        ? { 'glassbone.m2.rill_choice': 'released_key', 'glassbone.m2.rill_released': true }
        : mIdx === 5
          ? { 'glassbone.m5.pell_confessed_bell': true }
          : {};
    store = recordMissionVictory(store, {
      missionId: mid,
      difficulty: 'standard',
      durationSec: 400 + mIdx * 20,
      paidSideJobRewardIds: mDef.sideJob ? [mDef.sideJob.rewardId] : [],
      storyFlags: extraFlags,
      timestampIso: isoAt(mDef.day, 6, 30),
    }).store;

    for (const itemId of GLASSBONE_ARCHIVE_BY_CHAPTER[mIdx]) {
      ledger = recordArchiveEncounter(ledger, {
        itemId,
        context: {
          commandId: 'glassbone',
          currentDay: mDef.day,
          fractureCompleted: false,
          completedMissionIds: store.commands.glassbone.completedMissionIds,
        },
        chapterId: mid,
        timestampIso: isoAt(mDef.day, 6, 35),
      }).ledger;
    }

    if (mDef.unlocksHomeVisitId) {
      store = runGlassboneVisitAction(
        store,
        mDef.unlocksHomeVisitId,
        'full_visits_and_favors',
        isoAt(mDef.day, 7, 15)
      ).store;
    }
  }
  store = syncArchiveLedgerToProfile(store, ledger, isoAt(8, 8, 0)).store;

  const ch7StandingPlansBefore = store.commands.glassbone.earnedPlans;

  // 2. Start active Glassbone 07 run, reach checkpoint 'three-signals-set', save checkpoint bundle, then suffer defeat
  const m07Def = getCampaignMission('glassbone-07')!;
  const checkpointId = m07Def.retry.checkpoints[0].id;
  store = startCampaignRun(store, {
    commandId: 'glassbone',
    kind: 'mission',
    scenarioId: 'glassbone-07',
    runId: 'gb07-failure-attempt-1',
    difficulty: 'standard',
    timestampIso: isoAt(10, 6, 0),
  }).store;

  const obj1Id = m07Def.objectives[0].id;
  const obj2Id = m07Def.objectives[1].id;
  const { sim, engine } = createCheckpointHostSim(m07Def, 7, GLASSBONE_07_MISSION.seed);
  engine.step();
  engine.acceptSideJob(m07Def.sideJob!.id, 701);
  engine.progressSideJob(m07Def.sideJob!.id, 'curtain-hung', 'Number 18 curtain hung', 1);
  engine.setFlag(`obj:${obj1Id}:done`, true);
  engine.step();
  sim.tick = engine.simTick;
  sim.time = engine.simSec;

  const bundle = captureCampaignCheckpointBundle(sim, {
    checkpointId,
    label: m07Def.retry.checkpoints[0].label,
    objectiveId: obj1Id,
    requestEngineCheckpoint: true,
  });
  const checkpointStore = saveCampaignCheckpointToStore(createCampaignCheckpointStore(), bundle, { serialize: true });
  const cpSnap = engine.getState().checkpoints[engine.getState().checkpoints.length - 1];
  store = updateActiveRunCheckpoint(store, 'glassbone', cpSnap, isoAt(10, 6, 12));

  // Trigger real defeat (derailment) and mark active run interrupted
  engine.setFlag('train_derailed_loss', true);
  engine.step();
  sim.gameOver = true;
  const failureRecordedAsDefeat = engine.outcome === 'defeat';

  const interrupted = markActiveRunsInterrupted(store);
  store = interrupted.store;
  const interruptedStoreSnapshot = store;
  const activeRunMarkedInterrupted =
    interrupted.interruptedCommands.includes('glassbone') && Boolean(store.commands.glassbone.activeRun?.interrupted);

  const preReplayRestart = resolveRestartOptions(checkpointStore, 'glassbone-07');
  const restartOffersCheckpointAndFresh =
    preReplayRestart.status === 'ok' &&
    preReplayRestart.recommendedChoice === 'last_viable_checkpoint' &&
    preReplayRestart.options.includes('last_viable_checkpoint') &&
    preReplayRestart.options.includes('fresh_mission_restart');

  // 3. Replay earlier completed Mission 02 under Chapter 2 historical limits without disturbing M3–M6 or M7 checkpoint
  const replayRoster = resolvePlaySessionPlans(store.commands.glassbone, {
    kind: 'mission',
    missionId: 'glassbone-02',
  });
  const replayArchiveView = projectArchiveReaderView(ledger, {
    commandId: 'glassbone',
    currentDay: 8,
    fractureCompleted: false,
    replayMissionId: 'glassbone-02',
    completedMissionIds: store.commands.glassbone.completedMissionIds,
  });
  rehearseAuthoredMission(GLASSBONE_02_MISSION, {
    routeId: 'gb02-midcampaign-historical-replay',
    routeKind: 'branch',
    emittedCarryoverFlags: GLASSBONE_02_MISSION.branches[2].emittedCarryoverFlags,
  });
  const m02ReplayResult = recordMissionVictory(store, {
    missionId: 'glassbone-02',
    difficulty: 'standard',
    durationSec: 390,
    paidSideJobRewardIds: [getCampaignMission('glassbone-02')!.sideJob!.rewardId],
    storyFlags: {
      'glassbone.m2.rill_choice': 'kept_bribe',
      'glassbone.m5.pell_confessed_bell': false,
    },
    timestampIso: isoAt(10, 6, 20),
  });
  store = m02ReplayResult.store;

  const gbAfterReplay = store.commands.glassbone;
  const laterMissionsPreserved = gbAfterReplay.completedMissionIds;
  const standingPlansPreservedAtChapter7 = plansEqual(ch7StandingPlansBefore, gbAfterReplay.earnedPlans);
  const earlierHomeChoicesPreserved =
    gbAfterReplay.homeVisitRecords['glassbone-visit-1'].state === 'completed' &&
    gbAfterReplay.homeVisitRecords['glassbone-visit-1'].choiceId === 'over-mast-uncreased' &&
    gbAfterReplay.homeVisitRecords['glassbone-visit-2'].state === 'completed' &&
    gbAfterReplay.homeVisitRecords['glassbone-visit-2'].choiceId === 'towed-collector-and-paid';
  const existingStoryFlagsPreserved =
    gbAfterReplay.localStoryFlags['glassbone.m2.rill_choice'] === 'released_key' &&
    gbAfterReplay.localStoryFlags['glassbone.m5.pell_confessed_bell'] === true;
  const activeRunCheckpointPreservedAfterReplay =
    gbAfterReplay.activeRun?.scenarioId === 'glassbone-07' &&
    gbAfterReplay.activeCheckpoint?.checkpointId === checkpointId;
  const replayDuplicateRewardBlocked =
    m02ReplayResult.grants.newlyPaidSideJobRewardIds.length === 0 &&
    m02ReplayResult.grants.blockedDuplicateSideJobRewardIds.includes(
      getCampaignMission('glassbone-02')!.sideJob!.rewardId
    );

  // 4. Resume Glassbone 07 from the saved failure checkpoint, finish it cleanly, and complete M8 + M9
  const postReplayRestart = resolveRestartOptions(checkpointStore, 'glassbone-07');
  const restoreRes = restoreCampaignCheckpointBundle(sim, postReplayRestart.lastViableCheckpoint, {
    expectedMissionId: 'glassbone-07',
    isRetry: true,
  });
  const resumedEngine = sim.campaignRuntime as CampaignScenarioEngine;
  const resumedAttemptNumber = resumedEngine.attemptNumber;
  const resumedChapterRosterIndex = getCampaignChapterRoster(sim)?.missionIndex ?? null;

  if (restoreRes.ok) {
    resumedEngine.setFlag(`obj:${obj2Id}:done`, true);
    resumedEngine.step();
  }
  const resumedMissionFinishedVictory = restoreRes.ok && resumedEngine.outcome === 'victory';

  if (resumedMissionFinishedVictory) {
    store = recordMissionVictory(store, {
      missionId: 'glassbone-07',
      difficulty: 'standard',
      durationSec: 510,
      timestampIso: isoAt(10, 6, 45),
    }).store;
    store = runGlassboneVisitAction(store, 'glassbone-visit-3', 'full_visits_and_favors', isoAt(10, 7, 15)).store;
    store = recordMissionVictory(store, {
      missionId: 'glassbone-08',
      difficulty: 'standard',
      durationSec: 460,
      timestampIso: isoAt(11, 6, 30),
    }).store;
    store = recordMissionVictory(store, {
      missionId: 'glassbone-09',
      difficulty: 'standard',
      durationSec: 560,
      timestampIso: isoAt(12, 4, 20),
    }).store;
  }

  const campaignFinishedThroughM9 =
    store.commands.glassbone.completedMissionIds.length === 9 &&
    store.commands.glassbone.endingUnlocked &&
    store.commands.glassbone.activeRun === null;

  const passed =
    failureRecordedAsDefeat &&
    activeRunMarkedInterrupted &&
    restartOffersCheckpointAndFresh &&
    replayRoster.chapterIndex === 2 &&
    replayRoster.restrictedComparedToStanding &&
    replayRoster.activePlans.maxYardTier === 1 &&
    replayArchiveView.effectiveDay === 2 &&
    replayArchiveView.hiddenFutureEncounterCount > 0 &&
    replayDuplicateRewardBlocked &&
    laterMissionsPreserved.length === 6 &&
    standingPlansPreservedAtChapter7 &&
    earlierHomeChoicesPreserved &&
    existingStoryFlagsPreserved &&
    activeRunCheckpointPreservedAfterReplay &&
    restoreRes.ok &&
    resumedAttemptNumber === 2 &&
    resumedChapterRosterIndex === 7 &&
    resumedMissionFinishedVictory &&
    campaignFinishedThroughM9;

  return Object.freeze({
    failureMissionId: 'glassbone-07',
    replayedMissionId: 'glassbone-02',
    savedCheckpointId: checkpointId,
    failureRecordedAsDefeat,
    activeRunMarkedInterrupted,
    restartOffersCheckpointAndFresh,
    replayHistoricalChapterIndex: replayRoster.chapterIndex,
    replayRestrictedComparedToStanding: replayRoster.restrictedComparedToStanding,
    replayMaxYardTier: replayRoster.activePlans.maxYardTier,
    replayArchiveEffectiveDay: replayArchiveView.effectiveDay,
    replayArchiveHiddenFutureCount: replayArchiveView.hiddenFutureEncounterCount,
    replayDuplicateRewardBlocked,
    laterMissionsPreserved,
    standingPlansPreservedAtChapter7,
    earlierHomeChoicesPreserved,
    existingStoryFlagsPreserved,
    activeRunCheckpointPreservedAfterReplay,
    checkpointRestoreSucceeded: restoreRes.ok,
    resumedAttemptNumber,
    resumedChapterRosterIndex,
    resumedMissionFinishedVictory,
    campaignFinishedThroughM9,
    interruptedStoreSnapshot,
    finalStoreSnapshot: store,
    passed,
  });
}

// ============================================================================
// Acceptance Check 3B: Compare Glassbone 09 Handoff vs #402 Joint Command
// ============================================================================

export function compareGlassboneHandoffWithJointCommand(): GlassboneHandoffComparisonReport {
  const m09 = evaluateGlassbone09Mechanics({ carriedM8LockerBlanket: true });
  const contractAudit = validateFractureStageContracts();
  const controller = new FractureStageController({ playerCommandId: 'glassbone' });
  const mismatches: string[] = [];

  const activeLeg = controller.getActiveCommandLeg();
  const otherLegs = controller.getOtherLegDispatches();
  const chitinLeg = otherLegs[0];
  const jointEntry = controller.getJointHandoffEntry();
  const yard = controller.getJointYardLayout();

  const coreIdMatches = m09.singleOriginalCoreOnly && controller.coreRelay.getCoreState().coreId === ORIGINAL_CORE_ID;
  const liftTimestampMatches = activeLeg.localTime === '04:10' && activeLeg.missionId === 'glassbone-09';
  const handoffTimestampMatches =
    m09.handedOffToChitin0419 &&
    chitinLeg?.localTime === '04:19' &&
    chitinLeg.missionId === 'chitin-09' &&
    chitinLeg.plateCoord === 'E4' &&
    GLASSBONE_09_MISSION.carryover.sharedBattleLink === 'chitin-09';
  const jointControlTimestampMatches = jointEntry.localTime === '05:02' && jointEntry.commandId === 'joint';
  const outgoingCarrierMatches =
    activeLeg.carrierUnitType === 'engineer' && activeLeg.carrierDisplayName === 'Prism Gyro-Node';
  const incomingReceiverMatches =
    chitinLeg?.carrierUnitType === 'droid' &&
    chitinLeg.carrierDisplayName === 'Mantis Stalker' &&
    chitinLeg.dispatchText.includes('Pell waits for the feet to close');
  const chronologicalOtherLegsMatch =
    otherLegs.map((d) => d.commandId).join(',') === 'chitin,rustborn,aurelia,ironbloom' &&
    otherLegs.map((d) => d.localTime).join(',') === '04:19,04:31,04:46,04:55';
  const allOtherDispatchesZeroRemoteSight = otherLegs.every(
    (d) => !d.grantsRemoteSight && !d.revealsTacticalFog && d.liveTacticalSightCoords.length === 0
  );
  const pellDayOneWitnessMatches = jointEntry.dayOneWitnessId === 'pell' && jointEntry.dayOneWitnessName === 'Pell';
  const callsignMatches = jointEntry.callsign === 'PRISM TACTICIAN';
  const signalRoadMatches = yard.activeCommandRoadName === 'The signal road' && yard.activeCommandRoadCoord === 'E3';

  controller.playDispatches();
  const gate = controller.acceptGateCall();
  const inspectRes = controller.performNonDockingInteraction({ kind: 'inspect_passenger', coord: 'E3' });
  const clerkRes = controller.performNonDockingInteraction({ kind: 'select_clerk', coord: 'C2' });
  const waitState = controller.getWhiteLineWaitState();
  const nonDockingInteractionsHeldNearSide =
    gate.ok &&
    !gate.selectionPreserved &&
    inspectRes.strikerOnNearSide &&
    clerkRes.strikerOnNearSide &&
    !waitState.docked &&
    !waitState.hasCountdownTimer &&
    !waitState.autoDockAllowed;

  const preDockProgress = controller.getSequenceProgress();
  const dock = controller.issueExplicitDockOrder({ explicitReturnOrder: true });
  advanceFractureToCompletion(controller);
  const postDockProgress = controller.getSequenceProgress();

  const thirdNoteAbsentInM9 = m09.thirdNoteAbsentInMission09 && !preDockProgress.threeNoteChimeSounded;
  const thirdNoteUnlockedOnlyInFracture =
    postDockProgress.threeNoteChimeSounded &&
    postDockProgress.threeNoteChimeCueId === FRACTURE_THREE_NOTE_CHIME_CUE_ID &&
    postDockProgress.chimeThreeNoteFireCount === 1;
  const horizonProgressionIntactRisingFractured =
    postDockProgress.horizonHistory.join('->') === 'intact->rising->fractured';
  const explicitDockCompletedAllSixStages =
    dock.ok &&
    controller.phase === 'fractured_complete' &&
    postDockProgress.firedStageOrder.join(',') === FRACTURE_SEQUENCE_STAGE_ORDER.join(',');

  const checks: readonly [string, boolean][] = [
    ['glassbone09MechanicPassed', m09.passed],
    ['fractureContractsValid', contractAudit.ok],
    ['coreIdMatches', coreIdMatches],
    ['liftTimestampMatches', liftTimestampMatches],
    ['handoffTimestampMatches', handoffTimestampMatches],
    ['jointControlTimestampMatches', jointControlTimestampMatches],
    ['outgoingCarrierMatches', outgoingCarrierMatches],
    ['incomingReceiverMatches', incomingReceiverMatches],
    ['chronologicalOtherLegsMatch', chronologicalOtherLegsMatch],
    ['allOtherDispatchesZeroRemoteSight', allOtherDispatchesZeroRemoteSight],
    ['pellDayOneWitnessMatches', pellDayOneWitnessMatches],
    ['callsignMatches', callsignMatches],
    ['signalRoadMatches', signalRoadMatches],
    ['thirdNoteAbsentInM9', thirdNoteAbsentInM9],
    ['thirdNoteUnlockedOnlyInFracture', thirdNoteUnlockedOnlyInFracture],
    ['horizonProgressionIntactRisingFractured', horizonProgressionIntactRisingFractured],
    ['nonDockingInteractionsHeldNearSide', nonDockingInteractionsHeldNearSide],
    ['explicitDockCompletedAllSixStages', explicitDockCompletedAllSixStages],
  ];
  for (const [name, ok] of checks) {
    if (!ok) mismatches.push(name);
  }

  return Object.freeze({
    glassbone09MechanicPassed: m09.passed,
    fractureContractsValid: contractAudit.ok,
    coreIdMatches,
    liftTimestampMatches,
    handoffTimestampMatches,
    jointControlTimestampMatches,
    outgoingCarrierMatches,
    incomingReceiverMatches,
    chronologicalOtherLegsMatch,
    allOtherDispatchesZeroRemoteSight,
    pellDayOneWitnessMatches,
    callsignMatches,
    signalRoadMatches,
    thirdNoteAbsentInM9,
    thirdNoteUnlockedOnlyInFracture,
    horizonProgressionIntactRisingFractured,
    nonDockingInteractionsHeldNearSide,
    explicitDockCompletedAllSixStages,
    mismatches: Object.freeze(mismatches),
    passed: mismatches.length === 0,
  });
}

// ============================================================================
// Acceptance Check 4: Smallest Surviving Force vs. Prepared Army Timings (M1..M9)
// ============================================================================

function buildForceConfigForMission(
  authored: AuthoredCampaignMission,
  mission: CampaignMissionDef,
  preset: 'minimum_surviving' | 'standard'
): CampaignRehearsalForceConfig {
  const lead = authored.startingDetachment[0];
  if (preset === 'minimum_surviving') {
    const minUnits: CampaignRehearsalDetachmentUnit[] = [
      {
        ...lead,
        label: `Minimum Surviving ${lead.label ?? lead.type}`,
        hp: Math.max(25, Math.round((lead.hp ?? 100) * 0.5)),
        maxHp: lead.hp ?? 100,
      },
    ];
    if (mission.index === 8) {
      const pell = authored.startingDetachment.find((u) => u.id === 809);
      if (pell) minUnits.push({ ...pell, hp: 90, maxHp: pell.hp ?? 150 });
    }
    return {
      preset: 'minimum_surviving',
      label: `Ch.${mission.index} smallest surviving force`,
      units: minUnits,
      credits: Math.floor(mission.economy.credits * 0.25),
      alloy: Math.floor(mission.economy.alloy * 0.25),
    };
  }

  const preparedUnits: CampaignRehearsalDetachmentUnit[] = [...authored.startingDetachment];
  const extraType = GLASSBONE_PREPARED_EXTRA_UNIT_TYPE[mission.index];
  const roster = resolveCampaignChapterRoster('glassbone', mission.index);
  if (extraType && roster.allowedTrainableUnits.has(extraType)) {
    const moveClass =
      extraType === 'skimmer' || extraType === 'droid' ? 'hover' : extraType === 'tank' ? 'tracked' : 'infantry';
    preparedUnits.push({
      id: mission.index * 100 + 81,
      type: extraType,
      label: `Prepared Ch.${mission.index} ${extraType} #1`,
      movementClass: moveClass,
      coord: authored.mapOverrides.spawnCoord,
    });
    preparedUnits.push({
      id: mission.index * 100 + 82,
      type: extraType,
      label: `Prepared Ch.${mission.index} ${extraType} #2`,
      movementClass: moveClass,
      coord: authored.mapOverrides.spawnCoord,
    });
  }

  return {
    preset: 'standard',
    label: `Ch.${mission.index} prepared army`,
    units: preparedUnits,
    credits: mission.economy.credits,
    alloy: mission.economy.alloy,
  };
}

function cellHopTicks(
  fromCoord: string,
  toCoord: string,
  widthTiles: number,
  heightTiles: number,
  ticksPerTile: number
): number {
  const dc = Math.abs(fromCoord.charCodeAt(0) - toCoord.charCodeAt(0)) * (widthTiles / 5);
  const dr = Math.abs(fromCoord.charCodeAt(1) - toCoord.charCodeAt(1)) * (heightTiles / 5);
  return Math.max(8, Math.round(Math.hypot(dc, dr) * ticksPerTile));
}

function buildPacedStepsForForce(
  authored: AuthoredCampaignMission,
  mission: CampaignMissionDef,
  preset: 'minimum_surviving' | 'standard'
): readonly CampaignRehearsalStep[] {
  const leadId = authored.startingDetachment[0].id;
  const { widthTiles, heightTiles } = mission.map.footprint;
  const ticksPerTile = preset === 'minimum_surviving' ? 0.95 : 0.4;
  const holdMargin = preset === 'minimum_surviving' ? 14 : 6;
  const steps: CampaignRehearsalStep[] = [
    { simTick: 6, kind: 'briefing.pause', payload: { paused: true, reason: 'mission_briefing' } },
    { simTick: 16, kind: 'briefing.pause', payload: { paused: false, reason: 'mission_briefing' } },
  ];
  let prevCoord: string = authored.mapOverrides.spawnCoord;
  let tick = 22;

  for (const disc of authored.discoveries) {
    tick += cellHopTicks(prevCoord, disc.coord, widthTiles, heightTiles, ticksPerTile);
    steps.push({
      simTick: tick,
      kind: 'unit.move',
      payload: { unitId: leadId, coord: disc.coord, witnessDiscoveryId: disc.id },
    });
    prevCoord = disc.coord;
    tick += holdMargin;
  }

  if (preset === 'standard' && mission.sideJob) {
    tick += cellHopTicks(prevCoord, mission.sideJob.acceptCoord, widthTiles, heightTiles, ticksPerTile);
    steps.push({ simTick: tick, kind: 'unit.move', payload: { unitId: leadId, coord: mission.sideJob.acceptCoord } });
    prevCoord = mission.sideJob.acceptCoord;
    tick += 6;
    steps.push({ simTick: tick, kind: 'side_job.accept', payload: { sideJobId: mission.sideJob.id, unitId: leadId } });
    tick += 6;
    steps.push({
      simTick: tick,
      kind: 'side_job.progress',
      payload: { sideJobId: mission.sideJob.id, stepId: 'complete', summary: mission.sideJob.title, delta: 1 },
    });
    tick += 4;
    steps.push({ simTick: tick, kind: 'reward.grant', payload: { rewardId: mission.sideJob.rewardId } });
    tick += 6;
  }

  const cpId = mission.retry.checkpoints[0]?.id ?? `${mission.id}-cp`;
  steps.push({ simTick: tick, kind: 'checkpoint.request', payload: { checkpointId: cpId } });
  tick += holdMargin;

  for (const obj of mission.objectives) {
    if (obj.priority !== 'primary') continue;
    if (obj.targetCoords?.[0]) {
      tick += cellHopTicks(prevCoord, obj.targetCoords[0], widthTiles, heightTiles, ticksPerTile);
      steps.push({ simTick: tick, kind: 'unit.move', payload: { unitId: leadId, coord: obj.targetCoords[0] } });
      prevCoord = obj.targetCoords[0];
      tick += holdMargin;
    }
    steps.push({ simTick: tick, kind: 'state.flag', payload: { flag: `obj:${obj.id}:done`, value: true } });
    tick += 6;
  }

  return steps;
}

function measureForcePreset(
  authored: AuthoredCampaignMission,
  mission: CampaignMissionDef,
  preset: 'minimum_surviving' | 'standard'
): GlassboneForceRunMetrics {
  const force = buildForceConfigForMission(authored, mission, preset);
  const customSteps = buildPacedStepsForForce(authored, mission, preset);
  const runA = rehearseAuthoredMission(authored, {
    routeId: `${authored.missionId}:${preset}:a`,
    routeKind: preset === 'minimum_surviving' ? 'no_errand' : 'standard',
    includeSideJob: preset === 'standard',
    force,
    customSteps,
  });
  const runB = rehearseAuthoredMission(authored, {
    routeId: `${authored.missionId}:${preset}:b`,
    routeKind: preset === 'minimum_surviving' ? 'no_errand' : 'standard',
    includeSideJob: preset === 'standard',
    force,
    customSteps,
  });
  const mandatory = runA.report.reachableObjectives.filter((o) => o.mandatory);

  return Object.freeze({
    forcePreset: preset,
    forceLabel: force.label ?? preset,
    unitCount: runA.report.forceSummary.startingUnitCount,
    survivingUnitCount: runA.report.forceSummary.survivingUnitCount,
    credits: runA.report.forceSummary.startingCredits,
    alloy: runA.report.forceSummary.startingAlloy,
    outcome: runA.report.outcome,
    finalTick: runA.report.finalTick,
    elapsedBattleTimeSec: runA.report.elapsedBattleTimeSec,
    pausedBriefingSec: runA.report.pausedBriefingSec,
    exploredCoverageRatio: Math.round(runA.report.visibilitySummary.exploredCoverageRatio * 1000) / 1000,
    reachableMandatoryCount: mandatory.filter((o) => o.reachable).length,
    totalMandatoryCount: mandatory.length,
    futurePlansLeaked: runA.hiddenFuturePlansLeaked,
    diagnosticsErrorCount: runA.report.diagnostics.errorCount,
    stateHash: runA.report.stateHash,
    deterministicRepeatMatch: runA.report.stateHash === runB.report.stateHash,
  });
}

export function rehearseGlassboneForceTimings(): readonly GlassboneForceTimingObservation[] {
  return Object.freeze(
    GLASSBONE_MISSIONS.map((authored) => {
      const mission = getCampaignMission(authored.missionId)!;
      const smallestSurviving = measureForcePreset(authored, mission, 'minimum_surviving');
      const preparedArmy = measureForcePreset(authored, mission, 'standard');
      const timingDeltaSec =
        Math.round((smallestSurviving.elapsedBattleTimeSec - preparedArmy.elapsedBattleTimeSec) * 1000) / 1000;
      const passed =
        smallestSurviving.outcome === 'victory' &&
        preparedArmy.outcome === 'victory' &&
        smallestSurviving.diagnosticsErrorCount === 0 &&
        preparedArmy.diagnosticsErrorCount === 0 &&
        smallestSurviving.futurePlansLeaked.length === 0 &&
        preparedArmy.futurePlansLeaked.length === 0 &&
        smallestSurviving.reachableMandatoryCount === smallestSurviving.totalMandatoryCount &&
        preparedArmy.reachableMandatoryCount === preparedArmy.totalMandatoryCount &&
        smallestSurviving.deterministicRepeatMatch &&
        preparedArmy.deterministicRepeatMatch;

      return Object.freeze({
        missionId: authored.missionId,
        missionIndex: mission.index,
        title: mission.title,
        day: mission.day,
        sheetDurationMinutes: mission.durationMinutes,
        smallestSurviving,
        preparedArmy,
        timingDeltaSec,
        routeNotes: GLASSBONE_ROUTE_NOTES[mission.index],
        proseAdjustmentNeeded: false as const,
        passed,
      });
    })
  );
}

// ============================================================================
// Unified #405 Glassbone Full-Campaign Verification Entrypoint
// ============================================================================

export function verifyGlassboneFullCampaign(): GlassboneFullCampaignVerificationReport {
  const fullPlaythrough = runGlassboneCampaignPlaythrough('full_visits_and_favors');
  const noFavorsPlaythrough = runGlassboneCampaignPlaythrough('no_side_favors');
  const standingPlansIdenticalAcrossModes =
    fullPlaythrough.chapters.every(
      (ch, i) => ch.standingPlanHash === noFavorsPlaythrough.chapters[i]?.standingPlanHash
    ) && plansEqual(fullPlaythrough.standingEarnedPlansFinal, noFavorsPlaythrough.standingEarnedPlansFinal);
  const continuityThreads = verifyGlassboneContinuityThreads();
  const failureReplayResume = verifyGlassboneFailureReplayAndResume();
  const handoffComparison = compareGlassboneHandoffWithJointCommand();
  const forceTimings = rehearseGlassboneForceTimings();

  const allPassed =
    fullPlaythrough.allPassed &&
    noFavorsPlaythrough.allPassed &&
    standingPlansIdenticalAcrossModes &&
    continuityThreads.every((t) => t.passed) &&
    failureReplayResume.passed &&
    handoffComparison.passed &&
    forceTimings.every((f) => f.passed);

  const summaryHash = computeCanonicalHash({
    fullChapters: fullPlaythrough.chapters.map((c) => c.missionStateHash),
    noFavorsChapters: noFavorsPlaythrough.chapters.map((c) => c.missionStateHash),
    continuity: continuityThreads.map((t) => [t.threadId, t.passed]),
    failureReplayResume: [failureReplayResume.passed, failureReplayResume.resumedAttemptNumber],
    handoff: [handoffComparison.passed, handoffComparison.mismatches],
    forceHashes: forceTimings.map((f) => [f.smallestSurviving.stateHash, f.preparedArmy.stateHash]),
  });

  return Object.freeze({
    fullPlaythrough,
    noFavorsPlaythrough,
    standingPlansIdenticalAcrossModes,
    continuityThreads,
    failureReplayResume,
    handoffComparison,
    forceTimings,
    allPassed,
    summaryHash,
  });
}
