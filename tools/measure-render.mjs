/**
 * node tools/measure-render.mjs [map ID] [--stress] [--advance] [--battlefronts] [--profile] [--images] [--signage]
 * Compare coarse chunks vs. per-instance clipping in the same high-quality scene.
 * Interleave blocks to limit thermal drift. Exclude warm-up and switch frames.
 * Compare G-buffer bytes against both the reference and a repeated draw.
 * --stress deploys six armies. --advance steps the simulation and pans the
 * camera. Compare that mode across revisions at the same frame sequence.
 * --battlefronts deploys three simultaneous fights. Measure the normal clipped
 * renderer over 330 moving frames after 30 warm-up frames at the center battle.
 * --profile samples upload and draw call sites on two untimed warm-up frames.
 * --images hashes the final composited pixels at regular intervals.
 * --signage draws live signs with repeatable Canvas2D atlas updates. Count buffer
 * submissions for signage and pre-bloom effects separately from texture uploads.
 * --warmup checks pipeline coverage and pixels on repeated match starts in an untimed run.
 * Use separate runs for timings so readback stalls cannot disturb the pipeline.
 */
import { parseArgs } from 'node:util';
import { runInLocalPage, runToolMain } from './cdp-browser.mjs';

async function runInPage(mapId, { stress, advance, battlefronts, profile, images, signage, warmup }) {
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
  if (signage) gl.texElementSubImage2D = undefined; // Avoid asynchronous HTML paints in pixel comparisons.
  const models = createModelLibrary(gl, (ctx, mesh) => {
    const uploaded = uploadMesh(ctx, mesh);
    uploaded.bounds = computeVertexBounds(mesh.vertices, 14);
    return uploaded;
  });
  const renderer = await ComicRenderer.createAsync(canvas, models, { liveSignageEnabled: signage });
  const { matchConfig, deployArmies, deployBattlefronts } = await import('/tools/bench/scenarios.mjs');
  const sim = new Simulation(stress ? matchConfig(6, mapId) : { mapId, seed: 1337 });
  if (stress) {
    if (sim.teams.length !== 6) throw new Error('Stress runs need a six-player map');
    if (battlefronts) deployBattlefronts(sim);
    else deployArmies(sim, 6, 80);
  }
  const initialUnits = sim.units.length;
  renderer.initMap(sim.map);
  for (let i = 0; i < (battlefronts ? 40 : 60); i++) sim.step();
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const prepare = renderer._prepareVisiblePropBatches;
  const coarse = (cam, light) => prepare.call(renderer, cam, light);
  const counters = () => ({
    uploads: 0, bytes: 0, instances: 0, signageBytes: 0, preBloomBytes: 0, signs: 0,
    ...(battlefronts && { terrainVertexBytes: 0, heightFieldBytes: 0 }),
  });
  const counts = counters();
  let terrainCpuMs = 0;
  if (battlefronts) {
    const sync = renderer._syncDynamicTerrain.bind(renderer);
    renderer._syncDynamicTerrain = (state) => {
      const before = counts.bytes;
      const start = performance.now();
      sync(state);
      terrainCpuMs = performance.now() - start;
      counts.terrainVertexBytes = counts.bytes - before;
    };
    const image = gl.texSubImage2D.bind(gl);
    gl.texSubImage2D = (...args) => {
      // The building height field stores two bytes per texel (RG8).
      if (args[8] === renderer.groundLayers.heightFieldPixels) counts.heightFieldBytes += args[4] * args[5] * 2;
      image(...args);
    };
  }
  if (signage) {
    const atlas = renderer.signageAtlas;
    const update = atlas.update.bind(atlas);
    let tick = 0;
    atlas.update = (state, env, time) => update(state, env, time, ++tick * (1000 / 60));
    const signs = renderer._drawSignagePass.bind(renderer);
    renderer._drawSignagePass = (state, camera, time, bounds) => {
      const before = counts.bytes;
      signs(state, camera, time, bounds);
      counts.signageBytes += counts.bytes - before;
      counts.signs += renderer.signagePass.lastQuadCount;
    };
    const effects = renderer._drawEmissiveSpritesAndSmokePass.bind(renderer);
    renderer._drawEmissiveSpritesAndSmokePass = (state, camera, time) => {
      const before = counts.bytes;
      effects(state, camera, time);
      counts.preBloomBytes += counts.bytes - before;
    };
  }
  let sites;
  function attribute(key, amount) {
    const callers = new Error().stack.split('\n').filter((line) => line.includes('/src/'));
    const site = callers.slice(0, 3).map((line) =>
      line.trim().replace(/^at /, '').split(' (')[0].split('.').at(-1)).join(' / ');
    const row = sites[site] ??= { bytes: 0, instances: 0, calls: 0 };
    row[key] += amount;
    row.calls++;
  }
  const upload = gl.bufferSubData.bind(gl);
  gl.bufferSubData = function (target, offset, data, ...range) {
    counts.uploads++;
    const size = data.BYTES_PER_ELEMENT || 1;
    const bytes = range[1] ? range[1] * size : data.byteLength - (range[0] || 0) * size;
    counts.bytes += bytes;
    if (sites) attribute('bytes', bytes);
    upload(target, offset, data, ...range);
  };
  for (const key of ['drawArraysInstanced', 'drawElementsInstanced']) {
    const draw = gl[key].bind(gl);
    gl[key] = (...args) => {
      counts.instances += args.at(-1);
      if (sites) attribute('instances', args.at(-1));
      draw(...args);
    };
  }
  const poses = [
    { targetX: sim.buildings[0].x, targetZ: sim.buildings[0].z, height: 48, yawDeg: 45 },
    { targetX: 192, targetZ: 192, height: 102, yawDeg: 25 },
    { targetX: 202, targetZ: 173, height: 22, yawDeg: 65 },
  ];
  const results = [];
  async function digest(image) {
    const hash = await crypto.subtle.digest('SHA-256', image);
    return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
  }
  if (warmup) {
    const { auditWarmup } = await import('/tools/bench/warmup.mjs');
    const cameras = poses.map((pose) => new Camera({ ...pose, aspect: canvas.width / canvas.height }));
    return { mapId, stress, signage, ...await auditWarmup(renderer, sim, cameras, digest) };
  }
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const frameCount = battlefronts ? 360 : 144;
  for (const pose of battlefronts ? [poses[1]] : poses) {
    renderer.ignoreFog = pose !== poses[0];
    const camera = new Camera({ ...pose, aspect: canvas.width / canvas.height });
    const times = [[], []];
    const totals = [counters(), counters()];
    const stats = [];
    const profileSites = profile ? {} : undefined;
    const finalFrames = [];
    const queries = [];
    const terrainTimes = [];
    let peakProjectiles = 0;
    let peakParticles = 0;
    for (let i = 0; i < frameCount; i++) {
      await frame();
      const mode = battlefronts ? 1 : Math.floor(i / 12) % 2;
      const sample = battlefronts ? i >= 30 : i >= 24 && i % 12 >= 2;
      sites = i === 12 || i === 13 ? profileSites : undefined;
      if (advance) {
        if (i % 3 === 0) sim.step();
        camera.jumpTo(pose.targetX + 16 * Math.sin(i / 24), pose.targetZ + 8 * Math.sin(i / 12), true);
      }
      renderer._prepareVisiblePropBatches = mode ? prepare : coarse;
      const q = timer && sample ? gl.createQuery() : null;
      counts.uploads = counts.bytes = counts.instances = 0;
      counts.signageBytes = counts.preBloomBytes = counts.signs = 0;
      if (battlefronts) counts.heightFieldBytes = 0;
      if (q) gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
      const start = performance.now();
      renderer.render(sim, camera, null, 3 + i / 60, advance ? (i % 3) / 3 : 1);
      if (sample) {
        times[mode].push(performance.now() - start);
        if (battlefronts) {
          terrainTimes.push(terrainCpuMs);
          peakProjectiles = Math.max(peakProjectiles, sim.projectiles.length);
          peakParticles = Math.max(peakParticles, renderer._particles.length);
        }
        for (const key of Object.keys(counts)) totals[mode][key] += counts[key];
      }
      if (i % 12 === 11) stats[mode] = { ...counts, ...renderer.getStats() };
      if (q) {
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        queries.push({ q, mode });
      }
      if (images && i % 48 === 36) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        const rgba = new Uint8Array(canvas.width * canvas.height * 4);
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
        finalFrames.push(digest(rgba));
      }
    }
    // Compare all three G-buffer attachments at the *same* animation state,
    // before advancing particles or running any postprocessing.
    const readScene = () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, renderer.gbuffer.fbo);
      const images = [];
      for (let i = 0; i < 3; i++) {
        gl.readBuffer(gl.COLOR_ATTACHMENT0 + i);
        const type = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE);
        const packed = type === gl.UNSIGNED_INT_2_10_10_10_REV;
        const Image = packed ? Uint32Array : type === gl.UNSIGNED_BYTE ? Uint8Array : Float32Array;
        const pixels = new Image(canvas.width * canvas.height * (packed ? 1 : 4));
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, Image === Float32Array ? gl.FLOAT : type, pixels);
        images.push(new Uint8Array(pixels.buffer));
      }
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return images;
    };
    const draw = renderer._drawGBufferPass;
    let differences;
    let control;
    let hashes;
    renderer._drawGBufferPass = function (list, state, cam, time, ui) {
      draw.call(this, list, state, cam, time, ui);
      const first = readScene();
      hashes = Promise.all(first.map(digest));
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
    renderer.render(sim, camera, null, 3 + frameCount / 60, 1);
    renderer._drawGBufferPass = draw;
    const overlayHashes = signage && images ? await Promise.all(readScene().map(digest)) : undefined;
    const error = gl.getError();
    if (error) throw new Error('WebGL error ' + error);

    await frame();
    const gpu = [[], []];
    if (timer && !gl.getParameter(timer.GPU_DISJOINT_EXT)) {
      for (const { q, mode } of queries) {
        if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE))
          gpu[mode].push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      }
    }
    for (const { q } of queries) gl.deleteQuery(q);
    const percentile = (values, p) => values.sort((a, b) => a - b)[Math.ceil(values.length * p) - 1] ?? null;
    const summary = (i) => ({
      ...stats[i],
      ...(battlefronts && {
        measuredFrames: times[i].length,
        initialUnits,
        peakProjectiles,
        peakParticles,
        meanTerrainVertexBytes: totals[i].terrainVertexBytes / times[i].length,
        meanHeightFieldBytes: totals[i].heightFieldBytes / times[i].length,
        p95TerrainCpuMs: percentile(terrainTimes, 0.95),
      }),
      meanUploads: totals[i].uploads / times[i].length,
      meanBytes: totals[i].bytes / times[i].length,
      meanInstances: totals[i].instances / times[i].length,
      meanSignageQuads: totals[i].signs / times[i].length,
      meanSignageBytes: totals[i].signageBytes / times[i].length,
      meanPreBloomBytes: totals[i].preBloomBytes / times[i].length,
      medianCpuMs: percentile(times[i], 0.5),
      p95CpuMs: percentile(times[i], 0.95),
      medianGpuMs: percentile(gpu[i], 0.5),
      p95GpuMs: percentile(gpu[i], 0.95),
      gpuSamples: gpu[i].length,
    });
    results.push({ pose, tick: sim.tick, units: sim.units.length, coarse: battlefronts ? undefined : summary(0), clipped: summary(1),
      control, differences, hashes: await hashes, overlayHashes, finalFrames: images ? await Promise.all(finalFrames) : undefined, profileSites });
  }
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  return { mapId, stress, advance, ...(battlefronts && { battlefronts }), signage, browser: navigator.userAgent, renderer: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
    graphics: renderer.graphics, results };
}

runToolMain(async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      stress: { type: 'boolean', default: false },
      battlefronts: { type: 'boolean', default: false },
      advance: { type: 'boolean', default: false },
      profile: { type: 'boolean', default: false },
      images: { type: 'boolean', default: false },
      signage: { type: 'boolean', default: false },
      warmup: { type: 'boolean', default: false },
    },
  });
  if (positionals.length > 1) throw new Error('Expected a single map ID');
  if (values.battlefronts) {
    values.stress = true;
    values.advance = true;
  }
  if (values.warmup && (values.images || values.profile || values.advance)) {
    throw new Error('Warmup runs its own camera and image checks. Use only --stress or --signage with it.');
  }
  const data = await runInLocalPage(runInPage, positionals[0] || (values.stress ? 'helios_commons' : 'rustbasin'), values);
  console.log(JSON.stringify(data, null, 2));
  if (values.warmup) return;
  if (data.results.some((row) => row.differences[1] !== 0)) {
    throw new Error('Clipping changed the normal/depth/object ID attachment');
  }
});
