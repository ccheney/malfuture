/** Boiler house, tank farm, ingot store and pumpjack from Rustborn sheet 06. */
import type { BuildingBuilderContext } from '../primitives.js';
import type { RustbornPalette } from './palette.js';
import { buildYard } from './yard.js';
import { buildExtractor, buildRefinery } from './processing.js';
import { flat, Scrap, sides, turn, workshop } from './scrap.js';

function buildPower(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'power', 3, 2);
  body.container(-1.96, 0.2, -0.28, 1.25, 1.15, 2.42);
  body.container(-1.96, 1.39, -0.37, 1.19, 1.09, 2.22, P.rustOrangeMatte);
  body.hull(0.46, 0.2, -0.46, 3.56, 1.97, 2.32, 0.3, P.corrugatedTin, 0.15, P.chalkStencil);
  for (const a of sides) body.plate(0.46 + a * 1.36, 2.18, -0.46, 0.3, 1.6, P.rustOrangeMatte);
  body.hull(0.95, 0.2, 0.94, 1.6, 1.53, 1.18, 0.2, P.rustPlate, 0.11, P.ochre);
  body.grille(0.95, 0.91, 1.52, 0.98, 0.97, 5, P.dieselEmber);
  body.addBox(0.94, 0.31, 1.71, 1.15, 0.12, 0.4, { ...P.zinc, rot: [0.48, 0, 0] });
  for (const x of [0.54, 1.54]) body.stack(x, 2.17, -0.93, 4.24, 0.272, true);
  for (const a of sides) {
    body.addPipe(
      [
        [-1.54, 2.12, -0.87 + 0.71 * a],
        [-0.91, 2.52, -0.87 + 0.71 * a],
        [-0.34, 2.52, -0.87 + 0.71 * a],
        [-0.34, 2.12, -0.87 + 0.71 * a],
      ],
      0.118,
      6,
      P.zinc
    );
    body.drum(-1.96 + 0.28 * a, 0.2, 1.38, 0.233);
  }
  body.addPipe(
    [
      [1.77, 0.71, 1.074],
      [1.88, 0.351, 1.476],
      [2.072, 0.37, 1.68],
      [2.263, 0.429, 1.52],
    ],
    0.059,
    5,
    P.sootIron
  );
  body.addPipe(
    [
      [2.129, 1.746, -0.637],
      [2.431, 1.69, -0.274],
      [2.441, 1.087, 0.669],
    ],
    0.118,
    6,
    P.zinc
  );
  // Open spoked flywheel and two radial fans drive the furnace.
  body.addCylinder(-0.64, 1.31, 0.96, 0.67, 0.67, 0.83, 14, { ...P.rustOrangeMatte, axis: 'z' });
  body.addCylinder(-0.64, 1.31, 0.94, 0.69, 0.69, 0.18, 12, { ...P.dieselEmber, axis: 'z' });
  const wheel = part('driveDrum', [-0.64, 1.31, 1.44]);
  wheel.addCylinder(0, 0, 0, 0.217, 0.24, 0.42, 8, { ...P.rustOrange, axis: 'z' });
  for (let i = 0; i < 12; i++) {
    const a = (i * turn) / 12;
    wheel.addBox(0.72 * Math.sin(a), 0.72 * Math.cos(a), 0, 0.41, 0.2, 0.24, {
      ...flat(i % 3 ? P.zinc : P.ochre),
      rot: [0, 0, -a],
    });
    if (i % 2 === 0) wheel.rod([0, 0, 0], [0.67 * Math.sin(a), 0.67 * Math.cos(a), 0], 0.083, P.primer);
  }
  for (const a of sides) {
    const x = 0.63 + 0.47 * a;
    body.addCylinder(x, 2.19, 0.01, 0.44, 0.45, 0.17, 9, P.scrapIron);
    const fan = part(a === 1 ? 'turbine' : 'turbine2', [x, 2.32, 0.01]);
    for (let i = 0; i < 3; i++)
      fan.addBox(0, 0, 0, 0.78, 0.085, 0.18, { ...flat(P.ochre), rot: [0, (turn * i) / 6, 0] });
  }
  const vent = part('heatVent', [0.94, 1.69, 0.78]);
  vent.addBox(0, 0.025, 0.31, 1.23, 0.105, 0.62, P.rustOrange);
  body.addBox(2.28, 0.7, 0.95, 0.81, 0.98, 1.14, P.scrapIron);
  for (const x of [2.06, 2.48])
    for (let i = 0; i < 4; i++)
      body.addCylinder(x, 1.26 + i * 0.115, 0.85, 0.124, 0.143, 0.11, 6, {
        ...(i % 2 ? P.zinc : P.burntIron),
        capBottom: false,
      });
  body.panel(2.25, 0.82, 1.53, 0.41, 0.23, P.weldArc);
  return finish([
    [0.54, 4.24, -0.93],
    [1.54, 4.24, -0.93],
  ]);
}

