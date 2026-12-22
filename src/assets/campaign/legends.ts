import {
  Workshop,
  paint,
  hull,
  ink,
  iron,
  porcelain,
  brass,
  amber,
  light,
  primary,
  mint,
  glass,
  steel,
  type Paint,
} from '../environment/workshop.js';
import type { CpuMesh, ModelMap, Vec3Tuple } from '../models.js';
import { Cuticle, C } from '../units/chitin/anatomy.js';
import { buildMachinePerson } from './machinePeople.js';
import { LEGENDS } from '../../game/legendRoster.js';
import type { FactionId } from '../../game/types.js';

const violet = paint([0.59, 0.33, 0.97], 0.4),
  pearl = paint([0.79, 0.93, 1], 0.12),
  citrine = paint([0.75, 1, 0.23], 0.64);
function halo(w: Workshop, y: number, r: number, color: Paint) {
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    w.box(Math.sin(a) * r, y, Math.cos(a) * r, r * 0.42, 0.065, 0.11, i % 3 === 0 ? light : color, a);
  }
}
// Assemble one mesh on the field. The story renderer mounts these same pieces
// on separate pivots to let Pell turn, fold her fins and switch off her link.
export const courierParts = {
  hull(w: Workshop) {
    w.drum(0, 0.82, 0, 0.53, 1.22, hull, 6, 0.12);
  },
  head(w: Workshop) {
    w.drum(0, 1.57, 0.21, 0.3, 0.45, pearl, 6, 0.38);
    w.box(0, 1.57, 0.55, 0.49, 0.13, 0.09, violet);
  },
  fin(w: Workshop, s: number, i: number) {
    const a = s * (0.48 + i * 0.39);
    const x = s * (0.62 + i * 0.25);
    w.box(x, 1.29 - i * 0.145, -i * 0.26, 0.25, 2.13 - i * 0.28, 0.16, i === 1 ? glass : violet, 0.15 * s, -a, -0.35);
    w.box(x, 1.3 - i * 0.145, 0.1 - i * 0.26, 0.065, 2.02 - i * 0.28, 0.04, pearl, 0.15 * s, -a, -0.35);
  },
  relay(w: Workshop) {
    w.box(0, 0.84, 0.72, 0.97, 0.28, 0.21, brass);
  },
  lamp(w: Workshop, i: number, alt: boolean) {
    w.box(i * 0.16, 0.87, 0.85, 0.058, alt ? 0.1 : 0.13 + 0.07 * Math.cos(i * 2), 0.06, mint);
  },
};

function courier(w: Workshop, alt: boolean) {
  courierParts.hull(w);
  courierParts.head(w);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) courierParts.fin(w, s, i);
    w.beam([0, 1.09, 0.19], [0.45 * s, 0.72, 0.77], 0.18, iron);
  }
  courierParts.relay(w);
  for (let i = -2; i <= 2; i++) courierParts.lamp(w, i, alt);
}
// Tik's feet and tools share a set of rest coordinates in the game and on
// the soundstage. The first pair are reading claws, separate from her six
// walking legs. Every moving piece is built about its own joint.
export function keeperLimb(side: number, row: number) {
  const hip: Vec3Tuple = [side * 0.314, 0.896, row * 0.286 - 0.054];
  const knee: Vec3Tuple = [side * 0.99, 1.252, row * 0.7 - 0.055];
  const toe: Vec3Tuple = [side * 1.31, 0, row * 1.092 - 0.054];
  return { hip, knee, toe };
}

