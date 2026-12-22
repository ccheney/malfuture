import { LAUNCHPAD_STACK } from '../../../game/launchpadStack.js';
import type { BuildingBuilderContext } from '../primitives.js';
import { colony, Growth, jaws, ramp, sides, turn, up } from './anatomy.js';
import { C } from './palette.js';

// Tools are authored along +Z, so the renderer can aim each pair at the
// workpiece from its shoulder. Both claws enclose the luminous working tip.
function arm(m: Growth, length: number) {
  m.sac(0, 0, 0, 0.23, 0.24, 0.26, C.plate, C.ridge, 6);
  m.stem(
    [
      [0, 0, 0, 0.21],
      [0, 0.32, length * 0.44, 0.146],
      [0, 0.24, length * 0.6, 0.2],
      [0, 0.06, length * 0.85, 0.13],
      [0, 0.06, length, 0.03],
    ],
    [C.bone, C.shell, C.plate, C.lime],
    5
  );
  for (const s of sides)
    m.stem(
      [
        [0, 0.09, length * 0.78, 0.086],
        [s * 0.16, 0.13, length * 0.92, 0.06],
        [s * 0.08, 0.06, length * 1.07, 0],
      ],
      [C.horn, C.ivory],
      5
    );
}

// 05_factory_and_bays. The moving central rib bridges the two amniotic
// sacs, leaving the runway between them visible through the skeleton.
function factory(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'factory', 5, 3);
  body.sac(0, 0.31, -0.16, 3.45, 0.45, 2.34, C.root, C.flesh, 12);
  body.sac(0, 0.69, 0.69, 1.76, 0.182, 2.03, C.iris, C.orchid, 10);
  part('drivePulse', [0, 1.43, -2.03]).bud(0, 0, 0, 2.46, 1.19, 0.65, C.iris, C.orchid);
  for (const s of sides) {
    // The two halves of the spine part with the ribs, revealing the
    // gestation chamber. The retracting edge never leaves the root mat.
    const roof = part(s < 0 ? 'driveRoofL' : 'driveRoofR');
    roof.bud(s * 1.81, 1.66, -0.49, 1.09, 1.19, 1.94, C.iris, C.orchid);
    roof.stem(
      [
        [s * 0.144, 3.41, -2.21, 0.16],
        [s * 0.144, 3.89, -0.25, 0.162],
        [s * 0.144, 3.41, 1.63, 0.146],
      ],
      C.bone,
      5
    );
    for (let i = -2; i <= 2; i++) {
      const z = i * 0.93 - 0.25,
        r = 2.93 - i * i * 0.103,
        h = 3.69 - i * i * 0.11;
      roof.stem(
        [
          [s * r * 1.095, 0.24, z, 0.309],
          [s * r, 1.38, z, 0.212],
          [s * r * 0.88, h * 0.74, z, 0.164],
          [s * r * 0.59, h * 0.96, z, 0.149],
          [s * 0.12, h + 0.2, z, 0.187],
        ],
        [C.horn, C.bone, C.bone, C.ivory],
        6
      );
      roof.hook(s * 0.157, h + 0.14, z, Math.PI, 0.16, 0.62, 0.082);
      roof.sac(s * 0.195, h + 0.16, z, 0.23, 0.216, 0.213, C.bone, C.ivory, 5);
      roof.thorn(s * r * 1.019, 1.16, z, 0.142, 0.28 * s, -1, 0.35, C.bone);
    }
    // Armoured haunches separate this long womb from the smaller ribbed nests.
    for (let i = 0; i < 4; i++) {
      const z = i * 0.93 - 1.72;
      body.scale(s * 2.7, 0.24, z, (s * Math.PI) / 2, 0.62, 1.12, 0.86);
    }
    body.cluster(s * 3.76, -1.58, 1.14);
    body.cluster(s * 2.91, 1.86, 0.81);
    for (let i = 0; i < 4; i++) {
      const z = i * 0.85 - 1.5;
      body.stem(
        [
          [s * 2.8, 1.15, z, 0.24],
          [s * 3.49, 0.81, z + 0.29, 0.19],
          [s * 3.99, 0.33, z + 0.33, 0.16],
          [s * 4.36, 0.15, z + 0.17, 0.09],
          [s * 4.68, 0.08, z + 0.37, 0],
        ],
        [C.root, C.nerve, C.root, C.flesh],
        5
      );
    }
    body.stem(
      [
        [s * 3.28, 0.35, -2.04, 0.33],
        [s * 3.18, 0.66, 0, 0.27],
        [s * 2.91, 0.48, 1.68, 0.31],
        [s * 2, 0.52, 2.24, 0.19],
        [s * 1.57, 0.33, 2.55, 0],
      ],
      [C.horn, C.bone, C.horn, C.ivory],
      6
    );
  }
  body.vault(2.03, 1.93, 1.29, 1.03, 0.84, true);
  jaws(body, 0, 1.53, 2.15, 1.67, 0.74, true, false);
  jaws(body, 0, 1.51, 1.91, 1.67, 1.04, false, true);
  for (const s of sides) {
    const door = part(s === -1 ? 'bayDoorL' : 'bayDoorR', [s * 0.86, 1.46, 1.96]);
    door.sac(0, 0, 0, 0.89, 0.86, 0.29, C.flesh, C.gum);
    for (let i = -1; i <= 1; i++) door.thorn(s * 0.06, i * 0.26, 0.23, 0.087, -s * 0.68, 0.09, 0.07, C.iris);
    arm(part(s === -1 ? 'weldArmL' : 'weldArmR', [s * 1.49, -0.79, 0], 'gantryBridge'), 1.6);
  }
  const bridge = part('gantryBridge', [0, 3.21, -0.25]);
  bridge.stem(
    [
      [-1.49, -0.79, 0, 0.2],
      [-1.48, -0.43, 0, 0.12],
      [-0.71, -0.14, -0.78, 0.131],
      [0, -0.13, -0.83, 0.13],
      [0.71, -0.14, -0.78, 0.131],
      [1.48, -0.43, 0, 0.12],
      [1.49, -0.79, 0, 0.2],
    ],
    [C.plate, C.bone, C.nerve, C.nerve, C.bone, C.plate],
    5
  );
  bridge.bud(0, -0.19, -0.81, 0.29, 0.264, 0.24);
  const work = part('workUnit', [0, 0.91, 0.02]);
  work.sac(0, 0.36, 0, 0.74, 0.44, 0.91, C.shell, C.ridge);
  for (const s of sides)
    for (const z of [-0.52, 0, 0.52])
      work.stem(
        [
          [s * 0.41, 0.47, z, 0.13],
          [s * 0.78, 0.49, z + 0.09, 0.095],
          [s * 0.93, 0.03, z + 0.16, 0],
        ],
        [C.plate, C.ivory]
      );
  work.gem(0, 0.47, 0.22, 0.29, 0.51, C.acid, C.lime, C.sun);
  part('rolloutStrobe', [0, 2.23, 2.42]).gem(0, -0.26, 0, 0.23, 0.49, C.moss, C.acid, C.lime);
  return finish();
}

