/**
 * Pure deterministic 5-command campaign profile store for MALFUTURE · The Last District.
 *
 * Tracks victories, home choices, discoveries, archive items, viewed broadcasts,
 * one-time side-job favors, active/interrupted runs, and Last Lift freight manifest cards
 * independently for each of the five commands (`ironbloom`, `glassbone`, `chitin`, `aurelia`, `rustborn`).
 *
 * Pure state layer: zero DOM, storage, fs, net, engine, i18n, or wall-clock access.
 */

import { earnedMemento, type Memento } from '../legendRoster.js';
import type { WarMissionHistory, WAR_REVISION } from './deadWeight/history.js';
import { CAMPAIGN_CATALOG, getCampaignCommand, getCampaignHomeVisit, getCampaignMission } from './catalog.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_DIFFICULTY_ORDER,
  CAMPAIGN_ENDING_ID,
  CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS,
  CAMPAIGN_PROFILE_SCHEMA_VERSION,
  buildChapterPlansForMission,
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
  type CampaignHomeVisitRecordState,
  type CampaignMissionId,
  type CampaignMissionIndex,
  type CampaignProfileRecordContract,
  type SurveyGridCoord,
} from './types.js';

export const DEFAULT_PROFILE_TIMESTAMP_ISO = '1970-01-01T00:00:00.000Z';

export type CampaignProfileErrorCode =
  | 'INVALID_COMMAND'
  | 'INVALID_MISSION'
  | 'INVALID_HOME_VISIT'
  | 'COMMAND_MISMATCH'
  | 'MISSION_LOCKED'
  | 'HOME_VISIT_LOCKED'
  | 'HOME_VISIT_NOT_ARCHIVED'
  | 'INVALID_FREIGHT_OPTION'
  | 'ENDING_LOCKED'
  | 'INVALID_CHAPTER_INDEX';

export class CampaignProfileError extends Error {
  readonly code: CampaignProfileErrorCode;

  constructor(code: CampaignProfileErrorCode, message: string) {
    super(message);
    this.name = 'CampaignProfileError';
    this.code = code;
  }
}

export type CampaignDiscoveryKind = 'witnessed' | 'archive' | 'landmark';

export interface CampaignDiscoveryRecord {
  readonly id: string;
  readonly kind: CampaignDiscoveryKind;
  readonly title: string;
  readonly summary: string;
  readonly missionId?: CampaignMissionId;
  readonly homeVisitId?: CampaignHomeVisitId;
  readonly coord?: SurveyGridCoord;
  readonly firstWitnessedAtIso: string;
}

export interface CampaignMissionRecord {
  /** Only present for victories in the new edition. Never inferred from legacy chapter access. */
  readonly war?: WarMissionHistory;
  readonly missionId: CampaignMissionId;
  readonly index: CampaignMissionIndex;
  readonly completed: boolean;
  readonly completions: number;
  readonly firstCompletedAtIso: string | null;
  readonly lastCompletedAtIso: string | null;
  readonly bestDurationSec: number | null;
  readonly bestDifficulty: CampaignDifficultyId | null;
  readonly completedDifficulties: readonly CampaignDifficultyId[];
  readonly lastOutcome: 'victory' | 'defeat' | 'interrupted' | null;
}

export interface CampaignHomeVisitRecord {
  readonly visitId: CampaignHomeVisitId;
  readonly visitIndex: CampaignHomeVisitIndex;
  readonly state: CampaignHomeVisitRecordState;
  readonly archived: boolean;
  readonly archivedFromDecline: boolean;
  readonly archiveEndingHeard: boolean;
  readonly choiceId: string | null;
  readonly choiceSummary: string | null;
  readonly heardChoiceIds: readonly string[];
  readonly resolvedAtIso: string | null;
  readonly lastRevisitedAtIso: string | null;
  readonly revisitCount: number;
}

export interface CampaignFreightManifestCard {
  readonly endingId: CampaignEndingId;
  readonly commandId: CampaignCommandId;
  readonly roadName: string;
  readonly gridCoord: SurveyGridCoord;
  readonly optionId: string;
  readonly optionLabel: string;
  readonly outcomeSummary: string;
  readonly epilogueHook: string;
  readonly streetPhotoId: string;
  readonly callsign?: string;
  readonly dockedAtIso: string;
  readonly recordedAtIso: string;
  readonly heardOptionIds: readonly string[];
  readonly replayCount: number;
}

export type CampaignRunKind = 'mission' | 'home_visit' | 'ending';

export interface CampaignActiveRunMarker {
  readonly warFork?: boolean;
  readonly runId: string;
  readonly kind: CampaignRunKind;
  readonly scenarioId: CampaignMissionId | CampaignHomeVisitId | CampaignEndingId;
  readonly commandId: CampaignCommandId;
  readonly difficulty: CampaignDifficultyId;
  readonly isReplay: boolean;
  readonly chapterIndex: CampaignMissionIndex;
  readonly startedAtIso: string;
  readonly lastHeartbeatAtIso: string;
  readonly attemptNumber: number;
  readonly interrupted: boolean;
  readonly checkpoint?: CampaignCheckpointSnapshot;
  /** Profile-only, checksummed snapshot of the active single-player run. */
  readonly checkpointBundle?: string;
}

export interface CampaignCommandProfileRecord extends CampaignProfileRecordContract {
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
  readonly missionRecords: Readonly<Record<CampaignMissionId, CampaignMissionRecord>>;
  readonly homeVisitRecords: Readonly<Record<CampaignHomeVisitId, CampaignHomeVisitRecord>>;
  readonly discoveries: readonly CampaignDiscoveryRecord[];
  readonly archiveItemIds: readonly string[];
  readonly viewedBroadcastIds: readonly CampaignBroadcastId[];
  readonly endingUnlocked: boolean;
  readonly legendMemento?: Memento;
  readonly endingCompleted: boolean;
  readonly lastFreightCard: CampaignFreightManifestCard | null;
  readonly activeRun: CampaignActiveRunMarker | null;
}

// Shared by all five commands. Cue indices survive changes to the recording's tempo.
export type WorldPrologueProgress = 'complete' | { readonly sceneId: string; readonly cueIndex: number };

export interface CampaignProfileStore {
  /** The storage envelope and the playable edition have independent revisions. */
  readonly campaignRevision?: typeof WAR_REVISION;
  readonly legacyCampaign?: Omit<CampaignProfileStore, 'campaignRevision' | 'legacyCampaign'>;
  readonly worldPrologue: WorldPrologueProgress | null;
  readonly schemaVersion: typeof CAMPAIGN_PROFILE_SCHEMA_VERSION;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
  readonly revision: number;
  readonly lastPlayedCommandId: CampaignCommandId | null;
  readonly commands: Readonly<Record<CampaignCommandId, CampaignCommandProfileRecord>>;
}

export interface CampaignPlanGrantDelta extends Pick<
  CampaignChapterPlans,
  'buildings' | 'units' | 'research' | 'doctrines' | 'directives' | 'powers'
> {
  readonly maxYardTierChanged: boolean;
  readonly previousMaxYardTier: 0 | 1 | 2 | 3 | 4;
  readonly nextMaxYardTier: 0 | 1 | 2 | 3 | 4;
  readonly specialRules: readonly string[];
}

export interface CampaignCommandProfileSummary {
  readonly commandId: CampaignCommandId;
  readonly name: string;
  readonly completedMissions: number;
  readonly totalMissions: number;
  readonly highestUnlockedChapter: CampaignMissionIndex;
  readonly completedHomeVisits: number;
  readonly declinedHomeVisits: number;
  readonly discoveryCount: number;
  readonly endingCompleted: boolean;
  readonly chosenLiftOptionId: string | null;
  readonly hasInterruptedRun: boolean;
}

export interface CampaignMissionVictoryGrantSummary {
  readonly commandId: CampaignCommandId;
  readonly missionId: CampaignMissionId;
  readonly wasAlreadyCompleted: boolean;
  readonly newlyUnlockedMissionId: CampaignMissionId | null;
  readonly newlyUnlockedHomeVisitId: CampaignHomeVisitId | null;
  readonly newlyUnlockedEnding: boolean;
  readonly newlyGrantedPlans: CampaignPlanGrantDelta;
  readonly newlyPaidSideJobRewardIds: readonly string[];
  readonly blockedDuplicateSideJobRewardIds: readonly string[];
  readonly newlyRecordedDiscoveryIds: readonly string[];
  readonly newlyRecordedArchiveItemIds: readonly string[];
}

