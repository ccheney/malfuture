import {
  MODEL_STRIDE,
  type BakedGeometry,
  type ModelIndices,
  bindModelLayout,
  modelBuffer,
  markModelBuffer,
} from './modelVertex.js';
/**
 * WebGL2 context bootstrap, shader compilation (sync & KHR_parallel_shader_compile async),
 * per-context ShaderRegistry deduplication, HDR/wide-gamut drawing buffer configuration,
 * 14-float VAO layout, dynamic batch buffers, texture & framebuffer helpers.
 * Zero external dependencies.
 */

import { bindMeshEdges, deleteMeshEdges, reserveMeshEdges } from './meshEdges.js';
import { fillLater, StoredMesh } from './meshStore.js';

export const VERTEX_STRIDE_FLOATS = 14;
export const VERTEX_STRIDE_BYTES = VERTEX_STRIDE_FLOATS * 4;
export const COMMON_LIGHTING_UBO_BINDING = 0;
export const COMMON_LIGHTING_UBO_FLOATS = 280;

export interface KHRParallelShaderCompile {
  readonly COMPLETION_STATUS_KHR: number;
}

export interface EXTTextureFilterAnisotropic {
  readonly TEXTURE_MAX_ANISOTROPY_EXT: number;
  readonly MAX_TEXTURE_MAX_ANISOTROPY_EXT: number;
}

export type HdrStorageFormat = 'RGBA16F' | 'RGBA8';

export interface GLCaps {
  colorBufferFloat: boolean;
  floatLinear: boolean;
  parallelShaderCompile: boolean;
  anisotropicFiltering: boolean;
  maxAnisotropy: number;
  drawingBufferStorage: boolean;
  maxColorAttachments: number;
  maxTextureSize: number;
  hdrActive: boolean;
  colorSpace: string;
  storageFormat: HdrStorageFormat;
}

export interface DisplayColorCaps {
  hdrDisplay: boolean;
  p3Gamut: boolean;
}

export interface HdrBufferConfig {
  hdrActive: boolean;
  colorSpace: string;
  storageFormat: HdrStorageFormat;
}

export interface HdrDrawingBufferOptions {
  hdrEnabled?: boolean;
  caps?: DisplayColorCaps;
  wideGamutSdr?: boolean;
}

export interface CompileSpecItem {
  key: string;
  vs: string;
  fs: string;
}

export type CompileSpecsInput =
  | readonly CompileSpecItem[]
  | Record<string, { vs: string; fs: string } | readonly [string, string]>;

export interface CompileProgressInfo {
  completed: number;
  total: number;
  ratio: number;
  key: string | null;
}

export interface CompileProgramsAsyncOptions {
  onProgress?: (info: CompileProgressInfo) => void;
  registry?: ShaderRegistry;
  fallbackBatchSize?: number;
  signal?: AbortSignal;
}

export interface CpuMeshInput {
  baked?: BakedGeometry;
  vertices: Float32Array | ArrayLike<number>;
  indices: Uint32Array | ArrayLike<number>;
}

export interface GpuMesh {
  lodCount?: number;
  vao: WebGLVertexArrayObject | null;
  vbo: WebGLBuffer | null;
  ebo: WebGLBuffer | null;
  indexCount: number;
  vertexCount: number;
  indexType: number;
  vertices?: Float32Array;
  indices?: ModelIndices;
  bounds?: BakedGeometry['bounds'];
  /** Holds the geometry of a library mesh, in place of `vertices` and `indices`. */
  stored?: StoredMesh;
}

export interface DestroyableGpuMesh {
  vao?: WebGLVertexArrayObject | null;
  vbo?: WebGLBuffer | null;
  ebo?: WebGLBuffer | null;
}

export interface DynamicBufferState {
  vao: WebGLVertexArrayObject | null;
  vbo: WebGLBuffer | null;
  ebo: WebGLBuffer | null;
  indexCount: number;
  indexType: number;
  readonly maxVertices: number;
  readonly maxIndices: number;
  update(vertices: Float32Array, vertexCount: number, indices: Uint32Array, indexCount: number): void;
  dispose(): void;
}

export interface FullscreenQuad {
  vao: WebGLVertexArrayObject | null;
  vbo: WebGLBuffer | null;
  vertexCount: number;
  dispose(): void;
}

export interface Texture2DOptions {
  minFilter?: number;
  magFilter?: number;
  wrapS?: number;
  wrapT?: number;
  compareMode?: number | null;
  maxLevel?: number | null;
  anisotropy?: number | null;
  generateMipmap?: boolean;
}

export interface FramebufferOptions {
  colorAttachments?: ReadonlyArray<WebGLTexture | null | undefined>;
  depthAttachment?: WebGLTexture | null;
  depthRenderbuffer?: WebGLRenderbuffer | null;
}

interface ShaderRegistryEntry {
  program: WebGLProgram;
  refCount: number;
  vsSrc: string;
  fsSrc: string;
}

interface PendingCompileItem {
  vsSrc: string;
  fsSrc: string;
  keys: string[];
  vsShader: WebGLShader | null;
  fsShader: WebGLShader | null;
  program: WebGLProgram | null;
}

