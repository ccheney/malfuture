import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  type Workshop,
  type Paint,
  steel,
  iron,
  ink,
  paint,
  brass,
  leaf,
  moss,
  lime,
  concrete,
  soil,
  porcelain,
} from '../workshop.js';

export type Relics = Record<string, (m: Workshop) => void>;
export const edges = [-1, 1];
export const rust = paint([0.51, 0.203, 0.105], 0, 0, 0.462);
export const oxide = paint([0.122, 0.416, 0.38], 0, 0, 0.325);
export const saffron = paint([0.973, 0.528, 0.094]);
export const violet = paint([0.373, 0.239, 0.498]);
export const magenta = { ...paint([1, 0.186, 0.544], 0.871), blinkMode: BLINK_MODE.DYING_NEON };
export const coolant = { ...paint([0.241, 0.943, 0.953], 0.758), blinkMode: BLINK_MODE.PIPELINE_PULSE };
export const acid = { ...paint([0.693, 1, 0.111], 0.603), blinkMode: BLINK_MODE.VALVE_INDICATOR };

// Keep the corners open to the local terrain. Footings tell the history of
// the site even when the working machinery hides most of its foundation.
export function ballast(m: Workshop, kind: 'broken' | 'gravel' | 'ties' | 'heath' | 'service' = 'broken') {
  m.drum(0, -0.046, 0, 0.781, 0.236, kind === 'heath' ? leaf : soil, 7, 0.93, 0.934);
  if (kind === 'ties') {
    for (let i = -2; i <= 2; i++) m.box(0, 0.057, i * 0.327, 1.49, 0.103, 0.177, i % 2 ? concrete : rust, i * 0.022);
    for (const s of edges) m.box(s * 0.533, 0.128, 0, 0.094, 0.084, 1.767, iron);
    return;
  }
  if (kind === 'service') {
    m.course(0, 0.019, 0, 1.643, 0.128, 1.521, 0.302, iron);
    for (const s of edges) {
      m.box(s * 0.311, 0.113, 0, 0.544, 0.081, 1.452, steel);
      for (let i = 0; i < 4; i++)
        m.plate(s * (0.119 + i * 0.114), 0.158, 0.682, 0.069, 0.074, i % 2 ? ink : saffron, true);
      m.box(s * 0.737, 0.157, 0, 0.067, 0.061, 0.712, rust);
    }
    return;
  }
  for (const s of edges) {
    m.box(s * 0.311, 0.073, s * 0.066, 0.618, 0.139, 1.363, s < 0 ? concrete : iron, s * 0.091, 0, s * 0.038);
    for (let i = 0; i < 3; i++) {
      m.drum(
        s * (0.453 + i * 0.144),
        0.057,
        -s * (0.649 - i * 0.168),
        0.098 - 0.012 * i,
        0.19 + i * 0.043,
        kind === 'heath' ? (i === 1 ? leaf : moss) : i === 1 ? soil : steel,
        5,
        0.175
      );
    }
    if (kind === 'gravel') {
      for (let i = 0; i < 4; i++)
        m.drum(
          s * (0.642 - i * 0.193),
          0.075,
          s * (0.532 + i * 0.078),
          0.116 - i * 0.017,
          0.223 + i * 0.041,
          i === 2 ? rust : soil,
          5,
          0.162
        );
    }
    if (kind === 'heath') {
      for (let i = 0; i < 5; i++)
        m.box(
          s * (0.617 - i * 0.115),
          0.161,
          s * (0.571 + i * 0.039),
          0.094,
          0.487 - i * 0.041,
          0.076,
          i % 2 ? moss : lime,
          0,
          s * (i * 0.245 - 0.576)
        );
    }
  }
}
export function creeper(m: Workshop, x: number, y: number, z: number, h: number) {
  m.beam([x, y, z], [x + 0.073, y - h, z + 0.038], 0.039, leaf);
  for (let i = 0; i < 5; i++) {
    const s = i % 2 ? 1 : -1;
    m.box(
      x + 0.019 * i + s * 0.046,
      y - i * h * 0.211,
      z + 0.042,
      0.148 - i * 0.009,
      0.097,
      0.068,
      i % 3 ? moss : lime,
      0,
      s * 0.616
    );
  }
}
export function gauge(m: Workshop, x: number, y: number, z: number, w: number, tint: Paint) {
  m.box(x, y, z, w, w * 0.678, 0.089, ink);
  for (let j = -2; j <= 2; j++)
    m.plate(
      x + j * w * 0.156,
      y,
      z + 0.049,
      w * 0.081,
      w * (0.193 + Math.abs(j - 1) * 0.09),
      j === 1 ? porcelain : tint
    );
  m.box(x, y + w * 0.357, z, w + 0.061, 0.049, 0.156, steel);
}
export function drumSet(m: Workshop, x: number, z: number, tint: Paint) {
  m.drum(x, 0.349, z, 0.171, 0.477, tint, 7, 0.188);
  for (const y of [0.248, 0.512]) m.drum(x, y, z, 0.197, 0.055, iron, 7);
  m.drum(x - 0.045, 0.593, z, 0.044, 0.024, brass, 5);
}
export function windmill(m: Workshop, x: number, z: number, y: number, r: number, n: number, tint: Paint) {
  m.addPrism(x, y, z - 0.154, 7, r * 0.166, r * 0.228, 0.446, { ...iron, axis: 'z' });
  const start = m.vertexCount;
  for (let i = 0; i < n; i++) {
    const a = (i * 2 * Math.PI) / n;
    const c = Math.cos(a),
      s = Math.sin(a);
    m.beam([x, y, z + 0.062], [x + c * r * 0.88, y + s * r * 0.88, z + 0.062], 0.038, steel);
    m.box(
      x + c * r * 0.621,
      y + s * r * 0.621,
      z + 0.082,
      r * 0.699,
      r * (n > 4 ? 0.161 : 0.188),
      0.05,
      i === 0 ? tint : porcelain,
      0,
      a + 0.165
    );
    m.box(x + c * r * 0.885, y + s * r * 0.885, z + 0.107, r * 0.094, r * 0.202, 0.044, rust, 0, a + 0.165);
  }
  m.markSpinRange(start, SPIN_PART.TURBINE_Z, x, y);
  m.addPrism(x, y, z + 0.134, 7, r * 0.092, r * 0.173, 0.136, { ...tint, axis: 'z' });
}
