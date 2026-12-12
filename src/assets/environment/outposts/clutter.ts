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
  amber,
  cedar,
  paint,
  type Paint,
} from '../workshop.js';
import { red, enamel, sand, flame, electric, retrofit, arc } from './fittings.js';

export const outpostVariants: Record<string, string[]> = {
  barrelCluster: ['stoveAndFuelCans'],
  tyreStack: ['wheelRack', 'tyrePlanter'],
  coneRow: ['foldingRoadSigns'],
  cableSpool: ['copperReels', 'coiledHose'],
  palletStack: ['lumberOffcuts', 'salvageSkid'],
  tarpedCargo: ['wrappedBales', 'canvasPanniers'],
};

function stove(m: Workshop) {
  // Shared flame anchor for the two explosive barrel models.
  m.drum(0.02, 0.367, 0.28, 0.233, 0.734, red, 8, 0.209);
  m.drum(0.02, 0.681, 0.28, 0.245, 0.146, ink);
  m.drum(0.02, 0.759, 0.28, 0.195, 0.035, amber, 6);
  for (const s of [-1, 1])
    m.addPrism(0.02 + s * 0.066, 0.901, 0.28, 5, 0.011, 0.106, 0.297 + s * 0.107, { ...flame, topOffsetX: 0.063 });
}

function wheel(m: Workshop, x: number, y: number, z: number, tilt: number) {
  const tyre = new Workshop();
  tyre.addPrism(0, 0, 0, 9, 0.316, 0.323, 0.192, { ...ink, capTop: false, capBottom: false });
  // Reversed winding inside the bore. Only loose wheels expose the far sidewall.
  const point = (angle: number, height: number, r = 0.172) =>
    [Math.cos(angle) * r, height, Math.sin(angle) * r] as const;
  for (let i = 0; i < 9; i++) {
    const a = (i * Math.PI * 2) / 9,
      b = ((i + 1) * Math.PI * 2) / 9;
    tyre.addQuad(point(a, -0.096), point(b, -0.096), point(b, 0.096), point(a, 0.096), ink);
    arc(tyre, 0, 0.096, 0, 0.316, 0.144, a, b, i === 3 ? steel : iron);
    if (tilt) tyre.addQuad(point(a, -0.096), point(a, -0.096, 0.323), point(b, -0.096, 0.323), point(b, -0.096), iron);
  }
  m.merge(tyre, x, y, z, 0, 0, tilt);
}

function reel(m: Workshop, x: number, y: number, z: number, r: number, width: number, wire: Paint) {
  m.addCylinder(x, y, z, r * 0.718, r * 0.718, width, 8, { ...wire, axis: 'x' });
  for (const s of [-1, 1]) {
    m.addCylinder(x + width * s * 0.5, y, z, r, r, 0.069, 8, { ...sand, axis: 'x' });
    m.addCylinder(x + (width * 0.5 + 0.039) * s, y, z, r * 0.24, r * 0.24, 0.056, 6, { ...ink, axis: 'x' });
  }
}

function skid(m: Workshop) {
  for (const x of [-0.462, 0.462]) m.box(x, 0.061, 0, 0.123, 0.122, 1.06, cedar);
  for (let i = -2; i <= 2; i++) m.box(0, 0.144, i * 0.217, 1.189, 0.058, 0.182, i % 2 ? sand : brass);
}

function bundle(m: Workshop, x: number, z: number, w: number, d: number, h: number, tint: Paint) {
  m.course(x, 0, z, w, h * 0.8, d, 0.093, tint);
  m.drum(x, h * 0.893, z, w * 0.53, h * 0.234, tint, 4, w * 0.692, d / w);
  for (const s of [-1, 1]) {
    m.box(x + w * 0.254 * s, h * 0.506, z, 0.063, h * 1.024, d + 0.019, iron);
    m.plate(x + w * 0.254 * s, h * 0.297, z + d * 0.5 + 0.013, 0.105, 0.133, brass);
  }
}

