import {
  canopy,
  crown,
  fairing,
  hoop,
  lathe,
  lens,
  MeshBuilder,
  radial,
  rudders,
  runners,
  shell,
  side,
  sides,
  spar,
  wake,
  type Craft,
  type Forge,
  type Mat,
} from './fabrication.js';

/** Both haulers use the same open assay bin. The lip turns back down the inside wall. */
function hold({ P, body, part }: Craft, scrap: boolean) {
  shell(
    body,
    0,
    -0.336,
    0.123,
    [
      [0.21, 0.762, 0.855],
      [0.452, 0.902, 0.958, P.navyDeep],
      [0.679, 0.964, 1.021, P.pearl],
      [0.722, 0.989, 1.046, P.gold],
      [0.722, 0.827, 0.914, P.gold],
      [0.704, 0.806, 0.891, P.factionPanel],
      [0.445, 0.717, 0.786, P.navySlate],
      [0.443, 0.697, 0.76, P.navyDeep],
    ],
    P.navyDeep
  );
  const cargo = part('cargo', [0, 0.447, -0.336]);
  const milky: Mat = { ...P.pearlBright, emissive: 0.2, color: [0.84, 0.95, 1] };
  const glass: Mat = { ...milky, color: [1, 1, 1], emissive: 0.48 };
  // Locked to the bin's floor at every fill percentage. The apparent random
  // variations in height and orientation are deterministic, including wreckage.
  let i = 0;
  for (const z of [-0.226, 0, 0.226])
    for (const x of [-0.218, 0, 0.218]) {
      const a = 1.72 * i++,
        h = 0.36 + 0.081 * Math.sin(a) + (x === 0 ? 0.076 : 0);
      if (scrap) {
        const mat = i % 3 === 0 ? P.goldDeep : i % 3 === 1 ? P.silverPearl : P.navy;
        cargo.addPrism(x, h * 0.445, z, 4, 0.136, 0.159, h * 0.89, { ...mat, angleOffset: a, capBottom: false });
        cargo.addBox(x, h * 0.86, z, 0.214, 0.082, 0.173, { ...P.plazaTile, rot: [0.19, a, 0.19] });
      } else {
        const dx = Math.sin(a) * 0.045;
        cargo.addPrism(x, h * 0.365, z, 5, 0.133, 0.157, h * 0.73, {
          ...milky,
          topOffsetX: dx,
          angleOffset: a,
          capTop: false,
          capBottom: false,
        });
        cargo.addPrism(x + dx, h * 0.865, z, 5, 0, 0.133, h * 0.27, {
          ...glass,
          topOffsetZ: Math.cos(a) * 0.081,
          angleOffset: a,
          capBottom: false,
        });
      }
    }
}

function assayRig(make: Forge) {
  const rig = make('harvester', 0.92),
    { body, P, part, finish } = rig;
  runners(rig, 0.55, 0.191, -0.793, 0.838, 0.583, 0.024);
  hold(rig, false);
  fairing(
    body,
    0,
    [
      [0.02, 0.49, 0.193, 0.462],
      [0.456, 0.536, 0.153, 0.475],
      [0.757, 0.442, 0.285, 0.384],
    ],
    P.navySlate,
    P.factionPanel,
    P.navyDeep
  );
  for (const s of sides) {
    // Twin gilded intake arches shield the rollers without covering their teeth.
    fairing(
      body,
      s * 0.433,
      [
        [0.082, 0.091, 0.353, 0.593],
        [0.247, 0.131, 0.333, 0.791],
        [0.431, 0.152, 0.281, 0.846],
        [0.661, 0.111, 0.362, 0.705],
        [0.87, 0.072, 0.286, 0.412],
      ],
      P.pearlBright,
      P.factionPanel,
      P.navy,
      P.gold
    );
    canopy(body, P, s * 0.438, 0.738, 0.279, 0.56, 0.084, 0.115);
    const mill = part('crusher' + side(s), [s * 0.189, 0.552, 0.669]);
    lens(mill, 0, 0, 8, [
      [-0.244, 0.141],
      [0.044, 0.164, P.navy],
      [0.095, 0.165, P.gold],
      [0.11, 0.13, P.navySlate],
      [0.124, 0.061, P.solarisGlow],
    ]);
    const tooth = new MeshBuilder();
    tooth.addBox(0.15, 0, -0.086, 0.061, 0.041, 0.306, { ...P.gold, rot: [-0.26 * s, 0, 0] });
    radialTeeth(mill, tooth);
  }
  // An open trough with a gilded lower comb. It tips up into the nip between
  // the two mills instead of passing through the cargo when the truck fills.
  const scoop = part('scoop', [0, 0.378, 0.739]);
  fairing(
    scoop,
    0,
    [
      [-0.04, 0.373, -0.033, 0.032],
      [0.366, 0.503, -0.202, -0.153],
      [0.507, 0.514, -0.239, -0.21],
    ],
    P.navySlate,
    P.goldDeep,
    P.navy
  );
  for (const s of sides) {
    fairing(
      scoop,
      s * 0.419,
      [
        [-0.048, 0.071, -0.035, 0.118],
        [0.116, 0.081, -0.115, 0.071],
        [0.511, 0.053, -0.246, -0.123, s * 0.079],
      ],
      P.gold,
      P.pearl,
      P.navy
    );
    scoop.addPrism(s * 0.476, 0.006, 0.011, 8, 0.106, 0.106, 0.078, { ...P.factionGold, axis: 'x' });
  }
  for (let i = -3; i <= 3; i++)
    fairing(
      scoop,
      i * 0.12,
      [
        [0.402, 0.052, -0.23, -0.159],
        [0.619, 0.024, -0.268, -0.243],
      ],
      P.gold,
      P.goldDeep,
      P.navy
    );
  wake(rig, 0.55, 0.372, -0.801, 0.087, 0.18);
  return finish([
    [0, 0.213, 1.266],
    [0, 0.68, 0.665],
    [0, 0.947, -0.262],
  ]);
}

