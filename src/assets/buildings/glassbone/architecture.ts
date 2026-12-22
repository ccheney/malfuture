/** Shared flat facets. Coordinates are local to the animated parent. Static ornaments
 * are stamped into their host surface once, never issued as extra parts at draw time. */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { CpuMesh, MaterialDef as Paint, ModelPart, Vec3Tuple as Point } from '../../models.js';
import { NATIVE_PAD_H, type BuildingBuilderContext } from '../primitives.js';
import { blade, gem } from './forms.js';
import type { GlassbonePalette as Palette } from './palette.js';

export const sides = [-1, 1] as const;
export const quarter = Math.PI / 2;
export const diagonal = Math.PI / 4;
const up: Point = [0, 1, 0];

export function structure(ctx: BuildingBuilderContext, p: Palette, id: string, w: number, h: number) {
  const parts: Record<string, ModelPart<CpuMesh>> = {};
  const builders: Array<() => void> = [];
  function part(role: string, x = 0, y = 0, z = 0, parent: string | null = null, minTier?: number) {
    const mesh = new ctx.MeshBuilder();
    builders.push(() => {
      const piece = ctx.makePart(mesh, [x, y, z], parent);
      parts[role] = minTier ? { ...piece, minTier } : piece;
    });
    return mesh;
  }

  const body = part('body');
  apron(body, p, w, h);
  function finish(rigHeight = 0) {
    if (rigHeight) {
      const rig = part('upgradeRig', 0, NATIVE_PAD_H);
      const x = w * 0.78,
        z = h * 0.78;
      for (const a of sides)
        for (const b of sides) {
          rig.addPrism(a * x, rigHeight / 2, b * z, 4, 0.048, 0.105, rigHeight, p.steel);
          rig.addPrism(a * x, rigHeight, b * z, 4, 0.044, 0.126, 0.24, p.strobe);
        }
      for (const sign of sides) {
        rig.addBox(sign * x, rigHeight, 0, 0.048, 0.052, z * 2, p.flow);
        rig.addBox(0, rigHeight, sign * z, x * 2, 0.052, 0.048, p.flow);
      }
    }
    for (const build of builders) build();
    return ctx.makeNativeModel(id, parts, { w, h, faction: 'glassbone' });
  }
  return { body, part, finish };
}

/** Stamp one decorated side round a common vertical axis, preserving face winding. */
export function radial(m: MeshBuilder, side: MeshBuilder, count = 4, start = 0) {
  for (let i = 0; i < count; i++) m.merge(side, 0, 0, 0, 0, start + (i * 2 * Math.PI) / count);
}

export function mirror(m: MeshBuilder, side: MeshBuilder) {
  m.merge(side);
  m.merge(side, { scale: [-1, 1, 1] });
}

// Fine paint and apertures only need the two visible top triangles.
export function paint(m: MeshBuilder, x: number, y: number, z: number, w: number, d: number, mat: Paint) {
  const a = w / 2,
    b = d / 2;
  m.addQuad([x - a, y, z - b], [x - a, y, z + b], [x + a, y, z + b], [x + a, y, z - b], mat, up);
}

/** One foundation for the whole faction: a bone kerb, a lavender floor inside a gold line,
 * team colour across the four cut corners and a light at each side. */
