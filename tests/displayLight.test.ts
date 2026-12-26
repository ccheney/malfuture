import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { film, filmStock, screenRange } from '../src/engine/render/filmCurve.js';
import { bloomShare, bloomSizes } from '../src/engine/render/bloomChain.js';
import { drawScreenLight, hazeDensity } from '../src/engine/render/screenLight.js';
import {
  closeScreenOutput,
  createScreenOutput,
  presentFrame,
  showsFullRange,
  syncScreenOutput,
  uncoverGameCanvas,
  hasFullRange,
} from '../src/engine/render/screenOutput.js';
import { SURFACE_ART_LAYERS, surfaceReliefPixels } from '../src/engine/render/surfaceRelief.js';
import { TERRAIN_INK_LAYERS, TERRAIN_INK_SIZE, terrainInkPixels } from '../src/engine/render/terrainInk.js';
import { COMPOSITE_FS, FX_OVERLAY_FS, UNIT_OUTLINE_FS, WAVE2_HEX_DOME_FS } from '../src/engine/shaders.js';
import type { HdrPresenter } from '../src/engine/hdrPresenter.js';

test('the film curve keeps middle grey, never folds over and stops at the top of the screen', () => {
  const paper = filmStock(1);
  // The composite shader inverts this one curve, so its copy of the numbers has to match.
  const [, scale, midpoint] = COMPOSITE_FS.match(/PAPER_STOCK = vec2\(([\d.]+), ([\d.]+)\)/)!;
  assert.ok(Math.abs(paper[0] - Number(scale)) < 1e-3 && Math.abs(paper[1] - Number(midpoint)) < 1e-3);

  for (const range of [1, 2, 4, 10]) {
    const stock = filmStock(range);
    let before = -1;
    for (let light = 0.001; light < 2000; light *= 1.3) {
      const shown = film(light, stock);
      assert.ok(shown > before, `range ${range} rises at ${light}`);
      before = shown;
    }
    assert.ok(before <= range * 1.05, `range ${range} tops out at ${before}`);
    // ACES lifts middle grey a little on brighter screens, by 14% for each doubling.
    const grey = 0.1 * (1 + 0.14 * Math.log2(range));
    assert.ok(Math.abs(film(0.18, stock) - grey) < 0.002, `middle grey at range ${range}`);
  }
  assert.ok(film(20, filmStock(4)) > 1.8, 'an HDR screen shows a bright lamp above paper white');
  assert.ok(film(20, filmStock(1)) < 1);
});

test('the shaders are told the range that the screen really shows', () => {
  const wide = { hdrActive: true, hdrColorSpace: 'display-p3-linear', hdrPeak: 4 };
  assert.equal(screenRange({ hdrActive: false, hdrPeak: 4 }), 0);
  assert.equal(screenRange({ ...wide, screenOutput: createScreenOutput() }), 1, 'the browser still cuts off at white');
  assert.equal(screenRange({ ...wide, screenOutput: { ...createScreenOutput(), native: true } }), 4);
  const presenter = { active: false } as HdrPresenter;
  assert.equal(screenRange({ ...wide, screenOutput: { ...createScreenOutput(), presenter } }), 1);
  const showing = { ...createScreenOutput(), presenter: { active: true } as HdrPresenter };
  assert.equal(screenRange({ ...wide, screenOutput: showing }), 4);
  assert.equal(screenRange({ ...wide, hdrColorSpace: 'srgb-linear', screenOutput: showing }), -4);
});

test('a canvas that can ask for the full range does, and lets go of it with HDR', () => {
  const asked: string[] = [];
  const host = {
    canvas: {} as HTMLCanvasElement,
    gl: {
      drawingBufferToneMapping: ({ mode }: { mode: string }) => asked.push(mode),
    } as unknown as WebGL2RenderingContext,
    hdrActive: true,
    screenOutput: createScreenOutput(),
  };
  syncScreenOutput(host, true);
  assert.equal(showsFullRange(host.screenOutput), true);
  assert.equal(host.screenOutput.asking, false, 'no second canvas is needed');
  host.hdrActive = false;
  syncScreenOutput(host, true);
  assert.equal(showsFullRange(host.screenOutput), false);
  assert.deepEqual(asked, ['extended', 'standard']);
});

