/** Light frames. Small numbers of large, differently shaped planes survive the RTS camera. */
import { frame, halo, makeMesh, mirror, optic, plume, shell, sides, spar, type Kit } from './facets.js';

export function shard(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'droid', 0.35);
  shell(
    body,
    p,
    [
      [-0.43, 0.32, 0.23, 0.19],
      [-0.1, 0.33, 0.62, 0.29],
      [0.23, 0.34, 0.35, 0.21],
      [0.53, 0.33, 0.045, 0.09],
    ],
    p.carbon,
    p.team,
    p.ice
  );
  shell(
    body,
    p,
    [
      [-0.49, 0.4, 0.08, 0.11],
      [-0.19, 0.46, 0.21, 0.13],
      [0.09, 0.47, 0.07, 0.08],
    ],
    p.white,
    p.steel
  );
  const wing = pair('fin', [0.21, 0.34, -0.11]);
  // The inner fold is a knife edge. The outer one curls forward like a sickle.
  shell(
    wing,
    p,
    [
      [-0.26, 0.05, 0.065, 0.09, 0.055],
      [-0.02, 0.018, 0.29, 0.14, 0.083],
      [0.19, 0.014, 0.16, 0.105, 0.167],
      [0.57, -0.026, 0.024, 0.038, 0.14],
    ],
    p.white,
    p.carbon,
    p.cyan
  );
  shell(
    wing,
    p,
    [
      [-0.18, 0.085, 0.076, 0.08, 0.054],
      [0.065, 0.081, 0.174, 0.09, 0.135],
      [0.307, 0.036, 0.036, 0.048, 0.16],
    ],
    p.team,
    p.slate
  );
  for (const s of sides) {
    body.addPrism(0.165 * s, 0.223, -0.15, 5, 0.104, 0.065, 0.08, { ...p.cyan, aspectZ: 1.55 });
    body.addBox(s * 0.058, 0.321, -0.431, 0.092, 0.053, 0.025, p.blue);
  }
  const exhaust = part('exhaust', [0, 0.32, -0.43]);
  for (const s of sides) plume(exhaust, p, s * 0.058, 0.092, 0.12);
  const turret = part('turret', [0, 0.46, 0.084]);
  shell(
    turret,
    p,
    [
      [-0.17, 0.055, 0.14, 0.12],
      [-0.035, 0.066, 0.36, 0.19],
      [0.144, 0.05, 0.197, 0.135],
    ],
    p.team,
    p.white,
    p.ink
  );
  turret.addBox(0, 0.15, 0.012, 0.069, 0.027, 0.084, p.gold);
  const barrel = part('barrel', [0, 0.045, 0.124], 'turret');
  for (const s of sides) {
    shell(
      barrel,
      p,
      [
        [-0.057, 0, 0.068, 0.103, s * 0.062],
        [0.21, 0, 0.06, 0.08, s * 0.058],
        [0.58, 0, 0.031, 0.048, s * 0.037],
      ],
      p.slate,
      p.carbon
    );
  }
  barrel.addBox(0, 0.019, 0.261, 0.065, 0.03, 0.525, p.cyan);
  return finish();
}

