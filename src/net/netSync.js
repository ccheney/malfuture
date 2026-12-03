/**
 * Malfuture Host-Authoritative RTS Lobby & Match Sync (`src/net/netSync.js`).
 *
 * Wraps `P2PRoom` to provide:
 *   - Authoritative Lobby state sync (map, procedural settings, credits, up to 6 slots)
 *   - Lobby & In-Game Chat (`all` / `ally` / `system`)
 *   - Deterministic Match Launch handshake (`match_start` with resolved factions, seed, slotPeerMap)
 *   - In-Game Guest -> Host validated RTS commands (16 command types)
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
} from './p2p.js';

export {
  P2PRoom,
  generateRoomCode,
  normalizeRoomCode,
  isValidRoomCode,
  deriveInfoHash,
  encodeManualToken,
  decodeManualToken,
};

export const SNAPSHOT_INTERVAL_MS = 80; // ~12.5 Hz
export const MAX_PLAYERS = 6;
export const MAX_CHAT_HISTORY = 100;

export const SUPPORTED_COMMAND_LIST = Object.freeze([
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
]);

export const SUPPORTED_COMMANDS = new Set(SUPPORTED_COMMAND_LIST);

export const VALID_FACTIONS = new Set(['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn', 'random']);
export const CONCRETE_FACTIONS = Object.freeze(['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']);
export const VALID_AI_DIFFICULTIES = new Set(['easy', 'normal', 'hard', 'brutal', 'unfair']);
export const VALID_SLOT_TYPES = new Set(['human', 'ai', 'open', 'closed']);

const DEFAULT_SLOT_FACTIONS = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn', 'ironbloom'];

function sanitizeName(raw, fallback = 'Commander') {
  const s = String(raw ?? '')
    .trim()
    .slice(0, 20);
  return s || fallback;
}

function sanitizeChatText(raw) {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function normalizeFaction(raw, fallback = 'ironbloom') {
  return VALID_FACTIONS.has(raw) ? raw : fallback;
}

function resolveConcreteFaction(raw, seedHint = 0) {
  if (raw && raw !== 'random' && VALID_FACTIONS.has(raw)) return raw;
  const idx = Math.abs(Math.floor(seedHint || Math.random() * 997)) % CONCRETE_FACTIONS.length;
  return CONCRETE_FACTIONS[idx];
}

function normalizeDifficulty(raw, fallback = 'normal') {
  return VALID_AI_DIFFICULTIES.has(raw) ? raw : fallback;
}

function normalizeAllianceTeam(raw, fallback) {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n >= 1 && n <= MAX_PLAYERS ? n : fallback;
}

function cloneJson(obj) {
  return obj == null ? obj : JSON.parse(JSON.stringify(obj));
}

function makeDefaultMutators(patch = {}) {
  const src = patch && typeof patch === 'object' ? patch : {};
  const caches = ['off', 'standard', 'chaos'].includes(src.caches) ? src.caches : 'standard';
  const disasters = ['off', 'rare', 'standard', 'chaos'].includes(src.disasters) ? src.disasters : 'standard';
  return {
    relics: src.relics !== undefined ? Boolean(src.relics) : true,
    relicVictory: src.relicVictory !== undefined ? Boolean(src.relicVictory) : true,
    caches,
    disasters,
    bridges: src.bridges !== undefined ? Boolean(src.bridges) : true,
    sacredVictory: src.sacredVictory !== undefined ? Boolean(src.sacredVictory) : true,
  };
}

function makeDefaultProcedural(patch = {}) {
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

function makeDefaultSlot(slotIndex, overrides = {}) {
  const type = VALID_SLOT_TYPES.has(overrides.type) ? overrides.type : slotIndex === 0 ? 'human' : 'open';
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
    colorIndex: Number.isInteger(overrides.colorIndex) ? overrides.colorIndex : slotIndex,
  };
}

export class NetSession {
  constructor(opts = {}) {
    this.snapshotIntervalMs = Math.max(20, Number(opts.snapshotIntervalMs) || SNAPSHOT_INTERVAL_MS);

    // Public callbacks
    this.onLobbyState = opts.onLobbyState || (() => {});
    this.onChat = opts.onChat || (() => {});
    this.onMatchStart = opts.onMatchStart || (() => {});
    this.onCommand = opts.onCommand || (() => {});
    this.onSnapshot = opts.onSnapshot || (() => {});
    this.onPeerDisconnectedInGame = opts.onPeerDisconnectedInGame || (() => {});
    this.onHostDisconnected = opts.onHostDisconnected || (() => {});
    this.onStatusChange = opts.onStatusChange || (() => {});
    this.onError = opts.onError || (() => {});

    // Transport layer (allow injected mock room for tests)
    this.room = opts.room || new P2PRoom(opts.roomOpts || {});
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

  isHost() {
    return this.role === 'host';
  }
  isGuest() {
    return this.role === 'guest';
  }
  isOnline() {
    return this.role === 'host' || this.role === 'guest';
  }
  isOffline() {
    return this.role === 'offline';
  }
  getLocalTeam() {
    return this.localTeam;
  }

  getLobbyState() {
    return this.lobbyState ? cloneJson(this.lobbyState) : null;
  }

  getRttMs(peerId = null) {
    return this.room.getRttMs(peerId);
  }

  getPeers() {
    const raw = this.room.getPeers();
    return raw.map((p) => {
      const slotIndex = this._peerToSlot.has(p.peerId) ? this._peerToSlot.get(p.peerId) : null;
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

  getStatus() {
    const base = typeof this.room.getStatus === 'function' ? this.room.getStatus() : {};
    return {
      ...base,
      role: this.role,
      roomCode: this.roomCode,
      localPeerId: this.localPeerId,
      localTeam: this.localTeam,
      inMatch: this.inMatch,
      stats: { ...this.stats },
    };
  }

  // =========================================================================
  // Session Lifecycle: Host / Join / Manual SDP / Leave
  // =========================================================================

  /**
   * Host a new multiplayer lobby.
   */
  async host(callsign = 'Commander', initialLobby = {}, roomOpts = {}) {
    this.leave();

    this.callsign = sanitizeName(callsign, 'Commander');
    this.role = 'host';
    this.localTeam = 0;
    this.inMatch = false;

    const info = await this.room.hostRoom(this.callsign, roomOpts);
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
  hostRoom(callsign, initialLobby, roomOpts) {
    return this.host(callsign, initialLobby, roomOpts);
  }

  /**
   * Join an existing multiplayer lobby by room code (`MALF-XXXX` or `XXXX`).
   */
  async join(roomCode, callsign = 'Commander', roomOpts = {}) {
    this.leave();

    this.callsign = sanitizeName(callsign, 'Commander');
    this.role = 'guest';
    this.localTeam = -1;
    this.inMatch = false;
    this.lobbyState = null;

    const info = await this.room.joinRoom(roomCode, this.callsign, roomOpts);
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
  joinRoom(roomCode, callsign, roomOpts) {
    return this.join(roomCode, callsign, roomOpts);
  }

  /**
   * Manual SDP Fallback Layer (proxies to P2PRoom while keeping NetSession role in sync).
   */
  async createManualInviteToken(opts = {}) {
    if (this.role === 'offline') {
      await this.host(opts.callsign || this.callsign, opts.initialLobby || {}, { enableTrackers: false });
    }
    return this.room.createManualInviteToken(opts);
  }

  async acceptManualOfferToken(offerToken, callsign = null, opts = {}) {
    const name = sanitizeName(callsign || opts.callsign || this.callsign, 'Commander');
    if (this.role !== 'guest') {
      this.leave();
      this.role = 'guest';
      this.localTeam = -1;
      this.callsign = name;
      this.inMatch = false;
    }
    const token = await this.room.acceptManualOfferToken(offerToken, { ...opts, callsign: name });
    this.roomCode = this.room.roomCode;
    this.localPeerId = this.room.localPeerId;
    this._emitStatus();
    return token;
  }

  async completeManualAnswerToken(answerToken) {
    return this.room.completeManualAnswerToken(answerToken);
  }

  /**
   * Leave current room and return to offline state.
   */
  leave() {
    const wasOnline = this.role !== 'offline';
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

  close() {
    this.leave();
  }

  // =========================================================================
  // Lobby State Authoritative Sync
  // =========================================================================

  _buildInitialLobbyState(initial = {}) {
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

    const slots = [];
    for (let i = 0; i < desiredCount; i++) {
      const src = Array.isArray(initial.slots) ? initial.slots[i] || {} : {};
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
        const defaultType = VALID_SLOT_TYPES.has(src.type)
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
  updateLobbyConfig(patch = {}) {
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

  _resizeLobbySlots(targetCount) {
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
  updateHostSlot(slotIndex, patch = {}) {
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
      slot.type = patch.type;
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
  updateMySlot({ faction, allianceTeam, ready, name } = {}) {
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
      const msg = { t: 'slot_update' };
      if (faction !== undefined) msg.faction = normalizeFaction(faction, 'ironbloom');
      if (allianceTeam !== undefined) msg.allianceTeam = normalizeAllianceTeam(allianceTeam, 1);
      if (ready !== undefined) msg.ready = Boolean(ready);
      if (name !== undefined) msg.name = this.callsign;
      return this.room.sendToHost(msg);
    }
    return false;
  }

  _broadcastLobbyState() {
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
  sendChat(text, scope = 'all') {
    const cleanText = sanitizeChatText(text);
    if (!cleanText) return false;
    const cleanScope = scope === 'ally' ? 'ally' : 'all';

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
  postSystemChat(text) {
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

  _stampChat({ senderPeerId, senderName, senderTeam, allianceTeam, text, scope }) {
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

  _recordChat(msg) {
    this.chatHistory.push(msg);
    if (this.chatHistory.length > MAX_CHAT_HISTORY) {
      this.chatHistory.shift();
    }
  }

  _routeStampedChat(msg) {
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
  launchMatch(matchConfig = null) {
    if (this.role !== 'host' || !this.lobbyState) {
      throw new Error('Only the host can launch a multiplayer match');
    }

    const baseConfig = matchConfig ? cloneJson(matchConfig) : {};
    const mapId = baseConfig.mapId || baseConfig.map || this.lobbyState.mapId || 'rustbasin';
    const isProc = Boolean(
      baseConfig.procedural?.enabled || this.lobbyState.procedural?.enabled || mapId === 'procedural'
    );
    const rawSeed =
      baseConfig.seed ??
      baseConfig.procedural?.seed ??
      this.lobbyState.procedural?.seed ??
      Math.floor(Math.random() * 999999) + 1;
    const mapSeed = Number.isFinite(Number(rawSeed)) && Number(rawSeed) > 0 ? Math.floor(Number(rawSeed)) : 1337;

    // Filter out 'closed' slots and resolve concrete factions deterministically on Host
    const activeSlots = [];
    const slotPeerMap = {};
    this._peerToSlot.clear();

    const sourceSlots = this.lobbyState.slots;
    for (let i = 0; i < sourceSlots.length; i++) {
      const s = sourceSlots[i];
      if (s.type === 'closed') continue;
      // Open unfilled slots become Normal AI on match launch so teams stay balanced
      const effectiveType = s.type === 'human' && s.peerId ? 'human' : 'ai';
      const teamIdx = activeSlots.length;
      const faction = resolveConcreteFaction(s.faction, mapSeed + teamIdx * 37);
      const aiDifficulty = normalizeDifficulty(s.aiDifficulty, 'normal');
      const allianceTeam = normalizeAllianceTeam(s.allianceTeam, teamIdx + 1);
      const name = effectiveType === 'human' ? s.name : `AI Commander ${teamIdx + 1}`;

      const resolvedSlot = {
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

    const playerFaction = activeSlots[0]?.faction || 'ironbloom';
    const aiFaction = activeSlots[1]?.faction || (playerFaction === 'ironbloom' ? 'glassbone' : 'ironbloom');

    const resolvedMatchConfig = {
      ...baseConfig,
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

    const wirePayload = {
      t: 'match_start',
      roomCode: this.roomCode,
      matchConfig: resolvedMatchConfig,
      mapSeed,
      slotPeerMap,
    };
    this.room.broadcast(wirePayload);

    const localPayload = {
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
  // In-Game Authoritative RTS Sync: Commands & ~12 Hz Snapshots
  // =========================================================================

  /**
   * Send an RTS player command.
   * - Guest: transmits `{ t: 'cmd', cmd, payload }` to Host.
   * - Host / Offline: dispatches directly to `onCommand(0, cmd, payload, localPeerId)`.
   */
  sendCommand(cmd, payload = {}) {
    if (!SUPPORTED_COMMANDS.has(cmd)) {
      this._emitError(new Error(`Unsupported multiplayer command: "${cmd}"`));
      return false;
    }

    if (this.role === 'guest') {
      const ok = this.room.sendToHost({
        t: 'cmd',
        cmd,
        payload: payload || {},
        seq: ++this._cmdSeq,
      });
      if (ok) this.stats.commandsSent++;
      return ok;
    }

    // Host or Offline local execution
    this.stats.commandsSent++;
    this.onCommand(this.localTeam, cmd, payload || {}, this.localPeerId);
    return true;
  }

  /**
   * Host packs and broadcasts a compact delta/state snapshot (~12 Hz / every 80 ms)
   * using `sim.packNetSnapshot(this._lastEventSeq)`.
   */
  broadcastSnapshot(sim, { force = false, now = Date.now() } = {}) {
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

    const packetSnap = {
      ...snap,
      netSeq: ++this._snapshotSeq,
      serverTime: now,
    };

    const sent = this.room.broadcast({ t: 'snap', snap: packetSnap });
    if (sent > 0 || force) {
      this._lastSnapshotSentAt = now;
      this.stats.snapshotsSent++;
      this.stats.lastSnapshotAt = now;
      try {
        this.stats.lastSnapshotBytes = JSON.stringify(packetSnap).length;
      } catch {
        this.stats.lastSnapshotBytes = 0;
      }
    }
    return sent > 0;
  }

  // =========================================================================
  // Internal Room Event Routing & Disconnect Resilience
  // =========================================================================

  _bindRoomEvents() {
    this.room.onPeerJoined = (_peer) => {
      if (this.role === 'guest') {
        // Immediately introduce ourselves to Host
        this.room.sendToHost({
          t: 'hello',
          name: this.callsign,
        });
      }
      this._emitStatus();
    };

    this.room.onPeerLeft = (peerId, reason) => {
      if (this.role === 'host') {
        this._handleGuestDisconnected(peerId, reason);
      } else if (this.role === 'guest') {
        this._handleHostDisconnected(reason);
      }
      this._emitStatus();
    };

    this.room.onMessage = (peerId, msg) => {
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

    this.room.onError = (err) => {
      this._emitError(err);
    };
  }

  _handleHostIncoming(peerId, msg) {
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
      default:
        break;
    }
  }

  _handleGuestHello(peerId, msg) {
    if (!this.lobbyState) return;
    const cleanName = sanitizeName(msg.name, 'Commander');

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
      const idx = this._peerToSlot.get(peerId);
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

  _handleGuestSlotUpdate(peerId, msg) {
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

  _handleGuestChat(peerId, msg) {
    const cleanText = sanitizeChatText(msg.text);
    if (!cleanText) return;
    const slotIndex = this._peerToSlot.get(peerId);
    const slot = slotIndex != null ? this.lobbyState?.slots?.[slotIndex] : null;
    const scope = msg.scope === 'ally' ? 'ally' : 'all';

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

  _handleGuestCommand(peerId, msg) {
    if (!this.inMatch) return;
    const cmd = msg.cmd;
    if (!SUPPORTED_COMMANDS.has(cmd)) return;

    const slotIndex = this._peerToSlot.get(peerId);
    if (slotIndex == null || slotIndex < 1) return;

    this.stats.commandsReceived++;
    this.onCommand(slotIndex, cmd, msg.payload || {}, peerId);
  }

  _handleGuestDisconnected(peerId, _reason) {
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

  _handleGuestIncoming(_peerId, msg) {
    switch (msg.t) {
      case 'lobby_state': {
        if (!msg.state || typeof msg.state !== 'object') return;
        this.lobbyState = cloneJson(msg.state);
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
        this._recordChat(msg.msg);
        this.onChat(msg.msg);
        break;
      }

      case 'match_start': {
        const slotPeerMap = msg.slotPeerMap || {};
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

        const payload = {
          roomCode: msg.roomCode || this.roomCode,
          matchConfig: msg.matchConfig,
          mapSeed: msg.mapSeed,
          slotPeerMap,
          localTeam: this.localTeam,
          role: 'guest',
        };
        this._emitStatus();
        this.onMatchStart(payload);
        break;
      }

      case 'snap': {
        const snap = msg.snap;
        if (!snap || typeof snap !== 'object') return;
        if (typeof snap.netSeq === 'number' && snap.netSeq <= this._lastAppliedNetSeq) {
          return; // Ignore stale out-of-order snapshot
        }
        if (typeof snap.netSeq === 'number') {
          this._lastAppliedNetSeq = snap.netSeq;
        }
        this.stats.snapshotsReceived++;
        this.stats.lastSnapshotAt = Date.now();
        this.onSnapshot(snap);
        break;
      }

      case 'kicked': {
        const reason = msg.reason || 'Removed from lobby';
        this._emitError(new Error(reason));
        this._handleHostDisconnected(reason);
        break;
      }

      case 'error': {
        this._emitError(new Error(msg.message || msg.code || 'Multiplayer room error'));
        break;
      }

      default:
        break;
    }
  }

  _handleHostDisconnected(reason) {
    if (this.role !== 'guest') return;
    const msg = reason || 'Host disconnected';
    this.postSystemChat(`Connection lost: ${msg}`);
    this.onHostDisconnected(msg);
  }

  _emitStatus() {
    try {
      this.onStatusChange(this.getStatus());
    } catch {
      // Ignore listener errors
    }
  }

  _emitError(err) {
    try {
      this.onError(err instanceof Error ? err : new Error(String(err)));
    } catch {
      // Ignore listener errors
    }
  }
}
