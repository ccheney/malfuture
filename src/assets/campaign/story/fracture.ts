import {
  Workshop,
  type Paint,
  install,
  paint,
  amber,
  brass,
  copper,
  glass,
  ink,
  iron,
  leaf,
  light,
  mint,
  porcelain,
  steel,
  concrete,
} from '../../environment/workshop.js';
import { VERTEX_STRIDE, type MeshVec3 } from '../../../engine/meshBuilder.js';
import type { ModelMap } from '../../models.js';

const orange = paint([0.9, 0.295, 0.066]),
  ruby = paint([0.8, 0.049, 0.025]),
  arc = paint([0.08, 0.68, 1], 1.2),
  tile = paint([0.21, 0.49, 0.49]),
  dark = paint([0.013, 0.022, 0.048]),
  silk = paint([1, 0.935, 0.795]),
  lemon = paint([1, 0.72, 0.08], 0.34),
  frost = paint([0.29, 0.57, 0.76], 0.12);
const tau = 2 * Math.PI;
const sides = [-1, 1];

// Spin a machinist's section around the shaft. Each row supplies the
// radius, height and finish of the next strip. Returning down the inside
// leaves a real bore, so the bowl and the service bell hold up from below.
// When smooth is set, crease-aware revolution normals keep curved shells
// clean in the cel outline pass while preserving sharp lips and color bands.
function turn(w: Workshop, profile: [number, number, Paint][], n = 36, smooth = false) {
  const rings = profile.map(([r, y]) =>
    Array.from({ length: n }, (_, j): MeshVec3 => {
      const a = (j * tau) / n;
      return [r * Math.sin(a), y, r * Math.cos(a)];
    })
  );
  const segNorms = profile.map((_, row): [number, number] | null => {
    if (row === 0) return null;
    const dr = profile[row][0] - profile[row - 1][0];
    const dy = profile[row][1] - profile[row - 1][1];
    const len = Math.hypot(dr, dy);
    if (len < 1e-7) return null;
    return [dy / len, -dr / len];
  });
  const sameColor = (a: Paint, b: Paint) =>
    a.color === b.color ||
    (a.color !== undefined &&
      b.color !== undefined &&
      Math.abs(a.color[0] - b.color[0]) + Math.abs(a.color[1] - b.color[1]) + Math.abs(a.color[2] - b.color[2]) < 0.02);
  const smoothMeridional = (row: number, atUpper: boolean): [number, number] => {
    const base = segNorms[row] ?? [1, 0];
    const adjRow = atUpper ? row + 1 : row - 1;
    const adj = adjRow >= 1 && adjRow < profile.length ? segNorms[adjRow] : null;
    if (!adj || !sameColor(profile[row][2], profile[adjRow][2])) return base;
    if (base[0] * adj[0] + base[1] * adj[1] < 0.5) return base;
    const nr = base[0] + adj[0];
    const ny = base[1] + adj[1];
    const len = Math.hypot(nr, ny) || 1;
    return [nr / len, ny / len];
  };
  const setNormal = (vertIdx: number, r: number, j: number, mn: [number, number]) => {
    const off = vertIdx * VERTEX_STRIDE;
    const verts = w._verts;
    if (r === 0) {
      verts[off + 3] = 0;
      verts[off + 4] = mn[1] >= 0 ? 1 : -1;
      verts[off + 5] = 0;
    } else {
      const a = (j * tau) / n;
      verts[off + 3] = mn[0] * Math.sin(a);
      verts[off + 4] = mn[1];
      verts[off + 5] = mn[0] * Math.cos(a);
    }
  };
  for (let row = 1; row < rings.length; row++) {
    const loN = smooth ? smoothMeridional(row, false) : null;
    const hiN = smooth ? smoothMeridional(row, true) : null;
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n,
        low = rings[row - 1],
        high = rings[row],
        finish = profile[row][2];
      const before = w.vertexCount;
      if (profile[row - 1][0] === 0) {
        w.addTriangle(low[j], high[k], high[j], null, null, null, finish);
        if (smooth && hiN && loN && w.vertexCount === before + 3) {
          setNormal(before, 0, j, loN);
          setNormal(before + 1, profile[row][0], k, hiN);
          setNormal(before + 2, profile[row][0], j, hiN);
        }
      } else if (profile[row][0] === 0) {
        w.addTriangle(low[j], low[k], high[j], null, null, null, finish);
        if (smooth && hiN && loN && w.vertexCount === before + 3) {
          setNormal(before, profile[row - 1][0], j, loN);
          setNormal(before + 1, profile[row - 1][0], k, loN);
          setNormal(before + 2, 0, j, hiN);
        }
      } else {
        w.addQuad(low[j], low[k], high[k], high[j], finish);
        if (smooth && hiN && loN && w.vertexCount === before + 6) {
          setNormal(before, profile[row - 1][0], j, loN);
          setNormal(before + 1, profile[row - 1][0], k, loN);
          setNormal(before + 2, profile[row][0], k, hiN);
          setNormal(before + 3, profile[row - 1][0], j, loN);
          setNormal(before + 4, profile[row][0], k, hiN);
          setNormal(before + 5, profile[row][0], j, hiN);
        }
      }
    }
  }
}
function race(w: Workshop, r: number, thickness: number, depth: number, finish: Paint, y = 0, count = 48) {
  const inner = r - thickness * 0.5,
    outer = r + thickness * 0.5,
    lo = y - depth * 0.5,
    hi = y + depth * 0.5;
  const lip = Math.min(thickness, depth) * 0.176;
  turn(
    w,
    [
      [inner + lip, lo, finish],
      [outer - lip, lo, finish],
      [outer, lo + lip, finish],
      [outer, hi - lip, finish],
      [outer - lip, hi, finish],
      [inner + lip, hi, finish],
      [inner, hi - lip, finish],
      [inner, lo + lip, finish],
      [inner + lip, lo, finish],
    ],
    count
  );
}

// The press breaks the case into these same four shells. The strap
// fasteners stay on the moving shells and the blue light runs in a gasket.
function parcel(w: Workshop, quarter: boolean) {
  const shell = new Workshop();
  shell.addBeveledBox(0.188, 0.18, 0.188, 0.37, 0.333, 0.37, 0.034, iron);
  for (const h of [0.095, 0.271]) shell.addBeveledBox(0.197, h, 0.197, 0.389, 0.159, 0.389, 0.032, copper);
  shell.addBeveledBox(0.198, 0.184, 0.198, 0.39, 0.024, 0.39, 0.006, arc);
  for (const j of [0, 1]) {
    const face = new Workshop();
    for (const x of [0.092, 0.294]) {
      face.addBeveledBox(x, 0.183, 0.377, 0.046, 0.351, 0.054, 0.009, ink);
      face.addBeveledBox(x, 0.183, 0.397, 0.035, 0.321, 0.023, 0.008, brass);
      face.addBeveledBox(x, 0.185, 0.414, 0.065, 0.094, 0.023, 0.008, iron);
      face.addCylinder(x, 0.201, 0.428, 0.011, 0.011, 0.008, 8, { ...brass, axis: 'z' });
      face.plate(x, 0.164, 0.427, 0.032, 0.009, mint);
    }
    face.addCylinder(0.192, 0.273, 0.399, 0.024, 0.024, 0.104, 10, { ...steel, axis: 'x' });
    for (const x of [0.143, 0.241]) face.box(x, 0.271, 0.404, 0.021, 0.066, 0.021, ink);
    for (let i = 0; i < 4; i++) face.plate(0.146 + i * 0.029, 0.094, 0.394, 0.016, 0.037, iron);
    shell.merge(face, 0, 0, 0, 0, j * Math.PI * 0.5, 0, j ? -1 : 1);
  }
  shell.addBeveledBox(0.187, 0.347, 0.187, 0.306, 0.026, 0.304, 0.012, brass);
  shell.course(0.188, 0.359, 0.188, 0.258, 0.005, 0.258, 0.047, iron);
  for (let i = 0; i < 3; i++) shell.plate(0.188, 0.365, 0.143 + i * 0.045, 0.173, 0.015, i === 1 ? arc : steel, true);
  for (let i = 0; i < (quarter ? 1 : 4); i++) w.merge(shell, 0, 0, 0, 0, (i * tau) / 4);
}

