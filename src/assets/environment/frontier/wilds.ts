import { SPIN_PART, type MeshVec3 } from '../../../engine/meshBuilder.js';
import {
  type Workshop,
  type Paint,
  ink,
  iron,
  brass,
  cedar,
  leaf,
  moss,
  lime,
  light,
  amber,
  beacon,
  glass,
  soil,
} from '../workshop.js';
import {
  type Patch,
  amethyst,
  aqua,
  bank,
  basalt,
  bloom,
  chime,
  clay,
  coral,
  honey,
  jade,
  jewel,
  linen,
  polar,
  pool,
  pulse,
  sides,
  sparkle,
  tuft,
  violet,
} from './details.js';

function trunk(m: Workshop, x: number, z: number, h: number, r: number, wood = cedar) {
  m.drum(x, 0.145 + 0.5 * h, z, r * 0.533, h, wood, 7, r);
  for (let i = 0; i < 5; i++) {
    const angle = i * Math.PI * 0.4;
    m.beam(polar(angle, r * 1.793, 0.115, x, z), polar(angle, r * 0.552, 0.662, x, z), r * 0.505, wood);
  }
  // A pair of copper bands connects the sap sensor to the trunk.
  for (const y of [0.717, 0.977]) m.drum(x, y, z, r * 0.962, 0.071, brass, 7);
  m.box(x, 0.841, z + r * 0.836, r * 0.454, 0.36, 0.093, iron);
  m.plate(x, 0.841, z + r * 0.836 + 0.049, r * 0.169, 0.264, pulse);
}

function canopy(m: Workshop, x: number, y: number, z: number, r: number, c: Paint) {
  m.drum(x, y - r * 0.072, z, r, r * 0.445, leaf, 7, r * 0.548, 0.873);
  m.drum(x, y + r * 0.334, z, r * 0.48, r * 0.369, c, 7, r, 0.873);
  m.drum(x, y + r * 0.573, z, r * 0.183, r * 0.106, c === moss ? lime : c, 7, r * 0.48, 0.873);
}

function cabin(m: Workshop, x: number, y: number, z: number, r: number, c: Paint) {
  m.drum(x, y + 0.064, z, r * 1.272, 0.128, cedar, 8, r);
  m.drum(x, y + 0.409, z, r, 0.565, c, 8);
  m.drum(x, y + 0.766, z, r * 1.156, 0.156, brass, 8, r);
  m.drum(x, y + 0.992, z, 0.113, 0.312, leaf, 8, r * 1.16);
  m.box(x, y + 0.38, z + r * 0.94, r * 0.761, 0.531, 0.121, ink);
  for (const s of sides) m.plate(x + s * r * 0.155, y + 0.386, z + r * 0.94 + 0.064, r * 0.226, 0.421, amber);
}

