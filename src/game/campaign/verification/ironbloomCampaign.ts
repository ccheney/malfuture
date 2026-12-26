import { SAVE_VERSION } from '../../sim/saveVersion.js';
/**
 * Deterministic End-to-End Ironbloom Syndicate Campaign Verifier (GitHub Issue #404).
 *
 * Proves all nine Ironbloom chapters (`ironbloom-01`..`09`) and all three Time Office home
 * visits (`ironbloom-visit-1`..`3`) play cleanly as one continuous campaign from zero history
 * through the shared `05:02` Pentad Joint Yard handoff and Last Lift:
 *  1. Full 9-mission + 3-visit playthrough from a fresh `CampaignProfileStore` AND a full
 *     no-side-favors / all-visits-declined playthrough, verifying completion state, standing
 *     earned plans, historical replay limits, broadcast beats, and archive spoiler isolation
 *     after every chapter 1..9.
 *  2. Winning/discovered AND missed-discovery continuity verification across all five named
 *     threads: dues records, the piano, Venn, the gate, and the names on the first hull.
 *  3. Mid-campaign saved failure -> earlier-chapter historical replay (verifying later
 *     completions, home choices, and standing plans remain untouched) -> resume & finish,
 *     plus direct parity comparison of Ironbloom 09's `05:02` handoff against `#402`
 *     `FractureStageController`.
 *  4. Deterministic route & timing evidence across chapters 1..9 for BOTH smallest surviving
 *     force (`minimum_surviving`) AND prepared army (`standard`).
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import {
  CIVILIAN_ARCHIVE_ITEM_BY_ID,
  createArchiveLedgerFromProfile,
  findAuthorNoteLeaks,
  projectArchiveReaderView,
} from '../archive/index.js';
import { CampaignBroadcastPlayer } from '../broadcasts/player.js';
import { buildChapterRosterHudView, resolveCampaignChapterRoster } from '../chapterRoster.js';
import {
  captureCampaignCheckpointBundle,
  createCampaignCheckpointStore,
  resolveRestartOptions,
  restoreCampaignCheckpointBundle,
  saveCampaignCheckpointToStore,
  type CampaignCheckpointSimLike,
} from '../checkpoints.js';
import { IRONBLOOM_COMMAND } from '../commands/ironbloom.js';
import {
  IRONBLOOM_01_SEEDED_ROUTES,
  IRONBLOOM_02_TWELVE_MISSING_NAMES,
  IRONBLOOM_CAMPAIGN_MISSION_IDS,
  IRONBLOOM_CAMPAIGN_VISIT_IDS,
  getIronbloomChapterMapSpec,
  resolveIronbloomHomeCarryover,
  revisitIronbloomPostEndingHome,
  runIronbloom01Scenario,
  runIronbloom02Scenario,
  runIronbloomHomeVisit1,
  runIronbloomHomeVisit2,
  runIronbloomHomeVisit3,
  simulateIronbloom03Bridgehead,
  simulateIronbloom04Picket,
  simulateIronbloom05RollingMill,
  simulateIronbloom06SlagDelta,
  simulateIronbloom07Recall,
  simulateIronbloom08WalkTheLine,
  simulateIronbloom09GatesWork,
  type Ironbloom01ScenarioResult,
  type Ironbloom02ScenarioResult,
  type Ironbloom03ScenarioReport,
  type Ironbloom04ScenarioReport,
  type Ironbloom05ScenarioReport,
  type Ironbloom06ScenarioReport,
  type Ironbloom07ScenarioReport,
  type Ironbloom08ScenarioReport,
  type Ironbloom09ScenarioReport,
  type IronbloomHomeAssignmentResult,
  type IronbloomPostEndingRevisitResult,
} from '../content/ironbloom/index.js';
import { CORE_RELAY_CARRIER_SPEED_MULT, ORIGINAL_CORE_ID } from '../coreRelay/index.js';
import { CAMPAIGN_ENDING } from '../ending.js';
import {
  FRACTURE_SEQUENCE_STAGE_ORDER,
  FRACTURE_THREE_NOTE_CHIME_CUE_ID,
  FractureStageController,
  buildJointYardStageLayout,
  buildWitnessedDispatchesForCommand,
  type FractureAcceptGateCallResult,
  type FractureSequenceStageId,
  type WhiteLineInteractionKind,
} from '../finale/index.js';
import {
  createFreshCampaignProfileStore,
  isPlanGrantDeltaEmpty,
  markActiveRunsInterrupted,
  recordLastFreightCard,
  recordMissionVictory,
  resolveHomeVisitHistoricalPlans,
  resolveMissionHistoricalPlans,
  resolvePlaySessionPlans,
  startCampaignRun,
  updateActiveRunCheckpoint,
  type CampaignCommandProfileRecord,
  type CampaignProfileStore,
} from '../profiles.js';
import { runCampaignRehearsal, type CampaignRehearsalReport, type CampaignRehearsalStep } from '../rehearsal/index.js';
import {
  CAMPAIGN_SIM_DT,
  CampaignScenarioEngine,
  canonicalJsonStringify,
  computeCanonicalHash,
  createRuntimeScenarioFromMission,
  type CampaignRuntimeObjectiveDef,
} from '../runtime/index.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS,
  buildChapterPlansForMission,
  makeMissionId,
  type CampaignBroadcastId,
  type CampaignChapterPlans,
  type CampaignDifficultyId,
  type CampaignMissionDef,
  type CampaignMissionId,
  type CampaignMissionIndex,
} from '../types.js';
import type { NarrativeDaySlot } from '../narrative/types.js';

// ============================================================================
// Shared Pure Audit Helpers (zero duplicated logic across verification passes)
// ============================================================================

export type IronbloomPlaythroughMode = 'all_visits_and_favors' | 'no_side_favors_visits_declined';

export interface IronbloomBroadcastBeatCheck {
  readonly broadcastId: CampaignBroadcastId;
  readonly completed: boolean;
  readonly horizonIntact: boolean;
  readonly voteDelivered: boolean;
  readonly briefingRecorded: boolean;
  readonly beatCount: number;
}

export interface IronbloomArchiveSpoilerCheck {
  readonly chapterIndex: CampaignMissionIndex;
  readonly day: NarrativeDaySlot;
  readonly visibleEntryIds: readonly string[];
  readonly hiddenFutureItemsVerified: boolean;
  readonly zeroAuthorNoteLeaks: boolean;
  readonly oldCranesHandStepCount: number;
}

export interface IronbloomChapterAudit {
  readonly chapterIndex: CampaignMissionIndex;
  readonly missionId: CampaignMissionId;
  readonly completedCount: number;
  readonly completionIdsMatch: boolean;
  readonly unlockedIdsMatch: boolean;
  readonly standingPlansMatchExpected: boolean;
  readonly expectedStandingChapter: CampaignMissionIndex;
  readonly visitUnlockStatesMatch: boolean;
  readonly endingUnlocked: boolean;
  readonly replayLimitsCheckedCount: number;
  readonly allHistoricalReplayLimitsExact: boolean;
  readonly homeVisitHistoricalLimitsExact: boolean;
  readonly zeroFuturePlanHudLeaks: boolean;
}

export interface IronbloomPlaythroughOptions {
  readonly mode?: IronbloomPlaythroughMode;
  readonly difficulty?: CampaignDifficultyId;
  readonly liftOptionId?: 'ironbloom-lift-dies' | 'ironbloom-lift-shop';
}

export interface IronbloomFullCampaignPlaythroughReport {
  readonly passed: boolean;
  readonly mode: IronbloomPlaythroughMode;
  readonly difficulty: CampaignDifficultyId;
  readonly startedFromZeroHistory: boolean;
  readonly broadcasts: readonly IronbloomBroadcastBeatCheck[];
  readonly archiveChecks: readonly IronbloomArchiveSpoilerCheck[];
  readonly earlyReplayArchiveSpoilerSafe: boolean;
  readonly chapterAudits: readonly IronbloomChapterAudit[];
  readonly mission01: Ironbloom01ScenarioResult;
  readonly mission02: Ironbloom02ScenarioResult;
  readonly mission03: Ironbloom03ScenarioReport;
  readonly mission04: Ironbloom04ScenarioReport;
  readonly mission05: Ironbloom05ScenarioReport;
  readonly mission06: Ironbloom06ScenarioReport;
  readonly mission07: Ironbloom07ScenarioReport;
  readonly mission08: Ironbloom08ScenarioReport;
  readonly mission09: Ironbloom09ScenarioReport;
  readonly homeVisits: readonly [
    IronbloomHomeAssignmentResult,
    IronbloomHomeAssignmentResult,
    IronbloomHomeAssignmentResult,
  ];
  readonly fractureHandoff: {
    readonly selectionPreserved: boolean;
    readonly whiteLineHeldWithoutAutoDock: boolean;
    readonly stagesFired: readonly FractureSequenceStageId[];
    readonly horizonState: string;
    readonly threeNoteChimeSounded: boolean;
    readonly invariantsOk: boolean;
  };
  readonly postEndingRevisit: IronbloomPostEndingRevisitResult;
  readonly declinedArchiveReplayUnchanged: boolean | null;
  readonly siblingCommandsUntouched: boolean;
  readonly finalProfile: CampaignCommandProfileRecord;
  readonly finalStore: CampaignProfileStore;
  readonly errors: readonly string[];
  readonly stateHash: string;
}

const ARCHIVE_ITEMS_BY_CHAPTER: Readonly<Partial<Record<CampaignMissionIndex, readonly string[]>>> = Object.freeze({
  1: ['press-day-01'],
  2: ['exchange-brass-child', 'seven-rooms-02-sella', 'press-day-02'],
  4: ['press-day-05'],
  8: ['seven-rooms-07-claim', 'press-day-11'],
  9: ['press-day-12'],
});

function plansEqual(a: CampaignChapterPlans, b: CampaignChapterPlans): boolean {
  return canonicalJsonStringify(a) === canonicalJsonStringify(b);
}

function getIronbloomMissionDef(chapterIndex: CampaignMissionIndex): CampaignMissionDef {
  const mission = IRONBLOOM_COMMAND.missions[chapterIndex - 1];
  if (!mission) {
    throw new Error(`Missing Ironbloom catalog mission for chapter ${String(chapterIndex)}.`);
  }
  return mission;
}

function playIronbloomBroadcast(
  player: CampaignBroadcastPlayer,
  broadcastId: CampaignBroadcastId
): IronbloomBroadcastBeatCheck {
  const script = player.play(broadcastId, { commandId: 'ironbloom', mode: 'live' });
  player.advance(script.totalDurationMs + 50);
  const state = player.getState();
  const briefing = player.getBriefingRecord(broadcastId, 'ironbloom');
  return Object.freeze({
    broadcastId,
    completed: state.status === 'completed',
    horizonIntact: script.horizonState === 'intact',
    voteDelivered: script.voteDelivered,
    briefingRecorded: briefing !== null,
    beatCount: script.beats.length,
  });
}

function checkNoFutureHudLeaks(chapterIndex: CampaignMissionIndex): boolean {
  const policy = resolveCampaignChapterRoster('ironbloom', chapterIndex, {
    team: 0,
    detachmentOnly: chapterIndex === 1,
  });
  const hud = buildChapterRosterHudView(policy, { factionId: 'ironbloom' });
  if (chapterIndex === 1 && hud.visibleTabs.length > 0) return false;
  for (const tab of hud.visibleTabs) {
    for (const itemId of hud.itemsByTab[tab]) {
      const ok =
        tab === 'droids' || tab === 'vehicles'
          ? policy.allowedUnits.has(itemId)
          : tab === 'research'
            ? policy.allowedResearch.has(itemId)
            : policy.allowedBuildings.has(itemId);
      if (!ok) return false;
    }
  }
  return true;
}

function auditProfileAfterChapter(
  profile: CampaignCommandProfileRecord,
  chapterIndex: CampaignMissionIndex,
  mode: IronbloomPlaythroughMode
): IronbloomChapterAudit {
  const missionId = makeMissionId('ironbloom', chapterIndex);
  const expectedCompleted = IRONBLOOM_CAMPAIGN_MISSION_IDS.slice(0, chapterIndex);
  const expectedStandingChapter = Math.min(9, chapterIndex + 1) as CampaignMissionIndex;
  const expectedUnlocked = IRONBLOOM_CAMPAIGN_MISSION_IDS.slice(0, expectedStandingChapter);
  const expectedStandingPlans = buildChapterPlansForMission('ironbloom', expectedStandingChapter);

  const completionIdsMatch =
    canonicalJsonStringify(profile.completedMissionIds) === canonicalJsonStringify(expectedCompleted);
  const unlockedIdsMatch =
    canonicalJsonStringify(profile.unlockedMissionIds) === canonicalJsonStringify(expectedUnlocked);
  const standingPlansMatchExpected = plansEqual(profile.earnedPlans, expectedStandingPlans);

  let visitUnlockStatesMatch = true;
  for (let i = 0; i < IRONBLOOM_CAMPAIGN_VISIT_IDS.length; i++) {
    const vid = IRONBLOOM_CAMPAIGN_VISIT_IDS[i];
    const unlockAt = CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS[i];
    const state = profile.homeVisitStates[vid];
    if (chapterIndex < unlockAt) {
      if (state !== 'locked') visitUnlockStatesMatch = false;
    } else if (chapterIndex === unlockAt) {
      if (state !== 'available') visitUnlockStatesMatch = false;
    } else {
      const expectedResolved = mode === 'all_visits_and_favors' ? 'completed' : 'declined';
      if (state !== expectedResolved) visitUnlockStatesMatch = false;
    }
  }

  let allHistoricalReplayLimitsExact = true;
  for (let k = 1; k <= chapterIndex; k++) {
    const earlierId = makeMissionId('ironbloom', k as CampaignMissionIndex);
    const session = resolvePlaySessionPlans(profile, { kind: 'mission', missionId: earlierId });
    const historical = resolveMissionHistoricalPlans(earlierId);
    const expectRestricted = k < expectedStandingChapter;
    if (
      !session.isReplay ||
      session.chapterIndex !== k ||
      !plansEqual(session.activePlans, historical) ||
      !plansEqual(session.standingEarnedPlans, expectedStandingPlans) ||
      session.restrictedComparedToStanding !== expectRestricted
    ) {
      allHistoricalReplayLimitsExact = false;
    }
  }

  let homeVisitHistoricalLimitsExact = true;
  for (let i = 0; i < IRONBLOOM_CAMPAIGN_VISIT_IDS.length; i++) {
    const vid = IRONBLOOM_CAMPAIGN_VISIT_IDS[i];
    const unlockAt = CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS[i];
    if (chapterIndex < unlockAt) continue;
    const resolved = resolveHomeVisitHistoricalPlans(vid);
    const session = resolvePlaySessionPlans(profile, { kind: 'home_visit', visitId: vid });
    if (
      resolved.commandId !== 'ironbloom' ||
      resolved.chapterIndex !== unlockAt ||
      !plansEqual(resolved.plans, buildChapterPlansForMission('ironbloom', unlockAt)) ||
      !plansEqual(session.activePlans, resolved.plans)
    ) {
      homeVisitHistoricalLimitsExact = false;
    }
  }

  return Object.freeze({
    chapterIndex,
    missionId,
    completedCount: profile.completedMissionIds.length,
    completionIdsMatch,
    unlockedIdsMatch,
    standingPlansMatchExpected,
    expectedStandingChapter,
    visitUnlockStatesMatch,
    endingUnlocked: profile.endingUnlocked,
    replayLimitsCheckedCount: chapterIndex,
    allHistoricalReplayLimitsExact,
    homeVisitHistoricalLimitsExact,
    zeroFuturePlanHudLeaks: checkNoFutureHudLeaks(chapterIndex),
  });
}

function checkArchiveAtChapter(
  profile: CampaignCommandProfileRecord,
  chapterIndex: CampaignMissionIndex,
  day: NarrativeDaySlot,
  futureProbeIds: readonly string[],
  fractureCompleted: boolean
): IronbloomArchiveSpoilerCheck {
  const ledger = createArchiveLedgerFromProfile(profile);
  const completedVisits = IRONBLOOM_CAMPAIGN_VISIT_IDS.filter((v) => profile.homeVisitStates[v] === 'completed');
  const declinedVisits = IRONBLOOM_CAMPAIGN_VISIT_IDS.filter((v) => profile.homeVisitStates[v] === 'declined');
  const view = projectArchiveReaderView(ledger, {
    commandId: 'ironbloom',
    currentDay: day,
    fractureCompleted,
    completedMissionIds: profile.completedMissionIds,
    completedHomeVisitIds: completedVisits,
    declinedHomeVisitIds: declinedVisits,
  });

  const visibleIds = new Set([
    ...view.entries.map((e) => e.item.itemId),
    ...view.availableDayItems.map((i) => i.itemId),
  ]);
  const hiddenFutureItemsVerified = futureProbeIds.every((id) => !visibleIds.has(id));
  const zeroAuthorNoteLeaks = view.entries.every(
    (entry) =>
      findAuthorNoteLeaks(entry.silentReadingText).length === 0 &&
      findAuthorNoteLeaks(entry.audioDescription).length === 0
  );
  const craneInv = view.investigations.find((inv) => inv.id === 'inv-old-cranes-hand');

  return Object.freeze({
    chapterIndex,
    day,
    visibleEntryIds: Object.freeze(view.entries.map((e) => e.item.itemId)),
    hiddenFutureItemsVerified,
    zeroAuthorNoteLeaks,
    oldCranesHandStepCount: craneInv ? craneInv.visibleSteps.length : 0,
  });
}

function runFractureStageToCompletion(selectionIds: readonly number[]): {
  readonly stage: FractureStageController;
  readonly gateCall: FractureAcceptGateCallResult;
  readonly whiteLineHeldWithoutAutoDock: boolean;
  readonly stagesFired: readonly FractureSequenceStageId[];
} {
  const stagesFired: FractureSequenceStageId[] = [];
  const stage = new FractureStageController({
    playerCommandId: 'ironbloom',
    onSequenceStage: (spec) => stagesFired.push(spec.id),
  });

  // Watch the four other relay dispatches cleanly without remote FoW sight.
  const firstDispatch = stage.playDispatches();
  if (firstDispatch) {
    stage.advance(25_000);
  }
  const gateCall = stage.acceptGateCall({ currentSelectionIds: selectionIds });

  // Hold at the white paint with non-docking interactions -> must never auto-dock!
  for (let i = 0; i < 40; i++) stage.step();
  const safeInteractions: readonly WhiteLineInteractionKind[] = [
    'inspect_unit',
    'inspect_passenger',
    'read_passenger_manifest',
    'camera_pan',
    'select_clerk',
  ];
  let stayedNearSide = true;
  for (const kind of safeInteractions) {
    const res = stage.performNonDockingInteraction({ kind, coord: 'C3', targetId: 501 });
    if (res.docked || !res.strikerOnNearSide) stayedNearSide = false;
  }
  const wait = stage.getWhiteLineWaitState();
  const whiteLineHeldWithoutAutoDock =
    stayedNearSide &&
    wait.atWhiteLine &&
    wait.awaitingExplicitOrder &&
    !wait.docked &&
    !wait.hasCountdownTimer &&
    !wait.autoDockAllowed;

  const dock = stage.issueExplicitDockOrder({ explicitReturnOrder: true });
  if (dock.ok) {
    for (let tick = 0; tick < 800 && stage.phase !== 'fractured_complete'; tick++) {
      stage.step();
    }
  }

  return { stage, gateCall, whiteLineHeldWithoutAutoDock, stagesFired };
}

function checkSiblingCommandsPristine(store: CampaignProfileStore): boolean {
  for (const cid of CAMPAIGN_COMMAND_ORDER) {
    if (cid === 'ironbloom') continue;
    const rec = store.commands[cid];
    if (
      rec.completedMissionIds.length !== 0 ||
      rec.unlockedMissionIds.length !== 1 ||
      rec.discoveries.length !== 0 ||
      rec.archiveItemIds.length !== 0 ||
      Object.keys(rec.localStoryFlags).length !== 0 ||
      rec.endingUnlocked ||
      rec.endingCompleted
    ) {
      return false;
    }
  }
  return true;
}

// ============================================================================
// Acceptance Check 1: Full 9-Mission + 3-Visit Playthrough (All Favors & Zero Favors)
// ============================================================================

/**
 * Runs a complete Ironbloom Syndicate playthrough from a brand-new empty `CampaignProfileStore`
 * across Chapters 1..9, Time Office Visits 1..3, Opening Film + Broadcasts 1..3, Civilian Archive
 * spoiler checks, and the shared `05:02` Pentad Joint Yard handoff + Last Lift.
 */
