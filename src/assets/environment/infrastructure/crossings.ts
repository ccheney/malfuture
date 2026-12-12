import { SP_MAT as p, addSpLantern } from '../../solarpunk/botanyAndTerrain.js';
import { TRANSIT_CROSSINGS_SIGNAGE_MOUNTS as transitSigns } from '../../solarpunk/transitAndCrossings.js';
import { SIGNAGE_WAYFINDING_SIGNAGE_MOUNTS as civicSigns } from '../../solarpunk/signageAndWayfinding.js';
import { Workshop } from '../workshop.js';
import { type Designs, arch, display, ring, sides } from './fixtures.js';

export function blooms(m: Workshop, x: number, y: number, z: number, r: number) {
  m.drum(x, y, z, r * 0.65, r * 0.873, p.leafMid, 6, r);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI * 0.5 + 0.476;
    const dx = r * 0.617 * Math.cos(a),
      dz = r * 0.617 * Math.sin(a);
    m.addPrism(x + dx, y + r * 0.417, z + dz, 5, r * 0.213, r * 0.451, r * 0.713, {
      ...(i % 2 ? p.leafSun : p.leafDeep),
      topOffsetX: dx * 0.42,
      topOffsetZ: dz * 0.42,
    });
    if (i !== 1)
      m.drum(
        x + dx,
        y + r * 0.873,
        z + dz,
        r * 0.214,
        r * 0.212,
        i % 2 ? p.blossomLavender : p.blossomCoral,
        5,
        r * 0.104
      );
  }
}

function timberBridge(m: Workshop, stone = false) {
  const walk = (x: number) => 0.318 - 0.191 * x * x;
  for (let i = -5; i <= 5; i++) {
    const x = i * 0.218;
    m.box(
      x,
      walk(x),
      0,
      0.215,
      0.081,
      1.228,
      stone ? (i % 2 ? p.travertine : p.travertineWarm) : i % 2 ? p.cedar : p.timberLight,
      0,
      -Math.atan(0.382 * x)
    );
  }
  for (const s of sides) {
    const z = s * 0.544;
    for (let i = -2; i <= 2; i++) {
      const x = i * 0.527,
        y = walk(x);
      m.box(x, y + 0.202, z, 0.081, 0.497, 0.081, stone ? p.verdigris : p.cedarDark);
      m.drum(x, y + 0.471, z, 0.046, 0.073, p.brass, 6, 0.075);
      if (i !== 2) {
        const next = x + 0.527,
          h = walk(next);
        m.beam([x, y + 0.422, z], [next, h + 0.422, z], 0.069, stone ? p.brass : p.cedar);
        m.beam([x, y - 0.062, z], [next, h - 0.062, z], 0.09, stone ? p.sandstone : p.cedarDark);
        if (stone) m.box(x + 0.26, (y + h) * 0.5 + 0.235, z, 0.19, 0.19, 0.034, p.solarGlass, 0, 0.785);
      }
    }
  }
}

function mosaic(m: Workshop, ceramic = false) {
  const tiles = ceramic
    ? [p.solarGlassDeep, p.waterFoam, p.brass, p.verdigris]
    : [p.blossomCoral, p.ivory, p.solarGlass, p.blossomGold];
  for (const s of sides) {
    const x = 1.261 * s;
    m.course(x, 0, 0, 0.517, 0.284, 0.556, 0.082, p.travertineWarm);
    m.course(x, 0.284, 0, 0.378, 1.461, 0.393, 0.07, ceramic ? p.verdigrisDark : p.travertine);
    for (let j = 0; j < 5; j++) {
      m.box(x, 0.476 + j * 0.247, 0, 0.157, 0.157, 0.416, tiles[j % 4], 0, ceramic ? 0 : 0.785);
    }
    m.box(x, 1.718, 0, 0.416, 0.126, 0.452, p.brass);
    m.beam([x, 1.407, 0], [s * 0.97, 2.195, 0], 0.051, p.verdigris);
    addSpLantern(m, s * 1.014, 1.899, 0, 0.101);
  }
  arch(m, 0, 1.692, 0, 1.426, 1.263, 0.282, 0.277, [p.sandstone], 14);
  for (const s of sides) arch(m, 0, 1.692, s * 0.147, 1.386, 1.22, 0.181, 0.041, tiles, 20);
  m.box(0, 2.659, 0, 1.817, 0.519, 0.241, p.verdigrisDark);
  for (const sign of civicSigns.spCivicMosaicArch) display(m, sign, p.amberGlowSoft, p.brass, p.verdigrisDark);
}

