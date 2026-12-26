import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { defineConfig } from 'vite-plus';
import { pageLoaderScript } from './src/engine/pageLoader.js';
import { earlyWorkerScript } from './src/engine/workAhead.js';
import { localizeHtmlDocument, localizeManifest } from './src/i18n/buildHtml.js';
import { SUPPORTED_LOCALES, type MessageCatalog, type SupportedLocale } from './src/i18n/types.js';
import { CAMPAIGN_ENABLED } from './src/ui/campaignAvailability.js';
import { phoneCardScript } from './src/ui/phoneCard.js';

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
 * - Everything in a `campaign` folder (pictures, music, sounds, voices) ships only once players can
 *   open the campaign. Nothing else in the game plays or shows those files.
 */
export function shouldCopyStaticAsset(
  src: string,
  assetsDir: string,
  bundleLocale: SupportedLocale | null = null,
  desktop = false,
  campaignEnabled = CAMPAIGN_ENABLED
): boolean {
  const parts = relative(assetsDir, src).split(sep);
  const name = parts[parts.length - 1].toLowerCase();
  // Production records for the repo and its tests. The game never reads them.
  if (name.endsWith('provenance.json')) return false;
  if (parts[0] === 'fonts' && name.endsWith('.woff2')) return false;
  if (parts.length > 1 && PNG_SOURCE_DIRS.includes(parts[0]) && name.endsWith('.png')) return false;
  if (!campaignEnabled && parts.includes('campaign')) return false;
  // Social preview images belong to the website. Desktop still needs all voices.
  if (desktop && parts[0] === 'og') return false;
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
function copyStaticRuntimeAssets(buildId: string, bundleLocale: SupportedLocale | null, desktop: boolean) {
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
          filter: (src) => shouldCopyStaticAsset(src, staticAssetsSrc, bundleLocale, desktop),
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
      } else if (builtHtml && !desktop) {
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

/** Campaign files that only the campaign uses. Models, signs and render passes also serve other maps. */
const CAMPAIGN_FILE =
  /\/src\/(?:game\/(?:campaign\/|map\/campaign\/|sim\/(?:campaign|operations\/))|engine\/(?:campaign\/|render\/story\/)|ui\/(?:campaign(?!Availability)|frontCampaign|pentadOpening)|i18n\/(?:campaignTranscripts|locales\/[^/]+\/campaign\.json))/;

// Redirect the production import boundary before transformation. The editor,
// unit tests and enabled builds keep the full authoring graph.
export function skirmishBundle() {
  return {
    name: 'skirmish-bundle',
    enforce: 'pre' as const,
    resolveId(spec: string, importer?: string) {
      if (
        !importer ||
        !spec.startsWith('.') ||
        CAMPAIGN_FILE.test(importer.replaceAll('\\', '/')) ||
        importer.includes('/src/assets/campaign/')
      )
        return;
      const path = resolve(dirname(importer), spec).replaceAll('\\', '/');
      if (
        /\/src\/(?:game\/(?:campaign\/|map\/campaign\/(?:index|loader)|sim\/campaignMissionRuntime)|engine\/render\/story\/(?:roles|water|effects)|i18n\/campaignTranscripts)/.test(
          path
        )
      ) {
        return resolve(import.meta.dirname, 'src/game/skirmishHooks.ts');
      }
    },
    load(id: string) {
      const path = id.replaceAll('\\', '/');
      if (path.endsWith('/styles/hud.css'))
        return readFileSync(id, 'utf8').replace(/^@import ['"]\.\/hud\/campaign.*$/gm, '');
    },
    transform(code: string, id: string) {
      if (!id.replaceAll('\\', '/').endsWith('/src/i18n/index.ts')) return;
      return code.replace("'./locales/*/*.json'", "['./locales/*/*.json','!./locales/*/campaign.json']");
    },
    generateBundle(_: unknown, bundle: Record<string, unknown>) {
      for (const item of Object.values(bundle) as {
        type: string;
        modules?: Record<string, { renderedLength: number }>;
        source?: unknown;
      }[]) {
        if (item.type === 'chunk')
          for (const [id, mod] of Object.entries(item.modules ?? {}))
            if (CAMPAIGN_FILE.test(id.replaceAll('\\', '/')) && mod.renderedLength)
              throw new Error('Unexpected campaign module in skirmish build ' + id);
        if (
          item.type === 'asset' &&
          typeof item.source === 'string' &&
          item.source.includes('.campaign-hud-root .job-trail')
        )
          throw new Error('Campaign stylesheet in skirmish build');
      }
    },
  };
}

/** Lets a build drop every campaign file nothing asks for. See `CAMPAIGN_INCLUDED`. */
const withoutCampaign = CAMPAIGN_ENABLED
  ? true
  : { moduleSideEffects: (id: string) => (CAMPAIGN_FILE.test(id.replaceAll('\\', '/')) ? false : undefined) };

/**
 * Files whose values a build works out and writes in as plain data.
 * - The scenery tables, so the page does not carry the code that sculpts the scenery.
 * - The graphs on the map browser's cards, so the page does not generate every map to draw them.
 */
const WRITTEN_OUT: Record<string, () => Promise<object>> = {
  '/src/assets/environment/tables.ts': () => import('./src/assets/environment/tables.js'),
  '/src/ui/presetCardGraphs.ts': async () => ({
    presetCardGraphs: (await import('./src/ui/mapCardGraph.js')).makePresetCardGraphs(),
  }),
};

export function writeOutTables() {
  return {
    name: 'write-out-tables',
    apply: 'build' as const,
    async load(id: string) {
      const path = id.replaceAll('\\', '/');
      const file = Object.keys(WRITTEN_OUT).find((file) => path.endsWith(file));
      if (!file) return null;
      return Object.entries(await WRITTEN_OUT[file]())
        .map(([name, value]) => {
          const text = value instanceof Set ? `new Set(${JSON.stringify([...value])})` : JSON.stringify(value);
          return `export const ${name} = ${text};\n`;
        })
        .join('');
    },
  };
}

/** Workers that run code the page also runs. The two share one file, so the page's visitor downloads it once. */
const SHARING_WORKER = /new URL\('(\.\/(?:mapWorker|openingMapWorker))\.ts', import\.meta\.url\)/g;

/** Builds those workers together with the page. Vite would give each a second copy of the shared code. */
export function shareCodeWithWorkers() {
  return {
    name: 'share-code-with-workers',
    apply: 'build' as const,
    enforce: 'pre' as const,
    transform(this: { emitFile(file: { type: 'chunk'; id: string }): string }, code: string, importer: string) {
      const shared = code.replaceAll(SHARING_WORKER, (_, path: string) => {
        const file = this.emitFile({ type: 'chunk', id: resolve(dirname(importer), `${path}.ts`) });
        return `import.meta.ROLLDOWN_FILE_URL_${file}`;
      });
      return shared === code ? null : { code: shared, map: null };
    },
  };
}

/**
 * Has the built page fetch the main script through a loader that asks again for whatever does not arrive, and
 * fetches nothing of the game for a visitor who only gets the phone card.
 */
export function loadPagePatiently(buildId: string) {
  return {
    name: 'load-page-patiently',
    transformIndexHtml: {
      order: 'post' as const,
      handler(html: string, { bundle }: { bundle?: Record<string, { imports?: string[] }> }) {
        if (!bundle) return html;
        const main = /<script type="module" crossorigin src="\.\/([^"]+)"><\/script>/.exec(html);
        const style = /<link rel="stylesheet" crossorigin href="([^"]+)">/.exec(html);
        if (!main || !style) throw new Error('The build has no main script or stylesheet for the page to load');
        const scripts = new Set<string>();
        const add = (file: string) => {
          for (const imported of bundle[file]?.imports ?? []) if (!scripts.has(`./${imported}`)) add(imported);
          scripts.add(`./${file}`);
        };
        add(main[1]);
        const loader = pageLoaderScript({ scripts: [...scripts], style: style[1], buildId });
        // Whatever goes wrong in there, the page still loads its main script like any other.
        const plainly = `Object.assign(document.createElement('script'),{type:'module',crossOrigin:'',src:'./${main[1]}'})`;
        const script = `try{${phoneCardScript()};${loader}}catch(e){console.error(e);document.head.append(${plainly})}`;
        // The loader comes before the first file it has to look after.
        return html
          .replace(/\s*<link rel="modulepreload"[^>]*>/g, '')
          .replace(main[0], () => `<script>${script}</script>`);
      },
    },
  };
}

