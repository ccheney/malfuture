/** Glassbone frames use the same carbon, porcelain and optical glass as the arcology. */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelPart, Vec3Tuple } from '../../models.js';
import type { FeedPath } from '../feed.js';
import type { GlassbonePalette } from '../../buildings/glassbone/palette.js';

export type Kit = { ctx: ModelFactoryHelpers; p: GlassbonePalette };
export type Point = Vec3Tuple;
type Paint = MaterialDef;
export const sides = [-1, 1] as const;
export const makeMesh = () => new MeshBuilder();

export function frame({ ctx, p }: Kit, id: string, radius: number) {
  const parts: Record<string, ModelPart<CpuMesh>> = {};
  const reflections: Array<() => void> = [];
  const pieces: Array<() => void> = [];
  function part(role: string, pivot: Point = [0, 0, 0], parent: string | null = null) {
    const m = new ctx.MeshBuilder();
    pieces.push(() => {
      parts[role] = ctx.makePart(m, pivot, parent);
    });
    return m;
  }

  // Author the right half once, reflect the complete subassembly about the vehicle centre.
  function pair(role: string, [x, y, z]: Point, parent: string | null = null) {
    const right = part(role + 'R', [x, y, z], parent);
    const left = part(role + 'L', [-x, y, z], parent);
    reflections.push(() => {
      left.merge(right, { scale: [-1, 1, 1] });
    });
    return right;
  }

  function finish(feedPath?: FeedPath) {
    for (const reflect of reflections) reflect();
    for (const piece of pieces) piece();
    return ctx.makeModel(id, parts, { faction: 'glassbone', radius, ...(feedPath && { feedPath }) });
  }
  return { p, body: part('body'), part, pair, finish };
}

export function mirror(m: MeshBuilder, half: MeshBuilder) {
  m.merge(half).merge(half, { scale: [-1, 1, 1] });
}

/** A section is [longitudinal station, height of centre, width, thickness, lateral shift].
 * Connect the six hard chines directly. The inlay follows the two sloping shoulders. */
type Station = [number, number, number, number, number?];
export function shell(
  m: MeshBuilder,
  p: GlassbonePalette,
  stations: Station[],
  crown = p.carbon,
  cheek = p.slate,
  inlay?: Paint,
  skirt = p.ink
) {
  const rings = stations.map(([z, y, w, h, x = 0]): Point[] => [
    [x - w * 0.3, y + h * 0.5, z],
    [x + w * 0.3, y + h * 0.5, z],
    [x + w * 0.5, y + h * 0.07, z],
    [x + w * 0.36, y - h * 0.5, z],
    [x - w * 0.36, y - h * 0.5, z],
    [x - w * 0.5, y + h * 0.07, z],
  ]);
  const colors = [crown, cheek, skirt, skirt, skirt, cheek];
  const normals: Point[] = [
    [0, 1, 0],
    [1, 1, 0],
    [1, -1, 0],
    [0, -1, 0],
    [-1, -1, 0],
    [-1, 1, 0],
  ];
  for (let k = 1; k < rings.length; k++) {
    const a = rings[k - 1],
      b = rings[k];
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      // Split non-planar faces along a reflected diagonal, including the inset.
      const u = i > 3 ? j : i,
        v = i > 3 ? i : j;
      const face = (l: Point, r: Point, s: Point, t: Point, paint: Paint) => {
        m.addTriangle(l, r, s, null, null, null, paint, normals[i]);
        m.addTriangle(l, s, t, null, null, null, paint, normals[i]);
      };
      if (inlay && (i === 1 || i === 5)) {
        const at = (r: Point[], f: number): Point => [
          r[u][0] + (r[v][0] - r[u][0]) * f,
          r[u][1] + (r[v][1] - r[u][1]) * f,
          r[u][2],
        ];
        const aa = at(a, 0.55),
          ab = at(a, 0.82),
          ba = at(b, 0.55),
          bb = at(b, 0.82);
        face(a[u], aa, ba, b[u], cheek);
        face(aa, ab, bb, ba, inlay);
        face(ab, a[v], b[v], bb, cheek);
      } else face(a[u], a[v], b[v], b[u], colors[i]);
    }
  }
  for (const sign of sides) {
    const ring = rings[sign > 0 ? rings.length - 1 : 0];
    for (let i = 1; i < 5; i++) m.addTriangle(ring[0], ring[i], ring[i + 1], null, null, null, skirt, [0, 0, sign]);
  }
}

/** Tapered buttress, from [y, z, width, depth, x] stations. */
export function spar(
  m: MeshBuilder,
  p: GlassbonePalette,
  path: Station[],
  face = p.white,
  cheek = p.steel,
  seam?: Paint
) {
  const upright = makeMesh();
  shell(upright, p, path, face, cheek, seam, p.carbon);
  // Exchange longitudinal and elevation axes. Merge also corrects the winding.
  m.merge(upright, { rot: [Math.PI / 2, 0, 0], scale: [1, 1, -1] });
}

/** Swept foil. Each station gives [span, elevation, chord centre, chord length, depth].
 * The leading edge and the raised trailing lip are separate materials in the fold. */