export function buildClutter(models: ModelMap<CpuMesh>) {
  install(models, 'barrelCluster', (m) => {
    stove(m);
    for (const s of [-1, 1]) {
      const x = s * 0.265;
      m.drum(x, 0.363, -0.207, 0.236, 0.726, s === 1 ? enamel : copper, 8);
      m.drum(x, 0.367, -0.207, 0.248, 0.146, porcelain);
      m.drum(x, 0.731, -0.207, 0.247, 0.059, iron);
      m.drum(x + 0.084, 0.775, -0.237, 0.046, 0.043, brass, 6);
    }
  });
  install(models, 'stoveAndFuelCans', (m) => {
    stove(m);
    for (let i = -1; i <= 1; i++) {
      const x = 0.357 * i;
      m.course(x, 0, -0.237, 0.324, 0.578, 0.441, 0.077, i === 0 ? steel : brass);
      m.box(x, 0.584, -0.261, 0.103, 0.143, 0.266, iron);
      m.plate(x, 0.295, -0.012, 0.184, 0.25, red);
    }
  });

  install(models, 'tyreStack', (m) => {
    for (let i = 0; i < 3; i++) wheel(m, -0.128, 0.099 + i * 0.194, 0.036 * i, 0);
    wheel(m, 0.401, 0.332, -0.055, -1.166);
    m.box(-0.126, 0.31, -0.221, 0.09, 0.601, 0.073, copper);
  });
  install(models, 'wheelRack', (m) => {
    m.box(0, 0.093, 0, 1.331, 0.186, 0.436, copper);
    for (let i = -2; i <= 2; i++) wheel(m, i * 0.231, 0.431, 0, 1.571);
    m.addCylinder(0, 0.43, 0, 0.077, 0.077, 1.38, 6, { ...steel, axis: 'x' });
  });
  install(models, 'tyrePlanter', (m) => {
    for (const x of [-0.331, 0.33]) {
      wheel(m, x, 0.098, 0, 0);
      wheel(m, x, 0.292, 0, 0);
      for (let i = 0; i < 3; i++) {
        m.addPrism(x, 0.484, i * 0.074 - 0.063, 5, 0.01, 0.098, 0.329, {
          ...paint([0.276, 0.503, 0.176]),
          topOffsetX: (i - 1) * 0.203,
        });
      }
    }
  });

  install(models, 'coneRow', (m) => {
    for (let i = 0; i < 4; i++) {
      const cone = new Workshop();
      cone.box(0, 0.031, 0, 0.363, 0.062, 0.358, ink);
      cone.drum(0, 0.313, 0, 0.033, 0.525, i === 2 ? red : copper, 6, 0.161);
      cone.drum(0, 0.364, 0, 0.081, 0.101, porcelain, 6, 0.104);
      m.merge(cone, -0.839 + i * 0.558, 0, 0, 0, i * 0.075);
    }
  });
  install(models, 'foldingRoadSigns', (m) => {
    for (const x of [-0.596, 0.596]) {
      for (const s of [-1, 1]) m.box(x, 0.279, s * 0.092, 0.614, 0.591, 0.068, brass, 0, 0, -s * 0.262);
      for (let i = -1; i <= 1; i++) m.box(x + i * 0.169, 0.324, 0.124, 0.079, 0.247, 0.044, ink, 0, 0.458, -0.261);
      m.box(x, 0.569, 0, 0.336, 0.059, 0.14, steel);
    }
  });

  install(models, 'cableSpool', (m) => {
    reel(m, 0, 0.516, 0, 0.478, 0.616, ink);
    for (let i = -2; i <= 2; i++)
      m.addCylinder(0.112 * i, 0.516, 0, 0.356, 0.356, 0.038, 8, {
        ...copper,
        axis: 'x',
        capTop: false,
        capBottom: false,
      });
    for (const x of [-0.405, 0.405]) m.box(x, 0.258, 0.016, 0.109, 0.511, 0.295, steel);
    m.addPipe(
      [
        [0.137, 0.244, 0.172],
        [0.092, 0.058, 0.427],
        [-0.226, 0.05, 0.692],
        [-0.479, 0.046, 0.559],
      ],
      0.047,
      5,
      ink
    );
  });
  install(models, 'copperReels', (m) => {
    for (const s of [-1, 1]) reel(m, s * 0.209, 0.297, -0.135, 0.297, 0.332, copper);
    reel(m, 0, 0.282, 0.429, 0.281, 0.639, blue);
  });
  install(models, 'coiledHose', (m) => {
    for (let i = 0; i < 4; i++) {
      const r = 0.32 + i * 0.021;
      m.addPipe(
        Array.from({ length: 10 }, (_, j) => {
          const a = (j * Math.PI * 2) / 9;
          return [Math.cos(a) * r, 0.085 + i * 0.127, Math.sin(a) * r];
        }),
        0.069,
        4,
        i === 2 ? brass : enamel
      );
    }
    m.addPipe(
      [
        [0.371, 0.467, 0],
        [0.402, 0.177, 0.337],
        [0.22, 0.083, 0.583],
        [-0.188, 0.083, 0.633],
      ],
      0.066,
      4,
      enamel
    );
    m.box(-0.213, 0.079, 0.629, 0.233, 0.149, 0.155, copper);
  });

  install(models, 'palletStack', (m) => {
    skid(m);
    const second = new Workshop();
    skid(second);
    m.merge(second, 0, 0.173, 0, 0, 0.119);
    for (const x of [-0.326, 0.339]) m.box(x, 0.179, 0, 0.064, 0.359, 1.133, blue);
  });
  install(models, 'lumberOffcuts', (m) => {
    skid(m);
    for (let i = 0; i < 7; i++)
      m.box(
        -0.363 + 0.139 * i,
        0.241 + 0.041 * (i % 2),
        0.065,
        0.147,
        0.136,
        0.76 + 0.17 * Math.sin(i),
        i % 2 ? cedar : sand,
        0.17 * i - 0.62
      );
    m.box(0, 0.356, 0, 0.111, 0.093, 1.084, concrete, 1.225);
  });
  install(models, 'salvageSkid', (m) => {
    skid(m);
    for (let i = -2; i <= 2; i++)
      m.addCylinder(0, 0.255, i * 0.18, 0.086, 0.086, 1.089, 6, { ...(i % 2 ? copper : steel), axis: 'x' });
    m.box(0, 0.28, 0, 0.155, 0.161, 1.012, ink, 0.386);
  });
  install(models, 'tarpedCargo', (m) => {
    bundle(m, 0, 0, 1.047, 1.032, 0.936, enamel);
    m.box(0, 0.434, 0, 1.084, 0.093, 1.052, copper);
    m.plate(0, 0.598, 0.523, 0.284, 0.144, porcelain);
  });
  install(models, 'wrappedBales', (m) => {
    for (const x of [-0.257, 0.257]) bundle(m, x, 0, 0.492, 1.043, 0.859, x < 0 ? sand : porcelain);
  });
  install(models, 'canvasPanniers', (m) => {
    bundle(m, 0, -0.177, 1.011, 0.522, 0.776, blue);
    for (const x of [-0.271, 0.271]) bundle(m, x, 0.318, 0.477, 0.421, 0.516, sand);
  });
  buildMovers(models);
}

