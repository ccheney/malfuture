import {
  Workshop,
  ink,
  iron,
  steel,
  brass,
  copper,
  blue,
  light,
  hull,
  trim,
  primary,
  glass,
  mint,
  amber,
  beacon,
  paint,
} from '../workshop.js';
import { sill, curvedWire, signs, cyan, part, gold, oxide, enamel, dark, safety } from './fittings.js';

const concreteDeck = paint([0.361, 0.401, 0.423]);
function scanner(width: number) {
  // A real concave aperture built out of separate receiver tiles and a
  // double cantilevered feed arm. Rotates as a single local dish section.
  const m = new Workshop();
  m.drum(0, 0.072, 0, 0.23, 0.176, steel, 8);
  for (let i = -3; i <= 3; i++) {
    const x = i * width * 0.144,
      dz = i * i * width * 0.013;
    const h = width * (0.427 - 0.017 * i * i);
    m.box(x, width * 0.279, dz, width * 0.136, h, 0.067, i % 2 === 0 ? blue : glass, -i * 0.153, 0, -0.213);
    m.box(
      x,
      width * 0.28 + h * 0.43,
      dz - 0.013,
      width * 0.137,
      0.045,
      0.087,
      i % 3 === 0 ? primary : enamel,
      -i * 0.153,
      0,
      -0.213
    );
    m.box(x, width * 0.28 - h * 0.39, dz + 0.043, width * 0.137, 0.047, 0.064, steel, -i * 0.153, 0, -0.213);
  }
  for (const s of signs)
    m.beam([s * width * 0.344, width * 0.237, width * 0.064], [0, width * 0.372, width * 0.339], 0.048, steel);
  m.box(0, width * 0.375, width * 0.344, 0.117, 0.087, 0.151, light);
  return m;
}

function overwatch() {
  const m = new Workshop();
  // Four slender outriggers on a split plinth support a deeply cantilevered
  // observation deck. Negative space between them preserves the horizon.
  m.course(0, -0.196, 0, 2.042, 0.481, 1.93, 0.285, iron);
  m.course(0, 0.25, 0, 1.451, 2.612, 1.082, 0.281, hull);
  for (const s of signs) {
    m.box(0, 1.558, s * 0.548, 0.587, 2.352, 0.117, dark);
    for (let i = 0; i < 6; i++) m.box(0, 0.659 + i * 0.354, 0.623 * s, 0.462, 0.09, 0.059, i === 4 ? primary : steel);
    for (const f of signs) {
      m.course(1.036 * s, -0.093, 0.89 * f, 0.533, 0.413, 0.576, 0.122, steel);
      m.beam([1.031 * s, 0.235, 0.882 * f], [0.619 * s, 2.779, 0.538 * f], 0.232, trim);
      m.beam([1.121 * s, 0.29, 0.943 * f], [0.688 * s, 2.771, 0.663 * f], 0.057, primary);
      m.box(1.091 * s, 0.601, 0.97 * f, 0.272, 0.123, 0.261, brass);
    }
  }
  m.course(0, 2.614, 0, 2.342, 0.24, 1.923, 0.391, iron);
  m.course(0, 2.841, 0, 2.129, 0.377, 1.733, 0.392, glass);
  m.course(0, 3.095, 0, 2.157, 0.066, 1.744, 0.389, cyan);
  m.course(0, 3.21, 0, 2.312, 0.162, 1.915, 0.411, enamel);
  m.mast(-0.879, 3.379, -0.448, 0.751);
  m.mast(-0.878, 3.379, 0.023, 0.52, amber);
  const station = m.model('overwatch_spire');
  station.parts.dish = part(scanner(2.123), [0, 3.369, 0]);
  return station;
}

