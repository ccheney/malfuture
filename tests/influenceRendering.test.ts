import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { MAP_SIZE } from '../src/engine/math.js';
import { terrainPassMethods } from '../src/engine/render/terrainPass.js';
import { Simulation } from '../src/game/simulation.js';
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

test('a guest sees a captured relay before any draw and refreshes both texture and minimap once', () => {
  const host = new Simulation(options);
  const guest = new Simulation({ ...options, isNetClient: true, localTeam: 1 });
  const draw = textureView(guest);
  const canvas = () => ({ getContext: createProxyCanvas2dCtx, addEventListener() {} });
  const restore = overrideGlobals({ document: { createElement: canvas, getElementById: () => null } });
  try {
    const mini = new MinimapController(canvas() as unknown as HTMLCanvasElement);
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
  } finally {
    restore();
  }
});
