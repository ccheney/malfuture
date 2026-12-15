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

// A fork of optical glass with a row of diamond berths floating in the gap.
export function shardspine(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'logistics', 0.86);
  const runner = makeMesh();
  shell(
    runner,
    p,
    [
      [-0.996, 0.238, 0.086, 0.087, 0.566],
      [-0.611, 0.182, 0.381, 0.304, 0.514],
      [-0.229, 0.154, 0.339, 0.283, 0.467],
      [0.649, 0.142, 0.234, 0.174, 0.361],
      [1.146, 0.161, 0.076, 0.073, 0.304],
    ],
    p.team,
    p.glass,
    p.flow
  );
  shell(
    runner,
    p,
    [
      [-0.812, 0.252, 0.124, 0.154, 0.513],
      [-0.275, 0.287, 0.314, 0.2, 0.452],
      [0.256, 0.211, 0.171, 0.147, 0.383],
      [0.969, 0.168, 0.041, 0.129, 0.332],
    ],
    p.carbon,
    p.slate,
    p.ice
  );
  jet(runner, p, [0.464, 0.143, -0.918], 0.31, 0.17, 0.494);
  foil(
    runner,
    p,
    [
      [0, 0.253, -0.59, 0.373, 0.199],
      [0.598, 0.221, -0.516, 0.464, 0.19],
      [0.846, 0.184, -0.766, 0.206, 0.091],
    ],
    p.slate,
    p.gold,
    p.cyan
  );
  mirror(body, runner);
  spar(
    body,
    p,
    [
      [0.134, -0.493, 0.234, 0.474],
      [0.429, -0.676, 0.106, 0.311],
      [0.802, -0.833, 0.056, 0.073],
    ],
    p.ink,
    p.team,
    p.cyan
  );
  for (let i = 0; i < 3; i++) {
    body.addBox(0, 0.387, -0.591 - 0.046 * i, 0.104, 0.044, 0.026, p.flow);
  }
  const fins = pair('fin', [0.655, 0.234, -0.54]);
  spar(
    fins,
    p,
    [
      [-0.082, 0, 0.122, 0.213],
      [0.133, -0.136, 0.116, 0.174, 0.087],
      [0.297, -0.286, 0.021, 0.075, 0.147],
    ],
    p.team,
    p.carbon,
    p.cyan
  );
  const beds = part('core', [0, 0.283, 0.163]);
  for (const i of [-1, 0, 1]) {
    const z = i * 0.405;
    beds.addPrism(0, 0, z, 4, 0.201, 0.147, 0.121, { ...p.ink, angleOffset: 0 });
    beds.addPrism(0, 0.069, z, 4, 0.132, 0.183, 0.039, { ...p.cyan, angleOffset: 0 });
    beds.addPrism(0, 0.089, z, 4, 0.117, 0.127, 0.017, { ...p.glass, angleOffset: 0 });
    beds.addBox(0, 0.101, z, 0.052, 0.012, 0.119, p.strobe);
  }
  return finish();
}

export function apex(kit: Kit) {
  const { p, body, part, finish } = frame(kit, 'leviathan', 1.28);
  // Two disconnected crescent keels curl inwards at the tips, away from the
  // orbital path of the central prisms. Keep the negative space visible from above.
  const arc = makeMesh();
  shell(
    arc,
    p,
    [
      [-1.269, 0.34, 0.122, 0.124, 0.188],
      [-1.05, 0.381, 0.491, 0.315, 0.54],
      [-0.549, 0.402, 0.512, 0.605, 0.902],
      [0.087, 0.391, 0.533, 0.487, 1.017],
      [0.636, 0.359, 0.442, 0.469, 0.879],
      [1.024, 0.284, 0.351, 0.298, 0.511],
      [1.35, 0.316, 0.095, 0.105, 0.123],
    ],
    p.carbon,
    p.slate,
    p.flow
  );
  shell(
    arc,
    p,
    [
      [-1.202, 0.466, 0.106, 0.112, 0.352],
      [-0.698, 0.664, 0.393, 0.216, 0.824],
      [0.025, 0.668, 0.328, 0.241, 0.955],
      [0.679, 0.559, 0.197, 0.234, 0.819],
      [1.183, 0.383, 0.083, 0.134, 0.356],
    ],
    p.team,
    p.ink,
    p.cyan
  );
  spar(
    arc,
    p,
    [
      [0.472, -0.162, 0.478, 1.216, 0.987],
      [0.832, -0.246, 0.348, 0.989, 1.099],
      [1.267, -0.337, 0.214, 0.713, 0.989],
      [1.582, -0.39, 0.141, 0.416, 0.774],
      [1.767, -0.428, 0.053, 0.165, 0.517],
    ],
    p.carbon,
    p.slate,
    p.flow
  );
  jet(arc, p, [0.731, 0.445, -0.983], 0.27, 0.264, 0.572);
  optic(arc, p, [0.546, 0.348, 1.064], 0.077, p.ice, p.accent);
  mirror(body, arc);
  halo(body, [0, 0.431, 0], 0.808, 0.087, 0.126, 24, p.team, p.flow, p.ink);
  const orbit = part('crystal', [0, 0.735, 0]);
  halo(orbit, [0, 0, 0], 0.619, 0.172, 0.126, 18, p.ink, p.ice, p.glass);
  for (let i = 0; i < 3; i++) {
    const a = (i * 2 * Math.PI) / 3;
    const pillar = makeMesh();
    spar(
      pillar,
      p,
      [
        [0, 0.545, 0.237, 0.284],
        [0.153, 0.584, 0.271, 0.247],
        [0.912, 0.647, 0.153, 0.174],
        [1.349, 0.547, 0.114, 0.102],
        [1.57, 0.419, 0.049, 0.047],
      ],
      p.glass,
      p.ink,
      p.cyan
    );
    pillar.addPrism(0, 0.189, 0.581, 6, 0.159, 0.162, 0.05, p.gold);
    pillar.addPrism(0, 1.298, 0.574, 6, 0.078, 0.103, 0.047, p.ice);
    orbit.merge(pillar, 0, 0, 0, 0, a);
  }
  halo(orbit, [0, 1.021, 0], 0.495, 0.038, 0.039, 18, p.gold, p.ice, p.blue);
  const cell = part('sealedCore', [0, 2.1, 0]);
  cell.addPrism(0, 0.13, 0, 5, 0.033, 0.28, 0.27, p.carbon);
  cell.addPrism(0, -0.157, 0, 5, 0.28, 0.02, 0.304, p.ink);
  halo(cell, [0, 0, 0], 0.266, 0.045, 0.051, 10, p.steel, p.ink, p.slate);
  return finish();
}
