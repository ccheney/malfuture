/** Open-backed utility hulls. The rim, animated load and intake share a single floor datum. */
import { frame, jet, makeMesh, mirror, optic, shell, sides, spar, type Kit } from './facets.js';

function barge(kit: Kit, scrap: boolean) {
  const vessel = frame(kit, scrap ? 'salvager' : 'harvester', scrap ? 0.92 : 0.9);
  const { body, part, p } = vessel;
  const floor = scrap ? 0.347 : 0.431;
  const z = -0.364;
  shell(
    body,
    p,
    [
      [-0.978, floor - 0.146, 0.811, 0.192],
      [-0.686, floor - 0.154, 1.472, 0.305],
      [0.33, floor - 0.154, 1.37, 0.308],
      [0.629, floor - 0.137, 0.932, 0.213],
    ],
    p.slate,
    p.carbon,
    p.cyan
  );
  body.addBox(0, floor - 0.024, z, 0.916, 0.048, 0.922, p.ink);
  for (let i = -3; i <= 3; i++) {
    const f = z + i * 0.111;
    body.addQuad(
      [-0.38, floor + 0.007, f],
      [0.38, floor + 0.007, f],
      [0.38, floor + 0.007, f + 0.026],
      [-0.38, floor + 0.007, f + 0.026],
      p.slate,
      [0, 1, 0]
    );
  }
  const side = makeMesh();
  // Sponsons and the cutaway sides of the hopper.
  shell(
    side,
    p,
    [
      [-0.916, floor + 0.121, 0.206, 0.274, 0.502],
      [-0.463, floor + 0.156, 0.334, 0.417, 0.554],
      [0.218, floor + 0.138, 0.267, 0.37, 0.544],
      [0.617, floor + 0.031, 0.113, 0.211, 0.483],
    ],
    p.white,
    p.team,
    p.ink
  );
  shell(
    side,
    p,
    [
      [-0.891, floor - 0.102, 0.31, 0.261, 0.574],
      [0.475, floor - 0.099, 0.302, 0.244, 0.552],
    ],
    p.carbon,
    p.slate,
    p.cyan
  );
  side.addPrism(0.574, floor - 0.102, -0.893, 6, 0.105, 0.092, 0.027, {
    ...p.cyan,
    axis: 'z',
    aspectZ: 0.63,
    capTop: false,
  });
  side.addBox(0.409, floor + 0.165, z, 0.072, 0.343, 0.896, p.carbon);
  side.addBox(0.399, floor + 0.341, z, 0.072, 0.025, 0.869, scrap ? p.gold : p.cyan);
  for (let i = -1; i <= 1; i++) side.addBox(0.554, floor + 0.362, z + 0.079 * i, 0.184, 0.054, 0.039, p.ink);
  mirror(body, side);
  for (const s of sides) {
    body.addBox(0, floor + 0.103, z + s * 0.42, 0.813, 0.269, 0.071, p.carbon);
    body.addBox(0, floor + 0.249, z + s * 0.42, 0.811, 0.029, 0.078, p.steel);
  }
  const cargo = part('cargo', [0, floor, z]);
  for (let row = -1; row <= 1; row++)
    for (let col = -1; col <= 1; col++) {
      const i = 4 + row * 3 + col;
      const x = col * 0.231,
        cz = row * 0.237;
      if (scrap) {
        const height = [0.31, 0.49, 0.36, 0.47, 0.61, 0.416, 0.312, 0.527, 0.282][i];
        cargo.addPrism(x, height * 0.5, cz, 4, 0.119, 0.155, height, {
          ...(i % 2 ? p.white : p.steel),
          angleOffset: 0.49 + i * 0.22,
          topOffsetX: col * -0.044,
          topOffsetZ: row * -0.047,
          capBottom: false,
        });
        cargo.addBox(x * 0.82, height, cz * 0.82, 0.145, 0.063, 0.07, { ...p.slate, rot: [0.03, 0.58 * i, 0.25] });
      } else {
        const height = [0.346, 0.504, 0.369, 0.43, 0.648, 0.491, 0.39, 0.483, 0.446][i];
        const gem = { ...p.white, emissive: 0.23 };
        cargo.addPrism(x, height * 0.318, cz, 5, 0.126, 0.15, height * 0.636, {
          ...gem,
          capBottom: false,
          capTop: false,
        });
        cargo.addPrism(x, height * 0.818, cz, 5, 0, 0.126, height * 0.364, {
          ...gem,
          emissive: 0.51,
          topOffsetX: 0.061 * col,
          topOffsetZ: 0.055 * row,
          capBottom: false,
        });
      }
    }
  return vessel;
}

