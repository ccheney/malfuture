/** Ironbloom recon truck. Model axes are +Z forward and +Y up.
 * The cab ridge, wheelbase, overhangs and shoulder are laid out in one side
 * elevation. Width narrows continuously from the beltline to the panoramic roof.
 * Dimensions: Tesla Cybertruck Owner's Manual, Dimensions, Weights and Cargo Capacity. */
import type { MeshBuilder } from '../../engine/meshBuilder.js';
import type { MaterialDef, ModelFactoryHelpers, Vec3Tuple as V } from '../models.js';
import { hexToRgb } from '../palette.js';

const halfLength = 1.24;
const scale = (2 * halfLength) / 5682.9;
const noseAxle = halfLength - 878.3 * scale;
const tailAxle = -halfLength + 1169.6 * scale;
const tire = 0.219;
const lift = 0.128;
// A single plane from the roof peak through the base of the windshield to the light bar.
const frontSlope = (z: number) => 0.79 - (z - 0.13) * 0.3025;
const shoulder = (z: number) => 0.535 - z * 0.045;
const up: V = [0, 1, 0];
const back: V = [0, 0, -1];
const sides = [-1, 1] as const;
function finish(rgb: string, emissive = 0, mask = 0): MaterialDef {
  return { color: hexToRgb(rgb), specHatch: 0.12, emissive, factionMask: mask };
}
const silver = finish('#939ba1', 0, -1);
const polished = finish('#abb5b9', 0, -1);
const bonnet = finish('#7c868f', 0, -1);
const brushed = finish('#828b91', 0, -1);
const glass = finish('#213343', 0, -2);
const canopy = finish('#385264', 0, -2);
const rubber = finish('#232830');
const onyx = finish('#111821');
const flare = finish('#414954');
const rim = finish('#808d97');
const led = finish('#c1f1ff', 1.48);
const tail = finish('#ff2519', 1.35);
const brake = finish('#ff1323', 1.64);
const ion = finish('#59edff', 1.35);
const emitter = finish('#2d798f', 0.54);

function aeroWheel(mesh: MeshBuilder, s: number) {
  const out: V = [s, 0, 0];
  // Sixteen tyre facets with two different chamfers and a seven-spoke aero cover.
  const ring = (x: number, r: number, a: number): V => [s * x, r * Math.cos(a), r * Math.sin(a)];
  const bead = [
    [0.311, 0.164],
    [0.327, tire],
    [0.413, tire],
    [0.442, 0.179],
    [0.446, 0.133],
  ] as const;
  const n = 16;
  for (let i = 0; i < n; i++) {
    const a = (i * 2 * Math.PI) / n,
      b = ((i + 1) * 2 * Math.PI) / n;
    for (let k = 1; k < bead.length; k++) {
      const [x0, r0] = bead[k - 1],
        [x1, r1] = bead[k];
      mesh.addQuad(
        ring(x0, r0, a),
        ring(x0, r0, b),
        ring(x1, r1, b),
        ring(x1, r1, a),
        k === 4 ? onyx : k === 2 && i % 2 ? flare : rubber,
        [s * (r0 - r1), Math.cos(a) * (x1 - x0), Math.sin(a) * (x1 - x0)]
      );
    }
    mesh.addTriangle([s * 0.312, 0, 0], ring(0.311, 0.164, a), ring(0.311, 0.164, b), null, null, null, onyx, [
      -s,
      0,
      0,
    ]);
    mesh.addTriangle([s * 0.435, 0, 0], ring(0.446, 0.133, a), ring(0.446, 0.133, b), null, null, null, onyx, out);
    mesh.addQuad(
      ring(0.421, 0.21, a - 0.045),
      ring(0.421, 0.21, a + 0.05),
      ring(0.445, 0.181, a + 0.08),
      ring(0.445, 0.181, a - 0.03),
      flare,
      out
    );
  }
  for (let i = 0; i < 7; i++) {
    const a = (i * Math.PI * 2) / 7;
    mesh.addQuad(
      ring(0.459, 0.054, a - 0.39),
      ring(0.459, 0.054, a + 0.39),
      ring(0.45, 0.133, a + 0.28),
      ring(0.45, 0.133, a - 0.28),
      rim,
      out
    );
    mesh.addQuad(
      ring(0.459, 0.054, a - 0.39),
      ring(0.45, 0.133, a - 0.28),
      ring(0.449, 0.133, a - 0.33),
      ring(0.453, 0.054, a - 0.46),
      brushed,
      out
    );
    mesh.addTriangle(
      [s * 0.448, 0, 0],
      ring(0.459, 0.059, a - 0.45),
      ring(0.459, 0.059, a + 0.45),
      null,
      null,
      null,
      rubber,
      out
    );
  }
}

