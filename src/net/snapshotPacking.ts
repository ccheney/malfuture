/**
 * Shrinks an encoded snapshot by replacing repeated bytes with references to earlier ones, in the packet
 * itself or in the one sent before it on the same channel (LZ77 with byte-aligned tokens, as in LZ4).
 * Successive packets repeat most of their fields, which is where most of the saving comes from.
 *
 * Header: length of the original (u32), checksum of the previous packet or 0 for none (u32).
 * Token: literal count (high 4 bits) and match length - 4 (low 4 bits), 15 meaning more bytes follow;
 * then the literals and the distance to the match (u16). The last token has literals only.
 */
import { CHANNEL_MAX_BUFFERED_BYTES as MAX_BYTES } from './snapshotFrames.js';

const HEADER = 8;
const MIN_MATCH = 4;
const MAX_DISTANCE = 65535;
const HASH_BITS = 14;
/** Position of the last occurrence of each hashed 4-byte sequence, plus one. */
const positions = new Int32Array(1 << HASH_BITS);

const viewOf = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** Never 0, which means "no previous packet". */
function checksum(bytes: Uint8Array): number {
  const view = viewOf(bytes);
  let h = bytes.length;
  let i = 0;
  for (; i + 4 <= bytes.length; i += 4) {
    h = Math.imul(h ^ view.getUint32(i, true), 0x9e3779b1);
    h ^= h >>> 15;
  }
  for (; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
  return h >>> 0 || 1;
}

export function packSnapshotBytes(bytes: Uint8Array, previous?: Uint8Array): Uint8Array {
  // Only the end of the previous packet is within reach.
  const before = previous ? previous.subarray(Math.max(0, previous.length - MAX_DISTANCE)) : undefined;
  const start = before?.length ?? 0;
  const end = start + bytes.length;
  let src = bytes;
  if (before) {
    src = new Uint8Array(end);
    src.set(before);
    src.set(bytes, start);
  }
  const view = viewOf(src);
  const out = new Uint8Array(HEADER + bytes.length + Math.ceil(bytes.length / 255) + 16);
  const header = viewOf(out);
  header.setUint32(0, bytes.length);
  header.setUint32(4, previous ? checksum(previous) : 0);
  let pos = HEADER;
  const more = (count: number): void => {
    let rest = count - 15;
    for (; rest >= 255; rest -= 255) out[pos++] = 255;
    if (rest >= 0) out[pos++] = rest;
  };
  const literals = (from: number, to: number, matchBits: number): void => {
    const count = to - from;
    out[pos++] = (Math.min(count, 15) << 4) | matchBits;
    more(count);
    out.set(src.subarray(from, to), pos);
    pos += count;
  };

  positions.fill(0);
  const last = end - MIN_MATCH;
  const slot = (value: number): number => Math.imul(value, 0x9e3779b1) >>> (32 - HASH_BITS);
  for (let i = 0; i < start && i <= last; i++) positions[slot(view.getUint32(i, true))] = i + 1;
  let i = start;
  let pending = start;
  while (i <= last) {
    const value = view.getUint32(i, true);
    const h = slot(value);
    const at = positions[h] - 1;
    positions[h] = i + 1;
    if (at < 0 || i - at > MAX_DISTANCE || view.getUint32(at, true) !== value) {
      i++;
      continue;
    }
    let length = MIN_MATCH;
    while (i + length < end && src[at + length] === src[i + length]) length++;
    literals(pending, i, Math.min(length - MIN_MATCH, 15));
    out[pos++] = (i - at) & 255;
    out[pos++] = (i - at) >> 8;
    more(length - MIN_MATCH);
    i += length;
    pending = i;
  }
  literals(pending, end, 0);
  return out.subarray(0, pos);
}

/** The original bytes, or null when the input is damaged or refers to a packet other than `previous`. */
export function unpackSnapshotBytes(packed: Uint8Array, previous?: Uint8Array): Uint8Array | null {
  if (packed.length <= HEADER) return null;
  const header = viewOf(packed);
  const size = header.getUint32(0);
  // One input byte stands for at most 255 bytes, so a small message cannot claim a large buffer.
  if (size > MAX_BYTES || size > packed.length * 255) return null;
  const wanted = header.getUint32(4);
  if (wanted && (!previous || checksum(previous) !== wanted)) return null;
  const before = wanted && previous ? previous.subarray(Math.max(0, previous.length - MAX_DISTANCE)) : undefined;
  const start = before?.length ?? 0;
  const end = start + size;
  const out = new Uint8Array(end);
  if (before) out.set(before);
  let pos = HEADER;
  let at = start;
  while (pos < packed.length) {
    const token = packed[pos++];
    let count = token >> 4;
    if (count === 15) {
      let b = 255;
      while (b === 255 && pos < packed.length) count += b = packed[pos++];
    }
    if (count > packed.length - pos || count > end - at) return null;
    out.set(packed.subarray(pos, pos + count), at);
    pos += count;
    at += count;
    if (pos === packed.length) return at === end ? out.subarray(start) : null;
    if (pos + 2 > packed.length) return null;
    const distance = packed[pos] | (packed[pos + 1] << 8);
    pos += 2;
    let length = (token & 15) + MIN_MATCH;
    if (length === 15 + MIN_MATCH) {
      let b = 255;
      while (b === 255 && pos < packed.length) length += b = packed[pos++];
    }
    if (distance === 0 || distance > at || length > end - at) return null;
    // Byte by byte: a match may overlap the bytes it produces.
    for (let from = at - distance, stop = at + length; at < stop;) out[at++] = out[from++];
  }
  return null;
}
