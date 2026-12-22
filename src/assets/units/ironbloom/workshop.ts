import { Foundry, type Point } from '../../buildings/ironbloom/foundry.js';
import { createIronbloomPalette } from '../../buildings/ironbloom/palette.js';
import { hexToRgb } from '../../palette.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelPart, Vec3Tuple } from '../../models.js';

export const sides = [-1, 1] as const;
export const side = (s: number) => (s < 0 ? 'L' : 'R');
type Station = [z: number, width: number, bottom: number, top: number, roofWidth?: number];
type Section = [depth: number, radius: number, finish: MaterialDef];

/** Depth, then the width of belly, belt and crown, then their three heights. */
export type Rib = [z: number, belly: number, belt: number, crown: number, y0: number, y1: number, y2: number];
/** Finishes from the keel up. The nose falls back to the side colour. */
interface Plating {
  belly: MaterialDef;
  side: MaterialDef;
  roof: MaterialDef;
  nose?: MaterialDef;
}

export class Machine extends Foundry {
  // Skin matching cross-sections, aft to fore, and close both ends. One finish per side of the section.
  loft(ribs: Vec3Tuple[][], skins: MaterialDef[], tail: MaterialDef, nose: MaterialDef) {
    const n = skins.length,
      first = ribs[0],
      last = ribs[ribs.length - 1];
    for (let i = 1; i < ribs.length; i++)
      for (let j = 0; j < n; j++) {
        const k = (j + 1) % n;
        this.addQuad(ribs[i - 1][j], ribs[i - 1][k], ribs[i][k], ribs[i][j], skins[j]);
      }
    for (let j = 1; j < n - 1; j++) {
      this.addTriangle(first[0], first[j + 1], first[j], null, null, null, tail);
      this.addTriangle(last[0], last[j], last[j + 1], null, null, null, nose);
    }
  }

  // Four-sided body. Narrow crowns lean the walls inwards.
  hull(x: number, frames: Station[], wall: MaterialDef, roof = wall, nose = wall) {
    const ribs = frames.map(([z, w, b, t, crown = w]): Vec3Tuple[] => [
      [x - w / 2, b, z],
      [x + w / 2, b, z],
      [x + crown / 2, t, z],
      [x - crown / 2, t, z],
    ]);
    this.loft(ribs, [wall, wall, roof, wall], wall, nose);
  }

  // Six-sided armour: an undercut belly, a wide belt and a sloped shoulder up to the crown.
  // `lean` slides the crown sideways, for cheeks and pods that hug a hull.
  armour(x: number, frames: Rib[], { belly, side, roof, nose = side }: Plating, lean = 0) {
    const ribs = frames.map(([z, a, b, c, y0, y1, y2]): Vec3Tuple[] => [
      [x - a / 2, y0, z],
      [x + a / 2, y0, z],
      [x + b / 2, y1, z],
      [x + lean + c / 2, y2, z],
      [x + lean - c / 2, y2, z],
      [x - b / 2, y1, z],
    ]);
    this.loft(ribs, [belly, belly, side, roof, side, belly], side, nose);
  }

  // Hanging armour plate with clipped lower corners and a chamfered outer face.
  skirt(s: number, x: number, [z0, z1]: Point, [y0, y1]: Point, mat: MaterialDef, thick = 0.06) {
    const c = Math.min(0.09, (z1 - z0) * 0.2);
    this.slab(
      [
        [z0, y0 + c],
        [z0 + c, y0],
        [z1 - c, y0],
        [z1, y0 + c],
        [z1, y1],
        [z0, y1],
      ],
      [0, thick],
      [0, thick * 0.45],
      (u, v, w) => [s * (x + w), v, u],
      mat,
      null,
      mat
    );
  }

  // A turned profile along +Z. The final sections can fold back into the bore.
  drum(x: number, y: number, z: number, n: number, sections: Section[]) {
    const m = new Foundry(this.p);
    m.turn(0, 0, 0, n, sections);
    this.merge(m, x, y, z, Math.PI / 2);
  }