function radialTeeth(mill: MeshBuilder, tooth: MeshBuilder) {
  for (let i = 0; i < 6; i++) mill.merge(tooth, 0, 0, 0, 0, 0, (i * Math.PI) / 3);
}

function liquidator(make: Forge) {
  const rig = make('salvager', 0.92),
    { P, body, part, finish } = rig;
  runners(rig, 0.565, 0.203, -0.914, 0.93, 0.625, -0.053);
  hold(rig, true);
  fairing(
    body,
    0,
    [
      [0.063, 0.515, 0.218, 0.415],
      [0.469, 0.591, 0.145, 0.551],
      [0.822, 0.421, 0.161, 0.365],
    ],
    P.pearl,
    P.silverPearl,
    P.navy
  );
  // Offset jib leaves a clear path from the magnet to the bin.
  lathe(body, 0.392, 0.394, 8, [
    [0.412, 0.219],
    [0.601, 0.207, P.navy],
    [0.645, 0.175, P.gold],
  ]);
  canopy(body, P, -0.237, 0.511, 0.148, 0.726, 0.182, 0.199);
  const crane = part('crane', [0.392, 0.626, 0.395]);
  // The crane turns on the front turntable. A high suspended magnet feeds a
  // low pair of outward hinging jaws, leaving clearance over the bin.
  spar(
    crane,
    [
      [-0.06, 0, 0, 0.293, 0.361],
      [0.217, 0, -0.045, 0.263, 0.271],
      [0.545, 0, 0.044, 0.192, 0.221, P.pearl],
      [0.659, 0, 0.133, 0.159, 0.187, P.factionPanel],
    ],
    P.navy,
    P.gold
  );
  fairing(
    crane,
    0,
    [
      [-0.162, 0.126, 0.145, 0.316],
      [-0.035, 0.153, 0.256, 0.569],
      [0.16, 0.107, 0.451, 0.688, 0],
      [0.52, 0.104, 0.514, 0.652, -0.162],
      [0.679, 0.123, 0.482, 0.649, -0.332],
      [0.803, 0.079, 0.435, 0.593, -0.435],
    ],
    P.factionPanel,
    P.pearl,
    P.gold,
    P.gold
  );
  // Lift cables and slung electromagnetic head.
  for (const s of sides) {
    crane.addBox(s * 0.053 - 0.392, 0.327, 0.723, 0.033, 0.371, 0.033, P.navy);
    crane.addPrism(s * 0.139, 0.279, 0, 8, 0.098, 0.098, 0.082, { ...P.gold, axis: 'x' });
  }
  lathe(crane, -0.392, 0.723, 8, [
    [0.038, 0.137],
    [0.083, 0.187, P.solarisGlow],
    [0.146, 0.181, P.navy],
    [0.21, 0.107, P.gold],
  ]);
  for (const s of sides) {
    const jaw = part('jaw' + side(s), [s * 0.37, 0.27, 0.664]);
    fairing(
      jaw,
      0,
      [
        [-0.051, 0.089, -0.105, 0.124],
        [0.153, 0.116, -0.129, 0.153, s * 0.053],
        [0.487, 0.086, -0.178, 0.051, s * 0.069],
        [0.654, 0.053, -0.205, -0.085, -s * 0.084],
        [0.686, 0.031, -0.207, -0.169, -s * 0.172],
      ],
      P.factionGold,
      P.pearl,
      P.navy,
      P.navySlate
    );
    jaw.addPrism(0, 0.109, 0, 8, 0.102, 0.102, 0.148, P.navySlate);
    jaw.addPrism(0, 0.186, 0, 6, 0.056, 0.074, 0.051, P.solarisSoft);
  }
  rudders(rig, 0.557, 0.552, -0.562, 0.292, 0.241, 0.074);
  return finish([
    [0, 0.14, 1.271],
    [0, 0.847, 1.047],
    [0, 1.06, -0.373],
  ]);
}

