import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { CHANNEL_MAX_BUFFERED_BYTES } from '../src/net/snapshotFrames.js';
import { packSnapshotBytes, unpackSnapshotBytes } from '../src/net/snapshotPacking.js';
import { must } from './simBatchHelpers.js';

function random(seed: number): (limit: number) => number {
  let s = seed;
  return (limit) => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return (s >>> 8) % limit;
  };
}

/** Bytes with repeats at every distance: noise, runs and copies of earlier parts. */
function sample(rnd: (limit: number) => number, length: number, from?: Uint8Array): Uint8Array {
  const out = new Uint8Array(length);
  for (let at = 0; at < length;) {
    const count = Math.min(length - at, 1 + rnd(rnd(8) ? 60 : 2000));
    const kind = rnd(4);
    const source = from?.length && kind === 2 ? from : out;
    const start = rnd(source === out ? at + 1 : source.length);
    for (let i = 0; i < count; i++) {
      out[at + i] = kind === 0 ? rnd(256) : kind === 1 ? 7 : (source[start + i] ?? 0);
    }
    at += count;
  }
  return out;
}

test('packed snapshots restore every byte at all lengths, with and without a previous packet', () => {
  const rnd = random(7);
  const lengths = [0, 1, 3, 4, 5, 14, 15, 16, 19, 254, 255, 269, 270, 271, 65_535, 65_540, 200_000];
  for (let i = 0; i < 400; i++) lengths.push(rnd(i % 10 ? 900 : 90_000));
  let previous: Uint8Array | undefined;
  for (const length of lengths) {
    const bytes = sample(rnd, length, previous);
    for (const before of [undefined, previous]) {
      const packed = packSnapshotBytes(bytes, before);
      assert.ok(packed.length <= bytes.length + bytes.length / 255 + 24, 'data without repeats hardly grows');
      const back = must(unpackSnapshotBytes(packed, before));
      assert.ok(Buffer.from(back).equals(Buffer.from(bytes)), `${length} bytes`);
    }
    previous = bytes;
  }
  const again = packSnapshotBytes(must(previous), previous);
  assert.ok(again.length < 40 + must(previous).length / 200, 'a repeated packet costs next to nothing');
});

test('packed snapshots need exactly the previous packet they were made with', () => {
  const rnd = random(3);
  const previous = sample(rnd, 5000);
  const packed = packSnapshotBytes(sample(rnd, 5000, previous), previous);
  const other = previous.slice();
  other[2500] ^= 1;
  assert.equal(unpackSnapshotBytes(packed), null);
  assert.equal(unpackSnapshotBytes(packed, other), null);
  assert.equal(unpackSnapshotBytes(packed, previous.subarray(1)), null);
  assert.ok(unpackSnapshotBytes(packed, previous));
});

test('damaged packed snapshots are refused or stay within their stated size', () => {
  const rnd = random(11);
  const previous = sample(rnd, 3000);
  const packed = packSnapshotBytes(sample(rnd, 3000, previous), previous);
  for (let cut = 0; cut < packed.length; cut++) {
    const back = unpackSnapshotBytes(packed.subarray(0, cut), previous);
    assert.equal(back, null, `cut at ${cut}`);
  }
  for (let i = 0; i < 20_000; i++) {
    const damaged = packed.slice();
    for (let n = 1 + rnd(4); n > 0; n--) damaged[8 + rnd(damaged.length - 8)] = rnd(256);
    const back = unpackSnapshotBytes(damaged, previous);
    assert.ok(back === null || back.length === 3000);
  }
  for (let i = 0; i < 20_000; i++) {
    const junk = Uint8Array.from({ length: rnd(200) }, () => rnd(256));
    if (junk.length > 8) junk.fill(0, 0, 2);
    if (junk.length > 8) junk.fill(0, 4, 8);
    const back = unpackSnapshotBytes(junk, previous);
    assert.ok(back === null || back.length <= junk.length * 255);
  }
});

test('a small message cannot claim a large snapshot', () => {
  const claim = (size: number, length: number) => {
    const bytes = new Uint8Array(length);
    new DataView(bytes.buffer).setUint32(0, size);
    // One literal, then the longest match that fits.
    bytes.set([0x1f, 65, 1, 0], 8);
    bytes.fill(255, 12);
    return bytes;
  };
  assert.equal(unpackSnapshotBytes(claim(0xffffffff, 60_000)), null);
  assert.equal(unpackSnapshotBytes(claim(CHANNEL_MAX_BUFFERED_BYTES + 1, 60_000)), null);
  assert.equal(unpackSnapshotBytes(claim(CHANNEL_MAX_BUFFERED_BYTES, 1000)), null);
  // Within both limits, but the match runs past the stated size.
  assert.equal(unpackSnapshotBytes(claim(100_000, 1000)), null);
});