function mechanisms(models: ModelMap) {
  install(models, 'zFilm_case', (w) => parcel(w, false));
  install(models, 'zFilm_corner', (w) => parcel(w, true));
  install(models, 'zFilm_bearing', (m) => {
    const w = new Workshop();
    race(w, 1.5, 0.18, 0.36, copper);
    for (const side of sides) {
      race(w, 1.59, 0.093, 0.055, brass, 0.18 * side);
      race(w, 1.4, 0.056, 0.045, light, 0.18 * side);
    }
    for (let i = 0; i < 24; i++) {
      const a = (i * tau) / 24;
      w.addCylinder(1.49 * Math.sin(a), 0, 1.49 * Math.cos(a), 0.049, 0.049, 0.428, 6, i % 3 ? steel : brass);
    }
    m.merge(w, 0, 0, 0, Math.PI / 2);
  });
  install(models, 'zFilm_wheel', (m) => {
    const w = new Workshop();
    race(w, 0.82, 0.21, 0.25, steel, 0, 24);
    for (let i = 0; i < 20; i++) {
      const a = (i * tau) / 20;
      w.addBeveledBox(Math.sin(a) * 0.98, 0, Math.cos(a) * 0.98, 0.167, 0.22, 0.257, 0.018, {
        ...iron,
        rot: [0, a, 0],
      });
      if (i % 4 === 0) w.box(Math.sin(a) * 0.47, 0, Math.cos(a) * 0.47, 0.122, 0.16, 0.64, brass, a);
    }
    w.addCylinder(0, 0, 0, 0.32, 0.32, 0.32, 12, iron);
    w.addCylinder(0, 0, 0, 0.203, 0.203, 0.342, 12, copper);
    w.addCylinder(0, 0, 0, 0.118, 0.118, 0.364, 12, ink);
    for (let j = 0; j < 5; j++) {
      const a = (j * tau) / 5;
      w.addCylinder(0.257 * Math.sin(a), 0, 0.257 * Math.cos(a), 0.031, 0.031, 0.342, 6, brass);
    }
    m.merge(w, 0, 0, 0, Math.PI / 2);
  });
  install(models, 'zFilm_lathe', (w) => {
    w.addBeveledBox(0, 0.485, 0, 3.28, 0.97, 1.08, 0.077, ink);
    w.box(0, 0.546, 0.538, 3.111, 0.562, 0.051, iron);
    for (const d of sides) {
      w.addBeveledBox(0.754 * d, 0.525, 0.574, 1.422, 0.488, 0.049, 0.023, steel);
      for (let j = -2; j <= 2; j++) w.plate(0.976 * d, 0.533 + 0.064 * j, 0.604, 0.481, 0.029, ink);
      w.addCylinder(0.33 * d, 0.5, 0.618, 0.143, 0.143, 0.081, 24, { ...iron, axis: 'z' });
      w.addCylinder(0.33 * d, 0.5, 0.668, 0.099, 0.099, 0.052, 12, { ...brass, axis: 'z' });
      w.box(0.33 * d, 0.922, 0.567, 0.727, 0.021, 0.024, amber);
    }
    for (const side of sides) {
      w.box(0, 1.02, side * 0.473, 3.49, 0.136, 0.132, steel);
      w.addBeveledBox(1.262 * side, 1.18, 0, 0.612, 0.84, 1.1, 0.081, copper);
      w.addCylinder(1.273 * side, 1.429, 0, 0.412, 0.412, 0.491, 24, { ...copper, axis: 'x' });
      for (let j = 0; j < 3; j++) {
        const a = (j * tau) / 3;
        w.addBeveledBox(0.891 * side, 1.429 + 0.19 * Math.sin(a), 0.19 * Math.cos(a), 0.115, 0.083, 0.148, 0.018, {
          ...steel,
          rot: [-a, 0, 0],
        });
      }
      w.box(1.26 * side, 1.02, 0.557, 0.493, 0.189, 0.024, iron);
      for (const x of [-0.143, 0, 0.143]) w.box(1.26 * side + x, 1.02, 0.577, 0.077, 0.071, 0.026, x ? mint : ruby);
      for (const x of [1.22, 0.98]) w.addCylinder(side * x, 1.429, 0, 0.308, 0.308, 0.181, 16, { ...iron, axis: 'x' });
    }
    w.addPipe(
      [
        [1.46, 1, -0.34],
        [1.46, 2.3, -0.34],
        [1.32, 2.57, -0.34],
        [0.82, 2.71, -0.34],
        [0.53, 2.71, 0],
        [0.53, 2.45, 0],
      ],
      0.043,
      8,
      steel
    );
    w.drum(0.53, 2.36, 0, 0.09, 0.184, copper, 12, 0.258);
    w.addCylinder(0.53, 2.258, 0, 0.245, 0.194, 0.067, 12, light);
    // Grounded cross-slide carriage and cutting toolpost meeting the left shoulder of the spindle.
    w.addBeveledBox(-0.52, 1.11, 0.34, 0.38, 0.14, 0.42, 0.02, iron);
    w.addBeveledBox(-0.52, 1.24, 0.28, 0.22, 0.16, 0.24, 0.018, steel);
    w.addCylinder(-0.52, 1.36, 0.28, 0.065, 0.065, 0.11, 12, brass);
    w.beam([-0.52, 1.34, 0.28], [-0.52, 1.34, 0.115], 0.036, copper);
    w.addCylinder(-0.52, 1.11, 0.59, 0.078, 0.078, 0.035, 16, { ...brass, axis: 'z' });
  });
  install(models, 'zFilm_pressFrame', (w) => {
    // Heavy hydraulic press head, twin guide columns and central ram cylinder for the breakaway test.
    for (const d of sides) {
      w.addBeveledBox(0.76 * d, 1.15, 0, 0.14, 2.3, 0.18, 0.02, iron);
      w.addCylinder(0.76 * d, 1.15, 0, 0.048, 0.048, 2.28, 12, steel);
      w.addBeveledBox(0.76 * d, 0.06, 0, 0.28, 0.12, 0.32, 0.018, brass);
    }
    w.addBeveledBox(0, 2.18, 0, 1.88, 0.28, 0.46, 0.03, iron);
    w.addBeveledBox(0, 2.38, 0, 0.62, 0.44, 0.42, 0.035, copper);
    w.addCylinder(0, 1.98, 0, 0.19, 0.19, 0.42, 20, steel);
    w.addCylinder(0, 2.22, 0.25, 0.085, 0.085, 0.04, 16, { ...brass, axis: 'z' });
    w.addCylinder(0, 2.22, 0.275, 0.068, 0.068, 0.012, 16, { ...silk, axis: 'z' });
  });
  install(models, 'zFilm_spindle', (w) => {
    w.addCylinder(0, 0, 0, 0.111, 0.111, 1.91, 16, { ...steel, axis: 'x' });
    for (const x of [-0.76, -0.68, 0.395, 0.708])
      w.addCylinder(x, 0, 0, 0.166, 0.166, 0.052, 16, { ...porcelain, axis: 'x' });
    // Cut a continuous helix into the shaft to catch the task lamp.
    const thread: MeshVec3[] = [];
    for (let i = 0; i <= 134; i++) {
      const a = (i * tau) / 18;
      thread.push([0.156 + i * 0.00161, 0.114 * Math.sin(a), 0.114 * Math.cos(a)]);
    }
    w.addPipe(thread, 0.008, 5, porcelain);
  });
  install(models, 'zFilm_freightBell', (w) => {
    turn(
      w,
      [
        [0, 0, ink],
        [0.17, 0, ink],
        [0.193, 0.009, iron],
        [0.193, 0.026, ink],
        [0.18, 0.034, steel],
        [0.171, 0.039, iron],
        [0.158, 0.043, brass],
        [0.156, 0.051, copper],
        [0.14, 0.052, iron],
        [0.147, 0.059, ink],
        [0.16, 0.064, brass],
        [0.161, 0.076, brass],
        [0.151, 0.083, copper],
        [0.145, 0.106, copper],
        [0.138, 0.127, brass],
        [0.126, 0.144, brass],
        [0.111, 0.158, brass],
        [0.091, 0.171, brass],
        [0.066, 0.181, brass],
        [0.032, 0.187, brass],
        [0.032, 0.192, ink],
        [0.014, 0.193, steel],
        [0.014, 0.218, steel],
        [0.043, 0.22, copper],
        [0.045, 0.233, brass],
        [0.037, 0.239, brass],
        [0, 0.241, brass],
      ],
      48,
      true
    );
    for (let i = 0; i < 18; i++) {
      const a = (i * tau) / 18;
      w.box(0.176 * Math.sin(a), 0.035, 0.176 * Math.cos(a), 0.007, 0.007, 0.015, steel, a);
    }
    race(w, 0.15, 0.004, 0.003, light, 0.087);
    race(w, 0.152, 0.004, 0.003, ink, 0.083);
  });
}

