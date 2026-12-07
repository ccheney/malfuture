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

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ROOT,
  cleanupSessionResources,
  findChromeBinary,
  getFreePort,
  launchChromeCdp,
  parseCliArgs,
  runToolMain,
  startViteDevServer,
} from './cdp-browser.mjs';

function parseArgs(argv) {
  return parseCliArgs(
    argv,
    {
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
    },
    (arg, next, opts) => {
      if (arg === '--out' || arg === '-o') opts.out = path.resolve(next());
      else if (arg === '--maps' || arg === '-m')
        opts.maps = next()
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      else if (arg === '--seed') opts.seed = Number(next());
      else if (arg === '--tod') opts.tod = Number(next());
      else if (arg === '--width') opts.width = Math.max(980, Number(next()) || 1280);
      else if (arg === '--height') opts.height = Math.max(560, Number(next()) || 720);
      else if (arg === '--hud') opts.hud = true;
      else if (arg === '--port') opts.port = Number(next()) || 0;
      else return false;
      return true;
    }
  );
}

async function waitForReviewReady(cdp) {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    const ready = await cdp.eval(`(() => {
      const api = window.__MALFUTURE__;
      if (!api || !api.review || !api.getSim?.()) return false;
      return api.review.getPoses().length > 0;
    })()`);
    if (ready) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for dev review mode (__MALFUTURE__.review) to initialize');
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

    chromeSession = await launchChromeCdp(chromePath, opts.width, opts.height, 'malfuture-review-chrome-');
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

    const allPresetIds = await cdp.eval(`window.__MALFUTURE__.review.getPresetMapIds()`);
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
        const poses = window.__MALFUTURE__.review.loadMap(${JSON.stringify({
          mapId,
          seed: opts.seed,
          timeOfDay: opts.tod,
          hideHud: !opts.hud,
        })});
        const summary = window.__MALFUTURE__.getStateSummary();
        return { poses, mapSeed: summary?.mapSeed ?? null };
      })()`);

      const poses = loadResult.poses || [];
      const capturedPoses = [];

      for (const pose of poses) {
        await cdp.eval(`(async () => {
          window.__MALFUTURE__.review.applyPose(${JSON.stringify(pose.id)});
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
    await cleanupSessionResources(chromeSession, viteServer);
  }
}

runToolMain(main);
