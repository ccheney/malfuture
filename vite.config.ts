import { randomBytes } from 'node:crypto';
import { createReadStream, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import type { Plugin } from 'vite';
import { relative, resolve, sep } from 'node:path';
import { defineConfig } from 'vite-plus';
import { localizeHtmlDocument, localizeManifest } from './src/i18n/buildHtml.js';
import { SUPPORTED_LOCALES, type MessageCatalog, type SupportedLocale } from './src/i18n/types.js';

/** Folders whose `.png` files are source art: only the WebP derivatives beside them ship. */
const PNG_SOURCE_DIRS = ['portraits', 'lobby-bg'];

function resolveBundleLocale(): SupportedLocale | null {
  const raw = (process.env.MALFUTURE_BUNDLE_LOCALE || '').trim();
  if (!raw) return null;
  return (SUPPORTED_LOCALES as readonly string[]).includes(raw) ? (raw as SupportedLocale) : null;
}

/**
 * Decides whether a file under `assets/` is copied into `dist/assets/`.
 * - HUD fonts are imported by the stylesheet, so Vite already emits them hashed; only their
 *   licences are copied, so the .woff2 files do not ship twice.
 * - The 1024 px portrait and lobby-background PNGs are source art; the game loads the WebP files.
 * - When `bundleLocale` is set (slim per-locale Tauri desktop builds), non-target voice locale
 *   folders (`assets/sfx/voices/<other>/`) and non-target OG cards (`assets/og/og-image-<other>.png`)
 *   are excluded so desktop installers only carry the selected language's audio and artwork.
 */
export function shouldCopyStaticAsset(
  src: string,
  assetsDir: string,
  bundleLocale: SupportedLocale | null = null
): boolean {
  const parts = relative(assetsDir, src).split(sep);
  const name = parts[parts.length - 1].toLowerCase();
  if (parts[0] === 'fonts' && name.endsWith('.woff2')) return false;
  if (parts.length > 1 && PNG_SOURCE_DIRS.includes(parts[0]) && name.endsWith('.png')) return false;
  if (bundleLocale) {
    if (parts[0] === 'sfx' && parts[1] === 'voices' && parts.length >= 3) {
      const voiceLocale = parts[2];
      if ((SUPPORTED_LOCALES as readonly string[]).includes(voiceLocale) && voiceLocale !== bundleLocale) {
        return false;
      }
    }
    if (parts[0] === 'og' && parts.length >= 2 && name.startsWith('og-image-') && name.endsWith('.png')) {
      if (parts[1] !== `og-image-${bundleLocale}.png`) {
        return false;
      }
    }
  }
  return true;
}

function readLocaleUiCatalog(rootDir: string, locale: SupportedLocale): MessageCatalog {
  const uiPath = resolve(rootDir, `src/i18n/locales/${locale}/ui.json`);
  if (!existsSync(uiPath)) return {};
  return JSON.parse(readFileSync(uiPath, 'utf8')) as MessageCatalog;
}

function pruneNonBundledLocales(bundleLocale: SupportedLocale | null) {
  return {
    name: 'prune-non-bundled-locales',
    load(id: string) {
      if (!bundleLocale) return null;
      const norm = id.replace(/\\/g, '/');
      const m = /\/src\/i18n\/locales\/([^/]+)\/[^/]+\.json$/.exec(norm);
      if (m && m[1] !== bundleLocale) {
        return '{}';
      }
      return null;
    },
  };
}

function resolveBuildId(command: string): string {
  if (command !== 'build') return 'dev';
  return (
    process.env.MALFUTURE_BUILD_ID ||
    process.env.VERCEL_DEPLOYMENT_ID ||
    `build-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`
  );
}

/**
 * Copies runtime static media (`assets/` audio/images), root metadata files,
 * and a fresh `version.json` deployment stamp into `dist/` so dynamic runtime
 * URLs resolve and live clients detect newly deployed builds automatically.
 */
function copyStaticRuntimeAssets(buildId: string, bundleLocale: SupportedLocale | null) {
  return {
    name: 'copy-static-runtime-assets',
    closeBundle() {
      const rootDir = import.meta.dirname;
      const outDir = resolve(rootDir, 'dist');
      mkdirSync(outDir, { recursive: true });
      const staticAssetsSrc = resolve(rootDir, 'assets');
      const staticAssetsDst = resolve(outDir, 'assets');
      if (existsSync(staticAssetsSrc)) {
        cpSync(staticAssetsSrc, staticAssetsDst, {
          recursive: true,
          force: false,
          filter: (src) => shouldCopyStaticAsset(src, staticAssetsSrc, bundleLocale),
        });
      }
      for (const file of ['manifest.webmanifest', 'robots.txt', 'sitemap.xml']) {
        const src = resolve(rootDir, file);
        if (existsSync(src)) {
          copyFileSync(src, resolve(outDir, file));
        }
      }
      const builtHtmlPath = resolve(outDir, 'index.html');
      const manifestSrcPath = resolve(rootDir, 'manifest.webmanifest');
      const builtHtml = existsSync(builtHtmlPath) ? readFileSync(builtHtmlPath, 'utf8') : null;
      const manifestRaw = existsSync(manifestSrcPath) ? readFileSync(manifestSrcPath, 'utf8') : null;

      if (bundleLocale) {
        // Slim single-locale Tauri desktop build: localize dist/index.html & manifest in-place.
        const catalog = readLocaleUiCatalog(rootDir, bundleLocale);
        if (builtHtml) {
          writeFileSync(
            builtHtmlPath,
            localizeHtmlDocument(builtHtml, bundleLocale, catalog, { rootRelativeAssets: false }),
            'utf8'
          );
        }
        if (manifestRaw) {
          writeFileSync(
            resolve(outDir, 'manifest.webmanifest'),
            localizeManifest(manifestRaw, bundleLocale, catalog),
            'utf8'
          );
        }
      } else if (builtHtml) {
        // Web build: emit pre-rendered per-locale HTML + manifests for Vercel Edge Middleware SEO.
        for (const loc of SUPPORTED_LOCALES) {
          const locDir = resolve(outDir, '_i18n', loc);
          mkdirSync(locDir, { recursive: true });
          const catalog = readLocaleUiCatalog(rootDir, loc);
          writeFileSync(
            resolve(locDir, 'index.html'),
            localizeHtmlDocument(builtHtml, loc, catalog, {
              rootRelativeAssets: true,
              manifestHref: `/_i18n/${loc}/manifest.webmanifest`,
            }),
            'utf8'
          );
          if (manifestRaw) {
            writeFileSync(resolve(locDir, 'manifest.webmanifest'), localizeManifest(manifestRaw, loc, catalog), 'utf8');
          }
        }
      }

      writeFileSync(
        resolve(outDir, 'version.json'),
        JSON.stringify({ buildId, builtAt: new Date().toISOString() }, null, 2) + '\n',
        'utf8'
      );
    },
  };
}

/** Runtime UI/3D frameworks banned to preserve zero runtime deps and the custom WebGL2/DOM engine. */
const BANNED_FRAMEWORK_PATHS = [
  { name: 'react', message: 'Zero-runtime-dependency direct DOM UI only.' },
  { name: 'react-dom', message: 'Zero-runtime-dependency direct DOM UI only.' },
  { name: 'three', message: 'Preserve the custom WebGL2 MRT renderer in src/engine/.' },
  { name: 'babylonjs', message: 'Preserve the custom WebGL2 MRT renderer in src/engine/.' },
  { name: 'phaser', message: 'Preserve the custom WebGL2 MRT renderer in src/engine/.' },
  { name: 'pixi.js', message: 'Preserve the custom WebGL2 MRT renderer in src/engine/.' },
  { name: 'vue', message: 'Zero-runtime-dependency direct DOM UI only.' },
  { name: 'svelte', message: 'Zero-runtime-dependency direct DOM UI only.' },
];

const BANNED_FRAMEWORK_PATTERNS = [
  { group: ['@babylonjs/*'], message: 'Preserve the custom WebGL2 MRT renderer in src/engine/.' },
];

/** The licensed mesh lives outside the project. Never expose it to LAN clients or builds. */
export function localCharacterPreview(): Plugin {
  return {
    name: 'local-character-preview',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__sandbox/genesis9', (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        if (
          req.method !== 'GET' ||
          req.headers['sec-fetch-site'] !== 'same-origin' ||
          !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.host || '') ||
          !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '')
        ) {
          res.statusCode = 403;
          res.end();
          return;
        }
        const file = resolve(homedir(), '.cache/malfuture/genesis9.bin');
        if (!existsSync(file)) {
          res.statusCode = 204;
          res.end();
          return;
        }
        res.setHeader('Content-Type', 'application/octet-stream');
        createReadStream(file)
          .on('error', () => res.destroy())
          .pipe(res);
      });
    },
  };
}