function droidbay(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'droidbay', 3, 4);
  body.sac(0, 0.35, 0, 2.37, 0.32, 2.48, C.flesh, C.root, 10);
  body.sac(0, 0.51, 0.26, 1.71, 0.17, 1.93, C.moss, C.acid, 10);
  for (const s of sides) {
    for (let i = 0; i < 3; i++) {
      const z = i * 1.17 - 0.77;
      body.bud(
        s * (2.19 - i * 0.18),
        0.85,
        z,
        0.56,
        1.04 - i * 0.12,
        0.74,
        i === 1 ? C.plate : C.iris,
        i === 1 ? C.ridge : C.orchid
      );
      body.hook(s * (2.43 - i * 0.18), 0.19, z + 0.22, (Math.PI / 2) * s, 0.18, 1.07, 0.08);
    }
    body.cluster(s * 2.18, 2.44, 0.78);
    arm(part(s < 0 ? 'fabArmL' : 'fabArmR', [s * 1.24, 1.13, 0.23]), 1.2);
  }

  // The three large, budding cocoons have hollow mouths and paired eyes.
  for (let i = -1; i <= 1; i++) {
    const x = i * 1.68,
      z = i === 0 ? -2.42 : -1.96,
      h = i === 0 ? 3.86 : 2.84,
      r = i === 0 ? 1.03 : 0.89;
    body.stem(
      [
        [x, 0.12, z, r * 1.08],
        [x, 0.94, z, r * 0.96],
        [x, h * 0.62, z, r * 0.83],
        [x, h * 0.89, z, r * 0.51],
      ],
      [C.root, C.shell, C.plate],
      8
    );
    for (let j = 0; j < 4; j++) {
      const a = (turn * j) / 4,
        s = Math.sin(a),
        c = Math.cos(a);
      for (let k = 0; k < 3; k++) {
        const dist = r * (0.55 - 0.09 * k);
        body.scale(x + dist * s, h * (0.18 * k + 0.24), z + dist * c, a, r * (0.76 - 0.1 * k), h * 0.32, r * 0.54);
        const v = a + Math.PI / 4;
        body.sac(
          x + Math.sin(v) * (dist + 0.32),
          h * (0.18 * k + 0.39),
          z + Math.cos(v) * (dist + 0.32),
          0.108,
          0.158,
          0.108,
          C.acid,
          C.lime,
          5
        );
      }
      body.hook(x + s * r * 0.5, h * 0.78, z + c * r * 0.5, a, 0.185, h * 0.27, -0.16, C.plate, C.ridge);
    }
    body.bud(x, h * 0.85, z, 0.46, 0.56, 0.46, C.acid, C.lime);
    body.stem(
      [
        [x, 0.96, z + 0.68, 0.19],
        [x * 0.68, 1.27, z + 1.19, 0.164],
        [x * 0.43, 0.77, z + 1.84, 0.12],
      ],
      [C.root, C.nerve],
      5
    );
  }
  const lift = part('podLift', [0, 0.68, 0.46]);
  lift.rim(0, 0.03, 0, 1.06, 0.21, 0.3, C.lime, 10, 1.06, C.acid);
  lift.addPrism(0, -0.06, 0, 10, 0.88, 0.85, 0.15, C.moss);
  const droid = part('workDroid', [0, 0.02, 0], 'podLift');
  droid.bud(0, 0.43, 0, 0.39, 0.46, 0.46, C.plate, C.nerve);
  for (const s of sides)
    for (const z of [-0.16, 0.19])
      droid.stem(
        [
          [0, 0.34, z, 0.097],
          [s * 0.41, 0.44, z, 0.1],
          [s * 0.53, 0.02, z + 0.07, 0],
        ],
        [C.plate, C.ivory]
      );
  body.rib(2.21, 1.53, up, 1.99, 0.164, 0, false);
  for (const s of sides)
    for (let i = 0; i < 3; i++) {
      const a = (i + 0.39) * 0.46;
      body.thorn(
        s * 1.56 * Math.sin(a),
        0.36 + 1.84 * Math.cos(a),
        2.21,
        0.119,
        0.31 * s * Math.sin(a),
        0.37 * Math.cos(a),
        0.13,
        C.ivory
      );
    }
  const gate = part('musterGate', [0, 0.89, 2.16]);
  for (let i = -3; i <= 3; i++) gate.thorn(i * 0.32, 0.42 - i * i * 0.01, 0.01, 0.18, 0.07, -0.64, 0.08, C.bone);
  gate.stem(
    [
      [-1.36, 0.11, 0, 0.2],
      [0, 0.48, 0, 0.17],
      [1.36, 0.11, 0, 0.2],
    ],
    C.root
  );
  ramp(body, 0, 1.88, 0, 1.83, 1.84, 0.72);
  return finish();
}

