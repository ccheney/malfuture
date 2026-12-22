import {
  axle,
  bar,
  block,
  caution,
  lathe,
  shell,
  sides,
  spike,
  type Metal,
  type Paint,
  type Plate,
  type Rig,
} from './garage.js';

/** Dished sprocket with alternating spokes. The belt hides its back. */
function sprocket(m: Metal, p: Paint, s: number, x: number, r: number, paint: Plate) {
  lathe(
    m,
    [s * (x - 0.03), 0, 0],
    [s, 0, 0],
    [
      [0, r],
      [0.045, r * 0.94],
      [0.02, r * 0.3],
      [0.06, r * 0.24],
      [0.06, 0],
    ],
    8,
    [p.zinc, [paint, p.scrapIron], p.oiledSteel, p.oiledSteel]
  );
}

export interface TrackShape {
  /** Skirt paints from nose to tail on the left, then on the right. */
  skirts?: [Plate[], Plate[]];
  startIndex?: number;
}

/** Caterpillar belts with raised pads, exposed road wheels and mismatched skirts. */
export function tracks(g: Rig, x: number, z: number, w: number, d: number, h: number, shape: TrackShape = {}) {
  const { p, body: m, part } = g;
  const {
    skirts = [
      [p.rustOrange, p.zinc],
      [p.rustOrange, p.ochre],
    ],
    startIndex = 0,
  } = shape;
  const back = z - d / 2,
    nose = z + d / 2;
  for (const s of sides) {
    const a = x * s;
    shell(
      m,
      a,
      w,
      [
        [back, 0.55 * h],
        [back + 0.42 * h, 0],
        [nose - 0.6 * h, 0],
        [nose, 0.5 * h],
        [nose - 0.12 * h, 0.94 * h],
        [nose - 0.4 * h, h],
        [back + 0.32 * h, h],
        [back + 0.04 * h, 0.86 * h],
      ],
      { top: p.asphalt, side: p.sootIron, front: p.asphalt },
      0.02
    );
    // Steel grousers climb the nose and the heel, where the camera sees them.
    for (const t of [0.2, 0.55, 0.9])
      m.addBox(a, 0.5 * h * t, nose - 0.6 * h * (1 - t), w * 1.05, 0.05, h * 0.16, {
        ...p.zinc,
        rot: [-0.7, 0, 0],
      });
    for (const t of [0.3, 0.75])
      m.addBox(a, 0.55 * h * t, back + 0.42 * h * (1 - t), w * 1.05, 0.05, h * 0.15, {
        ...p.zinc,
        rot: [0.92, 0, 0],
      });
    const n = d > h * 3.2 ? 2 : 1;
    for (let i = 0; i < n; i++)
      lathe(
        m,
        [s * (x + w * 0.47), 0.36 * h, z + (i - (n - 1) / 2) * h * 0.86],
        [s, 0, 0],
        [
          [0, 0.33 * h],
          [0.04, 0.33 * h],
          [0.015, 0],
        ],
        8,
        [p.oiledSteel, p.corrugatedTin]
      );
    // Overlapping sheet skirts, each cut from a different wreck.
    const row = skirts[s < 0 ? 0 : 1];
    const span = (d - h * 0.5) / row.length;
    row.forEach((paint, i) => {
      const c = nose - h * 0.25 - span * (i + 0.5);
      const lap = i % 2 ? 0.022 : 0;
      shell(
        m,
        a + s * (0.012 + lap),
        w * 1.1,
        [
          [c - span * 0.53, h * 0.84],
          [c + span * 0.5, h * 0.8],
          [c + span * 0.5, h * 1.08 + lap],
          [c + span * 0.42, h * 1.22 + lap],
          [c - span * 0.53, h * 1.22 + lap],
        ],
        { top: paint, side: paint, under: p.sootIron },
        0.028
      );
    });
  }
  for (const end of sides) {
    const drive = part(
      'axle' + (startIndex + (end > 0 ? 1 : 0)),
      [0, h * 0.5, z + end * (d * 0.5 - h * 0.56)],
      null,
      h * 0.4
    );
    for (const s of sides) sprocket(drive, p, s, x + w / 2, h * 0.41, end < 0 ? p.ochre : p.rustPlate);
  }
}

