/** Orbital security personnel in powered armour. The cuirass turns above the hips and carries both arms. */
import {
  bone,
  fairing,
  lathe,
  lens,
  MeshBuilder,
  plate,
  shell,
  side,
  sides,
  skin,
  spar,
  type Craft,
  type Forge,
  type Mat,
  type Paint,
  type V,
} from './fabrication.js';

type Trooper = Craft & { suit: MeshBuilder };

/** Wide greaves over oversized boots. The left foot leads, so the figure stands braced. */
function legs({ P, part }: Craft, knee: Mat, heft: number) {
  for (const s of sides) {
    const leg = part('leg' + side(s), [s * 0.064, 0.389, 0]);
    const x = s * 0.052,
      z = s * -0.026;
    shell(leg, 0, 0, 0.03, [
      [-0.335, 0.078, 0.09, P.navy, x, z - 0.012],
      [-0.262, 0.128 * heft, 0.146 * heft, P.pearlBright, x, z],
      [-0.146, 0.104 * heft, 0.112, P.pearl, x, z * 0.7 + 0.012],
      [-0.112, 0.082, 0.094, P.navySlate, x * 0.7, z * 0.5 + 0.008],
      [-0.022, 0.13 * heft, 0.142, P.silverPearl, x * 0.3, 0],
      [0.036, 0.09, 0.1, P.navy],
    ]);
    leg.merge(
      plate(
        [
          [-0.05, 0.04],
          [0.05, 0.04],
          [0.062, -0.01],
          [0, -0.078],
          [-0.062, -0.01],
        ],
        0.04,
        0.016,
        knee,
        P.gold
      ),
      x,
      -0.13,
      z * 0.7 + 0.052,
      -0.12
    );
    fairing(
      leg,
      x,
      [
        [z - 0.1, 0.05, -0.389, -0.286],
        [z - 0.02, 0.071 * heft, -0.389, -0.246],
        [z + 0.082, 0.077 * heft, -0.389, -0.292],
        [z + 0.17, 0.054, -0.389, -0.336, 0, P.gold],
      ],
      P.pearlBright,
      P.silverPearl,
      P.navyDeep
    );
  }
}

/** A narrow waist opening into a broad chest, capped by an enamelled yoke and a lit reactor. */
function cuirass(suit: MeshBuilder, P: Paint, heft: number) {
  shell(suit, 0, 0, 0.052, [
    [-0.024, 0.14, 0.124],
    [0.058, 0.17 * heft, 0.15, P.navy],
    [0.1, 0.246 * heft, 0.198, P.silverPearl],
    [0.186, 0.344 * heft, 0.244 * heft, P.pearlBright, 0, 0.012],
    [0.25, 0.25 * heft, 0.166, P.factionPanel],
  ]);
  suit.merge(
    plate(
      [
        [-0.098, 0.058],
        [0.098, 0.058],
        [0.082, -0.018],
        [0, -0.078],
        [-0.082, -0.018],
      ],
      0.034,
      0.016,
      P.navy,
      P.gold
    ),
    0,
    0.158,
    0.112 * heft,
    -0.1
  );
  suit.addPrism(0, 0.156, 0.112 * heft + 0.04, 6, 0.026, 0.032, 0.022, {
    ...P.solarisGlow,
    axis: 'z',
    capBottom: false,
  });
}

/**
 * A flat enamelled shoulder plate in a heavy gold frame, tipped away from the neck. One broad face
 * reads from the match camera where a rounded cap would dissolve into ink.
 */
function pauldron(suit: MeshBuilder, P: Paint, s: number, size: number, mat: Mat, x = 0.224, y = 0.196) {
  const shield = plate(
    [
      [-s * 0.086, 0.13],
      [s * 0.066, 0.146],
      [s * 0.118, 0.062],
      [s * 0.118, -0.062],
      [s * 0.066, -0.138],
      [-s * 0.086, -0.12],
    ],
    0.094,
    0.03,
    mat,
    P.gold
  );
  const tilted = new MeshBuilder();
  tilted.merge(shield, { rot: [-Math.PI / 2, 0, 0], scale: [size, size, size] });
  suit.merge(tilted, { pos: [s * x, y, 0], rot: [0, 0, -s * 0.38] });
}

/**
 * One broad dorsal plate, sloping back from the shoulders. The strategy camera looks down on a trooper's
 * back, so this is the face that carries the team colour across a battlefield.
 */
