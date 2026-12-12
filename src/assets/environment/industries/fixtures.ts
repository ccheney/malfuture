import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import { type Paint, type Workshop, ink, iron, steel, porcelain, light, amber, paint } from '../workshop.js';

export type District = Record<string, (m: Workshop) => void>;
export const vermilion = paint([0.86, 0.145, 0.078]);
export const enamel = paint([0.078, 0.49, 0.477]);
export const flash = { ...light, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE };
export const flow = (m: Paint): Paint => ({ ...m, blinkMode: BLINK_MODE.PIPELINE_PULSE });

export function shutter(m: Workshop, x: number, y: number, z: number, w: number, h: number, edge: Paint) {
  m.box(x, y + h * 0.5, z, w, h, 0.058, ink);
  for (let i = 0; i < 7; i++)
    m.plate(x, y + h * (0.09 + i * 0.13), z + 0.032, w * 0.89, h * 0.112, i === 0 ? edge : steel);
  m.box(x, y + h, z + 0.049, w + 0.095, 0.061, 0.139, edge);
  m.plate(x - w * 0.313, y + h, z + 0.122, w * 0.23, 0.023, light);
}

export function cargo(m: Workshop, x: number, y: number, z: number, w: number, h: number, d: number, body: Paint) {
  m.box(x, y + h * 0.5, z, w, h, d, body);
  for (const s of [-1, 1]) {
    m.box(x + s * w * 0.308, y + h * 0.5, z, w * 0.104, h + 0.018, d + 0.02, iron);
    m.plate(x + s * w * 0.181, y + h * 0.55, z + d * 0.5 + 0.003, w * 0.19, h * 0.34, s > 0 ? porcelain : ink);
  }
}

export function fan(m: Workshop, x: number, y: number, z: number, r: number, rim: Paint) {
  m.addPrism(x, y, z, 12, r, r, 0.072, { ...rim, axis: 'z', capBottom: false });
  m.addPrism(x, y, z + 0.042, 12, r * 0.866, r * 0.866, 0.038, { ...ink, axis: 'z', capBottom: false });
  const start = m.vertexCount;
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 0.4;
    m.box(
      x + Math.cos(a) * r * 0.484,
      y + Math.sin(a) * r * 0.484,
      z + 0.075,
      r * 0.63,
      r * 0.213,
      0.028,
      i === 0 ? rim : steel,
      0,
      a + 0.18
    );
  }
  m.markSpinRange(start, SPIN_PART.TURBINE_Z, x, y);
  m.addPrism(x, y, z + 0.09, 6, r * 0.203, r * 0.24, 0.054, { ...iron, axis: 'z', capBottom: false });
}

// A continuous folded roof, with end panels, raised seams and no buried faces.
export function vault(
  m: Workshop,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  roof: Paint,
  trim: Paint,
  n = 8
) {
  for (let i = 0; i < n; i++) {
    const a = (i * Math.PI) / n,
      b = ((i + 1) * Math.PI) / n;
    const xa = x + Math.cos(a) * w * 0.5,
      xb = x + Math.cos(b) * w * 0.5;
    const ya = y + Math.sin(a) * h,
      yb = y + Math.sin(b) * h;
    const front = z + d * 0.5,
      back = z - d * 0.5;
    m.addQuad([xa, ya, front], [xa, ya, back], [xb, yb, back], [xb, yb, front], roof, [0, 1, 0]);
    for (const s of [-1, 1]) {
      const edge = z + s * d * 0.5;
      m.addTriangle([x, y, edge], [xa, ya, edge], [xb, yb, edge], null, null, null, trim, [0, 0, s]);
    }
    if (i > 0) m.box(xa, ya + 0.01, z, 0.034, 0.032, d + 0.022, i === n * 0.5 ? amber : iron);
  }
}

// Side-facing clerestories stay readable when lots turn away from a road.
export function clerestory(m: Workshop, x: number, y: number, z: number, d: number, glazing: Paint) {
  const s = Math.sign(x),
    face = x + s * 0.039;
  m.box(x, y, z, 0.07, 0.316, d, ink);
  for (let i = 0; i < 5; i++) {
    const a = z + (i - 2.384) * d * 0.19,
      b = a + d * 0.143;
    m.addQuad(
      [face, y - 0.108, a],
      [face, y + 0.108, a],
      [face, y + 0.108, b],
      [face, y - 0.108, b],
      i === 1 ? steel : glazing,
      [s, 0, 0]
    );
  }
  m.box(x, y + 0.153, z, 0.134, 0.054, d + 0.031, steel);
}
