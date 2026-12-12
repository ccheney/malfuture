import {
  canopy,
  crown,
  fairing,
  foil,
  hoop,
  lathe,
  rudders,
  side,
  sides,
  spar,
  wake,
  type Forge,
} from './fabrication.js';

export function interceptor(make: Forge) {
  const craft = make('interceptor', 0.71);
  const { body, part, P, finish } = craft;
  // Forward-swept, gilded primaries cross over the wing roots. The outer
  // feathers fold aft as the pilot picks up speed.
  fairing(
    body,
    0,
    [
      [-1.103, 0.044, 0.391, 0.483],
      [-0.553, 0.215, 0.231, 0.554],
      [-0.112, 0.317, 0.192, 0.562, 0, P.factionPanel],
      [0.31, 0.237, 0.222, 0.521],
      [0.769, 0.166, 0.279, 0.457],
      [1.206, 0.023, 0.352, 0.381, 0, P.gold],
    ],
    P.pearl,
    P.silverPearl,
    P.navy,
    P.factionGold
  );
  canopy(body, P, 0, 0.487, -0.138, 0.784, 0.183, 0.211);
  crown(body, P, 0.564, -0.307, 0.104);
  for (const s of sides) {
    const x = s * 0.279;
    fairing(
      body,
      x,
      [
        [-0.817, 0.119, 0.273, 0.438],
        [-0.533, 0.165, 0.221, 0.487, 0, P.factionPanel],
        [-0.082, 0.186, 0.216, 0.522],
        [0.382, 0.073, 0.336, 0.418, s * 0.052, P.gold],
      ],
      P.pearl,
      P.navySlate,
      P.navyDeep,
      P.solarisSoft
    );
    foil(
      body,
      s,
      [
        [0.203, 0.353, -0.531, 0.264, 0.153],
        [0.636, 0.435, -0.142, 0.375, 0.107],
        [0.897, 0.578, 0.176, 0.487, 0.075, P.factionPanel],
        [1.129, 0.761, 0.593, 0.675, 0.035],
      ],
      P.pearl,
      P.gold,
      P.navy
    );
    const feather = part('sweep' + side(s), [s * 0.402, 0.361, -0.21]);
    foil(
      feather,
      s,
      [
        [0, 0.023, -0.231, 0.155, 0.115],
        [0.366, 0.037, -0.047, 0.277, 0.09],
        [0.812, 0.102, 0.453, 0.506, 0.045, P.factionPanel],
      ],
      P.silverPearl,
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
    body.addBox(x, 0.351, -0.821, 0.164, 0.067, 0.033, P.solarisGlow);
  }
  wake(craft, 0.279, 0.351, -0.823, 0.079, 0.382);
  rudders(craft, 0.248, 0.458, -0.464, 0.353, 0.396, 0.23);
  return finish();
}

export function dropship(make: Forge) {
  const craft = make('dropship', 1.06);
  const { body, part, P, finish } = craft;
  // A pair of pierced crowns surrounds the twin gravity wells. The window
  // band wraps a suspended deck, with a raised bridge at the bow.
  fairing(
    body,
    0,
    [
      [-1.247, 0.236, 0.283, 0.531],
      [-0.757, 0.489, 0.107, 0.711],
      [0.39, 0.553, 0.091, 0.751],
      [0.93, 0.403, 0.222, 0.657],
      [1.24, 0.166, 0.352, 0.468, 0, P.gold],
    ],
    P.pearl,
    P.silverPearl,
    P.navy,
    P.factionGold
  );
  canopy(body, P, 0, 0.622, 0.177, 1.059, 0.35, 0.249);
  fairing(
    body,
    0,
    [
      [-1.055, 0.173, 0.554, 0.676],
      [-0.61, 0.305, 0.592, 0.844],
      [-0.059, 0.366, 0.635, 0.844],
      [0.375, 0.21, 0.69, 0.793],
    ],
    P.factionPanel,
    P.navySlate,
    P.goldDeep
  );
  crown(body, P, 0.852, -0.414, 0.151);
  body.addBox(0, 0.846, -0.124, 0.428, 0.044, 0.133, P.gold);
  part('payload', [0, 0.869, -0.124]).addBox(0, 0, 0, 0.386, 0.023, 0.089, P.solarisGlow);
  for (const s of sides) {
    const x = 0.966 * s;
    foil(
      body,
      s,
      [
        [0.251, 0.408, -0.881, 0.665, 0.237],
        [0.55, 0.387, -0.323, 0.178, 0.173],
        [0.979, 0.356, -0.25, 0.106, 0.076],
      ],
      P.navySlate,
      P.gold,
      P.navyDeep
    );
    fairing(
      body,
      s * 0.421,
      [
        [-0.962, 0.052, 0.297, 0.539],
        [-0.542, 0.116, 0.278, 0.57],
        [0.413, 0.151, 0.301, 0.58],
        [0.988, 0.081, 0.393, 0.549, s * -0.101, P.gold],
      ],
      P.factionPanel,
      P.solarisSoft,
      P.navy,
      P.pearlBright
    );
    for (let i = 0; i < 4; i++)
      body.addBox(s * (0.555 - 0.01 * i), 0.457, 0.377 - 0.244 * i, 0.043, 0.054, 0.166, P.solarisGlow);
    lathe(body, x, -0.078, 10, [
      [0.176, 0.088],
      [0.259, 0.193, P.solarisGlow],
      [0.458, 0.208, P.navy],
      [0.603, 0.156, P.gold],
      [0.743, 0.052, P.pearlBright],
    ]);
    const halo = part('gyro' + side(s), [x, 0.57, -0.078]);
    hoop(halo, 0.433, 0.073, 0.072, P.gold, 0, 0, 14);
    hoop(halo, 0.313, 0.025, 0.043, P.conduit, 0, 0, 14);
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI * i) / 3;
      halo.addBox(0.399 * Math.sin(angle), 0.026, 0.399 * Math.cos(angle), 0.083, 0.084, 0.177, {
        ...P.pearlBright,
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
  wake(craft, 0.132, 0.421, -1.24, 0.071, 0.227);
  return finish();
}
