/**
 * Malfuture Host-Authoritative RTS Lobby & Match Sync (`src/net/netSync.ts`).
 *
 * Wraps `P2PRoom` to provide:
 *   - Authoritative Lobby state sync (map, procedural settings, credits, up to 6 slots)
 *   - Lobby & In-Game Chat (`all` / `ally` / `system`)
 *   - Deterministic Match Launch handshake (`match_start` with resolved factions, seed, slotPeerMap)
 *   - In-Game Guest -> Host validated RTS commands
 *   - In-Game Host -> Guest ~12 Hz (80 ms) snapshot broadcasting (`sim.packNetSnapshot` -> `onSnapshot`)
 *   - Disconnect resilience (Guest mid-match disconnect -> Normal AI takeover; Host disconnect -> clean notice)
 */

import { projectSnapshot, snapshotAudience } from '../game/sim/netVisibility.js';
import type { Simulation } from '../game/simulation.js';
import { SNAPSHOT_WINDOW } from './snapshotFrames.js';
import { CommandBudget, GuestSeat, issueSeatToken, type SeatStorage } from './seat.js';
import { LEGENDS, type LegendRoster, type LegendSeats } from '../game/legendRoster.js';
import { decodeBase64, encodeBase64 } from '../game/storageManager.js';
import {
  normalizeNetKickCode,
  type NetKickCode,
  type NetSystemChatEvent,
  type NetSystemChatEventKind,
} from '../game/simTextKeys.js';
export type { NetKickCode, NetSystemChatEvent, NetSystemChatEventKind };
import {
  P2PRoom,
  MAX_GUEST_PEERS,
  SNAPSHOT_BACKPRESSURE_BYTES,
  REPLAY_BACKPRESSURE_BYTES,
  generateRoomCode,
  normalizeRoomCode,
  isValidRoomCode,
  deriveInfoHash,
  encodeManualToken,
  decodeManualToken,
  hasSnapSdpAttribute,
  inspectSnapNegotiation,
  safeEmitError,
  safeEmitStatus,
  type SendFrameOptions,
} from './p2p.js';
import { validDelayPayload } from '../game/coreDelay.js';
import {
  MAPGEN_VERSION,
  type CommandFailure,
  type FactionId,
  type FactionSelectionId,
  type GameModeId,
  type GauntletConfig,
  type MonolithSiegeConfig,
  type MonolithSiegeSplit,
  type NetCommand,
  type NetCommandName,
  type NetSnapshot,
  type NomadicConfig,
  type SiegeConfig,
  type SiegeRole,
  type SimulationLike,
  type SuperweaponRaceConfig,
} from '../game/types.js';
import {
  GAUNTLET_MAP_BY_ID,
  normalizeGameModeId,
  normalizeGauntletConfig,
  normalizeMonolithSiegeConfig,
  normalizeNomadicConfig,
  normalizeSiegeConfig,
  normalizeSuperweaponRaceConfig,
} from '../game/config.js';
import { resolveMapSeed } from '../game/map/constants.js';
import { MATCH_INTRO_DURATION_SEC } from '../engine/introTimeline.js';
import { versionMismatchError, versionRefusalMessage } from '../game/versionRefusal.js';
import {
  diffNetSnapshot,
  reconstructFullNetSnapshot,
  type BufferedNetSnapshot,
  type NetDeltaSnapshot,
} from '../game/sim/netCommands.js';
import { isInNetWorldState, netEventLife } from '../game/sim/netWorldSync.js';
import {
  CAMPAIGN_NET_COMMAND_LIST,
  CAMPAIGN_NET_COMMANDS,
  sanitizeCampaignCommandPayload,
  type CampaignNetCommandName,
} from '../game/campaign/checkpoints.js';

export type { BufferedNetSnapshot, CampaignNetCommandName, NetDeltaSnapshot };
export { CAMPAIGN_NET_COMMAND_LIST, CAMPAIGN_NET_COMMANDS };
export type SupportedNetCommandName = NetCommandName | CampaignNetCommandName;

export {
  P2PRoom,
  generateRoomCode,
  normalizeRoomCode,
  isValidRoomCode,
  deriveInfoHash,
  encodeManualToken,
  decodeManualToken,
  hasSnapSdpAttribute,
  inspectSnapNegotiation,
};

export type { NetCommand, NetCommandName, NetSnapshot, SimulationLike };

export const SNAPSHOT_INTERVAL_MS = 80; // ~12.5 Hz
/** Full snapshots a guest keeps. Deltas build on the last one sent, so older ones are only slack. */
export const SNAPSHOT_HISTORY_SIZE = SNAPSHOT_WINDOW;
/** Minimum spacing between unrequested repeat keyframes sent to the same unacked/lagging guest. */
export const KEYFRAME_THROTTLE_MS = 400;
/** Minimum spacing between keyframes a guest can request, so a hostile one cannot make the host pack them nonstop. */
export const KEYFRAME_REQUEST_SPACING_MS = 250;
/** Guest: how long it waits for a requested keyframe before asking again. */
export const KEYFRAME_REREQUEST_MS = 1_000;
/** A guest that missed a broadcast gets no effects or combat sounds older than this. */
const PASSING_EVENT_MS = 500;
/** Nor alerts and announcements older than this: map pings last up to 8 s. */
const NOTICE_EVENT_MS = 8_000;
export const MAX_PLAYERS = 6;
export const MAX_CHAT_HISTORY = 100;
/** The intro length is the agreed-start timeout (#108): a peer that never reports ready does not block the start. */
export const INTRO_SYNC_TIMEOUT_MS = MATCH_INTRO_DURATION_SEC * 1000;
/** A guest whose `intro_start` never arrives leaves the hold this long after the host's own timeout would fire. */
export const INTRO_GUEST_RELEASE_GRACE_MS = 2_000;
/** Most commands held for the agreed start; older ones are dropped beyond this. */
export const INTRO_HELD_COMMAND_CAP = 256;

export const REPLAY_CHUNK_B64_SIZE = 12_000;
/** A guest drops any replay transfer with more chunks than this (about 2.3 MB compressed). */
export const MAX_REPLAY_TRANSFER_CHUNKS = 256;

/** Number of `replay_chunk` packets a replay of `byteLength` compressed bytes needs. */
export function replayTransferChunkCount(byteLength: number): number {
  const n = Math.max(0, Math.floor(Number(byteLength) || 0));
  const b64Length = Math.ceil(n / 3) * 4;
  return Math.max(1, Math.ceil(b64Length / REPLAY_CHUNK_B64_SIZE));
}

/** True when guests accept a replay of `byteLength` compressed bytes. */
/**
 * Why the host cannot answer a guest's replay request:
 * - `too_large`: the replay needs more chunks than a guest accepts;
 * - `already_sent`: the host sent it this match already;
 * - `unavailable`: the host has no replay to send (not recorded, export failed, or it changed).
 */
export type ReplayRefusalReason = 'too_large' | 'already_sent' | 'unavailable';
const REPLAY_REFUSAL_REASONS: ReadonlySet<string> = new Set(['too_large', 'already_sent', 'unavailable']);

export function replayFitsGuestTransfer(byteLength: number): boolean {
  return byteLength > 0 && replayTransferChunkCount(byteLength) <= MAX_REPLAY_TRANSFER_CHUNKS;
}

interface ReplayRxBuffer {
  total: number;
  parts: (string | undefined)[];
  received: number;
  meta: Record<string, unknown>;
}

export const SUPPORTED_COMMAND_LIST: readonly SupportedNetCommandName[] = Object.freeze([
  'move',
  'attackTarget',
  'attackProp',
  'stop',
  'harvest',
  'placeBuilding',
  'queueBuilding',
  'cancelBuild',
  'trainUnit',
  'cancelTrain',
  'research',
  'usePower',
  'setRally',
  'sellBuilding',
  'repairBuilding',
  'setBasePatrol',
  'setStance',
  'packYard',
  'deployMcv',
  'decommissionLeviathan',
  'upgradeYard',
  'cancelYardUpgrade',
  'upgradeSilo',
  'cancelSiloUpgrade',
  'upgradeFacility',
  'cancelFacilityUpgrade',
  'launchpadAction',
  'salvage',
  'surrender',
  'pickupRelic',
  'dropRelic',
  'legend',
  'sacrificeCore',
  'loadDropship',
  'unloadDropship',
  'garrison',
  'ungarrison',
  'hackBridge',
  'captureLandmark',
  'triggerDropPod',
  'triggerDropBunker',
  'triggerDisaster',
  'springSleeper',
  'setDirective',
  'chooseDoctrine',
  'tradeMarket',
  'triggerLockdown',
  'setDiplomacy',
  'postBounty',
  'advanceWonder',
  'towTarget',
  'sabotageFactory',
  'toggleAnchor',
  'morphUnit',
  'packFacility',
  'deployTrailer',
  'harpoonTarget',
  ...CAMPAIGN_NET_COMMAND_LIST,
] as const);

export const SUPPORTED_COMMANDS: Set<string> = new Set(SUPPORTED_COMMAND_LIST);

const VALID_CHITIN_MORPH_TYPES: ReadonlySet<string> = new Set(['purge', 'siege', 'railgun']);

function extractSanitizedIntIds(raw: unknown, maxLen = 64): number[] {
  const arr = Array.isArray(raw) ? raw : raw != null ? [raw] : [];
  const out: number[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < arr.length && out.length < maxLen; i++) {
    const v = arr[i];
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

const FORBIDDEN_PROTO_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

function hasForbiddenPrototypeKey(raw: Record<string, unknown>): boolean {
  for (const key of FORBIDDEN_PROTO_KEYS) {
    if (Object.prototype.hasOwnProperty.call(raw, key)) return true;
  }
  return false;
}

/**
 * Validates and strips guest command payloads for sensitive, faction-asymmetry,
 * and campaign orders before they reach the authoritative host handler.
 */
export function sanitizeGuestCommandPayload(
  cmd: SupportedNetCommandName,
  raw: Record<string, unknown>
): { ok: true; payload: Record<string, unknown> } | { ok: false; reason: string } {
  if (CAMPAIGN_NET_COMMANDS.has(cmd)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || hasForbiddenPrototypeKey(raw)) {
      return { ok: false, reason: 'REJECTED' };
    }
    const idField =
      cmd === 'campaign_field_order'
        ? raw.order
        : cmd === 'campaign_retry_checkpoint'
          ? raw.checkpointId
          : raw.sideJobId;
    if (typeof idField === 'string' && FORBIDDEN_PROTO_KEYS.has(idField.trim())) {
      return { ok: false, reason: cmd === 'campaign_retry_checkpoint' ? 'REJECTED' : 'UNKNOWN_TYPE' };
    }
    return sanitizeCampaignCommandPayload(cmd as CampaignNetCommandName, raw);
  }
  switch (cmd) {
    case 'setBasePatrol': {
      if (typeof raw?.enabled !== 'boolean') return { ok: false, reason: 'REJECTED' };
      const unitIds = extractSanitizedIntIds(raw.unitIds, 512).filter((id) => id > 0 && Number.isSafeInteger(id));
      if (!unitIds.length) return { ok: false, reason: 'NOT_YOUR_UNIT' };
      return { ok: true, payload: { unitIds, enabled: raw.enabled } };
    }
    case 'decommissionLeviathan': {
      const { unitId } = raw;
      if (typeof unitId !== 'number' || !Number.isSafeInteger(unitId) || unitId <= 0)
        return { ok: false, reason: 'NOT_YOUR_UNIT' };
      return { ok: true, payload: { unitId } };
    }
    case 'legend': {
      const { action, x, z, coreId } = raw;
      if (
        !Number.isInteger(action) ||
        typeof action !== 'number' ||
        action < 0 ||
        action > 4 ||
        (x !== undefined && !Number.isFinite(x)) ||
        (z !== undefined && !Number.isFinite(z)) ||
        (coreId !== undefined && !Number.isSafeInteger(coreId))
      )
        return { ok: false, reason: 'REJECTED' };
      return { ok: true, payload: { action, x, z, coreId } };
    }
    case 'sacrificeCore': {
      if (!validDelayPayload(raw)) return { ok: false, reason: 'REJECTED' };
      const { kind, coreId, targetTeam, buildingId } = raw;
      return { ok: true, payload: { kind, coreId, targetTeam, buildingId } };
    }
    case 'loadDropship':
    case 'unloadDropship': {
      const { dropshipId, x, z } = raw;
      if (typeof dropshipId !== 'number' || !Number.isSafeInteger(dropshipId) || dropshipId < 0) {
        return { ok: false, reason: 'NOT_YOUR_UNIT' };
      }
      if (cmd === 'loadDropship') {
        const unitIds = extractSanitizedIntIds(raw.unitIds);
        if (!unitIds.length) return { ok: false, reason: 'NOT_YOUR_UNIT' };
        return { ok: true, payload: { dropshipId, unitIds } };
      }
      if (!Number.isFinite(x) || !Number.isFinite(z)) return { ok: false, reason: 'INVALID_COORDS' };
      return { ok: true, payload: { dropshipId, x, z } };
    }
    case 'toggleAnchor': {
      const unitIds = extractSanitizedIntIds(raw.unitIds ?? raw.ids ?? raw.unitId ?? raw.id, 64);
      if (unitIds.length === 0) return { ok: false, reason: 'NOT_YOUR_UNIT' };
      return { ok: true, payload: { unitIds } };
    }
    case 'morphUnit': {
      const morphType = raw.morphType ?? raw.targetType ?? raw.type;
      if (typeof morphType !== 'string' || !VALID_CHITIN_MORPH_TYPES.has(morphType)) {
        return { ok: false, reason: 'UNKNOWN_TYPE' };
      }
      const unitIds = extractSanitizedIntIds(raw.unitIds ?? raw.ids ?? raw.unitId ?? raw.id, 64);
      if (unitIds.length === 0) return { ok: false, reason: 'NOT_YOUR_UNIT' };
      return { ok: true, payload: { unitIds, morphType } };
    }
    case 'packFacility':
    case 'upgradeFacility':
    case 'cancelFacilityUpgrade': {
      const buildingId = raw.buildingId ?? raw.id;
      if (typeof buildingId !== 'number' || !Number.isInteger(buildingId) || buildingId < 0) {
        return { ok: false, reason: 'BUILDING_NOT_FOUND' };
      }
      return { ok: true, payload: { buildingId } };
    }
    case 'deployTrailer': {
      const unitIds = extractSanitizedIntIds(raw.unitIds ?? raw.ids ?? raw.unitId ?? raw.id, 16);
      if (unitIds.length === 0) return { ok: false, reason: 'NOT_YOUR_UNIT' };
      return { ok: true, payload: { unitId: unitIds[0], unitIds } };
    }
    case 'harpoonTarget': {
      const targetId = raw.targetId;
      if (typeof targetId !== 'number' || !Number.isInteger(targetId) || targetId < 0) {
        return { ok: false, reason: 'NO_TARGET' };
      }
      const unitIds = extractSanitizedIntIds(raw.unitIds ?? raw.ids ?? raw.rigId ?? raw.unitId, 32);
      if (unitIds.length === 0) return { ok: false, reason: 'NOT_YOUR_UNIT' };
      return { ok: true, payload: { targetId, rigId: unitIds[0], unitIds } };
    }
    default:
      return { ok: true, payload: raw };
  }
}

export const VALID_FACTIONS: Set<string> = new Set<FactionSelectionId>([
  'ironbloom',
  'glassbone',
  'chitin',
  'aurelia',
  'rustborn',
  'random',
]);
export const CONCRETE_FACTIONS: readonly FactionId[] = Object.freeze([
  'ironbloom',
  'glassbone',
  'chitin',
  'aurelia',
  'rustborn',
] as const);
export const VALID_AI_DIFFICULTIES: Set<string> = new Set(['easy', 'normal', 'hard', 'brutal', 'unfair']);
export const VALID_SLOT_TYPES: Set<string> = new Set(['human', 'ai', 'open', 'closed']);

const DEFAULT_SLOT_FACTIONS: readonly FactionId[] = [
  'ironbloom',
  'glassbone',
  'chitin',
  'aurelia',
  'rustborn',
  'ironbloom',
];

export type NetRole = 'offline' | 'host' | 'guest';
export type LobbySlotType = 'human' | 'ai' | 'open' | 'closed';
export type AiDifficulty = 'easy' | 'normal' | 'hard' | 'brutal' | 'unfair';
export type ChatScope = 'all' | 'ally' | 'system';

export interface LobbyMutators {
  legends?: boolean;
  relics: boolean;
  relicVictory: boolean;
  caches: 'off' | 'standard' | 'chaos';
  disasters: 'off' | 'rare' | 'standard' | 'chaos';
  bridges: boolean;
  sacredVictory: boolean;
  wonders: boolean;
  sceneRules: boolean;
  diplomacy: boolean;
  exploredMap: boolean;
}

export interface LobbyProceduralConfig {
  enabled: boolean;
  players: number;
  theme: string;
  resources: string;
  urbanDensity: string;
  waterLevel: string;
  seed: number;
}

export interface LobbySlot {
  slotIndex: number;
  type: LobbySlotType;
  peerId: string | null;
  name: string;
  faction: FactionSelectionId;
  allianceTeam: number;
  siegeRole?: SiegeRole;
  aiDifficulty: AiDifficulty;
  ready: boolean;
  colorIndex: number;
}

export interface LobbyState {
  allowAgents?: boolean;
  mapgenVersion: number;
  roomCode: string;
  mapId: string;
  procedural: LobbyProceduralConfig;
  mutators: LobbyMutators;
  startingCredits: number;
  gameMode: GameModeId;
  siegeConfig: SiegeConfig | null;
  monolithSiegeConfig?: MonolithSiegeConfig | null;
  superweaponConfig?: SuperweaponRaceConfig | null;
  nomadicConfig?: NomadicConfig | null;
  gauntletConfig?: GauntletConfig | null;
  isSpectatorHost?: boolean;
  hostName?: string;
  slots: LobbySlot[];
}

export interface LobbySlotInput {
  slotIndex?: number;
  type?: string;
  isHuman?: boolean;
  peerId?: string | null;
  name?: string;
  faction?: string;
  allianceTeam?: number;
  siegeRole?: SiegeRole;
  aiDifficulty?: string;
  difficulty?: string;
  ready?: boolean;
  colorIndex?: number;
}

export interface SharedMatchConfigFields {
  allowAgents?: boolean;
  mapId?: string;
  procedural?: Partial<LobbyProceduralConfig> & Record<string, unknown>;
  mutators?: Partial<LobbyMutators> & Record<string, unknown>;
  startingCredits?: number;
  gameMode?: GameModeId;
  siegeConfig?: Partial<SiegeConfig> | null;
  monolithSiegeConfig?: Partial<MonolithSiegeConfig> | null;
  monolithSlotRoles?: SiegeRole[] | null;
  superweaponConfig?: Partial<SuperweaponRaceConfig> | null;
  nomadicConfig?: Partial<NomadicConfig> | null;
  gauntletConfig?: Partial<GauntletConfig> | null;
}

export interface LobbyInitInput extends SharedMatchConfigFields {
  map?: string;
  playerCount?: number;
  isSpectatorHost?: boolean;
  slots?: LobbySlotInput[];
}

export interface LobbyConfigPatch extends SharedMatchConfigFields {
  swapMonolithSides?: boolean;
  playerCount?: number;
  isSpectatorHost?: boolean;
}

export interface HostSlotPatch {
  type?: string;
  faction?: string;
  allianceTeam?: number;
  siegeRole?: SiegeRole;
  aiDifficulty?: string;
  difficulty?: string;
  ready?: boolean;
  name?: string;
}

export interface MySlotPatch {
  faction?: string;
  allianceTeam?: number;
  siegeRole?: SiegeRole;
  ready?: boolean;
  name?: string;
}

export interface NetChatMessage {
  id: number;
  senderPeerId: string;
  senderName: string;
  senderTeam: number;
  allianceTeam: number;
  text: string;
  scope: ChatScope;
  time: number;
  systemEvent?: NetSystemChatEvent;
}

export interface NetRoomPeer {
  peerId: string;
  callsign?: string;
  dataChannelOpenMs?: number | null;
  snapNegotiated?: boolean;
  [key: string]: unknown;
}

export interface NetPeerInfo extends NetRoomPeer {
  slotIndex: number | null;
  name: string | undefined;
  faction: FactionSelectionId | null;
  allianceTeam: number | null;
  ready: boolean | null;
}

export interface NetSessionStats {
  snapshotsSent: number;
  snapshotsReceived: number;
  commandsSent: number;
  commandsReceived: number;
  lastSnapshotBytes: number;
  lastSnapshotAt: number;
  /** Host: full snapshots sent, counted per receiving guest. */
  keyframesSent: number;
  /** Host: delta snapshots sent, counted per receiving guest. */
  deltasSent: number;
}

export interface NetSessionStatus {
  role: NetRole;
  roomCode: string;
  localPeerId: string;
  localTeam: number;
  isSpectatorHost?: boolean;
  inMatch: boolean;
  snapNegotiated: boolean;
  dataChannelOpenMs: number | null;
  connectionPhase: string;
  stats: NetSessionStats;
  [key: string]: unknown;
}

export interface ResolvedMatchSlot {
  slotIndex: number;
  type: 'human' | 'ai';
  isHuman: boolean;
  peerId: string | null;
  name: string;
  faction: FactionId;
  difficulty: AiDifficulty;
  aiDifficulty: AiDifficulty;
  allianceTeam: number;
  siegeRole?: SiegeRole;
  colorIndex: number;
}

export interface SlotPeerMapEntry {
  slotIndex: number;
  type: 'human' | 'ai';
  peerId: string | null;
  name: string;
  faction: FactionId;
  allianceTeam: number;
  siegeRole?: SiegeRole;
  aiDifficulty: AiDifficulty;
}

export interface MatchConfigInput extends SharedMatchConfigFields {
  map?: string;
  seed?: number;
  [key: string]: unknown;
}

export interface ResolvedMatchConfig {
  allowAgents?: boolean;
  legendSeats?: LegendSeats;
  mapgenVersion?: number;
  mapId: string;
  map: string;
  gameMode: GameModeId;
  siegeConfig: SiegeConfig | null;
  monolithSiegeConfig?: MonolithSiegeConfig | null;
  superweaponConfig?: SuperweaponRaceConfig | null;
  nomadicConfig?: NomadicConfig | null;
  gauntletConfig?: GauntletConfig | null;
  procedural: LobbyProceduralConfig;
  startingCredits: number;
  mutators: LobbyMutators;
  playerFaction: FactionId;
  faction: FactionId;
  aiFaction: FactionId;
  difficulty: AiDifficulty;
  seed: number;
  slots: ResolvedMatchSlot[];
  multiplayer: boolean;
  roomCode: string;
  [key: string]: unknown;
}

export interface NetMatchStartPayload {
  mapgenVersion?: number;
  roomCode: string;
  matchConfig: ResolvedMatchConfig;
  mapSeed: number;
  slotPeerMap: Record<number, SlotPeerMapEntry>;
  localTeam: number;
  isSpectatorHost?: boolean;
  isReconnect?: boolean;
  role: 'host' | 'guest';
}

export interface NetIntroStartPayload {
  startTick: number;
  /**
   * `all_ready` / `timeout`: announced by the host. `host_snapshot`: a guest saw the host's simulation running
   * before the announcement arrived. `guest_timeout`: a guest released itself because no announcement came.
   */
  reason: 'all_ready' | 'timeout' | 'host_snapshot' | 'guest_timeout';
  readyPeers: string[];
  timedOut: boolean;
}

export interface NetRoomLike {
  /** Trusted room adapter permission for a read-only seat. P2P has no such guest role. */
  isObserver?: (peerId: string) => boolean;
  unorderedSnapshots?: boolean;
  seatProof?(slot: number): string | undefined;
  localPeerId?: string;
  roomCode?: string;
  peers?: Map<string, NetRoomPeer>;
  setMaxPeers?: (n: number) => void;
  hostRoom?: (callsign: string, roomOpts?: Record<string, unknown>) => Promise<{ roomCode: string; peerId: string }>;
  joinRoom?: (
    roomCode: string,
    callsign: string,
    roomOpts?: Record<string, unknown>
  ) => Promise<{ roomCode: string; peerId: string }>;
  createManualInviteToken?: (opts?: Record<string, unknown>) => Promise<string>;
  acceptManualOfferToken?: (offerToken: string, opts?: Record<string, unknown>) => Promise<string>;
  completeManualAnswerToken?: (answerToken: string) => Promise<unknown>;
  send: (peerId: string, msg: Record<string, unknown>, opts?: SendFrameOptions) => unknown;
  broadcast: (msg: Record<string, unknown>, excludePeerId?: string | null, opts?: SendFrameOptions) => number | void;
  sendSnapshotGroup?: (
    ids: string[],
    snap: NetSnapshot,
    opts?: SendFrameOptions
  ) => { delivered: string[]; bytes: number };
  sendToHost: (msg: Record<string, unknown>) => boolean;
  getPeers: () => NetRoomPeer[];
  getRttMs: (peerId?: string | null) => number | null;
  getPeerBufferedAmount?: (peerId: string) => number;
  isPeerBackpressured?: (peerId: string, thresholdBytes?: number) => boolean;
  isReconnecting?: () => boolean;
  disconnectPeer?: (peerId: string, reason?: string) => boolean;
  reconnect?: () => boolean;
  getStatus?: () => Record<string, unknown>;
  setInMatch?: (inMatch: boolean, guestSeats?: number) => void;
  close?: () => void;
  onPeerJoined?: ((peer: NetRoomPeer) => void) | null;
  onPeerLeft?: ((peerId: string, reason?: string) => void) | null;
  onPeerResumed?: ((peerId: string) => void) | null;
  onMessage?: ((peerId: string, msg: Record<string, unknown>) => void) | null;
  onStatusChange?: (() => void) | null;
  onError?: ((err: unknown) => void) | null;
}

export interface NetSessionOptions {
  seatStorage?: SeatStorage;
  localLegends?: () => LegendRoster;
  mapgenVersion?: number;
  snapshotIntervalMs?: number;
  introTimeoutMs?: number;
  callsign?: string;
  room?: NetRoomLike;
  roomOpts?: Record<string, unknown>;
  onLobbyState?: (state: LobbyState | null) => void;
  onChat?: (msg: NetChatMessage) => void;
  onMatchStart?: (payload: NetMatchStartPayload) => void;
  onIntroStart?: (payload: NetIntroStartPayload) => void;
  onCommand?: NetCommandHandler;
  onSnapshot?: (snap: NetSnapshot) => void;
  /** Guest: the host reported the match result (sent after the final snapshot). */
  onMatchEnd?: (info: NetMatchEndPayload) => void;
  onPeerDisconnectedInGame?: (slotIndex: number, peerName: string, peerId: string) => void;
  onPeerReconnectedInGame?: (slotIndex: number, peerName: string, peerId: string) => void;
  onPeerResumedInGame?: () => void;
  onHostDisconnected?: (reason: string, code?: NetKickCode) => void;
  onStatusChange?: (status: NetSessionStatus) => void;
  onError?: (err: Error) => void;
  onReplayRequest?: (peerId: string) => void;
  /**
   * Guest: a replay arrived. Return (or resolve) `false` when it could not be imported; the guest
   * may then ask again. Anything else counts as the match's replay.
   */
  onReplayReceived?: (bytes: Uint8Array, meta: Record<string, unknown>) => unknown;
  /** Guest: the host answered the replay request with a refusal. */
  onReplayUnavailable?: (reason: ReplayRefusalReason) => void;
}

/** Host to guests, once, right after the snapshot that carries `gameOver` (old guests ignore it). */
export interface NetMatchEndPayload {
  winner: number | null;
  winningTeam?: number | null;
  winningAlliance?: number | null;
  victoryReason: string | null;
  tick: number;
}

/**
 * What the host's command handler returns: `true` applied, `false` rejected, or an object with an
 * optional refusal reason. Anything else (a handler that returns nothing) sends no acknowledgement.
 */
export type NetCommandResult = boolean | { ok: boolean; reason?: CommandFailure | null } | void | undefined;

export type NetCommandHandler = (
  team: number,
  cmd: NetCommandName | string,
  payload: Record<string, unknown>,
  peerId: string
) => NetCommandResult;

/**
 * The host's answer to a guest command sent with `ack: true` (#167). `held`: the intro hold queued it
 * for the agreed start. `sent`: no answer in time (an older host never answers). `unsent`: it could
 * not be sent at all.
 */
export interface NetCommandAck {
  seq: number;
  status: 'applied' | 'rejected' | 'held' | 'sent' | 'unsent';
  requestId?: string;
  reason?: string;
  have?: number;
  need?: number;
  missing?: string[];
  deduplicated?: boolean;
}

/** How long a guest waits for the host's `cmd_ack` before it reports `sent`. */
export const COMMAND_ACK_TIMEOUT_MS = 4_000;
/** Bounded command outcome ring buffer kept for `getCommandStatus` and host `requestId` deduplication. */
export const COMMAND_OUTCOME_HISTORY_SIZE = 200;

function normalizeRequestId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim().slice(0, 64);
  return clean || undefined;
}

