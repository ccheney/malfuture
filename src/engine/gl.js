/**
 * WebGL2 context bootstrap, shader compilation (sync & KHR_parallel_shader_compile async),
 * per-context ShaderRegistry deduplication, HDR/wide-gamut drawing buffer configuration,
 * 14-float VAO layout, dynamic batch buffers, texture & framebuffer helpers.
 * Zero external dependencies.
 */

export const VERTEX_STRIDE_FLOATS = 14;
export const VERTEX_STRIDE_BYTES = VERTEX_STRIDE_FLOATS * 4;

const CONTEXT_REGISTRIES = new WeakMap();

/**
 * Probe display HDR and Display-P3 wide-gamut support via CSS media queries.
 * Safe in headless/Node contexts where `window.matchMedia` is absent.
 * @returns {{ hdrDisplay: boolean, p3Gamut: boolean }}
 */
export function detectDisplayColorCaps() {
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
 * @param {(caps: { hdrDisplay: boolean, p3Gamut: boolean }) => void} onChange
 * @returns {() => void} Unsubscribe cleanup function.
 */
export function watchDisplayColorCaps(onChange) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function' || typeof onChange !== 'function') {
    return () => {};
  }
  const queries = [];
  const handler = () => {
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
 * @param {WebGL2RenderingContext} gl
 * @param {number} width
 * @param {number} height
 * @param {{ hdrEnabled?: boolean, caps?: { hdrDisplay: boolean, p3Gamut: boolean }, wideGamutSdr?: boolean }} [options]
 * @returns {{ hdrActive: boolean, colorSpace: string, storageFormat: 'RGBA16F' | 'RGBA8' }}
 */
export function configureHdrDrawingBuffer(gl, width, height, options = {}) {
  const hdrEnabled = options.hdrEnabled !== false;
  const caps = options.caps || detectDisplayColorCaps();
  const wideGamutSdr = Boolean(options.wideGamutSdr);
  const w = Math.max(1, Math.floor(width || gl?.drawingBufferWidth || 1));
  const h = Math.max(1, Math.floor(height || gl?.drawingBufferHeight || 1));

  const hasStorageFn = Boolean(gl && typeof gl.drawingBufferStorage === 'function');
  const hasFloatColor = Boolean(gl?._caps?.colorBufferFloat);
  const canHdr = Boolean(hdrEnabled && caps.hdrDisplay && hasStorageFn && hasFloatColor);

  let hdrActive = false;
  let storageFormat = 'RGBA8';
  let colorSpace = 'srgb';

  if (canHdr) {
    let appliedColorSpace = false;
    if ('drawingBufferColorSpace' in gl) {
      for (const candidate of ['display-p3-linear', 'srgb-linear', 'display-p3', 'srgb']) {
        try {
          gl.drawingBufferColorSpace = candidate;
          if (gl.drawingBufferColorSpace === candidate) {
            colorSpace = candidate;
            appliedColorSpace = true;
            break;
          }
        } catch {
          // Try next color space candidate
        }
      }
    }
    try {
      gl.drawingBufferStorage(gl.RGBA16F, w, h);
      hdrActive = true;
      storageFormat = 'RGBA16F';
      if (!appliedColorSpace && 'drawingBufferColorSpace' in gl) {
        colorSpace = gl.drawingBufferColorSpace || 'srgb';
      }
    } catch {
      hdrActive = false;
      storageFormat = 'RGBA8';
    }
  }

  if (!hdrActive) {
    if (hasStorageFn) {
      try {
        gl.drawingBufferStorage(gl.RGBA8, w, h);
      } catch {
        // Ignore if browser rejects RGBA8 drawingBufferStorage call
      }
    }
    if (gl && 'drawingBufferColorSpace' in gl) {
      const targetSdrSpace = hdrEnabled && wideGamutSdr && caps.p3Gamut ? 'display-p3' : 'srgb';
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
 * Initialize a WebGL2 context on the given canvas and probe float color buffer support.
 * Attaches capability flags directly onto the returned WebGL2RenderingContext.
 */
export function createGL(canvas, options = {}) {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    depth: true,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
    ...options,
  });

  if (!gl) {
    throw new Error('WebGL2 is required for POSTFLESH but is unavailable on this device.');
  }

  const extColorBufferFloat = gl.getExtension('EXT_color_buffer_float');
  const extFloatLinear = gl.getExtension('OES_texture_float_linear');
  const extParallelCompile = gl.getExtension('KHR_parallel_shader_compile');

  gl._caps = {
    colorBufferFloat: Boolean(extColorBufferFloat),
    floatLinear: Boolean(extFloatLinear),
    parallelShaderCompile: Boolean(extParallelCompile),
    drawingBufferStorage: typeof gl.drawingBufferStorage === 'function',
    maxColorAttachments: gl.getParameter(gl.MAX_COLOR_ATTACHMENTS),
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    hdrActive: false,
    colorSpace: 'srgb',
    storageFormat: 'RGBA8',
  };
  gl._parallelShaderExt = extParallelCompile || null;

  return gl;
}

function formatShaderError(typeName, info, source) {
  const numbered = source
    .split('\n')
    .map((line, i) => `${String(i + 1).padStart(3, ' ')}: ${line}`)
    .join('\n');
  return `${typeName} SHADER COMPILE ERROR:\n${info}\n\n${numbered}`;
}

/**
 * Compile a single GLSL ES 3.00 shader with formatted error diagnostics.
 */
export function compileShader(gl, type, source) {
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
export function compileProgram(gl, vsSrc, fsSrc) {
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
  return program;
}

/**
 * Per-WebGL2-context shader program cache deduplicating shared programs (e.g., shadowDepth, meshCel, fxOverlay).
 */
export class ShaderRegistry {
  /**
   * @param {WebGL2RenderingContext} gl
   */
  constructor(gl) {
    this.gl = gl;
    /** @type {Map<string, Map<string, { program: WebGLProgram, refCount: number, vsSrc: string, fsSrc: string }>>} */
    this._bySource = new Map();
    /** @type {Map<WebGLProgram, { vsSrc: string, fsSrc: string, entry: { program: WebGLProgram, refCount: number, vsSrc: string, fsSrc: string } }>} */
    this._byProgram = new Map();
  }

  get size() {
    return this._byProgram.size;
  }

  /**
   * Look up a cached linked program without incrementing its reference count.
   */
  get(vsSrc, fsSrc) {
    return this._bySource.get(vsSrc)?.get(fsSrc)?.program || null;
  }

  has(vsSrc, fsSrc) {
    return Boolean(this._bySource.get(vsSrc)?.has(fsSrc));
  }

  /**
   * Register an already-compiled program for `(vsSrc, fsSrc)` and increment refCount.
   * If a program for `(vsSrc, fsSrc)` already exists, returns the existing cached program.
   */
  register(vsSrc, fsSrc, program) {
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
    const entry = { program, refCount: 1, vsSrc, fsSrc };
    fsMap.set(fsSrc, entry);
    this._byProgram.set(program, { vsSrc, fsSrc, entry });
    return program;
  }

  /**
   * Retrieve a cached program or compile it synchronously, incrementing its reference count.
   */
  acquire(vsSrc, fsSrc) {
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
  release(program) {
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
  clear(deletePrograms = true) {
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
 * @param {WebGL2RenderingContext} gl
 * @returns {ShaderRegistry}
 */
export function getShaderRegistry(gl) {
  let reg = CONTEXT_REGISTRIES.get(gl);
  if (!reg) {
    reg = new ShaderRegistry(gl);
    CONTEXT_REGISTRIES.set(gl, reg);
  }
  return reg;
}

/**
 * Invalidate and clear the ShaderRegistry associated with a WebGL2 context (e.g., on webglcontextlost).
 * @param {WebGL2RenderingContext} gl
 * @param {boolean} [deletePrograms]
 */
export function invalidateShaderRegistry(gl, deletePrograms = false) {
  const reg = CONTEXT_REGISTRIES.get(gl);
  if (reg) {
    reg.clear(deletePrograms);
  }
}

/**
 * Acquire a deduplicated shader program from the context's ShaderRegistry.
 */
export function acquireProgram(gl, vsSrc, fsSrc) {
  return getShaderRegistry(gl).acquire(vsSrc, fsSrc);
}

/**
 * Release a shader program previously acquired from the context's ShaderRegistry.
 */
export function releaseProgram(gl, program) {
  return getShaderRegistry(gl).release(program);
}

function scheduleNextFrame() {
  if (typeof globalThis.requestAnimationFrame === 'function') {
    return new Promise((resolve) => globalThis.requestAnimationFrame(resolve));
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function normalizeCompileSpecs(specs) {
  const list = [];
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
      } else if (val && val.vs && val.fs) {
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
 *
 * @param {WebGL2RenderingContext} gl
 * @param {Array<{ key: string, vs: string, fs: string }> | Record<string, { vs: string, fs: string } | [string, string]>} specs
 * @param {{
 *   onProgress?: (info: { completed: number, total: number, ratio: number, key: string | null }) => void,
 *   registry?: ShaderRegistry,
 *   fallbackBatchSize?: number,
 *   signal?: AbortSignal,
 * }} [options]
 * @returns {Promise<Record<string, WebGLProgram>>}
 */
export async function compileProgramsAsync(gl, specs, options = {}) {
  const registry = options.registry || getShaderRegistry(gl);
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const fallbackBatchSize = Math.max(1, Math.floor(options.fallbackBatchSize ?? 2));
  const signal = options.signal || null;

  const normalized = normalizeCompileSpecs(specs);
  const result = Object.create(null);

  if (normalized.length === 0) {
    onProgress?.({ completed: 0, total: 0, ratio: 1, key: null });
    return result;
  }

  // Group spec keys by unique (vs, fs) pair so shared programs compile once
  const uniqueMap = new Map();
  const pendingItems = [];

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

  // Phase 1: Queue all shader compiles and program links upfront without calling getShaderParameter/getProgramParameter
  for (const item of pendingItems) {
    if (signal?.aborted) {
      throw new DOMException('Shader compilation aborted', 'AbortError');
    }
    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    const program = gl.createProgram();
    if (!vs || !fs || !program) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      if (program) gl.deleteProgram(program);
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
  }

  const ext = gl._parallelShaderExt || gl.getExtension?.('KHR_parallel_shader_compile') || null;
  if (ext && gl._caps) {
    gl._caps.parallelShaderCompile = true;
    gl._parallelShaderExt = ext;
  }

  const cleanupPending = () => {
    for (const item of pendingItems) {
      if (item.vsShader) gl.deleteShader(item.vsShader);
      if (item.fsShader) gl.deleteShader(item.fsShader);
      if (item.program) gl.deleteProgram(item.program);
      item.vsShader = null;
      item.fsShader = null;
      item.program = null;
    }
  };

  const finalizeItem = (item) => {
    const { vsShader, fsShader, program, vsSrc, fsSrc, keys } = item;
    item.vsShader = null;
    item.fsShader = null;
    item.program = null;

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

    for (let k = 0; k < keys.length; k++) {
      const boundProg = registry.register(vsSrc, fsSrc, program);
      result[keys[k]] = boundProg;
    }
    completed += keys.length;
    onProgress?.({ completed, total, ratio: completed / total, key: keys[0] });
  };

  // Phase 2: Poll COMPLETION_STATUS_KHR (or yield per fallbackBatchSize) across animation frames
  onProgress?.({ completed, total, ratio: completed / total, key: null });

  while (pendingItems.length > 0) {
    await scheduleNextFrame();

    if (signal?.aborted) {
      cleanupPending();
      throw new DOMException('Shader compilation aborted', 'AbortError');
    }
    if (gl.isContextLost?.()) {
      cleanupPending();
      invalidateShaderRegistry(gl, false);
      throw new Error('WebGL2 context lost during async shader compilation');
    }

    if (ext) {
      for (let i = pendingItems.length - 1; i >= 0; i--) {
        const item = pendingItems[i];
        if (gl.getProgramParameter(item.program, ext.COMPLETION_STATUS_KHR)) {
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
        try {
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
 * Query all active uniform locations in a linked program.
 */
export function getUniformLocations(gl, program) {
  const uniforms = Object.create(null);
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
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
 * Configure the locked 14-float (56-byte) interleaved vertex layout on the currently bound VAO & VBO:
 *   loc 0 aPos    (vec3) offset 0
 *   loc 1 aNormal (vec3) offset 12
 *   loc 2 aUv     (vec2) offset 24
 *   loc 3 aColor  (vec3) offset 32
 *   loc 4 aFlags  (vec3: emissive, specHatch, factionMask) offset 44
 */
export function bindVertexLayout(gl) {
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
export function uploadMesh(gl, cpuMesh, options = {}) {
  const { vertices, indices } = cpuMesh;
  const vertData = vertices instanceof Float32Array ? vertices : new Float32Array(vertices);
  const idxData = indices instanceof Uint32Array ? indices : new Uint32Array(indices);
  const vboUsage = typeof options === 'number' ? options : options?.dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW;
  const eboUsage = typeof options === 'number' ? options : gl.STATIC_DRAW;

  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  const ebo = gl.createBuffer();

  gl.bindVertexArray(vao);

  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, vertData, vboUsage);
  bindVertexLayout(gl);

  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idxData, eboUsage);

  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

  return {
    vao,
    vbo,
    ebo,
    indexCount: idxData.length,
    vertexCount: Math.floor(vertData.length / VERTEX_STRIDE_FLOATS),
    indexType: gl.UNSIGNED_INT,
  };
}

/**
 * Free GPU buffers for an uploaded mesh.
 */
export function destroyMesh(gl, mesh) {
  if (!mesh) return;
  if (mesh.vao) gl.deleteVertexArray(mesh.vao);
  if (mesh.vbo) gl.deleteBuffer(mesh.vbo);
  if (mesh.ebo) gl.deleteBuffer(mesh.ebo);
}

/**
 * Create a dynamically updatable indexed buffer using the 14-float vertex layout and Uint32 indices.
 * Automatically grows GPU storage if a batch exceeds initial capacity.
 */
export function createDynamicBuffer(gl, initialMaxVertices = 4096, initialMaxIndices = 12288) {
  let maxVertices = initialMaxVertices;
  let maxIndices = initialMaxIndices;

  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  const ebo = gl.createBuffer();

  gl.bindVertexArray(vao);

  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, maxVertices * VERTEX_STRIDE_BYTES, gl.DYNAMIC_DRAW);
  bindVertexLayout(gl);

  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, maxIndices * 4, gl.DYNAMIC_DRAW);

  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

  const state = {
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
    update(vertices, vertexCount, indices, indexCount) {
      const floatCount = vertexCount * VERTEX_STRIDE_FLOATS;
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      if (vertexCount > maxVertices) {
        maxVertices = Math.max(vertexCount, maxVertices * 2);
        gl.bufferData(gl.ARRAY_BUFFER, maxVertices * VERTEX_STRIDE_BYTES, gl.DYNAMIC_DRAW);
      }
      if (floatCount > 0) {
        const subVerts = vertices.length === floatCount ? vertices : vertices.subarray(0, floatCount);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, subVerts);
      }

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
      if (indexCount > maxIndices) {
        maxIndices = Math.max(indexCount, maxIndices * 2);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, maxIndices * 4, gl.DYNAMIC_DRAW);
      }
      if (indexCount > 0) {
        const subIdx = indices.length === indexCount ? indices : indices.subarray(0, indexCount);
        gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, subIdx);
      }

      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
      state.indexCount = indexCount;
    },
    dispose() {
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
export function createFullscreenQuad(gl) {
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
    dispose() {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
    },
  };
}

/**
 * Create a 2D WebGL2 texture with explicit format & sampling parameters.
 */
export function createTexture2D(
  gl,
  width,
  height,
  internalFormat,
  format,
  type,
  data = null,
  {
    minFilter = gl.LINEAR,
    magFilter = gl.LINEAR,
    wrapS = gl.CLAMP_TO_EDGE,
    wrapT = gl.CLAMP_TO_EDGE,
    compareMode = null,
  } = {}
) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, magFilter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT);
  if (compareMode !== null) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, compareMode);
  }
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, data);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

/**
 * Create a Framebuffer Object with optional color attachments and depth attachment,
 * verifying completeness immediately.
 */
export function createFramebuffer(
  gl,
  { colorAttachments = [], depthAttachment = null, depthRenderbuffer = null } = {}
) {
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);

  const drawBuffers = [];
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
