// node tools/render-refit-projections.mjs && bun run assets:versions
// Pose the same faction models that ship in the campaign, offline. The
// briefing only loads two small transparent images for the current operation.
import { mkdirSync, writeFileSync } from 'node:fs';
import { runInLocalPage, runToolMain } from './cdp-browser.mjs';
import { renderFormations } from './render-formations.mjs';
import { refitShots } from './refitShots.ts';

runToolMain(async () => {
  const dir = new URL('../assets/campaign/refits/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  const sprites = await runInLocalPage(renderFormations, refitShots, { width: 640, fit: true });
  for (const [name, url] of Object.entries(sprites)) {
    if (!url.startsWith('data:image/webp;base64,')) throw new Error('WebP unavailable for ' + name);
    writeFileSync(new URL(name + '.webp', dir), Buffer.from(url.split(',')[1], 'base64'));
  }
  console.log('Rendered', Object.keys(sprites).length, 'campaign refits.');
});