declare global {
  interface WebGL2RenderingContextBase {
    _caps?: GLCaps;
    _parallelShaderExt?: KHRParallelShaderCompile | null;
    _anisoExt?: EXTTextureFilterAnisotropic | null;
  }
  interface WebGLProgram {
    _uniforms?: Record<string, WebGLUniformLocation | null>;
    _hasCommonLightingUbo?: boolean;
    _commonSamplersBound?: boolean;
    _boundSamplers?: Record<string, number>;
  }
}

const CONTEXT_REGISTRIES = new WeakMap<WebGL2RenderingContext, ShaderRegistry>();

/**
 * Probe display HDR and Display-P3 wide-gamut support via CSS media queries.
 * Safe in headless/Node contexts where `window.matchMedia` is absent.
 */
export function detectDisplayColorCaps(): DisplayColorCaps {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return { hdrDisplay: false, p3Gamut: false };
  }
  let hdrDisplay = false;
  let p3Gamut = false;
  try {
    hdrDisplay = Boolean(window.matchMedia('(dynamic-range: high)').matches);
  } catch {
    hdrDisplay = false;
  }
  try {
    p3Gamut = Boolean(window.matchMedia('(color-gamut: p3)').matches);
  } catch {
    p3Gamut = false;
  }
  return { hdrDisplay, p3Gamut };
}

/**
 * Subscribe to live display color capability changes (e.g., dragging window between HDR and SDR monitors).
 */
export function watchDisplayColorCaps(onChange: (caps: DisplayColorCaps) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function' || typeof onChange !== 'function') {
    return () => {};
  }
  const queries: Array<{ mql: MediaQueryList; modern: boolean }> = [];
  const handler = (): void => {
    onChange(detectDisplayColorCaps());
  };
  for (const expr of ['(dynamic-range: high)', '(color-gamut: p3)']) {
    try {
      const mql = window.matchMedia(expr);
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', handler);
        queries.push({ mql, modern: true });
      } else if (typeof mql.addListener === 'function') {
        mql.addListener(handler);
        queries.push({ mql, modern: false });
      }
    } catch {
      // Ignore unsupported media queries
    }
  }
  return () => {
    for (const entry of queries) {
      try {
        if (entry.modern) entry.mql.removeEventListener('change', handler);
        else entry.mql.removeListener(handler);
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}

/**
 * Configure WebGL2 drawing buffer storage and color space for HDR (`RGBA16F` + `'display-p3-linear'`)
 * or SDR (`RGBA8` + `'srgb'`/`'display-p3'`) cleanly on init, resize, or monitor change.
 */
export function configureHdrDrawingBuffer(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  options: HdrDrawingBufferOptions = {}
): HdrBufferConfig {
  const hdrEnabled = options.hdrEnabled !== false;
  const caps = options.caps || detectDisplayColorCaps();
  const wideGamutSdr = Boolean(options.wideGamutSdr);
  void wideGamutSdr;
  const w = Math.max(1, Math.floor(width || gl?.drawingBufferWidth || 1));
  const h = Math.max(1, Math.floor(height || gl?.drawingBufferHeight || 1));

  const hasAlpha = gl?.getContextAttributes?.()?.alpha !== false;
  const hasStorageFn = Boolean(gl && hasAlpha && typeof gl.drawingBufferStorage === 'function');
  const hasFloatColor = Boolean(gl?._caps?.colorBufferFloat);
  const canHdr = Boolean(hdrEnabled && caps.hdrDisplay && hasStorageFn && hasFloatColor);

  let hdrActive = false;
  let storageFormat: HdrStorageFormat = 'RGBA8';
  let colorSpace = 'srgb';

  if (canHdr) {
    let appliedLinearColorSpace = false;
    if ('drawingBufferColorSpace' in gl) {
      for (const candidate of ['display-p3-linear', 'srgb-linear']) {
        try {
          gl.drawingBufferColorSpace = candidate;
          if (gl.drawingBufferColorSpace === candidate) {
            colorSpace = candidate;
            appliedLinearColorSpace = true;
            break;
          }
        } catch {
          // Try next linear color space candidate
        }
      }
    }
    if (appliedLinearColorSpace) {
      try {
        gl.drawingBufferStorage?.(gl.RGBA16F, w, h);
        hdrActive = true;
        storageFormat = 'RGBA16F';
      } catch {
        hdrActive = false;
        storageFormat = 'RGBA8';
      }
    }
  }

  if (!hdrActive) {
    if (hasStorageFn) {
      try {
        gl.drawingBufferStorage?.(gl.RGBA8, w, h);
      } catch {
        // Ignore if browser rejects RGBA8 drawingBufferStorage call
      }
    }
    if (gl && 'drawingBufferColorSpace' in gl) {
      // SDR shader passes emit sRGB-encoded values without gamut conversion; keep SDR in 'srgb'
      // so Display-P3 monitors do not over-saturate raw sRGB output.
      const targetSdrSpace = 'srgb';
      try {
        gl.drawingBufferColorSpace = targetSdrSpace;
        colorSpace = gl.drawingBufferColorSpace || 'srgb';
      } catch {
        try {
          gl.drawingBufferColorSpace = 'srgb';
          colorSpace = gl.drawingBufferColorSpace || 'srgb';
        } catch {
          colorSpace = 'srgb';
        }
      }
    }
  }

  if (gl?._caps) {
    gl._caps.hdrActive = hdrActive;
    gl._caps.colorSpace = colorSpace;
    gl._caps.storageFormat = storageFormat;
  }

  return { hdrActive, colorSpace, storageFormat };
}

/**
 * Probe and attach WebGL2 extension capabilities onto the given context.
 * Safe to call both at context creation and after `webglcontextrestored`.
 */
export function refreshGLCaps(gl: WebGL2RenderingContext): GLCaps {
  const extColorBufferFloat = gl.getExtension('EXT_color_buffer_float');
  const extFloatLinear = gl.getExtension('OES_texture_float_linear');
  const extParallelCompile = gl.getExtension('KHR_parallel_shader_compile') as KHRParallelShaderCompile | null;
  const extAniso = (gl.getExtension('EXT_texture_filter_anisotropic') ||
    gl.getExtension('MOZ_EXT_texture_filter_anisotropic') ||
    gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic') ||
    null) as EXTTextureFilterAnisotropic | null;
  const maxAnisotropy = extAniso
    ? Math.max(1, Number(gl.getParameter(extAniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) || 1)
    : 1;

  const prevCaps = gl._caps;
  const caps: GLCaps = {
    colorBufferFloat: Boolean(extColorBufferFloat),
    floatLinear: Boolean(extFloatLinear),
    parallelShaderCompile: Boolean(extParallelCompile),
    anisotropicFiltering: Boolean(extAniso),
    maxAnisotropy,
    drawingBufferStorage: typeof gl.drawingBufferStorage === 'function',
    maxColorAttachments: Number(gl.getParameter(gl.MAX_COLOR_ATTACHMENTS)) || 0,
    maxTextureSize: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0,
    hdrActive: prevCaps?.hdrActive ?? false,
    colorSpace: prevCaps?.colorSpace ?? 'srgb',
    storageFormat: prevCaps?.storageFormat ?? 'RGBA8',
  };
  gl._caps = caps;
  gl._parallelShaderExt = extParallelCompile || null;
  gl._anisoExt = extAniso;
  return caps;
}

/**
 * Initialize a WebGL2 context on the given canvas and probe float color buffer support.
 * Attaches capability flags directly onto the returned WebGL2RenderingContext.
 */
export function createGL(canvas: HTMLCanvasElement, options: WebGLContextAttributes = {}): WebGL2RenderingContext {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: true,
    depth: true,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
    ...options,
  });

  if (!gl) {
    throw new Error('WebGL2 is required for MALFUTURE but is unavailable on this device.');
  }

  refreshGLCaps(gl);

  return gl;
}

function formatShaderError(typeName: string, info: string, source: string): string {
  const numbered = source
    .split('\n')
    .map((line, i) => `${String(i + 1).padStart(3, ' ')}: ${line}`)
    .join('\n');
  return `${typeName} SHADER COMPILE ERROR:\n${info}\n\n${numbered}`;
}

/**
 * Compile a single GLSL ES 3.00 shader with formatted error diagnostics.
 */
export function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error('Failed to allocate WebGLShader');
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    const kind = type === gl.VERTEX_SHADER ? 'VERTEX' : 'FRAGMENT';
    throw new Error(formatShaderError(kind, info, source));
  }
  return shader;
}

