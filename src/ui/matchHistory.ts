/**
 * Lightweight Local Skirmish Match History (`src/ui/matchHistory.ts`).
 *
 * Tracks wins and matches played per faction and AI difficulty in `localStorage`
 * under `malfuture.matchHistory.v1`, with a Node-safe in-memory fallback.
 * Strictly UI-layer only (never imported by `src/game/`).
 */

import { FACTIONS, AI_DIFFICULTIES } from '../game/config.js';
import { getLocalizedFactionShort } from '../i18n/catalogFormat.js';
import { formatDurationClock, formatNumber, t } from '../i18n/format.js';
import { createMemoryStorage, resolveLocalStorage } from './domUtils.js';

export const MATCH_HISTORY_STORAGE_KEY = 'malfuture.matchHistory.v1';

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

const matchHistoryMemory = createMemoryStorage();

export function clearMatchHistoryMemoryFallback(): void {
  matchHistoryMemory.clear();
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
  return resolveLocalStorage(explicitStorage, matchHistoryMemory.storage);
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
      matchHistoryMemory.storage.setItem(MATCH_HISTORY_STORAGE_KEY, serialized);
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
      text: t('uiFront.history.emptyBadge', undefined, 'RECORD 0W · 0M'),
      title: t(
        'uiFront.history.emptyTitle',
        undefined,
        'Finish a local skirmish to start tracking your wins by faction and AI difficulty.'
      ),
      hasMatches: false,
    };
  }

  const losses = Math.max(0, state.totalMatches - state.totalWins);
  const parts: string[] = [
    t('uiFront.history.wlSummary', { wins: state.totalWins, losses }, `${state.totalWins}W–${losses}L`),
  ];

  const facKey = selectedFaction ? selectedFaction.trim().toLowerCase() : '';
  const facRec = facKey && facKey !== 'random' ? state.byFaction[facKey] : undefined;
  if (facRec) {
    const facShort = FACTIONS[facKey] ? getLocalizedFactionShort(facKey) : facKey.toUpperCase();
    parts.push(
      t(
        'uiFront.history.subRecord',
        { label: facShort, wins: facRec.wins, matches: facRec.matches },
        `${facShort} ${facRec.wins}W/${facRec.matches}M`
      )
    );
  } else {
    const diffKey = selectedDifficulty ? selectedDifficulty.trim().toLowerCase() : '';
    const diffRec = diffKey ? state.byDifficulty[diffKey] : undefined;
    if (diffRec) {
      const diffFallback = (AI_DIFFICULTIES as Record<string, { label?: string }>)[diffKey]?.label || diffKey;
      const diffLabel = t(`modes.difficulty.${diffKey}.label`, undefined, diffFallback).toUpperCase();
      parts.push(
        t(
          'uiFront.history.subRecord',
          { label: diffLabel, wins: diffRec.wins, matches: diffRec.matches },
          `${diffLabel} ${diffRec.wins}W/${diffRec.matches}M`
        )
      );
    } else {
      const rate = Math.round((state.totalWins / state.totalMatches) * 100);
      parts.push(t('uiFront.history.winRate', { rate }, `${rate}% WIN`));
    }
  }

  const tooltipLines: string[] = [
    t(
      'uiFront.history.tooltipTotal',
      { wins: state.totalWins, matches: state.totalMatches },
      `Total: ${state.totalWins}W / ${state.totalMatches}M`
    ),
  ];
  const factionEntries = Object.entries(state.byFaction);
  if (factionEntries.length > 0) {
    const facSummary = factionEntries
      .map(([k, r]) => {
        const facShort = FACTIONS[k] ? getLocalizedFactionShort(k) : k.toUpperCase();
        return t(
          'uiFront.history.subRecord',
          { label: facShort, wins: r.wins, matches: r.matches },
          `${facShort} ${r.wins}W/${r.matches}M`
        );
      })
      .join(' · ');
    tooltipLines.push(t('uiFront.history.tooltipFactions', { summary: facSummary }, `Factions: ${facSummary}`));
  }
  const diffEntries = Object.entries(state.byDifficulty);
  if (diffEntries.length > 0) {
    const diffSummary = diffEntries
      .map(([k, r]) => {
        const fallbackLbl = (AI_DIFFICULTIES as Record<string, { label?: string }>)[k]?.label || k;
        const lbl = t(`modes.difficulty.${k}.label`, undefined, fallbackLbl);
        return `${lbl} ${r.wins}/${r.matches}`;
      })
      .join(' · ');
    tooltipLines.push(
      t('uiFront.history.tooltipDifficulty', { summary: diffSummary }, `AI Difficulty: ${diffSummary}`)
    );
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

export const SIEGE_BEST_STORAGE_KEY = 'malfuture.siegeBest.v1';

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

const siegeBestMemory = createMemoryStorage();

export function clearSiegeBestMemoryFallback(): void {
  siegeBestMemory.clear();
}

function resolveSiegeBestStorage(explicit?: SiegeBestStorageLike | null): SiegeBestStorageLike {
  return resolveLocalStorage(explicit, siegeBestMemory.storage);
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
      siegeBestMemory.storage.setItem(SIEGE_BEST_STORAGE_KEY, JSON.stringify(state));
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
      title: t(
        'uiFront.history.siegeEmptyTitle',
        undefined,
        'You haven’t set a record for this map, difficulty and variant yet.'
      ),
      hasRecord: false,
    };
  }
  const clock = formatDurationClock(entry.bestSurvivalTimeSec || 0);
  const score = formatNumber(entry.bestScore);
  return {
    text: t(
      'uiFront.history.siegeBestText',
      { waves: entry.bestWavesCleared, score },
      `BEST W${entry.bestWavesCleared} · ${score}`
    ),
    title: t(
      'uiFront.history.siegeBestTitle',
      { waves: entry.bestWavesCleared, score, clock },
      `Personal Best: ${entry.bestWavesCleared} waves cleared · High Score ${score} · Time ${clock}`
    ),
    hasRecord: true,
  };
}

