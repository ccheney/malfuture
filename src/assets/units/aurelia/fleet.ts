import {
  bearing,
  bone,
  canopy,
  crown,
  fairing,
  foil,
  hoop,
  hull,
  lathe,
  lens,
  MeshBuilder,
  rudders,
  runners,
  side,
  sides,
  spar,
  thruster,
  wake,
  yacht,
  type Forge,
} from './fabrication.js';

/** The Centurion is a broad turret on twin pontoons, with a cannon as long as its own hull. */
function centurion(make: Forge) {
  const rig = make('tank', 0.82),
    { P, body, part, finish } = rig;
  hull(
    body,
    0,
    [
      [-0.76, 0.3, 0.26, 0.33, 0.44, 0.48],
      [-0.42, 0.46, 0.14, 0.3, 0.49, 0.54],
      [0.24, 0.42, 0.14, 0.29, 0.45, 0.5],
      [0.62, 0.34, 0.21, 0.3, 0.38, 0.41],
      [0.86, 0.16, 0.28, 0.31, 0.33, 0.34],
    ],
    yacht(P, P.factionPanel),
    0.62
  );
  for (const s of sides) {
    const x = s * 0.49;
    fairing(
      body,
      x,
      [
        [-0.7, 0.13, 0.19, 0.36],
        [-0.48, 0.19, 0.137, 0.38],
        [0.5, 0.18, 0.137, 0.36],
        [0.83, 0.1, 0.226, 0.303],
      ],
      P.navy,
      P.solarisSoft,
      P.navy
    );
    hull(
      body,
      x,
      [
        [-0.72, 0.15, 0.27, 0.34, 0.47, 0.51],
        [-0.42, 0.21, 0.235, 0.32, 0.54, 0.59],
        [0.02, 0.2, 0.235, 0.32, 0.51, 0.56],
        [0.44, 0.21, 0.24, 0.32, 0.49, 0.54],
        [0.76, 0.16, 0.25, 0.31, 0.38, 0.42],
        [0.95, 0.05, 0.29, 0.32, 0.335, 0.345, -s * 0.05],
      ],
      yacht(P),
      0.62
    );
    thruster(body, P, [x, 0.42, -0.72], 0.172, 0.36, P.navySlate);
    // Two broad cooling slots cut across each deck behind the turret ring.
    for (let i = 0; i < 2; i++)
      body.addBox(x, 0.575 + 0.007 * i, -0.21 - 0.13 * i, 0.22, 0.05, 0.075, { ...P.navy, rot: [-0.1, 0, 0] });
    body.addBox(x - 0.05 * s, 0.318, 0.945, 0.09, 0.034, 0.05, P.solarisGlow);
  }
  wake(rig, 0.49, 0.42, -0.76, 0.1, 0.22);
  bearing(body, P, 0.59, 0.4, -0.128);
  const turret = part('turret', [0, 0.578, -0.128]);
  hull(
    turret,
    0,
    [
      [-0.58, 0.27, 0.07, 0.13, 0.21, 0.26],
      [-0.4, 0.42, 0, 0.09, 0.24, 0.31],
      [0.08, 0.45, -0.01, 0.07, 0.23, 0.31],
      [0.38, 0.3, 0.02, 0.07, 0.17, 0.21],
    ],
    yacht(P, P.factionPanel),
    0.62
  );
  // Swept cheeks reach forward past the mantlet and frame the gun.
  for (const s of sides) {
    fairing(
      turret,
      s * 0.35,
      [
        [-0.34, 0.06, 0.05, 0.22, s * 0.03],
        [-0.05, 0.12, 0.0, 0.27, s * 0.02],
        [0.3, 0.1, 0.0, 0.21, -s * 0.03],
        [0.56, 0.035, 0.04, 0.11, -s * 0.09],
      ],
      P.pearlBright,
      P.pearl,
      P.navy
    );
    turret.addBox(s * 0.29, 0.1, 0.46, 0.1, 0.045, 0.05, { ...P.solarisGlow, rot: [0, s * 0.25, 0] });
  }
  crown(turret, P, 0.31, -0.2, 0.17);
  turret.addBox(0, 0.14, -0.58, 0.34, 0.09, 0.1, P.navy);
  const barrel = part('barrel', [0, 0.153, 0.245], 'turret');
  lens(barrel, 0, 0, 10, [
    [-0.06, 0.14],
    [0.13, 0.16, P.navy],
    [0.17, 0.16, P.gold],
    [0.2, 0.11, P.gold],
    [0.66, 0.092, P.pearl],
    [0.68, 0.142, P.gold],
    [0.73, 0.15, P.gold],
    [0.96, 0.138, P.navySlate],
    [1.0, 0.142, P.gold],
    [1.0, 0.096, P.goldDeep],
    [0.94, 0.084, P.navyDeep],
    [0.945, 0.08, P.solarisGlow],
  ]);
  fairing(
    barrel,
    0,
    [
      [0.16, 0.11, 0.02, 0.15],
      [0.32, 0.12, 0.02, 0.165],
      [0.64, 0.085, 0.02, 0.125],
    ],
    P.factionPanel,
    P.pearlBright,
    P.goldDeep
  );
  const mast = part('mast', [-0.307, 0.247, -0.307], 'turret');
  mast.addPrism(0, 0.104, 0, 5, 0.013, 0.036, 0.287, P.gold);
  mast.addBox(0, 0.252, 0, 0.04, 0.05, 0.04, P.strobeWarn);
  return finish();
}

