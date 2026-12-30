import { listenerOptions } from './lifetime.js';
/**
 * Campaign Command Desk (`src/ui/frontCampaign.ts`).
 *
 * Pure spoiler-safe view-model builder (`buildCampaignMenuViewModel`) and direct-DOM
 * controller (`FrontCampaignController`) for MALFUTURE · The Last District.
 *
 * - Presents all 5 commands with canonical callsigns, portraits, and strictly spoiler-safe progress.
 * - Separates Start/Continue (briefing or saved objective), Chapter Replay (historical chapter limits
 *   without mutating standing progress), and 2-step Confirmed Reset (scoped strictly to one command).
 * - Handles absent, migrated, interrupted, recovered, and incompatible saves without discarding data.
 * - Provides full keyboard (roving tabindex + Escape/Back), pointer, and controller/gamepad parity.
 */

import {
  createArchiveLedgerFromProfile,
  syncArchiveLedgerToProfile,
  type ArchiveEncounterLedger,
  type ArchiveReaderContext,
  type ArchiveReaderView,
} from '../game/campaign/archive/index.js';
import type { BroadcastPlayOptions } from '../game/campaign/broadcasts/index.js';
import {
  CAMPAIGN_CATALOG,
  getCampaignCommand,
  getCampaignHomeVisit,
  getCampaignMission,
} from '../game/campaign/catalog.js';
import { didJuneDriveLimousine } from '../game/campaign/content/aurelia/home.js';
import { buildRoadLiftSpec, resolveLastLiftCarryover, resolveLastLiftOutcome } from '../game/campaign/finale/index.js';
import { getHomeOutingSpec, readCommandHomeFavorLedger } from '../game/campaign/homes/index.js';
import type { NarrativeDaySlot } from '../game/campaign/narrative/types.js';
import type { CampaignProfileParseResult } from '../game/campaign/profileMigrations.js';
import {
  createFreshCampaignProfileStore,
  declineHomeVisit,
  isCampaignCommandId,
  listCommandHomeVisitIds,
  recordWorldPrologue,
  resetCommandProfile,
  resolveHistoricalChapterPlans,
  resolvePlaySessionPlans,
  setCommandDifficulty,
  type CampaignCommandProfileRecord,
  type CampaignProfileStore,
  type CampaignRunKind,
} from '../game/campaign/profiles.js';
import {
  CAMPAIGN_DIFFICULTY_ORDER,
  CAMPAIGN_ENDING_ID,
  makeMissionId,
  type CampaignBroadcastId,
  type CampaignCatalog,
  type CampaignChapterPlans,
  type CampaignCheckpointSnapshot,
  type CampaignCommandId,
  type CampaignDifficultyId,
  type CampaignEndingId,
  type CampaignHomeVisitId,
  type CampaignHomeVisitIndex,
  type CampaignMissionDef,
  type CampaignMissionId,
  type CampaignMissionIndex,
} from '../game/campaign/types.js';
import { getFactionCallsign } from '../game/factionLore.js';
import {
  StorageManager,
  type CampaignProfilePersistenceLoadResult,
  type CampaignProfilePersistenceSaveResult,
} from '../game/storageManager.js';
import { getLocalizedFactionName } from '../i18n/catalogFormat.js';
import { formatList, t } from '../i18n/format.js';
import { createCampaignArchiveDrawer, type CampaignArchiveDrawer } from './campaignArchive.js';
import { createCampaignBroadcastStage, type CampaignBroadcastStage } from './campaignBroadcast.js';
import { FACTION_BRIEF_META } from './frontCommanders.js';
import {
  bindRovingGroup,
  focusFirstInteractive,
  isElementDisabled,
  isElementHidden,
  syncRovingTabindex,
} from './frontKeyboard.js';
import { campaignBackdrop } from './campaignGallery.js';
import { reserveButtonLabels } from './domUtils.js';
import type { ProloguePart, ProloguePlayback } from './campaignPrologue.js';
import { createCampaignStories } from './campaignStories.js';
import { playCampaignStory, type StoryScene } from './campaignStory.js';
import { createCampaignLiveAudioPlayer } from '../engine/campaign/liveAudioBridge.js';
import { loadStoredSettings } from './settingsStore.js';
import { prefersReducedMotion } from './introSettings.js';
import { portraitUrl } from './holoPortrait.js';

export type CampaignLaunchMode =
  | 'start_fresh'
  | 'continue_briefing'
  | 'resume_checkpoint'
  | 'resume_interrupted'
  | 'clean_restart_chapter'
  | 'home_visit'
  | 'ending'
  | 'pentad_skirmish'
  | 'replay_mission'
  | 'replay_home_visit'
  | 'replay_ending';

export interface CampaignLaunchRequest {
  /** Inherit the last replay of the preceding operation, leaving the first victory intact. */
  readonly warFork?: boolean;
  readonly commandId: CampaignCommandId;
  readonly kind: CampaignRunKind;
  readonly scenarioId: CampaignMissionId | CampaignHomeVisitId | CampaignEndingId;
  readonly chapterIndex: CampaignMissionIndex;
  readonly difficulty: CampaignDifficultyId;
  readonly mode: CampaignLaunchMode;
  readonly isReplay: boolean;
  readonly activePlans: CampaignChapterPlans;
  readonly restrictedComparedToStanding: boolean;
  readonly checkpoint?: CampaignCheckpointSnapshot;
}

export type CampaignSaveNoticeTone = 'info' | 'warning' | 'caution';
export type CampaignSaveNoticeKind =
  | 'migrated'
  | 'interrupted_run'
  | 'recovered_backup'
  | 'incompatible_preserved'
  | 'unreadable_preserved'
  | 'storage_unavailable';

export interface CampaignSaveNoticeView {
  readonly kind: CampaignSaveNoticeKind;
  readonly tone: CampaignSaveNoticeTone;
  readonly title: string;
  readonly detail: string;
  readonly preservesExistingData: boolean;
  readonly hasPreservedBackup: boolean;
  readonly interruptedCommands: readonly CampaignCommandId[];
}

export type CampaignCommandProgressState = 'fresh' | 'in_progress' | 'interrupted' | 'ending_ready' | 'completed';

export interface CampaignPrimaryActionView {
  readonly label: string;
  readonly sublabel: string;
  readonly launch: CampaignLaunchRequest;
  readonly cleanRestartLaunch?: CampaignLaunchRequest;
}

export interface CampaignHomeVisitActionView {
  readonly visitId: CampaignHomeVisitId;
  readonly visitIndex: CampaignHomeVisitIndex;
  readonly homeTitle: string;
  readonly title: string;
  readonly state: 'available';
  readonly launch: CampaignLaunchRequest;
}

export interface CampaignReplayEntryView {
  readonly id: string;
  readonly kind: CampaignRunKind;
  readonly label: string;
  readonly title: string;
  readonly subtitle: string;
  readonly limitsNote: string;
  readonly bestDifficulty: CampaignDifficultyId | null;
  readonly archivedFromDecline: boolean;
  readonly launch: CampaignLaunchRequest;
}

export interface CampaignHomeVisitHistoryEntryView {
  readonly visitId: CampaignHomeVisitId;
  readonly visitIndex: CampaignHomeVisitIndex;
  readonly homeTitle: string;
  readonly title: string;
  readonly state: 'completed' | 'declined';
  readonly statusLabel: string;
  readonly choiceId: string | null;
  readonly choiceLabel: string | null;
  readonly summary: string;
  readonly favorTitles: readonly string[];
}

export interface CampaignBroadcastReplayEntryView {
  readonly broadcastId: CampaignBroadcastId;
  readonly label: string;
  readonly title: string;
  readonly playOptions: BroadcastPlayOptions;
}

export interface CampaignManifestSummaryView {
  readonly roadName: string;
  readonly gridCoord: string;
  readonly callsign: string;
  readonly optionId: string;
  readonly optionLabel: string;
  readonly passengerGroup: string;
  readonly cargoWeightLine: string;
  readonly dockedAtIso: string;
  readonly dockedAtLabel: string;
  readonly outcomeSummary: string;
  readonly arrivalOutcome: string;
  readonly leftBehindGroup: string;
  readonly leftBehindCall: string;
  readonly epilogueHook: string;
  readonly localModifierSummary: string;
}

export interface CampaignCommandCardView {
  readonly commandId: CampaignCommandId;
  readonly name: string;
  readonly callsign: string;
  readonly bookTitle: string;
  readonly promise: string;
  readonly accent: string;
  readonly portraitSrc: string;
  readonly recommendedFirst: boolean;
  readonly difficulty: CampaignDifficultyId;
  readonly progressState: CampaignCommandProgressState;
  readonly statusBadge: string;
  readonly progressLine: string;
  readonly completedMissions: number;
  readonly currentChapterIndex: CampaignMissionIndex;
  readonly currentBriefingTitle: string;
  readonly currentBriefingMeta: string;
  readonly discoveryCount: number;
  readonly archiveCount: number;
  readonly hasInterruptedRun: boolean;
  readonly interruptedObjectiveLabel: string | null;
  readonly primaryAction: CampaignPrimaryActionView;
  readonly pentadLaunch: CampaignLaunchRequest | null;
  readonly availableHomeVisit: CampaignHomeVisitActionView | null;
  readonly homeHistory: readonly CampaignHomeVisitHistoryEntryView[];
  readonly replayEntries: readonly CampaignReplayEntryView[];
  readonly broadcastEntries: readonly CampaignBroadcastReplayEntryView[];
  readonly canReplay: boolean;
  readonly canReset: boolean;
  readonly manifestSummary: CampaignManifestSummaryView | null;
}

export interface CampaignMenuViewModel {
  readonly title: string;
  readonly subtitle: string;
  readonly selectedCommandId: CampaignCommandId;
  readonly commands: readonly CampaignCommandCardView[];
  readonly selectedCommand: CampaignCommandCardView;
  readonly saveNotice: CampaignSaveNoticeView | null;
  readonly hasAnyProgress: boolean;
  readonly preservesIncompatibleSave: boolean;
}

export type CampaignLoadMetaLike = Pick<
  CampaignProfileParseResult,
  'status' | 'diagnostics' | 'interruptedCommands' | 'quarantinedRaw'
>;

export interface BuildCampaignMenuOptions {
  readonly selectedCommandId?: CampaignCommandId | null;
  readonly loadResult?: CampaignLoadMetaLike | null;
  readonly storageError?: boolean;
  readonly catalog?: CampaignCatalog;
}

export interface CampaignProfileStorageLike {
  readonly legends?: import('../game/legendRoster.js').LegendRoster;
  loadCampaignProfiles(options?: {
    nowIso?: string;
    markInterruptedRuns?: boolean;
    persistRecovery?: boolean;
  }): Promise<CampaignProfilePersistenceLoadResult>;
  saveCampaignProfiles(
    store: CampaignProfileStore,
    options?: { nowIso?: string }
  ): Promise<CampaignProfilePersistenceSaveResult>;
}

export type CampaignControllerAction =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'confirm'
  | 'back'
  | 'prev_command'
  | 'next_command';

export interface GamepadSnapshotLike {
  readonly buttons: ReadonlyArray<{ readonly pressed: boolean } | undefined>;
  readonly axes?: readonly number[];
}

export interface FrontCampaignCallbacks {
  readonly onBack?: () => void;
  readonly onLaunch?: (request: CampaignLaunchRequest) => void | Promise<void>;
  readonly onStoreChange?: (store: CampaignProfileStore) => void;
  readonly onOpenBroadcast?: (broadcastId: CampaignBroadcastId, options: BroadcastPlayOptions) => void;
  readonly onUiClick?: () => void;
  readonly storage?: CampaignProfileStorageLike | null;
  readonly catalog?: CampaignCatalog;
  readonly nowIso?: () => string;
}

const DIFFICULTY_KEY_MAP: Readonly<Record<CampaignDifficultyId, { key: string; fallback: string }>> = {
  gentle: { key: 'uiFront.campaign.diffGentle', fallback: 'GENTLE' },
  standard: { key: 'uiFront.campaign.diffStandard', fallback: 'STANDARD' },
  hard: { key: 'uiFront.campaign.diffHard', fallback: 'HARD' },
};

export function formatCampaignDifficultyLabel(diff: CampaignDifficultyId): string {
  const meta = DIFFICULTY_KEY_MAP[diff] ?? DIFFICULTY_KEY_MAP.standard;
  return t(meta.key, undefined, meta.fallback);
}

export function hasRecordedCommandProgress(profile: CampaignCommandProfileRecord): boolean {
  if (profile.completedMissionIds.length > 0) return true;
  if (profile.activeRun !== null) return true;
  if (profile.discoveries.length > 0) return true;
  // Reading the morning paper on a fresh desk does not start Chapter 1.
  if (profile.viewedBroadcastIds.length > 0) return true;
  if (profile.endingCompleted) return true;
  if (Object.keys(profile.localStoryFlags).length > 0) return true;
  return Object.values(profile.homeVisitStates).some((state) => state !== 'locked');
}

function hasBackupRecoveryDiagnostic(loadResult: CampaignLoadMetaLike | null | undefined): boolean {
  return Boolean(loadResult?.diagnostics.some((d) => d.code === 'RECOVERED_FROM_BACKUP'));
}

export function isIncompatibleUnsavedRecovery(loadResult: CampaignLoadMetaLike | null | undefined): boolean {
  if (!loadResult || loadResult.status !== 'recovered_invalid') return false;
  return !hasBackupRecoveryDiagnostic(loadResult);
}

function buildRecoveredBackupNotice(loadResult: CampaignLoadMetaLike): CampaignSaveNoticeView {
  return {
    kind: 'recovered_backup',
    tone: 'warning',
    title: t('uiFront.campaign.noticeRecoveredTitle', undefined, 'CAMPAIGN RECORD RESTORED'),
    detail: t(
      'uiFront.campaign.noticeRecoveredDetail',
      undefined,
      'The latest save did not finish cleanly. Your last complete campaign record was restored with progress intact.'
    ),
    preservesExistingData: true,
    hasPreservedBackup: Boolean(loadResult.quarantinedRaw),
    interruptedCommands: loadResult.interruptedCommands,
  };
}

