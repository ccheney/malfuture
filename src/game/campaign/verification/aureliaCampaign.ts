/**
 * Aurelia Directorate ("The Return Dividend") full-campaign verification suite (#407).
 *
 * Verifies all nine playable missions (`aurelia-01`..`aurelia-09`) and all three
 * between-chapter desk visits (`Room service`, `The very big car`, `Night audit`)
 * as one continuous campaign from a fresh profile through the shared Day 12 Fracture
 * Stage and Last Lift handoff.
 *
 * Pure deterministic domain module: zero DOM, storage, fs, net, engine/render, ui,
 * factionLore, or i18n imports.
 */

import { getArchiveItemsByCollection, PRESS_EDITIONS } from '../archive/catalog.js';
import {
  canDiscoverArchiveItemPrimary,
  createArchiveLedger,
  findAuthorNoteLeaks,
  projectArchiveReaderView,
  recordArchiveEncounter,
} from '../archive/reader.js';
import type { ArchiveReaderContext } from '../archive/types.js';
import { CampaignBroadcastPlayer } from '../broadcasts/player.js';
import { resolveBroadcastScript } from '../broadcasts/scripts.js';
import { CAMPAIGN_CATALOG, getCampaignMission } from '../catalog.js';
import { attachCampaignChapterRoster, resolveCampaignChapterRoster } from '../chapterRoster.js';
import {
  captureCampaignCheckpointBundle,
  createCampaignCheckpointStore,
  resolveRestartOptions,
  restoreCampaignCheckpointBundle,
  saveCampaignCheckpointToStore,
  serializeCampaignCheckpointBundle,
  verifyCampaignCheckpointBundle,
  type CampaignCheckpointSimLike,
} from '../checkpoints.js';
import {
  AURELIA_08_MISSION,
  AURELIA_MISSIONS,
  rehearseAurelia01HarborLanding,
  rehearseAurelia02NurseryGrid,
  rehearseAurelia03VitrixBasin,
  rehearseAurelia04HarborExchange,
  rehearseAurelia05PentadRiskPool,
  rehearseAurelia06TerraceMesa,
  rehearseAurelia07TheDraw,
  rehearseAurelia08GoingConcern,
  rehearseAurelia09ElevenSeconds,
  rehearseAureliaNightAudit,
  rehearseAureliaRoomService,
  rehearseAureliaVeryBigCar,
  resolveAureliaHearingSweeperOutcome,
  resolveAureliaHomeCarryForward,
  revisitAureliaHomePostEnding,
  verifyAureliaChapterProgression,
  type AureliaChapterProgressionAudit,
  type AureliaHomeCarryForwardSummary,
} from '../content/aurelia/index.js';
import {
  rehearseAuthoredMission,
  type AuthoredCampaignMission,
  type AuthoredMissionRunResult,
} from '../content/missionKit.js';
import {
  buildJointYardStageLayout,
  buildWitnessedDispatchesForCommand,
  createWitnessedDispatchPublicBroadcasts,
  FRACTURE_SEQUENCE_STAGE_ORDER,
  FRACTURE_THREE_NOTE_CHIME_CUE_ID,
  FractureStageController,
  LAST_LIFT_ASCENT_DURATION_MS,
  LAST_LIFT_EPILOGUE_STAGE_ORDER,
  LastLiftDeliveryController,
  recordFractureDockingInCheckpointStore,
  resolveLastLiftCarryover,
  validateFractureStageContracts,
  validateLastLiftDeliveryContracts,
} from '../finale/index.js';
import {
  advanceCampaignKnowledgeLedger,
  createCampaignKnowledgeViewer,
  getCampaignEntityInspectorView,
  projectCampaignAudioObservation,
  projectCampaignCaptionObservation,
  projectCampaignHudObservation,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeWorld,
  type CampaignTeamKnowledgeLedger,
  type CampaignUnitLike,
} from '../knowledgeGate.js';
import type { NarrativeDaySlot } from '../narrative/types.js';
import {
  isValidCommittedCampaignEnvelope,
  parseAndMigrateCampaignProfiles,
  serializeCampaignProfileEnvelope,
} from '../profileMigrations.js';
import {
  createFreshCampaignProfileStore,
  recordLastFreightCard,
  recordMissionVictory,
  resolvePlaySessionPlans,
  startCampaignRun,
  updateActiveRunCheckpoint,
  type CampaignCommandProfileRecord,
  type CampaignProfileStore,
} from '../profiles.js';
import type { CampaignRehearsalDetachmentUnit } from '../rehearsal/types.js';
import { CampaignScenarioEngine, computeCanonicalHash } from '../runtime/scenarioEngine.js';
import {
  buildChapterPlansForMission,
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_ENDING_ID,
  DEFAULT_CHECKPOINT_PRESERVED_FIELDS,
  makeMissionId,
  type CampaignBroadcastId,
  type CampaignChapterPlans,
  type CampaignHomeVisitId,
  type CampaignMissionId,
  type CampaignMissionIndex,
} from '../types.js';

export type AureliaCampaignRunMode = 'full_discovery' | 'missed_discoveries';

export type AureliaContinuityThreadId =
  | 'gate_photograph'
  | 'cold_store'
  | 'sweeper'
  | 'draw'
  | 'portrait'
  | 'inherited_voice';

export interface AureliaChapterProgressSnapshot {
  readonly missionId: CampaignMissionId;
  readonly index: CampaignMissionIndex;
  readonly day: number;
  readonly unlockedMissionCount: number;
  readonly completedMissionCount: number;
  readonly newlyUnlockedMissionId: CampaignMissionId | null;
  readonly newlyUnlockedHomeVisitId: CampaignHomeVisitId | null;
  readonly endingUnlocked: boolean;
  readonly highestEarnedYardTier: 0 | 1 | 2 | 3 | 4;
  readonly earnedPlansMatchCanonical: boolean;
  readonly hiddenFuturePlanLeaks: readonly string[];
  readonly replayChapter1Restricted: boolean;
  readonly otherCommandsUntouched: boolean;
}

export interface AureliaVisitProgressSnapshot {
  readonly visitId: CampaignHomeVisitId;
  readonly afterMissionId: CampaignMissionId;
  readonly state: 'completed' | 'declined';
  readonly choiceId: string | null;
  readonly archivedFromDecline: boolean;
  readonly favorsGrantedCount: number;
  readonly nextMissionResourceLeakClean: boolean;
  readonly replayIsolated: boolean;
}

export interface AureliaProfilePersistenceAudit {
  readonly serializedValid: boolean;
  readonly restoredLoadStatus: string;
  readonly restoredParity: boolean;
  readonly restoredHashMatch: boolean;
  readonly interruptedWriteRecoveredFromBackup: boolean;
  readonly revisionAfterRestore: number;
}

export interface AureliaCampaignPlaythroughReport {
  readonly mode: AureliaCampaignRunMode;
  readonly initialProfileClean: boolean;
  readonly chapters: readonly AureliaChapterProgressSnapshot[];
  readonly visits: readonly AureliaVisitProgressSnapshot[];
  readonly persistence: AureliaProfilePersistenceAudit;
  readonly postEndingRevisitUnchanged: boolean;
  readonly otherCommandsIsolated: boolean;
  readonly homeCarryForward: AureliaHomeCarryForwardSummary;
  readonly chapterProgressionAudit: AureliaChapterProgressionAudit;
  readonly finalStore: CampaignProfileStore;
  readonly finalProfile: CampaignCommandProfileRecord;
  readonly passed: boolean;
  readonly errors: readonly string[];
}

export interface AureliaContinuityThreadEntry {
  readonly threadId: AureliaContinuityThreadId;
  readonly label: string;
  readonly fullDiscoveryEvidence: string;
  readonly missedDiscoveryEvidence: string;
  readonly mandatoryTruthPreserved: boolean;
  readonly variantDivergenceVerified: boolean;
  readonly passed: boolean;
}

export interface AureliaKnowledgeGateSpoilerAudit {
  readonly unwitnessedCluesHidden: boolean;
  readonly unwitnessedAudioBlocked: boolean;
  readonly unwitnessedCaptionsBlocked: boolean;
  readonly unwitnessedInspectorConcealed: boolean;
  readonly witnessedRevealClean: boolean;
  readonly day12RemoteSightBlocked: boolean;
  readonly passed: boolean;
}

export interface AureliaArchiveVisibilityStage {
  readonly stageLabel: string;
  readonly effectiveDay: NarrativeDaySlot;
  readonly fractureCompleted: boolean;
  readonly replayMissionId: CampaignMissionId | null;
  readonly visibleEncounterCount: number;
  readonly hiddenFutureEncounterCount: number;
  readonly futureDayBlocked: boolean;
  readonly postFractureHiddenBeforeEnding: boolean;
  readonly authorNoteLeakCount: number;
  readonly passed: boolean;
}

export interface AureliaBroadcastAlignmentAudit {
  readonly openingHorizonIntact: boolean;
  readonly b1LevelMeterTwoNote: boolean;
  readonly b2ViaductLogged: boolean;
  readonly b3DelayedBeforeSpireStage3: boolean;
  readonly b3ClearedAtSpireStage3: boolean;
  readonly b3SweeperVisitedMatches: boolean;
  readonly b3SweeperDeclinedMatches: boolean;
  readonly duplicateOrderDispatchBlocked: boolean;
  readonly passed: boolean;
}

export interface AureliaContinuityAndSpoilerAudit {
  readonly threads: readonly AureliaContinuityThreadEntry[];
  readonly knowledgeGate: AureliaKnowledgeGateSpoilerAudit;
  readonly archiveStages: readonly AureliaArchiveVisibilityStage[];
  readonly broadcasts: AureliaBroadcastAlignmentAudit;
  readonly passed: boolean;
  readonly errors: readonly string[];
}

export interface AureliaCheckpointReplayResumeProof {
  readonly currentMissionId: 'aurelia-08';
  readonly replayedEarlierMissionId: 'aurelia-04';
  readonly savedCheckpointVerified: boolean;
  readonly failureOutcome: string;
  readonly restartOffersCheckpointAndFresh: boolean;
  readonly earlierReplayChapter4Restricted: boolean;
  readonly laterProgressIntactAfterEarlierReplay: boolean;
  readonly earlierStoryFlagsPreserved: boolean;
  readonly earlierDuplicateRewardBlocked: boolean;
  readonly savedCheckpointStillValidAfterReplay: boolean;
  readonly resumedAttemptNumber: number;
  readonly duplicateRewardBlockedOnResume: boolean;
  readonly resumedToVictory: boolean;
  readonly unlocksMission09: boolean;
  readonly passed: boolean;
  readonly errors: readonly string[];
}

export interface AureliaLastLiftHandoffSnapshot {
  readonly mode: AureliaCampaignRunMode;
  readonly optionId: 'aurelia-lift-pots' | 'aurelia-lift-children';
  readonly roadName: string;
  readonly gridCoord: string;
  readonly strictlyTwoAureliaOptions: boolean;
  readonly otherRoadOptionRejected: boolean;
  readonly galeGuestChairArrives: boolean;
  readonly profileCarryoverLecternPlaque: boolean;
  readonly resolvedHotelLodgersNameplate: boolean;
  readonly declinedVisit3FallbackNoted: boolean;
  readonly reservationReversedBeforeBell: boolean;
  readonly ascentCompleted: boolean;
  readonly brokenWorldRevealed: boolean;
  readonly epilogueStageOrderMatch: boolean;
  readonly closingBeatKind: string;
  readonly manifestCommitted: boolean;
  readonly returnedToMenuClean: boolean;
}

