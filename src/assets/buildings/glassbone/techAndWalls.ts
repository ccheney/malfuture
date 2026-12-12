/** The orbital array and signal towers from 06–07, with the arch profiles from 08. */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { BuildingBuilderContext } from '../primitives.js';
import type { GlassbonePalette } from './palette.js';
import {
  aerial,
  dais,
  diagonal,
  halo,
  jewel,
  mirror,
  paint,
  quarter,
  radial,
  rib,
  ring,
  structure,
  sides,
} from './architecture.js';

export function buildGlassboneTechAndWalls(ctx: BuildingBuilderContext, p: GlassbonePalette) {
  function radar() {
    const { body, part, finish } = structure(ctx, p, 'radar', 3, 2);
    dais(body, p, 1.82, 0.69);
    const buttress = new MeshBuilder();
    rib(
      buttress,
      [
        [0.2, 1.61, 0.62, 0.79],
        [0.68, 1.23, 0.58, 0.83],
        [1.24, 0.83, 0.51, 0.58],
        [2.12, 0.54, 0.37, 0.37],
      ],
      p.steel,
      p.slate,
      p.flow
    );
    radial(body, buttress, 4, diagonal);
    for (const s of sides) {
      rib(
        body,
        [
          [0.2, -0.28, 0.65, 0.72, s * 2.22],
          [0.91, -0.28, 0.27, 0.33, s * 2.22],
        ],
        p.steel,
        p.slate,
        p.team
      );
      aerial(body, p, s * 2.22, 0.91, -0.28, 1.15);
      body.addBox(s * 2.22, 1.51, -0.28, 0.39, 0.22, 0.078, p.white);
    }
    body.addPrism(0, 1.39, 0, 6, 0.58, 1.04, 1.46, p.carbon);
    const window = new MeshBuilder();
    rib(
      window,
      [
        [0.697, 0.881, 0.52, 0.12],
        [1.07, 0.797, 0.48, 0.13],
        [1.58, 0.647, 0.218, 0.166],
      ],
      p.slate,
      p.ink,
      p.team
    );
    for (let i = 0; i < 3; i++)
      window.addBox(0, 0.89 + i * 0.105, 0.91 - i * 0.025, 0.34 - i * 0.029, 0.054, 0.049, p.cyan);
    radial(body, window, 2);
    const spindle = part('azimuthBase', 0, 2.06);
    spindle.addPrism(0, 0.27, 0, 8, 0.52, 0.68, 0.65, p.slate);
    spindle.addPrism(0, 1.24, 0, 4, 0.35, 0.81, 1.36, p.carbon);
    const panel = new MeshBuilder();
    rib(
      panel,
      [
        [0.78, 0.557, 0.42, 0.16],
        [1.57, 0.349, 0.24, 0.13],
        [1.83, 0.265, 0.18, 0.08],
      ],
      p.steel,
      p.ink,
      p.flow
    );
    for (let i = 0; i < 4; i++) panel.addBox(0, 0.86 + 0.121 * i, 0.627 - 0.035 * i, 0.244, 0.038, 0.032, p.ice);
    radial(spindle, panel, 2);
    spindle.addBox(0, 0.255, -0.67, 0.491, 0.619, 0.342, p.ink);
    for (const s of sides)
      spindle.addPrism(0, 0.255 + s * 0.142, -0.867, 8, 0.124, 0.124, 0.121, { ...p.flow, axis: 'z' });
    spindle.addBox(0, 0.29, 0.71, 0.39, 0.28, 0.57, p.steel);
    for (const s of sides) {
      spindle.addBox(s * 0.58, 1.21, 0, 0.61, 0.22, 0.23, p.steel);
      spindle.addPrism(s * 0.9, 1.21, 0, 10, s < 0 ? 0.23 : 0.51, s < 0 ? 0.51 : 0.23, 0.29, { ...p.white, axis: 'x' });
      spindle.addPrism(s * 1.29, 1.21, 0, 6, 0.046, 0.046, 0.66, { ...p.slate, axis: 'x' });
      spindle.addBox(s * 1.61, 1.21, 0, 0.076, 0.09, 0.091, p.beacon);
      aerial(spindle, p, s * 0.129, 1.87, 0, s > 0 ? 1.48 : 1.12);
    }
    const dish = part('dish', 0, 0.29, 0.91, 'azimuthBase');
    const saucer = new MeshBuilder();
    saucer.addPrism(0, 0, 0, 12, 0.73, 0.23, 0.29, { ...p.steel, axis: 'z' });
    saucer.addPrism(0, 0, 0.154, 12, 0.651, 0.684, 0.041, { ...p.white, axis: 'z' });
    saucer.addPrism(0, 0, 0.178, 12, 0.48, 0.52, 0.067, { ...p.blue, axis: 'z' });
    saucer.addPrism(0, 0, 0.24, 8, 0.117, 0.294, 0.12, { ...p.cyan, axis: 'z' });
    saucer.addPrism(0, 0, 0.49, 6, 0.04, 0.061, 0.51, { ...p.steel, axis: 'z' });
    saucer.addBox(0, 0, 0.78, 0.128, 0.13, 0.13, p.beacon);
    dish.merge(saucer, 0, 0, 0, -0.52);
    const core = part('uplinkCore', 0, 3.92);
    ring(core, 0.44, 0, 0.089, p.cyan, 12, 0.064, true);
    return finish();
  }

  function tech() {
    const { body, part, finish } = structure(ctx, p, 'tech', 4, 3);
    dais(body, p, 2.49, 0.77);
    dais(body, p, 1.59, 1.24, 0.77);
    const lens = new MeshBuilder();
    rib(
      lens,
      [
        [0.2, 2.59, 1.08, 1.1],
        [0.96, 2.27, 0.94, 0.97],
        [1.26, 1.79, 0.73, 0.72],
      ],
      p.white,
      p.slate,
      p.team
    );
    rib(
      lens,
      [
        [1.21, 1.95, 0.59, 0.76],
        [1.72, 2.23, 0.41, 0.51],
        [2.49, 2.19, 0.38, 0.51],
        [3.29, 1.91, 0.31, 0.46],
        [3.97, 1.36, 0.25, 0.22],
      ],
      p.white,
      p.steel,
      p.white,
      p.flow
    );
    lens.addPipe(
      [
        [0, 1.23, 1.18],
        [0, 1.76, 1.94],
        [0, 2.48, 1.91],
        [0, 3.21, 1.61],
        [0, 3.76, 1.28],
      ],
      0.073,
      5,
      p.cyan
    );
    radial(body, lens, 4, diagonal * 0.762);
    for (const s of sides) {
      body.addPrism(3.07 * s, 0.76, 0, 6, 0.64, 0.79, 1.12, p.steel);
      body.addPrism(3.07 * s, 1.34, 0, 6, 0.49, 0.57, 0.097, p.carbon);
      body.addPrism(3.07 * s, 1.4, 0, 6, 0.4, 0.43, 0.052, p.cyan);
      for (let i = 0; i < 4; i++) paint(body, s * 3.07, 1.439, (i - 1.5) * 0.112, 0.539, 0.047, p.blue);
      for (const t of sides) {
        rib(
          body,
          [
            [0.21, 0.663 * t, 0.32, 0.41, 3.07 * s],
            [1.11, 0.529 * t, 0.28, 0.254, 3.07 * s],
          ],
          p.white,
          p.slate,
          p.team
        );
      }
      for (const t of sides)
        body.addPipe(
          [
            [3 * s, 0.84, t * 0.44],
            [2.45 * s, 0.75, t * 0.61],
            [1.94 * s, 0.91, t * 0.77],
          ],
          0.11,
          6,
          p.slate
        );
      for (let i = 0; i < 3; i++)
        body.addPipe(
          [
            [s * (0.27 + 0.19 * i), 0.23, 2.43],
            [s * (0.27 + 0.19 * i), 0.61, 2.34],
            [s * (0.27 + 0.19 * i), 0.82, 1.62],
          ],
          0.069,
          5,
          p.steel
        );
    }
    const outer = part('ring', 0, 2.44);
    halo(outer, p, 2.64, 0, p.pearl);
    ring(outer, 2.48, 0.061, 0.075, p.cyan, 24, 0.05, true);
    halo(part('innerRing', 0, 3.57), p, 1.01);
    const core = part('researchCore', 0, 2.12);
    core.addPrism(0, 0, 0, 6, 0.26, 0.28, 1.42, p.flow);
    for (const s of sides) {
      ring(core, 0.78, s * 0.67, 0.05, p.ice, 6, 0.063);
      ring(core, 0.78, s * 0.42, 0.042, p.cyan, 6, 0.046);
    }
    for (let i = 0; i < 6; i++) {
      const a = ((i + 0.5) * Math.PI) / 3;
      core.addBox(Math.cos(a) * 0.75, 0, Math.sin(a) * 0.75, 0.048, 1.35, 0.048, p.cyan);
    }
    return finish();
  }

  function relay() {
    const { body, part, finish } = structure(ctx, p, 'relay_pylon', 1, 1);
    dais(body, p, 0.81, 0.46);
    const tooth = new MeshBuilder();
    rib(
      tooth,
      [
        [0.2, 0.67, 0.35, 0.4],
        [0.69, 0.46, 0.27, 0.34],
        [1.28, 0.48, 0.16, 0.19],
      ],
      p.white,
      p.slate
    );
    rib(
      tooth,
      [
        [0.42, 0.35, 0.52, 0.44],
        [1.23, 0.33, 0.39, 0.4],
        [2.21, 0.18, 0.16, 0.21],
        [2.42, 0.16, 0.061, 0.081],
      ],
      p.carbon,
      p.slate,
      p.flow
    );
    radial(body, tooth, 4, diagonal);
    const core = part('tetherCore', 0, 1.54);
    core.addPrism(0, 0, 0, 6, 0.21, 0.35, 1.26, p.cyan);
    jewel(part('emitterTip', 0, 2.58), p, 0, 0, 0, 0.24, 0.89);
    const rings = part('ring', 0, 2.44);
    halo(rings, p, 0.57);
    ring(rings, 0.41, 0.24, 0.043, p.cyan, 12, 0.022, true);
    return finish();
  }

  function wonder() {
    const { body, part, finish } = structure(ctx, p, 'wonder', 5, 5);
    dais(body, p, 4.24, 0.99);
    const approach = new MeshBuilder();
    for (const s of sides) {
      rib(
        approach,
        [
          [0.2, 4.13, 0.25, 1.44, s * 0.69],
          [0.99, 3.16, 0.25, 1.59, s * 0.69],
          [1.12, 2.58, 0.25, 1.29, s * 0.69],
        ],
        p.white,
        p.steel
      );
    }
    for (let i = 0; i < 8; i++)
      approach.addBox(0, 0.248 + i * 0.089, 4.66 - i * 0.117, 1.19, 0.11, 0.17, i % 2 ? p.steel : p.slate);
    paint(approach, 0, 1.014, 2.76, 1.18, 1.83, p.white);
    rib(
      approach,
      [
        [0.98, 2.29, 1.04, 0.23],
        [1.92, 2.02, 0.73, 0.34],
        [2.23, 1.91, 0.14, 0.22],
      ],
      p.ice,
      p.gold,
      p.cyan
    );
    radial(body, approach);
    const foot = new MeshBuilder();
    rib(
      foot,
      [
        [0.2, 4.27, 0.79, 1.18],
        [1.12, 3.93, 0.65, 0.96],
        [2.22, 3.76, 0.41, 0.57],
        [3.89, 3.21, 0.14, 0.13],
      ],
      p.steel,
      p.slate,
      p.team
    );
    foot.addPipe(
      [
        [0, 0.42, 4.79],
        [0, 1.13, 4.41],
        [0, 1.67, 4.26],
      ],
      0.101,
      4,
      p.flow
    );
    radial(body, foot, 4, diagonal);
    const foundation = part('onlyTier1');
    dais(foundation, p, 2.49, 1.86, 0.99);
    halo(part('driveRotor1', 0, 2.06), p, 1.78);
    jewel(part('driveFloat1', 0, 2.66), p, 0, 0, 0, 0.76, 1.61);

    // The four dark lancets leave uninterrupted cyan channels from portal to needle.
    const tower = part('tier2');
    tower.addPrism(0, 2.99, 0, 4, 1.14, 2.23, 4, { ...p.flow, angleOffset: 0 });
    const blade = new MeshBuilder();
    for (const s of sides) {
      blade.addPipe(
        [
          [0.992 * s, 1.29, 2.36],
          [0.959 * s, 2.04, 2.49],
          [0.622 * s, 4.99, 1.57],
        ],
        0.055,
        5,
        p.cyan
      );
      blade.addPipe(
        [
          [0.88 * s, 3.2, 2.12],
          [0, 3.81, 1.972],
        ],
        0.027,
        4,
        p.ink
      );
      blade.addPipe(
        [
          [0.84 * s, 3.56, 2.02],
          [0, 4.17, 1.856],
        ],
        0.021,
        4,
        p.steel
      );
    }
    rib(
      blade,
      [
        [0.99, 1.62, 2.1, 1.43],
        [2.02, 1.59, 1.99, 1.78],
        [4.99, 1.03, 1.29, 1.08],
      ],
      p.slate,
      p.carbon
    );
    rib(
      blade,
      [
        [0.98, 2.39, 0.88, 0.63],
        [2.14, 2.53, 0.64, 0.52],
        [3.78, 2.1, 0.17, 0.22],
      ],
      p.white,
      p.slate,
      p.team
    );
    blade.addPipe(
      [
        [-0.85, 2.28, 2.47],
        [0, 2.99, 2.21],
        [0.85, 2.28, 2.47],
      ],
      0.054,
      4,
      p.gold
    );
    radial(tower, blade, 4, diagonal);
    const stage = part('onlyTier2');
    dais(stage, p, 1.62, 5.24, 4.99);
    halo(part('driveRotor2', 0, 5.52), p, 1.78);
    const tip = part('tier3');
    tip.addPrism(0, 6.84, 0, 4, 0.29, 1.14, 3.7, { ...p.cyan, angleOffset: 0 });
    const upper = new MeshBuilder();
    for (const s of sides)
      upper.addPipe(
        [
          [s * 0.622, 4.99, 1.57],
          [s * 0.307, 7.82, 0.909],
          [s * 0.082, 8.91, 0.369],
        ],
        0.053,
        5,
        p.cyan
      );
    rib(
      upper,
      [
        [4.99, 1.03, 1.29, 1.08],
        [7.82, 0.57, 0.67, 0.67],
        [8.94, 0.27, 0.16, 0.21],
      ],
      p.slate,
      p.carbon
    );
    upper.addPipe(
      [
        [-0.54, 5.37, 1.51],
        [0, 5.89, 1.38],
        [0.54, 5.37, 1.51],
      ],
      0.044,
      4,
      p.cyan
    );
    upper.addPipe(
      [
        [-0.34, 7.16, 1.09],
        [0, 7.43, 1.03],
        [0.34, 7.16, 1.09],
      ],
      0.034,
      4,
      p.blue
    );
    radial(tip, upper, 4, diagonal);
    for (const s of sides) aerial(tip, p, s * 0.14, 8.46, 0, s > 0 ? 2.11 : 1.62);
    const crown = part('crownRing', 0, 8.28, 0, null, 3);
    halo(crown, p, 1.82, 0, p.amber);
    halo(crown, p, 1.41, -0.71, p.amber);
    halo(crown, p, 1.18, 0.54);
    const core = part('apexCore', 0, 8.72, 0, null, 3);
    jewel(core, p, 0, 0, 0, 0.24, 1.32);
    return finish();
  }

  function barrier(type: 'wall' | 'wallgate' | 'wallturret') {
    const { body, part, finish } = structure(ctx, p, type, 1, 1, true);
    const low = part('onlyTier1'),
      mid = part('tier2'),
      high = part('tier3');
    for (const [i, name] of ['connS', 'connE', 'connN', 'connW'].entries()) {
      const conn = new MeshBuilder();
      if (type === 'wallgate' && i % 2 === 0) {
        for (const s of sides) conn.addBox(s * 0.58, 0.226, 0.72, 0.097, 0.075, 0.62, p.violet);
      } else {
        rib(
          conn,
          [
            [0.2, 0.708, 0.52, 0.64],
            [0.77, 0.726, 0.32, 0.61],
            [1.04, 0.79, 0.28, 0.48],
          ],
          p.bone,
          p.sand,
          p.violet
        );
        conn.addBox(0, 1.06, 0.785, 0.361, 0.091, 0.49, p.shadow);
        conn.addBox(0, 1.125, 0.785, 0.065, 0.052, 0.49, p.violet);
        for (const s of sides) conn.addBox(s * 0.173, 0.774, 0.783, 0.05, 0.49, 0.101, p.bone);
      }
      part(name).merge(conn, 0, 0, 0, 0, i * quarter);
    }
    if (type === 'wall') {
      body.addBox(0, 0.68, 0, 1.72, 0.91, 0.51, p.bone);
      low.addBox(0, 1.14, 0, 1.76, 0.092, 0.59, p.sand);
      mid.addBox(0, 1.41, 0, 1.75, 0.59, 0.51, p.bone);
      mid.addBox(0, 1.71, 0, 1.85, 0.13, 0.62, p.shadow);
      high.addBox(0, 1.95, 0, 1.73, 0.46, 0.55, p.bone);
      high.addBox(0, 2.17, 0, 1.8, 0.13, 0.64, p.sand);
      const face = new MeshBuilder();
      for (let i = 0; i < 4; i++) {
        const x = i * 0.54 - 0.81;
        rib(
          face,
          [
            [0.2, 0.41, 0.15, 0.38, x],
            [0.62, 0.31, 0.116, 0.18, x],
            [1.21, 0.34, 0.12, 0.22, x],
          ],
          p.bone,
          p.sand
        );
        const edge = new MeshBuilder();
        rib(
          edge,
          [
            [1.19, 0.34, 0.127, 0.21, x],
            [1.63, 0.43, 0.135, 0.26, x],
            [2.01, 0.47, 0.052, 0.071, x],
          ],
          p.bone,
          p.sand
        );
        radial(mid, edge, 2);
        if (i === 0 || i === 3) {
          high.addBox(x, 2.2, 0, 0.19, 0.16, 0.68, p.shadow);
          for (const s of sides) jewel(high, p, x, 2.48, s * 0.25, 0.09, 0.48, true);
        } else {
          high.addPrism(x, 2.34, 0, 4, 0, 0.14, 0.45, p.shadow);
        }
      }
      for (const x of [-0.54, 0, 0.54]) {
        const lancet = new MeshBuilder();
        rib(
          lancet,
          [
            [0.38, 0.27, 0.278, 0.051, x],
            [1.22, 0.27, 0.278, 0.051, x],
            [1.59, 0.27, 0.034, 0.051, x],
          ],
          p.violet,
          p.shadow,
          p.pearl
        );
        radial(mid, lancet, 2);
        const pane = new MeshBuilder();
        rib(
          pane,
          [
            [0.37, 0.339, 0.231, 0.068, x],
            [1.56, 0.339, 0.225, 0.068, x],
            [1.98, 0.339, 0.028, 0.068, x],
          ],
          p.pearl,
          p.shadow,
          p.cyan
        );
        radial(high, pane, 2);
      }
      radial(body, face, 2);
      low.addBox(0, 1.21, 0, 1.43, 0.045, 0.08, p.team);
      high.addBox(0, 2.24, 0, 1.37, 0.048, 0.09, p.team);
    } else if (type === 'wallgate') {
      const column = new MeshBuilder();
      rib(
        column,
        [
          [0.2, 0, 0.42, 0.91, 0.74],
          [0.75, 0, 0.32, 0.68, 0.71],
          [1.52, 0, 0.23, 0.56, 0.69],
          [1.95, 0, 0.25, 0.54, 0.47],
          [2.17, 0, 0.13, 0.53, 0],
        ],
        p.bone,
        p.sand,
        p.violet,
        p.violet
      );
      rib(
        column,
        [
          [0.2, 0, 0.19, 0.96, 0.85],
          [1.1, 0, 0.16, 0.77, 0.76],
          [1.68, 0, 0.19, 0.71, 0.82],
          [2.35, 0, 0.087, 0.24, 0.71],
        ],
        p.bone,
        p.sand
      );
      mirror(body, column);
      for (const s of sides) {
        // The outer cells stay recessed in the jambs, behind the sliding lattice.
        // At full travel each leaf nests inside its pylon, clear of the adjacent tile.
        const door = part(s < 0 ? 'gateDoorL' : 'gateDoorR', s * 0.156, 0.23);
        for (const t of sides) door.addBox(t * 0.081, 0.77, 0, 0.036, 1.55, 0.049, p.pearl);
        body.addBox(s * 0.477, 1, -0.154, 0.059, 1.57, 0.064, p.sand);
        for (let i = 0; i < 7; i++) {
          const y = 0.073 + i * 0.23;
          const color = i % 2 ? p.pearl : p.violet;
          door.addBox(0, y, 0, 0.312, 0.041, 0.077, color);
          body.addBox(s * 0.45, 0.23 + y, -0.098, 0.273, 0.041, 0.051, color);
        }
        mid.addPrism(s * 0.74, 2.31, 0, 5, 0.015, 0.14, 0.67, p.bone);
      }
      jewel(low, p, 0, 2.09, 0, 0.16, 0.38, true);
      jewel(mid, p, 0, 2.19, 0, 0.23, 0.54, true);
      high.addPrism(0, 2.48, 0, 6, 0.127, 0.24, 0.19, p.shadow);
      jewel(high, p, 0, 2.76, 0, 0.119, 0.44, true);
      body.addBox(0, 2.023, 0, 0.43, 0.084, 0.58, p.team);
    } else {
      body.addPrism(0, 1.03, 0, 8, 0.38, 0.59, 1.66, p.bone);
      const cup = new MeshBuilder();
      rib(
        cup,
        [
          [0.2, 0.51, 0.21, 0.37],
          [0.96, 0.34, 0.17, 0.24],
          [1.59, 0.39, 0.17, 0.25],
          [1.99, 0.49, 0.15, 0.21],
          [2.44, 0.42, 0.04, 0.058],
        ],
        p.bone,
        p.sand,
        p.violet
      );
      radial(body, cup, 6);
      for (const s of sides) {
        body.addBox(s * 0.63, 0.71, 0, 0.57, 1, 0.51, p.bone);
        low.addBox(s * 0.69, 1.24, 0, 0.53, 0.13, 0.63, p.sand);
        mid.addBox(s * 0.69, 1.39, 0, 0.52, 0.35, 0.62, p.shadow);
        high.addPrism(s * 0.77, 1.79, 0, 4, 0, 0.19, 0.58, p.sand);
      }
      const turret = part('turret', 0, 1.83);
      turret.addPrism(0, 0.12, 0, 8, 0.39, 0.48, 0.14, p.shadow);
      turret.addPrism(0, 0.23, 0, 8, 0.29, 0.34, 0.096, p.team);
      jewel(turret, p, 0, 0.62, 0, 0.24, 0.79, true);
      turret.addPrism(0, 1, 0, 4, 0, 0.24, 0.45, p.shadow);
      const lens = part('barrel', 0, 0.58, 0.17, 'turret');
      lens.addPrism(0, 0, 0.116, 5, 0, 0.108, 0.371, { ...p.ice, axis: 'z' });
    }
    return finish();
  }

  return {
    radar: radar(),
    tech: tech(),
    relay_pylon: relay(),
    wonder: wonder(),
    wall: barrier('wall'),
    wallgate: barrier('wallgate'),
    wallturret: barrier('wallturret'),
  };
}
