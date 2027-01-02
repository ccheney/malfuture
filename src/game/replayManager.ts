import { hashFields, unitFields, buildingFields, teamCooldowns, type EffectState } from './sim/fieldSchema.js';
/**
 * Deterministic 20 Hz Match Recorder, Gzipped `.malfreplay` v2 Exporter/Importer,
 * Deterministic Checkpoint Verifier, Keyframe-Backed Seeking, and 0.5x–8x PlaybackController.
 * Pure ES module with zero runtime npm dependencies.
 */

import {
  FACTIONS,
  MAPS,
  SIM_DT,
  normalizeGameModeId,
  normalizeGauntletConfig,
  normalizeMonolithSiegeConfig,
  normalizeNomadicConfig,
  normalizeSiegeConfig,
  normalizeSuperweaponRaceConfig,
} from './config.js';
import { gzipString, gunzipToString, isGzipBytes } from './storageWorker.js';
import {
  MAPGEN_VERSION,
  type GauntletCheckpoint,
  type GauntletConfig,
  type GauntletMedalBreakdown,
  type GauntletObjective,
  type MonolithSiegeConfig,
  type MonolithSiegeState,
  type NomadicConfig,
  type NomadicOasisEntry,
  type PartialModeConfigFields,
  type SiegeConfig,
  type SiegeRole,
  type SimulationLike,
  type SuperweaponRaceConfig,
} from './types.js';
import { sanitizeReplayText, validateReplayTeamEntries } from './replayText.js';
import { versionMismatchError } from './versionRefusal.js';
import {
  KEYFRAME_INTERVAL_TICKS,
  MAX_PLAYBACK_KEYFRAMES,
  NEAR_INTERVAL_TICKS,
  ReplayKeyframes,
  isSimKeyframe,
} from './replayKeyframes.js';
import type { SimKeyframe } from './sim/serialization.js';
import type { SimRepairDrone } from './simulation.js';
import { computeSimCampaignHash, type CampaignCheckpointSimLike } from './campaign/checkpoints.js';

export const REPLAY_FORMAT = 'malfreplay';
export const REPLAY_VERSION = 2;
/**
 * Version of the simulation rules a replay was recorded under. Bump it whenever a change makes the
 * same commands play out differently (for example the launchpad command rework), so an older
 * recording is reported as a version mismatch instead of a bare desync. 2.2.0: AI teams no longer
 * change stances or post bounties, and playback re-simulates the AI. 2.3.0: a team with no
 * Construction Yard and no MCV may train one MCV past the population cap. 2.4.0: human teams' tow
 * rigs salvage wrecks and guard harvesters on their own. 2.5.0: those rigs keep near the base, skip
 * routes past enemy guns and drive home when hit or badly damaged; human teams' combat UGVs patrol
 * the base influence area, attack what enters it and return; the yard alloy trickle doubles to
 * 0.5/s and smelters turn Vitrix into Alloy only above 90% of VTX storage; each team's fog reveals
 * its whole base influence ring; small arms deal reduced damage to non-wall structures, which have
 * 25% more HP. 2.6.0: base scrap deposits hold 14,000 Alloy; salvage relays pay 15 Alloy/s;
 * every unit's wreck holds 60% of its Alloy cost; a destroyed city building leaves a 75-Alloy
 * salvage pile, and clearing one by placement pays 75 (up to 225). 2.7.0: harvesters spread
 * across multiple refineries and crystal tiles, preserve partial harvest progress, and unload
 * faster at power-adjacent refineries. 2.8.0: two-stage raw Vitrix/Scrap processing pipeline
 * with diminishing-returns facility slots, T1-T3 Refinery & Scrap Smelter upgrades, and economy
 * processing research. 2.9.0: field disasters, sectional salvage, air transport and aircraft
 * crashes. 2.10.0: commander scheduling, base patrols, automatic worker recovery and AI strategy.
 * 2.11.0: crossing movement, faction responses and coordinated victory objectives.
 * 2.12.0: teams can sacrifice banked Cores to delay hostile victory clocks and neutral Cores replenish.
 * 2.13.0: Repairs consume Alloy, Wonders need crews or depot drones and teams pay VTX upkeep.
 * 2.14.0: Armored repair drones, command fields, installed Cores and support formations.
 * 2.15.0: Rebalanced unit population and AI Yard expansion.
 * 2.16.0: Orbiting logistics flights and collateral damage from ground bursts.
 * 2.17.0: Units ordered together share the search for their way.
 * 2.18.0: Human teams' units start in Guard, chase only what is in sight of their post and return to it.
 * An attack-move goes on to its goal after each kill.
 * 2.19.0: Stable movement, fixed tick time, isolated visual randomness and revised combat rules.
 * 2.20.0: The gravity vortex pulls units in, tears structures down and grows with what it swallows.
 * 2.21.0: Chitin roots no longer grant regeneration on concrete or asphalt.
 */
export const REPLAY_SIM_VERSION = '2.21.0';

/** True when a replay was recorded under different simulation rules than this build runs. */
export function replaySimVersionDiffers(header: { simVersion?: unknown } | null | undefined): boolean {
  const v = header?.simVersion;
  return typeof v === 'string' && v !== '' && v !== REPLAY_SIM_VERSION;
}
export const REPLAY_TICK_RATE = 20;
export const REPLAY_SIM_DT = SIM_DT;
export { KEYFRAME_INTERVAL_TICKS, MAX_PLAYBACK_KEYFRAMES };
export const VALID_PLAYBACK_SPEEDS = Object.freeze([0.5, 1, 2, 4, 8] as const);

export type ReplayEventType =
  | 'elimination'
  | 'superweapon'
  | 'superweapon_built'
  | 'catalyst_launch'
  | 'wonder_stage'
  | 'relic'
  | 'battle'
  | 'ascendance'
  | 'wave_start'
  | 'boss_spawn'
  | 'wave_cleared'
  | 'mcv_relocate'
  | 'oasis_bloom'
  | 'citadel_breach'
  | 'objective_complete'
  | 'checkpoint_claimed';

/**
 * Day/night and weather toggles change a recorded match (weather draws from the sim RNG and
 * affects units), while the replay header stores only their starting values. They are locked
 * while a live match is being recorded and during playback.
 */
export function environmentTogglesLocked(state: { recording: boolean; gameOver: boolean; playback: boolean }): boolean {
  return Boolean(state.playback || (state.recording && !state.gameOver));
}

export interface ReplayTeamMeta {
  id: number;
  name: string;
  faction: string;
  allianceTeam: number;
  siegeRole?: SiegeRole;
  isWaveDirector?: boolean;
  isHostileTeam?: boolean;
  colorIndex: number;
  isHuman: boolean;
  difficulty: string;
  [key: string]: unknown;
}

export interface ReplayTeamFinalStats {
  id: number;
  name: string;
  faction: string;
  allianceTeam: number;
  colorIndex: number;
  isHuman: boolean;
  defeated?: boolean;
  harvested?: number;
  earned?: number;
  alloyEarned?: number;
  unitsBuilt?: number;
  unitsLost?: number;
  buildingsBuilt?: number;
  kills?: number;
}

export interface ReplayTimelineEvent {
  tick: number;
  type: ReplayEventType | string;
  team?: number;
  label: string;
  x?: number;
  z?: number;
}

export interface ReplayChatEntry {
  tick: number;
  team: number;
  senderName: string;
  text: string;
}

export interface ReplayCheckpoint {
  tick: number;
  hash: string;
}

export interface ReplaySummary {
  /** Winning alliance id; null for a draw or an unfinished match. */
  winner: number | null;
  /** Ids of every team in the winning alliance (empty for a draw or an unfinished match). */
  winningTeams: number[];
  victoryReason: string | null;
  durationSec: number;
  teams: ReplayTeamFinalStats[];
  events: ReplayTimelineEvent[];
}

export interface ReplayHeader {
  title?: string;
  simVersion: string;
  mapId: string;
  seed: number;
  mapgenVersion: number;
  dayNightEnabled: boolean;
  weatherEnabled: boolean;
  timeOfDay?: number;
  procedural: Record<string, unknown> | null;
  matchConfig: Record<string, unknown>;
  teams: ReplayTeamMeta[];
  localTeam: number;
  mutators: Record<string, unknown> | null;
  startingCredits: number | undefined;
  version: string;
  [key: string]: unknown;
}

export interface ReplayHeaderInput extends PartialModeConfigFields {
  title?: string;
  simVersion?: string;
  mapId?: string;
  map?: string;
  seed?: number;
  mapgenVersion?: number;
  dayNightEnabled?: boolean;
  weatherEnabled?: boolean;
  timeOfDay?: number;
  procedural?: Record<string, unknown> | null;
  matchConfig?: Record<string, unknown>;
  teams?: Array<Partial<import('./types.js').TeamState>>;
  localTeam?: number;
  mutators?: Record<string, unknown> | null;
  startingCredits?: number;
  version?: string;
  [key: string]: unknown;
}

export interface ReplayCommandEntry {
  tick: number;
  seq: number;
  team: number;
  cmd: string;
  payload: Record<string, unknown>;
}

export interface ReplayCommandInput {
  tick?: number;
  seq?: number;
  team?: number;
  cmd?: string;
  payload?: Record<string, unknown>;
}

export interface ReplayData {
  format: string;
  v: number;
  mapgenVersion: number;
  tickRate: number;
  createdAt: number;
  header: ReplayHeader;
  totalTicks: number;
  commands: ReplayCommandEntry[];
  summary?: ReplaySummary;
  chat?: ReplayChatEntry[];
  checkpoints?: ReplayCheckpoint[];
}

export interface ReplaySimLike extends SimulationLike {
  step?: (dt: number) => void;
  serializeState?: () => Record<string, unknown>;
  restoreState?: (snap: Record<string, unknown>) => boolean;
  /** Whole-sim in-memory keyframe, including AI controller state and every team's fog. */
  captureKeyframe?: () => SimKeyframe;
  /** The same capture in pieces; the sim must not step before the last one. */
  captureKeyframeSteps?: () => Generator<void, SimKeyframe>;
  restoreKeyframe?: (kf: SimKeyframe) => boolean;
}

export interface CheckpointMismatchInfo {
  tick: number;
  expected: string;
  actual: string;
  replaySimVersion: string;
  currentSimVersion: string;
}

export interface PlaybackOptions {
  sim?: ReplaySimLike | null;
  onTickCommands?: (tick: number, commands: ReplayCommandEntry[]) => void;
  onCheckpointMismatch?: (info: CheckpointMismatchInfo) => void;
  /** A seek restarted from a keyframe before the first mismatch, so playback matches again. */
  onDivergenceCleared?: () => void;
  /**
   * The replay was recorded by another simulation version: called when the replay loads, and
   * again whenever a divergence warning clears, so the version notice is back on screen.
   */
  onVersionNotice?: (replaySimVersion: string, currentSimVersion: string) => void;
  /**
   * Playback stopped at `tick` because the match no longer fits the recording there, and a keyframe
   * may be why. A seek to `tick` plays it again from the start.
   */
  onReplayAgain?: (tick: number) => void;
  onEnded?: () => void;
  speed?: number;
  /** Override MAX_PLAYBACK_KEYFRAMES (tests). */
  maxKeyframes?: number;
  autoPlay?: boolean;
}

export interface PlaybackStepResult {
  tick: number;
  commands: ReplayCommandEntry[];
  ended: boolean;
}

export interface PlaybackState {
  playing: boolean;
  paused: boolean;
  ended: boolean;
  seeking: boolean;
  seekTargetTick: number;
  speed: number;
  currentTick: number;
  totalTicks: number;
  progress: number;
  elapsedSec: number;
  totalSec: number;
  diverged: boolean;
  header: ReplayHeader;
}

