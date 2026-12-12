import { SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  type Workshop,
  type Paint,
  ink,
  iron,
  amber,
  brass,
  copper,
  porcelain,
  glass,
  light,
  cedar,
  leaf,
  moss,
  lime,
  beacon,
} from '../workshop.js';
import {
  type Patch,
  aqua,
  bank,
  basalt,
  bloom,
  chime,
  clay,
  coral,
  fabric,
  garnet,
  honey,
  jade,
  jewel,
  linen,
  polar,
  pool,
  pulse,
  sides,
  sparkle,
  steps,
  tuft,
} from './details.js';

function bee(m: Workshop, x: number, y: number, z: number, orbit = true) {
  const start = m.vertexCount;
  m.box(x, y, z, 0.192, 0.119, 0.121, honey);
  m.box(x, y, z, 0.059, 0.127, 0.126, ink);
  m.box(x - 0.114, y, z, 0.068, 0.092, 0.104, iron);
  for (const s of sides) m.box(x + 0.015, y + 0.075, z + s * 0.084, 0.129, 0.023, 0.166, aqua, 0, 0, -s * 0.461);
  m.markSpinRange(start, orbit ? SPIN_PART.RADAR_Y : SPIN_PART.BOB_Y, 0, 0);
}

function comb(m: Workshop, x: number, y: number, z: number, r: number) {
  for (let j = 0; j < 7; j++) {
    const a = (j * Math.PI) / 3 + Math.PI / 6,
      dx = x + (j ? r * 1.78 * Math.cos(a) : 0),
      dy = y + (j ? r * 1.78 * Math.sin(a) : 0);
    m.addPrism(dx, dy, z, 6, r, r, 0.153, { ...honey, axis: 'z', capBottom: false });
    m.addPrism(dx, dy, z + 0.079, 6, r * 0.743, r * 0.743, 0.011, {
      ...(j % 3 ? ink : amber),
      axis: 'z',
      capBottom: false,
    });
  }
}