function apron(m: MeshBuilder, p: Palette, w: number, h: number) {
  const size = Math.min(w, h);
  const cut = size > 1 ? size * 0.34 : 0.2;
  function rim(inset: number, y: number): Point[] {
    const x = w - 0.075 - inset,
      z = h - 0.075 - inset,
      k = Math.max(0.032, cut - inset * 0.55);
    return [
      [-x + k, y, z],
      [x - k, y, z],
      [x, y, z - k],
      [x, y, -z + k],
      [x - k, y, -z],
      [-x + k, y, -z],
      [-x, y, -z + k],
      [-x, y, z - k],
    ];
  }
  const floor = NATIVE_PAD_H - 0.03;
  const kerb = size > 1 ? 0.24 : 0.14;
  const loops = [
    rim(0.05, -0.045),
    rim(0, 0.06),
    rim(0, 0.13),
    rim(0.07, NATIVE_PAD_H),
    rim(kerb, NATIVE_PAD_H),
    rim(kerb + 0.03, floor),
    rim(kerb + 0.08, floor),
  ];
  const colors = [p.ink, p.slate, p.bone, p.bone, p.shadow, p.gold];
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    const [a, b] = [loops[3][i], loops[3][j]];
    const outward: Point = [a[0] + b[0], 0, a[2] + b[2]];
    for (let k = 0; k < colors.length; k++) {
      const low = loops[k],
        high = loops[k + 1];
      const hint = k < 2 ? outward : k === 2 ? ([outward[0], size * 2, outward[2]] as Point) : up;
      m.addQuad(low[i], low[j], high[j], high[i], colors[k], hint);
    }
    const inner = loops[loops.length - 1];
    m.addTriangle(inner[i], inner[j], [0, floor, 0], null, null, null, p.deck, up);
    if (i % 2) {
      // Every cut corner carries a broad plate of team colour.
      if (size < 2) continue;
      const [c, d] = [inner[i], inner[j]];
      const sx = Math.sign(c[0]),
        sz = Math.sign(c[2]);
      const reach = size * 0.2;
      const lift = (q: Point, shift: number): Point => [q[0] - sx * shift, floor + 0.012, q[2] - sz * shift];
      m.addQuad(lift(c, 0.07), lift(d, 0.07), lift(d, reach), lift(c, reach), p.team, up);
    } else {
      const lamp = new MeshBuilder();
      const width = Math.min(1.3, size * 0.42);
      lamp.addPrism(0, NATIVE_PAD_H, 0, 4, width * 0.42, width * 0.5, 0.09, {
        ...p.team,
        angleOffset: diagonal,
        aspectZ: Math.min(1, (kerb * 1.1) / width),
        capBottom: false,
      });
      paint(lamp, 0, NATIVE_PAD_H + 0.055, 0, width * 0.4, kerb * 0.24, p.cyan);
      const [c, d] = [loops[4][i], loops[4][j]];
      m.merge(lamp, (a[0] + c[0] + b[0] + d[0]) / 4, 0, (a[2] + c[2] + b[2] + d[2]) / 4, 0, i * diagonal);
    }
  }
}

// Horizontal sections [height, depth centre, width, thickness, optional lateral offset].
// The front has two chamfers. Distinct flank colours keep the bend visible even in shadow.
export type Section = [number, number, number, number, number?];
export function rib(m: MeshBuilder, profile: Section[], face: Paint, edge = face, stripe?: Paint, inside?: Paint) {
  function loop([y, z, w, d, x = 0]: Section): Point[] {
    const a = w / 2,
      f = z + d / 2,
      b = z - d / 2;
    const c = Math.min(w * 0.24, d * 0.5);
    return [
      [x - a + c, y, f],
      [x + a - c, y, f],
      [x + a, y, f - c * 0.9],
      [x + a, y, b],
      [x - a, y, b],
      [x - a, y, f - c * 0.9],
    ];
  }
  const paints = [face, face, edge, edge, edge, face];
  const hints: Point[] = [
    [0, 0, 1],
    [1, 0, 1],
    [1, 0, 0],
    [0, 0, -1],
    [-1, 0, 0],
    [-1, 0, 1],
  ];
  const strip = (a: Section, b: Section, s: number, from: number, to: number, mat: Paint) => {
    const at = ([y, z, w, d, x = 0]: Section, sx: number): Point => [x + sx * w * 0.15, y, z + s * (d / 2 + 0.018)];
    const mix = (u: Point, v: Point, f: number): Point => [
      u[0] + (v[0] - u[0]) * f,
      u[1] + (v[1] - u[1]) * f,
      u[2] + (v[2] - u[2]) * f,
    ];
    const [p0, p1, p2, p3] = [at(a, -1), at(a, 1), at(b, 1), at(b, -1)];
    m.addQuad(mix(p0, p3, from), mix(p1, p2, from), mix(p1, p2, to), mix(p0, p3, to), mat, [0, 0, s]);
  };
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1],
      b = profile[i];
    const u = loop(a),
      v = loop(b);
    for (let j = 0; j < 6; j++) {
      const n = (j + 1) % 6;
      m.addQuad(u[j], u[n], v[n], v[j], paints[j], hints[j]);
    }
    const from = i === 1 ? 0.16 : 0,
      to = i === profile.length - 1 ? 0.85 : 1;
    if (stripe) strip(a, b, 1, from, to, stripe);
    if (inside) strip(a, b, -1, from, to, inside);
  }
  for (const s of sides) {
    const q = loop(profile[s > 0 ? profile.length - 1 : 0]);
    m.addQuad(q[5], q[2], q[3], q[4], face, [0, s, 0]);
    m.addQuad(q[0], q[1], q[2], q[5], face, [0, s, 0]);
  }
}

