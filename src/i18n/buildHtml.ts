/**
 * Build-time HTML & Web App Manifest localizer (`src/i18n/buildHtml.ts`).
 *
 * Pure string transforms used by `vite.config.ts` to emit:
 *  - `dist/_i18n/<locale>/index.html` + `manifest.webmanifest` for Vercel Edge SEO
 *  - single-locale in-place `dist/index.html` for slim per-locale Tauri builds
 */

import { OG_LOCALE_TAG, type MessageCatalog, type SupportedLocale } from './types.js';

export interface LocalizeHtmlOptions {
  /** Rewrite relative `./assets/...` links to root-relative `/assets/...` (true for `/_i18n/<locale>/` Edge copies). */
  rootRelativeAssets?: boolean;
  /** Optional explicit manifest href (e.g. `/_i18n/ja/manifest.webmanifest`). */
  manifestHref?: string;
}

function escapeHtmlAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function replaceMetaContent(html: string, attrName: 'name' | 'property', key: string, content: string): string {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(<meta\\s+[^>]*${attrName}="${escapedKey}"[^>]*\\bcontent=")([^"]*)(")`, 'i');
  return html.replace(re, (_m, prefix: string, _old: string, suffix: string) => {
    return `${prefix}${escapeHtmlAttr(content)}${suffix}`;
  });
}

function msg(catalog: MessageCatalog, key: string, fallback: string): string {
  const val = catalog[key];
  return typeof val === 'string' && val.length > 0 ? val : fallback;
}

/**
 * Localizes a built `index.html` document for `locale` using its `ui.json` message catalog.
 */
export function localizeHtmlDocument(
  html: string,
  locale: SupportedLocale,
  catalog: MessageCatalog,
  opts: LocalizeHtmlOptions = {}
): string {
  const title = msg(catalog, 'meta.title', 'MALFUTURE — Free Cyberpunk Real-Time Strategy Game');
  const description = msg(
    catalog,
    'meta.description',
    'Command Ironbloom, Glassbone, Chitin, Aurelia, or Rustborn in MALFUTURE — a free, browser-based cyberpunk real-time strategy game.'
  );
  const keywords = msg(catalog, 'meta.keywords', 'MALFUTURE, free RTS, cyberpunk RTS, real-time strategy');
  const ogTitle = msg(catalog, 'meta.ogTitle', title);
  const ogDesc = msg(catalog, 'meta.ogDescription', description);
  const ogImageAlt = msg(catalog, 'meta.ogImageAlt', title);
  const ogImageUrl = `https://malfuture.com/assets/og/og-image-${locale}.png`;
  const ogLocale = OG_LOCALE_TAG[locale];

  let out = html;

  // <html lang="...">
  out = out.replace(/<html\s+lang="[^"]*"/i, `<html lang="${escapeHtmlAttr(locale)}"`);

  // <title>...</title>
  out = out.replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtmlText(title)}</title>`);

  // Standard, Open Graph, and Twitter meta tags
  out = replaceMetaContent(out, 'name', 'description', description);
  out = replaceMetaContent(out, 'name', 'keywords', keywords);
  out = replaceMetaContent(out, 'property', 'og:locale', ogLocale);
  out = replaceMetaContent(out, 'property', 'og:title', ogTitle);
  out = replaceMetaContent(out, 'property', 'og:description', ogDesc);
  out = replaceMetaContent(out, 'property', 'og:image', ogImageUrl);
  out = replaceMetaContent(out, 'property', 'og:image:secure_url', ogImageUrl);
  out = replaceMetaContent(out, 'property', 'og:image:alt', ogImageAlt);
  out = replaceMetaContent(out, 'name', 'twitter:title', ogTitle);
  out = replaceMetaContent(out, 'name', 'twitter:description', ogDesc);
  out = replaceMetaContent(out, 'name', 'twitter:image', ogImageUrl);
  out = replaceMetaContent(out, 'name', 'twitter:image:alt', ogImageAlt);

  // JSON-LD VideoGame structured data
  out = out.replace(
    /(<script\s+type="application\/ld\+json">)([\s\S]*?)(<\/script>)/i,
    (_m, open: string, jsonText: string, close: string) => {
      try {
        const parsed = JSON.parse(jsonText) as Record<string, unknown>;
        parsed.inLanguage = locale;
        parsed.alternateName = title;
        parsed.description = description;
        parsed.image = ogImageUrl;
        return `${open}\n${JSON.stringify(parsed, null, 2)}\n  ${close}`;
      } catch {
        return `${open}${jsonText}${close}`;
      }
    }
  );

  // The page shows this when the script that carries the translations has not arrived.
  out = out.replace(/(<span id="boot-reconnect"[^>]*>)([^<]*)/, (_m, open: string, text: string) => {
    return open + escapeHtmlText(msg(catalog, 'html.splash.reconnecting', text));
  });

  // Manifest href
  if (opts.manifestHref) {
    out = out.replace(/(<link\s+rel="manifest"\s+href=")([^"]*)(")/i, `$1${escapeHtmlAttr(opts.manifestHref)}$3`);
  }

  // Root-relative asset URLs for /_i18n/<locale>/index.html rewritten at Vercel Edge
  if (opts.rootRelativeAssets) {
    out = out.replace(/(["'])\.\/assets\//g, '$1/assets/');
    out = out.replace(/(["'])\.\/styles\//g, '$1/styles/');
  }

  return out;
}

/**
 * Localizes `manifest.webmanifest` JSON for `locale`.
 */
export function localizeManifest(manifestRaw: string, locale: SupportedLocale, catalog: MessageCatalog): string {
  const parsed = JSON.parse(manifestRaw) as Record<string, unknown>;
  parsed.lang = locale;
  parsed.name = msg(catalog, 'meta.title', String(parsed.name ?? 'MALFUTURE'));
  parsed.description = msg(catalog, 'meta.description', String(parsed.description ?? ''));
  return JSON.stringify(parsed, null, 2) + '\n';
}
