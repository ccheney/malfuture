import { SPIN_PART, type MeshVec3 } from '../../../engine/meshBuilder.js';
import { SP_MAT as p } from '../../solarpunk/botanyAndTerrain.js';
import { Workshop } from '../workshop.js';
import { type Designs, arch, ring, sides } from './fixtures.js';

// Folded, closed ribbons. The rising edge is slightly outboard of the
// trailing edge, so both faces catch the sun as the turbine turns.
function sail(m: Workshop, offset: number) {
  const point = (i: number, side: number, skin: number): MeshVec3 => {
    const t = i / 12,
      bulge = Math.sin(Math.PI * t);
    const angle = offset + t * 2.41 + side * (0.153 + bulge * 0.119);
    const radius = 0.517 + 0.19 * bulge + 0.043 * side + 0.022 * skin;
    return [Math.cos(angle) * radius, 1.537 + 1.859 * t, Math.sin(angle) * radius];
  };
  for (let i = 0; i < 12; i++) {
    const a = point(i, -1, 1),
      b = point(i, 1, 1),
      c = point(i + 1, -1, 1),
      d = point(i + 1, 1, 1);
    const u = point(i, -1, -1),
      v = point(i, 1, -1),
      w = point(i + 1, -1, -1),
      q = point(i + 1, 1, -1);
    const outer = i === 0 || i === 11 ? p.brass : i === 1 || i === 10 ? p.solarGlass : p.ivory;
    m.addQuad(a, c, d, b, outer);
    m.addQuad(u, v, q, w, p.solarGlassLight);
    m.addQuad(a, u, w, c, p.verdigris);
    m.addQuad(b, d, q, v, p.brass);
    if (i === 0) m.addQuad(a, b, v, u, p.brass);
    if (i === 11) m.addQuad(c, w, q, d, p.brass);
  }
  for (const end of [0, 12]) {
    m.beam([0, end === 0 ? 1.608 : 3.327, 0], point(end, 0, 0), 0.067, p.brassDark);
  }
}

