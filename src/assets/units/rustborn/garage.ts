/** The convoy shop. Parts are authored about their own hinges, in model space. */
import { MeshBuilder, VERTEX_STRIDE } from '../../../engine/meshBuilder.js';
import type { MaterialDef, ModelFactoryHelpers, ModelPart, Vec3Tuple } from '../../models.js';
import type { RustbornPalette } from '../../buildings/rustborn/palette.js';

export type Plate = MaterialDef;
export type Point = Vec3Tuple;
export type Metal = MeshBuilder;
export type Paint = RustbornPalette;
export type Shop = ModelFactoryHelpers & { paint: Paint };
export const sides = [-1, 1] as const;
export const hand = (side: number) => (side < 0 ? 'L' : 'R');

/** One casting can wear several paints. Each face picks its own by the way it looks. */
export interface Coat {
  top: Plate;
  side?: Plate;
  front?: Plate;
  under?: Plate;
}
export type Finish = Plate | Coat;

function facing(finish: Finish, ny: number, nz: number): Plate {
  if (!('top' in finish)) return finish as Plate;
  const { top, side = top, front = side, under = side } = finish as Coat;
  if (ny > 0.5) return top;
  if (ny < -0.4) return under;
  return nz > 0.6 ? front : side;
}

export function rig(shop: Shop) {
  const pieces: { role: string; mesh: Metal; pivot: Point; parent: string | null; wheelRadius?: number }[] = [];
  function part(role: string, pivot: Point, parent: string | null = null, wheelRadius?: number) {
    const mesh = new shop.MeshBuilder();
    pieces.push({ role, mesh, pivot, parent, wheelRadius });
    return mesh;
  }
  const body = part('body', [0, 0, 0]);
  function finish(type: string, radius: number, feedPath?: [Point, Point, Point]) {
    const parts: Record<string, ModelPart> = {};
    for (const { role, mesh, pivot, parent, wheelRadius } of pieces) {
      const built = shop.makePart(mesh, pivot, parent);
      parts[role] = wheelRadius ? Object.assign(built, { wheelRadius }) : built;
    }
    return shop.makeModel(type, parts, { faction: 'rustborn', radius, ...(feedPath && { feedPath }) });
  }
  return { body, part, finish, p: shop.paint };
}
export type Rig = ReturnType<typeof rig>;

/** Build a sub-assembly upright at the origin, then weld it on at an angle. */
export function weld(m: Metal, pos: Point, rot: Point, build: (part: Metal) => void, scale = 1) {
  const part = new MeshBuilder();
  build(part);
  m.merge(part, { pos, rot, scale });
}

export interface BlockShape {
  /** Clipped plan corners. */
  cut?: number;
  /** Chamfer around the lid. */
  bevel?: number;
  /** Lid size relative to the base, and how far the lid slides along Z. */
  taper?: number;
  rake?: number;
  /** Close the underside. Leave it open on anything that rests on another part. */
  floor?: boolean;
}

/** A box or clipped octagon standing on y, with an optional chamfered lid. */
export function block(
  m: Metal,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  finish: Finish,
  { cut = 0, bevel = 0, taper = 1, rake = 0, floor = false }: BlockShape = {}
) {
  const ring = (scale: number, inset: number, level: number, slide: number): Point[] => {
    const a = (w * scale) / 2 - inset,
      b = (d * scale) / 2 - inset,
      c = Math.min(cut * scale, a * 0.9, b * 0.9);
    const plan: [number, number][] = c
      ? [
          [-a + c, b],
          [a - c, b],
          [a, b - c],
          [a, -b + c],
          [a - c, -b],
          [-a + c, -b],
          [-a, -b + c],
          [-a, b - c],
        ]
      : [
          [-a, b],
          [a, b],
          [a, -b],
          [-a, -b],
        ];
    return plan.map(([u, v]) => [x + u, level, z + v + slide]);
  };
  const lip = bevel ? 1 - bevel / h : 1;
  const base = ring(1, 0, y, 0);
  const rim = ring(1 + (taper - 1) * lip, 0, y + h * lip, rake * lip);
  const lid = bevel ? ring(taper, bevel, y + h, rake) : rim;
  const n = base.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const out: Point = [base[i][0] + base[j][0] - 2 * x, 0, base[i][2] + base[j][2] - 2 * z];
    const nz = out[2] / (Math.hypot(out[0], out[2]) || 1);
    m.addQuad(base[i], base[j], rim[j], rim[i], facing(finish, 0, nz), out);
    if (bevel) m.addQuad(rim[i], rim[j], lid[j], lid[i], facing(finish, 0.7, 0), [out[0], 0.5, out[2]]);
    if (i > 0 && j !== 0) {
      m.addTriangle(lid[0], lid[i], lid[j], null, null, null, facing(finish, 1, 0), [0, 1, 0]);
      if (floor) m.addTriangle(base[0], base[j], base[i], null, null, null, facing(finish, -1, 0), [0, -1, 0]);
    }
  }
}

