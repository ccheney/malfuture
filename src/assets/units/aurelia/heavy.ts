import {
  bearing,
  bone,
  canopy,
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
  type Craft,
  type Forge,
  type V,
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
  const knee: V = [s * (a + 0.08), -y * 0.346, d * k];
  bone(
    leg,
    [
      [0, 0.06, 0, 0.1],
      [s * 0.1, -y * 0.08, d * 0.01, 0.15],
      [s * (a - 0.02), -y * 0.27, d * k * 0.86, 0.115, P.factionPanel],
      [...knee, 0.09, P.gold],
    ],
    6,
    P.navy
  );
  bone(
    leg,
    [
      [...knee, 0.085],
      [s * (a + 0.06), -y * 0.47, d * k * 0.7, 0.124, P.gold],
      [s * (a + 0.02), -y * 0.7, d * 0.03, 0.112, P.pearlBright],
      [s * a, -y + 0.11, -d * 0.02, 0.075, P.navy],
      [s * a, -y + 0.06, -d * 0.01, 0.09, P.navy],
    ],
    6,
    P.navy
  );
  hull(
    leg,
    s * a,
    [
      [-0.21, 0.07, -y, -y + 0.03, -y + 0.06, -y + 0.07],
      [-0.07, 0.135, -y, -y + 0.05, -y + 0.12, -y + 0.15],
      [0.08, 0.145, -y, -y + 0.05, -y + 0.11, -y + 0.14],
      [0.24, 0.07, -y, -y + 0.02, -y + 0.045, -y + 0.05],
    ],
    { deck: P.pearlBright, shoulder: P.gold, side: P.pearl, keel: P.navyDeep },
    0.6
  );
  leg.addPrism(knee[0], knee[1], knee[2], 8, 0.128, 0.128, 0.2, { ...P.gold, axis: 'x' });
  leg.addPrism(knee[0] + s * 0.095, knee[1], knee[2], 8, 0.08, 0.08, 0.05, { ...P.navy, axis: 'x' });
}