function helipad(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'helipad', 4, 3);
  body.addPrism(0, 0.61, 0, 10, 1.54, 2.12, 0.9, { ...C.root, capBottom: false });
  // Water lily. A ring of violet petals holds up a taut, veined skin.
  body.rim(0, 1.53, 0, 2.22, 0.26, 0.5, C.gum, 12, 2.22, C.gap);
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) * turn) / 12;
    body.scale(Math.sin(a) * 1.86, 0.74, Math.cos(a) * 1.86, a, 0.68, 0.88, 0.9);
  }
  for (const s of sides) {
    ramp(body, s * 1.61, 0, (s * Math.PI) / 2, 1.96, 1.02, 0.62);
    body.sac(s * 1.93, 0.69, 0, 0.22, 0.59, 0.78, C.iris, C.orchid);
    arm(part(s < 0 ? 'umbilicalL' : 'umbilicalR', [s * 2.43, 1.67, -1]), 1.7);
    for (const z of sides) {
      body.cluster(s * 2.75, z * 1.78, 0.92);
      body.stem(
        [
          [s * 1.21, 0.91, z * 1.42, 0.213],
          [s * 1.64, 0.56, z * 1.74, 0.17],
          [s * 2.02, 0.2, z * 1.97, 0.126],
          [s * 2.39, 0.12, z * 2.13, 0],
        ],
        [C.horn, C.root, C.gum],
        5
      );
      body.stem(
        [
          [s * 1.31, 0.88, z * 1.14, 0.29],
          [s * 1.67, 0.43, z * 1.49, 0.19],
          [s * 2.14, 0.16, z * 1.44, 0.12],
          [s * 2.52, 0.08, z * 1.67, 0],
        ],
        [C.root, C.nerve, C.flesh],
        5
      );
    }
  }
  const deck = part('liftDeck', [0, 1.54, 0]);
  const skin = (r: number, y: number): [number, number, number][] =>
    Array.from({ length: 12 }, (_, i) => [Math.sin((i * turn) / 12) * r, y, Math.cos((i * turn) / 12) * r]);
  deck.skin([skin(1.86, -0.13), skin(1.93, 0.13)], () => C.gap);
  deck.skin(
    [skin(1.93, 0.13), skin(1.5, 0.1), skin(1.18, 0.1), skin(0.62, 0.13)],
    (i) => [C.violet, C.lime, C.plum][i]
  );
  deck.dome(0, 0.11, 0, 0.66, 0.12, 0.66, { top: C.ivory, side: C.bone, belly: C.horn }, C.ivory, { n: 12, lip: 0.04 });
  for (let i = 0; i < 12; i++) {
    const a = (i * turn) / 12,
      s = Math.sin(a),
      c = Math.cos(a);
    body.hook(s * 2.16, 1.34, c * 2.16, a, 0.16, i % 3 ? 0.74 : 1.34, i % 3 ? 0.11 : -0.06, C.bone, C.ivory);
    body.stem(
      [
        [s * 2.67, 0.12, c * 2.67, 0.26],
        [s * 1.98, 0.72, c * 1.98, 0.17],
        [s * 2.21, 1.53, c * 2.21, 0.21],
      ],
      [C.horn, C.bone],
      5
    );
    deck.stem(
      [
        [s * 0.5, 0.15, c * 0.5, 0.1],
        [s * 1.89, 0.13, c * 1.89, 0.07],
      ],
      C.bone
    );
  }
  deck.rim(0, 0.19, 0, 1.91, 0.08, 0.1, C.horn, 12);
  const air = part('workAir', [0, 0.31, 0], 'liftDeck');
  air.sac(0, 0.27, 0, 0.45, 0.38, 0.96, C.shell, C.plate);
  air.gem(0, 0.19, 0.6, 0.25, 0.48, C.acid, C.lime, C.gleam);
  for (const s of sides)
    for (const z of sides) {
      air.stem(
        [
          [0, 0.37, 0, 0.09],
          [s * 0.89, 0.51, z * 0.47, 0.28],
          [s * 1.57, 0.69, z * 0.81, 0],
        ],
        [C.nerve, C.pink]
      );
    }
  part('radar', [0, 1.87, -2.21]).gem(0, 0, 0, 0.22, 0.92, C.moss, C.lime, C.pink);
  return finish();
}