/** Tracks behind, one steered axle in front, joined by a stepped frame. */
export function halftrack(g: Rig, stretch = 0, rim = g.p.ochre) {
  const { p, body: m } = g;
  tracks(g, 0.47, -0.33 - stretch * 0.5, 0.27, 0.9 + stretch, 0.37, {
    skirts: [[p.zinc], [p.rustPlate]],
  });
  axle(g, 2, 0.47, 0.45, 0.25, 0.22, rim, { odd: p.zinc });
  shell(
    m,
    0,
    0.7,
    [
      [-0.76 - stretch, 0.24],
      [0.6, 0.2],
      [0.72, 0.3],
      [0.66, 0.42],
      [-0.72 - stretch, 0.46],
    ],
    { top: p.rustPlate, side: p.primer, under: p.sootIron },
    0.03
  );
  for (const s of sides) mudguard(m, s * 0.48, 0.45, 0.25, 0.26, s < 0 ? p.rustPlate : p.rustOrange);
}

/** Three folded plates over a wheel. */
export function mudguard(m: Metal, x: number, z: number, r: number, w: number, paint: Plate) {
  const lip = r * 2 + 0.03;
  for (const [a, b, u, v] of [
    [-1.12, 0.72, -0.56, 1],
    [-0.56, 1, 0.5, 1],
    [0.5, 1, 1.14, 0.66],
  ]) {
    const [z0, y0, z1, y1] = [z + a * r, lip * b, z + u * r, lip * v];
    const [cz, cy] = [(z0 + z1) / 2, (y0 + y1) / 2];
    m.addBox(x, cy, cz, w, 0.04, Math.hypot(z1 - z0, y1 - y0) + 0.02, {
      ...paint,
      rot: [-Math.atan2(y1 - y0, z1 - z0), 0, 0],
    });
  }
}

export function bumper(m: Metal, p: Paint, z: number, y: number, w: number) {
  block(m, 0, y - 0.07, z, w, 0.14, 0.13, { top: p.zinc, side: p.oiledSteel }, { bevel: 0.03 });
  caution(m, p, 0, y - 0.018, z + 0.071, w * 0.5, 0.085, 5);
  for (const s of sides) lamp(m, p, s * w * 0.38, y + 0.1, z + 0.02, 0.07);
}

/** A round spotlight in a dark can. */
export function lamp(m: Metal, p: Paint, x: number, y: number, z: number, r: number) {
  lathe(
    m,
    [x, y, z - r * 0.8],
    [0, 0, 1],
    [
      [0, r * 0.6],
      [r * 0.7, r],
      [r * 1.5, r],
      [r * 1.4, r * 0.78],
      [r * 1.4, 0],
    ],
    8,
    [p.scrapIron, p.scrapIron, p.zinc, p.weldArc]
  );
}

