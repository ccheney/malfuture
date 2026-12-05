/**
 * Lightweight Local Skirmish Match History (`src/ui/matchHistory.ts`).
 *
 * Tracks wins and matches played per faction and AI difficulty in `localStorage`
 * under `postflesh.matchHistory.v1`, with a Node-safe in-memory fallback.
 * Strictly UI-layer only (never imported by `src/game/`).
 */

import { FACTIONS, AI_DIFFICULTIES } from '../game/config.js';

export const MATCH_HISTORY_STORAGE_KEY = 'postflesh.matchHistory.v1';

export interface MatchHistoryStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
}

export interface MatchHistoryRecord {
  matches: number;
  wins: number;
}

export interface MatchHistoryState {
  version: 1;
  totalMatches: number;
  totalWins: number;
  byFaction: Record<string, MatchHistoryRecord>;
  byDifficulty: Record<string, MatchHistoryRecord>;
  lastPlayedAt: number | null;
}

export interface RecordMatchResultInput {
  victory: boolean;
  faction: string;
  difficulty?: string | null;
  playedAt?: number;
}

export interface MatchHistoryBadgeView {
  text: string;
  title: string;
  hasMatches: boolean;
}

const memoryFallbackStore = new Map<string, string>();

const memoryFallbackStorage: MatchHistoryStorageLike = {
  getItem: (key: string) => (memoryFallbackStore.has(key) ? (memoryFallbackStore.get(key) ?? null) : null),
  setItem: (key: string, value: string) => {
    memoryFallbackStore.set(key, String(value));
  },
  removeItem: (key: string) => {
    memoryFallbackStore.delete(key);
  },
};

export function clearMatchHistoryMemoryFallback(): void {
  memoryFallbackStore.clear();
}

export function createDefaultMatchHistory(): MatchHistoryState {
  return {
    version: 1,
    totalMatches: 0,
    totalWins: 0,
    byFaction: {},
    byDifficulty: {},
    lastPlayedAt: null,
  };
}

function resolveStorage(explicitStorage?: MatchHistoryStorageLike | null): MatchHistoryStorageLike {
  if (explicitStorage) return explicitStorage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Accessing window.localStorage can throw SecurityError in sandboxed frames
  }
  try {
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    if (desc && 'value' in desc && desc.value) {
      return desc.value as MatchHistoryStorageLike;
    }
  } catch {
    // Fall through to in-memory store
  }
  return memoryFallbackStorage;
}

function normalizeCount(raw: unknown): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function normalizeRecordMap(raw: unknown): Record<string, MatchHistoryRecord> {
  const out: Record<string, MatchHistoryRecord> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const id = String(key || '')
      .trim()
      .toLowerCase();
    if (!id || !val || typeof val !== 'object') continue;
    const rec = val as Partial<MatchHistoryRecord>;
    const matches = normalizeCount(rec.matches);
    const wins = Math.min(matches, normalizeCount(rec.wins));
    if (matches > 0) {
      out[id] = { matches, wins };
    }
  }
  return out;
}

export function loadMatchHistory(storage?: MatchHistoryStorageLike | null): MatchHistoryState {
  const store = resolveStorage(storage);
  try {
    const raw = store.getItem(MATCH_HISTORY_STORAGE_KEY);
    if (!raw) return createDefaultMatchHistory();
    const parsed = JSON.parse(raw) as Partial<MatchHistoryState> | null;
    if (!parsed || typeof parsed !== 'object') return createDefaultMatchHistory();
    const totalMatches = normalizeCount(parsed.totalMatches);
    const totalWins = Math.min(totalMatches, normalizeCount(parsed.totalWins));
    const lastPlayedRaw = Number(parsed.lastPlayedAt);
    return {
      version: 1,
      totalMatches,
      totalWins,
      byFaction: normalizeRecordMap(parsed.byFaction),
      byDifficulty: normalizeRecordMap(parsed.byDifficulty),
      lastPlayedAt: Number.isFinite(lastPlayedRaw) && lastPlayedRaw > 0 ? lastPlayedRaw : null,
    };
  } catch {
    return createDefaultMatchHistory();
  }
}

function persistMatchHistory(state: MatchHistoryState, storage?: MatchHistoryStorageLike | null): MatchHistoryState {
  const store = resolveStorage(storage);
  const serialized = JSON.stringify(state);
  try {
    store.setItem(MATCH_HISTORY_STORAGE_KEY, serialized);
  } catch {
    try {
      memoryFallbackStorage.setItem(MATCH_HISTORY_STORAGE_KEY, serialized);
    } catch {
      // No-op
    }
  }
  return state;
}

