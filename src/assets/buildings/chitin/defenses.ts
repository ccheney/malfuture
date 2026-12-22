// Chitin defenses, matched to 08_walls_and_defenses. Golden organs
// distinguish the nests from the violet and green economy buildings.
import type { BuildingBuilderContext } from '../primitives.js';
import { colony, Growth, sides, turn, up } from './anatomy.js';
import { C, crust } from './palette.js';

function turret(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'turret', 2, 2);
  body.sac(0, 0.46, 0, 1.26, 0.52, 1.19, C.root, C.plate);
  body.bud(0, 0.84, 0, 0.72, 0.73, 0.72, C.gold, C.sun);
  for (let i = 0; i < 7; i++) {
    const a = (i * turn) / 7,
      s = Math.sin(a),
      c = Math.cos(a);
    body.stem(
      [
        [0.68 * s, 0.76, 0.68 * c, 0.24],
        [1.34 * s, 0.48, c * 1.34, 0.16],
        [1.62 * s, 0.14, 1.62 * c, 0],
      ],
      [C.violet, C.lilac],
      6
    );
    body.hook(s * 0.66, 0.45, c * 0.66, a, 0.166, 0.63, -0.09, C.bone, C.ivory);
  }
  const head = part('turret', [0, 0.76, 0]);
  head.stem(
    [
      [0, 0, -0.52, 0.36],
      [0, 0.42, -0.94, 0.22],
      [0, 1.05, -0.81, 0.32],
      [0, 1.35, -0.14, 0.42],
    ],
    [C.flesh, C.horn, C.bone],
    7
  );
  head.sac(0, 1.23, -0.09, 0.54, 0.46, 0.79, C.horn, C.gum);
  for (const s of sides) {
    head.stem(
      [
        [s * 0.24, 0.12, -0.52, 0.078],
        [s * 0.43, 0.61, -0.57, 0.091],
        [s * 0.39, 1.09, 0.1, 0.069],
      ],
      [C.root, C.nerve],
      5
    );
    head.hook(s * 0.31, 1.16, 0.37, 0, 0.127, -0.39, 0.36, C.ivory, C.fang);
  }
  for (let i = 0; i < 4; i++) head.vault(-0.73 + i * 0.4, 0.59, 1.18, 0.54 - (i - 1.5) ** 2 * 0.081, 0.58);
  const drum = part('ammoDrum', [0, 0.81, -0.83], 'turret');
  drum.sac(0, 0, 0, 0.32, 0.37, 0.36, C.iris, C.nerve);
  for (const s of sides) {
    head.sac(s * 0.34, 1.32, 0.47, 0.112, 0.11, 0.14, C.gold, C.sun, 5);
    const jaw = part(s < 0 ? 'barrelL' : 'barrelR', [s * 0.25, 1.14, 0.38], 'turret');
    jaw.stem(
      [
        [0, 0, 0, 0.23],
        [s * 0.21, -0.09, 0.46, 0.15],
        [s * 0.16, -0.23, 0.87, 0.121],
        [-s * 0.11, -0.31, 1.14, 0],
      ],
      [C.flesh, C.bone, C.ivory],
      5
    );
    jaw.thorn(s * 0.17, -0.21, 0.74, 0.087, -s * 0.21, 0, 0.14);
    jaw.thorn(s * 0.07, 0, 0.37, 0.1, -s * 0.09, -0.22, 0.31);
  }
  return finish();
}