export interface AureliaFinaleHandoffComparison {
  readonly day11Readiness: {
    readonly cradleSaved: boolean;
    readonly bothSignaturesBroadcast: boolean;
    readonly voiceNativeUnfiltered: boolean;
  };
  readonly day12RelayParity: {
    readonly receiveTime: string;
    readonly handoffTime: string;
    readonly carrierTypeMatchesFixture: boolean;
    readonly coreCountInvariant: number;
    readonly dropshipBypassRejected: boolean;
    readonly campaignSocketBonusesDisabled: boolean;
    readonly jointCallsign: string;
    readonly dayOneWitnessId: string;
  };
  readonly fractureStageProof: {
    readonly dispatchedOtherLegCount: number;
    readonly zeroRemoteSight: boolean;
    readonly explicitOrderRequired: boolean;
    readonly allSixStagesFired: boolean;
    readonly horizonTransitionExact: boolean;
    readonly threeNoteChimeSingleFire: boolean;
    readonly preDockingCheckpointInvalidated: boolean;
  };
  readonly lastLiftFullDiscovery: AureliaLastLiftHandoffSnapshot;
  readonly lastLiftMissedDiscoveries: AureliaLastLiftHandoffSnapshot;
  readonly contractAuditsPassed: boolean;
  readonly passed: boolean;
  readonly errors: readonly string[];
}

export interface AureliaRouteForceSample {
  readonly preset: 'standard' | 'minimum_surviving';
  readonly routeId: string;
  readonly outcome: string;
  readonly startingUnits: number;
  readonly survivingUnits: number;
  readonly startingCredits: number;
  readonly startingAlloy: number;
  readonly finalTick: number;
  readonly elapsedBattleTimeSec: number;
  readonly pausedBriefingSec: number;
  readonly exploredCoverageRatio: number;
  readonly allMandatoryReachable: boolean;
  readonly stateHash: string;
  readonly reportHash: string;
  readonly deterministicMatch: boolean;
  readonly zeroPersistentWrites: boolean;
  readonly zeroFuturePlanLeaks: boolean;
}

export interface AureliaMissionForceTimingRow {
  readonly missionId: CampaignMissionId;
  readonly issueNumber: number;
  readonly title: string;
  readonly day: number;
  readonly footprintTiles: readonly [number, number];
  readonly sheetDurationMinutes: readonly [number, number];
  readonly criticalTimingNotes: string;
  readonly standard: AureliaRouteForceSample;
  readonly minimumSurviving: AureliaRouteForceSample;
  readonly timingDeltaTicks: number;
  readonly passed: boolean;
}

export interface AureliaCampaignVerification407Report {
  readonly issueNumber: 407;
  readonly commandId: 'aurelia';
  readonly fullDiscoveryRun: AureliaCampaignPlaythroughReport;
  readonly missedDiscoveryRun: AureliaCampaignPlaythroughReport;
  readonly continuityAudit: AureliaContinuityAndSpoilerAudit;
  readonly checkpointReplayResume: AureliaCheckpointReplayResumeProof;
  readonly finaleHandoff: AureliaFinaleHandoffComparison;
  readonly routeTimingMatrix: readonly AureliaMissionForceTimingRow[];
  readonly overallPassed: boolean;
  readonly errors: readonly string[];
}

const OTHER_COMMANDS = CAMPAIGN_COMMAND_ORDER.filter((c) => c !== 'aurelia');

const AURELIA_TIMING_NOTES: Readonly<Partial<Record<CampaignMissionId, string>>> = Object.freeze({
  'aurelia-01':
    'Quiet opening without countdown; tipped-cart tether recovery; dinner-bell raider diversion; mandatory 05:17 exposure.',
  'aurelia-02':
    'First raid delayed past 1,600-credit payout; 2-min stored warmth buffer; 15s lamp drain; 20s zero-lamp frost recovery.',
  'aurelia-03':
    'Convoy begins after 1st cell green + vehicle at C3; ~100s return circuit; zero clock burn on June inspection; early recall before D4.',
  'aurelia-04':
    '~45s traffic per toll booth (4 stops); 15s cold-store cheese run; 90s continuous print defense (stop-4 whistle still earns full copy).',
  'aurelia-05':
    'Five Pentad rail arrivals (0:30, 1:50, 2:20, 3:10, 4:05); one-shot +50s hotel relief loop; 45s rear-car white-front margin.',
  'aurelia-06':
    '23.5s Starship + Super Heavy flight & Mechazilla catch (~10s payload release); 2 orbital sweeps (3/4 final pass dark); calibration drum fallback.',
  'aurelia-07':
    'Three Spire stages (100 power demand, Wonder countdown disabled); +30s observer buffer on balanced drum; 45s Broadcast Court transmit hold.',
  'aurelia-08':
    '4-seat Halo Barge airlift (<=20-tile paired aprons, 25s cooldown); staggered 60s/90s/120s cradle pulls; grounded school-stair fallback.',
  'aurelia-09':
    '04:46 Rustborn handoff -> 11s overlapping dome roof (11 panes across 10-tile B3-A4 span, 25s cool, floating water recovery) -> 04:55 Ironbloom handoff.',
});

function plansEqual(a: CampaignChapterPlans, b: CampaignChapterPlans): boolean {
  return computeCanonicalHash(a) === computeCanonicalHash(b);
}

function areOtherCommandsFresh(store: CampaignProfileStore): boolean {
  for (const cmd of OTHER_COMMANDS) {
    const p = store.commands[cmd];
    if (
      p.completedMissionIds.length !== 0 ||
      p.unlockedMissionIds.length !== 1 ||
      p.paidSideJobRewardIds.length !== 0 ||
      Object.keys(p.localStoryFlags).length !== 0 ||
      p.discoveries.length !== 0 ||
      p.archiveItemIds.length !== 0 ||
      p.endingUnlocked ||
      p.endingCompleted
    ) {
      return false;
    }
  }
  return true;
}

function executeAureliaMissionForMode(
  mission: AuthoredCampaignMission,
  mode: AureliaCampaignRunMode,
  historyFlags: Readonly<Record<string, boolean | string | number>>
): {
  readonly run: AuthoredMissionRunResult;
  readonly storyFlags: Readonly<Record<string, boolean | string | number>>;
  readonly paidRewards: readonly string[];
  readonly archiveIds: readonly string[];
  readonly broadcasts: readonly CampaignBroadcastId[];
} {
  const full = mode === 'full_discovery';
  const catalogMission = getCampaignMission(mission.missionId)!;
  const paidRewards = full && catalogMission.sideJob ? [catalogMission.sideJob.rewardId] : [];
  const broadcasts: CampaignBroadcastId[] = [];
  if (mission.missionId === 'aurelia-01') broadcasts.push('opening-film', 'broadcast-1-missing-note');
  if (mission.missionId === 'aurelia-04') broadcasts.push('broadcast-2-after-four');
  if (mission.missionId === 'aurelia-07') broadcasts.push('broadcast-3-public-hearing');

  const archiveIds: string[] = [];
  if (full) {
    const dayPress = PRESS_EDITIONS.find((p) => p.inWorldDay === catalogMission.day);
    if (dayPress) archiveIds.push(dayPress.itemId);
  }

  switch (mission.missionId) {
    case 'aurelia-01': {
      const res = rehearseAurelia01HarborLanding({
        coupesUsed: full ? 2 : 1,
        flagPhotoFraming: full ? 'wide-shot-stevedore-tour' : 'cropped-flag-only',
        recoverTippedCart: true,
      });
      return {
        run: res.run,
        storyFlags: {
          ...res.run.carryoverFlags,
          'aurelia.m1_flag_photo_framing': full ? 'wide-shot-stevedore-tour' : 'cropped-flag-only',
          'aurelia.m1_cold_store_lead': full,
        },
        paidRewards,
        archiveIds,
        broadcasts,
      };
    }
    case 'aurelia-02': {
      const res = rehearseAurelia02NurseryGrid({
        shadeOutcome: full ? 'umbrellas_opened' : 'scorched_painters_cart',
        residualHeatSecondsRemaining: full ? 4 : 1.5,
        historyFlags,
      });
      return { run: res.run, storyFlags: res.run.carryoverFlags, paidRewards, archiveIds, broadcasts };
    }
    case 'aurelia-03': {
      const res = rehearseAurelia03VitrixBasin({
        recallMode: full ? 'early_before_D4' : 'finish_at_last_garden',
        submergedDriverMode: full ? 'last_stop_farewell_card' : 'lift_early_deep_tank',
      });
      return { run: res.run, storyFlags: res.run.carryoverFlags, paidRewards, archiveIds, broadcasts };
    }
    case 'aurelia-04': {
      const res = rehearseAurelia04HarborExchange({
        stopBoarded: full ? 4 : 3,
        cheesesRoutedCleanly: full,
        historyFlags,
      });
      return {
        run: res.run,
        storyFlags: {
          ...res.run.carryoverFlags,
          'aurelia.m4_cold_store_drain_photo': full,
          'aurelia.m4_black_dog_cleared_crowd': !full,
        },
        paidRewards,
        archiveIds,
        broadcasts,
      };
    }
    case 'aurelia-05': {
      const res = rehearseAurelia05PentadRiskPool({
        conversionMethod: full ? 'garden_bench_floor' : 'hotel_service_freight_lift',
        simulateFailedProjector: !full,
      });
      return { run: res.run, storyFlags: res.run.carryoverFlags, paidRewards, archiveIds, broadcasts };
    }
    case 'aurelia-06': {
      const res = rehearseAurelia06TerraceMesa({
        padCoord: full ? 'C4' : 'B4',
        weatherPlateOutcome: full ? 'unfogged_honeymoon_cloud' : 'fogged_silver_handbill',
        useCalibrationDrum: !full,
      });
      return { run: res.run, storyFlags: res.run.carryoverFlags, paidRewards, archiveIds, broadcasts };
    }
    case 'aurelia-07': {
      const res = rehearseAurelia07TheDraw({
        copperBirdOutcome: full ? 'balanced_five_observers' : 'june_hand_draw',
        visit2LimoDriven: full,
        survivingTraysAtVote: full ? 3 : 1,
      });
      return { run: res.run, storyFlags: res.run.carryoverFlags, paidRewards, archiveIds, broadcasts };
    }
    case 'aurelia-08': {
      const res = rehearseAurelia08GoingConcern({
        captureOrder: full ? 'fleet_then_record' : 'record_then_fleet',
        groundedFleet: !full,
        portraitOutcome: full ? 'developed_maintenance_lift' : 'ruined_halves_student_door',
        coldStoreDrainPhotoFromM4: historyFlags['aurelia.m4_cold_store_drain_photo'] === true,
      });
      return { run: res.run, storyFlags: res.run.carryoverFlags, paidRewards, archiveIds, broadcasts };
    }
    case 'aurelia-09': {
      const res = rehearseAurelia09ElevenSeconds({
        hotelResponse: full ? 'quiet_passage' : 'raised_blinds_calmed_with_menu',
        simulateMissedSurgeAndWaterDrop: true,
        recoverLecternPlaque: full,
      });
      return { run: res.run, storyFlags: res.run.carryoverFlags, paidRewards, archiveIds, broadcasts };
    }
    default: {
      const fallback = rehearseAuthoredMission(mission, {
        routeId: `${mission.missionId}-${mode}`,
        routeKind: full ? 'standard' : 'no_errand',
        includeSideJob: full,
        historyFlags,
      });
      return { run: fallback, storyFlags: fallback.carryoverFlags, paidRewards, archiveIds, broadcasts };
    }
  }
}

