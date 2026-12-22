import { C, type Context, type V, creature, hand, hide, joint, sides } from './anatomy.js';

const ore = { ...C.alloy, emissive: 0.09 };
const quartz = { ...C.glint, emissive: 0.36 };
const glint = { ...C.gleam, emissive: 0.56 };

// A bowl sunk between the plates. The inner skin goes all the way down to
// the cargo pivot, leaving a real opening when the stomach is empty.
function stomach(bug: ReturnType<typeof creature>, scrap: boolean) {
  const { body } = bug;
  const r = scrap ? 0.438 : 0.396;
  const d = scrap ? 0.497 : 0.562;
  const h = scrap ? 0.627 : 0.543;
  const z = scrap ? -0.233 : -0.262;
  const n = 14;
  const ring = (scale: number, y: number): V[] =>
    Array.from({ length: n }, (_, i) => {
      const a = (i * 2 * Math.PI) / n;
      return [Math.sin(a) * r * scale, y + h, Math.cos(a) * d * scale + z];
    });
  const mouth = ring(1.03, 0.27),
    floor = ring(0.92, 0);
  body.skin([ring(1.12, -0.24), ring(1.24, 0.2)], () => (scrap ? C.violet : C.gap));
  body.skin([ring(1.24, 0.2), ring(1.17, 0.31), mouth], () => C.lilac);
  for (let i = 0; i < n; i++) {
    const k = (i + 1) % n;
    body.addQuad(mouth[i], mouth[k], floor[k], floor[i], C.root, [-mouth[i][0], 0.2, z - mouth[i][2]]);
    body.addTriangle([0, h, z], floor[i], floor[k], null, null, null, C.throat, [0, 1, 0]);
  }
  const load = bug.part('cargo', [0, h, z]);
  if (scrap) {
    // Crooked, torn-off plates jammed end first into the craw.
    for (let i = 0; i < 7; i++) {
      const a = (i * 2 * Math.PI) / 7;
      const y = 0.26 + 0.06 * Math.sin(i * 5);
      const x = 0.242 * Math.sin(a),
        dz = 0.303 * Math.cos(a);
      load.addPrism(x, y, dz, 5, 0.122, 0.166, 2 * y, {
        ...(i % 2 === 0 ? ore : quartz),
        aspectZ: 0.68,
        angleOffset: i,
        topOffsetX: 0.034 * Math.cos(i),
      });
    }
    load.gem(0, 0, 0, 0.206, 0.742, ore, quartz, glint, -0.057, 0.035);
    load.addPrism(-0.054, 0.468, 0, 5, 0.091, 0.17, 0.302, { ...ore, aspectZ: 0.85, topOffsetX: 0.194 });
  } else {
    load.gem(0, 0, 0, 0.209, 0.844, ore, quartz, glint, 0.087, -0.023);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + 0.23;
      load.gem(
        0.197 * Math.sin(a),
        0,
        0.326 * Math.cos(a),
        0.153,
        0.586 + 0.125 * Math.cos(i * 2.35),
        ore,
        quartz,
        glint,
        Math.sin(a) * 0.047,
        Math.cos(a) * 0.084
      );
    }
  }
}

