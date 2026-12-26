/**
 * node tools/compare-render.mjs <before checkout> [--scenes base,battle] [--loads 6] [--blocks 8] [--passes] [--check] [--check-frames 120] [--holdout] [--json] [--screenshots directory]
 * Compare the renderer in another checkout against this one, inside a single page.
 *
 * Each build gets its own module graph, WebGL context and seeded simulation. Both draw
 * the same frames, so every timing has a partner with identical content. Blocks run back
 * to back in random order to hold the GPU at a steady clock. A paced run lets it idle
 * between frames, and the clock then moves the timings more than most changes do.
 *
 * One page load can favour either build by 5 to 8% for as long as it lives, whatever the code does.
 * Every load therefore starts a new browser, the builds take turns going first, and the interval
 * resamples whole loads. Judge a change by how the loads agree, not by the number of blocks.
 *
 * Pixels are compared in a browser of their own, and any difference sets exit code 2. Timing blocks
 * leave caches behind that can alter a later scene, even between two copies of the same code.
 * --check runs only that part. It draws two seconds, because a stale row shows only after something falls.
 * --passes estimates what each pass costs by drawing it four extra times and reading the change in
 * wall time. GPU timer queries overlap on tiled GPUs, where the passes add up to several times the
 * frame. Use the plain run to accept or reject a change. --holdout uses scenes kept out of tuning.
 * Pass this checkout as its own "before" to measure the noise floor.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { runInPairedPages, runToolMain } from './cdp-browser.mjs';
import { median, summarizeLoads } from './bench/pairs.mjs';

const scenes = {
  base: { map: 'rustbasin', height: 48, yaw: 45, fog: true },
  wide: { map: 'blackout_megaplex', height: 102, yaw: 25, center: true },
  close: { map: 'blackout_megaplex', height: 22, yaw: 65, center: true },
  battle: { map: 'helios_commons', height: 60, yaw: 35, center: true, fronts: true },
  shroud: { map: 'blackout_megaplex', height: 70, yaw: 15, fog: true, center: true },
  reveal: { map: 'blackout_megaplex', height: 44, yaw: 200, fog: true, center: true, scout: true },
};
const holdout = {
  ring: { map: 'six_sector_ring', height: 48, yaw: 45, fog: true, stress: true, seed: 8675309 },
  ringWide: { map: 'six_sector_ring', height: 102, yaw: 205, center: true, stress: true, seed: 8675309 },
  heliosBase: { map: 'helios_commons', height: 36, yaw: 120, fog: true, seed: 31781, night: true },
  rustEdge: { map: 'rustbasin', height: 56, yaw: 160, fog: true, shift: 34, seed: 4242 },
  rustClose: { map: 'rustbasin', height: 26, yaw: 300, center: true, seed: 99, rain: true },
  // These load the campaign's own scenery on the way in.
  street: { map: 'campaign_narrow_street', height: 40, yaw: 45, center: true, seed: 5 },
  harbor: { map: 'campaign_flooded_harbor', height: 64, yaw: 210, center: true, seed: 6 },
  // States that reuse or rebuild what the renderer keeps between frames.
  relief: { map: 'helios_commons', height: 52, yaw: 80, center: true, fronts: true, seed: 7, relief: { level: 2, shadowSkip: 3, maxPointLights: 12 } },
  restored: { map: 'helios_commons', height: 58, yaw: 215, center: true, fronts: true, seed: 11, loseContext: true },
};

async function runInPage(origins, chosen, { load, blocks, passes, check, checkFrames, screenshots }) {
  const realNow = performance.now.bind(performance);
  const realDate = Date.now;
  let virtual = 1000;
  const frame = () => new Promise((resolve) => setTimeout(resolve, 0));

  const passNames = ['_drawShadowPass', '_drawGBufferPass', '_drawSignagePass', '_drawEmissiveSpritesAndSmokePass',
    '_drawBloomPass', '_drawRayTracePass', '_drawCompositePass', '_drawUnitZoomOutlines', '_drawFxPass'];
  const extra = 4;

  class Side {
    constructor(name, origin) {
      this.name = name;
      this.origin = origin;
    }

    // Render code reads the clock and Math.random. Give both builds the same answers.
    enter(fn) {
      const random = Math.random;
      Math.random = () => this.rng.next();
      performance.now = () => virtual;
      Date.now = () => 1.7e12 + virtual;
      try {
        return fn();
      } finally {
        Math.random = random;
        performance.now = realNow;
        Date.now = realDate;
      }
    }

    async load() {
      const get = (path) => import(this.origin + path);
      const [math, sim, renderer, gl, buffers, models, camera, scenarios] = await Promise.all([
        '/src/engine/math.ts', '/src/game/simulation.ts', '/src/engine/renderer.ts', '/src/engine/gl.ts',
        '/src/engine/render/programsAndBuffers.ts', '/src/assets/models.ts', '/src/engine/camera.ts',
        '/tools/bench/scenarios.mjs',
      ].map(get));
      Object.assign(this, { SeededRNG: math.SeededRNG, Simulation: sim.Simulation, Camera: camera.Camera, scenarios });
      this.rng = new this.SeededRNG(137);
      const canvas = document.createElement('canvas');
      canvas.width = 1920;
      canvas.height = 1080;
      document.body.append(canvas);
      this.canvas = canvas;
      this.gl = gl.createGL(canvas);
      this.gl.texElementSubImage2D = undefined; // Asynchronous HTML paints cannot be compared.
      const upload = (ctx, mesh) => {
        const uploaded = gl.uploadMesh(ctx, mesh, { edges: true });
        uploaded.bounds = buffers.computeVertexBounds(mesh.vertices, 14);
        return uploaded;
      };
      const library = this.enter(() => models.createModelLibrary(this.gl, upload, { campaign: false }));
      this.renderer = await renderer.ComicRenderer.createAsync(canvas, library, {
        liveSignageEnabled: true,
        campaignScenery: () => models.createCampaignScenery(this.gl, upload),
      });
      this.timer = this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
      const atlas = this.renderer.signageAtlas;
      if (atlas) {
        const update = atlas.update.bind(atlas);
        atlas.update = (state, env, time) => update(state, env, time, virtual);
      }
      if (passes) this.repeatable();
    }

    repeatable() {
      this.repeats = {};
      for (const name of passNames) {
        const original = this.renderer[name];
        const side = this;
        this.renderer[name] = function (...args) {
          for (let i = 0; i < (side.repeats[name] ?? 0); i++) original.apply(this, args);
          return original.apply(this, args);
        };
      }
    }

    begin(scene) {
      this.rng = new this.SeededRNG(137);
      this.enter(() => {
        const { matchConfig, deployArmies, deployBattlefronts } = this.scenarios;
        const seed = scene.seed ?? 1337;
        const many = scene.fronts || scene.stress;
        const sim = new this.Simulation(many ? { ...matchConfig(6, scene.map), seed } : { mapId: scene.map, seed });
        if (scene.fronts) deployBattlefronts(sim);
        else if (scene.stress) deployArmies(sim, 6, 80);
        this.sim = sim;
        this.renderer.initMap(sim.map);
        for (let i = 0; i < 60; i++) sim.step();
        this.weather(scene);
        this.renderer.ignoreFog = !scene.fog;
        this.renderer.setPerfRelief(scene.relief ?? {});
        this.x = scene.center ? 192 : sim.buildings[0].x + (scene.shift ?? 0);
        this.z = scene.center ? 192 : sim.buildings[0].z;
        this.camera = new this.Camera({ targetX: this.x, targetZ: this.z, height: scene.height, yawDeg: scene.yaw, aspect: 16 / 9 });
      });
    }

    weather(scene) {
      const { dayNight, weather } = this.sim;
      if (scene.night) dayNight.timeOfDay = 0.9;
      if (scene.rain) Object.assign(weather, { type: 'downpour', precipIntensity: 1, intensity: 1, wetness: 1 });
    }

    // Two draws in three interpolate between ticks, as they do at 60 Hz.
    draw(scene, i) {
      const { sim, camera, renderer } = this;
      this.enter(() => {
        // Drop a scout somewhere new five times a second, so smoke is always being blown away.
        if (scene.scout && i % 12 === 0) Object.assign(sim.units.find((u) => u.team === sim.playerTeam), { x: this.x + 16 * Math.sin(i), z: this.z + 16 * Math.cos(i) });
        if (i % 3 === 0) sim.step();
        this.weather(scene);
        camera.jumpTo(this.x + 10 * Math.sin(i / 24), this.z + 6 * Math.sin(i / 12), true);
        const start = realNow();
        renderer.render(sim, camera, null, 3 + i / 60, (i % 3) / 3);
        this.cpu = realNow() - start;
      });
    }

    async loseContext() {
      const { gl, canvas } = this;
      const extension = gl.getExtension('WEBGL_lose_context');
      const seen = (type) => new Promise((resolve) => canvas.addEventListener(type, () => resolve(), { once: true }));
      const lost = seen('webglcontextlost');
      extension.loseContext();
      await lost;
      await frame();
      const restored = seen('webglcontextrestored');
      this.enter(() => extension.restoreContext());
      await restored;
      for (let i = 0; i < 400 && !this.renderer._shadersReady; i++) await frame();
      this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    }

    // One pixel is enough to wait for the whole queue.
    sync() {
      const { gl } = this;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    }

    pixels() {
      const { gl, canvas, renderer } = this;
      const images = [];
      const buffer = new Uint8Array(canvas.width * canvas.height * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, buffer);
      images.push(buffer);
      gl.bindFramebuffer(gl.FRAMEBUFFER, renderer.gbuffer.fbo);
      for (const texture of [renderer.gbuffer.rt0, renderer.gbuffer.rt1, renderer.gbuffer.rt2]) {
        // Two builds may attach the same targets in another order.
        const at = [0, 1, 2].find((i) => gl.getFramebufferAttachmentParameter(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.FRAMEBUFFER_ATTACHMENT_OBJECT_NAME) === texture);
        gl.readBuffer(gl.COLOR_ATTACHMENT0 + at);
        const type = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE);
        if (type === gl.UNSIGNED_INT_2_10_10_10_REV) {
          // Ten bits a channel in one word. Take it apart so that a difference is a count of steps.
          const words = new Uint32Array(buffer.length / 4);
          gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, type, words);
          const image = new Uint16Array(buffer.length);
          for (let j = 0; j < words.length; j++) {
            const word = words[j];
            image[j * 4] = word & 1023;
            image[j * 4 + 1] = (word >>> 10) & 1023;
            image[j * 4 + 2] = (word >>> 20) & 1023;
            image[j * 4 + 3] = word >>> 30;
          }
          images.push(image);
          continue;
        }
        const byte = type === gl.UNSIGNED_BYTE;
        const image = byte ? new Uint8Array(buffer.length) : new Float32Array(buffer.length);
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, byte ? type : gl.FLOAT, image);
        images.push(byte ? image : new Uint32Array(image.buffer));
      }
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return images;
    }

    async result(q) {
      const { gl } = this;
      for (let i = 0; i < 2000 && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE); i++) await frame();
      const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(q);
      return ms;
    }
  }

  document.body.replaceChildren();
  const before = new Side('before', origins.before);
  const after = new Side('after', origins.after);
  for (const side of load % 2 ? [after, before] : [before, after]) await side.load();
  const layers = ['screen', 'color', 'normal', 'emissive'];
  const results = {};
  let coin = 90210 + load;
  for (const [name, scene] of Object.entries(chosen)) {
    before.begin(scene);
    after.begin(scene);
    const row = { differences: {}, checked: 0 };
    results[name] = row;
    let i = 0;
    const step = (side, index) => {
      virtual = 1000 + index * (1000 / 60);
      side.draw(scene, index);
    };
    for (; i < checkFrames; i++) {
      if (scene.loseContext && i === 6) for (const side of [before, after]) await side.loseContext();
      step(before, i);
      const compare = check && i % 6 === 5;
      const a = compare && before.pixels();
      step(after, i);
      if (compare) {
        const b = after.pixels();
        row.checked++;
        if (screenshots && i+6 >= checkFrames) {
          let error = 0, conspicuous = 0;
          for(let j=0;j<a[0].length;j+=4) {
            const dr=Math.abs(a[0][j]-b[0][j]), dg=Math.abs(a[0][j+1]-b[0][j+1]), db=Math.abs(a[0][j+2]-b[0][j+2]);
            error+=dr+dg+db;
            if(Math.max(dr,dg,db)>16) conspicuous++;
          }
          row.meanRgbError=error/(a[0].length*0.75);
          row.pixelFractionOver16=conspicuous/(a[0].length/4);
          row.images=[a[0],b[0]].map(rgba=>{
            const canvas=document.createElement('canvas');
            canvas.width=before.canvas.width;
            canvas.height=before.canvas.height;
            const ctx=canvas.getContext('2d');
            const pixels=ctx.createImageData(canvas.width,canvas.height);
            const stride=canvas.width*4;
            for(let y=0;y<canvas.height;y++) pixels.data.set(rgba.subarray(y*stride,(y+1)*stride),(canvas.height-1-y)*stride);
            ctx.putImageData(pixels,0,0);
            return canvas.toDataURL().split(',')[1];
          });
        }
        layers.forEach((layer, k) => {
          let count = 0;
          let largest = 0;
          for (let j = 0; j < a[k].length; j++) {
            if (a[k][j] === b[k][j]) continue;
            count++;
            if (k !== 2) largest = Math.max(largest, Math.abs(a[k][j] - b[k][j]));
          }
          if (count) {
            const d = row.differences[layer] ??= { frames: 0, first: i, values: 0, largest: 0 };
            d.frames++;
            d.values += count;
            d.largest = Math.max(d.largest, largest);
          }
        });
      }
      await frame();
    }
    for (const side of [before, after]) {
      const error = side.gl.getError();
      if (error) throw new Error(`WebGL error ${error} in ${side.name}`);
    }
    row.stats = after.renderer.getStats();
    row.statsBefore = before.renderer.getStats();
    row.units = after.sim.units.length;
    if (check) continue;
    const perBlock = 6;
    // One block of consecutive draws from a full queue to an empty one.
    const run = async (side) => {
      // The first draw after a switch refills caches. Leave it out.
      step(side, i);
      side.sync();
      const q = passes ? null : side.gl.createQuery();
      if (q) side.gl.beginQuery(side.timer.TIME_ELAPSED_EXT, q);
      const start = realNow();
      let cpu = 0;
      for (let k = 1; k <= perBlock; k++) {
        step(side, i + k);
        cpu += side.cpu;
      }
      if (q) side.gl.endQuery(side.timer.TIME_ELAPSED_EXT);
      side.sync();
      const wall = realNow() - start;
      await frame();
      return { cpu: cpu / perBlock, wall: wall / perBlock, gpu: q ? (await side.result(q)) / perBlock : null };
    };
    const shuffled = (list) => {
      const out = [...list];
      for (let j = out.length - 1; j > 0; j--) {
        coin = (Math.imul(coin, 1103515245) + 12345) & 0x7fffffff;
        const k = (coin >>> 8) % (j + 1);
        [out[j], out[k]] = [out[k], out[j]];
      }
      return out;
    };
    if (passes) {
      row.passes = Object.fromEntries(['frame', ...passNames].map((pass) => [pass, { before: [], after: [], cpu: [] }]));
      for (let block = -1; block < blocks; block++) {
        for (const side of shuffled([before, after])) {
          const taken = {};
          for (const pass of shuffled(['frame', ...passNames])) {
            side.repeats[pass] = extra;
            taken[pass] = await run(side);
            side.repeats[pass] = 0;
          }
          if (block < 0) continue;
          for (const pass of passNames) {
            row.passes[pass][side.name].push((taken[pass].wall - taken.frame.wall) / extra);
            if (side === after) row.passes[pass].cpu.push((taken[pass].cpu - taken.frame.cpu) / extra);
          }
          row.passes.frame[side.name].push(taken.frame.wall);
          if (side === after) row.passes.frame.cpu.push(taken.frame.cpu);
        }
        i += perBlock + 1;
      }
      continue;
    }
    const measured = { before: { gpu: [], cpu: [], wall: [] }, after: { gpu: [], cpu: [], wall: [] } };
    for (let block = -3; block < blocks; block++) {
      for (const side of shuffled([before, after])) {
        const taken = await run(side);
        if (block >= 0) for (const [key, value] of Object.entries(taken)) measured[side.name][key].push(value);
      }
      i += perBlock + 1;
    }
    row.disjoint = [before, after].some((side) => side.gl.getParameter(side.timer.GPU_DISJOINT_EXT));
    row.measured = measured;
  }
  return { results, renderer: after.gl.getParameter(after.gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? after.gl.RENDERER) };
}

runToolMain(async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      scenes: { type: 'string' },
      loads: { type: 'string', default: '6' },
      blocks: { type: 'string', default: '8' },
      'check-frames': { type: 'string', default: '120' },
      passes: { type: 'boolean', default: false },
      check: { type: 'boolean', default: false },
      holdout: { type: 'boolean', default: false },
      screenshots: { type: 'string' },
      json: { type: 'boolean', default: false },
    },
  });
  if (positionals.length !== 1) throw new Error('Give the checkout to compare against');
  const pool = values.holdout ? holdout : scenes;
  const names = values.scenes?.split(',') ?? Object.keys(pool);
  const all = { ...scenes, ...holdout };
  if (names.some((name) => !Object.hasOwn(all, name))) throw new Error('Choose from ' + Object.keys(all).join(', '));
  const chosen = Object.fromEntries(names.map((name) => [name, all[name]]));
  const timed = values.check ? 0 : values.passes ? 1 : Number(values.loads);
  const [pixels, ...loads] = await runInPairedPages(runInPage, positionals[0], [
    [chosen, { load: 0, check: true, screenshots: Boolean(values.screenshots), checkFrames: Number(values['check-frames']) }],
    ...Array.from({ length: timed }, (_, load) => [
      chosen, { load, blocks: Number(values.blocks), passes: values.passes, check: false, checkFrames: 12 },
    ]),
  ]);
  let changed = false;
  const report = {};
  for (const name of names) {
    const rows = loads.map((data) => data.results[name]);
    const row = { ...rows[0], ...pixels.results[name] };
    if(row.images) {
      await mkdir(values.screenshots, {recursive:true});
      for(const [i, image] of row.images.entries()) {
        await writeFile(join(values.screenshots, name + (i === 0 ? '-before.png' : '-after.png')), Buffer.from(image,'base64'));
      }
      delete row.images;
    }
    if (Object.keys(row.differences).length) changed = true;
    const summary = row.measured && Object.fromEntries(['wall', 'cpu', 'gpu'].map((key) => [key,
      summarizeLoads(rows.map(({ measured }) => ({ before: measured.before[key], after: measured.after[key] })))]));
    report[name] = { ...row, measured: rows.map((r) => r.measured), summary };
    if (values.json) continue;
    const same = Object.keys(row.differences).length ? 'PIXELS DIFFER ' + JSON.stringify(row.differences) : `${row.checked} frames identical`;
    console.log(`\n${name}  ${same}  ${row.units} units  draws ${row.statsBefore.drawCalls} → ${row.stats.drawCalls}  triangles ${row.statsBefore.triangles} → ${row.stats.triangles}${rows.some((r) => r.disjoint) ? '  GPU DISJOINT' : ''}`);
    for (const [key, s] of Object.entries(summary ?? {})) {
      const [low, high] = s.interval;
      console.log(`  ${key.padEnd(6)} ${s.before.toFixed(3)} → ${s.after.toFixed(3)} ms  ${s.percent.toFixed(1)}%  [${low.toFixed(1)}, ${high.toFixed(1)}]  loads ${s.perLoad.map((v) => v.toFixed(1)).join(' ')}`);
    }
    for (const [pass, { before, after, cpu }] of Object.entries(row.passes ?? {})) {
      console.log(`  ${pass.padEnd(36)} ${median(before).toFixed(2)} → ${median(after).toFixed(2)} ms wall  ${median(cpu).toFixed(2)} ms cpu`);
    }
  }
  if (values.json) console.log(JSON.stringify({ renderer: pixels.renderer, scenes: report }, null, 2));
  if (changed) process.exitCode = 2;
});
