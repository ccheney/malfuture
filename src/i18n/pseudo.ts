/**
 * Pseudo-localization transform (`?lang=qps`) for QA layout & extraction audits (`src/i18n/pseudo.ts`).
 * Wraps strings in `[...]` brackets, preserves `{token}` placeholders, accents Latin vowels,
 * and pads text by ~35% to expose unextracted copy and clipped containers before translation.
 */

const ACCENT_MAP: Readonly<Record<string, string>> = Object.freeze({
  a: 'á',
  e: 'é',
  i: 'í',
  o: 'ó',
  u: 'ú',
  A: 'Á',
  E: 'É',
  I: 'Í',
  O: 'Ó',
  U: 'Ú',
  c: 'ç',
  n: 'ñ',
  C: 'Ç',
  N: 'Ñ',
});

const PAD_UNIT = '·ŵ';

export function pseudoLocalize(raw: string): string {
  if (!raw) return raw;
  const parts = raw.split(/(\{[a-zA-Z0-9_]+\})/g);
  let visibleChars = 0;
  const transformed = parts
    .map((part) => {
      if (part.startsWith('{') && part.endsWith('}')) return part;
      let out = '';
      for (let i = 0; i < part.length; i++) {
        const ch = part[i];
        out += ACCENT_MAP[ch] ?? ch;
        if (!/\s/.test(ch)) visibleChars++;
      }
      return out;
    })
    .join('');

  const padLen = Math.max(1, Math.round(visibleChars * 0.35));
  let pad = '';
  while (pad.length < padLen) pad += PAD_UNIT;
  return `[${transformed}${pad.slice(0, padLen)}]`;
}
