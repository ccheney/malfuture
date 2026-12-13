/** Lossless V1 snapshot encoding. Input is the already rounded JSON wire model. */
import { FIELD_NAMES, STRING_VALUES, fieldIds, stringIds } from './snapshotSymbols.js';
import type { NetSnapshot } from '../game/types.js';
import { CHANNEL_MAX_BUFFERED_BYTES as MAX_BYTES } from './snapshotFrames.js';

const MAX_DEPTH = 48;
const ESCAPE = 255;
const utf8 = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

// 0..127 small nonnegative numbers, 128..159 small arrays, 160..191
// small records. Counted records omit undefined fields as JSON does.
const ARRAY = 128;
const RECORD = 160;
const NIL = 192;
const FALSE = 193;
const TRUE = 194;
const STRING = 195;
const SYMBOL = 196;
const LONG_LIST = 197;
const LONG_RECORD = 198;
const INTEGER = 199;
const SHORT = 200;
const HUNDREDTHS = 201;
const DOUBLE = 202;
const MINUS_ONE = 203;

class Writer {
  bytes = new Uint8Array(16384);
  view = new DataView(this.bytes.buffer);
  pos = 0;

  reserve(count: number): void {
    const end = this.pos + count;
    if (end <= this.bytes.length) return;
    if (end > MAX_BYTES) throw new RangeError('Snapshot too large');
    const next = new Uint8Array(Math.max(end, Math.min(MAX_BYTES, this.bytes.length * 2)));
    next.set(this.bytes);
    this.bytes = next;
    this.view = new DataView(next.buffer);
  }

  text(value: string): void {
    // Most escaped field names and transient event labels are short ASCII.
    // Encode them in place without a temporary subarray or encoder result.
    if (value.length <= 64 && this.pos + 2 + value.length * 3 <= this.bytes.length) {
      const start = this.pos + 2;
      const bytes = this.bytes;
      let i = 0;
      for (; i < value.length; i++) {
        const code = value.charCodeAt(i);
        if (code > 127) break;
        bytes[start + i] = code;
      }
      if (i === value.length) {
        this.view.setUint16(this.pos, i, true);
        this.pos = start + i;
        return;
      }
    }
    if (value.length < 65535 && !/[\uD800-\uDFFF]/u.test(value)) {
      this.reserve(2 + Math.min(65535, value.length * 3));
      const { read, written } = utf8.encodeInto(value, this.bytes.subarray(this.pos + 2));
      if (read === value.length && written < 65535) {
        this.view.setUint16(this.pos, written, true);
        this.pos += 2 + written;
        return;
      }
    }
    // A truncated user name may end halfway through a surrogate pair.
    // Preserve raw code units for those names and long strings.
    this.reserve(6 + value.length * 2);
    this.view.setUint16(this.pos, 65535, true);
    this.view.setUint32(this.pos + 2, value.length, true);
    this.pos += 6;
    for (let i = 0; i < value.length; i++) {
      this.view.setUint16(this.pos, value.charCodeAt(i), true);
      this.pos += 2;
    }
  }

  value(v: unknown, depth: number): void {
    if (depth > MAX_DEPTH) throw new RangeError('Snapshot too deep');
    if (this.pos + 9 > this.bytes.length) this.reserve(9);
    // Numeric columns dominate both full rows and patches. Keep this
    // recursive entry point small, with one depth and size check per value.
    if (typeof v === 'number') this.writeNumber(v);
    else this.writeOther(v, depth);
  }

  private writeNumber(v: number): void {
    if (v === (v | 0)) {
      if (v >= 0 && v < ARRAY) this.bytes[this.pos++] = v;
      else if (v === -1) this.bytes[this.pos++] = MINUS_ONE;
      else if (v >= -32768 && v <= 32767) {
        this.bytes[this.pos++] = SHORT;
        this.view.setInt16(this.pos, v, true);
        this.pos += 2;
      } else {
        this.bytes[this.pos++] = INTEGER;
        this.view.setInt32(this.pos, v, true);
        this.pos += 4;
      }
    } else {
      const cents = Math.round(v * 100);
      // Require an exact round trip. Weather timers, resources, large IDs etc.
      // use float64 whenever a compact decimal would change even one bit.
      if (cents >= -16384 && cents <= 49151 && cents / 100 === v) {
        this.bytes[this.pos++] = HUNDREDTHS;
        this.view.setUint16(this.pos, cents + 16384, true);
        this.pos += 2;
      } else if (Number.isFinite(v)) {
        this.bytes[this.pos++] = DOUBLE;
        this.view.setFloat64(this.pos, v, true);
        this.pos += 8;
      } else this.bytes[this.pos++] = NIL;
    }
  }

