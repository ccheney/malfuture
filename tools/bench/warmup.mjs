// Run in a disposable WebGL 2 page. Attribute queries and readbacks stall
// the pipeline, so keep this audit separate from frame timings.
function describePipeline(gl, programs, renderer) {
  const get = (key) => gl.getParameter(key);
  const program = get(gl.CURRENT_PROGRAM);
  const target = get(gl.DRAW_FRAMEBUFFER_BINDING);
  const pass = target === null ? 'screen' : target === renderer.gbuffer?.fbo ? 'gbuffer'
    : target === renderer.shadowFbo ? 'shadow' : 'other';
  const layout = [];
  for (let i = 0, n = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES); i < n; i++) {
    const attr = gl.getActiveAttrib(program, i);
    const loc = gl.getAttribLocation(program, attr.name);
    if (loc < 0) continue;
    const columns = attr.type === gl.FLOAT_MAT4 ? 4 : attr.type === gl.FLOAT_MAT3 ? 3 : attr.type === gl.FLOAT_MAT2 ? 2 : 1;
    for (let j = loc; j < loc + columns; j++) {
      const field = (key) => gl.getVertexAttrib(j, key);
      layout.push(field(gl.VERTEX_ATTRIB_ARRAY_ENABLED) ? [
        j, field(gl.VERTEX_ATTRIB_ARRAY_TYPE), field(gl.VERTEX_ATTRIB_ARRAY_SIZE),
        field(gl.VERTEX_ATTRIB_ARRAY_NORMALIZED), field(gl.VERTEX_ATTRIB_ARRAY_INTEGER),
        field(gl.VERTEX_ATTRIB_ARRAY_STRIDE), gl.getVertexAttribOffset(j, gl.VERTEX_ATTRIB_ARRAY_POINTER),
        field(gl.VERTEX_ATTRIB_ARRAY_DIVISOR),
      ] : [j]);
    }
  }
  return {
    program: programs.get(program), pass,
    outputs: [0, 1, 2].map((i) => get(gl.DRAW_BUFFER0 + i)),
    mask: get(gl.COLOR_WRITEMASK),
    blend: gl.isEnabled(gl.BLEND) && [
      gl.BLEND_EQUATION_RGB, gl.BLEND_EQUATION_ALPHA,
      gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA,
    ].map(get),
    depth: gl.isEnabled(gl.DEPTH_TEST) && [get(gl.DEPTH_FUNC), get(gl.DEPTH_WRITEMASK)],
    cull: gl.isEnabled(gl.CULL_FACE) && get(gl.CULL_FACE_MODE),
    layout: layout.sort((a, b) => a[0] - b[0]),
  };
}

export async function auditWarmup(renderer, sim, cameras, digest) {
  const gl = renderer.gl;
  const programs = new Map(Object.entries(renderer.programs).map(([name, prog]) => [prog, name]));
  const primed = new Set();
  const hidden = new Set();
  const visible = new Set();
  const late = new Set();
  const hashes = [];
  let phase = primed;

  function check(label) {
    const code = gl.getError();
    if (code || gl.isContextLost()) throw new Error(label + ' WebGL error ' + code);
  }
  for (const key of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
    const draw = gl[key].bind(gl);
    gl[key] = (...args) => {
      const state = describePipeline(gl, programs, renderer);
      const id = JSON.stringify(state);
      if (phase === visible && !primed.has(id) && !hidden.has(id)) late.add(id);
      phase.add(id);
      draw(...args);
      check(state.program);
    };
  }
  function pixels() {
    const fbo = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    const { drawingBufferWidth: w, drawingBufferHeight: h } = gl;
    const bytes = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fbo);
    check('Readback');
    return bytes;
  }
  function unchanged(reference) {
    const current = pixels();
    for (let i = 0; i < reference.length; i++) {
      if (reference[i] !== current[i]) throw new Error('Warmup drew over the screen at byte ' + i);
    }
  }

  const render = renderer.render;
  for (const camera of cameras) {
    // Exercise the previous frame's texture bindings and populated effect buffers.
    phase = primed;
    const before = pixels();
    let frame;
    renderer.render = function (...args) {
      unchanged(before);
      phase = hidden;
      render.apply(this, args);
      frame = pixels();
      phase = primed;
    };
    renderer.warmUpMatch(sim, camera, null);
    renderer.render = render;
    if (!frame) throw new Error('Missing hidden frame');
    unchanged(frame);
    hashes.push(digest(frame));

    phase = visible;
    renderer.render(sim, camera, null, 0.1, 1);
    hashes.push(digest(pixels()));
    // Show a personal shield on the local base in the test scene.
    const impact = Object.create(sim);
    impact.buildings = sim.buildings.slice();
    impact.buildings[0] = { ...impact.buildings[0], shieldHp: 100, maxShieldHp: 200, shieldHitFlash: 1 };
    renderer.render(impact, cameras[0], null, 0.2, 1);
    hashes.push(digest(pixels()));
    for (let i = 0; i < 60; i++) sim.step();
  }
  const unused = [...primed].filter((key) => !hidden.has(key) && !visible.has(key));
  return {
    explicit: primed.size, hidden: hidden.size, visible: visible.size,
    firstSeenInPlay: [...late].map((key) => JSON.parse(key)),
    warmupOnly: unused.map((key) => JSON.parse(key)),
    hashes: await Promise.all(hashes),
  };
}
