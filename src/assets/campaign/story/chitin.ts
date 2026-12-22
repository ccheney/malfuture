import { VERTEX_STRIDE, SPIN_PART } from '../../../engine/meshBuilder.js';
import { chitinWorks } from '../homes/chitin.js';
import { C } from '../../buildings/chitin/palette.js';
import { Cuticle, sides } from '../../units/chitin/anatomy.js';
import {
  amber,
  brass,
  copper,
  glass,
  ink,
  install,
  iron,
  paint,
  porcelain,
  steel,
  Workshop,
} from '../../environment/workshop.js';
import type { MaterialDef, ModelMap } from '../../models.js';

// Cuticle's swept spines and overlapping plates are the same ones used by
// the playable brood. The film puppets split at the actual joints so they
// can hold a spoon, curl a foot or sever a strand in close-up.
const tone = (color: MaterialDef['color'], emissive = 0): MaterialDef => ({
  color,
  emissive,
  factionMask: 0,
  specHatch: 0.22,
});
const jade = tone([0.105, 0.32, 0.26]),
  fern = tone([0.36, 0.55, 0.25]),
  gold = tone([0.94, 0.6, 0.14], 0.22),
  pearl = tone([0.94, 0.9, 0.78], 0.08),
  coal = tone([0.045, 0.04, 0.09]),
  plum = tone([0.24, 0.13, 0.37]),
  ice = tone([0.56, 0.89, 1], 0.58),
  rust = tone([0.58, 0.25, 0.096]),
  red = tone([0.81, 0.095, 0.065]),
  ochre = tone([0.99, 0.57, 0.22]),
  skin = tone([0.72, 0.37, 0.22]),
  warmSkin = tone([0.85, 0.54, 0.34], 0.06),
  silver = tone([0.84, 0.95, 1], 0.34),
  honey = tone([0.86, 0.62, 0.32]),
  charcoal = tone([0.19, 0.105, 0.076]),
  metal = tone([0.49, 0.58, 0.63]),
  slateCloth: MaterialDef = { color: [0.21, 0.27, 0.35], emissive: 0, factionMask: 0, specHatch: 0.04 };
type Recipe = (m: Cuticle, w: Workshop) => void;

function cast(make: Recipe) {
  return (w: Workshop) => {
    const m = new Cuticle();
    make(m, w);
    w.merge(m);
  };
}

function faces(m: Cuticle) {
  m.sac(0, 0, 0, 0.37, 0.31, 0.34, C.seam, plum, 10);
  m.scute(0, 0.13, -0.09, 0.42, 0.24, 0.36, plum, plum);
  for (const d of sides) {
    m.sac(d * 0.21, 0.046, 0.221, 0.158, 0.132, 0.101, coal, coal, 8);
    m.scale(d * 0.31, -0.12, -0.14, d * 0.92, 0.14, 0.3, 0.15, plum, C.plate);
    for (let i = 0; i < 3; i++)
      m.thorn(d * (0.18 + i * 0.054), 0.24 - i * 0.04, -0.11, 0.045, d * 0.08, 0.16, -0.17, C.horn);
  }
  m.sac(0, -0.13, 0.27, 0.17, 0.071, 0.096, coal, C.throat, 6);
}
function shell(m: Cuticle) {
  m.sac(0, -0.02, -0.25, 0.72, 0.32, 0.92, C.throat, plum, 8);
  for (let i = 0; i < 5; i++) {
    const z = 0.33 - i * 0.284,
      v = 1 - i * 0.075;
    m.scute(0, 0.17 + Math.sin(i * 0.8) * 0.093, z, 0.91 * v, 0.34, 0.38, i % 2 ? C.plate : C.ridge, plum);
    for (const d of sides) {
      m.sac(d * 0.48 * v, 0.026, z, 0.075, 0.086, 0.135, C.horn, i === 0 ? C.gold : C.bone, 5);
      m.scale(d * 0.49, -0.18, z, d * 1.52, 0.27, 0.53, 0.33, plum, C.plate);
    }
  }
  m.sac(0, 0.4, -0.19, 0.906, 0.53, 1.03, plum, C.plate, 12);
  m.scute(0, 0.62, 0.08, 0.963, 0.37, 0.867, C.ridge, plum);
  for (const d of sides) {
    m.stem(
      [
        [0, 0.78, 0.77, 0.01],
        [0.47 * d, 0.87, 0.27, 0.017],
        [0.68 * d, 0.79, -0.35, 0.01],
        [0.81 * d, 0.52, -0.86, 0],
      ],
      C.horn
    );
    for (let i = 0; i < 3; i++)
      m.sac(d * (0.17 + i * 0.12), 0.941 - i * 0.048, -0.34, 0.043, 0.043, 0.055, C.horn, gold, 5);
  }
}

