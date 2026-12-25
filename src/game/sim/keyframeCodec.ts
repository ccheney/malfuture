/**
 * Replay keyframes as bytes, relative to the keyframe of tick 0.
 *
 * Playback always holds the tick-0 keyframe. Most of a later one is the same (map, props, roads)
 * or close to it (grids), so a reference or the changed bits replace the value. The bytes never
 * leave this playback: they point into its tick-0 keyframe and hold no format version.
 *
 * Encoding only reads the keyframe, which nothing changes after its capture, so `encodeKeyframe`
 * can stop at any value and go on in a later frame.
 */

import { copyObject } from './copyObject.js';
import type { SimKeyframe } from './serialization.js';

type AnyObject = Record<string, unknown>;

/** Every object of the tick-0 keyframe by number, plus anything a later one needs kept as it is. */
export interface KeyframeBase {
  readonly keyframe: SimKeyframe;
  readonly ids: Map<unknown, number>;
  readonly list: unknown[];
  readonly shapeIds: Map<string, number>;
  /** An object for each prototype and list of fields, which decoding copies and fills in. */
  readonly shapes: AnyObject[];
  readonly protoIds: Map<object | null, number>;
}

/** Values a task handles between two chances to stop. Around half a millisecond. */
const STRIDE = 1500;

const TAG = {
  undefined: 0,
  null: 1,
  false: 2,
  true: 3,
  positive: 4,
  negative: 5,
  float64: 6,
  float32: 7,
  string: 8,
  /** A value the tick-0 keyframe also has. */
  shared: 9,
  /** A value that came earlier in these bytes. */
  repeat: 10,
  array: 11,
  map: 12,
  set: 13,
  object: 14,
  view: 15,
  buffer: 16,
} as const;

const VIEWS = [
  Uint8Array,
  Int8Array,
  Uint8ClampedArray,
  Uint16Array,
  Int16Array,
  Uint32Array,
  Int32Array,
  Float32Array,
  Float64Array,
] as const;
type AnyView = InstanceType<(typeof VIEWS)[number]>;

/** Numbers every value of the tick-0 keyframe. A generator, so a slow machine can spread it out. */
export function* indexKeyframeBase(keyframe: SimKeyframe): Generator<void, KeyframeBase> {
  const base: KeyframeBase = {
    keyframe,
    ids: new Map(),
    list: [],
    shapeIds: new Map(),
    shapes: [],
    protoIds: new Map(),
  };
  const stack: unknown[] = [keyframe];
  let steps = 0;
  while (stack.length > 0) {
    const v = stack.pop();
    if (v === null || (typeof v !== 'object' && typeof v !== 'function') || base.ids.has(v)) continue;
    keep(base, v);
    if (typeof v === 'function' || v instanceof ArrayBuffer) continue;
    if (ArrayBuffer.isView(v)) stack.push(v.buffer);
    else if (Array.isArray(v) || v instanceof Set) for (const x of v) stack.push(x);
    else if (v instanceof Map) for (const [k, x] of v) stack.push(k, x);
    else for (const k of Object.keys(v)) stack.push((v as AnyObject)[k]);
    if (++steps % STRIDE === 0) yield;
  }
  return base;
}

function keep(base: KeyframeBase, v: unknown): number {
  const id = base.list.length;
  base.ids.set(v, id);
  base.list.push(v);
  return id;
}

/** Keeps numbers and the like, so that V8 stores the fields of a copy the way the original does. */
function withoutObjects(v: AnyObject): AnyObject {
  const out = copyObject(v);
  for (const k of Object.keys(out)) if (typeof out[k] === 'object') out[k] = null;
  return out;
}

class ByteWriter {
  bytes = new Uint8Array(1 << 16);
  length = 0;

  private reserve(n: number): void {
    if (this.length + n <= this.bytes.length) return;
    const grown = new Uint8Array(Math.max(this.bytes.length * 2, this.length + n));
    grown.set(this.bytes.subarray(0, this.length));
    this.bytes = grown;
  }

  byte(v: number): void {
    this.reserve(1);
    this.bytes[this.length++] = v;
  }

  /** Seven bits per byte, low bits first. Takes any non-negative safe integer. */
  count(v: number): void {
    this.reserve(8);
    let rest = v;
    while (rest >= 128) {
      this.bytes[this.length++] = (rest % 128) | 128;
      rest = Math.floor(rest / 128);
    }
    this.bytes[this.length++] = rest;
  }

  raw(v: Uint8Array): void {
    this.reserve(v.length);
    this.bytes.set(v, this.length);
    this.length += v.length;
  }

