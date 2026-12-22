import type { ModelFactoryHelpers, Vec3Tuple } from '../../models.js';
import { type Machine, rig, side, sides } from './workshop.js';

export function impeller(m: Machine, r: number, n: number, s: number) {
  const p = m.p;
  // Broad swept blades have pitched leading edges and a contrasting tip.
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    const v = (reach: number, chord: number): Vec3Tuple => [
      r * (reach * Math.sin(a) + s * chord * Math.cos(a)),
      r * (chord + reach * 0.08) * 0.23,
      r * (reach * Math.cos(a) - s * chord * Math.sin(a)),
    ];
    const leading = (d: number) => v(d, 0.072 - 0.093 * d);
    const trailing = (d: number) => v(d, -0.049 - 0.244 * d);
    m.addQuad(leading(0.12), leading(0.789), trailing(0.789), trailing(0.12), p.plate, [0, 1, 0]);
    m.addQuad(leading(0.789), leading(0.943), trailing(0.943), trailing(0.789), p.gold, [0, 1, 0]);
    m.addQuad(leading(0.12), leading(0.943), trailing(0.943), trailing(0.12), p.steel, [0, -1, 0]);
  }
  m.turn(0, 0, 0, 8, [
    [-r * 0.29, 0, p.seam],
    [-r * 0.17, r * 0.24, p.steel],
    [r * 0.09, r * 0.24, p.iron],
    [r * 0.17, r * 0.17, p.red],
    [r * 0.17, 0, p.gold],
  ]);
}

export function duct(body: Machine, x: number, y: number, z: number, r: number) {
  const p = body.p;
  body.turn(x, y, z, 12, [
    [-r * 0.22, r, p.steel],
    [-r * 0.26, r * 1.111, p.steel],
    [r * 0.114, r * 1.177, p.red],
    [r * 0.216, r * 1.119, p.red],
    [r * 0.216, r, p.rim],
    [-r * 0.22, r, p.seam],
  ]);
  // The hub is suspended across a narrow, low-mounted brace.
  body.addBox(x, y - r * 0.214, z, r * 2.1, r * 0.081, r * 0.193, p.iron);
}

export function hind(ctx: ModelFactoryHelpers) {
  const { p, body, part, finish } = rig(ctx, 'gunship', 0.78);
  // Narrow tail boom, tandem blister cockpit, underslung traversing chin pod.
  body.hull(
    0,
    [
      [-1.16, 0.106, 0.485, 0.604],
      [-0.816, 0.201, 0.399, 0.636],
      [-0.323, 0.487, 0.226, 0.696, 0.38],
      [0.17, 0.604, 0.131, 0.698, 0.411],
      [0.681, 0.46, 0.143, 0.521, 0.365],
      [1.01, 0.231, 0.228, 0.326],
    ],
    p.iron,
    p.red,
    p.steel
  );
  body.hull(
    0,
    [
      [0.049, 0.497, 0.463, 0.596],
      [0.234, 0.491, 0.454, 0.754, 0.349],
      [0.443, 0.471, 0.412, 0.754, 0.313],
      [0.796, 0.377, 0.333, 0.574, 0.288],
      [0.948, 0.266, 0.309, 0.382],
    ],
    p.seam,
    p.blue,
    p.seam
  );
  body.addBox(0, 0.66, 0.617, 0.415, 0.052, 0.05, { ...p.seam, rot: [0.48, 0, 0] });
  body.strut([0, 0.756, 0.411], [0, 0.584, 0.798], 0.035, 0.032, p.seam);
  body.addBox(0, 0.744, 0.264, 0.399, 0.053, 0.27, p.red);
  body.chevron(0, 0.771, 0.275, 0.303, 0.146);
  body.lamps(0, 0.28, 1.01, 0.195, 0.061, p.hot);
  body.addBox(0, 0.532, -0.901, 0.799, 0.057, 0.159, p.red);
  body.vents(0, 0.698, -0.111, 0.273, 0.309, 5);
  const exhaust = part('exhaust', [0, 0.469, -0.555]);
  for (const s of sides) {
    const x = 0.823 * s;
    body.strut([s * 0.121, 0.422, 0.091], [s * 0.612, 0.439, -0.104], 0.327, 0.114, p.plate);
    duct(body, x, 0.576, -0.076, 0.37);
    impeller(part('rotor' + side(s), [x, 0.584, -0.076]), 0.37, 6, s);
    body.addBox(s * 0.392, 0.469, -0.027, 0.197, 0.163, 0.268, p.gold);
    body.drum(s * 0.224, 0.465, -0.525, 7, [
      [-0.045, 0, p.seam],
      [-0.037, 0.121, p.rim],
      [0.07, 0.168, p.steel],
      [0.476, 0.166, p.red],
      [0.614, 0.141, p.steel],
      [0.614, 0, p.seam],
    ]);
    exhaust.drum(s * 0.224, 0, 0, 6, [
      [-0.216, 0, p.lava],
      [-0.051, 0.074, p.hot],
      [0, 0.079, p.lava],
    ]);
    body.hull(
      s * 0.364,
      [
        [-1.087, 0.067, 0.497, 0.859],
        [-0.993, 0.063, 0.446, 0.921],
        [-0.783, 0.066, 0.477, 0.571],
      ],
      p.red,
      p.chalk
    );
    // Rocket drums slung under the stub wings.
    body.drum(s * 0.43, 0.29, 0, 8, [
      [-0.14, 0, p.seam],
      [-0.1, 0.12, p.steel],
      [0.08, 0.15, p.red],
      [0.44, 0.15, p.red],
      [0.52, 0.15, p.chalk],
      [0.54, 0.11, p.chalk],
      [0.46, 0.08, p.seam],
      [0.54, 0, p.hot],
    ]);
    body.strut([s * 0.216, 0.297, -0.227], [s * 0.279, 0.126, -0.31], 0.065, 0.071, p.iron);
    body.addBox(0.279 * s, 0.124, -0.273, 0.093, 0.049, 0.484, p.seam);
  }
  const turret = part('turret', [0, 0.178, 0.657]);
  turret.hull(
    0,
    [
      [-0.157, 0.2, -0.067, 0.057],
      [0.041, 0.32, -0.1, 0.127],
      [0.161, 0.24, -0.09, 0.077],
    ],
    p.steel,
    p.plate
  );
  const barrel = part('barrel', [0, 0, 0.102], 'turret');
  for (const s of sides) {
    barrel.drum(0.078 * s, 0, 0, 6, [
      [0, 0.07, p.iron],
      [0.26, 0.058, p.plate],
      [0.28, 0.078, p.gold],
      [0.42, 0.078, p.gold],
      [0.42, 0.045, p.seam],
      [0.36, 0, p.black],
    ]);
  }
  return finish();
}

