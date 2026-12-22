/** Hover armor. Each optical array has its own readable silhouette even at rest. */
import { blade, gem, plate, symmetric } from '../../buildings/glassbone/forms.js';
import { frame, halo, jet, makeMesh, mirror, shell, sides, type Kit } from './facets.js';

export function wraith(kit: Kit) {
  const { body, p, part, pair, finish } = frame(kit, 'tank', 0.8);
  shell(
    body,
    p,
    [
      [-0.76, 0.32, 0.6, 0.26],
      [-0.2, 0.36, 0.9, 0.38],
      [0.36, 0.34, 0.74, 0.32],
      [0.78, 0.28, 0.26, 0.14],
    ],
    p.slate,
    p.carbon
  );
  // A scythe pontoon on each flank hooks in ahead of the nose. The pale bevel draws its outline.
  const pontoon = makeMesh();
  plate(
    pontoon,
    [
      [0.3, 1.1],
      [0.62, 0.86],
      [0.86, 0.42],
      [0.94, -0.12],
      [0.88, -0.6],
      [0.68, -0.86],
      [0.42, -0.8],
      [0.38, -0.2],
      [0.5, 0.3],
      [0.48, 0.66],
    ],
    0.16,
    0.36,
    { top: p.team, rim: p.white, side: p.slate, under: p.ink },
    0.085,
    0.1,
    0.1
  );
  pontoon.addPrism(0.66, 0.35, -0.84, 8, 0.17, 0.2, 0.16, { ...p.slate, axis: 'z', aspectZ: 0.66 });
  pontoon.addPrism(0.66, 0.35, -0.925, 8, 0.14, 0.14, 0.02, { ...p.cyan, axis: 'z', aspectZ: 0.62, capTop: false });
  gem(pontoon, p.cyanGlass, [0.655, 0.45, 0.62], [0.72, 0.56, 0.2], 0.06, { sides: 5 });
  mirror(body, pontoon);
  body.addPrism(0, 0.565, -0.136, 10, 0.4, 0.46, 0.1, p.gold);

  // Bone cowls over the drives lift to spill heat.
  const vent = pair('vent', [0.408, 0.481, -0.334]);
  plate(
    vent,
    [
      [0.1, 0.3],
      [0.32, 0.24],
      [0.42, -0.12],
      [0.36, -0.42],
      [0.18, -0.5],
      [0.02, -0.4],
    ],
    0,
    0.13,
    { top: p.white, side: p.steel, under: p.ink },
    0.05,
    0.04
  );
  for (let j = 0; j < 3; j++) vent.addBox(0.21, 0.13, -0.3 + 0.12 * j, 0.24 - j * 0.02, 0.022, 0.05, p.ink);

  const turret = part('turret', [0, 0.59, -0.136]);
  plate(
    turret,
    symmetric([
      [0, 0.44],
      [0.22, 0.36],
      [0.46, 0.02],
      [0.48, -0.26],
      [0.26, -0.62],
      [0, -0.7],
    ]),
    0,
    0.27,
    { top: p.white, side: p.slate, under: p.ink },
    0.13,
    0.12,
    0.13
  );
  plate(
    turret,
    symmetric([
      [0, 0.16],
      [0.13, 0.06],
      [0.23, -0.28],
      [0.13, -0.56],
      [0, -0.62],
    ]),
    0.25,
    0.13,
    { top: p.team, rim: p.team, side: p.carbon },
    0.05,
    0
  );
  turret.addBox(0, 0.36, -0.06, 0.14, 0.05, 0.05, p.cyan);
  for (const s of sides) turret.addBox(s * 0.34, 0.24, -0.2, 0.05, 0.07, 0.24, p.gold);
  // The gun is one long violet crystal held between two bone claws.
  const barrel = part('barrel', [0, 0.147, 0.32], 'turret');
  gem(barrel, p.violetGlass, [0, 0, -0.1], [0, 0, 1.2], 0.155, { belly: 0.12, shoulder: 0.74, neck: 0.72, base: 0.8 });
  barrel.addPrism(0, 0, 0.06, 8, 0.2, 0.22, 0.2, { ...p.gold, axis: 'z' });
  const claw = makeMesh();
  blade(
    claw,
    [
      [0.16, 0.02, -0.12, 0.2, 0.2],
      [0.27, 0.03, 0.2, 0.2, 0.17],
      [0.24, 0.02, 0.52, 0.15, 0.13],
      [0.12, 0, 0.86, 0, 0.02],
    ],
    p.white,
    p.white,
    { face: [0, 1, 0], back: p.slate, steps: 2 }
  );
  mirror(barrel, claw);
  return finish();
}

