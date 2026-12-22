import {
  bearing,
  canopy,
  crown,
  fairing,
  foil,
  hoop,
  hull,
  lathe,
  lens,
  MeshBuilder,
  radial,
  rudders,
  shell,
  side,
  sides,
  spar,
  thruster,
  wake,
  yacht,
  type Forge,
  type Paint,
} from './fabrication.js';

/** A speedboat with two engines too big for it, a wraparound screen and a racing wing. */
function outrider(make: Forge) {
  const rig = make('scout', 0.65),
    { P, body, part, finish } = rig;
  hull(
    body,
    0,
    [
      [-0.6, 0.17, 0.23, 0.29, 0.38, 0.42],
      [-0.28, 0.27, 0.15, 0.26, 0.39, 0.45],
      [0.24, 0.24, 0.16, 0.25, 0.34, 0.39],
      [0.56, 0.15, 0.2, 0.25, 0.29, 0.32],
      [0.8, 0.03, 0.24, 0.26, 0.27, 0.275],
    ],
    yacht(P, P.factionPanel),
    0.62
  );
  canopy(body, P, 0, 0.36, -0.16, 0.56, 0.205, 0.21);
  for (const s of sides) {
    fairing(
      body,
      s * 0.36,
      [
        [-0.36, 0.09, 0.15, 0.27],
        [0.16, 0.08, 0.15, 0.27],
        [0.58, 0.035, 0.22, 0.26, -s * 0.03],
      ],
      P.navy,
      P.solarisSoft,
      P.navyDeep
    );
    hull(
      body,
      s * 0.36,
      [
        [-0.42, 0.11, 0.21, 0.27, 0.35, 0.38],
        [0.06, 0.12, 0.2, 0.26, 0.34, 0.37],
        [0.46, 0.07, 0.22, 0.26, 0.29, 0.31, -s * 0.03],
        [0.72, 0.014, 0.25, 0.262, 0.27, 0.274, -s * 0.08],
      ],
      yacht(P),
      0.6
    );
    thruster(body, P, [s * 0.38, 0.39, -0.56], 0.165, 0.5, P.factionPanel);
    // Racing wing on two raked struts, clear of the engine wash.
    spar(
      body,
      [
        [0.4, s * 0.2, -0.46, 0.045, 0.16],
        [0.7, s * 0.24, -0.62, 0.035, 0.1],
      ],
      P.navy
    );
    foil(
      body,
      s,
      [
        [0, 0.72, -0.74, -0.5, 0.045],
        [0.3, 0.715, -0.75, -0.52, 0.045],
        [0.52, 0.69, -0.8, -0.63, 0.035, P.factionPanel],
      ],
      P.pearlBright,
      P.gold,
      P.navy
    );
  }
  rudders(rig, 0.52, 0.42, -0.5, 0.2, 0.17, 0.09);
  wake(rig, 0.38, 0.39, -0.6, 0.095, 0.2);
  const turret = part('turret', [0, 0.511, -0.203]);
  lathe(turret, 0, 0, 8, [
    [-0.056, 0.133],
    [0.028, 0.157, P.navy],
    [0.047, 0.15, P.gold],
    [0.119, 0.101, P.factionPanel],
  ]);
  turret.addBox(0, 0.071, 0.073, 0.151, 0.079, 0.143, P.navySlate);
  const barrel = part('barrel', [0, 0.085, 0.081], 'turret');
  for (const s of sides)
    lens(barrel, s * 0.053, 0, 5, [
      [0.0, 0.044],
      [0.13, 0.04, P.gold],
      [0.32, 0.03, P.navy],
      [0.34, 0.022, P.solarisGlow],
    ]);
  return finish();
}

/** Signature skimmer. Swept outer vanes and two long, separated rail lances
 * leave a flash of open ground through the fork at the nose. */