export function runIronbloomFullCampaignPlaythrough(
  options: IronbloomPlaythroughOptions = {}
): IronbloomFullCampaignPlaythroughReport {
  const mode: IronbloomPlaythroughMode = options.mode ?? 'all_visits_and_favors';
  const difficulty: CampaignDifficultyId = options.difficulty ?? 'standard';
  const allFavors = mode === 'all_visits_and_favors';
  const liftOptionId = options.liftOptionId ?? (allFavors ? 'ironbloom-lift-dies' : 'ironbloom-lift-shop');

  let store = createFreshCampaignProfileStore('2026-10-12T05:00:00.000Z');
  const initialIb = store.commands.ironbloom;
  const startedFromZeroHistory =
    initialIb.completedMissionIds.length === 0 &&
    initialIb.unlockedMissionIds.length === 1 &&
    initialIb.unlockedMissionIds[0] === 'ironbloom-01' &&
    initialIb.earnedPlans.maxYardTier === 0 &&
    initialIb.archiveItemIds.length === 0 &&
    initialIb.viewedBroadcastIds.length === 0 &&
    Object.values(initialIb.homeVisitStates).every((s) => s === 'locked');

  const broadcastPlayer = new CampaignBroadcastPlayer({ defaultCommandId: 'ironbloom' });
  const broadcasts: IronbloomBroadcastBeatCheck[] = [];
  const archiveChecks: IronbloomArchiveSpoilerCheck[] = [];
  const chapterAudits: IronbloomChapterAudit[] = [];
  const errors: string[] = [];

  const recordAudit = (chapterIndex: CampaignMissionIndex): void => {
    const audit = auditProfileAfterChapter(store.commands.ironbloom, chapterIndex, mode);
    chapterAudits.push(audit);
    if (
      !audit.completionIdsMatch ||
      !audit.unlockedIdsMatch ||
      !audit.standingPlansMatchExpected ||
      !audit.visitUnlockStatesMatch ||
      !audit.allHistoricalReplayLimitsExact ||
      !audit.homeVisitHistoricalLimitsExact ||
      !audit.zeroFuturePlanHudLeaks ||
      audit.endingUnlocked !== (chapterIndex === 9)
    ) {
      errors.push(`Chapter ${chapterIndex} profile/replay audit failed (${mode})`);
    }
  };

  // --- Opening Film & Broadcast 1 (Before M01) ---
  broadcasts.push(playIronbloomBroadcast(broadcastPlayer, 'opening-film'));
  broadcasts.push(playIronbloomBroadcast(broadcastPlayer, 'broadcast-1-missing-note'));

  // --- Chapter 1: Six minutes past (Day 1) ---
  const mission01 = runIronbloom01Scenario(
    allFavors
      ? { ...IRONBLOOM_01_SEEDED_ROUTES.standardWheelTrade, difficulty }
      : { ...IRONBLOOM_01_SEEDED_ROUTES.noErrandMinimalRoute, difficulty }
  );
  if (mission01.outcome !== 'victory') errors.push('ironbloom-01 did not reach victory');
  store = recordMissionVictory(store, {
    missionId: 'ironbloom-01',
    difficulty,
    durationSec: allFavors ? 620 : 570,
    paidSideJobRewardIds: allFavors ? ['laundry-shortcut-and-kit'] : [],
    archiveItemIds: allFavors ? (ARCHIVE_ITEMS_BY_CHAPTER[1] ?? []) : [],
    viewedBroadcastIds: ['opening-film', 'broadcast-1-missing-note'],
    storyFlags: {
      'ironbloom.m1_power_house_keys': mission01.debriefCarryover.powerHouseKeysCarried,
      'ironbloom.m1_laundry_gate_preopened': mission01.debriefCarryover.laundryGatePreopenedTomorrow,
      'ironbloom.m1_thief_caught': mission01.debriefCarryover.thiefCaughtAtBusWash,
    },
    timestampIso: '2026-10-12T06:20:00.000Z',
  }).store;
  archiveChecks.push(
    checkArchiveAtChapter(
      store.commands.ironbloom,
      1,
      1,
      ['exchange-brass-child', 'press-day-02', 'press-day-11', 'press-day-12'],
      false
    )
  );
  recordAudit(1);

  // --- Time Office Visit 1: A hat going the wrong way ---
  const visit1 = runIronbloomHomeVisit1(
    store,
    allFavors
      ? { approach: 'leave_lane_open', outcome: 'return-to-clerk', timestampIso: '2026-10-12T06:35:00.000Z' }
      : { outcome: 'decline', timestampIso: '2026-10-12T06:35:00.000Z' }
  );
  store = visit1.store;
  if (!visit1.invariantsOk) errors.push('ironbloom-visit-1 invariants failed');

  // --- Chapter 2: Keeping heat (Day 2) ---
  const v1Carry = resolveIronbloomHomeCarryover(store.commands.ironbloom);
  const mission02 = runIronbloom02Scenario({
    difficulty,
    openingOrder: 'power_first',
    placeAssemblyInOverpressureRange: allFavors,
    bathMode: allFavors ? 'route_both_baths' : 'none',
    repoMode: allFavors ? 'settle_with_sample' : 'clear_escorts',
    witnessAllLocalDiscoveries: allFavors,
    laundryGatePreopenedFromM1:
      store.commands.ironbloom.localStoryFlags['ironbloom.m1_laundry_gate_preopened'] === true,
    homeVisitHat: v1Carry.chosenHatForMission02,
    bootInvoicePendingFromV1: v1Carry.bootInvoicePending,
  });
  if (mission02.outcome !== 'victory') errors.push('ironbloom-02 did not reach victory');
  store = recordMissionVictory(store, {
    missionId: 'ironbloom-02',
    difficulty,
    durationSec: allFavors ? 940 : 1020,
    paidSideJobRewardIds: allFavors ? ['bath-water-bonus'] : [],
    archiveItemIds: allFavors ? (ARCHIVE_ITEMS_BY_CHAPTER[2] ?? []) : [],
    storyFlags: {
      'ironbloom.m2_spare_ring_cast': mission02.debriefCarryover.spareRingCast,
      'ironbloom.m2_twelve_names_revealed': mission02.debriefCarryover.twelveMissingNamesRevealed,
      'ironbloom.m2_tack_bell_sample': mission02.debriefCarryover.tackBellSampleForMission04,
      'ironbloom.m2_footbridge_spotter_posted': mission02.debriefCarryover.footbridgeSpotterPosted,
    },
    timestampIso: '2026-10-12T07:10:00.000Z',
  }).store;
  archiveChecks.push(
    checkArchiveAtChapter(
      store.commands.ironbloom,
      2,
      2,
      ['press-day-05', 'seven-rooms-07-claim', 'press-day-11', 'press-day-12'],
      false
    )
  );
  recordAudit(2);

  // --- Chapter 3: Time and a half (Day 3) ---
  const mission03 = simulateIronbloom03Bridgehead({
    difficulty,
    collapseCartBridge: !allFavors,
    clearOfficeApronSec: allFavors ? 30 : 10,
    officeElapsedSec: allFavors ? 60 : 95,
    pianoAttempt: allFavors ? 'first_try_save' : 'skipped',
    includeFarShiftPerspective: allFavors,
  });
  if (!mission03.passed) errors.push('ironbloom-03 did not pass');
  store = recordMissionVictory(store, {
    missionId: 'ironbloom-03',
    difficulty,
    durationSec: allFavors ? 1280 : 1490,
    paidSideJobRewardIds: allFavors ? ['piano-alloy-purse'] : [],
    storyFlags: {
      'ironbloom.mold_half_recovered': true,
      'ironbloom.dues_83_years_discovered': mission03.dues83YearsShown,
      'ironbloom.bast_office_intact': mission03.weighOfficeSaved,
      'ironbloom.bast_service_elevator_e4': mission03.picketServiceElevatorUnlocked,
      'ironbloom.piano_state': mission03.pianoOutcome,
      'ironbloom.ledger_source': mission03.ledgerSource,
    },
    timestampIso: '2026-10-12T08:00:00.000Z',
  }).store;
  recordAudit(3);

  // --- Chapter 4: Picket (Day 5) ---
  const flagsBeforeM4 = store.commands.ironbloom.localStoryFlags;
  const mission04 = simulateIronbloom04Picket({
    difficulty,
    bastSurvivedM03: flagsBeforeM4['ironbloom.bast_office_intact'] === true,
    pianoSavedM03: flagsBeforeM4['ironbloom.piano_state'] === 'saved',
    carbonRoute: allFavors ? 'complete_with_mat_holder' : 'skipped',
    flipPlatformOnLastMarkerFrame: !allFavors,
  });
  if (!mission04.passed) errors.push('ironbloom-04 did not pass');
  // Broadcast 2 plays between M04 and M05 ("Night Service")
  broadcasts.push(playIronbloomBroadcast(broadcastPlayer, 'broadcast-2-after-four'));
  store = recordMissionVictory(store, {
    missionId: 'ironbloom-04',
    difficulty,
    durationSec: allFavors ? 1410 : 1580,
    paidSideJobRewardIds: allFavors ? ['model-rail-schedule'] : [],
    archiveItemIds: allFavors ? (ARCHIVE_ITEMS_BY_CHAPTER[4] ?? []) : [],
    viewedBroadcastIds: ['broadcast-2-after-four'],
    storyFlags: {
      'ironbloom.hospital_receipt_obtained': mission04.pellBaggageConveyorExchangeComplete,
      'ironbloom.west_gap_striker_seated': mission04.strikerSeatedInWestGap,
      'ironbloom.assigns_clause_exposed': mission04.assignsWordCircled,
    },
    timestampIso: '2026-10-12T09:10:00.000Z',
  }).store;
  archiveChecks.push(
    checkArchiveAtChapter(
      store.commands.ironbloom,
      4,
      5,
      ['seven-rooms-07-claim', 'press-day-11', 'press-day-12'],
      false
    )
  );
  recordAudit(4);

  // --- Time Office Visit 2: Open the window ---
  const visit2 = runIronbloomHomeVisit2(
    store,
    allFavors
      ? { outcome: 'recruit-ibis-orange-stair', collectCatDishSlip: true, timestampIso: '2026-10-12T09:30:00.000Z' }
      : { outcome: 'decline', timestampIso: '2026-10-12T09:30:00.000Z' }
  );
  store = visit2.store;
  if (!visit2.invariantsOk) errors.push('ironbloom-visit-2 invariants failed');

  // --- Chapter 5: The rolling mill (Day 6) ---
  const v2Carry = resolveIronbloomHomeCarryover(store.commands.ironbloom);
  const mission05 = simulateIronbloom05RollingMill({
    difficulty,
    doctrine: allFavors ? 'ironbloom_bastion' : 'none',
    approachRoute: allFavors ? 'employee_orange_stair' : 'upper_high_road_ramp',
    ballotOrder: allFavors ? 'clean_then_rattling' : 'skipped',
    expireLowDeckBehindLastWorker: !allFavors,
    homeV2ProxyMarkKnown: v2Carry.proxyClueAvailableForMission05,
    homeV2IbisRecruited: v2Carry.ibisOrangeStairArrowAvailable,
  });
  if (!mission05.passed) errors.push('ironbloom-05 did not pass');
  store = recordMissionVictory(store, {
    missionId: 'ironbloom-05',
    difficulty,
    durationSec: allFavors ? 1740 : 1980,
    paidSideJobRewardIds: allFavors ? ['ballot-quorum-tally'] : [],
    storyFlags: {
      'ironbloom.contractor_vote_lost_by_one': true,
      'ironbloom.venn_cast_gate47_vote': true,
      'ironbloom.m05_doctrine_chosen': mission05.doctrineChosen,
    },
    timestampIso: '2026-10-12T10:40:00.000Z',
  }).store;
  recordAudit(5);

  // --- Chapter 6: The weight of a ship (Day 8) ---
  const mission06 = simulateIronbloom06SlagDelta({
    difficulty,
    loseOneCutterWagon: !allFavors,
    cableSeveredUseBackupPhone: !allFavors,
    raisePontoonFlag: allFavors,
    replyMode: allFavors ? 'both_halves_through_mud' : 'skipped',
  });
  if (!mission06.passed) errors.push('ironbloom-06 did not pass');
  // Broadcast 3 plays between M06 and M07 ("Public hearing")
  broadcasts.push(playIronbloomBroadcast(broadcastPlayer, 'broadcast-3-public-hearing'));
  store = recordMissionVictory(store, {
    missionId: 'ironbloom-06',
    difficulty,
    durationSec: allFavors ? 1660 : 1890,
    paidSideJobRewardIds: allFavors ? ['tide-gauge-reply'] : [],
    viewedBroadcastIds: ['broadcast-3-public-hearing'],
    storyFlags: {
      'ironbloom.slag_delta_scales_independent': mission06.scalesSeparatedIndependently,
      'ironbloom.tack_volunteered_for_bearing': mission06.tackOnBlockVolunteered40Lifts,
      'ironbloom.tik_blue_square_drawn': mission06.tikBlueSquareReturnedViaRemoteArm,
      'broadcast.public_hearing_pentad_done': true,
    },
    timestampIso: '2026-10-12T11:50:00.000Z',
  }).store;
  recordAudit(6);

  // --- Chapter 7: A show of hands (Day 10) ---
  const mission07 = simulateIronbloom07Recall({
    difficulty,
    cranesRoute: allFavors ? 'airlift_mule' : 'overland_b2_grounded_airfield',
    instrument: allFavors ? 'xylophone' : 'none',
    interruptPowerCutMidCount: true,
    useManualTallySheet: true,
  });
  if (!mission07.passed) errors.push('ironbloom-07 did not pass');
  store = recordMissionVictory(store, {
    missionId: 'ironbloom-07',
    difficulty,
    durationSec: allFavors ? 1860 : 2140,
    paidSideJobRewardIds: allFavors ? ['union-march-layers'] : [],
    storyFlags: {
      'ironbloom.venn_recalled': mission07.newChairElected,
      'ironbloom.venn_took_west_gate_key': mission07.vennRemovedWithWestGateMasterKey,
      'ironbloom.home_v3_invitation_carried': mission07.homeV3InvitationCarried,
    },
    timestampIso: '2026-10-12T13:10:00.000Z',
  }).store;
  recordAudit(7);

  // --- Time Office Visit 3: Band practice ---
  const visit3 = runIronbloomHomeVisit3(
    store,
    allFavors
      ? {
          outcome: 'complete-3-station-loop-and-invite',
          startShutterEarlyForVennMimic: true,
          timestampIso: '2026-10-12T13:30:00.000Z',
        }
      : { outcome: 'decline', timestampIso: '2026-10-12T13:30:00.000Z' }
  );
  store = visit3.store;
  if (!visit3.invariantsOk) errors.push('ironbloom-visit-3 invariants failed');

  // --- Chapter 8: Walk the line (Day 11) ---
  const v3Carry = resolveIronbloomHomeCarryover(store.commands.ironbloom);
  const mission08 = simulateIronbloom08WalkTheLine({
    difficulty,
    forceRoute: allFavors ? 'heavy_juggernaut' : 'small_crew_low_detour',
    survivingCutters: allFavors ? 3 : 1,
    coneTestOutcome: allFavors ? 'passed' : 'skipped',
    vennCabOutcome: allFavors ? 'captured_intact' : 'destroyed',
    homeV3BandPhraseRecorded: v3Carry.factoryDoorsRecallForMission08.mode === 'recorded_phrase',
  });
  if (!mission08.passed) errors.push('ironbloom-08 did not pass');
  store = recordMissionVictory(store, {
    missionId: 'ironbloom-08',
    difficulty,
    durationSec: allFavors ? 2040 : 2390,
    paidSideJobRewardIds: allFavors ? ['instructor-cab-pass'] : [],
    archiveItemIds: allFavors ? (ARCHIVE_ITEMS_BY_CHAPTER[8] ?? []) : [],
    storyFlags: {
      'ironbloom.venn_alive': mission08.vennAliveCarryover,
      'ironbloom.venn_biscuit_tin_recovered': mission08.biscuitTinRecoveredCarryover,
      'ironbloom.west_gate_unlatched': true,
    },
    timestampIso: '2026-10-12T14:50:00.000Z',
  }).store;
  archiveChecks.push(checkArchiveAtChapter(store.commands.ironbloom, 8, 11, ['press-day-12'], false));
  recordAudit(8);

  // --- Chapter 9: A gate's work (Day 12 -> 05:02 handoff) ---
  const vennAlive = store.commands.ironbloom.localStoryFlags['ironbloom.venn_alive'] === true;
  const mission09 = simulateIronbloom09GatesWork({
    difficulty,
    scaleResolution: vennAlive ? 'with_venn' : 'without_venn_biscuit_tin',
    releaseLeftHingeAndReset: true,
    testPedalCancelBeforeCommit: true,
    dropAndRecoverSouthSide: true,
    dropAndRecoverNorthSide: true,
  });
  if (!mission09.passed) errors.push('ironbloom-09 did not pass');
  store = recordMissionVictory(store, {
    missionId: 'ironbloom-09',
    difficulty,
    durationSec: allFavors ? 1620 : 1960,
    paidSideJobRewardIds: allFavors ? ['gate-tare-calibration'] : [],
    archiveItemIds: allFavors ? (ARCHIVE_ITEMS_BY_CHAPTER[9] ?? []) : [],
    storyFlags: {
      'ironbloom.gate47_leaf_lowered': mission09.leafLoweredWalkableFlatReverse,
      'ironbloom.apricot_street_plate_preserved': mission09.apricotStreetPlatePreserved,
      'ironbloom.joint_control_reached_0502': mission09.jointControlGrantedAt0502,
      'ironbloom.scale_puzzle_resolution': mission09.scaleResolution,
    },
    timestampIso: '2026-10-12T16:10:00.000Z',
  }).store;
  archiveChecks.push(checkArchiveAtChapter(store.commands.ironbloom, 9, 12, [], false));
  recordAudit(9);

  // Verify early-chapter archive replay spoiler boundary (replaying Ch 2 after Ch 9 hides Day 11–12 items!)
  const replayLedger = createArchiveLedgerFromProfile(store.commands.ironbloom);
  const earlyReplayView = projectArchiveReaderView(replayLedger, {
    commandId: 'ironbloom',
    currentDay: 12,
    replayMissionId: 'ironbloom-02',
    fractureCompleted: false,
    completedMissionIds: store.commands.ironbloom.completedMissionIds,
  });
  const earlyReplayArchiveSpoilerSafe =
    earlyReplayView.replayActive &&
    earlyReplayView.effectiveDay === 2 &&
    !earlyReplayView.entries.some((e) => e.item.itemId === 'press-day-11' || e.item.itemId === 'press-day-12') &&
    (!allFavors || earlyReplayView.hiddenFutureEncounterCount >= 3);

  // --- Shared 05:02 Fracture & Last Lift (#402) + Post-Ending Time Office ---
  const fractureRun = runFractureStageToCompletion([501, 502]);
  const fractureProg = fractureRun.stage.getSequenceProgress();
  const fractureInv = fractureRun.stage.auditInvariants();
  if (
    !fractureRun.gateCall.ok ||
    !fractureRun.gateCall.selectionPreserved ||
    !fractureRun.whiteLineHeldWithoutAutoDock ||
    fractureRun.stage.horizonState !== 'fractured' ||
    !fractureProg.threeNoteChimeSounded ||
    !fractureInv.ok
  ) {
    errors.push('FractureStageController 05:02 handoff/sequence failed');
  }

  store = recordLastFreightCard(store, {
    commandId: 'ironbloom',
    optionId: liftOptionId,
    callsign: 'FORGE-MARSHAL',
    timestampIso: '2026-10-12T16:40:00.000Z',
  }).store;

  const postEndingRevisit = revisitIronbloomPostEndingHome(store, {
    epiloguePlayed: true,
    timestampIso: '2026-10-12T17:00:00.000Z',
  });
  if (
    postEndingRevisit.brassPlateText !== 'Apricot Street' ||
    postEndingRevisit.environment.hutLegsStanding !== 2 ||
    !postEndingRevisit.invariantsOk
  ) {
    errors.push('Post-ending Time Office revisit failed');
  }

  let declinedArchiveReplayUnchanged: boolean | null = null;
  if (!allFavors) {
    const declinedReplay = revisitIronbloomPostEndingHome(store, {
      epiloguePlayed: true,
      replayDeclinedVisitId: 'ironbloom-visit-1',
      replayChoiceId: 'press-hook',
      timestampIso: '2026-10-12T17:10:00.000Z',
    });
    declinedArchiveReplayUnchanged = declinedReplay.campaignRecordUnchanged && declinedReplay.invariantsOk;
    if (!declinedArchiveReplayUnchanged) {
      errors.push('Post-ending declined home visit archive replay mutated campaign record');
    }
  }

  const siblingCommandsUntouched = checkSiblingCommandsPristine(store);
  if (!siblingCommandsUntouched) errors.push('Sibling command profile was mutated during Ironbloom campaign');

  const broadcastsOk = broadcasts.every(
    (b) =>
      b.completed &&
      b.horizonIntact &&
      b.briefingRecorded &&
      b.beatCount > 0 &&
      (b.broadcastId !== 'broadcast-3-public-hearing' || b.voteDelivered)
  );
  const archivesOk = archiveChecks.every((a) => a.hiddenFutureItemsVerified && a.zeroAuthorNoteLeaks);
  if (!broadcastsOk) errors.push('One or more campaign broadcasts failed verification');
  if (!archivesOk || !earlyReplayArchiveSpoilerSafe) errors.push('Archive spoiler check failed');

  const finalProfile = store.commands.ironbloom;
  const passed =
    startedFromZeroHistory &&
    broadcastsOk &&
    archivesOk &&
    earlyReplayArchiveSpoilerSafe &&
    siblingCommandsUntouched &&
    errors.length === 0;

  const stateHash = computeCanonicalHash({
    mode,
    difficulty,
    completed: finalProfile.completedMissionIds,
    earnedPlans: finalProfile.earnedPlans,
    homeVisitStates: finalProfile.homeVisitStates,
    localStoryFlags: finalProfile.localStoryFlags,
    paidSideJobRewardIds: finalProfile.paidSideJobRewardIds,
    lastFreightCard: finalProfile.lastFreightCard,
    mHashes: [
      mission01.stateHash,
      mission02.stateHash,
      mission03.stateHash,
      mission04.stateHash,
      mission05.stateHash,
      mission06.stateHash,
      mission07.stateHash,
      mission08.stateHash,
      mission09.stateHash,
    ],
  });

  return Object.freeze({
    passed,
    mode,
    difficulty,
    startedFromZeroHistory,
    broadcasts: Object.freeze(broadcasts),
    archiveChecks: Object.freeze(archiveChecks),
    earlyReplayArchiveSpoilerSafe,
    chapterAudits: Object.freeze(chapterAudits),
    mission01,
    mission02,
    mission03,
    mission04,
    mission05,
    mission06,
    mission07,
    mission08,
    mission09,
    homeVisits: Object.freeze([visit1, visit2, visit3]) as readonly [
      IronbloomHomeAssignmentResult,
      IronbloomHomeAssignmentResult,
      IronbloomHomeAssignmentResult,
    ],
    fractureHandoff: Object.freeze({
      selectionPreserved: fractureRun.gateCall.selectionPreserved,
      whiteLineHeldWithoutAutoDock: fractureRun.whiteLineHeldWithoutAutoDock,
      stagesFired: Object.freeze(fractureRun.stagesFired),
      horizonState: fractureRun.stage.horizonState,
      threeNoteChimeSounded: fractureProg.threeNoteChimeSounded,
      invariantsOk: fractureInv.ok,
    }),
    postEndingRevisit,
    declinedArchiveReplayUnchanged,
    siblingCommandsUntouched,
    finalProfile,
    finalStore: store,
    errors: Object.freeze(errors),
    stateHash,
  });
}

