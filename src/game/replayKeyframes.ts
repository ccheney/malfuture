/** The keyframes of one replay playback: which ones it keeps, and how they are stored. */

import { decodeKeyframe, encodeKeyframe, indexKeyframeBase, type KeyframeBase } from './sim/keyframeCodec.js';
import type { SimKeyframe } from './sim/serialization.js';
import { gunzipBytes, gzipBytes } from './storageWorker.js';

/** A playback keyframe: a whole-sim keyframe when the sim supports it, else a serialized snapshot. */
export type PlaybackKeyframe = SimKeyframe | Record<string, unknown>;

/** Kept over the whole replay for jumps: one every 30 s at 20 Hz. */
export const KEYFRAME_INTERVAL_TICKS = 600;
/** Extra ones around the playhead for going back in steps of 10 s, as the bracket keys do. */
export const NEAR_INTERVAL_TICKS = 200;
/** How far from the playhead the extra ones are kept. */
const NEAR_WINDOW_TICKS = 2400;
const MAX_NEAR_KEYFRAMES = 8;
/**
 * Most keyframes a playback keeps as objects, apart from those near the playhead. The first holds
 * 15 to 23 MB and each later one 5 to 9 MB (two to six teams, 12 minutes in), so they are packed
 * soon after their capture. This limit counts when packing cannot keep up or does not work.
 */
export const MAX_PLAYBACK_KEYFRAMES = 12;
/**
 * A packed keyframe takes 0.3 to 1 MB, so an hour of most matches fits at one every 30 s. Past
 * either limit the keyframe closest to its neighbours goes first; tick 0 and the newest always
 * stay. A seek then fast-forwards a little further.
 */
const MAX_PACKED_BYTES = 72e6;

/** Packing takes this much time at once, then lets a frame pass. */
const PACK_SLICE_MS = 3;
const PACK_PAUSE_MS = 16;

/** How long a worker may take to answer. After that the page does the work itself. */
const WORKER_TIMEOUT_MS = 3000;

interface Entry {
  /** `hash` of the match at that tick, to check a restore against. */
  hash: string;
  /** Checksum of the bytes before compression. */
  sum: number;
  /** The keyframe as objects, until it is packed. */
  full: PlaybackKeyframe | null;
  packed: Uint8Array<ArrayBuffer> | null;
}

export function isSimKeyframe(kf: PlaybackKeyframe | null | undefined): kf is SimKeyframe {
  return kf?.kind === 'sim-keyframe';
}

/** Any flipped, missing or added byte changes it. */
function checksum(bytes: Uint8Array): number {
  const words = new Int32Array(bytes.buffer, bytes.byteOffset, bytes.length >> 2);
  let h = bytes.length;
  for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words[i], 0x01000193);
  for (let i = words.length * 4; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
  return h;
}

type GzipReply = { id: number; ok: boolean; bytes?: Uint8Array<ArrayBuffer>; error?: string };

/** Runs gzip in a storage worker of its own; browsers compress a stream on the thread that asks. */
class GzipWorker {
  private worker: Worker | null = null;
  private failed = false;
  private stopped = false;
  private lastId = 0;
  private readonly waiting = new Map<number, (reply: GzipReply) => void>();

  /** `gzip` takes `bytes` away from the caller. */
  async run(action: 'gzip' | 'gunzip', bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
    if (this.stopped) throw new Error('Replay playback is over');
    const worker = this.start();
    if (worker) {
      const id = ++this.lastId;
      const reply = await new Promise<GzipReply>((resolve) => {
        this.waiting.set(id, resolve);
        setTimeout(() => this.waiting.has(id) && this.fail('Storage worker does not answer'), WORKER_TIMEOUT_MS);
        worker.postMessage({ id, action, bytes }, action === 'gzip' ? [bytes.buffer] : []);
      });
      if (reply.ok && reply.bytes) return reply.bytes;
      if (action === 'gzip' || this.stopped) throw new Error(reply.error || `${action} failed`);
    }
    return action === 'gzip' ? (await gzipBytes(bytes)).bytes : gunzipBytes(bytes);
  }

  stop(): void {
    this.stopped = true;
    this.end('Replay playback is over');
  }