/** Giant woodlouse. Rows of plates run down both flanks to a wide shovel of a jaw. */
export function grazer(ctx: Context) {
  const bug = creature(ctx, 'harvester', 0.9);
  const { body } = bug;
  bug.gait(
    0.365,
    Array.from({ length: 4 }, (_, i) => {
      const z = 0.5 - i * 0.38;
      return [0.34, z, 0.62, 0.42, z - 0.04, 0.8, z + 0.16, 0.095];
    })
  );
  body.hull(
    [
      [0, 0.4, 0.78, 0.32, 0.12],
      [0, 0.4, 0.4, 0.46, 0.18],
      [0, 0.4, -0.4, 0.5, 0.18],
      [0, 0.4, -0.95, 0.3, 0.16],
      [0, 0.4, -1.12, 0, 0],
    ],
    joint,
    8
  );
  body.plates(
    [
      [0.3, -1.08, 0.32, 0.29, 0.3],
      [0.34, -0.85, 0.46, 0.41, 0.34],
    ],
    { n: 8, roll: 0.06, arc: 1.6 }
  );
  stomach(bug, false);
  // The hood behind the mouth carries the eyes.
  body.plates([[0.42, 0.47, 0.56, 0.5, 0.38]], { n: 10, roll: 0.07, arc: 1.65 });
  for (const s of sides) {
    for (let i = 0; i < 4; i++) body.skirt(s, 0.47 - (i === 3 ? 0.05 : 0), 0.74, 0.2 - i * 0.29, 0.135, 0.5, 0.16);
    body.eye(s * 0.31, 0.87, 0.58, 0.125);
    body.stem(
      [
        [s * 0.44, 0.5, 0.5, 0.14],
        [s * 0.6, 0.52, 0.86, 0.15],
        [s * 0.58, 0.45, 1.16, 0.1],
        [s * 0.36, 0.36, 1.42, 0],
      ],
      [C.dusk, C.bone, C.ivory],
      6
    );
    // Toothed rollers turn towards one another inside the cheeks.
    const tooth = bug.part('crusher' + hand(s), [s * 0.199, 0.646, 0.76]);
    tooth.hull(
      [
        [0, 0, -0.2, 0.13, 0.13],
        [0, 0, 0.17, 0.12, 0.12],
        [0, 0, 0.25, 0, 0],
      ],
      { top: C.gum, side: C.gum, belly: C.gum },
      8
    );
    for (let i = 0; i < 5; i++) {
      const a = (i * 2 * Math.PI) / 5,
        x = Math.sin(a),
        y = Math.cos(a);
      tooth.stem(
        [
          [x * 0.11, y * 0.11, -0.17, 0.05],
          [x * 0.16, y * 0.16, 0.06, 0.06],
          [x * 0.13, y * 0.13, 0.24, 0],
        ],
        [C.bone, C.ivory]
      );
    }
  }
  // One broad curled tongue with five blunt teeth.
  const scoop = bug.part('scoop', [0, 0.409, 0.732]);
  const tongue = (z: number, y: number, w: number): V[] =>
    Array.from({ length: 7 }, (_, i): V => {
      const x = (i / 3 - 1) * w;
      return [x, y + x * x * 0.62, z];
    });
  const under = (row: V[]) => row.map(([x, y, z]): V => [x, y - 0.05, z]);
  const bed = [
    tongue(-0.06, 0.02, 0.32),
    tongue(0.26, -0.2, 0.43),
    tongue(0.5, -0.24, 0.45),
    tongue(0.58, -0.25, 0.44),
  ];
  scoop.sheet(bed, (i) => (i === 2 ? C.lilac : C.gum), [0, 1, 0]);
  scoop.sheet([under(bed[0]), under(bed[1]), bed[3]], () => C.dusk, [0, -1, 0]);
  for (const s of sides) {
    const edge = s < 0 ? 0 : 6;
    scoop.stem(
      bed.map((row, i) => [...row[edge], [0.05, 0.07, 0.06, 0][i]]),
      [C.dusk, C.violet, C.lilac],
      5
    );
  }
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.18,
      y = -0.27 + x * x * 0.62;
    scoop.stem(
      [
        [x, y, 0.5, 0.075],
        [x, y - 0.02, 0.62, 0.06],
        [x * 0.96, y + 0.05, 0.79 - Math.abs(x) * 0.12, 0],
      ],
      [C.bone, C.ivory],
      5
    );
  }
  return bug.finish([
    [0, 0.136, 1.417],
    [0, 0.787, 0.842],
    [0, 1.234, -0.205],
  ]);
}