function buildSilo(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'silo', 2, 3);
  const short = part('onlyTier1'),
    tall = part('tier2');
  const level = part('cargo', [0, 0.76, 0]);
  for (const a of sides)
    for (const b of sides) {
      const x = a * 0.826,
        z = b * 0.97;
      for (const [y, h, mat] of [
        [1.04, 0.84, P.zinc],
        [1.79, 0.66, a === b ? P.rustOrangeMatte : P.rustPlate],
        [2.38, 0.52, P.chalkStencil],
      ] as const)
        body.addCylinder(x, y, z, 0.69, 0.69, h, 12, { ...mat, capTop: false, capBottom: false });
      body.addCylinder(x, 0.49, z, 0.69, 0.27, 0.28, 12, P.corrugatedTin);
      for (const dy of [0.74, 2.52])
        body.addCylinder(x, dy, z, 0.73, 0.73, 0.12, 12, {
          ...(dy > 2 ? P.ochre : P.primer),
          capBottom: false,
        });
      for (const s of sides) body.rod([x + s * 0.53, 0.2, z + 0.24], [x + s * 0.53, 0.98, z + 0.24], 0.064);
      for (const m of [short, tall]) {
        const y = m === short ? 2.63 : 4.08;
        m.addCylinder(x, y + 0.19, z, 0.236, 0.69, 0.39, 12, { ...(a === b ? P.rustPlate : P.zinc), capBottom: false });
        m.addCylinder(x, y + 0.44, z, 0.24, 0.26, 0.13, 8, P.primer);
        m.addPipe(
          [
            [x, y + 0.45, z],
            [x, y + 0.64, z],
            [x * 0.93, y + 0.75, z],
            [x * 0.6, y + 0.78, z],
            [0, y + 0.78, z],
          ],
          0.082,
          5,
          P.zinc
        );
      }
      tall.addCylinder(x, 2.98, z, 0.692, 0.692, 0.72, 12, { ...P.zinc, capTop: false, capBottom: false });
      tall.addCylinder(x, 3.71, z, 0.692, 0.692, 0.74, 12, {
        ...(a === b ? P.rustOrangeMatte : P.chalkStencil),
        capTop: false,
        capBottom: false,
      });
      tall.addCylinder(x, 4.04, z, 0.73, 0.73, 0.13, 12, { ...P.ochre, capBottom: false });
      if (b > 0) {
        body.addBox(x, 1.53, z + 0.676, 0.41, 1.61, 0.081, P.sootIron);
        level.panel(x, 0.74, z + 0.73, 0.246, 1.48, P.vitrixSlag);
        body.addPipe(
          [
            [x, 0.98, z + 0.57],
            [x, 0.89, 2.08],
            [x, 0.32, 2.28],
            [0, 0.32, 2.28],
          ],
          0.107,
          6,
          P.primer
        );
      }
    }
  for (const m of [short, tall]) m.addBox(0, m === short ? 3.41 : 4.86, 0, 0.15, 0.17, 2.16, P.zinc);
  tall.addBox(0, 2.46, 0, 3.51, 0.16, 3.91, flat(P.corrugatedTin));
  for (const a of sides) {
    tall.rail(a * 1.68, 2.54, 0, 3.77, true);
    tall.rail(0, 2.54, a * 1.89, 3.36);
    for (const b of sides) tall.rod([a * 1.66, 0.2, b * 1.87], [a * 1.66, 2.54, b * 1.87], 0.12, P.ochre);
  }
  tall.stairs(0, 0.2, 2.28, 0.68, 2.32, 0.95);
  const valve = part('pressureValve', [0, 0.45, 2.34]);
  valve.addCylinder(0, 0, 0, 0.215, 0.224, 0.19, 8, { ...P.warningRed, axis: 'z' });
  return finish(undefined, 3.89);
}

/** Ochre posts with sheet armour hung between them, open to the crane above. */
function pen(m: Scrap, y: number, h: number, w: number, d: number, high: number) {
  const { P } = m;
  const paints = [P.zinc, P.rustPlate, P.corrugatedTin, P.chalkStencil];
  for (const a of sides) {
    for (let i = 0; i < 4; i++) {
      const t = (i + 0.5) / 4 - 0.5;
      const lift = i % 2 ? 0.12 : 0;
      m.addBox(t * w, y + h / 2 + lift, (a * d) / 2, w / 4 - 0.02, h, 0.16, paints[(i + (a > 0 ? 0 : 2)) % 4]);
    }
    for (let i = 0; i < 3; i++) {
      const t = (i + 0.5) / 3 - 0.5;
      const lift = i === 1 ? 0.14 : 0;
      m.addBox((a * w) / 2, y + h / 2 + lift, t * d, 0.16, h, d / 3 - 0.02, paints[(i + (a > 0 ? 1 : 3)) % 4]);
    }
    for (const b of sides) {
      m.addBox((a * w) / 2, y + high / 2, (b * d) / 2, 0.36, high, 0.36, P.ochre);
      m.addBox((a * w) / 2, y + high + 0.05, (b * d) / 2, 0.46, 0.12, 0.46, flat(P.zinc));
    }
  }
}

