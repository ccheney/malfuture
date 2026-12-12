import { SP_MAT as p, addSpLantern, addSpPuff } from '../../solarpunk/botanyAndTerrain.js';
import { Workshop } from '../workshop.js';
import { type Designs, arch, ring, sides } from './fixtures.js';
import { blooms } from './crossings.js';

function kiosk(m: Workshop, produce = false) {
  m.course(0, 0, 0, 1.683, 0.198, 1.351, 0.157, p.travertine);
  m.course(0, 0.198, -0.054, 1.381, 0.693, 0.946, 0.088, p.cedarDark);
  for (const s of sides) {
    m.box(0.658 * s, 1.212, 0.351, 0.077, 0.721, 0.077, p.brass);
    m.box(0.665 * s, 1.232, -0.529, 0.089, 0.793, 0.089, p.cedar);
    m.plate(s * 0.297, 0.531, 0.427, 0.541, 0.508, p.timberLight);
    m.plate(s * 0.297, 0.701, 0.431, 0.171, 0.043, p.brassDark);
  }
  m.box(0, 1.233, -0.428, 1.316, 0.712, 0.163, produce ? p.terracotta : p.verdigris);
  m.box(0, 0.927, 0.107, 1.441, 0.091, 1.069, p.timberLight);
  m.box(0, 1.536, 0, 1.324, 0.065, 0.921, p.amberGlowSoft);
  for (const s of sides) {
    m.box(0, 1.704, 0.319 * s, 1.813, 0.083, 0.763, produce ? p.terracotta : p.solarGlassDeep, 0, 0, 0.408 * s);
    for (let j = -2; j <= 2; j++) m.box(j * 0.371, 1.742, 0.319 * s, 0.06, 0.049, 0.757, p.copper, 0, 0, 0.408 * s);
    m.box(s * 0.298, 1.054, 0.368, 0.458, 0.201, 0.356, p.terracottaDark);
    if (produce) {
      for (let i = -1; i <= 1; i++)
        m.drum(s * 0.298 + i * 0.124, 1.176, 0.368, 0.078, 0.106, s === 1 ? p.blossomGold : p.leafSun, 6, 0.061);
    } else {
      for (let i = -1; i <= 1; i++) {
        const x = s * 0.298 + i * 0.131;
        m.box(x, 1.241, 0.378, 0.037, 0.257, 0.038, p.cedar, 0, i * 0.171);
        m.box(x + i * -0.021, 1.376, 0.378, 0.098, 0.077, 0.04, i === 0 ? p.brass : p.ivory, 0, i * 0.171);
      }
    }
  }
  m.box(0, 1.873, 0, 1.819, 0.095, 0.131, p.brass);
  if (produce) blooms(m, 0, 1.167, -0.04, 0.234);
  else addSpLantern(m, 0, 1.369, 0.227, 0.106);
}

