import type { ModelFactoryHelpers } from '../../models.js';
import { Machine, rig, sides } from './workshop.js';

function cupola(m: Machine, x: number, y: number, z: number, r: number) {
  const p = m.p;
  m.turn(x, y, z, 8, [
    [0, r, p.seam],
    [r * 0.21, r, p.seam],
    [r * 0.46, r * 0.8, p.plate],
    [r * 0.46, 0, p.iron],
  ]);
  m.addBox(x, y + r * 0.55, z + r * 0.36, r * 1.11, r * 0.4, r * 0.55, p.steel);
  m.lamps(x, y + r * 0.55, z + r * 0.637, r * 0.96, r * 0.4, p.hot, 1);
}

// Anvil: an arrowhead turret almost as wide as the tracks, and a gun to match it.
export function anvil(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'tank', 0.8);
  tracks(0.595, -0.01, 0.36, 0.47, 1.95, 4, false);
  body.hull(
    0,
    [
      [-0.95, 0.84, 0.22, 0.5],
      [-0.8, 0.84, 0.12, 0.5],
      [0.6, 0.84, 0.12, 0.52],
      [0.99, 0.8, 0.26, 0.37],
    ],
    p.steel,
    p.chalk,
    p.plate
  );
  // Sponson deck over the return run. Both ends of the belts stay in view.
  body.plan(
    0.47,
    0.14,
    [
      [-0.7, -0.88],
      [0.7, -0.88],
      [0.79, -0.72],
      [0.79, 0.28],
      [0.55, 0.52],
      [-0.55, 0.52],
      [-0.79, 0.28],
      [-0.79, -0.72],
    ],
    p.red,
    p.plate,
    0.05
  );
  body.vents(0, 0.61, -0.73, 0.62, 0.2, 4, p.lava);
  body.lamps(0, 0.32, 0.99, 0.34, 0.075, p.hot, 3);
  for (const s of sides) {
    body.profile(
      s * 0.42,
      s * 0.79,
      [
        [0.22, 0.5],
        [0.66, 0.5],
        [1.0, 0.3],
        [1.06, 0.38],
        [0.72, 0.62],
        [0.22, 0.62],
      ],
      p.red,
      p.red
    );
    body.skirt(s, 0.76, [-0.86, -0.18], [0.22, 0.52], p.red);
    body.skirt(s, 0.76, [-0.15, 0.42], [0.22, 0.52], p.red);
    body.addBox(s * 0.32, 0.27, 1.0, 0.12, 0.17, 0.12, p.gold);
    // Twin mufflers slung over the rear corners.
    body.drum(s * 0.56, 0.69, 0, 8, [
      [-1.06, 0, p.lava],
      [-1.02, 0.06, p.hot],
      [-1.06, 0.1, p.seam],
      [-0.98, 0.115, p.copper],
      [-0.66, 0.115, p.copper],
      [-0.6, 0, p.steel],
    ]);
  }
  const turret = part('turret', [0, 0.609, -0.078]);
  turret.addPrism(0, 0.015, 0, 10, 0.46, 0.46, 0.05, { ...p.seam, capBottom: false });
  turret.armour(
    0,
    [
      [-0.66, 0.5, 0.7, 0.5, 0.1, 0.18, 0.32],
      [-0.46, 0.7, 1.0, 0.72, 0.03, 0.15, 0.41],
      [-0.02, 0.84, 1.24, 0.74, 0.02, 0.13, 0.43],
      [0.34, 0.6, 0.86, 0.5, 0.03, 0.12, 0.35],
      [0.54, 0.38, 0.5, 0.36, 0.05, 0.12, 0.25],
    ],
    { belly: p.steel, side: p.red, roof: p.red, nose: p.steel }
  );
  for (const s of sides) {
    // Spaced slabs stand off the arrowhead and catch the light on their top edge.
    turret.addBeveledBox(s * 0.47, 0.19, 0.27, 0.07, 0.27, 0.56, 0.03, { ...p.chalk, rot: [0, -s * 0.72, s * 0.34] });
    turret.addBox(s * 0.4, 0.24, -0.6, 0.2, 0.2, 0.2, p.gold);
    turret.addPrism(s * 0.45, 0.33, -0.21, 6, 0.05, 0.05, 0.3, { ...p.iron, axis: 'z', rot: [-0.35, s * 0.3, 0] });
  }
  turret.addBox(0, 0.27, -0.68, 0.56, 0.16, 0.13, p.steel);
  cupola(turret, -0.17, 0.42, -0.12, 0.17);
  turret.chevron(0.17, 0.43, -0.08, 0.26, 0.24);
  turret.addBeveledBox(0, 0.15, 0.5, 0.44, 0.3, 0.26, 0.06, p.plate);
  const antenna = part('mast', [0.277, 0.342, -0.369], 'turret');
  antenna.addPrism(0, 0.16, 0, 5, 0.012, 0.03, 0.28, p.rim);
  antenna.addBox(0, 0.3, 0, 0.045, 0.08, 0.045, p.pilot);
  const barrel = part('barrel', [0, 0.141, 0.428], 'turret');
  barrel.drum(0, 0, 0, 10, [
    [0.1, 0.155, p.steel],
    [0.27, 0.145, p.iron],
    [0.29, 0.1, p.seam],
    [0.34, 0.1, p.gold],
    [0.36, 0.09, p.steel],
    [0.6, 0.088, p.plate],
    [0.62, 0.128, p.seam],
    [0.84, 0.128, p.red],
    [0.86, 0.088, p.seam],
    [1.0, 0.085, p.plate],
  ]);
  // A slab-sided brake, wide enough to read from the match camera.
  barrel.hull(
    0,
    [
      [0.96, 0.22, -0.09, 0.09],
      [1.02, 0.34, -0.125, 0.125, 0.28],
      [1.26, 0.32, -0.115, 0.115, 0.26],
    ],
    p.steel,
    p.red,
    p.plate
  );
  barrel.drum(0, 0, 0, 8, [
    [1.262, 0.09, p.black],
    [1.262, 0, p.black],
  ]);
  for (const z of [1.09, 1.18]) barrel.paint(0, 0.129, z, 0.24, 0.045, p.seam);
  return finish();
}