function auditProfilePersistence(
  store: CampaignProfileStore,
  baseStoreBeforeFinal: CampaignProfileStore
): AureliaProfilePersistenceAudit {
  const serialized = serializeCampaignProfileEnvelope(store, { savedAtIso: store.updatedAtIso });
  const serializedValid = isValidCommittedCampaignEnvelope(serialized);
  const parsed = parseAndMigrateCampaignProfiles(serialized, { nowIso: store.updatedAtIso });
  const restored = parsed.store.commands.aurelia;
  const original = store.commands.aurelia;

  const restoredParity =
    JSON.stringify(restored.completedMissionIds) === JSON.stringify(original.completedMissionIds) &&
    JSON.stringify(restored.unlockedMissionIds) === JSON.stringify(original.unlockedMissionIds) &&
    JSON.stringify(restored.homeVisitStates) === JSON.stringify(original.homeVisitStates) &&
    JSON.stringify(restored.earnedPlans) === JSON.stringify(original.earnedPlans) &&
    JSON.stringify(restored.localStoryFlags) === JSON.stringify(original.localStoryFlags) &&
    JSON.stringify(restored.paidSideJobRewardIds) === JSON.stringify(original.paidSideJobRewardIds) &&
    restored.endingUnlocked === original.endingUnlocked &&
    restored.endingCompleted === original.endingCompleted &&
    JSON.stringify(restored.lastFreightCard) === JSON.stringify(original.lastFreightCard);

  const restoredHashMatch = computeCanonicalHash(restored) === computeCanonicalHash(original);

  // Verify torn/interrupted primary write recovers cleanly from committed backup
  const tornPrimary = serializeCampaignProfileEnvelope(store, {
    writeState: 'writing',
    savedAtIso: '2026-11-15T00:00:00.000Z',
  });
  const backupRaw = serializeCampaignProfileEnvelope(baseStoreBeforeFinal, {
    writeState: 'committed',
    savedAtIso: baseStoreBeforeFinal.updatedAtIso,
  });
  const backupRecovery = parseAndMigrateCampaignProfiles(tornPrimary, {
    rawBackup: backupRaw,
    nowIso: '2026-11-15T00:01:00.000Z',
  });
  const interruptedWriteRecoveredFromBackup =
    backupRecovery.status === 'recovered_interrupted_write' &&
    backupRecovery.store.commands.aurelia.completedMissionIds.length ===
      baseStoreBeforeFinal.commands.aurelia.completedMissionIds.length;

  return Object.freeze({
    serializedValid,
    restoredLoadStatus: parsed.status,
    restoredParity,
    restoredHashMatch,
    interruptedWriteRecoveredFromBackup,
    revisionAfterRestore: parsed.store.revision,
  });
}

/**
 * Plays Aurelia chapters 1 through 9 plus all three desk visits from a completely
 * fresh campaign profile store under either `'full_discovery'` or `'missed_discoveries'`.
 */
export function runAureliaFullCampaignPlaythrough(mode: AureliaCampaignRunMode): AureliaCampaignPlaythroughReport {
  const errors: string[] = [];
  let store = createFreshCampaignProfileStore('2026-11-01T05:10:00.000Z');
  const initialProfile = store.commands.aurelia;
  const initialProfileClean =
    initialProfile.completedMissionIds.length === 0 &&
    initialProfile.unlockedMissionIds.length === 1 &&
    initialProfile.unlockedMissionIds[0] === 'aurelia-01' &&
    initialProfile.homeVisitStates['aurelia-visit-1'] === 'locked' &&
    initialProfile.homeVisitStates['aurelia-visit-2'] === 'locked' &&
    initialProfile.homeVisitStates['aurelia-visit-3'] === 'locked' &&
    !initialProfile.endingUnlocked &&
    !initialProfile.endingCompleted &&
    Object.keys(initialProfile.localStoryFlags).length === 0;
  if (!initialProfileClean) errors.push(`${mode}: initial Aurelia profile not clean`);

  const chapters: AureliaChapterProgressSnapshot[] = [];
  const visits: AureliaVisitProgressSnapshot[] = [];
  let storeBeforeEnding = store;

  for (let i = 0; i < AURELIA_MISSIONS.length; i++) {
    const authored = AURELIA_MISSIONS[i];
    const catalogMission = getCampaignMission(authored.missionId)!;
    const chapterIndex = catalogMission.index;
    const timestampIso = `2026-11-${String(catalogMission.day).padStart(2, '0')}T12:00:00.000Z`;

    // Start run through profiles.ts to verify activeRun tracking + chapter plan clamping
    const started = startCampaignRun(store, {
      commandId: 'aurelia',
      kind: 'mission',
      scenarioId: authored.missionId,
      runId: `au407-${mode}-${authored.missionId}`,
      difficulty: 'standard',
      timestampIso,
    });
    store = started.store;

    const executed = executeAureliaMissionForMode(authored, mode, store.commands.aurelia.localStoryFlags);
    if (executed.run.report.outcome !== 'victory') {
      errors.push(`${mode}:${authored.missionId}: expected victory, got ${executed.run.report.outcome}`);
    }

    const discoveries: Array<{
      id: string;
      kind: 'witnessed';
      title: string;
      summary: string;
      missionId: string;
      coord: (typeof authored.discoveries)[number]['coord'];
    }> = [];
    if (mode === 'full_discovery') {
      for (const item of authored.discoveries) {
        discoveries.push({
          coord: item.coord,
          id: item.id,
          kind: 'witnessed',
          missionId: authored.missionId,
          summary: item.summary,
          title: item.label,
        });
      }
    }

    const victory = recordMissionVictory(store, {
      missionId: authored.missionId,
      difficulty: 'standard',
      durationSec: Math.round(executed.run.report.elapsedBattleTimeSec) + 300 + chapterIndex * 45,
      paidSideJobRewardIds: executed.paidRewards,
      discoveries,
      archiveItemIds: executed.archiveIds,
      storyFlags: executed.storyFlags,
      viewedBroadcastIds: executed.broadcasts,
      timestampIso,
    });
    store = victory.store;

    const highestChapter = (chapterIndex < 9 ? chapterIndex + 1 : 9) as CampaignMissionIndex;
    const canonicalEarned = buildChapterPlansForMission('aurelia', highestChapter);
    const earnedPlansMatchCanonical = plansEqual(victory.profile.earnedPlans, canonicalEarned);
    const ch1Replay = resolvePlaySessionPlans(victory.profile, { kind: 'mission', missionId: 'aurelia-01' });
    const replayChapter1Restricted =
      ch1Replay.isReplay &&
      ch1Replay.activePlans.maxYardTier === 0 &&
      ch1Replay.restrictedComparedToStanding === highestChapter > 1;
    const otherCommandsUntouched = areOtherCommandsFresh(store);

    if (!earnedPlansMatchCanonical) errors.push(`${mode}:${authored.missionId}: earned plans diverged`);
    if (executed.run.hiddenFuturePlansLeaked.length > 0) {
      errors.push(`${mode}:${authored.missionId}: future plans leaked`);
    }
    if (!replayChapter1Restricted) errors.push(`${mode}:${authored.missionId}: Ch1 replay limit check failed`);
    if (!otherCommandsUntouched) errors.push(`${mode}:${authored.missionId}: other commands mutated`);

    chapters.push(
      Object.freeze({
        missionId: authored.missionId,
        index: chapterIndex,
        day: catalogMission.day,
        unlockedMissionCount: victory.profile.unlockedMissionIds.length,
        completedMissionCount: victory.profile.completedMissionIds.length,
        newlyUnlockedMissionId: victory.grants.newlyUnlockedMissionId,
        newlyUnlockedHomeVisitId: victory.grants.newlyUnlockedHomeVisitId,
        endingUnlocked: victory.profile.endingUnlocked,
        highestEarnedYardTier: victory.profile.earnedPlans.maxYardTier,
        earnedPlansMatchCanonical,
        hiddenFuturePlanLeaks: executed.run.hiddenFuturePlansLeaked,
        replayChapter1Restricted,
        otherCommandsUntouched,
      })
    );

    // Execute the three between-chapter desk visits at their exact unlock chapters (M1, M4, M7)
    if (chapterIndex === 1) {
      const v1 = rehearseAureliaRoomService({
        store,
        crossLaundryWash: false,
        decline: mode === 'missed_discoveries',
        timestampIso: '2026-11-01T15:00:00.000Z',
      });
      store = v1.store;
      const rec = store.commands.aurelia.homeVisitRecords['aurelia-visit-1'];
      const replayCheck = resolvePlaySessionPlans(store.commands.aurelia, {
        kind: 'home_visit',
        visitId: 'aurelia-visit-1',
      });
      visits.push(
        Object.freeze({
          visitId: 'aurelia-visit-1',
          afterMissionId: 'aurelia-01',
          state: rec.state === 'declined' ? 'declined' : 'completed',
          choiceId: rec.choiceId,
          archivedFromDecline: rec.archivedFromDecline,
          favorsGrantedCount: v1.mission2Favors.length,
          nextMissionResourceLeakClean: v1.nextMissionPlan?.resourceLeakAudit.ok === true,
          replayIsolated: replayCheck.isReplay && replayCheck.chapterIndex === 1,
        })
      );
    } else if (chapterIndex === 4) {
      const v2 = rehearseAureliaVeryBigCar({
        store,
        route: 'carpeted_viaduct',
        removeAshtrays: true,
        decline: mode === 'missed_discoveries',
        timestampIso: '2026-11-05T18:00:00.000Z',
      });
      store = v2.store;
      const rec = store.commands.aurelia.homeVisitRecords['aurelia-visit-2'];
      const replayCheck = resolvePlaySessionPlans(store.commands.aurelia, {
        kind: 'home_visit',
        visitId: 'aurelia-visit-2',
      });
      visits.push(
        Object.freeze({
          visitId: 'aurelia-visit-2',
          afterMissionId: 'aurelia-04',
          state: rec.state === 'declined' ? 'declined' : 'completed',
          choiceId: rec.choiceId,
          archivedFromDecline: rec.archivedFromDecline,
          favorsGrantedCount: v2.mission7Favors.length,
          nextMissionResourceLeakClean: v2.nextMissionPlan?.resourceLeakAudit.ok === true,
          replayIsolated: replayCheck.isReplay && replayCheck.chapterIndex === 4,
        })
      );
    } else if (chapterIndex === 7) {
      const v3 = rehearseAureliaNightAudit({
        store,
        arrangement: 'accept-gale-nameplate',
        decline: mode === 'missed_discoveries',
        timestampIso: '2026-11-10T22:00:00.000Z',
      });
      store = v3.store;
      const rec = store.commands.aurelia.homeVisitRecords['aurelia-visit-3'];
      const replayCheck = resolvePlaySessionPlans(store.commands.aurelia, {
        kind: 'home_visit',
        visitId: 'aurelia-visit-3',
      });
      visits.push(
        Object.freeze({
          visitId: 'aurelia-visit-3',
          afterMissionId: 'aurelia-07',
          state: rec.state === 'declined' ? 'declined' : 'completed',
          choiceId: rec.choiceId,
          archivedFromDecline: rec.archivedFromDecline,
          favorsGrantedCount: v3.mission8Favors.length,
          nextMissionResourceLeakClean: v3.nextMissionPlan?.resourceLeakAudit.ok === true,
          replayIsolated: replayCheck.isReplay && replayCheck.chapterIndex === 7,
        })
      );
    }

    if (chapterIndex === 9) {
      storeBeforeEnding = store;
    }
  }

  // Record Last Lift freight card to complete the Aurelia book
  const liftOption = mode === 'full_discovery' ? 'aurelia-lift-pots' : 'aurelia-lift-children';
  store = recordLastFreightCard(store, {
    commandId: 'aurelia',
    optionId: liftOption,
    timestampIso: '2026-11-12T06:00:00.000Z',
  }).store;

  const persistence = auditProfilePersistence(store, storeBeforeEnding);
  if (!persistence.serializedValid || !persistence.restoredParity || !persistence.restoredHashMatch) {
    errors.push(`${mode}: campaign profile persistence round-trip failed`);
  }
  if (!persistence.interruptedWriteRecoveredFromBackup) {
    errors.push(`${mode}: interrupted-write backup recovery failed`);
  }

  // Verify post-ending archive replay of Visit 2 never mutates standing campaign record
  const postEndingRevisit = revisitAureliaHomePostEnding(store, 'aurelia-visit-2', 'june-drives-personally');
  if (!postEndingRevisit.campaignRecordUnchanged) {
    errors.push(`${mode}: post-ending home archive replay mutated standing record`);
  }

  const chapterProgressionAudit = verifyAureliaChapterProgression();
  if (!chapterProgressionAudit.passed) {
    errors.push(`${mode}: chapter progression audit failed`);
  }

  const otherCommandsIsolated = areOtherCommandsFresh(store);
  if (!otherCommandsIsolated) {
    errors.push(`${mode}: cross-command isolation violated`);
  }

  const finalProfile = store.commands.aurelia;
  const homeCarryForward = resolveAureliaHomeCarryForward(finalProfile, 'post_ending');

  return Object.freeze({
    mode,
    initialProfileClean,
    chapters: Object.freeze(chapters),
    visits: Object.freeze(visits),
    persistence,
    postEndingRevisitUnchanged: postEndingRevisit.campaignRecordUnchanged,
    otherCommandsIsolated,
    homeCarryForward,
    chapterProgressionAudit,
    finalStore: store,
    finalProfile,
    passed: errors.length === 0,
    errors: Object.freeze(errors),
  });
}

