import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { postProcessMethods } from '../src/engine/render/postProcess.js';
import { SMOKE_ROWS, disposeSmokeVolume, drawSmokeVolume } from '../src/engine/render/smokeVolume.js';
import { COMPOSITE_FS, SMOKE_VOLUME_FS } from '../src/engine/shaders.js';

type Ctx = Parameters<typeof drawSmokeVolume>[0];
type Camera = Parameters<typeof drawSmokeVolume>[1];

interface Draw {
  program: unknown;
  framebuffer: unknown;
  viewport: number[];
  uniforms: Record<string, unknown[]>;
  textures: Record<string, unknown>;
}

const uniformNames = (source: string) => [...source.matchAll(/uniform\s+\w+\s+(\w+)\s*;/g)].map((m) => m[1]);
const samplerNames = (source: string) => [...source.matchAll(/uniform\s+sampler\dD\s+(\w+)\s*;/g)].map((m) => m[1]);

/** A renderer on a recording WebGL stand-in. Every draw keeps its program, target, uniforms and textures. */
function createScene({
  floatTargets = true,
  refuse = () => false,
}: { floatTargets?: boolean; refuse?: () => boolean } = {}) {
  let nextId = 1;
  let active = 0;
  let program: { name: string; source: string; values: Record<string, unknown[]> } | null = null;
  let framebuffer: unknown = null;
  let viewport: number[] = [];
  const units = new Map<number, unknown>();
  const draws: Draw[] = [];
  const live = new Set<unknown>();
  let refusals = 0;
  const make = (kind: string) => () => {
    const made = `${kind}${nextId++}`;
    live.add(made);
    return made;
  };
  const remove = (x: unknown) => live.delete(x);
  const calls: Record<string, (...a: never[]) => unknown> = {
    createTexture: make('texture'),
    createFramebuffer: make('framebuffer'),
    deleteTexture: remove,
    deleteFramebuffer: remove,
    checkFramebufferStatus: () => {
      if (!refuse()) return 'FRAMEBUFFER_COMPLETE';
      refusals++;
      return 'FRAMEBUFFER_UNSUPPORTED';
    },
    isContextLost: () => false,
    useProgram: (p: never) => (program = p),
    bindFramebuffer: (_: never, f: never) => (framebuffer = f),
    viewport: (...v: never[]) => (viewport = v),
    activeTexture: (unit: never) => (active = unit),
    bindTexture: (_: never, texture: never) => units.set(active, texture),
    drawArrays: () => {
      const { source, values } = program!;
      const textures = Object.fromEntries(samplerNames(source).map((n) => [n, units.get(values[n]?.[0] as number)]));
      draws.push({ program, framebuffer, viewport, uniforms: { ...values }, textures });
    },
  };
  const gl = new Proxy({ _caps: { colorBufferFloat: floatTargets } } as Record<string, unknown>, {
    get(target, key) {
      if (typeof key !== 'string') return undefined;
      if (key in target) return target[key];
      if (/^TEXTURE\d+$/.test(key)) return Number(key.slice(7));
      if (/^COLOR_ATTACHMENT\d+$/.test(key)) return Number(key.slice(16));
      if (/^[A-Z0-9_]+$/.test(key)) return key === 'TEXTURE0' ? 0 : key;
      if (key.startsWith('uniform')) {
        return (name: string, ...value: unknown[]) => {
          if (name) program!.values[name] = value;
        };
      }
      return calls[key] ?? (() => undefined);
    },
  });
  const compile = (name: string, source: string) => ({
    name,
    source,
    values: {},
    _hasCommonLightingUbo: true,
    _uniforms: Object.fromEntries(uniformNames(source).map((n) => [n, n])),
  });
  const ctx = {
    gl,
    programs: {
      smokeVolume: compile('smokeVolume', SMOKE_VOLUME_FS),
      composite: compile('composite', COMPOSITE_FS),
    } as Record<string, ReturnType<typeof compile> | undefined>,
    width: 1920,
    height: 1080,
    gbuffer: { rt0: 'color', rt1: 'surfaces', rt2: 'emissive', width: 1920, height: 1080 },
    quad: { vao: 'quad' },
    fogTex: 'fog',
    smokeNoise3D: 'noise',
    cityGlowTex: 'cityGlow',
    heightFieldTex: 'heights',
    ignoreFog: false,
    graphics: { quality: 'low', bloom: false, outlines: true, rayTracing: false },
    perfRelief: { level: 0 },
    _envUniforms: { night: 0, wetness: 0, snow: 0, lightning: 0 },
    _stats: { drawCalls: 0, triangles: 0 },
    _syncCommonLightingUbo: () => true,
  };
  const camera = { eye: [0, 48, 0], invViewProj: new Float32Array(16).fill(1) };
  return {
    ctx,
    camera,
    live,
    compile,
    refusals: () => refusals,
    resize(width: number, height: number) {
      Object.assign(ctx, { width, height, gbuffer: { ...ctx.gbuffer, width, height } });
    },
    march: () => drawSmokeVolume(ctx as unknown as Ctx, camera as unknown as Camera, 1),
    /** Draw one composite and return its draws. */
    frame(): Draw[] {
      draws.length = 0;
      postProcessMethods._drawCompositePass.call(
        ctx as unknown as ThisParameterType<typeof postProcessMethods._drawCompositePass>,
        camera as unknown as Camera,
        1
      );
      return [...draws];
    },
  };
}

