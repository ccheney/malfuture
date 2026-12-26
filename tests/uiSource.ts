import { readFileSync, readdirSync } from 'node:fs';

/** Wiring assertions span the public controller API and the implementation modules it delegates to. */
export function uiSources(name: 'hud' | 'dialogs' | 'input'): string {
  const domain = name === 'input' ? 'game' : 'ui';
  const folder = new URL(`../src/${domain}/${name}/`, import.meta.url);
  return readdirSync(folder)
    .filter((file) => file.endsWith('.ts'))
    .sort()
    .map((file) => readFileSync(new URL(file, folder), 'utf8'))
    .join('\n');
}