function runAureliaKnowledgeGateSpoilerAudit(): AureliaKnowledgeGateSpoilerAudit {
  let visible = false;
  let explored = false;
  const units: CampaignUnitLike[] = [
    { id: 101, type: 'scout', team: 0, x: 10, z: 10, hp: 140, maxHp: 140 },
    { id: 901, type: 'tank', team: 1, x: 40, z: 40, hp: 280, maxHp: 280 },
  ];
  const sim: CampaignKnowledgeSimLike = {
    tick: 120,
    time: 6,
    tileSize: 2,
    fog: {
      isVisible: () => visible,
      isWorldVisible: () => visible,
      isExplored: () => explored,
      isWorldExplored: () => explored,
    },
    units,
    buildings: [],
  };

  const freeSpanClue = {
    id: 'au04-secret-free-span-tail',
    kind: 'contact' as const,
    coord: 'E1' as const,
    x: 40,
    z: 40,
    entityId: 901,
    team: 1,
    shapeLabel: 'Moving convoy outline',
    shapeClass: 'vehicle' as const,
    scanCanRevealShape: false,
    witnessedTitle: 'Sunday rolling suburb on the free span',
    witnessedSummary: 'The entire town is leaving below the highway gantries while the deed office prints.',
    passengerIdentity: 'Mayor Sunday',
    witnessRequirement: { requiresCurrentSight: true as const, maxDistance: 60 },
  };
  const seaGateOrderClue = {
    id: 'au08-secret-dual-signature',
    kind: 'note' as const,
    coord: 'E3' as const,
    x: 42,
    z: 40,
    shapeLabel: 'Vaulted record desk',
    shapeClass: 'structure' as const,
    scanCanRevealShape: false,
    witnessedTitle: 'Dual-signature sea-gate clearance order',
    witnessedSummary: 'Original order countersigned by Orris behind Gale’s shared faceplate.',
    noteText: 'Countersigned clearance for 05:17 Sunken Harbor gate opening.',
    witnessRequirement: { requiresCurrentSight: true as const, maxDistance: 60 },
  };

  let world: CampaignKnowledgeWorld = {
    scenarioId: 'aurelia-04',
    clues: [freeSpanClue, seaGateOrderClue],
    contacts: [],
    structures: [],
    bridges: [],
    publicDispatches: [],
    sensoryCues: [
      {
        id: 'au04-local-clerk-breathless',
        channel: 'voice_line',
        emittedAtTick: 120,
        emittedAtSimSec: 6,
        x: 40,
        z: 40,
        coord: 'E1',
        sourceEntityId: 901,
        sourceTeam: 1,
        audioCueId: 'voice:director:au08-pre-change-gale',
        soundDescription: 'Clerk reading escaping free-span registrations out of breath.',
        verbatimText: 'Town convoy escaping over free span near E1.',
      },
    ],
    teamLedgers: {},
  };

  const viewer = createCampaignKnowledgeViewer({ mode: 'player', viewerTeam: 0 });
  const hudHidden = projectCampaignHudObservation(sim, world, viewer);
  const audioHidden = projectCampaignAudioObservation(sim, world, viewer);
  const captionsHidden = projectCampaignCaptionObservation(sim, world, viewer);
  const inspHidden = getCampaignEntityInspectorView(
    sim,
    { id: 901, kind: 'unit', type: 'tank', team: 1, x: 40, z: 40, hp: 280, maxHp: 280 },
    world,
    viewer
  );

  const unwitnessedCluesHidden =
    hudHidden.currentSight.clues.length === 0 && hudHidden.rememberedScene.witnessedClues.length === 0;
  const unwitnessedAudioBlocked = audioHidden.cues.length === 0;
  const unwitnessedCaptionsBlocked = captionsHidden.captions.length === 0;
  const unwitnessedInspectorConcealed = !inspHidden.visible && inspHidden.passengerIdentity === null;

  // Move friendly Aurelia Coupe into sight & witness both clues
  visible = true;
  explored = true;
  units[0] = { id: 101, type: 'scout', team: 0, x: 40, z: 40, hp: 140, maxHp: 140 };
  const initialLedger: CampaignTeamKnowledgeLedger = {
    team: 0,
    rememberedStructures: {},
    rememberedBridges: {},
    witnessedClues: {},
    knownRumors: [],
  };
  const nextLedger = advanceCampaignKnowledgeLedger(initialLedger, sim, world, viewer);
  world = { ...world, teamLedgers: { 0: nextLedger } };
  const hudWitnessed = projectCampaignHudObservation(sim, world, viewer);
  const witnessedRevealClean =
    hudWitnessed.currentSight.clues.length === 2 &&
    hudWitnessed.currentSight.clues.every(
      (c) => c.discoveryMode === 'witnessed_discovery' && c.witnessedTitle !== null
    );

  // Confirm Day 12 public dispatches never grant remote FoW sight or live coordinates
  const dispatches = buildWitnessedDispatchesForCommand('aurelia');
  const publicProj = createWitnessedDispatchPublicBroadcasts(dispatches.otherLegDispatches, 240, 12);
  const day12RemoteSightBlocked =
    dispatches.otherLegDispatches.every((d) => !d.grantsRemoteSight && d.liveTacticalSightCoords.length === 0) &&
    publicProj.dispatches.length === 4 &&
    publicProj.sensoryCues.every((c) => c.x === undefined && c.z === undefined);

  return Object.freeze({
    unwitnessedCluesHidden,
    unwitnessedAudioBlocked,
    unwitnessedCaptionsBlocked,
    unwitnessedInspectorConcealed,
    witnessedRevealClean,
    day12RemoteSightBlocked,
    passed:
      unwitnessedCluesHidden &&
      unwitnessedAudioBlocked &&
      unwitnessedCaptionsBlocked &&
      unwitnessedInspectorConcealed &&
      witnessedRevealClean &&
      day12RemoteSightBlocked,
  });
}

function runAureliaArchiveVisibilityAudit(): readonly AureliaArchiveVisibilityStage[] {
  const day1Press = PRESS_EDITIONS[0];
  const day5Press = PRESS_EDITIONS[4];
  const day10Press = PRESS_EDITIONS[9];
  const day12Press = PRESS_EDITIONS[11];
  const postFractureItem = getArchiveItemsByCollection('city/after')[0];

  let ledger = createArchiveLedger('aurelia');
  const stages: AureliaArchiveVisibilityStage[] = [];

  const checkStage = (
    stageLabel: string,
    context: ArchiveReaderContext,
    discoverItemId: string | null,
    forbiddenFutureItem: (typeof PRESS_EDITIONS)[number] | null,
    expectPostFractureHidden: boolean
  ): void => {
    if (discoverItemId) {
      const rec = recordArchiveEncounter(ledger, { itemId: discoverItemId, context });
      ledger = rec.ledger;
    }
    const view = projectArchiveReaderView(ledger, context);
    const futureDayBlocked = forbiddenFutureItem ? !canDiscoverArchiveItemPrimary(forbiddenFutureItem, context) : true;
    const postFractureAllowed = canDiscoverArchiveItemPrimary(postFractureItem, context);
    const postFractureHiddenBeforeEnding = expectPostFractureHidden ? !postFractureAllowed : postFractureAllowed;
    let authorNoteLeakCount = 0;
    for (const entry of view.entries) {
      authorNoteLeakCount += findAuthorNoteLeaks(entry.silentReadingText).length;
      authorNoteLeakCount += findAuthorNoteLeaks(entry.audioDescription).length;
    }
    const passed = futureDayBlocked && postFractureHiddenBeforeEnding && authorNoteLeakCount === 0;
    stages.push(
      Object.freeze({
        stageLabel,
        effectiveDay: view.effectiveDay,
        fractureCompleted: context.fractureCompleted,
        replayMissionId: view.replayMissionId,
        visibleEncounterCount: view.entries.length,
        hiddenFutureEncounterCount: view.hiddenFutureEncounterCount,
        futureDayBlocked,
        postFractureHiddenBeforeEnding,
        authorNoteLeakCount,
        passed,
      })
    );
  };

  checkStage(
    'Day 1 (after M1)',
    { commandId: 'aurelia', currentDay: 1, fractureCompleted: false, completedMissionIds: ['aurelia-01'] },
    day1Press.itemId,
    day5Press,
    true
  );
  checkStage(
    'Day 5 (after M4)',
    {
      commandId: 'aurelia',
      currentDay: 5,
      fractureCompleted: false,
      completedMissionIds: ['aurelia-01', 'aurelia-02', 'aurelia-03', 'aurelia-04'],
    },
    day5Press.itemId,
    day10Press,
    true
  );
  checkStage(
    'Day 10 (after M7)',
    {
      commandId: 'aurelia',
      currentDay: 10,
      fractureCompleted: false,
      completedMissionIds: [
        'aurelia-01',
        'aurelia-02',
        'aurelia-03',
        'aurelia-04',
        'aurelia-05',
        'aurelia-06',
        'aurelia-07',
      ],
    },
    day10Press.itemId,
    day12Press,
    true
  );
  checkStage(
    'Day 12 (pre-Fracture)',
    {
      commandId: 'aurelia',
      currentDay: 12,
      fractureCompleted: false,
      completedMissionIds: AURELIA_MISSIONS.map((m) => m.missionId),
    },
    day12Press.itemId,
    null,
    true
  );
  checkStage(
    'Post-Fracture (city/after unlocked)',
    {
      commandId: 'aurelia',
      currentDay: 'post-fracture',
      fractureCompleted: true,
      completedMissionIds: AURELIA_MISSIONS.map((m) => m.missionId),
    },
    postFractureItem.itemId,
    null,
    false
  );
  // Early-chapter replay cap: replaying M1 hides Days 5/10/12 + post-Fracture encounters!
  checkStage(
    'Replay M1 cap (spoiler isolation)',
    {
      commandId: 'aurelia',
      currentDay: 'post-fracture',
      replayMissionId: 'aurelia-01',
      fractureCompleted: true,
      completedMissionIds: AURELIA_MISSIONS.map((m) => m.missionId),
    },
    null,
    day5Press,
    true
  );

  return Object.freeze(stages);
}

