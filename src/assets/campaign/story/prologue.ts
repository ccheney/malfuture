import {
  Workshop,
  amber,
  beacon,
  blue,
  brass,
  cedar,
  concrete,
  copper,
  glass,
  ink,
  install,
  iron,
  leaf,
  light,
  mint,
  paint,
  porcelain,
  steel,
  type Paint,
} from '../../environment/workshop.js';
import type { ModelMap } from '../../models.js';

const tide = paint([0.045, 0.22, 0.25]),
  uniform = paint([0.08, 0.13, 0.21]),
  yolk = paint([1, 0.56, 0.035]),
  scarlet = paint([0.88, 0.08, 0.043]),
  skin = paint([0.77, 0.42, 0.25]),
  hair = paint([0.14, 0.078, 0.069]),
  chalk = paint([0.95, 0.96, 0.85]),
  wine = paint([0.46, 0.098, 0.066]),
  enamel = paint([0.06, 0.47, 0.51]);
const sides = [-1, 1],
  tau = Math.PI * 2;

function disc(m: Workshop, x: number, y: number, z: number, r: number, t: number, p: Paint) {
  m.addCylinder(x, y, z, r, r, t, 14, { ...p, axis: 'z' });
}

function uniformCap(m: Workshop) {
  m.drum(0, 0.308, 0, 0.228, 0.07, ink, 14, 0.219, 0.93);
  m.drum(0, 0.364, 0, 0.26, 0.078, uniform, 14, 0.221, 0.93);
  m.drum(0, 0.411, 0, 0.243, 0.022, ink, 14, 0.26, 0.93);
  m.drum(0, 0.28, 0.16, 0.178, 0.022, ink, 12, 0.18, 0.75);
  disc(m, 0, 0.344, 0.222, 0.041, 0.03, brass);
  disc(m, 0, 0.344, 0.241, 0.02, 0.012, copper);
  for (const d of sides) disc(m, d * 0.138, 0.313, 0.161, 0.02, 0.018, brass);
}

// Elliptic cross sections keep a soft silhouette on the cut-ins without
// baking the sun into the mesh. A section is [height, radius, depth, offset].
type Section = readonly [number, number, number, number?];
function contour(m: Workshop, x: number, z: number, p: Paint, sections: Section[], slices = 10) {
  const point = (a: number, [y, w, d, dz = 0]: Section) => [x + Math.sin(a) * w, y, z + dz + Math.cos(a) * d] as const;
  for (let j = 0; j < slices; j++) {
    const a = (tau * j) / slices,
      b = (tau * (j + 1)) / slices;
    for (let k = 1; k < sections.length; k++) {
      const lo = sections[k - 1],
        hi = sections[k];
      m.addQuad(point(a, lo), point(b, lo), point(b, hi), point(a, hi), p, [Math.sin(a), 0, Math.cos(a)]);
    }
  }
}

function rainHood(m: Workshop, coat: Paint) {
  // A single shell wraps a scalloped opening. The edge projects at the
  // brow and falls back beside the cheeks, then tucks under the chin.
  const fold = coat === yolk ? paint([0.743, 0.287, 0.014]) : wine;
  const lining = coat === yolk ? brass : copper;
  const sections = [
    [-0.265, 0, 0],
    [-0.247, 0.095, 0.098],
    [-0.198, 0.163, 0.173],
    [-0.117, 0.201, 0.216],
    [-0.055, 0.21, 0.223],
    [0.041, 0.196, 0.213],
    [0.103, 0.174, 0.18],
    [0.121, 0.163, 0.168],
    [0.103, 0.148, 0.156],
    [0.03, 0.141, 0.136],
  ];
  const point = (a: number, k: number) => {
    const [z, w, h] = sections[k];
    const c = Math.cos(a),
      l = Math.sin(a);
    const ripple = 0.008 * Math.sin(5 * a + 0.311 * k) * Math.min(1, k);
    return [w * l + 0.29 * ripple, 0.181 + h * c + ripple, z + (k > 4 ? 0.108 * Math.max(c, 0) ** 2 : 0)] as const;
  };
  for (let j = 0; j < 20; j++) {
    const a = (j * tau) / 20,
      b = ((j + 1) * tau) / 20;
    m.addTriangle([0, 0.18, 0.011], point(a, 8), point(b, 8), null, null, null, fold, [0, 0, 1]);
    for (let k = 1; k < sections.length; k++) {
      const shadow = k === 9 || k === 8 || ((j === 7 || j === 13) && k === 3);
      m.addQuad(point(a, k - 1), point(a, k), point(b, k), point(b, k - 1), shadow ? fold : k === 7 ? lining : coat, [
        Math.sin(a),
        Math.cos(a),
        k < 4 ? -1 : k >= 7 ? 2 : 0,
      ]);
    }
  }
  // Bound top seam and the creased tabs that gather behind the neck.
  m.addPipe(
    [
      [0, 0.227, -0.267],
      [0, 0.369, -0.183],
      [0, 0.409, -0.061],
      [0, 0.381, 0.124],
      [0, 0.354, 0.231],
    ],
    0.005,
    5,
    lining
  );
  for (const d of sides) {
    m.addPipe(
      [
        [d * 0.046, 0.132, -0.251],
        [d * 0.142, 0.107, -0.202],
        [d * 0.174, 0.101, -0.167],
      ],
      0.009,
      5,
      fold
    );
    m.addPipe(
      [
        [d * 0.096, 0.065, 0.119],
        [d * 0.101, -0.034, 0.125],
        [d * 0.085, -0.101, 0.142],
      ],
      0.008,
      6,
      lining
    );
  }
}

