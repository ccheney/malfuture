/**
 * Versioned persistence envelope, deterministic integrity checks, corruption recovery,
 * and v0 -> v1 schema migration for MALFUTURE · The Last District campaign profiles.
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine, i18n, or wall-clock access.
 */

import { CAMPAIGN_CATALOG, getCampaignBroadcast, getCampaignHomeVisit, getCampaignMission } from './catalog.js';
import { readWarHistory, WAR_REVISION } from './deadWeight/history.js';
import {
  DEFAULT_PROFILE_TIMESTAMP_ISO,
  buildFreightManifestCard,
  createFreshCampaignProfileStore,
  createFreshCommandProfile,
  dedupeStrings,
  isCampaignCommandId,
  isCampaignDifficultyId,
  isCampaignMissionIndex,
  listCommandHomeVisitIds,
  listCommandMissionIds,
  markActiveRunsInterrupted,
  normalizeIsoTimestamp,
  parseMissionIndexFromId,
  resolveHighestUnlockedChapterIndex,
  sortCommandMissionIds,
  type CampaignActiveRunMarker,
  type CampaignCommandProfileRecord,
  type CampaignDiscoveryKind,
  type CampaignDiscoveryRecord,
  type CampaignFreightManifestCard,
  type CampaignHomeVisitRecord,
  type CampaignMissionRecord,
  type CampaignProfileStore,
  type CampaignRunKind,
} from './profiles.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_ENDING_ID,
  CAMPAIGN_PROFILE_SCHEMA_VERSION,
  CAMPAIGN_SCENARIO_SCHEMA_VERSION,
  SURVEY_GRID_COORDS,
  buildChapterPlansForMission,
  makeMissionId,
  type CampaignBroadcastId,
  type CampaignCatalog,
  type CampaignCheckpointSnapshot,
  type CampaignCommandId,
  type CampaignDifficultyId,
  type CampaignHomeVisitId,
  type CampaignHomeVisitIndex,
  type CampaignHomeVisitRecordState,
  type CampaignMissionId,
  type CampaignMissionIndex,
  type SurveyGridCoord,
} from './types.js';

export const CAMPAIGN_PROFILE_ENVELOPE_FORMAT = 'malfuture-campaign-profiles' as const;
export const CAMPAIGN_PROFILE_ENVELOPE_VERSION = 1 as const;

export type CampaignProfileWriteState = 'committed' | 'writing';

export interface CampaignProfilePersistenceEnvelope {
  readonly format: typeof CAMPAIGN_PROFILE_ENVELOPE_FORMAT;
  readonly envelopeVersion: typeof CAMPAIGN_PROFILE_ENVELOPE_VERSION;
  readonly schemaVersion: typeof CAMPAIGN_PROFILE_SCHEMA_VERSION;
  readonly writeState: CampaignProfileWriteState;
  readonly sequence: number;
  readonly savedAtIso: string;
  readonly checksum: string;
  readonly payload: CampaignProfileStore;
}

export type CampaignProfileLoadStatus =
  | 'fresh'
  | 'loaded'
  | 'migrated'
  | 'interrupted_run'
  | 'recovered_interrupted_write'
  | 'recovered_invalid';

export type CampaignProfileDiagnosticCode =
  | 'EMPTY_STORAGE'
  | 'MALFORMED_JSON'
  | 'INVALID_PAYLOAD'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'INTERRUPTED_WRITE'
  | 'CHECKSUM_MISMATCH'
  | 'MIGRATED_FROM_V0'
  | 'UNWRAPPED_LEGACY_ENVELOPE'
  | 'SANITIZED_INVALID_ENTRY'
  | 'RECOVERED_FROM_BACKUP'
  | 'INTERRUPTED_RUN_DETECTED'
  | 'QUARANTINED_CORRUPT_RECORD';

export interface CampaignProfileDiagnostic {
  readonly code: CampaignProfileDiagnosticCode;
  readonly message: string;
  readonly commandId?: CampaignCommandId;
  readonly field?: string;
}

export interface CampaignProfileParseResult {
  readonly status: CampaignProfileLoadStatus;
  readonly store: CampaignProfileStore;
  readonly sourceSchemaVersion: number | null;
  readonly sequence: number;
  readonly diagnostics: readonly CampaignProfileDiagnostic[];
  readonly interruptedCommands: readonly CampaignCommandId[];
  readonly needsPersist: boolean;
  readonly quarantinedRaw?: string;
}

/** A future version or an unrecoverable record must never be overwritten implicitly.
 * A verified backup still allows safe repair after an interrupted write. */
export function mustPreserveCampaign(result: CampaignProfileParseResult): boolean {
  return (
    result.diagnostics.some((d) => d.code === 'UNSUPPORTED_SCHEMA_VERSION') ||
    (result.status === 'recovered_invalid' && !result.diagnostics.some((d) => d.code === 'RECOVERED_FROM_BACKUP'))
  );
}

export interface SerializeEnvelopeOptions {
  readonly writeState?: CampaignProfileWriteState;
  readonly sequence?: number;
  readonly savedAtIso?: string;
}

export interface ParseCampaignProfilesOptions {
  readonly rawBackup?: string | null;
  readonly nowIso?: string;
  readonly markInterruptedRuns?: boolean;
  readonly catalog?: CampaignCatalog;
}

const VALID_GRID_COORDS = new Set<string>(SURVEY_GRID_COORDS);
const VALID_DISCOVERY_KINDS = new Set<string>(['witnessed', 'archive', 'landmark']);
const VALID_VISIT_STATES = new Set<string>(['locked', 'available', 'completed', 'declined']);
const VALID_RUN_KINDS = new Set<string>(['mission', 'home_visit', 'ending']);