function flank(body: MeshBuilder, s: number) {
  const normal: V = [s, 0, 0];
  // The rocker, the continuous door plane and both polygonal wheel openings
  // share the same boundary. There is no body panel through either tire.
  const outline = (z: number) =>
    [
      [z - 0.259, 0.143],
      [z - 0.13, 0.44],
      [z + 0.13, 0.44],
      [z + 0.259, 0.143],
    ] as const;
  const lower = [[-1.217, 0.24], ...outline(tailAxle), [0.025, 0.143], ...outline(noseAxle), [1.144, 0.242]] as const;
  const steel = (z: number, y: number): V => [s * (0.389 + y * 0.073), y, z];
  for (let i = 1; i < lower.length; i++) {
    const [z, y] = lower[i - 1],
      [z1, y1] = lower[i];
    body.addQuad(steel(z, y), steel(z1, y1), steel(z1, shoulder(z1)), steel(z, shoulder(z)), silver, normal);
    if (z1 > 0.72) continue;
    body.addQuad(
      steel(z, shoulder(z)),
      steel(z1, shoulder(z1)),
      [s * 0.389, shoulder(z1) + 0.013, z1],
      [s * 0.389, shoulder(z) + 0.013, z],
      polished,
      [s, 0.7, 0]
    );
  }
  for (const z of [tailAxle, noseAxle]) {
    const arch = outline(z);
    const inner = [
      [z - 0.214, 0.137],
      [z - 0.109, 0.39],
      [z + 0.109, 0.39],
      [z + 0.214, 0.137],
    ] as const;
    for (let i = 1; i < arch.length; i++) {
      const [a, b] = arch[i - 1],
        [c, d] = arch[i],
        [e, f] = inner[i - 1],
        [g, h] = inner[i];
      const e1: V = [s * 0.45, b, a],
        e2: V = [s * 0.45, d, c],
        i1: V = [s * 0.45, f, e],
        i2: V = [s * 0.45, h, g];
      body.addQuad(e1, e2, i2, i1, flare, normal);
      const sign = i - 2;
      body.addQuad(e1, e2, steel(c, d), steel(a, b), rim, [0, 1, sign]);
      body.addQuad(i1, i2, [s * 0.29, h, g], [s * 0.29, f, e], onyx, [0, -1, -sign]);
    }
  }
  body.addBox(s * 0.397, 0.136, 0.064, 0.053, 0.069, 1.105, rubber);
  body.addBox(s * 0.402, 0.227, -1.101, 0.045, 0.082, 0.232, flare);
  const seam = (z: number, y: number): V => [s * (0.395 + y * 0.073), y, z];
  for (const z of [-0.476, 0.024, 0.601]) {
    const bottom = shoulder(z),
      end = z > 0.3 ? 0.21 : 0.15;
    body.addQuad(
      seam(z - 0.004, end),
      seam(z + 0.004, end),
      seam(z + 0.004, bottom),
      seam(z - 0.004, bottom),
      onyx,
      normal
    );
  }

  // Side glazing. The two panes meet behind a black B pillar.
  const window = (z: number, y: number): V => [s * (0.392 - (y - 0.54) * 0.36), y, z];
  const a = window(-0.48, 0.57),
    b = window(-0.456, 0.697),
    c = window(0.13, 0.779),
    d = window(0.724, 0.531);
  body.addQuad(a, b, c, d, glass, normal);
  body.addQuad(a, d, steel(0.724, shoulder(0.724)), steel(-0.48, shoulder(-0.48)), polished, [s, 1, 0]);
  body.addQuad(window(0.013, 0.55), window(0.01, 0.761), window(0.053, 0.768), window(0.055, 0.55), onyx, normal);
  body.addQuad(c, d, [s * 0.392, frontSlope(0.788), 0.788], [s * 0.311, 0.79, 0.13], polished, normal);
  body.addQuad(b, c, [s * 0.311, 0.79, 0.13], [s * 0.322, 0.711, -0.482], brushed, normal);
  body.addQuad(
    steel(-1.217, shoulder(-1.217)),
    [s * 0.39, 0.603, -1.217],
    [s * 0.322, 0.711, -0.482],
    a,
    silver,
    normal
  );
  body.addTriangle(a, steel(-0.48, shoulder(-0.48)), steel(-1.217, shoulder(-1.217)), null, null, null, silver, normal);
  body.addQuad(
    [s * 0.322, 0.711, -0.482],
    [s * 0.39, 0.603, -1.217],
    [s * 0.338, 0.603, -1.217],
    [s * 0.291, 0.711, -0.482],
    polished,
    up
  );
  body.addQuad(
    [s * 0.291, 0.711, -0.482],
    [s * 0.338, 0.603, -1.217],
    [s * 0.338, 0.309, -1.217],
    [s * 0.291, 0.309, -0.482],
    onyx,
    [-s, 0, 0]
  );
  body.addTriangle(
    steel(0.597, shoulder(0.597)),
    steel(0.724, shoulder(0.724)),
    [s * 0.389, shoulder(0.597) + 0.013, 0.597],
    null,
    null,
    null,
    polished,
    [s, 1, 0]
  );
  // The cut corner folds into the front fender, with a separate bonnet seam.
  const corner: V = [s * 0.424, frontSlope(1.144), 1.144];
  const cowl: V = [s * 0.392, frontSlope(0.788), 0.788];
  body.addQuad(cowl, corner, steel(1.144, shoulder(1.144)), steel(0.724, shoulder(0.724)), brushed, [s, 1, 0]);
  body.addTriangle(d, cowl, steel(0.724, shoulder(0.724)), null, null, null, brushed, normal);
  body.addQuad(corner, [s * 0.408, 0.246, 1.144], steel(1.144, 0.242), steel(1.144, shoulder(1.144)), silver, normal);
}