export interface SeekAsyncOptions {
  chunkSize?: number;
  /** Optional per-chunk CPU time budget (ms) to accelerate long fast-forwards without freezing UI. */
  maxChunkMs?: number;
  onProgress?: (currentTick: number, targetTick: number) => void;
  signal?: { cancelled: boolean };
}

function cloneValue<T>(value: T): T {
  if (value == null || typeof value !== 'object') return value;
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      // Fall through to JSON clone
    }
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

export function buildDefaultReplayTitle(teams: Array<{ name?: unknown }>, mapId: string): string {
  const mapDef = MAPS[mapId];
  const mapName = mapId === 'procedural' ? 'Procedural' : mapDef?.name || mapId || 'Skirmish';
  const names = (teams || []).map((t, i) => sanitizeReplayText(t?.name, 28, `Commander ${i + 1}`)).filter(Boolean);
  if (names.length === 0) return `MALFUTURE — ${mapName}`;
  if (names.length === 2) return `${names[0]} vs ${names[1]} — ${mapName}`;
  if (names.length === 1) return `${names[0]} — ${mapName}`;
  return `${names[0]}, ${names[1]} +${names.length - 2} — ${mapName}`;
}

/** Replay files are untrusted: only known faction ids survive normalization. */
function normalizeFactionId(raw: unknown, fallback = 'ironbloom'): string {
  return typeof raw === 'string' && Object.hasOwn(FACTIONS, raw) ? raw : fallback;
}

function normalizeTeamMeta(raw: Record<string, unknown> | undefined, idx: number): ReplayTeamMeta {
  const t = raw && typeof raw === 'object' ? raw : {};
  const id = Number.isInteger(t.id) ? (t.id as number) : idx;
  const isHuman = t.isHuman !== undefined ? Boolean(t.isHuman) : id === 0;
  const fallbackName = isHuman ? (id === 0 ? 'Commander' : `Commander ${id + 1}`) : `AI Commander ${id + 1}`;
  const siegeRole: SiegeRole | undefined =
    t.siegeRole === 'defender' || t.siegeRole === 'attacker' ? t.siegeRole : undefined;
  return {
    ...t,
    id,
    name: sanitizeReplayText(t.name, 28, fallbackName),
    faction: normalizeFactionId(t.faction),
    allianceTeam: Number.isInteger(t.allianceTeam) ? (t.allianceTeam as number) : id + 1,
    ...(siegeRole ? { siegeRole } : {}),
    ...(t.isWaveDirector ? { isWaveDirector: true } : {}),
    ...(t.isHostileTeam ? { isHostileTeam: true } : {}),
    colorIndex: Number.isInteger(t.colorIndex) ? (t.colorIndex as number) : id,
    isHuman,
    difficulty: String(t.difficulty || t.aiDifficulty || 'normal'),
  };
}

function normalizeHeader(raw: ReplayHeaderInput = {}): ReplayHeader {
  const src = raw && typeof raw === 'object' ? raw : {};
  const mapId = String(src.mapId || src.map || 'rustbasin');
  const rawTeams = Array.isArray(src.teams) ? src.teams : [];
  const teams = rawTeams.map((t, idx) => normalizeTeamMeta(t, idx));
  const rawTitle = typeof src.title === 'string' ? sanitizeReplayText(src.title, 80, '') : '';
  const title = rawTitle || buildDefaultReplayTitle(teams, mapId);
  const timeOfDay =
    typeof src.timeOfDay === 'number' && Number.isFinite(src.timeOfDay) ? ((src.timeOfDay % 1) + 1) % 1 : undefined;
  const matchConfig = src.matchConfig ? cloneValue(src.matchConfig) : {};
  const rawMode = src.gameMode ?? matchConfig.gameMode;
  if (rawMode !== undefined) {
    const normalizedMode = normalizeGameModeId(rawMode);
    matchConfig.gameMode = normalizedMode;
    if (normalizedMode === 'siege_protocol') {
      matchConfig.siegeConfig = normalizeSiegeConfig(
        (src.siegeConfig as Partial<SiegeConfig> | undefined) ??
          (matchConfig.siegeConfig as Partial<SiegeConfig> | undefined)
      );
    } else if ('siegeConfig' in matchConfig) {
      matchConfig.siegeConfig = null;
    }
    if (normalizedMode === 'superweapon_race') {
      matchConfig.superweaponConfig = normalizeSuperweaponRaceConfig(
        (src.superweaponConfig as Partial<SuperweaponRaceConfig> | undefined) ??
          (matchConfig.superweaponConfig as Partial<SuperweaponRaceConfig> | undefined)
      );
    } else if ('superweaponConfig' in matchConfig) {
      matchConfig.superweaponConfig = null;
    }
    if (normalizedMode === 'nomadic_mcv') {
      matchConfig.nomadicConfig = normalizeNomadicConfig(
        (src.nomadicConfig as Partial<NomadicConfig> | undefined) ??
          (matchConfig.nomadicConfig as Partial<NomadicConfig> | undefined)
      );
    } else if ('nomadicConfig' in matchConfig) {
      matchConfig.nomadicConfig = null;
    }
    if (normalizedMode === 'monolith_siege') {
      matchConfig.monolithSiegeConfig = normalizeMonolithSiegeConfig(
        (src.monolithSiegeConfig as Partial<MonolithSiegeConfig> | undefined) ??
          (matchConfig.monolithSiegeConfig as Partial<MonolithSiegeConfig> | undefined)
      );
    } else if ('monolithSiegeConfig' in matchConfig) {
      matchConfig.monolithSiegeConfig = null;
    }
    if (normalizedMode === 'tactical_gauntlet') {
      matchConfig.gauntletConfig = normalizeGauntletConfig(
        (src.gauntletConfig as Partial<GauntletConfig> | undefined) ??
          (matchConfig.gauntletConfig as Partial<GauntletConfig> | undefined)
      );
    } else if ('gauntletConfig' in matchConfig) {
      matchConfig.gauntletConfig = null;
    }
  } else {
    if (src.siegeConfig && typeof src.siegeConfig === 'object') {
      matchConfig.siegeConfig = normalizeSiegeConfig(src.siegeConfig);
    }
    if (src.superweaponConfig && typeof src.superweaponConfig === 'object') {
      matchConfig.superweaponConfig = normalizeSuperweaponRaceConfig(src.superweaponConfig);
    }
    if (src.nomadicConfig && typeof src.nomadicConfig === 'object') {
      matchConfig.nomadicConfig = normalizeNomadicConfig(src.nomadicConfig);
    }
    if (src.monolithSiegeConfig && typeof src.monolithSiegeConfig === 'object') {
      matchConfig.monolithSiegeConfig = normalizeMonolithSiegeConfig(src.monolithSiegeConfig);
    }
    if (src.gauntletConfig && typeof src.gauntletConfig === 'object') {
      matchConfig.gauntletConfig = normalizeGauntletConfig(src.gauntletConfig);
    }
  }

  return {
    title,
    simVersion: sanitizeReplayText(src.simVersion, 32, REPLAY_SIM_VERSION),
    mapId,
    seed: typeof src.seed === 'number' && Number.isFinite(src.seed) ? src.seed >>> 0 : 1337,
    mapgenVersion:
      typeof src.mapgenVersion === 'number' && Number.isFinite(src.mapgenVersion) ? src.mapgenVersion : MAPGEN_VERSION,
    dayNightEnabled: src.dayNightEnabled !== undefined ? Boolean(src.dayNightEnabled) : true,
    weatherEnabled: src.weatherEnabled !== undefined ? Boolean(src.weatherEnabled) : true,
    ...(timeOfDay !== undefined ? { timeOfDay } : {}),
    procedural: src.procedural ? cloneValue(src.procedural) : null,
    matchConfig,
    teams,
    localTeam: Number.isInteger(src.localTeam) ? (src.localTeam as number) : 0,
    mutators: src.mutators ? cloneValue(src.mutators) : null,
    startingCredits:
      typeof src.startingCredits === 'number' && Number.isFinite(src.startingCredits) ? src.startingCredits : undefined,
    version: String(src.version || '2.0.0'),
  };
}

function normalizeCommandEntry(
  tick: number,
  command: ReplayCommandInput | number,
  maybeCmd: string | undefined,
  maybePayload: Record<string, unknown> | undefined,
  seq: number
): ReplayCommandEntry {
  let team = 0;
  let cmd = '';
  let payload: Record<string, unknown> = {};

  if (command && typeof command === 'object') {
    team = Number.isInteger(command.team) ? (command.team as number) : 0;
    cmd = String(command.cmd || '');
    payload = command.payload && typeof command.payload === 'object' ? cloneValue(command.payload) : {};
  } else {
    team = Number.isInteger(command) ? command : 0;
    cmd = String(maybeCmd || '');
    payload = maybePayload && typeof maybePayload === 'object' ? cloneValue(maybePayload) : {};
  }

  if (!cmd) {
    throw new Error('Replay command must specify a non-empty cmd name');
  }

  return {
    tick: Math.max(0, Math.floor(Number(tick) || 0)),
    seq,
    team,
    cmd,
    payload,
  };
}

function normalizeEvents(raw: unknown): ReplayTimelineEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: ReplayTimelineEvent[] = [];
  for (let i = 0; i < raw.length; i++) {
    const e = raw[i];
    if (!e || typeof e !== 'object') continue;
    const obj = e as Record<string, unknown>;
    const tick = Math.max(0, Math.floor(Number(obj.tick) || 0));
    const type = sanitizeReplayText(obj.type, 24, 'battle');
    const label = sanitizeReplayText(obj.label, 80, type.toUpperCase());
    const item: ReplayTimelineEvent = { tick, type, label };
    if (Number.isInteger(obj.team)) item.team = obj.team as number;
    if (typeof obj.x === 'number' && Number.isFinite(obj.x)) item.x = Math.round(obj.x * 10) / 10;
    if (typeof obj.z === 'number' && Number.isFinite(obj.z)) item.z = Math.round(obj.z * 10) / 10;
    out.push(item);
  }
  return out.sort((a, b) => a.tick - b.tick);
}

function normalizeChat(raw: unknown): ReplayChatEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: ReplayChatEntry[] = [];
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (!c || typeof c !== 'object') continue;
    const obj = c as Record<string, unknown>;
    const text = sanitizeReplayText(obj.text, 240, '');
    if (!text) continue;
    out.push({
      tick: Math.max(0, Math.floor(Number(obj.tick) || 0)),
      team: Number.isInteger(obj.team) ? (obj.team as number) : -1,
      senderName: sanitizeReplayText(obj.senderName, 28, 'Commander'),
      text,
    });
  }
  return out.sort((a, b) => a.tick - b.tick);
}

function normalizeCheckpoints(raw: unknown): ReplayCheckpoint[] {
  if (!Array.isArray(raw)) return [];
  const out: ReplayCheckpoint[] = [];
  for (let i = 0; i < raw.length; i++) {
    const cp = raw[i];
    if (!cp || typeof cp !== 'object') continue;
    const obj = cp as Record<string, unknown>;
    const hash = typeof obj.hash === 'string' ? obj.hash.trim() : '';
    if (!hash) continue;
    out.push({
      tick: Math.max(0, Math.floor(Number(obj.tick) || 0)),
      hash,
    });
  }
  return out.sort((a, b) => a.tick - b.tick);
}