function valkyrie(make: Forge) {
  const rig = make('skimmer', 0.76),
    { P, body, part, finish } = rig;
  hull(
    body,
    0,
    [
      [-0.82, 0.12, 0.25, 0.32, 0.4, 0.44],
      [-0.4, 0.36, 0.16, 0.3, 0.43, 0.48],
      [0.08, 0.36, 0.17, 0.29, 0.4, 0.45],
      [0.48, 0.22, 0.23, 0.3, 0.36, 0.39],
      [0.8, 0.03, 0.31, 0.33, 0.34, 0.345],
    ],
    yacht(P),
    0.62
  );
  for (const s of sides) {
    foil(
      body,
      s,
      [
        [0.145, 0.29, -0.6, 0.32, 0.16],
        [0.52, 0.34, -0.5, 0.2, 0.12],
      ],
      P.navySlate,
      P.gold,
      P.navy
    );
    hull(
      body,
      s * 0.52,
      [
        [-0.62, 0.1, 0.24, 0.31, 0.41, 0.44],
        [-0.24, 0.145, 0.2, 0.31, 0.44, 0.49],
        [0.16, 0.12, 0.21, 0.29, 0.4, 0.44],
        [0.64, 0.02, 0.28, 0.3, 0.32, 0.325, -s * 0.06],
      ],
      yacht(P, P.factionPanel),
      0.6
    );
    thruster(body, P, [s * 0.52, 0.35, -0.64], 0.125, 0.3, P.pearlBright);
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
  wake(rig, 0.52, 0.35, -0.67, 0.075, 0.27);
  bearing(body, P, 0.493, 0.312, -0.047);
  const turret = part('turret', [0, 0.492, -0.047]);
  hull(
    turret,
    0,
    [
      [-0.52, 0.13, -0.03, 0.01, 0.06, 0.08],
      [-0.2, 0.3, -0.04, 0.03, 0.11, 0.15],
      [0.1, 0.31, -0.04, 0.02, 0.09, 0.12],
      [0.38, 0.12, 0.01, 0.03, 0.06, 0.07],
    ],
    yacht(P, P.factionPanel),
    0.7
  );
  canopy(turret, P, 0, 0.09, -0.4, 0.33, 0.185, 0.2);
  const barrel = part('barrel', [0, 0.079, 0.084], 'turret');
  for (const s of sides) {
    hull(
      barrel,
      s * 0.275,
      [
        [-0.32, 0.07, -0.07, -0.03, 0.04, 0.06],
        [0.06, 0.115, -0.085, -0.02, 0.085, 0.12],
        [0.36, 0.09, -0.06, -0.01, 0.06, 0.085],
        [0.64, 0.055, -0.05, -0.01, 0.035, 0.05],
      ],
      yacht(P, P.pearlBright, P.pearlBright),
      0.6
    );
    lens(barrel, s * 0.275, 0, 8, [
      [0.55, 0.045],
      [0.8, 0.042, P.navy],
      [0.81, 0.066, P.gold],
      [0.88, 0.066, P.gold],
      [1.0, 0.04, P.navySlate],
      [1.02, 0.03, P.solarisGlow],
    ]);
    for (const d of sides) barrel.addBox(s * 0.275 + d * 0.052, 0, 0.7, 0.022, 0.05, 0.22, P.solarisGlow);
  }
  return finish();
}

function impeller(rotor: MeshBuilder, P: Paint, s: number) {
  const blade = new MeshBuilder();
  foil(
    blade,
    s,
    [
      [0.03, 0, -0.03, 0.06, 0.034],
      [0.23, 0, -0.11, 0.03, 0.028],
      [0.315, 0.012, -0.12, -0.02, 0.02, P.gold],
    ],
    P.silverPearl,
    P.pearlBright,
    P.navy
  );
  radial(rotor, blade, 5);
  lathe(rotor, 0, 0, 8, [
    [-0.064, 0.09],
    [0.02, 0.1, P.navy],
    [0.06, 0.08, P.gold],
    [0.1, 0.035, P.solarisGlow],
  ]);
}

function seraph(make: Forge) {
  const rig = make('gunship', 0.78),
    { P, body, part, finish } = rig;
  hull(
    body,
    0,
    [
      [-0.9, 0.05, 0.46, 0.49, 0.53, 0.55],
      [-0.48, 0.19, 0.35, 0.44, 0.59, 0.64],
      [-0.04, 0.3, 0.32, 0.43, 0.61, 0.68],
      [0.44, 0.24, 0.3, 0.41, 0.54, 0.6],
      [0.92, 0.07, 0.4, 0.44, 0.47, 0.48],
    ],
    yacht(P),
    0.58
  );
  canopy(body, P, 0, 0.53, -0.2, 0.78, 0.225, 0.29);
  for (const s of sides) {
    // The wing roots tie into a fixed duct. Only the hub and vanes counter-rotate.
    foil(
      body,
      s,
      [
        [0.14, 0.5, -0.5, 0.36, 0.17],
        [0.3, 0.55, -0.32, 0.24, 0.14],
        [0.5, 0.57, -0.24, 0.12, 0.1],
      ],
      P.factionPanel,
      P.gold,
      P.navy
    );
    thruster(body, P, [s * 0.27, 0.54, -0.66], 0.13, 0.46, P.factionPanel);
    const duct = new MeshBuilder();
    lathe(
      duct,
      0,
      0,
      14,
      [
        [0.42, 0.35],
        [0.5, 0.4, P.navy],
        [0.63, 0.425, P.pearlBright],
        [0.69, 0.4, P.gold],
        [0.69, 0.35, P.gold],
        [0.53, 0.335, P.navy],
        [0.45, 0.33, P.solarisGlow],
        [0.42, 0.35, P.goldDeep],
      ],
      false
    );
    duct.addBox(0, 0.481, 0, 0.055, 0.053, 0.68, P.goldDeep);
    duct.addPrism(0, 0.525, 0, 7, 0.07, 0.1, 0.177, P.navy);
    body.merge(duct, s * 0.82, 0, -0.04);
    impeller(part('rotor' + side(s), [s * 0.82, 0.64, -0.04]), P, s);
  }
  rudders(rig, 0.29, 0.62, -0.6, 0.29, 0.2, 0.15);
  wake(rig, 0.27, 0.54, -0.69, 0.08, 0.24);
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
      [0.0, 0.066],
      [0.156, 0.07, P.navy],
      [0.2, 0.07, P.gold],
      [0.24, 0.042, P.gold],
      [0.44, 0.04, P.navySlate],
      [0.46, 0.03, P.solarisGlow],
    ]);
  return finish();
}

