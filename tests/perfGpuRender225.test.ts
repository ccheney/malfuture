import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';

import {
  NON_SHADOW_PROP_TYPES,
  isShadowCastingProp,
  programsAndBuffersMethods,
  tracedLightScale,
} from '../src/engine/render/programsAndBuffers.js';
import { buildCpuModels } from '../src/assets/models.js';
import { getUniformLocations, setStaticSampler } from '../src/engine/gl.js';
import { getAtlasSlotUv } from '../src/engine/htmlSignageAtlas.js';
import { getWayfindingSlotUv } from '../src/engine/wayfindingAtlas.js';
import { instancedBatchesMethods } from '../src/engine/render/instancedBatches.js';
import { postProcessMethods } from '../src/engine/render/postProcess.js';
import { lightingMethods } from '../src/engine/render/lighting.js';
import { blastParticleMethods } from '../src/engine/render/blastParticles.js';
import { iconBakerMethods } from '../src/engine/render/iconBaker.js';
import { warmUpMatchRenderer } from '../src/engine/render/introWarmUp.js';
import { FxQuadBatch, FxQuads, FX_QUAD_FLOATS } from '../src/engine/render/fxInstances.js';
import { BillboardBatch, SignageBatch } from '../src/engine/render/signageInstances.js';
import type { SignageQuad } from '../src/engine/render/signagePass.js';
import { SearchlightController } from '../src/engine/render/searchlights.js';
import {
  createGroundLayersState,
  syncGroundDecalFogAndRules,
  syncGroundHeightFieldBuildings,
} from '../src/engine/render/groundLayers.js';
import { ExpansionRenderer } from '../src/engine/expansionRenderer.js';
import { Wave2Renderer } from '../src/engine/wave2Renderer.js';
import {
  RT_BLUR_FS,
  RT_GI_FS,
  COMPOSITE_FS,
  FX_OVERLAY_VS,
  FX_OVERLAY_FS,
  UNIT_OUTLINE_VS,
  UNIT_OUTLINE_FS,
  WAVE2_HEX_DOME_VS,
  WAVE2_HEX_DOME_FS,
  WAVE2_FX_FS,
} from '../src/engine/shaders.js';
import { TILE_SIZE } from '../src/engine/math.js';
import { BUILDINGS, UNITS } from '../src/game/config.js';

interface MockGlCalls {
  drawInstanced: Array<{ mode: number; count: number; type: number; offset: number; instances: number }>;
  drawElements: Array<{ mode: number; count: number; type: number; offset: number }>;
  drawArrays: Array<{ mode: number; first: number; count: number }>;
  texImage2D: Array<{ target: number; level: number; intFmt: number; w: number; h: number; fmt: number; type: number }>;
  readPixels: Array<{ x: number; y: number; w: number; h: number; fmt: number; type: number; byteLength: number }>;
  activeTextures: number[];
  boundTextures: unknown[];
  uniform1i: Array<[unknown, number]>;
  enable: number[];
  disable: number[];
  cullFace: number[];
  scissor: Array<[number, number, number, number]>;
  viewport: Array<[number, number, number, number]>;
}

function createMockGl(overrides: Record<string, unknown> = {}) {
  const calls: MockGlCalls = {
    drawInstanced: [],
    drawElements: [],
    drawArrays: [],
    texImage2D: [],
    readPixels: [],
    activeTextures: [],
    boundTextures: [],
    uniform1i: [],
    enable: [],
    disable: [],
    cullFace: [],
    scissor: [],
    viewport: [],
  };
  const targetObj: Record<string, unknown> = {
    R11F_G11F_B10F: 0x8c3a,
    RGB10_A2: 0x8059,
    RGBA16F: 0x881a,
    RGBA8: 0x8058,
    RGBA: 0x1908,
    RGB: 0x1907,
    UNSIGNED_INT_10F_11F_11F_REV: 0x8c3b,
    HALF_FLOAT: 0x140b,
    UNSIGNED_BYTE: 0x1401,
    UNSIGNED_INT: 0x1405,
    UNSIGNED_SHORT: 0x1403,
    TRIANGLES: 0x0004,
    FLOAT: 0x1406,
    FRAMEBUFFER_COMPLETE: 0x8cd5,
    ARRAY_BUFFER: 0x8892,
    ELEMENT_ARRAY_BUFFER: 0x8893,
    DYNAMIC_DRAW: 0x88e8,
    STATIC_DRAW: 0x88e4,
    FRAMEBUFFER: 0x8d40,
    RENDERBUFFER: 0x8d41,
    DEPTH_COMPONENT24: 0x81a6,
    COLOR_ATTACHMENT0: 0x8ce0,
    DEPTH_ATTACHMENT: 0x8d00,
    TEXTURE_2D: 0x0de1,
    LINEAR: 0x2601,
    NEAREST: 0x2600,
    CLAMP_TO_EDGE: 0x812f,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    DEPTH_TEST: 0x0b71,
    BLEND: 0x0be2,
    CULL_FACE: 0x0b44,
    POLYGON_OFFSET_FILL: 0x8037,
    BACK: 0x0405,
    SCISSOR_TEST: 0x0c11,
    SCISSOR_BOX: 0x0c10,
    VIEWPORT: 0x0ba2,
    COLOR_CLEAR_VALUE: 0x0c22,
    CURRENT_PROGRAM: 0x8b8d,
    FRAMEBUFFER_BINDING: 0x8ca6,
    DEPTH_WRITEMASK: 0x0b72,
    CULL_FACE_MODE: 0x0b45,
    COLOR_BUFFER_BIT: 0x4000,
    DEPTH_BUFFER_BIT: 0x0100,
    SRC_ALPHA: 0x0302,
    ONE_MINUS_SRC_ALPHA: 0x0303,
    ZERO: 0,
    ONE: 1,
    UNIFORM_BLOCK_INDEX: 0x8a3a,
    ACTIVE_UNIFORMS: 0x8b86,
    INVALID_INDEX: 0xffffffff,
    _caps: { colorBufferFloat: true, floatLinear: true, maxColorAttachments: 4 },
    createVertexArray: () => ({ id: Math.random() }),
    deleteVertexArray: () => {},
    bindVertexArray: () => {},
    createBuffer: () => ({ id: Math.random() }),
    deleteBuffer: () => {},
    bindBuffer: () => {},
    bufferData: () => {},
    bufferSubData: () => {},
    enableVertexAttribArray: () => {},
    vertexAttribPointer: () => {},
    vertexAttribDivisor: () => {},
    createTexture: () => ({ id: Math.random() }),
    deleteTexture: () => {},
    texImage2D: (
      target: number,
      level: number,
      intFmt: number,
      w: number,
      h: number,
      _border: number,
      fmt: number,
      type: number
    ) => {
      calls.texImage2D.push({ target, level, intFmt, w, h, fmt, type });
    },
    texParameteri: () => {},
    createFramebuffer: () => ({ id: Math.random() }),
    deleteFramebuffer: () => {},
    bindFramebuffer: () => {},
    framebufferTexture2D: () => {},
    framebufferRenderbuffer: () => {},
    checkFramebufferStatus: () => 0x8cd5,
    createRenderbuffer: () => ({ id: Math.random() }),
    deleteRenderbuffer: () => {},
    bindRenderbuffer: () => {},
    renderbufferStorage: () => {},
    drawBuffers: () => {},
    useProgram: () => {},
    uniform1i: (loc: unknown, v: number) => {
      calls.uniform1i.push([loc, v]);
    },
    uniform1f: () => {},
    uniform2f: () => {},
    uniform2fv: () => {},
    uniform3f: () => {},
    uniform3fv: () => {},
    uniform4f: () => {},
    uniform4fv: () => {},
    uniformMatrix3fv: () => {},
    uniformMatrix4fv: () => {},
    activeTexture: (u: number) => {
      calls.activeTextures.push(u);
    },
    bindTexture: (_t: number, tex: unknown) => {
      calls.boundTextures.push(tex);
    },
    viewport: (x: number, y: number, w: number, h: number) => {
      calls.viewport.push([x, y, w, h]);
    },
    scissor: (x: number, y: number, w: number, h: number) => {
      calls.scissor.push([x, y, w, h]);
    },
    clearColor: () => {},
    clear: () => {},
    enable: (flag: number) => {
      calls.enable.push(flag);
    },
    disable: (flag: number) => {
      calls.disable.push(flag);
    },
    cullFace: (mode: number) => {
      calls.cullFace.push(mode);
    },
    polygonOffset: () => {},
    depthMask: () => {},
    colorMask: () => {},
    blendFunc: () => {},
    blendFuncSeparate: () => {},
    drawElementsInstanced: (mode: number, count: number, type: number, offset: number, instances: number) => {
      calls.drawInstanced.push({ mode, count, type, offset, instances });
    },
    drawElements: (mode: number, count: number, type: number, offset: number) => {
      calls.drawElements.push({ mode, count, type, offset });
    },
    drawArrays: (mode: number, first: number, count: number) => {
      calls.drawArrays.push({ mode, first, count });
    },
    readPixels: (
      x: number,
      y: number,
      w: number,
      h: number,
      fmt: number,
      type: number,
      dst?: ArrayBufferView | null
    ) => {
      calls.readPixels.push({ x, y, w, h, fmt, type, byteLength: dst?.byteLength ?? 0 });
    },
    getParameter: (pname: number) => {
      if (pname === 0x0ba2) return [0, 0, 800, 600];
      if (pname === 0x0c10) return [0, 0, 800, 600];
      if (pname === 0x0c22) return [0, 0, 0, 1];
      if (pname === 0x0b72) return true;
      if (pname === 0x0b45) return 0x0405;
      return null;
    },
    isEnabled: () => false,
    isContextLost: () => false,
    ...overrides,
  };
  const gl = new Proxy(targetObj, {
    get(target, prop) {
      if (typeof prop === 'string' && prop in target) return target[prop];
      if (typeof prop === 'string' && /^TEXTURE(\d+)$/.test(prop)) {
        return 0x84c0 + Number(prop.slice(7));
      }
      return undefined;
    },
  }) as unknown as WebGL2RenderingContext;
  return { gl, calls };
}

