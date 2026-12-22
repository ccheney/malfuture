import type { BuildingBuilderContext } from '../primitives.js';
import { colony, Growth, sides, spire, turn, up } from './anatomy.js';
import { C, crust } from './palette.js';

// 07_orbital_tech_wonder. Two lobes, alternating folds and the rooted
// nerve ends give the hovering research and sensor organs their brain shape.
function brain(m: Growth, r: number) {
  for (const side of sides) {
    m.sac(side * r * 0.31, 0, 0, r * 0.57, r * 0.59, r * 0.89, C.iris, C.orchid);
    for (let i = -2; i <= 2; i++) {
      const size = (1 - i * i * 0.088) * r;
      m.sac(
        side * size * 0.38,
        0.17 * r,
        i * r * 0.31,
        size * 0.52,
        size * 0.62,
        r * 0.27,
        i % 2 ? C.orchid : C.iris,
        C.pink,
        6
      );
    }
    for (let i = -1; i <= 1; i++) {
      m.stem(
        [
          [side * r * 0.45, -r * 0.13, i * r * 0.43, r * 0.12],
          [side * r * 0.87, -r * 0.35, i * r * 0.79, r * 0.081],
          [side * r * 0.94, -r * 0.92, i * r * 0.96, 0],
        ],
        [C.gum, C.nerve]
      );
    }
  }
}

function radar(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'radar', 3, 2);
  body.stem(
    [
      [0, 0.16, 0, 1.52],
      [0, 1.13, 0, 0.79],
      [0, 2.49, 0, 0.44],
      [0, 3.39, 0, 0.87],
    ],
    [C.root, C.flesh, C.horn],
    8
  );
  for (let i = 0; i < 7; i++) {
    const a = (turn * i) / 7,
      s = Math.sin(a),
      c = Math.cos(a);
    body.stem(
      [
        [s * 2.28, 0.11, c * 1.72, 0],
        [s * 1.35, 0.44, c * 1.11, 0.31],
        [s * 0.64, 1.47, c * 0.64, 0.21],
        [s * 0.41, 2.37, c * 0.41, 0.096],
        [s * 0.86, 3.29, c * 0.86, 0.16],
      ],
      [C.horn, C.bone, C.horn, C.bone],
      5
    );
    body.hook(s * 0.58, 1.31, c * 0.58, a, 0.19, 0.95, 0.47, C.shell, C.ridge);
    body.sac(Math.sin(a + 0.45) * 0.72, 1.46, Math.cos(a + 0.45) * 0.72, 0.172, 0.49, 0.171, C.iris, C.nerve, 6);
  }
  body.cluster(-1.98, 0.76, 0.73);
  body.cluster(1.99, -0.73, 0.92, 0.11, true);
  const rotor = part('azimuthBase', [0, 3.28, 0]);
  rotor.addPrism(0, 0, 0, 8, 1.14, 0.68, 0.36, C.shell);
  rotor.rim(0, 0.17, 0, 1.15, 0.21, 0.14, C.nerve, 8);
  const bowl = part('dish', [0, 0.21, 0], 'azimuthBase');
  bowl.addPrism(0, 0.13, 0, 10, 1.59, 0.74, 0.49, { ...C.horn, capTop: false });
  bowl.addPrism(0, 0.04, 0, 10, 0.63, 0.73, 0.14, C.iris);
  const p = (a: number, r: number, y: number): [number, number, number] => [Math.sin(a) * r, y, Math.cos(a) * r];
  for (let i = 0; i < 10; i++) {
    const a = (i * turn) / 10;
    bowl.addQuad(
      p(a, 0.42, 0),
      p(a, 1.59, 0.39),
      p(a + turn / 10, 1.59, 0.39),
      p(a + turn / 10, 0.42, 0),
      i % 2 ? C.iris : C.orchid,
      [0, 1, 0]
    );
    bowl.stem(
      [
        [...p(a, 0.26, 0), 0.1],
        [...p(a, 1.39, 0.32), 0.086],
        [...p(a, 1.68, 0.48), 0.14],
        [...p(a, 1.79, 0.86), 0],
      ],
      [C.bone, C.horn, i % 2 ? C.ivory : C.pink],
      5
    );
  }
  const core = part('uplinkCore', [0, 4.31, 0]);
  brain(core, 0.86);
  for (let i = 0; i < 3; i++) {
    const a = (i * turn) / 3;
    core.stem(
      [
        [...p(a, 0.28, 0.31), 0.049],
        [...p(a + 0.54, 0.58, 0.78), 0.033],
        [...p(a + 0.28, 0.63, 1.12), 0],
      ],
      C.pink
    );
  }
  return finish();
}

