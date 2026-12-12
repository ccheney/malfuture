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
  type Craft,
  type Forge,
} from './fabrication.js';

/** A braced quartet of climbing legs on the Archon, taller digitigrade legs
 * on the Arbitrator. Feet stay near the sagittal plane of the pivot throughout
 * the stride while the gold kneecaps stand out beyond the hull. */
function strut({ P, part }: Craft, s: number, rear = false, tall = false) {
  const d = rear ? -1 : 1,
    y = tall ? 0.71 : 0.549,
    x = tall ? 0.162 : 0.341,
    a = tall ? 0.342 : 0.262,
    k = tall ? 0.181 : 0.127;
  const leg = part((rear ? 'legRear' : 'leg') + side(s), [s * x, y, tall ? 0 : d * 0.456]);
  spar(
    leg,
    [
      [-y + 0.049, s * a, -d * 0.016, 0.117, 0.143],
      [-y + 0.152, s * a, -d * 0.047, 0.169, 0.157],
      [-y * 0.57, s * (a + 0.029), d * 0.056, 0.144, 0.152, P.pearl],
      [-y * 0.346, s * (a + 0.069), d * k, 0.197, 0.196, P.gold],
      [-y * 0.116, s * 0.147, d * 0.02, 0.164, 0.23, P.pearlBright],
      [0.061, 0, 0, 0.151, 0.171],
    ],
    P.navy
  );
  spar(
    leg,
    [
      [-y + 0.106, s * a, 0.028, 0.105, 0.076],
      [-y * 0.581, s * (a + 0.032), d * 0.093, 0.125, 0.134],
      [-y * 0.416, s * (a + 0.047), d * (k + 0.038), 0.17, 0.071, P.silverPearl],
    ],
    P.factionPanel
  );
  fairing(
    leg,
    s * a,
    [
      [-0.183, 0.068, -y, -y + 0.056],
      [-0.071, 0.119, -y, -y + 0.123],
      [0.074, 0.132, -y, -y + 0.113],
      [0.2, 0.061, -y, -y + 0.038],
    ],
    P.pearl,
    P.silverPearl,
    P.navyDeep,
    P.gold
  );
  leg.addPrism(s * (a + 0.085), -y * 0.346, d * k, 7, 0.114, 0.114, 0.164, { ...P.factionGold, axis: 'x' });
  leg.addPrism(s * (a + 0.167), -y * 0.346, d * k, 6, 0.061, 0.061, 0.033, { ...P.navy, axis: 'x' });
}

function archon(make: Forge) {
  const rig = make('siege', 0.94),
    { P, body, part, finish } = rig;
  fairing(
    body,
    0,
    [
      [-0.712, 0.243, 0.333, 0.606],
      [-0.462, 0.45, 0.313, 0.717],
      [0.254, 0.437, 0.299, 0.675],
      [0.681, 0.297, 0.442, 0.631],
    ],
    P.pearl,
    P.silverPearl,
    P.navy,
    P.factionGold
  );
  canopy(body, P, 0, 0.519, 0.367, 0.702, 0.234, 0.157);
  for (const s of sides) {
    strut(rig, s);
    strut(rig, s, true);
    fairing(
      body,
      s * 0.36,
      [
        [-0.64, 0.104, 0.428, 0.616],
        [-0.357, 0.182, 0.409, 0.713],
        [0.327, 0.143, 0.401, 0.706],
        [0.633, 0.123, 0.442, 0.598],
      ],
      P.factionPanel,
      P.pearl,
      P.navy,
      P.gold
    );
  }
  bearing(body, P, 0.758, 0.384, -0.101);
  const turret = part('turret', [0, 0.749, -0.101]);
  shell(turret, 0, -0.183, 0.115, [
    [-0.048, 0.679, 0.885],
    [0.144, 0.776, 0.931, P.navy],
    [0.211, 0.715, 0.869, P.factionGold],
    [0.261, 0.575, 0.796, P.pearlBright],
  ]);
  for (const s of sides) {
    fairing(
      turret,
      s * 0.261,
      [
        [-0.627, 0.094, 0.043, 0.279],
        [-0.315, 0.126, 0.048, 0.402],
        [0.121, 0.125, 0.051, 0.331],
        [0.386, 0.054, 0.023, 0.131],
      ],
      P.factionPanel,
      P.pearl,
      P.navy,
      P.gold
    );
    turret.addPrism(s * 0.298, 0.181, 0.086, 8, 0.127, 0.127, 0.203, { ...P.gold, axis: 'x' });
    turret.addPrism(s * 0.404, 0.181, 0.086, 6, 0.082, 0.082, 0.037, { ...P.solarisSoft, axis: 'x' });
  }
  // A permanent upward rake makes the artillery silhouette unambiguous even
  // while idle. Recoil and elevation are relative to the trunnion.
  const barrel = part('barrel', [0, 0.183, 0.09], 'turret'),
    tube = new MeshBuilder();
  lens(tube, 0, 0, 8, [
    [-0.303, 0.178],
    [0.166, 0.184, P.navySlate],
    [0.273, 0.153, P.gold],
    [0.413, 0.117, P.solarisSoft],
    [0.811, 0.125, P.navy],
    [0.917, 0.172, P.gold],
    [1.127, 0.169, P.factionPanel],
    [1.153, 0.158, P.goldDeep],
    [1.153, 0.11, P.gold],
    [1.051, 0.102, P.navyDeep],
  ]);
  fairing(
    tube,
    0,
    [
      [0.21, 0.081, 0.047, 0.156],
      [0.547, 0.151, 0.014, 0.187],
      [0.864, 0.114, 0.045, 0.139],
    ],
    P.pearl,
    P.factionPanel,
    P.navy,
    P.gold
  );
  barrel.merge(tube, 0, 0, 0, -0.33);
  return finish();
}