function charter(make: Forge) {
  const rig = make('mcv', 1.05),
    { body, P, part, finish } = rig;
  runners(rig, 0.636, 0.241, -0.994, 0.969, 0.615, -0.078);
  fairing(
    body,
    0,
    [
      [-1.02, 0.462, 0.321, 0.569],
      [-0.692, 0.651, 0.221, 0.624],
      [0.483, 0.606, 0.183, 0.606],
      [1.053, 0.274, 0.257, 0.411],
    ],
    P.pearl,
    P.silverPearl,
    P.navy,
    P.factionPanel
  );
  canopy(body, P, 0, 0.49, 0.302, 0.939, 0.329, 0.242);
  // The Citadel's gilded ribs are folded around its travelling command tower.
  shell(body, 0, -0.221, 0.156, [
    [0.476, 1.016, 1.225],
    [0.687, 1.054, 1.146, P.factionPanel],
    [0.771, 0.867, 1.041, P.gold],
    [0.926, 0.789, 0.853, P.pearl],
    [0.991, 0.707, 0.787, P.navy],
    [1.051, 0.565, 0.649, P.pearlBright],
  ]);
  for (const s of sides) {
    for (const t of sides) {
      const z = t * 0.396 - 0.227;
      spar(
        body,
        [
          [0.462, s * 0.527, z, 0.183, 0.241],
          [0.788, s * 0.501, z, 0.136, 0.205],
          [0.972, s * 0.391, z - t * 0.041, 0.115, 0.153, P.gold],
          [1.209, s * 0.266, z - t * 0.214, 0.077, 0.091, P.gold],
        ],
        P.factionGold,
        P.goldDeep
      );
      body.addBox(s * 0.503, 0.813, z, 0.083, 0.033, 0.215, P.solarisGlow);
    }
    fairing(
      body,
      s * 0.5,
      [
        [-0.97, 0.073, 0.453, 0.558],
        [-0.862, 0.081, 0.523, 0.852],
        [-0.581, 0.089, 0.613, 0.923],
        [0.112, 0.076, 0.601, 0.868],
        [0.452, 0.056, 0.482, 0.627],
      ],
      P.pearlBright,
      P.factionPanel,
      P.navy,
      P.gold
    );
  }
  crown(body, P, 1.047, -0.22, 0.263);
  const ring = part('ring', [0, 1.287, -0.221]);
  hoop(ring, 0.295, 0.061, 0.063, P.gold, 0, 0, 14);
  const clasp = new MeshBuilder();
  clasp.addBox(0.268, 0, 0, 0.089, 0.092, 0.074, P.solarisGlow);
  radial(ring, clasp, 4);
  const core = part('core', [0, 1.256, -0.221]);
  lathe(core, 0, 0, 6, [
    [-0.155, 0.007],
    [0, 0.117, P.solarisSoft],
    [0.166, 0.012, P.solarisGlow],
  ]);
  rudders(rig, 0.68, 0.566, -0.672, 0.32, 0.298, 0.079);
  wake(rig, 0.636, 0.387, -1, 0.111, 0.183);
  return finish();
}

export function economy(make: Forge) {
  return { harvester: assayRig(make), salvager: liquidator(make), mcv: charter(make) };
}