/** Has the page start these workers itself, so they work while the main script downloads. */
const EARLY_WORKERS = ['modelWorker', 'openingMapWorker', 'bakeWorker'];

export function startWorkersEarly() {
  return {
    name: 'start-workers-early',
    transformIndexHtml: {
      order: 'post' as const,
      handler(_html: string, { bundle }: { bundle?: object }) {
        if (!bundle) return [];
        const addresses = EARLY_WORKERS.map((name) => {
          const built = Object.keys(bundle).find((file) => new RegExp(`(^|/)${name}-[^/]*\\.js$`).test(file));
          if (!built) throw new Error(`The build has no ${name} for the page to start`);
          return [name, `./${built}`];
        });
        const children = `phoneCard.wanted.then(()=>{${earlyWorkerScript(Object.fromEntries(addresses))}})`;
        // After the stylesheets, which the first picture waits for.
        return [{ tag: 'script', children, injectTo: 'head' as const }];
      },
    },
  };
}

/** Folders the game loads from by name. Campaign files are left out: 1,300 more, for a mode players cannot open yet. */
const VERSIONED_DIRS = ['lobby-bg', 'logos', 'music', 'portraits', 'posters', 'sfx'];

/**
 * A content hash for each file the game loads by name, so a release re-downloads only what changed.
 * Voice lines share one hash per language and faction (3 MB at most), or 1,880 more would ship to every visitor.
 */