function arbitrator(make: Forge) {
  const rig = make('empwalker', 0.8),
    { P, body, part, finish } = rig;
  shell(
    body,
    0,
    0,
    0.141,
    [
      [0.479, 0.458, 0.367],
      [0.624, 0.692, 0.499, P.navy],
      [0.689, 0.664, 0.476, P.gold],
      [0.754, 0.552, 0.404, P.pearl],
    ],
    P.navyDeep
  );
  for (const s of sides) strut(rig, s, false, true);
  bearing(body, P, 0.791, 0.299);
  const turret = part('turret', [0, 0.79, 0]);
  fairing(
    turret,
    0,
    [
      [-0.434, 0.149, -0.009, 0.221],
      [-0.214, 0.345, -0.046, 0.357],
      [0.134, 0.332, -0.038, 0.306],
      [0.327, 0.211, 0.06, 0.205],
    ],
    P.factionPanel,
    P.silverPearl,
    P.navy,
    P.gold
  );
  for (const s of sides) {
    // High sweeping prongs isolate the field from the crew compartment.
    spar(
      turret,
      [
        [-0.061, s * 0.243, 0.004, 0.129, 0.313],
        [0.212, s * 0.399, -0.017, 0.168, 0.314],
        [0.478, s * 0.372, -0.034, 0.129, 0.171, P.factionPanel],
        [0.639, s * 0.285, -0.062, 0.067, 0.117, P.gold],
      ],
      P.pearl,
      P.gold
    );
    turret.addBox(s * 0.417, 0.221, 0.144, 0.085, 0.094, 0.069, P.solarisGlow);
  }
  const core = part('core', [0, 0.428, -0.059], 'turret');
  lathe(core, 0, 0, 8, [
    [-0.206, 0.014],
    [-0.089, 0.121, P.solarisSoft],
    [0.032, 0.153, P.solarisGlow],
    [0.146, 0.08, P.solarisSoft],
    [0.209, 0.017, P.solarisGlow],
  ]);
  const ring = part('ring', [0, 0.501, -0.064], 'turret');
  hoop(ring, 0.258, 0.041, 0.034, P.gold, 0, 0, 12);
  const clip = new MeshBuilder();
  clip.addBox(0.238, 0, 0, 0.077, 0.079, 0.113, P.factionPanel);
  radial(ring, clip, 3);
  const barrel = part('barrel', [0, 0.162, 0.216], 'turret');
  lens(barrel, 0, 0, 8, [
    [-0.056, 0.162],
    [0.117, 0.167, P.navy],
    [0.179, 0.186, P.gold],
    [0.218, 0.145, P.factionPanel],
    [0.228, 0.096, P.navy],
    [0.273, 0.049, P.solarisGlow],
  ]);
  for (const s of sides) {
    foil(
      barrel,
      s,
      [
        [0.103, 0, 0.024, 0.215, 0.12],
        [0.209, 0.039, 0.082, 0.283, 0.066],
        [0.224, 0.041, 0.253, 0.384, 0.047, P.gold],
      ],
      P.pearl,
      P.gold,
      P.navy
    );
  }
  return finish();
}