export function tripod(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'rocket', 0.38);
  body.addPrism(0, 0.494, 0, 3, 0.223, 0.264, 0.149, { ...p.carbon, angleOffset: -Math.PI / 2 });
  body.addPrism(0, 0.571, 0, 6, 0.16, 0.164, 0.078, p.cyan);
  // The rear leg is the trailing point of a triangular chassis.
  const leg = makeMesh();
  spar(
    leg,
    p,
    [
      [-0.46, 0.211, 0.052, 0.104],
      [-0.263, 0.214, 0.089, 0.126],
      [-0.116, 0.203, 0.135, 0.152],
    ],
    p.white,
    p.steel
  );
  spar(
    leg,
    p,
    [
      [-0.164, 0.195, 0.106, 0.139],
      [0.018, -0.012, 0.094, 0.11],
    ],
    p.team,
    p.carbon
  );
  leg.addPrism(0, -0.155, 0.2, 5, 0.072, 0.072, 0.16, { ...p.carbon, axis: 'x' });
  for (const s of sides)
    leg.addPrism(0.081 * s, -0.155, 0.2, 4, 0.047, 0.047, 0.017, {
      ...p.amber,
      axis: 'x',
      angleOffset: 0,
      capTop: s > 0,
      capBottom: s < 0,
    });
  shell(
    leg,
    p,
    [
      [0.12, -0.452, 0.086, 0.071],
      [0.215, -0.449, 0.125, 0.078],
      [0.303, -0.467, 0.049, 0.042],
    ],
    p.carbon,
    p.steel
  );
  pair('leg', [0.141, 0.488, 0.078]).merge(leg, 0, 0, 0, 0, 0.823);
  part('legRearL', [0, 0.488, -0.143]).merge(leg, 0, 0, 0, 0, Math.PI);

  const turret = part('turret', [0, 0.594, 0]);
  shell(
    turret,
    p,
    [
      [-0.276, 0.156, 0.076, 0.163],
      [-0.064, 0.172, 0.343, 0.367],
      [0.226, 0.136, 0.232, 0.217],
    ],
    p.white,
    p.carbon,
    p.cyan
  );
  turret.addPrism(0, 0.153, -0.054, 6, 0.094, 0.094, 0.52, { ...p.steel, axis: 'x' });
  optic(turret, p, [0, 0.14, 0.228], 0.101);
  turret.addBox(0, 0.344, -0.066, 0.045, 0.048, 0.1, p.team);
  const rack = makeMesh();
  shell(
    rack,
    p,
    [
      [-0.232, 0, 0.126, 0.176],
      [-0.114, 0, 0.229, 0.238],
      [0.192, 0, 0.211, 0.234],
    ],
    p.team,
    p.slate,
    p.white
  );
  for (const x of [-0.047, 0.047]) {
    for (const y of [-0.046, 0.046]) {
      rack.addPrism(x, y, 0.194, 4, 0.058, 0.059, 0.012, { ...p.steel, axis: 'z', capBottom: false });
      rack.addPrism(x, y, 0.222, 5, 0, 0.036, 0.044, { ...p.amber, axis: 'z', capBottom: false });
    }
  }
  rack.addBox(0, 0.119, 0.09, 0.124, 0.026, 0.04, p.accent);
  const barrel = part('barrel', [0, 0.163, 0], 'turret');
  for (const s of sides) barrel.merge(rack, 0.258 * s, 0, 0, -0.29);
  return finish();
}

export function gyro(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'engineer', 0.38);
  // Equatorial bearing with two nested gimbals. The outer ring turns around the tool axis.
  halo(body, [0, 0.634, 0], 0.267, 0.105, 0.103, 8, p.team, p.cyan, p.ink);
  for (const s of sides) {
    body.addPrism(s * 0.274, 0.634, 0, 6, 0.068, 0.068, 0.113, { ...p.gold, axis: 'x' });
    body.addPrism(0, 0.634, s * 0.249, 6, 0.083, 0.083, 0.166, { ...p.steel, axis: 'z' });
  }
  optic(body, p, [0, 0.634, 0.336], 0.115, p.ice, p.carbon);
  const gyro = part('coil', [0, 0.634, 0]);
  halo(gyro, [0, 0, 0], 0.387, 0.068, 0.081, 12, p.white, p.cyan, p.carbon, 'z');
  for (const sign of sides) {
    gyro.addPrism(sign * 0.35, 0, 0, 4, 0.082, 0.084, 0.129, { ...p.team, axis: 'z', angleOffset: 0 });
    gyro.addPrism(sign * 0.35, 0, 0.073, 4, 0.035, 0.047, 0.026, { ...p.accent, axis: 'z', angleOffset: 0 });
  }
  const ring = part('ring', [0, 0.634, 0]);
  halo(ring, [0, 0, 0], 0.179, 0.031, 0.036, 8, p.gold, p.cyan, p.blue, 'x');
  const core = part('core', [0, 0.634, 0]);
  core.addPrism(0, 0.074, 0, 5, 0.025, 0.13, 0.15, { ...p.ice, capBottom: false });
  core.addPrism(0, -0.074, 0, 5, 0.13, 0.025, 0.15, { ...p.blue, capTop: false });
  const tool = pair('tool', [0.188, 0.633, 0.074]);
  shell(
    tool,
    p,
    [
      [0, -0.02, 0.054, 0.097],
      [0.107, -0.083, 0.126, 0.158, 0.059],
      [0.32, -0.096, 0.067, 0.094, 0.031],
    ],
    p.white,
    p.team,
    p.cyan
  );
  optic(tool, p, [0.031, -0.096, 0.323], 0.048, p.amber, p.ink);
  return finish();
}