  /** Room for `n` bytes that the caller fills in. */
  space(n: number): Uint8Array {
    this.reserve(n);
    this.length += n;
    return this.bytes.subarray(this.length - n, this.length);
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Buffers are stored as the bits that differ from the tick-0 buffer in the same place, first bytes
 * of every element, then second bytes and so on. Both leave long runs of zeros to compress.
 */
function writeBuffer(out: Uint8Array, now: Uint8Array, before: Uint8Array | null, width: number): void {
  const n = Math.floor(now.length / width);
  let o = 0;
  for (let plane = 0; plane < width; plane++) {
    for (let i = 0, at = plane; i < n; i++, at += width) out[o++] = before ? now[at] ^ before[at] : now[at];
  }
  for (let at = n * width; at < now.length; at++) out[o++] = before ? now[at] ^ before[at] : now[at];
}

function readBuffer(from: Uint8Array, start: number, length: number, before: Uint8Array | null, width: number) {
  const out = new Uint8Array(length);
  const n = Math.floor(length / width);
  let o = start;
  for (let plane = 0; plane < width; plane++) {
    for (let i = 0, at = plane; i < n; i++, at += width) out[at] = before ? from[o++] ^ before[at] : from[o++];
  }
  for (let at = n * width; at < length; at++) out[at] = before ? from[o++] ^ before[at] : from[o++];
  return out.buffer;
}

/** The keyframe as bytes, uncompressed. Yields whenever the caller may want the thread back. */
export function* encodeKeyframe(keyframe: SimKeyframe, base: KeyframeBase): Generator<void, Uint8Array<ArrayBuffer>> {
  const ops = new ByteWriter();
  const floats = new ByteWriter();
  const bulk = new ByteWriter();
  const strings = new Map<string, number>();
  const earlier = new Map<unknown, number>();
  const f64 = new Float64Array(1);
  const f64Bytes = new Uint8Array(f64.buffer);
  const f32 = new Float32Array(1);
  const f32Bytes = new Uint8Array(f32.buffer);

  const stringId = (s: string): number => {
    let id = strings.get(s);
    if (id === undefined) strings.set(s, (id = strings.size));
    return id;
  };
  const shapeId = (v: object, keys: string[]): number => {
    const proto = Object.getPrototypeOf(v) as object | null;
    let protoId = base.protoIds.get(proto);
    if (protoId === undefined) base.protoIds.set(proto, (protoId = base.protoIds.size));
    const name = `${protoId}|${keys.join('\0')}`;
    let id = base.shapeIds.get(name);
    if (id === undefined) {
      base.shapeIds.set(name, (id = base.shapes.length));
      base.shapes.push(withoutObjects(v as AnyObject));
    }
    return id;
  };

  // Values still to write, last first, each next to the tick-0 value in the same place and the
  // element size of the view a buffer belongs to.
  const values: unknown[] = [keyframe];
  const befores: unknown[] = [base.keyframe];
  let width = 1;
  let steps = 0;
  while (values.length > 0) {
    const v = values.pop();
    const before = befores.pop();
    if (++steps % STRIDE === 0) yield;
    if (v === undefined) ops.byte(TAG.undefined);
    else if (v === null) ops.byte(TAG.null);
    else if (typeof v === 'boolean') ops.byte(v ? TAG.true : TAG.false);
    else if (typeof v === 'number') {
      f32[0] = v;
      f64[0] = v;
      if (Number.isSafeInteger(v) && !Object.is(v, -0)) {
        ops.byte(v < 0 ? TAG.negative : TAG.positive);
        ops.count(Math.abs(v));
      } else if (Object.is(f32[0], v)) {
        ops.byte(TAG.float32);
        floats.raw(f32Bytes);
      } else {
        ops.byte(TAG.float64);
        floats.raw(f64Bytes);
      }
    } else if (typeof v === 'string') {
      ops.byte(TAG.string);
      ops.count(stringId(v));
    } else if (base.ids.has(v)) {
      ops.byte(TAG.shared);
      ops.count(base.ids.get(v)!);
    } else if (earlier.has(v)) {
      ops.byte(TAG.repeat);
      ops.count(earlier.get(v)!);
    } else if (v instanceof ArrayBuffer) {
      const now = new Uint8Array(v);
      const old =
        before instanceof ArrayBuffer && before.byteLength === v.byteLength && base.ids.has(before)
          ? new Uint8Array(before)
          : null;
      if (old && sameBytes(now, old)) {
        ops.byte(TAG.shared);
        ops.count(base.ids.get(before)!);
        continue;
      }
      earlier.set(v, earlier.size);
      ops.byte(TAG.buffer);
      ops.byte(width);
      ops.count(v.byteLength);
      ops.count(old ? base.ids.get(before)! + 1 : 0);
      writeBuffer(bulk.space(v.byteLength), now, old, width);
      steps += STRIDE >> 2;
    } else if (ArrayBuffer.isView(v) && VIEWS.some((View) => View === v.constructor)) {
      const view = v as AnyView;
      earlier.set(v, earlier.size);
      ops.byte(TAG.view);
      ops.byte(VIEWS.findIndex((View) => View === view.constructor));
      ops.count(view.byteOffset);
      ops.count(view.length);
      width = view.BYTES_PER_ELEMENT;
      values.push(view.buffer);
      befores.push(ArrayBuffer.isView(before) ? before.buffer : undefined);
    } else if (Array.isArray(v)) {
      earlier.set(v, earlier.size);
      ops.byte(TAG.array);
      ops.count(v.length);
      const old = Array.isArray(before) ? before : null;
      for (let i = v.length - 1; i >= 0; i--) {
        values.push(v[i]);
        befores.push(old?.[i]);
      }
    } else if (v instanceof Map) {
      earlier.set(v, earlier.size);
      ops.byte(TAG.map);
      ops.count(v.size);
      const old = before instanceof Map ? before : null;
      for (const [k, x] of [...v].reverse()) {
        values.push(x, k);
        befores.push(old?.get(k), undefined);
      }
    } else if (v instanceof Set) {
      earlier.set(v, earlier.size);
      ops.byte(TAG.set);
      ops.count(v.size);
      for (const x of [...v].reverse()) {
        values.push(x);
        befores.push(undefined);
      }
    } else if (typeof v !== 'object' || v instanceof Date || ArrayBuffer.isView(v)) {
      // Functions are kept by reference in a keyframe anyway; the rest does not occur in practice.
      ops.byte(TAG.shared);
      ops.count(keep(base, v));
    } else {
      earlier.set(v, earlier.size);
      const keys = Object.keys(v);
      ops.byte(TAG.object);
      ops.count(shapeId(v, keys));
      const old = before && typeof before === 'object' ? (before as AnyObject) : null;
      for (let i = keys.length - 1; i >= 0; i--) {
        values.push((v as AnyObject)[keys[i]]);
        befores.push(old?.[keys[i]]);
      }
    }
  }

  const names = new TextEncoder().encode(JSON.stringify([...strings.keys()]));
  const head = new Uint32Array([names.length, ops.length, floats.length, bulk.length]);
  const out = new Uint8Array(head.byteLength + names.length + ops.length + floats.length + bulk.length);
  let at = 0;
  for (const part of [
    new Uint8Array(head.buffer),
    names,
    ...[ops, floats, bulk].map((w) => w.bytes.subarray(0, w.length)),
  ]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export function decodeKeyframe(bytes: Uint8Array<ArrayBuffer>, base: KeyframeBase): SimKeyframe {
  const head = new Uint32Array(bytes.slice(0, 16).buffer);
  let op = 16 + head[0];
  let num = op + head[1];
  let bulk = num + head[2];
  const strings = JSON.parse(new TextDecoder().decode(bytes.subarray(16, op))) as string[];
  const floats = new DataView(bytes.buffer, bytes.byteOffset);
  const earlier: unknown[] = [];
  const count = (): number => {
    let v = 0;
    let scale = 1;
    for (;;) {
      const b = bytes[op++];
      v += (b & 127) * scale;
      if (b < 128) return v;
      scale *= 128;
    }
  };
  const read = (): unknown => {
    switch (bytes[op++]) {
      case TAG.undefined:
        return undefined;
      case TAG.null:
        return null;
      case TAG.false:
        return false;
      case TAG.true:
        return true;
      case TAG.positive:
        return count();
      case TAG.negative:
        return -count();
      case TAG.float64:
        num += 8;
        return floats.getFloat64(num - 8, true);
      case TAG.float32:
        num += 4;
        return floats.getFloat32(num - 4, true);
      case TAG.string:
        return strings[count()];
      case TAG.shared:
        return base.list[count()];
      case TAG.repeat:
        return earlier[count()];
      case TAG.array: {
        const out: unknown[] = new Array(count());
        earlier.push(out);
        for (let i = 0; i < out.length; i++) out[i] = read();
        return out;
      }
      case TAG.map: {
        const out = new Map<unknown, unknown>();
        earlier.push(out);
        for (let left = count(); left > 0; left--) {
          const key = read();
          out.set(key, read());
        }
        return out;
      }
      case TAG.set: {
        const out = new Set<unknown>();
        earlier.push(out);
        for (let left = count(); left > 0; left--) out.add(read());
        return out;
      }
      case TAG.object: {
        const out = copyObject(base.shapes[count()]);
        earlier.push(out);
        for (const k of Object.keys(out)) out[k] = read();
        return out;
      }
      case TAG.view: {
        const slot = earlier.push(null) - 1;
        const View = VIEWS[bytes[op++]];
        const offset = count();
        const length = count();
        return (earlier[slot] = new View(read() as ArrayBuffer, offset, length));
      }
      case TAG.buffer: {
        const width = bytes[op++];
        const length = count();
        const ref = count();
        const before = ref ? new Uint8Array(base.list[ref - 1] as ArrayBuffer) : null;
        const out = readBuffer(bytes, bulk, length, before, width);
        bulk += length;
        earlier.push(out);
        return out;
      }
      default:
        throw new Error('Damaged replay keyframe');
    }
  };
  const keyframe = read() as SimKeyframe;
  if (op !== 16 + head[0] + head[1] || num !== op + head[2] || bulk !== bytes.length) {
    throw new Error('Damaged replay keyframe');
  }
  return keyframe;
}
