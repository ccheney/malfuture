import { install, paint, ink, iron, steel, brass, porcelain } from '../environment/workshop.js';
import type { ModelMap } from '../models.js';
import { VERTEX_STRIDE } from '../../engine/meshBuilder.js';

const blue = paint([0.25, 0.75, 1], 1.12);
const red = paint([1, 0.12, 0.04], 1.04);
const gold = paint([0.72, 0.384, 0.083], 0, 0, 0.31);
const enamel = paint([0.83, 0.848, 0.8], 0, 0, 0.24);
const black = paint([0.038, 0.047, 0.066]);
const sides = [-1, 1];
const pi = Math.PI;

export function vehicleParts(models: ModelMap) {
  install(models, 'dwReceiver', (w) => {
    w.addBeveledBox(0, 0.58, 0, 2.43, 0.687, 3.723, 0.192, enamel);
    w.course(0, 0.917, 0, 1.82, 0.45, 2.946, 0.312, gold);
    w.box(0, 0.641, 1.862, 1.619, 0.106, 0.037, ink);
    for (const d of sides) {
      w.box(d * 0.56, 0.641, 1.883, 0.391, 0.069, 0.03, blue);
      w.addBeveledBox(d * 1.164, 0.39, 0, 0.681, 0.758, 3.384, 0.201, ink);
      for (let i = -2; i <= 2; i++) {
        w.addCylinder(d * 1.482, 0.391, i * 0.585, 0.26, 0.26, 0.131, 8, { ...steel, rot: [0, 0, pi / 2] });
      }
      w.vent(d * 0.544, 1.379, -0.813, 0.403, 0.774, enamel);
    }
    w.drum(0, 1.493, 0, 0.571, 0.255, ink, 10);
    w.drum(0, 1.702, 0, 0.249, 0.52, brass, 10, 0.485);
  });
  install(models, 'dwDish', (w) => {
    // Each mirrored panel folds about its base. Concave blind side to -Z.
    w.addCylinder(0, 0.595, -0.062, 0.756, 0.317, 0.363, 16, { ...gold, rot: [pi / 2, 0, 0] });
    w.addCylinder(0, 0.595, 0.136, 0.739, 0.723, 0.041, 16, { ...porcelain, rot: [pi / 2, 0, 0] });
    for (let i = 0; i < 6; i++) {
      const dx = Math.sin((i * pi) / 3),
        dy = Math.cos((i * pi) / 3);
      w.beam([dx * 0.68, 0.595 + dy * 0.68, 0.156], [0, 0.595, 0.621], 0.027, iron);
    }
    w.addCylinder(0, 0.595, 0.626, 0.097, 0.168, 0.188, 8, { ...red, rot: [pi / 2, 0, 0] });
  });
  install(models, 'dwCar', (w) => {
    w.addBeveledBox(0, 1.346, 0, 6.364, 2.01, 2.369, 0.306, black);
    for (const d of sides) {
      w.box(0, 0.534, d * 1.019, 6.362, 0.593, 0.543, iron);
      w.box(0, 0.531, d * 1.297, 5.549, 0.102, 0.022, blue);
      for (let i = -4; i <= 4; i++) {
        w.box(i * 0.686, 1.543, d * 1.188, 0.061, 1.283, 0.121, iron);
      }
      w.box(0, 1.553, d * 1.203, 1.206, 1.397, 0.093, ink);
      w.box(0, 1.556, d * 1.262, 0.037, 1.327, 0.036, steel);
      for (const e of sides) w.box(e * 2.754, 1.927, d * 1.197, 0.219, 0.117, 0.121, red);
      w.vent(d * 1.684, 2.361, 0, 2.105, 1.585, iron);
    }
  });
}

// Same shells in close-up and at command height. Both sealed cars have the
// same markings. Only the suspension gives away which one carries the record.
export function warVehicles(): ModelMap {
  const parts: ModelMap = {};
  vehicleParts(parts);
  const crawler = {
    id: 'campaign_dw_crawler',
    mesh: parts.dwReceiver.mesh,
    parts: {
      body: parts.dwReceiver.parts.body,
      dish: { ...parts.dwDish.parts.body, pivot: [0, 1.966, 0] as [number, number, number], parent: 'body' },
    },
  };
  // The camera car crosses screen left to right. Game vehicles face +Z.
  const mesh = parts.dwCar.parts.body.mesh;
  const vertices = mesh.vertices;
  for (let i = 0; i < vertices.length; i += VERTEX_STRIDE) {
    for (const j of [i, i + 3]) {
      const temp = vertices[j];
      vertices[j] = -vertices[j + 2];
      vertices[j + 2] = temp;
    }
  }
  const car = (id: string, lift: number) => ({
    id,
    mesh,
    parts: { body: { mesh, pivot: [0, lift, 0] as [number, number, number], parent: null } },
  });
  return {
    [crawler.id]: crawler,
    campaign_dw_car: car('campaign_dw_car', -0.115),
    campaign_dw_twin: car('campaign_dw_twin', 0.37),
  };
}