/** Extrude a convex side silhouette across the rig. Each [z, y] pair is a crease. The flanks can
 * carry a chamfer, and lean inwards towards the top (negative leans outwards). */
export function shell(
  m: Metal,
  x: number,
  w: number,
  profile: [number, number][],
  finish: Finish,
  bevel = 0,
  lean = 0
) {
  const n = profile.length;
  let area = 0,
    lo = Infinity,
    hi = -Infinity;
  profile.forEach(([z, y], i) => {
    const [u, v] = profile[(i + 1) % n];
    area += z * v - y * u;
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  });
  const wind = Math.sign(area);
  const out = profile.map(([z, y], i): [number, number] => {
    const [u, v] = profile[(i + 1) % n];
    const l = Math.hypot(u - z, v - y) || 1;
    return [(wind * (v - y)) / l, (-wind * (u - z)) / l];
  });
  const inner = profile.map(([z, y], i): [number, number] => {
    const a = out[(i + n - 1) % n],
      b = out[i];
    const k = bevel / Math.max(0.5, 1 + a[0] * b[0] + a[1] * b[1]);
    return [z - (a[0] + b[0]) * k, y - (a[1] + b[1]) * k];
  });
  const at = (s: number, [z, y]: [number, number], inset: number): Point => [
    x + s * ((w / 2) * (1 - (lean * (y - lo)) / (hi - lo)) - inset),
    y,
    z,
  ];
  const flank = facing(finish, 0, 0);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [nz, ny] = out[i];
    const [a, b] = [profile[i], profile[j]];
    m.addQuad(at(-1, a, bevel), at(1, a, bevel), at(1, b, bevel), at(-1, b, bevel), facing(finish, ny, nz), [
      0,
      ny,
      nz,
    ]);
    for (const s of sides) {
      if (bevel) {
        const edge = facing(finish, ny * 0.71, nz * 0.71);
        m.addQuad(at(s, a, bevel), at(s, b, bevel), at(s, inner[j], 0), at(s, inner[i], 0), edge, [s, ny, nz]);
      }
      if (i > 0 && j !== 0)
        m.addTriangle(at(s, inner[0], 0), at(s, inner[i], 0), at(s, inner[j], 0), null, null, null, flank, [s, 0, 0]);
    }
  }
}

/** Bend the normals of every vertex from `first` on. Curved skins then take no ink between facets,
 * which would swallow a barrel or a dome whole at match distance. */
export function soften(m: Metal, first: number, normalAt: (q: Point) => Point) {
  const verts = m._verts;
  for (let i = first * VERTEX_STRIDE; i < verts.length; i += VERTEX_STRIDE) {
    const n = normalAt([verts[i], verts[i + 1], verts[i + 2]]);
    const l = Math.hypot(...n);
    if (l > 1e-5) for (let k = 0; k < 3; k++) verts[i + 3 + k] = n[k] / l;
  }
}

/** Lean a normal towards the sky. Small round parts then turn slowly enough to escape the ink, and
 * catch more light. */
function skyward([x, y, z]: Point, calm: number): Point {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l + calm, z / l];
}

/** Round parts stay clean. Seams and chips would break into dashes from facet to facet. */
const clean = (paint: Plate): Plate => ({ ...paint, specHatch: Math.min(paint.specHatch ?? 0, 0.1) });

/** Turn a profile on the lathe. Stations run [distance along dir, radius]. A station that steps
 * backwards bores a hole. Paints cycle through the sections in order. */
