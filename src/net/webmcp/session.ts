/**
 * WebMCP session phase and connection state (#167, #297-#301).
 *
 * Wall-clock reads happen here and in `NetSession`, never in the simulation. Nothing in this module
 * touches sim state; it only reads what the bridge passes in.
 */

/** Which tool set is registered: on the home/setup screen, in a multiplayer lobby, in a match, on the end screen, or none. */
export type WebMcpPhase = 'home' | 'lobby' | 'match' | 'ended' | 'none';

/** High-level session lifecycle phase returned by `get_session_status` and `get_lobby_status`. */
export type WebMcpUnifiedPhase =
  | 'home'
  | 'lobby'
  | 'loading'
  | 'live'
  | 'stalled'
  | 'reconnecting'
  | 'disconnected'
  | 'ended';

/** What decides the tool phase (main.ts reads these from the sim, the dialogs and `NetSession`). */
export interface WebMcpPhaseInputs {
  /** A match is open on screen (the sim exists and the match view is up). */
  matchOpen: boolean;
  gameOver: boolean;
  /** The player closed the end screen. */
  endScreenDismissed: boolean;
  online: boolean;
  /** `NetSession.inMatch`: true from launch until the player leaves the session. */
  netInMatch: boolean;
  /** The home/skirmish screen is active (no match running, or the home lobby dialog is open). */
  homeOpen?: boolean;
}

/**
 * `match` while a match runs, `ended` on the end screen, `lobby` in a multiplayer lobby before launch,
 * `home` on the home/skirmish setup screen before launch, else `none`. Between launch and the open
 * match (and after a multiplayer match) the lobby no longer takes ready changes, so no lobby tools
 * are registered there.
 */
export function resolveWebMcpPhase(inputs: WebMcpPhaseInputs): WebMcpPhase {
  if (inputs.matchOpen && !inputs.gameOver) return 'match';
  if (inputs.matchOpen && inputs.gameOver && !inputs.endScreenDismissed) return 'ended';
  if (inputs.online && !inputs.netInMatch) return 'lobby';
  if (inputs.homeOpen && !inputs.netInMatch) return 'home';
  return 'none';
}

/** `offline` skirmish, `live` link, `stalled` snapshots, `disconnected` host, or `ended` match. */
export type WebMcpSessionState = 'offline' | 'live' | 'stalled' | 'disconnected' | 'ended';

/** A guest is stalled when the last host snapshot is older than this. */
export const SESSION_STALL_MS = 2_000;

/** How often main.ts refreshes the multiplayer HUD tag (STALLED, RTT) during an online match. */
export const NET_STATUS_REFRESH_MS = 1_000;

/**
 * Whether the frame loop should refresh the multiplayer HUD status now. A stall is snapshots not
 * arriving, so no network event fires for it; a timed refresh is what lets STALLED and the RTT show.
 * `lastAt` is the frame time of the previous refresh (or a negative number before the first one).
 */
export function shouldRefreshNetStatus(
  now: number,
  lastAt: number,
  { online, inMatch }: { online: boolean; inMatch: boolean }
): boolean {
  if (!online || !inMatch) return false;
  return lastAt < 0 || now < lastAt || now - lastAt >= NET_STATUS_REFRESH_MS;
}

/** What the app reports about the multiplayer link (all fields optional; missing means offline). */
export interface WebMcpSessionInfo {
  role?: 'offline' | 'host' | 'guest';
  /** Guest: the host left or the link dropped. */
  hostLost?: boolean;
  /** Guest: wall-clock ms of the last applied host snapshot (0 before the first one). */
  lastSnapshotAt?: number;
  rttMs?: number | null;
  roomCode?: string;
  inMatch?: boolean;
  peerCount?: number;
  localTeam?: number;
  firstSnapshotReceived?: boolean;
  reconnecting?: boolean;
  reconnectState?: 'idle' | 'reconnecting' | 'failed';
  reconnectAttempts?: number;
  stalled?: boolean;
  stallReason?: string | null;
  stalledPeer?: string | null;
  canCommand?: boolean;
  canReclaimSlot?: boolean;
  recoveryHint?: string | null;
  connectionPhase?: string;
}

export interface WebMcpSessionStatus {
  state: WebMcpSessionState;
  role: 'offline' | 'host' | 'guest';
  /** Guest: ms since the last host snapshot (null before the first one); host and offline: 0. */
  lastAuthoritativeUpdateAgeMs: number | null;
  rttMs: number | null;
  stalled?: boolean;
  reconnecting?: boolean;
  reconnectState?: 'idle' | 'reconnecting' | 'failed';
  peerCount?: number;
  firstSnapshotReceived?: boolean;
  canCommand?: boolean;
  canReclaimSlot?: boolean;
  stallReason?: string | null;
  stalledPeer?: string | null;
  recoveryHint?: string | null;
}

