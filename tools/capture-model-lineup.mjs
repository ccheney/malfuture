#!/usr/bin/env node
/**
 * Dev-only close-ups of every faction's units and buildings, for comparing art before and after a change.
 *
 *   node tools/capture-model-lineup.mjs --out /tmp/lineup-before
 *   node tools/capture-model-lineup.mjs --out /tmp/x --factions chitin --kinds units --tod 0.85
 *   node tools/capture-model-lineup.mjs --out /tmp/x --shot '{"name":"tank","types":["tank"],"height":9}'
 *   node tools/capture-model-lineup.mjs --out /tmp/x --sheet
 *
 * Combat effects over time, close up and at match zoom, by day and by night:
 *
 *   node tools/capture-model-lineup.mjs --out /tmp/fx-before --effects all
 *   node tools/capture-model-lineup.mjs --out /tmp/x --effects tank,factory --tod 0.35
 *   node tools/capture-model-lineup.mjs --out /tmp/x --effects vortex --times 5,8 --views match --cell 1200x800x1
 *
 * Never commit the images.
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

const list = (value) => value.split(',').map((s) => s.trim()).filter(Boolean);

async function main() {
  const opts = parseCliArgs(
    process.argv.slice(2),
    {
      out: '.review-screenshots/lineup',
      factions: ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'],
      kinds: ['units', 'buildings'],
      tod: null,
      map: 'rustbasin',
      shots: [],
      sheet: false,
      effects: null,
      width: 1600,
      height: 900,
      url: null,
    },
    (arg, next, o) => {
      if (arg === '--out') o.out = next();
      else if (arg === '--factions') o.factions = list(next());
      else if (arg === '--kinds') o.kinds = list(next());
      else if (arg === '--tod') o.tod = list(next()).map(Number);
      else if (arg === '--sheet') o.sheet = true;
      else if (arg === '--effects') o.effects = list(next());
      else if (arg === '--times') o.times = list(next()).map(Number);
      else if (arg === '--views') o.views = list(next());
      else if (arg === '--cell') {
        const [width, height, columns = 1] = next().split('x').map(Number);
        o.cell = { width, height, columns };
      } else if (arg === '--reduced-motion') o.reducedMotion = true;
      else if (arg === '--map') o.map = next();
      else if (arg === '--shot') o.shots.push(JSON.parse(next()));
      else if (arg === '--width') o.width = Number(next());
      else if (arg === '--height') o.height = Number(next());
      else if (arg === '--url') o.url = next();
      else return false;
      return true;
    }
  );
  const chrome = findChromeBinary(null);
  if (!chrome) throw new Error('Could not find Chrome. Set CHROME_BIN.');
  const shots = opts.shots.length
    ? opts.shots
    : opts.factions.flatMap((faction) =>
        opts.kinds.flatMap((kind) =>
          (opts.sheet ? ['sheet'] : (opts.tod ?? [0.35])).map((tod) => ({
            name: `${faction}-${kind}-${tod}`,
            faction,
            kind,
            tod,
            height: kind === 'units' ? 26 : 62,
          }))
        )
      );
  let server = null;
  let session = null;
  try {
    if (!opts.url) server = await startViteDevServer(await getFreePort());
    session = await launchChromeCdp(chrome, opts.width, opts.height, 'malfuture-lineup-chrome-');
    const { cdp } = session;
    await cdp.send('Page.navigate', { url: `${opts.url ?? server.url}/tools/model-lineup.html` });
    const deadline = Date.now() + 90_000;
    while (!(await cdp.eval('typeof window.lineup === "function"').catch(() => false))) {
      const failure = await cdp.eval('window.lineupError').catch(() => null);
      if (failure) throw new Error(failure);
      if (Date.now() > deadline) throw new Error('The lineup page did not load.');
      await new Promise((r) => setTimeout(r, 200));
    }
    await fs.mkdir(opts.out, { recursive: true });
    if (opts.effects) {
      const names = opts.effects.includes('all') ? await cdp.eval('window.effectScenes') : opts.effects;
      for (const scene of names) {
        const { map, times, views, cell, reducedMotion } = opts;
        const shot = { scene, map, faction: opts.factions[0], times, views, cell, reducedMotion };
        const strip = await cdp.eval(
          `window.filmstrip(${JSON.stringify({ ...shot, ...(opts.tod ? { tods: opts.tod } : {}) })})`
        );
        for (const [tod, url] of Object.entries(strip.urls)) {
          const file = path.join(opts.out, `${scene}-${Number(tod) > 0.7 ? 'night' : 'day'}.png`);
          await fs.writeFile(file, Buffer.from(url.split(',')[1], 'base64'));
        }
        console.log(scene, 'quads', strip.quads.join(' '));
      }
      return;
    }
    for (const { name, ...shot } of shots) {
      const result = await cdp.eval(`(async () => {
        await new Promise((r) => requestAnimationFrame(r));
        const result = window.${opts.sheet ? 'sheet' : 'lineup'}(${JSON.stringify({ map: opts.map, ...shot })});
        return { url: document.querySelector('#stage').toDataURL('image/png'), ...result };
      })()`);
      await fs.writeFile(path.join(opts.out, name + '.png'), Buffer.from(result.url.split(',')[1], 'base64'));
      console.log(name, result.types.length, result.missing.length ? 'missing ' + result.missing.join(' ') : '');
      if (result.triangles) console.log('  triangles', JSON.stringify(result.triangles));
    }
  } finally {
    await cleanupSessionResources(session, server);
  }
}

runToolMain(main);