export function hashAssets(assetsDir: string): Record<string, string> {
  const versions: Record<string, string> = {};
  const visit = (dir: string) => {
    const entries = readdirSync(resolve(assetsDir, dir), { withFileTypes: true })
      .filter((entry) => !entry.name.startsWith('.'))
      .map((entry) => ({ path: `${dir}/${entry.name}`, folder: entry.isDirectory() }))
      .filter(({ path }) => !path.endsWith('/campaign') && shouldCopyStaticAsset(resolve(assetsDir, path), assetsDir))
      .sort((a, b) => (a.path < b.path ? -1 : 1));
    const together = /^sfx\/voices\/[^/]+\/[^/]+$/.test(dir) ? createHash('sha256') : null;
    for (const { path, folder } of entries) {
      if (folder) {
        visit(path);
        continue;
      }
      const bytes = readFileSync(resolve(assetsDir, path));
      if (together) together.update(`${path}\n${bytes.length}\n`).update(bytes);
      else versions[path] = createHash('sha256').update(bytes).digest('base64url').slice(0, 6);
    }
    if (together) versions[dir] = together.digest('base64url').slice(0, 6);
  };
  for (const dir of VERSIONED_DIRS) visit(dir);
  return versions;
}

/**
 * For each folder, the versions `vercel.json` lets browsers keep: only this release's own. A page from another
 * release may ask for its version of a file and get ours, which must not be kept under that version.
 * `bun run assets:versions` writes them there.
 */
export function keptVersions(versions: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    VERSIONED_DIRS.map((dir) => {
      const own = Object.keys(versions).filter((path) => path.startsWith(`${dir}/`));
      return [`/assets/${dir}/(.*)`, `^(?:${[...new Set(own.map((path) => versions[path]))].join('|')})$`];
    })
  );
}

/** Fills in `src/engine/assetVersions.ts` for the website. Desktop files are local, so they need no versions. */
export function stampAssetVersions(assetsDir: string, desktop: boolean) {
  return {
    name: 'stamp-asset-versions',
    apply: 'build' as const,
    load(id: string) {
      if (desktop || !id.replaceAll('\\', '/').endsWith('/src/engine/assetVersions.ts')) return null;
      return `export const ASSET_VERSIONS = ${JSON.stringify(hashAssets(assetsDir))};\n`;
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

export default defineConfig(({ command }) => {
  const buildId = resolveBuildId(command);
  const desktop = process.env.MALFUTURE_DESKTOP === '1';
  const bundleLocale = resolveBundleLocale();
  if (desktop && bundleLocale) throw new Error('Multilingual releases cannot pin a single locale');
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
      // Nobody can open the campaign yet, so a build need not carry it.
      'globalThis.__MALFUTURE_NO_CAMPAIGN__': command === 'build' && !CAMPAIGN_ENABLED,
    },
    worker: { rolldownOptions: { treeshake: withoutCampaign } },
    build: {
      target: 'es2025',
      outDir: 'dist',
      emptyOutDir: true,
      chunkSizeWarningLimit: 1200,
      // One request per language. Loading ten independent JSON chunks made a
      // single interrupted request drop the entire locale on a cold start.
      rolldownOptions: {
        treeshake: withoutCampaign,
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
      ...(!CAMPAIGN_ENABLED && command === 'build' ? [skirmishBundle()] : []),
      pruneNonBundledLocales(bundleLocale),
      copyStaticRuntimeAssets(buildId, bundleLocale, desktop),
      loadPagePatiently(buildId),
      startWorkersEarly(),
      shareCodeWithWorkers(),
      writeOutTables(),
      {
        name: 'bake-model-library',
        apply: 'build',
        closeBundle() {
          execFileSync(
            'bun',
            [resolve(import.meta.dirname, 'build-tools/bake-models.ts'), resolve(import.meta.dirname, 'dist/assets')],
            { stdio: 'inherit' }
          );
        },
      },
      stampAssetVersions(resolve(import.meta.dirname, 'assets'), desktop || Boolean(bundleLocale)),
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
            'src/game/campaign/**/*.ts',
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
