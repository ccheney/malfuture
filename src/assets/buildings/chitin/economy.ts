import type { BuildingBuilderContext } from '../primitives.js';
import { colony, Growth, jaws, ramp, sides, spire, turn, up } from './anatomy.js';
import { C } from './palette.js';

// 02_yard_t1_t4. The pod sheds its scales at T2 and its transverse rib cage
// at T3. Only the root mat, brood sac and worker appendages persist throughout.
function yard(ctx: BuildingBuilderContext) {
  const { body, part, upgrade, finish } = colony(ctx, 'yard', 4, 4);
  body.sac(0, 0.69, 0, 2.34, 0.8, 2.24, C.root, C.gum, 10);
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) * turn) / 8,
      s = Math.sin(a),
      c = Math.cos(a);
    body.stem(
      [
        [1.67 * s, 0.7, 1.67 * c, 0.43],
        [2.36 * s, 0.64, 2.36 * c, 0.3],
        [2.85 * s, 0.2, 2.85 * c, 0.18],
        [3.52 * s, 0.06, 3.52 * c, 0],
      ],
      [C.bone, C.root, C.flesh],
      5
    );
    body.thorn(s * 2.83, 0.26, c * 2.83, 0.14, s * 0.45 - c * 0.28, -0.15, c * 0.45 + s * 0.28, C.root);
  }
  part('drivePulse', [0, 1.24, 0]).bud(0, 0, 0, 1.35, 0.92, 1.35);
  part('radar', [-2.86, 0.18, -0.46]).cluster(0, 0, 0.78, 0);
  part('beacon', [2.83, 0.15, 0.86]).cluster(0, 0, 0.69, 0);
  const crane = part('crane', [1.53, 0.6, 1.51]);
  crane.stem(
    [
      [0, 0, 0, 0.28],
      [0.56, 0.22, 0.6, 0.21],
      [0.5, 0.12, 1.09, 0.12],
      [0.17, -0.2, 1.29, 0],
    ],
    [C.shell, C.plate, C.nerve],
    5
  );

  // Two rows of scales close over the brood like an artichoke. Four tusks arch above the wet mouth.
  const pod = part('onlyTier1');
  for (let i = 0; i < 9; i++) {
    const a = (i * turn) / 9,
      s = Math.sin(a),
      c = Math.cos(a);
    pod.scale(s * 1.24, 0.42, c * 1.24, a, 0.9, 1.05, 1.42);
    const b = a + turn / 18;
    pod.scale(Math.sin(b) * 0.82, 1.24, Math.cos(b) * 0.82, b, 0.66, 0.86, 1.02);
  }
  const lips = Array.from({ length: 11 }, (_, i): [number, number, number, number] => {
    const a = (i * turn) / 10;
    return [Math.sin(a) * 1.05, 2.12 + 0.1 * Math.cos(2 * a), Math.cos(a) * 1.05, 0.19];
  });
  pod.stem(lips, C.gum, 6);
  for (let i = 0; i < 4; i++) {
    const a = ((i + 0.5) * turn) / 4,
      s = Math.sin(a),
      c = Math.cos(a);
    pod.stem(
      [
        [s * 2.95, 0.3, c * 2.95, 0.42],
        [s * 2.86, 1.45, c * 2.86, 0.33],
        [s * 2.25, 2.5, c * 2.25, 0.24],
        [s * 1.2, 3.1, c * 1.2, 0],
      ],
      [C.horn, C.bone, C.ivory],
      7
    );
  }

  const cage = part('tier2', [0, 0, 0], null, { maxTier: 2 });
  cage.bud(0, 1.52, 0, 1.98, 1.43, 1.89);
  for (const z of [-1.38, -0.46, 0.46, 1.38]) {
    cage.rib(z, 2.25 - Math.abs(z) * 0.16, up, 3.38 - Math.abs(z) * 0.27, 0.185);
    for (const s of sides)
      cage.stem(
        [
          [s * 2, 0.78, z, 0.18],
          [s * 2.61, 0.36, z + 0.21, 0.14],
          [s * 3.13, 0.09, z - 0.08, 0],
        ],
        [C.nerve, C.flesh]
      );
  }
  cage.stem(
    [
      [0, 3.11, -1.41, 0.23],
      [0, 3.47, 0, 0.22],
      [0, 3.11, 1.4, 0.24],
    ],
    C.bone
  );
  for (const s of sides) cage.hook(s * 0.84, 0.38, 2.01, 0, 0.32, 1.61, 0.08, C.shell, C.ridge);

  const heart = part('tier3');
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) * turn) / 6,
      s = Math.sin(a),
      c = Math.cos(a);
    heart.leg(a, 1.54, 3.29, up, 1.9, 0.66);
    heart.stem(
      [
        [2.12 * s, 1.05, c * 2.12, 0.33],
        [1.76 * s, 2.75, c * 1.76, 0.2],
        [1.15 * s, 3.68, c * 1.15, 0.22],
        [s * 0.92, 4.61, c * 0.92, 0],
      ],
      [C.bone, C.ivory, C.bone],
      5
    );
    heart.hook(1.68 * s, 2.67, 1.68 * c, a, 0.185, 0.97, 0.36);
    heart.sac(
      1.44 * Math.sin(a + Math.PI / 6),
      2.01,
      1.44 * Math.cos(a + Math.PI / 6),
      0.59,
      0.96,
      0.59,
      C.iris,
      C.orchid,
      7
    );
  }
  heart.cluster(0, 2.86, 1.13);
  heart.bud(0, 3.37, 0, 1.02, 1.13, 1.02);
  part('holo', [0, 3.43, 0]).gem(0, -0.53, 0, 0.93, 1.72, C.iris, C.orchid, C.pink);

  const apex = part('tier4');
  spire(apex, 2.97, 1.88, 2.44);
  apex.crown(5.27, 1.17, 2.23);
  for (const s of sides)
    for (const z of [-1, 1]) {
      apex.stem(
        [
          [s * 1.86, 1.82, z, 0.4],
          [s * 2.71, 2.24, z * 1.53, 0.27],
          [s * 3.13, 1.78, z * 1.83, 0.39],
          [s * 3.27, 1.08, z * 1.96, 0.17],
          [s * 3.14, 0.28, z * 2.02, 0],
        ],
        [C.bone, C.plate, C.bone, C.ivory],
        6
      );
      apex.thorn(s * 2.83, 2.05, z * 1.66, 0.3, s * 0.16, 0.69, z * 0.14, C.ridge);
    }
  upgrade(4.42);
  return finish();
}

