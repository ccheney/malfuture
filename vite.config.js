import { copyFileSync, cpSync, existsSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { defineConfig } from 'vite';

/** Folders whose `.png` files are source art: only the WebP derivatives beside them ship. */
const PNG_SOURCE_DIRS = ['portraits', 'lobby-bg'];

/**
 * Decides whether a file under `assets/` is copied into `dist/assets/`.
 * - HUD fonts are imported by the stylesheet, so Vite already emits them hashed; only their
 *   licences are copied, so the .woff2 files do not ship twice.
 * - The 1024 px portrait and lobby-background PNGs are source art; the game loads the WebP files.
 */
export function shouldCopyStaticAsset(src, assetsDir) {
  const parts = relative(assetsDir, src).split(sep);
  const name = parts[parts.length - 1].toLowerCase();
  if (parts[0] === 'fonts' && name.endsWith('.woff2')) return false;
  if (parts.length > 1 && PNG_SOURCE_DIRS.includes(parts[0]) && name.endsWith('.png')) return false;
  return true;
}

/**
 * Copies runtime static media (`assets/` audio/images) and root metadata files
 * into `dist/` so dynamic runtime URLs (`./assets/music/*.mp3`, `./assets/sfx/...`)
 * resolve alongside Vite's content-hashed JS/CSS bundles in `dist/assets/`.
 */
function copyStaticRuntimeAssets() {
  return {
    name: 'copy-static-runtime-assets',
    closeBundle() {
      const rootDir = import.meta.dirname;
      const outDir = resolve(rootDir, 'dist');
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
    },
  };
}

export default defineConfig({
  base: './',
  publicDir: false,
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
  },
  plugins: [copyStaticRuntimeAssets()],
});