export function lathe(
  m: Metal,
  [x, y, z]: Point,
  dir: Point,
  stations: [number, number][],
  n: number,
  paints: Plate | (Plate | [Plate, Plate])[],
  calm = 0.35
) {
  const len = Math.hypot(...dir);
  const [dx, dy, dz] = dir.map((v) => v / len);
  // Any vector clear of the axis will do. A flat facet faces up on level barrels.
  const ref: Point = Math.abs(dy) < 0.9 ? [0, 1, 0] : [0, 0, 1];
  let u: Point = [dy * ref[2] - dz * ref[1], dz * ref[0] - dx * ref[2], dx * ref[1] - dy * ref[0]];
  const ul = Math.hypot(...u);
  u = [u[0] / ul, u[1] / ul, u[2] / ul];
  const v: Point = [u[1] * dz - u[2] * dy, u[2] * dx - u[0] * dz, u[0] * dy - u[1] * dx];
  const spoke = (i: number): Point => {
    const a = ((i + 0.5) * 2 * Math.PI) / n;
    const c = Math.sin(a),
      s = Math.cos(a);
    return [u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s];
  };
  const spokes = Array.from({ length: n + 1 }, (_, i) => spoke(i % n));
  const at = (i: number, [t, r]: [number, number]): Point => [
    x + dx * t + spokes[i][0] * r,
    y + dy * t + spokes[i][1] * r,
    z + dz * t + spokes[i][2] * r,
  ];
  for (let k = 0; k + 1 < stations.length; k++) {
    const a = stations[k],
      b = stations[k + 1];
    const dt = b[0] - a[0],
      dr = b[1] - a[1];
    const coat = Array.isArray(paints) ? paints[k % paints.length] : paints;
    for (let i = 0; i < n; i++) {
      const [mx, my, mz] = [0, 1, 2].map((q) => (spokes[i][q] + spokes[i + 1][q]) / 2);
      const out = (ex: number, ey: number, ez: number): Point => [
        ex * dt - dx * dr,
        ey * dt - dy * dr,
        ez * dt - dz * dr,
      ];
      const hint = out(mx, my, mz);
      const paint = clean(Array.isArray(coat) ? coat[i % 2] : coat);
      const first = m.vertexCount;
      if (b[1] < 1e-4) m.addTriangle(at(i, a), at(i + 1, a), at(i, b), null, null, null, paint, hint);
      else if (a[1] < 1e-4) m.addTriangle(at(i, a), at(i + 1, b), at(i, b), null, null, null, paint, hint);
      else m.addQuad(at(i, a), at(i + 1, a), at(i + 1, b), at(i, b), paint, hint);
      if (n < 6) continue;
      soften(m, first, ([px, py, pz]) => {
        const [qx, qy, qz] = [px - x, py - y, pz - z];
        const t = qx * dx + qy * dy + qz * dz;
        const e: Point = [qx - dx * t, qy - dy * t, qz - dz * t];
        const r = Math.hypot(...e);
        return skyward(r > 1e-4 ? out(e[0] / r, e[1] / r, e[2] / r) : hint, calm);
      });
    }
  }
}

/** Part of a smooth ellipsoid, from latitude `low` (0 is the equator) up to the crown. */
export function dome(
  m: Metal,
  [x, y, z]: Point,
  [rx, ry, rz]: Point,
  paint: Plate | [Plate, Plate],
  { n = 10, rings = 3, low = 0, calm = 0.8 }: { n?: number; rings?: number; low?: number; calm?: number } = {}
) {
  const at = (i: number, k: number): Point => {
    const lat = low + ((Math.PI / 2 - low) * k) / rings;
    const a = ((i + 0.5) * 2 * Math.PI) / n;
    const c = Math.cos(lat);
    return [x + rx * c * Math.sin(a), y + ry * Math.sin(lat), z + rz * c * Math.cos(a)];
  };
  const normalAt = ([px, py, pz]: Point): Point => [(px - x) / rx ** 2, (py - y) / ry ** 2, (pz - z) / rz ** 2];
  for (let k = 0; k < rings; k++)
    for (let i = 0; i < n; i++) {
      const coat = clean(Array.isArray(paint) ? paint[k ? 1 : 0] : paint);
      const [a, b, c, d] = [at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)];
      const hint = normalAt([(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2]);
      const first = m.vertexCount;
      if (k === rings - 1) m.addTriangle(a, b, c, null, null, null, coat, hint);
      else m.addQuad(a, b, c, d, coat, hint);
      soften(m, first, (q) => skyward(normalAt(q), calm));
    }
}