test('smoke is marched small, then scaled up by the composite in the same frame', () => {
  const scene = createScene();
  for (let i = 0; i < 2; i++) {
    const [smoke, composite, ...rest] = scene.frame();
    assert.equal(rest.length, 0);
    assert.equal(smoke.program, scene.ctx.programs.smokeVolume);
    assert.equal(composite.program, scene.ctx.programs.composite);
    assert.deepEqual(smoke.viewport, [0, 0, 384, 216]);
    assert.deepEqual(composite.viewport, [0, 0, 1920, 1080]);
    assert.notEqual(smoke.framebuffer, null);
    assert.equal(composite.framebuffer, null);
    // Both sides have to agree on which screen pixel a smoke texel stands for, and on the camera.
    assert.deepEqual(smoke.uniforms.uSmokeTexel, [5]);
    assert.deepEqual(composite.uniforms.uSmokeTexel, [5]);
    for (const name of ['uInvViewProj', 'uCameraHeight', 'uHasHeightField']) {
      assert.deepEqual(smoke.uniforms[name], composite.uniforms[name], name);
    }
    assert.deepEqual(smoke.textures, {
      uNormalDepthIdTex: 'surfaces',
      uFogTex: 'fog',
      uCityGlowTex: 'cityGlow',
      uSmokeNoise3D: 'noise',
      uHeightFieldTex: 'heights',
    });
    const target = scene.march()!;
    assert.equal(composite.textures.uSmokeLitTex, target.lit);
    assert.equal(composite.textures.uSmokeGlowTex, target.glow);
    assert.equal(composite.textures.uSmokeGuideTex, target.guide);
    assert.equal(composite.textures.uNormalDepthIdTex, 'surfaces');
  }
});

test('the smoke picture covers every pixel of any canvas and stays small', () => {
  const scene = createScene();
  for (const [width, height] of [
    [3840, 2160],
    [3024, 1964],
    [2560, 1440],
    [1440, 810],
    [960, 540],
    [1170, 2532],
    [5120, 1440],
    [1001, 701],
    [300, 217],
  ]) {
    scene.resize(width, height);
    const target = scene.march()!;
    assert.ok(target.height <= SMOKE_ROWS, `${width}x${height}`);
    assert.ok(target.width * target.texel >= width && target.height * target.texel >= height, `${width}x${height}`);
  }
  assert.equal(scene.live.size, 4, 'a new size frees the old target');
  disposeSmokeVolume(scene.ctx as unknown as Ctx);
  assert.equal(scene.live.size, 0);
});

test('the composite marches every pixel itself whenever the small picture is not available', () => {
  const alone = (scene: ReturnType<typeof createScene>) => {
    const draws = scene.frame();
    assert.equal(draws.length, 1);
    assert.equal(draws[0].program, scene.ctx.programs.composite);
    assert.deepEqual(draws[0].uniforms.uSmokeTexel, [0]);
    assert.deepEqual(draws[0].uniforms.uVolFogActive, [1], 'the smoke itself never goes missing');
    assert.deepEqual(draws[0].viewport, [0, 0, scene.ctx.width, scene.ctx.height]);
  };
  alone(createScene({ floatTargets: false }));

  const noProgram = createScene();
  noProgram.ctx.programs.smokeVolume = undefined;
  alone(noProgram);

  const noUbo = createScene();
  noUbo.ctx._syncCommonLightingUbo = () => false;
  alone(noUbo);

  const tiny = createScene();
  tiny.resize(320, SMOKE_ROWS);
  alone(tiny);

  // A refused target is not requested again every frame, but a new size gets another try.
  let refused = true;
  const picky = createScene({ refuse: () => refused });
  alone(picky);
  alone(picky);
  assert.equal(picky.refusals(), 1);
  refused = false;
  alone(picky);
  picky.resize(1280, 720);
  assert.equal(picky.frame().length, 2);
});

test('no smoke is marched when none is shown', () => {
  const scene = createScene();
  scene.ctx.perfRelief.level = 4;
  assert.deepEqual(
    scene.frame().map((d) => d.uniforms.uVolFogActive),
    [[0]]
  );
  scene.ctx.perfRelief.level = 3;
  assert.equal(scene.frame().length, 2);
  scene.ctx.ignoreFog = true;
  assert.deepEqual(
    scene.frame().map((d) => d.uniforms.uVolFogActive),
    [[0]]
  );
});

test('a restored context gets a new smoke target and leaves the lost one alone', () => {
  const scene = createScene();
  const old = scene.march()!;
  scene.ctx.programs.smokeVolume = scene.compile('smokeVolume', SMOKE_VOLUME_FS);
  const next = scene.march()!;
  assert.notEqual(next.fbo, old.fbo);
  assert.ok(scene.live.has(old.fbo), 'objects of a lost context are not deleted in the new one');
});