function larva(m: Cuticle, old: boolean) {
  const back = old ? jade : C.ivory,
    edge = old ? fern : pearl;
  for (let i = 0; i < 5; i++) {
    const z = 0.22 - 0.21 * i,
      r = 0.23 + Math.sin(i * 0.92) * 0.085;
    m.sac(0, r + 0.055, z, r, r, 0.21, old ? jade : C.bone, edge, 6);
    m.scute(0, r * 1.34, z, r * 1.17, 0.86 * r, 0.22, edge, back);
    for (const d of sides)
      m.stem(
        [
          [d * 0.15, 0.27, z, 0.066],
          [d * (r + 0.05), 0.18, z + 0.04, 0.055],
          [d * (r + 0.12), 0.01, z + 0.1, 0.014],
        ],
        back
      );
  }
  m.sac(0, 0.33, 0.38, 0.283, 0.268, 0.26, back, edge, 8);
  for (const d of sides) {
    m.sac(d * 0.128, 0.36, 0.595, 0.071, 0.082, 0.059, coal, old ? gold : coal, 6);
    m.sac(d * 0.123, 0.397, 0.635, 0.02, 0.017, 0.019, C.glint, C.gleam, 5);
    const y = old && d === 1 ? 0.15 : 0;
    m.stem(
      [
        [d * 0.068, 0.53, 0.41, 0.029],
        [d * 0.1, 0.74 - y, 0.47, 0.022],
        [d * 0.21, 0.8 - y, 0.53, 0.019],
        [d * 0.26, 0.73 - y, 0.54, 0.016],
        [d * 0.195, 0.71 - y, 0.54, 0.009],
      ],
      back
    );
    m.thorn(d * 0.065, 0.259, 0.59, 0.032, d * 0.059, -0.061, 0.054, C.horn);
  }
}
function greatHead(m: Cuticle) {
  m.sac(0, 0, 0, 1.51, 1.21, 1.37, jade, fern, 12);
  for (const d of sides) {
    m.sac(d * 0.715, 0, 0.89, 0.658, 0.59, 0.46, coal, jade, 11);
    for (let i = 0; i < 4; i++)
      m.scale(d * (1.08 - i * 0.07), -0.87 + i * 0.32, -0.38 - i * 0.17, 1.25 * d, 0.61, 0.95, 0.77, jade, fern);
    m.stem(
      [
        [d * 0.47, -0.55, 0.95, 0.22],
        [d * 0.58, -0.99, 1.09, 0.16],
        [d * 0.27, -1.42, 1.21, 0],
      ],
      [jade, C.bone],
      6
    );
  }
  for (let i = 0; i < 4; i++) m.scute(0, 0.36 + i * 0.216, 0.62 - i * 0.37, 1.58 - i * 0.162, 0.68, 0.83, fern, jade);
  m.scale(0, -0.46, 0.8, 0, 0.367, 1.21, 0.79, jade, fern);
}
function crest(m: Cuticle) {
  for (let i = -10; i <= 10; i++) {
    const a = i * 0.14,
      x = Math.sin(a),
      y = Math.cos(a),
      r = 3.58 + 0.2 * Math.cos(5 * i);
    m.stem(
      [
        [0.39 * x, 0.41 * y, 0.08, 0.079],
        [1.3 * x, 1.5 * y, -0.24, 0.058],
        [2.62 * x, 2.9 * y, -0.34, 0.03],
        [r * x, r * y, 0.24, 0.02],
      ],
      [rust, gold, C.gold],
      5
    );
    m.sac(r * x, r * y, 0.24, 0.059, 0.083, 0.067, gold, C.sun, 6);
  }
}
function segment(m: Cuticle) {
  m.sac(0, 0, 0, 1.41, 1.25, 1.37, jade, fern, 10);
  m.scute(0, 0.68, 0, 1.63, 0.93, 1.35, fern, jade);
  for (const d of sides) {
    m.scale(0.71 * d, -0.98, 0.04, d * 1.38, 1.08, 1.97, 0.93, jade, fern);
    m.stem(
      [
        [0.12 * d, 1.49, 0.16, 0.025],
        [0.99 * d, 1.14, 0.22, 0.032],
        [1.54 * d, 0.49, 0.11, 0.017],
        [1.53 * d, -0.16, 0.07, 0],
      ],
      gold,
      4
    );
    for (let j = 0; j < 3; j++)
      m.sac(d * (1.37 - 0.065 * j), 0.46 + 0.23 * j, 0.48, 0.093, 0.14, 0.076, rust, C.gold, 5);
    m.hook(d * 0.87, -0.31, 0.54, d * 1.55, 0.19, -0.97, 0.42, jade, fern);
  }
}
function toe(m: Cuticle) {
  const path: [number, number, number, number][] = [];
  for (let i = 0; i < 12; i++) {
    const a = i * 0.48,
      r = 1.56 - i * 0.109;
    const x = -Math.cos(a) * r,
      y = 1.18 - Math.sin(a) * r;
    path.push([x, y, 0, i === 11 ? 0 : 0.64 - i * 0.049]);
    if (i < 8) m.sac(x, y, 0, 0.69 - i * 0.044, 0.68 - i * 0.042, 0.84 - i * 0.042, jade, fern, 7);
  }
  m.stem(path, [jade, jade, fern, fern, fern, fern, jade, jade, gold], 7);
}
function castMembers(add: (key: string, build: Recipe) => void) {
  add('oracle', shell);
  add('queen', faces);
  add('citron', (m) => {
    m.sac(0, 0, 0, 0.145, 0.103, 0.085, C.gold, C.sun, 9);
    m.sac(0, 0, 0.076, 0.032, 0.059, 0.012, C.throat, coal, 7);
    m.sac(-0.047, 0.038, 0.073, 0.026, 0.024, 0.014, C.gleam, C.gleam, 5);
  });
  add('whiteLeg', (m) =>
    m.stem(
      [
        [0, 0, 0, 0.102],
        [0, -0.14, 0.36, 0.082],
        [0, -0.055, 0.81, 0.067],
        [0, 0.02, 1, 0],
      ],
      [C.bone, pearl, C.ivory],
      6
    )
  );
  add('brood', (m) => larva(m, false));
  add('aunt', (m) => larva(m, true));
  add('mother', greatHead);
  add('fan', crest);
  add('scale', segment);
  add('foot', toe);
  add('eye', (m) => {
    m.sac(0, 0, 0, 0.539, 0.451, 0.353, pearl, C.sun, 14);
    m.sac(0, 0, 0.337, 0.087, 0.169, 0.039, jade, coal, 8);
    m.sac(-0.091, 0.12, 0.313, 0.054, 0.065, 0.035, C.gleam, C.gleam, 6);
  });
  add('mouth', (m) => {
    m.sac(0, 0, -2.65, 2.24, 2.24, 0.68, coal, C.throat, 12);
    m.sac(0, 0, -2.42, 0.78, 0.78, 0.26, C.throat, C.gold, 10);
    for (let j = 0; j < 12; j++) {
      const a = (j * Math.PI) / 6;
      const cx = Math.sin(a),
        cy = Math.cos(a);
      m.sac(cx * 3.52, cy * 3.52, -1.12, 1.04, 1.04, 1.56, jade, fern, 8);
      m.scute(cx * 3.24, cy * 3.24, -0.44, 0.92, 0.92, 0.86, fern, jade);
    }
    for (let i = 0; i < 6; i++) m.lip(0, 0, -0.43 * i, 2.79 - i * 0.24, i === 5 ? C.gold : C.throat, 14);
    for (let j = 0; j < 18; j++) {
      const a = (j * Math.PI) / 9;
      m.thorn(2.16 * Math.sin(a), 2.16 * Math.cos(a), 0, 0.15, -0.42 * Math.sin(a), -0.42 * Math.cos(a), 0.57, fern);
    }
  });
}