test('without WebGPU the game stays inside paper white, and closing gives the second canvas back', async () => {
  let changes = 0;
  const output = createScreenOutput(() => changes++);
  const host = {
    canvas: {} as HTMLCanvasElement,
    gl: {} as WebGL2RenderingContext,
    hdrActive: true,
    screenOutput: output,
  };
  syncScreenOutput(host, false);
  assert.equal(output.asking, false, 'a preview never asks for a second canvas');
  syncScreenOutput(host, true);
  assert.equal(output.asking, true);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(output.asking, false);
  assert.equal(hasFullRange(output), false);
  syncScreenOutput(host, true);
  assert.equal(output.asking, false, 'a refusal is remembered');
  host.hdrActive = false;
  syncScreenOutput(host, true);
  host.hdrActive = true;
  syncScreenOutput(host, true);
  assert.equal(output.asking, true, 'until the player turns HDR off and on');
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(changes, 2, 'each answer is passed on');

  const log: string[] = [];
  output.presenter = {
    active: false,
    present: () => log.push('present'),
    hide: () => log.push('hide'),
    dispose: () => log.push('dispose'),
  };
  assert.equal(hasFullRange(output), true, 'granted, so the settings may say so');
  assert.equal(showsFullRange(output), false, 'but not on screen yet, so nothing is drawn for it');
  presentFrame(output);
  uncoverGameCanvas(output);
  closeScreenOutput(output);
  presentFrame(output);
  assert.deepEqual(log, ['present', 'hide', 'dispose']);
});

test('only fire, beams and hits go above paper white, and never far enough to clip', () => {
  assert.match(UNIT_OUTLINE_FS, /onScreen\(col, 0\.0\)/);
  assert.match(WAVE2_HEX_DOME_FS, /onScreen\(col, 0\.35 \* uHitPulse\)/);
  assert.match(FX_OVERLAY_FS, /onScreen\(col, hot \? 1\.0 : warm \? 0\.7 : 0\.0\)/);
  assert.match(
    FX_OVERLAY_FS,
    /light \*= min\(1\.0, most \/ max\(max\(light\.r, max\(light\.g, light\.b\)\), 1e-3\)\);/
  );
});

test('bloom sizes halve down to a few rows, and their shares add up to one', () => {
  assert.deepEqual(bloomSizes(1920, 1080), [
    [960, 540],
    [480, 270],
    [240, 135],
    [120, 67],
    [60, 33],
    [30, 16],
  ]);
  assert.deepEqual(bloomSizes(1, 1), [[1, 1]]);
  for (const [w, h] of [
    [640, 360],
    [3840, 2160],
    [5120, 2880],
  ]) {
    const count = bloomSizes(w, h).length;
    assert.ok(count <= 8);
    // Blend a white picture all the way up: it stays white, and every level counts .82 times as much as the one before.
    const part = Array.from({ length: count }, () => 1);
    for (let i = count - 1; i > 0; i--) {
      const share = bloomShare(i - 1, count);
      assert.ok(share > 0 && share < 1);
      part[i - 1] = 1 - share;
      for (let k = i; k < count; k++) part[k] *= share;
    }
    assert.ok(Math.abs(part.reduce((sum, p) => sum + p, 0) - 1) < 1e-9);
    for (let k = 1; k < count; k++) assert.ok(Math.abs(part[k] / part[k - 1] - 0.82) < 1e-9);
  }
});