export const symbiosis: Patch = {
  frontierHighBower(m) {
    bank(m);
    trunk(m, -0.112, -0.096, 3.145, 0.312);
    cabin(m, 0.133, 1.198, 0.011, 0.641, jade);
    for (const s of sides) {
      const x = 0.529 * s,
        y = 2.871 + s * 0.219;
      m.beam([-0.112, 2.081, -0.096], [x, y, -0.121], 0.147, cedar);
      canopy(m, x, y, -0.121, 0.478, s === 1 ? moss : jade);
      m.beam([-0.112, 0.741, -0.096], [0.135 + s * 0.56, 1.246, 0.163], 0.082, brass);
    }
    canopy(m, -0.112, 3.29, -0.096, 0.544, lime);
    for (const s of sides) m.box(0.133 + s * 0.112, 0.679, 0.794, 0.033, 1.206, 0.03, cedar);
    for (let j = 0; j < 5; j++) m.box(0.133, 0.26 + j * 0.202, 0.794, 0.283, 0.048, 0.052, linen);
  },
  frontierCopperRoost(m) {
    bank(m);
    for (const s of sides) {
      const y = s === 1 ? 1.717 : 1.221,
        x = s * 0.451;
      m.drum(x, y * 0.5, 0.019, 0.111, y, cedar, 6, 0.236);
      m.drum(x, 0.72, 0.019, 0.211, 0.106, brass, 5);
      m.drum(x, 1.021, 0.019, 0.192, 0.052, pulse, 6);
      cabin(m, x, y - 0.08, 0.019, 0.443, s === 1 ? linen : clay);
      canopy(m, x, y + 0.941, 0.018, 0.525, moss);
      tuft(m, x, 0.541, 0.428);
    }
    m.beam([-0.412, 1.198, 0.346], [0.44, 1.712, 0.346], 0.137, cedar);
    chime(m, 0.038, 1.46, 0.349, 0.467);
  },
  frontierEmberHouse(m) {
    bank(m, basalt, ink);
    trunk(m, -0.146, -0.094, 2.342, 0.304, ink);
    m.drum(-0.146, 2.506, -0.094, 0.083, 0.124, coral, 7, 0.151);
    m.drum(-0.146, 1.067, -0.094, 0.552, 0.11, soil, 8, 0.385);
    for (let j = 0; j < 6; j++) {
      const a = j * 0.85 - 0.494;
      m.box(
        -0.146 + Math.cos(a) * 0.633,
        1.145,
        -0.094 + Math.sin(a) * 0.633,
        0.496,
        0.139,
        0.309,
        soil,
        -a,
        0,
        j % 2 ? 0.151 : -0.079
      );
      if (j % 2) {
        const [x, , z] = polar(a, 0.714, 0, -0.146, -0.094);
        m.box(x, 1.447, z, 0.113, 0.556, 0.104, ink, -a, 0.157);
        jewel(m, x, 1.756, z, 0.064, 0.15, beacon, coral);
      }
    }
    m.beam([-0.141, 1.792, -0.094], [0.457, 2.195, -0.224], 0.165, ink);
    m.beam([0.451, 2.195, -0.224], [0.491, 2.438, -0.441], 0.082, ink);
    m.box(0.288, 1.835, -0.419, 0.99, 0.098, 0.697, iron, 0, 0.248);
    m.box(0.557, 1.599, -0.455, 0.072, 0.741, 0.086, ink);
    for (let j = 0; j < 3; j++) {
      const [x, , z] = polar(j * 2.19, 0.62, 0);
      jewel(m, x, 0.309, z, 0.081, 0.326, beacon, coral);
    }
    tuft(m, -0.454, 0.419, 0.296, moss);
  },
  frontierSapHouse(m) {
    bank(m);
    trunk(m, 0.218, -0.213, 1.559, 0.349);
    canopy(m, 0.218, 1.746, -0.213, 0.784, jade);
    m.box(-0.22, 0.673, 0.108, 0.862, 0.849, 0.859, cedar);
    m.box(-0.22, 1.119, 0.108, 1.131, 0.119, 1.072, leaf, 0, 0.116);
    m.box(-0.22, 0.671, 0.561, 0.752, 0.666, 0.127, ink);
    for (let j = -1; j <= 1; j++) m.plate(-0.22 + j * 0.205, 0.669, 0.629, 0.169, 0.495, j ? amber : aqua);
    chime(m, -0.684, 1.033, 0.621, 0.337);
    m.drum(0.553, 0.413, 0.366, 0.241, 0.536, brass, 7, 0.22);
    m.drum(0.553, 0.708, 0.366, 0.176, 0.055, pulse, 7);
    tuft(m, 0.405, -0.506, 0.53, lime);
  },
  frontierRootBurrow(m) {
    bank(m);
    m.drum(0, 0.561, -0.124, 0.647, 0.832, soil, 8, 0.813);
    canopy(m, 0, 1.031, -0.124, 0.846, moss);
    m.addPrism(0, 0.531, 0.557, 10, 0.453, 0.389, 0.37, { ...brass, axis: 'z' });
    m.addPrism(0, 0.531, 0.751, 10, 0.377, 0.374, 0.044, { ...cedar, axis: 'z' });
    for (const s of sides) {
      m.box(0.132 * s, 0.544, 0.79, 0.18, 0.402, 0.034, amber);
      tuft(m, 0.58 * s, 0.319, 0.412, lime);
    }
    m.drum(0.491, 1.223, -0.28, 0.102, 0.709, iron, 6);
    m.drum(0.491, 1.611, -0.28, 0.143, 0.091, honey, 6);
    m.drum(0.491, 1.695, -0.28, 0.048, 0.084, light, 6, 0.102);
  },
};

function fireflies(m: Workshop, count: number, r: number, y: number, spread: number) {
  const start = m.vertexCount;
  for (let j = 0; j < count; j++) {
    const [x, h, z] = polar(j * 2.4, r * (0.57 + (j % 3) * 0.177), y + spread * Math.sin(j * 1.65));
    jewel(m, x, h, z, 0.044 + (j % 2) * 0.027, 0.152, [sparkle, aqua, bloom][j % 3], light, 4);
  }
  m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
}

function orchid(m: Workshop, x: number, y: number, z: number, r: number, c: Paint) {
  m.drum(x, 0.145 + (y - 0.145) * 0.5, z, 0.031, y - 0.145, jade, 5, 0.064);
  for (let j = 0; j < 6; j++) {
    const angle = (j * Math.PI) / 3;
    const a = polar(angle, r, y + r * 0.433, x, z);
    const b = polar(angle - 0.439, r * 0.49, y + r * 0.061, x, z),
      d = polar(angle + 0.439, r * 0.49, y + r * 0.061, x, z);
    const tip: MeshVec3 = [x, y, z];
    m.addQuad(tip, d, a, b, c, [0, 1, 0]);
    m.addQuad(tip, b, a, d, violet, [0, -1, 0]);
  }
  jewel(m, x, y + 0.061, z, r * 0.267, r * 0.784, sparkle, c);
}