function normalizeSummary(raw: unknown, header: ReplayHeader, totalTicks: number, tickRate: number): ReplaySummary {
  const s = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const winner = Number.isInteger(s.winner) && (s.winner as number) >= 0 ? (s.winner as number) : null;
  const victoryReason = typeof s.victoryReason === 'string' && s.victoryReason.trim() ? s.victoryReason.trim() : null;
  const durationSec =
    typeof s.durationSec === 'number' && Number.isFinite(s.durationSec) && s.durationSec >= 0
      ? Math.round(s.durationSec * 10) / 10
      : Math.round((totalTicks / Math.max(1, tickRate)) * 10) / 10;
  const rawTeams = Array.isArray(s.teams) ? s.teams : header.teams;
  const teams: ReplayTeamFinalStats[] = rawTeams.map((rt, idx) => {
    const obj = (rt && typeof rt === 'object' ? rt : {}) as Record<string, unknown>;
    const hdrTeam = header.teams[idx];
    const id = Number.isInteger(obj.id) ? (obj.id as number) : (hdrTeam?.id ?? idx);
    return {
      id,
      name: sanitizeReplayText(obj.name ?? hdrTeam?.name, 28, hdrTeam?.name || `Commander ${id + 1}`),
      faction: normalizeFactionId(obj.faction, hdrTeam?.faction || 'ironbloom'),
      allianceTeam: Number.isInteger(obj.allianceTeam)
        ? (obj.allianceTeam as number)
        : (hdrTeam?.allianceTeam ?? id + 1),
      colorIndex: Number.isInteger(obj.colorIndex) ? (obj.colorIndex as number) : (hdrTeam?.colorIndex ?? id),
      isHuman: obj.isHuman !== undefined ? Boolean(obj.isHuman) : (hdrTeam?.isHuman ?? id === 0),
      defeated: obj.defeated !== undefined ? Boolean(obj.defeated) : false,
      ...(typeof obj.harvested === 'number' ? { harvested: Math.round(obj.harvested) } : {}),
      ...(typeof obj.earned === 'number' ? { earned: Math.round(obj.earned) } : {}),
      ...(typeof obj.alloyEarned === 'number' ? { alloyEarned: Math.round(obj.alloyEarned) } : {}),
      ...(typeof obj.unitsBuilt === 'number' ? { unitsBuilt: Math.round(obj.unitsBuilt) } : {}),
      ...(typeof obj.unitsLost === 'number' ? { unitsLost: Math.round(obj.unitsLost) } : {}),
      ...(typeof obj.buildingsBuilt === 'number' ? { buildingsBuilt: Math.round(obj.buildingsBuilt) } : {}),
      ...(typeof obj.kills === 'number' ? { kills: Math.round(obj.kills) } : {}),
    };
  });
  const teamIds = new Set(teams.map((t) => t.id));
  let winningTeams = Array.isArray(s.winningTeams)
    ? [
        ...new Set(
          (s.winningTeams as unknown[]).filter((id): id is number => Number.isInteger(id) && teamIds.has(id as number))
        ),
      ]
    : [];
  // Older recordings carry only `winner`: take it as an alliance id.
  if (winningTeams.length === 0 && winner !== null) {
    winningTeams = teams.filter((t) => t.allianceTeam === winner).map((t) => t.id);
  }
  return {
    winner: winner !== null && winningTeams.length > 0 ? winner : null,
    winningTeams: winner !== null ? winningTeams.sort((a, b) => a - b) : [],
    victoryReason,
    durationSec,
    teams,
    events: normalizeEvents(s.events),
  };
}

interface WinnerSimLike {
  gameOver?: boolean;
  winner?: number | null;
  winningTeam?: number | null;
  winningAlliance?: number | null;
  victoryReason?: string | null;
  localTeam?: number | null;
  teams?: ArrayLike<{ id: number; allianceTeam?: number; defeated?: boolean } | null | undefined> | null;
  isAllyTeam?: (a: number, b: number) => boolean;
  relics?: { ascendance?: { alliance?: number } | null } | null;
  strategy?: { wonderVictory?: { alliance?: number } | null } | null;
  worldMechanics?: { sacredVictory?: { alliance?: number } | null } | null;
}

/**
 * Resolve a finished match to one thing: the winning alliance id and the teams in it.
 *
 * `sim.winner` alone is ambiguous: it holds a team id in a two-team match or when the local team
 * won, and an alliance id otherwise. Objective victories (relic, wonder, sacred resonator) name
 * their alliance on the system that ended the match; an elimination is won by the one alliance
 * left standing; for older recordings explicitly naming a winner with multiple survivors, by the alliance
 * `sim.winner` names; and when the local team is still standing with only allies left (a pact can
 * ally teams of different alliances), by the local team and its allies, since `sim.winner` then
 * holds the local team id. Read once at game over on the main thread, never inside a step.
 */
export function resolveMatchWinner(sim: WinnerSimLike | null | undefined): {
  winner: number | null;
  winningTeams: number[];
} {
  const none = { winner: null, winningTeams: [] as number[] };
  if (!sim || !sim.gameOver) return none;
  const raw = sim.winner;
  const hasExplicitAlliance = Number.isInteger(sim.winningAlliance) && (sim.winningAlliance as number) >= 0;
  const hasExplicitTeam = Number.isInteger(sim.winningTeam) && (sim.winningTeam as number) >= 0;
  if (!hasExplicitAlliance && !hasExplicitTeam && (!Number.isInteger(raw) || (raw as number) < 0)) return none;
  const teams: { id: number; alliance: number; defeated: boolean }[] = [];
  const src = sim.teams || [];
  for (let i = 0; i < src.length; i++) {
    const t = src[i];
    if (!t) continue;
    teams.push({
      id: t.id,
      alliance: Number.isInteger(t.allianceTeam) ? (t.allianceTeam as number) : t.id + 1,
      defeated: Boolean(t.defeated),
    });
  }
  if (!teams.length) return none;
  const allianceOfTeam = (id: number): number | null => teams.find((t) => t.id === id)?.alliance ?? null;
  const objectiveAlliance = (a: unknown): number | null =>
    Number.isInteger(a) && (a as number) >= 0 ? (a as number) : null;

  let alliance: number | null = null;
  const reason = sim.victoryReason || '';
  if (reason === 'relic_ascendance') alliance = objectiveAlliance(sim.relics?.ascendance?.alliance);
  else if (reason === 'wonder_ascendance') alliance = objectiveAlliance(sim.strategy?.wonderVictory?.alliance);
  else if (reason === 'sacred_resonator') alliance = objectiveAlliance(sim.worldMechanics?.sacredVictory?.alliance);
  if (alliance === null && hasExplicitAlliance) {
    const wa = sim.winningAlliance as number;
    const wt = hasExplicitTeam ? (sim.winningTeam as number) : null;
    if (wt !== null && typeof sim.isAllyTeam === 'function') {
      const wtObj = teams.find((t) => t.id === wt);
      if (wtObj && !wtObj.defeated) {
        const alliedStanding = teams.filter(
          (t) => t.alliance === wa || (!t.defeated && Boolean(sim.isAllyTeam?.(wt, t.id)))
        );
        if (alliedStanding.length > 0) {
          return {
            winner: wa,
            winningTeams: alliedStanding.map((t) => t.id).sort((a, b) => a - b),
          };
        }
      }
    }
    if (teams.some((t) => t.alliance === wa)) {
      alliance = wa;
    }
  }
  if (alliance === null && hasExplicitTeam) {
    alliance = allianceOfTeam(sim.winningTeam as number);
  }
  if (alliance === null) {
    const aliveAlliances = new Set(teams.filter((t) => !t.defeated).map((t) => t.alliance));
    if (aliveAlliances.size === 1) {
      alliance = [...aliveAlliances][0];
    } else if (teams.length === 2) {
      alliance = allianceOfTeam(raw as number);
    } else {
      const local = Number.isInteger(sim.localTeam) ? (sim.localTeam as number) : -1;
      const localStanding = teams.find((t) => t.id === local && !t.defeated);
      if (localStanding && raw === local) {
        // Every enemy is beaten and the teams left are allied in play, though their alliance ids
        // differ: sim.winner holds the local team id, never an alliance id.
        const allied = (t: { id: number; alliance: number; defeated: boolean }): boolean =>
          t.alliance === localStanding.alliance ||
          (!t.defeated && typeof sim.isAllyTeam === 'function' && Boolean(sim.isAllyTeam(local, t.id)));
        return {
          winner: localStanding.alliance,
          winningTeams: teams
            .filter(allied)
            .map((t) => t.id)
            .sort((a, b) => a - b),
        };
      }
      // Otherwise only a beaten lone human ends the match here, and sim.winner then holds the
      // winning alliance id.
      alliance = teams.some((t) => t.alliance === raw) ? (raw as number) : allianceOfTeam(raw as number);
    }
  }
  if (alliance === null) return none;
  const winningTeams = teams
    .filter((t) => t.alliance === alliance)
    .map((t) => t.id)
    .sort((a, b) => a - b);
  return winningTeams.length ? { winner: alliance, winningTeams } : none;
}

export interface RelicWatchEntry {
  carrierTeam: number;
  socketTeam: number;
}

/**
 * Timeline events for relic captures since the last call: a team picking up a core, and a team
 * socketing one. `seen` keeps each relic's last holder and is updated in place. Main thread only.
 */
export function collectRelicEvents(
  relics:
    | ArrayLike<
        | {
            id: number;
            x?: number;
            z?: number;
            carrierTeam?: number;
            exposed?: boolean;
            socketTeam?: number;
            socketBuildingId?: number | null;
          }
        | null
        | undefined
      >
    | null
    | undefined,
  seen: Map<number, RelicWatchEntry>,
  tick: number,
  teamName: (team: number) => string
): ReplayTimelineEvent[] {
  const out: ReplayTimelineEvent[] = [];
  if (!relics) return out;
  for (let i = 0; i < relics.length; i++) {
    const r = relics[i];
    if (!r || !Number.isInteger(r.id)) continue;
    // Binding a Core is private and must not create a camera bookmark.
    const carrierTeam = r.exposed !== false && Number.isInteger(r.carrierTeam) ? (r.carrierTeam as number) : -1;
    const socketTeam = r.socketBuildingId != null && Number.isInteger(r.socketTeam) ? (r.socketTeam as number) : -1;
    const prev = seen.get(r.id) || { carrierTeam: -1, socketTeam: -1 };
    const pos = {
      ...(typeof r.x === 'number' && Number.isFinite(r.x) ? { x: r.x } : {}),
      ...(typeof r.z === 'number' && Number.isFinite(r.z) ? { z: r.z } : {}),
    };
    if (socketTeam >= 0 && socketTeam !== prev.socketTeam) {
      out.push({
        tick,
        type: 'relic',
        team: socketTeam,
        label: `${teamName(socketTeam)} SOCKETED A SINGULARITY CORE`,
        ...pos,
      });
    } else if (carrierTeam >= 0 && carrierTeam !== prev.carrierTeam) {
      out.push({
        tick,
        type: 'relic',
        team: carrierTeam,
        label: `${teamName(carrierTeam)} CAPTURED A SINGULARITY CORE`,
        ...pos,
      });
    }
    seen.set(r.id, { carrierTeam, socketTeam });
  }
  return out;
}

// Recordings through 2.20 omitted building corrosion. Keep their exact hash
// on unaffected buildings, since even feeding two zeroes changes FNV-1a.
const uncorrodedBuildingFields = buildingFields.filter(
  ([name]) => name !== 'corrosionStacks' && name !== 'corrosionTimer'
);

/**
 * Deterministic 32-bit FNV-1a checksum over core simulation state for replay divergence detection.
 */