// Grip centre is the origin. Four fingers pass under the webbing and
// curl back over the edge opposite the thumb. The cuff is the wrist pivot.
function clasp(m: Cuticle, d: number) {
  m.sac(0.069 * d, -0.006, -0.004, 0.053, 0.076, 0.048, skin, ochre, 14);
  m.stem(
    [
      [0.086 * d, 0, -0.008, 0.046],
      [0.109 * d, 0, 0, 0.049],
      [0.134 * d, 0, 0, 0.052],
    ],
    skin,
    12
  );
  for (let j = 0; j < 4; j++) {
    const y = 0.041 - j * 0.03,
      r = 0.0148 - (j === 3 ? 0.002 : 0),
      bend = j === 3 ? 0.049 : 0.057;
    m.stem(
      [
        [d * 0.069, y, -0.027, r * 1.43],
        [d * 0.021, y + 0.004, -0.032, r * 1.11],
        [-0.031 * d, y, -0.031, r],
        [-d * bend, y, -0.014, r],
        [-d * bend, y, 0.012, r],
        [-0.036 * d, y - 0.003, 0.031, r * 0.88],
        [-0.013 * d, y - 0.004, 0.031, 0.008],
      ],
      [skin, skin, skin, ochre, ochre, skin],
      9
    );
    for (const x of [-bend, 0.026]) m.sac(d * x, y, x > 0 ? -0.032 : 0, 0.016, r, 0.016, skin, skin, 9);
    m.sac(-0.024 * d, y - 0.002, 0.042, 0.011, 0.008, 0.003, ochre, C.bone, 8);
  }
  m.stem(
    [
      [0.072 * d, -0.015, 0.018, 0.027],
      [0.05 * d, 0.026, 0.043, 0.024],
      [0.017 * d, 0.051, 0.046, 0.018],
      [-0.017 * d, 0.042, 0.042, 0.016],
      [-0.023 * d, 0.038, 0.041, 0],
    ],
    [skin, skin, ochre, skin],
    10
  );
  m.sac(-0.008 * d, 0.048, 0.059, 0.012, 0.01, 0.004, ochre, C.bone, 8);
  for (let j = 0; j < 4; j++) {
    const radius = 0.064 - 0.003 * j;
    m.addPrism(d * (0.119 + 0.012 * j), 0, 0, 16, radius, radius, 0.014, {
      ...[metal, coal, gold, coal][j],
      axis: 'x',
    });
  }
}
function rigging(add: (name: string, make: Recipe) => void) {
  for (const d of sides) add(d === 1 ? 'claspR' : 'claspL', (m) => clasp(m, d));
  add('elderSleeve', (m) => {
    const cuffCloth = { ...charcoal, specHatch: 0.04 };
    m.stem(
      [
        [0, 0, 0, 0.094],
        [0, 0, 0.52, 0.084],
        [0, 0, 0.94, 0.072],
        [0, 0, 1, 0.069],
      ],
      [slateCloth, slateCloth, slateCloth],
      12
    );
    m.addPrism(0, 0, 0.96, 14, 0.075, 0.075, 0.06, { ...cuffCloth, axis: 'z' });
  });
  add('elderUpper', (m) =>
    m.stem(
      [
        [0, 0, 0, 0.046],
        [0, 0, 0.55, 0.043],
        [0, 0, 1, 0.04],
      ],
      [slateCloth, slateCloth],
      12
    )
  );
  add('elderElbow', (m) => m.sac(0, 0, 0, 0.061, 0.059, 0.061, slateCloth, slateCloth, 10));
  add('webbing', (m, w) => {
    for (let j = 0; j < 17; j++) w.addBeveledBox(0, 0.101 + j * 0.202, 0, 0.073, 0.203, 0.014, 0.001, ochre);
    for (const d of sides) {
      w.box(d * 0.032, 1.718, 0, 0.006, 3.43, 0.016, rust);
      for (let i = 0; i < 46; i++) w.plate(d * 0.024, 0.038 + i * 0.074, 0.0076, 0.002, 0.026, honey);
    }
    for (let i = 0; i < 8; i++) w.plate(0, 0.227 + i * 0.38, 0.0079, 0.036, 0.009, charcoal);
    w.addBeveledBox(0, 0.063, 0.011, 0.074, 0.134, 0.013, 0.004, rust);
    for (const d of sides) w.beam([-0.027, 0.019 + d * 0.004, 0.018], [0.027, 0.086 + d * 0.004, 0.018], 0.003, honey);
    w.addCylinder(0, 0.112, 0.019, 0.012, 0.012, 0.004, 12, { ...brass, axis: 'z' });
  });
  add('weight', (m, w) => {
    m.stem(
      [
        [-0.061, -0.164, 0, 0.022],
        [-0.061, -0.008, 0, 0.019],
        [-0.047, 0.011, 0, 0.016],
        [0.047, 0.011, 0, 0.016],
        [0.061, -0.008, 0, 0.019],
        [0.061, -0.164, 0, 0.022],
      ],
      metal,
      9
    );
    w.addCylinder(0, -0.129, 0, 0.035, 0.035, 0.172, 14, { ...ink, axis: 'x' });
    w.drum(0, -0.179, 0, 0.114, 0.106, brass, 16, 0.143);
    m.sac(0, -0.27, 0, 0.173, 0.148, 0.173, rust, gold, 20);
    for (let j = 0; j < 4; j++) m.rim(0, -0.208 - j * 0.041, 0, 0.183, 0.026, 0.021, j === 1 ? gold : metal, 24);
    w.drum(0, -0.395, 0, 0.104, 0.029, ink, 16);
  });
  add('pull', (m, w) => {
    for (const d of sides) {
      w.addCylinder(0, 0.283 * d, -0.052, 0.086, 0.089, 0.143, 16, { ...steel, axis: 'z' });
      w.addCylinder(0, 0.283 * d, 0.024, 0.061, 0.063, 0.038, 16, { ...brass, axis: 'z' });
    }
    m.stem(
      [
        [0, -0.284, 0, 0.052],
        [0, -0.284, 0.067, 0.049],
        [0, -0.244, 0.117, 0.048],
        [0, 0.244, 0.117, 0.048],
        [0, 0.284, 0.067, 0.049],
        [0, 0.284, 0, 0.052],
      ],
      gold,
      12
    );
    for (let i = -4; i <= 4; i++) w.drum(0, i * 0.048, 0.117, 0.053, 0.032, iron, 14);
  });
  add('locker', (m, w) => {
    w.addBeveledBox(0, 1.162, 0, 3.741, 2.32, 0.321, 0.044, iron);
    for (let i = -1; i <= 1; i++) {
      const x = i * 1.231;
      w.addBeveledBox(x, 1.17, 0.155, 1.19, 2.17, 0.05, 0.014, glass);
      for (const d of sides) {
        w.plate(x + d * 0.534, 1.172, 0.181, 0.008, 2.06, steel);
        w.addBeveledBox(x - 0.592, 1.166 + d * 0.74, 0.179, 0.053, 0.167, 0.046, 0.009, steel);
      }
      for (let j = 0; j < 5; j++) {
        w.plate(x, 2.099 - j * 0.053, 0.182, 0.656, 0.038, ink);
        w.box(x, 2.11 - j * 0.053, 0.19, 0.664, 0.014, 0.031, steel, 0, 0, 0.26);
      }
      w.addBeveledBox(x + 0.428, 1.138, 0.199, 0.098, 0.348, 0.058, 0.012, iron);
      w.addCylinder(x + 0.428, 1.242, 0.244, 0.039, 0.039, 0.064, 12, { ...brass, axis: 'z' });
      w.plate(x + 0.428, 1.092, 0.231, 0.064, 0.021, amber);
      for (let j = 0; j < 9; j++)
        m.sac(x + 0.475 * Math.cos(j * 2.26), 1.56 - 0.116 * j, 0.184, 0.008, 0.016, 0.009, metal, ice, 5);
    }
  });
}
function hand(m: Cuticle, d: number) {
  m.sac(0, -0.06, 0, 0.064, 0.089, 0.036, skin, ochre, 9);
  m.sac(d * 0.041, -0.07, 0.014, 0.035, 0.049, 0.025, skin, ochre, 7);
  for (let i = 0; i < 5; i++) {
    const thumb = i === 4,
      x = d * (i - 1.5) * 0.027,
      y = thumb ? -0.047 : 0.021;
    const tilt = thumb ? 0.044 : x * 0.29;
    const h = thumb ? 0.059 : 0.094 - 0.008 * Math.abs(i - 2);
    m.stem(
      [
        [x, y - 0.026, 0, 0.016],
        [x + tilt * 0.44, y + 0.029, 0.008, 0.014],
        [x + tilt, y + h, 0.026, 0.012],
        [x + tilt, y + h + 0.011, 0.031, 0],
      ],
      [skin, ochre, skin],
      6
    );
  }
  m.stem(
    [
      [d * 0.062, -0.08, 0.026, 0.003],
      [0, -0.027, 0.038, 0.003],
      [-d * 0.04, -0.016, 0.028, 0.002],
    ],
    rust
  );
  m.addPrism(0, -0.285, 0, 9, 0.069, 0.088, 0.35, coal);
  m.rim(0, -0.118, 0, 0.075, 0.026, 0.036, metal);
}
function elder(m: Cuticle) {
  m.sac(0, 0, 0, 0.124, 0.164, 0.132, warmSkin, ochre, 12);
  m.sac(0, -0.068, 0.051, 0.085, 0.092, 0.086, warmSkin, ochre, 9);
  m.stem(
    [
      [0, 0.033, 0.117, 0.018],
      [0, -0.05, 0.158, 0.021],
      [0, -0.059, 0.126, 0.016],
    ],
    warmSkin,
    6
  );
  m.stem(
    [
      [-0.034, -0.088, 0.132, 0.003],
      [0, -0.089, 0.141, 0.006],
      [0.032, -0.083, 0.131, 0.003],
    ],
    C.throat,
    4
  );
  m.sac(0, 0.09, -0.034, 0.139, 0.112, 0.162, metal, pearl, 16);
  m.sac(0, -0.157, 0, 0.062, 0.092, 0.068, skin, skin, 8);
  m.sac(0, -0.334, -0.055, 0.269, 0.172, 0.149, coal, plum, 9);
  m.rim(0, -0.203, -0.013, 0.13, 0.036, 0.079, metal, 12);
  for (const d of sides) {
    m.sac(d * 0.114, -0.029, 0.01, 0.026, 0.037, 0.019, skin, skin);
    m.stem(
      [
        [d * 0.028, 0.002, 0.131, 0.004],
        [d * 0.051, 0.011, 0.119, 0.006],
        [d * 0.082, 0.007, 0.095, 0.003],
      ],
      coal
    );
    m.thorn(d * 0.072, -0.004, 0.11, 0.003, d * 0.028, -0.007, -0.028, charcoal);
    for (let i = 0; i < 4; i++)
      m.sac(d * (0.062 + i * 0.017), 0.116 - 0.024 * i, 0.032, 0.038, 0.064, 0.071, metal, pearl, 7);
  }
  for (let i = 0; i < 8; i++)
    m.sac(0.123 + 0.02 * Math.sin(i * 2), -0.049 - i * 0.036, -0.089, 0.043, 0.037, 0.055, metal, pearl, 7);
}
function hood(m: Cuticle) {
  m.sac(0, 0, 0, 0.205, 0.235, 0.19, coal, plum, 10);
  for (const d of sides) {
    m.addPrism(d * 0.092, 0.017, 0.173, 10, 0.091, 0.101, 0.091, { ...rust, axis: 'z' });
    m.addPrism(d * 0.092, 0.017, 0.222, 10, 0.072, 0.072, 0.019, { ...coal, axis: 'z' });
    m.sac(d * 0.092, 0.048, 0.231, 0.041, 0.015, 0.01, metal, pearl, 6);
  }
  m.addPrism(0, -0.119, 0.197, 10, 0.08, 0.105, 0.13, { ...metal, axis: 'z' });
  for (let i = 0; i < 6; i++) m.addPrism(0, -0.119 - i * 0.041, 0.234, 8, 0.058, 0.075, 0.044, coal);
}
function mine(add: (name: string, make: Recipe) => void) {
  add('left', (m) => hand(m, 1));
  add('right', (m) => hand(m, -1));
  add('elder', elder);
  add('hood', hood);
  add('enamel', (m) => {
    m.rim(0, 0, 0, 1.2, 0.27, 0.23, coal, 28, 0.88);
    m.rim(0, 0.022, 0, 1.04, 0.096, 0.16, gold, 28, 0.744);
    m.thorn(-0.67, 0.061, -0.498, 0.043, 0.161, 0.024, 0.033, C.gleam);
  });
  add('miner', (m, w) => {
    w.drum(0, 1.03, 0, 0.27, 0.646, iron, 8, 0.193, 0.79);
    w.drum(0, 0.868, 0, 0.24, 0.099, copper);
    for (const d of sides) {
      m.stem(
        [
          [d * 0.116, 0.766, 0, 0.117],
          [d * 0.17, 0.41, 0.071, 0.102],
          [d * 0.182, 0.076, 0, 0.092],
        ],
        coal,
        7
      );
      w.course(0.184 * d, 0, 0.063, 0.214, 0.13, 0.32, 0.062, iron);
      m.stem(
        [
          [d * 0.202, 1.28, 0, 0.11],
          [d * 0.327, 1, 0.086, 0.089],
          [d * 0.185, 0.836, 0.303, 0.083],
        ],
        [rust, coal],
        6
      );
      m.sac(d * 0.189, 0.83, 0.32, 0.082, 0.08, 0.093, rust, gold);
    }
    w.box(0, 1.21, 0.209, 0.38, 0.03, 0.025, amber);
  });
  add('hook', (m) =>
    m.stem(
      [
        [0, 1.2, 0, 0.029],
        [0, 0.07, 0, 0.028],
        [0, -0.09, 0.06, 0.03],
        [0, -0.107, 0.14, 0.027],
        [0, -0.054, 0.202, 0.023],
        [0, 0.027, 0.2, 0],
      ],
      [rust, gold, gold, rust, gold],
      6
    )
  );
  add('drill', (m, w) => {
    w.drum(0, 1.38, 0, 0.68, 2.68, steel, 11, 0.06);
    for (let i = 0; i < 34; i++) {
      const a = i * 0.74,
        r = i * 0.02;
      m.sac(r * Math.cos(a), i * 0.075, r * Math.sin(a), 0.159, 0.117, 0.149, coal, metal, 6);
    }
  });
}
function utensils(add: (name: string, make: Recipe) => void) {
  add('spoon', (m) => {
    m.sac(0, 0, 0, 0.114, 0.037, 0.165, metal, pearl, 20);
    m.rim(0, 0.027, 0, 0.104, 0.014, 0.012, pearl, 24, 0.153);
    for (const d of sides)
      m.stem(
        [
          [0.014 * d, 0.068, 0.269, 0.004],
          [0.014 * d, 0.092, 0.732, 0.004],
          [0.026 * d, 0.11, 0.926, 0.004],
        ],
        gold,
        6
      );
    m.sac(0, 0.126, 0.927, 0.021, 0.007, 0.026, gold, ice, 9);
    m.sac(0, 0.03, -0.013, 0.073, 0.013, 0.1, metal, metal, 8);
    m.stem(
      [
        [0, 0, 0.122, 0.025],
        [0, 0.037, 0.22, 0.034],
        [0, 0.067, 0.74, 0.027],
        [0, 0.073, 0.93, 0.054],
        [0, 0.078, 0.983, 0],
      ],
      [metal, pearl, metal, pearl],
      7
    );
  });
  add('orb', (m, w) => {
    m.sac(0, 0, 0, 0.94, 0.59, 0.967, C.bone, pearl, 14);
    w.drum(0, 0.391, 0, 0.845, 0.27, iron, 14);
    m.rim(0, 0.544, 0, 0.84, 0.145, 0.089, gold, 14);
    w.drum(0, 0.551, 0, 0.682, 0.04, glass, 24);
    for (let j = 0; j < 24; j++) {
      const a = (j * Math.PI) / 12,
        x = Math.sin(a),
        z = Math.cos(a);
      w.drum(x * 0.756, 0.549, z * 0.756, 0.025, 0.014, j % 3 ? iron : ice, 8);
      w.box(x * 0.628, 0.577, z * 0.628, 0.012, 0.013, j % 4 ? 0.049 : 0.099, brass, a);
    }
    m.rim(0, 0.581, 0, 0.478, 0.009, 0.014, ice, 32);
    for (let j = 0; j < 9; j++)
      m.sac(
        0.91 * Math.cos(j * 0.699),
        0,
        0.91 * Math.sin(j * 0.699),
        0.056,
        0.056,
        0.056,
        j % 2 ? ice : gold,
        pearl,
        6
      );
  });
  add('egg', (m) => m.sac(0, 0, 0, 0.49, 0.62, 0.49, pearl, C.ivory, 14));
  add('moon', (m) => m.sac(0, 0, 0, 1, 1, 1, gold, C.sun, 20));
  add('fish', (m) => {
    m.sac(0, 0, 0, 0.13, 0.22, 0.44, silver, ice, 8);
    m.thorn(0, 0.16, 0.02, 0.048, 0, 0.19, -0.18, pearl);
    for (const d of sides) m.thorn(0, 0, -0.31, 0.09, 0, d * 0.24, -0.26, pearl);
  });
  add('waterOrb', (m) => {
    // Open spherical water meniscus and clinging surface droplets so the silver fish shine clearly inside.
    m.rim(0, 0, 0, 0.98, 0.022, 0.022, ice, 28);
    for (let ring = 0; ring < 3; ring++) {
      const yaw = (ring * Math.PI) / 3;
      const arc: [number, number, number, number][] = [];
      for (let i = 0; i <= 24; i++) {
        const a = (i * Math.PI * 2) / 24;
        arc.push([0.98 * Math.cos(a) * Math.cos(yaw), 0.98 * Math.sin(a), 0.98 * Math.cos(a) * Math.sin(yaw), 0.015]);
      }
      m.stem(arc, ice, 4);
    }
    for (let i = 0; i < 18; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / 18);
      const theta = i * 2.39996;
      const r = 1.03 + 0.04 * Math.sin(i * 3);
      m.sac(
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.cos(phi),
        r * Math.sin(phi) * Math.sin(theta),
        0.036,
        0.036,
        0.036,
        ice,
        silver,
        6
      );
    }
  });
  add('peel', (m) => {
    const path: [number, number, number, number][] = [];
    for (let i = 0; i <= 16; i++) path.push([0.172 * Math.sin(0.57 * i), i * 0.021, 0.172 * Math.cos(0.57 * i), 0.058]);
    m.stem(path, ochre, 5);
  });
  add('mail', (m, w) => {
    w.addBeveledBox(0, 0, 0, 1.02, 0.046, 0.657, 0.012, porcelain);
    m.addTriangle(
      [-0.492, 0.027, -0.305],
      [0, 0.027, 0.085],
      [0.492, 0.027, -0.305],
      null,
      null,
      null,
      C.ivory,
      [0, 1, 0]
    );
    for (let j = 0; j < 15; j++) w.plate(-0.45 + 0.067 * j, 0.024, 0.283, 0.034, 0.016, j % 2 ? iron : copper, true);
    w.plate(0.378, 0.028, -0.189, 0.16, 0.138, iron, true);
    w.plate(0.378, 0.03, -0.189, 0.131, 0.115, brass, true);
    m.rim(0, 0.052, 0.076, 0.081, 0.012, 0.017, rust, 18);
    for (let j = -1; j <= 1; j++) w.plate(j * 0.024, 0.045, 0.077, 0.009, 0.073 - Math.abs(j) * 0.03, brass, true);
    for (const d of sides) w.beam([0, 0.028, 0.076], [0.511 * d, 0.028, -0.309], 0.019, copper);
    w.drum(0, 0.031, 0.076, 0.089, 0.024, red);
  });
  add('snail', (m) => {
    m.sac(0, 0.228, 0, 0.585, 0.251, 1.22, jade, fern, 10);
    const whorl = new Cuticle();
    toe(whorl);
    m.merge(whorl, { pos: [0, 0.126, -0.337], rot: [0, Math.PI / 2, 0], scale: 0.53 });
    for (const d of sides) {
      m.stem(
        [
          [d * 0.19, 0.307, 0.877, 0.051],
          [d * 0.28, 0.814, 1.143, 0.029],
        ],
        fern
      );
      m.sac(d * 0.28, 0.81, 1.144, 0.085, 0.094, 0.088, coal, gold, 6);
    }
  });
}

