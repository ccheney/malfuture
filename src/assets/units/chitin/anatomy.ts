import { Growth, sides } from '../../buildings/chitin/anatomy.js';
import { C } from '../../buildings/chitin/palette.js';
import type { MaterialDef, ModelFactoryHelpers, ModelPart, Vec3Tuple } from '../../models.js';

export { sides, C };
export type V = Vec3Tuple;
export type Context = ModelFactoryHelpers;
export const enamel = { ...C.ridge, factionMask: 0.48 };
export const heraldry = { ...C.iris, factionMask: 1, emissive: 0.12, specHatch: 0.14 };
export const pollen = { ...C.lime, factionMask: 2, emissive: 0.45 };
export const hand = (s: number) => (s === -1 ? 'L' : 'R');

// Hip position in XZ, knee in XYZ, toe in XZ, and radius at the knee.
type Stride = [hx: number, hz: number, x: number, y: number, z: number, tx: number, tz: number, r: number];

export class Cuticle extends Growth {
  // Convex shield with a chevron running into two swept, undercut points.
  // The following shield tucks under the points, like scales on the hive vault.
  scute(x: number, y: number, z: number, w: number, h: number, d: number, edge = enamel, shell = C.plate, yaw = 0) {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const p = (u: number, v: number, t: number): V => [x + c * u * w + s * t * d, y + v * h, z - s * u * w + c * t * d];
    const root = p(0, 0.27, 1),
      keel = p(0, 1, 0.1),
      tail = p(0, 0.63, -1.08),
      belly = p(0, -0.44, 0);
    for (const side of sides) {
      const shoulder = p(side * 0.71, 0.23, 0.65),
        rim = p(side, -0.18, -0.11);
      const spur = p(side * 0.84, -0.33, -1.03),
        brow = p(side * 0.6, 0.64, 0.21);
      const flank = p(side * 0.58, 0.55, -0.64);
      const tri = (a: V, b: V, f: V, m: MaterialDef) => this.addTriangle(a, b, f, null, null, null, m, [0, 1, 0]);
      tri(root, keel, brow, edge);
      tri(root, brow, shoulder, shell);
      tri(brow, rim, shoulder, C.shell);
      tri(brow, keel, flank, shell);
      tri(keel, tail, flank, edge);
      tri(brow, flank, rim, shell);
      tri(rim, flank, spur, C.shell);
      tri(flank, tail, spur, C.plate);
      const border = [root, shoulder, rim, spur, tail];
      for (let i = 1; i < border.length; i++)
        this.addTriangle(belly, border[i - 1], border[i], null, null, null, C.seam, [0, -1, 0]);
    }
  }

  // The eyes sit high on the cheeks, visible over the brow from the RTS camera.
  mask(y: number, z: number, r: number, eyes = C.lime, fangs = true) {
    this.sac(0, y, z, r, r * 0.86, r * 1.05, C.seam, C.shell, 6);
    this.scute(0, y + r * 0.44, z - r * 0.16, r * 1.12, r * 0.57, r, heraldry);
    for (const s of sides) {
      this.stem(
        [
          [s * r * 0.25, y + r * 0.05, z + r * 0.87, 0],
          [s * r * 0.6, y + r * 0.25, z + r * 0.66, r * 0.33],
          [s * r * 1.06, y + r * 0.43, z + r * 0.15, 0],
        ],
        [eyes, pollen],
        5
      );
      if (fangs)
        this.stem(
          [
            [s * r * 0.63, y - r * 0.12, z + r * 0.35, r * 0.25],
            [s * r * 0.71, y - r * 0.37, z + r * 1.01, r * 0.18],
            [s * r * 0.32, y - r * 0.58, z + r * 1.33, 0],
          ],
          [C.horn, C.ivory]
        );
    }
  }

  // Recurved feelers with a second short twig.
  antennae(y: number, z: number, r: number) {
    for (const s of sides) {
      this.stem(
        [
          [s * r * 0.26, y, z, r * 0.085],
          [s * r * 0.52, y + r * 0.47, z + r * 0.13, r * 0.06],
          [s * r * 0.85, y + r * 0.72, z + r * 0.68, r * 0.046],
          [s * r * 0.89, y + r * 0.75, z + r, 0],
        ],
        [C.shell, C.bone, pollen]
      );
      this.thorn(s * r * 0.52, y + r * 0.47, z + r * 0.13, r * 0.061, s * r * 0.33, r * 0.06, r * 0.11, C.ivory);
    }
  }

