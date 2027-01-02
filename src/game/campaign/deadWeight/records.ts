import { earnedMemento } from '../../legendRoster.js';
export { mustPreserveCampaign } from '../profileMigrations.js';
import {
  createFreshCommandProfile,
  declineHomeVisit,
  listCommandMissionIds,
  markActiveRunsInterrupted,
  recordHomeVisitChoice,
  recordMissionVictory,
  resolveHighestUnlockedChapterIndex,
  resolveHistoricalChapterPlans,
  type CampaignCommandProfileRecord,
  type CampaignProfileStore,
  type RecordMissionVictoryInput,
  type RecordMissionVictoryResult,
} from '../profiles.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  makeMissionId,
  type CampaignCommandId,
  type CampaignHomeVisitId,
  type CampaignMissionIndex,
} from '../types.js';
import { operationFor, type Plan } from './book.js';
import { operationCode, resultFlags, WAR_REVISION, type WarMissionHistory, type WarVictory } from './history.js';
import { homeForChapter, visitForId, type WarHomeChoice } from './preparations.js';

/** Fork at the story boundary, never the serialization boundary. The entire prior record,
 * including the last viable old save, travels in the same atomic write as the new one.
 * Migrated access is independent of the nine new battle results. */
export function openWarStore(store: CampaignProfileStore): CampaignProfileStore {
  if (store.campaignRevision === WAR_REVISION) return store;
  const commands = { ...store.commands };
  let prior = store.revision > 0 || store.worldPrologue !== null;
  for (const id of CAMPAIGN_COMMAND_ORDER) {
    const old = store.commands[id];
    const highest = resolveHighestUnlockedChapterIndex(id, old.unlockedMissionIds);
    const style = old.legendMemento ?? earnedMemento(old);
    prior ||= Boolean(
      old.completedMissionIds.length ||
      highest > 1 ||
      old.activeRun ||
      old.activeCheckpoint ||
      style ||
      old.discoveries.length
    );
    commands[id] = {
      ...createFreshCommandProfile(id, store.updatedAtIso),
      difficulty: old.difficulty,
      ...(style ? { legendMemento: style } : {}),
      unlockedMissionIds: listCommandMissionIds(id).slice(0, highest),
      earnedPlans: resolveHistoricalChapterPlans(id, highest),
    };
  }
  return {
    ...store,
    commands,
    worldPrologue: null,
    campaignRevision: WAR_REVISION,
    revision: store.revision + 1,
    ...(prior ? { legacyCampaign: store } : {}),
  };
}

export function warHistory(
  profile: CampaignCommandProfileRecord,
  chapter: CampaignMissionIndex
): WarMissionHistory | undefined {
  return profile.missionRecords[makeMissionId(profile.commandId, chapter)]?.war;
}

/** A replay fork inherits the entire branch that produced it. Jumping over a gap in
 * migrated chapter access starts with standard forces, never invented victories. */
export function warCarryover(
  profile: CampaignCommandProfileRecord,
  chapter: CampaignMissionIndex,
  fork = false
): Record<string, boolean | number | string> {
  if (chapter === 1) return {};
  const last = warHistory(profile, (chapter - 1) as CampaignMissionIndex);
  const previous = fork ? last?.replay : last?.first;
  const flags = { ...previous?.flags };
  const home = homeForChapter(profile.commandId, chapter);
  const choice = home && profile.homeVisitRecords[home.id]?.choiceId;
  if (choice === 'A' || choice === 'B') flags['dw:home'] = choice;
  return flags;
}

export type WarVictoryInput = RecordMissionVictoryInput & {
  readonly fork?: boolean;
  readonly ending?: Plan;
};

export function recordWarVictory(original: CampaignProfileStore, input: WarVictoryInput): RecordMissionVictoryResult {
  const store = openWarStore(original);
  const operation = operationFor(input.missionId);
  if (!operation) throw new Error('Unknown operation.');
  const { commandId, index, id } = operation;
  const profile = store.commands[commandId];
  const final = index === 9;
  if (final && input.ending !== 'A' && input.ending !== 'B') throw new Error('The final order has not resolved.');
  const fork = input.fork ?? profile.activeRun?.warFork ?? false;
  if (fork && (index === 1 || !warHistory(profile, (index - 1) as CampaignMissionIndex)?.replay))
    throw new Error('No replay result for the preceding operation.');
  const won = recordMissionVictory(store, { ...input, storyFlags: undefined });
  const rec = won.profile.missionRecords[id];
  const carried = resultFlags(commandId, 1, index - 1, warCarryover(profile, index, fork));
  // A crew can only return from the immediately preceding battle.
  for (const key of Object.keys(carried)) if (/:crew\d+$/.test(key)) delete carried[key];
  const own = resultFlags(commandId, index, index, input.storyFlags);
  if (final && input.ending) own['dw:plan:' + operationCode(commandId, index)] = input.ending;
  const victory: WarVictory = {
    at: won.profile.updatedAtIso,
    difficulty: input.difficulty ?? profile.difficulty,
    duration:
      typeof input.durationSec === 'number' && Number.isFinite(input.durationSec) && input.durationSec >= 0
        ? Math.round(input.durationSec * 10) / 10
        : null,
    flags: { ...carried, ...own },
    ...(final ? { ending: input.ending } : {}),
  };
  const war: WarMissionHistory = {
    first: rec.war?.first ?? victory,
    ...(rec.war ? { replay: victory } : {}),
    ...(final && input.ending
      ? {
          endings: { ...rec.war?.endings, [input.ending]: rec.war?.endings?.[input.ending] ?? victory },
        }
      : {}),
  };
  const next: CampaignCommandProfileRecord = {
    ...won.profile,
    missionRecords: { ...won.profile.missionRecords, [id]: { ...rec, war } },
    localStoryFlags: rec.war ? profile.localStoryFlags : { ...profile.localStoryFlags, ...own },
    ...(final
      ? {
          endingCompleted: true,
          legendMemento: profile.legendMemento ?? (input.ending === 'A' ? 'first' : 'second'),
        }
      : {}),
  };
  return {
    ...won,
    profile: next,
    store: { ...won.store, commands: { ...won.store.commands, [commandId]: next } },
  };
}

