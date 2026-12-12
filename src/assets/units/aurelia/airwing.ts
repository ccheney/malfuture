import {
  bearing,
  canopy,
  crown,
  fairing,
  foil,
  hoop,
  lathe,
  lens,
  MeshBuilder,
  radial,
  rudders,
  shell,
  side,
  sides,
  spar,
  wake,
  type Forge,
  type Paint,
} from './fabrication.js';

/** Low twin-spar sports coupé with a panoramic windshield and a roof-mounted observer. */
function outrider(make: Forge) {
  const rig = make('scout', 0.65),
    { P, body, part, finish } = rig;
  fairing(
    body,
    0,
    [
      [-0.654, 0.249, 0.224, 0.312],
      [-0.374, 0.424, 0.148, 0.418],
      [0.263, 0.348, 0.148, 0.354],
      [0.684, 0.233, 0.221, 0.285],
    ],
    P.factionPanel,
    P.navy,
    P.navyDeep,
    P.gold
  );
  fairing(
    body,
    0,
    [
      [-0.617, 0.143, 0.298, 0.408],
      [-0.28, 0.313, 0.261, 0.476],
      [0.084, 0.275, 0.226, 0.446],
      [0.516, 0.239, 0.203, 0.347],
      [0.73, 0.182, 0.232, 0.289],
    ],
    P.pearl,
    P.silverPearl,
    P.navySlate,
    P.factionGold
  );
  canopy(body, P, 0, 0.388, -0.405, 0.377, 0.271, 0.173);
  for (const s of sides) {
    fairing(
      body,
      s * 0.286,
      [
        [-0.648, 0.113, 0.172, 0.366, s * 0.053],
        [-0.473, 0.156, 0.132, 0.469, s * 0.058],
        [-0.062, 0.098, 0.181, 0.351],
        [0.345, 0.144, 0.134, 0.388, s * 0.037],
        [0.676, 0.068, 0.223, 0.327, s * 0.009],
      ],
      P.pearlBright,
      P.factionPanel,
      P.navy,
      P.gold
    );
    fairing(
      body,
      s * 0.301,
      [
        [0.415, 0.108, 0.269, 0.384],
        [0.611, 0.089, 0.304, 0.349],
        [0.691, 0.059, 0.302, 0.333],
      ],
      P.navy,
      P.navySlate,
      P.navyDeep,
      P.solarisGlow
    );
    body.addBox(s * 0.292, 0.275, 0.666, 0.144, 0.035, 0.048, { ...P.solarisGlow, rot: [0, s * 0.25, 0] });
    body.addBox(s * 0.362, 0.205, -0.231, 0.057, 0.049, 0.545, { ...P.solarisSoft, rot: [0, -s * 0.29, -s * 0.24] });
    foil(
      body,
      s,
      [
        [0.201, 0.389, -0.652, -0.514, 0.058],
        [0.343, 0.464, -0.683, -0.503, 0.058],
        [0.537, 0.498, -0.707, -0.614, 0.031, P.factionGold],
      ],
      P.pearl,
      P.gold,
      P.navy
    );
  }
  rudders(rig, 0.364, 0.398, -0.492, 0.211, 0.184, 0.104);
  wake(rig, 0.341, 0.273, -0.641, 0.089, 0.148);
  const turret = part('turret', [0, 0.511, -0.203]);
  lathe(turret, 0, 0, 8, [
    [-0.056, 0.133],
    [0.028, 0.157, P.navy],
    [0.047, 0.15, P.gold],
    [0.119, 0.101, P.factionPanel],
  ]);
  turret.addBox(0, 0.071, 0.073, 0.151, 0.079, 0.143, P.navySlate);
  const barrel = part('barrel', [0, 0.063, 0.081], 'turret');
  for (const s of sides)
    lens(barrel, s * 0.053, 0, 5, [
      [0.021, 0.036],
      [0.131, 0.031, P.gold],
      [0.282, 0.023, P.navy],
      [0.291, 0.017, P.solarisGlow],
    ]);
  return finish();
}

/** Signature skimmer. Swept outer vanes and two long, separated rail lances
 * leave a flash of open ground through the fork at the nose. */