export function skiff(ctx: ModelFactoryHelpers) {
  const { p, body, part, finish } = rig(ctx, 'skimmer', 0.76);
  // Cut-away stern around two lift fans. The outer floats kick upward into
  // fine, splayed bows with a narrow open channel under the forward rail.
  body.hull(
    0,
    [
      [-0.761, 0.231, 0.231, 0.477],
      [-0.472, 0.402, 0.179, 0.592, 0.309],
      [-0.041, 0.67, 0.149, 0.597, 0.515],
      [0.307, 0.714, 0.17, 0.512, 0.571],
      [0.666, 0.348, 0.289, 0.388],
    ],
    p.steel,
    p.chalk,
    p.iron
  );
  body.vents(0, 0.595, -0.295, 0.247, 0.238, 4);
  body.stripes(0, 0.597, -0.11, 0.262, 0.077, 5);
  const exhaust = part('exhaust', [0, 0.319, -0.75]);
  exhaust.drum(0, 0, 0, 6, [
    [-0.182, 0, p.arc],
    [-0.046, 0.081, p.blue],
    [0.018, 0.087, p.arc],
  ]);
  for (const s of sides) {
    const x = 0.506 * s;
    duct(body, x, 0.366, -0.373, 0.328);
    impeller(part('rotor' + side(s), [x, 0.377, -0.373]), 0.328, 7, s);
    body.strut([s * 0.177, 0.261, 0.193], [s * 0.697, 0.297, 0.138], 0.277, 0.146, p.plate);
    body.hull(
      s * 0.491,
      [
        [-0.136, 0.264, 0.241, 0.399],
        [0.138, 0.36, 0.138, 0.537, 0.237],
        [0.548, 0.31, 0.154, 0.466, 0.249],
        [0.884, 0.134, 0.279, 0.38],
      ],
      p.iron,
      p.red,
      p.rim
    );
    body.strut([s * 0.517, 0.481, 0.477], [s * 0.501, 0.403, 0.826], 0.099, 0.023, p.chalk);
    body.lamps(0.49 * s, 0.334, 0.884, 0.113, 0.065, p.hot, 1);
    const fin = part('fin' + side(s), [0.625 * s, 0.401, 0.063]);
    fin.hull(
      0,
      [
        [-0.263, 0.048, 0.185, 0.312],
        [-0.122, 0.056, 0.035, 0.294],
        [0.186, 0.099, -0.021, 0.064],
      ],
      p.gold,
      p.chalk
    );
    fin.addBox(0, 0.234, -0.14, 0.07, 0.071, 0.14, { ...p.steel, rot: [0.56, 0, 0] });
  }
  const turret = part('turret', [0, 0.502, 0.197]);
  turret.shell(0, 0, 0, 0.52, 0.209, 0.522, p.steel, 0.072, 0.072, p.red);
  turret.chevron(0, 0.209, -0.056, 0.238, 0.148);
  turret.addBox(0, 0.15, 0.169, 0.299, 0.068, 0.155, p.seam);
  turret.lamps(0, 0.15, 0.247, 0.247, 0.066, p.arc, 1);
  const barrel = part('barrel', [0, 0.076, 0.159], 'turret');
  barrel.addBox(0, 0, 0.324, 0.113, 0.094, 0.741, p.blue);
  for (const s of sides) {
    barrel.hull(
      0.068 * s,
      [
        [0.016, 0.074, -0.068, 0.068],
        [0.384, 0.069, -0.062, 0.062],
        [0.712, 0.057, -0.045, 0.034],
      ],
      p.seam,
      p.plate
    );
    barrel.addBox(0.068 * s, 0, 0.561, 0.092, 0.128, 0.081, p.gold);
  }
  return finish();
}
