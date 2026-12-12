/** Orbital security personnel. A cuirass turns above the hips, carrying both arms and the helmet. */
import {
  fairing,
  lathe,
  lens,
  shell,
  side,
  sides,
  spar,
  type Forge,
  type MeshBuilder,
  type Paint,
} from './fabrication.js';

function officer(make: Forge, id: 'droid' | 'engineer' | 'rocket' | 'purge', radius: number) {
  const craft = make(id, radius),
    { P, body, part } = craft;
  const sealed = id === 'purge',
    auditor = id === 'engineer';
  body.addPrism(0, 0.411, 0, 6, 0.123, 0.087, 0.126, { ...P.navy, aspectZ: 0.76 });
  body.addBox(0, 0.43, 0.076, 0.086, 0.042, 0.031, P.gold);
  const suit = part(auditor ? 'torso' : 'turret', [0, 0.45, 0]);
  spar(
    suit,
    [
      [-0.031, 0, 0, 0.125, 0.113],
      [0.06, 0, 0, 0.153, 0.15],
      [0.158, 0, 0.016, 0.266, 0.194, P.pearl],
      [0.235, 0, 0, 0.218, 0.158, P.factionPanel],
    ],
    P.navySlate
  );
  // Dark inset between the two halves of the chest plate.
  spar(
    suit,
    [
      [0.093, 0, 0.093, 0.026, 0.018],
      [0.19, 0, 0.107, 0.104, 0.043],
      [0.216, 0, 0.077, 0.056, 0.036, P.gold],
    ],
    P.navy
  );
  suit.addBox(0, 0.17, 0.13, 0.038, 0.024, 0.016, P.solarisGlow);
  for (const s of sides) {
    const leg = part('leg' + side(s), [s * 0.064, 0.389, 0]);
    const foot = s * 0.044;
    spar(
      leg,
      [
        [-0.34, foot, -0.012, 0.065, 0.071],
        [-0.224, foot, 0.009, 0.098, 0.096, P.pearl],
        [-0.177, foot, 0.028, 0.088, 0.113, P.goldDeep],
        [-0.058, 0, 0, 0.114, 0.124, P.silverPearl],
        [0.026, 0, 0, 0.087, 0.086],
      ],
      P.navy
    );
    spar(
      leg,
      [
        [-0.26, foot, 0.046, 0.044, 0.03],
        [-0.172, foot, 0.08, 0.107, 0.058],
        [-0.137, foot, 0.064, 0.073, 0.04, P.pearlBright],
      ],
      P.factionPanel
    );
    fairing(
      leg,
      foot,
      [
        [-0.078, 0.046, -0.389, -0.31],
        [0.017, 0.062, -0.389, -0.279],
        [0.133, 0.044, -0.389, -0.342],
      ],
      P.pearl,
      P.silverPearl,
      P.navy
    );
    // Sloping pauldrons, with exposed dark elbow joints.
    spar(
      suit,
      [
        [0.012, s * 0.166, 0.054, 0.074, 0.096],
        [0.085, s * 0.177, 0.009, 0.096, 0.119],
        [0.189, s * 0.156, -0.01, 0.112, 0.142],
      ],
      P.navy
    );
    fairing(
      suit,
      s * 0.163,
      [
        [-0.096, 0.049, 0.14, 0.213],
        [-0.015, 0.082, 0.123, 0.265],
        [0.095, 0.055, 0.156, 0.218],
      ],
      P.factionPanel,
      P.pearl,
      P.gold
    );
    if (!auditor) {
      const support = s === -1 && id === 'droid';
      fairing(
        suit,
        s * 0.166,
        [
          [0.015, 0.045, -0.013, 0.091],
          [0.109, 0.058, 0.012, 0.109],
          [0.202, 0.047, 0.03, 0.12, support ? 0.156 : 0],
        ],
        P.pearl,
        P.silverPearl,
        P.navySlate
      );
      if (!sealed) suit.addBox(support ? 0.022 : s * 0.166, 0.096, 0.205, 0.082, 0.084, 0.07, P.navy);
    }
  }
  // A continuous wraparound visor, with the upper lip carried past the eyes.
  shell(suit, 0, 0.022, 0.052, [
    [0.201, 0.126, 0.131],
    [0.259, 0.177, 0.172, P.navy],
    [0.28, 0.209, 0.212, P.gold],
    [0.342, 0.228, 0.214, sealed ? P.bullionGlow : P.navyDeep],
    [0.381, 0.237, 0.228, sealed ? P.gold : P.pearl],
    [0.433, 0.147, 0.14, P.pearlBright, 0, -0.026],
  ]);
  if (!sealed) suit.addBox(0, 0.312, 0.129, 0.131, 0.024, 0.021, auditor ? P.vitrixGlow : P.solarisGlow);
  return { ...craft, suit };
}

