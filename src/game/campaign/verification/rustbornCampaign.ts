import { SAVE_VERSION } from '../../sim/saveVersion.js';
/**
 * Deterministic End-to-End Rustborn Nomads ("House on Wheels") Campaign Verifier (Issue #408).
 *
 * Verifies all nine Rustborn chapters (`rustborn-01`..`rustborn-09`) and all three Rolling Garage
 * visits (`rustborn-visit-1`..`rustborn-visit-3`) as one unified playable campaign from empty history
 * through the `04:31` -> `04:46` Mine Road handoff, `#402` Pentad Joint Yard Fracture, and `#403`
 * Last Lift delivery:
 *  1. Zero-history full campaign runs (with all 3 Rolling Garage visits & favors AND with zero side
 *     favors / all visits declined), verifying chapter/visit unlocks, standing plans, historical
 *     replay isolation after every chapter & visit, broadcasts, civilian archive spoiler gates,
 *     profile persistence envelope round-trip, and sibling command isolation.
 *  2. All six Rustborn continuity threads across winning/discovered AND missed-discovery variants:
 *     the receipt, sale coin, Kite's missing garden, printed street name (`NO END`/`END INN` vs
 *     `Route 04`), Coil's axle (`A. COIL. ONLY ONE MADE` + strict Coil-missing-at-departure), and
 *     surviving tractor count (1 vs 5 vs 9 matching `#327` `TRACTOR_COUNT_RULES`), plus `#332`
 *     `knowledgeGate.ts` spoiler-boundary checks across HUD, audio, captions, inspector, and WebMCP.
 *  3. Saved mid-campaign failure checkpoint load -> earlier chapter historical replay (confirming
 *     blocked duplicate rewards, historical limits, and untouched later unlocks/story flags) ->
 *     checkpoint resume to completion, plus direct Rustborn 09 (`04:31` -> `04:46`) parity proof
 *     against `#402` `FractureStageController` and `#403` `LastLiftDeliveryController`.
 *  4. Deterministic route evidence & timing observations across all 9 chapters for BOTH smallest
 *     surviving force (`minimum_surviving`) and prepared army (`standard`).
 *
 * Pure deterministic domain module: zero DOM, storage, fs, net, engine/render, ui, factionLore,
 * or i18n imports.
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
  serializeCampaignCheckpointBundle,
  verifyCampaignCheckpointBundle,
  type CampaignCheckpointSimLike,
} from '../checkpoints.js';
import { RUSTBORN_COMMAND } from '../commands/rustborn.js';
import {
  buildAuthoredMissionMap,
  rehearseAuthoredMission,
  type AuthoredCampaignMission,
} from '../content/missionKit.js';
import {
  RUSTBORN_MISSIONS,
  RUSTBORN_MISSION_01,
  RUSTBORN_MISSION_03,
  RUSTBORN_MISSION_04,
  RUSTBORN_MISSION_05,
  RUSTBORN_MISSION_07,
  RUSTBORN_MISSION_08,
  RUSTBORN_MISSION_09,
  auditRustbornChapterProgression,
  getRustbornMission,
  rehearseRustborn08SchoolPull,
  rehearseRustborn09CoreRelay,
  rehearseRustbornFirstDelivery,
  rehearseRustbornLegalTender,
  rehearseRustbornMileOfTeeth,
  resolvePrintedStreetAddressName,
  resolveRustbornCarryForward,
  resolveRustbornCoilInvariant,
  resolveRustbornGarageStop,
  revisitRustbornGaragePostEnding,
  type Rustborn08SchoolPullResult,
  type Rustborn09CoreRelayResult,
  type RustbornFirstDeliveryResult,
  type RustbornLegalTenderResult,
  type RustbornMileOfTeethResult,
  type RustbornPortraitOutcomeKind,
  type RustbornPostEndingRevisitResult,
} from '../content/rustborn/index.js';
import { CORE_RELAY_CARRIER_SPEED_MULT, ORIGINAL_CORE_ID } from '../coreRelay/index.js';
import { CAMPAIGN_ENDING } from '../ending.js';
import {
  COMMAND_TELEPHONE_FRAMINGS,
  FRACTURE_SEQUENCE_STAGE_ORDER,
  FRACTURE_THREE_NOTE_CHIME_CUE_ID,
  FractureStageController,
  LAST_LIFT_ASCENT_DURATION_MS,
  LAST_LIFT_EPILOGUE_STAGE_ORDER,
  LastLiftDeliveryController,
  buildJointYardStageLayout,
  buildWitnessedDispatchesForCommand,
  resolveLastLiftCarryover,
  type FractureSequenceStageId,
  type LastLiftEpilogueStageId,
} from '../finale/index.js';
import { verifyAllDeclinedCommandRoute } from '../homes/index.js';
import {
  advanceCampaignKnowledgeLedger,
  createCampaignKnowledgeViewer,
  getCampaignEntityInspectorView,
  projectCampaignAudioObservation,
  projectCampaignCaptionObservation,
  projectCampaignHudObservation,
  projectCampaignWebMcpObservation,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeWorld,
  type CampaignTeamKnowledgeLedger,
} from '../knowledgeGate.js';
import { TRACTOR_COUNT_RULES } from '../narrative/continuity.js';
import type { NarrativeDaySlot } from '../narrative/types.js';
import {
  isValidCommittedCampaignEnvelope,
  parseAndMigrateCampaignProfiles,
  serializeCampaignProfileEnvelope,
} from '../profileMigrations.js';
import {
  createFreshCampaignProfileStore,
  isPlanGrantDeltaEmpty,
  markActiveRunsInterrupted,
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
} from '../runtime/index.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS,
  buildChapterPlansForMission,
  makeMissionId,
  type CampaignBroadcastId,
  type CampaignDifficultyId,
  type CampaignHomeVisitId,
  type CampaignMissionDef,
  type CampaignMissionId,
  type CampaignMissionIndex,
} from '../types.js';

export const RUSTBORN_CHAPTER_IDS: readonly CampaignMissionId[] = Object.freeze([
  'rustborn-01',
  'rustborn-02',
  'rustborn-03',
  'rustborn-04',
  'rustborn-05',
  'rustborn-06',
  'rustborn-07',
  'rustborn-08',
  'rustborn-09',
]);

export const RUSTBORN_VISIT_IDS: readonly CampaignHomeVisitId[] = Object.freeze([
  'rustborn-visit-1',
  'rustborn-visit-2',
  'rustborn-visit-3',
]);

export const RUSTBORN_BROADCAST_SEQUENCE: readonly CampaignBroadcastId[] = Object.freeze([
  'opening-film',
  'broadcast-1-missing-note',
  'broadcast-2-after-four',
  'broadcast-3-public-hearing',
]);

export type RustbornCampaignRunVariant = 'full_favors_and_visits' | 'no_favors_visits_declined';

interface RustbornChapterRunPlan {
  readonly chapter: CampaignMissionIndex;
  readonly day: NarrativeDaySlot;
  readonly fullBranchId: string;
  readonly minimalBranchId: string;
  readonly fullDurationSec: number;
  readonly minimalDurationSec: number;
  readonly archiveIds: readonly string[];
  readonly hiddenFutureProbes: readonly string[];
  readonly timestampIso: string;
}

const RUSTBORN_RUN_PLANS: readonly RustbornChapterRunPlan[] = Object.freeze([
  Object.freeze({
    chapter: 1,
    day: 1,
    fullBranchId: 'relish-to-diner-east-bridge',
    minimalBranchId: 'solo-rig-west-ford',
    fullDurationSec: 540,
    minimalDurationSec: 630,
    archiveIds: Object.freeze(['press-day-01', 'radio-03-road-report']),
    hiddenFutureProbes: Object.freeze([
      'exchange-orbital-credit',
      'radio-08-afternoon-game',
      'press-day-10',
      'press-day-12',
    ]),
    timestampIso: '2026-11-01T07:00:00.000Z',
  }),
  Object.freeze({
    chapter: 2,
    day: 2,
    fullBranchId: 'garage-ticket-residents-lane',
    minimalBranchId: 'bathhouse-cold-bypass-keep-print',
    fullDurationSec: 920,
    minimalDurationSec: 1080,
    archiveIds: Object.freeze(['press-day-02']),
    hiddenFutureProbes: Object.freeze(['exchange-four-highway', 'press-day-05', 'press-day-11', 'press-day-12']),
    timestampIso: '2026-11-02T09:00:00.000Z',
  }),
  Object.freeze({
    chapter: 3,
    day: 3,
    fullBranchId: 'honest-scale-intact-office',
    minimalBranchId: 'office-lost-in-river-bank-tonnage',
    fullDurationSec: 1260,
    minimalDurationSec: 1470,
    archiveIds: Object.freeze([
      'ships-reel-e',
      'exchange-orbital-credit',
      'exchange-four-highway',
      'seven-rooms-04-list',
      'press-day-03',
    ]),
    hiddenFutureProbes: Object.freeze(['radio-08-afternoon-game', 'press-day-05', 'press-day-10', 'press-day-12']),
    timestampIso: '2026-11-03T11:00:00.000Z',
  }),
  Object.freeze({
    chapter: 4,
    day: 5,
    fullBranchId: 'save-one-coin-for-registry',
    minimalBranchId: 'no-dog-learn-coin-later',
    fullDurationSec: 1380,
    minimalDurationSec: 1620,
    archiveIds: Object.freeze(['radio-08-afternoon-game', 'seven-rooms-05-cookery', 'press-day-05']),
    hiddenFutureProbes: Object.freeze(['press-day-06', 'press-day-10', 'press-day-11', 'press-day-12']),
    timestampIso: '2026-11-05T13:00:00.000Z',
  }),
  Object.freeze({
    chapter: 5,
    day: 6,
    fullBranchId: 'scrap-fortress-portrait-scatter-detour',
    minimalBranchId: 'left-all-movable-shops-behind',
    fullDurationSec: 1710,
    minimalDurationSec: 1990,
    archiveIds: Object.freeze(['press-day-06']),
    hiddenFutureProbes: Object.freeze(['press-day-08', 'press-day-10', 'press-day-12']),
    timestampIso: '2026-11-06T14:00:00.000Z',
  }),
  Object.freeze({
    chapter: 6,
    day: 8,
    fullBranchId: 'high-then-west-gasket-vent-retest',
    minimalBranchId: 'west-then-high-keep-pancake',
    fullDurationSec: 1690,
    minimalDurationSec: 1980,
    archiveIds: Object.freeze(['press-day-08']),
    hiddenFutureProbes: Object.freeze(['press-day-10', 'press-day-11', 'press-day-12']),
    timestampIso: '2026-11-08T15:00:00.000Z',
  }),
  Object.freeze({
    chapter: 7,
    day: 10,
    fullBranchId: 'mint-no-end-replace-dislodged',
    minimalBranchId: 'accept-default-route-04',
    fullDurationSec: 1860,
    minimalDurationSec: 2180,
    archiveIds: Object.freeze(['press-day-10']),
    hiddenFutureProbes: Object.freeze(['press-day-11', 'press-day-12']),
    timestampIso: '2026-11-10T16:00:00.000Z',
  }),
  Object.freeze({
    chapter: 8,
    day: 11,
    fullBranchId: 'mechanic-match-five-tractors',
    minimalBranchId: 'one-surviving-tractor-climb',
    fullDurationSec: 1740,
    minimalDurationSec: 2050,
    archiveIds: Object.freeze(['press-day-11']),
    hiddenFutureProbes: Object.freeze(['press-day-12']),
    timestampIso: '2026-11-11T17:00:00.000Z',
  }),
  Object.freeze({
    chapter: 9,
    day: 12,
    fullBranchId: 'pigeon-bus-lighthouse-winch',
    minimalBranchId: 'min-window-1-tractor-emergency-brake-booth',
    fullDurationSec: 1460,
    minimalDurationSec: 1820,
    archiveIds: Object.freeze(['press-day-12']),
    hiddenFutureProbes: Object.freeze([]),
    timestampIso: '2026-11-12T04:46:00.000Z',
  }),
]);

// ============================================================================
// Pure Internal Helpers (Rustborn-tailored & table-driven)
// ============================================================================

function sameCanonical(left: unknown, right: unknown): boolean {
  return canonicalJsonStringify(left) === canonicalJsonStringify(right);
}

function getRustbornCatalogMission(chapter: CampaignMissionIndex): CampaignMissionDef {
  const entry = RUSTBORN_COMMAND.missions[chapter - 1];
  if (!entry) {
    throw new Error(`Missing Rustborn catalog entry for chapter ${String(chapter)}.`);
  }
  return entry;
}

function buildRustbornBranchForce(
  branch: AuthoredCampaignMission['branches'][number]
): Parameters<typeof rehearseAuthoredMission>[1]['force'] {
  if (branch.customUnits) {
    return {
      label: branch.title,
      preset: branch.forcePreset ?? 'custom',
      units: branch.customUnits,
    };
  }
  if (branch.forcePreset === 'minimum_surviving') {
    return {
      label: branch.title,
      preset: 'minimum_surviving',
    };
  }
  return undefined;
}

function runAuthoredBranchById(
  authored: AuthoredCampaignMission,
  branchId: string,
  difficulty: CampaignDifficultyId,
  historyFlags?: Readonly<Record<string, boolean | string | number>>
) {
  const branch = authored.branches.find((b) => b.id === branchId);
  if (!branch) {
    throw new Error(`Unknown branch "${branchId}" on ${authored.missionId}.`);
  }
  const forceSpec = buildRustbornBranchForce(branch);
  const runSideJob = branch.optionalSideJobCompleted !== false;
  return rehearseAuthoredMission(authored, {
    difficulty,
    historyFlags,
    customSteps: branch.customSteps,
    discoveryOrder: branch.orderIds,
    emittedCarryoverFlags: branch.emittedCarryoverFlags,
    force: forceSpec,
    includeSideJob: runSideJob,
    routeId: branch.id,
    routeKind: 'branch',
  });
}

function verifyRustbornHudRosterPurity(chapter: CampaignMissionIndex): boolean {
  const roster = resolveCampaignChapterRoster('rustborn', chapter, { team: 0, detachmentOnly: chapter === 1 });
  const view = buildChapterRosterHudView(roster, { factionId: 'rustborn' });
  const forbidden = ['sleeper', 'aegis_dome', 'skimmer', 'upg_wall_t3'];
  const leaksRestriction = forbidden.some(
    (id) => roster.allowedBuildings.has(id) || roster.allowedUnits.has(id) || roster.allowedResearch.has(id)
  );
  if (leaksRestriction) return false;
  if (chapter === 1 && view.visibleTabs.length !== 0) return false;

  return view.visibleTabs.every((tab) =>
    view.itemsByTab[tab].every((id) => {
      if (tab === 'droids' || tab === 'vehicles') return roster.allowedUnits.has(id);
      if (tab === 'research') return roster.allowedResearch.has(id);
      return roster.allowedBuildings.has(id);
    })
  );
}

function verifySiblingCommandsUnmodified(store: CampaignProfileStore): boolean {
  return CAMPAIGN_COMMAND_ORDER.filter((cid) => cid !== 'rustborn').every((cid) => {
    const p = store.commands[cid];
    return (
      p.completedMissionIds.length === 0 &&
      p.unlockedMissionIds.length === 1 &&
      p.paidSideJobRewardIds.length === 0 &&
      p.archiveItemIds.length === 0 &&
      Object.keys(p.localStoryFlags).length === 0 &&
      !p.endingUnlocked &&
      !p.endingCompleted
    );
  });
}

export interface RustbornPersistenceRoundTripCheck {
  readonly label: string;
  readonly envelopeValid: boolean;
  readonly parseStatus: string;
  readonly profileRestoredIdentically: boolean;
  readonly siblingCommandsRestoredIdentically: boolean;
  readonly revisionPreserved: boolean;
}

function verifyRustbornProfilePersistenceRoundTrip(
  store: CampaignProfileStore,
  label: string,
  expectedStatus: 'loaded' | 'interrupted_run',
  timestampIso: string
): RustbornPersistenceRoundTripCheck {
  const encoded = serializeCampaignProfileEnvelope(store, {
    writeState: 'committed',
    sequence: store.revision,
    savedAtIso: timestampIso,
  });
  const envelopeValid = isValidCommittedCampaignEnvelope(encoded);
  const parsed = parseAndMigrateCampaignProfiles(encoded, {
    nowIso: timestampIso,
    markInterruptedRuns: expectedStatus === 'interrupted_run',
  });
  const profileRestoredIdentically = sameCanonical(parsed.store.commands.rustborn, store.commands.rustborn);
  const siblingCommandsRestoredIdentically = CAMPAIGN_COMMAND_ORDER.filter((c) => c !== 'rustborn').every((cid) =>
    sameCanonical(parsed.store.commands[cid], store.commands[cid])
  );
  return Object.freeze({
    label,
    envelopeValid,
    parseStatus: parsed.status,
    profileRestoredIdentically,
    siblingCommandsRestoredIdentically,
    revisionPreserved: parsed.store.revision === store.revision,
  });
}

// ============================================================================
// Acceptance Check 1: Zero-History Full Rustborn Campaign Playthroughs
// ============================================================================

export interface RustbornBroadcastAudit {
  readonly broadcastId: CampaignBroadcastId;
  readonly statusOk: boolean;
  readonly horizonIntact: boolean;
  readonly perspectiveIsRustborn: boolean;
  readonly fanBeltTwoNoteChime: boolean;
  readonly voteDelivered: boolean;
  readonly briefingRetained: boolean;
  readonly replayBlockedDuplicateOrder: boolean;
  readonly beatCount: number;
}

export interface RustbornArchiveBoundaryAudit {
  readonly chapter: CampaignMissionIndex;
  readonly day: NarrativeDaySlot;
  readonly visibleItemIds: readonly string[];
  readonly futureItemsHidden: boolean;
  readonly zeroAuthorNotes: boolean;
  readonly gardenersFootStepsVisible: number;
  readonly waitForBusStepsVisible: number;
}

export interface RustbornCheckpointGateAudit {
  readonly stageLabel: string;
  readonly afterChapter: CampaignMissionIndex;
  readonly afterVisitId: CampaignHomeVisitId | null;
  readonly completedExact: boolean;
  readonly unlockedExact: boolean;
  readonly standingPlansExact: boolean;
  readonly visitStatesExact: boolean;
  readonly missionReplayLimitsExact: boolean;
  readonly visitReplayLimitsExact: boolean;
  readonly hudPurityOk: boolean;
  readonly endingUnlockedExact: boolean;
}

export interface RustbornCampaignRunOptions {
  readonly variant?: RustbornCampaignRunVariant;
  readonly difficulty?: CampaignDifficultyId;
  readonly streetName?: 'NO END' | 'END INN' | 'Route 04';
  readonly survivingTractors?: number;
  readonly liftChoice?: 'rustborn-lift-kitchen' | 'rustborn-lift-school';
  readonly visit1Teeth?: 3 | 4;
  readonly visit2Photo?: RustbornPortraitOutcomeKind;
  readonly visit3Method?: 'renumber-family-front' | 'pullout-wrong-signature';
}

export interface RustbornCampaignRunReport {
  readonly passed: boolean;
  readonly variant: RustbornCampaignRunVariant;
  readonly difficulty: CampaignDifficultyId;
  readonly zeroHistoryVerified: boolean;
  readonly chapterProgressionAuditPassed: boolean;
  readonly broadcasts: readonly RustbornBroadcastAudit[];
  readonly archiveAudits: readonly RustbornArchiveBoundaryAudit[];
  readonly earlyReplayArchiveSafe: boolean;
  readonly gateAudits: readonly RustbornCheckpointGateAudit[];
  readonly persistenceRoundTrips: readonly RustbornPersistenceRoundTripCheck[];
  readonly missionHashes: Readonly<Record<CampaignMissionId, string>>;
  readonly visits: readonly [RustbornMileOfTeethResult, RustbornLegalTenderResult, RustbornFirstDeliveryResult];
  readonly m8SchoolPull: Rustborn08SchoolPullResult;
  readonly m9CoreRelay: Rustborn09CoreRelayResult;
  readonly finaleDelivery: {
    readonly fractureStagesFired: readonly FractureSequenceStageId[];
    readonly horizonState: string;
    readonly threeNoteChimeSounded: boolean;
    readonly dayOneCallsign: string;
    readonly dayOneWitnessId: string;
    readonly liftOptionId: string;
    readonly carriedStreetName: string;
    readonly carriedTractorCount: number;
    readonly schoolBellCount: number;
    readonly epilogueStagesFired: readonly LastLiftEpilogueStageId[];
    readonly returnedToMenuCleanly: boolean;
  };
  readonly postEndingRevisit: RustbornPostEndingRevisitResult;
  readonly siblingCommandsUntouched: boolean;
  readonly finalProfile: CampaignCommandProfileRecord;
  readonly finalStore: CampaignProfileStore;
  readonly errors: readonly string[];
  readonly stateHash: string;
}

function evaluateRustbornBroadcast(
  player: CampaignBroadcastPlayer,
  broadcastId: CampaignBroadcastId
): RustbornBroadcastAudit {
  const script = player.play(broadcastId, { commandId: 'rustborn', mode: 'live' });
  player.advance(script.totalDurationMs + 100);
  const liveState = player.getState();
  const briefing = player.getBriefingRecord(broadcastId, 'rustborn');
  const blockedBeforeReplay = liveState.blockedDuplicateDispatchCount;

  // Replay must preserve briefing and never re-dispatch orders.
  const replayScript = player.replay(broadcastId, { commandId: 'rustborn' });
  player.advance(replayScript.totalDurationMs + 100);
  const replayState = player.getState();
  const replayBlockedDuplicateOrder =
    script.orders.length === 0 || replayState.blockedDuplicateDispatchCount > blockedBeforeReplay;

  return Object.freeze({
    broadcastId,
    statusOk: liveState.status === 'completed',
    horizonIntact: script.horizonState === 'intact',
    perspectiveIsRustborn: script.perspective.commandId === 'rustborn' && script.perspective.roleTitle === 'Scrapjack',
    fanBeltTwoNoteChime: script.perspective.chimeCueId === 'chime:2note:rustborn',
    voteDelivered: script.voteDelivered,
    briefingRetained: briefing !== null && briefing.order.length > 0,
    replayBlockedDuplicateOrder,
    beatCount: script.beats.length,
  });
}

function auditRustbornArchiveGate(
  profile: CampaignCommandProfileRecord,
  chapter: CampaignMissionIndex,
  day: NarrativeDaySlot,
  futureProbes: readonly string[],
  fractureDone: boolean
): RustbornArchiveBoundaryAudit {
  const ledger = createArchiveLedgerFromProfile(profile);
  const doneVisits = RUSTBORN_VISIT_IDS.filter((v) => profile.homeVisitStates[v] === 'completed');
  const skippedVisits = RUSTBORN_VISIT_IDS.filter((v) => profile.homeVisitStates[v] === 'declined');
  const view = projectArchiveReaderView(ledger, {
    commandId: 'rustborn',
    currentDay: day,
    fractureCompleted: fractureDone,
    completedMissionIds: profile.completedMissionIds,
    completedHomeVisitIds: doneVisits,
    declinedHomeVisitIds: skippedVisits,
  });

  const exposedIds = new Set([
    ...view.entries.map((entry) => entry.item.itemId),
    ...view.availableDayItems.map((item) => item.itemId),
  ]);
  const futureItemsHidden = futureProbes.every((probe) => !exposedIds.has(probe));
  const zeroAuthorNotes = view.entries.every(
    (entry) =>
      findAuthorNoteLeaks(entry.silentReadingText).length === 0 &&
      findAuthorNoteLeaks(entry.audioDescription).length === 0
  );
  const gardenInv = view.investigations.find((inv) => inv.id === 'inv-gardeners-foot');
  const busInv = view.investigations.find((inv) => inv.id === 'inv-wait-for-bus');

  return Object.freeze({
    chapter,
    day,
    visibleItemIds: Object.freeze(view.entries.map((e) => e.item.itemId)),
    futureItemsHidden,
    zeroAuthorNotes,
    gardenersFootStepsVisible: gardenInv ? gardenInv.visibleSteps.length : 0,
    waitForBusStepsVisible: busInv ? busInv.visibleSteps.length : 0,
  });
}

function auditRustbornProfileGate(params: {
  readonly profile: CampaignCommandProfileRecord;
  readonly stageLabel: string;
  readonly afterChapter: CampaignMissionIndex;
  readonly afterVisitId: CampaignHomeVisitId | null;
  readonly variant: RustbornCampaignRunVariant;
}): RustbornCheckpointGateAudit {
  const { profile, stageLabel, afterChapter, afterVisitId, variant } = params;
  const expectedDone = RUSTBORN_CHAPTER_IDS.slice(0, afterChapter);
  const standingChapter = Math.min(9, afterChapter + 1) as CampaignMissionIndex;
  const expectedOpen = RUSTBORN_CHAPTER_IDS.slice(0, standingChapter);
  const expectedStanding = buildChapterPlansForMission('rustborn', standingChapter);

  const completedExact = sameCanonical(profile.completedMissionIds, expectedDone);
  const unlockedExact = sameCanonical(profile.unlockedMissionIds, expectedOpen);
  const standingPlansExact = sameCanonical(profile.earnedPlans, expectedStanding);

  const expectedResolvedState = variant === 'full_favors_and_visits' ? 'completed' : 'declined';
  const visitStatesExact = RUSTBORN_VISIT_IDS.every((vid, idx) => {
    const unlockChapter = CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS[idx];
    const actual = profile.homeVisitStates[vid];
    if (afterChapter < unlockChapter) return actual === 'locked';
    if (afterChapter === unlockChapter && afterVisitId !== vid) return actual === 'available';
    return actual === expectedResolvedState;
  });

  const missionReplayLimitsExact = expectedDone.every((mid, idx) => {
    const ch = (idx + 1) as CampaignMissionIndex;
    const session = resolvePlaySessionPlans(profile, { kind: 'mission', missionId: mid });
    const historical = resolveMissionHistoricalPlans(mid);
    return (
      session.isReplay &&
      session.chapterIndex === ch &&
      sameCanonical(session.activePlans, historical) &&
      sameCanonical(session.standingEarnedPlans, expectedStanding) &&
      session.restrictedComparedToStanding === ch < standingChapter
    );
  });

  const visitReplayLimitsExact = RUSTBORN_VISIT_IDS.every((vid, idx) => {
    const unlockChapter = CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS[idx];
    if (afterChapter < unlockChapter) return true;
    const hist = resolveHomeVisitHistoricalPlans(vid);
    const session = resolvePlaySessionPlans(profile, { kind: 'home_visit', visitId: vid });
    const isResolved = profile.homeVisitStates[vid] === 'completed' || profile.homeVisitStates[vid] === 'declined';
    return (
      hist.commandId === 'rustborn' &&
      hist.chapterIndex === unlockChapter &&
      sameCanonical(hist.plans, buildChapterPlansForMission('rustborn', unlockChapter)) &&
      sameCanonical(session.activePlans, hist.plans) &&
      session.isReplay === isResolved
    );
  });

  return Object.freeze({
    stageLabel,
    afterChapter,
    afterVisitId,
    completedExact,
    unlockedExact,
    standingPlansExact,
    visitStatesExact,
    missionReplayLimitsExact,
    visitReplayLimitsExact,
    hudPurityOk: verifyRustbornHudRosterPurity(afterChapter),
    endingUnlockedExact: profile.endingUnlocked === (afterChapter === 9),
  });
}

function executeRustbornFractureAndLastLift(params: {
  readonly store: CampaignProfileStore;
  readonly liftChoice: 'rustborn-lift-kitchen' | 'rustborn-lift-school';
  readonly timestampIso: string;
}): {
  readonly store: CampaignProfileStore;
  readonly fractureStagesFired: readonly FractureSequenceStageId[];
  readonly stage: FractureStageController;
  readonly delivery: LastLiftDeliveryController;
  readonly gateCall: ReturnType<FractureStageController['acceptGateCall']>;
  readonly epilogueStagesFired: readonly LastLiftEpilogueStageId[];
  readonly returnedToMenuCleanly: boolean;
} {
  const fractureStagesFired: FractureSequenceStageId[] = [];
  const stage = new FractureStageController({
    playerCommandId: 'rustborn',
    onSequenceStage: (spec) => fractureStagesFired.push(spec.id),
  });
  stage.playDispatches();
  stage.advance(24_000);
  const gateCall = stage.acceptGateCall({ currentSelectionIds: [301, 302] });
  stage.step();
  stage.performNonDockingInteraction({ kind: 'inspect_passenger', coord: 'C3', targetId: 501 });
  stage.performNonDockingInteraction({ kind: 'select_clerk', coord: 'C3' });
  stage.issueExplicitDockOrder({ explicitReturnOrder: true });
  for (let tick = 0; tick < 800 && stage.phase !== 'fractured_complete'; tick++) {
    stage.step();
  }

  const epilogueStagesFired: LastLiftEpilogueStageId[] = [];
  const delivery = LastLiftDeliveryController.fromFractureStage(stage, {
    profile: params.store.commands.rustborn,
    dockedAtIso: params.timestampIso,
    onEpilogueStage: (spec) => epilogueStagesFired.push(spec.id),
  });
  delivery.listenToGroup('rustborn-lift-school');
  delivery.listenToGroup('rustborn-lift-kitchen');
  delivery.reserveGroup(params.liftChoice);
  const rung = delivery.ringFreightBell({
    explicitBellRing: true,
    profileStore: params.store,
    timestampIso: params.timestampIso,
  });
  let nextStore = rung.profileStore ?? params.store;
  delivery.advance(LAST_LIFT_ASCENT_DURATION_MS + 100);
  delivery.revealBrokenWorldInReflection();
  delivery.proceedToEpilogue();
  delivery.advance(45_000);
  const menuRes = delivery.completeAndReturnToMenu({
    profileStore: nextStore,
    timestampIso: params.timestampIso,
  });
  if (menuRes.profileStore) nextStore = menuRes.profileStore;

  return {
    store: nextStore,
    fractureStagesFired,
    stage,
    delivery,
    gateCall,
    epilogueStagesFired,
    returnedToMenuCleanly:
      menuRes.ok &&
      menuRes.destination === 'main_menu' &&
      menuRes.endingCompleted &&
      !menuRes.requiresOtherFactionWins &&
      !menuRes.withheldSixthEnding &&
      menuRes.skirmishRulesUntouched,
  };
}

/**
 * Runs a complete zero-history Rustborn Nomads campaign (`rustborn-01`..`09` + 3 Rolling Garage
 * visits + 4 broadcasts + archive spoiler checks + persistence round-trips + Fracture/Last Lift +
 * post-ending garage revisit).
 */