function mantle(suit: MeshBuilder, face: Mat, trim: Mat, size: number, y: number, z: number) {
  const slab = plate(
    [
      [-0.2, -0.13],
      [0.2, -0.13],
      [0.228, 0.01],
      [0.128, 0.176],
      [-0.128, 0.176],
      [-0.228, 0.01],
    ],
    0.076,
    0.018,
    face,
    trim
  );
  suit.merge(slab, 0, y, z, -Math.PI / 2 - 0.68, 0, 0, size, size, 1);
}

/** Upper arm, heavy gauntlet and fist. The gauntlet widens towards the wrist. */
function arm(suit: MeshBuilder, P: Paint, s: number, elbow: V, hand: V, cuff: Mat) {
  bone(
    suit,
    [
      [s * 0.182, 0.162, 0, 0.044],
      [...elbow, 0.038],
    ],
    6,
    P.silverPearl
  );
  const at = (t: number): V => [
    elbow[0] + (hand[0] - elbow[0]) * t,
    elbow[1] + (hand[1] - elbow[1]) * t,
    elbow[2] + (hand[2] - elbow[2]) * t,
  ];
  bone(
    suit,
    [
      [...at(-0.16), 0.036],
      [...at(0.1), 0.054],
      [...at(0.72), 0.062, P.pearlBright],
      [...at(0.84), 0.05, cuff],
    ],
    6,
    P.silverPearl
  );
  suit.addBox(...hand, 0.066, 0.068, 0.066, P.navy);
}

/** A helmet drawn like a sports canopy. The brow breaks into one raked visor that faces the camera. */
function helmet(suit: MeshBuilder, P: Paint, visor: Mat, dome: Mat, cheek: Mat = P.pearl) {
  const rows: [z: number, w: number, low: number, mid: number, top: number, crown: number][] = [
    [-0.142, 0.076, 0.262, 0.318, 0.372, 0.05],
    [-0.084, 0.124, 0.236, 0.332, 0.452, 0.078],
    [0.026, 0.132, 0.236, 0.334, 0.468, 0.084],
    [0.042, 0.133, 0.236, 0.328, 0.456, 0.084],
    [0.152, 0.088, 0.24, 0.28, 0.33, 0.062],
  ];
  const loops = rows.map(([z, w, low, mid, top, crown]): V[] => [
    [-w * 0.7, low, z],
    [w * 0.7, low, z],
    [w, mid, z],
    [crown, top, z],
    [-crown, top, z],
    [-w, mid, z],
  ]);
  skin(suit, loops, (band, i) => {
    if (i < 0) return band ? P.navy : cheek;
    if (i === 0) return P.navyDeep;
    if (i === 1 || i === 5) return cheek;
    return band === 3 ? visor : band === 2 ? P.gold : dome;
  });
}

function trooper(make: Forge, id: 'droid' | 'rocket' | 'engineer' | 'purge', radius: number, heft = 1): Trooper {
  const craft = make(id, radius, 1.12),
    { P, body, part } = craft;
  shell(body, 0, 0, 0.034, [
    [0.33, 0.1, 0.1],
    [0.392, 0.2 * heft, 0.156, P.navy],
    [0.424, 0.196 * heft, 0.158, P.gold],
    [0.448, 0.15, 0.13, P.navySlate],
  ]);
  legs(craft, id === 'purge' ? P.goldDeep : P.factionPanel, heft);
  const suit = part(id === 'engineer' ? 'torso' : 'turret', [0, 0.45, 0]);
  cuirass(suit, P, heft);
  return { ...craft, suit };
}

