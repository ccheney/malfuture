/** Command hulls carry pieces of the faction architecture into the field. */
import { foil, frame, halo, jet, makeMesh, mirror, optic, shell, sides, spar, type Kit } from './facets.js';

export function arcology(kit: Kit) {
  const { body, p, part, pair, finish } = frame(kit, 'mcv', 1.05);
  shell(
    body,
    p,
    [
      [-0.993, 0.374, 0.786, 0.456],
      [-0.722, 0.401, 1.412, 0.553],
      [0.28, 0.397, 1.573, 0.554],
      [0.946, 0.331, 0.617, 0.309],
    ],
    p.slate,
    p.carbon,
    p.cyan
  );
  const side = makeMesh();
  jet(side, p, [0.629, 0.392, -0.968], 0.423, 0.394, 1.161);
  shell(
    side,
    p,
    [
      [-0.773, 0.627, 0.228, 0.261, 0.563],
      [-0.064, 0.567, 0.592, 0.574, 0.642],
      [0.462, 0.473, 0.412, 0.518, 0.661],
      [0.905, 0.337, 0.149, 0.275, 0.567],
    ],
    p.team,
    p.white,
    p.ink
  );
  shell(
    side,
    p,
    [
      [-0.456, 0.753, 0.201, 0.209, 0.603],
      [0.064, 0.751, 0.318, 0.213, 0.628],
      [0.571, 0.602, 0.167, 0.139, 0.639],
    ],
    p.white,
    p.slate,
    p.ice
  );
  for (let i = 0; i < 3; i++) side.addBox(0.612, 0.854, 0.018 - 0.094 * i, 0.156, 0.049, 0.045, p.carbon);
  optic(side, p, [0.567, 0.35, 0.888], 0.091, p.cyan, p.carbon);
  mirror(body, side);
  shell(
    body,
    p,
    [
      [0.113, 0.638, 0.838, 0.406],
      [0.514, 0.557, 0.59, 0.316],
      [0.955, 0.437, 0.385, 0.191],
    ],
    p.carbon,
    p.steel,
    p.gold
  );
  shell(
    body,
    p,
    [
      [0.311, 0.697, 0.386, 0.173],
      [0.734, 0.566, 0.385, 0.196],
      [0.943, 0.475, 0.271, 0.074],
    ],
    p.glass,
    p.team,
    p.cyan
  );

  body.addBox(0, 0.461, 0.954, 0.266, 0.067, 0.053, p.cyan);
  // Nested, swept-back sections of the arcology telescope from a luminous octagonal socket.
  body.addPrism(0, 0.673, -0.231, 8, 0.459, 0.467, 0.223, p.ink);
  body.addPrism(0, 0.781, -0.231, 8, 0.43, 0.452, 0.063, p.cyan);
  const tower = part('piston', [0, 0.793, -0.231]);
  tower.addPrism(0, 0.087, 0, 8, 0.307, 0.411, 0.281, { ...p.slate, capTop: false });
  tower.addPrism(0, 0.228, 0, 8, 0.271, 0.342, 0.062, p.gold);
  const arc = pair('fin', [0.332, 0.735, -0.264]);
  spar(
    arc,
    p,
    [
      [-0.069, 0, 0.253, 0.886],
      [0.253, -0.143, 0.211, 0.644, -0.038],
      [0.531, -0.478, 0.147, 0.298, -0.09],
      [0.652, -0.662, 0.072, 0.086, -0.119],
    ],
    p.carbon,
    p.slate,
    p.cyan
  );
  spar(
    arc,
    p,
    [
      [-0.064, 0.069, 0.197, 0.522, 0.158],
      [0.189, -0.109, 0.169, 0.452, 0.142],
      [0.392, -0.436, 0.065, 0.169, 0.127],
    ],
    p.white,
    p.team,
    p.gold
  );
  const crystal = part('crystal', [0, 0.221, 0], 'piston');
  crystal.addPrism(0, 0.067, 0, 5, 0.151, 0.038, 0.183, { ...p.blue, capTop: false });
  crystal.addPrism(0, 0.274, 0, 5, 0, 0.151, 0.231, { ...p.ice, capBottom: false });
  halo(crystal, [0, 0.189, 0], 0.212, 0.029, 0.032, 10, p.gold, p.ice, p.blue);
  return finish();
}

