/** Common fabrication tools for the pearl shells and pierced gold framework in the Aurelia sheets. */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { CpuMesh, MaterialDef as Mat, ModelPart, Vec3Tuple as V } from '../../models.js';
import type { BuildingBuilderContext } from '../primitives.js';
import type { AureliaPalette as Paint } from './palette.js';
import { soften } from './sculpt.js';

export const turn = Math.PI * 2;
export const sides = [-1, 1] as const;

// Register only articulated or selectively visible geometry as separate draw calls.
export function campus(ctx: BuildingBuilderContext, P: Paint, id: string, w: number, h: number, upgradeHeight = 0) {
  const builds: Record<
    string,
    { mesh: MeshBuilder; pivot: V; parent: string | null; minTier?: number; maxTier?: number }
  > = {};
  function part(role: string, pivot: V = [0, 0, 0], parent: string | null = null, minTier?: number, maxTier?: number) {
    if (builds[role]) throw new Error('Duplicate Aurelia part ' + id + '.' + role);
    const mesh = new ctx.MeshBuilder();
    builds[role] = { mesh, pivot, parent, minTier, maxTier };
    return mesh;
  }
  const body = part('body');
  const wall = id.startsWith('wall');
  const trap = id === 'sleeper';
  const height = trap ? 0.08 : 0.2;
  const W = 2 * w - 0.16,
    D = 2 * h - 0.16;
  const cut = Math.min(w, h) * 0.14;
  // Every plot is a dark marble floor inside a white kerb, with one gold line let into the stone.
  if (wall || trap)
    shell(body, 0, 0, cut, [
      [0, W, D],
      [height * 0.68, W, D, P.navyDeep],
      [height, W - 0.1, D - 0.1, P.navySlate],
    ]);
  else {
    shell(body, 0, 0, cut, [
      [0, W, D],
      [height * 0.6, W, D, P.navyDeep],
      [height, W - 0.09, D - 0.09, P.silverPearl],
      [height, W - 0.34, D - 0.34, P.silverPearl],
      [height, W - 0.46, D - 0.46, P.gold],
      [height, W - 0.48, D - 0.48, P.navySlate],
    ]);
    for (const s of sides)
      for (const t of sides)
        decal(body, s * (w - 0.6), height + 0.012, t * (h - 0.6), 0.17, 0.17, P.solarisSoft, turn / 8);
  }
  if (upgradeHeight > 0) {
    const rig = part('upgradeRig');
    for (const s of sides) {
      for (const t of sides) {
        const x = s * (w - 0.39),
          z = t * (h - 0.39);
        rig.addPrism(x, upgradeHeight / 2, z, 5, 0.09, 0.14, upgradeHeight, P.factionGold);
        rig.addBox(x, upgradeHeight, z, 0.29, 0.31, 0.29, P.solarisGlow);
      }
      rig.addBox(0, upgradeHeight, s * (h - 0.39), W - 0.6, 0.08, 0.065, P.solarisGlow);
      rig.addBox(s * (w - 0.39), upgradeHeight, 0, 0.065, 0.08, D - 0.6, P.solarisGlow);
    }
  }
  function finish() {
    const parts: Record<string, ModelPart<CpuMesh>> = {};
    for (const [key, { mesh, pivot, parent, minTier, maxTier }] of Object.entries(builds)) {
      const result = ctx.makePart(soften(mesh), pivot, parent);
      if (minTier) result.minTier = minTier;
      if (maxTier) result.maxTier = maxTier;
      parts[key] = result;
    }
    return ctx.makeNativeModel(id, parts, { w, h, faction: 'aurelia' });
  }
  return { body, part, finish };
}