// 03_refinery_t1_t3. The front of the shell ends in a cavern, with the
// crusher and cargo low on the tongue. Side docks clear the twin spore vents.
function refinery(ctx: BuildingBuilderContext) {
  const { body, part, finish, upgrade } = colony(ctx, 'refinery', 4, 3);
  const x = -0.55;
  body.sac(x, 1.18, -0.51, 1.88, 1.19, 1.57, C.flesh, C.root, 9);
  body.sac(x, 1.16, 0.55, 1.39, 1.06, 0.71, C.throat, C.flesh);
  body.sac(x, 0.36, 1.57, 1.54, 0.236, 1.13, C.root, C.gum);
  body.sac(x, 0.54, 1.69, 0.96, 0.1, 0.76, C.moss, C.acid);
  for (let i = 0; i < 3; i++) {
    const shell = new Growth();
    shell.vault(0.46 + i * 0.52, 1.74 - i * 0.15, 1.19, 1.52 - i * 0.18, 0.98);
    body.merge(shell, x);
  }
  jaws(body, x, 1.28, 1.82, 1.31, 0.9, true, true);
  for (const s of sides) {
    body.cluster(x + s * 1.69, 1.99, 0.98);
    body.hook(x + s * 0.7, 0.34, 2.24, 0, 0.15, -0.18, 0.48);
    body.stem(
      [
        [x + s * 1.26, 1.1, 1.04, 0.29],
        [x + s * 1.82, 0.9, 1.31, 0.21],
        [x + s * 2.16, 0.48, 1.45, 0.26],
        [x + s * 2.48, 0.1, 1.72, 0],
      ],
      [C.bone, C.plate, C.root],
      5
    );
  }
  body.cluster(3.02, -1.68, 1.05);
  ramp(body, 1.34, -0.29, Math.PI * 0.5, 2.31, 1.24, 0.99);
  body.sac(1.19, 1.05, -0.31, 0.45, 0.71, 0.72, C.moss, C.lime);
  const cargo = part('hopperCargo', [x, 0.63, 1.88]);
  cargo.cluster(0, 0, 0.89, 0);
  cargo.cluster(0.51, 0.15, 0.54, 0);
  const crusher = part('crusher', [x, 0.68, 1.57]);
  for (let i = 0; i < 5; i++) {
    const a = (i * turn) / 5;
    crusher.orb(0.6 * Math.sin(a), 0.16, 0.6 * Math.cos(a), 0.2, 0.24, 0.2, C.moss, C.lime, C.gleam, 7);
  }
  part('beacon', [x, 2.29, -0.91]).bud(0, 0, 0, 1.45, 0.97, 1.49);
  for (const z of [-1.83, -1.07, -0.31, 0.45]) body.rib(z, 1.82, up, 3.22 - Math.abs(z + 0.66) * 0.21, 0.147, x);
  body.stem(
    [
      [x, 3.11, -1.92, 0.16],
      [x, 3.41, -0.63, 0.19],
      [x, 3.13, 0.5, 0.14],
    ],
    C.bone
  );
  const vents = part('tier2');
  for (const s of sides) {
    const vx = x + s * 2.11;
    for (let i = 0; i < 5; i++) {
      const px = vx + s * (4 - i) * 0.077;
      vents.addPrism(px, 0.61 + i * 0.75, -1.74, 7, 0.53 - i * 0.061, 0.6 - i * 0.068, 0.96, {
        ...(i % 2 ? C.plate : C.root),
        topOffsetX: -s * 0.09,
        capBottom: false,
      });
      vents.thorn(px + s * (0.49 - i * 0.06), 0.74 + i * 0.75, -1.74, 0.157, s * 0.14, 0.52, -0.09, C.ridge);
    }
    vents.rim(vx, 4.21, -1.74, 0.38, 0.128, 0.24, C.gum, 8);
    vents.addCone(vx, 4.22, -1.74, 0.263, 0.16, 7, { ...C.acid, capBottom: false });
    vents.hook(vx + s * 0.11, 0.24, -0.83, s * Math.PI * 0.5, 0.28, 2.34, 0.64);
  }
  ramp(vents, -2.24, -0.21, -Math.PI * 0.5, 1.35, 0.86, 0.77);
  const crown = part('tier3');
  const tumor = new Growth();
  tumor.bud(0, 3.91, 0, 1.37, 1.04, 1.15);
  tumor.crown(4.58, 0.87, 1.75, true);
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) * turn) / 6,
      s = Math.sin(a),
      c = Math.cos(a);
    tumor.stem(
      [
        [1.96 * s, 0.81, 1.78 * c, 0.35],
        [1.74 * s, 2.34, 1.61 * c, 0.19],
        [1.51 * s, 3.73, 1.38 * c, 0.15],
        [1.27 * s, 4.55, 1.2 * c, 0.105],
        [0.73 * s, 5, 0.73 * c, 0],
      ],
      [C.root, C.horn, C.bone, C.ivory],
      5
    );
    tumor.sac(1.77 * s, 1.92, c * 1.72, 0.47, 0.64, 0.49, C.iris, C.orchid);
  }
  crown.merge(tumor, x, 0, -0.61);
  upgrade(4);
  return finish({
    smokeAnchors: [
      [x - 2.11, 4.3, -1.74, 2],
      [x + 2.11, 4.3, -1.74, 2],
    ],
  });
}