export interface NetSessionDiagnostics {
  stalled: boolean;
  stallReason: string | null;
  stalledPeer: string | null;
  firstSnapshotReceived: boolean;
  lastAuthoritativeUpdateAgeMs: number | null;
  canCommand: boolean;
  canReclaimSlot: boolean;
  reconnecting: boolean;
  reconnectState: 'idle' | 'reconnecting' | 'failed';
  reconnectAttempts: number;
  recoveryHint: string | null;
}

export interface BroadcastSnapshotOptions {
  force?: boolean;
  now?: number;
}

interface StampChatInput {
  senderPeerId: string;
  senderName: string;
  senderTeam: number;
  allianceTeam: number;
  text: string;
  scope: ChatScope;
  systemEvent?: NetSystemChatEvent;
}

const VALID_SYSTEM_CHAT_EVENT_KINDS: ReadonlySet<string> = new Set<NetSystemChatEventKind>([
  'peer_joined',
  'peer_left',
  'peer_reconnected',
  'ai_takeover',
]);

function sanitizeSystemChatEvent(raw: unknown): NetSystemChatEvent | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.kind !== 'string' || !VALID_SYSTEM_CHAT_EVENT_KINDS.has(obj.kind)) return undefined;
  const slotIndex =
    typeof obj.slotIndex === 'number' && Number.isInteger(obj.slotIndex) && obj.slotIndex >= 0 ? obj.slotIndex : 0;
  return {
    kind: obj.kind as NetSystemChatEventKind,
    name: sanitizeName(obj.name, 'Commander'),
    slotIndex,
  };
}

function sanitizeName(raw: unknown, fallback = 'Commander'): string {
  const s = String(raw ?? '')
    .trim()
    .slice(0, 28);
  return s || fallback;
}

function sanitizeChatText(raw: unknown): string {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function normalizeFaction(raw: unknown, fallback: FactionSelectionId = 'ironbloom'): FactionSelectionId {
  return typeof raw === 'string' && VALID_FACTIONS.has(raw) ? (raw as FactionSelectionId) : fallback;
}

function resolveConcreteFaction(raw: unknown, seedHint = 0): FactionId {
  if (typeof raw === 'string' && raw !== 'random' && VALID_FACTIONS.has(raw)) {
    return raw as FactionId;
  }
  const idx = Math.abs(Math.floor(seedHint || Math.random() * 997)) % CONCRETE_FACTIONS.length;
  return CONCRETE_FACTIONS[idx];
}

function normalizeDifficulty(raw: unknown, fallback: AiDifficulty = 'normal'): AiDifficulty {
  return typeof raw === 'string' && VALID_AI_DIFFICULTIES.has(raw) ? (raw as AiDifficulty) : fallback;
}

function normalizeAllianceTeam(raw: unknown, fallback: number): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n >= 1 && n <= MAX_PLAYERS ? n : fallback;
}

function cloneJson<T>(obj: T): T {
  return obj == null ? obj : (JSON.parse(JSON.stringify(obj)) as T);
}

function makeDefaultMutators(patch: Record<string, unknown> = {}): LobbyMutators {
  const src = patch && typeof patch === 'object' ? patch : {};
  const caches =
    typeof src.caches === 'string' && ['off', 'standard', 'chaos'].includes(src.caches)
      ? (src.caches as LobbyMutators['caches'])
      : 'standard';
  const disasters =
    typeof src.disasters === 'string' && ['off', 'rare', 'standard', 'chaos'].includes(src.disasters)
      ? (src.disasters as LobbyMutators['disasters'])
      : 'standard';
  return {
    legends: src.legends === true,
    relics: src.relics !== undefined ? Boolean(src.relics) : true,
    relicVictory: src.relicVictory !== undefined ? Boolean(src.relicVictory) : true,
    caches,
    disasters,
    bridges: src.bridges !== undefined ? Boolean(src.bridges) : true,
    sacredVictory: src.sacredVictory !== undefined ? Boolean(src.sacredVictory) : true,
    wonders: src.wonders !== undefined ? Boolean(src.wonders) : true,
    sceneRules: src.sceneRules !== undefined ? Boolean(src.sceneRules) : true,
    diplomacy: src.diplomacy !== undefined ? Boolean(src.diplomacy) : true,
    exploredMap: src.exploredMap !== undefined ? Boolean(src.exploredMap) : false,
  };
}

function makeDefaultProcedural(patch: Record<string, unknown> = {}): LobbyProceduralConfig {
  return {
    enabled: Boolean(patch.enabled ?? false),
    players: [2, 3, 4, 5, 6].includes(Number(patch.players)) ? Number(patch.players) : 2,
    theme: String(patch.theme || 'megacity'),
    resources: String(patch.resources || 'standard'),
    urbanDensity: String(patch.urbanDensity || 'standard'),
    waterLevel: String(patch.waterLevel || 'rivers'),
    seed: Number.isFinite(Number(patch.seed)) && Number(patch.seed) > 0 ? Math.floor(Number(patch.seed)) : 1337,
  };
}

export interface MonolithRoleSlotLike {
  siegeRole?: SiegeRole;
  allianceTeam?: number;
  type?: string;
}

/**
 * Normalizes Monolith Siege Defender/Attacker roles across active slots, enforcing
 * >= 1 Defender and >= 1 Attacker and keeping allianceTeam synced (Defender=1, Attacker=2).
 */
export function normalizeMonolithSlotRoles<T extends MonolithRoleSlotLike>(
  slots: T[],
  activeCount = slots.length
): T[] {
  const limit = Math.max(0, Math.min(slots.length, activeCount));
  const activeIndices: number[] = [];
  for (let i = 0; i < limit; i++) {
    const s = slots[i];
    if (!s || s.type === 'closed') continue;
    activeIndices.push(i);
    if (s.siegeRole !== 'defender' && s.siegeRole !== 'attacker') {
      s.siegeRole = activeIndices.length === 1 ? 'defender' : 'attacker';
    }
  }
  if (activeIndices.length >= 2) {
    if (!activeIndices.some((idx) => slots[idx].siegeRole === 'defender')) {
      slots[activeIndices[0]].siegeRole = 'defender';
    }
    if (!activeIndices.some((idx) => slots[idx].siegeRole === 'attacker')) {
      const last = activeIndices[activeIndices.length - 1];
      slots[last].siegeRole = 'attacker';
    }
  } else if (activeIndices.length === 1) {
    slots[activeIndices[0]].siegeRole = 'defender';
  }
  for (const idx of activeIndices) {
    slots[idx].allianceTeam = slots[idx].siegeRole === 'defender' ? 1 : 2;
  }
  return slots;
}

/**
 * Assigns a Monolith Siege role to a single slot while guaranteeing >= 1 Defender and >= 1 Attacker.
 */
export function setMonolithSlotRole<T extends MonolithRoleSlotLike>(
  slots: T[],
  targetIndex: number,
  nextRole: SiegeRole,
  activeCount = slots.length
): T[] {
  const limit = Math.max(0, Math.min(slots.length, activeCount));
  if (targetIndex < 0 || targetIndex >= limit || !slots[targetIndex] || slots[targetIndex].type === 'closed') {
    return normalizeMonolithSlotRoles(slots, activeCount);
  }
  normalizeMonolithSlotRoles(slots, activeCount);
  const opposite: SiegeRole = nextRole === 'defender' ? 'attacker' : 'defender';
  slots[targetIndex].siegeRole = nextRole;
  const activeOther = [];
  for (let i = 0; i < limit; i++) {
    if (i === targetIndex || !slots[i] || slots[i].type === 'closed') continue;
    activeOther.push(i);
  }
  if (activeOther.length > 0 && !activeOther.some((idx) => slots[idx].siegeRole === opposite)) {
    slots[activeOther[0]].siegeRole = opposite;
  }
  return normalizeMonolithSlotRoles(slots, activeCount);
}

/**
 * Flips all active Monolith Siege slots between Defender and Attacker.
 */
export function swapMonolithSlotRoles<T extends MonolithRoleSlotLike>(slots: T[], activeCount = slots.length): T[] {
  const limit = Math.max(0, Math.min(slots.length, activeCount));
  normalizeMonolithSlotRoles(slots, activeCount);
  for (let i = 0; i < limit; i++) {
    const s = slots[i];
    if (!s || s.type === 'closed') continue;
    s.siegeRole = s.siegeRole === 'defender' ? 'attacker' : 'defender';
  }
  return normalizeMonolithSlotRoles(slots, activeCount);
}

/**
 * Maps active Defender/Attacker counts onto canonical Monolith Siege split hints (`1v1`, `1v2`, `2v2`, `1v3`).
 */
export function deriveMonolithSiegeSplit(
  slots: ReadonlyArray<MonolithRoleSlotLike>,
  activeCount = slots.length
): MonolithSiegeSplit | undefined {
  const limit = Math.max(0, Math.min(slots.length, activeCount));
  let def = 0;
  let atk = 0;
  for (let i = 0; i < limit; i++) {
    const s = slots[i];
    if (!s || s.type === 'closed') continue;
    if (s.siegeRole === 'defender') def++;
    else if (s.siegeRole === 'attacker') atk++;
  }
  if (def === 1 && atk === 1) return '1v1';
  if (def === 1 && atk === 2) return '1v2';
  if (def === 2 && atk === 1) return '2v1';
  if (def === 2 && atk === 2) return '2v2';
  if (def === 1 && atk === 3) return '1v3';
  return undefined;
}

function makeDefaultSlot(slotIndex: number, overrides: LobbySlotInput = {}): LobbySlot {
  const type: LobbySlotType =
    typeof overrides.type === 'string' && VALID_SLOT_TYPES.has(overrides.type)
      ? (overrides.type as LobbySlotType)
      : slotIndex === 0
        ? 'human'
        : 'open';
  const defaultName =
    type === 'human'
      ? 'Commander'
      : type === 'ai'
        ? `AI Commander ${slotIndex + 1}`
        : type === 'closed'
          ? 'Closed'
          : 'Open Slot';
  const siegeRole: SiegeRole | undefined =
    overrides.siegeRole === 'defender' || overrides.siegeRole === 'attacker' ? overrides.siegeRole : undefined;
  return {
    slotIndex,
    type,
    peerId: type === 'human' ? overrides.peerId || null : null,
    name: sanitizeName(overrides.name, defaultName),
    faction: normalizeFaction(overrides.faction, DEFAULT_SLOT_FACTIONS[slotIndex % DEFAULT_SLOT_FACTIONS.length]),
    allianceTeam: normalizeAllianceTeam(overrides.allianceTeam, slotIndex + 1),
    ...(siegeRole ? { siegeRole } : {}),
    aiDifficulty: normalizeDifficulty(overrides.aiDifficulty ?? overrides.difficulty, 'normal'),
    ready: type === 'human' ? Boolean(overrides.ready ?? slotIndex === 0) : true,
    colorIndex: Number.isInteger(overrides.colorIndex) ? (overrides.colorIndex as number) : slotIndex,
  };
}

/** The `cmd_ack` body for a handler result, or null when the handler did not say (returned nothing). */
function commandResultToAck(seq: number, result: NetCommandResult): NetCommandAck | null {
  if (result === true) return { seq, status: 'applied' };
  if (result === false) return { seq, status: 'rejected', reason: 'REJECTED' };
  if (result && typeof result === 'object') {
    if (result.ok) return { seq, status: 'applied' };
    const r = result.reason;
    const ack: NetCommandAck = { seq, status: 'rejected', reason: r?.code || 'REJECTED' };
    if (r?.have !== undefined) ack.have = r.have;
    if (r?.need !== undefined) ack.need = r.need;
    if (r?.missing?.length) ack.missing = [...r.missing];
    return ack;
  }
  return null;
}

interface DisconnectedMatchSeat {
  slotIndex: number;
  name: string;
  prevPeerId: string;
  disconnectedAt: number;
}

interface ReplayTxJob {
  peerId: string;
  transferId: string;
  b64: string;
  chunkSize: number;
  total: number;
  nextIndex: number;
  meta: Record<string, unknown>;
  timer: ReturnType<typeof setTimeout> | null;
}

/**
 * Host: snapshot state of one guest's link. The channel is ordered and reliable, so once the guest has
 * acknowledged anything it holds every snapshot sent after that, and the next delta can build on the last one.
 * A move to a replacement connection breaks that promise, so it starts again there.
 */
interface SnapshotLink {
  audience?: number;
  /** Highest netSeq acknowledged; 0 until the first ack, and again once the guest refuses a delta or moves. */
  ackedSeq: number;
  /** Newest event the guest has acknowledged. */
  ackedEventSeq: number;
  /** Last snapshot sent before the guest moved to its present connection. It may be lost, with those before it. */
  lostSeq: number;
  /** Last snapshot queued on the channel, and the last event it carried. */
  sentSeq: number;
  sentEventSeq: number;
  /** Last keyframe queued, the event it resumed after and the wall clock when it was sent. */
  keyframeSeq: number;
  keyframeEventsAfter: number;
  keyframeAt: number;
  /** The guest refused a snapshot and asked for a keyframe. */
  needsKeyframe: boolean;
}

const NEW_SNAPSHOT_LINK: Readonly<SnapshotLink> = {
  ackedSeq: 0,
  ackedEventSeq: 0,
  lostSeq: 0,
  sentSeq: 0,
  sentEventSeq: 0,
  keyframeSeq: 0,
  keyframeEventsAfter: 0,
  keyframeAt: 0,
  needsKeyframe: false,
};

/** Guests that take the same bytes: same baseline (0 for a keyframe) and same last event. */
interface SnapshotGroup {
  audience: number;
  peers: string[];
  baseSeq: number;
  eventsAfter: number;
}

function cleanLedger(data: unknown): LegendRoster {
  const result: LegendRoster = {};
  if (data && typeof data === 'object')
    for (const faction of Object.keys(LEGENDS) as FactionId[]) {
      const value = (data as LegendRoster)[faction];
      if (value === 'first' || value === 'second') result[faction] = value;
    }
  return result;
}
export class NetSession {
  private readonly seatTokens = new Map<number, string>();
  private readonly commandBudgets = new Map<number, CommandBudget>();
  private readonly guestSeat: GuestSeat;
  localLegends: () => LegendRoster = () => ({});
  private readonly guestLegends = new Map<string, LegendRoster>();
  mapgenVersion: number;
  snapshotIntervalMs: number;
  introTimeoutMs: number;
  onLobbyState: (state: LobbyState | null) => void;
  onChat: (msg: NetChatMessage) => void;
  onMatchStart: (payload: NetMatchStartPayload) => void;
  onIntroStart: (payload: NetIntroStartPayload) => void;
  onCommand: NetCommandHandler;
  onSnapshot: (snap: NetSnapshot) => void;
  onMatchEnd: (info: NetMatchEndPayload) => void;
  onPeerDisconnectedInGame: (slotIndex: number, peerName: string, peerId: string) => void;
  onPeerReconnectedInGame: (slotIndex: number, peerName: string, peerId: string) => void;
  /** Host: a guest kept its seat but missed snapshots, and a paused or finished match sends no more. */
  onPeerResumedInGame: () => void;
  onHostDisconnected: (reason: string, code?: NetKickCode) => void;
  lastKickCode: NetKickCode | null;
  onStatusChange: (status: NetSessionStatus) => void;
  onError: (err: Error) => void;
  onReplayRequest: (peerId: string) => void;
  onReplayReceived: (bytes: Uint8Array, meta: Record<string, unknown>) => unknown;
  onReplayUnavailable: (reason: ReplayRefusalReason) => void;