export function runRustbornCampaignRun(options: RustbornCampaignRunOptions = {}): RustbornCampaignRunReport {
  const variant: RustbornCampaignRunVariant = options.variant ?? 'full_favors_and_visits';
  const difficulty: CampaignDifficultyId = options.difficulty ?? 'standard';
  const withFavors = variant === 'full_favors_and_visits';
  const streetName = options.streetName ?? (withFavors ? 'NO END' : 'Route 04');
  const survivingTractors = Math.max(1, Math.min(9, Math.floor(options.survivingTractors ?? (withFavors ? 5 : 1))));
  const liftChoice = options.liftChoice ?? (withFavors ? 'rustborn-lift-kitchen' : 'rustborn-lift-school');
  const visit1Teeth = options.visit1Teeth ?? 4;
  const visit2Photo = options.visit2Photo ?? 'garden_fence_slowdown';
  const visit3Method = options.visit3Method ?? 'renumber-family-front';

  let store = createFreshCampaignProfileStore('2026-11-01T05:00:00.000Z');
  const freshRb = store.commands.rustborn;
  const zeroHistoryVerified =
    freshRb.completedMissionIds.length === 0 &&
    sameCanonical(freshRb.unlockedMissionIds, ['rustborn-01']) &&
    freshRb.earnedPlans.maxYardTier === 0 &&
    freshRb.paidSideJobRewardIds.length === 0 &&
    freshRb.archiveItemIds.length === 0 &&
    freshRb.viewedBroadcastIds.length === 0 &&
    RUSTBORN_VISIT_IDS.every((v) => freshRb.homeVisitStates[v] === 'locked');

  const progressionAudit = auditRustbornChapterProgression();
  const broadcastPlayer = new CampaignBroadcastPlayer({ defaultCommandId: 'rustborn' });
  const broadcasts: RustbornBroadcastAudit[] = [];
  const archiveAudits: RustbornArchiveBoundaryAudit[] = [];
  const gateAudits: RustbornCheckpointGateAudit[] = [];
  const persistenceRoundTrips: RustbornPersistenceRoundTripCheck[] = [];
  const missionHashes: Record<string, string> = {};
  const errors: string[] = [];

  if (!progressionAudit.passed) {
    errors.push(`Rustborn chapter progression audit failed: ${progressionAudit.errors.join('; ')}`);
  }

  const pushGateAudit = (
    stageLabel: string,
    afterChapter: CampaignMissionIndex,
    afterVisitId: CampaignHomeVisitId | null
  ): void => {
    const audit = auditRustbornProfileGate({
      profile: store.commands.rustborn,
      stageLabel,
      afterChapter,
      afterVisitId,
      variant,
    });
    gateAudits.push(audit);
    if (
      !audit.completedExact ||
      !audit.unlockedExact ||
      !audit.standingPlansExact ||
      !audit.visitStatesExact ||
      !audit.missionReplayLimitsExact ||
      !audit.visitReplayLimitsExact ||
      !audit.hudPurityOk ||
      !audit.endingUnlockedExact
    ) {
      errors.push(`Profile/replay gate audit failed at ${stageLabel} (${variant})`);
    }
  };

  // Opening Film + Broadcast 1 before M1
  broadcasts.push(evaluateRustbornBroadcast(broadcastPlayer, 'opening-film'));
  broadcasts.push(evaluateRustbornBroadcast(broadcastPlayer, 'broadcast-1-missing-note'));

  let visit1Result!: RustbornMileOfTeethResult;
  let visit2Result!: RustbornLegalTenderResult;
  let visit3Result!: RustbornFirstDeliveryResult;
  let m8SchoolPull!: Rustborn08SchoolPullResult;
  let m9CoreRelay!: Rustborn09CoreRelayResult;

  for (const plan of RUSTBORN_RUN_PLANS) {
    const authored = getRustbornMission(makeMissionId('rustborn', plan.chapter));
    const catalogDef = getRustbornCatalogMission(plan.chapter);
    const branchId = withFavors ? plan.fullBranchId : plan.minimalBranchId;
    const runResult = runAuthoredBranchById(authored, branchId, difficulty, store.commands.rustborn.localStoryFlags);
    missionHashes[authored.missionId] = runResult.report.stateHash;

    if (runResult.report.outcome !== 'victory') {
      errors.push(`${authored.missionId} (${branchId}) did not achieve victory`);
    }
    if (runResult.hiddenFuturePlansLeaked.length > 0) {
      errors.push(`${authored.missionId} leaked future plans: ${runResult.hiddenFuturePlansLeaked.join(', ')}`);
    }

    const storyFlags: Record<string, boolean | string | number> = { ...runResult.carryoverFlags };
    if (plan.chapter === 7) {
      storyFlags['rustborn.street_name'] = streetName;
      storyFlags['rustborn-07.street_name'] = streetName;
    }
    if (plan.chapter === 8) {
      m8SchoolPull = rehearseRustborn08SchoolPull({
        survivingTractors,
        useMechanicRecovery: survivingTractors > 1,
      });
      if (!m8SchoolPull.passed) errors.push('rustborn-08 live school pull rehearsal failed');
      Object.assign(storyFlags, m8SchoolPull.carryForwardFlags);
    }
    if (plan.chapter === 9) {
      m9CoreRelay = rehearseRustborn09CoreRelay({
        survivingTractorsFromM8: m8SchoolPull.survivingTractors,
        simulateWetEdgeDrop: !withFavors,
        simulateEnemyCollectorIntercept: true,
        highGateMethod: withFavors ? 'lighthouse_winch' : 'wrench_rat_booth',
      });
      if (!m9CoreRelay.passed) errors.push('rustborn-09 live CoreRelay rehearsal failed');
      storyFlags['rustborn.m9_crossing_window_sec'] = m9CoreRelay.crossingWindowSec;
      storyFlags['rustborn.m9_bell_count'] = m9CoreRelay.bellCount;
    }

    const viewedBroadcastIds: CampaignBroadcastId[] = [];
    if (plan.chapter === 1) {
      viewedBroadcastIds.push('opening-film', 'broadcast-1-missing-note');
    } else if (plan.chapter === 4) {
      broadcasts.push(evaluateRustbornBroadcast(broadcastPlayer, 'broadcast-2-after-four'));
      viewedBroadcastIds.push('broadcast-2-after-four');
    } else if (plan.chapter === 6) {
      broadcasts.push(evaluateRustbornBroadcast(broadcastPlayer, 'broadcast-3-public-hearing'));
      viewedBroadcastIds.push('broadcast-3-public-hearing');
    }

    const paidSideJobRewardIds = withFavors && catalogDef.sideJob ? [catalogDef.sideJob.rewardId] : [];

    store = recordMissionVictory(store, {
      missionId: authored.missionId,
      difficulty,
      durationSec: withFavors ? plan.fullDurationSec : plan.minimalDurationSec,
      paidSideJobRewardIds,
      archiveItemIds: withFavors ? plan.archiveIds : [],
      viewedBroadcastIds,
      storyFlags,
      timestampIso: plan.timestampIso,
    }).store;

    archiveAudits.push(
      auditRustbornArchiveGate(store.commands.rustborn, plan.chapter, plan.day, plan.hiddenFutureProbes, false)
    );
    pushGateAudit(`after-${authored.missionId}`, plan.chapter, null);

    // Execute corresponding Rolling Garage visit after Chapters 1, 4, and 7.
    if (plan.chapter === 1) {
      visit1Result = rehearseRustbornMileOfTeeth({
        store,
        teethRaised: visit1Teeth,
        decline: !withFavors,
        timestampIso: '2026-11-01T08:15:00.000Z',
      });
      store = visit1Result.store;
      if (visit1Result.borrowedTowRigLeakedToM2) errors.push('Visit 1 leaked borrowed Tow-Rig into Chapter 2');
      pushGateAudit('after-rustborn-visit-1', 1, 'rustborn-visit-1');
    } else if (plan.chapter === 4) {
      visit2Result = rehearseRustbornLegalTender({
        store,
        photoOutcome: visit2Photo,
        decline: !withFavors,
        timestampIso: '2026-11-05T14:30:00.000Z',
      });
      store = visit2Result.store;
      pushGateAudit('after-rustborn-visit-2', 4, 'rustborn-visit-2');
      persistenceRoundTrips.push(
        verifyRustbornProfilePersistenceRoundTrip(
          store,
          'mid-campaign-after-visit-2',
          'loaded',
          '2026-11-05T14:35:00.000Z'
        )
      );
    } else if (plan.chapter === 7) {
      visit3Result = rehearseRustbornFirstDelivery({
        store,
        streetName,
        deliveryMethod: visit3Method,
        elapsedMinutes: 6,
        decline: !withFavors,
        timestampIso: '2026-11-10T18:00:00.000Z',
      });
      store = visit3Result.store;
      if (!visit3Result.coilDeparture.coilMissingAtDeparture || visit3Result.coilDeparture.coilPresentInGarage) {
        errors.push('Visit 3 failed strict Coil-missing-at-departure invariant');
      }
      pushGateAudit('after-rustborn-visit-3', 7, 'rustborn-visit-3');
    }
  }

  // Early-chapter archive replay boundary: replaying rustborn-02 after M9 hides Day 10-12 editions!
  const replayLedger = createArchiveLedgerFromProfile(store.commands.rustborn);
  const earlyReplayView = projectArchiveReaderView(replayLedger, {
    commandId: 'rustborn',
    currentDay: 12,
    replayMissionId: 'rustborn-02',
    fractureCompleted: false,
    completedMissionIds: store.commands.rustborn.completedMissionIds,
  });
  const earlyReplayArchiveSafe =
    earlyReplayView.replayActive &&
    earlyReplayView.effectiveDay === 2 &&
    !earlyReplayView.entries.some(
      (e) => e.item.itemId === 'press-day-10' || e.item.itemId === 'press-day-11' || e.item.itemId === 'press-day-12'
    ) &&
    (!withFavors || earlyReplayView.hiddenFutureEncounterCount >= 6);

  // Shared Fracture (#402) + Last Lift Delivery (#403)
  const finale = executeRustbornFractureAndLastLift({
    store,
    liftChoice,
    timestampIso: '2026-11-12T05:15:00.000Z',
  });
  store = finale.store;
  const finaleOutcome = finale.delivery.getCommittedOutcome();
  const finaleCarry = finale.delivery.getCarryover();
  const fractureProg = finale.stage.getSequenceProgress();

  if (
    !finale.gateCall.ok ||
    finale.stage.horizonState !== 'fractured' ||
    !fractureProg.threeNoteChimeSounded ||
    !finale.returnedToMenuCleanly ||
    !finaleOutcome
  ) {
    errors.push('Rustborn Fracture / Last Lift delivery sequence failed');
  }

  // Post-ending Rolling Garage revisit + record-preserving archive replay of Visit 1
  const postEndingRevisit = revisitRustbornGaragePostEnding(store, 'rustborn-visit-1', {
    choiceId: 'three-teeth-tow-hook',
    streetName,
    timestampIso: '2026-11-16T12:00:00.000Z',
  });
  if (
    !postEndingRevisit.recordPreservedUnchanged ||
    postEndingRevisit.stopSnapshot.odometerReading !== '000000' ||
    !postEndingRevisit.stopSnapshot.frontDoorKnockAfter84Years ||
    !postEndingRevisit.stopSnapshot.coilDeparture.coilMissingAtDeparture
  ) {
    errors.push('Post-ending Rolling Garage revisit failed invariants');
  }

  // Final persistence/restore round-trip verification
  persistenceRoundTrips.push(
    verifyRustbornProfilePersistenceRoundTrip(store, 'post-ending-complete', 'loaded', '2026-11-16T12:30:00.000Z')
  );

  const broadcastsOk = broadcasts.every(
    (b) =>
      b.statusOk &&
      b.horizonIntact &&
      b.perspectiveIsRustborn &&
      b.fanBeltTwoNoteChime &&
      b.briefingRetained &&
      b.replayBlockedDuplicateOrder &&
      (b.broadcastId !== 'broadcast-3-public-hearing' || b.voteDelivered)
  );
  const archivesOk = archiveAudits.every((a) => a.futureItemsHidden && a.zeroAuthorNotes) && earlyReplayArchiveSafe;
  const persistenceOk = persistenceRoundTrips.every(
    (p) =>
      p.envelopeValid &&
      p.parseStatus === 'loaded' &&
      p.profileRestoredIdentically &&
      p.siblingCommandsRestoredIdentically &&
      p.revisionPreserved
  );
  const siblingCommandsUntouched = verifySiblingCommandsUnmodified(store);

  if (!broadcastsOk) errors.push('One or more Rustborn broadcasts failed audit');
  if (!archivesOk) errors.push('One or more civilian archive spoiler boundaries failed');
  if (!persistenceOk) errors.push('CampaignProfileStore persistence round-trip failed');
  if (!siblingCommandsUntouched) errors.push('Sibling command record mutated during Rustborn run');

  const finalProfile = store.commands.rustborn;
  const passed =
    zeroHistoryVerified &&
    progressionAudit.passed &&
    broadcastsOk &&
    archivesOk &&
    persistenceOk &&
    siblingCommandsUntouched &&
    errors.length === 0;

  const finaleDeliverySummary = Object.freeze({
    fractureStagesFired: Object.freeze(finale.fractureStagesFired),
    horizonState: finale.stage.horizonState,
    threeNoteChimeSounded: fractureProg.threeNoteChimeSounded,
    dayOneCallsign: finale.gateCall.dayOneGreeting.callsign,
    dayOneWitnessId: finale.gateCall.dayOneGreeting.dayOneWitnessId,
    liftOptionId: finaleOutcome?.optionId ?? '',
    carriedStreetName: finaleCarry.printedStreetName,
    carriedTractorCount: finaleCarry.survivingTractorCount,
    schoolBellCount: finaleOutcome?.localModifierDetails.schoolBellCount ?? 0,
    epilogueStagesFired: Object.freeze(finale.epilogueStagesFired),
    returnedToMenuCleanly: finale.returnedToMenuCleanly,
  });

  const stateHash = computeCanonicalHash({
    variant,
    difficulty,
    streetName,
    survivingTractors,
    completed: finalProfile.completedMissionIds,
    earnedPlans: finalProfile.earnedPlans,
    homeVisitStates: finalProfile.homeVisitStates,
    paidRewards: finalProfile.paidSideJobRewardIds,
    storyFlags: finalProfile.localStoryFlags,
    lastFreightCard: finalProfile.lastFreightCard,
    missionHashes,
    finaleDeliverySummary,
  });

  return Object.freeze({
    passed,
    variant,
    difficulty,
    zeroHistoryVerified,
    chapterProgressionAuditPassed: progressionAudit.passed,
    broadcasts: Object.freeze(broadcasts),
    archiveAudits: Object.freeze(archiveAudits),
    earlyReplayArchiveSafe,
    gateAudits: Object.freeze(gateAudits),
    persistenceRoundTrips: Object.freeze(persistenceRoundTrips),
    missionHashes: Object.freeze(missionHashes) as Readonly<Record<CampaignMissionId, string>>,
    visits: Object.freeze([visit1Result, visit2Result, visit3Result]) as readonly [
      RustbornMileOfTeethResult,
      RustbornLegalTenderResult,
      RustbornFirstDeliveryResult,
    ],
    m8SchoolPull,
    m9CoreRelay,
    finaleDelivery: finaleDeliverySummary,
    postEndingRevisit,
    siblingCommandsUntouched,
    finalProfile,
    finalStore: store,
    errors: Object.freeze(errors),
    stateHash,
  });
}