// 04_extractor_t1_t3. Replace the whole mandible as the forge matures.
function extractor(ctx: BuildingBuilderContext) {
  const { body, part, finish, upgrade } = colony(ctx, 'extractor', 3, 2);
  body.sac(0, 0.34, -0.17, 2.08, 0.31, 1.53, C.root, C.flesh, 10);
  for (const s of sides) {
    body.cluster(1.98 * s, 0.93, 0.78);
    body.stem(
      [
        [s * 1.51, 0.52, 0.5, 0.19],
        [s * 2.11, 0.46, 0.5, 0.18],
        [s * 2.7, 0.11, 0.42, 0],
      ],
      [C.horn, C.nerve]
    );
  }
  const mouth = part('onlyTier1');
  mouth.sac(0, 1.07, -0.76, 1.87, 0.97, 0.59, C.flesh, C.throat);
  for (let i = 0; i < 4; i++) mouth.vault(-1.11 + i * 0.56, 1.97 - i * 0.159, 0.92, 1.24 - i * 0.074, 0.93);
  jaws(mouth, 0, 1.01, 0.86, 1.32, 0.74, true, true);
  for (const s of sides)
    for (let i = 0; i < 3; i++) {
      mouth.stem(
        [
          [s * (1.64 - i * 0.14), 0.78, -0.89 + i * 0.72, 0.23],
          [s * (2.29 - i * 0.13), 0.64, -0.99 + i * 0.74, 0.16],
          [s * (2.45 - i * 0.18), 0.16, -0.94 + i * 0.82, 0.19],
          [s * (2.59 - i * 0.19), 0.06, -0.87 + i * 0.99, 0],
        ],
        [C.bone, C.plate, C.root],
        5
      );
    }
  body.sac(0, 0.45, 0.59, 1.18, 0.16, 0.88, C.moss, C.acid, 9);
  const kiln = part('kilnDrum', [0, 0.72, 0.65]);
  for (let i = 0; i < 5; i++) {
    const a = (turn * i) / 5;
    kiln.thorn(0.48 * Math.sin(a), 0, 0.48 * Math.cos(a), 0.11, 0.25 * Math.cos(a), 0.23, -0.25 * Math.sin(a), C.lime);
  }
  const scrap = part('hopperCargo', [0, 0.64, 0.9]);
  for (let i = -1; i < 2; i++)
    scrap.addBox(i * 0.32, 0.15, 0.01, 0.23, 0.43, 0.29, { ...C.alloy, rot: [0.42, i * 0.42, 0.28] });
  const vents = part('heatVent', [0, 0.8, -1.08]);
  for (let i = -2; i <= 2; i++) vents.hook(i * 0.42, 0, 0, Math.PI, 0.17, 0.87 - i * i * 0.09, 0.43, C.shell, C.plate);
  part('beacon', [-1.86, 0.08, -1.28]).cluster(0, 0, 0.86, 0);

  const twin = part('tier2', [0, 0, 0], null, { maxTier: 2 });
  for (const s of sides) {
    twin.bud(s * 1.16, 1.81, -0.47, 1.03, 1.14, 1.05);
    twin.rib(-0.54, 1.13, up, 2.77, 0.158, s * 1.13);
    twin.hook(s * 2.28, 0.41, -0.87, (s * Math.PI) / 2, 0.22, 1.67, 0.25);
    for (const d of sides) {
      twin.stem(
        [
          [s * 1.16 + d * 0.24, 1.94, 0.16, 0.135],
          [s * 0.84 + d * 0.2, 1.45, 0.68, 0.15],
          [s * 0.68 + d * 0.17, 0.93, 0.53, 0],
        ],
        [C.horn, C.bone],
        5
      );
      twin.hook(s * (1.33 + d * 0.35), 0.28, 1.08, 0, 0.16, 0.67, 0.22, C.shell, C.ridge);
    }
  }
  twin.stem(
    [
      [-1.19, 2.96, -0.52, 0.2],
      [0, 2.6, -0.45, 0.11],
      [1.19, 2.96, -0.52, 0.2],
    ],
    C.bone
  );
  const tower = part('tier3');
  spire(tower, 0.59, 1.36, 2.64, 6, true);
  tower.crown(3.09, 0.83, 1.88);
  for (const s of sides)
    for (const a of [1.19, 2]) {
      tower.leg(s * a, 1.08, 2.53, up, 1.53, 0.48);
    }
  tower.sac(0, 1.13, 1.16, 0.74, 0.67, 0.21, C.moss, C.acid);
  ramp(tower, 0, 0.89, 0, 0.96, 0.94, 1.04, true);
  upgrade(3.2);
  return finish();
}

