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
  rudders,
  runners,
  shell,
  side,
  sides,
  spar,
  wake,
  type Forge,
} from './fabrication.js';

/** The Centurion has a low, broad prow with four independent armoured shoes. */
function centurion(make: Forge) {
  const rig = make('tank', 0.82),
    { P, body, part, finish } = rig;
  fairing(
    body,
    0,
    [
      [-0.834, 0.32, 0.259, 0.462],
      [-0.461, 0.514, 0.13, 0.539],
      [0.174, 0.46, 0.131, 0.521],
      [0.683, 0.327, 0.233, 0.413],
      [0.81, 0.151, 0.313, 0.321],
    ],
    P.factionPanel,
    P.silverPearl,
    P.navy,
    P.gold
  );
  for (const s of sides) {
    const x = s * 0.46;
    fairing(
      body,
      x,
      [
        [-0.753, 0.128, 0.212, 0.373],
        [-0.51, 0.177, 0.137, 0.412],
        [0.533, 0.193, 0.137, 0.382],
        [0.829, 0.108, 0.226, 0.303],
      ],
      P.navy,
      P.solarisSoft,
      P.navy
    );
    fairing(
      body,
      x,
      [
        [-0.814, 0.16, 0.261, 0.476],
        [-0.514, 0.23, 0.224, 0.588],
        [-0.037, 0.174, 0.229, 0.506],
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
        [0.021, 0.183, 0.234, 0.469],
        [0.21, 0.227, 0.228, 0.535],
        [0.489, 0.211, 0.241, 0.503],
        [0.808, 0.174, 0.245, 0.387],
        [0.923, 0.08, 0.253, 0.311, -s * 0.063, P.factionGold],
      ],
      P.pearlBright,
      P.silverPearl,
      P.navy,
      P.factionPanel
    );
    body.addBox(x, 0.398, -0.045, 0.327, 0.096, 0.191, { ...P.gold, rot: [0.17, 0, 0] });
    for (let i = 0; i < 3; i++)
      body.addBox(x, 0.541 + 0.017 * i, -0.283 - 0.091 * i, 0.195, 0.022, 0.045, {
        ...P.navySlate,
        rot: [0.164, 0, 0],
      });
    body.addBox(x - 0.042 * s, 0.28, 0.916, 0.084, 0.034, 0.027, P.solarisGlow);
  }
  wake(rig, 0.456, 0.35, -0.809, 0.123, 0.193);
  bearing(body, P, 0.584, 0.368, -0.128);
  const turret = part('turret', [0, 0.578, -0.128]);
  shell(turret, 0, -0.044, 0.157, [
    [-0.025, 0.737, 0.768],
    [0.111, 0.891, 0.813, P.navy],
    [0.152, 0.883, 0.803, P.gold],
    [0.286, 0.699, 0.623, P.pearl],
    [0.303, 0.533, 0.519, P.factionPanel],
  ]);
  crown(turret, P, 0.304, -0.133, 0.154);
  for (const s of sides) {
    fairing(
      turret,
      s * 0.239,
      [
        [-0.503, 0.068, 0.112, 0.241],
        [-0.232, 0.144, 0.108, 0.319],
        [0.172, 0.121, 0.049, 0.259],
        [0.411, 0.054, 0.051, 0.172, -s * 0.051],
      ],
      P.pearlBright,
      P.factionPanel,
      P.navy,
      P.gold
    );
    turret.addBox(s * 0.188, 0.134, 0.408, 0.077, 0.036, 0.031, P.solarisGlow);
  }
  const barrel = part('barrel', [0, 0.153, 0.245], 'turret');
  lens(barrel, 0, 0, 8, [
    [-0.045, 0.124],
    [0.195, 0.134, P.navy],
    [0.254, 0.104, P.gold],
    [0.344, 0.084, P.solarisSoft],
    [0.797, 0.073, P.navySlate],
    [0.862, 0.11, P.gold],
    [1.012, 0.097, P.navy],
    [1.012, 0.062, P.solarisGlow],
    [0.964, 0.052, P.navyDeep],
  ]);
  fairing(
    barrel,
    0,
    [
      [0.235, 0.088, 0.021, 0.096],
      [0.465, 0.109, 0.029, 0.138],
      [0.792, 0.067, 0.033, 0.072],
    ],
    P.pearl,
    P.factionPanel,
    P.goldDeep,
    P.gold
  );
  const mast = part('mast', [-0.307, 0.247, -0.307], 'turret');
  mast.addPrism(0, 0.104, 0, 5, 0.013, 0.036, 0.287, P.gold);
  mast.addBox(0, 0.252, 0, 0.033, 0.044, 0.033, P.strobeWarn);
  return finish();
}