function repairbay(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'repairbay', 4, 3);
  body.sac(0, 0.34, -0.19, 2.67, 0.38, 2.28, C.root, C.flesh);
  body.sac(0, 0.49, 0.47, 1.71, 0.23, 2.18, C.moss, C.acid);
  for (let i = -2; i <= 2; i++) {
    body.vault(i * 0.83, 2.21, 0.61, 2.08 - i * i * 0.08, 1.16);
    body.rib(i * 0.83 - 0.34, 2.29, up, 2.34 - i * i * 0.085, 0.139, 0, false);
    body.addBox(0, 0.58, i * 0.8 + 0.15, 1.63, 0.195, 0.37, C.horn);
  }
  for (const s of sides) {
    for (let i = 0; i < 3; i++) {
      const x = s * (i === 1 ? 3.14 : 2.87),
        z = (i - 1) * 1.97,
        y = i === 1 ? 2.51 : 2.18;
      body.stem(
        [
          [s * 2.45, 0.14, z * 0.81, 0.26],
          [x, 0.56, z, 0.21],
          [x + s * 0.21, 1.47, z, 0.106],
          [x, y, z, 0.067],
        ],
        [C.root, C.horn, C.bone],
        5
      );
      body.thorn(x + s * 0.15, 1.26, z, 0.089, s * 0.21, 0.42, 0.08);
      body.sac(x, y - 0.09, z, 0.177, 0.128, 0.17, C.shell, C.nerve, 5);
      const drone = part('droneSlot' + (i + (s < 0 ? 0 : 3)), [x, y + 0.11, z]);
      drone.sac(0, 0, 0, 0.14, 0.16, 0.29, C.iris, C.orchid, 6);
      drone.gem(0, -0.07, 0.19, 0.12, 0.21, C.acid, C.lime, C.sun);
      for (const d of sides) {
        drone.stem(
          [
            [0, 0.04, 0, 0.065],
            [d * 0.28, 0.22, -0.08, 0.118],
            [d * 0.52, 0.41, -0.19, 0],
          ],
          [C.lime, C.gleam]
        );
        drone.thorn(0, -0.02, 0.09, 0.062, d * 0.17, -0.23, 0.04, C.bone);
      }
    }
    body.sac(s * 1.46, 1.02, 1.44, 0.63, 0.79, 0.5, C.iris, C.orchid);
    for (let i = 0; i < 3; i++) {
      body.hook(s * (1.8 - i * 0.33), 0.19, 1.97 + i * 0.28, -s * Math.PI * 0.5, 0.24, 0.98 - i * 0.2, 0.19);
      body.hook(s * (1.88 - i * 0.32), 1.36 + i * 0.23, 1.91, -s * Math.PI * 0.5, 0.17, -0.54, 0.26);
    }
  }
  part('fabPrinter', [0, 1.84, 1.21]).gem(0, -0.47, 0.25, 0.32, 0.65, C.acid, C.lime, C.nerve);
  const crane = part('crane', [0, 2.17, 0.34]);
  crane.stem(
    [
      [0, 0, 0, 0.22],
      [0, -0.29, 0.61, 0.19],
      [0, -0.37, 1.03, 0.17],
    ],
    C.bone,
    5
  );
  return finish();
}

