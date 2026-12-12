import type { CpuMesh, ModelMap } from '../../models.js';
import {
  Workshop,
  type Paint,
  install,
  ink,
  iron,
  steel,
  porcelain,
  concrete,
  brass,
  copper,
  hull,
  trim,
  primary,
  secondary,
  glass,
  blue,
  amber,
  light,
  beacon,
} from '../workshop.js';
import { both, rearWindows, marquee, ochre, vermilion, polar, shell, shutter, shop, sky, jade } from './details.js';

function container(m: Workshop, x: number, y: number, z: number, paint: Paint, yaw = 0) {
  const box = new Workshop();
  box.box(0, 0.252, 0, 1.195, 0.504, 0.569, paint);
  for (const s of both) {
    box.box(s * 0.538, 0.25, 0, 0.053, 0.543, 0.592, iron);
    box.plate(s * 0.369, 0.367, 0.288, 0.144, 0.078, porcelain);
  }
  for (let j = -4; j <= 4; j++) {
    const u = j * 0.104;
    box.plate(u, 0.214, 0.287, 0.028, 0.248, iron);
    box.addQuad(
      [u + 0.014, 0.093, -0.287],
      [u - 0.014, 0.093, -0.287],
      [u - 0.014, 0.419, -0.287],
      [u + 0.014, 0.419, -0.287],
      iron
    );
    box.plate(u, 0.507, 0, 0.032, 0.424, iron, true);
  }
  box.box(0.598, 0.254, 0, 0.027, 0.427, 0.459, steel);
  for (const s of both) box.box(0.617, 0.258, s * 0.117, 0.021, 0.389, 0.038, ink);
  m.merge(box, x, y, z, 0, yaw);
}

function yard(m: Workshop, cold: boolean) {
  m.foot(3, 2.25);
  for (let i = -2; i <= 2; i++) m.plate(i * 0.516, 0.174, 0.895, 0.335, 0.055, brass, true);
  container(m, -0.683, 0.183, 0.386, cold ? blue : vermilion);
  container(m, -0.683, 0.183, -0.36, cold ? porcelain : hull);
  container(m, -0.663, 0.716, -0.32, cold ? jade : ochre, 0.061);
  if (cold) {
    container(m, 0.684, 0.183, -0.41, steel);
    m.course(0.684, 0.175, 0.309, 1.166, 0.569, 0.653, 0.079, porcelain);
    m.vent(0.682, 0.745, 0.312, 0.867, 0.464);
    m.box(0.684, 0.538, 0.637, 0.897, 0.083, 0.044, primary);
    container(m, -0.672, 1.25, -0.33, blue);
  } else {
    container(m, 0.662, 0.183, 0.074, porcelain, 1.571);
    container(m, 0.662, 0.719, 0.071, blue, 1.612);
  }
  m.mast(1.217, 0.164, -0.819, 1.6, secondary);
}