export function buildCampaignSaveNotice(
  loadResult: CampaignLoadMetaLike | null | undefined,
  storageError = false,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): CampaignSaveNoticeView | null {
  if (storageError) {
    return {
      kind: 'storage_unavailable',
      tone: 'warning',
      title: t('uiFront.campaign.noticeStorageTitle', undefined, 'SAVE STORAGE UNAVAILABLE'),
      detail: t(
        'uiFront.campaign.noticeStorageDetail',
        undefined,
        'Campaign save storage could not be accessed right now. Existing files were not changed.'
      ),
      preservesExistingData: true,
      hasPreservedBackup: false,
      interruptedCommands: [],
    };
  }
  if (!loadResult) return null;

  const interrupted = loadResult.interruptedCommands;
  if (loadResult.status === 'recovered_invalid') {
    if (hasBackupRecoveryDiagnostic(loadResult)) {
      return buildRecoveredBackupNotice(loadResult);
    }
    const unsupportedVersion = loadResult.diagnostics.some((d) => d.code === 'UNSUPPORTED_SCHEMA_VERSION');
    if (unsupportedVersion) {
      return {
        kind: 'incompatible_preserved',
        tone: 'caution',
        title: t('uiFront.campaign.noticeIncompatibleTitle', undefined, 'INCOMPATIBLE CAMPAIGN RECORD'),
        detail: t(
          'uiFront.campaign.noticeIncompatibleDetail',
          undefined,
          'Saved campaign data belongs to another game version and was kept untouched. Commands below start clean without erasing that copy.'
        ),
        preservesExistingData: true,
        hasPreservedBackup: Boolean(loadResult.quarantinedRaw),
        interruptedCommands: [],
      };
    }
    return {
      kind: 'unreadable_preserved',
      tone: 'caution',
      title: t('uiFront.campaign.noticeUnreadableTitle', undefined, 'UNREADABLE CAMPAIGN RECORD'),
      detail: t(
        'uiFront.campaign.noticeUnreadableDetail',
        undefined,
        'Stored campaign data could not be read and was set aside untouched. Commands below start clean without discarding that copy.'
      ),
      preservesExistingData: true,
      hasPreservedBackup: Boolean(loadResult.quarantinedRaw),
      interruptedCommands: [],
    };
  }

  if (loadResult.status === 'recovered_interrupted_write') {
    return buildRecoveredBackupNotice(loadResult);
  }

  if (loadResult.status === 'interrupted_run' || interrupted.length > 0) {
    const names = interrupted.map((cid) => getLocalizedFactionName(cid, getCampaignCommand(cid, catalog).name));
    const commands = formatList(names);
    return {
      kind: 'interrupted_run',
      tone: 'warning',
      title: t('uiFront.campaign.noticeInterruptedTitle', undefined, 'UNFINISHED DEPLOYMENT'),
      detail: t(
        'uiFront.campaign.noticeInterruptedDetail',
        { commands },
        `${commands}: unfinished deployment ready to resume. Completed chapters remain intact.`
      ),
      preservesExistingData: true,
      hasPreservedBackup: false,
      interruptedCommands: interrupted,
    };
  }

  if (loadResult.status === 'migrated') {
    return {
      kind: 'migrated',
      tone: 'info',
      title: t('uiFront.campaign.noticeMigratedTitle', undefined, 'CAMPAIGN RECORD UPDATED'),
      detail: t(
        'uiFront.campaign.noticeMigratedDetail',
        undefined,
        'Earlier campaign progress was brought forward with all five commands intact.'
      ),
      preservesExistingData: true,
      hasPreservedBackup: false,
      interruptedCommands: [],
    };
  }

  return null;
}

function formatMissionDayMeta(mission: CampaignMissionDef): string {
  return t(
    'uiFront.campaign.dayDurationMeta',
    {
      day: mission.day,
      location: mission.map.location,
      min: mission.durationMinutes[0],
      max: mission.durationMinutes[1],
    },
    `Day ${mission.day} · ${mission.map.location} · ${mission.durationMinutes[0]}–${mission.durationMinutes[1]} min`
  );
}

function formatChapterLimitsNote(chapterIndex: CampaignMissionIndex): string {
  if (chapterIndex === 1) {
    return t(
      'uiFront.campaign.chapterLimitsDetachment',
      undefined,
      'Chapter 1 detachment · Standing progress preserved'
    );
  }
  return t(
    'uiFront.campaign.chapterLimitsNote',
    { chapter: chapterIndex },
    `Chapter ${chapterIndex} limits · Standing progress preserved`
  );
}

function resolveCheckpointLabel(mission: CampaignMissionDef, checkpoint: CampaignCheckpointSnapshot): string {
  const hit = mission.retry.checkpoints.find((c) => c.id === checkpoint.checkpointId);
  return hit ? hit.label : mission.title;
}

function makeLaunch(params: CampaignLaunchRequest): CampaignLaunchRequest {
  const { checkpoint, ...rest } = params;
  return checkpoint ? { ...rest, checkpoint } : rest;
}

function makeEndingLaunch(
  profile: CampaignCommandProfileRecord,
  mode: 'ending' | 'replay_ending' | 'pentad_skirmish'
): CampaignLaunchRequest {
  return {
    commandId: profile.commandId,
    kind: 'ending',
    scenarioId: CAMPAIGN_ENDING_ID,
    chapterIndex: 9,
    difficulty: profile.difficulty,
    mode,
    isReplay: mode !== 'ending',
    activePlans: resolveHistoricalChapterPlans(profile.commandId, 9),
    restrictedComparedToStanding: false,
  };
}

function buildReplayEntries(
  profile: CampaignCommandProfileRecord,
  catalog: CampaignCatalog
): readonly CampaignReplayEntryView[] {
  const command = getCampaignCommand(profile.commandId, catalog);
  const entries: CampaignReplayEntryView[] = [];

  for (const mission of command.missions) {
    if (!profile.completedMissionIds.includes(mission.id)) continue;
    const roster = resolvePlaySessionPlans(profile, { kind: 'mission', missionId: mission.id }, catalog);
    const rec = profile.missionRecords[mission.id];
    entries.push({
      id: mission.id,
      kind: 'mission',
      label: t('uiFront.campaign.chapterShort', { chapter: mission.index }, `CH. ${mission.index}`),
      title: mission.title,
      subtitle: formatMissionDayMeta(mission),
      limitsNote: formatChapterLimitsNote(mission.index),
      bestDifficulty: rec?.bestDifficulty ?? null,
      archivedFromDecline: false,
      launch: makeLaunch({
        commandId: profile.commandId,
        kind: 'mission',
        scenarioId: mission.id,
        chapterIndex: mission.index,
        difficulty: profile.difficulty,
        mode: 'replay_mission',
        isReplay: true,
        activePlans: roster.activePlans,
        restrictedComparedToStanding: roster.restrictedComparedToStanding,
      }),
    });

    if (mission.unlocksHomeVisitId) {
      const visit = getCampaignHomeVisit(mission.unlocksHomeVisitId, catalog);
      const visitRec = profile.homeVisitRecords[mission.unlocksHomeVisitId];
      if (visit && visitRec && (visitRec.state === 'completed' || visitRec.state === 'declined')) {
        const visitRoster = resolvePlaySessionPlans(profile, { kind: 'home_visit', visitId: visit.id }, catalog);
        const declined = visitRec.state === 'declined' || visitRec.archivedFromDecline;
        entries.push({
          id: visit.id,
          kind: 'home_visit',
          label: t('uiFront.campaign.archiveLabel', undefined, 'ARCHIVE'),
          title: visit.title,
          subtitle: `${command.home.title} · ${visit.durationMinutes[0]}–${visit.durationMinutes[1]} min`,
          limitsNote: declined
            ? t(
                'uiFront.campaign.archivedDeclinedNote',
                undefined,
                'Archived visit · Revisit without altering completed chapters'
              )
            : t(
                'uiFront.campaign.archivedRevisitNote',
                { chapter: visitRoster.chapterIndex },
                `Home archive · Chapter ${visitRoster.chapterIndex} limits · Standing progress preserved`
              ),
          bestDifficulty: null,
          archivedFromDecline: declined,
          launch: makeLaunch({
            commandId: profile.commandId,
            kind: 'home_visit',
            scenarioId: visit.id,
            chapterIndex: visitRoster.chapterIndex,
            difficulty: profile.difficulty,
            mode: 'replay_home_visit',
            isReplay: true,
            activePlans: visitRoster.activePlans,
            restrictedComparedToStanding: visitRoster.restrictedComparedToStanding,
          }),
        });
      }
    }
  }

  if (profile.endingCompleted) {
    entries.push({
      id: CAMPAIGN_ENDING_ID,
      kind: 'ending',
      label: t('uiFront.campaign.finalLiftLabel', undefined, 'FINAL LIFT'),
      title: catalog.ending.title,
      subtitle: `${catalog.ending.map.location} · ${catalog.ending.durationMinutes[0]}–${catalog.ending.durationMinutes[1]} min`,
      limitsNote: formatChapterLimitsNote(9),
      bestDifficulty: null,
      archivedFromDecline: false,
      launch: makeEndingLaunch(profile, 'replay_ending'),
    });
  }

  return entries;
}

function buildAvailableHomeVisit(
  profile: CampaignCommandProfileRecord,
  catalog: CampaignCatalog
): CampaignHomeVisitActionView | null {
  const command = getCampaignCommand(profile.commandId, catalog);
  const available = [...command.home.visits]
    .reverse()
    .find((visit) => profile.homeVisitStates[visit.id] === 'available');
  if (!available) return null;
  const roster = resolvePlaySessionPlans(profile, { kind: 'home_visit', visitId: available.id }, catalog);
  return {
    visitId: available.id,
    visitIndex: available.visitIndex,
    homeTitle: command.home.title,
    title: available.title,
    state: 'available',
    launch: makeLaunch({
      commandId: profile.commandId,
      kind: 'home_visit',
      scenarioId: available.id,
      chapterIndex: roster.chapterIndex,
      difficulty: profile.difficulty,
      mode: 'home_visit',
      isReplay: false,
      activePlans: roster.activePlans,
      restrictedComparedToStanding: roster.restrictedComparedToStanding,
    }),
  };
}

function resolveNextMission(profile: CampaignCommandProfileRecord, catalog: CampaignCatalog): CampaignMissionDef {
  const command = getCampaignCommand(profile.commandId, catalog);
  for (const id of profile.unlockedMissionIds) {
    if (!profile.completedMissionIds.includes(id)) {
      const m = getCampaignMission(id, catalog);
      if (m) return m;
    }
  }
  const highestId = profile.unlockedMissionIds[profile.unlockedMissionIds.length - 1];
  return (highestId ? getCampaignMission(highestId, catalog) : undefined) ?? command.missions[0];
}