function archon(make: Forge) {
  const rig = make('siege', 0.94),
    { P, body, part, finish } = rig;
  hull(
    body,
    0,
    [
      [-0.72, 0.25, 0.34, 0.42, 0.56, 0.61],
      [-0.44, 0.46, 0.31, 0.42, 0.66, 0.72],
      [0.26, 0.44, 0.3, 0.42, 0.64, 0.7],
      [0.72, 0.26, 0.44, 0.49, 0.58, 0.61],
    ],
    yacht(P, P.factionPanel),
    0.62
  );
  canopy(body, P, 0, 0.59, 0.24, 0.78, 0.24, 0.18);
  for (const s of sides) {
    strut(rig, s);
    strut(rig, s, true);
    thruster(body, P, [s * 0.24, 0.5, -0.68], 0.12, 0.26, P.navySlate, 8);
  }
  bearing(body, P, 0.758, 0.384, -0.101);
  const turret = part('turret', [0, 0.749, -0.101]);
  shell(turret, 0, -0.14, 0.16, [
    [-0.048, 0.7, 0.84],
    [0.05, 0.8, 0.94, P.navy],
    [0.09, 0.8, 0.94, P.gold],
    [0.12, 0.7, 0.84, P.pearl],
  ]);
  // Two tall cheeks cradle the gun and leave its breech exposed between them.
  for (const s of sides) {
    hull(
      turret,
      s * 0.31,
      [
        [-0.62, 0.06, 0.08, 0.14, 0.24, 0.27],
        [-0.34, 0.125, 0.08, 0.16, 0.4, 0.46],
        [0.1, 0.13, 0.08, 0.15, 0.34, 0.4],
        [0.42, 0.05, 0.03, 0.07, 0.13, 0.15, -s * 0.02],
      ],
      yacht(P, P.factionPanel, P.pearlBright),
      0.56
    );
    turret.addPrism(s * 0.4, 0.2, 0.05, 8, 0.13, 0.13, 0.12, { ...P.gold, axis: 'x' });
    turret.addPrism(s * 0.455, 0.2, 0.05, 8, 0.078, 0.078, 0.05, { ...P.solarisGlow, axis: 'x' });
  }
  // A permanent upward rake makes the artillery silhouette unambiguous even
  // while idle. Recoil and elevation are relative to the trunnion.
  const barrel = part('barrel', [0, 0.183, 0.09], 'turret'),
    tube = new MeshBuilder();
  lens(tube, 0, 0, 10, [
    [-0.5, 0.02],
    [-0.48, 0.12, P.gold],
    [-0.38, 0.17, P.goldDeep],
    [-0.36, 0.2, P.navy],
    [0.1, 0.2, P.navy],
    [0.11, 0.222, P.gold],
    [0.2, 0.222, P.gold],
    [0.21, 0.15, P.goldDeep],
    [0.82, 0.13, P.pearlBright],
    [0.84, 0.2, P.gold],
    [0.91, 0.212, P.gold],
    [1.17, 0.212, P.factionPanel],
    [1.24, 0.212, P.gold],
    [1.24, 0.146, P.goldDeep],
    [1.08, 0.12, P.navyDeep],
    [1.085, 0.116, P.solarisGlow],
  ]);
  for (const s of sides)
    bone(
      tube,
      [
        [s * 0.16, -0.05, 0.12, 0.05],
        [s * 0.155, -0.05, 0.52, 0.05, P.goldDeep],
        [s * 0.15, -0.05, 0.54, 0.032, P.gold],
        [s * 0.14, -0.05, 0.86, 0.032, P.silverPearl],
      ],
      6,
      P.goldDeep
    );
  fairing(
    tube,
    0,
    [
      [0.2, 0.12, 0.05, 0.19],
      [0.34, 0.15, 0.04, 0.215],
      [0.72, 0.1, 0.05, 0.165],
    ],
    P.pearlBright,
    P.navySlate,
    P.navy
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
  bearing(body, P, 0.791, 0.32);
  const turret = part('turret', [0, 0.79, 0]);
  hull(
    turret,
    0,
    [
      [-0.45, 0.17, 0, 0.06, 0.18, 0.22],
      [-0.2, 0.37, -0.05, 0.05, 0.27, 0.33],
      [0.14, 0.36, -0.04, 0.05, 0.24, 0.3],
      [0.36, 0.22, 0.05, 0.1, 0.17, 0.2],
    ],
    yacht(P, P.factionPanel),
    0.62
  );
  // A golden tuning fork cups the discharge sphere well clear of the crew.
  for (const s of sides) {
    spar(
      turret,
      [
        [-0.04, s * 0.27, -0.03, 0.15, 0.34],
        [0.2, s * 0.43, -0.04, 0.17, 0.33],
        [0.44, s * 0.43, -0.05, 0.12, 0.22, P.pearlBright],
        [0.47, s * 0.425, -0.05, 0.125, 0.22, P.gold],
        [0.72, s * 0.31, -0.06, 0.06, 0.11, P.gold],
      ],
      P.pearlBright
    );
    turret.addBox(s * 0.44, 0.24, 0.14, 0.11, 0.1, 0.05, P.solarisGlow);
  }
  const core = part('core', [0, 0.428, -0.059], 'turret');
  lathe(core, 0, 0, 10, [
    [-0.17, 0.05],
    [-0.13, 0.13, P.gold],
    [-0.06, 0.19, P.solarisSoft],
    [0.05, 0.198, P.solarisGlow],
    [0.14, 0.14, P.solarisGlow],
    [0.2, 0.045, P.solarisSoft],
  ]);
  const ring = part('ring', [0, 0.501, -0.064], 'turret');
  hoop(ring, 0.288, 0.04, 0.045, P.gold, 0, 0, 14);
  const clip = new MeshBuilder();
  clip.addBox(0.27, 0, 0, 0.08, 0.1, 0.12, P.navy);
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

// One third of a hollow hover deck. The wedge ends have their own caps so
// daylight stays visible between the three porcelain cradles.
function praetor(make: Forge) {
  const { P, body, part, finish } = make('logistics', 0.86);
  const deck = new MeshBuilder();
  const point = (i: number, r: number, y: number): V => {
    const a = (i - 4) * 0.23;
    return [Math.sin(a) * r, y, Math.cos(a) * r];
  };
  const profile: [number, number][] = [
    [0.436, 0.15],
    [0.487, 0.238],
    [0.756, 0.238],
    [0.85, 0.176],
    [0.846, 0.116],
    [0.732, 0.028],
    [0.483, 0.058],
  ];
  const panels = [P.gold, P.pearlBright, P.factionPanel, P.gold, P.solarisSoft, P.navyDeep, P.navy];
  const section = (i: number) => profile.map(([r, y]) => point(i, r, y));
  let a = section(0);
  for (let i = 1; i <= 8; i++) {
    const b = section(i);
    for (let j = 0; j < panels.length; j++) {
      const k = (j + 1) % panels.length;
      deck.addQuad(a[j], a[k], b[k], b[j], j === 1 && i > 2 && i < 7 ? P.navySlate : panels[j]);
    }
    a = b;
  }
  for (const i of [0, 8]) {
    const edge = section(i);
    for (let j = 1; j < edge.length - 1; j++)
      deck.addTriangle(edge[0], edge[j], edge[j + 1], null, null, null, P.goldDeep, [i === 0 ? -1 : 1, 0, 0]);
  }
  deck.addBox(0, 0.127, 0.331, 0.117, 0.101, 0.408, P.gold);
  deck.addBox(0, 0.181, 0.332, 0.067, 0.015, 0.319, P.conduit);
  // Each cradle offers a raised landing ring over a dark, recessed deck.
  lathe(deck, 0, 0.62, 12, [
    [0.22, 0.17],
    [0.28, 0.16, P.pearlBright],
    [0.294, 0.142, P.gold],
    [0.294, 0.11, P.gold],
    [0.25, 0.1, P.goldDeep],
    [0.252, 0.05, P.navyDeep],
    [0.256, 0.046, P.solarisGlow],
  ]);
  for (const i of [2, 6])
    deck.addBox(...point(i, 0.62, 0.243), 0.034, 0.022, 0.25, { ...P.gold, rot: [0, (i - 4) * 0.23, 0] });
  radial(body, deck, 3);
  lathe(body, 0, 0, 12, [
    [-0.015, 0.136],
    [0.092, 0.227, P.navy],
    [0.182, 0.239, P.factionGold],
    [0.252, 0.29, P.pearl],
    [0.282, 0.266, P.navy],
    [0.282, 0.169, P.gold],
    [0.317, 0.106, P.solarisSoft],
  ]);
  const tower = new MeshBuilder();
  spar(
    tower,
    [
      [0.283, 0, 0.105, 0.113, 0.119],
      [0.44, 0, 0.092, 0.087, 0.094],
      [0.813, 0, 0.059, 0.039, 0.048, P.pearl],
      [0.865, 0, 0.054, 0.026, 0.032, P.gold],
    ],
    P.factionPanel,
    P.gold
  );
  radial(body, tower, 3);
  const dial = part('radar', [0, 0.467, 0]);
  hoop(dial, 0.207, 0.032, 0.035, P.gold);
  for (const sign of sides) dial.addBox(0, 0, sign * 0.195, 0.087, 0.056, 0.051, P.solarisGlow);
  return finish();
}

/** A three-arch projection chamber over a stepped orbital bridge. */
function sovereign(make: Forge) {
  const rig = make('leviathan', 1.28),
    { P, body, part, finish } = rig;
  hull(
    body,
    0,
    [
      [-1.21, 0.5, 0.29, 0.38, 0.49, 0.54],
      [-0.79, 0.82, 0.15, 0.34, 0.56, 0.62],
      [0.23, 0.79, 0.14, 0.34, 0.6, 0.67],
      [0.96, 0.54, 0.18, 0.33, 0.51, 0.56],
      [1.3, 0.2, 0.29, 0.35, 0.41, 0.43],
    ],
    yacht(P, P.navySlate),
    0.74
  );
  hull(
    body,
    0,
    [
      [0.25, 0.4, 0.4, 0.5, 0.64, 0.69],
      [0.75, 0.46, 0.36, 0.46, 0.64, 0.69],
      [1.1, 0.3, 0.32, 0.4, 0.53, 0.57],
      [1.7, 0.03, 0.36, 0.39, 0.41, 0.42],
    ],
    yacht(P, P.factionPanel, P.pearlBright),
    0.64
  );
  canopy(body, P, 0, 0.62, 0.5, 1.2, 0.27, 0.21);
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
    hull(
      body,
      x,
      [
        [-1.08, 0.18, 0.31, 0.42, 0.56, 0.6],
        [-0.85, 0.26, 0.28, 0.4, 0.66, 0.72],
        [0.1, 0.25, 0.27, 0.38, 0.57, 0.63],
        [0.6, 0.23, 0.27, 0.37, 0.54, 0.6, -s * 0.03],
        [1.02, 0.15, 0.29, 0.36, 0.46, 0.5, -s * 0.13],
        [1.42, 0.02, 0.36, 0.38, 0.395, 0.4, -s * 0.42],
      ],
      yacht(P, P.pearlBright, P.pearl),
      0.62
    );
    thruster(body, P, [x, 0.5, -1.08], 0.23, 0.44, P.factionPanel, 12);
    for (let i = 0; i < 3; i++) body.addBox(x, 0.7, -0.44 - i * 0.12, 0.26, 0.05, 0.06, P.navy);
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
  wake(rig, 0.759, 0.5, -1.13, 0.14, 0.27);
  rudders(rig, 0.874, 0.657, -0.847, 0.307, 0.346, 0.214);

  shell(body, 0, -0.051, 0.21, [
    [0.521, 1.222, 1.62],
    [0.76, 1.13, 1.4, P.pearlBright],
    [0.8, 1.17, 1.44, P.gold],
    [0.84, 1.1, 1.36, P.gold],
    [0.84, 0.98, 1.24, P.navy],
    [0.98, 0.94, 1.18, P.solarisSoft],
    [1.0, 1.0, 1.24, P.gold],
    [1.05, 0.92, 1.14, P.factionPanel],
  ]);
  lathe(body, 0, 0, 12, [
    [1.021, 0.521],
    [1.072, 0.543, P.navy],
    [1.124, 0.521, P.gold],
    [1.161, 0.358, P.navyDeep],
    [1.254, 0.263, P.conduit],
    [1.292, 0.174, P.pearlBright],
  ]);
  const arch = new MeshBuilder();
  spar(
    arch,
    [
      [0.859, 0, 0.478, 0.339, 0.219],
      [1.291, 0, 0.688, 0.237, 0.167],
      [1.794, 0, 0.618, 0.146, 0.107, P.pearlBright],
      [2.242, 0, 0.516, 0.117, 0.087, P.gold],
      [2.426, 0, 0.359, 0.092, 0.057, P.gold],
    ],
    P.factionPanel,
    P.gold
  );
  arch.addBox(0, 1.296, 0.774, 0.104, 0.171, 0.039, P.solarisGlow);
  radial(body, arch, 3, Math.PI);
  hoop(body, 0.457, 0.025, 0.047, P.factionGold, 0, 0, 18, 1.637);
  const lensStand = new MeshBuilder();
  spar(
    lensStand,
    [
      [1.098, 0, 0.273, 0.212, 0.142],
      [1.416, 0, 0.469, 0.122, 0.139],
      [1.675, 0, 0.424, 0.068, 0.092],
    ],
    P.navy,
    P.gold
  );
  radial(body, lensStand, 3);
  const diadem = part('radar', [0, 2.46, 0]);
  hoop(diadem, 0.408, 0.074, 0.063, P.gold);
  const tine = new MeshBuilder();
  spar(
    tine,
    [
      [0, 0, 0.373, 0.116, 0.059],
      [0.159, 0, 0.401, 0.033, 0.043],
    ],
    P.factionGold,
    P.pearlBright
  );
  tine.addBox(0, 0.028, 0.412, 0.067, 0.058, 0.038, P.solarisGlow);
  radial(diadem, tine, 6);
  const cell = part('sealedCore', [0, 2.1, 0]);
  lathe(cell, 0, 0, 8, [
    [-0.247, 0.09],
    [-0.119, 0.233, P.navySlate],
    [0.122, 0.224, P.navyDeep],
    [0.149, 0.219, P.goldDeep],
    [0.241, 0.1, P.navy],
  ]);
  return finish();
}

export function heavy(make: Forge) {
  return { logistics: praetor(make), siege: archon(make), empwalker: arbitrator(make), leviathan: sovereign(make) };
}