export function recordMatchResult(
  input: RecordMatchResultInput,
  storage?: MatchHistoryStorageLike | null
): MatchHistoryState {
  const store = resolveStorage(storage);
  const current = loadMatchHistory(store);
  const won = Boolean(input.victory);
  const factionKey = String(input.faction || 'ironbloom')
    .trim()
    .toLowerCase();
  const diffKey = input.difficulty ? String(input.difficulty).trim().toLowerCase() : '';

  const nextFactionMap: Record<string, MatchHistoryRecord> = { ...current.byFaction };
  if (factionKey) {
    const prev = nextFactionMap[factionKey] ?? { matches: 0, wins: 0 };
    nextFactionMap[factionKey] = {
      matches: prev.matches + 1,
      wins: prev.wins + (won ? 1 : 0),
    };
  }

  const nextDiffMap: Record<string, MatchHistoryRecord> = { ...current.byDifficulty };
  if (diffKey) {
    const prev = nextDiffMap[diffKey] ?? { matches: 0, wins: 0 };
    nextDiffMap[diffKey] = {
      matches: prev.matches + 1,
      wins: prev.wins + (won ? 1 : 0),
    };
  }

  const next: MatchHistoryState = {
    version: 1,
    totalMatches: current.totalMatches + 1,
    totalWins: current.totalWins + (won ? 1 : 0),
    byFaction: nextFactionMap,
    byDifficulty: nextDiffMap,
    lastPlayedAt: typeof input.playedAt === 'number' && Number.isFinite(input.playedAt) ? input.playedAt : Date.now(),
  };
  return persistMatchHistory(next, store);
}

export function resetMatchHistory(storage?: MatchHistoryStorageLike | null): MatchHistoryState {
  return persistMatchHistory(createDefaultMatchHistory(), storage);
}

export function formatMatchHistoryBadge(
  state: MatchHistoryState,
  selectedFaction?: string | null,
  selectedDifficulty?: string | null
): MatchHistoryBadgeView {
  if (!state || state.totalMatches <= 0) {
    return {
      text: 'RECORD 0W · 0M',
      title: 'Local skirmish history — complete a match to track wins by faction and AI difficulty.',
      hasMatches: false,
    };
  }

  const losses = Math.max(0, state.totalMatches - state.totalWins);
  const parts: string[] = [`${state.totalWins}W–${losses}L`];

  const facKey = selectedFaction ? selectedFaction.trim().toLowerCase() : '';
  const facRec = facKey && facKey !== 'random' ? state.byFaction[facKey] : undefined;
  if (facRec) {
    const facShort = FACTIONS[facKey]?.shortName || facKey.toUpperCase();
    parts.push(`${facShort} ${facRec.wins}W/${facRec.matches}M`);
  } else {
    const diffKey = selectedDifficulty ? selectedDifficulty.trim().toLowerCase() : '';
    const diffRec = diffKey ? state.byDifficulty[diffKey] : undefined;
    if (diffRec) {
      const diffLabel =
        (AI_DIFFICULTIES as Record<string, { label?: string }>)[diffKey]?.label?.toUpperCase() || diffKey.toUpperCase();
      parts.push(`${diffLabel} ${diffRec.wins}W/${diffRec.matches}M`);
    } else {
      const rate = Math.round((state.totalWins / state.totalMatches) * 100);
      parts.push(`${rate}% WIN`);
    }
  }

  const tooltipLines: string[] = [`Total: ${state.totalWins}W / ${state.totalMatches}M`];
  const factionEntries = Object.entries(state.byFaction);
  if (factionEntries.length > 0) {
    const facSummary = factionEntries
      .map(([k, r]) => `${FACTIONS[k]?.shortName || k.toUpperCase()} ${r.wins}W/${r.matches}M`)
      .join(' · ');
    tooltipLines.push(`Factions: ${facSummary}`);
  }
  const diffEntries = Object.entries(state.byDifficulty);
  if (diffEntries.length > 0) {
    const diffSummary = diffEntries
      .map(([k, r]) => {
        const lbl = (AI_DIFFICULTIES as Record<string, { label?: string }>)[k]?.label || k;
        return `${lbl} ${r.wins}/${r.matches}`;
      })
      .join(' · ');
    tooltipLines.push(`AI Difficulty: ${diffSummary}`);
  }

  return {
    text: parts.join(' · '),
    title: tooltipLines.join('\n'),
    hasMatches: true,
  };
}