const DIFFICULTY_ALIASES: Readonly<Record<string, CampaignDifficultyId>> = {
  gentle: 'gentle',
  easy: 'gentle',
  standard: 'standard',
  normal: 'standard',
  hard: 'hard',
  brutal: 'hard',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asNonNegativeInt(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

function asNonNegativeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function normalizeDifficulty(value: unknown, fallback: CampaignDifficultyId = 'standard'): CampaignDifficultyId {
  if (isCampaignDifficultyId(value)) return value;
  if (typeof value === 'string') {
    const mapped = DIFFICULTY_ALIASES[value.trim().toLowerCase()];
    if (mapped) return mapped;
  }
  return fallback;
}

function normalizeCommandKey(raw: unknown): CampaignCommandId | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  return isCampaignCommandId(cleaned) ? cleaned : null;
}

/**
 * Deterministic 64-bit dual FNV-1a hex checksum for torn-write & tampering detection.
 */
export function computeCampaignPayloadChecksum(canonicalJson: string): string {
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x050c5d1f >>> 0;
  for (let i = 0; i < canonicalJson.length; i++) {
    const c = canonicalJson.charCodeAt(i);
    h1 ^= c & 0xff;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (c >>> 8) ^ ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function createCampaignProfileEnvelope(
  store: CampaignProfileStore,
  options: SerializeEnvelopeOptions = {}
): CampaignProfilePersistenceEnvelope {
  const savedAtIso = normalizeIsoTimestamp(options.savedAtIso, store.updatedAtIso);
  const sequence = Math.max(store.revision, asNonNegativeInt(options.sequence, store.revision));
  const writeState: CampaignProfileWriteState = options.writeState === 'writing' ? 'writing' : 'committed';
  const payloadJson = JSON.stringify(store);
  return {
    format: CAMPAIGN_PROFILE_ENVELOPE_FORMAT,
    envelopeVersion: CAMPAIGN_PROFILE_ENVELOPE_VERSION,
    schemaVersion: CAMPAIGN_PROFILE_SCHEMA_VERSION,
    writeState,
    sequence,
    savedAtIso,
    checksum: computeCampaignPayloadChecksum(payloadJson),
    payload: store,
  };
}

export function serializeCampaignProfileEnvelope(
  store: CampaignProfileStore,
  options: SerializeEnvelopeOptions = {}
): string {
  return JSON.stringify(createCampaignProfileEnvelope(store, options));
}

export function isValidCommittedCampaignEnvelope(raw: string | null | undefined): boolean {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return false;
    if (parsed.format !== CAMPAIGN_PROFILE_ENVELOPE_FORMAT) return false;
    if (parsed.envelopeVersion !== CAMPAIGN_PROFILE_ENVELOPE_VERSION) return false;
    if (parsed.schemaVersion !== CAMPAIGN_PROFILE_SCHEMA_VERSION) return false;
    if (parsed.writeState !== 'committed') return false;
    if (typeof parsed.checksum !== 'string' || !isRecord(parsed.payload)) return false;
    const expected = computeCampaignPayloadChecksum(JSON.stringify(parsed.payload));
    return parsed.checksum === expected;
  } catch {
    return false;
  }
}

function sanitizeStringRecord(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (k && typeof v === 'string') out[k] = v;
  }
  return out;
}

function sanitizeCheckpointSnapshot(raw: unknown): CampaignCheckpointSnapshot | undefined {
  if (!isRecord(raw)) return undefined;
  const checkpointId = typeof raw.checkpointId === 'string' ? raw.checkpointId.trim() : '';
  const scenarioId = typeof raw.scenarioId === 'string' ? raw.scenarioId.trim() : '';
  if (!checkpointId || !scenarioId) return undefined;

  const attachedParcels: Record<string, string | null> = {};
  if (isRecord(raw.attachedParcels)) {
    for (const [k, v] of Object.entries(raw.attachedParcels)) {
      if (k && (typeof v === 'string' || v === null)) attachedParcels[k] = v;
    }
  }
  const remainingWindowsSec: Record<string, number> = {};
  if (isRecord(raw.remainingWindowsSec)) {
    for (const [k, v] of Object.entries(raw.remainingWindowsSec)) {
      if (k && typeof v === 'number' && Number.isFinite(v) && v >= 0) remainingWindowsSec[k] = v;
    }
  }

  return {
    schemaVersion: CAMPAIGN_SCENARIO_SCHEMA_VERSION,
    checkpointId,
    scenarioId,
    savedAtTick: asNonNegativeInt(raw.savedAtTick, 0),
    // Keep the exact simulation time. Rounding 20 Hz checkpoints makes an
    // unchanged durable record look like a conflicting run after a failed write.
    savedAtSimSec: asNonNegativeNumber(raw.savedAtSimSec) ?? 0,
    roadState: sanitizeStringRecord(raw.roadState),
    civilianStates: sanitizeStringRecord(raw.civilianStates),
    attachedParcels,
    publicKnowledgeIds: Array.isArray(raw.publicKnowledgeIds)
      ? dedupeStrings(raw.publicKnowledgeIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0))
      : [],
    remainingWindowsSec,
    dialogueLineVersions: sanitizeStringRecord(raw.dialogueLineVersions),
    paidFavorIds: Array.isArray(raw.paidFavorIds)
      ? dedupeStrings(raw.paidFavorIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0))
      : [],
  };
}

function resolveMissionIdForCommand(commandId: CampaignCommandId, entry: unknown): CampaignMissionId | null {
  if (typeof entry === 'number' && isCampaignMissionIndex(entry)) {
    return makeMissionId(commandId, entry);
  }
  if (typeof entry === 'string') {
    const trimmed = entry.trim().toLowerCase();
    if (parseMissionIndexFromId(commandId, trimmed) !== null) {
      return trimmed as CampaignMissionId;
    }
    const numeric = Number(trimmed);
    if (trimmed.length <= 2 && isCampaignMissionIndex(numeric)) {
      return makeMissionId(commandId, numeric);
    }
  }
  return null;
}

function collectValidMissionIds(
  commandId: CampaignCommandId,
  rawList: unknown,
  field: string,
  diagnostics: CampaignProfileDiagnostic[]
): CampaignMissionId[] {
  if (!Array.isArray(rawList)) return [];
  const out: CampaignMissionId[] = [];
  for (const item of rawList) {
    const resolved = resolveMissionIdForCommand(commandId, item);
    if (resolved) {
      out.push(resolved);
    } else {
      diagnostics.push({
        code: 'SANITIZED_INVALID_ENTRY',
        commandId,
        field,
        message: `Dropped invalid or cross-command mission reference "${String(item)}" from ${commandId}.${field}.`,
      });
    }
  }
  return out;
}

function sanitizeStoryFlags(raw: unknown): Record<string, boolean | string | number> {
  const out: Record<string, boolean | string | number> = {};
  if (!isRecord(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    const cleanKey = k.trim();
    if (!cleanKey) continue;
    if (typeof v === 'boolean' || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v))) {
      out[cleanKey] = v;
    }
  }
  return out;
}

