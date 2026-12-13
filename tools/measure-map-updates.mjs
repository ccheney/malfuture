/**
 * node tools/measure-map-updates.mjs [duel city battle ring late] [--stride 5] [--check-every 128]
 * Use --initial-rows 16 to force the current renderer through buffer growth.
 * Count actual WebGL submissions. Readbacks are deliberately synchronous, so
 * this is a correctness and bandwidth check, never a frame-time benchmark.
 */
import { parseArgs } from 'node:util';
import { runInLocalPage, runToolMain } from './cdp-browser.mjs';

const scenarios = {
  duel: [2, 'rustbasin', 1337, 0, 2400],
  city: [2, 'blackout_megaplex', 31781, 80, 1300],
  battle: [6, 'helios_commons', 31781, 80, 1450],
  ring: [6, 'six_sector_ring', 1337, 0, 4800],
  late: [6, 'helios_commons', 31781, 0, 8400],
};

async function measure(jobs, stride, checkEvery, initialRows) {
  const { TILE_SIZE } = await import('/src/engine/math.ts');
  const { Simulation } = await import('/src/game/simulation.ts');
  const { matchConfig, deployArmies } = await import('/tools/bench/scenarios.mjs');
  const { programsAndBuffersMethods, MAX_CRYSTAL_INSTANCES } = await import('/src/engine/render/programsAndBuffers.ts');
  const { instancedBatchesMethods } = await import('/src/engine/render/instancedBatches.ts');
  if (initialRows > MAX_CRYSTAL_INSTANCES) throw new Error('Initial capacity exceeds the map');
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) throw new Error('WebGL 2 is required');
  const fb = gl.createFramebuffer();
  const digest = async (data) => new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  const totals = {};
  const results = [];
  const sources = new Map();

  // The real update methods own binding and offsets. Observe only their submitted lengths.
  const texUpload = gl.texSubImage2D.bind(gl);
  gl.texSubImage2D = (...args) => {
    const [, , , , width, height, format, type, pixels] = args;
    if (type !== gl.UNSIGNED_BYTE || ![gl.RGBA, gl.RED].includes(format)) throw new Error('Unexpected pixel type');
    sources.get(pixels).add(width * height * (format === gl.RED ? 1 : 4));
    texUpload(...args);
  };
  const bufferUpload = gl.bufferSubData.bind(gl);
  const bind = gl.bindBuffer.bind(gl);
  let activeBuffer;
  gl.bindBuffer = (target, buffer) => {
    activeBuffer = buffer;
    bind(target, buffer);
  };
  gl.bufferSubData = (target, offset, data, ...range) => {
    const size = data.BYTES_PER_ELEMENT;
    sources.get(activeBuffer).add((range[1] || data.length - (range[0] || 0)) * size);
    bufferUpload(target, offset, data, ...range);
  };

  for (const [name, [players, mapId, seed, extra, ticks]] of jobs) {
    const sim = new Simulation({ ...matchConfig(players, mapId, true), seed });
    deployArmies(sim, players, extra);
    const size = sim.map.size;
    const snowSize = sim.snowTrackSize;
    const traffic = {};
    sources.clear();
    function track(key, src) {
      const local = traffic[key] = { calls: 0, bytes: 0 };
      const total = totals[key] ??= { calls: 0, bytes: 0 };
      sources.set(src, { add(n) {
        local.calls++;
        total.calls++;
        local.bytes += n;
        total.bytes += n;
      } });
    }
    function texture(key, src, side, format) {
      track(key, src);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, side, side);
      return tex;
    }
    function buffer(key, data) {
      const vbo = gl.createBuffer();
      track(key, vbo);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
      return vbo;
    }
    const vir = new Float32Array((initialRows ?? MAX_CRYSTAL_INSTANCES) * 8);
    const vol = new Float32Array(vir.length);
    const ctx = {
      ...programsAndBuffersMethods, ...instancedBatchesMethods, gl, mapSize: size, mapWorldSize: size * TILE_SIZE,
      fogTex: texture('fog', sim.fog.texData, size, gl.RGBA8),
      rootTex: texture('roots', sim.crystalSim.rootTexData, size, gl.RGBA8),
      snowTrackTex: texture('snow', sim.snowTrackGrid, snowSize, gl.R8),
      _viridianMesh: {}, _voltaicMesh: {}, crystalInstData: vir, _voltaicInstData: vol,
      _crystalInstVbo: buffer('viridian', vir), _voltaicInstVbo: buffer('voltaic', vol),
    };
    const snow = new Uint8Array(sim.snowTrackGrid.length);
    let snowVersion = -1;
    const hashes = [];
    let draws = 0;
    for (let tick = 0; tick <= ticks; tick++) {
      if (tick) sim.step();
      if (sim.tick !== tick || (sim.gameOver && tick !== ticks)) throw new Error(name + ' ended at ' + tick);
      if (tick % stride && tick !== ticks) continue;
      const x = 192 + 150 * Math.sin(tick / 171);
      const z = 180 + 142 * Math.cos(tick / 85.5);
      ctx._ambientCullBounds = { minX: x - 95, maxX: x + 95, minZ: z - 105, maxZ: z + 105 };
      ctx._updateMapDataTextures(sim);
      ctx._gatherCrystalInstances(sim, sim.time);
      // Snow changes between publications. Compare against the last advertised state at draw time.
      if (snowVersion !== sim.snowTrackVersion) {
        snowVersion = sim.snowTrackVersion;
        snow.set(sim.snowTrackGrid);
      }
      if (draws++ % checkEvery && tick !== ticks) continue;
      const parts = [new Uint8Array(new Uint32Array([tick, ctx.viridianInstCount, ctx.voltaicInstCount]).buffer)];
      function check(key, src, gpu, step = 1) {
        for (let i = 0; i < src.length; i++) {
          if (src[i] !== gpu[i * step]) throw new Error(name + ' tick ' + tick + ' ' + key + ' differs at byte ' + i);
        }
        parts.push(gpu);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      function readTexture(key, tex, src, side, step = 1) {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error(key + ' framebuffer');
        const bytes = new Uint8Array(side * side * 4);
        gl.readPixels(0, 0, side, side, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
        check(key, src, bytes, step);
      }
      readTexture('fog', ctx.fogTex, sim.fog.texData, size);
      readTexture('roots', ctx.rootTex, sim.crystalSim.rootTexData, size);
      readTexture('snow', ctx.snowTrackTex, snow, snowSize, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      function readInstances(key, vbo, src, n) {
        if (!n) return;
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        const bytes = new Uint8Array(n * 32);
        gl.getBufferSubData(gl.ARRAY_BUFFER, 0, bytes);
        check(key, new Uint8Array(src.buffer, src.byteOffset, bytes.length), bytes);
      }
      readInstances('viridian', ctx._crystalInstVbo, ctx.crystalInstData, ctx.viridianInstCount);
      readInstances('voltaic', ctx._voltaicInstVbo, ctx._voltaicInstData, ctx.voltaicInstCount);
      const error = gl.getError();
      if (error || gl.isContextLost()) throw new Error(name + ' WebGL error ' + error);
      const bytes = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
      let offset = 0;
      for (const part of parts) {
        bytes.set(part, offset);
        offset += part.length;
      }
      hashes.push(...await digest(bytes));
    }
    const hash = Array.from(await digest(new Uint8Array(hashes)), (b) => b.toString(16).padStart(2, '0')).join('');
    function capacity(vbo, data) {
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      const bytes = gl.getBufferParameter(gl.ARRAY_BUFFER, gl.BUFFER_SIZE);
      if (bytes !== data.byteLength) throw new Error(name + ' buffer capacity mismatch');
      return bytes / 32;
    }
    const rows = [capacity(ctx._crystalInstVbo, ctx.crystalInstData), capacity(ctx._voltaicInstVbo, ctx._voltaicInstData)];
    results.push({ name, ticks, draws, checks: hashes.length / 32, hash, traffic, rows });
    for (const tex of [ctx.fogTex, ctx.rootTex, ctx.snowTrackTex]) gl.deleteTexture(tex);
    gl.deleteBuffer(ctx._crystalInstVbo);
    gl.deleteBuffer(ctx._voltaicInstVbo);
  }
  gl.deleteFramebuffer(fb);
  return { browser: navigator.userAgent, stride, checkEvery, initialRows: initialRows ?? MAX_CRYSTAL_INSTANCES, totals, results };
}

runToolMain(async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      stride: { type: 'string', default: '1' },
      'check-every': { type: 'string', default: '128' },
      'initial-rows': { type: 'string' },
    },
  });
  const names = positionals.length ? positionals : Object.keys(scenarios);
  const options = [Number(values.stride), Number(values['check-every'])];
  if (values['initial-rows'] !== undefined) options.push(Number(values['initial-rows']));
  if (names.some((key) => !Object.hasOwn(scenarios, key))) throw new Error('Expected ' + Object.keys(scenarios).join(', '));
  if (options.some((n) => !Number.isSafeInteger(n) || n < 1)) throw new Error('Expected positive integers');
  const data = await runInLocalPage(measure, names.map((key) => [key, scenarios[key]]), ...options);
  console.log(JSON.stringify(data, null, 2));
});
