/**
 * Homepage & Pre-Match WebMCP Discovery Tools:
 * `get_game_overview`, `list_game_options`, `configure_skirmish`,
 * `start_skirmish`, and `join_multiplayer_lobby`.
 *
 * Registered while the player is on the home/skirmish setup screen before a match starts
 * so WebMCP-capable agents immediately discover the game, inspect modes/factions/maps,
 * configure a match, start a solo skirmish, or host/join a multiplayer room.
 */

import {
  AI_DIFFICULTIES,
  FACTIONS,
  FACTION_ORDER,
  MAPS,
  getMapsForMode,
  normalizeGameModeId,
} from '../../game/config.js';
import type { FactionId, GameModeId } from '../../game/types.js';
import { getModeBrief } from '../../ui/lobbyModeBriefs.js';
import type { WebMcpToolDefinitionLike } from '../webmcp.js';

export const WEBMCP_HOME_TOOL_NAMES = Object.freeze([
  'get_session_status',
  'get_game_rules',
  'get_game_overview',
  'list_game_options',
  'configure_skirmish',
  'start_skirmish',
  'join_multiplayer_lobby',
  'set_callsign',
  'set_client_settings',
] as const);

export const HOME_GAME_MODES: readonly GameModeId[] = Object.freeze([
  'skirmish',
  'siege_protocol',
  'monolith_siege',
  'superweapon_race',
  'nomadic_mcv',
  'tactical_gauntlet',
]);

export interface HomeSkirmishPatch {
  gameMode?: GameModeId;
  mapId?: string;
  faction?: FactionId | 'random';
  aiFaction?: FactionId | 'random';
  difficulty?: string;
  players?: number;
  startingCredits?: number;
  seed?: number;
}

export interface HomeOpenLobbyEntry {
  roomCode: string;
  hostName?: string;
  mapId?: string;
  gameMode?: string;
  players?: number;
  maxPlayers?: number;
}

export interface HomeSetupState {
  lobbyMode: 'solo' | 'multiplayer';
  skirmishOpen: boolean;
  hasActiveMatch: boolean;
  gameMode: GameModeId | string;
  mapId: string;
  playerFaction: string;
  aiFaction: string;
  difficulty: string;
  players: number;
  startingCredits: number;
  seed?: number;
  openLobbies?: HomeOpenLobbyEntry[];
}

export interface HomeToolActions {
  getHomeState: () => HomeSetupState;
  configureSkirmish: (patch: HomeSkirmishPatch) => HomeSetupState;
  startSkirmish: (patch?: HomeSkirmishPatch) => Promise<{ ok: boolean; error?: string; launched?: HomeSetupState }>;
  joinMultiplayerLobby?: (opts: {
    action: 'join' | 'host';
    roomCode?: string;
    callsign?: string;
  }) => Promise<{ ok: boolean; error?: string; role?: string; roomCode?: string; state?: unknown }>;
  refreshOpenLobbies?: () => Promise<HomeOpenLobbyEntry[]>;
}

export interface HomeToolContext {
  wrapTool: <TInput extends Record<string, unknown>>(
    def: Omit<WebMcpToolDefinitionLike, 'execute'>,
    handler: (input: TInput) => unknown | Promise<unknown>
  ) => WebMcpToolDefinitionLike;
  actions: HomeToolActions | null;
  isOnline: () => boolean;
  onAction: (info: { cmd: string; payload: Record<string, unknown>; summary: string; remote: boolean }) => void;
}

function summarizeModes() {
  return HOME_GAME_MODES.map((id) => {
    const brief = getModeBrief(id);
    return {
      id,
      kind: brief.kind,
      tagline: brief.tagline,
    };
  });
}

function summarizeFactions() {
  return FACTION_ORDER.map((id) => {
    const f = FACTIONS[id];
    return {
      id,
      name: f?.name || id,
      tagline: f?.tagline || '',
    };
  });
}

function summarizeDifficulties() {
  return Object.entries(AI_DIFFICULTIES).map(([id, d]) => ({
    id,
    label: (d as { label?: string }).label || id,
  }));
}

