import { Workshop, amber, beacon, glass, hull, ink, iron, light, paint, steel } from '../environment/workshop.js';

const ochre = paint([0.97, 0.54, 0.105]);
const enamel = paint([0.8, 0.238, 0.073]);
const limestone = paint([0.79, 0.744, 0.622]);
const shale = paint([0.45, 0.42, 0.397]);
const sides = [-1, 1];

// Broad enough to read at command height. Draw the diagonals directly on
// the face, without the projecting corners of rotated boxes.
function hazardBand(w: Workshop, y: number, z: number, width: number, count: number) {
  w.plate(0, y, z, width, 0.32, ink);
  const step = width / count;
  for (let i = 0; i < count; i++) {
    const x = -width / 2 + step * i;
    const a = step * 0.5;
    w.addQuad(
      [x, y - 0.16, z + 0.01],
      [x + a, y - 0.16, z + 0.01],
      [x + step, y + 0.16, z + 0.01],
      [x + a, y + 0.16, z + 0.01],
      ochre
    );
  }
}

function loadedSkip() {
  const w = new Workshop();
  // A flared bucket, with a serrated cutting edge and broken limestone
  // above the lip. Its four cables retract inside the overhead sheaves.
  w.addPrism(0, 1.48, 0.93, 4, 1.81, 1.22, 0.86, { ...enamel, aspectZ: 0.56 });
  w.box(0, 1.92, 0.93, 2.71, 0.15, 1.57, iron);
  w.box(0, 1.67, 1.56, 2.4, 0.33, 0.2, ink);
  hazardBand(w, 1.67, 1.665, 2.38, 5);
  for (let i = -2; i <= 2; i++) w.box(i * 0.384, 1.1, 1.47, 0.21, 0.16, 0.59, steel, 0, 0, 0.32);
  w.addPrism(-0.41, 2.15, 0.89, 6, 0.42, 0.86, 0.67, { ...limestone, aspectZ: 0.85, topOffsetX: -0.21 });
  w.addPrism(0.61, 2.13, 0.82, 5, 0.31, 0.66, 0.57, { ...shale, topOffsetZ: -0.13 });
  w.addPrism(0.27, 2.05, 1.35, 5, 0.17, 0.42, 0.39, { ...limestone, topOffsetX: 0.1 });
  for (const s of sides) {
    w.addCylinder(s * 1.33, 1.87, 0.93, 0.23, 0.23, 0.15, 8, { ...ochre, axis: 'x' });
    for (const d of sides) w.beam([s * 1.31, 1.91, 0.93], [s * 1.16, 4.27, 0.91 + d * 0.32], 0.075, ink);
  }
  return w.build();
}

// The two spillway loaders replace a three-by-two industrial plot. Set
// the truss back from the load so the bucket stays visible from overhead.
export function buildQuarryLoader() {
  const w = new Workshop();
  w.foot(5.88, 3.88);
  w.course(0, 0.17, 0.39, 3.58, 0.15, 2.7, 0.33, ink);
  for (let i = -3; i <= 3; i++) w.box(i * 0.46, 0.34, 0.39, 0.31, 0.07, 2.39, iron);
  for (const s of sides) {
    const x = s * 2.27;
    w.course(x, 0.17, 0, 1.1, 0.45, 3.48, 0.17, hull);
    w.box(x, 0.47, 1.75, 0.69, 0.14, 0.065, amber);
    for (const z of [-1.32, 1.2]) {
      w.beam([x, 0.57, z], [s * 2.03, 3.87, -0.54], 0.44, enamel);
      w.box(x, 0.79, z, 0.73, 0.47, 0.74, iron);
      w.box(x, 1.02, z, 0.76, 0.15, 0.77, ochre);
    }
    w.beam([x, 2.02, -0.99], [x, 2.02, 0.45], 0.17, steel);
    w.beam([s * 2.12, 2.51, -0.66], [s * 1.12, 3.73, -0.66], 0.21, iron);
    w.box(x, 3.99, -0.55, 1.06, 0.74, 1.04, hull);
    w.box(x, 4.39, -0.55, 1.14, 0.18, 1.13, ochre);
    w.drum(x, 4.56, -0.55, 0.23, 0.16, ink);
    w.drum(x, 4.72, -0.55, 0.14, 0.19, beacon);
    // Cantilever rail, triangular stay and paired hoist wheels.
    w.box(s * 1.16, 4.08, 0.16, 0.31, 0.31, 2.62, ochre);
    w.beam([s * 2.45, 4.33, -0.57], [s * 1.16, 4.17, 1.17], 0.15, steel);
    w.addCylinder(s * 1.16, 4.22, 0.91, 0.36, 0.36, 0.42, 10, { ...iron, axis: 'x' });
    w.addCylinder(s * 1.16, 4.22, 0.91, 0.21, 0.21, 0.46, 8, { ...ochre, axis: 'x' });
    w.box(s * 1.16, 4.11, 1.49, 0.32, 0.16, 0.055, light);
  }
  // Service ladder up the rear of the left trestle.
  for (const x of [-2.46, -1.98]) w.beam([x, 0.63, -1.65], [x, 3.92, -1.11], 0.075, steel);
  for (let i = 0; i < 8; i++) w.box(-2.22, 0.86 + i * 0.4, -1.62 + i * 0.066, 0.52, 0.078, 0.08, ochre);
  w.box(0, 3.98, -0.65, 4.19, 0.52, 0.86, ochre);
  w.box(0, 3.67, -0.65, 4.55, 0.14, 0.99, ink);
  hazardBand(w, 3.96, -0.205, 3.53, 7);
  w.addCylinder(0, 4.38, -0.63, 0.35, 0.35, 1.71, 10, { ...steel, axis: 'x' });
  for (const x of [-0.81, -0.21, 0.21, 0.81])
    w.addCylinder(x, 4.38, -0.63, 0.42, 0.42, 0.1, 10, { ...iron, axis: 'x' });
  // Enclosed operator cab on the far upright.
  w.course(2.22, 2.59, 0.62, 1.22, 0.32, 1.17, 0.18, hull);
  w.course(2.22, 2.91, 0.62, 1.19, 0.67, 1.14, 0.19, glass);
  w.course(2.22, 3.58, 0.62, 1.31, 0.16, 1.31, 0.21, ochre);
  w.vent(2.22, 3.74, 0.65, 0.84, 0.74);
  w.box(2.22, 3.25, 1.19, 0.07, 0.69, 0.07, iron);
  w.box(2.22, 2.76, 1.23, 0.59, 0.085, 0.08, light);
  const model = w.model('campaign_quarry_loader');
  model.nativeScale = true;
  model.parts.drivePistonSkip = { mesh: loadedSkip(), pivot: [0, 0, 0], parent: null };
  return model;
}