function valkyrie(make: Forge) {
  const rig = make('skimmer', 0.76),
    { P, body, part, finish } = rig;
  fairing(
    body,
    0,
    [
      [-0.823, 0.111, 0.242, 0.432],
      [-0.416, 0.364, 0.16, 0.466],
      [0.063, 0.384, 0.167, 0.426],
      [0.465, 0.248, 0.239, 0.387],
      [0.762, 0.046, 0.308, 0.349],
    ],
    P.pearlBright,
    P.factionPanel,
    P.navy,
    P.gold
  );
  for (const s of sides) {
    foil(
      body,
      s,
      [
        [0.145, 0.273, -0.654, 0.366, 0.183],
        [0.459, 0.335, -0.51, 0.224, 0.148],
        [0.574, 0.413, -0.556, 0.143, 0.103, P.factionGold],
      ],
      P.silverPearl,
      P.gold,
      P.navy
    );
    fairing(
      body,
      s * 0.501,
      [
        [-0.738, 0.063, 0.265, 0.418, s * 0.034],
        [-0.277, 0.141, 0.233, 0.483],
        [0.138, 0.129, 0.218, 0.449],
        [0.622, 0.053, 0.251, 0.336, -s * 0.053],
      ],
      P.factionPanel,
      P.pearl,
      P.navy,
      P.gold
    );
    const wing = part('wing' + side(s), [s * 0.536, 0.387, -0.223]);
    foil(
      wing,
      s,
      [
        [0, 0, -0.315, 0.281, 0.092],
        [0.143, 0.041, -0.367, 0.002, 0.077],
        [0.326, 0.119, -0.604, -0.481, 0.045, P.factionPanel],
        [0.362, 0.124, -0.644, -0.583, 0.026, P.gold],
      ],
      P.pearlBright,
      P.gold,
      P.navy
    );
    foil(
      wing,
      s,
      [
        [0.04, 0.001, 0.032, 0.259, 0.055],
        [0.174, 0.035, -0.021, 0.105, 0.037],
        [0.283, 0.061, -0.148, -0.105, 0.034, P.gold],
      ],
      P.pearlBright,
      P.gold,
      P.navySlate
    );
  }
  wake(rig, 0.532, 0.33, -0.732, 0.053, 0.245);
  bearing(body, P, 0.493, 0.312, -0.047);
  const turret = part('turret', [0, 0.492, -0.047]);
  fairing(
    turret,
    0,
    [
      [-0.522, 0.104, -0.035, 0.08],
      [-0.207, 0.29, -0.041, 0.162],
      [0.079, 0.313, -0.037, 0.118],
      [0.351, 0.112, 0.021, 0.079],
    ],
    P.pearl,
    P.gold,
    P.navy,
    P.factionPanel
  );
  canopy(turret, P, 0, 0.111, -0.373, 0.199, 0.167, 0.142);
  const barrel = part('barrel', [0, 0.079, 0.084], 'turret');
  for (const s of sides) {
    fairing(
      barrel,
      s * 0.263,
      [
        [-0.296, 0.068, -0.066, 0.052],
        [0.088, 0.123, -0.084, 0.108],
        [0.339, 0.084, -0.047, 0.092],
        [0.619, 0.047, -0.049, 0.037],
      ],
      P.factionPanel,
      P.pearl,
      P.navy,
      P.factionGold
    );
    lens(barrel, s * 0.263, 0, 6, [
      [0.522, 0.044],
      [0.773, 0.037, P.solarisSoft],
      [0.789, 0.057, P.gold],
      [0.994, 0.031, P.navy],
      [1.01, 0.023, P.solarisGlow],
    ]);
    for (const d of sides)
      barrel.addBox(s * 0.263 + d * 0.041, 0, 0.719, 0.022, 0.059, 0.456, { ...P.gold, rot: [0, -d * 0.049, 0] });
  }
  return finish();
}

