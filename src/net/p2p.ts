/**
 * Malfuture Zero-Backend WebRTC P2P Room Transport (`src/net/p2p.js`).
 *
 * Pure browser WebRTC (RTCPeerConnection + RTCDataChannel) with zero npm dependencies
 * and triple-layer zero-backend signaling:
 *   1. Redundant public WebTorrent WSS trackers (Internet & LAN)
 *   2. Same-origin BroadcastChannel trickle-ICE WebRTC signaling (< 15 ms multi-tab & offline)
 *   3. Direct Manual SDP Offer/Answer tokens (MF-OFFER-... / MF-ANSWER-..., air-gapped fallback)
 *
 * Topology: Host-Star (up to 6 players total: 1 Host + 5 Guests).
 */

import { detectWebCryptoPqcSupport, generateHostPqcIdentity, signHostAction, type PqcHostIdentity } from './pqc.js';
import { signalAuthAction } from './pqcShared.js';
import { t } from '../i18n/format.js';
import { versionMismatchError } from '../game/versionRefusal.js';
import type { NetSnapshot } from '../game/types.js';
import { PEER_SILENT_MS, PeerLink, SilenceMeter, WATCH_INTERVAL_MS } from './peerLink.js';
import { encodeBinarySnapshot, decodeBinarySnapshot } from './snapshotBinary.js';
import { packSnapshotBytes, unpackSnapshotBytes } from './snapshotPacking.js';
import {
  CHANNEL_MAX_BUFFERED_BYTES,
  SNAPSHOT_CODEC_VERSION,
  SNAPSHOT_WINDOW,
  SnapshotAssembler,
  snapshotFrames,
} from './snapshotFrames.js';
import { createTauriApiFetch, isTauriRuntime } from './tauriRuntime.js';

export const ROOM_PREFIX = 'MALF-';
export const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const SIGNAL_NAMESPACE = 'malfuture-p2p-v1:';
export const BC_PREFIX = 'malfuture-p2p-signal:';
export const DATA_CHANNEL_LABEL = 'malfuture';
export const SNAPSHOT_CHANNEL_LABEL = 'malfuture-snap';

export const DEFAULT_SIGNAL_URL = '/api/signal';
/** Third-party WebTorrent trackers are disabled by default; first-party `/api/signal` handles signaling. */
export const DEFAULT_TRACKERS: readonly string[] = Object.freeze([]);
/** Until the server names another interval with `lobbyPollMs`. */
const SIGNAL_HOST_POLL_LOBBY_MS = 1000;
const SIGNAL_HOST_POLL_MATCH_MS = 4000;
const SIGNAL_HOST_POLL_FULL_MS = 20000;
const SIGNAL_HOST_POLL_LOST_MS = 1000;
/** How long the host polls fast for a lost guest. Longer than a guest keeps trying by itself. */
const LOST_SEAT_FAST_POLL_MS = 60000;
const SIGNAL_GUEST_POLL_MS = 750;
/** For a new offer. The guest's short wait makes up for the host's longer one. */
const SIGNAL_GUEST_FAST_POLL_MS = 150;
const SIGNAL_GUEST_FAST_POLL_FOR_MS = 3000;
/** Asking twice is harmless, so a request that got lost does not hold up the next one. */
const SIGNAL_GUEST_POLL_OVERDUE_MS = 2000;
const SIGNAL_GUEST_OFFER_TTL_MS = 25000;
/** Covers a cold function on a slow 3G link, and leaves time to try again inside the 25 s reconnect limit. */
const SIGNAL_REQUEST_TIMEOUT_MS = 8000;
const SIGNAL_ANSWER_RETRY_MS = 500;
const SIGNAL_HANDLED_OFFERS_MAX = 64;

export const DEFAULT_ICE_SERVERS: readonly RTCIceServer[] = Object.freeze([
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
]);

export const MAX_GUEST_PEERS = 5; // Host + 5 Guests = 6 Players
export const PING_INTERVAL_MS = 2000;
export const PEER_TIMEOUT_MS = 25000;
/** Extra timeout grace during initial 3D scene load after entering a match (prevents multi-tab launch timeouts). */
export const MATCH_LOAD_GRACE_MS = 35000;
export const SNAPSHOT_BACKPRESSURE_BYTES = 64 * 1024;
export const REPLAY_BACKPRESSURE_BYTES = 256 * 1024;
export { CHANNEL_MAX_BUFFERED_BYTES };
const CHUNK_THRESHOLD_CHARS = 16384;
const MANUAL_ICE_TIMEOUT_MS = 2500;
const TRACKER_ICE_TIMEOUT_MS = 2200;
const TRACKER_OFFER_TTL_MS = 90000;
const DEFAULT_RECONNECT_TIMEOUT_MS = 25000;
const RECONNECT_TRACKER_RETRY_MS = 5000;
/** A replacement connection that has not opened by now was made for a network that is gone: try another. */
const REPLACEMENT_TIMEOUT_MS = 10000;
/** The host waits longer, because the guest decides when to try again. */
const HOST_REPLACEMENT_TIMEOUT_MS = 15000;
const BACKPRESSURE_ERROR_THROTTLE_MS = 5000;

export interface SendFrameOptions {
  /** Skip sending when `dc.bufferedAmount` is already at or above this limit (allows a single idle-channel frame). */
  maxBufferedBytes?: number;
  /** Suppress `onError` callbacks when a frame is dropped due to send-buffer backpressure. */
  silentOnBackpressure?: boolean;
}

const PEER_ID_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const ROOM_CODE_REGEX = new RegExp(`^MALF-[${ROOM_ALPHABET}]{4}$`);

export type P2PRole = 'offline' | 'host' | 'guest';
export type P2PState = 'idle' | 'hosting' | 'joining' | 'connected' | 'closed';
export type P2PPeerRole = 'host' | 'guest';

export interface InfoHashResult {
  binary: string;
  hex: string;
  bytes: Uint8Array;
  roomCode: string;
}

export interface SnapNegotiationResult {
  localSnap: boolean;
  remoteSnap: boolean;
  snapNegotiated: boolean;
}

export interface ManualTokenPayloadInput {
  id: string;
  peerId: string;
  roomCode?: string;
  callsign?: string;
  sdp: string | { sdp?: string; type?: string };
  [key: string]: unknown;
}

export interface DecodedManualToken {
  kind: 'offer' | 'answer';
  v: number;
  id: string;
  peerId: string;
  roomCode: string;
  callsign: string;
  sdp: string;
}

export interface P2PPeerSnapshot {
  peerId: string;
  callsign: string;
  role: P2PPeerRole;
  rttMs: number | null;
  connectedAt: number;
  transport: string;
  dataChannelOpenMs: number | null;
  snapNegotiated: boolean;
}

export interface P2PRoomStatus {
  state: P2PState;
  connectionPhase: string;
  role: P2PRole;
  roomCode: string;
  localPeerId: string;
  hostPeerId: string | null;
  peerCount: number;
  trackerConnectedCount: number;
  trackerTotalCount: number;
  broadcastReady: boolean;
  rttMs: number | null;
  snapNegotiated: boolean;
  dataChannelOpenMs: number | null;
  reconnecting: boolean;
  reconnectState: 'idle' | 'reconnecting' | 'failed';
  reconnectAttempts: number;
  lastDisconnectReason: string | null;
}

export interface DataChannelLike {
  label?: string;
  binaryType?: BinaryType;
  readyState: string;
  bufferedAmount?: number;
  bufferedAmountLowThreshold?: number;
  send(data: string | ArrayBuffer): void;
  close: () => void;
  onopen: ((ev?: unknown) => void) | null;
  onmessage: ((ev: { data?: unknown }) => void) | null;
  onclose: ((ev?: unknown) => void) | null;
  onerror: ((ev?: unknown) => void) | null;
  onbufferedamountlow?: ((ev?: unknown) => void) | null;
}

export interface PeerConnectionLike {
  iceGatheringState?: string;
  connectionState?: string;
  iceConnectionState?: string;
  signalingState?: string;
  localDescription?: { type?: RTCSdpType | string; sdp?: string } | null;
  remoteDescription?: { type?: RTCSdpType | string; sdp?: string } | null;
  createDataChannel: (label: string, options?: { ordered?: boolean; maxRetransmits?: number }) => DataChannelLike;
  createOffer: () => Promise<RTCSessionDescriptionInit>;
  createAnswer: () => Promise<RTCSessionDescriptionInit>;
  setLocalDescription: (desc: RTCSessionDescriptionInit) => Promise<void>;
  setRemoteDescription: (desc: RTCSessionDescriptionInit) => Promise<void>;
  addIceCandidate: (candidate: RTCIceCandidateInit | unknown) => Promise<void>;
  close: () => void;
  addEventListener?: (type: string, listener: (ev?: any) => void) => void;
  removeEventListener?: (type: string, listener: (ev?: any) => void) => void;
  ondatachannel: ((ev: { channel?: DataChannelLike }) => void) | null;
  onicecandidate:
    | ((ev: { candidate?: (RTCIceCandidateInit & { toJSON?: () => RTCIceCandidateInit }) | null }) => void)
    | null;
  onconnectionstatechange: ((ev?: unknown) => void) | null;
  oniceconnectionstatechange: ((ev?: unknown) => void) | null;
}

export interface WebSocketLike {
  readyState: number;
  send: (data: string) => void;
  close: () => void;
  onopen: ((ev?: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev?: unknown) => void) | null;
  onclose: ((ev?: unknown) => void) | null;
}

export interface BroadcastChannelLike {
  postMessage: (msg: unknown) => void;
  close: () => void;
  onmessage: ((ev: { data?: unknown }) => void) | null;
}

export interface P2PRoomOptions {
  trackers?: string[];
  iceServers?: RTCIceServer[];
  maxPeers?: number;
  pingIntervalMs?: number;
  peerTimeoutMs?: number;
  reconnectTimeoutMs?: number;
  enableBroadcastChannel?: boolean;
  enableTrackers?: boolean;
  enableSignal?: boolean;
  signalUrl?: string;
  signalFetch?: typeof fetch;
  createPeerConnection?: (cfg: RTCConfiguration) => PeerConnectionLike;
  createWebSocket?: (url: string) => WebSocketLike;
  createBroadcastChannel?: (name: string) => BroadcastChannelLike;
  onPeerJoined?: (peer: P2PPeerSnapshot) => void;
  onPeerLeft?: (peerId: string, reason: string) => void;
  onPeerResumed?: (peerId: string) => void;
  onMessage?: (peerId: string, payload: unknown) => void;
  onStatusChange?: (status: P2PRoomStatus) => void;
  onReconnectFailed?: (info: { reason: string; roomCode?: string }) => void;
  onError?: (err: Error) => void;
}

interface PeerRecord {
  snapshotAssembler?: SnapshotAssembler;
  snapshotDc?: DataChannelLike;
  dictionaries?: Map<number, Uint8Array>;
  lastSnapshot?: Uint8Array;
  peerId: string;
  pc: PeerConnectionLike;
  dc: DataChannelLike | null;
  role: P2PPeerRole;
  callsign: string;
  transport: string;
  open: boolean;
  joinedEmitted: boolean;
  connectedAt: number;
  lastSeen: number;
  offerCreatedAt: number;
  handshakeStartedAt: number;
  dataChannelOpenMs: number | null;
  localSdp: string;
  remoteSdp: string;
  localSnapSupported: boolean;
  remoteSnapSupported: boolean;
  snapNegotiated: boolean;
  rttMs: number | null;
  pendingIce: unknown[];
  link: PeerLink;
  silence: SilenceMeter;
  /** Guest: open, but the host has not said yet whether the old link goes on. */
  resuming: boolean;
  /** Guest: the silent connection this one replaced, closed once the host has moved over too. */
  retired: PeerRecord | null;
  trackerOfferDir?: 'H' | 'G';
}

function rememberSnapshot(peer: PeerRecord, seq: number, bytes: Uint8Array) {
  peer.lastSnapshot = bytes;
  const history = (peer.dictionaries ??= new Map());
  history.set(seq, bytes);
  if (history.size > SNAPSHOT_WINDOW) history.delete(history.keys().next().value!);
}

interface PendingOfferRecord {
  pc: PeerConnectionLike;
  dc: DataChannelLike;
  createdAt: number;
  offerCreatedAt: number;
  localSdp: string;
}

interface ChunkBufferEntry {
  peerId: string;
  bytes: number;
  parts: string[];
  received: number;
  total: number;
  createdAt: number;
}

interface TrackerSocketEntry {
  url: string;
  ws: WebSocketLike | null;
  state: 'connecting' | 'open' | 'error' | 'closed';
  intervalSec: number;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  announceTimer: ReturnType<typeof setTimeout> | null;
}

interface BroadcastSignalMsg {
  sig?: string;
  roomCode?: string;
  from?: string;
  to?: string;
  callsign?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: unknown;
}

interface TrackerSignalMsg {
  interval?: number;
  offer?: RTCSessionDescriptionInit;
  answer?: RTCSessionDescriptionInit;
  offer_id?: string;
  peer_id?: string;
}

function randomBytes(len: number): Uint8Array {
  const out = new Uint8Array(len);
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(out);
  } else {
    for (let i = 0; i < len; i++) {
      out[i] = Math.floor(Math.random() * 256);
    }
  }
  return out;
}

