import { SPIN_PART } from '../../../engine/meshBuilder.js';
import type { CpuMesh, ModelMap } from '../../models.js';
import {
  Workshop,
  install,
  iron,
  ink,
  steel,
  porcelain,
  concrete,
  copper,
  brass,
  blue,
  leaf,
  lime,
  amber,
  mint,
  light,
  beacon,
  glass,
  cedar,
  paint,
} from '../workshop.js';
import { red, enamel, sand, flame, ladder, retrofit } from './fittings.js';

function lantern(m: Workshop, x: number, y: number, z: number, length: number) {
  const start = m.vertexCount;
  m.box(x, y - length * 0.5, z, 0.022, length, 0.024, ink);
  m.drum(x, y - length, z, 0.094, 0.16, amber, 6, 0.081);
  m.drum(x, y - length + 0.091, z, 0.052, 0.044, red, 6, 0.112);
  m.markSpinRange(start, SPIN_PART.PENDULUM, x, y);
}

export function buildFrontier(models: ModelMap<CpuMesh>) {
  install(models, 'shantyHutA', (m) => {
    // Corrugated lean-to with a pair of low, pallet-backed barricades.
    // The foot of the ladder stays free for the courtyard opening.
    m.box(-0.764, 0.297, 0.965, 0.619, 0.353, 0.41, iron, 0.119);
    m.box(-0.732, 0.508, 0.969, 0.566, 0.102, 0.408, steel, 0.119);
    m.box(-0.307, 0.242, 1.038, 0.417, 0.229, 0.355, cedar, -0.161);
    m.box(0.852, 1.479, 0.13, 0.052, 0.519, 0.051, brass);
    // Patchwork tin shop with a rooftop allotment and a tiny sleeping loft.
    m.box(0, 0.092, 0, 2.35, 0.184, 1.85, concrete);
    m.box(0, 0.642, 0, 2.119, 0.923, 1.487, cedar);
    m.box(-0.186, 1.14, 0, 1.921, 0.097, 1.649, iron);
    m.box(-0.367, 1.639, -0.128, 1.26, 0.939, 1.182, enamel);
    m.box(-0.372, 2.143, -0.1, 1.504, 0.111, 1.409, steel, 0, -0.112);
    for (let i = -2; i <= 2; i++) m.box(-0.372 + i * 0.262, 2.205 - i * 0.029, -0.1, 0.063, 0.051, 1.376, porcelain);
    m.planter(0.657, 1.102, -0.179, 0.692, 0.675);
    m.plate(0.66, 0.571, 0.752, 0.449, 0.737, iron);
    m.box(-0.41, 0.941, 0.788, 1.141, 0.067, 0.347, red, 0, 0, 0.261);
    for (let i = -1; i <= 1; i++) {
      m.plate(-0.419 + i * 0.262, 0.707, 0.754, 0.202, 0.233, light);
      m.plate(-0.404 + i * 0.243, 1.715, 0.477, 0.175, 0.239, amber);
    }
    ladder(m, 0.311, 0.14, 0.847, 1.272);
    m.box(0.892, 0.217, 0.883, 0.416, 0.111, 0.227, steel);
  });
  install(models, 'shantyHutB', (m) => {
    // Cargo cabins turned into a repair workshop, with a shutter and solar shade.
    m.course(0, 0, 0, 1.84, 1.253, 1.634, 0.113, blue);
    m.box(-0.276, 0.578, 0.844, 0.794, 1.13, 0.081, iron);
    for (let i = 0; i < 7; i++) m.plate(-0.276, 0.178 + i * 0.134, 0.887, 0.748, 0.064, steel);
    m.box(0, 1.267, 0.07, 1.941, 0.125, 1.78, brass);
    m.box(0.123, 1.773, -0.165, 1.34, 0.955, 1.218, copper);
    m.box(0.123, 2.271, -0.165, 1.528, 0.094, 1.357, porcelain);
    m.cells(0.181, 2.319, -0.334, 1.121, 0.851);
    m.box(0.373, 1.925, 0.573, 0.989, 0.059, 0.471, iron, 0, 0, 0.149);
    m.box(-0.711, 1.89, -0.476, 0.186, 1.278, 0.192, iron);
    m.plate(0.472, 0.664, 0.828, 0.526, 0.343, light);
    m.plate(0.313, 1.751, 0.452, 0.694, 0.237, amber);
    lantern(m, 0.644, 1.244, 0.92, 0.243);
  });

  install(models, 'marketStall', (m) => {
    for (const s of [-1, 1]) for (const d of [-1, 1]) m.box(s * 0.907, 0.843, d * 0.64, 0.079, 1.686, 0.083, cedar);
    m.box(0, 0.398, 0.272, 1.763, 0.792, 0.627, cedar);
    m.box(0, 0.788, 0.331, 1.878, 0.114, 0.767, sand);
    for (let i = -2; i <= 2; i++) {
      m.box(i * 0.424, 1.776, -0.061, 0.425, 0.073, 1.641, i % 2 ? porcelain : enamel, 0, 0, 0.184);
      m.box(i * 0.424, 1.562, 0.735, 0.415, 0.186, 0.067, i % 2 ? porcelain : enamel);
      m.drum(i * 0.326, 0.895, 0.362, 0.154, 0.155, [lime, red, brass, mint, leaf][i + 2], 5, 0.107);
    }
    m.box(0, 1.771, 0.746, 1.021, 0.397, 0.129, iron);
    m.plate(0, 1.779, 0.815, 0.856, 0.266, amber);
    lantern(m, -0.823, 1.526, 0.695, 0.252);
  });

  install(models, 'stringLightPole', (m) => {
    m.drum(-0.623, 0.165, 0, 0.127, 0.33, concrete, 6, 0.188);
    m.box(-0.623, 1.452, 0, 0.093, 2.295, 0.099, cedar);
    m.beam([-0.645, 2.066, 0], [-0.17, 2.488, 0], 0.062, copper);
    m.box(-0.431, 2.46, 0, 0.621, 0.072, 0.092, iron);
    const cord = Array.from({ length: 5 }, (_, i) => [-0.164 + i * 0.352, 2.066 + (i - 2.3) ** 2 * 0.074, 0] as const);
    m.addPipe(cord, 0.025, 4, ink);
    cord.forEach(([x, y, z], i) => lantern(m, x, y, z, i % 2 ? 0.143 : 0.243));
  });

  install(models, 'frontierGreenhouseTunnel', (m) => {
    for (const s of [-1, 1]) {
      m.box(s * 0.677, 0.161, 0, 0.628, 0.322, 2.775, cedar);
      m.box(s * 0.677, 0.365, 0, 0.56, 0.111, 2.616, leaf);
      m.box(s * 0.571, 1.538, 0, 1.233, 0.064, 2.879, glass, 0, -0.442 * s);
      m.box(s * 0.853, 1.324, 0, 0.108, 0.067, 2.863, s < 0 ? mint : paint([0.98, 0.273, 0.737], 0.96));
      for (const z of [-1.361, 0, 1.361]) {
        m.box(s * 1.113, 0.653, z, 0.11, 1.306, 0.122, porcelain);
        m.beam([s * 1.115, 1.315, z], [0, 1.842, z], 0.089, steel);
      }
      for (let i = -2; i <= 2; i++) m.drum(s * 0.69, 0.547, 0.513 * i, 0.238, 0.339, i % 2 ? lime : leaf, 5, 0.111);
    }
    m.box(0, 1.823, 0, 0.178, 0.084, 2.941, enamel);
  });

  install(models, 'waterCollector', (m) => {
    for (const s of [-1, 1]) {
      for (const d of [-1, 1]) m.beam([s * 0.441, 0, d * 0.441], [s * 0.299, 1.32, d * 0.299], 0.117, cedar);
      m.beam([s * 0.44, 0.153, s * 0.388], [-s * 0.34, 1.19, s * 0.349], 0.068, copper);
    }
    m.course(0, 1.221, 0, 1.113, 0.128, 1.099, 0.098, iron);
    m.drum(0, 1.838, 0, 0.519, 1.017, enamel, 8, 0.448);
    for (const y of [1.541, 2.182]) m.drum(0, y, 0, 0.538, 0.079, steel);
    // Flared rain dish and recessed inlet.
    m.drum(0, 2.481, 0, 0.65, 0.351, porcelain, 8, 0.264);
    m.drum(0, 2.654, 0, 0.571, 0.019, blue);
    m.drum(0, 2.671, 0, 0.12, 0.029, ink, 6);
    m.addPipe(
      [
        [0.36, 1.667, 0],
        [0.599, 1.667, 0],
        [0.599, 0.363, 0],
        [0.599, 0.363, 0.475],
      ],
      0.046,
      5,
      copper
    );
  });

  install(models, 'frontierBrazier', (m) => {
    m.drum(0, 0.111, 0, 0.24, 0.222, iron, 6, 0.315);
    m.drum(0, 0.443, 0, 0.29, 0.484, copper, 6, 0.159);
    m.drum(0, 0.697, 0, 0.325, 0.099, ink);
    m.drum(0, 0.764, 0, 0.271, 0.051, amber);
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 0.4,
        x = 0.156 * Math.cos(a),
        z = 0.156 * Math.sin(a);
      m.beam([x, 0.574, z], [x * 1.79, 0.825, z * 1.79], 0.056, steel);
      m.addPrism(x, 0.906, z, 5, 0.017, 0.102, 0.298, { ...flame, topOffsetX: 0.082 });
    }
    m.drum(0, 0.979, 0, 0.024, 0.419, light, 5, 0.136);
  });

  install(models, 'shrineGate', (m) => {
    m.box(0, 2.123, 0, 3.362, 0.197, 0.25, red);
    m.box(0, 2.021, 0, 2.896, 0.066, 0.292, amber);
    m.box(0, 2.355, 0.042, 0.764, 0.313, 0.219, iron);
    m.box(0, 2.599, 0, 3.631, 0.191, 0.411, ink);
    m.box(0, 2.489, 0, 3.39, 0.052, 0.418, mint);
    for (const s of [-1, 1]) {
      m.drum(1.381 * s, 0.155, 0, 0.248, 0.31, concrete, 6, 0.288);
      m.drum(1.381 * s, 0.328, 0, 0.221, 0.069, mint, 6);
      m.box(1.381 * s, 1.43, 0, 0.253, 2.18, 0.256, iron);
      m.box(s * 1.923, 2.669, 0, 0.557, 0.192, 0.394, ink, 0, s * 0.274);
      m.box(1.381 * s, 0.571, 0, 0.298, 0.294, 0.297, red);
      m.box(1.381 * s, 1.822, 0, 0.325, 0.099, 0.328, brass);
      m.beam([1.381 * s, 1.702, 0], [1.973 * s, 2.587, 0], 0.073, copper);
      lantern(m, s * 2.032, 2.619, 0, 0.462);
    }
  });

  buildPerimeter(models);
}

