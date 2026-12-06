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

// =========================================================================
// Siege Protocol Personal Best Records (per mapId, difficulty, variant)
// =========================================================================

export const SIEGE_BEST_STORAGE_KEY = 'postflesh.siegeBest.v1';

export interface SiegeBestStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
}

export interface SiegePersonalBestEntry {
  bestScore: number;
  bestWavesCleared: number;
  bestSurvivalTimeSec: number;
  updatedAt: number;
}

export interface SiegePersonalBestStore {
  version: 1;
  overall: SiegePersonalBestEntry;
  byKey: Record<string, SiegePersonalBestEntry>;
}

export interface SiegeBestComparison {
  isNewBest: boolean;
  previousBestScore: number;
  bestScore: number;
  bestWavesCleared: number;
  bestSurvivalTimeSec: number;
}

export interface SiegeBestBadgeView {
  text: string;
  title: string;
  hasRecord: boolean;
}

const siegeBestMemoryStore = new Map<string, string>();

const siegeBestMemoryStorage: SiegeBestStorageLike = {
  getItem: (key: string) => (siegeBestMemoryStore.has(key) ? (siegeBestMemoryStore.get(key) ?? null) : null),
  setItem: (key: string, value: string) => {
    siegeBestMemoryStore.set(key, String(value));
  },
  removeItem: (key: string) => {
    siegeBestMemoryStore.delete(key);
  },
};

export function clearSiegeBestMemoryFallback(): void {
  siegeBestMemoryStore.clear();
}

function resolveSiegeBestStorage(explicit?: SiegeBestStorageLike | null): SiegeBestStorageLike {
  if (explicit) return explicit;
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Ignore sandboxed storage access errors
  }
  try {
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    if (desc && 'value' in desc && desc.value) return desc.value as SiegeBestStorageLike;
  } catch {
    // Ignore
  }
  return siegeBestMemoryStorage;
}

function emptySiegeBestEntry(): SiegePersonalBestEntry {
  return { bestScore: 0, bestWavesCleared: 0, bestSurvivalTimeSec: 0, updatedAt: 0 };
}

function normalizeSiegeBestEntry(raw: unknown): SiegePersonalBestEntry {
  if (!raw || typeof raw !== 'object') return emptySiegeBestEntry();
  const r = raw as Partial<SiegePersonalBestEntry>;
  const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  return {
    bestScore: Math.floor(n(r.bestScore)),
    bestWavesCleared: Math.floor(n(r.bestWavesCleared)),
    bestSurvivalTimeSec: Math.round(n(r.bestSurvivalTimeSec) * 10) / 10,
    updatedAt: Math.floor(n(r.updatedAt)),
  };
}

export function makeSiegeBestKey({
  mapId,
  difficulty = 'standard',
  variant = 'endless',
}: {
  mapId?: string | null;
  difficulty?: string | null;
  variant?: string | null;
} = {}): string {
  const cleanDiff = String(difficulty || 'standard')
    .trim()
    .toLowerCase();
  const cleanVariant = String(variant || 'endless')
    .trim()
    .toLowerCase();
  const cleanMap = mapId ? String(mapId).trim().toLowerCase() : '';
  return cleanMap ? `${cleanMap}:${cleanDiff}:${cleanVariant}` : `${cleanVariant}:${cleanDiff}`;
}

export function loadSiegePersonalBests(storage?: SiegeBestStorageLike | null): SiegePersonalBestStore {
  const store = resolveSiegeBestStorage(storage);
  try {
    const raw = store.getItem(SIEGE_BEST_STORAGE_KEY);
    if (!raw) return { version: 1, overall: emptySiegeBestEntry(), byKey: {} };
    const parsed = JSON.parse(raw) as Partial<SiegePersonalBestStore> | null;
    if (!parsed || typeof parsed !== 'object') return { version: 1, overall: emptySiegeBestEntry(), byKey: {} };
    const byKey: Record<string, SiegePersonalBestEntry> = {};
    if (parsed.byKey && typeof parsed.byKey === 'object') {
      for (const [k, v] of Object.entries(parsed.byKey)) {
        if (k) byKey[k] = normalizeSiegeBestEntry(v);
      }
    }
    return {
      version: 1,
      overall: normalizeSiegeBestEntry(parsed.overall),
      byKey,
    };
  } catch {
    return { version: 1, overall: emptySiegeBestEntry(), byKey: {} };
  }
}

