import {
  amber,
  blue,
  brass,
  cedar,
  concrete,
  copper,
  glass,
  ink,
  iron,
  light,
  porcelain,
  steel,
  type Paint,
  type Workshop,
} from '../workshop.js';
import { awning, cinnabar, drape, indigo, jade, rearWindows, rose, saffron, strand } from './details.js';

const roofs = [blue, iron, copper, jade, steel, cedar];
const walls = [cedar, steel, concrete, blue, brass, copper];

// Individual patched rooms with salvaged metal eaves and uneven sheet seams.
// A fixed sequence keeps the adjoining rooms from having matching cladding.
function room(m: Workshop, x: number, y: number, z: number, w: number, h: number, d: number, style: number) {
  const roof = roofs[style % roofs.length],
    face = z + d / 2;
  m.box(x, y + h / 2, z, w, h, d, walls[style % walls.length]);
  m.box(x, y + h - 0.024, z, w + 0.094, 0.075, d + 0.106, roof, 0, ((style % 3) - 1) * 0.031);
  const sign = style % 2 ? 1 : -1;
  m.plate(x - sign * w * 0.207, y + h * 0.41, face + 0.005, w * 0.32, h * 0.82, ink);
  m.plate(x - sign * w * 0.207, y + h * 0.48, face + 0.011, w * 0.235, h * 0.49, style % 3 ? glass : blue);
  m.plate(x + sign * w * 0.179, y + h * 0.543, face + 0.004, w * 0.318, h * 0.319, ink);
  m.plate(x + sign * w * 0.179, y + h * 0.544, face + 0.01, w * 0.267, h * 0.217, style % 2 ? amber : light);
  const ledge = x + sign * w * 0.184,
    rise = y + h * 0.708,
    a = w * 0.198;
  m.addQuad(
    [ledge - a, rise, face],
    [ledge - a, rise - 0.046, face + 0.181],
    [ledge + a, rise - 0.046, face + 0.181],
    [ledge + a, rise, face],
    roof
  );
  rearWindows(m, x - sign * w * 0.076, y + h * 0.56, z - d * 0.5, w * 0.551, h * 0.36, 3, style % 2 ? amber : glass);
  m.plate(x + sign * w * 0.339, y + h * 0.22, face + 0.012, w * 0.293, h * 0.248, roofs[(style + 2) % 6]);
  for (const s of [-1, 1]) {
    const side = x + s * (w * 0.5 + 0.006);
    const panel = (start: number, end: number, tint: Paint) => {
      const base = y + 0.047,
        top = y + h * 0.888;
      m.addQuad([side, base, start], [side, top, start], [side, top, end], [side, base, end], tint, [s, 0, 0]);
    };
    panel(z - d * 0.46, z - d * 0.213, roof);
    panel(z + d * 0.275, z + d * 0.439, iron);
    m.plate(x + s * w * 0.24, y + h + 0.031, z, 0.036, d * 0.946, steel, true);
  }
}

function washline(m: Workshop, y: number, z: number, width: number) {
  for (const side of [-1, 1]) m.box(side * width * 0.5, y - 0.404, z, 0.045, 0.94, 0.047, iron);
  strand(m, y, z, width, 5, 0.145, (x, top, i) => {
    if (i === 1 || i === 4) {
      m.box(x, top - 0.149, z, 0.15, 0.298, 0.038, i === 1 ? porcelain : saffron);
      m.box(x, top - 0.062, z, 0.258, 0.109, 0.038, i === 1 ? porcelain : saffron);
    } else if (i === 2) {
      for (const s of [-1, 1]) m.box(x + s * 0.058, top - 0.171, z, 0.091, 0.34, 0.039, indigo, 0, 0.081 * s);
    } else drape(m, x, top, z, 0.233, i === 0 ? 0.244 : 0.318, i ? rose : jade, porcelain);
  });
}