/** A curved bone rib from the same sections. It leans about X and swells smoothly between knots.
 * A last section with no width closes it to a point. */
export function tusk(
  m: MeshBuilder,
  profile: Section[],
  face: Paint,
  inside: Paint,
  inlay?: Paint,
  steps = 2,
  flat = 0.46
) {
  blade(
    m,
    profile.map(([y, z, w, d, x = 0]) => [x, y, z, w, d] as const),
    face,
    face,
    { across: [1, 0, 0], back: inside, inlay, steps, flat }
  );
}

/** Creased wing plates. Perimeter knots can rise or fall independently of the ridge. */
export function roof(
  m: MeshBuilder,
  outline: Point[],
  ridge: Point,
  depth: number,
  top: Paint,
  facet: Paint,
  edge: Paint
) {
  const lower = ([x, y, z]: Point): Point => [x, y - depth, z];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i],
      b = outline[(i + 1) % outline.length];
    m.addTriangle(a, b, ridge, null, null, null, i % 2 === 0 ? top : facet, up);
    m.addTriangle(lower(a), lower(b), lower(ridge), null, null, null, edge, [0, -1, 0]);
    m.addQuad(lower(a), lower(b), b, a, edge, [a[0] + b[0] - 2 * ridge[0], 0, a[2] + b[2] - 2 * ridge[2]]);
  }
}

/** Octagonal drum: a shadowed foot, slate flanks, one lit joint and a wide bone lid. */
export function dais(m: MeshBuilder, p: Palette, r: number, top: number, base = 0.2, trim: Paint = p.cyan) {
  const h = top - base;
  const bevel = Math.min(0.13, h * 0.3);
  const glow = Math.min(0.09, h * 0.16);
  const band = { angleOffset: Math.PI / 8, capBottom: false, capTop: false };
  const lid = Math.min(0.24, h * 0.34);
  const under = h - bevel - lid - glow;
  m.addPrism(0, base + under / 2, 0, 8, r * 0.95, r * 0.88, under, { ...band, ...p.slate });
  m.addPrism(0, base + under + glow / 2, 0, 8, r * 0.95, r * 0.95, glow, { ...band, ...trim });
  m.addPrism(0, base + under + glow + lid / 2, 0, 8, r, r * 0.97, lid, { ...band, ...p.bone });
  m.addPrism(0, top - bevel / 2, 0, 8, r - bevel, r, bevel, { ...band, ...p.bone, capTop: true });
  disc(m, r * 0.8, top + 0.012, p.deck);
  ring(m, r * 0.8, top + 0.02, Math.max(0.03, r * 0.02), p.gold, 8);
}