export const crossings: Designs = {
  spStoneArchBridgePylon(m) {
    m.course(0, 0, 0, 1.924, 0.251, 0.617, 0.106, p.travertineWarm);
    m.drum(0, 0.791, 0, 0.292, 1.099, p.travertine, 8, 0.341);
    for (const s of sides) {
      m.box(0.659 * s, 0.939, 0, 0.588, 0.128, 0.316, p.terracotta);
      arch(m, 0.616 * s, 0.413, 0, 0.334, 0.485, 0.089, 0.241, [p.travertine, p.sandstone], 6);
      m.box(0.908 * s, 0.554, 0, 0.085, 0.634, 0.195, p.verdigris);
      m.box(0.239 * s, 0.827, 0.19, 0.059, 0.874, 0.045, p.brass);
    }
    m.box(0, 0.873, 0, 0.193, 0.193, 0.607, p.solarGlass, 0, 0.785);
    m.course(0, 1.289, 0, 0.719, 0.157, 0.706, 0.107, p.sandstone);
    m.drum(0, 1.519, 0, 0.153, 0.147, p.brass, 7, 0.248);
    addSpLantern(m, 0, 1.839, 0, 0.222, false);
    m.drum(0, 2.134, 0, 0.024, 0.192, p.verdigris, 6, 0.267);
  },
  spVinePergolaArch(m) {
    for (const s of sides) {
      const x = 1.364 * s;
      m.course(x, 0, 0, 0.534, 0.422, 0.842, 0.102, p.terracotta);
      for (const t of sides) {
        m.box(x, 1.147, t * 0.246, 0.117, 1.648, 0.121, p.cedarDark);
        m.beam([x, 1.378, t * 0.246], [0.959 * s, 2.327, t * 0.246], 0.093, p.brass);
      }
      arch(m, 0, 1.933, s * 0.277, 1.423, 0.815, 0.131, 0.152, [p.timberLight, p.cedar], 12);
      blooms(m, x, 0.436, 0, 0.234);
    }
    for (let i = -3; i <= 3; i++) {
      const x = i * 0.399,
        y = 2.75 - 0.239 * x * x,
        z = i % 2 ? 0.096 : -0.114;
      m.box(x, y, 0, 0.093, 0.128, 0.853, p.verdigris);
      blooms(m, x, y + 0.09, z, 0.21);
      if (Math.abs(i) > 1)
        for (let j = 0; j < 4; j++)
          m.drum(
            x + 0.062 * Math.sin(j),
            y - 0.091 - j * 0.126,
            0.317,
            0.096,
            0.17,
            j % 2 ? p.leafMid : p.leafSun,
            5,
            0.055
          );
    }
  },
  spTransitPavilion(m) {
    m.course(0, 0, 0, 3.24, 0.219, 2.08, 0.308, p.travertine);
    m.box(0, 0.967, -0.775, 2.73, 1.483, 0.062, p.solarGlassDeep);
    for (let i = -3; i <= 3; i++)
      m.box(0.357 * i, 1.162, -0.747, 0.203, 0.203, 0.096, i % 2 ? p.blossomGold : p.solarGlassLight, 0, 0.785);
    for (const s of sides) {
      for (const t of sides) m.drum(s * 1.375, 0.982, t * 0.838, 0.041, 1.546, p.verdigris, 6, 0.077);
      m.box(s * 0.727, 0.409, -0.411, 0.193, 0.353, 0.347, p.cedarDark);
      m.beam([s * 0.981, 1.701, 0.608], [s * 0.981, 2.282, 0.608], 0.024, p.brass);
      addSpLantern(m, s * 0.981, 1.613, 0.608, 0.119);
    }
    m.box(0, 0.607, -0.409, 2.18, 0.087, 0.433, p.timberLight);
    m.box(0, 0.838, -0.567, 2.181, 0.399, 0.111, p.cedar);
    // Longitudinal vault with projecting ribs and a narrow glass clerestory.
    const roof = new Workshop();
    arch(roof, 0, 1.742, 0, 0.917, 0.781, 0.075, 3.042, [p.solarGlass, p.solarGlassDeep, p.solarGlassLight], 12);
    for (const z of [-1.466, -0.689, 0, 0.689, 1.466])
      arch(roof, 0, 1.742, z, 0.964, 0.821, 0.171, 0.065, [p.verdigris], 12);
    m.merge(roof, 0, 0, 0, 0, Math.PI * 0.5);
    m.box(0, 2.432, 0.596, 1.99, 0.075, 0.557, p.brass);
    display(m, transitSigns.spTransitPavilion[0], p.amberGlow, p.brass, p.verdigrisDark);
    blooms(m, -1.279, 0.308, 0.114, 0.274);
    m.box(1.276, 0.604, 0.206, 0.33, 0.781, 0.39, p.copper);
    m.plate(1.276, 0.838, 0.406, 0.201, 0.157, p.amberGlowSoft);
  },
  spAqueductSpan(m) {
    for (const s of sides) {
      const x = s * 1.413;
      m.course(x, 0, 0, 0.595, 0.214, 0.84, 0.086, p.travertineWarm);
      m.course(x, 0.214, 0, 0.482, 1.967, 0.649, 0.091, p.travertine);
      m.box(x, 1.481, 0, 0.51, 0.149, 0.719, p.sandstone);
      m.box(x, 0.854, 0, 0.169, 0.607, 0.671, p.verdigris);
      m.box(x, 1.081, 0, 0.144, 0.144, 0.68, p.blossomGold, 0, 0.785);
      m.box(0, 2.508, s * 0.312, 3.36, 0.268, 0.126, p.travertine);
      m.box(0, 2.609, s * 0.312, 3.36, 0.061, 0.152, p.terracotta);
    }
    arch(m, 0, 1.517, 0, 1.371, 0.803, 0.186, 0.591, [p.sandstone, p.travertine], 13);
    m.box(0, 2.306, 0, 3.353, 0.184, 0.738, p.sandstone);
    m.box(0, 2.467, 0, 3.348, 0.163, 0.502, p.waterTurquoise);
    for (let i = -2; i <= 2; i++) m.plate(i * 0.615, 2.553, 0.072 * Math.sin(i), 0.346, 0.061, p.waterFoam, true);
  },
  spAqueductSegment(m) {
    m.course(0, 0, 0, 2.18, 0.413, 0.968, 0.073, p.travertineWarm);
    m.box(0, 0.499, 0, 2.173, 0.18, 0.632, p.waterTurquoise);
    for (const s of sides) {
      m.box(0, 0.555, s * 0.396, 2.18, 0.281, 0.176, p.travertine);
      m.box(0, 0.659, s * 0.396, 2.18, 0.061, 0.205, p.terracotta);
      for (const x of [-0.747, 0.747]) m.box(x, 0.304, s * 0.478, 0.19, 0.564, 0.198, p.sandstone, 0, 0, -s * 0.209);
      m.box(0, 0.704, s * 0.392, 0.163, 0.498, 0.162, p.verdigrisDark);
    }
    m.box(0, 0.943, 0, 0.181, 0.114, 1.097, p.verdigris);
    m.drum(0, 1.13, 0, 0.053, 0.31, p.brass, 6);
    ring(m, 0, 1.258, 0, 0.269, 0.042, 0.064, [p.copper], 8);
    for (const a of [0, 1.571]) m.box(0, 1.262, 0, 0.484, 0.051, 0.036, p.brass, a);
  },
  spGardenGatewayPortal(m) {
    for (const s of sides) {
      const x = s * 1.947;
      m.course(x, 0, 0, 0.976, 0.429, 1.221, 0.119, p.travertineWarm);
      m.course(x, 0.412, 0, 0.765, 2.435, 0.939, 0.138, p.travertine);
      m.course(x, 2.763, 0, 0.941, 0.24, 1.099, 0.157, p.sandstone);
      m.box(x, 1.624, 0, 0.173, 1.491, 0.969, p.verdigris);
      for (const y of [0.941, 1.606, 2.271])
        m.box(x, y, 0, 0.244, 0.244, 0.996, y === 1.606 ? p.blossomGold : p.solarGlass, 0, Math.PI / 4);
      m.beam([x, 2.84, 0.415], [s * 1.442, 2.684, 0.415], 0.061, p.brass);
      addSpLantern(m, 1.469 * s, 2.511, 0.416, 0.147);
      blooms(m, x, 3.14, 0, 0.318);
      arch(m, 0, 2.517, s * 0.329, 1.967, 1.558, 0.071, 0.092, [p.verdigris], 14);
    }
    arch(m, 0, 2.537, 0, 2.084, 1.633, 0.291, 0.498, [p.travertineWarm, p.travertine], 14);
    arch(m, 0, 2.537, 0, 1.802, 1.353, 0.117, 0.35, [p.solarGlass, p.solarGlassLight, p.brass], 18);
    m.addCylinder(0, 3.969, 0, 0.261, 0.261, 0.684, 10, { ...p.brass, axis: 'z' });
    m.addCylinder(0, 3.969, 0, 0.185, 0.185, 0.706, 10, { ...p.amberGlowSoft, axis: 'z' });
    for (const s of sides) m.box(s * 0.971, 3.526, 0.324, 0.098, 0.208, 0.284, p.brassDark);
    display(m, transitSigns.spGardenGatewayPortal[0], p.amberGlow, p.brass, p.verdigrisDark);
  },
  spTimberFootbridge: (m) => timberBridge(m),
  spMosaicFootbridge: (m) => timberBridge(m, true),
  spCivicMosaicArch: (m) => mosaic(m),
  spPorcelainArch: (m) => mosaic(m, true),
  spBotanicalSignpost(m) {
    m.course(0, 0, 0, 0.458, 0.208, 0.463, 0.071, p.travertine);
    m.drum(0, 1.214, 0, 0.071, 2.162, p.cedar, 7, 0.102);
    m.drum(0, 2.392, 0, 0.011, 0.282, p.brass, 6, 0.131);
    m.beam([0, 1.353, 0], [0.596, 1.813, 0], 0.072, p.verdigris);
    m.box(-0.357, 2.138, -0.052, 0.755, 0.23, 0.133, p.copper);
    m.box(-0.717, 2.138, -0.052, 0.19, 0.188, 0.123, p.copper, 0, 0.785);
    m.box(-0.416, 2.122, 0.02, 0.328, 0.055, 0.032, p.canvas);
    m.box(-0.413, 1.949, 0, 0.023, 0.254, 0.023, p.brass);
    addSpLantern(m, -0.411, 1.817, 0, 0.109);
    display(m, civicSigns.spBotanicalSignpost[0], p.amberGlow, p.brass, p.verdigrisDark);
    blooms(m, -0.202, 0.288, 0, 0.173);
  },
  spSundialTotem(m) {
    m.course(0, 0, 0, 1.178, 0.219, 1.178, 0.188, p.travertineWarm);
    m.drum(0, 0.338, 0, 0.398, 0.24, p.verdigris, 8, 0.538);
    m.drum(0, 1.201, 0, 0.284, 1.531, p.travertine, 8, 0.391);
    m.drum(0, 1.981, 0, 0.494, 0.219, p.sandstone, 8, 0.274);
    m.drum(0, 2.122, 0, 0.509, 0.081, p.verdigrisDark, 12);
    ring(m, 0, 2.169, 0, 0.498, 0.059, 0.032, [p.brass, p.ivory], 16);
    for (let i = 0; i < 12; i++) {
      const a = (Math.PI * i) / 6;
      m.box(0.349 * Math.cos(a), 2.174, 0.349 * Math.sin(a), 0.1, 0.017, 0.027, p.brass, -a);
    }
    m.addPrism(0, 2.408, 0, 4, 0, 0.331, 0.489, { ...p.brass, aspectX: 0.103, topOffsetZ: -0.253 });
    display(m, civicSigns.spSundialTotem[0], p.amberGlow, p.brass, p.verdigrisDark);
  },
  spNoticeBoard(m) {
    m.course(0, 0, 0, 1.521, 0.274, 0.668, 0.114, p.travertine);
    for (const s of sides) {
      m.box(s * 0.743, 1.056, 0, 0.125, 1.884, 0.124, p.cedar);
      blooms(m, s * 0.443, 0.326, 0.126, 0.208);
      m.box(0, 1.966, s * 0.233, 1.811, 0.061, 0.544, p.terracotta, 0, 0, s * 0.408);
      for (let j = -2; j <= 2; j++) m.box(j * 0.385, 1.987, s * 0.233, 0.044, 0.056, 0.541, p.copper, 0, 0, s * 0.408);
    }
    m.box(0, 2.073, 0, 1.818, 0.094, 0.125, p.verdigris);
    m.box(0, 1.737, 0.181, 1.424, 0.069, 0.094, p.amberGlowSoft);
    m.box(0, 1.24, 0, 1.378, 0.825, 0.186, p.cedarDark);
    // Pinned paper notices on the reverse, clear of the live news face.
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * 0.238;
      m.box(
        x,
        1.219 + 0.115 * Math.sin(i),
        -0.112,
        0.192,
        0.312,
        0.028,
        i % 2 ? p.canvas : p.blossomGold,
        0,
        0.18 * Math.cos(i)
      );
      m.box(x, 1.341 + 0.115 * Math.sin(i), -0.132, 0.048, 0.047, 0.026, p.terracotta);
    }
    display(m, civicSigns.spNoticeBoard[0], p.amberGlow, p.timberLight, p.verdigrisDark);
  },
  spCanalMarkerPost(m) {
    m.drum(0, 0.131, 0, 0.251, 0.262, p.travertine, 8, 0.339);
    m.drum(0, 0.869, 0, 0.106, 1.28, p.verdigrisDark, 8, 0.172);
    for (let i = 0; i < 6; i++)
      m.box(0, 0.492 + i * 0.155, 0.131, i % 2 ? 0.11 : 0.224, 0.043, 0.072, i === 3 ? p.ivory : p.brass);
    m.drum(0, 1.448, 0, 0.202, 0.168, p.brass, 8, 0.123);
    m.drum(0, 1.667, 0, 0.134, 0.277, p.amberGlowSoft, 8, 0.151);
    m.drum(0, 1.899, 0, 0.035, 0.23, p.copper, 6, 0.218);
    for (const a of [0, 1.571]) m.box(0, 1.839, 0, 0.569, 0.034, 0.049, p.brass, a);
  },
};
