import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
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

test('fog patches are local to each renderer and only apply to the immediate predecessor', () => {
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
  assert.deepEqual(second.draw(fog), [full]);
  assert.deepEqual(first.draw(fog), [[4, 5, 4, 1]]);
  const other = new FogOfWar(12);
  other.grid[93] = 2;
  other.syncTexData();
  assert.deepEqual(first.draw(other), [full]);
  assert.deepEqual(first.draw(fog), [full]);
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
