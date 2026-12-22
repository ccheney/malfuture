import type { Workshop } from '../workshop.js';
import {
  bark,
  blade,
  bloom,
  bone,
  bud,
  face,
  fern,
  goldenAngle,
  limb,
  olive,
  petals,
  radial,
  ramp,
  rosette,
  straw,
  turn,
  type Point,
  type Ramp,
} from './shapes.js';
import { crown } from './trees.js';

const coral = ramp('#513342', '#a5364a', '#e74f5e', '#ffba78');
const lilac = ramp('#4c385d', '#8b5b9a', '#ce85cd', '#ffcaed');
const ivory = ramp('#76513d', '#cc9859', '#fce0b2', '#fffadd');
const pollen = ramp('#4b2d26', '#6a3323', '#8a4728', '#b97529');
const sunflowerPetals = ramp('#a14424', '#db7c24', '#ffb72b', '#ffe55b');

export function bush(m: Workshop, kind: 'moss' | 'berry' | 'broom') {
  const colors = kind === 'berry' ? fern : olive;
  crown(m, [0, 0.12, 0], 0.5, 0.36, colors, 0.3, 11);
  // A skirt of long folded leaves breaks the round outline.
  for (let i = 0; i < 11; i++) {
    const a = (turn * i) / 11 + 0.13 * Math.sin(i * 2.7);
    const p = radial([0, 0.05 + 0.05 * (i % 3), 0], a, 0.36);
    blade(m, p, a, 0.36 + 0.08 * (i % 2), 0.2 + 0.09 * (i % 3), 0.12, 0.11, colors, i % 3 === 0);
  }
  for (let i = 0; i < 4; i++) {
    const a = (turn * i) / 4 + 0.5,
      p = radial([0, 0.25, 0], a, 0.29);
    if (kind === 'broom') {
      for (let j = -1; j <= 1; j++)
        blade(m, p, a + j * 0.55, 0.2, 0.42 - 0.07 * Math.abs(j), 0.08, 0.05, straw, j === 0);
      bud(m, radial(p, a, 0.15, 0.36), 0.085, 0.13, straw);
    } else {
      crown(m, p, 0.29, 0.25, colors, a, 6);
      if (kind === 'berry') bloom(m, radial(p, a, 0.1, 0.21), 0.17, ivory);
      else blade(m, radial(p, a, 0.05, 0.14), a + 0.34, 0.26, 0.3, 0.09, 0.09, olive, true);
    }
  }
  rosette(m, [-0.04, 0.42, -0.02], 0.3, colors, 7);
}

export function spore(m: Workshop, curl: boolean) {
  rosette(m, [0, 0.011, 0], 0.489, fern, 10);
  for (let i = 0; i < 3; i++) {
    const a = i * goldenAngle;
    const p = radial([0, 0.53 - 0.149 * i, 0], a, 0.116 + 0.085 * i);
    if (curl) {
      limb(
        m,
        [
          [0, 0, 0, 0.046],
          [...p, 0.033],
          [...radial(p, a, 0.061, 0.113), 0.034],
          [...radial(p, a, 0.164, 0.091), 0.031],
          [...radial(p, a, 0.164, -0.008), 0.024],
        ],
        olive
      );
      bud(m, radial(p, a, 0.164, -0.008), 0.056, 0.061, straw);
    } else {
      limb(
        m,
        [
          [0, 0, 0, 0.039],
          [...p, 0.026],
        ],
        olive
      );
      bud(m, p, 0.111 - 0.014 * i, 0.153 - 0.025 * i, coral, 6);
      bud(m, radial(p, a, 0.015, 0.105 - 0.016 * i), 0.058, 0.058, straw);
    }
  }
}

function cattail(m: Workshop, p: Point, h: number, angle: number, papyrus = false) {
  const end = radial(p, angle, 0.091, h * 0.79);
  limb(
    m,
    [
      [...p, 0.025],
      [...end, 0.015],
    ],
    olive,
    3
  );
  if (papyrus) {
    rosette(m, end, 0.165, olive, 6, angle);
    bud(m, radial(end, angle, 0, 0.043), 0.046, 0.076, straw);
  } else {
    m.drum(end[0], end[1] + h * 0.091, end[2], 0.044, h * 0.213, bark[1], 5, 0.055);
    bud(m, radial(end, angle, 0, h * 0.206), 0.028, 0.043, straw);
  }
}

