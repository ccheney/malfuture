// Exposed Vitrix, its parent stone and worked salvage. All dimensions are
// local to the existing resource instance. The collector still reads the
// original footprint, depletion state and crystal type.
import type { MeshBuilder, MeshVec3 } from '../../engine/meshBuilder.js';
import { PALETTE } from '../palette.js';
import { Workshop, ink, iron, steel, brass, amber, copper, soil, leaf, paint } from './workshop.js';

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
  const m = new Workshop(),
    sulphur = paint([0.701, 0.831, 0.227], 0.46),
    jade = paint([0.094, 0.594, 0.326], 0.52);
  m.drum(0, 0, -0.042, 0.937, 0.186, iron, 11, 1.07, 0.79);
  m.drum(0, 0.093, -0.042, 0.749, 0.052, jade, 11, 0.82, 0.79);
  m.drum(0, 0.128, -0.042, 0.443, 0.045, sulphur, 9, 0.535, 0.69);
  for (let i = 0; i < 9; i++) {
    const a = i * 0.698,
      r = 0.863 + 0.136 * Math.cos(i * 1.52),
      h = 0.211 + (i % 3) * 0.125;
    const x = Math.cos(a) * r,
      z = Math.sin(a) * r * 0.815;
    m.addPrism(x, 0.037, z, 5, 0.169, 0.335, h, { ...ink, topOffsetX: x * 0.12, aspectZ: 0.86, angleOffset: a });
    m.drum(x * 1.12, 0.039 + h / 2, z, 0.169, 0.039, i % 3 ? leaf : soil, 5, 0.186);
    if (i % 2 === 0) m.drum(x * 0.77, 0.165, z * 0.77, 0.036, 0.24, sulphur, 5, 0.091);
  }
  return m;
}

export function recyclingHardware(base: MeshBuilder, rotor: MeshBuilder) {
  for (let n = 0; n < 3; n++) {
    const a = (n * 2 * Math.PI) / 3;
    const cell = new Workshop();
    cell.box(0, 0.402, 1, 0.469, 0.381, 0.493, iron);
    cell.box(0, 0.609, 1, 0.517, 0.064, 0.534, copper);
    cell.plate(0, 0.418, 1.249, 0.38, 0.111, amber);
    cell.beam([0, 0.621, 1], [0, 1.157, 0.284], 0.116, steel);
    cell.box(0, 0.914, 0.639, 0.143, 0.087, 0.174, brass);
    base.merge(cell, 0, 0, 0, 0, a, 0);
    const arm = new Workshop();
    arm.box(0, 0.024, 0.354, 0.097, 0.116, 0.578, iron);
    arm.box(0.114, 0.046, 0.623, 0.368, 0.133, 0.097, steel, -0.31);
    arm.box(0.161, 0.049, 0.677, 0.187, 0.083, 0.027, amber, -0.31);
    rotor.merge(arm, 0, 0, 0, 0, a, 0);
  }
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
