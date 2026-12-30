import type { CampaignCommandId, CampaignDifficultyId, CampaignMissionIndex } from '../types.js';
import type { Plan } from './book.js';

export const WAR_REVISION = 'dead-weight/1' as const;
export type WarFlags = Readonly<Record<string, string | number | boolean>>;

export interface WarVictory {
  readonly at: string;
  readonly difficulty: CampaignDifficultyId;
  readonly duration: number | null;
  readonly flags: WarFlags;
  readonly ending?: Plan;
}

/** Store the first run and most recent replay separately. A second ending stays unlocked
 * even if a third playthrough goes back to the first ending. No simulation snapshots here. */
export interface WarMissionHistory {
  readonly first: WarVictory;
  readonly replay?: WarVictory;
  readonly endings?: Readonly<Partial<Record<Plan, WarVictory>>>;
}

export function operationCode(command: CampaignCommandId, chapter: number): string {
  return command[0].toUpperCase() + chapter;
}

/** Only authored outcomes cross a mission boundary. No actor IDs, current positions, hidden
 * enemies, discovery or objective flags carry to a replay, checkpoint or neighboring chapter. */
export function resultFlags(
  command: CampaignCommandId,
  first: number,
  last: number,
  raw: unknown
): Record<string, boolean | number | string> {
  const out: Record<string, boolean | number | string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const prefix = command[0].toUpperCase();
  for (const [key, value] of Object.entries(raw)) {
    const plan = /^dw:plan:([IGCAR])(\d)$/.exec(key);
    const match = plan ?? /^dw:result:([IGCAR])(\d):[a-zA-Z0-9_-]{1,48}$/.exec(key);
    if (!match || match[1] !== prefix || Number(match[2]) < first || Number(match[2]) > last) continue;
    if (plan && value !== 'A' && value !== 'B') continue;
    if (
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value)) ||
      (typeof value === 'string' && value.length <= 120)
    )
      out[key] = value;
  }
  return out;
}

function object(raw: unknown): raw is Record<string, unknown> {
  return !!raw && typeof raw === 'object' && !Array.isArray(raw);
}

function readVictory(command: CampaignCommandId, chapter: CampaignMissionIndex, raw: unknown): WarVictory | undefined {
  if (!object(raw) || !object(raw.flags) || typeof raw.at !== 'string' || !Number.isFinite(Date.parse(raw.at))) return;
  if (raw.difficulty !== 'gentle' && raw.difficulty !== 'standard' && raw.difficulty !== 'hard') return;
  if (chapter === 9 && raw.ending !== 'A' && raw.ending !== 'B') return;
  const flags = resultFlags(command, 1, chapter, raw.flags);
  const duration =
    typeof raw.duration === 'number' && Number.isFinite(raw.duration) && raw.duration >= 0 ? raw.duration : null;
  const result = { at: raw.at, difficulty: raw.difficulty as CampaignDifficultyId, duration, flags };
  return chapter === 9 ? { ...result, ending: raw.ending as Plan } : result;
}

export function readWarHistory(
  command: CampaignCommandId,
  chapter: CampaignMissionIndex,
  raw: unknown
): WarMissionHistory | undefined {
  if (!object(raw)) return;
  const first = readVictory(command, chapter, raw.first);
  if (!first) return;
  const replay = readVictory(command, chapter, raw.replay);
  const history = { first, ...(replay ? { replay } : {}) };
  if (chapter !== 9) return history;
  const endings: Partial<Record<Plan, WarVictory>> = {};
  for (const key of ['A', 'B'] as const) {
    const saved = object(raw.endings) ? readVictory(command, chapter, raw.endings[key]) : undefined;
    if (first.ending === key) endings[key] = first;
    else if (saved?.ending === key) endings[key] = saved;
    else if (replay?.ending === key) endings[key] = replay;
  }
  return { ...history, endings };
}