// 06_economy_storage. A broad, low rib cage with two exposed beating hearts.
function power(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'power', 3, 2);
  body.sac(0, 0.62, 0, 2.13, 0.61, 1.41, C.root, C.flesh, 10);
  part('drivePulse', [0, 1.21, 0]).bud(0, 0, 0, 1.3, 1.06, 1.19);
  const shell = new Growth();
  for (const z of [-0.73, 0, 0.73]) shell.rib(z, 1.36, up, 2.22 - Math.abs(z) * 0.28, 0.134);
  shell.stem(
    [
      [0, 2.21, -0.91, 0.16],
      [0, 2.41, 0, 0.18],
      [0, 2.21, 0.91, 0.16],
    ],
    C.bone
  );
  body.merge(shell, 0, 0, 0, 0, Math.PI * 0.5);
  for (const s of sides) {
    part(s < 0 ? 'turbine' : 'turbine2', [s * 1.41, 1.02, 0]).bud(0, 0, 0, 0.76, 0.75, 0.76, C.iris, C.orchid);
    body.cluster(s * 2.13, s * 0.91, 0.67);
    for (const d of sides) {
      body.stem(
        [
          [s * 1.14, 0.89, d * 0.66, 0.19],
          [s * 1.27, 0.65, d * 1.12, 0.123],
          [s * 1.41, 0.27, d * 1.38, 0.14],
          [s * 1.48, 0.1, d * 1.69, 0],
        ],
        [C.horn, C.bone, C.root],
        5
      );
      body.sac(s * 1.36, 0.53, d * 0.9, 0.132, 0.211, 0.14, C.iris, C.nerve, 6);
    }
    for (let i = -2; i <= 2; i++) {
      body.stem(
        [
          [s * 1.25, 0.91, i * 0.35, 0.15],
          [s * (2.13 - Math.abs(i) * 0.26), 0.65, i * 0.57, 0.13],
          [s * (2.47 - Math.abs(i) * 0.3), 0.33, i * 0.65, 0.116],
          [s * (2.74 - Math.abs(i) * 0.5), 0.09, i * 0.79, 0],
        ],
        [i % 2 ? C.horn : C.nerve, C.root, C.flesh],
        5
      );
    }
  }
  const vent = part('heatVent', [0, 0.6, -1.04]);
  for (const s of sides) vent.hook(s * 0.48, 0, 0, Math.PI, 0.19, 1.03, 0.41, C.shell, C.ridge);
  return finish();
}