export function helio(kit: Kit) {
  const { body, p, part, pair, finish } = frame(kit, 'flamer', 0.76);
  shell(
    body,
    p,
    [
      [-0.66, 0.31, 0.46, 0.25],
      [-0.16, 0.33, 0.9, 0.38],
      [0.52, 0.31, 0.6, 0.24],
    ],
    p.slate,
    p.carbon
  );
  const shoulder = makeMesh();
  plate(
    shoulder,
    [
      [0.3, 0.8],
      [0.58, 0.56],
      [0.76, 0.1],
      [0.72, -0.4],
      [0.5, -0.62],
      [0.32, -0.46],
      [0.32, 0.24],
    ],
    0.15,
    0.36,
    { top: p.team, rim: p.white, side: p.slate, under: p.ink },
    0.08,
    0.09
  );
  jet(shoulder, p, [0.4, 0.33, -0.72], 0.26, 0.26, 0.3);
  mirror(body, shoulder);
  const vent = pair('vent', [0.383, 0.421, -0.179]);
  // Radiator feathers fan out behind the lens when it discharges.
  for (let i = 0; i < 3; i++) {
    blade(
      vent,
      [
        [0.05 + i * 0.05, 0.02, 0.06 - i * 0.14, 0.2, 0.06],
        [0.2 + i * 0.04, 0.24 - i * 0.03, -0.1 - i * 0.16, 0.16, 0.05],
        [0.44 - i * 0.02, 0.44 - i * 0.07, -0.42 - i * 0.14, 0, 0.01],
      ],
      p.gold,
      p.gold,
      { face: [-0.6, 0.8, 0], back: p.carbon, steps: 2 }
    );
  }
  body.addPrism(0, 0.501, 0.047, 10, 0.33, 0.36, 0.126, p.gold);
  const turret = part('turret', [0, 0.518, 0.047]);
  plate(
    turret,
    symmetric([
      [0, 0.26],
      [0.22, 0.18],
      [0.34, -0.1],
      [0.18, -0.46],
      [0, -0.52],
    ]),
    0,
    0.25,
    { top: p.white, side: p.slate, under: p.ink },
    0.1,
    0.08
  );
  gem(turret, p.amberGlass, [0, 0.2, -0.17], [0, 0.44, -0.24], 0.13, { base: 0.9, belly: 0.3, shoulder: 0.45 });
  const barrel = part('barrel', [0, 0.101, 0.121], 'turret');
  // A burning sunflower: gold throat, white-hot focus and bone petals round the rim.
  barrel.addPrism(0, 0, 0.169, 10, 0.24, 0.15, 0.326, { ...p.slate, axis: 'z' });
  barrel.addPrism(0, 0, 0.36, 10, 0.27, 0.24, 0.08, { ...p.gold, axis: 'z' });
  gem(barrel, p.amberGlass, [0, 0, 0.36], [0, 0, 0.82], 0.17, { belly: 0.3, shoulder: 0.5, base: 0.9 });
  const iris = part('coil', [0, 0.101, 0.469], 'turret');
  halo(iris, [0, 0, 0], 0.34, 0.1, 0.1, 12, p.gold, p.amber, p.gold, 'z');
  const petal = makeMesh();
  blade(
    petal,
    [
      [0, 0.27, -0.1, 0.18, 0.07],
      [0, 0.42, 0.06, 0.22, 0.08],
      [0, 0.44, 0.26, 0.13, 0.05],
      [0, 0.34, 0.42, 0, 0.01],
    ],
    p.white,
    p.white,
    { across: [-1, 0, 0], back: p.amber, steps: 1, flat: 0.3 }
  );
  for (let i = 0; i < 6; i++) iris.merge(petal, 0, 0, 0, 0, 0, (Math.PI * i) / 3);
  return finish();
}