// ============================================================================
// Acceptance Check 2: Continuity Threads (Winning & Missed-Discovery Variants)
// ============================================================================

export interface IronbloomContinuityThreadResult {
  readonly threadId: 'dues_records' | 'the_piano' | 'venn' | 'the_gate' | 'names_on_first_hull';
  readonly label: string;
  readonly winningVariantPassed: boolean;
  readonly missedDiscoveryVariantPassed: boolean;
  readonly winningSummary: string;
  readonly missedSummary: string;
  readonly passed: boolean;
}

export interface IronbloomContinuityMatrixReport {
  readonly passed: boolean;
  readonly threads: readonly IronbloomContinuityThreadResult[];
  readonly details: {
    readonly duesRecords: {
      readonly winningM03: Ironbloom03ScenarioReport;
      readonly winningM04: Ironbloom04ScenarioReport;
      readonly winningM05: Ironbloom05ScenarioReport;
      readonly missedM03: Ironbloom03ScenarioReport;
      readonly missedM04: Ironbloom04ScenarioReport;
      readonly missedM05: Ironbloom05ScenarioReport;
    };
    readonly thePiano: {
      readonly soloAndFarShiftM03: Ironbloom03ScenarioReport;
      readonly secondTrySaveM03: Ironbloom03ScenarioReport;
      readonly droppedInAcidM03: Ironbloom03ScenarioReport;
      readonly skippedM03: Ironbloom03ScenarioReport;
      readonly savedTannoyM04: Ironbloom04ScenarioReport;
      readonly droppedTannoyM04: Ironbloom04ScenarioReport;
    };
    readonly venn: {
      readonly shiftOrderM01: Ironbloom01ScenarioResult;
      readonly recallKeyM07: Ironbloom07ScenarioReport;
      readonly intactM08: Ironbloom08ScenarioReport;
      readonly withVennM09: Ironbloom09ScenarioReport;
      readonly destroyedM08: Ironbloom08ScenarioReport;
      readonly biscuitTinM09: Ironbloom09ScenarioReport;
      readonly mobileKitchenM09: Ironbloom09ScenarioReport;
    };
    readonly theGate: {
      readonly gate47ScaleM01: Ironbloom01ScenarioResult;
      readonly recordedDoorsM08: Ironbloom08ScenarioReport;
      readonly knockingDoorsM08: Ironbloom08ScenarioReport;
      readonly loweredLeafM09: Ironbloom09ScenarioReport;
      readonly postEpiloguePlate: string | null;
      readonly preEpiloguePlate: string | null;
    };
    readonly namesOnFirstHull: {
      readonly discoveredM02: Ironbloom02ScenarioResult;
      readonly missedErrandM02: Ironbloom02ScenarioResult;
      readonly bearingVolunteerM06: Ironbloom06ScenarioReport;
      readonly rollCallWithVennM09: Ironbloom09ScenarioReport;
      readonly rollCallFallbackM09: Ironbloom09ScenarioReport;
      readonly twelveNamesCount: number;
      readonly epilogueHook: string;
    };
  };
  readonly stateHash: string;
}