// Four trumpet-shaped spore mouths. Each visible seed occupies its own
// aperture and inherits the pitch of the enclosing organ.
function sam(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'sam', 2, 2);
  body.sac(0, 0.58, 0, 1.46, 0.62, 1.48, C.root, C.flesh, 9);
  for (let i = 0; i < 8; i++) {
    const a = (i * turn) / 8,
      s = Math.sin(a),
      c = Math.cos(a);
    body.stem(
      [
        [s * 1.06, 0.89, c * 1.06, 0.29],
        [s * 1.39, 0.53, c * 1.39, 0.119],
        [s * 1.71, 0.11, c * 1.71, 0],
      ],
      [C.horn, C.root]
    );
  }
  part('turret', [0, 0.56, 0]).sac(0, 0.09, 0, 1.22, 0.56, 1.17, C.shell, C.root, 8);
  const pod = part('launcherPod', [0, 0.38, 0], 'turret');
  for (let i = 0; i < 4; i++) {
    const x = (i % 2 ? 1 : -1) * 0.55,
      z = i < 2 ? 0.49 : -0.49,
      h = 1.22 + (i < 2 ? 0 : 0.41) + (i % 2) * 0.12;
    // Termite chimneys, each ringed by three pale collars below a flared mouth.
    const pipe: [number, number, number, number][] = [[x, -0.24, z, 0.6]];
    for (let j = 0; j < 3; j++) {
      const t = 0.08 + (h - 0.5) * (j / 2.7),
        r = 0.57 - j * 0.075;
      pipe.push([x, t, z, r], [x, t + 0.1, z, r * 0.99], [x, t + 0.13, z, r * 0.84]);
    }
    pipe.push([x, h - 0.17, z, 0.32]);
    pod.stem(
      pipe,
      pipe.map((_, j) => (j && j % 3 === 1 ? C.lilac : j % 3 === 2 ? C.gap : C.violet)),
      8
    );
    pod.rim(x, h, z, 0.41, 0.12, 0.24, C.ivory, 8, 0.41, C.bone);
    pod.stem(
      [
        [x * 1.37, h - 0.32, z + 0.17, 0.089],
        [x * 1.68, 0.6, z + 0.19, 0.069],
        [x * 1.87, 0.09, z + 0.28, 0.05],
      ],
      [C.horn, C.gum]
    );
    pod.addPrism(x, h - 0.11, z, 8, 0.312, 0.28, 0.05, C.throat);
    for (let k = 0; k < 3; k++) {
      const a = (x > 0 ? 1 : -1) * (0.16 + k * 0.57);
      pod.sac(
        x + 0.557 * Math.sin(a),
        0.28 + k * 0.142,
        z + 0.557 * Math.cos(a),
        0.102,
        0.146,
        0.115,
        C.gold,
        C.sun,
        5
      );
    }
    part('missile' + i, [x, h - 0.17, z], 'launcherPod').gem(0, -0.23, 0, 0.228, 0.51, C.iris, C.gold, C.sun);
  }
  return finish();
}

function hive(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'hive', 2, 2);
  // Wasp nest. Six wide cells lean out of a scalloped shell around a seventh on top, and a larva
  // glows at the bottom of each.
  body.stem(
    [
      [0, 0.1, 0, 1.62],
      [0, 0.7, 0, 1.36],
      [0, 1.5, 0, 0.9],
      [0, 2.02, 0, 0.6],
    ],
    [C.root, C.flesh, C.plum],
    10
  );
  body.dome(0, 0.42, 0, 1.58, 0.72, 1.58, crust, C.lilac, { n: 16, lip: 0.13, teeth: 0.09 });
  function cell(m: Growth, r: number, depth: number, larva: boolean) {
    m.stem(
      [
        [0, -depth, 0, r * 0.6],
        [0, -0.06, 0, r],
      ],
      C.plum,
      6
    );
    m.rim(0, 0.05, 0, r * 1.14, r * 0.3, 0.13, C.lilac, 6, r * 1.14, C.violet);
    m.addPrism(0, -0.07, 0, 6, r * 0.86, r * 0.8, 0.05, C.throat);
    if (larva) m.orb(0, -0.02, 0, r * 0.52, r * 0.42, r * 0.52, C.gold, C.sun, C.gleam, 8);
  }
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) * turn) / 6,
      s = Math.sin(a),
      c = Math.cos(a);
    const tilted = new Growth(),
      open = new Growth();
    cell(open, 0.44, 0.7, true);
    tilted.merge(open, 0, 1.46, 1.08, 0.72);
    body.merge(tilted, 0, 0, 0, 0, a);
    const b = a + turn / 12;
    body.stem(
      [
        [Math.sin(b) * 1.36, 0.16, Math.cos(b) * 1.36, 0.24],
        [Math.sin(b) * 1.72, 0.7, Math.cos(b) * 1.72, 0.19],
        [Math.sin(b) * 1.52, 1.42, Math.cos(b) * 1.52, 0],
      ],
      [C.bone, C.ivory],
      6
    );
    body.sac(s * 1.58, 0.36, c * 1.58, 0.2, 0.24, 0.2, C.gold, C.sun, 6);
  }
  const top = new Growth();
  cell(top, 0.58, 0.3, false);
  body.merge(top, 0, 2.2);
  // The lid folds back when the swarm leaves.
  const cap = part('cellHatches', [0, 2.33, -0.56]);
  cap.dome(0, -0.02, 0.56, 0.5, 0.26, 0.5, crust, C.ivory, { n: 6, lip: 0.07 });
  part('reserveCore', [0, 2.11, 0]).orb(0, 0.04, 0, 0.36, 0.2, 0.36, C.gold, C.sun, C.gleam, 8);
  part('beacon', [0, 0.79, 1.36]).gem(0, -0.25, 0, 0.23, 0.48, C.iris, C.nerve, C.pink);
  return finish();
}