function lift(models: ModelMap) {
  install(models, 'zFilm_car', (w) => {
    for (const h of [-0.08, 3.15]) {
      w.box(0, h, 0, 5.54, 0.26, 3.44, iron);
      for (let i = -7; i <= 7; i++) w.box(i * 0.351, h + 0.133, 0, 0.326, 0.02, 3.07, steel);
      w.box(0, h, 1.749, 4.981, 0.084, 0.097, amber);
    }
    w.box(0, 1.52, -1.601, 5.26, 3.02, 0.162, ink);
    for (const side of sides) {
      for (let j = 0; j < 8; j++) {
        const x = side * (0.214 + 0.254 * j);
        w.box(x, 2.651, -1.384, 0.143, 0.035, 0.043, brass);
        w.box(x, 0.25, -1.391, 0.153, 0.212, 0.037, j % 2 ? ink : copper, 0, -0.271);
      }
      w.addPipe(
        [
          [side * 0.322, 1.116, -1.4],
          [side * 0.438, 1.116, -1.26],
          [side * 1.798, 1.116, -1.26],
          [side * 1.921, 1.116, -1.398],
        ],
        0.039,
        12,
        brass
      );
      for (const z of [-1.57, 1.494]) w.box(2.613 * side, 1.52, z, 0.223, 3.05, 0.272, copper);
      w.box(2.58 * side, 0.576, 0, 0.143, 1.19, 3.02, iron);
      for (const h of [1.2, 2.64]) w.box(2.53 * side, h, 0, 0.179, 0.072, 3.02, brass);
      for (let j = -3; j <= 3; j++) w.box(2.592 * side, 1.958, j * 0.43, 0.073, 1.52, 0.058, steel);
      w.box(1.248 * side, 1.5, -1.48, 2.388, 2.927, 0.11, iron);
      w.box(1.248 * side, 2.519, -1.409, 1.69, 0.076, 0.05, light);
      w.box(side * 2.26, 1.14, -1.386, 0.169, 0.451, 0.152, ink);
      for (const h of [1.02, 1.15, 1.28]) w.box(side * 2.26, h, -1.298, 0.066, 0.066, 0.03, h < 1.1 ? mint : ruby);
    }
  });
  install(models, 'zFilm_panel', (w) => {
    w.addBeveledBox(0, 1.5, 0, 2.493, 3, 0.116, 0.035, iron);
    for (const face of sides) {
      for (let j = 0; j < 5; j++)
        w.addBeveledBox(0, 0.552 + 0.413 * j, 0.116 * face, 2.047, 0.339, 0.031, 0.012, steel);
      for (const d of sides) {
        w.box(d * 0.946, 1.484, 0.132 * face, 0.056, 2.158, 0.039, iron);
        for (let j = 0; j < 7; j++)
          w.addCylinder(0.946 * d, 0.564 + 0.301 * j, 0.153 * face, 0.019, 0.019, 0.015, 8, { ...brass, axis: 'z' });
        w.box(0.741 * d, 2.511, 0.124 * face, 0.274, 0.049, 0.016, amber);
      }
    }
    for (const side of sides) {
      w.box(0, 1.485, 0.064 * side, 2.322, 2.73, 0.054, steel);
      w.box(0, 1.483, 0.094 * side, 2.177, 2.528, 0.03, iron);
      for (let j = -4; j <= 4; j++) w.box(j * 0.223, 0.261, side * 0.113, 0.088, 0.17, 0.036, brass, 0, -0.47);
    }
  });
}