/** Bent tube with open ends, for cages, headers and hoses. */
export function tube(m: Metal, points: Point[], r: number, paint: Plate, n = 5) {
  m.addPipe(points, r, n, { ...paint, cap: false });
}

// Square section brace between two pin centres.
export function bar(m: Metal, a: Point, b: Point, w: number, paint: Plate, h = w) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    dz = b[2] - a[2];
  m.addBox((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, w, h, Math.hypot(dx, dy, dz), {
    ...paint,
    rot: [-Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0],
  });
}

/** Four-sided spike. The base stays buried in the plate it grows from. */
export function spike(m: Metal, from: Point, to: Point, r: number, paint: Plate) {
  const dir: Point = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  lathe(
    m,
    from,
    dir,
    [
      [0, r],
      [Math.hypot(...dir), 0],
    ],
    4,
    paint
  );
}

/** Balloon tyre on a wide dished rim. Alternate treads and spokes make the roll easy to see. */
export function wheel(
  m: Metal,
  p: Paint,
  s: number,
  x: number,
  r: number,
  w: number,
  rim: Plate,
  n = 10,
  lugs = false
) {
  lathe(
    m,
    [s * (x - w / 2), 0, 0],
    [s, 0, 0],
    [
      [0, r * 0.92],
      [w * 0.14, r],
      [w * 0.8, r],
      [w, r * 0.76],
      [w * 0.8, r * 0.64],
      [w * 0.92, r * 0.22],
      [w * 1.12, r * 0.18],
      [w * 1.12, 0],
    ],
    n,
    [p.sootIron, lugs ? [p.oiledSteel, p.sootIron] : p.asphalt, p.asphalt, rim, [rim, p.chalkStencil], p.zinc, p.zinc]
  );
}

export interface AxleShape {
  n?: number;
  lugs?: boolean;
  /** The other side's rim. Scavengers rarely find a matching pair. */
  odd?: Plate;
}

export function axle(
  g: Rig,
  i: number,
  x: number,
  z: number,
  r: number,
  width: number,
  rim = g.p.rustPlate,
  { n = 10, lugs = false, odd = rim }: AxleShape = {}
) {
  const a = g.part('axle' + i, [0, r, z], null, r);
  for (const s of sides) wheel(a, g.p, s, x, r, width, s < 0 ? odd : rim, n, lugs);
}

// Painted diagonal stripes sit on the face of a welded bumper or blade.
export function caution(m: Metal, p: Paint, x: number, y: number, z: number, w: number, h: number, n: number) {
  const stride = w / (n + 0.5);
  m.addQuad(
    [x - w / 2, y - h / 2, z],
    [x + w / 2, y - h / 2, z],
    [x + w / 2, y + h / 2, z],
    [x - w / 2, y + h / 2, z],
    p.sootIron
  );
  for (let i = 0; i < n; i++) {
    const a = x - w / 2 + i * stride;
    m.addQuad(
      [a, y - h / 2, z + 0.004],
      [a + stride * 0.55, y - h / 2, z + 0.004],
      [a + stride, y + h / 2, z + 0.004],
      [a + stride * 0.45, y + h / 2, z + 0.004],
      p.ochre
    );
  }
}

/** Bare steel exhaust with a scorched collar and an open, glowing throat. */
export function stack(
  m: Metal,
  p: Paint,
  x: number,
  base: number,
  z: number,
  h: number,
  r: number,
  lean: Point = [0, 1, 0]
) {
  lathe(
    m,
    [x, base, z],
    lean,
    [
      [0, r * 0.82],
      [h * 0.66, r * 0.82],
      [h * 0.7, r * 1.2],
      [h, r * 1.3],
      [h, r * 0.8],
      [h * 0.8, r * 0.6],
      [h * 0.8, 0],
    ],
    8,
    [p.zinc, p.oiledSteel, p.oiledSteel, p.zinc, p.sootIron, p.dieselEmber]
  );
}