/** The flagship carries a miniature version of the Citadel crown above its
 * bridge. The whole upper deck slews as one, keeping both broadside batteries
 * and the field generator clear of each other at every heading. */
function sovereign(make: Forge) {
  const rig = make('leviathan', 1.28),
    { P, body, part, finish } = rig;
  fairing(
    body,
    0,
    [
      [-1.21, 0.487, 0.293, 0.521],
      [-0.793, 0.816, 0.147, 0.603],
      [0.229, 0.79, 0.133, 0.683],
      [0.961, 0.537, 0.172, 0.561],
      [1.277, 0.247, 0.273, 0.444],
    ],
    P.factionPanel,
    P.silverPearl,
    P.navy,
    P.gold
  );
  fairing(
    body,
    0,
    [
      [0.253, 0.392, 0.366, 0.686],
      [0.748, 0.451, 0.328, 0.697],
      [1.019, 0.297, 0.281, 0.599],
      [1.353, 0.102, 0.301, 0.423],
    ],
    P.pearlBright,
    P.factionPanel,
    P.navy,
    P.factionGold
  );
  canopy(body, P, 0, 0.597, 0.52, 1.088, 0.289, 0.146);
  for (const s of sides) {
    const x = s * 0.759;
    fairing(
      body,
      x,
      [
        [-1.144, 0.157, 0.225, 0.483],
        [-0.65, 0.265, 0.137, 0.52],
        [0.321, 0.211, 0.148, 0.476],
        [0.898, 0.193, 0.231, 0.438, -s * 0.042],
        [1.267, 0.064, 0.316, 0.376, -s * 0.228],
      ],
      P.navy,
      P.solarisSoft,
      P.navyDeep
    );
    fairing(
      body,
      x,
      [
        [-1.132, 0.198, 0.319, 0.62],
        [-0.917, 0.253, 0.306, 0.724],
        [-0.118, 0.269, 0.271, 0.613],
        [0.228, 0.164, 0.308, 0.518],
      ],
      P.factionPanel,
      P.pearl,
      P.navy,
      P.gold
    );
    fairing(
      body,
      x,
      [
        [0.155, 0.168, 0.321, 0.579],
        [0.537, 0.254, 0.263, 0.669],
        [0.976, 0.176, 0.289, 0.581, -s * 0.064],
        [1.313, 0.063, 0.348, 0.427, -s * 0.214],
      ],
      P.pearl,
      P.silverPearl,
      P.navy,
      P.factionGold
    );
    for (let i = 0; i < 4; i++) {
      body.addBox(x, 0.666 + 0.016 * i, -0.519 - i * 0.117, 0.272, 0.035, 0.047, {
        ...P.navySlate,
        rot: [0.127, 0, 0],
      });
    }
    foil(
      body,
      s,
      [
        [0.471, 0.426, -1.115, -0.217, 0.181],
        [0.963, 0.556, -1.008, -0.423, 0.106],
        [1.169, 0.632, -1.169, -0.944, 0.077, P.gold],
      ],
      P.pearl,
      P.factionGold,
      P.navy
    );
    fairing(
      body,
      s * 0.981,
      [
        [-1.267, 0.068, 0.613, 0.766, s * 0.137],
        [-0.935, 0.077, 0.534, 0.734],
        [0.009, 0.068, 0.402, 0.523, -s * 0.087],
      ],
      P.factionPanel,
      P.pearl,
      P.gold,
      P.solarisGlow
    );
  }
  wake(rig, 0.757, 0.461, -1.127, 0.157, 0.267);
  rudders(rig, 0.874, 0.657, -0.847, 0.307, 0.346, 0.214);
  bearing(body, P, 0.749, 0.578, -0.185);
  const turret = part('turret', [0, 0.746, -0.185]);
  shell(
    turret,
    0,
    -0.084,
    0.244,
    [
      [-0.019, 1.032, 1.179],
      [0.149, 1.239, 1.316, P.navy],
      [0.193, 1.254, 1.312, P.gold],
      [0.338, 1.069, 1.146, P.pearl],
      [0.389, 0.901, 1.083, P.factionPanel],
    ],
    P.navyDeep
  );
  shell(turret, 0, -0.201, 0.129, [
    [0.338, 0.819, 0.791],
    [0.486, 0.683, 0.713, P.factionPanel],
    [0.559, 0.766, 0.781, P.navy],
    [0.591, 0.779, 0.79, P.gold],
    [0.686, 0.551, 0.613, P.pearlBright],
  ]);
  const barrel = part('barrel', [0, 0.247, 0.334], 'turret');
  for (const s of sides) {
    const x = s * 0.413;
    fairing(
      turret,
      x,
      [
        [-0.93, 0.097, 0.089, 0.413],
        [-0.581, 0.196, 0.031, 0.429],
        [-0.034, 0.236, 0.01, 0.394],
        [0.341, 0.174, 0.064, 0.352],
        [0.613, 0.097, 0.111, 0.249],
      ],
      P.pearl,
      P.factionPanel,
      P.navy,
      P.gold
    );
    spar(
      turret,
      [
        [0.227, s * 0.437, -0.329, 0.141, 0.227],
        [0.489, s * 0.463, -0.282, 0.123, 0.189],
        [0.766, s * 0.301, -0.221, 0.081, 0.149, P.gold],
      ],
      P.factionGold,
      P.goldDeep
    );
    fairing(
      turret,
      s * 0.14,
      [
        [0.028, 0.058, 0.314, 0.476],
        [0.236, 0.111, 0.293, 0.467],
        [0.552, 0.062, 0.194, 0.318],
      ],
      P.factionPanel,
      P.gold,
      P.navy,
      P.solarisGlow
    );
    lens(barrel, x, 0, 8, [
      [0.021, 0.125],
      [0.311, 0.151, P.navy],
      [0.394, 0.128, P.gold],
      [0.619, 0.099, P.solarisSoft],
      [1.182, 0.098, P.navySlate],
      [1.34, 0.161, P.gold],
      [1.565, 0.154, P.factionPanel],
      [1.597, 0.133, P.gold],
      [1.597, 0.094, P.solarisGlow],
      [1.526, 0.083, P.navyDeep],
    ]);
    fairing(
      barrel,
      x,
      [
        [0.472, 0.093, 0.024, 0.098],
        [0.727, 0.146, -0.04, 0.142],
        [1.047, 0.132, -0.02, 0.131],
        [1.317, 0.087, 0.014, 0.089],
      ],
      P.pearl,
      P.factionPanel,
      P.navy,
      P.gold
    );
    for (const d of sides)
      barrel.addBox(x + d * 0.137, 0.011, 0.914, 0.037, 0.101, 0.641, { ...P.gold, rot: [0, -d * 0.058, 0] });
  }
  crown(turret, P, 0.678, -0.229, 0.243);
  const ring = part('ring', [0, 0.873, -0.228], 'turret');
  lathe(
    ring,
    0,
    0,
    16,
    [
      [-0.034, 0.347],
      [-0.016, 0.347, P.gold],
      [0.017, 0.347, P.conduit],
      [0.043, 0.347, P.gold],
      [0.043, 0.284, P.factionGold],
      [-0.034, 0.284, P.solarisSoft],
      [-0.034, 0.347, P.goldDeep],
    ],
    false
  );
  const jewel = new MeshBuilder();
  jewel.addBox(0.317, 0, 0, 0.097, 0.109, 0.096, P.pearlBright);
  jewel.addBox(0.317, 0.063, 0, 0.055, 0.023, 0.052, P.solarisGlow);
  radial(ring, jewel, 4);
  const core = part('core', [0, 0.912, -0.228], 'turret');
  lathe(core, 0, 0, 6, [
    [-0.204, 0.012],
    [-0.027, 0.142, P.solarisSoft],
    [0.045, 0.127, P.solarisGlow],
    [0.212, 0.014, P.solarisSoft],
  ]);
  return finish();
}

export function heavy(make: Forge) {
  return { siege: archon(make), empwalker: arbitrator(make), leviathan: sovereign(make) };
}