// 07_orbital_tech_wonder. The bony tower keeps the entire carriage path
// clear. The sides of the crater leave the parked stage sitting on the mount.
function launchpad(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'launchpad', 4, 4);
  const floor = LAUNCHPAD_STACK.mountY / LAUNCHPAD_STACK.padScaleY;
  body.addPrism(0, floor - 0.135, 0, 14, 1.69, 1.83, 0.27, C.throat);
  body.rim(0, 0.99, 0, 2.76, 1.32, 0.81, C.root, 14, 2.76, C.flesh);
  for (let i = 0; i < 14; i++) {
    const a = (i * turn) / 14,
      s = Math.sin(a),
      c = Math.cos(a);
    body.addPrism(s * 2.04, 1.02, c * 2.04, 6, 0.64, 0.77, 0.33, {
      ...(i % 2 ? C.plate : C.ridge),
      rot: [0, a, 0],
      aspectX: 0.78,
      aspectZ: 1.35,
      capBottom: false,
    });
    if (i % 2 === 0) body.scale(s * 2.36, 0.1, c * 2.36, a, 0.54, 1.24, 0.99);
    else
      for (const d of [-1, 0, 1]) {
        body.sac(s * 2.71 + c * d * 0.19, 0.59, c * 2.71 - s * d * 0.19, 0.091, 0.26, 0.092, C.acid, C.lime, 5);
      }
  }
  body.stem(
    [
      [0, 0.15, -2.51, 1.04],
      [0, 2.03, -2.59, 0.82],
      [0, 4.29, -2.67, 0.54],
      [0, 5.83, -2.71, 0.49],
      [0, 7.26, -2.35, 0.42],
    ],
    [C.root, C.horn, C.bone, C.ivory],
    8
  );
  for (let i = 0; i < 7; i++) {
    const y = i * 0.91 + 1.39,
      r = 0.86 - i * 0.063;
    body.addPrism(0, y, -2.55, 8, r * 1.11, r * 0.93, 0.44, { ...(i % 2 ? C.horn : C.bone), capBottom: false });
    body.thorn(0, y, -2.55 - r * 0.69, r * 0.42, 0, 0.83, -0.52, C.ivory);
    body.sac(0, y, -2.53 + r, r * 0.56, 0.39, 0.13, C.moss, C.acid, 6);
  }
  for (const s of sides) {
    body.cluster(s * 2.88, 1.89, 1.24);
    body.stem(
      [
        [s * 0.48, 1.49, -2.28, 0.38],
        [s * 1.41, 1.62, -2.34, 0.29],
        [s * 2.32, 0.23, -2.37, 0.22],
        [s * 2.88, 0.11, -2.19, 0],
      ],
      [C.bone, C.horn, C.flesh],
      5
    );
    body.hook(s * 1.89, 1.11, -1.37, (-s * Math.PI) / 2, 0.29, 1.57, -0.19, C.plate, C.ridge);
    const stick = part(s === -1 ? 'chopstickL' : 'chopstickR', [s * 0.58, 0, 0.25], 'catchCarriage');
    stick.stem(
      [
        [0, 0, 0, 0.18],
        [s * 0.13, 0, 0.78, 0.19],
        [s * 0.1, 0, 1.56, 0.145],
        [-s * 0.02, 0, 1.89, 0.106],
        [-s * 0.28, 0, 2.13, 0],
      ],
      [C.root, C.bone, C.plate, C.ivory],
      6
    );
    stick.thorn(s * 0.09, 0, 1.45, 0.092, -s * 0.18, 0, 0.19, C.lime);
  }
  const carriage = part('catchCarriage', [0, LAUNCHPAD_STACK.carriagePivotY, -2.05]);
  carriage.rim(0, 0.09, -0.56, 0.98, 0.29, 0.24, C.acid, 10, 1.03, C.moss);
  for (let i = 0; i < 8; i++)
    carriage.sac(
      Math.sin((i * turn) / 8) * 0.89,
      0.08,
      Math.cos((i * turn) / 8) * 0.93 - 0.56,
      0.158,
      0.151,
      0.161,
      C.nerve,
      C.pink,
      5
    );
  const weld = part('weldRing', [0, 0.72, 0]);
  weld.rim(0, 0, 0, 1.27, 0.22, 0.17, C.bone, 12, 1.27, C.nerve);
  for (let i = 0; i < 8; i++)
    weld.hook(
      Math.sin((i * turn) / 8) * 1.17,
      0,
      Math.cos((i * turn) / 8) * 1.17,
      (i * turn) / 8,
      0.13,
      0.48,
      -0.29,
      C.root,
      C.lime
    );
  const crane = part('payloadCrane', [0, 7.25, -2.35]);
  crane.stem(
    [
      [0, -0.22, -0.12, 0.44],
      [0, 0.44, 0.52, 0.41],
      [0, 0.57, 1.52, 0.28],
      [0, 0.34, 2.21, 0.18],
      [0, -0.11, 2.48, 0],
    ],
    [C.ivory, C.bone, C.horn, C.root],
    7
  );
  for (let i = 0; i < 3; i++) crane.thorn(0, 0.61, 0.43 + i * 0.44, 0.19, 0, 0.5 - i * 0.09, -0.19);
  crane.stem(
    [
      [0, 0.57, 1.79, 0.1],
      [0, -0.78, 1.79, 0.072],
    ],
    C.flesh
  );
  crane.bud(0, -1.15, 1.79, 0.39, 0.58, 0.39, C.acid, C.lime);
  for (const s of sides)
    crane.stem(
      [
        [0, -0.56, 1.79, 0.103],
        [s * 0.4, -1.01, 1.79, 0.112],
        [s * 0.22, -1.67, 1.79, 0],
      ],
      [C.root, C.nerve],
      5
    );
  part('umbilicalArm', [0.52, 3.65, -1.92]).stem(
    [
      [0, 0, -0.36, 0.16],
      [-0.21, 0.23, 0.67, 0.14],
      [-0.39, 0.04, 1.46, 0.09],
    ],
    [C.root, C.nerve],
    5
  );
  return finish();
}

export function buildChitinProductionBuildings(ctx: BuildingBuilderContext) {
  return {
    factory: factory(ctx),
    droidbay: droidbay(ctx),
    helipad: helipad(ctx),
    repairbay: repairbay(ctx),
    launchpad: launchpad(ctx),
  };
}
