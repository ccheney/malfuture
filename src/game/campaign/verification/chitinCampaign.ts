import { SAVE_VERSION } from '../../sim/saveVersion.js';
/**
 * End-to-End Chitin Covenant Campaign Verifier ("A Private Sunrise" — Issue #406).
 *
 * Connects all nine Chitin chapters (`chitin-01`..`chitin-09`), all three walkable
 * home visits (`chitin-visit-1`..`3` at *The place for little things*), Opening Film
 * + Broadcasts 1–3 (#343), civilian archive spoiler gating (#344), mid-campaign
 * saved-failure checkpoints + earlier chapter replay (#334), Day 12 relay handoff
 * (`04:10 -> 04:19 -> 04:31` -> `05:02` joint command #402), and post-Fracture Last
 * Lift delivery + private `"For you"` letter (#403) to the real `CampaignProfileStore`.
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import { CIVILIAN_ARCHIVE_ITEM_BY_ID } from '../archive/catalog.js';
import {
  canDiscoverArchiveItemPrimary,
  createArchiveLedger,
  findAuthorNoteLeaks,
  projectArchiveReaderView,
  recordArchiveEncounter,
  syncArchiveLedgerToProfile,
} from '../archive/reader.js';
import type { ArchiveEncounterLedger, ArchiveReaderContext } from '../archive/types.js';
import { CampaignBroadcastPlayer } from '../broadcasts/player.js';
import { FORBIDDEN_EARLY_CHIME_CUE_ID } from '../broadcasts/types.js';
import { getCampaignMission } from '../catalog.js';
import {
  attachCampaignChapterRoster,
  buildChapterRosterHudView,
  getCampaignChapterRoster,
  resolveCampaignChapterRoster,
} from '../chapterRoster.js';
import {
  captureCampaignCheckpointBundle,
  createCampaignCheckpointStore,
  resolveRestartOptions,
  restoreCampaignCheckpointBundle,
  saveCampaignCheckpointToStore,
  serializeCampaignCheckpointBundle,
  type CampaignCheckpointSimLike,
} from '../checkpoints.js';
import {
  CHITIN_AUTHORED_MISSIONS,
  CHITIN_PRIVATE_MEMORIES,
  MINERS_SEA_ENVELOPE_TEXT,
  auditChitinMissionPrivateMemoryNonLeak,
  openLittleThingsHome,
  readChitinHomeRestorationStatus,
  rehearseChitin01BitterPatch,
  rehearseChitin02Supper,
  rehearseChitin03MilkTeeth,
  rehearseChitin04FortyHooks,
  rehearseChitin05BodyForJourney,
  rehearseChitin06WeightOfShip,
  rehearseChitin07HoleInChoir,
  rehearseChitin08WhatMouthIsFor,
  rehearseChitin09LengthOfBreath,
  resolveLittleThingsStage,
  verifyChitinChapterProgression,
} from '../content/chitin/index.js';
import { rehearseAuthoredMission, type AuthoredCampaignMission } from '../content/missionKit.js';
import { ORIGINAL_CORE_ID } from '../coreRelay/index.js';
import { FRACTURE_SEQUENCE_STAGES, FractureStageController } from '../finale/fractureStage.js';
import {
  LAST_LIFT_ASCENT_DURATION_MS,
  LAST_LIFT_PICTURE_REST_MS,
  LastLiftDeliveryController,
} from '../finale/lastLiftDelivery.js';
import { FRACTURE_THREE_NOTE_CHIME_CUE_ID } from '../finale/types.js';
import { readCommandHomeFavorLedger } from '../homes/homeSystem.js';
import { getMissionCalendarDay } from '../narrative/continuity.js';
import { parseAndMigrateCampaignProfiles, serializeCampaignProfileEnvelope } from '../profileMigrations.js';
import {
  createFreshCampaignProfileStore,
  markActiveRunsInterrupted,
  recordMissionVictory,
  resolveHomeVisitHistoricalPlans,
  resolveMissionHistoricalPlans,
  resolvePlaySessionPlans,
  startCampaignRun,
  summarizeCampaignProfiles,
  updateActiveRunCheckpoint,
  type CampaignCommandProfileRecord,
  type CampaignFreightManifestCard,
  type CampaignProfileStore,
} from '../profiles.js';
import { CampaignScenarioEngine, createRuntimeScenarioFromMission } from '../runtime/scenarioEngine.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS,
  makeMissionId,
  type CampaignBroadcastId,
  type CampaignDifficultyId,
  type CampaignHomeVisitId,
  type CampaignMissionId,
  type CampaignMissionIndex,
} from '../types.js';

export type ChitinCampaignPlaythroughMode = 'full_visits_and_favors' | 'no_side_favors_visits_declined';
export type ChitinLiftOptionId = 'chitin-lift-long-mother' | 'chitin-lift-nursery';

export interface ChitinBroadcastCheck {
  readonly broadcastId: CampaignBroadcastId;
  readonly horizonIntact: boolean;
  readonly zeroEarlyThreeNoteChime: boolean;
  readonly perspectiveChitin: boolean;
  readonly ordersDispatchedLive: number;
  readonly duplicateBlockedOnReplay: number;
  readonly transcriptLength: number;
}

export interface ChitinArchiveGateCheck {
  readonly chapterIndex: CampaignMissionIndex;
  readonly calendarDay: number;
  readonly newlyDiscoveredIds: readonly string[];
  readonly blockedFutureIds: readonly string[];
  readonly visibleEntryCount: number;
  readonly futureEntriesLeaked: number;
  readonly authorNoteLeaks: number;
}

export interface ChitinChapterPostCheck {
  readonly missionId: CampaignMissionId;
  readonly chapterIndex: CampaignMissionIndex;
  readonly missionOutcome: string;
  readonly bespokeScenarioVictory: boolean;
  readonly completedCount: number;
  readonly unlockedCount: number;
  readonly endingUnlocked: boolean;
  readonly standingPlansMatchHighestUnlocked: boolean;
  readonly historicalReplayLimitsVerified: boolean;
  readonly historicalHomeVisitLimitsVerified: boolean;
  readonly milestonePlanCheckOk: boolean;
  readonly hiddenFuturePlansLeaked: readonly string[];
  readonly privacyAuditOk: boolean;
  readonly archiveGate: ChitinArchiveGateCheck;
  readonly errors: readonly string[];
}

export interface ChitinHomeVisitPlaythroughRecord {
  readonly visitId: CampaignHomeVisitId;
  readonly stageId: string;
  readonly mode: 'completed' | 'declined';
  readonly finalVisitState: string;
  readonly archivedFromDecline: boolean;
  readonly favorsCountAfterVisit: number;
  readonly elderLegInanimate: boolean;
  readonly privacyAuditOk: boolean;
  readonly nextMissionId: CampaignMissionId | null;
  readonly nextMissionLeakAuditOk: boolean;
}

export interface ChitinFinaleRunSummary {
  readonly witnessedOtherLegsCount: number;
  readonly activeLegTime: string;
  readonly activeLegCarrier: string;
  readonly jointControlCallsign: string;
  readonly jointControlDayOneWitness: string;
  readonly untimedWhiteLineHoldOk: boolean;
  readonly nonDockingInteractionsPreservedWait: boolean;
  readonly fractureSixStagesOrdered: boolean;
  readonly threeNoteChimeCueId: string | null;
  readonly finalHorizonState: string;
  readonly chosenLiftOptionId: ChitinLiftOptionId;
  readonly roadName: string;
  readonly bothGroupsHeard: boolean;
  readonly tikHiddenDuringAscent: boolean;
  readonly epilogueClosingBeat: string;
  readonly returnedToMainMenu: boolean;
  readonly freightCard: CampaignFreightManifestCard | null;
  readonly postFractureLastLetterPrivateOk: boolean;
  readonly postFractureChorusRefusedAllCount: number;
  readonly postFracturePrivacyAuditOk: boolean;
}

export interface ChitinCampaignPlaythroughReport {
  readonly ok: boolean;
  readonly mode: ChitinCampaignPlaythroughMode;
  readonly difficulty: CampaignDifficultyId;
  readonly startedWithZeroHistory: boolean;
  readonly broadcasts: readonly ChitinBroadcastCheck[];
  readonly chapters: readonly ChitinChapterPostCheck[];
  readonly visits: readonly ChitinHomeVisitPlaythroughRecord[];
  readonly finale: ChitinFinaleRunSummary;
  readonly persistenceRoundTripOk: boolean;
  readonly otherCommandsUntouched: boolean;
  readonly paidSideJobRewardsCount: number;
  readonly standingCompletedMissions: number;
  readonly standingHomeFavorsCount: number;
  readonly finalStore: CampaignProfileStore;
  readonly errors: readonly string[];
}

export type ChitinContinuityThreadId =
  | 'first_tracks'
  | 'surviving_clutch_paint'
  | 'private_sunrise'
  | 'folded_foot'
  | 'the_letter';

export interface ChitinContinuityVariantCheck {
  readonly variantId: string;
  readonly kind: 'winning_discovered' | 'alternate' | 'missed_discovery';
  readonly ok: boolean;
  readonly summary: string;
  readonly evidence: Readonly<Record<string, boolean | string | number>>;
}

export interface ChitinContinuityThreadReport {
  readonly threadId: ChitinContinuityThreadId;
  readonly title: string;
  readonly ok: boolean;
  readonly variants: readonly ChitinContinuityVariantCheck[];
  readonly errors: readonly string[];
}

export interface ChitinContinuityMatrixReport {
  readonly ok: boolean;
  readonly threads: readonly ChitinContinuityThreadReport[];
  readonly errors: readonly string[];
}

export interface ChitinHandoffComparisonReport {
  readonly ok: boolean;
  readonly coreIdMatches: boolean;
  readonly coreSingletonCount: number;
  readonly incomingLeg0410Matches: boolean;
  readonly activeLeg0419Matches: boolean;
  readonly outgoingLeg0431Matches: boolean;
  readonly otherFourLegsWitnessedOnlyNoRemoteSight: boolean;
  readonly jointCommand0502Matches: boolean;
  readonly chitin09HandoffLocalTime: string;
  readonly chitin09ReceiverType: string;
  readonly fixtureNextLegLocalTime: string;
  readonly fixtureNextLegCarrierType: string;
  readonly fixtureJointCallsign: string;
  readonly fixtureJointDayOneWitness: string;
  readonly coalLiftDefeatVerified: boolean;
  readonly errors: readonly string[];
}

export interface ChitinRecoveryAndHandoffReport {
  readonly ok: boolean;
  readonly failedMissionId: 'chitin-08';
  readonly replayedEarlierMissionId: 'chitin-03';
  readonly checkpointSavedAtTick: number;
  readonly failureRecorded: boolean;
  readonly restartOptionsIncludeCheckpointAndFresh: boolean;
  readonly earlierReplayHistoricalChapterIndex: number;
  readonly earlierReplayRestrictedComparedToStanding: boolean;
  readonly earlierReplayStrippedLaterChitinPlans: boolean;
  readonly earlierReplayArchiveSpoilerCapped: boolean;
  readonly earlierReplayPreservedLaterCompletionsAndChoices: boolean;
  readonly earlierReplayBlockedDuplicateSideJobReward: boolean;
  readonly resumedMissionAttemptNumber: number;
  readonly resumedMissionRestoredChapter8Roster: boolean;
  readonly resumedMissionVictoryRecorded: boolean;
  readonly unlockedMission09AfterResume: boolean;
  readonly handoffComparison: ChitinHandoffComparisonReport;
  readonly errors: readonly string[];
}

export interface ChitinForceTimingRow {
  readonly missionId: CampaignMissionId;
  readonly chapterIndex: CampaignMissionIndex;
  readonly title: string;
  readonly location: string;
  readonly footprintLabel: string;
  readonly targetDurationMin: readonly [number, number];
  readonly minimumSurviving: {
    readonly startingUnits: number;
    readonly survivingUnits: number;
    readonly startingCredits: number;
    readonly startingAlloy: number;
    readonly finalTick: number;
    readonly battleTimeSec: number;
    readonly pausedBriefingSec: number;
    readonly exploredCellCount: number;
    readonly reachablePrimaryCount: number;
    readonly outcome: string;
    readonly mapValid: boolean;
    readonly diagnosticErrors: number;
    readonly deterministicHash: string;
  };
  readonly preparedArmy: {
    readonly startingUnits: number;
    readonly survivingUnits: number;
    readonly startingCredits: number;
    readonly startingAlloy: number;
    readonly finalTick: number;
    readonly battleTimeSec: number;
    readonly pausedBriefingSec: number;
    readonly exploredCellCount: number;
    readonly reachablePrimaryCount: number;
    readonly sideJobRewardsGranted: number;
    readonly outcome: string;
    readonly mapValid: boolean;
    readonly diagnosticErrors: number;
    readonly deterministicHash: string;
  };
  readonly gentleOutcome: string;
  readonly hardOutcome: string;
  readonly deterministicRepeatMatch: boolean;
  readonly proseTimingNote: string;
}

export interface ChitinForceTimingMatrixReport {
  readonly ok: boolean;
  readonly rows: readonly ChitinForceTimingRow[];
  readonly errors: readonly string[];
}

export interface ChitinFullCampaignVerificationReport {
  readonly ok: boolean;
  readonly withVisitsAndFavors: ChitinCampaignPlaythroughReport;
  readonly withoutSideFavors: ChitinCampaignPlaythroughReport;
  readonly continuityThreads: ChitinContinuityMatrixReport;
  readonly recoveryAndHandoff: ChitinRecoveryAndHandoffReport;
  readonly forceTimingMatrix: ChitinForceTimingMatrixReport;
  readonly progressionAuditOk: boolean;
  readonly errors: readonly string[];
}

// ============================================================================
// Deterministic Helpers & Chitin Archive Schedule
// ============================================================================

const BASE_EPOCH_MS = Date.UTC(2026, 11, 1, 6, 0, 0);

function deterministicIso(offsetMinutes: number): string {
  return new Date(BASE_EPOCH_MS + offsetMinutes * 60_000).toISOString();
}

const ARCHIVE_DISCOVERIES_BY_CHAPTER: Readonly<
  Record<CampaignMissionIndex, { readonly discover: readonly string[]; readonly blockedFuture: readonly string[] }>
> = Object.freeze({
  1: Object.freeze({
    discover: Object.freeze(['press-day-01']),
    blockedFuture: Object.freeze(['exchange-clean-genomics', 'inside-tooth-agreement', 'press-day-12']),
  }),
  2: Object.freeze({
    discover: Object.freeze(['press-day-02', 'exchange-clean-genomics']),
    blockedFuture: Object.freeze(['inside-rescue-nim', 'inside-calving-columns', 'press-day-10']),
  }),
  3: Object.freeze({
    discover: Object.freeze(['press-day-04', 'inside-rescue-nim', 'inside-forty-ull', 'inside-tooth-agreement']),
    blockedFuture: Object.freeze(['inside-calving-columns', 'press-day-08', 'press-day-12']),
  }),
  4: Object.freeze({
    discover: Object.freeze(['press-day-05', 'inside-spare-bed-y9', 'inside-ceiling-lesson', 'inside-calving-columns']),
    blockedFuture: Object.freeze(['press-day-07', 'press-day-10', 'after-month-08-kitchen']),
  }),
  5: Object.freeze({
    discover: Object.freeze(['press-day-07']),
    blockedFuture: Object.freeze(['press-day-08', 'press-day-11', 'after-month-08-kitchen']),
  }),
  6: Object.freeze({
    discover: Object.freeze(['press-day-08']),
    blockedFuture: Object.freeze(['press-day-10', 'press-day-12', 'after-month-08-kitchen']),
  }),
  7: Object.freeze({
    discover: Object.freeze(['press-day-10']),
    blockedFuture: Object.freeze(['press-day-11', 'press-day-12', 'after-month-08-kitchen']),
  }),
  8: Object.freeze({
    discover: Object.freeze(['press-day-11']),
    blockedFuture: Object.freeze(['press-day-12', 'after-month-08-kitchen']),
  }),
  9: Object.freeze({
    discover: Object.freeze(['press-day-12']),
    blockedFuture: Object.freeze(['after-month-08-kitchen']),
  }),
});

const PROSE_TIMING_NOTES: Readonly<Record<CampaignMissionIndex, string>> = Object.freeze({
  1: 'Non-lethal first exclusion fence; 30s gather grace at C5 spring; solo Stalker (5 left at C1) verified.',
  2: 'Delay third hungry family until Grazer recalls & brood stores open (1,300 cr); 1 crack mendable by wardens.',
  3: '100s/fan Aurelia harvest pace; stone road A4 fallback saves 2 living clutches if shortcut stripped.',
  4: 'Any fan vent order valid; stolen east motor recoverable on foot at E1; ruined fan leaves lower panel.',
  5: '6 filled pockets per molt across 3 beds (2 beds suffice); caught harvesters shunt cleanly on road molts.',
  6: '5-minute evacuation window from first ward pickup; 90s blue / 180s red rise; longest walk without paint/auction valid.',
  7: '4-minute post-severance dual-nest defense; 3 local stomach deliveries/bank with zero shared-bank double charge.',
  8: 'Untimed Long Mother admission after 3 eight-mark work boards fold; foreman winch fallback for outer braces.',
  9: '8s air-sac contraction drop recoverable via side graze; B5 feed chute clears full hoppers; 04:31 mine ramp handoff.',
});

function playChitinBroadcast(player: CampaignBroadcastPlayer, broadcastId: CampaignBroadcastId): ChitinBroadcastCheck {
  const script = player.play(broadcastId, { commandId: 'chitin' });
  player.advance(script.totalDurationMs + 100);
  const liveCount = player
    .getDispatchHistory()
    .filter((r) => r.broadcastId === broadcastId && r.commandId === 'chitin').length;
  const blockedBefore = player.getState().blockedDuplicateDispatchCount;

  // Replay once to guarantee idempotent zero-duplicate dispatch
  const replayScript = player.replay(broadcastId, { commandId: 'chitin' });
  player.advance(replayScript.totalDurationMs + 100);
  const blockedDelta = player.getState().blockedDuplicateDispatchCount - blockedBefore;

  const zeroEarlyThreeNoteChime = script.beats.every(
    (b) => b.chimeNoteCount <= 2 && !b.audioCueIds.includes(FORBIDDEN_EARLY_CHIME_CUE_ID)
  );
  const transcriptText = player.getTranscriptText(broadcastId, 'chitin');
  player.close();

  return Object.freeze({
    broadcastId,
    horizonIntact: script.horizonState === 'intact',
    zeroEarlyThreeNoteChime,
    perspectiveChitin: script.perspective.commandId === 'chitin' && script.perspective.roleTitle === 'Swarm Oracle',
    ordersDispatchedLive: liveCount,
    duplicateBlockedOnReplay: blockedDelta,
    transcriptLength: transcriptText.length,
  });
}

function buildChitinArchiveContext(
  profile: CampaignCommandProfileRecord,
  day: number,
  witnessedClueIds: readonly string[],
  replayMissionId?: CampaignMissionId
): ArchiveReaderContext {
  const completedVisits = (Object.keys(profile.homeVisitRecords) as CampaignHomeVisitId[]).filter(
    (id) => profile.homeVisitRecords[id].state === 'completed'
  );
  const declinedVisits = (Object.keys(profile.homeVisitRecords) as CampaignHomeVisitId[]).filter(
    (id) => profile.homeVisitRecords[id].state === 'declined'
  );
  return {
    commandId: 'chitin',
    currentDay: day as ArchiveReaderContext['currentDay'],
    fractureCompleted: profile.endingCompleted,
    completedMissionIds: profile.completedMissionIds,
    completedHomeVisitIds: completedVisits,
    declinedHomeVisitIds: declinedVisits,
    witnessedClueIds,
    ...(replayMissionId ? { replayMissionId } : {}),
  };
}

function runArchiveGateForChapter(
  ledger: ArchiveEncounterLedger,
  profile: CampaignCommandProfileRecord,
  chapterIndex: CampaignMissionIndex,
  witnessedClueIds: readonly string[],
  timestampIso: string
): { readonly ledger: ArchiveEncounterLedger; readonly check: ChitinArchiveGateCheck } {
  const missionId = makeMissionId('chitin', chapterIndex);
  const day = getMissionCalendarDay(missionId) ?? 12;
  const ctx = buildChitinArchiveContext(profile, day, witnessedClueIds);
  const schedule = ARCHIVE_DISCOVERIES_BY_CHAPTER[chapterIndex];

  let nextLedger = ledger;
  const newlyDiscoveredIds: string[] = [];
  for (const itemId of schedule.discover) {
    const res = recordArchiveEncounter(nextLedger, {
      itemId,
      context: ctx,
      chapterId: missionId,
      timestampIso,
    });
    nextLedger = res.ledger;
    if (res.added) newlyDiscoveredIds.push(itemId);
  }

  const blockedFutureIds: string[] = [];
  for (const futureId of schedule.blockedFuture) {
    const item = CIVILIAN_ARCHIVE_ITEM_BY_ID.get(futureId);
    if (item && !canDiscoverArchiveItemPrimary(item, ctx)) {
      blockedFutureIds.push(futureId);
    }
  }

  const view = projectArchiveReaderView(nextLedger, ctx);
  let futureEntriesLeaked = 0;
  let authorNoteLeaks = 0;
  for (const entry of view.entries) {
    if (entry.item.inWorldDay === 'post-fracture' || entry.item.inWorldDay > day) {
      futureEntriesLeaked += 1;
    }
    authorNoteLeaks += findAuthorNoteLeaks(`${entry.item.title}\n${entry.silentReadingText}`).length;
  }

  return {
    ledger: nextLedger,
    check: Object.freeze({
      chapterIndex,
      calendarDay: day,
      newlyDiscoveredIds: Object.freeze(newlyDiscoveredIds),
      blockedFutureIds: Object.freeze(blockedFutureIds),
      visibleEntryCount: view.entries.length,
      futureEntriesLeaked,
      authorNoteLeaks,
    }),
  };
}

function checkChitinChapterMilestone(chapterIndex: CampaignMissionIndex): boolean {
  const roster = resolveCampaignChapterRoster('chitin', chapterIndex);
  switch (chapterIndex) {
    case 1:
      return roster.visibleTabs.length === 0 && !roster.hasAnyProduction;
    case 2:
      return roster.allowedBuildableBuildings.has('refinery') && roster.allowedTrainableUnits.has('droid');
    case 3:
      return roster.allowedResearch.has('upg_rad_shield') && roster.allowedTrainableUnits.has('tank');
    case 4:
      return roster.allowedResearch.has('upg_sensors') && roster.allowedTrainableUnits.has('engineer');
    case 5:
      return (
        roster.allowedBuildableBuildings.has('tech') &&
        roster.allowedDoctrines.has('chitin_symbiosis') &&
        roster.allowedDoctrines.has('chitin_brood_swarm') &&
        roster.allowedResearch.has('upg_armor_hp') &&
        roster.allowedChitinMorphs.droid.includes('purge') &&
        roster.allowedChitinMorphs.tank.length === 0
      );
    case 6:
      return (
        roster.allowedBuildableBuildings.has('sleeper') &&
        roster.allowedResearch.has('upg_harv_boost') &&
        roster.allowedChitinMorphs.tank.length === 0
      );
    case 7:
      return (
        roster.allowedTrainableUnits.has('mcv') &&
        roster.allowedTrainableUnits.has('dropship') &&
        roster.allowedChitinMorphs.tank.length === 0
      );
    case 8:
      return (
        roster.maxYardTier === 4 &&
        roster.allowedTrainableUnits.has('leviathan') &&
        roster.allowedChitinMorphs.tank.includes('siege') &&
        roster.allowedChitinMorphs.tank.includes('railgun')
      );
    case 9:
      return roster.fieldOnlyCoreObjective && roster.canManufactureCore === false;
  }
}

function runBespokeChitinScenario(
  chapterIndex: CampaignMissionIndex,
  mode: ChitinCampaignPlaythroughMode,
  flags: Readonly<Record<string, boolean | string | number>>,
  difficulty: CampaignDifficultyId
): { readonly victory: boolean; readonly extraFlags: Readonly<Record<string, boolean | string | number>> } {
  const withFavors = mode === 'full_visits_and_favors';
  switch (chapterIndex) {
    case 1: {
      const res = rehearseChitin01BitterPatch({
        difficulty,
        foxAction: withFavors ? 'lead_over_moss' : 'skip_fox',
        leaveFiveAtHome: !withFavors,
      });
      return {
        victory: res.victory,
        extraFlags: {
          'chitin.m1_fox_outcome': res.foxOutcome,
          'chitin.m1_surviving_original_stalkers': res.survivingOriginalStalkersAtSpring,
        },
      };
    }
    case 2: {
      const moonKept = flags['chitin.mechanical_moon_kept'] === true;
      const res = rehearseChitin02Supper({
        difficulty,
        homeMechanicalMoonKept: moonKept,
        turnstileMode: withFavors ? 'full_six_tooth_tune' : 'skipped',
        grazeLastNurseryPatchByMistake: !withFavors,
      });
      return {
        victory: res.victory && res.shoreBlueLitFromHomeVisit1 === moonKept,
        extraFlags: {
          'chitin.m2_shore_blue_lit': res.shoreBlueLitFromHomeVisit1,
          'chitin.m2_spoon_wall_picture_earned': res.spoonMemoryPictureEarned,
        },
      };
    }
    case 3: {
      const res = rehearseChitin03MilkTeeth({
        difficulty,
        reedAction: withFavors ? 'stop_on_wet_stone' : 'smelt_for_mold',
        shortcutStripped: !withFavors,
      });
      return {
        victory: res.victory,
        extraFlags: {
          'chitin.m3_reed_stamp_outcome': res.reedStampOutcome,
          'chitin.m3_milk_tooth_paint': res.milkToothPaintTrackedForM6,
          'chitin.m3_clutches_saved': res.livingClutchesSaved,
          'chitin.clutches_saved': res.livingClutchesSaved,
        },
      };
    }
    case 4: {
      const res = rehearseChitin04FortyHooks({
        difficulty,
        ventOrder: withFavors ? ['south', 'west', 'east'] : ['east', 'west', 'south'],
        cinemaOrder: withFavors
          ? ['wool_coat', 'expensive_fruit', 'open_lift']
          : ['open_lift', 'expensive_fruit', 'wool_coat'],
        recoverStolenEastMotor: !withFavors,
        useCollapsedLowerPanel: !withFavors,
      });
      return {
        victory: res.victory,
        extraFlags: { 'chitin.m4_audience_outcome': res.audienceOutcome },
      };
    }
    case 5: {
      const res = rehearseChitin05BodyForJourney({
        difficulty,
        doctrine: withFavors ? 'chitin_symbiosis' : 'chitin_brood_swarm',
        loseEastBed: !withFavors,
        saltTrainMode: withFavors ? 'moths_slow_sampling_glass' : 'moths_kept_in_shade_home',
      });
      return {
        victory: res.victory && res.mantisToPurgeUnlockedInCh5 && res.crusherMorphsStillHiddenInCh5,
        extraFlags: {
          'chitin.m5_doctrine': res.doctrineChosen,
          'chitin.m5_surviving_beds': res.survivingBeds,
        },
      };
    }
    case 6: {
      const paint = flags['chitin.m3_milk_tooth_paint'] === true;
      const res = rehearseChitin06WeightOfShip({
        difficulty,
        m3MilkToothPaint: paint,
        barrowChoice: withFavors ? 'returned_d2_shutter' : 'skipped',
      });
      return {
        victory: res.victory && res.m3MilkToothPaintActive === paint,
        extraFlags: { 'chitin.m6_barrow_choice': res.barrowChoice },
      };
    }
    case 7: {
      const res = rehearseChitin07HoleInChoir({
        difficulty,
        lastDeliveryBank: withFavors ? 'west' : 'east',
        rootWestOffIdeal: !withFavors,
        deliverWalkingParcel: withFavors,
        runOverlandBypassRescue: true,
      });
      return {
        victory: res.victory && !res.sharedBankDoubleCharged && res.nimAfterwardKeptStrictlyPrivate,
        extraFlags: { 'chitin.m7_shell_warning_active': res.walkingParcelShellWarningActive },
      };
    }
    case 8: {
      const rawFox = flags['chitin.m1_fox_outcome'];
      const m1FoxOutcome =
        rawFox === 'led_over_moss' || rawFox === 'attacked_and_chased' || rawFox === 'never_met'
          ? rawFox
          : withFavors
            ? 'led_over_moss'
            : 'never_met';
      const res = rehearseChitin08WhatMouthIsFor({
        difficulty,
        m1FoxOutcome,
        recallAbsorbedWorkers: true,
        attemptCenterCeilingDrop: true,
      });
      return {
        victory: res.victory && res.crusherMorphsAndT4UnlockedInCh8 && res.shotsFiredAtLongMother === 0,
        extraFlags: { 'chitin.m8_reserve_unlock_mechanism': res.reserveUnlockMechanism },
      };
    }
    case 9: {
      const res = rehearseChitin09LengthOfBreath({
        difficulty,
        valveSolveMethod: withFavors ? 'sight_bubble' : 'sound_cough_valve',
        ceramicPipeUse: withFavors ? 'non_conductive_bridge' : 'home_water_mains',
        simulateWetGroundDrop: true,
        simulateReceiverStealAndIntercept: true,
      });
      return {
        victory: res.victory && res.fieldOnlyCoreAndCannotManufacture && res.handedOffToRustbornAt0431,
        extraFlags: { 'chitin.m9_ceramic_pipe_use': res.ceramicPipeUse },
      };
    }
  }
}

function playOrDeclineChitinVisit(
  store: CampaignProfileStore,
  visitId: CampaignHomeVisitId,
  mode: ChitinCampaignPlaythroughMode,
  timestampIso: string
): { readonly store: CampaignProfileStore; readonly record: ChitinHomeVisitPlaythroughRecord } {
  const home = openLittleThingsHome(store, visitId);
  let nextStore = store;

  if (mode === 'full_visits_and_favors') {
    if (visitId === 'chitin-visit-1') {
      home.startEggInWall();
      home.attemptDirectEggPickup();
      home.moveOldMantisUnderBluePump();
      home.crawlYoungMantisThroughHole(3);
      home.passGiftThroughTinCup('button');
      home.passGiftThroughTinCup('spoon');
      home.chooseMechanicalMoonFate('keep-mechanical-moon');
    } else if (visitId === 'chitin-visit-2') {
      home.triggerOverheadFootPass(true);
      home.startCarryTaste();
      home.gatherLaundryTaste('sour');
      home.gatherLaundryTaste('sweet');
      home.gatherLaundryTaste('salty');
      home.wrapTasteWithWeaverMite('sour');
      home.advanceFootstepTurn();
      home.advanceFootstepTurn();
      home.deliverTastesToCorkPostman();
    } else {
      home.startUnsharedMeal();
      home.carryIngredientWithYoungMantis('pot_2', 'red_meat');
      home.servePotToGuest('pot_2');
      home.triggerGuestDepartureAndWallSpoonTap();
      home.closeColdPotOnSpoonTap('pot_4');
    }
    const commit = home.commitActiveVisit(nextStore, timestampIso);
    nextStore = commit.store;
    const depart = home.declineAndDepart(nextStore, timestampIso);
    nextStore = depart.store;
    const privacy = home.auditPrivateMemoryNonLeak(nextStore.commands.chitin);
    const visitRec = nextStore.commands.chitin.homeVisitRecords[visitId];
    return {
      store: nextStore,
      record: Object.freeze({
        visitId,
        stageId: home.stage.stageId,
        mode: 'completed',
        finalVisitState: visitRec.state,
        archivedFromDecline: visitRec.archivedFromDecline,
        favorsCountAfterVisit: readCommandHomeFavorLedger(nextStore.commands.chitin).allEffects.length,
        elderLegInanimate: home.stage.elderLegRemainsInanimate,
        privacyAuditOk: privacy.ok,
        nextMissionId: depart.nextMissionPlan?.missionId ?? null,
        nextMissionLeakAuditOk: depart.nextMissionPlan?.resourceLeakAudit.ok ?? false,
      }),
    };
  }

  const privacyBefore = home.auditPrivateMemoryNonLeak(nextStore.commands.chitin);
  const depart = home.declineAndDepart(nextStore, timestampIso);
  nextStore = depart.store;
  const visitRec = nextStore.commands.chitin.homeVisitRecords[visitId];
  return {
    store: nextStore,
    record: Object.freeze({
      visitId,
      stageId: home.stage.stageId,
      mode: 'declined',
      finalVisitState: visitRec.state,
      archivedFromDecline: visitRec.archivedFromDecline,
      favorsCountAfterVisit: readCommandHomeFavorLedger(nextStore.commands.chitin).allEffects.length,
      elderLegInanimate: home.stage.elderLegRemainsInanimate,
      privacyAuditOk: privacyBefore.ok,
      nextMissionId: depart.nextMissionPlan?.missionId ?? null,
      nextMissionLeakAuditOk: depart.nextMissionPlan?.resourceLeakAudit.ok ?? false,
    }),
  };
}

function runChitinFinaleAndPostHome(
  store: CampaignProfileStore,
  liftOptionId: ChitinLiftOptionId,
  timestampIso: string
): {
  readonly store: CampaignProfileStore;
  readonly summary: ChitinFinaleRunSummary;
  readonly errors: readonly string[];
} {
  const errors: string[] = [];
  const stage = new FractureStageController({ playerCommandId: 'chitin' });

  // Watch first witnessed dispatch (04:10 Glassbone), skip remaining -> verify skip-safe briefing retention
  const first = stage.playDispatches();
  if (first) stage.advance(first.durationMs);
  const book = stage.skipDispatches();

  const gate = stage.acceptGateCall({ currentSelectionIds: [501, 502] });
  if (!gate.ok || gate.phase !== 'awaiting_explicit_order') {
    errors.push('FractureStage acceptGateCall failed for chitin');
  }

  // Verify untimed indefinite hold & non-docking interactions never trigger Fracture
  stage.advance(120_000);
  const insp = stage.performNonDockingInteraction({ kind: 'read_passenger_manifest' });
  const clerk = stage.performNonDockingInteraction({ kind: 'select_clerk' });
  const waitState = stage.getWhiteLineWaitState();
  const untimedWhiteLineHoldOk =
    waitState.awaitingExplicitOrder && !waitState.docked && !waitState.hasCountdownTimer && !waitState.autoDockAllowed;
  const nonDockingInteractionsPreservedWait =
    insp.strikerOnNearSide && clerk.strikerOnNearSide && !stage.getWhiteLineWaitState().docked;

  // Explicit docking order -> run full 6-stage Fracture sequence
  const dock = stage.issueExplicitDockOrder({ explicitReturnOrder: true });
  if (!dock.ok) errors.push(`Explicit dock order failed: ${dock.code ?? 'unknown'}`);
  const totalFractureMs = FRACTURE_SEQUENCE_STAGES.reduce((acc, s) => acc + s.durationMs, 0);
  stage.advance(totalFractureMs + 500);
  const seq = stage.getSequenceProgress();
  const expectedStageIds = FRACTURE_SEQUENCE_STAGES.map((s) => s.id);
  const fractureSixStagesOrdered =
    seq.firedStageOrder.length === expectedStageIds.length &&
    seq.firedStageOrder.every((id, idx) => id === expectedStageIds[idx]) &&
    seq.threeNoteChimeSounded &&
    seq.threeNoteChimeCueId === FRACTURE_THREE_NOTE_CHIME_CUE_ID &&
    stage.horizonState === 'fractured';
  if (!fractureSixStagesOrdered) errors.push('Fracture 6-stage sequence did not complete cleanly');

  // Hand over to #403 LastLiftDeliveryController on The mine road (A4)
  const delivery = LastLiftDeliveryController.fromFractureStage(stage, {
    profile: store.commands.chitin,
    dockedAtIso: timestampIso,
  });
  const [optA, optB] = delivery.getAvailableGroups();
  delivery.listenToGroup(optA.optionId);
  delivery.listenToGroup(optB.optionId);
  delivery.reserveGroup(optA.optionId === liftOptionId ? optB.optionId : optA.optionId);
  delivery.reserveGroup(liftOptionId);
  const bell = delivery.ringFreightBell({
    explicitBellRing: true,
    optionId: liftOptionId,
    profileStore: store,
    timestampIso,
  });
  if (!bell.ok || !bell.profileStore) {
    errors.push(`Last lift bell commit failed: ${bell.code ?? 'unknown'}`);
  }
  let nextStore = bell.profileStore ?? store;

  // Complete ascent -> broken-world reveal -> 3-stage epilogue -> clean menu return
  delivery.advance(LAST_LIFT_ASCENT_DURATION_MS + 100);
  delivery.panCameraPastHighwaySign({ panYawDeg: 45, panDistanceTiles: 18 });
  delivery.advance(LAST_LIFT_PICTURE_REST_MS + 100);
  const epilogueStages = delivery.getEpilogueStages();
  const epilogueMs = epilogueStages ? epilogueStages.reduce((acc, s) => acc + s.durationMs, 0) : 40_000;
  delivery.advance(epilogueMs + 500);

  const menuRes = delivery.completeAndReturnToMenu({ profileStore: nextStore, timestampIso });
  if (!menuRes.ok || !menuRes.profileStore) {
    errors.push(`Return to main menu failed: ${menuRes.code ?? 'unknown'}`);
  }
  nextStore = menuRes.profileStore ?? nextStore;

  const outcome = delivery.getCommittedOutcome();
  const epilogue = delivery.getEpilogueProgress();

  // Open post-Fracture home ("The place for little things") and check private "For you" letter
  const postHome = openLittleThingsHome(nextStore, null);
  const oracleRead = postHome.openFoldedLastLetter('swarm-oracle');
  const blockedReaders = (['covenant-chorus', 'long-mother', 'public-line'] as const).map((r) =>
    postHome.openFoldedLastLetter(r)
  );
  const postFractureLastLetterPrivateOk =
    postHome.stage.stageId === 'after_ending' &&
    postHome.stage.lastLetterArrived &&
    oracleRead.readable &&
    oracleRead.cornerInscription === 'For you' &&
    oracleRead.foldedBackUp &&
    !oracleRead.sharedWithChorus &&
    blockedReaders.every((r) => !r.readable && r.reason === 'FOLDED_PRIVATE' && !r.sharedWithChorus);

  let refusedCount = 0;
  for (const mem of CHITIN_PRIVATE_MEMORIES) {
    const refusal = postHome.attemptShareWithChorus(mem.id);
    if (!refusal.shared && refusal.foldedBackUp && !refusal.leakedToChorus) refusedCount += 1;
  }
  const postPrivacy = postHome.auditPrivateMemoryNonLeak(nextStore.commands.chitin);
  if (!postFractureLastLetterPrivateOk || !postPrivacy.ok || refusedCount !== CHITIN_PRIVATE_MEMORIES.length) {
    errors.push('Post-Fracture private letter or chorus non-leak check failed');
  }

  return {
    store: nextStore,
    summary: Object.freeze({
      witnessedOtherLegsCount: book.witnessedOtherLegs.length,
      activeLegTime: book.activeCommandLeg.localTime,
      activeLegCarrier: book.activeCommandLeg.carrierDisplayName,
      jointControlCallsign: gate.dayOneGreeting.callsign,
      jointControlDayOneWitness: gate.dayOneGreeting.dayOneWitnessId,
      untimedWhiteLineHoldOk,
      nonDockingInteractionsPreservedWait,
      fractureSixStagesOrdered,
      threeNoteChimeCueId: seq.threeNoteChimeCueId,
      finalHorizonState: stage.horizonState,
      chosenLiftOptionId: liftOptionId,
      roadName: delivery.getRoadLiftSpec().roadName,
      bothGroupsHeard: delivery.getChoiceState().bothGroupsHeard,
      tikHiddenDuringAscent: outcome?.tikVisibleDuringAscent === false,
      epilogueClosingBeat: epilogue.closingBeatKind,
      returnedToMainMenu: menuRes.ok && menuRes.destination === 'main_menu',
      freightCard: menuRes.freightCard,
      postFractureLastLetterPrivateOk,
      postFractureChorusRefusedAllCount: refusedCount,
      postFracturePrivacyAuditOk: postPrivacy.ok,
    }),
    errors: Object.freeze(errors),
  };
}

function verifyStandingAndReplayLimitsAfterChapter(
  profile: CampaignCommandProfileRecord,
  chapterIndex: CampaignMissionIndex
): {
  readonly standingMatches: boolean;
  readonly replayLimitsOk: boolean;
  readonly visitLimitsOk: boolean;
  readonly errors: readonly string[];
} {
  const errors: string[] = [];
  const expectedHighest = Math.min(9, chapterIndex + 1) as CampaignMissionIndex;
  const expectedStandingPlans = resolveMissionHistoricalPlans(makeMissionId('chitin', expectedHighest));
  const standingMatches = JSON.stringify(profile.earnedPlans) === JSON.stringify(expectedStandingPlans);
  if (!standingMatches) {
    errors.push(`Ch ${chapterIndex}: standing earnedPlans mismatch vs chapter ${expectedHighest}`);
  }

  let replayLimitsOk = true;
  for (let prev = 1; prev <= chapterIndex; prev++) {
    const prevIdx = prev as CampaignMissionIndex;
    const prevMid = makeMissionId('chitin', prevIdx);
    const historical = resolveMissionHistoricalPlans(prevMid);
    const session = resolvePlaySessionPlans(profile, { kind: 'mission', missionId: prevMid });
    const expectedRestricted = prevIdx < expectedHighest;
    if (
      !session.isReplay ||
      session.chapterIndex !== prevIdx ||
      session.restrictedComparedToStanding !== expectedRestricted ||
      JSON.stringify(session.activePlans) !== JSON.stringify(historical)
    ) {
      replayLimitsOk = false;
      errors.push(`Ch ${chapterIndex}: replay limits mismatch for earlier chapter ${prevMid}`);
    }
  }

  let visitLimitsOk = true;
  for (let vIdx = 0; vIdx < CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS.length; vIdx++) {
    const unlockCh = CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS[vIdx];
    const visitId = `chitin-visit-${vIdx + 1}` as CampaignHomeVisitId;
    if (chapterIndex >= unlockCh) {
      const resolved = resolveHomeVisitHistoricalPlans(visitId);
      const expectedVisitPlans = resolveMissionHistoricalPlans(makeMissionId('chitin', unlockCh));
      if (
        resolved.commandId !== 'chitin' ||
        resolved.chapterIndex !== unlockCh ||
        JSON.stringify(resolved.plans) !== JSON.stringify(expectedVisitPlans)
      ) {
        visitLimitsOk = false;
        errors.push(`Ch ${chapterIndex}: home visit historical limits mismatch for ${visitId}`);
      }
      if (profile.homeVisitStates[visitId] === 'locked') {
        visitLimitsOk = false;
        errors.push(`Ch ${chapterIndex}: expected ${visitId} unlocked after chapter ${unlockCh}`);
      }
    } else if (profile.homeVisitStates[visitId] !== 'locked') {
      visitLimitsOk = false;
      errors.push(`Ch ${chapterIndex}: ${visitId} unlocked prematurely`);
    }
  }

  return { standingMatches, replayLimitsOk, visitLimitsOk, errors };
}

// ============================================================================
// Acceptance Check 1: Full End-to-End Chitin Campaign Playthrough
// ============================================================================

export function runChitinCampaignPlaythrough(
  options: {
    readonly mode?: ChitinCampaignPlaythroughMode;
    readonly liftOptionId?: ChitinLiftOptionId;
    readonly difficulty?: CampaignDifficultyId;
    readonly seedOffset?: number;
  } = {}
): ChitinCampaignPlaythroughReport {
  const mode = options.mode ?? 'full_visits_and_favors';
  const liftOptionId = options.liftOptionId ?? 'chitin-lift-long-mother';
  const difficulty = options.difficulty ?? 'standard';
  const seedOffset = options.seedOffset ?? 0;
  const errors: string[] = [];

  let store = createFreshCampaignProfileStore(deterministicIso(0));
  const initialChitin = store.commands.chitin;
  const startedWithZeroHistory =
    initialChitin.completedMissionIds.length === 0 &&
    initialChitin.unlockedMissionIds.length === 1 &&
    initialChitin.unlockedMissionIds[0] === 'chitin-01' &&
    Object.values(initialChitin.homeVisitStates).every((s) => s === 'locked') &&
    !initialChitin.endingUnlocked &&
    !initialChitin.endingCompleted;

  const broadcastPlayer = new CampaignBroadcastPlayer({ defaultCommandId: 'chitin' });
  const broadcasts: ChitinBroadcastCheck[] = [];
  const chapters: ChitinChapterPostCheck[] = [];
  const visits: ChitinHomeVisitPlaythroughRecord[] = [];
  let archiveLedger = createArchiveLedger('chitin');
  const witnessedClues: string[] = [];
  let minuteCursor = 5;

  const recordBroadcast = (id: CampaignBroadcastId): void => {
    const check = playChitinBroadcast(broadcastPlayer, id);
    broadcasts.push(check);
    if (!check.horizonIntact || !check.zeroEarlyThreeNoteChime || !check.perspectiveChitin) {
      errors.push(`Broadcast ${id} failed horizon/chime/perspective checks`);
    }
  };

  // Opening Film + Broadcast 1 before Mission 01
  recordBroadcast('opening-film');
  recordBroadcast('broadcast-1-missing-note');

  for (let i = 0; i < CHITIN_AUTHORED_MISSIONS.length; i++) {
    const authored = CHITIN_AUTHORED_MISSIONS[i];
    const chapterIndex = (i + 1) as CampaignMissionIndex;
    const missionDef = getCampaignMission(authored.missionId)!;
    const chapterErrors: string[] = [];

    // Broadcast 3 plays before Mission 07 (Public Hearing)
    if (chapterIndex === 7) {
      recordBroadcast('broadcast-3-public-hearing');
    }

    const startTs = deterministicIso(minuteCursor);
    minuteCursor += 10;
    const started = startCampaignRun(store, {
      commandId: 'chitin',
      kind: 'mission',
      scenarioId: authored.missionId,
      runId: `${mode}:${authored.missionId}`,
      difficulty,
      timestampIso: startTs,
    });
    store = started.store;

    const run = rehearseAuthoredMission(authored, {
      routeId: `${mode}:ch0${chapterIndex}`,
      routeKind: mode === 'full_visits_and_favors' ? 'standard' : 'no_errand',
      difficulty,
      seed: authored.seed + seedOffset,
      includeSideJob: mode === 'full_visits_and_favors',
      historyFlags: store.commands.chitin.localStoryFlags,
    });

    const bespoke = runBespokeChitinScenario(chapterIndex, mode, store.commands.chitin.localStoryFlags, difficulty);
    const privacy = auditChitinMissionPrivateMemoryNonLeak(
      authored,
      run.report.orderedEventLog.map((e) => JSON.stringify(e.payload))
    );

    if (run.report.outcome !== 'victory') chapterErrors.push(`${authored.missionId}: expected victory`);
    if (!bespoke.victory) chapterErrors.push(`${authored.missionId}: bespoke scenario failed`);
    if (run.hiddenFuturePlansLeaked.length > 0) chapterErrors.push(`${authored.missionId}: future plans leaked`);
    if (!privacy.ok) chapterErrors.push(`${authored.missionId}: private tokens leaked`);

    if (chapterIndex === 3) {
      witnessedClues.push('chitin-03-fourth-clutch');
    }

    const viewedBroadcastIds: CampaignBroadcastId[] =
      chapterIndex === 1
        ? ['opening-film', 'broadcast-1-missing-note']
        : chapterIndex === 4
          ? ['broadcast-2-after-four']
          : chapterIndex === 7
            ? ['broadcast-3-public-hearing']
            : [];

    const finishTs = deterministicIso(minuteCursor);
    minuteCursor += 12;
    const paidRewards = mode === 'full_visits_and_favors' && missionDef.sideJob ? [missionDef.sideJob.rewardId] : [];
    const witnessedEntries = authored.discoveries.map((entry) => ({
      coord: entry.coord,
      id: entry.id,
      kind: 'witnessed' as const,
      missionId: authored.missionId,
      summary: entry.summary,
      title: entry.label,
    }));
    const victoryRes = recordMissionVictory(store, {
      commandId: 'chitin',
      difficulty,
      discoveries: witnessedEntries,
      durationSec: Math.max(1, run.report.elapsedBattleTimeSec),
      missionId: authored.missionId,
      paidSideJobRewardIds: paidRewards,
      storyFlags: { ...run.carryoverFlags, ...bespoke.extraFlags },
      timestampIso: finishTs,
      viewedBroadcastIds,
    });
    store = victoryRes.store;

    // Civilian archive spoiler gate check for this chapter's day
    const archiveStep = runArchiveGateForChapter(
      archiveLedger,
      store.commands.chitin,
      chapterIndex,
      witnessedClues,
      finishTs
    );
    archiveLedger = archiveStep.ledger;
    store = syncArchiveLedgerToProfile(store, archiveLedger, finishTs).store;
    if (archiveStep.check.futureEntriesLeaked > 0 || archiveStep.check.authorNoteLeaks > 0) {
      chapterErrors.push(`${authored.missionId}: archive spoiler or author-note leak`);
    }

    // Verify completion state, standing plans, historical replay limits & Chitin milestones
    const limits = verifyStandingAndReplayLimitsAfterChapter(store.commands.chitin, chapterIndex);
    const milestoneOk = checkChitinChapterMilestone(chapterIndex);
    if (!milestoneOk) chapterErrors.push(`${authored.missionId}: Chitin progression milestone check failed`);
    chapterErrors.push(...limits.errors);

    const profileAfter = store.commands.chitin;
    const expectedUnlockedCount = Math.min(9, chapterIndex + 1);
    if (profileAfter.completedMissionIds.length !== chapterIndex) {
      chapterErrors.push(`${authored.missionId}: expected ${chapterIndex} completed missions`);
    }
    if (profileAfter.unlockedMissionIds.length !== expectedUnlockedCount) {
      chapterErrors.push(`${authored.missionId}: expected ${expectedUnlockedCount} unlocked missions`);
    }
    if (profileAfter.endingUnlocked !== (chapterIndex === 9)) {
      chapterErrors.push(`${authored.missionId}: unexpected endingUnlocked=${String(profileAfter.endingUnlocked)}`);
    }

    errors.push(...chapterErrors);
    chapters.push(
      Object.freeze({
        missionId: authored.missionId,
        chapterIndex,
        missionOutcome: run.report.outcome,
        bespokeScenarioVictory: bespoke.victory,
        completedCount: profileAfter.completedMissionIds.length,
        unlockedCount: profileAfter.unlockedMissionIds.length,
        endingUnlocked: profileAfter.endingUnlocked,
        standingPlansMatchHighestUnlocked: limits.standingMatches,
        historicalReplayLimitsVerified: limits.replayLimitsOk,
        historicalHomeVisitLimitsVerified: limits.visitLimitsOk,
        milestonePlanCheckOk: milestoneOk,
        hiddenFuturePlansLeaked: run.hiddenFuturePlansLeaked,
        privacyAuditOk: privacy.ok,
        archiveGate: archiveStep.check,
        errors: Object.freeze(chapterErrors),
      })
    );

    // Broadcast 2 plays between M4 and M5 (right after M4, before Visit 2)
    if (chapterIndex === 4) {
      recordBroadcast('broadcast-2-after-four');
    }

    // Home visits after Chapters 1, 4, and 7
    if (chapterIndex === 1 || chapterIndex === 4 || chapterIndex === 7) {
      const visitNum = chapterIndex === 1 ? 1 : chapterIndex === 4 ? 2 : 3;
      const visitId = `chitin-visit-${visitNum}` as CampaignHomeVisitId;
      const visitTs = deterministicIso(minuteCursor);
      minuteCursor += 8;
      const visitRes = playOrDeclineChitinVisit(store, visitId, mode, visitTs);
      store = visitRes.store;
      visits.push(visitRes.record);
      if (!visitRes.record.privacyAuditOk || !visitRes.record.nextMissionLeakAuditOk) {
        errors.push(`Home visit ${visitId} failed privacy or next-mission leak audit`);
      }
    }
  }

  // Shared Finale (#402 Fracture + #403 Last Lift + Post-Fracture folded letter)
  const finaleRes = runChitinFinaleAndPostHome(store, liftOptionId, deterministicIso(minuteCursor + 15));
  store = finaleRes.store;
  errors.push(...finaleRes.errors);

  // Verify persistence envelope round-trip & strict 5-command isolation
  const envelopeRaw = serializeCampaignProfileEnvelope(store, {
    sequence: 9,
    savedAtIso: deterministicIso(minuteCursor + 20),
  });
  const parsed = parseAndMigrateCampaignProfiles(envelopeRaw, {
    nowIso: deterministicIso(minuteCursor + 21),
    markInterruptedRuns: false,
  });
  const persistenceRoundTripOk =
    parsed.status === 'loaded' &&
    parsed.store.commands.chitin.completedMissionIds.length === 9 &&
    parsed.store.commands.chitin.endingCompleted &&
    parsed.store.commands.chitin.chosenLiftOptionId === liftOptionId;

  const summaries = summarizeCampaignProfiles(store);
  const otherCommandsUntouched = CAMPAIGN_COMMAND_ORDER.filter((c) => c !== 'chitin').every(
    (c) =>
      summaries[c].completedMissions === 0 &&
      summaries[c].completedHomeVisits === 0 &&
      summaries[c].declinedHomeVisits === 0 &&
      !summaries[c].endingCompleted
  );
  if (!persistenceRoundTripOk) errors.push('Campaign profile envelope round-trip failed');
  if (!otherCommandsUntouched) errors.push('Other campaign commands were mutated during Chitin run');

  const finalChitin = store.commands.chitin;
  const standingHomeFavorsCount = readCommandHomeFavorLedger(finalChitin).allEffects.length;

  return Object.freeze({
    ok: errors.length === 0,
    mode,
    difficulty,
    startedWithZeroHistory,
    broadcasts: Object.freeze(broadcasts),
    chapters: Object.freeze(chapters),
    visits: Object.freeze(visits),
    finale: finaleRes.summary,
    persistenceRoundTripOk,
    otherCommandsUntouched,
    paidSideJobRewardsCount: finalChitin.paidSideJobRewardIds.length,
    standingCompletedMissions: finalChitin.completedMissionIds.length,
    standingHomeFavorsCount,
    finalStore: store,
    errors: Object.freeze(errors),
  });
}

// ============================================================================
// Acceptance Check 2: Five Chitin Continuity Threads (Winning & Missed-Discovery)
// ============================================================================

function makeStoreAfterMissions(
  throughChapter: CampaignMissionIndex,
  flags?: Readonly<Record<string, boolean | string | number>>
): CampaignProfileStore {
  let store = createFreshCampaignProfileStore(deterministicIso(0));
  for (let i = 1; i <= throughChapter; i++) {
    const idx = i as CampaignMissionIndex;
    store = recordMissionVictory(store, {
      missionId: makeMissionId('chitin', idx),
      difficulty: 'standard',
      durationSec: 300 + idx * 15,
      storyFlags: idx === throughChapter ? flags : undefined,
      timestampIso: deterministicIso(idx * 10),
    }).store;
  }
  return store;
}

export function verifyChitinContinuityThreads(): ChitinContinuityMatrixReport {
  const threads: ChitinContinuityThreadReport[] = [];

  // 1. First tracks (M1 old fox moss-led vs attacked vs unfound -> M8 Twin Seep)
  {
    const moss1 = rehearseChitin01BitterPatch({ foxAction: 'lead_over_moss' });
    const moss8 = rehearseChitin08WhatMouthIsFor({ m1FoxOutcome: moss1.foxOutcome });
    const atk1 = rehearseChitin01BitterPatch({ foxAction: 'attack_fox' });
    const atk8 = rehearseChitin08WhatMouthIsFor({ m1FoxOutcome: atk1.foxOutcome });
    const skip1 = rehearseChitin01BitterPatch({ foxAction: 'skip_fox', leaveFiveAtHome: true });
    const skip8 = rehearseChitin08WhatMouthIsFor({ m1FoxOutcome: skip1.foxOutcome });

    const variants: ChitinContinuityVariantCheck[] = [
      Object.freeze({
        variantId: 'first-tracks-moss-led',
        kind: 'winning_discovered',
        ok:
          moss1.victory &&
          moss1.crackShortcutOpened &&
          moss1.m8FoxCarryover === 'six_foot_whistle' &&
          moss8.victory &&
          moss8.reserveUnlockMechanism === 'six_foot_fox_circuit' &&
          moss8.sixOlderReserveWorkersUnlocked,
        summary: 'M1 moss-led fox opens crack shortcut and wakes 6 reserve workers via 6-foot circuit in M8.',
        evidence: Object.freeze({
          m1FoxOutcome: moss1.foxOutcome,
          crackShortcutOpened: moss1.crackShortcutOpened,
          m8ReserveMechanism: moss8.reserveUnlockMechanism,
        }),
      }),
      Object.freeze({
        variantId: 'first-tracks-attacked',
        kind: 'alternate',
        ok:
          atk1.victory &&
          !atk1.crackShortcutOpened &&
          atk1.jointedLegsRevealed &&
          atk8.victory &&
          atk8.reserveUnlockMechanism === 'four_foot_fox_plus_two_stalkers',
        summary:
          'M1 attacked fox reveals jointed legs, leaves shortcut shut, and pairs 4-foot walk + 2 Stalkers in M8.',
        evidence: Object.freeze({
          m1FoxOutcome: atk1.foxOutcome,
          jointedLegsRevealed: atk1.jointedLegsRevealed,
          m8ReserveMechanism: atk8.reserveUnlockMechanism,
        }),
      }),
      Object.freeze({
        variantId: 'first-tracks-unfound',
        kind: 'missed_discovery',
        ok:
          skip1.victory &&
          skip1.separatedFiveAtHomeValid &&
          skip1.m8FoxCarryover === 'practice_whistle_tent' &&
          skip8.victory &&
          skip8.reserveUnlockMechanism === 'survey_tent_practice_whistle',
        summary: 'M1 unfound fox + solo Stalker survivor falls back cleanly to survey-tent practice whistle in M8.',
        evidence: Object.freeze({
          m1FoxOutcome: skip1.foxOutcome,
          survivingOriginalStalkers: skip1.survivingOriginalStalkersAtSpring,
          m8ReserveMechanism: skip8.reserveUnlockMechanism,
        }),
      }),
    ];
    const threadErrors = variants.filter((v) => !v.ok).map((v) => `first_tracks:${v.variantId}`);
    threads.push(
      Object.freeze({
        threadId: 'first_tracks',
        title: 'First tracks (M1 old fox -> M8 Twin Seep)',
        ok: threadErrors.length === 0,
        variants: Object.freeze(variants),
        errors: Object.freeze(threadErrors),
      })
    );
  }

  // 2. Surviving clutch paint (M3 Vitrix Basin milk-tooth paint -> M6 Slag Delta)
  {
    const paint3 = rehearseChitin03MilkTeeth({ reedAction: 'stop_on_wet_stone', shortcutStripped: false });
    const paint6 = rehearseChitin06WeightOfShip({
      m3MilkToothPaint: paint3.milkToothPaintTrackedForM6,
      barrowChoice: 'returned_d2_shutter',
    });
    const missed3 = rehearseChitin03MilkTeeth({ reedAction: 'smelt_for_mold', shortcutStripped: true });
    const missed6 = rehearseChitin06WeightOfShip({
      m3MilkToothPaint: missed3.milkToothPaintTrackedForM6,
      barrowChoice: 'skipped',
    });

    const variants: ChitinContinuityVariantCheck[] = [
      Object.freeze({
        variantId: 'clutch-paint-wet-stone',
        kind: 'winning_discovered',
        ok:
          paint3.victory &&
          paint3.milkToothPaintTrackedForM6 &&
          paint3.enemyHarvesterDisabledByScales &&
          paint3.livingClutchesSaved === 3 &&
          paint6.victory &&
          paint6.m3MilkToothPaintActive &&
          paint6.wardsEvacuatedToE5Limestone === 3,
        summary:
          'M3 wet-stone stamp rescue disables Aurelia harvester, paints 3 clutches, and wakes M6 wards immediately.',
        evidence: Object.freeze({
          m3ClutchesSaved: paint3.livingClutchesSaved,
          m3MilkToothPaint: paint3.milkToothPaintTrackedForM6,
          m6PaintActive: paint6.m3MilkToothPaintActive,
        }),
      }),
      Object.freeze({
        variantId: 'clutch-paint-missed-longest-walk',
        kind: 'missed_discovery',
        ok:
          missed3.victory &&
          !missed3.milkToothPaintTrackedForM6 &&
          missed3.reedStampOutcome === 'mold_print_only' &&
          missed3.livingClutchesSaved === 2 &&
          missed6.victory &&
          !missed6.m3MilkToothPaintActive &&
          missed6.longestRouteWithoutPaintOrAuctionVerified &&
          missed6.wardsEvacuatedToE5Limestone === 3,
        summary: 'M3 smelted mold (2 clutches via stone road) still wins M6 via longest walk without paint or auction.',
        evidence: Object.freeze({
          m3ClutchesSaved: missed3.livingClutchesSaved,
          m3MilkToothPaint: missed3.milkToothPaintTrackedForM6,
          m6LongestRouteVerified: missed6.longestRouteWithoutPaintOrAuctionVerified,
        }),
      }),
    ];
    const threadErrors = variants.filter((v) => !v.ok).map((v) => `surviving_clutch_paint:${v.variantId}`);
    threads.push(
      Object.freeze({
        threadId: 'surviving_clutch_paint',
        title: 'Surviving clutch paint (M3 Vitrix Basin -> M6 Slag Delta)',
        ok: threadErrors.length === 0,
        variants: Object.freeze(variants),
        errors: Object.freeze(threadErrors),
      })
    );
  }

  // 3. The private sunrise (Tik's sunrise memory + M6 blue square + CHITIN_PRIVATE_MEMORIES strict non-leak)
  {
    const m2Blue = rehearseChitin02Supper({ homeMechanicalMoonKept: true, turnstileMode: 'full_six_tooth_tune' });
    const m6Blue = rehearseChitin06WeightOfShip({ m3MilkToothPaint: true, barrowChoice: 'returned_d2_shutter' });
    const m7Win = rehearseChitin07HoleInChoir({ deliverWalkingParcel: true });

    const m2Plain = rehearseChitin02Supper({ homeMechanicalMoonKept: false, turnstileMode: 'skipped' });
    const m6Plain = rehearseChitin06WeightOfShip({ m3MilkToothPaint: false, barrowChoice: 'skipped' });
    const m7Plain = rehearseChitin07HoleInChoir({ deliverWalkingParcel: false });

    const allMissionAuditsClean = CHITIN_AUTHORED_MISSIONS.every((m) => auditChitinMissionPrivateMemoryNonLeak(m).ok);
    const negativeLeakCaught = !auditChitinMissionPrivateMemoryNonLeak(CHITIN_AUTHORED_MISSIONS[6], [
      'Broadcasting what Nim did afterward and For you to the chorus',
    ]).ok;

    const homeCheck = openLittleThingsHome(makeStoreAfterMissions(1), 'chitin-visit-1');
    const allChorusRefused = CHITIN_PRIVATE_MEMORIES.every((mem) => {
      const ref = homeCheck.attemptShareWithChorus(mem.id);
      return !ref.shared && ref.foldedBackUp && !ref.leakedToChorus;
    });
    const publicZeroPrivate = homeCheck.inspectChorusPublicView().privateMemoriesExposed === 0;

    const variants: ChitinContinuityVariantCheck[] = [
      Object.freeze({
        variantId: 'private-sunrise-discovered',
        kind: 'winning_discovered',
        ok:
          m2Blue.fortyHooksRevealedOnSkyTurn &&
          m2Blue.shoreBlueLitFromHomeVisit1 &&
          m6Blue.tackVisibleOnNorthBlock &&
          m6Blue.tikBlueSquareTracedByNorthArm &&
          m7Win.nimAfterwardKeptStrictlyPrivate &&
          allMissionAuditsClean &&
          allChorusRefused &&
          publicZeroPrivate,
        summary:
          'Turned sunrise (40 hooks), M6 blue square traced to Tack, M7 Nim secret & all 5 private memories strictly sealed.',
        evidence: Object.freeze({
          fortyHooksRevealed: m2Blue.fortyHooksRevealedOnSkyTurn,
          blueSquareTraced: m6Blue.tikBlueSquareTracedByNorthArm,
          protectedMemories: CHITIN_PRIVATE_MEMORIES.length,
          allChorusRefused,
        }),
      }),
      Object.freeze({
        variantId: 'private-sunrise-missed-favors-and-leak-guard',
        kind: 'missed_discovery',
        ok:
          !m2Plain.shoreBlueLitFromHomeVisit1 &&
          m2Plain.fortyHooksRevealedOnSkyTurn &&
          m6Plain.tikBlueSquareTracedByNorthArm &&
          m7Plain.nimAfterwardKeptStrictlyPrivate &&
          negativeLeakCaught,
        summary:
          'Without Visit 1 moon, M2 turnstile, M6 auction, or M7 parcel, private sunrise & non-leak detector hold 100%.',
        evidence: Object.freeze({
          shoreBlueLit: m2Plain.shoreBlueLitFromHomeVisit1,
          blueSquareTraced: m6Plain.tikBlueSquareTracedByNorthArm,
          negativeLeakCaught,
        }),
      }),
    ];
    const threadErrors = variants.filter((v) => !v.ok).map((v) => `private_sunrise:${v.variantId}`);
    threads.push(
      Object.freeze({
        threadId: 'private_sunrise',
        title: 'The private sunrise (Tik memory, M6 blue square & CHITIN_PRIVATE_MEMORIES non-leak)',
        ok: threadErrors.length === 0,
        variants: Object.freeze(variants),
        errors: Object.freeze(threadErrors),
      })
    );
  }

  // 4. The folded foot (M5 curled foot & bent-antenna Ravager -> M8 Long Mother admission)
  {
    const m5Full = rehearseChitin05BodyForJourney({
      doctrine: 'chitin_symbiosis',
      loseEastBed: false,
      saltTrainMode: 'moths_slow_sampling_glass',
    });
    const m8Full = rehearseChitin08WhatMouthIsFor({
      m1FoxOutcome: 'led_over_moss',
      recallAbsorbedWorkers: true,
      attemptCenterCeilingDrop: true,
    });
    const homeShadow = openLittleThingsHome(makeStoreAfterMissions(4), 'chitin-visit-2').triggerOverheadFootPass(true);

    const m5Strained = rehearseChitin05BodyForJourney({
      doctrine: 'chitin_brood_swarm',
      loseEastBed: true,
      saltTrainMode: 'moths_kept_in_shade_home',
    });
    const m8Strained = rehearseChitin08WhatMouthIsFor({
      m1FoxOutcome: 'never_met',
      recallAbsorbedWorkers: false,
      attemptCenterCeilingDrop: true,
    });

    const variants: ChitinContinuityVariantCheck[] = [
      Object.freeze({
        variantId: 'folded-foot-full-molt-admission',
        kind: 'winning_discovered',
        ok:
          m5Full.victory &&
          m5Full.bentAntennaRetainedAfterMorph &&
          m5Full.curledFootPreservedForLaterScenes &&
          m8Full.victory &&
          m8Full.shotsFiredAtLongMother === 0 &&
          m8Full.centerCeilingDropBlocked &&
          m8Full.longMotherAdmittedSafely &&
          m8Full.pairedCaveMarksPreserved &&
          homeShadow.roomDarkened &&
          homeShadow.outsideLanternsLit &&
          homeShadow.elderLegRemainsInanimate,
        summary:
          'M5 bent-antenna morph & curled foot carry cleanly through M8 zero-shot Long Mother admission and home shadow.',
        evidence: Object.freeze({
          m5SurvivingBeds: m5Full.survivingBeds,
          m5BentAntennaKept: m5Full.bentAntennaRetainedAfterMorph,
          m8ZeroShots: m8Full.shotsFiredAtLongMother === 0,
          elderLegInanimate: homeShadow.elderLegRemainsInanimate,
        }),
      }),
      Object.freeze({
        variantId: 'folded-foot-lost-east-bed-missed-fox',
        kind: 'missed_discovery',
        ok:
          m5Strained.victory &&
          m5Strained.survivingBeds === 2 &&
          m5Strained.eastBedLostSurvivable &&
          m5Strained.curledFootPreservedForLaterScenes &&
          m8Strained.victory &&
          m8Strained.shotsFiredAtLongMother === 0 &&
          m8Strained.longMotherAdmittedSafely &&
          m8Strained.pairedCaveMarksPreserved,
        summary:
          'Even with East bed lost (2 surviving), shade moths, and unfound fox, folded foot & zero-shot M8 admission hold.',
        evidence: Object.freeze({
          m5SurvivingBeds: m5Strained.survivingBeds,
          m5SaltTrainOutcome: m5Strained.saltTrainOutcome,
          m8ReserveMechanism: m8Strained.reserveUnlockMechanism,
        }),
      }),
    ];
    const threadErrors = variants.filter((v) => !v.ok).map((v) => `folded_foot:${v.variantId}`);
    threads.push(
      Object.freeze({
        threadId: 'folded_foot',
        title: 'The folded foot (M5 curled foot / bent-antenna Ravager -> M8 Long Mother)',
        ok: threadErrors.length === 0,
        variants: Object.freeze(variants),
        errors: Object.freeze(threadErrors),
      })
    );
  }

  // 5. The letter (Visit 2 envelope + post-Fracture folded "For you" letter strictly private to Swarm Oracle)
  {
    // Winning / discovered path: Visit 2 silk brine + Visit 3 grandmother reunited + post-Fracture Last Lift (both options)
    let winStore = makeStoreAfterMissions(4);
    const v2Win = openLittleThingsHome(winStore, 'chitin-visit-2');
    const preFractureDenied = v2Win.openFoldedLastLetter('swarm-oracle');
    v2Win.startCarryTaste();
    v2Win.gatherLaundryTaste('sour');
    v2Win.gatherLaundryTaste('sweet');
    v2Win.gatherLaundryTaste('salty');
    v2Win.wrapTasteWithWeaverMite('sour');
    v2Win.advanceFootstepTurn();
    v2Win.advanceFootstepTurn();
    const brineDelivery = v2Win.deliverTastesToCorkPostman();
    winStore = v2Win.commitActiveVisit(winStore, deterministicIso(50)).store;
    for (let ch = 5; ch <= 9; ch++) {
      winStore = recordMissionVictory(winStore, {
        missionId: makeMissionId('chitin', ch as CampaignMissionIndex),
        timestampIso: deterministicIso(50 + ch * 10),
      }).store;
    }
    const winFinale = runChitinFinaleAndPostHome(winStore, 'chitin-lift-nursery', deterministicIso(200));
    const winHomeStatus = readChitinHomeRestorationStatus(winFinale.store.commands.chitin);

    // Missed-discovery path: Visit 2 unwrapped pond + Visit 3 declined -> post-Fracture Last Lift (long-mother)
    let missedStore = makeStoreAfterMissions(4);
    const v2Missed = openLittleThingsHome(missedStore, 'chitin-visit-2');
    v2Missed.startCarryTaste();
    v2Missed.gatherLaundryTaste('sour');
    v2Missed.gatherLaundryTaste('sweet');
    v2Missed.gatherLaundryTaste('salty');
    v2Missed.advanceFootstepTurn();
    const pondDelivery = v2Missed.deliverTastesToCorkPostman();
    missedStore = v2Missed.commitActiveVisit(missedStore, deterministicIso(60)).store;
    for (let ch = 5; ch <= 7; ch++) {
      missedStore = recordMissionVictory(missedStore, {
        missionId: makeMissionId('chitin', ch as CampaignMissionIndex),
        timestampIso: deterministicIso(60 + ch * 10),
      }).store;
    }
    missedStore = openLittleThingsHome(missedStore, 'chitin-visit-3').declineAndDepart(
      missedStore,
      deterministicIso(140)
    ).store;
    for (let ch = 8; ch <= 9; ch++) {
      missedStore = recordMissionVictory(missedStore, {
        missionId: makeMissionId('chitin', ch as CampaignMissionIndex),
        timestampIso: deterministicIso(150 + ch * 10),
      }).store;
    }
    const missedFinale = runChitinFinaleAndPostHome(missedStore, 'chitin-lift-long-mother', deterministicIso(260));
    const missedStage = resolveLittleThingsStage(missedFinale.store.commands.chitin);

    const variants: ChitinContinuityVariantCheck[] = [
      Object.freeze({
        variantId: 'the-letter-brine-and-nursery-lift',
        kind: 'winning_discovered',
        ok:
          !preFractureDenied.readable &&
          preFractureDenied.reason === 'BEFORE_FRACTURE' &&
          brineDelivery.resolvedAddress === 'north_mine_brine_barrel' &&
          brineDelivery.envelopeBackText === MINERS_SEA_ENVELOPE_TEXT &&
          winHomeStatus.brineTasteDelivered &&
          winFinale.errors.length === 0 &&
          winFinale.summary.tikHiddenDuringAscent &&
          winFinale.summary.epilogueClosingBeat === 'letter' &&
          winFinale.summary.postFractureLastLetterPrivateOk &&
          winFinale.summary.postFracturePrivacyAuditOk,
        summary:
          'Visit 2 silk-wrapped brine envelope & post-Fracture "For you" letter arrive cleanly and stay private to Swarm Oracle.',
        evidence: Object.freeze({
          brineAddress: brineDelivery.resolvedAddress ?? 'none',
          preFractureBlocked: !preFractureDenied.readable,
          tikHiddenDuringAscent: winFinale.summary.tikHiddenDuringAscent,
          postLetterPrivateOk: winFinale.summary.postFractureLastLetterPrivateOk,
        }),
      }),
      Object.freeze({
        variantId: 'the-letter-pond-reply-declined-v3-long-mother-lift',
        kind: 'missed_discovery',
        ok:
          pondDelivery.resolvedAddress === 'pretend_sea_pond' &&
          pondDelivery.envelopeBackText === MINERS_SEA_ENVELOPE_TEXT &&
          missedStage.stageId === 'after_ending' &&
          missedStage.lastLetterArrived &&
          !missedStage.laundryDanceFloorActive &&
          missedFinale.errors.length === 0 &&
          missedFinale.summary.tikHiddenDuringAscent &&
          missedFinale.summary.postFractureLastLetterPrivateOk &&
          missedFinale.summary.postFracturePrivacyAuditOk,
        summary:
          'Unwrapped pond reply & declined Visit 3 still preserve envelope text and private post-Fracture "For you" letter.',
        evidence: Object.freeze({
          pondAddress: pondDelivery.resolvedAddress ?? 'none',
          danceFloorActive: missedStage.laundryDanceFloorActive,
          postLetterPrivateOk: missedFinale.summary.postFractureLastLetterPrivateOk,
        }),
      }),
    ];
    const threadErrors = variants.filter((v) => !v.ok).map((v) => `the_letter:${v.variantId}`);
    threads.push(
      Object.freeze({
        threadId: 'the_letter',
        title: 'The letter (Visit 2 envelope & post-Fracture folded "For you" privacy)',
        ok: threadErrors.length === 0,
        variants: Object.freeze(variants),
        errors: Object.freeze(threadErrors),
      })
    );
  }

  const allErrors = threads.flatMap((t) => t.errors);
  return Object.freeze({
    ok: allErrors.length === 0,
    threads: Object.freeze(threads),
    errors: Object.freeze(allErrors),
  });
}

// ============================================================================
// Acceptance Check 3: Saved Failure -> Earlier Replay -> Resume & Joint Handoff
// ============================================================================

function createCheckpointMockSim(engine: CampaignScenarioEngine): CampaignCheckpointSimLike {
  let storedTick = 40;
  let storedCredits = 6500;
  return {
    get tick() {
      return storedTick;
    },
    set tick(v: number) {
      storedTick = v;
    },
    time: 2,
    localTeam: 0,
    playerTeam: 0,
    teams: [{ id: 0, defeated: false, surrendered: false, credits: storedCredits, alloy: 1750 }],
    units: [],
    buildings: [],
    campaignRuntime: engine,
    serializeState: () => ({
      v: SAVE_VERSION,
      mapgenVersion: 1,
      tick: storedTick,
      teams: [{ id: 0, defeated: false, surrendered: false, credits: storedCredits, alloy: 1750 }],
    }),
    restoreState: (snap: Record<string, unknown>) => {
      if (typeof snap.tick === 'number') storedTick = snap.tick;
      const teams = snap.teams as Array<{ credits?: number }> | undefined;
      if (typeof teams?.[0]?.credits === 'number') storedCredits = teams[0].credits;
      return true;
    },
  };
}

export function verifyChitinFailureReplayResumeAndHandoff(): ChitinRecoveryAndHandoffReport {
  const errors: string[] = [];

  // 1. Progress cleanly through Ch 1..7 + Visits 1..3 so Ch 8 is current
  let store = createFreshCampaignProfileStore(deterministicIso(0));
  let archiveLedger = createArchiveLedger('chitin');
  const witnessedClues: string[] = [];

  for (let i = 1; i <= 7; i++) {
    const idx = i as CampaignMissionIndex;
    const mid = makeMissionId('chitin', idx);
    const mDef = getCampaignMission(mid)!;
    if (idx === 3) witnessedClues.push('chitin-03-fourth-clutch');
    store = recordMissionVictory(store, {
      missionId: mid,
      difficulty: 'standard',
      durationSec: 360 + idx * 20,
      paidSideJobRewardIds: mDef.sideJob ? [mDef.sideJob.rewardId] : [],
      storyFlags:
        idx === 1
          ? { 'chitin.m1_fox_outcome': 'led_over_moss' }
          : idx === 3
            ? { 'chitin.m3_milk_tooth_paint': true, 'chitin.m3_clutches_saved': 3, 'chitin.clutches_saved': 3 }
            : undefined,
      timestampIso: deterministicIso(idx * 15),
    }).store;
    const arch = runArchiveGateForChapter(
      archiveLedger,
      store.commands.chitin,
      idx,
      witnessedClues,
      deterministicIso(idx * 15)
    );
    archiveLedger = arch.ledger;
    store = syncArchiveLedgerToProfile(store, archiveLedger, deterministicIso(idx * 15)).store;

    if (idx === 1 || idx === 4 || idx === 7) {
      const visitNum = idx === 1 ? 1 : idx === 4 ? 2 : 3;
      store = playOrDeclineChitinVisit(
        store,
        `chitin-visit-${visitNum}` as CampaignHomeVisitId,
        'full_visits_and_favors',
        deterministicIso(idx * 15 + 5)
      ).store;
    }
  }

  // 2. Launch Ch 8 on real CampaignScenarioEngine + Chapter 8 roster, save checkpoint, then fail
  const m8Def = getCampaignMission('chitin-08')!;
  const m8Authored = CHITIN_AUTHORED_MISSIONS[7];
  const m3RewardId = getCampaignMission('chitin-03')!.sideJob!.rewardId;
  const m8PrimaryIds = m8Def.objectives.filter((o) => o.priority === 'primary').map((o) => o.id);
  const m8Scenario = createRuntimeScenarioFromMission(m8Def, {
    objectiveOverrides: Object.fromEntries(
      m8PrimaryIds.map((id) => [
        id,
        { completeWhen: { kind: 'flag_equals' as const, flag: `obj:${id}:done`, value: true } },
      ])
    ),
    rewards: m8Def.sideJob
      ? [{ id: m8Def.sideJob.rewardId, summary: m8Def.sideJob.rewardSummary, sideJobId: m8Def.sideJob.id }]
      : [],
    defeatRules: [
      {
        id: 'chitin-08:authored-loss',
        reason: m8Authored.lossConditionLabel,
        when: { kind: 'flag_equals', flag: 'authored_loss_triggered', value: true },
      },
    ],
  });
  const m8Engine = new CampaignScenarioEngine(m8Scenario, {
    seed: m8Authored.seed,
    difficulty: 'standard',
    initialPaidRewardIds: store.commands.chitin.paidSideJobRewardIds,
  });
  const sim = createCheckpointMockSim(m8Engine);
  attachCampaignChapterRoster(sim, resolveCampaignChapterRoster('chitin', 8));

  store = startCampaignRun(store, {
    commandId: 'chitin',
    kind: 'mission',
    scenarioId: 'chitin-08',
    runId: 'chitin-08:live-attempt',
    difficulty: 'standard',
    timestampIso: deterministicIso(160),
  }).store;

  m8Engine.step();
  m8Engine.setFlag(`obj:${m8PrimaryIds[0]}:done`, true);
  m8Engine.step();
  const cpId = m8Def.retry.checkpoints[0].id;
  const bundle = captureCampaignCheckpointBundle(sim, {
    checkpointId: cpId,
    label: m8Authored.checkpointLabel,
    requestEngineCheckpoint: true,
  });
  const serializedBundle = serializeCampaignCheckpointBundle(bundle);
  let cpStore = createCampaignCheckpointStore();
  cpStore = saveCampaignCheckpointToStore(cpStore, bundle, { serialize: true });

  const cpSnap = m8Engine.getState().checkpoints[0];
  if (cpSnap) {
    store = updateActiveRunCheckpoint(store, 'chitin', cpSnap, deterministicIso(165));
  }

  // Trigger failure in Ch 8 and mark active run interrupted (saved failure state)
  m8Engine.setFlag('authored_loss_triggered', true);
  m8Engine.step();
  const failureRecorded = m8Engine.outcome === 'defeat';
  store = markActiveRunsInterrupted(store).store;

  const restartResolution = resolveRestartOptions(cpStore, 'chitin-08');
  const restartOptionsIncludeCheckpointAndFresh =
    restartResolution.status === 'ok' &&
    restartResolution.options.includes('last_viable_checkpoint') &&
    restartResolution.options.includes('fresh_mission_restart') &&
    restartResolution.lastViableCheckpoint?.checkpointId === cpId;

  // Snapshot standing state BEFORE replaying earlier chapter (chitin-03)
  const standingBefore = store.commands.chitin;
  const completedBefore = [...standingBefore.completedMissionIds];
  const plansBeforeJson = JSON.stringify(standingBefore.earnedPlans);
  const visitsBeforeJson = JSON.stringify(standingBefore.homeVisitRecords);

  // 3. Replay earlier completed mission (chitin-03) with historical Ch 3 limits & Day 4 archive spoiler cap
  const replaySession = resolvePlaySessionPlans(standingBefore, { kind: 'mission', missionId: 'chitin-03' });
  const ch3Roster = resolveCampaignChapterRoster('chitin', 3);
  const ch3Hud = buildChapterRosterHudView(ch3Roster);
  const earlierReplayStrippedLaterChitinPlans =
    ch3Roster.allowedResearch.has('upg_rad_shield') &&
    !ch3Roster.allowedTrainableUnits.has('engineer') &&
    !ch3Roster.allowedBuildableBuildings.has('tech') &&
    ch3Roster.allowedChitinMorphs.droid.length === 0 &&
    !ch3Roster.allowedBuildableBuildings.has('sleeper') &&
    !ch3Roster.allowedTrainableUnits.has('mcv') &&
    ch3Roster.allowedChitinMorphs.tank.length === 0 &&
    !ch3Roster.allowedTrainableUnits.has('leviathan') &&
    ch3Hud.hasHiddenFuturePlans;

  const replayArchiveCtx = buildChitinArchiveContext(standingBefore, 10, witnessedClues, 'chitin-03');
  const replayArchiveView = projectArchiveReaderView(archiveLedger, replayArchiveCtx);
  const earlierReplayArchiveSpoilerCapped =
    replayArchiveView.replayActive &&
    replayArchiveView.effectiveDay === 4 &&
    replayArchiveView.hiddenFutureEncounterCount > 0 &&
    replayArchiveView.entries.every((e) => e.item.inWorldDay !== 'post-fracture' && e.item.inWorldDay <= 4);

  const replayRun = rehearseAuthoredMission(CHITIN_AUTHORED_MISSIONS[2], {
    routeId: 'replay-ch03-from-ch08',
    routeKind: 'standard',
    includeSideJob: true,
  });
  const replayVictory = recordMissionVictory(store, {
    missionId: 'chitin-03',
    difficulty: 'standard',
    durationSec: replayRun.report.elapsedBattleTimeSec,
    paidSideJobRewardIds: [m3RewardId],
    storyFlags: { 'chitin.m3_milk_tooth_paint': false },
    timestampIso: deterministicIso(180),
  });
  store = replayVictory.store;

  const afterReplay = store.commands.chitin;
  const earlierReplayPreservedLaterCompletionsAndChoices =
    JSON.stringify(afterReplay.completedMissionIds) === JSON.stringify(completedBefore) &&
    JSON.stringify(afterReplay.earnedPlans) === plansBeforeJson &&
    JSON.stringify(afterReplay.homeVisitRecords) === visitsBeforeJson &&
    afterReplay.localStoryFlags['chitin.m3_milk_tooth_paint'] === true &&
    afterReplay.activeRun?.scenarioId === 'chitin-08' &&
    afterReplay.activeRun?.interrupted === true;
  const earlierReplayBlockedDuplicateSideJobReward =
    replayVictory.grants.blockedDuplicateSideJobRewardIds.includes(m3RewardId) &&
    replayVictory.grants.newlyPaidSideJobRewardIds.length === 0;

  // 4. Resume Ch 8 from the saved failure checkpoint and finish to victory
  const restored = restoreCampaignCheckpointBundle(sim, serializedBundle, {
    expectedMissionId: 'chitin-08',
    isRetry: true,
    extraPaidRewardIds: store.commands.chitin.paidSideJobRewardIds,
  });
  const restoredRoster = getCampaignChapterRoster(sim);
  const resumedMissionRestoredChapter8Roster = Boolean(
    restored.ok &&
    restoredRoster &&
    restoredRoster.missionIndex === 8 &&
    restoredRoster.maxYardTier === 4 &&
    restoredRoster.allowedChitinMorphs.tank.includes('siege') &&
    restoredRoster.allowedChitinMorphs.tank.includes('railgun') &&
    restoredRoster.allowedTrainableUnits.has('leviathan')
  );
  const resumedMissionAttemptNumber = m8Engine.attemptNumber;

  for (let idx = 1; idx < m8PrimaryIds.length; idx++) {
    m8Engine.setFlag(`obj:${m8PrimaryIds[idx]}:done`, true);
    m8Engine.step();
  }
  const m8WonAfterResume = m8Engine.outcome === 'victory';
  const m8VictoryRes = recordMissionVictory(store, {
    missionId: 'chitin-08',
    difficulty: 'standard',
    durationSec: 480,
    timestampIso: deterministicIso(200),
  });
  store = m8VictoryRes.store;
  const unlockedMission09AfterResume =
    store.commands.chitin.completedMissionIds.includes('chitin-08') &&
    store.commands.chitin.unlockedMissionIds.includes('chitin-09');

  // 5. Compare Chitin 09 handoff output directly with #402 FractureStageController fixture
  const m9 = rehearseChitin09LengthOfBreath({
    difficulty: 'standard',
    valveSolveMethod: 'sight_bubble',
    ceramicPipeUse: 'non_conductive_bridge',
    simulateWetGroundDrop: true,
    simulateReceiverStealAndIntercept: true,
  });
  const m9Defeat = rehearseChitin09LengthOfBreath({ simulateCoalLiftDefeat: true });
  const fractureFixture = new FractureStageController({ playerCommandId: 'chitin' });
  const fixtureBook = fractureFixture.getBriefingBook();
  const fixtureYard = fractureFixture.getJointYardLayout();
  const fixtureGate = fractureFixture.acceptGateCall({ currentSelectionIds: [501, 502] });

  const leg1Glassbone = fixtureBook.allFiveLegs[0];
  const leg2Chitin = fixtureBook.activeCommandLeg;
  const leg3Rustborn = fixtureBook.allFiveLegs[2];

  const coreIdMatches =
    m9.coreId === ORIGINAL_CORE_ID &&
    fractureFixture.coreRelay.getCoreState().coreId === ORIGINAL_CORE_ID &&
    m9.coreCountSingleton === 1;
  const incomingLeg0410Matches =
    m9.receivedFromGlassboneAt0410 &&
    leg1Glassbone.localTime === '04:10' &&
    leg1Glassbone.commandId === 'glassbone' &&
    leg1Glassbone.carrierUnitType === 'engineer';
  const activeLeg0419Matches =
    leg2Chitin.order === 2 &&
    leg2Chitin.localTime === '04:19' &&
    leg2Chitin.commandId === 'chitin' &&
    leg2Chitin.missionId === 'chitin-09' &&
    leg2Chitin.carrierUnitType === 'droid' &&
    leg2Chitin.carrierDisplayName === 'Mantis Stalker' &&
    leg2Chitin.speakerId === 'tik';
  const outgoingLeg0431Matches =
    m9.handedOffToRustbornAt0431 &&
    m9.handoffLocalTime === leg3Rustborn.localTime &&
    m9.handoffLocalTime === '04:31' &&
    m9.rustbornReceiverType === leg3Rustborn.carrierUnitType &&
    leg3Rustborn.commandId === 'rustborn' &&
    leg3Rustborn.carrierDisplayName === 'Dune-Ripper Technical';
  const otherFourLegsWitnessedOnlyNoRemoteSight =
    fixtureBook.witnessedOtherLegs.length === 4 &&
    fixtureBook.witnessedOtherLegs.every(
      (d) => d.presentation === 'witnessed_dispatch' && !d.grantsRemoteSight && !d.revealsTacticalFog
    );
  const jointCommand0502Matches =
    fixtureGate.ok &&
    fixtureBook.jointHandoff.localTime === '05:02' &&
    fixtureGate.dayOneGreeting.callsign === 'SWARM ORACLE' &&
    fixtureGate.dayOneGreeting.dayOneWitnessId === 'tik' &&
    fixtureGate.strikerUnit?.displayName === 'K-9 Striker' &&
    fixtureGate.strikerUnit?.carryingCoreId === ORIGINAL_CORE_ID &&
    fixtureYard.footprintWidthTiles === 55 &&
    fixtureYard.footprintHeightTiles === 50 &&
    fixtureYard.activeCommandRoadName === 'The mine road' &&
    fixtureYard.activeCommandRoadCoord === 'A4';

  const handoffErrors: string[] = [];
  if (!coreIdMatches) handoffErrors.push('Core singleton ID mismatch between chitin-09 and FractureStageController');
  if (!incomingLeg0410Matches) handoffErrors.push('04:10 Glassbone incoming handoff mismatch');
  if (!activeLeg0419Matches) handoffErrors.push('04:19 Chitin Mantis Stalker active leg mismatch');
  if (!outgoingLeg0431Matches) handoffErrors.push('04:31 Rustborn Dune-Ripper Technical outgoing handoff mismatch');
  if (!otherFourLegsWitnessedOnlyNoRemoteSight) handoffErrors.push('Witnessed other-leg remote sight violation');
  if (!jointCommand0502Matches) handoffErrors.push('05:02 Joint command entry fixture mismatch');
  if (!m9Defeat.coalLiftDefeatTriggered || m9Defeat.victory) handoffErrors.push('Coal lift defeat check failed');

  if (!failureRecorded) errors.push('Mid-campaign Ch 8 failure was not recorded');
  if (!restartOptionsIncludeCheckpointAndFresh) errors.push('Saved checkpoint restart options invalid');
  if (!earlierReplayStrippedLaterChitinPlans) errors.push('Ch 3 replay failed to strip Ch 4-8 Chitin plans');
  if (!earlierReplayArchiveSpoilerCapped) errors.push('Ch 3 replay failed to cap Day 5+ archive spoilers');
  if (!earlierReplayPreservedLaterCompletionsAndChoices)
    errors.push('Ch 3 replay mutated later completions or choices');
  if (!earlierReplayBlockedDuplicateSideJobReward) errors.push('Ch 3 replay failed to block duplicate reward');
  if (!resumedMissionRestoredChapter8Roster) errors.push('Ch 8 resume did not restore Chapter 8 roster');
  if (!m8WonAfterResume || !unlockedMission09AfterResume) errors.push('Ch 8 resume did not unlock chitin-09');
  errors.push(...handoffErrors);

  return Object.freeze({
    ok: errors.length === 0,
    failedMissionId: 'chitin-08',
    replayedEarlierMissionId: 'chitin-03',
    checkpointSavedAtTick: bundle.savedAtTick,
    failureRecorded,
    restartOptionsIncludeCheckpointAndFresh,
    earlierReplayHistoricalChapterIndex: replaySession.chapterIndex,
    earlierReplayRestrictedComparedToStanding: replaySession.restrictedComparedToStanding,
    earlierReplayStrippedLaterChitinPlans,
    earlierReplayArchiveSpoilerCapped,
    earlierReplayPreservedLaterCompletionsAndChoices,
    earlierReplayBlockedDuplicateSideJobReward,
    resumedMissionAttemptNumber,
    resumedMissionRestoredChapter8Roster,
    resumedMissionVictoryRecorded: m8WonAfterResume,
    unlockedMission09AfterResume,
    handoffComparison: Object.freeze({
      ok: handoffErrors.length === 0,
      coreIdMatches,
      coreSingletonCount: m9.coreCountSingleton,
      incomingLeg0410Matches,
      activeLeg0419Matches,
      outgoingLeg0431Matches,
      otherFourLegsWitnessedOnlyNoRemoteSight,
      jointCommand0502Matches,
      chitin09HandoffLocalTime: m9.handoffLocalTime,
      chitin09ReceiverType: m9.rustbornReceiverType,
      fixtureNextLegLocalTime: leg3Rustborn.localTime,
      fixtureNextLegCarrierType: leg3Rustborn.carrierUnitType,
      fixtureJointCallsign: fixtureGate.dayOneGreeting.callsign,
      fixtureJointDayOneWitness: fixtureGate.dayOneGreeting.dayOneWitnessId,
      coalLiftDefeatVerified: m9Defeat.coalLiftDefeatTriggered && !m9Defeat.victory,
      errors: Object.freeze(handoffErrors),
    }),
    errors: Object.freeze(errors),
  });
}

// ============================================================================
// Acceptance Check 4: Smallest Surviving Force vs. Prepared Army Route & Timing
// ============================================================================

function buildMinimumSurvivingForce(authored: AuthoredCampaignMission) {
  const mission = getCampaignMission(authored.missionId)!;
  const lead = authored.startingDetachment[0];
  const halfHp = Math.max(1, Math.ceil((lead.hp ?? 120) / 2));
  return {
    preset: 'minimum_surviving' as const,
    label: `${authored.missionId} smallest surviving force`,
    units: [
      {
        ...lead,
        label: `${lead.label ?? lead.type} (Minimum Survivor)`,
        hp: halfHp,
        maxHp: lead.maxHp ?? lead.hp ?? 120,
      },
    ],
    credits: Math.floor(mission.economy.credits * 0.25),
    alloy: Math.floor(mission.economy.alloy * 0.25),
  };
}

export function benchmarkChitinForceTimingMatrix(): ChitinForceTimingMatrixReport {
  const rows: ChitinForceTimingRow[] = [];
  const errors: string[] = [];

  for (let i = 0; i < CHITIN_AUTHORED_MISSIONS.length; i++) {
    const authored = CHITIN_AUTHORED_MISSIONS[i];
    const chapterIndex = (i + 1) as CampaignMissionIndex;
    const mission = getCampaignMission(authored.missionId)!;

    const minForce = buildMinimumSurvivingForce(authored);
    const minRun = rehearseAuthoredMission(authored, {
      routeId: `min-surviving:${authored.missionId}`,
      routeKind: 'no_errand',
      includeSideJob: false,
      force: minForce,
    });
    const minRepeat = rehearseAuthoredMission(authored, {
      routeId: `min-surviving-repeat:${authored.missionId}`,
      routeKind: 'no_errand',
      includeSideJob: false,
      force: minForce,
    });

    const stdRun = rehearseAuthoredMission(authored, {
      routeId: `prepared:${authored.missionId}`,
      routeKind: 'standard',
      includeSideJob: true,
      force: {
        preset: 'standard',
        label: `${authored.missionId} prepared army`,
        units: authored.startingDetachment,
        credits: mission.economy.credits,
        alloy: mission.economy.alloy,
      },
    });
    const gentleRun = rehearseAuthoredMission(authored, {
      routeId: `gentle:${authored.missionId}`,
      routeKind: 'gentle',
      difficulty: 'gentle',
      includeSideJob: true,
    });
    const hardRun = rehearseAuthoredMission(authored, {
      routeId: `hard:${authored.missionId}`,
      routeKind: 'hard',
      difficulty: 'hard',
      includeSideJob: true,
    });

    const deterministicRepeatMatch = minRun.report.stateHash === minRepeat.report.stateHash;
    if (minRun.report.outcome !== 'victory' || minRun.report.diagnostics.errorCount > 0) {
      errors.push(`${authored.missionId}: minimum_surviving failed or reported diagnostics`);
    }
    if (stdRun.report.outcome !== 'victory' || stdRun.report.diagnostics.errorCount > 0) {
      errors.push(`${authored.missionId}: prepared standard army failed or reported diagnostics`);
    }
    if (gentleRun.report.outcome !== 'victory' || hardRun.report.outcome !== 'victory') {
      errors.push(`${authored.missionId}: gentle or hard run failed`);
    }
    if (!deterministicRepeatMatch) {
      errors.push(`${authored.missionId}: minimum_surviving non-deterministic hash`);
    }

    rows.push(
      Object.freeze({
        missionId: authored.missionId,
        chapterIndex,
        title: mission.title,
        location: mission.map.location,
        footprintLabel: `${mission.map.footprint.widthTiles}x${mission.map.footprint.heightTiles}`,
        targetDurationMin: mission.durationMinutes,
        minimumSurviving: Object.freeze({
          startingUnits: minRun.report.forceSummary.startingUnitCount,
          survivingUnits: minRun.report.forceSummary.survivingUnitCount,
          startingCredits: minRun.report.forceSummary.startingCredits,
          startingAlloy: minRun.report.forceSummary.startingAlloy,
          finalTick: minRun.report.finalTick,
          battleTimeSec: minRun.report.elapsedBattleTimeSec,
          pausedBriefingSec: minRun.report.pausedBriefingSec,
          exploredCellCount: minRun.report.visibilitySummary.exploredCells.length,
          reachablePrimaryCount: minRun.report.reachableObjectives.filter((o) => o.mandatory && o.reachable).length,
          outcome: minRun.report.outcome,
          mapValid: minRun.mapValidation.valid,
          diagnosticErrors: minRun.report.diagnostics.errorCount,
          deterministicHash: minRun.report.stateHash,
        }),
        preparedArmy: Object.freeze({
          startingUnits: stdRun.report.forceSummary.startingUnitCount,
          survivingUnits: stdRun.report.forceSummary.survivingUnitCount,
          startingCredits: stdRun.report.forceSummary.startingCredits,
          startingAlloy: stdRun.report.forceSummary.startingAlloy,
          finalTick: stdRun.report.finalTick,
          battleTimeSec: stdRun.report.elapsedBattleTimeSec,
          pausedBriefingSec: stdRun.report.pausedBriefingSec,
          exploredCellCount: stdRun.report.visibilitySummary.exploredCells.length,
          reachablePrimaryCount: stdRun.report.reachableObjectives.filter((o) => o.mandatory && o.reachable).length,
          sideJobRewardsGranted: stdRun.report.rewards.granted.length,
          outcome: stdRun.report.outcome,
          mapValid: stdRun.mapValidation.valid,
          diagnosticErrors: stdRun.report.diagnostics.errorCount,
          deterministicHash: stdRun.report.stateHash,
        }),
        gentleOutcome: gentleRun.report.outcome,
        hardOutcome: hardRun.report.outcome,
        deterministicRepeatMatch,
        proseTimingNote: PROSE_TIMING_NOTES[chapterIndex],
      })
    );
  }

  return Object.freeze({
    ok: errors.length === 0,
    rows: Object.freeze(rows),
    errors: Object.freeze(errors),
  });
}

// ============================================================================
// Master Issue #406 Verifier Entry Point
// ============================================================================

export function verifyChitinFullCampaign(): ChitinFullCampaignVerificationReport {
  const withVisitsAndFavors = runChitinCampaignPlaythrough({
    mode: 'full_visits_and_favors',
    liftOptionId: 'chitin-lift-long-mother',
    difficulty: 'standard',
  });
  const withoutSideFavors = runChitinCampaignPlaythrough({
    mode: 'no_side_favors_visits_declined',
    liftOptionId: 'chitin-lift-nursery',
    difficulty: 'standard',
  });
  const continuityThreads = verifyChitinContinuityThreads();
  const recoveryAndHandoff = verifyChitinFailureReplayResumeAndHandoff();
  const forceTimingMatrix = benchmarkChitinForceTimingMatrix();
  const progressionAudit = verifyChitinChapterProgression();

  const errors: string[] = [
    ...withVisitsAndFavors.errors,
    ...withoutSideFavors.errors,
    ...continuityThreads.errors,
    ...recoveryAndHandoff.errors,
    ...forceTimingMatrix.errors,
    ...progressionAudit.errors,
  ];

  return Object.freeze({
    ok: errors.length === 0,
    withVisitsAndFavors,
    withoutSideFavors,
    continuityThreads,
    recoveryAndHandoff,
    forceTimingMatrix,
    progressionAuditOk: progressionAudit.ok,
    errors: Object.freeze(errors),
  });
}