/**
 * Compile and link a WebGL2 shader program from vertex and fragment GLSL ES 3.00 sources.
 * Attaches `program._uniforms` map for fast cached uniform lookups.
 */
export function compileProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('Failed to allocate WebGLProgram');
  }

  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);

  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) || 'Unknown program link error';
    gl.deleteProgram(program);
    throw new Error(`PROGRAM LINK ERROR:\n${info}`);
  }

  program._uniforms = getUniformLocations(gl, program);
  bindCommonLightingBlock(gl, program);
  return program;
}

/**
 * Per-WebGL2-context shader program cache deduplicating shared programs (e.g., shadowDepth, meshCel, fxOverlay).
 */
export class ShaderRegistry {
  gl: WebGL2RenderingContext;
  private _bySource: Map<string, Map<string, ShaderRegistryEntry>>;
  private _byProgram: Map<WebGLProgram, { vsSrc: string; fsSrc: string; entry: ShaderRegistryEntry }>;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this._bySource = new Map();
    this._byProgram = new Map();
  }

  get size(): number {
    return this._byProgram.size;
  }

  /**
   * Look up a cached linked program without incrementing its reference count.
   */
  get(vsSrc: string, fsSrc: string): WebGLProgram | null {
    return this._bySource.get(vsSrc)?.get(fsSrc)?.program || null;
  }

  /** Every linked program with its fragment source. */
  linked(): { program: WebGLProgram; fsSrc: string }[] {
    return Array.from(this._byProgram, ([program, { fsSrc }]) => ({ program, fsSrc }));
  }

  has(vsSrc: string, fsSrc: string): boolean {
    return Boolean(this._bySource.get(vsSrc)?.has(fsSrc));
  }

  /**
   * Register an already-compiled program for `(vsSrc, fsSrc)` and increment refCount.
   * If a program for `(vsSrc, fsSrc)` already exists, returns the existing cached program.
   */
  register(vsSrc: string, fsSrc: string, program: WebGLProgram): WebGLProgram {
    let fsMap = this._bySource.get(vsSrc);
    if (!fsMap) {
      fsMap = new Map();
      this._bySource.set(vsSrc, fsMap);
    }
    const existing = fsMap.get(fsSrc);
    if (existing) {
      if (program && program !== existing.program) {
        this.gl.deleteProgram(program);
      }
      existing.refCount++;
      return existing.program;
    }
    const entry: ShaderRegistryEntry = { program, refCount: 1, vsSrc, fsSrc };
    fsMap.set(fsSrc, entry);
    this._byProgram.set(program, { vsSrc, fsSrc, entry });
    return program;
  }

  /**
   * Retrieve a cached program or compile it synchronously, incrementing its reference count.
   */
  acquire(vsSrc: string, fsSrc: string): WebGLProgram {
    const existing = this._bySource.get(vsSrc)?.get(fsSrc);
    if (existing) {
      existing.refCount++;
      return existing.program;
    }
    const program = compileProgram(this.gl, vsSrc, fsSrc);
    return this.register(vsSrc, fsSrc, program);
  }

  /**
   * Decrement reference count for a program and delete it from WebGL when no owners remain.
   */
  release(program: WebGLProgram | null | undefined): boolean {
    if (!program) return false;
    const record = this._byProgram.get(program);
    if (!record) {
      this.gl.deleteProgram(program);
      return true;
    }
    record.entry.refCount--;
    if (record.entry.refCount <= 0) {
      this._byProgram.delete(program);
      const fsMap = this._bySource.get(record.vsSrc);
      if (fsMap) {
        fsMap.delete(record.fsSrc);
        if (fsMap.size === 0) this._bySource.delete(record.vsSrc);
      }
      if (!this.gl.isContextLost?.()) {
        this.gl.deleteProgram(program);
      }
      return true;
    }
    return false;
  }

  /**
   * Clear all tracked programs (optionally deleting GPU programs if context is alive).
   */
  clear(deletePrograms = true): void {
    if (deletePrograms && !this.gl.isContextLost?.()) {
      for (const program of this._byProgram.keys()) {
        this.gl.deleteProgram(program);
      }
    }
    this._byProgram.clear();
    this._bySource.clear();
  }
}