  room: NetRoomLike;
  role: NetRole;
  localPeerId: string;
  localTeam: number;
  isSpectatorHost: boolean;
  callsign: string;
  roomCode: string;
  inMatch: boolean;

  lobbyState: LobbyState | null;
  chatHistory: NetChatMessage[];
  _chatSeq: number;
  _peerToSlot: Map<string, number>;

  _lastEventSeq: number;
  _lastSnapshotSentAt: number;
  _snapshotSeq: number;
  _lastAppliedNetSeq: number;
  _cmdSeq: number;
  /** Host: full snapshots still needed as delta baselines, by netSeq: the newest and the last one sent to each guest. */
  _hostSnapshotHistory: Map<number, NetSnapshot>;
  private readonly viewHistory = new Map<number, Map<number, NetSnapshot>>();
  /** Host: what each guest's link has carried. Dropped when the guest leaves or rejoins. */
  _snapshotLinks: Map<string, SnapshotLink>;
  /** Host: which events the broadcasts of the last seconds covered, oldest first. */
  _broadcastEventMarks: Array<{ at: number; eventSeq: number }>;
  /** Host: mid-match peers refused for MATCH_IN_PROGRESS; never sent snapshots or allowed to chat. */
  _rejectedMidMatchPeers: Set<string>;
  /** Host: human seats handed to AI on mid-match drop, eligible for reclamation on reconnect. */
  _disconnectedMatchSeats: Map<number, DisconnectedMatchSeat>;
  /** Host: cached match_start wire payload sent to reconnecting guests reclaiming a seat. */
  _lastMatchStartWire: Record<string, unknown> | null;
  /** Host: paced replay chunk transfers awaiting DataChannel buffer drain. */
  _replayTxJobs: Map<string, ReplayTxJob>;
  /** Guest: a delta was refused for a missing baseline; deltas are refused until a keyframe arrives. */
  _guestAwaitingKeyframe: boolean;
  /** Guest: when the pending keyframe was requested (wall clock, net layer only). */
  _guestKeyframeRequestedAt: number;
  /** Guest: the host event seq covered by the snapshots applied so far. */
  _guestEventSeq: number;
  /** Guest: smoothed seconds between snapshot arrivals, and its mean deviation. */
  _arrivalGapEma: number;
  _arrivalGapDev: number;
  _simGapEma: number;
  _guestFullSnapshots: Map<number, NetSnapshot>;
  _snapshotBuffer: BufferedNetSnapshot[];
  _introExpectedPeers: Set<string>;
  _introReadyPeers: Set<string>;
  _introStartAnnounced: boolean;
  _introStartTick: number | null;
  _introLocalReady: boolean;
  _introPendingStartTick: number;
  _introTimer: ReturnType<typeof setTimeout> | null;
  _introHeldCommands: Array<{ team: number; cmd: string; payload: Record<string, unknown>; peerId: string }>;
  /** Guest: commands sent with `ack: true` that the host has not answered yet (seq -> waiter). */
  _pendingAcks: Map<
    number,
    { resolve: (ack: NetCommandAck) => void; timer: ReturnType<typeof setTimeout>; requestId?: string }
  >;
  /** Bounded ring of recent command outcomes (seq -> ack), updated even if a late `cmd_ack` lands after timeout. */
  _commandOutcomes: Map<number, NetCommandAck>;
  /** Maps client `requestId` -> `seq` for `getCommandStatus(requestId)` lookups. */
  _commandRequestIndex: Map<string, number>;
  /** Host: bounded ring of `(team:requestId) -> ack` for idempotent command retries across stalls/reconnects. */
  _hostRequestOutcomes: Map<string, NetCommandAck>;
  /** Host: last wall-clock ms each peer acked a snapshot (for identifying stalled peers). */
  _peerLastAckAt: Map<string, number>;
  _replayTxSeq: number;
  _replayRxBuffers: Map<string, ReplayRxBuffer>;
  /** The current match has ended (set by the app at game over; cleared at match start). */
  _matchOver: boolean;
  /** Guest: a replay was received and imported this match; later transfers are dropped. */
  _replayAccepted: boolean;
  /** Guest: a received replay is being imported; transfers and requests wait for the result. */
  _replayImporting: boolean;
  /** Guest: the one transfer id taken this match; chunks of other transfers are dropped. */
  _replayRxTransferId: string;
  /** Host: peers that asked for the replay this match. */
  _replayRequestedPeers: Set<string>;
  /** Host: peers already sent the replay this match; they are not answered again. */
  _replayServedPeers: Set<string>;
  /** Host: the faction slot 0 had when the host became a spectator; restored on toggle off. */
  _hostFactionBeforeSpectating: FactionSelectionId | null;
  /** Host: the snapshot carrying `gameOver` went out this match (it is always sent, never throttled). */
  _finalSnapshotSent: boolean;
  /** Guest: the host's `match_end` result for this match, or null. */
  _matchEndInfo: NetMatchEndPayload | null;
  /** Guest: the connection to the host was lost this session (the role stays `guest`). */
  _hostLost: boolean;
  /** Guest: host refused a mid-match join with MATCH_IN_PROGRESS; stray snapshots are ignored. */
  _matchRejected: boolean;
  stats: NetSessionStats;

  constructor(opts: NetSessionOptions = {}) {
    this.guestSeat = new GuestSeat(opts.seatStorage);
    if (opts.localLegends) this.localLegends = opts.localLegends;
    this.mapgenVersion =
      typeof opts.mapgenVersion === 'number' && Number.isFinite(opts.mapgenVersion)
        ? opts.mapgenVersion
        : MAPGEN_VERSION;
    this.snapshotIntervalMs = Math.max(20, Number(opts.snapshotIntervalMs) || SNAPSHOT_INTERVAL_MS);
    this.introTimeoutMs = Math.max(10, Number(opts.introTimeoutMs) || INTRO_SYNC_TIMEOUT_MS);

    // Public callbacks
    this.onLobbyState = opts.onLobbyState || (() => {});
    this.onChat = opts.onChat || (() => {});
    this.onMatchStart = opts.onMatchStart || (() => {});
    this.onIntroStart = opts.onIntroStart || (() => {});
    this.onCommand = opts.onCommand || (() => {});
    this.onSnapshot = opts.onSnapshot || (() => {});
    this.onMatchEnd = opts.onMatchEnd || (() => {});
    this.onPeerDisconnectedInGame = opts.onPeerDisconnectedInGame || (() => {});
    this.onPeerReconnectedInGame = opts.onPeerReconnectedInGame || (() => {});
    this.onPeerResumedInGame = opts.onPeerResumedInGame || (() => {});
    this.onHostDisconnected = opts.onHostDisconnected || (() => {});
    this.lastKickCode = null;
    this.onStatusChange = opts.onStatusChange || (() => {});
    this.onError = opts.onError || (() => {});
    this.onReplayRequest = opts.onReplayRequest || (() => {});
    this.onReplayReceived = opts.onReplayReceived || (() => {});
    this.onReplayUnavailable = opts.onReplayUnavailable || (() => {});

    // Transport layer (allow injected mock room for tests)
    this.room = opts.room || (new P2PRoom(opts.roomOpts || {}) as unknown as NetRoomLike);
    this._bindRoomEvents();

    // Session identity & state
    this.role = 'offline'; // 'offline' | 'host' | 'guest'
    this.localPeerId = this.room.localPeerId || '';
    this.localTeam = 0; // 0 for host/offline, 0..5 for assigned guest, -1 for spectator host or unassigned guest
    this.isSpectatorHost = false;
    this.callsign = sanitizeName(opts.callsign, 'Commander');
    this.roomCode = '';
    this.inMatch = false;

    // Lobby & chat state
    this.lobbyState = null;
    this.chatHistory = [];
    this._chatSeq = 0;
    this._peerToSlot = new Map(); // remotePeerId -> slotIndex

    // Sync counters
    this._lastEventSeq = 0;
    this._lastSnapshotSentAt = 0;
    this._snapshotSeq = 0;
    this._lastAppliedNetSeq = 0;
    this._cmdSeq = 0;
    this._hostSnapshotHistory = new Map();
    this._snapshotLinks = new Map();
    this._broadcastEventMarks = [];
    this._rejectedMidMatchPeers = new Set();
    this._disconnectedMatchSeats = new Map();
    this._lastMatchStartWire = null;
    this._replayTxJobs = new Map();
    this._guestAwaitingKeyframe = false;
    this._guestKeyframeRequestedAt = 0;
    this._guestEventSeq = 0;
    this._arrivalGapEma = 0;
    this._arrivalGapDev = 0;
    this._simGapEma = 0;
    this._guestFullSnapshots = new Map();
    this._snapshotBuffer = [];
    this._introExpectedPeers = new Set();
    this._introReadyPeers = new Set();
    this._introStartAnnounced = false;
    this._introStartTick = null;
    this._introLocalReady = false;
    this._introPendingStartTick = 0;
    this._introTimer = null;
    this._introHeldCommands = [];
    this._pendingAcks = new Map();
    this._commandOutcomes = new Map();
    this._commandRequestIndex = new Map();
    this._hostRequestOutcomes = new Map();
    this._peerLastAckAt = new Map();
    this._replayTxSeq = 0;
    this._replayRxBuffers = new Map();
    this._matchOver = false;
    this._replayAccepted = false;
    this._replayImporting = false;
    this._replayRxTransferId = '';
    this._replayRequestedPeers = new Set();
    this._replayServedPeers = new Set();
    this._hostFactionBeforeSpectating = null;
    this._finalSnapshotSent = false;
    this._matchEndInfo = null;
    this._hostLost = false;
    this._matchRejected = false;
    this.stats = {
      snapshotsSent: 0,
      snapshotsReceived: 0,
      commandsSent: 0,
      commandsReceived: 0,
      lastSnapshotBytes: 0,
      lastSnapshotAt: 0,
      keyframesSent: 0,
      deltasSent: 0,
    };
  }

  // =========================================================================
  // Role & State Accessors
  // =========================================================================

  isHost(): boolean {
    return this.role === 'host';
  }
  isGuest(): boolean {
    return this.role === 'guest';
  }
  isOnline(): boolean {
    return this.role === 'host' || this.role === 'guest';
  }
  isOffline(): boolean {
    return this.role === 'offline';
  }
  getLocalTeam(): number {
    return this.localTeam;
  }

  getLobbyState(): LobbyState | null {
    return this.lobbyState ? cloneJson(this.lobbyState) : null;
  }

  getSnapshotBuffer(): readonly BufferedNetSnapshot[] {
    return this._snapshotBuffer;
  }

  _resetSnapshotSyncState(): void {
    this._hostSnapshotHistory.clear();
    this.viewHistory.clear();
    this._snapshotLinks.clear();
    this._broadcastEventMarks.length = 0;
    this._guestFullSnapshots.clear();
    this._guestAwaitingKeyframe = false;
    this._guestKeyframeRequestedAt = 0;
    this._guestEventSeq = 0;
    this._arrivalGapEma = 0;
    this._arrivalGapDev = 0;
    this._simGapEma = 0;
    this._snapshotBuffer.length = 0;
  }

  _pushSnapshotToBuffer(snap: NetSnapshot, arrivalMs = Date.now()): void {
    // Smoothed gaps between snapshots (seconds): in arrival time, with its mean deviation, and in host
    // sim time. The guest plays far enough behind the newest snapshot to ride out a late one: the
    // larger mean gap plus twice the arrival spread.
    const simTime = Number.isFinite(snap.time) ? snap.time : 0;
    const prev = this._snapshotBuffer[this._snapshotBuffer.length - 1];
    if (prev && arrivalMs >= prev.arrivalMs && simTime > prev.simTime) {
      const gap = Math.min(0.5, (arrivalMs - prev.arrivalMs) / 1000);
      const simGap = Math.min(0.5, simTime - prev.simTime);
      if (this._simGapEma <= 0) {
        this._arrivalGapEma = gap;
        this._simGapEma = simGap;
      } else {
        this._arrivalGapDev += (Math.abs(gap - this._arrivalGapEma) - this._arrivalGapDev) * 0.1;
        this._arrivalGapEma += (gap - this._arrivalGapEma) * 0.1;
        this._simGapEma += (simGap - this._simGapEma) * 0.1;
      }
    }
    const entry: BufferedNetSnapshot = {
      snap,
      arrivalMs,
      simTime,
      serverTime: typeof snap.serverTime === 'number' && Number.isFinite(snap.serverTime) ? snap.serverTime : arrivalMs,
      netSeq: typeof snap.netSeq === 'number' && Number.isFinite(snap.netSeq) ? snap.netSeq : 0,
    };
    if (this._simGapEma > 0) {
      entry.playoutLead = Math.max(this._arrivalGapEma, this._simGapEma) + 2 * this._arrivalGapDev;
    }
    this._snapshotBuffer.push(entry);
    if (this._snapshotBuffer.length > 12) {
      this._snapshotBuffer.shift();
    }
  }

  getRttMs(peerId: string | null = null): number | null {
    return this.room.getRttMs(peerId);
  }

  getPeers(): NetPeerInfo[] {
    const raw = this.room.getPeers();
    return raw.map((p) => {
      const slotIndex = this._peerToSlot.has(p.peerId) ? (this._peerToSlot.get(p.peerId) ?? null) : null;
      const slot = slotIndex != null && this.lobbyState?.slots?.[slotIndex] ? this.lobbyState.slots[slotIndex] : null;
      return {
        ...p,
        slotIndex,
        name: slot?.name || p.callsign,
        faction: slot?.faction || null,
        allianceTeam: slot?.allianceTeam || null,
        ready: slot?.ready ?? null,
      };
    });
  }

  getStatus(): NetSessionStatus {
    const base = typeof this.room.getStatus === 'function' ? this.room.getStatus() : {};
    const peers = typeof this.room.getPeers === 'function' ? this.room.getPeers() : [];
    const snapNegotiated =
      typeof base.snapNegotiated === 'boolean' ? base.snapNegotiated : peers.some((p) => Boolean(p?.snapNegotiated));

    let dataChannelOpenMs: number | null =
      typeof base.dataChannelOpenMs === 'number' && Number.isFinite(base.dataChannelOpenMs)
        ? base.dataChannelOpenMs
        : null;
    if (dataChannelOpenMs === null && peers.length > 0) {
      const peerLatencies = peers
        .map((p) => p?.dataChannelOpenMs)
        .filter((ms): ms is number => typeof ms === 'number' && Number.isFinite(ms));
      if (peerLatencies.length > 0) {
        dataChannelOpenMs = Math.round(peerLatencies.reduce((a, b) => a + b, 0) / peerLatencies.length);
      }
    }

    const connectionPhase =
      typeof base.connectionPhase === 'string' && base.connectionPhase
        ? base.connectionPhase
        : this.role === 'offline'
          ? 'idle'
          : peers.length > 0
            ? 'connected'
            : typeof base.state === 'string'
              ? base.state
              : 'negotiating';

    const peerCount =
      typeof base.peerCount === 'number' && Number.isFinite(base.peerCount) ? base.peerCount : peers.length;
    const diag = this.getSessionDiagnostics();

    return {
      ...base,
      role: this.role,
      roomCode: this.roomCode,
      localPeerId: this.localPeerId,
      localTeam: this.localTeam,
      isSpectatorHost: this.isSpectatorHost,
      inMatch: this.inMatch,
      hostLost: this.isHostLost(),
      peerCount,
      snapNegotiated,
      dataChannelOpenMs,
      connectionPhase,
      stalled: diag.stalled,
      stallReason: diag.stallReason,
      stalledPeer: diag.stalledPeer,
      firstSnapshotReceived: diag.firstSnapshotReceived,
      lastAuthoritativeUpdateAgeMs: diag.lastAuthoritativeUpdateAgeMs,
      canCommand: diag.canCommand,
      canReclaimSlot: diag.canReclaimSlot,
      reconnecting: diag.reconnecting,
      reconnectState: diag.reconnectState,
      reconnectAttempts: diag.reconnectAttempts,
      recoveryHint: diag.recoveryHint,
      stats: { ...this.stats },
    };
  }

  /**
   * Authoritative connection, stall, and recovery diagnostics for HUD, `getNetStatus()`, and WebMCP.
   */
  getSessionDiagnostics(now = Date.now(), stallThresholdMs = 2_000): NetSessionDiagnostics {
    const base = typeof this.room.getStatus === 'function' ? this.room.getStatus() : {};
    const reconnecting = this.isReconnecting();
    const reconnectState: 'idle' | 'reconnecting' | 'failed' = reconnecting
      ? 'reconnecting'
      : base.reconnectState === 'failed'
        ? 'failed'
        : 'idle';
    const reconnectAttempts =
      typeof base.reconnectAttempts === 'number' && Number.isFinite(base.reconnectAttempts)
        ? base.reconnectAttempts
        : 0;
    const lastDisconnectReason =
      typeof base.lastDisconnectReason === 'string' && base.lastDisconnectReason ? base.lastDisconnectReason : null;
    const firstSnapshotReceived = this.role !== 'guest' || this.stats.snapshotsReceived > 0;
    const lastSnapAt = this.stats.lastSnapshotAt || 0;
    const age = this.role === 'guest' ? (lastSnapAt > 0 ? Math.max(0, Math.round(now - lastSnapAt)) : null) : 0;
    const hostName =
      this.lobbyState?.hostName || this.lobbyState?.slots?.[0]?.name || this.room.getPeers?.()[0]?.callsign || 'Host';

    let stalled = false;
    let stallReason: string | null = null;
    let stalledPeer: string | null = null;
    let recoveryHint: string | null = null;

    if (this.role === 'guest') {
      if (reconnecting) {
        stalled = true;
        stallReason = `Reconnecting to ${hostName} in room ${this.roomCode}${lastDisconnectReason ? ` (${lastDisconnectReason})` : ''}`;
        stalledPeer = hostName;
        recoveryHint = 'Automatic reconnect is in progress; wait for snapshot resync before issuing orders.';
      } else if (this._hostLost) {
        stalled = true;
        stallReason = `Disconnected from ${hostName}${lastDisconnectReason ? ` (${lastDisconnectReason})` : ''}`;
        stalledPeer = hostName;
        recoveryHint = this._matchRejected
          ? 'Match rejected rejoin (seat unavailable).'
          : 'Call reconnect_session or click RECONNECT in the HUD to rejoin and reclaim your seat.';
      } else if (this.inMatch && !firstSnapshotReceived) {
        stallReason = `Waiting for first authoritative match snapshot from ${hostName}`;
        stalledPeer = hostName;
      } else if (this.inMatch && age !== null && age > stallThresholdMs) {
        stalled = true;
        stallReason = `No authoritative snapshot from ${hostName} for ${(age / 1000).toFixed(1)}s (host tab may be throttled or link congested)`;
        stalledPeer = hostName;
        recoveryHint = 'Wait for host snapshots to resume or call reconnect_session if the stall persists.';
      }
    } else if (this.role === 'host' && this.inMatch) {
      // Surface any connected guest whose snapshot ack is lagging behind the ack window
      const lagging: string[] = [];
      for (const p of this.room.getPeers()) {
        if (!p?.peerId || this._rejectedMidMatchPeers.has(p.peerId)) continue;
        const lastAckAt = this._peerLastAckAt.get(p.peerId) || 0;
        if (lastAckAt > 0 && now - lastAckAt > Math.max(stallThresholdMs * 2, 4_000)) {
          const slotIdx = this._peerToSlot.get(p.peerId);
          const name = (slotIdx != null ? this.lobbyState?.slots?.[slotIdx]?.name : null) || p.callsign || p.peerId;
          lagging.push(name);
        }
      }
      if (lagging.length > 0) {
        stalledPeer = lagging.join(', ');
        stallReason = `Guest ack lagging: ${stalledPeer}`;
      }
    }

    const canCommand =
      !this.isSpectatorHost &&
      this.localTeam >= 0 &&
      (this.role !== 'guest' || (this.inMatch && !this._hostLost && !reconnecting && firstSnapshotReceived));
    const canReclaimSlot =
      this.role === 'guest' && Boolean(this.roomCode) && !this._matchRejected && (this.inMatch || this._hostLost);

    return {
      stalled,
      stallReason,
      stalledPeer,
      firstSnapshotReceived,
      lastAuthoritativeUpdateAgeMs: age,
      canCommand,
      canReclaimSlot,
      reconnecting,
      reconnectState,
      reconnectAttempts,
      recoveryHint,
    };
  }

  // =========================================================================
  // Session Lifecycle: Host / Join / Manual SDP / Leave
  // =========================================================================

  /**
   * Host a new multiplayer lobby.
   */
  async host(
    callsign = 'Commander',
    initialLobby: LobbyInitInput = {},
    roomOpts: Record<string, unknown> = {}
  ): Promise<{ roomCode: string; peerId: string; lobbyState: LobbyState | null }> {
    this.leave();

    this.callsign = sanitizeName(callsign, 'Commander');
    this.role = 'host';
    this.isSpectatorHost = Boolean(initialLobby.isSpectatorHost);
    this.localTeam = this.isSpectatorHost ? -1 : 0;
    this.inMatch = false;
    this.room.setInMatch?.(false);

    const info = await this.room.hostRoom!(this.callsign, roomOpts);
    this.roomCode = info.roomCode;
    this.localPeerId = info.peerId;
    this.room.setMaxPeers?.(this.isSpectatorHost ? MAX_PLAYERS : MAX_GUEST_PEERS);
    this.guestLegends.clear();
    this._peerToSlot.clear();
    if (!this.isSpectatorHost) {
      this._peerToSlot.set(this.localPeerId, 0);
    }

    this.lobbyState = this._buildInitialLobbyState(initialLobby);
    this._emitStatus();
    this.onLobbyState(this.getLobbyState());

    return {
      roomCode: this.roomCode,
      peerId: this.localPeerId,
      lobbyState: this.getLobbyState(),
    };
  }

  /** Alias matching P2PRoom naming */
  hostRoom(
    callsign?: string,
    initialLobby?: LobbyInitInput,
    roomOpts?: Record<string, unknown>
  ): Promise<{ roomCode: string; peerId: string; lobbyState: LobbyState | null }> {
    return this.host(callsign, initialLobby, roomOpts);
  }