/** Guards wear a swept crest and a heavy cloak, and carry a rifle as long as their torso. */
function enforcer(make: Forge) {
  const { P, suit, part, finish } = trooper(make, 'droid', 0.36);
  helmet(suit, P, P.solarisGlow, P.pearlBright);
  spar(
    suit,
    [
      [0.44, 0, -0.03, 0.05, 0.2],
      [0.478, 0, -0.05, 0.046, 0.21, P.gold],
      [0.6, 0, -0.176, 0.026, 0.11, P.factionPanel],
    ],
    P.gold
  );
  for (const s of sides) pauldron(suit, P, s, 1.14, P.pearlBright, 0.238);
  mantle(suit, P.factionPanel, P.gold, 0.98, 0.212, -0.142);
  arm(suit, P, 1, [0.232, 0.044, -0.012], [0.128, 0.094, 0.142], P.gold);
  arm(suit, P, -1, [-0.23, 0.05, 0.062], [0.016, 0.106, 0.3], P.gold);
  spar(
    suit,
    [
      [-0.246, 0, -0.246, 0.35, 0.026],
      [-0.206, 0, -0.232, 0.336, 0.03, P.gold],
      [0.07, 0, -0.172, 0.252, 0.034],
      [0.18, 0, -0.152, 0.216, 0.04],
    ],
    P.navy
  );
  const rifle = part('barrel', [0.103, 0.151, 0.116], 'turret');
  fairing(
    rifle,
    0,
    [
      [-0.19, 0.034, -0.074, 0.02],
      [-0.03, 0.054, -0.068, 0.058],
      [0.2, 0.052, -0.052, 0.062],
      [0.26, 0.034, -0.032, 0.04],
    ],
    P.pearlBright,
    P.factionPanel,
    P.navy
  );
  lens(rifle, 0, 0.004, 8, [
    [0.24, 0.034],
    [0.39, 0.03, P.navy],
    [0.396, 0.052, P.gold],
    [0.452, 0.05, P.goldDeep],
    [0.458, 0.032, P.solarisGlow],
  ]);
  rifle.addBox(0, 0.086, 0.06, 0.036, 0.046, 0.15, P.navy);
  rifle.addBox(0, 0.088, 0.138, 0.03, 0.032, 0.012, P.solarisGlow);
  rifle.addBox(0, -0.096, 0.094, 0.036, 0.096, 0.064, { ...P.gold, rot: [-0.24, 0, 0] });
  return finish();
}

/** Missile troops balance a four-cell launcher that is bigger than their own chest. */
function fusilier(make: Forge) {
  const { P, suit, part, finish } = trooper(make, 'rocket', 0.42, 1.06);
  helmet(suit, P, P.solarisGlow, P.pearl);
  pauldron(suit, P, -1, 1.12, P.factionPanel, 0.232);
  arm(suit, P, 1, [0.262, 0.05, 0.03], [0.2, 0.152, 0.182], P.gold);
  arm(suit, P, -1, [-0.24, 0.05, 0.05], [-0.036, 0.13, 0.262], P.gold);
  suit.addBox(0.2, 0.182, 0.05, 0.09, 0.08, 0.15, P.navy);
  // Two reloads ride upright on the back, away from the launcher.
  for (const x of [-0.17, -0.056])
    lathe(suit, x, -0.158, 6, [
      [-0.02, 0.036],
      [0.02, 0.052, P.navy],
      [0.25, 0.052, P.pearl],
      [0.27, 0.044, P.gold],
      [0.346, 0.006, P.bullionGlow],
    ]);
  suit.addBox(-0.114, 0.13, -0.13, 0.25, 0.05, 0.12, P.gold);
  fairing(
    suit,
    0.21,
    [
      [-0.36, 0.088, 0.234, 0.38],
      [-0.316, 0.122, 0.208, 0.426],
      [-0.252, 0.122, 0.204, 0.43, 0, P.gold],
      [0.128, 0.122, 0.204, 0.43, 0, P.factionPanel],
    ],
    P.navy,
    P.pearl,
    P.navySlate
  );
  const lance = part('barrel', [0.204, 0.295, 0.114], 'turret');
  fairing(
    lance,
    0.006,
    [
      [-0.03, 0.1, -0.078, 0.122],
      [0.022, 0.136, -0.108, 0.152, 0, P.gold],
      [0.226, 0.136, -0.108, 0.152],
      [0.252, 0.12, -0.092, 0.136, 0, P.gold],
    ],
    P.pearlBright,
    P.gold,
    P.navy
  );
  for (const x of sides)
    for (const y of sides)
      lens(lance, 0.006 + x * 0.05, 0.022 + y * 0.052, 6, [
        [0.25, 0.042],
        [0.262, 0.042, P.navyDeep],
        [0.268, 0.032, P.navyDeep],
        [0.32, 0.006, P.bullionGlow],
      ]);
  lance.addBox(-0.146, 0.08, 0.1, 0.034, 0.07, 0.12, P.navy);
  lance.addBox(-0.146, 0.08, 0.164, 0.026, 0.05, 0.012, P.solarisGlow);
  return finish();
}