export const waterworks: Designs = {
  spHelixWindTurbine(m) {
    m.drum(0, 0.108, 0, 0.435, 0.216, p.travertine, 10, 0.524);
    m.drum(0, 0.336, 0, 0.298, 0.246, p.verdigris, 10, 0.421);
    m.drum(0, 0.899, 0, 0.157, 0.938, p.ivory, 10, 0.282);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3,
        c = Math.cos(a),
        s = Math.sin(a);
      m.beam([0.331 * c, 0.223, 0.331 * s], [0.169 * c, 1.302, 0.169 * s], 0.061, p.brass);
    }
    m.drum(0, 1.385, 0, 0.278, 0.179, p.verdigris, 8, 0.161);
    const rotor = m.vertexCount;
    m.drum(0, 2.442, 0, 0.059, 2.014, p.brass, 8, 0.091);
    for (const y of [1.608, 3.327]) m.drum(0, y, 0, 0.145, 0.124, p.verdigrisDark);
    for (let i = 0; i < 3; i++) sail(m, (i * Math.PI * 2) / 3);
    m.drum(0, 3.499, 0, 0, 0.202, p.brass, 7, 0.144);
    m.markSpinRange(rotor, SPIN_PART.RADAR_Y, 0, 0);
  },
  spSolarSunflower(m) {
    m.drum(0, 0.121, 0, 0.436, 0.242, p.travertine, 10, 0.543);
    m.drum(0, 0.39, 0, 0.194, 0.296, p.verdigris, 8, 0.356);
    m.addPipe(
      [
        [0, 0.493, 0],
        [-0.086, 1.119, -0.157],
        [0, 1.756, -0.079],
      ],
      0.094,
      7,
      p.brass
    );
    for (const s of sides)
      m.addPrism(0.205 * s, 0.708, -0.113, 5, 0, 0.113, 0.623, {
        ...p.leafMid,
        topOffsetX: s * 0.291,
        topOffsetZ: -0.221,
      });
    const head = new Workshop();
    for (let i = 0; i < 10; i++) {
      const petal = new Workshop();
      petal.box(0, 0.38, -0.043, 0.068, 0.386, 0.075, p.brassDark);
      petal.addPrism(0, 0.676, 0, 6, 0.218, 0.218, 0.057, { axis: 'z', ...p.brass, aspectZ: 2.048 });
      petal.addPrism(0, 0.676, 0.036, 6, 0.19, 0.19, 0.023, {
        axis: 'z',
        ...(i % 2 ? p.solarGlass : p.solarGlassDeep),
        aspectZ: 2.069,
        capBottom: false,
      });
      petal.plate(0, 0.676, 0.051, 0.021, 0.592, p.solarGlassLight);
      petal.plate(0, 0.676, 0.052, 0.318, 0.018, p.solarGlassLight);
      head.merge(petal, 0, 0, 0, 0, 0, (Math.PI * i) / 5);
    }
    head.addCylinder(0, 0, 0, 0.337, 0.191, 0.155, 10, { axis: 'z', ...p.brass });
    head.addCylinder(0, 0, 0.111, 0.21, 0.257, 0.079, 10, { axis: 'z', ...p.terracotta });
    for (let i = 0; i < 7; i++)
      head.plate(
        0.139 * Math.cos((2 * Math.PI * i) / 7),
        0.139 * Math.sin((2 * Math.PI * i) / 7),
        0.156,
        0.063,
        0.056,
        p.blossomGold
      );
    m.merge(head, 0, 1.731, 0.073, -0.446);
  },
  spSolarCanopyArray(m) {
    for (const s of sides) {
      m.course(s * 0.793, 0, 0, 0.434, 0.291, 1.675, 0.071, p.cedar);
      m.plate(s * 0.793, 0.296, 0, 0.355, 1.572, p.soil, true);
      for (let i = -2; i <= 2; i++)
        m.drum(s * 0.793, 0.361, i * 0.264, 0.087, 0.158, i % 2 ? p.leafSun : p.leafMid, 5, 0.134);
      for (const z of [-0.756, 0.756]) {
        m.beam([s * 0.829, 0.265, z], [s * 0.962, 1.479, z], 0.106, p.cedarDark);
        m.beam([s * 0.908, 0.944, z], [s * 0.494, 1.727, z], 0.063, p.brass);
      }
      arch(m, 0, 1.287, s * 0.826, 1.044, 0.606, 0.083, 0.135, [p.timberLight], 10);
    }
    for (let i = -3; i <= 3; i++) {
      const x = i * 0.302,
        y = 1.893 - x * x * 0.389;
      m.box(
        x,
        y,
        0,
        0.319,
        0.049,
        1.845,
        i === 0 ? p.brass : i % 2 ? p.solarGlass : p.solarGlassDeep,
        0,
        -Math.atan(0.772 * x)
      );
      for (const z of [-0.523, 0.128, 0.414])
        m.box(x, y + 0.031, z, 0.327, 0.012, 0.026, p.solarGlassLight, 0, -Math.atan(0.772 * x));
    }
  },
  spWaterwheelMill(m) {
    m.course(0, 0, 0, 3.55, 0.263, 1.339, 0.154, p.travertineWarm);
    m.box(0, 0.329, 0, 3.521, 0.14, 0.989, p.waterTurquoise);
    for (const s of sides) {
      m.box(0, 0.388, s * 0.554, 3.527, 0.282, 0.196, p.travertine);
      m.course(s * 1.238, 0.269, -0.706, 0.75, 2.118, 0.827, 0.149, p.travertine);
      m.box(s * 1.241, 1.408, -0.442, 0.424, 1.557, 0.398, p.sandstone);
      m.box(s * 1.241, 1.698, -0.218, 0.203, 0.211, 0.076, p.solarGlass, 0, 0.785);
      m.box(0, 2.793, -0.683 + s * 0.304, 3.416, 0.24, 0.18, p.terracotta);
      m.plate(s * 0.835, 0.408, 0.093, 0.407, 0.159, p.waterFoam, true);
    }
    arch(m, 0, 1.178, -0.697, 1.102, 1.219, 0.213, 0.745, [p.travertineWarm, p.ivory], 11);
    m.box(0, 2.533, -0.688, 3.447, 0.341, 0.815, p.sandstone);
    m.box(0, 2.755, -0.688, 3.401, 0.163, 0.477, p.waterTurquoise);
    m.course(0, 0.478, 0.532, 0.345, 0.553, 0.289, 0.06, p.travertine);
    const y = 1.04;
    m.addCylinder(0, y, -0.109, 0.102, 0.102, 1.494, 8, { axis: 'z', ...p.brass });
    const wheel = m.vertexCount;
    m.addCylinder(0, y, 0, 0.201, 0.201, 0.811, 10, { axis: 'z', ...p.verdigris });
    for (const z of [-0.232, 0.232]) {
      arch(m, 0, y, z, 0.838, 0.838, 0.09, 0.082, [p.cedar, p.cedarDark], 16, 2 * Math.PI);
      arch(m, 0, y, z * 1.242, 0.38, 0.38, 0.04, 0.053, [p.brass], 8, 2 * Math.PI);
      for (let i = 0; i < 4; i++) m.box(0, y, z, 1.538, 0.069, 0.062, p.timberLight, 0, (i * Math.PI) / 4);
    }
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      m.box(
        0.859 * Math.cos(a),
        y + 0.859 * Math.sin(a),
        0,
        0.198,
        0.066,
        0.616,
        i % 2 ? p.terracotta : p.verdigris,
        0,
        a + 0.223
      );
    }
    m.markSpinRange(wheel, SPIN_PART.TURBINE_Z, 0, y);
  },
  spRainCisternTower(m) {
    m.drum(0, 0.086, 0, 0.736, 0.172, p.travertine, 12, 0.817);
    m.drum(0, 0.784, 0, 0.651, 1.235, p.cedar, 12, 0.624);
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      m.box(
        0.629 * Math.cos(a),
        0.784,
        0.629 * Math.sin(a),
        0.055,
        1.213,
        0.153,
        i % 2 ? p.timberLight : p.cedarDark,
        -a
      );
    }
    for (const y of [0.274, 0.828, 1.311]) m.drum(0, y, 0, 0.689, 0.063, p.brass, 12);
    m.drum(0, 1.59, 0, 0.226, 0.438, p.verdigris, 8, 0.19);
    m.addPipe(
      [
        [0, 0.493, 0.623],
        [0, 0.486, 0.828],
        [0, 0.327, 0.828],
      ],
      0.062,
      6,
      p.brass
    );
    m.box(0, 0.624, 0.751, 0.271, 0.053, 0.055, p.terracotta);
    // Open conical interior converges on the central drain.
    m.addPrism(0, 2.057, 0, 12, 0.968, 0.215, 0.68, { ...p.copper, capTop: false, capBottom: false });
    for (let i = 0; i < 12; i++) {
      const pt = (k: number, r: number, y: number): MeshVec3 => [
        Math.cos((k * Math.PI) / 6) * r,
        y,
        Math.sin((k * Math.PI) / 6) * r,
      ];
      m.addQuad(
        pt(i, 0.927, 2.403),
        pt(i, 0.113, 1.804),
        pt(i + 1, 0.113, 1.804),
        pt(i + 1, 0.927, 2.403),
        i % 2 ? p.verdigris : p.verdigrisDark,
        [0, 1, 0]
      );
      if (i % 2) m.beam(pt(i, 0.113, 1.811), pt(i, 0.931, 2.411), 0.032, p.brass);
    }
    ring(m, 0, 2.391, 0, 0.986, 0.075, 0.069, [p.brass], 12);
  },
  spEarthenBatteryBank(m) {
    m.course(0, 0, 0.099, 1.96, 0.419, 1.522, 0.191, p.rammedEarth);
    m.course(0, 0.419, -0.258, 1.891, 0.246, 0.78, 0.156, p.terracotta);
    for (const x of [-0.584, 0, 0.584]) {
      for (const row of [0, 1]) {
        const y = 0.419 + row * 0.246,
          z = 0.439 - row * 0.7;
        m.drum(x, y + 0.072, z, 0.195, 0.144, p.brassDark, 8, 0.231);
        m.drum(x, y + 0.508, z, 0.137, 0.761, p.aquaGlowSoft, 8, 0.181);
        m.drum(x, y + 0.912, z, 0.109, 0.142, p.brass, 8, 0.173);
        for (const s of sides)
          m.beam([x + s * 0.174, y + 0.115, z], [x + s * 0.138, y + 0.891, z], 0.034, p.verdigrisDark);
        m.drum(x, y + 0.437, z, 0.18, 0.047, p.brass);
      }
      m.addPipe(
        [
          [x, 1.363, 0.439],
          [x, 1.472, 0.395],
          [x, 1.688, -0.204],
          [x, 1.584, -0.261],
        ],
        0.046,
        5,
        p.copper
      );
      m.plate(x, 0.261, 0.865, 0.381, 0.1, p.terracottaDark);
      m.plate(x - 0.041, 0.261, 0.869, 0.248, 0.036, p.aquaGlow);
    }
  },
  spBioswaleWeir(m) {
    for (let i = 0; i < 3; i++) {
      const z = 0.619 * i - 0.601,
        h = 0.895 - 0.302 * i;
      m.course(0, 0, z, 1.88, h, 0.662, 0.091, p.travertineWarm);
      m.box(0, h + 0.034, z, 0.962, 0.074, 0.643, p.waterTurquoise);
      if (i < 2) {
        m.box(0, h - 0.098, z + 0.336, 0.772, 0.347, 0.069, p.waterTurquoise);
        for (const x of [-0.261, -0.083, 0.175]) m.plate(x, h - 0.064, z + 0.377, 0.048, 0.257, p.waterFoam);
        m.plate(0, h - 0.224, z + 0.433, 0.699, 0.118, p.waterFoam, true);
      }
      for (const s of sides) {
        const x = 0.672 * s;
        m.drum(x, h + 0.059, z, 0.221, 0.129, p.leafMid, 6, 0.182);
        for (let j = -1; j <= 1; j++) {
          const y = 0.299 + 0.056 * Math.sin(i + j + s);
          m.addPrism(x + 0.074 * j, h + 0.16, z + 0.081 * j, 5, 0.022, 0.058, y, {
            ...p.leafSun,
            topOffsetX: 0.071 * j,
            topOffsetZ: 0.042 * s,
          });
          if (!j) m.drum(x, h + 0.217 + y * 0.5, z, 0.039, 0.135, i % 2 ? p.blossomCoral : p.blossomGold, 5, 0.061);
        }
      }
    }
  },
  spSolarRelayPylon(m) {
    m.drum(0, 0.091, 0, 0.432, 0.182, p.travertine, 8, 0.51);
    m.drum(0, 0.262, 0, 0.227, 0.178, p.verdigris, 8, 0.359);
    for (const s of sides) {
      m.addPipe(
        [
          [0.135 * s, 0.294, 0],
          [-0.206 * s, 0.927, 0.179 * s],
          [-0.346 * s, 1.426, 0],
          [0.11 * s, 2.009, -0.091 * s],
          [0, 2.618, 0],
        ],
        0.076,
        6,
        s === 1 ? p.cedar : p.brass
      );
    }
    m.drum(0, 2.749, 0, 0.114, 0.813, p.copper, 8, 0.18);
    for (const y of [2.421, 2.583, 2.744, 2.91, 3.071]) m.drum(0, y, 0, 0.189, 0.06, p.brass, 8);
    m.drum(0, 3.243, 0, 0, 0.241, p.brass, 8, 0.133);
    for (const s of sides) {
      const halo = new Workshop();
      ring(halo, 0, 0, 0, 0.628, 0.126, 0.068, [p.aquaGlow, p.aquaGlowSoft, p.brass], 15);
      for (let i = 0; i < 3; i++) {
        const a = (i * 2 * Math.PI) / 3;
        halo.beam([0, 0, 0], [0.544 * Math.cos(a), 0, 0.544 * Math.sin(a)], 0.029, p.brassDark);
      }
      m.merge(halo, 0, 2.739 + s * 0.215, 0, 0, 0, s * 0.243);
    }
  },
};