function keeper(w: Workshop, alt: boolean, key: string) {
  const shell = new Cuticle();
  shell.sac(0, 0.919, -0.215, 0.49, 0.317, 0.867, C.throat, C.plate, 12);
  shell.stem(
    [
      [0, 0.92, 0.13, 0.236],
      [0, 1.025, 0.374, 0.185],
      [0, 1.188, 0.521, 0.172],
    ],
    [C.seam, C.horn],
    8
  );
  for (let i = 0; i < 5; i++) {
    const z = 0.26 - i * 0.247,
      v = 1 - i * 0.057;
    shell.scute(0, 1.095 + 0.081 * Math.sin(0.92 * i), z, 0.532 * v, 0.229, 0.319, C.ridge, C.plate);
    for (const d of [-1, 1]) {
      shell.sac(d * 0.386 * v, 0.992, z, 0.124, 0.108, 0.132, C.shell, C.horn, 8);
      shell.sac(d * 0.476 * v, 1.009, z, 0.043, 0.048, 0.054, C.gum, C.gold, 6);
    }
  }
  w.merge(shell);
  // Preserve the two mementos and their silhouettes above the back plates.
  if (alt) for (const x of [-0.24, 0, 0.24]) w.drum(x, 1.39, -0.47, 0.13, 0.45, light, 6, 0.17);
  else
    for (let i = 0; i < 4; i++) {
      const y = 1.39 - i * 0.049,
        z = -0.16 - i * 0.24;
      w.box(0, y, z, 0.935 - i * 0.121, 0.127, 0.277, i === 0 ? citrine : steel, 0, 0, -0.24);
      w.box(0, y + 0.065, z, 0.765 - i * 0.098, 0.041, 0.122, hull, 0, 0, -0.24);
    }
  const model = w.model(key);
  function piece(role: string, pivot: Vec3Tuple, m: Cuticle) {
    model.parts[role] = { mesh: m.build(), pivot, parent: null };
  }
  const head = new Cuticle();
  head.sac(0, 0, 0, 0.384, 0.282, 0.349, C.seam, C.shell, 12);
  head.scute(0, 0.105, -0.073, 0.417, 0.229, 0.336, C.ridge, C.plate);
  head.sac(0, -0.138, 0.239, 0.134, 0.063, 0.089, C.throat, C.gum, 8);
  for (const d of [-1, 1]) {
    const suffix = d === 1 ? 'R' : 'L';
    head.sac(d * 0.206, 0.031, 0.251, 0.171, 0.139, 0.088, C.throat, C.shell, 10);
    head.scale(d * 0.307, -0.13, -0.151, d * 1.044, 0.135, 0.327, 0.143, C.shell, C.plate);
    const eye = new Cuticle();
    eye.sac(0, 0, 0, 0.144, 0.103, 0.067, C.acid, C.lime, 12);
    eye.sac(-0.018 * d, 0, 0.056, 0.027, 0.061, 0.02, C.seam, C.throat, 8);
    eye.sac(-0.042, 0.034, 0.062, 0.025, 0.023, 0.012, C.glint, C.gleam, 7);
    piece('tikEye' + suffix, [d * 0.206, 1.281, 0.917], eye);
    const feeler = new Cuticle();
    feeler.stem(
      [
        [0, 0, 0, 0.036],
        [d * 0.085, 0.22, 0.071, 0.023],
        [d * 0.279, 0.525, 0.237, 0.014],
      ],
      [C.horn, C.gold],
      6
    );
    feeler.sac(d * 0.279, 0.529, 0.237, 0.068, 0.078, 0.061, C.gold, C.sun, 10);
    feeler.sac(d * 0.274, 0.566, 0.288, 0.031, 0.029, 0.024, C.sun, C.gleam, 6);
    piece('tikFeeler' + suffix, [d * 0.162, 1.449, 0.63], feeler);
    const jaw = new Cuticle();
    jaw.stem(
      [
        [0, 0, 0, 0.066],
        [0.049 * d, -0.067, 0.127, 0.055],
        [0.012 * d, -0.094, 0.203, 0.036],
        [-0.066 * d, -0.115, 0.266, 0],
      ],
      [C.plate, C.horn, C.ivory],
      7
    );
    piece('tikJaw' + suffix, [d * 0.132, 1.126, 0.883], jaw);
    const arm = new Cuticle();
    arm.stem(
      [
        [0, 0, 0, 0.071],
        [0.144 * d, -0.127, 0.211, 0.09],
        [0.167 * d, -0.232, 0.328, 0.073],
      ],
      [C.seam, C.plate],
      7
    );
    arm.sac(0.167 * d, -0.232, 0.328, 0.095, 0.088, 0.081, C.horn, C.bone, 8);
    piece('tikArm' + suffix, [d * 0.246, 0.91, 0.324], arm);
    const claw = new Cuticle();
    claw.stem(
      [
        [0, 0, 0, 0.076],
        [-d * 0.027, -0.046, 0.198, 0.084],
        [-d * 0.114, -0.032, 0.359, 0.054],
        [-d * 0.233, 0.069, 0.464, 0],
      ],
      [C.plate, C.ridge, C.ivory],
      7
    );
    for (let j = 0; j < 3; j++)
      claw.thorn(-d * (0.052 + 0.029 * j), -0.021, 0.231 + j * 0.055, 0.025, -d * 0.033, 0.092, 0.047, C.bone);
    piece('tikClaw' + suffix, [d * 0.413, 0.678, 0.652], claw);
    for (let j = -1; j <= 1; j++) {
      const { hip, knee, toe } = keeperLimb(d, j);
      const leg = suffix + (j + 1);
      const a = new Cuticle();
      const x = knee[0] - hip[0],
        y = knee[1] - hip[1],
        z = knee[2] - hip[2];
      a.stem(
        [
          [0, 0, 0, 0.091],
          [x * 0.392, y * 0.46, z * 0.385, 0.128],
          [x * 0.873, y * 0.926, z * 0.887, 0.081],
          [x, y, z, 0.069],
        ],
        [C.shell, C.plate, C.horn],
        7
      );
      a.sac(x, y, z, 0.129, 0.138, 0.119, C.horn, C.lime, 10);
      a.sac(x + 0.095 * d, y, z, 0.062, 0.077, 0.067, C.shell, C.bone, 7);
      piece('tikHip' + leg, hip, a);
      const b = new Cuticle();
      const dx = toe[0] - knee[0],
        dy = toe[1] - knee[1],
        dz = toe[2] - knee[2];
      b.stem(
        [
          [0, 0, 0, 0.088],
          [dx * 0.34, dy * 0.244, dz * 0.296, 0.091],
          [dx * 0.956, dy * 0.811, dz * 0.81, 0.043],
          [dx, dy * 0.931, dz * 0.929, 0.055],
          [dx, dy, dz, 0],
        ],
        [C.plate, C.seam, C.horn, C.ivory],
        7
      );
      b.thorn(dx * 0.972, dy * 0.862, dz * 0.87, 0.032, -d * 0.022, -0.103, -0.076, C.bone);
      piece('tikLeg' + leg, knee, b);
    }
  }
  piece('tikHead', [0, 1.25, 0.624], head);
  return model;
}
// June uses the same porcelain inspection body in the field and in the
// campaign. Separate castings let the visor look down and the manipulators
// write, lift a telephone or exchange a document at arm's length.
export const directorParts = {
  chassis(w: Workshop, alt: boolean) {
    w.drum(0, 0.32, 0, 0.684, 0.173, iron, 24, 0.616);
    w.drum(0, 0.433, 0, 0.64, 0.063, brass, 24, 0.682);
    w.drum(0, 0.947, 0, 0.396, 0.969, porcelain, 24, 0.633);
    w.drum(0, 1.474, 0, 0.327, 0.096, hull, 24, 0.397);
    w.drum(0, 1.563, 0, 0.252, 0.097, brass, 20, 0.323);
    w.drum(0, 1.625, 0, 0.209, 0.098, iron, 20);
    for (let i = 0; i < 12; i++) {
      const a = (Math.PI * i) / 6;
      w.beam(
        [0.638 * Math.sin(a), 0.461, 0.638 * Math.cos(a)],
        [0.401 * Math.sin(a), 1.431, 0.401 * Math.cos(a)],
        0.022,
        brass
      );
      w.box(0.636 * Math.sin(a), 0.515, 0.636 * Math.cos(a), 0.097, 0.131, 0.031, hull, a, 0, -0.189);
    }
    for (const s of [-1, 1]) {
      w.addCylinder(0.532 * s, 1.33, 0.041, 0.147, 0.147, 0.314, 16, { ...iron, axis: 'x' });
      w.addCylinder(0.623 * s, 1.33, 0.041, 0.117, 0.117, 0.147, 16, { ...brass, axis: 'x' });
      w.box(s * 0.79, 1.54, -0.258, 0.26, 1.29, 0.17, porcelain, 0, -s * 0.68);
      w.box(s * 0.79, 1.54, -0.158, 0.054, 1.27, 0.036, brass, 0, -s * 0.68);
      for (let j = 0; j < 4; j++) {
        const x = s * (0.98 + j * 0.15),
          y = 1.69 - j * 0.19;
        w.box(x, y, -0.29, 0.112, 0.76, 0.129, brass, 0, -s * 0.68);
        w.box(x, y, -0.216, 0.036, 0.593, 0.022, light, 0, -s * 0.68);
      }
    }
    for (let i = -1; i <= 1; i++) {
      w.box(i * 0.22, 0.712, 0.572 - 0.03 * Math.abs(i), 0.161, 0.317, 0.086, ink, i * 0.332, 0, -0.182);
      w.box(
        i * 0.227,
        0.712,
        0.624 - 0.033 * Math.abs(i),
        0.091,
        0.234,
        0.043,
        alt ? amber : mint,
        i * 0.332,
        0,
        -0.182
      );
    }
    halo(w, 0.32, 0.79, primary);
  },
  optics(w: Workshop) {
    w.drum(0, -0.084, 0, 0.36, 0.228, brass, 24, 0.216);
    w.drum(0, 0.098, 0, 0.341, 0.136, brass, 24, 0.36);
    w.drum(0, 0.192, 0, 0.231, 0.057, porcelain, 24, 0.343);
    w.drum(0, 0.234, 0, 0.158, 0.031, brass, 20, 0.238);
    w.course(0, -0.149, 0.273, 0.496, 0.341, 0.231, 0.061, pearl);
    w.course(0, -0.083, 0.349, 0.422, 0.198, 0.144, 0.034, ink);
    w.box(0, 0.039, 0.425, 0.294, 0.036, 0.016, light);
    for (const s of [-1, 1]) {
      w.addCylinder(s * 0.329, 0.035, 0, 0.103, 0.103, 0.083, 16, { ...iron, axis: 'x' });
      w.addCylinder(s * 0.371, 0.035, 0, 0.067, 0.067, 0.036, 16, { ...brass, axis: 'x' });
      w.box(s * 0.181, -0.127, 0.385, 0.039, 0.044, 0.037, brass);
    }
    halo(w, 0.43, 0.67, brass);
  },
  // Centreline +Z, pivot at the proximal bearing. The bright rings
  // articulate inside a darker telescopic jacket.
  link(w: Workshop, forearm: boolean) {
    const r = forearm ? 0.128 : 0.156;
    const band = (z: number, length: number, near: number, far: number, m: Paint) => {
      w.addCylinder(0, 0, z, far * r, near * r, length, 16, { ...m, axis: 'z' });
    };
    band(0.11, 0.22, 0.72, 0.91, iron);
    band(0.19, 0.069, 1, 1, brass);
    band(0.447, 0.482, 0.981, 0.807, forearm ? pearl : porcelain);
    band(0.69, 0.05, 0.829, 0.829, brass);
    band(0.795, 0.172, 0.628, 0.628, steel);
    band(0.914, 0.132, 0.61, 0.51, ink);
    for (const s of [-1, 1]) w.box(s * r * 0.893, 0, 0.369, 0.029, 0.086, 0.232, hull, 0, -s * 0.054);
  },
};

