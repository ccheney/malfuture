import type { Take } from './acoustics/transients.js';

/** Room for the long clips and voice lines used last. A source that is playing keeps its own reference. */
const RECENT_BYTES = 16 * 1024 * 1024;
/** Decoding takes milliseconds. Past this the caller does without. */
const DECODE_LIMIT_MS = 1500;
const HELD_SECONDS = 2.6;
/** Loops and layers that need the whole clip at once. */
const HELD_KEYS = new Set(['battle_reports', 'battle_rumble', 'convoy', 'turbine', 'horizon', 'canyon']);
/** What plays while the rest of a long clip is decoded. */
const HEAD_SECONDS = 0.75;
const FADE_SECONDS = 0.05;

/** A sound file that has been decoded once, so it is known to be good, and is kept as the small file. */
export class PackedClip {
  readonly bytes: ArrayBuffer;
  readonly duration: number;
  readonly head: AudioBuffer;
  constructor(bytes: ArrayBuffer, duration: number, head: AudioBuffer) {
    this.bytes = bytes;
    this.duration = duration;
    this.head = head;
  }
}

export type Clip = AudioBuffer | PackedClip;

/** Clicks, orders, shots, hits and alerts are short: all of them stay decoded. */
export function staysDecoded(key: string, buffer: AudioBuffer): boolean {
  return HELD_KEYS.has(key) || !(buffer.duration > HELD_SECONDS);
}

export function headOf(ctx: BaseAudioContext, buffer: AudioBuffer, take?: Take): AudioBuffer {
  const { numberOfChannels, length, sampleRate } = buffer;
  const frames = Math.min(length, Math.ceil(((take?.offset ?? 0) + HEAD_SECONDS) * sampleRate));
  const head = ctx.createBuffer(numberOfChannels, frames, sampleRate);
  for (let c = 0; c < numberOfChannels; c++) head.getChannelData(c).set(buffer.getChannelData(c).subarray(0, frames));
  return head;
}

export function decodedTake(clips: readonly Clip[] | undefined): AudioBuffer | undefined {
  const clip = clips?.[0];
  return clip instanceof PackedClip ? undefined : clip;
}

export class PackedClips {
  /** Oldest use first. */
  private readonly _recent = new Map<PackedClip, AudioBuffer>();
  private readonly _opening = new Map<PackedClip, Promise<AudioBuffer | null>>();
  private _bytes = 0;
  private readonly _lifetime = new AbortController();

  dispose(): void {
    this._lifetime.abort();
    this._recent.clear();
    this._opening.clear();
    this._bytes = 0;
  }

  ready(clip: PackedClip): AudioBuffer | null {
    const buffer = this._recent.get(clip);
    if (!buffer) return null;
    this._recent.delete(clip);
    this._recent.set(clip, buffer);
    return buffer;
  }

  /** What a source can start on now, and the clip whose rest `join` has to add. */
  begin(clip: Clip): { buffer: AudioBuffer; rest: PackedClip | null } {
    const buffer = clip instanceof PackedClip ? this.ready(clip) : clip;
    return buffer ? { buffer, rest: null } : { buffer: (clip as PackedClip).head, rest: clip as PackedClip };
  }

  /**
   * `src` has started on the head of `clip`, through `out`. Decode the clip and go on with it from
   * where the head is by then. `src.stop` and `src.onended` stand for the whole sound from here on.
   * If the clip cannot be decoded, the head fades out.
   */
  join(ctx: BaseAudioContext, clip: PackedClip, src: AudioBufferSourceNode, out: GainNode, start: number, take?: Take) {
    const rate = src.playbackRate.value;
    const offset = take?.offset ?? 0;
    const duration = take?.duration ?? clip.duration;
    const stop = src.stop.bind(src);
    let ended = src.onended;
    let headOver = false;
    let headOnly = false;
    src.onended = (event) => {
      headOver = true;
      if (headOnly) ended?.call(src, event);
    };
    Object.defineProperty(src, 'onended', {
      get: () => ended,
      set: (handler) => {
        ended = handler;
      },
    });
    const leaveHead = (): void => {
      headOnly = true;
      if (headOver) ended?.call(src, new Event('ended'));
    };
    src.stop = (when) => {
      stop(when);
      if (!headOnly) leaveHead();
    };
    void this.open(ctx, clip).then((buffer) => {
      if (headOnly || this._lifetime.signal.aborted) return;
      const at = Math.max(ctx.currentTime, start) + 0.005;
      const position = (at - start) * rate;
      if (!buffer || position >= duration) {
        const end = start + (clip.head.duration - offset) / rate;
        if (!headOver) out.gain.setTargetAtTime(0, Math.max(at, end - FADE_SECONDS), FADE_SECONDS / 5);
        leaveHead();
        return;
      }
      const rest = ctx.createBufferSource();
      rest.buffer = buffer;
      rest.playbackRate.value = rate;
      rest.connect(out);
      rest.onended = (event) => {
        rest.disconnect();
        ended?.call(src, event);
      };
      src.stop = (when) => rest.stop(when);
      if (!headOver) stop(at);
      rest.start(at, offset + position, duration - position);
    });
  }

  /** The decoded clip, or null when it cannot be had in time. Asking twice decodes once. */
  open(ctx: BaseAudioContext, clip: PackedClip): Promise<AudioBuffer | null> {
    if (this._lifetime.signal.aborted) return Promise.resolve(null);
    const ready = this.ready(clip);
    if (ready) return Promise.resolve(ready);
    const opening = this._opening.get(clip);
    if (opening) return opening;
    const result = this._decode(ctx, clip).finally(() => this._opening.delete(clip));
    this._opening.set(clip, result);
    return result;
  }

  private async _decode(ctx: BaseAudioContext, clip: PackedClip): Promise<AudioBuffer | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancel: () => void;
    const tooLate = new Promise<null>((resolve) => {
      cancel = () => resolve(null);
      this._lifetime.signal.addEventListener('abort', cancel, { once: true });
      timer = setTimeout(cancel, DECODE_LIMIT_MS);
    });
    try {
      // Decoding takes the bytes away from their owner, so it gets a copy.
      const buffer = await Promise.race([ctx.decodeAudioData(clip.bytes.slice(0)), tooLate]);
      if (this._lifetime.signal.aborted) return null;
      if (buffer) this._keep(clip, buffer);
      return buffer;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      this._lifetime.signal.removeEventListener('abort', cancel!);
    }
  }

  private _keep(clip: PackedClip, buffer: AudioBuffer): void {
    this._recent.set(clip, buffer);
    this._bytes += pcmBytes(buffer);
    for (const [old, pcm] of this._recent) {
      if (this._bytes <= RECENT_BYTES || old === clip) break;
      this._recent.delete(old);
      this._bytes -= pcmBytes(pcm);
    }
  }
}

function pcmBytes(buffer: AudioBuffer): number {
  return buffer.length * buffer.numberOfChannels * 4;
}
