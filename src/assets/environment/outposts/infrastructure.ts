import { BLINK_MODE } from '../../../engine/meshBuilder.js';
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
  moss,
  amber,
  mint,
} from '../workshop.js';
import { red, enamel, electric, flame, retrofit } from './fittings.js';

export function buildInfrastructure(models: ModelMap<CpuMesh>) {
  install(models, 'megastructureRib', (m) => {
    // Shattered pier stood up as shelter. Split rebar and a snapped crossbeam
    // break the crown on the side opposite the surviving power conduit.
    m.box(-0.947, 3.454, -0.119, 0.912, 0.333, 0.859, iron, 0.128, -0.235);
    m.box(-0.943, 3.64, -0.121, 0.892, 0.059, 0.533, steel, 0.128, -0.235);
    for (let i = 0; i < 3; i++)
      m.beam(
        [-1.199, 3.475, i * 0.206 - 0.328],
        [-1.619 - 0.119 * i, 3.681 + 0.097 * i, i * 0.17 - 0.271],
        0.041,
        copper
      );
    m.box(-1.776, 0.469, 0.212, 0.423, 0.521, 0.953, iron, 0, 0.206);
    m.box(1.417, 0.632, 0.392, 0.57, 0.093, 0.455, steel, 0, -0.122);
    // Vaulted shoulders leave the road clear below the fractured crown.
    for (const s of [-1, 1]) {
      m.course(1.623 * s, 0, 0, 0.91, 0.449, 1.05, 0.146, concrete);
      m.box(1.57 * s, 1.029, 0, 0.602, 1.425, 0.733, porcelain, 0, 0.1 * s);
      m.beam([1.53 * s, 1.634, 0], [0.615 * s, 3.029, 0], 0.61, concrete);
      m.beam([1.717 * s, 1.468, 0.356], [0.69 * s, 3.15, 0.356], 0.118, iron);
      m.plate(1.57 * s, 1.026, 0.375, 0.123, 0.676, mint);
      m.box(1.412 * s, 1.598, 0, 0.859, 0.14, 0.991, copper);
    }
    m.box(0, 3.094, 0, 1.834, 0.453, 0.871, iron);
    m.box(-0.246, 3.361, 0, 1.327, 0.154, 0.76, steel, 0, 0.078);
    for (let i = -3; i <= 3; i++) m.plate(i * 0.242, 3.051, 0.443, 0.174, 0.105, i === 1 ? ink : electric);
    m.addPipe(
      [
        [0.746, 3.27, 0],
        [1.139, 3.404, -0.129],
        [1.362, 2.732, 0.187],
        [1.49, 1.683, 0],
      ],
      0.052,
      5,
      copper
    );
  });

  retrofit(models, 'collapsedSpan', (m) => {
    m.beam([-1.12, 0.228, 0.42], [-0.136, 0.851, 0.482], 0.143, copper);
    m.beam([1.076, 0.236, -0.35], [0.301, 1.17, -0.487], 0.127, iron);
    m.addPipe(
      [
        [-1.07, 0.821, -0.41],
        [-0.158, 0.435, -0.616],
        [0.57, 0.688, -0.486],
        [0.993, 1.2, -0.427],
      ],
      0.057,
      5,
      iron
    );
    for (const x of [-1.156, -0.815, -0.474])
      m.box(x, 0.783 + 0.441 * (x + 0.753), -0.384, 0.179, 0.041, 0.233, brass, 0, 0.422);
    m.drum(1.199, 0.215, 0.464, 0.179, 0.318, moss, 5, 0.281);
  });

  install(models, 'fallenDeckSlab', (m) => {
    for (const s of [-1, 1]) {
      const slab = new Workshop();
      slab.course(0, 0, 0, 1.156, 0.193, 1.538, 0.167, concrete);
      slab.box(0, 0.211, 0, 1.085, 0.067, 1.295, iron);
      slab.plate(0, 0.252, 0, 0.643, 0.074, porcelain, true);
      for (const z of [-0.539, 0.539]) slab.plate(0, 0.25, z, 1.068, 0.046, brass, true);
      slab.box(0, 0.258, 0.707, 1.031, 0.11, 0.074, steel, 0, -0.041);
      m.merge(slab, s * 0.593, 0.074, s * 0.035, 0.043 * s, 0.057 * s, 0.193 * s);
    }
    for (const z of [-0.41, 0.24, 0.386]) m.box(0.041, 0.137, z, 0.452, 0.041, 0.045, copper, z, 0.13);
    m.drum(1.103, 0.162, -0.516, 0.174, 0.332, steel, 5, 0.338);
  });

  retrofit(models, 'damSegment', (m) => {
    // Sluice gate rollers and mineral staining beneath each wing.
    m.addCylinder(0, 2.227, 0, 0.144, 0.144, 1.726, 8, { ...copper, axis: 'x' });
    for (const s of [-1, 1]) {
      m.box(0.383 * s, 1.139, 0.137, 0.061, 1.625, 0.06, brass);
      m.box(1.23 * s, 1.999, -0.326, 0.746, 0.144, 0.687, iron);
      m.plate(1.24 * s, 1.594, 0.002, 0.198, 0.694, leaf);
      m.plate(1.183 * s, 0.992, 0.448, 0.353, 0.331, moss);
    }
  });

  install(models, 'deadBillboardFrame', (m) => {
    for (const s of [-1, 1]) {
      const x = s * 1.062;
      m.box(x, 0.133, 0, 0.427, 0.27, 0.36, concrete);
      m.box(x, 1.429, 0, 0.147, 2.484, 0.138, steel);
      m.beam([x, 0.034, -0.624], [x, 1.599, 0], 0.106, copper);
      m.box(0, 2.07 + s * 0.551, 0, 2.503, 0.112, 0.167, iron);
      m.beam([s * 0.987, 1.532, -0.126], [-s * 0.211, 2.55, -0.126], 0.069, steel);
    }
    m.box(0, 2.071, 0, 2.157, 0.974, 0.037, ink);
    // Torn vinyl and loose conduit stay behind the dead display.
    for (let i = -4; i <= 4; i++) {
      const x = i * 0.199;
      m.addTriangle(
        [x - 0.095, 1.479, 0.044],
        [x, 1.104 + 0.237 * Math.sin(i * 5), 0.126],
        [x + 0.095, 1.479, 0.044],
        null,
        null,
        null,
        i % 3 ? enamel : porcelain
      );
    }
    m.addPipe(
      [
        [-1, 1.499, 0],
        [-0.657, 0.734, -0.135],
        [0.152, 0.568, -0.033],
        [0.634, 1.576, 0],
      ],
      0.031,
      4,
      copper
    );
    m.box(0.733, 2.683, 0, 0.87, 0.106, 0.18, red, 0, -0.131);
  });

  install(models, 'signBoneyardHeap', (m) => {
    m.course(0, 0, 0, 2.379, 0.245, 1.905, 0.352, copper);
    // Slabs scavenged for a waist-high windbreak, their old unpowered
    // enamel kept under the dead sign face and its registered UV mount.
    for (const s of [-1, 1]) {
      m.box(s * 0.935, 0.537, -0.292, 0.132, 1.107, 0.217, iron, 0, -s * 0.123);
      m.beam([s * 0.982, 0.984, -0.27], [s * 0.889, 0.216, 0.512], 0.088, steel);
      m.box(0.788 * s, 0.231, 0.556, 0.632, 0.268, 0.311, s > 0 ? porcelain : steel, 0.262 * s);
    }
    m.box(-0.229, 1.278, -0.201, 1.698, 0.117, 0.269, brass, 0.28);
    m.box(0.864, 0.676, -0.414, 0.412, 1.296, 0.161, blue, 0.318, -0.256);
    m.box(0.596, 0.206, 0.478, 0.359, 0.113, 0.211, iron);
    const dead = new Workshop();
    dead.box(0, 0, -0.1, 1.635, 0.91, 0.169, steel);
    dead.plate(0, 0, -0.01, 1.431, 0.757, ink);
    m.merge(dead, -0.18, 0.82, -0.2, 0, 0.28);
    for (let i = 0; i < 3; i++) {
      const board = new Workshop();
      board.box(0, 0, 0, 1.057, 0.591, 0.086, [blue, brass, red][i]);
      board.plate(0, 0, 0.049, 0.957, 0.494, iron);
      for (let j = -1; j <= 1; j++) board.plate(j * 0.247, 0, 0.054, 0.107, 0.297, porcelain);
      board.box(0, -0.427, -0.024, 0.093, 0.477, 0.092, steel);
      m.merge(
        board,
        0.543 - i * 0.563,
        i === 0 ? 0.484 : 0.332,
        i === 0 ? -0.714 : 0.452,
        i === 0 ? 0.81 : -1.397,
        -0.512 + i * 0.621,
        0.217 - i * 0.239
      );
    }
    m.addPipe(
      [
        [-0.932, 0.336, 0.741],
        [-0.688, 0.351, 0.948],
        [0.434, 0.349, 0.818],
        [0.978, 0.096, 0.781],
      ],
      0.057,
      5,
      enamel
    );
  });

  retrofit(models, 'ruinedWallCorner', (m) => {
    for (let i = 0; i < 4; i++) {
      m.box(-0.717 + i * 0.193, 1.591, -0.576, 0.041, 0.458, 0.042, copper, 0, 0.328 - i * 0.221);
      m.box(
        -0.241 + i * 0.349,
        0.156,
        0.86 - i * 0.14,
        0.286,
        0.295,
        0.364,
        i % 2 ? concrete : steel,
        i * 0.619,
        0.192
      );
    }
    m.drum(-0.431, 0.35, -0.168, 0.233, 0.608, leaf, 5, 0.327);
    m.drum(-0.11, 0.268, -0.249, 0.232, 0.509, moss, 5, 0.247);
    m.plate(0.059, 0.895, -0.387, 0.885, 0.099, red);
  });

  retrofit(models, 'brokenPylon', (m) => {
    m.addPipe(
      [
        [-0.189, 2.571, 0.269],
        [-0.545, 1.917, 0.398],
        [-0.362, 0.537, 0.625],
        [0.44, 0.243, 0.49],
      ],
      0.041,
      4,
      copper
    );
    m.addPipe(
      [
        [1.06, 2.058, -0.013],
        [0.894, 1.154, -0.136],
        [0.391, 0.872, -0.366],
      ],
      0.034,
      4,
      ink
    );
    for (const x of [0.976, 1.105]) m.drum(x, 1.947, -0.018, 0.073, 0.243, porcelain, 5, 0.094);
  });

  install(models, 'viaductPier', (m) => {
    m.drum(0, 0.188, 0, 0.752, 0.376, concrete, 8, 1.02);
    m.course(0, 0.354, 0, 0.862, 1.87, 0.757, 0.129, concrete);
    for (const s of [-1, 1]) {
      m.beam([s * 0.308, 1.243, 0], [s * 0.831, 2.54, 0], 0.48, steel);
      m.box(s * 0.726, 2.596, 0, 0.596, 0.28, 0.879, copper);
      m.plate(s * 0.261, 0.897, 0.386, 0.104, 0.793, iron);
    }
    m.box(0, 2.656, 0, 2.249, 0.26, 0.793, iron);
    m.box(0, 1.507, 0.381, 0.741, 0.377, 0.096, blue);
    m.plate(0, 1.506, 0.435, 0.581, 0.265, electric);
  });

  // Asphalt stays flush. The sign plate faces out over the right parapet.
  for (const id of ['viaductDeck', 'causewayCulvert']) {
    const span = id === 'viaductDeck',
      length = span ? 3.6 : 3.2,
      edge = span ? 1.62 : 1.72;
    install(models, id, (m) => {
      m.box(0, 0.02, 0, edge * 2 - 0.255, 0.04, length, iron);
      for (let i = -1; i <= 1; i++) m.plate(0, 0.047, (i * length) / 3, 0.083, 0.68, porcelain, true);
      for (const s of [-1, 1]) {
        const x = s * edge;
        m.box(x, 0.202, 0, 0.274, 0.401, length, concrete);
        m.plate(s * 1.303, 0.047, 0, 0.052, length, brass, true);
        for (let i = -2; i <= 2; i++) m.plate(x, 0.409, (i * length) / 5, 0.174, 0.447, i % 2 ? brass : ink, true);
        for (const d of [-1, 1]) {
          const z = 1.085 * d;
          if (span) m.beam([x, -0.448, z], [x, 0, 0.253 * d], 0.164, steel);
          else {
            m.addCylinder(s * 1.931, -0.192, 0.56 * d, 0.364, 0.364, 0.73, 8, { ...copper, axis: 'x' });
            m.addCylinder(s * 2.284, -0.192, 0.56 * d, 0.268, 0.268, 0.06, 8, { ...ink, axis: 'x' });
          }
          m.beam([x, 0.399, z], [s * 1.447, 2.046, z], 0.084, steel);
          m.box(s * 1.294, 2.04, z, 0.448, 0.12, 0.191, amber, 0, 0.181 * s);
        }
        m.box(x, -0.425, 0, 0.29, 0.237, length, steel);
      }
      if (!span) for (const z of [-0.356, 0.356]) m.box(1.779, 0.645, z, 0.073, 0.558, 0.073, steel);
      m.box(span ? 1.717 : 1.823, span ? 0.302 : 0.922, 0, 0.12, 0.331, span ? 1.34 : 0.984, blue);
    });
  }

  install(models, 'roofedTunnelPortal', (m) => {
    for (const s of [-1, 1]) {
      const x = s * 1.854;
      m.course(x, 0, 0, 0.702, 2.209, 2.067, 0.118, concrete);
      m.box(s * 2.257, 0.857, 0, 0.399, 1.713, 1.927, iron, 0, s * 0.342);
      m.plate(x, 1.284, 1.042, 0.286, 1.435, ink);
      for (let j = 0; j < 4; j++) m.plate(x, 0.773 + j * 0.336, 1.051, 0.189, 0.214, j % 2 ? amber : brass);
      m.box(s * 1.848, 2.683, 0, 0.549, 0.291, 2.113, copper);
      m.vent(s * 0.795, 2.997, -0.109, 1.128, 1.139);
    }
    m.course(0, 2.15, 0, 4.445, 0.467, 2.15, 0.181, steel);
    m.course(0, 2.615, 0, 3.041, 0.383, 1.794, 0.272, iron);
    m.box(0, 2.229, 1.106, 2.253, 0.416, 0.099, enamel);
    m.plate(0, 2.214, 1.163, 2.037, 0.273, electric);
    for (const z of [-0.77, 0.68]) m.box(0, 2.107, z, 2.853, 0.087, 0.145, amber);
  });

  install(models, 'interchangeRamp', (m) => {
    // Stitch a continuous curved apron to avoid competing coplanar road surfaces.
    const x = (z: number) => 0.969 * Math.sin(z * 0.839);
    for (let i = 0; i < 7; i++) {
      const a = -1.995 + i * 0.57,
        b = a + 0.57;
      const strip = (shift: number, width: number, y: number, mat: typeof iron) => {
        const p = (z: number, d: number) => [x(z) + shift + d, y, z] as const;
        m.addQuad(p(a, -width), p(b, -width), p(b, width), p(a, width), mat);
      };
      strip(0, 1.267, 0.041, iron);
      if (i % 2 === 0) strip(0, 0.052, 0.053, porcelain);
      for (const s of [-1, 1]) {
        m.beam([x(a) + s * 1.289, 0.154, a], [x(b) + s * 1.289, 0.154, b], 0.291, concrete);
        strip(s * 1.289, 0.051, 0.303, i % 2 ? ink : brass);
      }
    }
  });

  install(models, 'reflectorPostRow', (m) => {
    for (let i = 0; i < 5; i++) {
      const z = -1.193 + i * 0.596;
      m.box(0, 0.071, z, 0.242, 0.142, 0.206, iron);
      m.drum(0, 0.317, z, 0.094, 0.388, i % 2 ? steel : porcelain, 4, 0.146);
      m.box(0, 0.52, z, 0.19, 0.155, 0.16, { ...(i < 3 ? amber : flame), blinkMode: BLINK_MODE.SEQUENTIAL_STROBE });
      m.box(0, 0.608, z, 0.217, 0.052, 0.181, ink, 0.09 * i);
    }
  });
}