/**
 * `ended` outranks everything (snapshots stop at game over), then `offline`, then `disconnected`.
 * A guest is `stalled` only after its first snapshot: the intro hold can keep the host quiet for
 * many seconds at the start of a match.
 */
export function resolveSessionStatus(
  info: WebMcpSessionInfo | null | undefined,
  { gameOver = false, now = Date.now() }: { gameOver?: boolean; now?: number } = {}
): WebMcpSessionStatus {
  const role = info?.role === 'host' || info?.role === 'guest' ? info.role : 'offline';
  const rttMs = typeof info?.rttMs === 'number' && Number.isFinite(info.rttMs) ? Math.round(info.rttMs) : null;
  const last = Number(info?.lastSnapshotAt) || 0;
  const age = role === 'guest' ? (last > 0 ? Math.max(0, Math.round(now - last)) : null) : 0;
  let state: WebMcpSessionState;
  if (gameOver) state = 'ended';
  else if (role === 'offline') state = 'offline';
  else if (role === 'guest' && info?.hostLost) state = 'disconnected';
  else if (role === 'guest' && age !== null && age > SESSION_STALL_MS) state = 'stalled';
  else state = 'live';

  const out: WebMcpSessionStatus = {
    state,
    role,
    lastAuthoritativeUpdateAgeMs: gameOver ? null : age,
    rttMs: role === 'offline' ? null : rttMs,
  };
  if (gameOver) {
    // Once the match is over, snapshots stop normally: never report stalled, canCommand: true, or suggest reconnect.
    out.stalled = false;
    out.canCommand = false;
    out.reconnecting = false;
    out.reconnectState = 'idle';
    out.canReclaimSlot = false;
    out.stallReason = null;
    out.stalledPeer = null;
    out.recoveryHint = null;
    if (typeof info?.peerCount === 'number') out.peerCount = info.peerCount;
    if (info?.firstSnapshotReceived !== undefined) out.firstSnapshotReceived = Boolean(info.firstSnapshotReceived);
    return out;
  }
  if (info?.stalled !== undefined) out.stalled = Boolean(info.stalled);
  if (info?.reconnecting !== undefined) out.reconnecting = Boolean(info.reconnecting);
  if (info?.reconnectState !== undefined) out.reconnectState = info.reconnectState;
  if (typeof info?.peerCount === 'number') out.peerCount = info.peerCount;
  if (info?.firstSnapshotReceived !== undefined) out.firstSnapshotReceived = Boolean(info.firstSnapshotReceived);
  if (info?.canCommand !== undefined) out.canCommand = Boolean(info.canCommand);
  if (info?.canReclaimSlot !== undefined) out.canReclaimSlot = Boolean(info.canReclaimSlot);
  if (info?.stallReason !== undefined) out.stallReason = info.stallReason;
  if (info?.stalledPeer !== undefined) out.stalledPeer = info.stalledPeer;
  if (info?.recoveryHint !== undefined) out.recoveryHint = info.recoveryHint;
  return out;
}

/**
 * Resolves a single clean phase across home, lobby, loading/match launch, live play, stalls,
 * reconnecting, disconnected, and match end (#298, #299, #300).
 */
export function resolveUnifiedSessionPhase(
  toolPhase: WebMcpPhase,
  info: WebMcpSessionInfo | null | undefined,
  { gameOver = false, now = Date.now() }: { gameOver?: boolean; now?: number } = {}
): WebMcpUnifiedPhase {
  if (gameOver || toolPhase === 'ended') return 'ended';
  if (toolPhase === 'home') return 'home';
  const role = info?.role === 'host' || info?.role === 'guest' ? info.role : 'offline';
  if (role === 'guest' && info?.reconnecting) return 'reconnecting';
  if (role === 'guest' && info?.hostLost) return 'disconnected';
  if (toolPhase === 'lobby') return 'lobby';
  if (toolPhase === 'none') {
    if (info?.inMatch) return 'loading';
    if (role !== 'offline') return 'lobby';
    return 'home';
  }
  const status = resolveSessionStatus(info, { gameOver, now });
  if (role === 'guest' && info?.firstSnapshotReceived === false) return 'loading';
  if (status.state === 'disconnected') return 'disconnected';
  if (status.state === 'stalled') return 'stalled';
  return 'live';
}

/**
 * Tools kept on the end screen: session status and match result stay readable, and post-match chat
 * works, until the player leaves.
 */
export const WEBMCP_ENDED_TOOL_NAMES: readonly string[] = Object.freeze([
  'get_session_status',
  'get_match_status',
  'get_post_match_summary',
  'get_chat_history',
  'send_chat',
]);
