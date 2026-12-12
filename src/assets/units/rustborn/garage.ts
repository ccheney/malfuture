/** The convoy shop. Parts are authored about their own hinges, in model space. */
import type { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { MaterialDef, ModelFactoryHelpers, ModelPart, Vec3Tuple } from '../../models.js';
import type { RustbornPalette } from '../../buildings/rustborn/palette.js';

export type Plate = MaterialDef;
export type Point = Vec3Tuple;
export type Metal = MeshBuilder;
export type Paint = RustbornPalette;
export type Shop = ModelFactoryHelpers & { paint: Paint };
export const sides = [-1, 1] as const;
export const hand = (side: number) => (side < 0 ? 'L' : 'R');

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

// Folded plate with clipped corners. Upper rim can taper and rake backward.
export function hull(
  m: Metal,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  cut: number,
  paint: Plate,
  taper = 1,
  rake = 0,
  lid = paint
) {
  const rim = (scale: number, v: number, offset: number): Point[] => {
    const a = (w * scale) / 2,
      b = (d * scale) / 2,
      c = Math.min(a * 0.92, b * 0.92, cut * scale);
    return [
      [-a + c, b],
      [a - c, b],
      [a, b - c],
      [a, -b + c],
      [a - c, -b],
      [-a + c, -b],
      [-a, -b + c],
      [-a, b - c],
    ].map(([u, t]) => [x + u, v, z + t + offset]);
  };
  const lo = rim(1, y - h / 2, 0),
    hi = rim(taper, y + h / 2, rake);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    m.addQuad(lo[i], lo[j], hi[j], hi[i], paint);
    if (i > 0 && j !== 0) {
      m.addTriangle(hi[0], hi[i], hi[j], null, null, null, lid);
      m.addTriangle(lo[0], lo[j], lo[i], null, null, null, paint);
    }
  }
}

// Extrude a convex side silhouette across the rig. Each [z,y] pair is a crease.
export function fold(m: Metal, x: number, w: number, profile: [number, number][], paint: Plate, side = paint) {
  const left: Point[] = profile.map(([z, y]) => [x - w / 2, y, z]);
  const right: Point[] = profile.map(([z, y]) => [x + w / 2, y, z]);
  const area = profile.reduce((a, [z, y], i) => {
    const next = profile[(i + 1) % profile.length];
    return a + z * next[1] - y * next[0];
  }, 0);
  for (let i = 0; i < profile.length; i++) {
    const j = (i + 1) % profile.length;
    const [z, y] = profile[i],
      [nz, ny] = profile[j];
    m.addQuad(left[i], right[i], right[j], left[j], paint, [0, (z - nz) * area, (ny - y) * area]);
    if (i > 0 && j !== 0) {
      m.addTriangle(left[0], left[i], left[j], null, null, null, side, [-1, 0, 0]);
      m.addTriangle(right[0], right[i], right[j], null, null, null, side, [1, 0, 0]);
    }
  }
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

// A sharply tapered forged tooth. A broad base stays buried in the parent plate.
export function tooth(m: Metal, a: Point, b: Point, w: number, h: number, paint: Plate) {
  const [x, y, z] = a;
  const root: Point[] = [
    [x - w / 2, y - h / 2, z],
    [x + w / 2, y - h / 2, z],
    [x + w / 2, y + h / 2, z],
    [x - w / 2, y + h / 2, z],
  ];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    m.addTriangle(root[i], root[j], b, null, null, null, paint, [
      root[i][0] + root[j][0] - 2 * x,
      root[i][1] + root[j][1] - 2 * y,
      0,
    ]);
  }
  m.addQuad(root[0], root[1], root[2], root[3], paint, [0, 0, z - b[2]]);
}

// Alternating cast metal and soot, used for tyres, rollers and turning hubs.
// Sections run from chassis to outside. The face is recessed inside its lip.
export function hub(
  m: Metal,
  s: number,
  x: number,
  y: number,
  z: number,
  r: number,
  width: number,
  p: Paint,
  rim: Plate,
  n = 10
) {
  const ring = (u: number, scale: number): Point[] =>
    Array.from({ length: n }, (_, i) => {
      const a = (2 * Math.PI * i) / n;
      return [s * (x + width * u), y + Math.cos(a) * r * scale, z + Math.sin(a) * r * scale];
    });
  const inside = ring(-0.5, 1),
    tread = ring(0.36, 1),
    wall = ring(0.5, 0.82),
    lip = ring(0.5, 0.56),
    cap = ring(0.62, 0.35);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n,
      side: Point = [0, (tread[i][1] + tread[j][1]) / 2 - y, (tread[i][2] + tread[j][2]) / 2 - z];
    m.addQuad(inside[i], inside[j], tread[j], tread[i], i % 2 ? p.sootIron : p.asphalt, side);
    m.addQuad(tread[i], tread[j], wall[j], wall[i], p.sootIron, side);
    m.addQuad(wall[i], wall[j], lip[j], lip[i], p.sootIron, [s, 0, 0]);
    m.addQuad(lip[i], lip[j], cap[j], cap[i], i % 2 ? rim : p.scrapIron, [s, 0, 0]);
    m.addTriangle(cap[i], cap[j], [s * (x + width * 0.62), y, z], null, null, null, p.oiledSteel, [s, 0, 0]);
    m.addTriangle(inside[i], inside[j], [s * (x - width * 0.5), y, z], null, null, null, p.sootIron, [-s, 0, 0]);
  }
}