// =========================================================================
// Tactical Gauntlet Earned Medal Records (per operationId & difficulty)
// =========================================================================

export const GAUNTLET_MEDALS_STORAGE_KEY = 'malfuture.gauntletMedals.v1';

export type GauntletMedalRankId = 'gold' | 'silver' | 'bronze';

export interface GauntletMedalEntry {
  bestMedal: GauntletMedalRankId | null;
  bestScore: number;
  bestTimeSec: number;
  bestPreservationPct: number;
  bestSecondaryCompleted: number;
  secondaryTotal: number;
  difficulty: string;
  completions: number;
  updatedAt: number;
}

export interface GauntletMedalsStore {
  version: 1;
  byOperation: Record<string, GauntletMedalEntry>;
  byKey: Record<string, GauntletMedalEntry>;
}

export interface GauntletMedalComparison {
  isNewBest: boolean;
  previousBestMedal: GauntletMedalRankId | null;
  bestMedal: GauntletMedalRankId | null;
  bestScore: number;
  bestTimeSec: number;
}

export interface GauntletMedalBadgeView {
  text: string;
  title: string;
  medal: GauntletMedalRankId | null;
  hasMedal: boolean;
}

const MEDAL_RANK_ORDER: Record<GauntletMedalRankId, number> = {
  bronze: 1,
  silver: 2,
  gold: 3,
};

const gauntletMedalsMemory = createMemoryStorage();

export function clearGauntletMedalsMemoryFallback(): void {
  gauntletMedalsMemory.clear();
}

function resolveGauntletMedalsStorage(explicit?: SiegeBestStorageLike | null): SiegeBestStorageLike {
  return resolveLocalStorage(explicit, gauntletMedalsMemory.storage);
}

function normalizeMedalId(raw: unknown): GauntletMedalRankId | null {
  if (raw === 'gold' || raw === 'silver' || raw === 'bronze') return raw;
  return null;
}

function emptyGauntletMedalEntry(): GauntletMedalEntry {
  return {
    bestMedal: null,
    bestScore: 0,
    bestTimeSec: 0,
    bestPreservationPct: 0,
    bestSecondaryCompleted: 0,
    secondaryTotal: 0,
    difficulty: 'standard',
    completions: 0,
    updatedAt: 0,
  };
}