export function computeSimCheckpointHash(sim: ReplaySimLike | null | undefined): string {
  let h = 0x811c9dc5;
  const feedInt = (n: number) => {
    const v = Math.round(Number.isFinite(n) ? n : 0) | 0;
    h ^= v & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (v >>> 8) & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (v >>> 16) & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (v >>> 24) & 0xff;
    h = Math.imul(h, 0x01000193);
  };

  if (!sim) return '00000000';
  const feedStr = (s: string | undefined | null) => {
    const str = s || '';
    feedInt(str.length);
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i) & 0xff;
      h = Math.imul(h, 0x01000193);
    }
  };
  type DelayClock = { active?: boolean; team?: number; timeLeft?: number; buildingId?: number | null };
  const simAny = sim as ReplaySimLike & {
    projectiles?: { attackerId?: number; hostileTeams?: number; targetId?: number | string | null; damage: number }[];
    nextId?: number;
    repairDrones?: SimRepairDrone[];
    relics?: { sacrifices?: number[]; replenishAt?: number } | null;
    strategy?: { wonderVictory?: DelayClock };
    worldMechanics?: { sacredVictory?: DelayClock };
    salvageNodes?: Array<{ id?: number; remaining?: number; amount?: number }>;
    craters?: Array<unknown>;
    wreckage?: Array<unknown>;
    destructibleProps?: {
      propId: number;
      hp: number;
      maxHp: number;
      state: string;
      collapseProgress: number;
      blocksPath: boolean;
    }[];
    scrapFields?: { id: number; amount: number }[];
    crystalSim?: { variant?: Uint8Array; grid?: Uint8Array; amount?: ArrayLike<number> } | null;
  };
  feedInt(sim.tick ?? 0);
  feedInt(simAny.nextId ?? 0);
  for (const p of simAny.projectiles ?? []) {
    feedInt(p.attackerId ?? 0);
    feedInt(p.hostileTeams ?? 0);
    feedInt(typeof p.targetId === 'number' ? p.targetId : 0);
    feedInt(p.damage * 1000);
  }

  // Keep earlier recordings comparable until the first Core is spent.
  const { sacrifices = [], replenishAt = 0 } = simAny.relics ?? {};
  if (replenishAt || sacrifices.some((count) => count > 0)) {
    feedStr('coreDelay');
    feedInt(sacrifices.length);
    for (const count of sacrifices) feedInt(count);
    feedInt(Math.round(replenishAt * 1000));
    // The same spend on a different clock must diverge too. Monolith's own checksum covers relief.
    for (const clock of [simAny.strategy?.wonderVictory, simAny.worldMechanics?.sacredVictory]) {
      feedInt(clock?.active ? 1 : 0);
      if (!clock?.active) continue;
      feedInt(clock.team ?? -1);
      feedInt(clock.buildingId ?? 0);
      feedInt(Math.round((clock.timeLeft ?? 0) * 1000));
    }
  }

  const teams = Array.isArray(sim.teams) ? sim.teams : [];
  feedInt(teams.length);
  for (let i = 0; i < teams.length; i++) {
    const t = teams[i];
    if (!t) continue;
    feedInt(t.id ?? i);
    hashFields(teamCooldowns, (t as { powerCooldowns?: object }).powerCooldowns, feedInt);
    feedInt(t.credits ?? 0);
    feedInt(t.alloy ?? 0);
    for (const item of t.queues?.vehicle ?? []) {
      if (item.commandCoreId == null) continue;
      feedStr('reservedCore');
      feedInt(item.commandCoreId);
      feedInt(item.progress * 100);
    }
    if (t.upkeepPerMinute || t.upkeepShortfallSec) {
      feedStr('upkeep');
      feedInt(Math.round((t.upkeepPerMinute ?? 0) * 1000));
      // Never round unpaid time up across a penalty threshold.
      feedInt(Math.floor((t.upkeepShortfallSec ?? 0) * 1000));
    }
    feedInt(t.defeated ? 1 : 0);
    feedInt(Math.round((t.rawVtx ?? 0) * 10));
    feedInt(Math.round((t.rawScrap ?? 0) * 10));
    feedInt(t.powerProduced ?? 0);
    feedInt(t.powerConsumed ?? 0);
  }

  const units = Array.isArray(sim.units)
    ? sim.units
        .filter((u) => u && (u.hp ?? 0) > 0)
        .slice()
        .sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
    : [];
  feedInt(units.length);
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    feedInt(u.id ?? 0);
    feedInt(u.team ?? 0);
    hashFields(unitFields, u, feedInt);
    feedStr(u.type);
    feedInt(Math.round(u.hp ?? 0));
    feedInt(Math.round((u.x ?? 0) * 10));
    feedInt(Math.round((u.z ?? 0) * 10));
    feedInt(Math.round(((u as { shieldHp?: number }).shieldHp ?? 0) * 10));
    feedInt(Math.round(((u as { cargo?: number }).cargo ?? 0) * 10));
    if (u.boardTargetId != null) feedInt(u.boardTargetId);
    if (u.type === 'leviathan') feedInt(u.hasRelicId ?? 0);
    if (u.logisticsSlots) {
      for (const hp of u.logisticsSlots) feedInt(hp * 100);
      feedInt((u.logisticsCooldown ?? 0) * 1000);
      feedInt((u.logisticsRebuild ?? 0) * 1000);
      feedInt((u.logisticsDry ?? 0) * 1000);
    }
    if (u.supportOrder) {
      feedStr('column');
      feedInt(u.supportOrder.x * 100);
      feedInt(u.supportOrder.z * 100);
      for (const id of u.supportOrder.escortIds) feedInt(id);
    }
    if (u.type === 'dropship') {
      feedInt((u.liftCooldown ?? 0) * 1000);
      feedInt((u.liftOrigin?.x ?? 0) * 100);
      feedInt((u.liftOrigin?.z ?? 0) * 100);
      feedInt((u.dropTarget?.x ?? 0) * 100);
      feedInt((u.dropTarget?.z ?? 0) * 100);
      feedInt(u.passengers?.length ?? 0);
      for (const passenger of u.passengers ?? []) {
        feedInt(passenger.id);
        feedStr(passenger.type);
        feedInt(passenger.hp);
        feedInt(passenger.vetRank);
        feedInt(passenger.vetXp);
        feedInt(passenger.popCost * 2);
      }
    }
  }

  for (const d of simAny.repairDrones ?? []) {
    if (d.ownerUnitId == null || d.hp <= 0) continue;
    feedStr('heavyDrone');
    feedInt(d.id);
    feedInt(d.ownerUnitId);
    feedInt(d.slotIndex ?? 0);
    feedInt(d.hp * 100);
    feedInt(d.x * 100);
    feedInt(d.z * 100);
    feedStr(d.phase);
    feedInt(typeof d.targetId === 'number' ? d.targetId : 0);
    feedInt((d.lockTime ?? 0) * 1000);
    feedInt((d.empTimer ?? 0) * 1000);
    feedInt(d.beamActive ? 1 : 0);
  }

  const buildings = Array.isArray(sim.buildings)
    ? sim.buildings
        .filter((b) => b && (b.hp ?? 0) > 0)
        .slice()
        .sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
    : [];
  feedInt(buildings.length);
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const { corrosionStacks = 0, corrosionTimer = 0 } = b as EffectState<typeof buildingFields>;
    hashFields(corrosionStacks > 0 || corrosionTimer > 0 ? buildingFields : uncorrodedBuildingFields, b, feedInt);
    feedInt(b.id ?? 0);
    feedInt(b.team ?? 0);
    feedStr(b.type);
    feedInt(Math.round(b.hp ?? 0));
    feedInt(b.tx ?? 0);
    feedInt(b.tz ?? 0);
    feedInt(Math.round(((b as { buildProgress?: number }).buildProgress ?? 1) * 100));
    feedInt(Math.round(((b as { shieldHp?: number }).shieldHp ?? 0) * 10));
    feedInt((b as { poweredOff?: boolean }).poweredOff ? 1 : 0);
    feedInt((b as { yardTier?: number }).yardTier ?? 1);
  }

  const nodes = Array.isArray(simAny.salvageNodes)
    ? (simAny.salvageNodes as Array<{ id?: number; remaining?: number; amount?: number }>)
        .slice()
        .sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
    : [];
  feedInt(nodes.length);
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    feedInt(n.id ?? i);
    feedInt(Math.round((n.remaining ?? n.amount ?? 0) * 10));
  }
  feedInt(Array.isArray(simAny.craters) ? simAny.craters.length : 0);
  feedInt(Array.isArray(simAny.wreckage) ? simAny.wreckage.length : 0);
  feedInt(Array.isArray(simAny.destructibleProps) ? simAny.destructibleProps.length : 0);
  const changed = (simAny.destructibleProps ?? [])
    .filter((p) => p && (p.hp !== p.maxHp || p.state !== 'intact'))
    .sort((a, b) => a.propId - b.propId);
  feedInt(changed.length);
  for (const p of changed) {
    feedInt(p.propId);
    feedStr(p.state);
    feedInt(p.hp * 1000);
    feedInt(p.collapseProgress * 1e6);
    feedInt(p.blocksPath ? 1 : 0);
  }
  const piles = (simAny.scrapFields ?? []).slice().sort((a, b) => a.id - b.id);
  feedInt(piles.length);
  for (const f of piles) {
    feedInt(f.id);
    feedInt((f.amount ?? 0) * 1000);
  }
  const cVariant = simAny.crystalSim?.variant ?? simAny.crystalSim?.grid;
  const cAmt = simAny.crystalSim?.amount;
  if (cVariant && typeof cVariant.length === 'number') {
    for (let i = 0; i < cVariant.length; i++) {
      const amtVal = cAmt ? (cAmt[i] ?? 0) : 0;
      if (cVariant[i] > 0 || amtVal > 0) {
        feedInt(i);
        feedInt(cVariant[i]);
        if (cAmt) feedInt(Math.round(amtVal * 100));
      }
    }
  }

  const ws = (
    simAny as {
      waveSurvival?: {
        wave?: number;
        wavesCleared?: number;
        finalWaveCleared?: boolean;
        phase?: string;
        phaseTimeLeft?: number;
        waveFaction?: string;
        isBossWave?: boolean;
        activeEvent?: string | null;
        totalWaveHostiles?: number;
        waveUnits?: Map<number, number>;
        rng?: { state?: number };
        ledger?: { totalScore?: number; kills?: number; bossesDestroyed?: number };
      } | null;
    }
  ).waveSurvival;
  if (ws) {
    feedInt(ws.wave ?? 0);
    feedInt(ws.wavesCleared ?? 0);
    feedInt(ws.finalWaveCleared ? 1 : 0);
    feedStr(ws.phase);
    feedInt(Math.round((ws.phaseTimeLeft ?? 0) * 1000));
    feedStr(ws.waveFaction);
    feedInt(ws.isBossWave ? 1 : 0);
    feedStr(ws.activeEvent);
    feedInt(ws.totalWaveHostiles ?? 0);
    feedInt(ws.waveUnits instanceof Map ? ws.waveUnits.size : 0);
    feedInt(ws.rng?.state ?? 0);
    feedInt(ws.ledger?.totalScore ?? 0);
    feedInt(ws.ledger?.kills ?? 0);
    feedInt(ws.ledger?.bossesDestroyed ?? 0);
  }

  const dd = (
    simAny as {
      doomsday?: {
        active?: boolean;
        config?: SuperweaponRaceConfig;
        elapsedSec?: number;
        nextStrikeId?: number;
        nextAnnouncementSeq?: number;
        rng?: { state?: number };
        launchers?: Map<
          number,
          {
            buildingId: number;
            team: number;
            cooldownRemaining: number;
            fullCooldown: number;
            builtAnnounced: boolean;
            readyAnnounced: boolean;
          }
        >;
        pendingStrikes?: Array<{
          id: number;
          team: number;
          launcherId: number;
          x: number;
          z: number;
          delayRemaining: number;
          totalDelay: number;
        }>;
        seenWonders?: Map<number, number>;
      } | null;
      strategy?: {
        wonderVictory?: { active?: boolean; team?: number; timeLeft?: number; duration?: number } | null;
      } | null;
    }
  ).doomsday;
  if (dd && dd.active) {
    feedInt(1);
    feedStr(dd.config?.economyPace);
    feedStr(String(dd.config?.catalystCap ?? 2));
    feedInt(Math.round((dd.config?.catalystCooldownSec ?? 45) * 100));
    feedInt(Math.round((dd.config?.wonderCountdownSec ?? 150) * 100));
    feedInt(dd.config?.globalTelemetry ? 1 : 0);
    feedInt(Math.round((dd.elapsedSec ?? 0) * 1000));
    feedInt(dd.nextStrikeId ?? 1);
    feedInt(dd.nextAnnouncementSeq ?? 1);
    feedInt(dd.rng?.state ?? 0);

    const launchers =
      dd.launchers instanceof Map ? Array.from(dd.launchers.values()).sort((a, b) => a.buildingId - b.buildingId) : [];
    feedInt(launchers.length);
    for (let i = 0; i < launchers.length; i++) {
      const l = launchers[i];
      feedInt(l.buildingId);
      feedInt(l.team);
      feedInt(Math.round((l.cooldownRemaining ?? 0) * 1000));
      feedInt(Math.round((l.fullCooldown ?? 0) * 1000));
      feedInt(l.builtAnnounced ? 1 : 0);
      feedInt(l.readyAnnounced ? 1 : 0);
    }

    const strikes = Array.isArray(dd.pendingStrikes) ? dd.pendingStrikes.slice().sort((a, b) => a.id - b.id) : [];
    feedInt(strikes.length);
    for (let i = 0; i < strikes.length; i++) {
      const s = strikes[i];
      feedInt(s.id);
      feedInt(s.team);
      feedInt(s.launcherId);
      feedInt(Math.round((s.x ?? 0) * 100));
      feedInt(Math.round((s.z ?? 0) * 100));
      feedInt(Math.round((s.delayRemaining ?? 0) * 1000));
      feedInt(Math.round((s.totalDelay ?? 0) * 1000));
    }

    const wonders =
      dd.seenWonders instanceof Map ? Array.from(dd.seenWonders.entries()).sort((a, b) => a[0] - b[0]) : [];
    feedInt(wonders.length);
    for (let i = 0; i < wonders.length; i++) {
      feedInt(wonders[i][0]);
      feedInt(wonders[i][1]);
    }

    const wv = (
      simAny as {
        strategy?: {
          wonderVictory?: { active?: boolean; team?: number; timeLeft?: number; duration?: number } | null;
        } | null;
      }
    ).strategy?.wonderVictory;
    if (wv) {
      feedInt(wv.active ? 1 : 0);
      feedInt(wv.team ?? -1);
      feedInt(Math.round((wv.timeLeft ?? 0) * 1000));
      feedInt(Math.round((wv.duration ?? 0) * 1000));
    }
  }

  const nom = (
    simAny as {
      nomadic?: {
        active?: boolean;
        config?: NomadicConfig;
        reserveScale?: number;
        elapsedSec?: number;
        totalRelocations?: number;
        teamRelocations?: number[];
        teamSuddenDeathEliminated?: boolean[];
        activeOases?: NomadicOasisEntry[];
        nextOasisId?: number;
        nextOasisBloomTimer?: number;
        oasisBloomsTriggered?: number;
        dropPodsTriggered?: number;
        cataclysmsTriggered?: number;
        creepingCataclysmEnabled?: boolean;
        rng?: { state?: number };
      } | null;
      scrapFields?: Array<{ id?: number; amount?: number; maxAmount?: number }>;
    }
  ).nomadic;
  if (nom && nom.active) {
    feedInt(1);
    feedStr(nom.config?.depletionRate);
    feedInt(nom.config?.suddenDeathMcv ? 1 : 0);
    feedInt(nom.config?.maxYardCount ?? 1);
    feedInt(nom.config?.buildingCap ?? 14);
    feedInt(Math.round((nom.config?.packDurationSec ?? 4) * 100));
    feedInt(Math.round((nom.config?.salvageRefundMult ?? 0.85) * 100));
    feedInt(Math.round((nom.reserveScale ?? 0.45) * 1000));
    feedInt(Math.round((nom.elapsedSec ?? 0) * 1000));
    feedInt(nom.totalRelocations ?? 0);
    feedInt(nom.nextOasisId ?? 1);
    feedInt(Math.round((nom.nextOasisBloomTimer ?? 0) * 1000));
    feedInt(nom.oasisBloomsTriggered ?? 0);
    feedInt(nom.dropPodsTriggered ?? 0);
    feedInt(nom.cataclysmsTriggered ?? 0);
    feedInt(nom.creepingCataclysmEnabled ? 1 : 0);
    feedInt(nom.rng?.state ?? 0);

    const relocs = Array.isArray(nom.teamRelocations) ? nom.teamRelocations : [];
    feedInt(relocs.length);
    for (let i = 0; i < relocs.length; i++) feedInt(relocs[i] ?? 0);

    const elims = Array.isArray(nom.teamSuddenDeathEliminated) ? nom.teamSuddenDeathEliminated : [];
    feedInt(elims.length);
    for (let i = 0; i < elims.length; i++) feedInt(elims[i] ? 1 : 0);

    const oases = Array.isArray(nom.activeOases)
      ? nom.activeOases.slice().sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
      : [];
    feedInt(oases.length);
    for (let i = 0; i < oases.length; i++) {
      const o = oases[i];
      feedInt(o.id ?? 0);
      feedInt(o.tx ?? 0);
      feedInt(o.tz ?? 0);
      feedInt(o.crystalTiles ?? 0);
      feedInt(o.scrapFieldId ?? -1);
      feedInt(Math.round((o.spawnedAtSec ?? 0) * 100));
    }

    const scrapFields = Array.isArray(
      (simAny as { scrapFields?: Array<{ id?: number; amount?: number; maxAmount?: number }> }).scrapFields
    )
      ? (simAny as { scrapFields: Array<{ id?: number; amount?: number; maxAmount?: number }> }).scrapFields
          .slice()
          .sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
      : [];
    feedInt(scrapFields.length);
    for (let i = 0; i < scrapFields.length; i++) {
      feedInt(scrapFields[i].id ?? 0);
      feedInt(Math.round(scrapFields[i].amount ?? 0));
    }

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i] as {
        id?: number;
        type?: string;
        packing?: boolean;
        packProgress?: number;
        yardTier?: number;
      };
      if (b.type === 'yard') {
        feedInt(b.id ?? 0);
        feedInt(b.packing ? 1 : 0);
        feedInt(Math.round((b.packProgress ?? 0) * 1000));
        feedInt(b.yardTier ?? 1);
      }
    }
    for (let i = 0; i < units.length; i++) {
      const u = units[i] as { id?: number; type?: string; yardTier?: number };
      if (u.type === 'mcv') {
        feedInt(u.id ?? 0);
        feedInt(u.yardTier ?? 1);
      }
    }
  }

  const ms = (
    simAny as {
      monolithSiege?: {
        active?: boolean;
        config?: MonolithSiegeConfig;
        clockRemainingSec?: number;
        elapsedSec?: number;
        reliefArrived?: boolean;
        firstOuterBreachAtSec?: number | null;
        firstInnerBreachAtSec?: number | null;
        defenderTeams?: number[];
        attackerTeams?: number[];
        rng?: { state?: number };
        getState?: () => MonolithSiegeState;
      } | null;
    }
  ).monolithSiege;
  if (ms && ms.active) {
    const msState = typeof ms.getState === 'function' ? ms.getState() : null;
    feedInt(1);
    feedInt(msState?.siegeDurationSec ?? ms.config?.siegeDurationSec ?? 1200);
    feedStr(msState?.citadelTier ?? ms.config?.citadelTier);
    feedStr(msState?.defenderResources ?? ms.config?.defenderResources);
    feedInt(Math.round((msState?.clockRemainingSec ?? ms.clockRemainingSec ?? 0) * 100));
    feedInt(Math.round((msState?.elapsedSec ?? ms.elapsedSec ?? 0) * 100));
    feedInt((msState?.reliefArrived ?? ms.reliefArrived) ? 1 : 0);
    feedInt(Math.round((msState?.firstOuterBreachAtSec ?? ms.firstOuterBreachAtSec ?? -1) * 10));
    feedInt(Math.round((msState?.firstInnerBreachAtSec ?? ms.firstInnerBreachAtSec ?? -1) * 10));
    feedInt(ms.rng?.state ?? 0);
    const defs = msState?.defenderTeams ?? ms.defenderTeams ?? [];
    feedInt(defs.length);
    for (let i = 0; i < defs.length; i++) feedInt(defs[i] ?? -1);
    const atks = msState?.attackerTeams ?? ms.attackerTeams ?? [];
    feedInt(atks.length);
    for (let i = 0; i < atks.length; i++) feedInt(atks[i] ?? -1);
    if (msState?.integrity) {
      feedInt(msState.integrity.outerBaileyHp ?? 0);
      feedInt(msState.integrity.outerBaileyMaxHp ?? 0);
      feedInt(msState.integrity.outerBaileyStanding ?? 0);
      feedInt(msState.integrity.innerKeepHp ?? 0);
      feedInt(msState.integrity.innerKeepMaxHp ?? 0);
      feedInt(msState.integrity.innerKeepStanding ?? 0);
      feedStr(msState.integrity.phase);
    }
    for (let i = 0; i < teams.length; i++) {
      feedStr((teams[i] as { siegeRole?: string }).siegeRole);
    }
  }

  const tg = (
    simAny as {
      tacticalGauntlet?: {
        active?: boolean;
        config?: GauntletConfig;
        elapsedSec?: number;
        initialSquadCount?: number;
        nextSkydropId?: number;
        rng?: { state?: number };
        outcome?: string;
        objectives?: GauntletObjective[];
        checkpoints?: GauntletCheckpoint[];
        pendingSkydrops?: Array<{
          id: number;
          team: number;
          x: number;
          z: number;
          remainingSec: number;
          squad: string[];
        }>;
        sectors?: Map<
          string,
          {
            id: string;
            alarmState: string;
            alarmTimer: number;
            reservesScrambled: boolean;
            blackedOut: boolean;
          }
        >;
        powerLinks?: Array<{ id: string; blackedOut: boolean }>;
        unitOrders?: Map<
          number,
          {
            unitId: number;
            sectorId: string;
            patrolIndex: number;
            returning: boolean;
            scrambled: boolean;
          }
        >;
        claimedSkydropPads?: string[];
        finalMedalBreakdown?: GauntletMedalBreakdown | null;
      } | null;
    }
  ).tacticalGauntlet;
  if (tg && tg.active) {
    feedInt(1);
    feedStr(tg.config?.loadout);
    feedStr(tg.config?.operationId);
    feedStr(tg.config?.difficulty);
    feedInt(Math.round((tg.elapsedSec ?? 0) * 1000));
    feedInt(tg.initialSquadCount ?? 0);
    feedInt(tg.nextSkydropId ?? 1);
    feedInt(tg.rng?.state ?? 0);
    feedStr(tg.outcome);
    if (tg.finalMedalBreakdown) {
      feedStr(tg.finalMedalBreakdown.medal);
      feedInt(tg.finalMedalBreakdown.score);
    }
    const objs = Array.isArray(tg.objectives) ? tg.objectives : [];
    feedInt(objs.length);
    for (let i = 0; i < objs.length; i++) {
      const o = objs[i];
      feedStr(o.id);
      feedInt(o.completed ? 1 : 0);
      feedInt(o.failed ? 1 : 0);
      feedInt(Math.round((o.current ?? 0) * 100));
      feedInt(Math.round((o.target ?? 1) * 100));
    }
    const cps = Array.isArray(tg.checkpoints) ? tg.checkpoints : [];
    feedInt(cps.length);
    for (let i = 0; i < cps.length; i++) {
      const c = cps[i];
      feedStr(c.id);
      feedInt(c.reached ? 1 : 0);
      feedInt(c.reachedByTeam ?? -1);
    }
    const drops = Array.isArray(tg.pendingSkydrops) ? tg.pendingSkydrops.slice().sort((a, b) => a.id - b.id) : [];
    feedInt(drops.length);
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      feedInt(d.id);
      feedInt(d.team);
      feedInt(Math.round((d.x ?? 0) * 100));
      feedInt(Math.round((d.z ?? 0) * 100));
      feedInt(Math.round((d.remainingSec ?? 0) * 1000));
      feedInt(d.squad?.length ?? 0);
    }
    const secs =
      tg.sectors instanceof Map ? Array.from(tg.sectors.values()).sort((a, b) => a.id.localeCompare(b.id)) : [];
    feedInt(secs.length);
    for (let i = 0; i < secs.length; i++) {
      const s = secs[i];
      feedStr(s.id);
      feedStr(s.alarmState);
      feedInt(Math.round((s.alarmTimer ?? 0) * 1000));
      feedInt(s.reservesScrambled ? 1 : 0);
      feedInt(s.blackedOut ? 1 : 0);
    }
    const links = Array.isArray(tg.powerLinks) ? tg.powerLinks : [];
    feedInt(links.length);
    for (let i = 0; i < links.length; i++) {
      feedStr(links[i].id);
      feedInt(links[i].blackedOut ? 1 : 0);
    }
    const orders =
      tg.unitOrders instanceof Map ? Array.from(tg.unitOrders.values()).sort((a, b) => a.unitId - b.unitId) : [];
    feedInt(orders.length);
    for (let i = 0; i < orders.length; i++) {
      const o = orders[i];
      feedInt(o.unitId);
      feedStr(o.sectorId);
      feedInt(o.patrolIndex);
      feedInt(o.returning ? 1 : 0);
      feedInt(o.scrambled ? 1 : 0);
    }
    const pads = Array.isArray(tg.claimedSkydropPads) ? tg.claimedSkydropPads : [];
    feedInt(pads.length);
    for (let i = 0; i < pads.length; i++) feedStr(pads[i]);
  }

  const campaignHash = computeSimCampaignHash(sim as unknown as CampaignCheckpointSimLike);
  if (campaignHash !== null) {
    feedInt(1);
    feedStr(campaignHash);
  }

  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Most commands a replay may hold; the hosted store applies the same cap. */