function impeller(rotor: MeshBuilder, P: Paint, s: number) {
  const blade = new MeshBuilder();
  foil(
    blade,
    s,
    [
      [0.029, 0, -0.016, 0.046, 0.029],
      [0.163, 0, -0.075, 0.021, 0.024],
      [0.225, 0.012, -0.079, -0.017, 0.018, P.gold],
    ],
    P.silverPearl,
    P.pearlBright,
    P.navy
  );
  radial(rotor, blade, 5);
  lathe(rotor, 0, 0, 8, [
    [-0.064, 0.069],
    [0.016, 0.079, P.navy],
    [0.052, 0.063, P.gold],
    [0.076, 0.033, P.solarisGlow],
  ]);
}

function seraph(make: Forge) {
  const rig = make('gunship', 0.78),
    { P, body, part, finish } = rig;
  fairing(
    body,
    0,
    [
      [-0.872, 0.071, 0.441, 0.538],
      [-0.491, 0.179, 0.346, 0.625],
      [-0.061, 0.307, 0.327, 0.672],
      [0.441, 0.241, 0.304, 0.599],
      [0.891, 0.083, 0.41, 0.466],
    ],
    P.pearl,
    P.silverPearl,
    P.navy,
    P.factionGold
  );
  canopy(body, P, 0, 0.524, -0.176, 0.678, 0.22, 0.271);
  for (const s of sides) {
    // The wing roots tie into a fixed duct. Only the hub and vanes counter-rotate.
    foil(
      body,
      s,
      [
        [0.14, 0.49, -0.575, 0.362, 0.179],
        [0.348, 0.571, -0.303, 0.215, 0.137],
        [0.622, 0.594, -0.234, 0.061, 0.088, P.factionPanel],
      ],
      P.pearlBright,
      P.gold,
      P.navy
    );
    fairing(
      body,
      s * 0.288,
      [
        [-0.662, 0.086, 0.463, 0.626],
        [-0.318, 0.117, 0.449, 0.659],
        [0.308, 0.05, 0.422, 0.503],
      ],
      P.factionPanel,
      P.pearl,
      P.navy,
      P.gold
    );
    const duct = new MeshBuilder();
    lathe(
      duct,
      0,
      0,
      12,
      [
        [0.422, 0.277],
        [0.527, 0.307, P.navy],
        [0.646, 0.323, P.pearl],
        [0.675, 0.297, P.gold],
        [0.675, 0.258, P.factionPanel],
        [0.526, 0.256, P.navy],
        [0.455, 0.253, P.solarisSoft],
        [0.422, 0.277, P.goldDeep],
      ],
      false
    );
    duct.addBox(0, 0.481, 0, 0.045, 0.053, 0.537, P.goldDeep);
    duct.addPrism(0, 0.525, 0, 7, 0.061, 0.087, 0.177, P.navy);
    body.merge(duct, s * 0.82, 0, -0.04);
    impeller(part('rotor' + side(s), [s * 0.82, 0.64, -0.04]), P, s);
    foil(
      body,
      s,
      [
        [0.054, 0.483, -0.836, -0.442, 0.11],
        [0.33, 0.568, -0.779, -0.584, 0.067],
        [0.481, 0.613, -0.884, -0.775, 0.042, P.factionGold],
      ],
      P.pearl,
      P.gold,
      P.navy
    );
  }
  rudders(rig, 0.29, 0.54, -0.66, 0.249, 0.193, 0.12);
  wake(rig, 0.292, 0.53, -0.661, 0.078, 0.213);
  const turret = part('turret', [0, 0.334, 0.406]);
  lathe(turret, 0, 0, 8, [
    [-0.137, 0.096],
    [-0.076, 0.174, P.factionPanel],
    [0.011, 0.172, P.gold],
    [0.092, 0.126, P.navy],
  ]);
  const barrel = part('barrel', [0, -0.045, 0.059], 'turret');
  for (const s of sides)
    lens(barrel, 0.086 * s, 0, 6, [
      [0.028, 0.058],
      [0.156, 0.061, P.navy],
      [0.238, 0.05, P.gold],
      [0.413, 0.031, P.navySlate],
      [0.423, 0.023, P.solarisGlow],
    ]);
  return finish();
}