function emptower(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'emptower', 2, 2);
  for (let i = 0; i < 7; i++) {
    const a = (i * turn) / 7,
      s = Math.sin(a),
      c = Math.cos(a);
    body.stem(
      [
        [1.74 * s, 0.11, 1.74 * c, 0],
        [1.23 * s, 0.26, 1.23 * c, 0.18],
        [0.57 * s, 0.59, 0.57 * c, 0.26],
        [0.39 * s, 1.22, 0.39 * c, 0.114],
      ],
      [C.horn, C.root, C.gum],
      5
    );
    body.hook(s * 0.73, 0.24, c * 0.73, a, 0.138, 0.74, 0.19, C.shell, C.ridge);
    body.addPrism(0, i * 0.36 + 0.92, 0, 8, 0.37, 0.488, 0.31, { ...C.bone, capBottom: false });
  }
  body.addPrism(0, 1.81, 0, 8, 0.31, 0.39, 2.46, { ...C.shell, capBottom: false });
  body.sac(0, 3.22, 0, 0.87, 0.78, 0.87, C.root, C.plate);
  for (let i = 0; i < 4; i++) {
    const a = (i * turn) / 4,
      s = Math.sin(a),
      c = Math.cos(a);
    body.bud(s * 0.63, 3.28, c * 0.63, 0.385, 0.49, 0.385, C.gold, C.sun);
    body.hook(s * 0.43, 3.63, c * 0.43, a, 0.145, 1.26, -0.18);
    body.stem(
      [
        [0.66 * s, 3.05, 0.66 * c, 0.1],
        [0.99 * s, 2.38, 0.99 * c, 0.081],
        [0.81 * s + 0.34 * c, 1.86, 0.81 * c - 0.34 * s, 0.071],
        [0.19 * s + 0.46 * c, 1.19, 0.19 * c - 0.46 * s, 0.097],
      ],
      [C.horn, C.gold, C.root],
      5
    );
  }
  const ring1 = part('chargeRing1', [0, 2.2, 0]);
  const ring2 = part('chargeRing2', [0, 3.32, 0]);
  for (let i = 0; i < 4; i++) {
    const a = (i * turn) / 4,
      s = Math.sin(a),
      c = Math.cos(a);
    ring1.stem(
      [
        [s * 0.82 + c * 0.54, 0, c * 0.82 - s * 0.54, 0.061],
        [s * 0.99, 0.11, c * 0.99, 0.042],
        [s * 0.86 - c * 0.52, 0, c * 0.86 + s * 0.52, 0],
      ],
      C.gold
    );
    ring2.thorn(s * 0.94, 0, c * 0.94, 0.09, s * 0.41, 0.2, c * 0.41, C.sun);
  }
  const tip = part('spire', [0, 3.74, 0]);
  tip.hook(0, 0, 0, 0, 0.29, 1.03, 0.05, C.plate, C.ridge);
  part('crystal', [0, 4.04, 0]).gem(0, -0.44, 0, 0.27, 0.98, C.iris, C.gold, C.sun);
  return finish();
}