// Profiles are given bottom to top. The material belongs to the band ending at that row.
// Stitching adjacent bands avoids hidden cylinders and coplanar intersections.
type ShellRow = [y: number, width: number, depth: number, material?: Mat, dx?: number, dz?: number];
export function shell(m: MeshBuilder, x: number, z: number, cut: number, rows: ShellRow[], underside?: Mat) {
  const loop = ([y, w, d, , dx = 0, dz = 0]: ShellRow): V[] => {
    const X = x + dx,
      Z = z + dz,
      a = w / 2,
      b = d / 2,
      c = Math.min(cut, a * 0.95, b * 0.95);
    return [
      [X + a, y, Z - b + c],
      [X + a, y, Z + b - c],
      [X + a - c, y, Z + b],
      [X - a + c, y, Z + b],
      [X - a, y, Z + b - c],
      [X - a, y, Z - b + c],
      [X - a + c, y, Z - b],
      [X + a - c, y, Z - b],
    ];
  };
  let prev = loop(rows[0]);
  if (underside) for (let i = 1; i < 7; i++) m.addTriangle(prev[0], prev[i], prev[i + 1], null, null, null, underside);
  for (let j = 1; j < rows.length; j++) {
    const next = loop(rows[j]);
    for (let i = 0; i < 8; i++) {
      const k = (i + 1) % 8;
      m.addQuad(prev[i], next[i], next[k], prev[k], rows[j][3]);
    }
    prev = next;
  }
  for (let i = 1; i < 7; i++) m.addTriangle(prev[0], prev[i + 1], prev[i], null, null, null, rows[rows.length - 1][3]);
}

type Rim = [height: number, radius: number, material?: Mat];
/** Revolve a profile. Open ends allow both hollow wells and floating rings. */
export function lathe(m: MeshBuilder, x: number, z: number, n: number, rows: Rim[], cap = true, offset = Math.PI / n) {
  const loop = ([y, r]: Rim): V[] =>
    Array.from({ length: n }, (_, i) => [
      x + Math.cos(offset + (turn * i) / n) * r,
      y,
      z + Math.sin(offset + (turn * i) / n) * r,
    ]);
  let prev = loop(rows[0]);
  for (let j = 1; j < rows.length; j++) {
    const next = loop(rows[j]);
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n;
      m.addQuad(prev[i], next[i], next[k], prev[k], rows[j][2]);
    }
    prev = next;
  }
  if (cap)
    for (let i = 1; i < n - 1; i++)
      m.addTriangle(prev[0], prev[i + 1], prev[i], null, null, null, rows[rows.length - 1][2]);
}

export function hoop(m: MeshBuilder, r: number, w: number, h: number, mat: Mat, tilt = 0, bank = 0, n = 16, y = 0) {
  const ring = new MeshBuilder();
  const u = h / 2;
  lathe(
    ring,
    0,
    0,
    n,
    [
      [-u, r],
      [u, r, mat],
      [u, r - w, mat],
      [-u, r - w, mat],
      [-u, r, mat],
    ],
    false
  );
  m.merge(ring, 0, y, 0, tilt, 0, bank);
}

export function halo(m: MeshBuilder, P: Paint, r: number, beams = false) {
  // Continuous pierced band, including the inner cyan ribbon visible through the opening.
  const h = 0.095 * r;
  lathe(
    m,
    0,
    0,
    20,
    [
      [-h, r],
      [-h * 0.38, r, P.gold],
      [h * 0.38, r, P.conduit],
      [h, r, P.gold],
      [h, r * 0.83, P.factionGold],
      [-h, r * 0.83, P.solarisSoft],
      [-h, r, P.goldDeep],
    ],
    false
  );
  const clasp = new MeshBuilder();
  clasp.addBox(r * 0.92, 0, 0, r * 0.24, h * 2.7, r * 0.22, P.goldDeep);
  clasp.addBox(r * 0.92, h * 0.2, 0, r * 0.25, h * 2.45, r * 0.175, P.gold);
  clasp.addBox(r * 1.045, 0, 0, 0.025, r * 0.14, r * 0.09, P.indicator);
  if (beams)
    clasp.addPipe(
      [
        [r * 0.83, 0, 0],
        [0, -r * 0.58, 0],
      ],
      0.019,
      4,
      P.solarisGlow
    );
  radial(m, clasp, 4);
}