function silo(ctx: BuildingBuilderContext) {
  const { body, part, finish, upgrade } = colony(ctx, 'silo', 2, 3);
  body.sac(0, 0.48, 0, 1.65, 0.57, 2.15, C.root, C.flesh, 9);
  const cargo = part('cargo', [0, 0.43, 0]);
  const crown = part('tier2');
  for (let i = 0; i < 6; i++) {
    const a = (i * turn) / 6,
      b = a + Math.PI / 6;
    const s = Math.sin(b),
      c = Math.cos(b);
    cargo.sac(Math.sin(a) * 0.93, 0.78, Math.cos(a) * 1.54, 0.67, 0.84, 0.74, C.acid, C.lime);
    body.scale(0.94 * s, up, c * 1.54, b, 0.64, 0.96, 0.74);
    body.hook(s * 1.29, 0.67, c * 1.84, b, 0.2, 0.98, 0.16);
    crown.stem(
      [
        [s * 1.4, 0.49, c * 1.97, 0.24],
        [s * 1.19, 1.83, c * 1.51, 0.14],
        [s * 1.41, 2.81, c * 1.74, 0.27],
        [s * 1.45, 3.47, c * 1.87, 0],
      ],
      [C.root, C.horn, C.ivory],
      5
    );
    crown.sac(Math.sin(a) * 0.87, 2.79, Math.cos(a) * 1.24, 0.66, 0.74, 0.71, C.acid, C.lime);
    crown.scale(s * 0.92, 1.56, c * 1.23, b, 0.64, 1, 0.7);
  }
  cargo.bud(0, 1.02, 0, 0.93, 0.93, 1.17, C.acid, C.lime);
  crown.sac(0, 2.06, 0, 1.35, 0.62, 1.77, C.shell, C.root);
  crown.bud(0, 3.15, 0, 0.8, 0.74, 0.92, C.acid, C.lime);
  part('pressureValve', [0, 0.76, 2.14]).gem(0, -0.48, 0, 0.24, 0.82, C.iris, C.nerve, C.pink);
  upgrade(3.3);
  return finish();
}

