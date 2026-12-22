import { gem } from '../../buildings/glassbone/forms.js';
import { foil, frame, halo, jet, makeMesh, mirror, optic, plume, shell, spar, type Kit } from './facets.js';

export function interceptor(kit: Kit) {
  const { p, body, pair, part, finish } = frame(kit, 'interceptor', 0.71);
  // Two hollow-edged delta blades straddle the suspended blue lens.
  shell(
    body,
    p,
    [
      [-0.775, 0.432, 0.108, 0.085],
      [-0.326, 0.403, 0.49, 0.349],
      [0.233, 0.39, 0.445, 0.288],
      [0.841, 0.354, 0.046, 0.056],
    ],
    p.steel,
    p.slate,
    p.cyan
  );
  shell(
    body,
    p,
    [
      [-0.356, 0.538, 0.137, 0.064],
      [-0.123, 0.555, 0.279, 0.178],
      [0.224, 0.509, 0.249, 0.167],
      [0.575, 0.422, 0.061, 0.054],
    ],
    p.cyanGlass.mid,
    p.cyanGlass.deep
  );
  optic(body, p, [0, 0.357, 0.739], 0.071);
  const flank = makeMesh();
  shell(
    flank,
    p,
    [
      [-0.76, 0.347, 0.134, 0.097, 0.472],
      [-0.359, 0.388, 0.394, 0.308, 0.31],
      [0.231, 0.367, 0.284, 0.223, 0.279],
      [0.673, 0.364, 0.144, 0.13, 0.246],
      [1.224, 0.35, 0.029, 0.051, 0.13],
    ],
    p.white,
    p.steel,
    p.team
  );
  foil(
    flank,
    p,
    [
      [0.244, 0.369, 0.023, 1.159, 0.19],
      [0.513, 0.348, -0.153, 0.831, 0.127],
      [1.181, 0.293, -0.807, 0.123, 0.061],
    ],
    p.team,
    p.white,
    p.blue
  );
  jet(flank, p, [0.288, 0.337, -0.656], 0.236, 0.171, 0.463);
  spar(
    flank,
    p,
    [
      [0.382, -0.258, 0.093, 0.4, 0.385],
      [0.583, -0.485, 0.086, 0.334, 0.482],
      [0.729, -0.812, 0.053, 0.104, 0.586],
    ],
    p.team,
    p.white,
    p.ice
  );
  gem(flank, p.violetGlass, [0.36, 0.3, 0.1], [0.3, 0.29, 1.02], 0.065, { sides: 5 });
  flank.addPrism(0.353, 0.3, 0.24, 6, 0.08, 0.085, 0.12, { ...p.gold, axis: 'z' });
  mirror(body, flank);
  const rake = pair('sweep', [0.404, 0.37, 0.177]);
  foil(
    rake,
    p,
    [
      [0, 0, 0, 0.322, 0.122],
      [0.225, 0.044, -0.148, 0.271, 0.119],
      [0.711, 0.061, -0.579, 0.052, 0.039],
    ],
    p.white,
    p.cyan,
    p.steel
  );
  const wake = part('exhaust', [0, 0.337, -0.659]);
  plume(wake, p, 0.288, 0.182, 0.411);
  plume(wake, p, -0.288, 0.182, 0.411);
  return finish();
}

export function dropship(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'dropship', 1.06);
  // Long triangular passenger capsule nested between two crescent fins.
  shell(
    body,
    p,
    [
      [-1.175, 0.339, 0.35, 0.236],
      [-0.742, 0.451, 0.931, 0.675],
      [0.29, 0.414, 1.157, 0.617],
      [0.993, 0.379, 0.522, 0.288],
      [1.169, 0.423, 0.118, 0.074],
    ],
    p.steel,
    p.slate,
    undefined,
    p.carbon
  );
  shell(
    body,
    p,
    [
      [-0.23, 0.637, 0.75, 0.237],
      [0.192, 0.672, 0.805, 0.279],
      [0.779, 0.559, 0.464, 0.211],
      [1.086, 0.454, 0.238, 0.099],
    ],
    p.cyanGlass.mid,
    p.cyanGlass.deep
  );
  shell(
    body,
    p,
    [
      [-0.85, 0.653, 0.412, 0.215],
      [-0.566, 0.749, 0.718, 0.27],
      [-0.329, 0.742, 0.773, 0.284],
      [0.208, 0.762, 0.221, 0.188],
      [0.655, 0.629, 0.05, 0.105],
    ],
    p.white,
    p.white,
    p.gold
  );
  body.addBox(0, 0.881, -0.444, 0.442, 0.036, 0.137, p.ink);
  part('payload', [0, 0.907, -0.444]).addBox(0, 0, 0, 0.386, 0.032, 0.075, p.cyan);
  const flank = makeMesh();
  foil(
    flank,
    p,
    [
      [0.293, 0.453, 0.104, 1.336, 0.311],
      [0.646, 0.547, 0.079, 1.219, 0.204],
      [1.008, 0.586, 0.176, 0.831, 0.108],
      [1.365, 0.611, 0.568, 0.14, 0.069],
    ],
    p.team,
    p.white,
    p.cyan
  );
  shell(
    flank,
    p,
    [
      [-0.84, 0.447, 0.172, 0.265, 0.417],
      [-0.253, 0.416, 0.352, 0.421, 0.602],
      [0.456, 0.4, 0.404, 0.281, 0.621],
      [0.912, 0.495, 0.112, 0.126, 0.44],
    ],
    p.white,
    p.steel,
    p.team
  );
  jet(flank, p, [0.426, 0.468, -0.943], 0.217, 0.2, 0.489);
  // Parallel ceramic seams break up the broad blue mantle.
  for (let i = 0; i < 2; i++) {
    const z = -0.202 + i * 0.121;
    flank.addQuad(
      [0.681, 0.65, z],
      [0.71, 0.65, z + 0.063],
      [1.147, 0.633, z + 0.555],
      [1.081, 0.641, z + 0.513],
      i ? p.cyan : p.white,
      [0, 1, 0]
    );
  }
  for (let i = 0; i < 3; i++) {
    const z = 0.34 - i * 0.223;
    flank.addBox(0.764, 0.419, z, 0.033, 0.055, 0.14, p.ice);
  }
  mirror(body, flank);
  const fin = pair('fin', [0.651, 0.585, -0.24]);
  foil(
    fin,
    p,
    [
      [-0.135, 0, -0.013, 0.393, 0.126],
      [0.199, 0.049, -0.229, 0.524, 0.131],
      [0.412, 0.096, -0.702, 0.242, 0.101],
      [0.461, 0.185, -0.917, 0.068, 0.045],
    ],
    p.white,
    p.flow,
    p.team
  );
  // The inset square lifts rotate inside their open, faceted cages.
  const drive = pair('gyro', [1.047, 0.338, 0.116]);
  halo(drive, [0, 0, 0], 0.298, 0.066, 0.094, 8, p.white, p.cyan, p.slate);
  halo(drive, [0, 0, 0], 0.179, 0.049, 0.06, 4, p.blue, p.ice, p.white);
  return finish();
}
