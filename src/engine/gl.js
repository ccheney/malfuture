/**
 * WebGL2 context bootstrap, shader compilation, 14-float VAO layout,
 * dynamic batch buffers, texture & framebuffer helpers.
 * Zero external dependencies.
 */

export const VERTEX_STRIDE_FLOATS = 14;
export const VERTEX_STRIDE_BYTES = VERTEX_STRIDE_FLOATS * 4;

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

  gl._caps = {
    colorBufferFloat: Boolean(extColorBufferFloat),
    floatLinear: Boolean(extFloatLinear),
    maxColorAttachments: gl.getParameter(gl.MAX_COLOR_ATTACHMENTS),
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
  };

  return gl;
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
    const numbered = source
      .split('\n')
      .map((line, i) => `${String(i + 1).padStart(3, ' ')}: ${line}`)
      .join('\n');
    gl.deleteShader(shader);
    const kind = type === gl.VERTEX_SHADER ? 'VERTEX' : 'FRAGMENT';
    throw new Error(`${kind} SHADER COMPILE ERROR:\n${info}\n\n${numbered}`);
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
  const vboUsage =
    typeof options === 'number'
      ? options
      : options?.dynamic
        ? gl.DYNAMIC_DRAW
        : gl.STATIC_DRAW;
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
        const subVerts =
          vertices.length === floatCount ? vertices : vertices.subarray(0, floatCount);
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
  const verts = new Float32Array([
    -1, -1,
     1, -1,
    -1,  1,
    -1,  1,
     1, -1,
     1,  1,
  ]);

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
  } = {},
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
export function createFramebuffer(gl, { colorAttachments = [], depthAttachment = null, depthRenderbuffer = null } = {}) {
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