export function siphon(kit: Kit) {
  const { body, p, part, pair, finish } = barge(kit, false);
  // The open fork swings clear of the toothed drums, lifting rocks into their nip.
  const scoop = part('scoop', [0, 0.168, 0.528]);
  const arm = makeMesh();
  shell(
    arm,
    p,
    [
      [-0.06, 0.005, 0.148, 0.147, 0.47],
      [0.481, -0.006, 0.131, 0.097, 0.503],
      [0.84, -0.056, 0.072, 0.061, 0.582],
    ],
    p.white,
    p.team,
    p.gold
  );
  arm.addPrism(0.477, 0.006, 0, 6, 0.112, 0.112, 0.181, { ...p.slate, axis: 'x' });
  arm.addPrism(0.573, 0.006, 0, 6, 0.054, 0.071, 0.021, { ...p.cyan, axis: 'x' });
  mirror(scoop, arm);
  shell(
    scoop,
    p,
    [
      [0.478, -0.011, 1.06, 0.101],
      [0.691, -0.062, 1.119, 0.081],
      [0.823, -0.089, 0.864, 0.047],
    ],
    p.slate,
    p.steel
  );
  for (let i = -2; i <= 2; i++) {
    shell(
      scoop,
      p,
      [
        [0.662, -0.014, 0.13, 0.069, i * 0.192],
        [0.914, -0.074, 0.068, 0.043, i * 0.213],
      ],
      p.gold,
      p.carbon
    );
  }
  const drum = pair('crusher', [0.207, 0.421, 0.644]);
  drum.addPrism(0, 0, 0, 8, 0.132, 0.155, 0.431, { ...p.ink, axis: 'z' });
  for (let i = 0; i < 6; i++) {
    const tooth = makeMesh();
    tooth.addBox(-0.007, 0.142, 0.004, 0.083, 0.098, 0.401, { ...(i % 2 ? p.white : p.team), rot: [0, 0.164, 0] });
    tooth.addBox(0.027, 0.142, 0.208, 0.081, 0.089, 0.039, i % 2 ? p.gold : p.cyan);
    drum.merge(tooth, 0, 0, 0, 0, 0, (i * Math.PI) / 3);
  }
  drum.addPrism(0, 0, 0.223, 4, 0.076, 0.087, 0.041, { ...p.cyan, axis: 'z', capBottom: false });
  // A shallow chute carries crushed fragments over the front sill.
  shell(
    body,
    p,
    [
      [-0.014, 0.703, 0.45, 0.091],
      [0.438, 0.525, 0.601, 0.113],
    ],
    p.glass,
    p.white
  );
  for (const s of sides) {
    body.addPipe(
      [
        [s * 0.295, 0.556, 0.44],
        [s * 0.213, 0.747, 0.06],
        [s * 0.213, 0.755, -0.077],
      ],
      0.026,
      4,
      p.flow
    );
    body.addPrism(s * 0.211, 0.422, 0.419, 6, 0.188, 0.2, 0.11, { ...p.slate, axis: 'z' });
    shell(
      body,
      p,
      [
        [0.068, 0.679, 0.196, 0.259, s * 0.523],
        [0.355, 0.602, 0.273, 0.348, s * 0.543],
        [0.735, 0.309, 0.118, 0.266, s * 0.469],
      ],
      p.team,
      p.ink,
      p.white
    );
    optic(body, p, [s * 0.538, 0.57, 0.429], 0.069, p.ice, p.slate);
  }
  return finish([
    [0, 0.113, 1.32],
    [0, 0.557, 0.631],
    [0, 0.88, -0.337],
  ]);
}

