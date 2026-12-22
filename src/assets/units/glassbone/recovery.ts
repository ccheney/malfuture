/** Open-backed utility hulls. The rim, animated load and intake share a single floor datum. */
import { blade, gem, plate, symmetric } from '../../buildings/glassbone/forms.js';
import { frame, jet, makeMesh, mirror, optic, shell, sides, spar, type Kit } from './facets.js';

function barge(kit: Kit, scrap: boolean) {
  const vessel = frame(kit, scrap ? 'salvager' : 'harvester', scrap ? 0.92 : 0.9);
  const { body, part, p } = vessel;
  const floor = scrap ? 0.347 : 0.431;
  const z = -0.364;
  shell(
    body,
    p,
    [
      [-0.96, floor - 0.15, 0.78, 0.18],
      [-0.66, floor - 0.16, 1.3, 0.28],
      [0.33, floor - 0.16, 1.24, 0.28],
      [0.64, floor - 0.14, 0.86, 0.2],
    ],
    p.slate,
    p.carbon
  );
  body.addBox(0, floor - 0.024, z, 0.916, 0.048, 0.922, p.ink);
  for (let i = -3; i <= 3; i++) {
    const f = z + i * 0.111;
    body.addQuad(
      [-0.38, floor + 0.007, f],
      [0.38, floor + 0.007, f],
      [0.38, floor + 0.007, f + 0.026],
      [-0.38, floor + 0.007, f + 0.026],
      p.slate,
      [0, 1, 0]
    );
  }
  // Broad bone gunwales with a blue shoulder set into each one.
  const side = makeMesh();
  plate(
    side,
    [
      [0.44, 0.68],
      [0.64, 0.56],
      [0.84, 0.16],
      [0.88, -0.5],
      [0.74, -0.96],
      [0.5, -1.02],
      [0.42, -0.86],
      [0.42, 0.2],
    ],
    floor - 0.28,
    0.6,
    { top: p.white, side: p.team, under: p.ink },
    0.07,
    0.13,
    0.09
  );
  plate(
    side,
    [
      [0.54, 0.36],
      [0.66, 0.28],
      [0.76, 0.02],
      [0.78, -0.46],
      [0.66, -0.78],
      [0.54, -0.78],
    ],
    floor + 0.3,
    0.12,
    { top: p.team, side: p.slate },
    0.045,
    0
  );
  for (let i = 0; i < 3; i++) side.addBox(0.655, floor + 0.42, -0.24 - 0.13 * i, 0.17, 0.02, 0.055, p.ink);
  side.addPrism(0.62, floor - 0.04, -0.985, 8, 0.15, 0.15, 0.05, {
    ...p.cyan,
    axis: 'z',
    aspectZ: 0.8,
    capTop: false,
  });
  side.addBox(0.415, floor + 0.15, z, 0.06, 0.3, 0.9, p.carbon);
  side.addBox(0.41, floor + 0.315, z, 0.05, 0.03, 0.9, scrap ? p.gold : p.cyan);
  mirror(body, side);
  for (const s of sides) {
    body.addBox(0, floor + 0.12, z + s * 0.45, 0.83, 0.3, 0.09, p.carbon);
    body.addBeveledBox(0, floor + 0.29, z + s * 0.46, 0.86, 0.08, 0.14, 0.03, p.white);
  }
  const cargo = part('cargo', [0, floor, z]);
  for (let row = -1; row <= 1; row++)
    for (let col = -1; col <= 1; col++) {
      const i = 4 + row * 3 + col;
      const x = col * 0.231,
        cz = row * 0.237;
      if (scrap) {
        const height = [0.31, 0.49, 0.36, 0.47, 0.61, 0.416, 0.312, 0.527, 0.282][i];
        cargo.addPrism(x, height * 0.5, cz, 4, 0.119, 0.155, height, {
          ...(i % 2 ? p.white : p.steel),
          angleOffset: 0.49 + i * 0.22,
          topOffsetX: col * -0.044,
          topOffsetZ: row * -0.047,
          capBottom: false,
        });
        cargo.addBox(x * 0.82, height, cz * 0.82, 0.145, 0.063, 0.07, { ...p.slate, rot: [0.03, 0.58 * i, 0.25] });
      } else {
        const height = [0.4, 0.56, 0.42, 0.5, 0.74, 0.55, 0.45, 0.55, 0.5][i];
        const tone = { ...p.white, emissive: 0.32 };
        gem(
          cargo,
          { light: { ...tone, emissive: 0.6 }, mid: tone, deep: { ...tone, color: [0.62, 0.66, 0.74] } },
          [x, 0, cz],
          [x + 0.09 * col, height, cz + 0.08 * row],
          0.15,
          { sides: 5, base: 0.9, spin: i }
        );
      }
    }
  return vessel;
}