export interface CampaignPlaySessionRoster {
  readonly commandId: CampaignCommandId;
  readonly scenarioId: CampaignMissionId | CampaignHomeVisitId;
  readonly kind: 'mission' | 'home_visit';
  readonly isReplay: boolean;
  readonly chapterIndex: CampaignMissionIndex;
  readonly activePlans: CampaignChapterPlans;
  readonly standingEarnedPlans: CampaignChapterPlans;
  readonly restrictedComparedToStanding: boolean;
}

export interface RecordMissionVictoryInput {
  readonly missionId: CampaignMissionId;
  readonly commandId?: CampaignCommandId;
  readonly difficulty?: CampaignDifficultyId;
  readonly durationSec?: number;
  readonly paidSideJobRewardIds?: readonly string[];
  readonly discoveries?: readonly Omit<CampaignDiscoveryRecord, 'firstWitnessedAtIso'>[];
  readonly archiveItemIds?: readonly string[];
  readonly storyFlags?: Readonly<Record<string, boolean | string | number>>;
  readonly viewedBroadcastIds?: readonly CampaignBroadcastId[];
  readonly timestampIso?: string;
  readonly allowOutOfOrder?: boolean;
}

export interface RecordMissionVictoryResult {
  readonly store: CampaignProfileStore;
  readonly profile: CampaignCommandProfileRecord;
  readonly grants: CampaignMissionVictoryGrantSummary;
}

export interface StartCampaignRunInput {
  readonly warFork?: boolean;
  readonly commandId: CampaignCommandId;
  readonly kind: CampaignRunKind;
  readonly scenarioId: CampaignMissionId | CampaignHomeVisitId | CampaignEndingId;
  readonly runId: string;
  readonly difficulty?: CampaignDifficultyId;
  readonly attemptNumber?: number;
  readonly checkpoint?: CampaignCheckpointSnapshot;
  readonly timestampIso?: string;
}

export interface StartCampaignRunResult {
  readonly store: CampaignProfileStore;
  readonly profile: CampaignCommandProfileRecord;
  readonly activeRun: CampaignActiveRunMarker;
  readonly activePlans: CampaignChapterPlans;
}

export interface RecordHomeVisitChoiceInput {
  readonly visitId: CampaignHomeVisitId;
  readonly commandId?: CampaignCommandId;
  readonly choiceId: string;
  readonly choiceSummary?: string;
  readonly storyFlags?: Readonly<Record<string, boolean | string | number>>;
  readonly discoveries?: readonly Omit<CampaignDiscoveryRecord, 'firstWitnessedAtIso'>[];
  readonly archiveItemIds?: readonly string[];
  readonly updateChoiceOnReplay?: boolean;
  readonly timestampIso?: string;
}

export interface RecordHomeVisitResult {
  readonly store: CampaignProfileStore;
  readonly profile: CampaignCommandProfileRecord;
  readonly visitRecord: CampaignHomeVisitRecord;
  readonly isReplay: boolean;
  readonly historicalChapterIndex: CampaignMissionIndex;
  readonly historicalPlans: CampaignChapterPlans;
}

export interface DeclineHomeVisitInput {
  readonly visitId: CampaignHomeVisitId;
  readonly commandId?: CampaignCommandId;
  readonly timestampIso?: string;
}

export interface RevisitHomeVisitInput {
  readonly visitId: CampaignHomeVisitId;
  readonly commandId?: CampaignCommandId;
  readonly heardChoiceId?: string;
  readonly discoveries?: readonly Omit<CampaignDiscoveryRecord, 'firstWitnessedAtIso'>[];
  readonly archiveItemIds?: readonly string[];
  readonly timestampIso?: string;
}

export interface RecordLastFreightCardInput {
  readonly commandId: CampaignCommandId;
  readonly optionId: string;
  readonly callsign?: string;
  readonly streetPhotoId?: string;
  readonly dockedAtIso?: string;
  readonly timestampIso?: string;
  readonly isReplay?: boolean;
  readonly overwriteExisting?: boolean;
  readonly allowBeforeMissionNine?: boolean;
}

export interface RecordLastFreightCardResult {
  readonly store: CampaignProfileStore;
  readonly profile: CampaignCommandProfileRecord;
  readonly card: CampaignFreightManifestCard;
  readonly wasReplay: boolean;
  readonly preservedOriginalChoice: boolean;
}

const COMMAND_SET = new Set<string>(CAMPAIGN_COMMAND_ORDER);
const DIFFICULTY_RANK: Readonly<Record<CampaignDifficultyId, number>> = {
  gentle: 1,
  standard: 2,
  hard: 3,
};

export function isCampaignCommandId(value: unknown): value is CampaignCommandId {
  return typeof value === 'string' && COMMAND_SET.has(value);
}

export function isCampaignDifficultyId(value: unknown): value is CampaignDifficultyId {
  return typeof value === 'string' && (CAMPAIGN_DIFFICULTY_ORDER as readonly string[]).includes(value);
}

export function isCampaignMissionIndex(value: unknown): value is CampaignMissionIndex {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 9;
}

export function normalizeIsoTimestamp(raw: unknown, fallback = DEFAULT_PROFILE_TIMESTAMP_ISO): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback;
}

