import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');

export function parseCliArgs(argv, opts, handleOption) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[++i];
    };
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--url') opts.url = next().replace(/\/+$/, '');
    else if (arg === '--chrome') opts.chrome = next();
    else if (!handleOption(arg, next, opts)) throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

export function findChromeBinary(explicitPath) {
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
  return candidates.find((c) => existsSync(c)) ?? null;
}

export async function getFreePort() {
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

// Pass another checkout as root to serve an older build beside this one.
export async function startViteDevServer(port, root = ROOT) {
  const viteBin = path.resolve(ROOT, 'node_modules/vite-plus/bin/vp');
  const proc = spawn(
    process.execPath,
    [viteBin, 'dev', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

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

export class CdpClient {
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

export async function launchChromeCdp(chromePath, width, height, profilePrefix = 'malfuture-cdp-', { uncapped = false } = {}) {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), profilePrefix));
  const proc = spawn(
    chromePath,
    [
      '--headless=new',
      // Opt-in throughput diagnosis only. Normal runs follow the browser's presentation cadence.
      ...(uncapped ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : []),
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
  const userAgent = (await cdp.send('Browser.getVersion')).userAgent;

  const cleanup = async () => {
    cdp.close();
    if (proc.exitCode === null) proc.kill('SIGKILL');
    // Chrome helpers can retain these pipes after the disposable browser exits.
    // Don't keep a finished verification process alive waiting for their EOF.
    proc.stdout.destroy();
    proc.stderr.destroy();
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  };

  return { cdp, cleanup, userAgent };
}

export async function cleanupSessionResources(chromeSession, viteServer) {
  if (chromeSession) await chromeSession.cleanup();
  if (viteServer) viteServer.proc.kill('SIGTERM');
}

export async function waitFor(cdp, expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await cdp.eval(expression)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

export async function pressKey(cdp, key, code, keyCode) {
  for (const type of ['keyDown', 'keyUp']) {
    await cdp.send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode });
  }
}

export async function openGame(cdp, baseUrl) {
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

// A same-origin page with no game loop, so the benchmark owns the simulation,
// renderer and teardown. Only load source modules from our own local dev server.
export function runInLocalPage(fn, ...args) {
  return runIsolatedPage(fn, args, false);
}

export function runInLocalAudioPage(fn, ...args) {
  return runIsolatedPage(fn, args, true);
}

// Serve two checkouts and hand both origins to one page as its first argument.
// The dev server answers cross-origin module requests from other local ports.
// Each argument list runs in a browser of its own, one after another.
export async function runInPairedPages(fn, beforeRoot, argLists) {
  const servers = [];
  try {
    for (const root of [path.resolve(beforeRoot), ROOT]) servers.push(await startViteDevServer(await getFreePort(), root));
    const origins = { before: servers[0].url, after: servers[1].url };
    const results = [];
    for (const args of argLists) results.push(await runInFreshBrowser(servers[1], fn, [origins, ...args]));
    return results;
  } finally {
    for (const server of servers) await cleanupSessionResources(null, server);
  }
}

async function runIsolatedPage(fn, args, unlockAudio) {
  if (!findChromeBinary()) throw new Error('Chrome or Chromium is required. Set CHROME_BIN to its path.');
  const server = await startViteDevServer(await getFreePort());
  try {
    return await runInFreshBrowser(server, fn, args, unlockAudio);
  } finally {
    await cleanupSessionResources(null, server);
  }
}

async function runInFreshBrowser(server, fn, args, unlockAudio = false) {
  const binary = findChromeBinary();
  if (!binary) throw new Error('Chrome or Chromium is required. Set CHROME_BIN to its path.');
  let chrome;
  try {
    chrome = await launchChromeCdp(binary, 1920, 1080);
    const { cdp } = chrome;
    await cdp.send('Page.navigate', { url: server.url + '/robots.txt' });
    for (let i = 0; i < 100; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      if (await cdp.eval("location.pathname === '/robots.txt' && document.readyState === 'complete'")) {
        // A partial checkout can hit Vite's HTML fallback at the same URL.
        // That starts a second simulation and renderer behind the benchmark.
        if (await cdp.eval("document.contentType !== 'text/plain'")) {
          throw new Error('Expected a plain text test page. Include robots.txt in the benchmark checkout.');
        }
        if (unlockAudio) await pressKey(cdp, 'Enter', 'Enter', 13);
        return await cdp.eval('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
      }
    }
    throw new Error('Timed out loading the local test page');
  } finally {
    await cleanupSessionResources(chrome, null);
  }
}

export function runToolMain(mainFn) {
  mainFn().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