/** A gilded furnace horn between two pressure spheres. The mouth glows all the way back to the throat. */
function solaris(make: Forge) {
  const rig = make('flamer', 0.76),
    { P, body, part, finish } = rig;
  hull(
    body,
    0,
    [
      [-0.72, 0.34, 0.25, 0.34, 0.45, 0.49],
      [-0.3, 0.52, 0.14, 0.31, 0.49, 0.54],
      [0.2, 0.48, 0.14, 0.3, 0.45, 0.49],
      [0.62, 0.36, 0.22, 0.31, 0.38, 0.4],
    ],
    yacht(P, P.navy, P.silverPearl),
    0.7
  );
  for (const s of sides) {
    hull(
      body,
      s * 0.46,
      [
        [-0.66, 0.11, 0.22, 0.31, 0.41, 0.45, -s * 0.06],
        [-0.34, 0.2, 0.15, 0.29, 0.46, 0.52],
        [0.22, 0.19, 0.14, 0.29, 0.46, 0.51, s * 0.05],
        [0.64, 0.13, 0.24, 0.32, 0.4, 0.44, s * 0.08],
        [0.84, 0.04, 0.29, 0.32, 0.34, 0.35, s * 0.02],
      ],
      yacht(P),
      0.6
    );
    const vent = part('vent' + side(s), [s * 0.501, 0.347, -0.152]);
    for (let i = 0; i < 3; i++) {
      const z = -i * 0.168;
      foil(
        vent,
        s,
        [
          [0, 0.03, z, z + 0.15, 0.07],
          [0.16 - i * 0.02, 0.14, z - 0.083, z + 0.05, 0.06],
          [0.25 - i * 0.02, 0.22, z - 0.18, z - 0.09, 0.03],
        ],
        P.gold,
        P.bullionGlow,
        P.navy
      );
    }
  }
  bearing(body, P, 0.56, 0.35, -0.049);
  const turret = part('turret', [0, 0.557, -0.049]);
  hull(
    turret,
    0,
    [
      [-0.46, 0.18, -0.04, 0.02, 0.11, 0.15],
      [-0.08, 0.3, -0.04, 0.04, 0.22, 0.29],
      [0.33, 0.24, -0.04, 0.03, 0.16, 0.21],
    ],
    yacht(P, P.factionPanel),
    0.6
  );
  for (const s of sides) {
    const x = s * 0.285;
    // Fuel spheres sit in navy cups under a wide enamel band.
    lathe(turret, x, -0.235, 10, [
      [-0.09, 0.11],
      [-0.01, 0.19, P.navy],
      [0.03, 0.212, P.gold],
      [0.15, 0.222, P.factionPanel],
      [0.18, 0.216, P.gold],
      [0.29, 0.165, P.pearlBright],
      [0.36, 0.09, P.pearlBright],
      [0.375, 0.07, P.bullionGlow],
    ]);
    bone(
      turret,
      [
        [x, 0.18, -0.1, 0.058],
        [x * 0.98, 0.17, 0.12, 0.058],
        [s * 0.13, 0.14, 0.27, 0.058],
      ],
      6,
      P.goldDeep
    );
  }
  const core = part('core', [0, 0.281, -0.104], 'turret');
  lathe(core, 0, 0, 8, [
    [-0.076, 0.117],
    [0.03, 0.134, P.goldDeep],
    [0.1, 0.108, P.bullionGlow],
    [0.16, 0.05, P.strobeWarn],
  ]);
  const barrel = part('barrel', [0, 0.129, 0.229], 'turret');
  lens(barrel, 0, 0, 8, [
    [-0.041, 0.12],
    [0.12, 0.15, P.navy],
    [0.15, 0.15, P.gold],
    [0.17, 0.1, P.goldDeep],
    [0.34, 0.1, P.bullionGlow],
  ]);
  const horn = new MeshBuilder();
  lens(horn, 0, 0, 12, [
    [0.3, 0.1],
    [0.33, 0.13, P.gold],
    [0.46, 0.16, P.pearlBright],
    [0.6, 0.215, P.factionPanel],
    [0.72, 0.295, P.gold],
    [0.8, 0.31, P.gold],
    [0.8, 0.256, P.goldDeep],
    [0.62, 0.16, P.bullionGlow],
    [0.5, 0.05, { ...P.bullionGlow, emissive: 1.1 }],
  ]);
  barrel.merge(horn, 0, 0, 0, 0, 0, 0, 1.3, 0.78, 1);
  // Three fins stiffen the bell and break its outline from above.
  for (let i = -1; i <= 1; i++)
    barrel.addBox(i * 0.17, 0.165 - 0.03 * Math.abs(i), 0.57, 0.04, 0.07, 0.28, {
      ...P.navySlate,
      rot: [-0.32, 0.3 * i, 0],
    });
  return finish();
}

