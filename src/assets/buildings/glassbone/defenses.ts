/** Defensive tracery and refracted glass from sheet 08. The orbital array is on 07. */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { BuildingBuilderContext } from '../primitives.js';
import type { GlassbonePalette } from './palette.js';
import { dais, diagonal, halo, jewel, mirror, quarter, radial, rib, ring, sides, structure } from './architecture.js';

export function buildGlassboneDefenses(ctx: BuildingBuilderContext, p: GlassbonePalette) {
  function pedestal(m: MeshBuilder, r: number) {
    m.addPrism(0, 0.35, 0, 8, r * 0.85, r, 0.31, p.shadow);
    m.addPrism(0, 0.543, 0, 8, r * 0.76, r * 0.88, 0.104, p.sand);
    m.addPrism(0, 0.61, 0, 8, r * 0.66, r * 0.75, 0.067, p.violet);
    const ribbing = new MeshBuilder();
    rib(
      ribbing,
      [
        [0.2, r * 0.96, 0.33, r * 0.83],
        [0.51, r * 0.78, 0.23, r * 0.48],
        [0.73, r * 0.51, 0.19, r * 0.25],
      ],
      p.bone,
      p.sand
    );
    radial(m, ribbing, 4, diagonal);
    const glyph = new MeshBuilder();
    glyph.addQuad(
      [-0.24, 0.213, r * 0.98],
      [0, 0.213, r * 1.39],
      [0.24, 0.213, r * 0.98],
      [0, 0.213, r * 1.18],
      p.sand,
      [0, 1, 0]
    );
    glyph.addTriangle(
      [-0.068, 0.221, r * 1.14],
      [0, 0.221, r * 1.279],
      [0.068, 0.221, r * 1.14],
      null,
      null,
      null,
      p.violet,
      [0, 1, 0]
    );
    radial(m, glyph);
  }

  function turret() {
    const { body, part, finish } = structure(ctx, p, 'turret', 2, 2, true);
    pedestal(body, 1.19);
    const mount = part('turret', 0, 0.62);
    rib(
      mount,
      [
        [0, 0, 1.21, 0.89],
        [0.47, -0.14, 0.68, 0.71],
        [1.14, 0.09, 0.83, 0.79],
      ],
      p.bone,
      p.sand,
      p.team,
      p.violet
    );
    const socket = new MeshBuilder();
    rib(
      socket,
      [
        [0.01, 0, 0.19, 0.84, 0.53],
        [0.41, -0.23, 0.14, 0.49, 0.32],
        [1.13, 0.05, 0.29, 1.19, 0.53],
      ],
      p.bone,
      p.sand,
      p.violet
    );
    socket.addPrism(0.57, 1.16, 0.07, 10, 0.34, 0.34, 0.21, { ...p.shadow, axis: 'x' });
    socket.addPrism(0.68, 1.16, 0.07, 8, 0.27, 0.31, 0.084, { ...p.steel, axis: 'x' });
    socket.addPrism(0.739, 1.16, 0.07, 8, 0.19, 0.22, 0.054, { ...p.violet, axis: 'x' });
    mirror(mount, socket);
    mount.addPrism(0, 1.26, -0.26, 8, 0.48, 0.42, 1.56, { ...p.bone, axis: 'z' });
    mount.addPrism(0, 1.26, 0.49, 8, 0.38, 0.51, 0.18, { ...p.shadow, axis: 'z' });
    rib(
      mount,
      [
        [1.62, -0.32, 0.39, 0.97],
        [1.89, -0.52, 0.17, 0.39],
      ],
      p.violet,
      p.shadow
    );
    const drum = part('ammoDrum', 0, 1.26, -1.05, 'turret');
    drum.addPrism(0, 0, 0, 8, 0.46, 0.29, 0.42, { ...p.steel, axis: 'z' });
    drum.addPrism(0, 0, -0.24, 4, 0.21, 0.16, 0.132, { ...p.violet, axis: 'z' });
    for (const s of sides) {
      const shaft = part(s < 0 ? 'barrelL' : 'barrelR', s * 0.158, 1.26, 0.5, 'turret');
      const prism = new MeshBuilder();
      jewel(prism, p, 0, 0.74, 0, 0.235, 1.72, true, 0.73);
      shaft.merge(prism, { rot: [quarter, 0, 0], scale: [0.8, 0.88, 1.34] });
      shaft.addBox(0, 0.19, 0.48, 0.26, 0.06, 0.93, p.ice);
    }
    return finish();
  }

  function sam() {
    const { body, part, finish } = structure(ctx, p, 'sam', 2, 2, true);
    pedestal(body, 0.96);
    const stem = part('turret', 0, 0.6);
    stem.addPrism(0, 0.39, 0, 8, 0.59, 0.38, 0.74, p.shadow);
    const leaf = new MeshBuilder();
    rib(
      leaf,
      [
        [0, 0.46, 0.25, 0.37],
        [0.54, 0.41, 0.21, 0.32],
        [0.95, 0.71, 0.41, 0.58],
      ],
      p.bone,
      p.sand,
      p.violet
    );
    radial(stem, leaf, 6);
    const flower = part('launcherPod', 0, 0.84, 0, 'turret');
    flower.addPrism(0, 0.12, 0, 8, 0.93, 0.62, 0.31, p.team);
    const petal = new MeshBuilder();
    rib(
      petal,
      [
        [0.09, 0.59, 0.34, 0.34],
        [0.59, 1.03, 0.68, 0.46],
        [1.19, 1.19, 0.54, 0.41],
        [1.78, 1.09, 0.28, 0.25],
        [2.03, 0.96, 0.074, 0.096],
      ],
      p.bone,
      p.sand,
      undefined,
      p.violet
    );
    jewel(petal, p, 0, 0.61, 1.24, 0.16, 0.66, true);
    radial(flower, petal, 8, Math.PI / 8);
    for (let i = 0; i < 4; i++) {
      const x = 0.53 * Math.cos(i * quarter),
        z = 0.53 * Math.sin(i * quarter);
      const crystal = part('missile' + i, x, 0.26, z, 'launcherPod');
      jewel(crystal, p, 0, 0.79, 0, 0.36, 1.87, true, 0.39);
      crystal.addPrism(0, 0.21, 0, 6, 0.36, 0.29, 0.28, p.shadow);
    }
    return finish();
  }

  function hive() {
    const { body, part, finish } = structure(ctx, p, 'hive', 2, 2, true);
    ring(body, 1.36, 0.226, 0.053, p.sand, 16);
    ring(body, 0.79, 0.228, 0.074, p.violet, 12, 0, true);
    for (const s of sides) for (const t of sides) body.addPrism(s * 1.07, 0.42, t * 1.07, 4, 0, 0.194, 0.41, p.shadow);
    const basket = new MeshBuilder();
    // Tapered suspended hive, branching ribs and a crown of inward hooks.
    rib(
      basket,
      [
        [0.63, 0.24, 0.063, 0.097],
        [1.42, 0.76, 0.25, 0.33],
        [1.75, 0.63, 0.14, 0.26],
        [2.41, 0.61, 0.14, 0.22],
        [2.68, 0.99, 0.31, 0.42],
        [3.08, 0.87, 0.23, 0.25],
        [3.72, 0.65, 0.047, 0.069],
      ],
      p.bone,
      p.sand,
      p.team
    );
    basket.addPipe(
      [
        [0, 2.71, 1.07],
        [0, 3.02, 0.72],
        [0, 3.21, 0.31],
      ],
      0.113,
      5,
      p.bone
    );
    radial(body, basket, 6);
    body.addPrism(0, 1.32, 0, 6, 0.81, 0.29, 0.59, p.shadow);
    body.addPrism(0, 2.77, 0, 6, 0.41, 1.03, 0.45, p.sand);
    body.addPrism(0, 2.56, 0, 6, 0.97, 0.67, 0.081, p.violet);
    const hatches = part('cellHatches', 0, 2.48, 0.63);
    hatches.addPrism(0, 0, 0.23, 6, 0.32, 0.29, 0.13, { ...p.steel, aspectX: 1.47 });
    hatches.addBox(0, 0.069, 0.34, 0.41, 0.061, 0.11, p.pearl);
    const rack = part('reserveCore', 0, 2.05);
    rack.addPrism(0, 0, 0, 6, 0.26, 0.31, 1.1, p.cyan);
    const nest = new MeshBuilder();
    for (const s of sides) {
      nest.addPrism(0, s * 0.23, 0.42, 6, 0.166, 0.184, 0.32, { ...p.shadow, axis: 'z' });
      nest.addPrism(0, s * 0.23, 0.58, 6, 0.097, 0.147, 0.13, { ...p.pearl, axis: 'z' });
    }
    radial(rack, nest, 6);
    jewel(part('beacon', 0, 3.17), p, 0, 0, 0, 0.34, 0.99, true);
    return finish();
  }

  function emp() {
    const { body, part, finish } = structure(ctx, p, 'emptower', 2, 2, true);
    pedestal(body, 1.03);
    const tine = new MeshBuilder();
    rib(
      tine,
      [
        [0.52, 0, 0.59, 0.76, 0.53],
        [1.64, 0, 0.33, 0.57, 0.28],
        [2.17, 0, 0.62, 0.86, 0.81],
        [4.22, 0, 0.37, 0.48, 0.55],
        [4.89, 0, 0.086, 0.21, 0.34],
      ],
      p.shadow,
      p.slate,
      p.violet,
      p.violet
    );
    rib(
      tine,
      [
        [0.31, 0, 0.27, 0.96, 0.73],
        [1.47, 0, 0.19, 0.73, 0.27],
        [2.06, 0, 0.23, 0.94, 0.63],
        [2.53, 0, 0.097, 0.79, 0.69],
      ],
      p.bone,
      p.sand
    );
    tine.addPipe(
      [
        [0.46, 2.11, 0],
        [0.38, 3.41, 0],
        [0.32, 4.18, 0],
        [0.31, 4.67, 0],
      ],
      0.053,
      5,
      p.pearl
    );
    mirror(body, tine);
    const spire = part('spire', 0, 1.57);
    jewel(spire, p, 0, 0, 0, 0.16, 1.87, true, 0.33);
    // Independently turning, irregular ion trails around the central gap.
    for (const s of sides) {
      const arc = part(s < 0 ? 'chargeRing1' : 'chargeRing2', 0, 3.28 + s * 0.48);
      arc.addPipe(
        [
          [-0.66, 0.06, 0],
          [-0.44, 0.16, -0.09],
          [-0.26, -0.01, 0.02],
          [-0.12, 0.03, 0.15],
          [0.12, -0.13, 0.13],
          [0.28, 0.09, -0.02],
          [0.41, 0.08, -0.08],
          [0.66, 0.05, 0],
        ],
        0.043,
        4,
        s < 0 ? p.pearl : p.cyan
      );
      arc.addPipe(
        [
          [0.28, 0.09, -0.02],
          [0.37, 0.31, 0],
          [0.22, 0.42, 0.11],
        ],
        0.023,
        4,
        p.violet
      );
    }
    jewel(part('crystal', 0, 3.25), p, 0, 0, 0, 0.19, 0.77, true);
    return finish();
  }

  function obelisk() {
    const { body, part, finish } = structure(ctx, p, 'obelisk', 2, 2, true);
    const blade = new MeshBuilder();
    rib(
      blade,
      [
        [0.2, 0, 0.93, 1.47, 0.94],
        [1.14, 0, 0.66, 0.92, 0.72],
        [2.83, 0, 0.37, 0.63, 0.41],
        [3.41, 0, 0.35, 0.58, 0.62],
        [4.21, 0, 0.28, 0.43, 0.48],
        [4.74, 0, 0.043, 0.078, 0.21],
      ],
      p.shadow,
      p.slate,
      p.violet,
      p.violet
    );
    blade.addPipe(
      [
        [0.56, 0.49, 0.72],
        [0.37, 1.15, 0.49],
        [0.19, 2.82, 0.27],
        [0.41, 3.41, 0.19],
        [0.29, 4.17, 0.13],
      ],
      0.073,
      4,
      p.pearl
    );
    mirror(body, blade);
    body.addPrism(0, 0.47, 0, 6, 0.54, 0.82, 0.56, p.violet);
    body.addPrism(0, 1.57, 0, 4, 0.059, 0.26, 2.08, p.cyan);
    jewel(part('crystal', 0, 3.59), p, 0, 0, 0, 0.32, 1.12, true, 0.16);
    for (let i = 0; i < 4; i++) {
      const a = i * quarter;
      const fin = new MeshBuilder();
      rib(
        fin,
        [
          [0, 0.18, 0.72, 0.71],
          [0.51, 0, 0.61, 0.64],
          [1.35, -0.07, 0.34, 0.48],
          [2.22, -0.21, 0.087, 0.14],
        ],
        p.carbon,
        p.slate,
        p.team
      );
      part('focusPetal' + i, -Math.sin(a) * 1.05, 0.24, Math.cos(a) * 1.05).merge(fin, 0, 0, 0, 0, -a);
    }
    return finish();
  }

  // Artillery has no separate orthographic on sheet 08. It inherits the prism mount,
  // with a much higher cradle and long ascending frame to distinguish its silhouette.
  function artillery() {
    const { body, part, finish } = structure(ctx, p, 'artillery', 2, 2, true);
    pedestal(body, 1.39);
    const yoke = part('turret', 0, 0.61);
    yoke.addPrism(0, 0.24, 0, 8, 0.73, 0.91, 0.45, p.bone);
    yoke.addPrism(0, 0.46, 0, 8, 0.69, 0.72, 0.13, p.team);
    const side = new MeshBuilder();
    rib(
      side,
      [
        [0.41, 0, 0.34, 0.87, 0.49],
        [1.17, -0.32, 0.37, 0.94, 0.61],
        [1.79, -0.62, 0.31, 0.81, 0.69],
        [2.35, -1.08, 0.071, 0.14, 0.72],
      ],
      p.bone,
      p.sand,
      p.violet
    );
    side.addPrism(0.74, 1.22, -0.23, 8, 0.36, 0.37, 0.28, { ...p.shadow, axis: 'x' });
    side.addPrism(0.89, 1.22, -0.23, 6, 0.23, 0.29, 0.091, { ...p.pearl, axis: 'x' });
    mirror(yoke, side);
    halo(part('ring', 0, 1.31), p, 1.32, 0, p.violet);
    const barrel = part('barrel', 0, 1.23, -0.22, 'turret');
    const crown = new MeshBuilder();
    crown.addPrism(0, 0.12, 0, 8, 0.61, 0.39, 1.28, p.shadow);
    const leaf = new MeshBuilder();
    rib(
      leaf,
      [
        [0.31, 0.47, 0.36, 0.25],
        [1.34, 0.57, 0.31, 0.24],
        [1.93, 0.48, 0.19, 0.27],
        [2.37, 0.41, 0.052, 0.087],
      ],
      p.bone,
      p.sand,
      p.team
    );
    radial(crown, leaf, 6);
    jewel(crown, p, 0, 1.51, 0, 0.46, 2.22, true, 0.57);
    for (const y of [0.51, 1.57])
      crown.addPrism(0, y, 0, 8, 0.69, 0.71, 0.144, { ...p.gold, capTop: false, capBottom: false });
    barrel.merge(crown, 0, 0, 0, 0.821);
    return finish();
  }

  function aegis() {
    const { body, part, finish } = structure(ctx, p, 'aegis_dome', 3, 3, true);
    pedestal(body, 1.65);
    ring(body, 2.32, 0.226, 0.066, p.violet, 24, 0, true);
    const arch = new MeshBuilder();
    rib(
      arch,
      [
        [0.21, 1.87, 0.45, 0.74],
        [1.11, 1.54, 0.29, 0.43],
        [2.66, 1.51, 0.24, 0.35],
        [3.13, 1.62, 0.28, 0.39],
        [3.99, 1.34, 0.18, 0.25],
        [4.64, 0.84, 0.06, 0.081],
      ],
      p.bone,
      p.sand,
      p.pearl
    );
    arch.addPipe(
      [
        [0, 1.89, 1.41],
        [0.26, 2.56, 1.32],
        [0.57, 2.78, 1.37],
        [0.94, 2.98, 1.06],
      ],
      0.081,
      6,
      p.sand
    );
    radial(body, arch, 8, Math.PI / 8);
    body.addPrism(0, 2.97, 0, 8, 1.6, 1.59, 0.19, {
      ...p.sand,
      angleOffset: Math.PI / 8,
      capBottom: false,
      capTop: false,
    });
    const core = part('shieldCore', 0, 2.19);
    jewel(core, p, 0, 0, 0, 0.68, 3.26, true, 0.55);
    core.addPrism(0, 1.18, 0, 10, 0.92, 1.11, 0.58, p.pearl);
    core.addPrism(0, 1.67, 0, 10, 0.29, 0.92, 0.41, p.ice);
    for (let i = 0; i < 4; i++) {
      const fin = new MeshBuilder();
      rib(
        fin,
        [
          [0.08, 1.68, 0.49, 0.74],
          [1.21, 1.27, 0.32, 0.49],
          [2.03, 1.33, 0.14, 0.28],
        ],
        p.white,
        p.shadow,
        p.team
      );
      jewel(fin, p, 0, 2.17, 1.27, 0.16, 0.54, true);
      part('projectorPylon' + i, 0, 0.168).merge(fin, 0, 0, 0, 0, i * quarter);
    }
    return finish();
  }

  function sleeper() {
    const { body, part, finish } = structure(ctx, p, 'sleeper', 1, 1, true);
    body.addBox(0, 0.228, 0, 1.44, 0.062, 1.44, p.shadow);
    const lid = part('camouflageLid', 0, 0.292, -0.708);
    lid.addBox(0, 0, 0.708, 1.43, 0.117, 1.43, p.bone);
    const seal = new MeshBuilder();
    ring(seal, 0.48, 0, 0.042, p.violet, 12);
    ring(seal, 0.33, 0, 0.07, p.sand, 8);
    seal.addPrism(0, 0.01, 0, 6, 0.16, 0.18, 0.04, p.team);
    for (const s of sides)
      for (const t of sides) {
        seal.addBox(s * 0.45, 0, t * 0.45, 0.049, 0.028, 0.48, { ...p.violet, rot: [0, s * t * diagonal, 0] });
        seal.addPrism(s * 0.569, 0, t * 0.569, 4, 0.097, 0.097, 0.043, p.sand);
      }
    lid.merge(seal, 0, 0.069, 0.708);
    const mouth = part('popTurret', 0, 0.26);
    mouth.addPrism(0, 0.06, 0, 8, 0.57, 0.64, 0.17, p.shadow);
    for (const s of sides) {
      const jaw = part(s < 0 ? 'barrelL' : 'barrelR', s * 0.48, 0.075, 0, 'popTurret');
      for (let i = 0; i < 5; i++) {
        jaw.addPrism(0, 0.159, i * 0.22 - 0.41, 5, 0, 0.125, i % 2 ? 0.48 : 0.33, p.bone);
        lid.addPrism(s * 0.49, -0.162, 0.244 + i * 0.221, 5, 0.121, 0, 0.315, p.bone);
      }
      jaw.addPrism(-s * 0.28, 0.18, 0.47, 5, 0, 0.114, 0.41, p.bone);
    }
    jewel(mouth, p, 0, 0.32, 0, 0.29, 0.55, true);
    return finish();
  }

  function superweapon() {
    const { body, part, finish } = structure(ctx, p, 'superweapon', 5, 4);
    dais(body, p, 3.72, 0.97);
    dais(body, p, 2.01, 1.57, 0.97, p.gold);
    // Four curved optics with white split roots, distinct from the all-ceramic research lenses.
    const optic = new MeshBuilder();
    rib(
      optic,
      [
        [0.21, 3.81, 1.08, 1.19],
        [1.21, 3.33, 0.98, 1.21],
        [1.69, 2.61, 0.87, 0.93],
        [2.53, 2.37, 0.76, 0.92],
        [3.58, 2.17, 0.68, 0.78],
        [4.51, 1.68, 0.47, 0.51],
        [5.03, 1.14, 0.22, 0.29],
      ],
      p.slate,
      p.carbon,
      p.cyan,
      p.cyan
    );
    for (const s of sides) {
      rib(
        optic,
        [
          [0.21, 3.98, 0.24, 1.13, 0.58 * s],
          [1.08, 3.49, 0.21, 1.22, 0.58 * s],
          [1.69, 2.65, 0.19, 0.79, 0.48 * s],
        ],
        p.white,
        p.steel
      );
      rib(
        optic,
        [
          [3.31, 2.26, 0.19, 0.59, 0.33 * s],
          [4.37, 1.78, 0.21, 0.51, 0.22 * s],
          [5.05, 1.14, 0.11, 0.31, 0.12 * s],
        ],
        p.white,
        p.steel,
        p.team
      );
    }
    const conch = new MeshBuilder();
    radial(conch, optic, 4, diagonal * 0.698);
    body.merge(conch, { scale: [1.05, 1, 0.9] });
    for (let i = 0; i < 4; i++) {
      const a = i * quarter;
      const pack = new MeshBuilder();
      rib(
        pack,
        [
          [0.2, 3.33, 0.91, 0.94],
          [0.84, 3.21, 0.81, 0.81],
          [1.39, 2.74, 0.71, 0.77],
        ],
        p.slate,
        p.carbon,
        p.team
      );
      pack.addPrism(0, 1.43, 2.73, 6, 0.38, 0.48, 0.16, p.steel);
      for (const s of sides) {
        pack.addPipe(
          [
            [0.41 * s, 0.49, 3.18],
            [0.47 * s, 0.813, 2.82],
            [0.36 * s, 1.18, 2.12],
            [0.27 * s, 1.51, 1.73],
          ],
          0.089,
          6,
          p.steel
        );
      }
      jewel(pack, p, 0, 1.79, 2.74, 0.33, 0.78);
      part('capBank' + i).merge(pack, 0, 0, 0, 0, a);
    }
    const swivel = part('turret', 0, 1.58);
    swivel.addPrism(0, 0, 0, 12, 1.28, 1.45, 0.27, p.steel);
    swivel.addPrism(0, 0.155, 0, 12, 1.19, 1.22, 0.091, p.cyan);
    ring(swivel, 1.38, 0.17, 0.066, p.gold, 12);
    const cradle = part('elevationCradle', 0, 0.33, 0, 'turret');
    for (const s of sides) cradle.addPrism(0.81 * s, 0, 0, 8, 0.34, 0.34, 0.26, { ...p.carbon, axis: 'x' });
    // At full elevation the crystal stands vertical. Its ring and luminous shaft recoil together.
    const lens = part('recoilSled', 0, 0, 0, 'elevationCradle');
    const shard = new MeshBuilder();
    jewel(shard, p, 0, 1.92, 0, 0.646, 2.53, true);
    shard.addPrism(0, 0.57, 0, 6, 0.15, 0.31, 1.53, p.flow);
    halo(shard, p, 0.63, 0.44);
    lens.merge(shard, 0, 0, 0, 0.85);
    const vents = part('heatVents', 0, 1.05, -2.34);
    for (let i = 0; i < 5; i++) vents.addBox(0, 0, i * 0.153, 1.05, 0.141, 0.097, i % 2 ? p.flow : p.steel);
    return finish();
  }

  return {
    turret: turret(),
    sam: sam(),
    hive: hive(),
    emptower: emp(),
    obelisk: obelisk(),
    artillery: artillery(),
    aegis_dome: aegis(),
    sleeper: sleeper(),
    superweapon: superweapon(),
  };
}