function randomFromAlphabet(len: number, alphabet: string): string {
  const bytes = randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

/**
 * Generate a readable 9-char room code like `MALF-7K4Q` (4 unambiguous suffix chars).
 */
export function generateRoomCode(): string {
  return `${ROOM_PREFIX}${randomFromAlphabet(4, ROOM_ALPHABET)}`;
}

/**
 * Normalize user-entered room code or invite URL:
 * - accepts a full invite link like `https://malfuture.com/?room=MALF-7K4Q`
 * - trims whitespace, uppercases
 * - auto-prepends `MALF-` if user typed just 4 chars (or inserts `-` if `MALFXXXX`)
 */
export function normalizeRoomCode(raw: unknown): string {
  let candidate = String(raw ?? '').trim();
  if (!candidate) return '';

  if (/[/?#=]|https?:/i.test(candidate)) {
    const urlMatch = candidate.match(/https?:\/\/[^\s]+/i);
    if (urlMatch) {
      try {
        const parsed = new URL(urlMatch[0]);
        const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
        const paramCode =
          parsed.searchParams.get('room') ||
          parsed.searchParams.get('code') ||
          parsed.searchParams.get('join') ||
          hashParams.get('room') ||
          hashParams.get('code');
        if (paramCode) candidate = paramCode;
      } catch {
        // Fall through to regex extraction below
      }
    }
    const embedded = candidate.toUpperCase().match(/\bMALF-?([A-Z0-9]{4})\b/);
    if (embedded) {
      return `${ROOM_PREFIX}${embedded[1]}`;
    }
  }

  const cleaned = candidate.toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!cleaned) return '';

  const prefixedMatch = cleaned.match(/^MALF-?([A-Z0-9]{4})$/);
  if (prefixedMatch) {
    return `${ROOM_PREFIX}${prefixedMatch[1]}`;
  }

  if (/^[A-Z0-9]{4}$/.test(cleaned)) {
    return `${ROOM_PREFIX}${cleaned}`;
  }

  return cleaned;
}

/**
 * Validate whether a room code matches `MALF-XXXX` with unambiguous alphabet chars.
 */
export function isValidRoomCode(code: unknown): boolean {
  const norm = normalizeRoomCode(code);
  return ROOM_CODE_REGEX.test(norm);
}

/**
 * Generate a 20-char WebTorrent-compatible peer_id (`-MF0100-` + 12 random chars).
 */
export function generatePeerId(): string {
  return `-MF0100-${randomFromAlphabet(12, PEER_ID_ALPHABET)}`;
}

/**
 * Derive deterministic 20-byte SHA-1 info_hash for a room code.
 * Returns `{ binary, hex, bytes, roomCode }`:
 *   - `binary`: 20-char binary string for WebTorrent WSS JSON tracker protocol
 *   - `hex`: 40-char lowercase hex digest
 *   - `bytes`: Uint8Array(20)
 */
export async function deriveInfoHash(roomCode: string): Promise<InfoHashResult> {
  const norm = normalizeRoomCode(roomCode);
  if (!norm) {
    throw new Error(t('uiFront.net.p2p.emptyRoomCode', undefined, 'Cannot derive info_hash for empty room code'));
  }
  const input = new TextEncoder().encode(`${SIGNAL_NAMESPACE}${norm}`);
  if (!globalThis.crypto?.subtle?.digest) {
    throw new Error(
      t(
        'uiFront.net.pqc.httpsRequired',
        undefined,
        'Secure connections are unavailable in this browser (open the game over HTTPS)'
      )
    );
  }
  const digestBuf = await globalThis.crypto.subtle.digest('SHA-1', input);
  const bytes = new Uint8Array(digestBuf);
  let binary = '';
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return { binary, hex, bytes, roomCode: norm };
}

/**
 * Convenience alias returning the 20-char binary string info_hash directly.
 */
export async function roomCodeToInfoHash(roomCode: string): Promise<string> {
  const { binary } = await deriveInfoHash(roomCode);
  return binary;
}

function utf8ToBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = globalThis.btoa(binary);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToUtf8(b64url: string): string {
  let b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  const binary = globalThis.atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

const SNAP_ATTR_REGEX = /(?:^|\r?\n)a=sctp-init(?::|\s|$)/im;

/**
 * Detect whether an SDP string advertises WebRTC SNAP (`a=sctp-init`).
 */
export function hasSnapSdpAttribute(sdp: unknown): boolean {
  if (typeof sdp !== 'string' || !sdp) return false;
  return SNAP_ATTR_REGEX.test(sdp);
}

/**
 * Inspect local and remote SDPs to determine whether SNAP was negotiated.
 * Requires both sides to advertise `a=sctp-init` (mixed SNAP + non-SNAP falls back cleanly).
 */
export function inspectSnapNegotiation(localSdp: unknown, remoteSdp: unknown): SnapNegotiationResult {
  const localSnap = hasSnapSdpAttribute(localSdp);
  const remoteSnap = hasSnapSdpAttribute(remoteSdp);
  return {
    localSnap,
    remoteSnap,
    snapNegotiated: localSnap && remoteSnap,
  };
}

/**
 * Encode a compact manual WebRTC SDP token (`MF-OFFER-...` or `MF-ANSWER-...`).
 * Preserves all SDP lines verbatim, including SNAP `a=sctp-init` attributes.
 */
export function encodeManualToken(prefix: 'MF-OFFER-' | 'MF-ANSWER-', payload: ManualTokenPayloadInput): string {
  if (prefix !== 'MF-OFFER-' && prefix !== 'MF-ANSWER-') {
    throw new Error(t('uiFront.net.p2p.invalidTokenPrefix', { prefix }, `Invalid manual token prefix: ${prefix}`));
  }
  const normalizedPayload =
    payload &&
    typeof payload === 'object' &&
    payload.sdp &&
    typeof payload.sdp === 'object' &&
    typeof payload.sdp.sdp === 'string'
      ? { ...payload, sdp: payload.sdp.sdp }
      : payload;
  const json = JSON.stringify({ v: 1, ...normalizedPayload });
  return `${prefix}${utf8ToBase64Url(json)}`;
}

/**
 * Decode and validate a manual WebRTC SDP token (`MF-OFFER-...` or `MF-ANSWER-...`).
 */
export function decodeManualToken(
  token: string,
  expectedPrefix: 'MF-OFFER-' | 'MF-ANSWER-' | null = null
): DecodedManualToken {
  const cleaned = String(token ?? '').replace(/\s+/g, '');
  let kind: 'offer' | 'answer';
  let prefix: 'MF-OFFER-' | 'MF-ANSWER-';

  if (cleaned.startsWith('MF-OFFER-')) {
    kind = 'offer';
    prefix = 'MF-OFFER-';
  } else if (cleaned.startsWith('MF-ANSWER-')) {
    kind = 'answer';
    prefix = 'MF-ANSWER-';
  } else {
    throw new Error(
      t(
        'uiFront.net.p2p.invalidInviteToken',
        undefined,
        'Invalid invite token: expected an MF-OFFER- or MF-ANSWER- token'
      )
    );
  }

  if (expectedPrefix && prefix !== expectedPrefix) {
    throw new Error(
      t(
        'uiFront.net.p2p.expectedTokenPrefix',
        { expected: expectedPrefix, got: prefix },
        `Expected ${expectedPrefix} token, got ${prefix}`
      )
    );
  }

  const encodedBody = cleaned.slice(prefix.length);
  if (!encodedBody) {
    throw new Error(t('uiFront.net.p2p.emptyInviteToken', undefined, 'Invite token is empty'));
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(base64UrlToUtf8(encodedBody)) as Record<string, unknown>;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(t('uiFront.net.p2p.corruptInviteToken', { detail }, `Corrupt invite token: ${detail}`));
  }

  if (!parsed || parsed.v !== 1 || typeof parsed.sdp !== 'string' || !parsed.peerId || !parsed.id) {
    throw new Error(t('uiFront.net.p2p.incompleteInviteToken', undefined, 'Incomplete invite token'));
  }

  return {
    kind,
    v: parsed.v,
    id: String(parsed.id),
    peerId: String(parsed.peerId),
    roomCode: parsed.roomCode ? normalizeRoomCode(parsed.roomCode) : '',
    callsign: String(parsed.callsign || 'Commander'),
    sdp: parsed.sdp,
  };
}

/**
 * Wait until RTCPeerConnection finishes gathering ICE candidates or hits timeoutMs.
 */
function waitForIceGathering(
  pc: PeerConnectionLike | null | undefined,
  timeoutMs = MANUAL_ICE_TIMEOUT_MS
): Promise<void> {
  if (!pc || pc.iceGatheringState === 'complete') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let done = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let onState: (() => void) | null = null;
    let onCandidate: ((ev?: { candidate?: unknown }) => void) | null = null;
    const finish = () => {
      if (done) return;
      done = true;
      if (timer !== null) clearTimeout(timer);
      if (onState) pc.removeEventListener?.('icegatheringstatechange', onState);
      if (onCandidate) pc.removeEventListener?.('icecandidate', onCandidate);
      resolve();
    };
    onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    onCandidate = (ev?: { candidate?: unknown }) => {
      if (!ev || ev.candidate == null) finish();
    };
    timer = setTimeout(finish, timeoutMs);
    if (typeof pc.addEventListener === 'function') {
      pc.addEventListener('icegatheringstatechange', onState);
      pc.addEventListener('icecandidate', onCandidate);
    } else {
      const prevCand = pc.onicecandidate;
      pc.onicecandidate = (ev) => {
        if (prevCand) prevCand(ev);
        onCandidate?.(ev);
      };
    }
  });
}

function sanitizeCallsign(raw: unknown): string {
  const clean = String(raw ?? '')
    .trim()
    .slice(0, 20);
  return clean || 'Commander';
}

interface HelloFrame {
  __p2p?: unknown;
  link?: unknown;
  got?: unknown;
}

function parseHello(raw: unknown): HelloFrame | null {
  try {
    const frame = JSON.parse(String(raw)) as HelloFrame | null;
    return frame?.__p2p === 'hello' ? frame : null;
  } catch {
    return null;
  }
}

export function safeEmitStatus<T>(cb: (status: T) => void, status: T): void {
  try {
    cb(status);
  } catch {
    // Ignore listener exceptions
  }
}

export function safeEmitError(cb: (err: Error) => void, err: unknown): void {
  try {
    cb(err instanceof Error ? err : new Error(String(err)));
  } catch {
    // Ignore listener exceptions
  }
}

export class P2PRoom {
  trackers: string[];
  iceServers: RTCIceServer[];
  maxPeers: number;
  pingIntervalMs: number;
  peerTimeoutMs: number;
  reconnectTimeoutMs: number;
  enableBroadcastChannel: boolean;
  enableTrackers: boolean;
  enableSignal: boolean;
  signalUrl: string;
  inMatch: boolean;
  private _hasCustomPC: boolean;
  private _hasCustomWS: boolean;
  private _hasCustomBC: boolean;
  private _hasCustomSignalFetch: boolean;
  private _signalFetch: typeof fetch | null;
  private _createPeerConnection: (cfg: RTCConfiguration) => PeerConnectionLike;
  private _createWebSocket: (url: string) => WebSocketLike;
  private _createBroadcastChannel: (name: string) => BroadcastChannelLike;
  onPeerJoined: (peer: P2PPeerSnapshot) => void;
  onPeerLeft: (peerId: string, reason: string) => void;
  /** Host: a guest moved to a new connection and missed no messages, only snapshots. */
  onPeerResumed: (peerId: string) => void;
  onMessage: (peerId: string, payload: unknown) => void;
  onStatusChange: (status: P2PRoomStatus) => void;
  onReconnectFailed: (info: { reason: string; roomCode?: string }) => void;
  onError: (err: Error) => void;
  role: P2PRole;
  state: P2PState;
  roomCode: string;
  localPeerId: string;
  callsign: string;
  hostPeerId: string | null;
  private _infoHashBinary: string;
  private _infoHashHex: string;
  private _sessionEpoch: number;
  private _manualClose: boolean;
  private _reconnecting: boolean;
  private _reconnectAttempted: boolean;
  private _reconnectState: 'idle' | 'reconnecting' | 'failed';
  private _reconnectAttempts: number;
  private _lastDisconnectReason: string | null;
  private _reconnectTimer: ReturnType<typeof setTimeout> | null;
  private _reconnectAnnounceTimer: ReturnType<typeof setInterval> | null;
  private _matchLoadGraceUntil: number;
  private _joinEnableTrackers: boolean;
  private _peers: Map<string, PeerRecord>;
  /** Connections being set up while the silent one in `_peers` stays in place, by peer. */
  private _replacements: Map<string, PeerRecord>;
  /** Guest: a replacement connection is on its way. */
  private _replacing: boolean;
  /** Guest: the link to the host, kept while a lost connection is made again. */
  private _hostLink: PeerLink | null;
  private _watchTimer: ReturnType<typeof setInterval> | null;
  private _watchedAt: number;
  /** Host: guests seated in the running match. */
  private _guestSeats: number;
  private _healthySeats: number;
  private _seatLostAt: number;
  private _pendingTrackerOffers: Map<string, PendingOfferRecord>;
  private _pendingManualOffers: Map<string, PendingOfferRecord>;
  private _chunkBuffers: Map<string, ChunkBufferEntry>;
  private _chunkSeq: number;
  /** The last frame split into chunks and its chunk frames, reused when it goes to the next peer. */
  private _chunkCacheSource: string | null;
  private _chunkCacheFrames: string[];
  private _pingSeq: number;
  private _bc: BroadcastChannelLike | null;
  private _bcReady: boolean;
  private _bcJoinTimer: ReturnType<typeof setInterval> | null;
  private _trackerSockets: Map<string, TrackerSocketEntry>;
  private _signalIdentity?: PqcHostIdentity;
  private _seatProofs: string[] = [];
  seatProof(slot: number): string | undefined {
    return this._seatProofs[slot];
  }
  private _signalHostSecret: string | null;
  /** The secret this host registers its room with. The same on every try, so a lost reply does no harm. */
  private _signalRoomSecret: string | null;
  /** Offers of the last poll reply. The server keeps them until the next poll names them. */
  private _signalUnackedOffers: Array<{ peerId: string; offerId: string }>;
  /** Offers already taken up, because the server repeats an offer until it is acknowledged. */
  private _signalHandledOffers: Set<string>;
  /** Goes up when signalling stops, so an offer still being made knows it is no longer wanted. */
  private _signalAttempt: number;
  private _signalState: 'idle' | 'connecting' | 'open' | 'error';
  private _signalPollTimer: ReturnType<typeof setTimeout> | null;
  private _signalLobbyPollMs: number;
  /** Host: since when the page is hidden and no offer came. 0 while it is visible. */
  private _signalHiddenSince: number;
  private _signalGuestOffer: { pc: PeerConnectionLike; dc: DataChannelLike; offerId: string; createdAt: number } | null;
  private _pingTimer: ReturnType<typeof setInterval> | null;
  private _lastBackpressureErrorAt: number;

  constructor(opts: P2PRoomOptions = {}) {
    this.trackers = Array.isArray(opts.trackers) ? [...opts.trackers] : [...DEFAULT_TRACKERS];
    this.iceServers = Array.isArray(opts.iceServers) ? [...opts.iceServers] : [...DEFAULT_ICE_SERVERS];
    this.maxPeers = Math.max(1, Math.min(6, Number(opts.maxPeers) || MAX_GUEST_PEERS));
    this.pingIntervalMs = Number(opts.pingIntervalMs) || PING_INTERVAL_MS;
    this.peerTimeoutMs = Number(opts.peerTimeoutMs) || PEER_TIMEOUT_MS;
    this.reconnectTimeoutMs = Math.max(50, Number(opts.reconnectTimeoutMs) || DEFAULT_RECONNECT_TIMEOUT_MS);
    this.enableBroadcastChannel = opts.enableBroadcastChannel !== false;
    this.enableTrackers = opts.enableTrackers !== false;
    this.signalUrl =
      typeof opts.signalUrl === 'string' && opts.signalUrl.trim() ? opts.signalUrl.trim() : DEFAULT_SIGNAL_URL;
    this._hasCustomSignalFetch = typeof opts.signalFetch === 'function';
    this._signalFetch =
      opts.signalFetch ||
      (isTauriRuntime()
        ? createTauriApiFetch()
        : typeof globalThis.fetch === 'function'
          ? globalThis.fetch.bind(globalThis)
          : null);
    this.enableSignal = opts.enableSignal !== undefined ? Boolean(opts.enableSignal) : this.enableTrackers;
    this.inMatch = false;

    // Injectable factories for deterministic testing or custom environments
    this._hasCustomPC = typeof opts.createPeerConnection === 'function';
    this._hasCustomWS = typeof opts.createWebSocket === 'function';
    this._hasCustomBC = typeof opts.createBroadcastChannel === 'function';
    this._createPeerConnection =
      opts.createPeerConnection || ((cfg) => new globalThis.RTCPeerConnection(cfg) as unknown as PeerConnectionLike);
    this._createWebSocket =
      opts.createWebSocket || ((url) => new globalThis.WebSocket(url) as unknown as WebSocketLike);
    this._createBroadcastChannel =
      opts.createBroadcastChannel ||
      ((name) => new globalThis.BroadcastChannel(name) as unknown as BroadcastChannelLike);

    // Public event callbacks
    this.onPeerJoined = opts.onPeerJoined || (() => {});
    this.onPeerLeft = opts.onPeerLeft || (() => {});
    this.onPeerResumed = opts.onPeerResumed || (() => {});
    this.onMessage = opts.onMessage || (() => {});
    this.onStatusChange = opts.onStatusChange || (() => {});
    this.onReconnectFailed = opts.onReconnectFailed || (() => {});
    this.onError = opts.onError || (() => {});

    // Room identity & runtime state
    this.role = 'offline'; // 'offline' | 'host' | 'guest'
    this.state = 'idle'; // 'idle' | 'hosting' | 'joining' | 'connected' | 'closed'
    this.roomCode = '';
    this.localPeerId = generatePeerId();
    this.callsign = 'Commander';
    this.hostPeerId = null;
    this._infoHashBinary = '';
    this._infoHashHex = '';
    this._sessionEpoch = 0;
    this._manualClose = false;
    this._reconnecting = false;
    this._reconnectAttempted = false;
    this._reconnectState = 'idle';
    this._reconnectAttempts = 0;
    this._lastDisconnectReason = null;
    this._reconnectTimer = null;
    this._reconnectAnnounceTimer = null;
    this._matchLoadGraceUntil = 0;
    this._joinEnableTrackers = true;

    // Active & pending WebRTC state
    this._peers = new Map(); // remotePeerId -> PeerRecord
    this._replacements = new Map(); // remotePeerId -> PeerRecord
    this._replacing = false;
    this._hostLink = null;
    this._watchTimer = null;
    this._watchedAt = 0;
    this._guestSeats = 0;
    this._healthySeats = 0;
    this._seatLostAt = 0;
    this._pendingTrackerOffers = new Map(); // offerId -> { pc, dc, createdAt }
    this._pendingManualOffers = new Map(); // manualId -> { pc, dc, createdAt }
    this._chunkBuffers = new Map(); // `${peerId}:${chunkId}` -> { parts, received, total, createdAt }
    this._chunkSeq = 0;
    this._chunkCacheSource = null;
    this._chunkCacheFrames = [];
    this._pingSeq = 0;

    // Signaling handles & timers
    this._bc = null;
    this._bcReady = false;
    this._bcJoinTimer = null;
    this._trackerSockets = new Map(); // url -> { ws, state, intervalSec, reconnectTimer, announceTimer }
    this._signalHostSecret = null;
    this._signalRoomSecret = null;
    this._signalUnackedOffers = [];
    this._signalHandledOffers = new Set();
    this._signalAttempt = 0;
    this._signalState = 'idle';
    this._signalPollTimer = null;
    this._signalLobbyPollMs = SIGNAL_HOST_POLL_LOBBY_MS;
    this._signalHiddenSince = 0;
    this._signalGuestOffer = null;
    this._pingTimer = null;
    this._lastBackpressureErrorAt = 0;
  }

