import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, gunzipSync } from 'node:zlib';
import { escapeHtml, formatReplayDuration } from './_http.js';
import { type ReplayMeta, lookupOwn } from './_replayStore.js';
import type { SupportedLocale } from '../src/i18n/types.js';

const CARD_W = 1200;
const CARD_H = 630;

const FACTION_HEX: Readonly<Record<string, string>> = {
  ironbloom: '#e87a2e',
  glassbone: '#2cf6ff',
  aurelia: '#ffd166',
  chitin: '#7ee048',
  rustborn: '#ff5938',
  ashveil: '#c084fc',
  vesper: '#ff4d6d',
};

const TEAM_FALLBACK_HEX = ['#e87a2e', '#2cf6ff', '#7ee048', '#ffd166', '#c084fc', '#ff4d6d'];

interface ReplayCardStrings {
  headerSub: string;
  observerBadge: string;
  defaultTitle: string;
  winnerTag: string;
  teamTag: string;
  mapLabel: string;
  timeLabel: string;
  ctaWatch: string;
  factions: Readonly<Record<string, string>>;
}

export const REPLAY_CARD_STRINGS: Readonly<Record<SupportedLocale, ReplayCardStrings>> = Object.freeze({
  en: {
    headerSub: 'NEON MONOLITH',
    observerBadge: 'OBSERVER REPLAY',
    defaultTitle: 'SKIRMISH REPLAY',
    winnerTag: '★ WINNER',
    teamTag: 'TEAM {n}',
    mapLabel: 'MAP',
    timeLabel: 'TIME',
    ctaWatch: 'WATCH IN OBSERVER MODE',
    factions: {
      ironbloom: 'IRONBLOOM',
      glassbone: 'GLASSBONE',
      chitin: 'CHITIN',
      aurelia: 'AURELIA',
      rustborn: 'RUSTBORN',
    },
  },
  'zh-CN': {
    headerSub: '霓虹巨碑',
    observerBadge: '观战回放',
    defaultTitle: '遭遇战回放',
    winnerTag: '★ 胜者',
    teamTag: '阵营 {n}',
    mapLabel: '战场',
    timeLabel: '时长',
    ctaWatch: '进入观战模式',
    factions: {
      ironbloom: '铁焰工联',
      glassbone: '琉骨共振体',
      chitin: '甲壳圣约',
      aurelia: '奥蕾莉亚执政团',
      rustborn: '锈裔游帮',
    },
  },
  ru: {
    headerSub: 'НЕОНОВЫЙ МОНОЛИТ',
    observerBadge: 'ПОВТОР НАБЛЮДАТЕЛЯ',
    defaultTitle: 'ПОВТОР СХВАТКИ',
    winnerTag: '★ ПОБЕДИТЕЛЬ',
    teamTag: 'КОМАНДА {n}',
    mapLabel: 'КАРТА',
    timeLabel: 'ВРЕМЯ',
    ctaWatch: 'СМОТРЕТЬ В РЕЖИМЕ НАБЛЮДАТЕЛЯ',
    factions: {
      ironbloom: 'СТАЛЬЦВЕТ',
      glassbone: 'СТЕКЛОКОСТЬ',
      chitin: 'ЗАВЕТ ХИТИНА',
      aurelia: 'АВРЕЛИЯ',
      rustborn: 'РЖАВЧИНА',
    },
  },
  de: {
    headerSub: 'NEON-MONOLITH',
    observerBadge: 'ZUSCHAUER-REPLAY',
    defaultTitle: 'GEFECHTS-REPLAY',
    winnerTag: '★ SIEGER',
    teamTag: 'TEAM {n}',
    mapLabel: 'KARTE',
    timeLabel: 'ZEIT',
    ctaWatch: 'IM ZUSCHAUERMODUS ANSEHEN',
    factions: {
      ironbloom: 'EISENBLÜTE',
      glassbone: 'GLASBEIN',
      chitin: 'CHITIN-PAKT',
      aurelia: 'AURELIA',
      rustborn: 'ROSTBLUT',
    },
  },
  es: {
    headerSub: 'MONOLITO DE NEÓN',
    observerBadge: 'REPETICIÓN',
    defaultTitle: 'REPETICIÓN DE ESCARAMUZA',
    winnerTag: '★ GANADOR',
    teamTag: 'EQUIPO {n}',
    mapLabel: 'MAPA',
    timeLabel: 'TIEMPO',
    ctaWatch: 'VER EN MODO OBSERVADOR',
    factions: {
      ironbloom: 'FORJAHIERRO',
      glassbone: 'CRISTÁLIDA',
      chitin: 'PACTO QUITINA',
      aurelia: 'AURELIA',
      rustborn: 'ÓXIDO',
    },
  },
  ko: {
    headerSub: '네온 모놀리스',
    observerBadge: '관전 리플레이',
    defaultTitle: '스커미시 리플레이',
    winnerTag: '★ 승리',
    teamTag: '팀 {n}',
    mapLabel: '전장',
    timeLabel: '시간',
    ctaWatch: '관전 모드로 보기',
    factions: {
      ironbloom: '강철화 신디케이트',
      glassbone: '유리뼈 집단',
      chitin: '키틴 서약단',
      aurelia: '아우렐리아 집정국',
      rustborn: '녹핏줄 유목단',
    },
  },
  ja: {
    headerSub: 'ネオン・モノリス',
    observerBadge: '観戦リプレイ',
    defaultTitle: 'スカーミッシュ・リプレイ',
    winnerTag: '★ 勝者',
    teamTag: 'チーム {n}',
    mapLabel: '戦場',
    timeLabel: '時間',
    ctaWatch: '観戦モードで視聴',
    factions: {
      ironbloom: '鉄華シンジケート',
      glassbone: '硝子骨コレクティブ',
      chitin: '殻群コヴナント',
      aurelia: 'アウレリア執政局',
      rustborn: '錆裔ノマド',
    },
  },
  uk: {
    headerSub: 'НЕОНОВИЙ МОНОЛІТ',
    observerBadge: 'ПОВТОР СПОСТЕРІГАЧА',
    defaultTitle: 'ПОВТОР СУТИЧКИ',
    winnerTag: '★ ПЕРЕМОЖЕЦЬ',
    teamTag: 'КОМАНДА {n}',
    mapLabel: 'КАРТА',
    timeLabel: 'ЧАС',
    ctaWatch: 'ДИВИТИСЬ У РЕЖИМІ СПОСТЕРІГАЧА',
    factions: {
      ironbloom: 'ЗАЛІЗОЦВІТ',
      glassbone: 'СКЛОКІСТЬ',
      chitin: 'ХІТИН',
      aurelia: 'АУРЕЛІЯ',
      rustborn: 'ІРЖАВОРОДНІ',
    },
  },
});

