/** The Vitrix crushers and salvage furnaces on sheets 03 and 04. */
import type { BuildingBuilderContext } from '../primitives.js';
import type { RustbornPalette } from './palette.js';
import { flat, Scrap, sides, turn, workshop } from './scrap.js';

function hopper(m: Scrap, x: number, y: number, z: number, w: number, d: number, h: number) {
  const { P } = m;
  for (const a of sides) {
    for (const b of sides)
      m.rod([x + a * w * 0.38, 0.2, z + b * d * 0.34], [x + a * w * 0.32, y, z + b * d * 0.28], 0.087, P.scrapIron);
  }
  m.addPrism(x, y + h / 2, z, 4, 1, 0.57, h, {
    ...P.primer,
    aspectX: w / Math.SQRT2,
    aspectZ: d / Math.SQRT2,
    capTop: false,
  });
  m.plate(x, y + 0.025, z, w * 0.57, d * 0.57, P.sootIron);
  for (const a of sides) {
    m.addBox(x + (a * w) / 2, y + h, z, 0.092, 0.104, d + 0.09, P.zinc);
    m.addBox(x, y + h, z + (a * d) / 2, w, 0.104, 0.092, P.zinc);
    m.addQuad(
      [x - a * w * 0.5, y + h, z - d * 0.5],
      [x - a * w * 0.5, y + h, z + d * 0.5],
      [x - a * w * 0.285, y, z + d * 0.285],
      [x - a * w * 0.285, y, z - d * 0.285],
      P.scrapIron,
      [0, 1, 0]
    );
    m.addQuad(
      [x - w * 0.5, y + h, z - a * d * 0.5],
      [x + w * 0.5, y + h, z - a * d * 0.5],
      [x + w * 0.285, y, z - a * d * 0.285],
      [x - w * 0.285, y, z - a * d * 0.285],
      P.scrapIron,
      [0, 1, 0]
    );
  }
}

/** Short cast-tooth roller, centered on the X axle. */
function roller(m: Scrap) {
  const { P } = m;
  m.addCylinder(0, 0, 0, 0.588, 0.588, 3.67, 12, { ...P.oiledSteel, axis: 'x' });
  for (const a of sides) {
    m.addCylinder(a * 1.37, 0, 0, 0.66, 0.66, 0.32, 12, { ...P.ochre, axis: 'x' });
    m.addCylinder(a * 1.53, 0, 0, 0.69, 0.69, 0.13, 12, { ...P.corrugatedTin, axis: 'x' });
    m.addCylinder(a * 1.88, 0, 0, 0.33, 0.33, 0.27, 8, { ...P.zinc, axis: 'x' });
    m.addCylinder(a * 2.02, 0, 0, 0.18, 0.18, 0.13, 8, { ...P.sootIron, axis: 'x' });
  }
  for (let i = -2; i <= 2; i++) {
    for (let j = 0; j < 6; j++) {
      const t = (turn * (j + i * 0.26)) / 6;
      m.addPrism(i * 0.48, 0.628 * Math.cos(t), 0.628 * Math.sin(t), 4, 0.036, 0.168, 0.19, {
        ...(i % 2 ? P.zinc : P.corrugatedTin),
        capBottom: false,
        rot: [t, 0, 0],
      });
    }
  }
}

