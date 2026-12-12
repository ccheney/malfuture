import {
  type Workshop,
  ink,
  iron,
  steel,
  porcelain,
  brass,
  copper,
  glass,
  mint,
  light,
  amber,
  soil,
  cedar,
  leaf,
  moss,
  lime,
} from '../workshop.js';
import {
  type Traces,
  sides,
  enamel,
  poppy,
  canvas,
  ochre,
  patina,
  rust,
  grass,
  lead,
  marker,
  plum,
  pink,
  tire,
} from './details.js';

function bracket(m: Workshop, x: number, y: number, z: number, r: number) {
  m.drum(x, y, z, r, 0.045, porcelain, 5, r * 0.683);
  m.drum(x, y + 0.038, z, r * 0.441, 0.057, poppy, 5, r);
}

function fruit(m: Workshop, x: number, y: number, z: number) {
  for (const s of sides)
    for (const t of sides) {
      m.drum(x + s * 0.096, y, z + t * 0.105, 0.061, 0.133, t === s ? ochre : poppy, 5, 0.092);
    }
}

export const rot: Traces = {
  traceShelfFungus(m) {
    m.course(-0.069, -0.167, -0.071, 0.931, 0.564, 0.69, 0.106, rust);
    m.vent(-0.177, 0.387, -0.134, 0.439, 0.31, patina);
    m.plate(-0.116, 0.239, 0.278, 0.554, 0.132, ink);
    bracket(m, -0.326, 0.149, 0.366, 0.201);
    bracket(m, -0.074, 0.287, 0.306, 0.139);
    bracket(m, 0.227, 0.367, 0.144, 0.175);
    bracket(m, 0.396, 0.224, -0.136, 0.202);
    grass(m, 0.597, -0.357, 0.422);
    grass(m, -0.55, -0.477, 0.29);
  },
  traceSplitContainer(m) {
    m.course(0, -0.146, 0.035, 1.369, 0.249, 0.861, 0.074, ink);
    for (const s of sides) {
      m.box(0.42 * s, 0.201, 0, 0.532, 0.438, 0.788, s === 1 ? rust : patina, 0, s * 0.162);
      for (let i = -1; i <= 1; i++)
        m.box(0.422 * s + 0.132 * i, 0.207, 0.384, 0.034, 0.386, 0.054, copper, 0, s * 0.162);
    }
    m.box(-0.054, 0.212, 0.366, 0.331, 0.06, 0.338, steel, -0.412, -0.381);
    grass(m, 0, -0.14, 0.498, 0.09);
    grass(m, 0.26, -0.505, 0.329);
    bracket(m, -0.461, 0.379, 0.121, 0.198);
  },
  traceSulfurElbow(m) {
    m.addCylinder(-0.208, 0.141, -0.141, 0.203, 0.203, 1.048, 7, { axis: 'x', ...rust });
    m.addCylinder(-0.575, 0.141, -0.141, 0.247, 0.247, 0.077, 7, { axis: 'x', ...patina });
    m.addCylinder(0.336, 0.134, 0.127, 0.211, 0.211, 0.77, 7, { axis: 'z', ...copper });
    m.addCylinder(0.336, 0.134, 0.514, 0.24, 0.24, 0.073, 7, { axis: 'z', ...steel });
    m.addCylinder(0.336, 0.134, 0.551, 0.151, 0.151, 0.022, 7, { axis: 'z', ...ink });
    for (let i = 0; i < 5; i++) {
      const angle = i * 1.217;
      m.drum(
        0.086 + 0.391 * Math.cos(angle),
        0.051,
        -0.131 + 0.396 * Math.sin(angle),
        0.094,
        0.217,
        i % 2 ? brass : ochre,
        5,
        0.178
      );
    }
    grass(m, -0.392, 0.494, 0.29);
  },
  traceHyphaCache(m) {
    m.box(-0.071, 0.051, 0, 1.105, 0.27, 0.726, iron, 0.023);
    for (let i = -2; i <= 2; i++) {
      m.box(i * 0.184, 0.222, -0.066, 0.156, 0.163, 0.567, i % 2 ? patina : enamel, 0, 0.086 * i);
      m.plate(i * 0.184, 0.229, 0.222, 0.087, 0.031, i === 2 ? mint : copper);
    }
    lead(
      m,
      [
        [-0.513, 0.061, 0.597],
        [-0.193, 0.209, 0.441],
        [-0.177, 0.328, 0.14],
        [0.231, 0.34, 0.044],
        [0.435, 0.267, -0.276],
      ],
      porcelain,
      0.036
    );
    bracket(m, -0.371, 0.311, -0.074, 0.161);
    bracket(m, -0.193, 0.381, 0.033, 0.123);
    grass(m, 0.485, -0.492, 0.323);
  },
  traceMossCrawler(m) {
    for (const s of sides) {
      m.box(s * 0.409, 0.058, -0.062, 0.229, 0.258, 1.046, ink, -s * 0.094);
      m.box(s * 0.397, 0.189, -0.057, 0.192, 0.093, 0.788, patina, -s * 0.094);
    }
    m.course(0, -0.064, 0.026, 0.732, 0.429, 0.823, 0.119, rust);
    m.drum(0.039, 0.358, -0.143, 0.294, 0.178, leaf, 6, 0.364);
    m.drum(-0.062, 0.442, -0.06, 0.153, 0.121, moss, 5, 0.212);
    m.plate(0.026, 0.218, 0.441, 0.401, 0.123, ink);
    m.plate(-0.104, 0.216, 0.446, 0.071, 0.065, amber);
    for (const s of sides) m.drum(0.139 * s, 0.169, 0.564, 0.146, 0.186, moss, 5, 0.161);
    bracket(m, 0.367, 0.225, 0.078, 0.196);
    grass(m, -0.536, 0.262, 0.321);
  },
  traceSporeFilter(m) {
    m.drum(0.141, 0.097, -0.062, 0.446, 0.381, patina, 8, 0.511);
    m.drum(0.141, 0.287, -0.062, 0.353, 0.091, ink, 8, 0.397);
    for (let i = -2; i <= 2; i++)
      m.box(0.139 + i * 0.116, 0.351, -0.061, 0.048, 0.044, 0.606 - Math.abs(i) * 0.081, steel);
    for (let i = 0; i < 3; i++) {
      const x = -0.489 + 0.121 * i,
        z = 0.207 - 0.288 * i,
        y = 0.208 + i * 0.121;
      m.drum(x, y * 0.5, z, 0.04, y + 0.093, porcelain, 4, 0.081);
      m.drum(x, y + 0.049, z, 0.045, 0.125, i === 0 ? pink : plum, 6, 0.156);
    }
    grass(m, 0.177, 0.507, 0.292);
    grass(m, 0.422, -0.461, 0.342);
  },
};

