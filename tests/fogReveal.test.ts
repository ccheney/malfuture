import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE, FogOfWar } from '../src/game/fogOfWar.js';

test('a fog span only explores its own bytes across every word boundary, including a shared row edge', () => {
  // A 14-wide board packs the last two tiles of one row with the first
  // two of the next. Keep an unexplored byte just outside the circle.
  const size = 14;
  const fog = new FogOfWar(size);
  const storage = new Uint8Array(size * size + 8).fill(77);
  fog.grid = storage.subarray(4, -4);
  for (let first = 0; first < size; first++) {
    for (let length = 1; first + length <= size; length++) {
      const x = first + length * 0.5;
      const z = length === 1 ? -0.5 : 0.5;
      const radius = Math.max(1, (length - 1) * 0.5);
      for (const hidden of [first - 1, first, first + length - 1, first + length]) {
        if (hidden < 0) continue;
        fog.grid.fill(FOG_EXPLORED);
        fog.grid[hidden] = FOG_UNEXPLORED;
        const version = fog.exploredVersion;
        fog.revealCircle(x, z, radius);
        const discovered = hidden >= first && hidden < first + length;
        assert.equal(fog.exploredVersion, version + Number(discovered));
        if (!discovered) assert.equal(fog.grid[hidden], FOG_UNEXPLORED);
        for (let i = 0; i < size; i++) {
          const expected =
            i >= first && i < first + length ? FOG_VISIBLE : i === hidden ? FOG_UNEXPLORED : FOG_EXPLORED;
          assert.equal(fog.grid[i], expected);
        }
      }
    }
  }
  assert.ok(storage.subarray(0, 4).every((v) => v === 77));
  assert.ok(storage.subarray(-4).every((v) => v === 77));
});

test('overlapping unit and base vision matches a byte grid through movement, decay, reset and a grid swap', () => {
  const size = 32;
  const aligned = new FogOfWar(size);
  const bytes = new FogOfWar(size);
  bytes.grid = new Uint8Array(size * size + 1).subarray(1);
  for (let i = 0; i < 48; i++) {
    if (i === 12) {
      aligned.reset();
      bytes.reset();
    }
    if (i === 22) aligned.grid = aligned.grid.slice();
    for (const view of [aligned, bytes]) {
      view.update([], [], 0, true);
      view.revealCircle(12.5, 10, 9);
      view.revealCircle(8.5, 8.5, 13);
      view.revealCircle(25.5, 29, 11.5);
      view.revealCircle(i * 0.75, 9 + Math.sin(i * 0.25) * 13, 8.5);
      view.syncTexData();
    }
    assert.deepEqual(aligned.grid, bytes.grid);
    assert.deepEqual(aligned.texData, bytes.texData);
    assert.equal(aligned.exploredVersion, bytes.exploredVersion);
  }
});