function tech(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'tech', 4, 3);
  body.sac(0, 0.64, 0, 2.38, 0.78, 2.02, C.root, C.flesh);
  body.rim(0, 1.42, 0, 1.85, 0.29, 0.64, C.bone, 12, 1.85, C.horn);
  body.sac(0, 1.22, 0, 1.69, 0.45, 1.69, C.iris, C.orchid);
  for (let i = 0; i < 4; i++) {
    const a = (turn * i) / 4;
    const portal = new Growth();
    portal.sac(0, 0.79, 1.95, 0.86, 0.81, 0.39, C.iris, C.orchid);
    for (let j = 0; j < 3; j++) {
      portal.vault(1.43 + j * 0.39, 1.01 - j * 0.084, 0.46, 1.34 - j * 0.16, 0.76);
      portal.addBox(0, 0.41 - j * 0.082, 2.23 + j * 0.21, 1.1, 0.144, 0.32, C.bone);
    }
    body.merge(portal, 0, 0, 0, 0, a);
    const b = a + Math.PI / 4,
      s = Math.sin(b),
      c = Math.cos(b);
    body.stem(
      [
        [s * 3.45, 0.16, c * 3.45, 0.26],
        [2.31 * s, 0.69, c * 2.31, 0.43],
        [1.48 * s, 1.38, c * 1.48, 0.31],
        [1.67 * s, 2.72, c * 1.67, 0.144],
        [1.22 * s, 3.88, c * 1.22, 0.176],
        [s * 0.67, 4.39, c * 0.67, 0.129],
        [s * 0.31, 5.03, c * 0.31, 0],
      ],
      [C.horn, C.bone, C.ivory, C.bone, C.ivory, C.bone],
      6
    );
    body.hook(2.03 * s, 0.54, 2.03 * c, b, 0.29, 1.76, 0.58, C.shell, C.ridge);
    body.cluster(3.07 * s, 2.96 * c, 0.87, up, i % 2 === 0);
    body.stem(
      [
        [s * 1.81, 0.95, c * 1.81, 0.19],
        [s * 2.67, 0.36, c * 2.06, 0.156],
        [s * 3.36, 0.091, c * 2.25, 0],
      ],
      [C.nerve, C.root],
      5
    );
  }
  brain(part('researchCore', [0, 2.94, 0]), 1.01);
  const orbit = part('ring', [0, 2.33, 0]);
  const inner = part('innerRing', [0, 1.73, 0]);
  inner.rim(0, 0, 0, 1.19, 0.124, 0.09, C.nerve, 12);
  for (let i = 0; i < 6; i++) {
    const a = (i * turn) / 6,
      s = Math.sin(a),
      c = Math.cos(a);
    orbit.gem(s * 1.14, -0.22, c * 1.14, 0.091, 0.31, C.iris, C.orchid, C.pink);
    inner.thorn(s * 1.07, 0, c * 1.07, 0.179, -s * 0.27, 0.44, -c * 0.27, C.pink);
  }
  return finish();
}

function relay(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'relay_pylon', 1, 1);
  body.addPrism(0, 1.37, 0, 8, 0.26, 0.69, 2.54, { ...C.iris, capBottom: false });
  for (let i = 0; i < 5; i++) {
    const a = (i * turn) / 5;
    body.scale(Math.sin(a) * 0.48, up, Math.cos(a) * 0.48, a, 0.3, 0.61, 0.41);
    const spiral: [number, number, number, number][] = [];
    for (let j = 0; j <= 8; j++) {
      const b = a + 0.53 * j,
        r = 0.7 - 0.051 * j;
      spiral.push([r * Math.sin(b), 0.28 + j * 0.295, r * Math.cos(b), 0.13 - 0.007 * j]);
    }
    body.stem(spiral, i % 2 ? C.bone : C.horn);
    body.hook(Math.sin(a) * 0.26, 2.32, Math.cos(a) * 0.26, a, 0.118, 1.07, 0.11, C.shell, C.ridge);
  }
  part('tetherCore', [0, 1.47, 0]).sac(0, 0, 0, 0.495, 1.09, 0.495, C.nerve, C.orchid, 6);
  part('emitterTip', [0, 2.48, 0]).gem(0, 0, 0, 0.32, 1.31, C.lime, C.orchid, C.pink);
  const ring = part('ring', [0, 2.67, 0]);
  for (let i = 0; i < 5; i++)
    ring.thorn(Math.sin((i * turn) / 5) * 0.6, 0, Math.cos((i * turn) / 5) * 0.6, 0.077, 0, 0.16, 0, C.lime);
  return finish();
}

