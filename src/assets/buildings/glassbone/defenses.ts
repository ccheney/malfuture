/** Defensive works. Violet glass marks everything that shoots, and bone claws aim it. */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { BuildingBuilderContext } from '../primitives.js';
import type { GlassbonePalette } from './palette.js';
import { blade, gem, plate, symmetric } from './forms.js';
import {
  dais,
  diagonal,
  halo,
  jewel,
  mirror,
  quarter,
  radial,
  rib,
  ring,
  sides,
  structure,
  tusk,
} from './architecture.js';

export function buildGlassboneDefenses(ctx: BuildingBuilderContext, p: GlassbonePalette) {
  function pedestal(m: MeshBuilder, r: number) {
    dais(m, p, r, 0.62, 0.2, p.violet);
    const claw = new MeshBuilder();
    tusk(
      claw,
      [
        [0.2, r * 1.12, r * 0.46, r * 0.5],
        [0.52, r * 1.0, r * 0.38, r * 0.36],
        [0.78, r * 0.72, r * 0.2, r * 0.18],
      ],
      p.white,
      p.steel
    );
    radial(m, claw, 4, diagonal);
  }

  function turret() {
    const { body, part, finish } = structure(ctx, p, 'turret', 2, 2);
    pedestal(body, 1.22);
    const mount = part('turret', 0, 0.62);
    mount.addPrism(0, 0.12, 0, 8, 0.74, 0.86, 0.24, p.gold);
    rib(
      mount,
      [
        [0.1, -0.1, 1.2, 1.1],
        [0.7, -0.2, 0.86, 0.9],
        [1.2, -0.2, 0.8, 0.8],
      ],
      p.slate,
      p.slate
    );
    // A blue hood over the breech, and two bone cheeks that sweep forward past the prisms.
    const hood = new MeshBuilder();
    plate(
      hood,
      symmetric([
        [0, 0.86],
        [0.24, 0.7],
        [0.52, 0.0],
        [0.5, -0.74],
        [0.3, -1.12],
        [0, -1.2],
      ]),
      1.38,
      0.44,
      { top: p.team, rim: p.white, side: p.steel, under: p.ink },
      0.18,
      0.12
    );
    mount.merge(hood);
    const cheek = new MeshBuilder();
    blade(
      cheek,
      [
        [0.56, 1.22, -0.86, 0.5, 0.2],
        [0.72, 1.2, -0.2, 0.8, 0.26],
        [0.74, 1.14, 0.56, 0.58, 0.2],
        [0.5, 1.12, 1.62, 0, 0.04],
      ],
      p.white,
      p.white,
      { face: [1, 0, 0], back: p.steel, steps: 2 }
    );
    cheek.addPrism(0.86, 1.2, -0.12, 8, 0.24, 0.28, 0.14, { ...p.gold, axis: 'x' });
    cheek.addPrism(0.93, 1.2, -0.12, 8, 0.14, 0.16, 0.08, { ...p.violet, axis: 'x' });
    mirror(mount, cheek);
    const drum = part('ammoDrum', 0, 1.26, -1.05, 'turret');
    drum.addPrism(0, 0, 0, 8, 0.44, 0.32, 0.46, { ...p.white, axis: 'z' });
    drum.addPrism(0, 0, -0.25, 6, 0.26, 0.18, 0.14, { ...p.violet, axis: 'z' });
    for (const s of sides) {
      const shaft = part(s < 0 ? 'barrelL' : 'barrelR', s * 0.158, 1.26, 0.5, 'turret');
      gem(shaft, p.violetGlass, [s * 0.09, 0, -0.3], [s * 0.05, 0, 1.68], 0.265, {
        belly: 0.2,
        shoulder: 0.62,
        neck: 0.84,
        base: 0.8,
        spin: Math.PI / 6,
      });
      shaft.addPrism(s * 0.09, 0, 0.1, 6, 0.29, 0.31, 0.16, { ...p.gold, axis: 'z' });
    }
    return finish();
  }

  function sam() {
    const { body, part, finish } = structure(ctx, p, 'sam', 2, 2);
    pedestal(body, 0.96);
    const stem = part('turret', 0, 0.6);
    stem.addPrism(0, 0.39, 0, 8, 0.59, 0.38, 0.74, p.slate);
    const leaf = new MeshBuilder();
    tusk(
      leaf,
      [
        [0, 0.52, 0.32, 0.3],
        [0.5, 0.44, 0.26, 0.24],
        [0.95, 0.78, 0.4, 0.3],
      ],
      p.white,
      p.steel
    );
    radial(stem, leaf, 6);
    const flower = part('launcherPod', 0, 0.84, 0, 'turret');
    flower.addPrism(0, 0.12, 0, 8, 0.98, 0.66, 0.31, p.gold);
    const petal = new MeshBuilder();
    // Six wide petals, blue outside, part to show the violet darts standing in the throat.
    tusk(
      petal,
      [
        [0.06, 0.72, 0.62, 0.3],
        [0.7, 1.16, 0.96, 0.32],
        [1.36, 1.3, 0.74, 0.24],
        [2.05, 1.04, 0, 0.06],
      ],
      p.white,
      p.violetGlass.mid,
      p.team,
      2,
      0.56
    );
    radial(flower, petal, 6, Math.PI / 6);
    for (let i = 0; i < 4; i++) {
      const x = 0.53 * Math.cos(i * quarter),
        z = 0.53 * Math.sin(i * quarter);
      const crystal = part('missile' + i, x, 0.26, z, 'launcherPod');
      gem(crystal, p.violetGlass, [0, 0.1, 0], [0, 1.78, 0], 0.37, { belly: 0.24, shoulder: 0.56, base: 0.7 });
      crystal.addPrism(0, 0.16, 0, 6, 0.36, 0.3, 0.2, p.gold);
    }
    return finish();
  }

  function hive() {
    const { body, part, finish } = structure(ctx, p, 'hive', 2, 2);
    ring(body, 1.36, 0.2, 0.09, p.white, 16);
    ring(body, 0.86, 0.2, 0.12, p.violet, 12, 0, true);
    for (const s of sides)
      for (const t of sides) gem(body, p.violetGlass, [s * 1.24, 0.16, t * 1.24], [s * 1.24, 0.86, t * 1.24], 0.17);
    const basket = new MeshBuilder();
    // Tapered suspended hive, branching ribs and a crown of inward hooks.
    tusk(
      basket,
      [
        [0.2, 1.0, 0.44, 0.4],
        [1.3, 1.04, 0.36, 0.3],
        [2.2, 0.78, 0.34, 0.24],
        [2.9, 1.06, 0.4, 0.28],
        [3.8, 0.72, 0, 0.05],
      ],
      p.white,
      p.steel,
      p.team
    );
    radial(body, basket, 6);
    body.addPrism(0, 1.32, 0, 6, 0.81, 0.29, 0.59, p.gold);
    body.addPrism(0, 2.79, 0, 6, 0.36, 1.05, 0.5, p.team);
    body.addPrism(0, 2.49, 0, 6, 1.05, 0.74, 0.12, p.white);
    const hatches = part('cellHatches', 0, 2.48, 0.63);
    hatches.addPrism(0, 0, 0.23, 6, 0.32, 0.29, 0.13, { ...p.steel, aspectX: 1.47 });
    hatches.addBox(0, 0.069, 0.34, 0.41, 0.061, 0.11, p.pearl);
    const rack = part('reserveCore', 0, 2.05);
    rack.addPrism(0, 0, 0, 6, 0.26, 0.31, 1.1, p.cyan);
    const nest = new MeshBuilder();
    for (const s of sides) {
      nest.addPrism(0, s * 0.23, 0.42, 6, 0.166, 0.184, 0.32, { ...p.steel, axis: 'z' });
      nest.addPrism(0, s * 0.23, 0.58, 6, 0.097, 0.147, 0.13, { ...p.pearl, axis: 'z' });
    }
    radial(rack, nest, 6);
    jewel(part('beacon', 0, 3.17), p, 0, 0, 0, 0.34, 0.99, true);
    return finish();
  }

  function emp() {
    const { body, part, finish } = structure(ctx, p, 'emptower', 2, 2);
    pedestal(body, 1.12);
    // Two bone horns face each other across an arcing gap.
    const horn = new MeshBuilder();
    tusk(
      horn,
      [
        [0.4, 0.66, 0.92, 0.6],
        [1.5, 0.52, 0.66, 0.44],
        [2.6, 0.98, 0.94, 0.46],
        [3.9, 0.9, 0.62, 0.34],
        [4.95, 0.36, 0, 0.06],
      ],
      p.white,
      p.violetGlass.mid,
      p.team
    );
    const barb = new MeshBuilder();
    tusk(
      barb,
      [
        [2.0, 0.94, 0.4, 0.34],
        [2.5, 1.32, 0.3, 0.24],
        [3.1, 1.5, 0, 0.05],
      ],
      p.team,
      p.steel
    );
    horn.merge(barb);
    for (const y of [1.36, 1.6]) horn.addBeveledBox(0, y, 0.52, 0.78, 0.12, 0.56, 0.04, p.gold);
    for (const s of sides) body.merge(horn, 0, 0, 0, 0, s * quarter);
    const spire = part('spire', 0, 1.57);
    jewel(spire, p, 0, -0.1, 0, 0.27, 2, true, 0.33);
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
        0.055,
        4,
        s < 0 ? p.pearl : p.cyan
      );
      arc.addPipe(
        [
          [0.28, 0.09, -0.02],
          [0.37, 0.31, 0],
          [0.22, 0.42, 0.11],
        ],
        0.03,
        4,
        p.violet
      );
    }
    jewel(part('crystal', 0, 3.25), p, 0, 0, 0, 0.38, 1.3, true);
    return finish();
  }

  function obelisk() {
    const { body, part, finish } = structure(ctx, p, 'obelisk', 2, 2);
    dais(body, p, 1.3, 0.56, 0.2, p.violet);
    // Three tall blades taper round a violet needle and part at the top to free the crystal.
    const blade = new MeshBuilder();
    tusk(
      blade,
      [
        [0.3, 0.92, 1.0, 0.7],
        [1.5, 0.72, 0.8, 0.5],
        [2.8, 0.5, 0.52, 0.34],
        [3.7, 0.74, 0.4, 0.24],
        [4.8, 0.44, 0, 0.05],
      ],
      p.white,
      p.violetGlass.mid,
      p.team
    );
    radial(body, blade, 3, Math.PI);
    gem(body, p.violetGlass, [0, 0.5, 0], [0, 3.1, 0], 0.34, { belly: 0.1, shoulder: 0.5, neck: 0.6 });
    const band = new MeshBuilder();
    band.addBeveledBox(0, 2.0, 0.66, 0.86, 0.14, 0.52, 0.04, p.gold);
    radial(body, band, 3, Math.PI);
    jewel(part('crystal', 0, 3.59), p, 0, 0.06, 0, 0.42, 1.5, true, 0.16);
    for (let i = 0; i < 4; i++) {
      const a = i * quarter;
      const fin = new MeshBuilder();
      tusk(
        fin,
        [
          [0, 0.24, 0.7, 0.6],
          [0.7, 0.34, 0.58, 0.44],
          [1.4, 0.18, 0.38, 0.3],
          [2.1, -0.22, 0, 0.06],
        ],
        p.team,
        p.steel,
        p.violet
      );
      part('focusPetal' + i, -Math.sin(a) * 1.05, 0.24, Math.cos(a) * 1.05).merge(fin, 0, 0, 0, 0, -a);
    }
    return finish();
  }

  // Artillery has no separate orthographic on sheet 08. It inherits the prism mount,
  // with a much higher cradle and long ascending frame to distinguish its silhouette.
  function artillery() {
    const { body, part, finish } = structure(ctx, p, 'artillery', 2, 2);
    pedestal(body, 1.39);
    const yoke = part('turret', 0, 0.61);
    yoke.addPrism(0, 0.24, 0, 8, 0.78, 0.96, 0.45, p.team);
    yoke.addPrism(0, 0.5, 0, 8, 0.62, 0.74, 0.1, p.gold);
    const side = new MeshBuilder();
    tusk(
      side,
      [
        [0.3, 0, 0.42, 1.0, 0.56],
        [1.2, -0.3, 0.4, 0.94, 0.7],
        [2.0, -0.72, 0.32, 0.66, 0.72],
        [2.75, -1.34, 0, 0.1, 0.62],
      ],
      p.white,
      p.steel,
      p.team
    );
    side.addPrism(0.74, 1.22, -0.23, 8, 0.36, 0.37, 0.28, { ...p.gold, axis: 'x' });
    side.addPrism(0.89, 1.22, -0.23, 6, 0.23, 0.29, 0.091, { ...p.pearl, axis: 'x' });
    mirror(yoke, side);
    halo(part('ring', 0, 1.31), p, 1.32, 0, p.violet);
    const barrel = part('barrel', 0, 1.23, -0.22, 'turret');
    const crown = new MeshBuilder();
    crown.addPrism(0, 0.12, 0, 8, 0.61, 0.39, 1.28, p.slate);
    const leaf = new MeshBuilder();
    tusk(
      leaf,
      [
        [0.2, 0.46, 0.44, 0.24],
        [1.1, 0.64, 0.4, 0.22],
        [1.9, 0.6, 0.3, 0.18],
        [2.7, 0.36, 0, 0.05],
      ],
      p.white,
      p.violetGlass.mid,
      p.team,
      1
    );
    radial(crown, leaf, 6);
    gem(crown, p.violetGlass, [0, 0.5, 0], [0, 3.0, 0], 0.5, { belly: 0.2, shoulder: 0.6, neck: 0.86 });
    for (const y of [0.51, 1.57])
      crown.addPrism(0, y, 0, 8, 0.69, 0.71, 0.144, { ...p.gold, capTop: false, capBottom: false });
    barrel.merge(crown, 0, 0, 0, 0.821);
    return finish();
  }

  function aegis() {
    const { body, part, finish } = structure(ctx, p, 'aegis_dome', 3, 3);
    pedestal(body, 1.65);
    ring(body, 2.32, 0.2, 0.1, p.violet, 24, 0, true);
    const arch = new MeshBuilder();
    // Six ribs bow outwards and close above the shield heart.
    tusk(
      arch,
      [
        [0.2, 2.02, 0.74, 0.7],
        [1.3, 2.16, 0.6, 0.48],
        [2.7, 2.0, 0.5, 0.38],
        [3.9, 1.46, 0.34, 0.28],
        [4.75, 0.62, 0, 0.06],
      ],
      p.white,
      p.steel,
      p.team
    );
    radial(body, arch, 6, Math.PI / 6);
    body.addPrism(0, 2.4, 0, 12, 1.98, 1.98, 0.17, { ...p.gold, capBottom: false, capTop: false });
    const core = part('shieldCore', 0, 2.19);
    gem(core, p.violetGlass, [0, -1.6, 0], [0, 1.95, 0], 1.12, {
      sides: 8,
      base: 0.2,
      belly: 0.5,
      shoulder: 0.72,
      neck: 0.72,
    });
    for (let i = 0; i < 4; i++) {
      const fin = new MeshBuilder();
      tusk(
        fin,
        [
          [0.0, 1.62, 0.7, 0.6],
          [0.8, 1.7, 0.56, 0.4],
          [1.5, 1.52, 0.36, 0.28],
        ],
        p.team,
        p.steel
      );
      fin.addPrism(0, 1.52, 1.5, 6, 0.24, 0.2, 0.12, p.gold);
      gem(fin, p.violetGlass, [0, 1.56, 1.5], [0, 2.3, 1.42], 0.2);
      part('projectorPylon' + i, 0, 0.168).merge(fin, 0, 0, 0, 0, i * quarter);
    }
    return finish();
  }

  function sleeper() {
    const { body, part, finish } = structure(ctx, p, 'sleeper', 1, 1);
    // A flytrap: the lid is the upper jaw. Shut, it passes for a paving slab with a seal on it.
    plate(
      body,
      symmetric([
        [0, 0.74],
        [0.5, 0.72],
        [0.74, 0.48],
        [0.74, -0.48],
        [0.5, -0.72],
        [0, -0.74],
      ]),
      0.16,
      0.1,
      { top: p.ink, rim: p.gold, side: p.slate },
      0.05,
      0
    );
    const lid = part('camouflageLid', 0, 0.292, -0.708);
    const jawPlate = new MeshBuilder();
    plate(
      jawPlate,
      symmetric([
        [0, 1.42],
        [0.46, 1.36],
        [0.72, 1.06],
        [0.74, 0.4],
        [0.52, 0.02],
        [0, 0],
      ]),
      -0.05,
      0.16,
      { top: p.white, side: p.steel, under: p.violetGlass.mid },
      0.1,
      0.05
    );
    plate(
      jawPlate,
      symmetric([
        [0, 1.16],
        [0.26, 0.98],
        [0.34, 0.62],
        [0.18, 0.3],
        [0, 0.26],
      ]),
      0.1,
      0.07,
      { top: p.team, rim: p.gold, side: p.gold },
      0.05,
      0
    );
    lid.merge(jawPlate);
    // Long fangs line both jaws and interlock when the trap closes.
    const fangs = (m: MeshBuilder, y: number, dy: number, z: number, shift: number) => {
      for (const [x, d, h] of [
        [0.0, 1.3, 0.42],
        [0.34, 1.24, 0.5],
        [0.6, 0.98, 0.44],
        [0.66, 0.6, 0.36],
      ])
        for (const s of x ? sides : [1]) {
          m.addPrism(
            s * (x - shift * 0.6),
            y + (dy * h) / 2,
            z + d - shift,
            4,
            dy > 0 ? 0 : 0.1,
            dy > 0 ? 0.1 : 0,
            h,
            p.bone
          );
        }
    };
    fangs(lid, -0.03, -1, 0, 0.03);
    const mouth = part('popTurret', 0, 0.26);
    mouth.addPrism(0, 0.05, 0, 8, 0.52, 0.62, 0.14, p.gold);
    mouth.addPrism(0, 0.13, 0, 8, 0.42, 0.48, 0.05, p.violet);
    for (const s of sides) {
      const jaw = part(s < 0 ? 'barrelL' : 'barrelR', s * 0.48, 0.075, 0, 'popTurret');
      const hook = new MeshBuilder();
      for (const [z, h] of [
        [-0.34, 0.62],
        [0.06, 0.78],
        [0.44, 0.66],
      ])
        tusk(
          hook,
          [
            [0, 0.12, 0.22, 0.18, z],
            [h * 0.5, 0.2, 0.19, 0.13, z],
            [h, -0.04, 0, 0.03, z],
          ],
          p.white,
          p.violet,
          undefined,
          1
        );
      jaw.merge(hook, 0, 0, 0, 0, s * quarter);
    }
    gem(mouth, p.violetGlass, [0, 0.12, 0], [0, 0.86, 0], 0.27, { belly: 0.24, shoulder: 0.5 });
    return finish();
  }

  function superweapon() {
    const { body, part, finish } = structure(ctx, p, 'superweapon', 5, 4);
    dais(body, p, 3.72, 0.97);
    dais(body, p, 2.01, 1.57, 0.97, p.gold);
    // Four towering bone claws curve in over the lens.
    const optic = new MeshBuilder();
    rib(
      optic,
      [
        [0.21, 3.7, 1.5, 1.4],
        [1.0, 3.42, 1.32, 1.3],
        [1.6, 2.86, 1.06, 0.9],
      ],
      p.team,
      p.steel
    );
    tusk(
      optic,
      [
        [0.9, 3.2, 1.14, 1.05],
        [2.2, 3.22, 1.0, 0.8],
        [3.6, 2.7, 0.76, 0.58],
        [4.6, 1.94, 0.5, 0.4],
        [5.35, 0.98, 0, 0.08],
      ],
      p.white,
      p.violetGlass.mid,
      p.team
    );
    for (const y of [1.7, 1.98]) optic.addBeveledBox(0, y, 3.1, 1.24, 0.16, 1.1, 0.05, p.gold);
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
        p.white,
        p.steel,
        p.team
      );
      pack.addPrism(0, 1.43, 2.73, 6, 0.38, 0.48, 0.16, p.gold);
      for (const s of sides) {
        pack.addPipe(
          [
            [0.41 * s, 0.49, 3.18],
            [0.47 * s, 0.813, 2.82],
            [0.36 * s, 1.18, 2.12],
            [0.27 * s, 1.51, 1.73],
          ],
          0.1,
          6,
          p.gold
        );
      }
      gem(pack, p.cyanGlass, [0, 1.46, 2.74], [0, 2.4, 2.74], 0.34);
      part('capBank' + i).merge(pack, 0, 0, 0, 0, a);
    }
    const swivel = part('turret', 0, 1.58);
    swivel.addPrism(0, 0, 0, 12, 1.28, 1.45, 0.27, p.white);
    swivel.addPrism(0, 0.155, 0, 12, 1.19, 1.22, 0.091, p.cyan);
    ring(swivel, 1.38, 0.17, 0.066, p.gold, 12);
    const cradle = part('elevationCradle', 0, 0.33, 0, 'turret');
    for (const s of sides) cradle.addPrism(0.81 * s, 0, 0, 8, 0.34, 0.34, 0.26, { ...p.gold, axis: 'x' });
    // At full elevation the crystal stands vertical. Its ring and luminous shaft recoil together.
    const lens = part('recoilSled', 0, 0, 0, 'elevationCradle');
    const shard = new MeshBuilder();
    gem(shard, p.violetGlass, [0, 0.4, 0], [0, 3.3, 0], 0.72, { belly: 0.3, shoulder: 0.6, neck: 0.84, base: 0.4 });
    shard.addPrism(0, 0.3, 0, 8, 0.4, 0.34, 0.9, p.white);
    halo(shard, p, 0.86, 0.62);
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