export function reeds(m: Workshop, papyrus: boolean) {
  for (let i = 0; i < 6; i++) {
    const a = i * goldenAngle + 0.4,
      p = radial([0, -0.012, 0], a, i === 0 ? 0.032 : 0.408);
    cattail(m, p, (papyrus ? 1.24 : 1.137) - 0.104 * i, a, papyrus);
    for (let j = -1; j <= 1; j++) {
      blade(m, p, a + 1.4 * j, 0.255, 0.665 - 0.072 * i + 0.121 * j, 0.064, 0.149, fern, j === 1);
    }
  }
}

export function grass(m: Workshop, plumes: boolean) {
  for (let i = 0; i < 12; i++) {
    const a = i * goldenAngle;
    const p = radial([0, -0.016, 0], a, 0.091);
    blade(
      m,
      p,
      a,
      0.211 + 0.047 * Math.cos(i * 2.72),
      0.252 + 0.154 * Math.sin(i * 1.21),
      0.042,
      0.068,
      straw,
      i % 2 === 1
    );
  }
  for (let i = 0; i < 3; i++) {
    const a = (i * turn) / 3,
      p = radial([0, 0.493 - 0.061 * i, 0], a, 0.138);
    limb(
      m,
      [
        [0, -0.004, 0, 0.018],
        [...p, 0.014],
      ],
      straw,
      3
    );
    bud(m, p, plumes ? 0.073 : 0.034, 0.091, plumes ? ivory : straw);
  }
}

export function thorns(m: Workshop, pear: boolean) {
  if (pear) {
    const pad = (p: Point, w: number, h: number) => {
      m.drum(...p, w, h, fern[1], 7, w * 0.71, 0.49);
      m.drum(p[0], p[1] + h * 0.58, p[2], w * 0.718, h * 0.29, fern[2], 7, w, 0.49);
    };
    pad([-0.149, 0.184, -0.03], 0.207, 0.374);
    pad([0.156, 0.345, -0.015], 0.183, 0.355);
    pad([-0.326, 0.444, -0.029], 0.125, 0.266);
    pad([-0.045, 0.109, 0.234], 0.145, 0.231);
    bloom(m, [-0.32, 0.638, -0.03], 0.107, coral);
    bloom(m, [0.164, 0.614, -0.023], 0.115, coral);
  } else {
    for (let i = 0; i < 6; i++) {
      const a = i * goldenAngle;
      const p = radial([0, 0.217, 0], a, 0.184);
      const q = radial(p, a, 0.219, 0.28 + 0.145 * Math.sin(i * 2.51));
      limb(
        m,
        [
          [0, 0, 0, 0.064],
          [...p, 0.039],
          [...q, 0.027],
          [...radial(q, a, -0.026, 0.128), 0],
        ],
        bark,
        3
      );
      for (const side of [-1, 1])
        limb(
          m,
          [
            [...p, 0.027],
            [...radial(p, a + side * 1.331, 0.154, 0.186), 0],
          ],
          straw,
          3
        );
      blade(m, p, a, 0.24, 0.044, 0.085, 0.086, olive);
      if (i % 2 === 0) bud(m, q, 0.05, 0.071, coral);
    }
  }
  rosette(m, [0.094, 0.006, -0.18], 0.245, olive);
}

export function fungus(m: Workshop, morel: boolean) {
  for (let i = 0; i < 5; i++) {
    const a = i * goldenAngle;
    const p = radial([0, 0, 0], a, i === 0 ? 0.025 : 0.34);
    p[0] *= 1.13;
    p[2] *= 0.73;
    const h = 0.79 - i * 0.089,
      r = h * (morel ? 0.251 : 0.371);
    const rim = radial(p, a, 0.048, h * (morel ? 0.48 : 0.703));
    limb(
      m,
      [
        [...p, r * 0.443],
        [...rim, r * 0.251],
      ],
      ivory,
      5
    );
    const cap = morel ? lilac : coral;
    const top = radial(rim, a, 0.017, h - rim[1]);
    const gills = radial(rim, a, 0, -r * 0.212);
    for (let j = 0; j < 10; j++) {
      const angle = (j * turn) / 10;
      const left = radial(rim, angle, r),
        right = radial(rim, angle + turn / 10, r);
      face(m, gills, left, right, ivory[(j % 2) + 1]);
      const ridge = (angle: number) =>
        radial(rim, angle, r * (morel ? 0.71 : 0.84), (h - rim[1]) * (morel ? 0.64 : 0.495));
      const u = ridge(angle),
        v = ridge(angle + turn / 10);
      m.addQuad(left, u, v, right, cap[morel ? 1 + (j % 2) : 1]);
      face(m, top, v, u, cap[morel ? 2 + (j % 2) : 2]);
      if (i < 3 && j % 3 === 0) {
        bud(m, radial(top, angle + 0.21, 0.535 * r, (rim[1] - top[1]) * 0.318), 0.118 * r, 0.121 * r, ivory);
      }
    }
  }
  rosette(m, [0.156, 0.001, 0.265], 0.217, fern);
}