export function siphon(kit: Kit) {
  const { body, p, part, pair, finish } = barge(kit, false);
  // Bone mandibles close round the seam while the shovel lifts rock into the drums.
  const scoop = part('scoop', [0, 0.168, 0.528]);
  const arm = makeMesh();
  blade(
    arm,
    [
      [0.46, 0.02, -0.08, 0.22, 0.18],
      [0.7, 0.05, 0.24, 0.24, 0.17],
      [0.68, 0.02, 0.58, 0.18, 0.13],
      [0.5, -0.04, 0.82, 0.1, 0.08],
      [0.28, -0.09, 0.98, 0, 0.02],
    ],
    p.white,
    p.white,
    { face: [0, 1, 0], back: p.slate, steps: 2 }
  );
  arm.addPrism(0.6, 0.03, 0.02, 8, 0.13, 0.13, 0.16, { ...p.gold, axis: 'x' });
  mirror(scoop, arm);
  plate(
    scoop,
    symmetric([
      [0, 0.78],
      [0.46, 0.7],
      [0.56, 0.46],
      [0, 0.4],
    ]),
    -0.11,
    0.08,
    { top: p.steel, side: p.carbon },
    0.05,
    0
  );
  for (const x of [-0.33, -0.11, 0.11, 0.33])
    scoop.addPrism(x, -0.07, 0.82, 4, 0, 0.075, 0.26, { ...p.gold, axis: 'z', aspectZ: 0.6 });
  const drum = pair('crusher', [0.207, 0.421, 0.644]);
  drum.addPrism(0, 0, 0, 8, 0.132, 0.155, 0.431, { ...p.ink, axis: 'z' });
  for (let i = 0; i < 6; i++) {
    const tooth = makeMesh();
    tooth.addBox(-0.007, 0.142, 0.004, 0.083, 0.098, 0.401, { ...(i % 2 ? p.white : p.gold), rot: [0, 0.164, 0] });
    drum.merge(tooth, 0, 0, 0, 0, 0, (i * Math.PI) / 3);
  }
  drum.addPrism(0, 0, 0.223, 6, 0.076, 0.087, 0.041, { ...p.cyan, axis: 'z', capBottom: false });
  // A shallow chute carries crushed fragments over the front sill.
  shell(
    body,
    p,
    [
      [-0.014, 0.703, 0.5, 0.091],
      [0.438, 0.545, 0.62, 0.113],
    ],
    p.cyanGlass.mid,
    p.white
  );
  for (const s of sides) {
    body.addPrism(s * 0.211, 0.422, 0.419, 6, 0.188, 0.2, 0.11, { ...p.slate, axis: 'z' });
    shell(
      body,
      p,
      [
        [0.16, 0.74, 0.18, 0.2, s * 0.5],
        [0.44, 0.66, 0.3, 0.32, s * 0.53],
        [0.78, 0.36, 0.12, 0.2, s * 0.48],
      ],
      p.team,
      p.white,
      undefined,
      p.carbon
    );
    optic(body, p, [s * 0.53, 0.44, 0.7], 0.075, p.ice, p.gold);
  }
  return finish([
    [0, 0.113, 1.32],
    [0, 0.557, 0.631],
    [0, 0.88, -0.337],
  ]);
}