export function dedupeStrings<T extends string>(items: readonly T[]): readonly T[] {
  const seen = new Set<T>();
  const out: T[] = [];
  for (const item of items) {
    if (!item || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

export function listCommandMissionIds(commandId: CampaignCommandId): readonly CampaignMissionId[] {
  const ids: CampaignMissionId[] = [];
  for (let i = 1; i <= 9; i++) {
    ids.push(makeMissionId(commandId, i as CampaignMissionIndex));
  }
  return ids;
}

export function listCommandHomeVisitIds(commandId: CampaignCommandId): readonly CampaignHomeVisitId[] {
  return [
    `${commandId}-visit-1` as CampaignHomeVisitId,
    `${commandId}-visit-2` as CampaignHomeVisitId,
    `${commandId}-visit-3` as CampaignHomeVisitId,
  ];
}

export function parseMissionIndexFromId(commandId: CampaignCommandId, missionId: string): CampaignMissionIndex | null {
  const prefix = `${commandId}-0`;
  if (!missionId.startsWith(prefix) || missionId.length !== prefix.length + 1) return null;
  const digit = Number(missionId.slice(prefix.length));
  return isCampaignMissionIndex(digit) ? digit : null;
}

export function sortCommandMissionIds(
  commandId: CampaignCommandId,
  missionIds: readonly CampaignMissionId[]
): readonly CampaignMissionId[] {
  const unique = new Set<CampaignMissionId>();
  for (const id of missionIds) {
    if (parseMissionIndexFromId(commandId, id) !== null) unique.add(id);
  }
  return listCommandMissionIds(commandId).filter((id) => unique.has(id));
}

export function resolveHighestUnlockedChapterIndex(
  commandId: CampaignCommandId,
  unlockedMissionIds: readonly CampaignMissionId[]
): CampaignMissionIndex {
  let highest: CampaignMissionIndex = 1;
  for (const id of unlockedMissionIds) {
    const idx = parseMissionIndexFromId(commandId, id);
    if (idx !== null && idx > highest) highest = idx;
  }
  return highest;
}

/**
 * Resolves the historical standing plans for a specific chapter of a command.
 * Replaying an earlier chapter always restores that chapter's exact limits.
 */
export function resolveHistoricalChapterPlans(
  commandId: CampaignCommandId,
  chapterIndex: CampaignMissionIndex
): CampaignChapterPlans {
  if (!isCampaignCommandId(commandId)) {
    throw new CampaignProfileError('INVALID_COMMAND', `Unknown campaign command "${String(commandId)}".`);
  }
  if (!isCampaignMissionIndex(chapterIndex)) {
    throw new CampaignProfileError(
      'INVALID_CHAPTER_INDEX',
      `Invalid campaign chapter index ${String(chapterIndex)} (expected 1..9).`
    );
  }
  return buildChapterPlansForMission(commandId, chapterIndex);
}

export function resolveMissionHistoricalPlans(
  missionId: CampaignMissionId,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): CampaignChapterPlans {
  const mission = getCampaignMission(missionId, catalog);
  if (!mission) {
    throw new CampaignProfileError('INVALID_MISSION', `Unknown campaign mission "${String(missionId)}".`);
  }
  return resolveHistoricalChapterPlans(mission.commandId, mission.index);
}

export function resolveHomeVisitHistoricalChapterIndex(
  visitId: CampaignHomeVisitId,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): { readonly commandId: CampaignCommandId; readonly chapterIndex: CampaignMissionIndex } {
  const visit = getCampaignHomeVisit(visitId, catalog);
  if (!visit) {
    throw new CampaignProfileError('INVALID_HOME_VISIT', `Unknown campaign home visit "${String(visitId)}".`);
  }
  const unlockMission = getCampaignMission(visit.unlockedAfterMissionId, catalog);
  const chapterIndex =
    unlockMission?.index ?? CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS[visit.visitIndex - 1] ?? (1 as CampaignMissionIndex);
  return { commandId: visit.commandId, chapterIndex };
}

export function resolveHomeVisitHistoricalPlans(
  visitId: CampaignHomeVisitId,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): {
  readonly commandId: CampaignCommandId;
  readonly chapterIndex: CampaignMissionIndex;
  readonly plans: CampaignChapterPlans;
} {
  const { commandId, chapterIndex } = resolveHomeVisitHistoricalChapterIndex(visitId, catalog);
  return {
    commandId,
    chapterIndex,
    plans: resolveHistoricalChapterPlans(commandId, chapterIndex),
  };
}

function diffStrings(next: readonly string[], prev: readonly string[]): readonly string[] {
  const prevSet = new Set(prev);
  return next.filter((id) => !prevSet.has(id));
}

export function computePlanGrantDelta(
  previous: CampaignChapterPlans,
  next: CampaignChapterPlans
): CampaignPlanGrantDelta {
  return {
    maxYardTierChanged: next.maxYardTier > previous.maxYardTier,
    previousMaxYardTier: previous.maxYardTier,
    nextMaxYardTier: next.maxYardTier,
    buildings: diffStrings(next.buildings, previous.buildings),
    units: diffStrings(next.units, previous.units),
    research: diffStrings(next.research, previous.research),
    doctrines: diffStrings(next.doctrines, previous.doctrines),
    directives: diffStrings(next.directives, previous.directives),
    powers: diffStrings(next.powers, previous.powers),
    specialRules: diffStrings(next.specialRules ?? [], previous.specialRules ?? []),
  };
}

export function isPlanGrantDeltaEmpty(delta: CampaignPlanGrantDelta): boolean {
  return (
    !delta.maxYardTierChanged &&
    delta.buildings.length === 0 &&
    delta.units.length === 0 &&
    delta.research.length === 0 &&
    delta.doctrines.length === 0 &&
    delta.directives.length === 0 &&
    delta.powers.length === 0 &&
    delta.specialRules.length === 0
  );
}

/**
 * Resolves the active roster limits for playing or replaying a mission or home visit.
 * Replays strictly restore that chapter's historical limits while leaving `standingEarnedPlans` untouched.
 */
export function resolvePlaySessionPlans(
  profile: CampaignCommandProfileRecord,
  target:
    | { readonly kind: 'mission'; readonly missionId: CampaignMissionId }
    | { readonly kind: 'home_visit'; readonly visitId: CampaignHomeVisitId },
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): CampaignPlaySessionRoster {
  if (target.kind === 'mission') {
    const mission = getCampaignMission(target.missionId, catalog);
    if (!mission) {
      throw new CampaignProfileError('INVALID_MISSION', `Unknown campaign mission "${String(target.missionId)}".`);
    }
    if (mission.commandId !== profile.commandId) {
      throw new CampaignProfileError(
        'COMMAND_MISMATCH',
        `Mission "${mission.id}" belongs to "${mission.commandId}", not "${profile.commandId}".`
      );
    }
    const activePlans = resolveHistoricalChapterPlans(profile.commandId, mission.index);
    const highestUnlocked = resolveHighestUnlockedChapterIndex(profile.commandId, profile.unlockedMissionIds);
    return {
      commandId: profile.commandId,
      scenarioId: mission.id,
      kind: 'mission',
      isReplay: profile.completedMissionIds.includes(mission.id),
      chapterIndex: mission.index,
      activePlans,
      standingEarnedPlans: profile.earnedPlans,
      restrictedComparedToStanding: mission.index < highestUnlocked,
    };
  }

  const { commandId, chapterIndex, plans: activePlans } = resolveHomeVisitHistoricalPlans(target.visitId, catalog);
  if (commandId !== profile.commandId) {
    throw new CampaignProfileError(
      'COMMAND_MISMATCH',
      `Home visit "${target.visitId}" belongs to "${commandId}", not "${profile.commandId}".`
    );
  }
  const visitState = profile.homeVisitStates[target.visitId];
  const highestUnlocked = resolveHighestUnlockedChapterIndex(profile.commandId, profile.unlockedMissionIds);
  return {
    commandId: profile.commandId,
    scenarioId: target.visitId,
    kind: 'home_visit',
    isReplay: visitState === 'completed' || visitState === 'declined',
    chapterIndex,
    activePlans,
    standingEarnedPlans: profile.earnedPlans,
    restrictedComparedToStanding: chapterIndex < highestUnlocked,
  };
}

export function createFreshCommandProfile(
  commandId: CampaignCommandId,
  timestampIso = DEFAULT_PROFILE_TIMESTAMP_ISO
): CampaignCommandProfileRecord {
  if (!isCampaignCommandId(commandId)) {
    throw new CampaignProfileError('INVALID_COMMAND', `Unknown campaign command "${String(commandId)}".`);
  }
  const ts = normalizeIsoTimestamp(timestampIso);
  const firstMissionId = makeMissionId(commandId, 1);

  const missionRecords: Record<string, CampaignMissionRecord> = {};
  for (let i = 1; i <= 9; i++) {
    const idx = i as CampaignMissionIndex;
    const mid = makeMissionId(commandId, idx);
    missionRecords[mid] = {
      missionId: mid,
      index: idx,
      completed: false,
      completions: 0,
      firstCompletedAtIso: null,
      lastCompletedAtIso: null,
      bestDurationSec: null,
      bestDifficulty: null,
      completedDifficulties: [],
      lastOutcome: null,
    };
  }

  const homeVisitStates: Record<string, CampaignHomeVisitRecordState> = {};
  const homeVisitRecords: Record<string, CampaignHomeVisitRecord> = {};
  for (const visitId of listCommandHomeVisitIds(commandId)) {
    const visitIndex = Number(visitId.slice(-1)) as CampaignHomeVisitIndex;
    homeVisitStates[visitId] = 'locked';
    homeVisitRecords[visitId] = {
      visitId,
      visitIndex,
      state: 'locked',
      archived: false,
      archivedFromDecline: false,
      archiveEndingHeard: false,
      choiceId: null,
      choiceSummary: null,
      heardChoiceIds: [],
      resolvedAtIso: null,
      lastRevisitedAtIso: null,
      revisitCount: 0,
    };
  }

  return {
    schemaVersion: CAMPAIGN_PROFILE_SCHEMA_VERSION,
    commandId,
    difficulty: 'standard',
    unlockedMissionIds: [firstMissionId],
    completedMissionIds: [],
    homeVisitStates: homeVisitStates as Readonly<Record<CampaignHomeVisitId, CampaignHomeVisitRecordState>>,
    earnedPlans: buildChapterPlansForMission(commandId, 1),
    localStoryFlags: {},
    paidSideJobRewardIds: [],
    chosenLiftOptionId: null,
    isolatedFromOtherCommands: true,
    createdAtIso: ts,
    updatedAtIso: ts,
    missionRecords: missionRecords as Readonly<Record<CampaignMissionId, CampaignMissionRecord>>,
    homeVisitRecords: homeVisitRecords as Readonly<Record<CampaignHomeVisitId, CampaignHomeVisitRecord>>,
    discoveries: [],
    archiveItemIds: [],
    viewedBroadcastIds: [],
    endingUnlocked: false,
    endingCompleted: false,
    lastFreightCard: null,
    activeRun: null,
  };
}

export function createFreshCampaignProfileStore(timestampIso = DEFAULT_PROFILE_TIMESTAMP_ISO): CampaignProfileStore {
  const ts = normalizeIsoTimestamp(timestampIso);
  const commands = {} as Record<CampaignCommandId, CampaignCommandProfileRecord>;
  for (const commandId of CAMPAIGN_COMMAND_ORDER) {
    commands[commandId] = createFreshCommandProfile(commandId, ts);
  }
  return {
    schemaVersion: CAMPAIGN_PROFILE_SCHEMA_VERSION,
    createdAtIso: ts,
    updatedAtIso: ts,
    revision: 0,
    worldPrologue: null,
    lastPlayedCommandId: null,
    commands,
  };
}

export function recordWorldPrologue(
  store: CampaignProfileStore,
  progress: WorldPrologueProgress,
  timestampIso: string
): CampaignProfileStore {
  const previous = store.worldPrologue;
  if (
    previous === progress ||
    (previous &&
      previous !== 'complete' &&
      progress !== 'complete' &&
      previous.sceneId === progress.sceneId &&
      previous.cueIndex === progress.cueIndex)
  )
    return store;
  return {
    ...store,
    worldPrologue: progress,
    updatedAtIso: normalizeIsoTimestamp(timestampIso, store.updatedAtIso),
    revision: store.revision + 1,
  };
}

function withUpdatedCommand(
  store: CampaignProfileStore,
  commandId: CampaignCommandId,
  nextProfile: CampaignCommandProfileRecord,
  timestampIso: string,
  setLastPlayed = true
): CampaignProfileStore {
  return {
    ...store,
    updatedAtIso: timestampIso,
    revision: store.revision + 1,
    lastPlayedCommandId: setLastPlayed ? commandId : store.lastPlayedCommandId,
    commands: {
      ...store.commands,
      [commandId]: nextProfile,
    },
  };
}

function mergeDiscoveries(
  existing: readonly CampaignDiscoveryRecord[],
  incoming: readonly Omit<CampaignDiscoveryRecord, 'firstWitnessedAtIso'>[] | undefined,
  timestampIso: string
): { readonly records: readonly CampaignDiscoveryRecord[]; readonly addedIds: readonly string[] } {
  if (!incoming || incoming.length === 0) {
    return { records: existing, addedIds: [] };
  }
  const seen = new Set(existing.map((d) => d.id));
  const out = [...existing];
  const addedIds: string[] = [];
  for (const item of incoming) {
    const cleanId = item.id.trim();
    if (!cleanId || seen.has(cleanId)) continue;
    seen.add(cleanId);
    addedIds.push(cleanId);
    out.push({
      id: cleanId,
      kind: item.kind,
      title: item.title,
      summary: item.summary,
      ...(item.missionId ? { missionId: item.missionId } : {}),
      ...(item.homeVisitId ? { homeVisitId: item.homeVisitId } : {}),
      ...(item.coord ? { coord: item.coord } : {}),
      firstWitnessedAtIso: timestampIso,
    });
  }
  return { records: out, addedIds };
}

function mergeArchiveItems(
  existing: readonly string[],
  incoming: readonly string[] | undefined
): { readonly items: readonly string[]; readonly addedIds: readonly string[] } {
  if (!incoming || incoming.length === 0) {
    return { items: existing, addedIds: [] };
  }
  const seen = new Set(existing);
  const out = [...existing];
  const addedIds: string[] = [];
  for (const raw of incoming) {
    const id = raw.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    addedIds.push(id);
    out.push(id);
  }
  return { items: out, addedIds };
}

function mergeStoryFlags(
  existing: Readonly<Record<string, boolean | string | number>>,
  incoming: Readonly<Record<string, boolean | string | number>> | undefined,
  preserveExistingKeys: boolean
): Readonly<Record<string, boolean | string | number>> {
  if (!incoming) return existing;
  const entries = Object.entries(incoming);
  if (entries.length === 0) return existing;
  const next: Record<string, boolean | string | number> = { ...existing };
  for (const [key, value] of entries) {
    const cleanKey = key.trim();
    if (!cleanKey) continue;
    if (preserveExistingKeys && Object.prototype.hasOwnProperty.call(next, cleanKey)) continue;
    next[cleanKey] = value;
  }
  return next;
}

function pickHigherDifficulty(prev: CampaignDifficultyId | null, next: CampaignDifficultyId): CampaignDifficultyId {
  if (!prev) return next;
  return DIFFICULTY_RANK[next] >= DIFFICULTY_RANK[prev] ? next : prev;
}

function mergePaidRewards(
  existing: readonly string[],
  incoming: readonly string[] | undefined
): {
  readonly paidIds: readonly string[];
  readonly newlyPaid: readonly string[];
  readonly blockedDuplicates: readonly string[];
} {
  if (!incoming || incoming.length === 0) {
    return { paidIds: existing, newlyPaid: [], blockedDuplicates: [] };
  }
  const seen = new Set(existing);
  const out = [...existing];
  const newlyPaid: string[] = [];
  const blockedDuplicates: string[] = [];
  for (const raw of incoming) {
    const id = raw.trim();
    if (!id) continue;
    if (seen.has(id)) {
      if (!blockedDuplicates.includes(id)) blockedDuplicates.push(id);
      continue;
    }
    seen.add(id);
    out.push(id);
    newlyPaid.push(id);
  }
  return { paidIds: out, newlyPaid, blockedDuplicates };
}

export function setCommandDifficulty(
  store: CampaignProfileStore,
  commandId: CampaignCommandId,
  difficulty: CampaignDifficultyId,
  timestampIso = DEFAULT_PROFILE_TIMESTAMP_ISO
): CampaignProfileStore {
  if (!isCampaignCommandId(commandId)) {
    throw new CampaignProfileError('INVALID_COMMAND', `Unknown campaign command "${String(commandId)}".`);
  }
  const ts = normalizeIsoTimestamp(timestampIso, store.updatedAtIso);
  const prev = store.commands[commandId];
  if (prev.difficulty === difficulty) return store;
  return withUpdatedCommand(
    store,
    commandId,
    {
      ...prev,
      difficulty,
      updatedAtIso: ts,
    },
    ts,
    false
  );
}

/**
 * Starts an active mission, home visit, or ending run and records its resume/interrupt marker.
 * Replaying an earlier chapter returns that chapter's historical roster limits without mutating standing plans.
 */
export function startCampaignRun(
  store: CampaignProfileStore,
  input: StartCampaignRunInput,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): StartCampaignRunResult {
  if (!isCampaignCommandId(input.commandId)) {
    throw new CampaignProfileError('INVALID_COMMAND', `Unknown campaign command "${String(input.commandId)}".`);
  }
  const ts = normalizeIsoTimestamp(input.timestampIso, store.updatedAtIso);
  const profile = store.commands[input.commandId];
  const difficulty = input.difficulty ?? profile.difficulty;

  let chapterIndex: CampaignMissionIndex;
  let isReplay: boolean;
  let activePlans: CampaignChapterPlans;

  if (input.kind === 'mission') {
    const mission = getCampaignMission(input.scenarioId, catalog);
    if (!mission) {
      throw new CampaignProfileError('INVALID_MISSION', `Unknown campaign mission "${String(input.scenarioId)}".`);
    }
    if (mission.commandId !== input.commandId) {
      throw new CampaignProfileError(
        'COMMAND_MISMATCH',
        `Mission "${mission.id}" belongs to "${mission.commandId}", not "${input.commandId}".`
      );
    }
    if (!profile.unlockedMissionIds.includes(mission.id)) {
      throw new CampaignProfileError('MISSION_LOCKED', `Mission "${mission.id}" is locked for "${input.commandId}".`);
    }
    chapterIndex = mission.index;
    isReplay = profile.completedMissionIds.includes(mission.id);
    activePlans = resolveHistoricalChapterPlans(input.commandId, chapterIndex);
  } else if (input.kind === 'home_visit') {
    const visit = getCampaignHomeVisit(input.scenarioId, catalog);
    if (!visit) {
      throw new CampaignProfileError(
        'INVALID_HOME_VISIT',
        `Unknown campaign home visit "${String(input.scenarioId)}".`
      );
    }
    if (visit.commandId !== input.commandId) {
      throw new CampaignProfileError(
        'COMMAND_MISMATCH',
        `Home visit "${visit.id}" belongs to "${visit.commandId}", not "${input.commandId}".`
      );
    }
    const visitState = profile.homeVisitStates[visit.id];
    if (visitState === 'locked') {
      throw new CampaignProfileError(
        'HOME_VISIT_LOCKED',
        `Home visit "${visit.id}" is locked for "${input.commandId}".`
      );
    }
    const resolved = resolveHomeVisitHistoricalPlans(visit.id, catalog);
    chapterIndex = resolved.chapterIndex;
    isReplay = visitState === 'completed' || visitState === 'declined';
    activePlans = resolved.plans;
  } else {
    if (input.scenarioId !== CAMPAIGN_ENDING_ID) {
      throw new CampaignProfileError('INVALID_MISSION', `Unknown campaign ending "${String(input.scenarioId)}".`);
    }
    if (!profile.endingUnlocked) {
      throw new CampaignProfileError('ENDING_LOCKED', `Ending is locked for "${input.commandId}" until mission 09.`);
    }
    chapterIndex = 9;
    isReplay = profile.endingCompleted;
    activePlans = resolveHistoricalChapterPlans(input.commandId, 9);
  }

  const activeRun: CampaignActiveRunMarker = {
    ...(input.warFork ? { warFork: true } : {}),
    runId: input.runId.trim() || `${input.scenarioId}:run`,
    kind: input.kind,
    scenarioId: input.scenarioId,
    commandId: input.commandId,
    difficulty,
    isReplay,
    chapterIndex,
    startedAtIso: ts,
    lastHeartbeatAtIso: ts,
    attemptNumber: Math.max(1, Math.floor(input.attemptNumber ?? 1)),
    interrupted: false,
    ...(input.checkpoint ? { checkpoint: input.checkpoint } : {}),
  };

  const nextProfile: CampaignCommandProfileRecord = {
    ...profile,
    updatedAtIso: ts,
    activeRun,
    ...(input.checkpoint ? { activeCheckpoint: input.checkpoint } : { activeCheckpoint: undefined }),
  };

  const nextStore = withUpdatedCommand(store, input.commandId, nextProfile, ts, true);
  return {
    store: nextStore,
    profile: nextProfile,
    activeRun,
    activePlans,
  };
}

export function updateActiveRunCheckpoint(
  store: CampaignProfileStore,
  commandId: CampaignCommandId,
  checkpoint: CampaignCheckpointSnapshot,
  timestampIso = DEFAULT_PROFILE_TIMESTAMP_ISO,
  checkpointBundle?: string
): CampaignProfileStore {
  if (!isCampaignCommandId(commandId)) {
    throw new CampaignProfileError('INVALID_COMMAND', `Unknown campaign command "${String(commandId)}".`);
  }
  const profile = store.commands[commandId];
  if (!profile.activeRun || profile.activeRun.scenarioId !== checkpoint.scenarioId) return store;
  const ts = normalizeIsoTimestamp(timestampIso, store.updatedAtIso);
  const nextRun: CampaignActiveRunMarker = {
    ...profile.activeRun,
    lastHeartbeatAtIso: ts,
    checkpoint,
    checkpointBundle,
  };
  const nextProfile: CampaignCommandProfileRecord = {
    ...profile,
    updatedAtIso: ts,
    activeRun: nextRun,
    activeCheckpoint: checkpoint,
  };
  return withUpdatedCommand(store, commandId, nextProfile, ts, true);
}

/**
 * Marks any unfinished `activeRun` across the 5 commands as interrupted (e.g. after crash/reload),
 * preserving all committed victories, choices, discoveries, and freight cards untouched.
 */
export function markActiveRunsInterrupted(store: CampaignProfileStore): {
  readonly store: CampaignProfileStore;
  readonly interruptedCommands: readonly CampaignCommandId[];
} {
  const interruptedCommands: CampaignCommandId[] = [];
  let changed = false;
  const nextCommands: Record<CampaignCommandId, CampaignCommandProfileRecord> = { ...store.commands };

  for (const commandId of CAMPAIGN_COMMAND_ORDER) {
    const profile = store.commands[commandId];
    if (!profile.activeRun) continue;
    interruptedCommands.push(commandId);
    if (!profile.activeRun.interrupted) {
      changed = true;
      const run = profile.activeRun;
      const nextMissionRecords =
        run.kind === 'mission' && profile.missionRecords[run.scenarioId as CampaignMissionId]
          ? {
              ...profile.missionRecords,
              [run.scenarioId]: {
                ...profile.missionRecords[run.scenarioId as CampaignMissionId],
                lastOutcome: profile.missionRecords[run.scenarioId as CampaignMissionId].completed
                  ? profile.missionRecords[run.scenarioId as CampaignMissionId].lastOutcome
                  : ('interrupted' as const),
              },
            }
          : profile.missionRecords;
      nextCommands[commandId] = {
        ...profile,
        missionRecords: nextMissionRecords,
        activeRun: {
          ...run,
          interrupted: true,
        },
      };
    }
  }

  return {
    store: changed ? { ...store, commands: nextCommands } : store,
    interruptedCommands,
  };
}

export function clearActiveRun(
  store: CampaignProfileStore,
  commandId: CampaignCommandId,
  timestampIso = DEFAULT_PROFILE_TIMESTAMP_ISO
): CampaignProfileStore {
  if (!isCampaignCommandId(commandId)) {
    throw new CampaignProfileError('INVALID_COMMAND', `Unknown campaign command "${String(commandId)}".`);
  }
  const profile = store.commands[commandId];
  if (!profile.activeRun && !profile.activeCheckpoint) return store;
  const ts = normalizeIsoTimestamp(timestampIso, store.updatedAtIso);
  const nextProfile: CampaignCommandProfileRecord = {
    ...profile,
    updatedAtIso: ts,
    activeRun: null,
    activeCheckpoint: undefined,
  };
  return withUpdatedCommand(store, commandId, nextProfile, ts, false);
}

/**
 * Records a mission victory idempotently for one command.
 *
 * - Completing a mission twice NEVER double-grants plans, mission unlocks, home visit unlocks,
 *   ending unlocks, discoveries, archive items, or one-time side-job rewards.
 * - Completing an earlier mission on replay NEVER truncates later missions, later home choices,
 *   later discoveries, or freight cards, and NEVER downgrades standing earned plans.
 */
export function recordMissionVictory(
  store: CampaignProfileStore,
  input: RecordMissionVictoryInput,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): RecordMissionVictoryResult {
  const mission = getCampaignMission(input.missionId, catalog);
  if (!mission) {
    throw new CampaignProfileError('INVALID_MISSION', `Unknown campaign mission "${String(input.missionId)}".`);
  }
  const commandId = mission.commandId;
  if (input.commandId && input.commandId !== commandId) {
    throw new CampaignProfileError(
      'COMMAND_MISMATCH',
      `Mission "${mission.id}" belongs to "${commandId}", not "${input.commandId}".`
    );
  }

  const profile = store.commands[commandId];
  if (!input.allowOutOfOrder && !profile.unlockedMissionIds.includes(mission.id)) {
    throw new CampaignProfileError('MISSION_LOCKED', `Mission "${mission.id}" is locked for "${commandId}".`);
  }

  const ts = normalizeIsoTimestamp(input.timestampIso, store.updatedAtIso);
  const difficulty = input.difficulty ?? profile.difficulty;
  const wasAlreadyCompleted = profile.completedMissionIds.includes(mission.id);
  const durationSec =
    typeof input.durationSec === 'number' && Number.isFinite(input.durationSec) && input.durationSec >= 0
      ? Math.round(input.durationSec * 10) / 10
      : null;

  const prevMissionRec = profile.missionRecords[mission.id];
  const nextBestDuration =
    durationSec === null
      ? prevMissionRec.bestDurationSec
      : prevMissionRec.bestDurationSec === null
        ? durationSec
        : Math.min(prevMissionRec.bestDurationSec, durationSec);

  const nextMissionRecord: CampaignMissionRecord = {
    ...prevMissionRec,
    completed: true,
    completions: prevMissionRec.completions + 1,
    firstCompletedAtIso: prevMissionRec.firstCompletedAtIso ?? ts,
    lastCompletedAtIso: ts,
    bestDurationSec: nextBestDuration,
    bestDifficulty: pickHigherDifficulty(prevMissionRec.bestDifficulty, difficulty),
    completedDifficulties: dedupeStrings([...prevMissionRec.completedDifficulties, difficulty]),
    lastOutcome: 'victory',
  };

  const nextCompletedIds = sortCommandMissionIds(commandId, [...profile.completedMissionIds, mission.id]);

  // Unlock next mission (only once, never duplicates or removes later unlocked missions)
  let newlyUnlockedMissionId: CampaignMissionId | null = null;
  const unlockedList: CampaignMissionId[] = [...profile.unlockedMissionIds];
  if (!unlockedList.includes(mission.id)) unlockedList.push(mission.id);
  if (mission.index < 9) {
    const nextMid = makeMissionId(commandId, (mission.index + 1) as CampaignMissionIndex);
    if (!unlockedList.includes(nextMid)) {
      unlockedList.push(nextMid);
      newlyUnlockedMissionId = nextMid;
    }
  }
  const nextUnlockedIds = sortCommandMissionIds(commandId, unlockedList);

  // Unlock associated home visit (missions 1, 4, 7) ONLY if currently locked (never resets completed/declined)
  let newlyUnlockedHomeVisitId: CampaignHomeVisitId | null = null;
  const nextVisitStates: Record<string, CampaignHomeVisitRecordState> = { ...profile.homeVisitStates };
  const nextVisitRecords: Record<string, CampaignHomeVisitRecord> = { ...profile.homeVisitRecords };
  if (mission.unlocksHomeVisitId && nextVisitStates[mission.unlocksHomeVisitId] === 'locked') {
    newlyUnlockedHomeVisitId = mission.unlocksHomeVisitId;
    nextVisitStates[mission.unlocksHomeVisitId] = 'available';
    nextVisitRecords[mission.unlocksHomeVisitId] = {
      ...nextVisitRecords[mission.unlocksHomeVisitId],
      state: 'available',
    };
  }

  // Unlock shared ending once mission 09 completes (idempotent)
  const newlyUnlockedEnding = Boolean(mission.unlocksEndingId) && !profile.endingUnlocked;
  const nextEndingUnlocked = profile.endingUnlocked || Boolean(mission.unlocksEndingId);

  // Standing earned plans track highest unlocked chapter (monotonic, never downgrades on earlier replay)
  const highestUnlockedChapter = resolveHighestUnlockedChapterIndex(commandId, nextUnlockedIds);
  const nextEarnedPlans = buildChapterPlansForMission(commandId, highestUnlockedChapter);
  const newlyGrantedPlans = computePlanGrantDelta(profile.earnedPlans, nextEarnedPlans);

  // One-time side-job rewards (never double-paid)
  const rewardsMerged = mergePaidRewards(profile.paidSideJobRewardIds, input.paidSideJobRewardIds);
  const discoveriesMerged = mergeDiscoveries(profile.discoveries, input.discoveries, ts);
  const archiveMerged = mergeArchiveItems(profile.archiveItemIds, input.archiveItemIds);
  const nextBroadcasts = input.viewedBroadcastIds
    ? dedupeStrings([...profile.viewedBroadcastIds, ...input.viewedBroadcastIds])
    : profile.viewedBroadcastIds;
  // Replaying an earlier mission preserves existing later story flags without overwriting them
  const nextStoryFlags = mergeStoryFlags(profile.localStoryFlags, input.storyFlags, wasAlreadyCompleted);

  const shouldClearActiveRun = profile.activeRun?.kind === 'mission' && profile.activeRun.scenarioId === mission.id;

  const nextProfile: CampaignCommandProfileRecord = {
    ...profile,
    updatedAtIso: ts,
    unlockedMissionIds: nextUnlockedIds,
    completedMissionIds: nextCompletedIds,
    homeVisitStates: nextVisitStates as Readonly<Record<CampaignHomeVisitId, CampaignHomeVisitRecordState>>,
    homeVisitRecords: nextVisitRecords as Readonly<Record<CampaignHomeVisitId, CampaignHomeVisitRecord>>,
    earnedPlans: nextEarnedPlans,
    localStoryFlags: nextStoryFlags,
    paidSideJobRewardIds: rewardsMerged.paidIds,
    missionRecords: {
      ...profile.missionRecords,
      [mission.id]: nextMissionRecord,
    },
    discoveries: discoveriesMerged.records,
    archiveItemIds: archiveMerged.items,
    viewedBroadcastIds: nextBroadcasts,
    endingUnlocked: nextEndingUnlocked,
    activeRun: shouldClearActiveRun ? null : profile.activeRun,
    activeCheckpoint: shouldClearActiveRun ? undefined : profile.activeCheckpoint,
  };

  const nextStore = withUpdatedCommand(store, commandId, nextProfile, ts, true);

  return {
    store: nextStore,
    profile: nextProfile,
    grants: {
      commandId,
      missionId: mission.id,
      wasAlreadyCompleted,
      newlyUnlockedMissionId,
      newlyUnlockedHomeVisitId,
      newlyUnlockedEnding,
      newlyGrantedPlans,
      newlyPaidSideJobRewardIds: rewardsMerged.newlyPaid,
      blockedDuplicateSideJobRewardIds: rewardsMerged.blockedDuplicates,
      newlyRecordedDiscoveryIds: discoveriesMerged.addedIds,
      newlyRecordedArchiveItemIds: archiveMerged.addedIds,
    },
  };
}

function assertCommandContext(
  store: CampaignProfileStore,
  commandId: CampaignCommandId,
  timestampIso: string | undefined
): { readonly profile: CampaignCommandProfileRecord; readonly ts: string } {
  if (!isCampaignCommandId(commandId)) {
    throw new CampaignProfileError('INVALID_COMMAND', `Unknown campaign command "${String(commandId)}".`);
  }
  return {
    profile: store.commands[commandId],
    ts: normalizeIsoTimestamp(timestampIso, store.updatedAtIso),
  };
}

function resolveHomeVisitContext(
  store: CampaignProfileStore,
  visitId: CampaignHomeVisitId,
  expectedCommandId: CampaignCommandId | undefined,
  timestampIso: string | undefined,
  requireState: 'unlocked' | 'archived',
  catalog: CampaignCatalog
): {
  readonly commandId: CampaignCommandId;
  readonly visitId: CampaignHomeVisitId;
  readonly profile: CampaignCommandProfileRecord;
  readonly prevRec: CampaignHomeVisitRecord;
  readonly ts: string;
  readonly historicalChapterIndex: CampaignMissionIndex;
  readonly historicalPlans: CampaignChapterPlans;
} {
  const visit = getCampaignHomeVisit(visitId, catalog);
  if (!visit) {
    throw new CampaignProfileError('INVALID_HOME_VISIT', `Unknown campaign home visit "${String(visitId)}".`);
  }
  const commandId = visit.commandId;
  if (expectedCommandId && expectedCommandId !== commandId) {
    throw new CampaignProfileError(
      'COMMAND_MISMATCH',
      `Home visit "${visit.id}" belongs to "${commandId}", not "${expectedCommandId}".`
    );
  }
  const profile = store.commands[commandId];
  const prevRec = profile.homeVisitRecords[visit.id];
  if (requireState === 'unlocked' && prevRec.state === 'locked') {
    throw new CampaignProfileError('HOME_VISIT_LOCKED', `Home visit "${visit.id}" is locked for "${commandId}".`);
  }
  if (
    requireState === 'archived' &&
    (!prevRec.archived || (prevRec.state !== 'completed' && prevRec.state !== 'declined'))
  ) {
    throw new CampaignProfileError(
      'HOME_VISIT_NOT_ARCHIVED',
      `Home visit "${visit.id}" is not archived for revisit (state: "${prevRec.state}").`
    );
  }
  const ts = normalizeIsoTimestamp(timestampIso, store.updatedAtIso);
  const { chapterIndex: historicalChapterIndex, plans: historicalPlans } = resolveHomeVisitHistoricalPlans(
    visit.id,
    catalog
  );
  return { commandId, visitId: visit.id, profile, prevRec, ts, historicalChapterIndex, historicalPlans };
}

function commitHomeVisitUpdate(params: {
  readonly store: CampaignProfileStore;
  readonly commandId: CampaignCommandId;
  readonly visitId: CampaignHomeVisitId;
  readonly profile: CampaignCommandProfileRecord;
  readonly nextState: CampaignHomeVisitRecordState;
  readonly nextVisitRec: CampaignHomeVisitRecord;
  readonly nextStoryFlags: Readonly<Record<string, boolean | string | number>>;
  readonly discoveries?: readonly Omit<CampaignDiscoveryRecord, 'firstWitnessedAtIso'>[];
  readonly archiveItemIds?: readonly string[];
  readonly isReplay: boolean;
  readonly historicalChapterIndex: CampaignMissionIndex;
  readonly historicalPlans: CampaignChapterPlans;
  readonly ts: string;
}): RecordHomeVisitResult {
  const {
    store,
    commandId,
    visitId,
    profile,
    nextState,
    nextVisitRec,
    nextStoryFlags,
    discoveries,
    archiveItemIds,
    isReplay,
    historicalChapterIndex,
    historicalPlans,
    ts,
  } = params;
  const discoveriesMerged = mergeDiscoveries(profile.discoveries, discoveries, ts);
  const archiveMerged = mergeArchiveItems(profile.archiveItemIds, archiveItemIds);
  const shouldClearActiveRun = profile.activeRun?.kind === 'home_visit' && profile.activeRun.scenarioId === visitId;

  const nextProfile: CampaignCommandProfileRecord = {
    ...profile,
    updatedAtIso: ts,
    homeVisitStates: { ...profile.homeVisitStates, [visitId]: nextState },
    homeVisitRecords: { ...profile.homeVisitRecords, [visitId]: nextVisitRec },
    localStoryFlags: nextStoryFlags,
    discoveries: discoveriesMerged.records,
    archiveItemIds: archiveMerged.items,
    activeRun: shouldClearActiveRun ? null : profile.activeRun,
    activeCheckpoint: shouldClearActiveRun ? undefined : profile.activeCheckpoint,
  };

  return {
    store: withUpdatedCommand(store, commandId, nextProfile, ts, true),
    profile: nextProfile,
    visitRecord: nextVisitRec,
    isReplay,
    historicalChapterIndex,
    historicalPlans,
  };
}

/**
 * Records a completed home visit choice.
 * If the visit was already completed or declined (archive replay of an earlier visit),
 * preserves all later home choices, completed missions, earned plans, and freight cards,
 * and returns the historical chapter roster for that visit's era.
 */
export function recordHomeVisitChoice(
  store: CampaignProfileStore,
  input: RecordHomeVisitChoiceInput,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): RecordHomeVisitResult {
  const ctx = resolveHomeVisitContext(store, input.visitId, input.commandId, input.timestampIso, 'unlocked', catalog);

  const cleanChoiceId = input.choiceId.trim();
  const isReplay = ctx.prevRec.state === 'completed' || ctx.prevRec.state === 'declined';

  let nextVisitRec: CampaignHomeVisitRecord;
  let nextState: CampaignHomeVisitRecordState;
  if (!isReplay) {
    nextState = 'completed';
    nextVisitRec = {
      ...ctx.prevRec,
      state: 'completed',
      archived: true,
      archivedFromDecline: false,
      archiveEndingHeard: true,
      choiceId: cleanChoiceId,
      choiceSummary: input.choiceSummary ?? null,
      heardChoiceIds: cleanChoiceId ? [cleanChoiceId] : [],
      resolvedAtIso: ctx.ts,
    };
  } else {
    // Replaying an earlier visit preserves declined-archive status & all later campaign choices
    nextState = ctx.prevRec.state;
    const canUpdateOwnChoice = ctx.prevRec.state === 'completed' && Boolean(input.updateChoiceOnReplay);
    nextVisitRec = {
      ...ctx.prevRec,
      archived: true,
      archiveEndingHeard: true,
      choiceId: canUpdateOwnChoice && cleanChoiceId ? cleanChoiceId : ctx.prevRec.choiceId,
      choiceSummary:
        canUpdateOwnChoice && input.choiceSummary !== undefined ? input.choiceSummary : ctx.prevRec.choiceSummary,
      heardChoiceIds: cleanChoiceId
        ? dedupeStrings([...ctx.prevRec.heardChoiceIds, cleanChoiceId])
        : ctx.prevRec.heardChoiceIds,
      lastRevisitedAtIso: ctx.ts,
      revisitCount: ctx.prevRec.revisitCount + 1,
    };
  }

  // On replay, never overwrite existing story flags set by later chapters or later visits
  const nextStoryFlags = isReplay
    ? ctx.profile.localStoryFlags
    : mergeStoryFlags(ctx.profile.localStoryFlags, input.storyFlags, false);

  return commitHomeVisitUpdate({
    store,
    ...ctx,
    nextState,
    nextVisitRec,
    nextStoryFlags,
    discoveries: input.discoveries,
    archiveItemIds: input.archiveItemIds,
    isReplay,
  });
}

/**
 * Declines an available home visit, archiving it so the player can revisit it later
 * to hear its ending without altering completed missions.
 */
export function declineHomeVisit(
  store: CampaignProfileStore,
  input: DeclineHomeVisitInput,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): RecordHomeVisitResult {
  const ctx = resolveHomeVisitContext(store, input.visitId, input.commandId, input.timestampIso, 'unlocked', catalog);

  // Already declined or already completed: idempotent, never downgrades completed to declined
  if (ctx.prevRec.state === 'completed' || ctx.prevRec.state === 'declined') {
    return {
      store,
      profile: ctx.profile,
      visitRecord: ctx.prevRec,
      isReplay: true,
      historicalChapterIndex: ctx.historicalChapterIndex,
      historicalPlans: ctx.historicalPlans,
    };
  }

  const nextVisitRec: CampaignHomeVisitRecord = {
    ...ctx.prevRec,
    state: 'declined',
    archived: true,
    archivedFromDecline: true,
    resolvedAtIso: ctx.ts,
  };

  return commitHomeVisitUpdate({
    store,
    ...ctx,
    nextState: 'declined',
    nextVisitRec,
    nextStoryFlags: ctx.profile.localStoryFlags,
    isReplay: false,
  });
}

/**
 * Revisits an archived (completed or declined) home visit to hear its ending using the historical
 * chapter roster without mutating completed missions, earned plans, or later choices.
 */
export function revisitHomeVisit(
  store: CampaignProfileStore,
  input: RevisitHomeVisitInput,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): RecordHomeVisitResult {
  const ctx = resolveHomeVisitContext(store, input.visitId, input.commandId, input.timestampIso, 'archived', catalog);

  const heardId = input.heardChoiceId?.trim() || '';
  const nextVisitRec: CampaignHomeVisitRecord = {
    ...ctx.prevRec,
    archiveEndingHeard: true,
    heardChoiceIds: heardId ? dedupeStrings([...ctx.prevRec.heardChoiceIds, heardId]) : ctx.prevRec.heardChoiceIds,
    lastRevisitedAtIso: ctx.ts,
    revisitCount: ctx.prevRec.revisitCount + 1,
  };

  return commitHomeVisitUpdate({
    store,
    ...ctx,
    nextState: ctx.prevRec.state,
    nextVisitRec,
    nextStoryFlags: ctx.profile.localStoryFlags,
    discoveries: input.discoveries,
    archiveItemIds: input.archiveItemIds,
    isReplay: true,
  });
}

export function recordCampaignDiscovery(
  store: CampaignProfileStore,
  commandId: CampaignCommandId,
  discovery: Omit<CampaignDiscoveryRecord, 'firstWitnessedAtIso'>,
  timestampIso = DEFAULT_PROFILE_TIMESTAMP_ISO
): { readonly store: CampaignProfileStore; readonly added: boolean } {
  const { profile, ts } = assertCommandContext(store, commandId, timestampIso);
  const merged = mergeDiscoveries(profile.discoveries, [discovery], ts);
  if (merged.addedIds.length === 0) return { store, added: false };
  return {
    store: withUpdatedCommand(
      store,
      commandId,
      { ...profile, updatedAtIso: ts, discoveries: merged.records },
      ts,
      false
    ),
    added: true,
  };
}

export function recordCampaignArchiveItems(
  store: CampaignProfileStore,
  commandId: CampaignCommandId,
  archiveItemIds: readonly string[],
  timestampIso = DEFAULT_PROFILE_TIMESTAMP_ISO
): { readonly store: CampaignProfileStore; readonly addedIds: readonly string[] } {
  const { profile, ts } = assertCommandContext(store, commandId, timestampIso);
  const merged = mergeArchiveItems(profile.archiveItemIds, archiveItemIds);
  if (merged.addedIds.length === 0) return { store, addedIds: [] };
  return {
    store: withUpdatedCommand(
      store,
      commandId,
      { ...profile, updatedAtIso: ts, archiveItemIds: merged.items },
      ts,
      false
    ),
    addedIds: merged.addedIds,
  };
}

export function buildFreightManifestCard(
  commandId: CampaignCommandId,
  optionId: string,
  options: {
    readonly callsign?: string;
    readonly streetPhotoId?: string;
    readonly dockedAtIso?: string;
    readonly recordedAtIso?: string;
    readonly heardOptionIds?: readonly string[];
    readonly replayCount?: number;
  } = {},
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): CampaignFreightManifestCard | null {
  if (!isCampaignCommandId(commandId)) return null;
  const road = catalog.ending.roadChoices[commandId];
  const opt = road.options.find((o) => o.id === optionId);
  if (!opt) return null;
  const recordedAtIso = normalizeIsoTimestamp(options.recordedAtIso);
  const dockedAtIso = normalizeIsoTimestamp(options.dockedAtIso, recordedAtIso);
  const heardOptionIds = dedupeStrings([
    opt.id,
    ...(options.heardOptionIds ?? []).filter((id) => road.options.some((o) => o.id === id)),
  ]);
  return {
    endingId: catalog.ending.id,
    commandId,
    roadName: road.roadName,
    gridCoord: road.gridCoord,
    optionId: opt.id,
    optionLabel: opt.label,
    outcomeSummary: opt.outcomeSummary,
    epilogueHook: road.epilogueHook,
    streetPhotoId: options.streetPhotoId?.trim() || `${commandId}-last-lift-${road.gridCoord.toLowerCase()}`,
    ...(options.callsign?.trim() ? { callsign: options.callsign.trim() } : {}),
    dockedAtIso,
    recordedAtIso,
    heardOptionIds,
    replayCount: Math.max(0, Math.floor(options.replayCount ?? 0)),
  };
}

/**
 * Records the Last Lift freight manifest card for a single command.
 * Validates the chosen passenger option strictly against that command's road in `CAMPAIGN_ENDING`.
 * On replays, both passenger calls remain audible (`heardOptionIds`), while keeping the originally
 * recorded choice unless `overwriteExisting: true` is explicitly requested.
 */
export function recordLastFreightCard(
  store: CampaignProfileStore,
  input: RecordLastFreightCardInput,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): RecordLastFreightCardResult {
  if (!isCampaignCommandId(input.commandId)) {
    throw new CampaignProfileError('INVALID_COMMAND', `Unknown campaign command "${String(input.commandId)}".`);
  }
  const profile = store.commands[input.commandId];
  if (!input.allowBeforeMissionNine && !profile.endingUnlocked) {
    throw new CampaignProfileError(
      'ENDING_LOCKED',
      `Cannot record last freight card for "${input.commandId}" before mission 09 completes.`
    );
  }
  const ts = normalizeIsoTimestamp(input.timestampIso, store.updatedAtIso);
  const candidate = buildFreightManifestCard(
    input.commandId,
    input.optionId,
    {
      callsign: input.callsign,
      streetPhotoId: input.streetPhotoId,
      dockedAtIso: input.dockedAtIso ?? ts,
      recordedAtIso: ts,
    },
    catalog
  );
  if (!candidate) {
    throw new CampaignProfileError(
      'INVALID_FREIGHT_OPTION',
      `Freight option "${input.optionId}" is not valid for command "${input.commandId}".`
    );
  }

  const prevCard = profile.lastFreightCard;
  const wasReplay = Boolean(prevCard);
  let nextCard: CampaignFreightManifestCard;
  let preservedOriginalChoice = false;

  if (prevCard && !input.overwriteExisting) {
    const isSameChoice = prevCard.optionId === candidate.optionId;
    preservedOriginalChoice = !isSameChoice || Boolean(input.isReplay);
    nextCard = {
      ...prevCard,
      heardOptionIds: dedupeStrings([...prevCard.heardOptionIds, candidate.optionId]),
      replayCount: input.isReplay ? prevCard.replayCount + 1 : prevCard.replayCount,
    };
  } else if (prevCard && input.overwriteExisting) {
    nextCard = {
      ...candidate,
      heardOptionIds: dedupeStrings([...prevCard.heardOptionIds, candidate.optionId]),
      replayCount: prevCard.replayCount + (input.isReplay ? 1 : 0),
    };
  } else {
    nextCard = candidate;
  }

  const shouldClearActiveRun = profile.activeRun?.kind === 'ending';
  const completed: CampaignCommandProfileRecord = {
    ...profile,
    updatedAtIso: ts,
    endingUnlocked: true,
    endingCompleted: true,
    chosenLiftOptionId: nextCard.optionId,
    lastFreightCard: nextCard,
    activeRun: shouldClearActiveRun ? null : profile.activeRun,
    activeCheckpoint: shouldClearActiveRun ? undefined : profile.activeCheckpoint,
  };

  const style = profile.legendMemento ?? earnedMemento(completed);
  const nextProfile = style ? { ...completed, legendMemento: style } : completed;
  return {
    store: withUpdatedCommand(store, input.commandId, nextProfile, ts, true),
    profile: nextProfile,
    card: nextCard,
    wasReplay,
    preservedOriginalChoice,
  };
}

/**
 * Resets a single command's campaign record without mutating the other four commands.
 */
export function resetCommandProfile(
  store: CampaignProfileStore,
  commandId: CampaignCommandId,
  timestampIso = DEFAULT_PROFILE_TIMESTAMP_ISO
): CampaignProfileStore {
  if (!isCampaignCommandId(commandId)) {
    throw new CampaignProfileError('INVALID_COMMAND', `Unknown campaign command "${String(commandId)}".`);
  }
  const ts = normalizeIsoTimestamp(timestampIso, store.updatedAtIso);
  const previous = store.commands[commandId];
  const style = previous.legendMemento ?? earnedMemento(previous);
  const fresh = { ...createFreshCommandProfile(commandId, ts), ...(style ? { legendMemento: style } : {}) };
  const nextCommands: Record<CampaignCommandId, CampaignCommandProfileRecord> = {
    ...store.commands,
    [commandId]: fresh,
  };

  let nextLastPlayed = store.lastPlayedCommandId;
  if (nextLastPlayed === commandId) {
    nextLastPlayed =
      CAMPAIGN_COMMAND_ORDER.find((cid) => cid !== commandId && nextCommands[cid].completedMissionIds.length > 0) ??
      null;
  }

  return {
    ...store,
    updatedAtIso: ts,
    revision: store.revision + 1,
    lastPlayedCommandId: nextLastPlayed,
    commands: nextCommands,
  };
}

/**
 * Summarizes independent progress for each of the 5 commands (useful for command-select cards).
 */
export function summarizeCampaignProfiles(
  store: CampaignProfileStore
): Readonly<Record<CampaignCommandId, CampaignCommandProfileSummary>> {
  const out = {} as Record<CampaignCommandId, CampaignCommandProfileSummary>;
  for (const commandId of CAMPAIGN_COMMAND_ORDER) {
    const profile = store.commands[commandId];
    const visitStates = Object.values(profile.homeVisitStates);
    out[commandId] = {
      commandId,
      name: getCampaignCommand(commandId).name,
      completedMissions: profile.completedMissionIds.length,
      totalMissions: 9,
      highestUnlockedChapter: resolveHighestUnlockedChapterIndex(commandId, profile.unlockedMissionIds),
      completedHomeVisits: visitStates.filter((s) => s === 'completed').length,
      declinedHomeVisits: visitStates.filter((s) => s === 'declined').length,
      discoveryCount: profile.discoveries.length,
      endingCompleted: profile.endingCompleted,
      chosenLiftOptionId: profile.chosenLiftOptionId,
      hasInterruptedRun: Boolean(profile.activeRun?.interrupted),
    };
  }
  return out;
}