  /**
   * Join an existing multiplayer lobby by room code (`MALF-XXXX` or `XXXX`).
   */
  async join(
    roomCode: string,
    callsign = 'Commander',
    roomOpts: Record<string, unknown> = {}
  ): Promise<{ roomCode: string; peerId: string }> {
    this.leave();

    this.callsign = sanitizeName(callsign, 'Commander');
    this.role = 'guest';
    this.localTeam = -1;
    this.inMatch = false;
    this.room.setInMatch?.(false);
    this.lobbyState = null;
    this._hostLost = false;
    this._matchRejected = false;

    const info = await this.room.joinRoom!(roomCode, this.callsign, roomOpts);
    this.roomCode = info.roomCode;
    this.localPeerId = info.peerId;
    this._peerToSlot.clear();
    this._emitStatus();

    return {
      roomCode: this.roomCode,
      peerId: this.localPeerId,
    };
  }

  /** Alias matching P2PRoom naming */
  joinRoom(
    roomCode: string,
    callsign?: string,
    roomOpts?: Record<string, unknown>
  ): Promise<{ roomCode: string; peerId: string }> {
    return this.join(roomCode, callsign, roomOpts);
  }

  /**
   * Manual SDP Fallback Layer (proxies to P2PRoom while keeping NetSession role in sync).
   */
  async createManualInviteToken(
    opts: Record<string, unknown> & { callsign?: string; initialLobby?: LobbyInitInput } = {}
  ): Promise<string> {
    if (this.role === 'offline') {
      await this.host(opts.callsign || this.callsign, opts.initialLobby || {}, { enableTrackers: false });
    }
    return this.room.createManualInviteToken!(opts);
  }

  async acceptManualOfferToken(
    offerToken: string,
    callsign: string | null = null,
    opts: Record<string, unknown> & { callsign?: string } = {}
  ): Promise<string> {
    const name = sanitizeName(callsign || opts.callsign || this.callsign, 'Commander');
    if (this.role !== 'guest') {
      this.leave();
      this.role = 'guest';
      this.localTeam = -1;
      this.callsign = name;
      this.inMatch = false;
      this.room.setInMatch?.(false);
    }
    const token = await this.room.acceptManualOfferToken!(offerToken, { ...opts, callsign: name });
    this.roomCode = this.room.roomCode || '';
    this.localPeerId = this.room.localPeerId || '';
    this._emitStatus();
    return token;
  }

  async completeManualAnswerToken(answerToken: string): Promise<unknown> {
    return this.room.completeManualAnswerToken!(answerToken);
  }

  /**
   * Leave current room and return to offline state.
   */
  leave(): void {
    const wasOnline = this.role !== 'offline';
    this._resetIntroSync();
    if (typeof this.room.close === 'function') {
      this.room.close();
    }
    this.role = 'offline';
    this.localTeam = 0;
    this.isSpectatorHost = false;
    this.roomCode = '';
    this.inMatch = false;
    this.room.setInMatch?.(false);
    this.lobbyState = null;
    this.chatHistory = [];
    this._peerToSlot.clear();
    this._rejectedMidMatchPeers.clear();
    this._disconnectedMatchSeats.clear();
    this._lastMatchStartWire = null;
    this._resetReplayDelivery();
    this._resetMatchEnd();
    this._hostLost = false;
    this._matchRejected = false;
    this.resetCommandSession();
    this._lastEventSeq = 0;
    this._lastSnapshotSentAt = 0;
    this._snapshotSeq = 0;
    this._lastAppliedNetSeq = 0;
    this._resetSnapshotSyncState();
    this.room.setMaxPeers?.(MAX_GUEST_PEERS);
    this.stats = {
      snapshotsSent: 0,
      snapshotsReceived: 0,
      commandsSent: 0,
      commandsReceived: 0,
      lastSnapshotBytes: 0,
      lastSnapshotAt: 0,
      keyframesSent: 0,
      deltasSent: 0,
    };
    if (wasOnline) {
      this._emitStatus();
    }
  }

  close(): void {
    this.leave();
  }

  // =========================================================================
  // Lobby State Authoritative Sync
  // =========================================================================

  _buildInitialLobbyState(initial: LobbyInitInput = {}): LobbyState {
    const procedural = makeDefaultProcedural(initial.procedural || {});
    const mapId = initial.mapId || initial.map || (procedural.enabled ? 'procedural' : 'rustbasin');
    const gameMode = normalizeGameModeId(initial.gameMode);
    const siegeConfig = gameMode === 'siege_protocol' ? normalizeSiegeConfig(initial.siegeConfig) : null;
    const monolithSiegeConfig =
      gameMode === 'monolith_siege' ? normalizeMonolithSiegeConfig(initial.monolithSiegeConfig) : null;
    const superweaponConfig =
      gameMode === 'superweapon_race' ? normalizeSuperweaponRaceConfig(initial.superweaponConfig) : null;
    const nomadicConfig = gameMode === 'nomadic_mcv' ? normalizeNomadicConfig(initial.nomadicConfig) : null;
    const gauntletConfig = gameMode === 'tactical_gauntlet' ? normalizeGauntletConfig(initial.gauntletConfig) : null;
    const desiredCount = Math.max(
      2,
      Math.min(
        MAX_PLAYERS,
        Number(initial.playerCount) ||
          (Array.isArray(initial.slots) && initial.slots.length >= 2 ? initial.slots.length : procedural.players || 2)
      )
    );

    const slots: LobbySlot[] = [];
    const spectatorHost = Boolean(initial.isSpectatorHost ?? this.isSpectatorHost);
    for (let i = 0; i < desiredCount; i++) {
      const src: LobbySlotInput = Array.isArray(initial.slots) ? initial.slots[i] || {} : {};
      const coopAlliance =
        (gameMode === 'siege_protocol' || gameMode === 'tactical_gauntlet') && src.allianceTeam === undefined
          ? { allianceTeam: 1 }
          : {};
      if (i === 0 && !spectatorHost) {
        slots.push(
          makeDefaultSlot(0, {
            ...src,
            ...coopAlliance,
            type: 'human',
            peerId: this.localPeerId,
            name: this.callsign,
            ready: true,
          })
        );
      } else {
        const defaultType =
          src.type && VALID_SLOT_TYPES.has(src.type)
            ? src.type === 'human'
              ? 'open'
              : src.type
            : i <= 1
              ? 'open'
              : src.isHuman
                ? 'open'
                : 'ai';
        slots.push(
          makeDefaultSlot(i, {
            ...src,
            ...coopAlliance,
            type: defaultType,
            peerId: null,
          })
        );
      }
    }

    if (gameMode === 'monolith_siege') {
      normalizeMonolithSlotRoles(slots);
    }

    return {
      mapgenVersion: this.mapgenVersion,
      roomCode: this.roomCode,
      mapId,
      procedural,
      mutators: makeDefaultMutators(initial.mutators),
      startingCredits: Number(initial.startingCredits) || 3000,
      gameMode,
      siegeConfig,
      monolithSiegeConfig,
      superweaponConfig,
      nomadicConfig,
      gauntletConfig,
      isSpectatorHost: spectatorHost,
      allowAgents: false,
      hostName: this.callsign,
      slots,
    };
  }

  private _minGuestSlotIndex(): number {
    return this.isSpectatorHost ? 0 : 1;
  }

  /**
   * Toggle Spectator Host ("Host as Observer") mode before launch.
   * When enabled, Slot 0 opens for a guest/AI and up to 6 guests can join;
   * Host starts in live Observer Mode (`localTeam = -1`).
   */
  setSpectatorHost(enabled: boolean): boolean {
    if (this.role !== 'host' || !this.lobbyState || this.inMatch) return false;
    const next = Boolean(enabled);
    if (next === this.isSpectatorHost) return true;

    const slots = this.lobbyState.slots;
    if (next) {
      this._peerToSlot.delete(this.localPeerId);
      if (slots[0] && slots[0].peerId === this.localPeerId) {
        // Remember the host's own faction so taking the slot back does not inherit a guest's pick.
        this._hostFactionBeforeSpectating = slots[0].faction;
        slots[0].type = 'open';
        slots[0].peerId = null;
        slots[0].name = 'Open Slot';
        slots[0].ready = true;
      }
      this.isSpectatorHost = true;
      this.localTeam = -1;
      this.lobbyState.isSpectatorHost = true;
      this.lobbyState.hostName = this.callsign;
      this.room.setMaxPeers?.(MAX_PLAYERS);
    } else {
      const occupant = slots[0];
      if (occupant && occupant.type === 'human' && occupant.peerId && occupant.peerId !== this.localPeerId) {
        const relocated =
          slots.find((s, i) => i > 0 && s.type === 'open') || slots.find((s, i) => i > 0 && s.type === 'ai');
        if (relocated) {
          relocated.type = 'human';
          relocated.peerId = occupant.peerId;
          relocated.name = occupant.name;
          relocated.faction = occupant.faction;
          relocated.ready = occupant.ready;
          this._peerToSlot.set(occupant.peerId, relocated.slotIndex);
        } else {
          this._peerToSlot.delete(occupant.peerId);
          this.room.send(occupant.peerId, {
            t: 'kicked',
            code: 'HOST_RECLAIMED_SLOT',
            reason: 'Host reclaimed Slot 1',
          });
        }
      }
      this.isSpectatorHost = false;
      this.localTeam = 0;
      if (slots[0]) {
        slots[0].type = 'human';
        slots[0].peerId = this.localPeerId;
        slots[0].name = this.callsign;
        slots[0].ready = true;
        slots[0].faction = this._hostFactionBeforeSpectating || DEFAULT_SLOT_FACTIONS[0];
      }
      this._peerToSlot.set(this.localPeerId, 0);
      this.lobbyState.isSpectatorHost = false;
      this.lobbyState.hostName = this.callsign;
      this.room.setMaxPeers?.(MAX_GUEST_PEERS);
    }

    this._broadcastLobbyState();
    this._emitStatus();
    return true;
  }

  /**
   * Host updates lobby map / procedural / credits / slot count.
   */
  updateLobbyConfig(patch: LobbyConfigPatch = {}): boolean {
    if (this.role !== 'host' || !this.lobbyState) return false;
    if (this.inMatch) return false;

    if (patch.allowAgents !== undefined) this.lobbyState.allowAgents = patch.allowAgents === true;
    if (patch.mapId !== undefined) {
      this.lobbyState.mapId = String(patch.mapId || 'rustbasin');
    }
    if (patch.procedural && typeof patch.procedural === 'object') {
      this.lobbyState.procedural = makeDefaultProcedural({
        ...this.lobbyState.procedural,
        ...patch.procedural,
      });
    }
    if (patch.startingCredits !== undefined) {
      const cr = Math.floor(Number(patch.startingCredits));
      if (Number.isFinite(cr) && cr >= 500 && cr <= 50000) {
        this.lobbyState.startingCredits = cr;
      }
    }
    if (patch.mutators && typeof patch.mutators === 'object') {
      this.lobbyState.mutators = makeDefaultMutators({
        ...(this.lobbyState.mutators || {}),
        ...patch.mutators,
      });
    }
    if (
      patch.gameMode !== undefined ||
      patch.siegeConfig !== undefined ||
      patch.monolithSiegeConfig !== undefined ||
      patch.monolithSlotRoles !== undefined ||
      patch.superweaponConfig !== undefined ||
      patch.nomadicConfig !== undefined ||
      patch.gauntletConfig !== undefined ||
      patch.swapMonolithSides !== undefined
    ) {
      const prevMode = normalizeGameModeId(this.lobbyState.gameMode);
      const nextMode = patch.gameMode !== undefined ? normalizeGameModeId(patch.gameMode) : prevMode;
      this.lobbyState.gameMode = nextMode;
      if (nextMode === 'siege_protocol') {
        this.lobbyState.siegeConfig = normalizeSiegeConfig({
          ...(this.lobbyState.siegeConfig || {}),
          ...(patch.siegeConfig && typeof patch.siegeConfig === 'object' ? patch.siegeConfig : {}),
        });
        this.lobbyState.monolithSiegeConfig = null;
        this.lobbyState.superweaponConfig = null;
        this.lobbyState.nomadicConfig = null;
        this.lobbyState.gauntletConfig = null;
        if (prevMode !== 'siege_protocol') {
          for (const s of this.lobbyState.slots) {
            s.allianceTeam = 1;
            delete s.siegeRole;
          }
        }
      } else {
        this.lobbyState.siegeConfig = null;
        if (
          prevMode === 'siege_protocol' ||
          prevMode === 'tactical_gauntlet' ||
          (prevMode === 'monolith_siege' && nextMode !== 'monolith_siege')
        ) {
          for (const s of this.lobbyState.slots) {
            s.allianceTeam = s.slotIndex + 1;
            delete s.siegeRole;
          }
        }
        if (nextMode === 'monolith_siege') {
          this.lobbyState.monolithSiegeConfig = normalizeMonolithSiegeConfig({
            ...(this.lobbyState.monolithSiegeConfig || {}),
            ...(patch.monolithSiegeConfig && typeof patch.monolithSiegeConfig === 'object'
              ? patch.monolithSiegeConfig
              : {}),
          });
          if (patch.swapMonolithSides) {
            swapMonolithSlotRoles(this.lobbyState.slots);
          } else {
            if (Array.isArray(patch.monolithSlotRoles)) {
              for (let i = 0; i < Math.min(this.lobbyState.slots.length, patch.monolithSlotRoles.length); i++) {
                const role = patch.monolithSlotRoles[i];
                if (role === 'defender' || role === 'attacker') {
                  this.lobbyState.slots[i].siegeRole = role;
                }
              }
            }
            normalizeMonolithSlotRoles(this.lobbyState.slots);
          }
        } else {
          this.lobbyState.monolithSiegeConfig = null;
        }
        if (nextMode === 'superweapon_race') {
          this.lobbyState.superweaponConfig = normalizeSuperweaponRaceConfig({
            ...(this.lobbyState.superweaponConfig || {}),
            ...(patch.superweaponConfig && typeof patch.superweaponConfig === 'object' ? patch.superweaponConfig : {}),
          });
        } else {
          this.lobbyState.superweaponConfig = null;
        }
        if (nextMode === 'nomadic_mcv') {
          this.lobbyState.nomadicConfig = normalizeNomadicConfig({
            ...(this.lobbyState.nomadicConfig || {}),
            ...(patch.nomadicConfig && typeof patch.nomadicConfig === 'object' ? patch.nomadicConfig : {}),
          });
        } else {
          this.lobbyState.nomadicConfig = null;
        }
        if (nextMode === 'tactical_gauntlet') {
          this.lobbyState.gauntletConfig = normalizeGauntletConfig({
            ...(this.lobbyState.gauntletConfig || {}),
            ...(patch.gauntletConfig && typeof patch.gauntletConfig === 'object' ? patch.gauntletConfig : {}),
          });
          if (prevMode !== 'tactical_gauntlet') {
            for (const s of this.lobbyState.slots) {
              s.allianceTeam = 1;
              delete s.siegeRole;
            }
          }
        } else {
          this.lobbyState.gauntletConfig = null;
        }
      }
    }

    // Resize slots if playerCount specified
    if (patch.playerCount !== undefined) {
      const targetCount = Math.max(2, Math.min(MAX_PLAYERS, Math.floor(Number(patch.playerCount))));
      this._resizeLobbySlots(targetCount);
      if (this.lobbyState.gameMode === 'monolith_siege') {
        normalizeMonolithSlotRoles(this.lobbyState.slots);
      }
    }

    this._broadcastLobbyState();
    return true;
  }

  _resizeLobbySlots(targetCount: number): void {
    if (!this.lobbyState) return;
    const slots = this.lobbyState.slots;
    const defaultAlliance =
      this.lobbyState.gameMode === 'siege_protocol' || this.lobbyState.gameMode === 'tactical_gauntlet'
        ? { allianceTeam: 1 }
        : {};
    while (slots.length < targetCount) {
      const idx = slots.length;
      slots.push(makeDefaultSlot(idx, { type: 'open', ...defaultAlliance }));
    }
    if (slots.length > targetCount) {
      // Relocate any human guests sitting in trimmed slots if possible
      const trimmed = slots.splice(targetCount);
      for (const oldSlot of trimmed) {
        if (oldSlot.type === 'human' && oldSlot.peerId) {
          const minIdx = this._minGuestSlotIndex();
          const dest =
            slots.find((s, i) => i >= minIdx && s.type === 'open') ||
            slots.find((s, i) => i >= minIdx && s.type === 'ai');
          if (dest) {
            dest.type = 'human';
            dest.peerId = oldSlot.peerId;
            dest.name = oldSlot.name;
            dest.faction = oldSlot.faction;
            dest.ready = oldSlot.ready;
            this._peerToSlot.set(oldSlot.peerId, dest.slotIndex);
          } else {
            this._peerToSlot.delete(oldSlot.peerId);
            this.room.send(oldSlot.peerId, {
              t: 'kicked',
              code: 'PLAYER_COUNT_REDUCED',
              reason: 'Map player count reduced',
            });
          }
        }
      }
    }
    for (let i = 0; i < slots.length; i++) {
      slots[i].slotIndex = i;
    }
  }

  /**
   * Host updates any slot in the lobby (type, faction, allianceTeam, aiDifficulty, ready).
   */
  updateHostSlot(slotIndex: number, patch: HostSlotPatch = {}): boolean {
    if (this.role !== 'host' || !this.lobbyState || this.inMatch) return false;
    const slot = this.lobbyState.slots[slotIndex];
    if (!slot) return false;

    const minIdx = this._minGuestSlotIndex();
    if (slotIndex >= minIdx && patch.type && VALID_SLOT_TYPES.has(patch.type) && patch.type !== 'human') {
      // If Host replaces a connected human slot with open/ai/closed, unseat them cleanly
      if (slot.type === 'human' && slot.peerId) {
        const kickedPeerId = slot.peerId;
        this._peerToSlot.delete(kickedPeerId);
        this.room.send(kickedPeerId, { t: 'kicked', code: 'REMOVED_BY_HOST', reason: 'Removed by host' });
      }
      slot.type = patch.type as LobbySlotType;
      slot.peerId = null;
      slot.name =
        patch.type === 'ai' ? `AI Commander ${slotIndex + 1}` : patch.type === 'closed' ? 'Closed' : 'Open Slot';
      slot.ready = true;
    }

    if (patch.faction !== undefined) {
      slot.faction = normalizeFaction(patch.faction, slot.faction);
    }
    if (this.lobbyState.gameMode === 'monolith_siege') {
      if (patch.siegeRole === 'defender' || patch.siegeRole === 'attacker') {
        setMonolithSlotRole(this.lobbyState.slots, slotIndex, patch.siegeRole);
      } else if (patch.type !== undefined) {
        normalizeMonolithSlotRoles(this.lobbyState.slots);
      }
    } else if (patch.allianceTeam !== undefined) {
      slot.allianceTeam = normalizeAllianceTeam(patch.allianceTeam, slot.allianceTeam);
    }
    if (patch.aiDifficulty !== undefined || patch.difficulty !== undefined) {
      slot.aiDifficulty = normalizeDifficulty(patch.aiDifficulty ?? patch.difficulty, slot.aiDifficulty);
    }
    if (patch.ready !== undefined && slot.type === 'human') {
      slot.ready = Boolean(patch.ready);
    }
    if (patch.name !== undefined && ((slotIndex === 0 && !this.isSpectatorHost) || slot.type !== 'human')) {
      const cleanName = sanitizeName(patch.name, slot.name);
      slot.name = cleanName;
      if (slotIndex === 0 && !this.isSpectatorHost) {
        this.callsign = cleanName;
        this.lobbyState.hostName = cleanName;
      }
    }

    this._broadcastLobbyState();
    return true;
  }

  /**
   * Local player (Host or Guest) updates their own callsign / faction / allianceTeam / ready toggle.
   */
  updateMySlot({ faction, allianceTeam, siegeRole, ready, name }: MySlotPatch = {}): boolean {
    if (name !== undefined) {
      this.callsign = sanitizeName(name, this.callsign || 'Commander');
    }
    if (this.role === 'host') {
      if (this.isSpectatorHost) {
        if (this.lobbyState) {
          this.lobbyState.hostName = this.callsign;
          this._broadcastLobbyState();
        }
        return true;
      }
      return this.updateHostSlot(0, {
        faction,
        allianceTeam,
        siegeRole,
        ready,
        name: name !== undefined ? this.callsign : undefined,
      });
    }
    if (this.role === 'guest') {
      const msg: Record<string, unknown> = { t: 'slot_update' };
      if (faction !== undefined) msg.faction = normalizeFaction(faction, 'ironbloom');
      if (allianceTeam !== undefined) msg.allianceTeam = normalizeAllianceTeam(allianceTeam, 1);
      if (siegeRole === 'defender' || siegeRole === 'attacker') msg.siegeRole = siegeRole;
      if (ready !== undefined) msg.ready = Boolean(ready);
      if (name !== undefined) msg.name = this.callsign;
      return this.room.sendToHost(msg);
    }
    return false;
  }

  _broadcastLobbyState(): void {
    if (this.role !== 'host' || !this.lobbyState) return;
    const snapshot = this.getLobbyState();
    this.room.broadcast({ t: 'lobby_state', state: snapshot });
    this.onLobbyState(snapshot);
  }

  // =========================================================================
  // Lobby & In-Game Chat
  // =========================================================================

  /**
   * Send a chat message (`scope`: `'all'` or `'ally'`). Works in both Lobby and In-Game.
   */
  sendChat(text: string, scope: ChatScope | string = 'all'): boolean {
    const cleanText = sanitizeChatText(text);
    if (!cleanText) return false;
    const cleanScope: ChatScope = scope === 'ally' ? 'ally' : 'all';

    if (this.role === 'guest') {
      return this.room.sendToHost({ t: 'chat', text: cleanText, scope: cleanScope });
    }

    if (this.role === 'host') {
      const hostSlot = !this.isSpectatorHost ? this.lobbyState?.slots?.[0] : null;
      const msg = this._stampChat({
        senderPeerId: this.localPeerId,
        senderName: this.callsign,
        senderTeam: this.isSpectatorHost ? -1 : 0,
        allianceTeam: this.isSpectatorHost ? 0 : (hostSlot?.allianceTeam ?? 1),
        text: cleanText,
        scope: this.isSpectatorHost ? 'all' : cleanScope,
      });
      this._routeStampedChat(msg);
      return true;
    }

    // Offline local echo
    const msg = this._stampChat({
      senderPeerId: this.localPeerId,
      senderName: this.callsign,
      senderTeam: 0,
      allianceTeam: 1,
      text: cleanText,
      scope: cleanScope,
    });
    this._recordChat(msg);
    this.onChat(msg);
    return true;
  }