function alloysilo(ctx: BuildingBuilderContext) {
  const { body, part, finish, upgrade } = colony(ctx, 'alloysilo', 3, 2);
  // An oval gut walled in by scales. Curved teeth close over the scrap inside.
  body.rim(0, 0.94, 0, 2.16, 0.36, 0.82, C.gum, 16, 1.36, C.root);
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) * turn) / 12,
      s = Math.sin(a),
      c = Math.cos(a);
    const b = Math.atan2(s * 1.42, c * 2.3);
    if (Math.abs(s) > 0.3 || c < 0) body.scale(s * 1.84, up, c * 1.08, b, 0.62, 0.92, 0.72);
    if (i % 2)
      body.stem(
        [
          [s * 2.2, 0.7, c * 1.42, 0.2],
          [s * 2.32, 1.24, c * 1.52, 0.17],
          [s * 1.98, 1.68, c * 1.24, 0.11],
          [s * 1.4, 1.72, c * 0.8, 0],
        ],
        [C.horn, C.bone, C.ivory],
        6
      );
  }
  body.addPrism(0, 0.35, 0, 12, 1.91, 1.98, 0.27, { ...C.throat, aspectZ: 0.61 });
  const cargo = part('ingotCargo', [0, 0.44, 0]);
  for (let i = -2; i <= 2; i++)
    for (let j = -1; j <= 1; j++) {
      cargo.addBox(i * 0.56, 0.24, j * 0.52, 0.48, 0.56, 0.44, {
        ...(i % 2 ? C.alloy : C.glint),
        rot: [0, j * 0.16, 0],
      });
    }
  const canopy = part('tier2');
  const vault = new Growth();
  for (let i = -2; i <= 2; i++) {
    vault.vault(i * 0.72, 1.29, 1.57, 1.14, 1.04);
    vault.rib(i * 0.72 - 0.21, 1.24, 0.65, 2.12, 0.122);
  }
  canopy.merge(vault, 0, 0, 0, 0, Math.PI / 2);
  for (const s of sides) {
    canopy.leg((s * Math.PI) / 2, 1.35, 2.59, 0.51, 1.94, 0.83);
    for (let i = -1; i <= 1; i++)
      for (let j = 0; j < 2; j++) {
        canopy.addBox(i * 0.99, 1.15 + j * 0.61, s * 1.17, 0.77, 0.14, 1.17, C.alloy);
        canopy.addBox(i * 0.99, 1.23 + j * 0.61, s * 1.57, 0.57, 0.04, 0.23, C.glint);
      }
  }
  body.addBox(0, 0.5, 1.51, 0.69, 0.22, 1.0, { ...C.shell, rot: [0.85, 0, 0] });
  for (let i = 0; i < 4; i++) body.addBox(0, 0.92 - i * 0.14, 1.36 + i * 0.145, 0.48, 0.12, 0.12, C.nerve);
  const claw = part('stackerCrane', [0, 2.79, 0], null, { minTier: 2 });
  for (const s of sides)
    claw.stem(
      [
        [0, 0, 0, 0.17],
        [0, -0.17, s * 0.95, 0.12],
        [0, -0.65, s * 1.33, 0.08],
        [0, -0.88, s * 1.18, 0],
      ],
      [C.ivory, C.horn, C.nerve]
    );
  upgrade(3.2);
  return finish();
}