export const bees: Patch = {
  frontierQueenCell(m) {
    bank(m);
    m.drum(0, 0.784, 0, 0.624, 1.278, ink, 6, 0.415);
    for (let j = 0; j < 3; j++) {
      const y = 1.423 + 0.423 * j,
        r = 0.788 - 0.069 * j;
      m.drum(0, y + 0.166, 0, r, 0.332, j % 2 ? copper : honey, 6, r - 0.155);
      m.drum(0, y + 0.377, 0, r - 0.057, 0.09, ink, 6, r);
    }
    m.drum(0, 2.858, 0, 0.266, 0.332, honey, 6, 0.634);
    m.drum(0, 3.08, 0, 0.105, 0.119, amber, 6, 0.239);
    m.drum(0, 3.236, 0, 0.031, 0.194, brass, 5, 0.091);
    comb(m, 0, 0.906, 0.478, 0.239);
    for (const s of sides) m.beam([s * 0.78, 0.145, -0.291], [s * 0.463, 1.793, -0.14], 0.137, brass);
    bee(m, 0.59, 3.245, 0.133);
    tuft(m, -0.524, 0.494, 0.39);
  },
  frontierGlassPollen(m) {
    bank(m);
    m.drum(0, 0.417, 0, 0.78, 0.544, brass, 10, 0.632);
    m.drum(0, 0.751, 0, 0.836, 0.123, ink, 10);
    m.drum(0, 1.294, 0, 0.763, 0.963, jade, 10, 0.778);
    m.drum(0, 2.03, 0, 0.289, 0.51, glass, 10, 0.763);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      m.beam(polar(a, 0.773, 0.749), polar(a, 0.773, 1.786), 0.063, linen);
      m.beam(polar(a, 0.773, 1.786), polar(a, 0.294, 2.279), 0.06, honey);
    }
    m.drum(0, 2.362, 0, 0.169, 0.155, honey, 8, 0.385);
    jewel(m, 0, 2.558, 0, 0.184, 0.347, amber, honey);
    m.box(0, 0.827, 0.727, 0.519, 0.959, 0.196, ink);
    for (const s of sides) m.plate(0.097 * s, 0.786, 0.83, 0.158, 0.681, amber);
    steps(m, 0, 0.289, 0.761, 0.591, 2);
    bee(m, 0.642, 2.241, 0.303);
  },
  frontierDroneNest(m) {
    bank(m);
    m.course(0, 0.145, -0.14, 1.475, 1.075, 1.112, 0.216, iron);
    m.course(0, 1.22, -0.14, 1.703, 0.129, 1.313, 0.217, honey);
    comb(m, 0.012, 0.774, 0.426, 0.22);
    m.cells(0.007, 1.349, -0.213, 1.002, 0.696);
    m.box(0, 0.827, -0.716, 0.894, 0.674, 0.064, ink);
    for (let j = -2; j <= 2; j++) m.box(0.163 * j, 0.825, -0.754, 0.092, 0.533, 0.035, j === -1 ? amber : brass);
    for (const s of sides) {
      m.box(s * 0.65, 0.824, 0.306, 0.155, 1.33, 0.202, brass);
      jewel(m, s * 0.65, 1.521, 0.307, 0.121, 0.201, amber);
    }
    bee(m, 0.521, 1.984, -0.26);
    bee(m, -0.521, 2.176, 0.26);
  },
  frontierSunflower(m) {
    bank(m);
    m.drum(-0.114, 0.532, 0, 0.54, 0.774, copper, 8, 0.663);
    m.drum(-0.114, 0.976, 0, 0.591, 0.117, honey, 8);
    m.box(-0.114, 1.28, 0, 0.141, 0.503, 0.182, iron);
    m.addPrism(-0.114, 1.477, 0.131, 8, 0.261, 0.239, 0.261, { ...ink, axis: 'z' });
    const start = m.vertexCount;
    for (let j = 0; j < 10; j++) {
      const a = j * Math.PI * 0.2;
      m.box(
        -0.114 + Math.cos(a) * 0.347,
        1.477 + Math.sin(a) * 0.347,
        0.186,
        0.343,
        0.147,
        0.072,
        j % 2 ? honey : amber,
        0,
        a
      );
    }
    m.markSpinRange(start, SPIN_PART.TURBINE_Z, -0.114, 1.477);
    for (let j = 0; j < 3; j++) {
      m.drum(0.603, 0.371 + j * 0.247, 0.24, 0.184, 0.246, j % 2 ? ink : brass, 6);
      m.plate(-0.105, 0.324 + j * 0.222, 0.643 - j * 0.026, 0.397, 0.075, ink);
    }
    tuft(m, -0.608, 0.395, 0.41);
    tuft(m, 0.413, -0.495, 0.521);
    bee(m, -0.103, 1.208, 0.815, false);
  },
  frontierBroodBeds(m) {
    bank(m);
    for (let j = 0; j < 3; j++) {
      const x = (j - 1) * 0.492,
        h = j === 1 ? 1.251 : 0.837,
        z = j === 1 ? -0.367 : -0.147;
      m.drum(x, 0.145 + h * 0.5, z, 0.236, h, j === 1 ? jade : glass, 6);
      for (const y of [0.267, h + 0.098]) m.drum(x, y, z, 0.261, 0.116, honey, 6);
      m.drum(x, h + 0.235, z, 0.054, 0.158, amber, 6, 0.212);
      m.plate(x, h * 0.51 + 0.141, z + 0.208, 0.081, h * 0.53, aqua);
      jewel(m, x, 0.444, 0.369, 0.162, 0.361, j % 2 ? bloom : amber, leaf);
      tuft(m, x, 0.422, 0.252);
    }
    m.box(0, 0.235, 0.382, 1.451, 0.162, 0.363, cedar);
    bee(m, 0.21, 1.047, 0.632, false);
  },
};

function pennant(m: Workshop, x: number, y: number, z: number, c: Paint) {
  const start = m.vertexCount;
  m.box(x, y - 0.288, z, 0.191, 0.578, 0.034, c);
  m.plate(x, y - 0.103, z + 0.019, 0.136, 0.043, linen);
  m.plate(x, y - 0.427, z + 0.019, 0.121, 0.051, honey);
  jewel(m, x, y - 0.61, z, 0.054, 0.1, brass);
  m.markSpinRange(start, SPIN_PART.PENDULUM, x, y);
}

