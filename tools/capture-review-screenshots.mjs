#!/usr/bin/env node
/**
 * Dev-only fixed-pose phase-review screenshot runner (Issue #37).
 *
 * Launches a local Vite dev server (unless `--url` is given), opens the dev review URL
 * in headless Chrome/Chromium via CDP (zero external npm dependencies), and captures
 * all fixed poses (`night_overview`, `spawn_*`, `outskirts_*`, `structure_*`, `scene_*`) across all 21 map presets.
 *
 * Framing is fixed: two runs on one build give the same camera poses (the manifest records them).
 * Pixels are not: traffic, particles and weather keep animating, so two runs do not give the same
 * bytes. The manifest therefore stores no image hash, and sets are compared by eye.
 *
 * The default output folder `.review-screenshots/` is git-ignored. Never commit the images.
 *
 * Usage:
 *   node tools/capture-review-screenshots.mjs --out /tmp/screenshots-before
 *   node tools/capture-review-screenshots.mjs --out /tmp/out --maps rustbasin,blackout_megaplex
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

function parseArgs(argv) {
  const opts = {
    out: path.resolve(ROOT, '.review-screenshots'),
    maps: null,
    seed: undefined,
    tod: 0.85,
    width: 1280,
    height: 720,
    hud: false,
    url: null,
    port: 0,
    chrome: null,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[++i];
    };
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--out' || arg === '-o') opts.out = path.resolve(next());
    else if (arg === '--maps' || arg === '-m') opts.maps = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg === '--seed') opts.seed = Number(next());
    else if (arg === '--tod') opts.tod = Number(next());
    else if (arg === '--width') opts.width = Math.max(980, Number(next()) || 1280);
    else if (arg === '--height') opts.height = Math.max(560, Number(next()) || 720);
    else if (arg === '--hud') opts.hud = true;
    else if (arg === '--url') opts.url = next().replace(/\/+$/, '');
    else if (arg === '--port') opts.port = Number(next()) || 0;
    else if (arg === '--chrome') opts.chrome = next();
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
    '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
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
  proc.stdout.on('data', (d) => {
    logs += d.toString();
  });
  proc.stderr.on('data', (d) => {
    logs += d.toString();
  });

  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`Vite dev server exited early (${proc.exitCode}):\n${logs}`);
    }
    try {
      const res = await fetch(url);
      if (res.ok) return { url, proc };
    } catch {
      // Wait for server socket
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
      for (const { reject } of this.pending.values()) {
        reject(new Error('CDP WebSocket closed'));
      }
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
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      const text = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation error';
      throw new Error(text);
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
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'malfuture-review-chrome-'));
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
  if (!pageTarget?.webSocketDebuggerUrl) {
    throw new Error('No debuggable Chrome page target found');
  }

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  const cdp = new CdpClient(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const cleanup = async () => {
    cdp.close();
    if (proc.exitCode === null) proc.kill('SIGKILL');
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  };

  return { cdp, cleanup };
}

async function waitForReviewReady(cdp) {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    const ready = await cdp.eval(`(() => {
      const api = window.__POSTFLESH__;
      if (!api || !api.review || !api.getSim?.()) return false;
      return api.review.getPoses().length > 0;
    })()`);
    if (ready) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for dev review mode (__POSTFLESH__.review) to initialize');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(`Usage: node tools/capture-review-screenshots.mjs [options]
  --out <dir>       Output directory (default: .review-screenshots)
  --maps <ids>      Comma-separated preset IDs (default: all 21 presets)
  --seed <int>      Seed override (default: game default 1337 / resolveMapSeed)
  --tod <0..1>      Time of day (default: 0.85 night)
  --width <px>      Viewport width (default: 1280)
  --height <px>     Viewport height (default: 720)
  --hud             Keep HUD visible instead of hiding overlays
  --url <baseUrl>   Use already-running Vite dev server
  --port <port>     Port for spawned Vite dev server
  --chrome <path>   Explicit Chrome/Chromium binary path`);
    return;
  }

  const chromePath = findChromeBinary(opts.chrome);
  if (!chromePath) {
    throw new Error('Could not find Chrome or Chromium binary. Pass --chrome <path> or set CHROME_BIN.');
  }

  let viteServer = null;
  let chromeSession = null;
  const startedAt = Date.now();

  try {
    let baseUrl = opts.url;
    if (!baseUrl) {
      const port = opts.port || (await getFreePort());
      viteServer = await startViteDevServer(port);
      baseUrl = viteServer.url;
    }

    chromeSession = await launchChromeCdp(chromePath, opts.width, opts.height);
    const { cdp } = chromeSession;

    const firstMap = opts.maps?.[0] || 'rustbasin';
    const query = new URLSearchParams({
      review: '1',
      map: firstMap,
      tod: String(opts.tod),
      hud: opts.hud ? '1' : '0',
    });
    if (opts.seed !== undefined && Number.isFinite(opts.seed)) {
      query.set('seed', String(opts.seed >>> 0));
    }

    await cdp.send('Page.navigate', { url: `${baseUrl}/?${query.toString()}` });
    await waitForReviewReady(cdp);

    const allPresetIds = await cdp.eval(`window.__POSTFLESH__.review.getPresetMapIds()`);
    const targetMaps = opts.maps && opts.maps.length > 0 ? opts.maps : allPresetIds;

    await fs.mkdir(opts.out, { recursive: true });
    const manifest = {
      generatedAt: new Date().toISOString(),
      viewport: { width: opts.width, height: opts.height, deviceScaleFactor: 1 },
      timeOfDay: opts.tod,
      seedOverride: opts.seed ?? null,
      hideHud: !opts.hud,
      mapCount: targetMaps.length,
      maps: {},
    };

    let totalShots = 0;
    for (let mi = 0; mi < targetMaps.length; mi++) {
      const mapId = targetMaps[mi];
      const mapDir = path.join(opts.out, mapId);
      await fs.mkdir(mapDir, { recursive: true });

      const loadResult = await cdp.eval(`(() => {
        const poses = window.__POSTFLESH__.review.loadMap(${JSON.stringify({
          mapId,
          seed: opts.seed,
          timeOfDay: opts.tod,
          hideHud: !opts.hud,
        })});
        const summary = window.__POSTFLESH__.getStateSummary();
        return { poses, mapSeed: summary?.mapSeed ?? null };
      })()`);

      const poses = loadResult.poses || [];
      const capturedPoses = [];

      for (const pose of poses) {
        await cdp.eval(`(async () => {
          window.__POSTFLESH__.review.applyPose(${JSON.stringify(pose.id)});
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
        })()`);

        const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
        const buf = Buffer.from(data, 'base64');
        const filename = `${pose.id}.png`;
        const filePath = path.join(mapDir, filename);
        await fs.writeFile(filePath, buf);

        capturedPoses.push({
          ...pose,
          file: path.join(mapId, filename),
          bytes: buf.length,
        });
        totalShots++;
      }

      manifest.maps[mapId] = {
        seed: loadResult.mapSeed,
        poseCount: capturedPoses.length,
        poses: capturedPoses,
      };
      console.log(`[${mi + 1}/${targetMaps.length}] ${mapId} (seed=${loadResult.mapSeed}): ${capturedPoses.length} poses`);
    }

    manifest.totalScreenshots = totalShots;
    await fs.writeFile(path.join(opts.out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log(`Captured ${totalShots} screenshots across ${targetMaps.length} maps in ${elapsedSec}s -> ${opts.out}`);
  } finally {
    if (chromeSession) await chromeSession.cleanup();
    if (viteServer) viteServer.proc.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
