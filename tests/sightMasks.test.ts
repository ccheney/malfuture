import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { MAP_SIZE, SeededRNG } from '../src/engine/math.js';
import { FOG_EXPLORED, FogOfWar } from '../src/game/fogOfWar.js';
import { publishTerrainChange } from '../src/game/sim/terrainChanges.js';

// Bytes at an odd offset cannot use the packed grid, so that fog traces every sight line afresh.
function views(size: number): [FogOfWar, FogOfWar] {
  const masked = new FogOfWar(size, { trackTexture: false });
  const traced = new FogOfWar(size, { trackTexture: false });
  traced.grid = new Uint8Array(size * size + 1).subarray(1);
  return [masked, traced];
}

function cliffs(rng: SeededRNG, size: number, mesas: number): Float32Array {
  const heights = new Float32Array(size * size);
  for (let i = 0; i < heights.length; i++) heights[i] = rng.range(-0.3, 0.3);
  for (let i = 0; i < mesas; i++) {
    const cx = rng.range(0, size);
    const cz = rng.range(0, size);
    const w = rng.range(0.5, 7);
    const h = rng.range(0.5, 7);
    const top = rng.range(0.9, 4);
    for (let z = Math.max(0, Math.floor(cz - h)); z < Math.min(size, cz + h); z++)
      for (let x = Math.max(0, Math.floor(cx - w)); x < Math.min(size, cx + w); x++) heights[z * size + x] = top;
  }
  return heights;
}

test('remembered sight lines match fresh ones for every observer, radius, eye height and map edge', () => {
  const rng = new SeededRNG(4471);
  for (const [size, mesas] of [
    [32, 6],
    [64, 30],
    [MAP_SIZE, 160],
  ]) {
    const heights = cliffs(rng, size, mesas);
    const map = { size, heights };
    const [masked, traced] = views(size);
    for (let i = 0; i < 900; i++) {
      if (i % 30 === 0) for (const fog of [masked, traced]) fog.grid.fill(i % 60 ? FOG_EXPLORED : 0);
      // Revisit a few tiles from new positions inside them, and stand on and beyond the edges.
      const tile = i % 3 ? rng.range(0, size) : Math.floor(rng.range(0, 6)) * 5 + rng.range(0, 1);
      const x = i % 41 === 0 ? rng.range(-3, 0) : i % 43 === 0 ? size : tile;
      const z = i % 47 === 0 ? size + 1.5 : i % 3 ? rng.range(0, size) : tile;
      const sight = i % 5 ? rng.range(0.5, 14) : Math.floor(rng.range(4, 30));
      const eye = i % 2 ? 0.15 : 0.35;
      for (const fog of [masked, traced]) fog.revealObserver(x, z, sight, map, false, eye);
      assert.deepEqual(Buffer.from(masked.grid), Buffer.from(traced.grid), `observer ${i} at ${x}, ${z}`);
      assert.equal(masked.exploredVersion, traced.exploredVersion);
    }
  }
});

test('sight lines follow every terrain change, from shallow craters to new cliffs and restored maps', () => {
  const rng = new SeededRNG(90);
  const heights = cliffs(rng, MAP_SIZE, 120);
  const map = { size: MAP_SIZE, heights };
  // Half stand in the middle of a tile with a whole radius, so that their view ends exactly on a tile.
  const posts = Array.from({ length: 90 }, (_, i) =>
    [rng.range(20, 90), rng.range(20, 90), rng.range(6, 22), rng.range(0, 0.6)].map((v, k) =>
      i % 2 || k > 2 ? v : Math.floor(v) + (k < 2 ? 0.5 : 0)
    )
  );
  const [masked, traced] = views(MAP_SIZE);
  for (let edit = 1; edit <= 160; edit++) {
    for (const [x, z, sight, eye] of posts) {
      for (const fog of [masked, traced]) {
        fog.grid.fill(0);
        fog.revealObserver(x, z, sight, map, false, eye);
      }
      assert.ok(Buffer.from(masked.grid).equals(Buffer.from(traced.grid)), `before edit ${edit} at ${x}, ${z}`);
    }
    const tx = Math.floor(rng.range(10, 95));
    const tz = Math.floor(rng.range(10, 95));
    const top = rng.range(-1, 4);
    const bowl = rng.range(0.1, 0.9);
    for (let z = tz; z < tz + 4; z++) {
      for (let x = tx; x < tx + 4; x++) {
        if (edit % 4) heights[z * MAP_SIZE + x] -= bowl * rng.range(-0.3, 1);
        else heights[z * MAP_SIZE + x] = top;
      }
    }
    // Every tenth edit arrives the way a restored save does.
    if (edit % 10) publishTerrainChange(map, edit, tx, tx + 3, tz, tz + 3);
    else publishTerrainChange(map, edit, 0, MAP_SIZE - 1, 0, MAP_SIZE - 1);
  }
});

test('a cliff raised at the very edge of sight blocks it, and is forgotten once the ground is restored', () => {
  const heights = new Float32Array(MAP_SIZE * MAP_SIZE);
  const map = { size: MAP_SIZE, heights };
  const [masked, traced] = views(MAP_SIZE);
  const look = (sight: number) => {
    for (const fog of [masked, traced]) {
      fog.grid.fill(0);
      fog.revealObserver(50.5, 50.5, sight, map, false, 0.15);
    }
    return Buffer.from(masked.grid).equals(Buffer.from(traced.grid));
  };
  let version = 0;
  for (let sight = 2; sight <= 14; sight++) {
    for (const [dx, dz] of [
      [sight, 0],
      [-sight, 0],
      [0, sight],
      [0, -sight],
    ]) {
      const [tx, tz] = [50 + dx, 50 + dz];
      assert.ok(look(sight));
      for (const height of [4, 0]) {
        heights[tz * MAP_SIZE + tx] = height;
        publishTerrainChange(map, ++version, tx, tx, tz, tz);
        assert.ok(look(sight), `sight ${sight}, tile ${dx}, ${dz} at height ${height}`);
      }
    }
  }
});