// Use a broad center and two break lines across the nose. All four layers
// follow that same crease so the lamp wraps across the clipped corners.
function frunk(body: MeshBuilder) {
  const profile: V[] = [
    [-0.424, frontSlope(1.144), 1.144],
    [-0.292, frontSlope(1.235), 1.235],
    [0.292, frontSlope(1.235), 1.235],
    [0.424, frontSlope(1.144), 1.144],
  ];
  const left: V = [-0.392, frontSlope(0.788), 0.788],
    right: V = [0.392, frontSlope(0.788), 0.788];
  body.addQuad(left, right, profile[2], profile[1], bonnet, up);
  body.addTriangle(left, profile[0], profile[1], null, null, null, brushed, up);
  body.addTriangle(right, profile[2], profile[3], null, null, null, brushed, up);
  for (let i = 1; i < profile.length; i++) {
    const [x, y, z] = profile[i - 1],
      [a, b, c] = profile[i];
    const normal: V = [(i - 2) * 0.78, 0, 1];
    const strip = (top: number, bottom: number, paint: MaterialDef) => {
      body.addQuad([x, y - top, z], [a, b - top, c], [a, b - bottom, c], [x, y - bottom, z], paint, normal);
    };
    strip(0, 0.009, polished);
    strip(0.009, 0.038, onyx);
    body.addQuad(
      [x, y - 0.013, z + 0.003],
      [a, b - 0.013, c + 0.003],
      [a, b - 0.033, c + 0.003],
      [x, y - 0.033, z + 0.003],
      led,
      normal
    );
    strip(0.038, 0.053, rim);
    body.addQuad(
      [x, y - 0.053, z],
      [a, b - 0.053, c],
      [a * 0.965, 0.259, c - 0.009],
      [x * 0.965, 0.259, z - 0.009],
      i === 2 ? brushed : silver,
      normal
    );
    body.addQuad(
      [x * 0.965, 0.259, z - 0.009],
      [a * 0.965, 0.259, c - 0.009],
      [a, 0.143, c + 0.003],
      [x, 0.143, z + 0.003],
      flare,
      normal
    );
    body.addQuad(
      [x, 0.143, z + 0.003],
      [a, 0.143, c + 0.003],
      [a * 0.9, 0.099, c - 0.065],
      [x * 0.9, 0.099, z - 0.065],
      rubber,
      normal
    );
  }
  for (const s of sides) {
    body.addBox(s * 0.34, 0.239, 1.201, 0.121, 0.015, 0.018, { ...polished, rot: [0, s * 0.57, 0] });
  }
  body.addBox(0, 0.187, 1.221, 0.522, 0.083, 0.05, onyx);
  for (let j = 0; j < 3; j++) body.addBox(0, 0.158 + 0.028 * j, 1.247, 0.515, 0.006, 0.008, flare);
}