function wonder(ctx: BuildingBuilderContext) {
  const { body, part, finish } = colony(ctx, 'wonder', 5, 5);
  body.addPrism(0, 1.34, 0, 10, 2.24, 3.18, 2.33, { ...C.root, capBottom: false });
  for (let i = 0; i < 8; i++) {
    const a = (turn * (i + 0.5)) / 8,
      s = Math.sin(a),
      c = Math.cos(a);
    const socket = new Growth();
    socket.sac(0, 0.94, 0, 0.61, 0.74, 0.37, C.throat, C.flesh, 6);
    for (const d of sides) {
      socket.stem(
        [
          [d * 0.92, 0.18, 0.4, 0.17],
          [d * 0.49, 0.76, 0.23, 0.157],
          [d * 0.36, 1.29, 0.05, 0.136],
          [0, 1.58, -0.16, 0.093],
        ],
        [C.horn, C.root, C.gum],
        5
      );
      socket.thorn(d * 0.31, 1.21, 0.23, 0.115, -d * 0.09, -0.41, 0.14, C.bone);
    }
    body.merge(socket, 2.93 * s, 0, 2.93 * c, 0, a);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i * turn) / 8,
      b = a + Math.PI / 8;
    body.leg(a, 1.96, i % 2 ? 4.74 : 4.19, up, i % 2 ? 2.63 : 1.94, i % 2 ? 0.97 : 0.84, 4);
    body.sac(2.52 * Math.sin(b), 1.91, 2.52 * Math.cos(b), 0.56, 0.68, 0.56, C.iris, C.orchid);
    body.hook(2.97 * Math.sin(b), 0.49, 2.97 * Math.cos(b), b, 0.24, 1.02, 0.59, C.horn, C.bone);
  }
  const bud = part('onlyTier1');
  bud.bud(0, 2.37, 0, 1.65, 1.28, 1.65);
  bud.rim(0, 2.61, 0, 2.24, 0.26, 0.33, C.plate, 10);
  const heart = part('tier2');
  spire(heart, 2.13, 2.42, 2.56, 8);
  heart.sac(0, 4.52, 0, 1.22, 1.14, 1.22, C.iris, C.orchid, 10);
  const cap = part('tier3');
  spire(cap, 4.27, 1.7, 2.28);
  for (let i = 0; i < 6; i++) {
    const a = (turn * i) / 6,
      s = Math.sin(a),
      c = Math.cos(a);
    cap.hook(0.86 * s, 6.19, 0.86 * c, a, 0.26, i % 2 ? 2.41 : 1.84, 0.15, C.shell, C.ridge);
    cap.gem(s * 0.68, 6.07, c * 0.68, 0.33, 1.19, C.moss, C.acid, C.lime);
  }
  const halo = part('crownRing', [0, 7.67, 0], null, { minTier: 3 });
  halo.rim(0, 0, 0, 2.12, 0.137, 0.13, C.pink, 20);
  for (let i = 0; i < 9; i++) {
    const a = (i * turn) / 9;
    halo.gem(Math.sin(a) * 2.06, -0.14, Math.cos(a) * 2.06, 0.098, 0.29, C.iris, C.orchid, C.pink);
  }
  const core = part('apexCore', [0, 6.21, 0], null, { minTier: 3 });
  core.gem(0, 0, 0, 0.99, 2.75, C.lime, C.orchid, C.pink);
  return finish();
}

