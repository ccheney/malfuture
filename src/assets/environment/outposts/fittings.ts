import { WAVE7_SIGNAGE_MOUNTS } from '../../cityPropsWave7.js';
import type { CpuMesh, ModelMap } from '../../models.js';
import { install, ink, iron, steel, brass, paint, Workshop, type Paint } from '../workshop.js';

export const red = paint([0.69, 0.16, 0.095]),
  enamel = paint([0.106, 0.399, 0.417]),
  sand = paint([0.69, 0.547, 0.334]);
export const electric = paint([0.205, 0.833, 1], 1.25),
  flame = paint([1, 0.325, 0.085], 1.28);

// Reuse a machine's running gear at identity to retain its per-vertex animation pivots.
export function retrofit(models: ModelMap<CpuMesh>, id: string, detail: (m: Workshop) => void) {
  const base = models[id].parts.body.mesh;
  install(models, id, (m) => {
    m.merge(base);
    detail(m);
  });
}

// Keep equipment plates aligned with the render pass even with live signs off.
export function label(m: Workshop, id: string) {
  const { x, y, z, w, h, yaw = 0 } = WAVE7_SIGNAGE_MOUNTS[id][0];
  const sign = new Workshop();
  sign.box(0, 0, -0.058, w + 0.075, h + 0.072, 0.091, iron);
  sign.plate(0, 0, -0.009, w, h, ink);
  for (let i = -1; i <= 1; i++) sign.plate(i * w * 0.25, 0, -0.006, w * 0.14, h * 0.32, i === -1 ? brass : steel);
  m.merge(sign, x, y, z, 0, yaw);
}

export function ladder(m: Workshop, x: number, y: number, z: number, h: number) {
  for (const side of [-1, 1]) m.box(x + 0.125 * side, y + h / 2, z, 0.037, h, 0.04, iron);
  for (let offset = 0.1; offset < h; offset += 0.19) m.plate(x, y + offset, z + 0.014, 0.25, 0.043, brass);
}

// A flat radial stripe on a deck or the crown of a cylinder.
export function arc(
  m: Workshop,
  x: number,
  y: number,
  z: number,
  r: number,
  width: number,
  start: number,
  end: number,
  material: Paint
) {
  const point = (a: number, d: number) => [x + d * Math.cos(a), y, z + d * Math.sin(a)] as const;
  m.addQuad(point(start, r), point(start, r - width), point(end, r - width), point(end, r), material, [0, 1, 0]);
}