export function axle(g: Rig, i: number, x: number, z: number, r: number, width: number, rim = g.p.rustPlate, n = 8) {
  const a = g.part('axle' + i, [0, r, z], null, r);
  for (const s of sides) hub(a, s, x, 0, 0, r, width, g.p, rim, n);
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
      [a, y - h / 2, z + 0.003],
      [a + stride * 0.55, y - h / 2, z + 0.003],
      [a + stride, y + h / 2, z + 0.003],
      [a + stride * 0.45, y + h / 2, z + 0.003],
      p.ochre
    );
  }
}

export function stack(m: Metal, p: Paint, x: number, base: number, z: number, h: number, r: number) {
  m.addCylinder(x, base + 0.45 * h, z, r * 0.86, r, h * 0.9, 6, { ...p.oiledSteel, capTop: false, capBottom: false });
  m.addCylinder(x, base + 0.88 * h, z, r * 1.12, r * 1.14, h * 0.19, 6, { ...p.zinc, capBottom: false });
  m.addCylinder(x, base + 0.982 * h, z, r * 0.8, r * 0.83, h * 0.05, 6, { ...p.sootIron, capBottom: false });
}

// Folded visor, split safety glass and a projecting sunshade.
export function cab(
  m: Metal,
  p: Paint,
  x: number,
  base: number,
  z: number,
  w: number,
  h: number,
  d: number,
  paint = p.rustOrange
) {
  hull(m, x, base + 0.23 * h, z, w, 0.46 * h, d, w * 0.12, p.primer, 0.99);
  hull(m, x, base + 0.67 * h, z, w * 0.97, 0.49 * h, d * 0.94, w * 0.095, p.glass, 0.83, -d * 0.06);
  for (const s of sides) {
    bar(
      m,
      [x + s * 0.389 * w, base + 0.4 * h, z + 0.46 * d],
      [x + s * 0.322 * w, base + 0.94 * h, z + 0.33 * d],
      0.075 * w,
      p.scrapIron
    );
    m.addBox(x + s * w * 0.49, base + h * 0.56, z - d * 0.25, w * 0.085, h * 0.72, d * 0.21, p.rustPlate);
  }
  bar(m, [x, base + 0.42 * h, z + 0.47 * d], [x, base + 0.935 * h, z + 0.33 * d], w * 0.045, p.zinc);
  hull(m, x, base + h * 0.95, z - 0.025 * d, w * 1.04, h * 0.16, d, 0.12 * w, paint, 0.96);
  m.addBox(x - w * 0.18, base + 1.032 * h, z - 0.025 * d, w * 0.116, h * 0.021, d * 1.008, p.chalkStencil);
}

export function pennant(m: Metal, p: Paint, h: number, reach: number) {
  m.addBox(0, h / 2, 0, 0.023, h, 0.023, p.oiledSteel);
  const edges = (x: number): Point[] => [
    [x, h, 0],
    [x, h * 0.59, 0],
    [x + 0.052, h * 0.54, -reach * 0.58],
    [x - 0.027, h * 0.71, -reach],
    [x + 0.052, h * 0.965, -reach * 0.58],
  ];
  const near = edges(0.005),
    far = edges(-0.005);
  for (const side of sides) {
    const [a, b, c, tip, d] = side === 1 ? near : far;
    m.addQuad(a, b, c, d, p.rustOrangeMatte, [side, 0, 0]);
    m.addTriangle(c, tip, d, null, null, null, p.hazardAmber, [side, 0, 0]);
  }
  for (let i = 0; i < 5; i++) {
    const next = (i + 1) % 5;
    m.addQuad(near[i], far[i], far[next], near[next], i === 2 || i === 3 ? p.hazardAmber : p.rustOrangeMatte);
  }
  m.addBox(0, h + 0.005, 0, 0.044, 0.043, 0.044, p.strobeEmber);
}
