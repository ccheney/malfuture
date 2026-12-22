import { broadleaf } from '../../environment/landscape/trees.js';
import { bark, limb, rosette, fern } from '../../environment/landscape/shapes.js';
import { Workshop, brass, cedar, copper, steel, iron, ink, paint, install } from '../../environment/workshop.js';
import type { ModelMap } from '../../models.js';

const rope = paint([0.802, 0.578, 0.319]),
  grain = paint([0.569, 0.298, 0.143]);

export function kiteModels(models: ModelMap) {
  for (const [key, material] of [
    ['poolWhite', paint([0.867, 0.932, 0.92])],
    ['poolAmber', paint([1, 0.534, 0.145])],
  ] as const) {
    install(models, key, (m) => {
      for (const d of [-1, 1]) {
        const pos = d * 0.094;
        m.addCylinder(pos, 0, 0, 0.042, 0.042, 0.156, 12, { ...material, axis: 'x' });
        for (const end of [-1, 1])
          m.addCylinder(pos + end * 0.069, 0, 0, 0.048, 0.048, 0.017, 12, { ...material, axis: 'x' });
      }
    });
  }
  install(models, 'kiteRainTree', (m) => {
    const tree = new Workshop();
    broadleaf(tree, 'rain', true);
    m.merge(tree, { pos: [-2.349, 0.036, 0], scale: 2.17 });
    // Load-bearing limb grown out from the inner fork. Two worn bronze
    // collars carry the straps on either side of the child.
    limb(
      m,
      [
        [-2.014, 2.121, 0, 0.283],
        [-1.81, 2.692, 0.03, 0.263],
        [-1.428, 3.135, 0.06, 0.226],
        [-0.893, 3.486, 0.006, 0.193],
        [-0.483, 3.586, 0, 0.176],
        [0.514, 3.595, 0, 0.149],
        [0.96, 3.713, 0.044, 0.107],
        [1.232, 4.127, 0.073, 0.048],
      ],
      bark,
      16,
      cedar
    );
    for (const d of [-1, 1]) {
      const x = d * 0.316;
      m.addCylinder(x, 3.596, 0, 0.195, 0.195, 0.079, 24, { ...iron, axis: 'x' });
      for (const edge of [-1, 1])
        m.addCylinder(x + edge * 0.034, 3.596, 0, 0.199, 0.199, 0.012, 24, { ...copper, axis: 'x' });
      m.addCylinder(x, 3.433, 0.006, 0.044, 0.044, 0.099, 16, { ...brass, axis: 'x' });
    }
    for (let j = 0; j < 9; j++)
      rosette(
        m,
        [-2.461 + 0.446 * Math.cos(j * 1.47), 0.046, 1.331 * Math.sin(j * 1.47)],
        0.28 + 0.11 * Math.cos(j),
        fern,
        9,
        j
      );
  });
  install(models, 'kiteRope', (m) => {
    m.addCylinder(0, 1.226, 0, 0.018, 0.018, 2.452, 12, rope);
    for (let j = 0; j < 3; j++) {
      const spiral: [number, number, number][] = [];
      for (let i = 0; i <= 128; i++) {
        const angle = (j * 2 * Math.PI) / 3 + i * 0.89;
        spiral.push([0.015 * Math.cos(angle), (2.452 * i) / 128, 0.015 * Math.sin(angle)]);
      }
      m.addPipe(spiral, 0.005, 4, j === 1 ? grain : rope);
    }
    for (const y of [0.058, 2.299]) {
      m.drum(0, y, 0, 0.031, 0.129, copper, 16);
      for (const d of [-1, 1]) m.drum(0, y + 0.061 * d, 0, 0.034, 0.021, brass, 16);
    }
  });
  install(models, 'kiteSeat', (m) => {
    for (const d of [-1, 1]) {
      m.addBeveledBox(0, 0, d * 0.096, 0.834, 0.079, 0.188, 0.016, cedar);
      for (let i = 0; i < 3; i++)
        m.box(0.035 * i, 0.007, d * (0.192 + i * 0.0003), 0.613 - i * 0.171, 0.003, 0.003, grain);
      m.addBeveledBox(d * 0.316, -0.048, 0, 0.073, 0.034, 0.369, 0.009, iron);
      m.drum(d * 0.316, -0.078, 0, 0.041, 0.044, brass, 12);
      for (const e of [-1, 1]) m.drum(d * 0.316, 0.041, e * 0.133, 0.018, 0.012, brass, 12);
    }
  });
  install(models, 'kiteCase', (m) => {
    m.addBeveledBox(0, -0.112, 0, 0.681, 0.216, 0.42, 0.031, copper);
    m.addBeveledBox(0, -0.012, 0, 0.64, 0.024, 0.383, 0.009, brass);
    m.box(0, -0.074, 0, 0.687, 0.013, 0.423, ink);
    for (const d of [-1, 1]) {
      m.addBeveledBox(0.21 * d, -0.111, 0, 0.056, 0.229, 0.435, 0.01, steel);
      m.addBeveledBox(0.21 * d, -0.082, 0.222, 0.075, 0.09, 0.022, 0.007, iron);
      for (const e of [-1, 1]) m.drum(0.282 * d, 0.001, e * 0.148, 0.011, 0.005, steel, 12);
    }
  });
}
