/** What became of a command, for the agent interface and for the refusals a player is shown. */

export type WebMcpCommandStatus = 'applied' | 'rejected' | 'held' | 'sent' | 'unsent';

export interface WebMcpDispatchResult {
  ok: boolean;
  remote?: boolean;
  error?: string;
  /** applied (ran), held (queued for the intro start), sent (no answer), rejected, unsent. */
  status?: WebMcpCommandStatus;
  /** Guest command sequence number the host answered (the `cmd_ack` seq). */
  commandId?: number;
  /** Optional client-supplied idempotency key. */
  requestId?: string;
  /** True when the host replayed a cached outcome for a retried `requestId`. */
  deduplicated?: boolean;
  /** Refusal code (`INSUFFICIENT_CREDITS`, ...) and the team's own have/need. */
  reason?: string;
  have?: number;
  need?: number;
  missing?: string[];
}

/** A NetSession `cmd_ack` as a dispatch result for the bridge. */
export function ackToDispatchResult(ack: {
  seq: number;
  status: WebMcpCommandStatus;
  requestId?: string;
  deduplicated?: boolean;
  reason?: string;
  have?: number;
  need?: number;
  missing?: string[];
}): WebMcpDispatchResult {
  return {
    ok: ack.status !== 'rejected' && ack.status !== 'unsent',
    remote: true,
    status: ack.status,
    ...(ack.seq ? { commandId: ack.seq } : {}),
    ...(ack.requestId ? { requestId: ack.requestId } : {}),
    ...(ack.deduplicated ? { deduplicated: true } : {}),
    ...(ack.reason ? { reason: ack.reason } : {}),
    ...(ack.have !== undefined ? { have: ack.have } : {}),
    ...(ack.need !== undefined ? { need: ack.need } : {}),
    ...(ack.missing?.length ? { missing: [...ack.missing] } : {}),
  };
}

export const FAILURE_TEXT: Record<string, string> = {
  UNKNOWN_TYPE: 'unknown or unavailable type',
  TEAM_DEFEATED: 'your team is defeated',
  MISSING_PREREQ: 'missing prerequisites',
  QUEUE_FULL: 'queue is full',
  BUILD_PENDING: 'a structure is already queued or waiting to be placed',
  POP_CAP: 'population cap reached (upgrade the Construction Yard)',
  INSUFFICIENT_CREDITS: 'not enough Vitrix credits',
  INSUFFICIENT_ALLOY: 'not enough Alloy',
  ALREADY_RESEARCHED: 'already researched',
  ALREADY_QUEUED: 'already queued',
  INVALID_AMOUNT: 'amount must be a positive number',
  CREDIT_STORAGE_FULL: 'credit storage is full',
  ALLOY_STORAGE_FULL: 'Alloy storage is full',
  OUT_OF_INFLUENCE: 'outside build range',
  BLOCKED_BY_PROP: 'blocked by a prop',
  BLOCKED_EXIT_ZONE: 'blocks a production exit',
  BLOCKED_TERRAIN: 'blocked terrain',
  BLOCKED_ENTITY: 'blocked by a unit or structure',
  BUILDING_CAP: 'structure cap reached for Nomadic Protocol',
  YARD_CAP: 'maximum Construction Yards reached for Nomadic Protocol',
  ZERO_BASE_MODE: 'base building and unit training are disabled in Tactical Gauntlet',
  NOT_YOUR_UNIT: 'no alive local-team units matched',
  INVALID_COORDS: 'coordinates must be finite numbers',
  BUILDING_NOT_FOUND: 'owned building not found',
  NO_TARGET: 'target is missing or invalid',
  NOT_IN_MATCH: 'not currently in an active match',
  NO_SEAT: 'this client does not hold a commanding seat in the match',
  UNSUPPORTED_COMMAND: 'unsupported command',
  ALREADY_MAX_TIER: 'Construction Yard is already at maximum tier',
  REJECTED: 'rejected by the simulation',
};

/** Plain text for a command failure code (the host's `cmd_ack` reason or a local pre-check). */
export function commandFailureText(code: string | null | undefined): string {
  return (code && FAILURE_TEXT[code]) || FAILURE_TEXT.REJECTED;
}