function head(m: Workshop, coat: Paint, hood: boolean) {
  // Neck pivot. The projecting brow, cheeks, fringe and lips stay legible in profile.
  m.drum(0, 0.014, 0, 0.071, 0.133, skin, 9);
  contour(
    m,
    0,
    0.029,
    skin,
    [
      [0.036, 0.031, 0.031, 0.054],
      [0.053, 0.072, 0.084, 0.025],
      [0.094, 0.102, 0.11, 0.009],
      [0.143, 0.125, 0.129, 0.005],
      [0.194, 0.129, 0.132],
      [0.267, 0.122, 0.112],
      [0.309, 0.061, 0.054],
    ],
    14
  );
  m.drum(0, 0.218, -0.022, 0.152, 0.195, hair, 12, 0.138, 0.98);
  m.drum(0, 0.32, -0.02, 0.095, 0.063, hair, 12, 0.156);
  for (const d of sides) {
    disc(m, d * 0.053, 0.175, 0.149, 0.019, 0.014, porcelain);
    disc(m, d * 0.053, 0.177, 0.156, 0.014, 0.011, hair);
    disc(m, d * 0.049, 0.181, 0.162, 0.005, 0.005, light);
    m.box(d * 0.061, 0.209, 0.15, 0.069, 0.012, 0.014, hair, d * 0.35, -d * 0.098);
    m.drum(d * 0.129, 0.148, 0.016, 0.026, 0.046, skin);
    m.beam([d * 0.13, 0.19, 0.097], [d * 0.109, 0.282, 0.105], 0.046, hair);
    m.addPipe(
      [
        [d * 0.019, 0.247, 0.139],
        [d * 0.041, 0.26, 0.132],
        [d * 0.065, 0.302, 0.102],
      ],
      0.029,
      7,
      hair
    );
  }
  m.drum(0, 0.139, 0.154, 0.009, 0.041, skin, 6, 0.021);
  m.box(0, 0.096, 0.15, 0.043, 0.008, 0.012, wine);
  if (hood) {
    rainHood(m, coat);
  } else if (coat === tide || coat === scarlet) {
    m.drum(0, 0.228, -0.156, 0.092, 0.169, hair, 10, 0.103);
    m.drum(0, 0.154, -0.158, 0.092, 0.03, brass, 10);
  }
}

function robotHead(m: Workshop, officer: boolean) {
  m.drum(0, 0.02, 0, 0.085, 0.153, steel, 10, 0.08);
  m.course(0, 0.043, 0, 0.37, 0.044, 0.346, 0.064, iron);
  m.course(0, 0.08, 0, 0.42, 0.203, 0.367, 0.075, officer ? uniform : porcelain);
  for (const d of sides) {
    const x = d * 0.098;
    disc(m, x, 0.164, 0.19, 0.059, 0.045, brass);
    disc(m, x, 0.164, 0.213, 0.05, 0.035, ink);
    disc(m, x, 0.164, 0.235, 0.032, 0.016, glass);
    disc(m, x - 0.008, 0.171, 0.247, 0.014, 0.012, officer ? amber : mint);
    m.addCylinder(d * 0.207, 0.177, -0.04, 0.05, 0.05, 0.041, 12, { ...iron, axis: 'x' });
  }
  uniformCap(m);
}

function torso(m: Workshop, coat: Paint, robot: boolean) {
  m.drum(0, 0.947, 0, 0.179, 0.32, coat, 10, 0.245, 0.74);
  m.drum(0, 1.242, 0, 0.238, 0.298, coat, 10, 0.181, 0.66);
  m.drum(0, 1.415, 0, 0.123, 0.07, coat, 10, 0.239, 0.68);
  m.drum(0, 1.082, 0, 0.194, 0.071, ink, 10, 0.213, 0.752);
  m.box(0, 1.078, 0.148, 0.081, 0.052, 0.019, brass);
  for (const d of sides) {
    m.box(d * 0.15, 0.994, 0.113, 0.098, 0.041, 0.026, coat, d * 0.49, d * 0.23);
    m.beam([d * 0.11, 1.438, 0.087], [d * 0.018, 1.302, 0.135], 0.047, robot ? ink : coat);
    for (let i = 0; i < 3; i++)
      disc(m, d * 0.064, 1.168 + i * 0.079, 0.128 + i * 0.005, 0.014, 0.019, robot ? brass : ink);
  }
  m.drum(0, 1.461, 0, 0.144, 0.064, robot ? iron : coat === tide ? wine : coat, 10);
  if (robot) {
    m.box(0.128, 1.32, 0.143, 0.075, 0.04, 0.02, brass);
    for (const d of sides) m.addCylinder(d * 0.223, 1.347, 0, 0.107, 0.102, 0.067, 10, { ...copper, axis: 'x' });
  }
}

function gloves(m: Workshop, robot: boolean, thumb = 1) {
  if (!robot) {
    contour(
      m,
      0,
      0,
      skin,
      [
        [-0.064, 0.029, 0.013],
        [-0.039, 0.052, 0.023],
        [0.012, 0.049, 0.032],
        [0.041, 0.037, 0.028],
        [0.069, 0.014, 0.015],
      ],
      9
    );
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 0.023,
        length = [0.108, 0.127, 0.122, 0.109][i];
      m.addPipe(
        [
          [x, -0.034, 0],
          [x * 1.051, -0.074, 0.003],
          [x * 1.09, -length + 0.014, 0.014],
          [x * 1.07, -length, 0.023],
        ],
        0.011,
        6,
        skin
      );
    }
    m.addPipe(
      [
        [thumb * 0.028, 0.019, 0.013],
        [thumb * 0.052, -0.002, 0.021],
        [thumb * 0.068, -0.047, 0.032],
      ],
      0.016,
      6,
      skin
    );
    return;
  }
  const p = brass;
  m.addBeveledBox(0, 0, 0, 0.111, 0.094, 0.059, 0.018, p);
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.025;
    m.box(x, -0.074, 0.002, 0.022, 0.061, 0.032, p);
    m.box(x, -0.116, 0.012, 0.02, 0.041 - Math.abs(x) * 0.32, 0.028, p, 0, 0, -0.37);
    disc(m, x, -0.047, 0.019, 0.011, 0.012, iron);
  }
  m.box(thumb * 0.062, -0.001, 0.024, 0.042, 0.077, 0.046, p, 0, 0.47 * thumb);
}