/**
 * Get or create the shared ShaderRegistry for a WebGL2 context.
 */
export function getShaderRegistry(gl: WebGL2RenderingContext): ShaderRegistry {
  let reg = CONTEXT_REGISTRIES.get(gl);
  if (!reg) {
    reg = new ShaderRegistry(gl);
    CONTEXT_REGISTRIES.set(gl, reg);
  }
  return reg;
}

/**
 * Invalidate and clear the ShaderRegistry associated with a WebGL2 context (e.g., on webglcontextlost).
 */
export function invalidateShaderRegistry(gl: WebGL2RenderingContext, deletePrograms = false): void {
  const reg = CONTEXT_REGISTRIES.get(gl);
  if (reg) {
    reg.clear(deletePrograms);
  }
}

/**
 * Acquire a deduplicated shader program from the context's ShaderRegistry.
 */
export function acquireProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  return getShaderRegistry(gl).acquire(vsSrc, fsSrc);
}

/**
 * Release a shader program previously acquired from the context's ShaderRegistry.
 */
export function releaseProgram(gl: WebGL2RenderingContext, program: WebGLProgram | null | undefined): boolean {
  return getShaderRegistry(gl).release(program);
}

function scheduleNextFrame(): Promise<unknown> {
  if (typeof globalThis.requestAnimationFrame === 'function') {
    return new Promise((resolve) => globalThis.requestAnimationFrame(resolve));
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function normalizeCompileSpecs(specs: CompileSpecsInput): CompileSpecItem[] {
  const list: CompileSpecItem[] = [];
  if (Array.isArray(specs)) {
    for (const item of specs) {
      if (!item || !item.key || !item.vs || !item.fs) continue;
      list.push({ key: item.key, vs: item.vs, fs: item.fs });
    }
    return list;
  }
  if (specs && typeof specs === 'object') {
    for (const [key, val] of Object.entries(specs)) {
      if (Array.isArray(val) && val.length >= 2) {
        list.push({ key, vs: val[0], fs: val[1] });
      } else if (val && 'vs' in val && val.vs && val.fs) {
        list.push({ key, vs: val.vs, fs: val.fs });
      }
    }
  }
  return list;
}

/**
 * Compile and link all shader specs asynchronously with zero synchronous startup stalls.
 * - Deduplicates identical `(vs, fs)` programs via `ShaderRegistry`.
 * - Phase 1 issues all `compileShader` + `linkProgram` calls upfront without blocking queries.
 * - Phase 2 polls `KHR_parallel_shader_compile` (`COMPLETION_STATUS_KHR`) across animation frames,
 *   or yields between small batches when `KHR_parallel_shader_compile` is unavailable.
 */
export async function compileProgramsAsync(
  gl: WebGL2RenderingContext,
  specs: CompileSpecsInput,
  options: CompileProgramsAsyncOptions = {}
): Promise<Record<string, WebGLProgram>> {
  const registry = options.registry || getShaderRegistry(gl);
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const fallbackBatchSize = Math.max(1, Math.floor(options.fallbackBatchSize ?? 2));
  const signal = options.signal || null;

  const normalized = normalizeCompileSpecs(specs);
  const result: Record<string, WebGLProgram> = Object.create(null);

  if (normalized.length === 0) {
    onProgress?.({ completed: 0, total: 0, ratio: 1, key: null });
    return result;
  }

  // Group spec keys by unique (vs, fs) pair so shared programs compile once
  const uniqueMap = new Map<string, Map<string, PendingCompileItem>>();
  const pendingItems: PendingCompileItem[] = [];

  for (const spec of normalized) {
    const cached = registry.get(spec.vs, spec.fs);
    if (cached) {
      result[spec.key] = registry.register(spec.vs, spec.fs, cached);
      continue;
    }

    let fsMap = uniqueMap.get(spec.vs);
    if (!fsMap) {
      fsMap = new Map();
      uniqueMap.set(spec.vs, fsMap);
    }
    let item = fsMap.get(spec.fs);
    if (!item) {
      item = {
        vsSrc: spec.vs,
        fsSrc: spec.fs,
        keys: [spec.key],
        vsShader: null,
        fsShader: null,
        program: null,
      };
      fsMap.set(spec.fs, item);
      pendingItems.push(item);
    } else {
      item.keys.push(spec.key);
    }
  }

  const total = normalized.length;
  let completed = total - pendingItems.reduce((acc, item) => acc + item.keys.length, 0);

  if (pendingItems.length === 0) {
    onProgress?.({ completed, total, ratio: 1, key: normalized[normalized.length - 1].key });
    return result;
  }

  const ext =
    gl._parallelShaderExt ||
    (gl.getExtension?.('KHR_parallel_shader_compile') as KHRParallelShaderCompile | null) ||
    null;
  if (gl._caps) {
    gl._caps.parallelShaderCompile = Boolean(ext);
    gl._parallelShaderExt = ext;
  }

  const cleanupPending = (): void => {
    for (const item of pendingItems) {
      if (item.vsShader) gl.deleteShader(item.vsShader);
      if (item.fsShader) gl.deleteShader(item.fsShader);
      if (item.program) gl.deleteProgram(item.program);
      item.vsShader = null;
      item.fsShader = null;
      item.program = null;
    }
  };

  const queueItem = (item: PendingCompileItem): void => {
    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    const program = gl.createProgram();
    if (!vs || !fs || !program) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      if (program) gl.deleteProgram(program);
      cleanupPending();
      throw new Error('Failed to allocate WebGLShader or WebGLProgram during async compilation');
    }
    gl.shaderSource(vs, item.vsSrc);
    gl.compileShader(vs);
    gl.shaderSource(fs, item.fsSrc);
    gl.compileShader(fs);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);

    item.vsShader = vs;
    item.fsShader = fs;
    item.program = program;
  };

  const assertCompileActive = (): void => {
    if (signal?.aborted) {
      cleanupPending();
      throw new DOMException('Shader compilation aborted', 'AbortError');
    }
    if (gl.isContextLost?.()) {
      cleanupPending();
      invalidateShaderRegistry(gl, false);
      throw new Error('WebGL2 context lost during async shader compilation');
    }
  };

  // Phase 1: When KHR_parallel_shader_compile is present, queue all shader compiles & program links upfront
  // without blocking queries. When absent, spread compileShader/linkProgram across frames via fallbackBatchSize.
  if (ext) {
    for (const item of pendingItems) {
      assertCompileActive();
      queueItem(item);
    }
  }

  const finalizeItem = (item: PendingCompileItem): void => {
    const { vsShader, fsShader, program, vsSrc, fsSrc, keys } = item;
    item.vsShader = null;
    item.fsShader = null;
    item.program = null;
    if (!vsShader || !fsShader || !program) return;

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      let errMsg = '';
      if (!gl.getShaderParameter(vsShader, gl.COMPILE_STATUS)) {
        const info = gl.getShaderInfoLog(vsShader) || 'Unknown vertex shader compile error';
        errMsg = formatShaderError('VERTEX', info, vsSrc);
      } else if (!gl.getShaderParameter(fsShader, gl.COMPILE_STATUS)) {
        const info = gl.getShaderInfoLog(fsShader) || 'Unknown fragment shader compile error';
        errMsg = formatShaderError('FRAGMENT', info, fsSrc);
      } else {
        const info = gl.getProgramInfoLog(program) || 'Unknown program link error';
        errMsg = `PROGRAM LINK ERROR:\n${info}`;
      }
      gl.deleteShader(vsShader);
      gl.deleteShader(fsShader);
      gl.deleteProgram(program);
      throw new Error(errMsg);
    }

    gl.deleteShader(vsShader);
    gl.deleteShader(fsShader);
    program._uniforms = getUniformLocations(gl, program);
    bindCommonLightingBlock(gl, program);

    for (let k = 0; k < keys.length; k++) {
      const boundProg = registry.register(vsSrc, fsSrc, program);
      result[keys[k]] = boundProg;
    }
    completed += keys.length;
    onProgress?.({ completed, total, ratio: completed / total, key: keys[0] });
  };

  // Phase 2: Poll COMPLETION_STATUS_KHR (or compile+link per fallbackBatchSize) across animation frames
  onProgress?.({ completed, total, ratio: completed / total, key: null });

  while (pendingItems.length > 0) {
    await scheduleNextFrame();
    assertCompileActive();

    if (ext) {
      for (let i = pendingItems.length - 1; i >= 0; i--) {
        const item = pendingItems[i];
        if (item.program && gl.getProgramParameter(item.program, ext.COMPLETION_STATUS_KHR)) {
          pendingItems.splice(i, 1);
          try {
            finalizeItem(item);
          } catch (err) {
            cleanupPending();
            throw err;
          }
        }
      }
    } else {
      const count = Math.min(fallbackBatchSize, pendingItems.length);
      for (let i = 0; i < count; i++) {
        const item = pendingItems.shift();
        if (!item) break;
        try {
          queueItem(item);
          finalizeItem(item);
        } catch (err) {
          cleanupPending();
          throw err;
        }
      }
    }
  }

  return result;
}

