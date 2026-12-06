#!/usr/bin/env node
/**
 * Match intro frame-time record (#111).
 *
 * Plays the full 10 s match intro on each map in headless Chrome over CDP (zero npm dependencies) and records,
 * for every frame the intro is on screen:
 *   - GPU time: an `EXT_disjoint_timer_query_webgl2` `TIME_ELAPSED` query around each frame callback, summed per
 *     frame. Frames with a disjoint result are dropped.
 *   - CPU time spent in the frame callbacks.
 *   - The gap to the previous delivered frame. Headless Chrome paces frames itself, so this gap is reported but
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

import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_MAPS = ['rustbasin', 'blackout_megaplex', 'maglev_ringline', 'bridgehead', 'nomad_badlands'];
const BUDGET_MS = 16.7;

function parseArgs(argv) {
  const opts = { maps: DEFAULT_MAPS, width: 1280, height: 720, url: null, chrome: null, json: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[++i];
    };
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--maps')
      opts.maps = next()
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    else if (arg === '--width') opts.width = Number(next()) || 1280;
    else if (arg === '--height') opts.height = Number(next()) || 720;
    else if (arg === '--url') opts.url = next().replace(/\/+$/, '');
    else if (arg === '--chrome') opts.chrome = next();
    else if (arg === '--json') opts.json = path.resolve(next());
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

function findChromeBinary(explicitPath) {
  const candidates = [
    explicitPath,
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find((c) => existsSync(c)) ?? null;
}

async function getFreePort() {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function startViteDevServer(port) {
  const viteBin = path.resolve(ROOT, 'node_modules/vite/bin/vite.js');
  const proc = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  proc.stdout.on('data', (d) => (logs += d.toString()));
  proc.stderr.on('data', (d) => (logs += d.toString()));
  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error(`Vite dev server exited early (${proc.exitCode}):\n${logs}`);
    try {
      if ((await fetch(url)).ok) return { url, proc };
    } catch {
      // Wait for the server socket
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  proc.kill('SIGTERM');
  throw new Error(`Timed out waiting for Vite dev server on ${url}:\n${logs}`);
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
    ws.addEventListener('close', () => {
      for (const { reject } of this.pending.values()) reject(new Error('CDP WebSocket closed'));
      this.pending.clear();
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation error');
    }
    return res.result?.value;
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // Ignore
    }
  }
}

async function launchChromeCdp(chromePath, width, height) {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'malfuture-intro-frames-'));
  const proc = spawn(
    chromePath,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      `--window-size=${width},${height}`,
      '--mute-audio',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );
  let stderr = '';
  const browserWsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out launching Chrome:\n${stderr}`)), 15000);
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited (${code}) before DevTools was ready:\n${stderr}`));
    });
  });
  const httpBase = browserWsUrl.replace(/^ws:\/\//, 'http://').replace(/\/devtools\/browser\/.*$/, '');
  const targets = await fetch(`${httpBase}/json/list`).then((r) => r.json());
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  if (!pageTarget?.webSocketDebuggerUrl) throw new Error('No debuggable Chrome page target found');
  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const cdp = new CdpClient(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const userAgent = (await cdp.send('Browser.getVersion')).userAgent;
  const cleanup = async () => {
    cdp.close();
    if (proc.exitCode === null) proc.kill('SIGKILL');
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  };
  return { cdp, cleanup, userAgent };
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
            f = { ts, cpuMs: 0, queries: [], stage: intro.stage, level: m.perfGovernor ? m.perfGovernor.level : null };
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
  const at = (p) => v[Math.min(v.length - 1, Math.floor(p * (v.length - 1)))];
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
    window.__introFrames.recording = true;
    window.__MALFUTURE__.startSkirmish({ mapId: ${JSON.stringify(mapId)} });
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
      frames: st.frames.map((f) => ({ ts: f.ts, cpuMs: f.cpuMs, gpuMs: f.gpuDone && !f.disjoint ? f.gpuMs : null, disjoint: Boolean(f.disjoint), stage: f.stage, level: f.level })),
    };
  })()`);
}

function summarize(mapId, raw) {
  const frames = raw.frames;
  const label = (f, i) => `frame ${i} (${f.stage})`;
  const gaps = [];
  const gapLabels = [];
  for (let i = 1; i < frames.length; i++) {
    gaps.push(frames[i].ts - frames[i - 1].ts);
    gapLabels.push(label(frames[i], i));
  }
  const gpuFrames = frames.map((f, i) => ({ f, i })).filter(({ f }) => f.gpuMs !== null);
  const levels = frames.map((f) => f.level).filter((l) => l !== null);
  return {
    mapId,
    mapSeed: raw.mapSeed,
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
      chromeSession = await launchChromeCdp(chromePath, opts.width, opts.height);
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
      console.error(`${mapId}: ${sum.frames} frames, GPU median ${sum.gpu?.median.toFixed(2)} ms`);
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
      console.log(`| | | | | frame gap | ${fmt(r.gap)} |`);
    }
    if (opts.json) {
      await fs.writeFile(opts.json, JSON.stringify({ userAgent, glRenderer, results }, null, 2) + '\n');
    }
  } finally {
    if (chromeSession) await chromeSession.cleanup();
    if (viteServer) viteServer.proc.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