  /**
   * Host posts an authoritative system notification into chat.
   */
  postSystemChat(text: string, systemEvent?: NetSystemChatEvent): boolean {
    const cleanText = sanitizeChatText(text);
    if (!cleanText) return false;
    const cleanEvent = sanitizeSystemChatEvent(systemEvent);
    const msg = this._stampChat({
      senderPeerId: 'system',
      senderName: 'SYSTEM',
      senderTeam: -1,
      allianceTeam: 0,
      text: cleanText,
      scope: 'system',
      ...(cleanEvent ? { systemEvent: cleanEvent } : {}),
    });
    if (this.role === 'host') {
      this._routeStampedChat(msg);
    } else {
      this._recordChat(msg);
      this.onChat(msg);
    }
    return true;
  }

  _stampChat({
    senderPeerId,
    senderName,
    senderTeam,
    allianceTeam,
    text,
    scope,
    systemEvent,
  }: StampChatInput): NetChatMessage {
    return {
      id: ++this._chatSeq,
      senderPeerId,
      senderName: sanitizeName(senderName, 'Commander'),
      senderTeam,
      allianceTeam,
      text,
      scope,
      time: Date.now(),
      ...(systemEvent ? { systemEvent } : {}),
    };
  }

  _recordChat(msg: NetChatMessage): void {
    this.chatHistory.push(msg);
    if (this.chatHistory.length > MAX_CHAT_HISTORY) {
      this.chatHistory.shift();
    }
  }

  _routeStampedChat(msg: NetChatMessage): void {
    if (msg.scope === 'ally') {
      const hostAlliance = this.isSpectatorHost ? msg.allianceTeam : (this.lobbyState?.slots?.[0]?.allianceTeam ?? 1);
      if (this.isSpectatorHost || hostAlliance === msg.allianceTeam) {
        this._recordChat(msg);
        this.onChat(msg);
      }
      for (const slot of this.lobbyState?.slots || []) {
        if (slot.peerId === this.localPeerId) continue;
        if (slot.type === 'human' && slot.peerId && slot.allianceTeam === msg.allianceTeam) {
          this.room.send(slot.peerId, { t: 'chat', msg });
        }
      }
      return;
    }

    // 'all' or 'system'
    this._recordChat(msg);
    this.onChat(msg);
    this.room.broadcast({ t: 'chat', msg });
  }

  // =========================================================================
  // Match Launch Handshake
  // =========================================================================

  /**
   * Host launches the match, broadcasting `{ t: 'match_start', matchConfig, mapSeed, slotPeerMap }`
   * to all guests and firing `onMatchStart` locally.
   */
  launchMatch(matchConfig: MatchConfigInput | null = null): NetMatchStartPayload {
    if (this.role !== 'host' || !this.lobbyState) {
      throw new Error('Only the host can launch a multiplayer match');
    }

    const baseConfig: MatchConfigInput = matchConfig ? cloneJson(matchConfig) : {};
    const gameMode = normalizeGameModeId(baseConfig.gameMode ?? this.lobbyState.gameMode);
    const siegeConfig =
      gameMode === 'siege_protocol'
        ? normalizeSiegeConfig({
            ...(this.lobbyState.siegeConfig || {}),
            ...(baseConfig.siegeConfig && typeof baseConfig.siegeConfig === 'object' ? baseConfig.siegeConfig : {}),
          })
        : null;
    const monolithSiegeConfig =
      gameMode === 'monolith_siege'
        ? normalizeMonolithSiegeConfig({
            ...(this.lobbyState.monolithSiegeConfig || {}),
            ...(baseConfig.monolithSiegeConfig && typeof baseConfig.monolithSiegeConfig === 'object'
              ? baseConfig.monolithSiegeConfig
              : {}),
          })
        : null;
    const superweaponConfig =
      gameMode === 'superweapon_race'
        ? normalizeSuperweaponRaceConfig({
            ...(this.lobbyState.superweaponConfig || {}),
            ...(baseConfig.superweaponConfig && typeof baseConfig.superweaponConfig === 'object'
              ? baseConfig.superweaponConfig
              : {}),
          })
        : null;
    const nomadicConfig =
      gameMode === 'nomadic_mcv'
        ? normalizeNomadicConfig({
            ...(this.lobbyState.nomadicConfig || {}),
            ...(baseConfig.nomadicConfig && typeof baseConfig.nomadicConfig === 'object'
              ? baseConfig.nomadicConfig
              : {}),
          })
        : null;
    const mapId = baseConfig.mapId || baseConfig.map || this.lobbyState.mapId || 'rustbasin';
    const gauntletConfig =
      gameMode === 'tactical_gauntlet'
        ? normalizeGauntletConfig({
            ...(this.lobbyState.gauntletConfig || {}),
            ...(baseConfig.gauntletConfig && typeof baseConfig.gauntletConfig === 'object'
              ? baseConfig.gauntletConfig
              : {}),
            ...(GAUNTLET_MAP_BY_ID[mapId] && !baseConfig.gauntletConfig?.operationId ? { operationId: mapId } : {}),
          })
        : null;
    const isProc = Boolean(
      baseConfig.procedural?.enabled || this.lobbyState.procedural?.enabled || mapId === 'procedural'
    );
    const validSeed = (raw: unknown): number | undefined =>
      raw !== undefined && raw !== null && Number.isFinite(Number(raw)) && Number(raw) > 0
        ? Math.floor(Number(raw))
        : undefined;
    // A preset only honours an explicit top-level seed; procedural.seed is read for procedural maps only.
    const procSeed = isProc
      ? (baseConfig.seed ??
        baseConfig.procedural?.seed ??
        this.lobbyState.procedural?.seed ??
        Math.floor(Math.random() * 999999) + 1)
      : undefined;
    const mapSeed = resolveMapSeed(mapId, validSeed(baseConfig.seed), validSeed(procSeed));

    // Filter out 'closed' slots and resolve concrete factions deterministically on Host
    const activeSlots: ResolvedMatchSlot[] = [];
    const slotPeerMap: Record<number, SlotPeerMapEntry> = {};
    this._peerToSlot.clear();

    const sourceSlots = this.lobbyState.slots;
    if (gameMode === 'monolith_siege') {
      normalizeMonolithSlotRoles(sourceSlots);
    }
    const gauntletHasExplicitHostile =
      gameMode === 'tactical_gauntlet' &&
      sourceSlots.some((s) => s.type !== 'closed' && normalizeAllianceTeam(s.allianceTeam, s.slotIndex + 1) !== 1);
    for (let i = 0; i < sourceSlots.length; i++) {
      const s = sourceSlots[i];
      if (s.type === 'closed') continue;
      // Open unfilled slots become Normal AI on match launch so teams stay balanced; in Tactical Gauntlet,
      // unfilled co-op slots are skipped when appending the Hostile Garrison team unless explicitly configured.
      const effectiveType: 'human' | 'ai' = s.type === 'human' && s.peerId ? 'human' : 'ai';
      if (gameMode === 'tactical_gauntlet' && !gauntletHasExplicitHostile && effectiveType !== 'human') {
        continue;
      }
      const teamIdx = activeSlots.length;
      const faction = resolveConcreteFaction(s.faction, mapSeed + teamIdx * 37);
      const aiDifficulty = normalizeDifficulty(s.aiDifficulty, 'normal');
      const isDirectorSlot = Boolean((s as LobbySlot & { isWaveDirector?: boolean }).isWaveDirector);
      const siegeRole: SiegeRole | undefined =
        gameMode === 'monolith_siege' ? (s.siegeRole === 'defender' ? 'defender' : 'attacker') : undefined;
      const allianceTeam =
        gameMode === 'siege_protocol'
          ? isDirectorSlot
            ? 99
            : 1
          : gameMode === 'monolith_siege'
            ? siegeRole === 'defender'
              ? 1
              : 2
            : gameMode === 'tactical_gauntlet' && !gauntletHasExplicitHostile
              ? 1
              : normalizeAllianceTeam(s.allianceTeam, teamIdx + 1);
      const name = effectiveType === 'human' ? s.name : `AI Commander ${teamIdx + 1}`;

      const resolvedSlot: ResolvedMatchSlot = {
        slotIndex: teamIdx,
        type: effectiveType,
        isHuman: effectiveType === 'human',
        peerId: effectiveType === 'human' ? s.peerId : null,
        name,
        faction,
        difficulty: aiDifficulty,
        aiDifficulty,
        allianceTeam,
        ...(siegeRole ? { siegeRole } : {}),
        colorIndex: Number.isInteger(s.colorIndex) ? s.colorIndex : teamIdx,
      };
      activeSlots.push(resolvedSlot);

      slotPeerMap[teamIdx] = {
        slotIndex: teamIdx,
        type: effectiveType,
        peerId: resolvedSlot.peerId,
        name,
        faction,
        allianceTeam,
        ...(siegeRole ? { siegeRole } : {}),
        aiDifficulty,
      };
      if (resolvedSlot.peerId) {
        this._peerToSlot.set(resolvedSlot.peerId, teamIdx);
      }
    }

    if (gameMode === 'tactical_gauntlet' && !activeSlots.some((s) => s.allianceTeam !== 1)) {
      const hostIdx = activeSlots.length;
      const hostFaction = resolveConcreteFaction('random', mapSeed + hostIdx * 37);
      const hostDiff = normalizeDifficulty(gauntletConfig?.difficulty, 'normal');
      const hostileSlot: ResolvedMatchSlot = {
        slotIndex: hostIdx,
        type: 'ai',
        isHuman: false,
        peerId: null,
        name: 'Hostile Garrison',
        faction: hostFaction,
        difficulty: hostDiff,
        aiDifficulty: hostDiff,
        allianceTeam: 2,
        colorIndex: hostIdx,
      };
      activeSlots.push(hostileSlot);
      slotPeerMap[hostIdx] = {
        slotIndex: hostIdx,
        type: 'ai',
        peerId: null,
        name: hostileSlot.name,
        faction: hostFaction,
        allianceTeam: 2,
        aiDifficulty: hostDiff,
      };
    }

    const playerFaction: FactionId = activeSlots[0]?.faction || 'ironbloom';
    const aiFaction: FactionId = activeSlots[1]?.faction || (playerFaction === 'ironbloom' ? 'glassbone' : 'ironbloom');

    const resolvedMutators = makeDefaultMutators({
      ...(this.lobbyState.mutators || {}),
      ...(baseConfig.mutators || {}),
    });
    if (gameMode === 'siege_protocol' || gameMode === 'monolith_siege' || gameMode === 'tactical_gauntlet') {
      resolvedMutators.diplomacy = false;
      resolvedMutators.sacredVictory = false;
      if (gameMode === 'monolith_siege' || gameMode === 'tactical_gauntlet' || siegeConfig?.variant === 'endless') {
        resolvedMutators.relicVictory = false;
      }
      if (gameMode === 'monolith_siege' || gameMode === 'tactical_gauntlet') {
        resolvedMutators.wonders = false;
      }
    }

    // As with other local progression this is peer-reported. The host owns
    // seat assignment and only accepts the resolved faction's cosmetic.
    const legendSeats: LegendSeats = {};
    if (gameMode === 'skirmish' && resolvedMutators.legends) {
      for (const seat of activeSlots) {
        if (!seat.isHuman || !seat.peerId) continue;
        const roster = seat.peerId === this.localPeerId ? this.localLegends() : this.guestLegends.get(seat.peerId);
        const style = roster?.[seat.faction];
        if (style) legendSeats[seat.slotIndex] = { [seat.faction]: style };
      }
    }
    const resolvedMatchConfig: ResolvedMatchConfig = {
      ...baseConfig,
      legendSeats,
      mapgenVersion: this.mapgenVersion,
      mapId,
      map: mapId,
      gameMode,
      siegeConfig,
      monolithSiegeConfig,
      superweaponConfig,
      nomadicConfig,
      gauntletConfig,
      procedural: makeDefaultProcedural({
        ...this.lobbyState.procedural,
        ...(baseConfig.procedural || {}),
        enabled: isProc,
        players: activeSlots.length,
        seed: mapSeed,
      }),
      startingCredits: Number(baseConfig.startingCredits ?? this.lobbyState.startingCredits) || 3000,
      mutators: resolvedMutators,
      playerFaction,
      faction: playerFaction,
      aiFaction,
      difficulty: activeSlots[1]?.aiDifficulty || 'normal',
      seed: mapSeed,
      slots: activeSlots,
      multiplayer: true,
      allowAgents: this.lobbyState.allowAgents === true,
      roomCode: this.roomCode,
    };

    // Sync lobbyState.slots to match active team indices cleanly
    this.lobbyState.slots = activeSlots.map((s) => ({
      slotIndex: s.slotIndex,
      type: s.type,
      peerId: s.peerId,
      name: s.name,
      faction: s.faction,
      allianceTeam: s.allianceTeam,
      ...(s.siegeRole ? { siegeRole: s.siegeRole } : {}),
      aiDifficulty: s.aiDifficulty,
      ready: true,
      colorIndex: s.colorIndex,
    }));

    this.inMatch = true;
    this.room.setInMatch?.(
      true,
      activeSlots.filter((s) => s.type === 'human' && s.peerId && s.peerId !== this.localPeerId).length
    );
    this.localTeam = this.isSpectatorHost ? -1 : 0;
    this._disconnectedMatchSeats.clear();
    this._rejectedMidMatchPeers.clear();
    this.resetHostCommands();
    this._resetReplayDelivery();
    this._resetMatchEnd();
    this._lastEventSeq = 0;
    this._lastSnapshotSentAt = 0;
    this._snapshotSeq = 0;
    this._resetSnapshotSyncState();
    this._beginHostIntroSync(activeSlots);

    const wirePayload = {
      t: 'match_start',
      mapgenVersion: this.mapgenVersion,
      roomCode: this.roomCode,
      matchConfig: resolvedMatchConfig,
      mapSeed,
      slotPeerMap,
      isSpectatorHost: this.isSpectatorHost,
    };
    this._lastMatchStartWire = cloneJson(wirePayload);
    for (const [peerId, slot] of this._peerToSlot) {
      if (peerId === this.localPeerId) continue;
      const seatToken = issueSeatToken(this.room.seatProof?.(slot));
      this.seatTokens.set(slot, seatToken);
      this.room.send(peerId, { t: 'seat', roomCode: this.roomCode, seatToken });
    }
    this.room.broadcast(wirePayload);

    const localPayload: NetMatchStartPayload = {
      mapgenVersion: this.mapgenVersion,
      roomCode: this.roomCode,
      matchConfig: cloneJson(resolvedMatchConfig),
      mapSeed,
      slotPeerMap: cloneJson(slotPeerMap),
      localTeam: this.localTeam,
      isSpectatorHost: this.isSpectatorHost,
      role: 'host',
    };
    this._emitStatus();
    this.onMatchStart(localPayload);
    return localPayload;
  }

  // =========================================================================
  // Match Intro Sync (`intro_ready` / `intro_start` lobby transport only)
  // =========================================================================

  _clearIntroTimer(): void {
    if (this._introTimer !== null) {
      clearTimeout(this._introTimer);
      this._introTimer = null;
    }
  }

  _resetIntroSync(): void {
    this._clearIntroTimer();
    this._introExpectedPeers.clear();
    this._introReadyPeers.clear();
    this._introStartAnnounced = false;
    this._introStartTick = null;
    this._introLocalReady = false;
    this._introPendingStartTick = 0;
    this._introHeldCommands = [];
  }

  /** Host side: true from `launchMatch` until the agreed start is announced. Commands are held meanwhile. */
  /** Host: true while orders wait for the agreed intro start (#108). */
  isIntroHoldActive(): boolean {
    return this._isIntroHoldActive();
  }

  _isIntroHoldActive(): boolean {
    return this.role === 'host' && this.inMatch && !this._introStartAnnounced && this._introExpectedPeers.size > 0;
  }

  _holdIntroCommand(team: number, cmd: string, payload: Record<string, unknown>, peerId: string): void {
    this._introHeldCommands.push({ team, cmd, payload, peerId });
    if (this._introHeldCommands.length > INTRO_HELD_COMMAND_CAP) {
      this._introHeldCommands.splice(0, this._introHeldCommands.length - INTRO_HELD_COMMAND_CAP);
    }
  }

  _flushIntroHeldCommands(): void {
    const held = this._introHeldCommands;
    this._introHeldCommands = [];
    for (let i = 0; i < held.length; i++) {
      const c = held[i];
      this.onCommand(c.team, c.cmd, c.payload, c.peerId);
    }
  }

  /** Guest side: leave the hold on a timer if the host's `intro_start` never arrives. */
  _beginGuestIntroSync(): void {
    this._clearIntroTimer();
    this._introTimer = setTimeout(() => {
      this._introTimer = null;
      this._releaseGuestIntroHold('guest_timeout');
    }, this.introTimeoutMs + INTRO_GUEST_RELEASE_GRACE_MS);
    const maybeTimer = this._introTimer as { unref?: () => void } | null;
    maybeTimer?.unref?.();
  }

  _releaseGuestIntroHold(reason: 'host_snapshot' | 'guest_timeout', startTick = 0): void {
    if (this.role !== 'guest' || !this.inMatch || this._introStartAnnounced) return;
    this._clearIntroTimer();
    this._introStartAnnounced = true;
    this._introStartTick = Math.max(0, Math.floor(Number(startTick) || 0));
    this.onIntroStart({
      startTick: this._introStartTick,
      reason,
      readyPeers: [],
      timedOut: reason === 'guest_timeout',
    });
  }

  _hostIntroPeerKey(): string {
    return this.localPeerId || '__host__';
  }

  _beginHostIntroSync(activeSlots: ResolvedMatchSlot[]): void {
    this._resetIntroSync();
    this._introExpectedPeers.add(this._hostIntroPeerKey());
    for (let i = 0; i < activeSlots.length; i++) {
      const slot = activeSlots[i];
      if (slot && slot.type === 'human' && slot.peerId) {
        this._introExpectedPeers.add(slot.peerId);
      }
    }
    this._introTimer = setTimeout(() => {
      this._introTimer = null;
      if (this.role === 'host' && this.inMatch && !this._introStartAnnounced) {
        this._announceIntroStart('timeout', this._introPendingStartTick);
      }
    }, this.introTimeoutMs);
    const maybeTimer = this._introTimer as { unref?: () => void } | null;
    maybeTimer?.unref?.();
  }

  /**
   * Notifies the session that the local peer finished or skipped the match intro.
   * Unlocks local control immediately; host announces `intro_start` once all connected
   * human peers are ready or when `introTimeoutMs` expires.
   */
  notifyIntroReady(opts: { startTick?: number } = {}): boolean {
    if (!this.inMatch || this.role === 'offline') return false;
    if (this.role === 'host') {
      if (opts.startTick !== undefined && Number.isFinite(Number(opts.startTick))) {
        this._introPendingStartTick = Math.max(0, Math.floor(Number(opts.startTick)));
      }
      if (!this._introLocalReady) {
        this._introLocalReady = true;
        this._introReadyPeers.add(this._hostIntroPeerKey());
      }
      this._maybeAnnounceIntroStart(this._introPendingStartTick);
      return true;
    }
    if (this._introLocalReady) return true;
    const sent = this.room.sendToHost({
      t: 'intro_ready',
      peerId: this.localPeerId,
    });
    // Only a delivered message marks the guest ready, so a failed send can be retried
    if (sent) this._introLocalReady = true;
    return sent;
  }

  isIntroStarted(): boolean {
    if (!this.isOnline()) return true;
    return this._introStartAnnounced;
  }

  getAgreedStartTick(): number | null {
    return this._introStartTick;
  }

  _maybeAnnounceIntroStart(startTick = this._introPendingStartTick): void {
    if (this.role !== 'host' || !this.inMatch || this._introStartAnnounced) return;
    for (const expectedId of this._introExpectedPeers) {
      if (!this._introReadyPeers.has(expectedId)) return;
    }
    this._announceIntroStart('all_ready', startTick);
  }

  _announceIntroStart(reason: 'all_ready' | 'timeout', rawStartTick = 0): void {
    if (this.role !== 'host' || !this.inMatch || this._introStartAnnounced) return;
    this._clearIntroTimer();
    const startTick = Math.max(0, Math.floor(Number(rawStartTick) || 0));
    this._introStartAnnounced = true;
    this._introStartTick = startTick;
    const readyPeers = [...this._introReadyPeers];
    const timedOut = reason === 'timeout';
    this.room.broadcast({
      t: 'intro_start',
      startTick,
      reason,
      readyPeers,
      timedOut,
    });
    this.onIntroStart({
      startTick,
      reason,
      readyPeers,
      timedOut,
    });
    // Orders given during the hold (host and guests) reach the simulation only now, on the agreed tick
    this._flushIntroHeldCommands();
  }

  // =========================================================================
  // In-Game Authoritative RTS Sync: Commands & ~12 Hz Snapshots
  // =========================================================================

  /** Campaign commands are never valid in lobby setup or competitive multiplayer lobby rooms. */
  _campaignCommandBlockReason(cmd: string): 'NOT_IN_MATCH' | 'UNSUPPORTED_COMMAND' | null {
    if (!CAMPAIGN_NET_COMMANDS.has(cmd)) return null;
    if (!this.inMatch) return 'NOT_IN_MATCH';
    if (this.lobbyState !== null) return 'UNSUPPORTED_COMMAND';
    return null;
  }