  strut(a: Vec3Tuple, b: Vec3Tuple, width: number, depth: number, mat: MaterialDef) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      dz = b[2] - a[2];
    this.addBox((b[0] + a[0]) / 2, (b[1] + a[1]) / 2, (b[2] + a[2]) / 2, width, depth, Math.hypot(dx, dy, dz), {
      ...mat,
      rot: [-Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0],
    });
  }

  // Mandrel and contrast pin on the outboard face of an articulated joint.
  joint(x: number, y: number, z: number, s: number, r: number, w: number, cap = this.p.gold) {
    this.addPrism(x, y, z, 6, r, r, w, { ...this.p.seam, axis: 'x' });
    this.addPrism(x + (s * w) / 2, y, z, 6, r * 0.56, r * 0.56, r * 0.28, {
      ...cap,
      axis: 'x',
      capTop: s > 0,
      capBottom: s < 0,
    });
  }

  // Slits and stripes are thin surfaces on the casing, not separate draw calls.
  vents(x: number, y: number, z: number, w: number, d: number, n = 4, slat = this.p.plate) {
    this.paint(x, y + 0.004, z, w, d, this.p.seam);
    for (let i = 0; i < n; i++) this.paint(x, y + 0.008, z + d * ((i + 0.5) / n - 0.5), w * 0.86, (d * 0.46) / n, slat);
  }
  stripes(x: number, y: number, z: number, w: number, d: number, n = 5) {
    this.paint(x, y + 0.004, z, w, d, this.p.seam);
    for (let i = 0; i < n; i++)
      this.paint(x + w * ((i + 0.31) / n - 0.5), y + 0.008, z, (w * 0.5) / n, d, this.p.gold, (w * 0.38) / n);
  }
  lamps(x: number, y: number, z: number, w: number, h: number, light = this.p.hot, n = 2) {
    this.panel(x, y, z + 0.004, w, h, this.p.black);
    for (let i = 0; i < n; i++)
      this.panel(x + w * ((i + 0.5) / n - 0.5), y, z + 0.008, (w * 0.78) / n, h * 0.58, light);
  }
  // Split chevron found on the top armour of Union fleet vehicles.
  chevron(x: number, y: number, z: number, w: number, d: number, m = this.p.chalk) {
    for (const s of sides)
      this.addQuad(
        [x + s * w * 0.5, y + 0.005, z - d * 0.5],
        [x + s * w * 0.048, y + 0.005, z + d * 0.1],
        [x + s * w * 0.048, y + 0.005, z + d * 0.5],
        [x + s * w * 0.5, y + 0.005, z - d * 0.1],
        m,
        [0, 1, 0]
      );
  }
  stack(x: number, y: number, z: number, h: number, r: number) {
    const p = this.p;
    this.turn(x, y, z, 6, [
      [0, r, p.iron],
      [h * 0.59, r * 0.88, p.iron],
      [h * 0.7, r * 1.16, p.seam],
      [h * 0.95, r * 1.16, p.copper],
      [h, r * 0.8, p.rim],
      [h * 0.88, 0, p.lava],
    ]);
  }
  // Side-profiled crew cab: raked glass wraps round chamfered pillars under a deep brow.
  cab(x: number, y: number, z: number, w: number, h: number, d: number, roof = this.p.chalk) {
    const p = this.p,
      a = z - d / 2,
      b = z + d / 2;
    const glassTop = b - d * 0.24;
    this.profile(
      x - w / 2,
      x + w / 2,
      [
        [a, y],
        [b, y],
        [b + d * 0.05, y + h * 0.47],
        [glassTop, y + h * 0.88],
        [glassTop - d * 0.08, y + h],
        [a + d * 0.1, y + h],
        [a, y + h * 0.84],
      ],
      [p.red, p.red, p.blue, roof, roof, p.red, p.red],
      p.red,
      w * 0.07
    );
    this.addBox(x, y + h * 0.95, glassTop + d * 0.02, w * 0.98, h * 0.12, d * 0.24, { ...roof, rot: [0.16, 0, 0] });
    this.strut([x, y + h * 0.46, b + d * 0.055], [x, y + h * 0.89, glassTop], w * 0.055, 0.03, p.seam);
    for (const s of sides) {
      // Quarter light behind each front pillar.
      const u = x + s * (w / 2 + 0.004);
      this.addQuad(
        [u, y + h * 0.5, z - d * 0.12],
        [u, y + h * 0.5, z + d * 0.32],
        [u, y + h * 0.83, z + d * 0.18],
        [u, y + h * 0.83, z - d * 0.12],
        p.blue,
        [s, 0, 0]
      );
    }
    this.lamps(x, y + h * 0.27, b + d * 0.035, w * 0.74, h * 0.19, p.hot, 4);
  }
}

