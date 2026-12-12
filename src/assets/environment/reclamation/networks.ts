import { SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  Workshop,
  ink,
  steel,
  iron,
  porcelain,
  glass,
  concrete,
  brass,
  blue,
  amber,
  beacon,
  light,
  leaf,
  moss,
} from '../workshop.js';
import {
  type Relics,
  edges,
  rust,
  oxide,
  saffron,
  magenta,
  coolant,
  violet,
  ballast,
  creeper,
  gauge,
  windmill,
} from './salvage.js';

export const transit: Relics = {
  reclaimCableCar(m) {
    ballast(m, 'ties');
    for (const s of edges) {
      m.beam([s * 0.647, 0.114, -0.544], [s * 0.279, 2.689, -0.544], 0.143, rust);
      m.box(s * 0.642, 0.308, -0.541, 0.304, 0.427, 0.373, concrete);
      m.box(s * 0.48, 2.576, 0.208, 0.863, 0.119, 0.128, saffron);
    }
    m.box(0, 2.584, -0.192, 0.184, 0.221, 1.116, iron);
    m.drum(0, 2.793, -0.535, 0.33, 0.152, steel, 8);
    m.drum(0, 2.884, -0.535, 0.151, 0.096, amber, 6);
    m.box(-0.044, 2.496, 0.208, 0.31, 0.239, 0.231, steel);
    const start = m.vertexCount;
    m.box(-0.044, 2.144, 0.209, 0.069, 0.63, 0.075, ink);
    m.course(-0.044, 1.739, 0.202, 1.021, 0.152, 0.89, 0.159, saffron);
    m.course(-0.044, 0.736, 0.202, 0.945, 0.519, 0.804, 0.134, oxide);
    m.course(-0.044, 1.193, 0.202, 0.891, 0.558, 0.767, 0.132, glass);
    for (const s of edges) {
      m.box(-0.044 + s * 0.285, 1.453, 0.591, 0.057, 0.543, 0.053, porcelain);
      m.box(-0.044 + s * 0.392, 1.01, 0.203, 0.164, 0.397, 0.698, rust);
    }
    gauge(m, -0.044, 1.003, 0.606, 0.469, magenta);
    m.markSpinRange(start, SPIN_PART.PENDULUM, -0.044, 2.511);
    creeper(m, -0.624, 0.856, -0.45, 0.591);
  },
  reclaimNightStop(m) {
    ballast(m);
    m.box(-0.159, 0.212, 0.083, 1.467, 0.153, 1.226, rust);
    for (const s of edges) {
      m.box(-0.151 + s * 0.561, 1.039, -0.327, 0.106, 1.571, 0.152, iron);
      m.beam([-0.151 + s * 0.561, 1.276, -0.327], [-0.151 + s * 0.561, 1.852, 0.305], 0.059, steel);
    }
    m.box(-0.15, 1.867, 0.007, 1.48, 0.123, 1.144, oxide, 0, 0, -0.142);
    for (let j = -2; j <= 2; j++)
      m.box(-0.149 + j * 0.254, 1.932, 0.003, 0.102, 0.059, 1.081, j === 0 ? glass : steel, 0, 0, -0.142);
    m.box(-0.367, 0.623, -0.048, 0.729, 0.119, 0.384, brass);
    m.box(-0.367, 0.44, -0.085, 0.237, 0.333, 0.176, iron);
    m.box(0.214, 0.765, -0.105, 0.346, 0.963, 0.409, blue);
    gauge(m, 0.214, 1.065, 0.129, 0.311, coolant);
    m.box(0.709, 1.171, 0.569, 0.073, 2.284, 0.093, steel);
    m.box(0.655, 2.204, 0.577, 0.464, 0.554, 0.155, ink);
    for (const s of edges) m.box(0.662 + s * 0.085, 2.193, 0.669, 0.074, 0.258, 0.064, magenta, 0, s * 0.396);
    creeper(m, -0.738, 1.917, 0.538, 0.815);
    for (let j = 0; j < 7; j++)
      m.plate(-0.719 + j * 0.187, 0.293, 0.594, 0.125, 0.049, j === 4 ? rust : porcelain, true);
  },
  reclaimTramBones(m) {
    ballast(m, 'ties');
    const cab = new Workshop();
    cab.box(0, 0.415, 0, 1.558, 0.472, 0.999, oxide);
    cab.box(0, 0.301, 0, 1.692, 0.139, 1.059, iron);
    cab.box(-0.735, 0.949, 0, 0.119, 1.199, 1.012, steel);
    cab.box(0.692, 0.914, -0.436, 0.116, 0.99, 0.163, rust);
    cab.box(-0.178, 1.486, -0.033, 1.343, 0.128, 1.104, porcelain);
    for (let i = 0; i < 4; i++) {
      const x = -0.592 + i * 0.378;
      cab.box(x, 1.022, -0.455, 0.337, 0.795, 0.068, i % 2 ? glass : steel);
      cab.box(x, 0.793, 0.016, 0.273, 0.224, 0.351, i % 2 ? rust : brass);
      cab.box(x, 1.058, 0.46, 0.048, 0.81, 0.067, steel, 0, i === 3 ? -0.266 : 0);
    }
    cab.box(-0.048, 1.371, 0.454, 1.527, 0.089, 0.121, rust, 0, -0.107);
    cab.box(0, 0.531, 0.5, 1.526, 0.062, 0.048, coolant);
    cab.vent(-0.322, 1.552, -0.111, 0.726, 0.596);
    m.merge(cab, { rot: [-0.019, -0.058, 0.089], pos: [0.066, 0.099, 0], scale: [0.941, 1, 1] });
    creeper(m, -0.547, 1.534, 0.484, 1.021);
    creeper(m, 0.381, 1.569, 0.527, 0.513);
    for (const x of [-0.391, 0.467]) m.box(x, 0.299, 0.451, 0.218, 0.153, 0.166, rust);
    m.addFoliageCluster(0.464, 0.728, 0.474, 0.21, { puffCount: 2, oliveColor: moss.color, darkColor: leaf.color });
  },
  reclaimFareGates(m) {
    ballast(m, 'service');
    for (const s of edges) {
      m.course(s * 0.502, 0.121, 0, 0.447, 0.915, 1.371, 0.131, s < 0 ? blue : rust);
      m.course(s * 0.502, 1.031, 0, 0.468, 0.098, 1.391, 0.138, iron);
      m.plate(s * 0.504, 1.136, 0.328, 0.267, 0.297, glass, true);
      m.plate(s * 0.504, 1.142, 0.328, 0.193, 0.058, s < 0 ? coolant : amber, true);
      for (let j = 0; j < 3; j++) m.plate(s * 0.502, 0.54 + j * 0.086, 0.691, 0.168, 0.047, steel);
    }
    m.addPrism(-0.226, 0.741, 0.05, 6, 0.132, 0.116, 0.207, { ...saffron, axis: 'x' });
    for (let j = 0; j < 3; j++) {
      const a = (2 * Math.PI * j) / 3;
      m.beam([-0.206, 0.741, 0.05], [0.216, 0.741 + 0.309 * Math.sin(a), 0.05 + 0.309 * Math.cos(a)], 0.067, porcelain);
    }
    m.box(-0.5, 1.298, -0.467, 0.096, 0.468, 0.093, steel);
    gauge(m, -0.501, 1.417, -0.451, 0.371, magenta);
    creeper(m, 0.627, 1.114, 0.63, 0.817);
  },
};

