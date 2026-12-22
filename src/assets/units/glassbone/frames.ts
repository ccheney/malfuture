/** Light frames. Small numbers of large, differently shaped planes survive the RTS camera. */
import { blade, gem, plate, symmetric } from '../../buildings/glassbone/forms.js';
import { frame, halo, makeMesh, mirror, optic, plume, shell, sides, spar, type Kit } from './facets.js';

export function shard(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'droid', 0.35);
  // A floating kite of blue armour over a dark keel, with two bone sickles reaching forward.
  plate(
    body,
    symmetric([
      [0, 0.4],
      [0.17, 0.26],
      [0.31, -0.06],
      [0.2, -0.36],
      [0, -0.52],
    ]),
    0.3,
    0.17,
    { top: p.team, rim: p.team, side: p.carbon },
    0.09,
    0.12
  );
  body.addPrism(0, 0.27, -0.06, 6, 0.17, 0.07, 0.14, { ...p.cyan, aspectZ: 1.5, capTop: false });
  blade(
    body,
    [
      [0, 0.5, 0.14, 0.05, 0.04],
      [0, 0.55, -0.2, 0.15, 0.1],
      [0, 0.68, -0.56, 0, 0.02],
    ],
    p.white,
    p.white,
    { face: [0, 1, 0], steps: 2, back: p.steel }
  );
  const sickle = pair('fin', [0.21, 0.34, -0.11]);
  blade(
    sickle,
    [
      [-0.04, 0.06, -0.12, 0.16, 0.12],
      [0.2, 0.08, -0.02, 0.22, 0.13],
      [0.31, 0.05, 0.26, 0.17, 0.1],
      [0.22, 0, 0.52, 0.09, 0.06],
      [0.02, -0.04, 0.72, 0, 0.01],
    ],
    p.white,
    p.white,
    { face: [0, 1, 0], back: p.slate, flat: 0, steps: 2 }
  );
  plume(part('exhaust', [0, 0.32, -0.43]), p, 0, 0.17, 0.2);
  const turret = part('turret', [0, 0.46, 0.084]);
  plate(
    turret,
    symmetric([
      [0, 0.22],
      [0.13, 0.12],
      [0.17, -0.08],
      [0, -0.2],
    ]),
    0,
    0.17,
    { top: p.white, side: p.slate },
    0.06,
    0.04
  );
  turret.addBox(0, 0.125, 0.15, 0.13, 0.03, 0.06, p.cyan);
  const barrel = part('barrel', [0, 0.045, 0.124], 'turret');
  gem(barrel, p.pearlGlass, [0, 0, -0.04], [0, -0.01, 0.62], 0.08, { sides: 5, belly: 0.15 });
  barrel.addPrism(0, 0, 0.06, 6, 0.09, 0.1, 0.08, { ...p.gold, axis: 'z' });
  return finish();
}