// Blast-Furnace Tank. A caged furnace on tracks that pours itself out of the front.
export function furnace(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'flamer', 0.76);
  tracks(0.565, -0.04, 0.33, 0.42, 1.66, 3);
  body.hull(
    0,
    [
      [-0.88, 0.8, 0.2, 0.42],
      [-0.7, 0.84, 0.11, 0.5],
      [0.44, 0.84, 0.12, 0.5],
      [0.8, 0.8, 0.22, 0.34],
    ],
    p.steel,
    p.iron
  );
  // Fuel drums across the stern, capped in yellow.
  for (const s of sides) {
    body.drum(0.27 * s, 0.7, 0, 10, [
      [-0.96, 0, p.gold],
      [-0.94, 0.15, p.gold],
      [-0.88, 0.2, p.gold],
      [-0.86, 0.21, p.seam],
      [-0.84, 0.21, p.copper],
      [-0.42, 0.21, p.copper],
      [-0.4, 0, p.seam],
    ]);
    body.addBox(s * 0.27, 0.62, -0.64, 0.46, 0.38, 0.08, p.steel);
    body.hull(
      s * 0.28,
      [
        [0.46, 0.26, 0.4, 0.52],
        [0.78, 0.26, 0.18, 0.42],
        [0.88, 0.26, 0.16, 0.3],
      ],
      p.red,
      p.gold,
      p.steel
    );
    body.lamps(s * 0.28, 0.23, 0.882, 0.2, 0.11, p.hot);
  }
  const turret = part('turret', [0, 0.481, 0.051]);
  turret.turn(0, 0, 0, 12, [
    [0, 0.42, p.steel],
    [0.12, 0.44, p.red],
    [0.15, 0.38, p.red],
    [0.15, 0, p.seam],
  ]);
  turret.turn(0, 0, 0, 12, [
    [0.36, 0.38, p.seam],
    [0.38, 0.45, p.red],
    [0.46, 0.44, p.red],
    [0.58, 0.29, p.red],
    [0.6, 0.31, p.chalk],
    [0.6, 0.2, p.chalk],
    [0.59, 0.19, p.lava],
    [0.62, 0, p.hot],
  ]);
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) * Math.PI) / 4;
    turret.addBox(Math.sin(a) * 0.4, 0.26, Math.cos(a) * 0.4, 0.09, 0.25, 0.08, { ...p.steel, rot: [0, a, 0] });
  }
  const core = part('core', [0, 0.241, 0], 'turret');
  core.addPrism(0, 0, 0, 12, 0.35, 0.35, 0.26, p.lava);
  core.turn(0, 0, 0, 8, [
    [0.18, 0.17, p.lava],
    [0.29, 0.16, p.lava],
    [0.34, 0, p.hot],
  ]);
  for (const s of sides) {
    turret.stack(s * 0.3, 0.3, -0.28, 0.5, 0.095);
    turret.addPipe(
      [
        [s * 0.34, 0.12, 0.26],
        [s * 0.4, 0.14, 0.46],
        [s * 0.3, 0.16, 0.6],
        [s * 0.12, 0.18, 0.64],
      ],
      0.052,
      6,
      { ...p.gold, cap: false }
    );
  }
  const barrel = part('barrel', [0, 0.218, 0.235], 'turret');
  barrel.armour(
    0,
    [
      [0.06, 0.26, 0.34, 0.24, -0.16, 0, 0.15],
      [0.34, 0.28, 0.38, 0.26, -0.17, 0, 0.18],
      [0.5, 0.22, 0.3, 0.2, -0.13, 0, 0.13],
    ],
    { belly: p.steel, side: p.red, roof: p.red }
  );
  barrel.stripes(0, 0.17, 0.26, 0.2, 0.11, 4);
  // Bell mouth with the pour glowing inside.
  barrel.drum(0, 0, 0, 12, [
    [0.44, 0.13, p.steel],
    [0.56, 0.14, p.lava],
    [0.58, 0.18, p.seam],
    [0.72, 0.235, p.copper],
    [0.8, 0.26, p.gold],
    [0.88, 0.26, p.gold],
    [0.88, 0.2, p.chalk],
    [0.76, 0.14, p.lava],
    [0.74, 0, p.hot],
  ]);
  return finish();
}

