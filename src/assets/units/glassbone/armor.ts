/** Hover armor. Each optical array has its own readable silhouette even at rest. */
import { foil, frame, halo, jet, makeMesh, mirror, optic, shell, sides, spar, type Kit } from './facets.js';

export function wraith(kit: Kit) {
  const { body, p, part, pair, finish } = frame(kit, 'tank', 0.8);
  shell(
    body,
    p,
    [
      [-0.79, 0.335, 0.806, 0.295],
      [-0.265, 0.342, 1.348, 0.461],
      [0.298, 0.33, 1.166, 0.399],
      [0.841, 0.305, 0.357, 0.158],
    ],
    p.carbon,
    p.slate,
    p.cyan
  );
  const armor = makeMesh();
  // Split the flank at the drive. The forward plate continues past the nose.
  jet(armor, p, [0.533, 0.321, -0.817], 0.406, 0.344, 0.867);
  shell(
    armor,
    p,
    [
      [-0.212, 0.301, 0.287, 0.331, 0.634],
      [0.225, 0.316, 0.421, 0.398, 0.622],
      [0.72, 0.308, 0.345, 0.322, 0.523],
      [0.951, 0.278, 0.121, 0.176, 0.367],
    ],
    p.team,
    p.carbon,
    p.ice
  );
  shell(
    armor,
    p,
    [
      [-0.111, 0.516, 0.228, 0.157, 0.594],
      [0.207, 0.532, 0.31, 0.199, 0.582],
      [0.693, 0.444, 0.186, 0.109, 0.469],
      [0.873, 0.373, 0.072, 0.067, 0.37],
    ],
    p.slate,
    p.white
  );
  shell(
    armor,
    p,
    [
      [0.264, 0.609, 0.135, 0.066, 0.584],
      [0.681, 0.49, 0.084, 0.062, 0.465],
    ],
    p.team,
    p.ink
  );
  shell(
    armor,
    p,
    [
      [0.395, 0.452, 0.119, 0.122, 0.201],
      [0.835, 0.366, 0.049, 0.058, 0.141],
    ],
    p.white,
    p.blue
  );
  armor.addBox(0.378, 0.285, 0.919, 0.094, 0.061, 0.102, p.cyan);
  mirror(body, armor);
  const vent = pair('vent', [0.408, 0.481, -0.334]);
  shell(
    vent,
    p,
    [
      [-0.451, 0.012, 0.194, 0.166, 0.214],
      [-0.221, 0.033, 0.362, 0.239, 0.147],
      [0.165, 0.01, 0.215, 0.145, 0.097],
    ],
    p.team,
    p.white,
    p.ink
  );
  for (let j = 0; j < 3; j++) vent.addBox(0.157 - 0.014 * j, 0.137, -0.279 + 0.089 * j, 0.205, 0.043, 0.048, p.ink);

  body.addPrism(0, 0.545, -0.136, 8, 0.36, 0.419, 0.118, p.steel);
  const turret = part('turret', [0, 0.59, -0.136]);
  shell(
    turret,
    p,
    [
      [-0.57, 0.139, 0.345, 0.178],
      [-0.193, 0.13, 0.852, 0.355],
      [0.128, 0.12, 0.717, 0.281],
      [0.419, 0.134, 0.347, 0.196],
    ],
    p.carbon,
    p.slate,
    p.team
  );
  const cheek = makeMesh();
  shell(
    cheek,
    p,
    [
      [-0.483, 0.2, 0.128, 0.185, 0.263],
      [-0.191, 0.198, 0.252, 0.24, 0.317],
      [0.055, 0.161, 0.193, 0.198, 0.293],
      [0.283, 0.146, 0.087, 0.115, 0.215],
    ],
    p.white,
    p.carbon,
    p.cyan
  );
  mirror(turret, cheek);
  shell(
    turret,
    p,
    [
      [-0.294, 0.298, 0.263, 0.108],
      [-0.055, 0.307, 0.335, 0.125],
      [0.173, 0.235, 0.181, 0.076],
    ],
    p.team,
    p.ink
  );
  turret.addBox(0, 0.261, 0.156, 0.165, 0.039, 0.062, p.cyan);
  const barrel = part('barrel', [0, 0.147, 0.32], 'turret');
  shell(
    barrel,
    p,
    [
      [-0.078, 0.006, 0.312, 0.216],
      [0.286, 0, 0.173, 0.154],
      [0.921, 0, 0.156, 0.119],
    ],
    p.steel,
    p.carbon,
    p.cyan
  );
  barrel.addBox(0, 0.081, 0.598, 0.064, 0.034, 0.69, p.ink);
  shell(
    barrel,
    p,
    [
      [0.768, 0, 0.16, 0.137],
      [0.935, 0, 0.294, 0.177],
      [1.166, 0, 0.245, 0.151],
    ],
    p.team,
    p.white
  );
  optic(barrel, p, [0, 0, 1.163], 0.085, p.ice, p.gold);
  for (const s of sides) {
    barrel.addBox(s * 0.102, 0, 1.16, 0.051, 0.062, 0.106, p.cyan);
    turret.addBox(s * 0.116, 0.313, -0.269, 0.039, 0.058, 0.125, p.accent);
  }
  return finish();
}