function tank(m: Workshop, x: number, y: number, z: number, r: number, color: Paint) {
  m.addPrism(x, y + r * 0.961, z, 9, r, r, r * 1.902, { ...color, capTop: false, capBottom: false });
  for (const h of [0.18, 1.76]) m.drum(x, y + r * h, z, r * 1.058, r * 0.172, ink, 9);
  m.drum(x, y + r * 2.041, z, r * 0.766, r * 0.284, steel, 9, r);
  m.drum(x, y + r * 2.246, z, r * 0.29, r * 0.139, brass, 7);
  m.beam([x + r * 0.764, y + r * 1.56, z], [x + r * 0.961, y + r * 1.56, z + r * 0.875], 0.052, steel);
  m.box(x + r * 0.961, y + r * 0.766, z + r * 0.875, 0.052, r * 1.61, 0.052, steel);
}

function ladder(m: Workshop, x: number, z: number, y: number, h: number) {
  for (const side of [-1, 1]) m.box(x + side * 0.131, y + h * 0.5, z, 0.038, h, 0.043, ink);
  const n = Math.floor(h / 0.23);
  for (let i = 0; i < n; i++) m.box(x, y + (h * (i + 0.5)) / n, z, 0.283, 0.038, 0.033, steel);
}

function stack(m: Workshop) {
  m.foot(2.08, 1.91);
  room(m, 0, 0.17, -0.046, 1.8, 0.825, 1.669, 1);
  for (let i = 0; i < 3; i++) {
    const y = 0.995 + 0.791 * i;
    room(m, -0.413 - i * 0.048, y, -0.077 + 0.078 * i, 0.883, 0.791, 1.49, i + 2);
    room(m, 0.507 - i * 0.062, y, -0.234, 0.938, 0.791, 1.226, i + 5);
  }
  room(m, 0.133, 3.368, -0.136, 1.049, 0.825, 0.982, 4);
  tank(m, 0.285, 4.21, -0.225, 0.264, blue);
  washline(m, 2.536, 0.956, 1.766);
  m.box(0, 1.788, 0.848, 2.081, 0.096, 0.474, iron);
  ladder(m, 0.824, 0.751, 1.807, 1.592);
}

function waterDepot(m: Workshop) {
  m.foot(1.875, 1.92);
  room(m, 0.064, 0.17, -0.014, 1.611, 0.92, 1.559, 3);
  room(m, -0.508, 1.09, 0.179, 0.731, 0.728, 1.034, 2);
  for (const s of [-1, 1]) {
    for (const f of [-1, 1]) m.box(0.194 + s * 0.372, 2.057, -0.288 + f * 0.379, 0.101, 1.982, 0.108, iron);
    m.beam([0.194 - s * 0.372, 1.206, 0.165], [0.194 + s * 0.372, 2.768, 0.165], 0.068, brass);
    m.beam([0.614, 1.206, -0.288 - s * 0.375], [0.614, 2.768, -0.288 + s * 0.375], 0.068, copper);
  }
  m.box(0.194, 2.888, -0.288, 1.429, 0.123, 1.283, steel);
  tank(m, 0.194, 2.951, -0.288, 0.535, jade);
  ladder(m, 0.531, 0.346, 1.081, 2.087);
  m.cells(-0.497, 1.861, 0.165, 0.666, 0.942, 3);
  awning(m, 0.076, 0.917, 0.773, 1.622, 0.274, saffron, iron);
}

function walkup(m: Workshop) {
  m.foot(1.989, 1.906);
  for (let i = 0; i < 3; i++) {
    const y = 0.17 + 0.835 * i;
    room(m, -0.396 + i * 0.088, y, -0.233, 1.099, 0.835, 1.218, 4 - i);
    room(m, 0.605, y, -0.059, 0.643, 0.835, 1.526, 5 + i);
    m.box(-0.271, y + 0.034, 0.564, 1.388, 0.119, 0.481, iron);
  }
  room(m, -0.28, 2.675, -0.391, 1.012, 0.778, 0.894, 6);
  washline(m, 2.518, 0.737, 1.569);
  m.mast(-0.554, 3.496, -0.486, 0.789);
  tank(m, 0.633, 2.706, 0.27, 0.252, copper);
}