// ============================================================================
// Acceptance Check 2: Rustborn Continuity Thread Audit + KnowledgeGate Check
// ============================================================================

export type RustbornContinuityThreadId =
  | 'receipt'
  | 'sale_coin'
  | 'garden'
  | 'street_name'
  | 'axle'
  | 'surviving_tractor_count';

export interface RustbornContinuityThreadCheck {
  readonly threadId: RustbornContinuityThreadId;
  readonly label: string;
  readonly discoveredVariantOk: boolean;
  readonly missedVariantOk: boolean;
  readonly discoveredEvidence: string;
  readonly missedEvidence: string;
  readonly passed: boolean;
}

export interface RustbornKnowledgeGateAudit {
  readonly passed: boolean;
  readonly hiddenBeforeSightInHud: boolean;
  readonly hiddenBeforeSightInAudioAndCaptions: boolean;
  readonly hiddenBeforeSightInInspector: boolean;
  readonly scanYieldsShapeOnlyWithoutReadingSecrets: boolean;
  readonly rememberedWeighOfficeFrozenWhenUnseen: boolean;
  readonly witnessedAfterLiveSightWithQualifyingUnit: boolean;
  readonly silentCaptionParityMatchesAudio: boolean;
  readonly zeroWorldMutationDuringProjections: boolean;
}