function crest(m: MeshBuilder, P: Paint, x: number, y: number, z: number, h: number) {
  spar(
    m,
    [
      [y, x, z, 0.037, 0.133],
      [y + h * 0.56, x, z - 0.067, 0.034, 0.112],
      [y + h, x, z - 0.196, 0.018, 0.051, P.factionPanel],
    ],
    P.gold
  );
}

function enforcer(make: Forge) {
  const { P, suit, part, finish } = officer(make, 'droid', 0.36);
  crest(suit, P, 0, 0.39, -0.016, 0.13);
  suit.addBox(-0.084, 0.095, 0.203, 0.161, 0.093, 0.054, { ...P.pearl, rot: [0, -0.29, 0] });
  suit.addBox(0.119, 0.141, 0.15, 0.089, 0.111, 0.207, P.navy);
  const rifle = part('barrel', [0.103, 0.151, 0.116], 'turret');
  fairing(
    rifle,
    0,
    [
      [0, 0.047, -0.043, 0.043],
      [0.138, 0.065, -0.069, 0.069],
      [0.246, 0.041, -0.041, 0.054],
    ],
    P.pearl,
    P.factionPanel,
    P.navy,
    P.gold
  );
  lens(rifle, 0, 0, 6, [
    [0.215, 0.033],
    [0.324, 0.033, P.navy],
    [0.337, 0.043, P.gold],
    [0.384, 0.04, P.navySlate],
    [0.389, 0.025, P.solarisGlow],
  ]);
  rifle.addBox(0, 0.081, 0.109, 0.041, 0.041, 0.105, P.navy);
  rifle.addBox(0, 0.08, 0.164, 0.032, 0.031, 0.015, P.solarisGlow);
  return finish();
}

function fusilier(make: Forge) {
  const { P, suit, part, finish } = officer(make, 'rocket', 0.42);
  // The shoulder rack counterbalances a slim ranging vane.
  spar(
    suit,
    [
      [0.06, -0.148, -0.086, 0.087, 0.121],
      [0.323, -0.17, -0.089, 0.088, 0.127],
      [0.49, -0.172, -0.16, 0.036, 0.046, P.gold],
    ],
    P.factionPanel
  );
  suit.addBox(-0.172, 0.477, -0.16, 0.047, 0.044, 0.047, P.strobeWarn);
  suit.addBox(0.173, 0.18, 0.14, 0.074, 0.181, 0.096, P.gold);
  fairing(
    suit,
    0.204,
    [
      [-0.282, 0.066, 0.22, 0.346],
      [-0.15, 0.122, 0.184, 0.421],
      [0.07, 0.11, 0.199, 0.402],
      [0.176, 0.102, 0.201, 0.379],
    ],
    P.pearl,
    P.factionPanel,
    P.navy,
    P.gold
  );
  const lance = part('barrel', [0.204, 0.295, 0.114], 'turret');
  fairing(
    lance,
    0,
    [
      [-0.021, 0.087, -0.066, 0.064],
      [0.098, 0.125, -0.116, 0.119],
      [0.214, 0.114, -0.101, 0.106],
    ],
    P.pearlBright,
    P.gold,
    P.navySlate
  );
  for (const x of sides)
    for (const y of sides)
      lens(lance, x * 0.045, y * 0.045, 5, [
        [0.2, 0.041],
        [0.24, 0.041, P.navyDeep],
        [0.247, 0.028, P.goldDeep],
        [0.282, 0.008, P.bullionGlow],
      ]);
  return finish();
}