/** Two swept blades meet on an iron prow, with bone tusks bolted along the cutting edge. */
export function plough(m: Metal, p: Paint, z: number, y: number, w: number, h: number, paint: Plate = p.ochre) {
  for (const s of sides) {
    const lo = y - h / 2,
      hi = y + h / 2;
    const blade = (t: number): [number, number] => [s * w * 0.5 * t, z + w * 0.16 * (1 - t)];
    const [x0, z0] = blade(0),
      [x1, z1] = blade(1);
    const lean = h * 0.34;
    const mid = y - h * 0.02;
    // Hollow-ground face: the lower half kicks forward, the lip curls over.
    m.addQuad([x0, lo, z0 + lean], [x1, lo, z1 + lean], [x1, mid, z1], [x0, mid, z0], p.zinc, [0, 0.3, 1]);
    m.addQuad([x0, mid, z0], [x1, mid, z1], [x1, hi, z1 + lean * 0.5], [x0, hi, z0 + lean * 0.5], paint, [0, 0, 1]);
    m.addQuad(
      [x0, hi, z0 + lean * 0.5],
      [x1, hi, z1 + lean * 0.5],
      [x1, hi, z1 - 0.1],
      [x0, hi, z0 - 0.1],
      p.chalkStencil,
      [0, 1, 0]
    );
    m.addQuad([x0, hi, z0 - 0.1], [x1, hi, z1 - 0.1], [x1, lo, z1 - 0.04], [x0, lo, z0 - 0.04], p.primer, [0, 0, -1]);
    m.addQuad(
      [x0, lo, z0 - 0.04],
      [x1, lo, z1 - 0.04],
      [x1, lo, z1 + lean],
      [x0, lo, z0 + lean],
      p.sootIron,
      [0, -1, 0]
    );
    m.addTriangle([x1, lo, z1 + lean], [x1, mid, z1], [x1, lo, z1 - 0.04], null, null, null, p.primer, [s, 0, 0]);
    m.addQuad([x1, mid, z1], [x1, hi, z1 + lean * 0.5], [x1, hi, z1 - 0.1], [x1, lo, z1 - 0.04], p.primer, [s, 0, 0]);
    for (const t of [0.24, 0.58, 0.92]) {
      const [u, v] = blade(t);
      spike(
        m,
        [u, lo + h * 0.16, v + lean * 0.5],
        [u * 1.12, lo + h * 0.04, v + lean + h * 0.4],
        h * 0.17,
        p.chalkStencil
      );
    }
  }
  const prow = z + w * 0.16;
  shell(
    m,
    0,
    w * 0.13,
    [
      [prow - 0.14, y - h * 0.5],
      [prow + h * 0.5, y - h * 0.52],
      [prow + h * 0.12, y + h * 0.08],
      [prow + h * 0.26, y + h * 0.68],
      [prow - 0.14, y + h * 0.62],
    ],
    { top: p.zinc, side: p.scrapIron, front: p.oiledSteel },
    w * 0.02
  );
}

/** Painted repair on a level surface. It has no edges of its own, so it stays clear of ink. */
export function patch(m: Metal, x: number, y: number, z: number, w: number, d: number, paint: Plate, yaw = 0) {
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  const at = (u: number, v: number): [number, number, number] => [
    x + u * w * c + v * d * s,
    y + 0.012,
    z - u * w * s + v * d * c,
  ];
  m.addQuad(at(-0.5, 0.42), at(0.46, 0.5), at(0.5, -0.46), at(-0.44, -0.5), paint, [0, 1, 0]);
}

/** Rolled canvas tied down with straps. */
export function bedroll(m: Metal, p: Paint, x: number, y: number, z: number, len: number, r: number, along: 'x' | 'z') {
  m.addCylinder(x, y, z, r, r, len, 8, { ...p.tarpCanvas, axis: along });
  for (const s of sides) {
    const off = s * len * 0.28;
    m.addCylinder(x + (along === 'x' ? off : 0), y, z + (along === 'z' ? off : 0), r * 1.09, r * 1.09, r * 0.4, 8, {
      ...p.primer,
      axis: along,
      capTop: false,
      capBottom: false,
    });
  }
}

/** Triangulated boom between two points, with its own diagonal lacing. */
export function lattice(
  m: Metal,
  p: Paint,
  a: [number, number, number],
  b: [number, number, number],
  w: number,
  n: number,
  paint: Plate
) {
  const at = (t: number, s: number): [number, number, number] => [
    a[0] + (b[0] - a[0]) * t + s * w * 0.5,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
  for (const s of sides) bar(m, at(0, s), at(1, s), w * 0.26, paint, w * 0.36);
  for (let i = 0; i < n; i++) bar(m, at(i / n, i % 2 ? 1 : -1), at((i + 1) / n, i % 2 ? -1 : 1), w * 0.18, p.zinc);
}
