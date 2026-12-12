import { Foundry } from '../../buildings/ironbloom/foundry.js';
import { createIronbloomPalette } from '../../buildings/ironbloom/palette.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelPart, Vec3Tuple } from '../../models.js';

export const sides = [-1, 1] as const;
export const side = (s: number) => (s < 0 ? 'L' : 'R');
type Station = [z: number, width: number, bottom: number, top: number, roofWidth?: number];
type Section = [depth: number, radius: number, finish: MaterialDef];

export class Machine extends Foundry {
  // Fold a continuous skin over a set of transverse frames, aft to fore.
  hull(x: number, frames: Station[], wall: MaterialDef, roof = wall, nose = wall) {
    const ribs = frames.map(([z, w, b, t, crown = w]): Vec3Tuple[] => [
      [x - w / 2, b, z],
      [x + w / 2, b, z],
      [x + crown / 2, t, z],
      [x - crown / 2, t, z],
    ]);
    const [a, b, c, d] = ribs[0];
    this.addQuad(d, c, b, a, wall);
    for (let i = 1; i < ribs.length; i++) {
      const back = ribs[i - 1],
        front = ribs[i];
      for (let j = 0; j < 4; j++) {
        const k = (j + 1) % 4;
        this.addQuad(back[j], back[k], front[k], front[j], j === 2 ? roof : wall);
      }
    }
    const [e, f, g, h] = ribs[ribs.length - 1];
    this.addQuad(e, f, g, h, nose);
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
  cab(x: number, y: number, z: number, w: number, h: number, d: number) {
    const p = this.p;
    this.shell(x, y, z, w, h * 0.55, d, p.red, w * 0.12, w * 0.04);
    this.shell(x, y + h * 0.52, z, w * 0.93, h * 0.42, d * 0.9, p.seam, w * 0.12, w * 0.065);
    this.shell(x, y + h * 0.91, z, w * 0.97, h * 0.12, d * 0.92, p.plate, w * 0.12, w * 0.015, p.chalk);
    for (const s of sides) {
      const a = x + s * w * 0.031,
        b = x + s * w * 0.29;
      this.addQuad(
        [a, y + h * 0.59, z + d * 0.45],
        [b, y + h * 0.59, z + d * 0.45],
        [b, y + h * 0.84, z + d * 0.45 - w * 0.039],
        [a, y + h * 0.84, z + d * 0.45 - w * 0.039],
        p.blue,
        [0, 0, 1]
      );
    }
    this.lamps(x, y + h * 0.22, z + d * 0.5, w * 0.53, h * 0.2, p.hot, 3);
    this.vents(x, y + h * 1.03, z - d * 0.13, w * 0.55, d * 0.33, 3, p.iron);
  }
}

export function rig(ctx: ModelFactoryHelpers, id: string, radius: number) {
  const p = createIronbloomPalette(ctx.M);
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
        const mid = tire ? 0.66 : 0.86;
        hub.addQuad(onRim(i, 1), onRim(j, 1), onRim(j, mid, 0.013), onRim(i, mid, 0.013), tire ? p.seam : p.plate, [
          s,
          0,
          0,
        ]);
        hub.addQuad(
          onRim(i, mid, 0.013),
          onRim(j, mid, 0.013),
          onRim(j, 0.34, 0.024),
          onRim(i, 0.34, 0.024),
          i % 2 ? p.steel : p.iron,
          [s, 0, 0]
        );
        hub.addTriangle(
          onRim(i, 0.34, 0.024),
          onRim(j, 0.34, 0.024),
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

  // Belts wrap up over the leading wheel, with individual return shoes on the rake.
  function tracks(x: number, z: number, w: number, h: number, d: number, n = 3) {
    const a = z - d / 2,
      b = z + d / 2;
    for (const s of sides) {
      body.hull(
        s * x,
        [
          [a, w, h * 0.44, h * 0.68],
          [a + h * 0.43, w, 0, h - 0.003],
          [b - h * 0.58, w, 0, h - 0.003],
          [b, w, h * 0.5, h * 0.74],
        ],
        p.black,
        p.steel,
        p.seam
      );
      for (let i = 0; i < 3; i++) {
        const v = 0.531 + i * 0.093;
        body.addBox(s * x, h * v, b + 0.002, w * 1.03, h * 0.066, 0.018, p.iron);
      }
      // Segmented mudguard, offset flange and contrasting maintenance hatch.
      body.hull(
        s * x,
        [
          [a + h * 0.12, w * 1.14, h * 0.79, h * 0.96],
          [a + h * 0.44, w * 1.14, h * 0.87, h * 1.14, w],
          [b - h * 0.55, w * 1.14, h * 0.87, h * 1.14, w],
          [b - h * 0.13, w * 1.14, h * 0.84, h * 0.93],
        ],
        p.steel,
        p.red,
        p.plate
      );
      body.vents(s * x, h * 1.14, z - d * 0.2, w * 0.76, d * 0.21, 4);
      body.chevron(s * x, h * 1.14, z + d * 0.2, w * 0.76, d * 0.1);
    }
    const end = d / 2 - h * 0.65;
    for (let i = 0; i < n; i++)
      axle(
        x,
        h * 0.45,
        z + end * ((2 * i) / (n - 1) - 1),
        w - 0.006,
        Math.min(h * 0.378, (end / (n - 1)) * 0.96),
        false
      );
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