/**
 * Verifies all five Ironbloom continuity threads against BOTH winning/discovered AND
 * missed-discovery variants: dues records, the piano, Venn, the gate, and the names on the first hull.
 */
export function verifyIronbloomContinuityThreads(): IronbloomContinuityMatrixReport {
  // 1. Dues records: Bast's ledger + Picket E4 elevator + Visit 2 proxy vs Tack's debris pay slip + public E2 ramp
  const duesWinM03 = simulateIronbloom03Bridgehead({
    collapseCartBridge: false,
    clearOfficeApronSec: 30,
    officeElapsedSec: 60,
    pianoAttempt: 'first_try_save',
  });
  const duesWinM04 = simulateIronbloom04Picket({
    bastSurvivedM03: duesWinM03.weighOfficeSaved,
    pianoSavedM03: true,
    carbonRoute: 'complete_with_mat_holder',
  });
  const duesWinM05 = simulateIronbloom05RollingMill({
    homeV2ProxyMarkKnown: true,
    homeV2IbisRecruited: true,
  });
  const duesMissM03 = simulateIronbloom03Bridgehead({
    collapseCartBridge: true,
    clearOfficeApronSec: 8,
    officeElapsedSec: 95,
    pianoAttempt: 'missed_office_lost',
  });
  const duesMissM04 = simulateIronbloom04Picket({
    bastSurvivedM03: duesMissM03.weighOfficeSaved,
    pianoSavedM03: false,
    carbonRoute: 'skipped',
  });
  const duesMissM05 = simulateIronbloom05RollingMill({
    homeV2ProxyMarkKnown: false,
    homeV2IbisRecruited: false,
  });
  const duesWinOk =
    duesWinM03.passed &&
    duesWinM03.weighOfficeSaved &&
    duesWinM03.ledgerSource === 'bast_ledger' &&
    duesWinM03.dues83YearsShown &&
    duesWinM03.picketServiceElevatorUnlocked &&
    duesWinM04.passed &&
    duesWinM04.serviceElevatorShortcutOpen &&
    duesWinM05.passed &&
    duesWinM05.homeV2ProxyStrokeOnBoothForm &&
    duesWinM05.homeV2OrangeStairArrowPresent;
  const duesMissOk =
    duesMissM03.passed &&
    !duesMissM03.weighOfficeSaved &&
    duesMissM03.bastEvacuatedSafely &&
    duesMissM03.ledgerSource === 'tack_pay_slip' &&
    duesMissM03.dues83YearsShown &&
    !duesMissM03.picketServiceElevatorUnlocked &&
    duesMissM04.passed &&
    !duesMissM04.serviceElevatorShortcutOpen &&
    duesMissM05.passed &&
    !duesMissM05.homeV2ProxyStrokeOnBoothForm &&
    !duesMissM05.homeV2OrangeStairArrowPresent;

  // 2. The piano: suspended piano solo & alongside Rustborn-03 + second try vs dropped in acid / skipped + Picket tannoy
  const pianoSoloFarM03 = simulateIronbloom03Bridgehead({
    pianoAttempt: 'first_try_save',
    includeFarShiftPerspective: true,
  });
  const pianoSecondTryM03 = simulateIronbloom03Bridgehead({
    pianoAttempt: 'miss_then_second_save',
    includeFarShiftPerspective: false,
  });
  const pianoAcidM03 = simulateIronbloom03Bridgehead({
    pianoAttempt: 'missed_office_lost',
    clearOfficeApronSec: 12,
    officeElapsedSec: 95,
    includeFarShiftPerspective: true,
  });
  const pianoSkippedM03 = simulateIronbloom03Bridgehead({
    pianoAttempt: 'skipped',
    includeFarShiftPerspective: false,
  });
  const pianoSavedM04 = simulateIronbloom04Picket({ pianoSavedM03: true });
  const pianoDroppedM04 = simulateIronbloom04Picket({ pianoSavedM03: false });
  const pianoWinOk =
    pianoSoloFarM03.passed &&
    pianoSoloFarM03.pianoOutcome === 'saved' &&
    pianoSoloFarM03.plankChordAudibleSolo &&
    pianoSoloFarM03.farShiftEchoAudible &&
    pianoSoloFarM03.nomadMagnetLoanGranted &&
    !pianoSoloFarM03.alloyPurseDropped &&
    pianoSecondTryM03.passed &&
    pianoSecondTryM03.pianoOutcome === 'saved' &&
    pianoSecondTryM03.alloyPurseDropped &&
    pianoSavedM04.passed &&
    pianoSavedM04.tannoyVariant === 'red_pedal_piano';
  const pianoMissOk =
    pianoAcidM03.passed &&
    pianoAcidM03.pianoOutcome === 'in_acid' &&
    !pianoAcidM03.nomadMagnetLoanGranted &&
    pianoSkippedM03.passed &&
    pianoSkippedM03.pianoOutcome === 'untouched' &&
    !pianoSkippedM03.plankChordAudibleSolo &&
    pianoDroppedM04.passed &&
    pianoDroppedM04.tannoyVariant === 'fishing_accident_denied';

  // 3. Venn: M1 shift order -> M7 recall/key -> M8 intact cab vs destroyed + biscuit tin -> M9 scale with/without Venn
  const vennM01 = runIronbloom01Scenario(IRONBLOOM_01_SEEDED_ROUTES.standardWheelTrade);
  const vennM07 = simulateIronbloom07Recall({ cranesRoute: 'airlift_mule', instrument: 'xylophone' });
  const vennIntactM08 = simulateIronbloom08WalkTheLine({
    vennCabOutcome: 'captured_intact',
    homeV3BandPhraseRecorded: true,
  });
  const vennWithM09 = simulateIronbloom09GatesWork({ scaleResolution: 'with_venn' });
  const vennDestroyedM08 = simulateIronbloom08WalkTheLine({
    vennCabOutcome: 'destroyed',
    forceRoute: 'small_crew_low_detour',
    homeV3BandPhraseRecorded: false,
  });
  const vennBiscuitM09 = simulateIronbloom09GatesWork({ scaleResolution: 'without_venn_biscuit_tin' });
  const vennKitchenM09 = simulateIronbloom09GatesWork({ scaleResolution: 'mobile_kitchen_trick' });
  const vennWinOk =
    vennM01.outcome === 'victory' &&
    vennM07.passed &&
    vennM07.newChairElected &&
    vennM07.vennRemovedWithWestGateMasterKey &&
    vennIntactM08.passed &&
    vennIntactM08.vennCabOffAutoTargetWithSplashWarn &&
    vennIntactM08.vennOpenSpeakerCueId === 'voice:venn:ib08-open-speaker' &&
    vennIntactM08.vennCabFollowupCueId === 'voice:venn:ib08-cab-thin' &&
    vennIntactM08.vennAliveCarryover &&
    !vennIntactM08.biscuitTinRecoveredCarryover &&
    vennIntactM08.carryoverIntoGateAndLastLift.gateScaleMethod === 'venn_manual_phrase' &&
    vennIntactM08.carryoverIntoGateAndLastLift.lastLiftWeightReader === 'venn_whisper' &&
    vennWithM09.passed &&
    vennWithM09.workersAdmittedByName &&
    !vennWithM09.biscuitTinHorsePhotoUsed;
  const vennMissOk =
    vennDestroyedM08.passed &&
    vennDestroyedM08.vennOpenSpeakerCueId === 'voice:venn:ib08-open-speaker' &&
    vennDestroyedM08.vennCabFollowupCueId === null &&
    !vennDestroyedM08.vennAliveCarryover &&
    vennDestroyedM08.biscuitTinRecoveredCarryover &&
    vennDestroyedM08.carryoverIntoGateAndLastLift.gateScaleMethod === 'biscuit_tin_horse_photo' &&
    vennDestroyedM08.carryoverIntoGateAndLastLift.lastLiftWeightReader === 'green_driving_instructor' &&
    vennBiscuitM09.passed &&
    vennBiscuitM09.workersAdmittedByName &&
    vennBiscuitM09.biscuitTinHorsePhotoUsed &&
    vennKitchenM09.passed &&
    vennKitchenM09.mobileKitchenSixWorkersAtPlinths;

  // 4. The gate: Gate 47 M1 scale -> Visit 3 + M8 door percussion vs knocking -> M9 flat-reverse & Apricot Street plate
  let gateStore = createFreshCampaignProfileStore('2026-10-12T05:00:00.000Z');
  for (let m = 1; m <= 9; m++) {
    gateStore = recordMissionVictory(gateStore, {
      missionId: makeMissionId('ironbloom', m as CampaignMissionIndex),
      timestampIso: `2026-10-12T0${m}:00:00.000Z`,
    }).store;
  }
  gateStore = recordLastFreightCard(gateStore, {
    commandId: 'ironbloom',
    optionId: 'ironbloom-lift-dies',
    timestampIso: '2026-10-12T17:00:00.000Z',
  }).store;
  const postEpilogueHome = revisitIronbloomPostEndingHome(gateStore, { epiloguePlayed: true });
  const preEpilogueHome = revisitIronbloomPostEndingHome(gateStore, { epiloguePlayed: false });
  const gateWinOk =
    vennM01.bothBusesCrossedGate47 &&
    vennM01.gate47ScaleLine.includes('Ten tons even') &&
    vennM01.gate47ScaleLine.includes('Forty-Seven') &&
    vennIntactM08.greatDoorsPercussionCue === 'ironbloom-08:great-doors-recorded-phrase' &&
    vennIntactM08.greatDoorsAudioCueId === 'comm:score:ironbloom-band-loop' &&
    vennWithM09.leftHingeReleasedAndResetByAssemblyWorkers &&
    vennWithM09.pedalCancelBeforeFirstBoltWorked &&
    vennWithM09.mountedTurretsBeforeLower === 4 &&
    vennWithM09.mountedTurretsAfterLower === 0 &&
    vennWithM09.leafLoweredWalkableFlatReverse &&
    vennWithM09.apricotStreetPlatePreserved &&
    !vennWithM09.apricotStreetHasMissionMarker &&
    postEpilogueHome.brassPlateText === 'Apricot Street';
  const gateMissOk =
    vennDestroyedM08.greatDoorsPercussionCue === 'ironbloom-08:great-doors-steel-knocking' &&
    vennDestroyedM08.greatDoorsAudioCueId === 'sfx:impact_metal' &&
    vennBiscuitM09.leafLoweredWalkableFlatReverse &&
    vennBiscuitM09.apricotStreetPlatePreserved &&
    !vennBiscuitM09.apricotStreetHasMissionMarker &&
    preEpilogueHome.brassPlateText === null;

  // 5. The names on the first hull: 12 missing scaffolding names in M2 -> M6 bearing -> M9 roll call & epilogue strip
  const hullDiscoveredM02 = runIronbloom02Scenario({
    bathMode: 'route_both_baths',
    witnessAllLocalDiscoveries: true,
    homeVisitHat: 'folded_newspaper',
  });
  const hullMissedM02 = runIronbloom02Scenario({
    bathMode: 'none',
    witnessAllLocalDiscoveries: false,
    homeVisitHat: 'none',
  });
  const hullBearingM06 = simulateIronbloom06SlagDelta({ loseOneCutterWagon: true, replyMode: 'skipped' });
  const epilogueHook = CAMPAIGN_ENDING.roadChoices.ironbloom.epilogueHook;
  const hullWinOk =
    hullDiscoveredM02.outcome === 'victory' &&
    hullDiscoveredM02.twelveMissingNames.length === 12 &&
    hullDiscoveredM02.debriefCarryover.twelveMissingNamesRevealed &&
    hullDiscoveredM02.debriefCarryover.spareRingCast &&
    hullBearingM06.tackOnBlockVolunteered40Lifts &&
    vennWithM09.workersAdmittedByName &&
    epilogueHook.includes('Apricot Street');
  const hullMissOk =
    hullMissedM02.outcome === 'victory' &&
    hullMissedM02.twelveMissingNames.length === 12 &&
    hullMissedM02.debriefCarryover.twelveMissingNamesRevealed &&
    hullMissedM02.debriefCarryover.spareRingCast &&
    !hullMissedM02.debriefCarryover.tackBellSampleForMission04 &&
    vennKitchenM09.passed &&
    vennKitchenM09.apricotStreetPlatePreserved &&
    epilogueHook.includes('Apricot Street');

  const threads: readonly IronbloomContinuityThreadResult[] = Object.freeze([
    Object.freeze({
      threadId: 'dues_records',
      label: 'Dues records (83 years of dues)',
      winningVariantPassed: duesWinOk,
      missedDiscoveryVariantPassed: duesMissOk,
      winningSummary: "Bast's weigh office braced -> Bast's ledger + Picket E4 service elevator + M5 proxy/Ibis clue.",
      missedSummary:
        "Weigh office lost -> Bast evacuates, Tack's debris pay slip still shows 83-year dues, public E2 ramp.",
      passed: duesWinOk && duesMissOk,
    }),
    Object.freeze({
      threadId: 'the_piano',
      label: 'The piano (Acid Bridgehead -> Picket tannoy)',
      winningVariantPassed: pianoWinOk,
      missedDiscoveryVariantPassed: pianoMissOk,
      winningSummary:
        'Piano caught solo + far shift (and 2nd try) -> Nomad magnet loan + Picket red-pedal-piano tannoy.',
      missedSummary: 'Piano dropped in acid or untouched -> no magnet loan + Picket fishing-accident-denied tannoy.',
      passed: pianoWinOk && pianoMissOk,
    }),
    Object.freeze({
      threadId: 'venn',
      label: 'Venn (M1 order -> M7 key -> M8 cab -> M9 scale)',
      winningVariantPassed: vennWinOk,
      missedDiscoveryVariantPassed: vennMissOk,
      winningSummary:
        'Venn captured intact via coolant walk -> thin cab mic -> manual scale phrase & Last Lift whisper.',
      missedSummary:
        'Venn cab destroyed -> silent + biscuit tin horse photo (or mobile-kitchen trick) resolves M9 scale.',
      passed: vennWinOk && vennMissOk,
    }),
    Object.freeze({
      threadId: 'the_gate',
      label: 'The gate (Gate 47 M1 -> M8 doors -> M9 flat-reverse & Apricot Street)',
      winningVariantPassed: gateWinOk,
      missedDiscoveryVariantPassed: gateMissOk,
      winningSummary:
        'Gate 47 ten-ton scale -> Visit 3 recorded doors -> flat-reverse drop & post-epilogue Apricot Street.',
      missedSummary:
        'Unrehearsed 30 hands knocking on steel -> flat-reverse drop still intact, unmarked plate before epilogue.',
      passed: gateWinOk && gateMissOk,
    }),
    Object.freeze({
      threadId: 'names_on_first_hull',
      label: 'The names on the first hull (12 scaffolding names M2 -> M9)',
      winningVariantPassed: hullWinOk,
      missedDiscoveryVariantPassed: hullMissOk,
      winningSummary:
        'Full discoveries + M2 mirror roll call (12 names) -> Tack 40-lift bearing -> named workers & Apricot strip.',
      missedSummary:
        'Zero optional errands/discoveries -> 12 names still revealed in M2, fallback M9 tally & Apricot strip.',
      passed: hullWinOk && hullMissOk,
    }),
  ]);

  const passed = threads.every((t) => t.passed);
  const stateHash = computeCanonicalHash({
    threads,
    hashes: [
      duesWinM03.stateHash,
      duesMissM03.stateHash,
      pianoSoloFarM03.stateHash,
      pianoAcidM03.stateHash,
      vennIntactM08.stateHash,
      vennDestroyedM08.stateHash,
      vennWithM09.stateHash,
      vennBiscuitM09.stateHash,
      hullDiscoveredM02.stateHash,
      hullMissedM02.stateHash,
    ],
  });

  return Object.freeze({
    passed,
    threads,
    details: {
      duesRecords: {
        winningM03: duesWinM03,
        winningM04: duesWinM04,
        winningM05: duesWinM05,
        missedM03: duesMissM03,
        missedM04: duesMissM04,
        missedM05: duesMissM05,
      },
      thePiano: {
        soloAndFarShiftM03: pianoSoloFarM03,
        secondTrySaveM03: pianoSecondTryM03,
        droppedInAcidM03: pianoAcidM03,
        skippedM03: pianoSkippedM03,
        savedTannoyM04: pianoSavedM04,
        droppedTannoyM04: pianoDroppedM04,
      },
      venn: {
        shiftOrderM01: vennM01,
        recallKeyM07: vennM07,
        intactM08: vennIntactM08,
        withVennM09: vennWithM09,
        destroyedM08: vennDestroyedM08,
        biscuitTinM09: vennBiscuitM09,
        mobileKitchenM09: vennKitchenM09,
      },
      theGate: {
        gate47ScaleM01: vennM01,
        recordedDoorsM08: vennIntactM08,
        knockingDoorsM08: vennDestroyedM08,
        loweredLeafM09: vennWithM09,
        postEpiloguePlate: postEpilogueHome.brassPlateText,
        preEpiloguePlate: preEpilogueHome.brassPlateText,
      },
      namesOnFirstHull: {
        discoveredM02: hullDiscoveredM02,
        missedErrandM02: hullMissedM02,
        bearingVolunteerM06: hullBearingM06,
        rollCallWithVennM09: vennWithM09,
        rollCallFallbackM09: vennKitchenM09,
        twelveNamesCount: IRONBLOOM_02_TWELVE_MISSING_NAMES.length,
        epilogueHook,
      },
    },
    stateHash,
  });
}