/** Rhinoceros beetle. The nose horn is a crane and the wing cases hold the hopper open. */
export function scarab(ctx: Context) {
  const bug = creature(ctx, 'salvager', 0.92);
  const { body } = bug;
  bug.gait(
    0.423,
    [
      [0.3, 0.32, 0.66, 0.66, 0.44, 0.8, 0.72, 0.125],
      [0.34, -0.02, 0.74, 0.62, -0.04, 0.9, -0.04, 0.125],
      [0.32, -0.42, 0.66, 0.68, -0.6, 0.78, -0.84, 0.13],
    ],
    true
  );
  body.hull(
    [
      [0, 0.45, 0.66, 0.3, 0.14],
      [0, 0.45, 0.35, 0.5, 0.2],
      [0, 0.45, -0.4, 0.56, 0.2, 0.24],
      [0, 0.47, -0.95, 0.3, 0.16],
      [0, 0.48, -1.08, 0, 0],
    ],
    joint,
    10
  );
  stomach(bug, true);
  body.plates([[0.4, -0.93, 0.44, 0.4, 0.3]], { n: 10, roll: 0.07, arc: 1.6 });
  // Swollen neck shield. The horn grows out of its crown.
  body.plates([[0.45, 0.43, 0.62, 0.55, 0.42]], { n: 10, roll: 0.08, arc: 1.65 });
  body.hull(
    [
      [0, 0.52, 0.58, 0.36, 0.3, 0.2],
      [0, 0.52, 0.76, 0.33, 0.22, 0.16],
      [0, 0.5, 0.88, 0.2, 0.1],
    ],
    hide,
    10
  );
  for (const s of sides) {
    // Split, raised wing cases with a pale spine.
    const cover = bug.part('fin' + hand(s), [s * 0.442, 0.619, 0.277]);
    cover.hull(
      [
        [s * 0.05, 0.02, 0.06, 0.05, 0.06],
        [s * 0.14, 0.12, -0.14, 0.11, 0.2, 0.18],
        [s * 0.2, 0.18, -0.5, 0.13, 0.28, 0.24],
        [s * 0.15, 0.15, -0.9, 0.1, 0.22, 0.2],
        [s * 0.04, 0.08, -1.2, 0, 0],
      ],
      { top: C.violet, side: C.violet, belly: C.gap },
      10
    );
    cover.stem(
      [
        [s * 0.05, 0.06, 0.08, 0.04],
        [s * 0.14, 0.32, -0.14, 0.055],
        [s * 0.2, 0.46, -0.5, 0.06],
        [s * 0.15, 0.37, -0.9, 0.05],
        [s * 0.03, 0.08, -1.24, 0],
      ],
      C.lilac,
      5
    );
    body.eye(s * 0.34, 0.68, 0.72, 0.115);
    const jaw = bug.part('jaw' + hand(s), [s * 0.301, 0.459, 0.563]);
    jaw.stem(
      [
        [0, 0, 0, 0.12],
        [s * 0.2, -0.12, 0.24, 0.16],
        [s * 0.2, -0.2, 0.52, 0.13],
        [s * 0.03, -0.27, 0.76, 0.08],
        [-s * 0.17, -0.27, 0.83, 0],
      ],
      [C.dusk, C.violet, C.bone, C.ivory],
      7
    );
  }
  const cutter = bug.part('cutter', [0, 0.525, 0.732]);
  cutter.addCylinder(0, 0, 0, 0.153, 0.153, 0.552, 8, { ...C.root, axis: 'x' });
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    cutter.addPrism(0, 0.172 * Math.sin(a), 0.172 * Math.cos(a), 3, 0.067, 0.064, 0.537, {
      ...C.alloy,
      axis: 'x',
      rot: [-a, 0, 0],
    });
  }
  const horn = bug.part('crane', [0, 0.854, 0.452]);
  horn.stem(
    [
      [0, -0.12, -0.05, 0.2],
      [0, 0.14, 0.03, 0.19],
      [0, 0.34, 0.24, 0.15],
      [0, 0.42, 0.5, 0.12],
      [0, 0.38, 0.62, 0.1],
    ],
    [C.dusk, C.violet, C.bone, C.ivory],
    8
  );
  for (const s of sides)
    horn.stem(
      [
        [0, 0.38, 0.55, 0.1],
        [s * 0.17, 0.3, 0.74, 0.085],
        [s * 0.17, 0.02, 0.9, 0],
      ],
      [C.ivory, C.ivory],
      6
    );
  return bug.finish([
    [0, 0.17, 1.289],
    [0, 0.724, 0.778],
    [0, 1.253, -0.238],
  ]);
}