  /** The host passes how many guests hold a seat in the match. */
  setInMatch(inMatch: boolean, guestSeats = this.maxPeers): void {
    const next = Boolean(inMatch);
    this._guestSeats = guestSeats;
    this._healthySeats = guestSeats;
    this._seatLostAt = 0;
    if (next && !this.inMatch) {
      const now = Date.now();
      this._matchLoadGraceUntil = now + MATCH_LOAD_GRACE_MS;
      for (const peer of this._peers.values()) {
        if (peer.open && peer.lastSeen < now) {
          peer.lastSeen = now;
        }
      }
    } else if (!next) {
      this._matchLoadGraceUntil = 0;
    }
    this.inMatch = next;
  }

  setMaxPeers(n: number): void {
    const prev = this.maxPeers;
    const parsed = Math.floor(Number(n));
    this.maxPeers = Math.max(1, Math.min(6, Number.isFinite(parsed) && parsed > 0 ? parsed : MAX_GUEST_PEERS));
    if (this.role === 'host' && !this.inMatch && this.maxPeers > prev) {
      const epoch = this._sessionEpoch;
      for (const entry of this._trackerSockets.values()) {
        if (entry.ws && entry.ws.readyState === 1) {
          void this._announceToTracker(entry, epoch);
        }
      }
      if (this._signalHostSecret) {
        this._triggerSignalHostPollNow(epoch);
      }
    }
  }

  _prepareRoomStart(): number {
    this.close();
    this._manualClose = false;
    this.inMatch = false;
    this._reconnecting = false;
    this._reconnectAttempted = false;
    this._reconnectState = 'idle';
    this._reconnectAttempts = 0;
    this._lastDisconnectReason = null;
    this._matchLoadGraceUntil = 0;
    return ++this._sessionEpoch;
  }

  async _activateRoomSession(
    epoch: number,
    enableTrackers?: boolean
  ): Promise<{ roomCode: string; peerId: string; infoHashHex: string } | null> {
    const hash = await deriveInfoHash(this.roomCode);
    if (epoch !== this._sessionEpoch) return null;
    this._infoHashBinary = hash.binary;
    this._infoHashHex = hash.hex;

    this._startHeartbeat();
    this._startBroadcastChannel(epoch);
    if (this.enableTrackers && enableTrackers !== false) {
      this._startTrackers(epoch);
    }
    if (this._canUseSignal(enableTrackers)) {
      this._startSignal(epoch);
    }

    this._emitStatus();
    return {
      roomCode: this.roomCode,
      peerId: this.localPeerId,
      infoHashHex: this._infoHashHex,
    };
  }

  /**
   * Host a new P2P room with a generated (or provided) MALF-XXXX room code.
   */
  async hostRoom(
    callsign = 'Commander',
    opts: { roomCode?: string; peerId?: string; enableTrackers?: boolean } = {}
  ): Promise<{ roomCode: string; peerId: string; infoHashHex: string } | null> {
    const epoch = this._prepareRoomStart();

    const requestedCode = opts.roomCode ? normalizeRoomCode(opts.roomCode) : generateRoomCode();
    if (!isValidRoomCode(requestedCode)) {
      const err = new Error(
        t(
          'uiFront.net.p2p.invalidRoomCode',
          { code: String(opts.roomCode ?? '') },
          `Invalid room code: ${opts.roomCode}`
        )
      );
      this._emitError(err);
      throw err;
    }

    this.role = 'host';
    this.state = 'hosting';
    this.callsign = sanitizeCallsign(callsign);
    this.roomCode = requestedCode;
    this.localPeerId = opts.peerId || generatePeerId();
    this.hostPeerId = this.localPeerId;

    // A scoped host identity signs signaling requests and private slot capabilities.
    // Pre-sign before opening the room so match launch can remain synchronous.
    if ((await detectWebCryptoPqcSupport()).mlDsa65) {
      const identity = await generateHostPqcIdentity();
      const proofs = await Promise.all(
        Array.from({ length: MAX_GUEST_PEERS + 1 }, async (_, slot) => {
          const auth = await signHostAction(identity, 'seat-v1:' + slot, requestedCode);
          return [auth.timestamp, auth.nonce, auth.signature].join('.');
        })
      );
      if (epoch !== this._sessionEpoch) return null;
      this._signalIdentity = identity;
      this._seatProofs = proofs;
    }
    if (epoch !== this._sessionEpoch) return null;
    return this._activateRoomSession(epoch, opts.enableTrackers);
  }

  /**
   * Join an existing P2P room by code (`MALF-XXXX` or 4-char suffix `XXXX`).
   */
  async joinRoom(
    roomCode: string,
    callsign = 'Commander',
    opts: { peerId?: string; enableTrackers?: boolean } = {}
  ): Promise<{ roomCode: string; peerId: string; infoHashHex: string } | null> {
    const epoch = this._prepareRoomStart();
    this._joinEnableTrackers = opts.enableTrackers !== false;

    const norm = normalizeRoomCode(roomCode);
    if (!isValidRoomCode(norm)) {
      const err = new Error(
        t(
          'uiFront.net.p2p.invalidRoomCodeFormat',
          { code: roomCode },
          `Invalid room code "${roomCode}". Expected format MALF-XXXX.`
        )
      );
      this._emitError(err);
      throw err;
    }

    this.role = 'guest';
    this.state = 'joining';
    this.callsign = sanitizeCallsign(callsign);
    this.roomCode = norm;
    this.localPeerId = opts.peerId || generatePeerId();
    this.hostPeerId = null;

    return this._activateRoomSession(epoch, opts.enableTrackers);
  }

  /**
   * Send an application message to a specific peer.
   */
  send(peerId: string, msg: unknown, opts?: SendFrameOptions): boolean {
    const peer = this._peers.get(peerId);
    if (!peer || !peer.open || !peer.dc || peer.dc.readyState !== 'open') {
      return false;
    }
    return this._sendFrame(peer, { __p2p: 'app', payload: msg }, opts);
  }

  /**
   * Broadcast an application message to all connected peers (optionally excluding one).
   * Serializes the frame once across all recipients.
   */
  broadcast(msg: unknown, excludePeerId: string | null = null, opts?: SendFrameOptions): number {
    let serialized: string | null = null;
    let sent = 0;
    for (const [peerId, peer] of this._peers) {
      if (peerId === excludePeerId) continue;
      if (peer.open && peer.dc && peer.dc.readyState === 'open') {
        if (serialized === null) {
          try {
            serialized = JSON.stringify({ __p2p: 'app', payload: msg });
          } catch (err) {
            this._emitError(err);
            return 0;
          }
        }
        if (this._sendFrame(peer, serialized, opts)) {
          sent++;
        }
      }
    }
    return sent;
  }

  /**
   * Broadcast a pre-serialized `{ __p2p: 'app', payload: ... }` frame string to all connected
   * peers without re-serializing per peer.
   */
  broadcastSerialized(serializedFrame: string, excludePeerId: string | null = null, opts?: SendFrameOptions): number {
    if (typeof serializedFrame !== 'string') return 0;
    let sent = 0;
    for (const [peerId, peer] of this._peers) {
      if (peerId === excludePeerId) continue;
      if (peer.open && peer.dc && peer.dc.readyState === 'open') {
        if (this._sendFrame(peer, serializedFrame, opts)) {
          sent++;
        }
      }
    }
    return sent;
  }

  /**
   * Send a pre-serialized `{ __p2p: 'app', payload: ... }` frame string to one peer.
   */
  sendSerialized(peerId: string, serializedFrame: string, opts?: SendFrameOptions): boolean {
    if (typeof serializedFrame !== 'string') return false;
    const peer = this._peers.get(peerId);
    if (!peer || !peer.open || !peer.dc || peer.dc.readyState !== 'open') {
      return false;
    }
    return this._sendFrame(peer, serializedFrame, opts);
  }

  readonly unorderedSnapshots = true;

  /** Encode each baseline group once and reuse its binary frames for recipients that got the same last snapshot. */
  sendSnapshotGroup(ids: string[], snap: NetSnapshot, opts?: SendFrameOptions): { delivered: string[]; bytes: number } {
    const delivered: string[] = [];
    if (this.role !== 'host' || ids.length === 0) return { delivered, bytes: 0 };
    const encoded = encodeBinarySnapshot(snap);
    if (!encoded) return { delivered, bytes: 0 };
    // A full snapshot stands alone, so that it can repair a guest whose stream broke.
    const delta = snap as { delta?: boolean; baseNetSeq?: number };
    const baseSeq = delta.delta ? (delta.baseNetSeq ?? 0) : 0;
    const packed = new Map<Uint8Array | undefined, { frames: Uint8Array<ArrayBuffer>[]; bytes: number }>();
    let largest = 0;
    for (const id of ids) {
      const peer = this._peers.get(id);
      // A final packet must arrive even when the host has stopped ticking.
      const dc = !snap.gameOver && peer?.snapshotDc?.readyState === 'open' ? peer.snapshotDc : peer?.dc;
      if (!peer?.open || !dc || dc.readyState !== 'open') continue;
      const buffered = dc.bufferedAmount || 0;
      if (buffered > 0 && buffered >= (opts?.maxBufferedBytes ?? CHANNEL_MAX_BUFFERED_BYTES)) continue;
      const previous = baseSeq ? peer.dictionaries?.get(baseSeq) : undefined;
      let message = packed.get(previous);
      if (!message) {
        const frames =
          snapshotFrames(
            packSnapshotBytes(encoded, previous),
            SNAPSHOT_CODEC_VERSION,
            snap.netSeq,
            previous ? baseSeq : 0
          ) ?? [];
        message = { frames, bytes: frames.reduce((n, part) => n + part.byteLength, 0) };
        packed.set(previous, message);
      }
      if (!message.bytes || buffered + message.bytes > CHANNEL_MAX_BUFFERED_BYTES) continue;
      largest = Math.max(largest, message.bytes);
      try {
        for (const frame of message.frames) dc.send(frame.buffer);
        // Not after a failed send: the guest then still holds the one before.
        rememberSnapshot(peer, snap.netSeq ?? 0, encoded);
        delivered.push(id);
      } catch (err) {
        this._emitSendError(err, Boolean(opts?.silentOnBackpressure));
      }
    }
    return { delivered, bytes: largest };
  }

  /**
   * Current SCTP DataChannel buffered byte count for a peer (0 when unavailable or closed).
   */
  getPeerBufferedAmount(peerId: string): number {
    const dc = this._peers.get(peerId)?.dc;
    if (!dc || dc.readyState !== 'open') return 0;
    const n = dc.bufferedAmount;
    return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0;
  }

  /**
   * True when a peer's DataChannel is closed or already holds at least `thresholdBytes` queued.
   */
  isPeerBackpressured(peerId: string, thresholdBytes = SNAPSHOT_BACKPRESSURE_BYTES): boolean {
    const peer = this._peers.get(peerId);
    if (!peer || !peer.open || !peer.dc || peer.dc.readyState !== 'open') return true;
    return this.getPeerBufferedAmount(peerId) >= thresholdBytes;
  }

  /**
   * True while a guest is actively attempting to re-establish its host link.
   */
  isReconnecting(): boolean {
    return this._reconnecting;
  }

  /**
   * Host/Guest: notify and cleanly disconnect a single peer.
   */
  disconnectPeer(peerId: string, reason = 'kicked'): boolean {
    const peer = this._peers.get(peerId);
    if (!peer) return false;
    if (peer.open && peer.dc && peer.dc.readyState === 'open') {
      this._sendRaw(peer, { __p2p: 'bye', reason });
    }
    this._removePeer(peerId, reason);
    return true;
  }

  /**
   * Guest: manually trigger a reconnect attempt to the current `roomCode` (both in-lobby and in-match).
   */
  reconnect(): boolean {
    if (this.role !== 'guest' || !this.roomCode) return false;
    if (this.hostPeerId && this._peers.get(this.hostPeerId)?.open) return true;
    if (this._reconnecting) return true;
    this._manualClose = false;
    this._reconnectAttempted = false;
    if (!this._pingTimer) {
      this._startHeartbeat();
    }
    // Clear any stale half-open peer handles before reconnecting
    this._disposeAllPeers();
    this._startGuestReconnect(this.hostPeerId || 'host', 'manual_reconnect');
    return true;
  }

  /**
   * For Guests: send an application message directly to the Host.
   */
  sendToHost(msg: unknown): boolean {
    if (this.role !== 'guest' || !this.hostPeerId) return false;
    return this.send(this.hostPeerId, msg);
  }

  /**
   * Return snapshots of all currently open connected peers.
   */
  getPeers(): P2PPeerSnapshot[] {
    const list: P2PPeerSnapshot[] = [];
    for (const peer of this._peers.values()) {
      if (!peer.open) continue;
      list.push({
        peerId: peer.peerId,
        callsign: peer.callsign,
        role: peer.role,
        rttMs: peer.rttMs,
        connectedAt: peer.connectedAt,
        transport: peer.transport,
        dataChannelOpenMs: peer.dataChannelOpenMs ?? null,
        snapNegotiated: Boolean(peer.snapNegotiated),
      });
    }
    return list;
  }

  /**
   * Get measured RTT in ms (for a specific peer, or to host for guest, or average for host).
   */
  getRttMs(peerId: string | null = null): number | null {
    if (peerId) {
      return this._peers.get(peerId)?.rttMs ?? null;
    }
    if (this.role === 'guest') {
      return this.hostPeerId ? (this._peers.get(this.hostPeerId)?.rttMs ?? null) : null;
    }
    let sum = 0;
    let count = 0;
    for (const peer of this._peers.values()) {
      if (peer.open && typeof peer.rttMs === 'number') {
        sum += peer.rttMs;
        count++;
      }
    }
    return count > 0 ? Math.round(sum / count) : null;
  }

  /**
   * Current transport status snapshot for HUD/Lobby badges.
   */
  getStatus(): P2PRoomStatus {
    let trackerOpen = 0;
    for (const entry of this._trackerSockets.values()) {
      if (entry.state === 'open') trackerOpen++;
    }
    const openPeersList: PeerRecord[] = [];
    for (const peer of this._peers.values()) {
      if (peer.open) openPeersList.push(peer);
    }
    const openPeers = openPeersList.length;
    const snapNegotiated = openPeersList.some((p) => Boolean(p.snapNegotiated));
    const openLatencies = openPeersList
      .map((p) => p.dataChannelOpenMs)
      .filter((ms): ms is number => typeof ms === 'number' && Number.isFinite(ms));
    const dataChannelOpenMs =
      openLatencies.length > 0
        ? Math.round(openLatencies.reduce((sum, ms) => sum + ms, 0) / openLatencies.length)
        : null;
    const hasPending =
      this._peers.size > 0 ||
      this._pendingManualOffers.size > 0 ||
      this._pendingTrackerOffers.size > 0 ||
      this._signalGuestOffer !== null;
    const connectionPhase =
      openPeers > 0 ? 'connected' : this._reconnecting ? 'reconnecting' : hasPending ? 'negotiating' : this.state;
    const signalActive = this._canUseSignal();

    return {
      state: this.state,
      connectionPhase,
      role: this.role,
      roomCode: this.roomCode,
      localPeerId: this.localPeerId,
      hostPeerId: this.hostPeerId,
      peerCount: openPeers,
      trackerConnectedCount: trackerOpen + (this._signalState === 'open' ? 1 : 0),
      trackerTotalCount: (this.enableTrackers ? this.trackers.length : 0) + (signalActive ? 1 : 0),
      broadcastReady: this._bcReady,
      rttMs: this.getRttMs(),
      snapNegotiated,
      dataChannelOpenMs,
      reconnecting: this._reconnecting,
      reconnectState: this._reconnectState,
      reconnectAttempts: this._reconnectAttempts,
      lastDisconnectReason: this._lastDisconnectReason,
    };
  }

  // =========================================================================
  // Layer 3: Direct Manual SDP Token Fallback (Air-Gapped / Firewall-Proof)
  // =========================================================================

