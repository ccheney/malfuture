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
  CAMPAIGN_CATALOG,
  getCampaignCommand,
  getCampaignHomeVisit,
  getCampaignMission,
} from '../game/campaign/catalog.js';
import type { CampaignProfileParseResult } from '../game/campaign/profileMigrations.js';
import {
  createFreshCampaignProfileStore,
  isCampaignCommandId,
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
import { FACTION_BRIEF_META } from './frontCommanders.js';
import {
  bindRovingGroup,
  focusFirstInteractive,
  isElementDisabled,
  isElementHidden,
  syncRovingTabindex,
} from './frontKeyboard.js';
import { portraitUrl } from './holoPortrait.js';

export type CampaignLaunchMode =
  | 'start_fresh'
  | 'continue_briefing'
  | 'resume_checkpoint'
  | 'resume_interrupted'
  | 'clean_restart_chapter'
  | 'home_visit'
  | 'ending'
  | 'replay_mission'
  | 'replay_home_visit'
  | 'replay_ending';

export interface CampaignLaunchRequest {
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

export interface CampaignManifestSummaryView {
  readonly roadName: string;
  readonly optionLabel: string;
  readonly outcomeSummary: string;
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
  readonly hasInterruptedRun: boolean;
  readonly interruptedObjectiveLabel: string | null;
  readonly primaryAction: CampaignPrimaryActionView;
  readonly availableHomeVisit: CampaignHomeVisitActionView | null;
  readonly replayEntries: readonly CampaignReplayEntryView[];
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
  if (profile.archiveItemIds.length > 0) return true;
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
      launch: makeLaunch({
        commandId: profile.commandId,
        kind: 'ending',
        scenarioId: CAMPAIGN_ENDING_ID,
        chapterIndex: 9,
        difficulty: profile.difficulty,
        mode: 'replay_ending',
        isReplay: true,
        activePlans: resolveHistoricalChapterPlans(profile.commandId, 9),
        restrictedComparedToStanding: false,
      }),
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
    const plans = resolveHistoricalChapterPlans(profile.commandId, 9);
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
        launch: makeLaunch({
          commandId: profile.commandId,
          kind: 'ending',
          scenarioId: CAMPAIGN_ENDING_ID,
          chapterIndex: 9,
          difficulty: profile.difficulty,
          mode: 'ending',
          isReplay: false,
          activePlans: plans,
          restrictedComparedToStanding: false,
        }),
      },
    };
  }

  if (profile.endingCompleted && profile.lastFreightCard) {
    const plans = resolveHistoricalChapterPlans(profile.commandId, 9);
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
        launch: makeLaunch({
          commandId: profile.commandId,
          kind: 'ending',
          scenarioId: CAMPAIGN_ENDING_ID,
          chapterIndex: 9,
          difficulty: profile.difficulty,
          mode: 'replay_ending',
          isReplay: true,
          activePlans: plans,
          restrictedComparedToStanding: false,
        }),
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
    const availableHomeVisit = buildAvailableHomeVisit(profile, catalog);
    const recorded = hasRecordedCommandProgress(profile);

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
      discoveryCount: profile.discoveries.length,
      hasInterruptedRun: profile.activeRun !== null,
      interruptedObjectiveLabel: primary.interruptedObjectiveLabel,
      primaryAction: primary.primaryAction,
      availableHomeVisit,
      replayEntries,
      canReplay: replayEntries.length > 0,
      canReset: recorded,
      manifestSummary:
        profile.endingCompleted && profile.lastFreightCard
          ? {
              roadName: profile.lastFreightCard.roadName,
              optionLabel: profile.lastFreightCard.optionLabel,
              outcomeSummary: profile.lastFreightCard.outcomeSummary,
            }
          : null,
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
  readonly diffGroup: HTMLElement;
  readonly briefingTitle: HTMLElement;
  readonly briefingMeta: HTMLElement;
  readonly homeRow: HTMLElement;
  readonly btnHomeVisit: HTMLButtonElement;
  readonly manifestBox: HTMLElement;
  readonly manifestTitle: HTMLElement;
  readonly manifestDetail: HTMLElement;
  readonly btnPrimary: HTMLButtonElement;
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
    barRight.appendChild(
      makeEl(doc, 'span', 'ch fcmp-count-chip', t('uiFront.campaign.commandsBadge', undefined, '5 COMMANDS'))
    );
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
    const headTags = makeEl(doc, 'div', 'fcmp-head-tags');
    this.detailCallsign = makeEl(doc, 'span', 'fcmp-callsign');
    this.detailStatus = makeEl(doc, 'span', 'ch fcmp-status-chip');
    this.detailDiscoveries = makeEl(doc, 'span', 'ch fcmp-discovery-chip');
    this.detailDiscoveries.hidden = true;
    headTags.append(this.detailCallsign, this.detailStatus, this.detailDiscoveries);

    this.detailName = makeEl(doc, 'h3', 'fcmp-name');
    this.detailBook = makeEl(doc, 'div', 'fcmp-book');
    this.detailPromise = makeEl(doc, 'p', 'fcmp-promise');
    headCopy.append(headTags, this.detailName, this.detailBook, this.detailPromise);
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

    // Current briefing / saved objective card
    const briefingBox = makeEl(doc, 'div', 'fcmp-briefing');
    this.briefingTitle = makeEl(doc, 'div', 'fcmp-briefing-title');
    this.briefingMeta = makeEl(doc, 'div', 'fcmp-briefing-meta');
    briefingBox.append(this.briefingTitle, this.briefingMeta);

    // Optional available Home Visit banner
    this.homeRow = makeEl(doc, 'div', 'fcmp-home-row');
    this.homeRow.hidden = true;
    const homeTag = makeEl(
      doc,
      'span',
      'lb fcmp-home-tag',
      t('uiFront.campaign.availableHomeBadge', undefined, 'HOME VISIT AVAILABLE')
    );
    this.btnHomeVisit = makeEl(doc, 'button', 'bt fcmp-home-btn');
    this.btnHomeVisit.type = 'button';
    this.btnHomeVisit.id = 'btn-campaign-home-visit';
    this.homeRow.append(homeTag, this.btnHomeVisit);

    // Last Lift manifest card (only shown once completed)
    this.manifestBox = makeEl(doc, 'div', 'fcmp-manifest');
    this.manifestBox.hidden = true;
    const manifestHead = makeEl(
      doc,
      'span',
      'lb',
      t('uiFront.campaign.manifestHeading', undefined, 'LAST LIFT MANIFEST')
    );
    this.manifestTitle = makeEl(doc, 'strong', 'fcmp-manifest-title');
    this.manifestDetail = makeEl(doc, 'p', 'fcmp-manifest-detail');
    this.manifestBox.append(manifestHead, this.manifestTitle, this.manifestDetail);

    // Separate Action Zone 1: Start / Continue (+ optional clean chapter restart)
    const primaryActions = makeEl(doc, 'div', 'fcmp-actions-primary');
    this.btnPrimary = makeEl(doc, 'button', 'bt pr fcmp-primary');
    this.btnPrimary.type = 'button';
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
    primaryActions.append(this.btnPrimary, this.btnCleanRestart);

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
      diffRow,
      briefingBox,
      this.homeRow,
      this.manifestBox,
      primaryActions,
      secondaryActions,
      this.replaySection,
      this.resetConfirmBox
    );

    workspace.append(this.commandRail, this.detailPanel);
    body.append(this.noticeBanner, workspace);
    this.root.append(bar, body);
    host.appendChild(this.root);

    this._viewModel = buildCampaignMenuViewModel(this._store, {
      selectedCommandId: this._selectedCommandId,
      catalog: this._catalog,
    });

    this._bindEvents();
    this.render();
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
      if (preferred && isCampaignCommandId(preferred)) {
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
    if (options.selectedCommandId && isCampaignCommandId(options.selectedCommandId)) {
      this._selectedCommandId = options.selectedCommandId;
    }
    this._replayOpen = false;
    this._resetConfirmOpen = false;
    this.root.hidden = false;

    if (!options.skipLoad) {
      await this.refreshFromStorage();
      if (options.selectedCommandId && isCampaignCommandId(options.selectedCommandId)) {
        this._selectedCommandId = options.selectedCommandId;
        this.render();
      }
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
    this._selectedCommandId = commandId;
    if (changed) {
      this._replayOpen = false;
      this._resetConfirmOpen = false;
    }
    this.render();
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
    if (!this._viewModel.preservesIncompatibleSave && !this._storageError && this._storage) {
      await this._storage.saveCampaignProfiles(this._store, { nowIso: this._nowIso() });
    }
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

  /** Layered Back/Escape/Controller-B handler: cancels Reset Confirm -> closes Replay -> closes Desk. */
  handleBackAction(): 'cancelled_reset' | 'closed_replay' | 'closed_desk' {
    if (this._resetConfirmOpen) {
      this.cancelResetConfirmation();
      return 'cancelled_reset';
    }
    if (this._replayOpen) {
      this.toggleReplayDrawer(false);
      return 'closed_replay';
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
        this.btnPrimary.focus?.();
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
      btn.setAttribute('aria-controls', 'campaign-command-detail');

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
    this.commandRail.replaceChildren(...cards);
    syncRovingTabindex(
      this.commandRail,
      '[data-campaign-command]',
      (el) => el.dataset.campaignCommand === sel.commandId
    );

    // 3. Selected command dossier
    this.detailPanel.style.setProperty('--a', sel.accent);
    this.detailPanel.dataset.command = sel.commandId;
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

    // 4. Difficulty selector
    for (const btn of this.diffGroup.querySelectorAll<HTMLButtonElement>('[data-campaign-difficulty]')) {
      const active = btn.dataset.campaignDifficulty === sel.difficulty;
      btn.classList.toggle('on', active);
      btn.setAttribute('aria-checked', String(active));
    }
    syncRovingTabindex(
      this.diffGroup,
      '[data-campaign-difficulty]',
      (el) => el.dataset.campaignDifficulty === sel.difficulty
    );

    // 5. Briefing / Saved objective
    this.briefingTitle.textContent = sel.primaryAction.sublabel;
    this.briefingMeta.textContent = sel.currentBriefingMeta;

    // 6. Optional available Home Visit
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

    // 7. Last Lift manifest card (only when ending completed)
    if (sel.manifestSummary) {
      this.manifestBox.hidden = false;
      this.manifestTitle.textContent = `${sel.manifestSummary.roadName} · ${sel.manifestSummary.optionLabel}`;
      this.manifestDetail.textContent = sel.manifestSummary.outcomeSummary;
    } else {
      this.manifestBox.hidden = true;
    }

    // 8. Primary Start / Continue / Resume Objective (+ optional Clean Restart)
    this.btnPrimary.textContent = sel.primaryAction.label;
    this.btnPrimary.dataset.launchMode = sel.primaryAction.launch.mode;
    this.btnCleanRestart.hidden = !sel.primaryAction.cleanRestartLaunch;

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
    if (!this.replaySection.hidden) {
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

  destroy(): void {
    this._stopGamepadLoop();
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

  private _collectVisibleDetailControls(): HTMLElement[] {
    const candidates: HTMLElement[] = [
      this.btnBack,
      this.btnPrimary,
      this.btnCleanRestart,
      this.btnHomeVisit,
      this.btnReplayToggle,
      this.btnReset,
      ...this.replayList.querySelectorAll<HTMLElement>('[data-campaign-replay-target]'),
    ];
    return candidates.filter((el) => !isElementHidden(el, this.root) && !isElementDisabled(el));
  }

  private _bindEvents(): void {
    this.btnBack.addEventListener('click', () => {
      this._cb.onUiClick?.();
      this.close({ restoreFocus: true });
    });

    this.btnDismissNotice.addEventListener('click', () => {
      this._cb.onUiClick?.();
      this._noticeDismissed = true;
      this.render();
      this.focusSelectedCommandCard();
    });

    this.commandRail.addEventListener('click', (e: Event) => {
      const btn = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-campaign-command]');
      const cid = btn?.dataset?.campaignCommand;
      if (!cid || !isCampaignCommandId(cid)) return;
      this._cb.onUiClick?.();
      this.selectCommand(cid, { focusCard: true });
    });

    this.commandRail.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const btn = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-campaign-command]');
        const cid = btn?.dataset?.campaignCommand;
        if (cid && isCampaignCommandId(cid)) {
          e.preventDefault();
          this._cb.onUiClick?.();
          this.selectCommand(cid);
          this.btnPrimary.focus?.();
        }
      }
    });

    bindRovingGroup(this.commandRail, {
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
    });

    this.diffGroup.addEventListener('click', (e: Event) => {
      const btn = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-campaign-difficulty]');
      const diff = btn?.dataset?.campaignDifficulty as CampaignDifficultyId | undefined;
      if (!diff || !CAMPAIGN_DIFFICULTY_ORDER.includes(diff)) return;
      this._cb.onUiClick?.();
      void this.setDifficulty(diff);
    });

    bindRovingGroup(this.diffGroup, {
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
    });

    this.btnPrimary.addEventListener('click', () => {
      this._cb.onUiClick?.();
      void this._cb.onLaunch?.(this._viewModel.selectedCommand.primaryAction.launch);
    });

    this.btnCleanRestart.addEventListener('click', () => {
      const clean = this._viewModel.selectedCommand.primaryAction.cleanRestartLaunch;
      if (!clean) return;
      this._cb.onUiClick?.();
      void this._cb.onLaunch?.(clean);
    });

    this.btnHomeVisit.addEventListener('click', () => {
      const visit = this._viewModel.selectedCommand.availableHomeVisit;
      if (!visit) return;
      this._cb.onUiClick?.();
      void this._cb.onLaunch?.(visit.launch);
    });

    this.btnReplayToggle.addEventListener('click', () => {
      this._cb.onUiClick?.();
      this.toggleReplayDrawer();
    });

    this.replayList.addEventListener('click', (e: Event) => {
      const btn = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-campaign-replay-target]');
      const targetId = btn?.dataset?.campaignReplayTarget;
      if (!targetId) return;
      const entry = this._viewModel.selectedCommand.replayEntries.find((item) => item.id === targetId);
      if (!entry) return;
      this._cb.onUiClick?.();
      void this._cb.onLaunch?.(entry.launch);
    });

    bindRovingGroup(this.replayList, {
      itemSelector: '[data-campaign-replay-target]',
      orientation: 'vertical',
      activateOnMove: false,
    });

    this.btnReset.addEventListener('click', () => {
      this._cb.onUiClick?.();
      this.requestResetConfirmation();
    });

    this.btnResetCancel.addEventListener('click', () => {
      this._cb.onUiClick?.();
      this.cancelResetConfirmation();
    });

    this.btnResetConfirm.addEventListener('click', () => {
      this._cb.onUiClick?.();
      void this.confirmCommandReset();
    });

    bindRovingGroup(this.resetConfirmActions, {
      itemSelector: 'button',
      orientation: 'horizontal',
      activateOnMove: false,
    });

    this.root.addEventListener('keydown', (e: KeyboardEvent) => {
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
    });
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
