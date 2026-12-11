#!/usr/bin/env node
/**
 * Captures localized 1600x900 live in-game screenshots for all 8 READMEs:
 *   docs/gameplay.png           (en)
 *   docs/gameplay-zh-CN.png     (zh-CN)
 *   docs/gameplay-ru.png        (ru)
 *   docs/gameplay-de.png        (de)
 *   docs/gameplay-es.png        (es)
 *   docs/gameplay-ko.png        (ko)
 *   docs/gameplay-ja.png        (ja)
 *   docs/gameplay-uk.png        (uk)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ROOT,
  cleanupSessionResources,
  findChromeBinary,
  launchChromeCdp,
  parseCliArgs,
  runToolMain,
} from './cdp-browser.mjs';

const ALL_LOCALES = ['en', 'zh-CN', 'ru', 'de', 'es', 'ko', 'ja', 'uk'];

function parseArgs(argv) {
  return parseCliArgs(
    argv,
    {
      locales: ALL_LOCALES,
      width: 1600,
      height: 900,
      url: 'http://127.0.0.1:5199',
      chrome: null,
    },
    (arg, next, opts) => {
      if (arg === '--locales') {
        opts.locales = next()
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      } else if (arg === '--width') opts.width = Number(next()) || 1600;
      else if (arg === '--height') opts.height = Number(next()) || 900;
      else return false;
      return true;
    }
  );
}

async function waitForApi(cdp) {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    const ok = await cdp.eval(`Boolean(window.__MALFUTURE__ && typeof window.__MALFUTURE__.startSkirmish === 'function')`);
    if (ok) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for window.__MALFUTURE__');
}

async function captureLocale(chromePath, width, height, baseUrl, locale) {
  const chromeSession = await launchChromeCdp(chromePath, width, height, `malfuture-shot-${locale}-`);
  try {
    const { cdp } = chromeSession;
    await cdp.send('Page.navigate', { url: `${baseUrl}/?lang=${encodeURIComponent(locale)}` });
    await waitForApi(cdp);

    const debug = await cdp.eval(`(async () => {
      const api = window.__MALFUTURE__;
      api.applySettings({ matchIntroMode: 'never', dayNightEnabled: true, weatherEnabled: true });
      api.startSkirmish({
        mapId: 'quadrant_megaplex',
        seed: 1337,
        faction: 'ironbloom',
        aiFaction: 'glassbone',
        difficulty: 'hard',
        players: 4,
        startPaused: false,
        immediateAudio: false,
      });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      api.skipIntro();
      api.triggerBattleMusic();

      const sim = api.getSim();
      const t0 = sim.teams[0];
      t0.credits = 7860;
      t0.alloy = 1620;

      // Deep neon cyberpunk night + light rain
      if (sim.dayNight) {
        sim.dayNight.enabled = true;
        sim.dayNight.timeOfDay = 0.87;
      }
      if (sim.weather) {
        sim.weather.enabled = true;
        sim.weather.type = 'rain';
        sim.weather.targetType = 'rain';
        sim.weather.precipIntensity = 0.55;
      }

      // Anchor battle directly beside the player's actual HQ toward the neon skyscrapers
      const hq = (sim.buildings || []).find((b) => b.team === 0 && !b.dead);
      const bx = Number(hq?.x ?? 48);
      const bz = Number(hq?.z ?? 334);
      const hqTx = Number(hq?.tx ?? 22);
      const hqTz = Number(hq?.tz ?? 165);
      const dirX = bx < 192 ? 1 : -1;
      const dirZ = bz < 192 ? 1 : -1;

      // Place key Ironbloom structures in tile coords so unit cards & commander powers unlock
      const placeB = (type, dtx, dtz) => {
        try {
          const b = sim.placeBuilding?.(0, type, hqTx + dtx, hqTz + dtz, true);
          if (b) {
            b.built = true;
            b.buildProgress = 1;
            b.hp = b.maxHp;
          }
          return b;
        } catch {
          return null;
        }
      };
      placeB('power', -5 * dirX, -3 * dirZ);
      placeB('power', -5 * dirX, 4 * dirZ);
      placeB('factory', 6 * dirX, -2 * dirZ);
      placeB('radar', 2 * dirX, -6 * dirZ);
      placeB('tech', -3 * dirX, 6 * dirZ);
      placeB('turret', 10 * dirX, 3 * dirZ);
      placeB('turret', 9 * dirX, 8 * dirZ);

      // Spawn a vibrant battle right on the illuminated streets beside HQ
      const cx = bx + 16 * dirX;
      const cz = bz + 14 * dirZ;
      const spawn = (team, type, dx, dz) => {
        try {
          return sim.spawnUnit(team, type, cx + dx, cz + dz);
        } catch {
          return null;
        }
      };
      const allies = [
        spawn(0, 'scout', -5 * dirX, -3 * dirZ),
        spawn(0, 'scout', -2 * dirX, 4 * dirZ),
        spawn(0, 'tank', -7 * dirX, 1 * dirZ),
        spawn(0, 'tank', -4 * dirX, -5 * dirZ),
        spawn(0, 'heavy', -8 * dirX, 5 * dirZ),
        spawn(0, 'artillery', -11 * dirX, 0),
        spawn(0, 'drone_carrier', -6 * dirX, 8 * dirZ),
      ].filter(Boolean);

      const enemies1 = [
        spawn(1, 'tank', 7 * dirX, -2 * dirZ),
        spawn(1, 'tank', 10 * dirX, 2 * dirZ),
        spawn(1, 'heavy', 8 * dirX, -5 * dirZ),
        spawn(1, 'scout', 4 * dirX, -3 * dirZ),
        spawn(1, 'gunship', 6 * dirX, 4 * dirZ),
      ].filter(Boolean);

      const enemies2 = [
        spawn(2, 'tank', 2 * dirX, 9 * dirZ),
        spawn(2, 'heavy', 6 * dirX, 11 * dirZ),
        spawn(2, 'infantry', 1 * dirX, 7 * dirZ),
        spawn(2, 'infantry', 5 * dirX, 7 * dirZ),
      ].filter(Boolean);

      for (const u of allies) {
        u.targetPos = { x: cx + 7 * dirX, z: cz + 1 * dirZ };
        u.attackMove = true;
      }
      for (const u of [...enemies1, ...enemies2]) {
        u.targetPos = { x: cx - 6 * dirX, z: cz };
        u.attackMove = true;
      }

      // Step simulation ~2.5s so fog reveals, tracers fly, explosions pop, and alerts trigger
      for (let i = 0; i < 50; i++) {
        sim.step(0.05);
      }

      // Cancel any opening cameraGlide and snap directly onto the illuminated HQ + neon battle plaza
      const camX = bx + 10 * dirX;
      const camZ = bz + 8 * dirZ;
      api.review?.applyPose({
        id: 'readme-hero',
        targetX: camX,
        targetZ: camZ,
        height: 44,
        yawDeg: 45,
        timeOfDay: 0.87,
      });
      api.review?.exit();
      // Wait for any opening camera glide to finish so jumpCamera snaps cleanly onto the active battle
      await new Promise((r) => setTimeout(r, 2200));
      api.jumpCamera(camX, camZ);

      const vehTab = document.querySelector('[data-tab="vehicles"], #tab-vehicles');
      if (vehTab instanceof HTMLElement) vehTab.click();

      api.showHoloTransmission({ cue: 'under_attack', faction: 'ironbloom' });

      const ftueDismiss = document.querySelector('#ftue-dismiss-btn, .ftue-dismiss');
      if (ftueDismiss instanceof HTMLElement) ftueDismiss.click();

      for (let f = 0; f < 10; f++) {
        await new Promise((r) => requestAnimationFrame(r));
      }
      api.jumpCamera(camX, camZ);
      for (let f = 0; f < 6; f++) {
        await new Promise((r) => requestAnimationFrame(r));
      }
      return {
        bx,
        bz,
        camTarget: [camX, camZ],
        tod: sim.dayNight?.timeOfDay,
        bCount: sim.buildings.length,
        uCount: sim.units.length,
        cinLocked: Boolean(sim.isCinematicLocked?.()),
      };
    })()`);

    await new Promise((r) => setTimeout(r, 250));
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(data, 'base64');
    const outName = locale === 'en' ? 'gameplay.png' : `gameplay-${locale}.png`;
    const outPath = path.join(ROOT, 'docs', outName);
    await fs.writeFile(outPath, buf);
    console.log(`Captured ${locale} -> docs/${outName} (${(buf.length / 1024).toFixed(0)} KB)`, JSON.stringify(debug));
  } finally {
    await cleanupSessionResources(chromeSession, null);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const chromePath = findChromeBinary(opts.chrome);
  if (!chromePath) {
    throw new Error('Could not find Chrome or Chromium binary.');
  }
  for (const locale of opts.locales) {
    await captureLocale(chromePath, opts.width, opts.height, opts.url, locale);
  }
}

runToolMain(main);