interface UnifontTable {
  offsets: Uint32Array;
  data: Uint8Array;
}

let cachedUnifont: UnifontTable | null | undefined;

function loadUnifontTable(): UnifontTable | null {
  if (cachedUnifont !== undefined) return cachedUnifont;
  try {
    const dir = dirname(fileURLToPath(import.meta.url));
    const gz = readFileSync(join(dir, '_unifontBmp.bin.gz'));
    const raw = gunzipSync(gz);
    const headerBytes = 65536 * 4;
    if (raw.byteLength <= headerBytes) {
      cachedUnifont = null;
      return null;
    }
    const offsets = new Uint32Array(raw.buffer, raw.byteOffset, 65536);
    const data = new Uint8Array(raw.buffer, raw.byteOffset + headerBytes, raw.byteLength - headerBytes);
    cachedUnifont = { offsets, data };
    return cachedUnifont;
  } catch {
    cachedUnifont = null;
    return null;
  }
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function teamColorHex(faction: string, colorIndex: number): string {
  return (
    lookupOwn(FACTION_HEX, faction) || TEAM_FALLBACK_HEX[Math.abs(colorIndex) % TEAM_FALLBACK_HEX.length] || '#2cf6ff'
  );
}

const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodeRgbPng(width: number, height: number, rgb: Uint8Array): Buffer {
  const rowStride = width * 3 + 1;
  const raw = Buffer.allocUnsafe(rowStride * height);
  for (let y = 0; y < height; y++) {
    const dstOff = y * rowStride;
    raw[dstOff] = 0;
    raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), dstOff + 1);
  }
  const compressed = deflateSync(raw, { level: 3 });

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function fillRect(
  buf: Uint8Array,
  x: number,
  y: number,
  w: number,
  h: number,
  rgb: readonly [number, number, number],
  alpha = 1
): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(CARD_W, Math.floor(x + w));
  const y1 = Math.min(CARD_H, Math.floor(y + h));
  const [r, g, b] = rgb;
  const inv = 1 - alpha;
  for (let py = y0; py < y1; py++) {
    let idx = (py * CARD_W + x0) * 3;
    for (let px = x0; px < x1; px++) {
      if (alpha >= 0.999) {
        buf[idx] = r;
        buf[idx + 1] = g;
        buf[idx + 2] = b;
      } else {
        buf[idx] = Math.round(buf[idx] * inv + r * alpha);
        buf[idx + 1] = Math.round(buf[idx + 1] * inv + g * alpha);
        buf[idx + 2] = Math.round(buf[idx + 2] * inv + b * alpha);
      }
      idx += 3;
    }
  }
}

