import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { CRYSTAL_STARFIRE, CRYSTAL_VOLTAIC, CrystalSim } from '../src/game/crystalSim.js';
import { FogOfWar } from '../src/game/fogOfWar.js';
import { programsAndBuffersMethods } from '../src/engine/render/programsAndBuffers.js';

const sync = programsAndBuffersMethods._updateMapDataTextures;

/** Apply the same source strides and offsets that WebGL sees, independently of the CPU texture. */
function textureRecorder(size: number) {
  const pixels = () => new Uint8Array(size * size * 4);
  const fog = pixels();
  const roots = pixels();
  const uploads: Array<[number, number, number, number]> = [];
  let rowLength = 0;
  let bound: Uint8Array | null = null;
  const ctx = {
    mapSize: size,
    fogTex: fog,
    rootTex: roots,
    _uploadMapTex: programsAndBuffersMethods._uploadMapTex,
    _updateSnowTrackTexture() {},
    gl: {
      UNPACK_ROW_LENGTH: 0xcf2,
      bindTexture(_target: number, tex: Uint8Array | null) {
        bound = tex;
      },
      pixelStorei(key: number, value: number) {
        assert.equal(key, 0xcf2);
        rowLength = value;
      },
      texSubImage2D(
        _target: number,
        _level: number,
        x: number,
        z: number,
        w: number,
        h: number,
        _format: number,
        _type: number,
        src: Uint8Array,
        offset = 0
      ) {
        assert.ok(bound);
        uploads.push([x, z, w, h]);
        for (let i = 0; i < h; i++) {
          const start = offset + i * (rowLength || w) * 4;
          bound.set(src.subarray(start, start + w * 4), ((z + i) * size + x) * 4);
        }
      },
    },
  };
  const blank = { renderVersion: 1, rootTexData: pixels() };
  return {
    fog,
    roots,
    draw(vision: FogOfWar, crystalSim: NonNullable<Parameters<typeof sync>[0]>['crystalSim'] = blank) {
      uploads.length = 0;
      sync.call(ctx as unknown as ThisParameterType<typeof sync>, { fog: vision, crystalSim });
      assert.equal(rowLength, 0);
      assert.equal(bound, null);
      assert.deepEqual(fog, vision.texData);
      return uploads;
    },
  };
}

test('fog patches merge skipped revisions independently per renderer until history expires', () => {
  const first = textureRecorder(12);
  const second = textureRecorder(12);
  const fog = new FogOfWar(12);
  const full = [0, 0, 12, 12];
  fog.syncTexData();
  assert.deepEqual(first.draw(fog), [full, full]);
  second.draw(fog);
  fog.grid[2 * 12 + 6] = 2;
  fog.grid[5 * 12 + 7] = 1;
  fog.syncTexData();
  fog.syncTexData();
  assert.deepEqual(first.draw(fog), [[4, 2, 4, 4]]);
  assert.deepEqual(first.draw(fog), []);
  fog.grid[5 * 12 + 7] = 0;
  fog.syncTexData();
  assert.deepEqual(second.draw(fog), [[4, 2, 4, 4]]);
  assert.deepEqual(first.draw(fog), [[4, 5, 4, 1]]);
  for (let i = 0; i < 8; i++) {
    fog.grid[12 * (i + 1) + (i === 0 ? 11 : 1)] = 1;
    fog.syncTexData();
  }
  for (let i = 8; i < 40; i++) {
    fog.grid[12 * 8 + 1] = i % 2 ? 1 : 2;
    fog.syncTexData();
  }
  assert.deepEqual(first.draw(fog), [[0, 1, 12, 8]]);
  fog.grid[0] = 2;
  fog.syncTexData();
  assert.deepEqual(second.draw(fog), [full]);
  assert.deepEqual(first.draw(fog), [[0, 0, 4, 1]]);
  const other = new FogOfWar(12);
  other.grid[93] = 2;
  other.syncTexData();
  assert.deepEqual(first.draw(other), [full]);
  assert.deepEqual(first.draw(fog), [full]);
});

test('fog publication detects equal edits in different words and updates the last partial block', () => {
  const size = 20;
  const renderer = textureRecorder(size);
  const fog = new FogOfWar(size);
  renderer.draw(fog);
  // Matching changes to the same byte in the first and last word of a block.
  fog.grid[3] = fog.grid[31] = 2;
  fog.syncTexData();
  assert.deepEqual(renderer.draw(fog), [[0, 0, 12, 2]]);
  const next = fog.grid.slice();
  next[next.length - 1] = 1;
  fog.grid = next;
  fog.syncTexData();
  assert.deepEqual(renderer.draw(fog), [[16, 19, 4, 1]]);
  fog.grid[31] = fog.grid[3] = 0;
  fog.syncTexData();
  assert.deepEqual(renderer.draw(fog), [[0, 0, 12, 2]]);
  fog.syncTexData();
  assert.deepEqual(renderer.draw(fog), []);
});

