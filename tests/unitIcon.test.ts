import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, vi } from 'vite-plus/test';
import { Mat4, projectToScreen } from '../src/engine/math.js';
import { MeshBuilder, VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { entityPassMethods } from '../src/engine/render/entityPass.js';
import { ICON_STUDIO_FS, ICON_STUDIO_VS, iconBakerMethods, inkDepthBreaks } from '../src/engine/render/iconBaker.js';
import type { ModelPartLike, RendererContext } from '../src/engine/render/programsAndBuffers.js';
import { createProxySignageGl, loadVerifyShaders } from './mapRenderBatchHelpers.js';
import { createProxyCanvas2dCtx } from './uiBatchHelpers.js';

test('the icon studio compiles shared unit finishes without the live lighting block', async () => {
  const { compileShader } = await loadVerifyShaders();
  for (const [name, source, stage] of [
    ['iconStudio.vert', ICON_STUDIO_VS, 'vertex'],
    ['iconStudio.frag', ICON_STUDIO_FS, 'fragment'],
  ]) {
    const result = await compileShader({ name, source, stage });
    assert.ok(result.ok, result.errors.join('\n'));
  }
});

test('unit previews fit the unloaded machine at rest, including nested moving parts', () => {
  const box = new MeshBuilder().addBox(0, 0, 0, 0.5, 0.5, 0.5).build();
  const part = (role: string, pivot: number[], parent?: ModelPartLike): ModelPartLike => ({
    role,
    pivot,
    parent: parent?.role,
    _parentPart: parent,
    vao: {},
    vertices: box.vertices,
    indexCount: box.indices.length,
  });
  const body = part('body', [0.25, 0.5, 0]);
  const scoop = part('scoop', [-0.25, 0, 0.5], body);
  const cutter = { ...part('cutter', [0, -0.25, 0.5]), parent: 'scoop' };
  // Visible cargo or ore at these heights would pull the camera away from the machine.
  const cargo = part('cargo', [0, 3, 0]);
  const ore = part('feedStone', [0, 4, 0]);
  ore.feedPath = [
    [0, 0, 1],
    [0, 0.5, 0.5],
    [0, 0.75, 0],
  ];
  const harvester = { parts: [cutter, body, cargo, scoop, ore] };
  const poses: Float32Array[] = [];
  let viewProj = Mat4.create();
  const gl = createProxySignageGl();
  const uModel = {};
  const uViewProj = {};
  gl.uniformMatrix4fv = (key, _transpose, matrix) => {
    if (key === uModel) poses.push(new Float32Array(matrix));
    if (key === uViewProj) viewProj = new Float32Array(matrix);
  };
  const renderer = {
    ...entityPassMethods,
    gl,
    modelLibrary: { unitsByFaction: { chitin: { harvester } } },
    programs: { iconStudio: { _uniforms: { uModel, uViewProj } } },
    _iconCache: {},
    _normalMat: new Float32Array(9),
    wave2Renderer: { _unitMotion: { get: () => assert.fail('preview read live movement') } },
  } as unknown as RendererContext;
  const previous = globalThis.document;
  try {
    globalThis.document = {
      createElement: () => ({ getContext: createProxyCanvas2dCtx, toDataURL: () => 'preview' }),
    } as unknown as Document;
    const icons = iconBakerMethods.bakeFactionIcons.call(renderer, 'chitin');
    assert.deepEqual(icons, { harvester: 'preview' });
  } finally {
    globalThis.document = previous;
  }

  assert.deepEqual(
    poses.map((m) => Array.from(m.slice(12, 15))),
    [
      [0, 0.25, 1],
      [0.25, 0.5, 0],
      [0, 0.5, 0.5],
    ]
  );
  const xs: number[] = [],
    ys: number[] = [];
  for (const pose of poses) {
    const clip = Mat4.multiply(Mat4.create(), viewProj, pose);
    const v = box.vertices;
    for (let i = 0; i < v.length; i += VERTEX_STRIDE) {
      const point = projectToScreen(v[i], v[i + 1], v[i + 2], clip, 96, 96)!;
      xs.push(point.x);
      ys.push(point.y);
    }
  }
  for (const axis of [xs, ys]) assert.ok(Math.abs(Math.max(...axis) + Math.min(...axis) - 96) < 0.001);
  const margin = Math.min(...xs, ...ys);
  assert.ok(margin > 3 && margin < 5);
});

test('icon ink falls behind the nearer part and leaves the background clear', () => {
  const size = 8;
  const pixels = new Uint8ClampedArray(size * size * 4).fill(200);
  const at = (x: number, y: number) => (y * size + x) * 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Empty column, a near part, then a far part.
      pixels[at(x, y) + 3] = x === 0 ? 0 : x < 4 ? 80 : 160;
    }
  }
  inkDepthBreaks(pixels, size);
  const row = Array.from({ length: size }, (_, x) => [pixels[at(x, 4)], pixels[at(x, 4) + 3]]);
  assert.deepEqual(row, [
    [200, 0],
    [200, 255],
    [200, 255],
    [200, 255],
    [7, 255],
    [7, 255],
    [200, 255],
    [200, 255],
  ]);
});