function cast(models: ModelMap) {
  const boot = new Workshop(),
    leg = new Workshop();
  boot.drum(0, -0.091, 0.039, 0.076, 0.037, ink, 14, 0.081, 1.832);
  contour(boot, 0, 0, uniform, [
    [-0.083, 0.076, 0.138, 0.041],
    [-0.051, 0.076, 0.136, 0.039],
    [-0.03, 0.071, 0.125, 0.035],
    [-0.009, 0.07, 0.091, 0.014],
    [0.037, 0.071, 0.073],
  ]);
  boot.drum(0, 0.047, 0, 0.084, 0.18, ink, 9, 0.07);
  boot.drum(0, 0.129, 0, 0.087, 0.028, iron, 9);
  contour(
    leg,
    0,
    0,
    uniform,
    [
      [-0.078, 0.09, 0.091],
      [0.028, 0.153, 0.165],
      [0.391, 0.192, 0.209],
      [0.65, 0.206, 0.215],
      [0.946, 0.18, 0.193],
      [1.033, 0.168, 0.179],
      [1.109, 0.089, 0.093],
    ],
    9
  );
  install(models, 'nineFarPalm', (m) => gloves(m, false, -1));
  install(models, 'nineFarClaw', (m) => gloves(m, true, -1));
  models.nineBoot = boot.model('nineBoot');
  models.nineLeg = leg.model('nineLeg');
  for (const [role, coat, scale, robot] of [
    ['Boy', yolk, 0.659, false],
    ['Mother', tide, 0.978, false],
    ['Girl', scarlet, 0.624, false],
    ['Father', iron, 1.03, false],
    ['Porter', copper, 1, false],
    ['Daughter', scarlet, 0.975, false],
    ['Driver', uniform, 0.974, true],
    ['Signal', uniform, 1, true],
  ] as const) {
    const body = new Workshop(),
      face = new Workshop(),
      sleeve = new Workshop(),
      hand = new Workshop();
    torso(body, coat, robot);
    if (robot) robotHead(face, role === 'Signal');
    else head(face, coat, scale < 0.8);
    if (robot) {
      sleeve.drum(0, 0.52, 0, 0.272, 1.085, coat, 10, 0.181);
      sleeve.drum(0, 0.089, 0, 0.249, 0.112, brass, 10);
      sleeve.drum(0, 0.852, 0, 0.276, 0.067, iron);
    } else {
      contour(
        sleeve,
        0,
        0,
        coat,
        [
          [-0.075, 0.079, 0.079],
          [0.039, 0.193, 0.196],
          [0.144, 0.206, 0.211],
          [0.233, 0.195, 0.222],
          [0.447, 0.23, 0.237],
          [0.822, 0.24, 0.237],
          [0.984, 0.224, 0.232],
          [1.13, 0.143, 0.145],
          [1.177, 0, 0],
        ],
        9
      );
      sleeve.drum(0, 0.091, 0, 0.208, 0.067, coat === yolk ? brass : coat, 10);
    }
    gloves(hand, robot);
    const name = 'nine' + role;
    for (const [suffix, part] of Object.entries({ Body: body, Head: face, Arm: sleeve, Hand: hand })) {
      models[name + suffix] = part.model(name + suffix);
    }
    // One draw call for the static members of the queue.
    const whole = new Workshop();
    whole.merge(body);
    whole.merge(face, 0, 1.478, 0);
    for (const d of sides) {
      whole.merge(boot, d * 0.114, 0.11, 0);
      whole.merge(leg, d * 0.114, 0.11, 0, 0, 0, 0, 0.428, 0.83, 0.428);
      whole.merge(sleeve, d * 0.264, 0.752, 0, 0, 0, 0, 0.305, 0.603, 0.305);
      whole.merge(hand, d * 0.264, 0.726, 0, 0, -d * 1.514, 0);
    }
    install(models, name, (m) => m.merge(whole, { scale }));
  }
  install(models, 'nineSwimmer', (m) => {
    headAbove(m);
    m.drum(0, 1.198, 0, 0.207, 0.35, uniform, 10, 0.149, 0.7);
    m.drum(0, 0.952, 0, 0.156, 0.196, uniform, 10, 0.198, 0.72);
    for (const d of sides) {
      const x = d * 0.098;
      contour(m, x, 0, skin, [
        [0.038, 0.042, 0.045],
        [0.124, 0.034, 0.036],
        [0.233, 0.047, 0.056, -0.011],
        [0.314, 0.058, 0.071, -0.014],
        [0.412, 0.048, 0.049],
        [0.477, 0.055, 0.062, 0.018],
        [0.518, 0.053, 0.061, 0.012],
        [0.664, 0.077, 0.079],
        [0.796, 0.092, 0.106, -0.007],
        [0.895, 0.091, 0.118],
      ]);
      contour(m, x, 0, skin, [
        [0, 0.041, 0.108, 0.059],
        [0.017, 0.058, 0.115, 0.054],
        [0.041, 0.052, 0.098, 0.043],
        [0.065, 0.043, 0.06, 0.01],
        [0.096, 0.036, 0.042],
      ]);
      for (let i = 0; i < 5; i++)
        m.drum(x + d * (i - 2) * 0.018, 0.017, 0.157 - i * 0.004, 0.009, 0.025, skin, 6, 0.012, 1.87);
      m.addPipe(
        [
          [d * 0.172, 1.34, 0],
          [d * 0.243, 1.05, -0.055],
          [d * 0.233, 0.78, 0.034],
        ],
        0.05,
        8,
        skin
      );
      const hand = new Workshop();
      gloves(hand, false, -d);
      m.merge(hand, d * 0.233, 0.778, 0.033, 0, d * 1.57, 0, 0.848, 0.848, 0.848);
      m.beam([d * 0.117, 1.322, 0], [d * 0.115, 1.423, 0], 0.073, uniform);
      disc(m, d * 0.065, 1.588, 0.141, 0.05, 0.045, brass);
      disc(m, d * 0.065, 1.588, 0.161, 0.04, 0.022, glass);
    }
  });
}