/**
 * Bind `CommonLighting` uniform block (if declared in a linked program) to slot 0.
 */
export function bindCommonLightingBlock(gl: WebGL2RenderingContext, program: WebGLProgram): void {
  if (typeof gl.getUniformBlockIndex !== 'function' || typeof gl.uniformBlockBinding !== 'function') return;
  const blockIdx = gl.getUniformBlockIndex(program, 'CommonLighting');
  if (blockIdx !== undefined && blockIdx !== gl.INVALID_INDEX && blockIdx !== 0xffffffff && blockIdx >= 0) {
    gl.uniformBlockBinding(program, blockIdx, COMMON_LIGHTING_UBO_BINDING);
    program._hasCommonLightingUbo = true;
  }
}

/**
 * Query all non-UBO active uniform locations in a linked program.
 */
export function getUniformLocations(
  gl: WebGL2RenderingContext,
  program: WebGLProgram
): Record<string, WebGLUniformLocation | null> {
  const uniforms: Record<string, WebGLUniformLocation | null> = Object.create(null);
  const count = Number(gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS)) || 0;
  let blockIndices: number[] | Int32Array | null = null;
  if (count > 0 && typeof gl.getActiveUniforms === 'function' && gl.UNIFORM_BLOCK_INDEX !== undefined) {
    const indices: number[] = [];
    for (let i = 0; i < count; i++) indices.push(i);
    const res = gl.getActiveUniforms(program, indices, gl.UNIFORM_BLOCK_INDEX);
    if (res && typeof res.length === 'number') {
      blockIndices = res as number[] | Int32Array;
    }
  }
  for (let i = 0; i < count; i++) {
    if (blockIndices) {
      const blk = blockIndices[i];
      if (typeof blk === 'number' && blk >= 0 && blk !== 0xffffffff) continue;
    }
    const info = gl.getActiveUniform(program, i);
    if (!info) continue;
    const cleanName = info.name.replace(/\[0\]$/, '');
    uniforms[cleanName] = gl.getUniformLocation(program, info.name);
    if (info.size > 1) {
      for (let j = 0; j < info.size; j++) {
        const elemName = `${cleanName}[${j}]`;
        uniforms[elemName] = gl.getUniformLocation(program, elemName);
      }
    }
  }
  return uniforms;
}