  /**
   * Host creates a compact self-contained `MF-OFFER-...` token after gathering ICE.
   */
  async createManualInviteToken(
    opts: { iceTimeoutMs?: number; callsign?: string; enableTrackers?: boolean } = {}
  ): Promise<string> {
    const iceTimeoutMs = Number(opts.iceTimeoutMs) || MANUAL_ICE_TIMEOUT_MS;
    if (this.role === 'offline') {
      await this.hostRoom(opts.callsign || this.callsign, {
        enableTrackers: opts.enableTrackers ?? false,
      });
    }
    if (this.role !== 'host') {
      throw new Error(
        t('uiFront.net.p2p.hostOnlyCreateInvite', undefined, 'Only the room host can create manual invite tokens')
      );
    }
    if (this._activeOrConnectingPeerCount() >= this.maxPeers) {
      throw new Error(
        t('uiFront.net.p2p.roomFullGuests', { max: this.maxPeers }, `Room is full (max ${this.maxPeers} guest peers)`)
      );
    }

    const epoch = this._sessionEpoch;
    const manualId = randomFromAlphabet(8, PEER_ID_ALPHABET);
    const pc = this._createPeerConnection({ iceServers: this.iceServers });
    const dc = pc.createDataChannel(DATA_CHANNEL_LABEL, { ordered: true });

    const offerCreatedAt = Date.now();
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceGathering(pc, iceTimeoutMs);

    if (epoch !== this._sessionEpoch) {
      try {
        dc.close();
      } catch {}
      try {
        pc.close();
      } catch {}
      throw new Error(
        t('uiFront.net.p2p.roomClosedCreatingInvite', undefined, 'Room closed while generating manual invite token')
      );
    }

    const localSdp = pc.localDescription?.sdp || offer.sdp || '';
    this._pendingManualOffers.set(manualId, { pc, dc, createdAt: Date.now(), offerCreatedAt, localSdp });

    return encodeManualToken('MF-OFFER-', {
      id: manualId,
      peerId: this.localPeerId,
      roomCode: this.roomCode,
      callsign: this.callsign,
      sdp: localSdp,
    });
  }

  /**
   * Guest accepts a Host's `MF-OFFER-...` token and returns an `MF-ANSWER-...` token.
   */
  async acceptManualOfferToken(
    offerToken: string,
    opts: { iceTimeoutMs?: number; callsign?: string; peerId?: string } = {}
  ): Promise<string> {
    const iceTimeoutMs = Number(opts.iceTimeoutMs) || MANUAL_ICE_TIMEOUT_MS;
    const decoded = decodeManualToken(offerToken, 'MF-OFFER-');

    if (this.role !== 'guest' || (decoded.roomCode && this.roomCode !== decoded.roomCode)) {
      this.close();
      this._manualClose = false;
      this.inMatch = false;
      this._sessionEpoch++;
      this.role = 'guest';
      this.state = 'joining';
      this.callsign = sanitizeCallsign(opts.callsign || this.callsign);
      this.roomCode = decoded.roomCode || generateRoomCode();
      this.localPeerId = opts.peerId || generatePeerId();
      this._startHeartbeat();
    }

    const epoch = this._sessionEpoch;
    this.hostPeerId = decoded.peerId;

    const offerCreatedAt = Date.now();
    const pc = this._createPeerConnection({ iceServers: this.iceServers });
    const peer = this._registerPeer(decoded.peerId, {
      pc,
      dc: null,
      role: 'host',
      callsign: decoded.callsign,
      transport: 'manual',
      offerCreatedAt,
      handshakeStartedAt: offerCreatedAt,
      remoteSdp: decoded.sdp,
    });

    pc.ondatachannel = (ev) => {
      if (epoch !== this._sessionEpoch) return;
      if (ev?.channel) {
        this._attachDataChannel(peer, ev.channel);
      }
    };

    await pc.setRemoteDescription({ type: 'offer', sdp: decoded.sdp });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitForIceGathering(pc, iceTimeoutMs);

    if (epoch !== this._sessionEpoch) {
      this._removePeer(decoded.peerId, 'closed');
      throw new Error(
        t('uiFront.net.p2p.roomClosedAcceptingOffer', undefined, 'Room closed while accepting manual offer token')
      );
    }

    const localSdp = pc.localDescription?.sdp || answer.sdp || '';
    peer.localSdp = localSdp;
    if (!peer.open) {
      peer.handshakeStartedAt = Date.now();
    }
    this._updatePeerSnapTelemetry(peer);
    this._emitStatus();
    return encodeManualToken('MF-ANSWER-', {
      id: decoded.id,
      peerId: this.localPeerId,
      roomCode: this.roomCode,
      callsign: this.callsign,
      sdp: localSdp,
    });
  }

  /**
   * Host completes the manual handshake using the Guest's `MF-ANSWER-...` token.
   */
  async completeManualAnswerToken(
    answerToken: string
  ): Promise<{ peerId: string; callsign: string; duplicate?: boolean }> {
    if (this.role !== 'host') {
      throw new Error(
        t('uiFront.net.p2p.hostOnlyCompleteAnswer', undefined, 'Only the room host can complete a manual answer token')
      );
    }
    const decoded = decodeManualToken(answerToken, 'MF-ANSWER-');
    const pending = this._pendingManualOffers.get(decoded.id);
    if (!pending) {
      throw new Error(
        t('uiFront.net.p2p.unknownInviteTokenId', undefined, 'Unknown or expired manual invite token ID')
      );
    }
    this._pendingManualOffers.delete(decoded.id);

    if (this._peers.has(decoded.peerId)) {
      try {
        pending.dc?.close();
      } catch {}
      try {
        pending.pc?.close();
      } catch {}
      return { peerId: decoded.peerId, callsign: decoded.callsign, duplicate: true };
    }
    if (this._activeOrConnectingPeerCount() >= this.maxPeers) {
      try {
        pending.dc?.close();
      } catch {}
      try {
        pending.pc?.close();
      } catch {}
      throw new Error(t('uiFront.net.p2p.roomFull', undefined, 'Room is full'));
    }

    const handshakeStartedAt = Date.now();
    const peer = this._registerPeer(decoded.peerId, {
      pc: pending.pc,
      dc: pending.dc,
      role: 'guest',
      callsign: decoded.callsign,
      transport: 'manual',
      offerCreatedAt: pending.offerCreatedAt,
      handshakeStartedAt,
      localSdp: pending.localSdp,
      remoteSdp: decoded.sdp,
    });
    this._attachDataChannel(peer, pending.dc);

    await pending.pc.setRemoteDescription({ type: 'answer', sdp: decoded.sdp });
    this._updatePeerSnapTelemetry(peer);
    this._emitStatus();
    return { peerId: decoded.peerId, callsign: decoded.callsign };
  }

  /**
   * Gracefully shut down all peer connections, trackers, BroadcastChannel, and timers.
   */
  close(): void {
    this._manualClose = true;
    this._reconnecting = false;
    this._reconnectAttempted = false;
    this._reconnectState = 'idle';
    this._reconnectAttempts = 0;
    this._lastDisconnectReason = null;
    this._matchLoadGraceUntil = 0;
    this.inMatch = false;
    this._hostLink = null;
    this._sessionEpoch++;

    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this._reconnectAnnounceTimer) {
      clearInterval(this._reconnectAnnounceTimer);
      this._reconnectAnnounceTimer = null;
    }
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
    if (this._watchTimer) {
      clearInterval(this._watchTimer);
      this._watchTimer = null;
    }
    if (this._bcJoinTimer) {
      clearInterval(this._bcJoinTimer);
      this._bcJoinTimer = null;
    }

    // Notify & close active peers
    for (const peer of this._peers.values()) {
      if (peer.open && peer.dc && peer.dc.readyState === 'open') {
        try {
          peer.dc.send(JSON.stringify({ __p2p: 'bye', reason: 'room_closed' }));
        } catch {}
      }
    }
    this._disposeAllPeers();

    // Close pending manual offers (pending tracker offers are closed by _leaveAndCloseTrackers below)
    for (const pending of this._pendingManualOffers.values()) {
      try {
        pending.dc?.close();
      } catch {}
      try {
        pending.pc?.close();
      } catch {}
    }
    this._pendingManualOffers.clear();

    this._chunkBuffers.clear();

    // Close BroadcastChannel
    if (this._bc) {
      try {
        this._bc.close();
      } catch {}
      this._bc = null;
    }
    this._bcReady = false;

    // Announce 'stopped' and close all tracker WebSockets & first-party signal polling
    this._leaveAndCloseTrackers();
    this._stopSignal(true);

    const wasActive = this.role !== 'offline';
    this.role = 'offline';
    this.state = 'idle';
    this.roomCode = '';
    this.hostPeerId = null;
    this._infoHashBinary = '';
    this._infoHashHex = '';

