import type { CampaignProfileParseResult } from '../game/campaign/profileMigrations.js';
import type { CampaignCatalog, CampaignCommandId, CampaignDifficultyId } from '../game/campaign/types.js';
import { getLocalizedFactionName } from '../i18n/catalogFormat.js';
import { formatList, t } from '../i18n/format.js';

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

export type CampaignLoadMetaLike = Pick<
  CampaignProfileParseResult,
  'status' | 'diagnostics' | 'interruptedCommands' | 'quarantinedRaw'
>;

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

const DIFFICULTY_KEY_MAP: Readonly<Record<CampaignDifficultyId, { key: string; fallback: string }>> = {
  gentle: { key: 'uiFront.campaign.diffGentle', fallback: 'GENTLE' },
  standard: { key: 'uiFront.campaign.diffStandard', fallback: 'STANDARD' },
  hard: { key: 'uiFront.campaign.diffHard', fallback: 'HARD' },
};

export function formatCampaignDifficultyLabel(diff: CampaignDifficultyId): string {
  const meta = DIFFICULTY_KEY_MAP[diff] ?? DIFFICULTY_KEY_MAP.standard;
  return t(meta.key, undefined, meta.fallback);
}

export function hasBackupRecoveryDiagnostic(loadResult: CampaignLoadMetaLike | null | undefined): boolean {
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
  catalog?: CampaignCatalog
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
    const names = interrupted.map((cid) => getLocalizedFactionName(cid, catalog?.commands[cid].name));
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