function watchPost() {
  const m = new Workshop();
  // Compact district relay. A downward-facing searchlight and a small
  // rooftop scanner distinguish it from the citywide Overwatch spire.
  m.foot(2.144, 1.819);
  m.course(-0.111, 0.144, -0.128, 1.525, 0.86, 1.194, 0.194, hull);
  m.box(-0.046, 0.664, 0.495, 0.631, 0.789, 0.094, ink);
  m.plate(-0.047, 0.694, 0.547, 0.494, 0.474, steel);
  m.box(-0.055, 0.389, 0.804, 0.675, 0.115, 0.676, concreteDeck, 0, 0, 0.424);
  for (const s of signs) {
    m.beam([s * 0.832, 0.231, 0.272], [s * 0.53, 1.765, 0.016], 0.266, iron);
    m.beam([s * 0.891, 0.289, 0.397], [s * 0.577, 1.742, 0.128], 0.069, primary);
  }
  m.course(0, 1.461, 0, 1.683, 0.239, 1.315, 0.219, trim);
  m.course(0, 1.686, 0, 1.493, 0.423, 1.12, 0.172, glass);
  m.course(0, 2.036, 0, 1.779, 0.197, 1.304, 0.277, iron);
  for (const s of signs) m.box(s * 0.615, 1.77, 0.599, 0.048, 0.533, 0.04, enamel);
  m.mast(0.706, 2.228, -0.474, 0.908, beacon);
  m.box(-0.63, 1.339, 0.628, 0.325, 0.308, 0.377, ink, 0, 0, 0.32);
  m.box(-0.63, 1.278, 0.821, 0.262, 0.213, 0.044, light, 0, 0, 0.32);
  const watch = m.model('watch_post');
  watch.parts.dish = part(scanner(1.19), [-0.19, 2.23, 0]);
  return watch;
}

function substation() {
  const m = new Workshop();
  // The main power takeoff has a two-storey switchyard. Field transformers
  // use a much smaller pair of coils in a single cabinet.
  m.foot(3.1, 2.441);
  m.course(-0.753, 0.16, -0.19, 1.33, 1.621, 1.521, 0.191, hull);
  m.course(-0.758, 1.762, -0.19, 1.397, 0.135, 1.614, 0.154, trim);
  m.vent(-0.773, 1.899, -0.371, 1.052, 0.852);
  m.box(-0.704, 1.131, 0.594, 1.107, 0.53, 0.073, ink);
  for (let i = -2; i <= 2; i++) m.plate(-0.703 + i * 0.184, 1.135, 0.635, 0.116, 0.314, i === 0 ? primary : steel);
  m.box(-0.731, 0.334, 0.828, 1.142, 0.228, 0.408, steel);
  sill(m, -0.721, 0.454, 1.013, 1.162);
  for (const s of signs) {
    const x = 0.687 + 0.347 * s;
    m.drum(x, 0.868, 0.102, 0.287, 1.35, iron, 8);
    for (let j = 0; j < 4; j++) m.drum(x, 0.413 + j * 0.291, 0.102, 0.316, 0.175, j === 2 ? safety : copper, 8);
    m.drum(x, 1.54, 0.102, 0.337, 0.094, enamel, 8);
    m.drum(x, 1.658, 0.102, 0.109, 0.176, gold, 7);
    m.box(s * 1.315, 1.231, -0.931, 0.176, 2.195, 0.211, iron);
    m.beam([s * 1.316, 1.92, -0.921], [s * 0.691, 2.478, -0.959], 0.108, trim);
  }
  m.box(0, 2.398, -0.93, 3.176, 0.176, 0.292, steel);
  for (const x of [-1.178, -0.405, 0.447, 1.142]) {
    m.drum(x, 2.636, -0.93, 0.067, 0.498, ink, 6);
    for (let k = 0; k < 3; k++) m.drum(x, 2.559 + k * 0.102, -0.93, 0.116, 0.046, enamel, 6, 0.134);
    m.drum(x, 2.896, -0.93, 0.081, 0.107, primary, 6);
    const end: [number, number, number] = x < 0 ? [x, 1.88, 0.293] : [x, 1.662, 0.102];
    curvedWire(m, [x, 2.78, -0.897], end, 0.311, 0.044, ink);
  }
  for (let i = 0; i < 4; i++) m.box(0.2 + 0.39 * i, 0.447, 0.926, 0.054, 0.562, 0.052, iron);
  m.box(0.787, 0.747, 0.926, 1.332, 0.061, 0.058, safety);
  m.box(0.787, 0.499, 0.926, 1.332, 0.044, 0.05, iron);
  return m.model('substation');
}

