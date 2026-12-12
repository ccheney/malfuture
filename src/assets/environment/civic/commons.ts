import type { MeshVec3 } from '../../../engine/meshBuilder.js';
import type { CpuMesh, ModelMap } from '../../models.js';
import { SP_MAT as sp } from '../../solarpunk/botanyAndTerrain.js';
import { type Paint, Workshop, install, brass, porcelain, leaf, moss, lime } from '../workshop.js';
import { both, cupola, lantern, marquee, polar, shell, shrub } from './details.js';

const glasshouse = [sp.solarGlass, sp.solarGlassDeep, sp.solarGlassLight, sp.solarGlass];

function vine(m: Workshop, x: number, y: number, z: number, h: number) {
  const tail: MeshVec3 = [x + 0.076, y - h, z + 0.027];
  m.beam([x, y, z], tail, 0.028, leaf);
  for (let i = 0; i < 6; i++) {
    const t = i / 6;
    const tip = x + (i % 2 ? -0.065 : 0.069) * (1 - t * 0.6) + 0.078 * t;
    m.drum(tip, y - h * t, z + 0.018 * t, 0.077 - t * 0.029, 0.135, i % 2 ? lime : moss, 5, 0.032);
  }
}

function tree(m: Workshop, x: number, y: number, z: number, r: number, blossom: Paint) {
  m.drum(x, y + r * 0.757, z, r * 0.12, r * 1.543, sp.cedarDark, 5, r * 0.184);
  shrub(m, x, y + r * 0.911, z, r, blossom);
  shrub(m, x + r * 0.449, y + r * 0.757, z + r * 0.354, r * 0.703, blossom);
}

// A barrel vault with independent clerestory glass, framed eaves and
// optional end walls. The open bay also serves as the bamboo market hall.
function vault(
  m: Workshop,
  x: number,
  y: number,
  w: number,
  d: number,
  h: number,
  skin: Paint,
  frame: Paint,
  sealed: boolean
) {
  const arc = (i: number, z: number): MeshVec3 => [
    x + Math.sin((i * Math.PI) / 10) * w * 0.5,
    y + Math.cos((i * Math.PI) / 10) * h,
    z,
  ];
  for (let i = -5; i < 5; i++) {
    const a = arc(i, 0),
      b = arc(i + 1, 0);
    const dy = b[1] - a[1],
      dx = b[0] - a[0];
    const pane = i === -1 || i === 0 ? sp.solarGlass : skin;
    m.box(
      (a[0] + b[0]) * 0.5,
      (a[1] + b[1]) * 0.5,
      0,
      Math.hypot(dx, dy) + 0.022,
      0.061,
      d,
      pane,
      0,
      Math.atan2(dy, dx)
    );
    for (const s of both) {
      const z = s * d * 0.488;
      m.beam(arc(i, z), arc(i + 1, z), 0.081, frame);
      if (sealed) m.addTriangle([x, y, z], arc(i, z), arc(i + 1, z), null, null, null, sp.solarGlassDeep, [0, 0, s]);
    }
    if (i % 2 === 0) m.box(a[0], a[1] + 0.027, 0, 0.053, 0.058, d * 1.022, frame);
  }
}

function rosette(m: Workshop, x: number, y: number, z: number, r: number) {
  m.addCylinder(x, y, z, r, r, 0.079, 12, { ...sp.brass, axis: 'z' });
  m.addCylinder(x, y, z + 0.046, r * 0.905, r * 0.905, 0.035, 12, { ...sp.solarGlassDeep, axis: 'z' });
  for (let j = 0; j < 10; j++) {
    const a = j * Math.PI * 0.2;
    m.box(
      x + Math.cos(a) * r * 0.516,
      y + Math.sin(a) * r * 0.516,
      z + 0.072,
      r * 0.565,
      r * 0.172,
      0.033,
      j % 2 ? sp.coralGlow : sp.amberGlow,
      0,
      a
    );
  }
  m.addCylinder(x, y, z + 0.095, r * 0.23, r * 0.23, 0.053, 8, { ...sp.aquaGlow, axis: 'z' });
}