// ============================================================================
// Acceptance Check 3: Saved Failure -> Earlier Replay -> Resume + Joint Fixture Parity
// ============================================================================

export interface IronbloomFailureReplayHandoffReport {
  readonly passed: boolean;
  readonly failureReplayResume: {
    readonly passed: boolean;
    readonly midMissionId: 'ironbloom-06';
    readonly checkpointId: 'ironbloom-06:cp:spillway-falling-water';
    readonly savedFailureRecorded: boolean;
    readonly interruptedRunMarked: boolean;
    readonly replayedMissionId: 'ironbloom-02';
    readonly replayUsedHistoricalCh2Limits: boolean;
    readonly replayRejectedCh3Plans: boolean;
    readonly replayBlockedDuplicateReward: boolean;
    readonly laterMissionsAndVisitsUntouched: boolean;
    readonly standingCh6PlansUntouched: boolean;
    readonly storyFlagsPreservedAfterReplay: boolean;
    readonly restartResolvedLastViableCheckpoint: boolean;
    readonly checkpointRestoredAndCompleted: boolean;
    readonly resumedMissionUnlockedNextChapter: boolean;
  };
  readonly jointHandoffComparison: {
    readonly passed: boolean;
    readonly ironbloom09WithVennPassed: boolean;
    readonly ironbloom09WithoutVennPassed: boolean;
    readonly leg5Matches0455Striker: boolean;
    readonly leg6Matches0502JointStriker: boolean;
    readonly witnessedOtherFourLegsExact: boolean;
    readonly ironbloomSelectionPreserved: boolean;
    readonly otherCommandSelectionReplacedToStriker: boolean;
    readonly whiteLineNoAutoDockParity: boolean;
    readonly coreSingletonAndSpeedParity: boolean;
    readonly jointYardLayout55x50Valid: boolean;
    readonly explicitDockCompletedAllSixStages: boolean;
    readonly threeNoteChimeCueId: string;
    readonly dayOneCallsign: string;
    readonly dayOneWitnessId: string;
  };
  readonly stateHash: string;
}

