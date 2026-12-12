/** Tracked camp, signal post, engine works and crowned keep from sheet 02. */
import type { BuildingBuilderContext } from '../primitives.js';
import type { RustbornPalette } from './palette.js';
import { Scrap, sides, turn, workshop } from './scrap.js';

function roadTrain(m: Scrap) {
  const { P } = m;
  // Armored sleeper cabin and tractor hood above two continuous crawler tracks.
  m.hull(0, 0.76, -0.05, 3.15, 0.5, 5.58, 0.32, P.scrapIron);
  m.container(0, 1.26, -1.18, 2.88, 1.48, 3.34, P.rustOrangeMatte);
  m.roof(0, 2.81, -1.18, 3.03, 0.28, 3.48);
  m.hull(0, 1.25, 1.1, 2.43, 1.36, 1.62, 0.19, P.zinc, 0.14);
  m.hull(0, 2.59, 1.08, 2.38, 0.18, 1.62, 0.2, P.rustOrange);
  m.addBox(0, 2.25, 1.87, 1.94, 0.64, 0.12, { ...P.sootIron, rot: [-0.13, 0, 0] });
  m.hull(0, 1.13, 2.43, 1.55, 0.9, 1.26, 0.19, P.primer, 0.08);
  m.grille(0, 1.51, 3.08, 1.25, 0.91, 7, P.zinc);
  m.addBox(0, 0.79, 3.11, 2.41, 0.2, 0.25, P.corrugatedTin);
  for (const a of sides) {
    const x = a * 1.31;
    m.panel(a * 0.456, 2.26, 1.96, 0.83, 0.45, P.glass);
    m.plate(a * 0.56, 2.78, 1.57, 0.46, 0.14, P.ochre);
    m.addCylinder(a * 0.91, 1.41, 2.96, 0.21, 0.21, 0.32, 8, { ...P.burntIron, axis: 'z' });
    m.addCylinder(a * 0.91, 1.41, 3.13, 0.14, 0.14, 0.045, 8, { ...P.weldArc, axis: 'z' });
    m.addBox(x, 0.64, 0.42, 0.7, 0.88, 4.38, P.sootIron);
    for (let i = -2; i <= 2; i++) {
      const z = 0.42 + i * 1.04;
      m.addCylinder(x, 0.66, z, 0.45, 0.45, 0.73, 8, { ...P.sootIron, axis: 'x' });
      m.addCylinder(a * 1.68, 0.66, z, 0.29, 0.29, 0.065, 7, { ...P.corrugatedTin, axis: 'x' });
      m.addCylinder(a * 1.72, 0.66, z, 0.135, 0.135, 0.08, 6, { ...P.burntIron, axis: 'x' });
    }
    for (let i = 0; i < 8; i++) m.addBox(x, 1.065, 2.53 - i * 0.538, 0.76, 0.1, 0.122, P.scrapIron);
    m.addBox(a * 1.168, 2.196, 1.093, 0.086, 0.432, 0.734, { ...P.glass, rot: [0, 0, a * 0.113] });
    m.rod([a * 1.173, 2.282, 1.446], [a * 1.491, 2.291, 1.483], 0.042);
    m.addBox(a * 1.536, 2.27, 1.497, 0.127, 0.301, 0.119, P.zinc);
    m.addBox(x, 1.13, 0.39, 0.98, 0.13, 5.02, P.primer);
    m.exhaust(a * 0.61, 2.94, -1.86, 1.07, 0.172);
    m.tarp(a * 2.47, 0.2, -0.73, 2.13, 1.77, 3.08);
    m.crate(a * 2.17, 0.2, 0.87, 0.66);
    m.drum(a * 2.94, 0.2, -0.01, 0.27);
  }
  for (let i = 0; i < 2; i++) {
    m.addCylinder(2.5, 0.32 + 0.22 * i, 2.3, 0.43, 0.43, 0.22, 9, P.sootIron);
    m.addCylinder(2.5, 0.35 + 0.22 * i, 2.3, 0.23, 0.23, 0.19, 9, P.zinc);
  }
}