export function helio(kit: Kit) {
  const { body, p, part, pair, finish } = frame(kit, 'flamer', 0.76);
  shell(
    body,
    p,
    [
      [-0.682, 0.321, 0.458, 0.262],
      [-0.166, 0.331, 1.1, 0.405],
      [0.526, 0.318, 0.743, 0.24],
    ],
    p.slate,
    p.carbon,
    p.gold
  );
  const shoulder = makeMesh();
  shell(
    shoulder,
    p,
    [
      [-0.484, 0.312, 0.225, 0.296, 0.402],
      [-0.057, 0.334, 0.409, 0.367, 0.526],
      [0.43, 0.295, 0.24, 0.314, 0.493],
      [0.796, 0.255, 0.101, 0.145, 0.34],
    ],
    p.white,
    p.carbon,
    p.amber
  );
  shell(
    shoulder,
    p,
    [
      [-0.218, 0.491, 0.237, 0.171, 0.515],
      [0.118, 0.485, 0.23, 0.157, 0.554],
      [0.619, 0.369, 0.071, 0.071, 0.411],
    ],
    p.team,
    p.ink
  );
  jet(shoulder, p, [0.25, 0.302, -0.713], 0.316, 0.301, 0.468);
  mirror(body, shoulder);
  const vent = pair('vent', [0.383, 0.421, -0.179]);
  // Radiator combs fan out behind the lens when it discharges.
  for (let i = 0; i < 3; i++) {
    const d = 0.086 * i;
    spar(
      vent,
      p,
      [
        [-0.043 - d * 0.1, -0.016 + d, 0.106, 0.293, d],
        [0.169, -0.157 + d, 0.085, 0.29, 0.033 + d],
        [0.411 - d, -0.419 + d, 0.054, 0.117, 0.075 + d],
      ],
      i === 0 ? p.team : p.gold,
      p.carbon,
      p.amber
    );
  }
  body.addPrism(0, 0.501, 0.047, 8, 0.317, 0.346, 0.126, p.ink);
  const turret = part('turret', [0, 0.518, 0.047]);
  shell(
    turret,
    p,
    [
      [-0.469, 0.085, 0.272, 0.235],
      [-0.144, 0.09, 0.571, 0.322],
      [0.249, 0.087, 0.389, 0.266],
    ],
    p.team,
    p.white,
    p.amber
  );
  turret.addPrism(0, 0.23, -0.17, 6, 0.134, 0.155, 0.101, p.carbon);
  turret.addPrism(0, 0.289, -0.17, 6, 0.073, 0.103, 0.057, p.amber);
  const barrel = part('barrel', [0, 0.101, 0.121], 'turret');
  // Wide iris and inward-facing petals around a white-hot axial focus.
  barrel.addPrism(0, 0, 0.169, 8, 0.21, 0.14, 0.326, { ...p.slate, axis: 'z' });
  barrel.addPrism(0, 0, 0.375, 8, 0.116, 0.198, 0.116, { ...p.gold, axis: 'z' });
  barrel.addPrism(0, 0, 0.526, 8, 0.044, 0.125, 0.218, { ...p.amber, axis: 'z' });
  optic(barrel, p, [0, 0, 0.641], 0.068, p.ice, p.amber);
  const iris = part('coil', [0, 0.101, 0.469], 'turret');
  halo(iris, [0, 0, 0], 0.271, 0.074, 0.126, 8, p.gold, p.amber, p.carbon, 'z');
  const petal = makeMesh();
  shell(
    petal,
    p,
    [
      [-0.139, 0.139, 0.124, 0.123],
      [0.061, 0.235, 0.109, 0.109],
      [0.316, 0.138, 0.065, 0.069],
    ],
    p.white,
    p.carbon,
    p.amber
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
      [-0.94, 0.335, 0.406, 0.343],
      [-0.36, 0.393, 0.841, 0.47],
      [0.083, 0.372, 1.052, 0.443],
      [0.763, 0.269, 0.312, 0.289],
    ],
    p.carbon,
    p.slate,
    p.blue
  );
  const side = makeMesh();
  // Four broken wings. A light gap separates the prow runners from the drives.
  foil(
    side,
    p,
    [
      [0.279, 0.392, -0.301, 0.939, 0.331],
      [0.59, 0.364, -0.38, 0.633, 0.214],
      [0.842, 0.334, -0.605, 0.343, 0.174],
    ],
    p.team,
    p.white,
    p.ink
  );
  shell(
    side,
    p,
    [
      [-0.099, 0.302, 0.24, 0.247, 0.402],
      [0.331, 0.287, 0.354, 0.336, 0.49],
      [0.957, 0.246, 0.141, 0.193, 0.674],
      [1.137, 0.241, 0.052, 0.086, 0.761],
    ],
    p.white,
    p.slate,
    p.cyan
  );
  shell(
    side,
    p,
    [
      [0.029, 0.417, 0.124, 0.141, 0.446],
      [0.314, 0.444, 0.196, 0.162, 0.491],
      [0.843, 0.337, 0.07, 0.092, 0.642],
    ],
    p.team,
    p.ink
  );
  jet(side, p, [0.661, 0.338, -0.952], 0.367, 0.322, 0.757);
  mirror(body, side);
  const fin = pair('fin', [0.602, 0.472, -0.554]);
  spar(
    fin,
    p,
    [
      [-0.05, 0.004, 0.207, 0.506],
      [0.136, -0.211, 0.134, 0.381, 0.107],
      [0.296, -0.462, 0.048, 0.214, 0.276],
    ],
    p.white,
    p.team,
    p.cyan
  );
  body.addPrism(0, 0.573, -0.104, 6, 0.366, 0.433, 0.195, p.carbon);
  body.addPrism(0, 0.66, -0.104, 6, 0.301, 0.333, 0.074, p.cyan);
  const turret = part('turret', [0, 0.683, -0.104]);
  shell(
    turret,
    p,
    [
      [-0.783, 0.138, 0.236, 0.211],
      [-0.447, 0.186, 0.772, 0.461],
      [-0.076, 0.152, 0.594, 0.348],
      [0.247, 0.137, 0.466, 0.277],
    ],
    p.slate,
    p.carbon,
    p.cyan
  );
  const rear = makeMesh();
  shell(
    rear,
    p,
    [
      [-0.888, 0.273, 0.084, 0.127, 0.258],
      [-0.49, 0.322, 0.177, 0.269, 0.291],
      [0.121, 0.202, 0.082, 0.198, 0.197],
    ],
    p.team,
    p.white,
    p.ink
  );
  mirror(turret, rear);
  shell(
    turret,
    p,
    [
      [-0.507, 0.351, 0.168, 0.179],
      [-0.244, 0.339, 0.258, 0.211],
      [-0.07, 0.24, 0.134, 0.151],
    ],
    p.glass,
    p.white,
    p.cyan
  );
  const barrel = part('barrel', [0, 0.164, 0.193], 'turret');
  const tine = makeMesh();
  shell(
    tine,
    p,
    [
      [-0.063, 0, 0.174, 0.211, 0.145],
      [0.27, 0, 0.168, 0.206, 0.17],
      [1.411, 0, 0.097, 0.156, 0.136],
      [1.759, 0, 0.057, 0.083, 0.124],
    ],
    p.white,
    p.slate,
    p.blue
  );
  shell(
    tine,
    p,
    [
      [0.059, 0.033, 0.067, 0.084, 0.088],
      [1.416, 0.027, 0.051, 0.072, 0.078],
      [1.742, 0.008, 0.028, 0.04, 0.083],
    ],
    p.cyan,
    p.blue
  );
  for (const z of [0.495, 0.642, 1.257]) {
    const x = 0.173 - z * 0.026;
    tine.addBox(x, 0.025, z, 0.159, 0.173, 0.067, z > 1 ? p.gold : p.team);
  }
  mirror(barrel, tine);
  barrel.addPrism(0, 0, 0.136, 6, 0.052, 0.16, 0.367, { ...p.blue, axis: 'z' });
  const ring = part('ring', [0, 0.28, 0.38], 'turret');
  halo(ring, [0, 0, 0], 0.373, 0.037, 0.043, 16, p.cyan, p.ice, p.blue);
  for (const s of sides) ring.addPrism(s * 0.355, 0, 0, 4, 0.054, 0.062, 0.089, { ...p.gold, angleOffset: 0 });
  return finish();
}