interface Bounds2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function makeRendererHost(
  seq: number,
  ambientCullBounds: Bounds2D,
  shadowCullBounds: Bounds2D,
  extraPrograms: Record<string, { _uniforms: Record<string, string> }>
) {
  return {
    _frameRenderSeq: seq,
    _ambientCullBounds: ambientCullBounds,
    _shadowCullBounds: shadowCullBounds,
    _lightViewProj: new Float32Array(16),
    _stats: { drawCalls: 0, triangles: 0, fxVertices: 0 },
    _envUniforms: { snow: 0 },
    programs: {
      shadowDepth: { _uniforms: { uLightViewProj: 'lvp', uModel: 'm' } },
      shadowMatrixInstanced: { _uniforms: { uLightViewProj: 'lvp' } },
      meshCel: { _uniforms: {} },
      meshCelInstanced: { _uniforms: {} },
      ...extraPrograms,
    },
    _bindCommonLightingUniforms: () => {},
  };
}

function makeCoverDecalEntry(wx: number, wz: number, tx: number, tz: number) {
  return {
    wx,
    wz,
    tx,
    tz,
    radius: 4,
    radiusCode: 0,
    revealed: false,
    x0: 0,
    z0: 0,
    x1: 1,
    z1: 1,
    backupTexels: null,
  };
}

test('Item 1: crystal gather uses camBounds only & prop VBO packs camVisible before shadow-only chunks', () => {
  const { gl, calls } = createMockGl();
  const makeBatch = (type: string, castShadow: boolean) => ({
    type,
    castShadow,
    parts: [{ vao: 'pVao', mesh: { indexCount: 12 } }],
    count: 3,
    visibleCount: 3,
    camVisibleCount: 0,
    instData: new Float32Array(3 * 8),
    vbo: { id: type },
    chunks: [
      { bitLo: 1 << 0, bitHi: 0, data: new Float32Array([1, 0, 0, 1, 0, 0, 0, 0]) },
      { bitLo: 0, bitHi: (1 << (45 - 32)) >>> 0, data: new Float32Array([2, 0, 0, 1, 0, 0, 0, 0]) },
      { bitLo: 0, bitHi: (1 << (63 - 32)) >>> 0, data: new Float32Array([3, 0, 0, 1, 0, 0, 0, 0]) },
    ],
    _dirty: true,
    _lastMaskLo: -1,
    _lastMaskHi: -1,
    _lastCamMaskLo: -1,
    _lastCamMaskHi: -1,
  });

  const shadowPropBatch = makeBatch('treeCluster', true);
  const nonShadowPropBatch = makeBatch('parkedCar', false);
  const ctx = {
    gl,
    ignoreFog: true,
    mapSize: 64,
    mapWorldSize: 64 * TILE_SIZE,
    crystalInstData: new Float32Array(256 * 8),
    crystalInstCount: 0,
    _voltaicInstData: new Float32Array(256 * 8),
    _voltaicInstVbo: { id: 'vol' },
    _crystalInstVbo: { id: 'vir' },
    viridianInstCount: 0,
    voltaicInstCount: 0,
    _ambientCullBounds: { minX: 0, maxX: 30, minZ: 0, maxZ: 30 },
    _shadowCullBounds: { minX: 0, maxX: 150, minZ: 0, maxZ: 150 },
    _propBatches: [] as ReturnType<typeof makeBatch>[],
    _ambientBatches: {},
    _debrisBatches: [],
    _viridianMesh: { indexCount: 18, vao: 'v0' },
    _voltaicMesh: { indexCount: 18, vao: 'v1' },
    _crystalVaos: new Map<unknown, unknown>(),
    _crystalShadowVaos: new Map<unknown, unknown>(),
    programs: {
      propInstanced: { _uniforms: { uTime: 'uTime', uPropHeightScale: 'uH' } },
      crystalInstanced: { _uniforms: { uTime: 'uTime' } },
    },
    _stats: { drawCalls: 0, triangles: 0 },
    _isWorldVisible: () => true,
    _isBuildingExplored: () => true,
    _bindCommonLightingUniforms: () => {},
    sampleTerrainHeight: () => 0,
  };
  ctx._crystalVaos = new Map<unknown, unknown>([
    [ctx._viridianMesh, 'virVao'],
    [ctx._voltaicMesh, 'volVao'],
  ]);

  // Crystals: one in camera bounds (10,10), one only in shadow bounds (120, 120)
  const sim = {
    crystals: [
      { x: 10, z: 10, type: 1, amount: 100 },
      { x: 120, z: 120, type: 1, amount: 100 },
    ],
    map: { width: 64 },
    buildings: [],
  };
  instancedBatchesMethods._gatherCrystalInstances.call(
    ctx as unknown as ThisParameterType<typeof instancedBatchesMethods._gatherCrystalInstances>,
    sim as unknown as Parameters<typeof instancedBatchesMethods._gatherCrystalInstances>[0],
    0
  );
  assert.equal(ctx.crystalInstCount, 1, 'off-screen shadow crystal must not enter G-buffer crystal batch');

  // Prop batch with 1 cam-visible chunk, 1 shadow-only chunk, 1 far chunk (128u world => 16u chunks)
  ctx._propBatches = [shadowPropBatch, nonShadowPropBatch];

  instancedBatchesMethods._prepareVisiblePropBatches.call(
    ctx as unknown as ThisParameterType<typeof instancedBatchesMethods._prepareVisiblePropBatches>,
    { minX: 0, maxX: 15, minZ: 0, maxZ: 15 },
    { minX: 0, maxX: 94, minZ: 0, maxZ: 94 }
  );

  assert.equal(shadowPropBatch.camVisibleCount, 1);
  assert.equal(shadowPropBatch.visibleCount, 2);
  assert.equal(shadowPropBatch.instData[0], 1, 'cam-visible chunk must occupy prefix [0..camVisibleCount]');
  assert.equal(shadowPropBatch.instData[8], 2, 'shadow-only chunk must occupy tail [camVisibleCount..visibleCount]');

  assert.equal(nonShadowPropBatch.camVisibleCount, 1);
  assert.equal(nonShadowPropBatch.visibleCount, 1, 'non-shadow prop must skip shadow-only chunks');

  calls.drawInstanced.length = 0;
  instancedBatchesMethods._drawInstancedGBuffer.call(
    ctx as unknown as ThisParameterType<typeof instancedBatchesMethods._drawInstancedGBuffer>,
    {} as Parameters<typeof instancedBatchesMethods._drawInstancedGBuffer>[0],
    0
  );
  // 2 prop batches x 1 instance each + 1 viridian crystal instance
  assert.equal(calls.drawInstanced[0].instances, 1);
  assert.equal(calls.drawInstanced[1].instances, 1);
});