export const wayfarer: Patch = {
  frontierVotiveArch(m) {
    bank(m, clay);
    for (const s of sides) {
      const x = 0.614 * s;
      m.drum(x, 0.477, 0, 0.253, 0.664, basalt, 6, 0.332);
      m.box(x, 1.666, 0, 0.193, 1.996, 0.237, garnet);
      m.box(x, 1.619, 0.124, 0.041, 1.579, 0.045, brass);
      m.beam([0, 3.133, 0], [s * 0.884, 2.531, 0], 0.185, linen);
      m.beam([0, 3.324, 0], [s * 0.928, 2.69, 0], 0.087, brass);
      chime(m, s * 0.816, 2.489, 0, 0.454);
      tuft(m, x, 0.433, 0.439);
    }
    m.box(0, 2.34, 0, 1.929, 0.14, 0.322, garnet);
    for (let i = -1; i <= 1; i++) pennant(m, i * 0.287, 2.292, 0.133, i ? jade : garnet);
    jewel(m, 0, 3.313, 0, 0.183, 0.503, light, brass);
    for (let j = 0; j < 5; j++) m.box(0, 0.171, j * 0.331 - 0.655, 0.686, 0.058, 0.282, j % 2 ? porcelain : clay);
  },
  frontierWindAltar(m) {
    bank(m, basalt);
    for (let j = 0; j < 3; j++) m.drum(0, 0.27 + j * 0.236, 0, 0.801 - j * 0.134, 0.248, j % 2 ? brass : clay, 8);
    m.drum(0, 1.68, 0, 0.16, 1.701, linen, 5, 0.441);
    m.drum(0, 2.62, 0, 0.307, 0.181, brass, 6, 0.184);
    jewel(m, 0, 2.791, 0, 0.175, 0.336, aqua, jade);
    for (const s of sides) {
      m.beam([0, 2.323, 0], [s * 0.849, 1.859, 0], 0.064, garnet);
      for (let j = 0; j < 3; j++)
        pennant(m, s * (0.352 + j * 0.221), 2.112 - j * 0.119, 0.031, [coral, garnet, jade][j]);
      m.drum(0.53 * s, 0.738, 0.375, 0.081, 0.298, ink, 6, 0.129);
      jewel(m, 0.53 * s, 0.947, 0.375, 0.124, 0.243, sparkle);
    }
  },
  frontierEchoShrine(m) {
    bank(m, basalt);
    m.drum(0, 0.295, 0, 0.672, 0.3, porcelain, 8, 0.836);
    m.drum(0, 0.48, 0, 0.589, 0.07, ink);
    m.drum(0, 0.538, 0, 0.393, 0.046, pulse);
    for (const s of sides) {
      m.box(0.562 * s, 1.201, -0.269, 0.177, 1.597, 0.223, clay);
      m.box(0.562 * s, 1.201, -0.146, 0.041, 1.451, 0.027, light);
      m.box(0.562 * s, 2.016, -0.269, 0.268, 0.104, 0.314, brass);
      chime(m, 0.562 * s, 1.991, -0.096, 0.457, aqua);
      tuft(m, 0.567 * s, 0.429, 0.453, moss);
    }
    // A fragmented, suspended effigy of a robed pilgrim.
    const start = m.vertexCount;
    for (let j = 0; j < 5; j++)
      m.drum(0, 0.824 + j * 0.186, 0, 0.312 - j * 0.036, 0.143, j % 2 ? pool : pulse, 6, 0.351 - j * 0.036);
    m.drum(0, 1.757, 0, 0.237, 0.136, aqua, 6, 0.167);
    jewel(m, 0, 2.018, 0, 0.206, 0.386, light, pool, 7);
    m.drum(0, 2.351, 0, 0.314, 0.049, pulse, 10);
    m.markSpinRange(start, SPIN_PART.BOB_Y, 0, 0);
  },
  frontierTradeBell(m) {
    bank(m, clay);
    for (const s of sides) {
      m.beam([0.748 * s, 0.145, 0], [0.469 * s, 1.716, 0], 0.136, cedar);
      m.box(0.661 * s, 0.44, 0.235, 0.282, 0.539, 0.296, garnet);
      pennant(m, 0.761 * s, 1.612, 0, jade);
    }
    m.box(0, 1.661, 0, 1.816, 0.14, 0.207, brass);
    m.box(0, 1.791, 0, 1.412, 0.121, 0.288, linen);
    const start = m.vertexCount;
    m.drum(0, 1.47, 0, 0.073, 0.301, ink, 6);
    m.drum(0, 1.069, 0, 0.228, 0.539, honey, 10, 0.349);
    m.drum(0, 0.765, 0, 0.334, 0.088, brass, 10, 0.43);
    jewel(m, 0, 0.647, 0, 0.094, 0.233, ink);
    m.markSpinRange(start, SPIN_PART.PENDULUM, 0, 1.597);
    steps(m, 0, 0.382, 0.164, 0.681, 3, basalt);
    tuft(m, -0.448, -0.58, 0.316);
    tuft(m, 0.468, -0.522, 0.425);
  },
  frontierCrossroads(m) {
    bank(m, clay);
    m.drum(-0.208, 0.844, -0.202, 0.066, 1.398, cedar, 6, 0.117);
    jewel(m, -0.208, 1.607, -0.202, 0.128, 0.246, amber, brass);
    for (let i = 0; i < 3; i++) {
      const s = i % 2 ? -1 : 1,
        y = 0.788 + i * 0.267;
      m.box(-0.208 + s * 0.192, y, -0.08, 0.786, 0.197, 0.102, [jade, garnet, brass][i]);
      for (let j = -1; j <= 1; j++) m.plate(-0.208 + s * (0.233 + 0.146 * j), y, -0.023, 0.055, 0.108, linen);
    }
    for (let j = 0; j < 4; j++)
      m.drum(
        0.464,
        0.236 + j * 0.154,
        0.253,
        0.316 - j * 0.06,
        0.158,
        j % 2 ? porcelain : basalt,
        6,
        0.347 - j * 0.061,
        0.814
      );
    chime(m, 0.276, 1.297, -0.051, 0.362);
    for (let j = -1; j <= 1; j++) tuft(m, j * 0.371, 0.528, 0.28 + j * 0.067);
  },
};