// Crucible Land-Ship. A cream prow under two rails that outrun the hull.
export function crucible(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'railgun', 0.88);
  tracks(0.68, -0.06, 0.34, 0.44, 2.06, 4, false);
  body.hull(
    0,
    [
      [-1.06, 0.98, 0.24, 0.46],
      [-0.86, 1.02, 0.13, 0.5],
      [0.6, 1.02, 0.13, 0.5],
      [1.02, 0.7, 0.24, 0.4],
    ],
    p.steel,
    p.iron
  );
  // Ship's deck: square stern, waist over the tracks, pointed bow.
  body.plan(
    0.46,
    0.18,
    [
      [-0.62, -1.02],
      [0.62, -1.02],
      [0.86, -0.82],
      [0.86, 0.3],
      [0.5, 0.74],
      [0.14, 1.12],
      [-0.14, 1.12],
      [-0.5, 0.74],
      [-0.86, 0.3],
      [-0.86, -0.82],
    ],
    p.chalk,
    p.chalk,
    0.07
  );
  body.plan(
    0.63,
    0.035,
    [
      [-0.14, 0.2],
      [0.14, 0.2],
      [0.14, 0.86],
      [0, 1.0],
      [-0.14, 0.86],
    ],
    p.red,
    p.red
  );
  body.vents(0, 0.64, -0.88, 0.62, 0.18, 3, p.arc);
  for (const s of sides) {
    body.skirt(s, 0.83, [-0.84, -0.3], [0.22, 0.5], p.red);
    body.skirt(s, 0.83, [-0.27, 0.27], [0.22, 0.5], p.red);
    body.addQuad(
      [s * 0.78, 0.5, 0.42],
      [s * 0.53, 0.5, 0.735],
      [s * 0.53, 0.57, 0.735],
      [s * 0.78, 0.57, 0.42],
      p.arc,
      [s, 0, 1]
    );
    body.vents(s * 0.62, 0.64, 0.02, 0.26, 0.34, 4, p.iron);
    body.stack(s * 0.62, 0.6, -0.86, 0.34, 0.1);
  }
  const turret = part('turret', [0, 0.669, -0.297]);
  turret.turn(0, 0, 0, 12, [
    [-0.04, 0.5, p.steel],
    [0.1, 0.46, p.gold],
    [0.12, 0, p.seam],
  ]);
  turret.armour(
    0,
    [
      [-0.66, 0.4, 0.56, 0.4, 0.16, 0.26, 0.44],
      [-0.46, 0.6, 0.9, 0.56, 0.1, 0.24, 0.62],
      [0.1, 0.64, 0.98, 0.56, 0.08, 0.22, 0.62],
      [0.36, 0.5, 0.7, 0.46, 0.12, 0.24, 0.52],
    ],
    { belly: p.steel, side: p.red, roof: p.red, nose: p.steel }
  );
  turret.vents(0, 0.62, -0.26, 0.4, 0.28, 4, p.arc);
  for (const s of sides) {
    // Capacitor banks flank the breech.
    turret.addBeveledBox(s * 0.5, 0.36, -0.18, 0.2, 0.34, 0.68, 0.06, p.chalk);
    turret.addBox(s * 0.61, 0.36, -0.18, 0.02, 0.1, 0.46, p.arc);
  }
  const coil = part('coil', [0, 0.364, 0.544], 'turret');
  coil.drum(0, 0, 0, 10, [
    [-0.24, 0.24, p.steel],
    [-0.1, 0.24, p.gold],
    [-0.08, 0.2, p.seam],
    [0.02, 0.2, p.arc],
    [0.04, 0.24, p.seam],
    [0.16, 0.24, p.gold],
    [0.18, 0.13, p.seam],
  ]);
  for (let i = 0; i < 3; i++) coil.addBox(0, 0, -0.03, 0.53, 0.1, 0.2, { ...p.steel, rot: [0, 0, (i * Math.PI) / 3] });
  const barrel = part('barrel', [0, 0.364, 0.681], 'turret');
  barrel.addBox(0, 0, 0.66, 0.1, 0.1, 1.42, p.arc);
  for (const s of sides) {
    barrel.hull(
      s * 0.125,
      [
        [-0.09, 0.17, -0.14, 0.14],
        [0.3, 0.17, -0.13, 0.13],
        [1.2, 0.13, -0.085, 0.085],
        [1.24, 0.13, -0.085, 0.085],
      ],
      p.iron,
      p.plate
    );
    // Forked red jaws at the muzzle.
    barrel.hull(
      s * 0.14,
      [
        [1.18, 0.18, -0.13, 0.13],
        [1.3, 0.2, -0.14, 0.14],
        [1.52, 0.12, -0.08, 0.08],
      ],
      p.red,
      p.red,
      p.chalk
    );
    for (const z of [0.22, 0.6, 0.94]) barrel.addBox(0.12 * s, 0, z, 0.2, 0.3 - z * 0.08, 0.07, p.gold);
  }
  return finish();
}