function headAbove(m: Workshop) {
  const face = new Workshop();
  head(face, tide, false);
  m.merge(face, 0, 1.41, 0, 0.107);
}

function bell(m: Workshop) {
  m.drum(0, 0.018, 0, 0.126, 0.036, brass, 16, 0.16);
  m.drum(0, 0.101, 0, 0.078, 0.134, copper, 16, 0.128);
  m.drum(0, 0.177, 0, 0.079, 0.022, brass, 16, 0.093);
  m.drum(0, 0.213, 0, 0.027, 0.057, brass, 12, 0.075);
  m.drum(0, -0.016, 0, 0.028, 0.066, iron);
}

function cabin(m: Workshop) {
  // Open window apertures and a continuous aisle. Sliding leaves overlap
  // the outside of the carriage when the driver opens the doors.
  m.course(0, 0.24, 0, 10.76, 0.28, 2.49, 0.3, iron);
  m.course(0, 0.512, 0, 11, 0.089, 2.81, 0.28, cedar);
  for (let i = -5; i <= 5; i++) m.box(0, 0.608, i * 0.235, 10.52, 0.012, 0.019, iron);
  m.course(0, 2.898, 0, 11, 0.204, 2.808, 0.299, tide);
  m.addBeveledBox(0, 3.144, 0, 11.125, 0.193, 2.884, 0.082, porcelain);
  m.box(0, 2.89, 0, 10.51, 0.088, 2.55, cedar);
  for (let i = -2; i <= 2; i++) {
    m.drum(i * 1.91, 2.819, 0, 0.219, 0.082, ink, 12);
    m.drum(i * 1.91, 2.754, 0, 0.191, 0.062, light, 12, 0.14);
  }
  for (const d of sides) {
    m.box(0, 2.779, d * 1.362, 10.49, 0.25, 0.09, tide);
    for (const [a, b] of [
      [-5.23, 0],
      [1.6, 5.23],
    ]) {
      const cx = (a + b) / 2,
        w = b - a;
      m.box(cx, 0.963, d * 1.338, w, 0.76, 0.113, tide);
      m.box(cx, 1.36, d * 1.345, w, 0.152, 0.129, porcelain);
      m.box(cx, 1.452, d * 1.344, w, 0.041, 0.155, brass);
      for (let j = 0; j < 10; j++) m.box(a + ((j + 0.5) * w) / 10, 0.735, d * 1.403, 0.033, 0.032, 0.025, copper);
    }
    for (const x of [-5.16, -3.91, -2.63, -1.34, 0, 1.6, 3.24, 4.36, 5.17]) {
      m.box(x, 2.015, d * 1.344, 0.117, 1.396, 0.118, tide);
      m.box(x, 2.021, d * 1.407, 0.033, 1.313, 0.02, brass);
      m.box(x, 2.018, d * 1.276, 0.047, 1.229, 0.023, cedar);
    }
    // Cantilever benches, luggage racks and leather hand straps.
    for (const x of [-4.63, -3.77, -2.91, -2.05, -1.19, 2.02, 2.865]) {
      m.addBeveledBox(x, 1.028, d * 0.962, 0.843, 0.154, 0.578, 0.057, blue);
      m.addBeveledBox(x, 1.324, d * 1.224, 0.837, 0.551, 0.132, 0.04, uniform);
      m.box(x, 0.807, d * 0.999, 0.123, 0.307, 0.118, steel);
      if (x > 0) continue;
      m.beam([x, 2.379, d * 1.289], [x, 2.379, d * 0.756], 0.026, brass);
      m.box(x, 2.334, d * 0.453, 0.046, 0.242, 0.023, cedar);
      m.box(x, 2.214, d * 0.453, 0.156, 0.034, 0.053, iron);
    }
    for (const z of [0.456, 0.75, 0.97, 1.23])
      m.box(-2.954, z === 0.456 ? 2.457 : 2.396, d * z, 4.36, 0.049, 0.046, brass);
    for (const x of [-4.82, -0.63, 3.297]) m.drum(x, 1.752, d * 0.559, 0.034, 2.264, brass, 8);
    const x = d * 5.41;
    m.box(x, 0.968, 0, 0.146, 0.801, 2.24, tide);
    m.box(x, 1.365, 0, 0.161, 0.141, 2.246, porcelain);
    m.box(x, 2.784, 0, 0.169, 0.315, 2.231, tide);
    m.box(x, 2, 0, 0.077, 1.277, 0.064, ink);
    m.box(x, 0.456, 0, 0.215, 0.158, 2.757, ink);
    for (const side of sides) {
      m.box(5.302 * d, 1.787, 1.234 * side, 0.152, 2.404, 0.417, tide, side * d * 0.77);
      m.addCylinder(5.506 * d, 0.941, 0.746 * side, 0.196, 0.196, 0.098, 14, { ...ink, axis: 'x' });
      m.addCylinder(5.561 * d, 0.941, 0.746 * side, 0.147, 0.147, 0.064, 14, {
        ...(d > 0 ? light : scarlet),
        axis: 'x',
      });
      for (const off of [-0.591, 0.589]) {
        const ax = 3.454 * d + off;
        disc(m, ax, 0.393, side * 1.138, 0.384, 0.231, ink);
        disc(m, ax, 0.393, side * 1.261, 0.249, 0.058, steel);
        disc(m, ax, 0.393, side * 1.302, 0.122, 0.094, iron);
      }
    }
    m.box(-1.94, 2.105, d * 1.406, 0.72, 0.812, 0.05, ink);
    for (const h of [-0.258, 0, 0.258]) m.box(-1.94, 2.105 + h, d * 1.443, 0.361, 0.065, 0.029, amber);
    for (const k of sides)
      m.box(-1.94 + k * d * 0.163, k === d ? 2.105 : 2.234, d * 1.443, 0.065, k === d ? 0.514 : 0.245, 0.029, amber);
    m.vent(d * 3.29, 3.241, 0, 1.441, 1.756);
    m.beam([0.36, 3.24, d * 0.331], [1.471, 3.935, d * 0.331], 0.081, iron);
    m.beam([1.471, 3.935, d * 0.331], [-0.201, 4.412, d * 0.331], 0.058, copper);
  }
  m.box(-0.201, 4.425, 0, 0.126, 0.083, 1.236, ink);
  m.box(5.053, 1.215, 0, 0.7, 0.35, 2.328, cedar);
  m.box(5.063, 1.406, 0, 0.715, 0.055, 2.342, iron);
  for (let i = -2; i <= 2; i++) {
    const z = i * 0.374;
    m.drum(5.125, 1.46, z, 0.164, 0.102, ink, 14);
    m.drum(5.125, 1.523, z, 0.126, 0.031, amber, 14);
    m.box(5.125, 1.545, z, 0.181, 0.016, 0.017, ink, i * 0.76);
  }
}