  /**
   * Send an RTS player command.
   * - Guest: transmits `{ t: 'cmd', cmd, payload }` to Host.
   * - Host / Offline: dispatches directly to `onCommand(0, cmd, payload, localPeerId)`.
   * - Spectator Host (`localTeam < 0`): returns `false` (observers cannot issue commands).
   */
  sendCommand(cmd: NetCommandName | string, payload: Record<string, unknown> = {}): boolean {
    if (this.isSpectatorHost || this.localTeam < 0) return false;
    if (!SUPPORTED_COMMANDS.has(cmd)) {
      this._emitError(new Error(`Unsupported multiplayer command: "${cmd}"`));
      return false;
    }
    if (this._campaignCommandBlockReason(cmd) !== null) {
      return false;
    }

    if (this.role === 'guest') {
      const commandPacket: NetCommand = {
        t: 'cmd',
        cmd: cmd as NetCommandName,
        payload: payload || {},
        seq: ++this._cmdSeq,
      };
      const ok = this.room.sendToHost(commandPacket as unknown as Record<string, unknown>);
      if (ok) this.stats.commandsSent++;
      return ok;
    }

    // Host or Offline local execution
    this.stats.commandsSent++;
    if (this._isIntroHoldActive()) {
      this._holdIntroCommand(this.localTeam, cmd, payload || {}, this.localPeerId);
      return true;
    }
    this.onCommand(this.localTeam, cmd, payload || {}, this.localPeerId);
    return true;
  }

  _recordCommandOutcome(ack: NetCommandAck): void {
    if (ack.seq > 0) {
      this._commandOutcomes.set(ack.seq, { ...ack });
      while (this._commandOutcomes.size > COMMAND_OUTCOME_HISTORY_SIZE) {
        const oldest = this._commandOutcomes.keys().next().value;
        if (oldest === undefined) break;
        this._commandOutcomes.delete(oldest);
      }
    }
    if (ack.requestId && ack.seq > 0) {
      this._commandRequestIndex.set(ack.requestId, ack.seq);
      while (this._commandRequestIndex.size > COMMAND_OUTCOME_HISTORY_SIZE) {
        const oldest = this._commandRequestIndex.keys().next().value;
        if (oldest === undefined) break;
        this._commandRequestIndex.delete(oldest);
      }
    }
  }

  _recordHostRequestOutcome(team: number, requestId: string, ack: NetCommandAck): void {
    const key = `${team}:${requestId}`;
    this._hostRequestOutcomes.set(key, { ...ack, requestId });
    while (this._hostRequestOutcomes.size > COMMAND_OUTCOME_HISTORY_SIZE) {
      const oldest = this._hostRequestOutcomes.keys().next().value;
      if (oldest === undefined) break;
      this._hostRequestOutcomes.delete(oldest);
    }
  }

  /**
   * Look up the latest known outcome of a command by its numeric `commandId` (`seq`) or string `requestId`.
   * Captures late host `cmd_ack` answers that landed after the initial await timeout.
   */
  getCommandStatus(commandIdOrRequestId: number | string): NetCommandAck | null {
    let seq: number | undefined;
    if (typeof commandIdOrRequestId === 'number' && Number.isInteger(commandIdOrRequestId)) {
      seq = commandIdOrRequestId;
    } else if (typeof commandIdOrRequestId === 'string') {
      const clean = normalizeRequestId(commandIdOrRequestId);
      if (clean) seq = this._commandRequestIndex.get(clean);
    }
    if (seq === undefined) return null;
    const found = this._commandOutcomes.get(seq);
    return found ? { ...found } : null;
  }

  /**
   * Send a command and learn what happened to it (#167, #299, #300).
   * - Guest: sends `{ t: 'cmd', ..., seq, ack: true, requestId? }` and resolves with the host's `cmd_ack`, or
   *   `sent` after `timeoutMs` (older hosts never answer), or on `leave()` / host loss. Late host answers are
   *   still recorded for `getCommandStatus(seq | requestId)`.
   * - Host / Offline: runs it through `onCommand` (or the intro hold) and resolves at once.
   * The pending map lives here only: no sim, save, snapshot or replay state is involved.
   */
  sendCommandAwaitAck(
    cmd: NetCommandName | string,
    payload: Record<string, unknown> = {},
    { timeoutMs = COMMAND_ACK_TIMEOUT_MS, requestId }: { timeoutMs?: number; requestId?: string } = {}
  ): Promise<NetCommandAck> {
    const cleanReqId = normalizeRequestId(requestId);
    const campaignBlock = this._campaignCommandBlockReason(cmd);
    if (this.isSpectatorHost || this.localTeam < 0 || !SUPPORTED_COMMANDS.has(cmd) || campaignBlock !== null) {
      return Promise.resolve({
        seq: 0,
        status: 'rejected',
        reason: !SUPPORTED_COMMANDS.has(cmd)
          ? 'UNSUPPORTED_COMMAND'
          : campaignBlock !== null
            ? campaignBlock
            : 'NO_SEAT',
        ...(cleanReqId ? { requestId: cleanReqId } : {}),
      });
    }
    const seq = ++this._cmdSeq;
    if (this.role !== 'guest') {
      if (cleanReqId) {
        const cached = this._hostRequestOutcomes.get(`${this.localTeam}:${cleanReqId}`);
        if (cached) {
          const dup: NetCommandAck = { ...cached, seq, deduplicated: true };
          this._recordCommandOutcome(dup);
          return Promise.resolve(dup);
        }
      }
      this.stats.commandsSent++;
      if (this._isIntroHoldActive()) {
        this._holdIntroCommand(this.localTeam, cmd, payload || {}, this.localPeerId);
        const heldAck: NetCommandAck = { seq, status: 'held', ...(cleanReqId ? { requestId: cleanReqId } : {}) };
        this._recordCommandOutcome(heldAck);
        if (cleanReqId) this._recordHostRequestOutcome(this.localTeam, cleanReqId, heldAck);
        return Promise.resolve(heldAck);
      }
      const rawAck = commandResultToAck(seq, this.onCommand(this.localTeam, cmd, payload || {}, this.localPeerId));
      const finalAck: NetCommandAck = {
        ...(rawAck || { seq, status: 'applied' }),
        ...(cleanReqId ? { requestId: cleanReqId } : {}),
      };
      this._recordCommandOutcome(finalAck);
      if (cleanReqId) this._recordHostRequestOutcome(this.localTeam, cleanReqId, finalAck);
      return Promise.resolve(finalAck);
    }
    if (this._hostLost) {
      const unsent: NetCommandAck = {
        seq,
        status: 'unsent',
        reason: 'DISCONNECTED',
        ...(cleanReqId ? { requestId: cleanReqId } : {}),
      };
      this._recordCommandOutcome(unsent);
      return Promise.resolve(unsent);
    }
    return new Promise<NetCommandAck>((resolve) => {
      const pendingAck: NetCommandAck = {
        seq,
        status: 'sent',
        ...(cleanReqId ? { requestId: cleanReqId } : {}),
      };
      this._recordCommandOutcome(pendingAck);
      const timer = setTimeout(
        () => {
          this._pendingAcks.delete(seq);
          resolve({ ...pendingAck });
        },
        Math.max(1, Number(timeoutMs) || COMMAND_ACK_TIMEOUT_MS)
      );
      (timer as { unref?: () => void }).unref?.();
      // Registered before sending: a fast (or in-memory) host may answer inside sendToHost.
      this._pendingAcks.set(seq, { resolve, timer, requestId: cleanReqId });
      const packet: Record<string, unknown> = { t: 'cmd', cmd, payload: payload || {}, seq, ack: true };
      if (cleanReqId) packet.requestId = cleanReqId;
      if (this.room.sendToHost(packet)) {
        this.stats.commandsSent++;
      } else {
        this._settleAck({
          seq,
          status: 'unsent',
          ...(cleanReqId ? { requestId: cleanReqId } : {}),
        });
      }
    });
  }

  _settleAck(ack: NetCommandAck): void {
    const waiter = this._pendingAcks.get(ack.seq);
    const enriched: NetCommandAck = waiter?.requestId && !ack.requestId ? { ...ack, requestId: waiter.requestId } : ack;
    this._recordCommandOutcome(enriched);
    if (!waiter) return;
    this._pendingAcks.delete(ack.seq);
    clearTimeout(waiter.timer);
    waiter.resolve(enriched);
  }

  private resetHostCommands(): void {
    this._hostRequestOutcomes.clear();
    this.seatTokens.clear();
    this.commandBudgets.clear();
    this._peerLastAckAt.clear();
  }

  private resetCommandSession(): void {
    this._settlePendingAcks();
    this._commandOutcomes.clear();
    this._commandRequestIndex.clear();
    this.resetHostCommands();
  }

  /** Resolve every unanswered command as `sent` (the session is leaving or lost its host). */
  _settlePendingAcks(): void {
    for (const [seq, waiter] of [...this._pendingAcks.entries()]) {
      this._settleAck({ seq, status: 'sent', ...(waiter.requestId ? { requestId: waiter.requestId } : {}) });
    }
  }

  /**
   * Host packs and broadcasts a compact delta/state snapshot (~12 Hz / every 80 ms)
   * using `sim.packNetSnapshot` once and one diff per distinct baseline.
   */
  broadcastSnapshot(
    sim: SimulationLike | null | undefined,
    { force = false, now = Date.now() }: BroadcastSnapshotOptions = {}
  ): boolean {
    if (this.role !== 'host' || !sim) return false;
    if (typeof sim.packNetSnapshot !== 'function') {
      this._emitError(new Error('Simulation is missing packNetSnapshot(lastEventSeq)'));
      return false;
    }
    // The snapshot that carries the end of the match is never throttled: the host's frame loop stops
    // stepping (and broadcasting) at game over, so a skipped one would leave guests in a live match.
    if (!sim.gameOver && this._finalSnapshotSent) {
      this._finalSnapshotSent = false;
    }
    const isFinal = Boolean(sim.gameOver) && !this._finalSnapshotSent;
    if (isFinal) force = true;
    if (!force && now - this._lastSnapshotSentAt < this.snapshotIntervalMs) {
      return false;
    }

    // Skip packing if no guests are connected (unless forced)
    const connectedPeers = this.room.getPeers();
    if (!force && connectedPeers.length === 0) {
      return false;
    }

    // Filter out rejected mid-match peers and (for non-final snapshots) peers whose SCTP send buffer
    // is currently backpressured so heartbeats/commands are never head-of-line blocked.
    const eligiblePeers: NetRoomPeer[] = [];
    for (let i = 0; i < connectedPeers.length; i++) {
      const p = connectedPeers[i];
      const pid = p?.peerId;
      if (!pid || this._rejectedMidMatchPeers.has(pid)) continue;
      if (!isFinal && this.room.isPeerBackpressured?.(pid, SNAPSHOT_BACKPRESSURE_BYTES)) continue;
      eligiblePeers.push(p);
    }
    if (eligiblePeers.length === 0 && !force) {
      this._lastSnapshotSentAt = now;
      return false;
    }

    // Unordered snapshots build only on acknowledged baselines. Guests on the same baseline share one
    // encoding. A guest gets a keyframe until it acknowledges one, and after it refuses a delta. The final
    // snapshot is always a keyframe, because the host stops broadcasting after it and a refused delta
    // would never be repaired.
    const expectedMapgen = sim.map?.mapgenVersion ?? this.mapgenVersion;
    const groups = new Map<string, SnapshotGroup>();
    let minEventSeq = this._lastEventSeq;
    for (let i = 0; i < eligiblePeers.length; i++) {
      const pid = eligiblePeers[i].peerId;
      if (!pid) continue;
      const slot = this._peerToSlot.get(pid);
      const audience =
        slot == null ? (this.room.isObserver?.(pid) ? -1 : 0) : snapshotAudience(sim as unknown as Simulation, slot);
      if (!audience) continue;
      let link = this._snapshotLinks.get(pid);
      if (link && link.audience !== audience) {
        // Never diff, compress or reconstruct against a more privileged view.
        link = {
          ...NEW_SNAPSHOT_LINK,
          audience,
          lostSeq: link.sentSeq,
          ackedEventSeq: link.ackedEventSeq,
          sentEventSeq: link.ackedEventSeq,
        };
        this._snapshotLinks.set(pid, link);
      }
      const unordered = this.room.unorderedSnapshots === true;
      const eventsAfter = (unordered ? link?.ackedEventSeq : link?.sentEventSeq) ?? 0;
      const candidate = (unordered ? link?.ackedSeq : link?.sentSeq) ?? 0;
      let baseSeq = 0;
      if (
        link &&
        !isFinal &&
        link.ackedSeq > 0 &&
        this.viewHistory.get(candidate)?.get(audience)?.mapgenVersion === expectedMapgen
      ) {
        baseSeq = candidate;
      } else if (link && !force) {
        const wait = now - link.keyframeAt;
        // Repeat keyframes wait while the previous bytes sit undrained in the guest's send buffer.
        if (
          link.needsKeyframe
            ? wait < KEYFRAME_REQUEST_SPACING_MS
            : link.keyframeAt > 0 && wait < KEYFRAME_THROTTLE_MS && (this.room.getPeerBufferedAmount?.(pid) ?? 0) > 0
        ) {
          continue;
        }
      }
      if (eventsAfter < minEventSeq) minEventSeq = eventsAfter;
      const key = `${audience}:${baseSeq}:${eventsAfter}`;
      const group = groups.get(key);
      if (group) group.peers.push(pid);
      else groups.set(key, { peers: [pid], baseSeq, eventsAfter, audience });
    }
    if (groups.size === 0 && !force) {
      this._lastSnapshotSentAt = now;
      return false;
    }

    const packFn = sim.packNetSnapshot as (
      lastEventSeq?: number,
      baseline?: NetSnapshot | null,
      previous?: NetSnapshot | null
    ) => NetSnapshot | null;
    // Mode clocks run on in the guest's game, so deltas leave them out until something else changes. A guest
    // that starts from a keyframe needs their current values.
    const allDeltas = [...groups.values()].every((group) => group.baseSeq > 0);
    const previous = allDeltas ? this._hostSnapshotHistory.get(this._snapshotSeq) : null;
    const snap = packFn.call(sim, minEventSeq, null, previous);
    if (!snap) return false;

    const nextSeq = snap.eventSeq ?? snap.lastEventSeq ?? snap.audioEventSeq;
    if (typeof nextSeq === 'number' && nextSeq >= this._lastEventSeq) {
      this._lastEventSeq = nextSeq;
    }

    const netSeq = ++this._snapshotSeq;
    const fullSnap: NetSnapshot = { ...snap, netSeq, serverTime: now };
    this._hostSnapshotHistory.set(netSeq, { ...fullSnap, events: [] });

    let sentCount = 0;
    let statBytes = 0;
    const sendOpts: SendFrameOptions | undefined = isFinal
      ? undefined
      : { maxBufferedBytes: SNAPSHOT_BACKPRESSURE_BYTES, silentOnBackpressure: true };
    const canBroadcastWholeRoom =
      groups.size === 1 &&
      this._rejectedMidMatchPeers.size === 0 &&
      [...groups.values()][0].peers.length === connectedPeers.length;
    const views = new Map<number, NetSnapshot>();
    this.viewHistory.set(netSeq, views);
    for (const group of groups.values()) {
      const baseline = this.viewHistory.get(group.baseSeq)?.get(group.audience);
      const view = views.get(group.audience) ?? projectSnapshot(sim as unknown as Simulation, fullSnap, group.audience);
      views.set(group.audience, view);
      const packet: NetSnapshot = {
        ...(baseline ? diffNetSnapshot(view, baseline) : view),
        netSeq,
        serverTime: now,
        eventsAfter: group.eventsAfter,
        events: this._eventsForGroup(view, group.eventsAfter, now),
      };
      if (fullSnap.world && group.eventsAfter >= fullSnap.world.after) delete packet.world;
      // Recorded before the send: an in-process guest answers from inside it.
      const unsent = new Map<string, SnapshotLink>();
      for (const pid of group.peers) {
        const link = this._snapshotLinks.get(pid) ?? { ...NEW_SNAPSHOT_LINK };
        unsent.set(pid, link);
        this._snapshotLinks.set(pid, {
          ...link,
          audience: group.audience,
          sentSeq: netSeq,
          sentEventSeq: this._lastEventSeq,
          ...(baseline
            ? {}
            : { needsKeyframe: false, keyframeSeq: netSeq, keyframeEventsAfter: group.eventsAfter, keyframeAt: now }),
        });
      }
      const delivery = this.room.sendSnapshotGroup?.(group.peers, packet, sendOpts);
      const deliveredPeers = delivery?.delivered ?? [];
      let groupSent = deliveredPeers.length;
      if (!delivery) {
        // In-process room adapters exchange objects directly. The WebRTC room
        // always handles the group above, including backpressure and failures.
        const message = { t: 'snap', snap: packet };
        if (canBroadcastWholeRoom) {
          groupSent = Number(this.room.broadcast(message, null, sendOpts)) || 0;
          if (groupSent) deliveredPeers.push(...group.peers);
        } else {
          for (const pid of group.peers) {
            if (this.room.send(pid, message, sendOpts) !== false) deliveredPeers.push(pid);
          }
          groupSent = deliveredPeers.length;
        }
      }
      sentCount += groupSent;
      if (baseline) this.stats.deltasSent += groupSent;
      else this.stats.keyframesSent += groupSent;
      for (const pid of group.peers) {
        if (!deliveredPeers.includes(pid)) this._snapshotLinks.set(pid, unsent.get(pid)!);
      }
      if (delivery) statBytes = Math.max(statBytes, delivery.bytes);
    }
    this._broadcastEventMarks.push({ at: now, eventSeq: this._lastEventSeq });
    // Keep the newest snapshot and each guest's baseline: at most one more than there are guests.
    const inUse = new Set([netSeq]);
    for (const link of this._snapshotLinks.values()) inUse.add(link.sentSeq);
    for (const seq of this._hostSnapshotHistory.keys()) {
      if (this.room.unorderedSnapshots ? seq <= netSeq - SNAPSHOT_WINDOW : !inUse.has(seq))
        this._hostSnapshotHistory.delete(seq);
    }

    for (const seq of this.viewHistory.keys()) if (!this._hostSnapshotHistory.has(seq)) this.viewHistory.delete(seq);
    if (isFinal) {
      this._finalSnapshotSent = true;
      const end: NetMatchEndPayload = {
        winner: typeof sim.winner === 'number' ? sim.winner : null,
        victoryReason: typeof sim.victoryReason === 'string' ? sim.victoryReason : null,
        tick: Math.max(0, Math.floor(Number(sim.tick) || 0)),
        ...(typeof sim.winningTeam === 'number' ? { winningTeam: sim.winningTeam } : {}),
        ...(typeof sim.winningAlliance === 'number' ? { winningAlliance: sim.winningAlliance } : {}),
      };
      this.room.broadcast({ t: 'match_end', ...end });
    }
    // Always advance the send clock so a backpressured/failed broadcast obeys `snapshotIntervalMs`
    // instead of spinning at 60-120 Hz every animation frame.
    this._lastSnapshotSentAt = now;
    if (sentCount > 0 || force) {
      this.stats.snapshotsSent++;
      this.stats.lastSnapshotAt = now;
      this.stats.lastSnapshotBytes = statBytes;
    }
    return sentCount > 0;
  }

  /** Host: the newest event that an earlier broadcast at least `ageMs` ago already covered. */
  _eventSeqBefore(now: number, ageMs: number): number {
    const marks = this._broadcastEventMarks;
    for (let i = marks.length - 1; i >= 0; i--) if (now - marks[i].at >= ageMs) return marks[i].eventSeq;
    return 0;
  }

  /**
   * Host: the events a guest still needs after `after`. A guest that kept up gets every one. One that missed
   * a broadcast does not get the effects and sounds of a moment long gone.
   */
  _eventsForGroup(snap: NetSnapshot, after: number, now: number): NonNullable<NetSnapshot['events']> {
    const passing = this._eventSeqBefore(now, PASSING_EVENT_MS);
    const notices = this._eventSeqBefore(now, NOTICE_EVENT_MS);
    const marks = this._broadcastEventMarks;
    while (marks.length > 1 && now - marks[1].at >= NOTICE_EVENT_MS) marks.shift();
    const inWorldState = Boolean(snap.world && after < snap.world.after);
    const events: NonNullable<NetSnapshot['events']> = [];
    for (const ev of snap.events ?? []) {
      const seq = typeof ev?.seq === 'number' ? ev.seq : 0;
      if (seq <= after || (inWorldState && isInNetWorldState(ev))) continue;
      if (seq <= passing) {
        const life = netEventLife(ev);
        if (life === 'passing' || (life === 'notice' && seq <= notices)) continue;
      }
      // Rejoining guests find old ruins in ruins instead of watching them all fall at once.
      events.push(ev.k === 'prop' && seq <= notices ? { ...ev, instant: true } : ev);
    }
    return events;
  }

  /** Guest: ask for a full snapshot, and refuse deltas until it comes. Repeats after a while if it does not. */
  _requestKeyframe(): void {
    const now = Date.now();
    if (this._guestAwaitingKeyframe && now - this._guestKeyframeRequestedAt < KEYFRAME_REREQUEST_MS) return;
    this._guestAwaitingKeyframe = true;
    this._guestKeyframeRequestedAt = now;
    this.room.sendToHost({
      t: 'snap_ack',
      netSeq: this._lastAppliedNetSeq,
      eventSeq: this._guestEventSeq,
      needKeyframe: true,
    });
  }

  // =========================================================================
  // Internal Room Event Routing & Disconnect Resilience
  // =========================================================================

  _bindRoomEvents(): void {
    this.room.onPeerJoined = (peer: NetRoomPeer) => {
      if (this.role === 'host' && peer?.peerId) {
        this._snapshotLinks.delete(peer.peerId);
      } else if (this.role === 'guest') {
        // Guest connected or reconnected to Host: clear any prior host-lost state
        this._hostLost = false;
        this._matchRejected = false;
        // Immediately introduce ourselves to Host with map generator version
        this.room.sendToHost({
          t: 'hello',
          seatToken: this.guestSeat.load(this.roomCode || ''),
          legends: this.localLegends(),
          name: this.callsign,
          mapgenVersion: this.mapgenVersion,
        });
      }
      this._emitStatus();
    };

    this.room.onPeerLeft = (peerId: string, reason?: string) => {
      if (this.role === 'host') {
        this._handleGuestDisconnected(peerId, reason);
      } else if (this.role === 'guest') {
        this._handleHostDisconnected(reason);
      }
      this._emitStatus();
    };

    this.room.onPeerResumed = (peerId: string) => {
      if (this.role !== 'host' || !this.inMatch) return;
      const link = this._snapshotLinks.get(peerId);
      if (link) {
        // Snapshots in flight on the old connection are lost: go on from the last event it acknowledged.
        link.lostSeq = link.sentSeq;
        link.ackedSeq = 0;
        link.sentEventSeq = Math.min(link.sentEventSeq, link.ackedEventSeq);
        link.needsKeyframe = true;
        link.keyframeAt = 0;
      }
      this.onPeerResumedInGame();
    };

    this.room.onMessage = (peerId: string, msg: Record<string, unknown>) => {
      if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
      if (this.role === 'host') {
        this._handleHostIncoming(peerId, msg);
      } else if (this.role === 'guest') {
        this._handleGuestIncoming(peerId, msg);
      }
    };

    this.room.onStatusChange = () => {
      this._emitStatus();
    };

    this.room.onError = (err: unknown) => {
      this._emitError(err);
    };
  }