function suspension(body: MeshBuilder, z: number, team: MaterialDef) {
  // Drop knuckles and exposed coilovers connect the lifted frame to the axles.
  const y = tire - lift;
  body.addPrism(0, y, z, 8, 0.034, 0.034, 0.761, { ...rubber, axis: 'x' });
  for (const s of sides) {
    body.addPipe(
      [
        [s * 0.12, 0.179, z - 0.092],
        [s * 0.328, y, z],
        [s * 0.12, 0.179, z + 0.092],
      ],
      0.025,
      5,
      rim
    );
    body.addPrism(s * 0.294, y + 0.121, z, 6, 0.021, 0.021, 0.239, polished);
    for (let i = 0; i < 3; i++)
      body.addPrism(s * 0.294, y + 0.085 + 0.042 * i, z, 6, 0.037, 0.037, 0.021, i === 1 ? team : rim);
  }
}

export function buildCybertruck(ctx: ModelFactoryHelpers) {
  const { MeshBuilder, makePart, makeModel, M } = ctx;
  const body = new MeshBuilder();
  body.addBox(0, 0.196, 0, 0.625, 0.164, 2.14, onyx);
  body.addBox(0, 0.296, 0.078, 0.777, 0.259, 1.067, brushed);
  body.addBox(0, 0.434, 0.024, 0.648, 0.09, 2.15, rubber);
  for (const s of sides) flank(body, s);
  suspension(body, noseAxle, M.faction1);
  suspension(body, tailAxle, M.faction1);

  // Folded hood and continuous visor, with the very long single wiper parked
  // along the driver's side. The rear glass stops at the front of the vault.
  const panel = (z: number, y: number, w: number, z2: number, y2: number, w2: number, mat: MaterialDef) =>
    body.addQuad([-w, y, z], [w, y, z], [w2, y2, z2], [-w2, y2, z2], mat, up);
  panel(-0.482, 0.711, 0.322, 0.13, 0.79, 0.311, onyx);
  panel(-0.437, 0.721, 0.293, 0.108, 0.79, 0.289, canopy);
  panel(0.13, frontSlope(0.13), 0.311, 0.788, frontSlope(0.788), 0.392, glass);
  panel(0.15, frontSlope(0.15) + 0.004, 0.291, 0.774, frontSlope(0.774) + 0.004, 0.369, canopy);
  body.addPipe(
    [
      [-0.35, frontSlope(0.744) + 0.013, 0.744],
      [-0.3, frontSlope(0.191) + 0.013, 0.191],
    ],
    0.009,
    4,
    onyx
  );
  frunk(body);

  // Tailgate and the retracting slatted bed.
  body.addBox(0, 0.423, -1.167, 0.83, 0.33, 0.101, silver);
  body.addQuad(
    [-0.414, 0.597, -1.221],
    [0.414, 0.597, -1.221],
    [0.414, 0.33, -1.221],
    [-0.414, 0.33, -1.221],
    brushed,
    back
  );
  const tailBar = new MeshBuilder(),
    stopLamps = new MeshBuilder();
  body.addBox(0, 0.566, -1.225, 0.829, 0.043, 0.012, onyx);
  tailBar.addBox(0, 0, 0, 0.814, 0.024, 0.006, tail);
  // The twin brighter tips travel together with the expanding center strip.
  for (const s of sides) {
    tailBar.addBox(s * 0.387, 0, -0.004, 0.033, 0.027, 0.004, brake);
    body.addBox(s * 0.323, 0.216, -1.24, 0.165, 0.049, 0.012, rubber);
    stopLamps.addBox(s * 0.324, 0, 0, 0.143, 0.031, 0.006, brake);
    stopLamps.addBox(s * 0.387, 0.015, 0, 0.018, 0.026, 0.006, tail);
  }
  body.addBeveledBox(0, 0.21, -1.145, 0.866, 0.157, 0.186, 0.022, onyx);
  body.addBox(0, 0.269, -1.232, 0.251, 0.065, 0.018, rim);
  const tonneau = new MeshBuilder();
  tonneau.addQuad([-0.31, 0, 0], [0.31, 0, 0], [0.342, -0.104, -0.728], [-0.342, -0.104, -0.728], flare, up);
  for (let i = 1; i < 11; i++)
    tonneau.addBox(0, -0.0095 * i + 0.002, -0.066 * i, 0.601 + 0.006 * i, 0.009, 0.01, rubber);
  const wheels = [new MeshBuilder(), new MeshBuilder()];
  for (const axle of wheels) for (const s of sides) aeroWheel(axle, s);

  // The Ironbloom turret rises out of the bed in a folded posture. A swept
  // steel shell protects the two light channels while they extend.
  const turret = new MeshBuilder(),
    barrel = new MeshBuilder();
  turret.addPrism(0, -0.091, 0, 10, 0.129, 0.156, 0.2, rubber);
  turret.addPrism(0, -0.055, 0, 10, 0.154, 0.15, 0.022, ion);
  turret.addPrism(0, -0.021, 0, 8, 0.185, 0.2, 0.053, brushed);
  turret.addBeveledBox(0, 0.033, -0.037, 0.305, 0.129, 0.272, 0.028, onyx);
  turret.addPrism(0, 0.1, -0.072, 6, 0.094, 0.139, 0.061, { ...silver, aspectZ: 1.21 });
  turret.addBox(0, 0.117, -0.067, 0.086, 0.035, 0.194, flare);
  turret.addBox(0, 0.139, -0.081, 0.031, 0.011, 0.118, ion);
  for (const s of sides) {
    const x = s * 0.118;
    turret.addPrism(s * 0.173, 0.046, -0.045, 8, 0.088, 0.104, 0.113, { ...flare, axis: 'x' });
    turret.addPrism(s * 0.232, 0.046, -0.045, 8, 0.066, 0.081, 0.021, { ...M.faction1, axis: 'x' });
    turret.addPrism(s * 0.247, 0.046, -0.045, 6, 0.035, 0.04, 0.013, { ...ion, axis: 'x' });
    turret.addBox(s * 0.134, 0.075, -0.108, 0.088, 0.098, 0.26, { ...brushed, rot: [-0.17, -s * 0.17, 0] });
    for (let j = 0; j < 3; j++)
      turret.addBox(s * 0.137, 0.132 - j * 0.009, -0.185 + j * 0.05, 0.069, 0.012, 0.018, onyx);
    barrel.addPrism(x, 0, 0.18, 6, 0.04, 0.066, 0.41, { ...rubber, axis: 'z' });
    barrel.addBox(x, 0.042, 0.196, 0.017, 0.009, 0.28, ion);
    barrel.addBox(x + s * 0.045, 0, 0.17, 0.015, 0.027, 0.269, emitter);
    barrel.addPrism(x, 0, 0.028, 8, 0.073, 0.084, 0.123, { ...brushed, axis: 'z' });
    barrel.addPrism(x, 0, 0.309, 6, 0.055, 0.072, 0.114, { ...flare, axis: 'z' });
    barrel.addPrism(x, 0, 0.38, 6, 0.059, 0.054, 0.035, { ...polished, axis: 'z' });
    barrel.addPrism(x, 0, 0.401, 6, 0.035, 0.041, 0.013, { ...ion, axis: 'z' });
  }
  return makeModel(
    'scout',
    {
      body: makePart(body, [0, lift, 0]),
      axle0: { ...makePart(wheels[0], [0, tire, noseAxle]), wheelRadius: tire },
      axle1: { ...makePart(wheels[1], [0, tire, tailAxle]), wheelRadius: tire },
      tailBar: makePart(tailBar, [0, 0.566 + lift, -1.242]),
      stopLamps: makePart(stopLamps, [0, 0.216 + lift, -1.257]),
      tonneau: makePart(tonneau, [0, 0.71 + lift, -0.478]),
      turret: { ...makePart(turret, [0, 0.85 + lift, -0.815]), retract: 0.425 },
      barrel: makePart(barrel, [0, 0.039, 0.054], 'turret'),
    },
    { radius: 0.65, faction: 'ironbloom', independentSuspension: true }
  );
}