test('Item 2: RGB10_A2 paint, R11F_G11F_B10F light targets, lazy bloom/RTGI FBOs, composite fallback & 5-tap rtBlur', () => {
  const { gl, calls } = createMockGl();
  const ctx = {
    gl,
    width: 1280,
    height: 720,
    hdrActive: true,
    hasFloatRT1: true,
    graphics: { quality: 'high', bloom: false, rayTracing: false, outlines: true },
    programs: {
      composite: {
        _uniforms: {
          uColorTex: 'c',
          uNormalDepthIdTex: 'n',
          uBloomTex: 'b',
          uEmissiveTex: 'e',
          uRayTraceTex: 'r',
          uResolution: 'res',
          uInkColor: 'ink',
          uHazeColor: 'hz',
          uCameraHeight: 'ch',
          uBloomStrength: 'bs',
          uOutlineStrength: 'os',
          uImpactLightning: 'il',
          uRayTraceStrength: 'rts',
          uWeatherNight: 'wn',
          uDisasterReentry: 'dr',
          uIonStorm: 'is',
          uFilmStock: 'fs',
        },
      },
    },
    quad: { vao: 'qVao' },
    inkColor: new Float32Array(3),
    hazeColor: new Float32Array(3),
    _envUniforms: { night: 0, wetness: 0, snow: 0, lightning: 0 },
    perfRelief: {},
    _stats: { drawCalls: 0, triangles: 0 },
    bloom: null,
    rtgi: null,
    gbuffer: null,
    _disposeRenderTargets: programsAndBuffersMethods._disposeRenderTargets,
    _disposeBloomTargets: programsAndBuffersMethods._disposeBloomTargets,
    _disposeRtgiTargets: programsAndBuffersMethods._disposeRtgiTargets,
    _ensureBloomTargets: programsAndBuffersMethods._ensureBloomTargets,
    _ensureRtgiTargets: programsAndBuffersMethods._ensureRtgiTargets,
  };

  type RtCtx = ThisParameterType<typeof programsAndBuffersMethods._initRenderTargets>;
  programsAndBuffersMethods._initRenderTargets.call(ctx as unknown as RtCtx, 1280, 720);
  assert.equal(ctx.bloom, null, 'disabled bloom must skip FBO allocation at init');
  assert.equal(ctx.rtgi, null, 'disabled rayTracing must skip FBO allocation at init');
  assert.equal(calls.texImage2D[0].intFmt, gl.RGB10_A2, 'gb.rt0 holds paint, which needs fine steps and no range');
  assert.equal(calls.texImage2D[1].intFmt, gl.RGBA16F, 'gb.rt1 must remain RGBA16F');
  assert.equal(calls.texImage2D[2].intFmt, gl.RGBA16F, 'gb.rt2 must remain RGBA16F');

  // Lazy allocation uses R11F_G11F_B10F too
  calls.texImage2D.length = 0;
  ctx._ensureBloomTargets.call(ctx as unknown as RtCtx);
  ctx._ensureRtgiTargets.call(ctx as unknown as RtCtx);
  assert.ok(ctx.bloom && ctx.rtgi);
  // Bloom from 640x360 down to 20x11, and two textures for traced light.
  assert.equal(calls.texImage2D.length, 6 + 2);
  for (const t of calls.texImage2D) {
    assert.equal(t.intFmt, gl.R11F_G11F_B10F);
  }

  // Composite without bloom must still draw cleanly
  ctx.bloom = null;
  ctx.rtgi = null;
  calls.drawArrays.length = 0;
  postProcessMethods._drawCompositePass.call(
    ctx as unknown as ThisParameterType<typeof postProcessMethods._drawCompositePass>,
    { eye: [0, 48, 0] } as unknown as Parameters<typeof postProcessMethods._drawCompositePass>[0],
    0
  );
  assert.equal(calls.drawArrays.length, 1);

  // 5-tap cross-bilateral filter & single hoisted textureSize call
  assert.match(RT_BLUR_FS, /for\s*\(\s*int i = 1;\s*i <= 2;\s*i\+\+\)/);
  const texSizeMatches = RT_BLUR_FS.match(/textureSize\s*\(/g) ?? [];
  assert.equal(texSizeMatches.length, 1, 'textureSize must be hoisted outside the bilateral filter loop');
});

test('traced lighting is a quarter of the canvas, from 270 rows to 540, and bloom stays at half', () => {
  type RtCtx = ThisParameterType<typeof programsAndBuffersMethods._ensureRtgiTargets>;
  const sizes = [
    // canvas, traced lighting
    [640, 360, 320, 180],
    [960, 540, 480, 270],
    [1440, 810, 480, 270],
    [1632, 918, 480, 270],
    [1920, 1080, 480, 270],
    [2560, 1440, 640, 360],
    [3840, 2160, 960, 540],
    [5120, 2880, 960, 540],
    [2160, 3840, 303, 540],
    [1, 1, 1, 1],
  ];
  for (const [width, height, w, h] of sizes) {
    const { gl } = createMockGl();
    const ctx = { gl, gbuffer: { width, height, floatHdr: false }, bloom: null, rtgi: null } as unknown as RtCtx;
    const rt = programsAndBuffersMethods._ensureRtgiTargets.call(ctx);
    assert.deepEqual([rt?.width, rt?.height], [w, h], `traced lighting on a ${width}x${height} canvas`);
    const bloom = programsAndBuffersMethods._ensureBloomTargets.call(ctx);
    assert.deepEqual([bloom?.width, bloom?.height], [Math.max(1, width >> 1), Math.max(1, height >> 1)]);
  }
  for (let rows = 1; rows <= 5000; rows++) {
    const scale = tracedLightScale(rows);
    assert.ok(scale > 0 && scale <= 0.5, `${rows} rows`);
    assert.ok(rows > 2160 || scale >= 0.25, `${rows} rows: never coarser than a quarter up to 4K`);
  }
});

test('Item 3: instanced Expansion/Wave2, single-pass collect, Z-row water cull, Aegis CULL_FACE + winding & miniature cars', () => {
  const { gl, calls } = createMockGl();
  const makePart = () => ({
    vbo: { id: 'v' },
    ebo: { id: 'e' },
    vao: { id: 'vao' },
    indexCount: 12,
    vertices: new Float32Array(14 * 4),
    role: 'body',
    pivot: [0, 0, 0],
    parent: null,
  });

  // ExpansionRenderer: specs + single-pass pooled collect + instanced draws
  const expHost = makeRendererHost(
    11,
    { minX: 0, maxX: 50, minZ: 0, maxZ: 50 },
    { minX: 0, maxX: 140, minZ: 0, maxZ: 140 },
    { fxOverlay: { _uniforms: {} } }
  );
  const exp = new ExpansionRenderer(
    gl,
    expHost as unknown as ConstructorParameters<typeof ExpansionRenderer>[1],
    {
      caches: { parts: [makePart()] },
      corporate_vault: { parts: [makePart()] },
    } as unknown as ConstructorParameters<typeof ExpansionRenderer>[2]
  );
  exp.init(expHost.programs as unknown as Parameters<ExpansionRenderer['init']>[0]);
  assert.ok(exp.getProgramSpecs().some((s) => s.key === 'meshCelInstanced'));
  assert.ok(exp.getProgramSpecs().some((s) => s.key === 'shadowMatrixInstanced'));

  let collectCalls = 0;
  const expInternal = exp as unknown as { _collectDrawItems: (...args: unknown[]) => unknown };
  const origExpCollect = expInternal._collectDrawItems.bind(exp);
  expInternal._collectDrawItems = function (...args: unknown[]) {
    collectCalls++;
    return origExpCollect(...args);
  };
  const expSim = {
    time: 1.0,
    vaults: [
      { id: 1, x: 20, z: 20 }, // in camera + shadow
      { id: 2, x: 110, z: 110 }, // shadow-only
    ],
  } as unknown as Parameters<ExpansionRenderer['renderShadow']>[0];
  exp.renderShadow(expSim, { time: 1.0 } as unknown as Parameters<ExpansionRenderer['renderShadow']>[1]);
  const shadowDraws = calls.drawInstanced.slice();
  calls.drawInstanced.length = 0;
  exp.renderGBuffer(expSim, { time: 1.0 } as unknown as Parameters<ExpansionRenderer['renderGBuffer']>[1]);
  const gbufDraws = calls.drawInstanced.slice();

  assert.equal(collectCalls, 2);
  // First renderShadow collects once; renderGBuffer reuses _drawItemsActive for same _frameRenderSeq
  assert.equal(shadowDraws[0].instances, 2, 'shadow pass draws both camera & shadow-only items');
  assert.equal(gbufDraws[0].instances, 1, 'G-Buffer pass draws camera-visible items only');

  // Wave2Renderer: specs, single-pass collect, Z-row water culling, outward hemisphere winding & CULL_FACE
  const w2Host = makeRendererHost(
    22,
    { minX: 0, maxX: 60, minZ: 4 * TILE_SIZE, maxZ: 6 * TILE_SIZE },
    { minX: 0, maxX: 120, minZ: 0, maxZ: 120 },
    {
      wave2Water: { _uniforms: {} },
      wave2HexDome: { _uniforms: { uModel: 'm', uColor: 'c', uShieldRatio: 'r', uHitPulse: 'h' } },
      wave2Fx: { _uniforms: {} },
    }
  );
  const w2 = new Wave2Renderer(gl, {
    renderer: w2Host as unknown as NonNullable<ConstructorParameters<typeof Wave2Renderer>[1]>['renderer'],
    models: { geo_collar: { parts: [makePart()] } } as unknown as NonNullable<
      ConstructorParameters<typeof Wave2Renderer>[1]
    >['models'],
  });
  assert.ok(w2.getProgramSpecs().some((s) => s.key === 'meshCelInstanced'));
  assert.ok(w2.getProgramSpecs().some((s) => s.key === 'shadowMatrixInstanced'));

  // Outward hemisphere normals (CCW) on _domeMesh
  const domeMesh = w2._domeMesh as { vertices?: Float32Array; indices?: Uint16Array | Uint32Array } | null;
  if (!domeMesh || !domeMesh.vertices || !domeMesh.indices || domeMesh.indices.length < 6) {
    assert.fail('Wave2Renderer._domeMesh must have vertices and indices');
  }
  const dV: Float32Array = domeMesh.vertices;
  const dI: Uint16Array | Uint32Array = domeMesh.indices;
  for (let i = 0; i < dI.length; i += 3) {
    const a: number = dI[i] * 14;
    const b: number = dI[i + 1] * 14;
    const c: number = dI[i + 2] * 14;
    const ax: number = dV[a];
    const ay: number = dV[a + 1];
    const az: number = dV[a + 2];
    const ux: number = dV[b] - ax;
    const uy: number = dV[b + 1] - ay;
    const uz: number = dV[b + 2] - az;
    const vx: number = dV[c] - ax;
    const vy: number = dV[c + 1] - ay;
    const vz: number = dV[c + 2] - az;
    const nx: number = uy * vz - uz * vy;
    const ny: number = uz * vx - ux * vz;
    const nz: number = ux * vy - uy * vx;
    const cx: number = ax + dV[b] + dV[c];
    const cy: number = ay + dV[b + 1] + dV[c + 1];
    const cz: number = az + dV[b + 2] + dV[c + 2];
    const areaSq: number = nx * nx + ny * ny + nz * nz;
    if (areaSq > 1e-10) {
      assert.ok(nx * cx + ny * cy + nz * cz >= -1e-6, 'hemisphere triangle must wind outward CCW');
    }
  }

  // Water Z-row slicing on sparse map (water at tz=1 and tz=5)
  const biomes = new Uint8Array(10 * 10);
  biomes[1 * 10 + 2] = 6; // WATER at tz=1
  biomes[5 * 10 + 2] = 6; // WATER at tz=5
  const w2Sim = {
    map: { size: 10, seed: 42, biomes },
    hazards: {
      geoVents: [
        { id: 1, x: 20, z: 5 * TILE_SIZE }, // cam + shadow
        { id: 2, x: 100, z: 100 }, // shadow only
      ],
    },
    buildings: [
      {
        id: 9,
        type: 'aegis_dome',
        team: 0,
        x: 20,
        z: 5 * TILE_SIZE,
        hp: 500,
        maxHp: 500,
        shieldHp: 300,
        maxShieldHp: 650,
      },
    ],
  } as unknown as Parameters<Wave2Renderer['drawShadow']>[1];
  calls.drawElements.length = 0;
  calls.drawInstanced.length = 0;
  w2.drawShadow(w2Host._lightViewProj, w2Sim, 1.0);
  assert.equal(calls.drawInstanced[0].instances, 2);

  calls.drawInstanced.length = 0;
  calls.drawElements.length = 0;
  w2.drawGBuffer(
    { viewProj: new Float32Array(16) } as unknown as Parameters<Wave2Renderer['drawGBuffer']>[0],
    w2Sim,
    1.0
  );
  assert.equal(calls.drawInstanced[0].instances, 1);
  // Water draw: tz=5 row only (6 indices starting at byte offset 6*4=24) out of 12 total
  assert.equal(calls.drawElements.length, 1);
  assert.equal(calls.drawElements[0].count, 6);
  assert.equal(calls.drawElements[0].offset, 24);

  // Aegis hex dome CULL_FACE
  calls.enable.length = 0;
  calls.disable.length = 0;
  calls.cullFace.length = 0;
  calls.drawElements.length = 0;
  calls.drawInstanced.length = 0;
  w2._drawAegisHexDomes(
    w2Sim,
    new Float32Array(16),
    { view: new Float32Array(16), eye: new Float32Array(3) } as unknown as Parameters<
      Wave2Renderer['_drawAegisHexDomes']
    >[2],
    1.0
  );
  assert.ok(calls.enable.includes(gl.CULL_FACE));
  assert.ok(calls.cullFace.includes(gl.BACK));
  assert.ok(calls.disable.includes(gl.CULL_FACE));
  assert.equal(calls.drawElements.length, 0);
  assert.equal(calls.drawInstanced.length, 1);

  // parkedCar classification & miniature car triangle counts
  assert.equal(NON_SHADOW_PROP_TYPES.has('parkedCar'), true);
  assert.equal(isShadowCastingProp('parkedCar'), false);

  const models = buildCpuModels();
  const carEntries = [
    ['parkedCar', models.props.parkedCar],
    ['hoverCar', models.ambient.hoverCar],
    ['groundCar', models.ambient.groundCar],
  ] as const;
  for (const [key, model] of carEntries) {
    assert.ok(model, `${key} model must exist`);
    const partsRaw = model.parts as unknown;
    const partsList = (
      Array.isArray(partsRaw) ? partsRaw : Object.values(partsRaw as Record<string, unknown>)
    ) as Array<{
      indices?: ArrayLike<number>;
      mesh?: { indices?: ArrayLike<number> };
    }>;
    const tris = partsList.reduce((acc, p) => acc + ((p.indices || p.mesh?.indices)?.length || 0) / 3, 0);
    assert.ok(
      tris > 0 && tris <= 360,
      `${key} triangle count (${tris}) must reflect simplified miniature boxes/6-seg wheels`
    );
  }
});

test('Item 4: PerfGovernor.particleScale & allowExtraShadows control blasts, Expansion/Wave2 pools & shadows', () => {
  const { gl, calls } = createMockGl();
  let emittedFull = 0;
  const blastFull = {
    perfRelief: { particleScale: 1.0 },
    sampleTerrainHeight: () => 0,
    _randP: () => 0.5,
    _randRange: (a: number, b: number) => (a + b) * 0.5,
    _emitPooledParticle: () => {
      emittedFull++;
    },
  };
  let emittedLow = 0;
  const blastLow = {
    ...blastFull,
    perfRelief: { particleScale: 0.25 },
    _emitPooledParticle: () => {
      emittedLow++;
    },
  };
  type BlastCtx = ThisParameterType<typeof blastParticleMethods._spawnBlastParticles>;
  blastParticleMethods._spawnBlastParticles.call(
    blastFull as unknown as BlastCtx,
    { x: 10, z: 10, radius: 3 },
    'building_collapse'
  );
  blastParticleMethods._spawnBlastParticles.call(
    blastLow as unknown as BlastCtx,
    { x: 10, z: 10, radius: 3 },
    'building_collapse'
  );
  assert.ok(emittedLow > 0 && emittedLow < emittedFull, 'particleScale=0.25 must thin blast particle emission');

  // allowExtraShadows=false skips non-city props, ambient cars, expansion, and wave2 shadows
  let expShadowCalled = 0;
  let w2ShadowCalled = 0;
  const shadowCtx = {
    gl,
    graphics: { shadows: true },
    perfRelief: { allowExtraShadows: false },
    programs: {
      shadowDepth: { _uniforms: { uLightViewProj: 'lvp', uModel: 'm' } },
      shadowInstanced: { _uniforms: { uLightViewProj: 'lvp', uPropHeightScale: 'hs' } },
    },
    shadowFbo: { id: 'sfbo' },
    _lightViewProj: new Float32Array(16),
    _shadowCullBounds: { minX: 0, maxX: 100, minZ: 0, maxZ: 100 },
    _stats: { drawCalls: 0, triangles: 0 },
    _drawEntitiesShadowInstanced: () => false,
    _propBatches: [
      {
        type: 'treeCluster',
        castShadow: true,
        visibleCount: 4,
        parts: [{ vao: 'v', mesh: { indexCount: 12 } }],
      },
      {
        type: 'skyscraperTower',
        castShadow: true,
        visibleCount: 2,
        parts: [{ vao: 'v', mesh: { indexCount: 12 } }],
      },
    ],
    _ambientBatches: {
      hoverCar: { castShadow: true, count: 3, parts: [{ vao: 'v', mesh: { indexCount: 12 } }] },
      groundCar: { castShadow: true, count: 2, parts: [{ vao: 'v', mesh: { indexCount: 12 } }] },
    },
    expansionRenderer: {
      renderShadow: () => {
        expShadowCalled++;
      },
    },
    wave2Renderer: {
      drawShadow: () => {
        w2ShadowCalled++;
      },
    },
  };
  lightingMethods._drawShadowPass.call(
    shadowCtx as unknown as ThisParameterType<typeof lightingMethods._drawShadowPass>,
    [],
    {} as unknown as Parameters<typeof lightingMethods._drawShadowPass>[1],
    0
  );
  assert.equal(calls.drawInstanced.length, 1, 'only city building batch casts shadows when allowExtraShadows=false');
  assert.equal(calls.drawInstanced[0].instances, 2);
  assert.equal(expShadowCalled, 0);
  assert.equal(w2ShadowCalled, 0);
});

function recordQuadUploads() {
  const uploads: { offset: number; data: number[] }[] = [];
  const divisors = new Map<number, number>();
  const indices: number[] = [];
  const { gl, calls } = createMockGl({
    bufferData(target: number, data: Uint16Array | number) {
      if (target === gl.ELEMENT_ARRAY_BUFFER && typeof data !== 'number') indices.push(...data);
    },
    vertexAttribDivisor(location: number, divisor: number) {
      divisors.set(location, divisor);
    },
    bufferSubData(_target: number, offset: number, data: Float32Array, first: number, length: number) {
      uploads.push({ offset, data: Array.from(data.subarray(first, first + length)) });
    },
  });
  return { gl, calls, divisors, uploads, indices };
}

test('pre-bloom batches retain crossing quads, four independent corners and exact dirty rows', () => {
  const { gl, calls, divisors, uploads, indices } = recordQuadUploads();
  const batch = new BillboardBatch(gl, 4);
  assert.deepEqual(indices, [0, 1, 2, 0, 2, 3]);
  assert.deepEqual(
    [...divisors],
    [0, 7, 3, 4, 5, 8].map((i) => [i, 1])
  );
  const matrix = new Float32Array(16);
  matrix[0] = matrix[5] = matrix[10] = matrix[15] = 1;
  const push = (x: number, intensity: number) =>
    batch.push(
      x - 2,
      -1,
      -0.75,
      x + 2,
      -1,
      -0.25,
      x + 2,
      1,
      0.75,
      x - 2,
      1,
      0.25,
      [1, 0.25, 0.5],
      -2,
      intensity,
      0.125
    );
  const draw = (intensity: number) => {
    batch.begin(matrix);
    push(-4, 1);
    push(0, 1.5);
    push(4, 2);
    push(0.25, intensity);
    batch.draw();
  };
  draw(0.25);
  const row = [-2, -1, -0.75, 2, -1, -0.25, 1, 0.25, 0.5, -2, 1.5, 0.125, 2, 1, 0.75, -2, 1, 0.25];
  assert.deepEqual(uploads[0].data.slice(0, row.length), row);
  draw(0.25);
  assert.equal(uploads.length, 1);
  draw(0.75);
  assert.equal(uploads[1].offset, row.length * 4);
  assert.equal(uploads[1].data.length, row.length);
  assert.equal(uploads[1].data[10], 0.75);
  batch.begin(matrix);
  push(4, 1);
  batch.draw();
  assert.equal(uploads.length, 2);
  assert.deepEqual(
    calls.drawInstanced.map(({ instances }) => instances),
    [2, 2, 2]
  );
  batch.dispose();
});

test('signs keep the original corners and winding, and upload only the changed instance rows', () => {
  const { gl, calls, divisors, uploads, indices } = recordQuadUploads();
  const sign: SignageQuad = {
    cx: 2,
    cy: 3,
    cz: 4,
    rx: -0.5,
    rz: 0.5,
    nx: 0.5,
    nz: 0.5,
    hw: 2,
    hh: 3,
    uv: [0.25, 0.375, 0.5, 0.625],
    tint: [1, 0.75, 0],
    glitchAmt: 0.25,
    emissive: 1.25,
    seed: 0.125,
    animMode: 2,
    atlas: 'wayfinding',
  };
  const batch = new SignageBatch(gl, 4);
  assert.deepEqual(indices, [0, 3, 2, 0, 2, 1]);
  assert.deepEqual(
    [...divisors],
    [0, 1, 3, 4, 5, 6].map((i) => [i, 1])
  );
  const signs = [sign, { ...sign, cx: 4 }, { ...sign, cx: 6 }];
  const draw = () => batch.draw(batch.pack(signs));
  draw();
  const row = [3, 6, 3, 0.5, 0, 0.5, 1, 0.75, 0, 210.25, 1.25, 0.125, 1, 0, 5, ...sign.uv];
  assert.deepEqual(uploads[0].data.slice(0, row.length), row);
  draw();
  assert.equal(uploads.length, 1);
  signs[1].dead = true;
  draw();
  assert.equal(uploads[1].offset, row.length * 4);
  assert.equal(uploads[1].data.length, row.length);
  assert.equal(uploads[1].data[9], 230.25);
  const last = signs.pop()!;
  draw();
  signs.push(last);
  draw();
  assert.equal(uploads.length, 2);
  assert.deepEqual(
    calls.drawInstanced.map(({ instances }) => instances),
    [3, 3, 3, 2, 3]
  );
  batch.dispose();
});

test('FX clipping keeps crossing and edge quads in blend order and preserves marker budgets', () => {
  const quads = new FxQuads();
  const matrix = new Float32Array(16);
  matrix[0] = matrix[5] = matrix[10] = matrix[15] = 1;
  const emit = (minX: number, maxX: number, z: number, mode: number) => {
    quads.emit(minX, -2, z, maxX, -2, z, maxX, 2, z, minX, 2, z, 0, 0, 1, 1, 0.5, mode);
  };
  quads.begin(matrix);
  emit(2, 3, 0, 1);
  emit(-2, 2, 0, 2);
  emit(-3, -2, 0, 3);
  emit(-2, -1.001, 0, 4);
  emit(0, 2, 3, 5);
  emit(0, 2, -3, 6);
  emit(0, 2, 0, 7);
  assert.equal(quads.vertCount, 28);
  assert.equal(quads.count, 3);
  assert.deepEqual(
    [0, 1, 2].map((i) => quads.data[i * FX_QUAD_FLOATS + 17]),
    [2, 4, 7]
  );
  const { gl } = createMockGl();
  const stats = { drawCalls: 0, triangles: 0, fxVertices: 0 };
  new FxQuadBatch(gl).draw(quads, stats);
  assert.deepEqual(stats, { drawCalls: 1, triangles: 6, fxVertices: 12 });

  matrix[12] = -3;
  quads.begin(matrix);
  emit(2, 3, 0, 1);
  assert.equal(quads.vertCount, 4);
  assert.equal(quads.count, 1);
  quads.begin(null);
  emit(0, 2, 3, 5);
  assert.equal(quads.count, 1);
});

test('FX uploads reuse only the contiguous prefix resident in this batch on the previous draw', () => {
  const uploads: number[][] = [];
  const { gl, calls } = createMockGl({
    bufferSubData(_target: number, offset: number, _data: Float32Array, first: number, length: number) {
      uploads.push([offset, first, length]);
    },
  });
  const batch = new FxQuadBatch(gl);
  const quads = new FxQuads();
  const row = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0, 1, 8] as const;
  const reuse = () => {
    quads.begin();
    assert.equal(quads.retain(0, [1, 0, 0]), true);
  };
  const stride = FX_QUAD_FLOATS;
  quads.begin();
  quads.emit(...row);
  batch.draw(quads);
  assert.deepEqual(uploads.pop(), [0, 0, stride]);
  reuse();
  batch.draw(quads);
  assert.equal(uploads.length, 0);
  reuse();
  quads.emit(...row);
  batch.draw(quads);
  assert.deepEqual(uploads.pop(), [4 * stride, stride, stride]);
  reuse();
  reuse();
  batch.draw(quads);
  assert.deepEqual(uploads.pop(), [0, 0, stride]);
  reuse();
  for (let i = 0; i < 256; i++) quads.emit(...row);
  batch.draw(quads);
  assert.deepEqual(uploads.pop(), [0, 0, 257 * stride]);
  const other = new FxQuads();
  other.begin();
  other.emit(...row);
  batch.draw(other);
  reuse();
  batch.draw(quads);
  assert.deepEqual(uploads, [
    [0, 0, stride],
    [0, 0, stride],
  ]);
  assert.equal(calls.drawInstanced.length, 7);
});

