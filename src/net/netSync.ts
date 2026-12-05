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

import {
  P2PRoom,
  generateRoomCode,
  normalizeRoomCode,
  isValidRoomCode,
  deriveInfoHash,
  encodeManualToken,
  decodeManualToken,
  hasSnapSdpAttribute,
  inspectSnapNegotiation,
} from './p2p.js';
import {
  MAPGEN_VERSION,
  type FactionId,
  type FactionSelectionId,
  type NetCommand,
  type NetCommandName,
  type NetSnapshot,
  type SimulationLike,
} from '../game/types.js';
import { resolveMapSeed } from '../game/map/constants.js';
import { MATCH_INTRO_DURATION_SEC } from '../engine/introTimeline.js';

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
export const MAX_PLAYERS = 6;
export const MAX_CHAT_HISTORY = 100;
/** The intro length is the agreed-start timeout (#108): a peer that never reports ready does not block the start. */
export const INTRO_SYNC_TIMEOUT_MS = MATCH_INTRO_DURATION_SEC * 1000;
/** A guest whose `intro_start` never arrives leaves the hold this long after the host's own timeout would fire. */
export const INTRO_GUEST_RELEASE_GRACE_MS = 2_000;
/** Most commands held for the agreed start; older ones are dropped beyond this. */
export const INTRO_HELD_COMMAND_CAP = 256;

export const SUPPORTED_COMMAND_LIST: readonly NetCommandName[] = Object.freeze([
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
  'setStance',
  'packYard',
  'deployMcv',
  'upgradeYard',
  'cancelYardUpgrade',
  'launchpadAction',
  'salvage',
  'surrender',
  'pickupRelic',
  'dropRelic',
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
] as const);

export const SUPPORTED_COMMANDS: Set<string> = new Set(SUPPORTED_COMMAND_LIST);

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
  relics: boolean;
  relicVictory: boolean;
  caches: 'off' | 'standard' | 'chaos';
  disasters: 'off' | 'rare' | 'standard' | 'chaos';
  bridges: boolean;
  sacredVictory: boolean;
  sceneRules: boolean;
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
  aiDifficulty: AiDifficulty;
  ready: boolean;
  colorIndex: number;
}

export interface LobbyState {
  mapgenVersion: number;
  roomCode: string;
  mapId: string;
  procedural: LobbyProceduralConfig;
  mutators: LobbyMutators;
  startingCredits: number;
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
  aiDifficulty?: string;
  difficulty?: string;
  ready?: boolean;
  colorIndex?: number;
}

export interface LobbyInitInput {
  mapId?: string;
  map?: string;
  procedural?: Partial<LobbyProceduralConfig> & Record<string, unknown>;
  mutators?: Partial<LobbyMutators> & Record<string, unknown>;
  startingCredits?: number;
  playerCount?: number;
  slots?: LobbySlotInput[];
}

export interface LobbyConfigPatch {
  mapId?: string;
  procedural?: Partial<LobbyProceduralConfig> & Record<string, unknown>;
  startingCredits?: number;
  mutators?: Partial<LobbyMutators> & Record<string, unknown>;
  playerCount?: number;
}

export interface HostSlotPatch {
  type?: string;
  faction?: string;
  allianceTeam?: number;
  aiDifficulty?: string;
  difficulty?: string;
  ready?: boolean;
  name?: string;
}

export interface MySlotPatch {
  faction?: string;
  allianceTeam?: number;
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
}

export interface NetSessionStatus {
  role: NetRole;
  roomCode: string;
  localPeerId: string;
  localTeam: number;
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
  colorIndex: number;
}

export interface SlotPeerMapEntry {
  slotIndex: number;
  type: 'human' | 'ai';
  peerId: string | null;
  name: string;
  faction: FactionId;
  allianceTeam: number;
  aiDifficulty: AiDifficulty;
}

export interface MatchConfigInput {
  mapId?: string;
  map?: string;
  seed?: number;
  startingCredits?: number;
  procedural?: Partial<LobbyProceduralConfig> & Record<string, unknown>;
  mutators?: Partial<LobbyMutators> & Record<string, unknown>;
  [key: string]: unknown;
}