function closeProps(models: ModelMap) {
  install(models, 'zFilm_sleeve', (w) => {
    // The gauntlet ends at -.618 in the shared Ironbloom rig. Continue
    // the wrist axis to an overlapping socket, folded cuff and outer sleeve.
    const part = (z: number, r: number, end: number, len: number, coat: Paint) =>
      w.addCylinder(0, 0, z, r, end, len, 20, { ...coat, axis: 'z' });
    part(-0.661, 0.124, 0.164, 0.181, steel);
    part(-0.754, 0.167, 0.162, 0.098, iron);
    for (let j = 0; j < 5; j++) part(-0.793 - j * 0.031, 0.154, 0.168, 0.034, j % 2 ? steel : ink);
    part(-1.066, 0.178, 0.21, 0.321, iron);
    part(-1.1, 0.194, 0.195, 0.042, brass);
    part(-2.763, 0.201, 0.254, 3.221, iron);
    for (const x of [-0.163, 0.163]) w.beam([x, 0, -0.926], [x * 1.213, 0, -2.419], 0.065, steel);
  });
  install(models, 'zFilm_weldCuff', (w) => {
    w.addCylinder(0, 0, -0.068, 0.093, 0.148, 0.191, 12, { ...copper, axis: 'z' });
    w.addCylinder(0, 0, -0.211, 0.141, 0.127, 0.134, 16, { ...steel, axis: 'z' });
    w.addCylinder(0, 0, -1.481, 0.101, 0.139, 2.513, 16, { ...iron, axis: 'z' });
    for (const d of sides)
      w.addPipe(
        [
          [0, 0.03 * d, -0.089],
          [0, 0.15 * d, -0.22],
          [0, 0.165 * d, -0.873],
          [0, 0.126 * d, -1.14],
        ],
        0.024,
        6,
        brass
      );
  });
  install(models, 'zFilm_plotter', (w) => {
    w.addBeveledBox(0, 0.323, 0, 0.514, 0.191, 0.384, 0.041, iron);
    w.drum(0, 0.161, 0, 0.132, 0.169, steel, 14, 0.061);
    w.drum(0, 0.059, 0, 0.063, 0.078, brass, 16, 0.022);
    w.drum(0, 0.021, 0, 0.022, 0.022, arc);
    w.vent(0, 0.419, 0, 0.384, 0.321);
  });
  install(models, 'zFilm_mic', (w) => {
    w.drum(0, 0.024, 0, 0.128, 0.045, iron, 20, 0.161);
    w.drum(0, 0.273, 0, 0.026, 0.486, steel, 12, 0.043);
    w.addBeveledBox(0, 0.582, 0, 0.191, 0.244, 0.142, 0.047, iron);
    for (let j = -4; j <= 4; j++) w.box(0, 0.581 + j * 0.021, 0.071, 0.121 - 0.002 * j * j, 0.008, 0.009, steel);
    for (const d of sides) w.addCylinder(0.096 * d, 0.551, 0, 0.036, 0.036, 0.018, 10, { ...brass, axis: 'x' });
  });
  install(models, 'zFilm_receiver', (w) => {
    w.addPipe(
      [
        [0.026, -0.141, 0.022],
        [0.002, -0.104, 0],
        [-0.013, -0.043, 0],
        [-0.013, 0.057, 0],
        [0.005, 0.116, 0],
        [0.026, 0.141, 0.022],
      ],
      0.033,
      14,
      ink
    );
    for (const d of sides) {
      const y = d * 0.141;
      w.addCylinder(0.048, y, 0.007, 0.054, 0.038, 0.083, 20, { ...iron, axis: 'x' });
      w.addCylinder(0.086, y, 0.007, 0.054, 0.058, 0.015, 20, { ...brass, axis: 'x' });
      w.addCylinder(0.101, y, 0.007, 0.047, 0.053, 0.019, 20, { ...ink, axis: 'x' });
      for (let j = -2; j <= 2; j++) w.box(0.111, y + j * 0.012, 0.007, 0.002, 0.005, 0.059 - 0.003 * j * j, steel);
    }
    const cable: MeshVec3[] = [];
    for (let i = 0; i <= 98; i++)
      cable.push([0.011 * Math.cos(i * 0.871), -0.154 - i * 0.0047, 0.01 * Math.sin(i * 0.871)]);
    w.addPipe(cable, 0.0048, 5, ink);
  });
  install(models, 'zFilm_scale', (w) => {
    w.addBeveledBox(0, 0.096, 0, 0.968, 0.151, 0.561, 0.048, iron);
    w.course(0, 0.166, 0, 0.799, 0.051, 0.469, 0.036, steel);
    w.addBeveledBox(0, 0.211, 0, 0.91, 0.034, 0.516, 0.013, brass);
    for (const d of sides) {
      w.addCylinder(0.374 * d, 0.141, 0, 0.044, 0.044, 0.118, 14, copper);
      w.drum(0.373 * d, 0.018, 0.176, 0.067, 0.036, ink);
    }
    for (const [z, r, p] of [
      [0.287, 0.122, copper],
      [0.311, 0.112, ink],
      [0.323, 0.098, silk],
    ] as const)
      w.addCylinder(0, 0.124, z, r, r, 0.027, 28, { ...p, axis: 'z' });
    for (let i = -6; i <= 6; i++)
      w.box(
        0.081 * Math.sin(0.245 * i),
        0.124 + 0.081 * Math.cos(0.245 * i),
        0.338,
        0.004,
        i % 3 ? 0.011 : 0.021,
        0.003,
        ink,
        0,
        -i * 0.245
      );
  });
  install(models, 'zFilm_needle', (w) => {
    w.addCylinder(0, 0, 0, 0.018, 0.018, 0.009, 16, { ...brass, axis: 'z' });
    w.addTriangle(
      [-0.006, -0.021, 0.006],
      [0.006, -0.021, 0.006],
      [0, 0.076, 0.006],
      null,
      null,
      null,
      ruby,
      [0, 0, 1]
    );
  });
  install(models, 'zFilm_fareTray', (w) => {
    w.course(0.098, 0, 0, 0.466, 0.983, 0.421, 0.053, tile);
    w.course(0, 0.979, 0, 0.731, 0.085, 0.594, 0.067, ink);
    w.course(0, 1.062, 0, 0.779, 0.056, 0.612, 0.064, brass);
    for (const d of sides) {
      w.box(0, 1.132, 0.281 * d, 0.649, 0.028, 0.03, copper);
      w.drum(0.198 * d, 1.12, 0.243, 0.014, 0.009, steel);
    }
    w.plate(0.079, 0.749, 0.216, 0.272, 0.115, iron);
    for (let j = -1; j <= 1; j++) w.plate(0.08 + j * 0.064, 0.747, 0.218, 0.024, 0.062, j ? light : mint);
  });
  install(models, 'zFilm_call', (w) => {
    w.addBeveledBox(0, 0.102, 0, 0.159, 0.211, 0.181, 0.016, iron);
    for (const [z, r, coat] of [
      [0.094, 0.06, ink],
      [0.115, 0.052, brass],
      [0.138, 0.037, steel],
      [0.162, 0.031, ink],
    ] as const)
      w.addCylinder(0, 0.11, z, r, r, 0.037, 16, { ...coat, axis: 'z' });
    w.drum(0, 0.207, 0, 0.063, 0.047, ink, 16, 0.077);
    w.drum(0, 0.258, 0, 0.053, 0.071, ruby, 20, 0.056);
    w.drum(0, 0.302, 0, 0.03, 0.018, ruby, 20, 0.053);
    w.drum(0, 0.298, 0, 0.051, 0.004, amber, 20);
    w.addPipe(
      [
        [0, 0.107, 0.168],
        [0, 0.103, 0.212],
        [0.011, 0.072, 0.274],
        [0.015, 0.026, 0.354],
        [0.032, 0.018, 0.547],
        [0.056, 0.019, 0.72],
        [0.044, -0.092, 1.243],
      ],
      0.017,
      10,
      ink
    );
  });
  for (const selected of [true, false])
    install(models, selected ? 'zFilm_helios' : 'zFilm_lever', (w) => {
      w.addBeveledBox(0, 0.058, 0, 0.244, 0.121, 0.56, 0.031, iron);
      w.addCylinder(0, 0.126, 0, 0.091, 0.091, 0.194, 20, { ...steel, axis: 'x' });
      for (const d of sides) w.addCylinder(0.095 * d, 0.126, 0, 0.058, 0.058, 0.019, 8, { ...brass, axis: 'x' });
      const z = selected ? 0.23 : 0;
      w.addPipe(
        [
          [0, 0.126, 0],
          [0, 0.503, z],
        ],
        0.022,
        12,
        steel
      );
      w.addBeveledBox(0, 0.506, z, 0.164, 0.189, 0.117, 0.039, selected ? tile : porcelain);
      w.addBeveledBox(0, 0.169, 0.256, 0.192, 0.094, 0.062, 0.016, brass);
      if (selected) {
        w.addCylinder(0, 0.501, z + 0.061, 0.027, 0.027, 0.005, 16, { ...amber, axis: 'z' });
        for (let i = -3; i <= 3; i++)
          w.box(
            0.045 * Math.sin(i * 0.46),
            0.501 + 0.045 * Math.cos(i * 0.46),
            z + 0.064,
            0.006,
            0.018,
            0.006,
            brass,
            0,
            -i * 0.46
          );
        w.box(0, 0.486, z + 0.065, 0.117, 0.009, 0.006, brass);
      }
    });
  install(models, 'zFilm_micrometer', (w) => {
    w.addCylinder(0, 0, 0, 0.084, 0.084, 0.149, 24, { ...steel, axis: 'x' });
    for (let i = 0; i < 18; i++) {
      const a = (tau * i) / 18;
      w.box(0, 0.081 * Math.sin(a), 0.081 * Math.cos(a), 0.104, 0.011, 0.014, ink, 0, 0, -a);
    }
    w.addCylinder(0.079, 0, 0, 0.052, 0.052, 0.028, 20, { ...brass, axis: 'x' });
    w.addCylinder(-0.078, 0, 0, 0.025, 0.025, 0.071, 12, { ...arc, axis: 'x' });
  });
  install(models, 'zFilm_manifest', (w) => {
    w.addBeveledBox(0, 0.004, 0, 1.156, 0.021, 0.938, 0.009, ink);
    w.box(0, 0.017, 0.011, 1.091, 0.009, 0.867, silk);
    for (let j = 0; j < 7; j++) {
      const z = -0.302 + j * 0.106;
      w.plate(-0.452, 0.023, z, 0.033, 0.031, j === 0 ? copper : iron, true);
      for (let k = 0; k < 15; k++)
        w.plate(-0.393 + 0.042 * k, 0.024, z, 0.028, 0.009 + 0.016 * Math.abs(Math.sin(j * 12 + k)), iron, true);
      w.plate(0.319, 0.024, z, 0.089, 0.014, tile, true);
      w.plate(0, 0.023, z + 0.056, 0.976, 0.003, steel, true);
      w.addBeveledBox(0.781, 0.041, z - 0.016, 0.161, 0.089, 0.082, 0.012, brass);
      w.plate(0.78, 0.087, z - 0.016, 0.091, 0.026, ink, true);
    }
    w.addBeveledBox(0, 0.026, -0.426, 0.478, 0.031, 0.047, 0.012, steel);
  });
}

