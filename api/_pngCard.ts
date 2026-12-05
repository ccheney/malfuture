import { deflateSync } from 'node:zlib';
import { type ReplayMeta, lookupOwn } from './_replayStore.js';

const CARD_W = 1200;
const CARD_H = 630;

const FACTION_HEX: Readonly<Record<string, string>> = {
  ironbloom: '#e87a2e',
  glassbone: '#2cf6ff',
  aurelia: '#ffd166',
  chitin: '#7ee048',
  ashveil: '#c084fc',
  vesper: '#ff4d6d',
};

const TEAM_FALLBACK_HEX = ['#e87a2e', '#2cf6ff', '#7ee048', '#ffd166', '#c084fc', '#ff4d6d'];

// Compact 5x7 uppercase pixel bitmap font (columns packed top-to-bottom in bits 6..0, 5 bytes/glyph)
const FONT_5X7: Record<string, readonly number[]> = {
  ' ': [0x00, 0x00, 0x00, 0x00, 0x00],
  '!': [0x00, 0x00, 0x7d, 0x00, 0x00],
  '"': [0x00, 0x60, 0x00, 0x60, 0x00],
  '#': [0x24, 0x7e, 0x24, 0x7e, 0x24],
  $: [0x24, 0x2a, 0x7f, 0x2a, 0x12],
  '%': [0x62, 0x64, 0x08, 0x13, 0x23],
  '&': [0x36, 0x49, 0x55, 0x22, 0x05],
  "'": [0x00, 0x00, 0x60, 0x00, 0x00],
  '(': [0x00, 0x1c, 0x22, 0x41, 0x00],
  ')': [0x00, 0x41, 0x22, 0x1c, 0x00],
  '*': [0x14, 0x08, 0x3e, 0x08, 0x14],
  '+': [0x08, 0x08, 0x3e, 0x08, 0x08],
  ',': [0x00, 0x01, 0x06, 0x00, 0x00],
  '-': [0x08, 0x08, 0x08, 0x08, 0x08],
  '.': [0x00, 0x00, 0x03, 0x03, 0x00],
  '/': [0x02, 0x04, 0x08, 0x10, 0x20],
  '0': [0x3e, 0x45, 0x49, 0x51, 0x3e],
  '1': [0x00, 0x21, 0x7f, 0x01, 0x00],
  '2': [0x23, 0x45, 0x49, 0x49, 0x31],
  '3': [0x22, 0x41, 0x49, 0x49, 0x36],
  '4': [0x0c, 0x14, 0x24, 0x7f, 0x04],
  '5': [0x72, 0x51, 0x51, 0x51, 0x4e],
  '6': [0x1e, 0x29, 0x49, 0x49, 0x06],
  '7': [0x40, 0x47, 0x48, 0x50, 0x60],
  '8': [0x36, 0x49, 0x49, 0x49, 0x36],
  '9': [0x30, 0x49, 0x49, 0x4a, 0x3c],
  ':': [0x00, 0x00, 0x36, 0x36, 0x00],
  ';': [0x00, 0x01, 0x36, 0x00, 0x00],
  '<': [0x08, 0x14, 0x22, 0x41, 0x00],
  '=': [0x14, 0x14, 0x14, 0x14, 0x14],
  '>': [0x00, 0x41, 0x22, 0x14, 0x08],
  '?': [0x20, 0x40, 0x4d, 0x50, 0x20],
  '@': [0x3e, 0x41, 0x5d, 0x55, 0x1e],
  A: [0x3f, 0x48, 0x48, 0x48, 0x3f],
  B: [0x7f, 0x49, 0x49, 0x49, 0x36],
  C: [0x3e, 0x41, 0x41, 0x41, 0x22],
  D: [0x7f, 0x41, 0x41, 0x22, 0x1c],
  E: [0x7f, 0x49, 0x49, 0x49, 0x41],
  F: [0x7f, 0x48, 0x48, 0x48, 0x40],
  G: [0x3e, 0x41, 0x49, 0x49, 0x2f],
  H: [0x7f, 0x08, 0x08, 0x08, 0x7f],
  I: [0x00, 0x41, 0x7f, 0x41, 0x00],
  J: [0x02, 0x01, 0x41, 0x7e, 0x40],
  K: [0x7f, 0x08, 0x14, 0x22, 0x41],
  L: [0x7f, 0x01, 0x01, 0x01, 0x01],
  M: [0x7f, 0x20, 0x10, 0x20, 0x7f],
  N: [0x7f, 0x20, 0x10, 0x08, 0x7f],
  O: [0x3e, 0x41, 0x41, 0x41, 0x3e],
  P: [0x7f, 0x48, 0x48, 0x48, 0x30],
  Q: [0x3e, 0x41, 0x45, 0x42, 0x3d],
  R: [0x7f, 0x48, 0x4c, 0x4a, 0x31],
  S: [0x32, 0x49, 0x49, 0x49, 0x26],
  T: [0x40, 0x40, 0x7f, 0x40, 0x40],
  U: [0x7e, 0x01, 0x01, 0x01, 0x7e],
  V: [0x78, 0x06, 0x01, 0x06, 0x78],
  W: [0x7e, 0x01, 0x0e, 0x01, 0x7e],
  X: [0x63, 0x14, 0x08, 0x14, 0x63],
  Y: [0x70, 0x08, 0x07, 0x08, 0x70],
  Z: [0x43, 0x45, 0x49, 0x51, 0x61],
  '[': [0x00, 0x7f, 0x41, 0x41, 0x00],
  ']': [0x00, 0x41, 0x41, 0x7f, 0x00],
  _: [0x01, 0x01, 0x01, 0x01, 0x01],
  '|': [0x00, 0x00, 0x7f, 0x00, 0x00],
};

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

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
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
    raw[dstOff] = 0; // filter type None
    raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), dstOff + 1);
  }
  const compressed = deflateSync(raw, { level: 3 });

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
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