function spyglass(m: Workshop, x: number, y: number, z: number) {
  m.drum(x, y + 0.144, z, 0.066, 0.288, iron, 6, 0.093);
  const start = m.vertexCount;
  m.addPrism(x, y + 0.319, z, 8, 0.125, 0.069, 0.483, { ...brass, axis: 'z' });
  m.addPrism(x, y + 0.319, z + 0.258, 8, 0.092, 0.135, 0.042, { ...pool, axis: 'z' });
  m.markSpinRange(start, SPIN_PART.CRANE_Y, x, z);
}

function lodge(m: Workshop, x: number, y: number, z: number, r: number, c: Paint) {
  m.drum(x, y + 0.303, z, r, 0.606, linen, 10);
  m.drum(x, y + 0.595, z, r + 0.079, 0.096, c, 10);
  fabric(
    m,
    x,
    z,
    [
      [y + 0.637, r + 0.073],
      [y + 0.939, r * 0.416],
      [y + 1.169, 0.068],
    ],
    linen,
    c
  );
  m.drum(x, y + 1.193, z, 0.038, 0.106, brass, 5, 0.076);
  m.box(x, y + 0.303, z + r * 0.914, 0.394, 0.563, 0.147, iron);
  for (const s of sides) m.plate(x + s * 0.083, y + 0.307, z + r * 0.914 + 0.078, 0.13, 0.447, amber);
  for (const s of sides) {
    m.box(x + s * r * 0.449, y + 0.321, z - r * 0.79, 0.253, 0.246, 0.069, cedar, -s * 0.528);
    m.box(x + s * r * 0.467, y + 0.321, z - r * 0.851, 0.18, 0.187, 0.053, amber, -s * 0.528);
  }
}

