import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { reelSource } from '../src/ui/menuReel.js';

test('choose one menu reel for this display, network and decoder', () => {
  assert.equal(reelSource({ saveData: true }, 1920, true), null);
  for (const effectiveType of ['2g', 'slow-2g']) {
    assert.equal(reelSource({ effectiveType }, 1920, false), null);
  }
  const small = './assets/lobby-bg/frontline-small.mp4';
  const smallAv1 = './assets/lobby-bg/frontline-small-av1.mp4';
  assert.equal(reelSource({ effectiveType: '3g' }, 1920, true), smallAv1);
  assert.equal(reelSource({ effectiveType: '3g' }, 1920, false), small);
  assert.equal(reelSource({ effectiveType: '4g', downlink: 4 }, 1920, true), smallAv1);
  assert.equal(reelSource(undefined, 1024, false), small);
  assert.equal(reelSource(undefined, 1440, false), './assets/lobby-bg/frontline.mp4');
  assert.equal(reelSource({ effectiveType: '4g' }, 1728, true), './assets/lobby-bg/frontline-av1.mp4');
});

test('the menu loops start streaming without downloading the whole file or an audio track', () => {
  for (const [name, codec, maxMB] of [
    ['frontline-small-av1', 'av01', 3],
    ['frontline-small', 'avc1', 3],
    ['frontline', 'avc1', 9],
    ['frontline-av1', 'av01', 8],
  ] as const) {
    const bytes = readFileSync(join(process.cwd(), 'assets', 'lobby-bg', name + '.mp4'));
    assert.ok(bytes.length < maxMB * 1_000_000, name);
    const header = bytes.subarray(0, bytes.indexOf('mdat'));
    assert.ok(bytes.indexOf('mdat') > 0 && header.length < 32 * 1024, name);
    assert.ok(header.includes('moov') && header.includes('vide') && header.includes(codec), name);
    assert.equal(header.includes('soun'), false);
    // All renditions must carry the same quarter-speed edit at a constant 30 fps.
    const timing = header.indexOf('stts');
    const media = header.indexOf('mdhd');
    assert.ok(timing > 0 && media > 0);
    assert.equal(header.readUInt32BE(timing + 8), 1, name);
    assert.equal(header.readUInt32BE(timing + 12), 3652, name);
    assert.equal(header.readUInt32BE(media + 16) / header.readUInt32BE(timing + 16), 30, name);
  }
});