  private writeOther(v: unknown, depth: number): void {
    if (v == null) this.bytes[this.pos++] = NIL;
    else if (typeof v === 'boolean') this.bytes[this.pos++] = v ? TRUE : FALSE;
    else if (typeof v === 'string') {
      const id = stringIds.get(v);
      if (id === undefined) {
        this.bytes[this.pos++] = STRING;
        this.text(v);
      } else {
        this.bytes[this.pos++] = SYMBOL;
        this.bytes[this.pos++] = id;
      }
    } else if (Array.isArray(v)) {
      if (v.length < 32) this.bytes[this.pos++] = ARRAY + v.length;
      else {
        if (v.length > 65535) throw new RangeError('Snapshot list too large');
        this.bytes[this.pos++] = LONG_LIST;
        this.view.setUint16(this.pos, v.length, true);
        this.pos += 2;
      }
      for (let i = 0; i < v.length; i++) this.value(v[i], depth + 1);
    } else {
      if (
        typeof v !== 'object' ||
        (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null)
      ) {
        throw new TypeError('Unsupported snapshot field');
      }
      const obj = v as Record<string, unknown>;
      const keys = Object.keys(obj);
      const at = this.pos++;
      const long = keys.length >= 32;
      if (long) this.pos++;
      let count = 0;
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const entry = obj[key];
        if (entry === undefined) continue;
        if (key === '__proto__' || ++count > 255) throw new RangeError('Unsupported snapshot record');
        if (this.pos >= this.bytes.length) this.reserve(1);
        const id = fieldIds.get(key);
        this.bytes[this.pos++] = id ?? ESCAPE;
        if (id === undefined) this.text(key);
        this.value(entry, depth + 1);
      }
      this.bytes[at] = long ? LONG_RECORD : RECORD + count;
      if (long) this.bytes[at + 1] = count;
    }
  }
}

function isSnapshot(value: unknown): value is NetSnapshot {
  const snap = value as Partial<NetSnapshot> | null;
  return Boolean(
    snap &&
    Number.isSafeInteger(snap.tick) &&
    Number.isFinite(snap.time) &&
    Array.isArray(snap.units) &&
    Array.isArray(snap.teams) &&
    Array.isArray(snap.buildings)
  );
}

// Reuse scratch storage, never retain the caller's snapshot or alias a send.
let writer: Writer | undefined;
export function encodeBinarySnapshot(snapshot: NetSnapshot): Uint8Array | null {
  if (!isSnapshot(snapshot)) return null;
  const w = (writer ??= new Writer());
  w.pos = 0;
  try {
    w.value(snapshot, 0);
    return w.bytes.slice(0, w.pos);
  } catch {
    return null;
  }
}

// A bounded cache for repeated ASCII keys outside the V1 symbol table.
// Compare every byte on a hit. Collisions and packet order cannot change
// the result. Player-provided text values aren't retained between packets.
const decodedNames = new Array<string>(256);

