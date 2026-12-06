/**
 * Last Skirmish Setup (`src/ui/skirmishSetupStore.ts`).
 *
 * Remembers the Skirmish Setup the player last launched solo, under `malfuture.skirmishSetup.v1`, so the
 * lobby opens on it after a reload. Only solo launches write it (Deploy Skirmish, Guided Skirmish,
 * PLAY AGAIN, NEW SEED REMATCH); multiplayer, replays, observers and loaded saves never do.
 *
 * The record holds what the lobby showed, not the resolved match config: a "random" faction stays random
 * and a typed seed stays as typed. Every field is checked on load and a bad one is dropped, so the lobby
 * keeps its own default for it. UI-layer module, Node-safe; nothing on the simulation path imports it.
 */
import {
  AI_DIFFICULTIES,
  FACTIONS,
  GAUNTLET_MAP_BY_ID,
  MAPS,
  NOMAD_MAP_BY_ID,
  PROCEDURAL_OPTIONS,
  SIEGE_MAP_BY_ID,
  normalizeGauntletConfig,
  normalizeMonolithSiegeConfig,
  normalizeNomadicConfig,
  normalizeSiegeConfig,
  normalizeSuperweaponRaceConfig,
} from '../game/config.js';
import type {
  GauntletConfig,
  MonolithSiegeConfig,
  NomadicConfig,
  SiegeConfig,
  SiegeRole,
  SuperweaponRaceConfig,
} from '../game/types.js';
import { normalizeMonolithSlotRoles } from '../net/netSync.js';
import { TEAM_COLORS } from '../assets/palette.js';
import { EXPANSION_MUTATOR_DEFAULTS, type ExpansionMutators } from './expansionHud.js';

export const normalizeSuperweaponConfig = normalizeSuperweaponRaceConfig;

export const SKIRMISH_SETUP_STORAGE_KEY = 'malfuture.skirmishSetup.v1';
export const SKIRMISH_SETUP_VERSION = 1;
/** The Starting Credits buttons in Skirmish Setup. */
export const LOBBY_CREDIT_OPTIONS: readonly number[] = Object.freeze([1000, 1500, 3000, 7500]);
export const PROCEDURAL_PLAYER_COUNTS: readonly number[] = Object.freeze([2, 3, 4, 6]);
const MAX_TEAMS = 6;
const MAX_SEED_TEXT = 16;

export interface SkirmishSetupSlot {
  isHuman?: boolean;
  faction?: string;
  difficulty?: string;
  allianceTeam?: number;
  siegeRole?: SiegeRole;
  colorIndex?: number;
}

export interface SkirmishSetupProcedural {
  players?: number;
  theme?: string;
  resources?: string;
  urbanDensity?: string;
  waterLevel?: string;
  /** The seed field as the player left it: digits or free text. */
  seedText?: string;
}

export interface SkirmishSetupRecord {
  version: number;
  gameMode?:
    | 'skirmish'
    | 'siege_protocol'
    | 'monolith_siege'
    | 'superweapon_race'
    | 'nomadic_mcv'
    | 'tactical_gauntlet';
  siegeConfig?: SiegeConfig;
  monolithSiegeConfig?: MonolithSiegeConfig;
  superweaponConfig?: SuperweaponRaceConfig;
  nomadicConfig?: NomadicConfig;
  gauntletConfig?: GauntletConfig;
  includeSkirmishMaps?: boolean;
  /** A preset map id or `'procedural'`. */
  mapId?: string;
  procedural?: SkirmishSetupProcedural;
  startingCredits?: number;
  mutators?: Partial<ExpansionMutators>;
  players?: number;
  slots: SkirmishSetupSlot[];
}

/** The parts of the dialogs' `lobbyState` the record is taken from. */
export interface SkirmishLobbyLike {
  gameMode?: string;
  siegeConfig?: Partial<SiegeConfig>;
  monolithSiegeConfig?: Partial<MonolithSiegeConfig>;
  superweaponConfig?: Partial<SuperweaponRaceConfig>;
  nomadicConfig?: Partial<NomadicConfig>;
  gauntletConfig?: Partial<GauntletConfig>;
  includeSkirmishMaps?: boolean;
  mapId?: string;
  procedural?: {
    enabled?: boolean;
    players?: number;
    theme?: string;
    resources?: string;
    urbanDensity?: string;
    waterLevel?: string;
    seed?: number;
    seedText?: string;
  };
  startingCredits?: number;
  mutators?: Partial<ExpansionMutators> | Record<string, unknown>;
  slots?: Array<Partial<SkirmishSetupSlot> | null | undefined>;
}