/** Engineers see out of a full glass bowl. One arm ends in a drill, the other in a clamp. */
function auditor(make: Forge) {
  const { P, suit, part, finish } = trooper(make, 'engineer', 0.38);
  lathe(suit, 0, 0.012, 10, [
    [0.226, 0.092],
    [0.262, 0.128, P.navy],
    [0.29, 0.134, P.gold],
    [0.356, 0.13, P.solarisGlow],
    [0.426, 0.092, P.solarisSoft],
    [0.452, 0.034, P.solarisGlow],
  ]);
  for (const s of sides) pauldron(suit, P, s, 0.84, P.pearlBright, 0.204, 0.186);
  shell(suit, 0, -0.166, 0.04, [
    [-0.03, 0.2, 0.09],
    [0.03, 0.286, 0.152, P.navy],
    [0.2, 0.27, 0.146, P.pearlBright],
  ]);
  mantle(suit, P.factionPanel, P.gold, 0.94, 0.206, -0.176);
  const aerial = part('mast', [0, 0.25, -0.141], 'torso');
  bone(
    aerial,
    [
      [0, 0.02, 0, 0.026],
      [0, 0.216, -0.02, 0.018],
    ],
    5,
    P.gold
  );
  lathe(aerial, 0, -0.02, 8, [
    [0.2, 0.026],
    [0.23, 0.104, P.pearl],
    [0.248, 0.108, P.gold],
    [0.252, 0.052, P.vitrixGlow],
  ]);
  for (const s of sides) {
    const tool = part('tool' + side(s), [s * 0.168, 0.056, 0.034], 'torso');
    bone(
      tool,
      [
        [s * 0.012, 0.11, -0.03, 0.038],
        [s * 0.044, -0.004, -0.03, 0.044, P.navySlate],
        [s * 0.03, 0.002, 0.09, 0.066, P.pearlBright],
        [s * 0.024, 0.004, 0.126, 0.056, P.gold],
      ],
      6,
      P.navySlate
    );
    if (s === 1) {
      lens(tool, 0.024, 0.004, 8, [
        [0.12, 0.05],
        [0.152, 0.066, P.navy],
        [0.18, 0.07, P.gold],
        [0.252, 0.044, P.goldDeep],
        [0.26, 0.052, P.gold],
        [0.36, 0.006, P.vitrixGlow],
      ]);
    } else {
      tool.addBox(-0.026, 0.004, 0.152, 0.13, 0.06, 0.06, P.navy);
      for (const d of sides)
        bone(
          tool,
          [
            [-0.026 + d * 0.052, 0.004, 0.16, 0.026],
            [-0.026 + d * 0.082, 0.004, 0.222, 0.026],
            [-0.026 + d * 0.022, 0.004, 0.3, 0.01],
          ],
          4,
          P.gold
        );
    }
  }
  return finish();
}

/** Sterilizers are the widest silhouettes on foot: twin tanks behind, a brass bell in front. */
function sterilizer(make: Forge) {
  const { P, suit, part, finish } = trooper(make, 'purge', 0.42, 1.16);
  // A sloping cowl and one amber slit replace the officer's open helmet.
  const slit = { ...P.bullionGlow, emissive: 0.9 };
  helmet(suit, P, slit, P.gold, P.goldDeep);
  for (const s of sides) {
    pauldron(suit, P, s, 1.14, P.pearlBright, 0.262, 0.186);
    arm(suit, P, s, [s * 0.266, 0.036, 0.03], [s * 0.13, 0.094, 0.216], P.goldDeep);
    const x = s * 0.112;
    lathe(suit, x, -0.2, 8, [
      [-0.06, 0.05],
      [-0.01, 0.1, P.navy],
      [0.02, 0.102, P.gold],
      [0.2, 0.102, P.pearlBright],
      [0.23, 0.06, P.bullionGlow],
    ]);
  }
  mantle(suit, P.factionPanel, P.gold, 1.1, 0.23, -0.17);
  bone(
    suit,
    [
      [0.21, 0.06, -0.2, 0.024],
      [0.286, -0.01, -0.03, 0.024],
      [0.196, 0.07, 0.196, 0.024],
    ],
    5,
    P.goldDeep
  );
  const sprayer = part('barrel', [0, 0.117, 0.223], 'turret');
  fairing(
    sprayer,
    0,
    [
      [-0.07, 0.09, -0.05, 0.05],
      [0.0, 0.144, -0.076, 0.084],
      [0.112, 0.112, -0.068, 0.072],
    ],
    P.factionPanel,
    P.pearl,
    P.navy
  );
  lens(sprayer, 0, 0, 10, [
    [0.09, 0.066],
    [0.146, 0.072, P.bullionGlow],
    [0.158, 0.09, P.navy],
    [0.236, 0.132, P.gold],
    [0.262, 0.138, P.goldDeep],
    [0.262, 0.112, P.gold],
    [0.19, 0.06, P.bullionGlow],
  ]);
  return finish();
}

export function security(make: Forge) {
  return { droid: enforcer(make), rocket: fusilier(make), engineer: auditor(make), purge: sterilizer(make) };
}