test('a packed fog word spanning rows refreshes the whole custom map', () => {
  const renderer = textureRecorder(6);
  const fog = new FogOfWar(6);
  fog.syncTexData();
  renderer.draw(fog);
  fog.grid[6] = 2;
  fog.syncTexData();
  assert.deepEqual(renderer.draw(fog), [[0, 0, 6, 6]]);
});

test('root patches follow quantized colors through harvests, guest removals and skipped draws', () => {
  const size = MAP_SIZE;
  const count = size * size;
  const cs = new CrystalSim({
    walkGrid: new Uint8Array(count).fill(1),
    biomes: new Uint8Array(count),
    moisture: new Float32Array(count).fill(0.4),
    initialCrystals: [{ tx: 31, tz: 7, amount: 50 }],
    seepNodes: [],
    inBounds: (x, z) => x >= 0 && x < size && z >= 0 && z < size,
    getHeightAtWorld: () => 0,
    tileToWorld: (tx, tz) => ({ x: (tx + 0.5) * TILE_SIZE, z: (tz + 0.5) * TILE_SIZE }),
    worldToTile: (x, z) => ({ tx: Math.floor(x / TILE_SIZE), tz: Math.floor(z / TILE_SIZE) }),
  });
  const fog = new FogOfWar(size);
  fog.syncTexData();
  const renderer = textureRecorder(size);
  const draw = () => {
    const patches = renderer.draw(fog, cs);
    assert.deepEqual(renderer.roots, cs.rootTexData);
    return patches;
  };
  const full = [0, 0, size, size];
  assert.deepEqual(draw(), [full, full]);
  const initial = cs.renderVersion;
  assert.equal(cs.harvestTile(31, 7, 1).harvested, 1);
  cs.rebuildRenderData();
  assert.ok(cs.renderVersion > initial);
  assert.deepEqual(draw(), []);
  const index = size * 7 + 31;
  cs.roots[index] = 0.5;
  cs.variant[index] = CRYSTAL_STARFIRE;
  cs.rebuildRenderData();
  assert.deepEqual(draw(), [[31, 7, 1, 1]]);
  assert.deepEqual(Array.from(renderer.roots.subarray(index * 4, index * 4 + 4)), [128, 128, 102, 255]);
  cs.roots[index] = 0.50001;
  cs.rebuildRenderData();
  assert.deepEqual(draw(), []);

  const next = [size * 9 + 29, 12, CRYSTAL_VOLTAIC, 64];
  cs.applyNet({ version: 1, tiles: [next], seepReserves: [] });
  assert.deepEqual(draw(), [[29, 7, 3, 3]]);
  cs.applyNet({ version: 2, tiles: [], seepReserves: [] });
  assert.deepEqual(draw(), [[29, 9, 1, 1]]);
  cs.applyNet({ version: 3, tiles: [next], seepReserves: [] });
  cs.applyNet({ version: 4, tiles: [[index, 1, CRYSTAL_STARFIRE, 90]], seepReserves: [] });
  assert.deepEqual(draw(), [[29, 7, 3, 3]]);
  cs.rootTexData = cs.rootTexData.slice();
  cs.rebuildRenderData();
  assert.deepEqual(draw(), [full]);
});

test('snow uploads leave aligned rows alone and restore unpack state on odd custom widths', () => {
  const update = programsAndBuffersMethods._updateSnowTrackTexture;
  const calls: number[] = [];
  let alignment = 8;
  const ctx = {
    snowTrackTex: {},
    gl: {
      getParameter() {
        calls.push(-1);
        return alignment;
      },
      bindTexture() {},
      pixelStorei(_key: number, value: number) {
        alignment = value;
        calls.push(value);
      },
      texSubImage2D(_t: number, _l: number, _x: number, _z: number, width: number) {
        assert.equal(width % alignment, 0);
        calls.push(width);
      },
    },
  };
  for (const size of [256, 256, 7, 7]) {
    update.call(ctx as unknown as ThisParameterType<typeof update>, {
      snowTrackGrid: new Uint8Array(size * size),
      snowTrackSize: size,
      snowTrackVersion: size,
    });
    assert.equal(alignment, 8);
  }
  assert.deepEqual(calls, [256, -1, 1, 7, 8]);
});