function normalizeGauntletMedalEntry(raw: unknown): GauntletMedalEntry {
  if (!raw || typeof raw !== 'object') return emptyGauntletMedalEntry();
  const r = raw as Partial<GauntletMedalEntry>;
  const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  return {
    bestMedal: normalizeMedalId(r.bestMedal),
    bestScore: Math.floor(n(r.bestScore)),
    bestTimeSec: Math.round(n(r.bestTimeSec) * 10) / 10,
    bestPreservationPct: Math.min(100, Math.round(n(r.bestPreservationPct))),
    bestSecondaryCompleted: Math.floor(n(r.bestSecondaryCompleted)),
    secondaryTotal: Math.floor(n(r.secondaryTotal)),
    difficulty:
      typeof r.difficulty === 'string' && r.difficulty.trim() ? r.difficulty.trim().toLowerCase() : 'standard',
    completions: Math.floor(n(r.completions)),
    updatedAt: Math.floor(n(r.updatedAt)),
  };
}

export function makeGauntletMedalKey({
  operationId,
  difficulty = 'standard',
}: {
  operationId?: string | null;
  difficulty?: string | null;
} = {}): string {
  const cleanOp = String(operationId || 'gauntlet_blackout')
    .trim()
    .toLowerCase();
  const cleanDiff = String(difficulty || 'standard')
    .trim()
    .toLowerCase();
  return `${cleanOp}:${cleanDiff}`;
}

export function loadGauntletMedals(storage?: SiegeBestStorageLike | null): GauntletMedalsStore {
  const store = resolveGauntletMedalsStorage(storage);
  try {
    const raw = store.getItem(GAUNTLET_MEDALS_STORAGE_KEY);
    if (!raw) return { version: 1, byOperation: {}, byKey: {} };
    const parsed = JSON.parse(raw) as Partial<GauntletMedalsStore> | null;
    if (!parsed || typeof parsed !== 'object') return { version: 1, byOperation: {}, byKey: {} };
    const byOperation: Record<string, GauntletMedalEntry> = {};
    if (parsed.byOperation && typeof parsed.byOperation === 'object') {
      for (const [k, v] of Object.entries(parsed.byOperation)) {
        if (k) byOperation[k.toLowerCase()] = normalizeGauntletMedalEntry(v);
      }
    }
    const byKey: Record<string, GauntletMedalEntry> = {};
    if (parsed.byKey && typeof parsed.byKey === 'object') {
      for (const [k, v] of Object.entries(parsed.byKey)) {
        if (k) byKey[k.toLowerCase()] = normalizeGauntletMedalEntry(v);
      }
    }
    return { version: 1, byOperation, byKey };
  } catch {
    return { version: 1, byOperation: {}, byKey: {} };
  }
}

export function getGauntletBestMedal(
  store: GauntletMedalsStore | null | undefined,
  query: { operationId?: string | null; difficulty?: string | null } = {}
): GauntletMedalEntry {
  if (!store) return emptyGauntletMedalEntry();
  const op = String(query.operationId || '')
    .trim()
    .toLowerCase();
  if (!op) return emptyGauntletMedalEntry();
  if (query.difficulty) {
    const key = makeGauntletMedalKey({ operationId: op, difficulty: query.difficulty });
    if (store.byKey?.[key]) return store.byKey[key];
  }
  return store.byOperation?.[op] ?? emptyGauntletMedalEntry();
}

function mergeGauntletMedalEntry(
  prev: GauntletMedalEntry,
  input: {
    medal: GauntletMedalRankId;
    score: number;
    timeSec: number;
    preservationPct: number;
    secondaryCompleted: number;
    secondaryTotal: number;
    difficulty: string;
    now: number;
  }
): { entry: GauntletMedalEntry; upgraded: boolean } {
  const prevRank = prev.bestMedal ? MEDAL_RANK_ORDER[prev.bestMedal] : 0;
  const nextRank = MEDAL_RANK_ORDER[input.medal];
  const upgraded = nextRank > prevRank || (nextRank === prevRank && input.score > prev.bestScore);
  const bestMedal = nextRank >= prevRank ? input.medal : prev.bestMedal;
  const bestTimeSec = prev.bestTimeSec > 0 ? Math.min(prev.bestTimeSec, input.timeSec) : Math.max(0, input.timeSec);
  const entry: GauntletMedalEntry = {
    bestMedal,
    bestScore: Math.max(prev.bestScore, input.score),
    bestTimeSec,
    bestPreservationPct: Math.max(prev.bestPreservationPct, input.preservationPct),
    bestSecondaryCompleted: Math.max(prev.bestSecondaryCompleted, input.secondaryCompleted),
    secondaryTotal: Math.max(prev.secondaryTotal, input.secondaryTotal),
    difficulty: upgraded ? input.difficulty : prev.difficulty || input.difficulty,
    completions: prev.completions + 1,
    updatedAt: upgraded ? input.now : prev.updatedAt || input.now,
  };
  return { entry, upgraded };
}

