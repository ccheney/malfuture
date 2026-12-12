#!/usr/bin/env node
/**
 * Match intro frame-time record (#111).
 *
 * Plays the full 10 s match intro on each map in headless Chrome over CDP (zero npm dependencies) and records,
 * for every frame the intro is on screen:
 *   - GPU time: an `EXT_disjoint_timer_query_webgl2` `TIME_ELAPSED` query around each frame callback, summed per
 *     frame. Frames with a disjoint result are dropped.
 *   - CPU time spent in the frame callbacks.
 *   - The gap between callbacks and between RAF timestamps. Synchronous match setup can leave the first
 *     callback with a stale timestamp. Headless Chrome paces frames itself, so this gap is reported but
 *     does not decide the row.
 *   - The PerfGovernor level, read back every frame (the governor is switched off, so it must stay 0).
 *
 * The row is met when GPU and CPU time per frame stay under 16.7 ms. The page is left with the splash dismissed
 * by a real (CDP) key press, intro mode `always`, quality `high`, PerfGovernor off.
 *
 * Usage:
 *   node tools/measure-intro-frames.mjs
 *   node tools/measure-intro-frames.mjs --maps rustbasin,blackout_megaplex --json out.json
 *   node tools/measure-intro-frames.mjs --url http://127.0.0.1:5173
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  cleanupSessionResources,
  findChromeBinary,
  getFreePort,
  launchChromeCdp,
  parseCliArgs,
  runToolMain,
  startViteDevServer,
} from './cdp-browser.mjs';

const DEFAULT_MAPS = ['rustbasin', 'blackout_megaplex', 'maglev_ringline', 'bridgehead', 'nomad_badlands'];
const BUDGET_MS = 16.7;

function parseArgs(argv) {
  return parseCliArgs(
    argv,
    { maps: DEFAULT_MAPS, width: 1280, height: 720, url: null, chrome: null, json: null, help: false },
    (arg, next, opts) => {
      if (arg === '--maps')
        opts.maps = next()
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      else if (arg === '--width') opts.width = Number(next()) || 1280;
      else if (arg === '--height') opts.height = Number(next()) || 720;
      else if (arg === '--json') opts.json = path.resolve(next());
      else return false;
      return true;
    }
  );
}

/**
 * Runs in the page before its own scripts. Captures the game canvas's WebGL2 context and wraps
 * requestAnimationFrame so each frame callback during the intro is timed on the CPU and enclosed in a
 * TIME_ELAPSED query.
 */
const PAGE_INSTRUMENT = `(() => {
  localStorage.setItem('malfuture.introSettings.v1', JSON.stringify({ matchIntroMode: 'always', resetCameraAtStart: false, visitedMapIds: [] }));
  const st = (window.__introFrames = { gl: null, ext: null, recording: false, queryOpen: false, frames: [], byTs: new Map(), renderer: null });
  const origGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, attrs) {
    const ctx = origGetContext.call(this, type, attrs);
    if (type === 'webgl2' && ctx && !st.gl && this.id === 'game-canvas') {
      st.gl = ctx;
      for (const name of ['compileShader', 'linkProgram']) {
        const original = ctx[name].bind(ctx);
        ctx[name] = (...args) => {
          if (st.recording) st.shaders[st.returned ? 'intro' : 'setup'][name]++;
          return original(...args);
        };
      }
      st.ext = ctx.getExtension('EXT_disjoint_timer_query_webgl2');
      const dbg = ctx.getExtension('WEBGL_debug_renderer_info');
      st.renderer = dbg ? ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER);
    }
    return ctx;
  };
  const resolvePending = () => {
    const { gl, ext } = st;
    if (!gl || !ext || st.queryOpen) return;
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
    for (const f of st.frames) {
      if (f.gpuDone) continue;
      if (disjoint) {
        f.disjoint = true;
      }
      let done = true;
      for (const q of f.queries) {
        if (q.ns !== undefined) continue;
        if (!gl.getQueryParameter(q.query, gl.QUERY_RESULT_AVAILABLE)) {
          done = false;
          continue;
        }
        q.ns = gl.getQueryParameter(q.query, gl.QUERY_RESULT);
        gl.deleteQuery(q.query);
      }
      if (done) {
        f.gpuDone = true;
        f.gpuMs = f.queries.reduce((s, q) => s + q.ns, 0) / 1e6;
        f.queries = [];
      }
    }
  };
  window.__introFrames.resolvePending = resolvePending;
  const origRaf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) =>
    origRaf((ts) => {
      const api = window.__MALFUTURE__;
      const intro = st.recording && api && api.getIntroState ? api.getIntroState() : null;
      const rec = Boolean(intro && intro.active);
      const { gl, ext } = st;
      let query = null;
      if (rec && gl && ext && !st.queryOpen) {
        query = gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
        st.queryOpen = true;
      }
      const t0 = performance.now();
      try {
        cb(ts);
      } finally {
        const cpu = performance.now() - t0;
        if (query) {
          gl.endQuery(ext.TIME_ELAPSED_EXT);
          st.queryOpen = false;
        }
        if (rec) {
          let f = st.byTs.get(ts);
          if (!f) {
            const m = api.getMetrics ? api.getMetrics() : {};
            f = { ts, entered: t0, cpuMs: 0, queries: [], stage: intro.stage, level: m.perfGovernor ? m.perfGovernor.level : null };
            st.byTs.set(ts, f);
            st.frames.push(f);
          }
          f.cpuMs += cpu;
          if (query) f.queries.push({ query });
        }
        resolvePending();
      }
    });
})();`;