/** Two tall rails run the length of a slim catamaran, with the charge exposed between them. */
function hyperion(make: Forge) {
  const rig = make('railgun', 0.88),
    { P, body, part, finish } = rig;
  hull(
    body,
    0,
    [
      [-0.84, 0.2, 0.22, 0.32, 0.45, 0.49],
      [-0.5, 0.34, 0.13, 0.3, 0.49, 0.54],
      [0.12, 0.4, 0.15, 0.3, 0.42, 0.47],
      [0.7, 0.18, 0.23, 0.31, 0.37, 0.39],
    ],
    yacht(P, P.navy, P.navySlate),
    0.7
  );
  for (const s of sides) {
    foil(
      body,
      s,
      [
        [0.139, 0.35, -0.68, 0.4, 0.16],
        [0.5, 0.36, -0.58, 0.2, 0.11],
      ],
      P.navySlate,
      P.gold,
      P.navy
    );
    fairing(
      body,
      s * 0.51,
      [
        [-0.6, 0.12, 0.15, 0.34],
        [0.4, 0.11, 0.17, 0.34],
        [0.86, 0.04, 0.3, 0.34, -s * 0.06],
      ],
      P.navy,
      P.solarisSoft,
      P.navy
    );
    hull(
      body,
      s * 0.52,
      [
        [-0.74, 0.11, 0.27, 0.35, 0.47, 0.51, s * 0.06],
        [-0.46, 0.17, 0.23, 0.33, 0.53, 0.59, s * 0.04],
        [0.18, 0.14, 0.23, 0.32, 0.44, 0.49],
        [0.64, 0.1, 0.27, 0.33, 0.4, 0.435, -s * 0.06],
        [1.02, 0.02, 0.33, 0.35, 0.365, 0.37, -s * 0.11],
      ],
      yacht(P),
      0.62
    );
    thruster(body, P, [s * 0.58, 0.42, -0.74], 0.142, 0.4, P.factionPanel);
  }
  rudders(rig, 0.577, 0.53, -0.42, 0.4, 0.299, 0.162);
  wake(rig, 0.58, 0.42, -0.77, 0.085, 0.22);
  bearing(body, P, 0.567, 0.315, -0.259);
  const turret = part('turret', [0, 0.561, -0.259]);
  hull(
    turret,
    0,
    [
      [-0.5, 0.2, 0.04, 0.12, 0.24, 0.29],
      [-0.26, 0.3, -0.05, 0.08, 0.3, 0.38],
      [0.06, 0.3, -0.05, 0.06, 0.28, 0.35],
      [0.38, 0.18, 0.02, 0.09, 0.2, 0.25],
    ],
    yacht(P, P.pearlBright),
    0.56
  );
  // Capacitor fins stand proud of the breech.
  for (let i = 0; i < 3; i++) {
    const z = -0.42 + i * 0.13;
    turret.addBeveledBox(0, 0.34 + i * 0.03, z, 0.5 - i * 0.02, 0.17, 0.06, 0.02, { ...P.navy, rot: [-0.3, 0, 0] });
    turret.addBox(0, 0.435 + i * 0.03, z - 0.03, 0.4 - i * 0.02, 0.035, 0.07, { ...P.solarisGlow, rot: [-0.3, 0, 0] });
  }
  // A three-pronged rotor turns around the exposed blue spine.
  const coil = part('coil', [0, 0.183, 0.467], 'turret');
  hoop(coil, 0.255, 0.05, 0.1, P.gold, Math.PI / 2, 0, 12);
  const tab = new MeshBuilder();
  tab.addBox(0, 0.25, 0, 0.12, 0.09, 0.2, P.navy);
  tab.addBox(0, 0.262, 0.1, 0.075, 0.05, 0.031, P.solarisGlow);
  for (let i = 0; i < 3; i++) coil.merge(tab, 0, 0, 0, 0, 0, (i * Math.PI * 2) / 3);
  const barrel = part('barrel', [0, 0.183, 0.171], 'turret');
  lens(barrel, 0, 0, 8, [
    [0.0, 0.16],
    [0.18, 0.16, P.navy],
    [0.22, 0.12, P.gold],
    [0.3, 0.062, P.goldDeep],
    [1.3, 0.05, P.solarisGlow],
    [1.4, 0.012, P.solarisGlow],
  ]);
  for (const s of sides) {
    hull(
      barrel,
      s * 0.115,
      [
        [0.3, 0.05, -0.07, -0.02, 0.06, 0.09],
        [0.44, 0.062, -0.1, -0.03, 0.1, 0.135],
        [1.1, 0.05, -0.075, -0.02, 0.07, 0.1],
        [1.46, 0.02, -0.03, 0, 0.02, 0.035, -s * 0.03],
      ],
      { deck: P.factionPanel, shoulder: P.gold, side: P.pearlBright, keel: P.navy },
      0.6
    );
  }
  for (let i = 0; i < 2; i++) {
    const z = 0.62 + 0.34 * i;
    barrel.addBox(0, -0.055, z, 0.34 - 0.04 * i, 0.09, 0.09, P.navy);
    for (const s of sides) barrel.addBox(s * (0.178 - 0.014 * i), 0.012, z, 0.035, 0.17 - 0.03 * i, 0.1, P.gold);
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