function geoReactor() {
  const m = new Workshop();
  // A flash-steam plant. Thick hot mains run from the bore to fin stacks
  // and the spinning turbine is exposed beneath two protective shoulders.
  m.course(0, -0.219, 0, 3.117, 0.477, 2.761, 0.457, dark);
  m.drum(0, 1.001, 0, 0.954, 1.767, iron, 10, 1.237);
  for (let i = 0; i < 10; i++) {
    const a = i * Math.PI * 0.2;
    const cell = new Workshop();
    cell.box(0, 0.916, 1.081, 0.481, 1.185, 0.166, i % 2 ? trim : steel, 0, 0, -0.169);
    cell.box(0, 0.944, 1.164, 0.274, 0.793, 0.114, ink, 0, 0, -0.168);
    cell.box(0, 0.961, 1.222, 0.083, 0.593, 0.054, i % 2 ? amber : primary, 0, 0, -0.172);
    m.merge(cell, 0, 0, 0, 0, a);
  }
  m.drum(0, 1.698, 0, 1.153, 0.242, steel, 12, 1.113);
  m.drum(0, 1.839, 0, 1.166, 0.097, trim, 12);
  m.drum(0, 1.919, 0, 0.972, 0.091, ink, 12);
  for (const s of signs) {
    const x = s * 1.362;
    m.box(x, 0.925, 0, 0.391, 1.428, 1.053, dark);
    for (let k = 0; k < 6; k++) m.box(x, 0.382 + k * 0.227, 0, 0.483, 0.08, 1.088, k === 3 ? brass : steel);
    for (const t of signs) {
      const z = t * 0.927;
      m.drum(x, 0.612, z, 0.213, 0.917, oxide, 7, 0.273);
      m.addPipe(
        [
          [x, 0.79, z],
          [x, 1.374, z],
          [x * 0.791, 1.823, z * 0.879],
          [x * 0.448, 1.823, z * 0.672],
        ],
        0.11,
        7,
        copper
      );
      m.drum(x, 1.139, z, 0.163, 0.116, safety, 6);
    }
    m.drum(x, 1.687, -0.363, 0.147, 0.593, iron, 8);
    m.drum(x, 2.016, -0.363, 0.188, 0.103, enamel, 8);
    m.drum(x, 2.071, -0.363, 0.105, 0.017, ink, 8);
  }
  const fan = new Workshop();
  fan.drum(0, 0.088, 0, 0.278, 0.232, iron, 8, 0.438);
  fan.drum(0, 0.222, 0, 0.204, 0.077, gold, 8);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI * 0.25;
    fan.box(
      0.569 * Math.sin(a),
      0.081,
      0.569 * Math.cos(a),
      0.211,
      0.094,
      0.596,
      i % 2 ? steel : enamel,
      a + 0.242,
      0.31
    );
  }
  const reactor = m.model('geo_reactor');
  reactor.parts.turbine = part(fan, [0, 1.98, 0]);
  return reactor;
}