/** Share under budget, median, p95 and max of `values`; `labels[i]` names the frame of `values[i]`. */
function stats(values, labels = []) {
  const v = [...values].sort((a, b) => a - b);
  if (v.length === 0) return null;
  const at = (p) => v[Math.ceil(p * v.length) - 1];
  const maxIdx = values.indexOf(v[v.length - 1]);
  return {
    n: v.length,
    under: v.filter((x) => x < BUDGET_MS).length,
    median: at(0.5),
    p95: at(0.95),
    max: v[v.length - 1],
    maxAt: labels[maxIdx] ?? null,
  };
}

async function waitFor(cdp, expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await cdp.eval(expression)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function pressKey(cdp, key, code, keyCode) {
  for (const type of ['keyDown', 'keyUp']) {
    await cdp.send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode });
  }
}

async function openGame(cdp, baseUrl) {
  await cdp.send('Page.navigate', { url: `${baseUrl}/` });
  await waitFor(cdp, `document.readyState === 'complete'`, 30000, 'page load');
  // Dismiss the boot splash with a real key press, as a player does
  const deadline = Date.now() + 30000;
  while (!(await cdp.eval(`Boolean(window.__MALFUTURE__ && window.__MALFUTURE__.startSkirmish)`))) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for the game hooks');
    await pressKey(cdp, 'Enter', 'Enter', 13);
    await new Promise((r) => setTimeout(r, 400));
  }
}

/** Plays one map's intro in the open page; each map starts a new skirmish, as a player's next match does. */
async function measureMap(cdp, mapId) {
  await cdp.eval(`(() => {
    const st = window.__introFrames;
    st.frames = [];
    st.byTs = new Map();
    return true;
  })()`);
  await cdp.eval(`(() => {
    window.__MALFUTURE__.applySettings({ quality: 'high', perfGovernorEnabled: false });
    const st = window.__introFrames;
    st.shaders = { setup: { compileShader: 0, linkProgram: 0 }, intro: { compileShader: 0, linkProgram: 0 } };
    st.recording = true;
    st.returned = null;
    st.started = performance.now();
    window.__MALFUTURE__.startSkirmish({ mapId: ${JSON.stringify(mapId)} });
    st.returned = performance.now();
    return true;
  })()`);
  await waitFor(cdp, `window.__MALFUTURE__.getIntroState().active`, 15000, `${mapId} intro start`);
  await waitFor(cdp, `!window.__MALFUTURE__.getIntroState().active`, 20000, `${mapId} intro end`);
  // Let the last queries resolve
  await cdp.eval(`(async () => {
    window.__introFrames.recording = false;
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      window.__introFrames.resolvePending();
    }
    return true;
  })()`);
  return await cdp.eval(`(() => {
    const st = window.__introFrames;
    const s = window.__MALFUTURE__.getStateSummary();
    return {
      mapSeed: s ? s.mapSeed : null,
      timerQuery: Boolean(st.ext),
      glRenderer: st.renderer,
      shaders: st.shaders,
      setupMs: st.returned - st.started,
      firstCallbackMs: st.frames.length ? st.frames[0].entered - st.started : null,
      firstTimestampAgeMs: st.frames.length ? st.frames[0].entered - st.frames[0].ts : null,
      frames: st.frames.map((f) => ({ ts: f.ts, entered: f.entered, cpuMs: f.cpuMs,
        gpuMs: f.gpuDone && !f.disjoint ? f.gpuMs : null, disjoint: Boolean(f.disjoint),
        stage: f.stage, level: f.level })),
    };
  })()`);
}

