import { Workshop, amber, blue, glass, ink, light, mint, paint, porcelain, steel } from '../environment/workshop.js';
import type { ModelMap } from '../models.js';

// Asta's two Delta-Bikes. A five-window cold case travels with the packet,
// so the blue spare can carry the last lights if the yellow bike goes down.
function courier(yellow: boolean, lamps: number) {
  const w = new Workshop();
  const enamel = yellow ? paint([1, 0.69, 0.04], 0.24) : blue;
  const beam = yellow ? amber : mint;
  for (const z of [-1.17, 1.22]) {
    w.addCylinder(0, 0.61, z, 0.62, 0.62, 0.44, 14, { ...ink, axis: 'x' });
    for (const side of [-1, 1]) {
      w.addCylinder(side * 0.24, 0.61, z, 0.49, 0.49, 0.08, 12, { ...beam, axis: 'x' });
      w.addCylinder(side * 0.29, 0.61, z, 0.35, 0.35, 0.09, 10, { ...glass, axis: 'x' });
      w.beam([side * 0.31, 0.61, z], [side * 0.36, 1.05, z * 0.25], 0.15, steel);
    }
  }
  w.course(0, 0.72, 0, 1.13, 0.55, 2.68, 0.31, enamel);
  w.course(0, 1.24, 0.39, 0.84, 0.34, 1.57, 0.3, glass);
  w.box(0, 1.21, 1.39, 0.7, 0.18, 0.18, light, 0, 0, 0.23);
  for (const side of [-1, 1]) {
    w.beam([side * 0.41, 1.12, 0.64], [side * 1.07, 1.45, -1.06], 0.2, enamel);
    w.beam([side * 0.5, 1.13, -0.85], [side * 1.07, 1.45, -1.06], 0.12, beam);
    w.box(side * 0.92, 1.48, -0.84, 0.085, 0.83, 0.33, porcelain, side * 0.35, -side * 0.24);
  }
  w.course(0, 1.2, -0.96, 1.07, 0.45, 1.04, 0.16, ink);
  if (lamps > 0) {
    w.box(0, 1.7, -0.96, 1.42, 0.2, 0.92, porcelain);
    for (let i = 0; i < 5; i++) w.box((i - 2) * 0.263, 1.86, -0.96, 0.18, 0.15, 0.64, i < lamps ? amber : ink);
  }
  return w.model('campaign_bike_' + (yellow ? 'yellow' : 'blue') + '_' + lamps);
}
export function createCourierModels(): ModelMap {
  const models: ModelMap = {};
  for (const yellow of [false, true])
    for (let lamps = 0; lamps <= 5; lamps++) {
      const model = courier(yellow, lamps);
      models[model.id] = model;
    }
  return models;
}