export function buildRefinery(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'refinery', 4, 3);
  body.stack(2.16, 1.54, -1.84, 4.13, 0.22);
  body.hull(2.18, 0.2, -1.84, 1.19, 1.49, 1.32, 0.16, P.primer);
  body.drum(-3.29, 0.2, 1.21);
  body.drum(-3.02, 0.2, 1.77, 0.24, P.hazardAmberMatte);
  body.crate(3.17, 0.2, 1.86, 0.66);
  // A ramp delivers crushed ore directly into the common collection trough.
  const ramp = new Scrap(P);
  ramp.addBox(0, 0, 0, 2.85, 0.12, 2.41, flat(P.corrugatedTin));
  for (const s of sides) ramp.plate(s * 1.1, 0.068, 0, 0.42, 2.4, P.ochre);
  for (const s of sides) ramp.addBox(s * 1.43, 0.083, 0, 0.11, 0.23, 2.47, P.primer);
  ramp.plate(0, 0.067, 0.52, 2.71, 0.073, P.sootIron);
  body.merge(ramp, 0, 0.68, 1.72, 0.39);
  const cargo = part('hopperCargo', [0, 0.75, 1.65]);
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 4 - (i % 2); j++) {
      const x = (j - (3 - (i % 2)) / 2) * 0.48,
        z = (i - 2) * 0.37;
      cargo.addPrism(x, Math.max(-0.18, 0.18 - z * 0.46 - 0.08 * Math.abs(x)), z, 5, 0.13, 0.27, 0.36, {
        ...(i % 3 ? P.vitrixSlag : P.oxidizedCopper),
        rot: [0.23, x, 0.14 * j],
        capBottom: false,
      });
    }
  }
  const shed = part('onlyTier1');
  shed.hull(0, 0.2, -1.41, 5.15, 2.21, 2.36, 0.11, P.rustPlate);
  shed.roof(0, 2.39, -1.41, 5.48, 0.85, 2.51);
  shed.grille(-1.17, 2.05, -0.22, 1.18, 0.5, 6);
  shed.addBox(0, 0.85, 0.51, 2.99, 1.33, 1.49, P.primer);
  shed.grille(0, 1.05, 1.32, 2.31, 0.72, 8, P.vitrixSlag);
  hopper(shed, 0, 1.53, 0.66, 3.43, 1.95, 1.19);
  for (let j = 0; j < 2; j++)
    for (let i = -1; i <= 1; i++)
      shed.addPrism(i * 0.69, 2.47, 0.35 + j * 0.63, 6, 0.21, 0.46, 0.54, {
        ...(i ? P.vitrixSlag : P.oxidizedCopper),
        capBottom: false,
        rot: [0.11 * j, 0.41 * i, 0.21 * i],
      });
  shed.addBox(2.47, 0.61, 0.64, 0.91, 0.21, 2.77, { ...P.scrapIron, rot: [0.23, 0, 0] });
  hopper(shed, 2.72, 0.54, 1.09, 1.19, 1.12, 0.68);
  shed.addPipe(
    [
      [-1.88, 1.61, -0.35],
      [-2.88, 1.61, -0.22],
      [-3.45, 1.41, -0.22],
      [-3.45, 0.2, -0.22],
    ],
    0.132,
    6,
    P.zinc
  );
  const auger = part('crusher', [0, 2.84, 0.66], null, 1, 1);
  auger.addCylinder(0, -0.17, 0, 0.19, 0.23, 0.38, 8, P.scrapIron);
  for (const s of sides) auger.addBox(0.42 * s, 0, 0, 0.73, 0.14, 0.25, { ...P.zinc, rot: [s * 0.47, 0, 0] });

  const mill = part('tier2');
  mill.stack(2.93, 1.52, -1.85, 4.39, 0.21);
  mill.hull(2.88, 0.2, -1.87, 0.92, 1.4, 1.29, 0.11, P.scrapIron);
  for (const s of sides) {
    mill.hull(s * 1.79, 0.21, 0.33, 0.66, 1.57, 2.86, 0.18, P.primer, 0.16);
    mill.addBox(s * 1.78, 0.83, 1.95, 0.68, 0.16, 1.99, { ...P.zinc, rot: [0.65, 0, 0] });
  }
  roller(part('driveWheel', [0, 1.81, 1.03], null, 2));
  roller(part('driveWheelReverse', [0, 1.81, -0.47], null, 2));
  const plant = part('onlyTier2');
  plant.hull(-0.21, 0.2, -1.87, 4.52, 2.61, 1.48, 0.14, P.rustPlate);
  plant.roof(-0.21, 2.8, -1.87, 4.83, 0.66, 1.8);
  plant.grille(-0.21, 2.69, -1.11, 2.42, 0.51, 10, P.zinc);
  plant.stairs(2.69, 0.21, 0.36, 0.78, 1.93, 2.66);
  plant.jib(-2.12, 2.91, -1.75, -0.71, 1.55, 1.21, true);
  plant.exhaust(0.5, 3.14, -1.64, 1.04);
  hopper(plant, -2.88, 0.66, -0.12, 1.31, 1.15, 0.81);
  const plantTop = part('tier3');
  plantTop.hull(0, 0.2, -1.93, 4.22, 2.49, 1.61, 0.14, P.scrapIron);
  plantTop.addBox(0, 2.77, -1.94, 6.63, 0.19, 1.78, flat(P.zinc));
  for (const a of sides) plantTop.plate(a * 2.3, 2.875, -1.94, 1.3, 1.5, P.rustOrangeMatte);
  plantTop.rail(0, 2.87, -1.07, 5.93);
  plantTop.tower(-0.04, 2.87, -1.92, 1.24, 0.52, 2.74, 3);
  plantTop.stack(-0.04, 5.49, -1.92, 6.31, 0.28, true);
  part('drivePulse3', [-0.04, 6.29, -1.92]).addPrism(0, 0.41, 0, 6, 0.022, 0.206, 0.86, {
    ...P.dieselEmber,
    topOffsetX: 0.09,
  });
  for (const a of sides) {
    const x = a * 2.76;
    plantTop.addBox(x, 1.36, -0.19, 1.26, 0.15, 2.58, flat(P.ochre));
    for (const s of sides) plantTop.rod([x + s * 0.48, 0.21, 0.84], [x + s * 0.48, 1.38, 0.84], 0.091);
    plantTop.rail(x + a * 0.57, 1.44, -0.23, 2.13, true);
    const tx = a * 1.19;
    plantTop.addCylinder(tx, 3.54, -1.82, 0.49, 0.49, 1.35, 9, P.oxidizedCopper);
    for (let i = 0; i < 3; i++)
      plantTop.addCylinder(tx, 3.17 + i * 0.39, -1.82, 0.51, 0.51, 0.18, 9, {
        ...P.vitrixSlag,
        capTop: false,
        capBottom: false,
      });
    plantTop.addCylinder(tx, 4.34, -1.82, 0.19, 0.52, 0.3, 9, P.zinc);
    plantTop.addPipe(
      [
        [tx, 4.44, -1.82],
        [tx, 4.88, -1.82],
        [tx * 0.71, 5.04, -1.82],
        [0, 5.04, -1.82],
      ],
      0.097,
      6,
      P.zinc
    );
    plantTop.addPipe(
      [
        [x, 1.44, -0.25],
        [x, 2.73, -0.25],
        [x * 0.78, 3.04, -0.25],
        [tx, 3.04, -1.21],
        [tx, 3.3, -1.82],
      ],
      0.146,
      6,
      P.primer
    );
  }
  plantTop.jib(-2.77, 2.86, -1.91, -0.46, 1.85, 1.52);
  body.rod([3.44, 0.2, -1.26], [3.44, 2.32, -1.26], 0.08);
  part('beacon', [3.44, 2.39, -1.26]).addCylinder(0, 0, 0, 0.134, 0.14, 0.23, 7, P.strobeEmber);
  return finish(
    [
      [2.16, 4.13, -1.84],
      [2.93, 4.39, -1.85, 2],
      [-0.04, 6.31, -1.92, 3],
    ],
    3.42
  );
}