export function reclaimer(kit: Kit) {
  const { p, body, part, finish } = barge(kit, true);
  // A rib cage stands over the bay and holds the load in.
  const rail = makeMesh();
  for (let i = 0; i < 3; i++) {
    const z = -0.78 + i * 0.36;
    blade(
      rail,
      [
        [0.6, 0.58, z, 0.15, 0.13],
        [0.76, 0.84, z - 0.02, 0.15, 0.12],
        [0.68, 1.1, z - 0.05, 0.11, 0.09],
        [0.4, 1.2, z - 0.08, 0, 0.02],
      ],
      p.white,
      p.white,
      { across: [0, 0, 1], back: p.steel, steps: 2 }
    );
  }
  shell(
    rail,
    p,
    [
      [0.114, 0.394, 0.28, 0.346, 0.52],
      [0.593, 0.34, 0.29, 0.34, 0.54],
      [0.93, 0.21, 0.13, 0.18, 0.5],
    ],
    p.team,
    p.white,
    undefined,
    p.carbon
  );
  optic(rail, p, [0.53, 0.24, 0.86], 0.085, p.amber, p.slate);
  mirror(body, rail);
  body.addPrism(0, 0.476, 0.387, 8, 0.265, 0.365, 0.381, p.slate);
  body.addPrism(0, 0.678, 0.387, 8, 0.261, 0.263, 0.073, p.cyan);
  const crane = part('crane', [0, 0.707, 0.387]);
  crane.addPrism(0, 0.026, 0, 8, 0.2, 0.281, 0.103, p.team);
  const boom = makeMesh();
  spar(
    boom,
    p,
    [
      [0, 0, 0.19, 0.24, 0.133],
      [0.453, -0.086, 0.16, 0.2, 0.163],
      [0.72, 0.117, 0.13, 0.24, 0.128],
    ],
    p.white,
    p.steel
  );
  shell(
    boom,
    p,
    [
      [0.02, 0.73, 0.2, 0.18, 0.11],
      [0.36, 0.72, 0.18, 0.18, 0.11],
      [0.84, 0.58, 0.1, 0.13, 0.07],
    ],
    p.team,
    p.team,
    undefined,
    p.slate
  );
  boom.addPrism(0.144, 0.667, 0.112, 8, 0.13, 0.13, 0.26, { ...p.gold, axis: 'x' });
  // Two talons close on the wreck, with an induction coil glowing between them.
  blade(
    boom,
    [
      [0.06, 0.52, 0.76, 0.16, 0.12],
      [0.27, 0.36, 0.78, 0.17, 0.11],
      [0.27, 0.06, 0.78, 0.12, 0.08],
      [0.07, -0.22, 0.78, 0, 0.02],
    ],
    p.white,
    p.white,
    { across: [0, 0, -1], back: p.slate, steps: 2 }
  );
  mirror(crane, boom);
  crane.addPrism(0, 0.5, 0.76, 8, 0.13, 0.11, 0.16, p.gold);
  crane.addPrism(0, 0.39, 0.76, 8, 0.1, 0.06, 0.1, p.cyan);
  return finish([
    [0, 0.109, 1.172],
    [0, 0.768, 1.322],
    [0, 0.962, -0.341],
  ]);
}