export interface SkirmishSetupStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

/** The procedural seed field's value as a map seed: digits are the seed, other text is hashed. */
export function parseSeedValue(raw: unknown): number {
  const s = String(raw ?? '').trim();
  if (!s) return 1337;
  if (/^\d+$/.test(s)) {
    const n = parseInt(s, 10);
    return Number.isFinite(n) && n > 0 ? n % 2147483647 : 1337;
  }
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 999999) + 1;
}

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const hasId = (list: ReadonlyArray<{ id: string }>, v: unknown): v is string =>
  typeof v === 'string' && list.some((o) => o.id === v);
const intIn = (v: unknown, lo: number, hi: number): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : undefined;

function normalizeMutators(raw: unknown): Partial<ExpansionMutators> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, def] of Object.entries(EXPANSION_MUTATOR_DEFAULTS)) {
    const v = raw[key];
    if (typeof def === 'boolean') {
      if (typeof v === 'boolean') out[key] = v;
    } else if (key === 'caches') {
      if (v === 'off' || v === 'standard' || v === 'chaos') out[key] = v;
    } else if (key === 'disasters') {
      if (v === 'off' || v === 'rare' || v === 'standard' || v === 'chaos') out[key] = v;
    }
  }
  return Object.keys(out).length ? (out as Partial<ExpansionMutators>) : undefined;
}

function normalizeProcedural(raw: unknown): SkirmishSetupProcedural | undefined {
  if (!isRecord(raw)) return undefined;
  const out: SkirmishSetupProcedural = {};
  if (typeof raw.players === 'number' && PROCEDURAL_PLAYER_COUNTS.includes(raw.players)) out.players = raw.players;
  if (hasId(PROCEDURAL_OPTIONS.themes, raw.theme)) out.theme = raw.theme;
  if (hasId(PROCEDURAL_OPTIONS.resources, raw.resources)) out.resources = raw.resources;
  if (hasId(PROCEDURAL_OPTIONS.urbanDensity, raw.urbanDensity)) out.urbanDensity = raw.urbanDensity;
  if (hasId(PROCEDURAL_OPTIONS.waterLevel, raw.waterLevel)) out.waterLevel = raw.waterLevel;
  const seedText =
    typeof raw.seedText === 'string'
      ? raw.seedText.trim()
      : typeof raw.seedText === 'number'
        ? String(raw.seedText)
        : '';
  if (seedText && seedText.length <= MAX_SEED_TEXT) out.seedText = seedText;
  return Object.keys(out).length ? out : undefined;
}

function normalizeSlot(raw: unknown, idx: number, isSiege = false, isMonolithSiege = false): SkirmishSetupSlot {
  // Solo Setup has one human, in the first slot; every other slot is an AI commander.
  const slot: SkirmishSetupSlot = { isHuman: idx === 0 };
  if (!isRecord(raw)) {
    if (isSiege) slot.allianceTeam = 1;
    if (isMonolithSiege) {
      slot.siegeRole = idx === 0 ? 'defender' : 'attacker';
      slot.allianceTeam = slot.siegeRole === 'defender' ? 1 : 2;
    }
    return slot;
  }
  if (typeof raw.faction === 'string' && (raw.faction === 'random' || FACTIONS[raw.faction]))
    slot.faction = raw.faction;
  if (
    idx > 0 &&
    typeof raw.difficulty === 'string' &&
    Object.prototype.hasOwnProperty.call(AI_DIFFICULTIES, raw.difficulty)
  ) {
    slot.difficulty = raw.difficulty;
  }
  if (isSiege) {
    slot.allianceTeam = 1;
  } else if (isMonolithSiege) {
    const role: SiegeRole =
      raw.siegeRole === 'defender' || raw.siegeRole === 'attacker'
        ? raw.siegeRole
        : idx === 0
          ? 'defender'
          : 'attacker';
    slot.siegeRole = role;
    slot.allianceTeam = role === 'defender' ? 1 : 2;
  } else {
    const team = intIn(raw.allianceTeam, 1, MAX_TEAMS);
    if (team !== undefined) slot.allianceTeam = team;
  }
  const color = intIn(raw.colorIndex, 0, TEAM_COLORS.length - 1);
  if (color !== undefined) slot.colorIndex = color;
  return slot;
}

/**
 * Checks a stored record field by field. Returns null for anything that is not a version 1 record; a bad
 * field inside a good record is left out, so the lobby keeps its default for it.
 */