/** Weld seams and buttresses interrupt the broad vertical faces of the citadel. */
export function rampart(m: Scrap, y: number, w: number, h: number) {
  const { P } = m;
  const k = w / 7;
  m.hull(0, y, 0, w, h, w, 0.79 * k, P.corrugatedTin, 0.32 * k);
  m.hull(0, y + h - 0.15, 0, w - 0.26 * k, 0.22, w - 0.26 * k, 0.62 * k, P.zinc);
  for (let i = 0; i < 4; i++) {
    const wall = new Scrap(P);
    for (const s of sides) {
      for (const x of [1.32, 2.37]) {
        wall.addBox(s * x * k, h * 0.415, -0.02 * k, 0.23 * k, h * 0.88, 0.41 * k, { ...P.primer, rot: [-0.24, 0, 0] });
        wall.panel(s * x * k, h * 0.18, 0.13 * k, 0.15 * k, 0.28, P.zinc);
      }
      wall.addBox(s * 1.8 * k, h * 0.56, -0.14 * k, 0.66 * k, h * 0.39, 0.1, {
        ...(s > 0 ? P.primer : P.scrapIron),
        rot: [-0.18, 0, 0],
      });
    }
    wall.addBox(0, h * 0.39, -0.05 * k, 1.97 * k, h * 0.78, 0.28, P.scrapIron);
    wall.panel(0, h * 0.36, 0.1 * k, 1.69 * k, h * 0.7, P.burntIron);
    for (let j = -3; j <= 3; j++) wall.panel(j * 0.22 * k, h * 0.35, 0.113 * k, 0.068 * k, h * 0.69, P.corrugatedTin);
    wall.panel(0, h * 0.58, 0.125 * k, 1.61 * k, h * 0.08, P.rustOrange);
    const a = (i * turn) / 4;
    m.merge(wall, (Math.sin(a) * w) / 2, y, (Math.cos(a) * w) / 2, 0, a);
  }
}