export const commons: Designs = {
  spArtNouveauLamp(m) {
    m.drum(0, 0.143, 0, 0.141, 0.286, p.verdigrisDark, 8, 0.281);
    m.drum(0, 0.348, 0, 0.117, 0.152, p.brass, 8, 0.155);
    m.addPipe(
      [
        [0, 0.372, 0],
        [0, 1.507, -0.134],
        [0, 2.148, -0.049],
        [0, 2.379, 0.143],
        [0, 2.404, 0.327],
        [0, 2.218, 0.426],
      ],
      0.052,
      6,
      p.verdigrisDark
    );
    m.addPipe(
      [
        [0, 1.669, -0.108],
        [0, 1.967, 0.071],
        [0, 2.241, 0.071],
        [0, 2.347, 0.326],
      ],
      0.027,
      5,
      p.brass
    );
    m.drum(0, 2.208, 0.426, 0.069, 0.125, p.verdigris, 7, 0.168);
    addSpLantern(m, 0, 2.011, 0.421, 0.154);
    for (const s of sides)
      m.addPrism(0, 0.916, -0.055, 5, 0, 0.098, 0.514, { ...p.verdigris, topOffsetX: 0.24 * s, topOffsetZ: 0.067 });
  },
  spPergolaBench(m) {
    for (const s of sides) {
      m.box(s * 0.518, 0.206, 0, 0.085, 0.386, 0.356, p.verdigrisDark);
      m.box(s * 0.518, 0.539, -0.113, 0.059, 0.534, 0.072, p.verdigrisDark, 0, 0, -0.224);
      m.box(s * 0.518, 0.476, 0.123, 0.029, 0.227, 0.041, p.verdigris);
      m.box(s * 0.518, 0.569, 0.023, 0.056, 0.05, 0.272, p.brass);
      m.drum(s * 0.824, 0.206, 0, 0.18, 0.412, p.terracotta, 8, 0.124);
      m.drum(s * 0.824, 0.421, 0, 0.205, 0.084, p.copper, 8, 0.188);
      blooms(m, s * 0.824, 0.541, 0, 0.181);
    }
    for (let i = -1; i <= 1; i++) {
      m.box(0, 0.377, 0.11 * i, 1.273, 0.07, 0.102, i ? p.cedar : p.timberLight);
      m.box(0, 0.622 + 0.129 * i, -0.175 - 0.024 * i, 1.28, 0.102, 0.049, i ? p.timberLight : p.cedar, 0, 0, -0.182);
    }
    m.box(-0.249, 0.431, 0, 0.211, 0.037, 0.156, p.canvas, 0.315);
    m.box(-0.249, 0.458, 0, 0.221, 0.018, 0.16, p.verdigris, 0.315);
  },
  spSolarCargoTrike(m) {
    for (const [x, z] of [
      [0, 0.619],
      [0.411, -0.353],
      [-0.411, -0.353],
    ]) {
      const wheel = new Workshop();
      arch(wheel, 0, 0, 0, 0.223, 0.223, 0.046, 0.063, [p.recess], 10, 2 * Math.PI);
      for (let i = 0; i < 4; i++) wheel.box(0, 0, 0, 0.386, 0.018, 0.02, p.brass, 0, (i * Math.PI) / 4);
      wheel.addCylinder(0, 0, 0, 0.055, 0.055, 0.099, 6, { axis: 'z', ...p.copper });
      m.merge(wheel, x, 0.228, z, 0, Math.PI * 0.5);
    }
    m.addPipe(
      [
        [0, 0.228, 0.623],
        [0, 0.722, 0.438],
        [0, 0.317, 0.117],
        [0, 0.28, -0.352],
      ],
      0.033,
      6,
      p.verdigrisDark
    );
    m.box(0, 0.749, 0.431, 0.578, 0.041, 0.046, p.brass);
    m.box(0, 0.445, 0.124, 0.066, 0.417, 0.074, p.verdigris);
    m.box(0, 0.651, 0.153, 0.152, 0.062, 0.187, p.cedarDark);
    m.box(0, 0.48, -0.35, 0.733, 0.389, 0.737, p.cedar);
    for (const s of sides) {
      m.box(s * 0.324, 0.973, -0.611, 0.037, 0.65, 0.037, p.brass);
      m.box(s * 0.324, 0.973, -0.069, 0.037, 0.65, 0.037, p.brass);
      for (let i = 0; i < 3; i++)
        m.drum(s * 0.166, 0.729, -0.581 + i * 0.216, 0.079, 0.157, i === 1 ? p.blossomGold : p.leafSun, 6, 0.101);
    }
    m.box(0, 0.622, -0.35, 0.765, 0.063, 0.769, p.timberLight);
    m.box(0, 1.293, -0.327, 0.889, 0.067, 0.904, p.brass);
    for (let i = -1; i <= 1; i++)
      m.plate(i * 0.269, 1.332, -0.329, 0.241, 0.83, i ? p.solarGlassDeep : p.solarGlass, true);
    m.box(0, 1.242, -0.753, 0.889, 0.146, 0.071, p.terracotta);
  },
  spToolShareKiosk: (m) => kiosk(m),
  spOrchardStand: (m) => kiosk(m, true),
  spAmphoraPlanters(m) {
    for (const s of sides) {
      const x = s * 0.298,
        h = s === 1 ? 0.625 : 0.864;
      m.drum(x, h * 0.206, -0.148, 0.201, h * 0.412, p.terracotta, 8, 0.106);
      m.drum(x, h * 0.554, -0.148, 0.099, h * 0.285, p.copper, 8, 0.201);
      m.drum(x, h * 0.817, -0.148, 0.147, h * 0.246, p.terracotta, 8, 0.095);
      m.drum(x, h * 0.394, -0.148, 0.207, 0.057, p.travertine, 8);
      m.drum(x, h * 0.943, -0.148, 0.126, 0.019, p.soil, 8);
      for (const t of sides)
        m.addPipe(
          [
            [x + t * 0.113, h * 0.859, -0.148],
            [x + t * 0.217, h * 0.829, -0.148],
            [x + t * 0.179, h * 0.473, -0.148],
          ],
          0.024,
          5,
          p.brassDark
        );
    }
    m.drum(0.159, 0.163, 0.289, 0.246, 0.326, p.verdigris, 8, 0.148);
    blooms(m, 0.159, 0.441, 0.289, 0.232);
    m.drum(-0.303, 0.136, 0.314, 0.189, 0.272, p.timberLight, 8, 0.14);
    arch(m, -0.303, 0.278, 0.314, 0.175, 0.211, 0.025, 0.036, [p.cedar], 7);
    for (const s of sides) addSpPuff(m, -0.301 + 0.074 * s, 0.293, 0.317, 0.081, 0.077, 0.105, 5, p.blossomGold);
  },
  spWindChimeTotem(m) {
    m.drum(0, 0.097, 0, 0.319, 0.194, p.travertine, 8, 0.442);
    m.drum(0, 0.271, 0, 0.112, 0.193, p.verdigris, 8, 0.271);
    m.drum(0, 1.272, 0, 0.044, 1.935, p.cedar, 6, 0.082);
    for (const s of sides)
      m.addPipe(
        [
          [0, 0.299, 0],
          [0.186 * s, 0.874, 0],
          [0.102 * s, 1.186, 0],
          [0, 1.282, 0],
        ],
        0.037,
        5,
        p.bambooGreen
      );
    m.drum(0, 2.309, 0, 0.075, 0.234, p.verdigris, 8, 0.429);
    m.drum(0, 2.514, 0, 0.011, 0.271, p.brass, 6, 0.109);
    for (let i = 0; i < 7; i++) {
      const a = (Math.PI * i * 2) / 7,
        x = 0.334 * Math.cos(a),
        z = 0.334 * Math.sin(a),
        len = 0.48 + 0.086 * i;
      m.box(x, 2.116, z, 0.016, 0.209, 0.016, p.cedarDark);
      m.drum(x, 2.029 - len * 0.5, z, 0.032, len, i % 2 ? p.copper : p.brass, 6, 0.049);
      m.drum(x, 1.981 - len, z, 0.043, 0.091, p.solarGlass, 5, 0.022);
    }
  },
  spStoneFountain(m) {
    m.drum(0, 0.097, 0, 1.08, 0.194, p.travertineWarm, 14, 1.18);
    m.drum(0, 0.312, 0, 0.958, 0.277, p.sandstone, 14, 0.91);
    m.drum(0, 0.46, 0, 0.909, 0.113, p.waterTurquoise, 14);
    ring(m, 0, 0.528, 0, 1.014, 0.143, 0.202, [p.travertine, p.travertineWarm], 14);
    ring(m, 0, 0.406, 0, 0.991, 0.062, 0.063, [p.solarGlass, p.blossomGold], 28);
    m.drum(0, 0.79, 0, 0.151, 0.568, p.verdigris, 7, 0.294);
    m.drum(0, 1.056, 0, 0.413, 0.195, p.brass, 8, 0.169);
    m.drum(0, 1.172, 0, 0.378, 0.063, p.waterTurquoise, 8);
    addSpPuff(m, 0, 1.3, 0, 0.122, 0.133, 0.125, 6, p.waterFoam);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + 0.36,
        c = Math.cos(a),
        s = Math.sin(a);
      m.addPipe(
        [
          [0.277 * c, 1.192, 0.277 * s],
          [0.462 * c, 1.143, 0.462 * s],
          [0.59 * c, 0.97, 0.59 * s],
          [0.659 * c, 0.514, 0.659 * s],
        ],
        0.039,
        5,
        p.waterFoam
      );
      m.drum(0.659 * c, 0.526, 0.659 * s, 0.135, 0.032, p.waterFoam, 6);
    }
  },
  spSolarBollardRow(m) {
    for (const x of [-0.68, 0, 0.68]) {
      m.drum(x, 0.088, 0, 0.149, 0.176, p.travertineWarm, 8, 0.19);
      m.drum(x, 0.297, 0, 0.092, 0.252, p.verdigrisDark, 8, 0.134);
      m.drum(x, 0.484, 0, 0.131, 0.135, p.amberGlowSoft, 8, 0.099);
      m.drum(x, 0.574, 0, 0.104, 0.079, p.copper, 8, 0.161);
      m.drum(x, 0.631, 0, 0.083, 0.043, p.solarGlassDeep, 8, 0.102);
      for (const s of sides) m.box(x + 0.109 * s, 0.469, 0, 0.034, 0.221, 0.05, p.brass);
    }
  },
};
