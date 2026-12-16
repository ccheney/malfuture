import {
  Workshop,
  paint,
  hull,
  ink,
  iron,
  porcelain,
  brass,
  amber,
  light,
  primary,
  mint,
  glass,
  steel,
  type Paint,
} from '../environment/workshop.js';
import type { CpuMesh, ModelMap } from '../models.js';
import { buildMachinePerson } from './machinePeople.js';
import { LEGENDS } from '../../game/legendRoster.js';
import type { FactionId } from '../../game/types.js';

const violet = paint([0.59, 0.33, 0.97], 0.4),
  pearl = paint([0.79, 0.93, 1], 0.12),
  citrine = paint([0.75, 1, 0.23], 0.64);
function halo(w: Workshop, y: number, r: number, color: Paint) {
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    w.box(Math.sin(a) * r, y, Math.cos(a) * r, r * 0.42, 0.065, 0.11, i % 3 === 0 ? light : color, a);
  }
}
function courier(w: Workshop, alt: boolean) {
  w.drum(0, 0.82, 0, 0.53, 1.22, hull, 6, 0.12);
  w.drum(0, 1.57, 0.21, 0.3, 0.45, pearl, 6, 0.38);
  w.box(0, 1.57, 0.55, 0.49, 0.13, 0.09, violet);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const a = s * (0.48 + i * 0.39);
      const x = s * (0.62 + i * 0.25);
      w.box(x, 1.29 - i * 0.145, -i * 0.26, 0.25, 2.13 - i * 0.28, 0.16, i === 1 ? glass : violet, 0.15 * s, -a, -0.35);
      w.box(x, 1.3 - i * 0.145, 0.1 - i * 0.26, 0.065, 2.02 - i * 0.28, 0.04, pearl, 0.15 * s, -a, -0.35);
    }
    w.beam([0, 1.09, 0.19], [0.45 * s, 0.72, 0.77], 0.18, iron);
  }
  w.box(0, 0.84, 0.72, 0.97, 0.28, 0.21, brass);
  for (let i = -2; i <= 2; i++)
    w.box(i * 0.16, 0.87, 0.85, 0.058, alt ? 0.1 : 0.13 + 0.07 * Math.cos(i * 2), 0.06, mint);
}
function keeper(w: Workshop, alt: boolean) {
  w.drum(0, 0.92, -0.23, 0.54, 0.65, hull, 7, 0.32, 1.6);
  for (const s of [-1, 1]) {
    for (let i = -1; i <= 1; i++) {
      const z = i * 0.7;
      w.beam([s * 0.31, 0.85, z * 0.4], [s * 0.99, 1.27, z], 0.17, iron);
      w.beam([s * 0.99, 1.27, z], [s * 1.31, 0.07, z * 1.56], 0.145, ink);
      w.drum(s * 0.99, 1.27, z, 0.14, 0.23, citrine, 5, 0.09);
    }
    w.beam([s * 0.18, 1.31, 0.51], [s * 0.45, 1.96, 0.91], 0.051, brass);
    w.drum(s * 0.45, 1.97, 0.91, 0.094, 0.12, light);
    w.box(s * 0.21, 1.28, 0.81, 0.25, 0.14, 0.17, citrine, 0, s * 0.4);
  }
  w.drum(0, 1.26, 0.52, 0.38, 0.46, ink, 7, 0.27);
  if (alt) for (const x of [-0.24, 0, 0.24]) w.drum(x, 1.39, -0.47, 0.13, 0.45, light, 6, 0.17);
  else
    for (let i = 0; i < 4; i++)
      w.box(0, 1.37 - i * 0.053, -0.16 - i * 0.24, 0.95 - i * 0.09, 0.18, 0.3, i === 0 ? citrine : steel, 0, 0, -0.24);
}
function director(w: Workshop, alt: boolean) {
  w.drum(0, 0.94, 0, 0.36, 1.43, porcelain, 7, 0.65);
  w.drum(0, 1.82, 0, 0.39, 0.57, brass, 8, 0.22);
  w.box(0, 1.83, 0.35, 0.44, 0.43, 0.135, pearl);
  w.box(0, 1.89, 0.43, 0.32, 0.058, 0.05, ink);
  for (const s of [-1, 1]) {
    w.box(s * 0.62, 1.2, 0, 0.31, 1.2, 0.31, hull, 0, s * 0.21);
    w.box(s * 0.79, 1.54, -0.19, 0.26, 1.29, 0.17, porcelain, 0, -s * 0.68);
    for (let i = 0; i < 4; i++)
      w.box(s * (0.98 + i * 0.15), 1.69 - i * 0.19, -0.23, 0.11, 0.76, 0.11, brass, 0, -s * 0.68);
  }
  for (let i = -1; i <= 1; i++) w.box(i * 0.22, 0.66, 0.55, 0.118, 0.27, 0.086, alt ? amber : mint, 0, i * 0.13);
  halo(w, 2.25, 0.67, brass);
  halo(w, 0.32, 0.79, primary);
}
export function createLegendModels() {
  const models: ModelMap<CpuMesh> = {};
  const shapes = { glassbone: courier, chitin: keeper, aurelia: director };
  for (const id of Object.keys(LEGENDS) as FactionId[])
    for (const style of ['first', 'second'])
      for (const awake of [0, 1]) {
        const w = new Workshop(),
          key = 'legend_' + id + '_' + style + '_' + awake;
        const worker = id === 'ironbloom' || id === 'rustborn';
        if (!worker) shapes[id](w, style === 'second');
        if (awake) {
          halo(w, 0.16, 1.51, amber);
          w.drum(0, worker ? 3.25 : 2.77, 0, 0.246, 0.43, primary, 5, 0.01);
          w.drum(0, worker ? 3.57 : 3.09, 0, 0.01, 0.21, light, 5, 0.246);
        }
        models[key] = worker ? buildMachinePerson(key, id === 'rustborn', style === 'second', w) : w.model(key);
      }
  for (const id of ['mirror', 'shell', 'heart']) {
    const w = new Workshop(),
      key = 'legend_' + id;
    w.drum(0, 0.16, 0, 0.44, 0.3, iron, 6, 0.67);
    if (id === 'mirror') {
      w.box(0, 1, 0, 0.96, 1.44, 0.12, violet);
      w.box(0, 1, 0.09, 0.78, 1.25, 0.08, pearl);
    } else {
      w.drum(0, 0.78, 0, 0.18, 1, citrine, 7, 0.43);
      if (id === 'heart') halo(w, 0.63, 0.9, mint);
    }
    models[key] = w.model(key);
  }
  return models;
}