function director(w: Workshop, alt: boolean) {
  directorParts.chassis(w, alt);
  const head = new Workshop();
  directorParts.optics(head);
  w.merge(head, 0, 1.82, 0);
  for (const side of [-1, 1]) {
    const upper = new Workshop(),
      lower = new Workshop();
    directorParts.link(upper, false);
    directorParts.link(lower, true);
    const x = 0.69 * side;
    w.merge(upper, { pos: [x, 1.33, 0.045], rot: [1.373, 0, 0], scale: [1, 1, 0.531] });
    w.addCylinder(x, 0.817, 0.151, 0.129, 0.129, 0.261, 16, { ...brass, axis: 'x' });
    w.merge(lower, { pos: [x, 0.817, 0.151], rot: [0.436, 0, 0], scale: [1, 1, 0.501] });
    w.course(x, 0.523, 0.62, 0.212, 0.17, 0.233, 0.043, iron);
    for (let n = -1; n <= 1; n++) w.box(x + n * 0.067, 0.587, 0.768, 0.052, 0.093, 0.131, brass, 0, 0, 0.21);
  }
}
export function createLegendModels() {
  const models: ModelMap<CpuMesh> = {};
  const shapes = { glassbone: courier, aurelia: director };
  for (const id of Object.keys(LEGENDS) as FactionId[])
    for (const style of ['first', 'second'])
      for (const awake of [0, 1]) {
        const w = new Workshop(),
          key = 'legend_' + id + '_' + style + '_' + awake;
        const worker = id === 'ironbloom' || id === 'rustborn';
        if (!worker && id !== 'chitin') shapes[id](w, style === 'second');
        if (awake) {
          halo(w, 0.16, 1.51, amber);
          w.drum(0, worker ? 3.25 : 2.77, 0, 0.246, 0.43, primary, 5, 0.01);
          w.drum(0, worker ? 3.57 : 3.09, 0, 0.01, 0.21, light, 5, 0.246);
        }
        models[key] =
          id === 'chitin'
            ? keeper(w, style === 'second', key)
            : worker
              ? buildMachinePerson(key, id === 'rustborn', style === 'second', w)
              : w.model(key);
      }
  for (const id of ['mirror', 'shell', 'heart']) {
    const w = new Workshop(),
      key = 'legend_' + id;
    w.drum(0, 0.16, 0, 0.44, 0.3, iron, 6, 0.67);
    if (id === 'mirror') {
      w.box(0, 1, 0, 0.96, 1.44, 0.12, violet);
      w.box(0, 1, 0.09, 0.78, 1.25, 0.08, pearl);
    } else {
      w.drum(0, 0.78, 0, 0.18, 1, citrine, 7, 0.43);
      if (id === 'heart') halo(w, 0.63, 0.9, mint);
    }
    models[key] = w.model(key);
  }
  return models;
}
