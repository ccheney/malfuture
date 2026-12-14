import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { getActiveColorblindMode, setActiveColorblindMode } from '../src/assets/palette.js';
import { MAP_SIZE } from '../src/engine/math.js';
import { terrainPassMethods } from '../src/engine/render/terrainPass.js';
import { Simulation } from '../src/game/simulation.js';
import { publishInfluenceField } from '../src/game/sim/textureChanges.js';
import { MinimapController, type MinimapSimLike } from '../src/ui/minimap.js';
import { createProxyCanvas2dCtx, overrideGlobals } from './uiBatchHelpers.js';

const options = { mapId: 'rustbasin', seed: 8120, enableAI: false };

function textureView(sim: Simulation) {
  const sync = terrainPassMethods._updateInfluenceAndCraterTex;
  let uploads = 0;
  const ctx = {
    mapSize: MAP_SIZE,
    _influencePixels: new Uint8Array(4 * MAP_SIZE * MAP_SIZE),
    _lastCraterTexVersion: -1,
    _uploadMapTex(_tex: unknown, data: Uint8Array) {
      uploads++;
      for (let i = 0; i < sim.influenceField.length; i++) {
        assert.equal(data[4 * i], sim.influenceField[i]);
      }
    },
  };
  return () => {
    const version = sim._influenceVersion;
    const dirty = sim.influenceDirty;
    sync.call(ctx as unknown as ThisParameterType<typeof sync>, sim as unknown as Parameters<typeof sync>[0]);
    assert.equal(sim._influenceVersion, version, 'drawing must preserve gameplay caches');
    assert.equal(sim.influenceDirty, dirty, 'drawing must preserve other views');
    return uploads;
  };
}

test('each view refreshes the local frontier once per update and after rewind', () => {
  const sim = new Simulation(options);
  const first = textureView(sim);
  const second = textureView(sim);
  assert.equal(first(), 1);
  assert.equal(second(), 1);
  const checkpoint = sim.captureKeyframe();
  sim._influenceVersion++;
  assert.equal(first(), 1, 'a remote build did not change local pixels');
  sim.salvageNodes[0].owner = sim.localTeam;
  sim._rebuildInfluenceField();
  assert.equal(first(), 2);
  assert.equal(first(), 2);
  assert.equal(second(), 2);
  assert.equal(sim.restoreKeyframe(checkpoint), true);
  assert.equal(first(), 3);
  assert.equal(second(), 3);
  assert.equal(first(), 3);
});

function withMinimap(run: (mini: MinimapController) => void) {
  const canvas = () => ({ getContext: createProxyCanvas2dCtx, addEventListener() {} });
  const restore = overrideGlobals({ document: { createElement: canvas, getElementById: () => null } });
  try {
    run(new MinimapController(canvas() as unknown as HTMLCanvasElement));
  } finally {
    restore();
  }
}

test('a guest sees a captured relay before any draw and refreshes both texture and minimap once', () => {
  const host = new Simulation(options);
  const guest = new Simulation({ ...options, isNetClient: true, localTeam: 1 });
  const draw = textureView(guest);
  withMinimap((mini) => {
    let writes = 0;
    Object.assign(mini, { _influenceCtx: { putImageData: () => writes++ } });
    const minimap = () => mini.render(guest as unknown as MinimapSimLike, null);
    minimap();
    assert.equal(writes, 1);
    assert.equal(draw(), 1);
    const previous = guest._influenceVersion;
    const relay = host.salvageNodes[0];
    relay.owner = guest.localTeam;
    assert.equal(guest.applyNetSnapshot(host.packNetSnapshot(0)), true);
    assert.ok(guest._influenceVersion > previous);
    assert.equal(guest.influenceField[relay.tz * MAP_SIZE + relay.tx], 255);
    assert.equal(draw(), 2);
    assert.equal(draw(), 2);
    minimap();
    guest._influenceVersion++;
    minimap();
    assert.equal(writes, 2);
  });
});

test('a color-vision change recolors the frontier once even while the match is paused', () => {
  const previous = getActiveColorblindMode();
  const sim = {
    localTeam: 0,
    influenceField: new Uint8Array(MAP_SIZE * MAP_SIZE).fill(255),
    influenceDirty: false,
  };
  publishInfluenceField(sim);
  try {
    withMinimap((mini) => {
      const colors: Uint8ClampedArray[] = [];
      const putImageData = (image: ImageData) => colors.push(image.data.slice(0, 3));
      Object.assign(mini, { _influenceCtx: { putImageData } });
      for (const mode of ['normal', 'deuteranopia', 'protanopia', 'normal']) {
        setActiveColorblindMode(mode);
        mini.render(sim, null);
      }
      assert.equal(colors.length, 3, 'the two modes sharing a team palette reuse its pixels');
      assert.notDeepEqual(colors[0], colors[1]);
      assert.deepEqual(colors[0], colors[2]);
    });
  } finally {
    setActiveColorblindMode(previous);
  }
});

test('late-game crater heat cools, clears at expiry, and follows the clock through rewind', () => {
  let staleStamps = 0;
  const old = Array.from({ length: 117 }, () => ({
    time: 120,
    depth: 1,
    get x() {
      staleStamps++;
      return 7;
    },
    z: 7,
  }));
  const sim = {
    time: 2400,
    terrainVersion: 1000 as number | undefined,
    craters: [
      ...old,
      { x: 13, z: 13, depth: 1, bornAt: 2388 },
      { x: 3, z: 3, depth: 1, time: 2400 },
      { x: 9, z: 9, depth: 0.1, time: 2400 },
    ],
  };
  const size = 8;
  const pixels = new Uint8Array(size * size * 4);
  let uploads = 0;
  const ctx = { mapSize: size, _influencePixels: pixels, _uploadMapTex: () => uploads++ };
  const sync = terrainPassMethods._updateInfluenceAndCraterTex;
  const draw = (time: number) => {
    sim.time = time;
    sync.call(ctx as unknown as ThisParameterType<typeof sync>, sim);
    return pixels[(size + 1) * 4 + 2];
  };
  assert.equal(draw(2400), 255);
  assert.equal(pixels[(6 * size + 6) * 4 + 2], 128, 'legacy impact timestamp');
  assert.equal(draw(2401), 255);
  assert.equal(uploads, 1, 'between scheduled samples');
  assert.equal(draw(2412), 128);
  assert.equal(pixels[(6 * size + 6) * 4 + 2], 0);
  assert.ok(draw(2423.5) > 0);
  assert.equal(draw(2424), 0, 'clear before the next regular refresh');
  assert.equal(draw(2450), 0);
  assert.equal(uploads, 4, 'cold geometry alone triggers no further refresh');
  sim.terrainVersion = 1001;
  assert.equal(draw(2451), 0, 'a terrain upload cannot reheat old impacts');
  assert.equal(staleStamps, 0);
  assert.equal(draw(2412), 128);
  assert.equal(draw(2399), 0, 'future impacts stay cold');
  assert.equal(draw(2400), 255);
  assert.equal(draw(2452), 0);
  sim.terrainVersion = undefined;
  sim.craters.push({ x: 3, z: 3, depth: 1, bornAt: 2453 });
  assert.equal(draw(2453), 255, 'callers without a terrain version can still publish impacts');
  sim.craters.pop();
  assert.equal(draw(2453), 0);
});