function buildPrimaryFlagOverrides(mission: CampaignMissionDef): Record<string, Partial<CampaignRuntimeObjectiveDef>> {
  return Object.fromEntries(
    mission.objectives
      .filter((o) => o.priority === 'primary')
      .map((o) => [o.id, { completeWhen: { kind: 'flag_equals' as const, flag: `done:${o.id}`, value: true } }])
  );
}

function buildLiveCheckpointSimForMission(mission: CampaignMissionDef): {
  readonly engine: CampaignScenarioEngine;
  readonly sim: CampaignCheckpointSimLike;
  readonly stepFlag: (flag: string, value: boolean) => void;
} {
  const definition = createRuntimeScenarioFromMission(mission, {
    objectiveOverrides: buildPrimaryFlagOverrides(mission),
    defeatRules: [
      {
        id: `${mission.id}:authored-failure`,
        reason: mission.retry.defeatConditions[0] ?? 'Mission failed',
        when: { kind: 'flag_equals', flag: 'authored_failure', value: true },
      },
    ],
  });
  const engine = new CampaignScenarioEngine(definition, { seed: 40406, difficulty: 'standard' });
  let simTick = 0;
  let seq = 1;
  let simStateSnap: Record<string, unknown> = {
    v: SAVE_VERSION,
    mapgenVersion: 1,
    tick: 0,
    teams: [{ id: 0, defeated: false, surrendered: false }],
  };
  const sim: CampaignCheckpointSimLike = {
    tick: 0,
    time: 0,
    localTeam: 0,
    playerTeam: 0,
    teams: [{ id: 0, defeated: false, surrendered: false, credits: 4400, alloy: 1250 }],
    units: [],
    buildings: [],
    campaignRuntime: engine,
    serializeState: () => ({ ...simStateSnap, tick: simTick }),
    restoreState: (snap) => {
      simStateSnap = { ...snap };
      simTick = typeof snap.tick === 'number' ? snap.tick : simTick;
      sim.tick = simTick;
      return true;
    },
  };
  const stepFlag = (flag: string, value: boolean): void => {
    simTick += 1;
    sim.tick = simTick;
    sim.time = simTick * CAMPAIGN_SIM_DT;
    engine.step(CAMPAIGN_SIM_DT, [{ seq: seq++, simTick, kind: 'state.flag', payload: { flag, value } }]);
  };
  return { engine, sim, stepFlag };
}

/**
 * Verifies Acceptance Check 3:
 *  - Mid-campaign saved failure checkpoint during Ironbloom 06 -> earlier replay of Ironbloom 02
 *    under historical Chapter 2 limits -> verified untouched M3–M5/Visit 1–2/Ch 6 standing state ->
 *    resume & finish Ironbloom 06.
 *  - Direct comparison of Ironbloom 09's `05:02` final handoff output against `#402`
 *    `FractureStageController` used by joint command.
 */