export interface RustbornContinuityAuditReport {
  readonly passed: boolean;
  readonly threads: readonly RustbornContinuityThreadCheck[];
  readonly knowledgeGate: RustbornKnowledgeGateAudit;
  readonly evidence: {
    readonly receipt: {
      readonly m1RubbingDiscovered: boolean;
      readonly m1SoloRigStillRubbed: boolean;
      readonly m3IntactScaleFraudProved: boolean;
      readonly m3RiverLossStillExcludedMold: boolean;
      readonly m4EarlyDeedTail: boolean;
      readonly m4DeferredDeedTail: boolean;
      readonly lastLiftDiskWeightKg: number;
    };
    readonly saleCoin: {
      readonly m1RelishOutcome: string;
      readonly m4SavedCoinCarried: boolean;
      readonly m4SpentAtFishBooth: boolean;
      readonly m4DeferredCoinLearnedLater: boolean;
      readonly v3BookkeeperCoinProved: boolean;
      readonly v3DeclinedNoCoinFavor: boolean;
    };
    readonly garden: {
      readonly v2GardenFenceSlowdown: boolean;
      readonly v2BlurredSpinSalonCritic: boolean;
      readonly v2DeclinedCoilBark: string | null;
      readonly m5PreparedGardenRevealed: boolean;
      readonly m5SoloLandTrainGardenRevealed: boolean;
      readonly kitchenSoilVessel: string;
      readonly schoolSoilVessel: string;
    };
    readonly streetName: {
      readonly noEndResolved: string;
      readonly endInnResolved: string;
      readonly defaultRoute04Resolved: string;
      readonly lastLiftNoEndAddress: string;
      readonly lastLiftRoute04Address: string;
    };
    readonly axle: {
      readonly m1GearboxKnocksActive: boolean;
      readonly postM1QuoteCredits: number | null;
      readonly postM4QuoteCredits: number | null;
      readonly coilPresentBeforeV3Departure: boolean;
      readonly coilMissingAfterCompletedV3: boolean;
      readonly coilMissingAfterDeclinedV3: boolean;
      readonly m8MakerPlateRevealed: boolean;
      readonly postEndingAxleSheetRolledEmpty: boolean;
    };
    readonly survivingTractorCount: {
      readonly oneTractorWindowSec: number;
      readonly oneTractorLastLiftBells: number;
      readonly fiveTractorWindowSec: number;
      readonly fiveTractorLastLiftBells: number;
      readonly nineTractorWindowSec: number;
      readonly nineTractorLastLiftBells: number;
    };
  };
  readonly stateHash: string;
}

function auditRustbornKnowledgeGateNoSpoilers(): RustbornKnowledgeGateAudit {
  const viewer = createCampaignKnowledgeViewer({ viewerTeam: 0, mode: 'player' });
  let visiblePoints = new Set<string>(['10,10']);

  const makeSim = (tick: number, units: CampaignKnowledgeSimLike['units']): CampaignKnowledgeSimLike => ({
    tick,
    time: tick * CAMPAIGN_SIM_DT,
    tileSize: 2,
    localTeam: 0,
    playerTeam: 0,
    fog: {
      isWorldVisible: (wx, wz) => visiblePoints.has(`${Math.round(wx)},${Math.round(wz)}`),
    },
    units,
    buildings: [],
    reconZones: [],
  });

  const initialLedger: CampaignTeamKnowledgeLedger = {
    team: 0,
    rememberedStructures: {
      'rb03-weigh-office': {
        id: 'rb03-weigh-office',
        label: 'Acid Bridgehead Weigh Office',
        coord: 'C1',
        x: 60,
        z: 18,
        ownerTeam: 2,
        status: 'intact',
        observedAtTick: 10,
        observedAtSimSec: 0.5,
      },
    },
    rememberedBridges: {},
    witnessedClues: {},
    knownRumors: [
      {
        id: 'rumor-deed-trailer',
        kind: 'briefing_survey',
        label: 'Upper inspection deed trailer rumor',
        coord: 'B1',
        x: 40,
        z: 20,
        source: 'Aunt Coil',
        reportedAtTick: 5,
        reportedAtSimSec: 0.25,
        claim: 'Road company printer trailer parked on upper inspection loop.',
      },
    ],
  };

  const baseWorld: CampaignKnowledgeWorld = {
    scenarioId: 'rustborn-continuity-knowledge-audit',
    clues: [
      {
        id: 'clue-m4-one-coin-tail',
        kind: 'note',
        coord: 'B1',
        x: 40,
        z: 20,
        shapeLabel: 'Parked upper-road trailer silhouette',
        shapeClass: 'vehicle',
        scanCanRevealShape: true,
        witnessedTitle: 'One-coin original road purchase tail',
        witnessedSummary: 'Deed printer tail shows Gale sold the road rights for one coin.',
        noteText: 'ORIGINAL PURCHASE PRICE: ONE COIN',
        witnessRequirement: { requiresCurrentSight: true, maxDistance: 10, requiredUnitTypes: ['scout', 'engineer'] },
      },
      {
        id: 'clue-m8-coil-locker-axle',
        kind: 'note',
        coord: 'E1',
        x: 88,
        z: 22,
        shapeLabel: 'Mine door school locker silhouette',
        shapeClass: 'structure',
        scanCanRevealShape: true,
        witnessedTitle: 'Polished replacement axle inside school locker',
        witnessedSummary: 'Maker plate reveals Coil machined the axle from her own rear end.',
        noteText: 'A. COIL. ONLY ONE MADE',
        witnessRequirement: { requiresCurrentSight: true, maxDistance: 10, requiredUnitTypes: ['scout', 'towrig'] },
      },
    ],
    contacts: [
      {
        id: 'contact-m9-classmate-collector',
        entityId: 909,
        callsign: 'Blacked-out Collector',
        shapeLabel: 'Unmarked collector cab',
        team: 1,
        coord: 'D2',
        x: 74,
        z: 30,
        alive: true,
        moving: false,
        scanCanRevealShape: true,
        passengerIdentity: 'Attendance-register classmate',
        noteText: 'Recognizes his old school hat from the attendance roll.',
        witnessRequirement: { requiresCurrentSight: true, maxDistance: 10, requiredUnitTypes: ['scout', 'towrig'] },
      },
    ],
    structures: [
      {
        id: 'rb03-weigh-office',
        label: 'Acid Bridgehead Weigh Office',
        coord: 'C1',
        x: 60,
        z: 18,
        ownerTeam: 2,
        // Reality changed to destroyed while out of sight — remembered memory MUST stay 'intact'!
        status: 'destroyed',
      },
    ],
    bridges: [],
    publicDispatches: [],
    sensoryCues: [
      {
        id: 'cue-m8-axle-chime',
        channel: 'local_audio',
        emittedAtTick: 20,
        emittedAtSimSec: 1.0,
        x: 88,
        z: 22,
        coord: 'E1',
        audioCueId: 'comm:sfx:rustborn-tin-pavement-bell',
        soundDescription: 'Locker latch clicks open revealing the polished A. COIL. ONLY ONE MADE axle.',
        verbatimText: 'A. COIL. ONLY ONE MADE',
      },
    ],
    activeScans: [
      {
        id: 'scrap-dish-ping-m4',
        team: 0,
        x: 40,
        z: 20,
        radius: 12,
        startedAtTick: 18,
        expiresAtTick: 40,
      },
    ],
    teamLedgers: { 0: initialLedger },
  };

  const beforeHash = computeCanonicalHash(baseWorld);
  const farSim = makeSim(20, [{ id: 1, type: 'scout', team: 0, x: 10, z: 10, hp: 120 }]);

  // 1. Before allied sight (with Scrap-Dish Ping active on B1 only):
  const hudBefore = projectCampaignHudObservation(farSim, baseWorld, viewer);
  const audioBefore = projectCampaignAudioObservation(farSim, baseWorld, viewer);
  const capBefore = projectCampaignCaptionObservation(farSim, baseWorld, viewer);
  const mcpBefore = projectCampaignWebMcpObservation(farSim, baseWorld, viewer);
  const axleInspBefore = getCampaignEntityInspectorView(
    farSim,
    { id: 'clue-m8-coil-locker-axle', kind: 'clue' },
    baseWorld,
    viewer
  );
  const deedInspScan = getCampaignEntityInspectorView(
    farSim,
    { id: 'clue-m4-one-coin-tail', kind: 'clue' },
    baseWorld,
    viewer
  );

  const hiddenBeforeSightInHud =
    !hudBefore.currentSight.clues.some((c) => c.id === 'clue-m8-coil-locker-axle') &&
    !hudBefore.currentSight.contacts.some((c) => c.id === 'contact-m9-classmate-collector') &&
    !mcpBefore.captions.some((c) => (c.verbatimText ?? '').includes('A. COIL'));

  const hiddenBeforeSightInAudioAndCaptions = audioBefore.cues.length === 0 && capBefore.captions.length === 0;
  const hiddenBeforeSightInInspector = !axleInspBefore.visible && axleInspBefore.noteText === null;

  // Scrap-Dish Ping at B1 yields coarse shape_contact ONLY — never reads "ONE COIN"!
  const scanYieldsShapeOnlyWithoutReadingSecrets =
    deedInspScan.visible &&
    deedInspScan.discoveryMode === 'shape_contact' &&
    deedInspScan.noteText === null &&
    !canonicalJsonStringify(hudBefore).includes('ONE COIN');

  // Unseen Weigh Office collapse stays frozen at 'intact' in remembered_scene!
  const rememberedWeighOfficeFrozenWhenUnseen =
    hudBefore.rememberedScene.structures.some((s) => s.id === 'rb03-weigh-office' && s.status === 'intact') &&
    !hudBefore.currentSight.structures.some((s) => s.id === 'rb03-weigh-office');

  // 2. Move Technical into live sight of B1 and E1 -> clues promote to witnessed_discovery!
  visiblePoints = new Set<string>(['40,20', '88,22']);
  const closeSim = makeSim(35, [
    { id: 1, type: 'scout', team: 0, x: 40, z: 20, hp: 120 },
    { id: 2, type: 'towrig', team: 0, x: 88, z: 22, hp: 260 },
  ]);
  const updatedLedger = advanceCampaignKnowledgeLedger(initialLedger, closeSim, baseWorld, viewer);
  const witnessedWorld: CampaignKnowledgeWorld = {
    ...baseWorld,
    teamLedgers: { 0: updatedLedger },
  };
  const hudAfter = projectCampaignHudObservation(closeSim, witnessedWorld, viewer);
  const audioAfter = projectCampaignAudioObservation(closeSim, witnessedWorld, viewer);
  const capAfter = projectCampaignCaptionObservation(closeSim, witnessedWorld, viewer);

  const witnessedDeed = hudAfter.currentSight.clues.find((c) => c.id === 'clue-m4-one-coin-tail');
  const witnessedAxle = hudAfter.currentSight.clues.find((c) => c.id === 'clue-m8-coil-locker-axle');
  const witnessedAfterLiveSightWithQualifyingUnit =
    witnessedDeed?.discoveryMode === 'witnessed_discovery' &&
    witnessedDeed.noteText === 'ORIGINAL PURCHASE PRICE: ONE COIN' &&
    witnessedAxle?.discoveryMode === 'witnessed_discovery' &&
    witnessedAxle.noteText === 'A. COIL. ONLY ONE MADE';

  const silentCaptionParityMatchesAudio =
    audioAfter.cues.length === 1 &&
    capAfter.captions.length === 1 &&
    capAfter.captions[0].id === audioAfter.cues[0].id &&
    capAfter.captions[0].verbatimText === 'A. COIL. ONLY ONE MADE';

  const zeroWorldMutationDuringProjections = computeCanonicalHash(baseWorld) === beforeHash;

  return Object.freeze({
    passed:
      hiddenBeforeSightInHud &&
      hiddenBeforeSightInAudioAndCaptions &&
      hiddenBeforeSightInInspector &&
      scanYieldsShapeOnlyWithoutReadingSecrets &&
      rememberedWeighOfficeFrozenWhenUnseen &&
      witnessedAfterLiveSightWithQualifyingUnit &&
      silentCaptionParityMatchesAudio &&
      zeroWorldMutationDuringProjections,
    hiddenBeforeSightInHud,
    hiddenBeforeSightInAudioAndCaptions,
    hiddenBeforeSightInInspector,
    scanYieldsShapeOnlyWithoutReadingSecrets,
    rememberedWeighOfficeFrozenWhenUnseen,
    witnessedAfterLiveSightWithQualifyingUnit,
    silentCaptionParityMatchesAudio,
    zeroWorldMutationDuringProjections,
  });
}

function buildRustbornProfileThroughM8(params: {
  readonly streetName: string;
  readonly survivingTractors: number;
  readonly declineVisit3: boolean;
}): CampaignProfileStore {
  let store = createFreshCampaignProfileStore('2026-11-01T06:00:00.000Z');
  for (let idx = 1; idx <= 8; idx++) {
    const ch = idx as CampaignMissionIndex;
    const mid = makeMissionId('rustborn', ch);
    let flags: Record<string, boolean | string | number> = { ...getRustbornMission(mid).carryover.emittedFlags };
    if (ch === 7) {
      flags = { ...flags, 'rustborn.street_name': params.streetName, 'rustborn-07.street_name': params.streetName };
    } else if (ch === 8) {
      const pull = rehearseRustborn08SchoolPull({
        survivingTractors: params.survivingTractors,
        useMechanicRecovery: params.survivingTractors > 1,
      });
      flags = { ...pull.carryForwardFlags };
    }
    store = recordMissionVictory(store, {
      missionId: mid,
      durationSec: 600 + ch * 120,
      storyFlags: flags,
      timestampIso: `2026-11-0${ch}T12:00:00.000Z`,
    }).store;
    if (ch === 7) {
      store = rehearseRustbornFirstDelivery({
        store,
        streetName: params.streetName,
        decline: params.declineVisit3,
        timestampIso: '2026-11-10T18:00:00.000Z',
      }).store;
    }
  }
  store = recordMissionVictory(store, {
    missionId: 'rustborn-09',
    durationSec: 1500,
    storyFlags: RUSTBORN_MISSION_09.carryover.emittedFlags,
    timestampIso: '2026-11-12T04:46:00.000Z',
  }).store;
  return store;
}

/**
 * Verifies all six Rustborn continuity threads across winning/discovered AND missed-discovery
 * variants, plus `#332` `knowledgeGate.ts` spoiler-boundary isolation.
 */