export function lotus(m: Workshop) {
  for (let i = 0; i < 7; i++) {
    const a = i * goldenAngle;
    const p = radial([0, 0.036 + 0.003 * i, 0], a, i === 0 ? 0 : 0.571);
    const r = 0.279 + 0.058 * Math.cos(i * 2.733);
    // Notched lily pads with a central depression and raised veins.
    for (let j = 0; j < 11; j++) {
      const b = a + (j * turn) / 12;
      face(m, p, radial(p, b + turn / 12, r, 0.027), radial(p, b, r, 0.027), fern[2 + Number(j % 5 === 0)]);
    }
    if (i % 3 === 0) {
      const c = radial(p, a, 0, 0.034),
        col = i === 0 ? lilac : ivory;
      for (let j = 0; j < 7; j++) blade(m, c, (j * turn) / 7, 0.229, 0.097, 0.081, 0.025, col, true);
      bloom(m, radial(c, 0, 0, 0.04), 0.153, col, 6);
    } else {
      cattail(m, p, 0.848 - i * 0.049, a);
      blade(m, p, a + 1.39, 0.277, 0.364, 0.063, 0.181, olive);
    }
  }
}

function flower(m: Workshop, p: Point, h: number, a: number, r: number, c: Ramp, sunflower = false) {
  const head = radial(p, a, 0.092, h);
  limb(
    m,
    [
      [...p, 0.022],
      [...head, 0.014],
    ],
    olive,
    3
  );
  blade(m, radial(p, a, 0.031, h * 0.337), a + 1.44, r, 0.085, 0.042, 0.043, fern);
  bloom(m, head, r, c, sunflower ? 9 : 5, sunflower ? pollen : straw);
}

export function wildflowers(m: Workshop, sunflower: boolean) {
  for (let i = 0; i < 7; i++) {
    const a = goldenAngle * i;
    const p: Point = [0.497 * Math.cos(a), 0.001, 0.328 * Math.sin(a)];
    const colors = [ivory, lilac, petals, straw];
    flower(
      m,
      p,
      0.608 - 0.241 * Math.sin(a + 0.4) ** 2,
      a,
      sunflower ? 0.191 : 0.134,
      sunflower ? sunflowerPetals : colors[i % 4],
      sunflower
    );
    blade(m, p, a - 0.519, 0.191, 0.2, 0.064, 0.071, olive, i % 2 === 0);
    blade(m, p, a + 2.67, 0.227, 0.221, 0.089, 0.094, fern, true);
  }
  rosette(m, [0, 0, 0], 0.266, fern);
}

export function terraces(m: Workshop) {
  for (let i = 0; i < 3; i++) {
    const z = 0.426 - 0.425 * i,
      h = 0.121 + i * 0.132;
    m.course(0, 0, z, 1.586, h, 0.438, 0.087, bark[2]);
    m.course(0, h, z, 1.645, 0.051, 0.447, 0.083, bone);
    m.plate(0, h + 0.053, z, 1.47, 0.338, bark[0], true);
    for (let j = 0; j < 4; j++) {
      const p: Point = [(j - 1.5) * 0.37, h + 0.049, z];
      rosette(m, p, 0.174, i === 1 ? fern : olive, 5, i + 0.4 * j);
      if ((i + j) % 2 === 0) bloom(m, radial(p, 0, 0, 0.137), 0.113, i === 2 ? ivory : petals);
    }
  }
}