// Ironclad Juggernaut. A ram on four track blocks, driving three molten flywheels.
export function juggernaut(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'leviathan', 1.28);
  tracks(0.879, -0.576, 0.426, 0.544, 1.063, 2);
  tracks(0.879, 0.581, 0.426, 0.544, 1.097, 2);
  body.hull(
    0,
    [
      [-1.16, 1.18, 0.27, 0.52],
      [-0.94, 1.3, 0.13, 0.67],
      [0.7, 1.3, 0.13, 0.67],
      [0.84, 1.2, 0.2, 0.6],
    ],
    p.steel,
    p.iron
  );
  // One broad ram from the bridge to the ground.
  body.profile(
    -0.6,
    0.6,
    [
      [0.62, 0.18],
      [1.22, 0.1],
      [1.36, 0.2],
      [1.32, 0.34],
      [0.86, 0.74],
      [0.62, 0.74],
    ],
    [p.steel, p.steel, p.gold, p.red, p.red, p.steel],
    p.red,
    0.05
  );
  const plough = new Machine(p);
  plough.stripes(0, 0, 0, 1.06, 0.13, 9);
  plough.chevron(0, 0, -0.3, 0.5, 0.26);
  body.merge(plough, 0, 0.415, 1.234, 0.715);
  for (const s of sides) body.lamps(s * 0.4, 0.27, 1.342, 0.22, 0.09, p.hot);
  body.vents(0, 0.672, -0.8, 0.8, 0.24, 5, p.copper);
  for (const s of sides) {
    // Outboard arches over the joint between drive units.
    body.armour(
      0.911 * s,
      [
        [-0.5, 0.4, 0.44, 0.3, 0.48, 0.56, 0.66],
        [-0.32, 0.4, 0.5, 0.34, 0.32, 0.56, 0.82],
        [0.32, 0.4, 0.5, 0.34, 0.32, 0.56, 0.82],
        [0.5, 0.4, 0.44, 0.3, 0.48, 0.56, 0.66],
      ],
      { belly: p.steel, side: p.chalk, roof: p.chalk }
    );
    body.vents(0.911 * s, 0.82, -0.09, 0.25, 0.32, 4, p.copper);
    body.stripes(0.911 * s, 0.82, 0.21, 0.25, 0.13, 4);
    body.addBox(0.954 * s, 0.45, 0, 0.404, 0.117, 0.482, p.gold);
  }
  body.turn(0, 0.65, -0.066, 12, [
    [-0.011, 0.662, p.iron],
    [0.121, 0.664, p.seam],
    [0.17, 0.594, p.brass],
    [0.17, 0, p.steel],
  ]);

  body.shell(0, 0.808, -0.09, 1.427, 0.29, 1.218, p.red, 0.154, 0.086, p.plate);
  body.cab(0, 0.871, 0.451, 0.996, 0.423, 0.466);
  for (const s of sides) {
    body.stack(0.499 * s, 0.935, -0.546, 0.817, 0.14);
    body.stack(0.2 * s, 1.013, -0.609, 0.588, 0.12);
    body.shell(0.694 * s, 0.739, -0.09, 0.167, 0.674, 0.658, p.red, 0.044, 0.03, p.gold);
    body.joint(0.716 * s, 1.363, -0.091, s, 0.151, 0.151, p.running);
    body.stripes(0.588 * s, 1.098, 0.296, 0.118, 0.178, 3);
    body.strut([s * 0.664, 1.392, -0.039], [s * 0.609, 1.809, 0], 0.093, 0.079, p.iron);
    body.strut([s * 0.609, 1.809, 0], [s * 0.226, 1.811, 0], 0.127, 0.072, p.red);
    body.addBox(s * 0.607, 1.841, 0, 0.09, 0.049, 0.089, p.hot);
  }

  // Three striped flywheels share one physical axle and one moving part.
  const flywheel = part('flywheel', [0, 1.393, -0.091]);
  flywheel.addPrism(0, 0, 0, 8, 0.091, 0.091, 1.44, { ...p.iron, axis: 'x' });
  const wheel = new Machine(p);
  wheel.turn(0, 0, 0, 12, [
    [-0.097, 0.193, p.black],
    [-0.097, 0.309, p.brass],
    [-0.071, 0.333, p.iron],
    [-0.021, 0.333, p.red],
    [0.021, 0.333, p.lava],
    [0.071, 0.333, p.red],
    [0.097, 0.309, p.iron],
    [0.097, 0.193, p.brass],
    [-0.097, 0.193, p.seam],
  ]);
  for (let i = 0; i < 3; i++)
    wheel.addBox(0, 0, 0, 0.492, 0.085, 0.055, { ...p.steel, rot: [0, (i * Math.PI) / 3, 0] });
  for (let i = -1; i <= 1; i++) flywheel.merge(wheel, 0.424 * i, 0, 0, 0, 0, Math.PI / 2);
  body.hoop(0, 1.81, 0, 0.233, 0.096, 0.066, p.brass);
  const cell = part('sealedCore', [0, 2.1, 0]);
  cell.turn(0, 0, 0, 10, [
    [-0.227, 0, p.black],
    [-0.111, 0.224, p.chalk],
    [-0.04, 0.24, p.red],
    [0, 0.21, p.hot],
    [0.05, 0.24, p.seam],
    [0.128, 0.23, p.red],
    [0.211, 0.15, p.chalk],
    [0.211, 0, p.gold],
  ]);
  return finish();
}
