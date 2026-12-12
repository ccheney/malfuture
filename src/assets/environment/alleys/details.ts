import { SPIN_PART, type MeshVec3 } from '../../../engine/meshBuilder.js';
import { amber, brass, cedar, glass, ink, iron, paint, porcelain, type Paint, type Workshop } from '../workshop.js';

export const cinnabar = paint([0.72, 0.102, 0.061]);
export const jade = paint([0.073, 0.399, 0.338]);
export const saffron = paint([0.97, 0.516, 0.08]);
export const indigo = paint([0.147, 0.218, 0.465]);
export const rose = paint([0.828, 0.166, 0.327]);

// Back windows read from the reverse camera angle. Keep glazing on the wall
// and reserve volumetric framing for the main street.
export function rearWindows(
  m: Workshop,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  n: number,
  lit: Paint = amber
) {
  function pane(cx: number, depth: number, width: number, height: number, color: Paint) {
    const a = width * 0.5,
      b = height * 0.5;
    m.addQuad([cx + a, y - b, depth], [cx - a, y - b, depth], [cx - a, y + b, depth], [cx + a, y + b, depth], color);
  }
  pane(x, z - 0.005, w, h, ink);
  for (let i = 0; i < n; i++)
    pane(x + w * ((i + 0.5) / n - 0.5), z - 0.011, (w * 0.735) / n, h * 0.76, i % 3 === 1 ? glass : lit);
}

// One suspended span. Place each decoration at the exact joint of the catenary
// approximation so even the smallest lamps stay attached when they swing.
export function strand(
  m: Workshop,
  y: number,
  z: number,
  span: number,
  n: number,
  sag: number,
  hang: (x: number, y: number, i: number) => void
) {
  const points: MeshVec3[] = [];
  for (let i = 0; i <= n + 1; i++) {
    const u = (i * 2) / (n + 1) - 1;
    const x = span * u * 0.5,
      top = y - sag * (1 - u * u);
    points.push([x, top, z]);
    if (i === 0 || i > n) continue;
    const start = m.vertexCount;
    hang(x, top, i - 1);
    m.markSpinRange(start, SPIN_PART.PENDULUM, x, top);
  }
  m.addPipe(points, 0.014, 3, { ...ink, cap: false });
}

// Folded two-sided cloth. The hem kicks away from the building to catch light
// from above and the intervening pleat darkens on the unlit side.
export function drape(
  m: Workshop,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  dye: Paint,
  hem: Paint = brass
) {
  const heights = [0, 0.75, 0.84, 1];
  function point(i: number, t: number): MeshVec3 {
    const fold = i % 2 === 0 ? 0 : 0.13;
    return [
      x + w * ((i / 4 - 0.5) * (1 - 0.08 * t) + 0.05 * t),
      y - h * t * (1 - fold * 0.36),
      z + w * t * (fold + 0.19),
    ];
  }
  for (let i = 0; i < 4; i++)
    for (let k = 0; k < 3; k++) {
      const a = point(i, heights[k]),
        b = point(i + 1, heights[k]);
      const c = point(i + 1, heights[k + 1]),
        d = point(i, heights[k + 1]),
        color = k === 1 ? hem : dye;
      m.addQuad(a, d, c, b, color);
      m.addQuad(a, b, c, d, color);
    }
}

export function foldingDoors(
  m: Workshop,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  n: number,
  frame: Paint = ink,
  lit: Paint = amber
) {
  m.plate(x, y, z, w, h, frame);
  for (let i = 0; i < n; i++) {
    const dx = x + w * ((i + 0.5) / n - 0.5),
      pane = (w * 0.82) / n;
    m.plate(dx, y, z + 0.006, pane, h * 0.87, i % 4 === 1 ? glass : lit);
    m.plate(dx, y + h * 0.18, z + 0.011, pane, h * 0.055, frame);
    m.plate(dx, y - h * 0.29, z + 0.011, pane, h * 0.22, frame);
  }
}

// Sloped canvas with alternating stripes, a pointed valance and end braces.
export function awning(
  m: Workshop,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  dye: Paint,
  accent: Paint = porcelain
) {
  const drop = d * 0.42;
  for (let i = 0; i < 7; i++) {
    const left = x - w / 2 + (i * w) / 7,
      right = left + w / 7,
      color = i % 2 ? accent : dye;
    const a: MeshVec3 = [left, y, z],
      b: MeshVec3 = [right, y, z];
    const c: MeshVec3 = [left, y - drop, z + d],
      e: MeshVec3 = [right, y - drop, z + d];
    m.addQuad(a, c, e, b, color);
    m.addQuad(a, b, e, c, color);
    m.addTriangle(c, [(left + right) * 0.5, y - drop - 0.133, z + d], e, null, null, null, color);
  }
  for (const s of [-1, 1]) {
    const side = x + s * w * 0.451;
    m.beam([side, y - drop - 0.194, z], [side, y - drop, z + d], 0.04, iron);
  }
  m.box(x, y - drop - 0.014, z + d - 0.022, w + 0.027, 0.037, 0.036, cedar);
}