export function foil(
  m: MeshBuilder,
  p: GlassbonePalette,
  sections: Station[],
  top = p.carbon,
  leading = p.white,
  lip = p.team
) {
  const rings = sections.map(([x, y, z, d, h = 0.08]): Point[] => [
    [x, y - h * 0.4, z - d * 0.5],
    [x, y + h * 0.5, z - d * 0.27],
    [x, y + h * 0.08, z + d * 0.32],
    [x, y - h * 0.32, z + d * 0.5],
  ]);
  const colors = [lip, top, leading, p.ink];
  const normal: Point[] = [
    [0, 1, -1],
    [0, 1, 0],
    [0, 1, 1],
    [0, -1, 0],
  ];
  for (let k = 1; k < rings.length; k++) {
    const a = rings[k - 1],
      b = rings[k];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      m.addQuad(a[i], a[j], b[j], b[i], colors[i], normal[i]);
    }
  }
  for (const sign of sides) {
    const [a, b, c, d] = rings[sign > 0 ? rings.length - 1 : 0];
    m.addQuad(a, b, c, d, p.steel, [sign, 0, 0]);
  }
}

/** A through-hole with colored facets cut into its rim. Axis Y by default. */
export function halo(
  m: MeshBuilder,
  pos: Point,
  radius: number,
  width: number,
  h: number,
  count: number,
  top: Paint,
  inner: Paint,
  edge: Paint,
  axis: 'x' | 'y' | 'z' = 'y'
) {
  const hoop = makeMesh();
  function point(i: number, r: number, y: number): Point {
    const angle = ((i + 0.5) * Math.PI * 2) / count;
    return [r * Math.cos(angle), y, r * Math.sin(angle)];
  }
  for (let i = 0; i < count; i++) {
    const a = point(i, radius, h * 0.5),
      b = point(i + 1, radius, h * 0.5);
    const c = point(i + 1, radius - width, h * 0.5),
      d = point(i, radius - width, h * 0.5);
    const e = point(i, radius, -h * 0.5),
      f = point(i + 1, radius, -h * 0.5);
    const g = point(i + 1, radius - width, -h * 0.5),
      j = point(i, radius - width, -h * 0.5);
    hoop.addQuad(a, b, c, d, i % 4 === 0 ? inner : top, [0, 1, 0]);
    hoop.addQuad(e, f, g, j, edge, [0, -1, 0]);
    hoop.addQuad(a, b, f, e, edge, [a[0] + b[0], 0, a[2] + b[2]]);
    hoop.addQuad(c, d, j, g, inner, [-a[0] - b[0], 0, -a[2] - b[2]]);
  }
  m.merge(hoop, ...pos, axis === 'z' ? Math.PI / 2 : 0, 0, axis === 'x' ? -Math.PI / 2 : 0);
}

export function optic(m: MeshBuilder, p: GlassbonePalette, [x, y, z]: Point, r: number, tint = p.cyan, rim = p.gold) {
  m.addPrism(x, y, z, 6, r * 0.9, r * 1.16, 0.66 * r, { ...rim, axis: 'z' });
  m.addPrism(x, y, z + r * 0.42, 6, r * 0.72, r * 0.75, 0.2 * r, { ...p.ink, axis: 'z', capBottom: false });
  m.addPrism(x, y, z + r * 0.65, 6, r * 0.28, r * 0.58, 0.3 * r, { ...tint, axis: 'z', capBottom: false });
}

/** Hover jets with a dark throat, luminous iris and cooling vanes on top. */
export function jet(m: MeshBuilder, p: GlassbonePalette, [x, y, z]: Point, w: number, h: number, d: number) {
  shell(
    m,
    p,
    [
      [z, y, w, h, x],
      [z + d * 0.34, y + 0.04 * h, w * 1.2, h * 1.2, x],
      [z + d, y, w * 0.67, h * 0.76, x],
    ],
    p.slate,
    p.carbon,
    p.cyan
  );
  m.addPrism(x, y, z - d * 0.013, 6, w * 0.41, w * 0.34, d * 0.03, {
    ...p.cyan,
    axis: 'z',
    aspectZ: (h * 0.68) / w,
    capTop: false,
  });
  for (let i = 0; i < 3; i++)
    m.addBox(
      x,
      y + h * (0.61 - i * 0.04),
      z + d * (0.42 + i * 0.115),
      w * (0.57 - i * 0.05),
      h * 0.1,
      d * 0.062,
      p.ink
    );
}

/** Telescoping luminous jet plume with its local nose at the outlet. */
export function plume(m: MeshBuilder, p: GlassbonePalette, x: number, w: number, length: number) {
  m.addPrism(x, 0, -length * 0.5, 5, w * 0.5, 0, length, { ...p.blue, axis: 'z', aspectZ: 0.52, capTop: false });
  m.addPrism(x, 0.005, -length * 0.28, 5, w * 0.38, 0, length * 0.62, {
    ...p.ice,
    axis: 'z',
    aspectZ: 0.81,
    capTop: false,
  });
}
