/** The orbital array and signal towers from 06–07, with the arch profiles from 08. */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { BuildingBuilderContext } from '../primitives.js';
import { gem, plate, symmetric } from './forms.js';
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
  tusk,
} from './architecture.js';

export function buildGlassboneTechAndWalls(ctx: BuildingBuilderContext, p: GlassbonePalette) {
  function radar() {
    const { body, part, finish } = structure(ctx, p, 'radar', 3, 2);
    dais(body, p, 1.8, 0.69);
    dais(body, p, 1.05, 1.06, 0.69, p.gold);
    const buttress = new MeshBuilder();
    tusk(
      buttress,
      [
        [0.2, 1.78, 0.72, 0.7],
        [0.95, 1.56, 0.62, 0.52],
        [1.7, 0.94, 0.42, 0.36],
        [2.1, 0.5, 0.28, 0.24],
      ],
      p.white,
      p.steel,
      p.team
    );
    radial(body, buttress, 4, diagonal);
    body.addPrism(0, 1.5, 0, 8, 0.44, 0.74, 1.1, p.steel);
    for (const s of sides) {
      body.addPrism(s * 2.3, 0.46, 0.3, 6, 0.3, 0.42, 0.52, p.white);
      body.addPrism(s * 2.3, 0.75, 0.3, 6, 0.24, 0.26, 0.08, p.gold);
      gem(body, p.cyanGlass, [s * 2.3, 0.74, 0.3], [s * 2.3, 1.72, 0.3], 0.22);
      body.addPipe(
        [
          [s * 2.3, 0.34, 0.3],
          [s * 1.6, 0.34, 0.2],
        ],
        0.1,
        6,
        p.gold
      );
    }
    // One great flower of bone petals turns to face the sky.
    const spindle = part('azimuthBase', 0, 2.06);
    spindle.addPrism(0, 0.06, 0, 8, 0.5, 0.62, 0.3, p.gold);
    spindle.addPrism(0, 0.42, -0.1, 8, 0.36, 0.48, 0.5, p.white);
    const fork = new MeshBuilder();
    tusk(
      fork,
      [
        [0.1, -0.1, 0.24, 0.5, 0.42],
        [0.8, -0.24, 0.22, 0.44, 0.56],
        [1.4, -0.42, 0.16, 0.3, 0.52],
        [1.95, -0.8, 0, 0.06, 0.44],
      ],
      p.team,
      p.team
    );
    mirror(spindle, fork);
    aerial(spindle, p, 0, 0.6, -0.42, 2.5);
    const dish = part('dish', 0, 0.29, 0.91, 'azimuthBase');
    const flower = new MeshBuilder();
    flower.addPrism(0, 0, -0.06, 12, 0.72, 0.3, 0.3, { ...p.team, axis: 'z', capTop: false });
    const rim = (i: number, r: number, z: number): [number, number, number] => {
      const a = (i * Math.PI) / 6;
      return [r * Math.cos(a), r * Math.sin(a), z];
    };
    for (let i = 0; i < 12; i++) {
      flower.addTriangle(
        rim(i, 0.3, -0.04),
        rim(i + 1, 0.3, -0.04),
        [0, 0, -0.08],
        null,
        null,
        null,
        p.cyan,
        [0, 0, 1]
      );
      flower.addQuad(
        rim(i, 0.3, -0.04),
        rim(i + 1, 0.3, -0.04),
        rim(i + 1, 0.74, 0.1),
        rim(i, 0.74, 0.1),
        i % 2 ? p.cyanGlass.mid : p.cyanGlass.deep,
        [0, 0, 1]
      );
    }
    const petal = new MeshBuilder();
    tusk(
      petal,
      [
        [0.56, 0.0, 0.46, 0.14],
        [0.94, 0.14, 0.8, 0.14],
        [1.28, 0.36, 0.66, 0.11],
        [1.56, 0.66, 0, 0.03],
      ],
      p.white,
      p.steel,
      p.team,
      2,
      0.4
    );
    for (let i = 0; i < 8; i++) flower.merge(petal, 0, 0, 0, 0, 0, (i * Math.PI) / 4);
    gem(flower, p.cyanGlass, [0, 0, 0], [0, 0, 1.02], 0.14, { base: 0.9 });
    flower.addPrism(0, 0, 0.12, 6, 0.17, 0.2, 0.12, { ...p.gold, axis: 'z' });
    flower.addBox(0, 0, 1.0, 0.12, 0.12, 0.12, p.beacon);
    dish.merge(flower, 0, 0.62, -0.42, -0.72);
    const core = part('uplinkCore', 0, 3.92);
    ring(core, 0.44, 0, 0.12, p.cyan, 12, 0.08, true);
    return finish();
  }

  function tech() {
    const { body, part, finish } = structure(ctx, p, 'tech', 4, 3);
    dais(body, p, 2.49, 0.77);
    dais(body, p, 1.59, 1.24, 0.77, p.gold);
    // Four bone crescents bend round the lens of the great ring.
    const lens = new MeshBuilder();
    rib(
      lens,
      [
        [0.2, 2.5, 1.16, 1.1],
        [0.9, 2.24, 1.02, 0.97],
        [1.26, 1.79, 0.8, 0.72],
      ],
      p.team,
      p.steel
    );
    tusk(
      lens,
      [
        [0.7, 2.14, 0.9, 0.8],
        [1.7, 2.42, 0.74, 0.56],
        [2.8, 2.26, 0.56, 0.44],
        [4.05, 1.22, 0, 0.07],
      ],
      p.white,
      p.cyanGlass.mid,
      p.team
    );
    radial(body, lens, 4, diagonal * 0.762);
    // Side laboratories: bone pods with a lit crystal roof.
    for (const s of sides) {
      const lab = new MeshBuilder();
      lab.addPrism(0, 0.7, 0, 8, 0.68, 0.84, 1.0, p.white);
      lab.addPrism(0, 1.24, 0, 8, 0.56, 0.7, 0.12, p.gold);
      gem(lab, p.cyanGlass, [0, 1.24, 0], [0, 1.96, 0], 0.52, { sides: 8, belly: 0.16, shoulder: 0.46, neck: 0.66 });
      lab.addBox(0, 0.72, 0.76, 0.5, 0.34, 0.1, p.slate);
      lab.addBox(0, 0.74, 0.82, 0.36, 0.14, 0.04, p.cyan);
      body.merge(lab, 3.02 * s, 0, 0);
      for (const t of sides)
        body.addPipe(
          [
            [2.9 * s, 0.6, t * 0.4],
            [2.4 * s, 0.6, t * 0.56],
            [1.94 * s, 0.7, t * 0.7],
          ],
          0.12,
          6,
          p.gold
        );
    }
    for (let i = 0; i < 4; i++)
      body.addBeveledBox(0, 0.28 + i * 0.13, 2.62 - i * 0.16, 1.2, 0.16, 0.2, 0.04, i % 2 ? p.steel : p.white);
    const outer = part('ring', 0, 2.44);
    halo(outer, p, 2.64, 0, p.cyan);
    halo(part('innerRing', 0, 3.57), p, 1.01);
    const core = part('researchCore', 0, 2.12);
    gem(core, p.cyanGlass, [0, -0.86, 0], [0, 1.5, 0], 0.62, { base: 0, belly: 0.34, shoulder: 0.6, neck: 0.86 });
    for (const s of sides) {
      ring(core, 0.86, s * 0.34, 0.09, p.gold, 6, 0.09);
      core.addPrism(s * 0.8, 0, 0, 4, 0.05, 0.05, 0.7, p.gold);
    }
    return finish();
  }

  function relay() {
    const { body, part, finish } = structure(ctx, p, 'relay_pylon', 1, 1);
    dais(body, p, 0.78, 0.5);
    const tooth = new MeshBuilder();
    tusk(
      tooth,
      [
        [0.2, 0.72, 0.46, 0.44],
        [0.95, 0.66, 0.42, 0.32],
        [1.75, 0.44, 0.28, 0.22],
        [2.55, 0.34, 0, 0.05],
      ],
      p.white,
      p.steel,
      p.team
    );
    radial(body, tooth, 4, diagonal);
    const core = part('tetherCore', 0, 1.54);
    core.addPrism(0, -0.1, 0, 6, 0.17, 0.4, 1.2, p.cyanGlass.mid);
    core.addPrism(0, 0.52, 0, 6, 0.24, 0.26, 0.14, p.gold);
    jewel(part('emitterTip', 0, 2.58), p, 0, 0.06, 0, 0.32, 1.1);
    const rings = part('ring', 0, 2.44);
    halo(rings, p, 0.72);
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
      p.white,
      p.gold,
      p.cyan
    );
    radial(body, approach);
    // Four colossal tusks frame the work from the first day.
    const foot = new MeshBuilder();
    rib(
      foot,
      [
        [0.2, 3.96, 1.7, 1.9],
        [0.9, 3.7, 1.46, 1.5],
        [1.3, 3.5, 1.1, 1.0],
      ],
      p.team,
      p.steel
    );
    radial(body, foot, 4, diagonal);
    const foundation = part('onlyTier1');
    const horn = new MeshBuilder();
    tusk(
      horn,
      [
        [1.0, 3.7, 1.24, 1.05],
        [2.3, 4.0, 1.06, 0.78],
        [3.6, 3.5, 0.74, 0.54],
        [4.8, 2.1, 0, 0.09],
      ],
      p.white,
      p.steel,
      p.team
    );
    radial(foundation, horn, 4, diagonal);
    dais(foundation, p, 2.49, 1.86, 0.99);
    dais(foundation, p, 1.3, 2.2, 1.86, p.gold);
    halo(part('driveRotor1', 0, 2.06), p, 2.1, 0.5);
    jewel(part('driveFloat1', 0, 2.66), p, 0, 1.25, 0, 1.0, 2.9, false, 0.24);
    const crest = part('tier2');
    const fang = new MeshBuilder();
    tusk(
      fang,
      [
        [1.0, 3.62, 1.0, 0.8],
        [2.0, 3.8, 0.86, 0.62],
        [3.0, 3.5, 0.56, 0.42],
        [3.9, 2.76, 0, 0.07],
      ],
      p.white,
      p.steel,
      p.team
    );
    radial(crest, fang, 4, diagonal);

    // Four bone lancets leave uninterrupted cyan channels from portal to needle.
    const tower = crest;
    tower.addPrism(0, 2.99, 0, 4, 1.14, 2.23, 4, { ...p.cyanGlass.mid, angleOffset: 0 });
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
        0.05,
        4,
        p.gold
      );
      blade.addPipe(
        [
          [0.84 * s, 3.56, 2.02],
          [0, 4.17, 1.856],
        ],
        0.05,
        4,
        p.gold
      );
    }
    rib(
      blade,
      [
        [0.99, 1.62, 2.1, 1.43],
        [2.02, 1.59, 1.99, 1.78],
        [4.99, 1.03, 1.29, 1.08],
      ],
      p.white,
      p.steel,
      p.team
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
    dais(stage, p, 1.62, 5.24, 4.99, p.gold);
    gem(stage, p.cyanGlass, [0, 5.2, 0], [0, 7.2, 0], 0.72);
    halo(part('driveRotor2', 0, 5.52), p, 1.78);
    const tip = part('tier3');
    tip.addPrism(0, 6.84, 0, 4, 0.29, 1.14, 3.7, { ...p.cyanGlass.mid, angleOffset: 0 });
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
      p.white,
      p.steel,
      p.team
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
    jewel(core, p, 0, 0.3, 0, 0.42, 1.8);
    return finish();
  }

  // Walls are bone palisades: swept blades on a slate core, with violet glass between them.
  function barrier(type: 'wall' | 'wallgate' | 'wallturret') {
    const { body, part, finish } = structure(ctx, p, type, 1, 1);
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
            [0.2, 0.708, 0.56, 0.58],
            [0.8, 0.726, 0.38, 0.55],
            [1.08, 0.76, 0.32, 0.48],
          ],
          p.slate,
          p.slate
        );
        conn.addBeveledBox(0, 1.1, 0.78, 0.46, 0.16, 0.44, 0.05, p.white);
        conn.addBox(0, 1.19, 0.78, 0.1, 0.04, 0.42, p.violet);
        for (const s of sides) conn.addBeveledBox(s * 0.22, 0.62, 0.78, 0.12, 0.78, 0.2, 0.03, p.bone);
      }
      part(name).merge(conn, 0, 0, 0, 0, i * quarter);
    }
    if (type === 'wall') {
      body.addBox(0, 0.66, 0, 1.72, 0.94, 0.44, p.slate);
      body.addBeveledBox(0, 0.34, 0, 1.84, 0.3, 0.84, 0.09, p.white);
      // Three blades a side. They grow taller and cross over the parapet with each tier.
      const fence = (m: MeshBuilder, height: number, reach: number) => {
        const one = new MeshBuilder();
        for (const x of [-0.62, 0, 0.62])
          tusk(
            one,
            [
              [0.3, 0.36, 0.42, 0.28, x],
              [height * 0.5, 0.38, 0.36, 0.2, x],
              [height * 0.78, 0.36 + reach * 0.5, 0.26, 0.15, x],
              [height, 0.34 + reach, 0, 0.05, x],
            ],
            p.white,
            p.white,
            undefined,
            1
          );
        radial(m, one, 2);
      };
      fence(low, 1.5, 0.12);
      low.addBeveledBox(0, 1.16, 0, 1.74, 0.16, 0.56, 0.06, p.white);
      low.addBox(0, 1.25, 0, 1.4, 0.05, 0.22, p.team);
      fence(mid, 2.02, 0.18);
      mid.addBox(0, 1.34, 0, 1.7, 0.5, 0.42, p.slate);
      mid.addBeveledBox(0, 1.64, 0, 1.78, 0.16, 0.62, 0.06, p.white);
      for (const x of [-0.31, 0.31])
        for (const s of sides)
          gem(mid, p.violetGlass, [x, 0.42, s * 0.24], [x, 1.6, s * 0.27], 0.13, { sides: 6, base: 0.6 });
      high.addBox(0, 1.84, 0, 1.66, 0.34, 0.4, p.slate);
      high.addBeveledBox(0, 2.06, 0, 1.76, 0.17, 0.6, 0.06, p.white);
      high.addBox(0, 2.15, 0, 1.4, 0.05, 0.22, p.team);
      for (const x of [-0.62, 0, 0.62]) gem(high, p.violetGlass, [x, 2.1, 0], [x, 2.72, 0], 0.15);
    } else if (type === 'wallgate') {
      const column = new MeshBuilder();
      tusk(
        column,
        [
          [0.2, 0, 0.46, 0.98, 0.76],
          [0.95, 0, 0.36, 0.78, 0.76],
          [1.62, 0, 0.3, 0.66, 0.66],
          [2.06, 0, 0.24, 0.56, 0.36],
          [2.2, 0, 0.2, 0.52, 0],
        ],
        p.white,
        p.white,
        p.team
      );
      const spike = new MeshBuilder();
      tusk(
        spike,
        [
          [0.9, 0, 0.2, 0.5, 0.86],
          [1.7, 0, 0.2, 0.44, 0.88],
          [2.44, 0, 0, 0.08, 0.66],
        ],
        p.white,
        p.steel
      );
      column.merge(spike);
      mirror(body, column);
      for (const s of sides) {
        // The outer cells stay recessed in the jambs, behind the sliding lattice.
        // At full travel each leaf nests inside its pylon, clear of the adjacent tile.
        const door = part(s < 0 ? 'gateDoorL' : 'gateDoorR', s * 0.156, 0.23);
        for (const t of sides) door.addBox(t * 0.081, 0.77, 0, 0.04, 1.55, 0.056, p.white);
        body.addBox(s * 0.477, 1, -0.154, 0.07, 1.57, 0.07, p.steel);
        for (let i = 0; i < 5; i++) {
          const y = 0.1 + i * 0.32;
          door.addBox(0, y, 0, 0.312, 0.07, 0.08, p.violetGlass.mid);
          body.addBox(s * 0.45, 0.23 + y, -0.098, 0.273, 0.07, 0.055, p.violetGlass.mid);
        }
      }
      body.addBeveledBox(0, 2.12, 0, 0.62, 0.22, 0.66, 0.08, p.team);
      jewel(low, p, 0, 2.3, 0, 0.18, 0.5, true);
      jewel(mid, p, 0, 2.36, 0, 0.25, 0.72, true);
      high.addPrism(0, 2.26, 0, 6, 0.3, 0.36, 0.12, p.gold);
      for (const s of sides) gem(high, p.violetGlass, [s * 0.62, 1.98, 0], [s * 0.5, 2.74, 0], 0.14);
    } else {
      body.addPrism(0, 1.0, 0, 8, 0.42, 0.62, 1.6, p.slate);
      const cup = new MeshBuilder();
      tusk(
        cup,
        [
          [0.2, 0.64, 0.42, 0.36],
          [0.95, 0.56, 0.34, 0.26],
          [1.6, 0.58, 0.3, 0.2],
          [2.3, 0.5, 0, 0.05],
        ],
        p.white,
        p.steel
      );
      radial(body, cup, 4, diagonal);
      for (const s of sides) {
        body.addBox(s * 0.63, 0.7, 0, 0.57, 0.98, 0.46, p.slate);
        body.addBeveledBox(s * 0.72, 0.36, 0, 0.42, 0.34, 0.8, 0.08, p.white);
        low.addBeveledBox(s * 0.7, 1.24, 0, 0.5, 0.17, 0.62, 0.06, p.white);
        mid.addBeveledBox(s * 0.7, 1.4, 0, 0.5, 0.36, 0.62, 0.09, p.white);
        gem(high, p.violetGlass, [s * 0.76, 1.5, 0], [s * 0.76, 2.16, 0], 0.16);
      }
      const turret = part('turret', 0, 1.83);
      turret.addPrism(0, 0.08, 0, 8, 0.46, 0.5, 0.18, p.gold);
      plate(
        turret,
        symmetric([
          [0, 0.4],
          [0.3, 0.3],
          [0.42, -0.04],
          [0.24, -0.44],
          [0, -0.5],
        ]),
        0.16,
        0.34,
        { top: p.team, rim: p.white, side: p.steel },
        0.1,
        0.06
      );
      jewel(turret, p, 0, 0.78, -0.08, 0.26, 0.86, true);
      const lens = part('barrel', 0, 0.58, 0.17, 'turret');
      gem(lens, p.violetGlass, [0, -0.2, -0.04], [0, -0.2, 0.78], 0.13, { base: 0.9 });
      lens.addPrism(0, -0.2, 0.12, 6, 0.15, 0.16, 0.12, { ...p.gold, axis: 'z' });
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