function supertree(m: Workshop) {
  m.drum(0, 0.069, 0, 1.621, 0.402, sp.travertine, 14, 1.755);
  shell(m, 0, 0, 14, 0.246, 1.244, [
    [0.954, 0.969, sp.cedar],
    [2.143, 0.534, sp.cedarDark],
    [2.738, 0.551, sp.amberGlowSoft],
    [3.467, 0.894, sp.cedarDark],
    [3.978, 1.447, sp.cedar],
    [4.17, 2.103, sp.aquaGlowSoft],
  ]);
  for (let i = 0; i < 14; i++) {
    const a = (i * Math.PI) / 7;
    const rib: MeshVec3[] = [
      polar(0, 0.257, 0, 1.434, a - 0.281),
      polar(0, 1.328, 0, 0.955, a - 0.166),
      polar(0, 2.526, 0, 0.668, a),
      polar(0, 3.627, 0, 1.255, a + 0.227),
      polar(0, 4.169, 0, 2.247, a + 0.264),
    ];
    m.addPipe(rib, 0.089, 5, { ...(i % 2 ? sp.timberLight : sp.brass), cap: false });
    const [x, y, z] = polar(0, 3.891, 0, 1.919, a);
    shrub(m, x, y, z, 0.405, i % 3 ? lime : sp.blossomGold);
    if (i % 2 === 0) vine(m, x * 1.095, y + 0.26, z * 1.095, 0.74 + 0.129 * (i % 4));
    const outer = polar(0, 4.252, 0, 2.386, a);
    for (const side of both) {
      const lower = polar(0, 4.149, 0, 1.978, a + side * 0.206);
      const base: MeshVec3 = polar(0, 4.597, 0, 1.49, a);
      m.addTriangle(base, outer, lower, null, null, null, side > 0 ? sp.solarGlassLight : sp.solarGlass, [0, 1, 0]);
    }
  }
  for (let j = 0; j < 2; j++) {
    const y = 1.545 + j * 0.731;
    m.drum(0, y, 0, 1.074, 0.119, sp.wardHull, 14, 0.917);
    m.drum(0, y + 0.085, 0, 1.042, 0.066, sp.brassDark, 14);
  }
  m.drum(0, 4.21, 0, 2.073, 0.202, sp.verdigrisDark, 14, 1.592);
  cupola(m, 0, 4.275, 0, 2.075, 1.038, 14, brass, glasshouse);
  m.drum(0, 5.428, 0, 0.326, 0.294, sp.amberGlow, 10, 0.525);
  m.box(0, 0.544, 1.197, 0.739, 0.547, 0.212, sp.travertine);
  marquee(m, 0, 0.72, 1.38, 1.18, 0.34, sp.amberGlowSoft);
}