export function flatDeck(kit: Kit) {
  const { body, p, part, pair, finish } = frame(kit, 'swarmer', 0.84);
  shell(
    body,
    p,
    [
      [-0.828, 0.349, 0.749, 0.315],
      [-0.567, 0.356, 1.251, 0.445],
      [0.394, 0.361, 1.339, 0.458],
      [0.847, 0.356, 0.602, 0.281],
    ],
    p.slate,
    p.carbon,
    p.cyan
  );
  const side = makeMesh();
  jet(side, p, [0.474, 0.361, -0.827], 0.329, 0.298, 0.763);
  shell(
    side,
    p,
    [
      [-0.462, 0.372, 0.238, 0.325, 0.587],
      [0.316, 0.378, 0.346, 0.286, 0.57],
      [0.714, 0.346, 0.149, 0.239, 0.456],
    ],
    p.team,
    p.white
  );
  mirror(body, side);
  // A high bridge aft leaves two parallel launch lanes and the central recovery ramp clear.
  shell(
    body,
    p,
    [
      [-0.741, 0.514, 0.374, 0.165],
      [0.663, 0.534, 0.422, 0.166],
      [0.844, 0.476, 0.245, 0.126],
    ],
    p.steel,
    p.carbon
  );
  for (let i = 0; i < 5; i++) body.addBox(0, 0.614, -0.217 + i * 0.174, 0.054, 0.027, 0.092, p.ice);
  const turret = part('turret', [0, 0.576, -0.534]);
  spar(
    turret,
    p,
    [
      [-0.044, 0, 0.391, 0.313],
      [0.172, -0.091, 0.253, 0.225],
      [0.316, -0.069, 0.215, 0.224],
    ],
    p.team,
    p.slate
  );
  shell(
    turret,
    p,
    [
      [-0.248, 0.261, 0.237, 0.196],
      [-0.026, 0.271, 0.471, 0.207],
      [0.147, 0.258, 0.279, 0.131],
    ],
    p.white,
    p.glass,
    p.cyan
  );
  turret.addBox(0, 0.268, 0.152, 0.224, 0.066, 0.047, p.cyan);
  const radar = part('dish', [0, 0.374, -0.064], 'turret');
  radar.addPrism(0, 0.044, 0, 5, 0.061, 0.059, 0.129, p.ink);
  radar.addBox(0, 0.126, 0, 0.381, 0.069, 0.081, p.team);
  radar.addBox(0, 0.126, 0.041, 0.326, 0.032, 0.026, p.cyan);

  // The magazines translate sideways to separate their folded darts for launch.
  const deck = pair('pod', [0.372, 0.576, 0]);
  shell(
    deck,
    p,
    [
      [-0.729, 0, 0.304, 0.109],
      [-0.407, 0.027, 0.484, 0.173],
      [0.49, 0.027, 0.489, 0.173],
      [0.801, 0.008, 0.237, 0.134],
    ],
    p.carbon,
    p.team,
    p.white
  );
  for (const s of sides) deck.addBox(0.146 * s, 0.109, 0.044, 0.023, 0.018, 0.912, p.cyan);
  for (let i = 0; i < 3; i++) {
    const z = -0.33 + i * 0.351;
    deck.addPrism(0, 0.116, z, 6, 0.128, 0.141, 0.009, { ...p.ink, aspectZ: 1.15, capBottom: false });
    deck.addPrism(0, 0.144, z, 3, 0.124, 0.141, 0.058, {
      ...p.white,
      angleOffset: Math.PI / 2,
      aspectZ: 1.32,
      capBottom: false,
    });
    deck.addPrism(0, 0.181, z - 0.004, 3, 0.051, 0.078, 0.063, {
      ...p.team,
      angleOffset: Math.PI / 2,
      aspectZ: 1.68,
      capBottom: false,
    });
    deck.addBox(0, 0.176, z - 0.065, 0.102, 0.038, 0.047, p.strobe);
  }
  return finish();
}