export function radial(m: MeshBuilder, segment: MeshBuilder, count: number, start = 0, x = 0, z = 0) {
  for (let i = 0; i < count; i++) m.merge(segment, x, 0, z, 0, start + (i * turn) / count);
}

// Sweep rectangular sections through an XY profile. Each row describes the centre
// and half-vector across a mitre, so curved ribs have unbroken edges at the joints.
type Mitre = [x: number, y: number, dx: number, dy?: number];
export function rib(m: MeshBuilder, z: number, depth: number, rows: Mitre[], mat: Mat, side = mat) {
  const loop = ([x, y, dx, dy = 0]: Mitre): V[] => [
    [x - dx, y - dy, z - depth / 2],
    [x + dx, y + dy, z - depth / 2],
    [x + dx, y + dy, z + depth / 2],
    [x - dx, y - dy, z + depth / 2],
  ];
  let prev = loop(rows[0]);
  const [x0, y0] = rows[0];
  m.addQuad(prev[0], prev[1], prev[2], prev[3], side, [x0 - rows[1][0], y0 - rows[1][1], 0]);
  for (let j = 1; j < rows.length; j++) {
    const next = loop(rows[j]);
    const dx = rows[j][2] + rows[j - 1][2],
      dy = (rows[j][3] ?? 0) + (rows[j - 1][3] ?? 0);
    m.addQuad(prev[0], prev[1], next[1], next[0], side, [0, 0, -1]);
    m.addQuad(prev[3], prev[2], next[2], next[3], side, [0, 0, 1]);
    m.addQuad(prev[0], prev[3], next[3], next[0], mat, [-dx, -dy, 0]);
    m.addQuad(prev[1], prev[2], next[2], next[1], mat, [dx, dy, 0]);
    prev = next;
  }
  const n = rows.length - 1;
  m.addQuad(prev[0], prev[1], prev[2], prev[3], mat, [rows[n][0] - rows[n - 1][0], rows[n][1] - rows[n - 1][1], 0]);
}