export function buildYard(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { part, finish } = workshop(ctx, P, 'yard', 4, 4);
  roadTrain(part('onlyTier1'));
  // The truck's roof ventilator and the mast on the upper tiers are independent.
  const fan = part('driveRotor1', [0, 3.18, -0.59]);
  fan.addCylinder(0, 0, 0, 0.46, 0.52, 0.14, 10, P.sootIron);
  for (let i = 0; i < 3; i++) fan.addBox(0, 0.08, 0, 0.83, 0.042, 0.12, { ...P.zinc, rot: [0, (i * turn) / 6, 0] });

  const fort = part('tier2');
  rampart(fort, 0.2, 6.95, 1.8);
  fort.hull(-2.07, 2.06, 0.65, 1.44, 0.86, 1.61, 0.11, P.scrapIron, 0.1);
  part('crane', [-2.07, 2.92, 0.65], null, 2).jib(0, 0, 0, -0.48, 1.85, 1.87, true);
  const post = part('onlyTier2');
  post.hull(0.34, 2.06, -0.51, 2.58, 1.96, 2.33, 0.24, P.corrugatedTin, 0.22);
  post.grille(0.34, 2.98, 0.57, 1.17, 1.16, 4);
  post.stairs(2.18, 2.06, 0.08, 0.82, 1.98, 2.22);
  post.hull(0.34, 4, -0.51, 3.42, 0.19, 3, 0.25, P.zinc);
  post.rail(0.34, 4.19, 0.94, 3.05);
  post.rail(-1.28, 4.19, -0.51, 2.63, true);
  post.hull(0.34, 4.18, -0.51, 2.16, 0.88, 1.91, 0.25, P.sootIron, -0.14);
  post.hull(0.34, 5.04, -0.51, 2.83, 0.51, 2.53, 0.18, P.hazardAmberMatte, 0.43);
  for (let i = 0; i < 4; i++) {
    const glass = new Scrap(P);
    glass.grille(0, 0, 0, i % 2 ? 1.62 : 1.83, 0.68, 3, P.weldArc);
    const a = (i * turn) / 4;
    const r = i % 2 ? 1.21 : 1.09;
    post.merge(glass, 0.34 + Math.sin(a) * r, 4.62, -0.51 + Math.cos(a) * r, 0, a);
  }
  post.hull(0.16, 5.54, -0.36, 0.63, 0.137, 0.521, 0.09, P.zinc);
  post.rod([0.573, 5.41, -0.199], [0.573, 6.109, -0.199], 0.039);
  post.addBox(0.573, 5.929, -0.199, 0.521, 0.041, 0.042, P.zinc);
  post.rod([0.34, 5.54, -0.51], [0.34, 6.34, -0.51], 0.045);
  post.flood(-0.66, 5.27, -0.38, 0.48);
  for (const a of sides) {
    post.rail(a * 3.09, 2.07, 0, 4.89, true);
    post.rail(a * 1.41, 2.07, a * 3.06, 2.56);
    post.drum(a * 1.4, 2.07, 1.95, 0.28);
  }
  const bastion = part('tier3');
  for (const a of sides) {
    for (const b of sides) {
      const x = a * 2.87,
        z = b * 2.87;
      bastion.addCylinder(x, 1.44, z, 0.62, 0.85, 2.48, 8, { ...P.corrugatedTin, capBottom: false });
      bastion.addCylinder(x, 2.62, z, 0.78, 0.76, 0.19, 8, P.zinc);
      bastion.addCylinder(x, 2.74, z, 0.63, 0.66, 0.1, 8, P.scrapIron);
    }
    for (let j = -2; j <= 2; j++) {
      bastion.addBox(a * 3.09, 2.23, j * 0.92, 0.39, 0.41, 0.46, P.primer);
      bastion.addBox(j * 0.92, 2.23, a * 3.09, 0.46, 0.41, 0.39, P.primer);
    }
    bastion.stack(1.9, 2.06, -1.9 + a * 0.46, 5.68, 0.265, true);
  }
  bastion.hull(1.92, 2.07, -1.88, 1.42, 1.29, 2.09, 0.19, P.scrapIron);
  bastion.grille(1.94, 2.83, -0.83, 1.01, 0.7, 4, P.dieselEmber);
  const works = part('onlyTier3');
  works.container(-0.39, 2.08, 0.25, 2.79, 1.08, 3.29);
  works.container(-0.42, 3.2, -0.06, 2.29, 1.08, 2.83, P.rustOrange);
  works.engine(-0.42, 4.32, -0.06, 1.24);
  works.hull(1.71, 2.07, 0.82, 1.56, 1.76, 2.53, 0.18, P.corrugatedTin, 0.14);
  works.grille(1.71, 2.9, 2.07, 1.24, 1.09, 6, P.dieselEmber);
  for (let i = -1; i <= 1; i++)
    works.addPipe(
      [
        [0.51, 4.05, 0.8 + i * 0.54],
        [1.29, 4.17, 0.8 + i * 0.54],
        [1.59, 3.93, 0.8 + i * 0.54],
        [1.59, 3.67, 0.8 + i * 0.54],
      ],
      0.105,
      6,
      P.zinc
    );
  works.jib(2.68, 2.79, 2.66, -1.22, -0.36, 1.44);
  works.flood(-2.86, 2.79, 2.87, 0.47);
  part('drivePiston3', [-0.42, 5.44, -0.06]).addBox(0, 0, 0, 0.55, 0.24, 1.91, P.hazardAmber);

  const keep = part('tier4');
  keep.hull(0, 2.07, -0.08, 3.14, 2.29, 3.57, 0.35, P.zinc, 0.31);
  keep.grille(0, 3.44, 1.59, 1.47, 0.46, 5, P.ochre);
  keep.grille(0, 2.618, 1.713, 0.842, 0.924, 2, P.corrugatedTin);
  keep.rod([-1.338, 2.071, 1.488], [-1.117, 4.298, 1.234], 0.13, P.primer);
  keep.rod([1.338, 2.071, 1.488], [1.117, 4.298, 1.234], 0.13, P.primer);
  keep.hull(0, 2.079, -2.179, 1.389, 0.819, 1.345, 0.121, P.primer);
  keep.stack(0, 2.888, -2.497, 5.129, 0.274, true);
  keep.hull(0, 4.34, -0.08, 3.5, 0.3, 3.91, 0.58, P.scrapIron);
  keep.hull(0, 4.62, -0.08, 3.62, 0.13, 4.06, 0.64, P.zinc);
  keep.rail(0, 4.75, 1.89, 2.41);
  for (const a of sides) keep.rail(a * 1.711, 4.75, -0.381, 2.138, true);
  keep.hull(0, 4.73, -0.12, 2.19, 1.54, 2.26, 0.27, P.corrugatedTin, 0.24);
  keep.addCylinder(0, 6.31, -0.12, 1.31, 0.98, 0.44, 8, P.glass);
  keep.addCylinder(0, 6.63, -0.12, 1.49, 1.34, 0.24, 8, P.rustOrange);
  keep.addCylinder(0, 6.8, -0.12, 1.21, 1.24, 0.16, 8, P.zinc);
  for (let i = 0; i < 10; i++) {
    const a = (i * turn) / 10;
    keep.addPrism(Math.cos(a) * 1.34, 7.13, -0.12 + Math.sin(a) * 1.34, 4, 0.015, 0.177, i % 2 ? 1.39 : 0.91, {
      ...P.corrugatedTin,
      topOffsetX: 0.25 * Math.cos(a),
      topOffsetZ: 0.25 * Math.sin(a),
    });
  }
  for (const a of sides) {
    keep.jib(a * 1.28, 4.75, 0.82, a * 1.52, 0.87, 1.68);
    keep.flood(a * 2.86, 2.79, 2.87, 1.34, 4);
    if (a === 1) keep.flood(a * 2.86, 2.79, -2.87, 0.77, 3);
  }
  const radar = part('radar', [-2.87, 2.79, -2.87], null, 2);
  radar.addCylinder(0, 0.59, 0, 0.04, 0.086, 1.18, 6, P.oiledSteel);
  radar.addBox(0, 0.93, 0, 1.15, 0.074, 0.08, P.zinc);
  radar.addCylinder(0.49, 1.02, 0, 0.24, 0.14, 0.19, 8, { ...P.tarpCanvas, axis: 'z', rot: [-0.47, 0, 0] });
  fort.addBox(-2.87, 2.42, -2.87, 0.65, 0.74, 0.63, P.primer);
  part('beacon', [0, 1.24, 0], 'radar', 2).addCylinder(0, 0, 0, 0.086, 0.095, 0.13, 6, P.strobeAmber);
  return finish(
    [
      [1.9, 5.68, -2.36, 3],
      [1.9, 5.68, -1.44, 3],
    ],
    4.81
  );
}
