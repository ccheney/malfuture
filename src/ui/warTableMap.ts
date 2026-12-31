import type { WarOperation } from '../game/campaign/deadWeight/book.js';
import { departure } from '../game/campaign/deadWeight/scenario.js';
import type { SurveyGridCoord as Cell } from '../game/campaign/types.js';
import type { CampaignMapSpec } from '../game/map/campaign/types.js';
import { reportText } from '../i18n/warReports.js';
import { node } from './deadWeightDeskParts.js';
import { deskText as word } from './deadWeightDeskText.js';
import { warSurvey } from './warSurvey.js';

const side = 500;
const step = side / 5;
const col = (c: Cell) => c.charCodeAt(0) - 65;
const row = (c: Cell) => Number(c[1]) - 1;

// Draw hillshade and contours from the authored survey elevations. This map
// never samples world tiles, actors, camera visibility or undiscovered sites.
type Ground = Pick<CampaignMapSpec, 'cells' | 'roads'>;
function terrain(ctx: CanvasRenderingContext2D, { cells, roads }: Ground) {
  const heights = new Float32Array(25);
  const water = new Uint8Array(25);
  for (const cell of Object.values(cells)) {
    const i = col(cell.coord) + row(cell.coord) * 5;
    water[i] = Number(cell.surface.includes('water'));
    heights[i] = water[i] ? -0.4 : cell.elevation;
  }
  const image = ctx.createImageData(side, side);
  const { data } = image;
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t * t * (3 - 2 * t);
  const north = new Float32Array(side);
  for (let y = 0; y < side; y++) {
    const v = Math.max(0, Math.min(4, y / step - 0.5));
    const j = Math.min(3, Math.floor(v));
    let west = 0;
    for (let x = 0; x < side; x++) {
      const u = Math.max(0, Math.min(4, x / step - 0.5));
      const i = Math.min(3, Math.floor(u));
      const k = i + j * 5;
      const h = lerp(lerp(heights[k], heights[k + 1], u - i), lerp(heights[k + 5], heights[k + 6], u - i), v - j);
      const contour = Math.floor(h * 8);
      const line = (x > 0 && Math.floor(west * 8) !== contour) || (y > 0 && Math.floor(north[x] * 8) !== contour);
      const shade = 400 * ((x ? h - west : 0) + (y ? h - north[x] : 0));
      const sea = water[Math.floor(x / step) + Math.floor(y / step) * 5];
      const ink = (line ? 25 : 0) + shade + ((x + y) % 9 === 0 && sea ? 10 : 0);
      const p = (x + side * y) * 4;
      data[p] = 16 + h * 12 + ink * 0.5;
      data[p + 1] = 43 + h * 16 + ink;
      data[p + 2] = 55 + h * 14 + ink + sea * 20;
      data[p + 3] = 255;
      west = north[x] = h;
    }
  }
  ctx.putImageData(image, 0, 0);
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const road of roads) {
    ctx.beginPath();
    for (const c of road.cells) ctx.lineTo((col(c) + 0.5) * step, (row(c) + 0.5) * step);
    ctx.lineWidth = road.cls === 'arterial' ? 12 : 8;
    ctx.strokeStyle = '#091f2d';
    ctx.stroke();
    ctx.lineWidth -= 3;
    ctx.strokeStyle = '#779696';
    ctx.stroke();
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#152b36';
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.lineCap = 'butt';
  for (let i = 1; i < 50; i++) {
    const c = i * 10 + 0.5;
    ctx.beginPath();
    ctx.moveTo(c, 0);
    ctx.lineTo(c, side);
    ctx.moveTo(0, c);
    ctx.lineTo(side, c);
    ctx.strokeStyle = i % 10 ? '#a3def214' : '#9fdbed64';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

export function warTableMap(op: WarOperation, ground: Ground) {
  const root = node('div', 'dwf-survey');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', word('strategicMap'));
  const canvas = node('canvas', 'dwf-terrain');
  canvas.width = canvas.height = side;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (ctx?.createImageData) terrain(ctx, ground);
  root.append(canvas);
  const names = new Map(warSurvey(op).map((s) => [s.cell, s.label]));
  const origin = departure(op);
  if (!names.has(origin)) names.set(origin, reportText('Deployment'));
  const highlights = node('div', 'dw-map-focus');
  const position = (pin: HTMLElement, cell: Cell) => {
    pin.style.left = col(cell) * 20 + '%';
    pin.style.top = row(cell) * 20 + '%';
  };
  for (const [cell, label] of names) {
    const pin = node('div', 'dwf-location');
    position(pin, cell);
    if (cell === origin) pin.classList.add('is-home');
    if (
      col(cell) > 0 &&
      col(cell) < 4 &&
      !Array.from(names.keys()).some((other) => row(other) === row(cell) && Math.abs(col(cell) - col(other)) === 1)
    )
      pin.classList.add('is-isolated');
    pin.append(node('b', '', cell), node('span', '', label));
    root.append(pin);
  }
  root.append(highlights);
  function highlight(cells: readonly Cell[], selected: boolean) {
    highlights.replaceChildren();
    highlights.classList.toggle('is-selected', selected);
    for (const cell of cells) {
      const pin = node('div', 'dw-target');
      pin.dataset.warCell = cell;
      if (!names.has(cell)) pin.append(node('b', '', cell));
      position(pin, cell);
      highlights.append(pin);
    }
  }
  return { root, highlight };
}