function cast(models: ModelMap) {
  install(models, 'zFilm_disk', (w) => {
    w.drum(0, 0.003, 0, 0.103, 0.006, silk, 56);
    // Scored fare disk. Nine punched stops and a pressed bell, without
    // baking words into the paper for any particular performance.
    for (let j = -4; j <= 4; j++) {
      const a = 0.443 * j;
      const x = 0.073 * Math.sin(a),
        z = -0.073 * Math.cos(a);
      w.drum(x, 0.0068, z, 0.006, 0.0018, copper, 12);
      w.drum(x, 0.008, z, 0.0034, 0.0016, ink, 12);
    }
    const stamp = paint([0.531, 0.354, 0.177]);
    for (const d of sides)
      w.addPipe(
        [
          [0.032 * d, 0.007, 0.023],
          [0.026 * d, 0.007, 0.011],
          [0.024 * d, 0.007, -0.011],
          [0.02 * d, 0.007, -0.024],
          [0.012 * d, 0.007, -0.031],
          [0, 0.007, -0.034],
        ],
        0.002,
        6,
        stamp
      );
    w.plate(0, 0.007, 0.023, 0.068, 0.005, stamp, true);
    w.drum(0, 0.007, 0.033, 0.006, 0.002, stamp, 12);
    w.drum(0, 0.007, -0.041, 0.004, 0.002, stamp, 10);
    race(w, 0.096, 0.006, 0.003, copper, 0.007, 28);
    for (let j = 0; j < 14; j++) {
      const a = (j * tau) / 14;
      w.drum(0.102 * Math.cos(a), 0.004, 0.102 * Math.sin(a), 0.005, 0.006, iron, 6);
    }
    w.plate(0, 0.007, 0.061, 0.023, 0.017, ink, true);
    w.plate(0, 0.007, 0.074, 0.033, 0.005, ink, true);
    w.drum(0, 0.006, 0.081, 0.004, 0.003, ink, 8);
  });
  install(models, 'zFilm_coat', (w) => {
    const brown = paint([0.514, 0.224, 0.084]);
    w.addBeveledBox(0, -0.58, -0.073, 0.673, 0.783, 0.422, 0.078, brown);
    for (const d of sides) {
      w.beam([0.245 * d, 0.24, 0.322], [0.083 * d, 0.17, 0.345], 0.045, copper);
      w.beam([0.302 * d, 0.116, 0.298], [0.174 * d, -0.496, 0.162], 0.026, paint([0.391, 0.146, 0.048]));
      w.addBeveledBox(0.173 * d, -0.632, 0.164, 0.213, 0.237, 0.063, 0.023, brown);
      w.box(0.173 * d, -0.549, 0.199, 0.21, 0.039, 0.022, copper);
      w.box(0.284 * d, 0.077, 0.309, 0.077, 0.127, 0.024, brass);
    }
    for (let i = 0; i < 4; i++)
      w.addCylinder(0, -0.303 - 0.146 * i, 0.171, 0.017, 0.017, 0.05, 12, { ...brass, axis: 'z' });
    for (const d of sides) {
      w.addBeveledBox(0.361 * d, -0.333, 0.06, 0.161, 0.91, 0.21, 0.048, { ...brown, rot: [0, 0, d * 0.15] });
      w.addBeveledBox(0.427 * d, -0.71, 0.06, 0.173, 0.097, 0.221, 0.026, { ...copper, rot: [0, 0, d * 0.15] });
      w.box(0.278 * d, 0.038, 0.166, 0.237, 0.486, 0.263, brown);
    }
    w.box(0, 0.237, 0.124, 0.548, 0.128, 0.335, brown);
    for (let j = 0; j < 24; j++) {
      const a = (j * tau) / 24;
      w.box(0.157 * Math.sin(a), 0.157 * Math.cos(a), 0.321, 0.068, 0.124, 0.042, brown, 0, -a);
      w.box(0.104 * Math.sin(a), 0.104 * Math.cos(a), 0.351, 0.034, 0.021, 0.011, ink, 0, -a);
    }
  });
  install(models, 'zFilm_tray', (w) => {
    w.drum(0, 0.577, 0, 0.137, 0.087, iron, 8, 0.126);
    w.course(0, 0.593, 0, 0.66, 0.041, 0.682, 0.056, copper);
    for (let i = -4; i <= 4; i++) w.plate(i * 0.058, 0.635, 0.035, 0.035, 0.488, paint([0.539, 0.181, 0.067]), true);
    for (const d of sides) {
      w.addPipe(
        [
          [d * 0.217, 0.643, -0.31],
          [d * 0.216, 0.692, -0.261],
          [d * 0.263, 0.698, -0.18],
          [d * 0.314, 0.658, -0.155],
        ],
        0.015,
        8,
        iron
      );
      w.addBeveledBox(d * 0.263, 0.692, -0.192, 0.057, 0.034, 0.052, 0.008, brass);
    }
    for (const d of sides) {
      w.box(0.314 * d, 0.656, 0, 0.037, 0.089, 0.582, orange);
      w.box(0, 0.657, d * 0.32, 0.534, 0.071, 0.031, orange);
      for (const end of sides) w.drum(0.31 * d, 0.701, 0.205 * end, 0.014, 0.009, brass, 6);
    }
  });
  install(models, 'zFilm_lens', (w) => {
    w.addCylinder(0.217, 0.066, 0.026, 0.049, 0.049, 0.086, 14, { ...brass, axis: 'x' });
    w.box(0.19, 0.076, 0.163, 0.046, 0.043, 0.384, brass);
    w.addCylinder(0.097, 0.038, 0.357, 0.106, 0.106, 0.046, 16, { ...copper, axis: 'z' });
    w.addCylinder(0.097, 0.038, 0.381, 0.082, 0.082, 0.009, 16, { ...glass, axis: 'z' });
    w.box(0.124, 0.072, 0.389, 0.041, 0.013, 0.008, light, 0, -0.43);
  });
}