function sanitizeDiscoveries(
  commandId: CampaignCommandId,
  rawList: unknown,
  fallbackIso: string,
  diagnostics: CampaignProfileDiagnostic[]
): CampaignDiscoveryRecord[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const out: CampaignDiscoveryRecord[] = [];
  for (const item of rawList) {
    if (typeof item === 'string') {
      const id = item.trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        kind: 'witnessed',
        title: id,
        summary: id,
        firstWitnessedAtIso: fallbackIso,
      });
      continue;
    }
    if (!isRecord(item)) {
      diagnostics.push({
        code: 'SANITIZED_INVALID_ENTRY',
        commandId,
        field: 'discoveries',
        message: `Dropped malformed discovery entry on ${commandId}.`,
      });
      continue;
    }
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const kind: CampaignDiscoveryKind =
      typeof item.kind === 'string' && VALID_DISCOVERY_KINDS.has(item.kind)
        ? (item.kind as CampaignDiscoveryKind)
        : 'witnessed';
    const title = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : id;
    const summary = typeof item.summary === 'string' && item.summary.trim() ? item.summary.trim() : title;
    const missionId =
      typeof item.missionId === 'string'
        ? (resolveMissionIdForCommand(commandId, item.missionId) ?? undefined)
        : undefined;
    const homeVisitId =
      typeof item.homeVisitId === 'string' &&
      listCommandHomeVisitIds(commandId).includes(item.homeVisitId as CampaignHomeVisitId)
        ? (item.homeVisitId as CampaignHomeVisitId)
        : undefined;
    const coord =
      typeof item.coord === 'string' && VALID_GRID_COORDS.has(item.coord) ? (item.coord as SurveyGridCoord) : undefined;
    out.push({
      id,
      kind,
      title,
      summary,
      ...(missionId ? { missionId } : {}),
      ...(homeVisitId ? { homeVisitId } : {}),
      ...(coord ? { coord } : {}),
      firstWitnessedAtIso: normalizeIsoTimestamp(item.firstWitnessedAtIso ?? item.discoveredAtIso, fallbackIso),
    });
  }
  return out;
}

function sanitizeActiveRun(
  commandId: CampaignCommandId,
  rawRun: unknown,
  fallbackDifficulty: CampaignDifficultyId,
  fallbackIso: string,
  catalog: CampaignCatalog,
  diagnostics: CampaignProfileDiagnostic[]
): CampaignActiveRunMarker | null {
  if (rawRun === null || rawRun === undefined) return null;
  if (typeof rawRun === 'string') {
    const mid = resolveMissionIdForCommand(commandId, rawRun);
    if (!mid) return null;
    const idx = parseMissionIndexFromId(commandId, mid) ?? 1;
    return {
      runId: `${mid}:migrated`,
      kind: 'mission',
      scenarioId: mid,
      commandId,
      difficulty: fallbackDifficulty,
      isReplay: false,
      chapterIndex: idx,
      startedAtIso: fallbackIso,
      lastHeartbeatAtIso: fallbackIso,
      attemptNumber: 1,
      interrupted: true,
    };
  }
  if (!isRecord(rawRun)) {
    diagnostics.push({
      code: 'SANITIZED_INVALID_ENTRY',
      commandId,
      field: 'activeRun',
      message: `Dropped malformed activeRun on ${commandId}.`,
    });
    return null;
  }

  const kind: CampaignRunKind =
    typeof rawRun.kind === 'string' && VALID_RUN_KINDS.has(rawRun.kind) ? (rawRun.kind as CampaignRunKind) : 'mission';
  const rawScenario = typeof rawRun.scenarioId === 'string' ? rawRun.scenarioId.trim() : '';
  let scenarioId: CampaignMissionId | CampaignHomeVisitId | typeof CAMPAIGN_ENDING_ID | null = null;
  let chapterIndex: CampaignMissionIndex = 1;

  if (kind === 'mission') {
    const mid = resolveMissionIdForCommand(commandId, rawScenario || rawRun.missionId);
    if (mid) {
      scenarioId = mid;
      chapterIndex = parseMissionIndexFromId(commandId, mid) ?? 1;
    }
  } else if (kind === 'home_visit') {
    const visit = getCampaignHomeVisit(rawScenario, catalog);
    if (visit && visit.commandId === commandId) {
      scenarioId = visit.id;
      const unlockM = getCampaignMission(visit.unlockedAfterMissionId, catalog);
      chapterIndex = unlockM?.index ?? 1;
    }
  } else if (rawScenario === CAMPAIGN_ENDING_ID) {
    scenarioId = CAMPAIGN_ENDING_ID;
    chapterIndex = 9;
  }

  if (!scenarioId) {
    diagnostics.push({
      code: 'SANITIZED_INVALID_ENTRY',
      commandId,
      field: 'activeRun',
      message: `Dropped invalid activeRun scenario "${rawScenario}" on ${commandId}.`,
    });
    return null;
  }

  const checkpoint = sanitizeCheckpointSnapshot(rawRun.checkpoint);
  return {
    runId: typeof rawRun.runId === 'string' && rawRun.runId.trim() ? rawRun.runId.trim() : `${scenarioId}:run`,
    kind,
    scenarioId,
    commandId,
    difficulty: normalizeDifficulty(rawRun.difficulty, fallbackDifficulty),
    isReplay: Boolean(rawRun.isReplay),
    ...(rawRun.warFork === true && kind === 'mission' && chapterIndex > 1 ? { warFork: true } : {}),
    chapterIndex: isCampaignMissionIndex(rawRun.chapterIndex) ? rawRun.chapterIndex : chapterIndex,
    startedAtIso: normalizeIsoTimestamp(rawRun.startedAtIso, fallbackIso),
    lastHeartbeatAtIso: normalizeIsoTimestamp(rawRun.lastHeartbeatAtIso, fallbackIso),
    attemptNumber: Math.max(1, asNonNegativeInt(rawRun.attemptNumber, 1)),
    interrupted: Boolean(rawRun.interrupted),
    ...(checkpoint ? { checkpoint } : {}),
    ...(checkpoint && typeof rawRun.checkpointBundle === 'string' ? { checkpointBundle: rawRun.checkpointBundle } : {}),
  };
}

