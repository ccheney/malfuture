/** Shared flat facets. Coordinates are local to the animated parent. Static ornaments
 * are stamped into their host surface once, never issued as extra parts at draw time. */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { CpuMesh, MaterialDef as Paint, ModelPart, Vec3Tuple as Point } from '../../models.js';
import { NATIVE_PAD_H, type BuildingBuilderContext } from '../primitives.js';
import type { GlassbonePalette as Palette } from './palette.js';

export const sides = [-1, 1] as const;
export const quarter = Math.PI / 2;
export const diagonal = Math.PI / 4;
const up: Point = [0, 1, 0];

export function structure(
  ctx: BuildingBuilderContext,
  p: Palette,
  id: string,
  w: number,
  h: number,
  porcelain = false
) {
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
  apron(body, p, w, h, porcelain);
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

function apron(m: MeshBuilder, p: Palette, w: number, h: number, porcelain: boolean) {
  const cut = Math.min(w, h) * (porcelain ? 0.19 : 0.52);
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
  const deck = rim(0.048, NATIVE_PAD_H);
  const loops = [rim(0, -0.045), rim(0, 0.13), deck, rim(0.16, 0.2), rim(0.19, 0.2), rim(0.42, 0.2), rim(0.45, 0.2)];
  const colors = porcelain
    ? [p.shadow, p.sand, p.bone, p.sand, p.bone, p.sand]
    : [p.ink, p.slate, p.carbon, p.gold, p.deck, p.slate];
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    const a = deck[i],
      b = deck[j];
    const outward: Point = [a[0] + b[0], 0, a[2] + b[2]];
    for (let k = 0; k < colors.length; k++) {
      const low = loops[k],
        high = loops[k + 1];
      m.addQuad(low[i], low[j], high[j], high[i], colors[k], k < 2 ? outward : up);
    }
    const inner = loops[loops.length - 1];
    m.addTriangle(inner[i], inner[j], [0, 0.2, 0], null, null, null, porcelain ? p.bone : p.slate, up);
    if (i % 2 === 0) {
      const panel = new MeshBuilder();
      const width = Math.min(1.14, Math.min(w, h) * 0.37);
      panel.addQuad(
        [-width * 0.54, 0.209, -0.082],
        [width * 0.54, 0.209, -0.082],
        [width * 0.42, 0.209, 0.036],
        [-width * 0.42, 0.209, 0.036],
        p.team,
        up
      );
      paint(panel, 0, 0.22, -0.028, width * 0.61, 0.072, porcelain ? p.pearl : p.cyan);
      if (w > 1 && h > 1) {
        const paintColor = porcelain ? p.sand : p.steel;
        for (const sign of sides) {
          paint(panel, sign * width * 0.69, 0.209, -0.17, 0.039, 0.32, paintColor);
          paint(panel, sign * width * 0.82, 0.209, -0.23, 0.039, 0.2, paintColor);
        }
      }
      m.merge(panel, outward[0] / 2, 0, outward[2] / 2, 0, i * diagonal);
    }
  }
}

// Horizontal sections [height, depth centre, width, thickness, optional lateral offset].
// Distinct face and flank colors keep the bend visible even in shadow.
type Section = [number, number, number, number, number?];
export function rib(m: MeshBuilder, profile: Section[], face: Paint, edge = face, stripe?: Paint, inside?: Paint) {
  function point([y, z, w, d, x = 0]: Section, sx: number, sz: number, bias = 0): Point {
    return [x + (w * sx) / 2, y, z + sz * (d / 2 + bias)];
  }
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1],
      b = profile[i];
    for (const s of sides) {
      m.addQuad(point(a, -1, s), point(a, 1, s), point(b, 1, s), point(b, -1, s), s > 0 ? face : edge, [0, 0, s]);
      m.addQuad(point(a, s, -1), point(a, s, 1), point(b, s, 1), point(b, s, -1), edge, [s, 0, 0]);
      const inset = s > 0 ? stripe : inside;
      if (inset) {
        // Narrow raised gaskets edge each ribbon. Leave unlit tabs at both ends.
        const lerp = (u: Point, v: Point, f: number): Point => [
          u[0] + (v[0] - u[0]) * f,
          u[1] + (v[1] - u[1]) * f,
          u[2] + (v[2] - u[2]) * f,
        ];
        const insetCorner = (sx: number, end: boolean): Point => {
          const u = point(a, sx, s, 0.024),
            v = point(b, sx, s, 0.024);
          return end ? (i === profile.length - 1 ? lerp(u, v, 0.85) : v) : i === 1 ? lerp(u, v, 0.16) : u;
        };
        m.addQuad(
          point(a, -0.41, s, 0.011),
          point(a, 0.41, s, 0.011),
          point(b, 0.41, s, 0.011),
          point(b, -0.41, s, 0.011),
          edge,
          [0, 0, s]
        );
        m.addQuad(
          insetCorner(-0.25, false),
          insetCorner(0.25, false),
          insetCorner(0.25, true),
          insetCorner(-0.25, true),
          inset,
          [0, 0, s]
        );
      }
    }
  }
  for (const s of sides) {
    const a = profile[s > 0 ? profile.length - 1 : 0];
    m.addQuad(point(a, -1, 1), point(a, 1, 1), point(a, 1, -1), point(a, -1, -1), face, [0, s, 0]);
  }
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