// Same 8 × 6 roadway in the prologue, lift and orbital views. Beneath
// the reinforced apron, an undercut strata edge narrows to a broken keel.
// Neighbouring facets share vertices so low angles cannot see through it.
function brokenDistrict(w: Workshop) {
  const shale = paint([0.176, 0.184, 0.216]),
    basalt = paint([0.116, 0.13, 0.161]),
    clay = paint([0.389, 0.261, 0.207]),
    seam = paint([0.611, 0.466, 0.321]);
  w.box(0, -0.091, 0, 8, 0.182, 6, iron);
  w.course(0, -0.297, 0, 7.971, 0.118, 5.977, 0.091, concrete);
  w.course(0, -0.376, 0, 7.856, 0.081, 5.83, 0.129, ink);
  const layers: [number, number, Paint, Paint][] = [
    [1, -0.315, clay, shale],
    [0.992, -0.565, shale, clay],
    [0.937, -0.641, seam, clay],
    [0.946, -0.719, iron, shale],
    [0.868, -1.166, basalt, shale],
    [0.736, -1.274, clay, basalt],
    [0.747, -1.372, shale, clay],
    [0.583, -1.943, basalt, iron],
    [0.431, -2.181, ink, basalt],
    [0.369, -2.421, shale, basalt],
    [0.193, -2.674, basalt, ink],
    [0.11, -2.818, basalt, shale],
  ];
  const nodes = 60;
  const rings = layers.map(([radius, height], layer) =>
    Array.from({ length: nodes }, (_, i): MeshVec3 => {
      const a = (i * tau) / nodes;
      const x = Math.sin(a),
        z = Math.cos(a);
      const corners = (Math.abs(x) ** 9 + Math.abs(z) ** 9) ** (-1 / 9);
      const flake = 0.072 * Math.sin(a * 7 + 0.83) + 0.039 * Math.cos(a * 13) + 0.027 * Math.sin(a * 23);
      const undercut = 1 - radius;
      const variation =
        layer === 0 ? 0 : Math.min(1, layer * 0.34) * (flake + 0.029 * Math.cos(4.71 * i + layer * 1.37));
      const taper = radius * corners * (1 + variation);
      const dip = 0.188 * x + 0.093 * z + 0.141 * Math.sin(3 * a + 0.61) + 0.064 * Math.cos(10 * a);
      const fracture =
        (0.37 * Math.sin(4 * a - 0.92) + 0.18 * Math.cos(9 * a) + 0.131 * Math.cos(19 * a)) * Math.sin(undercut * 3.4);
      return [
        Math.max(-3.955, Math.min(3.955, x * 3.956 * taper - 0.631 * undercut)),
        height + dip * Math.min(1, layer * 0.44) + fracture,
        Math.max(-2.932, Math.min(2.932, z * 2.93 * taper + 0.498 * undercut)),
      ];
    })
  );
  for (let k = 0; k < rings.length - 1; k++) {
    const upper = rings[k],
      lower = rings[k + 1];
    for (let i = 0; i < nodes; i++) {
      const j = (i + 1) % nodes;
      const finish = layers[k][Math.sin(i * 1.51 + k * 3.11) > 0.57 ? 3 : 2];
      w.addQuad(upper[i], lower[i], lower[j], upper[j], finish);
      if (k === rings.length - 2)
        w.addTriangle(lower[j], lower[i], [-0.698, -2.905, 0.527], null, null, null, ink, [0, -1, 0]);
    }
  }
  // Splinters follow a few weak bedding planes. Keep voids between them
  // for water lines and the luminous exposed crystals in the landing shot.
  for (const [x, y, z, r, h, lean] of [
    [-2.62, -1.27, 1.584, 0.64, 0.91, 0.27],
    [-1.52, -1.691, 1.655, 0.83, 1.37, -0.18],
    [-0.48, -2.169, 1.387, 0.66, 0.84, 0.31],
    [1.56, -1.028, 1.85, 0.719, 1.141, -0.26],
    [2.632, -0.873, 0.772, 0.551, 0.621, 0.122],
    [1.61, -1.352, -0.98, 0.96, 1.23, -0.206],
    [-2.48, -1.18, -1.1, 0.82, 0.973, 0.29],
  ]) {
    w.addPrism(x, y, z, 7, r, r * 0.61, h, { ...shale, aspectZ: 0.694, topOffsetX: lean, rot: [0.132, x, lean] });
    w.addPrism(x, y - h * 0.282, z, 7, r * 0.774, r * 0.749, h * 0.104, {
      ...clay,
      aspectZ: 0.705,
      topOffsetX: lean * 0.104,
      rot: [0.132, x, lean],
    });
  }
  // A torn service gallery, copper mains with flanged joints, and loose
  // communication cable. The warm-air steam cue uses the left pipe end.
  for (const d of sides) {
    w.addPipe(
      [
        [-3.82, -0.262, 2.929 * d],
        [-2.79, -0.362, 2.893 * d],
        [-1.771, -0.324, 2.907 * d],
        [0.129, -0.391, 2.926 * d],
        [3.72, -0.235, 2.876 * d],
      ],
      0.045,
      8,
      copper
    );
    for (let i = -4; i <= 4; i++) {
      const x = i * 0.858;
      w.box(x, -0.284, 2.922 * d, 0.128, 0.302, 0.139, steel, 0, d * 0.048 * i);
      w.box(x, -0.141, 2.969 * d, 0.194, 0.048, 0.061, i % 4 ? ink : amber);
    }
  }
  for (const x of [-2.7, 2.31]) {
    const y = x < 0 ? -1.713 : -1.032;
    w.addPipe(
      [
        [x, -0.2, 2.756],
        [x, -0.69, 2.871],
        [x, y, 2.842],
        [x + 0.212, y - 0.18, 2.8],
        [x + 0.512, y - 0.178, 2.8],
      ],
      0.104,
      12,
      copper
    );
    for (const h of [-0.482, y + 0.124]) w.drum(x, h, 2.84, 0.137, 0.062, steel, 12);
    w.addCylinder(x + 0.486, y - 0.178, 2.8, 0.132, 0.132, 0.072, 12, { ...iron, axis: 'x' });
    w.addCylinder(x + 0.524, y - 0.178, 2.8, 0.091, 0.091, 0.004, 12, { ...dark, axis: 'x' });
  }
  for (const [from, to, sag] of [
    [-3.72, -2.57, 1.02],
    [-1.97, -0.913, 0.784],
    [0.692, 2.311, 1.372],
    [0.83, 2.344, 1.197],
  ]) {
    const cable: MeshVec3[] = [];
    for (let i = 0; i <= 12; i++)
      cable.push([
        from + ((to - from) * i) / 12,
        -0.281 - sag * Math.sin((Math.PI * i) / 12),
        2.959 - 0.092 * Math.sin((i * Math.PI) / 12),
      ]);
    w.addPipe(cable, 0.021, 5, iron);
  }
}

