import {
  Workshop,
  ink,
  steel,
  iron,
  glass,
  brass,
  copper,
  amber,
  light,
  mint,
  leaf,
  lime,
  moss,
  soil,
  blue,
  paint,
} from '../workshop.js';
import { cyan, curvedWire, dark, enamel, facet, gold, oxide, safety, scarlet, signs, violet } from './fittings.js';

function buildVent() {
  const m = new Workshop();
  const lava = paint([1, 0.242, 0.044], 0.95),
    ochre = paint([0.693, 0.343, 0.131]),
    pumice = paint([0.384, 0.28, 0.233]);
  // The broken lip follows a diagonal seam, with cooling plates of basalt
  // pitched outwards. No solid lid above the source of the hot vapour.
  m.addPrism(0, 0.036, 0, 9, 0.811, 1.092, 0.243, { ...soil, aspectZ: 1.15, angleOffset: 0.27 });
  m.addPrism(0.035, 0.189, -0.016, 7, 0.396, 0.598, 0.097, { ...lava, aspectZ: 2.03, angleOffset: 0.47 });
  m.addPrism(0.014, 0.261, 0.044, 6, 0.154, 0.299, 0.09, { ...gold, aspectZ: 3.51, angleOffset: 0.172 });
  for (let i = 0; i < 15; i++) {
    const a = (i * Math.PI * 2) / 15,
      r = 0.929 + 0.126 * Math.cos(i * 3.34);
    const dx = Math.cos(a),
      dz = Math.sin(a),
      x = dx * r * 0.79,
      z = dz * r * 1.089;
    const height = 0.371 + 0.365 * (0.5 + 0.5 * Math.sin(2.72 * i)) + (i < 8 ? 0 : 0.201);
    const n = 5 + (i % 2);
    const top = 0.221 + 0.057 * Math.sin(i * 4);
    m.addPrism(x, 0.5 * height - 0.04, z, n, top, 0.423, height, {
      ...dark,
      topOffsetX: 0.13 * dx,
      topOffsetZ: 0.105 * dz,
      angleOffset: a,
    });
    m.addPrism(x + 0.13 * dx, height - 0.017, z + 0.105 * dz, n, top * 0.75, top * 1.02, 0.092, {
      ...(i % 3 ? iron : pumice),
      angleOffset: a,
    });
    if (i % 3 === 0) facet(m, x * 0.681, 0.297, z * 0.67, 0.081, 0.237, dx * 0.07, ochre, lava, a);
    if (i % 2) facet(m, x * 1.56, 0.091, z * 1.278, 0.288, 0.225, 0.08 * dx, pumice, ochre, a);
  }
  // An abandoned pressure sampler still straddles one bank.
  m.box(-1.097, 0.292, -0.373, 0.452, 0.612, 0.716, iron, 0.11);
  m.box(-1.096, 0.586, -0.375, 0.471, 0.089, 0.734, safety, 0.11);
  m.drum(-1.103, 0.728, -0.469, 0.162, 0.266, steel, 7);
  m.drum(-1.103, 0.895, -0.469, 0.118, 0.08, amber, 7);
  m.addPipe(
    [
      [-1.18, 0.372, 0.524],
      [-1.3, 0.621, 0.367],
      [-1.27, 0.796, -0.045],
      [-1.111, 0.746, -0.228],
    ],
    0.064,
    6,
    copper
  );
  m.beam([-0.948, 0.521, -0.267], [-0.329, 1.077, -0.156], 0.092, steel);
  m.drum(-0.329, 0.961, -0.156, 0.052, 0.314, ink, 6);
  m.drum(-0.329, 0.791, -0.156, 0.068, 0.078, scarlet, 6);
  return m.model('geovent_plume');
}

