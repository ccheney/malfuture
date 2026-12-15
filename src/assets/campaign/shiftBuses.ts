import {
  Workshop,
  amber,
  blue,
  brass,
  glass,
  ink,
  iron,
  light,
  mint,
  porcelain,
  steel,
} from '../environment/workshop.js';

// Two municipal coaches on the existing heavy vehicle chassis. May has an
// illuminated roof board. Brother carries a spare and one mismatched hub.
export function buildShiftBus(driver: 'may' | 'brother') {
  const w = new Workshop();
  const repaired = driver === 'brother';
  const enamel = repaired ? blue : brass;
  w.course(0, 0.43, 0, 1.62, 0.42, 4.05, 0.17, ink);
  w.course(0, 0.87, 0, 1.82, 0.71, 4.36, 0.18, enamel);
  w.course(0, 1.26, 0, 1.85, 0.13, 4.39, 0.18, porcelain);
  w.course(0, 1.64, 0, 1.8, 0.68, 4.32, 0.2, glass);
  w.course(0, 2.04, 0, 1.9, 0.18, 4.43, 0.21, porcelain);
  w.box(0, 1.67, 2.17, 0.06, 0.71, 0.05, steel);
  w.box(0, 0.65, 2.19, 1.74, 0.14, 0.15, iron);
  w.box(0, 0.97, 2.19, 0.8, 0.24, 0.04, ink);
  w.box(0, 2.17, 1.83, 1.21, 0.33, 0.34, iron);
  w.box(0, 2.18, 2.01, 0.97, 0.14, 0.04, repaired ? mint : amber);
  for (const sign of [-1, 1]) {
    for (let n = -2; n <= 2; n++) w.box(sign * 0.9, 1.64, n * 0.78, 0.06, 0.67, 0.065, enamel);
    w.box(sign * 0.62, 1, 2.18, 0.29, 0.19, 0.06, light);
    w.box(sign * 0.67, 0.95, -2.18, 0.19, 0.24, 0.05, amber);
    w.box(sign * 0.55, 2.17, 0, 0.08, 0.08, 2.87, steel);
    for (const axle of [-1.38, 1.37]) {
      w.addCylinder(sign * 0.88, 0.45, axle, 0.44, 0.44, 0.24, 12, { ...ink, axis: 'x' });
      w.addCylinder(sign * 1.01, 0.45, axle, 0.24, 0.24, 0.055, 10, {
        ...(repaired && axle < 0 ? brass : steel),
        axis: 'x',
      });
    }
  }
  w.box(0, 2.21, 0.55, 0.88, 0.17, 0.92, enamel);
  for (let n = 0; n < 4; n++) w.box(0, 2.31, 0.32 + n * 0.15, 0.67, 0.04, 0.07, iron);
  if (repaired) {
    w.drum(0, 2.27, -0.8, 0.46, 0.25, ink, 12);
    w.drum(0, 2.41, -0.8, 0.28, 0.04, brass, 10);
    w.box(0, 2.46, -0.8, 0.11, 0.05, 1.01, steel);
  } else {
    w.box(0, 2.17, -0.9, 0.8, 0.08, 0.95, glass);
    w.box(0, 2.22, -0.9, 0.56, 0.045, 0.61, mint);
  }
  return w.model('campaign_bus_' + driver);
}
