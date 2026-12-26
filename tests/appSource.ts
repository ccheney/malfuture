import { readFileSync } from 'node:fs';

/** Wiring assertions covering more than one part of the browser session. */
export const appSource = [
  'mount',
  'matchLifecycle',
  'multiplayerSession',
  'commandHandlers',
  'replayFiles',
  'audioBridge',
  'frameLoop',
]
  .map((name) => readFileSync(new URL(`../src/app/${name}.ts`, import.meta.url), 'utf8'))
  .join('\n');