/** A flat eight-sided floor inlay. */
export function disc(m: MeshBuilder, r: number, y: number, mat: Paint) {
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * diagonal,
      b = a + diagonal;
    m.addTriangle(
      [0, y, 0],
      [Math.sin(a) * r, y, Math.cos(a) * r],
      [Math.sin(b) * r, y, Math.cos(b) * r],
      null,
      null,
      null,
      mat,
      up
    );
  }
}

/** Open annulus. Use a single top ribbon for decals, a thin outer wall for floating rings. */
export function ring(
  m: MeshBuilder,
  r: number,
  y: number,
  width: number,
  mat: Paint,
  n = 24,
  depth = 0,
  broken = false
) {
  const step = (Math.PI * 2) / n;
  const at = (a: number, rad: number, height: number): Point => [Math.sin(a) * rad, height, Math.cos(a) * rad];
  for (let i = 0; i < n; i++) {
    if (broken && i % 4 === 0) continue;
    const a = (i + 0.5) * step,
      b = a + step;
    const u = at(a, r, y),
      v = at(b, r, y);
    m.addQuad(u, v, at(b, r - width, y), at(a, r - width, y), mat, up);
    if (depth) {
      m.addQuad(u, v, at(b, r, y - depth), at(a, r, y - depth), mat, at((a + b) / 2, 1, 0));
    }
  }
}

/** A floating hoop with real section: a gold band, a glowing inner wall and four raised shards
 * that make its turning visible. */
export function halo(m: MeshBuilder, p: Palette, r: number, y = 0, mat: Paint = p.cyan, band: Paint = p.gold) {
  const w = Math.min(0.26, r * 0.17);
  const n = r > 1.3 ? 24 : 16;
  const step = (Math.PI * 2) / n;
  const at = (a: number, rad: number, dy: number): Point => [Math.sin(a) * rad, y + dy, Math.cos(a) * rad];
  for (let i = 0; i < n; i++) {
    const a = i * step,
      b = a + step;
    const out = at((a + b) / 2, 1, -y),
      into: Point = [-out[0], 0, -out[2]];
    const cap = i % (n / 4) === 0 ? mat : band;
    m.addQuad(at(a, r, 0), at(b, r, 0), at(b, r - w * 0.7, w * 0.3), at(a, r - w * 0.7, w * 0.3), cap, up);
    m.addQuad(at(a, r, 0), at(b, r, 0), at(b, r - w * 0.3, -w * 0.5), at(a, r - w * 0.3, -w * 0.5), band, out);
    m.addQuad(
      at(a, r - w * 0.7, w * 0.3),
      at(b, r - w * 0.7, w * 0.3),
      at(b, r - w, -w * 0.5),
      at(a, r - w, -w * 0.5),
      mat,
      into
    );
    m.addQuad(
      at(a, r - w, -w * 0.5),
      at(b, r - w, -w * 0.5),
      at(b, r - w * 0.3, -w * 0.5),
      at(a, r - w * 0.3, -w * 0.5),
      p.shadow,
      [0, -1, 0]
    );
  }
  for (let i = 0; i < 4; i++) {
    const a = i * quarter + step / 2;
    const h = w * (i % 2 ? 1.6 : 2.6);
    m.addPrism(Math.sin(a) * (r - w * 0.5), y + h * 0.42, Math.cos(a) * (r - w * 0.5), 4, 0, w * 0.42, h, p.ice);
  }
}

/** A free-floating crystal, pointed at both ends. `shaft` is the straight part of its height. */
export function jewel(
  m: MeshBuilder,
  p: Palette,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  amethyst = false,
  shaft = 0.08
) {
  const point = 0.5 - shaft * 0.5;
  gem(m, amethyst ? p.violetGlass : p.cyanGlass, [x, y - h / 2, z], [x, y + h / 2, z], r, {
    base: 0,
    belly: point * 0.82,
    shoulder: 1 - point * 1.12,
    neck: 0.9,
  });
}

