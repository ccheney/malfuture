import { SeededRNG } from '../engine/math.js';

export function round2(n: number): number {
  return Math.round((n || 0) * 100) / 100;
}

export function createModeRng(seed: number | undefined, salt: number): SeededRNG {
  return new SeededRNG(((seed || 1337) ^ salt) >>> 0);
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object');
}

export function resolveModeActiveFlag(
  data: Record<string, unknown>,
  simGameMode: string | undefined,
  expectedMode: string
): boolean {
  return data.active !== undefined ? Boolean(data.active) : simGameMode === expectedMode;
}

export function restoreModeRngState(rng: SeededRNG, rngState: unknown): void {
  if (typeof rngState === 'number' && Number.isFinite(rngState)) {
    rng.state = rngState >>> 0;
  }
}

export function flushCrystalSimDirty(
  cs: { _dirty?: boolean; rebuildRenderData: () => void } | null | undefined,
  changed: boolean
): void {
  if (cs && changed) {
    cs._dirty = true;
    cs.rebuildRenderData();
  }
}

export function forEachNonNull<T>(
  list: ReadonlyArray<T | null | undefined> | null | undefined,
  cb: (item: T, index: number) => void
): void {
  if (!list) return;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (item) cb(item, i);
  }
}

export function forEachLiveEntity<T extends { hp: number }>(
  list: ReadonlyArray<T | null | undefined> | null | undefined,
  cb: (entity: T, index: number) => void
): void {
  if (!list) return;
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (entity && entity.hp > 0) cb(entity, i);
  }
}

export function forEachPlayableTeam<T extends { isWaveDirector?: boolean }>(
  teams: ReadonlyArray<T | null | undefined> | null | undefined,
  cb: (teamState: T, teamIndex: number) => void
): void {
  if (!teams) return;
  for (let i = 0; i < teams.length; i++) {
    const ts = teams[i];
    if (ts && !ts.isWaveDirector) cb(ts, i);
  }
}

export function countLiveTeamBuildings<T extends { hp: number; team: number }>(
  buildings: ReadonlyArray<T | null | undefined> | null | undefined,
  team: number,
  predicate?: (building: T) => boolean
): number {
  if (!buildings) return 0;
  let count = 0;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.team !== team || b.hp <= 0) continue;
    if (predicate && !predicate(b)) continue;
    count++;
  }
  return count;
}

export interface NetSyncTracker {
  timeStep: number;
  signature: string;
}

export function createNetSyncTracker(): NetSyncTracker {
  return { timeStep: -1, signature: '' };
}

export function updateNetSyncTracker(tracker: NetSyncTracker, timeStep: number, signature: string): boolean {
  if (timeStep === tracker.timeStep && signature === tracker.signature) return false;
  tracker.timeStep = timeStep;
  tracker.signature = signature;
  return true;
}

export function resetNetSyncTracker(tracker: NetSyncTracker, elapsedSec: number): void {
  tracker.timeStep = Math.round(elapsedSec * 10);
  tracker.signature = '';
}

export function packActiveModeState<TConfig extends object>(
  active: boolean,
  config: TConfig,
  extra: Record<string, unknown>
): Record<string, unknown> | null {
  if (!active) return null;
  return {
    active,
    config: { ...config },
    ...extra,
  };
}