function buildAlloySilo(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'alloysilo', 3, 2);
  const yard = new Scrap(P);
  pen(yard, 0, 1.06, 3.89, 2.82, 1.5);
  // Painted bays show where ingots belong while the pen is empty.
  yard.plate(0, 0.02, 0, 3.7, 2.66, P.asphalt);
  for (let i = -1; i <= 1; i++) {
    yard.plate(i * 1.161, 0.03, 0, 0.98, 2.3, i ? P.ochre : P.chalkStencil);
    yard.plate(i * 1.161, 0.04, 0, 0.78, 2.1, P.scrapIron);
  }
  body.merge(yard, -0.24, 0.2, -0.09);
  const short = part('onlyTier1');
  for (const a of sides) {
    for (const b of sides)
      short.rod([a * 1.93 - 0.24, 1.7, b * 1.38 - 0.09], [a * 1.93 - 0.24, 2.3, b * 0.3 - 0.09], 0.1, P.zinc);
    short.addBox(-0.24, 2.44, a * 0.3 - 0.09, 4.5, 0.26, 0.2, P.rustOrangeMatte);
    for (let i = -2; i <= 2; i++) short.plate(i * 0.9 - 0.24, 2.576, a * 0.3 - 0.09, 0.4, 0.2, P.chalkStencil);
  }
  short.hull(-0.86, 2.4, -0.09, 1, 0.5, 1.16, 0.16, P.rustPlate, 0.06, P.ochre);
  short.rod([-0.86, 2.4, -0.09], [-0.86, 1.7, -0.09], 0.06);
  short.addBox(-0.86, 1.62, -0.09, 0.78, 0.18, 0.42, flat(P.zinc));
  body.addBox(1.7, 1.86, 1.32, 0.24, 0.2, 0.24, P.strobeAmber);
  const ingots = part('ingotCargo', [-0.24, 0.22, -0.09]);
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      for (let k = 0; k < 3; k++) {
        ingots.addBox(i * 1.161, 0.237 + 0.46 * k, j * 0.84, 1.03, 0.427, 0.708, {
          ...flat([P.chalkStencil, P.weldedBrass, P.zinc][(i + j + k + 3) % 3]),
          rot: [0, 0.06 * (k + i), 0],
        });
      }
  const tall = part('tier2');
  const loft = new Scrap(P);
  pen(loft, 0, 0.86, 3.89, 2.82, 1.44);
  tall.merge(loft, -0.24, 1.81, -0.09);
  tall.addBox(-0.24, 1.84, -0.09, 4.01, 0.13, 2.93, P.scrapIron);
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++) {
      const crate = (i + j) % 2 ? P.tarpCanvas : P.zinc;
      tall.addBox(i * 1.15 - 0.23, 2.23, j * 0.76 - 0.12, 1.03, 0.64, 0.69, flat(crate));
      tall.addBox(i * 1.15 - 0.23, 2.25, j * 0.76 - 0.12, 0.2, 0.67, 0.707, P.rustOrangeMatte);
    }
  for (const a of sides) tall.addBox(-0.24, 3.37, a * 0.387 - 0.09, 4.3, 0.22, 0.2, P.rustOrangeMatte);
  tall.addBox(-0.24, 0.98, 1.44, 1.64, 1.56, 0.131, P.zinc);
  tall.grille(-0.24, 1.14, 1.52, 0.69, 0.53, 3, P.weldArc);
  tall.stripes(-0.24, 0.41, 1.52, 1.45, 0.26, 6);
  const hoist = part('stackerCrane', [-0.24, 3.51, -0.09], null, 2);
  hoist.hull(0, -0.06, 0, 0.94, 0.42, 1.24, 0.16, P.rustPlate, 0.06, P.ochre);
  hoist.addBox(0, -0.36, 0, 0.12, 0.72, 0.12, P.sootIron);
  hoist.addBox(0, -0.69, 0, 0.89, 0.13, 0.4, flat(P.zinc));
  body.crate(2.29, 0.21, 0.89, 0.78);
  body.crate(2.32, 0.21, -0.12, 0.66);
  body.drum(2.42, 0.21, -1.13, 0.33);
  return finish(undefined, 3.23);
}