function drawBorderRect(
  buf: Uint8Array,
  x: number,
  y: number,
  w: number,
  h: number,
  t: number,
  rgb: readonly [number, number, number],
  alpha = 1
): void {
  fillRect(buf, x, y, w, t, rgb, alpha);
  fillRect(buf, x, y + h - t, w, t, rgb, alpha);
  fillRect(buf, x, y, t, h, rgb, alpha);
  fillRect(buf, x + w - t, y, t, h, rgb, alpha);
}

/**
 * Render arbitrary Unicode BMP text (Latin, Cyrillic, CJK, Hangul, Kana) using the packed
 * GNU Unifont 8x16 / 16x16 bitmap table (`SIL OFL 1.1`), clamping cleanly to `maxWidthPx`.
 */
function drawUnicodeText(
  buf: Uint8Array,
  text: string,
  x: number,
  y: number,
  scale: number,
  rgb: readonly [number, number, number],
  maxWidthPx: number
): void {
  const font = loadUnifontTable();
  if (!font) return;
  let cursorX = x;
  const limitX = x + maxWidthPx;

  for (const ch of String(text || '')) {
    const cp = ch.codePointAt(0) ?? 0x20;
    if (cp > 0xffff) continue;
    const entry = font.offsets[cp];
    if (entry === 0) {
      cursorX += 8 * scale;
      if (cursorX >= limitX) break;
      continue;
    }
    const isWide = (entry & 0x80000000) !== 0;
    const offset = entry & 0x7fffffff;
    const glyphW = isWide ? 16 : 8;
    const advance = glyphW * scale;
    if (cursorX + advance > limitX) break;

    if (isWide) {
      for (let row = 0; row < 16; row++) {
        const hi = font.data[offset + row * 2];
        const lo = font.data[offset + row * 2 + 1];
        const bits = (hi << 8) | lo;
        if (bits === 0) continue;
        for (let col = 0; col < 16; col++) {
          if ((bits & (1 << (15 - col))) !== 0) {
            fillRect(buf, cursorX + col * scale, y + row * scale, scale, scale, rgb, 1);
          }
        }
      }
    } else {
      for (let row = 0; row < 16; row++) {
        const bits = font.data[offset + row];
        if (bits === 0) continue;
        for (let col = 0; col < 8; col++) {
          if ((bits & (1 << (7 - col))) !== 0) {
            fillRect(buf, cursorX + col * scale, y + row * scale, scale, scale, rgb, 1);
          }
        }
      }
    }
    cursorX += advance;
  }
}

function localizedFactionLabel(strings: ReplayCardStrings, faction: string): string {
  const key = String(faction || '').toLowerCase();
  return strings.factions[key] || String(faction || '').toUpperCase();
}

