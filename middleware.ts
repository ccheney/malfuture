/**
 * Vercel Edge Routing Middleware for MALFUTURE (`middleware.ts`).
 *
 * Zero external runtime dependencies: negotiates the visitor's preferred locale
 * from `?lang=` (test/QA override) or HTTP `Accept-Language`, then rewrites `/`
 * and `/manifest.webmanifest` to the matching build-time pre-rendered artifact
 * under `/_i18n/<locale>/` so crawlers, search engines, and social unfurlers
 * receive localized raw HTML, meta tags, JSON-LD, and OG cards on first byte.
 */

import { resolveRequestLocale } from './src/i18n/negotiate.js';

export const config = {
  matcher: ['/', '/index.html', '/manifest.webmanifest'],
};

export function resolveMiddlewareTarget(request: Request): {
  locale: string;
  targetPath: string;
  targetUrl: string;
} {
  const url = new URL(request.url);
  const acceptLanguage = request.headers.get('accept-language');
  const resolved = resolveRequestLocale({ url: request.url, acceptLanguage });
  const locale = resolved === 'qps' ? 'en' : resolved;
  const isManifest = url.pathname === '/manifest.webmanifest';
  const targetPath = isManifest ? `/_i18n/${locale}/manifest.webmanifest` : `/_i18n/${locale}/index.html`;
  const target = new URL(targetPath, url.origin);
  target.search = url.search;
  return { locale, targetPath, targetUrl: target.toString() };
}

export default function middleware(request: Request): Response {
  const { locale, targetUrl } = resolveMiddlewareTarget(request);
  return new Response(null, {
    headers: {
      'x-middleware-rewrite': targetUrl,
      'x-malfuture-locale': locale,
      Vary: 'Accept-Language',
    },
  });
}