function buildTransformer() {
  const m = new Workshop();
  // Three ribs of an oil-cooled transformer with a separate pair of
  // high-voltage coils, stacked ceramic insulators and catenary cable.
  m.course(0, -0.173, 0, 2.231, 0.318, 1.641, 0.188, dark);
  for (const s of signs) m.box(s * 0.78, 0.181, 0, 0.216, 0.164, 1.713, steel);
  m.course(-0.084, 0.234, 0, 1.452, 0.872, 1.16, 0.142, blue);
  for (const side of signs) {
    for (let j = 0; j < 7; j++) {
      const x = -0.682 + j * 0.192;
      m.box(x, 0.709, 0.595 * side, 0.107, 0.704, 0.213, iron);
      m.box(x, 0.747, 0.707 * side, 0.07, 0.479, 0.028, j === 1 || j === 5 ? violet : steel);
    }
  }
  m.course(-0.08, 1.081, 0, 1.587, 0.12, 1.294, 0.101, steel);
  for (const s of signs) {
    const x = s * 0.47;
    m.drum(x, 1.332, -0.21, 0.147, 0.288, ink, 7);
    for (let j = 0; j < 3; j++) m.drum(x, 1.231 + j * 0.111, -0.21, 0.172, 0.068, enamel, 7, 0.225);
    m.drum(x, 1.536, -0.21, 0.071, 0.119, copper, 6);
    m.drum(x, 1.597, -0.21, 0.091, 0.055, violet, 6);
    curvedWire(m, [x, 1.527, -0.21], [s * 0.929, 1.117, 0.12], 0.115, 0.043, ink);
    m.drum(0.934 * s, 0.663, 0.073, 0.158, 0.918, ink, 8);
    for (let j = 0; j < 4; j++) m.drum(0.934 * s, 0.421 + j * 0.148, 0.073, 0.205, 0.109, j === 1 ? brass : copper, 8);
    m.drum(0.934 * s, 1.014, 0.073, 0.229, 0.096, steel, 8);
  }
  m.vent(-0.133, 1.202, 0.354, 0.735, 0.316, dark);
  m.box(-0.199, 0.651, 0.761, 0.418, 0.445, 0.139, oxide);
  m.plate(-0.199, 0.654, 0.837, 0.269, 0.215, safety);
  m.box(-0.243, 0.693, 0.846, 0.052, 0.149, 0.016, ink, 0, -0.69);
  m.box(-0.159, 0.627, 0.846, 0.052, 0.149, 0.016, ink, 0, -0.69);
  m.plate(-0.188, 0.84, 0.839, 0.208, 0.069, light);
  m.box(0.859, 0.427, -0.579, 0.411, 0.595, 0.35, iron);
  m.box(0.851, 0.771, -0.578, 0.411, 0.091, 0.351, safety);
  return m.model('street_transformer');
}

function buildCryo() {
  const m = new Workshop();
  const frost = paint([0.572, 0.852, 0.972], 0.13),
    slush = paint([0.138, 0.433, 0.655], 0.11);
  // Buckled loading skid and frosted, off-centre dewar. The open end
  // point and cast-off pieces agree with the position of the torn valve.
  m.course(-0.03, -0.151, -0.101, 1.98, 0.322, 2.071, 0.278, iron);
  for (const sign of signs) {
    m.box(-0.162, 0.31, 0.564 * sign, 1.331, 0.331, 0.218, dark);
    m.box(-0.031, 0.237, 0.907 * sign, 1.649, 0.128, 0.163, safety);
  }
  const horizontal = (z: number, r: number, h: number, p: typeof steel) =>
    m.addPrism(-0.173, 0.822, z, 10, r, r, h, { ...p, axis: 'z' });
  horizontal(-0.048, 0.575, 1.25, enamel);
  for (const s of signs) {
    horizontal(0.548 * s - 0.048, 0.63, 0.112, dark);
    horizontal(0.646 * s - 0.048, 0.555, 0.124, blue);
    horizontal(0.749 * s - 0.048, 0.434, 0.105, frost);
    horizontal(0.829 * s - 0.048, 0.273, 0.088, cyan);
    horizontal(0.886 * s - 0.048, 0.118, 0.07, steel);
  }
  for (const sign of signs) {
    m.box(sign * 0.552 - 0.176, 0.895, -0.04, 0.067, 0.139, 0.938, blue);
    m.box(sign * 0.586 - 0.176, 0.89, -0.04, 0.028, 0.061, 0.824, cyan);
  }
  m.box(-0.183, 1.365, -0.032, 0.394, 0.122, 0.973, iron);
  for (let i = 0; i < 4; i++) m.plate(-0.181, 1.431, 0.288 - i * 0.198, 0.279, 0.094, i < 2 ? cyan : glass, true);
  m.addPipe(
    [
      [0.31, 0.741, 0.206],
      [0.638, 0.694, 0.211],
      [0.659, 0.608, 0.492],
      [0.635, 0.613, 0.681],
    ],
    0.136,
    7,
    copper
  );
  m.addPrism(0.633, 0.616, 0.678, 8, 0.164, 0.211, 0.116, { ...dark, axis: 'z' });
  m.addPrism(0.633, 0.616, 0.753, 7, 0.099, 0.128, 0.061, { ...cyan, axis: 'z' });
  m.addPipe(
    [
      [0.396, 0.413, -0.546],
      [0.745, 0.563, -0.432],
      [0.847, 0.51, -0.181],
    ],
    0.078,
    6,
    steel
  );
  for (let j = 0; j < 16; j++) {
    const t = j * 2.399,
      f = 0.24 + (0.471 * (j % 5)) / 4;
    const x = 0.639 + Math.cos(t) * f,
      z = 0.675 + Math.sin(t) * f * 0.82;
    const h = 0.177 + 0.35 * Math.pow(Math.sin(j * 3.841), 2);
    facet(m, x, 0.159, z, 0.111 + (j % 3) * 0.059, h, (x - 0.423) * 0.306, j % 3 ? slush : cyan, frost, t);
  }
  return m.model('cryo_leak_tank');
}