function repairYard(m: Workshop) {
  m.foot(1.958, 1.895);
  room(m, -0.412, 0.17, -0.163, 0.97, 1.068, 1.313, 2);
  room(m, 0.461, 0.17, -0.423, 0.782, 0.846, 0.761, 5);
  room(m, -0.305, 1.238, -0.369, 1.063, 0.691, 0.898, 3);
  m.cells(-0.326, 1.967, -0.405, 0.846, 0.762);
  awning(m, -0.416, 0.957, 0.504, 1.03, 0.443, cinnabar);
  ladder(m, 0.266, 0.71, 0.174, 1.311);
  m.box(0.266, 1.222, 0.346, 0.417, 0.088, 0.952, steel, 0, 0, -0.247);
  // A stack of tyres beside a suspended salvaged wheel.
  for (let i = 0; i < 3; i++) {
    m.drum(0.686, 0.259 + 0.163 * i, 0.583, 0.231, 0.147, ink, 9);
    m.drum(0.686, 0.337 + 0.163 * i, 0.583, 0.127, 0.019, steel, 8);
  }
  m.box(0.785, 0.809, 0.057, 0.073, 1.327, 0.074, cedar);
  m.box(0.538, 1.455, 0.057, 0.623, 0.069, 0.077, cedar);
  m.addPrism(0.497, 1.158, 0.121, 10, 0.225, 0.225, 0.126, { ...ink, axis: 'z' });
  m.addPrism(0.497, 1.158, 0.207, 8, 0.131, 0.131, 0.057, { ...steel, axis: 'z' });
  m.box(0.484, 1.326, 0.108, 0.041, 0.236, 0.035, brass);
  m.mast(-0.783, 1.237, 0.198, 0.974);
}

function courtyard(m: Workshop) {
  m.foot(1.961, 1.885);
  room(m, -0.487, 0.17, -0.249, 0.793, 0.862, 1.269, 1);
  room(m, 0.441, 0.17, -0.108, 0.873, 0.926, 1.51, 4);
  room(m, 0.327, 1.096, -0.296, 1.106, 0.736, 1.011, 5);
  tank(m, -0.598, 1.077, -0.389, 0.292, jade);
  m.planter(-0.544, 0.17, 0.618, 0.698, 0.256);
  m.vent(0.221, 1.869, -0.342, 0.707, 0.532);
  washline(m, 0.981, 0.862, 1.785);
  m.box(-0.261, 0.242, 0.582, 0.312, 0.152, 0.432, cedar);
  for (let i = 0; i < 3; i++) m.box(-0.261, 0.325, 0.447 + 0.124 * i, 0.367, 0.03, 0.093, brass);
}

function soupKitchen(m: Workshop) {
  m.foot(1.903, 1.83);
  room(m, 0, 0.17, -0.519, 1.68, 0.965, 0.631, 0);
  awning(m, 0, 1.121, -0.219, 1.812, 0.799, jade, saffron);
  for (const s of [-1, 1]) {
    m.box(0.828 * s, 0.488, 0.541, 0.062, 0.683, 0.066, ink);
    m.box(0.792 * s, 0.832, -0.59, 0.158, 1.388, 0.207, steel);
    m.drum(0.792 * s, 1.556, -0.59, 0.142, 0.079, iron, 7);
  }
  m.box(0, 0.325, 0.545, 1.671, 0.316, 0.383, copper);
  m.box(0, 0.488, 0.557, 1.81, 0.077, 0.413, cedar);
  for (const x of [-0.568, -0.009, 0.543]) {
    m.drum(x, 0.555, 0.574, 0.18, 0.059, ink, 8);
    m.drum(x, 0.64, 0.574, 0.183, 0.147, steel, 8, 0.109);
    m.drum(x, 0.711, 0.574, 0.157, 0.013, x < 0 ? amber : cinnabar, 8);
    m.box(x + 0.112, 0.789, 0.549, 0.029, 0.236, 0.029, porcelain, 0, -0.368);
  }
  m.cells(-0.124, 1.191, -0.526, 1.134, 0.546);
  ladder(m, 0.34, -0.877, 0.167, 1.126);
}

export const salvageRow = {
  alleyPatchworkHeights: stack,
  alleyWaterDepot: waterDepot,
  alleySignalWalkup: walkup,
  alleyRepairYard: repairYard,
  alleyWashCourt: courtyard,
  alleySoupKitchen: soupKitchen,
};