export interface ResolvedMatchConfig {
  mapgenVersion?: number;
  mapId: string;
  map: string;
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
  localPeerId?: string;
  roomCode?: string;
  peers?: Map<string, NetRoomPeer>;
  hostRoom?: (callsign: string, roomOpts?: Record<string, unknown>) => Promise<{ roomCode: string; peerId: string }>;
  joinRoom?: (
    roomCode: string,
    callsign: string,
    roomOpts?: Record<string, unknown>
  ) => Promise<{ roomCode: string; peerId: string }>;
  createManualInviteToken?: (opts?: Record<string, unknown>) => Promise<string>;
  acceptManualOfferToken?: (offerToken: string, opts?: Record<string, unknown>) => Promise<string>;
  completeManualAnswerToken?: (answerToken: string) => Promise<unknown>;
  send: (peerId: string, msg: Record<string, unknown>) => unknown;
  broadcast: (msg: Record<string, unknown>, excludePeerId?: string | null) => number | void;
  sendToHost: (msg: Record<string, unknown>) => boolean;
  getPeers: () => NetRoomPeer[];
  getRttMs: (peerId?: string | null) => number | null;
  getStatus?: () => Record<string, unknown>;
  close?: () => void;
  onPeerJoined?: ((peer: NetRoomPeer) => void) | null;
  onPeerLeft?: ((peerId: string, reason?: string) => void) | null;
  onMessage?: ((peerId: string, msg: Record<string, unknown>) => void) | null;
  onStatusChange?: (() => void) | null;
  onError?: ((err: unknown) => void) | null;
}

export interface NetSessionOptions {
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
  onCommand?: (team: number, cmd: NetCommandName | string, payload: Record<string, unknown>, peerId: string) => void;
  onSnapshot?: (snap: NetSnapshot) => void;
  onPeerDisconnectedInGame?: (slotIndex: number, peerName: string, peerId: string) => void;
  onHostDisconnected?: (reason: string) => void;
  onStatusChange?: (status: NetSessionStatus) => void;
  onError?: (err: Error) => void;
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
}

function sanitizeName(raw: unknown, fallback = 'Commander'): string {
  const s = String(raw ?? '')
    .trim()
    .slice(0, 20);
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
    relics: src.relics !== undefined ? Boolean(src.relics) : true,
    relicVictory: src.relicVictory !== undefined ? Boolean(src.relicVictory) : true,
    caches,
    disasters,
    bridges: src.bridges !== undefined ? Boolean(src.bridges) : true,
    sacredVictory: src.sacredVictory !== undefined ? Boolean(src.sacredVictory) : true,
    sceneRules: src.sceneRules !== undefined ? Boolean(src.sceneRules) : true,
  };
}

function makeDefaultProcedural(patch: Record<string, unknown> = {}): LobbyProceduralConfig {
  return {
    enabled: Boolean(patch.enabled ?? false),
    players: [2, 3, 4, 6].includes(Number(patch.players)) ? Number(patch.players) : 2,
    theme: String(patch.theme || 'megacity'),
    resources: String(patch.resources || 'standard'),
    urbanDensity: String(patch.urbanDensity || 'standard'),
    waterLevel: String(patch.waterLevel || 'rivers'),
    seed: Number.isFinite(Number(patch.seed)) && Number(patch.seed) > 0 ? Math.floor(Number(patch.seed)) : 1337,
  };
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
  return {
    slotIndex,
    type,
    peerId: type === 'human' ? overrides.peerId || null : null,
    name: sanitizeName(overrides.name, defaultName),
    faction: normalizeFaction(overrides.faction, DEFAULT_SLOT_FACTIONS[slotIndex % DEFAULT_SLOT_FACTIONS.length]),
    allianceTeam: normalizeAllianceTeam(overrides.allianceTeam, slotIndex + 1),
    aiDifficulty: normalizeDifficulty(overrides.aiDifficulty ?? overrides.difficulty, 'normal'),
    ready: type === 'human' ? Boolean(overrides.ready ?? slotIndex === 0) : true,
    colorIndex: Number.isInteger(overrides.colorIndex) ? (overrides.colorIndex as number) : slotIndex,
  };
}