/**
 * Bind a sampler uniform slot once per program+name when its texture unit has not yet been set.
 */
export function setStaticSampler(
  gl: WebGL2RenderingContext,
  program: WebGLProgram | null | undefined,
  name: string,
  loc: WebGLUniformLocation | null | undefined,
  unit: number
): void {
  if (!program || !loc) return;
  let cache = program._boundSamplers;
  if (!cache) {
    cache = Object.create(null) as Record<string, number>;
    program._boundSamplers = cache;
  }
  if (cache[name] === unit) return;
  cache[name] = unit;
  gl.uniform1i(loc, unit);
}

/** Put a texture on a unit and point the program's sampler at it. The program has to be in use. */
export function bindSampler(
  gl: WebGL2RenderingContext,
  program: WebGLProgram & { _uniforms: Record<string, WebGLUniformLocation | null> },
  unit: number,
  name: string,
  tex: WebGLTexture | null | undefined,
  kind: number = gl.TEXTURE_2D
): void {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(kind, tex ?? null);
  setStaticSampler(gl, program, name, program._uniforms[name], unit);
}

/**
 * Configure the locked 14-float (56-byte) interleaved vertex layout on the currently bound VAO & VBO:
 *   loc 0 aPos    (vec3) offset 0
 *   loc 1 aNormal (vec3) offset 12
 *   loc 2 aUv     (vec2) offset 24
 *   loc 3 aColor  (vec3) offset 32
 *   loc 4 aFlags  (vec3: emissive, specHatch, factionMask) offset 44
 */
export function bindVertexLayout(gl: WebGL2RenderingContext): void {
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, VERTEX_STRIDE_BYTES, 0);

  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, VERTEX_STRIDE_BYTES, 12);

  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 2, gl.FLOAT, false, VERTEX_STRIDE_BYTES, 24);

  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 3, gl.FLOAT, false, VERTEX_STRIDE_BYTES, 32);

  gl.enableVertexAttribArray(4);
  gl.vertexAttribPointer(4, 3, gl.FLOAT, false, VERTEX_STRIDE_BYTES, 44);
}