function buildMovers(models: ModelMap<CpuMesh>) {
  install(models, 'scavengerDroneFlock', (m) => {
    for (const [x, y, z, yaw] of [
      [-0.456, 1.951, 0.233, 0.367],
      [0.482, 2.284, -0.193, -0.435],
      [0.05, 2.554, 0.42, 0.16],
    ]) {
      const flyer = new Workshop();
      flyer.course(0, -0.056, 0, 0.253, 0.12, 0.367, 0.059, iron);
      flyer.box(0, 0.068, 0, 0.198, 0.064, 0.227, porcelain);
      flyer.plate(0, 0, 0.191, 0.124, 0.068, flame);
      for (const s of [-1, 1]) {
        flyer.box(0.157 * s, 0.014, 0, 0.271, 0.043, 0.052, copper);
        flyer.drum(0.265 * s, 0.018, 0, 0.156, 0.076, enamel, 8, 0.122);
        flyer.drum(0.265 * s, 0.059, 0, 0.107, 0.023, ink);
        flyer.plate(0.265 * s, 0.074, 0, 0.153, 0.033, electric, true);
      }
      m.merge(flyer, x, y, z, 0.104, yaw, 0.243 * yaw);
    }
  });

  retrofit(models, 'frontierHaulTruck', (m) => {
    // Load the recessed tipper with uneven ore and fit a sun visor and grille.
    for (let i = -1; i <= 1; i++) {
      m.drum(i * 0.263, 1.007, -0.41 + 0.167 * Math.sin(i * 4), 0.136, 0.182, i === 0 ? copper : concrete, 5, 0.281);
      m.plate(0, 0.523 + i * 0.064, 1.027, 0.419, 0.039, ink);
    }
    m.box(0, 0.934, 0.992, 0.984, 0.064, 0.221, brass, 0, 0, 0.083);
    m.vent(0, 1.002, 0.533, 0.494, 0.379);
    m.box(0.437, 0.893, 0.097, 0.113, 0.521, 0.104, iron);
    m.box(0, 0.789, 1.049, 0.056, 0.231, 0.069, steel);
    for (const s of [-1, 1]) m.box(0.567 * s, 0.775, 0.658, 0.094, 0.237, 0.115, brass);
  });

  install(models, 'dustDevilVortex', (m) => {
    // Open spirals allow glimpses through the funnel. Both faces catch the light.
    for (let i = 0; i < 52; i++) {
      const point = (j: number, offset: number) => {
        const a = j * 0.431,
          r = 0.148 + 0.013 * j + 0.031 * offset;
        return [
          Math.cos(a) * r + 0.087 * Math.sin(a * 0.37),
          0.052 + j * 0.036 + offset * 0.177,
          Math.sin(a) * r,
        ] as const;
      };
      const a = point(i, 0),
        b = point(i + 1, 0),
        c = point(i + 1, 1),
        d = point(i, 1);
      m.addQuad(a, b, c, d, i % 5 === 1 ? porcelain : sand);
      m.addQuad(d, c, b, a, copper);
      if (i % 7 === 4) {
        const [x, y, z] = point(i, 1.76);
        m.box(x, y, z, 0.112, 0.054, 0.091, iron, i, 0.531, 0.791);
      }
    }
    m.markSpinRange(0, SPIN_PART.RADAR_Y, 0, 0);
  });

  install(models, 'ashMothSwarm', (m) => {
    for (let i = 0; i < 9; i++) {
      const moth = new Workshop();
      moth.box(0, 0, 0, 0.037, 0.031, 0.143, ink);
      for (const s of [-1, 1]) {
        const lift = 0.068 + 0.042 * Math.sin(i * 1.41);
        const wing = i % 2 ? porcelain : sand;
        const tip = [s * 0.189, lift, 0.102] as const,
          edge = [s * 0.127, lift * 0.664, -0.051] as const;
        moth.addQuad([0, 0, 0.062], tip, edge, [0, 0, -0.041], wing, [0, 1, 0]);
        moth.addQuad([0, 0, 0.062], tip, edge, [0, 0, -0.041], steel, [0, -1, 0]);
        moth.addTriangle([0, 0, -0.034], edge, [s * 0.061, lift * 0.47, -0.156], null, null, null, copper, [0, 1, 0]);
        moth.plate(0.124 * s, lift * 0.812, 0.042, 0.038, 0.041, ink, true);
      }
      const a = i * 1.047,
        r = 0.246 + (i % 3) * 0.223;
      m.merge(moth, Math.cos(a) * r, 0.849 + i * 0.136, Math.sin(a) * r, 0.143, a + Math.PI * 0.5, Math.sin(i) * 0.266);
    }
    m.markSpinRange(0, SPIN_PART.RADAR_Y, 0, 0);
  });
}