/**
 * Zero-dependency localized 1200x630 PNG social card renderer with full Unicode BMP support.
 */
export function renderReplayCardPng(meta: ReplayMeta, locale: SupportedLocale = 'en'): Buffer {
  const strings = REPLAY_CARD_STRINGS[locale] ?? REPLAY_CARD_STRINGS.en;
  const buf = new Uint8Array(CARD_W * CARD_H * 3);

  for (let y = 0; y < CARD_H; y++) {
    const t = y / CARD_H;
    const bgR = Math.round(7 + t * 8);
    const bgG = Math.round(12 + t * 14);
    const bgB = Math.round(20 + t * 22);
    const isGridY = y % 48 === 0;
    let idx = y * CARD_W * 3;
    for (let x = 0; x < CARD_W; x++) {
      const gridBoost = isGridY || x % 48 === 0 ? 6 : 0;
      buf[idx] = Math.min(255, bgR + gridBoost);
      buf[idx + 1] = Math.min(255, bgG + gridBoost + (gridBoost ? 4 : 0));
      buf[idx + 2] = Math.min(255, bgB + gridBoost + (gridBoost ? 8 : 0));
      idx += 3;
    }
  }

  const cyan: [number, number, number] = [44, 246, 255];
  const white: [number, number, number] = [240, 247, 255];
  const muted: [number, number, number] = [148, 174, 202];
  const amber: [number, number, number] = [255, 209, 102];

  drawBorderRect(buf, 20, 20, CARD_W - 40, CARD_H - 40, 2, cyan, 0.45);
  fillRect(buf, 44, 44, 8, 38, cyan, 1);
  drawUnicodeText(buf, `MALFUTURE // ${strings.headerSub}`, 66, 47, 2, cyan, 720);

  fillRect(buf, CARD_W - 376, 42, 328, 42, [16, 46, 62], 0.95);
  drawBorderRect(buf, CARD_W - 376, 42, 328, 42, 2, cyan, 0.8);
  drawUnicodeText(buf, strings.observerBadge, CARD_W - 356, 47, 2, white, 294);

  drawUnicodeText(buf, meta.title || strings.defaultTitle, 48, 114, 3, white, 1100);

  const teams = meta.teams.slice(0, 6);
  const cols = teams.length <= 2 ? 2 : 3;
  const gap = 18;
  const cardW = Math.floor((CARD_W - 96 - gap * (cols - 1)) / cols);
  const cardH = teams.length <= 3 ? 168 : 112;
  const startY = 194;

  for (let i = 0; i < teams.length; i++) {
    const tm = teams[i];
    const colIdx = i % cols;
    const rowIdx = Math.floor(i / cols);
    const cx = 48 + colIdx * (cardW + gap);
    const cy = startY + rowIdx * (cardH + 16);
    const hex = teamColorHex(tm.faction, tm.colorIndex);
    const rgb = parseHexRgb(hex);

    fillRect(buf, cx, cy, cardW, cardH, [14, 22, 36], 0.94);
    drawBorderRect(buf, cx, cy, cardW, cardH, 2, rgb, 0.55);
    fillRect(buf, cx, cy, 10, cardH, rgb, 1);

    const roleTag = tm.isWinner ? strings.winnerTag : strings.teamTag.replace('{n}', String(tm.allianceTeam));
    const factionLabel = localizedFactionLabel(strings, tm.faction);
    drawUnicodeText(buf, tm.name, cx + 22, cy + 16, 2, white, cardW - 34);
    drawUnicodeText(
      buf,
      `${factionLabel} · ${roleTag}`,
      cx + 22,
      cy + (cardH > 130 ? 64 : 58),
      1,
      tm.isWinner ? amber : muted,
      cardW - 34
    );
  }

  fillRect(buf, 48, 524, CARD_W - 96, 62, [11, 18, 30], 0.95);
  drawBorderRect(buf, 48, 524, CARD_W - 96, 62, 1, cyan, 0.35);
  drawUnicodeText(buf, `${strings.mapLabel}: ${meta.mapName}`, 68, 539, 2, muted, 430);
  drawUnicodeText(buf, `${strings.timeLabel}: ${formatReplayDuration(meta.durationSec)}`, 510, 539, 2, white, 220);

  fillRect(buf, CARD_W - 448, 534, 382, 42, cyan, 0.92);
  drawUnicodeText(buf, strings.ctaWatch, CARD_W - 432, 547, 1, [6, 12, 20], 350);

  return encodeRgbPng(CARD_W, CARD_H, buf);
}