function runAureliaBroadcastAlignmentAudit(): AureliaBroadcastAlignmentAudit {
  const player = new CampaignBroadcastPlayer({ defaultCommandId: 'aurelia' });

  const opening = player.play('opening-film', { commandId: 'aurelia' });
  player.skip();
  const b1 = player.play('broadcast-1-missing-note', { commandId: 'aurelia' });
  player.skip();
  const b2 = player.play('broadcast-2-after-four', { commandId: 'aurelia' });
  player.skip();

  // Broadcast 3 before Stage 3 -> signal interrupted, vote NOT delivered
  const b3Delayed = resolveBroadcastScript('broadcast-3-public-hearing', 'aurelia', {
    aureliaSpireStage: 2,
    aureliaVisit2LimoDriven: true,
  });
  // Broadcast 3 at Stage 3 with Visit 2 driven personally vs declined
  const b3Visited = player.play('broadcast-3-public-hearing', {
    commandId: 'aurelia',
    aureliaSpireStage: 3,
    aureliaVisit2LimoDriven: true,
  });
  player.skip();
  const b3Declined = resolveBroadcastScript('broadcast-3-public-hearing', 'aurelia', {
    aureliaSpireStage: 3,
    aureliaVisit2LimoDriven: false,
  });

  // Replay Broadcast 1 and verify zero duplicate order dispatch
  const dispatchesBeforeReplay = player.getDispatchHistory().length;
  player.replay('broadcast-1-missing-note', { commandId: 'aurelia' });
  player.skip();
  const duplicateOrderDispatchBlocked = player.getDispatchHistory().length === dispatchesBeforeReplay;

  const openingHorizonIntact =
    opening.horizonState === 'intact' &&
    b1.horizonState === 'intact' &&
    b2.horizonState === 'intact' &&
    b3Visited.horizonState === 'intact';
  const b1LevelMeterTwoNote =
    b1.perspective.chimeCueId === 'chime:2note:aurelia' &&
    b1.beats.some((beat) => beat.visualOverlay === 'aurelia_level_meter');
  const b2ViaductLogged = b2.briefing.mandatoryClues.some((c) => c.text.toLowerCase().includes('stop number'));
  const b3DelayedBeforeSpireStage3 =
    b3Delayed.signalInterrupted === true &&
    b3Delayed.voteDelivered === false &&
    b3Delayed.beats.some((beat) => beat.id === 'b3-02-aurelia-signal-break');
  const b3ClearedAtSpireStage3 =
    b3Visited.signalInterrupted === false &&
    b3Visited.voteDelivered === true &&
    b3Visited.beats.some((beat) => beat.id === 'b3-02-aurelia-spire-restored');

  const visitedSweeperLine = b3Visited.beats.find((b) => b.id === 'b3-06-very-big-car')?.turns[0]?.line ?? '';
  const declinedSweeperLine = b3Declined.beats.find((b) => b.id === 'b3-06-very-big-car')?.turns[0]?.line ?? '';
  const b3SweeperVisitedMatches = visitedSweeperLine.toLowerCase().includes('greets you by name');
  const b3SweeperDeclinedMatches =
    declinedSweeperLine === 'Somebody sent a very big car.' && !declinedSweeperLine.toLowerCase().includes('name');

  return Object.freeze({
    openingHorizonIntact,
    b1LevelMeterTwoNote,
    b2ViaductLogged,
    b3DelayedBeforeSpireStage3,
    b3ClearedAtSpireStage3,
    b3SweeperVisitedMatches,
    b3SweeperDeclinedMatches,
    duplicateOrderDispatchBlocked,
    passed:
      openingHorizonIntact &&
      b1LevelMeterTwoNote &&
      b2ViaductLogged &&
      b3DelayedBeforeSpireStage3 &&
      b3ClearedAtSpireStage3 &&
      b3SweeperVisitedMatches &&
      b3SweeperDeclinedMatches &&
      duplicateOrderDispatchBlocked,
  });
}

/**
 * Audits all six Aurelia continuity threads across both runs plus live knowledge-gate,
 * archive visibility, and broadcast alignment checks.
 */
export function auditAureliaContinuityAndSpoilers(
  fullRun: AureliaCampaignPlaythroughReport,
  missedRun: AureliaCampaignPlaythroughReport
): AureliaContinuityAndSpoilerAudit {
  const errors: string[] = [];
  const fFlags = fullRun.finalProfile.localStoryFlags;
  const mFlags = missedRun.finalProfile.localStoryFlags;
  const fSweeper = resolveAureliaHearingSweeperOutcome(fullRun.finalProfile);
  const mSweeper = resolveAureliaHearingSweeperOutcome(missedRun.finalProfile);

  const threads: readonly AureliaContinuityThreadEntry[] = Object.freeze([
    Object.freeze({
      threadId: 'gate_photograph' as const,
      label: 'The gate photograph',
      fullDiscoveryEvidence: `05:17 exposure=${String(fFlags['aurelia.m1_photo_0517_captured'])}, framing=${String(fFlags['aurelia.m1_flag_photo_framing'])}, broadcast in M8=${String(fFlags['aurelia.m8_both_signatures_broadcast'])}`,
      missedDiscoveryEvidence: `05:17 exposure=${String(mFlags['aurelia.m1_photo_0517_captured'])}, framing=${String(mFlags['aurelia.m1_flag_photo_framing'])}, broadcast in M8=${String(mFlags['aurelia.m8_both_signatures_broadcast'])}`,
      mandatoryTruthPreserved:
        fFlags['aurelia.m1_photo_0517_captured'] === true &&
        mFlags['aurelia.m1_photo_0517_captured'] === true &&
        fFlags['aurelia.m1_photo_0517_timestamp'] === '05:17' &&
        mFlags['aurelia.m1_photo_0517_timestamp'] === '05:17' &&
        fFlags['aurelia.m8_both_signatures_broadcast'] === true &&
        mFlags['aurelia.m8_both_signatures_broadcast'] === true,
      variantDivergenceVerified:
        fFlags['aurelia.m1_flag_photo_framing'] === 'wide-shot-stevedore-tour' &&
        mFlags['aurelia.m1_flag_photo_framing'] === 'cropped-flag-only',
      passed:
        fFlags['aurelia.m1_photo_0517_captured'] === true &&
        mFlags['aurelia.m1_photo_0517_captured'] === true &&
        fFlags['aurelia.m1_flag_photo_framing'] === 'wide-shot-stevedore-tour' &&
        mFlags['aurelia.m1_flag_photo_framing'] === 'cropped-flag-only' &&
        fFlags['aurelia.m8_both_signatures_broadcast'] === true &&
        mFlags['aurelia.m8_both_signatures_broadcast'] === true,
    }),
    Object.freeze({
      threadId: 'cold_store' as const,
      label: 'Cold store',
      fullDiscoveryEvidence: `M1 lead=${String(fFlags['aurelia.m1_cold_store_lead'])}, M4 drain photo=${String(fFlags['aurelia.m4_cold_store_drain_photo'])}, M8 broadcast=${String(fFlags['aurelia.m8_both_signatures_broadcast'])}`,
      missedDiscoveryEvidence: `M1 lead=${String(mFlags['aurelia.m1_cold_store_lead'])}, M4 drain photo=${String(mFlags['aurelia.m4_cold_store_drain_photo'])}, black dog fallback=${String(mFlags['aurelia.m4_black_dog_cleared_crowd'])}`,
      mandatoryTruthPreserved:
        fFlags['aurelia.m4_sunday_escaped_free_span'] === true &&
        mFlags['aurelia.m4_sunday_escaped_free_span'] === true &&
        mFlags['aurelia.m8_both_signatures_broadcast'] === true,
      variantDivergenceVerified:
        fFlags['aurelia.m1_cold_store_lead'] === true &&
        fFlags['aurelia.m4_cold_store_drain_photo'] === true &&
        mFlags['aurelia.m1_cold_store_lead'] === false &&
        mFlags['aurelia.m4_cold_store_drain_photo'] === false &&
        mFlags['aurelia.m4_black_dog_cleared_crowd'] === true,
      passed:
        fFlags['aurelia.m1_cold_store_lead'] === true &&
        fFlags['aurelia.m4_cold_store_drain_photo'] === true &&
        mFlags['aurelia.m1_cold_store_lead'] === false &&
        mFlags['aurelia.m4_cold_store_drain_photo'] === false &&
        mFlags['aurelia.m4_sunday_escaped_free_span'] === true,
    }),
    Object.freeze({
      threadId: 'sweeper' as const,
      label: 'Sweeper',
      fullDiscoveryEvidence: `route=${fSweeper.routeTaken}, knowsName=${String(fSweeper.sweeperKnowsDirectorName)}, micPath=${String(fSweeper.clearsPathToMicrophone)}, cue=${fSweeper.broadcast3VoiceCueId}`,
      missedDiscoveryEvidence: `route=${mSweeper.routeTaken}, knowsName=${String(mSweeper.sweeperKnowsDirectorName)}, micPath=${String(mSweeper.clearsPathToMicrophone)}, cue=${mSweeper.broadcast3VoiceCueId}`,
      mandatoryTruthPreserved: fSweeper.limoRearWindowScratched && mSweeper.limoRearWindowScratched,
      variantDivergenceVerified:
        fSweeper.visitedPersonally &&
        fSweeper.clearsPathToMicrophone &&
        fSweeper.broadcast3VoiceCueId === 'voice:sweeper:b3-visited-by-june' &&
        !mSweeper.visitedPersonally &&
        !mSweeper.clearsPathToMicrophone &&
        mSweeper.broadcast3VoiceCueId === 'voice:sweeper:b3-missed-visit' &&
        mSweeper.missedVisitBarkCueId === 'voice:june:optional-missed-visit-audit',
      passed:
        fSweeper.limoRearWindowScratched &&
        mSweeper.limoRearWindowScratched &&
        fSweeper.clearsPathToMicrophone &&
        !mSweeper.clearsPathToMicrophone &&
        mSweeper.missedVisitBarkCueId === 'voice:june:optional-missed-visit-audit',
    }),
    Object.freeze({
      threadId: 'draw' as const,
      label: 'Draw',
      fullDiscoveryEvidence: `drum=${String(fFlags['aurelia.m7_ballot_drum'])}, spireStage=${String(fFlags['aurelia.m7_spire_stage_completed'])}, trays=${String(fFlags['aurelia.m7_surviving_trays'])}, receivership=${String(fFlags['aurelia.m7_receivership_filed'])}`,
      missedDiscoveryEvidence: `drum=${String(mFlags['aurelia.m7_ballot_drum'])}, spireStage=${String(mFlags['aurelia.m7_spire_stage_completed'])}, trays=${String(mFlags['aurelia.m7_surviving_trays'])}, receivership=${String(mFlags['aurelia.m7_receivership_filed'])}`,
      mandatoryTruthPreserved:
        fFlags['aurelia.m7_spire_stage_completed'] === 3 &&
        mFlags['aurelia.m7_spire_stage_completed'] === 3 &&
        fFlags['aurelia.m7_broadcast3_cleared'] === true &&
        mFlags['aurelia.m7_broadcast3_cleared'] === true &&
        fFlags['aurelia.m7_receivership_filed'] === true &&
        mFlags['aurelia.m7_receivership_filed'] === true &&
        fFlags['aurelia.m7_parade_cars_reversed'] === true &&
        mFlags['aurelia.m7_parade_cars_reversed'] === true,
      variantDivergenceVerified:
        fFlags['aurelia.m7_ballot_drum'] === 'balanced_five_observers' &&
        mFlags['aurelia.m7_ballot_drum'] === 'june_hand_draw',
      passed:
        fFlags['aurelia.m7_spire_stage_completed'] === 3 &&
        mFlags['aurelia.m7_spire_stage_completed'] === 3 &&
        fFlags['aurelia.m7_receivership_filed'] === true &&
        mFlags['aurelia.m7_receivership_filed'] === true &&
        fFlags['aurelia.m7_ballot_drum'] === 'balanced_five_observers' &&
        mFlags['aurelia.m7_ballot_drum'] === 'june_hand_draw',
    }),
    Object.freeze({
      threadId: 'portrait' as const,
      label: 'Portrait',
      fullDiscoveryEvidence: `M8 booth=${String(fFlags['aurelia.m8_portrait_outcome'])}, Visit 3=${fullRun.homeCarryForward.lodgersArrangement.arrangement}, Gale chair arrives=${String(fullRun.homeCarryForward.hotelChair.arrivesAfterFracture)}`,
      missedDiscoveryEvidence: `M8 booth=${String(mFlags['aurelia.m8_portrait_outcome'])}, grounded fallback=${String(mFlags['aurelia.m8_grounded_stair_fallback_used'])}, Visit 3=${missedRun.homeCarryForward.lodgersArrangement.arrangement}`,
      mandatoryTruthPreserved:
        fullRun.homeCarryForward.hotelChair.arrivesAfterFracture &&
        missedRun.homeCarryForward.hotelChair.arrivesAfterFracture &&
        fFlags['aurelia.m8_cradle_saved'] === true &&
        mFlags['aurelia.m8_cradle_saved'] === true,
      variantDivergenceVerified:
        fFlags['aurelia.m8_portrait_outcome'] === 'developed_maintenance_lift' &&
        mFlags['aurelia.m8_portrait_outcome'] === 'ruined_halves_student_door' &&
        fullRun.homeCarryForward.lodgersArrangement.twoGoldShapesInDawnWindow &&
        !missedRun.homeCarryForward.lodgersArrangement.twoGoldShapesInDawnWindow,
      passed:
        fFlags['aurelia.m8_portrait_outcome'] === 'developed_maintenance_lift' &&
        mFlags['aurelia.m8_portrait_outcome'] === 'ruined_halves_student_door' &&
        fullRun.homeCarryForward.lodgersArrangement.twoGoldShapesInDawnWindow &&
        !missedRun.homeCarryForward.lodgersArrangement.twoGoldShapesInDawnWindow &&
        fFlags['aurelia.m8_cradle_saved'] === true &&
        mFlags['aurelia.m8_cradle_saved'] === true,
    }),
    Object.freeze({
      threadId: 'inherited_voice' as const,
      label: 'The inherited voice',
      fullDiscoveryEvidence: `M8 coverups blank=${String(fFlags['aurelia.m8_coverup_statements_blank'])}, voice=${String(fFlags['aurelia.m8_director_voice_state'])}, M9 native blind docking & plaque=${String(fFlags['aurelia.lectern_plaque_recovered'])}`,
      missedDiscoveryEvidence: `M8 coverups blank=${String(mFlags['aurelia.m8_coverup_statements_blank'])}, voice=${String(mFlags['aurelia.m8_director_voice_state'])}, M9 native blind docking & plaque=${String(mFlags['aurelia.lectern_plaque_recovered'])}`,
      mandatoryTruthPreserved:
        fFlags['aurelia.m8_coverup_statements_blank'] === true &&
        mFlags['aurelia.m8_coverup_statements_blank'] === true &&
        fFlags['aurelia.m8_director_voice_state'] === 'native_unfiltered' &&
        mFlags['aurelia.m8_director_voice_state'] === 'native_unfiltered',
      variantDivergenceVerified:
        fFlags['aurelia.lectern_plaque_recovered'] === true && mFlags['aurelia.lectern_plaque_recovered'] === false,
      passed:
        fFlags['aurelia.m8_director_voice_state'] === 'native_unfiltered' &&
        mFlags['aurelia.m8_director_voice_state'] === 'native_unfiltered' &&
        fFlags['aurelia.m8_coverup_statements_blank'] === true &&
        mFlags['aurelia.m8_coverup_statements_blank'] === true &&
        fFlags['aurelia.lectern_plaque_recovered'] === true &&
        mFlags['aurelia.lectern_plaque_recovered'] === false,
    }),
  ]);

  for (const t of threads) {
    if (!t.passed) errors.push(`continuity:${t.threadId} failed`);
  }

  const knowledgeGate = runAureliaKnowledgeGateSpoilerAudit();
  if (!knowledgeGate.passed) errors.push('knowledgeGate spoiler audit failed');

  const archiveStages = runAureliaArchiveVisibilityAudit();
  for (const st of archiveStages) {
    if (!st.passed) errors.push(`archive:${st.stageLabel} visibility check failed`);
  }
  const replayStage = archiveStages[archiveStages.length - 1];
  if (!replayStage || replayStage.hiddenFutureEncounterCount < 4) {
    errors.push('archive: replay M1 did not hide future encounters');
  }

  const broadcasts = runAureliaBroadcastAlignmentAudit();
  if (!broadcasts.passed) errors.push('broadcasts alignment audit failed');

  return Object.freeze({
    threads,
    knowledgeGate,
    archiveStages,
    broadcasts,
    passed: errors.length === 0,
    errors: Object.freeze(errors),
  });
}