export const MAX_REPLAY_COMMANDS = 200_000;
export const MIN_REPLAY_TEAMS = 2;
export const MAX_REPLAY_TEAMS = 6;

function validateReplayBounds(obj: Record<string, unknown>): void {
  const hdr = obj.header as Record<string, unknown>;
  for (const key of ['title', 'mapId', 'map', 'simVersion', 'version'] as const) {
    if (hdr[key] !== undefined && hdr[key] !== null && typeof hdr[key] !== 'string') {
      throw new Error(`Invalid .malfreplay payload: header.${key} must be a string`);
    }
  }
  // An empty or missing team list means the header did not record teams (the match config does).
  if (hdr.teams !== undefined && !(Array.isArray(hdr.teams) && hdr.teams.length === 0)) {
    validateReplayTeamEntries(hdr.teams, MIN_REPLAY_TEAMS, MAX_REPLAY_TEAMS, (msg) => {
      throw new Error(`Invalid .malfreplay payload: ${msg}`);
    });
  }
  if (Array.isArray(obj.commands) && obj.commands.length > MAX_REPLAY_COMMANDS) {
    throw new Error(`Invalid .malfreplay payload: more than ${MAX_REPLAY_COMMANDS} commands`);
  }
}

export function validateAndNormalizeReplay(raw: unknown): ReplayData {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid .malfreplay payload: expected object');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.format !== REPLAY_FORMAT) {
    throw new Error(`Unsupported replay format "${String(obj.format)}"`);
  }
  if (obj.v !== REPLAY_VERSION) {
    throw versionMismatchError('replay', obj.v, REPLAY_VERSION, 'replay format version');
  }
  if (!obj.header || typeof obj.header !== 'object' || Array.isArray(obj.header)) {
    throw new Error('Invalid .malfreplay payload: missing header');
  }
  const rawMapgenVersion =
    obj.mapgenVersion !== undefined ? obj.mapgenVersion : (obj.header as Record<string, unknown>).mapgenVersion;
  if (rawMapgenVersion !== MAPGEN_VERSION) {
    throw versionMismatchError('replay', rawMapgenVersion, MAPGEN_VERSION);
  }
  if (!Array.isArray(obj.commands)) {
    throw new Error('Invalid .malfreplay payload: commands must be an array');
  }
  // Version refusals come first so an old recording gets the plain version message.
  validateReplayBounds(obj);

  const commands = (obj.commands as ReplayCommandInput[])
    .map((entry, idx) => {
      if (!entry || typeof entry !== 'object') {
        throw new Error(`Invalid replay command at index ${idx}`);
      }
      const seq = typeof entry.seq === 'number' && Number.isFinite(entry.seq) ? entry.seq : idx;
      return normalizeCommandEntry(entry.tick ?? 0, entry, undefined, undefined, seq);
    })
    .sort((a, b) => a.tick - b.tick || a.seq - b.seq);

  const tickRate =
    typeof obj.tickRate === 'number' && Number.isFinite(obj.tickRate) && obj.tickRate > 0
      ? obj.tickRate
      : REPLAY_TICK_RATE;
  const maxCmdTick = commands.length > 0 ? commands[commands.length - 1].tick + 1 : 0;
  const totalTicks = Math.max(maxCmdTick, Math.max(0, Math.floor(Number(obj.totalTicks) || 0)));
  const header = normalizeHeader(obj.header as ReplayHeaderInput);
  const summary = normalizeSummary(obj.summary, header, totalTicks, tickRate);
  const chat = normalizeChat(obj.chat);
  const checkpoints = normalizeCheckpoints(obj.checkpoints);

  return {
    format: REPLAY_FORMAT,
    v: REPLAY_VERSION,
    mapgenVersion: MAPGEN_VERSION,
    tickRate,
    createdAt: typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : Date.now(),
    header,
    totalTicks,
    commands,
    summary,
    chat,
    checkpoints,
  };
}

