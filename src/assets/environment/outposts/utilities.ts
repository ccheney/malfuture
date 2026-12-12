import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import type { CpuMesh, ModelMap } from '../../models.js';
import {
  Workshop,
  install,
  porcelain,
  concrete,
  ink,
  iron,
  steel,
  copper,
  brass,
  light,
  amber,
  mint,
  blue,
  paint,
} from '../workshop.js';
import { electric, enamel, red, flame, label, ladder, retrofit } from './fittings.js';

const pulse = { ...electric, blinkMode: BLINK_MODE.PIPELINE_PULSE };
const valve = { ...amber, blinkMode: BLINK_MODE.VALVE_INDICATOR };

export function buildUtilities(models: ModelMap<CpuMesh>) {
  // A split switchyard, twin oil coolers beneath a raised bus and ceramic strings.
  install(models, 'substationYard', (m) => {
    m.foot(2.84, 2.4);
    for (const x of [-0.8, 0.63]) {
      m.course(x, 0.17, 0.02, 0.94, 0.86, 1.26, 0.14, enamel);
      m.vent(x, 1.03, 0.25, 0.63, 0.58);
      for (let i = -2; i <= 2; i++) m.box(x + i * 0.135, 0.62, 0.68, 0.06, 0.65, 0.14, steel);
      m.box(x, 1.32, -0.84, 0.15, 2.32, 0.16, iron);
      m.beam([x, 0.25, -0.63], [x, 2.2, -0.85], 0.081, steel);
      for (const dx of [-0.22, 0.22]) {
        m.drum(x + dx, 1.36, -0.3, 0.067, 0.66, porcelain, 6, 0.118);
        for (const y of [1.29, 1.52]) m.drum(x + dx, y, -0.3, 0.119, 0.063, steel, 6);
        m.addPipe(
          [
            [x + dx, 1.69, -0.3],
            [x + dx, 1.94, -0.41],
            [x + dx, 2.31, -0.85],
          ],
          0.039,
          4,
          copper
        );
      }
    }
    m.box(0, 2.44, -0.84, 2.6, 0.24, 0.3, iron);
    for (const x of [-0.78, 0, 0.78]) m.plate(x, 2.46, -0.68, 0.62, 0.082, electric);
    m.box(0.48, 0.34, 0.89, 1.15, 0.37, 0.31, steel);
    label(m, 'substationYard');
  });

  install(models, 'heliostatReceiverTower', (m) => {
    m.drum(0, 0.13, 0, 0.89, 0.26, iron, 8, 1.06);
    m.drum(0, 1.65, 0, 0.26, 2.8, porcelain, 8, 0.73);
    m.drum(0, 3.04, 0, 0.69, 0.38, copper, 8, 0.36);
    m.drum(0, 3.86, 0, 0.28, 1.28, amber, 8, 0.53);
    m.drum(0, 4.52, 0, 0.34, 0.34, iron, 8, 0.56);
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI * i) / 3;
      const petal = new Workshop();
      petal.box(0, 1.27, 0.565, 0.083, 2.18, 0.12, steel, 0, 0, -0.158);
      petal.beam([0, 3.18, 0.55], [0, 4.238, 0.89], 0.083, iron);
      petal.box(0, 3.88, 0.704, 0.364, 0.87, 0.05, brass, 0, 0, 0.318);
      petal.box(0, 4.07, 0.751, 0.255, 0.39, 0.062, light, 0, 0, 0.318);
      m.merge(petal, 0, 0, 0, 0, a + 0.524);
    }
    label(m, 'heliostatReceiverTower');
  });

  retrofit(models, 'relayMast', (m) => {
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const x = 0.453 - 0.096 * i,
          direction = i % 2 ? -1 : 1;
        m.beam(
          [x * direction, 0.32 + i * 0.95, x * s],
          [-(x - 0.087) * direction, 1.28 + i * 0.95, (x - 0.087) * s],
          0.062,
          i === 1 ? red : porcelain
        );
      }
      m.box(0.26 * s, 3.91, 0, 0.115, 0.73, 0.173, red);
      m.plate(0.26 * s, 3.91, 0.088, 0.07, 0.52, porcelain);
    }
    m.course(0, 0.19, -0.05, 0.73, 0.73, 0.96, 0.066, blue);
    label(m, 'relayMast');
  });

  retrofit(models, 'windTurbine', (m) => {
    m.drum(0, 0.53, 0, 0.373, 0.44, blue, 8, 0.409);
    m.drum(0, 3.93, 0, 0.22, 0.24, red);
    m.vent(0, 4.79, 0.121, 0.295, 0.32);
    label(m, 'windTurbine');
    const start = m.vertexCount;
    // Swept, high-contrast blade tips follow the same hub as the airfoils.
    for (let i = 0; i < 3; i++) {
      const wing = new Workshop();
      wing.addPrism(0, 0.84, 0, 4, 0.062, 0.13, 1.31, { ...porcelain, aspectZ: 0.41, topOffsetX: 0.036 });
      wing.box(0.049, 1.585, 0, 0.095, 0.245, 0.047, red, 0, -0.12);
      wing.box(0, 0.256, 0, 0.203, 0.103, 0.212, blue);
      m.merge(wing, 0, 4.56, 0.44, 0, 0, 0.25 + (i * Math.PI * 2) / 3);
    }
    m.markSpinRange(start, SPIN_PART.TURBINE_Z, 0, 4.56);
  });

  install(models, 'batteryBank', (m) => {
    m.course(0, 0, 0, 2.75, 0.16, 2.15, 0.19, concrete);
    for (let i = 0; i < 4; i++) {
      const x = -0.92 + 0.615 * i;
      m.course(x, 0.16, -0.07, 0.558, 0.925, 1.59, 0.06, i % 2 ? blue : porcelain);
      m.vent(x, 1.085, -0.31, 0.403, 0.69);
      m.box(x, 1.102, 0.392, 0.41, 0.062, 0.24, ink);
      for (let j = 0; j <= i; j++)
        m.plate(x + (j - 1.5) * 0.083, 1.139, 0.392, 0.056, 0.179, i === 0 ? amber : electric, true);
    }
    m.box(0, 0.4, 0.731, 2.41, 0.093, 0.086, copper);
    m.box(0, 0.59, -0.932, 2.54, 0.28, 0.18, iron);
    label(m, 'batteryBank');
  });

  install(models, 'geothermalWellhead', (m) => {
    m.drum(0, 0.115, 0, 0.66, 0.23, iron, 8, 0.754);
    m.drum(0, 0.738, 0, 0.552, 1.036, porcelain, 8, 0.591);
    m.drum(0, 1.389, 0, 0.296, 0.332, steel, 8, 0.559);
    m.drum(0.76, 1.28, -0.58, 0.162, 2.56, porcelain, 8, 0.218);
    m.drum(0.76, 2.555, -0.58, 0.221, 0.101, iron);
    m.addPipe(
      [
        [0.31, 1.061, -0.349],
        [0.753, 1.061, -0.58],
      ],
      0.083,
      6,
      copper
    );
    m.addPipe(
      [
        [0, 0.476, 0.515],
        [0, 0.476, 0.953],
        [0, 0.117, 1.058],
      ],
      0.112,
      6,
      iron
    );
    m.drum(0, 0.103, 1.068, 0.188, 0.206, steel, 6);
    m.box(0, 1.111, 0.571, 0.231, 0.136, 0.095, amber);
    m.drum(0, 1.599, 0, 0.29, 0.102, copper);
    m.drum(0, 1.68, 0, 0.168, 0.088, valve, 6);
    for (const s of [-1, 1]) {
      m.addPipe(
        [
          [s * 0.431, 0.752, 0.058],
          [s * 1.108, 0.752, 0.058],
          [s * 1.255, 0.586, 0.058],
          [s * 1.255, 0.125, 0.058],
        ],
        0.144,
        6,
        iron
      );
      m.drum(s * 1.255, 0.117, 0.058, 0.247, 0.234, steel, 6, 0.265);
      m.addCylinder(s * 0.965, 0.752, 0.058, 0.187, 0.187, 0.154, 6, { ...copper, axis: 'x' });
      m.addPipe(
        [
          [0.19 * s, 1.56, 0.03],
          [0.61 * s, 1.67, 0.11],
          [0.95 * s, 1.33, 0.061],
          [0.95 * s, 0.77, 0.06],
        ],
        0.063,
        6,
        red
      );
      m.drum(0.76, 2.26 + s * 0.125, -0.58, 0.194, 0.107, red);
    }
    m.drum(0.76, 2.616, -0.58, 0.16, 0.02, ink);
    label(m, 'geothermalWellhead');
  });

  retrofit(models, 'refineryColumnCluster', (m) => {
    ladder(m, -0.67, 0.16, 0.842, 2.51);
    m.addPipe(
      [
        [0.29, 2.8, 0.38],
        [0.29, 3.04, -0.72],
        [-0.354, 3.61, -0.72],
        [-0.354, 3.61, -0.31],
      ],
      0.067,
      5,
      copper
    );
    m.addPipe(
      [
        [-0.64, 1.68, 0.46],
        [-1.1, 1.68, 0.46],
        [-1.1, 0.41, 0.46],
        [-1.1, 0.41, -0.83],
        [0.7, 0.41, -0.83],
        [0.94, 0.41, 0.52],
      ],
      0.09,
      6,
      porcelain
    );
    m.drum(0.95, 3.61, 0.52, 0.154, 0.16, red);
    m.addPrism(1.04, 4.341, 0.53, 5, 0.009, 0.119, 0.37, { ...flame, topOffsetX: 0.153 });
    label(m, 'refineryColumnCluster');
  });

  retrofit(models, 'sphericalTank', (m) => {
    m.drum(0, 3.057, 0, 0.146, 0.084, red);
    ladder(m, 0.393, 0.19, 1.114, 2.814);
    for (const s of [-1, 1]) {
      m.beam([s * 0.48, 0.24, 0.83], [s * 0.96, 1.63, 0], 0.081, copper);
      m.addPipe(
        [
          [s * 0.54, 2.76, 0.23],
          [s * 0.8, 2.89, 0],
          [s * 1.04, 2.47, 0],
          [s * 1.04, 1.73, 0],
        ],
        0.042,
        5,
        steel
      );
    }
    m.box(0, 0.882, 0.834, 1.036, 0.147, 0.125, iron);
    label(m, 'sphericalTank');
  });

  install(models, 'pumpHouse', (m) => {
    m.course(0, 0, 0, 2.6, 0.2, 2.1, 0.1, concrete);
    m.box(0, 0.84, 0, 2.23, 1.28, 1.61, enamel);
    for (const s of [-1, 1]) {
      m.box(0.582 * s, 1.665, 0, 1.289, 0.124, 1.847, porcelain, 0, -0.31 * s);
      m.plate(0.82 * s, 1.21, 0.812, 0.348, 0.194, electric);
      m.addPipe(
        [
          [s * 0.47, 0.64, 0.72],
          [s * 0.47, 0.64, 1],
          [s * 0.47, 0.43, 1.13],
          [s * 0.47, 0.09, 1.13],
        ],
        0.111,
        6,
        copper
      );
      m.drum(0.468 * s, 0.16, 1.12, 0.17, 0.16, iron, 6);
    }
    m.box(0, 1.649, 0, 0.388, 0.55, 1.62, iron);
    m.box(0, 1.68, 0, 0.43, 0.132, 1.657, light);
    m.drum(-0.897, 1.69, -0.412, 0.119, 0.57, iron, 6);
    m.drum(-0.897, 2.014, -0.412, 0.182, 0.082, red, 6);
    label(m, 'pumpHouse');
  });

  // All three pipe shapes share the original .72 centreline and meet at tile edges.
  for (const id of ['pipelineStraight', 'pipelineElbow', 'pipelineExpansionLoop']) {
    const bend = id === 'pipelineElbow',
      loop = id === 'pipelineExpansionLoop';
    const path = bend
      ? [
          [-1.5, 0],
          [-0.097, 0],
          [0.192, 0.093],
          [0.212, 0.498],
          [0, 1.088],
          [0, 1.5],
        ]
      : loop
        ? [
            [-1.5, 0],
            [-0.97, 0],
            [-0.47, 0.69],
            [0.47, 0.69],
            [0.97, 0],
            [1.5, 0],
          ]
        : [
            [-1.5, 0],
            [1.5, 0],
          ];
    install(models, id, (m) => {
      m.addPipe(
        path.map(([x, z]) => [x, 0.72, z]),
        0.214,
        8,
        steel
      );
      m.addPipe(
        path.map(([x, z]) => [x, 0.937, z]),
        0.043,
        4,
        pulse
      );
      for (const x of [-1.088, 1.088]) {
        const clamp = new Workshop();
        clamp.box(0, 0.115, 0, 0.38, 0.23, 0.64, concrete);
        clamp.box(0, 0.361, 0, 0.23, 0.349, 0.44, iron);
        clamp.addCylinder(0, 0.72, 0, 0.28, 0.28, 0.132, 8, { ...copper, axis: 'x' });
        clamp.plate(0, 0.359, 0.226, 0.146, 0.078, valve);
        const turn = bend && x > 0;
        m.merge(clamp, turn ? 0 : x, 0, turn ? x : 0, 0, turn ? -Math.PI / 2 : 0);
      }
      if (!loop) {
        m.drum(0, 0.96, 0, 0.123, 0.21, iron, 6);
        m.drum(0, 1.091, 0, 0.194, 0.055, red);
        m.drum(0, 1.128, 0, 0.056, 0.035, valve, 5);
      } else m.box(0, 0.266, 0.692, 0.68, 0.533, 0.32, concrete);
      label(m, id);
    });
  }

  install(models, 'quarryCrusher', (m) => {
    m.box(0, 0.12, 0, 2.65, 0.24, 2.35, concrete);
    m.box(0, 0.63, 0, 2.23, 0.91, 1.721, iron);
    m.box(0, 0.56, 0.91, 1.48, 0.54, 0.124, ink);
    for (let i = -2; i <= 2; i++) m.box(i * 0.265, 0.651, 0.969, 0.109, 0.39, 0.123, steel);
    m.box(0, 1.29, 0, 1.66, 0.53, 1.54, copper);
    m.drum(0, 2.01, 0, 1.53, 0.94, iron, 4, 0.96, 0.9);
    m.drum(0, 2.49, 0, 1.59, 0.117, brass, 4, 1.568, 0.9);
    m.drum(0, 2.55, 0, 1.35, 0.02, ink, 4, 1.375, 0.892);
    for (const s of [-1, 1]) {
      m.addCylinder(0.38 * s, 2.54, 0, 0.16, 0.16, 1.58, 6, { axis: 'z', ...steel });
      m.box(0.957 * s, 2.586, 0.9, 0.154, 0.11, 0.143, amber);
    }
    // Exposed hopper jaws and a grated loading chute.
    for (const s of [-1, 1]) {
      m.beam([0.992 * s, 0.334, 0.706], [0.719 * s, 1.793, 0.542], 0.122, steel);
      m.beam([0.992 * s, 0.334, -0.706], [0.719 * s, 1.793, -0.542], 0.122, steel);
      for (let i = -1; i <= 1; i++)
        m.box(s * 0.379, 2.648, i * 0.408, 0.181, 0.126, 0.186, i === 0 ? brass : iron, 0.216);
    }
    m.box(0, 0.422, 1.042, 1.28, 0.123, 0.673, steel, 0, 0, 0.314);
    for (let i = -3; i <= 3; i++) m.box(0.152 * i, 0.483, 1.044, 0.061, 0.033, 0.612, ink, 0, 0, 0.314);
    label(m, 'quarryCrusher');
  });

  install(models, 'conveyorRun', (m) => {
    for (const x of [-1, 0, 1]) {
      m.box(x, 0.08, 0, 0.31, 0.16, 0.86, concrete);
      for (const s of [-1, 1]) m.beam([x, 0.12, 0.32 * s], [x, 1.152 - x * 0.225, 0.245 * s], 0.115, steel);
    }
    const belt = new Workshop();
    belt.box(0, 0, 0, 2.83, 0.127, 0.68, ink);
    for (const s of [-1, 1]) {
      belt.box(0, 0, s * 0.317, 2.85, 0.196, 0.066, brass);
      belt.addCylinder(1.367 * s, 0, 0, 0.129, 0.129, 0.765, 6, { axis: 'z', ...copper });
    }
    for (let i = -3; i <= 3; i++) belt.plate(i * 0.362, 0.069, 0, 0.067, 0.53, steel, true);
    for (const x of [-0.93, -0.178, 0.859])
      belt.drum(x, 0.121, x * 0.111, 0.107, 0.168, x < 0 ? steel : concrete, 5, 0.188);
    belt.plate(0, 0.02, 0.355, 0.67, 0.069, amber);
    m.merge(belt, 0, 1.157, 0, 0, 0, -0.22);
    label(m, 'conveyorRun');
  });

  retrofit(models, 'mineHeadframe', (m) => {
    // Exposed skip and cable passing over the crown sheave.
    m.box(0, 0.56, 0.08, 0.61, 0.82, 0.753, copper);
    m.beam([0, 0.943, 0.351], [0, 3.654, 0.35], 0.043, ink);
    m.beam([0, 3.687, -0.344], [0, 0.264, -0.975], 0.054, ink);
    for (const s of [-1, 1]) m.beam([s * 0.51, 1.17, 0.436], [-s * 0.34, 2.16, 0.326], 0.052, red);
    m.box(0, 0.681, 0.494, 0.68, 0.345, 0.112, steel);
    label(m, 'mineHeadframe');
  });

  retrofit(models, 'outfallWeir', (m) => {
    const foam = paint([0.804, 1, 0.422], 0.528);
    for (const s of [-1, 1]) {
      m.box(1.026 * s, 1.091, -0.498, 0.38, 0.128, 0.615, iron);
      m.drum(1.026 * s, 1.235, -0.498, 0.118, 0.185, copper, 6);
      m.plate(s * 1.023, 0.765, 0.468, 0.318, 0.127, mint);
      m.box(s * 0.514, 0.919, -0.142, 0.139, 0.81, 0.108, iron);
    }
    m.box(0, 1.249, -0.126, 1.232, 0.177, 0.114, copper);
    for (let i = -3; i <= 3; i++)
      m.plate(i * 0.196, 0.238, 0.59 + Math.cos(i * 5) * 0.108, 0.104, 0.281 + i * 0.045, foam, true);
    label(m, 'outfallWeir');
  });
}