function hydrateCommandRecord(
  commandId: CampaignCommandId,
  raw: unknown,
  nowIso: string,
  catalog: CampaignCatalog,
  diagnostics: CampaignProfileDiagnostic[],
  inWar: boolean
): CampaignCommandProfileRecord {
  const fresh = createFreshCommandProfile(commandId, nowIso);
  if (!isRecord(raw)) return fresh;

  const createdAtIso = normalizeIsoTimestamp(raw.createdAtIso, nowIso);
  const updatedAtIso = normalizeIsoTimestamp(raw.updatedAtIso, createdAtIso);
  const difficulty = normalizeDifficulty(raw.difficulty, 'standard');

  // Collect completed & unlocked missions (supports v1 & v0 field aliases)
  const rawCompleted = raw.completedMissionIds ?? raw.completedMissions ?? raw.victories;
  const rawUnlocked = raw.unlockedMissionIds ?? raw.unlockedMissions;
  const completedList = collectValidMissionIds(commandId, rawCompleted, 'completedMissionIds', diagnostics);
  const unlockedList = collectValidMissionIds(commandId, rawUnlocked, 'unlockedMissionIds', diagnostics);

  // Also absorb missionRecords completions if present
  const rawMissionRecs = isRecord(raw.missionRecords) ? raw.missionRecords : {};
  for (const [key, val] of Object.entries(rawMissionRecs)) {
    const mid = resolveMissionIdForCommand(commandId, key);
    if (!mid) {
      diagnostics.push({
        code: 'SANITIZED_INVALID_ENTRY',
        commandId,
        field: 'missionRecords',
        message: `Dropped invalid missionRecord key "${key}" on ${commandId}.`,
      });
      continue;
    }
    if (isRecord(val) && Boolean(val.completed)) {
      completedList.push(mid);
    }
  }

  const completedMissionIds = sortCommandMissionIds(commandId, completedList);

  // Derive monotonic unlocks: mission 01 is always unlocked; every completed mission unlocks itself and the next
  const derivedUnlocks: CampaignMissionId[] = [makeMissionId(commandId, 1), ...unlockedList];
  for (const cid of completedMissionIds) {
    derivedUnlocks.push(cid);
    const idx = parseMissionIndexFromId(commandId, cid);
    if (idx !== null && idx < 9) {
      derivedUnlocks.push(makeMissionId(commandId, (idx + 1) as CampaignMissionIndex));
    }
  }
  const unlockedMissionIds = sortCommandMissionIds(commandId, derivedUnlocks);

  // Build canonical 9 mission records
  const missionRecords: Record<string, CampaignMissionRecord> = {};
  for (const mid of listCommandMissionIds(commandId)) {
    const idx = parseMissionIndexFromId(commandId, mid) ?? 1;
    const isCompleted = completedMissionIds.includes(mid);
    const rawRec = isRecord(rawMissionRecs[mid]) ? rawMissionRecs[mid] : null;
    const completions = isCompleted ? Math.max(1, asNonNegativeInt(rawRec?.completions, 1)) : 0;
    const diffs = Array.isArray(rawRec?.completedDifficulties)
      ? dedupeStrings(
          rawRec.completedDifficulties
            .map((d) => (isCampaignDifficultyId(d) ? d : null))
            .filter((d): d is CampaignDifficultyId => d !== null)
        )
      : isCompleted
        ? [difficulty]
        : [];
    const bestDiff =
      rawRec && isCampaignDifficultyId(rawRec.bestDifficulty)
        ? rawRec.bestDifficulty
        : diffs.length > 0
          ? diffs[diffs.length - 1]
          : null;
    const rawOutcome = rawRec?.lastOutcome;
    const lastOutcome =
      rawOutcome === 'victory' || rawOutcome === 'defeat' || rawOutcome === 'interrupted'
        ? rawOutcome
        : isCompleted
          ? 'victory'
          : null;

    const war = inWar && isCompleted ? readWarHistory(commandId, idx, rawRec?.war) : undefined;
    const bestDuration = asNonNegativeNumber(rawRec?.bestDurationSec);
    missionRecords[mid] = {
      ...(war ? { war } : {}),
      missionId: mid,
      index: idx,
      completed: isCompleted,
      completions,
      firstCompletedAtIso: isCompleted ? normalizeIsoTimestamp(rawRec?.firstCompletedAtIso, updatedAtIso) : null,
      lastCompletedAtIso: isCompleted ? normalizeIsoTimestamp(rawRec?.lastCompletedAtIso, updatedAtIso) : null,
      bestDurationSec: bestDuration === null ? null : Math.round(bestDuration * 10) / 10,
      bestDifficulty: bestDiff,
      completedDifficulties: diffs,
      lastOutcome,
    };
  }

  // Build canonical 3 home visit states & records (supports v1 & v0 homeChoices/homeVisits aliases)
  const rawVisitStates = isRecord(raw.homeVisitStates) ? raw.homeVisitStates : {};
  const rawVisitRecs = isRecord(raw.homeVisitRecords)
    ? raw.homeVisitRecords
    : isRecord(raw.homeChoices)
      ? raw.homeChoices
      : isRecord(raw.homeVisits)
        ? raw.homeVisits
        : {};
  const validVisitSet = new Set<string>(listCommandHomeVisitIds(commandId));

  for (const k of Object.keys(rawVisitStates)) {
    if (!validVisitSet.has(k)) {
      diagnostics.push({
        code: 'SANITIZED_INVALID_ENTRY',
        commandId,
        field: 'homeVisitStates',
        message: `Dropped invalid home visit "${k}" from ${commandId}.homeVisitStates.`,
      });
    }
  }
  for (const k of Object.keys(rawVisitRecs)) {
    if (!validVisitSet.has(k)) {
      diagnostics.push({
        code: 'SANITIZED_INVALID_ENTRY',
        commandId,
        field: 'homeVisitRecords',
        message: `Dropped invalid home visit "${k}" from ${commandId}.homeVisitRecords.`,
      });
    }
  }

  const homeVisitStates: Record<string, CampaignHomeVisitRecordState> = {};
  const homeVisitRecords: Record<string, CampaignHomeVisitRecord> = {};
  for (const visitId of listCommandHomeVisitIds(commandId)) {
    const visitDef = getCampaignHomeVisit(visitId, catalog);
    const visitIndex = Number(visitId.slice(-1)) as CampaignHomeVisitIndex;
    const rawRec = rawVisitRecs[visitId];
    const recObj = isRecord(rawRec) ? rawRec : null;
    const stateCandidate =
      typeof rawVisitStates[visitId] === 'string'
        ? rawVisitStates[visitId]
        : typeof rawRec === 'string'
          ? rawRec
          : typeof recObj?.state === 'string'
            ? recObj.state
            : typeof recObj?.status === 'string'
              ? recObj.status
              : recObj && typeof (recObj.choiceId ?? recObj.choice) === 'string'
                ? 'completed'
                : 'locked';

    let state: CampaignHomeVisitRecordState = VALID_VISIT_STATES.has(stateCandidate)
      ? (stateCandidate as CampaignHomeVisitRecordState)
      : 'locked';

    // Ensure unlocked home visits are at least available once their unlock mission is completed
    const unlockedByMission = visitDef ? completedMissionIds.includes(visitDef.unlockedAfterMissionId) : false;
    if (unlockedByMission && state === 'locked') {
      state = 'available';
    }

    const rawChoiceId =
      typeof recObj?.choiceId === 'string'
        ? recObj.choiceId.trim()
        : typeof recObj?.choice === 'string'
          ? recObj.choice.trim()
          : '';
    const choiceId = rawChoiceId || null;
    const rawSummary =
      typeof recObj?.choiceSummary === 'string'
        ? recObj.choiceSummary
        : typeof recObj?.summary === 'string'
          ? recObj.summary
          : null;
    const heardList = Array.isArray(recObj?.heardChoiceIds)
      ? recObj.heardChoiceIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      : [];
    const heardChoiceIds = dedupeStrings([...(choiceId ? [choiceId] : []), ...heardList]);
    const archived = state === 'completed' || state === 'declined' || Boolean(recObj?.archived);
    const archivedFromDecline = state === 'declined' || Boolean(recObj?.archivedFromDecline);

    homeVisitStates[visitId] = state;
    homeVisitRecords[visitId] = {
      visitId,
      visitIndex,
      state,
      archived,
      archivedFromDecline,
      archiveEndingHeard: state === 'completed' || Boolean(recObj?.archiveEndingHeard),
      choiceId,
      choiceSummary: rawSummary,
      heardChoiceIds,
      resolvedAtIso:
        state === 'completed' || state === 'declined'
          ? normalizeIsoTimestamp(recObj?.resolvedAtIso, updatedAtIso)
          : null,
      lastRevisitedAtIso: recObj?.lastRevisitedAtIso
        ? normalizeIsoTimestamp(recObj.lastRevisitedAtIso, updatedAtIso)
        : null,
      revisitCount: asNonNegativeInt(recObj?.revisitCount, 0),
    };
  }

  // Recompute standing earnedPlans deterministically from highest unlocked chapter
  const highestUnlocked = resolveHighestUnlockedChapterIndex(commandId, unlockedMissionIds);
  const earnedPlans = buildChapterPlansForMission(commandId, highestUnlocked);

  // Discoveries, archive items, broadcasts, story flags, one-time side-job rewards
  const discoveries = sanitizeDiscoveries(commandId, raw.discoveries, updatedAtIso, diagnostics);
  const rawArchive = raw.archiveItemIds ?? raw.archiveItems ?? raw.readArchives;
  const archiveItemIds = Array.isArray(rawArchive)
    ? dedupeStrings(rawArchive.filter((v): v is string => typeof v === 'string' && v.trim().length > 0))
    : [];
  const rawBroadcasts = raw.viewedBroadcastIds ?? raw.broadcasts;
  const viewedBroadcastIds = Array.isArray(rawBroadcasts)
    ? dedupeStrings(
        rawBroadcasts.filter(
          (v): v is CampaignBroadcastId => typeof v === 'string' && Boolean(getCampaignBroadcast(v, catalog))
        )
      )
    : [];
  const localStoryFlags = sanitizeStoryFlags(raw.localStoryFlags ?? raw.storyFlags ?? raw.flags);
  const rawPaid = raw.paidSideJobRewardIds ?? raw.paidRewards ?? raw.paidFavors;
  const paidSideJobRewardIds = Array.isArray(rawPaid)
    ? dedupeStrings(rawPaid.filter((v): v is string => typeof v === 'string' && v.trim().length > 0))
    : [];

  // Last freight manifest card (validate strictly against this command's road choices!)
  const rawCard = raw.lastFreightCard ?? raw.freightCard;
  const rawOptionId =
    typeof raw.chosenLiftOptionId === 'string'
      ? raw.chosenLiftOptionId.trim()
      : typeof raw.liftChoice === 'string'
        ? raw.liftChoice.trim()
        : isRecord(rawCard) && typeof rawCard.optionId === 'string'
          ? rawCard.optionId.trim()
          : '';

  let lastFreightCard: CampaignFreightManifestCard | null = null;
  let chosenLiftOptionId: string | null = null;
  if (rawOptionId) {
    const cardObj = isRecord(rawCard) ? rawCard : undefined;
    const built = buildFreightManifestCard(
      commandId,
      rawOptionId,
      {
        callsign: typeof cardObj?.callsign === 'string' ? cardObj.callsign : undefined,
        streetPhotoId: typeof cardObj?.streetPhotoId === 'string' ? cardObj.streetPhotoId : undefined,
        dockedAtIso: typeof cardObj?.dockedAtIso === 'string' ? cardObj.dockedAtIso : updatedAtIso,
        recordedAtIso: typeof cardObj?.recordedAtIso === 'string' ? cardObj.recordedAtIso : updatedAtIso,
        heardOptionIds: Array.isArray(cardObj?.heardOptionIds)
          ? cardObj.heardOptionIds.filter((v): v is string => typeof v === 'string')
          : undefined,
        replayCount: asNonNegativeInt(cardObj?.replayCount, 0),
      },
      catalog
    );
    if (built) {
      lastFreightCard = built;
      chosenLiftOptionId = built.optionId;
    } else {
      diagnostics.push({
        code: 'SANITIZED_INVALID_ENTRY',
        commandId,
        field: 'chosenLiftOptionId',
        message: `Rejected invalid or cross-command freight option "${rawOptionId}" on ${commandId}.`,
      });
    }
  }

  const missionNineId = makeMissionId(commandId, 9);
  const endingCompleted = inWar ? Boolean(missionRecords[missionNineId]?.war?.first.ending) : Boolean(lastFreightCard);
  const endingUnlocked = Boolean(raw.endingUnlocked) || completedMissionIds.includes(missionNineId) || endingCompleted;

  const activeRun = sanitizeActiveRun(
    commandId,
    raw.activeRun ?? raw.interruptedMission,
    difficulty,
    updatedAtIso,
    catalog,
    diagnostics
  );
  const activeCheckpoint = activeRun?.checkpoint ?? sanitizeCheckpointSnapshot(raw.activeCheckpoint);

  return {
    schemaVersion: CAMPAIGN_PROFILE_SCHEMA_VERSION,
    commandId,
    difficulty,
    unlockedMissionIds,
    completedMissionIds,
    homeVisitStates: homeVisitStates as Readonly<Record<CampaignHomeVisitId, CampaignHomeVisitRecordState>>,
    earnedPlans,
    localStoryFlags,
    paidSideJobRewardIds,
    chosenLiftOptionId,
    ...(activeCheckpoint ? { activeCheckpoint } : {}),
    isolatedFromOtherCommands: true,
    createdAtIso,
    updatedAtIso,
    missionRecords: missionRecords as Readonly<Record<CampaignMissionId, CampaignMissionRecord>>,
    homeVisitRecords: homeVisitRecords as Readonly<Record<CampaignHomeVisitId, CampaignHomeVisitRecord>>,
    discoveries,
    archiveItemIds,
    viewedBroadcastIds,
    endingUnlocked,
    endingCompleted,
    ...(raw.legendMemento === 'first' || raw.legendMemento === 'second' ? { legendMemento: raw.legendMemento } : {}),
    lastFreightCard,
    activeRun,
  };
}

