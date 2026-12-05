import { copyFileSync, cpSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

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
        // The HUD fonts are imported by the stylesheet, so Vite already emits them hashed;
        // copy only their licences here so the .woff2 files do not ship twice.
        const fontsDir = resolve(staticAssetsSrc, 'fonts');
        cpSync(staticAssetsSrc, staticAssetsDst, {
          recursive: true,
          force: false,
          filter: (src) => !(src.startsWith(fontsDir) && src.endsWith('.woff2')),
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