/** Time a frame of normal playback gives to a keyframe being captured. */
const CAPTURE_SLICE_MS = 6;
/** Once a frame has spent this long on ticks, it runs only those that real time needs. */
const FAST_PLAYBACK_MS = 20;
/** Playback takes the extra keyframes near the playhead while one costs no more than this. */
const CHEAP_CAPTURE_MS = 60;
/** A seek leaves keyframes every `NEAR_INTERVAL_TICKS` over the last ticks before its target. */
const SEEK_TAIL_TICKS = 1000;
/** What the time limit of a chunk grows to during the first two seconds of a seek. */
const MAX_SEEK_CHUNK_MS = 100;

/** Let the browser draw and handle input. `setTimeout(0)` would idle 4 ms or more each time. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

export class PlaybackController {
  replay: ReplayData;
  sim: ReplaySimLike | null;
  onTickCommands: ((tick: number, commands: ReplayCommandEntry[]) => void) | null;
  onCheckpointMismatch: ((info: CheckpointMismatchInfo) => void) | null;
  onDivergenceCleared: (() => void) | null;
  onVersionNotice: ((replaySimVersion: string, currentSimVersion: string) => void) | null;
  onReplayAgain: ((tick: number) => void) | null;
  onEnded: (() => void) | null;
  tickRate: number;
  maxKeyframes: number;
  stepDt: number;
  totalTicks: number;
  speed: number;
  _commandsByTick: Map<number, ReplayCommandEntry[]>;
  _checkpointsByTick: Map<number, string>;
  _keyframes: ReplayKeyframes;
  /** The keyframe of the current tick while its capture is spread over frames. */
  _capture: { tick: number; steps: Generator<void, SimKeyframe>; hash: string; spentMs: number } | null;
  /** What the last spread capture cost in all. */
  _captureMs: number;
  /** The match goes on from a keyframe after tick 0, so a mismatch may be the keyframe's fault. */
  _fromKeyframe: boolean;
  /** Such a mismatch showed up. The next seek starts over from tick 0. */
  _startOver: boolean;
  /** Keyframes after tick 0 changed the match, so playback makes and uses no more of them. */
  _keyframesOff: boolean;
  /** First checkpoint the match missed without the help of a keyframe. */
  _realMismatchTick: number;
  _mismatchNotified: boolean;
  diverged: boolean;
  /** Tick of the first checkpoint mismatch, or -1. */
  divergedAtTick: number;
  /** True while a seek runs; `update` steps nothing until it ends. */
  seeking: boolean;
  /** Destination tick of the active seek, or -1 when idle. */
  seekTargetTick: number;
  /** Number of the newest seek; an older one that is still waiting stops when it sees another. */
  _seekId: number;
  currentTick: number;
  accumulator: number;
  playing: boolean;
  paused: boolean;
  ended: boolean;

  constructor(replayData: unknown, options: PlaybackOptions = {}) {
    this.replay = validateAndNormalizeReplay(replayData);
    this.sim = options.sim || null;
    this.onTickCommands = typeof options.onTickCommands === 'function' ? options.onTickCommands : null;
    this.onCheckpointMismatch =
      typeof options.onCheckpointMismatch === 'function' ? options.onCheckpointMismatch : null;
    this.onDivergenceCleared = typeof options.onDivergenceCleared === 'function' ? options.onDivergenceCleared : null;
    this.onVersionNotice = typeof options.onVersionNotice === 'function' ? options.onVersionNotice : null;
    this.onReplayAgain = typeof options.onReplayAgain === 'function' ? options.onReplayAgain : null;
    this.onEnded = typeof options.onEnded === 'function' ? options.onEnded : null;
    this.maxKeyframes = Math.max(
      2,
      Math.floor(Number(options.maxKeyframes ?? MAX_PLAYBACK_KEYFRAMES) || MAX_PLAYBACK_KEYFRAMES)
    );

    this.tickRate = this.replay.tickRate || REPLAY_TICK_RATE;
    this.stepDt = 1 / this.tickRate;
    this.totalTicks = this.replay.totalTicks;
    this.speed = 1;
    this.setSpeed(options.speed ?? 1);

    this._commandsByTick = new Map();
    for (let i = 0; i < this.replay.commands.length; i++) {
      const cmd = this.replay.commands[i];
      let bucket = this._commandsByTick.get(cmd.tick);
      if (!bucket) {
        bucket = [];
        this._commandsByTick.set(cmd.tick, bucket);
      }
      bucket.push(cmd);
    }

    this._checkpointsByTick = new Map();
    for (const cp of this.replay.checkpoints || []) {
      this._checkpointsByTick.set(cp.tick, cp.hash);
    }

    this._keyframes = new ReplayKeyframes(() => this.currentTick, this.maxKeyframes);
    this._capture = null;
    this._captureMs = 0;
    this._fromKeyframe = false;
    this._startOver = false;
    this._keyframesOff = false;
    this._realMismatchTick = Infinity;
    this._mismatchNotified = false;
    this.diverged = false;
    this.divergedAtTick = -1;
    this.seeking = false;
    this.seekTargetTick = -1;
    this._seekId = 0;
    this.currentTick = 0;
    this.accumulator = 0;
    this.playing = Boolean(options.autoPlay);
    this.paused = false;
    this.ended = false;

    this._notifyVersion();
    if (this.sim) {
      this.captureKeyframe(0, this.sim);
      this._checkCheckpoint(0, this.sim);
    }
  }

  /** Tell the viewer the replay comes from another simulation version, when it does. */
  _notifyVersion(): void {
    if (!replaySimVersionDiffers(this.replay.header)) return;
    this.onVersionNotice?.(String(this.replay.header.simVersion), REPLAY_SIM_VERSION);
  }

  captureKeyframe(tick: number, sim: ReplaySimLike | null = this.sim): boolean {
    if (!sim) return false;
    if (this._keyframes.has(tick)) return true;
    try {
      if (typeof sim.captureKeyframe === 'function') {
        this._keyframes.add(tick, sim.captureKeyframe(), computeSimCheckpointHash(sim));
      } else if (typeof sim.serializeState === 'function') {
        // Fallback for sim-likes without whole-sim keyframes: the save snapshot. It does not carry
        // AI controller state, so a seek from it can differ when AI teams play.
        this._keyframes.add(tick, cloneValue(sim.serializeState()));
      } else {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  /** Start the keyframe of `tick`, the tick the sim is at. `_continueCapture` does the work. */
  _beginCapture(tick: number, sim: ReplaySimLike | null): void {
    if (!sim || this._keyframesOff || this._keyframes.has(tick)) return;
    if (typeof sim.captureKeyframeSteps !== 'function') {
      this.captureKeyframe(tick, sim);
      return;
    }
    this._capture = { tick, steps: sim.captureKeyframeSteps(), hash: computeSimCheckpointHash(sim), spentMs: 0 };
  }

  /** Start a keyframe of the current tick unless one shortly before it does as well. */
  _captureNear(sim: ReplaySimLike | null): void {
    if (this.currentTick - this._keyframes.lastBefore(this.currentTick) < NEAR_INTERVAL_TICKS / 2) return;
    this._beginCapture(this.currentTick, sim);
  }

  /** Go on with a started capture for about `budgetMs`. True when none is left to finish. */
  _continueCapture(budgetMs = Infinity): boolean {
    const capture = this._capture;
    if (!capture) return true;
    const start = performance.now();
    let spent = 0;
    try {
      while (spent < budgetMs) {
        const step = capture.steps.next();
        spent = performance.now() - start;
        if (!step.done) continue;
        this._capture = null;
        this._captureMs = capture.spentMs + spent;
        this._keyframes.add(capture.tick, step.value, capture.hash);
        return true;
      }
    } catch {
      this._capture = null;
      return true;
    }
    capture.spentMs += spent;
    return false;
  }

  /**
   * False when the match is not at `tick` afterwards. A keyframe that does not restore the match it
   * was made of is dropped, and the match is back at tick 0.
   */
  _restoreKeyframe(
    tick: number,
    sim: ReplaySimLike,
    kf = this._keyframes.get(tick),
    hash = this._keyframes.hash(tick)
  ): boolean {
    if (!kf) return false;
    let ok = false;
    try {
      if (isSimKeyframe(kf)) {
        ok = typeof sim.restoreKeyframe === 'function' ? sim.restoreKeyframe(kf) !== false : false;
        ok &&= computeSimCheckpointHash(sim) === hash;
      } else if (typeof sim.restoreState === 'function') {
        ok = sim.restoreState(cloneValue(kf)) !== false;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      if (tick > 0) {
        this._keyframes.delete(tick);
        this._restoreKeyframe(0, sim);
      }
      return false;
    }
    this.currentTick = tick;
    this._fromKeyframe = tick > 0;
    // Restarting before the first mismatch: the re-simulated ticks are checked again.
    if (this.diverged && tick < this.divergedAtTick) {
      this.diverged = false;
      this.divergedAtTick = -1;
      this._mismatchNotified = false;
      this.onDivergenceCleared?.();
      this._notifyVersion();
    }
    return true;
  }

  /** Back to tick 0 and on without other keyframes: one of them seems to have changed the match. */
  _beginAgain(sim: ReplaySimLike): void {
    this._startOver = false;
    this._keyframesOff = true;
    this._capture = null;
    this.ended = false;
    for (const tick of [...this._keyframes.keys()]) if (tick > 0) this._keyframes.delete(tick);
    if (!this._restoreKeyframe(0, sim)) throw new Error('The replay cannot go back to its start');
  }

  _checkCheckpoint(tick: number, sim: ReplaySimLike | null): void {
    if (!sim || this.diverged) return;
    const expected = this._checkpointsByTick.get(tick);
    if (!expected) return;
    const actual = computeSimCheckpointHash(sim);
    if (actual === expected) return;
    if (this._fromKeyframe && tick < this._realMismatchTick) {
      this._startOver = true;
      return;
    }
    this._realMismatchTick = Math.min(tick, this._realMismatchTick);
    this._keyframesOff = false;
    this.diverged = true;
    this.divergedAtTick = tick;
    if (!this._mismatchNotified) {
      this._mismatchNotified = true;
      this.onCheckpointMismatch?.({
        tick,
        expected,
        actual,
        replaySimVersion: this.replay.header.simVersion || 'unknown',
        currentSimVersion: REPLAY_SIM_VERSION,
      });
    }
  }

  /** Playback is over: frees the keyframes. */
  dispose(): void {
    this.stop();
    this._seekId++;
    this._capture = null;
    this._keyframes.dispose();
  }

  setSpeed(speed: number): number {
    const num = Number(speed);
    this.speed = (VALID_PLAYBACK_SPEEDS as readonly number[]).includes(num) ? num : 1;
    // Ticks still owed at the old speed would run in a burst at the new one.
    this.accumulator %= this.stepDt;
    return this.speed;
  }

  getSpeed(): number {
    return this.speed;
  }

  play(): boolean {
    if (this.ended) return false;
    this.playing = true;
    this.paused = false;
    return true;
  }

  pause(): void {
    this.paused = true;
    this.playing = false;
  }

  togglePause(): boolean {
    if (this.playing && !this.paused) {
      this.pause();
    } else {
      this.play();
    }
    return this.playing;
  }

  stop(): void {
    this.playing = false;
    this.paused = false;
    this.accumulator = 0;
  }

  reset(sim: ReplaySimLike | null = this.sim): void {
    this.currentTick = 0;
    this.accumulator = 0;
    this.ended = false;
    this.playing = false;
    this.paused = false;
    this.diverged = false;
    this.divergedAtTick = -1;
    this._mismatchNotified = false;
    this._capture = null;
    this._startOver = false;
    if (sim) {
      this.sim = sim;
      if (!this._restoreKeyframe(0, sim)) {
        this.captureKeyframe(0, sim);
      }
      this.currentTick = 0;
      this._checkCheckpoint(0, sim);
    }
  }

  getCommandsForTick(tick: number): ReplayCommandEntry[] {
    const bucket = this._commandsByTick.get(Math.floor(tick));
    if (!bucket || bucket.length === 0) return [];
    return bucket.map((c) => ({
      tick: c.tick,
      seq: c.seq,
      team: c.team,
      cmd: c.cmd,
      payload: cloneValue(c.payload),
    }));
  }

  _executeTick(
    sim: ReplaySimLike | null,
    checkCheckpoints: boolean,
    keyframeInterval = KEYFRAME_INTERVAL_TICKS
  ): PlaybackStepResult {
    this._continueCapture();
    const tick = this.currentTick;
    if (tick === 0 && !this._keyframes.has(0)) {
      this.captureKeyframe(0, sim);
    }

    const cmds = this.getCommandsForTick(tick);

    if (sim && typeof sim.executeNetCommand === 'function') {
      for (let i = 0; i < cmds.length; i++) {
        const entry = cmds[i];
        sim.executeNetCommand(entry.team, entry.cmd, cloneValue(entry.payload));
      }
    }

    if (this.onTickCommands) {
      this.onTickCommands(tick, cmds);
    }

    if (sim && typeof sim.step === 'function') {
      sim.step(this.stepDt);
    }

    const nextTick = tick + 1;
    this.currentTick = nextTick;

    if (nextTick % keyframeInterval === 0) this._beginCapture(nextTick, sim);

    if (checkCheckpoints) {
      this._checkCheckpoint(nextTick, sim);
    }

    if (this.totalTicks > 0 && this.currentTick >= this.totalTicks && !this._startOver) {
      this.ended = true;
      this.playing = false;
      this.onEnded?.();
    }

    return {
      tick,
      commands: cmds,
      ended: this.ended,
    };
  }

  stepTick(sim: ReplaySimLike | null = this.sim): PlaybackStepResult {
    if (this.ended) {
      return { tick: this.currentTick, commands: [], ended: true };
    }
    const result = this._executeTick(sim, true);
    this._continueCapture();
    return result;
  }

  stepTicks(count: number, sim: ReplaySimLike | null = this.sim): PlaybackStepResult[] {
    const n = Math.max(0, Math.floor(Number(count) || 0));
    const out: PlaybackStepResult[] = [];
    for (let i = 0; i < n && !this.ended; i++) {
      out.push(this.stepTick(sim));
    }
    return out;
  }

  /** Clamps and announces the target of a seek, and starts the match over when it has to. */
  _startSeek(targetTick: number, sim: ReplaySimLike | null): number {
    const clampedTarget = Math.max(0, Math.min(this.totalTicks, Math.floor(Number(targetTick) || 0)));
    if (sim) this.sim = sim;
    this._capture = null;
    this.accumulator = 0;
    this.ended = false;
    this.seekTargetTick = clampedTarget;
    if (this.sim && this._startOver) this._beginAgain(this.sim);
    return clampedTarget;
  }

  /**
   * Whether to seek from the keyframe of `tick`. Going back always restores one; going forward
   * restores one only when it is ahead of where playback already is.
   */
  _seeksFrom(tick: number, clampedTarget: number): boolean {
    return tick >= 0 && (clampedTarget < this.currentTick || tick > this.currentTick);
  }

  _finishSeek(): number {
    this.ended = this.totalTicks > 0 && this.currentTick >= this.totalTicks;
    if (this.ended) {
      this.playing = false;
    }
    return this.currentTick;
  }

  /**
   * Synchronous seek using cached keyframes + deterministic fast-forward. Unpacking a keyframe
   * takes a while, so this one starts from the last that is not packed.
   */
  seekToTick(targetTick: number, sim: ReplaySimLike | null = this.sim): number {
    this._seekId++;
    this.seeking = true;
    try {
      const clampedTarget = this._startSeek(targetTick, sim);
      const activeSim = this.sim;
      for (;;) {
        const from = this._keyframes.lastBefore(clampedTarget, true);
        if (!activeSim || !this._seeksFrom(from, clampedTarget)) break;
        if (this._restoreKeyframe(from, activeSim)) break;
        if (from === 0) throw new Error('The replay cannot go back to its start');
      }
      while (this.currentTick < clampedTarget) {
        this._executeTick(activeSim, true);
        if (activeSim && this._startOver) this._beginAgain(activeSim);
      }
      this._continueCapture();
    } finally {
      this.seeking = false;
      this.seekTargetTick = -1;
    }
    return this._finishSeek();
  }

  /**
   * Chunked non-blocking seek for responsive UI timeline scrubbing.
   */
  async seekToTickAsync(
    targetTick: number,
    sim: ReplaySimLike | null = this.sim,
    opts: SeekAsyncOptions = {}
  ): Promise<number> {
    const chunkSize = Math.max(10, Math.floor(opts.chunkSize ?? 120));
    const maxChunkMs = Number(opts.maxChunkMs) > 0 ? Number(opts.maxChunkMs) : 0;
    const id = ++this._seekId;
    const stopped = () => Boolean(opts.signal?.cancelled) || id !== this._seekId;
    this.seeking = true;
    try {
      const clampedTarget = this._startSeek(targetTick, sim);
      const activeSim = this.sim;
      for (;;) {
        const from = this._keyframes.lastBefore(clampedTarget);
        if (!activeSim || !this._seeksFrom(from, clampedTarget)) break;
        const hash = this._keyframes.hash(from);
        const keyframe = await this._keyframes.load(from);
        if (stopped()) return this.currentTick;
        if (this._restoreKeyframe(from, activeSim, keyframe, hash)) break;
        if (from === 0) throw new Error('The replay cannot go back to its start');
      }
      if (this.currentTick === clampedTarget) this._captureNear(activeSim);
      const seekStart = performance.now();
      while (this.currentTick < clampedTarget || this._capture) {
        if (stopped()) return this.currentTick;
        const chunkStart = performance.now();
        // A long seek draws fewer frames, for they are part of the wait.
        const chunkMs = Math.max(maxChunkMs, Math.min((chunkStart - seekStart) / 20, MAX_SEEK_CHUNK_MS));
        const leftMs = () => (maxChunkMs > 0 ? chunkMs - (performance.now() - chunkStart) : Infinity);
        let ticks = 0;
        do {
          if (!this._continueCapture(leftMs()) || this.currentTick >= clampedTarget) break;
          this._executeTick(activeSim, true);
          if (activeSim && this._startOver) this._beginAgain(activeSim);
          ticks++;
          const left = clampedTarget - this.currentTick;
          if (left <= SEEK_TAIL_TICKS && left % NEAR_INTERVAL_TICKS === 0) this._captureNear(activeSim);
        } while (maxChunkMs > 0 ? leftMs() > 0 : ticks < chunkSize);
        opts.onProgress?.(this.currentTick, clampedTarget);
        if (this.currentTick < clampedTarget || this._capture) await nextTask();
      }
    } finally {
      // A newer seek owns these by now.
      if (id === this._seekId) {
        this.seeking = false;
        this.seekTargetTick = -1;
      }
    }
    return this._finishSeek();
  }

  update(frameDt: number, sim: ReplaySimLike | null = this.sim): PlaybackStepResult[] {
    if (!this.playing || this.paused || this.ended || this.seeking) return [];
    if (!Number.isFinite(frameDt) || frameDt <= 0) return [];

    const dt = Math.min(frameDt, 0.25);
    this.accumulator += dt * this.speed;
    const stepped: PlaybackStepResult[] = [];
    const start = performance.now();
    const realTimeTicks = Math.ceil(dt / this.stepDt);
    // Keyframes close together make going back a few seconds quick. Fast playback and slow machines
    // have no time to spare for them between ticks.
    const interval =
      this.speed <= 2 && this._captureMs <= CHEAP_CAPTURE_MS ? NEAR_INTERVAL_TICKS : KEYFRAME_INTERVAL_TICKS;
    const maxTicksPerFrame = Math.max(32, Math.ceil((0.25 * this.speed) / this.stepDt) + 4);
    while (
      this.accumulator + 1e-9 >= this.stepDt &&
      !this.ended &&
      !this._startOver &&
      stepped.length < maxTicksPerFrame
    ) {
      this.accumulator = Math.max(0, this.accumulator - this.stepDt);
      stepped.push(this._executeTick(sim, true, interval));
      if (stepped.length >= realTimeTicks && performance.now() - start >= FAST_PLAYBACK_MS) {
        // The rest waits for the next frames. A computer that never catches up plays slower than asked.
        this.accumulator = Math.min(this.accumulator, 0.25 * this.speed);
        break;
      }
    }
    if (this._startOver) {
      if (this.onReplayAgain) this.onReplayAgain(this.currentTick);
      else void this.seekToTickAsync(this.currentTick, sim);
      return stepped;
    }
    this._continueCapture(CAPTURE_SLICE_MS);
    return stepped;
  }

  getState(): PlaybackState {
    const total = Math.max(0, this.totalTicks);
    const progress = total > 0 ? Math.min(1, this.currentTick / total) : 0;
    return {
      playing: this.playing,
      paused: this.paused,
      ended: this.ended,
      seeking: this.seeking,
      seekTargetTick: this.seekTargetTick,
      speed: this.speed,
      currentTick: this.currentTick,
      totalTicks: total,
      progress,
      elapsedSec: this.currentTick * this.stepDt,
      totalSec: total * this.stepDt,
      diverged: this.diverged,
      header: this.replay.header,
    };
  }
}

export class ReplayManager {
  _recording: boolean;
  _header: ReplayHeader;
  _commands: ReplayCommandEntry[];
  _events: ReplayTimelineEvent[];
  _chat: ReplayChatEntry[];
  _checkpoints: ReplayCheckpoint[];
  _summary: ReplaySummary | null;
  _cmdSeq: number;
  _createdAt: number;
  _totalTicks: number;
  playback: PlaybackController | null;

  constructor() {
    this._recording = false;
    this._header = normalizeHeader({});
    this._commands = [];
    this._events = [];
    this._chat = [];
    this._checkpoints = [];
    this._summary = null;
    this._cmdSeq = 0;
    this._createdAt = 0;
    this._totalTicks = 0;
    this.playback = null;
  }

  startRecording(header: ReplayHeaderInput = {}): void {
    this._recording = true;
    this._header = normalizeHeader(header);
    this._commands = [];
    this._events = [];
    this._chat = [];
    this._checkpoints = [];
    this._summary = null;
    this._cmdSeq = 0;
    this._createdAt = Date.now();
    this._totalTicks = 0;
  }

  isRecording(): boolean {
    return this._recording;
  }

  getCommandCount(): number {
    return this._commands.length;
  }

  setTitle(title: string): void {
    const clean = sanitizeReplayText(title, 80, '');
    if (clean) this._header.title = clean;
  }

  advanceTick(tick: number): void {
    if (!this._recording) return;
    const t = Math.max(0, Math.floor(Number(tick) || 0));
    if (t > this._totalTicks) this._totalTicks = t;
  }

  setTotalTicks(tick: number): void {
    const t = Math.max(0, Math.floor(Number(tick) || 0));
    this._totalTicks = Math.max(this._totalTicks, t);
  }

  recordCommand(
    tick: number,
    command: ReplayCommandInput | number,
    maybeCmd: string | undefined = undefined,
    maybePayload: Record<string, unknown> | undefined = undefined
  ): ReplayCommandEntry | null {
    if (!this._recording) return null;
    const entry = normalizeCommandEntry(tick, command, maybeCmd, maybePayload, this._cmdSeq++);
    this._commands.push(entry);
    if (entry.tick + 1 > this._totalTicks) {
      this._totalTicks = entry.tick + 1;
    }
    return entry;
  }

  recordEvent(event: ReplayTimelineEvent): void {
    if (!this._recording) return;
    const clean = normalizeEvents([event])[0];
    if (clean) this._events.push(clean);
  }

  recordChat(tick: number, team: number, senderName: string, text: string): void {
    if (!this._recording) return;
    const clean = normalizeChat([{ tick, team, senderName, text }])[0];
    if (clean) this._chat.push(clean);
  }

  recordCheckpoint(tick: number, hash: string): void {
    if (!this._recording || !hash) return;
    const cleanTick = Math.max(0, Math.floor(Number(tick) || 0));
    if (this._checkpoints.length > 0 && this._checkpoints[this._checkpoints.length - 1].tick === cleanTick) return;
    this._checkpoints.push({ tick: cleanTick, hash: String(hash) });
  }

  setSummary(summary: Partial<ReplaySummary>): void {
    const total = Math.max(this._totalTicks, 0);
    const merged = {
      ...summary,
      events: Array.isArray(summary.events) && summary.events.length > 0 ? summary.events : this._events,
    };
    this._summary = normalizeSummary(merged, this._header, total, REPLAY_TICK_RATE);
  }

  stopRecording(finalTick: number | null = null, summary: Partial<ReplaySummary> | null = null): ReplayData {
    if (finalTick !== null && finalTick !== undefined && Number.isFinite(Number(finalTick))) {
      this._totalTicks = Math.max(this._totalTicks, Math.max(0, Math.floor(Number(finalTick))));
    }
    if (summary) {
      this.setSummary(summary);
    }
    this._recording = false;
    return this.getReplayData();
  }

  /** Resumes recording on the active stream after transitioning Holdout Victory into Endless (#187). */
  resumeRecording(): void {
    this._recording = true;
    this._summary = null;
  }

  getReplayData(): ReplayData {
    const sortedCommands = this._commands.slice().sort((a, b) => a.tick - b.tick || a.seq - b.seq);
    const minTotal = sortedCommands.length > 0 ? sortedCommands[sortedCommands.length - 1].tick + 1 : 0;
    const totalTicks = Math.max(this._totalTicks, minTotal);
    const header = normalizeHeader(this._header);
    const summary = this._summary
      ? normalizeSummary(
          { ...this._summary, events: this._events.length > 0 ? this._events : this._summary.events },
          header,
          totalTicks,
          REPLAY_TICK_RATE
        )
      : normalizeSummary({ events: this._events }, header, totalTicks, REPLAY_TICK_RATE);

    return {
      format: REPLAY_FORMAT,
      v: REPLAY_VERSION,
      mapgenVersion: this._header.mapgenVersion,
      tickRate: REPLAY_TICK_RATE,
      createdAt: this._createdAt || Date.now(),
      header,
      totalTicks,
      commands: sortedCommands.map((c) => ({
        tick: c.tick,
        seq: c.seq,
        team: c.team,
        cmd: c.cmd,
        payload: cloneValue(c.payload),
      })),
      summary,
      chat: this._chat.slice().sort((a, b) => a.tick - b.tick),
      checkpoints: this._checkpoints.slice().sort((a, b) => a.tick - b.tick),
    };
  }

  async exportReplayBytes(replayData: unknown = this.getReplayData()): Promise<Uint8Array<ArrayBuffer>> {
    const normalized = validateAndNormalizeReplay(replayData);
    const json = JSON.stringify(normalized);
    const { bytes } = await gzipString(json);
    return bytes;
  }

  async exportReplayBlob(replayData: unknown = this.getReplayData()): Promise<Blob> {
    const bytes = await this.exportReplayBytes(replayData);
    const mime = isGzipBytes(bytes) ? 'application/gzip' : 'application/json';
    return new Blob([bytes], { type: mime });
  }

  async importReplayData(
    input: string | Uint8Array | ArrayBuffer | Blob | Record<string, unknown>
  ): Promise<ReplayData> {
    if (input == null) {
      throw new Error('Cannot import empty replay data');
    }

    let parsed: unknown = null;
    if (typeof input === 'string') {
      parsed = JSON.parse(input);
    } else if (input instanceof Uint8Array) {
      const json = await gunzipToString(input);
      parsed = JSON.parse(json);
    } else if (input instanceof ArrayBuffer) {
      const json = await gunzipToString(new Uint8Array(input));
      parsed = JSON.parse(json);
    } else if (
      typeof Blob !== 'undefined' &&
      (input instanceof Blob || typeof (input as unknown as { arrayBuffer?: unknown }).arrayBuffer === 'function')
    ) {
      const buf = await (input as unknown as Blob).arrayBuffer();
      const json = await gunzipToString(new Uint8Array(buf));
      parsed = JSON.parse(json);
    } else if (typeof input === 'object') {
      parsed = input;
    } else {
      throw new Error('Unsupported replay import input type');
    }

    return validateAndNormalizeReplay(parsed);
  }

  createPlayback(replayData: unknown, options: PlaybackOptions = {}): PlaybackController {
    return new PlaybackController(replayData, options);
  }

  loadReplay(replayData: unknown, options: PlaybackOptions = {}): PlaybackController {
    this.playback?.dispose();
    this.playback = new PlaybackController(replayData, options);
    return this.playback;
  }

  setPlaybackSpeed(speed: number): number {
    return this.playback ? this.playback.setSpeed(speed) : 1;
  }

  play(): boolean {
    return this.playback ? this.playback.play() : false;
  }

  pause(): void {
    this.playback?.pause();
  }

  stepPlaybackTick(sim: ReplaySimLike | null = null): PlaybackStepResult | null {
    return this.playback ? this.playback.stepTick(sim || this.playback.sim) : null;
  }

  updatePlayback(frameDt: number, sim: ReplaySimLike | null = null): PlaybackStepResult[] {
    return this.playback ? this.playback.update(frameDt, sim || this.playback.sim) : [];
  }

  getPlaybackState(): PlaybackState | null {
    return this.playback ? this.playback.getState() : null;
  }

  stopPlayback(): void {
    this.playback?.dispose();
    this.playback = null;
  }
}
