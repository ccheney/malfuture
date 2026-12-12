import { SPIN_PART, type MeshVec3 } from '../../../engine/meshBuilder.js';
import {
  type Workshop,
  type Paint,
  ink,
  steel,
  iron,
  porcelain,
  blue,
  brass,
  glass as tinted,
  cedar,
  moss,
  light,
  amber,
  mint,
} from '../workshop.js';
import {
  type Patch,
  amethyst,
  aqua,
  bank,
  basalt,
  clay,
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
  violet,
} from './details.js';

function cistern(m: Workshop, x: number, y: number, z: number, h: number, r: number) {
  m.drum(x, y + h * 0.5, z, r, h, blue, 8);
  for (const level of [0.125, 0.866]) m.drum(x, y + h * level, z, r + 0.028, 0.076, linen, 8);
  m.drum(x, y + h + 0.052, z, r * 0.696, 0.104, iron, 8, r);
  m.drum(x, y + h + 0.12, z, r * 0.411, 0.048, mint, 8);
  m.plate(x, y + h * 0.495, z + r + 0.007, r * 0.309, h * 0.55, aqua);
}

function funnel(m: Workshop, x: number, y: number, z: number, r: number, h: number) {
  const lip = (i: number, radius: number, height: number) => polar((i * Math.PI) / 5, radius, height, x, z);
  for (let i = 0; i < 10; i++) {
    const a = lip(i, r, y + h),
      b = lip(i + 1, r, y + h),
      u = lip(i, r * 0.172, y),
      v = lip(i + 1, r * 0.172, y);
    m.addQuad(u, a, b, v, i % 2 ? linen : blue);
    m.addQuad(v, b, a, u, i % 2 ? pool : jade);
    m.addQuad(a, lip(i, r, y + h + 0.072), lip(i + 1, r, y + h + 0.072), b, brass);
  }
  m.drum(x, y, z, r * 0.193, 0.134, pulse, 8);
}

export const cloud: Patch = {
  frontierMonsoon(m) {
    bank(m, basalt);
    cistern(m, 0, 0.145, 0, 1.076, 0.542);
    m.drum(0, 1.985, 0, 0.132, 1.441, tinted, 8, 0.255);
    m.drum(0, 1.611, 0, 0.342, 0.193, brass, 8, 0.22);
    funnel(m, 0, 2.651, 0, 0.939, 0.761);
    for (let j = 0; j < 5; j++) {
      const a = j * Math.PI * 0.4;
      m.beam(polar(a, 0.74, 0.15), polar(a, 0.243, 1.602), 0.127, steel);
      m.beam(polar(a, 0.243, 1.602), polar(a, 0.85, 3.305), 0.058, linen);
      const [x, , z] = polar(a, 0.529, 0);
      jewel(m, x, 2.446, z, 0.064, 0.238, pulse, pool);
    }
    jewel(m, 0, 3.071, 0, 0.168, 0.45, light, aqua);
  },
  frontierFogSails(m) {
    bank(m);
    for (const s of sides) {
      const x = s * 0.567,
        top = s === 1 ? 2.961 : 2.412;
      m.box(x, top * 0.5, 0.012, 0.094, top, 0.097, linen);
      jewel(m, x, top, 0.012, 0.114, 0.224, sparkle, brass);
      m.beam([x, 0.982, 0.02], [s * 0.784, 0.145, 0.466], 0.068, steel);
      cistern(m, x, 0.145, -0.294, 0.642, 0.324);
    }
    // Staggered, porous strips form a stepped fog screen; the channel below
    // leads into the pair of tanks behind it.
    for (let i = -3; i <= 3; i++) {
      const h = 1.423 + 0.091 * i;
      m.box(i * 0.147, 1.018 + h * 0.5, 0.02, 0.123, h, 0.042, i % 2 ? blue : pool, 0, 0, i % 2 ? 0.058 : -0.058);
    }
    m.box(0, 0.964, 0.061, 1.653, 0.149, 0.274, brass);
    for (const h of [1.531, 2.109]) m.box(0, h, 0.117, 1.162, 0.053, 0.048, linen);
    m.box(0, 0.974, 0.208, 1.571, 0.042, 0.032, mint);
    for (const s of sides) tuft(m, 0.339 * s, 0.536, 0.396);
  },
  frontierWindmill(m) {
    bank(m, basalt);
    m.drum(0, 0.904, -0.143, 0.264, 1.519, porcelain, 8, 0.541);
    m.drum(0, 1.68, -0.143, 0.334, 0.147, blue, 8);
    m.addPrism(0, 1.752, 0.144, 8, 0.181, 0.193, 0.671, { ...iron, axis: 'z' });
    const start = m.vertexCount;
    for (let j = 0; j < 6; j++) {
      const a = (j * Math.PI) / 3;
      m.box(
        0.514 * Math.cos(a),
        1.752 + 0.514 * Math.sin(a),
        0.345,
        0.716,
        0.149,
        0.069,
        j % 2 ? linen : pool,
        0,
        a + 0.161
      );
      m.box(0.795 * Math.cos(a), 1.752 + 0.795 * Math.sin(a), 0.384, 0.081, 0.154, 0.043, honey, 0, a + 0.161);
    }
    m.markSpinRange(start, SPIN_PART.TURBINE_Z, 0, 1.752);
    m.addPrism(0, 1.752, 0.502, 8, 0.099, 0.159, 0.084, { ...amber, axis: 'z' });
    cistern(m, 0.503, 0.145, -0.222, 0.572, 0.311);
    m.box(-0.392, 0.572, 0.069, 0.407, 0.859, 0.312, iron);
    m.box(-0.392, 1.035, 0.069, 0.429, 0.094, 0.349, brass);
    m.plate(-0.392, 0.587, 0.229, 0.196, 0.526, pool);
  },
  frontierRainLilies(m) {
    bank(m, pool, basalt);
    for (let j = 0; j < 3; j++) {
      const a = -Math.PI * 0.5 + (j * 2 * Math.PI) / 3,
        [x, , z] = polar(a, 0.48, 0),
        h = 1.599 - j * 0.371;
      m.drum(x, 0.13 + h * 0.5, z, 0.063, h, steel, 6, 0.115);
      m.drum(x, 0.359, z, 0.182, 0.423, tinted, 6, 0.271);
      funnel(m, x, h, z, 0.476, 0.414);
      jewel(m, x, h + 0.258, z, 0.087, 0.254, aqua);
    }
    for (const s of sides) tuft(m, s * 0.519, -0.304, 0.511);
  },
  frontierDewPool(m) {
    bank(m, clay);
    m.drum(0, 0.334, 0, 0.841, 0.38, porcelain, 10, 0.748);
    m.drum(0, 0.529, 0, 0.739, 0.039, jade, 10);
    m.drum(0, 0.573, 0, 0.588, 0.066, pool, 10);
    m.drum(0, 0.887, 0, 0.093, 0.561, brass, 6, 0.173);
    funnel(m, 0, 1.071, 0, 0.477, 0.241);
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 0.4,
        [x, , z] = polar(a, 0.477, 0);
      m.drum(x, 0.93, z, 0.019, 0.649, aqua, 4);
      jewel(m, x, 0.689, z, 0.079, 0.196, light, pool);
    }
    steps(m, 0, 0.478, 0.68, 0.623, 3, basalt);
    tuft(m, 0.653, -0.445, 0.543, moss);
  },
};