export function tripod(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'rocket', 0.38);
  body.addPrism(0, 0.494, 0, 6, 0.2, 0.25, 0.149, p.slate);
  body.addPrism(0, 0.571, 0, 6, 0.16, 0.164, 0.078, p.cyan);
  // The rear leg is the trailing point of a triangular chassis.
  const leg = makeMesh();
  spar(
    leg,
    p,
    [
      [-0.46, 0.225, 0.11, 0.13],
      [-0.263, 0.22, 0.15, 0.17],
      [-0.13, 0.2, 0.19, 0.2],
    ],
    p.white,
    p.white
  );
  spar(
    leg,
    p,
    [
      [-0.17, 0.19, 0.16, 0.17],
      [0.03, 0, 0.13, 0.13],
    ],
    p.team,
    p.steel
  );
  leg.addPrism(0, -0.13, 0.225, 6, 0.1, 0.1, 0.23, { ...p.gold, axis: 'x' });
  plate(
    leg,
    symmetric([
      [0, 0.4],
      [0.12, 0.24],
      [0.1, 0.11],
      [0, 0.08],
    ]),
    -0.488,
    0.08,
    { top: p.white, side: p.slate },
    0.03,
    0
  );
  pair('leg', [0.141, 0.488, 0.078]).merge(leg, 0, 0, 0, 0, 0.823);
  part('legRearL', [0, 0.488, -0.143]).merge(leg, 0, 0, 0, 0, Math.PI);

  const turret = part('turret', [0, 0.594, 0]);
  shell(
    turret,
    p,
    [
      [-0.27, 0.14, 0.1, 0.16],
      [-0.06, 0.17, 0.34, 0.34],
      [0.23, 0.13, 0.23, 0.2],
    ],
    p.white,
    p.white,
    undefined,
    p.carbon
  );
  optic(turret, p, [0, 0.14, 0.228], 0.101);
  // Two overgrown quivers. The crystal darts stand proud of their blue covers.
  const rack = makeMesh();
  plate(
    rack,
    [
      [-0.19, 0.24],
      [0.19, 0.24],
      [0.22, -0.06],
      [0.12, -0.4],
      [-0.12, -0.4],
      [-0.22, -0.06],
    ],
    -0.14,
    0.36,
    { top: p.team, rim: p.white, side: p.steel, under: p.ink },
    0.05,
    0.03
  );
  rack.addBox(0, 0.01, 0.238, 0.3, 0.23, 0.016, p.ink);
  for (const x of [-0.09, 0.09])
    gem(rack, p.pearlGlass, [x, 0.02, 0.12], [x, 0.02, 0.64], 0.115, { sides: 6, shoulder: 0.5 });
  const barrel = part('barrel', [0, 0.163, 0], 'turret');
  for (const s of sides) barrel.merge(rack, 0.34 * s, 0.05, 0, -0.32);
  barrel.addPrism(0, 0, -0.02, 8, 0.085, 0.085, 0.36, { ...p.gold, axis: 'x' });
  return finish();
}

export function gyro(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'engineer', 0.38);
  // A living crystal floats inside a blue collar while a pale gimbal rolls round it.
  halo(body, [0, 0.6, 0], 0.33, 0.12, 0.15, 10, p.team, p.cyan, p.slate);
  const brow = makeMesh();
  blade(
    brow,
    [
      [0.02, 0.63, 0.4, 0.15, 0.13],
      [0.22, 0.65, 0.28, 0.16, 0.13],
      [0.36, 0.67, 0.02, 0.15, 0.12],
      [0.3, 0.72, -0.34, 0, 0.02],
    ],
    p.white,
    p.white,
    { face: [0, 1, 0], back: p.steel, steps: 1 }
  );
  mirror(body, brow);
  optic(body, p, [0, 0.61, 0.4], 0.12, p.ice, p.gold);
  body.addPrism(0, 0.44, 0, 6, 0.2, 0.08, 0.2, { ...p.slate, capTop: false });
  const gyro = part('coil', [0, 0.634, 0]);
  halo(gyro, [0, 0, -0.04], 0.47, 0.075, 0.1, 14, p.white, p.gold, p.steel, 'z');
  for (const sign of sides)
    gem(gyro, p.cyanGlass, [sign * 0.36, 0, -0.04], [sign * 0.6, 0, -0.04], 0.085, { sides: 4, base: 0.8 });
  const ring = part('ring', [0, 0.634, 0]);
  halo(ring, [0, 0, 0], 0.24, 0.035, 0.05, 10, p.gold, p.gold, p.gold, 'x');
  const core = part('core', [0, 0.634, 0]);
  gem(core, p.cyanGlass, [0, -0.2, 0], [0, 0.32, 0], 0.17, { base: 0, belly: 0.4, shoulder: 0.58 });
  const tool = pair('tool', [0.188, 0.633, 0.074]);
  blade(
    tool,
    [
      [0.1, -0.12, -0.04, 0.16, 0.14],
      [0.24, -0.13, 0.16, 0.18, 0.13],
      [0.17, -0.15, 0.4, 0.12, 0.09],
      [-0.03, -0.18, 0.55, 0, 0.02],
    ],
    p.white,
    p.white,
    { face: [0, 1, 0], back: p.slate, steps: 2 }
  );
  tool.addPrism(0.15, -0.12, 0, 6, 0.1, 0.1, 0.18, { ...p.gold, axis: 'z' });
  return finish();
}