function buildPark() {
  const m = new Workshop(),
    spruce = paint([0.053, 0.227, 0.181]),
    jade = paint([0.083, 0.421, 0.278]),
    blossom = paint([0.986, 0.501, 0.638], 0.28);
  // A reclaimed cistern overflowing with biomorphic foliage. Shelter comes
  // from a low, many-layered crown built around a camouflage projector.
  m.drum(0, 0.031, 0, 1.37, 0.314, dark, 9, 1.522, 0.845);
  m.drum(0, 0.197, 0, 1.32, 0.21, soil, 10, 1.392, 0.841);
  for (let i = 0; i < 7; i++) {
    const a = i * 2.399,
      x = Math.sin(a),
      z = Math.cos(a);
    m.addPrism(x * 1.174, 0.207, z * 0.951, 6, 0.327, 0.38, 0.382, {
      ...steel,
      angleOffset: a,
      topOffsetX: 0.11 * x,
      topOffsetZ: 0.081 * z,
    });
    m.box(x * 1.493, 0.261, z * 1.263, 0.284, 0.067, 0.079, mint, a);
  }
  m.addPipe(
    [
      [0, 0.094, 0],
      [-0.183, 0.799, -0.138],
      [0.224, 1.314, -0.215],
      [0.211, 2.211, -0.121],
    ],
    0.178,
    7,
    soil
  );
  for (let j = 0; j < 6; j++) {
    const a = 2.4 * j + 0.07,
      x = Math.sin(a),
      z = Math.cos(a),
      h = 1.41 + 0.61 * Math.sin(j * 0.92) ** 2;
    m.addPipe(
      [
        [0.09, 1.173, -0.167],
        [0.471 * x, 1.226 + 0.21 * (j % 2), 0.412 * z],
        [x * 0.91, h, z * 0.767],
      ],
      0.09,
      5,
      soil
    );
    m.addPipe(
      [
        [0.082, 0.984, 0],
        [0.511 * x, 0.447, 0.445 * z],
        [1.091 * x, 0.284, 0.981 * z],
      ],
      0.077,
      5,
      j % 2 ? leaf : soil
    );
    for (let k = 0; k < 5; k++) {
      const b = k * 2.28 + j,
        dx = 0.91 * x + Math.cos(b) * 0.423,
        dz = 0.766 * z + Math.sin(b) * 0.4;
      const y = h + 0.272 * Math.sin(b * 3.5) + 0.117;
      facet(
        m,
        dx,
        y,
        dz,
        0.501 - 0.017 * k,
        0.392 + 0.103 * (k % 2),
        0.079 * x,
        k % 2 ? spruce : jade,
        k % 3 ? moss : lime,
        b
      );
      if (k % 2 === 0)
        facet(
          m,
          dx + 0.231 * x,
          y + 0.165,
          dz + 0.201 * z,
          0.163,
          0.161,
          0.072 * x,
          j % 2 ? blossom : leaf,
          j % 2 ? blossom : mint,
          b
        );
    }
    for (let k = 0; k < 3; k++) {
      const b = a + k * 0.337;
      facet(
        m,
        1.211 * Math.sin(b),
        0.549,
        1.07 * Math.cos(b),
        0.232,
        0.278,
        0.142 * x,
        j % 2 ? moss : jade,
        k % 2 ? leaf : lime,
        b
      );
    }
  }
  for (let i = 0; i < 5; i++) {
    const a = i * 1.256;
    facet(
      m,
      0.469 * Math.cos(a) + 0.157,
      2.292 + 0.14 * Math.cos(a),
      0.427 * Math.sin(a) - 0.08,
      0.566,
      0.419,
      0.214 * Math.cos(a),
      jade,
      i % 2 ? lime : moss,
      a
    );
  }
  // Swept solar fins peek between the roots and light the underside of
  // the canopy. Their tapered bases leave a small opening to the walkway.
  for (const s of signs) {
    const x = 0.7 * s;
    m.box(x, 0.968, 0.778, 0.142, 1.382, 0.194, enamel, 0, 0.19 * s);
    m.box(x, 0.936, 0.878, 0.074, 1.095, 0.048, mint, 0, 0.19 * s);
    m.box(x - 0.082 * s, 1.406, 0.758, 0.286, 0.258, 0.382, glass);
    m.box(x - 0.082 * s, 1.397, 0.951, 0.209, 0.092, 0.058, mint);
  }
  m.drum(0.125, 2.642, -0.135, 0.186, 0.328, brass, 6, 0.248);
  facet(m, 0.125, 2.916, -0.135, 0.149, 0.286, 0, cyan, mint);
  return m.model('stealth_biopark_tree');
}
export function buildEnvironmentalHazards() {
  return {
    geovent_plume: buildVent(),
    street_transformer: buildTransformer(),
    cryo_leak_tank: buildCryo(),
    stealth_biopark_tree: buildPark(),
  };
}