function relic(m: Workshop, x: number, y: number, z: number, h: number, r: number, tint: Paint = amethyst) {
  // Dark cut socket with a bright, split point.
  m.drum(x, y + h * 0.095, z, r * 1.15, h * 0.19, basalt, 5, r * 1.36);
  m.drum(x, y + h * 0.444, z, r * 0.817, h * 0.508, tint, 5, r);
  m.addPrism(x, y + h * 0.849, z, 5, 0, r * 0.817, h * 0.302, { ...aqua, topOffsetX: r * 0.28, capBottom: false });
  m.drum(x, y + h * 0.349, z, r * 1.021, 0.065, brass, 5);
}

function orbit(m: Workshop, x: number, y: number, z: number, r: number, c: Paint) {
  const at = (j: number, radius: number, d: number): MeshVec3 => [
    x + radius * Math.sin((j * Math.PI) / 7),
    y + radius * Math.cos((j * Math.PI) / 7),
    z + d,
  ];
  for (let j = 0; j < 14; j++) {
    const a = at(j, r, 0.042),
      b = at(j + 1, r, 0.042),
      u = at(j, r - 0.077, 0.042),
      v = at(j + 1, r - 0.077, 0.042);
    const p = at(j, r, -0.042),
      q = at(j + 1, r, -0.042),
      g = at(j, r - 0.077, -0.042),
      h = at(j + 1, r - 0.077, -0.042);
    m.addQuad(b, a, u, v, c);
    m.addQuad(p, q, h, g, c);
    m.addQuad(a, b, q, p, j % 2 ? brass : c);
    m.addQuad(u, g, h, v, c);
  }
}