// Two triangles for a painted mark. Use a slight offset from the substrate.
export function decal(m: MeshBuilder, x: number, y: number, z: number, w: number, d: number, mat: Mat, a = 0) {
  const c = Math.cos(a),
    s = Math.sin(a);
  const v = (i: number, j: number): V => [x + (i * w * c + j * d * s) / 2, y, z + (j * d * c - i * w * s) / 2];
  m.addQuad(v(-1, 1), v(1, 1), v(1, -1), v(-1, -1), mat);
}
export function vent(m: MeshBuilder, P: Paint, x: number, y: number, z: number, w: number, d: number, count = 5) {
  decal(m, x, y + 0.012, z, w, d, P.navyDeep);
  for (let i = 0; i < count; i++)
    decal(m, x, y + 0.022, z + d * ((i + 0.5) / count - 0.5), w * 0.84, (d * 0.45) / count, P.navySlate);
}
export function steps(m: MeshBuilder, P: Paint, x: number, z: number, w: number, d: number, h: number, base = 0.2) {
  const count = 6;
  for (let i = 0; i < count; i++) {
    const y = base + ((i + 1) * h) / count,
      front = z + d / 2 - (i * d) / count,
      back = front - d / count;
    m.addQuad([x - w / 2, y, front], [x + w / 2, y, front], [x + w / 2, y, back], [x - w / 2, y, back], P.pearlBright);
    m.addQuad(
      [x - w / 2, y - h / count, front],
      [x + w / 2, y - h / count, front],
      [x + w / 2, y, front],
      [x - w / 2, y, front],
      P.navySlate
    );
  }
  const rail = new MeshBuilder();
  rib(
    rail,
    0,
    0.12,
    [
      [-d / 2, h * 0.54 + 0.03, 0, h * 0.54 + 0.03],
      [d / 2, h * 0.12, 0, h * 0.12],
    ],
    P.pearlBright,
    P.silverPearl
  );
  for (const s of sides) m.merge(rail, x + s * (w / 2 + 0.06), base, z, 0, -turn / 4);
}
export function mast(m: MeshBuilder, P: Paint, x: number, y: number, z: number, h: number) {
  m.addPrism(x, y + h * 0.14, z, 6, 0.072, 0.12, h * 0.32, P.navySlate);
  m.addPrism(x, y + h * 0.58, z, 5, 0.018, 0.048, h * 0.84, P.silverPearl);
  m.addBox(x, y + h, z, 0.075, 0.09, 0.075, P.strobeWarn);
}
export function pearlDish(m: MeshBuilder, P: Paint, r: number) {
  m.addPrism(0, r * 0.43, 0, 6, r * 0.12, r * 0.25, r * 0.88, P.navySlate);
  const cup = new MeshBuilder();
  lathe(cup, 0, 0, 10, [
    [0, r * 0.16],
    [r * 0.18, r * 0.67, P.silverPearl],
    [r * 0.4, r, P.pearlBright],
    [r * 0.48, r, P.factionGold],
    [r * 0.15, r * 0.14, P.silverPearl],
  ]);
  cup.addPrism(0, r * 0.53, 0, 5, 0.024, 0.042, r * 0.86, P.navy);
  cup.addBox(0, r * 0.97, 0, 0.08, 0.09, 0.08, P.solarisGlow);
  m.merge(cup, 0, r * 0.8, 0, 1);
}
export function orb(m: MeshBuilder, P: Paint, r: number) {
  lathe(m, 0, 0, 12, [
    [-r * 0.96, r * 0.24],
    [-r * 0.7, r * 0.71, P.solarisSoft],
    [-r * 0.1, r * 0.99, P.solarisSoft],
    [r * 0.38, r * 0.92, P.solarisGlow],
    [r * 0.78, r * 0.62, P.solarisGlow],
    [r * 0.98, r * 0.18, P.pearlBright],
  ]);
}

interface Storey {
  r: number;
  y: number;
  h: number;
  deck: Mat;
  n?: number;
  x?: number;
  z?: number;
  lit?: Mat;
}
/** One storey of a liner: a white bulwark, a recessed band of lit glass, then a gilded overhanging deck. */
export function terrace(
  m: MeshBuilder,
  P: Paint,
  { r, y, h, deck, n = 16, x = 0, z = 0, lit = P.solarisSoft }: Storey
) {
  lathe(m, x, z, n, [
    [y, r * 0.97],
    [y + h * 0.36, r * 0.92, P.pearl],
    [y + h * 0.4, r * 0.86, P.navy],
    [y + h * 0.7, r * 0.86, lit],
    [y + h * 0.76, r, P.navyDeep],
    [y + h * 0.9, r * 1.015, P.gold],
    [y + h, r * 0.985, P.pearlBright],
    [y + h, r * 0.87, P.pearlBright],
    [y + h, r * 0.86, deck],
  ]);
}

/** Copies of one sail set in a ring, like the petals of a lotus. */
export function petals(m: MeshBuilder, count: number, start: number, draw: (petal: MeshBuilder) => void) {
  const petal = new MeshBuilder();
  draw(petal);
  radial(m, petal, count, start);
}

export function hexDock(m: MeshBuilder, P: Paint, x: number, z: number, r: number, y = 0.2) {
  lathe(m, x, z, 6, [
    [y, r],
    [y + r * 0.3, r * 0.8, P.navy],
    [y + r * 0.44, r, P.pearl],
    [y + r * 0.46, r * 0.73, P.gold],
    [y + r * 0.48, r * 0.63, P.pearlBright],
  ]);
}