function drawText(
  buf: Uint8Array,
  text: string,
  x: number,
  y: number,
  scale: number,
  rgb: readonly [number, number, number],
  maxChars = 48
): void {
  const upper = String(text || '')
    .toUpperCase()
    .slice(0, maxChars);
  const advance = 6 * scale;
  for (let ci = 0; ci < upper.length; ci++) {
    const ch = upper[ci];
    const glyph = FONT_5X7[ch] || FONT_5X7[' '];
    const cx = x + ci * advance;
    for (let col = 0; col < 5; col++) {
      const bits = glyph[col];
      for (let row = 0; row < 7; row++) {
        if ((bits & (1 << (6 - row))) !== 0) {
          fillRect(buf, cx + col * scale, y + row * scale, scale, scale, rgb, 1);
        }
      }
    }
  }
}

/**
 * Zero-dependency 1200x630 PNG social card renderer for Twitter/X & Open Graph unfurls.
 */
export function renderReplayCardPng(meta: ReplayMeta): Buffer {
  const buf = new Uint8Array(CARD_W * CARD_H * 3);

  // Dark cyberpunk backdrop vertical gradient + faint tactical grid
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

  // Outer neon border + top header strip
  const cyan: [number, number, number] = [44, 246, 255];
  const white: [number, number, number] = [240, 247, 255];
  const muted: [number, number, number] = [148, 174, 202];
  const amber: [number, number, number] = [255, 209, 102];

  drawBorderRect(buf, 20, 20, CARD_W - 40, CARD_H - 40, 2, cyan, 0.45);
  fillRect(buf, 44, 46, 8, 34, cyan, 1);
  drawText(buf, 'MALFUTURE // NEON MONOLITH', 66, 50, 3, cyan, 32);

  // OBSERVER REPLAY pill top-right
  fillRect(buf, CARD_W - 350, 44, 302, 38, [16, 46, 62], 0.95);
  drawBorderRect(buf, CARD_W - 350, 44, 302, 38, 2, cyan, 0.8);
  drawText(buf, 'OBSERVER REPLAY', CARD_W - 324, 54, 3, white, 20);

  // Match title
  drawText(buf, meta.title || 'SKIRMISH REPLAY', 48, 114, 5, white, 35);

  // Player roster grid (up to 6 players cleanly tiled)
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

    const roleTag = tm.isWinner ? '* WINNER' : `TEAM ${tm.allianceTeam}`;
    drawText(buf, tm.name, cx + 22, cy + 18, 3, white, 16);
    drawText(
      buf,
      `${tm.faction.toUpperCase()} - ${roleTag}`,
      cx + 22,
      cy + (cardH > 130 ? 58 : 54),
      2,
      tm.isWinner ? amber : muted,
      24
    );
  }

  // Footer strip: Map + Duration + WATCH IN OBSERVER MODE badge
  fillRect(buf, 48, 524, CARD_W - 96, 62, [11, 18, 30], 0.95);
  drawBorderRect(buf, 48, 524, CARD_W - 96, 62, 1, cyan, 0.35);
  drawText(buf, `MAP: ${meta.mapName}`, 68, 545, 3, muted, 24);
  drawText(buf, `TIME: ${formatDuration(meta.durationSec)}`, 540, 545, 3, white, 14);

  fillRect(buf, CARD_W - 438, 534, 372, 42, cyan, 0.92);
  drawText(buf, 'WATCH IN OBSERVER MODE', CARD_W - 418, 545, 2, [6, 12, 20], 28);

  return encodeRgbPng(CARD_W, CARD_H, buf);
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderReplayCardSvg(meta: ReplayMeta): string {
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
      const sub = `${tm.faction.toUpperCase()} · ${tm.isWinner ? '★ WINNER' : `TEAM ${tm.allianceTeam}`}`;
      return `<g transform="translate(${x},${y})">
        <rect width="${cardW}" height="${cardH}" rx="6" fill="#0e1624" stroke="${color}" stroke-width="2" stroke-opacity="0.6"/>
        <rect width="10" height="${cardH}" rx="2" fill="${color}"/>
        <text x="24" y="42" fill="#f0f7ff" font-family="system-ui,sans-serif" font-size="22" font-weight="800">${escapeXml(tm.name)}</text>
        <text x="24" y="76" fill="${tm.isWinner ? '#ffd166' : '#94aeca'}" font-family="monospace" font-size="14" font-weight="700">${escapeXml(sub)}</text>
      </g>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#070c14"/>
      <stop offset="100%" stop-color="#0f1a2c"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect x="20" y="20" width="1160" height="590" rx="8" fill="none" stroke="#2cf6ff" stroke-opacity="0.45" stroke-width="2"/>
  <rect x="44" y="46" width="8" height="34" fill="#2cf6ff"/>
  <text x="66" y="72" fill="#2cf6ff" font-family="monospace" font-size="22" font-weight="800">MALFUTURE // NEON MONOLITH</text>
  <rect x="850" y="44" width="302" height="38" rx="5" fill="#102e3e" stroke="#2cf6ff" stroke-width="2"/>
  <text x="892" y="70" fill="#f0f7ff" font-family="monospace" font-size="18" font-weight="800">OBSERVER REPLAY</text>
  <text x="48" y="148" fill="#ffffff" font-family="system-ui,sans-serif" font-size="36" font-weight="900">${escapeXml(meta.title)}</text>
  ${cardsSvg}
  <rect x="48" y="524" width="1104" height="62" rx="6" fill="#0b121e" stroke="#2cf6ff" stroke-opacity="0.35"/>
  <text x="68" y="562" fill="#94aeca" font-family="monospace" font-size="20" font-weight="700">MAP: ${escapeXml(meta.mapName.toUpperCase())} · TIME: ${escapeXml(formatDuration(meta.durationSec))}</text>
  <rect x="762" y="534" width="372" height="42" rx="5" fill="#2cf6ff"/>
  <text x="786" y="561" fill="#060c14" font-family="monospace" font-size="18" font-weight="900">WATCH IN OBSERVER MODE</text>
</svg>`;
}