test('icons baked in idle moments: they match, arrive once, and are finished or dropped when a match needs them', () => {
  const box = new MeshBuilder().addBox(0, 0, 0, 0.5, 0.5, 0.5).build();
  const model = { parts: [{ role: 'body', vao: {}, vertices: box.vertices, indexCount: box.indices.length }] };
  const units = { harvester: model, scout: model, tank: model };
  const makeRenderer = () => {
    const gl = createProxySignageGl();
    const renderer = {
      ...entityPassMethods,
      ...iconBakerMethods,
      reads: 0,
      gl: Object.assign(gl, { readPixels: () => void renderer.reads++ }),
      modelLibrary: { unitsByFaction: { chitin: units, aurelia: units } },
      programs: { iconStudio: { _uniforms: {} } },
      _iconCache: {},
      _normalMat: new Float32Array(9),
    };
    return renderer as unknown as RendererContext & typeof iconBakerMethods & { reads: number };
  };

  const previous = { document: globalThis.document, idle: globalThis.requestIdleCallback };
  let waiting: IdleRequestCallback[] = [];
  /** One idle moment with room for `steps` pieces of work. */
  const idle = (steps = 1) => {
    const due = waiting;
    waiting = [];
    for (const callback of due) callback({ didTimeout: false, timeRemaining: () => (--steps > 0 ? 40 : 0) });
  };
  let images = 0;
  globalThis.requestIdleCallback = (callback) => waiting.push(callback);
  globalThis.document = {
    createElement: () => ({ getContext: createProxyCanvas2dCtx, toDataURL: () => `image ${images++ % 3}` }),
  } as unknown as Document;
  try {
    const expected = makeRenderer().bakeFactionIcons('chitin');
    assert.deepEqual(Object.keys(expected).sort(), ['harvester', 'scout', 'tank']);

    const alone = makeRenderer();
    const shown: unknown[] = [];
    alone.bakeFactionIconsWhenIdle('chitin', (icons) => shown.push(icons));
    assert.equal(alone.reads, 0, 'nothing happens until the page is idle');
    idle();
    idle();
    assert.equal(shown.length, 0);
    idle(9);
    assert.deepEqual(shown, [expected]);
    idle(9);
    assert.equal(shown.length, 1);
    assert.equal(waiting.length, 0, 'it stops asking for idle time');
    assert.equal(alone.bakeFactionIcons('chitin'), shown[0]);
    assert.equal(alone.reads, 1);

    const match = makeRenderer();
    match.bakeFactionIconsWhenIdle('chitin', () => assert.fail('the match shows its own icons'));
    idle(2);
    assert.deepEqual(match.bakeFactionIcons('chitin'), expected);
    assert.equal(match.reads, 1, 'the match finishes the work already begun');
    idle(9);

    const other = makeRenderer();
    other.bakeFactionIconsWhenIdle('chitin', () => assert.fail('nobody wants these any more'));
    idle(2);
    assert.deepEqual(Object.keys(other.bakeFactionIcons('aurelia')).sort(), Object.keys(expected).sort());
    idle(9);
    assert.equal(waiting.length, 0);

    const soon = makeRenderer();
    soon.bakeFactionIconsWhenIdle('chitin', (icons) => shown.push(icons));
    soon.finishFactionIcons();
    assert.deepEqual(shown[1], expected);
    soon.finishFactionIcons();
    idle(9);
    assert.equal(shown.length, 2);

    // Icons for a faction picked in the lobby: made ready for the match, and never shown before it.
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const settle = () => vi.advanceTimersByTime(400);
    const lobby = makeRenderer();
    lobby.bakeFactionIconsWhenIdle('chitin');
    assert.equal(waiting.length, 0, 'not before the pick has settled');
    settle();
    idle(2);
    lobby.bakeFactionIconsWhenIdle('chitin');
    settle();
    assert.equal(waiting.length, 1, 'picked again: the work begun goes on');
    lobby.finishFactionIcons();
    assert.deepEqual(lobby._iconCache, {}, 'nothing waits for icons that are not shown');
    idle(9);
    assert.deepEqual([lobby.reads, waiting.length], [1, 0]);
    assert.deepEqual(lobby.bakeFactionIcons('chitin'), expected);
    assert.equal(lobby.reads, 1, 'the match has nothing left to do');

    const flicking = makeRenderer();
    for (const faction of ['chitin', 'aurelia', 'chitin', 'aurelia']) {
      flicking.bakeFactionIconsWhenIdle(faction);
      vi.advanceTimersByTime(300);
      idle(99);
      assert.equal(flicking.reads, 0, 'nothing is baked on the way past');
    }
    settle();
    idle(99);
    idle(99);
    assert.deepEqual(Object.keys(flicking._iconCache), ['aurelia'], 'only the last pick is baked');
    assert.deepEqual([flicking.reads, waiting.length], [1, 0]);

    // The icons to be shown come first, then the pick that was made meanwhile.
    const opening = makeRenderer();
    opening.bakeFactionIconsWhenIdle('chitin', (icons) => shown.push(icons));
    opening.bakeFactionIconsWhenIdle('aurelia');
    idle(9);
    assert.equal(shown.length, 3);
    assert.deepEqual(Object.keys(opening._iconCache), ['chitin']);
    settle();
    idle(9);
    assert.deepEqual(Object.keys(opening._iconCache), ['chitin', 'aurelia']);
    assert.equal(shown.length, 3);

    // Back to the match without a deploy.
    const resumed = makeRenderer();
    resumed.bakeFactionIconsWhenIdle('chitin');
    settle();
    idle(2);
    resumed.dropIdleIcons();
    idle(9);
    assert.deepEqual([Object.keys(resumed._iconCache), waiting.length], [[], 0]);
    resumed.bakeFactionIconsWhenIdle('chitin', (icons) => shown.push(icons));
    resumed.bakeFactionIconsWhenIdle('aurelia');
    resumed.dropIdleIcons();
    idle(9);
    settle();
    idle(9);
    assert.equal(shown.length, 4);
    assert.deepEqual(Object.keys(resumed._iconCache), ['chitin']);
  } finally {
    vi.useRealTimers();
    globalThis.document = previous.document;
    globalThis.requestIdleCallback = previous.idle;
  }
});

test('the lobby readies the icons of the commander chosen, wherever the choice is made', () => {
  const main = readFileSync(resolve(import.meta.dirname, '../src/main.ts'), 'utf8');
  for (const wiring of [
    /kind: 'lobby-open',[^}]*\}\);\n\s*readyLobbyIcons\(\);/,
    /onFactionPreview: \(faction: string\) => \{[^}]*readyLobbyIcons\(faction\);/,
    /onTutorialFaction: readyLobbyIcons,/,
    /if \(dialogs\.skirmishDialog\?\.open\) readyLobbyIcons\(\);/,
    /onPauseChange: [^\n]*\n\s*if \(!paused\) renderer\?\.dropIdleIcons\(\);/,
  ]) {
    assert.match(main, wiring);
  }
});