export function renderReplayCardSvg(meta: ReplayMeta, locale: SupportedLocale = 'en'): string {
  const strings = REPLAY_CARD_STRINGS[locale] ?? REPLAY_CARD_STRINGS.en;
  const teams = meta.teams.slice(0, 6);
  const cols = teams.length <= 2 ? 2 : 3;
  const gap = 18;
  const cardW = Math.floor((1104 - gap * (cols - 1)) / cols);
  const cardH = teams.length <= 3 ? 168 : 112;

  const cardsSvg = teams
    .map((tm, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = 48 + col * (cardW + gap);
      const y = 194 + row * (cardH + 16);
      const color = teamColorHex(tm.faction, tm.colorIndex);
      const roleTag = tm.isWinner ? strings.winnerTag : strings.teamTag.replace('{n}', String(tm.allianceTeam));
      const sub = `${localizedFactionLabel(strings, tm.faction)} · ${roleTag}`;
      return `<g transform="translate(${x},${y})">
        <rect width="${cardW}" height="${cardH}" rx="6" fill="#0e1624" stroke="${color}" stroke-width="2" stroke-opacity="0.6"/>
        <rect width="10" height="${cardH}" rx="2" fill="${color}"/>
        <text x="24" y="42" fill="#f0f7ff" font-family="system-ui,sans-serif" font-size="22" font-weight="800">${escapeHtml(tm.name)}</text>
        <text x="24" y="76" fill="${tm.isWinner ? '#ffd166' : '#94aeca'}" font-family="system-ui,monospace" font-size="14" font-weight="700">${escapeHtml(sub)}</text>
      </g>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" lang="${escapeHtml(locale)}" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#070c14"/>
      <stop offset="100%" stop-color="#0f1a2c"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect x="20" y="20" width="1160" height="590" rx="8" fill="none" stroke="#2cf6ff" stroke-opacity="0.45" stroke-width="2"/>
  <rect x="44" y="46" width="8" height="34" fill="#2cf6ff"/>
  <text x="66" y="72" fill="#2cf6ff" font-family="system-ui,monospace" font-size="22" font-weight="800">MALFUTURE // ${escapeHtml(strings.headerSub)}</text>
  <rect x="824" y="44" width="328" height="38" rx="5" fill="#102e3e" stroke="#2cf6ff" stroke-width="2"/>
  <text x="988" y="70" text-anchor="middle" fill="#f0f7ff" font-family="system-ui,monospace" font-size="17" font-weight="800">${escapeHtml(strings.observerBadge)}</text>
  <text x="48" y="148" fill="#ffffff" font-family="system-ui,sans-serif" font-size="36" font-weight="900">${escapeHtml(meta.title || strings.defaultTitle)}</text>
  ${cardsSvg}
  <rect x="48" y="524" width="1104" height="62" rx="6" fill="#0b121e" stroke="#2cf6ff" stroke-opacity="0.35"/>
  <text x="68" y="562" fill="#94aeca" font-family="system-ui,monospace" font-size="20" font-weight="700">${escapeHtml(strings.mapLabel)}: ${escapeHtml(meta.mapName)} · ${escapeHtml(strings.timeLabel)}: ${escapeHtml(formatReplayDuration(meta.durationSec))}</text>
  <rect x="752" y="534" width="382" height="42" rx="5" fill="#2cf6ff"/>
  <text x="943" y="561" text-anchor="middle" fill="#060c14" font-family="system-ui,monospace" font-size="16" font-weight="900">${escapeHtml(strings.ctaWatch)}</text>
</svg>`;
}