/**
 * Upload an indexed mesh using the standard 14-float vertex layout and Uint32 indices.
 * Pass `{ dynamic: true }` for meshes whose vertex buffer is updated via gl.bufferSubData.
 */
function createIndexedVao(
  gl: WebGL2RenderingContext,
  vertexInit: Float32Array | number,
  vboUsage: number,
  indexInit: ModelIndices | number,
  eboUsage: number
): { vao: WebGLVertexArrayObject | null; vbo: WebGLBuffer | null; ebo: WebGLBuffer | null } {
  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  const ebo = gl.createBuffer();

  gl.bindVertexArray(vao);

  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  if (typeof vertexInit === 'number') {
    gl.bufferData(gl.ARRAY_BUFFER, vertexInit, vboUsage);
  } else {
    gl.bufferData(gl.ARRAY_BUFFER, vertexInit, vboUsage);
  }
  bindVertexLayout(gl);

  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
  if (typeof indexInit === 'number') {
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indexInit, eboUsage);
  } else {
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indexInit, eboUsage);
  }

  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

  return { vao, vbo, ebo };
}

/** Point the bound vertex array at a model's vertices. Leaves ARRAY_BUFFER changed. */
export function bindMeshVertices(gl: WebGL2RenderingContext, vbo: WebGLBuffer | null): void {
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  if (modelBuffer(vbo)) bindModelLayout(gl);
  else bindVertexLayout(gl);
  bindMeshEdges(gl, vbo);
}

/** Handles for a library mesh. Its buffers get their contents when it is first drawn. */
export function uploadStoredMesh(gl: WebGL2RenderingContext, stored: StoredMesh): GpuMesh {
  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  const ebo = gl.createBuffer();
  if (vbo) markModelBuffer(vbo);
  if (vbo) fillLater(gl, vbo, { stored, ebo, edges: reserveMeshEdges(gl, vbo) });
  gl.bindVertexArray(vao);
  bindMeshVertices(gl, vbo);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
  const { vertexCount, indexCount } = stored;
  return {
    vao,
    vbo,
    ebo,
    indexCount,
    vertexCount,
    indexType: vertexCount <= 65535 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT,
    stored,
    bounds: stored.baked?.bounds,
    lodCount: stored.baked?.lodCount,
  };
}

/** With `edges`, the mesh gets inked corners and is stored until it is drawn. See `meshStore.ts`. */
export function uploadMesh(
  gl: WebGL2RenderingContext,
  cpuMesh: CpuMeshInput,
  options: { dynamic?: boolean; edges?: boolean } | number = {}
): GpuMesh {
  const { vertices, indices } = cpuMesh;
  const vertData = vertices instanceof Float32Array ? vertices : new Float32Array(vertices);
  const count = cpuMesh.baked
    ? cpuMesh.baked.packed.byteLength / MODEL_STRIDE
    : Math.floor(vertData.length / VERTEX_STRIDE_FLOATS);
  const Index = count <= 65535 ? Uint16Array : Uint32Array;
  const idxData = indices instanceof Index ? indices : new Index(indices);
  if (typeof options !== 'number' && options.edges)
    return uploadStoredMesh(gl, new StoredMesh({ vertices: vertData, indices: idxData, baked: cpuMesh.baked }));
  const vboUsage = typeof options === 'number' ? options : options?.dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW;
  const eboUsage = typeof options === 'number' ? options : gl.STATIC_DRAW;

  const { vao, vbo, ebo } = createIndexedVao(gl, vertData, vboUsage, idxData, eboUsage);

  return {
    vao,
    vbo,
    ebo,
    indexCount: idxData.length,
    vertexCount: Math.floor(vertData.length / VERTEX_STRIDE_FLOATS),
    indexType: count <= 65535 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT,
    vertices: vertData,
    indices: idxData,
  };
}

/**
 * Free GPU buffers for an uploaded mesh.
 */
export function destroyMesh(gl: WebGL2RenderingContext, mesh: DestroyableGpuMesh | null | undefined): void {
  if (!mesh) return;
  if (mesh.vao) gl.deleteVertexArray(mesh.vao);
  if (mesh.vbo) {
    deleteMeshEdges(gl, mesh.vbo);
    gl.deleteBuffer(mesh.vbo);
  }
  if (mesh.ebo) gl.deleteBuffer(mesh.ebo);
}

/**
 * Create a dynamically updatable indexed buffer using the 14-float vertex layout and Uint32 indices.
 * Automatically grows GPU storage if a batch exceeds initial capacity.
 */