export function auditRustbornContinuityThreads(): RustbornContinuityAuditReport {
  // 1. The receipt (M1 rubbing -> M3 weigh office/mold -> M4 printer tail -> M7 brass receipt -> Last Lift 31 kg disk)
  const m1Relish = runAuthoredBranchById(RUSTBORN_MISSION_01, 'relish-to-diner-east-bridge', 'standard');
  const m1Solo = runAuthoredBranchById(RUSTBORN_MISSION_01, 'solo-rig-west-ford', 'standard');
  const m3Intact = runAuthoredBranchById(RUSTBORN_MISSION_03, 'honest-scale-intact-office', 'standard');
  const m3RiverLoss = runAuthoredBranchById(RUSTBORN_MISSION_03, 'office-lost-in-river-bank-tonnage', 'standard');
  const m4SaveCoin = runAuthoredBranchById(RUSTBORN_MISSION_04, 'save-one-coin-for-registry', 'standard');
  const m4SpendCoin = runAuthoredBranchById(RUSTBORN_MISSION_04, 'spend-coin-emergency-brake-paused-print', 'standard');
  const m4NoDog = runAuthoredBranchById(RUSTBORN_MISSION_04, 'no-dog-learn-coin-later', 'standard');

  const sampleLiftStore = buildRustbornProfileThroughM8({
    streetName: 'NO END',
    survivingTractors: 5,
    declineVisit3: false,
  });
  const liftDiskCheck = new LastLiftDeliveryController({
    playerCommandId: 'rustborn',
    profile: sampleLiftStore.commands.rustborn,
  });
  liftDiskCheck.reserveGroup('rustborn-lift-kitchen');
  liftDiskCheck.ringFreightBell({ explicitBellRing: true, timestampIso: '2026-11-12T05:10:00.000Z' });
  const photo = liftDiskCheck.getAfterActionPhoto();

  const receiptDiscoveredOk =
    m1Relish.report.outcome === 'victory' &&
    m1Relish.carryoverFlags['rustborn.m1_bell_rubbing_preserved'] === true &&
    m3Intact.carryoverFlags['rustborn.m3_weigh_office_intact'] === true &&
    m3Intact.carryoverFlags['rustborn.m3_scale_fraud_proved'] === true &&
    m3Intact.carryoverFlags['rustborn.m3_mold_excluded'] === true &&
    m4SaveCoin.carryoverFlags['rustborn.m4_one_coin_discovered_early'] === true &&
    photo?.originalPunchedDiskPresent === true &&
    photo.diskWeightKg === 31;
  const receiptMissedOk =
    m1Solo.report.outcome === 'victory' &&
    m1Solo.carryoverFlags['rustborn.m1_solo_rig_finish'] === true &&
    m1Solo.carryoverFlags['rustborn.m1_bell_rubbing_preserved'] === true &&
    m3RiverLoss.carryoverFlags['rustborn.m3_weigh_office_intact'] === false &&
    m3RiverLoss.carryoverFlags['rustborn.m3_mold_excluded'] === true &&
    m4NoDog.carryoverFlags['rustborn.m4_one_coin_discovered_early'] === false &&
    photo?.diskWeightKg === 31;

  // 2. Sale coin (Bad change -> saucer trade -> one-coin saved vs spent at fish booth / deferred -> Visit 3 coin)
  const v3CoinDone = rehearseRustbornFirstDelivery({ streetName: 'NO END', deliveryMethod: 'renumber-family-front' });
  const v3CoinDeclined = rehearseRustbornFirstDelivery({ decline: true });
  const saleCoinDiscoveredOk =
    m1Relish.carryoverFlags['rustborn.m1_relish_outcome'] === 'diner_tip' &&
    m4SaveCoin.carryoverFlags['rustborn.m4_one_coin_carried'] === true &&
    m4SaveCoin.carryoverFlags['rustborn.m4_spent_coin_at_fish_booth'] === false &&
    v3CoinDone.bookkeeperCoinProvedStreet &&
    v3CoinDone.childrenGotSweets;
  const saleCoinMissedOk =
    m4SpendCoin.report.outcome === 'victory' &&
    m4SpendCoin.carryoverFlags['rustborn.m4_spent_coin_at_fish_booth'] === true &&
    m4SpendCoin.carryoverFlags['rustborn.m4_one_coin_carried'] === false &&
    m4NoDog.report.outcome === 'victory' &&
    m4NoDog.carryoverFlags['rustborn.m4_one_coin_carried'] === false &&
    !v3CoinDeclined.bookkeeperCoinProvedStreet;

  // 3. Garden (Visit 2 garden-fence slowdown vs Spin Salon / declined -> M5 missing Kite garden -> Last Lift soil vessel)
  const v2Garden = rehearseRustbornLegalTender({ photoOutcome: 'garden_fence_slowdown' });
  const v2Blur = rehearseRustbornLegalTender({ photoOutcome: 'blurred_spin_salon' });
  const v2Declined = rehearseRustbornLegalTender({ decline: true });
  const m5Prepared = runAuthoredBranchById(RUSTBORN_MISSION_05, 'scrap-fortress-portrait-scatter-detour', 'standard');
  const m5SoloTrain = runAuthoredBranchById(RUSTBORN_MISSION_05, 'left-all-movable-shops-behind', 'standard');

  const kitchenDelivery = new LastLiftDeliveryController({
    playerCommandId: 'rustborn',
    profile: sampleLiftStore.commands.rustborn,
  });
  kitchenDelivery.reserveGroup('rustborn-lift-kitchen');
  const kitchenOutcome = kitchenDelivery.ringFreightBell({ explicitBellRing: true }).outcome;

  const schoolDelivery = new LastLiftDeliveryController({
    playerCommandId: 'rustborn',
    profile: sampleLiftStore.commands.rustborn,
  });
  schoolDelivery.reserveGroup('rustborn-lift-school');
  const schoolOutcome = schoolDelivery.ringFreightBell({ explicitBellRing: true }).outcome;

  const gardenDiscoveredOk =
    v2Garden.gardenFenceMadeSundaySlowDown &&
    v2Garden.stationaryBuildingRateWon &&
    resolveRustbornCarryForward(v2Garden.store.commands.rustborn).propertyPortrait.skipsClaimsTentInM5 &&
    m5Prepared.carryoverFlags['rustborn.m5_skipped_claims_tent'] === true &&
    m5Prepared.carryoverFlags['rustborn.m5_missing_garden_revealed'] === true &&
    kitchenOutcome?.localModifierDetails.soilVessel === 'baking tray';
  const gardenMissedOk =
    v2Blur.spinSalonCriticScheduled &&
    !v2Blur.stationaryBuildingRateWon &&
    v2Declined.missedVisitCoilBarkCueId === 'voice:coil:optional-missed-visit-bark' &&
    m5SoloTrain.report.outcome === 'victory' &&
    m5SoloTrain.carryoverFlags['rustborn.m5_left_all_shops_behind'] === true &&
    m5SoloTrain.carryoverFlags['rustborn.m5_missing_garden_revealed'] === true &&
    schoolOutcome?.localModifierDetails.soilVessel === 'hubcap and return truck';

  // 4. Street name (M7 NO END / END INN vs Route 04 -> resolvePrintedStreetAddressName -> Visit 3 -> Last Lift)
  const m7NoEnd = runAuthoredBranchById(RUSTBORN_MISSION_07, 'mint-no-end-replace-dislodged', 'standard');
  const m7EndInn = runAuthoredBranchById(RUSTBORN_MISSION_07, 'mint-end-inn-dual-ns', 'standard');
  const m7Route04 = runAuthoredBranchById(RUSTBORN_MISSION_07, 'accept-default-route-04', 'standard');
  const storeNoEnd = buildRustbornProfileThroughM8({
    streetName: 'NO END',
    survivingTractors: 5,
    declineVisit3: false,
  });
  const storeEndInn = buildRustbornProfileThroughM8({
    streetName: 'END INN',
    survivingTractors: 5,
    declineVisit3: false,
  });
  const storeRoute04 = buildRustbornProfileThroughM8({
    streetName: 'Route 04',
    survivingTractors: 1,
    declineVisit3: true,
  });

  const resolvedNoEnd = resolvePrintedStreetAddressName(storeNoEnd.commands.rustborn);
  const resolvedEndInn = resolvePrintedStreetAddressName(storeEndInn.commands.rustborn);
  const resolvedRoute04 = resolvePrintedStreetAddressName(storeRoute04.commands.rustborn);
  const liftCarryNoEnd = resolveLastLiftCarryover(undefined, storeNoEnd.commands.rustborn);
  const liftCarryRoute04 = resolveLastLiftCarryover(undefined, storeRoute04.commands.rustborn);

  const streetDiscoveredOk =
    m7NoEnd.carryoverFlags['rustborn.street_name'] === 'NO END' &&
    m7EndInn.carryoverFlags['rustborn.street_name'] === 'END INN' &&
    resolvedNoEnd.streetName === 'NO END' &&
    resolvedNoEnd.isCustomMintedName &&
    resolvedNoEnd.source === 'rustborn_07_salvaged_type' &&
    resolvedEndInn.streetName === 'END INN' &&
    resolvedEndInn.isCustomMintedName &&
    liftCarryNoEnd.printedStreetName === 'NO END';
  const streetMissedOk =
    m7Route04.carryoverFlags['rustborn.street_name'] === 'Route 04' &&
    resolvedRoute04.streetName === 'Route 04' &&
    !resolvedRoute04.isCustomMintedName &&
    resolvedRoute04.source === 'default_route_04' &&
    liftCarryRoute04.printedStreetName === 'Route 04';

  // 5. Axle (M1 gearbox knocks -> V1/V2 falling quote & Coil present -> V3 completed & declined Coil-missing -> M8 A. COIL. ONLY ONE MADE)
  const v1Stop = resolveRustbornGarageStop(rehearseRustbornMileOfTeeth({ teethRaised: 4 }).store.commands.rustborn, {
    stop: 'post_m1',
  });
  const v2Stop = resolveRustbornGarageStop(v2Garden.store.commands.rustborn, { stop: 'post_m4' });
  let preV3Store = createFreshCampaignProfileStore('2026-11-01T06:00:00.000Z');
  for (let i = 1; i <= 7; i++) {
    preV3Store = recordMissionVictory(preV3Store, {
      missionId: makeMissionId('rustborn', i as CampaignMissionIndex),
      timestampIso: `2026-11-0${i}T12:00:00.000Z`,
    }).store;
  }
  const coilBeforeV3 = resolveRustbornCoilInvariant(preV3Store.commands.rustborn, 'post_m7', false);
  const v3AfterComplete = rehearseRustbornFirstDelivery({ store: preV3Store, streetName: 'NO END', decline: false });
  const v3AfterDecline = rehearseRustbornFirstDelivery({ store: preV3Store, streetName: 'Route 04', decline: true });
  const m8OnePull = rehearseRustborn08SchoolPull({ survivingTractors: 1, useMechanicRecovery: false });
  const m8AxleBranch = runAuthoredBranchById(RUSTBORN_MISSION_08, 'one-surviving-tractor-climb', 'standard');
  const postEndStop = resolveRustbornGarageStop(storeNoEnd.commands.rustborn, { stop: 'post_ending' });

  const axleDiscoveredOk =
    RUSTBORN_MISSION_01.carryover.emittedFlags['rustborn.m1_gearbox_knocks_active'] === true &&
    v1Stop.axleLift.wrongAxleOnLift &&
    v1Stop.axleLift.matchingOldWeldCount === 3 &&
    v1Stop.axleLift.quotationCredits === 420 &&
    v2Stop.axleLift.quotationCredits === 295 &&
    coilBeforeV3.coilPresentInGarage &&
    !coilBeforeV3.coilMissingAtDeparture &&
    v3AfterComplete.coilDeparture.coilMissingAtDeparture &&
    !v3AfterComplete.coilDeparture.coilPresentInGarage &&
    v3AfterComplete.coilDeparture.axleSheetRolledEmpty &&
    m8OnePull.coilMakerPlateRevealed &&
    RUSTBORN_MISSION_08.discoveries.some(
      (d) => d.id === 'rb08-coil-maker-plate-axle' && d.label.includes('A. COIL. ONLY ONE MADE')
    ) &&
    postEndStop.axleLift.sheetState === 'rolled_tight_empty';
  const axleMissedOk =
    v3AfterDecline.coilDeparture.coilMissingAtDeparture &&
    !v3AfterDecline.coilDeparture.coilPresentInGarage &&
    v3AfterDecline.coilDeparture.garageWallFoldedBack &&
    v3AfterDecline.coilDeparture.axleSheetRolledEmpty &&
    m8AxleBranch.carryoverFlags['rustborn.m8_coil_axle_revealed'] === true;

  // 6. Surviving tractor count (1 vs mechanic recovery 5 vs full 9 -> #327 TRACTOR_COUNT_RULES -> M9 -> Last Lift)
  const pull1 = rehearseRustborn08SchoolPull({ survivingTractors: 1, useMechanicRecovery: false });
  const pull5 = rehearseRustborn08SchoolPull({ survivingTractors: 5, useMechanicRecovery: true });
  const pull9 = rehearseRustborn08SchoolPull({ survivingTractors: 9, useMechanicRecovery: true });
  const relay1 = rehearseRustborn09CoreRelay({ survivingTractorsFromM8: pull1.survivingTractors });
  const relay5 = rehearseRustborn09CoreRelay({ survivingTractorsFromM8: pull5.survivingTractors });
  const relay9 = rehearseRustborn09CoreRelay({ survivingTractorsFromM8: pull9.survivingTractors });

  const liftForTractors = (count: number): number => {
    const s = buildRustbornProfileThroughM8({ streetName: 'NO END', survivingTractors: count, declineVisit3: false });
    const ctrl = new LastLiftDeliveryController({ playerCommandId: 'rustborn', profile: s.commands.rustborn });
    ctrl.reserveGroup('rustborn-lift-kitchen');
    const res = ctrl.ringFreightBell({ explicitBellRing: true });
    return res.outcome?.localModifierDetails.schoolBellCount ?? -1;
  };
  const bells1 = liftForTractors(1);
  const bells5 = liftForTractors(5);
  const bells9 = liftForTractors(9);

  const tractorsDiscoveredOk =
    pull5.passed &&
    pull5.day12CrossingWindowSec === TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(5) &&
    relay5.crossingWindowSec === 114 &&
    bells5 === 5 &&
    pull9.passed &&
    pull9.day12CrossingWindowSec === TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(9) &&
    relay9.crossingWindowSec === 138 &&
    bells9 === 9;
  const tractorsMissedOk =
    pull1.passed &&
    pull1.survivingTractors === 1 &&
    pull1.day12CrossingWindowSec === TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(1) &&
    relay1.crossingWindowSec === 90 &&
    relay1.bellCount === 1 &&
    bells1 === 1;

  const knowledgeGate = auditRustbornKnowledgeGateNoSpoilers();

  const threads: readonly RustbornContinuityThreadCheck[] = Object.freeze([
    Object.freeze({
      threadId: 'receipt',
      label: 'The receipt (M1 tram rubbing -> M3 scale/mold -> M4 deed tail -> M7 brass receipt -> Last Lift disk)',
      discoveredVariantOk: receiptDiscoveredOk,
      missedVariantOk: receiptMissedOk,
      discoveredEvidence:
        'M1 greasy bell rubbing preserved -> M3 honest scale & intact office -> M4 one-coin deed tail -> 31 kg Last Lift disk.',
      missedEvidence:
        'M1 solo Rig keeps bell rubbing -> M3 river loss excludes mold -> M4 defers deed tail -> M7 & 31 kg Last Lift disk intact.',
      passed: receiptDiscoveredOk && receiptMissedOk,
    }),
    Object.freeze({
      threadId: 'sale_coin',
      label: 'Sale coin (M1 Bad change -> M4 saucer/coin saved vs spent/deferred -> M7 & Visit 3)',
      discoveredVariantOk: saleCoinDiscoveredOk,
      missedVariantOk: saleCoinMissedOk,
      discoveredEvidence:
        'Bad change relish traded at diner -> M4 saucer earns carried coin -> Visit 3 bookkeeper coin proves street.',
      missedEvidence:
        'Both M4 spent-coin fish booth emergency lowering and deferred no-dog routes resolve cleanly at M7 & declined Visit 3.',
      passed: saleCoinDiscoveredOk && saleCoinMissedOk,
    }),
    Object.freeze({
      threadId: 'garden',
      label: "Garden (Visit 2 garden-fence slowdown -> M5 Kite's missing garden -> Last Lift soil vessel)",
      discoveredVariantOk: gardenDiscoveredOk,
      missedVariantOk: gardenMissedOk,
      discoveredEvidence:
        'Visit 2 garden-fence curtain skips M5 claims tent -> M5 exposes Kite garden -> kitchen Last Lift spreads soil in baking tray.',
      missedEvidence:
        'Blurred Spin Salon / declined Visit 2 Coil bark -> M5 solo Land-Train still exposes Kite garden -> school Last Lift uses hubcap + return truck.',
      passed: gardenDiscoveredOk && gardenMissedOk,
    }),
    Object.freeze({
      threadId: 'street_name',
      label: 'Street name (M7 NO END / END INN vs default Route 04 -> Visit 3 -> Last Lift Kite soil)',
      discoveredVariantOk: streetDiscoveredOk,
      missedVariantOk: streetMissedOk,
      discoveredEvidence:
        'M7 salvaged storefront type mints NO END / END INN via resolvePrintedStreetAddressName and addresses Kite topsoil in Last Lift.',
      missedEvidence:
        'Skipping storefront type cleanly resolves default Route 04 through Visit 3 and Last Lift Kite topsoil.',
      passed: streetDiscoveredOk && streetMissedOk,
    }),
    Object.freeze({
      threadId: 'axle',
      label: 'Axle (M1 gearbox knocks -> falling quote -> strict Coil-missing at V3 -> M8 A. COIL. ONLY ONE MADE)',
      discoveredVariantOk: axleDiscoveredOk,
      missedVariantOk: axleMissedOk,
      discoveredEvidence:
        'Wrong axle (3 welds) quote drops 420 -> 295 -> Visit 3 folds wall & rolls sheet empty -> M8 reveals A. COIL. ONLY ONE MADE.',
      missedEvidence:
        'Declining Visit 3 still enforces strict Coil-missing-at-departure & rolled empty axle sheet; M8 1-tractor climb still reveals maker plate.',
      passed: axleDiscoveredOk && axleMissedOk,
    }),
    Object.freeze({
      threadId: 'surviving_tractor_count',
      label: 'Surviving tractor count (M8 1 vs 5 vs 9 tractors -> #327 TRACTOR_COUNT_RULES -> M9 -> Last Lift bells)',
      discoveredVariantOk: tractorsDiscoveredOk,
      missedVariantOk: tractorsMissedOk,
      discoveredEvidence:
        'Mechanic recovery (5 -> 114s / 5 bells) and full-9 (9 -> 138s / 9 bells) carry verbatim through M9 CoreRelay and Last Lift bell count.',
      missedEvidence:
        'Minimal 1 surviving tractor (90s / 1 bell) carries verbatim through M9 CoreRelay and Last Lift bell count without defaulting to 5.',
      passed: tractorsDiscoveredOk && tractorsMissedOk,
    }),
  ]);

  const evidence = Object.freeze({
    receipt: Object.freeze({
      m1RubbingDiscovered: m1Relish.carryoverFlags['rustborn.m1_bell_rubbing_preserved'] === true,
      m1SoloRigStillRubbed: m1Solo.carryoverFlags['rustborn.m1_bell_rubbing_preserved'] === true,
      m3IntactScaleFraudProved: m3Intact.carryoverFlags['rustborn.m3_scale_fraud_proved'] === true,
      m3RiverLossStillExcludedMold: m3RiverLoss.carryoverFlags['rustborn.m3_mold_excluded'] === true,
      m4EarlyDeedTail: m4SaveCoin.carryoverFlags['rustborn.m4_one_coin_discovered_early'] === true,
      m4DeferredDeedTail: m4NoDog.carryoverFlags['rustborn.m4_one_coin_discovered_early'] === false,
      lastLiftDiskWeightKg: photo?.diskWeightKg ?? 0,
    }),
    saleCoin: Object.freeze({
      m1RelishOutcome: String(m1Relish.carryoverFlags['rustborn.m1_relish_outcome'] ?? ''),
      m4SavedCoinCarried: m4SaveCoin.carryoverFlags['rustborn.m4_one_coin_carried'] === true,
      m4SpentAtFishBooth: m4SpendCoin.carryoverFlags['rustborn.m4_spent_coin_at_fish_booth'] === true,
      m4DeferredCoinLearnedLater: m4NoDog.carryoverFlags['rustborn.m4_one_coin_discovered_early'] === false,
      v3BookkeeperCoinProved: v3CoinDone.bookkeeperCoinProvedStreet,
      v3DeclinedNoCoinFavor: !v3CoinDeclined.bookkeeperCoinProvedStreet,
    }),
    garden: Object.freeze({
      v2GardenFenceSlowdown: v2Garden.gardenFenceMadeSundaySlowDown,
      v2BlurredSpinSalonCritic: v2Blur.spinSalonCriticScheduled,
      v2DeclinedCoilBark: v2Declined.missedVisitCoilBarkCueId,
      m5PreparedGardenRevealed: m5Prepared.carryoverFlags['rustborn.m5_missing_garden_revealed'] === true,
      m5SoloLandTrainGardenRevealed: m5SoloTrain.carryoverFlags['rustborn.m5_missing_garden_revealed'] === true,
      kitchenSoilVessel: kitchenOutcome?.localModifierDetails.soilVessel ?? '',
      schoolSoilVessel: schoolOutcome?.localModifierDetails.soilVessel ?? '',
    }),
    streetName: Object.freeze({
      noEndResolved: resolvedNoEnd.streetName,
      endInnResolved: resolvedEndInn.streetName,
      defaultRoute04Resolved: resolvedRoute04.streetName,
      lastLiftNoEndAddress: liftCarryNoEnd.printedStreetName,
      lastLiftRoute04Address: liftCarryRoute04.printedStreetName,
    }),
    axle: Object.freeze({
      m1GearboxKnocksActive: RUSTBORN_MISSION_01.carryover.emittedFlags['rustborn.m1_gearbox_knocks_active'] === true,
      postM1QuoteCredits: v1Stop.axleLift.quotationCredits,
      postM4QuoteCredits: v2Stop.axleLift.quotationCredits,
      coilPresentBeforeV3Departure: coilBeforeV3.coilPresentInGarage && !coilBeforeV3.coilMissingAtDeparture,
      coilMissingAfterCompletedV3: v3AfterComplete.coilDeparture.coilMissingAtDeparture,
      coilMissingAfterDeclinedV3: v3AfterDecline.coilDeparture.coilMissingAtDeparture,
      m8MakerPlateRevealed: m8OnePull.coilMakerPlateRevealed,
      postEndingAxleSheetRolledEmpty: postEndStop.axleLift.sheetState === 'rolled_tight_empty',
    }),
    survivingTractorCount: Object.freeze({
      oneTractorWindowSec: relay1.crossingWindowSec,
      oneTractorLastLiftBells: bells1,
      fiveTractorWindowSec: relay5.crossingWindowSec,
      fiveTractorLastLiftBells: bells5,
      nineTractorWindowSec: relay9.crossingWindowSec,
      nineTractorLastLiftBells: bells9,
    }),
  });

  const passed = threads.every((t) => t.passed) && knowledgeGate.passed;
  return Object.freeze({
    passed,
    threads,
    knowledgeGate,
    evidence,
    stateHash: computeCanonicalHash({
      threads,
      knowledgeGate,
      evidence,
      relayHashes: [relay1.stateHash, relay5.stateHash, relay9.stateHash],
    }),
  });
}