  // Hollow petalled tip with a recessed organ inside. Faces +Z.
  lip(x: number, y: number, z: number, r: number, light = C.lime, n = 8) {
    const point = (i: number, f: number, t: number): V => {
      const a = (2 * Math.PI * i) / n;
      return [x + Math.cos(a) * f * r, y + Math.sin(a) * f * r, z + t * r];
    };
    for (let i = 0; i < n; i++) {
      const a = point(i, 1, 0),
        b = point(i + 1, 1, 0);
      const c = point(i + 1, 0.69, 0.08),
        d = point(i, 0.69, 0.08);
      const e = point(i, 0.54, -0.49),
        f = point(i + 1, 0.54, -0.49);
      this.addQuad(point(i, 0.78, -1.16), point(i + 1, 0.78, -1.16), b, a, i % 2 ? C.horn : C.plate);
      this.addQuad(a, b, c, d, i % 2 ? C.bone : C.ivory);
      this.addQuad(d, c, f, e, C.throat);
      this.addTriangle([x, y, z - r * 0.28], e, f, null, null, null, light);
    }
  }
}

export function creature(ctx: Context, id: string, radius: number) {
  const parts: { name: string; pivot: V; parent: string | null; mesh: Cuticle }[] = [];
  function part(name: string, pivot: V = [0, 0, 0], parent: string | null = null) {
    const mesh = new Cuticle();
    parts.push({ name, pivot, parent, mesh });
    return mesh;
  }
  const body = part('body');
  function head(y: number, z: number, socket: V) {
    return { head: part('turret', [0, y, z]), throat: part('barrel', socket, 'turret') };
  }

  // Opposite legs share a phase across successive segments. On long insects split
  // the back half off so each group can still swing about the local hip line.
  function gait(hip: number, steps: Stride[], armored = false) {
    const split = steps.length >= 4 ? Math.ceil(steps.length / 2) : steps.length;
    for (let start = 0; start < steps.length; start += split) {
      const row = steps.slice(start, start + split);
      const center = (row[0][1] + row[row.length - 1][1]) * 0.5;
      for (const side of sides) {
        const limb = part((start ? 'legRear' : 'leg') + hand(side), [0, hip, center]);
        for (let i = 0; i < row.length; i++) {
          // The rear pair of animation channels already has the opposite phase.
          const s = (i + start + (start ? 1 : 0)) % 2 ? -side : side;
          const [hx, hz, x, y, z, tx, tz, r] = row[i];
          const kneeY = y - hip,
            kneeZ = z - center;
          // Separate thigh and shin sweeps let the knee double back sharply.
          limb.stem(
            [
              [s * hx, 0, hz - center, r * 0.79],
              [s * (hx * 0.55 + x * 0.45), kneeY * 0.29, (hz + z) * 0.5 - center, r * 0.74],
              [s * x, kneeY, kneeZ, r * 0.82],
            ],
            [C.seam, C.horn]
          );
          limb.stem(
            [
              [s * x, kneeY + r * 0.94, kneeZ, 0],
              [s * x, kneeY, kneeZ, r * 1.14],
              [s * (x * 0.65 + tx * 0.35 + r * 0.44), y * 0.61 - hip, z * 0.62 + tz * 0.38 - center, r * 0.77],
              [s * (tx + r * 0.39), y * 0.25 - hip, tz - center, r * 0.39],
              [s * tx, -hip, tz - center, 0],
            ],
            [heraldry, C.plate, C.shell, C.ivory],
            armored ? 5 : 4
          );
          if (armored) {
            limb.scale(
              s * x,
              kneeY - r * 1.41,
              kneeZ,
              (s * Math.PI) / 2,
              r * 1.33,
              r * 2.18,
              r * 1.49,
              enamel,
              heraldry
            );
            limb.thorn(s * x, kneeY, kneeZ, r * 0.77, s * r * 0.58, r * 1.86, -r * 0.89);
          }
        }
      }
    }
  }
  function finish(feedPath?: [V, V, V]) {
    const built: Record<string, ModelPart> = {};
    for (const { name, pivot, parent, mesh } of parts) built[name] = ctx.makePart(mesh, pivot, parent);
    return ctx.makeModel(id, built, { faction: 'chitin', radius, ...(feedPath ? { feedPath } : {}) });
  }
  return { body, part, head, gait, finish };
}