function summarize(mapId, raw) {
  const frames = raw.frames;
  const label = (f, i) => `frame ${i} (${f.stage})`;
  const gaps = [];
  const callbackGaps = [];
  const gapLabels = [];
  for (let i = 1; i < frames.length; i++) {
    gaps.push(frames[i].ts - frames[i - 1].ts);
    callbackGaps.push(frames[i].entered - frames[i - 1].entered);
    gapLabels.push(label(frames[i], i));
  }
  const gpuFrames = frames.map((f, i) => ({ f, i })).filter(({ f }) => f.gpuMs !== null);
  const levels = frames.map((f) => f.level).filter((l) => l !== null);
  return {
    mapId,
    mapSeed: raw.mapSeed,
    shaders: raw.shaders,
    setupMs: raw.setupMs,
    firstCallbackMs: raw.firstCallbackMs,
    firstTimestampAgeMs: raw.firstTimestampAgeMs,
    frames: frames.length,
    stages: [...new Set(frames.map((f) => f.stage))],
    durationMs: frames.length > 1 ? frames[frames.length - 1].ts - frames[0].ts : 0,
    disjointDropped: frames.filter((f) => f.disjoint).length,
    gpu: stats(
      gpuFrames.map(({ f }) => f.gpuMs),
      gpuFrames.map(({ f, i }) => label(f, i))
    ),
    cpu: stats(
      frames.map((f) => f.cpuMs),
      frames.map(label)
    ),
    gap: stats(gaps, gapLabels),
    callbackGap: stats(callbackGaps, gapLabels),
    perfLevel: { min: Math.min(...levels), max: Math.max(...levels) },
  };
}

const fmt = (s) =>
  s
    ? `${((100 * s.under) / s.n).toFixed(2)}% (${s.under}/${s.n}) | ${s.median.toFixed(2)} | ${s.p95.toFixed(2)} | ${s.max.toFixed(2)} | ${s.maxAt}`
    : 'n/a | | | |';

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(`Usage: node tools/measure-intro-frames.mjs [options]
  --maps <ids>      Comma-separated preset IDs (default: ${DEFAULT_MAPS.join(',')})
  --width <px>      Viewport width (default: 1280)
  --height <px>     Viewport height (default: 720)
  --url <baseUrl>   Use an already-running Vite dev server
  --chrome <path>   Explicit Chrome/Chromium binary path
  --json <file>     Also write the per-map summary as JSON`);
    return;
  }
  const chromePath = findChromeBinary(opts.chrome);
  if (!chromePath) throw new Error('Could not find Chrome or Chromium. Pass --chrome <path> or set CHROME_BIN.');

  let viteServer = null;
  let chromeSession = null;
  try {
    let baseUrl = opts.url;
    if (!baseUrl) {
      viteServer = await startViteDevServer(await getFreePort());
      baseUrl = viteServer.url;
    }
    // A fresh browser per map: several matches in one headless page run it out of memory
    const results = [];
    let glRenderer = null;
    let userAgent = null;
    for (const mapId of opts.maps) {
      chromeSession = await launchChromeCdp(chromePath, opts.width, opts.height, 'malfuture-intro-frames-');
      const { cdp } = chromeSession;
      userAgent = chromeSession.userAgent;
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_INSTRUMENT });
      await openGame(cdp, baseUrl);
      const raw = await measureMap(cdp, mapId);
      await chromeSession.cleanup();
      chromeSession = null;
      if (!raw.timerQuery) throw new Error('EXT_disjoint_timer_query_webgl2 is not available in this browser');
      glRenderer = raw.glRenderer;
      const sum = summarize(mapId, raw);
      results.push(sum);
      console.error(`${mapId}: ${sum.frames} frames, setup ${sum.setupMs.toFixed(1)} ms, ` +
        `first callback ${sum.firstCallbackMs?.toFixed(1)} ms (timestamp age ${sum.firstTimestampAgeMs?.toFixed(1)} ms), ` +
        `shader compilations during setup/intro ${sum.shaders.setup.compileShader}/${sum.shaders.intro.compileShader}`);
    }

    console.log(`Browser: ${userAgent}`);
    console.log(`GL renderer: ${glRenderer}`);
    console.log(`Viewport: ${opts.width}x${opts.height}, quality high, PerfGovernor off, intro mode always\n`);
    console.log(
      '| Map | Seed | Frames | PerfGovernor level | Measure | Under 16.7 ms | Median ms | p95 ms | Max ms | Max at |'
    );
    console.log('| :-- | --: | --: | :-- | :-- | --: | --: | --: | --: | :-- |');
    for (const r of results) {
      const lvl = `${r.perfLevel.min}..${r.perfLevel.max}`;
      console.log(`| ${r.mapId} | ${r.mapSeed} | ${r.frames} | ${lvl} | GPU | ${fmt(r.gpu)} |`);
      console.log(`| | | | | CPU | ${fmt(r.cpu)} |`);
      console.log(`| | | | | callback gap | ${fmt(r.callbackGap)} |`);
      console.log(`| | | | | RAF timestamp gap | ${fmt(r.gap)} |`);
    }
    if (opts.json) {
      await fs.writeFile(opts.json, JSON.stringify({ userAgent, glRenderer, results }, null, 2) + '\n');
    }
  } finally {
    await cleanupSessionResources(chromeSession, viteServer);
  }
}

runToolMain(main);