function buildGeotap(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'geotap', 3, 3);
  body.addBox(0, 0.83, -0.48, 2.11, 0.27, 3.01, flat(P.ochre));
  for (const a of sides)
    for (const b of sides) body.rod([a * 0.91, 0.21, -0.51 + b * 1.31], [a * 0.79, 0.85, -0.51 + b * 1.26], 0.146);
  body.tower(0, 0.94, 0.01, 1.53, 0.53, 2.37, 3, 0.102);
  body.addCylinder(0, 3.33, 0, 0.23, 0.23, 0.99, 8, { ...P.zinc, axis: 'x' });
  // An arched walking beam, horsehead, sucker rod and an eccentric flywheel.
  const beam = part('pumpArm', [0, 3.33, 0]);
  beam.addBox(0, 0, 0, 0.56, 0.44, 3.96, P.rustPlate);
  for (let i = 0; i < 5; i++) beam.plate(0, 0.226, (i - 2) * 0.79, 0.56, 0.78, i % 2 ? P.ochre : P.chalkStencil);
  for (let j = -1; j <= 1; j++)
    beam.addBox(0, j * 0.482 - 0.09, 2.03 - 0.102 * Math.abs(j), 0.61, 0.54, 0.54, {
      ...P.rustOrangeMatte,
      rot: [-0.36 * j, 0, 0],
    });
  for (const s of sides) beam.addCylinder(0.32 * s, -0.12, 2.03, 0.12, 0.12, 0.037, 6, { ...P.sootIron, axis: 'x' });
  body.rod([0, 0.66, 2.01], [0, 3.318, 2.01], 0.053, P.zinc);
  beam.rod([0, -0.19, -1.56], [0, -1.99, -1.47], 0.089, P.scrapIron);
  const head = part('boreHead', [0, 0.27, 2.01]);
  body.addCylinder(0, 0.236, 2.01, 0.523, 0.551, 0.051, 8, P.sootIron);
  for (const a of sides) {
    body.rod([a * 0.68, 2.08, 0.349], [a * 2.027, 0.26, 1.984], 0.033, P.oiledSteel);
    body.addBox(a * 2.027, 0.255, 1.984, 0.471, 0.124, 0.19, P.primer);
    body.rod([a * 0.78, 1.114, 0.899], [a * 0.78, 1.114, -1.801], 0.071, P.zinc);
  }
  head.addCylinder(0, 0.37, 0, 0.228, 0.391, 0.82, 8, P.oiledSteel);
  for (let i = 0; i < 3; i++)
    head.addCylinder(0, 0.26 + i * 0.24, 0, 0.387 - 0.052 * i, 0.4 - 0.052 * i, 0.118, 8, P.zinc);
  const wheel = part('driveWheel', [0, 1.49, -1.47]);
  wheel.addCylinder(0, 0, 0, 0.525, 0.525, 1.37, 10, { ...P.corrugatedTin, axis: 'x' });
  for (const s of sides) wheel.addBox(s * 0.734, 0.15, 0, 0.153, 0.62, 0.221, P.rustOrange);
  body.addCylinder(-1.87, 0.8, 0.34, 0.56, 0.56, 2.24, 12, { ...P.zinc, axis: 'z' });
  for (const s of sides)
    body.addCylinder(-1.87, 0.8, 0.34 + s * 0.68, 0.59, 0.59, 0.3, 12, { ...P.rustOrangeMatte, axis: 'z' });
  body.stack(-1.87, 1.24, -0.25, 2.62, 0.143);
  body.tarp(1.73, 0.2, 0.38, 1.7, 1.5, 1.62);
  body.crate(1.84, 0.2, 0.51, 0.59);
  body.drum(1.62, 0.2, -1.42, 0.492, P.zinc);
  body.stack(1.62, 1.54, -1.42, 2.48, 0.145);
  body.addPipe(
    [
      [1.48, 1.36, -1.33],
      [1.22, 1.69, -1.6],
      [0.66, 1.62, -1.58],
    ],
    0.103,
    6,
    P.corrugatedTin
  );
  part('ventValve', [1.98, 1.69, -1.33]).addCylinder(0, 0, 0, 0.116, 0.131, 0.24, 7, P.warningRed);
  return finish([
    [-1.87, 2.62, -0.25],
    [1.62, 2.48, -1.42],
  ]);
}

export function buildRustbornEconomy(ctx: BuildingBuilderContext, P: RustbornPalette) {
  return {
    yard: buildYard(ctx, P),
    power: buildPower(ctx, P),
    refinery: buildRefinery(ctx, P),
    silo: buildSilo(ctx, P),
    extractor: buildExtractor(ctx, P),
    alloysilo: buildAlloySilo(ctx, P),
    geotap: buildGeotap(ctx, P),
  };
}