function carParts(models: ModelMap) {
  const car = new Workshop(),
    door = new Workshop(),
    chime = new Workshop();
  cabin(car);
  bell(chime);
  models.nineBell = chime.model('nineBell');
  door.box(0, 1.63, 0, 0.789, 2.059, 0.066, brass);
  door.box(0, 1.103, 0, 0.628, 0.767, 0.079, copper);
  door.box(0, 2.014, 0, 0.649, 0.95, 0.081, ink);
  door.box(0, 2.014, 0, 0.573, 0.887, 0.094, glass);
  for (const d of sides) door.box(0.325 * d, 1.659, 0, 0.041, 1.897, 0.114, iron);
  for (const d of sides) car.merge(door, 0.8 + d * 0.4, 0, -1.425);
  car.merge(chime, 4.621, 3.396, 0.558);
  car.box(4.825, 3.457, 0.558, 0.059, 0.431, 0.061, iron);
  car.box(4.722, 3.647, 0.558, 0.24, 0.045, 0.056, iron);
  models.nineDoor = door.model('nineDoor');
  models.nineCabin = car.model('nineCabin');
  for (const d of sides) car.merge(door, 0.8 + d * 0.4, 0, 1.425);
  models.nineTram = car.model('nineTram');
  install(models, 'nineChair', (m) => {
    m.course(0, 0.444, 0, 0.472, 0.052, 0.457, 0.058, cedar);
    for (const d of sides) for (const k of sides) m.box(d * 0.181, 0.22, k * 0.173, 0.044, 0.469, 0.046, cedar);
    for (let j = -2; j <= 2; j++) m.box(j * 0.089, 0.719, -0.203, 0.034, 0.46, 0.033, cedar);
    m.box(0, 0.954, -0.198, 0.456, 0.063, 0.046, cedar);
  });
  install(models, 'nineCase', (m) => {
    m.addBeveledBox(0, 0.223, 0, 0.53, 0.447, 0.24, 0.039, cedar);
    for (const d of sides) m.box(d * 0.17, 0.225, 0, 0.041, 0.462, 0.248, brass);
    m.box(0, 0.479, 0, 0.19, 0.058, 0.053, ink);
  });
  install(models, 'nineCap', (m) => {
    m.drum(0, 0.014, 0, 0.134, 0.025, wine, 14, 0.143, 0.82);
    m.drum(0, 0.053, 0, 0.111, 0.071, scarlet, 14, 0.141, 0.82);
    m.drum(0, 0.101, 0, 0.045, 0.037, scarlet, 14, 0.111, 0.82);
    m.box(-0.019, 0.101, 0, 0.135, 0.023, 0.01, yolk);
  });
  install(models, 'nineMirror', (m) => {
    m.box(0, 0.126, 0, 0.042, 0.251, 0.04, brass);
    m.addBeveledBox(0, 0.291, 0, 0.477, 0.247, 0.052, 0.021, brass);
    m.box(0, 0.291, 0.028, 0.43, 0.204, 0.016, blue);
    for (const d of sides) m.box(d * 0.101, 0.291, 0.038, 0.022, 0.199, 0.005, porcelain, 0, -0.398);
  });
  install(models, 'nineLever', (m) => {
    m.drum(0, 0.198, 0, 0.023, 0.376, brass, 8, 0.04);
    m.addCylinder(0, 0.406, 0, 0.042, 0.042, 0.245, 10, { ...cedar, axis: 'z' });
  });
}