function buildAurelia08CheckpointSim(): {
  readonly sim: CampaignCheckpointSimLike;
  readonly engine: CampaignScenarioEngine;
} {
  const engine = new CampaignScenarioEngine({
    id: 'aurelia-08',
    title: 'Going concern',
    commandId: 'aurelia',
    playerTeam: 0,
    endingRules: { replaceSkirmishEndings: true },
    initialState: {
      phaseId: 'roof-approach',
      roadState: { 'au08-main-ramp-cradle': 'open', 'au08-low-ramp-tow': 'contested' },
      civilianStates: { flight_school_auditor: 'waiting_b1', relay_clerk: 'on_duty' },
      attachedParcels: {},
      publicKnowledgeIds: ['briefing:going-concern'],
      dialogueLineVersions: { portrait_booth: 'unexposed' },
      flags: { fleet_office_taken: false, record_office_taken: false, cradle_towed_off: false },
    },
    objectives: [
      {
        id: 'ferry-auditors',
        title: 'Capture Fleet Allocations and Office of Record',
        priority: 'primary',
        kind: 'capture',
        completeWhen: { kind: 'flag_equals', flag: 'fleet_office_taken', value: true },
        requestCheckpointOnCompleteId: 'aurelia-08:cp:first-office',
      },
      {
        id: 'protect-cradles',
        title: 'Hold last nursery cradle and cancel departure',
        priority: 'primary',
        kind: 'defend',
        prerequisites: ['ferry-auditors'],
        completeWhen: { kind: 'flag_equals', flag: 'record_office_taken', value: true },
      },
    ],
    rewards: [
      {
        id: 'aurelia-08:reward:portrait-concession',
        summary: 'June unmasked lift pass releases third waiting Auditor',
        credits: 0,
        alloy: 200,
      },
    ],
    checkpoints: [
      {
        id: 'aurelia-08:cp:first-office',
        label: 'First office seized before receiver towing party deploys',
        beforeIrreversibleEventId: 'aurelia-08:evt:sea-gate-order-broadcast',
        preservedFields: DEFAULT_CHECKPOINT_PRESERVED_FIELDS,
        preventDuplicateFavorPayout: true,
      },
    ],
    defeatRules: [
      {
        id: 'aurelia-08:defeat:cradle-lost',
        reason: 'Last nursery cradle towed off E2',
        when: { kind: 'flag_equals', flag: 'cradle_towed_off', value: true },
      },
    ],
  });

  let savedTick = 0;
  let savedAlloy = 1850;
  const sim: CampaignCheckpointSimLike = {
    tick: 0,
    time: 0,
    localTeam: 0,
    playerTeam: 0,
    gameOver: false,
    teams: [{ id: 0, defeated: false, surrendered: false, credits: 6300, alloy: 1850 }],
    units: [{ id: 101, type: 'engineer', team: 0, x: 24, z: 18, hp: 110, maxHp: 110 }],
    buildings: [{ id: 1, type: 'yard', team: 0, x: 10, z: 40, hp: 2000, maxHp: 2000, complete: true }],
    campaignRuntime: engine,
    serializeState: () => ({
      v: 1,
      mapgenVersion: 1,
      tick: sim.tick ?? 0,
      savedAlloy: sim.teams?.[0]?.alloy ?? savedAlloy,
      teams: [{ id: 0, defeated: Boolean(sim.teams?.[0]?.defeated), surrendered: false }],
    }),
    restoreState: (snap: Record<string, unknown>) => {
      savedTick = typeof snap.tick === 'number' ? snap.tick : 0;
      savedAlloy = typeof snap.savedAlloy === 'number' ? snap.savedAlloy : 1850;
      sim.tick = savedTick;
      sim.time = savedTick * 0.05;
      if (sim.teams?.[0]) sim.teams[0].alloy = savedAlloy;
      return true;
    },
  };
  attachCampaignChapterRoster(sim, resolveCampaignChapterRoster('aurelia', 8));
  return { sim, engine };
}

/**
 * Proves the complete failure-checkpoint -> earlier-mission replay -> resume-to-victory
 * lifecycle for Aurelia without progress rollback or double-paid rewards.
 */