export const resort: Patch = {
  frontierDawnBalloon(m) {
    bank(m, clay);
    m.drum(0, 0.266, 0, 0.782, 0.242, cedar, 10, 0.866);
    m.drum(0, 0.406, 0, 0.643, 0.043, linen, 10);
    for (const s of sides) {
      m.drum(0.71 * s, 0.452, 0, 0.073, 0.614, brass, 6);
      jewel(m, 0.71 * s, 0.766, 0, 0.09, 0.206, beacon);
      m.beam([s * 0.71, 0.693, 0], [s * 0.216, 1.023, 0], 0.022, ink);
    }
    const start = m.vertexCount;
    m.drum(0, 0.864, 0, 0.327, 0.453, cedar, 8, 0.253);
    m.drum(0, 1.077, 0, 0.354, 0.09, honey, 8);
    m.drum(0, 1.127, 0, 0.289, 0.021, ink, 8);
    for (let j = 0; j < 4; j++) {
      const angle = (j * Math.PI) / 2 + Math.PI / 4;
      m.beam(polar(angle, 0.308, 1.071), polar(angle, 0.247, 1.697), 0.031, brass);
    }
    jewel(m, 0, 1.564, 0, 0.108, 0.37, sparkle, coral);
    fabric(
      m,
      0,
      0,
      [
        [1.682, 0.21],
        [2.119, 0.643],
        [2.569, 0.855],
        [2.912, 0.824],
        [3.24, 0.68],
        [3.471, 0.339],
        [3.531, 0.096],
      ],
      coral,
      linen,
      12
    );
    m.drum(0, 2.55, 0, 0.87, 0.082, jade, 12, 0.834);
    m.drum(0, 3.538, 0, 0.061, 0.064, garnet, 8, 0.131);
    m.markSpinRange(start, SPIN_PART.BOB_Y, 0, 0);
  },
  frontierCanopyWatch(m) {
    bank(m);
    for (const s of sides) {
      for (const t of sides) m.beam([s * 0.568, 0.145, t * 0.541], [s * 0.43, 1.578, t * 0.36], 0.117, cedar);
      m.beam([s * 0.549, 0.238, -0.514], [-s * 0.436, 1.516, -0.364], 0.076, linen);
      m.box(0.499 * s, 2.141, -0.211, 0.087, 1.055, 0.082, brass);
    }
    m.drum(0, 1.562, 0, 0.871, 0.152, cedar, 8);
    for (let i = -3; i <= 3; i++) m.box(0.633, 0.843 + i * 0.199, 0.351, 0.316, 0.071, 0.095, brass);
    for (const s of sides) m.box(0.634 + 0.132 * s, 0.844, 0.351, 0.058, 1.461, 0.064, iron);
    fabric(
      m,
      0,
      -0.129,
      [
        [2.378, 0.858],
        [2.671, 0.461],
        [2.856, 0.036],
      ],
      jade,
      linen,
      8
    );
    m.drum(0, 2.896, -0.129, 0.069, 0.116, beacon, 5);
    spyglass(m, 0, 1.638, 0.429);
    chime(m, -0.677, 2.484, -0.148, 0.332);
    tuft(m, -0.13, 0.542, 0.591);
  },
  frontierSafariLodge(m) {
    bank(m);
    m.drum(0, 0.432, 0, 0.518, 0.574, iron, 8, 0.678);
    m.drum(0, 0.79, 0, 0.933, 0.143, cedar, 10);
    lodge(m, 0, 0.861, -0.158, 0.69, jade);
    steps(m, 0, 0.746, 0.276, 0.713, 6);
    for (const s of sides) {
      m.box(s * 0.542, 1.169, 0.454, 0.059, 0.711, 0.06, cedar);
      jewel(m, 0.542 * s, 1.581, 0.454, 0.113, 0.25, amber);
      tuft(m, 0.546 * s, 0.382, 0.566, lime);
    }
    m.box(0, 2.226, -0.158, 0.041, 0.519, 0.042, brass);
    m.box(0.165, 2.393, -0.158, 0.331, 0.139, 0.043, coral);
  },
  frontierSunTent(m) {
    bank(m, clay);
    m.drum(0, 0.252, 0, 0.862, 0.214, cedar, 10);
    lodge(m, -0.231, 0.359, -0.169, 0.606, coral);
    spyglass(m, 0.486, 0.359, 0.263);
    for (const s of sides) {
      m.box(0.431 + s * 0.244, 0.99, -0.332, 0.047, 1.294, 0.045, cedar);
      m.box(0.431 + s * 0.149, 1.66, -0.332, 0.332, 0.056, 0.925, s > 0 ? jade : linen, 0, -s * 0.315);
      tuft(m, 0.592 * s, 0.472, 0.364);
    }
    chime(m, 0.671, 1.627, 0.043, 0.298);
  },
  frontierHotSpring(m) {
    bank(m, clay);
    m.drum(-0.152, 0.268, 0.146, 0.742, 0.244, cedar, 10, 0.677, 0.881);
    m.drum(-0.152, 0.366, 0.146, 0.671, 0.14, pool, 10, 0.639, 0.884);
    for (let j = 0; j < 6; j++) {
      const a = j * 0.577 + Math.PI;
      const [x, , z] = polar(a, 0.732, 0, -0.064, 0.113);
      m.drum(x, 0.289, z, 0.159, 0.327, basalt, 5, 0.218);
    }
    for (const s of sides) m.box(0.493 + s * 0.184, 0.842, -0.253, 0.059, 1.394, 0.066, cedar);
    m.box(0.494, 1.552, -0.257, 0.634, 0.106, 0.192, brass);
    chime(m, 0.499, 1.512, -0.243, 0.391);
    for (let j = -1; j <= 1; j++) m.plate(-0.193 + j * 0.124, 0.441, 0.14 + j * 0.222, 0.296, 0.031, aqua, true);
    tuft(m, 0.628, 0.39, 0.544, lime);
    tuft(m, -0.604, -0.405, 0.671);
    steps(m, -0.293, 0.322, 0.721, 0.549, 2);
  },
};