function waterfront(models: ModelMap) {
  install(models, 'ninePier', (m) => {
    m.course(0, -0.18, 0, 9.995, 0.687, 5.992, 0.083, iron);
    for (let k = 0; k < 5; k++) m.box(-4 + k * 2, 0.55, 0, 1.98, 0.101, 5.986, concrete);
    for (const d of sides) {
      m.box(0, 0.612, d * 2.737, 9.99, 0.022, 0.147, brass);
      for (let k = -4; k <= 4; k++) m.box(k, 0.611, d * 2.936, 0.444, 0.023, 0.051, porcelain);
    }
  });
  install(models, 'nineRails', (m) => {
    for (let k = -5; k < 5; k++) m.box(k + 0.5, 0, 0, 0.273, 0.097, 2.688, cedar);
    for (const d of sides) m.box(0, 0.094, d * 1.129, 10, 0.124, 0.132, steel);
    m.box(0, 4.619, 0, 10, 0.068, 0.067, ink);
  });
  install(models, 'nineGantry', (m) => {
    m.course(0, -0.257, 0, 9.5, 1.036, 7.3, 0.451, iron);
    m.drum(0, 0.708, 0, 2.871, 0.193, concrete, 18, 3.246);
    for (const d of sides) {
      const z = 1.043 * d;
      for (const x of [3.18, 4.34]) m.box(x, 6.334, z, 0.188, 11.423, 0.222, steel);
      for (let k = 0; k < 8; k++) {
        const y = 0.83 + k * 1.303;
        m.beam([3.18, y, z], [4.34, y + 1.3, z], 0.096, copper);
        m.beam([4.34, y, z], [3.18, y + 1.3, z], 0.096, copper);
        m.box(3.76, y, z, 1.542, 0.15, 0.225, iron);
        m.box(3.84, y + 0.119, z, 0.929, 0.086, 0.267, amber);
      }
      m.box(3.76, 12.019, z, 1.65, 0.213, 0.323, brass);
      m.drum(3.25, 12.247, z, 0.098, 0.214, beacon);
    }
    m.box(3.784, 6.151, 0, 0.852, 11.236, 1.184, uniform);
    for (const y of [5.613, 8.086, 10.508]) {
      m.box(2.88, y, 0, 1.883, 0.627, 0.852, porcelain);
      m.box(2.88, y, 0, 1.837, 0.355, 0.881, glass);
      for (let i = 0; i < 4; i++) m.box(2 + i * 0.463, y, 0, 0.061, 0.719, 0.947, steel);
    }
  });
  install(models, 'ninePlume', (m) => {
    m.drum(0, -2.616, 0, 0.747, 5.239, paint([1, 0.43, 0.128], 0.864), 12, 0.027);
    m.drum(0, -1.314, 0, 0.937, 2.636, light, 12, 0.311);
    for (let j = 0; j < 8; j++) {
      const a = (j * tau) / 8;
      m.drum(Math.sin(a) * 0.687, -1.616, Math.cos(a) * 0.687, 0.273, 3.233, amber, 6, 0.02);
    }
  });
  install(models, 'nineMist', (m) => {
    for (let j = 0; j < 11; j++) {
      const a = (j * tau) / 11,
        r = 0.496 + 0.124 * Math.sin(j * 7);
      m.addCylinder(0.606 * Math.cos(a), r * 0.386, 0.605 * Math.sin(a), r * 0.513, r, r, 7, {
        ...chalk,
        rot: [0.28, a, 0.483],
      });
    }
  });
  install(models, 'nineGate', (m) => {
    m.box(0, 1.61, 0, 11.7, 3.372, 1.99, iron);
    m.box(0, 3.35, 0, 11.91, 0.296, 2.235, concrete);
    for (let k = -5; k <= 5; k++) {
      m.box(k, 1.683, 0, 0.152, 3.3, 2.22, steel);
      m.box(k, 3.512, 0, 0.549, 0.05, 2.283, brass);
      m.box(k, 2.459, 0, 0.233, 0.095, 2.283, amber);
    }
    for (const d of sides) {
      m.drum(d * 5.496, 1.948, 0, 0.891, 3.972, copper, 12);
      m.drum(d * 5.496, 3.819, 0, 0.921, 0.138, ink, 12);
      m.mast(d * 5.496, 4, 0, 1.829);
    }
  });
  install(models, 'nineArch', (m) => {
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 16,
        b = ((i + 1) * Math.PI) / 16;
      m.beam([0, Math.sin(a) * 5, Math.cos(a) * 5], [0, Math.sin(b) * 5, Math.cos(b) * 5], 0.298, steel);
    }
    for (const d of sides) m.box(0, 2.533, d * 4.106, 0.387, 0.512, 0.39, amber);
  });
}

function baths(models: ModelMap) {
  install(models, 'ninePool', (m) => {
    // The same white lane stripes are seen from above after the flood.
    m.box(0, 0.187, 0, 21, 0.368, 9.012, enamel);
    for (const d of sides) {
      m.box(0, 0.38, d * 1.686, 19.981, 0.045, 0.211, chalk);
      m.box(0, 0.504, d * 4.237, 21, 0.992, 0.487, porcelain);
      m.box(0, 0.793, d * 4.223, 21, 0.076, 0.565, blue);
      m.box(d * 10.671, 0.457, 0, 1.276, 1, 9.021, porcelain);
      for (let j = -10; j <= 10; j++) m.box(j, 0.701, d * 4.227, 0.022, 0.614, 0.54, steel);
      for (let j = -4; j <= 4; j++) m.box(10.012 * d, 0.672, j, 0.038, 0.545, 0.03, steel);
      m.addPipe(
        [
          [9.557, 0.384, 0.412 * d],
          [9.557, 1.168, d * 0.412],
          [9.774, 1.486, d * 0.412],
          [10.189, 1.486, d * 0.412],
          [10.463, 1.236, d * 0.412],
          [10.463, 0.93, d * 0.412],
        ],
        0.041,
        7,
        steel
      );
    }
    for (let j = 0; j < 3; j++) m.box(9.558, 0.455 + j * 0.263, 0, 0.111, 0.05, 0.881, steel);
  });
  install(models, 'nineBoard', (m) => {
    m.box(-8, 2.808, 0, 4.986, 0.198, 0.92, porcelain);
    m.box(-8, 2.91, 0, 4.974, 0.037, 0.879, enamel);
    m.box(-9.198, 1.555, 0, 0.545, 2.373, 0.72, blue);
    for (const d of sides) {
      m.box(-10.565, 2.235, d * 0.415, 0.062, 2.914, 0.058, steel);
      m.beam([-10.565, 3.667, d * 0.415], [-8.971, 3.667, d * 0.415], 0.049, steel);
    }
    for (let j = 0; j < 7; j++) m.box(-10.57, 1.112 + j * 0.294, 0, 0.124, 0.038, 0.812, steel);
  });
  install(models, 'nineTiles', (m) => {
    // Vaulted clerestory above the baths, open at eye level.
    m.box(0, 1.436, 0, 4.002, 2.853, 0.368, porcelain);
    for (let k = 0; k < 8; k++) m.box(0, 0.345 + k * 0.31, 0, 4, 0.02, 0.386, steel);
    for (const d of sides) {
      m.box(d * 1.921, 3.684, 0, 0.161, 7.33, 0.563, uniform);
      m.box(d * 0.917, 4.515, 0, 0.051, 3.642, 0.153, iron);
      m.beam([d * 1.91, 5.146, 0], [d * 1.408, 6.143, 0], 0.207, steel);
      m.beam([d * 1.418, 6.145, 0], [d * 0.656, 6.582, 0], 0.213, steel);
    }
    m.box(0, 6.584, 0, 1.318, 0.218, 0.243, steel);
    m.box(0, 7.192, 0, 4.014, 1.002, 0.52, tide);
    m.box(0, 2.862, 0, 4.02, 0.116, 0.691, blue);
  });
}