export function verifyAureliaFailureReplayResume(): AureliaCheckpointReplayResumeProof {
  const errors: string[] = [];

  // Advance a fresh Aurelia profile cleanly through M1..M7 + Visits 1..3 so M8 is active
  let store = createFreshCampaignProfileStore('2026-11-01T05:10:00.000Z');
  for (let i = 1; i <= 7; i++) {
    const mid = makeMissionId('aurelia', i as CampaignMissionIndex);
    const authored = AURELIA_MISSIONS[i - 1];
    const catalogM = getCampaignMission(mid)!;
    store = recordMissionVictory(store, {
      missionId: mid,
      difficulty: 'standard',
      durationSec: 420 + i * 35,
      paidSideJobRewardIds: catalogM.sideJob ? [catalogM.sideJob.rewardId] : [],
      storyFlags: authored.carryover.emittedFlags,
      timestampIso: `2026-11-0${i}T12:00:00.000Z`,
    }).store;
    if (i === 1) store = rehearseAureliaRoomService({ store, timestampIso: '2026-11-01T15:00:00.000Z' }).store;
    if (i === 4) store = rehearseAureliaVeryBigCar({ store, timestampIso: '2026-11-05T15:00:00.000Z' }).store;
    if (i === 7) store = rehearseAureliaNightAudit({ store, timestampIso: '2026-11-10T22:00:00.000Z' }).store;
  }

  // Start Mission 8 active run and reach checkpoint #1 (Fleet office captured + portrait reward paid)
  store = startCampaignRun(store, {
    commandId: 'aurelia',
    kind: 'mission',
    scenarioId: 'aurelia-08',
    runId: 'au407-m8-failure-proof',
    timestampIso: '2026-11-11T08:00:00.000Z',
  }).store;

  const { sim, engine } = buildAurelia08CheckpointSim();
  engine.step();
  sim.tick = engine.simTick;
  sim.time = engine.simSec;
  engine.grantOneTimeReward('aurelia-08:reward:portrait-concession', 'side_job');
  engine.setFlag('fleet_office_taken', true);
  engine.step();
  sim.tick = engine.simTick;
  sim.time = engine.simSec;

  const cpSnap = engine.requestCheckpoint('aurelia-08:cp:first-office');
  if (!cpSnap) errors.push('Mission 8 checkpoint snapshot was not created');

  const bundle = captureCampaignCheckpointBundle(sim, {
    checkpointId: 'aurelia-08:cp:first-office',
    label: 'First office seized before receiver towing party deploys',
    beforeIrreversibleEventId: 'aurelia-08:evt:sea-gate-order-broadcast',
  });
  const serializedBundle = serializeCampaignCheckpointBundle(bundle);
  const verifiedInitial = verifyCampaignCheckpointBundle(serializedBundle, 'aurelia-08');
  let cpStore = createCampaignCheckpointStore();
  cpStore = saveCampaignCheckpointToStore(cpStore, bundle, { serialize: true });

  if (cpSnap) {
    store = updateActiveRunCheckpoint(store, 'aurelia', cpSnap, '2026-11-11T08:15:00.000Z');
  }

  // Trigger Mission 8 failure (last nursery cradle towed off E2)
  engine.setFlag('cradle_towed_off', true);
  engine.step();
  const failureOutcome = engine.outcome;
  if (failureOutcome !== 'defeat') errors.push(`Expected defeat before retry, got ${failureOutcome}`);

  const restartOptions = resolveRestartOptions(cpStore, 'aurelia-08');
  const restartOffersCheckpointAndFresh =
    restartOptions.options.includes('last_viable_checkpoint') &&
    restartOptions.options.includes('fresh_mission_restart') &&
    restartOptions.lastViableCheckpoint !== null;

  // Replay earlier Mission 4 ("High water mark") before resuming Mission 8
  const m4ReplayRoster = resolvePlaySessionPlans(store.commands.aurelia, { kind: 'mission', missionId: 'aurelia-04' });
  const earlierReplayChapter4Restricted =
    m4ReplayRoster.isReplay &&
    m4ReplayRoster.chapterIndex === 4 &&
    m4ReplayRoster.activePlans.maxYardTier === 2 &&
    m4ReplayRoster.standingEarnedPlans.maxYardTier === 4 &&
    m4ReplayRoster.restrictedComparedToStanding;

  const m4Catalog = getCampaignMission('aurelia-04')!;
  const m4ReplayResult = recordMissionVictory(store, {
    missionId: 'aurelia-04',
    difficulty: 'hard',
    durationSec: 610,
    paidSideJobRewardIds: m4Catalog.sideJob ? [m4Catalog.sideJob.rewardId] : [],
    storyFlags: { 'aurelia.m4_cold_store_drain_photo': false },
    timestampIso: '2026-11-11T08:40:00.000Z',
  });
  store = m4ReplayResult.store;

  const afterReplayProfile = store.commands.aurelia;
  const laterProgressIntactAfterEarlierReplay =
    afterReplayProfile.completedMissionIds.length === 7 &&
    afterReplayProfile.unlockedMissionIds.includes('aurelia-08') &&
    afterReplayProfile.earnedPlans.maxYardTier === 4 &&
    afterReplayProfile.homeVisitStates['aurelia-visit-2'] === 'completed' &&
    afterReplayProfile.homeVisitStates['aurelia-visit-3'] === 'completed' &&
    afterReplayProfile.activeRun?.scenarioId === 'aurelia-08';

  const earlierStoryFlagsPreserved = afterReplayProfile.localStoryFlags['aurelia.m4_cold_store_drain_photo'] === true;
  const earlierDuplicateRewardBlocked =
    m4ReplayResult.grants.newlyPaidSideJobRewardIds.length === 0 &&
    m4ReplayResult.grants.blockedDuplicateSideJobRewardIds.includes(m4Catalog.sideJob!.rewardId);

  const verifiedAfterReplay = verifyCampaignCheckpointBundle(serializedBundle, 'aurelia-08');
  const savedCheckpointStillValidAfterReplay = verifiedAfterReplay.ok;

  // Load saved failure checkpoint and resume Mission 8 to victory
  const restored = restoreCampaignCheckpointBundle(sim, serializedBundle, {
    expectedMissionId: 'aurelia-08',
    isRetry: true,
  });
  if (!restored.ok) errors.push(`Checkpoint restore failed: ${restored.message}`);

  const resumedAttemptNumber = engine.attemptNumber;
  // Attempt to double-pay portrait reward after retry -> must be rejected
  const duplicateGrantAttempt = engine.grantOneTimeReward('aurelia-08:reward:portrait-concession', 'side_job');
  const duplicateRewardBlockedOnResume =
    !duplicateGrantAttempt.granted &&
    duplicateGrantAttempt.alreadyPaid &&
    restored.ok &&
    restored.blockedDuplicateRewardIds.includes('aurelia-08:reward:portrait-concession');

  // Finish remaining primary objective -> victory
  engine.setFlag('record_office_taken', true);
  engine.step();
  const resumedToVictory = engine.outcome === 'victory';

  const m8Victory = recordMissionVictory(store, {
    missionId: 'aurelia-08',
    difficulty: 'standard',
    durationSec: 1180,
    storyFlags: AURELIA_08_MISSION.carryover.emittedFlags,
    timestampIso: '2026-11-11T09:15:00.000Z',
  });
  const unlocksMission09 = m8Victory.grants.newlyUnlockedMissionId === 'aurelia-09';

  const checks: readonly [boolean, string][] = [
    [verifiedInitial.ok, 'initial checkpoint failed verification'],
    [restartOffersCheckpointAndFresh, 'restart options missing checkpoint or fresh start'],
    [earlierReplayChapter4Restricted, 'Ch4 replay did not restore Ch4 historical limits'],
    [laterProgressIntactAfterEarlierReplay, 'earlier replay corrupted later campaign progress'],
    [earlierStoryFlagsPreserved, 'earlier replay overwrote standing M4 story flags'],
    [earlierDuplicateRewardBlocked, 'earlier replay double-paid M4 side job reward'],
    [savedCheckpointStillValidAfterReplay, 'M8 checkpoint invalidated by earlier M4 replay'],
    [resumedAttemptNumber >= 2, 'resumed attemptNumber did not increment'],
    [duplicateRewardBlockedOnResume, 'duplicate portrait reward was not blocked on resume'],
    [resumedToVictory, 'resumed M8 did not reach victory'],
    [unlocksMission09, 'completing resumed M8 did not unlock M9'],
  ];
  for (const [ok, msg] of checks) {
    if (!ok) errors.push(msg);
  }

  return Object.freeze({
    currentMissionId: 'aurelia-08',
    replayedEarlierMissionId: 'aurelia-04',
    savedCheckpointVerified: verifiedInitial.ok,
    failureOutcome,
    restartOffersCheckpointAndFresh,
    earlierReplayChapter4Restricted,
    laterProgressIntactAfterEarlierReplay,
    earlierStoryFlagsPreserved,
    earlierDuplicateRewardBlocked,
    savedCheckpointStillValidAfterReplay,
    resumedAttemptNumber,
    duplicateRewardBlockedOnResume,
    resumedToVictory,
    unlocksMission09,
    passed: errors.length === 0,
    errors: Object.freeze(errors),
  });
}

function runAureliaLastLiftForMode(
  runReport: AureliaCampaignPlaythroughReport,
  optionId: 'aurelia-lift-pots' | 'aurelia-lift-children'
): AureliaLastLiftHandoffSnapshot {
  const profile = runReport.finalProfile;
  const rawCarryover = resolveLastLiftCarryover(undefined, profile);
  const visit3Declined = profile.homeVisitStates['aurelia-visit-3'] === 'declined';
  const expectedLodgerNameplate = runReport.homeCarryForward.lodgersArrangement.twoGoldShapesInDawnWindow;

  // When Visit 3 was declined (archived without choice flags), pass explicit hotelLodgersGaleNameplate
  // derived from Aurelia's home carry-forward summary so the epilogue reflects the declined visit accurately.
  const controller = new LastLiftDeliveryController({
    playerCommandId: 'aurelia',
    profile,
    carryover: visit3Declined ? { hotelLodgersGaleNameplate: expectedLodgerNameplate } : undefined,
    dockedAtIso: '2026-11-12T05:05:00.000Z',
  });

  const roadSpec = controller.getRoadLiftSpec();
  const groups = controller.getAvailableGroups();
  const strictlyTwoAureliaOptions =
    groups.length === 2 && groups[0].optionId === 'aurelia-lift-pots' && groups[1].optionId === 'aurelia-lift-children';
  const otherRoadReject = controller.reserveGroup('ironbloom-lift-dies');

  controller.listenToGroup('aurelia-lift-pots');
  controller.listenToGroup('aurelia-lift-children');
  const otherOption = optionId === 'aurelia-lift-pots' ? 'aurelia-lift-children' : 'aurelia-lift-pots';
  controller.reserveGroup(otherOption);
  const reversed = controller.reserveGroup(optionId);
  const reservationReversedBeforeBell = reversed.ok && reversed.reversedFromOptionId === otherOption;

  const bell = controller.ringFreightBell({
    optionId,
    explicitBellRing: true,
    profileStore: runReport.finalStore,
    isReplay: true,
    timestampIso: '2026-11-12T05:10:00.000Z',
  });
  controller.advance(LAST_LIFT_ASCENT_DURATION_MS + 100);
  const reveal = controller.revealBrokenWorldInReflection();
  controller.proceedToEpilogue();

  // Advance across all 3 epilogue stages (each <= 15s)
  for (let s = 0; s < 5; s++) {
    controller.advance(15_000);
  }
  const epilogueProgress = controller.getEpilogueProgress();
  const stages = controller.getEpilogueStages();
  const epilogueStageOrderMatch =
    epilogueProgress.allStagesCompleted &&
    epilogueProgress.firedStageOrder.join(',') === LAST_LIFT_EPILOGUE_STAGE_ORDER.join(',');

  const menuRes = controller.completeAndReturnToMenu({
    profileStore: bell.profileStore ?? runReport.finalStore,
    isReplay: true,
    timestampIso: '2026-11-12T05:25:00.000Z',
  });

  return Object.freeze({
    mode: runReport.mode,
    optionId,
    roadName: roadSpec.roadName,
    gridCoord: roadSpec.gridCoord,
    strictlyTwoAureliaOptions,
    otherRoadOptionRejected: !otherRoadReject.ok,
    galeGuestChairArrives: controller.getCarryover().galeGuestChairArrives,
    profileCarryoverLecternPlaque: rawCarryover.lecternPlaqueRecovered,
    resolvedHotelLodgersNameplate: controller.getCarryover().hotelLodgersGaleNameplate,
    declinedVisit3FallbackNoted: visit3Declined && rawCarryover.hotelLodgersGaleNameplate !== expectedLodgerNameplate,
    reservationReversedBeforeBell,
    ascentCompleted: controller.getWorldRevealState().brokenWorldRevealed || reveal.ok,
    brokenWorldRevealed: reveal.ok && controller.getWorldRevealState().brokenWorldRevealed,
    epilogueStageOrderMatch,
    closingBeatKind: stages?.[2]?.closingBeatKind ?? 'missing',
    manifestCommitted: bell.ok && bell.freightCard !== null,
    returnedToMenuClean: menuRes.ok && menuRes.skirmishRulesUntouched,
  });
}

/**
 * Compares Aurelia's Day 11/12 final handoff state against the shared Fracture Stage
 * (`fractureStage.ts`) and Last Lift (`lastLiftDelivery.ts`) fixtures for both runs.
 */