class Reader {
  readonly bytes: Uint8Array;
  readonly view: DataView;
  pos = 0;
  // Every child requires at least one byte. Reserve its budget before
  // allocating, including children of incomplete nested arrays.
  private remainingValues: number;
  constructor(bytes: Uint8Array) {
    this.remainingValues = bytes.length - 1;
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  text(field = false): string {
    const length = this.view.getUint16(this.pos, true);
    this.pos += 2;
    if (length === 65535) {
      const count = this.view.getUint32(this.pos, true);
      this.pos += 4;
      if (count > (this.bytes.length - this.pos) / 2) throw new RangeError('Truncated UTF-16 string');
      let result = '';
      for (let i = 0; i < count; i++) {
        result += String.fromCharCode(this.view.getUint16(this.pos, true));
        this.pos += 2;
      }
      return result;
    }
    const start = this.pos;
    this.pos += length;
    if (this.pos > this.bytes.length) throw new RangeError('Truncated string');
    if (length === 0) return '';
    if (length <= 64) {
      const slot = ((length << 4) ^ this.bytes[start] ^ (this.bytes[this.pos - 1] * 17)) & 255;
      const cached = decodedNames[slot];
      if (field && cached?.length === length) {
        let j = 0;
        while (j < length && cached.charCodeAt(j) === this.bytes[start + j]) j++;
        if (j === length) return cached;
      }
      let ascii = '';
      let i = start;
      for (; i < this.pos && this.bytes[i] < 128; i++) ascii += String.fromCharCode(this.bytes[i]);
      if (i === this.pos) {
        if (field) decodedNames[slot] = ascii;
        return ascii;
      }
    }
    return decoder.decode(this.bytes.subarray(start, this.pos));
  }

  value(depth: number): unknown {
    if (depth > MAX_DEPTH) throw new RangeError('Snapshot too deep');
    const tag = this.view.getUint8(this.pos++);
    if (tag < ARRAY) return tag;
    // Small integers and the two compact 16-bit forms dominate movement
    // patches. Keep them together on the recursive read path.
    if (tag === HUNDREDTHS || tag === SHORT) {
      const offset = this.pos;
      this.pos += 2;
      return tag === SHORT ? this.view.getInt16(offset, true) : (this.view.getUint16(offset, true) - 16384) / 100;
    }
    return this.readOther(tag, depth);
  }

  private readOther(tag: number, depth: number): unknown {
    if (tag < RECORD || tag === LONG_LIST) {
      let length = tag - ARRAY;
      if (tag === LONG_LIST) {
        length = this.view.getUint16(this.pos, true);
        this.pos += 2;
      }
      this.remainingValues -= length;
      if (length > this.bytes.length - this.pos || this.remainingValues < 0) throw new RangeError('Truncated list');
      const result: unknown[] = new Array(length);
      for (let i = 0; i < length; i++) result[i] = this.value(depth + 1);
      return result;
    }
    if (tag < NIL || tag === LONG_RECORD) {
      const count = tag === LONG_RECORD ? this.view.getUint8(this.pos++) : tag - RECORD;
      this.remainingValues -= count;
      if (this.remainingValues < 0) throw new RangeError('Truncated record');
      const obj: Record<string, unknown> = {};
      for (let i = 0; i < count; i++) {
        const id = this.view.getUint8(this.pos++);
        const key = id === ESCAPE ? this.text(true) : FIELD_NAMES[id];
        if (key === undefined || key === '__proto__') throw new TypeError('Invalid field');
        obj[key] = this.value(depth + 1);
      }
      return obj;
    }
    switch (tag) {
      case NIL:
        return null;
      case TRUE:
        return true;
      case FALSE:
        return false;
      case MINUS_ONE:
        return -1;
      case STRING:
        return this.text();
      case SYMBOL: {
        const symbol = STRING_VALUES[this.view.getUint8(this.pos++)];
        if (symbol === undefined) throw new TypeError('Unknown symbol');
        return symbol;
      }
      case INTEGER: {
        this.pos += 4;
        return this.view.getInt32(this.pos - 4, true);
      }
      case DOUBLE: {
        this.pos += 8;
        const v = this.view.getFloat64(this.pos - 8, true);
        if (!Number.isFinite(v)) throw new TypeError('Invalid number');
        return v;
      }
      default:
        throw new TypeError('Unknown value');
    }
  }
}

export function decodeBinarySnapshot(bytes: Uint8Array): NetSnapshot | null {
  if (!bytes.length || bytes.length > MAX_BYTES) return null;
  const r = new Reader(bytes);
  try {
    const snap = r.value(0);
    return r.pos === bytes.length && isSnapshot(snap) ? snap : null;
  } catch {
    return null;
  }
}