export function createDynamicBuffer(
  gl: WebGL2RenderingContext,
  initialMaxVertices = 4096,
  initialMaxIndices = 12288
): DynamicBufferState {
  let maxVertices = initialMaxVertices;
  let maxIndices = initialMaxIndices;

  const { vao, vbo, ebo } = createIndexedVao(
    gl,
    maxVertices * VERTEX_STRIDE_BYTES,
    gl.DYNAMIC_DRAW,
    maxIndices * 4,
    gl.DYNAMIC_DRAW
  );

  const state: DynamicBufferState = {
    vao,
    vbo,
    ebo,
    indexCount: 0,
    indexType: gl.UNSIGNED_INT,
    get maxVertices() {
      return maxVertices;
    },
    get maxIndices() {
      return maxIndices;
    },
    update(vertices: Float32Array, vertexCount: number, indices: Uint32Array, indexCount: number): void {
      const floatCount = vertexCount * VERTEX_STRIDE_FLOATS;
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      if (vertexCount > maxVertices) {
        maxVertices = Math.max(vertexCount, maxVertices * 2);
      }
      gl.bufferData(gl.ARRAY_BUFFER, maxVertices * VERTEX_STRIDE_BYTES, gl.STREAM_DRAW);
      if (floatCount > 0) gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices, 0, floatCount);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
      if (indexCount > maxIndices) {
        maxIndices = Math.max(indexCount, maxIndices * 2);
      }
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, maxIndices * 4, gl.STREAM_DRAW);
      if (indexCount > 0) gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, indices, 0, indexCount);

      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
      state.indexCount = indexCount;
    },
    dispose(): void {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
      gl.deleteBuffer(ebo);
    },
  };

  return state;
}

/**
 * Create a fullscreen quad VAO (loc 0 aPos vec2 in [-1, 1]) for post-processing passes.
 */
export function createFullscreenQuad(gl: WebGL2RenderingContext): FullscreenQuad {
  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  const verts = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]);

  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);

  return {
    vao,
    vbo,
    vertexCount: 6,
    dispose(): void {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
    },
  };
}

/**
 * Apply anisotropic filtering to the currently bound `TEXTURE_2D` when supported.
 */
export function applyTextureAnisotropy(gl: WebGL2RenderingContext, maxSamples = 8): void {
  const ext = gl._anisoExt;
  const maxCap = gl._caps?.maxAnisotropy ?? 1;
  if (!ext || maxCap <= 1 || typeof gl.texParameterf !== 'function') return;
  const targetAniso = Math.max(1, Math.min(maxSamples, maxCap));
  gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, targetAniso);
}

/**
 * Create a 2D WebGL2 texture with explicit format & sampling parameters.
 */
export function createTexture2D(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  internalFormat: number,
  format: number,
  type: number,
  data: ArrayBufferView | null = null,
  {
    minFilter = gl.LINEAR,
    magFilter = gl.LINEAR,
    wrapS = gl.CLAMP_TO_EDGE,
    wrapT = gl.CLAMP_TO_EDGE,
    compareMode = null,
    maxLevel = null,
    anisotropy = null,
    generateMipmap = false,
  }: Texture2DOptions = {}
): WebGLTexture | null {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, magFilter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT);
  if (compareMode !== null) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, compareMode);
  }
  if (maxLevel !== null && maxLevel !== undefined && gl.TEXTURE_MAX_LEVEL !== undefined) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, maxLevel);
  }
  if (anisotropy !== null && anisotropy !== undefined && anisotropy > 1) {
    applyTextureAnisotropy(gl, anisotropy);
  }
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, data);
  const isMipFilter =
    minFilter === gl.LINEAR_MIPMAP_LINEAR ||
    minFilter === gl.LINEAR_MIPMAP_NEAREST ||
    minFilter === gl.NEAREST_MIPMAP_LINEAR ||
    minFilter === gl.NEAREST_MIPMAP_NEAREST;
  if (generateMipmap || isMipFilter) {
    gl.generateMipmap?.(gl.TEXTURE_2D);
  }
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

/**
 * Create a Framebuffer Object with optional color attachments and depth attachment,
 * verifying completeness immediately.
 */
export function createFramebuffer(
  gl: WebGL2RenderingContext,
  { colorAttachments = [], depthAttachment = null, depthRenderbuffer = null }: FramebufferOptions = {}
): WebGLFramebuffer {
  const fbo = gl.createFramebuffer();
  if (!fbo) {
    throw new Error('Failed to allocate WebGLFramebuffer');
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);

  const drawBuffers: number[] = [];
  for (let i = 0; i < colorAttachments.length; i++) {
    const tex = colorAttachments[i];
    if (!tex) continue;
    const attachment = gl.COLOR_ATTACHMENT0 + i;
    gl.framebufferTexture2D(gl.FRAMEBUFFER, attachment, gl.TEXTURE_2D, tex, 0);
    drawBuffers.push(attachment);
  }

  if (drawBuffers.length > 0) {
    gl.drawBuffers(drawBuffers);
  } else {
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
  }

  if (depthAttachment) {
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthAttachment, 0);
  } else if (depthRenderbuffer) {
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRenderbuffer);
  }

  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteFramebuffer(fbo);
    throw new Error(`Framebuffer incomplete: status=0x${status.toString(16)}`);
  }

  return fbo;
}

/** Free a render target. Objects of a lost context are gone already. */
export function deleteRenderTarget(
  gl: WebGL2RenderingContext,
  fbo: WebGLFramebuffer | null,
  textures: (WebGLTexture | null)[]
): void {
  if (gl.isContextLost?.()) return;
  gl.deleteFramebuffer(fbo);
  for (const texture of textures) gl.deleteTexture(texture);
}