function nanoGantry() {
  const m = new Workshop();
  // Open service trench, side lifts, repair heads and travelling tool cart.
  m.course(0, -0.171, 0, 3.676, 0.414, 3.336, 0.236, dark);
  for (const s of signs) {
    const x = s * 1.362;
    m.box(x, 0.53, 0, 0.824, 0.61, 2.928, hull);
    m.box(x, 0.869, 0, 0.814, 0.14, 2.881, trim);
    m.box(x, 1.526, 0, 0.561, 1.622, 0.953, steel);
    m.box(x, 1.686, 0.482, 0.143, 1.679, 0.074, primary);
    m.box(s * 0.766, 0.31, 0, 0.176, 0.135, 3.067, safety);
    for (const t of signs) {
      m.beam([x, 0.787, t * 1.312], [x, 2.522, t * 0.176], 0.166, iron);
      m.box(x, 0.531, t * 1.457, 0.474, 0.081, 0.113, mint);
      m.addPipe(
        [
          [x, 0.896, t * 1.024],
          [s * 0.891, 1.283, t * 1.062],
          [s * 0.809, 1.44, t * 0.772],
        ],
        0.071,
        6,
        copper
      );
      m.box(s * 0.781, 1.422, t * 0.717, 0.144, 0.125, 0.256, cyan);
    }
    m.box(0, 2.738, s * 0.477, 3.257, 0.36, 0.304, iron);
    m.box(0, 2.716, s * 0.636, 2.866, 0.082, 0.044, mint);
  }
  for (let i = -3; i <= 3; i++) m.plate(0, 0.247, i * 0.411, 1.198, 0.249, steel, true);
  m.plate(0, 0.252, 0, 0.887, 0.247, mint, true);
  m.plate(0, 0.256, 0, 0.247, 0.831, mint, true);
  m.box(0, 2.907, 0, 3.533, 0.167, 1.456, trim);
  for (const s of signs) m.vent(s * 1.248, 2.997, 0, 0.71, 0.982);
  m.box(0, 3.003, 0, 1.193, 0.027, 1.206, glass);
  for (let j = -2; j <= 2; j++) m.box(j * 0.238, 3.044, 0, 0.058, 0.076, 1.226, steel);
  const cart = new Workshop();
  cart.box(0, 0.012, 0, 0.745, 0.389, 0.743, safety);
  cart.box(0, -0.253, 0, 0.408, 0.261, 0.557, ink);
  cart.box(0, -0.378, 0, 0.42, 0.067, 0.413, mint);
  cart.box(0, 0.169, 0.706, 0.782, 0.534, 0.102, enamel);
  cart.box(0, 0.169, 0.772, 0.138, 0.38, 0.022, glass);
  cart.box(0, 0.169, 0.773, 0.422, 0.137, 0.027, glass);
  const gantry = m.model('nano_gantry');
  gantry.parts.crane = part(cart, [0, 2.524, 0]);
  return gantry;
}

function skydropPad() {
  const m = new Workshop();
  // Offset guidance tower and ramp onto a folding pallet deck, with propulsive
  // blast baffles on the corners. The painted pallet glyph is recessed in it.
  m.course(0, -0.16, 0, 3.822, 0.442, 3.717, 0.611, iron);
  m.course(0, 0.274, 0, 3.699, 0.133, 3.573, 0.651, steel);
  m.course(0, 0.398, 0, 3.257, 0.088, 3.149, 0.476, dark);
  for (let j = -4; j <= 4; j++) m.plate(j * 0.305, 0.493, 0, 0.272, 2.442, iron, true);
  for (const s of signs) {
    m.box(s * 1.426, 0.518, 0, 0.194, 0.118, 2.169, ink);
    for (let k = -2; k <= 2; k++) m.box(s * 1.422, 0.58, 0.395 * k, 0.094, 0.021, 0.334, k === 0 ? primary : cyan);
    for (const t of signs) {
      m.box(1.335 * s, 0.533, 1.262 * t, 0.793, 0.301, 0.374, hull, -t * s * 0.766);
      m.box(1.36 * s, 0.701, 1.294 * t, 0.623, 0.058, 0.194, amber, -t * s * 0.766);
    }
  }
  m.drum(-1.275, 1.17, -1.203, 0.196, 1.652, iron, 7, 0.329);
  m.drum(-1.275, 1.806, -1.203, 0.297, 0.091, trim, 7);
  m.drum(-1.275, 2.032, -1.203, 0.316, 0.095, light, 7);
  m.box(0, 0.333, 1.841, 1.847, 0.12, 0.655, steel, 0, 0, 0.384);
  sill(m, 0, 0.424, 1.675, 1.78, 7);
  for (const side of signs) {
    m.box(0.424 * side, 0.509, -0.397, 0.774, 0.026, 0.16, enamel, -side * 0.47);
    m.box(0.424 * side, 0.51, 0.087, 0.774, 0.026, 0.16, enamel, -side * 0.47);
  }
  m.box(0, 0.513, 0.727, 0.822, 0.026, 0.167, primary);
  const pad = m.model('skydrop_pad');
  pad.parts.radar = part(scanner(0.94), [-1.275, 2.091, -1.203]);
  return pad;
}