function station(m: Workshop, raised: boolean) {
  m.foot(3.32, 2.15);
  const base = raised ? 1.623 : 0.337;
  if (raised) {
    for (const x of [-1.16, 1.16]) {
      m.box(x, 0.782, 0, 0.192, 1.233, 0.733, steel);
      for (const s of both) m.beam([x, 0.702, s * 0.266], [x, 1.465, s * 0.69], 0.147, trim);
    }
    marquee(m, 0, 1.5, 0.825, 2.8, 0.18, primary);
    for (let j = 0; j < 7; j++)
      m.box(-0.709 + j * 0.209, 0.258 + j * 0.09, 0.233, 0.222, 0.17 + j * 0.18, 0.49, concrete);
  }
  m.course(0, base - 0.174, 0, 3.239, 0.174, 1.559, 0.125, hull);
  for (const s of both) {
    m.box(0, base + 0.024, s * 0.246, 3.21, 0.055, 0.072, iron);
    m.box(0, base + 0.024, s * 0.709, 3.008, 0.049, 0.078, primary);
    for (const x of [-1.187, 1.187]) {
      const height = raised ? 0.862 : 1.504;
      m.box(x, base + height * 0.5, s * 0.613, 0.101, height, 0.094, trim);
      m.beam([x, base + 0.456, s * 0.61], [x, base + (raised ? 0.91 : 1.339), s * 0.754], 0.072, iron);
    }
  }
  if (raised) {
    m.drum(0, base + 0.271, 0, 1.34, 0.396, porcelain, 8, 1.405, 0.255);
    m.box(0, base + 0.315, 0, 1.977, 0.216, 0.741, ink);
    for (let j = -3; j <= 3; j++) m.plate(j * 0.258, base + 0.314, 0.374, 0.221, 0.144, j === -1 ? light : sky);
    m.box(0, base + 0.158, 0, 1.904, 0.064, 0.666, vermilion);
  } else {
    m.box(-1.396, 1.157, 0.86, 0.105, 1.98, 0.128, steel);
    m.box(-1.392, 2.076, 0.861, 0.24, 0.401, 0.163, iron);
    m.plate(-1.392, 2.076, 0.947, 0.154, 0.297, secondary);
    for (let j = -3; j <= 3; j++) m.plate(j * 0.428, 0.345, 0, 0.25, 0.123, primary, true);
  }
  const roof = base + (raised ? 0.616 : 0.818),
    rise = raised ? 0.34 : 0.874;
  for (let j = -3; j < (raised ? 1 : 3); j++) {
    const a = (j * Math.PI) / 6,
      b = ((j + 1) * Math.PI) / 6;
    const y = (Math.cos(a) + Math.cos(b)) * 0.5 * rise + roof,
      z = (Math.sin(a) + Math.sin(b)) * 0.49;
    const dy = (Math.cos(b) - Math.cos(a)) * rise,
      dz = (Math.sin(b) - Math.sin(a)) * 0.98;
    const d = Math.hypot(dy, dz) + 0.036,
      pitch = -Math.atan2(dy, dz);
    m.box(0, y, z, 2.731, 0.071, d, j === 0 || j === -1 ? glass : trim, 0, 0, pitch);
    for (const side of both) m.box(side * 1.187, y, z, 0.101, 0.131, d + 0.023, iron, 0, 0, pitch);
  }
  if (raised) m.box(0, roof + rise - 0.05, 0.467, 2.705, 0.059, 0.069, primary);
  else {
    for (let i = -2; i <= 2; i++) m.box(i * 0.382, roof + rise - 0.048, 0.264, 0.157, 0.04, 0.392, blue, 0, 0, 0.231);
    for (const s of both) m.box(0, roof + 0.056, s * 0.979, 2.611, 0.072, 0.052, primary);
  }
  m.box(0, roof + rise + 0.046, 0, 2.538, 0.06, 0.104, secondary);
}