export function spectre(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'railgun', 0.88);
  shell(
    body,
    p,
    [
      [-0.9, 0.34, 0.4, 0.3],
      [-0.36, 0.38, 0.72, 0.42],
      [0.1, 0.36, 0.72, 0.4],
      [0.8, 0.27, 0.24, 0.2],
    ],
    p.slate,
    p.carbon
  );
  const side = makeMesh();
  // Slim outriggers run ahead of the hull. A light gap separates them from it.
  plate(
    side,
    [
      [0.7, 1.16],
      [0.78, 0.7],
      [0.72, 0.2],
      [0.94, -0.42],
      [0.9, -0.84],
      [0.6, -0.98],
      [0.4, -0.7],
      [0.4, 0.05],
      [0.58, 0.44],
    ],
    0.2,
    0.27,
    { top: p.team, rim: p.white, side: p.slate, under: p.ink },
    0.065,
    0.07
  );
  jet(side, p, [0.68, 0.36, -1.02], 0.28, 0.28, 0.3);
  mirror(body, side);
  const fin = pair('fin', [0.602, 0.472, -0.554]);
  blade(
    fin,
    [
      [0, -0.06, 0.12, 0.44, 0.13],
      [0.08, 0.16, -0.1, 0.38, 0.1],
      [0.26, 0.42, -0.5, 0, 0.02],
    ],
    p.white,
    p.white,
    { face: [1, 0.2, 0], back: p.steel, steps: 2 }
  );
  body.addPrism(0, 0.573, -0.104, 10, 0.38, 0.42, 0.195, p.slate);
  body.addPrism(0, 0.66, -0.104, 10, 0.33, 0.36, 0.06, p.gold);
  const turret = part('turret', [0, 0.683, -0.104]);
  plate(
    turret,
    symmetric([
      [0, 0.34],
      [0.3, 0.26],
      [0.42, -0.18],
      [0.32, -0.62],
      [0.14, -0.9],
      [0, -0.92],
    ]),
    0,
    0.3,
    { top: p.white, side: p.slate, under: p.ink },
    0.12,
    0.1
  );
  gem(turret, p.cyanGlass, [0, 0.3, -0.72], [0, 0.32, -0.02], 0.15, { squash: 0.8, belly: 0.3, spin: Math.PI / 6 });
  const rear = makeMesh();
  blade(
    rear,
    [
      [0.26, 0.24, 0.04, 0.12, 0.1],
      [0.31, 0.34, -0.42, 0.17, 0.12],
      [0.27, 0.42, -0.98, 0, 0.02],
    ],
    p.team,
    p.team,
    { face: [0, 1, 0], back: p.carbon, steps: 2 }
  );
  mirror(turret, rear);
  const barrel = part('barrel', [0, 0.164, 0.193], 'turret');
  // A tuning fork. Violet current runs the whole length of both tines.
  const tine = makeMesh();
  blade(
    tine,
    [
      [0.17, 0, -0.08, 0.2, 0.24],
      [0.22, 0, 0.3, 0.21, 0.24],
      [0.2, 0, 1.0, 0.18, 0.2],
      [0.17, 0, 1.52, 0.14, 0.15],
      [0.16, 0, 1.84, 0, 0.03],
    ],
    p.white,
    p.white,
    { face: [0, 1, 0], back: p.slate, steps: 1, flat: 0.5 }
  );
  shell(
    tine,
    p,
    [
      [0.02, 0.01, 0.08, 0.12, 0.1],
      [1.0, 0.01, 0.07, 0.1, 0.095],
      [1.62, 0.005, 0.03, 0.04, 0.11],
    ],
    p.violetGlass.mid,
    p.violet,
    undefined,
    p.violetGlass.deep
  );
  for (const z of [0.44, 1.2]) tine.addBeveledBox(0.21 - z * 0.012, 0, z, 0.25, 0.29, 0.11, 0.03, p.gold);
  mirror(barrel, tine);
  gem(barrel, p.violetGlass, [0, 0, -0.08], [0, 0, 0.5], 0.12, { base: 0.9 });
  const ring = part('ring', [0, 0.28, 0.38], 'turret');
  halo(ring, [0, 0, 0], 0.4, 0.05, 0.05, 16, p.cyan, p.ice, p.blue);
  for (const s of sides) ring.addPrism(s * 0.375, 0, 0, 4, 0.054, 0.07, 0.1, { ...p.gold, angleOffset: 0 });
  return finish();
}