export function compareAureliaDay11To12FinaleHandoff(
  fullRun: AureliaCampaignPlaythroughReport,
  missedRun: AureliaCampaignPlaythroughReport
): AureliaFinaleHandoffComparison {
  const errors: string[] = [];
  const fFlags = fullRun.finalProfile.localStoryFlags;

  const day11Readiness = Object.freeze({
    cradleSaved: fFlags['aurelia.m8_cradle_saved'] === true,
    bothSignaturesBroadcast: fFlags['aurelia.m8_both_signatures_broadcast'] === true,
    voiceNativeUnfiltered: fFlags['aurelia.m8_director_voice_state'] === 'native_unfiltered',
  });

  // Compare live M9 CoreRelaySystem output against fractureStage.ts canonical fixture
  const m9Relay = rehearseAurelia09ElevenSeconds({
    hotelResponse: 'quiet_passage',
    simulateMissedSurgeAndWaterDrop: true,
    recoverLecternPlaque: true,
  });
  const dispatches = buildWitnessedDispatchesForCommand('aurelia');
  const yardLayout = buildJointYardStageLayout('aurelia');

  const day12RelayParity = Object.freeze({
    receiveTime: m9Relay.relayLegFromRustbornTime,
    handoffTime: m9Relay.relayLegToIronbloomTime,
    carrierTypeMatchesFixture:
      dispatches.activeCommandLeg.localTime === m9Relay.relayLegFromRustbornTime &&
      dispatches.activeCommandLeg.carrierUnitType === 'skimmer' &&
      yardLayout.activeCommandRoadName === 'The fleet road',
    coreCountInvariant: m9Relay.coreCountInvariant,
    dropshipBypassRejected: m9Relay.dropshipBypassRejected,
    campaignSocketBonusesDisabled: m9Relay.campaignSocketBonuses.campaignSocketBonusesDisabled,
    jointCallsign: dispatches.jointHandoff.callsign,
    dayOneWitnessId: dispatches.jointHandoff.dayOneWitnessId,
  });

  // Drive live FractureStageController from Day 12 dispatches through explicit white-line docking
  const firedCues: string[] = [];
  const fracture = new FractureStageController({
    playerCommandId: 'aurelia',
    onAudioCue: (cueIds) => firedCues.push(...cueIds),
  });
  fracture.playDispatches();
  fracture.skipDispatches();
  fracture.acceptGateCall();

  const rejectedImplicitDock = fracture.issueExplicitDockOrder({ explicitReturnOrder: false });
  const explicitDock = fracture.issueExplicitDockOrder({ explicitReturnOrder: true });
  for (let i = 0; i < 8; i++) {
    fracture.advance(10_000);
  }

  const seqProgress = fracture.getSequenceProgress();
  const fractureAudit = fracture.auditInvariants();

  // Verify docking invalidates pre-docking retry checkpoints in checkpoints.ts store
  const dummyEngine = new CampaignScenarioEngine({
    id: CAMPAIGN_ENDING_ID,
    title: 'The last lift',
    commandId: 'aurelia',
    objectives: [{ id: 'dock-core', title: 'Dock the Bell', priority: 'primary', kind: 'deliver' }],
    checkpoints: [
      {
        id: 'before-dock',
        label: 'Before white-line dock',
        beforeIrreversibleEventId: `${CAMPAIGN_ENDING_ID}:docked`,
        preservedFields: DEFAULT_CHECKPOINT_PRESERVED_FIELDS,
        preventDuplicateFavorPayout: true,
      },
    ],
  });
  const dockSim: CampaignCheckpointSimLike = {
    tick: 10,
    time: 0.5,
    campaignRuntime: dummyEngine,
    serializeState: () => ({ v: 1, mapgenVersion: 1, tick: 10, teams: [{ id: 0, defeated: false }] }),
    restoreState: () => true,
  };
  let dockCpStore = createCampaignCheckpointStore();
  dockCpStore = saveCampaignCheckpointToStore(
    dockCpStore,
    captureCampaignCheckpointBundle(dockSim, {
      checkpointId: 'before-dock',
      label: 'Before white-line dock',
      beforeIrreversibleEventId: `${CAMPAIGN_ENDING_ID}:docked`,
    }),
    { serialize: true }
  );
  dockCpStore = recordFractureDockingInCheckpointStore(dockCpStore, CAMPAIGN_ENDING_ID);
  const postDockRestart = resolveRestartOptions(dockCpStore, CAMPAIGN_ENDING_ID);

  const fractureStageProof = Object.freeze({
    dispatchedOtherLegCount: fracture.getOtherLegDispatches().length,
    zeroRemoteSight: fracture.getOtherLegDispatches().every((d) => !d.grantsRemoteSight),
    explicitOrderRequired: !rejectedImplicitDock.ok && explicitDock.ok,
    allSixStagesFired: seqProgress.firedStageOrder.join(',') === FRACTURE_SEQUENCE_STAGE_ORDER.join(','),
    horizonTransitionExact: seqProgress.horizonHistory.join('->') === 'intact->rising->fractured',
    threeNoteChimeSingleFire:
      seqProgress.threeNoteChimeSounded && firedCues.filter((c) => c === FRACTURE_THREE_NOTE_CHIME_CUE_ID).length === 1,
    preDockingCheckpointInvalidated: postDockRestart.lastViableCheckpoint === null,
  });

  const lastLiftFullDiscovery = runAureliaLastLiftForMode(fullRun, 'aurelia-lift-pots');
  const lastLiftMissedDiscoveries = runAureliaLastLiftForMode(missedRun, 'aurelia-lift-children');
  const contractAuditsPassed =
    fractureAudit.ok && validateFractureStageContracts().ok && validateLastLiftDeliveryContracts().ok;

  if (!day11Readiness.cradleSaved || !day11Readiness.voiceNativeUnfiltered) {
    errors.push('Day 11 readiness flags incomplete');
  }
  if (
    day12RelayParity.receiveTime !== '04:46' ||
    day12RelayParity.handoffTime !== '04:55' ||
    !day12RelayParity.carrierTypeMatchesFixture ||
    day12RelayParity.coreCountInvariant !== 1 ||
    !day12RelayParity.dropshipBypassRejected
  ) {
    errors.push('Day 12 CoreRelay parity mismatch against Fracture Stage fixture');
  }
  if (
    !fractureStageProof.explicitOrderRequired ||
    !fractureStageProof.allSixStagesFired ||
    !fractureStageProof.horizonTransitionExact ||
    !fractureStageProof.threeNoteChimeSingleFire ||
    !fractureStageProof.preDockingCheckpointInvalidated
  ) {
    errors.push('FractureStageController docking / sequence verification failed');
  }
  if (
    !lastLiftFullDiscovery.profileCarryoverLecternPlaque ||
    lastLiftMissedDiscoveries.profileCarryoverLecternPlaque ||
    !lastLiftFullDiscovery.resolvedHotelLodgersNameplate ||
    lastLiftMissedDiscoveries.resolvedHotelLodgersNameplate ||
    !lastLiftFullDiscovery.epilogueStageOrderMatch ||
    !lastLiftMissedDiscoveries.epilogueStageOrderMatch ||
    lastLiftFullDiscovery.closingBeatKind !== 'inquiry' ||
    lastLiftMissedDiscoveries.closingBeatKind !== 'inquiry'
  ) {
    errors.push('Last Lift carryover parity or epilogue verification failed');
  }
  if (!contractAuditsPassed) {
    errors.push('Shared Fracture Stage / Last Lift contract validators failed');
  }

  return Object.freeze({
    day11Readiness,
    day12RelayParity,
    fractureStageProof,
    lastLiftFullDiscovery,
    lastLiftMissedDiscoveries,
    contractAuditsPassed,
    passed: errors.length === 0,
    errors: Object.freeze(errors),
  });
}

function buildMinimumSurvivingAureliaForce(
  authored: AuthoredCampaignMission,
  chapterIndex: CampaignMissionIndex
): readonly CampaignRehearsalDetachmentUnit[] {
  const lead = authored.startingDetachment[0];
  const roster = resolveCampaignChapterRoster('aurelia', chapterIndex);
  const unitType = chapterIndex <= 3 ? 'scout' : 'skimmer';
  const label = chapterIndex <= 3 ? 'Sole Battered Outrider Coupe' : 'Sole Battered Valkyrie Skimmer';
  return Object.freeze([
    {
      id: lead?.id ?? 101,
      type: unitType,
      label,
      movementClass: 'hover',
      coord: authored.mapOverrides.spawnCoord,
      hp: 65,
      maxHp: chapterIndex <= 3 ? 140 : 175,
      visionRadiusTiles: 8,
      borrowed: !roster.allowedUnits.has(unitType),
    },
  ]);
}

function sampleMissionForce(
  authored: AuthoredCampaignMission,
  preset: 'standard' | 'minimum_surviving'
): AureliaRouteForceSample {
  const catalogMission = getCampaignMission(authored.missionId)!;
  const force =
    preset === 'minimum_surviving'
      ? {
          preset: 'minimum_surviving' as const,
          label: `${authored.missionId} minimum surviving force`,
          units: buildMinimumSurvivingAureliaForce(authored, catalogMission.index),
          credits: Math.floor(catalogMission.economy.credits * 0.25),
          alloy: Math.floor(catalogMission.economy.alloy * 0.25),
        }
      : {
          preset: 'standard' as const,
          label: `${authored.missionId} prepared standard army`,
          units: authored.startingDetachment,
          credits: catalogMission.economy.credits,
          alloy: catalogMission.economy.alloy,
        };

  const first = rehearseAuthoredMission(authored, {
    routeId: `${authored.missionId}-${preset}`,
    routeKind: preset === 'minimum_surviving' ? 'no_errand' : 'standard',
    includeSideJob: preset === 'standard',
    force,
  });
  const repeat = rehearseAuthoredMission(authored, {
    routeId: `${authored.missionId}-${preset}-repeat`,
    routeKind: preset === 'minimum_surviving' ? 'no_errand' : 'standard',
    includeSideJob: preset === 'standard',
    force,
  });

  const rep = first.report;
  const allMandatoryReachable = rep.reachableObjectives.filter((o) => o.mandatory).every((o) => o.reachable);
  return Object.freeze({
    preset,
    routeId: first.routeId,
    outcome: rep.outcome,
    startingUnits: rep.forceSummary.startingUnitCount,
    survivingUnits: rep.forceSummary.survivingUnitCount,
    startingCredits: rep.forceSummary.startingCredits,
    startingAlloy: rep.forceSummary.startingAlloy,
    finalTick: rep.finalTick,
    elapsedBattleTimeSec: rep.elapsedBattleTimeSec,
    pausedBriefingSec: rep.pausedBriefingSec,
    exploredCoverageRatio: Number(rep.visibilitySummary.exploredCoverageRatio.toFixed(4)),
    allMandatoryReachable,
    stateHash: rep.stateHash,
    reportHash: rep.reportHash,
    deterministicMatch: rep.stateHash === repeat.report.stateHash,
    zeroPersistentWrites: rep.profileIsolation.persistentWrites === 0,
    zeroFuturePlanLeaks: first.hiddenFuturePlansLeaked.length === 0,
  });
}

/**
 * Collects deterministic route evidence and timing observations across all nine
 * Aurelia missions for BOTH `standard` (prepared army) and `minimum_surviving` forces.
 */
export function collectAureliaRouteTimingEvidence(): readonly AureliaMissionForceTimingRow[] {
  const rows: AureliaMissionForceTimingRow[] = [];
  for (const authored of AURELIA_MISSIONS) {
    const meta = getCampaignMission(authored.missionId)!;
    const standard = sampleMissionForce(authored, 'standard');
    const minimumSurviving = sampleMissionForce(authored, 'minimum_surviving');
    const passed =
      standard.outcome === 'victory' &&
      minimumSurviving.outcome === 'victory' &&
      standard.deterministicMatch &&
      minimumSurviving.deterministicMatch &&
      standard.allMandatoryReachable &&
      minimumSurviving.allMandatoryReachable &&
      standard.zeroPersistentWrites &&
      minimumSurviving.zeroPersistentWrites &&
      standard.zeroFuturePlanLeaks &&
      minimumSurviving.zeroFuturePlanLeaks;

    rows.push(
      Object.freeze({
        missionId: authored.missionId,
        issueNumber: authored.issueNumber,
        title: meta.title,
        day: meta.day,
        footprintTiles: [meta.map.footprint.widthTiles, meta.map.footprint.heightTiles] as const,
        sheetDurationMinutes: [meta.durationMinutes[0], meta.durationMinutes[1]] as const,
        criticalTimingNotes: AURELIA_TIMING_NOTES[authored.missionId] ?? '',
        standard,
        minimumSurviving,
        timingDeltaTicks: standard.finalTick - minimumSurviving.finalTick,
        passed,
      })
    );
  }
  return Object.freeze(rows);
}

/**
 * Runs the complete deterministic Issue #407 verification suite for Aurelia Directorate.
 */
export function verifyAureliaCampaign407(): AureliaCampaignVerification407Report {
  const fullDiscoveryRun = runAureliaFullCampaignPlaythrough('full_discovery');
  const missedDiscoveryRun = runAureliaFullCampaignPlaythrough('missed_discoveries');
  const continuityAudit = auditAureliaContinuityAndSpoilers(fullDiscoveryRun, missedDiscoveryRun);
  const checkpointReplayResume = verifyAureliaFailureReplayResume();
  const finaleHandoff = compareAureliaDay11To12FinaleHandoff(fullDiscoveryRun, missedDiscoveryRun);
  const routeTimingMatrix = collectAureliaRouteTimingEvidence();

  const errors: string[] = [
    ...fullDiscoveryRun.errors,
    ...missedDiscoveryRun.errors,
    ...continuityAudit.errors,
    ...checkpointReplayResume.errors,
    ...finaleHandoff.errors,
    ...routeTimingMatrix.filter((r) => !r.passed).map((r) => `routeTiming:${r.missionId} failed`),
  ];

  const catalogCheck = CAMPAIGN_CATALOG.commands.aurelia.missions.length === 9;
  if (!catalogCheck) errors.push('Catalog Aurelia mission count != 9');

  return Object.freeze({
    issueNumber: 407,
    commandId: 'aurelia',
    fullDiscoveryRun,
    missedDiscoveryRun,
    continuityAudit,
    checkpointReplayResume,
    finaleHandoff,
    routeTimingMatrix,
    overallPassed: errors.length === 0,
    errors: Object.freeze(errors),
  });
}