export function cauterizer(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'purge', 0.4);
  body.addPrism(0, 0.281, 0, 6, 0.362, 0.251, 0.19, p.ink);
  body.addPrism(0, 0.379, 0, 6, 0.31, 0.37, 0.061, p.team);
  body.addPrism(0, 0.425, 0, 6, 0.236, 0.327, 0.064, p.white);
  // Six low knees. Each middle leg travels with the opposing pair.
  function limb(yaw: number, length: number) {
    const limb = makeMesh();
    spar(
      limb,
      p,
      [
        [-0.323, length, 0.058, 0.079],
        [-0.106, length - 0.031, 0.103, 0.113],
        [0.021, length - 0.099, 0.137, 0.16],
      ],
      p.white,
      p.slate
    );
    spar(
      limb,
      p,
      [
        [-0.033, length - 0.087, 0.11, 0.139],
        [0.045, 0, 0.1, 0.115],
      ],
      p.team,
      p.carbon
    );
    limb.addPrism(0, 0.002, length - 0.12, 4, 0.046, 0.058, 0.079, { ...p.amber, angleOffset: 0 });
    const swivel = makeMesh();
    return swivel.merge(limb, 0, 0, 0, 0, yaw);
  }
  const front = pair('leg', [0.145, 0.323, 0.144]);
  front.merge(limb(0.63, 0.352));
  const rear = pair('legRear', [0.145, 0.323, -0.144]);
  rear.merge(limb(Math.PI - 0.63, 0.366));
  rear.merge(limb(Math.PI * 0.5, 0.474), 0, 0, 0.144);
  const turret = part('turret', [0, 0.46, -0.022]);
  turret.addPrism(0, 0.063, 0, 6, 0.188, 0.259, 0.139, p.carbon);
  halo(turret, [0, 0.149, 0], 0.181, 0.06, 0.066, 6, p.gold, p.amber, p.ink);
  const core = part('core', [0, 0.164, 0], 'turret');
  core.addPrism(0, 0, 0, 6, 0.054, 0.126, 0.179, p.amber);
  const barrel = part('barrel', [0, 0.063, 0.144], 'turret');
  shell(
    barrel,
    p,
    [
      [-0.06, 0, 0.26, 0.113],
      [0.159, -0.035, 0.12, 0.143],
      [0.447, -0.1, 0.426, 0.105],
    ],
    p.team,
    p.white
  );
  barrel.addBox(0, -0.104, 0.456, 0.348, 0.063, 0.061, p.amber);
  const horn = makeMesh();
  shell(
    horn,
    p,
    [
      [0.29, -0.075, 0.074, 0.079, 0.128],
      [0.438, -0.094, 0.128, 0.149, 0.217],
      [0.59, -0.146, 0.064, 0.071, 0.251],
    ],
    p.white,
    p.carbon,
    p.gold
  );
  mirror(barrel, horn);
  return finish();
}