  _finishReplayImport(ok: boolean, transferId: string): void {
    // A new match started while the import ran: its result belongs to the old match.
    if (transferId !== this._replayRxTransferId) return;
    this._replayImporting = false;
    if (ok) this._replayAccepted = true;
    else this._replayRxTransferId = '';
  }

  _resetMatchEnd(): void {
    this._finalSnapshotSent = false;
    this._matchEndInfo = null;
  }

  /** Guest: the host reported the end of the match with `match_end`, or null. */
  getMatchEndInfo(): NetMatchEndPayload | null {
    return this._matchEndInfo ? { ...this._matchEndInfo } : null;
  }

  /** Guest: the host left or the link dropped; the session keeps its guest role until `leave()`. */
  isHostLost(): boolean {
    return this.role === 'guest' && this._hostLost;
  }

  /** Guest: true while the transport is actively reconnecting to the host. */
  isReconnecting(): boolean {
    return this.role === 'guest' && Boolean(this.room.isReconnecting?.());
  }

  /** Guest: manually initiate a reconnect attempt to the current room (in-lobby or mid-match). */
  reconnect(): boolean {
    if (this.role !== 'guest' || !this.roomCode) return false;
    const started = Boolean(this.room.reconnect?.());
    if (started) {
      this._emitStatus();
    }
    return started;
  }

  _cancelReplayTxJob(peerId: string): void {
    const job = this._replayTxJobs.get(peerId);
    if (!job) return;
    if (job.timer !== null) clearTimeout(job.timer);
    this._replayTxJobs.delete(peerId);
  }

  _pumpReplayTxJob(job: ReplayTxJob): void {
    if (this._replayTxJobs.get(job.peerId) !== job) return;
    job.timer = null;
    if (this.role !== 'host') {
      this._cancelReplayTxJob(job.peerId);
      return;
    }
    while (job.nextIndex < job.total) {
      const buffered = this.room.getPeerBufferedAmount?.(job.peerId) ?? 0;
      if (buffered >= REPLAY_BACKPRESSURE_BYTES) {
        job.timer = setTimeout(() => this._pumpReplayTxJob(job), 40);
        const maybeTimer = job.timer as { unref?: () => void } | null;
        maybeTimer?.unref?.();
        return;
      }
      const index = job.nextIndex;
      const slice = job.b64.slice(index * job.chunkSize, (index + 1) * job.chunkSize);
      const packet: Record<string, unknown> = {
        t: 'replay_chunk',
        transferId: job.transferId,
        index,
        total: job.total,
        data: slice,
      };
      if (index === 0) packet.meta = job.meta;
      const ok = this.room.send(job.peerId, packet, { silentOnBackpressure: true });
      if (ok === false) {
        const stillOpen = this.room.getPeers().some((p) => p.peerId === job.peerId);
        if (!stillOpen) {
          this._cancelReplayTxJob(job.peerId);
          return;
        }
        job.timer = setTimeout(() => this._pumpReplayTxJob(job), 60);
        const maybeTimer = job.timer as { unref?: () => void } | null;
        maybeTimer?.unref?.();
        return;
      }
      job.nextIndex++;
    }
    this._cancelReplayTxJob(job.peerId);
  }

  _resetReplayDelivery(): void {
    for (const peerId of [...this._replayTxJobs.keys()]) {
      this._cancelReplayTxJob(peerId);
    }
    this._matchOver = false;
    this._replayAccepted = false;
    this._replayImporting = false;
    this._replayRxTransferId = '';
    this._replayRxBuffers.clear();
    this._replayRequestedPeers.clear();
    this._replayServedPeers.clear();
  }

  /** Resets post-match delivery & match-end flags when resuming an Endless match (#187). */
  resetReplayDelivery(): void {
    this._resetReplayDelivery();
    this._resetMatchEnd();
  }

  /**
   * The app calls this once the match has ended. From then on a guest accepts one replay
   * transfer and a host answers replay requests (once per peer).
   */
  markMatchOver(): void {
    this._matchOver = true;
  }

  /** Host: peers that asked for the replay this match and have not been sent it yet. */
  pendingReplayRequests(): string[] {
    return [...this._replayRequestedPeers].filter((peerId) => !this._replayServedPeers.has(peerId));
  }

  /**
   * Host sends a compressed `.malfreplay` binary over WebRTC in <=12 KB base64 chunks
   * to all connected guests (or one requesting guest via `targetPeerId`). Returns false, and
   * sends nothing, when the replay needs more chunks than a guest accepts
   * (see `replayFitsGuestTransfer`). Each peer is sent the replay at most once per match.
   */
  sendReplayToGuests(
    bytes: Uint8Array,
    meta: Record<string, unknown> = {},
    targetPeerId: string | null = null
  ): boolean {
    if (this.role !== 'host' || !(bytes instanceof Uint8Array) || bytes.byteLength === 0) return false;
    if (!replayFitsGuestTransfer(bytes.byteLength)) return false;
    const peers = (targetPeerId ? [{ peerId: targetPeerId }] : this.room.getPeers()).filter(
      (p) => p.peerId && !this._replayServedPeers.has(p.peerId)
    );
    if (!peers.length) return false;

    const b64 = encodeBase64(bytes);
    const chunkSize = REPLAY_CHUNK_B64_SIZE;
    const total = Math.max(1, Math.ceil(b64.length / chunkSize));
    const transferId = `${++this._replayTxSeq}`;

    for (const p of peers) {
      this._replayServedPeers.add(p.peerId);
      this._cancelReplayTxJob(p.peerId);
      const job: ReplayTxJob = {
        peerId: p.peerId,
        transferId,
        b64,
        chunkSize,
        total,
        nextIndex: 0,
        meta,
        timer: null,
      };
      this._replayTxJobs.set(p.peerId, job);
      this._pumpReplayTxJob(job);
    }
    return true;
  }

  /**
   * Host: tell a guest its replay request will not be answered, so it stops waiting. The request
   * is forgotten, so the guest may ask again.
   */
  refuseReplayRequest(peerId: string, reason: ReplayRefusalReason): boolean {
    if (this.role !== 'host' || !peerId) return false;
    this._replayRequestedPeers.delete(peerId);
    return this.room.send(peerId, { t: 'replay_unavailable', reason }) !== false;
  }

  /**
   * Host: answer guests' replay requests with `bytes`, or refuse them when nothing can be sent
   * (no replay, too large for a guest, or already sent). Every peer gets a transfer or a refusal.
   */
  answerReplayRequests(peerIds: string[], bytes: Uint8Array | null, meta: Record<string, unknown> = {}): void {
    if (this.role !== 'host') return;
    for (const peerId of peerIds) {
      if (!peerId) continue;
      if (this._replayServedPeers.has(peerId)) this.refuseReplayRequest(peerId, 'already_sent');
      else if (!bytes || bytes.byteLength === 0) this.refuseReplayRequest(peerId, 'unavailable');
      else if (!replayFitsGuestTransfer(bytes.byteLength)) this.refuseReplayRequest(peerId, 'too_large');
      else if (!this.sendReplayToGuests(bytes, meta, peerId)) this.refuseReplayRequest(peerId, 'unavailable');
    }
  }

  /**
   * Guest requests the completed `.malfreplay` binary from the Host, once the match is over and
   * until a replay has been imported. The host sends each guest the replay once per match.
   */
  requestReplayFromHost(): boolean {
    if (this.role !== 'guest' || !this.inMatch || !this._matchOver) return false;
    if (this._replayAccepted || this._replayImporting) return false;
    return this.room.sendToHost({ t: 'request_replay' });
  }

  _handleHostIncoming(peerId: string, msg: Record<string, unknown>): void {
    switch (msg.t) {
      case 'hello':
        this._handleGuestHello(peerId, msg);
        break;
      case 'slot_update':
        this._handleGuestSlotUpdate(peerId, msg);
        break;
      case 'chat':
        this._handleGuestChat(peerId, msg);
        break;
      case 'cmd':
        this._handleGuestCommand(peerId, msg);
        break;
      case 'intro_ready':
        this._handleGuestIntroReady(peerId);
        break;
      case 'snap_ack':
        this._handleGuestSnapAck(peerId, msg);
        break;
      case 'request_replay':
        this._handleReplayRequest(peerId);
        break;
      default:
        break;
    }
  }

  _handleGuestSnapAck(peerId: string, msg: Record<string, unknown>): void {
    if (this.role !== 'host' || !peerId) return;
    const link = this._snapshotLinks.get(peerId);
    const seqOf = (value: unknown): number =>
      typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
    const netSeq = seqOf(msg.netSeq);
    if (msg.needKeyframe) {
      if (!link) return;
      // The guest reports the last snapshot and event it applied, from before the packet it refused.
      const eventSeq = seqOf(msg.eventSeq);
      // A keyframe that covers this gap is probably on its way. If not, the guest asks again.
      if (
        link.keyframeSeq > netSeq &&
        link.keyframeEventsAfter <= eventSeq &&
        this._lastSnapshotSentAt - link.keyframeAt < KEYFRAME_REREQUEST_MS
      ) {
        return;
      }
      // Deltas stop until it acknowledges a keyframe, which re-sends every event it missed.
      link.ackedSeq = 0;
      if (this.room.unorderedSnapshots) link.lostSeq = link.sentSeq;
      link.needsKeyframe = true;
      link.sentEventSeq = Math.min(link.sentEventSeq, eventSeq);
      return;
    }
    if (netSeq > 0) {
      this._peerLastAckAt.set(peerId, Date.now());
      if (!link || netSeq > link.sentSeq) return;
      link.ackedEventSeq = Math.max(link.ackedEventSeq, Math.min(seqOf(msg.eventSeq), this._lastEventSeq));
      // An ack from before a move is sent again after it, and says nothing about the snapshots lost since.
      if (netSeq <= link.lostSeq) return;
      // A delayed ack for a delta must not cancel a pending keyframe.
      if (this.room.unorderedSnapshots && link.needsKeyframe) return;
      link.ackedSeq = Math.max(link.ackedSeq, netSeq);
      link.needsKeyframe = false;
    }
  }

  /**
   * Answer a guest's replay request once per match, only for a peer that holds a slot. A request
   * that arrives before the host's match is over is kept and listed by `pendingReplayRequests`.
   */
  _handleReplayRequest(peerId: string): void {
    if (!this.inMatch || !peerId || peerId === this.localPeerId) return;
    if (!this._peerToSlot.has(peerId)) return;
    if (this._replayServedPeers.has(peerId)) {
      // Sent already this match (the guest could not open it): say so rather than stay silent.
      this.refuseReplayRequest(peerId, 'already_sent');
      return;
    }
    if (this._replayRequestedPeers.has(peerId)) return;
    this._replayRequestedPeers.add(peerId);
    if (this._matchOver) this.onReplayRequest(peerId);
  }

  _handleGuestHello(peerId: string, msg: Record<string, unknown>): void {
    if (!this.lobbyState) return;
    const cleanName = sanitizeName(msg.name, 'Commander');

    if (msg.mapgenVersion !== this.mapgenVersion) {
      const hostErr = versionMismatchError('lobbyPeer', msg.mapgenVersion, this.mapgenVersion);
      this.room.send(peerId, {
        t: 'error',
        code: 'MAPGEN_VERSION_MISMATCH',
        message: versionRefusalMessage('lobbyHost'),
        mapgenVersion: this.mapgenVersion,
      });
      this._emitError(hostErr);
      return;
    }

    if (this.inMatch) {
      // Neither a callsign nor a peer ID authenticates a new transport. Only the
      // private capability from this match authorizes either kind of replacement.
      let reclaimed: DisconnectedMatchSeat | null = null;
      let replacedOldPeerId: string | null = null;
      for (const [slotIndex, token] of this.seatTokens) {
        if (token !== msg.seatToken) continue;
        reclaimed = this._disconnectedMatchSeats.get(slotIndex) ?? null;
        if (!reclaimed) {
          const slot = this.lobbyState.slots[slotIndex];
          if (slot?.type === 'human' && slot.peerId) {
            reclaimed = { slotIndex, name: slot.name, prevPeerId: slot.peerId, disconnectedAt: Date.now() };
            if (slot.peerId !== peerId) replacedOldPeerId = slot.peerId;
          }
        }
        break;
      }
      // A redundant hello on an established channel cannot switch or revoke its seat.
      if (this._peerToSlot.has(peerId) && this._peerToSlot.get(peerId) !== reclaimed?.slotIndex) return;

      if (reclaimed && this._lastMatchStartWire) {
        if (replacedOldPeerId) {
          this._peerToSlot.delete(replacedOldPeerId);
          this._snapshotLinks.delete(replacedOldPeerId);
          this._peerLastAckAt.delete(replacedOldPeerId);
          this.room.disconnectPeer?.(replacedOldPeerId, 'superseded_by_rejoin');
        }
        this._disconnectedMatchSeats.delete(reclaimed.slotIndex);
        this._rejectedMidMatchPeers.delete(peerId);
        const slot = this.lobbyState.slots[reclaimed.slotIndex];
        if (slot) {
          slot.type = 'human';
          slot.peerId = peerId;
          slot.name = reclaimed.name;
          slot.ready = true;
        }
        this._peerToSlot.set(peerId, reclaimed.slotIndex);
        this._snapshotLinks.delete(peerId);

        // Keep cached match_start payload up to date with the reconnected peerId
        const cachedMap = this._lastMatchStartWire.slotPeerMap as Record<string, SlotPeerMapEntry> | undefined;
        if (cachedMap && cachedMap[reclaimed.slotIndex]) {
          cachedMap[reclaimed.slotIndex] = {
            ...cachedMap[reclaimed.slotIndex],
            type: 'human',
            peerId,
            name: reclaimed.name,
          };
        }
        const cachedCfg = this._lastMatchStartWire.matchConfig as ResolvedMatchConfig | undefined;
        if (cachedCfg && Array.isArray(cachedCfg.slots) && cachedCfg.slots[reclaimed.slotIndex]) {
          cachedCfg.slots[reclaimed.slotIndex] = {
            ...cachedCfg.slots[reclaimed.slotIndex],
            type: 'human',
            isHuman: true,
            peerId,
            name: reclaimed.name,
          };
        }

        this.room.send(peerId, {
          ...this._lastMatchStartWire,
          t: 'match_start',
          isReconnect: true,
          assignedSlot: reclaimed.slotIndex,
        });
        if (this._introStartAnnounced) {
          this.room.send(peerId, {
            t: 'intro_start',
            startTick: this._introStartTick ?? 0,
            reason: 'all_ready',
            readyPeers: [...this._introReadyPeers],
            timedOut: false,
          });
        }
        this.onPeerReconnectedInGame(reclaimed.slotIndex, reclaimed.name, peerId);
        this.postSystemChat(`${reclaimed.name} reconnected — reclaimed Slot ${reclaimed.slotIndex + 1}.`, {
          kind: 'peer_reconnected',
          name: reclaimed.name,
          slotIndex: reclaimed.slotIndex,
        });
        return;
      }

      // Unauthorized mid-match joiner: refuse, mark rejected so snapshots never stream to them, and close.
      this._rejectedMidMatchPeers.add(peerId);
      this._snapshotLinks.delete(peerId);
      this.room.send(peerId, {
        t: 'error',
        code: 'SEAT_TOKEN_REQUIRED',
        message: 'This match requires the original seat token.',
      });
      this.room.disconnectPeer?.(peerId, 'match_in_progress');
      return;
    }

    // Check if peer already owns a slot
    if (this._peerToSlot.has(peerId)) {
      const idx = this._peerToSlot.get(peerId)!;
      const existing = this.lobbyState.slots[idx];
      if (existing) {
        existing.name = cleanName;
        this._broadcastLobbyState();
      }
      return;
    }

    // Assign first 'open' slot, else replace first 'ai' slot, else expand if slots.length < 6
    const minIdx = this._minGuestSlotIndex();
    let targetSlot = this.lobbyState.slots.find((s, i) => i >= minIdx && s.type === 'open');
    if (!targetSlot) {
      targetSlot = this.lobbyState.slots.find((s, i) => i >= minIdx && s.type === 'ai');
    }
    if (!targetSlot && this.lobbyState.slots.length < MAX_PLAYERS) {
      const newIdx = this.lobbyState.slots.length;
      targetSlot = makeDefaultSlot(newIdx, { type: 'open' });
      this.lobbyState.slots.push(targetSlot);
    }

    if (!targetSlot) {
      this.room.send(peerId, {
        t: 'error',
        code: 'ROOM_FULL',
        message: 'Lobby is full (max 6 players)',
      });
      return;
    }

    targetSlot.type = 'human';
    targetSlot.peerId = peerId;
    this.guestLegends.set(peerId, cleanLedger(msg.legends));
    targetSlot.name = cleanName;
    targetSlot.ready = false;
    this._peerToSlot.set(peerId, targetSlot.slotIndex);

    this._broadcastLobbyState();
    this.postSystemChat(`${cleanName} joined the lobby (Slot ${targetSlot.slotIndex + 1}).`, {
      kind: 'peer_joined',
      name: cleanName,
      slotIndex: targetSlot.slotIndex,
    });
  }

  _handleGuestSlotUpdate(peerId: string, msg: Record<string, unknown>): void {
    if (!this.lobbyState || this.inMatch) return;
    const slotIndex = this._peerToSlot.get(peerId);
    if (slotIndex == null || slotIndex < this._minGuestSlotIndex()) return;
    const slot = this.lobbyState.slots[slotIndex];
    if (!slot || slot.peerId !== peerId) return;

    if (msg.name !== undefined) {
      const cleanName = sanitizeName(msg.name, slot.name);
      slot.name = cleanName;
      const peer = this.room?.peers?.get?.(peerId);
      if (peer) peer.callsign = cleanName;
    }
    if (msg.faction !== undefined) {
      slot.faction = normalizeFaction(msg.faction, slot.faction);
    }
    if (this.lobbyState.gameMode === 'monolith_siege') {
      if (msg.siegeRole === 'defender' || msg.siegeRole === 'attacker') {
        setMonolithSlotRole(this.lobbyState.slots, slotIndex, msg.siegeRole);
      }
    } else if (msg.allianceTeam !== undefined) {
      slot.allianceTeam = normalizeAllianceTeam(msg.allianceTeam, slot.allianceTeam);
    }
    if (msg.ready !== undefined) {
      slot.ready = Boolean(msg.ready);
    }

    this._broadcastLobbyState();
  }

  _handleGuestChat(peerId: string, msg: Record<string, unknown>): void {
    if (this._rejectedMidMatchPeers.has(peerId)) return;
    if (this.inMatch && !this._peerToSlot.has(peerId)) return;
    const cleanText = sanitizeChatText(msg.text);
    if (!cleanText) return;
    const slotIndex = this._peerToSlot.get(peerId);
    const slot = slotIndex != null ? this.lobbyState?.slots?.[slotIndex] : null;
    const scope: ChatScope = msg.scope === 'ally' ? 'ally' : 'all';

    const stamped = this._stampChat({
      senderPeerId: peerId,
      senderName: slot?.name || 'Commander',
      senderTeam: slotIndex ?? -1,
      allianceTeam: slot?.allianceTeam ?? 0,
      text: cleanText,
      scope,
    });
    this._routeStampedChat(stamped);
  }

  _handleGuestCommand(peerId: string, msg: Record<string, unknown>): void {
    // Only guests that ask (`ack: true`) get an answer; older guests never send the flag.
    const seq = msg.ack === true && Number.isInteger(msg.seq) && (msg.seq as number) > 0 ? (msg.seq as number) : 0;
    const requestId = normalizeRequestId(msg.requestId);
    const sendReject = (reason: string) => {
      if (seq) {
        this.room.send(peerId, {
          t: 'cmd_ack',
          seq,
          status: 'rejected',
          reason,
          ...(requestId ? { requestId } : {}),
        });
      }
    };

    if (!this.inMatch) {
      sendReject('NOT_IN_MATCH');
      return;
    }
    const cmd = msg.cmd;
    if (typeof cmd !== 'string' || !SUPPORTED_COMMANDS.has(cmd)) {
      sendReject('UNSUPPORTED_COMMAND');
      return;
    }
    if (CAMPAIGN_NET_COMMANDS.has(cmd) && this.lobbyState !== null) {
      sendReject('UNSUPPORTED_COMMAND');
      return;
    }

    const slotIndex = this._peerToSlot.get(peerId);
    if (slotIndex == null || slotIndex < this._minGuestSlotIndex()) {
      sendReject('NO_SEAT');
      return;
    }

    if (requestId) {
      const cached = this._hostRequestOutcomes.get(`${slotIndex}:${requestId}`);
      if (cached) {
        if (seq) {
          this.room.send(peerId, { t: 'cmd_ack', ...cached, seq, requestId, deduplicated: true });
        }
        return;
      }
    }

    const budget = this.commandBudgets.get(slotIndex) ?? new CommandBudget();
    this.commandBudgets.set(slotIndex, budget);
    if (!budget.take(cmd)) {
      sendReject('RATE_LIMITED');
      return;
    }
    this.stats.commandsReceived++;
    const rawPayload = msg.payload && typeof msg.payload === 'object' ? (msg.payload as Record<string, unknown>) : {};
    const sanitized = sanitizeGuestCommandPayload(cmd as SupportedNetCommandName, rawPayload);
    if (!sanitized.ok) {
      sendReject(sanitized.reason);
      return;
    }
    const payload = sanitized.payload;
    if (this._isIntroHoldActive()) {
      this._holdIntroCommand(slotIndex, cmd, payload, peerId);
      const heldAck: NetCommandAck = { seq, status: 'held', ...(requestId ? { requestId } : {}) };
      if (requestId) this._recordHostRequestOutcome(slotIndex, requestId, heldAck);
      if (seq) this.room.send(peerId, { t: 'cmd_ack', ...heldAck });
      return;
    }
    const ack = commandResultToAck(seq, this.onCommand(slotIndex, cmd as SupportedNetCommandName, payload, peerId));
    if (ack) {
      const stamped: NetCommandAck = requestId ? { ...ack, requestId } : ack;
      if (requestId) this._recordHostRequestOutcome(slotIndex, requestId, stamped);
      if (seq) this.room.send(peerId, { t: 'cmd_ack', ...stamped });
    }
  }