// ============================================================================
// Acceptance Check 3: Failure Load -> Earlier Replay -> Resume & Joint Handoff
// ============================================================================

export interface RustbornRecoveryAndHandoffReport {
  readonly passed: boolean;
  readonly checkpointReplayRecovery: {
    readonly passed: boolean;
    readonly failedMissionId: 'rustborn-07';
    readonly checkpointId: string;
    readonly replayedMissionId: 'rustborn-03';
    readonly serializedEnvelopeRecoveredInterrupted: boolean;
    readonly serializedCheckpointVerified: boolean;
    readonly replayHistoricalCh3LimitsEnforced: boolean;
    readonly replayExcludedLaterPlans: boolean;
    readonly replayBlockedDuplicateReward: boolean;
    readonly laterProgressAndStoryFlagsPreserved: boolean;
    readonly standingCh7PlansPreserved: boolean;
    readonly resumedFromLastViableCheckpoint: boolean;
    readonly resumedMissionCompletedAndUnlockedM8AndVisit3: boolean;
  };
  readonly jointHandoffParity: {
    readonly passed: boolean;
    readonly m9OneTractorWetInterceptPassed: boolean;
    readonly m9NineTractorLighthousePassed: boolean;
    readonly m9CollectorExitDefeatVerified: boolean;
    readonly leg2Chitin0419ToLeg3Rustborn0431Exact: boolean;
    readonly leg3Rustborn0431ToLeg4Aurelia0446Exact: boolean;
    readonly leg6Joint0502StrikerExact: boolean;
    readonly witnessedOtherFourLegsZeroRemoteSight: boolean;
    readonly singletonCoreAndSpeedParity: boolean;
    readonly transportAirliftSalvagerBypassesRejected: boolean;
    readonly gateCallSelectsJointStrikerForRustborn: boolean;
    readonly dayOneCallsign: string;
    readonly dayOneWitnessId: string;
    readonly telephoneFramingMatchesProse: boolean;
    readonly schoolRoadLayout55x50Valid: boolean;
    readonly whiteLineHoldAndExplicitFractureComplete: boolean;
    readonly lastLiftIndependentCompletionWithoutOtherFactions: boolean;
    readonly threeNoteChimeCueId: string;
  };
  readonly stateHash: string;
}

function createRustbornCheckpointHarness(mission: CampaignMissionDef) {
  const objectiveOverrides = Object.fromEntries(
    mission.objectives
      .filter((o) => o.priority === 'primary')
      .map((o) => [o.id, { completeWhen: { kind: 'flag_equals' as const, flag: `rb_done:${o.id}`, value: true } }])
  );
  const scenarioDef = createRuntimeScenarioFromMission(mission, {
    objectiveOverrides,
    defeatRules: [
      {
        id: `${mission.id}:loss-check`,
        reason: mission.retry.defeatConditions[0] ?? 'Mission lost',
        when: { kind: 'flag_equals', flag: 'rb_loss_triggered', value: true },
      },
    ],
  });
  const engine = new CampaignScenarioEngine(scenarioDef, { seed: 40807, difficulty: 'standard' });
  let curTick = 0;
  let cmdSeq = 1;
  let savedBlob: Record<string, unknown> = {
    v: SAVE_VERSION,
    mapgenVersion: 1,
    tick: 0,
    teams: [{ id: 0, defeated: false }],
  };
  const sim: CampaignCheckpointSimLike = {
    tick: 0,
    time: 0,
    localTeam: 0,
    playerTeam: 0,
    teams: [
      { id: 0, defeated: false, surrendered: false, credits: mission.economy.credits, alloy: mission.economy.alloy },
    ],
    units: [],
    buildings: [],
    campaignRuntime: engine,
    serializeState: () => ({ ...savedBlob, tick: curTick }),
    restoreState: (snap) => {
      savedBlob = { ...snap };
      curTick = typeof snap.tick === 'number' ? snap.tick : curTick;
      sim.tick = curTick;
      return true;
    },
  };
  const applyFlag = (flag: string, value: boolean): void => {
    curTick += 1;
    sim.tick = curTick;
    sim.time = curTick * CAMPAIGN_SIM_DT;
    engine.step(CAMPAIGN_SIM_DT, [{ seq: cmdSeq++, simTick: curTick, kind: 'state.flag', payload: { flag, value } }]);
  };
  return { engine, sim, applyFlag };
}

/**
 * Verifies Acceptance Check 3:
 *  - Saved failure checkpoint load during `rustborn-07` -> earlier historical replay of `rustborn-03`
 *    -> resume `rustborn-07` to victory unlocking `rustborn-08` & `rustborn-visit-3`.
 *  - Direct parity comparison of `rustborn-09` (`04:31` Chitin -> Dune-Ripper Technical -> `04:46`
 *    Aurelia at Tide plate) against `#402` `FractureStageController` and `#403` `LastLiftDeliveryController`.
 */