/** Narrow launch decks open away from the traffic-control tower. */
function regent(make: Forge) {
  const rig = make('swarmer', 0.85),
    { P, body, part, finish } = rig;
  fairing(
    body,
    0,
    [
      [-0.793, 0.251, 0.217, 0.467],
      [-0.427, 0.483, 0.138, 0.516],
      [0.287, 0.461, 0.14, 0.491],
      [0.826, 0.151, 0.29, 0.431],
    ],
    P.factionPanel,
    P.silverPearl,
    P.navy,
    P.gold
  );
  for (const s of sides) {
    fairing(
      body,
      s * 0.292,
      [
        [-0.779, 0.085, 0.206, 0.332],
        [-0.523, 0.153, 0.136, 0.359],
        [0.298, 0.151, 0.172, 0.354],
        [0.769, 0.068, 0.291, 0.369, -s * 0.073],
      ],
      P.navySlate,
      P.solarisSoft,
      P.navyDeep
    );
  }
  wake(rig, 0.292, 0.266, -0.768, 0.071, 0.206);
  bearing(body, P, 0.526, 0.376);
  const turret = part('turret', [0, 0.526, 0]);
  fairing(
    turret,
    0,
    [
      [-0.525, 0.131, -0.038, 0.17],
      [-0.137, 0.284, -0.027, 0.265],
      [0.239, 0.253, -0.035, 0.177],
      [0.632, 0.102, -0.023, 0.011],
    ],
    P.pearl,
    P.factionPanel,
    P.navy,
    P.gold
  );
  shell(turret, 0, -0.133, 0.086, [
    [0.119, 0.481, 0.571],
    [0.311, 0.412, 0.438, P.pearl],
    [0.433, 0.517, 0.524, P.navy],
    [0.475, 0.499, 0.513, P.gold],
    [0.544, 0.374, 0.385, P.pearlBright],
  ]);
  crown(turret, P, 0.539, -0.133, 0.151);
  const ring = part('ring', [0, 0.728, -0.133], 'turret');
  hoop(ring, 0.222, 0.05, 0.037, P.factionGold, 0, 0, 12);
  for (const s of sides) {
    ring.addBox(s * 0.199, 0, 0, 0.084, 0.076, 0.074, P.solarisGlow);
    turret.addBox(s * 0.267, 0.073, 0, 0.322, 0.133, 0.467, P.goldDeep);
    const pod = part('pod' + side(s), [s * 0.438, 0.076, 0], 'turret');
    fairing(
      pod,
      0,
      [
        [-0.689, 0.134, -0.131, 0.042],
        [-0.389, 0.199, -0.117, 0.061],
        [0.416, 0.196, -0.129, 0.067],
        [0.724, 0.121, -0.056, 0.118],
      ],
      P.navyDeep,
      P.factionPanel,
      P.navySlate
    );
    for (const d of sides) {
      fairing(
        pod,
        d * 0.147,
        [
          [-0.671, 0.048, -0.082, 0.113],
          [-0.432, 0.057, -0.041, 0.162],
          [0.462, 0.054, -0.044, 0.129],
          [0.713, 0.033, -0.027, 0.164, -d * 0.049],
        ],
        P.pearlBright,
        P.gold,
        P.navy
      );
      pod.addBox(d * 0.089, 0.068, 0.005, 0.023, 0.029, 1.177, P.runway);
    }
    for (const z of [-0.374, 0.016, 0.402]) {
      // Folded interceptors lined up above the catapults.
      fairing(
        pod,
        0,
        [
          [z - 0.122, 0.051, 0.074, 0.136],
          [z - 0.076, 0.116, 0.068, 0.157],
          [z + 0.143, 0.014, 0.097, 0.127],
        ],
        P.factionPanel,
        P.silverPearl,
        P.gold,
        P.solarisGlow
      );
    }
    spar(
      pod,
      [
        [-0.028, s * 0.149, -0.475, 0.071, 0.311],
        [0.196, s * 0.177, -0.5, 0.061, 0.247],
        [0.369, s * 0.215, -0.608, 0.034, 0.122, P.factionGold],
      ],
      P.pearl,
      P.gold
    );
  }
  return finish();
}

export function airWing(make: Forge) {
  return { scout: outrider(make), skimmer: valkyrie(make), gunship: seraph(make), swarmer: regent(make) };
}