  /** The worker, or null when this browser cannot run one. */
  private start(): Worker | null {
    if (this.worker || this.failed || typeof Worker === 'undefined') return this.worker;
    try {
      this.worker = new Worker(new URL('./storageWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      this.failed = true;
      return null;
    }
    this.worker.onmessage = ({ data }: MessageEvent<GzipReply>) => {
      this.waiting.get(data.id)?.(data);
      this.waiting.delete(data.id);
    };
    this.worker.onerror = () => this.fail('Storage worker failed');
    return this.worker;
  }

  private fail(error: string): void {
    this.failed = true;
    this.end(error);
  }

  private end(error: string): void {
    this.worker?.terminate();
    this.worker = null;
    for (const [id, resolve] of this.waiting) resolve({ id, ok: false, error });
    this.waiting.clear();
  }
}

export class ReplayKeyframes {
  private readonly playhead: () => number;
  private readonly maxFull: number;
  private readonly byTick = new Map<number, Entry>();
  private readonly gzip = new GzipWorker();
  private base: KeyframeBase | null = null;
  private packing = false;
  private disposed = false;

  constructor(playhead: () => number, maxFull: number) {
    this.playhead = playhead;
    this.maxFull = maxFull;
  }

  get size(): number {
    return this.byTick.size;
  }

  keys(): IterableIterator<number> {
    return this.byTick.keys();
  }

  has(tick: number): boolean {
    return this.byTick.has(tick);
  }

  /** The keyframe if it is not packed. Tick 0 never is. */
  get(tick: number): PlaybackKeyframe | undefined {
    return this.byTick.get(tick)?.full ?? undefined;
  }

  /** The keyframe, unpacked if need be. Undefined when that fails; it is gone then. */
  async load(tick: number): Promise<PlaybackKeyframe | undefined> {
    const entry = this.byTick.get(tick);
    if (!entry?.packed || !this.base) return this.get(tick);
    try {
      const bytes = await this.gzip.run('gunzip', entry.packed);
      if (checksum(bytes) !== entry.sum) throw new Error('Damaged replay keyframe');
      return decodeKeyframe(bytes, this.base);
    } catch {
      this.byTick.delete(tick);
      return undefined;
    }
  }

  /** Hash of the match when the keyframe was made. */
  hash(tick: number): string {
    return this.byTick.get(tick)?.hash ?? '';
  }

  delete(tick: number): boolean {
    return this.byTick.delete(tick);
  }

  /** The last keyframe at or before `tick`, or -1. `ready` skips the packed ones. */
  lastBefore(tick: number, ready = false): number {
    let best = -1;
    for (const [t, entry] of this.byTick) if (t <= tick && t > best && (!ready || entry.full)) best = t;
    return best;
  }

  add(tick: number, keyframe: PlaybackKeyframe, hash = ''): void {
    this.byTick.set(tick, { hash, sum: 0, full: keyframe, packed: null });
    this.thin();
    void this.pack();
  }

  /** Playback is over. */
  dispose(): void {
    this.disposed = true;
    this.byTick.clear();
    this.base = null;
    this.gzip.stop();
  }

  private thin(): void {
    const playhead = this.playhead();
    const distance = (t: number) => Math.abs(t - playhead);
    const ticks = [...this.byTick.keys()].sort((a, b) => a - b);
    const newest = ticks[ticks.length - 1];
    const near = new Set(
      ticks
        .filter((t) => t > 0 && distance(t) <= NEAR_WINDOW_TICKS)
        .sort((a, b) => distance(a) - distance(b))
        .slice(0, MAX_NEAR_KEYFRAMES)
    );
    const far = ticks.filter((t) => {
      if (near.has(t)) return false;
      if (t % KEYFRAME_INTERVAL_TICKS === 0 || t === newest) return true;
      this.byTick.delete(t);
      return false;
    });
    const isFull = (t: number) => this.byTick.get(t)?.packed === null;
    const packedBytes = (t: number) => this.byTick.get(t)?.packed?.byteLength ?? 0;
    const dropClosest = (candidate: (t: number) => boolean): boolean => {
      let drop = -1;
      let least = Infinity;
      for (let i = 1; i < far.length - 1; i++) {
        const gap = far[i + 1] - far[i - 1];
        if (gap >= least || !candidate(far[i])) continue;
        least = gap;
        drop = i;
      }
      if (drop < 0) return false;
      this.byTick.delete(far[drop]);
      far.splice(drop, 1);
      return true;
    };
    while (far.filter(isFull).length > this.maxFull && dropClosest(isFull));
    while (far.reduce((sum, t) => sum + packedBytes(t), 0) > MAX_PACKED_BYTES && dropClosest((t) => !isFull(t)));
  }

  /** Pack the keyframes one after the other, a little at a time so that playback stays smooth. */
  private async pack(): Promise<void> {
    if (this.packing) return;
    this.packing = true;
    try {
      const first = this.get(0);
      while (isSimKeyframe(first) && !this.disposed) {
        const next = [...this.byTick].find(([tick, entry]) => tick !== 0 && isSimKeyframe(entry.full));
        if (!next) return;
        const [tick, entry] = next;
        this.base ??= await inSlices(indexKeyframeBase(first));
        const bytes = await inSlices(encodeKeyframe(entry.full as SimKeyframe, this.base));
        if (this.disposed) return;
        const sum = checksum(bytes);
        const packed = await this.gzip.run('gzip', bytes);
        if (this.byTick.get(tick) !== entry) continue;
        entry.sum = sum;
        entry.packed = packed;
        entry.full = null;
        this.thin();
      }
    } catch {
      // It stays as it is and counts against `maxFull`. The next keyframe starts another try.
    } finally {
      this.packing = false;
    }
  }
}

async function inSlices<T>(steps: Generator<void, T>): Promise<T> {
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, PACK_PAUSE_MS));
    const start = performance.now();
    do {
      const step = steps.next();
      if (step.done) return step.value;
    } while (performance.now() - start < PACK_SLICE_MS);
  }
}