export const night: Patch = {
  frontierFireflyCourt(m) {
    bank(m, violet);
    m.drum(0, 0.392, 0, 0.776, 0.494, glass, 10, 0.589);
    m.drum(0, 0.681, 0, 0.859, 0.09, brass, 10);
    m.drum(0, 0.758, 0, 0.728, 0.067, aqua, 10);
    for (let j = 0; j < 8; j++) {
      const a = (j * Math.PI) / 4;
      m.beam(polar(a, 0.789, 0.724), polar(a, 0.689, 2.465), 0.044, brass);
      m.beam(polar(a, 0.689, 2.465), polar(a, 0.112, 3.104), 0.069, linen);
    }
    m.drum(0, 3.154, 0, 0.099, 0.149, brass, 8, 0.206);
    jewel(m, 0, 3.379, 0, 0.147, 0.401, bloom, amethyst);
    fireflies(m, 13, 0.614, 1.629, 0.717);
    orchid(m, 0, 1.083, 0, 0.429, bloom);
  },
  frontierAurora(m) {
    bank(m, basalt);
    m.drum(0, 0.276, 0, 0.628, 0.262, violet, 8, 0.786);
    m.drum(0, 0.48, 0, 0.437, 0.152, pulse);
    m.drum(0, 1.623, 0, 0.064, 2.173, brass, 6, 0.146);
    const start = m.vertexCount;
    // A helix of light vanes slowly turns on the central spindle.
    for (let j = 0; j < 12; j++) {
      const a = j * 0.701,
        h = 0.633 + 0.164 * j,
        r = 0.523 + Math.sin(j * 0.288) * 0.299;
      m.box(0, h, 0, r * 1.922, 0.067, 0.082, iron, -a);
      for (const s of sides) {
        const [x, , z] = polar(a, s * r, 0);
        jewel(m, x, h, z, 0.093, 0.287, [amethyst, aqua, bloom][j % 3], s === 1 ? light : pulse, 4);
      }
    }
    m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
    jewel(m, 0, 2.775, 0, 0.166, 0.48, sparkle, amethyst);
    for (const s of sides) tuft(m, 0.527 * s, 0.46, 0.319, jade);
  },
  frontierBellFlower(m) {
    bank(m, violet);
    for (let j = 0; j < 5; j++) {
      const a = j * 1.257;
      const [x, , z] = polar(a, 0.574, 0);
      m.beam([x * 0.371, 0.145, z * 0.371], [x, 1.157, z], 0.081, jade);
      m.beam([x, 1.157, z], [x * 1.351, 1.24, z * 1.351], 0.063, brass);
      chime(m, x * 1.351, 1.24, z * 1.351, 0.369, j % 2 ? aqua : bloom);
    }
    orchid(m, 0, 2.043, 0, 0.872, amethyst);
    m.drum(0, 0.614, 0, 0.125, 0.936, violet, 6, 0.296);
    jewel(m, 0, 2.462, 0, 0.125, 0.321, pulse, pool);
    fireflies(m, 6, 0.714, 1.597, 0.153);
  },
  frontierMothPond(m) {
    bank(m, pool, basalt);
    for (let j = 0; j < 4; j++) {
      const a = j * Math.PI * 0.5 + 0.478,
        [x, , z] = polar(a, 0.514, 0);
      m.drum(x, 0.189, z, 0.351, 0.088, jade, 7);
      orchid(m, x, 0.509 + j * 0.15, z, 0.368, j % 2 ? bloom : amethyst);
    }
    m.drum(0, 0.601, 0, 0.09, 0.912, glass, 6, 0.184);
    jewel(m, 0, 1.338, 0, 0.267, 0.662, aqua, violet);
    fireflies(m, 9, 0.759, 1.538, 0.212);
    for (const s of sides) tuft(m, 0.693 * s, 0.042, 0.514, jade);
  },
  frontierGlowTrail(m) {
    bank(m);
    for (let i = -2; i <= 2; i++) {
      m.drum(0.129 * Math.sin(i), 0.192, i * 0.298, 0.176, 0.101, basalt, 6, 0.221, 0.686);
      m.drum(0.129 * Math.sin(i), 0.249, i * 0.298, 0.087, 0.018, pulse, 6, 0.117, 0.646);
    }
    for (const s of sides) {
      for (const t of sides) {
        const x = s * 0.495,
          z = t * 0.377,
          h = 1.057 + 0.21 * s - 0.178 * t;
        m.drum(x, h * 0.5, z, 0.038, h, violet, 6, 0.108);
        jewel(m, x, h, z, 0.142, 0.351, t > 0 ? amethyst : bloom, aqua);
      }
      tuft(m, s * 0.651, 0.064, 0.711, jade);
    }
    fireflies(m, 6, 0.342, 0.803, 0.276);
  },
};