function sanitizePatch(raw: Record<string, unknown>): { patch: HomeSkirmishPatch; error?: string } {
  const patch: HomeSkirmishPatch = {};
  if (raw.gameMode !== undefined) {
    const rawMode = String(raw.gameMode);
    if (!(HOME_GAME_MODES as readonly string[]).includes(rawMode)) {
      return { patch, error: `Unknown gameMode "${rawMode}". Choose one of: ${HOME_GAME_MODES.join(', ')}.` };
    }
    patch.gameMode = normalizeGameModeId(rawMode);
  }
  if (raw.mapId !== undefined) {
    const mapId = String(raw.mapId).trim();
    if (!mapId || (mapId !== 'procedural' && !MAPS[mapId])) {
      return { patch, error: `Unknown mapId "${mapId}". Call list_game_options to inspect valid map IDs.` };
    }
    patch.mapId = mapId;
  }
  if (raw.faction !== undefined) {
    const fac = String(raw.faction);
    if (fac !== 'random' && !FACTIONS[fac as FactionId]) {
      return { patch, error: `Unknown faction "${fac}". Choose "random" or one of: ${FACTION_ORDER.join(', ')}.` };
    }
    patch.faction = fac as FactionId | 'random';
  }
  if (raw.aiFaction !== undefined) {
    const fac = String(raw.aiFaction);
    if (fac !== 'random' && !FACTIONS[fac as FactionId]) {
      return { patch, error: `Unknown aiFaction "${fac}". Choose "random" or one of: ${FACTION_ORDER.join(', ')}.` };
    }
    patch.aiFaction = fac as FactionId | 'random';
  }
  if (raw.difficulty !== undefined) {
    const diff = String(raw.difficulty);
    if (!Object.prototype.hasOwnProperty.call(AI_DIFFICULTIES, diff)) {
      return {
        patch,
        error: `Unknown difficulty "${diff}". Choose one of: ${Object.keys(AI_DIFFICULTIES).join(', ')}.`,
      };
    }
    patch.difficulty = diff;
  }
  if (raw.players !== undefined) {
    const p = Number(raw.players);
    if (!Number.isInteger(p) || p < 1 || p > 6) {
      return { patch, error: 'players must be an integer between 1 and 6' };
    }
    patch.players = p;
  }
  if (raw.startingCredits !== undefined) {
    const c = Number(raw.startingCredits);
    if (!Number.isFinite(c) || c < 500 || c > 20000) {
      return { patch, error: 'startingCredits must be between 500 and 20000' };
    }
    patch.startingCredits = Math.round(c);
  }
  if (raw.seed !== undefined) {
    const s = Number(raw.seed);
    if (!Number.isInteger(s) || s < 0) {
      return { patch, error: 'seed must be a non-negative integer' };
    }
    patch.seed = s;
  }
  return { patch };
}