/** Broad fan-shaped thermal head, split cooling shutters and a pair of hot reservoirs. */
function solaris(make: Forge) {
  const rig = make('flamer', 0.76),
    { P, body, part, finish } = rig;
  fairing(
    body,
    0,
    [
      [-0.754, 0.295, 0.248, 0.489],
      [-0.321, 0.609, 0.132, 0.521],
      [0.171, 0.564, 0.133, 0.491],
      [0.628, 0.411, 0.217, 0.397],
    ],
    P.pearl,
    P.factionPanel,
    P.navyDeep,
    P.gold
  );
  for (const s of sides) {
    fairing(
      body,
      s * 0.437,
      [
        [-0.692, 0.092, 0.216, 0.394, -s * 0.093],
        [-0.336, 0.212, 0.15, 0.45],
        [0.243, 0.181, 0.137, 0.483, s * 0.062],
        [0.679, 0.121, 0.268, 0.428, s * 0.114],
        [0.839, 0.061, 0.283, 0.352, s * 0.021],
      ],
      P.pearlBright,
      P.silverPearl,
      P.navy,
      P.factionGold
    );
    const vent = part('vent' + side(s), [s * 0.501, 0.347, -0.152]);
    for (let i = 0; i < 3; i++) {
      const z = -i * 0.168;
      foil(
        vent,
        s,
        [
          [0, 0.015, z, z + 0.139, 0.056],
          [0.157 - i * 0.023, 0.118, z - 0.083, z + 0.041, 0.053],
          [0.223 - i * 0.023, 0.181, z - 0.174, z - 0.095, 0.029, P.factionGold],
        ],
        P.navySlate,
        P.bullionGlow,
        P.gold
      );
    }
  }
  bearing(body, P, 0.56, 0.321, -0.049);
  const turret = part('turret', [0, 0.557, -0.049]);
  fairing(
    turret,
    0,
    [
      [-0.464, 0.191, -0.063, 0.135],
      [-0.072, 0.329, -0.044, 0.272],
      [0.331, 0.245, -0.042, 0.192],
    ],
    P.factionPanel,
    P.pearl,
    P.navy,
    P.gold
  );
  for (const s of sides) {
    const x = s * 0.256;
    lathe(turret, x, -0.239, 8, [
      [-0.07, 0.146],
      [0.062, 0.179, P.navy],
      [0.11, 0.18, P.gold],
      [0.282, 0.176, P.factionPanel],
      [0.353, 0.131, P.gold],
      [0.363, 0.094, P.bullionGlow],
    ]);
    turret.addBox(x, 0.157, 0.011, 0.189, 0.146, 0.233, P.navySlate);
    turret.addBox(x, 0.176, 0.041, 0.085, 0.127, 0.234, P.bullionGlow);
  }
  const core = part('core', [0, 0.281, -0.104], 'turret');
  lathe(core, 0, 0, 6, [
    [-0.076, 0.117],
    [0.037, 0.134, P.goldDeep],
    [0.12, 0.111, P.bullionGlow],
    [0.179, 0.053, P.strobeWarn],
  ]);
  const barrel = part('barrel', [0, 0.129, 0.229], 'turret');
  lens(barrel, 0, 0, 8, [
    [-0.041, 0.113],
    [0.163, 0.147, P.navy],
    [0.309, 0.091, P.bullionGlow],
    [0.324, 0.131, P.gold],
  ]);
  fairing(
    barrel,
    0,
    [
      [0.28, 0.109, -0.096, 0.096],
      [0.445, 0.217, -0.143, 0.142],
      [0.696, 0.334, -0.101, 0.101],
      [0.803, 0.326, -0.074, 0.074, 0, P.factionGold],
    ],
    P.pearl,
    P.factionPanel,
    P.navy,
    P.gold
  );
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.113;
    lens(barrel, x, 0, 6, [
      [0.779, 0.054],
      [0.842, 0.055, P.goldDeep],
      [0.86, 0.041, P.bullionGlow],
    ]);
    barrel.addBox(x, 0.119 - 0.026 * Math.abs(i), 0.621, 0.052, 0.047, 0.23, {
      ...P.navySlate,
      rot: [0.158, 0.139 * i, 0],
    });
  }
  return finish();
}