function obelisk(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'obelisk', 2, 2);
  body.sac(0, 0.59, -0.44, 1.03, 0.72, 1, C.flesh, C.plate);
  // Hooked, scorpion-like spine. Each plate follows the bend through the
  // crown and curls back above the suspended golden organ.
  const spine: [number, number, number, number][] = [
    [0, 0.31, -0.31, 0.51],
    [0, 1.24, -0.86, 0.37],
    [0, 2.12, -1.09, 0.32],
    [0, 2.91, -0.93, 0.31],
    [0, 3.48, -0.49, 0.28],
    [0, 3.69, 0.23, 0.23],
    [0, 3.47, 0.89, 0.18],
    [0, 2.91, 1.15, 0],
  ];
  body.stem(spine, [C.dusk, C.plum, C.bone, C.plum, C.bone, C.violet, C.ivory], 8);
  for (let i = 0; i < spine.length - 1; i++) {
    const [, y, z, r] = spine[i],
      q = spine[i + 1];
    const pitch = Math.atan2(q[2] - z, q[1] - y);
    const m = new Growth();
    m.scale(0, 0, 0, Math.PI, r * 1.74, Math.hypot(q[2] - z, q[1] - y) * 1.19, r * 1.45);
    m.thorn(0, 0.14, -r * 1.16, r * 0.77, 0, 0.46, -0.22, C.ridge);
    body.merge(m, 0, y, z, pitch);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i * turn) / 4 + Math.PI / 4,
      s = Math.sin(a),
      c = Math.cos(a);
    body.leg(a, 0.66, 1.67, 0.12, 0.72, 0.34, 2);
    part('focusPetal' + i, [s * 0.59, 1.94, 0.48 + c * 0.59]).hook(0, 0, 0, a, 0.098, 0.65, -0.13, C.horn, C.gold);
  }
  part('crystal', [0, 2.17, 0.39]).bud(0, 0, 0, 0.56, 0.57, 0.56, C.gold, C.sun);
  return finish();
}

// No dedicated artillery plate on the sheet. The single angled bile sac
// uses the same calcified trumpets as the spore nest, on a much wider back.
function artillery(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'artillery', 2, 2);
  body.sac(0, 0.63, 0, 1.52, 0.79, 1.47, C.root, C.plum, 10);
  for (let i = 0; i < 6; i++) {
    const a = (turn * i) / 6;
    body.leg(a, 0.79, 1.74, up, 0.88, 0.39, 2);
    if (i % 2) body.orb(Math.sin(a + 0.52) * 1.18, 0.86, Math.cos(a + 0.52) * 1.18, 0.38, 0.5, 0.38, C.acid, C.lime);
  }
  const head = part('turret', [0, 1.04, 0]);
  head.sac(0, 0.43, -0.27, 1.01, 0.82, 1, C.plum, C.violet, 10);
  for (const s of sides) {
    head.hook(s * 0.76, 0.41, -0.16, (s * Math.PI) / 2, 0.3, 1.17, 0.34);
    head.sac(s * 0.91, 0.48, -0.16, 0.31, 0.39, 0.42, C.iris, C.nerve);
  }
  const lobe = new Growth();
  lobe.stem(
    [
      [0, -0.32, 0, 0.72],
      [0, 0.09, 0, 0.84],
      [0, 0.82, 0, 0.52],
      [0, 1.43, 0, 0.67],
    ],
    [C.dusk, C.violet, C.plum],
    10
  );
  lobe.rim(0, 1.49, 0, 0.72, 0.22, 0.33, C.ivory, 10, 0.72, C.lilac);
  lobe.addPrism(0, 1.32, 0, 10, 0.53, 0.55, 0.07, C.acid);
  for (let i = 0; i < 6; i++) {
    const a = (i * turn) / 6;
    lobe.hook(Math.sin(a) * 0.59, 1.25, Math.cos(a) * 0.59, a, 0.16, 0.74, 0.26, C.bone, C.ivory);
    if (i % 3 === 1) lobe.orb(Math.sin(a) * 0.66, 0.4, Math.cos(a) * 0.66, 0.24, 0.42, 0.24, C.acid, C.lime);
  }
  part('barrel', [0, 0.71, -0.14], 'turret').merge(lobe, 0, 0, 0, 0.73);
  return finish();
}

