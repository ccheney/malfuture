/** Silence after which a match peer gets one extra ping: a paused match has little other traffic. */
const PROBE_AFTER_MS = 1000;
/** Silence, with that ping unanswered, after which the network path may be dead. */
export const PEER_SILENT_MS = 2000;
export const WATCH_INTERVAL_MS = 500;
/** Far more than two pings' worth. A peer that never reports what it got cannot fill the memory. */
const MAX_PENDING_FRAMES = 2000;
/** More than this may not fit the send buffer of a new connection. The guest then joins again instead. */
const MAX_PENDING_CHARS = 512 * 1024;

/**
 * The message stream between two peers. It outlives the connection that carries it, so a replacement
 * connection goes on where the last one stopped. The channel is ordered and reliable, so counting
 * messages on both sides is enough to know which ones are missing.
 */
export class PeerLink {
  /** Messages received from the other side. */
  got = 0;
  private sent = 0;
  private unacked: string[] = [];
  private unackedChars = 0;

  /** The host names each guest's link with a random key that only that guest learns. */
  key: string;

  constructor(key = '') {
    this.key = key;
  }

  push(frame: string): void {
    this.sent++;
    this.unacked.push(frame);
    this.unackedChars += frame.length;
    while (this.unacked.length > MAX_PENDING_FRAMES || this.unackedChars > MAX_PENDING_CHARS) this.forgetOldest();
  }

  /** Forgets what the other side has received. False when the count cannot belong to this link. */
  ack(got: unknown): boolean {
    const missing = this.sent - Number(got);
    if (!Number.isInteger(got) || missing < 0 || missing > this.unacked.length) return false;
    while (this.unacked.length > missing) this.forgetOldest();
    return true;
  }

  private forgetOldest(): void {
    this.unackedChars -= this.unacked.shift()?.length ?? 0;
  }

  pending(): readonly string[] {
    return this.unacked;
  }
}

/**
 * Measures how long a peer has said nothing. Time counts only while this page runs: after a stall, or
 * in a hidden tab with slow timers, one late check must not make every peer look silent.
 */
export class SilenceMeter {
  quietMs = 0;
  private seenAt = -1;

  /** Returns true when the peer should get a probe. */
  tick(lastSeen: number, elapsedMs: number): boolean {
    if (lastSeen !== this.seenAt) {
      this.seenAt = lastSeen;
      this.quietMs = 0;
      return false;
    }
    const before = this.quietMs;
    this.quietMs += Math.min(elapsedMs, WATCH_INTERVAL_MS * 2);
    return before < PROBE_AFTER_MS && this.quietMs >= PROBE_AFTER_MS;
  }

  get silent(): boolean {
    return this.quietMs >= PEER_SILENT_MS;
  }
}