function hydrateFullStore(
  rawStore: Record<string, unknown>,
  nowIso: string,
  catalog: CampaignCatalog,
  diagnostics: CampaignProfileDiagnostic[],
  archive = false
): CampaignProfileStore {
  const inWar = !archive && rawStore.campaignRevision === WAR_REVISION;
  // Historical snapshots never undergo interruption recovery. Stop after one level,
  // even if an imported record contains further nested archives.
  const legacyCampaign =
    inWar && isRecord(rawStore.legacyCampaign) && isRecord(rawStore.legacyCampaign.commands)
      ? hydrateFullStore(rawStore.legacyCampaign, nowIso, catalog, diagnostics, true)
      : undefined;
  const createdAtIso = normalizeIsoTimestamp(rawStore.createdAtIso, nowIso);
  const updatedAtIso = normalizeIsoTimestamp(rawStore.updatedAtIso, createdAtIso);
  const revision = asNonNegativeInt(rawStore.revision, 0);

  const rawCommandsMap = isRecord(rawStore.commands)
    ? rawStore.commands
    : isRecord(rawStore.factions)
      ? rawStore.factions
      : isRecord(rawStore.campaigns)
        ? rawStore.campaigns
        : null;

  const commandsByCanonical = new Map<CampaignCommandId, unknown>();
  if (rawCommandsMap) {
    for (const [key, val] of Object.entries(rawCommandsMap)) {
      const cmdId = normalizeCommandKey(key);
      if (cmdId) {
        commandsByCanonical.set(cmdId, val);
      } else {
        diagnostics.push({
          code: 'SANITIZED_INVALID_ENTRY',
          field: 'commands',
          message: `Dropped unknown command key "${key}" from campaign profile store.`,
        });
      }
    }
  } else {
    // Legacy flat single-command v0 shape: { commandId: 'ironbloom', victories: [...] }
    const singleCmd = normalizeCommandKey(rawStore.commandId ?? rawStore.faction);
    if (singleCmd) {
      commandsByCanonical.set(singleCmd, rawStore);
    }
  }

  const commands = {} as Record<CampaignCommandId, CampaignCommandProfileRecord>;
  for (const commandId of CAMPAIGN_COMMAND_ORDER) {
    commands[commandId] = hydrateCommandRecord(
      commandId,
      commandsByCanonical.get(commandId),
      nowIso,
      catalog,
      diagnostics,
      inWar
    );
  }

  const lastPlayedCandidate = normalizeCommandKey(
    rawStore.lastPlayedCommandId ?? rawStore.lastPlayedCommand ?? rawStore.lastCommand
  );
  const lastPlayedCommandId =
    lastPlayedCandidate ??
    CAMPAIGN_COMMAND_ORDER.find(
      (cid) =>
        commands[cid].completedMissionIds.length > 0 ||
        commands[cid].discoveries.length > 0 ||
        commands[cid].activeRun !== null
    ) ??
    null;

  // Older profiles tracked the original opening under the command that saw it.
  const saved = rawStore.worldPrologue;
  const watched =
    saved === 'complete' ||
    (saved === undefined &&
      CAMPAIGN_COMMAND_ORDER.some((id) => commands[id].viewedBroadcastIds.includes('opening-film')));
  const bookmark =
    isRecord(saved) &&
    typeof saved.sceneId === 'string' &&
    /^(?:of-0[1-6]-[a-z-]+|b1-0[1-4]-[a-z-]+|twelve-days)$/.test(saved.sceneId)
      ? { sceneId: saved.sceneId, cueIndex: asNonNegativeInt(saved.cueIndex) }
      : null;
  return {
    schemaVersion: CAMPAIGN_PROFILE_SCHEMA_VERSION,
    createdAtIso,
    updatedAtIso,
    revision,
    ...(inWar ? { campaignRevision: WAR_REVISION } : {}),
    ...(legacyCampaign ? { legacyCampaign } : {}),
    worldPrologue: watched ? 'complete' : bookmark,
    lastPlayedCommandId,
    commands,
  };
}