test('FX quad growth, draw order and live instance ranges preserve corner and material data', () => {
  const uploads: Float32Array[] = [];
  const divisors: number[] = [];
  const released = new Set<object>();
  const { gl, calls } = createMockGl({
    vertexAttribDivisor(index: number, divisor: number) {
      divisors[index - 1] = divisor;
    },
    bufferSubData(_target: number, _offset: number, data: Float32Array, first: number, length: number) {
      uploads.push(data.slice(first, first + length));
    },
    deleteBuffer: (buffer: object) => released.add(buffer),
    deleteVertexArray: (vao: object) => released.add(vao),
  });
  const batch = new FxQuadBatch(gl);
  const quads = new FxQuads();
  const stats = { drawCalls: 0, triangles: 0, fxVertices: 0 };
  batch.draw(quads, stats);
  assert.equal(uploads.length, 0);
  assert.deepEqual(divisors, [1, 1, 1, 1, 1, 1, 1]);
  const first = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0.25, 0.5, 1, 2, 0.75, 14] as const;
  quads.emit(...first, 1, 0.5, 0.75);
  for (let i = 1; i <= 512; i++) quads.emit(i, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 0, 1, 1, 0.5, 2);
  batch.draw(quads, stats);
  assert.equal(uploads[0].length, 513 * FX_QUAD_FLOATS);
  assert.deepEqual(Array.from(uploads[0].slice(0, FX_QUAD_FLOATS)), [...first, 1, 0.5, 0.75]);
  assert.equal(uploads[0][512 * FX_QUAD_FLOATS], 512);
  assert.deepEqual(stats, { drawCalls: 1, triangles: 1026, fxVertices: 2052 });
  quads.count = 0;
  quads.emit(...first);
  batch.draw(quads, stats);
  assert.deepEqual(Array.from(uploads[1]), [...first, 0, 1, 0]);
  assert.deepEqual(
    calls.drawInstanced.map(({ count, instances, type }) => [count, instances, type]),
    [
      [6, 513, gl.UNSIGNED_SHORT],
      [6, 1, gl.UNSIGNED_SHORT],
    ]
  );
  quads.begin();
  quads.emit(...first, undefined, 0, -0);
  assert.deepEqual(Array.from(quads.data.subarray(0, FX_QUAD_FLOATS)), [...first, 0, 0, -0]);
  batch.dispose();
  assert.equal(released.size, 4);
});

