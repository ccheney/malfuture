export const CHANNEL_MAX_BUFFERED_BYTES = 1024 * 1024;
// V2 rooms require clients that understand logistics flights, Core orders and unarmed command hulls.
// The byte encoding is unchanged. Older clients silently discard unknown unit rows.
// V3 peers count each other's messages, so that a replacement connection can go on where the last one stopped.
// V4 packs each snapshot against the one before it on its connection (snapshotPacking.ts) and says where its
// events resume.
// V5 identifies a snapshot and its compression dictionary on every fragment.
export const SNAPSHOT_CODEC_VERSION = 5;
export const SNAPSHOT_WINDOW = 16;

const MAGIC = 0x4d46;
const HEADER = 16;
const BODY = 16384 - HEADER;

export function snapshotFrames(
  bytes: Uint8Array,
  version = SNAPSHOT_CODEC_VERSION,
  seq = 0,
  dictionarySeq = 0
): Uint8Array<ArrayBuffer>[] | null {
  const total = bytes.byteLength;
  const count = Math.ceil(total / BODY);
  if (!total || total + count * HEADER > CHANNEL_MAX_BUFFERED_BYTES) return null;
  const frames: Uint8Array<ArrayBuffer>[] = [];
  for (let index = 0; index < count; index++) {
    const start = index * BODY;
    const chunk = bytes.subarray(start, start + BODY);
    const frame = new Uint8Array(chunk.length + HEADER);
    const header = new DataView(frame.buffer);
    header.setUint16(0, MAGIC);
    header.setUint8(2, version);
    header.setUint8(3, index);
    header.setUint32(4, total);
    header.setUint32(8, seq);
    header.setUint32(12, dictionarySeq);
    frame.set(chunk, HEADER);
    frames.push(frame);
  }
  return frames;
}

export class SnapshotAssembler {
  private pending = new Map<number, { bytes: Uint8Array; parts: Set<number>; dictionarySeq: number }>();
  seq = 0;
  dictionarySeq = 0;

  push(buffer: ArrayBuffer, version = SNAPSHOT_CODEC_VERSION): Uint8Array | null {
    if (buffer.byteLength <= HEADER || buffer.byteLength > BODY + HEADER) return null;
    const header = new DataView(buffer);
    if (header.getUint16(0) !== MAGIC || header.getUint8(2) !== version) return null;
    const index = header.getUint8(3);
    const total = header.getUint32(4);
    const offset = index * BODY;
    if (
      total + Math.ceil(total / BODY) * HEADER > CHANNEL_MAX_BUFFERED_BYTES ||
      buffer.byteLength - HEADER !== Math.min(total - offset, BODY)
    )
      return null;
    const seq = header.getUint32(8);
    const dictionarySeq = header.getUint32(12);
    let part = this.pending.get(seq);
    if (seq === 0 && index === 0) part = undefined;
    if (!part) {
      // Lost fragments must not retain arbitrary allocations.
      if (this.pending.size >= 4) this.pending.delete(this.pending.keys().next().value!);
      part = { bytes: new Uint8Array(total), parts: new Set(), dictionarySeq };
      this.pending.set(seq, part);
    }
    if (part.bytes.length !== total || part.dictionarySeq !== dictionarySeq || part.parts.has(index)) return null;
    part.bytes.set(new Uint8Array(buffer, HEADER), offset);
    part.parts.add(index);
    if (part.parts.size !== Math.ceil(total / BODY)) return null;
    this.pending.delete(seq);
    this.seq = seq;
    this.dictionarySeq = dictionarySeq;
    return part.bytes;
  }
}