export function getSiegePersonalBest(
  store: SiegePersonalBestStore | null | undefined,
  query: { mapId?: string | null; difficulty?: string | null; variant?: string | null } = {}
): SiegePersonalBestEntry {
  if (!store || !store.byKey) return emptySiegeBestEntry();
  const key = makeSiegeBestKey(query);
  return store.byKey[key] ?? emptySiegeBestEntry();
}

export function recordSiegePersonalBest(
  input: {
    mapId?: string | null;
    score: number;
    wavesCleared: number;
    survivalTimeSec: number;
    variant?: string;
    difficulty?: string;
    now?: number;
  },
  storage?: SiegeBestStorageLike | null
): SiegeBestComparison {
  const store = resolveSiegeBestStorage(storage);
  const state = loadSiegePersonalBests(store);
  const key = makeSiegeBestKey({
    mapId: input.mapId,
    difficulty: input.difficulty,
    variant: input.variant,
  });
  const prevEntry = state.byKey[key] || emptySiegeBestEntry();
  const score = Math.max(0, Math.round(Number(input.score) || 0));
  const waves = Math.max(0, Math.floor(Number(input.wavesCleared) || 0));
  const survivalSec = Math.max(0, Math.round((Number(input.survivalTimeSec) || 0) * 10) / 10);
  const prevBest = prevEntry.bestScore;
  const isNewBest = score > 0 && score > prevBest;
  const now = Number.isFinite(input.now) ? Number(input.now) : Date.now();

  const nextEntry: SiegePersonalBestEntry = {
    bestScore: Math.max(prevBest, score),
    bestWavesCleared: Math.max(prevEntry.bestWavesCleared, waves),
    bestSurvivalTimeSec: Math.max(prevEntry.bestSurvivalTimeSec, survivalSec),
    updatedAt: isNewBest || waves > prevEntry.bestWavesCleared ? now : prevEntry.updatedAt,
  };
  state.byKey[key] = nextEntry;
  state.overall = {
    bestScore: Math.max(state.overall.bestScore, score),
    bestWavesCleared: Math.max(state.overall.bestWavesCleared, waves),
    bestSurvivalTimeSec: Math.max(state.overall.bestSurvivalTimeSec, survivalSec),
    updatedAt: Math.max(state.overall.updatedAt, nextEntry.updatedAt),
  };

  try {
    store.setItem(SIEGE_BEST_STORAGE_KEY, JSON.stringify(state));
  } catch {
    try {
      siegeBestMemoryStorage.setItem(SIEGE_BEST_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }

  return {
    isNewBest,
    previousBestScore: prevBest,
    bestScore: nextEntry.bestScore,
    bestWavesCleared: nextEntry.bestWavesCleared,
    bestSurvivalTimeSec: nextEntry.bestSurvivalTimeSec,
  };
}

export function formatSiegeBestBadge(entry: SiegePersonalBestEntry | null | undefined): SiegeBestBadgeView {
  if (!entry || (entry.bestWavesCleared <= 0 && entry.bestScore <= 0)) {
    return {
      text: '',
      title: 'No personal best yet for this map, difficulty, and variant.',
      hasRecord: false,
    };
  }
  const mins = Math.floor((entry.bestSurvivalTimeSec || 0) / 60);
  const secs = Math.floor((entry.bestSurvivalTimeSec || 0) % 60);
  const clock = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return {
    text: `BEST W${entry.bestWavesCleared} · ${entry.bestScore.toLocaleString()}`,
    title: `Personal Best: ${entry.bestWavesCleared} waves cleared · High Score ${entry.bestScore.toLocaleString()} · Time ${clock}`,
    hasRecord: true,
  };
}