/** Preparing at the desk and preparing in the district share this single commit. A
 * post-victory visit is archived once, and a later walk cannot change the equipment. */
export function chooseWarHome(
  original: CampaignProfileStore,
  visitId: CampaignHomeVisitId,
  choice: WarHomeChoice,
  timestampIso: string
): CampaignProfileStore {
  const store = openWarStore(original);
  const visit = visitForId(visitId);
  if (!visit) throw new Error('Unknown district.');
  const profile = store.commands[visit.commandId];
  const state = profile.homeVisitStates[visitId];
  if (state === 'completed' || state === 'declined') return store;
  if (choice === 'skip') return declineHomeVisit(store, { visitId, timestampIso }).store;
  const selected = visit.choices[choice];
  return recordHomeVisitChoice(store, {
    visitId,
    timestampIso,
    choiceId: choice,
    choiceSummary: selected.title + ' · ' + selected.effect,
  }).store;
}

export function hasWarAccess(store: CampaignProfileStore, command: CampaignCommandId): boolean {
  const current = store.commands[command];
  return (
    current.endingCompleted ||
    Boolean(current.legendMemento) ||
    Boolean(store.legacyCampaign?.commands[command]?.endingCompleted)
  );
}

/** Failed writes and protected saves can both keep playing in this session.
 * A protected record never participates in a write to a compatible save.
 * Pending changes carry their last durable base for per-command recovery. */
interface PendingRecord {
  readonly store: CampaignProfileStore;
  readonly base?: CampaignProfileStore;
}
const transientRecords = new WeakMap<object, PendingRecord>();

function sameCommand(a: CampaignCommandProfileRecord, b: CampaignCommandProfileRecord) {
  if (a === b) return true;
  if (a.updatedAtIso !== b.updatedAtIso || a.activeRun?.checkpointBundle !== b.activeRun?.checkpointBundle)
    return false;
  // Hydration can reorder fields and annotate interrupted runs. Compare data,
  // never a newly constructed object identity or envelope sequence alone.
  const canonical = (record: CampaignCommandProfileRecord) =>
    JSON.stringify(record, (_key, value: unknown) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
        : value
    );
  return canonical(a) === canonical(b);
}

export function readTransientCampaign(
  storage: object,
  durable?: CampaignProfileStore
): CampaignProfileStore | undefined {
  const pending = transientRecords.get(storage);
  if (!pending || !durable) return pending?.store;
  const { store, base } = pending;
  if (!base) return;
  const current = openWarStore(durable);
  const commands = { ...current.commands };
  const old = markActiveRunsInterrupted(base).store.commands;
  const now = markActiveRunsInterrupted(current).store.commands;
  const accepted = new Set<CampaignCommandId>();
  for (const id of CAMPAIGN_COMMAND_ORDER) {
    if (store.commands[id] === base.commands[id]) continue;
    // A missing first save generates a different creation timestamp each time.
    const blank = !current.legacyCampaign && current.revision === 1 && !current.lastPlayedCommandId;
    if (!blank && !sameCommand(old[id], now[id])) continue;
    accepted.add(id);
    commands[id] = store.commands[id];
  }
  const worldPrologue = store.worldPrologue === 'complete' ? 'complete' : current.worldPrologue;
  if (!accepted.size && worldPrologue === current.worldPrologue) return;
  return {
    ...current,
    commands,
    worldPrologue,
    lastPlayedCommandId:
      store.lastPlayedCommandId && accepted.has(store.lastPlayedCommandId)
        ? store.lastPlayedCommandId
        : current.lastPlayedCommandId,
    updatedAtIso: store.updatedAtIso > current.updatedAtIso ? store.updatedAtIso : current.updatedAtIso,
    revision: Math.max(store.revision, current.revision + 1),
  };
}
export function writeTransientCampaign(
  storage: object,
  store: CampaignProfileStore,
  base?: CampaignProfileStore
): void {
  transientRecords.set(storage, { store, base });
}
export function clearTransientCampaign(storage: object, committed: CampaignProfileStore): void {
  const pending = transientRecords.get(storage);
  if (pending && pending.store.revision <= committed.revision) transientRecords.delete(storage);
}
