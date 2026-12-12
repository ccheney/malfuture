// Exposed Vitrix, its parent stone and worked salvage. All dimensions are
// local to the existing resource instance. The collector still reads the
// original footprint, depletion state and crystal type.
import type { MeshBuilder, MeshVec3 } from '../../engine/meshBuilder.js';
import { facet } from './sites/fittings.js';
import { PALETTE } from '../palette.js';
import { Workshop, iron, steel, brass, amber, copper, soil, leaf, paint } from './workshop.js';

export function reef(electric: boolean) {
  const m = new Workshop();
  const basalt = paint([0.189, 0.198, 0.262]);
  const seam = paint(electric ? PALETTE.vitrix.voltaicMid : PALETTE.vitrix.viridianMid, 1.16, 0, 0.73);
  const crown = paint(electric ? PALETTE.vitrix.voltaicCore : PALETTE.vitrix.viridianCore, 1.52, 0, 0.81);
  m.drum(0, -0.014, 0, 0.471, 0.265, electric ? basalt : soil, 7, 0.642, 0.81);
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4,
      r = 0.401 + (i % 3) * 0.056;
    m.drum(
      r * Math.sin(a),
      0.018,
      r * Math.cos(a),
      0.103,
      0.248 + (i % 2) * 0.106,
      i % 2 ? basalt : electric ? iron : leaf,
      5,
      0.223,
      0.76
    );
  }
  // Offset the shoulder of each blade along its growth vector. The point
  // is a second cut, tilted back from the bright edge of the long prism.
  const count = electric ? 10 : 9;
  for (let i = 0; i < count; i++) {
    const a = i * 2.399 + (electric ? 0.28 : 0),
      dx = Math.cos(a),
      dz = Math.sin(a);
    const spread = i === 0 ? 0 : i < 4 ? 0.21 : 0.43;
    const h = (electric ? 1.36 : 1.2) * (i === 0 ? 1 : i < 4 ? 0.92 - 0.081 * i : 0.61 - 0.047 * (i - 4));
    const width = (i === 0 ? 0.192 : i < 4 ? 0.136 : 0.087) * (electric ? 0.94 : 1);
    const tilt = i === 0 ? 0.082 : i < 4 ? 0.215 : 0.176;
    const mid = h * (electric ? 0.61 : 0.719),
      top: MeshVec3 = [dx * (spread + tilt * 1.33), h, dz * (spread + tilt * 1.33)];
    const n = electric ? 5 : 6;
    const foot: MeshVec3[] = [],
      shoulder: MeshVec3[] = [];
    for (let k = 0; k < n; k++) {
      const theta = (k * Math.PI * 2) / n + a;
      const x = Math.cos(theta) * width,
        z = Math.sin(theta) * width;
      foot.push([dx * spread + x, 0.044, dz * spread + z]);
      shoulder.push([
        dx * (spread + tilt) + x * 0.82,
        mid + h * 0.076 * Math.cos(theta - a),
        dz * (spread + tilt) + z * 0.82,
      ]);
    }
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      m.addQuad(foot[k], shoulder[k], shoulder[j], foot[j], seam);
      m.addTriangle(shoulder[k], top, shoulder[j], null, null, null, crown);
    }
  }
  return m;
}

export function mineralSpring() {
  // A fault exposing the mother vein. Its crystal fans grow along two
  // opposing banks, leaving the bright liquid at the bottom visible.
  const m = new Workshop();
  const jade = paint([0.063, 0.347, 0.222], 0.18);
  const aquifer = paint([0.141, 0.762, 0.424], 0.48);
  const crystal = paint([0.254, 0.819, 0.371], 0.42);
  const tip = paint([0.716, 1, 0.543], 0.85);
  const shale = paint([0.163, 0.223, 0.232]);
  for (let j = 0; j < 3; j++) {
    const x = (j - 1) * 0.594,
      z = 0.181 * Math.sin(j * 2.17),
      r = j === 1 ? 0.677 : 0.472;
    m.addPrism(x, 0.012, z, 7, r, r * 1.184, 0.217, { ...shale, aspectZ: 0.881, angleOffset: j });
    m.addPrism(x, 0.133 + 0.014 * j, z, 7, r * 0.831, r * 0.958, 0.088, { ...jade, aspectZ: 0.842, angleOffset: j });
    m.addPrism(x, 0.181 + 0.014 * j, z, 7, r * 0.623, r * 0.768, 0.028, { ...aquifer, aspectZ: 0.627, angleOffset: j });
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const x = (i - 3) * 0.301;
      const z = s * (0.612 - 0.181 * x * x) + 0.096 * Math.sin(i * 1.523);
      const a = i * 2.33 + s * 0.473;
      const h = (1 + Math.sin(a)) * 0.092 + 0.178;
      m.addPrism(x, h * 0.34, z, 5, 0.21, 0.32, h, {
        ...shale,
        topOffsetX: 0.067 * x,
        topOffsetZ: 0.063 * s,
        angleOffset: a,
      });
      facet(m, x, 0.117, z + 0.203 * s, 0.207, 0.198, 0.029, soil, jade, a);
      if ((i < 3 && s < 0) || (i > 4 && s > 0)) {
        const h1 = 0.531 + 0.426 * Math.cos(a * 0.73) ** 2;
        const ox = 0.22 * x,
          oz = 0.167 * s;
        m.addPrism(x, h1 * 0.5 + 0.166, z, 5, 0.116, 0.169, h1, {
          ...crystal,
          topOffsetX: ox,
          topOffsetZ: oz,
          angleOffset: a,
        });
        m.addPrism(x + ox, h1 + 0.295, z + oz, 5, 0, 0.117, 0.268, {
          ...tip,
          topOffsetX: ox * 0.45,
          topOffsetZ: oz * 0.43,
          angleOffset: a,
        });
        facet(m, x - 0.144, h, z + 0.049, 0.093, h1 * 0.56, -0.067, crystal, tip, a);
      } else facet(m, x, 0.198, z - 0.145 * s, 0.096, 0.248, 0.16 * x, jade, crystal, a);
    }
  }
  return m;
}

export function recoveryCache(m: MeshBuilder) {
  const rack = new Workshop();
  for (const sign of [-1, 1]) {
    rack.box(0.796 * sign, 0.366, 0.096, 0.187, 0.604, 0.765, iron, 0, -0.358 * sign);
    for (const x of [-0.39, 0, 0.39]) rack.box(x, 0.327, 0.922 * sign, 0.33, 0.107, 0.112, sign === 1 ? brass : copper);
  }
  for (let i = 0; i < 4; i++)
    rack.addPrism(0.359 + i * 0.106, 0.647, 0.613, 6, 0.046, 0.046, 0.552, {
      ...steel,
      axis: 'z',
      rot: [0.194, 0.469, 0],
    });
  rack.box(0, 1.135, 0, 0.52, 0.036, 0.27, iron);
  rack.box(0, 1.173, 0, 0.388, 0.054, 0.24, amber);
  m.merge(rack);
}