export function recordGauntletMedal(
  input: {
    operationId: string;
    medal: GauntletMedalRankId;
    difficulty?: string;
    score?: number;
    timeSec?: number;
    preservationPct?: number;
    secondaryCompleted?: number;
    secondaryTotal?: number;
    now?: number;
  },
  storage?: SiegeBestStorageLike | null
): GauntletMedalComparison {
  const medal = normalizeMedalId(input.medal) ?? 'bronze';
  const op = String(input.operationId || 'gauntlet_blackout')
    .trim()
    .toLowerCase();
  const diff = String(input.difficulty || 'standard')
    .trim()
    .toLowerCase();
  const score = Math.max(0, Math.round(Number(input.score) || 0));
  const timeSec = Math.max(0, Math.round((Number(input.timeSec) || 0) * 10) / 10);
  const preservationPct = Math.max(0, Math.min(100, Math.round(Number(input.preservationPct) || 0)));
  const secondaryTotal = Math.max(0, Math.floor(Number(input.secondaryTotal) || 0));
  const secondaryCompleted = Math.max(
    0,
    Math.min(secondaryTotal || 99, Math.floor(Number(input.secondaryCompleted) || 0))
  );
  const now = Number.isFinite(input.now) ? Number(input.now) : Date.now();

  const store = resolveGauntletMedalsStorage(storage);
  const state = loadGauntletMedals(store);
  const key = makeGauntletMedalKey({ operationId: op, difficulty: diff });

  const prevKey = state.byKey[key] || emptyGauntletMedalEntry();
  const prevOp = state.byOperation[op] || emptyGauntletMedalEntry();
  const payload = {
    medal,
    score,
    timeSec,
    preservationPct,
    secondaryCompleted,
    secondaryTotal,
    difficulty: diff,
    now,
  };
  const mergedKey = mergeGauntletMedalEntry(prevKey, payload);
  const mergedOp = mergeGauntletMedalEntry(prevOp, payload);
  state.byKey[key] = mergedKey.entry;
  state.byOperation[op] = mergedOp.entry;

  try {
    store.setItem(GAUNTLET_MEDALS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    try {
      gauntletMedalsMemory.storage.setItem(GAUNTLET_MEDALS_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }

  return {
    isNewBest: mergedKey.upgraded,
    previousBestMedal: prevKey.bestMedal,
    bestMedal: mergedKey.entry.bestMedal,
    bestScore: mergedKey.entry.bestScore,
    bestTimeSec: mergedKey.entry.bestTimeSec,
  };
}

export function formatGauntletMedalBadge(entry: GauntletMedalEntry | null | undefined): GauntletMedalBadgeView {
  if (!entry || !entry.bestMedal) {
    return {
      text: '',
      title: t('uiFront.history.gauntletEmptyTitle', undefined, 'You haven’t earned a medal for this operation yet.'),
      medal: null,
      hasMedal: false,
    };
  }
  const medalLabel = t(`uiFront.medal.${entry.bestMedal}`, undefined, entry.bestMedal.toUpperCase());
  const clock = formatDurationClock(entry.bestTimeSec || 0);
  const diffLabel = t(`modes.siege.difficulty.${entry.difficulty}.label`, undefined, entry.difficulty).toUpperCase();
  const score = formatNumber(entry.bestScore);
  return {
    text: medalLabel,
    title: t(
      'uiFront.history.gauntletBestTitle',
      {
        medal: medalLabel,
        difficulty: diffLabel,
        clock,
        preservation: entry.bestPreservationPct,
        score,
      },
      `Best Medal: ${medalLabel} (${diffLabel}) · Time ${clock} · Squad ${entry.bestPreservationPct}% · Score ${score}`
    ),
    medal: entry.bestMedal,
    hasMedal: true,
  };
}