export const power: Relics = {
  reclaimCloudMill(m) {
    ballast(m, 'heath');
    m.drum(0, 1.152, -0.119, 0.093, 2.111, porcelain, 7, 0.206);
    m.drum(0, 0.466, -0.119, 0.258, 0.765, rust, 7, 0.374);
    m.drum(0, 1.474, -0.119, 0.167, 0.135, saffron, 7);
    m.box(0, 2.108, -0.202, 0.352, 0.293, 0.621, oxide);
    windmill(m, 0, 0.134, 2.105, 0.859, 3, saffron);
    m.box(-0.436, 0.477, -0.378, 0.479, 0.671, 0.53, steel);
    m.vent(-0.436, 0.814, -0.378, 0.374, 0.414);
    m.addPipe(
      [
        [0.104, 1.719, -0.128],
        [0.216, 0.946, -0.129],
        [0.39, 0.411, -0.098],
        [0.617, 0.13, 0.344],
      ],
      0.053,
      5,
      coolant
    );
    gauge(m, 0, 0.466, 0.212, 0.341, amber);
    for (const s of edges) m.beam([s * 0.481, 0.161, 0.551], [s * 0.102, 1.418, -0.117], 0.046, iron);
  },
  reclaimHelixDynamo(m) {
    ballast(m, 'service');
    m.drum(0, 0.488, 0, 0.399, 0.722, oxide, 8, 0.569);
    m.drum(0, 0.81, 0, 0.452, 0.169, iron);
    m.drum(0, 1.62, 0, 0.103, 1.864, steel, 6);
    const start = m.vertexCount;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      for (let j = 0; j < 4; j++) {
        const p = a + j * 0.419;
        const r = j === 0 ? 0.081 : 0.687;
        const next = j === 3 ? 0.081 : 0.687;
        m.beam(
          [Math.sin(p) * r, 0.938 + 0.37 * j, Math.cos(p) * r],
          [Math.sin(p + 0.419) * next, 1.308 + 0.37 * j, Math.cos(p + 0.419) * next],
          0.171,
          i === 0 ? rust : j % 2 ? porcelain : blue
        );
      }
    }
    m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
    m.drum(0, 2.493, 0, 0.121, 0.122, beacon, 6);
    for (const s of edges) {
      m.box(s * 0.552, 0.371, -0.222, 0.332, 0.462, 0.662, steel);
      m.vent(s * 0.552, 0.604, -0.222, 0.286, 0.524);
    }
    gauge(m, 0, 0.521, 0.471, 0.394, coolant);
  },
  reclaimArcNode(m) {
    ballast(m, 'service');
    m.course(0, 0.129, -0.093, 1.444, 0.906, 1.224, 0.183, oxide);
    m.box(0, 1.076, -0.096, 1.542, 0.148, 1.326, iron);
    for (let i = -1; i <= 1; i++) {
      const x = i * 0.468,
        y = i === 0 ? 1.958 : 1.763;
      m.drum(x, (1.12 + y) * 0.5, -0.136, 0.071, y - 1.12, brass, 6);
      for (let j = 0; j < 4; j++) m.drum(x, 1.231 + (j * (y - 1.264)) / 4, -0.136, 0.173, 0.074, porcelain, 6, 0.214);
      m.drum(x, y, -0.136, 0.116, 0.145, coolant, 6);
      m.addPipe(
        [
          [x, y, -0.136],
          [x + 0.097, y - 0.172, 0.281],
          [x + 0.212, 1.213, 0.304],
        ],
        0.036,
        5,
        ink
      );
    }
    for (const s of edges) {
      m.box(s * 0.727, 0.658, -0.105, 0.096, 0.693, 0.859, steel);
      for (let j = -1; j <= 1; j++) m.box(s * 0.796, 0.615, -0.105 + j * 0.242, 0.152, 0.692, 0.124, rust);
    }
    gauge(m, 0, 0.642, 0.531, 0.728, amber);
  },
  reclaimSunFarm(m) {
    ballast(m, 'heath');
    m.box(0, 0.329, -0.067, 1.082, 0.451, 0.867, iron);
    for (const s of edges) {
      m.beam([s * 0.305, 0.385, 0], [s * 0.51, 1.038, -0.079], 0.134, rust);
      const panel = new Workshop();
      panel.cells(0, 0, 0, 0.795, 1.63, 3);
      panel.box(0, -0.046, 0, 0.134, 0.095, 1.524, steel);
      if (s === 1) {
        panel.box(0.065, 0.103, 0.467, 0.427, 0.044, 0.227, ink, 0.514);
        panel.box(0.041, 0.12, 0.473, 0.037, 0.03, 0.573, brass, 0.828);
      }
      m.merge(panel, { pos: [s * 0.439, 0.998, -0.083], rot: [s === 1 ? 0.299 : 0.687, 0, -s * 0.063] });
    }
    m.addPipe(
      [
        [-0.437, 0.858, 0.062],
        [-0.461, 0.578, 0.369],
        [-0.598, 0.267, 0.311],
        [-0.538, 0.164, -0.531],
      ],
      0.051,
      6,
      oxide
    );
    gauge(m, 0, 0.384, 0.363, 0.369, coolant);
    m.box(0, 0.22, 0.691, 0.881, 0.128, 0.168, steel);
    for (let i = -2; i <= 2; i++) m.plate(i * 0.141, 0.288, 0.691, 0.076, 0.12, i === 1 ? light : saffron, true);
  },
};