export function apex(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'leviathan', 1.28);
  shell(
    body,
    p,
    [
      [-1.059, 0.371, 0.726, 0.44],
      [-0.532, 0.397, 1.724, 0.669],
      [0.262, 0.403, 1.809, 0.668],
      [1.023, 0.325, 1.204, 0.396],
      [1.254, 0.347, 0.281, 0.195],
    ],
    p.carbon,
    p.slate,
    p.cyan
  );
  const sponson = makeMesh();
  jet(sponson, p, [0.676, 0.379, -1.062], 0.497, 0.481, 1.174);
  shell(
    sponson,
    p,
    [
      [-0.764, 0.426, 0.302, 0.382, 0.786],
      [-0.268, 0.404, 0.546, 0.569, 0.853],
      [0.455, 0.396, 0.417, 0.478, 0.818],
      [1.094, 0.309, 0.152, 0.33, 0.591],
    ],
    p.team,
    p.carbon,
    p.cyan
  );
  shell(
    sponson,
    p,
    [
      [-0.373, 0.597, 0.299, 0.264, 0.83],
      [0.113, 0.587, 0.422, 0.292, 0.865],
      [0.743, 0.471, 0.235, 0.216, 0.734],
      [1.058, 0.394, 0.148, 0.142, 0.594],
    ],
    p.slate,
    p.white,
    p.gold
  );
  for (let i = 0; i < 3; i++) {
    const x = 0.821 - 0.033 * i;
    sponson.addBox(x, 0.708 - 0.029 * i, 0.25 + i * 0.127, 0.229, 0.054, 0.062, {
      ...(i === 0 ? p.team : p.ink),
      rot: [0.236, -0.208, 0],
    });
  }
  shell(
    sponson,
    p,
    [
      [0.357, 0.621, 0.248, 0.197, 0.271],
      [0.757, 0.569, 0.318, 0.182, 0.313],
      [1.217, 0.385, 0.084, 0.135, 0.11],
    ],
    p.white,
    p.carbon,
    p.ice
  );
  optic(sponson, p, [0.593, 0.32, 1.076], 0.104, p.cyan, p.gold);
  mirror(body, sponson);
  shell(
    body,
    p,
    [
      [0.349, 0.649, 0.663, 0.199],
      [0.719, 0.594, 0.383, 0.243],
      [1.096, 0.462, 0.163, 0.181],
    ],
    p.team,
    p.glass,
    p.cyan
  );
  const fin = pair('vent', [0.693, 0.584, -0.358]);
  foil(
    fin,
    p,
    [
      [-0.147, 0.005, 0.013, 0.91, 0.193],
      [0.116, 0.179, -0.134, 0.669, 0.168],
      [0.386, 0.354, -0.585, 0.219, 0.094],
    ],
    p.team,
    p.white,
    p.gold
  );
  foil(
    fin,
    p,
    [
      [0.022, 0.08, 0.169, 0.391, 0.117],
      [0.236, 0.133, -0.059, 0.314, 0.1],
      [0.363, 0.161, -0.271, 0.124, 0.04],
    ],
    p.slate,
    p.ice,
    p.white
  );
  body.addPrism(0, 0.718, -0.142, 8, 0.537, 0.609, 0.162, p.ink);
  body.addPrism(0, 0.784, -0.142, 8, 0.52, 0.546, 0.074, p.cyan);
  const turret = part('turret', [0, 0.806, -0.142]);
  shell(
    turret,
    p,
    [
      [-0.704, 0.111, 0.378, 0.198],
      [-0.262, 0.134, 1.123, 0.319],
      [0.201, 0.102, 0.941, 0.326],
      [0.372, 0.083, 0.388, 0.169],
    ],
    p.slate,
    p.carbon,
    p.team
  );
  const temple = makeMesh();
  spar(
    temple,
    p,
    [
      [0.052, 0.044, 0.392, 0.692, 0.197],
      [0.317, -0.013, 0.296, 0.564, 0.139],
      [0.614, -0.134, 0.16, 0.298, 0.096],
      [0.83, -0.24, 0.084, 0.076, 0.049],
    ],
    p.carbon,
    p.slate,
    p.cyan
  );
  spar(
    temple,
    p,
    [
      [0.124, 0.207, 0.174, 0.265, 0.293],
      [0.334, 0.08, 0.162, 0.25, 0.279],
      [0.499, -0.092, 0.059, 0.171, 0.232],
    ],
    p.white,
    p.team,
    p.gold
  );
  shell(
    temple,
    p,
    [
      [-0.617, 0.227, 0.106, 0.189, 0.339],
      [-0.246, 0.213, 0.246, 0.34, 0.472],
      [0.221, 0.156, 0.15, 0.181, 0.469],
    ],
    p.team,
    p.slate,
    p.ice
  );
  mirror(turret, temple);
  turret.addPrism(0, 0.218, 0.037, 6, 0.093, 0.093, 1.193, { ...p.gold, axis: 'x' });
  // Twin rails move with one yoke. The monolith in the gap carries the aura projector.
  const barrel = part('barrel', [0, 0.158, 0.119], 'turret');
  const rail = makeMesh();
  shell(
    rail,
    p,
    [
      [-0.387, 0.021, 0.246, 0.271, 0.539],
      [0.172, 0.021, 0.287, 0.269, 0.564],
      [0.637, 0.016, 0.136, 0.176, 0.501],
      [1.613, 0.014, 0.097, 0.136, 0.438],
    ],
    p.white,
    p.carbon,
    p.cyan
  );
  shell(
    rail,
    p,
    [
      [-0.16, 0.107, 0.212, 0.194, 0.561],
      [0.162, 0.112, 0.251, 0.18, 0.564],
      [0.504, 0.077, 0.133, 0.115, 0.515],
    ],
    p.team,
    p.slate,
    p.gold
  );
  shell(
    rail,
    p,
    [
      [1.153, 0.013, 0.119, 0.162, 0.47],
      [1.463, 0.015, 0.207, 0.221, 0.45],
      [1.826, 0.015, 0.132, 0.142, 0.421],
    ],
    p.slate,
    p.white,
    p.ice
  );
  rail.addBox(0.469, 0.107, 1.277, 0.201, 0.069, 0.087, p.accent);
  optic(rail, p, [0.421, 0.012, 1.806], 0.086, p.ice, p.gold);
  mirror(barrel, rail);
  const haloRing = part('ring', [0, 0.631, -0.129], 'turret');
  halo(haloRing, [0, 0, 0], 0.437, 0.059, 0.049, 16, p.gold, p.ice, p.cyan);
  for (let i = 0; i < 4; i++) {
    const x = Math.cos((i * Math.PI) / 2) * 0.411,
      z = Math.sin((i * Math.PI) / 2) * 0.411;
    haloRing.addPrism(x, 0, z, 4, 0.021, 0.071, 0.136, { ...p.cyan, angleOffset: 0 });
  }
  return finish();
}