function lots(models: ModelMap) {
  install(models, 'zFilm_laundry', (w) => {
    // The field laundry carries two gantries and clotheslines, but the
    // close-up needs to see individual drums turn behind the glass.
    w.box(0, 1.382, 1.183, 3.296, 0.216, 0.477, amber);
    for (let j = -2; j <= 2; j++) {
      const x = j * 0.62;
      w.addBeveledBox(x, 0.752, 1.33, 0.594, 0.972, 0.521, 0.051, tile);
      w.addCylinder(x, 0.716, 1.621, 0.257, 0.244, 0.101, 20, { ...porcelain, axis: 'z' });
      w.addCylinder(x, 0.716, 1.68, 0.207, 0.207, 0.024, 20, { ...ink, axis: 'z' });
      w.addCylinder(x, 0.716, 1.694, 0.176, 0.176, 0.019, 20, { ...glass, axis: 'z' });
      w.box(x, 1.129, 1.594, 0.326, 0.046, 0.024, mint);
    }
    for (const side of sides) w.drum(side * 2.17, -0.498, 0.968, 0.121, 0.84, steel);
  });
  install(models, 'zFilm_fragment', brokenDistrict);
  install(models, 'zFilm_shelf', (w) => {
    // A third of the shelf, sharing its radial edges with the other two.
    for (let i = 0; i < 16; i++) {
      const a = (i * tau) / 48,
        b = ((i + 1) * tau) / 48;
      const x = 10 * Math.sin(a),
        z = 10 * Math.cos(a),
        xx = 10 * Math.sin(b),
        zz = 10 * Math.cos(b);
      w.addTriangle([0, 0, 0], [x, 0, z], [xx, 0, zz], null, null, null, i % 5 ? concrete : steel, [0, 1, 0]);
      w.addQuad([x, -0.741, z], [xx, -0.741, zz], [xx, 0, zz], [x, 0, z], iron);
      w.box(0.888 * x, 0.041, 0.888 * z, 1.18, 0.083, 0.18, brass, a + 0.065);
      w.box(0.785 * x, 0.066, 0.785 * z, 0.759, 0.145, 0.1, steel, a + 0.065);
    }
    for (const a of [0, tau / 3]) w.box(4.83 * Math.sin(a), -0.262, 4.83 * Math.cos(a), 0.113, 0.58, 9.653, ink, a);
  });
  install(models, 'zFilm_field', (w) => {
    w.box(0, 0, -0.1, 80, 56, 0.15, dark);
    for (let i = 1; i < 824; i++) {
      const x = 34 * Math.sin(1.516 * i) * Math.cos(0.763 * i),
        y = 24 * Math.sin(0.642 * i) * Math.sin(0.247 * i);
      const r = i % 23 === 0 ? 0.168 : i % 7 === 0 ? 0.103 : 0.067;
      w.plate(x, y, 0.017, r, r, i % 6 ? light : frost);
    }
  });
  install(models, 'zFilm_porthole', (w) => {
    race(w, 1.29, 0.33, 0.371, iron);
    race(w, 1.236, 0.12, 0.393, brass);
    race(w, 1.123, 0.068, 0.416, copper);
    for (let i = 0; i < 12; i++) {
      const a = (tau * i) / 12;
      w.addCylinder(1.364 * Math.sin(a), 0, 1.364 * Math.cos(a), 0.046, 0.046, 0.414, 6, steel);
    }
  });
}