export function buildHomeTools(ctx: HomeToolContext): WebMcpToolDefinitionLike[] {
  const getGameOverview = ctx.wrapTool(
    {
      name: 'get_game_overview',
      description:
        'Overview of MALFUTURE: Neon Monolith, available game modes, factions, current home lobby setup, and how to launch a solo skirmish or join a multiplayer lobby via WebMCP.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
    },
    () => {
      const state = ctx.actions?.getHomeState?.() ?? null;
      return {
        ok: true,
        phase: 'home',
        title: 'MALFUTURE: Neon Monolith',
        genre: 'Cyberpunk Real-Time Strategy (WebGL2)',
        webmcpReady: true,
        online: ctx.isOnline(),
        howToEnterMatch: {
          solo: 'Call list_game_options to inspect maps/factions, optionally call configure_skirmish, then call start_skirmish to launch. Once the match starts, full tactical WebMCP tools register automatically.',
          multiplayer:
            'Call list_game_options to see open public lobbies, optionally call set_callsign / set_client_settings, then call join_multiplayer_lobby ({ action: "join", roomCode }) or ({ action: "host" }) to enter the lobby toolset (get_session_status, get_lobby_status, set_ready, get_chat_history, send_chat).',
          strategyTip:
            'Call get_game_rules for full mechanics: capture Alloy Salvage Relays early for passive Alloy (Smelters generate 0 passive Alloy), grab Singularity Cores and escort carriers back to your Yard/Tech Lab to socket them for massive bonuses & Ascendance Victory, and upgrade your Construction Yard to raise pop cap.',
        },
        currentSetup: state,
        modes: summarizeModes(),
        factions: summarizeFactions(),
        difficulties: summarizeDifficulties(),
      };
    }
  );

  const listGameOptions = ctx.wrapTool(
    {
      name: 'list_game_options',
      description:
        'List valid maps for a game mode, all factions, AI difficulties, and any open public multiplayer lobbies.',
      inputSchema: {
        type: 'object',
        properties: {
          gameMode: { type: 'string', enum: [...HOME_GAME_MODES], description: 'Filter maps by game mode' },
          players: { type: 'integer', minimum: 1, maximum: 6, description: 'Optional player count filter' },
          refreshLobbies: { type: 'boolean', description: 'When true, refresh open public lobbies first' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    },
    async (input: { gameMode?: GameModeId; players?: number; refreshLobbies?: boolean }) => {
      const current = ctx.actions?.getHomeState?.();
      const rawMode = input.gameMode ?? (current?.gameMode as GameModeId | undefined) ?? 'skirmish';
      const mode: GameModeId = (HOME_GAME_MODES as readonly string[]).includes(rawMode) ? rawMode : 'skirmish';
      let maps = getMapsForMode(mode).map((m) => ({
        id: m.id,
        name: m.name,
        players: m.players,
        ...(m.supportedPlayers ? { supportedPlayers: m.supportedPlayers } : {}),
        theme: m.theme,
      }));
      if (typeof input.players === 'number') {
        const p = input.players;
        maps = maps.filter((m) => m.players === p || Boolean(m.supportedPlayers?.includes(p)));
      }
      let openLobbies = current?.openLobbies || [];
      if (input.refreshLobbies && ctx.actions?.refreshOpenLobbies) {
        try {
          openLobbies = await ctx.actions.refreshOpenLobbies();
        } catch {
          // Keep cached lobbies if matchmaker lookup fails.
        }
      }
      return {
        ok: true,
        mode,
        maps,
        supportsProcedural: mode !== 'tactical_gauntlet',
        factions: summarizeFactions(),
        difficulties: summarizeDifficulties(),
        openLobbies,
      };
    }
  );

  const configureSkirmish = ctx.wrapTool(
    {
      name: 'configure_skirmish',
      description: 'Update the home lobby skirmish settings (mode, map, player/AI faction, difficulty, seed, credits).',
      inputSchema: {
        type: 'object',
        properties: {
          gameMode: { type: 'string', enum: [...HOME_GAME_MODES] },
          mapId: { type: 'string', description: 'Preset map ID or "procedural"' },
          faction: { type: 'string', enum: ['random', ...FACTION_ORDER] },
          aiFaction: { type: 'string', enum: ['random', ...FACTION_ORDER] },
          difficulty: { type: 'string', enum: Object.keys(AI_DIFFICULTIES) },
          players: { type: 'integer', minimum: 1, maximum: 6 },
          startingCredits: { type: 'integer', minimum: 500, maximum: 20000 },
          seed: { type: 'integer', minimum: 0 },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
    },
    (input: Record<string, unknown>) => {
      if (!ctx.actions?.configureSkirmish) {
        return { ok: false, error: 'Home lobby configuration is not available' };
      }
      if (ctx.isOnline()) {
        return { ok: false, error: 'Already in a multiplayer session' };
      }
      const { patch, error } = sanitizePatch(input);
      if (error) return { ok: false, error };
      const updated = ctx.actions.configureSkirmish(patch);
      ctx.onAction({
        cmd: 'configure_skirmish',
        payload: patch as Record<string, unknown>,
        summary: `Configured ${updated.gameMode} (${updated.mapId})`,
        remote: false,
      });
      return { ok: true, setup: updated };
    }
  );

  const startSkirmish = ctx.wrapTool(
    {
      name: 'start_skirmish',
      description:
        'Start a solo match using the current (or provided) setup. Automatically transitions WebMCP from home tools to the live tactical command tools.',
      inputSchema: {
        type: 'object',
        properties: {
          gameMode: { type: 'string', enum: [...HOME_GAME_MODES] },
          mapId: { type: 'string', description: 'Preset map ID or "procedural"' },
          faction: { type: 'string', enum: ['random', ...FACTION_ORDER] },
          aiFaction: { type: 'string', enum: ['random', ...FACTION_ORDER] },
          difficulty: { type: 'string', enum: Object.keys(AI_DIFFICULTIES) },
          players: { type: 'integer', minimum: 1, maximum: 6 },
          startingCredits: { type: 'integer', minimum: 500, maximum: 20000 },
          seed: { type: 'integer', minimum: 0 },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
    },
    async (input: Record<string, unknown>) => {
      if (!ctx.actions?.startSkirmish) {
        return { ok: false, error: 'Skirmish launch is not available' };
      }
      if (ctx.isOnline()) {
        return { ok: false, error: 'Leave the active multiplayer room before starting a solo skirmish' };
      }
      const { patch, error } = sanitizePatch(input);
      if (error) return { ok: false, error };
      const res = await ctx.actions.startSkirmish(Object.keys(patch).length > 0 ? patch : undefined);
      if (!res?.ok) return { ok: false, error: res?.error || 'Failed to launch skirmish' };
      ctx.onAction({
        cmd: 'start_skirmish',
        payload: patch as Record<string, unknown>,
        summary: `Launching ${res.launched?.gameMode || 'skirmish'}`,
        remote: false,
      });
      return {
        ok: true,
        launched: res.launched ?? null,
        nextPhase: 'match',
      };
    }
  );

  const joinMultiplayerLobby = ctx.wrapTool(
    {
      name: 'join_multiplayer_lobby',
      description:
        'Enter multiplayer from the home screen by hosting a new room or joining an existing room code. Transitions WebMCP to lobby tools (get_lobby_status, set_ready, chat).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['join', 'host'], description: 'Whether to join a room code or host a room' },
          roomCode: { type: 'string', description: 'Room code to join (required when action is "join")' },
          callsign: { type: 'string', description: 'Optional player callsign (1-24 characters)' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
    },
    async (input: { action?: 'join' | 'host'; roomCode?: string; callsign?: string }) => {
      if (!ctx.actions?.joinMultiplayerLobby) {
        return { ok: false, error: 'Multiplayer lobby entry is not available' };
      }
      const action = input.action || (input.roomCode ? 'join' : 'host');
      const roomCode = typeof input.roomCode === 'string' ? input.roomCode.trim().toUpperCase() : '';
      if (action === 'join' && !roomCode) {
        return { ok: false, error: 'roomCode is required when action is "join"' };
      }
      const callsign = typeof input.callsign === 'string' ? input.callsign.trim().slice(0, 24) : undefined;
      const res = await ctx.actions.joinMultiplayerLobby({
        action,
        ...(roomCode ? { roomCode } : {}),
        ...(callsign ? { callsign } : {}),
      });
      if (!res?.ok) return { ok: false, error: res?.error || 'Unable to enter multiplayer lobby' };
      ctx.onAction({
        cmd: 'join_multiplayer_lobby',
        payload: { action, ...(roomCode ? { roomCode } : {}) },
        summary: action === 'host' ? `Hosting room ${res.roomCode || ''}`.trim() : `Joined room ${roomCode}`,
        remote: false,
      });
      return {
        ok: true,
        action,
        role: res.role ?? action,
        roomCode: res.roomCode ?? roomCode,
        nextPhase: 'lobby',
        state: res.state ?? null,
      };
    }
  );

  return [getGameOverview, listGameOptions, configureSkirmish, startSkirmish, joinMultiplayerLobby];
}
