import {
  canopy,
  crown,
  fairing,
  glasshouse,
  hoop,
  hull,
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
  yacht,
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
    0.14,
    [
      [0.21, 0.74, 0.83],
      [0.4, 0.9, 0.96, P.navyDeep],
      [0.66, 1, 1.05, scrap ? P.factionPanel : P.navy],
      [0.69, 1.03, 1.08, P.gold],
      [0.76, 1.03, 1.08, P.gold],
      [0.76, 0.84, 0.92, P.gold],
      [0.7, 0.806, 0.891, P.goldDeep],
      [0.445, 0.717, 0.786, P.navySlate],
      [0.443, 0.697, 0.76, P.navyDeep],
    ],
    P.navyDeep
  );
  // White ribs brace the tailgate. They lean out with the bin and taper into the keel.
  const rib = new MeshBuilder();
  spar(
    rib,
    [
      [0.3, 0, 0.41, 0.1, 0.05],
      [0.42, 0, 0.45, 0.12, 0.09],
      [0.7, 0, 0.5, 0.1, 0.09],
    ],
    P.pearlBright
  );
  for (const x of [-0.24, 0.24]) body.merge(rib, x, 0, -0.366, 0, Math.PI);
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
  hull(
    body,
    0,
    [
      [0.02, 0.5, 0.19, 0.3, 0.42, 0.46],
      [0.46, 0.54, 0.15, 0.29, 0.42, 0.47],
      [0.76, 0.44, 0.27, 0.32, 0.37, 0.39],
    ],
    yacht(P, P.navySlate, P.navy),
    0.7
  );
  for (const s of sides) {
    // Twin intake arches shield the rollers. The bridge rides on the left one, a survey dome on the right.
    hull(
      body,
      s * 0.433,
      [
        [0.08, 0.09, 0.36, 0.43, 0.56, 0.6],
        [0.25, 0.14, 0.33, 0.45, 0.72, 0.78],
        [0.44, 0.16, 0.28, 0.42, 0.75, 0.81],
        [0.67, 0.12, 0.35, 0.42, 0.62, 0.67],
        [0.89, 0.06, 0.29, 0.32, 0.38, 0.4],
      ],
      { deck: P.pearlBright, shoulder: P.gold, side: P.factionPanel, keel: P.navy },
      0.62
    );
    if (s < 0) canopy(body, P, s * 0.433, 0.72, 0.16, 0.76, 0.13, 0.23);
    else crown(body, P, 0.8, 0.36, 0.115, s * 0.433);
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
  hull(
    body,
    0,
    [
      [0.06, 0.52, 0.21, 0.3, 0.38, 0.42],
      [0.47, 0.59, 0.15, 0.31, 0.5, 0.55],
      [0.83, 0.42, 0.17, 0.26, 0.34, 0.37],
    ],
    yacht(P, P.navySlate, P.silverPearl),
    0.72
  );
  // Offset jib leaves a clear path from the magnet to the bin.
  lathe(body, 0.392, 0.394, 8, [
    [0.412, 0.219],
    [0.601, 0.207, P.navy],
    [0.645, 0.175, P.gold],
  ]);
  canopy(body, P, -0.25, 0.49, 0.12, 0.82, 0.215, 0.27);
  const crane = part('crane', [0.392, 0.626, 0.395]);
  // The crane turns on the front turntable. A high suspended magnet feeds a
  // low pair of outward hinging jaws, leaving clearance over the bin.
  spar(
    crane,
    [
      [-0.06, 0, 0, 0.32, 0.38],
      [0.217, 0, -0.045, 0.27, 0.28, P.gold],
      [0.545, 0, 0.044, 0.2, 0.23, P.pearlBright],
      [0.659, 0, 0.133, 0.17, 0.2, P.gold],
    ],
    P.navy
  );
  hull(
    crane,
    0,
    [
      [-0.19, 0.1, 0.17, 0.22, 0.3, 0.33],
      [-0.03, 0.15, 0.26, 0.38, 0.53, 0.59],
      [0.17, 0.13, 0.44, 0.53, 0.65, 0.71],
      [0.52, 0.12, 0.49, 0.56, 0.64, 0.68, -0.162],
      [0.68, 0.14, 0.46, 0.54, 0.63, 0.67, -0.332],
      [0.82, 0.07, 0.43, 0.48, 0.56, 0.59, -0.45],
    ],
    yacht(P, P.factionPanel, P.pearlBright),
    0.62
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
  hull(
    body,
    0,
    [
      [-1.0, 0.46, 0.32, 0.4, 0.53, 0.57],
      [-0.68, 0.64, 0.22, 0.36, 0.57, 0.62],
      [0.48, 0.6, 0.19, 0.35, 0.54, 0.6],
      [0.84, 0.44, 0.23, 0.34, 0.46, 0.5],
      [1.08, 0.2, 0.3, 0.36, 0.39, 0.41],
    ],
    yacht(P, P.navySlate),
    0.72
  );
  canopy(body, P, 0, 0.48, 0.28, 1.0, 0.33, 0.29);
  // The Citadel travels folded. Its terraces are stacked under a glass drum, with the ribs drawn in.
  shell(body, 0, -0.221, 0.2, [
    [0.476, 1.03, 1.24],
    [0.65, 1.08, 1.17, P.factionPanel],
    [0.69, 1.09, 1.18, P.gold],
    [0.73, 1.02, 1.12, P.gold],
    [0.73, 0.9, 1.0, P.navy],
    [0.9, 0.82, 0.88, P.pearlBright],
    [0.94, 0.84, 0.9, P.gold],
    [0.97, 0.78, 0.84, P.pearlBright],
  ]);
  glasshouse(
    body,
    [0, 0.96, -0.22],
    [0.36, 0.25],
    { ribs: 6, rows: 2, open: 0.42, width: 0.13 },
    (row) => (row ? P.solarisGlow : P.solarisSoft),
    P.gold
  );
  for (const s of sides) {
    for (const t of sides) {
      const z = t * 0.42 - 0.227;
      spar(
        body,
        [
          [0.46, s * 0.55, z, 0.19, 0.25],
          [0.78, s * 0.52, z, 0.15, 0.21],
          [1.0, s * 0.42, z - t * 0.05, 0.12, 0.16, P.gold],
          [1.24, s * 0.29, z - t * 0.2, 0.08, 0.09, P.gold],
        ],
        P.factionPanel,
        P.gold
      );
    }
    // Folded terrace wings lie along each flank.
    hull(
      body,
      s * 0.6,
      [
        [-0.95, 0.05, 0.46, 0.5, 0.56, 0.58],
        [-0.72, 0.09, 0.5, 0.6, 0.76, 0.81],
        [0.18, 0.08, 0.5, 0.58, 0.7, 0.75],
        [0.5, 0.04, 0.46, 0.5, 0.56, 0.58],
      ],
      yacht(P, P.pearlBright),
      0.56
    );
  }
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