function spiral(m: Workshop) {
  m.drum(0, 0.069, 0, 1.057, 0.363, sp.travertineWarm, 12, 1.144);
  shell(m, 0, 0, 10, 0.249, 0.504, [
    [0.433, 0.382, sp.cedar],
    [2.606, 0.371, sp.solarGlass],
    [2.737, 0.491, sp.brass],
  ]);
  m.drum(0, 2.789, 0, 0.402, 0.178, sp.wardHull, 10, 0.499);
  m.drum(0, 2.937, 0, 0.204, 0.192, sp.aquaGlow, 10, 0.372);
  for (let j = 0; j < 6; j++)
    m.beam(polar(0, 0.233, 0, 0.442, (j * Math.PI) / 3), polar(0, 2.736, 0, 0.442, (j * Math.PI) / 3), 0.084, sp.cedar);
  // A single continuous climbing aqueduct, with water, paving and seedling
  // beds on separate strips to keep the view clear between successive turns.
  for (let j = 0; j < 48; j++) {
    const pt = (k: number, r: number, h: number) => polar(0, 0.295 + k * 0.046 + h, 0, r, (k * Math.PI) / 8);
    const band = (r1: number, y1: number, r2: number, y2: number, color: Paint) => {
      m.addQuad(pt(j, r1, y1), pt(j + 1, r1, y1), pt(j + 1, r2, y2), pt(j, r2, y2), color);
    };
    band(0.37, -0.084, 0.978, -0.084, sp.cedarDark);
    band(0.978, -0.084, 1.047, 0.039, sp.terracotta);
    band(1.047, 0.039, 0.957, 0.072, sp.brass);
    band(0.957, 0.072, 0.727, 0.063, sp.waterTurquoise);
    band(0.727, 0.063, 0.365, 0.061, sp.moss);
    if (j % 2 === 0) {
      const pos = pt(j, 0.637, 0.139);
      m.drum(pos[0], pos[1], pos[2], 0.115, 0.217, j % 4 ? lime : moss, 5, 0.191);
    }
  }
}

function forest(m: Workshop) {
  m.course(0, -0.135, 0, 2.883, 0.374, 2.79, 0.497, sp.travertine);
  m.course(0, 0.225, 0, 1.548, 4.595, 1.553, 0.293, sp.wardHull);
  for (let j = 0; j < 6; j++) {
    const y = 0.249 + 0.736 * j,
      s = j % 2 ? -1 : 1,
      x = s * 0.122;
    m.course(x, y, 0, 2.414, 0.176, 2.304, 0.36, j % 2 ? sp.travertineWarm : sp.ivory);
    m.course(x, y + 0.181, 0, 2.122, 0.577, 1.971, 0.295, sp.solarGlassDeep);
    for (let k = -2; k <= 2; k++)
      m.plate(x + k * 0.311, y + 0.477, 0.991, 0.202, 0.387, k === 1 ? sp.amberGlowSoft : sp.solarGlass);
    for (const side of both) {
      const u = x + side * 0.955,
        z = side * 0.843;
      const treeZ = j === 3 && side === 1 ? -0.869 : z;
      shrub(m, u, y + 0.144, treeZ, 0.446, j % 3 ? lime : sp.blossomCoral);
      shrub(m, u + side * 0.135, y + 0.144, treeZ * 0.376, 0.298);
      if (j > 0) vine(m, u + side * 0.284, y + 0.218, treeZ, 0.597);
    }
  }
  m.course(0, 4.672, 0, 2.278, 0.19, 2.269, 0.309, sp.travertine);
  for (const side of both) tree(m, side * 0.615, 4.84, -0.4 * side, 0.348, side === 1 ? sp.blossomCoral : lime);
  m.cells(-0.447, 4.866, -0.529, 0.806, 0.644, 3);
  m.box(0, 1.431, 1.046, 0.815, 0.366, 0.21, sp.cedar);
  m.box(1.104, 2.945, 0, 0.218, 0.441, 0.875, sp.cedar);
  marquee(m, 0, 1.42, 1.26, 1.12, 0.36, sp.amberGlowSoft);
  marquee(m, 1.26, 2.95, 0, 0.88, 0.34, sp.amberGlowSoft, Math.PI * 0.5);
}

