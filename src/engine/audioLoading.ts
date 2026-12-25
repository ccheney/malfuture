export const MAX_CONCURRENT_AUDIO_LOADS = 6;
/** Below this a channel is off: nothing plays on it, so nothing loads for it. */
export const AUDIBLE_LEVEL = 0.005;
const RETRY_FIRST_MS = 1200;
const RETRY_MAX_MS = 15000;

/** The connection or the server failed, so the file may still be there. A missing file is not this. */
export class AudioConnectionError extends Error {}

/** Wait before try `n` (0 is the first retry): 1.2 s, doubling up to 15 s. */
export function audioRetryDelayMs(n: number): number {
  return Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** n);
}

function mayRecover(status: number): boolean {
  return status >= 500 || status === 408 || status === 429;
}

/** The file's bytes, or null when the server says there is no such file. Throws AudioConnectionError. */
export async function fetchAudioFile(url: string): Promise<ArrayBuffer | null> {
  try {
    const res = await fetch(url);
    if (res.ok) return await res.arrayBuffer();
    if (!mayRecover(res.status)) return null;
  } catch {
    // Fall through: no answer, or the connection dropped halfway through the file.
  }
  throw new AudioConnectionError(url);
}

/** Media elements report a missing file and a dead connection with the same error; ask the server which it was. */
export async function probeAudioFile(url: string): Promise<'found' | 'missing' | 'unreachable'> {
  if (typeof fetch !== 'function') return 'missing';
  try {
    const res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
    if (res.ok) return 'found';
    return mayRecover(res.status) ? 'unreachable' : 'missing';
  } catch {
    return 'unreachable';
  }
}

interface AudioLoadJob {
  priority: number;
  load: () => Promise<void>;
  tries: number;
  notBefore: number;
}

/**
 * Loads audio files a few at a time, lowest priority number first, while `isWanted` says someone can
 * hear them. A job that throws AudioConnectionError goes back in the queue. While the connection is
 * down the queue sends one request at a time, further and further apart, until one gets an answer.
 */
export class AudioLoadQueue {
  private _jobs: AudioLoadJob[] = [];
  private _inFlight = 0;
  private _failures = 0;
  private _heldUntil = 0;
  private _timer: ReturnType<typeof setTimeout> | null = null;

  private readonly _isWanted: () => boolean;

  constructor(isWanted: () => boolean) {
    this._isWanted = isWanted;
  }

  add(priority: number, load: () => Promise<void>): void {
    this._jobs.push({ priority, load, tries: 0, notBefore: 0 });
    this.drain();
  }

  drain(): void {
    if (this._timer !== null) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    if (!this._isWanted()) return;
    const now = performance.now();
    while (this._jobs.length > 0 && this._inFlight < (this._failures ? 1 : MAX_CONCURRENT_AUDIO_LOADS)) {
      const job = now < this._heldUntil ? null : this._takeNext(now);
      if (!job) {
        const due = Math.max(this._heldUntil, Math.min(...this._jobs.map((j) => j.notBefore)));
        this._timer = setTimeout(() => {
          this._timer = null;
          this.drain();
        }, due - now);
        return;
      }
      this._inFlight++;
      void this._run(job);
    }
  }

  /** The connection is back: forget the waits. */
  retryNow(): void {
    this._failures = 0;
    this._heldUntil = 0;
    for (const job of this._jobs) job.notBefore = 0;
    this.drain();
  }

  private _takeNext(now: number): AudioLoadJob | null {
    let best = -1;
    for (let i = 0; i < this._jobs.length; i++) {
      const job = this._jobs[i];
      if (job.notBefore <= now && (best < 0 || job.priority < this._jobs[best].priority)) best = i;
    }
    return best < 0 ? null : this._jobs.splice(best, 1)[0];
  }

  private async _run(job: AudioLoadJob): Promise<void> {
    let failed = false;
    try {
      await job.load();
    } catch (err) {
      // Anything else (a file that does not decode) would fail the same way again.
      failed = err instanceof AudioConnectionError;
    }
    this._inFlight--;
    if (failed) {
      const now = performance.now();
      // Requests that were in flight together fail together: that is one failure, not six.
      if (now >= this._heldUntil) this._heldUntil = now + audioRetryDelayMs(this._failures++);
      job.notBefore = now + audioRetryDelayMs(job.tries++);
      this._jobs.push(job);
    } else {
      this._failures = 0;
      this._heldUntil = 0;
    }
    this.drain();
  }
}
