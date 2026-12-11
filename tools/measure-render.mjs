/**
 * node tools/measure-render.mjs [map ID]
 * Compare coarse chunks vs. per-instance clipping in the same high-quality scene.
 * Interleave blocks to limit thermal drift. Exclude warm-up and switch frames.
 * Compare G-buffer bytes against both the reference and a repeated draw.
 */
import { cleanupSessionResources, findChromeBinary, getFreePort, launchChromeCdp, runToolMain, startViteDevServer } from './cdp-browser.mjs';

async function runInPage(mapId) {
  const { SeededRNG } = await import('/src/engine/math.ts');
  const rng = new SeededRNG(137);
  Math.random = () => rng.next();
  const { Simulation } = await import('/src/game/simulation.ts');
  const { ComicRenderer } = await import('/src/engine/renderer.ts');
  const { createGL, uploadMesh } = await import('/src/engine/gl.ts');
  const { computeVertexBounds } = await import('/src/engine/render/programsAndBuffers.ts');
  const { createModelLibrary } = await import('/src/assets/models.ts');
  const { Camera } = await import('/src/engine/camera.ts');
  const canvas = document.createElement('canvas');
  canvas.width = 1920;
  canvas.height = 1080;
  document.body.replaceChildren(canvas);
  const gl = createGL(canvas);
  const models = createModelLibrary(gl, (ctx, mesh) => {
    const uploaded = uploadMesh(ctx, mesh);
    uploaded.bounds = computeVertexBounds(mesh.vertices, 14);
    return uploaded;
  });
  const renderer = await ComicRenderer.createAsync(canvas, models, { liveSignageEnabled: false });
  const sim = new Simulation({ mapId, seed: 1337 });
  renderer.initMap(sim.map);
  for (let i = 0; i < 60; i++) sim.step();
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const prepare = renderer._prepareVisiblePropBatches;
  const coarse = (cam, light) => prepare.call(renderer, cam, light);
  const counts = { uploads: 0, bytes: 0 };
  const upload = gl.bufferSubData.bind(gl);
  gl.bufferSubData = function (target, offset, data, ...range) {
    counts.uploads++;
    counts.bytes += range[1] ? range[1] * data.BYTES_PER_ELEMENT : data.byteLength;
    upload(target, offset, data, ...range);
  };
  const poses = [
    { targetX: sim.buildings[0].x, targetZ: sim.buildings[0].z, height: 48, yawDeg: 45 },
    { targetX: 192, targetZ: 192, height: 102, yawDeg: 25 },
    { targetX: 202, targetZ: 173, height: 22, yawDeg: 65 },
  ];
  const results = [];
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  for (const pose of poses) {
    renderer.ignoreFog = pose !== poses[0];
    const camera = new Camera({ ...pose, aspect: canvas.width / canvas.height });
    const times = [[], []];
    const stats = [];
    const queries = [];
    for (let i = 0; i < 144; i++) {
      await frame();
      const mode = Math.floor(i / 12) % 2;
      const sample = i >= 24 && i % 12 >= 2;
      renderer._prepareVisiblePropBatches = mode ? prepare : coarse;
      const q = timer && sample ? gl.createQuery() : null;
      counts.uploads = counts.bytes = 0;
      if (q) gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
      const start = performance.now();
      renderer.render(sim, camera, null, 3 + i / 60, 1);
      if (sample) times[mode].push(performance.now() - start);
      if (i % 12 === 11) stats[mode] = { ...counts, ...renderer.getStats() };
      if (q) {
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        queries.push({ q, mode });
      }
    }
    // Compare all three G-buffer attachments at the *same* animation state,
    // before advancing particles or running any postprocessing.
    const readScene = () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, renderer.gbuffer.fbo);
      const images = [];
      for (let i = 0; i < 3; i++) {
        gl.readBuffer(gl.COLOR_ATTACHMENT0 + i);
        const byte = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.UNSIGNED_BYTE;
        const Image = byte ? Uint8Array : Float32Array;
        const pixels = new Image(canvas.width * canvas.height * 4);
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, byte ? gl.UNSIGNED_BYTE : gl.FLOAT, pixels);
        images.push(new Uint8Array(pixels.buffer));
      }
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return images;
    };
    const draw = renderer._drawGBufferPass;
    let differences;
    let control;
    renderer._drawGBufferPass = function (list, state, cam, time, ui) {
      draw.call(this, list, state, cam, time, ui);
      const first = readScene();
      const compare = () => {
        this._drawShadowPass(list, state, time);
        draw.call(this, list, state, cam, time, ui);
        return readScene().map((image, i) => {
          let count = 0;
          for (let j = 0; j < image.length; j++) if (image[j] !== first[i][j]) count++;
          return count;
        });
      };
      control = compare();
      coarse(this._ambientCullBounds, this._shadowCullBounds);
      differences = compare();
    };
    renderer.render(sim, camera, null, 3 + 144 / 60, 1);
    renderer._drawGBufferPass = draw;
    const error = gl.getError();
    if (error) throw new Error('WebGL error ' + error);

    await frame();
    const gpu = [[], []];
    if (timer && !gl.getParameter(timer.GPU_DISJOINT_EXT)) {
      for (const { q, mode } of queries) {
        if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) gpu[mode].push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      }
    }
    for (const { q } of queries) gl.deleteQuery(q);
    const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
    const summary = (i) => ({
      ...stats[i],
      medianCpuMs: median(times[i]),
      medianGpuMs: median(gpu[i]),
      gpuSamples: gpu[i].length,
    });
    results.push({ pose, coarse: summary(0), clipped: summary(1), control, differences });
  }
  return { mapId, graphics: renderer.graphics, results };
}

async function main() {
  const server = await startViteDevServer(await getFreePort());
  let chrome;
  try {
    chrome = await launchChromeCdp(findChromeBinary(), 1920, 1080);
    const { cdp } = chrome;
    await cdp.send('Page.navigate', { url: server.url + '/robots.txt' });
    for (let i = 0; i < 100; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      if (await cdp.eval("location.pathname === '/robots.txt' && document.readyState === 'complete'")) break;
    }
    const mapId = process.argv[2] || 'rustbasin';
    const data = await cdp.eval('(' + runInPage.toString() + ')(' + JSON.stringify(mapId) + ')');
    console.log(JSON.stringify(data, null, 2));
  } finally {
    await cleanupSessionResources(chrome, server);
  }
}

runToolMain(main);