function geotap(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'geotap', 3, 3);
  body.sac(0, 0.21, 0.67, 1.14, 0.14, 1.67, C.moss, C.acid);
  for (let i = 0; i < 7; i++) {
    const a = (i * turn) / 7;
    body.thorn(
      0.42 * Math.sin(a),
      0.22,
      0.64 + Math.cos(a) * 0.37,
      0.23,
      1.95 * Math.sin(a),
      -0.11,
      1.54 * Math.cos(a),
      i % 2 ? C.nerve : C.lime
    );
  }
  body.bud(0, 1.6, -1.12, 1.41, 1.03, 1.14);
  for (let i = 0; i < 3; i++) body.rib(-1.51 + 0.69 * i, 1.38, up, 2.59, 0.17);
  for (const s of sides) {
    body.stem(
      [
        [s * 0.63, 1.97, -0.68, 0.48],
        [s * 1.63, 2.22, 0.21, 0.43],
        [s * 2.09, 1.39, 1.04, 0.27],
        [s * 2.29, 0.38, 1.46, 0.22],
        [s * 2.36, 0.13, 2.13, 0],
      ],
      [C.root, C.bone, C.flesh, C.root],
      6
    );
    body.sac(s * 1.91, 0.69, -0.97, 0.67, 0.64, 0.96, C.shell, C.plate);
    body.cluster(s * 1.57, 2.13, 0.76);
    body.rim(s * 2.08, 1.49, -1.06, 0.34, 0.12, 0.48, C.horn, 7, 0.34, C.root);
    for (let i = -1; i <= 1; i++) {
      body.stem(
        [
          [s * 2.07, 0.73, -0.97 + i * 0.42, 0.171],
          [s * 2.47, 0.36, -0.81 + i * 0.57, 0.102],
          [s * 2.62, 0.08, -0.79 + i * 0.63, 0.047],
        ],
        [C.nerve, C.root],
        5
      );
      body.thorn(s * 2.28, 0.24, 1.6, 0.103, s * (i * 0.31 - 0.12), -0.156, 0.68 + 0.19 * i, C.root);
    }
  }
  const arm = part('pumpArm', [0, 2.41, -0.63]);
  arm.stem(
    [
      [0, 0, 0, 0.34],
      [0, 0.13, 0.77, 0.47],
      [0, -0.13, 1.27, 0.36],
      [0, -0.61, 1.27, 0.26],
    ],
    [C.shell, C.plate, C.bone],
    7
  );
  for (const s of sides) arm.hook(s * 0.23, -0.09, 1.31, s * Math.PI * 0.5, 0.21, -1.19, 0.44);
  const head = part('boreHead', [0, 1.48, 0.65]);
  head.thorn(0, 0.53, 0, 0.36, 0, -1.62, 0, C.bone);
  for (let i = 0; i < 4; i++)
    head.addPrism(0, 0.24 - i * 0.33, 0, 6, 0.38 - i * 0.069, 0.29 - i * 0.059, 0.14, {
      ...C.horn,
      rot: [0.31, i * 1.56, 0],
    });
  part('ventValve', [2.08, 1.43, -1.06]).gem(0, -0.11, 0, 0.24, 0.48, C.moss, C.acid, C.lime);
  return finish();
}

export function buildChitinEconomyBuildings(ctx: BuildingBuilderContext) {
  return {
    yard: yard(ctx),
    power: power(ctx),
    refinery: refinery(ctx),
    silo: silo(ctx),
    extractor: extractor(ctx),
    alloysilo: alloysilo(ctx),
    geotap: geotap(ctx),
  };
}