function scenery(add: (name: string, make: Recipe) => void) {
  add('signal', (m, w) => {
    w.addBeveledBox(0, 0.426, 0, 1.37, 0.106, 1.73, 0.034, steel);
    w.addBeveledBox(0, 0.363, 0.824, 1.354, 0.107, 0.596, 0.027, iron);
    for (const d of sides) {
      w.addCylinder(0.655 * d, 0.083, -0.146, 0.162, 0.162, 0.17, 16, { ...copper, axis: 'x' });
      w.box(d * 0.711, 0.116, -0.619, 0.094, 0.123, 1.124, steel);
      for (let j = 0; j < 13; j++) w.box(d * 0.648, -0.17, -0.627 + j * 0.083, 0.052, 0.148, 0.035, ink);
      for (const y of [-0.296, 0.262])
        w.addCylinder(d * 0.533, y, 0.762, 0.041, 0.041, 0.056, 7, { ...steel, axis: 'z' });
    }
    for (let i = 0; i < 19; i++) {
      const a = (2 * Math.PI * i) / 19;
      w.addCylinder(0.416 * Math.cos(a), 0.416 * Math.sin(a), 0.96, 0.016, 0.016, 0.031, 7, { ...ink, axis: 'z' });
    }
    w.addCylinder(0.51, 0.143, 0.754, 0.044, 0.044, 0.068, 12, { ...red, axis: 'z' });
    w.addCylinder(0, 0, 1.119, 0.224, 0.234, 0.021, 24, { ...coal, axis: 'z' });
    w.addCylinder(0, 0, 1.131, 0.173, 0.186, 0.019, 24, { ...glass, axis: 'z' });
    m.sac(-0.051, 0.063, 1.147, 0.056, 0.032, 0.012, ice, C.gleam, 12);

    w.course(0, -0.38, 0, 1.27, 0.76, 1.49, 0.147, iron);
    w.addPrism(0, 0, 0.821, 14, 0.47, 0.39, 0.263, { ...brass, axis: 'z' });
    w.addPrism(0, 0, 0.98, 14, 0.396, 0.407, 0.156, { ...ink, axis: 'z' });
    w.addPrism(0, 0, 1.071, 14, 0.286, 0.33, 0.087, { ...glass, axis: 'z' });
    m.sac(-0.097, 0.107, 1.117, 0.086, 0.061, 0.031, ice, pearl);
  });
  add('basin', (m, w) => {
    for (let i = -11; i <= 11; i++) {
      w.box(i, 0, -0.5, 0.994, 0.034, 14, i === -3 || i === 3 ? jade : porcelain);
      w.box(i, 2.16, -7.57, 0.996, 4.39, 0.133, i === -3 || i === 3 ? jade : porcelain);
      w.box(0, 0.019, -0.56 + i * 0.595, 23, 0.002, 0.014, steel);
    }
    for (let i = 0; i < 8; i++) w.box(0, i * 0.521 + 0.194, -7.496, 23, 0.018, 0.013, steel);
    w.box(0, 4.35, -7.56, 23, 0.11, 0.44, glass);
    for (const d of sides) {
      m.stem(
        [
          [1.71 * d, 1.42, -7.06, 0.053],
          [1.71 * d, 4.74, -7.06, 0.049],
          [1.71 * d, 4.99, -7.36, 0.046],
          [1.71 * d, 4.83, -7.72, 0.043],
          [1.71 * d, 4.3, -7.72, 0.038],
        ],
        metal,
        8
      );
    }
    for (let i = 0; i < 6; i++) w.box(0, 1.56 + i * 0.49, -7.06, 3.44, 0.051, 0.086, steel);
  });
  add('dish', (m, w) => {
    w.drum(0, 0.1, 0, 2.46, 0.17, copper, 24);
    w.drum(0, 0.191, 0, 2.36, 0.028, brass, 24);
    m.rim(0, 0.214, 0, 2.18, 0.047, 0.009, coal, 24);
    for (let i = 0; i < 18; i++) {
      const a = (i * Math.PI) / 9;
      w.drum(2.27 * Math.cos(a), 0.215, 2.27 * Math.sin(a), 0.051, 0.062, iron, 6);
    }
  });
  add('hinge', (m, w) => {
    w.addCylinder(0, 0, 0, 0.081, 0.081, 0.658, 18, { ...iron, axis: 'x' });
    for (const d of sides) {
      w.addCylinder(d * 0.246, 0, 0, 0.101, 0.101, 0.129, 18, { ...brass, axis: 'x' });
      w.addBeveledBox(d * 0.247, -0.074, 0.096, 0.122, 0.071, 0.194, 0.016, copper);
      w.addCylinder(d * 0.335, 0, 0, 0.047, 0.047, 0.051, 10, { ...steel, axis: 'x' });
    }
  });
  add('ramp', (m, w) => {
    w.addBeveledBox(0, 0, 0, 6, 0.092, 1.82, 0.026, iron);
    for (let i = -5; i <= 5; i++) {
      w.addBeveledBox(i * 0.536, 0.041, 0, 0.524, 0.028, 1.623, 0.011, steel);
      for (const d of sides) w.drum(0.536 * i, 0.057, d * 0.719, 0.026, 0.009, brass, 8);
    }
    for (const d of sides) w.addBeveledBox(0, 0.072, d * 0.846, 6, 0.138, 0.068, 0.017, copper);
  });
  add('ceiling', (m, w) => {
    w.addBeveledBox(0, 0.361, 0, 7.461, 0.598, 4.241, 0.086, C.earth);
    for (let j = -3; j <= 3; j++) {
      w.addBeveledBox(j * 1.041, 0.107, 0, 1.024, 0.142, 4.226, 0.033, j % 2 ? C.shell : C.loam);
      for (const d of sides) w.addBeveledBox(j * 1.041, 0.019, d * 1.386, 1.041, 0.076, 0.169, 0.026, iron);
      w.addBeveledBox(j * 1.041, 0.237, 2.124, 0.949, 0.059, 0.023, 0.009, copper);
      for (let k = -1; k < 2; k++) w.drum(j * 1.041 + k * 0.361, -0.018, 1.386, 0.041, 0.044, brass, 7);
    }
  });
  add('casement', (m, w) => {
    w.addBeveledBox(0, 0, 0, 2.076, 1.472, 0.098, 0.022, iron);
    for (const d of sides) {
      w.addBeveledBox(d * 0.484, 0, 0.042, 0.896, 1.238, 0.054, 0.023, glass);
      w.addBeveledBox(0, 0.649 * d, 0.103, 2.126, 0.122, 0.224, 0.021, brass);
      w.addBeveledBox(d * 0.971, 0, 0.089, 0.094, 1.315, 0.137, 0.012, steel);
      for (let i = 0; i < 3; i++) w.box(d * 0.692, -0.132 + i * 0.113, 0.075, 0.384, 0.019, 0.011, metal, 0, 0, 0.673);
      for (let i = 0; i < 8; i++)
        w.plate(d * (0.096 + i * 0.102), -0.508, 0.072, 0.087, 0.177 + 0.109 * Math.cos(i * 2.91), iron);
    }
    w.addBeveledBox(0, 0, 0.108, 0.049, 1.293, 0.041, 0.012, brass);
  });
  add('fold', (m, w) => {
    w.addBeveledBox(0, 0, 0, 0.304, 0.024, 0.668, 0.007, honey);
    for (const d of sides) {
      w.addBeveledBox(0, 0.012, d * 0.307, 0.304, 0.004, 0.007, 0.001, rust);
      w.addBeveledBox(0, 0.014, d * 0.274, 0.304, 0.005, 0.016, 0.001, ochre);
      for (let j = -2; j <= 2; j++) w.drum(j * 0.051, 0.015, d * 0.285, 0.004, 0.007, charcoal, 6);
    }
    for (let j = 0; j < 6; j++)
      w.plate(-0.117 + j * 0.046, 0.0128, 0.051 * Math.cos(j), 0.002, 0.273 - 0.125 * Math.cos(j * 4.31), gold, true);
  });
  add('readingTable', (m, w) => {
    w.addBeveledBox(0, -0.024, 0, 6.72, 0.143, 4.47, 0.056, charcoal);
    for (let j = -3; j <= 3; j++) {
      w.addBeveledBox(0, 0.04, 0.621 * j, 6.463, 0.026, 0.616, 0.009, j % 2 ? C.earth : C.loam);
      for (const d of sides) w.drum(3.12 * d, 0.052, j * 0.621, 0.027, 0.009, brass, 10);
    }
    for (const d of sides) {
      w.addBeveledBox(d * 3.249, 0.048, 0, 0.036, 0.035, 4.366, 0.009, brass);
      w.addBeveledBox(0, 0.048, d * 2.177, 6.52, 0.035, 0.035, 0.01, brass);
    }
  });
  add('blanket', (m, w) => {
    w.course(0, 0, 0, 2.03, 0.13, 1.54, 0.18, ochre);
    for (const d of sides) {
      w.addPrism(d * 0.87, 0.23, 0, 12, 0.242, 0.239, 1.56, { ...copper, axis: 'z' });
      for (let j = 0; j < 3; j++)
        w.addPrism(d * 0.87, 0.23, j * 0.56 - 0.56, 12, 0.249, 0.25, 0.074, { ...brass, axis: 'z' });
    }
  });
}