/** Octagonal drum with a dark belt and a continuous luminous joint. */
export function dais(m: MeshBuilder, p: Palette, r: number, top: number, base = 0.2, trim: Paint = p.cyan) {
  const h = top - base;
  const collar = Math.min(0.1, h * 0.14);
  const band = { angleOffset: Math.PI / 8, capBottom: false, capTop: false };
  m.addPrism(0, base + h * 0.32, 0, 8, r * 0.94, r, h * 0.64, { ...band, ...p.carbon });
  m.addPrism(0, base + h * 0.64 + collar * 0.5, 0, 8, r * 0.94, r * 0.94, collar, { ...band, ...trim });
  m.addPrism(0, base + h * 0.82 + collar * 0.5, 0, 8, r * 0.9, r * 0.97, h * 0.36 - collar, {
    ...band,
    ...p.slate,
    capTop: true,
  });
  ring(m, r * 0.78, top + 0.012, 0.034, p.gold, 8);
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

export function halo(m: MeshBuilder, p: Palette, r: number, y = 0, mat: Paint = p.cyan) {
  const w = Math.min(0.144, r * 0.128);
  const n = r > 1 ? 24 : 16;
  ring(m, r, y, w, mat, n, w * 0.62);
  ring(m, r + w, y + 0.013, w * 0.36, mat, n, 0, true);
  for (let i = 0; i < 4; i++) {
    const a = i * quarter + 0.12;
    const h = i % 2 ? w * 1.35 : w * 2.65;
    m.addPrism(Math.sin(a) * r, y + h * 0.45, Math.cos(a) * r, 4, w * 0.16, w * 0.36, h, i % 2 ? mat : p.ice);
  }
}

/** Separate diagonal panes give refractive cuts without translucent passes. */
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
  const n = 6;
  const pane = amethyst ? [p.pearl, p.violet, p.blue, p.ice] : [p.ice, p.cyan, p.blue, p.white];
  const at = (i: number, dy: number, scale: number): Point => [
    x + Math.cos((i * Math.PI) / 3) * r * scale,
    y + dy * h,
    z + Math.sin((i * Math.PI) / 3) * r * scale,
  ];
  const shoulder = 0.5 - shaft * 0.5;
  for (let i = 0; i < n; i++) {
    const dir: Point = [Math.cos(((i + 0.5) * Math.PI) / 3), 0, Math.sin(((i + 0.5) * Math.PI) / 3)];
    const a = at(i, shoulder - 0.5, 0.93),
      b = at(i + 1, shoulder - 0.5, 0.93),
      c = at(i + 1, 0.5 - shoulder, 1),
      d = at(i, 0.5 - shoulder, 1);
    m.addTriangle([x, y - h / 2, z], a, b, null, null, null, pane[1 + (i % 2)], dir);
    m.addTriangle(a, b, c, null, null, null, pane[(i + 2) % 3], dir);
    m.addTriangle(a, c, d, null, null, null, pane[i % 3], dir);
    m.addTriangle(d, c, [x, y + h / 2, z], null, null, null, pane[i % 2 === 0 ? 0 : i % 3 === 0 ? 3 : 1], dir);
  }
}

export function aerial(m: MeshBuilder, p: Palette, x: number, base: number, z: number, h: number) {
  m.addPrism(x, base + h * 0.12, z, 6, 0.064, 0.15, h * 0.24, p.steel);
  m.addPrism(x, base + h * 0.23, z, 6, 0.087, 0.097, 0.054, p.team);
  m.addPrism(x, base + h * 0.59, z, 4, 0.018, 0.046, h * 0.82, p.ink);
  m.addPrism(x, base + h, z, 4, 0.039, 0.052, 0.098, p.beacon);
}

/** Cantilevered rear wing with a broad shoulder, a blade on either side of the canopy,
 * and a strip of cooling vanes cut into each leading edge (sheets 01, 02 and 05). */
export function hangar(m: MeshBuilder, p: Palette, ceramic: boolean) {
  const half = new MeshBuilder();
  // Recessed, luminous pressure door and folded Y-shaped supports.
  half.addBox(0.85, 1.22, -1.91, 1.7, 2.03, 0.44, p.ink);
  half.addBox(0.77, 1.14, -1.66, 1.54, 1.77, 0.08, p.glass);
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
    p.carbon,
    p.team,
    p.blue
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
    ceramic ? p.white : p.slate,
    ceramic ? p.steel : p.carbon,
    p.ink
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
      p.steel,
      p.carbon,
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
    p.slate,
    p.carbon,
    p.ink
  );
  m.addBox(0, 2.2, 1.548, 0.56, 0.105, 0.048, p.cyan);
  m.addQuad([-0.25, 2.48, 1.19], [0.25, 2.48, 1.19], [0.4, 2.8, 0.12], [-0.4, 2.8, 0.12], p.glass, up);
  for (const s of sides) m.addBox(0.29 * s, 2.63, 0.68, 0.052, 0.053, 0.71, { ...p.cyan, rot: [0.29, -0.12 * s, 0] });
}

export function guideway(m: MeshBuilder, p: Palette, width: number, start: number, end: number) {
  const z = (start + end) / 2,
    d = end - start;
  paint(m, 0, 0.218, z, width, d, p.deck);
  for (const sign of sides) {
    paint(m, sign * width * 0.49, 0.229, z, 0.056, d, p.gold);
    paint(m, sign * width * 0.41, 0.232, z, 0.081, d, p.ink);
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
    m.addCylinder(...a, r, r, 0.31, 8, { ...p.ink, axis: 'z' });
    m.addCylinder(...a, r * 0.74, r * 0.74, 0.34, 8, { ...p.steel, axis: 'z' });
    m.addCylinder(...a, r * 0.44, r * 0.44, 0.36, 6, { ...p.blue, axis: 'z' });
    if (!b) continue;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const rot: [number, number, number] = [0, 0, Math.atan2(a[0] - b[0], b[1] - a[1])];
    m.addBox((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0, r * 1.38, length, r * 1.13, { ...p.steel, rot });
    m.addBox((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0, r * 0.55, length * 0.65, r * 1.3, { ...p.carbon, rot });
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
