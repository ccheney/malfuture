export const CHANNEL_MAX_BUFFERED_BYTES = 1024 * 1024;
// V2 rooms require clients that understand logistics flights, Core orders and unarmed command hulls.
// The byte encoding is unchanged. Older clients silently discard unknown unit rows.
// V3 peers count each other's messages, so that a replacement connection can go on where the last one stopped.
// V4 packs each snapshot against the one before it on its connection (snapshotPacking.ts) and says where its
// events resume.
export const SNAPSHOT_CODEC_VERSION = 4;

// Ordered RTC messages. Index zero starts a new snapshot, including after
// an interrupted send. At most one partial frame is retained per connection.
const MAGIC = 0x4d46;
const HEADER = 8;
const BODY = 16384 - HEADER;

export function snapshotFrames(bytes: Uint8Array, version = SNAPSHOT_CODEC_VERSION): Uint8Array<ArrayBuffer>[] | null {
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
    frame.set(chunk, HEADER);
    frames.push(frame);
  }
  return frames;
}

export class SnapshotAssembler {
  private pending: Uint8Array | null = null;
  private next = 0;

  push(buffer: ArrayBuffer, version = SNAPSHOT_CODEC_VERSION): Uint8Array | null {
    const previous = this.pending;
    this.pending = null;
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
    if (total <= BODY) return new Uint8Array(buffer, HEADER);
    if (index && (this.next !== index || previous?.length !== total)) return null;
    const bytes = index === 0 ? new Uint8Array(total) : previous;
    if (!bytes) return null;
    bytes.set(new Uint8Array(buffer, HEADER), offset);
    if (offset + BODY >= total) return bytes;
    this.next = index + 1;
    this.pending = bytes;
    return null;
  }
}