/** Narrow launch decks open away from the traffic-control tower. */
function regent(make: Forge) {
  const rig = make('swarmer', 0.85),
    { P, body, part, finish } = rig;
  hull(
    body,
    0,
    [
      [-0.79, 0.28, 0.22, 0.32, 0.42, 0.46],
      [-0.42, 0.48, 0.14, 0.3, 0.46, 0.51],
      [0.28, 0.46, 0.14, 0.3, 0.44, 0.49],
      [0.62, 0.3, 0.21, 0.31, 0.39, 0.42],
      [0.9, 0.04, 0.31, 0.33, 0.35, 0.355],
    ],
    yacht(P, P.factionPanel),
    0.66
  );
  for (const s of sides) {
    fairing(
      body,
      s * 0.292,
      [
        [-0.72, 0.13, 0.14, 0.3],
        [0.3, 0.13, 0.17, 0.32],
        [0.72, 0.05, 0.26, 0.33, -s * 0.07],
      ],
      P.navySlate,
      P.solarisSoft,
      P.navyDeep
    );
    thruster(body, P, [s * 0.22, 0.34, -0.78], 0.13, 0.3, P.navySlate, 8);
  }
  wake(rig, 0.22, 0.34, -0.8, 0.08, 0.22);
  bearing(body, P, 0.526, 0.376);
  const turret = part('turret', [0, 0.526, 0]);
  hull(
    turret,
    0,
    [
      [-0.52, 0.16, -0.03, 0.03, 0.12, 0.16],
      [-0.14, 0.28, -0.03, 0.05, 0.2, 0.25],
      [0.24, 0.24, -0.03, 0.04, 0.13, 0.17],
      [0.66, 0.05, -0.02, 0, 0.02, 0.03],
    ],
    yacht(P),
    0.62
  );
  // The flag bridge flares outward over its supporting neck. A lit gallery runs all the way round.
  shell(turret, 0, -0.133, 0.1, [
    [0.16, 0.42, 0.5],
    [0.33, 0.36, 0.42, P.pearlBright],
    [0.4, 0.52, 0.58, P.navy],
    [0.47, 0.56, 0.62, P.solarisGlow],
    [0.49, 0.58, 0.64, P.gold],
    [0.55, 0.46, 0.52, P.factionPanel],
  ]);
  crown(turret, P, 0.55, -0.133, 0.17);
  const ring = part('ring', [0, 0.728, -0.133], 'turret');
  hoop(ring, 0.222, 0.05, 0.037, P.factionGold, 0, 0, 12);
  for (const s of sides) {
    ring.addBox(s * 0.199, 0, 0, 0.084, 0.076, 0.074, P.solarisGlow);
    turret.addBox(s * 0.267, 0.073, 0, 0.322, 0.133, 0.467, P.goldDeep);
    const pod = part('pod' + side(s), [s * 0.438, 0.076, 0], 'turret');
    hull(
      pod,
      0,
      [
        [-0.7, 0.14, -0.13, -0.05, 0.03, 0.05],
        [-0.4, 0.2, -0.13, -0.04, 0.04, 0.062],
        [0.42, 0.2, -0.13, -0.04, 0.045, 0.066],
        [0.76, 0.12, -0.03, 0.03, 0.09, 0.11],
      ],
      { deck: P.navySlate, shoulder: P.gold, side: P.factionPanel, keel: P.navy },
      0.8
    );
    for (const d of sides) {
      fairing(
        pod,
        d * 0.172,
        [
          [-0.66, 0.034, -0.04, 0.1, -d * 0.04],
          [-0.42, 0.042, -0.02, 0.15],
          [0.44, 0.042, -0.02, 0.13],
          [0.72, 0.026, 0.04, 0.15, -d * 0.05],
        ],
        P.pearlBright,
        P.pearl,
        P.navy
      );
      pod.addBox(d * 0.1, 0.069, 0.005, 0.026, 0.03, 1.1, P.runway);
    }
    for (const z of [-0.374, 0.016, 0.402]) {
      // Folded interceptors lined up above the catapults.
      fairing(
        pod,
        0,
        [
          [z - 0.13, 0.04, 0.08, 0.14],
          [z - 0.08, 0.125, 0.08, 0.16],
          [z + 0.16, 0.014, 0.1, 0.13],
        ],
        P.factionPanel,
        P.gold,
        P.goldDeep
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