function looksLikeLegacyV0Store(obj: Record<string, unknown>): boolean {
  const versionField = obj.schemaVersion ?? obj.version;
  if (versionField === 0) return true;
  if (versionField !== undefined) return false;
  return Boolean(
    isRecord(obj.commands) ||
    isRecord(obj.factions) ||
    isRecord(obj.campaigns) ||
    normalizeCommandKey(obj.commandId ?? obj.faction) !== null
  );
}

interface SinglePayloadAttempt {
  readonly ok: boolean;
  readonly interruptedWrite: boolean;
  readonly migrated: boolean;
  readonly unwrapped: boolean;
  readonly sourceSchemaVersion: number | null;
  readonly sequence: number;
  readonly store?: CampaignProfileStore;
  readonly diagnostics: readonly CampaignProfileDiagnostic[];
}

function tryParseSinglePayload(raw: string, nowIso: string, catalog: CampaignCatalog): SinglePayloadAttempt {
  const diagnostics: CampaignProfileDiagnostic[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    diagnostics.push({
      code: 'MALFORMED_JSON',
      message: 'Stored campaign profile payload is not valid JSON (possibly truncated or corrupted).',
    });
    return {
      ok: false,
      interruptedWrite: true,
      migrated: false,
      unwrapped: false,
      sourceSchemaVersion: null,
      sequence: 0,
      diagnostics,
    };
  }

  if (!isRecord(parsed)) {
    diagnostics.push({
      code: 'INVALID_PAYLOAD',
      message: 'Stored campaign profile root must be a JSON object.',
    });
    return {
      ok: false,
      interruptedWrite: false,
      migrated: false,
      unwrapped: false,
      sourceSchemaVersion: null,
      sequence: 0,
      diagnostics,
    };
  }

  const record =
    parsed.format === CAMPAIGN_PROFILE_ENVELOPE_FORMAT && isRecord(parsed.payload) ? parsed.payload : parsed;
  if (record.campaignRevision !== undefined && record.campaignRevision !== WAR_REVISION) {
    diagnostics.push({
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      field: 'campaignRevision',
      message: 'Unsupported campaign edition.',
    });
    return {
      ok: false,
      interruptedWrite: false,
      migrated: false,
      unwrapped: false,
      sourceSchemaVersion: null,
      sequence: 0,
      diagnostics,
    };
  }

  // Case A: Persistence envelope
  if (parsed.format === CAMPAIGN_PROFILE_ENVELOPE_FORMAT) {
    if (
      parsed.envelopeVersion !== CAMPAIGN_PROFILE_ENVELOPE_VERSION ||
      parsed.schemaVersion !== CAMPAIGN_PROFILE_SCHEMA_VERSION
    ) {
      diagnostics.push({
        code: 'UNSUPPORTED_SCHEMA_VERSION',
        message: `Unsupported campaign profile envelope/schema version (envelope=${String(parsed.envelopeVersion)}, schema=${String(parsed.schemaVersion)}).`,
      });
      return {
        ok: false,
        interruptedWrite: false,
        migrated: false,
        unwrapped: false,
        sourceSchemaVersion: typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : null,
        sequence: 0,
        diagnostics,
      };
    }

    if (parsed.writeState === 'writing') {
      diagnostics.push({
        code: 'INTERRUPTED_WRITE',
        message: 'Campaign profile write was interrupted before commit; recovery from backup is required.',
      });
      return {
        ok: false,
        interruptedWrite: true,
        migrated: false,
        unwrapped: false,
        sourceSchemaVersion: CAMPAIGN_PROFILE_SCHEMA_VERSION,
        sequence: asNonNegativeInt(parsed.sequence, 0),
        diagnostics,
      };
    }

    if (parsed.writeState !== 'committed' || !isRecord(parsed.payload)) {
      diagnostics.push({
        code: 'INVALID_PAYLOAD',
        message: 'Campaign profile envelope is missing a committed payload.',
      });
      return {
        ok: false,
        interruptedWrite: true,
        migrated: false,
        unwrapped: false,
        sourceSchemaVersion: CAMPAIGN_PROFILE_SCHEMA_VERSION,
        sequence: 0,
        diagnostics,
      };
    }

    const expectedChecksum = computeCampaignPayloadChecksum(JSON.stringify(parsed.payload));
    if (typeof parsed.checksum !== 'string' || parsed.checksum !== expectedChecksum) {
      diagnostics.push({
        code: 'CHECKSUM_MISMATCH',
        message: 'Campaign profile payload failed integrity checksum verification.',
      });
      return {
        ok: false,
        interruptedWrite: true,
        migrated: false,
        unwrapped: false,
        sourceSchemaVersion: CAMPAIGN_PROFILE_SCHEMA_VERSION,
        sequence: asNonNegativeInt(parsed.sequence, 0),
        diagnostics,
      };
    }

    if (parsed.payload.schemaVersion !== CAMPAIGN_PROFILE_SCHEMA_VERSION) {
      diagnostics.push({
        code: 'UNSUPPORTED_SCHEMA_VERSION',
        message: `Unsupported payload schemaVersion ${String(parsed.payload.schemaVersion)}.`,
      });
      return {
        ok: false,
        interruptedWrite: false,
        migrated: false,
        unwrapped: false,
        sourceSchemaVersion: typeof parsed.payload.schemaVersion === 'number' ? parsed.payload.schemaVersion : null,
        sequence: 0,
        diagnostics,
      };
    }

    const store = hydrateFullStore(parsed.payload, nowIso, catalog, diagnostics);
    return {
      ok: true,
      interruptedWrite: false,
      migrated: false,
      unwrapped: false,
      sourceSchemaVersion: CAMPAIGN_PROFILE_SCHEMA_VERSION,
      sequence: Math.max(store.revision, asNonNegativeInt(parsed.sequence, store.revision)),
      store,
      diagnostics,
    };
  }

  // Case B: Unwrapped v1 CampaignProfileStore
  if (parsed.schemaVersion === CAMPAIGN_PROFILE_SCHEMA_VERSION && isRecord(parsed.commands)) {
    diagnostics.push({
      code: 'UNWRAPPED_LEGACY_ENVELOPE',
      message: 'Loaded unwrapped v1 campaign profile store; upgrading to checksummed persistence envelope.',
    });
    const store = hydrateFullStore(parsed, nowIso, catalog, diagnostics);
    return {
      ok: true,
      interruptedWrite: false,
      migrated: false,
      unwrapped: true,
      sourceSchemaVersion: CAMPAIGN_PROFILE_SCHEMA_VERSION,
      sequence: store.revision,
      store,
      diagnostics,
    };
  }

  // Case C: Legacy v0 (version 0 or unversioned legacy format) -> migrate to v1
  if (looksLikeLegacyV0Store(parsed)) {
    diagnostics.push({
      code: 'MIGRATED_FROM_V0',
      message: 'Migrated legacy v0 campaign profile store to schemaVersion 1.',
    });
    const store = hydrateFullStore(parsed, nowIso, catalog, diagnostics);
    const migratedStore: CampaignProfileStore = {
      ...store,
      updatedAtIso: nowIso,
      revision: Math.max(1, store.revision + 1),
    };
    return {
      ok: true,
      interruptedWrite: false,
      migrated: true,
      unwrapped: false,
      sourceSchemaVersion: 0,
      sequence: migratedStore.revision,
      store: migratedStore,
      diagnostics,
    };
  }

  // Case D: Unknown/future schemaVersion or unrelated object
  const versionField = parsed.schemaVersion ?? parsed.version;
  if (versionField !== undefined) {
    diagnostics.push({
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      message: `Unsupported campaign profile schema version "${String(versionField)}".`,
    });
    return {
      ok: false,
      interruptedWrite: false,
      migrated: false,
      unwrapped: false,
      sourceSchemaVersion: typeof versionField === 'number' ? versionField : null,
      sequence: 0,
      diagnostics,
    };
  }

  diagnostics.push({
    code: 'INVALID_PAYLOAD',
    message: 'Stored campaign profile object does not match any supported schema.',
  });
  return {
    ok: false,
    interruptedWrite: false,
    migrated: false,
    unwrapped: false,
    sourceSchemaVersion: null,
    sequence: 0,
    diagnostics,
  };
}