export function reclaimer(kit: Kit) {
  const { p, body, part, finish } = barge(kit, true);
  // Exposed diagonal rails frame the bay. The lifting arc swings from a raised pedestal.
  const rail = makeMesh();
  for (let i = 0; i < 3; i++) {
    const z = -0.872 + i * 0.308;
    for (const sign of sides)
      rail.addBox(0.652 + sign * 0.008, 0.552, z + 0.154 + sign * 0.077, 0.055, 0.437, 0.056, {
        ...p.steel,
        rot: [-0.371 * sign, 0, 0],
      });
  }
  shell(
    rail,
    p,
    [
      [-0.946, 0.718, 0.076, 0.102, 0.648],
      [-0.681, 0.775, 0.149, 0.192, 0.654],
      [0.09, 0.726, 0.102, 0.111, 0.622],
      [0.425, 0.577, 0.115, 0.103, 0.536],
    ],
    p.team,
    p.slate,
    p.ice
  );
  shell(
    rail,
    p,
    [
      [0.114, 0.394, 0.301, 0.346, 0.555],
      [0.593, 0.311, 0.243, 0.338, 0.574],
      [0.897, 0.19, 0.148, 0.194, 0.56],
    ],
    p.white,
    p.carbon,
    p.cyan
  );
  optic(rail, p, [0.561, 0.191, 0.896], 0.078, p.amber, p.slate);
  mirror(body, rail);
  body.addPrism(0, 0.476, 0.387, 6, 0.265, 0.365, 0.381, p.carbon);
  body.addPrism(0, 0.678, 0.387, 6, 0.261, 0.263, 0.073, p.cyan);
  const crane = part('crane', [0, 0.707, 0.387]);
  crane.addPrism(0, 0.026, 0, 6, 0.182, 0.281, 0.103, p.team);
  const boom = makeMesh();
  spar(
    boom,
    p,
    [
      [0, 0, 0.173, 0.212, 0.133],
      [0.453, -0.086, 0.137, 0.182, 0.163],
      [0.683, 0.117, 0.123, 0.221, 0.128],
    ],
    p.white,
    p.slate,
    p.cyan
  );
  shell(
    boom,
    p,
    [
      [0.079, 0.702, 0.174, 0.15, 0.126],
      [0.372, 0.681, 0.153, 0.155, 0.131],
      [0.809, 0.56, 0.103, 0.142, 0.088],
    ],
    p.team,
    p.slate,
    p.gold
  );
  boom.addPipe(
    [
      [0.181, 0.201, 0.038],
      [0.181, 0.463, 0.328],
      [0.14, 0.662, 0.46],
    ],
    0.038,
    4,
    p.steel
  );
  boom.addPrism(0.144, 0.667, 0.112, 6, 0.11, 0.11, 0.236, { ...p.carbon, axis: 'x' });
  boom.addPrism(0.267, 0.667, 0.112, 6, 0.061, 0.071, 0.039, { ...p.gold, axis: 'x', capBottom: false });
  // Opposed induction shoes below a telescoping suspension.
  boom.addBox(0.068, 0.333, 0.753, 0.055, 0.472, 0.055, p.white);
  spar(
    boom,
    p,
    [
      [-0.189, 0.753, 0.131, 0.217, 0.203],
      [0.013, 0.753, 0.133, 0.202, 0.204],
      [0.113, 0.753, 0.165, 0.186, 0.086],
    ],
    p.team,
    p.slate
  );
  boom.addBox(0.202, -0.195, 0.753, 0.152, 0.057, 0.229, p.cyan);
  mirror(crane, boom);
  crane.addPrism(0, 0.104, 0.753, 6, 0.19, 0.175, 0.113, p.ink);
  return finish([
    [0, 0.109, 1.172],
    [0, 0.768, 1.322],
    [0, 0.962, -0.341],
  ]);
}