function humanizeChoiceSlug(choiceId: string): string {
  const cleaned = choiceId.replace(/[_-]+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function formatDockedTimestamp(iso: string): string {
  if (!iso || iso.startsWith('1970-01-01')) {
    return t('uiFront.campaign.manifestDockedDefault', undefined, 'DAY 12 · 05:02');
  }
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) {
    return t('uiFront.campaign.manifestDockedDefault', undefined, 'DAY 12 · 05:02');
  }
  const utc = new Date(parsed).toISOString();
  return `${utc.slice(0, 10)} · ${utc.slice(11, 16)} UTC`;
}

/**
 * Resolves the exact spoiler-capped civilian archive reader context for a command profile.
 */
export function buildArchiveReaderContextForProfile(
  profile: CampaignCommandProfileRecord,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): ArchiveReaderContext {
  let currentDay: NarrativeDaySlot;
  if (profile.endingCompleted) {
    currentDay = 'post-fracture';
  } else if (profile.endingUnlocked) {
    currentDay = 12;
  } else {
    currentDay = resolveNextMission(profile, catalog).day;
  }

  const visitIds = listCommandHomeVisitIds(profile.commandId);
  const completedHomeVisitIds = visitIds.filter((id) => profile.homeVisitStates[id] === 'completed');
  const declinedHomeVisitIds = visitIds.filter((id) => profile.homeVisitStates[id] === 'declined');
  const witnessedClueIds = [
    ...new Set([
      ...profile.discoveries.map((d) => d.id),
      ...Object.entries(profile.localStoryFlags)
        .filter(([, value]) => Boolean(value))
        .map(([key]) => key),
    ]),
  ];

  return {
    commandId: profile.commandId,
    currentDay,
    fractureCompleted: profile.endingCompleted,
    completedMissionIds: profile.completedMissionIds,
    completedHomeVisitIds,
    declinedHomeVisitIds,
    witnessedClueIds,
  };
}

/**
 * Builds Broadcast archive replay options for a command, preserving Aurelia Spire Stage 3
 * and Visit 2 limousine rescue continuity for Broadcast 3 (`broadcast-3-public-hearing`).
 */
export function buildBroadcastReplayOptions(
  store: CampaignProfileStore,
  commandId: CampaignCommandId,
  broadcastId: CampaignBroadcastId
): BroadcastPlayOptions {
  if (broadcastId === 'broadcast-3-public-hearing') {
    const profile = store.commands[commandId];
    return {
      commandId,
      mode: 'replay',
      aureliaSpireStage: profile.completedMissionIds.includes('aurelia-07') ? 3 : 0,
      aureliaVisit2LimoDriven: didJuneDriveLimousine(profile),
    };
  }
  return {
    commandId,
    mode: 'replay',
  };
}

function buildHomeVisitHistoryEntries(
  profile: CampaignCommandProfileRecord,
  catalog: CampaignCatalog
): readonly CampaignHomeVisitHistoryEntryView[] {
  const command = getCampaignCommand(profile.commandId, catalog);
  const favorLedger = readCommandHomeFavorLedger(profile);
  const entries: CampaignHomeVisitHistoryEntryView[] = [];

  for (const visitId of listCommandHomeVisitIds(profile.commandId)) {
    const rec = profile.homeVisitRecords[visitId];
    const state = profile.homeVisitStates[visitId];
    if (!rec || (state !== 'completed' && state !== 'declined')) continue;
    const visitDef = getCampaignHomeVisit(visitId, catalog);
    if (!visitDef) continue;
    const outingSpec = getHomeOutingSpec(visitId);

    if (state === 'completed') {
      const matchedChoice = rec.choiceId ? outingSpec?.choices.find((c) => c.id === rec.choiceId) : undefined;
      const choiceLabel = matchedChoice
        ? matchedChoice.label
        : rec.choiceId && rec.choiceId !== 'completed'
          ? humanizeChoiceSlug(rec.choiceId)
          : null;
      const summary = rec.choiceSummary?.trim() || matchedChoice?.summary || visitDef.nextMissionEffect;
      const favorTitles = [
        ...new Set([
          ...(matchedChoice?.effects.map((e) => e.title) ?? []),
          ...favorLedger.allEffects.filter((e) => e.visitId === visitId).map((e) => e.title),
        ]),
      ];
      entries.push({
        visitId,
        visitIndex: visitDef.visitIndex,
        homeTitle: command.home.title,
        title: visitDef.title,
        state: 'completed',
        statusLabel: t('uiFront.campaign.homeStatusCompleted', undefined, 'VISIT COMPLETED'),
        choiceId: rec.choiceId,
        choiceLabel,
        summary,
        favorTitles,
      });
    } else {
      entries.push({
        visitId,
        visitIndex: visitDef.visitIndex,
        homeTitle: command.home.title,
        title: visitDef.title,
        state: 'declined',
        statusLabel: rec.archiveEndingHeard
          ? t('uiFront.campaign.homeStatusRevisited', undefined, 'ARCHIVED · REVISITED')
          : t('uiFront.campaign.homeStatusArchived', undefined, 'ARCHIVED FOR LATER'),
        choiceId: null,
        choiceLabel: null,
        summary:
          outingSpec?.declinedFallbackSummary ||
          t(
            'uiFront.campaign.homeDeclinedSummary',
            undefined,
            'Archived for later revisit without altering completed chapters.'
          ),
        favorTitles: [],
      });
    }
  }

  return entries;
}

function buildBroadcastEntries(
  store: CampaignProfileStore,
  profile: CampaignCommandProfileRecord,
  catalog: CampaignCatalog
): readonly CampaignBroadcastReplayEntryView[] {
  const viewed = new Set<CampaignBroadcastId>(profile.viewedBroadcastIds);
  const completedCount = profile.completedMissionIds.length;
  const entries: CampaignBroadcastReplayEntryView[] = [];

  for (const b of catalog.broadcasts) {
    let unlocked = viewed.has(b.id);
    if (!unlocked) {
      if ((b.id === 'opening-film' || b.id === 'broadcast-1-missing-note') && completedCount >= 1) {
        unlocked = true;
      } else if (
        b.id === 'broadcast-2-after-four' &&
        profile.completedMissionIds.includes(makeMissionId(profile.commandId, 5))
      ) {
        unlocked = true;
      } else if (
        b.id === 'broadcast-3-public-hearing' &&
        profile.completedMissionIds.includes(makeMissionId(profile.commandId, 7))
      ) {
        unlocked = true;
      }
    }
    if (!unlocked) continue;

    const label =
      b.id === 'opening-film'
        ? 'VESPER'
        : b.id === 'broadcast-1-missing-note'
          ? 'BROADCAST 1'
          : b.id === 'broadcast-2-after-four'
            ? 'BROADCAST 2'
            : 'BROADCAST 3';
    entries.push({
      broadcastId: b.id,
      label,
      title: b.title,
      playOptions: buildBroadcastReplayOptions(store, profile.commandId, b.id),
    });
  }

  return entries;
}

function buildManifestSummaryView(profile: CampaignCommandProfileRecord): CampaignManifestSummaryView | null {
  if (!profile.endingCompleted || !profile.lastFreightCard) return null;
  const card = profile.lastFreightCard;
  const roadSpec = buildRoadLiftSpec(profile.commandId);
  const chosenGroup = roadSpec.options.find((opt) => opt.optionId === card.optionId);
  const otherGroup = roadSpec.options.find((opt) => opt.optionId !== card.optionId);
  const carryover = resolveLastLiftCarryover(undefined, profile);
  const resolvedOutcome = resolveLastLiftOutcome(profile.commandId, card.optionId, carryover);
  const cargoWeightLine = chosenGroup
    ? `Single-car lift load · ${chosenGroup.whatComesUp}`
    : `Single-car lift load · ${card.optionLabel}`;

  return {
    roadName: card.roadName,
    gridCoord: card.gridCoord,
    callsign: card.callsign?.trim() || getFactionCallsign(profile.commandId),
    optionId: card.optionId,
    optionLabel: card.optionLabel,
    passengerGroup: chosenGroup?.groupTitle ?? card.optionLabel,
    cargoWeightLine,
    dockedAtIso: card.dockedAtIso,
    dockedAtLabel: formatDockedTimestamp(card.dockedAtIso),
    outcomeSummary: card.outcomeSummary,
    arrivalOutcome: resolvedOutcome?.arrivalOutcome ?? card.outcomeSummary,
    leftBehindGroup: resolvedOutcome?.leftBehindTitle ?? otherGroup?.groupTitle ?? '',
    leftBehindCall: resolvedOutcome?.leftBehindCall ?? '',
    epilogueHook: card.epilogueHook,
    localModifierSummary: resolvedOutcome?.localModifierSummary ?? '',
  };
}

function buildInterruptedPrimaryStatus(params: {
  readonly profile: CampaignCommandProfileRecord;
  readonly kind: CampaignRunKind;
  readonly scenarioId: CampaignMissionId | CampaignHomeVisitId | CampaignEndingId;
  readonly chapterIndex: CampaignMissionIndex;
  readonly runDifficulty: CampaignDifficultyId;
  readonly isReplay: boolean;
  readonly activePlans: CampaignChapterPlans;
  readonly restrictedComparedToStanding: boolean;
  readonly checkpoint: CampaignCheckpointSnapshot | undefined;
  readonly progressLine: string;
  readonly briefingTitle: string;
  readonly briefingMeta: string;
  readonly objectiveLabel: string;
  readonly actionLabel: string;
  readonly actionSublabel: string;
}) {
  const base = {
    commandId: params.profile.commandId,
    kind: params.kind,
    scenarioId: params.scenarioId,
    chapterIndex: params.chapterIndex,
    isReplay: params.isReplay,
    activePlans: params.activePlans,
    restrictedComparedToStanding: params.restrictedComparedToStanding,
  };
  return {
    progressState: 'interrupted' as const,
    statusBadge: t('uiFront.campaign.interruptedBadge', undefined, 'RESUME OBJECTIVE'),
    progressLine: params.progressLine,
    currentChapterIndex: params.chapterIndex,
    currentBriefingTitle: params.briefingTitle,
    currentBriefingMeta: params.briefingMeta,
    interruptedObjectiveLabel: params.objectiveLabel,
    primaryAction: {
      label: params.actionLabel,
      sublabel: params.actionSublabel,
      launch: makeLaunch({
        ...base,
        difficulty: params.runDifficulty,
        mode: params.checkpoint ? 'resume_checkpoint' : 'resume_interrupted',
        checkpoint: params.checkpoint,
      }),
      cleanRestartLaunch: makeLaunch({
        ...base,
        difficulty: params.profile.difficulty,
        mode: 'clean_restart_chapter',
      }),
    },
  };
}

function buildPrimaryAndStatus(
  profile: CampaignCommandProfileRecord,
  catalog: CampaignCatalog
): {
  readonly progressState: CampaignCommandProgressState;
  readonly statusBadge: string;
  readonly progressLine: string;
  readonly currentChapterIndex: CampaignMissionIndex;
  readonly currentBriefingTitle: string;
  readonly currentBriefingMeta: string;
  readonly interruptedObjectiveLabel: string | null;
  readonly primaryAction: CampaignPrimaryActionView;
} {
  const command = getCampaignCommand(profile.commandId, catalog);
  const run = profile.activeRun;

  if (run) {
    const checkpoint = run.checkpoint ?? profile.activeCheckpoint;
    if (run.kind === 'mission') {
      const mission = getCampaignMission(run.scenarioId, catalog) ?? resolveNextMission(profile, catalog);
      const roster = resolvePlaySessionPlans(profile, { kind: 'mission', missionId: mission.id }, catalog);
      const objLabel = checkpoint ? resolveCheckpointLabel(mission, checkpoint) : mission.title;
      const sublabel = t(
        'uiFront.campaign.chapterBriefing',
        { chapter: mission.index, title: mission.title },
        `Chapter ${mission.index} · ${mission.title}`
      );
      return buildInterruptedPrimaryStatus({
        profile,
        kind: 'mission',
        scenarioId: mission.id,
        chapterIndex: mission.index,
        runDifficulty: run.difficulty,
        isReplay: run.isReplay,
        activePlans: roster.activePlans,
        restrictedComparedToStanding: roster.restrictedComparedToStanding,
        checkpoint,
        progressLine: sublabel,
        briefingTitle: mission.title,
        briefingMeta: checkpoint
          ? t('uiFront.campaign.savedObjectiveMeta', { label: objLabel }, `Saved objective: ${objLabel}`)
          : formatMissionDayMeta(mission),
        objectiveLabel: objLabel,
        actionLabel: checkpoint
          ? t('uiFront.campaign.resumeObjective', undefined, 'RESUME OBJECTIVE')
          : t('uiFront.campaign.resumeDeployment', undefined, 'RESUME DEPLOYMENT'),
        actionSublabel: checkpoint ? `${sublabel} — ${objLabel}` : sublabel,
      });
    }

    if (run.kind === 'home_visit') {
      const visit = getCampaignHomeVisit(run.scenarioId, catalog);
      if (visit && visit.commandId === profile.commandId) {
        const roster = resolvePlaySessionPlans(profile, { kind: 'home_visit', visitId: visit.id }, catalog);
        const line = `${command.home.title} · ${visit.title}`;
        return buildInterruptedPrimaryStatus({
          profile,
          kind: 'home_visit',
          scenarioId: visit.id,
          chapterIndex: roster.chapterIndex,
          runDifficulty: run.difficulty,
          isReplay: run.isReplay,
          activePlans: roster.activePlans,
          restrictedComparedToStanding: roster.restrictedComparedToStanding,
          checkpoint,
          progressLine: line,
          briefingTitle: visit.title,
          briefingMeta: `${command.home.title} · ${visit.durationMinutes[0]}–${visit.durationMinutes[1]} min`,
          objectiveLabel: visit.title,
          actionLabel: t('uiFront.campaign.resumeDeployment', undefined, 'RESUME DEPLOYMENT'),
          actionSublabel: line,
        });
      }
    }

    if (run.kind === 'ending' && profile.endingUnlocked) {
      return buildInterruptedPrimaryStatus({
        profile,
        kind: 'ending',
        scenarioId: CAMPAIGN_ENDING_ID,
        chapterIndex: 9,
        runDifficulty: run.difficulty,
        isReplay: run.isReplay,
        activePlans: resolveHistoricalChapterPlans(profile.commandId, 9),
        restrictedComparedToStanding: false,
        checkpoint,
        progressLine: catalog.ending.title,
        briefingTitle: catalog.ending.title,
        briefingMeta: `${catalog.ending.map.location} · ${catalog.ending.durationMinutes[0]}–${catalog.ending.durationMinutes[1]} min`,
        objectiveLabel: catalog.ending.title,
        actionLabel: t('uiFront.campaign.resumeObjective', undefined, 'RESUME OBJECTIVE'),
        actionSublabel: catalog.ending.title,
      });
    }
  }

  if (profile.endingUnlocked && !profile.endingCompleted) {
    const meta = t(
      'uiFront.campaign.dayDurationMeta',
      {
        day: 12,
        location: catalog.ending.map.location,
        min: catalog.ending.durationMinutes[0],
        max: catalog.ending.durationMinutes[1],
      },
      `Day 12 · ${catalog.ending.map.location} · ${catalog.ending.durationMinutes[0]}–${catalog.ending.durationMinutes[1]} min`
    );
    return {
      progressState: 'ending_ready',
      statusBadge: t('uiFront.campaign.endingReadyBadge', undefined, 'FINAL CHAPTER'),
      progressLine: catalog.ending.title,
      currentChapterIndex: 9,
      currentBriefingTitle: catalog.ending.title,
      currentBriefingMeta: meta,
      interruptedObjectiveLabel: null,
      primaryAction: {
        label: t('uiFront.campaign.continueFinalLift', undefined, 'CONTINUE · FINAL LIFT'),
        sublabel: catalog.ending.title,
        launch: makeEndingLaunch(profile, 'ending'),
      },
    };
  }

  if (profile.endingCompleted && profile.lastFreightCard) {
    return {
      progressState: 'completed',
      statusBadge: t('uiFront.campaign.completeBadge', undefined, 'COMPLETE'),
      progressLine: profile.lastFreightCard.roadName,
      currentChapterIndex: 9,
      currentBriefingTitle: catalog.ending.title,
      currentBriefingMeta: `${profile.lastFreightCard.roadName} · ${profile.lastFreightCard.optionLabel}`,
      interruptedObjectiveLabel: null,
      primaryAction: {
        label: t('uiFront.campaign.replayFinalLift', undefined, 'REPLAY FINAL LIFT'),
        sublabel: `${catalog.ending.title} · ${profile.lastFreightCard.roadName}`,
        launch: makeEndingLaunch(profile, 'replay_ending'),
      },
    };
  }

  const nextMission = resolveNextMission(profile, catalog);
  const roster = resolvePlaySessionPlans(profile, { kind: 'mission', missionId: nextMission.id }, catalog);
  const recorded = hasRecordedCommandProgress(profile);
  const sublabel = t(
    'uiFront.campaign.chapterBriefing',
    { chapter: nextMission.index, title: nextMission.title },
    `Chapter ${nextMission.index} · ${nextMission.title}`
  );
  const completedCount = profile.completedMissionIds.length;

  return {
    progressState: recorded ? 'in_progress' : 'fresh',
    statusBadge:
      completedCount > 0
        ? t('uiFront.campaign.completedCount', { count: completedCount }, `${completedCount} COMPLETE`)
        : t('uiFront.campaign.freshBadge', undefined, 'CHAPTER 1'),
    progressLine: sublabel,
    currentChapterIndex: nextMission.index,
    currentBriefingTitle: nextMission.title,
    currentBriefingMeta: formatMissionDayMeta(nextMission),
    interruptedObjectiveLabel: null,
    primaryAction: {
      label: recorded
        ? t(
            'uiFront.campaign.continueChapter',
            { chapter: nextMission.index },
            `CONTINUE · CHAPTER ${nextMission.index}`
          )
        : t('uiFront.campaign.startCommand', undefined, 'START COMMAND'),
      sublabel,
      launch: makeLaunch({
        commandId: profile.commandId,
        kind: 'mission',
        scenarioId: nextMission.id,
        chapterIndex: nextMission.index,
        difficulty: profile.difficulty,
        mode: recorded ? 'continue_briefing' : 'start_fresh',
        isReplay: false,
        activePlans: roster.activePlans,
        restrictedComparedToStanding: roster.restrictedComparedToStanding,
      }),
    },
  };
}

/**
 * Builds the pure, strictly spoiler-safe Campaign Command Desk view model for all five commands.
 * Locked mission titles, locked home visit titles/counts, future plans, and unreached Fracture
 * outcomes are never surfaced.
 */
export function buildCampaignMenuViewModel(
  store: CampaignProfileStore,
  options: BuildCampaignMenuOptions = {}
): CampaignMenuViewModel {
  const catalog = options.catalog ?? CAMPAIGN_CATALOG;
  const saveNotice = buildCampaignSaveNotice(options.loadResult, Boolean(options.storageError), catalog);
  const preservesIncompatibleSave = isIncompatibleUnsavedRecovery(options.loadResult);

  const commands: CampaignCommandCardView[] = catalog.commandOrder.map((commandId) => {
    const def = getCampaignCommand(commandId, catalog);
    const profile = store.commands[commandId];
    const primary = buildPrimaryAndStatus(profile, catalog);
    const replayEntries = buildReplayEntries(profile, catalog);
    const broadcastEntries = buildBroadcastEntries(store, profile, catalog);
    const availableHomeVisit = buildAvailableHomeVisit(profile, catalog);
    const homeHistory = buildHomeVisitHistoryEntries(profile, catalog);
    const recorded = hasRecordedCommandProgress(profile);
    const distinctDiscoveries = new Set(profile.discoveries.map((d) => d.id)).size;

    return {
      commandId,
      name: getLocalizedFactionName(commandId, def.name),
      callsign: getFactionCallsign(commandId),
      bookTitle: def.bookTitle,
      promise: def.promise,
      accent: FACTION_BRIEF_META[commandId]?.color ?? '#2cf6ff',
      portraitSrc: portraitUrl(commandId),
      recommendedFirst: Boolean(def.recommendedFirst) && !recorded,
      difficulty: profile.difficulty,
      progressState: primary.progressState,
      statusBadge: primary.statusBadge,
      progressLine: primary.progressLine,
      completedMissions: profile.completedMissionIds.length,
      currentChapterIndex: primary.currentChapterIndex,
      currentBriefingTitle: primary.currentBriefingTitle,
      currentBriefingMeta: primary.currentBriefingMeta,
      discoveryCount: distinctDiscoveries,
      archiveCount: profile.archiveItemIds.length,
      hasInterruptedRun: profile.activeRun !== null,
      interruptedObjectiveLabel: primary.interruptedObjectiveLabel,
      primaryAction: primary.primaryAction,
      pentadLaunch:
        profile.endingCompleted && profile.lastFreightCard ? makeEndingLaunch(profile, 'pentad_skirmish') : null,
      availableHomeVisit,
      homeHistory,
      replayEntries,
      broadcastEntries,
      canReplay: replayEntries.length > 0,
      canReset: recorded || profile.archiveItemIds.length > 0,
      manifestSummary: buildManifestSummaryView(profile),
    };
  });

  const preferredSelected =
    (options.selectedCommandId && isCampaignCommandId(options.selectedCommandId) ? options.selectedCommandId : null) ??
    options.loadResult?.interruptedCommands[0] ??
    store.lastPlayedCommandId ??
    catalog.commandOrder[0];

  const selectedCommand = commands.find((c) => c.commandId === preferredSelected) ?? commands[0];

  return {
    title: t('uiFront.campaign.title', undefined, 'THE LAST DISTRICT'),
    subtitle: t('uiFront.campaign.commandsBadge', undefined, '5 COMMANDS'),
    selectedCommandId: selectedCommand.commandId,
    commands,
    selectedCommand,
    saveNotice,
    hasAnyProgress: commands.some((c) => c.canReset),
    preservesIncompatibleSave,
  };
}

const GAMEPAD_AXIS_DEADZONE = 0.55;

/**
 * Maps a standard W3C Gamepad snapshot to a Campaign Command Desk action.
 * Standard mapping: 0=A(confirm), 1=B(back), 4=LB(prev), 5=RB(next), 12..15=D-pad.
 */
export function mapGamepadStateToCampaignAction(
  state: GamepadSnapshotLike | null | undefined
): CampaignControllerAction | null {
  if (!state || !Array.isArray(state.buttons)) return null;
  const pressed = (idx: number): boolean => Boolean(state.buttons[idx]?.pressed);
  if (pressed(1)) return 'back';
  if (pressed(0)) return 'confirm';
  if (pressed(4)) return 'prev_command';
  if (pressed(5)) return 'next_command';
  if (pressed(12)) return 'up';
  if (pressed(13)) return 'down';
  if (pressed(14)) return 'left';
  if (pressed(15)) return 'right';
  const axes = state.axes;
  if (axes && axes.length >= 2) {
    if (axes[1] <= -GAMEPAD_AXIS_DEADZONE) return 'up';
    if (axes[1] >= GAMEPAD_AXIS_DEADZONE) return 'down';
    if (axes[0] <= -GAMEPAD_AXIS_DEADZONE) return 'left';
    if (axes[0] >= GAMEPAD_AXIS_DEADZONE) return 'right';
  }
  return null;
}

function makeEl<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function makeBackGlyph(doc: Document): Element {
  if (typeof doc.createElementNS === 'function') {
    const icon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('viewBox', '0 0 16 16');
    const arrow = doc.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    arrow.setAttribute('points', '10 3 5 8 10 13');
    icon.appendChild(arrow);
    return icon;
  }
  const fallback = makeEl(doc, 'span', '', '‹');
  fallback.setAttribute('aria-hidden', 'true');
  return fallback;
}

export class FrontCampaignController {
  readonly root: HTMLElement;
  readonly btnBack: HTMLButtonElement;
  readonly noticeBanner: HTMLElement;
  readonly noticeTitle: HTMLElement;
  readonly noticeDetail: HTMLElement;
  readonly btnDismissNotice: HTMLButtonElement;
  readonly commandRail: HTMLElement;
  readonly detailPanel: HTMLElement;
  readonly detailPortrait: HTMLImageElement;
  readonly detailCallsign: HTMLElement;
  readonly detailName: HTMLElement;
  readonly detailBook: HTMLElement;
  readonly detailPromise: HTMLElement;
  readonly detailStatus: HTMLElement;
  readonly detailDiscoveries: HTMLElement;
  readonly detailArchiveCount: HTMLElement;
  readonly btnArchive: HTMLButtonElement;
  readonly diffGroup: HTMLElement;
  readonly briefingTitle: HTMLElement;
  readonly briefingMeta: HTMLElement;
  readonly homeRow: HTMLElement;
  readonly btnHomeVisit: HTMLButtonElement;
  readonly btnDeclineHomeVisit: HTMLButtonElement;
  readonly homeHistorySection: HTMLElement;
  readonly homeHistoryList: HTMLElement;
  readonly manifestBox: HTMLElement;
  readonly manifestTitle: HTMLElement;
  readonly manifestGrid: HTMLElement;
  readonly manifestDetail: HTMLElement;
  readonly btnViewManifest: HTMLButtonElement;
  readonly manifestModal: HTMLElement;
  readonly manifestModalBody: HTMLElement;
  readonly btnCloseManifest: HTMLButtonElement;
  readonly btnPrimary: HTMLButtonElement;
  readonly btnPentad: HTMLButtonElement;
  readonly btnCleanRestart: HTMLButtonElement;
  readonly btnReplayToggle: HTMLButtonElement;
  readonly replaySection: HTMLElement;
  readonly replayList: HTMLElement;
  readonly btnReset: HTMLButtonElement;
  readonly resetConfirmBox: HTMLElement;
  readonly resetConfirmTitle: HTMLElement;
  readonly resetConfirmDetail: HTMLElement;
  readonly resetConfirmActions: HTMLElement;
  readonly btnResetCancel: HTMLButtonElement;
  readonly btnResetConfirm: HTMLButtonElement;

  private readonly _cb: FrontCampaignCallbacks;
  private readonly _catalog: CampaignCatalog;
  private _storage: CampaignProfileStorageLike | null;
  private _ownedStorage: StorageManager | null = null;
  private _store: CampaignProfileStore;
  private _loadResult: CampaignLoadMetaLike | null = null;
  private _storageError = false;
  private _noticeDismissed = false;
  private _selectedCommandId: CampaignCommandId = 'ironbloom';
  private _replayOpen = false;
  private _resetConfirmOpen = false;
  private _manifestModalOpen = false;
  private _archiveDrawer: CampaignArchiveDrawer | null = null;
  private _broadcastStage: CampaignBroadcastStage | null = null;
  private _storyOrigin: HTMLElement | null = null;
  private _stopStory: (() => void) | null = null;
  private readonly stories: ReturnType<typeof createCampaignStories>;
  readonly btnStories: HTMLButtonElement;
  readonly btnPrologue: HTMLButtonElement;
  private _prologueWrite: Promise<void> | null = null;
  readonly btnCampaign: HTMLButtonElement;
  private _pickedCommand = false;
  private _viewModel: CampaignMenuViewModel;
  private _returnFocusEl: HTMLElement | null = null;
  private _gamepadRaf: number | null = null;
  private _lastGamepadAction: CampaignControllerAction | null = null;

  constructor(host: HTMLElement, callbacks: FrontCampaignCallbacks = {}) {
    this._cb = callbacks;
    this._catalog = callbacks.catalog ?? CAMPAIGN_CATALOG;
    this._storage = callbacks.storage ?? null;
    this._store = createFreshCampaignProfileStore(this._nowIso());

    const doc = host.ownerDocument || document;

    this.root = makeEl(doc, 'section', 'fm-subview fcmp-view');
    this.root.id = 'front-campaign';
    this.root.hidden = true;
    this.root.setAttribute('aria-label', t('uiFront.campaign.regionAria', undefined, 'Campaign Command Desk'));

    // Top bar matching Setup / Maps / Multiplayer .fm-subview-bar
    const bar = makeEl(doc, 'header', 'fm-subview-bar fcmp-bar');
    const barLeft = makeEl(doc, 'div', 'fm-subview-left');

    this.btnBack = makeEl(doc, 'button', 'front-back-btn');
    this.btnBack.type = 'button';
    this.btnBack.id = 'btn-campaign-back';
    this.btnBack.appendChild(makeBackGlyph(doc));
    this.btnBack.appendChild(makeEl(doc, 'span', '', t('uiFront.campaign.backToMenu', undefined, 'MAIN MENU')));

    const barTitle = makeEl(doc, 'h2', 'fm-subview-title', t('uiFront.campaign.title', undefined, 'THE LAST DISTRICT'));
    barLeft.append(this.btnBack, barTitle);

    const barRight = makeEl(doc, 'div', 'fcmp-bar-right');
    this.btnCampaign = makeEl(doc, 'button', 'bt fcmp-mode', 'Campaign');
    this.btnStories = makeEl(doc, 'button', 'bt fcmp-mode', 'Stories');
    this.btnCampaign.type = this.btnStories.type = 'button';
    this.btnCampaign.setAttribute('aria-controls', 'campaign-command-detail');
    this.btnStories.setAttribute('aria-controls', 'campaign-stories');
    this.btnCampaign.addEventListener('click', () => this.showStories(false), listenerOptions(this));
    this.btnStories.addEventListener('click', () => this.showStories(true), listenerOptions(this));
    this.btnPrologue = makeEl(doc, 'button', 'bt fcmp-prologue');
    this.btnPrologue.type = 'button';
    this.btnPrologue.addEventListener(
      'click',
      () => this.watchReading([], this.btnPrologue, 'continue'),
      listenerOptions(this)
    );
    reserveButtonLabels(this.btnPrologue, 'Play prologue', 'Continue prologue', 'Replay prologue');
    barRight.append(this.btnPrologue, this.btnCampaign, this.btnStories);
    bindRovingGroup(
      barRight,
      {
        itemSelector: '.fcmp-mode',
        orientation: 'horizontal',
        activateOnMove: true,
        isSelected: (el) => el.getAttribute('aria-pressed') === 'true',
      },
      listenerOptions(this)
    );
    this.stories = createCampaignStories(doc, (scene, origin) => this.watchStory(scene, origin));
    bar.append(barLeft, barRight);

    // Body container
    const body = makeEl(doc, 'div', 'fm-subview-body fcmp-body');

    // Non-destructive save recovery notice banner
    this.noticeBanner = makeEl(doc, 'div', 'fcmp-notice');
    this.noticeBanner.id = 'campaign-save-notice';
    this.noticeBanner.hidden = true;
    this.noticeBanner.setAttribute('role', 'status');
    this.noticeBanner.setAttribute('aria-live', 'polite');
    const noticeText = makeEl(doc, 'div', 'fcmp-notice-text');
    this.noticeTitle = makeEl(doc, 'strong', 'fcmp-notice-title');
    this.noticeDetail = makeEl(doc, 'p', 'fcmp-notice-detail');
    noticeText.append(this.noticeTitle, this.noticeDetail);
    this.btnDismissNotice = makeEl(
      doc,
      'button',
      'bt fcmp-notice-dismiss',
      t('uiFront.campaign.dismissNotice', undefined, 'DISMISS')
    );
    this.btnDismissNotice.type = 'button';
    this.btnDismissNotice.id = 'btn-campaign-notice-dismiss';
    this.noticeBanner.append(noticeText, this.btnDismissNotice);

    // Responsive 2-column (wide) / stacked (small) workspace
    const workspace = makeEl(doc, 'div', 'fcmp-workspace');

    this.commandRail = makeEl(doc, 'div', 'fcmp-rail');
    this.commandRail.id = 'campaign-command-rail';
    this.commandRail.setAttribute('role', 'tablist');
    this.commandRail.setAttribute('aria-label', t('uiFront.campaign.commandListAria', undefined, 'Campaign commands'));

    this.detailPanel = makeEl(doc, 'section', 'pl fcmp-detail');
    this.detailPanel.id = 'campaign-command-detail';
    this.detailPanel.setAttribute('aria-live', 'polite');

    const acc = makeEl(doc, 'i', 'fm-acc');
    acc.setAttribute('aria-hidden', 'true');

    // Detail header
    const detailHead = makeEl(doc, 'div', 'fcmp-head');
    const portraitFrame = makeEl(doc, 'div', 'fcmp-detail-portrait');
    this.detailPortrait = doc.createElement('img');
    this.detailPortrait.alt = '';
    portraitFrame.appendChild(this.detailPortrait);

    const headCopy = makeEl(doc, 'div', 'fcmp-head-copy');
    const headTop = makeEl(doc, 'div', 'fcmp-head-top');
    const headTags = makeEl(doc, 'div', 'fcmp-head-tags');
    this.detailCallsign = makeEl(doc, 'span', 'fcmp-callsign');
    this.detailStatus = makeEl(doc, 'span', 'ch fcmp-status-chip');
    this.detailDiscoveries = makeEl(doc, 'span', 'ch fcmp-discovery-chip');
    this.detailDiscoveries.hidden = true;
    this.detailArchiveCount = makeEl(doc, 'span', 'ch fcmp-archive-chip');
    this.detailArchiveCount.hidden = true;
    headTags.append(this.detailCallsign, this.detailStatus, this.detailDiscoveries, this.detailArchiveCount);

    this.btnArchive = makeEl(
      doc,
      'button',
      'bt fcmp-archive-btn fcamp-archive-btn',
      t('uiFront.campaign.streetArchiveBtn', undefined, 'STREET ARCHIVE')
    );
    this.btnArchive.type = 'button';
    this.btnArchive.id = 'btn-campaign-archive';
    headTop.append(headTags, this.btnArchive);

    this.detailName = makeEl(doc, 'h3', 'fcmp-name');
    this.detailBook = makeEl(doc, 'div', 'fcmp-book');
    this.detailPromise = makeEl(doc, 'p', 'fcmp-promise');
    headCopy.append(headTop, this.detailBook, this.detailName, this.detailPromise);
    detailHead.append(portraitFrame, headCopy);

    // Difficulty selector
    const diffRow = makeEl(doc, 'div', 'fcmp-diff-row');
    diffRow.appendChild(makeEl(doc, 'span', 'lb', t('uiFront.campaign.diffLabel', undefined, 'DIFFICULTY')));
    this.diffGroup = makeEl(doc, 'div', 'seg-group fcmp-diff-group');
    this.diffGroup.id = 'campaign-difficulty-group';
    this.diffGroup.setAttribute('role', 'radiogroup');
    this.diffGroup.setAttribute('aria-label', t('uiFront.campaign.diffGroupAria', undefined, 'Campaign difficulty'));
    for (const diff of CAMPAIGN_DIFFICULTY_ORDER) {
      const btn = makeEl(doc, 'button', 'bt fcmp-diff-btn', formatCampaignDifficultyLabel(diff));
      btn.type = 'button';
      btn.dataset.campaignDifficulty = diff;
      btn.setAttribute('role', 'radio');
      this.diffGroup.appendChild(btn);
    }
    diffRow.appendChild(this.diffGroup);
    const views = this._buildBriefing(doc);
    const { primaryActions, briefingBox } = views;
    this.briefingTitle = views.briefingTitle;
    this.briefingMeta = views.briefingMeta;
    this.homeRow = views.homeRow;
    this.btnHomeVisit = views.btnHomeVisit;
    this.btnDeclineHomeVisit = views.btnDeclineHomeVisit;
    this.homeHistorySection = views.homeHistorySection;
    this.homeHistoryList = views.homeHistoryList;
    this.manifestBox = views.manifestBox;
    this.btnViewManifest = views.btnViewManifest;
    this.manifestTitle = views.manifestTitle;
    this.manifestGrid = views.manifestGrid;
    this.manifestDetail = views.manifestDetail;
    this.manifestModal = views.manifestModal;
    this.btnCloseManifest = views.btnCloseManifest;
    this.manifestModalBody = views.manifestModalBody;
    this.btnPrimary = views.btnPrimary;
    this.btnPrimary.id = 'btn-campaign-primary';
    this.btnCleanRestart = makeEl(
      doc,
      'button',
      'bt fcmp-clean-restart',
      t('uiFront.campaign.cleanRestart', undefined, 'RESTART CHAPTER CLEAN')
    );
    this.btnCleanRestart.type = 'button';
    this.btnCleanRestart.id = 'btn-campaign-clean-restart';
    this.btnCleanRestart.hidden = true;
    this.btnPentad = makeEl(doc, 'button', 'bt fcmp-pentad');
    this.btnPentad.type = 'button';
    this.btnPentad.id = 'btn-campaign-pentad';
    this.btnPentad.dataset.launchMode = 'pentad_skirmish';
    this.btnPentad.hidden = true;
    this.btnPentad.append(
      makeEl(doc, 'strong', '', 'Play The Fifth Claim'),
      makeEl(doc, 'span', '', 'Pentad Concourse · Five-way Skirmish')
    );
    primaryActions.append(this.btnPrimary, this.btnCleanRestart, this.btnPentad);

    // Separate Action Zone 2: Chapter Replay + Archive drawer
    const secondaryActions = makeEl(doc, 'div', 'fcmp-actions-secondary');
    this.btnReplayToggle = makeEl(
      doc,
      'button',
      'bt fcmp-replay-toggle',
      t('uiFront.campaign.chapterReplay', undefined, 'CHAPTER REPLAY')
    );
    this.btnReplayToggle.type = 'button';
    this.btnReplayToggle.id = 'btn-campaign-replay';
    this.btnReplayToggle.setAttribute('aria-expanded', 'false');
    this.btnReplayToggle.setAttribute('aria-controls', 'campaign-replay-section');

    this.btnReset = makeEl(
      doc,
      'button',
      'bt dg fcmp-reset-btn',
      t('uiFront.campaign.resetCommand', undefined, 'RESET COMMAND')
    );
    this.btnReset.type = 'button';
    this.btnReset.id = 'btn-campaign-reset';
    secondaryActions.append(this.btnReplayToggle, this.btnReset);

    // Chapter Replay Drawer
    this.replaySection = makeEl(doc, 'div', 'fcmp-replay');
    this.replaySection.id = 'campaign-replay-section';
    this.replaySection.hidden = true;
    this.replaySection.setAttribute(
      'aria-label',
      t('uiFront.campaign.chapterReplayAria', undefined, 'Completed chapters and home archive')
    );
    this.replaySection.appendChild(
      makeEl(
        doc,
        'div',
        'lb fcmp-replay-heading',
        t('uiFront.campaign.chapterReplayTitle', undefined, 'CHAPTER ARCHIVE')
      )
    );
    this.replayList = makeEl(doc, 'div', 'fcmp-replay-list');
    this.replayList.id = 'campaign-replay-list';
    this.replaySection.appendChild(this.replayList);

    // Separate Action Zone 3: 2-Step Confirmed Reset panel
    this.resetConfirmBox = makeEl(doc, 'div', 'fcmp-reset-confirm');
    this.resetConfirmBox.id = 'campaign-reset-confirm';
    this.resetConfirmBox.hidden = true;
    this.resetConfirmBox.setAttribute('role', 'alertdialog');
    this.resetConfirmBox.setAttribute('aria-labelledby', 'campaign-reset-confirm-title');
    this.resetConfirmTitle = makeEl(doc, 'strong', 'fcmp-reset-confirm-title');
    this.resetConfirmTitle.id = 'campaign-reset-confirm-title';
    this.resetConfirmDetail = makeEl(doc, 'p', 'fcmp-reset-confirm-detail');
    this.resetConfirmActions = makeEl(doc, 'div', 'fcmp-reset-confirm-actions');
    this.btnResetCancel = makeEl(doc, 'button', 'bt', t('uiFront.campaign.resetCancel', undefined, 'CANCEL'));
    this.btnResetCancel.type = 'button';
    this.btnResetCancel.id = 'btn-campaign-reset-cancel';
    this.btnResetConfirm = makeEl(
      doc,
      'button',
      'bt dg fcmp-reset-confirm-go',
      t('uiFront.campaign.resetConfirmBtn', undefined, 'CONFIRM RESET')
    );
    this.btnResetConfirm.type = 'button';
    this.btnResetConfirm.id = 'btn-campaign-reset-confirm';
    this.resetConfirmActions.append(this.btnResetCancel, this.btnResetConfirm);
    this.resetConfirmBox.append(this.resetConfirmTitle, this.resetConfirmDetail, this.resetConfirmActions);

    this.detailPanel.append(
      acc,
      detailHead,
      briefingBox,
      diffRow,
      this.homeRow,
      primaryActions,
      this.manifestBox,
      this.homeHistorySection,
      secondaryActions,
      this.replaySection,
      this.resetConfirmBox
    );

    workspace.append(this.commandRail, this.detailPanel, this.stories.root);
    body.append(this.noticeBanner, workspace);
    this.root.append(bar, body, this.manifestModal);
    host.appendChild(this.root);

    this._viewModel = buildCampaignMenuViewModel(this._store, {
      selectedCommandId: this._selectedCommandId,
      catalog: this._catalog,
    });

    this._bindEvents();
    this.render();
  }

  private _buildBriefing(doc: Document) {
    // Current briefing / saved objective card
    const briefingBox = makeEl(doc, 'div', 'fcmp-briefing');
    const briefingTitle = makeEl(doc, 'div', 'fcmp-briefing-title');
    const briefingMeta = makeEl(doc, 'div', 'fcmp-briefing-meta');
    briefingBox.append(briefingTitle, briefingMeta);

    // Optional available Home Visit banner + secondary Archive for Later decline action
    const homeRow = makeEl(doc, 'div', 'fcmp-home-row');
    homeRow.hidden = true;
    const homeTag = makeEl(
      doc,
      'span',
      'lb fcmp-home-tag',
      t('uiFront.campaign.availableHomeBadge', undefined, 'HOME VISIT AVAILABLE')
    );
    const homeActions = makeEl(doc, 'div', 'fcmp-home-actions');
    const btnHomeVisit = makeEl(doc, 'button', 'bt fcmp-home-btn');
    btnHomeVisit.type = 'button';
    btnHomeVisit.id = 'btn-campaign-home-visit';
    const btnDeclineHomeVisit = makeEl(
      doc,
      'button',
      'bt fcmp-home-decline-btn',
      t('uiFront.campaign.archiveHomeForLater', undefined, 'ARCHIVE FOR LATER')
    );
    btnDeclineHomeVisit.type = 'button';
    btnDeclineHomeVisit.id = 'btn-campaign-home-decline';
    homeActions.append(btnHomeVisit, btnDeclineHomeVisit);
    homeRow.append(homeTag, homeActions);

    // Completed / declined Home Visit record & returning favor dossier
    const homeHistorySection = makeEl(doc, 'div', 'fcmp-home-history');
    homeHistorySection.id = 'campaign-home-history';
    homeHistorySection.hidden = true;
    homeHistorySection.appendChild(
      makeEl(doc, 'span', 'lb', t('uiFront.campaign.homeHistoryHeading', undefined, 'HOME DOSSIER & RETURNING FAVORS'))
    );
    const homeHistoryList = makeEl(doc, 'div', 'fcmp-home-history-list');
    homeHistorySection.appendChild(homeHistoryList);

    // Last Lift manifest card (only shown once completed) + View Manifest modal
    const manifestBox = makeEl(doc, 'div', 'fcmp-manifest fcamp-manifest-card');
    manifestBox.hidden = true;
    const manifestHeadRow = makeEl(doc, 'div', 'fcmp-manifest-head');
    const manifestHead = makeEl(
      doc,
      'span',
      'lb',
      t('uiFront.campaign.manifestHeading', undefined, 'LAST FREIGHT MANIFEST')
    );
    const btnViewManifest = makeEl(
      doc,
      'button',
      'bt fcmp-manifest-view-btn',
      t('uiFront.campaign.viewManifestBtn', undefined, 'VIEW MANIFEST')
    );
    btnViewManifest.type = 'button';
    btnViewManifest.id = 'btn-campaign-view-manifest';
    btnViewManifest.setAttribute('aria-expanded', 'false');
    btnViewManifest.setAttribute('aria-controls', 'campaign-manifest-modal');
    manifestHeadRow.append(manifestHead, btnViewManifest);
    const manifestTitle = makeEl(doc, 'strong', 'fcmp-manifest-title');
    const manifestGrid = makeEl(doc, 'div', 'fcmp-manifest-grid');
    const manifestDetail = makeEl(doc, 'p', 'fcmp-manifest-detail');
    manifestBox.append(manifestHeadRow, manifestTitle, manifestGrid, manifestDetail);

    const manifestModal = makeEl(doc, 'section', 'pl fcmp-manifest-modal fcamp-manifest-modal');
    manifestModal.id = 'campaign-manifest-modal';
    manifestModal.hidden = true;
    manifestModal.setAttribute('role', 'dialog');
    manifestModal.setAttribute('aria-modal', 'true');
    manifestModal.setAttribute(
      'aria-label',
      t('uiFront.campaign.manifestModalAria', undefined, 'Last Freight Manifest')
    );
    const manifestModalHead = makeEl(doc, 'header', 'fcmp-manifest-modal-head');
    manifestModalHead.appendChild(
      makeEl(
        doc,
        'h3',
        'fcmp-manifest-modal-title',
        t('uiFront.campaign.manifestModalTitle', undefined, 'LAST FREIGHT MANIFEST · DAY 12')
      )
    );
    const btnCloseManifest = makeEl(doc, 'button', 'bt', t('uiFront.campaign.closeManifestBtn', undefined, 'CLOSE'));
    btnCloseManifest.type = 'button';
    btnCloseManifest.id = 'btn-campaign-manifest-close';
    manifestModalHead.appendChild(btnCloseManifest);
    const manifestModalBody = makeEl(doc, 'div', 'fcmp-manifest-modal-body');
    manifestModal.append(manifestModalHead, manifestModalBody);

    // Keep The Fifth Claim beside the current chapter action, even during an interrupted replay.
    const primaryActions = makeEl(doc, 'div', 'fcmp-actions-primary');
    const btnPrimary = makeEl(doc, 'button', 'bt pr fcmp-primary');
    btnPrimary.type = 'button';
    return {
      primaryActions,
      briefingBox,
      briefingTitle,
      briefingMeta,
      homeRow,
      btnHomeVisit,
      btnDeclineHomeVisit,
      homeHistorySection,
      homeHistoryList,
      manifestBox,
      btnViewManifest,
      manifestTitle,
      manifestGrid,
      manifestDetail,
      manifestModal,
      btnCloseManifest,
      manifestModalBody,
      btnPrimary,
    };
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  get store(): CampaignProfileStore {
    return this._store;
  }

  get viewModel(): CampaignMenuViewModel {
    return this._viewModel;
  }

  get selectedCommandId(): CampaignCommandId {
    return this._selectedCommandId;
  }

  get isReplayOpen(): boolean {
    return this._replayOpen;
  }

  get isResetConfirmOpen(): boolean {
    return this._resetConfirmOpen;
  }

  get isArchiveOpen(): boolean {
    return Boolean(this._archiveDrawer?.isOpen());
  }

  get archiveDrawer(): CampaignArchiveDrawer | null {
    return this._archiveDrawer;
  }

  get isManifestModalOpen(): boolean {
    return this._manifestModalOpen;
  }

  private async _persistStoreIfSafe(): Promise<void> {
    if (!this._viewModel.preservesIncompatibleSave && !this._storageError && this._storage) {
      await this._storage.saveCampaignProfiles(this._store, { nowIso: this._nowIso() });
    }
  }

  private _disposeOverlays(): void {
    this._stopStory?.();
    this._stopStory = null;
    this._storyOrigin = null;
    this.setDeskInert(false);
    this._manifestModalOpen = false;
    if (this._archiveDrawer) {
      this._archiveDrawer.dispose();
      this._archiveDrawer = null;
    }
    if (this._broadcastStage) {
      this._broadcastStage.dispose();
      this._broadcastStage = null;
    }
  }

  private _nowIso(): string {
    return this._cb.nowIso ? this._cb.nowIso() : new Date().toISOString();
  }

  private _ensureStorage(): CampaignProfileStorageLike {
    if (this._storage) return this._storage;
    if (!this._ownedStorage) {
      this._ownedStorage = new StorageManager({ useWorker: false });
    }
    this._storage = this._ownedStorage;
    return this._storage;
  }

  setStorage(storage: CampaignProfileStorageLike | null): void {
    this._storage = storage;
  }

  /** Injects a pre-loaded store/parse result directly (useful for callers and deterministic tests). */
  setLoadResult(
    result: Pick<
      CampaignProfileParseResult,
      'store' | 'status' | 'diagnostics' | 'interruptedCommands' | 'quarantinedRaw'
    >
  ): CampaignMenuViewModel {
    this._store = result.store;
    this._loadResult = result;
    this._storageError = false;
    this._noticeDismissed = false;
    this._replayOpen = false;
    this._resetConfirmOpen = false;
    const preferred = result.interruptedCommands[0] ?? result.store.lastPlayedCommandId ?? this._selectedCommandId;
    if (isCampaignCommandId(preferred)) {
      this._selectedCommandId = preferred;
    }
    this.render();
    return this._viewModel;
  }

  /** Loads campaign profiles non-destructively without overwriting incompatible/corrupt primary saves. */
  async refreshFromStorage(): Promise<CampaignMenuViewModel> {
    const storage = this._ensureStorage();
    try {
      const result = await storage.loadCampaignProfiles({
        nowIso: this._nowIso(),
        markInterruptedRuns: true,
        persistRecovery: false,
      });
      this._store = result.store;
      this._loadResult = result;
      this._storageError = false;
      this._noticeDismissed = false;

      // Only persist automatic recovery when valid progress was migrated or restored from backup.
      const safeToPersistRecovery =
        result.needsPersist &&
        (result.status === 'migrated' ||
          result.status === 'recovered_interrupted_write' ||
          result.status === 'interrupted_run' ||
          hasBackupRecoveryDiagnostic(result));
      if (safeToPersistRecovery) {
        await storage.saveCampaignProfiles(result.store, { nowIso: this._nowIso() });
      }

      const preferred = result.interruptedCommands[0] ?? result.store.lastPlayedCommandId;
      if (!this._pickedCommand && preferred && isCampaignCommandId(preferred)) {
        this._selectedCommandId = preferred;
      }
    } catch {
      this._store = createFreshCampaignProfileStore(this._nowIso());
      this._loadResult = null;
      this._storageError = true;
      this._noticeDismissed = false;
    }
    this.render();
    return this._viewModel;
  }

  async open(
    options: { returnFocusTo?: HTMLElement | null; selectedCommandId?: CampaignCommandId; skipLoad?: boolean } = {}
  ): Promise<CampaignMenuViewModel> {
    const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    this._returnFocusEl = options.returnFocusTo ?? active;
    if (options.selectedCommandId) this._pickedCommand = true;
    this.stories.root.hidden = true;
    this.detailPanel.hidden = false;
    if (this.detailPanel.parentElement?.parentElement) this.detailPanel.parentElement.parentElement.scrollTop = 0;
    if (options.selectedCommandId && isCampaignCommandId(options.selectedCommandId)) {
      this._selectedCommandId = options.selectedCommandId;
    }
    this._replayOpen = false;
    this._resetConfirmOpen = false;
    this.root.hidden = false;

    if (!options.skipLoad) {
      await this.refreshFromStorage();
      if (!this.isOpen) return this._viewModel;
    } else {
      this.render();
    }

    this.focusSelectedCommandCard();
    this._startGamepadLoop();
    return this._viewModel;
  }

  close(options: { restoreFocus?: boolean } = {}): void {
    this._stopGamepadLoop();
    this._replayOpen = false;
    this._resetConfirmOpen = false;
    this._disposeOverlays();
    this.root.hidden = true;
    this._cb.onBack?.();
    if (options.restoreFocus !== false) {
      const target = this._returnFocusEl;
      if (target && !isElementHidden(target) && !isElementDisabled(target)) {
        target.focus?.();
      }
    }
  }

  selectCommand(commandId: CampaignCommandId, opts: { focusCard?: boolean } = {}): void {
    if (!isCampaignCommandId(commandId)) return;
    const changed = commandId !== this._selectedCommandId;
    this._pickedCommand = true;
    this._selectedCommandId = commandId;
    if (changed) {
      this.detailPanel.scrollTop = 0;
      this.stories.root.scrollTop = 0;
      if (this.detailPanel.parentElement?.parentElement) this.detailPanel.parentElement.parentElement.scrollTop = 0;
      this._replayOpen = false;
      this._resetConfirmOpen = false;
      this._manifestModalOpen = false;
    }
    this.render();
    if (changed && this._archiveDrawer?.isOpen()) {
      const profile = this._store.commands[this._selectedCommandId];
      this._archiveDrawer.update(
        createArchiveLedgerFromProfile(profile, { timestampIso: this._nowIso() }),
        buildArchiveReaderContextForProfile(profile, this._catalog)
      );
    }
    if (opts.focusCard) {
      this.focusSelectedCommandCard();
    }
  }

  async setDifficulty(difficulty: CampaignDifficultyId): Promise<void> {
    const nextStore = setCommandDifficulty(this._store, this._selectedCommandId, difficulty, this._nowIso());
    if (nextStore === this._store) return;
    this._store = nextStore;
    this._cb.onStoreChange?.(this._store);
    this.render();
    await this._persistStoreIfSafe();
  }

  /** Opens the lazily-created Vesper Street Archive drawer synced to the active command profile. */
  openArchiveDrawer(selectItemId?: string): ArchiveReaderView {
    if (!this._archiveDrawer) {
      this._archiveDrawer = createCampaignArchiveDrawer({
        parentEl: this.root,
        onLedgerChange: (nextLedger: ArchiveEncounterLedger) => {
          void this._handleArchiveLedgerChange(nextLedger);
        },
        onClose: () => {
          if (this.isOpen) {
            this.btnArchive.focus?.();
          }
        },
      });
    }
    const profile = this._store.commands[this._selectedCommandId];
    const ledger = createArchiveLedgerFromProfile(profile, { timestampIso: this._nowIso() });
    const context = buildArchiveReaderContextForProfile(profile, this._catalog);
    return this._archiveDrawer.open(ledger, context, selectItemId);
  }

  closeArchiveDrawer(): void {
    if (this._archiveDrawer?.isOpen()) {
      this._archiveDrawer.close();
    }
  }

  private async _handleArchiveLedgerChange(nextLedger: ArchiveEncounterLedger): Promise<void> {
    const synced = syncArchiveLedgerToProfile(this._store, nextLedger, this._nowIso());
    if (synced.addedIds.length === 0) return;
    this._store = synced.store;
    this._cb.onStoreChange?.(this._store);
    this.render();
    await this._persistStoreIfSafe();
  }

  /** Declines an available home visit (`ARCHIVE FOR LATER`), saving the profile and refreshing the desk. */
  async declineAvailableHomeVisit(visitId?: CampaignHomeVisitId): Promise<CampaignProfileStore> {
    const targetId = visitId ?? this._viewModel.selectedCommand.availableHomeVisit?.visitId;
    if (!targetId) return this._store;
    const res = declineHomeVisit(
      this._store,
      {
        commandId: this._selectedCommandId,
        visitId: targetId,
        timestampIso: this._nowIso(),
      },
      this._catalog
    );
    if (res.store === this._store) return this._store;
    this._store = res.store;
    this._cb.onStoreChange?.(this._store);
    this.render();
    await this._persistStoreIfSafe();
    return this._store;
  }

  /** Toggles the full Day-12 Last Freight Manifest viewer modal for a completed command. */
  toggleManifestModal(force?: boolean): boolean {
    if (!this._viewModel.selectedCommand.manifestSummary) {
      this._manifestModalOpen = false;
      this.render();
      return false;
    }
    const next = force === undefined ? !this._manifestModalOpen : Boolean(force);
    this._manifestModalOpen = next;
    this.render();
    if (next) {
      this.btnCloseManifest.focus?.();
    } else {
      this.btnViewManifest.focus?.();
    }
    return this._manifestModalOpen;
  }

  private showStories(open: boolean) {
    this._replayOpen = false;
    this._resetConfirmOpen = false;
    this.stories.root.hidden = !open;
    this.detailPanel.hidden = open;
    const body = this.detailPanel.parentElement?.parentElement;
    if (body) body.scrollTop = 0;
    this.render();
    (open ? this.btnStories : this.btnCampaign).focus?.();
  }

  private setDeskInert(hidden: boolean) {
    for (const selector of ['.fcmp-bar', '.fcmp-body']) {
      const pane = this.root.querySelector<HTMLElement>(selector);
      if (pane) pane.inert = hidden;
    }
  }

  private syncPrologueButton() {
    const progress = this._store.worldPrologue;
    const started = progress && progress !== 'complete';
    this.btnPrologue.hidden = this.stories.root.hidden && !started;
    this.btnPrologue.textContent = started ? 'Continue prologue' : progress ? 'Replay prologue' : 'Play prologue';
  }

  private savePrologue: ProloguePlayback['save'] = (progress) => {
    const next = recordWorldPrologue(this._store, progress, this._nowIso());
    if (next === this._store) return;
    this._store = next;
    this._cb.onStoreChange?.(next);
    this.syncPrologueButton();
    const save = (this._prologueWrite ?? Promise.resolve())
      .then(() => this._persistStoreIfSafe())
      .catch(() => {
        this._storageError = true;
      });
    this._prologueWrite = save;
    void save.then(() => {
      if (this._prologueWrite === save) this._prologueWrite = null;
    });
  };

  private returnFromStory() {
    this._stopStory?.();
    this._stopStory = null;
    this.setDeskInert(false);
    if (this.isOpen) {
      const target = this._storyOrigin?.hidden ? this.btnCampaign : this._storyOrigin;
      (target ?? this.btnStories).focus?.();
    }
    this._storyOrigin = null;
  }

  private watchStory(scene: StoryScene | CampaignBroadcastId, origin: HTMLButtonElement) {
    if (this._stopStory || (this._broadcastStage && !this._broadcastStage.root.hidden)) return;
    const id = typeof scene === 'string' ? scene : scene.id;
    if (id === 'opening-film' || id === 'broadcast-1-missing-note' || id === 'twelve-days') {
      this.watchReading([], origin, id);
    } else if (typeof scene === 'string') this.openBroadcastReplay(scene, origin);
    else this.watchReading([scene], origin);
  }

  private watchReading(scenes: StoryScene[], origin: HTMLButtonElement, world?: ProloguePart | 'continue') {
    if (this._stopStory || (this._broadcastStage && !this._broadcastStage.root.hidden)) return;
    this._storyOrigin = origin;
    this.setDeskInert(true);
    const settings = loadStoredSettings();
    const audio = createCampaignLiveAudioPlayer({
      master: settings.masterVol,
      music: settings.musicVol,
      musicMuted: settings.musicMuted,
      sfx: settings.sfxVol,
      voice: settings.voicesDisabled ? 0 : settings.sfxVol,
      muted: settings.sfxMuted,
    });
    const back = () => this.returnFromStory();
    const stop = playCampaignStory(
      this.root,
      audio,
      scenes,
      prefersReducedMotion(),
      back,
      undefined,
      {
        label: this.stories.root.hidden ? 'Back to factions' : 'Back to stories',
        back,
      },
      world
        ? {
            commandId: this._selectedCommandId,
            progress: this._store.worldPrologue,
            save: this.savePrologue,
            fromPart: world === 'continue' ? undefined : world,
          }
        : undefined
    );
    this._stopStory = () => {
      stop();
      audio.stopAll();
    };
  }

  /** Opens a broadcast archive replay with full command & Aurelia Broadcast 3 continuity context. */
  openBroadcastReplay(broadcastId: CampaignBroadcastId, origin?: HTMLElement): CampaignBroadcastStage {
    const playOptions = buildBroadcastReplayOptions(this._store, this._selectedCommandId, broadcastId);
    this._cb.onOpenBroadcast?.(broadcastId, playOptions);
    this._broadcastStage?.dispose();
    this._storyOrigin = origin ?? this.btnStories;
    this.setDeskInert(true);
    this._broadcastStage = createCampaignBroadcastStage({
      parentEl: this.root,
      navigation: {
        label: this.stories.root.hidden ? 'Back to factions' : 'Back to stories',
        back: () => this._broadcastStage?.close(),
      },
      onClose: () => this.returnFromStory(),
    });
    this._broadcastStage.open(broadcastId, playOptions);
    this._broadcastStage.btnPause.focus?.();
    return this._broadcastStage;
  }

  toggleReplayDrawer(force?: boolean): void {
    if (!this._viewModel.selectedCommand.canReplay) {
      this._replayOpen = false;
      this.render();
      return;
    }
    const next = force === undefined ? !this._replayOpen : Boolean(force);
    this._replayOpen = next;
    if (next) this._resetConfirmOpen = false;
    this.render();
    if (next) {
      focusFirstInteractive(this.replayList, '[data-campaign-replay-target]');
    } else {
      this.btnReplayToggle.focus?.();
    }
  }

  requestResetConfirmation(): void {
    if (!this._viewModel.selectedCommand.canReset) return;
    this._resetConfirmOpen = true;
    this._replayOpen = false;
    this.render();
    // Land on Cancel by default so accidental double-Enter cannot wipe a command.
    this.btnResetCancel.focus?.();
  }

  cancelResetConfirmation(): void {
    if (!this._resetConfirmOpen) return;
    this._resetConfirmOpen = false;
    this.render();
    this.btnReset.focus?.();
  }

  async confirmCommandReset(): Promise<CampaignProfileStore> {
    if (!this._resetConfirmOpen || !this._viewModel.selectedCommand.canReset) return this._store;
    const targetId = this._selectedCommandId;
    const nextStore = resetCommandProfile(this._store, targetId, this._nowIso());
    this._store = nextStore;
    if (this._loadResult && this._loadResult.interruptedCommands.includes(targetId)) {
      const remaining = this._loadResult.interruptedCommands.filter((cid) => cid !== targetId);
      this._loadResult = {
        ...this._loadResult,
        status: remaining.length > 0 ? 'interrupted_run' : 'loaded',
        interruptedCommands: remaining,
      };
    }
    this._resetConfirmOpen = false;
    this._replayOpen = false;
    this._cb.onStoreChange?.(this._store);
    this.render();
    this.btnPrimary.focus?.();
    if (!this._viewModel.preservesIncompatibleSave && !this._storageError && this._storage) {
      await this._storage.saveCampaignProfiles(this._store, { nowIso: this._nowIso() });
    }
    return this._store;
  }

  /** Layered Back/Escape/Controller-B handler: cancels Reset -> overlays -> Replay -> closes Desk. */
  handleBackAction():
    | 'cancelled_reset'
    | 'closed_stories'
    | 'closed_story'
    | 'closed_broadcast'
    | 'closed_archive'
    | 'closed_manifest'
    | 'closed_replay'
    | 'closed_desk' {
    if (this._resetConfirmOpen) {
      this.cancelResetConfirmation();
      return 'cancelled_reset';
    }
    if (this._stopStory) {
      this.returnFromStory();
      return 'closed_story';
    }
    if (this._broadcastStage && !this._broadcastStage.root.hidden) {
      this._broadcastStage.close();
      return 'closed_broadcast';
    }
    if (this._archiveDrawer?.isOpen()) {
      this._archiveDrawer.close();
      return 'closed_archive';
    }
    if (this._manifestModalOpen) {
      this.toggleManifestModal(false);
      return 'closed_manifest';
    }
    if (this._replayOpen) {
      this.toggleReplayDrawer(false);
      return 'closed_replay';
    }
    if (!this.stories.root.hidden) {
      this.showStories(false);
      this.focusSelectedCommandCard();
      return 'closed_stories';
    }
    this.close({ restoreFocus: true });
    return 'closed_desk';
  }

  focusSelectedCommandCard(): HTMLElement | null {
    const card = this.commandRail.querySelector<HTMLButtonElement>(
      `[data-campaign-command="${this._selectedCommandId}"]`
    );
    const target = card ?? focusFirstInteractive(this.commandRail, '[data-campaign-command]');
    target?.focus?.();
    return target;
  }

  focusPrimaryControl(): HTMLElement | null {
    if (this._resetConfirmOpen) {
      this.btnResetCancel.focus?.();
      return this.btnResetCancel;
    }
    return this.focusSelectedCommandCard() ?? focusFirstInteractive(this.root);
  }

  /** Controller/gamepad action handler matching keyboard & pointer behavior 1:1. */
  handleControllerInput(action: CampaignControllerAction): boolean {
    if (!this.isOpen) return false;

    if (action === 'back') {
      this._cb.onUiClick?.();
      this.handleBackAction();
      return true;
    }

    // Overlay input must never select a faction or launch a mission underneath.
    const overlay = this._archiveDrawer?.isOpen()
      ? this._archiveDrawer.root
      : this._broadcastStage && !this._broadcastStage.root.hidden
        ? this._broadcastStage.root
        : this._stopStory
          ? this.root.querySelector<HTMLElement>('.cb-story')
          : null;
    if (overlay || this._stopStory) {
      if (!overlay || action === 'prev_command' || action === 'next_command') return true;
      const buttons = [...overlay.querySelectorAll<HTMLButtonElement>('button')].filter(
        (btn) => !isElementHidden(btn, overlay) && !btn.disabled
      );
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (action === 'confirm') buttons[i]?.click();
      else if (buttons.length)
        buttons[(i + buttons.length + (action === 'left' || action === 'up' ? -1 : 1)) % buttons.length].focus();
      return true;
    }
    if ((this._resetConfirmOpen || this._manifestModalOpen) && (action === 'prev_command' || action === 'next_command'))
      return true;

    if (action === 'prev_command' || action === 'next_command') {
      const order = this._catalog.commandOrder;
      const idx = order.indexOf(this._selectedCommandId);
      const delta = action === 'next_command' ? 1 : -1;
      const nextId = order[(idx + delta + order.length) % order.length];
      this._cb.onUiClick?.();
      this.selectCommand(nextId, { focusCard: true });
      return true;
    }

    const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;

    if (action === 'confirm') {
      if (active && this._isInside(active, this.commandRail)) {
        this._cb.onUiClick?.();
        this.focusCommandAction();
        return true;
      }
      if (active && this._isInside(active, this.root) && !isElementDisabled(active)) {
        active.click?.();
        return true;
      }
      this.focusPrimaryControl();
      return true;
    }

    // Directional navigation
    if (this._resetConfirmOpen) {
      if (action === 'left' || action === 'right') {
        const next = active === this.btnResetCancel ? this.btnResetConfirm : this.btnResetCancel;
        next.focus?.();
        return true;
      }
      return false;
    }

    if (active && this._isInside(active, this.commandRail)) {
      const order = this._catalog.commandOrder;
      const idx = order.indexOf(this._selectedCommandId);
      const delta = action === 'down' || action === 'right' ? 1 : -1;
      const nextId = order[(idx + delta + order.length) % order.length];
      this.selectCommand(nextId, { focusCard: true });
      return true;
    }

    if (active && this._isInside(active, this.diffGroup) && (action === 'left' || action === 'right')) {
      const idx = CAMPAIGN_DIFFICULTY_ORDER.indexOf(this._viewModel.selectedCommand.difficulty);
      const delta = action === 'right' ? 1 : -1;
      const nextDiff =
        CAMPAIGN_DIFFICULTY_ORDER[(idx + delta + CAMPAIGN_DIFFICULTY_ORDER.length) % CAMPAIGN_DIFFICULTY_ORDER.length];
      void this.setDifficulty(nextDiff);
      this.diffGroup.querySelector<HTMLElement>(`[data-campaign-difficulty="${nextDiff}"]`)?.focus?.();
      return true;
    }

    const focusables = this._collectVisibleDetailControls();
    if (focusables.length === 0) return false;
    const curIdx = active ? focusables.indexOf(active) : -1;
    const step = action === 'down' || action === 'right' ? 1 : -1;
    const nextIdx = curIdx < 0 ? 0 : (curIdx + step + focusables.length) % focusables.length;
    focusables[nextIdx]?.focus?.();
    return true;
  }

  render(): void {
    this._viewModel = buildCampaignMenuViewModel(this._store, {
      selectedCommandId: this._selectedCommandId,
      loadResult: this._loadResult,
      storageError: this._storageError,
      catalog: this._catalog,
    });
    this._selectedCommandId = this._viewModel.selectedCommandId;

    const doc = this.root.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return;
    const vm = this._viewModel;
    const sel = vm.selectedCommand;

    this.syncPrologueButton();
    const reading = !this.stories.root.hidden;
    this.btnCampaign.setAttribute('aria-pressed', String(!reading));
    this.btnStories.setAttribute('aria-pressed', String(reading));
    this.btnCampaign.tabIndex = reading ? -1 : 0;
    this.btnStories.tabIndex = reading ? 0 : -1;
    this.detailPanel.hidden = reading;
    if (reading) this.stories.render(sel);

    // 1. Save notice banner
    if (vm.saveNotice && !this._noticeDismissed) {
      this.noticeBanner.hidden = false;
      this.noticeBanner.dataset.tone = vm.saveNotice.tone;
      this.noticeBanner.dataset.noticeKind = vm.saveNotice.kind;
      this.noticeTitle.textContent = vm.saveNotice.title;
      this.noticeDetail.textContent = vm.saveNotice.detail;
    } else {
      this.noticeBanner.hidden = true;
    }

    // 2. Five command cards
    const cards: HTMLElement[] = [];
    for (const cmd of vm.commands) {
      const isSelected = cmd.commandId === sel.commandId;
      const btn = makeEl(doc, 'button', `fcmp-card${isSelected ? ' on' : ''}`);
      btn.type = 'button';
      btn.dataset.campaignCommand = cmd.commandId;
      btn.style.setProperty('--a', cmd.accent);
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(isSelected));
      btn.setAttribute('aria-controls', reading ? 'campaign-stories' : 'campaign-command-detail');

      const thumb = makeEl(doc, 'span', 'fcmp-card-portrait');
      thumb.setAttribute('aria-hidden', 'true');
      const img = doc.createElement('img');
      img.src = cmd.portraitSrc;
      img.alt = '';
      thumb.appendChild(img);

      const copy = makeEl(doc, 'span', 'fcmp-card-copy');
      const callsignRow = makeEl(doc, 'span', 'fcmp-card-callsign-row');
      callsignRow.appendChild(makeEl(doc, 'span', 'fcmp-card-callsign', cmd.callsign));
      if (cmd.recommendedFirst) {
        callsignRow.appendChild(
          makeEl(doc, 'span', 'fcmp-rec-chip', t('uiFront.campaign.recommendedFirst', undefined, 'GENTLEST START'))
        );
      }
      copy.append(
        callsignRow,
        makeEl(doc, 'strong', 'fcmp-card-name', cmd.name),
        makeEl(doc, 'span', 'fcmp-card-book', cmd.bookTitle),
        makeEl(doc, 'span', 'fcmp-card-progress', cmd.progressLine)
      );

      const badge = makeEl(doc, 'span', `fcmp-card-badge is-${cmd.progressState}`, cmd.statusBadge);
      btn.append(thumb, copy, badge);
      cards.push(btn);
    }
    this._renderCommandRail(cards, sel);
    syncRovingTabindex(
      this.diffGroup,
      '[data-campaign-difficulty]',
      (el) => el.dataset.campaignDifficulty === sel.difficulty
    );

    // 5. Briefing / Saved objective
    this.briefingTitle.textContent = sel.primaryAction.sublabel;
    this.briefingMeta.textContent = sel.currentBriefingMeta;

    // 6. Optional available Home Visit + Decline (Archive for Later) + Recorded Favor Dossier
    if (sel.availableHomeVisit) {
      this.homeRow.hidden = false;
      this.btnHomeVisit.textContent = t(
        'uiFront.campaign.homeVisitBtn',
        { title: sel.availableHomeVisit.title },
        `VISIT HOME · ${sel.availableHomeVisit.title}`
      );
    } else {
      this.homeRow.hidden = true;
    }

    if (sel.homeHistory.length > 0) {
      this.homeHistorySection.hidden = false;
      const historyNodes: HTMLElement[] = [];
      for (const item of sel.homeHistory) {
        const card = makeEl(doc, 'div', `fcmp-home-history-item${item.state === 'declined' ? ' is-declined' : ''}`);
        card.dataset.homeVisitId = item.visitId;
        card.dataset.homeVisitState = item.state;

        const head = makeEl(doc, 'div', 'fcmp-home-history-head');
        head.append(
          makeEl(doc, 'strong', 'fcmp-home-history-title', `${item.homeTitle} · ${item.title}`),
          makeEl(doc, 'span', 'ch', item.statusLabel)
        );
        card.appendChild(head);

        if (item.choiceLabel) {
          card.appendChild(makeEl(doc, 'div', 'fcmp-home-history-choice', item.choiceLabel));
        }
        card.appendChild(makeEl(doc, 'p', 'fcmp-home-history-summary', item.summary));

        if (item.favorTitles.length > 0) {
          const pills = makeEl(doc, 'div', 'fcmp-favor-pills');
          for (const favorTitle of item.favorTitles) {
            pills.appendChild(makeEl(doc, 'span', 'fcmp-favor-pill fcamp-favor-pill', favorTitle));
          }
          card.appendChild(pills);
        }
        historyNodes.push(card);
      }
      this.homeHistoryList.replaceChildren(...historyNodes);
    } else {
      this.homeHistorySection.hidden = true;
      this.homeHistoryList.replaceChildren();
    }

    // 7. Last Lift manifest card (only when ending completed — zero grades, zero percentages)
    if (sel.manifestSummary) {
      const m = sel.manifestSummary;
      this.manifestBox.hidden = false;
      this.manifestTitle.textContent = `${m.roadName} (${m.gridCoord}) · ${m.optionLabel}`;

      const makeManifestField = (label: string, value: string): HTMLElement => {
        const cell = makeEl(doc, 'div', 'fcmp-manifest-field');
        cell.append(
          makeEl(doc, 'span', 'fcmp-manifest-field-label', label),
          makeEl(doc, 'span', 'fcmp-manifest-field-val', value)
        );
        return cell;
      };

      this.manifestGrid.replaceChildren(
        makeManifestField(t('uiFront.campaign.manifestCallsign', undefined, 'CALLSIGN'), m.callsign),
        makeManifestField(
          t('uiFront.campaign.manifestRoad', undefined, 'APPROACH ROAD'),
          `${m.roadName} · ${m.gridCoord}`
        ),
        makeManifestField(t('uiFront.campaign.manifestPassengers', undefined, 'BOARDED GROUP'), m.passengerGroup),
        makeManifestField(t('uiFront.campaign.manifestCargo', undefined, 'CARGO & WEIGHT'), m.cargoWeightLine),
        makeManifestField(t('uiFront.campaign.manifestDocked', undefined, 'DOCKED'), m.dockedAtLabel)
      );
      this.manifestDetail.textContent = m.outcomeSummary;
      this.btnViewManifest.setAttribute('aria-expanded', String(this._manifestModalOpen));

      this.manifestModal.hidden = !this._manifestModalOpen;
      if (this._manifestModalOpen) {
        const makeModalBlock = (heading: string, text: string): HTMLElement => {
          const blk = makeEl(doc, 'div', 'fcmp-manifest-modal-block');
          blk.append(makeEl(doc, 'span', 'lb', heading), makeEl(doc, 'p', 'fcmp-manifest-modal-text', text));
          return blk;
        };
        const modalBlocks: HTMLElement[] = [
          makeModalBlock(
            t('uiFront.campaign.manifestDispatchHeader', undefined, 'JOINT YARD DOCKING RECORD'),
            `${m.callsign} · ${m.roadName} (${m.gridCoord}) · ${m.dockedAtLabel}`
          ),
          makeModalBlock(
            t('uiFront.campaign.manifestPassengers', undefined, 'BOARDED PASSENGER GROUP'),
            `${m.passengerGroup} (${m.optionLabel})`
          ),
          makeModalBlock(t('uiFront.campaign.manifestCargo', undefined, 'CARGO & WEIGHT'), m.cargoWeightLine),
          makeModalBlock(t('uiFront.campaign.manifestArrival', undefined, 'UPPER SLAB ARRIVAL'), m.arrivalOutcome),
        ];
        if (m.leftBehindGroup || m.leftBehindCall) {
          const acrossText =
            m.leftBehindGroup && m.leftBehindCall
              ? `${m.leftBehindGroup} — ${m.leftBehindCall}`
              : m.leftBehindCall || m.leftBehindGroup;
          modalBlocks.push(
            makeModalBlock(t('uiFront.campaign.manifestAcrossGap', undefined, 'ACROSS THE GAP'), acrossText)
          );
        }
        if (m.localModifierSummary || m.epilogueHook) {
          const epilogueText = [m.localModifierSummary, m.epilogueHook].filter(Boolean).join(' ');
          modalBlocks.push(
            makeModalBlock(t('uiFront.campaign.manifestEpilogue', undefined, 'EPILOGUE RECORD'), epilogueText)
          );
        }
        this.manifestModalBody.replaceChildren(...modalBlocks);
      } else {
        this.manifestModalBody.replaceChildren();
      }
    } else {
      this._manifestModalOpen = false;
      this.manifestBox.hidden = true;
      this.manifestGrid.replaceChildren();
      this.manifestModal.hidden = true;
      this.manifestModalBody.replaceChildren();
    }

    // 8. Primary Start / Continue / Resume Objective (+ optional Clean Restart)
    this.btnPrimary.textContent = sel.primaryAction.label;
    this.btnPrimary.dataset.launchMode = sel.primaryAction.launch.mode;
    this.btnCleanRestart.hidden = !sel.primaryAction.cleanRestartLaunch;
    this.btnPentad.hidden = !sel.pentadLaunch;

    // 9. Chapter Replay button & drawer
    if (!sel.canReplay) this._replayOpen = false;
    this.btnReplayToggle.disabled = !sel.canReplay;
    this.btnReplayToggle.setAttribute('aria-expanded', String(this._replayOpen && sel.canReplay));
    this.replaySection.hidden = !(this._replayOpen && sel.canReplay);

    const replayNodes: HTMLElement[] = [];
    for (const entry of sel.replayEntries) {
      const row = makeEl(doc, 'button', 'fcmp-replay-row');
      row.type = 'button';
      row.dataset.campaignReplayTarget = entry.id;
      row.dataset.campaignReplayKind = entry.kind;

      const left = makeEl(doc, 'span', 'fcmp-replay-copy');
      const top = makeEl(doc, 'span', 'fcmp-replay-top');
      top.append(
        makeEl(doc, 'span', 'fcmp-replay-tag', entry.label),
        makeEl(doc, 'strong', 'fcmp-replay-title', entry.title)
      );
      if (entry.bestDifficulty) {
        top.appendChild(
          makeEl(doc, 'span', 'ch fcmp-replay-diff', formatCampaignDifficultyLabel(entry.bestDifficulty))
        );
      }
      left.append(
        top,
        makeEl(doc, 'span', 'fcmp-replay-sub', entry.subtitle),
        makeEl(doc, 'span', 'fcmp-replay-limits', entry.limitsNote)
      );

      const actionTag = makeEl(doc, 'span', 'fcmp-replay-go', t('uiFront.campaign.launchReplay', undefined, 'REPLAY'));
      row.append(left, actionTag);
      replayNodes.push(row);
    }
    this.replayList.replaceChildren(...replayNodes);
    if (!this.replaySection.hidden && replayNodes.length > 0) {
      syncRovingTabindex(this.replayList, '[data-campaign-replay-target]');
    }

    // 10. Separate 2-step Confirmed Reset
    if (!sel.canReset) this._resetConfirmOpen = false;
    this.btnReset.disabled = !sel.canReset;
    this.resetConfirmBox.hidden = !(this._resetConfirmOpen && sel.canReset);
    if (!this.resetConfirmBox.hidden) {
      this.resetConfirmTitle.textContent = t(
        'uiFront.campaign.resetConfirmTitle',
        { name: sel.name, callsign: sel.callsign },
        `RESET ${sel.name} (${sel.callsign})?`
      );
      this.resetConfirmDetail.textContent = t(
        'uiFront.campaign.resetConfirmDetail',
        { name: sel.name },
        `Clears all campaign progress for ${sel.name} only. The other four commands and skirmish saves remain untouched.`
      );
      syncRovingTabindex(this.resetConfirmActions, 'button', (el) => el === this.btnResetCancel);
    }
  }

  private _renderCommandRail(cards: HTMLElement[], sel: CampaignCommandCardView): void {
    this.commandRail.replaceChildren(...cards);
    syncRovingTabindex(
      this.commandRail,
      '[data-campaign-command]',
      (el) => el.dataset.campaignCommand === sel.commandId
    );

    // 3. Selected command dossier
    this.detailPanel.style.setProperty('--a', sel.accent);
    this.detailPanel.dataset.command = sel.commandId;
    this.detailPanel.style.setProperty('--vesper', campaignBackdrop(sel.commandId));
    this.detailPanel.style.setProperty('--progress', String(sel.completedMissions));
    this.detailPortrait.src = sel.portraitSrc;
    this.detailCallsign.textContent = sel.callsign;
    this.detailName.textContent = sel.name;
    this.detailBook.textContent = sel.bookTitle;
    this.detailPromise.textContent = sel.promise;
    this.detailStatus.textContent = sel.statusBadge;
    if (sel.discoveryCount > 0) {
      this.detailDiscoveries.hidden = false;
      this.detailDiscoveries.textContent = t(
        'uiFront.campaign.discoveriesCount',
        { count: sel.discoveryCount },
        `${sel.discoveryCount} DISCOVERED`
      );
    } else {
      this.detailDiscoveries.hidden = true;
    }
    if (sel.archiveCount > 0) {
      this.detailArchiveCount.hidden = false;
      this.detailArchiveCount.textContent = t(
        'uiFront.campaign.archivePapersCount',
        { count: sel.archiveCount },
        `${sel.archiveCount} ON FILE`
      );
    } else {
      this.detailArchiveCount.hidden = true;
    }

    // 4. Difficulty selector
    for (const btn of this.diffGroup.querySelectorAll<HTMLButtonElement>('[data-campaign-difficulty]')) {
      const active = btn.dataset.campaignDifficulty === sel.difficulty;
      btn.classList.toggle('on', active);
      btn.setAttribute('aria-checked', String(active));
    }
  }

  destroy(): void {
    this._stopGamepadLoop();
    this._disposeOverlays();
    this._ownedStorage?.destroy();
    this._ownedStorage = null;
  }

  private _isInside(node: HTMLElement | null, container: HTMLElement): boolean {
    let cur: HTMLElement | null = node;
    while (cur) {
      if (cur === container) return true;
      cur = cur.parentNode as HTMLElement | null;
    }
    return false;
  }

  private focusCommandAction() {
    if (this.stories.root.hidden) this.btnPrimary.focus?.();
    else this.stories.root.querySelector<HTMLButtonElement>('.fcmp-film')?.focus?.();
  }

  private _collectVisibleDetailControls(): HTMLElement[] {
    const candidates: HTMLElement[] = [
      this.btnBack,
      this.btnArchive,
      this.btnPrologue,
      this.btnCampaign,
      this.btnStories,
      ...this.stories.root.querySelectorAll<HTMLElement>('.fcmp-film'),
      this.btnPrimary,
      this.btnCleanRestart,
      this.btnPentad,
      this.btnHomeVisit,
      this.btnDeclineHomeVisit,
      this.btnViewManifest,
      this.btnReplayToggle,
      this.btnReset,
      ...this.replayList.querySelectorAll<HTMLElement>('[data-campaign-replay-target]'),
    ];
    return candidates.filter((el) => !isElementHidden(el, this.root) && !isElementDisabled(el));
  }

  private _bindEvents(): void {
    this.btnBack.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this.close({ restoreFocus: true });
      },
      listenerOptions(this)
    );

    this.btnDismissNotice.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this._noticeDismissed = true;
        this.render();
        this.focusSelectedCommandCard();
      },
      listenerOptions(this)
    );

    this.commandRail.addEventListener(
      'click',
      (e: Event) => {
        const btn = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-campaign-command]');
        const cid = btn?.dataset?.campaignCommand;
        if (!cid || !isCampaignCommandId(cid)) return;
        this._cb.onUiClick?.();
        this.selectCommand(cid, { focusCard: true });
      },
      listenerOptions(this)
    );

    this.commandRail.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
          const btn = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-campaign-command]');
          const cid = btn?.dataset?.campaignCommand;
          if (cid && isCampaignCommandId(cid)) {
            e.preventDefault();
            this._cb.onUiClick?.();
            this.selectCommand(cid);
            this.focusCommandAction();
          }
        }
      },
      listenerOptions(this)
    );

    bindRovingGroup(
      this.commandRail,
      {
        itemSelector: '[data-campaign-command]',
        orientation: 'both',
        activateOnMove: true,
        onActivate: (el) => {
          const cid = el.dataset?.campaignCommand;
          if (cid && isCampaignCommandId(cid)) {
            this.selectCommand(cid, { focusCard: true });
          }
        },
        isSelected: (el) => el.dataset?.campaignCommand === this._selectedCommandId,
      },
      listenerOptions(this)
    );

    this.diffGroup.addEventListener(
      'click',
      (e: Event) => {
        const btn = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-campaign-difficulty]');
        const diff = btn?.dataset?.campaignDifficulty as CampaignDifficultyId | undefined;
        if (!diff || !CAMPAIGN_DIFFICULTY_ORDER.includes(diff)) return;
        this._cb.onUiClick?.();
        void this.setDifficulty(diff);
      },
      listenerOptions(this)
    );

    bindRovingGroup(
      this.diffGroup,
      {
        itemSelector: '[data-campaign-difficulty]',
        orientation: 'horizontal',
        activateOnMove: true,
        onActivate: (el) => {
          const diff = el.dataset?.campaignDifficulty as CampaignDifficultyId | undefined;
          if (diff && CAMPAIGN_DIFFICULTY_ORDER.includes(diff)) {
            void this.setDifficulty(diff);
          }
        },
        isSelected: (el) => el.dataset?.campaignDifficulty === this._viewModel.selectedCommand.difficulty,
      },
      listenerOptions(this)
    );

    this.btnPrimary.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        const launch = this._viewModel.selectedCommand.primaryAction.launch;
        if (this._prologueWrite) {
          void this._prologueWrite.then(() => {
            if (this.isOpen && !this._stopStory && this._selectedCommandId === launch.commandId)
              void this._cb.onLaunch?.(launch);
          });
        } else void this._cb.onLaunch?.(launch);
      },
      listenerOptions(this)
    );

    this.btnCleanRestart.addEventListener(
      'click',
      () => {
        const clean = this._viewModel.selectedCommand.primaryAction.cleanRestartLaunch;
        if (!clean) return;
        this._cb.onUiClick?.();
        void this._cb.onLaunch?.(clean);
      },
      listenerOptions(this)
    );

    this.btnPentad.addEventListener(
      'click',
      () => {
        const launch = this._viewModel.selectedCommand.pentadLaunch;
        if (!launch) return;
        this._cb.onUiClick?.();
        void this._cb.onLaunch?.(launch);
      },
      listenerOptions(this)
    );

    this.btnArchive.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this.openArchiveDrawer();
      },
      listenerOptions(this)
    );

    this.btnHomeVisit.addEventListener(
      'click',
      () => {
        const visit = this._viewModel.selectedCommand.availableHomeVisit;
        if (!visit) return;
        this._cb.onUiClick?.();
        void this._cb.onLaunch?.(visit.launch);
      },
      listenerOptions(this)
    );

    this.btnDeclineHomeVisit.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        void this.declineAvailableHomeVisit();
      },
      listenerOptions(this)
    );

    this.btnViewManifest.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this.toggleManifestModal();
      },
      listenerOptions(this)
    );

    this.btnCloseManifest.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this.toggleManifestModal(false);
      },
      listenerOptions(this)
    );

    this.btnReplayToggle.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this.toggleReplayDrawer();
      },
      listenerOptions(this)
    );

    this.replayList.addEventListener(
      'click',
      (e: Event) => {
        const btn = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-campaign-replay-target]');
        const targetId = btn?.dataset?.campaignReplayTarget;
        if (!targetId) return;
        const entry = this._viewModel.selectedCommand.replayEntries.find((item) => item.id === targetId);
        if (!entry) return;
        this._cb.onUiClick?.();
        void this._cb.onLaunch?.(entry.launch);
      },
      listenerOptions(this)
    );

    bindRovingGroup(
      this.replayList,
      {
        itemSelector: '[data-campaign-replay-target]',
        orientation: 'vertical',
        activateOnMove: false,
      },
      listenerOptions(this)
    );

    this.btnReset.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this.requestResetConfirmation();
      },
      listenerOptions(this)
    );

    this.btnResetCancel.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this.cancelResetConfirmation();
      },
      listenerOptions(this)
    );

    this.btnResetConfirm.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        void this.confirmCommandReset();
      },
      listenerOptions(this)
    );

    bindRovingGroup(
      this.resetConfirmActions,
      {
        itemSelector: 'button',
        orientation: 'horizontal',
        activateOnMove: false,
      },
      listenerOptions(this)
    );

    this.root.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (e.key === 'Escape' || e.key === 'BrowserBack' || e.key === 'GoBack') {
          e.preventDefault();
          e.stopPropagation();
          this._cb.onUiClick?.();
          this.handleBackAction();
          return;
        }
        if (e.key === 'Backspace') {
          const tag = String((e.target as HTMLElement | null)?.tagName || '').toUpperCase();
          if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
            e.preventDefault();
            e.stopPropagation();
            this._cb.onUiClick?.();
            this.handleBackAction();
          }
        }
      },
      listenerOptions(this)
    );
  }

  private _startGamepadLoop(): void {
    this._stopGamepadLoop();
    if (
      typeof navigator === 'undefined' ||
      typeof navigator.getGamepads !== 'function' ||
      typeof window === 'undefined' ||
      typeof window.requestAnimationFrame !== 'function'
    ) {
      return;
    }
    const tick = () => {
      if (!this.isOpen) {
        this._gamepadRaf = null;
        return;
      }
      const pads = navigator.getGamepads();
      let action: CampaignControllerAction | null = null;
      for (const pad of pads) {
        if (!pad) continue;
        action = mapGamepadStateToCampaignAction(pad);
        if (action) break;
      }
      if (action && action !== this._lastGamepadAction) {
        this.handleControllerInput(action);
      }
      this._lastGamepadAction = action;
      this._gamepadRaf = window.requestAnimationFrame(tick);
    };
    this._gamepadRaf = window.requestAnimationFrame(tick);
  }

  private _stopGamepadLoop(): void {
    if (
      this._gamepadRaf !== null &&
      typeof window !== 'undefined' &&
      typeof window.cancelAnimationFrame === 'function'
    ) {
      window.cancelAnimationFrame(this._gamepadRaf);
    }
    this._gamepadRaf = null;
    this._lastGamepadAction = null;
  }
}
