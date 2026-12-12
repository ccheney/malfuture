import {
  axle,
  bar,
  caution,
  fold,
  hull,
  sides,
  tooth,
  type Metal,
  type Paint,
  type Point,
  type Rig,
  type Plate,
} from './garage.js';

// The outer hub is a single folded dish with alternating teeth. The belt hides its back.
function sprocket(m: Metal, p: Paint, s: number, x: number, r: number, paint: Plate) {
  const point = (i: number, d: number, scale: number): Point => [
    s * (x + d),
    Math.cos((i * Math.PI) / 4) * r * scale,
    Math.sin((i * Math.PI) / 4) * r * scale,
  ];
  for (let i = 0; i < 8; i++) {
    const a = point(i, -0.01, 1),
      b = point(i + 1, -0.01, 1),
      c = point(i + 1, 0.025, 0.77),
      d = point(i, 0.025, 0.77);
    m.addQuad(a, b, c, d, i % 2 ? paint : p.oiledSteel, [s, 0, 0]);
    m.addTriangle(c, d, [s * (x + 0.016), 0, 0], null, null, null, p.scrapIron, [s, 0, 0]);
  }
}

export function tracks(g: Rig, x: number, z: number, w: number, d: number, h: number, startIndex = 0) {
  const { p, body: m, part } = g;
  const back = z - d / 2,
    nose = z + d / 2,
    step = h * 0.45;
  for (const s of sides) {
    const a = x * s;
    fold(
      m,
      a,
      w,
      [
        [back, 0.6 * h],
        [back + step, 0],
        [nose - step * 1.5, 0],
        [nose, 0.59 * h],
        [nose - 0.07 * h, 0.88 * h],
        [nose - step * 0.54, h],
        [back + step, h],
        [back, 0.81 * h],
      ],
      p.asphalt,
      p.sootIron
    );
    for (const end of sides) {
      // Link bars continue around the sloping nose and heel.
      const beyond = end > 0 ? nose : back;
      const rise = Math.atan2(0.59 * h, end > 0 ? step * 1.5 : step);
      for (const t of [0.19, 0.51, 0.83]) {
        const v = beyond - end * step * (1 - t) * (end > 0 ? 1.5 : 1);
        m.addBox(a, 0.59 * h * t, v, w * 1.044, 0.038, h * 0.145, { ...p.scrapIron, rot: [-end * rise, 0, 0] });
      }
    }
    fold(
      m,
      a,
      w * 1.07,
      [
        [back + 0.08, h * 0.92],
        [nose - 0.019, h * 0.85],
        [nose - 0.092, h * 1.15],
        [back + 0.109, h * 1.19],
      ],
      p.rustPlate,
      p.primer
    );
    m.addBox(a, h * 1.125, z - d * 0.127, w * 1.13, h * 0.183, d * 0.414, s < 0 ? p.rustOrange : p.rustOrangeMatte);
    m.addBox(a, h * 1.143, z + d * 0.184, w * 1.127, h * 0.136, d * 0.104, p.chalkStencil);
    if (d > h * 2.8) {
      m.addCylinder(s * (x + w * 0.5), 0.397 * h, z, 0.34 * h, 0.34 * h, 0.05, 7, { ...p.scrapIron, axis: 'x' });
    }
  }
  for (const end of sides) {
    const drive = part(
      'axle' + (startIndex + (end > 0 ? 1 : 0)),
      [0, h * 0.49, z + end * (d * 0.5 - h * 0.6)],
      null,
      h * 0.4
    );
    for (const s of sides) sprocket(drive, p, s, x + w / 2, h * 0.398, end < 0 ? p.zinc : p.rustPlate);
  }
}

export function halftrack(g: Rig, stretch = 0) {
  const { p, body: m } = g;
  tracks(g, 0.468, -0.305 - stretch * 0.5, 0.266, 0.863 + stretch, 0.379);
  axle(g, 2, 0.465, 0.442, 0.239, 0.246, p.rustOrange);
  hull(m, 0, 0.302, -0.027, 0.738, 0.309, 1.409 + stretch, 0.113, p.scrapIron, 1.029, 0, p.primer);
  for (const s of sides) {
    m.addBox(s * 0.334, 0.458, 0.309, 0.063, 0.149, 0.19, p.oiledSteel);
    fold(
      m,
      s * 0.453,
      0.276,
      [
        [0.164, 0.49],
        [0.625, 0.486],
        [0.535, 0.563],
        [0.202, 0.568],
      ],
      p.rustPlate
    );
  }
  bumper(m, p, 0.653, 0.314, 0.807);
}

export function bumper(m: Metal, p: Paint, z: number, y: number, w: number) {
  m.addBox(0, y, z, w, 0.126, 0.119, p.oiledSteel);
  caution(m, p, 0, y, z + 0.061, w * 0.48, 0.091, 5);
  for (const s of sides) {
    m.addBox(s * w * 0.355, y + 0.066, z + 0.017, 0.14 * w, 0.081, 0.123, p.scrapIron);
    m.addBox(s * w * 0.355, y + 0.067, z + 0.085, 0.091 * w, 0.046, 0.019, p.weldArc);
  }
}

// The angled sunbleached bones and iron teeth recur on the heaviest war rigs.
export function plough(m: Metal, p: Paint, z: number, y: number, w: number, h: number) {
  for (const s of sides) {
    m.addBox(s * w * 0.242, y, z, w * 0.536, h, 0.142, { ...p.rustOrange, rot: [0.24, s * 0.292, 0] });
    bar(m, [s * w * 0.06, y + 0.025, z + w * 0.077], [s * w * 0.441, y + 0.071, z - w * 0.026], 0.091, p.zinc, 0.049);
    for (let i = 0; i < 3; i++) {
      const x = w * (0.081 + i * 0.152),
        d = z + w * 0.102 - x * 0.286;
      tooth(m, [x * s, y - h * 0.199, d], [x * s * 1.15, y - h * 0.6, d + 0.169], w * 0.108, h * 0.48, p.scrapIron);
    }
  }
  hull(m, 0, y + 0.003, z + w * 0.069, w * 0.206, h * 1.19, 0.223, 0.032, p.burntIron, 0.9, -0.028);
  m.addBox(0, y + 0.007, z + w * 0.069 + 0.103, w * 0.115, h * 0.74, 0.04, { ...p.ochre, rot: [-0.12, 0, 0] });
}

export function engine(m: Metal, p: Paint, x: number, y: number, z: number, w: number, d: number) {
  m.addBox(x, y, z, w, 0.123, d, p.sootIron);
  for (const s of sides) {
    m.addBox(x + s * w * 0.363, y + 0.072, z, w * 0.26, 0.127, d * 0.91, { ...p.oiledSteel, rot: [0, 0, s * -0.29] });
    for (let i = -1; i <= 1; i++) {
      const a = z + i * d * 0.293;
      bar(m, [x + s * w * 0.237, y + 0.135, a], [x + s * w * 0.496, y + 0.034, a], 0.047, p.zinc);
    }
  }
  m.addBox(x, y + 0.102, z, w * 0.361, 0.113, d * 0.928, p.rustOrange);
}