export function verifyRustbornRecoveryAndJointHandoff(): RustbornRecoveryAndHandoffReport {
  // --- Part A: Saved Failure -> Earlier Replay (M3) -> Resume Current (M7) ---
  let store = createFreshCampaignProfileStore('2026-11-01T05:00:00.000Z');
  for (let ch = 1; ch <= 6; ch++) {
    const idx = ch as CampaignMissionIndex;
    const def = getRustbornCatalogMission(idx);
    const authored = getRustbornMission(def.id);
    store = recordMissionVictory(store, {
      missionId: def.id,
      durationSec: 540 + idx * 180,
      paidSideJobRewardIds: def.sideJob ? [def.sideJob.rewardId] : [],
      storyFlags: {
        ...authored.carryover.emittedFlags,
        ...(idx === 3 ? { 'rustborn.m3_weigh_office_intact': true } : {}),
        ...(idx === 4 ? { 'rustborn.m4_one_coin_carried': true } : {}),
      },
      timestampIso: `2026-11-0${idx}T10:00:00.000Z`,
    }).store;
    if (idx === 1) {
      store = rehearseRustbornMileOfTeeth({ store, teethRaised: 4, timestampIso: '2026-11-01T11:00:00.000Z' }).store;
    } else if (idx === 4) {
      store = rehearseRustbornLegalTender({
        store,
        photoOutcome: 'garden_fence_slowdown',
        timestampIso: '2026-11-04T12:00:00.000Z',
      }).store;
    }
  }

  // Start rustborn-07, finish objective 1 (claim-middle-island), save checkpoint, fail mid-mission!
  const m07Def = getRustbornCatalogMission(7);
  const cpSpec = m07Def.retry.checkpoints[0];
  store = startCampaignRun(store, {
    commandId: 'rustborn',
    kind: 'mission',
    scenarioId: 'rustborn-07',
    runId: 'rb07-attempt-1',
    difficulty: 'standard',
    timestampIso: '2026-11-10T10:00:00.000Z',
  }).store;

  const harness = createRustbornCheckpointHarness(m07Def);
  const obj1Id = m07Def.objectives[0].id;
  const obj2Id = m07Def.objectives[1].id;
  harness.applyFlag(`rb_done:${obj1Id}`, true);

  const bundle = captureCampaignCheckpointBundle(harness.sim, {
    checkpointId: cpSpec.id,
    label: cpSpec.label,
    objectiveId: obj1Id,
    beforeIrreversibleEventId: cpSpec.beforeIrreversibleEventId,
    requestEngineCheckpoint: true,
  });
  const cpStore = saveCampaignCheckpointToStore(createCampaignCheckpointStore(), bundle, { serialize: true });
  const encodedBundle = serializeCampaignCheckpointBundle(bundle);
  const verifiedBundle = verifyCampaignCheckpointBundle(encodedBundle, 'rustborn-07');

  const engineCpSnap = harness.engine.serializeState().checkpoints[0];
  store = updateActiveRunCheckpoint(store, 'rustborn', engineCpSnap, '2026-11-10T10:20:00.000Z');
  harness.applyFlag('rb_loss_triggered', true);
  const failureHit = harness.engine.outcome === 'defeat';

  // Serialize profile with active run, reload via parseAndMigrateCampaignProfiles -> marks interrupted_run
  const rawProfile = serializeCampaignProfileEnvelope(store, {
    writeState: 'committed',
    sequence: store.revision,
    savedAtIso: '2026-11-10T10:25:00.000Z',
  });
  const loadedAfterCrash = parseAndMigrateCampaignProfiles(rawProfile, {
    nowIso: '2026-11-10T10:26:00.000Z',
    markInterruptedRuns: true,
  });
  store = markActiveRunsInterrupted(loadedAfterCrash.store).store;
  const serializedEnvelopeRecoveredInterrupted =
    failureHit &&
    loadedAfterCrash.status === 'interrupted_run' &&
    loadedAfterCrash.interruptedCommands.includes('rustborn') &&
    store.commands.rustborn.activeRun?.interrupted === true;
  const serializedCheckpointVerified = verifiedBundle.ok && verifiedBundle.bundle.checksum === bundle.checksum;

  // Snapshot committed M1..M6 + Visits 1..2 + standing Ch 7 state before earlier replay
  const preReplayProfile = store.commands.rustborn;
  const preReplayHash = computeCanonicalHash({
    completed: preReplayProfile.completedMissionIds,
    unlocked: preReplayProfile.unlockedMissionIds,
    visits: preReplayProfile.homeVisitStates,
    plans: preReplayProfile.earnedPlans,
    flags: preReplayProfile.localStoryFlags,
  });

  // Replay earlier Rustborn mission rustborn-03 ("Everything goes")
  const m03Session = resolvePlaySessionPlans(preReplayProfile, { kind: 'mission', missionId: 'rustborn-03' });
  const m03Hist = resolveMissionHistoricalPlans('rustborn-03');
  const m03Rehearsal = rehearseAuthoredMission(RUSTBORN_MISSION_03, {
    routeId: 'historical-replay-m03',
    routeKind: 'standard',
  });
  const replayHistoricalCh3LimitsEnforced =
    m03Session.isReplay &&
    m03Session.chapterIndex === 3 &&
    m03Session.restrictedComparedToStanding &&
    sameCanonical(m03Session.activePlans, m03Hist) &&
    m03Session.activePlans.maxYardTier === 2 &&
    m03Rehearsal.report.outcome === 'victory' &&
    m03Rehearsal.report.profileIsolation.persistentWrites === 0;
  const replayExcludedLaterPlans =
    !m03Session.activePlans.units.includes('dropship') &&
    !m03Session.activePlans.units.includes('mcv') &&
    !m03Session.activePlans.buildings.includes('artillery') &&
    m03Session.standingEarnedPlans.units.includes('dropship') &&
    m03Session.standingEarnedPlans.buildings.includes('artillery');

  const m03RewardId = getRustbornCatalogMission(3).sideJob?.rewardId ?? 'rustborn-03:reward:honest-scale-certification';
  const m03ReplayCommit = recordMissionVictory(store, {
    missionId: 'rustborn-03',
    durationSec: 1180,
    paidSideJobRewardIds: [m03RewardId], // Duplicate: must be blocked!
    storyFlags: {
      'rustborn.m3_weigh_office_intact': false, // Must NOT overwrite earlier committed flag
      'rustborn.m5_missing_garden_revealed': false, // Must NOT overwrite later M5 flag
    },
    timestampIso: '2026-11-10T10:45:00.000Z',
  });
  store = m03ReplayCommit.store;
  const postReplayProfile = store.commands.rustborn;

  const replayBlockedDuplicateReward =
    m03ReplayCommit.grants.wasAlreadyCompleted &&
    isPlanGrantDeltaEmpty(m03ReplayCommit.grants.newlyGrantedPlans) &&
    m03ReplayCommit.grants.newlyPaidSideJobRewardIds.length === 0 &&
    m03ReplayCommit.grants.blockedDuplicateSideJobRewardIds.includes(m03RewardId);
  const postReplayHash = computeCanonicalHash({
    completed: postReplayProfile.completedMissionIds,
    unlocked: postReplayProfile.unlockedMissionIds,
    visits: postReplayProfile.homeVisitStates,
    plans: postReplayProfile.earnedPlans,
    flags: postReplayProfile.localStoryFlags,
  });
  const laterProgressAndStoryFlagsPreserved = postReplayHash === preReplayHash;
  const standingCh7PlansPreserved = sameCanonical(
    postReplayProfile.earnedPlans,
    buildChapterPlansForMission('rustborn', 7)
  );

  // Resume rustborn-07 from saved failure checkpoint and finish cleanly
  const restart = resolveRestartOptions(cpStore, 'rustborn-07');
  let resumedFromLastViableCheckpoint = false;
  if (restart.status === 'ok' && restart.lastViableCheckpoint) {
    const restored = restoreCampaignCheckpointBundle(harness.sim, restart.lastViableCheckpoint, {
      expectedMissionId: 'rustborn-07',
      isRetry: true,
    });
    const obj1Preserved = harness.engine.serializeState().objectives[obj1Id]?.status === 'completed';
    harness.applyFlag(`rb_done:${obj2Id}`, true);
    resumedFromLastViableCheckpoint =
      restored.ok && obj1Preserved && harness.engine.attemptNumber === 2 && harness.engine.outcome === 'victory';
  }

  const m07Win = recordMissionVictory(store, {
    missionId: 'rustborn-07',
    durationSec: 1840,
    storyFlags: { ...RUSTBORN_MISSION_07.carryover.emittedFlags, 'rustborn.street_name': 'NO END' },
    timestampIso: '2026-11-10T11:30:00.000Z',
  });
  store = m07Win.store;
  const resumedMissionCompletedAndUnlockedM8AndVisit3 =
    m07Win.grants.newlyUnlockedMissionId === 'rustborn-08' &&
    m07Win.grants.newlyUnlockedHomeVisitId === 'rustborn-visit-3' &&
    store.commands.rustborn.homeVisitStates['rustborn-visit-3'] === 'available' &&
    store.commands.rustborn.activeRun === null &&
    sameCanonical(store.commands.rustborn.earnedPlans, buildChapterPlansForMission('rustborn', 8));

  const recoveryPassed =
    serializedEnvelopeRecoveredInterrupted &&
    serializedCheckpointVerified &&
    replayHistoricalCh3LimitsEnforced &&
    replayExcludedLaterPlans &&
    replayBlockedDuplicateReward &&
    laterProgressAndStoryFlagsPreserved &&
    standingCh7PlansPreserved &&
    resumedFromLastViableCheckpoint &&
    resumedMissionCompletedAndUnlockedM8AndVisit3;

  // --- Part B: Direct Parity Comparison (Rustborn 09 vs #402 Fracture Stage & #403 Last Lift) ---
  const m9One = rehearseRustborn09CoreRelay({
    survivingTractorsFromM8: 1,
    simulateWetEdgeDrop: true,
    simulateEnemyCollectorIntercept: true,
    highGateMethod: 'wrench_rat_booth',
  });
  const m9Nine = rehearseRustborn09CoreRelay({
    survivingTractorsFromM8: 9,
    highGateMethod: 'lighthouse_winch',
  });
  const m9Defeat = rehearseRustborn09CoreRelay({ allowEnemyExitDefeat: true });

  const leg2 = CAMPAIGN_ENDING.relayLegs[1];
  const leg3 = CAMPAIGN_ENDING.relayLegs[2];
  const leg4 = CAMPAIGN_ENDING.relayLegs[3];
  const leg6 = CAMPAIGN_ENDING.relayLegs[5];
  const dispatches = buildWitnessedDispatchesForCommand('rustborn');
  const yardLayout = buildJointYardStageLayout('rustborn');

  const leg2Chitin0419ToLeg3Rustborn0431Exact =
    leg2.localTime === '04:19' &&
    leg2.commandId === 'chitin' &&
    leg2.carrierDisplayName === 'Mantis Stalker' &&
    leg3.localTime === '04:31' &&
    leg3.commandId === 'rustborn' &&
    leg3.missionId === 'rustborn-09' &&
    leg3.carrierUnitType === 'scout' &&
    leg3.carrierDisplayName === 'Dune-Ripper Technical' &&
    m9One.chitinToRustbornTime === leg3.localTime &&
    m9One.handoffs[0]?.fromCommandId === 'chitin' &&
    m9One.handoffs[0]?.toCommandId === 'rustborn' &&
    dispatches.activeCommandLeg.presentation === 'played_escort' &&
    dispatches.activeCommandLeg.localTime === '04:31';

  const leg3Rustborn0431ToLeg4Aurelia0446Exact =
    leg4.localTime === '04:46' &&
    leg4.commandId === 'aurelia' &&
    leg4.missionId === 'aurelia-09' &&
    leg4.carrierUnitType === 'skimmer' &&
    leg4.carrierDisplayName === 'Valkyrie Skimmer' &&
    m9One.rustbornToAureliaTime === leg4.localTime &&
    m9One.handoffs[1]?.fromCommandId === 'rustborn' &&
    m9One.handoffs[1]?.toCommandId === 'aurelia';

  const leg6Joint0502StrikerExact =
    leg6.order === 6 &&
    leg6.localTime === '05:02' &&
    leg6.commandId === 'joint' &&
    leg6.carrierUnitType === 'droid' &&
    leg6.carrierDisplayName === 'K-9 Striker';

  const witnessedOtherFourLegsZeroRemoteSight =
    dispatches.otherLegDispatches.length === 4 &&
    sameCanonical(
      dispatches.otherLegDispatches.map((d) => [d.localTime, d.commandId]),
      [
        ['04:10', 'glassbone'],
        ['04:19', 'chitin'],
        ['04:46', 'aurelia'],
        ['04:55', 'ironbloom'],
      ]
    ) &&
    dispatches.otherLegDispatches.every((d) => !d.grantsRemoteSight && !d.revealsTacticalFog && d.chimeNoteCount === 2);

  const singletonCoreAndSpeedParity =
    m9One.coreId === ORIGINAL_CORE_ID &&
    m9One.coreCount === 1 &&
    Math.abs(m9One.technicalSlowdownRatio - CORE_RELAY_CARRIER_SPEED_MULT) < 1e-6 &&
    m9One.beaconExposedGlobally &&
    m9One.stealthRejected &&
    m9One.socketBonusesDisabled.campaignSocketBonusesDisabled &&
    m9One.wetEdgeDropRecoveredToDryShelf &&
    m9One.enemyCollectorInterceptedAndRecovered &&
    m9One.invariants.ok;

  const transportAirliftSalvagerBypassesRejected =
    m9One.transportBypassesRejected.includes('dropship_board') &&
    m9One.transportBypassesRejected.includes('airlift_bearer') &&
    m9One.transportBypassesRejected.includes('salvager_towrig_pickup');

  // Step through #402 FractureStageController & #403 LastLiftDeliveryController for Rustborn
  const fullStoreForFinale = buildRustbornProfileThroughM8({
    streetName: 'NO END',
    survivingTractors: 9,
    declineVisit3: false,
  });
  const firedStages: FractureSequenceStageId[] = [];
  const rbFracture = new FractureStageController({
    playerCommandId: 'rustborn',
    onSequenceStage: (s) => firedStages.push(s.id),
  });
  rbFracture.playDispatches();
  rbFracture.advance(24_000);
  const rbGateCall = rbFracture.acceptGateCall({ currentSelectionIds: [301, 302] });
  for (let i = 0; i < 30; i++) rbFracture.step();
  const waitBeforeDock = rbFracture.getWhiteLineWaitState();
  rbFracture.issueExplicitDockOrder({ explicitReturnOrder: true });
  for (let tick = 0; tick < 800 && rbFracture.phase !== 'fractured_complete'; tick++) {
    rbFracture.step();
  }
  const fracProg = rbFracture.getSequenceProgress();

  const gateCallSelectsJointStrikerForRustborn =
    rbGateCall.ok &&
    !rbGateCall.selectionPreserved &&
    sameCanonical(rbGateCall.selectedUnitIds, [501]) &&
    rbGateCall.strikerUnit?.displayName === 'K-9 Striker' &&
    rbGateCall.strikerUnit?.carryingCoreId === ORIGINAL_CORE_ID;

  const telephoneFramingMatchesProse =
    rbGateCall.dayOneGreeting.telephoneFraming === COMMAND_TELEPHONE_FRAMINGS.rustborn &&
    rbGateCall.dayOneGreeting.telephoneFraming.includes('Coil turns down a radio');

  const schoolRoadLayout55x50Valid =
    yardLayout.footprintWidthTiles === 55 &&
    yardLayout.footprintHeightTiles === 50 &&
    yardLayout.whiteLineCoord === 'C3' &&
    yardLayout.yardSocketCoord === 'C2' &&
    yardLayout.activeCommandRoadName === 'The school road' &&
    yardLayout.activeCommandRoadCoord === 'B1' &&
    yardLayout.activeEnemies === 0;

  const whiteLineHoldAndExplicitFractureComplete =
    waitBeforeDock.atWhiteLine &&
    waitBeforeDock.awaitingExplicitOrder &&
    !waitBeforeDock.docked &&
    !waitBeforeDock.hasCountdownTimer &&
    !waitBeforeDock.autoDockAllowed &&
    rbFracture.phase === 'fractured_complete' &&
    rbFracture.horizonState === 'fractured' &&
    sameCanonical(firedStages, [...FRACTURE_SEQUENCE_STAGE_ORDER]) &&
    fracProg.threeNoteChimeSounded &&
    fracProg.threeNoteChimeCueId === FRACTURE_THREE_NOTE_CHIME_CUE_ID &&
    rbFracture.auditInvariants().ok;

  const rbDelivery = LastLiftDeliveryController.fromFractureStage(rbFracture, {
    profile: fullStoreForFinale.commands.rustborn,
    dockedAtIso: '2026-11-12T05:05:00.000Z',
  });
  const crossRoadRejected = !rbDelivery.listenToGroup('ironbloom-lift-dies').ok;
  const shieldRejected = !rbDelivery.attemptUsePassengerAsShield('rustborn-lift-school').ok;
  rbDelivery.listenToGroup('rustborn-lift-school');
  rbDelivery.listenToGroup('rustborn-lift-kitchen');
  rbDelivery.reserveGroup('rustborn-lift-school');
  rbDelivery.reserveGroup('rustborn-lift-kitchen');
  const bellRes = rbDelivery.ringFreightBell({
    explicitBellRing: true,
    profileStore: fullStoreForFinale,
    timestampIso: '2026-11-12T05:10:00.000Z',
  });
  rbDelivery.advance(LAST_LIFT_ASCENT_DURATION_MS + 100);
  rbDelivery.panCameraPastHighwaySign();
  rbDelivery.proceedToEpilogue();
  rbDelivery.advance(45_000);
  const menuRes = rbDelivery.completeAndReturnToMenu({
    profileStore: bellRes.profileStore ?? fullStoreForFinale,
    timestampIso: '2026-11-12T05:20:00.000Z',
  });
  const epProg = rbDelivery.getEpilogueProgress();

  const lastLiftIndependentCompletionWithoutOtherFactions =
    crossRoadRejected &&
    shieldRejected &&
    bellRes.ok &&
    bellRes.outcome?.localModifierDetails.printedStreetName === 'NO END' &&
    bellRes.outcome?.localModifierDetails.schoolBellCount === 9 &&
    sameCanonical(epProg.firedStageOrder, [...LAST_LIFT_EPILOGUE_STAGE_ORDER]) &&
    epProg.closingBeatKind === 'knock' &&
    menuRes.ok &&
    !menuRes.requiresOtherFactionWins &&
    !menuRes.withheldSixthEnding &&
    menuRes.skirmishRulesUntouched &&
    rbDelivery.auditInvariants().ok;

  const handoffPassed =
    m9One.passed &&
    m9Nine.passed &&
    m9Defeat.passed &&
    m9Defeat.enemyExitDefeatTriggered &&
    m9Defeat.missionOutcome === 'defeat_enemy_exit' &&
    leg2Chitin0419ToLeg3Rustborn0431Exact &&
    leg3Rustborn0431ToLeg4Aurelia0446Exact &&
    leg6Joint0502StrikerExact &&
    witnessedOtherFourLegsZeroRemoteSight &&
    singletonCoreAndSpeedParity &&
    transportAirliftSalvagerBypassesRejected &&
    gateCallSelectsJointStrikerForRustborn &&
    telephoneFramingMatchesProse &&
    schoolRoadLayout55x50Valid &&
    whiteLineHoldAndExplicitFractureComplete &&
    lastLiftIndependentCompletionWithoutOtherFactions;

  return Object.freeze({
    passed: recoveryPassed && handoffPassed,
    checkpointReplayRecovery: Object.freeze({
      passed: recoveryPassed,
      failedMissionId: 'rustborn-07',
      checkpointId: cpSpec.id,
      replayedMissionId: 'rustborn-03',
      serializedEnvelopeRecoveredInterrupted,
      serializedCheckpointVerified,
      replayHistoricalCh3LimitsEnforced,
      replayExcludedLaterPlans,
      replayBlockedDuplicateReward,
      laterProgressAndStoryFlagsPreserved,
      standingCh7PlansPreserved,
      resumedFromLastViableCheckpoint,
      resumedMissionCompletedAndUnlockedM8AndVisit3,
    }),
    jointHandoffParity: Object.freeze({
      passed: handoffPassed,
      m9OneTractorWetInterceptPassed: m9One.passed,
      m9NineTractorLighthousePassed: m9Nine.passed,
      m9CollectorExitDefeatVerified: m9Defeat.passed && m9Defeat.enemyExitDefeatTriggered,
      leg2Chitin0419ToLeg3Rustborn0431Exact,
      leg3Rustborn0431ToLeg4Aurelia0446Exact,
      leg6Joint0502StrikerExact,
      witnessedOtherFourLegsZeroRemoteSight,
      singletonCoreAndSpeedParity,
      transportAirliftSalvagerBypassesRejected,
      gateCallSelectsJointStrikerForRustborn,
      dayOneCallsign: rbGateCall.dayOneGreeting.callsign,
      dayOneWitnessId: rbGateCall.dayOneGreeting.dayOneWitnessId,
      telephoneFramingMatchesProse,
      schoolRoadLayout55x50Valid,
      whiteLineHoldAndExplicitFractureComplete,
      lastLiftIndependentCompletionWithoutOtherFactions,
      threeNoteChimeCueId: fracProg.threeNoteChimeCueId ?? '',
    }),
    stateHash: computeCanonicalHash({
      recoveryPassed,
      handoffPassed,
      bundleChecksum: bundle.checksum,
      relayHashes: [m9One.stateHash, m9Nine.stateHash, m9Defeat.stateHash],
    }),
  });
}

// ============================================================================
// Acceptance Check 4: Route Evidence & Timing Observations (Min vs Prepared)
// ============================================================================