export function aerial(m: MeshBuilder, p: Palette, x: number, base: number, z: number, h: number) {
  m.addPrism(x, base + h * 0.12, z, 6, 0.07, 0.17, h * 0.24, p.white);
  m.addPrism(x, base + h * 0.25, z, 6, 0.1, 0.11, 0.07, p.gold);
  m.addPrism(x, base + h * 0.6, z, 4, 0.02, 0.055, h * 0.8, p.slate);
  m.addPrism(x, base + h, z, 4, 0.045, 0.06, 0.11, p.beacon);
}

/** Cantilevered rear wing with a broad shoulder, a blade on either side of the canopy,
 * and a strip of cooling vanes cut into each leading edge (sheets 01, 02 and 05). */
export function hangar(m: MeshBuilder, p: Palette, ceramic: boolean) {
  const half = new MeshBuilder();
  // Recessed, luminous pressure door and folded Y-shaped supports.
  half.addBox(0.85, 1.22, -1.91, 1.7, 2.03, 0.44, p.steel);
  for (const x of [0.34, 1.06]) {
    half.addBeveledBox(x, 1.2, -2.15, 0.52, 1.7, 0.14, 0.05, p.team);
    half.addBox(x, 1.72, -2.23, 0.32, 0.3, 0.03, p.cyan);
  }
  half.addBox(0.77, 1.14, -1.66, 1.54, 1.77, 0.08, p.cyanGlass.deep);
  for (let i = 0; i < 6; i++) {
    half.addBox(0.71, 0.46 + i * 0.25, -1.61, 1.42, 0.17, 0.032, i === 3 ? p.ice : p.cyan);
  }
  rib(
    half,
    [
      [0.2, 0.12, 0.54, 3.28, 2.16],
      [1.29, -0.15, 0.56, 2.82, 1.92],
      [2.13, -0.61, 0.62, 2.14, 1.48],
      [2.46, -0.81, 0.67, 1.95, 1.35],
    ],
    p.white,
    p.steel,
    p.team,
    p.cyan
  );
  rib(
    half,
    [
      [0.2, 0.37, 0.22, 2.44, 1.88],
      [1.27, 0.1, 0.24, 2.24, 1.64],
      [2.12, -0.47, 0.21, 1.93, 1.22],
    ],
    p.slate,
    p.gold,
    p.cyan
  );
  const wing = new MeshBuilder();
  roof(
    wing,
    [
      [1.08, 2.46, 0.79],
      [1.02, 2.51, -1.82],
      [3.99, 2.78, -2.27],
      [4.35, 2.67, -1.75],
      [3.69, 2.54, -0.97],
      [2.13, 2.38, 0.48],
    ],
    [2.05, 2.72, -0.84],
    0.21,
    ceramic ? p.white : p.team,
    ceramic ? p.steel : p.team,
    p.slate
  );
  // Forward ceramic edge, transponder and swept paint.
  wing.addQuad([2.12, 2.41, 0.49], [3.71, 2.57, -0.96], [3.69, 2.42, -0.96], [2.12, 2.27, 0.49], p.white, [1, 0, 1]);
  wing.addQuad([3.69, 2.56, -0.96], [4.36, 2.7, -1.74], [4.36, 2.58, -1.74], [3.69, 2.44, -0.96], p.cyan, [1, 0, 1]);
  wing.addTriangle([2.14, 2.47, 0.37], [2.17, 2.54, 0.03], [3.52, 2.59, -0.88], null, null, null, p.team, up);
  wing.addQuad([1.35, 2.56, 0.33], [1.49, 2.6, 0.3], [1.89, 2.74, -0.75], [1.6, 2.7, -0.69], p.flow, up);
  half.merge(wing);
  // Swept dorsal fins.
  roof(
    half,
    [
      [0.31, 2.5, 1.3],
      [0.86, 2.83, -0.08],
      [1.36, 3.01, -2.37],
      [1.52, 3.06, -2.23],
      [1.09, 2.86, -0.02],
      [0.47, 2.5, 1.38],
    ],
    [0.92, 2.91, -0.48],
    0.245,
    p.white,
    p.white,
    p.steel
  );
  for (let i = 0; i < 5; i++) {
    half.addBox(0.943 + 0.032 * i, 2.89 + 0.017 * i, -0.25 - i * 0.123, 0.236, 0.035, 0.058, {
      ...p.carbon,
      rot: [0.145, -0.23, 0],
    });
  }
  for (let i = 0; i < 3; i++) {
    const bank = new MeshBuilder();
    rib(
      bank,
      [
        [0.2, 2.62, 0.41, 1.12],
        [0.7, 2.49, 0.41, 1.08],
        [1.06, 2.21, 0.41, 0.71],
      ],
      p.white,
      p.steel,
      p.cyan
    );
    half.merge(bank, 0, 0, -1.32 + i * 0.59, 0, quarter);
  }
  mirror(m, half);
  roof(
    m,
    [
      [-0.39, 2.35, 1.53],
      [-1.03, 2.45, -0.3],
      [-0.83, 2.47, -1.93],
      [0.83, 2.47, -1.93],
      [1.03, 2.45, -0.3],
      [0.39, 2.35, 1.53],
    ],
    [0, 2.92, -0.48],
    0.36,
    ceramic ? p.team : p.white,
    ceramic ? p.team : p.white,
    p.slate
  );
  m.addBox(0, 2.2, 1.548, 0.56, 0.105, 0.048, p.cyan);
  m.addQuad([-0.25, 2.48, 1.19], [0.25, 2.48, 1.19], [0.4, 2.8, 0.12], [-0.4, 2.8, 0.12], p.cyanGlass.mid, up);
  for (const s of sides) m.addBox(0.29 * s, 2.63, 0.68, 0.052, 0.053, 0.71, { ...p.cyan, rot: [0.29, -0.12 * s, 0] });
}