function hyperion(make: Forge) {
  const rig = make('railgun', 0.88),
    { P, body, part, finish } = rig;
  fairing(
    body,
    0,
    [
      [-0.89, 0.172, 0.218, 0.461],
      [-0.513, 0.319, 0.131, 0.549],
      [0.126, 0.434, 0.156, 0.486],
      [0.763, 0.196, 0.227, 0.411],
    ],
    P.pearl,
    P.factionPanel,
    P.navy,
    P.gold
  );
  for (const s of sides) {
    foil(
      body,
      s,
      [
        [0.139, 0.316, -0.727, 0.527, 0.183],
        [0.47, 0.364, -0.617, 0.274, 0.116],
        [0.615, 0.293, -0.684, 0.088, 0.069, P.gold],
      ],
      P.silverPearl,
      P.gold,
      P.navy
    );
    fairing(
      body,
      s * 0.502,
      [
        [-0.815, 0.074, 0.24, 0.49, s * 0.137],
        [-0.49, 0.173, 0.163, 0.607, s * 0.081],
        [0.19, 0.143, 0.136, 0.472],
        [0.642, 0.127, 0.203, 0.479, -s * 0.092],
        [1.013, 0.047, 0.342, 0.405, -s * 0.121],
      ],
      P.factionPanel,
      P.pearl,
      P.navy,
      P.gold
    );
    fairing(
      body,
      s * 0.448,
      [
        [-0.138, 0.103, 0.191, 0.307, s * 0.021],
        [0.503, 0.084, 0.22, 0.333],
        [0.906, 0.041, 0.309, 0.351, -s * 0.061],
      ],
      P.navy,
      P.solarisSoft,
      P.navy
    );
  }
  rudders(rig, 0.577, 0.505, -0.461, 0.421, 0.299, 0.162);
  wake(rig, 0.637, 0.374, -0.814, 0.065, 0.195);
  bearing(body, P, 0.567, 0.315, -0.259);
  const turret = part('turret', [0, 0.561, -0.259]);
  fairing(
    turret,
    0,
    [
      [-0.592, 0.116, 0.066, 0.257],
      [-0.333, 0.269, -0.068, 0.404],
      [0.012, 0.276, -0.046, 0.35],
      [0.403, 0.162, 0.027, 0.256],
    ],
    P.pearl,
    P.factionPanel,
    P.navy,
    P.gold
  );
  for (const s of sides) {
    fairing(
      turret,
      s * 0.191,
      [
        [-0.555, 0.072, 0.136, 0.337],
        [-0.15, 0.121, 0.036, 0.386],
        [0.304, 0.071, 0.04, 0.249],
      ],
      P.gold,
      P.pearl,
      P.navy,
      P.solarisSoft
    );
  }
  // A three-pronged rotor turns around the exposed blue spine.
  const coil = part('coil', [0, 0.183, 0.467], 'turret');
  hoop(coil, 0.247, 0.047, 0.076, P.gold, Math.PI / 2, 0, 12);
  const tab = new MeshBuilder();
  tab.addBox(0, 0.23, 0, 0.102, 0.093, 0.191, P.navy);
  tab.addBox(0, 0.244, 0.097, 0.063, 0.047, 0.031, P.solarisGlow);
  for (let i = 0; i < 3; i++) coil.merge(tab, 0, 0, 0, 0, 0, (i * Math.PI * 2) / 3);
  const barrel = part('barrel', [0, 0.183, 0.171], 'turret');
  lens(barrel, 0, 0, 6, [
    [0.025, 0.15],
    [0.203, 0.139, P.navy],
    [0.231, 0.105, P.gold],
    [0.375, 0.08, P.solarisSoft],
    [1.347, 0.032, P.solarisGlow],
    [1.446, 0.026, P.gold],
  ]);
  for (const s of sides) {
    fairing(
      barrel,
      s * 0.085,
      [
        [0.351, 0.065, -0.061, 0.076],
        [0.627, 0.088, -0.081, 0.116, s * 0.043],
        [1.079, 0.05, -0.044, 0.067],
        [1.367, 0.032, -0.03, 0.041, -s * 0.028],
        [1.49, 0.017, -0.018, 0.022, -s * 0.038, P.gold],
      ],
      P.pearlBright,
      P.factionPanel,
      P.navy,
      P.gold
    );
    for (let i = 0; i < 3; i++)
      barrel.addBox(s * 0.127, 0.016, 0.527 + 0.101 * i, 0.171, 0.181, 0.033, {
        ...P.goldDeep,
        rot: [0, -s * 0.09, 0],
      });
  }
  return finish();
}