function auditor(make: Forge) {
  const { P, suit, part, finish } = officer(make, 'engineer', 0.38);
  spar(
    suit,
    [
      [0.022, 0, -0.082, 0.172, 0.117],
      [0.239, 0, -0.135, 0.249, 0.124],
      [0.305, 0, -0.126, 0.194, 0.099, P.factionGold],
    ],
    P.navySlate
  );
  const aerial = part('mast', [0, 0.25, -0.141], 'torso');
  aerial.addBox(0, 0.115, 0, 0.027, 0.269, 0.027, P.gold);
  aerial.addBox(0, 0.228, 0, 0.171, 0.049, 0.047, P.vitrixGlow);
  for (const s of sides) {
    const tool = part('tool' + side(s), [s * 0.168, 0.056, 0.034], 'torso');
    fairing(
      tool,
      0,
      [
        [-0.042, 0.049, -0.048, 0.046],
        [0.075, 0.069, -0.037, 0.074],
        [0.184, 0.053, -0.034, 0.042],
      ],
      P.factionPanel,
      P.pearl,
      P.navy,
      P.gold
    );
    if (s === 1) {
      lens(tool, 0, 0, 6, [
        [0.164, 0.039],
        [0.231, 0.044, P.gold],
        [0.27, 0.027, P.navy],
        [0.328, 0.009, P.vitrixGlow],
      ]);
    } else {
      tool.addBox(0, 0.073, 0.127, 0.147, 0.025, 0.141, { ...P.solarisSoft, rot: [0.29, 0, 0] });
      for (const d of sides)
        tool.addBox(d * 0.047, 0, 0.229, 0.03, 0.041, 0.131, { ...P.gold, rot: [0, -d * 0.17, 0] });
    }
  }
  return finish();
}

function sterilizer(make: Forge) {
  const { P, suit, part, finish } = officer(make, 'purge', 0.42);
  for (const s of sides) {
    const x = s * 0.096;
    lathe(suit, x, -0.128, 6, [
      [0.05, 0.078],
      [0.331, 0.086, P.factionPanel],
      [0.404, 0.054, P.gold],
      [0.438, 0.032, P.bullionGlow],
    ]);
    suit.addPrism(x, 0.04, -0.128, 6, 0.078, 0.05, 0.02, { ...P.navy, capTop: false, angleOffset: Math.PI / 6 });
    suit.addBox(s * 0.151, 0.105, 0.235, 0.119, 0.106, 0.083, P.goldDeep);
  }
  suit.addBox(0, 0.25, 0.118, 0.095, 0.078, 0.063, P.navy);
  const sprayer = part('barrel', [0, 0.117, 0.223], 'turret');
  fairing(
    sprayer,
    0,
    [
      [-0.056, 0.111, -0.033, 0.061],
      [0.014, 0.182, -0.079, 0.098],
      [0.119, 0.121, -0.065, 0.069],
    ],
    P.factionGold,
    P.pearl,
    P.navy
  );
  lens(sprayer, 0, 0, 7, [
    [0.091, 0.073],
    [0.164, 0.083, P.bullionGlow],
    [0.183, 0.098, P.gold],
    [0.254, 0.117, P.navy],
    [0.254, 0.091, P.gold],
    [0.233, 0.067, P.bullionGlow],
  ]);
  for (const s of sides)
    sprayer.addBox(s * 0.109, 0, 0.163, 0.032, 0.081, 0.171, { ...P.pearl, rot: [0, s * 0.15, 0] });
  return finish();
}

export function security(make: Forge) {
  return { droid: enforcer(make), rocket: fusilier(make), engineer: auditor(make), purge: sterilizer(make) };
}