// A child has pressed the crayon hard enough to emboss the page. Build
// strokes in the plane of the molt and leave each drawing independently
// hinged, so the camera can follow the fold right round to the dedication.
function sketch(m: Cuticle, variant: 'table' | 'eggs' | 'bench' | 'note') {
  const line = (color: MaterialDef, ...xy: number[]) => {
    const path: [number, number, number, number][] = [];
    for (let i = 0; i < xy.length; i += 2) path.push([xy[i], 0.024, xy[i + 1], variant === 'note' ? 0.0064 : 0.016]);
    m.stem(path, color, 4);
  };
  const oval = (x: number, z: number, rx: number, rz: number, color: MaterialDef) =>
    m.rim(x, 0.046, z, rx, 0.034, 0.037, color, 12, rz);
  if (variant === 'note') {
    // Two private groups of marks scratched into a corner of the molt.
    line(charcoal, 1.036, 0.964, 1.051, 0.821, 1.141, 0.818);
    line(charcoal, 1.046, 0.887, 1.111, 0.884);
    const ring = (x: number) => m.rim(x, 0.031, 0.921, 0.036, 0.011, 0.012, charcoal, 12, 0.046);
    ring(1.158);
    line(charcoal, 1.215, 0.966, 1.221, 0.875);
    line(charcoal, 1.22, 0.898, 1.252, 0.873, 1.281, 0.881);
    line(charcoal, 1.336, 0.878, 1.368, 0.958, 1.413, 0.872);
    line(charcoal, 1.37, 0.957, 1.351, 1.004, 1.322, 1.018);
    ring(1.459);
    line(charcoal, 1.519, 0.878, 1.512, 0.941, 1.528, 0.96, 1.548, 0.961, 1.576, 0.938);
    line(charcoal, 1.583, 0.876, 1.572, 0.963, 1.599, 0.949);
    return;
  }
  line(charcoal, -1.82, 0.35, -1.79, -1.09, 1.67, -1.04, 1.72, 0.39);
  line(rust, -0.04, -1.067, -0.016, 0.32);
  line(charcoal, -1.95, 0.344, 1.9, 0.379, 1.89, 0.831, -1.93, 0.796, -1.95, 0.344);
  if (variant === 'table') {
    oval(-0.824, -0.499, 0.292, 0.381, charcoal);
    line(charcoal, -1.46, 0.339, -1.29, -0.161, -0.92, -0.222, -0.882, -0.073, -0.44, -0.18, -0.19, 0.314);
    for (let j = 0; j < 4; j++)
      line(charcoal, -1.13, -0.57 - j * 0.06, -0.976, -0.752 - j * 0.05, -0.642, -0.857 - j * 0.025);
    line(charcoal, -0.896, -0.491, -0.809, -0.525, -0.753, -0.493);
    line(charcoal, -0.643, -0.53, -0.501, -0.384, -0.612, -0.344);
    line(charcoal, -0.723, -0.27, -0.612, -0.253, -0.587, -0.294);
    for (const d of sides) {
      const x = -0.67 + 0.497 * d;
      line(rust, x - 0.136, 0.29, x + 0.164, 0.296, x + 0.217, 0.449, x - 0.109, 0.443, x - 0.136, 0.29);
      for (let j = 0; j < 5; j++)
        line(charcoal, x - 0.096 + j * 0.074, 0.41, x - 0.097 + j * 0.081, 0.587 + Math.sin(j) * 0.043);
    }
    oval(0.507, 0.332, 0.213, 0.061, charcoal);
    line(charcoal, 0.304, 0.346, 0.387, 0.654, 0.627, 0.658, 0.696, 0.354);
    line(charcoal, 0.52, 0.394, 0.966, -0.056);
    oval(-1.426, -0.491, 0.181, 0.15, red);
  } else {
    const x = variant === 'bench' ? -0.56 : 0;
    oval(x, -0.042, 0.476, 0.228, plum);
    for (const d of sides) {
      oval(x + d * 0.106, -0.046, 0.059, 0.081, gold);
      line(plum, x + d * 0.061, -0.214, x + d * 0.141, -0.488, x + d * 0.268, -0.517);
      for (let j = 0; j < 6; j++) {
        const dx = x + d * (0.42 + j * 0.196);
        line(plum, x + d * 0.261, -0.111, dx, -0.42 + 0.048 * j, dx + 0.089 * d, 0.447 + j * 0.041);
        if (variant === 'eggs') oval(dx + 0.087 * d, 0.735 + 0.153 * Math.sin(j), 0.102, 0.163, pearl);
      }
    }
    if (variant === 'eggs') return;
  }
  for (let i = 0; i < 6; i++) oval(1.026 + 0.121 * i, -0.122 + 0.069 * i, 0.128, 0.169, jade);
  for (let i = -4; i <= 4; i++)
    line(gold, 1.026, -0.267, 1.026 + 0.473 * Math.sin(i * 0.31), -0.345 - 0.419 * Math.cos(i * 0.31));
}
export function chitinModels(models: ModelMap) {
  const add = (id: string, make: Recipe) => install(models, 'ccFilm_' + id, cast(make));
  castMembers(add);
  mine(add);
  rigging(add);
  utensils(add);
  // Use the district's tin cup for the name and its reprises. The map's
  // spoon is a pendulum. Isolate the vessel so the actor can take the spoon
  // in her claws and strike it at the exact point in the recording.
  const cup = new Workshop();
  chitinWorks.cup(cup);
  // Rolled lip, pressed foot and handle rivets on the same district cup.
  const lip = new Cuticle();
  for (const y of [0.11, 0.15, 1.181, 1.24])
    lip.rim(0, y, 0, y > 1 ? 1.014 : 0.798, 0.069, 0.031, y > 1 ? gold : metal, 8);
  for (const y of [0.348, 1.038]) {
    lip.sac(y > 0.5 ? 0.883 : 0.79, y, 0, 0.11, 0.087, 0.124, rust, gold, 12);
    cup.addCylinder(y > 0.5 ? 0.883 : 0.79, y, 0.116, 0.038, 0.038, 0.023, 9, { ...steel, axis: 'z' });
  }
  lip.rim(0, 0.215, 0, 0.513, 0.019, 0.009, metal, 16);
  cup.merge(lip);
  const vessel = cup.model('ccFilm_vessel');
  const mesh = vessel.parts.body.mesh;
  mesh.indices = mesh.indices.filter(
    (i) => Math.floor(mesh.vertices[i * VERTEX_STRIDE + 12] / 10) !== SPIN_PART.PENDULUM
  );
  mesh.triangleCount = mesh.indices.length / 3;
  models[vessel.id] = vessel;
  scenery(add);
  for (const type of ['table', 'eggs', 'bench', 'note'] as const)
    add(type, (m, w) => {
      const crease = paint([0.727, 0.463, 0.217]);
      w.addBeveledBox(0, -0.005, 0, 4.095, 0.042, 2.41, 0.012, honey);
      for (let i = -3; i <= 3; i++) {
        w.plate(0.501 * i, 0.02, 0, 0.013, 2.37, crease, true);
        w.box(0.501 * i, -0.03, 0, 0.013, 0.004, 2.37, crease);
      }
      sketch(m, type);
    });
}
