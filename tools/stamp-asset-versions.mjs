#!/usr/bin/env bun
/**
 * Writes the versions of this checkout's sounds and pictures into the cache rules of `vercel.json`
 * (`bun run assets:versions`). Run it after changing a file under `assets/`. Until then a browser
 * checks the changed file on every visit.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hashAssets, keptVersions } from '../vite.config.ts';

const root = resolve(import.meta.dirname, '..');
const file = resolve(root, 'vercel.json');
let text = readFileSync(file, 'utf8');
for (const [source, versions] of Object.entries(keptVersions(hashAssets(resolve(root, 'assets'))))) {
  const start = text.indexOf(`"source": ${JSON.stringify(source)}`);
  if (start < 0) throw new Error(`vercel.json has no cache rule for ${source}`);
  const rule = text.slice(start).replace(/("key": "v",\s+"value": )"[^"]*"/, (_, key) => key + JSON.stringify(versions));
  text = text.slice(0, start) + rule;
}
writeFileSync(file, text);
