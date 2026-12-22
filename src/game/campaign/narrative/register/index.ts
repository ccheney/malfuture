/**
 * Unified campaign script register and player-safe query API (Issue #327).
 *
 * Player-facing lookups hard-filter on `audience === 'player' && availableToPlayers === true`
 * so author-only notes can never leak to runtime UI or localization pipelines.
 */

import type {
  CampaignChapterId,
  CampaignCommandId,
  ScriptEntry,
  ScriptRegisterFilter,
  TrackedContinuityAnchorId,
} from '../types.js';
import { AURELIA_SCRIPT_ENTRIES } from './aurelia.js';
import { CHITIN_SCRIPT_ENTRIES } from './chitin.js';
import { GLASSBONE_SCRIPT_ENTRIES } from './glassbone.js';
import { IRONBLOOM_SCRIPT_ENTRIES } from './ironbloom.js';
import { RUSTBORN_SCRIPT_ENTRIES } from './rustborn.js';
import { SHARED_SCRIPT_ENTRIES } from './shared.js';

export {
  AURELIA_SCRIPT_ENTRIES,
  CHITIN_SCRIPT_ENTRIES,
  GLASSBONE_SCRIPT_ENTRIES,
  IRONBLOOM_SCRIPT_ENTRIES,
  RUSTBORN_SCRIPT_ENTRIES,
  SHARED_SCRIPT_ENTRIES,
};

export const COMMAND_SCRIPT_REGISTERS: Readonly<Record<CampaignCommandId, readonly ScriptEntry[]>> = Object.freeze({
  ironbloom: IRONBLOOM_SCRIPT_ENTRIES,
  glassbone: GLASSBONE_SCRIPT_ENTRIES,
  chitin: CHITIN_SCRIPT_ENTRIES,
  aurelia: AURELIA_SCRIPT_ENTRIES,
  rustborn: RUSTBORN_SCRIPT_ENTRIES,
});

export const CAMPAIGN_SCRIPT_REGISTER: readonly ScriptEntry[] = Object.freeze([
  ...SHARED_SCRIPT_ENTRIES,
  ...IRONBLOOM_SCRIPT_ENTRIES,
  ...GLASSBONE_SCRIPT_ENTRIES,
  ...CHITIN_SCRIPT_ENTRIES,
  ...AURELIA_SCRIPT_ENTRIES,
  ...RUSTBORN_SCRIPT_ENTRIES,
]);

export const SCRIPT_ENTRY_BY_ID: ReadonlyMap<string, ScriptEntry> = new Map(
  CAMPAIGN_SCRIPT_REGISTER.map((entry) => [entry.id, entry])
);

export function isEntryPlayerVisible(entry: ScriptEntry): boolean {
  return entry.audience === 'player' && entry.availableToPlayers === true;
}

export function getPlayerVisibleScriptEntries(filter?: ScriptRegisterFilter): readonly ScriptEntry[] {
  const out: ScriptEntry[] = [];
  for (const entry of CAMPAIGN_SCRIPT_REGISTER) {
    if (!isEntryPlayerVisible(entry)) continue;
    if (filter?.command !== undefined && entry.command !== filter.command) continue;
    if (filter?.chapterId !== undefined && entry.chapterId !== filter.chapterId) continue;
    if (filter?.day !== undefined && entry.day !== filter.day) continue;
    if (filter?.kind !== undefined && entry.kind !== filter.kind) continue;
    if (filter?.speakerId !== undefined && entry.speakerId !== filter.speakerId) continue;
    if (filter?.anchorId !== undefined && !(entry.trackedAnchors ?? []).includes(filter.anchorId)) continue;
    out.push(entry);
  }
  return out;
}

export function getPlayerScriptEntryById(id: string): ScriptEntry | undefined {
  const entry = SCRIPT_ENTRY_BY_ID.get(id);
  return entry && isEntryPlayerVisible(entry) ? entry : undefined;
}

export function getScriptEntriesForChapter(chapterId: CampaignChapterId): readonly ScriptEntry[] {
  return getPlayerVisibleScriptEntries({ chapterId });
}

export function getScriptEntriesForCommand(command: CampaignCommandId, includeShared = false): readonly ScriptEntry[] {
  return CAMPAIGN_SCRIPT_REGISTER.filter(
    (entry) =>
      isEntryPlayerVisible(entry) && (entry.command === command || (includeShared && entry.command === 'shared'))
  );
}

export function getScriptEntriesForAnchor(anchorId: TrackedContinuityAnchorId): readonly ScriptEntry[] {
  return getPlayerVisibleScriptEntries({ anchorId });
}

export function getScriptRegisterStats(): Readonly<{
  totalEntries: number;
  playerVisibleEntries: number;
  totalVariants: number;
  distinctSpeakers: number;
  distinctChapters: number;
}> {
  const speakers = new Set<string>();
  const chapters = new Set<string>();
  let playerVisibleEntries = 0;
  let totalVariants = 0;
  for (const entry of CAMPAIGN_SCRIPT_REGISTER) {
    if (isEntryPlayerVisible(entry)) playerVisibleEntries += 1;
    speakers.add(entry.speakerId);
    chapters.add(entry.chapterId);
    for (const v of entry.variants) {
      totalVariants += 1;
      speakers.add(v.speakerId);
    }
  }
  return Object.freeze({
    totalEntries: CAMPAIGN_SCRIPT_REGISTER.length,
    playerVisibleEntries,
    totalVariants,
    distinctSpeakers: speakers.size,
    distinctChapters: chapters.size,
  });
}