export const signal: Relics = {
  reclaimLastBroadcast(m) {
    ballast(m);
    for (const s of edges) {
      m.beam([s * 0.621, 0.143, -0.231], [s * 0.134, 2.183, -0.231], 0.138, oxide);
      for (let j = 0; j < 3; j++) {
        const r = 0.584 - 0.147 * j;
        m.beam(
          [s * r, 0.349 + 0.586 * j, -0.227],
          [-s * (r - 0.153), 0.937 + 0.586 * j, -0.225],
          0.064,
          j % 2 ? steel : rust
        );
      }
      m.box(s * 0.347, 2.167, -0.227, 0.137, 0.747, 0.241, porcelain, 0, -s * 0.141);
      m.box(s * 0.312, 2.379, -0.088, 0.144, 0.127, 0.072, magenta);
    }
    m.box(0, 2.072, -0.232, 0.964, 0.109, 0.196, iron);
    m.box(0, 2.529, -0.228, 0.048, 0.817, 0.058, steel);
    m.box(0, 2.903, -0.227, 0.088, 0.091, 0.084, beacon);
    m.addPrism(-0.357, 1.414, -0.061, 8, 0.341, 0.197, 0.283, { ...blue, axis: 'z' });
    m.addPrism(-0.357, 1.414, 0.101, 8, 0.22, 0.291, 0.076, { ...porcelain, axis: 'z' });
    m.box(-0.357, 1.414, 0.239, 0.069, 0.069, 0.223, brass);
    m.box(0.236, 0.498, 0.387, 0.792, 0.746, 0.512, rust);
    m.vent(0.236, 0.871, 0.39, 0.671, 0.401);
    gauge(m, 0.236, 0.564, 0.652, 0.464, coolant);
    m.addPipe(
      [
        [0.301, 0.927, 0.469],
        [0.669, 1.101, 0.244],
        [0.578, 1.703, -0.144],
        [0.354, 2.093, -0.146],
      ],
      0.036,
      5,
      ink
    );
  },
  reclaimEchoBasin(m) {
    ballast(m, 'gravel');
    m.drum(0, 0.713, 0, 0.211, 1.138, blue, 8, 0.451);
    for (const s of edges)
      for (const t of edges) m.beam([s * 0.574, 0.157, t * 0.568], [s * 0.178, 1.227, t * 0.134], 0.131, rust);
    m.drum(0, 1.274, 0, 0.478, 0.167, iron);
    m.drum(0, 1.438, 0, 0.216, 0.218, steel);
    const start = m.vertexCount,
      reflector = new Workshop();
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6,
        b = a + Math.PI / 6;
      const p: [number, number, number] = [0.806 * Math.cos(a), 0.345, 0.806 * Math.sin(a)];
      const q: [number, number, number] = [0.806 * Math.cos(b), 0.345, 0.806 * Math.sin(b)];
      if (i !== 0 && i !== 4) {
        reflector.addTriangle([0, 0, 0], q, p, null, null, null, i % 4 ? porcelain : oxide);
        reflector.addTriangle([0, 0, 0], p, q, null, null, null, blue);
      }
      reflector.beam([0, 0, 0], p, 0.043, iron);
      reflector.beam(p, q, 0.047, i % 3 ? steel : brass);
      if (i % 4 === 2) reflector.beam(p, [0, 1.021, 0], 0.034, steel);
    }
    reflector.drum(0, 1.042, 0, 0.089, 0.226, coolant, 6);
    m.merge(reflector, { pos: [0, 1.552, 0], rot: [0.664, 0, 0] });
    m.markSpinRange(start, SPIN_PART.CRANE_Y, 0, 0);
    gauge(m, 0, 0.491, 0.382, 0.344, amber);
  },
  reclaimRangeScanner(m) {
    ballast(m);
    for (let i = 0; i < 3; i++) {
      const a = (i * 2 * Math.PI) / 3;
      const x = Math.sin(a),
        z = Math.cos(a);
      m.beam([x * 0.712, 0.127, z * 0.712], [x * 0.121, 1.239, z * 0.121], 0.137, saffron);
      m.drum(x * 0.707, 0.134, z * 0.707, 0.139, 0.22, steel, 6, 0.205);
    }
    m.drum(0, 1.246, 0, 0.381, 0.249, iron, 8, 0.232);
    m.drum(0, 1.393, 0, 0.302, 0.097, magenta);
    const start = m.vertexCount;
    m.course(0, 1.424, 0, 0.721, 0.579, 0.613, 0.109, porcelain);
    m.box(0, 1.714, 0.304, 0.597, 0.379, 0.117, ink);
    m.addPrism(-0.106, 1.716, 0.433, 10, 0.154, 0.183, 0.197, { ...iron, axis: 'z' });
    m.addPrism(-0.106, 1.716, 0.542, 8, 0.082, 0.121, 0.046, { ...coolant, axis: 'z' });
    m.box(0.163, 1.72, 0.379, 0.083, 0.24, 0.044, amber);
    m.box(0, 2.046, 0, 0.54, 0.107, 0.408, blue);
    m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
    m.box(-0.406, 0.346, -0.064, 0.579, 0.416, 0.503, rust);
    m.vent(-0.406, 0.555, -0.064, 0.457, 0.336);
  },
  reclaimDeadChannel(m) {
    ballast(m, 'heath');
    for (const s of edges) {
      const tv = new Workshop();
      tv.box(0, 0, 0, 0.698, 0.661, 0.759, s > 0 ? violet : oxide);
      tv.box(0, 0, 0.366, 0.608, 0.503, 0.062, ink);
      for (let j = -3; j <= 3; j++)
        tv.plate(j * 0.076, 0.015, 0.402, 0.054, 0.386, j === s ? magenta : j % 2 ? blue : glass);
      tv.vent(0, 0.331, 0, 0.524, 0.397);
      m.merge(tv, { pos: [s * 0.378, 0.527, 0.223], rot: [0.116, s * 0.102, -s * 0.082] });
    }
    m.box(-0.138, 1.08, -0.242, 0.091, 1.074, 0.11, steel);
    for (let i = -2; i <= 2; i++)
      m.box(-0.14, 1.37 + i * 0.094, -0.239, 1.091 - i * 0.14, 0.042, 0.054, i === 2 ? rust : porcelain, 0, 0.171);
    m.addPipe(
      [
        [-0.134, 1.416, -0.247],
        [-0.581, 1.229, -0.483],
        [-0.705, 0.732, -0.218],
      ],
      0.035,
      5,
      ink
    );
    creeper(m, 0.591, 0.926, 0.615, 0.709);
  },
};