export function cauterizer(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'purge', 0.4);
  body.addPrism(0, 0.281, 0, 6, 0.36, 0.24, 0.17, p.carbon);
  plate(
    body,
    symmetric([
      [0, 0.44],
      [0.36, 0.24],
      [0.38, -0.2],
      [0.16, -0.46],
      [0, -0.48],
    ]),
    0.34,
    0.15,
    { top: p.team, rim: p.white, side: p.slate },
    0.08,
    0.04
  );
  // Six high knees. Each middle leg travels with the opposing pair.
  function limb(yaw: number, length: number) {
    const limb = makeMesh();
    blade(
      limb,
      [
        [0, 0, 0.04, 0.17, 0.14],
        [0, 0.12, length - 0.13, 0.2, 0.14],
        [0, 0.02, length + 0.03, 0.17, 0.13],
        [0, -0.323, length + 0.08, 0.03, 0.05],
      ],
      p.white,
      p.white,
      { across: [-1, 0, 0], back: p.slate, steps: 1 }
    );
    limb.addPrism(0, 0.03, length - 0.02, 6, 0.09, 0.09, 0.2, { ...p.gold, axis: 'x' });
    const swivel = makeMesh();
    return swivel.merge(limb, 0, 0, 0, 0, yaw);
  }
  const front = pair('leg', [0.145, 0.323, 0.144]);
  front.merge(limb(0.63, 0.352));
  const rear = pair('legRear', [0.145, 0.323, -0.144]);
  rear.merge(limb(Math.PI - 0.63, 0.366));
  rear.merge(limb(Math.PI * 0.5, 0.42), 0, 0, 0.144);
  // The furnace is a burning crystal in a bone crown.
  const turret = part('turret', [0, 0.46, -0.022]);
  turret.addPrism(0, 0.063, 0, 8, 0.22, 0.27, 0.139, p.slate);
  halo(turret, [0, 0.15, 0], 0.24, 0.08, 0.08, 8, p.gold, p.amber, p.gold);
  const claw = makeMesh();
  blade(
    claw,
    [
      [0.21, 0.09, 0, 0.13, 0.1],
      [0.27, 0.23, 0, 0.12, 0.08],
      [0.17, 0.42, 0, 0, 0.02],
    ],
    p.white,
    p.white,
    { across: [0, 0, -1], back: p.amber, steps: 1 }
  );
  for (const a of [0.4, 1.57, 2.74, 3.8, 5.62]) turret.merge(claw, 0, 0, 0, 0, a);
  const core = part('core', [0, 0.164, 0], 'turret');
  gem(core, p.amberGlass, [0, -0.04, 0], [0, 0.34, 0], 0.13, { base: 0.9, belly: 0.3, shoulder: 0.55 });
  const barrel = part('barrel', [0, 0.063, 0.144], 'turret');
  // A wide hot slot held between two mandibles.
  shell(
    barrel,
    p,
    [
      [-0.04, 0, 0.26, 0.15],
      [0.2, -0.04, 0.24, 0.17],
      [0.44, -0.1, 0.44, 0.12],
    ],
    p.team,
    p.team,
    undefined,
    p.carbon
  );
  barrel.addBeveledBox(0, -0.1, 0.45, 0.42, 0.09, 0.1, 0.03, p.amber);
  const horn = makeMesh();
  blade(
    horn,
    [
      [0.1, -0.03, 0.1, 0.16, 0.14],
      [0.3, -0.06, 0.26, 0.19, 0.14],
      [0.3, -0.1, 0.52, 0.14, 0.1],
      [0.14, -0.16, 0.72, 0, 0.02],
    ],
    p.white,
    p.white,
    { face: [0, 1, 0], back: p.slate, steps: 2 }
  );
  mirror(barrel, horn);
  return finish();
}