function conservatory(m: Workshop) {
  m.drum(0, 0.062, 0, 2.093, 0.387, sp.travertine, 16, 2.171);
  shell(m, 0, 0, 16, 0.219, 2.102, [
    [0.437, 1.896, sp.wardHull],
    [0.516, 1.853, sp.cedarDark],
    [0.906, 1.689, sp.amberGlowSoft],
    [1.015, 1.766, sp.brass],
  ]);
  cupola(m, 0, 1.011, 0, 1.752, 1.853, 16, brass, glasshouse);
  for (let j = 1; j < 16; j++) {
    const a = (j * Math.PI) / 8;
    const [x, y, z] = polar(0, 0.247, 0, 1.822, a);
    m.beam([x, y, z], polar(0, 1.087, 0, 1.775, a), 0.151, sp.wardTrim);
    shrub(m, x, y, z, 0.326, j % 3 ? lime : sp.blossomCream);
    if (j % 2 === 0) m.beam(polar(0, 1.018, 0, 1.734, a), polar(0, 1.942, 0, 1.568, a), 0.061, sp.brass);
  }
  m.course(0, 0.185, 1.739, 1.011, 0.668, 0.753, 0.107, sp.cedar);
  const entry = new Workshop();
  vault(entry, 0, 0.849, 1.115, 0.743, 0.595, sp.verdigris, brass, true);
  m.merge(entry, 0, 0, 1.739);
  m.box(0, 0.663, 2.092, 0.671, 0.873, 0.108, sp.cedarDark);
  for (const s of both) m.box(s * 0.157, 0.731, 2.153, 0.228, 0.605, 0.022, sp.amberGlowSoft);
}

function gallery(m: Workshop) {
  for (const side of both) {
    const x = side * 1.287;
    m.course(x, -0.121, 0, 1.144, 0.375, 1.384, 0.205, sp.sandstone);
    m.course(x, 0.217, 0, 0.931, 3.182, 1.123, 0.199, sp.wardHull);
    for (let j = 0; j < 3; j++) {
      const y = 0.758 + j * 1.009;
      m.box(x, y, 0, 0.465, 0.737, 1.165, sp.solarGlassDeep);
      for (const s of both) m.box(x + s * 0.128, y, 0, 0.119, 0.612, 1.182, sp.amberGlowSoft);
      m.course(x, y + 0.414, 0, 1.064, 0.122, 1.27, 0.139, sp.wardTrim);
    }
    m.course(x, 3.313, 0, 1.159, 0.144, 1.356, 0.106, sp.travertine);
    shrub(m, x, 3.452, 0.163, 0.448, side > 0 ? sp.blossomGold : lime);
    vine(m, x + 0.11, 3.587, 0.653, 0.917);
  }
  const arch = (j: number, z: number): MeshVec3 => [j * 0.208, 2.053 - 0.04 * j * j, z];
  for (const z of [-0.357, 0.357]) for (let i = -4; i < 4; i++) m.beam(arch(i, z), arch(i + 1, z), 0.157, sp.wardHull);
  m.box(0, 2.145, 0, 1.822, 0.171, 0.987, sp.cedar);
  m.box(0, 2.482, 0, 1.765, 0.561, 0.913, sp.solarGlassLight);
  for (let i = -2; i <= 2; i++) m.box(0.303 * i, 2.496, 0, 0.046, 0.528, 0.979, sp.brass);
  vault(m, 0, 2.768, 1.845, 0.98, 0.381, sp.solarGlass, sp.brass, true);
  for (const x of [-0.666, -0.387, 0.436, 0.714]) vine(m, x, 2.229, 0.49, 0.692 + Math.abs(x) * 0.644);
}