/** Exposed V8: two fat pale valve covers, slab headers and a tall scoop. Built about the crankshaft. */
export function bigBlock(
  m: Metal,
  p: Paint,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  scoop = p.rustOrange
) {
  block(m, x, y, z, w * 0.62, w * 0.36, d, p.sootIron);
  for (const s of sides) {
    weld(m, [x + s * w * 0.23, y + w * 0.22, z], [0, 0, -s * 0.62], (bank) =>
      block(bank, 0, 0, 0, w * 0.36, w * 0.3, d * 1.04, { top: p.chalkStencil, side: p.zinc }, { bevel: w * 0.06 })
    );
    bar(
      m,
      [x + s * w * 0.42, y + w * 0.2, z + d * 0.36],
      [x + s * w * 0.5, y + w * 0.02, z - d * 0.5],
      w * 0.15,
      p.weldedBrass
    );
  }
  shell(
    m,
    x,
    w * 0.42,
    [
      [z - d * 0.34, y + w * 0.36],
      [z + d * 0.34, y + w * 0.36],
      [z + d * 0.46, y + w * 0.8],
      [z - d * 0.08, y + w * 0.78],
    ],
    { top: scoop, side: scoop, front: p.sootIron },
    w * 0.05
  );
}

export interface CabShape {
  /** Lid paint and the paint of the lower doors. */
  roof?: Plate;
  door?: Plate;
  /** A slit-eyed armoured cab instead of a glazed one. */
  armoured?: boolean;
}

/** Chopped cab: folded doors, sloped safety glass and a heavy roof with a visor. */
export function cab(
  m: Metal,
  p: Paint,
  x: number,
  base: number,
  z: number,
  w: number,
  h: number,
  d: number,
  { roof = p.rustOrange, door = p.rustPlate, armoured = false }: CabShape = {}
) {
  const at = (u: number, v: number): [number, number] => [z + u * d, base + v * h];
  shell(m, x, w, [at(-0.5, 0), at(0.5, 0), at(0.53, 0.42), at(-0.5, 0.46)], { top: door, side: door }, w * 0.035);
  shell(
    m,
    x,
    w * 0.93,
    [at(-0.45, 0.4), at(0.48, 0.38), at(0.27, 0.86), at(-0.45, 0.86)],
    armoured ? p.sootIron : p.glass,
    0,
    0.12
  );
  for (const s of sides) {
    bar(m, [x + s * 0.44 * w, ...pair(at(0.5, 0.38))], [x + s * 0.4 * w, ...pair(at(0.29, 0.88))], 0.08 * w, door);
    m.addBox(x + s * w * 0.45, base + h * 0.62, z - d * 0.3, w * 0.07, h * 0.52, d * 0.3, door);
  }
  if (armoured) m.addBox(x, base + h * 0.62, z + d * 0.415, w * 0.62, h * 0.12, d * 0.05, p.weldArc);
  shell(
    m,
    x,
    w * 1.06,
    [at(-0.54, 0.82), at(0.42, 0.82), at(0.5, 0.9), at(0.26, 1.06), at(-0.48, 1.08)],
    { top: roof, side: roof, under: p.sootIron },
    w * 0.05
  );
}
function pair([z, y]: [number, number]): [number, number] {
  return [y, z];
}

/** Ragged two-tone war flag on a whip mast. */
export function pennant(m: Metal, p: Paint, h: number, reach: number) {
  m.addBox(0, h / 2, 0, 0.026, h, 0.026, p.zinc);
  const edge: Point[] = [
    [0, h, 0],
    [0.05, h * 0.98, -reach * 0.5],
    [-0.04, h * 0.9, -reach],
    [0.02, h * 0.74, -reach * 0.72],
    [-0.03, h * 0.62, -reach * 0.98],
    [0.05, h * 0.5, -reach * 0.5],
    [0, h * 0.5, 0],
  ];
  const seam: Point = [0.02, h * 0.74, -reach * 0.3];
  for (const s of sides) {
    const lift = (q: Point): Point => [q[0] + s * 0.006, q[1], q[2]];
    for (let i = 0; i + 1 < edge.length; i++)
      m.addTriangle(
        lift(seam),
        lift(edge[i]),
        lift(edge[i + 1]),
        null,
        null,
        null,
        i === 2 || i === 3 ? p.chalkStencil : p.rustOrange,
        [s, 0, 0]
      );
  }
  m.addBox(0, h + 0.012, 0, 0.055, 0.055, 0.055, p.strobeEmber);
}