function salvageSaw(m: Scrap) {
  const { P } = m;
  m.addCylinder(0, 0, 0, 0.643, 0.643, 0.128, 16, { ...P.zinc, axis: 'x' });
  for (let i = 0; i < 16; i++) {
    const a = (i * turn) / 16;
    m.addPrism(0, 0.67 * Math.cos(a), 0.67 * Math.sin(a), 4, 0.015, 0.142, 0.235, {
      ...P.corrugatedTin,
      topOffsetZ: 0.099,
      rot: [a, 0, 0],
      capBottom: false,
    });
  }
  m.addCylinder(0, 0, 0, 0.26, 0.26, 0.29, 9, { ...P.primer, axis: 'x' });
}

export function buildExtractor(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'extractor', 3, 2);
  body.hull(1.68, 0.2, -1.12, 1.35, 1.59, 1.34, 0.13, P.primer);
  body.stack(1.68, 1.73, -1.12, 3.68, 0.21);
  body.drum(2.46, 0.2, 0.4);
  body.crate(2.26, 0.2, 1.18);
  body.rod([-2.55, 0.2, -0.96], [-2.55, 1.65, -0.96], 0.071);
  part('beacon', [-2.55, 1.68, -0.96]).addCylinder(0, 0, 0, 0.128, 0.14, 0.21, 6, P.strobeEmber);
  hopper(body, -0.61, 0.36, 1.29, 2, 1.08, 0.54);
  const cargo = part('hopperCargo', [-0.61, 0.36, 1.3]);
  for (let i = -2; i <= 2; i++)
    cargo.addBox(i * 0.303, 0.48 - 0.035 * Math.abs(i), 0.05 * Math.sin(i), 0.31, 0.71, 0.48, {
      ...(i % 2 ? P.scrapIron : P.primer),
      rot: [0.33 * Math.sin(i), i * 0.36, 0.19 * i],
    });
  const saw = part('onlyTier1');
  saw.hull(-1.14, 0.2, -0.92, 2.49, 1.63, 1.48, 0.11, P.scrapIron);
  saw.roof(-1.14, 1.79, -0.91, 2.8, 0.39, 1.83);
  saw.grille(-1.14, 1.27, -0.17, 1.69, 0.81, 7);
  saw.addBox(-1.09, 0.81, 0.46, 1.42, 0.15, 1.56, P.corrugatedTin);
  saw.addBox(-1.04, 1.31, 0.34, 2.21, 0.19, 0.18, P.burntIron);
  for (const x of [-2.12, -0.13]) saw.addBox(x, 0.71, 0.34, 0.23, 1.12, 0.44, P.primer);
  salvageSaw(part('driveWheel1', [-1.09, 1.33, 0.34]));
  saw.addCylinder(0.71, 1.09, -0.47, 0.69, 0.69, 1.77, 9, P.rustPlate);
  saw.addCylinder(0.71, 2.19, -0.47, 0.31, 0.71, 0.47, 9, P.corrugatedTin);
  saw.exhaust(0.71, 2.39, -0.47, 1.05, 0.174);
  saw.addPipe(
    [
      [0.72, 2.12, -0.6],
      [0.72, 2.47, -1.18],
      [0, 2.61, -1.18],
      [-0.69, 2.57, -1.18],
      [-0.69, 1.84, -1.18],
    ],
    0.119,
    6,
    P.zinc
  );
  saw.jib(1.7, 1.75, -0.84, 0.59, 1.21, 1.13);
  const smelter = part('tier2');
  smelter.stack(0.93, 1.62, -1.23, 3.96, 0.233, true);
  smelter.hull(-0.33, 0.2, -1.1, 3.14, 2.13, 1.54, 0.25, P.corrugatedTin, 0.11, P.rustOrangeMatte);
  smelter.addCylinder(-0.42, 1.57, -0.26, 0.98, 0.98, 0.41, 12, { ...P.primer, axis: 'z' });
  const kiln = part('driveDrum2', [-0.42, 1.57, 0.19]);
  kiln.addCylinder(0, 0, 0, 0.84, 0.84, 1.42, 12, { ...P.rustOrangeMatte, axis: 'z' });
  for (const a of sides) kiln.addCylinder(0, 0, 0.49 * a, 0.925, 0.925, 0.21, 12, { ...P.corrugatedTin, axis: 'z' });
  kiln.addCylinder(0, 0, 0.72, 0.71, 0.71, 0.12, 12, { ...P.burntIron, axis: 'z' });
  kiln.addCylinder(0, 0, 0.786, 0.59, 0.59, 0.061, 12, { ...P.dieselEmber, axis: 'z' });
  for (let j = 0; j < 8; j++) {
    const a = (j * turn) / 8;
    kiln.addBox(0.852 * Math.sin(a), 0.852 * Math.cos(a), 0, 0.14, 0.071, 0.72, { ...P.zinc, rot: [0, 0, -a] });
  }
  // Suspended press block and open A-frames straddle the scrap cart.
  const press = part('onlyTier2');
  for (const a of sides) {
    for (const b of sides)
      press.rod([-0.55 + a * 1.74, 0.2, 1.13 + b * 0.66], [-0.55 + a * 1.74, 3.74, 1.13], 0.15, P.ochre);
    press.rod([-0.55 + a * 1.74, 1.46, 0.72], [-0.55 + a * 1.74, 1.46, 1.54], 0.082, P.zinc);
  }
  press.addBox(-0.55, 3.68, 1.13, 3.94, 0.26, 0.28, P.rustPlate);
  press.stripes(-0.55, 3.68, 1.278, 3.66, 0.19, 8);
  const hook = part('drivePiston2', [-0.55, 3.48, 1.13]);
  hook.addBox(0, 0, 0, 0.54, 0.45, 0.43, P.oiledSteel);
  for (const a of sides) hook.rod([a * 0.06, -0.19, 0], [a * 0.31, -0.77, 0], 0.038);
  hook.addBox(0, -0.83, 0, 0.79, 0.28, 0.54, P.zinc);
  press.addCylinder(1.99, 0.83, 0.11, 0.42, 0.42, 0.97, 9, { ...P.oiledSteel, axis: 'z' });
  const foundry = part('tier3');
  foundry.addCylinder(-0.42, 1.65, -0.06, 0.89, 0.91, 0.32, 10, { ...P.scrapIron, axis: 'z' });
  foundry.addCylinder(-0.42, 1.65, 0.14, 0.66, 0.71, 0.23, 10, { ...P.zinc, axis: 'z' });
  foundry.addCylinder(-0.42, 1.65, 0.27, 0.57, 0.57, 0.08, 10, { ...P.moltenAlloy, axis: 'z' });
  foundry.engine(-0.68, 2.31, -1.04, 1.01);
  foundry.addBox(1.87, 1.74, 0.06, 1.38, 0.12, 1.63, flat(P.ochre));
  foundry.rail(1.84, 1.78, 0.8, 1.31);
  foundry.addPipe(
    [
      [-0.42, 1.58, 0.27],
      [-0.42, 1.42, 0.69],
      [-0.42, 1, 1.18],
      [-0.42, 0.62, 1.28],
    ],
    0.212,
    6,
    P.zinc
  );
  const pour = part('drivePulse3', [-0.42, 1.4, 0.81]);
  pour.addPipe(
    [
      [0, 0.25, -0.57],
      [0, 0.25, -0.25],
      [0, -0.32, 0.39],
      [0, -0.63, 0.47],
    ],
    0.149,
    7,
    P.moltenAlloy
  );
  pour.addBox(0, -0.56, 0.47, 1.36, 0.15, 0.53, P.dieselEmber);
  for (let i = 0; i < 3; i++) {
    foundry.addBox(0.86 + i * 0.33, 0.32, 1.44, 0.25, 0.22, 0.71, P.rustOrange);
    foundry.addPipe(
      [
        [0.31, 0.96 + i * 0.32, -0.49],
        [1.19, 0.96 + i * 0.32, -0.48],
        [1.35, 1.03 + i * 0.32, 0.15],
        [1.35, 1.72, 0.15],
      ],
      0.095,
      6,
      P.zinc
    );
  }
  // The vertical feeder and hinged vent remain exposed alongside all three kilns.
  body.addCylinder(-2.18, 0.58, 0.97, 0.433, 0.48, 0.76, 8, P.scrapIron);
  const feeder = part('kilnDrum', [-2.18, 0.96, 0.97]);
  feeder.addCylinder(0, 0.08, 0, 0.39, 0.427, 0.18, 8, P.ochre);
  for (const a of sides) feeder.addBox(0.19 * a, 0.21, 0, 0.13, 0.12, 0.45, P.oiledSteel);
  part('heatVent', [1.71, 1.79, -0.72]).addBox(0, 0.023, 0.27, 0.75, 0.13, 0.59, P.rustOrange);
  return finish(
    [
      [1.68, 3.68, -1.12],
      [0.93, 3.96, -1.23, 2],
    ],
    2.93
  );
}