export function commons(models: ModelMap<CpuMesh>) {
  install(models, 'spSupertreeTower', supertree);
  install(models, 'spConservatoryDome', conservatory);
  install(models, 'spAquaponicsSpiral', spiral);
  install(models, 'spVerticalForestTower', forest);
  install(models, 'spSkybridgeGallery', gallery);

  install(models, 'spRammedEarthHab', (m) => {
    m.drum(0, 0.044, 0, 1.397, 0.272, sp.sandstone, 12, 1.44);
    for (let j = -3; j <= 3; j++) {
      const a = Math.PI + j * Math.PI * 0.219;
      const wall = new Workshop();
      wall.box(0, 0.629, 0, 0.693, 0.908, 0.719, sp.rammedEarth);
      for (const y of [0.336, 0.533, 0.964]) wall.box(0, y, 0, 0.693, 0.052, 0.737, sp.rammedEarthDark);
      wall.box(0, 0.737, 0, 0.367, 0.494, 0.788, sp.cedarDark);
      wall.box(0, 0.748, 0, 0.262, 0.382, 0.819, sp.coralGlow);
      wall.box(0, 1.132, 0, 0.804, 0.123, 0.886, sp.terracotta, 0, 0, 0.147);
      for (let i = -2; i <= 2; i++) wall.box(0.146 * i, 1.205, 0, 0.045, 0.053, 0.866, sp.terracottaDark, 0, 0, 0.147);
      if (j % 2) shrub(wall, 0, 1.205, 0, 0.212);
      m.merge(wall, 0.954 * Math.sin(a), 0, 0.954 * Math.cos(a), 0, a);
    }
    m.drum(0.126, 0.312, 0.261, 0.281, 0.279, sp.terracotta, 8, 0.204);
    tree(m, 0.126, 0.424, 0.261, 0.365, sp.blossomCoral);
    for (let j = 0; j < 3; j++) m.plate(0, 0.189, 0.687 + j * 0.217, 0.491, 0.163, sp.travertine, true);
  });

  install(models, 'spArtNouveauHall', (m) => {
    m.course(0, -0.126, 0, 3.658, 0.384, 3.018, 0.422, sp.travertine);
    m.course(0, 0.253, 0, 3.184, 1.265, 2.676, 0.183, sp.wardHull);
    vault(m, 0, 1.482, 3.39, 2.859, 1.527, sp.verdigris, sp.brass, true);
    for (const s of both) {
      const end = new Workshop();
      end.box(0, 1.055, 1.337, 1.954, 1.605, 0.099, sp.cedarDark);
      for (let j = -2; j <= 2; j++)
        end.box(
          j * 0.298,
          1.042,
          1.401,
          0.219,
          1.363,
          0.075,
          Math.abs(j) === 2 ? sp.solarGlassLight : sp.amberGlowSoft
        );
      for (const side of both)
        end.addPipe(
          [
            [side * 1.193, 0.264, 1.377],
            [side * 0.988, 1.552, 1.421],
            [side * 0.536, 2.061, 1.434],
            [0, 2.218, 1.434],
          ],
          0.079,
          6,
          sp.brass
        );
      rosette(end, 0, 1.751, 1.444, 0.413);
      marquee(end, 0, 2.48, 1.54, 1.52, 0.34, sp.amberGlowSoft);
      m.merge(end, 0, 0, 0, 0, s === 1 ? 0 : Math.PI);
      for (let i = -2; i <= 2; i++) {
        m.box(1.607 * s, 0.95, 0.466 * i, 0.115, 0.923, 0.382, sp.solarGlassDeep);
        m.box(1.667 * s, 0.931, 0.466 * i, 0.041, 0.715, 0.251, sp.amberGlowSoft);
        shrub(m, 1.616 * s, 0.235, 0.466 * i, 0.224);
      }
    }
  });

  install(models, 'spSeedLibrary', (m) => {
    m.course(0, -0.118, 0, 2.26, 0.328, 2.034, 0.226, sp.sandstone);
    m.course(0, 0.181, 0, 1.654, 1.012, 1.742, 0.121, sp.wardHull);
    vault(m, 0, 1.164, 1.789, 1.819, 0.842, sp.terracottaDark, sp.timberLight, true);
    m.box(0, 0.665, 0.901, 0.677, 0.941, 0.094, sp.cedar);
    for (const s of both) {
      m.box(s * 0.156, 0.68, 0.958, 0.241, 0.735, 0.047, sp.cedarDark);
      m.box(s * 0.156, 0.853, 0.989, 0.15, 0.242, 0.019, sp.amberGlowSoft);
      m.box(s * 0.948, 0.433, 0, 0.307, 0.478, 1.627, sp.terracotta);
      for (let i = -1; i <= 1; i++) shrub(m, s * 0.918, 0.644, i * 0.546, 0.208, i ? lime : sp.blossomGold);
      m.drum(0.717 * s, 0.684, 0.785, 0.042, 0.997, leaf, 6, 0.168);
    }
    const rose = new Workshop();
    rosette(rose, 0, 1.48, 0.918, 0.311);
    m.merge(rose, 0, 0, 0, 0, Math.PI);
    rosette(m, 0, 1.498, 0.918, 0.367);
  });

  for (const market of [true, false])
    install(models, market ? 'spMarketPavilion' : 'spBambooWorkshop', (m) => {
      m.course(0, -0.155, 0, 2.195, 0.329, 1.997, 0.119, sp.travertineWarm);
      for (const s of both) {
        for (const t of both) {
          const x = 0.963 * s,
            z = 0.825 * t;
          m.drum(x, 0.677, z, 0.061, 1.032, sp.timberLight, 6, 0.084);
          m.beam([x, 0.729, z], [0.58 * s, 1.53, z], 0.062, sp.cedar);
          lantern(m, 0.727 * s, 1.161, z, sp.amberGlowSoft);
        }
        const x = 0.463 * s;
        m.box(x, 0.418, 0.067, 0.737, 0.482, 1.29, sp.cedarDark);
        m.box(x, 0.671, 0.078, 0.789, 0.076, 1.332, sp.timberLight);
        if (market) {
          for (let j = -1; j <= 1; j++)
            for (let i = -1; i <= 1; i++) {
              m.drum(
                x + 0.195 * i,
                0.752,
                0.232 + j * 0.279,
                0.092,
                0.12,
                j === 0 ? sp.blossomCoral : j === 1 ? moss : sp.blossomGold,
                6,
                0.124
              );
            }
          m.drum(x, 0.892, -0.445, 0.154, 0.386, sp.terracotta, 6, 0.195);
          m.drum(x, 1.081, -0.445, 0.083, 0.109, sp.terracottaDark, 6, 0.141);
        } else {
          for (const t of both)
            m.addCylinder(x + t * 0.128, 0.809, 0.105, 0.109, 0.109, 1.027, 7, {
              ...(s > 0 ? sp.copper : sp.bambooGreen),
              axis: 'z',
            });
          m.box(x, 1.081, -0.764, 0.775, 0.415, 0.11, sp.cedar);
          for (let j = -2; j <= 2; j++)
            m.box(x + 0.133 * j, 1.094, -0.694, 0.062, 0.253, 0.071, j % 2 ? brass : porcelain);
        }
      }
      vault(
        m,
        0,
        1.143,
        2.124,
        1.937,
        0.726,
        market ? sp.canvas : sp.solarGlassDeep,
        market ? sp.terracotta : sp.timberLight,
        false
      );
      // The canopy shades a solid barrier of planter troughs and timber
      // outriggers in both the covered bazaar and the bamboo co-operative.
      for (const sign of both) {
        m.course(sign * 1.034, 0.054, -0.071, 0.379, 0.367, 1.423, 0.073, sp.travertineWarm);
        m.box(sign * 1.027, 0.427, -0.065, 0.29, 0.143, 1.344, sp.bambooGreen);
        for (let k = -2; k <= 2; k++)
          m.drum(
            sign * 1.031,
            0.586,
            0.258 * k,
            0.118,
            0.187,
            k % 2 ? leaf : market ? sp.blossomCoral : moss,
            5,
            0.183
          );
        m.box(sign * 0.571, 1.291, 0.981, 0.414, 0.321, 0.042, market ? sp.terracotta : sp.bambooGreen);
        m.plate(sign * 0.563, 1.288, 1.005, 0.117, 0.194, sp.canvas);
      }
      if (!market) m.box(0, 0.538, -0.872, 1.839, 0.754, 0.139, sp.wardHull);
    });
}