export const glass: Patch = {
  frontierOrrery(m) {
    bank(m, basalt);
    m.drum(0, 0.394, 0, 0.656, 0.498, violet, 8, 0.812);
    m.drum(0, 0.71, 0, 0.751, 0.134, brass, 8);
    m.drum(0, 1.028, 0, 0.239, 0.508, basalt, 6, 0.549);
    m.drum(0, 1.341, 0, 0.348, 0.114, pulse, 8);
    for (const s of sides) {
      m.box(0.791 * s, 1.391, 0, 0.115, 2.488, 0.201, porcelain);
      jewel(m, 0.791 * s, 2.731, 0, 0.151, 0.409, aqua, brass);
    }
    orbit(m, 0, 2.386, 0, 0.844, brass);
    const start = m.vertexCount;
    orbit(m, 0, 2.386, 0, 0.684, violet);
    for (const s of sides) jewel(m, 0.604 * s, 2.386, 0, 0.107, 0.216, light, amethyst);
    jewel(m, 0, 2.386, 0, 0.343, 0.931, aqua, amethyst, 8);
    m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
    relic(m, 0, 3.169, 0, 0.476, 0.129);
    steps(m, 0, 0.56, 0.557, 0.542, 4, porcelain);
  },
  frontierLongEye(m) {
    bank(m, basalt);
    m.drum(0, 0.362, 0, 0.811, 0.434, porcelain, 10, 0.861);
    m.drum(0, 0.721, 0, 0.689, 0.284, brass, 10, 0.798);
    m.drum(0, 1.114, 0, 0.289, 0.513, violet, 10, 0.697);
    for (const s of sides) m.box(0.464 * s, 1.473, 0, 0.127, 1.277, 0.316, porcelain);
    m.addPrism(0, 1.995, 0, 8, 0.109, 0.109, 1.142, { ...brass, axis: 'x' });
    // Lens barrels share a single local axis, then slew together on the fork.
    const start = m.vertexCount;
    const barrel = (t: number, r: number, d: number, c: Paint) =>
      m.addPrism(0, 1.995 + t * 0.8, t * 0.6, 8, r, r, d, { ...c, rot: [Math.atan2(0.6, 0.8), 0, 0] });
    barrel(0, 0.282, 1.664, tinted);
    barrel(0.698, 0.342, 0.197, brass);
    barrel(0.838, 0.241, 0.069, pulse);
    barrel(-0.773, 0.296, 0.186, brass);
    barrel(-0.926, 0.119, 0.203, ink);
    m.markSpinRange(start, SPIN_PART.CRANE_Y, 0, 0);
    for (const s of sides) relic(m, s * 0.503, 0.482, 0.413, 0.696, 0.142);
    steps(m, 0, 0.418, 0.665, 0.472, 3, clay);
  },
  frontierPrismVault(m) {
    bank(m, basalt);
    m.drum(0, 0.305, 0, 0.755, 0.321, porcelain, 6, 0.862);
    relic(m, 0, 0.465, 0, 2.094, 0.442);
    for (let j = 0; j < 5; j++) {
      const a = j * Math.PI * 0.4,
        [x, , z] = polar(a, 0.728, 0);
      m.drum(x, 0.651, z, 0.103, 1.016, violet, 5, 0.221);
      m.drum(x, 1.199, z, 0.183, 0.122, brass, 5);
      m.beam([x, 1.217, z], polar(a, 0.419, 1.711), 0.089, linen);
      jewel(m, x, 1.436, z, 0.099, 0.39, sparkle);
    }
    tuft(m, -0.479, -0.46, 0.32);
  },
  frontierDigSite(m) {
    bank(m, clay);
    for (const s of sides) m.beam([0.711 * s, 0.14, -0.219], [0.179 * s, 1.883, -0.219], 0.113, cedar);
    m.box(0, 1.881, -0.219, 0.979, 0.126, 0.219, brass);
    m.drum(0, 1.598, -0.219, 0.021, 0.534, ink, 4);
    relic(m, 0, 0.663, -0.219, 0.691, 0.186);
    m.drum(0, 0.593, -0.219, 0.286, 0.139, brass, 6, 0.188);
    m.box(0.448, 0.412, 0.395, 0.529, 0.539, 0.438, cedar);
    for (const s of sides) m.box(0.448 + s * 0.139, 0.412, 0.395, 0.06, 0.578, 0.45, iron);
    for (let i = 0; i < 3; i++)
      relic(m, -0.584 + i * 0.172, 0.145, 0.328 + 0.114 * i, 0.469 + i * 0.195, 0.117, i % 2 ? jade : amethyst);
    tuft(m, 0.615, -0.318, 0.542);
  },
  frontierShardMap(m) {
    bank(m, basalt);
    m.drum(0, 0.353, 0, 0.713, 0.416, violet, 10, 0.781);
    m.drum(0, 0.625, 0, 0.776, 0.128, brass, 10);
    m.drum(0, 0.72, 0, 0.647, 0.062, tinted, 10);
    const start = m.vertexCount;
    for (let j = 0; j < 6; j++) {
      const a = (j * Math.PI) / 3;
      m.beam(polar(a, 0.139, 0.779), polar(a, 0.611, 0.779), 0.026, pulse);
      const [x, , z] = polar(a, 0.544, 1);
      jewel(m, x, 0.938, z, 0.097, 0.281, j % 2 ? pool : amethyst);
    }
    m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
    relic(m, 0, 0.747, 0, 0.872, 0.136);
    for (const s of sides) tuft(m, s * 0.512, 0.522, 0.496);
  },
};