export function normalizeSkirmishSetup(raw: unknown): SkirmishSetupRecord | null {
  if (!isRecord(raw) || raw.version !== SKIRMISH_SETUP_VERSION) return null;
  const record: SkirmishSetupRecord = { version: SKIRMISH_SETUP_VERSION, slots: [] };
  const isSiege = raw.gameMode === 'siege_protocol';
  const isMonolithSiege = raw.gameMode === 'monolith_siege';
  const isDoomsday = raw.gameMode === 'superweapon_race';
  const isNomadic = raw.gameMode === 'nomadic_mcv';
  const isGauntlet = raw.gameMode === 'tactical_gauntlet';
  if (isSiege) {
    record.gameMode = 'siege_protocol';
    if (isRecord(raw.siegeConfig)) {
      record.siegeConfig = normalizeSiegeConfig(raw.siegeConfig as Partial<SiegeConfig>);
    }
    if (typeof raw.includeSkirmishMaps === 'boolean') {
      record.includeSkirmishMaps = raw.includeSkirmishMaps;
    }
  } else if (isMonolithSiege) {
    record.gameMode = 'monolith_siege';
    if (isRecord(raw.monolithSiegeConfig)) {
      record.monolithSiegeConfig = normalizeMonolithSiegeConfig(
        raw.monolithSiegeConfig as Partial<MonolithSiegeConfig>
      );
    }
  } else if (isDoomsday) {
    record.gameMode = 'superweapon_race';
    if (isRecord(raw.superweaponConfig)) {
      record.superweaponConfig = normalizeSuperweaponRaceConfig(
        raw.superweaponConfig as Partial<SuperweaponRaceConfig>
      );
    }
  } else if (isNomadic) {
    record.gameMode = 'nomadic_mcv';
    if (isRecord(raw.nomadicConfig)) {
      record.nomadicConfig = normalizeNomadicConfig(raw.nomadicConfig as Partial<NomadicConfig>);
    }
  } else if (isGauntlet) {
    record.gameMode = 'tactical_gauntlet';
    if (isRecord(raw.gauntletConfig)) {
      record.gauntletConfig = normalizeGauntletConfig(raw.gauntletConfig as Partial<GauntletConfig>);
    }
  } else if (raw.gameMode === 'skirmish') {
    record.gameMode = 'skirmish';
  }
  const mapId = typeof raw.mapId === 'string' && (raw.mapId === 'procedural' || MAPS[raw.mapId]) ? raw.mapId : null;
  if (mapId) record.mapId = mapId;
  const procedural = normalizeProcedural(raw.procedural);
  if (procedural) record.procedural = procedural;
  if (typeof raw.startingCredits === 'number' && LOBBY_CREDIT_OPTIONS.includes(raw.startingCredits)) {
    record.startingCredits = raw.startingCredits;
  }
  const mutators = normalizeMutators(raw.mutators);
  if (mutators) record.mutators = mutators;

  // The roster has as many slots as the chosen map seats; with no valid map the roster is not restored.
  let players: number | null = null;
  if (isSiege && mapId) {
    if (mapId === 'procedural') {
      const procP = procedural?.players ?? null;
      players = procP && procP >= 1 && procP <= 4 ? procP : 4;
    } else {
      const storedP = intIn(raw.players, 1, 4);
      players = storedP ?? Math.max(1, Math.min(4, Number(MAPS[mapId].players) || 1));
    }
  } else if (isNomadic && mapId && NOMAD_MAP_BY_ID[mapId]) {
    const supported = NOMAD_MAP_BY_ID[mapId].supportedPlayers;
    const storedP = intIn(raw.players, 2, 6);
    players = storedP && (!supported || supported.includes(storedP)) ? storedP : Number(MAPS[mapId].players) || 4;
  } else if (isMonolithSiege && mapId && SIEGE_MAP_BY_ID[mapId]) {
    const supported = SIEGE_MAP_BY_ID[mapId].supportedPlayers;
    const storedP = intIn(raw.players, 2, 4);
    players = storedP && (!supported || supported.includes(storedP)) ? storedP : Number(MAPS[mapId].players) || 4;
  } else if (isGauntlet) {
    const storedP = intIn(raw.players, 1, 2);
    players = storedP ?? 1;
    if (mapId && !GAUNTLET_MAP_BY_ID[mapId]) {
      delete record.mapId;
    }
  } else {
    players = mapId === 'procedural' ? (procedural?.players ?? null) : mapId ? Number(MAPS[mapId].players) : null;
  }
  const minPlayers = isSiege || isGauntlet ? 1 : 2;
  if (players && players >= minPlayers) {
    const rawSlots = Array.isArray(raw.slots) ? raw.slots : [];
    record.players = players;
    record.slots = Array.from({ length: players }, (_, i) =>
      normalizeSlot(rawSlots[i], i, isSiege || isGauntlet, isMonolithSiege)
    );
    if (isMonolithSiege) {
      normalizeMonolithSlotRoles(record.slots);
    }
  }
  return record;
}