function buildPerimeter(models: ModelMap<CpuMesh>) {
  install(models, 'borderWallSegment', (m) => {
    m.course(0, 0, 0, 2.75, 0.28, 0.937, 0.13, iron);
    m.course(0, 0.277, 0, 2.66, 0.738, 0.61, 0.096, concrete);
    m.box(0, 1.041, 0, 2.711, 0.135, 0.67, steel);
    for (const x of [-1.078, 0, 1.078]) {
      m.box(x, 0.652, 0, 0.153, 0.785, 0.707, iron);
      for (const s of [-1, 1]) m.beam([x, 1.076, s * 0.153], [x, 1.543, s * 0.334], 0.067, iron);
    }
    for (const s of [-1, 1]) m.box(0, 1.49, 0.315 * s, 2.599, 0.042, 0.047, steel);
    for (const x of [-0.53, 0.53]) {
      m.plate(x, 0.793, 0.312, 0.854, 0.179, enamel);
      for (let i = -1; i <= 1; i++) m.plate(x + i * 0.172, 0.466, 0.314, 0.089, 0.176, brass);
    }
  });

  retrofit(models, 'searchlightWatchtower', (m) => {
    ladder(m, 0, 0.165, 0.637, 1.95);
    m.box(0, 2.082, 0.458, 1.261, 0.146, 0.528, copper);
    for (const x of [-0.368, 0, 0.368]) m.plate(x, 2.439, 0.628, 0.304, 0.073, amber);
    m.box(-0.476, 2.953, 0.116, 0.042, 0.841, 0.048, steel);
    m.box(-0.476, 3.071, 0.116, 0.085, 0.141, 0.086, porcelain);
    m.box(0.406, 2.114, -0.551, 0.441, 0.331, 0.263, brass);
  });

  install(models, 'securityBarrierArm', (m) => {
    for (const x of [-1.057, 0.95]) m.course(x, 0, 0, 0.607, 0.164, 0.657, 0.078, concrete);
    m.course(0.95, 0.157, 0, 0.553, 0.958, 0.539, 0.069, brass);
    m.plate(0.95, 0.659, 0.275, 0.392, 0.679, ink);
    for (let i = 0; i < 4; i++) m.plate(0.95, 0.431 + i * 0.056, 0.281, 0.285, 0.032, steel);
    m.plate(0.95, 0.83, 0.281, 0.226, 0.073, flame);
    m.drum(0.95, 1.201, 0, 0.105, 0.189, beacon);
    m.box(-1.051, 0.464, 0, 0.244, 0.615, 0.313, iron);
    m.box(-0.201, 0.787, 0, 1.87, 0.177, 0.139, porcelain);
    for (let i = 0; i < 6; i++) {
      const x = 0.471 - i * 0.283;
      m.addQuad([x, 0.7, 0.073], [x + 0.134, 0.7, 0.073], [x + 0.216, 0.874, 0.073], [x + 0.082, 0.874, 0.073], red);
      m.plate(x + 0.143, 0.879, 0, 0.134, 0.136, red, true);
    }
    m.addCylinder(0.617, 0.785, 0, 0.129, 0.129, 0.294, 8, { axis: 'z', ...ink });
    m.addCylinder(0.617, 0.785, 0.15, 0.087, 0.087, 0.024, 6, { axis: 'z', ...steel });
  });

  install(models, 'chevronPostRow', (m) => {
    m.course(0, 0, 0, 2.515, 0.139, 0.46, 0.059, concrete);
    for (let i = -2; i <= 2; i++) {
      const x = 0.484 * i;
      m.box(x, 0.415, 0, 0.105, 0.568, 0.125, steel);
      m.box(x, 0.474, 0, 0.387, 0.386, 0.249, ink);
      m.plate(x, 0.469, 0.129, 0.323, 0.325, brass);
      const sign = i > 0 ? 1 : -1;
      for (const s of [-1, 1]) {
        const y = 0.469 + s * 0.159;
        m.addQuad(
          [x + 0.139 * sign, 0.469, 0.133],
          [x, 0.469, 0.133],
          [x - 0.143 * sign, y, 0.133],
          [x - 0.009 * sign, y, 0.133],
          ink,
          [0, 0, 1]
        );
      }
      m.plate(x, 0.672, 0, 0.21, 0.166, porcelain, true);
    }
  });

  install(models, 'tankTrapCluster', (m) => {
    for (const [x, z, yaw] of [
      [-0.51, -0.272, 0.144],
      [0.481, -0.249, 0.868],
      [-0.248, 0.412, 1.26],
      [0.456, 0.419, 0.24],
    ]) {
      const brace = new Workshop();
      for (const angle of [-0.731, 0.731]) brace.box(0, 0, 0, 0.161, 0.999, 0.143, iron, 0, angle);
      brace.box(0, 0, 0, 0.157, 0.162, 0.893, steel, 0, 0, 0.61);
      brace.addCylinder(0, 0, 0, 0.116, 0.116, 0.242, 6, { ...copper, axis: 'z' });
      for (const s of [-1, 1]) brace.box(0.258 * s, 0.289, 0, 0.185, 0.103, 0.17, brass, 0, -0.731 * s);
      m.merge(brace, x, 0.414, z, 0, yaw);
    }
  });
}