export class NetSession {
  mapgenVersion: number;
  snapshotIntervalMs: number;
  introTimeoutMs: number;
  onLobbyState: (state: LobbyState | null) => void;
  onChat: (msg: NetChatMessage) => void;
  onMatchStart: (payload: NetMatchStartPayload) => void;
  onIntroStart: (payload: NetIntroStartPayload) => void;
  onCommand: (team: number, cmd: NetCommandName | string, payload: Record<string, unknown>, peerId: string) => void;
  onSnapshot: (snap: NetSnapshot) => void;
  onPeerDisconnectedInGame: (slotIndex: number, peerName: string, peerId: string) => void;
  onHostDisconnected: (reason: string) => void;
  onStatusChange: (status: NetSessionStatus) => void;
  onError: (err: Error) => void;

  room: NetRoomLike;
  role: NetRole;
  localPeerId: string;
  localTeam: number;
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
  _introExpectedPeers: Set<string>;
  _introReadyPeers: Set<string>;
  _introStartAnnounced: boolean;
  _introStartTick: number | null;
  _introLocalReady: boolean;
  _introPendingStartTick: number;
  _introTimer: ReturnType<typeof setTimeout> | null;
  _introHeldCommands: Array<{ team: number; cmd: string; payload: Record<string, unknown>; peerId: string }>;
  stats: NetSessionStats;