export interface RustbornForceObservation {
  readonly preset: 'minimum_surviving' | 'standard';
  readonly outcome: CampaignRehearsalReport['outcome'];
  readonly startingUnits: number;
  readonly survivingUnits: number;
  readonly startingCredits: number;
  readonly startingAlloy: number;
  readonly battleDurationSec: number;
  readonly briefingPausedSec: number;
  readonly exploredRatio: number;
  readonly diagnosticErrors: number;
  readonly rosterIntact: boolean;
  readonly authoredBranchId: string;
  readonly authoredBranchPassed: boolean;
  readonly routeNote: string;
  readonly rehearsalHash: string;
}

export interface RustbornChapterForcePair {
  readonly chapter: CampaignMissionIndex;
  readonly missionId: CampaignMissionId;
  readonly title: string;
  readonly day: number;
  readonly proseWindowMinutes: readonly [number, number];
  readonly footprintTiles: readonly [number, number];
  readonly minimumSurviving: RustbornForceObservation;
  readonly preparedArmy: RustbornForceObservation;
  readonly bothPassed: boolean;
}

export interface RustbornHomeVisitTimingSummary {
  readonly visitId: CampaignHomeVisitId;
  readonly title: string;
  readonly proseWindowMinutes: readonly [number, number];
  readonly completedVictory: boolean;
  readonly declinedClean: boolean;
  readonly completedBattleSec: number;
  readonly carryForwardNote: string;
}

export interface RustbornForceEnvelopeReport {
  readonly passed: boolean;
  readonly chapters: readonly RustbornChapterForcePair[];
  readonly homeVisits: readonly RustbornHomeVisitTimingSummary[];
  readonly allDeclinedRouteWinnable: boolean;
  readonly totalMinimumSurvivingSec: number;
  readonly totalPreparedArmySec: number;
  readonly stateHash: string;
}

const RUSTBORN_ROUTE_NOTES: Readonly<
  Record<CampaignMissionIndex, { readonly minimal: string; readonly prepared: string }>
> = Object.freeze({
  1: Object.freeze({
    minimal: 'Solo borrowed Tow-Rig finishes via West ford after Technical wrecks; bell carbon rubbing intact.',
    prepared: 'Full Technical + Tow-Rig crew solves Bad change coin maze for diner bridge tip and clears East bridge.',
  }),
  2: Object.freeze({
    minimal: 'Cold bypass without garage ticket roll; clears all 3 paying trucks and recovers true town sign.',
    prepared: 'Visit 1 souvenir ticket roll opens residents lane; lookout postcard warns mayor + snack truck repair.',
  }),
  3: Object.freeze({
    minimal: 'Weigh office falls into acid river; derelict bank machinery + river shelf cover 12t excluding mold.',
    prepared: 'Underside piano chord proves scale fraud, spares Bast weigh office, and lends magnet turn to Ironbloom.',
  }),
  4: Object.freeze({
    minimal: 'Manual Tow-Rig drum wedges without dog errand; defers one-coin road price discovery to Mission 7.',
    prepared: 'Scrap-Dish Ping + Wrench-Rats hold drums; saucer trade recovers one-coin deed tail for Mission 7.',
  }),
  5: Object.freeze({
    minimal: 'Abandons all movable shops; solo Land-Train packs twice and rebuilds Oasis Skunkworks from E3 crate.',
    prepared:
      'Scrap Fortress + Visit 2 stationary portrait skips claims tent; seven-bus scatter tracks misdirect bidders.',
  }),
  6: Object.freeze({
    minimal: 'Sun -> West -> High order; caps dirty Whistling vent with Borehole Steam Rig and keeps pancake.',
    prepared: 'Sun -> High -> West with Thunderhead switchback overwatch and surveyor pancake gasket capping D1 vent.',
  }),
  7: Object.freeze({
    minimal: 'Skips storefront type letters; holds all 5 estuary plates with island Yard for default Route 04.',
    prepared: 'Unfolds island Yard, salvages storefront type for NO END, replaces dislodged Salt custodian cleanly.',
  }),
  8: Object.freeze({
    minimal: 'Deflects school off Payroll and climbs to Mine door with 1 surviving tractor (90s / 1 bell) + Coil axle.',
    prepared:
      'Matches absent-class roll call to wake retired mechanics and delivers 9 working tractors (138s / 9 bells).',
  }),
  9: Object.freeze({
    minimal:
      'Minimum 90s 1-tractor window, 30s red-board brake, wet-edge drop rescue, E2 intercept recovery, Wrench-Rat booth.',
    prepared:
      '138s 9-tractor window, homing pigeon Bus lights harbor lighthouse winch, clean 04:31 -> 04:46 Tide plate relay.',
  }),
});

function measureRustbornForceChapter(
  authored: AuthoredCampaignMission,
  catalogMission: CampaignMissionDef,
  plan: RustbornChapterRunPlan,
  preset: 'minimum_surviving' | 'standard'
): RustbornForceObservation {
  const { mapSpec } = buildAuthoredMissionMap(authored);
  const isMin = preset === 'minimum_surviving';
  const primaryObjectives = catalogMission.objectives.filter((o) => o.priority === 'primary');
  const strideTicks = isMin ? 34 : 18;
  const steps: CampaignRehearsalStep[] = [
    { simTick: 8, kind: 'briefing.pause', payload: { paused: true, reason: 'rustborn_chapter_briefing' } },
    { simTick: 18, kind: 'briefing.pause', payload: { paused: false, reason: 'rustborn_chapter_briefing' } },
  ];
  let cursor = 26;
  for (const obj of primaryObjectives) {
    for (const coord of obj.targetCoords ?? []) {
      steps.push({ simTick: cursor, kind: 'unit.move', payload: { unitId: 101, coord } });
      cursor += strideTicks;
    }
    steps.push({ simTick: cursor, kind: 'state.flag', payload: { flag: `rb_force:${obj.id}`, value: true } });
    cursor += 8;
  }

  const report = runCampaignRehearsal({
    commandId: 'rustborn',
    missionId: catalogMission.id,
    seed: 40800 + catalogMission.index * 13 + (isMin ? 1 : 2),
    difficulty: 'standard',
    mapSpec,
    forcePreset: preset,
    runtimeExtensions: {
      objectiveOverrides: Object.fromEntries(
        primaryObjectives.map((o) => [
          o.id,
          { completeWhen: { kind: 'flag_equals' as const, flag: `rb_force:${o.id}`, value: true } },
        ])
      ),
    },
    briefingSurveyedCoords: [authored.mapOverrides.spawnCoord],
    steps,
    totalTicks: cursor + 16,
  });

  const branchId = isMin
    ? plan.minimalBranchId
    : catalogMission.index === 8
      ? 'all-nine-tractors-full-bell'
      : plan.fullBranchId;
  const branchRes = runAuthoredBranchById(authored, branchId, 'standard');
  let extraDomainOk = true;
  if (catalogMission.index === 8) {
    const pull = rehearseRustborn08SchoolPull({ survivingTractors: isMin ? 1 : 9, useMechanicRecovery: !isMin });
    extraDomainOk = pull.passed;
  } else if (catalogMission.index === 9) {
    const relay = rehearseRustborn09CoreRelay({
      survivingTractorsFromM8: isMin ? 1 : 9,
      simulateWetEdgeDrop: isMin,
      simulateEnemyCollectorIntercept: true,
      highGateMethod: isMin ? 'wrench_rat_booth' : 'lighthouse_winch',
    });
    extraDomainOk = relay.passed;
  }

  const routeNote = isMin
    ? RUSTBORN_ROUTE_NOTES[catalogMission.index].minimal
    : RUSTBORN_ROUTE_NOTES[catalogMission.index].prepared;

  return Object.freeze({
    preset,
    outcome: report.outcome,
    startingUnits: report.forceSummary.startingUnitCount,
    survivingUnits: report.forceSummary.survivingUnitCount,
    startingCredits: report.forceSummary.startingCredits,
    startingAlloy: report.forceSummary.startingAlloy,
    battleDurationSec: report.elapsedBattleTimeSec,
    briefingPausedSec: report.pausedBriefingSec,
    exploredRatio: Math.round(report.visibilitySummary.exploredCoverageRatio * 1000) / 1000,
    diagnosticErrors: report.diagnostics.errorCount,
    rosterIntact: report.chapterRoster.intact,
    authoredBranchId: branchId,
    authoredBranchPassed: branchRes.report.outcome === 'victory' && extraDomainOk,
    routeNote,
    rehearsalHash: report.stateHash,
  });
}

/**
 * Generates deterministic route evidence and timing observations for BOTH smallest surviving force
 * (`minimum_surviving`) and prepared army (`standard`) across all 9 Rustborn chapters + 3 visits.
 */
export function benchmarkRustbornForceEnvelope(): RustbornForceEnvelopeReport {
  const chapters: RustbornChapterForcePair[] = [];
  let minTotal = 0;
  let stdTotal = 0;

  for (let i = 0; i < RUSTBORN_MISSIONS.length; i++) {
    const authored = RUSTBORN_MISSIONS[i];
    const plan = RUSTBORN_RUN_PLANS[i];
    const catalogMission = getRustbornCatalogMission(plan.chapter);
    const minimumSurviving = measureRustbornForceChapter(authored, catalogMission, plan, 'minimum_surviving');
    const preparedArmy = measureRustbornForceChapter(authored, catalogMission, plan, 'standard');

    minTotal += minimumSurviving.battleDurationSec;
    stdTotal += preparedArmy.battleDurationSec;

    const bothPassed =
      minimumSurviving.outcome === 'victory' &&
      minimumSurviving.diagnosticErrors === 0 &&
      minimumSurviving.rosterIntact &&
      minimumSurviving.authoredBranchPassed &&
      preparedArmy.outcome === 'victory' &&
      preparedArmy.diagnosticErrors === 0 &&
      preparedArmy.rosterIntact &&
      preparedArmy.authoredBranchPassed;

    chapters.push(
      Object.freeze({
        chapter: catalogMission.index,
        missionId: catalogMission.id,
        title: catalogMission.title,
        day: catalogMission.day,
        proseWindowMinutes: catalogMission.durationMinutes,
        footprintTiles: Object.freeze([
          catalogMission.map.footprint.widthTiles,
          catalogMission.map.footprint.heightTiles,
        ]) as readonly [number, number],
        minimumSurviving,
        preparedArmy,
        bothPassed,
      })
    );
  }

  const v1Done = rehearseRustbornMileOfTeeth({ teethRaised: 4 });
  const v1Decline = rehearseRustbornMileOfTeeth({ decline: true });
  const v2Done = rehearseRustbornLegalTender({ photoOutcome: 'garden_fence_slowdown' });
  const v2Decline = rehearseRustbornLegalTender({ decline: true });
  const v3Done = rehearseRustbornFirstDelivery({ streetName: 'NO END', deliveryMethod: 'renumber-family-front' });
  const v3Decline = rehearseRustbornFirstDelivery({ decline: true });

  const homeVisits: readonly RustbornHomeVisitTimingSummary[] = Object.freeze([
    Object.freeze({
      visitId: 'rustborn-visit-1',
      title: RUSTBORN_COMMAND.home.visits[0].title,
      proseWindowMinutes: RUSTBORN_COMMAND.home.visits[0].durationMinutes,
      completedVictory: v1Done.rehearsalReport.outcome === 'victory' && !v1Done.borrowedTowRigLeakedToM2,
      declinedClean: v1Decline.declined && !v1Decline.borrowedTowRigLeakedToM2,
      completedBattleSec: v1Done.rehearsalReport.elapsedBattleTimeSec,
      carryForwardNote:
        '3 or 4 brass teeth carry souvenir ticket roll to M2; 4 teeth add 111-key postman bag & mirror house tag.',
    }),
    Object.freeze({
      visitId: 'rustborn-visit-2',
      title: RUSTBORN_COMMAND.home.visits[1].title,
      proseWindowMinutes: RUSTBORN_COMMAND.home.visits[1].durationMinutes,
      completedVictory: v2Done.rehearsalReport.outcome === 'victory' && v2Done.stationaryBuildingRateWon,
      declinedClean:
        v2Decline.declined && v2Decline.missedVisitCoilBarkCueId === 'voice:coil:optional-missed-visit-bark',
      completedBattleSec: v2Done.rehearsalReport.elapsedBattleTimeSec,
      carryForwardNote:
        'Flipped garden-fence curtain slows Sunday voluntarily for stationary rate (skips M5 claims tent); blur feeds Spin Salon.',
    }),
    Object.freeze({
      visitId: 'rustborn-visit-3',
      title: RUSTBORN_COMMAND.home.visits[2].title,
      proseWindowMinutes: RUSTBORN_COMMAND.home.visits[2].durationMinutes,
      completedVictory: v3Done.rehearsalReport.outcome === 'victory' && v3Done.coilDeparture.coilMissingAtDeparture,
      declinedClean: v3Decline.declined && v3Decline.coilDeparture.coilMissingAtDeparture,
      completedBattleSec: v3Done.rehearsalReport.elapsedBattleTimeSec,
      carryForwardNote:
        'Zero late penalty; bookkeeper coin proves printed street name; Coil strictly missing & axle sheet rolled empty on departure.',
    }),
  ]);

  const allDeclinedRouteWinnable = verifyAllDeclinedCommandRoute('rustborn').winnable;
  const passed =
    chapters.every((c) => c.bothPassed) &&
    homeVisits.every((v) => v.completedVictory && v.declinedClean) &&
    allDeclinedRouteWinnable;

  return Object.freeze({
    passed,
    chapters: Object.freeze(chapters),
    homeVisits,
    allDeclinedRouteWinnable,
    totalMinimumSurvivingSec: Math.round(minTotal * 100) / 100,
    totalPreparedArmySec: Math.round(stdTotal * 100) / 100,
    stateHash: computeCanonicalHash({ chapters, homeVisits, allDeclinedRouteWinnable }),
  });
}

// ============================================================================
// Master Issue #408 Suite Orchestrator
// ============================================================================

export interface RustbornCampaignVerification408Report {
  readonly passed: boolean;
  readonly fullFavorsRun: RustbornCampaignRunReport;
  readonly noFavorsDeclinedRun: RustbornCampaignRunReport;
  readonly standingPlansMatchAcrossVariants: boolean;
  readonly continuityAudit: RustbornContinuityAuditReport;
  readonly recoveryAndHandoff: RustbornRecoveryAndHandoffReport;
  readonly forceEnvelope: RustbornForceEnvelopeReport;
  readonly stateHash: string;
}

/**
 * Runs the complete deterministic GitHub Issue #408 verification suite for Rustborn Nomads.
 */
export function verifyRustbornFullCampaign408(): RustbornCampaignVerification408Report {
  const fullFavorsRun = runRustbornCampaignRun({ variant: 'full_favors_and_visits' });
  const noFavorsDeclinedRun = runRustbornCampaignRun({ variant: 'no_favors_visits_declined' });
  const standingPlansMatchAcrossVariants = sameCanonical(
    fullFavorsRun.finalProfile.earnedPlans,
    noFavorsDeclinedRun.finalProfile.earnedPlans
  );
  const continuityAudit = auditRustbornContinuityThreads();
  const recoveryAndHandoff = verifyRustbornRecoveryAndJointHandoff();
  const forceEnvelope = benchmarkRustbornForceEnvelope();

  const referencedArchiveValid = RUSTBORN_RUN_PLANS.flatMap((p) => p.archiveIds).every((id) =>
    CIVILIAN_ARCHIVE_ITEM_BY_ID.has(id)
  );

  const passed =
    referencedArchiveValid &&
    fullFavorsRun.passed &&
    noFavorsDeclinedRun.passed &&
    standingPlansMatchAcrossVariants &&
    continuityAudit.passed &&
    recoveryAndHandoff.passed &&
    forceEnvelope.passed;

  return Object.freeze({
    passed,
    fullFavorsRun,
    noFavorsDeclinedRun,
    standingPlansMatchAcrossVariants,
    continuityAudit,
    recoveryAndHandoff,
    forceEnvelope,
    stateHash: computeCanonicalHash({
      fullFavors: fullFavorsRun.stateHash,
      noFavors: noFavorsDeclinedRun.stateHash,
      continuity: continuityAudit.stateHash,
      recoveryAndHandoff: recoveryAndHandoff.stateHash,
      forceEnvelope: forceEnvelope.stateHash,
    }),
  });
}