function finalizeInterruptedRuns(
  store: CampaignProfileStore,
  markInterrupted: boolean,
  diagnostics: CampaignProfileDiagnostic[]
): { readonly store: CampaignProfileStore; readonly interruptedCommands: readonly CampaignCommandId[] } {
  if (!markInterrupted) {
    const active = CAMPAIGN_COMMAND_ORDER.filter((cid) => store.commands[cid].activeRun !== null);
    return { store, interruptedCommands: active };
  }
  const marked = markActiveRunsInterrupted(store);
  for (const cid of marked.interruptedCommands) {
    const scenarioId = marked.store.commands[cid].activeRun?.scenarioId ?? 'unknown';
    diagnostics.push({
      code: 'INTERRUPTED_RUN_DETECTED',
      commandId: cid,
      field: 'activeRun',
      message: `Detected interrupted campaign run "${scenarioId}" on command "${cid}"; prior committed progress is intact.`,
    });
  }
  return marked;
}

/**
 * Parses, verifies, migrates, and recovers a persisted 5-command campaign profile store.
 * Never throws on malformed, truncated, unsupported, or interrupted inputs.
 */
export function parseAndMigrateCampaignProfiles(
  rawPrimary: string | null | undefined,
  options: ParseCampaignProfilesOptions = {}
): CampaignProfileParseResult {
  const nowIso = normalizeIsoTimestamp(options.nowIso, DEFAULT_PROFILE_TIMESTAMP_ISO);
  const catalog = options.catalog ?? CAMPAIGN_CATALOG;
  const markInterrupted = options.markInterruptedRuns !== false;
  const hasPrimary = typeof rawPrimary === 'string' && rawPrimary.trim().length > 0;
  const hasBackup = typeof options.rawBackup === 'string' && options.rawBackup.trim().length > 0;

  if (!hasPrimary && !hasBackup) {
    return {
      status: 'fresh',
      store: createFreshCampaignProfileStore(nowIso),
      sourceSchemaVersion: null,
      sequence: 0,
      diagnostics: [
        { code: 'EMPTY_STORAGE', message: 'No persisted campaign profiles found; initialized fresh 5-command store.' },
      ],
      interruptedCommands: [],
      needsPersist: false,
    };
  }

  const diagnostics: CampaignProfileDiagnostic[] = [];
  if (hasPrimary) {
    const primaryAttempt = tryParseSinglePayload(rawPrimary, nowIso, catalog);
    diagnostics.push(...primaryAttempt.diagnostics);
    if (primaryAttempt.ok && primaryAttempt.store) {
      const finalized = finalizeInterruptedRuns(primaryAttempt.store, markInterrupted, diagnostics);
      const status: CampaignProfileLoadStatus = primaryAttempt.migrated
        ? 'migrated'
        : finalized.interruptedCommands.length > 0
          ? 'interrupted_run'
          : 'loaded';
      const hadSanitization = primaryAttempt.diagnostics.some((d) => d.code === 'SANITIZED_INVALID_ENTRY');
      return {
        status,
        store: finalized.store,
        sourceSchemaVersion: primaryAttempt.sourceSchemaVersion,
        sequence: primaryAttempt.sequence,
        diagnostics,
        interruptedCommands: finalized.interruptedCommands,
        needsPersist:
          primaryAttempt.migrated ||
          primaryAttempt.unwrapped ||
          hadSanitization ||
          finalized.interruptedCommands.length > 0,
      };
    }

    // Primary failed: attempt atomic rollback from committed backup
    if (hasBackup && options.rawBackup) {
      const backupAttempt = tryParseSinglePayload(options.rawBackup, nowIso, catalog);
      if (backupAttempt.ok && backupAttempt.store) {
        diagnostics.push(...backupAttempt.diagnostics);
        diagnostics.push({
          code: 'RECOVERED_FROM_BACKUP',
          message: 'Restored intact campaign profiles from the last committed backup envelope.',
        });
        const finalized = finalizeInterruptedRuns(backupAttempt.store, markInterrupted, diagnostics);
        return {
          status: primaryAttempt.interruptedWrite ? 'recovered_interrupted_write' : 'recovered_invalid',
          store: finalized.store,
          sourceSchemaVersion: backupAttempt.sourceSchemaVersion,
          sequence: backupAttempt.sequence,
          diagnostics,
          interruptedCommands: finalized.interruptedCommands,
          needsPersist: true,
          quarantinedRaw: rawPrimary,
        };
      }
    }

    // Both primary and backup unusable -> quarantine and recover to clean fresh store
    diagnostics.push({
      code: 'QUARANTINED_CORRUPT_RECORD',
      message: 'Quarantined unreadable campaign profile payload and initialized a clean 5-command store.',
    });
    return {
      status: 'recovered_invalid',
      store: createFreshCampaignProfileStore(nowIso),
      sourceSchemaVersion: primaryAttempt.sourceSchemaVersion,
      sequence: 0,
      diagnostics,
      interruptedCommands: [],
      needsPersist: true,
      quarantinedRaw: rawPrimary,
    };
  }

  // Primary missing, backup present (e.g. primary removed mid-write)
  const backupAttempt = tryParseSinglePayload(options.rawBackup!, nowIso, catalog);
  diagnostics.push(...backupAttempt.diagnostics);
  if (backupAttempt.ok && backupAttempt.store) {
    diagnostics.push({
      code: 'RECOVERED_FROM_BACKUP',
      message: 'Primary campaign profile missing; restored from committed backup.',
    });
    const finalized = finalizeInterruptedRuns(backupAttempt.store, markInterrupted, diagnostics);
    return {
      status: 'recovered_interrupted_write',
      store: finalized.store,
      sourceSchemaVersion: backupAttempt.sourceSchemaVersion,
      sequence: backupAttempt.sequence,
      diagnostics,
      interruptedCommands: finalized.interruptedCommands,
      needsPersist: true,
    };
  }

  diagnostics.push({
    code: 'QUARANTINED_CORRUPT_RECORD',
    message: 'Backup campaign profile was unreadable; initialized a clean 5-command store.',
  });
  return {
    status: 'recovered_invalid',
    store: createFreshCampaignProfileStore(nowIso),
    sourceSchemaVersion: backupAttempt.sourceSchemaVersion,
    sequence: 0,
    diagnostics,
    interruptedCommands: [],
    needsPersist: true,
    quarantinedRaw: options.rawBackup ?? undefined,
  };
}