  _handleGuestIntroReady(peerId: string): void {
    if (!this.inMatch || this.role !== 'host') return;
    if (!this._peerToSlot.has(peerId)) return;
    this._introReadyPeers.add(peerId);
    this._maybeAnnounceIntroStart(this._introPendingStartTick);
  }

  _handleGuestDisconnected(peerId: string, _reason?: string): void {
    this.guestLegends.delete(peerId);
    this._cancelReplayTxJob(peerId);
    this._rejectedMidMatchPeers.delete(peerId);
    this._snapshotLinks.delete(peerId);
    this._peerLastAckAt.delete(peerId);
    const slotIndex = this._peerToSlot.get(peerId);
    this._peerToSlot.delete(peerId);
    if (slotIndex == null || !this.lobbyState) return;

    const slot = this.lobbyState.slots[slotIndex];
    const peerName = slot?.name || 'Commander';

    if (this.inMatch) {
      this._disconnectedMatchSeats.set(slotIndex, {
        slotIndex,
        name: peerName,
        prevPeerId: peerId,
        disconnectedAt: Date.now(),
      });
      if (slot) {
        slot.type = 'ai';
        slot.peerId = null;
        slot.aiDifficulty = 'normal';
        slot.name = `AI (${peerName})`;
      }
      this.postSystemChat(`${peerName} disconnected — AI Commander (Normal) took over Slot ${slotIndex + 1}.`, {
        kind: 'ai_takeover',
        name: peerName,
        slotIndex,
      });
      this.onPeerDisconnectedInGame(slotIndex, peerName, peerId);
      this._introExpectedPeers.delete(peerId);
      this._introReadyPeers.delete(peerId);
      this._maybeAnnounceIntroStart(this._introPendingStartTick);
      return;
    }

    if (slot) {
      slot.type = 'open';
      slot.peerId = null;
      slot.name = 'Open Slot';
      slot.ready = false;
    }
    this._broadcastLobbyState();
    this.postSystemChat(`${peerName} left the lobby.`, {
      kind: 'peer_left',
      name: peerName,
      slotIndex,
    });
  }

  _handleGuestIncoming(_peerId: string, msg: Record<string, unknown>): void {
    switch (msg.t) {
      case 'seat': {
        if (
          this.roomCode &&
          this.roomCode === msg.roomCode &&
          typeof msg.seatToken === 'string' &&
          msg.seatToken.length <= 8192
        ) {
          this.guestSeat.save(this.roomCode, msg.seatToken);
        }
        break;
      }
      case 'lobby_state': {
        if (!msg.state || typeof msg.state !== 'object') return;
        const incomingState = msg.state as LobbyState;
        if (incomingState.mapgenVersion !== this.mapgenVersion) {
          this._refuseHostVersion(incomingState.mapgenVersion);
          return;
        }
        this._hostLost = false;
        this._matchRejected = false;
        this.lobbyState = cloneJson(incomingState);
        this.lobbyState.gameMode = normalizeGameModeId(this.lobbyState.gameMode);
        this.lobbyState.siegeConfig =
          this.lobbyState.gameMode === 'siege_protocol' ? normalizeSiegeConfig(this.lobbyState.siegeConfig) : null;
        this.lobbyState.monolithSiegeConfig =
          this.lobbyState.gameMode === 'monolith_siege'
            ? normalizeMonolithSiegeConfig(this.lobbyState.monolithSiegeConfig)
            : null;
        if (this.lobbyState.gameMode === 'monolith_siege' && Array.isArray(this.lobbyState.slots)) {
          normalizeMonolithSlotRoles(this.lobbyState.slots);
        }
        this.lobbyState.superweaponConfig =
          this.lobbyState.gameMode === 'superweapon_race'
            ? normalizeSuperweaponRaceConfig(this.lobbyState.superweaponConfig)
            : null;
        this.lobbyState.nomadicConfig =
          this.lobbyState.gameMode === 'nomadic_mcv' ? normalizeNomadicConfig(this.lobbyState.nomadicConfig) : null;
        this.lobbyState.gauntletConfig =
          this.lobbyState.gameMode === 'tactical_gauntlet'
            ? normalizeGauntletConfig(this.lobbyState.gauntletConfig)
            : null;
        this._peerToSlot.clear();
        let mySlot = -1;
        for (const s of this.lobbyState.slots || []) {
          if (s.type === 'human' && s.peerId) {
            this._peerToSlot.set(s.peerId, s.slotIndex);
            if (s.peerId === this.localPeerId) {
              mySlot = s.slotIndex;
            }
          }
        }
        this.localTeam = mySlot;
        this._matchRejected = false;
        this.onLobbyState(this.getLobbyState());
        break;
      }

      case 'chat': {
        if (!msg.msg || typeof msg.msg !== 'object') return;
        const rawChat = msg.msg as NetChatMessage;
        const cleanEvent = sanitizeSystemChatEvent(rawChat.systemEvent);
        const chatMsg: NetChatMessage = cleanEvent ? { ...rawChat, systemEvent: cleanEvent } : { ...rawChat };
        if (!cleanEvent && 'systemEvent' in chatMsg) delete chatMsg.systemEvent;
        this._recordChat(chatMsg);
        this.onChat(chatMsg);
        break;
      }

      case 'match_start': {
        const incomingCfg = msg.matchConfig as ResolvedMatchConfig | undefined;
        const hostVer = msg.mapgenVersion !== undefined ? msg.mapgenVersion : incomingCfg?.mapgenVersion;
        if (hostVer !== this.mapgenVersion) {
          this._refuseHostVersion(hostVer);
          return;
        }
        if (incomingCfg && typeof incomingCfg === 'object') {
          incomingCfg.gameMode = normalizeGameModeId(incomingCfg.gameMode);
          incomingCfg.siegeConfig =
            incomingCfg.gameMode === 'siege_protocol' ? normalizeSiegeConfig(incomingCfg.siegeConfig) : null;
          incomingCfg.monolithSiegeConfig =
            incomingCfg.gameMode === 'monolith_siege'
              ? normalizeMonolithSiegeConfig(incomingCfg.monolithSiegeConfig)
              : null;
          incomingCfg.superweaponConfig =
            incomingCfg.gameMode === 'superweapon_race'
              ? normalizeSuperweaponRaceConfig(incomingCfg.superweaponConfig)
              : null;
          incomingCfg.nomadicConfig =
            incomingCfg.gameMode === 'nomadic_mcv' ? normalizeNomadicConfig(incomingCfg.nomadicConfig) : null;
          incomingCfg.gauntletConfig =
            incomingCfg.gameMode === 'tactical_gauntlet' ? normalizeGauntletConfig(incomingCfg.gauntletConfig) : null;
        }
        const slotPeerMap = (msg.slotPeerMap || {}) as Record<string, SlotPeerMapEntry>;
        const isReconnect = Boolean(msg.isReconnect);
        this._peerToSlot.clear();
        let myTeam =
          typeof msg.assignedSlot === 'number' && Number.isInteger(msg.assignedSlot) && msg.assignedSlot >= 0
            ? msg.assignedSlot
            : this.localTeam;
        for (const key of Object.keys(slotPeerMap)) {
          const entry = slotPeerMap[key];
          if (entry && entry.peerId) {
            const idx = Number(entry.slotIndex ?? key);
            this._peerToSlot.set(entry.peerId, idx);
            if (entry.peerId === this.localPeerId) {
              myTeam = idx;
            }
          }
        }
        this.localTeam = myTeam >= 0 ? myTeam : 1;
        this.inMatch = true;
        this._hostLost = false;
        this._matchRejected = false;
        this.room.setInMatch?.(true);
        // Reconstruct lobbyState when joining directly into a running match (e.g. after a reload)
        // so roster/host metadata stays populated instead of null (#300).
        if (!this.lobbyState && incomingCfg && Array.isArray(incomingCfg.slots)) {
          this.lobbyState = {
            mapgenVersion: this.mapgenVersion,
            roomCode: typeof msg.roomCode === 'string' && msg.roomCode ? msg.roomCode : this.roomCode,
            mapId: incomingCfg.mapId || incomingCfg.map || 'rustbasin',
            procedural: makeDefaultProcedural((incomingCfg.procedural || {}) as unknown as Record<string, unknown>),
            mutators: makeDefaultMutators((incomingCfg.mutators || {}) as unknown as Record<string, unknown>),
            startingCredits: Number(incomingCfg.startingCredits) || 3000,
            gameMode: normalizeGameModeId(incomingCfg.gameMode),
            siegeConfig: incomingCfg.siegeConfig ?? null,
            monolithSiegeConfig: incomingCfg.monolithSiegeConfig ?? null,
            superweaponConfig: incomingCfg.superweaponConfig ?? null,
            nomadicConfig: incomingCfg.nomadicConfig ?? null,
            gauntletConfig: incomingCfg.gauntletConfig ?? null,
            isSpectatorHost: Boolean(msg.isSpectatorHost),
            allowAgents: incomingCfg.allowAgents === true,
            hostName: incomingCfg.slots[0]?.name || 'Host',
            slots: incomingCfg.slots.map((s, idx) => ({
              slotIndex: s.slotIndex ?? idx,
              type: s.type === 'human' ? 'human' : 'ai',
              peerId: s.peerId ?? null,
              name: s.name || `Player ${idx + 1}`,
              faction: s.faction || DEFAULT_SLOT_FACTIONS[idx % DEFAULT_SLOT_FACTIONS.length],
              allianceTeam: s.allianceTeam ?? idx + 1,
              ...(s.siegeRole ? { siegeRole: s.siegeRole } : {}),
              aiDifficulty: s.aiDifficulty || s.difficulty || 'normal',
              ready: true,
              colorIndex: s.colorIndex ?? idx,
            })),
          };
        }
        this._resetReplayDelivery();
        this._resetMatchEnd();
        this._lastAppliedNetSeq = 0;
        this._resetSnapshotSyncState();
        this._resetIntroSync();
        if (!isReconnect) {
          this._beginGuestIntroSync();
        } else {
          this._introStartAnnounced = true;
        }

        const payload: NetMatchStartPayload = {
          mapgenVersion: this.mapgenVersion,
          roomCode: typeof msg.roomCode === 'string' && msg.roomCode ? msg.roomCode : this.roomCode,
          matchConfig: msg.matchConfig as ResolvedMatchConfig,
          mapSeed: Number(msg.mapSeed),
          slotPeerMap: slotPeerMap as unknown as Record<number, SlotPeerMapEntry>,
          localTeam: this.localTeam,
          isSpectatorHost: Boolean(msg.isSpectatorHost),
          ...(isReconnect ? { isReconnect: true } : {}),
          role: 'guest',
        };
        this._emitStatus();
        this.onMatchStart(payload);
        break;
      }

      case 'intro_start': {
        if (!this.inMatch || this._introStartAnnounced) return;
        const startTick = Math.max(0, Math.floor(Number(msg.startTick) || 0));
        const reason: 'all_ready' | 'timeout' = msg.reason === 'timeout' ? 'timeout' : 'all_ready';
        const timedOut = Boolean(msg.timedOut ?? reason === 'timeout');
        const readyPeers = Array.isArray(msg.readyPeers) ? msg.readyPeers.map(String) : [];
        this._clearIntroTimer();
        this._introStartAnnounced = true;
        this._introStartTick = startTick;
        this.onIntroStart({
          startTick,
          reason,
          readyPeers,
          timedOut,
        });
        break;
      }

      case 'replay_chunk': {
        const transferId = typeof msg.transferId === 'string' ? msg.transferId : String(msg.transferId ?? '');
        const index = Math.floor(Number(msg.index));
        const total = Math.floor(Number(msg.total));
        const data = typeof msg.data === 'string' ? msg.data : '';
        // One replay per match, and only once the match is over: anything else is dropped.
        if (!this._matchOver || this._replayAccepted || this._replayImporting) return;
        if (this._replayRxTransferId && transferId !== this._replayRxTransferId) return;
        if (
          !data ||
          data.length > REPLAY_CHUNK_B64_SIZE ||
          !transferId ||
          !Number.isFinite(index) ||
          !Number.isFinite(total) ||
          total < 1 ||
          total > MAX_REPLAY_TRANSFER_CHUNKS ||
          index < 0 ||
          index >= total
        ) {
          return;
        }
        let buf = this._replayRxBuffers.get(transferId);
        if (!buf) {
          this._replayRxBuffers.clear();
          this._replayRxTransferId = transferId;
          buf = { total, parts: new Array<string | undefined>(total), received: 0, meta: {} };
          this._replayRxBuffers.set(transferId, buf);
        }
        if (buf.total !== total) return;
        if (msg.meta && typeof msg.meta === 'object') {
          buf.meta = msg.meta as Record<string, unknown>;
        }
        if (buf.parts[index] === undefined) {
          buf.parts[index] = data;
          buf.received++;
        }
        if (buf.received === buf.total) {
          this._replayRxBuffers.delete(transferId);
          let bytes: Uint8Array;
          try {
            bytes = decodeBase64(buf.parts.join(''));
          } catch (err) {
            // A corrupt transfer is dropped and does not count as the match's replay; the host does
            // not send it again this match.
            this._replayRxTransferId = '';
            this._emitError(err);
            return;
          }
          // The replay counts only once it is imported; a failed import lets the guest ask again.
          let result: unknown;
          try {
            result = this.onReplayReceived(bytes, buf.meta);
          } catch (err) {
            this._emitError(err);
            this._finishReplayImport(false, transferId);
            return;
          }
          if (result && typeof (result as Promise<unknown>).then === 'function') {
            this._replayImporting = true;
            (result as Promise<unknown>).then(
              (ok) => this._finishReplayImport(ok !== false, transferId),
              (err: unknown) => {
                this._emitError(err);
                this._finishReplayImport(false, transferId);
              }
            );
          } else {
            this._finishReplayImport(result !== false, transferId);
          }
        }
        break;
      }

      case 'replay_unavailable': {
        if (!this._matchOver || this._replayAccepted) return;
        const reason =
          typeof msg.reason === 'string' && REPLAY_REFUSAL_REASONS.has(msg.reason) ? msg.reason : 'unavailable';
        this.onReplayUnavailable(reason as ReplayRefusalReason);
        break;
      }

      case 'snap': {
        // Ignore snapshots if this guest was refused mid-match or holds no seat outside a match
        // (prevents ghost-guest state updates when a mid-match join was rejected).
        if (this._matchRejected || (!this.inMatch && this.localTeam < 0)) return;
        const snap = msg.snap as NetSnapshot | null | undefined;
        // The transport could not read this one, and may be unable to read those that build on it.
        if (snap === null) this._requestKeyframe();
        if (!snap || typeof snap !== 'object') return;
        if (snap.mapgenVersion !== this.mapgenVersion) {
          // Unreachable after the hello / lobby / match-start checks; if it is ever hit, report
          // once and disconnect instead of erroring on every snapshot.
          this._refuseHostVersion(snap.mapgenVersion);
          return;
        }
        const netSeq = typeof snap.netSeq === 'number' && Number.isFinite(snap.netSeq) ? snap.netSeq : null;
        if (netSeq !== null && netSeq <= this._lastAppliedNetSeq) {
          return; // Ignore stale out-of-order snapshot
        }

        let resolvedSnap: NetSnapshot = snap;
        const deltaSnap = snap as NetDeltaSnapshot;
        const baseSnap = deltaSnap.delta ? this._guestFullSnapshots.get(Number(deltaSnap.baseNetSeq)) : undefined;
        // The packet resumes after an event this guest never got, and brings no state to make up for it.
        // Nothing follows the final snapshot, so that one is taken as it is.
        const missedEvents = !snap.world && !snap.gameOver && Number(snap.eventsAfter) > this._guestEventSeq;
        // After one refused delta every delta is refused until the keyframe: applying a later one would skip
        // the refused snapshot's events.
        if (
          missedEvents ||
          (deltaSnap.delta &&
            (this._guestAwaitingKeyframe || !baseSnap || baseSnap.mapgenVersion !== snap.mapgenVersion))
        ) {
          this._requestKeyframe();
          return;
        }
        if (baseSnap) resolvedSnap = reconstructFullNetSnapshot(baseSnap, deltaSnap);
        else this._guestAwaitingKeyframe = false;
        if (typeof resolvedSnap.eventSeq === 'number' && resolvedSnap.eventSeq > this._guestEventSeq) {
          this._guestEventSeq = resolvedSnap.eventSeq;
        }

        if (netSeq !== null) {
          this._lastAppliedNetSeq = netSeq;
          this._guestFullSnapshots.set(netSeq, resolvedSnap);
          if (this._guestFullSnapshots.size > SNAPSHOT_HISTORY_SIZE) {
            const oldestKey = this._guestFullSnapshots.keys().next().value;
            if (oldestKey !== undefined) this._guestFullSnapshots.delete(oldestKey);
          }
          this.room.sendToHost({ t: 'snap_ack', netSeq, eventSeq: this._guestEventSeq });
        }

        const nowMs = Date.now();
        if (!resolvedSnap.gameOver && this._matchEndInfo) {
          this._matchEndInfo = null;
        }
        this.stats.snapshotsReceived++;
        this.stats.lastSnapshotAt = nowMs;
        this._pushSnapshotToBuffer(resolvedSnap, nowMs);
        // The host broadcasts only once its simulation runs, so a snapshot means the start already happened
        if (!this._introStartAnnounced) this._releaseGuestIntroHold('host_snapshot', resolvedSnap.tick);
        this.onSnapshot(resolvedSnap);
        break;
      }

      case 'cmd_ack': {
        const seq = Number(msg.seq);
        if (!Number.isInteger(seq) || seq <= 0) return;
        const status =
          msg.status === 'applied' || msg.status === 'rejected' || msg.status === 'held' ? msg.status : null;
        if (!status) return;
        const ack: NetCommandAck = { seq, status };
        const reqId = normalizeRequestId(msg.requestId);
        if (reqId) ack.requestId = reqId;
        if (typeof msg.reason === 'string') ack.reason = msg.reason.slice(0, 40);
        if (Number.isFinite(msg.have)) ack.have = Number(msg.have);
        if (Number.isFinite(msg.need)) ack.need = Number(msg.need);
        if (Array.isArray(msg.missing)) ack.missing = msg.missing.slice(0, 8).map((m) => String(m).slice(0, 40));
        if (msg.deduplicated === true) ack.deduplicated = true;
        // Always record the outcome (even if the await timed out earlier) so `getCommandStatus` sees it.
        if (this._pendingAcks.has(seq)) {
          this._settleAck(ack);
        } else if (this._commandOutcomes.has(seq) || (reqId && this._commandRequestIndex.has(reqId))) {
          const prev = this._commandOutcomes.get(seq);
          this._recordCommandOutcome(prev?.requestId && !ack.requestId ? { ...ack, requestId: prev.requestId } : ack);
        }
        break;
      }

      case 'match_end': {
        if (!this.inMatch || this._matchEndInfo) return;
        const winner = Number(msg.winner);
        const info: NetMatchEndPayload = {
          winner: msg.winner != null && Number.isInteger(winner) ? winner : null,
          victoryReason: typeof msg.victoryReason === 'string' ? msg.victoryReason.slice(0, 64) : null,
          tick: Math.max(0, Math.floor(Number(msg.tick) || 0)),
        };
        if (typeof msg.winningTeam === 'number' && Number.isInteger(msg.winningTeam)) {
          info.winningTeam = msg.winningTeam;
        }
        if (typeof msg.winningAlliance === 'number' && Number.isInteger(msg.winningAlliance)) {
          info.winningAlliance = msg.winningAlliance;
        }
        this._matchEndInfo = info;
        this.onMatchEnd({ ...info });
        break;
      }

      case 'kicked': {
        const kickCode = normalizeNetKickCode(msg.code);
        const reason = typeof msg.reason === 'string' && msg.reason ? msg.reason : 'Removed from lobby';
        this.lastKickCode = kickCode;
        const err = new Error(reason) as Error & { code?: NetKickCode };
        err.code = kickCode;
        this._emitError(err);
        this._handleHostDisconnected(reason, kickCode);
        break;
      }

      case 'error': {
        const errMsg =
          (typeof msg.message === 'string' && msg.message) ||
          (typeof msg.code === 'string' && msg.code) ||
          'Multiplayer room error';
        if (msg.code === 'MAPGEN_VERSION_MISMATCH') {
          this._refuseHostVersion(msg.mapgenVersion);
          break;
        }
        if (msg.code === 'MATCH_IN_PROGRESS' || msg.code === 'SEAT_TOKEN_REQUIRED') {
          this._matchRejected = true;
        }
        this._emitError(new Error(errMsg));
        break;
      }

      default:
        break;
    }
  }

  /**
   * Refuse a host running another map generator version: one plain report, then leave the room.
   * Leaving sets the role to offline, so later messages from that host are no longer handled.
   */
  _refuseHostVersion(hostVersion: unknown): void {
    if (this.role !== 'guest') return;
    const err = versionMismatchError('lobbyHost', hostVersion, this.mapgenVersion);
    this._emitError(err);
    this._handleHostDisconnected(err.message);
    this.leave();
  }

  _handleHostDisconnected(reason?: string, code?: NetKickCode): void {
    if (this.role !== 'guest') return;
    this._hostLost = true;
    this.resetCommandSession();
    const msg = reason || 'Host disconnected';
    this.postSystemChat(`Connection lost: ${msg}`);
    this.onHostDisconnected(msg, code);
  }

  _emitStatus(): void {
    safeEmitStatus(this.onStatusChange, this.getStatus());
  }

  _emitError(err: unknown): void {
    safeEmitError(this.onError, err);
  }
}