/** The record for what the lobby shows now, for `playerCount` active slots. */
export function captureSkirmishSetup(lobby: SkirmishLobbyLike, playerCount: number): SkirmishSetupRecord {
  const proc = lobby.procedural || {};
  const isProc = Boolean(proc.enabled || lobby.mapId === 'procedural');
  const isSiege = lobby.gameMode === 'siege_protocol';
  const isMonolithSiege = lobby.gameMode === 'monolith_siege';
  const isDoomsday = lobby.gameMode === 'superweapon_race';
  const isNomadic = lobby.gameMode === 'nomadic_mcv';
  const isGauntlet = lobby.gameMode === 'tactical_gauntlet';
  const raw: Record<string, unknown> = {
    version: SKIRMISH_SETUP_VERSION,
    ...(isSiege
      ? { gameMode: 'siege_protocol' }
      : isMonolithSiege
        ? { gameMode: 'monolith_siege' }
        : isDoomsday
          ? { gameMode: 'superweapon_race' }
          : isNomadic
            ? { gameMode: 'nomadic_mcv' }
            : isGauntlet
              ? { gameMode: 'tactical_gauntlet' }
              : {}),
    ...(isSiege && lobby.siegeConfig ? { siegeConfig: lobby.siegeConfig } : {}),
    ...(isMonolithSiege && lobby.monolithSiegeConfig ? { monolithSiegeConfig: lobby.monolithSiegeConfig } : {}),
    ...(isDoomsday && lobby.superweaponConfig ? { superweaponConfig: lobby.superweaponConfig } : {}),
    ...(isNomadic && lobby.nomadicConfig ? { nomadicConfig: lobby.nomadicConfig } : {}),
    ...(isGauntlet && lobby.gauntletConfig ? { gauntletConfig: lobby.gauntletConfig } : {}),
    ...(isSiege && typeof lobby.includeSkirmishMaps === 'boolean'
      ? { includeSkirmishMaps: lobby.includeSkirmishMaps }
      : {}),
    mapId: isProc ? 'procedural' : lobby.mapId,
    procedural: {
      // As the launch does: the procedural card takes the active seat count, also for a preset map.
      players: playerCount,
      theme: proc.theme,
      resources: proc.resources,
      urbanDensity: proc.urbanDensity,
      waterLevel: proc.waterLevel,
      seedText: proc.seedText ?? (proc.seed != null ? String(proc.seed) : undefined),
    },
    startingCredits: lobby.startingCredits,
    mutators: lobby.mutators,
    players: playerCount,
    slots: (lobby.slots || []).slice(0, playerCount).map((s) => ({ ...(s || {}) })),
  };
  return normalizeSkirmishSetup(raw) ?? { version: SKIRMISH_SETUP_VERSION, slots: [] };
}

/**
 * PLAY AGAIN and NEW SEED REMATCH launch from a lobby the previous launch overwrote with the resolved
 * factions and the numeric seed. A slot whose faction is still what "random" rolled last time stays
 * "random", and a seed field that still names the same map seed keeps the text the player typed.
 */
export function carryRelaunchChoices(
  prev: SkirmishSetupRecord | null,
  captured: SkirmishSetupRecord,
  lastLaunch: { slots?: Array<{ faction?: string } | null | undefined> | null } = {}
): SkirmishSetupRecord {
  if (!prev) return captured;
  const slots = captured.slots.map((slot, i) => {
    const wasRandom = prev.slots[i]?.faction === 'random';
    const rolled = lastLaunch.slots?.[i]?.faction;
    return wasRandom && slot.faction && slot.faction === rolled ? { ...slot, faction: 'random' } : slot;
  });
  const prevText = prev.procedural?.seedText;
  const nextText = captured.procedural?.seedText;
  const procedural =
    captured.procedural && prevText && nextText && parseSeedValue(prevText) === parseSeedValue(nextText)
      ? { ...captured.procedural, seedText: prevText }
      : captured.procedural;
  return { ...captured, ...(procedural ? { procedural } : {}), slots };
}