  constructor(opts: NetSessionOptions = {}) {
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
    this.onPeerDisconnectedInGame = opts.onPeerDisconnectedInGame || (() => {});
    this.onHostDisconnected = opts.onHostDisconnected || (() => {});
    this.onStatusChange = opts.onStatusChange || (() => {});
    this.onError = opts.onError || (() => {});

    // Transport layer (allow injected mock room for tests)
    this.room = opts.room || (new P2PRoom(opts.roomOpts || {}) as unknown as NetRoomLike);
    this._bindRoomEvents();

    // Session identity & state
    this.role = 'offline'; // 'offline' | 'host' | 'guest'
    this.localPeerId = this.room.localPeerId || '';
    this.localTeam = 0; // 0 for host/offline, 1..5 for assigned guest, -1 while unassigned guest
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
    this._introExpectedPeers = new Set();
    this._introReadyPeers = new Set();
    this._introStartAnnounced = false;
    this._introStartTick = null;
    this._introLocalReady = false;
    this._introPendingStartTick = 0;
    this._introTimer = null;
    this._introHeldCommands = [];
    this.stats = {
      snapshotsSent: 0,
      snapshotsReceived: 0,
      commandsSent: 0,
      commandsReceived: 0,
      lastSnapshotBytes: 0,
      lastSnapshotAt: 0,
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

    return {
      ...base,
      role: this.role,
      roomCode: this.roomCode,
      localPeerId: this.localPeerId,
      localTeam: this.localTeam,
      inMatch: this.inMatch,
      snapNegotiated,
      dataChannelOpenMs,
      connectionPhase,
      stats: { ...this.stats },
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
    this.localTeam = 0;
    this.inMatch = false;

    const info = await this.room.hostRoom!(this.callsign, roomOpts);
    this.roomCode = info.roomCode;
    this.localPeerId = info.peerId;
    this._peerToSlot.clear();
    this._peerToSlot.set(this.localPeerId, 0);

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
    this.lobbyState = null;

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
    this.roomCode = '';
    this.inMatch = false;
    this.lobbyState = null;
    this.chatHistory = [];
    this._peerToSlot.clear();
    this._lastEventSeq = 0;
    this._lastSnapshotSentAt = 0;
    this._snapshotSeq = 0;
    this._lastAppliedNetSeq = 0;
    this.stats = {
      snapshotsSent: 0,
      snapshotsReceived: 0,
      commandsSent: 0,
      commandsReceived: 0,
      lastSnapshotBytes: 0,
      lastSnapshotAt: 0,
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
    const desiredCount = Math.max(
      2,
      Math.min(
        MAX_PLAYERS,
        Number(initial.playerCount) ||
          (Array.isArray(initial.slots) && initial.slots.length >= 2 ? initial.slots.length : procedural.players || 2)
      )
    );

    const slots: LobbySlot[] = [];
    for (let i = 0; i < desiredCount; i++) {
      const src: LobbySlotInput = Array.isArray(initial.slots) ? initial.slots[i] || {} : {};
      if (i === 0) {
        slots.push(
          makeDefaultSlot(0, {
            ...src,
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
            : i === 1
              ? 'open'
              : src.isHuman
                ? 'open'
                : 'ai';
        slots.push(
          makeDefaultSlot(i, {
            ...src,
            type: defaultType,
            peerId: null,
          })
        );
      }
    }

    return {
      mapgenVersion: this.mapgenVersion,
      roomCode: this.roomCode,
      mapId,
      procedural,
      mutators: makeDefaultMutators(initial.mutators),
      startingCredits: Number(initial.startingCredits) || 3000,
      slots,
    };
  }

  /**
   * Host updates lobby map / procedural / credits / slot count.
   */
  updateLobbyConfig(patch: LobbyConfigPatch = {}): boolean {
    if (this.role !== 'host' || !this.lobbyState) return false;
    if (this.inMatch) return false;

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

    // Resize slots if playerCount specified
    if (patch.playerCount !== undefined) {
      const targetCount = Math.max(2, Math.min(MAX_PLAYERS, Math.floor(Number(patch.playerCount))));
      this._resizeLobbySlots(targetCount);
    }

    this._broadcastLobbyState();
    return true;
  }

  _resizeLobbySlots(targetCount: number): void {
    if (!this.lobbyState) return;
    const slots = this.lobbyState.slots;
    while (slots.length < targetCount) {
      const idx = slots.length;
      slots.push(makeDefaultSlot(idx, { type: 'open' }));
    }
    if (slots.length > targetCount) {
      // Relocate any human guests sitting in trimmed slots if possible
      const trimmed = slots.splice(targetCount);
      for (const oldSlot of trimmed) {
        if (oldSlot.type === 'human' && oldSlot.peerId) {
          const dest =
            slots.find((s, i) => i > 0 && s.type === 'open') || slots.find((s, i) => i > 0 && s.type === 'ai');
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

    if (slotIndex > 0 && patch.type && VALID_SLOT_TYPES.has(patch.type) && patch.type !== 'human') {
      // If Host replaces a connected human slot with open/ai/closed, unseat them cleanly
      if (slot.type === 'human' && slot.peerId) {
        const kickedPeerId = slot.peerId;
        this._peerToSlot.delete(kickedPeerId);
        this.room.send(kickedPeerId, { t: 'kicked', reason: 'Removed by host' });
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
    if (patch.allianceTeam !== undefined) {
      slot.allianceTeam = normalizeAllianceTeam(patch.allianceTeam, slot.allianceTeam);
    }
    if (patch.aiDifficulty !== undefined || patch.difficulty !== undefined) {
      slot.aiDifficulty = normalizeDifficulty(patch.aiDifficulty ?? patch.difficulty, slot.aiDifficulty);
    }
    if (patch.ready !== undefined && slot.type === 'human') {
      slot.ready = Boolean(patch.ready);
    }
    if (patch.name !== undefined && (slotIndex === 0 || slot.type !== 'human')) {
      const cleanName = sanitizeName(patch.name, slot.name);
      slot.name = cleanName;
      if (slotIndex === 0) this.callsign = cleanName;
    }

    this._broadcastLobbyState();
    return true;
  }

  /**
   * Local player (Host or Guest) updates their own callsign / faction / allianceTeam / ready toggle.
   */
  updateMySlot({ faction, allianceTeam, ready, name }: MySlotPatch = {}): boolean {
    if (name !== undefined) {
      this.callsign = sanitizeName(name, this.callsign || 'Commander');
    }
    if (this.role === 'host') {
      return this.updateHostSlot(0, {
        faction,
        allianceTeam,
        ready,
        name: name !== undefined ? this.callsign : undefined,
      });
    }
    if (this.role === 'guest') {
      const msg: Record<string, unknown> = { t: 'slot_update' };
      if (faction !== undefined) msg.faction = normalizeFaction(faction, 'ironbloom');
      if (allianceTeam !== undefined) msg.allianceTeam = normalizeAllianceTeam(allianceTeam, 1);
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
      const hostSlot = this.lobbyState?.slots?.[0];
      const msg = this._stampChat({
        senderPeerId: this.localPeerId,
        senderName: this.callsign,
        senderTeam: 0,
        allianceTeam: hostSlot?.allianceTeam ?? 1,
        text: cleanText,
        scope: cleanScope,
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
  postSystemChat(text: string): boolean {
    const cleanText = sanitizeChatText(text);
    if (!cleanText) return false;
    const msg = this._stampChat({
      senderPeerId: 'system',
      senderName: 'SYSTEM',
      senderTeam: -1,
      allianceTeam: 0,
      text: cleanText,
      scope: 'system',
    });
    if (this.role === 'host') {
      this._routeStampedChat(msg);
    } else {
      this._recordChat(msg);
      this.onChat(msg);
    }
    return true;
  }

  _stampChat({ senderPeerId, senderName, senderTeam, allianceTeam, text, scope }: StampChatInput): NetChatMessage {
    return {
      id: ++this._chatSeq,
      senderPeerId,
      senderName: sanitizeName(senderName, 'Commander'),
      senderTeam,
      allianceTeam,
      text,
      scope,
      time: Date.now(),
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
      const hostAlliance = this.lobbyState?.slots?.[0]?.allianceTeam ?? 1;
      if (hostAlliance === msg.allianceTeam) {
        this._recordChat(msg);
        this.onChat(msg);
      }
      for (const slot of this.lobbyState?.slots || []) {
        if (slot.slotIndex === 0) continue;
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
    const mapId = baseConfig.mapId || baseConfig.map || this.lobbyState.mapId || 'rustbasin';
    const isProc = Boolean(
      baseConfig.procedural?.enabled || this.lobbyState.procedural?.enabled || mapId === 'procedural'
    );
    const rawSeed = isProc
      ? (baseConfig.seed ??
        baseConfig.procedural?.seed ??
        this.lobbyState.procedural?.seed ??
        Math.floor(Math.random() * 999999) + 1)
      : (baseConfig.seed ?? baseConfig.procedural?.seed);
    const mapSeed = resolveMapSeed(
      mapId,
      rawSeed !== undefined && Number.isFinite(Number(rawSeed)) && Number(rawSeed) > 0
        ? Math.floor(Number(rawSeed))
        : undefined
    );

    // Filter out 'closed' slots and resolve concrete factions deterministically on Host
    const activeSlots: ResolvedMatchSlot[] = [];
    const slotPeerMap: Record<number, SlotPeerMapEntry> = {};
    this._peerToSlot.clear();

    const sourceSlots = this.lobbyState.slots;
    for (let i = 0; i < sourceSlots.length; i++) {
      const s = sourceSlots[i];
      if (s.type === 'closed') continue;
      // Open unfilled slots become Normal AI on match launch so teams stay balanced
      const effectiveType: 'human' | 'ai' = s.type === 'human' && s.peerId ? 'human' : 'ai';
      const teamIdx = activeSlots.length;
      const faction = resolveConcreteFaction(s.faction, mapSeed + teamIdx * 37);
      const aiDifficulty = normalizeDifficulty(s.aiDifficulty, 'normal');
      const allianceTeam = normalizeAllianceTeam(s.allianceTeam, teamIdx + 1);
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
        aiDifficulty,
      };
      if (resolvedSlot.peerId) {
        this._peerToSlot.set(resolvedSlot.peerId, teamIdx);
      }
    }

    const playerFaction: FactionId = activeSlots[0]?.faction || 'ironbloom';
    const aiFaction: FactionId = activeSlots[1]?.faction || (playerFaction === 'ironbloom' ? 'glassbone' : 'ironbloom');

    const resolvedMatchConfig: ResolvedMatchConfig = {
      ...baseConfig,
      mapgenVersion: this.mapgenVersion,
      mapId,
      map: mapId,
      procedural: makeDefaultProcedural({
        ...this.lobbyState.procedural,
        ...(baseConfig.procedural || {}),
        enabled: isProc,
        players: activeSlots.length,
        seed: mapSeed,
      }),
      startingCredits: Number(baseConfig.startingCredits ?? this.lobbyState.startingCredits) || 3000,
      mutators: makeDefaultMutators({ ...(this.lobbyState.mutators || {}), ...(baseConfig.mutators || {}) }),
      playerFaction,
      faction: playerFaction,
      aiFaction,
      difficulty: activeSlots[1]?.aiDifficulty || 'normal',
      seed: mapSeed,
      slots: activeSlots,
      multiplayer: true,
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
      aiDifficulty: s.aiDifficulty,
      ready: true,
      colorIndex: s.colorIndex,
    }));

    this.inMatch = true;
    this._lastEventSeq = 0;
    this._lastSnapshotSentAt = 0;
    this._snapshotSeq = 0;
    this._beginHostIntroSync(activeSlots);

    const wirePayload = {
      t: 'match_start',
      mapgenVersion: this.mapgenVersion,
      roomCode: this.roomCode,
      matchConfig: resolvedMatchConfig,
      mapSeed,
      slotPeerMap,
    };
    this.room.broadcast(wirePayload);

    const localPayload: NetMatchStartPayload = {
      mapgenVersion: this.mapgenVersion,
      roomCode: this.roomCode,
      matchConfig: cloneJson(resolvedMatchConfig),
      mapSeed,
      slotPeerMap: cloneJson(slotPeerMap),
      localTeam: 0,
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

  /**
   * Send an RTS player command.
   * - Guest: transmits `{ t: 'cmd', cmd, payload }` to Host.
   * - Host / Offline: dispatches directly to `onCommand(0, cmd, payload, localPeerId)`.
   */
  sendCommand(cmd: NetCommandName | string, payload: Record<string, unknown> = {}): boolean {
    if (!SUPPORTED_COMMANDS.has(cmd)) {
      this._emitError(new Error(`Unsupported multiplayer command: "${cmd}"`));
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

  /**
   * Host packs and broadcasts a compact delta/state snapshot (~12 Hz / every 80 ms)
   * using `sim.packNetSnapshot(this._lastEventSeq)`.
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
    if (!force && now - this._lastSnapshotSentAt < this.snapshotIntervalMs) {
      return false;
    }

    // Skip packing if no guests are connected (unless forced)
    const connectedPeers = this.room.getPeers();
    if (!force && connectedPeers.length === 0) {
      return false;
    }

    const snap = sim.packNetSnapshot(this._lastEventSeq);
    if (!snap) return false;

    const nextSeq = snap.eventSeq ?? snap.lastEventSeq ?? snap.audioEventSeq;
    if (typeof nextSeq === 'number' && nextSeq >= this._lastEventSeq) {
      this._lastEventSeq = nextSeq;
    }

    const packetSnap: NetSnapshot = {
      ...snap,
      netSeq: ++this._snapshotSeq,
      serverTime: now,
    };

    const sent = this.room.broadcast({ t: 'snap', snap: packetSnap });
    const sentCount = Number(sent);
    if (sentCount > 0 || force) {
      this._lastSnapshotSentAt = now;
      this.stats.snapshotsSent++;
      this.stats.lastSnapshotAt = now;
      try {
        this.stats.lastSnapshotBytes = JSON.stringify(packetSnap).length;
      } catch {
        this.stats.lastSnapshotBytes = 0;
      }
    }
    return sentCount > 0;
  }

  // =========================================================================
  // Internal Room Event Routing & Disconnect Resilience
  // =========================================================================

  _bindRoomEvents(): void {
    this.room.onPeerJoined = (_peer: NetRoomPeer) => {
      if (this.role === 'guest') {
        // Immediately introduce ourselves to Host with map generator version
        this.room.sendToHost({
          t: 'hello',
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
      default:
        break;
    }
  }

  _handleGuestHello(peerId: string, msg: Record<string, unknown>): void {
    if (!this.lobbyState) return;
    const cleanName = sanitizeName(msg.name, 'Commander');

    if (msg.mapgenVersion !== this.mapgenVersion) {
      const peerVer = msg.mapgenVersion === undefined ? 'unversioned' : String(msg.mapgenVersion);
      const message = `Incompatible map generator version (${peerVer}); host requires version ${this.mapgenVersion}.`;
      this.room.send(peerId, {
        t: 'error',
        code: 'MAPGEN_VERSION_MISMATCH',
        message,
        mapgenVersion: this.mapgenVersion,
      });
      this._emitError(new Error(message));
      return;
    }

    if (this.inMatch) {
      this.room.send(peerId, {
        t: 'error',
        code: 'MATCH_IN_PROGRESS',
        message: 'Match is already in progress',
      });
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
    let targetSlot = this.lobbyState.slots.find((s, i) => i > 0 && s.type === 'open');
    if (!targetSlot) {
      targetSlot = this.lobbyState.slots.find((s, i) => i > 0 && s.type === 'ai');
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
    targetSlot.name = cleanName;
    targetSlot.ready = false;
    this._peerToSlot.set(peerId, targetSlot.slotIndex);

    this._broadcastLobbyState();
    this.postSystemChat(`${cleanName} joined the lobby (Slot ${targetSlot.slotIndex + 1}).`);
  }

  _handleGuestSlotUpdate(peerId: string, msg: Record<string, unknown>): void {
    if (!this.lobbyState || this.inMatch) return;
    const slotIndex = this._peerToSlot.get(peerId);
    if (slotIndex == null || slotIndex <= 0) return;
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
    if (msg.allianceTeam !== undefined) {
      slot.allianceTeam = normalizeAllianceTeam(msg.allianceTeam, slot.allianceTeam);
    }
    if (msg.ready !== undefined) {
      slot.ready = Boolean(msg.ready);
    }

    this._broadcastLobbyState();
  }

  _handleGuestChat(peerId: string, msg: Record<string, unknown>): void {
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
    if (!this.inMatch) return;
    const cmd = msg.cmd;
    if (typeof cmd !== 'string' || !SUPPORTED_COMMANDS.has(cmd)) return;

    const slotIndex = this._peerToSlot.get(peerId);
    if (slotIndex == null || slotIndex < 1) return;

    this.stats.commandsReceived++;
    const payload = msg.payload && typeof msg.payload === 'object' ? (msg.payload as Record<string, unknown>) : {};
    if (this._isIntroHoldActive()) {
      this._holdIntroCommand(slotIndex, cmd, payload, peerId);
      return;
    }
    this.onCommand(slotIndex, cmd as NetCommandName, payload, peerId);
  }

  _handleGuestIntroReady(peerId: string): void {
    if (!this.inMatch || this.role !== 'host') return;
    if (!this._peerToSlot.has(peerId)) return;
    this._introReadyPeers.add(peerId);
    this._maybeAnnounceIntroStart(this._introPendingStartTick);
  }

  _handleGuestDisconnected(peerId: string, _reason?: string): void {
    const slotIndex = this._peerToSlot.get(peerId);
    this._peerToSlot.delete(peerId);
    if (slotIndex == null || !this.lobbyState) return;

    const slot = this.lobbyState.slots[slotIndex];
    const peerName = slot?.name || 'Commander';

    if (this.inMatch) {
      if (slot) {
        slot.type = 'ai';
        slot.peerId = null;
        slot.aiDifficulty = 'normal';
        slot.name = `AI (${peerName})`;
      }
      this.postSystemChat(`${peerName} disconnected — AI Commander (Normal) took over Slot ${slotIndex + 1}.`);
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
    this.postSystemChat(`${peerName} left the lobby.`);
  }

  _handleGuestIncoming(_peerId: string, msg: Record<string, unknown>): void {
    switch (msg.t) {
      case 'lobby_state': {
        if (!msg.state || typeof msg.state !== 'object') return;
        const incomingState = msg.state as LobbyState;
        if (incomingState.mapgenVersion !== this.mapgenVersion) {
          const hostVer =
            incomingState.mapgenVersion === undefined ? 'unversioned' : String(incomingState.mapgenVersion);
          const message = `Incompatible lobby map generator version (${hostVer}); client requires version ${this.mapgenVersion}.`;
          this._emitError(new Error(message));
          this._handleHostDisconnected(message);
          return;
        }
        this.lobbyState = cloneJson(incomingState);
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
        this.onLobbyState(this.getLobbyState());
        break;
      }

      case 'chat': {
        if (!msg.msg || typeof msg.msg !== 'object') return;
        const chatMsg = msg.msg as NetChatMessage;
        this._recordChat(chatMsg);
        this.onChat(chatMsg);
        break;
      }

      case 'match_start': {
        const incomingCfg = msg.matchConfig as ResolvedMatchConfig | undefined;
        const hostVer = msg.mapgenVersion !== undefined ? msg.mapgenVersion : incomingCfg?.mapgenVersion;
        if (hostVer !== this.mapgenVersion) {
          const hostLabel = hostVer === undefined ? 'unversioned' : String(hostVer);
          const message = `Incompatible match map generator version (${hostLabel}); client requires version ${this.mapgenVersion}.`;
          this._emitError(new Error(message));
          this._handleHostDisconnected(message);
          return;
        }
        const slotPeerMap = (msg.slotPeerMap || {}) as Record<string, SlotPeerMapEntry>;
        this._peerToSlot.clear();
        let myTeam = this.localTeam;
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
        this._lastAppliedNetSeq = 0;
        this._resetIntroSync();
        this._beginGuestIntroSync();

        const payload: NetMatchStartPayload = {
          mapgenVersion: this.mapgenVersion,
          roomCode: typeof msg.roomCode === 'string' && msg.roomCode ? msg.roomCode : this.roomCode,
          matchConfig: msg.matchConfig as ResolvedMatchConfig,
          mapSeed: Number(msg.mapSeed),
          slotPeerMap: slotPeerMap as unknown as Record<number, SlotPeerMapEntry>,
          localTeam: this.localTeam,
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

      case 'snap': {
        const snap = msg.snap as NetSnapshot | undefined;
        if (!snap || typeof snap !== 'object') return;
        if (snap.mapgenVersion !== this.mapgenVersion) {
          const hostLabel = snap.mapgenVersion === undefined ? 'unversioned' : String(snap.mapgenVersion);
          const message = `Incompatible snapshot map generator version (${hostLabel}); client requires version ${this.mapgenVersion}.`;
          this._emitError(new Error(message));
          return;
        }
        if (typeof snap.netSeq === 'number' && snap.netSeq <= this._lastAppliedNetSeq) {
          return; // Ignore stale out-of-order snapshot
        }
        if (typeof snap.netSeq === 'number') {
          this._lastAppliedNetSeq = snap.netSeq;
        }
        this.stats.snapshotsReceived++;
        this.stats.lastSnapshotAt = Date.now();
        // The host broadcasts only once its simulation runs, so a snapshot means the start already happened
        if (!this._introStartAnnounced) this._releaseGuestIntroHold('host_snapshot', snap.tick);
        this.onSnapshot(snap);
        break;
      }

      case 'kicked': {
        const reason = typeof msg.reason === 'string' && msg.reason ? msg.reason : 'Removed from lobby';
        this._emitError(new Error(reason));
        this._handleHostDisconnected(reason);
        break;
      }

      case 'error': {
        const errMsg =
          (typeof msg.message === 'string' && msg.message) ||
          (typeof msg.code === 'string' && msg.code) ||
          'Multiplayer room error';
        this._emitError(new Error(errMsg));
        if (msg.code === 'MAPGEN_VERSION_MISMATCH') {
          this._handleHostDisconnected(errMsg);
        }
        break;
      }

      default:
        break;
    }
  }

  _handleHostDisconnected(reason?: string): void {
    if (this.role !== 'guest') return;
    const msg = reason || 'Host disconnected';
    this.postSystemChat(`Connection lost: ${msg}`);
    this.onHostDisconnected(msg);
  }

  _emitStatus(): void {
    try {
      this.onStatusChange(this.getStatus());
    } catch {
      // Ignore listener errors
    }
  }

  _emitError(err: unknown): void {
    try {
      this.onError(err instanceof Error ? err : new Error(String(err)));
    } catch {
      // Ignore listener errors
    }
  }
}