function ticketing(models: ModelMap) {
  install(models, 'nineTicket', (m) => {
    m.box(0, 0, 0, 0.46, 0.008, 0.2, porcelain);
    m.box(0, 0.005, 0.069, 0.433, 0.003, 0.009, blue);
    m.box(0.157, 0.005, -0.025, 0.093, 0.003, 0.047, blue);
    for (let i = 0; i < 8; i++) {
      m.drum(-0.096 + 0.041 * i, 0.006, 0.029, 0.011, 0.003, ink, 10);
      m.box(-0.093 + 0.025 * i, 0.006, -0.023, 0.014, 0.003, 0.034, steel);
    }
    mark(m, -0.164, 0.006, 0, ink);
  });
  install(models, 'ninePunch', (m) => {
    m.box(0, 0.146, 0, 0.587, 0.29, 0.449, wine);
    m.box(0, 0.321, 0.088, 0.639, 0.062, 0.615, iron);
    m.box(0, 0.543, -0.122, 0.59, 0.391, 0.198, uniform);
    for (const d of sides) {
      m.box(d * 0.263, 0.558, 0.096, 0.063, 0.431, 0.263, copper);
      m.addCylinder(d * 0.175, 0.582, 0.051, 0.093, 0.093, 0.045, 14, { ...ink, axis: 'x' });
    }
    m.box(0, 0.768, 0, 0.673, 0.087, 0.523, brass);
    m.addCylinder(0, 0.596, 0.076, 0.076, 0.076, 0.363, 14, { ...cedar, axis: 'x' });
    for (let i = 0; i < 12; i++)
      m.drum(0.174 * Math.sin(i * 7), 0.36, 0.121 + 0.08 * Math.cos(i * 4), 0.014, 0.012, porcelain);
  });
  install(models, 'nineFeed', (m) => {
    m.addCylinder(0, 0, 0, 0.043, 0.043, 0.462, 10, { ...steel, axis: 'x' });
    for (let i = -4; i <= 4; i++)
      for (let k = 0; k < 6; k++) m.box(i * 0.049, 0, 0, 0.038, 0.127, 0.014, brass, 0, 0, (k * Math.PI) / 6);
  });
  install(models, 'nineDial', (m) => {
    disc(m, 0, 0, 0, 0.501, 0.125, ink);
    disc(m, 0, 0, 0.066, 0.469, 0.049, brass);
    disc(m, 0, 0, 0.092, 0.438, 0.035, light);
    for (let k = 0; k < 12; k++) {
      const a = (k * tau) / 12;
      m.box(0.369 * Math.sin(a), 0.369 * Math.cos(a), 0.118, 0.023, 0.082, 0.014, ink, 0, -a);
    }
  });
}

function mark(m: Workshop, x: number, y: number, z: number, p: Paint) {
  m.box(x, y, z + 0.029, 0.086, 0.003, 0.013, p);
  m.box(x, y, z - 0.002, 0.053, 0.003, 0.056, p);
  m.drum(x, y, -0.029 + z, 0.026, 0.003, p, 12);
  m.drum(x, y, 0.038 + z, 0.011, 0.003, p, 10);
}

function vehicles(models: ModelMap) {
  for (const [name, p] of [
    ['Tow', copper],
    ['Pickup', scarlet],
    ['Buggy', leaf],
    ['Coupe', porcelain],
  ] as const) {
    const hover = name === 'Coupe',
      tow = name === 'Tow',
      buggy = name === 'Buggy';
    const top = hover ? 1.379 : buggy ? 1.51 : 1.793;
    install(models, 'nine' + name, (m) => {
      m.course(0, 0.406, 0, 1.713, 0.452, 4, 0.352, ink);
      m.course(0, 0.654, 0, 1.889, 0.338, 4.165, hover ? 0.645 : 0.229, p);
      m.course(0, 0.983, 0.359, 1.501, top - 0.983, 1.861, 0.367, glass);
      m.course(0, top, 0.264, 1.546, 0.086, 1.883, 0.35, p);
      for (const d of sides) {
        m.box(d * 0.567, 0.925, 2.041, 0.471, 0.106, 0.097, light);
        m.beam([0.645 * d, 0.978, 1.359], [0.625 * d, top, 1.025], 0.091, p);
        m.box(0.803 * d, 1.019, -1.297, 0.228, 0.369, 1.284, p);
        if (hover) {
          m.box(d * 0.917, 0.598, 0, 0.185, 0.14, 2.709, mint);
          m.beam([d * 0.882, 0.962, -1.874], [d * 1.141, 1.378, -2.213], 0.152, brass);
        } else
          for (const z of tow ? [-1.497, -0.589, 1.361] : [-1.406, 1.359]) {
            m.addCylinder(d * 0.913, 0.453, z, 0.45, 0.45, 0.353, 12, { ...ink, axis: 'x' });
            m.addCylinder(d * 1.093, 0.453, z, 0.236, 0.236, 0.064, 10, { ...steel, axis: 'x' });
            m.box(d * 0.917, 0.94, z, 0.407, 0.111, 0.798, iron);
          }
      }
      if (tow) {
        m.beam([0, 0.884, -0.857], [0, 2.779, -2.374], 0.344, brass);
        m.box(0, 2.113, -2.361, 0.057, 1.426, 0.057, ink);
        m.box(0, 1.405, -2.354, 0.269, 0.257, 0.218, steel);
        m.box(0, 1.943, 0.308, 1.118, 0.142, 0.197, amber);
      }
    });
  }
}