function dome(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'aegis_dome', 3, 3);
  body.sac(0, 0.71, 0, 2.12, 0.85, 2.03, C.root, C.horn);
  for (let i = -2; i <= 2; i++) {
    const h = 2.73 - i * i * 0.156;
    body.rib(i * 0.75, 1.94 - i * i * 0.096, up, h, 0.153);
    for (const s of sides) {
      body.stem(
        [
          [s * 1.38, 0.59, i * 0.74, 0.23],
          [s * 2.11, 0.28, i * 0.91, 0.139],
          [s * 2.57, 0.092, i * 1.03, 0],
        ],
        [C.bone, C.root]
      );
    }
  }
  body.stem(
    [
      [0, 2.31, -1.58, 0.18],
      [0, 2.96, 0, 0.214],
      [0, 2.31, 1.58, 0.18],
    ],
    C.bone
  );
  for (let i = 0; i < 4; i++) {
    const a = (i * turn) / 4 + Math.PI / 4,
      s = Math.sin(a),
      c = Math.cos(a);
    const talon = part('projectorPylon' + i, [s * 2.45, 0.09, c * 2.45]);
    talon.hook(0, 0, 0, a, 0.29, 1.41, -0.26, C.plate, C.ridge);
    talon.gem(s * 0.29, 0, c * 0.29, 0.18, 0.76, C.horn, C.gold, C.sun);
  }
  for (const s of sides)
    for (const d of sides)
      body.hook(s * 0.63, 0.38, d * 2.02, d === 1 ? 0 : Math.PI, 0.26, 1.15, 0.13, C.shell, C.ridge);
  part('shieldCore', [0, 1.31, 0]).bud(0, 0, 0, 1.56, 1.08, 1.55, C.gold, C.sun);
  return finish();
}

function sleeper(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'sleeper', 1, 1);
  body.rim(0, 0.22, 0, 0.78, 0.17, 0.14, C.root, 9, 0.77, C.earth);
  body.sac(0, 0.18, 0, 0.69, 0.091, 0.69, C.throat, C.throat);
  const lid = part('camouflageLid', [0, 0.23, -0.59]);
  lid.sac(0, 0.065, 0.59, 0.76, 0.182, 0.77, C.earth, C.loam, 9);
  for (let i = -1; i <= 1; i++) lid.sac(i * 0.36, 0.142, 0.6, 0.24, 0.17, 0.61 - i * i * 0.16, C.earth, C.loam, 6);
  const maw = part('popTurret', [0, 0.23, 0]);
  maw.sac(0, 0.08, 0.08, 0.67, 0.136, 0.64, C.flesh, C.throat);
  maw.sac(0, 0.15, 0.31, 0.32, 0.14, 0.37, C.root, C.gum);
  maw.sac(0, 0.36, -0.21, 0.45, 0.45, 0.19, C.throat, C.root);
  for (const s of sides) {
    maw.stem(
      [
        [s * 0.59, 0.04, 0.16, 0.108],
        [s * 0.6, 0.23, -0.3, 0.148],
        [s * 0.39, 0.67, -0.41, 0.084],
        [0, 0.85, -0.39, 0.09],
      ],
      [C.gum, C.root, C.flesh],
      5
    );
    maw.thorn(s * 0.36, 0.19, -0.02, 0.08, -s * 0.16, 0.16, 0.05, C.nerve);
  }
  for (let i = -3; i <= 3; i++) {
    const a = i * 0.47;
    maw.thorn(0.61 * Math.sin(a), 0.08, 0.64 * Math.cos(a), 0.106, 0, 0.35, 0.07, C.fang);
  }
  for (const s of sides) {
    const lip = part(s < 0 ? 'barrelL' : 'barrelR', [s * 0.43, 0.08, -0.21], 'popTurret');
    lip.stem(
      [
        [s * 0.14, 0, 0, 0.097],
        [s * 0.12, 0.42, -0.009, 0.128],
        [0, 0.82, 0.13, 0.12],
        [-s * 0.43, 0.95, 0.14, 0.11],
      ],
      C.gum,
      5
    );
    for (let i = 0; i < 3; i++)
      lip.thorn(s * (0.14 - i * 0.081), 0.23 + 0.26 * i, i * 0.062, 0.09, -s * 0.13, -0.133, 0.19, C.fang);
    lip.thorn(-s * 0.16, 0.89, 0.13, 0.116, 0, -0.31, 0.12, C.fang);
  }
  return finish();
}

