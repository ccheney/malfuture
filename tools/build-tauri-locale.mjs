#!/usr/bin/env bun
/**
 * Build a single-locale slim Tauri v2 desktop bundle (`bun run tauri:build:locale <locale> [extra tauri args...]`).
 *
 * Sets `MALFUTURE_BUNDLE_LOCALE=<locale>` so Vite prunes non-target voice packs/locales
 * and Rust bakes the locale into the desktop binary, while merging
 * `src-tauri/locales/tauri.<locale>.conf.json` for localized window titles, bundle
 * descriptions, and per-locale signed updater endpoints (`latest-<locale>.json`).
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const SUPPORTED_LOCALES = ['en', 'zh-CN', 'ru', 'de', 'es', 'ko', 'ja', 'uk'];
const [localeArg, ...extraArgs] = process.argv.slice(2);

if (!localeArg || !SUPPORTED_LOCALES.includes(localeArg)) {
  console.error(`Usage: bun tools/build-tauri-locale.mjs <${SUPPORTED_LOCALES.join('|')}> [tauri build args...]`);
  process.exit(1);
}

const rootDir = resolve(import.meta.dirname, '..');
const localeConf = resolve(rootDir, `src-tauri/locales/tauri.${localeArg}.conf.json`);
if (!existsSync(localeConf)) {
  console.error(`Missing Tauri locale config: ${localeConf}`);
  process.exit(1);
}

const cmd = ['tauri', 'build', '--config', localeConf, ...extraArgs];
const res = spawnSync('bunx', ['--bun', ...cmd], {
  cwd: rootDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    MALFUTURE_BUNDLE_LOCALE: localeArg,
  },
});

process.exit(res.status ?? 1);