function globe(m: Workshop) {
  // Polar cap, broken cloud bands and a thin lit terminator on a closed sphere.
  const point = (a: number, b: number) => [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)] as const;
  const ocean = paint([0.027, 0.138, 0.271], 0.19),
    cloud = paint([0.41, 0.611, 0.733], 0.131);
  for (let i = 0; i < 64; i++)
    for (let j = -16; j < 16; j++) {
      const a = (i * tau) / 64,
        b = (j * tau) / 64,
        delta = tau / 64;
      const w = Math.sin(a * 7 + j * 0.624) + Math.cos(j * 1.732 + a * 1.344) + Math.sin(a * 3 + b * 17);
      const shade = Math.abs(j) > 12 + Math.sin(a * 5) ? chalk : w > 1.08 ? cloud : w > 0.541 ? blue : ocean;
      m.addQuad(point(a, b), point(a + delta, b), point(a + delta, b + delta), point(a, b + delta), shade, point(a, b));
    }
}

export function prologueModels(models: ModelMap) {
  cast(models);
  carParts(models);
  waterfront(models);
  baths(models);
  ticketing(models);
  vehicles(models);
  install(models, 'ninePlanet', globe);
  install(models, 'nineBerths', passengerDecks);
  install(models, 'nineCrest', foamCrest);
  install(models, 'nineViaduct', elevatedLine);
  install(models, 'nineTunnel', tunnel);
}

// Pressure doors and rows of berth windows fit the native orbital vehicle.
// Kept separate so the two departures share exactly the in-game flight hull.
function passengerDecks(m: Workshop) {
  m.addBeveledBox(0, 1.52, -0.445, 0.401, 0.421, 0.038, 0.017, iron);
  m.box(0, 1.517, -0.469, 0.349, 0.382, 0.018, steel);
  for (let i = 0; i < 5; i++) {
    m.box(0, 1.36 + 0.07 * i, -0.481, 0.326, 0.011, 0.014, ink);
    m.box(0.111, 1.393 + 0.067 * i, -0.486, 0.032, 0.023, 0.014, light);
  }
  for (const h of [0.451, 0.71, 1.096, 1.48, 1.801]) {
    m.drum(0, h, 0, 0.425, 0.026, h === 1.801 ? brass : steel, 12);
    if (h < 0.7 || h > 1.6) continue;
    for (let j = 0; j < 18; j++) {
      const a = (j * tau) / 18;
      m.box(0.422 * Math.sin(a), h + 0.096, 0.422 * Math.cos(a), 0.115, 0.079, 0.039, ink, a);
      m.box(0.448 * Math.sin(a), h + 0.097, 0.448 * Math.cos(a), 0.069, 0.036, 0.013, j % 3 ? light : mint, a);
    }
  }
  for (let i = 0; i < 7; i++) {
    const a = (tau * i) / 7;
    const x = 0.263 * Math.sin(a),
      z = 0.263 * Math.cos(a);
    m.drum(x, 0.039, z, 0.063, 0.093, iron, 10, 0.095);
    m.drum(x, 0.001, z, 0.091, 0.011, amber, 10);
  }
}

function foamCrest(m: Workshop) {
  const strip = (a: number, b: number, k: number) => {
    const x = (i: number) => i * 0.47;
    const h = (i: number) => 0.93 * Math.exp(-0.233 * i * i);
    const surf = paint([0.035, 0.415 + k * 0.226, 0.607 + k * 0.178], 0.098);
    m.addQuad([x(a), h(a), 3.987], [x(b), h(b), 3.987], [x(b), h(b), -3.987], [x(a), h(a), -3.987], surf, [0, 1, 0]);
  };
  for (let i = -6; i < 6; i++) strip(i, i + 1, Math.exp(-0.166 * i * i));
  for (let k = -10; k <= 10; k++) {
    const x = 0.088 + 0.117 * Math.cos(k);
    m.box(x, 0.931 + 0.024 * Math.cos(k * 2), k * 0.379, 0.164, 0.048, 0.412, chalk, 0.11 * Math.cos(k));
  }
}

// Both railheads, the pickup wire and the wheelbase follow one centreline.
// The break into the bend is beyond the bath windows, clear of their piers.
function elevatedLine(m: Workshop) {
  for (let i = -24; i <= 24; i++) {
    const angle = (Math.sign(i) * Math.max(0, Math.abs(i) - 11)) / 15;
    const x = i >= -11 && i <= 11 ? i : Math.sign(i) * 11 + 15 * Math.sin(angle);
    const z = 15 * (Math.cos(angle) - 1);
    const c = Math.cos(angle),
      sn = Math.sin(angle);
    m.box(x, -0.16, z, 1.151, 0.309, 3.541, iron, angle);
    if (i % 5 === 0) {
      m.box(x, -1.304, z, 0.496, 2.245, 2.316, concrete, angle);
      m.box(x, -0.548, z, 0.557, 0.517, 3.57, steel, angle);
    }
    m.box(x, -0.002, z, 0.258, 0.107, 2.589, cedar, angle);
    m.box(x, 4.619, z, 1.045, 0.056, 0.063, ink, angle);
    for (const d of sides) {
      m.box(x + sn * d * 1.129, 0.093, z + c * d * 1.129, 1.093, 0.114, 0.125, steel, angle);
      m.box(x + sn * d * 1.761, -0.14, z + c * d * 1.761, 0.371, 0.076, 0.059, i % 4 ? brass : amber, angle);
    }
  }
}

function tunnel(m: Workshop) {
  for (let i = 0; i < 32; i++) {
    const a = ((i + 0.5) * Math.PI) / 32;
    m.box(0, Math.sin(a) * 5.153, Math.cos(a) * 5.153, 29.017, 0.528, 0.18, i % 4 ? uniform : iron, 0, 0, -a);
  }
  for (const d of sides) {
    m.box(0, 0.642, d * 4.351, 28.889, 1.258, 1.247, iron);
    m.box(0, 1.289, d * 3.836, 28.886, 0.063, 0.051, amber);
    for (let i = -4; i <= 4; i++) m.box(i * 3.04, 3.226, d * 3.77, 2.327, 0.061, 0.061, i % 3 ? copper : amber);
  }
}