export function transit(models: ModelMap<CpuMesh>) {
  install(models, 'cargoContainerYard', (m) => yard(m, false));
  install(models, 'refrigeratedFreightYard', (m) => yard(m, true));
  install(models, 'monorailStation', (m) => station(m, true));
  install(models, 'orbitalRailTerminal', (m) => station(m, false));

  install(models, 'automatedDockCrane', (m) => {
    m.foot(2.7, 2.35);
    for (const s of both) {
      m.box(0, 0.219, 0.93 * s, 2.575, 0.107, 0.139, iron);
      for (const x of [-0.994, 0.667]) {
        m.box(x, 0.379, 0.93 * s, 0.588, 0.253, 0.31, hull);
        m.beam([x, 0.477, 0.93 * s], [x * 0.878, 2.377, 0.478 * s], 0.171, ochre);
      }
      m.box(0.179, 2.381, s * 0.521, 2.951, 0.161, 0.174, vermilion);
      m.box(0.179, 2.81, s * 0.521, 2.951, 0.069, 0.118, ochre);
      for (let j = 0; j < 8; j++) {
        const x = -1.238 + j * 0.353;
        m.beam([x, j % 2 ? 2.781 : 2.444, s * 0.521], [x + 0.353, j % 2 ? 2.444 : 2.781, s * 0.521], 0.063, brass);
      }
      m.box(0.478, 1.873, s * 0.396, 0.035, 1.213, 0.035, ink);
    }
    m.box(0.478, 2.622, 0, 0.422, 0.41, 1.084, hull);
    m.box(-0.852, 2.602, 0, 0.536, 0.62, 0.92, steel);
    m.box(-0.852, 2.612, 0, 0.563, 0.313, 1.119, glass);
    m.box(1.577, 2.897, 0.524, 0.091, 0.18, 0.091, beacon);
    m.box(0.478, 1.227, 0, 0.484, 0.12, 1.07, ochre);
    container(m, 0.478, 0.637, 0, vermilion, Math.PI * 0.5);
    container(m, -0.575, 0.18, 0, blue, Math.PI * 0.5);
  });

  install(models, 'neonFuelDepot', (m) => {
    m.foot(2.85, 2.3);
    for (const z of [-0.783, -0.214]) {
      m.addCylinder(0, 0.548, z, 0.25, 0.25, 2.199, 8, { ...porcelain, axis: 'x' });
      for (const s of both) {
        m.box(s * 0.821, 0.335, z, 0.173, 0.363, 0.384, iron);
        m.addCylinder(s * 0.821, 0.548, z, 0.26, 0.26, 0.101, 8, { ...vermilion, axis: 'x' });
      }
    }
    m.course(0, 1.428, 0.612, 2.62, 0.19, 1.119, 0.159, hull);
    m.cells(0, 1.623, 0.601, 1.849, 0.769, 6);
    marquee(m, 0, 1.58, 1.225, 2.18, 0.13, primary);
    for (const s of both) {
      m.box(s * 1.032, 0.838, 0.51, 0.13, 1.335, 0.145, trim);
      m.box(s * 0.433, 0.522, 0.648, 0.315, 0.712, 0.312, steel);
      m.box(s * 0.433, 0.717, 0.648, 0.337, 0.315, 0.323, ink);
      m.plate(s * 0.433, 0.729, 0.817, 0.237, 0.183, secondary);
      m.addPipe(
        [
          [s * 0.563, 0.736, 0.626],
          [s * 0.724, 0.638, 0.626],
          [s * 0.716, 0.309, 0.626],
          [s * 0.544, 0.41, 0.626],
        ],
        0.029,
        5,
        ink
      );
    }
  });

  install(models, 'droneHangarBay', (m) => {
    m.foot(2.85, 2.35);
    m.course(-0.694, 0.17, 0, 1.288, 1.032, 1.863, 0.169, hull);
    for (const s of both) m.box(-0.682, 1.292, s * 0.449, 1.359, 0.118, 1.011, trim, 0, 0, s * 0.244);
    m.box(-0.682, 1.435, 0, 1.427, 0.069, 0.137, iron);
    m.box(-0.035, 0.691, 0, 0.056, 0.866, 1.413, ink);
    rearWindows(m, -0.694, 0.782, -0.932, 0.876, 0.222, 4, primary);
    m.box(-0.69, 1.399, 0.265, 0.723, 0.072, 0.361, iron, 0, 0, 0.244);
    m.box(-0.69, 1.44, 0.265, 0.587, 0.029, 0.204, blue, 0, 0, 0.244);
    shutter(m, -0.679, 0.658, 0.941, 0.803, 0.748, secondary);
    m.drum(0.738, 0.286, 0, 0.701, 0.24, steel, 10, 0.778);
    shell(m, 0.738, 0, 10, 0.414, 0.651, [
      [0.428, 0.592, primary],
      [0.439, 0.421, ink],
    ]);
    m.plate(0.738, 0.429, 0, 0.261, 0.713, brass, true);
    m.course(0.738, 0.49, 0, 0.37, 0.192, 0.522, 0.089, porcelain);
    m.box(0.738, 0.637, 0.169, 0.301, 0.139, 0.221, glass);
    for (const side of both)
      for (const s of both) {
        const x = 0.738 + side * 0.28,
          z = s * 0.277;
        m.beam([0.738, 0.525, 0], [x, 0.571, z], 0.066, ink);
        m.drum(x, 0.581, z, 0.123, 0.056, iron, 6, 0.148);
        m.box(x, 0.632, z, 0.334, 0.038, 0.066, ochre, s * 0.417);
      }
  });

  install(models, 'freightSiloRow', (m) => {
    m.foot(3.1, 1.75);
    for (const x of [-1.08, -0.36, 0.36, 1.08]) {
      shell(m, x, -0.104, 8, 0.212, 0.089, [
        [0.679, 0.329, iron],
        [0.739, 0.339, copper],
        [1.65, 0.321, porcelain],
        [1.761, 0.326, x < 0 ? blue : ochre],
        [1.964, 0.334, steel],
        [2.211, 0.091, trim],
      ]);
      for (const s of both) m.box(x + s * 0.215, 0.437, -0.104, 0.063, 0.552, 0.25, iron);
    }
    m.box(0, 2.207, -0.104, 2.794, 0.24, 0.369, hull);
    m.box(0, 2.199, 0.093, 2.424, 0.065, 0.047, secondary);
    for (const x of [-1.308, 1.308]) m.box(x, 1.146, 0.437, 0.099, 1.942, 0.128, steel);
    m.box(0, 1.661, 0.398, 2.688, 0.135, 0.469, iron);
    m.box(0, 1.859, 0.611, 2.721, 0.038, 0.043, brass);
    for (let i = -3; i <= 3; i++) m.box(0.439 * i, 1.759, 0.612, 0.041, 0.203, 0.043, brass);
    m.vent(-0.881, 2.331, -0.11, 0.63, 0.412);
  });

  install(models, 'highwayCloverleaf', (m) => {
    m.foot(3.18, 3.18);
    for (const s of both) {
      m.box(s * 0.987, 0.418, 0, 0.269, 0.5, 0.475, steel);
      m.box(0, 0.686, s * 1.071, 0.486, 1.04, 0.289, steel);
      const center = 0.838 * s;
      // Connect the lower east-west carriageway to the north-south viaduct
      // with two climbing three-quarter turns and a narrow broken lane line.
      const pt = (k: number, r: number, rise = 0) =>
        polar(center, 0.806 + 0.043 * k + rise, center, r, (s + 1) * Math.PI * 0.5 - (k * Math.PI) / 8);
      for (let j = 0; j < 12; j++) {
        m.addQuad(pt(j, 0.474), pt(j + 1, 0.474), pt(j + 1, 0.776), pt(j, 0.776), iron, [0, 1, 0]);
        for (const r of [0.474, 0.776]) {
          const dir = r === 0.474 ? -1 : 1;
          const mid = pt(j + 0.5, r);
          m.addQuad(pt(j, r), pt(j + 1, r), pt(j + 1, r, -0.109), pt(j, r, -0.109), concrete, [
            dir * (mid[0] - center),
            0,
            dir * (mid[2] - center),
          ]);
        }
        if (j % 2 === 0)
          m.addQuad(
            pt(j, 0.615, 0.004),
            pt(j + 1, 0.615, 0.004),
            pt(j + 1, 0.64, 0.004),
            pt(j, 0.64, 0.004),
            porcelain,
            [0, 1, 0]
          );
        if (j === 4 || j === 8) {
          const p = pt(j, 0.62);
          m.box(p[0], p[1] * 0.5, p[2], 0.14, p[1] - 0.199, 0.14, steel);
        }
      }
    }
    m.box(0, 0.709, 0, 3.25, 0.185, 0.795, iron);
    m.box(0, 1.233, 0, 0.79, 0.186, 3.25, iron);
    for (const s of both) {
      m.box(0, 0.798, s * 0.385, 3.238, 0.065, 0.042, primary);
      m.box(s * 0.385, 1.327, 0, 0.042, 0.065, 3.227, secondary);
    }
    for (let j = -4; j <= 4; j++) {
      m.plate(0.352 * j, 0.804, 0, 0.216, 0.047, porcelain, true);
      m.plate(0, 1.329, 0.352 * j, 0.047, 0.216, porcelain, true);
    }
  });

  install(models, 'orbitalLiftAnchor', (m) => {
    m.foot(3.2, 2.85);
    m.drum(0, 1.522, 0, 0.589, 2.716, iron, 8, 0.876);
    for (let j = 0; j < 8; j++) {
      const a = j * Math.PI * 0.25;
      m.beam(polar(0, 0.166, 0, 1.204, a), polar(0, 2.51, 0, 0.618, a), 0.22, j % 2 ? steel : hull);
      m.beam(polar(0, 0.837, 0, 1.158, a), polar(0, 2.301, 0, 0.788, a), 0.056, j % 2 ? amber : brass);
    }
    shell(m, 0, 0, 12, 2.398, 0.65, [
      [2.623, 0.933, hull],
      [2.724, 0.937, secondary],
      [2.839, 0.912, steel],
      [3.142, 0.55, iron],
      [3.411, 0.522, trim],
      [3.515, 0.179, brass],
    ]);
    m.drum(0, 3.874, 0, 0.067, 0.977, primary, 6, 0.217);
    for (const side of both) {
      m.box(side * 0.749, 2.986, 0, 0.193, 0.669, 0.325, iron);
      m.box(side * 0.749, 3.337, 0, 0.129, 0.102, 0.129, beacon);
    }
  });

  install(models, 'transitArcade', (m) => {
    m.foot(4.45, 2.75);
    m.course(0, 0.17, 0, 3.871, 1.381, 2.004, 0.242, hull);
    m.box(0, 1.549, 0, 3.906, 0.147, 2.209, steel);
    for (let i = -1; i <= 1; i++) {
      const x = i * 1.271;
      m.box(x, 1.843, 0, 1.178, 0.463, 2.045, glass);
      m.box(x, 2.152, 0, 1.364, 0.141, 2.191, trim, 0, 0.369);
      m.box(x + 0.577, 2.057, 0, 0.099, 0.488, 1.969, sky);
      for (const z of [-0.888, 0.888]) m.box(x, 2.227, z, 1.371, 0.084, 0.09, iron, 0, 0.369);
      m.box(x, 1.821, 1.03, 0.911, 0.164, 0.045, primary);
    }
    for (const s of both) {
      shop(m, s * 1.091, 0.17, 1.184, 1.155, s === 1 ? ochre : blue);
      m.box(s * 0.391, 2.399, 0.123, 0.091, 0.61, 0.085, iron);
      m.box(s * 1.962, 0.832, 0, 0.117, 0.906, 1.252, ink);
      m.box(s * 2.032, 0.841, 0, 0.059, 0.678, 0.991, primary);
    }
    rearWindows(m, 0, 1.209, -1.003, 3.175, 0.271, 12, sky);
    for (const x of [-1.242, 0, 1.242]) m.box(x, 0.573, -1.041, 0.912, 0.791, 0.095, iron);
    shutter(m, 0, 0.784, 1.035, 0.771, 1.111, light);
    marquee(m, 0, 2.9, 0.235, 1.22, 0.46, primary);
    m.box(2.079, 0.689, 0.731, 0.112, 1.14, 0.139, iron);
    marquee(m, 2.08, 1.32, 0.815, 0.22, 0.98, secondary);
  });

  install(models, 'transitHubPavilion', (m) => {
    m.foot(3, 2.15);
    for (const s of both) {
      m.box(0.702 * s, 0.837, -0.167, 0.112, 1.348, 0.181, steel);
      m.beam([0.702 * s, 0.976, -0.167], [1.193 * s, 1.633, 0.597], 0.067, iron);
      m.box(0.741 * s, 1.581, 0, 1.551, 0.098, 1.927, hull, 0, 0.281 * s);
      m.box(0.741 * s, 1.588, 0.969, 1.522, 0.079, 0.046, primary, 0, 0.281 * s);
      const wing = new Workshop();
      wing.cells(0, 0, 0, 1.184, 1.681, 4);
      m.merge(wing, 0.808 * s, 1.645, 0, 0, 0, 0.281 * s);
      for (const t of both) m.box(0.749 * s, 1.632, t * 0.806, 1.486, 0.061, 0.048, steel, 0, 0.281 * s);
      m.box(s * 0.831, 0.602, 0.229, 0.808, 0.185, 0.069, steel);
      m.box(s * 0.834, 0.513, 0.199, 0.758, 0.063, 0.031, amber);
      m.box(s * 0.834, 0.392, 0.379, 0.779, 0.138, 0.283, ochre);
      m.box(s * 0.834, 0.378, 0.241, 0.783, 0.404, 0.08, iron);
    }
    m.box(0, 0.726, -0.34, 0.692, 1.127, 0.472, trim);
    m.plate(0, 0.864, -0.099, 0.551, 0.438, glass);
    for (let j = 0; j < 3; j++)
      m.plate(-0.026, 0.715 + j * 0.127, -0.092, 0.409 - j * 0.064, 0.054, j === 1 ? light : secondary);
  });
}