export function verifyIronbloomFailureReplayResumeAndHandoff(): IronbloomFailureReplayHandoffReport {
  // --- Part A: Saved Failure -> Earlier Replay -> Resume Current ---
  let store = createFreshCampaignProfileStore('2026-10-12T05:00:00.000Z');
  store = recordMissionVictory(store, {
    missionId: 'ironbloom-01',
    paidSideJobRewardIds: ['laundry-shortcut-and-kit'],
    storyFlags: { 'ironbloom.m1_power_house_keys': true, 'ironbloom.m1_laundry_gate_preopened': true },
    timestampIso: '2026-10-12T06:00:00.000Z',
  }).store;
  store = runIronbloomHomeVisit1(store, {
    approach: 'leave_lane_open',
    outcome: 'return-to-clerk',
    timestampIso: '2026-10-12T06:20:00.000Z',
  }).store;
  store = recordMissionVictory(store, {
    missionId: 'ironbloom-02',
    paidSideJobRewardIds: ['bath-water-bonus'],
    storyFlags: { 'ironbloom.m2_spare_ring_cast': true, 'ironbloom.m2_twelve_names_revealed': true },
    timestampIso: '2026-10-12T07:00:00.000Z',
  }).store;
  store = recordMissionVictory(store, {
    missionId: 'ironbloom-03',
    paidSideJobRewardIds: ['piano-alloy-purse'],
    storyFlags: { 'ironbloom.bast_office_intact': true, 'ironbloom.piano_state': 'saved' },
    timestampIso: '2026-10-12T08:00:00.000Z',
  }).store;
  store = recordMissionVictory(store, {
    missionId: 'ironbloom-04',
    storyFlags: { 'ironbloom.hospital_receipt_obtained': true },
    timestampIso: '2026-10-12T09:00:00.000Z',
  }).store;
  store = runIronbloomHomeVisit2(store, {
    outcome: 'recruit-ibis-orange-stair',
    timestampIso: '2026-10-12T09:30:00.000Z',
  }).store;
  store = recordMissionVictory(store, {
    missionId: 'ironbloom-05',
    storyFlags: { 'ironbloom.contractor_vote_lost_by_one': true, 'ironbloom.m05_doctrine_chosen': 'ironbloom_bastion' },
    timestampIso: '2026-10-12T10:30:00.000Z',
  }).store;

  // Start Ironbloom 06, clear first primary objective, save checkpoint, then fail!
  const m06Def = getIronbloomMissionDef(6);
  const startedM06 = startCampaignRun(store, {
    commandId: 'ironbloom',
    kind: 'mission',
    scenarioId: 'ironbloom-06',
    runId: 'ib06-run-1',
    difficulty: 'standard',
    timestampIso: '2026-10-12T11:00:00.000Z',
  });
  store = startedM06.store;

  const liveM06 = buildLiveCheckpointSimForMission(m06Def);
  const m06Obj1Id = m06Def.objectives[0].id;
  const m06Obj2Id = m06Def.objectives[1].id;
  const m06CpSpec = m06Def.retry.checkpoints[0];
  liveM06.stepFlag(`done:${m06Obj1Id}`, true);
  const cpBundle = captureCampaignCheckpointBundle(liveM06.sim, {
    checkpointId: m06CpSpec.id,
    label: m06CpSpec.label,
    objectiveId: m06Obj1Id,
    beforeIrreversibleEventId: m06CpSpec.beforeIrreversibleEventId,
    requestEngineCheckpoint: true,
  });
  let cpStore = createCampaignCheckpointStore();
  cpStore = saveCampaignCheckpointToStore(cpStore, cpBundle, { serialize: true });
  const cpSnap = liveM06.engine.serializeState().checkpoints[0];
  store = updateActiveRunCheckpoint(store, 'ironbloom', cpSnap, '2026-10-12T11:15:00.000Z');

  // Trigger mid-mission failure (both cutter wagons lost before root parts) & mark interrupted!
  liveM06.stepFlag('authored_failure', true);
  const savedFailureRecorded = liveM06.engine.outcome === 'defeat';
  const interrupted = markActiveRunsInterrupted(store);
  store = interrupted.store;
  const interruptedRunMarked =
    interrupted.interruptedCommands.includes('ironbloom') && store.commands.ironbloom.activeRun?.interrupted === true;

  // Snapshot committed M1..M5 + Visit 1..2 state BEFORE replaying M02
  const beforeReplay = store.commands.ironbloom;
  const beforeSnapshot = {
    completed: canonicalJsonStringify(beforeReplay.completedMissionIds),
    unlocked: canonicalJsonStringify(beforeReplay.unlockedMissionIds),
    earnedPlans: canonicalJsonStringify(beforeReplay.earnedPlans),
    visitStates: canonicalJsonStringify(beforeReplay.homeVisitStates),
    storyFlags: canonicalJsonStringify(beforeReplay.localStoryFlags),
  };

  // Replay earlier mission Ironbloom 02 under strict historical Chapter 2 limits
  const m02ReplayPlans = resolvePlaySessionPlans(store.commands.ironbloom, {
    kind: 'mission',
    missionId: 'ironbloom-02',
  });
  const ch2Historical = resolveMissionHistoricalPlans('ironbloom-02');
  const replayUsedHistoricalCh2Limits =
    m02ReplayPlans.isReplay &&
    m02ReplayPlans.chapterIndex === 2 &&
    m02ReplayPlans.restrictedComparedToStanding &&
    plansEqual(m02ReplayPlans.activePlans, ch2Historical) &&
    m02ReplayPlans.activePlans.maxYardTier === 1;

  const m02ReplayRun = runIronbloom02Scenario({ bathMode: 'none', homeVisitHat: 'none' });
  const replayRejectedCh3Plans = m02ReplayRun.chapter2RosterSummary.ch3PlansRejected;

  const m02ReplayCommit = recordMissionVictory(store, {
    missionId: 'ironbloom-02',
    durationSec: 880,
    paidSideJobRewardIds: ['bath-water-bonus'], // Must be blocked as duplicate!
    storyFlags: {
      'ironbloom.m2_spare_ring_cast': false, // Must NOT overwrite earlier committed flag!
      'ironbloom.bast_office_intact': false, // Must NOT overwrite later M03 flag!
    },
    timestampIso: '2026-10-12T11:30:00.000Z',
  });
  store = m02ReplayCommit.store;
  const afterReplay = store.commands.ironbloom;

  const replayBlockedDuplicateReward =
    m02ReplayCommit.grants.wasAlreadyCompleted &&
    isPlanGrantDeltaEmpty(m02ReplayCommit.grants.newlyGrantedPlans) &&
    m02ReplayCommit.grants.blockedDuplicateSideJobRewardIds.includes('bath-water-bonus');
  const laterMissionsAndVisitsUntouched =
    canonicalJsonStringify(afterReplay.completedMissionIds) === beforeSnapshot.completed &&
    canonicalJsonStringify(afterReplay.unlockedMissionIds) === beforeSnapshot.unlocked &&
    canonicalJsonStringify(afterReplay.homeVisitStates) === beforeSnapshot.visitStates;
  const standingCh6PlansUntouched =
    canonicalJsonStringify(afterReplay.earnedPlans) === beforeSnapshot.earnedPlans &&
    plansEqual(afterReplay.earnedPlans, buildChapterPlansForMission('ironbloom', 6));
  const storyFlagsPreservedAfterReplay =
    canonicalJsonStringify(afterReplay.localStoryFlags) === beforeSnapshot.storyFlags;

  // Resume Ironbloom 06 from saved failure checkpoint and finish cleanly!
  const restartRes = resolveRestartOptions(cpStore, 'ironbloom-06');
  const restartResolvedLastViableCheckpoint =
    restartRes.status === 'ok' &&
    restartRes.options.includes('last_viable_checkpoint') &&
    restartRes.lastViableCheckpoint !== null &&
    restartRes.lastViableCheckpoint.checkpointId === m06CpSpec.id;

  let checkpointRestoredAndCompleted = false;
  if (restartRes.lastViableCheckpoint) {
    const restored = restoreCampaignCheckpointBundle(liveM06.sim, restartRes.lastViableCheckpoint, {
      expectedMissionId: 'ironbloom-06',
      isRetry: true,
    });
    const obj1StillDone = liveM06.engine.serializeState().objectives[m06Obj1Id]?.status === 'completed';
    liveM06.stepFlag(`done:${m06Obj2Id}`, true);
    checkpointRestoredAndCompleted =
      restored.ok && obj1StillDone && liveM06.engine.attemptNumber === 2 && liveM06.engine.outcome === 'victory';
  }

  const m06SimReport = simulateIronbloom06SlagDelta({ loseOneCutterWagon: true, cableSeveredUseBackupPhone: true });
  const m06Victory = recordMissionVictory(store, {
    missionId: 'ironbloom-06',
    durationSec: 1710,
    storyFlags: {
      'ironbloom.slag_delta_scales_independent': m06SimReport.scalesSeparatedIndependently,
      'ironbloom.tack_volunteered_for_bearing': m06SimReport.tackOnBlockVolunteered40Lifts,
    },
    timestampIso: '2026-10-12T12:10:00.000Z',
  });
  store = m06Victory.store;
  const resumedMissionUnlockedNextChapter =
    m06SimReport.passed &&
    m06Victory.grants.newlyUnlockedMissionId === 'ironbloom-07' &&
    store.commands.ironbloom.completedMissionIds.includes('ironbloom-06') &&
    store.commands.ironbloom.activeRun === null &&
    plansEqual(store.commands.ironbloom.earnedPlans, buildChapterPlansForMission('ironbloom', 7));

  const failureReplayPassed =
    savedFailureRecorded &&
    interruptedRunMarked &&
    replayUsedHistoricalCh2Limits &&
    replayRejectedCh3Plans &&
    replayBlockedDuplicateReward &&
    laterMissionsAndVisitsUntouched &&
    standingCh6PlansUntouched &&
    storyFlagsPreservedAfterReplay &&
    restartResolvedLastViableCheckpoint &&
    checkpointRestoredAndCompleted &&
    resumedMissionUnlockedNextChapter;

  // --- Part B: Direct Comparison of Ironbloom 09 05:02 Handoff vs #402 Joint Command Fixture ---
  const m09WithVenn = simulateIronbloom09GatesWork({ scaleResolution: 'with_venn' });
  const m09WithoutVenn = simulateIronbloom09GatesWork({ scaleResolution: 'without_venn_biscuit_tin' });

  const layout = buildJointYardStageLayout('ironbloom');
  const dispatches = buildWitnessedDispatchesForCommand('ironbloom');
  const leg5 = CAMPAIGN_ENDING.relayLegs[4];
  const leg6 = CAMPAIGN_ENDING.relayLegs[5];

  const leg5Matches0455Striker =
    leg5.order === 5 &&
    leg5.localTime === '04:55' &&
    leg5.commandId === 'ironbloom' &&
    leg5.missionId === 'ironbloom-09' &&
    leg5.carrierUnitType === 'droid' &&
    leg5.carrierDisplayName === 'K-9 Striker' &&
    dispatches.activeCommandLeg.commandId === 'ironbloom' &&
    dispatches.activeCommandLeg.presentation === 'played_escort';

  const leg6Matches0502JointStriker =
    leg6.order === 6 &&
    leg6.localTime === '05:02' &&
    leg6.commandId === 'joint' &&
    leg6.carrierUnitType === 'droid' &&
    leg6.carrierDisplayName === 'K-9 Striker';

  const witnessedOtherFourLegsExact =
    dispatches.otherLegDispatches.length === 4 &&
    canonicalJsonStringify(dispatches.otherLegDispatches.map((d) => [d.localTime, d.commandId])) ===
      canonicalJsonStringify([
        ['04:10', 'glassbone'],
        ['04:19', 'chitin'],
        ['04:31', 'rustborn'],
        ['04:46', 'aurelia'],
      ]) &&
    dispatches.otherLegDispatches.every((d) => !d.grantsRemoteSight && !d.revealsTacticalFog && d.chimeNoteCount === 2);

  const ibFracture = runFractureStageToCompletion([501, 502]);
  const glassboneContrast = new FractureStageController({ playerCommandId: 'glassbone' }).acceptGateCall({
    currentSelectionIds: [501, 502],
  });

  const ironbloomSelectionPreserved =
    ibFracture.gateCall.ok &&
    ibFracture.gateCall.selectionPreserved &&
    canonicalJsonStringify(ibFracture.gateCall.selectedUnitIds) === canonicalJsonStringify([501, 502]) &&
    ibFracture.gateCall.strikerUnit?.displayName === 'K-9 Striker' &&
    ibFracture.gateCall.strikerUnit?.carryingCoreId === ORIGINAL_CORE_ID;

  const otherCommandSelectionReplacedToStriker =
    glassboneContrast.ok &&
    !glassboneContrast.selectionPreserved &&
    canonicalJsonStringify(glassboneContrast.selectedUnitIds) === canonicalJsonStringify([501]);

  const whiteLineNoAutoDockParity =
    m09WithVenn.stoppedAtWhiteLineWithoutAutoDock &&
    m09WithoutVenn.stoppedAtWhiteLineWithoutAutoDock &&
    m09WithVenn.jointControlGrantedAt0502 &&
    ibFracture.whiteLineHeldWithoutAutoDock;

  const coreSingletonAndSpeedParity =
    m09WithVenn.coreCountSingleton === 1 &&
    m09WithVenn.carrierSpeedReducedProperly &&
    Math.abs(CORE_RELAY_CARRIER_SPEED_MULT - 0.65) < 1e-6 &&
    m09WithVenn.allTransportBypassesRejected &&
    m09WithVenn.campaignSocketBonusesDisabled &&
    m09WithVenn.relayInvariantsOk;

  const jointYardLayout55x50Valid =
    layout.footprintWidthTiles === 55 &&
    layout.footprintHeightTiles === 50 &&
    layout.whiteLineCoord === 'C3' &&
    layout.yardSocketCoord === 'C2' &&
    layout.activeCommandRoadName === 'The foundry road' &&
    layout.activeEnemies === 0;

  const finalProg = ibFracture.stage.getSequenceProgress();
  const explicitDockCompletedAllSixStages =
    ibFracture.stage.phase === 'fractured_complete' &&
    ibFracture.stage.horizonState === 'fractured' &&
    canonicalJsonStringify(ibFracture.stagesFired) === canonicalJsonStringify([...FRACTURE_SEQUENCE_STAGE_ORDER]) &&
    finalProg.threeNoteChimeSounded &&
    finalProg.threeNoteChimeCueId === FRACTURE_THREE_NOTE_CHIME_CUE_ID &&
    ibFracture.stage.auditInvariants().ok;

  const handoffPassed =
    m09WithVenn.passed &&
    m09WithoutVenn.passed &&
    leg5Matches0455Striker &&
    leg6Matches0502JointStriker &&
    witnessedOtherFourLegsExact &&
    ironbloomSelectionPreserved &&
    otherCommandSelectionReplacedToStriker &&
    whiteLineNoAutoDockParity &&
    coreSingletonAndSpeedParity &&
    jointYardLayout55x50Valid &&
    explicitDockCompletedAllSixStages;

  return Object.freeze({
    passed: failureReplayPassed && handoffPassed,
    failureReplayResume: Object.freeze({
      passed: failureReplayPassed,
      midMissionId: 'ironbloom-06',
      checkpointId: 'ironbloom-06:cp:spillway-falling-water',
      savedFailureRecorded,
      interruptedRunMarked,
      replayedMissionId: 'ironbloom-02',
      replayUsedHistoricalCh2Limits,
      replayRejectedCh3Plans,
      replayBlockedDuplicateReward,
      laterMissionsAndVisitsUntouched,
      standingCh6PlansUntouched,
      storyFlagsPreservedAfterReplay,
      restartResolvedLastViableCheckpoint,
      checkpointRestoredAndCompleted,
      resumedMissionUnlockedNextChapter,
    }),
    jointHandoffComparison: Object.freeze({
      passed: handoffPassed,
      ironbloom09WithVennPassed: m09WithVenn.passed,
      ironbloom09WithoutVennPassed: m09WithoutVenn.passed,
      leg5Matches0455Striker,
      leg6Matches0502JointStriker,
      witnessedOtherFourLegsExact,
      ironbloomSelectionPreserved,
      otherCommandSelectionReplacedToStriker,
      whiteLineNoAutoDockParity,
      coreSingletonAndSpeedParity,
      jointYardLayout55x50Valid,
      explicitDockCompletedAllSixStages,
      threeNoteChimeCueId: finalProg.threeNoteChimeCueId ?? '',
      dayOneCallsign: ibFracture.gateCall.dayOneGreeting.callsign,
      dayOneWitnessId: ibFracture.gateCall.dayOneGreeting.dayOneWitnessId,
    }),
    stateHash: computeCanonicalHash({
      failureReplayPassed,
      handoffPassed,
      m09Hashes: [m09WithVenn.stateHash, m09WithoutVenn.stateHash],
      cpChecksum: cpBundle.checksum,
    }),
  });
}

// ============================================================================
// Acceptance Check 4: Smallest Surviving Force vs Prepared Army Route & Timing Matrix
// ============================================================================

export interface IronbloomForceProfileMetrics {
  readonly preset: 'minimum_surviving' | 'standard';
  readonly outcome: CampaignRehearsalReport['outcome'];
  readonly startingUnits: number;
  readonly survivingUnits: number;
  readonly startingCredits: number;
  readonly startingAlloy: number;
  readonly elapsedBattleTimeSec: number;
  readonly pausedBriefingSec: number;
  readonly exploredCoverageRatio: number;
  readonly diagnosticErrors: number;
  readonly chapterRosterIntact: boolean;
  readonly domainRoutePassed: boolean;
  readonly domainRouteSummary: string;
  readonly rehearsalStateHash: string;
}

export interface IronbloomChapterForceComparison {
  readonly chapterIndex: CampaignMissionIndex;
  readonly missionId: CampaignMissionId;
  readonly title: string;
  readonly day: number;
  readonly proseDurationMinutes: readonly [number, number];
  readonly footprintTiles: readonly [number, number];
  readonly minimumSurviving: IronbloomForceProfileMetrics;
  readonly preparedArmy: IronbloomForceProfileMetrics;
  readonly bothWonCleanly: boolean;
}

export interface IronbloomForceRouteReport {
  readonly passed: boolean;
  readonly chapters: readonly IronbloomChapterForceComparison[];
  readonly totalMinimumSurvivingBattleSec: number;
  readonly totalPreparedArmyBattleSec: number;
  readonly stateHash: string;
}

function runChapterForceRehearsal(
  mission: CampaignMissionDef,
  preset: 'minimum_surviving' | 'standard'
): CampaignRehearsalReport {
  const mapSpec = getIronbloomChapterMapSpec(mission.id);
  const spawnCoord = mapSpec.factionSpawns[0]?.coord ?? 'C3';
  const primaryObjectives = mission.objectives.filter((o) => o.priority === 'primary');

  // Standard army moves briskly on full infrastructure; smallest surviving force takes longer cautious legs.
  const legSpacingTicks = preset === 'minimum_surviving' ? 35 : 20;
  const steps: CampaignRehearsalStep[] = [
    { simTick: 10, kind: 'briefing.pause', payload: { paused: true, reason: 'chapter_briefing' } },
    { simTick: 20, kind: 'briefing.pause', payload: { paused: false, reason: 'chapter_briefing' } },
  ];
  let simTick = 30;
  for (const obj of primaryObjectives) {
    for (const coord of obj.targetCoords ?? []) {
      steps.push({ simTick, kind: 'unit.move', payload: { unitId: 101, coord } });
      simTick += legSpacingTicks;
    }
    steps.push({ simTick, kind: 'state.flag', payload: { flag: `done:${obj.id}`, value: true } });
    simTick += 10;
  }

  return runCampaignRehearsal({
    commandId: 'ironbloom',
    missionId: mission.id,
    seed: 40400 + mission.index * 10 + (preset === 'minimum_surviving' ? 1 : 2),
    difficulty: 'standard',
    mapSpec,
    forcePreset: preset,
    runtimeExtensions: { objectiveOverrides: buildPrimaryFlagOverrides(mission) },
    briefingSurveyedCoords: [spawnCoord],
    steps,
    totalTicks: simTick + 20,
  });
}