/** Armoured recovery hauler. A rear A-frame suspends a magnetic shoe clear of the
 * fairings. The striped transverse winch is visible between the two uprights. */
function recovery(make: Forge) {
  const rig = make('towrig', 0.84),
    { P, body, part, finish } = rig;
  runners(rig, 0.427, 0.21, -0.784, 0.839, 0.579, 0.022);
  fairing(
    body,
    0,
    [
      [-0.794, 0.319, 0.174, 0.406],
      [-0.317, 0.433, 0.151, 0.498],
      [0.173, 0.408, 0.177, 0.564],
      [0.816, 0.298, 0.246, 0.477],
    ],
    P.pearl,
    P.silverPearl,
    P.navy,
    P.factionGold
  );
  canopy(body, P, 0, 0.488, 0.083, 0.724, 0.337, 0.259);
  const crane = part('crane', [0, 0.463, -0.463]);
  for (const s of sides) {
    spar(
      crane,
      [
        [-0.136, s * 0.313, 0.079, 0.176, 0.284],
        [0.163, s * 0.311, 0.045, 0.151, 0.183],
        [0.48, s * 0.209, -0.193, 0.13, 0.184, P.pearl],
        [0.724, s * 0.141, -0.501, 0.119, 0.214, P.factionPanel],
      ],
      P.navy,
      P.gold
    );
    spar(
      crane,
      [
        [0.014, s * 0.288, 0.273, 0.071, 0.063],
        [0.411, s * 0.211, -0.176, 0.071, 0.081],
      ],
      P.gold
    );
    crane.addPrism(s * 0.319, 0.152, 0, 7, 0.125, 0.125, 0.146, { ...P.factionGold, axis: 'x' });
    crane.addBox(s * 0.079, 0.431, -0.562, 0.024, 0.442, 0.024, P.navy);
  }
  crane.addBox(0, 0.676, -0.513, 0.417, 0.139, 0.219, P.factionGold);
  crane.addBox(0, 0.758, -0.517, 0.207, 0.061, 0.084, P.strobeWarn);
  lathe(crane, 0, -0.557, 8, [
    [0.084, 0.171],
    [0.117, 0.185, P.solarisGlow],
    [0.226, 0.178, P.navy],
    [0.273, 0.122, P.factionGold],
  ]);
  const wheel = part('flywheel', [0, 0.152, 0], 'crane');
  wheel.addPrism(0, 0, 0, 8, 0.113, 0.113, 0.556, { ...P.navySlate, axis: 'x' });
  for (let i = -2; i <= 2; i++)
    wheel.addPrism(i * 0.089, 0, 0, 6, 0.126, 0.126, 0.05, { ...P.gold, axis: 'x', angleOffset: i * 0.34 });
  bearing(body, P, 0.812, 0.194, 0.283);
  const turret = part('turret', [0, 0.811, 0.283]);
  fairing(
    turret,
    0,
    [
      [-0.174, 0.099, -0.041, 0.103],
      [-0.046, 0.206, -0.024, 0.172],
      [0.146, 0.139, -0.024, 0.116],
    ],
    P.factionPanel,
    P.pearlBright,
    P.navy,
    P.gold
  );
  const barrel = part('barrel', [0, 0.068, 0.107], 'turret');
  lens(barrel, 0, 0, 6, [
    [-0.019, 0.081],
    [0.082, 0.078, P.navy],
    [0.211, 0.05, P.gold],
    [0.429, 0.041, P.navy],
    [0.441, 0.031, P.solarisGlow],
  ]);
  return finish();
}

export function fleet(make: Forge) {
  return { tank: centurion(make), flamer: solaris(make), railgun: hyperion(make), towrig: recovery(make) };
}