test('haze is thin on a clear day and thickest in a storm at night', () => {
  const day = hazeDensity({});
  assert.ok(day > 0 && day < 0.01);
  assert.ok(hazeDensity({ night: 1 }) > day);
  assert.ok(hazeDensity({ night: 1, wetness: 1 }) > hazeDensity({ night: 1 }));
  assert.equal(hazeDensity({ night: 9 }), hazeDensity({ night: 1 }));
});

test('a struggling machine drops the screen-space light step by step', () => {
  const drawn = (relief: number, quality = 'high', shadows = true, rayTracing = true): string => {
    const gl = new Proxy({} as Record<string, unknown>, {
      get: (_target, name: string) =>
        /^[A-Z0-9_]+$/.test(name) ? 0 : name === 'checkFramebufferStatus' ? () => 0 : () => ({}),
    });
    const program = () => ({ _uniforms: {} });
    const ctx = {
      gl,
      gbuffer: { width: 1600, height: 900, rt0: {}, rt1: {}, rt2: {} },
      programs: {
        rtBlur: program(),
        ambientOcclusion: program(),
        reflections: program(),
        atmosphere: program(),
      },
      hasFloatRT1: true,
      graphics: { quality, shadows, rayTracing },
      perfRelief: { level: relief },
      quad: { vao: {} },
      fogTex: {},
      shadowDepthTex: {},
      smokeNoise3D: {},
      _envUniforms: {},
      _stats: { drawCalls: 0, triangles: 0 },
    };
    const eye = { proj: new Float32Array(16).fill(1), invViewProj: new Float32Array(16) };
    const light = drawScreenLight(
      ctx as unknown as Parameters<typeof drawScreenLight>[0],
      eye as unknown as Parameters<typeof drawScreenLight>[1],
      0
    );
    return `${light.occlusion ? 'shade ' : ''}${light.reflections ? 'mirror ' : ''}${light.atmosphere ? 'haze' : ''}`;
  };
  assert.equal(drawn(0), 'shade mirror haze');
  assert.equal(drawn(2), 'haze');
  assert.equal(drawn(3), '');
  assert.equal(drawn(0, 'low'), '');
  assert.equal(drawn(0, 'high', false), 'mirror haze', 'corner shading follows the shadows switch');
  assert.equal(drawn(0, 'high', true, false), 'shade haze', 'reflections follow the ray tracing switch');
});

test('surface relief is seamless, flat on average and carved where the ink is', () => {
  assert.equal(SURFACE_ART_LAYERS, TERRAIN_INK_LAYERS + 4);
  const n = TERRAIN_INK_SIZE;
  const relief = surfaceReliefPixels(terrainInkPixels());
  assert.equal(relief.length, n * n * 4 * 4);
  const at = (layer: number, x: number, y: number, ch: number) => relief[(layer * n * n + y * n + x) * 4 + ch];
  for (let layer = 0; layer < 4; layer++) {
    // Two channels hold slopes on every layer. The ground layers hold a second pair.
    for (const ch of layer < 2 ? [0, 1, 2, 3] : [0, 1]) {
      let sum = 0;
      let bumps = 0;
      const steps = [0, 0, 0];
      for (let y = 0; y < n; y += 4) {
        for (let x = 0; x < n; x += 4) {
          const v = at(layer, x, y, ch) - 128;
          sum += v;
          bumps += Math.abs(v);
        }
        // Across the edge of the tile, and one pixel to either side of it.
        steps.forEach(
          (_, i) => (steps[i] += Math.abs(at(layer, (n - 2 + i) % n, y, ch) - at(layer, (n - 1 + i) % n, y, ch)))
        );
      }
      const count = (n / 4) ** 2;
      assert.ok(Math.abs(sum / count) < 2, `layer ${layer}.${ch} leans by ${sum / count}`);
      assert.ok(bumps / count > 0.5, `layer ${layer}.${ch} is not blank`);
      assert.ok(steps[1] < 1.8 * Math.max(steps[0], steps[2]), `layer ${layer}.${ch} tiles without a seam`);
    }
  }
});