export const orchard: Traces = {
  tracePickerTractor(m) {
    for (const s of sides) {
      tire(m, s * 0.362, 0.157, -0.224, 0.205, 0.165);
      m.box(0.282 * s, 0.079, 0.359, 0.179, 0.289, 0.243, iron);
    }
    m.course(0, 0.045, 0, 0.614, 0.264, 1.029, 0.086, enamel);
    m.box(0, 0.374, -0.138, 0.518, 0.164, 0.377, ochre);
    m.box(0, 0.482, -0.138, 0.336, 0.09, 0.293, glass);
    m.plate(0, 0.493, 0.012, 0.186, 0.038, mint);
    m.box(0, 0.184, 0.524, 1.158, 0.114, 0.143, steel);
    for (const x of [-0.41, -0.208, 0, 0.208, 0.41]) m.box(x, 0.129, 0.639, 0.057, 0.064, 0.211, brass);
    grass(m, 0.43, -0.486, 0.198);
  },
  traceFruitCrates(m) {
    for (const s of sides) {
      const x = 0.305 * s,
        z = 0.165 * s;
      m.box(x, 0.102, z, 0.513, 0.381, 0.496, cedar);
      m.box(x, 0.243, z, 0.539, 0.104, 0.511, canvas);
      m.plate(x, 0.303, z, 0.432, 0.399, soil, true);
      m.plate(x, 0.172, z + 0.251, 0.137, 0.042, ink);
      fruit(m, x, 0.352, z);
    }
    grass(m, 0.336, -0.498, 0.321);
    grass(m, -0.363, 0.481, 0.338);
  },
  traceIrrigation(m) {
    m.addCylinder(0, 0.071, -0.216, 0.109, 0.109, 1.537, 7, { axis: 'x', ...patina });
    for (const s of sides) {
      m.box(0.541 * s, 0.048, -0.217, 0.153, 0.184, 0.337, steel);
      m.drum(0.539 * s, 0.217, -0.219, 0.067, 0.208, copper, 5, 0.083);
      m.box(0.539 * s, 0.327, -0.219, 0.23, 0.057, 0.064, brass, 0.414 * s);
    }
    m.drum(0, 0.092, -0.115, 0.193, 0.328, iron, 7, 0.212);
    m.drum(0, 0.287, -0.114, 0.211, 0.091, enamel, 7);
    lead(
      m,
      [
        [0, 0.146, -0.119],
        [-0.106, 0.071, 0.321],
        [-0.48, 0.04, 0.524],
      ],
      glass,
      0.095
    );
    grass(m, 0.34, 0.384, 0.323);
    grass(m, -0.438, -0.485, 0.376);
  },
  traceLampSeeds(m) {
    m.box(-0.066, 0.066, -0.091, 1.009, 0.286, 0.709, patina);
    m.plate(-0.066, 0.214, -0.091, 0.897, 0.561, soil, true);
    for (const s of sides)
      for (const t of sides) {
        const x = s * 0.218 - 0.066,
          z = t * 0.151 - 0.091;
        m.drum(x, 0.256, z, 0.106, 0.123, moss, 5, 0.128);
        m.drum(x, 0.352, z, 0.029, 0.162, leaf, 4, 0.042);
        m.drum(x, 0.457, z, 0.041, 0.139, t === s ? light : amber, 5, 0.093);
      }
    m.cells(0.176, 0.043, 0.45, 0.608, 0.34, 3);
    m.box(0.159, 0.007, 0.45, 0.494, 0.091, 0.248, iron);
    grass(m, 0.507, -0.451, 0.216);
    grass(m, -0.489, 0.524, 0.231);
  },
  tracePickingSled(m) {
    for (const s of sides) {
      m.box(0.351 * s, 0.02, 0, 0.104, 0.166, 1.32, patina);
      m.box(0.393 * s, 0.214, -0.137, 0.087, 0.191, 0.92, canvas);
      m.beam([0.344 * s, 0.042, 0.591], [0.293 * s, 0.193, 0.752], 0.078, cedar);
    }
    m.box(0, 0.133, -0.116, 0.832, 0.126, 0.951, cedar);
    m.box(0, 0.207, -0.437, 0.706, 0.124, 0.154, brass);
    fruit(m, 0.104, 0.245, -0.151);
    m.box(-0.164, 0.259, 0.145, 0.349, 0.163, 0.205, lime, 0.296);
    grass(m, 0.537, -0.363, 0.317);
    grass(m, -0.51, 0.04, 0.243);
  },
  traceApiaryBot(m) {
    m.drum(-0.096, 0.058, 0.033, 0.293, 0.321, iron, 6, 0.331);
    m.drum(-0.096, 0.266, 0.033, 0.314, 0.193, ochre, 6, 0.291);
    m.drum(-0.096, 0.38, 0.033, 0.267, 0.081, ink, 6, 0.278);
    m.drum(-0.096, 0.476, 0.033, 0.149, 0.134, ochre, 6, 0.253);
    m.box(-0.105, 0.576, 0.046, 0.213, 0.059, 0.157, glass);
    for (const s of sides) {
      m.addPrism(0.458 * s - 0.081, 0.248, 0.052, 6, 0.263, 0.212, 0.047, {
        ...porcelain,
        aspectZ: 0.647,
        rot: [0, -0.37 * s, -0.384 * s],
      });
    }
    m.box(-0.078, 0.177, 0.432, 0.276, 0.065, 0.25, copper);
    marker(m, 0.571, -0.416, enamel);
    grass(m, -0.262, -0.501, 0.359);
    grass(m, 0.195, 0.528, 0.216);
  },
};