export function rig(ctx: ModelFactoryHelpers, id: string, radius: number) {
  const works = createIronbloomPalette(ctx.M);
  // A 50 pixel vehicle needs lighter steel than a building to stay clear of its own outline.
  const p = {
    ...works,
    iron: { ...works.iron, color: hexToRgb('#66768f') },
    plate: { ...works.plate, color: hexToRgb('#94a2b4') },
    steel: { ...works.steel, color: hexToRgb('#46536a') },
  };
  const meshes: { name: string; mesh: Machine; pivot: Vec3Tuple; parent: string | null; wheelRadius?: number }[] = [];
  function part(name: string, pivot: Vec3Tuple = [0, 0, 0], parent: string | null = null, wheelRadius?: number) {
    const mesh = new Machine(p);
    meshes.push({ name, mesh, pivot, parent, wheelRadius });
    return mesh;
  }
  const body = part('body');
  let axleIndex = 0;

  // Three-piece tyre profile with an outer steel hub, keyed for visible axle rotation.
  function axle(x: number, y: number, z: number, width: number, r: number, tire: boolean) {
    const hub = part('axle' + axleIndex++, [0, y, z], null, r);
    const n = tire ? 10 : 8;
    for (const s of sides) {
      const face = s * (x + width / 2);
      const onRim = (i: number, scale: number, recess = 0): Vec3Tuple => [
        face + s * recess,
        Math.cos((i * 2 * Math.PI) / n) * r * scale,
        Math.sin((i * 2 * Math.PI) / n) * r * scale,
      ];
      for (let i = 0; i < n; i++) {
        const j = i + 1;
        if (tire) {
          hub.addQuad(onRim(i, 1, -width), onRim(j, 1, -width), onRim(j, 1), onRim(i, 1), i % 2 ? p.seam : p.black, [
            0,
            Math.cos(((i + 0.5) * 2 * Math.PI) / n),
            Math.sin(((i + 0.5) * 2 * Math.PI) / n),
          ]);
          hub.addTriangle(
            [face - s * width, 0, 0],
            onRim(i, 1, -width),
            onRim(j, 1, -width),
            null,
            null,
            null,
            p.seam,
            [-s, 0, 0]
          );
        }
        const mid = tire ? 0.68 : 0.86;
        hub.addQuad(onRim(i, 1), onRim(j, 1), onRim(j, mid, 0.013), onRim(i, mid, 0.013), tire ? p.seam : p.plate, [
          s,
          0,
          0,
        ]);
        hub.addQuad(
          onRim(i, mid, 0.013),
          onRim(j, mid, 0.013),
          onRim(j, 0.42, 0.024),
          onRim(i, 0.42, 0.024),
          i % 2 ? p.steel : p.iron,
          [s, 0, 0]
        );
        hub.addTriangle(
          onRim(i, 0.42, 0.024),
          onRim(j, 0.42, 0.024),
          [face + s * 0.025, 0, 0],
          null,
          null,
          null,
          i === 0 ? p.seam : p.gold,
          [s, 0, 0]
        );
      }
    }
  }

  function wheels(x: number, zs: number[], w: number, r: number) {
    for (const z of zs) axle(x, r, z, w, r, true);
  }

  // A belt with raised shoes round both idlers. Fenders cover the return run, bare runs show it.
  function tracks(x: number, z: number, w: number, h: number, d: number, n = 3, fender = true) {
    const a = z - d / 2,
      b = z + d / 2;
    const belt: Point[] = [
      [a + h * 0.44, 0],
      [b - h * 0.6, 0],
      [b - h * 0.1, h * 0.38],
      [b, h * 0.66],
      [b - h * 0.24, h],
      [a + h * 0.22, h],
      [a, h * 0.72],
      [a + h * 0.08, h * 0.38],
    ];
    for (const s of sides) {
      const at = s * x;
      body.profile(at - w / 2, at + w / 2, belt, p.black, p.seam);
      for (let i = 1; i < belt.length; i++) {
        const [z0, y0] = belt[i],
          [z1, y1] = belt[(i + 1) % belt.length];
        if (fender && y0 === y1) continue;
        const run = Math.hypot(z1 - z0, y1 - y0),
          shoes = Math.max(1, Math.round(run / (h * 0.3)));
        // The outline runs front to back along the top, so its outside lies to the right of travel.
        const oy = ((z0 - z1) / run) * 0.014,
          oz = ((y1 - y0) / run) * 0.014;
        for (let k = 0; k < shoes; k++) {
          const t0 = (k + 0.2) / shoes,
            t1 = (k + 0.8) / shoes;
          const row = (t: number, u: number): Vec3Tuple => [
            at + (u * w) / 2,
            y0 + (y1 - y0) * t + oy,
            z0 + (z1 - z0) * t + oz,
          ];
          body.addQuad(row(t0, -1), row(t0, 1), row(t1, 1), row(t1, -1), p.iron, [0, oy, oz]);
        }
      }
      if (fender)
        body.profile(
          at - w * 0.58,
          at + w * 0.58,
          [
            [a - h * 0.06, h * 0.74],
            [a + h * 0.18, h * 1.03],
            [b - h * 0.3, h * 1.03],
            [b + h * 0.08, h * 0.64],
            [b + h * 0.13, h * 0.76],
            [b - h * 0.24, h * 1.17],
            [a + h * 0.12, h * 1.17],
            [a - h * 0.13, h * 0.84],
          ],
          p.red,
          p.red
        );
    }
    const end = d / 2 - h * 0.62;
    for (let i = 0; i < n; i++)
      axle(x, h * 0.45, z + end * ((2 * i) / (n - 1) - 1), w - 0.006, Math.min(h * 0.4, (end / (n - 1)) * 0.96), false);
  }

  function finish(feedPath?: [Vec3Tuple, Vec3Tuple, Vec3Tuple]) {
    const parts: Record<string, ModelPart<CpuMesh>> = {};
    for (const { name, mesh, pivot, parent, wheelRadius } of meshes) {
      const built = ctx.makePart(mesh, pivot, parent);
      parts[name] = wheelRadius ? { ...built, wheelRadius } : built;
    }
    return ctx.makeModel(id, parts, { radius, faction: 'ironbloom', ...(feedPath && { feedPath }) });
  }
  return { p, part, body, wheels, tracks, finish };
}