// 08_walls_and_defenses. The four short sleeve pieces match the connection
// mask and meet the next tile exactly, whether the line turns or continues.
function wallSection(ctx: BuildingBuilderContext, id: 'wall' | 'wallgate' | 'wallturret') {
  const { body, part, finish } = colony(ctx, id, 1, 1);
  const low = part('onlyTier1'),
    mid = part('tier2'),
    high = part('tier3');
  for (const [i, name] of ['connS', 'connE', 'connN', 'connW'].entries()) {
    const link = new Growth();
    const h = id === 'wallgate' && i % 2 === 0 ? 0.12 : 0.92;
    // The sill stays at grade even under the parting mandibles.
    link.addBox(0, 0.093, 0.641, 0.72, 0.178, 0.714, C.earth);
    if (h > 0.5) {
      // Two plates overlap along the run, so a line of walls reads as one armoured back.
      link.addBox(0, 0.5, 0.71, 0.5, 0.7, 0.58, C.gap);
      for (const z of [0.56, 0.86])
        link.band(0.16, z, 0.38, 0.92, 0.28, C.violet, C.lilac, C.gap, {
          arc: 1.6,
          n: 6,
          roll: 0.05,
          root: C.plum,
          flank: C.plum,
        });
      for (const d of sides)
        link.stem(
          [
            [d * 0.36, 0.42, 0.71, 0.09],
            [d * 0.54, 0.5, 0.71, 0.08],
            [d * 0.56, 0.86, 0.71, 0],
          ],
          [C.bone, C.ivory],
          5
        );
    } else link.addBox(0, 0.19, 0.781, 0.62, h, 0.438, C.root);
    part(name).merge(link, 0, 0, 0, 0, (i * turn) / 4);
  }
  if (id === 'wall') {
    // A stack of armoured domes. Tusks rise on the diagonals, clear of the four runs.
    const claw = (m: Growth, y: number, r: number, h: number, size: number, turned = 0) => {
      for (let i = 0; i < 4; i++) {
        const a = ((i + 0.5) * turn) / 4 + turned,
          s = Math.sin(a),
          c = Math.cos(a);
        m.stem(
          [
            [s * r * 0.82, y, c * r * 0.82, size],
            [s * r * 1.08, y + h * 0.42, c * r * 1.08, size * 0.82],
            [s * r * 0.8, y + h, c * r * 0.8, 0],
          ],
          [C.bone, C.ivory],
          6
        );
      }
    };
    body.stem(
      [
        [0, 0.08, 0, 0.9],
        [0, 0.5, 0, 0.7],
        [0, 0.95, 0, 0.62],
      ],
      [C.root, C.gap],
      8
    );
    claw(body, 0.2, 0.92, 1.24, 0.17);
    low.dome(0, 0.72, 0, 0.76, 0.6, 0.76, crust, C.lilac, { n: 12, lip: 0.09 });
    low.sac(0, 1.28, 0, 0.24, 0.2, 0.24, C.gold, C.sun, 6);
    mid.stem(
      [
        [0, 0.8, 0, 0.6],
        [0, 1.5, 0, 0.5],
      ],
      C.gap,
      8
    );
    mid.dome(0, 0.82, 0, 0.82, 0.5, 0.82, crust, C.lilac, { n: 12, lip: 0.09 });
    mid.dome(0, 1.42, 0, 0.7, 0.55, 0.7, crust, C.lilac, { n: 12, lip: 0.09 });
    high.stem(
      [
        [0, 1.6, 0, 0.46],
        [0, 2.2, 0, 0.4],
      ],
      C.gap,
      8
    );
    high.dome(0, 2.06, 0, 0.64, 0.5, 0.64, crust, C.lilac, { n: 12, lip: 0.09 });
    claw(high, 2.12, 0.6, 0.95, 0.13);
    high.sac(0, 2.6, 0, 0.23, 0.3, 0.23, C.gold, C.sun, 6);
    for (let i = 0; i < 4; i++) {
      const a = (i * turn) / 4;
      mid.sac(Math.sin(a) * 0.52, 1.28, Math.cos(a) * 0.52, 0.17, 0.2, 0.17, C.gold, C.sun, 6);
    }
  } else if (id === 'wallgate') {
    for (const s of sides) {
      body.stem(
        [
          [s * 0.705, 0.12, 0, 0.2],
          [s * 0.68, 0.89, 0, 0.16],
          [s * 0.699, 1.73, 0, 0.21],
        ],
        C.bone,
        6
      );
      for (const d of sides)
        body.stem(
          [
            [s * 0.71, 1.11, 0, 0.15],
            [s * 0.73, 0.42, d * 0.36, 0.12],
            [s * 0.78, 0.11, d * 0.74, 0],
          ],
          [C.horn, C.bone]
        );
      low.hook(s * 0.71, 1.63, 0, (-s * Math.PI) / 2, 0.16, 0.45, 0.15, C.shell, C.ridge);
      mid.scale(s * 0.698, 1.29, -0.12, 0, 0.211, 0.78, 0.38);
      mid.hook(s * 0.72, 1.68, 0, (-s * Math.PI) / 2, 0.16, 0.79, 0.19);
      high.hook(s * 0.7, 1.61, 0, (-s * Math.PI) / 2, 0.16, 1.13, 0.38);
      high.sac(s * 0.73, 1.92, 0.23, 0.122, 0.24, 0.14, C.gold, C.sun, 5);
      const jaw = part(s < 0 ? 'gateDoorL' : 'gateDoorR', [s * 0.34, 0.98, 0]);
      jaw.stem(
        [
          [-s * 0.22, -0.77, 0, 0.135],
          [s * 0.16, -0.38, 0, 0.25],
          [s * 0.16, 0.31, 0, 0.23],
          [-s * 0.21, 0.8, 0, 0.146],
        ],
        C.gum,
        6
      );
      for (let i = -2; i <= 2; i++) {
        jaw.thorn(
          s * (0.11 - i * i * 0.049),
          0.29 * i + s * 0.063,
          0.1,
          0.115,
          -s * (0.405 - i * i * 0.042),
          -i * 0.127,
          0.04
        );
      }
    }
  } else {
    body.stem(
      [
        [0, 0.08, 0, 0.92],
        [0, 0.5, 0, 0.7],
        [0, 1.1, 0, 0.62],
      ],
      [C.root, C.gap],
      8
    );
    body.dome(0, 0.62, 0, 0.8, 0.5, 0.8, crust, C.lilac, { n: 12, lip: 0.09 });
    for (let i = 0; i < 4; i++) {
      const a = ((i + 0.5) * turn) / 4,
        s = Math.sin(a),
        c = Math.cos(a);
      body.stem(
        [
          [s * 0.72, 0.2, c * 0.72, 0.17],
          [s * 0.98, 0.66, c * 0.98, 0.14],
          [s * 0.84, 1.26, c * 0.84, 0],
        ],
        [C.bone, C.ivory],
        6
      );
      high.hook(s * 0.6, 1.1, c * 0.6, a, 0.13, 0.72, 0.16);
    }
    low.rim(0, 1.21, 0, 0.6, 0.2, 0.2, C.gum, 10);
    mid.dome(0, 0.94, 0, 0.72, 0.34, 0.72, crust, C.lilac, { n: 12, lip: 0.08 });
    const head = part('turret', [0, 1.08, 0]);
    head.stem(
      [
        [0, 0, 0, 0.36],
        [0, 0.28, -0.09, 0.22],
        [0, 0.59, 0.02, 0.23],
      ],
      [C.horn, C.bone],
      6
    );
    head.sac(0, 0.64, -0.04, 0.38, 0.37, 0.51, C.flesh, C.plate);
    for (let i = 0; i < 3; i++) head.vault(i * 0.21 - 0.34, 0.38, 0.65, 0.32, 0.39);
    const snout = part('barrel', [0, 0.64, 0.23], 'turret');
    snout.sac(0, 0, 0.26, 0.21, 0.124, 0.34, C.gold, C.sun, 5);
    for (const d of sides)
      snout.stem(
        [
          [0, d * 0.08, 0, 0.19],
          [0, d * 0.129, 0.33, 0.108],
          [0, d * 0.09, 0.65, 0],
        ],
        [C.root, C.horn],
        5
      );
  }
  return finish();
}

export function buildChitinTechAndWallBuildings(ctx: BuildingBuilderContext) {
  return {
    radar: radar(ctx),
    tech: tech(ctx),
    relay_pylon: relay(ctx),
    wonder: wonder(ctx),
    wall: wallSection(ctx, 'wall'),
    wallturret: wallSection(ctx, 'wallturret'),
    wallgate: wallSection(ctx, 'wallgate'),
  };
}
