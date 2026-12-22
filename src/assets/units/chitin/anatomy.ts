import { Growth, sides } from '../../buildings/chitin/anatomy.js';
import { C } from '../../buildings/chitin/palette.js';
import type { Hide } from '../../buildings/chitin/shells.js';
import type { MaterialDef, ModelFactoryHelpers, ModelPart, Vec3Tuple } from '../../models.js';

export { sides, C };
export type V = Vec3Tuple;
export type Context = ModelFactoryHelpers;
export const hand = (s: number) => (s === -1 ? 'L' : 'R');

/** Team-coloured back, darker flanks, black belly. */
export const hide: Hide = { top: C.violet, side: C.dusk, belly: C.gap };
export const collar: Hide = { top: C.lilac, side: C.lilac, belly: C.dusk };
export const joint: Hide = { top: C.gap, side: C.gap, belly: C.gap };
export const tusk: Hide = { top: C.ivory, side: C.bone, belly: C.horn };
const enamel: MaterialDef = { ...C.ridge, factionMask: 0.48 };
const heraldry: MaterialDef = { ...C.iris, factionMask: 1, emissive: 0.12, specHatch: 0.14 };
/** Second team colour, for the few plates that must stand out from the rest. */
export const pollen: MaterialDef = { ...C.lime, factionMask: 2, emissive: 0.45 };

// Hip position in XZ, knee in XYZ, toe in XZ, and radius at the knee.
type Stride = [hx: number, hz: number, x: number, y: number, z: number, tx: number, tz: number, r: number];

export class Cuticle extends Growth {
  protected override calm = 1;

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

  /** Row of shell plates, listed from the tail forwards. */
  plates(rows: [y: number, z: number, w: number, h: number, d: number][], options = {}) {
    for (const [i, [y, z, w, h, d]] of rows.entries())
      this.band(y, z, w, h, d, C.violet, C.lilac, C.gap, {
        flank: C.dusk,
        root: C.plum,
        seal: !i && rows.length > 1,
        ...options,
      });
  }

  carapace(x: number, y: number, z: number, rx: number, ry: number, rz: number, options = {}) {
    this.dome(x, y, z, rx, ry, rz, hide, C.lilac, options);
  }

  /** Plate hung over the flank. `side` is the wall it covers. */
  skirt(
    side: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    bulge: number,
    tilt = 0,
    shell = C.violet
  ) {
    const plate = new Growth();
    plate.shield(w, h, bulge, shell, C.lilac, C.gap, 0.025);
    this.hang(plate, side * x, y, z, tilt, (side * Math.PI) / 2);
  }

  /** Merge a plate made with `shield` and even out its shading in its final pose. */
  hang(plate: Growth, x: number, y: number, z: number, rx: number, ry = 0, rz = 0) {
    const from = this.vertexCount;
    this.merge(plate, x, y, z, rx, ry, rz);
    this.settle(from, 0.3);
  }

  /** Glowing eye in a dark socket. */
  eye(x: number, y: number, z: number, r: number, iris = C.lime, base = C.acid) {
    this.orb(x, y - r * 0.34, z - r * 0.12, r * 1.28, r * 0.9, r * 1.28, C.gap, C.gap, C.gap, 6);
    this.orb(x, y, z, r, r, r, base, iris, C.gleam);
  }

  // Hollow petalled tip with a recessed organ inside. Faces +Z.
  lip(x: number, y: number, z: number, r: number, light = C.lime, n = 10) {
    const ring = (f: number, t: number): V[] =>
      Array.from({ length: n }, (_, i) => {
        const a = (2 * Math.PI * i) / n;
        return [x + Math.cos(a) * f * r, y + Math.sin(a) * f * r, z + t * r];
      });
    const outer = ring(1.06, 0),
      inner = ring(0.72, 0.04),
      deep = ring(0.55, -0.5);
    this.skin([ring(0.78, -0.95), ring(0.98, -0.42), outer], (i) => (i ? C.lilac : C.dusk));
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n;
      this.addQuad(outer[i], outer[k], inner[k], inner[i], C.ivory, [0, 0, 1]);
      this.addQuad(inner[i], inner[k], deep[k], deep[i], C.throat, [-inner[i][0] + x, -inner[i][1] + y, 0.3]);
      this.addTriangle([x, y, z - r * 0.22], deep[i], deep[k], null, null, null, light, [0, 0, 1]);
    }
  }

  /** Curved horn with a dark root. */
  horn(from: V, bend: V, tip: V, r: number, base: MaterialDef = C.bone, point: MaterialDef = C.ivory) {
    this.stem(
      [
        [...from, r],
        [...bend, r * 0.72],
        [...tip, 0],
      ],
      [base, point],
      6
    );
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
  function gait(hip: number, steps: Stride[], spurs = false) {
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
          // Swollen thigh in shell colour, dark knee, then a pale shin that ends in a point.
          limb.stem(
            [
              [s * hx, 0, hz - center, r * 0.8],
              [s * (hx * 0.42 + x * 0.58), kneeY * 0.78 + r * 0.2, hz * 0.42 + z * 0.58 - center, r * 1.32],
              [s * x, kneeY, kneeZ, r * 0.74],
            ],
            [C.dusk, C.violet],
            6
          );
          limb.stem(
            [
              [s * (x - r * 0.3), kneeY + r * 0.55, kneeZ, 0],
              [s * (x + r * 0.2), kneeY - r * 0.2, kneeZ, r * 0.95],
              [s * (x * 0.6 + tx * 0.4 + r * 0.5), y * 0.6 - hip, z * 0.6 + tz * 0.4 - center, r * 0.98],
              [s * tx, -hip, tz - center, 0],
            ],
            [C.gap, C.lilac, C.bone],
            5
          );
          if (spurs) limb.thorn(s * x, kneeY + r * 0.3, kneeZ, r * 0.6, s * r * 1.1, r * 2, -r * 0.6, C.ivory);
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