export function tractor(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'towrig', 0.84);
  shell(
    body,
    p,
    [
      [-0.987, 0.282, 0.649, 0.386],
      [-0.627, 0.294, 1.03, 0.447],
      [0.35, 0.301, 1.039, 0.375],
      [0.68, 0.225, 0.579, 0.193],
    ],
    p.carbon,
    p.slate,
    p.cyan
  );
  const side = makeMesh();
  jet(side, p, [0.462, 0.285, -0.941], 0.309, 0.37, 1.296);
  shell(
    side,
    p,
    [
      [-0.781, 0.445, 0.234, 0.268, 0.426],
      [-0.257, 0.48, 0.351, 0.388, 0.494],
      [0.352, 0.378, 0.244, 0.24, 0.481],
    ],
    p.team,
    p.white,
    p.ink
  );
  for (let i = 0; i < 3; i++) side.addBox(0.475, 0.654, -0.308 + 0.088 * i, 0.228, 0.054, 0.044, p.carbon);
  // Tall triangular recovery yoke and a coil of glowing cable.
  spar(
    side,
    p,
    [
      [0.391, -0.48, 0.207, 0.443, 0.259],
      [0.733, -0.441, 0.126, 0.234, 0.265],
      [1.014, -0.728, 0.091, 0.211, 0.246],
    ],
    p.white,
    p.slate,
    p.cyan
  );
  side.addPipe(
    [
      [0.263, 0.423, -0.151],
      [0.263, 0.75, -0.438],
      [0.26, 0.858, -0.566],
    ],
    0.04,
    5,
    p.gold
  );
  mirror(body, side);
  const hub = part('flywheel', [0, 0.915, -0.64]);
  hub.addPrism(0, 0, 0, 8, 0.158, 0.158, 0.413, { ...p.blue, axis: 'x' });
  for (let i = -2; i <= 2; i++)
    hub.addPrism(i * 0.082, 0, 0, 8, 0.168, 0.168, 0.038, {
      ...p.cyan,
      axis: 'x',
      angleOffset: Math.PI / 8,
      capTop: false,
      capBottom: false,
    });
  for (const s of sides) {
    hub.addPrism(s * 0.218, 0, 0, 8, 0.237, 0.237, 0.077, { ...p.carbon, axis: 'x' });
    hub.addPrism(s * 0.301, 0, 0, 6, 0.101, 0.101, 0.145, { ...p.team, axis: 'x' });
    hub.addPrism(s * 0.377, 0, 0, 4, 0.054, 0.054, 0.033, { ...p.gold, axis: 'x' });
  }
  // Optical inspection slit in the prow.
  shell(
    body,
    p,
    [
      [0.132, 0.48, 0.332, 0.203],
      [0.474, 0.421, 0.439, 0.178],
      [0.676, 0.302, 0.276, 0.109],
    ],
    p.glass,
    p.white,
    p.cyan
  );
  body.addBox(0, 0.317, 0.661, 0.207, 0.051, 0.067, p.cyan);
  const mast = part('mast', [0, 0.539, 0.031]);
  spar(
    mast,
    p,
    [
      [-0.091, 0, 0.386, 0.36],
      [0.156, -0.033, 0.227, 0.296],
      [0.38, 0.086, 0.127, 0.212],
    ],
    p.team,
    p.slate,
    p.gold
  );
  optic(mast, p, [0, 0.303, 0.166], 0.132);
  mast.addPrism(0.052, 0.491, 0.024, 4, 0.009, 0.026, 0.325, p.white);
  mast.addPrism(0.052, 0.658, 0.024, 4, 0.026, 0.024, 0.065, p.beacon);
  const tool = pair('tool', [0.401, 0.554, 0.179]);
  shell(
    tool,
    p,
    [
      [-0.114, 0.004, 0.223, 0.23],
      [0.234, 0.098, 0.212, 0.197, 0.058],
      [0.503, 0.019, 0.132, 0.162, 0.01],
      [0.703, 0.007, 0.092, 0.113, -0.125],
    ],
    p.white,
    p.carbon,
    p.cyan
  );
  tool.addPrism(0.044, 0.084, 0.229, 6, 0.123, 0.123, 0.284, { ...p.team, axis: 'x' });
  tool.addPrism(0.189, 0.084, 0.229, 6, 0.073, 0.068, 0.032, { ...p.accent, axis: 'x', capBottom: false });
  optic(tool, p, [-0.125, 0.007, 0.702], 0.077, p.ice, p.ink);
  return finish();
}
