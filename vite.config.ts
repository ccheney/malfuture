import { randomBytes } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { defineConfig } from 'vite-plus';

/** Folders whose `.png` files are source art: only the WebP derivatives beside them ship. */
const PNG_SOURCE_DIRS = ['portraits', 'lobby-bg'];

/**
 * Decides whether a file under `assets/` is copied into `dist/assets/`.
 * - HUD fonts are imported by the stylesheet, so Vite already emits them hashed; only their
 *   licences are copied, so the .woff2 files do not ship twice.
 * - The 1024 px portrait and lobby-background PNGs are source art; the game loads the WebP files.
 */
export function shouldCopyStaticAsset(src: string, assetsDir: string): boolean {
  const parts = relative(assetsDir, src).split(sep);
  const name = parts[parts.length - 1].toLowerCase();
  if (parts[0] === 'fonts' && name.endsWith('.woff2')) return false;
  if (parts.length > 1 && PNG_SOURCE_DIRS.includes(parts[0]) && name.endsWith('.png')) return false;
  return true;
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
function copyStaticRuntimeAssets(buildId: string) {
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
          filter: (src) => shouldCopyStaticAsset(src, staticAssetsSrc),
        });
      }
      for (const file of ['manifest.webmanifest', 'robots.txt', 'sitemap.xml']) {
        const src = resolve(rootDir, file);
        if (existsSync(src)) {
          copyFileSync(src, resolve(outDir, file));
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

export default defineConfig(({ command }) => {
  const buildId = resolveBuildId(command);
  return {
    base: './',
    publicDir: false,
    define: {
      __MALFUTURE_BUILD_ID__: JSON.stringify(buildId),
    },
    build: {
      target: 'es2025',
      outDir: 'dist',
      emptyOutDir: true,
      chunkSizeWarningLimit: 1200,
    },
    plugins: [copyStaticRuntimeAssets(buildId)],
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