test('Item 5: introWarmUp draws PSOs cleanly & iconBaker renders a single atlas with 1 readPixels + WeakMap cache', () => {
  const { gl, calls } = createMockGl();
  let vao: WebGLVertexArrayObject | null = null;
  const strides = new Map<WebGLVertexArrayObject | null, number>();
  const indices = new Map<WebGLVertexArrayObject | null, WebGLBuffer | null>();
  const draws: Array<[number | undefined, boolean, boolean, WebGLBuffer | null | undefined]> = [];
  let color = false;
  let depth = false;
  gl.bindVertexArray = (v) => {
    vao = v;
  };
  gl.bindBuffer = (target, buffer) => {
    if (target === gl.ELEMENT_ARRAY_BUFFER) indices.set(vao, buffer);
  };
  gl.vertexAttribPointer = (location, _size, _type, _normalize, stride) => {
    if (location === 5) strides.set(vao, stride);
  };
  gl.colorMask = (r, g, b, a) => {
    color = r && g && b && a;
  };
  gl.depthMask = (enabled) => {
    depth = enabled;
  };
  const draw = gl.drawElementsInstanced;
  gl.drawElementsInstanced = (...args) => {
    draws.push([strides.get(vao), color, depth, indices.get(vao)]);
    draw(...args);
  };
  const progs = {
    shadowDepth: { _uniforms: { uLightViewProj: 'lvp', uModel: 'm' } },
    shadowInstanced: { _uniforms: { uLightViewProj: 'lvp' } },
    shadowMatrixInstanced: { _uniforms: { uLightViewProj: 'lvp' } },
    crystalInstanced: { _uniforms: {} },
    unitOutlineInstanced: {
      _uniforms: {
        uNormalDepthIdTex: 'n',
        uResolution: 'r',
        uOutlineAlpha: 'a',
        uOutlineRadiusNdc: 'ndc',
      },
    },
    fxOverlay: { _uniforms: { uResolution: 'r', uDepthTex: 'd' } },
    wave2Fx: { _uniforms: { uResolution: 'r', uDepthTex: 'd', uFogTex: 'f', uSkipDepthTest: 's' } },
    wave2HexDome: { _uniforms: { uResolution: 'r', uDepthTex: 'd', uSkipDepthTest: 's' } },
    composite: { _uniforms: {} },
    iconStudio: {
      _uniforms: {
        uViewProj: 'vp',
        uCamPos: 'cp',
        uModel: 'm',
        uNormalMat: 'nm',
        uFactionPrimary: 'fp',
        uFactionSecondary: 'fs',
        uFactionAccent: 'fa',
      },
    },
  };
  const fakeRenderer = {
    gl,
    fxBatch: new FxQuadBatch(gl),
    width: 1280,
    height: 720,
    hdrActive: false,
    hdrColorSpace: 'srgb',
    _contextLost: false,
    _shadersReady: true,
    programs: progs,
    shadowFbo: { id: 'sfbo' },
    gbuffer: { fbo: { id: 'gbfbo' }, width: 1280, height: 720, rt1: { id: 'rt1' } },
    fogTex: { id: 'fog' },
    _lightViewProj: new Float32Array(16),
    _updateMapDataTextures: () => {},
    _updateGroundLayers: () => {},
    _frameRenderSeq: 7,
    _commonTexturesBoundSeq: 0,
    shadowDepthTex: { id: 'depth' },
    procTex: { hatchTex: { id: 'hatch' }, panelInkTex: { id: 'ink' } },
    _bindCommonLightingUniforms: lightingMethods._bindCommonLightingUniforms,
    _syncCommonLightingUbo: () => true,
    render() {
      assert.equal(draws.length, 0, 'the scene goes first');
      this._commonTexturesBoundSeq = ++this._frameRenderSeq;
    },
  };

  const quadIndices = Array.from(indices.values()).find(Boolean);
  assert.ok(quadIndices);
  warmUpMatchRenderer(
    fakeRenderer as unknown as Parameters<typeof warmUpMatchRenderer>[0],
    {} as unknown as Parameters<typeof warmUpMatchRenderer>[1],
    { viewProj: new Float32Array(16), view: new Float32Array(16), eye: new Float32Array(3) } as unknown as Parameters<
      typeof warmUpMatchRenderer
    >[2]
  );
  assert.equal(fakeRenderer._frameRenderSeq, 8);
  assert.deepEqual(calls.boundTextures.slice(0, 4), [
    fakeRenderer.shadowDepthTex,
    fakeRenderer.procTex.hatchTex,
    fakeRenderer.fogTex,
    fakeRenderer.procTex.panelInkTex,
  ]);
  assert.equal(calls.drawInstanced.length, 7);
  const outline = calls.drawInstanced[4];
  assert.deepEqual([outline.count, outline.type, outline.instances], [3, gl.UNSIGNED_SHORT, 8]);
  assert.equal(calls.drawElements.length, 2);
  // Props, compact and shared transforms, crystals, outlines, then the two FX passes.
  assert.deepEqual(
    draws.map(([stride]) => stride),
    [32, 48, 144, 32, 144, 84, 84]
  );
  assert.ok(draws.every(([, write]) => write));
  assert.deepEqual(
    draws.map(([, , write]) => write),
    [true, true, true, true, false, false, false]
  );
  assert.equal(depth, true);
  const zeroIndices = draws[0][3];
  assert.ok(zeroIndices && zeroIndices !== quadIndices);
  assert.ok(draws.every(([, , , buffer]) => buffer === zeroIndices));
  fakeRenderer.fxBatch.drawInstances(1);
  assert.equal(draws.at(-1)?.[3], quadIndices);
  fakeRenderer.fxBatch.dispose();

  // Single-atlas iconBaker test with lightweight document stub
  const prevDoc = globalThis.document;
  try {
    const fakeCtx2d = {
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: () => {},
      createRadialGradient: () => ({ addColorStop: () => {} }),
      clearRect: () => {},
      fillRect: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      stroke: () => {},
      arc: () => {},
      fill: () => {},
      drawImage: () => {},
    };
    globalThis.document = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => fakeCtx2d,
        toDataURL: () => 'data:image/png;base64,AA==',
      }),
    } as unknown as Document;

    const sharedModelLib = { stub: true };
    const dummyModel = {
      parts: [{ vao: { id: 'pv' }, indexCount: 6 }],
      bounds: { minX: -1, maxX: 1, minY: 0, maxY: 2, minZ: -1, maxZ: 1 },
    };
    const createBakerCtx = () => ({
      gl,
      programs: progs,
      modelLibrary: sharedModelLib,
      _iconCache: {},
      _iconProgram: null,
      _iconFbo: null,
      _iconColorTex: null,
      _iconDepthRb: null,
      _iconCanvas: null,
      _iconPixels: null,
      _getBuildingModel: () => dummyModel,
      _getUnitModel: () => dummyModel,
      _shouldSkipPart: () => false,
      _computePartMatrix: (out: Float32Array) => {
        out.fill(0);
        out[0] = 1;
        out[5] = 1;
        out[10] = 1;
        out[15] = 1;
      },
      _computeNormalMat3: () => new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]),
    });

    calls.texImage2D.length = 0;
    calls.readPixels.length = 0;
    calls.scissor.length = 0;
    type BakerCtx = ThisParameterType<typeof iconBakerMethods.bakeFactionIcons>;
    const baker1 = createBakerCtx();
    const icons1 = iconBakerMethods.bakeFactionIcons.call(baker1 as unknown as BakerCtx, 'ironbloom');
    const totalExpected = Object.keys(BUILDINGS).length + Object.keys(UNITS).length;
    const expectedAtlasH = Math.max(5, Math.ceil(totalExpected / 6)) * 192;
    assert.equal(Object.keys(icons1).length, totalExpected);
    assert.equal(calls.texImage2D[0].w, 1152);
    assert.equal(calls.texImage2D[0].h, expectedAtlasH);
    assert.equal(calls.readPixels.length, 1, 'atlas icon baker must issue exactly 1 readPixels stall');
    assert.equal(calls.readPixels[0].w, 1152);
    assert.equal(calls.readPixels[0].h, expectedAtlasH);
    assert.equal(calls.scissor.length, totalExpected + 1, 'viewport/scissor isolates each cell + restore');

    // Second RendererContext reusing the same modelLibrary hits module-level WeakMap cache (0 readPixels)
    calls.readPixels.length = 0;
    const baker2 = createBakerCtx();
    const icons2 = iconBakerMethods.bakeFactionIcons.call(baker2 as unknown as BakerCtx, 'ironbloom');
    assert.equal(icons2, icons1);
    assert.equal(calls.readPixels.length, 0);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Item 6: UV tuple caches, pooled searchlights, UBO filtering, light cull, texture seq dedup, groundLayers early-out & post-GBuffer UBOs', () => {
  // 1. Precomputed UV tuple identities
  assert.strictEqual(getAtlasSlotUv(3), getAtlasSlotUv(3));
  assert.strictEqual(getWayfindingSlotUv(2), getWayfindingSlotUv(2));

  // 2. Pooled SearchlightController beams & poolLights
  const sl = new SearchlightController();
  const props = [{ type: 'highMastLamp', x: 10, z: 10, yaw: 0, colorStyle: 0 }];
  const stepInput = {
    dt: 0.016,
    props,
    units: [],
    bounds: { minX: 0, maxX: 40, minZ: 0, maxZ: 40 },
    isExplored: () => true,
    isVisible: () => true,
    canTrack: () => false,
    sampleHeight: () => 0,
  };
  sl.step(stepInput);
  const firstBeam = sl.beams[0];
  sl.step(stepInput);
  assert.strictEqual(sl.beams[0], firstBeam, 'SearchlightController must reuse pooled beam objects');

  // 3. getUniformLocations excludes UBO members & setStaticSampler sets once
  const uboTestGl = {
    ACTIVE_UNIFORMS: 0x8b86,
    UNIFORM_BLOCK_INDEX: 0x8a3a,
    getProgramParameter: () => 3,
    getActiveUniforms: () => [-1, 0, -1],
    getActiveUniform: (_p: unknown, i: number) =>
      [
        { name: 'uResolution', size: 1 },
        { name: 'uViewProj', size: 1 },
        { name: 'uDepthTex', size: 1 },
      ][i],
    getUniformLocation: (_p: unknown, n: string) => `loc:${n}`,
  };
  const prog = {} as unknown as WebGLProgram;
  const locs = getUniformLocations(uboTestGl as unknown as WebGL2RenderingContext, prog);
  assert.equal(locs.uResolution, 'loc:uResolution');
  assert.equal(locs.uDepthTex, 'loc:uDepthTex');
  assert.equal('uViewProj' in locs, false, 'UBO block member must be filtered out');

  let setCalls = 0;
  const sampGl = {
    uniform1i: () => {
      setCalls++;
    },
  } as unknown as WebGL2RenderingContext;
  setStaticSampler(sampGl, prog, 'uDepthTex', locs.uDepthTex, 0);
  setStaticSampler(sampGl, prog, 'uDepthTex', locs.uDepthTex, 0);
  assert.equal(setCalls, 1, 'setStaticSampler must skip duplicate uniform1i calls');

  // 4. Off-screen point light culling & per-pass texture dedup
  const { gl, calls } = createMockGl();
  const lightCtx = {
    gl,
    ignoreFog: true,
    mapWorldSize: 384,
    sunDir: new Float32Array([0.5, 0.7, 0.4]),
    sunColor: new Float32Array([1, 1, 1]),
    skyAmbient: new Float32Array([0.2, 0.2, 0.3]),
    shadowTint: new Float32Array([0.1, 0.1, 0.2]),
    inkColor: new Float32Array([0, 0, 0]),
    fogExploredTint: new Float32Array([0.1, 0.1, 0.1]),
    hazeColor: new Float32Array([0.1, 0.1, 0.2]),
    hdrActive: false,
    hdrColorSpace: 'srgb',
    _envUniforms: { snow: 0, wetness: 0, night: 0, lightning: 0, disasterReentry: 0, ionStorm: 0 },
    _pointLightPosRad: new Float32Array(24 * 4),
    _pointLightColor: new Float32Array(24 * 4),
    _pointLightCount: 0,
    _pointLightPool: [],
    _activeDynamicLights: [],
    _ambientCullBounds: { minX: 0, maxX: 40, minZ: 0, maxZ: 40 },
    _cursorLight: null,
    _searchlights: null,
    _staticPropLightsRef: null,
    _staticPropLights: [],
    _frameRenderSeq: 5,
    _commonTexturesBoundSeq: -1,
    _commonLightingUbo: null,
    _introPowerWave: null,
    _introWavePath: null,
    shadowDepthTex: 'sh',
    procTex: { hatchTex: 'ht', panelInkTex: 'pi' },
    fogTex: 'fg',
    cityGlowTex: 'cg',
    graphics: { shadows: false },
    _isWorldVisible: () => true,
    sampleTerrainHeight: () => 0,
    _syncCommonLightingUbo: () => true,
  };
  lightingMethods._gatherPointLights.call(
    lightCtx as unknown as ThisParameterType<typeof lightingMethods._gatherPointLights>,
    {
      lights: [
        { x: 15, z: 15, radius: 8, intensity: 1.5 },
        { x: 180, z: 180, radius: 8, intensity: 1.5 },
      ],
      effects: [
        { kind: 'explosion', x: 22, z: 22, radius: 8, life: 0.5, maxLife: 1 },
        { kind: 'explosion', x: 220, z: 220, radius: 8, life: 0.5, maxLife: 1 },
      ],
    } as unknown as Parameters<typeof lightingMethods._gatherPointLights>[0],
    { targetX: 20, targetZ: 20, eye: new Float32Array([20, 40, 50]) } as unknown as Parameters<
      typeof lightingMethods._gatherPointLights
    >[1]
  );
  assert.equal(lightCtx._pointLightCount, 2, 'only lights intersecting _ambientCullBounds should enter G-Buffer');

  const fakeProgA = {
    _hasCommonLightingUbo: true,
    _uniforms: {
      uShadowMap: 's0',
      uHatchTex: 's1',
      uFogTex: 's2',
      uPanelInkTex: 's3',
      uCityGlowTex: 's10',
    },
  } as unknown as Parameters<typeof lightingMethods._bindCommonLightingUniforms>[0];
  const fakeProgB = {
    _hasCommonLightingUbo: true,
    _uniforms: {
      uShadowMap: 'b0',
      uHatchTex: 'b1',
      uFogTex: 'b2',
      uPanelInkTex: 'b3',
      uCityGlowTex: 'b10',
    },
  } as unknown as Parameters<typeof lightingMethods._bindCommonLightingUniforms>[0];
  type BindLightingCtx = ThisParameterType<typeof lightingMethods._bindCommonLightingUniforms>;
  type BindLightingCam = Parameters<typeof lightingMethods._bindCommonLightingUniforms>[1];
  lightingMethods._bindCommonLightingUniforms.call(
    lightCtx as unknown as BindLightingCtx,
    fakeProgA,
    { viewProj: new Float32Array(16), view: new Float32Array(16) } as unknown as BindLightingCam,
    0
  );
  const firstBindCount = calls.boundTextures.length;
  lightingMethods._bindCommonLightingUniforms.call(
    lightCtx as unknown as BindLightingCtx,
    fakeProgB,
    { viewProj: new Float32Array(16), view: new Float32Array(16) } as unknown as BindLightingCam,
    0
  );
  assert.equal(firstBindCount, 5);
  assert.equal(
    calls.boundTextures.length,
    5,
    'second program in same _frameRenderSeq skips redundant activeTexture/bindTexture'
  );
  assert.equal(calls.uniform1i.length, 10, 'second program still binds its own sampler slots on first use');

  // 5. groundLayers version early-outs
  const gState = createGroundLayersState(16);
  gState.coverDecals.push(makeCoverDecalEntry(8, 8, 1, 1));
  const fogMock = { version: 3, isWorldExplored: () => false, isWorldVisible: () => false };
  const gSim = {
    tick: 10,
    fog: fogMock,
    terrainVersion: 1,
    buildings: [],
    mutators: { sceneRules: true },
  };
  syncGroundDecalFogAndRules(gState, gSim as unknown as Parameters<typeof syncGroundDecalFogAndRules>[1], false);
  gState.coverDecals.push(makeCoverDecalEntry(12, 12, 2, 2));
  const dec2 = syncGroundDecalFogAndRules(
    gState,
    gSim as unknown as Parameters<typeof syncGroundDecalFogAndRules>[1],
    false
  );
  assert.equal(dec2.updated, false, 'unchanged fog version must early-out cover decal sync');

  const hfChanged = syncGroundHeightFieldBuildings(
    gState,
    gSim as unknown as Parameters<typeof syncGroundHeightFieldBuildings>[1],
    null,
    null,
    { ignoreFog: false }
  );
  assert.equal(hfChanged, true);
  // Push a dummy entry only into sim.buildings without bumping tick or length check — wait, same tick & bldgLen=0 stays skipped
  gSim.terrainVersion = 1;
  assert.equal(
    syncGroundHeightFieldBuildings(
      gState,
      gSim as unknown as Parameters<typeof syncGroundHeightFieldBuildings>[1],
      null,
      null,
      { ignoreFog: false }
    ),
    false
  );

  // 6. All post-G-Buffer shaders declare CommonLighting UBO block
  for (const [name, src] of [
    ['RT_GI_FS', RT_GI_FS],
    ['COMPOSITE_FS', COMPOSITE_FS],
    ['FX_OVERLAY_VS', FX_OVERLAY_VS],
    ['FX_OVERLAY_FS', FX_OVERLAY_FS],
    ['UNIT_OUTLINE_VS', UNIT_OUTLINE_VS],
    ['UNIT_OUTLINE_FS', UNIT_OUTLINE_FS],
    ['WAVE2_HEX_DOME_VS', WAVE2_HEX_DOME_VS],
    ['WAVE2_HEX_DOME_FS', WAVE2_HEX_DOME_FS],
    ['WAVE2_FX_FS', WAVE2_FX_FS],
  ]) {
    assert.match(
      src,
      /layout\s*\(\s*std140\s*\)\s*uniform\s+CommonLighting/,
      `${name} must declare CommonLighting UBO`
    );
  }
});