export function technologySites() {
  return {
    substation: substation(),
    watch_post: watchPost(),
    geo_reactor: geoReactor(),
    overwatch_spire: overwatch(),
    nano_gantry: nanoGantry(),
    skydrop_pad: skydropPad(),
  };
}

// Clear the full swept envelope of a through train. Keep the lowest
// over-track structure above local Y=2.65 and the uprights outboard.
export function transferStation() {
  const m = new Workshop();
  m.course(0, -0.188, 0, 4.357, 0.569, 5.383, 0.363, iron);
  m.course(0, 0.377, 0, 4.208, 0.291, 5.31, 0.239, steel);
  for (const side of signs) {
    const x = side * 1.749;
    m.box(x, 1.022, 0, 1.126, 0.79, 5.18, dark);
    m.box(x, 1.472, 0, 1.209, 0.136, 5.256, enamel);
    m.box(side * 1.195, 1.561, 0, 0.136, 0.048, 5.145, primary);
    m.box(side * 0.59, 0.682, 0, 0.252, 0.056, 5.318, iron);
    m.plate(side * 0.598, 0.714, 0, 0.068, 5.232, cyan, true);
    for (let j = 0; j < 6; j++)
      m.box(side * 2.298, 1.111, (j - 2.5) * 0.787, 0.129, 0.307, 0.657, j === 3 ? primary : glass);
    for (const t of signs) {
      const z = t * 1.836;
      m.course(x, 1.526, z, 0.424, 1.738, 0.581, 0.082, hull);
      m.box(x, 2.272, z + t * 0.298, 0.149, 0.808, 0.059, light);
      m.beam([x, 2.563, z], [1.137 * side, 3.332, z], 0.18, steel);
      m.beam([x, 2.563, z], [2.264 * side, 3.594, z], 0.147, steel);
      m.box(x, 2.877, z, 0.593, 0.167, 0.692, trim);
      m.box(1.768 * side, 3.557, t * 1.587, 1.534, 0.164, 1.975, hull, 0, side * 0.186);
      m.box(1.772 * side, 3.654, t * 1.587, 1.387, 0.075, 1.799, blue, 0, side * 0.186);
      for (let j = -2; j <= 2; j++)
        m.box(1.772 * side, 3.708, t * 1.587 + j * 0.305, 1.357, 0.044, 0.049, steel, 0, side * 0.186);
    }
    m.box(2.485 * side, 3.722, 0, 0.143, 0.153, 5.209, primary);
    m.box(1.028 * side, 3.423, 0, 0.109, 0.151, 5.137, trim);
    m.box(x, 3.552, 0, 1.549, 0.168, 1.216, steel, 0, side * 0.186);
    m.box(x, 3.726, 0, 1.16, 0.127, 0.828, ink, 0, side * 0.186);
    for (let k = -2; k <= 2; k++) m.box(x, 3.818, k * 0.145, 1.093, 0.039, 0.068, steel, 0, side * 0.186);
    m.course(x, 1.553, 0, 0.678, 0.784, 0.958, 0.077, trim);
    m.course(x, 2.167, 0, 0.703, 0.209, 1.003, 0.076, glass);
    m.box(x, 2.436, 0, 0.739, 0.139, 1.095, steel);
    const overhead = new Workshop();
    overhead.box(0, 3.114, 0, 3.136, 0.466, 0.18, ink);
    for (let j = -5; j <= 5; j++)
      overhead.plate(j * 0.25, 3.135, 0.097, 0.172, j % 3 ? 0.171 : 0.087, j < 2 ? cyan : amber);
    overhead.box(0, 2.897, 0.016, 2.978, 0.065, 0.196, brass);
    m.merge(overhead, 0, 0, side * 2.485, 0, side === 1 ? 0 : Math.PI);
  }
  // Transparent gap down the centre exposes the moving train.
  for (const z of [-2.413, -1.758, 0, 1.758, 2.413]) {
    m.box(0, 3.333, z, 3.853, 0.159, 0.174, steel);
    m.box(0, 3.445, z, 1.347, 0.072, 0.139, Math.abs(z) > 2 ? amber : iron);
  }
  return m.model('rail_waystation');
}