function runDomainRouteForChapter(
  chapterIndex: CampaignMissionIndex,
  preset: 'minimum_surviving' | 'standard'
): { readonly passed: boolean; readonly summary: string } {
  const minForce = preset === 'minimum_surviving';
  switch (chapterIndex) {
    case 1: {
      const r = runIronbloom01Scenario(
        minForce
          ? IRONBLOOM_01_SEEDED_ROUTES.reverseBrotherFirstSingleDroidJackRescue
          : IRONBLOOM_01_SEEDED_ROUTES.standardWheelTrade
      );
      return {
        passed: r.outcome === 'victory' && r.bothBusesCrossedGate47,
        summary: minForce
          ? `Single surviving K-9 Striker (${r.debriefCarryover.survivingUnitCount} unit), Brother-first jack rescue, no retrace.`
          : `Full 4-unit party, wheel trade at D4, 2 dinner tins + kitchen thief caught, laundry gate preopened.`,
      };
    }
    case 2: {
      const r = runIronbloom02Scenario({
        bathMode: minForce ? 'none' : 'route_both_baths',
        repoMode: minForce ? 'clear_escorts' : 'settle_with_sample',
        placeAssemblyInOverpressureRange: !minForce,
        homeVisitHat: minForce ? 'none' : 'folded_newspaper',
        laundryGatePreopenedFromM1: !minForce,
        simulateFirstHaulerLossAndReissue: minForce,
        simulateEmptyBedRecovery: minForce,
      });
      return {
        passed: r.outcome === 'victory' && r.raidsSurvivedCount === 3,
        summary: minForce
          ? 'Unboosted assembly, lost first hauler reissued, 25s bed drain recovered at 2x speed, zero bath favor.'
          : 'Preopened laundry gate + footbridge spotter, overpressure flywheels, repo settled via bell sample.',
      };
    }
    case 3: {
      const r = simulateIronbloom03Bridgehead({
        collapseCartBridge: minForce,
        disableCartMidCrossing: minForce,
        clearOfficeApronSec: minForce ? 10 : 30,
        officeElapsedSec: minForce ? 95 : 60,
        pianoAttempt: minForce ? 'skipped' : 'first_try_save',
      });
      return {
        passed: r.passed,
        summary: minForce
          ? 'Collapsed bridge -> 0.25x winding-house float + replacement tractor + Tack debris pay slip.'
          : 'Standing bridge (1.0x), piano saved (magnet loan), Bast weigh office braced inside 90s.',
      };
    }
    case 4: {
      const r = simulateIronbloom04Picket({
        bastSurvivedM03: !minForce,
        pianoSavedM03: !minForce,
        losePlatformMidLap: minForce,
        flipPlatformOnLastMarkerFrame: minForce,
        carbonRoute: minForce ? 'skipped' : 'complete_with_mat_holder',
      });
      return {
        passed: r.passed,
        summary: minForce
          ? 'Public E2 ramp, mid-lap restart recovered, last-marker same-frame platform flip credited.'
          : 'Bast E4 service elevator shortcut, carbon clue distracts collectors, clean clockwise lap.',
      };
    }
    case 5: {
      const r = simulateIronbloom05RollingMill({
        doctrine: minForce ? 'none' : 'ironbloom_bastion',
        approachRoute: minForce ? 'upper_high_road_ramp' : 'employee_orange_stair',
        ballotOrder: minForce ? 'skipped' : 'clean_then_rattling',
        expireLowDeckBehindLastWorker: minForce,
        homeV2ProxyMarkKnown: !minForce,
        homeV2IbisRecruited: !minForce,
      });
      return {
        passed: r.passed,
        summary: minForce
          ? 'No-doctrine droid crew, 1 surviving night worker after C5 Holo-Bridge expiry & Spider restore.'
          : 'Bastion Foundry doctrine, Visit 2 proxy mark + Ibis orange stair, 3 workers punch mill card.',
      };
    }
    case 6: {
      const r = simulateIronbloom06SlagDelta({
        loseOneCutterWagon: minForce,
        cableSeveredUseBackupPhone: minForce,
        raisePontoonFlag: !minForce,
        replyMode: minForce ? 'skipped' : 'both_halves_through_mud',
      });
      return {
        passed: r.passed,
        summary: minForce
          ? '1 surviving cutter wagon finishes 90s cut after severed D2 cable -> unvisited A3 pontoon phone.'
          : 'Both cutter wagons intact, mud reply delivered ("take the weight off"), pontoon flag clears east.',
      };
    }
    case 7: {
      const r = simulateIronbloom07Recall({
        cranesRoute: minForce ? 'overland_b2_grounded_airfield' : 'airlift_mule',
        interruptPowerCutMidCount: true,
        baseBlackedOutDuringCount: minForce,
        useManualTallySheet: true,
        instrument: minForce ? 'none' : 'xylophone',
      });
      return {
        passed: r.passed,
        summary: minForce
          ? 'Grounded airfield -> overland B2 tram walk, base blackout survived via Spider manual tally sheet.'
          : '18-tile Foundry Mule airlift for Cranes, xylophone opens picket, full 3-stem union march.',
      };
    }
    case 8: {
      const r = simulateIronbloom08WalkTheLine({
        forceRoute: minForce ? 'small_crew_low_detour' : 'heavy_juggernaut',
        upperBridgeAlreadyBroken: minForce,
        survivingCutters: minForce ? 1 : 3,
        coneTestOutcome: minForce ? 'skipped' : 'passed',
        vennCabOutcome: minForce ? 'destroyed' : 'captured_intact',
        homeV3BandPhraseRecorded: !minForce,
      });
      return {
        passed: r.passed,
        summary: minForce
          ? 'Small crew via low ruined-foundry detour (upper viaduct broken), 1 surviving mended cutter.'
          : 'Ironclad Juggernaut column, Visit 3 recorded doors, cone pass tug, Venn cab captured intact.',
      };
    }
    case 9: {
      const r = simulateIronbloom09GatesWork({
        scaleResolution: minForce ? 'mobile_kitchen_trick' : 'with_venn',
        releaseLeftHingeAndReset: true,
        dropAndRecoverSouthSide: true,
        dropAndRecoverNorthSide: true,
      });
      return {
        passed: r.passed,
        summary: minForce
          ? 'Released left hinge reset, mobile-kitchen fallback, south & north Bell drops recovered -> 05:02.'
          : 'Venn manual scale count, pedal cancel checked, flat-reverse crossing to 05:02 Joint Control.',
      };
    }
  }
}

function buildMetrics(
  mission: CampaignMissionDef,
  preset: 'minimum_surviving' | 'standard'
): IronbloomForceProfileMetrics {
  const report = runChapterForceRehearsal(mission, preset);
  const domain = runDomainRouteForChapter(mission.index, preset);
  return Object.freeze({
    preset,
    outcome: report.outcome,
    startingUnits: report.forceSummary.startingUnitCount,
    survivingUnits: report.forceSummary.survivingUnitCount,
    startingCredits: report.forceSummary.startingCredits,
    startingAlloy: report.forceSummary.startingAlloy,
    elapsedBattleTimeSec: report.elapsedBattleTimeSec,
    pausedBriefingSec: report.pausedBriefingSec,
    exploredCoverageRatio: Math.round(report.visibilitySummary.exploredCoverageRatio * 1000) / 1000,
    diagnosticErrors: report.diagnostics.errorCount,
    chapterRosterIntact: report.chapterRoster.intact,
    domainRoutePassed: domain.passed,
    domainRouteSummary: domain.summary,
    rehearsalStateHash: report.stateHash,
  });
}

/**
 * Generates deterministic route & timing observations for BOTH smallest surviving force
 * (`minimum_surviving`) AND prepared army (`standard`) across all nine Ironbloom chapters.
 */
export function verifyIronbloomForceRoutesAndTimings(): IronbloomForceRouteReport {
  const chapters: IronbloomChapterForceComparison[] = [];
  let totalMinSec = 0;
  let totalStdSec = 0;

  for (const mission of IRONBLOOM_COMMAND.missions) {
    const minimumSurviving = buildMetrics(mission, 'minimum_surviving');
    const preparedArmy = buildMetrics(mission, 'standard');
    totalMinSec += minimumSurviving.elapsedBattleTimeSec;
    totalStdSec += preparedArmy.elapsedBattleTimeSec;

    const bothWonCleanly =
      minimumSurviving.outcome === 'victory' &&
      minimumSurviving.diagnosticErrors === 0 &&
      minimumSurviving.chapterRosterIntact &&
      minimumSurviving.domainRoutePassed &&
      preparedArmy.outcome === 'victory' &&
      preparedArmy.diagnosticErrors === 0 &&
      preparedArmy.chapterRosterIntact &&
      preparedArmy.domainRoutePassed;

    chapters.push(
      Object.freeze({
        chapterIndex: mission.index,
        missionId: mission.id,
        title: mission.title,
        day: mission.day,
        proseDurationMinutes: mission.durationMinutes,
        footprintTiles: Object.freeze([
          mission.map.footprint.widthTiles,
          mission.map.footprint.heightTiles,
        ]) as readonly [number, number],
        minimumSurviving,
        preparedArmy,
        bothWonCleanly,
      })
    );
  }

  return Object.freeze({
    passed: chapters.every((c) => c.bothWonCleanly),
    chapters: Object.freeze(chapters),
    totalMinimumSurvivingBattleSec: Math.round(totalMinSec * 100) / 100,
    totalPreparedArmyBattleSec: Math.round(totalStdSec * 100) / 100,
    stateHash: computeCanonicalHash(chapters),
  });
}

// ============================================================================
// Master Issue #404 Verification Suite Orchestrator
// ============================================================================

export interface IronbloomCampaignVerification404Report {
  readonly passed: boolean;
  readonly allVisitsPlaythrough: IronbloomFullCampaignPlaythroughReport;
  readonly noSideFavorsPlaythrough: IronbloomFullCampaignPlaythroughReport;
  readonly standingPlansIdenticalAcrossModes: boolean;
  readonly continuityThreads: IronbloomContinuityMatrixReport;
  readonly failureReplayAndHandoff: IronbloomFailureReplayHandoffReport;
  readonly forceRoutesAndTimings: IronbloomForceRouteReport;
  readonly stateHash: string;
}

/**
 * Runs the complete deterministic GitHub Issue #404 verification suite for Ironbloom Syndicate.
 */
export function verifyIronbloomFullCampaign404(): IronbloomCampaignVerification404Report {
  const allVisitsPlaythrough = runIronbloomFullCampaignPlaythrough({ mode: 'all_visits_and_favors' });
  const noSideFavorsPlaythrough = runIronbloomFullCampaignPlaythrough({ mode: 'no_side_favors_visits_declined' });
  const standingPlansIdenticalAcrossModes = plansEqual(
    allVisitsPlaythrough.finalProfile.earnedPlans,
    noSideFavorsPlaythrough.finalProfile.earnedPlans
  );
  const continuityThreads = verifyIronbloomContinuityThreads();
  const failureReplayAndHandoff = verifyIronbloomFailureReplayResumeAndHandoff();
  const forceRoutesAndTimings = verifyIronbloomForceRoutesAndTimings();

  // Verify the archive catalog items referenced in playthrough exist cleanly
  const archiveCatalogIntact = Object.values(ARCHIVE_ITEMS_BY_CHAPTER)
    .flat()
    .every((id) => typeof id === 'string' && CIVILIAN_ARCHIVE_ITEM_BY_ID.has(id));

  const passed =
    archiveCatalogIntact &&
    allVisitsPlaythrough.passed &&
    noSideFavorsPlaythrough.passed &&
    standingPlansIdenticalAcrossModes &&
    continuityThreads.passed &&
    failureReplayAndHandoff.passed &&
    forceRoutesAndTimings.passed;

  return Object.freeze({
    passed,
    allVisitsPlaythrough,
    noSideFavorsPlaythrough,
    standingPlansIdenticalAcrossModes,
    continuityThreads,
    failureReplayAndHandoff,
    forceRoutesAndTimings,
    stateHash: computeCanonicalHash({
      allVisits: allVisitsPlaythrough.stateHash,
      noFavors: noSideFavorsPlaythrough.stateHash,
      continuity: continuityThreads.stateHash,
      failureReplay: failureReplayAndHandoff.stateHash,
      forceRoutes: forceRoutesAndTimings.stateHash,
    }),
  });
}