/** The launches that write the last setup. Anything else (multiplayer, replay, observer, a loaded save, boot) does not. */
export const SKIRMISH_SETUP_SAVE_TRIGGERS: readonly string[] = Object.freeze([
  'deploy',
  'guided',
  'playAgain',
  'newSeedRematch',
]);

export function shouldRememberSkirmishSetup({
  trigger,
  online = false,
  lobbyRole = 'offline',
}: {
  trigger: string;
  online?: boolean;
  lobbyRole?: string;
}): boolean {
  return SKIRMISH_SETUP_SAVE_TRIGGERS.includes(trigger) && !online && lobbyRole !== 'host' && lobbyRole !== 'guest';
}

/** The stored setup goes into the solo lobby at boot, never over a room the player is joining or in. */
export function shouldRestoreSkirmishSetup({
  joining = false,
  externalMatch = false,
  lobbyRole = 'offline',
}: {
  joining?: boolean;
  externalMatch?: boolean;
  lobbyRole?: string;
}): boolean {
  return !joining && !externalMatch && lobbyRole !== 'host' && lobbyRole !== 'guest';
}

/** The options `DialogsController.setSkirmishOptions` takes for a record. */
export function skirmishSetupToOptions(record: SkirmishSetupRecord): Record<string, unknown> {
  const opts: Record<string, unknown> = {};
  if (record.gameMode) opts.gameMode = record.gameMode;
  if (record.siegeConfig) opts.siegeConfig = { ...record.siegeConfig };
  if (record.monolithSiegeConfig) opts.monolithSiegeConfig = { ...record.monolithSiegeConfig };
  if (record.superweaponConfig) opts.superweaponConfig = { ...record.superweaponConfig };
  if (record.nomadicConfig) opts.nomadicConfig = { ...record.nomadicConfig };
  if (record.gauntletConfig) opts.gauntletConfig = { ...record.gauntletConfig };
  if (typeof record.includeSkirmishMaps === 'boolean') opts.includeSkirmishMaps = record.includeSkirmishMaps;
  if (record.gameMode === 'siege_protocol' && record.players) opts.siegePlayers = record.players;
  if (record.gameMode === 'monolith_siege' && record.players) opts.monolithPlayers = record.players;
  if (record.gameMode === 'nomadic_mcv' && record.players) opts.nomadicPlayers = record.players;
  if (record.gameMode === 'tactical_gauntlet' && record.players) opts.gauntletPlayers = record.players;
  if (record.mapId) opts.mapId = record.mapId;
  if (record.procedural) {
    const { seedText, ...rest } = record.procedural;
    opts.procedural = {
      ...rest,
      enabled: record.mapId === 'procedural',
      ...(seedText ? { seed: seedText } : {}),
    };
  }
  if (record.startingCredits) opts.startingCredits = record.startingCredits;
  if (record.mutators) opts.mutators = { ...record.mutators };
  const minSlots = record.gameMode === 'siege_protocol' || record.gameMode === 'tactical_gauntlet' ? 1 : 2;
  if (record.slots.length >= minSlots) {
    opts.slots = record.slots.map((s, i) => ({ ...s, slotIndex: i }));
  }
  return opts;
}

function resolveStorage(storage?: SkirmishSetupStorageLike | null): SkirmishSetupStorageLike | null {
  if (storage) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Accessing localStorage can throw in restricted frames
  }
  return null;
}

export function parseSkirmishSetup(text: string | null | undefined): SkirmishSetupRecord | null {
  if (!text) return null;
  try {
    return normalizeSkirmishSetup(JSON.parse(text));
  } catch {
    return null;
  }
}

export function serializeSkirmishSetup(record: SkirmishSetupRecord): string {
  return JSON.stringify(normalizeSkirmishSetup(record) ?? { version: SKIRMISH_SETUP_VERSION, slots: [] });
}

export function loadSkirmishSetup(storage?: SkirmishSetupStorageLike | null): SkirmishSetupRecord | null {
  try {
    return parseSkirmishSetup(resolveStorage(storage)?.getItem(SKIRMISH_SETUP_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveSkirmishSetup(record: SkirmishSetupRecord, storage?: SkirmishSetupStorageLike | null): void {
  try {
    resolveStorage(storage)?.setItem(SKIRMISH_SETUP_STORAGE_KEY, serializeSkirmishSetup(record));
  } catch {
    // Ignore storage quota / private mode failures
  }
}
