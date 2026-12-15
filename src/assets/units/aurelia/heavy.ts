import {
  bearing,
  canopy,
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
    [0.451, 0.146],
    [0.487, 0.238],
    [0.806, 0.238],
    [0.84, 0.196],
    [0.836, 0.116],
    [0.732, 0.028],
    [0.483, 0.058],
  ];
  const panels = [P.gold, P.pearlBright, P.factionGold, P.navy, P.solarisSoft, P.navyDeep, P.factionPanel];
  const section = (i: number) => profile.map(([r, y]) => point(i, r, y));
  let a = section(0);
  for (let i = 1; i <= 8; i++) {
    const b = section(i);
    for (let j = 0; j < panels.length; j++) {
      const k = (j + 1) % panels.length;
      deck.addQuad(a[j], a[k], b[k], b[j], j === 1 && (i === 2 || i === 7) ? P.factionPanel : panels[j]);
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
  lathe(deck, 0, 0.645, 12, [
    [0.22, 0.175],
    [0.262, 0.164, P.navy],
    [0.286, 0.138, P.gold],
    [0.286, 0.102, P.factionGold],
    [0.259, 0.092, P.navyDeep],
    [0.262, 0.033, P.navy],
    [0.268, 0.03, P.indicator],
  ]);
  // Gold seams follow the panel lines and break up the white arc at icon scale.
  for (const i of [2, 6]) {
    const seam = point(i, 0.642, 0.243);
    deck.addBox(...seam, 0.027, 0.014, 0.289, { ...P.gold, rot: [0, (i - 4) * 0.23, 0] });
    deck.addBox(...point(i, 0.749, 0.254), 0.055, 0.014, 0.043, P.navy);
  }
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
      [1.69, 0.077, 0.301, 0.426],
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
        [1.404, 0.063, 0.348, 0.427, -s * 0.421],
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

  shell(body, 0, -0.051, 0.21, [
    [0.521, 1.222, 1.62],
    [0.832, 1.13, 1.37, P.pearl],
    [0.873, 1.163, 1.397, P.gold],
    [0.956, 1.077, 1.27, P.navy],
    [1.036, 0.908, 1.18, P.factionPanel],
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
      [1.794, 0, 0.618, 0.146, 0.107, P.pearl],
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
