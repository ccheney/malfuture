/** Private capabilities. No bearer secret belongs in a lobby, save or replay. */
export type SeatStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function issueSeatToken(proof?: string): string {
  // A separate random value rotates the capability even on a rematch with the same host key.
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const secret = Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('');
  return proof ? secret + '.' + proof : secret;
}

/** Same-tab reloads may rejoin. A denied storage permission still permits in-memory reconnects. */
export class GuestSeat {
  private current?: { roomCode: string; seatToken: string };
  private storage?: SeatStorage;
  constructor(storage?: SeatStorage) {
    this.storage = storage;
  }
  save(roomCode: string, seatToken: string) {
    this.current = { roomCode, seatToken };
    try {
      (this.storage ?? globalThis.sessionStorage)?.setItem('malfuture.seat', JSON.stringify(this.current));
    } catch {
      // Private browsing or storage disabled.
    }
  }
  load(roomCode: string): string | undefined {
    if (this.current?.roomCode === roomCode) return this.current.seatToken;
    try {
      const saved = JSON.parse((this.storage ?? globalThis.sessionStorage)?.getItem('malfuture.seat') || 'null');
      if (saved?.roomCode === roomCode && typeof saved.seatToken === 'string') return saved.seatToken;
    } catch {
      // Ignore unavailable or corrupt data.
    }
    return undefined;
  }
}

const heavy = new Set(['move', 'attackMove', 'attackTarget', 'placeBuilding', 'patrol', 'gather', 'guard']);

/** Bound both total work and costly path/placement requests per authenticated seat. */
export class CommandBudget {
  private at = performance.now();
  private total = 60;
  private expensive = 20;
  take(command: string, now = performance.now()): boolean {
    const elapsed = Math.max(0, now - this.at) / 1000;
    this.at = now;
    this.total = Math.min(60, this.total + elapsed * 30);
    this.expensive = Math.min(20, this.expensive + elapsed * 10);
    const costly = heavy.has(command);
    if (this.total < 1 || (costly && this.expensive < 1)) return false;
    this.total--;
    if (costly) this.expensive--;
    return true;
  }
}