// 07_orbital_tech_wonder, lower center. The green heart is surrounded by
// a four-lobed crown. The socket, petals and heart have separate pivots.
function superweapon(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'superweapon', 5, 4);
  body.addPrism(0, 1.15, 0, 12, 2.04, 3.07, 1.96, { ...C.root, capBottom: false });
  for (let i = 0; i < 8; i++) {
    const a = (i * turn) / 8,
      s = Math.sin(a),
      c = Math.cos(a);
    if (i % 2 === 1) {
      body.leg(a, 1.71, 4.54, up, 2.21, 0.97, 4);
      const bank = part('capBank' + (i - 1) / 2, [s * 2.26, 0.83, c * 2.26]);
      bank.bud(0, 0.97, 0, 0.72, 1.13, 0.72, C.moss, C.acid);
    } else {
      const r = i % 4 === 0 ? 3.53 : 4.48;
      body.stem(
        [
          [s * r, 0.09, c * r, 0.34],
          [s * (r - 0.41), 1.32, c * (r - 0.41), 0.26],
          [s * 2.78, 2.11, c * 2.78, 0.19],
          [s * 2.01, 2.46, c * 2.01, 0.23],
        ],
        [C.horn, C.bone, C.ivory],
        6
      );
      body.hook(s * (r - 0.27), 0.83, c * (r - 0.27), a, 0.26, 1.09, 0.07);
    }
    const b = a + Math.PI / 8;
    body.stem(
      [
        [Math.sin(b) * 2.09, 1.09, Math.cos(b) * 2.09, 0.31],
        [Math.sin(b) * 2.81, 0.84, Math.cos(b) * 2.81, 0.19],
        [Math.sin(b) * 3.24, 0.26, Math.cos(b) * 3.24, 0.156],
        [Math.sin(b) * 3.67, 0.13, Math.cos(b) * 3.67, 0],
      ],
      [C.flesh, C.nerve, C.root],
      6
    );
    body.sac(Math.sin(b) * 2.26, 1.49, Math.cos(b) * 2.26, 0.28, 0.83, 0.31, C.acid, C.lime, 6);
  }
  const socket = part('turret', [0, 2.13, 0]);
  socket.rim(0, 0.39, 0, 2.21, 0.55, 0.63, C.plate, 12, 2.21, C.shell);
  const crown = part('elevationCradle', [0, 0.32, 0], 'turret');
  for (let i = 0; i < 4; i++) {
    const a = ((i + 0.5) * turn) / 4,
      s = Math.sin(a),
      c = Math.cos(a);
    crown.stem(
      [
        [s * 1.36, -0.23, c * 1.36, 0.64],
        [s * 1.85, 1.04, c * 1.85, 0.62],
        [s * 1.71, 1.93, c * 1.71, 0.49],
        [s * 1.12, 2.87, c * 1.12, 0],
      ],
      [C.horn, C.plate, C.ridge],
      7
    );
    for (let j = 0; j < 3; j++) {
      const r = 1.69 - j * 0.17;
      crown.scale(s * r, 0.11 + j * 0.63, c * r, a, 1.04 - j * 0.12, 1.26, 0.84);
    }
    crown.hook(1.43 * s, 0.39, 1.43 * c, a, 0.187, 1.65, -0.38, C.acid, C.lime);
  }
  const core = part('recoilSled', [0, 0.17, 0], 'elevationCradle');
  core.bud(0, 0.24, 0, 1.64, 1.29, 1.65, C.acid, C.lime);
  for (let i = 0; i < 5; i++) {
    const a = (i * turn) / 5;
    core.orb(0.86 * Math.sin(a), 1.22, 0.86 * Math.cos(a), 0.36, 0.42, 0.36, C.moss, C.acid, C.lime, 8);
  }
  const vents = part('heatVents', [0, 1.55, -2.19]);
  for (let i = -2; i <= 2; i++)
    vents.scale(i * 0.51, -0.28, 0, Math.PI, 0.34, 1.36 - i * i * 0.09, 0.85, C.flesh, C.gum);
  return finish();
}

export function buildChitinDefenseBuildings(ctx: BuildingBuilderContext) {
  return {
    turret: turret(ctx),
    sam: sam(ctx),
    hive: hive(ctx),
    emptower: emptower(ctx),
    obelisk: obelisk(ctx),
    artillery: artillery(ctx),
    aegis_dome: dome(ctx),
    sleeper: sleeper(ctx),
    superweapon: superweapon(ctx),
  };
}
