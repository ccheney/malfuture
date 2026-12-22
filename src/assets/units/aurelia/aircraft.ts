import {
  canopy,
  crown,
  fairing,
  foil,
  hoop,
  hull,
  lathe,
  rudders,
  side,
  sides,
  spar,
  thruster,
  wake,
  yacht,
  type Forge,
} from './fabrication.js';

export function interceptor(make: Forge) {
  const craft = make('interceptor', 0.71);
  const { body, part, P, finish } = craft;
  // Two drives larger than the fuselage push a long gilded needle. The wings sweep
  // forward, and the outer feathers fold aft as the pilot picks up speed.
  hull(
    body,
    0,
    [
      [-0.95, 0.06, 0.38, 0.41, 0.46, 0.48],
      [-0.5, 0.2, 0.25, 0.36, 0.5, 0.55],
      [-0.08, 0.27, 0.2, 0.33, 0.5, 0.56],
      [0.42, 0.2, 0.24, 0.33, 0.44, 0.49],
      [0.86, 0.11, 0.3, 0.35, 0.4, 0.43],
      [1.22, 0.015, 0.36, 0.37, 0.38, 0.385],
    ],
    yacht(P),
    0.58
  );
  canopy(body, P, 0, 0.47, -0.16, 0.88, 0.18, 0.24);
  for (const s of sides) {
    const x = s * 0.29;
    hull(
      body,
      x,
      [
        [-0.42, 0.14, 0.25, 0.33, 0.45, 0.49],
        [-0.02, 0.15, 0.24, 0.32, 0.46, 0.5],
        [0.34, 0.09, 0.3, 0.35, 0.42, 0.45, s * 0.03],
      ],
      { deck: P.factionPanel, shoulder: P.gold, side: P.navySlate, keel: P.navyDeep },
      0.6
    );
    fairing(
      body,
      x + s * 0.03,
      [
        [0.3, 0.075, 0.315, 0.425],
        [0.36, 0.07, 0.32, 0.42],
      ],
      P.gold,
      P.gold,
      P.solarisGlow
    );
    thruster(body, P, [x, 0.37, -0.74], 0.178, 0.5, P.factionPanel);
    foil(
      body,
      s,
      [
        [0.203, 0.353, -0.5, 0.28, 0.15],
        [0.64, 0.435, -0.14, 0.4, 0.105],
        [0.9, 0.57, 0.18, 0.52, 0.075, P.pearlBright],
        [1.13, 0.75, 0.59, 0.7, 0.035, P.factionPanel],
      ],
      P.pearlBright,
      P.gold,
      P.navy
    );
    const feather = part('sweep' + side(s), [s * 0.402, 0.361, -0.21]);
    foil(
      feather,
      s,
      [
        [0, 0.023, -0.26, 0.155, 0.115],
        [0.38, 0.037, -0.08, 0.277, 0.09],
        [0.812, 0.102, 0.42, 0.506, 0.045],
      ],
      P.factionPanel,
      P.gold,
      P.navySlate
    );
    foil(
      feather,
      s,
      [
        [0, -0.042, -0.384, -0.068, 0.083],
        [0.358, -0.049, -0.222, 0.023, 0.08],
        [0.682, -0.034, 0.126, 0.163, 0.041],
      ],
      P.pearlBright,
      P.goldDeep,
      P.navy
    );
  }
  wake(craft, 0.29, 0.37, -0.78, 0.105, 0.42);
  rudders(craft, 0.27, 0.5, -0.46, 0.36, 0.36, 0.23);
  return finish();
}

export function dropship(make: Forge) {
  const craft = make('dropship', 1.06);
  const { body, part, P, finish } = craft;
  // A pair of pierced crowns surrounds the twin gravity wells. The bridge fills the
  // whole bow with glass, and a raised cargo spine runs aft above a navy belly.
  hull(
    body,
    0,
    [
      [-1.22, 0.3, 0.32, 0.41, 0.52, 0.57],
      [-0.76, 0.5, 0.13, 0.36, 0.64, 0.71],
      [0.38, 0.55, 0.1, 0.34, 0.66, 0.74],
      [0.94, 0.4, 0.22, 0.36, 0.56, 0.62],
      [1.26, 0.13, 0.36, 0.41, 0.45, 0.47],
    ],
    yacht(P),
    0.62
  );
  canopy(body, P, 0, 0.6, 0.1, 1.14, 0.37, 0.31);
  hull(
    body,
    0,
    [
      [-1.12, 0.2, 0.5, 0.54, 0.61, 0.65],
      [-0.62, 0.33, 0.6, 0.66, 0.78, 0.84],
      [0.02, 0.35, 0.64, 0.69, 0.79, 0.845],
      [0.3, 0.24, 0.68, 0.7, 0.74, 0.76],
    ],
    yacht(P, P.factionPanel, P.navySlate),
    0.72
  );
  crown(body, P, 0.848, -0.46, 0.17);
  body.addBox(0, 0.846, -0.124, 0.428, 0.044, 0.133, P.gold);
  part('payload', [0, 0.869, -0.124]).addBox(0, 0, 0, 0.386, 0.023, 0.089, P.solarisGlow);
  for (const s of sides) {
    const x = 0.966 * s;
    foil(
      body,
      s,
      [
        [0.251, 0.42, -0.6, 0.5, 0.22],
        [0.56, 0.4, -0.36, 0.22, 0.17],
        [0.979, 0.36, -0.26, 0.106, 0.1],
      ],
      P.factionPanel,
      P.gold,
      P.navyDeep
    );
    thruster(body, P, [s * 0.4, 0.44, -1.02], 0.185, 0.5, P.factionPanel);
    for (let i = 0; i < 4; i++)
      body.addBox(s * (0.508 - 0.008 * Math.abs(i - 0.5)), 0.47, 0.34 - 0.22 * i, 0.06, 0.07, 0.14, P.solarisGlow);
    lathe(body, x, -0.078, 10, [
      [0.15, 0.1],
      [0.24, 0.22, P.solarisGlow],
      [0.45, 0.24, P.navy],
      [0.49, 0.25, P.gold],
      [0.62, 0.19, P.pearlBright],
      [0.74, 0.07, P.pearlBright],
      [0.76, 0.05, P.solarisGlow],
    ]);
    const halo = part('gyro' + side(s), [x, 0.57, -0.078]);
    hoop(halo, 0.44, 0.085, 0.1, P.gold, 0, 0, 16);
    hoop(halo, 0.345, 0.03, 0.06, P.solarisGlow, 0, 0, 16);
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI * i) / 3;
      halo.addBox(0.399 * Math.sin(angle), 0.03, 0.399 * Math.cos(angle), 0.14, 0.1, 0.13, {
        ...P.navy,
        rot: [0, angle, 0],
      });
    }
    spar(
      body,
      [
        [0.414, s * 0.317, -0.892, 0.133, 0.433],
        [0.816, s * 0.43, -1.073, 0.083, 0.288],
        [1.024, s * 0.479, -1.268, 0.047, 0.096, P.gold],
      ],
      P.factionPanel,
      P.pearlBright
    );
  }
  wake(craft, 0.4, 0.44, -1.06, 0.11, 0.26);
  return finish();
}