    if (wasActive) {
      this._emitStatus();
    }
  }

  // =========================================================================
  // Layer 2: Same-Origin BroadcastChannel Instant WebRTC Signaling
  // =========================================================================

  _startBroadcastChannel(epoch: number): void {
    if (!this.enableBroadcastChannel) return;
    if (typeof globalThis.BroadcastChannel === 'undefined' && !this._hasCustomBC) {
      return;
    }
    try {
      const chName = `${BC_PREFIX}${this.roomCode}`;
      const bc = this._createBroadcastChannel(chName);
      if (!bc) return;
      this._bc = bc;
      this._bcReady = true;

      bc.onmessage = (ev) => {
        if (epoch !== this._sessionEpoch) return;
        const rawMsg = ev && 'data' in ev ? ev.data : ev;
        if (!rawMsg || typeof rawMsg !== 'object') return;
        const msg = rawMsg as BroadcastSignalMsg;
        if (msg.roomCode !== this.roomCode) return;
        if (msg.from === this.localPeerId) return;
        if (msg.to && msg.to !== this.localPeerId) return;
        void this._handleBroadcastSignal(msg, epoch);
      };

      if (this.role === 'host') {
        this._postBC({
          sig: 'bc_host_ready',
          roomCode: this.roomCode,
          from: this.localPeerId,
          callsign: this.callsign,
        });
      } else if (this.role === 'guest') {
        this._ensureBcGuestJoinTimer(epoch);
      }
    } catch {
      this._bcReady = false;
    }
  }

  _postBC(msg: unknown): void {
    if (!this._bc) return;
    try {
      this._bc.postMessage(msg);
    } catch {
      // Ignore BroadcastChannel closed errors
    }
  }

  async _handleBroadcastSignal(msg: BroadcastSignalMsg, epoch: number): Promise<void> {
    try {
      if (this.role === 'host') {
        if (msg.sig === 'bc_join') {
          const guestId = msg.from;
          if (!guestId) return;
          const existing = this._peers.get(guestId);
          if (existing) {
            if (!this._canSupersedeStalePeer(existing)) return;
            this._supersedeStalePeer(guestId, 'reconnecting_peer');
          }
          if (this._activeOrConnectingPeerCount() >= this.maxPeers) return;

          const offerCreatedAt = Date.now();
          const pc = this._createPeerConnection({ iceServers: this.iceServers });
          const dc = pc.createDataChannel(DATA_CHANNEL_LABEL, { ordered: true });
          const peer = this._registerPeer(guestId, {
            pc,
            dc,
            role: 'guest',
            callsign: sanitizeCallsign(msg.callsign),
            transport: 'broadcast',
            offerCreatedAt,
            handshakeStartedAt: offerCreatedAt,
          });
          this._attachDataChannel(peer, dc);
          this._bindBroadcastIce(pc, epoch, guestId);

          const offer = await pc.createOffer();
          if (epoch !== this._sessionEpoch || !this._peers.has(guestId)) return;
          await pc.setLocalDescription(offer);
          if (epoch !== this._sessionEpoch || !this._peers.has(guestId)) return;

          const localSdp = pc.localDescription?.sdp || offer.sdp || '';
          peer.localSdp = localSdp;
          this._updatePeerSnapTelemetry(peer);

          this._postBC({
            sig: 'bc_offer',
            roomCode: this.roomCode,
            from: this.localPeerId,
            to: guestId,
            callsign: this.callsign,
            sdp: { type: (pc.localDescription?.type || 'offer') as RTCSdpType, sdp: localSdp },
          });
        } else if (msg.sig === 'bc_answer' && msg.from && msg.sdp) {
          const peer = this._peers.get(msg.from);
          if (!peer || !peer.pc || peer.pc.signalingState === 'stable') return;
          if (msg.callsign) peer.callsign = sanitizeCallsign(msg.callsign);
          peer.remoteSdp = msg.sdp?.sdp || peer.remoteSdp;
          if (!peer.open) {
            peer.handshakeStartedAt = Date.now();
          }
          await peer.pc.setRemoteDescription(msg.sdp);
          this._updatePeerSnapTelemetry(peer);
          await this._flushPendingIce(peer);
        }
      } else if (this.role === 'guest') {
        if (msg.sig === 'bc_host_ready') {
          if (!this.hostPeerId || !this._peers.get(this.hostPeerId)?.open) {
            this._postBC({
              sig: 'bc_join',
              roomCode: this.roomCode,
              from: this.localPeerId,
              callsign: this.callsign,
            });
          }
        } else if (msg.sig === 'bc_offer' && msg.sdp) {
          const hostId = msg.from;
          if (!hostId) return;
          if (this.hostPeerId && this._peers.has(this.hostPeerId)) return;
          if (this._peers.has(hostId)) return;

          this.hostPeerId = hostId;
          const offerCreatedAt = Date.now();
          const pc = this._createPeerConnection({ iceServers: this.iceServers });
          const peer = this._registerPeer(hostId, {
            pc,
            dc: null,
            role: 'host',
            callsign: sanitizeCallsign(msg.callsign),
            transport: 'broadcast',
            offerCreatedAt,
            handshakeStartedAt: offerCreatedAt,
            remoteSdp: msg.sdp?.sdp || '',
          });

          pc.ondatachannel = (ev) => {
            if (epoch !== this._sessionEpoch) return;
            if (ev?.channel) this._attachDataChannel(peer, ev.channel);
          };

          this._bindBroadcastIce(pc, epoch, hostId);

          await pc.setRemoteDescription(msg.sdp);
          if (epoch !== this._sessionEpoch || !this._peers.has(hostId)) return;
          await this._flushPendingIce(peer);

          const answer = await pc.createAnswer();
          if (epoch !== this._sessionEpoch || !this._peers.has(hostId)) return;
          await pc.setLocalDescription(answer);
          if (epoch !== this._sessionEpoch || !this._peers.has(hostId)) return;

          const localSdp = pc.localDescription?.sdp || answer.sdp || '';
          peer.localSdp = localSdp;
          this._updatePeerSnapTelemetry(peer);

          this._postBC({
            sig: 'bc_answer',
            roomCode: this.roomCode,
            from: this.localPeerId,
            to: hostId,
            callsign: this.callsign,
            sdp: { type: (pc.localDescription?.type || 'answer') as RTCSdpType, sdp: localSdp },
          });
        }
      }
      if (msg.sig === 'bc_ice' && msg.candidate && msg.from) {
        const peer = this._peers.get(msg.from);
        if (peer) await this._addOrQueueIce(peer, msg.candidate);
      }
    } catch (err) {
      this._emitError(err);
    }
  }

  _bindBroadcastIce(pc: PeerConnectionLike, epoch: number, targetPeerId: string): void {
    pc.onicecandidate = (ev) => {
      if (epoch !== this._sessionEpoch || !ev?.candidate) return;
      const cand = typeof ev.candidate.toJSON === 'function' ? ev.candidate.toJSON() : ev.candidate;
      this._postBC({
        sig: 'bc_ice',
        roomCode: this.roomCode,
        from: this.localPeerId,
        to: targetPeerId,
        candidate: cand,
      });
    };
  }

  async _addOrQueueIce(peer: PeerRecord, candidate: unknown): Promise<void> {
    if (!peer || !peer.pc) return;
    if (peer.pc.remoteDescription) {
      try {
        await peer.pc.addIceCandidate(candidate);
      } catch {
        // Ignore stale or incompatible ICE candidates
      }
    } else {
      peer.pendingIce.push(candidate);
    }
  }

  async _flushPendingIce(peer: PeerRecord): Promise<void> {
    if (!peer || !peer.pc || !peer.pendingIce.length) return;
    const queued = peer.pendingIce.splice(0, peer.pendingIce.length);
    for (const candidate of queued) {
      try {
        await peer.pc.addIceCandidate(candidate);
      } catch {
        // Ignore stale candidates
      }
    }
  }

  // =========================================================================
  // Layer 1: Public WebTorrent WSS Trackers (Internet & LAN, Zero Backend)
  // =========================================================================

  _startTrackers(epoch: number): void {
    if (!this.trackers.length) return;
    if (typeof globalThis.WebSocket === 'undefined' && !this._hasCustomWS) {
      return;
    }
    for (const url of this.trackers) {
      this._connectTracker(url, epoch, 0);
    }
  }

  _connectTracker(url: string, epoch: number, attempt: number): void {
    if (epoch !== this._sessionEpoch) return;
    // Guest already connected to host doesn't need tracker sockets anymore
    if (this.role === 'guest' && this.hostPeerId && this._peers.get(this.hostPeerId)?.open) {
      return;
    }

    const entry: TrackerSocketEntry = {
      url,
      ws: null,
      state: 'connecting',
      intervalSec: 20,
      reconnectTimer: null,
      announceTimer: null,
    };
    this._trackerSockets.set(url, entry);

    let ws: WebSocketLike;
    try {
      ws = this._createWebSocket(url);
    } catch {
      entry.state = 'error';
      this._scheduleTrackerReconnect(url, epoch, attempt + 1);
      return;
    }
    entry.ws = ws;

    ws.onopen = () => {
      if (epoch !== this._sessionEpoch) {
        try {
          ws.close();
        } catch {}
        return;
      }
      entry.state = 'open';
      this._emitStatus();
      void this._announceToTracker(entry, epoch);
    };

    ws.onmessage = (ev) => {
      if (epoch !== this._sessionEpoch) return;
      let data: TrackerSignalMsg;
      try {
        data = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)) as TrackerSignalMsg;
      } catch {
        return;
      }
      void this._handleTrackerMessage(entry, data, epoch);
    };

    ws.onerror = () => {
      if (epoch !== this._sessionEpoch) return;
      entry.state = 'error';
      this._emitStatus();
    };

    ws.onclose = () => {
      if (epoch !== this._sessionEpoch) return;
      if (entry.announceTimer) {
        clearTimeout(entry.announceTimer);
        entry.announceTimer = null;
      }
      entry.state = 'closed';
      this._emitStatus();
      this._scheduleTrackerReconnect(url, epoch, attempt + 1);
    };
  }

  _scheduleTrackerReconnect(url: string, epoch: number, attempt: number): void {
    if (epoch !== this._sessionEpoch) return;
    if (this.role === 'guest' && this.hostPeerId && this._peers.get(this.hostPeerId)?.open) return;
    if (attempt > 6) return; // Gracefully give up on dead trackers after backoff

    const entry = this._trackerSockets.get(url);
    if (!entry) return;
    const delayMs = Math.min(30000, 2000 * Math.pow(1.7, attempt));
    entry.reconnectTimer = setTimeout(() => {
      if (epoch !== this._sessionEpoch) return;
      this._connectTracker(url, epoch, attempt);
    }, delayMs);
  }

  async _announceToTracker(entry: TrackerSocketEntry, epoch: number): Promise<void> {
    if (epoch !== this._sessionEpoch) return;
    if (!entry.ws || entry.ws.readyState !== 1) return; // WebSocket.OPEN === 1

    // Prune expired pending tracker offers
    const now = Date.now();
    for (const [offerId, pending] of this._pendingTrackerOffers) {
      if (now - pending.createdAt > TRACKER_OFFER_TTL_MS) {
        this._pendingTrackerOffers.delete(offerId);
        try {
          pending.dc?.close();
        } catch {}
        try {
          pending.pc?.close();
        } catch {}
      }
    }

    if (this.role === 'guest' && this.hostPeerId && this._peers.get(this.hostPeerId)?.open) {
      return;
    }

    let offers: Array<{ offer_id: string; offer: { type: 'offer'; sdp: string } }> = [];
    if (this.role === 'host') {
      const slotsLeft = Math.max(0, this.maxPeers - this._activeOrConnectingPeerCount());
      const offerCount = Math.min(slotsLeft, 6);
      if (offerCount > 0) {
        offers = await this._createTrackerOffers(offerCount, 'H:', epoch);
      }
    } else if (this.role === 'guest') {
      // Announce up to 6 parallel G: offers so when multiple guests join simultaneously,
      // the WebTorrent tracker's random peer fan-out delivers at least one offer to the Host
      // on the very first announce instead of hitting only other guests.
      offers = await this._createTrackerOffers(6, 'G:', epoch);
    }

    if (epoch !== this._sessionEpoch || !entry.ws || entry.ws.readyState !== 1) return;

    const payload: Record<string, unknown> = {
      action: 'announce',
      info_hash: this._infoHashBinary,
      peer_id: this.localPeerId,
      numwant: this.role === 'host' ? Math.max(this.maxPeers, 10) : 6,
      uploaded: 0,
      downloaded: 0,
      left: this.role === 'host' ? 0 : 1,
    };
    if (offers.length > 0) {
      payload.offers = offers;
    }

    try {
      entry.ws.send(JSON.stringify(payload));
    } catch {
      // Individual tracker send failure is non-fatal
    }

    const openSlotsLeft = this.role === 'host' ? Math.max(0, this.maxPeers - this._activeOrConnectingPeerCount()) : 0;
    const nextSec =
      this.role === 'guest'
        ? Math.min(entry.intervalSec || 10, 8)
        : !this.inMatch && openSlotsLeft > 0
          ? Math.max(10, Math.min(entry.intervalSec || 12, 15))
          : Math.max(15, Math.min(entry.intervalSec || 25, 45));
    if (entry.announceTimer) clearTimeout(entry.announceTimer);
    entry.announceTimer = setTimeout(() => {
      void this._announceToTracker(entry, epoch);
    }, nextSec * 1000);
  }

  async _createTrackerOffers(
    count: number,
    tagPrefix: string,
    epoch: number
  ): Promise<Array<{ offer_id: string; offer: { type: 'offer'; sdp: string } }>> {
    const tasks = Array.from({ length: count }, async () => {
      if (epoch !== this._sessionEpoch) return null;
      try {
        const offerId = `${tagPrefix}${randomFromAlphabet(10, PEER_ID_ALPHABET)}`;
        const offerCreatedAt = Date.now();
        const pc = this._createPeerConnection({ iceServers: this.iceServers });
        const dc = pc.createDataChannel(DATA_CHANNEL_LABEL, { ordered: true });
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await waitForIceGathering(pc, TRACKER_ICE_TIMEOUT_MS);

        if (epoch !== this._sessionEpoch) {
          try {
            dc.close();
          } catch {}
          try {
            pc.close();
          } catch {}
          return null;
        }

        const sdp = pc.localDescription?.sdp || offer.sdp || '';
        this._pendingTrackerOffers.set(offerId, { pc, dc, createdAt: Date.now(), offerCreatedAt, localSdp: sdp });
        return {
          offer_id: offerId,
          offer: { type: 'offer' as const, sdp },
        };
      } catch {
        // Skip failed offer creation (e.g. RTCPeerConnection unavailable in Node)
        return null;
      }
    });
    const settled = await Promise.all(tasks);
    return settled.filter((item): item is { offer_id: string; offer: { type: 'offer'; sdp: string } } => item !== null);
  }

  async _handleTrackerMessage(entry: TrackerSocketEntry, msg: TrackerSignalMsg, epoch: number): Promise<void> {
    if (!msg || typeof msg !== 'object') return;
    if (typeof msg.interval === 'number' && msg.interval > 0) {
      entry.intervalSec = msg.interval;
    }

    // 1. Incoming WebRTC Offer from another peer via tracker
    if (msg.offer && msg.offer_id && msg.peer_id && msg.peer_id !== this.localPeerId) {
      const remotePeerId = String(msg.peer_id);
      const offerId = String(msg.offer_id);

      // Strict Host-Star filter:
      // - Host only answers Guest offers (`G:...`)
      // - Guest only answers Host offers (`H:...`)
      if (this.role === 'host') {
        if (!offerId.startsWith('G:')) return;
        if (!this._prepareHostSeatForPeer(remotePeerId)) return;
      } else if (this.role === 'guest') {
        if (!offerId.startsWith('H:')) return;
        if (this.hostPeerId && this._peers.has(this.hostPeerId) && remotePeerId !== this.hostPeerId) return;
        const existing = this._peers.get(remotePeerId);
        if (existing) {
          if (existing.open || existing.transport !== 'tracker' || existing.trackerOfferDir === 'H') return;
          // Deterministic WebRTC glare resolution: host-initiated H: offer supersedes un-opened G:.
          this._disposePeerHandles(existing);
          this._peers.delete(remotePeerId);
        }
      } else {
        return;
      }

      const localSdp = await this._answerRemoteOffer(remotePeerId, msg.offer, {
        transport: 'tracker',
        epoch,
        trackerOfferDir: offerId.startsWith('H:') ? 'H' : 'G',
      });
      if (!localSdp || epoch !== this._sessionEpoch || !entry.ws || entry.ws.readyState !== 1) return;
      try {
        entry.ws.send(
          JSON.stringify({
            action: 'announce',
            info_hash: this._infoHashBinary,
            peer_id: this.localPeerId,
            to_peer_id: remotePeerId,
            offer_id: offerId,
            answer: {
              type: 'answer',
              sdp: localSdp,
            },
          })
        );
      } catch {}
      return;
    }

    // 2. Incoming WebRTC Answer to one of our pending offers
    if (msg.answer && msg.offer_id && msg.peer_id && msg.peer_id !== this.localPeerId) {
      const remotePeerId = String(msg.peer_id);
      const offerId = String(msg.offer_id);
      const pending = this._pendingTrackerOffers.get(offerId);
      if (!pending) return;
      this._pendingTrackerOffers.delete(offerId);

      if (
        this.role === 'guest' &&
        this.hostPeerId &&
        this._peers.has(this.hostPeerId) &&
        remotePeerId !== this.hostPeerId
      ) {
        try {
          pending.dc?.close();
        } catch {}
        try {
          pending.pc?.close();
        } catch {}
        return;
      }

      const existing = this._peers.get(remotePeerId);
      if (existing) {
        const hostWinsGlare =
          !existing.open &&
          existing.transport === 'tracker' &&
          existing.trackerOfferDir === 'G' &&
          offerId.startsWith('H:');
        if (!hostWinsGlare) {
          try {
            pending.dc?.close();
          } catch {}
          try {
            pending.pc?.close();
          } catch {}
          return;
        }
        this._disposePeerHandles(existing);
        this._peers.delete(remotePeerId);
      }
      if (this.role === 'host' && this._activeOrConnectingPeerCount() >= this.maxPeers) {
        try {
          pending.dc?.close();
        } catch {}
        try {
          pending.pc?.close();
        } catch {}
        return;
      }

      if (this.role === 'guest') {
        this.hostPeerId = remotePeerId;
      }

      const handshakeStartedAt = Date.now();
      const peer = this._registerPeer(remotePeerId, {
        pc: pending.pc,
        dc: pending.dc,
        role: this.role === 'host' ? 'guest' : 'host',
        callsign: 'Commander',
        transport: 'tracker',
        trackerOfferDir: offerId.startsWith('H:') ? 'H' : 'G',
        offerCreatedAt: pending.offerCreatedAt,
        handshakeStartedAt,
        localSdp: pending.localSdp,
        remoteSdp: msg.answer?.sdp || '',
      });
      this._attachDataChannel(peer, pending.dc);

      try {
        await pending.pc.setRemoteDescription(msg.answer);
        if (epoch !== this._sessionEpoch || this._peers.get(remotePeerId) !== peer) return;
        this._updatePeerSnapTelemetry(peer);
      } catch {
        if (this._peers.get(remotePeerId) === peer) {
          this._removePeer(remotePeerId, 'tracker_answer_failed');
        }
      }
    }
  }

  // =========================================================================
  // Peer Lifecycle, DataChannel Framing, Chunking & RTT Heartbeat
  // =========================================================================

  _activeOrConnectingPeerCount(): number {
    return this._peers.size;
  }

  _registerPeer(
    peerId: string,
    {
      pc,
      dc,
      role,
      callsign,
      transport,
      offerCreatedAt = null,
      handshakeStartedAt = null,
      localSdp = '',
      remoteSdp = '',
      trackerOfferDir,
      replaces = false,
    }: {
      pc: PeerConnectionLike;
      dc: DataChannelLike | null;
      role: P2PPeerRole;
      callsign: string;
      transport: string;
      offerCreatedAt?: number | null;
      handshakeStartedAt?: number | null;
      localSdp?: string;
      remoteSdp?: string;
      trackerOfferDir?: 'H' | 'G';
      /** Set the connection up next to the current one, which stays in place. */
      replaces?: boolean;
    }
  ): PeerRecord {
    const epoch = this._sessionEpoch;
    const now = Date.now();
    const resolvedOfferTs = offerCreatedAt ?? now;
    const peer: PeerRecord = {
      peerId,
      pc,
      dc: dc || null,
      role,
      callsign: sanitizeCallsign(callsign),
      transport: transport || 'webrtc',
      open: false,
      joinedEmitted: false,
      connectedAt: now,
      lastSeen: now,
      offerCreatedAt: resolvedOfferTs,
      handshakeStartedAt: handshakeStartedAt ?? resolvedOfferTs,
      dataChannelOpenMs: null,
      localSdp: localSdp || '',
      remoteSdp: remoteSdp || '',
      localSnapSupported: false,
      remoteSnapSupported: false,
      snapNegotiated: false,
      rttMs: null,
      pendingIce: [],
      link: new PeerLink(),
      silence: new SilenceMeter(),
      resuming: false,
      retired: null,
      ...(trackerOfferDir ? { trackerOfferDir } : {}),
    };
    (replaces ? this._replacements : this._peers).set(peerId, peer);
    this._updatePeerSnapTelemetry(peer);

    if (pc) {
      pc.onconnectionstatechange = () => {
        if (epoch !== this._sessionEpoch) return;
        const st = pc.connectionState;
        if (st === 'failed' || st === 'closed') {
          this._loseConnection(peer, `pc_${st}`);
        }
      };
      pc.oniceconnectionstatechange = () => {
        if (epoch !== this._sessionEpoch) return;
        const st = pc.iceConnectionState;
        if (st === 'failed' || st === 'closed') {
          this._loseConnection(peer, `ice_${st}`);
        }
      };
    }

    return peer;
  }

  _updatePeerSnapTelemetry(peer: PeerRecord | null | undefined): void {
    if (!peer) return;
    const localSdp = peer.pc?.localDescription?.sdp || peer.localSdp || '';
    const remoteSdp = peer.pc?.remoteDescription?.sdp || peer.remoteSdp || '';
    if (localSdp) peer.localSdp = localSdp;
    if (remoteSdp) peer.remoteSdp = remoteSdp;
    const { localSnap, remoteSnap, snapNegotiated } = inspectSnapNegotiation(localSdp, remoteSdp);
    peer.localSnapSupported = localSnap;
    peer.remoteSnapSupported = remoteSnap;
    peer.snapNegotiated = snapNegotiated;
  }

  _attachDataChannel(peer: PeerRecord | null | undefined, dc: DataChannelLike | null | undefined): void {
    if (!peer || !dc) return;
    const epoch = this._sessionEpoch;
    peer.dc = dc;
    dc.binaryType = 'arraybuffer';
    peer.snapshotAssembler = undefined;
    peer.lastSnapshot = undefined;
    peer.dictionaries = undefined;
    // Once the ordered channel exists, only accept the host's secondary
    // snapshot stream. A second channel cannot displace the control path.
    peer.pc.ondatachannel = ({ channel }) => {
      if (
        !channel ||
        epoch !== this._sessionEpoch ||
        this.role !== 'guest' ||
        channel.label !== SNAPSHOT_CHANNEL_LABEL ||
        peer.snapshotDc?.readyState === 'open'
      )
        return;
      peer.snapshotDc = channel;
      channel.binaryType = 'arraybuffer';
      channel.onmessage = ({ data }) => {
        if (data instanceof ArrayBuffer && peer.snapshotDc === channel && this._peers.get(peer.peerId) === peer)
          this._handleChannelMessage(peer, data);
      };
    };

    const handleOpen = () => {
      if (epoch !== this._sessionEpoch) return;
      if (this._replacements.get(peer.peerId) === peer) {
        // The guest decides when to move. Its first message on this connection tells the host.
        if (this.role === 'host') return;
        this._moveToReplacement(peer);
      }
      // A browser can hand over a channel that is open already, and report it open again after that.
      if (this._peers.get(peer.peerId) === peer && !peer.open) this._openPeer(peer);
    };

    dc.onopen = handleOpen;
    dc.onmessage = (ev) => {
      if (epoch !== this._sessionEpoch) return;
      const rawData = ev && 'data' in ev ? ev.data : ev;
      if (this._replacements.get(peer.peerId) === peer) this._acceptReplacement(peer, rawData);
      if (this._peers.get(peer.peerId) !== peer) return;
      peer.lastSeen = Date.now();
      if (this._replacing) this._cancelReplacement(); // the old path is back
      this._handleChannelMessage(peer, rawData);
    };
    dc.onclose = () => {
      if (epoch !== this._sessionEpoch) return;
      this._loseConnection(peer, 'channel_closed');
    };
    dc.onerror = () => {
      if (epoch !== this._sessionEpoch) return;
      // Channel error usually triggers close; remove only if already closed
      if (dc.readyState === 'closed') {
        this._loseConnection(peer, 'channel_error');
      }
    };

    if (dc.readyState === 'open') {
      handleOpen();
    }
  }

  /** The peer's data channel is open: greet the other side and report the peer. */
  _openPeer(peer: PeerRecord): void {
    const openedAt = Date.now();
    peer.open = true;
    peer.connectedAt = openedAt;
    peer.lastSeen = openedAt;
    if (peer.dataChannelOpenMs == null) {
      const startTs = peer.handshakeStartedAt ?? peer.offerCreatedAt ?? openedAt;
      peer.dataChannelOpenMs = Math.max(0, openedAt - startTs);
    }
    this._updatePeerSnapTelemetry(peer);

    if (this.role === 'guest') {
      this.state = 'connected';
      this._reconnecting = false;
      this._reconnectState = 'idle';
      if (this._reconnectTimer) {
        clearTimeout(this._reconnectTimer);
        this._reconnectTimer = null;
      }
      if (this._reconnectAnnounceTimer) {
        clearInterval(this._reconnectAnnounceTimer);
        this._reconnectAnnounceTimer = null;
      }
      if (this._bcJoinTimer) {
        clearInterval(this._bcJoinTimer);
        this._bcJoinTimer = null;
      }
      // Once a Guest has an open DataChannel to the Host, leave the WebTorrent tracker swarm
      // immediately so trackers stop routing new H:/G: offers to already-connected guests.
      this._leaveAndCloseTrackers();
      this._stopSignal(false);
      if (this._hostLink) {
        peer.link = this._hostLink;
        peer.resuming = true;
      }
    } else {
      peer.link = new PeerLink(randomFromAlphabet(24, PEER_ID_ALPHABET));
    }

    this._greetPeer(peer, this.role === 'host' ? { link: peer.link.key } : {});
    if (peer.resuming) this._emitStatus();
    else this._emitPeerJoined(peer);
  }

  /** Send the transport hello, then a first ping. */
  _greetPeer(peer: PeerRecord, extra: Record<string, unknown>): void {
    this._sendRaw(peer, {
      __p2p: 'hello',
      snapshotCodec: SNAPSHOT_CODEC_VERSION,
      peerId: this.localPeerId,
      callsign: this.callsign,
      role: this.role,
      ...(peer.resuming ? { link: peer.link.key, got: peer.link.got } : extra),
    });
    this._sendPing(peer);
  }

  _sendPing(peer: PeerRecord): void {
    this._sendRaw(peer, { __p2p: 'ping', seq: ++this._pingSeq, ts: Date.now(), got: peer.link?.got });
  }

  _emitPeerJoined(peer: PeerRecord): void {
    if (peer.joinedEmitted) return;
    peer.joinedEmitted = true;
    this._emitStatus();
    this.onPeerJoined({
      peerId: peer.peerId,
      callsign: peer.callsign,
      role: peer.role,
      rttMs: peer.rttMs,
      connectedAt: peer.connectedAt,
      transport: peer.transport,
      dataChannelOpenMs: peer.dataChannelOpenMs,
      snapNegotiated: Boolean(peer.snapNegotiated),
    });
  }

  // =========================================================================
  // Replacement Connections: the old one stays until the new one works
  // =========================================================================

  /** Twice a second: look for silent peers. */
  _watchPeers(): void {
    const now = Date.now();
    const elapsed = now - this._watchedAt;
    this._watchedAt = now;

    const maxAge = this.role === 'host' ? HOST_REPLACEMENT_TIMEOUT_MS : REPLACEMENT_TIMEOUT_MS;
    // After a stall, what the new connection said meanwhile is still waiting to be read.
    const stalled = Math.max(0, elapsed - PEER_SILENT_MS);
    for (const peer of [...this._replacements.values()]) {
      peer.connectedAt += stalled;
      if (now - peer.connectedAt > maxAge) this._loseConnection(peer, 'replacement_timeout');
    }
    if (this._reconnecting && this.hostPeerId) {
      const peer = this._peers.get(this.hostPeerId);
      if (peer && !peer.open && peer.transport === 'signal') {
        peer.connectedAt += stalled;
        if (now - peer.connectedAt > REPLACEMENT_TIMEOUT_MS) this._removePeer(peer.peerId, 'replacement_timeout');
      }
    }
    if (!this.inMatch) return;

    let healthy = 0;
    for (const peer of this._peers.values()) {
      if (!peer.open || !peer.silence) continue;
      if (peer.silence.tick(peer.lastSeen, elapsed)) this._sendPing(peer);
      if (!peer.silence.silent) healthy++;
      else if (this.role === 'guest') this._startReplacement();
    }
    if (this.role === 'host') this._trackSeats(healthy, now);
  }

  /** Host: a guest that lost its path can only come back through signalling, so look there often. */
  _trackSeats(healthy: number, now: number): void {
    if (healthy < Math.min(this._healthySeats, this._guestSeats)) {
      this._seatLostAt = now;
      // Without a timer a poll is already on its way, and the next one follows at the fast rate.
      if (this._signalPollTimer) this._triggerSignalHostPollNow(this._sessionEpoch);
    }
    this._healthySeats = healthy;
  }

  _startReplacement(): void {
    if (this._replacing || !this._canUseSignal(this._joinEnableTrackers)) return;
    this._replacing = true;
    void this._startSignalGuest(this._sessionEpoch);
  }

  _cancelReplacement(): void {
    this._replacing = false;
    this._stopSignal(false);
    for (const peerId of [...this._replacements.keys()]) this._dropReplacement(peerId);
  }

  _dropReplacement(peerId: string): void {
    const peer = this._replacements.get(peerId);
    this._replacements.delete(peerId);
    this._disposePeerHandles(peer);
  }

  /** Guest: the replacement opened and the old connection is still silent. */
  _moveToReplacement(peer: PeerRecord): void {
    const old = this._peers.get(peer.peerId);
    this._replacing = false;
    this._replacements.delete(peer.peerId);
    this._clearChunks(peer.peerId);
    if (old) {
      // Closing it now could reach the host before the hello and cost the guest its seat.
      this._detachPeerHandles(old);
      peer.retired = old;
      peer.rttMs = old.rttMs;
      peer.callsign = old.callsign;
    }
    this._peers.set(peer.peerId, peer);
  }

  /** Host: the first message on a replacement. Only the guest that knows the link's key takes over its seat. */
  _acceptReplacement(peer: PeerRecord, raw: unknown): void {
    const { peerId } = peer;
    const hello = parseHello(raw);
    const old = this._peers.get(peerId);
    const resumes = Boolean(
      old?.joinedEmitted && old.link?.key && hello?.link === old.link.key && old.link.ack(hello.got)
    );
    if (!hello || (old && !resumes && !this._canSupersedeStalePeer(old))) {
      this._dropReplacement(peerId);
      return;
    }
    if (!old || !resumes) {
      if (old) this._supersedeStalePeer(peerId, 'reconnecting_peer');
      if (this._activeOrConnectingPeerCount() >= this.maxPeers) {
        this._dropReplacement(peerId);
        return;
      }
      this._replacements.delete(peerId);
      this._peers.set(peerId, peer);
      this._openPeer(peer);
      return;
    }

    this._replacements.delete(peerId);
    this._clearChunks(peerId);
    this._disposePeerHandles(old);
    this._peers.set(peerId, peer);
    peer.open = true;
    peer.joinedEmitted = true;
    peer.connectedAt = Date.now();
    peer.callsign = old.callsign;
    peer.rttMs = old.rttMs;
    peer.link = old.link;
    this._greetPeer(peer, { link: peer.link.key, got: peer.link.got });
    this._resendPending(peer);
    this._emitStatus();
    this.onPeerResumed(peerId);
  }

  /** Guest: the host's hello says whether the old link goes on or a new one starts. */
  _settleHostLink(peer: PeerRecord, hello: HelloFrame): void {
    this._disposePeerHandles(peer.retired);
    peer.retired = null;
    const resumed = peer.resuming && hello.link === peer.link.key && peer.link.ack(hello.got);
    const refused = peer.resuming && !resumed;
    if (refused) peer.link = new PeerLink();
    peer.resuming = false;
    peer.link.key = String(hello.link || '');
    this._hostLink = peer.link;
    if (resumed) {
      // Otherwise only a session message shows that the host let the guest back in: it may still refuse it.
      this._reconnectAttempted = false;
      peer.joinedEmitted = true;
      this._resendPending(peer);
      this._emitStatus();
    } else if (refused) {
      this._emitPeerJoined(peer);
    }
  }

  _resendPending(peer: PeerRecord): void {
    for (const frame of peer.link.pending()) this._transmitFrame(peer, frame);
  }

  /** A connection failed. Only the peer's current one takes the peer with it. */
  _loseConnection(peer: PeerRecord, reason: string): void {
    if (this._peers.get(peer.peerId) === peer) {
      this._removePeer(peer.peerId, reason);
    } else if (this._replacements.get(peer.peerId) === peer) {
      this._dropReplacement(peer.peerId);
      this._replacing = false;
    }
  }

  _isCurrentOrReplacement(peer: PeerRecord | null): boolean {
    return peer !== null && (this._peers.get(peer.peerId) === peer || this._replacements.get(peer.peerId) === peer);
  }

  /** Guest: the host is connected and no replacement for that connection is wanted. */
  _isHostLinkUp(): boolean {
    return !this._replacing && Boolean(this.hostPeerId && this._peers.get(this.hostPeerId)?.open);
  }

  _isQueueFullError(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : String(err ?? '');
    return /send queue is full|resource exhausted|buffered/i.test(msg);
  }

  _emitSendError(err: unknown, silentOnBackpressure = false): void {
    if (this._isQueueFullError(err)) {
      if (silentOnBackpressure) return;
      const now = Date.now();
      if (now - this._lastBackpressureErrorAt < BACKPRESSURE_ERROR_THROTTLE_MS) return;
      this._lastBackpressureErrorAt = now;
    }
    this._emitError(err);
  }

  _sendRaw(peer: PeerRecord | null | undefined, obj: unknown): boolean {
    if (!peer?.dc || peer.dc.readyState !== 'open') return false;
    let serialized: string;
    try {
      serialized = JSON.stringify(obj);
    } catch (err) {
      this._emitError(err);
      return false;
    }
    const buffered =
      typeof peer.dc.bufferedAmount === 'number' && Number.isFinite(peer.dc.bufferedAmount)
        ? peer.dc.bufferedAmount
        : 0;
    if (buffered + serialized.length > CHANNEL_MAX_BUFFERED_BYTES) {
      return false;
    }
    try {
      peer.dc.send(serialized);
      return true;
    } catch (err) {
      this._emitSendError(err, true);
      return false;
    }
  }

  _sendFrame(peer: PeerRecord | null | undefined, objOrSerialized: unknown, opts?: SendFrameOptions): boolean {
    if (!peer?.dc || peer.dc.readyState !== 'open') return false;
    let serialized: string;
    if (typeof objOrSerialized === 'string') {
      serialized = objOrSerialized;
    } else {
      try {
        serialized = JSON.stringify(objOrSerialized);
      } catch (err) {
        this._emitError(err);
        return false;
      }
    }
    // While resuming, the host's hello decides from where the link's messages go out.
    const sent = peer.resuming || this._transmitFrame(peer, serialized, opts);
    if (sent) peer.link?.push(serialized);
    return sent;
  }

  _transmitFrame(peer: PeerRecord, serialized: string, opts?: SendFrameOptions): boolean {
    if (!peer.dc) return false;
    const buffered =
      typeof peer.dc.bufferedAmount === 'number' && Number.isFinite(peer.dc.bufferedAmount)
        ? peer.dc.bufferedAmount
        : 0;
    const softCap = opts?.maxBufferedBytes ?? CHANNEL_MAX_BUFFERED_BYTES;
    const silent = Boolean(opts?.silentOnBackpressure);

    if (serialized.length <= CHUNK_THRESHOLD_CHARS) {
      if (buffered + serialized.length > CHANNEL_MAX_BUFFERED_BYTES || (buffered > 0 && buffered >= softCap)) {
        return false;
      }
      try {
        peer.dc.send(serialized);
        return true;
      } catch (err) {
        this._emitSendError(err, silent);
        return false;
      }
    }

    // Transparent chunking for large snapshots (> 16 KB). A frame sent to several peers in a row is
    // split and serialized once; chunk ids are per sender and reassembled per peer.
    // Check buffer headroom for ALL chunks before sending chunk 0 so partial frames never leak.
    try {
      const frames = this._chunkFrames(serialized);
      let totalBytes = 0;
      for (let idx = 0; idx < frames.length; idx++) {
        totalBytes += frames[idx].length;
      }
      if (buffered + totalBytes > CHANNEL_MAX_BUFFERED_BYTES || (buffered > 0 && buffered >= softCap)) {
        return false;
      }
      for (let idx = 0; idx < frames.length; idx++) {
        peer.dc.send(frames[idx]);
      }
      return true;
    } catch (err) {
      this._emitSendError(err, silent);
      return false;
    }
  }

  _chunkFrames(serialized: string): string[] {
    if (this._chunkCacheSource === serialized) return this._chunkCacheFrames;
    const id = ++this._chunkSeq;
    const total = Math.ceil(serialized.length / CHUNK_THRESHOLD_CHARS);
    const frames: string[] = new Array(total);
    for (let idx = 0; idx < total; idx++) {
      const slice = serialized.slice(idx * CHUNK_THRESHOLD_CHARS, (idx + 1) * CHUNK_THRESHOLD_CHARS);
      frames[idx] = JSON.stringify({
        __p2p: 'chunk',
        id,
        idx,
        total,
        data: slice,
      });
    }
    this._chunkCacheSource = serialized;
    this._chunkCacheFrames = frames;
    return frames;
  }

  _handleChannelMessage(peer: PeerRecord, raw: unknown, fromChunks = false): void {
    if (raw instanceof ArrayBuffer) {
      if (this.role !== 'guest' || peer.peerId !== this.hostPeerId || peer.role !== 'host') return;
      const assembler = peer.snapshotAssembler;
      const packed = assembler?.push(raw);
      if (!packed || !assembler) return;
      const dictionary = assembler.dictionarySeq ? peer.dictionaries?.get(assembler.dictionarySeq) : undefined;
      const bytes = unpackSnapshotBytes(packed, dictionary);
      const decoded = bytes && decodeBinarySnapshot(bytes);
      const snap = decoded && (decoded.netSeq ?? 0) === assembler.seq ? decoded : null;
      if (snap && bytes) rememberSnapshot(peer, assembler.seq, bytes);
      if (snap) this._reconnectAttempted = false;
      // null: damaged. The game asks for a full snapshot.
      this.onMessage(peer.peerId, { t: 'snap', snap });
      return;
    }
    let parsed: unknown;
    try {
      parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== 'object') return;
    const frame = parsed as Record<string, unknown>;

    if (frame.__p2p === 'chunk') {
      const { id, idx, total, data } = frame;
      if (
        fromChunks ||
        typeof id !== 'number' ||
        !Number.isSafeInteger(id) ||
        typeof total !== 'number' ||
        !Number.isInteger(total) ||
        total < 1 ||
        total > 256 ||
        typeof idx !== 'number' ||
        !Number.isInteger(idx) ||
        idx < 0 ||
        idx >= total ||
        typeof data !== 'string' ||
        data.length > CHUNK_THRESHOLD_CHARS
      )
        return;
      const key = `${peer.peerId}:${id}`;
      let entry = this._chunkBuffers.get(key);
      if (entry && (entry.total !== total || entry.parts[idx] !== undefined)) return;
      let open = 0;
      let bytes = 0;
      for (const buf of this._chunkBuffers.values()) {
        if (buf.peerId === peer.peerId) {
          open++;
          bytes += buf.bytes;
        }
      }
      const added = new TextEncoder().encode(data).length;
      if ((!entry && open >= 8) || bytes + added > 512 * 1024) {
        this.disconnectPeer(peer.peerId, 'chunk_limit');
        return;
      }
      if (!entry) {
        entry = {
          peerId: peer.peerId,
          bytes: 0,
          parts: new Array<string>(total),
          received: 0,
          total,
          createdAt: Date.now(),
        };
        this._chunkBuffers.set(key, entry);
      }
      entry.parts[idx] = data;
      entry.bytes += added;
      entry.received++;
      if (entry.received === entry.total) {
        this._chunkBuffers.delete(key);
        if (peer.link) peer.link.got++;
        this._handleChannelMessage(peer, entry.parts.join(''), true);
      }
      return;
    }

    if (frame.__p2p === 'hello') {
      // Fail during the lobby handshake instead of starting a match that cannot sync.
      if (frame.snapshotCodec !== SNAPSHOT_CODEC_VERSION) {
        const kind = this.role === 'host' ? 'lobbyPeer' : 'lobbyHost';
        this._emitError(versionMismatchError(kind, frame.snapshotCodec, SNAPSHOT_CODEC_VERSION, 'snapshot format'));
        this.disconnectPeer(peer.peerId, 'snapshot_version_mismatch');
        return;
      }
      if (this.role === 'guest') peer.snapshotAssembler = new SnapshotAssembler();
      else if (!peer.snapshotDc && peer.dc?.label === DATA_CHANNEL_LABEL) {
        // DCEP opens this stream over the existing SCTP association on every
        // signaling path, including manual offers and resumed links.
        try {
          peer.snapshotDc = peer.pc.createDataChannel(SNAPSHOT_CHANNEL_LABEL, { ordered: false, maxRetransmits: 0 });
        } catch {
          // Keep the reliable path if this runtime cannot open a second stream.
        }
      }
      if (frame.callsign) {
        peer.callsign = sanitizeCallsign(frame.callsign);
      }
      if (this.role === 'guest') this._settleHostLink(peer, frame);
      return;
    }

    if (frame.__p2p === 'ping') {
      peer.link?.ack(frame.got);
      this._sendRaw(peer, { __p2p: 'pong', seq: frame.seq, ts: frame.ts });
      return;
    }

    if (frame.__p2p === 'pong') {
      const rtt = Math.max(0, Date.now() - Number(frame.ts || Date.now()));
      peer.rttMs = peer.rttMs == null ? rtt : Math.round(peer.rttMs * 0.65 + rtt * 0.35);
      return;
    }

    if (frame.__p2p === 'bye') {
      this._removePeer(peer.peerId, typeof frame.reason === 'string' ? frame.reason : 'peer_left');
      return;
    }

    if (frame.__p2p === 'app') {
      if (peer.link && !fromChunks) peer.link.got++;
      if (this.role === 'guest') this._reconnectAttempted = false;
      this.onMessage(peer.peerId, frame.payload);
      return;
    }

    // Fallback: deliver raw non-enveloped JSON objects directly
    this.onMessage(peer.peerId, frame);
  }

  _startHeartbeat(): void {
    if (this._pingTimer) clearInterval(this._pingTimer);
    if (this._watchTimer) clearInterval(this._watchTimer);
    this._watchedAt = Date.now();
    this._watchTimer = setInterval(() => this._watchPeers(), WATCH_INTERVAL_MS);
    this._pingTimer = setInterval(() => {
      const now = Date.now();

      // Expire stale chunk reassembly buffers (> 10s)
      for (const [key, buf] of this._chunkBuffers) {
        if (now - buf.createdAt > 10000) {
          this._chunkBuffers.delete(key);
        }
      }

      const timedOut: string[] = [];
      const inLoadGrace = this.inMatch && this._matchLoadGraceUntil > 0 && now < this._matchLoadGraceUntil;
      const effectivePeerTimeoutMs = inLoadGrace
        ? Math.max(this.peerTimeoutMs, MATCH_LOAD_GRACE_MS)
        : this.peerTimeoutMs;
      for (const peer of this._peers.values()) {
        if (!peer.open) {
          // Drop half-open peer connections stuck > 15s (or peerTimeoutMs)
          if (now - peer.connectedAt > Math.max(effectivePeerTimeoutMs, 15000)) {
            timedOut.push(peer.peerId);
          }
          continue;
        }
        if (now - peer.lastSeen > effectivePeerTimeoutMs) {
          timedOut.push(peer.peerId);
          continue;
        }
        this._sendPing(peer);
      }

      for (const peerId of timedOut) {
        this._removePeer(peerId, 'timeout');
      }
    }, this.pingIntervalMs);
  }

  _leaveAndCloseTrackers(): void {
    const stopPayload =
      this._infoHashBinary && this.localPeerId
        ? JSON.stringify({
            action: 'announce',
            event: 'stopped',
            info_hash: this._infoHashBinary,
            peer_id: this.localPeerId,
          })
        : null;
    for (const entry of this._trackerSockets.values()) {
      if (entry.reconnectTimer) clearTimeout(entry.reconnectTimer);
      if (entry.announceTimer) clearTimeout(entry.announceTimer);
      entry.reconnectTimer = null;
      entry.announceTimer = null;
      if (entry.ws) {
        entry.ws.onopen = null;
        entry.ws.onmessage = null;
        entry.ws.onerror = null;
        entry.ws.onclose = null;
        if (stopPayload && entry.ws.readyState === 1) {
          try {
            entry.ws.send(stopPayload);
          } catch {}
        }
        try {
          entry.ws.close();
        } catch {}
      }
      entry.state = 'closed';
    }
    this._trackerSockets.clear();
    for (const pending of this._pendingTrackerOffers.values()) {
      try {
        pending.dc?.close();
      } catch {}
      try {
        pending.pc?.close();
      } catch {}
    }
    this._pendingTrackerOffers.clear();
  }

  // =========================================================================
  // Layer 2 (Primary): First-Party MALFUTURE `/api/signal` Host-Star Transport
  // =========================================================================

  _canUseSignal(enableOverride?: boolean): boolean {
    if (!this.enableSignal || enableOverride === false) return false;
    if (!this._signalFetch || !this.signalUrl) return false;
    if (this._hasCustomSignalFetch || isTauriRuntime()) return true;
    const locOrigin = typeof globalThis.location?.origin === 'string' ? globalThis.location.origin : '';
    return /^https?:\/\//i.test(locOrigin);
  }

  async _signalPost(body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    if (!this._signalFetch) return null;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The desktop app's fetch ignores the abort signal, so the timeout also ends the wait itself.
    const timedOut = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        resolve(null);
        abort.abort();
      }, SIGNAL_REQUEST_TIMEOUT_MS);
    });
    try {
      return await Promise.race([this._signalRequest(this._signalFetch, body, abort.signal), timedOut]);
    } finally {
      clearTimeout(timer);
    }
  }

  async _signalRequest(
    signalFetch: typeof fetch,
    body: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<Record<string, unknown> | null> {
    try {
      const identity = this._signalIdentity;
      if (identity && body.hostSecret) {
        const pqcAuth = await signHostAction(identity, signalAuthAction(body), String(body.roomCode));
        body = { ...body, pqcAuth, ...(body.action === 'host' ? { hostPqcPublicKey: identity.publicKey } : {}) };
      }
      const resp = await signalFetch(this.signalUrl, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Malfuture-Signal': '1',
        },
        body: JSON.stringify(body),
        signal,
      });
      const json = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
      if (!json || typeof json !== 'object') return null;
      return { ...json, _httpStatus: resp.status };
    } catch {
      return null;
    }
  }

  _startSignal(epoch: number): void {
    this._stopSignal(false);
    if (epoch !== this._sessionEpoch) return;
    if (this.role === 'host') {
      void this._startSignalHost(epoch);
    } else if (this.role === 'guest') {
      void this._startSignalGuest(epoch);
    }
  }

  _stopSignal(notifyHostClose: boolean): void {
    this._signalAttempt++;
    if (this._signalPollTimer) {
      clearTimeout(this._signalPollTimer);
      this._signalPollTimer = null;
    }
    if (this._signalGuestOffer) {
      const pending = this._signalGuestOffer;
      this._signalGuestOffer = null;
      try {
        pending.dc?.close();
      } catch {}
      try {
        pending.pc?.close();
      } catch {}
    }
    if (notifyHostClose && this.role === 'host' && this._signalHostSecret && this.roomCode) {
      const code = this.roomCode;
      const secret = this._signalHostSecret;
      void this._signalPost({ action: 'close', roomCode: code, hostSecret: secret });
    }
    if (notifyHostClose) {
      this._signalHostSecret = null;
      this._signalRoomSecret = null;
      this._signalIdentity = undefined;
      this._seatProofs = [];
      this._signalUnackedOffers = [];
    }
    this._signalState = 'idle';
  }

  async _startSignalHost(epoch: number): Promise<void> {
    if (epoch !== this._sessionEpoch || this.role !== 'host') return;
    this._signalState = 'connecting';
    this._emitStatus();

    const hostSecret = (this._signalRoomSecret ??= randomFromAlphabet(32, '0123456789abcdef'));
    const res = await this._signalPost({
      action: 'host',
      roomCode: this.roomCode,
      peerId: this.localPeerId,
      maxPeers: this.maxPeers,
      hostSecret,
    });
    if (epoch !== this._sessionEpoch || this.role !== 'host') return;

    if (res?.ok) {
      this._signalHostSecret = hostSecret;
      this._signalState = 'open';
      this._emitStatus();
      this._scheduleSignalHostPoll(epoch, SIGNAL_HOST_POLL_LOBBY_MS);
    } else {
      this._signalState = 'error';
      this._emitStatus();
      this._signalPollTimer = setTimeout(() => {
        if (epoch === this._sessionEpoch && this.role === 'host') {
          void this._startSignalHost(epoch);
        }
      }, 2500);
    }
  }

  _triggerSignalHostPollNow(epoch: number): void {
    if (epoch !== this._sessionEpoch || this.role !== 'host' || !this._signalHostSecret) return;
    if (this._signalPollTimer) {
      clearTimeout(this._signalPollTimer);
      this._signalPollTimer = null;
    }
    void this._pollSignalHost(epoch);
  }

  _signalHostPollDelay(): number {
    if (!this.inMatch) {
      const hasOpenSlot = this._activeOrConnectingPeerCount() < this.maxPeers;
      return hasOpenSlot ? this._signalLobbyPollMs : SIGNAL_HOST_POLL_FULL_MS;
    }
    if (this._healthySeats >= this._guestSeats) return SIGNAL_HOST_POLL_FULL_MS;
    const justLost = Date.now() - this._seatLostAt < LOST_SEAT_FAST_POLL_MS;
    return justLost ? SIGNAL_HOST_POLL_LOST_MS : SIGNAL_HOST_POLL_MATCH_MS;
  }

  _scheduleSignalHostPoll(epoch: number, delayMs?: number): void {
    if (epoch !== this._sessionEpoch || this.role !== 'host' || !this._signalHostSecret) return;
    if (this._signalPollTimer) clearTimeout(this._signalPollTimer);
    const wait = delayMs ?? this._signalHostPollDelay();
    this._signalPollTimer = setTimeout(() => {
      this._signalPollTimer = null;
      void this._pollSignalHost(epoch);
    }, wait);
  }

  async _pollSignalHost(epoch: number): Promise<void> {
    if (epoch !== this._sessionEpoch || this.role !== 'host' || !this._signalHostSecret) return;
    const askedAt = Date.now();
    this._signalHiddenSince = globalThis.document?.hidden ? this._signalHiddenSince || askedAt : 0;
    const res = await this._signalPost({
      action: 'poll',
      roomCode: this.roomCode,
      hostSecret: this._signalHostSecret,
      maxPeers: this.maxPeers,
      ackOffers: this._signalUnackedOffers,
      hiddenSec: this._signalHiddenSince && Math.floor((askedAt - this._signalHiddenSince) / 1000),
    });
    if (epoch !== this._sessionEpoch || this.role !== 'host') return;

    if (!res?.ok) {
      const status = Number(res?._httpStatus || 0);
      if (status === 403) {
        // Room expired on server — re-register cleanly
        this._signalHostSecret = null;
        void this._startSignalHost(epoch);
        return;
      }
      this._signalState = 'error';
      this._emitStatus();
      this._scheduleSignalHostPoll(epoch, status === 429 ? 3500 : 2000);
      return;
    }

    if (this._signalState !== 'open') {
      this._signalState = 'open';
      this._emitStatus();
    }

    const offers = Array.isArray(res.offers)
      ? (res.offers as Array<{ peerId: string; offerId: string; sdp: string }>)
      : [];
    this._signalUnackedOffers = offers.map((o) => ({ peerId: o?.peerId, offerId: o?.offerId }));
    this._signalLobbyPollMs = Math.max(500, Math.min(20000, Number(res.lobbyPollMs) || SIGNAL_HOST_POLL_LOBBY_MS));
    if (offers.length > 0) {
      this._signalHiddenSince = 0;
      await Promise.all(offers.map((o) => this._handleSignalGuestOffer(o, epoch)));
    }
    if (epoch === this._sessionEpoch && this.role === 'host') {
      this._scheduleSignalHostPoll(epoch);
    }
  }

  _prepareHostSeatForPeer(remotePeerId: string): boolean {
    const existing = this._peers.get(remotePeerId);
    if (existing) {
      if (!this._canSupersedeStalePeer(existing)) return false;
      this._supersedeStalePeer(remotePeerId, 'reconnecting_peer');
    }
    return this._activeOrConnectingPeerCount() < this.maxPeers;
  }

  async _answerRemoteOffer(
    remotePeerId: string,
    remoteOffer: RTCSessionDescriptionInit,
    opts: { transport: string; epoch: number; trackerOfferDir?: 'H' | 'G'; replaces?: boolean }
  ): Promise<string | null> {
    const { transport, epoch, trackerOfferDir, replaces } = opts;
    let peer: PeerRecord | null = null;
    let pc: PeerConnectionLike | null = null;
    try {
      const offerCreatedAt = Date.now();
      pc = this._createPeerConnection({ iceServers: this.iceServers });
      if (this.role === 'guest') {
        this.hostPeerId = remotePeerId;
      }
      peer = this._registerPeer(remotePeerId, {
        pc,
        dc: null,
        role: this.role === 'host' ? 'guest' : 'host',
        callsign: 'Commander',
        transport,
        replaces,
        ...(trackerOfferDir ? { trackerOfferDir } : {}),
        offerCreatedAt,
        handshakeStartedAt: offerCreatedAt,
        remoteSdp: remoteOffer?.sdp || '',
      });
      pc.ondatachannel = (ev) => {
        if (epoch !== this._sessionEpoch || !this._isCurrentOrReplacement(peer)) return;
        if (ev?.channel && peer) this._attachDataChannel(peer, ev.channel);
      };
      await pc.setRemoteDescription(remoteOffer);
      if (epoch !== this._sessionEpoch || !this._isCurrentOrReplacement(peer)) {
        try {
          pc.close();
        } catch {}
        return null;
      }
      const answer = await pc.createAnswer();
      if (epoch !== this._sessionEpoch || !this._isCurrentOrReplacement(peer)) {
        try {
          pc.close();
        } catch {}
        return null;
      }
      await pc.setLocalDescription(answer);
      if (epoch !== this._sessionEpoch || !this._isCurrentOrReplacement(peer)) {
        try {
          pc.close();
        } catch {}
        return null;
      }
      await waitForIceGathering(pc, TRACKER_ICE_TIMEOUT_MS);
      if (epoch !== this._sessionEpoch || !this._isCurrentOrReplacement(peer)) {
        if (!this._isCurrentOrReplacement(peer)) {
          try {
            pc.close();
          } catch {}
        }
        return null;
      }
      const localSdp = pc.localDescription?.sdp || answer.sdp || '';
      peer.localSdp = localSdp;
      if (!peer.open) peer.handshakeStartedAt = Date.now();
      this._updatePeerSnapTelemetry(peer);
      return localSdp;
    } catch {
      if (peer && this._isCurrentOrReplacement(peer)) {
        this._loseConnection(peer, `${transport}_offer_failed`);
      } else if (pc) {
        try {
          pc.close();
        } catch {}
      }
      return null;
    }
  }

  async _handleSignalGuestOffer(
    incoming: { peerId: string; offerId: string; sdp: string },
    epoch: number
  ): Promise<void> {
    if (epoch !== this._sessionEpoch || this.role !== 'host' || !this._signalHostSecret) return;
    const remotePeerId = String(incoming?.peerId || '');
    const offerId = String(incoming?.offerId || '');
    const rawSdp = String(incoming?.sdp || '').trim();
    if (!remotePeerId || !offerId || !rawSdp || remotePeerId === this.localPeerId) return;
    const offerKey = `${remotePeerId}:${offerId}`;
    if (this._signalHandledOffers.has(offerKey)) return;
    this._signalHandledOffers.add(offerKey);
    if (this._signalHandledOffers.size > SIGNAL_HANDLED_OFFERS_MAX) {
      const [oldest] = this._signalHandledOffers;
      this._signalHandledOffers.delete(oldest);
    }
    // A seated guest keeps its connection until it speaks on the new one.
    const replaces = Boolean(this._peers.get(remotePeerId)?.joinedEmitted);
    this._dropReplacement(remotePeerId);
    if (!replaces && !this._prepareHostSeatForPeer(remotePeerId)) return;
    const remoteSdp = `${rawSdp.replace(/\r?\n/g, '\r\n')}\r\n`;

    const localSdp = await this._answerRemoteOffer(
      remotePeerId,
      { type: 'offer', sdp: remoteSdp },
      { transport: 'signal', epoch, replaces }
    );
    // Sending the same answer twice is harmless, and without it the guest waits for its offer to expire.
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, SIGNAL_ANSWER_RETRY_MS));
      if (!localSdp || epoch !== this._sessionEpoch || !this._signalHostSecret) return;
      const latest = this._replacements.get(remotePeerId) ?? this._peers.get(remotePeerId);
      if (latest?.localSdp !== localSdp) return; // a newer offer took over
      const res = await this._signalPost({
        action: 'answer',
        roomCode: this.roomCode,
        hostSecret: this._signalHostSecret,
        toPeerId: remotePeerId,
        offerId,
        answer: { type: 'answer', sdp: localSdp },
      });
      if (res && Number(res._httpStatus) < 500) return;
    }
  }

  async _startSignalGuest(epoch: number): Promise<void> {
    if (epoch !== this._sessionEpoch || this.role !== 'guest') return;
    if (this._isHostLinkUp()) return;

    const attempt = ++this._signalAttempt;
    this._signalState = 'connecting';
    this._emitStatus();

    let pc: PeerConnectionLike | null = null;
    let dc: DataChannelLike | null = null;
    try {
      const offerId = `S:${randomFromAlphabet(10, PEER_ID_ALPHABET)}`;
      pc = this._createPeerConnection({ iceServers: this.iceServers });
      dc = pc.createDataChannel(DATA_CHANNEL_LABEL, { ordered: true });
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitForIceGathering(pc, TRACKER_ICE_TIMEOUT_MS);
      if (epoch !== this._sessionEpoch || attempt !== this._signalAttempt || this._isHostLinkUp()) {
        try {
          dc.close();
        } catch {}
        try {
          pc.close();
        } catch {}
        return;
      }

      const sdp = pc.localDescription?.sdp || offer.sdp || '';
      this._signalGuestOffer = { pc, dc, offerId, createdAt: Date.now() };
      const res = await this._signalPost({
        action: 'offer',
        roomCode: this.roomCode,
        peerId: this.localPeerId,
        offerId,
        offer: { type: 'offer', sdp },
      });
      if (epoch !== this._sessionEpoch || this.role !== 'guest' || this._signalGuestOffer?.offerId !== offerId) return;

      if (!res?.ok) {
        const status = Number(res?._httpStatus || 0);
        this._signalState = 'error';
        this._emitStatus();
        this._stopSignal(false);
        this._signalPollTimer = setTimeout(
          () => {
            if (epoch === this._sessionEpoch && this.role === 'guest' && !this._isHostLinkUp()) {
              void this._startSignalGuest(epoch);
            }
          },
          status === 429 ? 3500 : 1500
        );
        return;
      }

      this._signalState = 'open';
      this._emitStatus();
      this._scheduleSignalGuestPoll(epoch, offerId, SIGNAL_GUEST_FAST_POLL_MS);
    } catch {
      try {
        dc?.close();
      } catch {}
      try {
        pc?.close();
      } catch {}
      if (attempt === this._signalAttempt) this._replacing = false;
    }
  }

  _scheduleSignalGuestPoll(epoch: number, offerId: string, wait: number): void {
    if (this._signalPollTimer) clearTimeout(this._signalPollTimer);
    this._signalPollTimer = setTimeout(() => {
      void this._pollSignalGuestAnswer(epoch, offerId);
    }, wait);
  }

  async _pollSignalGuestAnswer(epoch: number, offerId: string): Promise<void> {
    if (epoch !== this._sessionEpoch || this.role !== 'guest') return;
    if (this._isHostLinkUp()) {
      this._stopSignal(false);
      return;
    }
    const pending = this._signalGuestOffer;
    if (!pending || pending.offerId !== offerId) return;

    this._scheduleSignalGuestPoll(epoch, offerId, SIGNAL_GUEST_POLL_OVERDUE_MS);
    const res = await this._signalPost({
      action: 'poll_answer',
      roomCode: this.roomCode,
      peerId: this.localPeerId,
      offerId,
    });
    if (epoch !== this._sessionEpoch || this.role !== 'guest' || this._signalGuestOffer?.offerId !== offerId) return;

    const ansObj = res?.answer as { type?: string; sdp?: string } | null;
    const hostPeerId = typeof res?.hostPeerId === 'string' ? res.hostPeerId : '';
    const ansSdp = ansObj?.sdp ? `${ansObj.sdp.trim().replace(/\r?\n/g, '\r\n')}\r\n` : '';
    if (res?.ok && ansSdp && hostPeerId) {
      if (this._replacing && !this._peers.has(hostPeerId)) {
        // Another host has the room now, so there is no link to go on with. Rejoin once the old one fails.
        this._cancelReplacement();
        return;
      }
      this._signalGuestOffer = null;
      if (this._signalPollTimer) clearTimeout(this._signalPollTimer);
      this._signalPollTimer = null;
      this.hostPeerId = hostPeerId;
      const nowMs = Date.now();
      const peer = this._registerPeer(hostPeerId, {
        pc: pending.pc,
        dc: pending.dc,
        role: 'host',
        callsign: 'Host',
        transport: 'signal',
        offerCreatedAt: pending.createdAt,
        handshakeStartedAt: nowMs,
        localSdp: pending.pc.localDescription?.sdp || '',
        remoteSdp: ansSdp,
        replaces: this._replacing,
      });
      this._attachDataChannel(peer, pending.dc);
      try {
        await pending.pc.setRemoteDescription({ type: 'answer', sdp: ansSdp });
      } catch {
        this._loseConnection(peer, 'signal_answer_failed');
      }
      return;
    }

    // In a match the host looks for a lost guest every second, so an unanswered offer went astray.
    // Not when the poll itself failed: the answer may be there.
    const inHurry = res?.ok && (this._replacing || this._reconnecting);
    const offerTtlMs = inHurry ? REPLACEMENT_TIMEOUT_MS : SIGNAL_GUEST_OFFER_TTL_MS;
    if (Date.now() - pending.createdAt > offerTtlMs) {
      // Offer expired without answer — rotate a fresh offer
      this._stopSignal(false);
      void this._startSignalGuest(epoch);
      return;
    }

    const fresh = Date.now() - pending.createdAt < SIGNAL_GUEST_FAST_POLL_FOR_MS;
    this._scheduleSignalGuestPoll(epoch, offerId, fresh ? SIGNAL_GUEST_FAST_POLL_MS : SIGNAL_GUEST_POLL_MS);
  }

  _detachPeerHandles(peer: PeerRecord): void {
    if (peer.snapshotDc) peer.snapshotDc.onmessage = null;
    if (peer.dc) {
      peer.dc.onopen = null;
      peer.dc.onmessage = null;
      peer.dc.onclose = null;
      peer.dc.onerror = null;
    }
    if (peer.pc) {
      peer.pc.ondatachannel = null;
      peer.pc.onicecandidate = null;
      peer.pc.onconnectionstatechange = null;
      peer.pc.oniceconnectionstatechange = null;
    }
  }

  _disposePeerHandles(peer: PeerRecord | null | undefined): void {
    if (!peer) return;
    this._disposePeerHandles(peer.retired);
    this._detachPeerHandles(peer);
    try {
      peer.dc?.close();
    } catch {}
    try {
      peer.pc?.close();
    } catch {}
  }

  _disposeAllPeers(): void {
    for (const peer of this._peers.values()) this._disposePeerHandles(peer);
    for (const peer of this._replacements.values()) this._disposePeerHandles(peer);
    this._peers.clear();
    this._replacements.clear();
    this._replacing = false;
  }

  _clearChunks(peerId: string): void {
    const chunkPrefix = `${peerId}:`;
    for (const key of this._chunkBuffers.keys()) {
      if (key.startsWith(chunkPrefix)) this._chunkBuffers.delete(key);
    }
  }

  _ensureBcGuestJoinTimer(epoch: number): void {
    if (this._bcJoinTimer) {
      clearInterval(this._bcJoinTimer);
      this._bcJoinTimer = null;
    }
    const sendJoin = () => {
      if (epoch !== this._sessionEpoch || !this._bc) return;
      if (this.hostPeerId && this._peers.get(this.hostPeerId)?.open) {
        if (this._bcJoinTimer) {
          clearInterval(this._bcJoinTimer);
          this._bcJoinTimer = null;
        }
        return;
      }
      this._postBC({
        sig: 'bc_join',
        roomCode: this.roomCode,
        from: this.localPeerId,
        callsign: this.callsign,
      });
    };
    sendJoin();
    this._bcJoinTimer = setInterval(sendJoin, 500);
  }

  /**
   * True when an existing peer entry on the host is stale/closed and safe to supersede
   * when that same peerId sends a fresh reconnect handshake before `peerTimeoutMs` expires.
   */
  _canSupersedeStalePeer(peer: PeerRecord): boolean {
    if (!peer.open || !peer.dc || peer.dc.readyState !== 'open') return true;
    const staleThreshold = Math.max(this.pingIntervalMs * 2, 4000);
    return Date.now() - peer.lastSeen > staleThreshold;
  }

  _supersedeStalePeer(peerId: string, reason: string): void {
    const existing = this._peers.get(peerId);
    if (!existing) return;
    this._peers.delete(peerId);
    this._disposePeerHandles(existing);
    if (existing.joinedEmitted) {
      this._emitStatus();
      this.onPeerLeft(peerId, reason);
    }
  }

  _startGuestReconnect(prevHostPeerId: string, reason: string): void {
    const epoch = this._sessionEpoch;
    this._reconnecting = true;
    this._reconnectAttempted = true;
    this._reconnectState = 'reconnecting';
    this._reconnectAttempts++;
    this._lastDisconnectReason = reason || 'disconnected';
    this.hostPeerId = null;
    this.state = 'joining';
    this._emitStatus();

    const canBc =
      this.enableBroadcastChannel && (typeof globalThis.BroadcastChannel !== 'undefined' || this._hasCustomBC);
    const canSignal = this._canUseSignal(this._joinEnableTrackers);
    const canTrackers =
      this.enableTrackers &&
      this._joinEnableTrackers &&
      this.trackers.length > 0 &&
      (typeof globalThis.WebSocket !== 'undefined' || this._hasCustomWS);

    if (!canBc && !canTrackers && !canSignal) {
      this._finishReconnectFailed(prevHostPeerId, reason);
      return;
    }

    if (canBc) {
      if (this._bc) {
        this._ensureBcGuestJoinTimer(epoch);
      } else {
        this._startBroadcastChannel(epoch);
      }
    }

    // A replacement already on its way becomes the reconnect attempt.
    const replacement = this._replacements.get(prevHostPeerId);
    this._replacing = false;
    if (replacement) {
      this._replacements.delete(prevHostPeerId);
      this._peers.set(prevHostPeerId, replacement);
      this.hostPeerId = prevHostPeerId;
    } else if (canSignal && !this._signalGuestOffer) {
      this._startSignal(epoch);
    }

    const triggerTrackers = () => {
      if (epoch !== this._sessionEpoch || !this._reconnecting) return;
      if (this._trackerSockets.size > 0) {
        for (const entry of this._trackerSockets.values()) {
          if (entry.state === 'open') {
            void this._announceToTracker(entry, epoch);
          } else if (entry.state === 'closed' || entry.state === 'error') {
            this._connectTracker(entry.url, epoch, 0);
          }
        }
      } else {
        this._startTrackers(epoch);
      }
    };

    if (canTrackers) {
      triggerTrackers();
      if (this._reconnectAnnounceTimer) clearInterval(this._reconnectAnnounceTimer);
      this._reconnectAnnounceTimer = setInterval(triggerTrackers, RECONNECT_TRACKER_RETRY_MS);
    }

    if (this._reconnectTimer) clearTimeout(this._reconnectTimer);
    const giveUp = () => {
      this._reconnectTimer = null;
      if (epoch !== this._sessionEpoch || !this._reconnecting) return;
      if (this.hostPeerId && this._peers.has(this.hostPeerId)) {
        // The host answered and the connection is being set up, which has its own time limit.
        this._reconnectTimer = setTimeout(giveUp, WATCH_INTERVAL_MS);
        return;
      }
      this._finishReconnectFailed(prevHostPeerId, reason);
    };
    this._reconnectTimer = setTimeout(giveUp, this.reconnectTimeoutMs);
  }

  _finishReconnectFailed(prevHostPeerId: string, reason: string): void {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this._reconnectAnnounceTimer) {
      clearInterval(this._reconnectAnnounceTimer);
      this._reconnectAnnounceTimer = null;
    }
    this._reconnecting = false;
    this._hostLink = null;
    this._reconnectState = 'failed';
    this._lastDisconnectReason = reason || this._lastDisconnectReason || 'disconnected';
    this.state = 'closed';
    if (this._bcJoinTimer) {
      clearInterval(this._bcJoinTimer);
      this._bcJoinTimer = null;
    }
    this._stopSignal(false);
    this._emitStatus();
    this.onPeerLeft(prevHostPeerId, reason);
    try {
      this.onReconnectFailed({ reason, roomCode: this.roomCode });
    } catch {
      // Ignore listener exceptions
    }
  }

  _removePeer(peerId: string, reason = 'disconnected'): void {
    this._clearChunks(peerId);
    const peer = this._peers.get(peerId);
    if (!peer) return;
    this._peers.delete(peerId);
    this._disposePeerHandles(peer);

    const isGuestHostDrop = this.role === 'guest' && peerId === this.hostPeerId;
    const isIntentionalClose =
      this._manualClose ||
      reason === 'room_closed' ||
      reason === 'peer_left' ||
      reason === 'kicked' ||
      reason === 'match_in_progress' ||
      reason === 'snapshot_version_mismatch' ||
      reason === 'closed';
    const wasJoined = peer.joinedEmitted || peer.resuming;
    if (isIntentionalClose) {
      if (this.role === 'guest') this._cancelReplacement();
      else this._dropReplacement(peerId);
    }
    if (this.role === 'host' && reason === 'match_in_progress') {
      // The refusal can get lost on a slow link. The guest then asks once more, and should not wait long.
      this._scheduleSignalHostPoll(this._sessionEpoch, SIGNAL_HOST_POLL_MATCH_MS);
    }
    const isTransientDrop =
      isGuestHostDrop &&
      !isIntentionalClose &&
      wasJoined &&
      // Closed before the host said a word is no refusal.
      (!this._reconnectAttempted || peer.resuming) &&
      !this._reconnecting &&
      Boolean(this.roomCode);

    if (isTransientDrop) {
      this._startGuestReconnect(peerId, reason);
      return;
    }

    if (isGuestHostDrop) {
      // An answer can lead nowhere, for example when the host has given up that connection. Then ask again.
      if (!wasJoined && (this._reconnecting || (peer.transport === 'signal' && !isIntentionalClose))) {
        if (!isIntentionalClose && !this._signalGuestOffer && this._canUseSignal(this._joinEnableTrackers)) {
          this._startSignal(this._sessionEpoch);
        }
        return;
      }
      if (this._reconnecting) {
        this._finishReconnectFailed(peerId, reason);
        return;
      }
      this._cancelReplacement();
      this.state = 'closed';
    }

    if (wasJoined) {
      this._emitStatus();
      this.onPeerLeft(peerId, reason);
    }
  }

  _emitStatus(): void {
    safeEmitStatus(this.onStatusChange, this.getStatus());
  }

  _emitError(err: unknown): void {
    safeEmitError(this.onError, err);
  }
}