export function guideway(m: MeshBuilder, p: Palette, width: number, start: number, end: number) {
  const z = (start + end) / 2,
    d = end - start;
  paint(m, 0, 0.218, z, width, d, p.deck);
  for (const sign of sides) {
    paint(m, sign * width * 0.49, 0.229, z, 0.056, d, p.gold);
    paint(m, sign * width * 0.41, 0.232, z, 0.081, d, p.shadow);
    for (let i = 0; i < 5; i++)
      paint(m, sign * width * 0.41, 0.242, start + (d * (i + 0.5)) / 5, 0.064, d * 0.084, p.strobe);
  }
}

export function servo(m: MeshBuilder, p: Palette) {
  // Shoulder, elbow and pointed emitter on one side of the service bay. Local +X faces in.
  const points: Point[] = [
    [0, 0, 0],
    [0.57, 0.44, 0],
    [0.82, 0.24, 0],
    [0.89, 0.1, 0],
  ];
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[i + 1];
    const r = [0.22, 0.196, 0.15, 0.086][i];
    m.addCylinder(...a, r, r, 0.31, 8, { ...p.gold, axis: 'z' });
    m.addCylinder(...a, r * 0.6, r * 0.6, 0.35, 6, { ...p.team, axis: 'z' });
    if (!b) continue;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const rot: [number, number, number] = [0, 0, Math.atan2(a[0] - b[0], b[1] - a[1])];
    m.addBox((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0, r * 1.38, length, r * 1.13, { ...p.white, rot });
    m.addBox((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0, r * 0.55, length * 0.65, r * 1.3, { ...p.slate, rot });
  }
  m.addPipe(
    [
      [0.89, 0.1, 0],
      [1, -0.08, 0],
    ],
    0.058,
    5,
    p.cyan
  );
}