export function tractor(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'towrig', 0.84);
  shell(
    body,
    p,
    [
      [-0.94, 0.3, 0.62, 0.36],
      [-0.6, 0.31, 0.98, 0.42],
      [0.35, 0.31, 0.98, 0.36],
      [0.72, 0.24, 0.5, 0.18],
    ],
    p.slate,
    p.carbon
  );
  plate(
    body,
    symmetric([
      [0, 0.74],
      [0.26, 0.68],
      [0.48, 0.34],
      [0.44, -0.1],
      [0, -0.16],
    ]),
    0.38,
    0.17,
    { top: p.white, side: p.steel },
    0.1,
    0.02
  );
  gem(body, p.cyanGlass, [0, 0.5, 0.1], [0, 0.4, 0.72], 0.16, { squash: 0.7, belly: 0.4, spin: Math.PI / 6 });
  const side = makeMesh();
  jet(side, p, [0.5, 0.29, -0.96], 0.3, 0.34, 0.5);
  plate(
    side,
    [
      [0.42, 0.62],
      [0.62, 0.42],
      [0.76, -0.1],
      [0.74, -0.68],
      [0.56, -0.84],
      [0.36, -0.7],
      [0.38, 0],
    ],
    0.22,
    0.4,
    { top: p.team, rim: p.white, side: p.slate, under: p.ink },
    0.08,
    0.1
  );
  for (let i = 0; i < 3; i++) side.addBox(0.56, 0.625, -0.36 + 0.12 * i, 0.2, 0.02, 0.05, p.ink);
  // Two horns carry the cable drum and hook over the load.
  blade(
    side,
    [
      [0.3, 0.42, -0.36, 0.2, 0.3],
      [0.33, 0.78, -0.62, 0.18, 0.28],
      [0.32, 1.06, -0.86, 0.13, 0.18],
      [0.26, 1.2, -1.14, 0, 0.03],
    ],
    p.white,
    p.white,
    { across: [-1, 0, 0], back: p.steel, steps: 2 }
  );
  mirror(body, side);
  const hub = part('flywheel', [0, 0.915, -0.64]);
  hub.addPrism(0, 0, 0, 8, 0.158, 0.158, 0.4, { ...p.blue, axis: 'x' });
  for (let i = -1; i <= 1; i++)
    hub.addPrism(i * 0.12, 0, 0, 8, 0.18, 0.18, 0.05, { ...p.cyan, axis: 'x', capTop: false, capBottom: false });
  for (const s of sides) {
    hub.addPrism(s * 0.218, 0, 0, 10, 0.25, 0.25, 0.07, { ...p.gold, axis: 'x' });
    hub.addPrism(s * 0.36, 0, 0, 6, 0.1, 0.1, 0.24, { ...p.team, axis: 'x' });
    hub.addBox(s * 0.258, 0.13, 0, 0.02, 0.11, 0.09, p.ink);
  }
  body.addBox(0, 0.28, 0.72, 0.3, 0.06, 0.06, p.cyan);
  const mast = part('mast', [0, 0.539, 0.031]);
  spar(
    mast,
    p,
    [
      [-0.091, 0, 0.36, 0.34],
      [0.156, -0.033, 0.24, 0.28],
      [0.38, 0.086, 0.13, 0.2],
    ],
    p.team,
    p.slate
  );
  optic(mast, p, [0, 0.303, 0.166], 0.132);
  mast.addPrism(0.052, 0.491, 0.024, 4, 0.009, 0.026, 0.325, p.white);
  mast.addPrism(0.052, 0.658, 0.024, 4, 0.026, 0.024, 0.065, p.beacon);
  const tool = pair('tool', [0.401, 0.554, 0.179]);
  blade(
    tool,
    [
      [0.02, 0, -0.14, 0.2, 0.18],
      [0.15, 0.1, 0.2, 0.22, 0.17],
      [0.09, 0.03, 0.52, 0.16, 0.12],
      [-0.12, -0.03, 0.78, 0.05, 0.05],
    ],
    p.white,
    p.white,
    { face: [0, 1, 0], back: p.slate, steps: 2 }
  );
  tool.addPrism(0.14, 0.09, 0.22, 8, 0.12, 0.12, 0.27, { ...p.gold, axis: 'x' });
  gem(tool, p.cyanGlass, [-0.08, -0.03, 0.72], [-0.16, -0.05, 0.92], 0.055, { sides: 5 });
  return finish();
}