export default defineConfig(({ command }) => {
  const buildId = resolveBuildId(command);
  const bundleLocale = resolveBundleLocale();
  const appVersion = String(
    (JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8')) as { version?: string }).version ||
      ''
  ).trim();
  return {
    base: './',
    publicDir: false,
    define: {
      __MALFUTURE_BUILD_ID__: JSON.stringify(buildId),
      __MALFUTURE_BUNDLE_LOCALE__: JSON.stringify(bundleLocale ?? ''),
      __MALFUTURE_VERSION__: JSON.stringify(appVersion),
    },
    build: {
      target: 'es2025',
      outDir: 'dist',
      emptyOutDir: true,
      chunkSizeWarningLimit: 1200,
      // One request per language. Loading ten independent JSON chunks made a
      // single interrupted request drop the entire locale on a cold start.
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: SUPPORTED_LOCALES.map((locale) => ({
              name: 'locale-' + locale,
              test: (id: string) => id.replaceAll('\\', '/').includes('/src/i18n/locales/' + locale + '/'),
            })),
          },
        },
      },
    },
    plugins: [
      localCharacterPreview(),
      pruneNonBundledLocales(bundleLocale),
      copyStaticRuntimeAssets(buildId, bundleLocale),
    ],
    fmt: {
      singleQuote: true,
      semi: true,
      tabWidth: 2,
      printWidth: 120,
      trailingComma: 'es5',
      ignorePatterns: [
        'dist/**',
        'node_modules/**',
        'assets/**',
        'docs/**',
        'tools/**',
        'styles/**',
        '*.md',
        '*.html',
        'bun.lock',
        'tests/fixtures/**',
        'src-tauri/**',
      ],
    },
    lint: {
      plugins: ['import'],
      categories: {
        correctness: 'error',
      },
      env: {
        browser: true,
        es2025: true,
        node: true,
      },
      options: {
        typeAware: true,
        typeCheck: true,
      },
      rules: {
        'no-use-before-define': ['error', { functions: false, classes: true, variables: true }],
        'no-unused-vars': [
          'error',
          {
            argsIgnorePattern: '^_',
            varsIgnorePattern: '^_',
            caughtErrorsIgnorePattern: '^_',
          },
        ],
        'import/no-duplicates': 'error',
        'no-restricted-imports': [
          'error',
          {
            paths: BANNED_FRAMEWORK_PATHS,
            patterns: BANNED_FRAMEWORK_PATTERNS,
          },
        ],
      },
      overrides: [
        {
          files: [
            'src/game/simulation.ts',
            'src/game/mapGen.ts',
            'src/game/crystalSim.ts',
            'src/game/pathfinding.ts',
            'src/game/fogOfWar.ts',
            'src/game/relicSystem.ts',
            'src/game/cacheVaultSystem.ts',
            'src/game/disasterSystem.ts',
            'src/game/sleeperSystem.ts',
            'src/game/hazardSystem.ts',
            'src/game/strategySystem.ts',
            'src/game/worldMechanics.ts',
            'src/game/waveSurvivalSystem.ts',
            'src/game/superweaponMode.ts',
            'src/game/nomadicSystem.ts',
            'src/game/monolithSiegeSystem.ts',
            'src/game/tacticalGauntletSystem.ts',
            'src/game/sim/**/*.ts',
            'src/game/map/**/*.ts',
            'src/game/ai/**/*.ts',
          ],
          rules: {
            'no-restricted-globals': [
              'error',
              { name: 'window', message: 'Deterministic simulation/map/AI modules must not access browser globals.' },
              { name: 'document', message: 'Deterministic simulation/map/AI modules must not access browser globals.' },
              {
                name: 'localStorage',
                message: 'Deterministic simulation/map/AI modules must not access browser storage.',
              },
              {
                name: 'sessionStorage',
                message: 'Deterministic simulation/map/AI modules must not access browser storage.',
              },
            ],
            'no-restricted-properties': [
              'error',
              {
                object: 'Math',
                property: 'random',
                message: 'Use SeededRNG instead of Math.random() in deterministic simulation/map/AI modules.',
              },
              {
                object: 'Date',
                property: 'now',
                message: 'Use simulation tick/time instead of Date.now() in deterministic simulation/map/AI modules.',
              },
              {
                object: 'performance',
                property: 'now',
                message:
                  'Use simulation tick/time instead of performance.now() in deterministic simulation/map/AI modules.',
              },
            ],
            'no-restricted-imports': [
              'error',
              {
                paths: BANNED_FRAMEWORK_PATHS,
                patterns: [
                  ...BANNED_FRAMEWORK_PATTERNS,
                  {
                    group: ['**/ui/**', '../ui/**', '../../ui/**'],
                    message: 'Deterministic simulation/map/AI modules must not import UI modules.',
                  },
                  {
                    group: ['**/net/**', '../net/**', '../../net/**'],
                    message: 'Deterministic simulation/map/AI modules must not import network modules.',
                  },
                  {
                    group: ['*factionLore*', '**/*factionLore*'],
                    message: 'factionLore is display text only; simulation/map/AI logic must not branch on it.',
                  },
                  {
                    group: ['**/i18n/**', '../i18n/**', '../../i18n/**'],
                    message:
                      'Deterministic simulation/map/AI modules must not import src/i18n/; use pure keys in src/game/simTextKeys.ts.',
                  },
                  {
                    group: ['**/engine/**', '../engine/**', '../../engine/**', '!**/engine/math.js'],
                    message: 'Deterministic simulation/map/AI modules may only import engine/math.js from src/engine/.',
                  },
                ],
              },
            ],
          },
        },
      ],
      ignorePatterns: ['dist/**', 'node_modules/**', 'assets/**', 'docs/**', 'tools/**', 'src-tauri/**'],
    },
    test: {
      include: ['tests/**/*.test.ts'],
      pool: 'forks',
      testTimeout: 180000,
      environment: 'node',
    },
  };
});