function kitchen(models: ModelMap) {
  install(models, 'zFilm_gingham', (w) => {
    w.box(0, 0, -0.05, 3.24, 2.419, 0.09, ruby);
    for (let j = -6; j <= 6; j++)
      for (let i = -8; i <= 8; i++) {
        if (i % 2 !== 0 || j % 2 !== 0)
          w.plate(0.186 * i, 0.186 * j, 0.001, 0.185, 0.185, i % 2 && j % 2 ? silk : copper);
      }
  });
  install(models, 'zFilm_bowl', (w) => {
    turn(
      w,
      [
        [0, 0.008, silk],
        [0.051, 0.008, porcelain],
        [0.055, 0.002, porcelain],
        [0.066, 0.002, tile],
        [0.07, 0.007, silk],
        [0.07, 0.018, silk],
        [0.093, 0.026, silk],
        [0.112, 0.039, silk],
        [0.13, 0.058, silk],
        [0.145, 0.081, silk],
        [0.157, 0.108, silk],
        [0.162, 0.128, silk],
        [0.166, 0.132, tile],
        [0.166, 0.137, brass],
        [0.17, 0.143, tile],
        [0.171, 0.151, tile],
        [0.168, 0.156, tile],
        [0.159, 0.156, silk],
        [0.154, 0.142, silk],
        [0.148, 0.116, silk],
        [0.137, 0.09, porcelain],
        [0.12, 0.071, porcelain],
        [0.084, 0.047, porcelain],
        [0, 0.039, porcelain],
      ],
      56,
      true
    );
  });
  install(models, 'zFilm_egg', (w) => {
    // A thin hollow shell. The opening remains visible to the kitchen
    // camera as the two cups pivot apart, with a warm inner membrane.
    const inner = paint([0.832, 0.712, 0.551]);
    turn(
      w,
      [
        [0.0335, 0, silk],
        [0.0335, 0.007, silk],
        [0.0325, 0.014, silk],
        [0.031, 0.023, silk],
        [0.027, 0.032, silk],
        [0.021, 0.04, silk],
        [0.014, 0.046, silk],
        [0.008, 0.049, silk],
        [0, 0.05, silk],
        [0, 0.048, inner],
        [0.011, 0.046, inner],
        [0.022, 0.037, inner],
        [0.028, 0.025, inner],
        [0.031, 0.014, inner],
        [0.032, 0.001, inner],
        [0.0335, 0, inner],
      ],
      28,
      true
    );
  });
  install(models, 'zFilm_yolk', (w) => {
    turn(
      w,
      [
        [0, -0.011, lemon],
        [0.019, -0.01, lemon],
        [0.029, -0.004, lemon],
        [0.035, 0.004, lemon],
        [0.034, 0.013, lemon],
        [0.028, 0.022, lemon],
        [0.02, 0.028, lemon],
        [0.009, 0.031, lemon],
        [0, 0.032, lemon],
      ],
      32,
      true
    );
    w.drum(-0.011, 0.029, 0.012, 0.005, 0.004, light, 12, 0.007);
    w.drum(-0.018, 0.027, 0.007, 0.002, 0.004, light, 10);
  });
  install(models, 'zFilm_white', (w) => {
    const albumen = paint([0.994, 0.914, 0.718]);
    turn(
      w,
      [
        [0, 0, silk],
        [0.105, 0.002, silk],
        [0.118, 0.005, albumen],
        [0.127, 0.01, albumen],
        [0.121, 0.014, albumen],
        [0.063, 0.017, albumen],
        [0.031, 0.023, silk],
        [0, 0.021, silk],
      ],
      36,
      true
    );
  });
  install(models, 'zFilm_gimbal', (w) => {
    race(w, 0.25, 0.013, 0.017, brass, 0, 64);
    race(w, 0.251, 0.004, 0.002, copper, -0.009, 64);
    for (const d of sides) {
      w.addCylinder(d * 0.251, 0, 0, 0.016, 0.016, 0.024, 16, { ...copper, axis: 'x' });
      w.addCylinder(d * 0.265, 0, 0, 0.01, 0.01, 0.008, 10, { ...steel, axis: 'x' });
      w.addCylinder(0, 0, d * 0.245, 0.014, 0.014, 0.022, 14, { ...iron, axis: 'z' });
    }
  });
  install(models, 'zFilm_drawer', (w) => {
    w.addBeveledBox(0, 0.892, 0, 0.759, 0.075, 0.737, 0.016, iron);
    w.addBeveledBox(0, 0.959, 0.367, 0.782, 0.213, 0.036, 0.013, tile);
    w.addBeveledBox(0, 0.961, 0.387, 0.721, 0.157, 0.014, 0.006, glass);
    w.addPipe(
      [
        [-0.176, 0.974, 0.39],
        [-0.165, 0.975, 0.43],
        [-0.132, 0.975, 0.449],
        [0.132, 0.975, 0.449],
        [0.165, 0.975, 0.43],
        [0.176, 0.974, 0.39],
      ],
      0.017,
      12,
      brass
    );
    for (const d of sides) {
      w.box(0.371 * d, 0.96, 0, 0.025, 0.1, 0.704, copper);
      w.addCylinder(0.173 * d, 0.974, 0.393, 0.038, 0.038, 0.019, 14, { ...steel, axis: 'z' });
      for (const h of [0.912, 1.008])
        w.addCylinder(0.329 * d, h, 0.399, 0.011, 0.011, 0.014, 8, { ...brass, axis: 'z' });
    }
  });
  install(models, 'zFilm_sample', (w) => {
    turn(
      w,
      [
        [0, 0.004, ink],
        [0.045, 0.004, ink],
        [0.049, 0.017, glass],
        [0.051, 0.043, glass],
        [0.051, 0.231, glass],
        [0.045, 0.26, glass],
        [0.032, 0.281, glass],
        [0.032, 0.293, copper],
        [0.043, 0.294, steel],
        [0.043, 0.313, brass],
        [0.036, 0.324, brass],
        [0, 0.324, steel],
      ],
      18,
      true
    );
    w.plate(0, 0.146, 0.052, 0.046, 0.134, silk);
    for (let i = 0; i < 5; i++) w.plate(-0.006, 0.113 + 0.018 * i, 0.054, i % 2 ? 0.011 : 0.018, 0.004, ink);
  });
  install(models, 'zFilm_cradle', (w) => {
    turn(
      w,
      [
        [0, -0.122, iron],
        [0.395, -0.122, iron],
        [0.443, -0.115, brass],
        [0.493, -0.089, silk],
        [0.539, -0.066, silk],
        [0.561, -0.052, brass],
        [0.57, -0.046, tile],
        [0.592, -0.023, silk],
        [0.592, -0.004, silk],
        [0.571, 0, brass],
        [0, 0, porcelain],
      ],
      32,
      true
    );
    for (let i = 0; i < 12; i++) {
      const a = (i * tau) / 12;
      w.drum(0.519 * Math.sin(a), -0.022, 0.519 * Math.cos(a), 0.021, 0.061, brass, 8);
    }
    for (const d of sides)
      for (const x of [-0.275, 0.275]) {
        w.box(x, -0.136, 0.356 * d, 0.053, 0.176, 0.153, brass, 0, 0, -d * 0.582);
        w.box(x, -0.049, 0.436 * d, 0.074, 0.042, 0.036, arc);
      }
  });
  install(models, 'zFilm_sink', (w) => {
    w.addBeveledBox(0, 0.326, 0, 2.901, 0.652, 1.146, 0.041, tile);
    w.course(0, 0.646, 0, 1.38, 0.018, 0.906, 0.089, iron);
    for (const d of sides) {
      w.addBeveledBox(d * 1.083, 0.798, 0, 0.801, 0.304, 1.179, 0.024, steel);
      w.addBeveledBox(0, 0.798, 0.504 * d, 1.413, 0.304, 0.165, 0.019, steel);
      for (let i = -4; i <= 4; i++) w.addBeveledBox(1.087 * d, 0.952, 0.089 * i, 0.59, 0.016, 0.037, 0.007, porcelain);
      w.addBeveledBox(0.65 * d, 0.318, 0.58, 1.243, 0.536, 0.026, 0.011, glass);
      w.box(d * 0.205, 0.437, 0.603, 0.261, 0.04, 0.037, brass);
    }
    w.drum(0, 0.663, 0, 0.091, 0.012, steel, 24);
    for (let j = 0; j < 8; j++)
      w.drum(0.064 * Math.cos((j * tau) / 8), 0.674, 0.064 * Math.sin((j * tau) / 8), 0.014, 0.006, ink, 8);
    w.drum(-0.422, 1.271, 0.141, 0.036, 0.036, brass, 16);
    for (const side of sides) w.box(0, 0.981, 0.428 * side, 1.449, 0.055, 0.047, porcelain);
    w.addPipe(
      [
        [-0.74, 0.944, 0.329],
        [-0.74, 1.284, 0.329],
        [-0.676, 1.357, 0.251],
        [-0.422, 1.357, 0.141],
        [-0.422, 1.263, 0.141],
      ],
      0.028,
      10,
      steel
    );
  });
  install(models, 'zFilm_spore', (w) => {
    w.addPipe(
      [
        [0, 0.01, 0],
        [0.027, 0.126, 0.023],
        [0.124, 0.317, 0.016],
        [0.208, 0.503, 0],
        [0.181, 0.633, -0.071],
        [0.12, 0.674, -0.102],
      ],
      0.043,
      7,
      leaf
    );
    w.addPrism(0.127, 0.671, -0.099, 9, 0.018, 0.064, 0.124, { ...mint, topOffsetX: -0.048 });
    for (const d of sides)
      w.addPrism(0.104, 0.279, 0.021, 6, 0.021, 0.061, 0.209, { ...leaf, topOffsetZ: 0.122 * d, topOffsetX: 0.094 });
  });
}

export function fractureModels(models: ModelMap) {
  mechanisms(models);
  closeProps(models);
  lift(models);
  cast(models);
  lots(models);
  kitchen(models);
}
