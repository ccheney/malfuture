import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { ChunkMask } from '../src/engine/render/chunkMask.js';

test('camera and shadow masks match cell-by-cell coverage across both words and map edges', () => {
  const mask = new ChunkMask();
  for (let left = -1; left <= 8; left++) {
    for (let top = -1; top <= 8; top++) {
      for (let right = left; right <= 8; right++) {
        for (let bottom = top; bottom <= 8; bottom++) {
          const { lo, hi } = mask.set(
            { minX: left * 16, minZ: top * 16, maxX: right * 16 + 0.5, maxZ: bottom * 16 + 0.5 },
            16
          );
          let expected = 0n;
          for (let i = 0; i < 64; i++) {
            const x = i % 8,
              z = i >> 3;
            if (
              x >= Math.min(7, left) &&
              x <= Math.max(0, right) &&
              z >= Math.min(7, top) &&
              z <= Math.max(0, bottom)
            ) {
              expected |= 1n << BigInt(i);
            }
          }
          assert.equal((BigInt(hi) << 32n) | BigInt(lo), expected);
        }
      }
    }
  }
  const empty = { minX: 5, maxX: 5, minZ: 1, maxZ: 10 };
  assert.equal(mask.set(empty, 16).hi, 0);
  assert.equal(mask.lo, 0);
  assert.equal(mask.set(undefined, 16, 0xffffffff).lo, 0xffffffff);
  assert.equal(mask.hi, 0xffffffff);
});
